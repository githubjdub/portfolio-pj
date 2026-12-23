-- Everything Folio builds from the reports of members of Congress is free for everyone, signed in or not: the trades, the
-- alerts and the estimated returns. Federal law (5 U.S.C. 13107(c)) limits commercial use of those reports, so no part of
-- them belongs to Pro. Hedge funds (Form 13F) and company insiders (Form 4) use other reports and stay as they were.
-- Run after 20270226000000_free_usernames.sql. Safe to run more than once.

-- Estimated returns: everyone reads members of Congress. Pro members also read every tracked fund, as before.
drop policy if exists "Everyone reads Congress estimates" on public.arena_perf;
create policy "Everyone reads Congress estimates" on public.arena_perf for select to anon, authenticated using (kind = 'congress');
grant select on public.arena_perf to anon;

-- Alerts, called by the filing job after it stores new trades. A Congress trade reaches everyone who watches that stock or
-- member. An insider trade still reaches Pro watchers only.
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
    on conflict on constraint ci_alerts_user_id_source_trade_id_key do nothing
    returning ci_alerts.id, ci_alerts.user_id, ci_alerts.title, ci_alerts.body, ci_alerts.ticker;
  else
    raise exception 'Unknown source %', p_source using errcode = '22023';
  end if;
end $$;
revoke all on function public.ci_fanout(text, text[]) from public, anon, authenticated;
grant execute on function public.ci_fanout(text, text[]) to service_role;
