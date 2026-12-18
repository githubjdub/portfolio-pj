-- Congress & Insiders: public trade feeds, each member's watchlist, alerts, and phone (web push) subscriptions.
-- Trades are written only by the scheduled ingest job (service role). Anyone can read them.
-- Safe to run more than once.

-- ---------- Trades ----------
create table if not exists public.insider_trades (
  id            text primary key,              -- accession number + row, e.g. 0001234567-26-000123-n1
  accession     text not null,
  ticker        text,
  company       text,
  issuer_cik    text,
  insider       text not null,
  insider_cik   text,
  title         text,                          -- officer title, or Director / 10% owner
  is_director   boolean not null default false,
  is_officer    boolean not null default false,
  is_ten_pct    boolean not null default false,
  code          text not null,                 -- SEC transaction code: P purchase, S sale, A award, M exercise, F tax, G gift...
  acq_disp      text check (acq_disp in ('A', 'D')),
  shares        numeric,
  price         numeric,
  value         numeric,                       -- shares x price
  shares_after  numeric,
  planned       boolean not null default false, -- reported under a Rule 10b5-1 trading plan
  trade_date    date,
  filed_at      timestamptz not null,
  url           text,
  created_at    timestamptz not null default now()
);
create index if not exists insider_trades_ticker_idx on public.insider_trades (ticker, trade_date desc);
create index if not exists insider_trades_filed_idx on public.insider_trades (filed_at desc);
create index if not exists insider_trades_code_idx on public.insider_trades (code, filed_at desc);

create table if not exists public.congress_members (
  bioguide    text primary key,
  name        text not null,
  first_name  text,
  last_name   text,
  chamber     text check (chamber in ('house', 'senate')),
  state       text,
  district    text,
  party       text,
  committees  text[] not null default '{}',
  updated_at  timestamptz not null default now()
);

create table if not exists public.congress_trades (
  id           text primary key,               -- source document + row
  chamber      text not null check (chamber in ('house', 'senate')),
  member       text not null,                  -- name as filed
  bioguide     text references public.congress_members (bioguide) on delete set null,
  state        text,
  district     text,
  party        text,
  owner        text,                           -- self, spouse, joint, child
  ticker       text,
  asset        text,
  asset_type   text,
  type         text not null check (type in ('purchase', 'sale', 'sale_partial', 'exchange')),
  trade_date   date,
  disclosed    date not null,
  amount_min   numeric,
  amount_max   numeric,
  amount_text  text,
  doc_id       text,
  url          text,
  created_at   timestamptz not null default now()
);
create index if not exists congress_trades_ticker_idx on public.congress_trades (ticker, trade_date desc);
create index if not exists congress_trades_disclosed_idx on public.congress_trades (disclosed desc);
create index if not exists congress_trades_member_idx on public.congress_trades (bioguide, trade_date desc);

-- ---------- Each member's watchlist, alerts and phones ----------
create table if not exists public.ci_watch (
  user_id    uuid not null references auth.users (id) on delete cascade,
  kind       text not null check (kind in ('ticker', 'member')),
  key        text not null check (char_length(key) between 1 and 24),  -- ticker, or a member's bioguide id
  label      text check (char_length(label) <= 80),                 -- display name, e.g. the member's name
  sides      text not null default 'both' check (sides in ('buy', 'sell', 'both')),
  sources    text not null default 'both' check (sources in ('congress', 'insider', 'both')),
  min_value  numeric not null default 0 check (min_value >= 0),
  created_at timestamptz not null default now(),
  primary key (user_id, kind, key)
);
alter table public.ci_watch add column if not exists label text check (char_length(label) <= 80);
create index if not exists ci_watch_key_idx on public.ci_watch (kind, key);

create table if not exists public.ci_alerts (
  id         bigserial primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  source     text not null check (source in ('insider', 'congress')),
  trade_id   text not null,
  ticker     text,
  title      text not null,
  body       text not null,
  created_at timestamptz not null default now(),
  read_at    timestamptz,
  pushed_at  timestamptz,
  unique (user_id, source, trade_id)
);
create index if not exists ci_alerts_user_idx on public.ci_alerts (user_id, created_at desc);

create table if not exists public.push_subscriptions (
  endpoint    text primary key check (endpoint ~ '^https://'),
  user_id     uuid not null references auth.users (id) on delete cascade,
  p256dh      text not null,
  auth        text not null,
  user_agent  text,
  created_at  timestamptz not null default now(),
  last_ok_at  timestamptz,
  fail_count  integer not null default 0
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

create table if not exists public.ci_ingest_state (
  source      text primary key,                -- sec, house, senate, members
  cursor      jsonb not null default '{}',
  last_run    timestamptz,
  last_ok     timestamptz,
  last_error  text,
  rows_added  integer not null default 0
);

-- ---------- Access ----------
alter table public.insider_trades enable row level security;
alter table public.congress_members enable row level security;
alter table public.congress_trades enable row level security;
alter table public.ci_watch enable row level security;
alter table public.ci_alerts enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.ci_ingest_state enable row level security;

drop policy if exists "insider trades are public" on public.insider_trades;
create policy "insider trades are public" on public.insider_trades for select using (true);
drop policy if exists "members are public" on public.congress_members;
create policy "members are public" on public.congress_members for select using (true);
drop policy if exists "congress trades are public" on public.congress_trades;
create policy "congress trades are public" on public.congress_trades for select using (true);

drop policy if exists "own watchlist" on public.ci_watch;
create policy "own watchlist" on public.ci_watch for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "read own alerts" on public.ci_alerts;
create policy "read own alerts" on public.ci_alerts for select to authenticated using (user_id = auth.uid());
drop policy if exists "mark own alerts" on public.ci_alerts;
create policy "mark own alerts" on public.ci_alerts for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "delete own alerts" on public.ci_alerts;
create policy "delete own alerts" on public.ci_alerts for delete to authenticated using (user_id = auth.uid());
drop policy if exists "see own phones" on public.push_subscriptions;
create policy "see own phones" on public.push_subscriptions for select to authenticated using (user_id = auth.uid());
drop policy if exists "remove own phones" on public.push_subscriptions;
create policy "remove own phones" on public.push_subscriptions for delete to authenticated using (user_id = auth.uid());

grant select on public.insider_trades, public.congress_members, public.congress_trades to anon, authenticated;
grant select, insert, update, delete on public.ci_watch to authenticated;
grant select, delete on public.ci_alerts to authenticated;
grant update (read_at) on public.ci_alerts to authenticated;
grant select, delete on public.push_subscriptions to authenticated;
grant all on public.insider_trades, public.congress_members, public.congress_trades, public.ci_watch, public.ci_alerts,
  public.push_subscriptions, public.ci_ingest_state to service_role;
grant usage, select on all sequences in schema public to service_role;

-- A watchlist has room for 200 entries.
create or replace function public.ci_watch_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.ci_watch where user_id = new.user_id) >= 200 then
    raise exception 'Your watchlist is full (200 entries).' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists ci_watch_limit on public.ci_watch;
create trigger ci_watch_limit before insert on public.ci_watch for each row execute function public.ci_watch_limit();

-- Pro members and admins get alerts.
create or replace function public.ci_is_pro(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select p.plan = 'pro' or coalesce(p.is_admin, false) from public.profiles p where p.id = p_user), false);
$$;
revoke all on function public.ci_is_pro(uuid) from public, anon;
grant execute on function public.ci_is_pro(uuid) to authenticated, service_role;

-- Saves this browser's push subscription for the signed-in member. A browser signed in to a
-- different account before moves to this one.
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if p_endpoint !~ '^https://' or length(p_endpoint) > 1000 or length(p_p256dh) > 200 or length(p_auth) > 100 then
    raise exception 'Not a push subscription' using errcode = '22023';
  end if;
  if (select count(*) from public.push_subscriptions where user_id = auth.uid() and endpoint <> p_endpoint) >= 10 then
    delete from public.push_subscriptions where endpoint = (
      select endpoint from public.push_subscriptions where user_id = auth.uid() order by coalesce(last_ok_at, created_at) limit 1);
  end if;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth, user_agent)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
    user_agent = excluded.user_agent, fail_count = 0;
end $$;
revoke all on function public.save_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;

-- ---------- Signals ----------
-- Per-ticker activity over the last p_days: open-market insider buys and sells, and Congress trades.
-- p_tickers null: the 60 most active tickers.
create or replace function public.ci_signals(p_tickers text[] default null, p_days integer default 90)
returns table (
  ticker text, company text,
  insider_buys integer, insider_buyers integer, insider_buy_value numeric, insider_csuite_buys integer,
  insider_cluster boolean, insider_sells integer, insider_sellers integer, insider_sell_value numeric, insider_planned_sells integer,
  congress_buys integer, congress_sells integer, congress_buyers integer, congress_sellers integer,
  congress_buy_est numeric, congress_sell_est numeric, congress_bipartisan boolean, last_activity date
) language sql stable security definer set search_path = public as $$
  with d as (select greatest(7, least(coalesce(p_days, 90), 365)) as days),
  ins as (
    select upper(t.ticker) as ticker, max(t.company) as company,
      count(*) filter (where t.code = 'P')::int as buys,
      count(distinct t.insider) filter (where t.code = 'P')::int as buyers,
      coalesce(sum(t.value) filter (where t.code = 'P'), 0) as buy_value,
      count(*) filter (where t.code = 'P' and t.title ~* '(chief|ceo|cfo|coo|president|chair)')::int as csuite,
      (count(distinct t.insider) filter (where t.code = 'P' and t.trade_date >= current_date - 30) >= 3) as cluster,
      count(*) filter (where t.code = 'S')::int as sells,
      count(distinct t.insider) filter (where t.code = 'S')::int as sellers,
      coalesce(sum(t.value) filter (where t.code = 'S'), 0) as sell_value,
      count(*) filter (where t.code = 'S' and t.planned)::int as planned,
      max(t.trade_date) as last
    from insider_trades t, d
    where t.ticker is not null and t.code in ('P', 'S') and t.trade_date >= current_date - d.days
      and (p_tickers is null or upper(t.ticker) = any (select upper(x) from unnest(p_tickers) x))
    group by 1
  ),
  con as (
    select upper(c.ticker) as ticker, max(c.asset) as company,
      count(*) filter (where c.type = 'purchase')::int as buys,
      count(*) filter (where c.type in ('sale', 'sale_partial'))::int as sells,
      count(distinct c.member) filter (where c.type = 'purchase')::int as buyers,
      count(distinct c.member) filter (where c.type in ('sale', 'sale_partial'))::int as sellers,
      coalesce(sum((coalesce(c.amount_min, 0) + coalesce(c.amount_max, c.amount_min, 0)) / 2) filter (where c.type = 'purchase'), 0) as buy_est,
      coalesce(sum((coalesce(c.amount_min, 0) + coalesce(c.amount_max, c.amount_min, 0)) / 2) filter (where c.type in ('sale', 'sale_partial')), 0) as sell_est,
      (count(distinct c.party) filter (where c.type = 'purchase' and c.party in ('Democrat', 'Republican')) = 2) as bipartisan,
      max(c.trade_date) as last
    from congress_trades c, d
    where c.ticker is not null and coalesce(c.trade_date, c.disclosed) >= current_date - d.days
      and (p_tickers is null or upper(c.ticker) = any (select upper(x) from unnest(p_tickers) x))
    group by 1
  ),
  j as (
    select coalesce(ins.ticker, con.ticker) as ticker, coalesce(ins.company, con.company) as company,
      coalesce(ins.buys, 0) as ib, coalesce(ins.buyers, 0) as ibr, coalesce(ins.buy_value, 0) as ibv, coalesce(ins.csuite, 0) as ics,
      coalesce(ins.cluster, false) as icl, coalesce(ins.sells, 0) as isl, coalesce(ins.sellers, 0) as islr, coalesce(ins.sell_value, 0) as isv,
      coalesce(ins.planned, 0) as ipl, coalesce(con.buys, 0) as cb, coalesce(con.sells, 0) as cs, coalesce(con.buyers, 0) as cbr,
      coalesce(con.sellers, 0) as csr, coalesce(con.buy_est, 0) as cbe, coalesce(con.sell_est, 0) as cse, coalesce(con.bipartisan, false) as cbp,
      greatest(ins.last, con.last) as last
    from ins full join con on con.ticker = ins.ticker
  )
  select ticker, company, ib, ibr, ibv, ics, icl, isl, islr, isv, ipl, cb, cs, cbr, csr, cbe, cse, cbp, last
  from j
  order by (ibr * 3 + cbr * 2 + islr + csr + case when icl then 5 else 0 end) desc, last desc nulls last
  limit case when p_tickers is null then 60 else 500 end;
$$;
grant execute on function public.ci_signals(text[], integer) to anon, authenticated;

-- Members of Congress ranked by trading over the last p_days.
create or replace function public.ci_congress_traders(p_days integer default 365)
returns table (member text, bioguide text, chamber text, party text, state text, trades integer, buys integer, sells integer,
  tickers integer, est_volume numeric, avg_lag_days numeric, late_filings integer, last_trade date)
language sql stable security definer set search_path = public as $$
  select max(c.member), c.bioguide, max(c.chamber), max(c.party), max(c.state), count(*)::int,
    count(*) filter (where c.type = 'purchase')::int, count(*) filter (where c.type in ('sale', 'sale_partial'))::int,
    count(distinct c.ticker)::int,
    sum((coalesce(c.amount_min, 0) + coalesce(c.amount_max, c.amount_min, 0)) / 2),
    round(avg(c.disclosed - c.trade_date) filter (where c.trade_date is not null), 1),
    count(*) filter (where c.disclosed - c.trade_date > 45)::int,  -- the STOCK Act gives 45 days
    max(c.trade_date)
  from congress_trades c
  where coalesce(c.trade_date, c.disclosed) >= current_date - greatest(7, least(coalesce(p_days, 365), 1095))
  group by c.bioguide, case when c.bioguide is null then c.member end
  order by count(*) desc
  limit 100;
$$;
grant execute on function public.ci_congress_traders(integer) to anon, authenticated;

-- When each source last updated (errors only for admins).
create or replace function public.ci_data_status()
returns table (source text, last_ok timestamptz, last_run timestamptz, rows_added integer, last_error text)
language sql stable security definer set search_path = public as $$
  select s.source, s.last_ok, s.last_run, s.rows_added,
    case when coalesce((select p.is_admin from profiles p where p.id = auth.uid()), false) then s.last_error end
  from ci_ingest_state s order by s.source;
$$;
grant execute on function public.ci_data_status() to anon, authenticated;

-- ---------- Alerts ----------
-- Called by the ingest job after it stores new trades: one alert per Pro watcher whose watchlist matches.
-- Returns the new alerts so the job can send them to phones.
create or replace function public.ci_fanout(p_source text, p_trade_ids text[])
returns table (alert_id bigint, user_id uuid, title text, body text, ticker text)
language plpgsql security definer set search_path = public as $$
begin
  if p_source = 'insider' then
    return query
    insert into ci_alerts (user_id, source, trade_id, ticker, title, body)
    select distinct on (w.user_id, t.id) w.user_id, 'insider', t.id, t.ticker,
      format('%s: insider %s', t.ticker, case t.code when 'P' then 'buy' else 'sale' end),
      format('%s (%s) %s %s shares%s on %s.', t.insider, coalesce(nullif(t.title, ''), 'insider'),
        case t.code when 'P' then 'bought' else 'sold' end, to_char(t.shares, 'FM999,999,999,990'),
        case when t.value > 0 then format(' (about $%s)', to_char(round(t.value), 'FM999,999,999,990')) else '' end,
        to_char(t.trade_date, 'Mon DD'))
    from insider_trades t
    join ci_watch w on w.kind = 'ticker' and upper(w.key) = upper(t.ticker)
    where t.id = any (p_trade_ids) and t.code in ('P', 'S')
      and w.sources in ('insider', 'both')
      and (w.sides = 'both' or (w.sides = 'buy') = (t.code = 'P'))
      and coalesce(t.value, 0) >= w.min_value
      and ci_is_pro(w.user_id)
    on conflict on constraint ci_alerts_user_id_source_trade_id_key do nothing
    returning ci_alerts.id, ci_alerts.user_id, ci_alerts.title, ci_alerts.body, ci_alerts.ticker;
  elsif p_source = 'congress' then
    return query
    insert into ci_alerts (user_id, source, trade_id, ticker, title, body)
    select distinct on (w.user_id, c.id) w.user_id, 'congress', c.id, c.ticker,
      format('%s: %s %s', coalesce(c.ticker, 'Trade'), c.member, case when c.type = 'purchase' then 'bought' when c.type = 'exchange' then 'exchanged' else 'sold' end),
      format('%s%s %s %s (%s), traded %s, disclosed %s.',
        case c.chamber when 'senate' then 'Sen. ' else 'Rep. ' end, c.member,
        case when c.type = 'purchase' then 'bought' when c.type = 'exchange' then 'exchanged' else 'sold' end,
        coalesce(c.ticker, c.asset), coalesce(c.amount_text, 'amount not given'),
        coalesce(to_char(c.trade_date, 'Mon DD'), 'date not given'), to_char(c.disclosed, 'Mon DD'))
    from congress_trades c
    join ci_watch w on (w.kind = 'ticker' and upper(w.key) = upper(c.ticker)) or (w.kind = 'member' and w.key = c.bioguide)
    where c.id = any (p_trade_ids)
      and w.sources in ('congress', 'both')
      and (w.sides = 'both' or (w.sides = 'buy') = (c.type = 'purchase'))
      and coalesce(c.amount_max, c.amount_min, 0) >= w.min_value
      and ci_is_pro(w.user_id)
    on conflict on constraint ci_alerts_user_id_source_trade_id_key do nothing
    returning ci_alerts.id, ci_alerts.user_id, ci_alerts.title, ci_alerts.body, ci_alerts.ticker;
  else
    raise exception 'Unknown source %', p_source using errcode = '22023';
  end if;
end $$;
revoke all on function public.ci_fanout(text, text[]) from public, anon, authenticated;
grant execute on function public.ci_fanout(text, text[]) to service_role;

-- ---------- Public settings the site reads (e.g. the web push public key, written by the ingest job) ----------
create table if not exists public.public_config (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now()
);
alter table public.public_config enable row level security;
drop policy if exists "public config is public" on public.public_config;
create policy "public config is public" on public.public_config for select using (true);
grant select on public.public_config to anon, authenticated;
grant all on public.public_config to service_role;
