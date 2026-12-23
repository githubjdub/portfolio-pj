-- "Top Pro players": the average return of the top 25% of Pro members, so one unusual number doesn't speak for everyone.
-- Free members and hedge funds get the same measure, so the groups compare fairly. Members of Congress aren't here on purpose:
-- this sits next to Pro on the first page, and nothing built from their reports may help sell Pro (see
-- 20270227000000_congress_free.sql).
-- Members count by the leaderboard's own rules: worked out by Folio, the full period, a public profile, still on the
-- leaderboard. Losses count too. Funds are the ones Folio estimates from public filings.
-- "who" says what the average covers. 'top': the top 25%, rounded up. With fewer than five members in a group that would be
-- one person, so it covers all of them ('all'), or says there is only one ('one'). No names and no head counts.
-- spotlight() stays for pages opened before this. Run after 20270227000000_congress_free.sql. Safe to run more than once.
drop function if exists public.group_tops(text);
create function public.group_tops(p_period text default '1Y')
returns table (kind text, ret numeric, who text, as_of date)
language sql stable security definer set search_path = public as $$
  with vals as (
    select 'fund' as grp, a.est as v, a.as_of as day from arena_perf a where a.kind = 'fund' and a.period = p_period
    union all
    select case when has_pro(p) then 'pro' else 'free' end, b.value, b.as_of
    from leaderboard_values('returns', p_period) b
    join profiles p on p.id = b.user_id
    where p_period in ('YTD', '1Y', '3Y') and p.is_public and p.username is not null and p.on_leaderboard
  ),
  ranked as (
    select grp, v, day, count(*) over (partition by grp) as n, row_number() over (partition by grp order by v desc) as place
    from vals where v is not null
  )
  select r.grp, round(avg(r.v), 2), case when max(r.n) >= 5 then 'top' when max(r.n) > 1 then 'all' else 'one' end, min(r.day)
  from ranked r
  where r.n < 5 or r.place <= ceil(r.n / 4.0)
  group by r.grp
  having r.grp <> 'fund' or max(r.n) >= 10;
$$;
revoke all on function public.group_tops(text) from public;
grant execute on function public.group_tops(text) to anon, authenticated, service_role;
