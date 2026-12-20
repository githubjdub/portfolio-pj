-- Sandbox guard: while Folio's Plaid keys are sandbox keys, brokerage links hold Plaid's made-up test accounts.
-- Only admins can link then (the plaid function enforces it), and a sandbox link never counts toward Verified,
-- so nobody can copy the fake holdings into Folio and earn a real-looking check mark.
-- Run after 20270121000000_two_step.sql. Safe to run more than once.

alter table public.plaid_items add column if not exists env text not null default 'sandbox';
do $$ begin
  alter table public.plaid_items add constraint plaid_items_env check (env in ('sandbox', 'production'));
exception when duplicate_object then null; end $$;

create or replace function public.verify_portfolio(p_user uuid, p_portfolio uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  pf saved_portfolios%rowtype;
  hist_from date;
  synced timestamptz;
  sandbox boolean;
  rows jsonb;
  s jsonb;
begin
  select * into pf from saved_portfolios where id = p_portfolio and user_id = p_user;
  if not found or not exists (select 1 from plaid_items where user_id = p_user) then return null; end if;
  select min(history_from), min(last_synced_at) into hist_from, synced from plaid_items where user_id = p_user and status <> 'error';
  sandbox := exists (select 1 from plaid_items where user_id = p_user and env <> 'production');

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
    -- Plaid sandbox links hold made-up accounts: shown for testing, never enough for Verified.
    'sandbox', sandbox,
    -- Verified: at least one holding, every one checks out (or is a hidden broker-only holding), synced in the last week,
    -- and every linked brokerage is a real (production) one.
    'verified', not sandbox and (s ->> 'total')::int > 0 and (s ->> 'issues')::int = 0 and synced > now() - interval '7 days');
end $$;
revoke all on function public.verify_portfolio(uuid, uuid) from public, anon, authenticated;
