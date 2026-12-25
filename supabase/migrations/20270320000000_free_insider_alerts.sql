-- Alerts about the stocks a member owns or watches are free for everyone: trades by company insiders (SEC Form 4) now too, next to
-- those by members of Congress, which already were. Hearing when hedge funds or people you follow trade stays part of Pro.
-- One piece of news per report, stock and side, however many rows the report has. Left out, so it stays quiet: sales planned ahead
-- (Rule 10b5-1), sales under $100,000, purchases under $1,000 and trades reported more than 60 days late.
--   insider_moves(), insider_news() and congress_news() are the one place that decides what is worth telling, and in which words.
--   The alerts, the list on the Activity page and the marks next to a member's holdings all read them.
-- Run after 20270319000000_log_in_for_gifts.sql. Safe to run more than once.

-- ---------- Words ----------
-- $950, $15K, $3.7M, $1.2B
create or replace function public.ci_money(n numeric) returns text language sql immutable as $$
  select '$' || case when n >= 999950000 then trim_scale(round(n / 1e9, 1)) || 'B' when n >= 999500 then trim_scale(round(n / 1e6, 1)) || 'M'
                     when n >= 1000 then round(n / 1e3) || 'K' else round(n)::text end;
$$;

-- Dec 19, or Dec 19, 2025 for another year
create or replace function public.ci_day(d date) returns text language sql stable as $$
  select to_char(d, case when extract(year from d) = extract(year from now()) then 'Mon FMDD' else 'Mon FMDD, YYYY' end);
$$;

-- "NVDA, AAPL, MSFT and 12 more"
create or replace function public.ci_list(a text[], n int default 4) returns text language sql immutable as $$
  select case when cardinality(a) <= 1 then a[1] when cardinality(a) <= n then array_to_string(a[1:cardinality(a) - 1], ', ') || ' and ' || a[cardinality(a)]
              else array_to_string(a[1:n], ', ') || ' and ' || (cardinality(a) - n) || ' more' end;
$$;

-- Names come as filed, often "KRESS COLETTE M". They read "Colette M. Kress" where it's clear which part is the family name: one first and one
-- last name, a second word that is a common first name, or a name like "de la Vega". Otherwise the filed order stays. Several filers: the first.
create or replace function public.ci_name(p_name text, p_person boolean default true) returns text language plpgsql immutable as $$
declare
  -- The 400 most common first names on these reports
  firsts constant text := ' AARON ADAM ADRIAN AJAY ALAN ALBERT ALBERTO ALEX ALEXANDER ALEXANDRA ALEXANDRE ALFRED ALI ALISON ALLAN ALLISON AMANDA AMIR AMIT AMY ANDRE ANDREA ANDREW ANDY ANGELA ANIL ANN ANNA ANNE ANNETTE ANTHONY ANTONIO ARTHUR ASHLEY AVI BARBARA BARRY BEN BENJAMIN BERNARD BETH BILL BLAKE BOBBY BRAD BRADFORD BRADLEY BRANDON BRENDAN BRENT BRETT BRIAN BRUCE BRYAN CAMERON CARL CARLOS CARMEN CAROL CAROLINE CAROLYN CARRIE CARY CATHERINE CHAD CHARLES CHERYL CHRIS CHRISTIAN CHRISTINA CHRISTINE CHRISTOPHER CINDY CLAIRE CLAUDIA COLIN COLLEEN COREY CORY COURTNEY CRAIG CURTIS CYNTHIA DALE DAN DANA DANIEL DANIELLE DANNY DARREN DAVE DAVID DAWN DEAN DEBORAH DEBRA DENIS DENISE DENNIS DEREK DERRICK DIANA DIANE DOMINIC DON DONALD DONNA DOUG DOUGLAS DYLAN EARL EDUARDO EDWARD EDWIN EILEEN ELAINE ELENA ELISABETH ELIZABETH ELLEN EMILY ERIC ERICA ERIK ERIN ERNEST EUGENE EVAN EYAL FERNANDO FRANCES FRANCIS FRANCISCO FRANK FRED FREDERICK GABRIEL GAIL GARY GAVIN GEOFFREY GEORGE GERALD GERARD GIL GILBERT GINA GLEN GLENN GORDON GRANT GREG GREGG GREGORY GUY HAROLD HARRY HEATHER HEIDI HELEN HENRY HOLLY HOWARD HUGH IAN JACK JACOB JACQUELINE JAMES JAMIE JAN JANE JANET JANICE JARED JASON JAVIER JAY JEAN JEANNE JEFF JEFFREY JENNIFER JEREMY JEROME JERRY JESSE JESSICA JILL JIM JOAN JOANNA JOANNE JODY JOE JOEL JOHANNA JOHN JON JONATHAN JORDAN JOSE JOSEPH JOSH JOSHUA JUAN JUDITH JUDY JULIA JULIE JUSTIN KAREN KARIN KARL KATHERINE KATHLEEN KATHRYN KATHY KEITH KELLY KEN KENNETH KENT KERRY KEVIN KIMBERLY KIRK KRISTEN KRISTIN KRISTINA KRISTINE KURT KYLE LANCE LARRY LAURA LAUREN LAURENCE LAURIE LAWRENCE LEAH LEON LEONARD LESLIE LINDA LINDSAY LISA LLOYD LORI LOUIS LOUISE LUIS LUKE LYNN LYNNE MANUEL MARC MARCO MARCUS MARGARET MARIA MARIE MARIO MARK MARSHALL MARTHA MARTIN MARY MATT MATTHEW MAUREEN MEGAN MELANIE MELISSA MEREDITH MICHAEL MICHEL MICHELE MICHELLE MIKE MOHIT MONICA NANCY NATHAN NATHANIEL NEAL NEIL NICHOLAS NICK NICOLAS NICOLE NIR NORMAN OLIVER OLIVIER PABLO PAMELA PATRICIA PATRICK PAUL PAULA PERRY PETER PHILIP PHILLIP PIERRE RACHEL RAFAEL RAJEEV RAJESH RALPH RANDALL RANDY RAVI RAY RAYMOND REBECCA RENEE RHONDA RICHARD RICK ROBERT ROBERTO ROBIN RODNEY ROGER RON RONALD ROXANNE ROY RUSSELL RUTH RYAN SAM SAMANTHA SAMUEL SANDEEP SANDRA SANJAY SARA SARAH SCOT SCOTT SEAN SETH SHANE SHANNON SHARON SHAWN SHEILA SHELLEY SIMON SPENCER STACEY STACY STANLEY STEFAN STEPHANIE STEPHEN STEVE STEVEN STUART SUSAN SUZANNE TAMARA TARA TED TERESA TERRENCE TERRY THEODORE THERESA THOMAS TIFFANY TIM TIMOTHY TOBY TODD TOM TONY TRACY TRAVIS TRENT TREVOR TROY TYLER VALERIE VICTOR VICTORIA VINCENT VIRGINIA VIVEK WALTER WARREN WAYNE WENDY WILLIAM YAEL YVONNE ZACHARY ';
  before constant text[] := '{de,del,della,di,da,dal,dos,du,des,la,le,el,al,van,von,der,den,ter,ten,st,san}';
  n text := regexp_replace(trim(split_part(coalesce(p_name, ''), ' & ', 1)), '\s+', ' ', 'g');
  w text[]; whole text[]; tail text := ''; k int := 1;
begin
  if n = '' then return 'An insider'; end if;
  if n = upper(n) then
    n := (select string_agg(case when x ~ '[0-9]' or x ~ '^(II|III|IV|LLC|LLP|LP|GP|PLC|NV|SA|AG|SE|USA|US|MD)[.,]*$' then x
                                 when x ~ '^MC[A-Z]{2}' then 'Mc' || initcap(substr(x, 3)) else initcap(x) end, ' ' order by i)
          from unnest(string_to_array(n, ' ')) with ordinality u(x, i));
  end if;
  if not p_person or n ~ ',' or n ~* '\m(inc|llc|llp|lp|l\.p|ltd|corp|co|company|trust|funds?|partners?|partnership|capital|holdings?|group|management|investments?|investors?|ventures?|advisors?|foundation|bank|plc|associates|family|estate|limited|gmbh|equity)\M' then
    return left(n, 60);
  end if;
  w := string_to_array(n, ' ');
  if w[cardinality(w)] ~* '^(jr|sr|ii|iii|iv)\.?$' then tail := ' ' || w[cardinality(w)]; w := w[1:cardinality(w) - 1]; end if;
  whole := array(select x from unnest(w) with ordinality u(x, i) where x !~ '^([A-Za-z]\.)*[A-Za-z]\.?$' order by i);   -- without the initials
  if cardinality(whole) > 2 then
    if lower(w[1]) = any (before) then
      while lower(w[k]) = any (before) loop k := k + 1; end loop;
    elsif strpos(firsts, ' ' || upper(whole[2]) || ' ') = 0 then return left(n, 60); end if;
  end if;
  if cardinality(w) <= k or cardinality(whole) < 2 or w[1] <> whole[1] then return left(n, 60); end if;
  return left((select string_agg(case when x ~ '^[A-Za-z]$' then x || '.' else x end, ' ' order by i) from unnest(w[k + 1:]) with ordinality u(x, i)) || ' ' || array_to_string(w[1:k], ' ') || tail, 60);
end $$;

-- An officer's title in normal writing. Empty when the report only points elsewhere ("See Remarks").
create or replace function public.ci_role(p_title text) returns text language sql immutable as $$
  select case when t = '' or t ~* '^(\*|see |officer$|other$|none$|n/?a$)' then null
              when t = upper(t) and t ~ '[A-Z]{5}' then
                (select string_agg(case when x in ('OF', 'AND', 'THE', 'FOR', 'TO', 'IN', 'AT') then lower(x) when length(regexp_replace(x, '[^A-Z]', '', 'g')) <= 3 then x else initcap(x) end, ' ' order by i)
                 from unnest(string_to_array(t, ' ')) with ordinality u(x, i))
              else t end
  from (select left(regexp_replace(trim(coalesce(p_title, '')), '\s+', ' ', 'g'), 80)) s(t);
$$;

-- Stored with each trade, so every page shows the same readable name. The columns "insider" and "title" stay as filed.
alter table public.insider_trades add column if not exists insider_name text generated always as (public.ci_name(insider, is_officer or is_director)) stored;
alter table public.insider_trades add column if not exists insider_role text generated always as (public.ci_role(title)) stored;

-- ---------- What is worth telling ----------
create index if not exists insider_trades_accession_idx on public.insider_trades (accession);
create index if not exists congress_trades_doc_idx on public.congress_trades (doc_id);

-- The id is the trade itself, so the same trade reported twice (a director and their fund, or a corrected report) counts once.
create or replace function public.insider_moves(p_tickers text[], p_since timestamptz)
returns table (id text, ref text, ticker text, code text, who text, name text, role text, shares numeric, value numeric, first_day date, last_day date, at_ timestamptz)
language sql stable as $$
  select distinct on (m.ticker, m.code, m.last_day, round(m.shares)) format('%s-%s-%s-%s', m.ticker, m.code, m.last_day, round(m.shares)), m.*
  from (select t.accession as ref, t.ticker, t.code, coalesce(max(t.insider_cik), max(t.insider)) as who, max(t.insider_name) as name, max(t.insider_role) as role, sum(t.shares) as shares, sum(t.value) as value,
               min(t.trade_date) as first_day, max(t.trade_date) as last_day, min(t.filed_at) as at_
        from public.insider_trades t
        where t.ticker = any (p_tickers) and t.code in ('P', 'S') and not t.planned and t.shares > 0 and t.filed_at >= p_since and t.trade_date >= t.filed_at::date - 60
        group by t.accession, t.ticker, t.code
        having sum(t.value) >= case t.code when 'P' then 1000 else 100000 end) m
  order by m.ticker, m.code, m.last_day, round(m.shares), m.at_, m.ref;
$$;

-- "NVDA: Colette Kress sold $3.7M" / "The Chief Financial Officer sold 20,000 shares on Dec 19, at about $185 each."
create or replace function public.insider_news(p_tickers text[], p_since timestamptz default now() - interval '60 days')
returns table (id text, ref text, ticker text, side text, who text, role text, value numeric, trade_date date, at_ timestamptz, title text, body text)
language sql stable as $$
  select m.id, m.ref, m.ticker, m.side, m.who, m.role, m.value, m.last_day, m.at_,
    format('%s: %s %s %s', m.ticker, m.who, m.did, public.ci_money(m.value)),
    format('%s %s %s %s, at about $%s%s.', case when m.role is null then 'An insider' when m.role = 'Director' then 'A director' when m.role = '10% owner' then 'An owner of more than 10%'
             when m.role ~* '\m[es]?vp\M|vice president' and m.role !~* 'chief|president (and|&)|\mc[a-z]o\M' then case when m.role ~* '^([aeio]|svp)' then 'An ' else 'A ' end || m.role   -- a company has several
             else 'The ' || m.role end,
      m.did, m.count, case when m.first_day = m.last_day then 'on ' || public.ci_day(m.last_day) else format('between %s and %s', public.ci_day(m.first_day), public.ci_day(m.last_day)) end,
      to_char(m.value / m.shares, case when m.value / m.shares < 100 then 'FM990.00' else 'FM999,999,990' end), case when round(m.shares) = 1 then '' else ' each' end)
  from (select x.id, x.ref, x.ticker, x.value, x.shares, x.first_day, x.last_day, x.at_, case x.code when 'P' then 'buy' else 'sell' end as side, case x.code when 'P' then 'bought' else 'sold' end as did, x.name as who, x.role,
               to_char(x.shares, 'FM999,999,999,990') || case when round(x.shares) = 1 then ' share' else ' shares' end as count
        from public.insider_moves(p_tickers, p_since) x) m;
$$;

-- "AAPL: Rep. Jane Doe bought $1K–$15K" / "Traded Nov 24, reported Dec 21. In a spouse’s account."
create or replace function public.congress_news(p_tickers text[] default null, p_docs text[] default null, p_since date default current_date - 60)
returns table (id text, ref text, ticker text, side text, who text, bioguide text, party text, chamber text, trades int, low numeric, high numeric, amount text, trade_date date, at_ timestamptz, title text, body text)
language sql stable as $$
  select format('%s-%s-%s', m.doc, coalesce(m.ticker, md5(m.asset)), m.side), m.doc, m.ticker, m.side, m.member, m.bioguide, m.party, m.chamber, m.trades, m.low, m.high, m.amount, m.last_day, m.disclosed::timestamptz + interval '12 hours',
    case when m.ticker is not null then format('%s: %s %s%s', m.ticker, m.name, m.did, coalesce(' ' || m.amount, '') || case when m.options then ' of options' else '' end)
         else format('%s %s %s%s', m.name, m.did, m.asset, coalesce(', ' || m.amount, '')) end,
    case when m.last_day is null then 'Reported ' when m.trades = 1 then format('Traded %s, reported ', public.ci_day(m.last_day)) when m.first_day = m.last_day then format('%s trades on %s, reported ', m.trades, public.ci_day(m.last_day))
         else format('%s trades between %s and %s, reported ', m.trades, public.ci_day(m.first_day), public.ci_day(m.last_day)) end || public.ci_day(m.disclosed) || '.'
      || case m.owner when 'spouse' then ' In a spouse’s account.' when 'child' then ' In a child’s account.' when 'joint' then ' In a joint account.' else '' end
  from (select x.*, case x.chamber when 'senate' then 'Sen. ' else 'Rep. ' end || x.member as name, case x.side when 'buy' then 'bought' when 'exchange' then 'exchanged' else 'sold' end as did,
               case when x.low > 0 and x.high > x.low then public.ci_money(x.low) || '–' || public.ci_money(x.high) when x.low > 0 and x.high is null then public.ci_money(x.low) || '+' when x.high > 0 then public.ci_money(x.high) end as amount
        from (select coalesce(c.doc_id, c.id) as doc, upper(c.ticker) as ticker, case when c.ticker is null then left(coalesce(c.asset, 'an asset'), 60) end as asset,
                     case c.type when 'purchase' then 'buy' when 'exchange' then 'exchange' else 'sell' end as side, max(c.member) as member, max(c.bioguide) as bioguide, max(c.party) as party, max(c.chamber) as chamber,
                     count(*)::int as trades, sum(c.amount_min) as low, case when bool_and(c.amount_max is not null) then sum(c.amount_max) end as high,
                     min(c.trade_date) as first_day, max(c.trade_date) as last_day, max(c.disclosed) as disclosed, bool_and(coalesce(c.asset_type, '') ~* '^op$|option') as options,
                     case when min(coalesce(c.owner, 'self')) = max(coalesce(c.owner, 'self')) then max(c.owner) end as owner
              from public.congress_trades c
              where c.disclosed >= p_since and (p_tickers is null or upper(c.ticker) = any (p_tickers)) and (p_docs is null or coalesce(c.doc_id, c.id) = any (p_docs))
              group by 1, 2, 3, 4) x) m;
$$;

-- Only the functions below use these
revoke all on function public.ci_money(numeric), public.ci_day(date), public.ci_list(text[], int), public.ci_name(text, boolean), public.ci_role(text), public.insider_moves(text[], timestamptz),
  public.insider_news(text[], timestamptz), public.congress_news(text[], text[], date) from public, anon, authenticated;
grant execute on function public.ci_name(text, boolean), public.ci_role(text) to service_role;   -- the filing job adds trades

-- ---------- Alerts, called by the filing job after it stores new trades ----------
-- A stock you watch: one alert per report, for everyone. A member of Congress you follow: the trade itself, or one line for the whole
-- report when it holds more than one, so a report with 100 trades is still one alert.
create or replace function public.ci_fanout(p_source text, p_trade_ids text[])
returns table (alert_id bigint, user_id uuid, title text, body text, ticker text)
language plpgsql security definer set search_path = public as $$
declare v_refs text[]; v_tickers text[];
begin
  if p_source = 'insider' then
    select array_agg(distinct t.accession), array_agg(distinct t.ticker) into v_refs, v_tickers from insider_trades t where t.id = any (p_trade_ids) and t.ticker is not null;
    return query
    insert into ci_alerts (user_id, source, trade_id, ticker, title, body)
    select w.user_id, 'insider', n.id, n.ticker, n.title, n.body
    from insider_news(v_tickers, now() - interval '10 days') n join ci_watch w on w.kind = 'ticker' and upper(w.key) = n.ticker
    where n.ref = any (v_refs) and w.sources in ('insider', 'both') and w.sides in (n.side, 'both') and n.value >= w.min_value
    on conflict on constraint ci_alerts_user_id_source_trade_id_key do nothing
    returning ci_alerts.id, ci_alerts.user_id, ci_alerts.title, ci_alerts.body, ci_alerts.ticker;
  elsif p_source = 'congress' then
    select array_agg(distinct coalesce(c.doc_id, c.id)) into v_refs from congress_trades c where c.id = any (p_trade_ids);
    return query
    insert into ci_alerts (user_id, source, trade_id, ticker, title, body)
    with told as (
      select w.user_id as uid, w.kind, n.* from congress_news(null, v_refs) n
      join ci_watch w on (w.kind = 'ticker' and upper(w.key) = n.ticker) or (w.kind = 'member' and w.key = n.bioguide)
      where w.sources in ('congress', 'both') and (w.sides = 'both' or (w.sides = 'buy') = (n.side = 'buy')) and coalesce(n.high, n.low, 0) >= w.min_value
    )
    select t.uid, 'congress', t.id, t.ticker, t.title, t.body from told t where t.kind = 'ticker'
    union all
    select r.uid, 'congress', case when r.k = 1 then r.one else format('m-%s-%s', r.bioguide, r.ref) end, r.one_ticker,
      case when r.k = 1 then r.one_title else format('%s %s reported %s trades', case r.chamber when 'senate' then 'Sen.' else 'Rep.' end, r.who, r.trades) end,
      case when r.k = 1 then r.one_body else concat_ws(' ', 'Bought ' || ci_list(r.bought) || '.', 'Sold ' || ci_list(r.sold) || '.', 'Reported ' || ci_day(r.at_::date) || '.') end
    from (select t.uid, t.ref, t.bioguide, max(t.who) as who, max(t.chamber) as chamber, max(t.at_) as at_, count(*) as k, sum(t.trades) as trades,
                 min(t.id) as one, min(t.title) as one_title, min(t.body) as one_body, case when count(*) = 1 then min(t.ticker) end as one_ticker,
                 array_agg(coalesce(t.ticker, 'other assets') order by t.high desc nulls last, t.ticker) filter (where t.side = 'buy') as bought,
                 array_agg(coalesce(t.ticker, 'other assets') order by t.high desc nulls last, t.ticker) filter (where t.side = 'sell') as sold
          from told t where t.kind = 'member' group by t.uid, t.ref, t.bioguide) r
    on conflict on constraint ci_alerts_user_id_source_trade_id_key do nothing
    returning ci_alerts.id, ci_alerts.user_id, ci_alerts.title, ci_alerts.body, ci_alerts.ticker;
  else
    raise exception 'Unknown source %', p_source using errcode = '22023';
  end if;
end $$;
revoke all on function public.ci_fanout(text, text[]) from public, anon, authenticated;
grant execute on function public.ci_fanout(text, text[]) to service_role;

-- ---------- What the site reads ----------
-- The same news for any list of stocks, newest first, for the last 60 days.
create or replace function public.stock_events(p_tickers text[], p_before timestamptz default null, p_lim int default 20)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare mine text[] := array(select distinct upper(trim(x)) from unnest(p_tickers[1:150]) x where nullif(trim(x), '') is not null);
begin
  return (select coalesce(jsonb_agg(to_jsonb(e) order by e.at_ desc, e.id), '[]'::jsonb) from (
    select * from (
      select 'insider' as src, n.id, n.ref, n.ticker, n.at_, n.side, n.title, n.body, n.who, n.role, n.value, null::text as amount, n.trade_date, null::text as bioguide, null::text as party from insider_news(mine) n
      union all
      select 'congress', n.id, n.ref, n.ticker, n.at_, n.side, n.title, n.body, n.who, case n.chamber when 'senate' then 'Senator' else 'Representative' end, null, n.amount, n.trade_date, n.bioguide, n.party from congress_news(mine) n) a
    where p_before is null or a.at_ < p_before order by a.at_ desc, a.id limit greatest(1, least(p_lim, 100))) e);
end $$;
revoke all on function public.stock_events(text[], timestamptz, int) from public;
grant execute on function public.stock_events(text[], timestamptz, int) to anon, authenticated;

-- Who is in these stocks. Insiders are now counted by the same rule as the alerts: small sales and sales planned ahead don't count.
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
    select m.ticker tk, count(distinct m.who) filter (where m.code = 'P')::int buyers, count(distinct m.who) filter (where m.code = 'S')::int sellers, max(m.last_day) last
    from insider_moves(array(select tk from t), now() - interval '90 days') m group by m.ticker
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

-- Studio > Retention: the trades in a member's stocks now live on the Activity page, so a visit there counts as looking at them.
do $$
declare src text := pg_get_functiondef('public.admin_retention(text)'::regprocedure);
begin
  if src not like '%(''alerts'', ''ci-watch''%' then execute replace(src, '(''ci-watch'', ', '(''alerts'', ''ci-watch'', '); end if;
end $$;
