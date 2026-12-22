-- In the Arena: a few well-known funds as benchmarks for everyone, and no member ranking until there are enough members.
-- Run after 20270212000000_two_hands.sql. Safe to run more than once.

-- The benchmark funds. All five mostly hold US stocks they chose themselves, so their quarterly reports say a lot about
-- how they did. Funds that trade fast or bet against stocks (Citadel, Renaissance) would be misleading here.
-- The full list and members of Congress stay part of Pro.
create or replace function public.arena_benchmarks(p_period text default '1Y')
returns table (key text, name text, meta jsonb, est numeric, low numeric, high numeric, as_of date)
language sql stable security definer set search_path = public as $$
  select a.key, a.name, jsonb_strip_nulls(jsonb_build_object('manager', a.meta -> 'manager', 'style', a.meta -> 'style', 'quarter', a.meta -> 'quarter', 'cub', a.meta -> 'cub')),
         a.est, a.low, a.high, a.as_of
  from public.arena_perf a
  where a.kind = 'fund' and a.period = p_period
    and a.key in ('1067983',             -- Berkshire Hathaway
                  '2026053',             -- Pershing Square
                  '1656456',             -- Appaloosa
                  '1167483',             -- Tiger Global
                  '1040273')             -- Third Point
  order by a.est desc;
$$;
revoke execute on function public.arena_benchmarks(text) from public;
grant execute on function public.arena_benchmarks(text) to anon, authenticated, service_role;

-- "Moved into the top 10% of Folio members" posts wait for 20 members too (it was 5). The site uses the same number,
-- MEMBERS_TO_RANK in src/app/02-helpers.js.
create or replace function public.member_rank_pct(uid uuid, r numeric)
returns numeric language sql stable security definer set search_path = public as $$
  with field as (
    select (s.snapshot -> 'returns' -> '1Y' ->> 'p')::numeric as v
    from public.profile_showcase s join public.profiles p on p.id = s.user_id
    where s.user_id <> uid and p.is_public and s.enabled and s.show_performance
      and s.updated_at > now() - interval '30 days'
      and jsonb_typeof(s.snapshot -> 'returns' -> '1Y' -> 'p') = 'number'
  )
  select case when count(*) >= 20 then round(100.0 * count(*) filter (where v < r) / count(*)) end from field;
$$;
revoke execute on function public.member_rank_pct(uuid, numeric) from public, anon, authenticated;
