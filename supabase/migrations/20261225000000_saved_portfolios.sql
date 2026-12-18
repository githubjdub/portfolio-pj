-- Saved portfolios: every portfolio a signed-in member keeps in their account, one row each.
-- Plan limits are enforced here, so they hold whatever the page sends:
--   Free: 1 saved portfolio with up to 20 securities held.
--   Pro (and admins): up to 50 portfolios with up to 500 securities each.
-- "Securities held" counts tickers with shares still owned (bought minus sold), not ones fully sold.
-- The older one-per-account `portfolios` table is copied in once and left as it was, as a backup.

create table if not exists public.saved_portfolios (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  local_id    text not null check (local_id ~ '^[A-Za-z0-9_-]{1,64}$'),  -- the portfolio's id in the app
  name        text not null default 'My portfolio' check (char_length(name) between 1 and 80),
  data        jsonb not null default '{}'::jsonb,                          -- accounts, trades, settings for it
  securities  integer not null default 0,
  trades      integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (user_id, local_id)
);
create index if not exists saved_portfolios_user_idx on public.saved_portfolios (user_id, updated_at desc);

alter table public.saved_portfolios enable row level security;
drop policy if exists "Members read their portfolios" on public.saved_portfolios;
create policy "Members read their portfolios" on public.saved_portfolios for select to authenticated using (user_id = auth.uid());
drop policy if exists "Members add portfolios" on public.saved_portfolios;
create policy "Members add portfolios" on public.saved_portfolios for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "Members change their portfolios" on public.saved_portfolios;
create policy "Members change their portfolios" on public.saved_portfolios for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "Members delete their portfolios" on public.saved_portfolios;
create policy "Members delete their portfolios" on public.saved_portfolios for delete to authenticated using (user_id = auth.uid());
revoke all on public.saved_portfolios from anon, authenticated;
grant select, delete on public.saved_portfolios to authenticated;
grant insert (local_id, name, data) on public.saved_portfolios to authenticated;
grant update (local_id, name, data) on public.saved_portfolios to authenticated;
grant all on public.saved_portfolios to service_role;

-- Tickers still held in a saved portfolio's trades.
create or replace function public.portfolio_security_count(p_data jsonb)
returns integer language sql immutable set search_path = public as $$
  select count(*)::int from (
    select upper(btrim(t ->> 'ticker'))
    from jsonb_array_elements(case jsonb_typeof(p_data -> 'transactions') when 'array' then p_data -> 'transactions' else '[]'::jsonb end) t
    where coalesce(btrim(t ->> 'ticker'), '') <> ''
    group by 1
    having sum(case when t ->> 'action' = 'Sell' then -1 else 1 end
               * case when (t ->> 'shares') ~ '^[0-9]+(\.[0-9]+)?([eE][-+]?[0-9]+)?$' then (t ->> 'shares')::numeric else 0 end) > 0.000001
  ) held;
$$;

-- How much a member may keep: Pro and admins get the larger limits.
create or replace function public.portfolio_limits(p_user uuid)
returns table (max_portfolios integer, max_securities integer)
language sql stable security definer set search_path = public as $$
  select case when pro then 50 else 1 end, case when pro then 500 else 20 end
  from (select coalesce((select p.plan = 'pro' or coalesce(p.is_admin, false) from public.profiles p where p.id = p_user), false) as pro) x;
$$;
revoke all on function public.portfolio_limits(uuid) from public, anon;
grant execute on function public.portfolio_limits(uuid) to authenticated, service_role;

-- Keeps the counts honest and applies the plan limits to members' own saves.
-- Runs as the caller (not security definer) so current_user tells a member apart from admin tools.
create or replace function public.saved_portfolios_guard()
returns trigger language plpgsql set search_path = public as $$
declare
  lim record;
  existing integer;
  same_row boolean;
begin
  new.securities := public.portfolio_security_count(new.data);
  new.trades := coalesce(jsonb_array_length(case jsonb_typeof(new.data -> 'transactions') when 'array' then new.data -> 'transactions' else '[]'::jsonb end), 0);
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id; new.local_id := old.local_id; new.created_at := old.created_at;
  end if;
  if new.trades > 20000 or pg_column_size(new.data) > 5000000 then
    raise exception 'too_large' using errcode = 'P0001', hint = 'This portfolio is too large to save.';
  end if;
  if current_user <> 'authenticated' then return new; end if;  -- admin tools and setup scripts

  select * into lim from public.portfolio_limits(new.user_id);
  if tg_op = 'INSERT' then
    -- An upsert of a portfolio that is already saved is an update, checked below.
    select exists (select 1 from public.saved_portfolios s where s.user_id = new.user_id and s.local_id = new.local_id) into same_row;
    if same_row then return new; end if;
    perform pg_advisory_xact_lock(hashtext('saved_portfolios:' || new.user_id::text));
    select count(*) into existing from public.saved_portfolios s where s.user_id = new.user_id;
    if existing >= lim.max_portfolios then
      raise exception 'portfolio_limit:%', lim.max_portfolios using errcode = 'P0001';
    end if;
    if new.securities > lim.max_securities then
      raise exception 'security_limit:%', lim.max_securities using errcode = 'P0001';
    end if;
  elsif new.securities > lim.max_securities and new.securities > old.securities then
    -- Someone over the limit (for example after leaving Pro) can still save, as long as it doesn't grow.
    raise exception 'security_limit:%', lim.max_securities using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists saved_portfolios_guard on public.saved_portfolios;
create trigger saved_portfolios_guard before insert or update on public.saved_portfolios
  for each row execute function public.saved_portfolios_guard();

-- Copy each account's older single cloud save in once, as "Cloud portfolio".
do $$
begin
  if to_regclass('public.portfolios') is not null then
    insert into public.saved_portfolios (user_id, local_id, name, data)
    select p.user_id, 'cloud',
           left(coalesce(nullif(btrim(p.holdings::jsonb ->> 'portfolioName'), ''), 'Cloud portfolio'), 80),
           case jsonb_typeof(p.holdings::jsonb) when 'array' then jsonb_build_object('transactions', p.holdings::jsonb) else p.holdings::jsonb end
    from public.portfolios p
    where p.holdings is not null
      and jsonb_typeof(p.holdings::jsonb) in ('array', 'object')
      and exists (select 1 from auth.users u where u.id = p.user_id)
      and not exists (select 1 from public.saved_portfolios s where s.user_id = p.user_id)
    on conflict (user_id, local_id) do nothing;
  end if;
end $$;

-- The creator dashboard now counts saved portfolios from the new table.
create or replace function public.admin_stats(days int default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  since timestamptz := date_trunc('day', now()) - make_interval(days => greatest(1, least(days, 365)) - 1);
  result jsonb;
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  with
  days_series as (select generate_series(since, date_trunc('day', now()), interval '1 day') as day),
  views as (select * from page_views where created_at >= since),
  -- Net shares per ticker in each saved portfolio (holdings is the app's saved state).
  trades as (
    select p.user_id, upper(t->>'ticker') as ticker,
           case when t->>'action' = 'Sell' then -1 else 1 end
             * case when (t->>'shares') ~ '^-?[0-9]+(\.[0-9]+)?$' then (t->>'shares')::numeric else 0 end as qty
    from saved_portfolios p,
         jsonb_array_elements(case jsonb_typeof(p.data -> 'transactions') when 'array' then p.data -> 'transactions' else '[]'::jsonb end) as t
    where coalesce(t->>'ticker', '') <> ''
  ),
  positions as (select user_id, ticker from trades group by user_id, ticker having sum(qty) > 0.000001)
  select jsonb_build_object(
    'generated_at', now(),
    'days', days,
    'visits', jsonb_build_object(
      'views_today',     (select count(*) from views where created_at >= date_trunc('day', now())),
      'visitors_today',  (select count(distinct visitor_id) from views where created_at >= date_trunc('day', now())),
      'views',           (select count(*) from views),
      'visitors',        (select count(distinct visitor_id) from views),
      'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', d.day::date,
                  'views', (select count(*) from views v where date_trunc('day', v.created_at) = d.day),
                  'visitors', (select count(distinct visitor_id) from views v where date_trunc('day', v.created_at) = d.day)) order by d.day), '[]')
                from days_series d),
      'top_pages', (select coalesce(jsonb_agg(x order by x.views desc), '[]') from
                     (select path, count(*) as views, count(distinct visitor_id) as visitors from views group by path order by 2 desc limit 10) x),
      'top_referrers', (select coalesce(jsonb_agg(x order by x.views desc), '[]') from
                     (select referrer, count(*) as views from views where referrer is not null group by referrer order by 2 desc limit 8) x)
    ),
    'users', jsonb_build_object(
      'total',   (select count(*) from profiles),
      'new',     (select count(*) from profiles where created_at >= since),
      'pro',     (select count(*) from profiles where plan = 'pro'),
      'paying',  (select count(*) from profiles where subscription_status in ('active', 'trialing', 'past_due')),
      'canceling', (select count(*) from profiles where plan = 'pro' and cancel_at_period_end),
      'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', d.day::date,
                  'signups', (select count(*) from profiles pr where date_trunc('day', pr.created_at) = d.day)) order by d.day), '[]')
                from days_series d),
      'recent', (select coalesce(jsonb_agg(x order by x.created_at desc), '[]') from
                  (select email, plan, created_at from profiles order by created_at desc limit 10) x)
    ),
    -- Monthly recurring revenue at list price ($20 a month, $200 a year).
    'mrr', (select coalesce(sum(case when plan_interval = 'year' then 200.0 / 12 else 20 end), 0)
            from profiles where subscription_status in ('active', 'trialing', 'past_due')),
    'portfolios', jsonb_build_object(
      'saved', (select count(*) from saved_portfolios),
      'with_holdings', (select count(distinct user_id) from positions),
      'avg_positions', (select round(avg(n), 1) from (select count(*) as n from positions group by user_id) x),
      'top_tickers', (select coalesce(jsonb_agg(x order by x.holders desc, x.ticker), '[]') from
                       (select ticker, count(*) as holders from positions group by ticker order by 2 desc, 1 limit 15) x)
    ),
    'screenshots', jsonb_build_object(
      'reads', (select count(*) from screenshot_imports where created_at >= since),
      'people', (select count(distinct user_id) from screenshot_imports where created_at >= since),
      'rows', (select coalesce(sum(rows_found), 0) from screenshot_imports where created_at >= since)
    )
  ) into result;
  return result;
end $$;

revoke all on function public.admin_stats(int) from public, anon;
grant execute on function public.admin_stats(int) to authenticated;
