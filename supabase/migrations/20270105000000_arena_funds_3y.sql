-- In the Arena: 3-year results and hedge fund size.
--   arena_perf.period now also takes '3Y' (a yearly rate, CAGR).
--   arena_adv: each adviser's hedge fund gross asset value from Form ADV, Schedule D 7.B.(1), one row per
--     filing, written by the scheduled job (service role only). Fund size and its growth are shown next
--     to returns, labeled as size: growth includes money investors add or take out.
--   arena_13f: each 13F filing's largest positions, saved once so daily runs only download new filings
--     (service role only).
--   arena_members(period, tier) also takes '3Y' (members' 3-year yearly rate from their showcase).
-- Safe to run more than once.

do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.arena_perf'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%period%'
  loop
    execute format('alter table public.arena_perf drop constraint %I', c);
  end loop;
end $$;
alter table public.arena_perf add constraint arena_perf_period_check check (period in ('3M', 'YTD', '1Y', '3Y'));

create table if not exists public.arena_adv (
  crd        integer not null,              -- the adviser's CRD number
  filed      date not null,                 -- when that Form ADV was filed
  gav        jsonb not null default '{}'::jsonb, -- hedge fund (not feeder) gross asset value in USD, by private fund id
  unknown    integer not null default 0,    -- funds in the filing not yet classified (left out of the size)
  checked_at timestamptz not null default now(),
  primary key (crd, filed)
);
alter table public.arena_adv enable row level security;
revoke all on public.arena_adv from anon, authenticated;

create table if not exists public.arena_13f (
  accession  text primary key,
  cik        text not null,
  period     date not null,
  filed      date not null,
  total      numeric not null,             -- value of all long stock positions in the filing
  positions  integer not null default 0,   -- how many long stock positions it has
  holdings   jsonb not null,               -- largest positions: [{ cusip, name, value }]
  created_at timestamptz not null default now()
);
alter table public.arena_13f add column if not exists positions integer not null default 0;
alter table public.arena_13f enable row level security;
revoke all on public.arena_13f from anon, authenticated;

create or replace function public.arena_members(p_period text default '1Y', p_tier text default 'pro')
returns table (username text, display_name text, ret numeric, updated_at timestamptz, is_me boolean, radar jsonb)
language sql stable security definer set search_path = public as $$
  select p.username, p.display_name, (s.snapshot -> 'returns' -> p_period ->> 'p')::numeric,
         s.updated_at, p.id = auth.uid(),
         case when jsonb_typeof(s.snapshot -> 'radar') = 'object' then s.snapshot -> 'radar' end
  from public.profiles p
  join public.profile_showcase s on s.user_id = p.id
  where p_period in ('3M', 'YTD', '1Y', '3Y')
    and auth.uid() is not null
    and (
      (p_tier = 'free' and not (p.plan = 'pro' or coalesce(p.is_admin, false)))
      or (p_tier = 'pro' and (p.plan = 'pro' or coalesce(p.is_admin, false)) and public.ci_is_pro(auth.uid()))
    )
    and p.is_public and p.username is not null
    and s.enabled and s.show_performance
    and s.updated_at > now() - interval '30 days'
    and jsonb_typeof(s.snapshot -> 'returns' -> p_period -> 'p') = 'number'
  order by 3 desc
  limit 2000;
$$;
revoke execute on function public.arena_members(text, text) from public, anon;
grant execute on function public.arena_members(text, text) to authenticated, service_role;
