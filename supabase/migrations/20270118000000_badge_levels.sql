-- Badge levels and honest holdings. Run after 20270117000000_profile_badges.sql. Safe to run more than once.
--   * Every badge now has levels (profile_badges.level). Levels only go up, like the badge itself.
--     badge_status returns each badge's level, the member's current value and the next target only,
--     so the page never shows every level up front.
--   * holding_seen: when the database first saw each holding in a saved portfolio, and when it last went down.
--     Trade dates are typed in by members, so they can be backdated; these dates come from the database clock.
--     Holdings count toward badges once they've been in a portfolio for 30 days, so filling a portfolio
--     with stocks for a day earns nothing. Diamond Hands counts from when the database first saw the stock.
--   * holding_changes: the days a member's holdings changed. Set & Forget rewards months with few of them.
--   * claim_badges now takes the dividend-paying tickers, and only counts ones held 30 days or more.
--   * admin_set_badge takes a level (Bug Hunter level = bugs found; 0 removes it).

alter table public.profile_badges add column if not exists level int not null default 1 check (level between 1 and 99);
alter table public.profile_badges add column if not exists updated_at timestamptz not null default now();

create table if not exists public.holding_seen (
  portfolio_id  uuid not null references public.saved_portfolios (id) on delete cascade,
  user_id       uuid not null references auth.users (id) on delete cascade,
  ticker        text not null,
  shares        numeric not null default 0,
  first_seen    date not null,
  last_decrease date,
  primary key (portfolio_id, ticker)
);
create index if not exists holding_seen_user_idx on public.holding_seen (user_id);
alter table public.holding_seen enable row level security;
revoke all on public.holding_seen from anon, authenticated;
grant all on public.holding_seen to service_role;

create table if not exists public.holding_changes (
  user_id uuid not null references auth.users (id) on delete cascade,
  day     date not null,
  primary key (user_id, day)
);
alter table public.holding_changes enable row level security;
revoke all on public.holding_changes from anon, authenticated;
grant all on public.holding_changes to service_role;

create table if not exists public.badge_claims (
  user_id    uuid not null references auth.users (id) on delete cascade,
  kind       text not null check (kind in ('dividends', 'sectors')),
  value      int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind)
);
alter table public.badge_claims enable row level security;
revoke all on public.badge_claims from anon, authenticated;
grant all on public.badge_claims to service_role;

create or replace function public.badge_today()
returns date language sql stable as $$ select (now() at time zone 'America/New_York')::date $$;

-- Shares held per ticker in one portfolio's trades.
create or replace function public.holdings_of(p_data jsonb)
returns table (ticker text, held numeric)
language sql immutable set search_path = public as $$
  select upper(btrim(t ->> 'ticker')),
         sum(case when t ->> 'action' = 'Sell' then -1 else 1 end
             * case when (t ->> 'shares') ~ '^[0-9]+(\.[0-9]+)?([eE][-+]?[0-9]+)?$' then (t ->> 'shares')::numeric else 0 end)
  from jsonb_array_elements(case jsonb_typeof(p_data -> 'transactions') when 'array' then p_data -> 'transactions' else '[]'::jsonb end) t
  where coalesce(btrim(t ->> 'ticker'), '') <> ''
  group by 1;
$$;

-- Keeps holding_seen and holding_changes up to date on every save.
create or replace function public.track_holdings()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  today date := badge_today();
  n int;
  changed boolean := false;
begin
  update holding_seen s set
    first_seen = case when s.shares <= 0.000001 and c.held > 0.000001 then today else s.first_seen end,
    last_decrease = case when c.held < s.shares - 0.000001 then today else s.last_decrease end,
    shares = c.held
  from (select h.ticker, greatest(h.held, 0) held from holdings_of(new.data) h) c
  where s.portfolio_id = new.id and s.ticker = c.ticker and abs(s.shares - c.held) > 0.000001;
  get diagnostics n = row_count; changed := changed or n > 0;

  insert into holding_seen (portfolio_id, user_id, ticker, shares, first_seen)
  select new.id, new.user_id, c.ticker, c.held, today from (select h.ticker, greatest(h.held, 0) held from holdings_of(new.data) h) c
  where c.held > 0.000001 and not exists (select 1 from holding_seen s where s.portfolio_id = new.id and s.ticker = c.ticker);
  get diagnostics n = row_count; changed := changed or n > 0;

  update holding_seen s set shares = 0, last_decrease = today
  where s.portfolio_id = new.id and s.shares > 0.000001 and not exists (select 1 from holdings_of(new.data) h where h.ticker = s.ticker and h.held > 0.000001);
  get diagnostics n = row_count; changed := changed or n > 0;

  if changed then
    insert into holding_changes (user_id, day) values (new.user_id, today) on conflict do nothing;
  end if;
  return null;
end $$;
drop trigger if exists track_holdings on public.saved_portfolios;
create trigger track_holdings after insert or update of data on public.saved_portfolios
  for each row execute function public.track_holdings();

-- Existing portfolios: seen since the portfolio was first saved (no change days recorded).
insert into public.holding_seen (portfolio_id, user_id, ticker, shares, first_seen)
select sp.id, sp.user_id, h.ticker, h.held, (sp.created_at at time zone 'America/New_York')::date
from public.saved_portfolios sp cross join lateral public.holdings_of(sp.data) h
where h.held > 0.000001
on conflict do nothing;

-- Level for a value against ascending targets, and the next target (null at the top).
create or replace function public.badge_lvl(v numeric, t int[])
returns int language sql immutable as $$ select count(*)::int from unnest(t) x where v >= x $$;
create or replace function public.badge_next(v numeric, t int[])
returns int language sql immutable as $$ select min(x) from unnest(t) x where x > v $$;

drop function if exists public.badge_status(uuid);
create or replace function public.badge_status(p_user uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me profiles%rowtype;
  today date := badge_today();
  joined_rank int;
  first_saved date;
  seasoned text[];
  diamond_days int;
  members int; funds int; followers int; following_people int;
  streak int; funds_seen int; insiders_seen int; deadlines int;
  div_n int; sectors_n int;
  overlap int; early int;
  calm int;
  fh boolean;
  bug int;
  out jsonb := '{}'::jsonb;
  t_skin int[] := '{1,30,180,365,730,1825}';
  t_follow int[] := '{0,5,25,100,500,1000}';
  t_streak int[] := '{7,30,60,100,200,365}';
  t_members int[] := '{5,10,25,50,100}';
  t_seen int[] := '{5,10,25,50,100}';
  t_funds int[] := '{3,10,25,50}';
  t_insider int[] := '{10,25,50,100,250,500}';
  t_deadline int[] := '{1,4,8,12,20}';
  t_diamond int[] := '{365,730,1095,1825,3650}';
  t_div int[] := '{5,10,15,30,50,100}';
  t_divers int[] := '{10,25,50,100,200}';
  t_parrot int[] := '{3,5,10,20,40}';
  t_trend int[] := '{1,3,5,10,25}';
  t_calm int[] := '{1,3,6,12,24,36}';
  lv int;
begin
  select * into me from profiles where id = p_user;
  if not found then return out; end if;

  select count(*) + 1 into joined_rank from profiles where created_at < me.created_at;
  select min((sp.created_at at time zone 'America/New_York')::date) into first_saved
    from saved_portfolios sp where sp.user_id = p_user and sp.trades > 0;
  -- Held now, and first seen by the database at least 30 days ago.
  select coalesce(array_agg(distinct s.ticker), '{}') into seasoned
    from holding_seen s where s.user_id = p_user and s.shares > 0.000001 and s.first_seen <= today - 30;
  -- Longest a stock has been held without selling any, counted from what the database saw.
  select coalesce(max(today - greatest(s.first_seen, coalesce(s.last_decrease, s.first_seen),
                                       coalesce(bp.first_buy, s.first_seen))), 0)
    into diamond_days
    from holding_seen s
    join saved_portfolios sp on sp.id = s.portfolio_id
    left join lateral (
      select min(case when t ->> 'action' <> 'Sell' and (t ->> 'date') ~ '^\d{4}-\d{2}-\d{2}' then left(t ->> 'date', 10)::date end) first_buy,
             count(*) filter (where t ->> 'action' = 'Sell') sells
      from jsonb_array_elements(case jsonb_typeof(sp.data -> 'transactions') when 'array' then sp.data -> 'transactions' else '[]'::jsonb end) t
      where upper(btrim(t ->> 'ticker')) = s.ticker
    ) bp on true
    where s.user_id = p_user and s.shares > 0.000001 and coalesce(bp.sells, 0) = 0;

  select count(*) filter (where w.kind = 'member'), count(*) filter (where w.kind = 'fund')
    into members, funds from ci_watch w where w.user_id = p_user;
  select count(*) into followers from profile_follows f where f.followee = p_user;
  select count(*) into following_people from profile_follows f where f.follower = p_user;

  select coalesce(max(n), 0) into streak from (
    select count(*) n from (
      select d, d - (row_number() over (order by d))::int grp
      from (select a.key::date d from badge_activity a where a.user_id = p_user and a.kind = 'congress') x
    ) y group by grp
  ) z;
  select count(*) filter (where a.kind = 'fund'), count(*) filter (where a.kind = 'insider'), count(*) filter (where a.kind = 'deadline')
    into funds_seen, insiders_seen, deadlines
    from badge_activity a where a.user_id = p_user;
  select coalesce(max(value) filter (where kind = 'dividends'), 0), coalesce(max(value) filter (where kind = 'sectors'), 0)
    into div_n, sectors_n from badge_claims where user_id = p_user;

  with fund_keys as (
    select w.key from ci_watch w where w.user_id = p_user and w.kind = 'fund'
    union
    (select w.key from ci_watch w where w.kind = 'fund' group by w.key order by count(*) desc limit 5)
  ),
  src as (
    select 'f:' || fp.fund s, fp.ticker t from fund_positions() fp
    where fp.rn = 1 and fp.fund in (select key from fund_keys) and fp.ticker is not null
    union
    select 'm:' || c.bioguide, upper(c.ticker) from congress_trades c
    where c.bioguide in (select w.key from ci_watch w where w.user_id = p_user and w.kind = 'member')
      and c.type = 'purchase' and coalesce(c.trade_date, c.disclosed) >= current_date - 365 and c.ticker is not null
  )
  select coalesce(max(n), 0) into overlap from (select count(distinct t) n from src where t = any(seasoned) group by s) o;

  select count(*) into early from (
    select w.user_id, row_number() over (partition by w.kind, w.key order by w.created_at) rk,
           count(*) over (partition by w.kind, w.key) total
    from ci_watch w where w.kind in ('fund', 'member')
  ) r where r.user_id = p_user and r.rk <= 10 and r.total >= 15;

  -- Calm months: whole months after the first save in which holdings changed on 4 days or fewer.
  select coalesce(max(n), 0) into calm from (
    select count(*) n from (
      select m, (extract(year from m) * 12 + extract(month from m))::int - (row_number() over (order by m))::int grp
      from generate_series(date_trunc('month', first_saved) + interval '1 month', date_trunc('month', today) - interval '1 month', interval '1 month') m
      where first_saved is not null
        and (select count(*) from holding_changes hc where hc.user_id = p_user
             and hc.day >= m::date and hc.day < (m + interval '1 month')::date) <= 4
    ) y group by grp
  ) z;

  fh := me.username is not null and nullif(btrim(coalesce(me.display_name, '')), '') is not null
        and nullif(btrim(coalesce(me.bio, '')), '') is not null and members + funds + following_people > 0;
  select coalesce(max(level), 0) into bug from profile_badges where user_id = p_user and badge = 'bug_hunter';

  lv := case when joined_rank <= 100 then 3 when joined_rank <= 500 then 2 when joined_rank <= 1000 or me.created_at < '2027-04-01' then 1 else 0 end;
  out := out || jsonb_build_object('founding', jsonb_build_object('level', lv, 'value', joined_rank, 'next', null));
  out := out || jsonb_build_object('skin', jsonb_build_object('level', case when first_saved is null then 0 else badge_lvl(today - first_saved + 1, t_skin) end,
           'value', coalesce(today - first_saved + 1, 0), 'next', case when first_saved is null then 1 else badge_next(today - first_saved + 1, t_skin) end));
  out := out || jsonb_build_object('full_house', jsonb_build_object('level', case when fh then badge_lvl(followers, t_follow) else 0 end,
           'value', followers, 'next', case when fh then badge_next(followers, t_follow) end,
           'steps', (me.username is not null)::int + (nullif(btrim(coalesce(me.display_name, '')), '') is not null)::int
                    + (nullif(btrim(coalesce(me.bio, '')), '') is not null)::int + (members + funds + following_people > 0)::int));
  out := out || jsonb_build_object('capitol', jsonb_build_object('level', greatest(badge_lvl(streak, t_streak), badge_lvl(members, t_members)),
           'value', streak, 'next', badge_next(streak, t_streak), 'members', members, 'members_next', badge_next(members, t_members)));
  out := out || jsonb_build_object('whale', jsonb_build_object('level', greatest(badge_lvl(funds_seen, t_seen), badge_lvl(funds, t_funds)),
           'value', funds_seen, 'next', badge_next(funds_seen, t_seen), 'funds', funds, 'funds_next', badge_next(funds, t_funds)));
  out := out || jsonb_build_object('insider', jsonb_build_object('level', badge_lvl(insiders_seen, t_insider), 'value', insiders_seen, 'next', badge_next(insiders_seen, t_insider)));
  out := out || jsonb_build_object('filing_nerd', jsonb_build_object('level', badge_lvl(deadlines, t_deadline), 'value', deadlines, 'next', badge_next(deadlines, t_deadline)));
  out := out || jsonb_build_object('diamond', jsonb_build_object('level', badge_lvl(diamond_days, t_diamond), 'value', diamond_days, 'next', badge_next(diamond_days, t_diamond)));
  out := out || jsonb_build_object('diversifier', jsonb_build_object(
           'level', greatest(badge_lvl(cardinality(seasoned), t_divers), (sectors_n >= 5)::int),
           'value', cardinality(seasoned), 'next', badge_next(cardinality(seasoned), t_divers), 'sectors', sectors_n));
  out := out || jsonb_build_object('copycat', jsonb_build_object('level', badge_lvl(overlap, t_parrot), 'value', overlap, 'next', badge_next(overlap, t_parrot)));
  out := out || jsonb_build_object('dividends', jsonb_build_object('level', badge_lvl(div_n, t_div), 'value', div_n, 'next', badge_next(div_n, t_div)));
  out := out || jsonb_build_object('trendsetter', jsonb_build_object('level', badge_lvl(early, t_trend), 'value', early, 'next', badge_next(early, t_trend)));
  out := out || jsonb_build_object('set_forget', jsonb_build_object('level', badge_lvl(calm, t_calm), 'value', calm, 'next', badge_next(calm, t_calm)));
  out := out || jsonb_build_object('bug_hunter', jsonb_build_object('level', bug, 'value', bug, 'next', null));
  return out;
end $$;
revoke all on function public.badge_status(uuid) from public, anon, authenticated;

-- { badge: { at, level } } for one member.
create or replace function public.badge_map(p_user uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(b.badge, jsonb_build_object('at', b.earned_at, 'level', b.level)), '{}'::jsonb)
  from profile_badges b where b.user_id = p_user;
$$;
revoke all on function public.badge_map(uuid) from public, anon, authenticated;

create or replace function public.refresh_my_badges()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  st jsonb;
  ups jsonb;
begin
  if uid is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  st := badge_status(uid);
  with want as (
    select k badge, (v ->> 'level')::int lvl from jsonb_each(st) e(k, v)
    where k <> 'bug_hunter' and (v ->> 'level')::int > 0
  ),
  prev as (select b.badge, b.level from profile_badges b where b.user_id = uid),
  ins as (
    insert into profile_badges (user_id, badge, level)
    select uid, w.badge, least(w.lvl, 99) from want w
    on conflict (user_id, badge) do update set level = excluded.level, updated_at = now()
      where profile_badges.level < excluded.level
    returning badge, level
  )
  select coalesce(jsonb_agg(jsonb_build_object('badge', i.badge, 'level', i.level, 'from', coalesce(p.level, 0))), '[]'::jsonb)
    into ups from ins i left join prev p on p.badge = i.badge;
  return jsonb_build_object('earned', badge_map(uid), 'progress', st, 'new', ups);
end $$;
revoke all on function public.refresh_my_badges() from public, anon;
grant execute on function public.refresh_my_badges() to authenticated;

-- Deadline visits now count each deadline day, for levels.
-- (note_badge_activity from the earlier migration already stores one row per day.)

drop function if exists public.claim_badges(int, int);
create or replace function public.claim_badges(p_dividend_tickers text[], p_sectors int)
returns void language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  seasoned text[];
  n int;
begin
  if uid is null then return; end if;
  select coalesce(array_agg(distinct s.ticker), '{}') into seasoned
    from holding_seen s where s.user_id = uid and s.shares > 0.000001 and s.first_seen <= badge_today() - 30;
  select count(distinct upper(btrim(x))) into n from unnest(coalesce(p_dividend_tickers, '{}')) x where upper(btrim(x)) = any(seasoned);
  insert into badge_claims (user_id, kind, value) values (uid, 'dividends', n)
    on conflict (user_id, kind) do update set value = excluded.value, updated_at = now();
  if cardinality(seasoned) >= 5 then
    insert into badge_claims (user_id, kind, value) values (uid, 'sectors', least(greatest(coalesce(p_sectors, 0), 0), cardinality(seasoned)))
      on conflict (user_id, kind) do update set value = excluded.value, updated_at = now();
  end if;
end $$;
revoke all on function public.claim_badges(text[], int) from public, anon;
grant execute on function public.claim_badges(text[], int) to authenticated;

-- Badges already earned through the old one-off claim keep their level 1 (rows stay as they are).

create or replace function public.public_badges(name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(b.badge, jsonb_build_object('at', b.earned_at, 'level', b.level)), '{}'::jsonb)
  from profiles p join profile_badges b on b.user_id = p.id
  where p.username = lower(btrim(coalesce(name, ''))) and (p.is_public or p.id = auth.uid());
$$;
revoke all on function public.public_badges(text) from public;
grant execute on function public.public_badges(text) to anon, authenticated, service_role;

drop function if exists public.admin_set_badge(uuid, text, boolean);
create or replace function public.admin_set_badge(p_user uuid, p_badge text, p_level int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  admin profiles%rowtype;
  lv int := greatest(0, least(coalesce(p_level, 0), 99));
begin
  select * into admin from profiles where id = auth.uid() and is_admin;
  if not found then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_badge not in ('bug_hunter') then raise exception 'Unknown badge' using errcode = '22023'; end if;
  if lv = 0 then
    delete from profile_badges where user_id = p_user and badge = p_badge;
  else
    insert into profile_badges (user_id, badge, level) values (p_user, p_badge, lv)
    on conflict (user_id, badge) do update set level = excluded.level, updated_at = now();
  end if;
  insert into admin_actions (admin_id, admin_email, target_user_id, target_email, action, detail)
  values (admin.id, admin.email, p_user, (select email from profiles where id = p_user),
          case when lv = 0 then 'remove_badge' else 'set_badge' end, jsonb_build_object('badge', p_badge, 'level', lv));
  return badge_map(p_user);
end $$;
revoke all on function public.admin_set_badge(uuid, text, int) from public, anon;
grant execute on function public.admin_set_badge(uuid, text, int) to authenticated;

create or replace function public.admin_user_badges(p_user uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return badge_map(p_user);
end $$;
revoke all on function public.admin_user_badges(uuid) from public, anon;
grant execute on function public.admin_user_badges(uuid) to authenticated;
