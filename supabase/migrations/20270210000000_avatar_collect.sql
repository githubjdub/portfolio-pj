-- Collecting Foo items. Cred, badge and seasonal items are no longer simply there: when a member qualifies, the site tells
-- them, and they collect the item from its own page. From then on it's theirs, even if a season ends or their Cred drops.
--   free: always there · pro: there while on Pro · coins: bought · cred, badge, season: collected once (kept in avatar_owned, price 0)

create or replace function public.avatar_season_open(p_season text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select case when starts <= ends then d between starts and ends else d >= starts or d <= ends end
    from public.avatar_seasons, (select to_char(now() at time zone 'America/New_York', 'MMDD')::int as d) t where id = p_season), false);
$$;
revoke execute on function public.avatar_season_open(text) from public, anon, authenticated;

-- Everything this member qualifies for and hasn't collected yet.
create or replace function public.avatar_ready(uid uuid)
returns setof public.avatar_items language sql stable security definer set search_path = public as $$
  select i.* from public.avatar_items i
  left join public.profile_badges b on i.unlock = 'badge' and b.user_id = uid and b.badge = i.badge
  cross join (select coalesce(sum(amount), 0) as cred from public.cred_ledger where user_id = uid) c
  where case i.unlock when 'cred' then c.cred >= i.need when 'badge' then b.level >= i.need when 'season' then public.avatar_season_open(i.season) else false end
    and not exists (select 1 from public.avatar_owned o where o.user_id = uid and o.slot = i.slot and o.item = i.id);
$$;
revoke execute on function public.avatar_ready(uuid) from public, anon, authenticated;

-- Nobody loses anything they already wear or saved in an outfit: those count as collected. Safe to run again.
insert into public.avatar_owned (user_id, slot, item, price)
select distinct l.user_id, i.slot, i.id, 0
from (select user_id, look from public.member_avatars union all select user_id, look from public.avatar_outfits) l
join public.avatar_items i on l.look ->> i.slot = i.id
where i.unlock in ('cred', 'badge', 'season')
on conflict do nothing;

-- May this member wear this item right now? Admins may wear anything, so they can check every item.
create or replace function public.avatar_can_wear(uid uuid, i public.avatar_items)
returns boolean language sql stable security definer set search_path = public as $$
  select case i.unlock
      when 'free' then true
      when 'pro'  then exists (select 1 from public.profiles where id = uid and plan = 'pro')
      else exists (select 1 from public.avatar_owned o where o.user_id = uid and o.slot = i.slot and o.item = i.id) end
    or exists (select 1 from public.profiles where id = uid and is_admin);
$$;
revoke execute on function public.avatar_can_wear(uuid, public.avatar_items) from public, anon, authenticated;

create or replace function public.collect_avatar_item(p_slot text, p_item text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); it public.avatar_items;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in to collect items.'; end if;
  select * into it from public.avatar_items where slot = p_slot and id = p_item;
  if it.id is null then raise exception 'unknown_item' using errcode = 'P0001', hint = 'That item doesn''t exist. Refresh the page and try again.'; end if;
  if it.unlock not in ('cred', 'badge', 'season') then raise exception 'not_collectable' using errcode = 'P0001', hint = 'That item doesn''t need to be collected.'; end if;
  if not exists (select 1 from public.avatar_owned where user_id = me and slot = it.slot and item = it.id) then
    if not exists (select 1 from public.avatar_ready(me) r where r.slot = it.slot and r.id = it.id) then
      raise exception 'locked' using errcode = 'P0001', hint = case when it.unlock = 'season'
        then format('%s is a seasonal item, and its season is over for now.', it.name) else format('%s isn''t unlocked yet.', it.name) end;
    end if;
    insert into public.avatar_owned (user_id, slot, item, price) values (me, it.slot, it.id, 0) on conflict do nothing;
  end if;
  return jsonb_build_object('item', it.slot || ':' || it.id);
end $$;
revoke execute on function public.collect_avatar_item(text, text) from public, anon;
grant execute on function public.collect_avatar_item(text, text) to authenticated;

-- Everything the avatar studio needs, now with what's ready to collect. Grants this month's Coins first, like the wallet does.
create or replace function public.my_avatar()
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then return null; end if;
  perform public.coin_grant_stipend(me);
  return (select jsonb_build_object(
    'look', public.avatar_shown(me),
    'pro', p.plan = 'pro', 'admin', p.is_admin,
    'cred', greatest(0, coalesce((select sum(amount) from public.cred_ledger where user_id = me), 0)),
    'coins', b.gift + b.earned,
    'badges', coalesce((select jsonb_object_agg(badge, level) from public.profile_badges where user_id = me), '{}'::jsonb),
    'owned', coalesce((select jsonb_agg(slot || ':' || item) from public.avatar_owned where user_id = me), '[]'::jsonb),
    'ready', coalesce((select jsonb_agg(jsonb_build_object('slot', r.slot, 'id', r.id, 'name', r.name, 'by', r.unlock, 'need', r.need, 'badge', r.badge, 'season', r.season,
        'ends', (select ends from public.avatar_seasons where id = r.season))
      order by r.unlock <> 'season', r.unlock <> 'badge', r.need, r.name) from public.avatar_ready(me) r), '[]'::jsonb))
  from public.profiles p, public.coin_balances(me) b where p.id = me);
end $$;
revoke execute on function public.my_avatar() from public, anon;
grant execute on function public.my_avatar() to authenticated;

-- Checks a look sent by the browser. Only known keys are kept, and every item has to be there for this member.
-- `grip` says how something is held when the member picked the less usual way: one hand or both.
create or replace function public.avatar_clean(uid uuid, look jsonb)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  clean jsonb := '{}'::jsonb;
  k text; v jsonb; it public.avatar_items;
begin
  if look is null or jsonb_typeof(look) <> 'object' or length(look::text) > 2000 then
    raise exception 'bad_look' using errcode = 'P0001', hint = 'That avatar couldn''t be read.';
  end if;
  for k, v in select * from jsonb_each(look) loop
    if jsonb_typeof(v) = 'null' then continue; end if;
    if k in ('skin', 'hairColor') then
      if v::text !~ '^[0-9]{1,2}$' then raise exception 'bad_look' using errcode = 'P0001', hint = 'That avatar couldn''t be read.'; end if;
      clean := clean || jsonb_build_object(k, v);
    elsif k in ('hair', 'eyes', 'mouth', 'facial', 'extra') then
      if jsonb_typeof(v) <> 'string' or v #>> '{}' !~ '^[a-z0-9]{1,16}$' then raise exception 'bad_look' using errcode = 'P0001', hint = 'That avatar couldn''t be read.'; end if;
      clean := clean || jsonb_build_object(k, v);
    elsif k = 'grip' then
      if v not in ('"one"'::jsonb, '"both"'::jsonb) then raise exception 'bad_look' using errcode = 'P0001', hint = 'That avatar couldn''t be read.'; end if;
      clean := clean || jsonb_build_object(k, v);
    elsif k in ('hat', 'eyewear', 'neck', 'top', 'bottom', 'shoes', 'hand', 'back', 'pet', 'scene') then
      select * into it from public.avatar_items i where i.slot = k and i.id = v #>> '{}';
      if it.id is null then raise exception 'unknown_item' using errcode = 'P0001', hint = 'One of those items doesn''t exist. Refresh the page and try again.'; end if;
      if not public.avatar_can_wear(uid, it) then raise exception 'locked' using errcode = 'P0001',
        hint = case when exists (select 1 from public.avatar_ready(uid) r where r.slot = it.slot and r.id = it.id) then format('Get %s from its page first. It''s ready for you.', it.name) else format('%s isn''t unlocked yet.', it.name) end; end if;
      clean := clean || jsonb_build_object(k, v);
    end if;
  end loop;
  return clean;
end $$;
revoke execute on function public.avatar_clean(uuid, jsonb) from public, anon, authenticated;
