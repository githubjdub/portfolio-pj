-- Earlier versions: dated copies of every member's portfolios and settings, so nothing an update, a bug or a slip
-- changes is ever the only copy. Run after 20270326000000_my_activity.sql. Safe to run more than once.
--   * Before a portfolio changes, the version it replaces is kept: the first change each day, any save that changes or
--     removes three or more trades, and smaller edits at most every 10 minutes. A deleted portfolio is always kept.
--   * Settings (watchlist, notes, net worth, tax return, planner inputs) are kept once a day.
--   * The newest 20 copies stay, plus one a day for 30 days. Copies of a deleted portfolio go 30 days after it does.
--   * A page still open from before an update can't save over a portfolio that a newer Folio has written.
--   * Members see only their own copies. Deleting an account deletes its copies.

create table if not exists public.safe_copies (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references auth.users (id) on delete cascade,
  kind         text not null check (kind in ('portfolio', 'settings')),
  portfolio_id uuid,                       -- not a reference: a deleted portfolio's copies outlive it
  local_id     text,
  name         text,
  data         jsonb not null,
  trades       integer not null default 0,
  securities   integer not null default 0,
  saved_at     timestamptz not null,       -- when the member last saved this version
  kept_at      timestamptz not null default now(),
  deleted_at   timestamptz                 -- when its portfolio was deleted
);
create index if not exists safe_copies_user_idx on public.safe_copies (user_id, kind, portfolio_id, id desc);
create index if not exists safe_copies_deleted_idx on public.safe_copies (deleted_at) where deleted_at is not null;
alter table public.safe_copies enable row level security;
revoke all on public.safe_copies from anon, authenticated;
grant all on public.safe_copies to service_role;

-- A portfolio's content without what only the page uses (a trade's form being open or closed).
create or replace function public.copy_trades(p_data jsonb)
returns setof jsonb language sql immutable set search_path = public as $$
  select t - 'collapsed' from jsonb_array_elements(case jsonb_typeof(p_data -> 'transactions') when 'array' then p_data -> 'transactions' else '[]'::jsonb end) t;
$$;

create or replace function public.tidy_copies(p_user uuid, p_kind text, p_portfolio uuid)
returns void language sql security definer set search_path = public as $$
  delete from safe_copies where deleted_at < now() - interval '30 days';
  delete from safe_copies c using (
    select id, row_number() over (order by id desc) as nth,
           row_number() over (partition by (kept_at at time zone 'America/New_York')::date order by id) as of_day, kept_at
    from safe_copies where user_id = p_user and kind = p_kind and portfolio_id is not distinct from p_portfolio
  ) x where c.id = x.id and x.nth > 20 and (x.of_day > 1 or x.kept_at < now() - interval '30 days');
$$;

create or replace function public.keep_portfolio_copy()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  last timestamptz;
  changed int;
begin
  if tg_op = 'DELETE' then
    -- When the whole account is being deleted, nothing is kept.
    if exists (select 1 from auth.users where id = old.user_id) then
      insert into safe_copies (user_id, kind, portfolio_id, local_id, name, data, trades, securities, saved_at)
      select old.user_id, 'portfolio', old.id, old.local_id, old.name, old.data, old.trades, old.securities, old.updated_at where old.trades > 0;
      update safe_copies set deleted_at = now() where user_id = old.user_id and portfolio_id = old.id and deleted_at is null;
    end if;
    return null;
  end if;
  if old.trades = 0 or old.data = new.data then return null; end if;
  select count(*) into changed from (select copy_trades(old.data) except all select copy_trades(new.data)) t;
  select max(kept_at) into last from safe_copies where user_id = old.user_id and kind = 'portfolio' and portfolio_id = old.id;
  if last is null or (last at time zone 'America/New_York')::date < (now() at time zone 'America/New_York')::date
     or changed >= 3 or (changed > 0 and last < now() - interval '10 minutes') then
    insert into safe_copies (user_id, kind, portfolio_id, local_id, name, data, trades, securities, saved_at)
    values (old.user_id, 'portfolio', old.id, old.local_id, old.name, old.data, old.trades, old.securities, old.updated_at);
    perform tidy_copies(old.user_id, 'portfolio', old.id);
  end if;
  return null;
end $$;
drop trigger if exists keep_portfolio_copy on public.saved_portfolios;
create trigger keep_portfolio_copy after update of data or delete on public.saved_portfolios
  for each row execute function public.keep_portfolio_copy();

create or replace function public.keep_settings_copy()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.data = new.data or old.data = '{}'::jsonb or exists (select 1 from safe_copies where user_id = old.user_id and kind = 'settings'
       and (kept_at at time zone 'America/New_York')::date = (now() at time zone 'America/New_York')::date) then return null; end if;
  insert into safe_copies (user_id, kind, data, saved_at) values (old.user_id, 'settings', old.data, old.updated_at);
  perform tidy_copies(old.user_id, 'settings', null);
  return null;
end $$;
drop trigger if exists keep_settings_copy on public.user_settings;
create trigger keep_settings_copy after update on public.user_settings
  for each row execute function public.keep_settings_copy();

-- The page writes a version number into what it saves. An older page may not replace what a newer one saved.
create or replace function public.newest_page_saves()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user = 'authenticated' and jsonb_typeof(old.data -> 'version') = 'number'
     and (old.data ->> 'version')::numeric > (case jsonb_typeof(new.data -> 'version') when 'number' then (new.data ->> 'version')::numeric else 0 end) then
    raise exception 'old_page' using errcode = 'P0001', hint = 'Folio was updated. Reload the page to save.';
  end if;
  return new;
end $$;
drop trigger if exists newest_page_saves on public.saved_portfolios;
create trigger newest_page_saves before update of data on public.saved_portfolios
  for each row execute function public.newest_page_saves();
drop trigger if exists newest_page_saves on public.user_settings;
create trigger newest_page_saves before update of data on public.user_settings
  for each row execute function public.newest_page_saves();

-- A first copy of everything saved today.
insert into public.safe_copies (user_id, kind, portfolio_id, local_id, name, data, trades, securities, saved_at)
select s.user_id, 'portfolio', s.id, s.local_id, s.name, s.data, s.trades, s.securities, s.updated_at from public.saved_portfolios s
where s.trades > 0 and not exists (select 1 from public.safe_copies c where c.user_id = s.user_id and c.portfolio_id = s.id);
insert into public.safe_copies (user_id, kind, data, saved_at)
select s.user_id, 'settings', s.data, s.updated_at from public.user_settings s
where s.data <> '{}'::jsonb and not exists (select 1 from public.safe_copies c where c.user_id = s.user_id and c.kind = 'settings');

-- The member's own copies, newest first, and one of them in full.
create or replace function public.my_copies()
returns table (id bigint, kind text, local_id text, name text, trades integer, stocks integer, saved_at timestamptz, deleted boolean)
language sql stable security definer set search_path = public as $$
  select c.id, c.kind, c.local_id, c.name, c.trades, c.securities, c.saved_at, c.deleted_at is not null
  from safe_copies c where c.user_id = auth.uid() and (c.deleted_at is null or c.deleted_at > now() - interval '30 days')
  order by c.saved_at desc, c.id desc limit 300;
$$;
create or replace function public.my_copy(p_id bigint)
returns jsonb language sql stable security definer set search_path = public as $$
  select c.data from safe_copies c where c.id = p_id and c.user_id = auth.uid();
$$;
revoke execute on function public.copy_trades(jsonb), public.tidy_copies(uuid, text, uuid), public.keep_portfolio_copy(), public.keep_settings_copy(), public.newest_page_saves(), public.my_copies(), public.my_copy(bigint) from public, anon, authenticated;
grant execute on function public.my_copies(), public.my_copy(bigint) to authenticated;
