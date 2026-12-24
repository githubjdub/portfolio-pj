-- Bring a friend: every member has a private invite link. When someone new signs up with it, confirms their email and adds a
-- first holding, both get a tin-can phone for their Foos, and whoever invited them works toward the Plus One badge.
--   * No Coins, so there's nothing to gain from inviting made-up friends. A link only counts for a new account, once.
--   * Members see how many friends joined, never who.
--   * An invite that can't be noted never stops a sign-up.
-- Run after 20270309000000_next_gift.sql. Safe to run more than once.

alter table public.gifts drop constraint if exists gifts_kind_check;
alter table public.gifts add constraint gifts_kind_check check (kind in ('launch', 'season', 'team', 'step', 'board', 'friend'));

insert into public.avatar_items (slot, id, name, unlock, need, badge, season) values
  ('hand', 'can_phone', 'Tin-can phone', 'badge', 1, 'plus_one', null)
on conflict (slot, id) do update set name = excluded.name, unlock = excluded.unlock, need = excluded.need, badge = excluded.badge, season = excluded.season;

create table if not exists public.friend_codes (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  code        text not null unique check (code ~ '^[a-hjkmnp-z2-9]{8}$'),   -- no letters that look like numbers
  created_at  timestamptz not null default now()
);
create table if not exists public.friend_invites (
  friend      uuid primary key references auth.users (id) on delete cascade,
  inviter     uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  done_at     timestamptz                                                   -- email confirmed and first holding added
);
create index if not exists friend_invites_inviter_idx on public.friend_invites (inviter);

alter table public.friend_codes enable row level security;
alter table public.friend_invites enable row level security;
revoke all on public.friend_codes, public.friend_invites from anon, authenticated;
grant all on public.friend_codes, public.friend_invites to service_role;

-- A new account that came through a link. The page sends the code along with the sign-up, so it still counts when the email is
-- confirmed on another device.
create or replace function public.note_invite()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.friend_invites (friend, inviter)
  select new.id, user_id from public.friend_codes where code = lower(btrim(new.raw_user_meta_data ->> 'friend')) on conflict do nothing;
  return new;
exception when others then
  return new;
end $$;
revoke execute on function public.note_invite() from public, anon, authenticated;
drop trigger if exists on_auth_user_invited on auth.users;
create trigger on_auth_user_invited after insert on auth.users for each row
  when (new.raw_user_meta_data ->> 'friend' is not null) execute function public.note_invite();

-- Is this a real invite link? The first page asks before it says anything about a friend.
create or replace function public.invite_ok(p_code text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.friend_codes where code = lower(btrim(p_code)));
$$;
revoke execute on function public.invite_ok(text) from public;
grant execute on function public.invite_ok(text) to anon, authenticated, service_role;

-- When the new friend is all set, both get the phone. It's one gift per member, however many friends come along: the Plus One
-- badge counts the rest.
create or replace function public.friend_grant(uid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare giver uuid; phone jsonb := '[{"type": "item", "slot": "hand", "item": "can_phone"}]';
begin
  if uid is null or not exists (select 1 from public.friend_invites where friend = uid and done_at is null)
     or not exists (select 1 from auth.users where id = uid and email_confirmed_at is not null)
     or not public.first_step_done(uid, 'holding') then return; end if;
  update public.friend_invites set done_at = now() where friend = uid and done_at is null returning inviter into giver;
  if not found then return; end if;   -- another page got here first
  perform public.gift_make(uid, 'friend', 'friend_new', 'friend', phone);
  if giver is not null then perform public.gift_make(giver, 'friend', 'friend', 'friend', phone); end if;
end $$;
revoke execute on function public.friend_grant(uuid) from public, anon, authenticated;

-- The signed-in member's own link, and how it's going: friends who joined, and friends who are all set. invited: they came with a friend's
-- link themselves, and that gift is still ahead of them.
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
            'invited', exists (select 1 from public.friend_invites f where f.friend = me and f.inviter is not null and f.done_at is null))
          from public.friend_invites i join auth.users u on u.id = i.friend and u.email_confirmed_at is not null where i.inviter = me);
end $$;
revoke execute on function public.bring_a_friend() from public, anon;
grant execute on function public.bring_a_friend() to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- The same as before, plus a friend's gift
-- ---------------------------------------------------------------------------------------------------
create or replace function public.my_gifts()
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then return null; end if;
  perform public.founding_grant(me);
  perform public.season_grant(me);
  perform public.steps_grant(me);
  perform public.board_grant(me);
  perform public.friend_grant(me);
  return coalesce((
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', g.id, 'kind', g.kind, 'theme', g.theme, 'season', s.name, 'note', g.note, 'at', g.created_at, 'ends', g.expires_at,
          'month', to_char(r.month, 'YYYY-MM'), 'place', r.place, 'total', b.total))
        || jsonb_build_object('parts', (
             select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', p.id, 'type', p.type, 'amount', p.amount, 'badge', p.badge, 'slot', p.slot, 'item', p.item, 'name', i.name,
               'done', nullif(p.accepted_at is not null, false))) order by p.id)
             from public.gift_parts p left join public.avatar_items i on i.slot = p.slot and i.id = p.item where p.gift_id = g.id))
      order by array_position('{launch,board,season,team,friend,step}'::text[], g.kind), g.id)
    from public.gifts g
    left join public.avatar_seasons s on g.kind = 'season' and s.id = g.theme
    left join public.board_results r on g.kind = 'board' and r.user_id = g.user_id and g.campaign = 'board_' || to_char(r.month, 'YYYY_MM')
    left join public.board_months b on b.month = r.month
    where g.user_id = me and g.done_at is null and g.taken_back_at is null and (g.expires_at is null or g.expires_at > now())), '[]'::jsonb);
end $$;
revoke execute on function public.my_gifts() from public, anon;
grant execute on function public.my_gifts() to authenticated;

-- The same as before, plus Plus One: 1, 3, 10 and 25 friends who are all set.
create or replace function public.refresh_my_badges()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  st jsonb;
  ups jsonb;
begin
  if uid is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform founding_grant(uid);
  st := badge_status(uid) || (select jsonb_build_object('plus_one', jsonb_build_object('level', badge_lvl(n, '{1,3,10,25}'), 'value', n, 'next', badge_next(n, '{1,3,10,25}')))
                              from (select count(*) n from friend_invites where inviter = uid and done_at is not null) f);
  with want as (
    select k badge, (v ->> 'level')::int lvl from jsonb_each(st) e(k, v)
    where k <> 'bug_hunter' and (v ->> 'level')::int > 0
  ),
  prev as (select b.badge, b.level from profile_badges b where b.user_id = uid),
  ins as (
    insert into profile_badges (user_id, badge, level)
    select uid, w.badge, least(w.lvl, 99) from want w
    on conflict (user_id, badge) do update set level = excluded.level, updated_at = now()
      where profile_badges.level < excluded.level
    returning badge, level
  )
  select coalesce(jsonb_agg(jsonb_build_object('badge', i.badge, 'level', i.level, 'from', coalesce(p.level, 0))), '[]'::jsonb)
    into ups from ins i left join prev p on p.badge = i.badge;
  return jsonb_build_object('earned', badge_map(uid), 'progress', st, 'new', ups);
end $$;
revoke execute on function public.refresh_my_badges() from public, anon;
grant execute on function public.refresh_my_badges() to authenticated;

-- For Studio: how many members share their link, and how many friends it brought.
create or replace function public.admin_friends()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.need_admin();
  return (select jsonb_build_object('joined', count(*), 'done', count(done_at), 'inviters', count(distinct inviter)) from public.friend_invites);
end $$;
revoke execute on function public.admin_friends() from public, anon;
grant execute on function public.admin_friends() to authenticated;
