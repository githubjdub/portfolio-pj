-- Sharing your holdings is the report. One choice and one reward: whoever shares their holdings gets a dated report of them, filed by itself,
-- and 10 Cred for each.
--   Live to 45 days: one for every month end. Public three weeks later, or after the member's own wait when that's longer.
--   Quarterly: one for every quarter end, public 45 days later, the one their profile shows anyway. It counts while it's the newest report.
--     (Before, it only counted when it was filed on the first day it could be, so almost nobody got the Cred.)
-- Members who were sharing already and never turned monthly reports on keep them off, with one tap to turn them on. For everyone who starts
-- sharing from now on they're on, with one tap to turn them off. A quarterly profile that had turned monthly reports on keeps those.
-- Run after 20270316000000_friend_limit_weekly.sql. Safe to run more than once.

-- Only the first time: nobody who's sharing today starts posting reports without having asked for it.
do $$ begin
  if to_regclass('public.member_reports') is null then
    insert into public.monthly_report_settings (user_id, enabled)
    select s.user_id, false from public.profile_showcase s where s.enabled and s.holdings <> 'none' and s.delay_days <> 90
    on conflict (user_id) do nothing;
  end if;
end $$;

-- How often a member's holdings are reported: 'month', 'quarter', or null when they aren't. p_monthly: what they chose, null when they never did.
create or replace function public.report_pace(p_on boolean, p_holdings text, p_delay int, p_monthly boolean)
returns text language sql immutable set search_path = public as $$
  select case when not coalesce(p_on, false) or coalesce(p_holdings, 'none') = 'none' then null
              when p_delay = 90 then case when p_monthly then 'month' else 'quarter' end
              when coalesce(p_monthly, true) then 'month' end;
$$;
revoke execute on function public.report_pace(boolean, text, int, boolean) from public, anon, authenticated;
grant execute on function public.report_pace(boolean, text, int, boolean) to service_role;

-- Every report that counts under its member's choices of today, and the first day others may see it. Only functions read this.
create or replace view public.member_reports as
select s.user_id, r.period, r.snapshot, r.filed_at, r.amended_at, 'month'::text as pace,
       r.period + greatest(21, case when s.delay_days < 90 then s.delay_days else 0 end) as public_on,
       r.filed_at <= r.period + interval '46 days' as on_time
from public.profile_showcase s
left join public.monthly_report_settings ms on ms.user_id = s.user_id
join public.monthly_reports r on r.user_id = s.user_id
where public.report_pace(s.enabled, s.holdings, s.delay_days, ms.enabled) = 'month'
union all
select s.user_id, f.period, f.snapshot, f.filed_at, f.amended_at, 'quarter',
       f.period + 45, f.period = public.showcase_report_date((f.filed_at at time zone 'UTC')::date)
from public.profile_showcase s
left join public.monthly_report_settings ms on ms.user_id = s.user_id
join public.profile_filings f on f.user_id = s.user_id
where public.report_pace(s.enabled, s.holdings, s.delay_days, ms.enabled) = 'quarter'
  and jsonb_array_length(f.snapshot -> 'holdings') > 0 and f.period = (date_trunc('quarter', f.period::timestamp) + interval '3 months' - interval '1 day')::date;
revoke all on public.member_reports from public, anon, authenticated;
grant select on public.member_reports to service_role;

-- The signed-in member's reports. enabled: month ends are filed for them. pace: how often their holdings are reported now. chosen: what they
-- picked about monthly ones, null when they never did.
create or replace function public.my_monthly_reports()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null then null else (
    select jsonb_build_object('enabled', coalesce(m.pace = 'month', false), 'pace', m.pace, 'chosen', m.chosen,
      'filed', coalesce((select jsonb_agg(jsonb_build_object('period', r.period, 'filed_at', r.filed_at, 'public_at', r.public_on, 'on_time', r.on_time) order by r.period desc)
                         from (select * from public.member_reports where user_id = auth.uid() order by period desc limit 12) r), '[]'::jsonb),
      'open', case when m.pace = 'month' then coalesce((select jsonb_agg(p order by p desc) from public.monthly_report_open_periods() p), '[]'::jsonb) else '[]'::jsonb end)
    from (select public.report_pace(s.enabled, s.holdings, s.delay_days, ms.enabled) as pace, ms.enabled as chosen
          from (select auth.uid() as id) me left join public.profile_showcase s on s.user_id = me.id left join public.monthly_report_settings ms on ms.user_id = me.id) m) end;
$$;
revoke execute on function public.my_monthly_reports() from public, anon;
grant execute on function public.my_monthly_reports() to authenticated;

-- File (or correct) the report for a month end. As before (20270204000000_cred_easier.sql), for everyone whose month ends are reported.
create or replace function public.file_monthly_report(p_snapshot jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  per date;
  snap jsonb := case when jsonb_typeof(p_snapshot) = 'object' then p_snapshot else '{}'::jsonb end;
  s public.profile_showcase;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in first.'; end if;
  select * into s from public.profile_showcase where user_id = me;
  if s.user_id is null or not s.enabled or s.holdings = 'none' then
    raise exception 'not_shared' using errcode = 'P0001', hint = 'Share your portfolio and its holdings on your profile first.';
  end if;
  if public.report_pace(s.enabled, s.holdings, s.delay_days, (select enabled from public.monthly_report_settings where user_id = me)) is distinct from 'month' then
    raise exception 'off' using errcode = 'P0001', hint = 'Monthly reports are off.';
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

-- A member's month-end reports, newest first (up to 12). Public profiles only; your own include ones that aren't public yet. The quarterly
-- ones are in public_filings().
create or replace function public.public_monthly_reports(name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'period', r.period, 'filed_at', r.filed_at, 'amended_at', r.amended_at, 'public_at', r.public_on,
           'snapshot', public.visible_holdings(p.id, r.snapshot, s)) order by r.period desc), '[]'::jsonb)
  from public.profiles p
  join public.profile_showcase s on s.user_id = p.id
  join lateral (select * from public.member_reports r where r.user_id = p.id and r.pace = 'month' and (p.id = auth.uid() or r.public_on <= public.ny_today())
                order by r.period desc limit 12) r on true
  where p.username = lower(btrim(coalesce(name, ''))) and (p.is_public or p.id = auth.uid());
$$;
revoke execute on function public.public_monthly_reports(text) from public;
grant execute on function public.public_monthly_reports(text) to anon, authenticated, service_role;

-- ---- Reports as posts: as before (20270220000000_trade_posts.sql, 20270218000000_posts_and_comments.sql), now with the quarterly ones ----
create or replace function public.post_items(a public.profile_activity)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  p public.profiles;
  s public.profile_showcase;
  cur jsonb;
  prev jsonb;
  prev_period date;
  gone_items jsonb;
  new_items jsonb;
  out_items jsonb;
  r record;
begin
  select * into p from profiles where id = a.user_id;
  if p.id is null or p.username is null or not (p.is_public or p.id is not distinct from auth.uid()) then return null; end if;
  select * into s from profile_showcase where user_id = a.user_id;
  if not coalesce(s.enabled, false) then return null; end if;
  if a.hidden_at is not null and a.user_id is distinct from auth.uid() then return null; end if;

  if a.kind = 'trades' then
    if not s.post_activity or not can_see_trades(a.user_id) then return null; end if;
    -- History follows "how far back" and the portfolio being shared.
    if a.quiet and (a.day < activity_since(s.activity_window, s.activity_started_at) or not starts_with(a.trade_key, coalesce(s.snapshot ->> 'pid', '') || ':')) then return null; end if;
    select jsonb_agg(i order by n) into out_items
      from jsonb_array_elements(case when jsonb_typeof(a.items) = 'array' then a.items else '[]'::jsonb end) with ordinality x(i, n)
      where not exists (select 1 from holding_hidden hh where hh.user_id = a.user_id and hh.ticker = upper(i ->> 't'));
    return out_items;
  end if;

  select m.public_on, m.pace, visible_holdings(a.user_id, m.snapshot, s) -> 'holdings' as holdings into r
    from member_reports m where m.user_id = a.user_id and m.period = a.period;
  cur := r.holdings;
  if r.public_on is null or r.public_on > ny_today() or jsonb_typeof(cur) is distinct from 'array' or jsonb_array_length(cur) = 0 then return null; end if;
  select m.period, visible_holdings(a.user_id, m.snapshot, s) -> 'holdings' into prev_period, prev
    from member_reports m where m.user_id = a.user_id and m.period < a.period order by m.period desc limit 1;
  if jsonb_typeof(prev) = 'array' then
    select jsonb_agg(h ->> 't' order by n) into new_items from (select h, n from jsonb_array_elements(cur) with ordinality x(h, n)
      where not exists (select 1 from jsonb_array_elements(prev) q where q ->> 't' = h ->> 't') order by n limit 6) z;
    select jsonb_agg(h ->> 't' order by n) into gone_items from (select h, n from jsonb_array_elements(prev) with ordinality x(h, n)
      where not exists (select 1 from jsonb_array_elements(cur) q where q ->> 't' = h ->> 't') order by n limit 6) z;
  end if;
  return jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('k', 'report', 'p', a.period, 'q', case when r.pace = 'quarter' then true end, 'scope', s.holdings, 'n', jsonb_array_length(cur),
    'top', (select jsonb_agg(jsonb_build_object('t', h -> 't', 'w', h -> 'w') order by n) from jsonb_array_elements(cur) with ordinality x(h, n) where n <= 5),
    'since', case when jsonb_typeof(prev) = 'array' then prev_period end, 'new', new_items, 'gone', gone_items)));
end $$;
revoke execute on function public.post_items(public.profile_activity) from public, anon, authenticated;
grant execute on function public.post_items(public.profile_activity) to service_role;

-- Does this member post anything: trades, or reports?
create or replace function public.posts_visible(uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.activity_visible(uid) or exists (
    select 1 from public.profiles p join public.profile_showcase s on s.user_id = p.id
    left join public.monthly_report_settings ms on ms.user_id = p.id
    where p.id = uid and public.report_pace(s.enabled, s.holdings, s.delay_days, ms.enabled) is not null and (p.is_public or p.id = auth.uid()));
$$;
revoke execute on function public.posts_visible(uuid) from public, anon, authenticated;

create or replace function public.monthly_report_posts()
returns integer language plpgsql security definer set search_path = public as $$
declare
  r record;
  a public.profile_activity;
  items jsonb;
  who text;
  made integer := 0;
begin
  for r in
    select mr.user_id, mr.period, mr.pace, p.username, p.display_name
    from member_reports mr
    join profiles p on p.id = mr.user_id and p.is_public and p.username is not null
    where mr.public_on <= ny_today()
      and greatest(mr.public_on, (mr.filed_at at time zone 'America/New_York')::date) > ny_today() - 7
      and not exists (select 1 from profile_activity x where x.user_id = mr.user_id and x.kind = 'report' and x.period = mr.period)
    order by mr.period
  loop
    insert into profile_activity (user_id, kind, period, items, as_of)
    values (r.user_id, 'report', r.period, jsonb_build_array(jsonb_build_object('k', 'report', 'p', r.period)), now())
    on conflict do nothing returning * into a;
    continue when a.id is null;
    items := post_items(a);
    if items is null then delete from profile_activity where id = a.id; continue; end if;
    who := coalesce(nullif(r.display_name, ''), '@' || r.username);
    insert into ci_alerts (user_id, source, trade_id, ticker, title, body)
    select f.follower, 'member', 'act-' || a.id, null,
           format('%s’s %s report is out', who, case when r.pace = 'quarter' then to_char(r.period, '"Q"Q YYYY') else to_char(r.period, 'FMMonth') end),
           format('@%s’s biggest holdings: %s.', r.username, (select string_agg(format('%s %s%%', h ->> 't', h ->> 'w'), ', ' order by n)
                  from jsonb_array_elements(items -> 0 -> 'top') with ordinality x(h, n) where n <= 3))
    from profile_follows f where f.followee = r.user_id and f.notify and ci_is_pro(f.follower)
    on conflict do nothing;
    made := made + 1;
  end loop;
  return made;
end $$;
revoke execute on function public.monthly_report_posts() from public, anon, authenticated;
grant execute on function public.monthly_report_posts() to service_role;

create or replace function public.member_activity(name text, before_id bigint default null, lim integer default 10, p_side text default null, p_to date default null, p_hidden boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid;
  s public.profile_showcase;
  mine boolean;
  see boolean;
  since date;
  pre text;
  cur public.profile_activity;
  n int := least(greatest(coalesce(lim, 10), 1), 50);
  tot jsonb;
  page jsonb;
begin
  select id into uid from profiles where username = lower(btrim(coalesce(name, '')));
  if uid is null or not posts_visible(uid) then return jsonb_build_object('posting', false, 'posts', '[]'::jsonb); end if;
  select * into s from profile_showcase where user_id = uid;
  mine := uid is not distinct from auth.uid();
  see := can_see_trades(uid);
  since := activity_since(s.activity_window, s.activity_started_at);
  pre := coalesce(s.snapshot ->> 'pid', '') || ':';
  if before_id is not null then select a.* into cur from profile_activity a where a.id = before_id and a.user_id = uid; end if;

  -- The same rules as post_items, once for the whole profile, so a long history stays quick.
  with base as materialized (
    select a.id, a.day, a.kind, a.hidden_at, a.items -> 0 ->> 'k' as k from profile_activity a
    where a.user_id = uid and case a.kind when 'report' then exists (select 1 from member_reports r where r.user_id = uid and r.period = a.period and r.public_on <= ny_today()) else
        s.post_activity and a.items -> 0 ->> 'k' <> 'started'
        and (not a.quiet or (a.day >= since and starts_with(a.trade_key, pre)))
        and not exists (select 1 from holding_hidden hh where hh.user_id = uid and hh.ticker = upper(a.items -> 0 ->> 't')) end
  ), open_ as (select * from base where hidden_at is null and (see or kind = 'report'))
  select jsonb_build_object(
      'total', jsonb_build_object('buy', (select count(*) from open_ where k = 'buy'), 'sell', (select count(*) from open_ where k = 'sell'), 'report', (select count(*) from open_ where kind = 'report')),
      'years', (select coalesce(jsonb_agg(y order by y desc), '[]'::jsonb) from (select distinct extract(year from day)::int as y from open_) q),
      'first', (select min(day) from open_ where kind = 'trades'),
      'hidden', case when mine then (select count(*) from base where hidden_at is not null) end,
      'locked', case when not see then (select count(*) from base where kind = 'trades' and hidden_at is null) end),
    (select jsonb_agg(z.id order by z.day desc, z.id desc) from (
       select b.id, b.day from base b
       where case when coalesce(p_hidden, false) and mine then b.hidden_at is not null else b.hidden_at is null and (see or b.kind = 'report') end
         and (p_side is null or b.k = p_side) and (p_to is null or b.day <= p_to)
         and (before_id is null or (b.day, b.id) < (cur.day, cur.id))
       order by b.day desc, b.id desc limit n + 1) z)
    into tot, page;

  return jsonb_strip_nulls(tot) || jsonb_build_object(
    'v', 2, 'posting', true, 'trades', activity_visible(uid), 'more', coalesce(jsonb_array_length(page), 0) > n,
    'audience', coalesce((select trades_for from comment_settings where user_id = uid), 'everyone'),
    'started', (select min(a.created_at) from profile_activity a where a.user_id = uid and a.items -> 0 ->> 'k' = 'started' and s.post_activity),
    'posts', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', a.id, 'items', v.items, 'as_of', a.as_of, 'created_at', a.created_at, 'day', a.day,
                'quiet', nullif(a.quiet, false), 'hidden', case when a.hidden_at is not null then true end)) order by a.day desc, a.id desc)
      from jsonb_array_elements(coalesce(page, '[]'::jsonb)) with ordinality q(i, r) join profile_activity a on a.id = i::text::bigint
      cross join lateral (select post_items(a) as items) v where r <= n and v.items is not null), '[]'::jsonb));
end $$;
revoke execute on function public.member_activity(text, bigint, integer, text, date, boolean) from public;
grant execute on function public.member_activity(text, bigint, integer, text, date, boolean) to anon, authenticated, service_role;

-- ---- Cred: as before (20270214000000_follow_names_monthly_cred.sql), and a quarterly report counts too ----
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
  from public.profile_filings fl   -- a quarterly report counts while it's the newest one, unless that month end already did
  where fl.period = public.showcase_report_date((fl.filed_at at time zone 'UTC')::date) and jsonb_array_length(fl.snapshot -> 'holdings') > 0
    and not exists (select 1 from public.monthly_reports mr where mr.user_id = fl.user_id and mr.period = fl.period and mr.filed_at <= mr.period + interval '46 days')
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
