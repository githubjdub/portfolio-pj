-- Folio accounts: one profile row per signed-in user, with their plan.
--
-- Run once in the Supabase dashboard (SQL Editor → New query → paste → Run),
-- or with the CLI: `supabase db push`. Safe to run again.
--
-- To give someone Pro by hand until payments are connected:
--   update public.profiles set plan = 'pro', plan_interval = 'month' where email = 'person@example.com';
-- To take it away:
--   update public.profiles set plan = 'free', plan_interval = null where email = 'person@example.com';

create table if not exists public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  email         text,
  display_name  text check (char_length(display_name) <= 80),
  plan          text not null default 'free' check (plan in ('free', 'pro')),
  plan_interval text check (plan_interval in ('month', 'year')),
  pro_since     timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists profiles_email_idx on public.profiles (lower(email));

-- Keep updated_at and pro_since current.
create or replace function public.profiles_touch()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  if new.plan = 'pro' and (tg_op = 'INSERT' or old.plan is distinct from 'pro') then
    new.pro_since := coalesce(new.pro_since, now());
  elsif new.plan = 'free' then
    new.pro_since := null;
  end if;
  return new;
end $$;

drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before insert or update on public.profiles
  for each row execute function public.profiles_touch();

-- Every new sign-up gets a free profile automatically.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email)
  on conflict (id) do update set email = excluded.email;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert or update of email on auth.users
  for each row execute function public.handle_new_user();

-- Backfill people who signed up before this migration.
insert into public.profiles (id, email)
select id, email from auth.users
on conflict (id) do nothing;

-- Row-level security: people can read their own row and change only their display name.
-- The plan can only be changed from the dashboard or the service role (later: the Stripe webhook).
alter table public.profiles enable row level security;

drop policy if exists "Read own profile" on public.profiles;
create policy "Read own profile" on public.profiles
  for select to authenticated using (auth.uid() = id);

drop policy if exists "Update own profile" on public.profiles;
create policy "Update own profile" on public.profiles
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;

-- Screenshot reads, for the daily limit and for cost tracking.
create table if not exists public.screenshot_imports (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  rows_found int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists screenshot_imports_user_time_idx on public.screenshot_imports (user_id, created_at desc);

alter table public.screenshot_imports enable row level security;

drop policy if exists "Read own imports" on public.screenshot_imports;
create policy "Read own imports" on public.screenshot_imports
  for select to authenticated using (auth.uid() = user_id);

revoke all on public.screenshot_imports from anon, authenticated;
grant select on public.screenshot_imports to authenticated;
-- Inserts come only from the parse-holdings function (service role), so users can't skip the limit.
