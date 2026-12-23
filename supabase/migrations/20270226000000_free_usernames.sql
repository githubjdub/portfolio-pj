-- A username belongs to whoever confirms their email. Run after the earlier migrations. Safe to run again.
--
-- It used to be taken from the moment the sign-up form was sent. Someone who mistyped their email and then fixed it was
-- told that their own username is taken, and it stayed taken for good. Now:
--   * a sign-up that was never finished doesn't block anyone, and loses its username when someone else takes it;
--   * on confirming, a member gets the username they asked for unless a confirmed member has it. Then they pick another, free.

-- A sign-up nobody has finished: the email was never confirmed, and nobody ever logged in.
create or replace function public.unfinished_signup(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from auth.users where id = p_user and email_confirmed_at is null and last_sign_in_at is null);
$$;
revoke execute on function public.unfinished_signup(uuid) from public, anon, authenticated;

-- Usernames: 'ok', 'invalid', 'reserved', 'inappropriate' or 'taken'.
create or replace function public.username_status(name text)
returns text language sql stable security definer set search_path = public as $$
  select case
    when lower(btrim(coalesce(name, ''))) !~ '^[a-z0-9_]{3,20}$' then 'invalid'
    when public.username_reserved(lower(btrim(name))) or public.looks_official(name) then 'reserved'
    when not public.text_is_clean(name) then 'inappropriate'
    when exists (select 1 from public.profiles p where p.username = lower(btrim(name)) and p.id is distinct from auth.uid()
                 and not public.unfinished_signup(p.id)) then 'taken'
    else 'ok' end;
$$;
revoke execute on function public.username_status(text) from public;
grant execute on function public.username_status(text) to anon, authenticated;

-- Whichever way a username is given out (sign-up, a member's change, a paid change, an admin), an unfinished sign-up lets go
-- of it first. Everyone else keeps theirs: the unique index still refuses it. The profile's own email_confirmed_at is
-- checked too, so someone confirming at this very moment doesn't lose their name.
create or replace function public.profiles_free_username()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.profiles p set username = null, username_changed_at = null
   where p.username = new.username and p.id <> new.id and p.email_confirmed_at is null and public.unfinished_signup(p.id);
  return new;
end $$;
revoke execute on function public.profiles_free_username() from public, anon, authenticated;
drop trigger if exists profiles_free_username on public.profiles;
create trigger profiles_free_username before insert or update of username on public.profiles
  for each row when (new.username is not null) execute function public.profiles_free_username();

-- New sign-ups: take the username from the sign-up form when it is valid and free. A clash (two people signing up with the
-- same name at once) leaves it empty; they get it on confirming if it is free by then, or pick one, free, after.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  wanted text := lower(btrim(coalesce(new.raw_user_meta_data ->> 'username', '')));
begin
  if tg_op = 'INSERT' then
    if public.username_status(wanted) <> 'ok' then wanted := null; end if;
    begin
      insert into public.profiles (id, email, email_confirmed_at, marketing_opt_in, username, username_changed_at)
      values (new.id, new.email, new.email_confirmed_at, coalesce((new.raw_user_meta_data ->> 'marketing_opt_in')::boolean, false),
              wanted, case when wanted is null then null else now() end)
      on conflict (id) do update set email = excluded.email, email_confirmed_at = excluded.email_confirmed_at;
    exception when unique_violation then
      insert into public.profiles (id, email, email_confirmed_at, marketing_opt_in)
      values (new.id, new.email, new.email_confirmed_at, coalesce((new.raw_user_meta_data ->> 'marketing_opt_in')::boolean, false))
      on conflict (id) do update set email = excluded.email, email_confirmed_at = excluded.email_confirmed_at;
    end;
  else
    update public.profiles set email = new.email, email_confirmed_at = new.email_confirmed_at where id = new.id;
    if old.email_confirmed_at is null and new.email_confirmed_at is not null then
      begin
        update public.profiles set username = wanted, username_changed_at = now()
         where id = new.id and username is null and public.username_status(wanted) = 'ok';
      exception when unique_violation then null; -- taken at this very moment
      end;
    end if;
  end if;
  return new;
end $$;

-- Paid changes apply the requested name only if it passes every check; otherwise the credit is kept.
create or replace function public.grant_username_change(p_session text, p_user uuid, p_desired text, p_amount integer default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  wanted text := lower(btrim(coalesce(p_desired, '')));
  outcome text := 'credited';
begin
  insert into public.username_purchases (session_id, user_id, amount, desired) values (p_session, p_user, p_amount, wanted)
  on conflict (session_id) do nothing;
  if not found then return 'duplicate'; end if;
  update public.profiles set username_credits = username_credits + 1 where id = p_user;
  if not found then
    update public.username_purchases set result = 'no_profile' where session_id = p_session;
    return 'no_profile';
  end if;
  if public.username_status(wanted) = 'ok' then
    begin
      update public.profiles set username = wanted, username_changed_at = now(), username_credits = username_credits - 1 where id = p_user;
      outcome := 'applied';
    exception when unique_violation then outcome := 'credited';
    end;
  end if;
  update public.username_purchases set result = outcome where session_id = p_session;
  return outcome;
end $$;
revoke execute on function public.grant_username_change(text, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.grant_username_change(text, uuid, text, integer) to service_role;

notify pgrst, 'reload schema';
