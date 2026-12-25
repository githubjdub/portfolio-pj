-- Bring a friend: the limit on how many friends can earn a member Coins starts over every week (Monday, New York time) instead of every
-- month. The rest stays: the Coins and the limit are set in Studio, and friends past the limit still get theirs and count for the badge.
-- "per" tells the page which one it is, so it never promises a week before this file has been run.
-- Run after 20270315000000_weekly_recap.sql. Safe to run more than once.

-- How many friends have earned this member Coins so far this week. Counted from the gifts, which stay when a friend's account is deleted.
create or replace function public.friends_paid(uid uuid)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.gifts g
  where g.user_id = uid and g.kind = 'friend' and g.theme = 'friend'
    and g.created_at >= date_trunc('week', now() at time zone 'America/New_York') at time zone 'America/New_York'
    and exists (select 1 from public.gift_parts p where p.gift_id = g.id and p.type = 'coins');
$$;
revoke execute on function public.friends_paid(uuid) from public, anon, authenticated;

-- The signed-in member's own link, and how it's going: friends who joined, friends who are all set, and the Coins they brought. coins: what a
-- friend is worth to each side now. most: how many friends a week count for that, and week: how many have ("month" is the same number, for a
-- page that was opened before this). invited: they came with a friend's link themselves, and that gift is still ahead of them.
create or replace function public.bring_a_friend()
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); c text; paid int;
begin
  if me is null then return null; end if;
  select code into c from public.friend_codes where user_id = me;
  for i in 1..5 loop
    exit when c is not null;
    insert into public.friend_codes (user_id, code)
    select me, string_agg(substr('abcdefghjkmnpqrstuvwxyz23456789', 1 + get_byte(r.b, n) % 31, 1), '')
    from (select uuid_send(gen_random_uuid()) b) r, unnest('{0,1,2,3,4,5,10,11}'::int[]) n
    on conflict do nothing;
    select code into c from public.friend_codes where user_id = me;
  end loop;
  paid := public.friends_paid(me);
  return (select jsonb_build_object('code', c, 'joined', count(*), 'done', count(i.done_at),
            'earned', (select coalesce(sum(p.amount), 0) from public.gifts g join public.gift_parts p on p.gift_id = g.id and p.type = 'coins'
                       where g.user_id = me and g.kind = 'friend' and g.theme = 'friend'),
            'week', paid, 'month', paid,
            'invited', exists (select 1 from public.friend_invites f where f.friend = me and f.inviter is not null and f.done_at is null))
          from public.friend_invites i join auth.users u on u.id = i.friend and u.email_confirmed_at is not null where i.inviter = me)
      || (select jsonb_build_object('coins', friend_coins, 'most', friend_limit, 'per', 'week') from public.coin_settings where id = 1);
end $$;
revoke execute on function public.bring_a_friend() from public, anon;
grant execute on function public.bring_a_friend() to authenticated;

-- As before (20270311000000_friend_coins.sql), and friend says the limit is per week.
create or replace function public.founding_offer()
returns jsonb language sql stable security definer set search_path = public as $$
  with s as (
    select s.id, g.coins, least(g.picks, cardinality(g.items)) as items, (w.last_day + 1)::timestamp at time zone 'America/New_York' as ends,
           row_number() over (order by abs(w.the_day - t.today), w.last_day, s.id) as n
    from (select (now() at time zone 'America/New_York')::date as today) t
    cross join public.season_gifts g join public.avatar_seasons s on s.id = g.season cross join lateral public.season_window(s.id) w
    where g.enabled and w.first_day <= t.today)
  select jsonb_build_object('open', now() < c.promo_ends, 'ends', c.promo_ends, 'coins', c.promo_coins,
    'season', (select jsonb_build_object('id', id, 'coins', coins, 'items', items) from s where n = 1),
    'seasons', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'coins', coins, 'items', items, 'ends', ends) order by n) from s), '[]'::jsonb),
    'board', (select jsonb_build_object('coins', m.coins, 'share', m.share) from public.monthly_rewards m where m.id = 'board' and m.enabled and m.coins > 0),
    'checkin', (select m.coins from public.monthly_rewards m where m.id = 'checkin' and m.enabled and m.coins > 0),
    'friend', case when c.friend_coins > 0 then jsonb_build_object('coins', c.friend_coins, 'most', c.friend_limit, 'per', 'week') end)
  from public.coin_settings c where c.id = 1;
$$;
revoke execute on function public.founding_offer() from public;
grant execute on function public.founding_offer() to anon, authenticated, service_role;

create or replace function public.admin_friends()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.need_admin();
  return (select jsonb_build_object('joined', count(*), 'done', count(done_at), 'inviters', count(distinct inviter)) from public.friend_invites)
      || (select jsonb_build_object('paid', coalesce(sum(p.amount), 0)) from public.gifts g join public.gift_parts p on p.gift_id = g.id and p.type = 'coins' where g.kind = 'friend')
      || (select jsonb_build_object('coins', friend_coins, 'most', friend_limit, 'per', 'week') from public.coin_settings where id = 1);
end $$;
revoke execute on function public.admin_friends() from public, anon;
grant execute on function public.admin_friends() to authenticated;
