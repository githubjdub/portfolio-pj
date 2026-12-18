-- In the Arena: how a member's returns compare with members of Congress, hedge funds and other members.
--   arena_perf: estimated returns for Congress members (from their disclosed trades) and hedge funds
--     (from 13F filings), written daily by the scheduled job in scripts/ci-ingest. Each row has a
--     central estimate and a low/high range, because the filings leave room for doubt
--     (dollar ranges for Congress, quarter-end snapshots for funds).
--   arena_members(period): returns of public Pro members who show performance on their profile.
-- Safe to run more than once.

create table if not exists public.arena_perf (
  kind       text not null check (kind in ('congress', 'fund')),
  key        text not null,                 -- bioguide id, or the fund's SEC CIK
  period     text not null check (period in ('3M', 'YTD', '1Y')),
  name       text not null,
  meta       jsonb not null default '{}'::jsonb,
  est        numeric not null,              -- percent
  low        numeric not null,
  high       numeric not null,
  as_of      date not null,
  updated_at timestamptz not null default now(),
  primary key (kind, key, period)
);
create index if not exists arena_perf_period_idx on public.arena_perf (period, kind);

-- CUSIP to ticker lookups for 13F holdings (filled by the job from OpenFIGI).
create table if not exists public.ci_cusip_map (
  cusip      text primary key,
  ticker     text,
  name       text,
  updated_at timestamptz not null default now()
);

alter table public.arena_perf enable row level security;
alter table public.ci_cusip_map enable row level security;
drop policy if exists "Anyone reads arena estimates" on public.arena_perf;
create policy "Anyone reads arena estimates" on public.arena_perf for select to anon, authenticated using (true);
revoke all on public.arena_perf from anon, authenticated;
grant select on public.arena_perf to anon, authenticated;
revoke all on public.ci_cusip_map from anon, authenticated;
grant all on public.arena_perf, public.ci_cusip_map to service_role;

-- Public Pro members who show performance on their profile, with their return for one period.
-- Snapshots older than 30 days are left out so stale portfolios don't skew the field.
create or replace function public.arena_members(p_period text default '1Y')
returns table (username text, display_name text, ret numeric, updated_at timestamptz, is_me boolean)
language sql stable security definer set search_path = public as $$
  select p.username, p.display_name, (s.snapshot -> 'returns' -> p_period ->> 'p')::numeric,
         s.updated_at, p.id = auth.uid()
  from public.profiles p
  join public.profile_showcase s on s.user_id = p.id
  where p_period in ('3M', 'YTD', '1Y')
    and p.is_public and p.username is not null
    and (p.plan = 'pro' or coalesce(p.is_admin, false))
    and s.enabled and s.show_performance
    and s.updated_at > now() - interval '30 days'
    and jsonb_typeof(s.snapshot -> 'returns' -> p_period -> 'p') = 'number'
  order by 3 desc
  limit 2000;
$$;
revoke execute on function public.arena_members(text) from public;
grant execute on function public.arena_members(text) to anon, authenticated, service_role;
