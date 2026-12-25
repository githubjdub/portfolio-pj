-- The first page: what members are building.
--   * How Pro members did over the past year, as a line next to the S&P 500. Until now this waited for the member to open the site,
--     because only that worked out their figures. The scheduled job does it now (returns_due, scripts/ci-ingest/lib/returns.mjs).
--   * What members did lately: trades, reports, badges and things for Foo. Never who, and only what their public profile already
--     shows to everyone.
--   * Studio says why the Pro result isn't showing, when it isn't.
-- Run after 20270317000000_share_and_earn.sql. Safe to run more than once.

-- Members whose shared figures nobody has worked out yet, for the scheduled job, 200 at a time.
create or replace function public.returns_due(p_after uuid default null)
returns table (user_id uuid) language sql stable security definer set search_path = public as $$
  with waiting as materialized (
    select s.user_id as uid, s.snapshot ->> 'pid' as pid from profile_showcase s
     where s.enabled and s.snapshot ? 'pid' and jsonb_typeof(s.snapshot -> 'checked') is distinct from 'object'
    union
    select q.user_id, q.snapshot ->> 'pid' from profile_showcase_queue q join profile_showcase s on s.user_id = q.user_id
     where s.enabled and jsonb_typeof(q.snapshot -> 'checked') is distinct from 'object')
  select distinct w.uid from waiting w join saved_portfolios sp on sp.id = profile_portfolio(w.uid) and sp.local_id = w.pid
   where p_after is null or w.uid > p_after
   order by w.uid limit 200;
$$;
revoke execute on function public.returns_due(uuid) from public, anon, authenticated;
grant execute on function public.returns_due(uuid) to service_role;

-- Who counts in each group and what they made: everyone in a group under five, the top 25% of a bigger one. members: how many there are.
create or replace function public.group_top_members(p_period text default '1Y', p_confirmed boolean default false)
returns table (kind text, user_id uuid, ret numeric, as_of date, members bigint)
language sql stable security definer set search_path = public as $$
  with vals as (
    select 'fund' as grp, null::uuid as uid, a.est as v, a.as_of as day from arena_perf a where a.kind = 'fund' and a.period = p_period
    union all
    select case when has_pro(p) then 'pro' else 'free' end, p.id, b.value, b.as_of
    from (select c.user_id, c.value, c.as_of from board_counted(p_period) c where p_confirmed and c.as_of >= ny_today() - 10
          union all select s.user_id, s.value, s.as_of from shared_returns(p_period) s where not coalesce(p_confirmed, false)) b
    join profiles p on p.id = b.user_id
    where p_period in ('M', 'YTD', '1Y', '3Y') and p.is_public and p.username is not null and p.on_leaderboard
  ),
  ranked as (
    select grp, uid, v, day, count(*) over (partition by grp) as n, row_number() over (partition by grp order by v desc) as place
    from vals where v is not null
  )
  select r.grp, r.uid, r.v, r.day, r.n from ranked r where r.n < 5 or r.place <= ceil(r.n / 4.0);
$$;
revoke execute on function public.group_top_members(text, boolean) from public, anon, authenticated;

-- Their average, as before (20270303000000_fair_leaderboard.sql).
create or replace function public.group_tops(p_period text default '1Y', p_confirmed boolean default false)
returns table (kind text, ret numeric, who text, as_of date)
language sql stable security definer set search_path = public as $$
  select t.kind, round(avg(t.ret), 2), case when max(t.members) >= 5 then 'top' when max(t.members) > 1 then 'all' else 'one' end, min(t.as_of)
  from group_top_members(p_period, p_confirmed) t group by t.kind
  having t.kind <> 'fund' or max(t.members) >= 10;
$$;

-- ---- What the first page shows ----
-- Made for a visitor who isn't signed in, whoever asks: it's kept for everyone, so nothing in here may depend on auth.uid().
--   tops    [{kind, ret, who, as_of}] for the past year
--   year    {line: [[days before the last one, Pro %, S&P 500 %], …], sp, from, to}: each member's own year, a point a week, averaged.
--           No S&P 500 unless every one of them is measured against it.
--   lately  [{kind, what, n, pro, at}], newest first: n members did it, all of them on Pro or not
--   pro_only  trades in the same days that only Pro members can see (a number, never which)
--   coins   the last month the leaderboard paid out: {month, winners, coins}
--   joined  how many joined in 30 days, only once that's 25 or more
create or replace function public.first_page_make()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  since timestamptz := now() - interval '14 days';
  v_year jsonb;
  v_lately jsonb;
  v_joined int;
begin
  with top as materialized (
    -- Where each index stood a year before its last day follows from the return itself, so the line ends exactly on it.
    select t.user_id, z.day as as_of, z.day - (extract(isodow from z.day)::int + 2) % 7 as friday, s.snapshot -> 'series' as pts,
           (s.snapshot -> 'series' -> -1 ->> 1)::numeric / nullif(1 + t.ret / 100, 0) as p0,
           case when s.snapshot ->> 'bench' like 'S&P 500%' then (s.snapshot -> 'series' -> -1 ->> 2)::numeric / nullif(1 + (s.snapshot -> 'returns' -> '1Y' ->> 'b')::numeric / 100, 0) end as b0,
           (s.snapshot -> 'returns' -> '1Y' ->> 'b')::numeric as b
    from group_top_members('1Y', false) t join profile_showcase s on s.user_id = t.user_id
    cross join lateral (select (s.snapshot -> 'series' -> -1 ->> 0)::date as day) z
    where t.kind = 'pro'
  ),
  day as (
    select t.user_id, (x ->> 0)::date as d, lead((x ->> 0)::date) over (partition by t.user_id order by x ->> 0) as next,
           ((x ->> 1)::numeric / t.p0 - 1) * 100 as p, ((x ->> 2)::numeric / t.b0 - 1) * 100 as b
    from top t cross join lateral jsonb_array_elements(t.pts) x
  ),
  step as (   -- every Friday of the year, then the last day
    select t.user_id, w.n, t.as_of, case when w.n < 0 then t.as_of else t.friday - 7 * w.n end as d from top t cross join generate_series(-1, 51) w(n)
  ),
  line as (
    select s.n, round(avg(s.as_of - s.d))::int as before, round(avg(x.p), 1) as p, case when count(x.b) = count(*) then round(avg(x.b), 1) end as b
    from step s join day x on x.user_id = s.user_id and x.d <= s.d and (x.next > s.d or x.next is null)
    group by s.n
  )
  select jsonb_build_object('line', jsonb_build_array(jsonb_build_array(365, 0, case when (select bool_and(b0 is not null) from top) then 0 end))
             || (select jsonb_agg(jsonb_build_array(l.before, l.p, l.b) order by l.n desc) from line l where l.n < 0 or l.before > 0),
           'sp', case when bool_and(b0 is not null) then round(avg(b), 2) end, 'from', min(as_of), 'to', max(as_of))
    into v_year from top having count(*) > 0;

  with things as (
    -- Trades everyone can see on the profile.
    select a.user_id as uid, a.created_at as at, 'trade' as kind, jsonb_build_object('s', i ->> 'k', 't', upper(i ->> 't')) as what,
           coalesce((select c.trades_for from comment_settings c where c.user_id = a.user_id), 'everyone') <> 'everyone' as pro_only
      from profile_activity a join profile_showcase s on s.user_id = a.user_id
      cross join lateral jsonb_array_elements(case when jsonb_typeof(a.items) = 'array' then a.items else '[]'::jsonb end) i
     where a.kind = 'trades' and a.created_at > since and not a.quiet and a.hidden_at is null and s.enabled and s.post_activity
       and i ->> 'k' in ('buy', 'sell') and i ->> 't' <> ''
       and not exists (select 1 from holding_hidden h where h.user_id = a.user_id and h.ticker = upper(i ->> 't'))
    union all
    -- Reports of holdings that are out.
    select a.user_id, a.created_at, 'report', jsonb_build_object('p', m.period, 'q', m.pace = 'quarter'), false
      from profile_activity a join member_reports m on m.user_id = a.user_id and m.period = a.period join profile_showcase s on s.user_id = a.user_id
     where a.kind = 'report' and a.created_at > since and a.hidden_at is null and m.public_on <= ny_today()
       and jsonb_array_length(coalesce(nullif(visible_holdings(a.user_id, m.snapshot, s) -> 'holdings', 'null'), '[]')) > 0
    union all
    select b.user_id, b.earned_at, 'badge', jsonb_build_object('id', b.badge), false from profile_badges b where b.earned_at > since and b.badge <> 'founding'   -- comes with Founding 2026
    union all
    -- Things for Foo that took something to get, on the ones that wear them.
    select o.user_id, o.at, 'item', jsonb_build_object('slot', o.slot, 'id', o.item, 'name', i.name), false
      from avatar_owned o join avatar_items i on i.slot = o.slot and i.id = o.item join member_avatars m on m.user_id = o.user_id
     where o.at > since and i.unlock <> 'free' and (m.look ->> o.slot = o.item or (o.slot = 'hand' and m.look ->> 'hand2' = o.item))
  ),
  shown as (   -- two each at most, so one busy member doesn't fill the list
    select t.*, has_pro(p) as pro, row_number() over (partition by t.uid, t.pro_only order by t.at desc, t.kind) as nth
    from things t join profiles p on p.id = t.uid where p.is_public and p.username is not null
  ),
  same as (
    select s.kind, s.what, count(distinct s.uid) as n, bool_and(s.pro) as pro, max(s.at) as at, row_number() over (partition by s.kind order by max(s.at) desc) as of_kind
    from shown s where not s.pro_only and s.nth <= 2 group by s.kind, s.what
  )
  select jsonb_build_object(
      'lately', coalesce((select jsonb_agg(jsonb_build_object('kind', z.kind, 'what', z.what, 'n', z.n, 'pro', z.pro, 'at', z.at) order by z.at desc)
                          from (select * from same where of_kind <= 3 order by at desc limit 6) z), '[]'::jsonb),
      'pro_only', (select count(*) from shown where pro_only))
    into v_lately;

  select count(*) into v_joined from profiles p join auth.users u on u.id = p.id where u.email_confirmed_at is not null and p.created_at > now() - interval '30 days';
  return v_lately || jsonb_build_object(
    'tops', coalesce((select jsonb_agg(to_jsonb(g)) from group_tops('1Y', false) g), '[]'::jsonb),
    'year', v_year,
    'coins', (select jsonb_build_object('month', b.month, 'winners', b.winners, 'coins', b.coins) from board_months b
               where b.closed_at > since and b.winners > 0 and b.coins > 0 order by b.month desc limit 1),
    'joined', case when v_joined >= 25 then v_joined end);
end $$;
revoke execute on function public.first_page_make() from public, anon, authenticated;

-- Kept for ten minutes: this is the page that gets the most visits.
create table if not exists public.first_page_now (
  only_row boolean primary key default true check (only_row),
  page     jsonb not null,
  at       timestamptz not null default now()
);
alter table public.first_page_now enable row level security;
revoke all on public.first_page_now from anon, authenticated;
grant all on public.first_page_now to service_role;

create or replace function public.first_page()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  kept first_page_now%rowtype;
  made jsonb;
begin
  select * into kept from first_page_now;
  -- One visitor makes the new one. Everyone who comes in meanwhile gets the last.
  if kept.at > now() - interval '10 minutes' or (kept.at is not null and not pg_try_advisory_xact_lock(hashtext('first_page'))) then return kept.page; end if;
  made := first_page_make();
  insert into first_page_now (page, at) values (made, now()) on conflict (only_row) do update set page = excluded.page, at = excluded.at;
  return made;
end $$;
revoke all on function public.first_page() from public;
grant execute on function public.first_page() to anon, authenticated, service_role;

-- For Studio: the first thing that keeps the Pro result off the first page, or null when it shows.
create or replace function public.admin_first_page()
returns text language plpgsql stable security definer set search_path = public as $$
declare
  why text;
begin
  if not coalesce((select p.is_admin from profiles p where p.id = auth.uid()), false) then raise exception 'not_admin' using errcode = 'P0001', hint = 'Admins only.'; end if;
  select case when count(*) = 0 then 'pro'
              when count(*) filter (where shares) = 0 then 'share'
              when count(*) filter (where shares and is_public) = 0 then 'public'
              when count(*) filter (where shares and is_public and listed) = 0 then 'board'
              when count(*) filter (where shares and is_public and listed and checked) = 0 then 'check'
              when count(*) filter (where shares and is_public and listed and checked and whole) = 0 then 'year'
              when (select t.ret from group_tops('1Y', false) t where t.kind = 'pro') <= 0 then 'down' end
    into why
  from (select coalesce(s.enabled and s.show_performance, false) as shares, p.is_public and p.username is not null as is_public, p.on_leaderboard as listed,
               coalesce(jsonb_typeof(s.snapshot -> 'checked') = 'object', false) as checked,
               exists (select 1 from shared_returns('1Y') r where r.user_id = p.id) as whole
        from profiles p left join profile_showcase s on s.user_id = p.id where has_pro(p)) x;
  return why;
end $$;
revoke all on function public.admin_first_page() from public, anon;
grant execute on function public.admin_first_page() to authenticated, service_role;
