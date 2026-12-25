-- What the winners own that you don't: the stocks of the ten best hedge funds, set against your own.
--   * Winners: the ten funds with the best estimate for the period (arena_perf), whatever their size or fame. An estimate counts when it's
--     built on at least half of what the fund reports.
--   * Their stocks come from each fund's latest quarterly report. arena_13f keeps a report's 60 largest positions, without options.
--   * Names are for Pro. Everyone else gets true counts, and the names of their own stocks only.
--   * Your stocks are compared and never saved.
-- Safe to run more than once.
create or replace function public.winners_own(p_tickers text[] default null, p_period text default '1Y')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  pro boolean := coalesce(ci_is_pro(auth.uid()), false);
  per text := case when p_period = '3Y' then '3Y' else '1Y' end;
  res jsonb;
begin
  with top as (
    select p.key, p.name, p.est, p.as_of from arena_perf p
    where p.kind = 'fund' and p.period = per and p.est is not null and coalesce((p.meta ->> 'coverage')::numeric, 0) >= 50
      and exists (select 1 from arena_13f a where a.fund = p.key and a.total > 0)
    order by p.est desc, p.key limit 10
  ), rep as (                                   -- each winner's latest report, and the one before it
    select a.fund, a.period, a.filed, a.total, a.positions, a.holdings, row_number() over (partition by a.fund order by a.period desc, a.filed desc) as rn
    from arena_13f a join top on top.key = a.fund where a.total > 0
  ), line as (                                  -- the first six characters of a CUSIP are the company, so its share classes count once
    select r.fund, r.rn, h ->> 'name' as name, (h ->> 'value')::numeric / r.total * 100 as w, upper(m.ticker) as ticker,
           min(left(h ->> 'cusip', 6)) over (partition by coalesce(upper(m.ticker), h ->> 'cusip')) as co
    from rep r cross join lateral jsonb_array_elements(r.holdings) h left join ci_cusip_map m on m.cusip = h ->> 'cusip'
    where r.rn <= 2 and h ->> 'cusip' <> 'REST'
      and concat_ws(' ', h ->> 'name', m.name) !~* '\metfs?\M|ishares|spdr|vanguard|proshares|direxion|wisdomtree|kraneshares|global x|grayscale|vaneck|schwab strat|exchange[- ]trad|invesco (qqq|exch|activ|db)'
  ), own as (
    select l.fund, l.rn, l.co, sum(l.w) as w, (array_agg(l.ticker order by l.w desc) filter (where l.ticker is not null))[1] as ticker, (array_agg(l.name order by l.w desc))[1] as name
    from line l group by l.fund, l.rn, l.co
  ), t as (
    select distinct on (tk) trim(x) as raw, replace(upper(trim(x)), '-', '.') as tk from unnest(p_tickers[1:150]) x where nullif(trim(x), '') is not null
  ), mine as (
    select distinct on (co) co, raw from (
      select left(m.cusip, 6) as co, t.raw from t join ci_cusip_map m on upper(m.ticker) = t.tk
      union all select l.co, t.raw from t join line l on l.ticker = t.tk) c order by co, raw
  ), held as (                                  -- one row per company in the latest reports
    select o.co, count(*)::int as n, avg(o.w) as w, (array_agg(o.ticker order by o.w desc) filter (where o.ticker is not null))[1] as ticker, (array_agg(o.name order by o.w desc))[1] as name,
           count(*) filter (where not exists (select 1 from own b where b.rn = 2 and b.fund = o.fund and b.co = o.co) and exists (select 1 from rep r where r.fund = o.fund and r.rn = 2))::int as fresh,
           jsonb_agg(jsonb_build_object('k', o.fund, 'name', top.name) order by o.w desc) as who
    from own o join top on top.key = o.fund where o.rn = 1 group by o.co
  ), ranked as (
    select h.*, m.raw, row_number() over (order by h.n desc, h.w desc, h.ticker) as rk from held h left join mine m on m.co = h.co where h.ticker is not null
  ), gone as (                                  -- at least 1% of a winner's money the quarter before, and not in its latest report
    select b.co, count(*)::int as n, avg(b.w) as w, (array_agg(b.ticker order by b.w desc) filter (where b.ticker is not null))[1] as ticker, (array_agg(b.name order by b.w desc))[1] as name,
           jsonb_agg(jsonb_build_object('k', b.fund, 'name', top.name) order by b.w desc) as who
    from own b join top on top.key = b.fund join rep r on r.fund = b.fund and r.rn = 1
    where b.rn = 2 and b.w >= 1 and not exists (select 1 from own o where o.rn = 1 and o.fund = b.fund and o.co = b.co) group by b.co
  ), lost as (
    select g.*, m.raw, row_number() over (order by m.co is null, g.n desc, g.w desc, g.ticker) as rk from gone g left join mine m on m.co = g.co where g.ticker is not null
  )
  select jsonb_build_object('pro', pro, 'period', per, 'winners', count(*), 'low', min(est), 'high', max(est), 'as_of', max(as_of),
           'quarter', (select max(r.period) from rep r where r.rn = 1),
           -- Their ten most-held stocks, in order. A name only when it's yours, or for Pro.
           'most', (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('n', n, 'mine', case when raw is not null then true end, 't', coalesce(raw, case when pro then ticker end), 'name', case when pro or raw is not null then name end)) order by rk) from ranked where rk <= 10),
           'yours', coalesce((select jsonb_agg(jsonb_build_object('t', raw, 'n', n) order by rk) from ranked where raw is not null), '[]'::jsonb),
           'more', (select count(*) from ranked where raw is null and n >= 2),
           'lost', (select count(*) from lost where raw is not null))
         || case when pro then jsonb_build_object(
           'list', coalesce((select jsonb_agg(jsonb_build_object('t', ticker, 'name', name, 'n', n, 'w', round(w, 1), 'fresh', fresh, 'who', who) order by rk) from (select * from ranked where raw is null order by rk limit 40) x), '[]'::jsonb),
           'gone', coalesce((select jsonb_agg(jsonb_build_object('t', coalesce(raw, ticker), 'name', name, 'n', n, 'mine', raw is not null, 'who', who) order by rk) from lost where rk <= 12), '[]'::jsonb),
           'funds', (select jsonb_agg(jsonb_build_object('k', key, 'name', name) order by est desc, key) from top)) else '{}'::jsonb end
    into res from top;
  return case when (res ->> 'winners')::int > 0 and res -> 'most' <> 'null'::jsonb then res end;
end $$;
revoke all on function public.winners_own(text[], text) from public;
grant execute on function public.winners_own(text[], text) to anon, authenticated, service_role;
