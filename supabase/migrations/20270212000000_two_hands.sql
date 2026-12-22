-- Foo can hold two things, one in each hand. The second one is saved in the look as `hand2` and comes from the same shelf
-- as `hand`. Run after 20270211000000_trust_and_owners.sql. Safe to run more than once.

-- What others see: Pro items are left out once a member is no longer on Pro. The saved look keeps them.
create or replace function public.avatar_shown(uid uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when p.plan = 'pro' or p.is_admin then a.look else a.look - coalesce((
      select array_agg(x.k) from jsonb_each_text(a.look) x(k, id)
      join public.avatar_items i on i.slot = case x.k when 'hand2' then 'hand' else x.k end and i.id = x.id
      where i.unlock = 'pro'), '{}'::text[]) end
  from public.member_avatars a join public.profiles p on p.id = a.user_id where a.user_id = uid;
$$;
revoke execute on function public.avatar_shown(uuid) from public, anon, authenticated;

-- Checks a look sent by the browser. Only known keys are kept, and every item has to be there for this member.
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
    elsif k in ('hat', 'eyewear', 'neck', 'top', 'bottom', 'shoes', 'hand', 'hand2', 'back', 'pet', 'scene') then
      if k = 'hand2' and v = look -> 'hand' then continue; end if;   -- the same thing twice counts once
      select * into it from public.avatar_items i where i.slot = case k when 'hand2' then 'hand' else k end and i.id = v #>> '{}';
      if it.id is null then raise exception 'unknown_item' using errcode = 'P0001', hint = 'One of those items doesn''t exist. Refresh the page and try again.'; end if;
      if not public.avatar_can_wear(uid, it) then raise exception 'locked' using errcode = 'P0001',
        hint = case when exists (select 1 from public.avatar_ready(uid) r where r.slot = it.slot and r.id = it.id) then format('Get %s from its page first. It''s ready for you.', it.name) else format('%s isn''t unlocked yet.', it.name) end; end if;
      clean := clean || jsonb_build_object(k, v);
    end if;
  end loop;
  return clean;
end $$;
revoke execute on function public.avatar_clean(uuid, jsonb) from public, anon, authenticated;

-- Everything the avatar studio needs. `hands` tells the site that this database can save a second held item.
create or replace function public.my_avatar()
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then return null; end if;
  perform public.coin_grant_stipend(me);
  return (select jsonb_build_object(
    'look', public.avatar_shown(me), 'hands', 2,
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

-- Wears an outfit. Items the member can't wear at the moment are left out and named; the saved outfit itself keeps them.
create or replace function public.wear_outfit(p_slot int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := public.outfit_gate(p_slot); o public.avatar_outfits; off text[]; names jsonb; worn jsonb;
begin
  select * into o from public.avatar_outfits where user_id = me and slot = p_slot;
  if o.slot is null then raise exception 'empty_slot' using errcode = 'P0001', hint = 'That slot is empty.'; end if;
  select coalesce(array_agg(x.k), '{}'), coalesce(jsonb_agg(i.name order by i.name), '[]'::jsonb) into off, names
  from jsonb_each_text(o.look) x(k, id) join public.avatar_items i on i.slot = case x.k when 'hand2' then 'hand' else x.k end and i.id = x.id
  where not public.avatar_can_wear(me, i);
  worn := public.avatar_clean(me, o.look - off);
  insert into public.member_avatars (user_id, look) values (me, worn)
  on conflict (user_id) do update set look = excluded.look, updated_at = now();
  return jsonb_build_object('look', worn, 'left_out', names);
end $$;
revoke execute on function public.wear_outfit(int) from public, anon;
grant execute on function public.wear_outfit(int) to authenticated;
