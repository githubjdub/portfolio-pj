-- Published figures worked out by Folio, a daily record nobody can backdate, and check codes for shared cards.
-- Run after 20270206000000_avatars.sql. Safe to run more than once.
--
-- Before this, the page worked out a member's returns and the database believed them. Now the `proof` edge function
-- recalculates them from the member's saved trades and real closing prices, and writes them over what the page sent:
--   snapshot.checked   what Folio found: {at, src: 'broker' | 'typed', odd, miss, live}. Only `proof` can write it.
--   snapshot.unchecked true on anything a page published that `proof` hasn't recalculated yet. Once checking is on
--                      (the first check has run), unchecked returns don't rank in the Arena.
-- Between checks, a new publish keeps the last checked figures instead of the page's own.
--
--   holdings_log: what each saved portfolio held, by day, as the database saw it. Never taken from trade dates, so a
--     winning trade typed in later adds nothing to it. A save after the 4pm New York close counts from the next day.
--   share_cards: a copy of each shared card, kept under a code printed on the image, so anyone can compare the two.

-- ---- The daily record ----
create table if not exists public.holdings_log (
  portfolio_id uuid not null references public.saved_portfolios (id) on delete cascade,
  day          date not null,
  shares       jsonb not null,           -- {"AAPL": 12.5}; in force from this day's close until the next row
  primary key (portfolio_id, day)
);
alter table public.holdings_log enable row level security;
revoke all on public.holdings_log from anon, authenticated;
grant all on public.holdings_log to service_role;

create or replace function public.holdings_json(p_data jsonb)
returns jsonb language sql immutable set search_path = public as $$
  select coalesce(jsonb_object_agg(h.ticker, h.held), '{}'::jsonb) from public.holdings_of(p_data) h where h.held > 0.000001;
$$;

create or replace function public.holdings_log_day()
returns date language sql stable as $$ select ((now() at time zone 'America/New_York') + interval '8 hours')::date $$;

create or replace function public.log_holdings()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  d date := holdings_log_day();
  now_held jsonb := holdings_json(new.data);
  last_held jsonb;
begin
  select shares into last_held from holdings_log where portfolio_id = new.id order by day desc limit 1;
  if last_held is not distinct from now_held or (last_held is null and now_held = '{}'::jsonb) then return null; end if;
  insert into holdings_log (portfolio_id, day, shares) values (new.id, d, now_held)
  on conflict (portfolio_id, day) do update set shares = excluded.shares;
  return null;
end $$;
drop trigger if exists log_holdings on public.saved_portfolios;
create trigger log_holdings after insert or update of data on public.saved_portfolios
  for each row execute function public.log_holdings();

-- Portfolios saved before this start their record today.
insert into public.holdings_log (portfolio_id, day, shares)
select sp.id, public.holdings_log_day(), public.holdings_json(sp.data)
from public.saved_portfolios sp
where public.holdings_json(sp.data) <> '{}'::jsonb
  and not exists (select 1 from public.holdings_log l where l.portfolio_id = sp.id);

-- ---- Checked figures on what members publish ----
create table if not exists public.return_checks_state (
  only_row   boolean primary key default true check (only_row),
  started_at timestamptz not null default now()
);
alter table public.return_checks_state enable row level security;
revoke all on public.return_checks_state from anon, authenticated;
grant all on public.return_checks_state to service_role;

-- Runs before the other publish triggers (they fire in name order).
create or replace function public.profile_showcase_checked()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  snap jsonb := new.snapshot;
  base jsonb;
begin
  -- The release step and the check itself write figures that are already settled.
  if coalesce(current_setting('folio.showcase_release', true), '') = 'on' then return new; end if;
  if jsonb_typeof(snap) <> 'object' or snap = '{}'::jsonb then return new; end if;
  snap := (snap - 'checked') || '{"unchecked": true}'::jsonb;

  if new.delay_days in (0, 90) then
    select s.snapshot into base from profile_showcase s where s.user_id = new.user_id;
  else
    select q.snapshot into base from profile_showcase_queue q where q.user_id = new.user_id order by q.taken_at desc limit 1;
  end if;
  if jsonb_typeof(base -> 'checked') = 'object'
     and base ->> 'pid' is not distinct from snap ->> 'pid'
     and base ->> 'bench' is not distinct from snap ->> 'bench'
     and (new.delay_days <> 90 or base ->> 'asOf' is not distinct from snap ->> 'asOf')
     and (base ? 'returns') = (snap ? 'returns')
     and (base ? 'value') = (snap ? 'value')
     and coalesce(jsonb_array_length(nullif(base -> 'holdings', 'null'::jsonb)), -1) = coalesce(jsonb_array_length(nullif(snap -> 'holdings', 'null'::jsonb)), -1)
     and (base -> 'checked' ->> 'at')::timestamptz > now() - interval '3 days' then
    snap := (snap - 'unchecked')
         || (select coalesce(jsonb_object_agg(k, base -> k), '{}'::jsonb)
             from unnest(array['checked', 'returns', 'series', 'total', 'positions', 'holdings', 'value', 'gain', 'size', 'asOf']) k where base ? k);
    if jsonb_typeof(base -> 'traits') = 'object' then
      snap := snap || jsonb_build_object(
        'traits', coalesce(snap -> 'traits', '{}'::jsonb) || (select coalesce(jsonb_object_agg(k, base -> 'traits' -> k), '{}'::jsonb) from unnest(array['ret', 'risk', 'def', 'con']) k where base -> 'traits' ? k),
        'radar', coalesce(snap -> 'radar', '{}'::jsonb) || (select coalesce(jsonb_object_agg(k, base -> 'radar' -> k), '{}'::jsonb) from unnest(array['ret', 'risk', 'def', 'con']) k where base -> 'radar' ? k));
    end if;
  end if;
  new.snapshot := snap;
  return new;
end $$;
drop trigger if exists profile_showcase_checked on public.profile_showcase;
create trigger profile_showcase_checked before insert or update of snapshot on public.profile_showcase
  for each row execute function public.profile_showcase_checked();

-- A check that corrects a quarter just filed isn't the member amending it.
create or replace function public.profile_showcase_file()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  snap jsonb := new.snapshot;
  per date;
begin
  if new.delay_days <> 90 or not new.enabled or jsonb_typeof(snap) <> 'object'
     or jsonb_typeof(snap -> 'holdings') <> 'array' or coalesce(snap ->> 'asOf', '') !~ '^\d{4}-\d{2}-\d{2}$' then
    return null;
  end if;
  per := (snap ->> 'asOf')::date;
  if per > public.showcase_report_date() then return null; end if;
  snap := snap - 'series' - 'trades' - 'radar' - 'returns' - 'bench';
  insert into public.profile_filings (user_id, period, snapshot) values (new.user_id, per, snap)
  on conflict (user_id, period) do update
    set snapshot = excluded.snapshot,
        amended_at = case when profile_filings.snapshot -> 'holdings' is distinct from excluded.snapshot -> 'holdings'
                           and coalesce(current_setting('folio.showcase_check', true), '') <> 'on' then now() else profile_filings.amended_at end;
  return null;
end $$;

-- Everything `proof` needs about one saved portfolio (p_local null: the one the member's profile shows).
create or replace function public.share_facts(p_user uuid, p_local text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  pf saved_portfolios%rowtype;
  me profiles%rowtype;
begin
  select * into me from profiles where id = p_user;
  if p_local is null then
    select sp.* into pf from saved_portfolios sp where sp.id = profile_portfolio(p_user);
  else
    select sp.* into pf from saved_portfolios sp where sp.user_id = p_user and sp.local_id = p_local;
  end if;
  if pf.id is null then return null; end if;
  return jsonb_build_object(
    'local_id', pf.local_id, 'name', pf.name, 'saved_at', pf.updated_at,
    'transactions', case jsonb_typeof(pf.data -> 'transactions') when 'array' then pf.data -> 'transactions' else '[]'::jsonb end,
    'username', me.username, 'display_name', me.display_name,
    'broker', coalesce((verify_portfolio(p_user, pf.id) ->> 'verified')::boolean, false),
    'edits_90', (select coalesce(sum(h.edited + h.backdated + h.removed), 0) from history_edits h where h.portfolio_id = pf.id and h.day >= badge_today() - 90),
    'hidden', (select coalesce(jsonb_agg(h.ticker), '[]'::jsonb) from holding_hidden h where h.user_id = p_user),
    'log', (select coalesce(jsonb_agg(jsonb_build_array(l.day, l.shares) order by l.day), '[]'::jsonb) from holdings_log l where l.portfolio_id = pf.id),
    -- Updates to check: the live profile and any still waiting out their delay.
    'updates', coalesce((select jsonb_agg(u) from (
        select null::bigint as id, s.updated_at as seen, s.snapshot from profile_showcase s
         where s.user_id = p_user and s.enabled and s.snapshot ->> 'pid' = pf.local_id
        union all
        select q.id, q.taken_at, q.snapshot from profile_showcase_queue q
         where q.user_id = p_user and q.snapshot ->> 'pid' = pf.local_id and (q.snapshot ? 'unchecked' or not q.snapshot ? 'checked'
               or q.taken_at = (select max(taken_at) from profile_showcase_queue where user_id = p_user))
      ) u), '[]'::jsonb));
end $$;
revoke all on function public.share_facts(uuid, text) from public, anon, authenticated;
grant execute on function public.share_facts(uuid, text) to service_role;

-- Saves recalculated figures, unless the member published again meanwhile (the next check picks that up).
create or replace function public.apply_return_check(p_user uuid, p_id bigint, p_seen timestamptz, p_snapshot jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
declare done boolean;
begin
  if jsonb_typeof(p_snapshot -> 'checked') <> 'object' then raise exception 'not a checked snapshot'; end if;
  insert into return_checks_state default values on conflict do nothing;
  if p_id is not null then
    update profile_showcase_queue set snapshot = p_snapshot - 'unchecked' where id = p_id and user_id = p_user and taken_at = p_seen;
    return found;
  end if;
  perform set_config('folio.showcase_release', 'on', true), set_config('folio.showcase_check', 'on', true);
  update profile_showcase set snapshot = p_snapshot - 'unchecked' where user_id = p_user and updated_at = p_seen and enabled;
  done := found;
  perform set_config('folio.showcase_release', 'off', true), set_config('folio.showcase_check', 'off', true);
  return done;
end $$;
revoke all on function public.apply_return_check(uuid, bigint, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.apply_return_check(uuid, bigint, timestamptz, jsonb) to service_role;

-- Whether a published return may be ranked against others.
create or replace function public.return_counts(snap jsonb)
returns boolean language sql stable security definer set search_path = public as $$
  select not (snap ? 'unchecked') or not exists (select 1 from return_checks_state);
$$;

-- ---- Arena: only returns that count, and which ones match a linked brokerage ----
drop function if exists public.arena_members(text, text);
create function public.arena_members(p_period text default '1Y', p_tier text default 'pro')
returns table (username text, display_name text, ret numeric, updated_at timestamptz, is_me boolean, radar jsonb, verified boolean)
language sql stable security definer set search_path = public as $$
  select p.username, p.display_name, (s.snapshot -> 'returns' -> p_period ->> 'p')::numeric,
         s.updated_at, p.id = auth.uid(),
         case when jsonb_typeof(s.snapshot -> 'radar') = 'object' then s.snapshot -> 'radar' end,
         coalesce(s.snapshot -> 'checked' ->> 'src', '') = 'broker'
  from public.profiles p
  join public.profile_showcase s on s.user_id = p.id
  where p_period in ('3M', 'YTD', '1Y', '3Y')
    and auth.uid() is not null
    and (
      (p_tier = 'free' and not public.has_pro(p))
      or (p_tier = 'pro' and public.has_pro(p) and public.ci_is_pro(auth.uid()))
    )
    and p.is_public and p.username is not null
    and s.enabled and s.show_performance
    and s.updated_at > now() - interval '30 days'
    and jsonb_typeof(s.snapshot -> 'returns' -> p_period -> 'p') = 'number'
    and public.return_counts(s.snapshot)
  order by 3 desc
  limit 2000;
$$;
revoke execute on function public.arena_members(text, text) from public, anon;
grant execute on function public.arena_members(text, text) to authenticated, service_role;

create or replace function public.arena_summary(p_period text default '1Y')
returns table (kind text, n integer, p10 numeric, p25 numeric, p50 numeric, p75 numeric, p90 numeric, as_of date)
language sql stable security definer set search_path = public as $$
  with vals as (
    select a.kind, a.est as v, a.as_of from public.arena_perf a where a.period = p_period
    union all
    select 'users', (s.snapshot -> 'returns' -> p_period ->> 'p')::numeric, s.updated_at::date
    from public.profiles p
    join public.profile_showcase s on s.user_id = p.id
    where p.is_public and p.username is not null
      and public.has_pro(p)
      and s.enabled and s.show_performance
      and s.updated_at > now() - interval '30 days'
      and jsonb_typeof(s.snapshot -> 'returns' -> p_period -> 'p') = 'number'
      and public.return_counts(s.snapshot)
  )
  select v.kind, count(*)::int,
         percentile_cont(0.10) within group (order by v.v)::numeric,
         percentile_cont(0.25) within group (order by v.v)::numeric,
         percentile_cont(0.50) within group (order by v.v)::numeric,
         percentile_cont(0.75) within group (order by v.v)::numeric,
         percentile_cont(0.90) within group (order by v.v)::numeric,
         max(v.as_of)
  from vals v
  where p_period in ('3M', 'YTD', '1Y')
  group by v.kind;
$$;
revoke execute on function public.arena_summary(text) from public;
grant execute on function public.arena_summary(text) to anon, authenticated, service_role;

create or replace function public.public_arena_badge(name text)
returns jsonb language sql stable security definer set search_path = public as $$
  with me as (
    select p.id, s.snapshot
    from public.profiles p
    join public.profile_showcase s on s.user_id = p.id
    where p.username = lower(btrim(coalesce(name, '')))
      and (p.is_public or p.id = auth.uid())
      and s.enabled and s.show_performance
      and s.updated_at > now() - interval '30 days'
      and public.return_counts(s.snapshot)
  ),
  mine as (
    select per, (me.snapshot -> 'returns' -> per ->> 'p')::numeric as r0
    from me, unnest(array['YTD', '1Y']) as per
    where jsonb_typeof(me.snapshot -> 'returns' -> per -> 'p') = 'number'
  ),
  field as (
    select p.id, per, (s.snapshot -> 'returns' -> per ->> 'p')::numeric as r
    from public.profiles p
    join public.profile_showcase s on s.user_id = p.id,
    unnest(array['YTD', '1Y']) as per
    where p.is_public and p.username is not null
      and s.enabled and s.show_performance
      and s.updated_at > now() - interval '30 days'
      and jsonb_typeof(s.snapshot -> 'returns' -> per -> 'p') = 'number'
      and public.return_counts(s.snapshot)
  )
  select jsonb_object_agg(m.per, jsonb_build_object(
    'ret', m.r0,
    'members', (select jsonb_build_object('n', count(*), 'beat', count(*) filter (where f.r < m.r0))
                from field f, me where f.per = m.per and f.id <> me.id),
    'congress', (select jsonb_build_object('n', count(*), 'beat', count(*) filter (where a.est < m.r0))
                 from public.arena_perf a where a.kind = 'congress' and a.period = m.per),
    'funds', (select jsonb_build_object('n', count(*), 'beat', count(*) filter (where a.est < m.r0))
              from public.arena_perf a where a.kind = 'fund' and a.period = m.per)
  ))
  from mine m;
$$;
revoke execute on function public.public_arena_badge(text) from public;
grant execute on function public.public_arena_badge(text) to anon, authenticated, service_role;

-- ---- Shared cards ----
create table if not exists public.share_cards (
  code       text primary key check (code ~ '^[2-9A-HJ-NP-Z]{8}$'),
  user_id    uuid not null references auth.users (id) on delete cascade,
  card       jsonb not null,            -- exactly what the image shows, as Folio worked it out
  created_at timestamptz not null default now()
);
create index if not exists share_cards_user_idx on public.share_cards (user_id, created_at desc);
alter table public.share_cards enable row level security;
revoke all on public.share_cards from anon, authenticated;
grant all on public.share_cards to service_role;

-- Keeps a card and returns its code. The same card shared twice within a day keeps its first code.
create or replace function public.mint_share_card(p_user uuid, p_code text, p_card jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if pg_column_size(p_card) > 100000 then raise exception 'too_large' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('share-card:' || p_user::text));
  select code into c from share_cards where user_id = p_user and created_at > now() - interval '1 day'
    and card #- '{snap,checked,at}' = p_card #- '{snap,checked,at}' limit 1;
  if c is not null then return c; end if;
  if (select count(*) from share_cards where user_id = p_user and created_at > now() - interval '1 day') >= 40 then
    raise exception 'card_limit' using errcode = 'P0001', hint = 'You can make 40 cards a day. Try again tomorrow.';
  end if;
  insert into share_cards (code, user_id, card) values (p_code, p_user, p_card);
  return p_code;
end $$;
revoke all on function public.mint_share_card(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.mint_share_card(uuid, text, jsonb) to service_role;

-- What a code stands for. Anyone holding the code already has the image, so no sign-in is needed.
create or replace function public.share_card(p_code text)
returns jsonb language sql stable security definer set search_path = public as $$
  select c.card || jsonb_build_object('code', c.code, 'created_at', c.created_at, 'mine', c.user_id = auth.uid(),
           'profile', case when p.is_public then p.username end)
  from share_cards c left join profiles p on p.id = c.user_id
  where c.code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
$$;
revoke execute on function public.share_card(text) from public;
grant execute on function public.share_card(text) to anon, authenticated, service_role;

create or replace function public.delete_share_card(p_code text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  delete from share_cards where code = p_code and user_id = auth.uid();
  return found;
end $$;
revoke execute on function public.delete_share_card(text) from public, anon;
grant execute on function public.delete_share_card(text) to authenticated;
