-- Broker verification (Pro): members link a brokerage through Plaid, and Folio checks the holdings and buy dates
-- they typed in against what the broker reports. Their typed-in portfolio stays theirs; the broker only checks it.
-- Run after 20270119000000_clean_books.sql. Safe to run more than once.
--   plaid_items / broker_accounts / broker_holdings / broker_trades: written only by the `plaid` edge function
--     (service role). Access tokens never leave the server: members can't read these tables directly.
--   holding_hidden: tickers a member chose to hide from their profile. Folio still checks them; profiles say how many
--     are hidden, and hidden tickers are left out of the holdings list visitors see.
--   verify_portfolio(user, local_id): per-ticker results and a summary for one saved portfolio.
--   my_broker(): the member's linked brokerages and the check for the portfolio on their profile.
--   set_holding_hidden(ticker, hidden): hide or show a ticker.
--   public_record(username) gains 'verified'; public_showcase drops hidden tickers.

create table if not exists public.plaid_items (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users (id) on delete cascade,
  item_id          text not null unique,
  access_token     text not null,
  institution_id   text,
  institution_name text,
  status           text not null default 'ok' check (status in ('ok', 'login_required', 'error')),
  error            text,
  history_from     date,            -- earliest date the broker's trade history covers
  last_synced_at   timestamptz,
  created_at       timestamptz not null default now()
);
create index if not exists plaid_items_user_idx on public.plaid_items (user_id);

create table if not exists public.broker_accounts (
  account_id text primary key,
  item       uuid not null references public.plaid_items (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  name       text,
  mask       text,
  subtype    text
);

create table if not exists public.broker_holdings (
  item        uuid not null references public.plaid_items (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  account_id  text not null,
  security_id text not null,
  ticker      text,
  name        text,
  type        text,
  quantity    numeric not null default 0,
  cost_basis  numeric,
  price       numeric,
  primary key (account_id, security_id)
);
create index if not exists broker_holdings_user_idx on public.broker_holdings (user_id);

create table if not exists public.broker_trades (
  id          text primary key,     -- Plaid's investment_transaction_id
  item        uuid not null references public.plaid_items (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  account_id  text not null,
  ticker      text,
  date        date not null,
  type        text,
  subtype     text,
  quantity    numeric,
  price       numeric,
  amount      numeric
);
create index if not exists broker_trades_user_idx on public.broker_trades (user_id, ticker, date);

do $$ declare t text; begin
  foreach t in array array['plaid_items', 'broker_accounts', 'broker_holdings', 'broker_trades'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

create table if not exists public.holding_hidden (
  user_id    uuid not null references auth.users (id) on delete cascade,
  ticker     text not null check (ticker ~ '^[A-Z0-9.\-]{1,12}$'),
  created_at timestamptz not null default now(),
  primary key (user_id, ticker)
);
alter table public.holding_hidden enable row level security;
revoke all on public.holding_hidden from anon, authenticated;
grant all on public.holding_hidden to service_role;
drop policy if exists "Members read their hidden tickers" on public.holding_hidden;
create policy "Members read their hidden tickers" on public.holding_hidden for select to authenticated using (user_id = auth.uid());
grant select on public.holding_hidden to authenticated;

create or replace function public.set_holding_hidden(p_ticker text, p_hidden boolean)
returns void language plpgsql security definer set search_path = public as $$
declare t text := upper(btrim(coalesce(p_ticker, '')));
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if t !~ '^[A-Z0-9.\-]{1,12}$' then raise exception 'Not a ticker' using errcode = '22023'; end if;
  if p_hidden then
    if (select count(*) from holding_hidden where user_id = auth.uid()) >= 500 then return; end if;
    insert into holding_hidden (user_id, ticker) values (auth.uid(), t) on conflict do nothing;
  else
    delete from holding_hidden where user_id = auth.uid() and ticker = t;
  end if;
end $$;
revoke all on function public.set_holding_hidden(text, boolean) from public, anon;
grant execute on function public.set_holding_hidden(text, boolean) to authenticated;

-- The portfolio a member's profile is about: the one their showcase shares, else the one saved most recently.
create or replace function public.profile_portfolio(p_user uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select coalesce(
    (select sp.id from profile_showcase s join saved_portfolios sp on sp.user_id = s.user_id and sp.local_id = s.snapshot ->> 'pid'
      where s.user_id = p_user and s.enabled),
    (select sp.id from saved_portfolios sp where sp.user_id = p_user and sp.trades > 0 order by sp.updated_at desc limit 1));
$$;
revoke all on function public.profile_portfolio(uuid) from public, anon, authenticated;

-- Checks one saved portfolio against the member's linked brokerages.
--   Shares match when they're within 0.5% (or 0.01 shares). A typed buy date is confirmed by a broker buy of the same
--   stock within 3 days of it. Buys dated before the broker's history starts can't be matched one by one; they pass
--   when the broker already held at least that many shares when its history starts.
--   Holdings at the broker but missing from Folio must be added or hidden, so nobody leaves out their losers quietly.
create or replace function public.verify_portfolio(p_user uuid, p_portfolio uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  pf saved_portfolios%rowtype;
  hist_from date;
  synced timestamptz;
  rows jsonb;
  s jsonb;
begin
  select * into pf from saved_portfolios where id = p_portfolio and user_id = p_user;
  if not found or not exists (select 1 from plaid_items where user_id = p_user) then return null; end if;
  select min(history_from), min(last_synced_at) into hist_from, synced from plaid_items where user_id = p_user and status <> 'error';

  with folio as (
    select h.ticker, h.held from holdings_of(pf.data) h where h.held > 0.000001
  ),
  lots as (
    select upper(btrim(t ->> 'ticker')) ticker, tx_date(t) d, coalesce(t ->> 'action', 'Buy') = 'Sell' sell,
           case when (t ->> 'shares') ~ '^[0-9]+(\.[0-9]+)?([eE][-+]?[0-9]+)?$' then (t ->> 'shares')::numeric else 0 end shares
    from jsonb_array_elements(case jsonb_typeof(pf.data -> 'transactions') when 'array' then pf.data -> 'transactions' else '[]'::jsonb end) t
    where tx_date(t) is not null and coalesce(btrim(t ->> 'ticker'), '') <> ''
  ),
  broker as (
    select upper(bh.ticker) ticker, sum(bh.quantity) qty from broker_holdings bh
    where bh.user_id = p_user and bh.ticker is not null and coalesce(bh.type, '') not in ('cash') and bh.quantity > 0.000001
    group by 1
  ),
  -- Shares the broker already held when its trade history starts: what it holds now, less the buys and sells it reports.
  broker_old as (
    select b.ticker, b.qty - coalesce((select sum(bt.quantity) from broker_trades bt where bt.user_id = p_user and upper(bt.ticker) = b.ticker
                                        and bt.type in ('buy', 'sell')), 0) qty
    from broker b
  ),
  lot_check as (
    select l.ticker,
           count(*) filter (where not l.sell) lots,
           count(*) filter (where not l.sell and exists (select 1 from broker_trades bt where bt.user_id = p_user and upper(bt.ticker) = l.ticker
                                          and bt.type = 'buy' and abs(bt.date - l.d) <= 3)) confirmed,
           count(*) filter (where not l.sell and hist_from is not null and l.d < hist_from) older,
           -- Shares Folio says were bought before the history starts. They pass only if the broker held that many then,
           -- so a buy can't be moved back past the window to dodge the date check.
           coalesce(sum(case when l.sell then -l.shares else l.shares end) filter (where hist_from is not null and l.d < hist_from), 0) old_shares
    from lots l group by l.ticker
  ),
  joined as (
    select coalesce(f.ticker, b.ticker) ticker, f.held folio, b.qty broker,
           coalesce(lc.lots, 0) lots, coalesce(lc.confirmed, 0) confirmed, coalesce(lc.older, 0) older,
           coalesce(lc.old_shares, 0) > greatest(coalesce(bo.qty, 0), 0) + greatest(0.01, coalesce(bo.qty, 0) * 0.005) old_too_many,
           exists (select 1 from holding_hidden hh where hh.user_id = p_user and hh.ticker = coalesce(f.ticker, b.ticker)) hidden
    from folio f full join broker b on b.ticker = f.ticker
    left join lot_check lc on lc.ticker = coalesce(f.ticker, b.ticker)
    left join broker_old bo on bo.ticker = coalesce(f.ticker, b.ticker)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'ticker', j.ticker, 'folio', j.folio, 'broker', j.broker, 'hidden', j.hidden,
    'lots', j.lots, 'dates_ok', j.confirmed, 'dates_old', j.older,
    'status', case
      when j.folio is null then 'missing'                                   -- at the broker, not in Folio
      when j.broker is null then 'not_at_broker'                            -- typed in, broker doesn't hold it
      when abs(j.folio - j.broker) > greatest(0.01, j.broker * 0.005) then 'shares_differ'
      when j.confirmed + j.older < j.lots or j.old_too_many then 'dates_differ'
      else 'verified' end) order by j.ticker), '[]'::jsonb)
  into rows from joined j;

  select jsonb_build_object(
    'total', count(*) filter (where r ->> 'status' <> 'missing'),
    'verified', count(*) filter (where r ->> 'status' = 'verified'),
    'hidden', count(*) filter (where (r ->> 'hidden')::boolean),
    'issues', count(*) filter (where r ->> 'status' <> 'verified' and not ((r ->> 'hidden')::boolean and r ->> 'status' = 'missing')))
  into s from jsonb_array_elements(rows) r;

  return jsonb_build_object(
    'portfolio', pf.name, 'local_id', pf.local_id, 'history_from', hist_from, 'synced_at', synced,
    'rows', rows, 'summary', s,
    -- Verified: at least one holding, every one checks out (or is a hidden broker-only holding), synced in the last week.
    'verified', (s ->> 'total')::int > 0 and (s ->> 'issues')::int = 0 and synced > now() - interval '7 days');
end $$;
revoke all on function public.verify_portfolio(uuid, uuid) from public, anon, authenticated;

create or replace function public.my_broker()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then return null; end if;
  return jsonb_build_object(
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'institution', i.institution_name, 'status', i.status, 'error', i.error,
                         'synced_at', i.last_synced_at, 'history_from', i.history_from,
                         'accounts', (select coalesce(jsonb_agg(jsonb_build_object('name', a.name, 'mask', a.mask, 'subtype', a.subtype)), '[]'::jsonb)
                                      from broker_accounts a where a.item = i.id)) order by i.created_at)
                       from plaid_items i where i.user_id = uid), '[]'::jsonb),
    'hidden', coalesce((select jsonb_agg(h.ticker order by h.ticker) from holding_hidden h where h.user_id = uid), '[]'::jsonb),
    'check', verify_portfolio(uid, profile_portfolio(uid)));
end $$;
revoke all on function public.my_broker() from public, anon;
grant execute on function public.my_broker() to authenticated;

create or replace function public.public_record(name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'since', (select min((sp.created_at at time zone 'America/New_York')::date) from saved_portfolios sp where sp.user_id = p.id and sp.trades > 0),
    'edits_90', (select coalesce(sum(h.edited + h.backdated + h.removed), 0) from history_edits h where h.user_id = p.id and h.day >= badge_today() - 90),
    'saves_90', (select count(*) from history_edits h where h.user_id = p.id and h.day >= badge_today() - 90),
    'edits_all', (select coalesce(sum(h.edited + h.backdated + h.removed), 0) from history_edits h where h.user_id = p.id),
    'last_edit', (select max(h.day) from history_edits h where h.user_id = p.id),
    'broker', (select case when v is null then null else jsonb_build_object(
                 'verified', v -> 'verified', 'synced_at', v -> 'synced_at',
                 'checked', v -> 'summary' -> 'verified', 'total', v -> 'summary' -> 'total', 'hidden', v -> 'summary' -> 'hidden') end
               from (select verify_portfolio(p.id, profile_portfolio(p.id)) v) x))
  from profiles p
  where p.username = lower(btrim(coalesce(name, ''))) and (p.is_public or p.id = auth.uid());
$$;
revoke all on function public.public_record(text) from public;
grant execute on function public.public_record(text) to anon, authenticated, service_role;

-- Visitors never see hidden tickers in a shared holdings list.
create or replace function public.public_showcase(name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select (s.snapshot - 'trades' - 'holdings') || jsonb_build_object(
           'show', jsonb_build_object('performance', s.show_performance, 'holdings', s.holdings, 'values', s.show_values),
           'updated_at', coalesce(s.released_at, s.updated_at),
           'delay_days', s.delay_days)
         || case when jsonb_typeof(s.snapshot -> 'holdings') = 'array' then jsonb_build_object('holdings',
              coalesce((select jsonb_agg(h) from jsonb_array_elements(s.snapshot -> 'holdings') h
                        where not exists (select 1 from holding_hidden hh where hh.user_id = p.id and hh.ticker = upper(h ->> 't'))), '[]'::jsonb))
            else '{}'::jsonb end
  from public.profiles p
  join public.profile_showcase s on s.user_id = p.id
  where p.username = lower(btrim(coalesce(name, '')))
    and (p.is_public or p.id = auth.uid())
    and s.enabled
    and s.snapshot <> '{}'::jsonb;
$$;
revoke execute on function public.public_showcase(text) from public;
grant execute on function public.public_showcase(text) to anon, authenticated, service_role;

-- Whether a member has Pro, for the plaid edge function.
create or replace function public.user_has_pro(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select public.has_pro(p) from profiles p where p.id = p_user), false);
$$;
revoke all on function public.user_has_pro(uuid) from public, anon, authenticated;
grant execute on function public.user_has_pro(uuid) to service_role;

-- Hidden tickers never reach a published snapshot: not its holdings list and not its trades (so no feed post or
-- follower alert names them). Fires before profile_showcase_trim (triggers run in name order).
create or replace function public.profile_showcase_hide()
returns trigger language plpgsql security definer set search_path = public as $$
declare hidden jsonb;
begin
  if jsonb_typeof(new.snapshot) <> 'object' then return new; end if;
  select coalesce(jsonb_agg(ticker), '[]'::jsonb) into hidden from holding_hidden where user_id = new.user_id;
  if jsonb_array_length(hidden) = 0 then return new; end if;
  if jsonb_typeof(new.snapshot -> 'holdings') = 'array' then
    new.snapshot := jsonb_set(new.snapshot, '{holdings}', coalesce((select jsonb_agg(h) from jsonb_array_elements(new.snapshot -> 'holdings') h
                                                                    where not hidden ? upper(coalesce(h ->> 't', ''))), '[]'::jsonb));
  end if;
  if jsonb_typeof(new.snapshot -> 'trades') = 'array' then
    new.snapshot := jsonb_set(new.snapshot, '{trades}', coalesce((select jsonb_agg(x) from jsonb_array_elements(new.snapshot -> 'trades') x
                                                                  where not hidden ? upper(coalesce(x ->> 't', ''))), '[]'::jsonb));
  end if;
  return new;
end $$;
drop trigger if exists profile_showcase_hidden on public.profile_showcase;
create trigger profile_showcase_hidden before insert or update on public.profile_showcase
  for each row execute function public.profile_showcase_hide();
