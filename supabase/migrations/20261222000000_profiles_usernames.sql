-- Usernames, display names, bios and public profiles. Run after 20261221000000_audit_log.sql. Safe to run again.
--  * username: unique, 3-20 lowercase letters, numbers or underscores. Chosen at sign-up (or once, free, by
--    accounts made before this). Each later change costs one username_credits, bought for $10 in Stripe Checkout.
--  * display_name: free to change, at most once every 30 days. Admins (service role) are not limited.
--  * bio: up to 280 characters.  is_public: profile page visible to anyone (default on).

alter table public.profiles
  add column if not exists username                text,
  add column if not exists username_changed_at     timestamptz,
  add column if not exists username_credits        integer not null default 0,
  add column if not exists display_name_changed_at timestamptz,
  add column if not exists bio                     text,
  add column if not exists is_public               boolean not null default true;

alter table public.profiles drop constraint if exists profiles_username_format;
alter table public.profiles add constraint profiles_username_format check (username is null or username ~ '^[a-z0-9_]{3,20}$');
alter table public.profiles drop constraint if exists profiles_bio_length;
alter table public.profiles add constraint profiles_bio_length check (bio is null or char_length(bio) <= 280);
alter table public.profiles drop constraint if exists profiles_display_name_length;
alter table public.profiles add constraint profiles_display_name_length check (display_name is null or char_length(display_name) <= 80);
alter table public.profiles drop constraint if exists profiles_username_credits_nonneg;
alter table public.profiles add constraint profiles_username_credits_nonneg check (username_credits >= 0);
create unique index if not exists profiles_username_key on public.profiles (username);

-- Users edit these directly; username and everything else go through the functions below or the server.
revoke update on public.profiles from authenticated;
grant update (display_name, bio, is_public, marketing_opt_in) on public.profiles to authenticated;

-- Display name: once every 30 days for the user themselves.
create or replace function public.profiles_display_name_guard()
returns trigger language plpgsql as $$
begin
  if new.display_name is distinct from old.display_name then
    new.display_name := nullif(btrim(new.display_name), '');
    if new.display_name is not distinct from old.display_name then return new; end if;
    if current_user = 'authenticated' and old.display_name_changed_at > now() - interval '30 days' then
      raise exception 'You can change your display name again on %.', to_char(old.display_name_changed_at + interval '30 days', 'FMMonth FMDD, YYYY')
        using errcode = 'P0001', hint = 'display_name_locked';
    end if;
    new.display_name_changed_at := now();
  end if;
  if new.bio is distinct from old.bio then new.bio := nullif(btrim(new.bio), ''); end if;
  return new;
end $$;
drop trigger if exists profiles_display_name_guard on public.profiles;
create trigger profiles_display_name_guard before update on public.profiles
  for each row execute function public.profiles_display_name_guard();

-- Names nobody can take: they would look official or clash with site pages.
create or replace function public.username_reserved(name text)
returns boolean language sql immutable as $$
  select name = any (array['admin','admins','administrator','folio','folioteam','folio_team','folioanalyzer','support','help',
    'staff','team','official','mod','moderator','root','system','studio','api','www','mail','email','billing','security',
    'profile','profiles','settings','account','accounts','login','logout','signup','null','undefined','me','you','user','users','u']);
$$;

-- 'ok', 'invalid', 'reserved' or 'taken'. Anyone may ask (the sign-up form checks before an account exists).
create or replace function public.username_status(name text)
returns text language sql stable security definer set search_path = public as $$
  select case
    when lower(btrim(coalesce(name, ''))) !~ '^[a-z0-9_]{3,20}$' then 'invalid'
    when public.username_reserved(lower(btrim(name))) then 'reserved'
    when exists (select 1 from public.profiles where username = lower(btrim(name)) and id is distinct from auth.uid()) then 'taken'
    else 'ok' end;
$$;
revoke execute on function public.username_status(text) from public;
grant execute on function public.username_status(text) to anon, authenticated;

-- Set or change the caller's username. The first one is free; after that each change uses a paid credit.
create or replace function public.set_username(name text)
returns text language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  wanted text := lower(btrim(coalesce(name, '')));
  cur record;
  st text;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  select username, username_credits into cur from public.profiles where id = me for update;
  if not found then raise exception 'Your account is still being set up.' using errcode = 'P0001'; end if;
  if cur.username = wanted then return 'unchanged'; end if;
  st := public.username_status(wanted);
  if st = 'invalid' then raise exception 'Use 3-20 lowercase letters, numbers or underscores.' using errcode = 'P0001', hint = 'invalid'; end if;
  if st = 'reserved' then raise exception 'That username is reserved.' using errcode = 'P0001', hint = 'reserved'; end if;
  if st = 'taken' then raise exception 'That username is taken.' using errcode = 'P0001', hint = 'taken'; end if;
  if cur.username is not null and cur.username_credits < 1 then
    raise exception 'Changing your username costs $10.' using errcode = 'P0001', hint = 'payment_required';
  end if;
  update public.profiles
     set username = wanted, username_changed_at = now(),
         username_credits = username_credits - case when cur.username is null then 0 else 1 end
   where id = me;
  return 'changed';
exception when unique_violation then
  raise exception 'That username is taken.' using errcode = 'P0001', hint = 'taken';
end $$;
revoke execute on function public.set_username(text) from public, anon;
grant execute on function public.set_username(text) to authenticated;

-- Paid username changes. One row per Stripe Checkout session, so a resent webhook can't add a second credit.
create table if not exists public.username_purchases (
  session_id  text primary key,
  user_id     uuid not null,
  amount      integer,
  desired     text,
  result      text,
  created_at  timestamptz not null default now()
);
alter table public.username_purchases enable row level security;
revoke all on public.username_purchases from anon, authenticated;

-- Called by the stripe-webhook function (service role) after a $10 payment: adds a credit, then
-- applies the username they asked for if it is still free. Returns 'applied', 'credited' or 'duplicate'.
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
  if wanted ~ '^[a-z0-9_]{3,20}$' and not public.username_reserved(wanted)
     and not exists (select 1 from public.profiles where username = wanted and id <> p_user) then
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

-- A public profile by username, or nothing if it is private or doesn't exist. Never includes holdings or email.
create or replace function public.public_profile(name text)
returns table (username text, display_name text, bio text, joined timestamptz, is_pro boolean)
language sql stable security definer set search_path = public as $$
  select p.username, p.display_name, p.bio, p.created_at, p.plan = 'pro'
  from public.profiles p
  where p.username = lower(btrim(coalesce(name, ''))) and (p.is_public or p.id = auth.uid());
$$;
revoke execute on function public.public_profile(text) from public;
grant execute on function public.public_profile(text) to anon, authenticated;

-- New sign-ups: also take the username from the sign-up form when it is valid and free.
-- A clash (two people signing up with the same name at once) leaves it empty; they pick one, free, after.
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
  end if;
  return new;
end $$;

-- Admins can now change usernames too; include that in what users see in their Alerts.
create or replace function public.my_account_activity()
returns table (id bigint, action text, detail jsonb, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.id, a.action,
         jsonb_strip_nulls(case a.action
           when 'set_plan' then jsonb_build_object('from', a.detail->'from', 'to', a.detail->'to', 'interval', a.detail->'interval', 'note', a.detail->'note')
           when 'set_username' then jsonb_build_object('from', a.detail->'from', 'to', a.detail->'to', 'note', a.detail->'note')
           else jsonb_build_object('trades_before', a.detail->'trades_before', 'trades_after', a.detail->'trades_after', 'note', a.detail->'note')
         end),
         a.created_at
  from public.admin_actions a
  where auth.uid() is not null
    and a.target_user_id = auth.uid()
    and a.admin_id is distinct from auth.uid()
    and a.action in ('edit_portfolio', 'set_plan', 'set_username')
  order by a.created_at desc
  limit 50;
$$;
revoke execute on function public.my_account_activity() from public, anon;
grant execute on function public.my_account_activity() to authenticated;
