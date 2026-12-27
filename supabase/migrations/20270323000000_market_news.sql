-- Market news on Home: companies' own announcements to the SEC, the Fed's rate decisions, and the inflation and jobs reports.
-- The filing job writes them every weekday (scripts/ci-ingest/lib/news.mjs), all from the official sources; nothing comes from a news site.
--   market_feed()  what the site reads. 'mine': the member's own stocks and the news that matters to everyone, for the For you list.
--                  'all': the largest companies too, for the Market news tab. Also the latest rates, inflation and unemployment, and the next dates.
-- Run after 20270322000000_winners_own.sql. Safe to run more than once.

create table if not exists public.market_news (
  id         text primary key check (char_length(id) <= 60),   -- sec-<filing>, rates-2026-12-09, prices-2026-11, jobs-2026-11
  kind       text not null check (kind in ('company', 'rates', 'prices', 'jobs')),
  tickers    text[] not null default '{}',                     -- every symbol of the company, the main one first; BRK-B, not BRK.B
  company    text check (char_length(company) <= 120),
  title      text not null check (char_length(title) between 1 and 240),
  body       text check (char_length(body) <= 700),
  url        text not null check (url ~ '^https://(www\.sec\.gov|www\.federalreserve\.gov|www\.bls\.gov)/'),
  at_        timestamptz not null,
  big        boolean not null default false,                   -- shown to everyone in Market news, not only to owners
  data       jsonb,                                            -- the figures of a rate decision or a report
  created_at timestamptz not null default now(),
  check ((kind = 'company') = (cardinality(tickers) > 0))
);
create index if not exists market_news_at_idx on public.market_news (at_ desc, id desc);
create index if not exists market_news_tickers_idx on public.market_news using gin (tickers);
create index if not exists market_news_reports_idx on public.market_news (kind, at_ desc) where kind <> 'company';
alter table public.market_news enable row level security;   -- read through market_feed() only
revoke all on public.market_news from anon, authenticated;
grant all on public.market_news to service_role;

-- { rows, now: { rates: { at_, url, data }, prices, jobs }, next: { rates, prices, jobs }, open }. now: the latest of each, however long ago.
-- open is false until the job has brought the first news, so the site shows no empty tab.
create or replace function public.market_feed(p_tickers text[] default '{}', p_view text default 'mine', p_before timestamptz default null, p_before_id text default null, p_lim int default 20)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare mine text[] := array(select distinct replace(upper(trim(x)), '.', '-') from unnest(p_tickers[1:150]) x where nullif(trim(x), '') is not null);
begin
  return jsonb_build_object(
    'rows', (select coalesce(jsonb_agg(to_jsonb(e) order by e.at_ desc, e.id desc), '[]'::jsonb) from (
      select n.id, n.kind, n.tickers, n.company, n.title, n.body, n.url, n.at_, n.data from market_news n
      where (n.kind <> 'company' or n.tickers && mine or p_view = 'all' and n.big) and n.at_ > now() - interval '120 days'
        and (p_before is null or (n.at_, n.id) < (p_before, coalesce(p_before_id, '')))
      order by n.at_ desc, n.id desc limit greatest(1, least(coalesce(p_lim, 20), 50))) e),
    'now', coalesce((select jsonb_object_agg(d.kind, to_jsonb(d) - 'kind') from (
      select distinct on (n.kind) n.kind, n.at_, n.url, n.data from market_news n where n.kind <> 'company' order by n.kind, n.at_ desc) d), '{}'::jsonb),
    'next', coalesce((select jsonb_object_agg(d.kind, d.day) from (
      select x ->> 'kind' as kind, min(x ->> 'day') as day from public_config c, jsonb_array_elements(c.value::jsonb) x
      where c.key = 'market_dates' and x ->> 'day' >= to_char(now() at time zone 'America/New_York', 'YYYY-MM-DD')
        and not exists (select 1 from market_news n where n.kind = x ->> 'kind' and n.at_ >= (x ->> 'day')::date)   -- it's out: the one after it
      group by 1) d), '{}'::jsonb),
    'open', exists (select 1 from market_news));
end $$;
revoke all on function public.market_feed(text[], text, timestamptz, text, int) from public;
grant execute on function public.market_feed(text[], text, timestamptz, text, int) to anon, authenticated;
