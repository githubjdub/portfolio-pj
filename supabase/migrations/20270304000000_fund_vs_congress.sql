-- The average well-known hedge fund next to the average member of Congress, for everyone, visitors too. Averages and middle
-- values only: which funds are in it stays part of the full list. A group needs ten estimates, so no single one can be read
-- from it.
-- Free on purpose, and shown away from anything about Pro: reports of members of Congress may not be used to sell something
-- (5 U.S.C. 13107).
-- Run after 20270303000000_fair_leaderboard.sql. Safe to run more than once.
create or replace function public.fund_vs_congress()
returns table (period text, kind text, n integer, average numeric, middle numeric, as_of date)
language sql stable security definer set search_path = public as $$
  select a.period, a.kind, count(*)::int, round(avg(a.est), 2), round((percentile_cont(0.5) within group (order by a.est))::numeric, 2), max(a.as_of)
  from arena_perf a
  where a.kind in ('fund', 'congress') and a.est is not null
  group by a.period, a.kind
  having count(*) >= 10;
$$;
revoke execute on function public.fund_vs_congress() from public;
grant execute on function public.fund_vs_congress() to anon, authenticated, service_role;
