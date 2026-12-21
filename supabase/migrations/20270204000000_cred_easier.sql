-- Easier Cred while Folio is small. Run after 20270203000000_bio_links.sql. Safe to run more than once.
--
--  * Tiers: just a 30-day minimum for now (Contributor 10, Trusted 40, Top voice 100). The "top X% of members"
--    part is off, and so are ranks ("#1 of 1"). Both live in cred_tier_settings, so they can change later:
--      update public.cred_tier_settings set use_rank = true, contributor = 25 where id = 1;
--  * Welcome: +10 once, the first time a profile has a username, a bio and is public. Members who already
--    have all three get it now.
--  * Clean Books months: +10 (was +5).
--  * Monthly reports: members can switch on a report of their holdings as of each month end. It's public 14 days
--    after the month ends, and +10 Cred if filed within 45 days of the month end. Separate from the profile's
--    live, delayed or quarterly setting.
--  * Follow-back: accounts with auto_follow on (see 20270123000000_creator_follow.sql) now also follow every
--    new member, and every existing member once, now. A real follow, so +2 Cred to each member.

-- ---------------------------------------------------------------------------------------------------
-- Tier settings
-- ---------------------------------------------------------------------------------------------------
create table if not exists public.cred_tier_settings (
  id          int primary key default 1 check (id = 1),
  contributor int not null default 10 check (contributor > 0),
  trusted     int not null default 40,
  top_voice   int not null default 100,
  use_rank    boolean not null default false,   -- also require the top 50% / 15% / 3% of members
  updated_at  timestamptz not null default now(),
  check (trusted > contributor and top_voice > trusted)
);
insert into public.cred_tier_settings (id) values (1) on conflict (id) do nothing;
alter table public.cred_tier_settings enable row level security;
revoke all on public.cred_tier_settings from anon, authenticated;

-- ---------------------------------------------------------------------------------------------------
-- Welcome bonus: stamped once, the first time username + bio + public are all set.
-- ---------------------------------------------------------------------------------------------------
alter table public.profiles add column if not exists welcome_at timestamptz;

create or replace function public.profiles_welcome_stamp()
returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then new.welcome_at := old.welcome_at; else new.welcome_at := null; end if;
  if new.welcome_at is null and new.username is not null and new.is_public and nullif(btrim(coalesce(new.bio, '')), '') is not null then
    new.welcome_at := now();
  end if;
  return new;
end $$;
-- Named to run after profiles_display_name_guard, which tidies the bio first.
drop trigger if exists profiles_welcome_stamp on public.profiles;
create trigger profiles_welcome_stamp before insert or update on public.profiles
  for each row execute function public.profiles_welcome_stamp();

-- Members who already qualify get it today (a direct update, so the trigger's copy-from-old rule is skipped).
alter table public.profiles disable trigger profiles_welcome_stamp;
update public.profiles set welcome_at = now()
 where welcome_at is null and username is not null and is_public and nullif(btrim(coalesce(bio, '')), '') is not null;
alter table public.profiles enable trigger profiles_welcome_stamp;

-- ---------------------------------------------------------------------------------------------------
-- Monthly reports
-- ---------------------------------------------------------------------------------------------------
create table if not exists public.monthly_report_settings (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  enabled    boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.monthly_report_settings enable row level security;
revoke all on public.monthly_report_settings from anon, authenticated;

create table if not exists public.monthly_reports (
  user_id    uuid not null references auth.users (id) on delete cascade,
  period     date not null check (period = (date_trunc('month', period) + interval '1 month - 1 day')::date),  -- a month end
  snapshot   jsonb not null,
  filed_at   timestamptz not null default now(),
  amended_at timestamptz,
  primary key (user_id, period)
);
alter table public.monthly_reports enable row level security;
revoke all on public.monthly_reports from anon, authenticated;
grant all on public.monthly_reports to service_role;

-- Today in New York, and the month ends a report can be filed for today (ended, at most 45 days ago).
create or replace function public.monthly_report_open_periods()
returns setof date language sql stable set search_path = public as $$
  select m::date from (
    select (date_trunc('month', (now() at time zone 'America/New_York')::date) - interval '1 day') as m
    union all
    select (date_trunc('month', (now() at time zone 'America/New_York')::date) - interval '1 month' - interval '1 day')
  ) x
  where (now() at time zone 'America/New_York')::date <= m::date + 45;
$$;

-- Your monthly report status: on or off, which month ends are filed, and which can still be filed.
create or replace function public.my_monthly_reports()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null then null else jsonb_build_object(
    'enabled', coalesce((select enabled from public.monthly_report_settings where user_id = auth.uid()), false),
    'filed', coalesce((select jsonb_agg(jsonb_build_object('period', period, 'filed_at', filed_at,
                         'public_at', period + 14, 'on_time', filed_at <= period + interval '46 days') order by period desc)
                       from (select * from public.monthly_reports where user_id = auth.uid() order by period desc limit 12) r), '[]'::jsonb),
    'open', coalesce((select jsonb_agg(p order by p desc) from public.monthly_report_open_periods() p), '[]'::jsonb)
  ) end;
$$;
revoke execute on function public.my_monthly_reports() from public, anon;
grant execute on function public.my_monthly_reports() to authenticated;

create or replace function public.set_monthly_reports(on_off boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in first.'; end if;
  insert into public.monthly_report_settings (user_id, enabled) values (auth.uid(), coalesce(on_off, false))
  on conflict (user_id) do update set enabled = excluded.enabled, updated_at = now();
  return public.my_monthly_reports();
end $$;
revoke execute on function public.set_monthly_reports(boolean) from public, anon;
grant execute on function public.set_monthly_reports(boolean) to authenticated;

-- File (or correct) the report for a month end. The page builds the snapshot as of snapshot.asOf.
create or replace function public.file_monthly_report(p_snapshot jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  per date;
  snap jsonb := case when jsonb_typeof(p_snapshot) = 'object' then p_snapshot else '{}'::jsonb end;
  s public.profile_showcase;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in first.'; end if;
  if not coalesce((select enabled from public.monthly_report_settings where user_id = me), false) then
    raise exception 'off' using errcode = 'P0001', hint = 'Monthly reports are off.';
  end if;
  select * into s from public.profile_showcase where user_id = me;
  if s.user_id is null or not s.enabled or s.holdings = 'none' then
    raise exception 'not_shared' using errcode = 'P0001', hint = 'Show your portfolio and its holdings on your profile to file monthly reports.';
  end if;
  if coalesce(snap ->> 'asOf', '') !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'bad_date' using errcode = 'P0001', hint = 'The report needs a month-end date.';
  end if;
  per := (snap ->> 'asOf')::date;
  if per not in (select public.monthly_report_open_periods()) then
    raise exception 'closed' using errcode = 'P0001', hint = 'Reports can be filed for a month that has ended, up to 45 days later.';
  end if;
  if jsonb_typeof(snap -> 'holdings') <> 'array' or jsonb_array_length(snap -> 'holdings') = 0 then
    raise exception 'empty' using errcode = 'P0001', hint = 'The report has no holdings.';
  end if;
  snap := snap - 'series' - 'trades' - 'radar' - 'returns' - 'bench' - 'value' - 'gain';
  if not s.show_size then snap := snap - 'size'; end if;
  if pg_column_size(snap) > 50000 then raise exception 'too_large' using errcode = 'P0001', hint = 'The report is too large.'; end if;
  insert into public.monthly_reports (user_id, period, snapshot) values (me, per, snap)
  on conflict (user_id, period) do update
    set snapshot = excluded.snapshot,
        amended_at = case when monthly_reports.snapshot -> 'holdings' is distinct from excluded.snapshot -> 'holdings' then now() else monthly_reports.amended_at end;
  return public.my_monthly_reports();
end $$;
revoke execute on function public.file_monthly_report(jsonb) from public, anon;
grant execute on function public.file_monthly_report(jsonb) to authenticated;

-- A member's monthly reports, newest first (up to 12), once each is 14 days past its month end.
-- Public profiles sharing holdings only; your own include ones not public yet.
create or replace function public.public_monthly_reports(name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'period', r.period, 'filed_at', r.filed_at, 'amended_at', r.amended_at, 'public_at', r.period + 14,
           'snapshot', public.visible_holdings(p.id, r.snapshot, s)) order by r.period desc), '[]'::jsonb)
  from public.profiles p
  join public.profile_showcase s on s.user_id = p.id
  join lateral (select * from public.monthly_reports r where r.user_id = p.id
                  and (p.id = auth.uid() or r.period + 14 <= (now() at time zone 'America/New_York')::date)
                order by r.period desc limit 12) r on true
  where p.username = lower(btrim(coalesce(name, '')))
    and (p.is_public or p.id = auth.uid())
    and s.enabled and s.holdings <> 'none';
$$;
revoke execute on function public.public_monthly_reports(text) from public;
grant execute on function public.public_monthly_reports(text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------
-- Follow-back: auto_follow accounts follow each new member, and every existing member once now.
-- Direct inserts, so the follower's follow limit doesn't apply. Alerts stay off (notify defaults to false).
-- ---------------------------------------------------------------------------------------------------
create or replace function public.auto_follow_creators()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- The new member follows the creators (as before)...
  insert into public.profile_follows (follower, followee)
  select new.id, p.id from public.profiles p
   where p.auto_follow and p.is_public and p.username is not null and p.id <> new.id
  on conflict do nothing;
  -- ...and the creators follow the new member back.
  insert into public.profile_follows (follower, followee)
  select p.id, new.id from public.profiles p
   where p.auto_follow and p.id <> new.id
  on conflict do nothing;
  return new;
exception when others then
  return new; -- never let this block a sign-up
end $$;

insert into public.profile_follows (follower, followee)
select c.id, m.id from public.profiles c cross join public.profiles m
 where c.auto_follow and m.id <> c.id
on conflict do nothing;

-- ---------------------------------------------------------------------------------------------------
-- The ledger, with the new kinds and amounts. Same columns as 20270130000000_cred.sql.
-- ---------------------------------------------------------------------------------------------------
create or replace view public.cred_ledger as
with voters as (
  select p.id from public.profiles p
  where p.username is not null and p.created_at <= now() - interval '7 days'
    and exists (select 1 from public.saved_portfolios sp where sp.user_id = p.id and sp.trades > 0)
),
v1 as (   -- at most 10 counted votes from one member to one author per month
  select v.author, v.target, v.created_at,
         row_number() over (partition by v.voter, v.author, date_trunc('month', v.created_at) order by v.created_at) as n
  from public.cred_votes v join voters on voters.id = v.voter
),
v2 as (   -- at most 100 a day per author
  select author, target, created_at,
         row_number() over (partition by author, (created_at at time zone 'America/New_York')::date order by created_at) as n
  from v1 where n <= 10
),
first_saved as (
  select sp.user_id, min((sp.created_at at time zone 'America/New_York')::date) as d
  from public.saved_portfolios sp where sp.trades > 0 group by sp.user_id
)
select author as user_id, 'upvote'::text as kind, 1 as amount, created_at as at, target as ref
  from v2 where n <= 100
union all
select f.followee, 'follower', 2, f.created_at, null
  from public.profile_follows f
  join voters on voters.id = f.follower
  join public.profiles fp on fp.id = f.follower
  where f.created_at > fp.created_at + interval '5 minutes'      -- skip the auto-follow made at sign-up
union all
select fl.user_id, 'report', 10, fl.filed_at, fl.period::text
  from public.profile_filings fl
  where fl.filed_at <= fl.period + interval '46 days'
union all
select mr.user_id, 'monthly_report', 10, mr.filed_at, mr.period::text
  from public.monthly_reports mr
  where mr.filed_at <= mr.period + interval '46 days'
union all
select p.id, 'welcome', 10, p.welcome_at, null
  from public.profiles p
  where p.welcome_at is not null
union all
select fs.user_id, 'clean_month', 10, (m + interval '1 month')::timestamptz, to_char(m, 'YYYY-MM')
  from first_saved fs
  cross join lateral generate_series(date_trunc('month', fs.d::timestamp) + interval '1 month',
                                     date_trunc('month', now() at time zone 'America/New_York') - interval '1 month',
                                     interval '1 month') m
  where not exists (select 1 from public.history_edits he where he.user_id = fs.user_id
                    and he.day >= m::date and he.day < (m + interval '1 month')::date)
union all
select b.user_id, 'badge', 5, b.earned_at, b.badge
  from public.profile_badges b
union all
select pi.user_id, 'broker', 25, min(pi.created_at), null
  from public.plaid_items pi
  where exists (select 1 from public.broker_accounts ba where ba.item = pi.id)
  group by pi.user_id
union all
select he.user_id, 'edit', -least(25, 5 * sum(he.edited + he.backdated + he.removed))::int, min(he.created_at), he.day::text
  from public.history_edits he
  group by he.user_id, he.day
  having sum(he.edited + he.backdated + he.removed) > 0
union all
select a.user_id, 'adjustment', a.amount, a.created_at, a.reason
  from public.cred_adjustments a;

revoke all on public.cred_ledger from public, anon, authenticated;
grant select on public.cred_ledger to service_role;

-- Totals and tier for every member who has any Cred, using cred_tier_settings.
create or replace function public.cred_board()
returns table (user_id uuid, cred int, month int, tier text, month_rank int, active int)
language sql stable security definer set search_path = public as $$
  with st as (select * from public.cred_tier_settings where id = 1),
  t as (
    select l.user_id, sum(l.amount)::int as cred,
           coalesce(sum(l.amount) filter (where l.at > now() - interval '30 days'), 0)::int as month
    from public.cred_ledger l group by l.user_id
  ),
  r as (
    select t.*, (rank() over (order by t.month desc))::int as month_rank,
           (count(*) filter (where t.month > 0) over ())::int as active
    from t
  )
  select r.user_id, greatest(r.cred, 0), r.month,
         case
           when r.month >= st.top_voice   and (not st.use_rank or r.month_rank <= greatest(1, ceil(r.active * 0.03))) then 'top_voice'
           when r.month >= st.trusted     and (not st.use_rank or r.month_rank <= greatest(1, ceil(r.active * 0.15))) then 'trusted'
           when r.month >= st.contributor and (not st.use_rank or r.month_rank <= greatest(1, ceil(r.active * 0.50))) then 'contributor'
         end,
         r.month_rank, r.active
  from r cross join st;
$$;
revoke execute on function public.cred_board() from public, anon, authenticated;
grant execute on function public.cred_board() to service_role;

-- Your own Cred. With use_rank off, rank and active are null and tiers carry top = null.
create or replace function public.my_cred()
returns jsonb language sql stable security definer set search_path = public as $$
  with st as (select * from public.cred_tier_settings where id = 1),
       b as (select * from public.cred_board()),
       me as (select * from b where b.user_id = auth.uid()),
       act as (select coalesce(max(active), 0) as active from b),
       need as (
         select k, minimum, pct,
                case when (select use_rank from st) then
                  greatest(minimum, coalesce((select b.month from b where b.month > 0 order by b.month desc
                                              offset greatest(1, ceil((select active from act) * pct))::int - 1 limit 1), minimum))
                else minimum end as needs
         from (select 'contributor' as k, contributor as minimum, 0.50 as pct from st
               union all select 'trusted', trusted, 0.15 from st
               union all select 'top_voice', top_voice, 0.03 from st) v
       )
  select case when auth.uid() is null then null else jsonb_build_object(
    'cred', coalesce((select cred from me), 0),
    'month', coalesce((select month from me), 0),
    'tier', (select tier from me),
    'rank', case when (select use_rank from st) then (select month_rank from me) end,
    'active', case when (select use_rank from st) then (select active from act) end,
    'use_rank', (select use_rank from st),
    'can_vote', public.cred_voter_ok(auth.uid()),
    'tiers', (select jsonb_agg(jsonb_build_object('tier', k, 'min', minimum, 'top', case when (select use_rank from st) then pct end, 'needs', needs) order by minimum) from need),
    'by_kind', coalesce((select jsonb_object_agg(kind, jsonb_build_object('total', total, 'month', month))
                         from (select kind, sum(amount)::int as total,
                                      coalesce(sum(amount) filter (where at > now() - interval '30 days'), 0)::int as month
                               from public.cred_ledger where user_id = auth.uid() group by kind) k), '{}'::jsonb),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('kind', kind, 'amount', amount, 'at', at, 'ref', ref) order by at desc)
                        from (select * from public.cred_ledger where user_id = auth.uid() order by at desc limit 25) r), '[]'::jsonb)
  ) end;
$$;
revoke execute on function public.my_cred() from public, anon;
grant execute on function public.my_cred() to authenticated;
