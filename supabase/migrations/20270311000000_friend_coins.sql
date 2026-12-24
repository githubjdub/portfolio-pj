-- Coins for bringing a friend: when a new friend is all set (email confirmed, first holding added), the friend and the member whose
-- link they used get 100 Coins each. The first time, a tin-can phone comes with them, as before.
--   * friend_coins is what each of them gets; 0 turns the Coins off and leaves the phone. friend_limit is how many friends a month can
--     earn a member Coins. Studio can change both. Friends past the limit still get theirs, and still count toward the Plus One badge.
--   * One person counts once: an address that reaches the same mailbox as another account's (name+2@…) isn't a new friend.
--   * These Coins keep their own name in the ledger (friend, friend_2, …), so they can always be told apart from other gift Coins.
--   * Friends who were all set before this file was run are paid for too, once.
-- Run after 20270310000000_bring_a_friend.sql. Safe to run more than once.

alter table public.coin_settings add column if not exists friend_coins int not null default 100 check (friend_coins between 0 and 10000);
alter table public.coin_settings add column if not exists friend_limit int not null default 10 check (friend_limit between 1 and 1000);
alter table public.friend_invites add column if not exists coins int;   -- what the inviter got for this friend; null until it's settled

-- The mailbox an address reaches: whatever follows a + is a label, and Gmail ignores dots.
create or replace function public.mailbox(p_email text)
returns text language sql immutable set search_path = public as $$
  select case when name = '' then address
              when host in ('gmail.com', 'googlemail.com') then replace(name, '.', '') || '@gmail.com'
              else name || '@' || host end
  from (select a as address, split_part(split_part(a, '@', 1), '+', 1) as name, split_part(a, '@', 2) as host
        from (select lower(btrim(p_email)) as a) x) y;
$$;
revoke execute on function public.mailbox(text) from public, anon, authenticated;

-- As before, and only for someone new.
create or replace function public.note_invite()
returns trigger language plpgsql security definer set search_path = public as $$
declare box text := public.mailbox(new.email);
begin
  insert into public.friend_invites (friend, inviter)
  select new.id, user_id from public.friend_codes
  where code = lower(btrim(new.raw_user_meta_data ->> 'friend'))
    and not exists (select 1 from auth.users u where u.id <> new.id and public.mailbox(u.email) = box)
  on conflict do nothing;
  return new;
exception when others then
  return new;
end $$;
revoke execute on function public.note_invite() from public, anon, authenticated;

-- How many friends have earned this member Coins so far this month (New York time). Counted from the gifts, which stay when a friend's
-- account is deleted.
create or replace function public.friends_paid(uid uuid)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.gifts g
  where g.user_id = uid and g.kind = 'friend' and g.theme = 'friend'
    and g.created_at >= date_trunc('month', now() at time zone 'America/New_York') at time zone 'America/New_York'
    and exists (select 1 from public.gift_parts p where p.gift_id = g.id and p.type = 'coins');
$$;
revoke execute on function public.friends_paid(uuid) from public, anon, authenticated;

-- One side's gift: the Coins, and the phone if it's their first gift from a friend. theme: friend for the inviter, friend_new for the friend.
create or replace function public.friend_gift(uid uuid, p_theme text, p_coins int)
returns void language plpgsql security definer set search_path = public as $$
declare n int; parts jsonb := '[]';
begin
  select count(*) into n from public.gifts where user_id = uid and kind = 'friend';
  if p_coins > 0 then parts := jsonb_build_array(jsonb_build_object('type', 'coins', 'amount', p_coins)); end if;
  if n = 0 then parts := parts || '[{"type": "item", "slot": "hand", "item": "can_phone"}]'; end if;
  if parts <> '[]' then perform public.gift_make(uid, 'friend', p_theme, case when n = 0 then 'friend' else 'friend_' || (n + 1) end, parts); end if;
end $$;
revoke execute on function public.friend_gift(uuid, text, int) from public, anon, authenticated;

-- Settles one friend who is all set. Once per friend.
create or replace function public.friend_settle(p_friend uuid)
returns void language plpgsql security definer set search_path = public as $$
declare giver uuid; pay int; most int; mine int := 0;
begin
  select inviter into giver from public.friend_invites where friend = p_friend and done_at is not null and coins is null for update;
  if not found then return; end if;
  select friend_coins, friend_limit into pay, most from public.coin_settings where id = 1;
  perform pg_advisory_xact_lock(hashtext('folio-friend:' || p_friend::text));   -- gifts are numbered, so one at a time for each member
  perform public.friend_gift(p_friend, 'friend_new', pay);
  if giver is not null then
    perform pg_advisory_xact_lock(hashtext('folio-friend:' || giver::text));
    if public.friends_paid(giver) < most then mine := pay; end if;
    perform public.friend_gift(giver, 'friend', mine);
  end if;
  update public.friend_invites set coins = mine where friend = p_friend;
end $$;
revoke execute on function public.friend_settle(uuid) from public, anon, authenticated;

-- When the new friend is all set, both get their gift.
create or replace function public.friend_grant(uid uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if uid is null or not exists (select 1 from public.friend_invites where friend = uid and done_at is null)
     or not exists (select 1 from auth.users where id = uid and email_confirmed_at is not null)
     or not public.first_step_done(uid, 'holding') then return; end if;
  update public.friend_invites set done_at = now() where friend = uid and done_at is null;
  perform public.friend_settle(uid);
end $$;
revoke execute on function public.friend_grant(uuid) from public, anon, authenticated;

-- Friends who were all set before there were Coins for it.
do $$
declare f uuid;
begin
  for f in select friend from public.friend_invites where done_at is not null and coins is null order by done_at, friend loop
    perform public.friend_settle(f);
  end loop;
end $$;

-- The signed-in member's own link, and how it's going: friends who joined, friends who are all set, and the Coins they brought. coins: what a
-- friend is worth to each side now. most: how many friends a month count for that, and month: how many have. invited: they came with a
-- friend's link themselves, and that gift is still ahead of them.
create or replace function public.bring_a_friend()
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); c text;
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
  return (select jsonb_build_object('code', c, 'joined', count(*), 'done', count(i.done_at),
            'earned', (select coalesce(sum(p.amount), 0) from public.gifts g join public.gift_parts p on p.gift_id = g.id and p.type = 'coins'
                       where g.user_id = me and g.kind = 'friend' and g.theme = 'friend'),
            'month', public.friends_paid(me),
            'invited', exists (select 1 from public.friend_invites f where f.friend = me and f.inviter is not null and f.done_at is null))
          from public.friend_invites i join auth.users u on u.id = i.friend and u.email_confirmed_at is not null where i.inviter = me)
      || (select jsonb_build_object('coins', friend_coins, 'most', friend_limit) from public.coin_settings where id = 1);
end $$;
revoke execute on function public.bring_a_friend() from public, anon;
grant execute on function public.bring_a_friend() to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- What visitors are told, and Studio
-- ---------------------------------------------------------------------------------------------------
-- As before (20270308000000_celebrations.sql), plus friend: what each side gets for a friend, and how many friends a month count.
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
    'friend', case when c.friend_coins > 0 then jsonb_build_object('coins', c.friend_coins, 'most', c.friend_limit) end)
  from public.coin_settings c where c.id = 1;
$$;
revoke execute on function public.founding_offer() from public;
grant execute on function public.founding_offer() to anon, authenticated, service_role;

-- How many members share their link, how many friends it brought, and the Coins both sides got. coins and most: the settings.
create or replace function public.admin_friends()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.need_admin();
  return (select jsonb_build_object('joined', count(*), 'done', count(done_at), 'inviters', count(distinct inviter)) from public.friend_invites)
      || (select jsonb_build_object('paid', coalesce(sum(p.amount), 0)) from public.gifts g join public.gift_parts p on p.gift_id = g.id and p.type = 'coins' where g.kind = 'friend')
      || (select jsonb_build_object('coins', friend_coins, 'most', friend_limit) from public.coin_settings where id = 1);
end $$;
revoke execute on function public.admin_friends() from public, anon;
grant execute on function public.admin_friends() to authenticated;

-- A change counts for friends who are all set from then on.
create or replace function public.admin_friend_set(p_coins int default null, p_most int default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.need_admin();
  if p_coins is not null and p_coins not between 0 and 10000 then raise exception 'bad_amount' using errcode = 'P0001', hint = 'Pick between 0 and 10,000 Coins.'; end if;
  if p_most is not null and p_most not between 1 and 1000 then raise exception 'bad_limit' using errcode = 'P0001', hint = 'Pick between 1 and 1,000 friends.'; end if;
  update public.coin_settings set friend_coins = coalesce(p_coins, friend_coins), friend_limit = coalesce(p_most, friend_limit), updated_at = now() where id = 1;
end $$;
revoke execute on function public.admin_friend_set(int, int) from public, anon;
grant execute on function public.admin_friend_set(int, int) to authenticated;
