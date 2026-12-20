-- Clean Books and a public trade-history record. Run after 20270118000000_badge_levels.sql. Safe to run more than once.
--   Members type in their own trade dates, prices and sizes, so someone could move a buy to just before a big run-up
--   to brag about returns. The database can't stop that, but it can see it and show it:
--   * history_edits: each save that changed the past: an existing trade's date, price, shares, ticker or side changed,
--     a trade dated more than 7 days back was added, or one was deleted. New buys and sells don't count, and neither
--     does anything in a portfolio's first 14 days (setting it up) or changes the Folio team makes.
--   * public_record(username): since when the member's portfolio has been on Folio and how often past trades were edited,
--     shown on public profiles.
--   * Clean Books replaces Set & Forget: whole months with no edits to past trades. Buying and selling is always fine.
--   * Diamond Hands levels: 1 month, 3 months, 6 months, 1 year, 3 years without selling.

create table if not exists public.history_edits (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references auth.users (id) on delete cascade,
  portfolio_id uuid references public.saved_portfolios (id) on delete set null,
  day          date not null,
  edited       int not null default 0,
  backdated    int not null default 0,
  removed      int not null default 0,
  created_at   timestamptz not null default now()
);
create index if not exists history_edits_user_idx on public.history_edits (user_id, day desc);
alter table public.history_edits enable row level security;
revoke all on public.history_edits from anon, authenticated;
grant all on public.history_edits to service_role;

-- Set & Forget is retired (it rewarded not trading, which isn't the point).
delete from public.profile_badges where badge = 'set_forget';

create or replace function public.tx_date(t jsonb)
returns date language sql immutable as $$
  select case when (t ->> 'date') ~ '^\d{4}-\d{2}-\d{2}' then left(t ->> 'date', 10)::date end
$$;

-- Counts edits to the past in one save of a member's own portfolio.
create or replace function public.track_history_edits()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  today date := badge_today();
  cutoff date := badge_today() - 7;
  e int; b int; r int;
begin
  if auth.uid() is null or auth.uid() <> new.user_id then return null; end if;   -- admin tools and scripts
  if old.created_at > now() - interval '14 days' then return null; end if;        -- still setting it up
  with o as (
    select coalesce(t ->> 'id', md5(t::text)) k, t
    from jsonb_array_elements(case jsonb_typeof(old.data -> 'transactions') when 'array' then old.data -> 'transactions' else '[]'::jsonb end) t
  ), n as (
    select coalesce(t ->> 'id', md5(t::text)) k, t
    from jsonb_array_elements(case jsonb_typeof(new.data -> 'transactions') when 'array' then new.data -> 'transactions' else '[]'::jsonb end) t
  )
  select
    count(*) filter (where o.k is not null and n.k is not null
      and (o.t ->> 'date', o.t ->> 'price', o.t ->> 'shares', upper(o.t ->> 'ticker'), o.t ->> 'action')
          is distinct from (n.t ->> 'date', n.t ->> 'price', n.t ->> 'shares', upper(n.t ->> 'ticker'), n.t ->> 'action')
      and least(tx_date(o.t), tx_date(n.t)) < cutoff),
    count(*) filter (where o.k is null and tx_date(n.t) < cutoff),
    count(*) filter (where n.k is null and tx_date(o.t) < cutoff)
  into e, b, r
  from o full join n on o.k = n.k;
  if e + b + r > 0 then
    insert into history_edits (user_id, portfolio_id, day, edited, backdated, removed) values (new.user_id, new.id, today, e, b, r);
  end if;
  return null;
end $$;
drop trigger if exists track_history_edits on public.saved_portfolios;
create trigger track_history_edits after update of data on public.saved_portfolios
  for each row execute function public.track_history_edits();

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
  clean int;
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
  t_diamond int[] := '{30,90,180,365,1095}';
  t_div int[] := '{5,10,15,30,50,100}';
  t_divers int[] := '{10,25,50,100,200}';
  t_parrot int[] := '{3,5,10,20,40}';
  t_trend int[] := '{1,3,5,10,25}';
  t_clean int[] := '{1,3,6,12,24,36}';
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

  -- Clean months: whole months after the first save with no edits to past trades.
  select coalesce(max(n), 0) into clean from (
    select count(*) n from (
      select m, (extract(year from m) * 12 + extract(month from m))::int - (row_number() over (order by m))::int grp
      from generate_series(date_trunc('month', first_saved) + interval '1 month', date_trunc('month', today) - interval '1 month', interval '1 month') m
      where first_saved is not null
        and not exists (select 1 from history_edits he where he.user_id = p_user
                        and he.day >= m::date and he.day < (m + interval '1 month')::date)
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
  out := out || jsonb_build_object('clean_books', jsonb_build_object('level', badge_lvl(clean, t_clean), 'value', clean, 'next', badge_next(clean, t_clean)));
  out := out || jsonb_build_object('bug_hunter', jsonb_build_object('level', bug, 'value', bug, 'next', null));
  return out;
end $$;
revoke all on function public.badge_status(uuid) from public, anon, authenticated;

-- On a public profile: since when the portfolio has been tracked on Folio, and edits to past trades.
create or replace function public.public_record(name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'since', (select min((sp.created_at at time zone 'America/New_York')::date) from saved_portfolios sp where sp.user_id = p.id and sp.trades > 0),
    'edits_90', (select coalesce(sum(h.edited + h.backdated + h.removed), 0) from history_edits h where h.user_id = p.id and h.day >= badge_today() - 90),
    'saves_90', (select count(*) from history_edits h where h.user_id = p.id and h.day >= badge_today() - 90),
    'edits_all', (select coalesce(sum(h.edited + h.backdated + h.removed), 0) from history_edits h where h.user_id = p.id),
    'last_edit', (select max(h.day) from history_edits h where h.user_id = p.id))
  from profiles p
  where p.username = lower(btrim(coalesce(name, ''))) and (p.is_public or p.id = auth.uid());
$$;
revoke all on function public.public_record(text) from public;
grant execute on function public.public_record(text) to anon, authenticated, service_role;
