-- Profile badges: small achievements shown on a member's profile.
--   profile_badges: badges a member has earned. Once earned, a badge stays, even if the reason goes away later.
--   badge_activity: things the app saw a member do that the database can't see on its own
--     (days they checked Congress trades, funds and insider trades they opened, visits on 13F deadline days).
--     Dates come from the database clock, so they can't be backdated.
--   badge_status(user): where a member stands on every badge (used for progress bars).
--   refresh_my_badges(): awards what the signed-in member qualifies for and returns their badges and progress.
--   note_badge_activity(kind, key): records one of the activities above.
--   claim_badges(dividend_payers, sectors): two counts only the app knows (it has the quotes), checked against
--     the member's saved holdings.
--   public_badges(username): a public profile's earned badges.
--   admin_set_badge(user, badge, on): admins hand out badges that need a person to judge (Bug Hunter).
-- Safe to run more than once.

create table if not exists public.profile_badges (
  user_id   uuid not null references auth.users (id) on delete cascade,
  badge     text not null check (badge ~ '^[a-z_]{2,24}$'),
  earned_at timestamptz not null default now(),
  primary key (user_id, badge)
);
alter table public.profile_badges enable row level security;
revoke all on public.profile_badges from anon, authenticated;
grant all on public.profile_badges to service_role;

create table if not exists public.badge_activity (
  user_id    uuid not null references auth.users (id) on delete cascade,
  kind       text not null check (kind in ('congress', 'fund', 'insider', 'deadline', 'claim')),
  key        text not null check (char_length(key) between 1 and 40),
  created_at timestamptz not null default now(),
  primary key (user_id, kind, key)
);
alter table public.badge_activity enable row level security;
revoke all on public.badge_activity from anon, authenticated;
grant all on public.badge_activity to service_role;

-- 13F filings are due 45 days after each quarter ends: Feb 14, May 15, Aug 14 and Nov 14,
-- moved to the Monday when that falls on a weekend.
create or replace function public.is_13f_deadline(d date)
returns boolean language sql immutable set search_path = public as $$
  select exists (
    select 1
    from unnest(array[make_date(extract(year from d)::int, 2, 14), make_date(extract(year from d)::int, 5, 15),
                      make_date(extract(year from d)::int, 8, 14), make_date(extract(year from d)::int, 11, 14)]) due
    where d = due + case extract(isodow from due) when 6 then 2 when 7 then 1 else 0 end
  );
$$;

-- A member's held tickers and their buy history, from every saved portfolio.
create or replace function public.badge_positions(p_user uuid)
returns table (portfolio uuid, ticker text, held numeric, first_buy date, sells int)
language sql stable security definer set search_path = public as $$
  select sp.id, upper(btrim(t ->> 'ticker')),
         sum(case when t ->> 'action' = 'Sell' then -1 else 1 end
             * case when (t ->> 'shares') ~ '^[0-9]+(\.[0-9]+)?([eE][-+]?[0-9]+)?$' then (t ->> 'shares')::numeric else 0 end),
         min(case when t ->> 'action' <> 'Sell' and (t ->> 'date') ~ '^\d{4}-\d{2}-\d{2}' then left(t ->> 'date', 10)::date end),
         count(*) filter (where t ->> 'action' = 'Sell')::int
  from saved_portfolios sp
  cross join jsonb_array_elements(case jsonb_typeof(sp.data -> 'transactions') when 'array' then sp.data -> 'transactions' else '[]'::jsonb end) t
  where sp.user_id = p_user and coalesce(btrim(t ->> 'ticker'), '') <> ''
  group by sp.id, upper(btrim(t ->> 'ticker'));
$$;
revoke all on function public.badge_positions(uuid) from public, anon, authenticated;

-- Where a member stands on each badge: { badge: { ok, have, need } }.
create or replace function public.badge_status(p_user uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me profiles%rowtype;
  joined_rank int;
  trades int;
  held text[];
  diamond boolean;
  members int; funds int; people int;
  streak int; funds_seen int; insiders_seen int; deadline boolean;
  claim_div boolean; claim_sectors boolean;
  overlap int;
  trend boolean;
  fh int;
begin
  select * into me from profiles where id = p_user;
  if not found then return '{}'::jsonb; end if;

  select count(*) + 1 into joined_rank from profiles where created_at < me.created_at;
  select coalesce(sum(sp.trades), 0) into trades from saved_portfolios sp where sp.user_id = p_user;
  select coalesce(array_agg(distinct bp.ticker), '{}') into held from badge_positions(p_user) bp where bp.held > 0.000001;
  select exists (select 1 from badge_positions(p_user) bp
                 where bp.held > 0.000001 and bp.sells = 0 and bp.first_buy <= current_date - 365) into diamond;

  select count(*) filter (where w.kind = 'member'), count(*) filter (where w.kind = 'fund')
    into members, funds from ci_watch w where w.user_id = p_user;
  select count(*) into people from profile_follows f where f.follower = p_user;

  -- Longest run of back-to-back days spent on Congress trades.
  select coalesce(max(n), 0) into streak from (
    select count(*) n from (
      select d, d - (row_number() over (order by d))::int grp
      from (select a.key::date d from badge_activity a where a.user_id = p_user and a.kind = 'congress') x
    ) y group by grp
  ) z;
  select count(*) filter (where a.kind = 'fund'), count(*) filter (where a.kind = 'insider'),
         bool_or(a.kind = 'deadline'),
         bool_or(a.kind = 'claim' and a.key = 'dividends'), bool_or(a.kind = 'claim' and a.key = 'sectors')
    into funds_seen, insiders_seen, deadline, claim_div, claim_sectors
    from badge_activity a where a.user_id = p_user;

  -- Most stocks shared with one fund (one you follow, or one of Folio's five most followed)
  -- or one member of Congress you follow (what they bought in the last year).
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
  select coalesce(max(n), 0) into overlap from (select count(distinct t) n from src where t = any(held) group by s) o;

  -- Among the first 10 to follow a fund or member of Congress that 15 or more people follow now.
  select exists (
    select 1 from (
      select w.user_id, row_number() over (partition by w.kind, w.key order by w.created_at) rk,
             count(*) over (partition by w.kind, w.key) total
      from ci_watch w where w.kind in ('fund', 'member')
    ) r where r.user_id = p_user and r.rk <= 10 and r.total >= 15
  ) into trend;

  fh := (me.username is not null)::int + (nullif(btrim(coalesce(me.display_name, '')), '') is not null)::int
      + (nullif(btrim(coalesce(me.bio, '')), '') is not null)::int + (members + funds + people > 0)::int;

  return jsonb_build_object(
    'founding',    jsonb_build_object('ok', joined_rank <= 1000 or me.created_at < '2027-04-01', 'have', joined_rank, 'need', 1000),
    'skin',        jsonb_build_object('ok', trades > 0, 'have', least(trades, 1), 'need', 1),
    'full_house',  jsonb_build_object('ok', fh = 4, 'have', fh, 'need', 4),
    'capitol',     jsonb_build_object('ok', members >= 5 or streak >= 7, 'have', greatest(least(streak, 7), least(members, 5) * 7 / 5), 'need', 7,
                                      'members', members, 'streak', streak),
    'whale',       jsonb_build_object('ok', funds >= 3 or funds_seen >= 5, 'have', greatest(least(funds_seen, 5), least(funds, 3) * 5 / 3), 'need', 5,
                                      'funds', funds, 'seen', funds_seen),
    'insider',     jsonb_build_object('ok', insiders_seen >= 10, 'have', least(insiders_seen, 10), 'need', 10),
    'filing_nerd', jsonb_build_object('ok', coalesce(deadline, false), 'have', coalesce(deadline, false)::int, 'need', 1),
    'diamond',     jsonb_build_object('ok', diamond, 'have', diamond::int, 'need', 1),
    'diversifier', jsonb_build_object('ok', cardinality(held) >= 10 or coalesce(claim_sectors, false), 'have', least(cardinality(held), 10), 'need', 10),
    'copycat',     jsonb_build_object('ok', overlap >= 3, 'have', least(overlap, 3), 'need', 3),
    'dividends',   jsonb_build_object('ok', coalesce(claim_div, false), 'have', coalesce(claim_div, false)::int, 'need', 1),
    'trendsetter', jsonb_build_object('ok', trend, 'have', trend::int, 'need', 1),
    'bug_hunter',  jsonb_build_object('ok', false, 'have', 0, 'need', 1)
  );
end $$;
revoke all on function public.badge_status(uuid) from public, anon, authenticated;

create or replace function public.refresh_my_badges()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  st jsonb;
  fresh text[];
begin
  if uid is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  st := badge_status(uid);
  with ins as (
    insert into profile_badges (user_id, badge)
    select uid, k from jsonb_each(st) e(k, v) where (v ->> 'ok')::boolean
    on conflict do nothing
    returning badge
  ) select coalesce(array_agg(badge), '{}') into fresh from ins;
  return jsonb_build_object(
    'earned', coalesce((select jsonb_object_agg(b.badge, b.earned_at) from profile_badges b where b.user_id = uid), '{}'::jsonb),
    'progress', st,
    'new', to_jsonb(fresh)
  );
end $$;
revoke all on function public.refresh_my_badges() from public, anon;
grant execute on function public.refresh_my_badges() to authenticated;

create or replace function public.note_badge_activity(p_kind text, p_key text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  today date := (now() at time zone 'America/New_York')::date;
  k text;
begin
  if uid is null then return; end if;
  if p_kind = 'congress' then k := today::text;
  elsif p_kind = 'deadline' then
    if not is_13f_deadline(today) then return; end if;
    k := today::text;
  elsif p_kind in ('fund', 'insider') then
    k := btrim(coalesce(p_key, ''));
    if k !~ '^[A-Za-z0-9_.:-]{1,40}$' then return; end if;
  else return;
  end if;
  if (select count(*) from badge_activity a where a.user_id = uid and a.kind = p_kind) >= 400 then return; end if;
  insert into badge_activity (user_id, kind, key) values (uid, p_kind, k) on conflict do nothing;
end $$;
revoke all on function public.note_badge_activity(text, text) from public, anon;
grant execute on function public.note_badge_activity(text, text) to authenticated;

-- Counts that need live quotes (dividend payers, sectors). The member must hold at least 5 stocks.
create or replace function public.claim_badges(p_dividend_payers int, p_sectors int)
returns void language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  n int;
begin
  if uid is null then return; end if;
  select count(distinct ticker) into n from badge_positions(uid) where held > 0.000001;
  if n < 5 then return; end if;
  if coalesce(p_dividend_payers, 0) >= 5 and p_dividend_payers <= n then
    insert into badge_activity (user_id, kind, key) values (uid, 'claim', 'dividends') on conflict do nothing;
  end if;
  if coalesce(p_sectors, 0) >= 5 and p_sectors <= n then
    insert into badge_activity (user_id, kind, key) values (uid, 'claim', 'sectors') on conflict do nothing;
  end if;
end $$;
revoke all on function public.claim_badges(int, int) from public, anon;
grant execute on function public.claim_badges(int, int) to authenticated;

create or replace function public.public_badges(name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(b.badge, b.earned_at), '{}'::jsonb)
  from profiles p join profile_badges b on b.user_id = p.id
  where p.username = lower(btrim(coalesce(name, ''))) and (p.is_public or p.id = auth.uid());
$$;
revoke all on function public.public_badges(text) from public;
grant execute on function public.public_badges(text) to anon, authenticated, service_role;

-- Admin-only: give or take back a badge a person has to judge. Logged in admin_actions.
create or replace function public.admin_set_badge(p_user uuid, p_badge text, p_on boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  admin profiles%rowtype;
begin
  select * into admin from profiles where id = auth.uid() and is_admin;
  if not found then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_badge not in ('bug_hunter') then raise exception 'Unknown badge' using errcode = '22023'; end if;
  if p_on then
    insert into profile_badges (user_id, badge) values (p_user, p_badge) on conflict do nothing;
  else
    delete from profile_badges where user_id = p_user and badge = p_badge;
  end if;
  insert into admin_actions (admin_id, admin_email, target_user_id, target_email, action, detail)
  values (admin.id, admin.email, p_user, (select email from profiles where id = p_user),
          case when p_on then 'grant_badge' else 'remove_badge' end, jsonb_build_object('badge', p_badge));
  return coalesce((select jsonb_object_agg(b.badge, b.earned_at) from profile_badges b where b.user_id = p_user), '{}'::jsonb);
end $$;
revoke all on function public.admin_set_badge(uuid, text, boolean) from public, anon;
grant execute on function public.admin_set_badge(uuid, text, boolean) to authenticated;

-- Admin-only: a member's earned badges, for the Studio account page.
create or replace function public.admin_user_badges(p_user uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return coalesce((select jsonb_object_agg(b.badge, b.earned_at) from profile_badges b where b.user_id = p_user), '{}'::jsonb);
end $$;
revoke all on function public.admin_user_badges(uuid) from public, anon;
grant execute on function public.admin_user_badges(uuid) to authenticated;
