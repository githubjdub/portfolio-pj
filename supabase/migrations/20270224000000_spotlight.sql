-- The first page shows one Pro member's past year next to the funds and members of Congress Folio tracks.
-- It uses the same returns and rules as the leaderboard: worked out by Folio, a full year, a public profile, and a member who
-- hasn't left the leaderboard. "top" is only true once three Pro members qualify, so nobody is called the best of one.
-- "creator" marks Folio's own account, so the page can say so. Typical fund and Congress returns come from arena_summary().
-- Run after 20270223000000_first_steps.sql. Safe to run more than once.
create or replace function public.spotlight()
returns jsonb language sql stable security definer set search_path = public as $$
  with r as (
    select v.value, v.as_of, p.username, p.display_name, p.auto_follow, s.post_activity and public.can_see_trades(p.id) as trades, count(*) over () as n
    from public.leaderboard_values('returns', '1Y') v
    join public.profiles p on p.id = v.user_id
    join public.profile_showcase s on s.user_id = p.id
    where p.is_public and p.username is not null and p.on_leaderboard and public.has_pro(p) and v.value > 0
  )
  select jsonb_strip_nulls(jsonb_build_object('username', username, 'name', display_name, 'value', value, 'as_of', as_of,
           'creator', auto_follow, 'trades', coalesce(trades, false), 'top', n >= 3))
  from r order by value desc, username limit 1;
$$;
revoke execute on function public.spotlight() from public;
grant execute on function public.spotlight() to anon, authenticated, service_role;
