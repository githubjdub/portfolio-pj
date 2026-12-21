-- Cred: a reputation score, like karma. Run after 20270129000000_follow_limit_10.sql. Safe to run more than once.
--
-- Cred is earned, never bought or cashed out. The database works it out from what members did, so the app can't write it:
--   +1   upvote on your activity post or quarterly report        (from members who can vote; see cred_voter_ok)
--   +2   follower                                                  (a follow made at sign-up by auto-follow doesn't count)
--   +10  quarterly report filed within 45 days of quarter end
--   +5   whole month with no edits to past trades (Clean Books)
--   +5   badge earned
--   +25  brokerage linked
--   -5   each edit to a past trade after the 7-day grace period (at most -25 a day)
--   +/-  admin adjustment (e.g. -20 for removed content), always with a reason
--
-- Limits so it can't be farmed:
--   * Votes count only from members with a username, an account 7+ days old and at least one trade.
--   * No voting on your own things. One vote per thing.
--   * One member can give you at most 10 Cred from votes per calendar month; votes add at most 100 Cred a day.
--   * A member can cast at most 200 votes a day.
--
-- Two numbers per member: lifetime Cred (shown on the profile) and 30-day Cred, which decides the tier:
--   contributor: 25+ in 30 days and in the top 50% of members who earned any
--   trusted:     75+ and the top 15%
--   top_voice:   200+ and the top 3%
-- The rank part always lets at least the top member through, so tiers work while Folio is small.

-- ---------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------
create table if not exists public.cred_votes (
  voter      uuid not null references auth.users (id) on delete cascade,
  author     uuid not null references auth.users (id) on delete cascade,
  target     text not null check (target ~ '^(p:[0-9]{1,18}|f:[0-9]{4}-[0-9]{2}-[0-9]{2})$'),  -- p:<post id> or f:<quarter end>
  created_at timestamptz not null default now(),
  primary key (voter, author, target),
  check (voter <> author)
);
create index if not exists cred_votes_author on public.cred_votes (author, created_at);
create index if not exists cred_votes_voter_day on public.cred_votes (voter, created_at);
alter table public.cred_votes enable row level security;
revoke all on public.cred_votes from anon, authenticated;
grant all on public.cred_votes to service_role;

create table if not exists public.cred_adjustments (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  amount     int not null check (amount between -1000 and 1000 and amount <> 0),
  reason     text not null check (char_length(btrim(reason)) between 3 and 200),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists cred_adjustments_user on public.cred_adjustments (user_id, created_at);
alter table public.cred_adjustments enable row level security;
revoke all on public.cred_adjustments from anon, authenticated;
grant all on public.cred_adjustments to service_role;

-- ---------------------------------------------------------------------------------------------------
-- Who can vote (and whose follows count).
-- ---------------------------------------------------------------------------------------------------
create or replace function public.cred_voter_ok(uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = uid and p.username is not null and p.created_at <= now() - interval '7 days'
      and exists (select 1 from public.saved_portfolios sp where sp.user_id = p.id and sp.trades > 0));
$$;
revoke execute on function public.cred_voter_ok(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------
-- The ledger: every Cred change for every member, worked out from the tables above. Not readable by members
-- directly; my_cred() and member_cred() read it.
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
select fs.user_id, 'clean_month', 5, (m + interval '1 month')::timestamptz, to_char(m, 'YYYY-MM')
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

-- Totals and tier for every member who has any Cred.
create or replace function public.cred_board()
returns table (user_id uuid, cred int, month int, tier text, month_rank int, active int)
language sql stable security definer set search_path = public as $$
  with t as (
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
           when r.month >= 200 and r.month_rank <= greatest(1, ceil(r.active * 0.03)) then 'top_voice'
           when r.month >= 75  and r.month_rank <= greatest(1, ceil(r.active * 0.15)) then 'trusted'
           when r.month >= 25  and r.month_rank <= greatest(1, ceil(r.active * 0.50)) then 'contributor'
         end,
         r.month_rank, r.active
  from r;
$$;
revoke execute on function public.cred_board() from public, anon, authenticated;
grant execute on function public.cred_board() to service_role;

-- ---------------------------------------------------------------------------------------------------
-- Voting
-- ---------------------------------------------------------------------------------------------------
-- Upvote (on = true) or take it back (on = false). target: 'p:<post id>' or 'f:<quarter end yyyy-mm-dd>'.
create or replace function public.cred_vote(name text, target text, on_off boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  them uuid;
  t text := btrim(coalesce(target, ''));
  ok boolean;
  today_votes int;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in to upvote.'; end if;
  if t !~ '^(p:[0-9]{1,18}|f:[0-9]{4}-[0-9]{2}-[0-9]{2})$' then
    raise exception 'bad_target' using errcode = 'P0001', hint = 'That can''t be upvoted.';
  end if;
  select id into them from public.profiles where username = lower(btrim(coalesce(name, ''))) and is_public;
  if them is null then raise exception 'not_found' using errcode = 'P0001', hint = 'That profile is private or doesn''t exist.'; end if;
  if them = me then raise exception 'self' using errcode = 'P0001', hint = 'You can''t upvote your own posts.'; end if;

  if not coalesce(on_off, true) then
    delete from public.cred_votes v where v.voter = me and v.author = them and v.target = t;
  else
    if not public.cred_voter_ok(me) then
      raise exception 'not_yet' using errcode = 'P0001',
        hint = 'Upvoting opens once you have a username, your account is a week old and you''ve added a trade.';
    end if;
    if left(t, 2) = 'p:' then
      select exists (select 1 from public.profile_activity a where a.id = substr(t, 3)::bigint and a.user_id = them)
             and public.activity_visible(them) into ok;
    else
      select exists (select 1 from public.profile_filings f join public.profile_showcase s on s.user_id = f.user_id
                     where f.user_id = them and f.period = substr(t, 3)::date and s.enabled and s.holdings <> 'none') into ok;
    end if;
    if not ok then raise exception 'not_found' using errcode = 'P0001', hint = 'That post isn''t shared anymore.'; end if;
    perform pg_advisory_xact_lock(hashtext('folio-vote:' || me::text));
    select count(*) into today_votes from public.cred_votes where voter = me and created_at > now() - interval '1 day';
    if today_votes >= 200 then
      raise exception 'vote_limit' using errcode = 'P0001', hint = 'That''s 200 upvotes today. Try again tomorrow.';
    end if;
    insert into public.cred_votes (voter, author, target) values (me, them, t) on conflict do nothing;
  end if;
  return jsonb_build_object('target', t, 'voted', coalesce(on_off, true),
    'count', (select count(*) from public.cred_votes v where v.author = them and v.target = t));
end $$;
revoke execute on function public.cred_vote(text, text, boolean) from public, anon;
grant execute on function public.cred_vote(text, text, boolean) to authenticated;

-- Upvote counts for things on screen. items: [{"u": username, "t": target}, ...] (up to 100).
-- Returns [{"u", "t", "count", "mine"}]. Anyone can read counts on public profiles.
create or replace function public.cred_vote_counts(items jsonb)
returns jsonb language sql stable security definer set search_path = public as $$
  with i as (
    select distinct lower(btrim(x ->> 'u')) as u, btrim(x ->> 't') as t
    from jsonb_array_elements(case when jsonb_typeof(items) = 'array' then items else '[]'::jsonb end) with ordinality q(x, n)
    where n <= 100
  )
  select coalesce(jsonb_agg(jsonb_build_object('u', i.u, 't', i.t,
           'count', (select count(*) from public.cred_votes v where v.author = p.id and v.target = i.t),
           'mine', auth.uid() is not null and exists (select 1 from public.cred_votes v where v.author = p.id and v.target = i.t and v.voter = auth.uid()))), '[]'::jsonb)
  from i join public.profiles p on p.username = i.u and (p.is_public or p.id = auth.uid());
$$;
revoke execute on function public.cred_vote_counts(jsonb) from public;
grant execute on function public.cred_vote_counts(jsonb) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------
-- Reading Cred
-- ---------------------------------------------------------------------------------------------------
-- A public member's Cred and tier (or your own, even while private).
create or replace function public.member_cred(name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('cred', coalesce(b.cred, 0), 'month', coalesce(b.month, 0), 'tier', b.tier)
  from public.profiles p
  left join public.cred_board() b on b.user_id = p.id
  where p.username = lower(btrim(coalesce(name, ''))) and (p.is_public or p.id = auth.uid());
$$;
revoke execute on function public.member_cred(text) from public;
grant execute on function public.member_cred(text) to anon, authenticated, service_role;

-- Your own Cred: totals, tier, what the next tier needs, a breakdown and the latest changes.
create or replace function public.my_cred()
returns jsonb language sql stable security definer set search_path = public as $$
  with b as (select * from public.cred_board()),
       me as (select * from b where b.user_id = auth.uid()),
       act as (select coalesce(max(active), 0) as active from b),
       need as (   -- the 30-day Cred that ranks inside each tier's cut-off right now
         select k, minimum, pct,
                greatest(minimum, coalesce((select b.month from b where b.month > 0 order by b.month desc
                                            offset greatest(1, ceil((select active from act) * pct))::int - 1 limit 1), minimum)) as needs
         from (values ('contributor', 25, 0.50), ('trusted', 75, 0.15), ('top_voice', 200, 0.03)) v(k, minimum, pct)
       )
  select case when auth.uid() is null then null else jsonb_build_object(
    'cred', coalesce((select cred from me), 0),
    'month', coalesce((select month from me), 0),
    'tier', (select tier from me),
    'rank', (select month_rank from me),
    'active', (select active from act),
    'can_vote', public.cred_voter_ok(auth.uid()),
    'tiers', (select jsonb_agg(jsonb_build_object('tier', k, 'min', minimum, 'top', pct, 'needs', needs) order by minimum) from need),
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

-- Admins: add or take away Cred with a reason (e.g. -20 for content that had to be removed).
create or replace function public.admin_adjust_cred(name text, amount int, reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare them uuid;
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then
    raise exception 'admins only' using errcode = '42501';
  end if;
  select id into them from profiles where username = lower(btrim(coalesce(name, '')));
  if them is null then raise exception 'not_found' using errcode = 'P0001', hint = 'No member with that username.'; end if;
  insert into cred_adjustments (user_id, amount, reason, created_by) values (them, amount, btrim(reason), auth.uid());
  return public.member_cred(name);
end $$;
revoke execute on function public.admin_adjust_cred(text, int, text) from public, anon;
grant execute on function public.admin_adjust_cred(text, int, text) to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- Member portfolios directory: carries Cred and tier; Top voices, then Trusted members, list first
-- in the default order. New sort 'cred' (30-day Cred).
-- ---------------------------------------------------------------------------------------------------
create or replace function public.member_portfolios(p_sort text default 'followers', p_limit int default 30, p_offset int default 0, p_quarterly boolean default false)
returns jsonb language sql stable security definer set search_path = public as $$
  with b as (select * from public.cred_board()),
  m as (
    select p.username, p.display_name, p.plan = 'pro' as is_pro, s.delay_days, s.show_performance,
           coalesce(s.released_at, s.updated_at) as updated_at,
           public.visible_holdings(p.id, s.snapshot, s) as snap,
           (select count(*) from public.profile_follows f where f.followee = p.id)::int as followers,
           (select count(*) from public.profile_filings f where f.user_id = p.id)::int as filings,
           coalesce(b.cred, 0) as cred, coalesce(b.month, 0) as cred_month, b.tier
    from public.profiles p join public.profile_showcase s on s.user_id = p.id
    left join b on b.user_id = p.id
    where p.is_public and p.username is not null and s.enabled and s.holdings <> 'none'
      and jsonb_typeof(s.snapshot -> 'holdings') = 'array' and jsonb_array_length(s.snapshot -> 'holdings') > 0
      and (not coalesce(p_quarterly, false) or s.delay_days = 90)
  ),
  r as (
    select m.*, case when m.show_performance and jsonb_typeof(m.snap -> 'returns' -> '1Y' -> 'p') = 'number' then (m.snap -> 'returns' -> '1Y' ->> 'p')::numeric end as ret_1y,
           case m.tier when 'top_voice' then 2 when 'trusted' then 1 else 0 end as boost
    from m
  )
  select jsonb_build_object(
    'total', (select count(*) from r),
    'members', coalesce((select jsonb_agg(x) from (
      select jsonb_build_object(
               'username', username, 'display_name', display_name, 'is_pro', is_pro, 'delay_days', delay_days,
               'as_of', snap ->> 'asOf', 'quarter', snap ->> 'quarter', 'updated_at', updated_at,
               'positions', snap -> 'positions', 'followers', followers, 'filings', filings, 'ret_1y', ret_1y,
               'cred', cred, 'tier', tier,
               'total', case when show_performance then snap -> 'total' end,
               'size', snap -> 'size', 'value', snap -> 'value',
               'top', (select coalesce(jsonb_agg(jsonb_build_object('t', h -> 't', 'w', h -> 'w') order by n), '[]'::jsonb)
                       from jsonb_array_elements(snap -> 'holdings') with ordinality q(h, n) where n <= 5)) as x
      from r
      order by case when p_sort = 'return' then ret_1y end desc nulls last,
               case when p_sort = 'recent' then updated_at end desc nulls last,
               case when p_sort = 'cred' then cred_month end desc nulls last,
               case when coalesce(p_sort, 'followers') = 'followers' then boost end desc nulls last,
               followers desc, updated_at desc
      limit least(greatest(coalesce(p_limit, 30), 1), 100) offset greatest(coalesce(p_offset, 0), 0)) y), '[]'::jsonb));
$$;
revoke execute on function public.member_portfolios(text, int, int, boolean) from public;
grant execute on function public.member_portfolios(text, int, int, boolean) to anon, authenticated, service_role;
