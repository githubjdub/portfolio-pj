-- Profile showcase: what a member chooses to show about one portfolio on their public profile
-- and in links they share. The page sends a snapshot built from the owner's portfolio:
--   returns (percent, by range and all-time), a performance line indexed to 100, holdings by weight,
--   and dollar amounts only when the owner turns them on.
-- This table keeps the owner's choices and trims the snapshot to match them, so turning
-- dollar amounts or holdings off removes them here too, whatever the page sent.

create table if not exists public.profile_showcase (
  user_id          uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  enabled          boolean not null default false,
  show_performance boolean not null default true,
  holdings         text not null default 'top' check (holdings in ('none', 'top', 'all')),
  show_values      boolean not null default false,
  snapshot         jsonb not null default '{}'::jsonb,
  updated_at       timestamptz not null default now()
);

alter table public.profile_showcase enable row level security;
drop policy if exists "Members read their showcase" on public.profile_showcase;
create policy "Members read their showcase" on public.profile_showcase for select to authenticated using (user_id = auth.uid());
drop policy if exists "Members add their showcase" on public.profile_showcase;
create policy "Members add their showcase" on public.profile_showcase for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "Members change their showcase" on public.profile_showcase;
create policy "Members change their showcase" on public.profile_showcase for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "Members remove their showcase" on public.profile_showcase;
create policy "Members remove their showcase" on public.profile_showcase for delete to authenticated using (user_id = auth.uid());
revoke all on public.profile_showcase from anon, authenticated;
grant select, delete on public.profile_showcase to authenticated;
grant insert (enabled, show_performance, holdings, show_values, snapshot) on public.profile_showcase to authenticated;
grant update (enabled, show_performance, holdings, show_values, snapshot) on public.profile_showcase to authenticated;
grant all on public.profile_showcase to service_role;

-- Trims the snapshot to the owner's choices before it is stored.
create or replace function public.profile_showcase_trim()
returns trigger language plpgsql set search_path = public as $$
declare
  snap jsonb := case when jsonb_typeof(new.snapshot) = 'object' then new.snapshot else '{}'::jsonb end;
begin
  if tg_op = 'UPDATE' then new.user_id := old.user_id; end if;
  new.updated_at := now();
  if not new.show_values then
    snap := snap - 'value' - 'gain' - 'cost';
    if jsonb_typeof(snap -> 'holdings') = 'array' then
      snap := jsonb_set(snap, '{holdings}', (select coalesce(jsonb_agg(h - 'v' - 'g' - 'shares'), '[]'::jsonb) from jsonb_array_elements(snap -> 'holdings') h));
    end if;
  end if;
  if new.holdings = 'none' then
    snap := snap - 'holdings' - 'sectors';
  elsif new.holdings = 'top' and jsonb_typeof(snap -> 'holdings') = 'array' then
    snap := jsonb_set(snap, '{holdings}', (select coalesce(jsonb_agg(h order by n), '[]'::jsonb) from jsonb_array_elements(snap -> 'holdings') with ordinality x(h, n) where n <= 5));
  end if;
  if not new.show_performance then
    snap := snap - 'series' - 'returns' - 'bench' - 'total';
  end if;
  if pg_column_size(snap) > 200000 then
    raise exception 'too_large' using errcode = 'P0001', hint = 'The showcase is too large to save.';
  end if;
  new.snapshot := snap;
  return new;
end $$;

drop trigger if exists profile_showcase_trim on public.profile_showcase;
create trigger profile_showcase_trim before insert or update on public.profile_showcase
  for each row execute function public.profile_showcase_trim();

-- A public profile's showcase, for anyone (signed in or not). Private profiles show nothing,
-- except to their owner.
create or replace function public.public_showcase(name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select s.snapshot || jsonb_build_object(
           'show', jsonb_build_object('performance', s.show_performance, 'holdings', s.holdings, 'values', s.show_values),
           'updated_at', s.updated_at)
  from public.profiles p
  join public.profile_showcase s on s.user_id = p.id
  where p.username = lower(btrim(coalesce(name, '')))
    and (p.is_public or p.id = auth.uid())
    and s.enabled;
$$;
revoke execute on function public.public_showcase(text) from public;
grant execute on function public.public_showcase(text) to anon, authenticated, service_role;
