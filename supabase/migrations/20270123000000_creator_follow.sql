-- New members follow the creator.
--
-- An admin can turn on profiles.auto_follow for their own account (set_auto_follow). Every account
-- created after that starts out following each public profile that has it on. It's an ordinary follow:
-- members can unfollow like anyone else, alerts stay off, and it counts toward their follow limit.
-- Accounts that already exist are left alone.

alter table public.profiles add column if not exists auto_follow boolean not null default false;
-- Members can read the flag (profiles select is granted) but only set_auto_follow changes it.

create or replace function public.auto_follow_creators()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profile_follows (follower, followee)
  select new.id, p.id
    from public.profiles p
   where p.auto_follow and p.is_public and p.username is not null and p.id <> new.id
  on conflict do nothing;
  return new;
exception when others then
  return new; -- never let this block a sign-up
end $$;
revoke execute on function public.auto_follow_creators() from public, anon, authenticated;

drop trigger if exists profiles_auto_follow on public.profiles;
create trigger profiles_auto_follow after insert on public.profiles
  for each row execute function public.auto_follow_creators();

-- Admins only, and only for their own account.
create or replace function public.set_auto_follow(on_off boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me public.profiles;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null or not me.is_admin then
    raise exception 'forbidden' using errcode = 'P0001', hint = 'Only admins can do this.';
  end if;
  if on_off and (me.username is null or not me.is_public) then
    raise exception 'not_public' using errcode = 'P0001', hint = 'Pick a username and make your profile public first.';
  end if;
  update public.profiles set auto_follow = coalesce(on_off, false) where id = me.id;
  return jsonb_build_object('auto_follow', coalesce(on_off, false));
end $$;
revoke execute on function public.set_auto_follow(boolean) from public, anon;
grant execute on function public.set_auto_follow(boolean) to authenticated;
