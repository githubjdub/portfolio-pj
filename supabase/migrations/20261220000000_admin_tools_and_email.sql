-- Admin tools and email preferences. Run after the earlier migrations. Safe to run again.

-- Email preferences and the welcome email.
alter table public.profiles
  add column if not exists marketing_opt_in    boolean not null default false,
  add column if not exists marketing_opt_in_at timestamptz,
  add column if not exists email_confirmed_at  timestamptz,
  add column if not exists welcome_sent_at     timestamptz;

-- People may change their own name and newsletter choice; nothing else.
revoke update on public.profiles from authenticated;
grant update (display_name, marketing_opt_in) on public.profiles to authenticated;

-- Record when someone opts in, and clear it when they opt out.
create or replace function public.profiles_marketing_touch()
returns trigger language plpgsql as $$
begin
  if new.marketing_opt_in and (tg_op = 'INSERT' or not old.marketing_opt_in) then
    new.marketing_opt_in_at := now();
  elsif not new.marketing_opt_in then
    new.marketing_opt_in_at := null;
  end if;
  return new;
end $$;

drop trigger if exists profiles_marketing_touch on public.profiles;
create trigger profiles_marketing_touch before insert or update of marketing_opt_in on public.profiles
  for each row execute function public.profiles_marketing_touch();

-- New sign-ups: copy the email, whether it is confirmed, and the sign-up form's newsletter box.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.profiles (id, email, email_confirmed_at, marketing_opt_in)
    values (new.id, new.email, new.email_confirmed_at, coalesce((new.raw_user_meta_data ->> 'marketing_opt_in')::boolean, false))
    on conflict (id) do update set email = excluded.email, email_confirmed_at = excluded.email_confirmed_at;
  else
    update public.profiles set email = new.email, email_confirmed_at = new.email_confirmed_at where id = new.id;
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert or update of email, email_confirmed_at on auth.users
  for each row execute function public.handle_new_user();

-- Existing accounts: fill in confirmation, and mark them as already welcomed so only new sign-ups get the email.
update public.profiles p set email_confirmed_at = u.email_confirmed_at
from auth.users u where u.id = p.id and p.email_confirmed_at is distinct from u.email_confirmed_at;
update public.profiles set welcome_sent_at = coalesce(welcome_sent_at, now())
where created_at < now() - interval '5 minutes';

-- Every change an admin makes to someone else's account. Only the server (service role) reads or writes it.
create table if not exists public.admin_actions (
  id             bigint generated always as identity primary key,
  admin_id       uuid,
  target_user_id uuid,
  target_email   text,
  action         text not null,
  detail         jsonb,
  created_at     timestamptz not null default now()
);
create index if not exists admin_actions_target_idx on public.admin_actions (target_user_id, created_at desc);
alter table public.admin_actions enable row level security;
revoke all on public.admin_actions from anon, authenticated;
