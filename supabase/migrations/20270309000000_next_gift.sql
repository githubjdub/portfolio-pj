-- The countdown on the Overview: the next celebration's gift and how many days until it opens (New York time). Celebrations
-- that are switched off in Studio are skipped, so members never wait for a gift that won't come. Safe to run again.
create or replace function public.next_gift(p_day date default (now() at time zone 'America/New_York')::date)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', g.season, 'from', w.first_day, 'to', w.last_day, 'days', w.first_day - p_day, 'coins', g.coins)
  from public.season_gifts g cross join lateral public.season_window(g.season, p_day) w
  where g.enabled and w.first_day > p_day and (g.coins > 0 or least(g.picks, cardinality(g.items)) > 0)
  order by w.first_day, g.season limit 1;
$$;
revoke execute on function public.next_gift(date) from public, anon, authenticated;

create or replace function public.my_month()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when auth.uid() is not null then jsonb_build_object('prize', public.board_prize(), 'check', public.my_check_in(), 'rival', public.rival_of(auth.uid()), 'gift', public.next_gift()) end;
$$;
revoke execute on function public.my_month() from public, anon;
grant execute on function public.my_month() to authenticated;
