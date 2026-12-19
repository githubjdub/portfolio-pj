-- Who backs your stocks: hedge funds, members of Congress and company insiders, per ticker.
--   arena_13f.fund: which tracked fund a cached 13F filing belongs to (a fund can file under more than one CIK).
--   portfolio_backers(tickers): per ticker, the tracked funds that hold it among their largest positions
--     (with the change since their previous quarter), Congress trades in the last 180 days and
--     insider buys and sells in the last 90 days.
--   fund_book(key): one fund's largest positions in its latest 13F, with changes since the quarter before.
--   stock_events(tickers, before, lim): recent insider and Congress trades in these stocks, newest first.
-- Everything here comes from public filings, so anyone can read it. Safe to run more than once.

alter table public.arena_13f add column if not exists fund text;
create index if not exists arena_13f_fund_idx on public.arena_13f (fund, period desc);
-- Funds with one filer id: the CIK is the fund's key. The nightly job tags the rest.
update public.arena_13f a set fund = a.cik
where a.fund is null and exists (select 1 from public.arena_perf p where p.kind = 'fund' and p.key = a.cik);

-- Each fund's two latest quarters, with positions matched to tickers, as a share of the whole filing.
create or replace function public.fund_positions()
returns table (fund text, rn int, period date, filed date, ticker text, name text, w numeric)
language sql stable security definer set search_path = public as $$
  with f as (
    select a.fund, a.period, a.filed, a.total, a.holdings,
           row_number() over (partition by a.fund order by a.period desc, a.filed desc)::int rn
    from arena_13f a where a.fund is not null and a.total > 0
  )
  select f.fund, f.rn, f.period, f.filed, upper(m.ticker), max(h ->> 'name'), sum((h ->> 'value')::numeric) / f.total * 100
  from f
  cross join jsonb_array_elements(f.holdings) h
  left join ci_cusip_map m on m.cusip = h ->> 'cusip'
  where f.rn <= 2 and h ->> 'cusip' <> 'REST'
  group by f.fund, f.rn, f.period, f.filed, f.total, upper(m.ticker), case when m.ticker is null then h ->> 'cusip' end;
$$;
revoke all on function public.fund_positions() from public, anon, authenticated;

create or replace function public.portfolio_backers(p_tickers text[])
returns jsonb
language sql stable security definer set search_path = public as $$
  with t as (
    select distinct upper(trim(x)) tk from unnest(p_tickers[1:150]) x where nullif(trim(x), '') is not null
  ),
  names as (
    select distinct on (p.key) p.key, p.name, p.meta ->> 'manager' manager, p.meta ->> 'style' style
    from arena_perf p where p.kind = 'fund' order by p.key, p.updated_at desc
  ),
  pos as (select * from fund_positions() fp where fp.ticker in (select tk from t)),
  has_prev as (select distinct fp.fund from fund_positions() fp where fp.rn = 2),
  funds as (
    select cur.ticker tk, jsonb_agg(jsonb_build_object(
             'key', cur.fund, 'name', n.name, 'manager', n.manager, 'style', n.style,
             'w', round(cur.w, 2), 'quarter', cur.period,
             'new', prev.w is null and cur.fund in (select fund from has_prev),
             'chg', case when prev.w is null then null else round(cur.w - prev.w, 2) end)
           order by cur.w desc) list
    from pos cur
    join names n on n.key = cur.fund
    left join pos prev on prev.fund = cur.fund and prev.ticker = cur.ticker and prev.rn = 2
    where cur.rn = 1
    group by cur.ticker
  ),
  con as (
    select upper(c.ticker) tk,
           count(*) filter (where c.type = 'purchase')::int buys,
           count(*) filter (where c.type in ('sale', 'sale_partial'))::int sells,
           jsonb_agg(distinct jsonb_build_object('bioguide', c.bioguide, 'name', c.member, 'party', c.party, 'chamber', c.chamber)) members,
           max(coalesce(c.trade_date, c.disclosed)) last
    from congress_trades c
    where upper(c.ticker) in (select tk from t) and coalesce(c.trade_date, c.disclosed) >= current_date - 180
    group by upper(c.ticker)
  ),
  ins as (
    select upper(i.ticker) tk,
           count(distinct i.insider) filter (where i.code = 'P')::int buyers,
           count(distinct i.insider) filter (where i.code = 'S')::int sellers,
           max(i.trade_date) last
    from insider_trades i
    where upper(i.ticker) in (select tk from t) and i.code in ('P', 'S') and i.trade_date >= current_date - 90
    group by upper(i.ticker)
  )
  select coalesce(jsonb_object_agg(t.tk, jsonb_build_object(
           'funds', coalesce(f.list, '[]'::jsonb),
           'congress', case when c.tk is null then null else jsonb_build_object('buys', c.buys, 'sells', c.sells, 'members', coalesce(c.members, '[]'::jsonb), 'last', c.last) end,
           'insiders', case when i.tk is null then null else jsonb_build_object('buyers', i.buyers, 'sellers', i.sellers, 'last', i.last) end)), '{}'::jsonb)
  from t
  left join funds f on f.tk = t.tk
  left join con c on c.tk = t.tk
  left join ins i on i.tk = t.tk;
$$;
revoke all on function public.portfolio_backers(text[]) from public;
grant execute on function public.portfolio_backers(text[]) to anon, authenticated;

create or replace function public.fund_book(p_key text, p_lim int default 40)
returns jsonb
language sql stable security definer set search_path = public as $$
  with pos as (select * from fund_positions() fp where fp.fund = p_key),
  n as (
    select p.name, p.meta from arena_perf p where p.kind = 'fund' and p.key = p_key order by p.updated_at desc limit 1
  ),
  cur as (
    select c.ticker, c.name, c.w, c.period, c.filed, p.w prev_w
    from pos c left join pos p on p.rn = 2 and p.ticker is not distinct from c.ticker and (c.ticker is not null or p.name = c.name)
    where c.rn = 1
  ),
  sold as (
    select p.ticker, p.name, p.w from pos p
    where p.rn = 2 and p.ticker is not null and not exists (select 1 from pos c where c.rn = 1 and c.ticker = p.ticker)
  )
  select jsonb_build_object(
    'key', p_key, 'name', (select name from n), 'manager', (select meta ->> 'manager' from n), 'style', (select meta ->> 'style' from n),
    'positions', (select (meta ->> 'positions')::int from n),
    'quarter', (select max(period) from cur), 'filed', (select max(filed) from cur),
    'has_prev', exists (select 1 from pos where rn = 2),
    'holdings', coalesce((select jsonb_agg(jsonb_build_object('ticker', ticker, 'name', name, 'w', round(w, 2),
                  'chg', case when prev_w is null then null else round(w - prev_w, 2) end) order by w desc)
                  from (select * from cur order by w desc limit greatest(1, least(p_lim, 60))) x), '[]'::jsonb),
    'sold', coalesce((select jsonb_agg(jsonb_build_object('ticker', ticker, 'name', name, 'w', round(w, 2)) order by w desc) from sold), '[]'::jsonb))
  where exists (select 1 from pos);
$$;
revoke all on function public.fund_book(text, int) from public;
grant execute on function public.fund_book(text, int) to anon, authenticated;

create or replace function public.stock_events(p_tickers text[], p_before timestamptz default null, p_lim int default 20)
returns jsonb
language sql stable security definer set search_path = public as $$
  with t as (select distinct upper(trim(x)) tk from unnest(p_tickers[1:150]) x where nullif(trim(x), '') is not null),
  ev as (
    select 'insider' src, i.id, upper(i.ticker) ticker, i.filed_at at_, i.insider who, i.title role,
           case i.code when 'P' then 'buy' else 'sell' end side, i.value, null::text amount, i.trade_date, null::text bioguide, null::text party
    from insider_trades i
    where upper(i.ticker) in (select tk from t) and i.code in ('P', 'S') and i.filed_at >= now() - interval '60 days'
    union all
    select 'congress', c.id, upper(c.ticker), c.disclosed::timestamptz + interval '12 hours', c.member,
           case c.chamber when 'senate' then 'Senator' else 'Representative' end,
           case when c.type = 'purchase' then 'buy' when c.type = 'exchange' then 'exchange' else 'sell' end, null, c.amount_text, c.trade_date, c.bioguide, c.party
    from congress_trades c
    where upper(c.ticker) in (select tk from t) and c.disclosed >= current_date - 60
  )
  select coalesce(jsonb_agg(to_jsonb(e) order by e.at_ desc, e.id), '[]'::jsonb)
  from (select * from ev where p_before is null or at_ < p_before order by at_ desc, id limit greatest(1, least(p_lim, 50))) e;
$$;
revoke all on function public.stock_events(text[], timestamptz, int) from public;
grant execute on function public.stock_events(text[], timestamptz, int) to anon, authenticated;
