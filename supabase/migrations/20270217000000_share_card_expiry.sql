-- Shared cards: a code lasts a year from the last time anyone checked it, then its copy is removed.
-- Each code belongs to one shared card, not to a member. Checking a code keeps it for another year, so cards
-- people still look at never expire, and ones nobody opens stop taking up space.

alter table public.share_cards add column if not exists last_opened date not null default current_date;
create index if not exists share_cards_opened_idx on public.share_cards (last_opened);

-- What a code stands for. Anyone holding the code already has the image, so no sign-in is needed.
create or replace function public.share_card(p_code text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare k text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')); c share_cards;
begin
  select * into c from share_cards where code = k;
  if c.code is null or c.last_opened < current_date - 365 then return null; end if;
  if c.last_opened < current_date then update share_cards set last_opened = current_date where code = k; end if;  -- at most one write a day
  return c.card || jsonb_build_object('code', c.code, 'created_at', c.created_at, 'mine', c.user_id = auth.uid(),
    'until', current_date + 365, 'profile', (select username from profiles where id = c.user_id and is_public));
end $$;
revoke execute on function public.share_card(text) from public;
grant execute on function public.share_card(text) to anon, authenticated, service_role;

create or replace function public.prune_share_cards()
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  delete from share_cards where last_opened < current_date - 365;
  get diagnostics n = row_count; return n;
end $$;
revoke all on function public.prune_share_cards() from public, anon, authenticated;
grant execute on function public.prune_share_cards() to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('folio-prune-share-cards', '37 9 * * *', 'select public.prune_share_cards()');
  end if;
end $$;
