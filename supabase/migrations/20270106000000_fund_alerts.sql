-- Hedge fund alerts (Pro).
--   ci_watch.kind also takes 'fund' (key = the fund's SEC CIK, as in arena_perf).
--   ci_alerts.source also takes 'fund' (trade_id = the 13F accession number).
--   ci_fanout_fund(): called by the scheduled job when a followed fund files a new 13F; one alert per Pro
--     follower, worded for the trades they follow (buys, sells or both).
--   arena_fund_list(): the funds anyone can follow (names only; returns stay Pro-only in arena_perf).
-- Safe to run more than once.

do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.ci_watch'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%kind%'
  loop
    execute format('alter table public.ci_watch drop constraint %I', c);
  end loop;
  for c in select conname from pg_constraint
           where conrelid = 'public.ci_alerts'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%source%'
  loop
    execute format('alter table public.ci_alerts drop constraint %I', c);
  end loop;
end $$;
alter table public.ci_watch add constraint ci_watch_kind_check check (kind in ('ticker', 'member', 'fund'));
alter table public.ci_alerts add constraint ci_alerts_source_check check (source in ('insider', 'congress', 'fund', 'member', 'comment')); -- the last two come later; listed so this file can run again

-- p_texts: {"both": {"title", "body"}, "buy": {...} or null, "sell": {...} or null}
create or replace function public.ci_fanout_fund(p_fund text, p_accession text, p_texts jsonb)
returns table (alert_id bigint, user_id uuid, title text, body text, ticker text)
language plpgsql security definer set search_path = public as $$
begin
  return query
  with picked as (
    select w.user_id, p_texts -> (case w.sides when 'buy' then 'buy' when 'sell' then 'sell' else 'both' end) as t
    from ci_watch w
    where w.kind = 'fund' and w.key = p_fund and ci_is_pro(w.user_id)
  )
  insert into ci_alerts (user_id, source, trade_id, ticker, title, body)
  select p.user_id, 'fund', p_accession, null, p.t ->> 'title', p.t ->> 'body'
  from picked p
  where jsonb_typeof(p.t) = 'object' and coalesce(p.t ->> 'title', '') <> ''
  on conflict on constraint ci_alerts_user_id_source_trade_id_key do nothing
  returning ci_alerts.id, ci_alerts.user_id, ci_alerts.title, ci_alerts.body, ci_alerts.ticker;
end $$;
revoke all on function public.ci_fanout_fund(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.ci_fanout_fund(text, text, jsonb) to service_role;

create or replace function public.arena_fund_list()
returns table (key text, name text, manager text, quarter text)
language sql stable security definer set search_path = public as $$
  select distinct on (p.key) p.key, p.name, p.meta ->> 'manager', p.meta ->> 'quarter'
  from arena_perf p where p.kind = 'fund'
  order by p.key, p.updated_at desc;
$$;
revoke all on function public.arena_fund_list() from public;
grant execute on function public.arena_fund_list() to anon, authenticated;
