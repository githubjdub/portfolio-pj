-- Follow lists only name people who have a username, and monthly reports replace quarterly ones for Cred.
--
-- An account with auto_follow on follows every new member the moment they sign up (20270204), before they have
-- picked a username, so those rows showed as "@null" and used up the follow limit. The follow itself stays: the
-- person appears in the list, and counts, once they pick a username.
--
-- Cred: quarterly reports filed for Q3 2026 and earlier keep their +10. From Q4 2026 only monthly reports earn it,
-- so the same holdings aren't rewarded twice. Quarterly stays available as a delay for what a profile shows.
--
-- Safe to run again.

-- How many people someone follows, for the limit and the counters.
create or replace function public.follow_count(uid uuid)
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::int from public.profile_follows f join public.profiles p on p.id = f.followee
   where f.follower = uid and p.username is not null;
$$;
revoke execute on function public.follow_count(uuid) from public, anon, authenticated;
grant execute on function public.follow_count(uuid) to service_role;

create or replace function public.follow_member(name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  them uuid;
  cap integer;
  have integer;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in to follow people.'; end if;
  select id into them from public.profiles where username = lower(btrim(coalesce(name, ''))) and is_public;
  if them is null then raise exception 'not_found' using errcode = 'P0001', hint = 'That profile is private or doesn''t exist.'; end if;
  if them = me then raise exception 'self' using errcode = 'P0001', hint = 'You can''t follow yourself.'; end if;
  perform pg_advisory_xact_lock(hashtext('folio-follow:' || me::text));
  if exists (select 1 from public.profile_follows where follower = me and followee = them) then
    return jsonb_build_object('following', true, 'count', public.follow_count(me), 'limit', public.follow_limit(me));
  end if;
  cap := public.follow_limit(me);
  have := public.follow_count(me);
  if have >= cap then
    raise exception 'follow_limit' using errcode = 'P0001',
      hint = format('You''re following %s of %s people.', have, cap), detail = cap::text;
  end if;
  insert into public.profile_follows (follower, followee) values (me, them);
  return jsonb_build_object('following', true, 'count', have + 1, 'limit', cap);
end $$;

create or replace function public.unfollow_member(name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in first.'; end if;
  delete from public.profile_follows f using public.profiles p
   where f.follower = me and f.followee = p.id and p.username = lower(btrim(coalesce(name, '')));
  return jsonb_build_object('following', false, 'count', public.follow_count(me), 'limit', public.follow_limit(me));
end $$;

create or replace function public.my_following()
returns table (username text, display_name text, is_public boolean, followed_at timestamptz,
               period text, ret numeric, updated_at timestamptz, delay_days smallint)
language sql stable security definer set search_path = public as $$
  select p.username,
         case when p.is_public then p.display_name end,
         p.is_public, f.created_at,
         case when ok then case when jsonb_typeof(s.snapshot -> 'returns' -> '1Y' -> 'p') = 'number' then '1Y'
                                when jsonb_typeof(s.snapshot -> 'returns' -> 'YTD' -> 'p') = 'number' then 'YTD' end end,
         case when ok then coalesce((s.snapshot -> 'returns' -> '1Y' ->> 'p')::numeric, (s.snapshot -> 'returns' -> 'YTD' ->> 'p')::numeric) end,
         case when ok then coalesce(s.released_at, s.updated_at) end,
         case when ok then s.delay_days end
  from public.profile_follows f
  join public.profiles p on p.id = f.followee
  left join public.profile_showcase s on s.user_id = p.id
  cross join lateral (select p.is_public and coalesce(s.enabled and s.show_performance, false) as ok) v
  where f.follower = auth.uid() and p.username is not null
  order by f.created_at desc, p.username;
$$;

create or replace function public.my_follow_limit()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('count', public.follow_count(auth.uid()), 'limit', public.follow_limit(auth.uid()));
$$;

create or replace function public.member_follow_info(name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'followers', (select count(*) from public.profile_follows f join public.profiles q on q.id = f.follower where f.followee = p.id),
    'following', (select count(*) from public.profile_follows f join public.profiles q on q.id = f.followee where f.follower = p.id and q.is_public and q.username is not null),
    'i_follow', exists (select 1 from public.profile_follows f where f.follower = auth.uid() and f.followee = p.id),
    'notify', exists (select 1 from public.profile_follows f where f.follower = auth.uid() and f.followee = p.id and f.notify),
    'posting', public.activity_visible(p.id))
  from public.profiles p
  where p.username = lower(btrim(coalesce(name, ''))) and (p.is_public or p.id = auth.uid());
$$;

-- Same list as 20270112, in an order that stays put while someone scrolls through it.
create or replace function public.member_follow_list(name text, which text, lim integer default 50, skip integer default 0)
returns jsonb language sql stable security definer set search_path = public as $$
  with owner as (
    select p.id from public.profiles p
    where p.username = lower(btrim(coalesce(name, ''))) and (p.is_public or p.id = auth.uid())
  ),
  edges as (
    select case when which = 'followers' then f.follower else f.followee end as uid, f.created_at
    from public.profile_follows f cross join owner o
    where (which = 'followers' and f.followee = o.id)
       or (which = 'following' and f.follower = o.id
           and exists (select 1 from public.profiles n where n.id = f.followee and n.username is not null))
  ),
  shown as (
    select q.username, q.display_name, q.plan = 'pro' as is_pro, e.created_at,
           exists (select 1 from public.profile_follows m where m.follower = auth.uid() and m.followee = q.id) as i_follow,
           coalesce(q.id = auth.uid(), false) as is_me
    from edges e join public.profiles q on q.id = e.uid
    where q.is_public and q.username is not null
  )
  select case when not exists (select 1 from owner) then null else jsonb_build_object(
    'total', (select count(*) from shown),
    'hidden', (select count(*) from edges) - (select count(*) from shown),
    'people', coalesce((select jsonb_agg(to_jsonb(x) - 'created_at' order by x.created_at desc, x.username)
                        from (select * from shown order by created_at desc, username
                              limit least(greatest(coalesce(lim, 50), 1), 100) offset greatest(coalesce(skip, 0), 0)) x), '[]'::jsonb))
  end
  where which in ('followers', 'following');
$$;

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
  where fl.filed_at <= fl.period + interval '46 days' and fl.period <= date '2026-09-30'   -- monthly reports took over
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
