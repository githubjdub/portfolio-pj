-- Saved Foo outfits. Everyone gets 2 slots, Pro gets 8. An outfit is the same small JSON object as a look, never a picture.
-- Nothing is deleted when Pro ends: outfits in slots 3 to 8 stay stored, can't be worn or changed, and open again when Pro returns.

create table if not exists public.avatar_outfits (
  user_id    uuid not null references auth.users (id) on delete cascade,
  slot       int not null check (slot between 1 and 8),
  name       text not null check (char_length(name) between 1 and 24),
  look       jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, slot)
);
alter table public.avatar_outfits enable row level security;
revoke all on public.avatar_outfits from anon, authenticated;
grant all on public.avatar_outfits to service_role;

-- How many slots this member can use right now.
create or replace function public.outfit_slots(uid uuid)
returns int language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from public.profiles where id = uid and (plan = 'pro' or is_admin)) then 8 else 2 end;
$$;
revoke execute on function public.outfit_slots(uuid) from public, anon, authenticated;

-- Checks a look sent by the browser. Only known keys are kept, and every item has to be unlocked for this member.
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
    elsif k in ('hat', 'eyewear', 'neck', 'top', 'bottom', 'shoes', 'hand', 'back', 'pet', 'scene') then
      select * into it from public.avatar_items i where i.slot = k and i.id = v #>> '{}';
      if it.id is null then raise exception 'unknown_item' using errcode = 'P0001', hint = 'One of those items doesn''t exist. Refresh the page and try again.'; end if;
      if not public.avatar_can_wear(uid, it) then raise exception 'locked' using errcode = 'P0001', hint = format('%s isn''t unlocked yet.', it.name); end if;
      clean := clean || jsonb_build_object(k, v);
    end if;
  end loop;
  return clean;
end $$;
revoke execute on function public.avatar_clean(uuid, jsonb) from public, anon, authenticated;

create or replace function public.save_avatar(look jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); clean jsonb;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in to save your avatar.'; end if;
  clean := public.avatar_clean(me, look);
  insert into public.member_avatars (user_id, look) values (me, clean)
  on conflict (user_id) do update set look = excluded.look, updated_at = now();
  return clean;
end $$;
revoke execute on function public.save_avatar(jsonb) from public, anon;
grant execute on function public.save_avatar(jsonb) to authenticated;

-- A member's own outfits. `slots` is how many they can use now; anything above that comes back marked as locked.
create or replace function public.my_outfits()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); n int;
begin
  if me is null then return null; end if;
  n := public.outfit_slots(me);
  return jsonb_build_object('slots', n, 'outfits', coalesce(
    (select jsonb_agg(jsonb_build_object('slot', slot, 'name', name, 'look', look, 'locked', slot > n) order by slot)
     from public.avatar_outfits where user_id = me), '[]'::jsonb));
end $$;
revoke execute on function public.my_outfits() from public, anon;
grant execute on function public.my_outfits() to authenticated;

-- The shared gate for anything that uses or changes a slot.
create or replace function public.outfit_gate(p_slot int)
returns uuid language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in to save outfits.'; end if;
  if p_slot is null or p_slot not between 1 and 8 then raise exception 'bad_slot' using errcode = 'P0001', hint = 'That outfit slot doesn''t exist.'; end if;
  if p_slot > public.outfit_slots(me) then
    raise exception 'pro_slot' using errcode = 'P0001', hint = 'This outfit slot is part of Pro. Your saved outfits are kept for when you come back.';
  end if;
  return me;
end $$;
revoke execute on function public.outfit_gate(int) from public, anon, authenticated;

create or replace function public.outfit_name(p_name text, fallback text)
returns text language sql immutable set search_path = public as $$
  select coalesce(nullif(btrim(left(btrim(regexp_replace(coalesce(p_name, ''), '[[:space:][:cntrl:]]+', ' ', 'g')), 24)), ''), fallback);
$$;
revoke execute on function public.outfit_name(text, text) from public, anon, authenticated;

-- Fills a slot, or replaces what is in it. Without a name, the slot keeps the one it has.
create or replace function public.save_outfit(p_slot int, p_look jsonb, p_name text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := public.outfit_gate(p_slot); o public.avatar_outfits;
begin
  insert into public.avatar_outfits as a (user_id, slot, name, look)
  values (me, p_slot, public.outfit_name(p_name, 'Outfit ' || p_slot), public.avatar_clean(me, p_look))
  on conflict (user_id, slot) do update set look = excluded.look, name = public.outfit_name(p_name, a.name), updated_at = now()
  returning * into o;
  return jsonb_build_object('slot', o.slot, 'name', o.name, 'look', o.look, 'locked', false);
end $$;
revoke execute on function public.save_outfit(int, jsonb, text) from public, anon;
grant execute on function public.save_outfit(int, jsonb, text) to authenticated;

create or replace function public.rename_outfit(p_slot int, p_name text)
returns text language plpgsql security definer set search_path = public as $$
declare me uuid := public.outfit_gate(p_slot); n text;
begin
  update public.avatar_outfits set name = public.outfit_name(p_name, name), updated_at = now() where user_id = me and slot = p_slot returning name into n;
  if n is null then raise exception 'empty_slot' using errcode = 'P0001', hint = 'That slot is empty.'; end if;
  return n;
end $$;
revoke execute on function public.rename_outfit(int, text) from public, anon;
grant execute on function public.rename_outfit(int, text) to authenticated;

-- Deleting is always the member's own choice, so it also works on a locked slot.
create or replace function public.delete_outfit(p_slot int)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in to manage outfits.'; end if;
  delete from public.avatar_outfits where user_id = auth.uid() and slot = p_slot;
  return found;
end $$;
revoke execute on function public.delete_outfit(int) from public, anon;
grant execute on function public.delete_outfit(int) to authenticated;

-- Wears an outfit. Items the member can't wear at the moment are left out and named; the saved outfit itself keeps them.
create or replace function public.wear_outfit(p_slot int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := public.outfit_gate(p_slot); o public.avatar_outfits; off text[]; names jsonb; worn jsonb;
begin
  select * into o from public.avatar_outfits where user_id = me and slot = p_slot;
  if o.slot is null then raise exception 'empty_slot' using errcode = 'P0001', hint = 'That slot is empty.'; end if;
  select coalesce(array_agg(i.slot), '{}'), coalesce(jsonb_agg(i.name order by i.name), '[]'::jsonb) into off, names
  from public.avatar_items i where o.look ->> i.slot = i.id and not public.avatar_can_wear(me, i);
  worn := public.avatar_clean(me, o.look - off);
  insert into public.member_avatars (user_id, look) values (me, worn)
  on conflict (user_id) do update set look = excluded.look, updated_at = now();
  return jsonb_build_object('look', worn, 'left_out', names);
end $$;
revoke execute on function public.wear_outfit(int) from public, anon;
grant execute on function public.wear_outfit(int) to authenticated;
