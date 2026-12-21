-- Cred over time: one saved row of Studio's Cred numbers per day, so trends can be charted.
-- Run after 20270131000000_cred_studio.sql. Safe to run more than once.
--   * cred_daily: the day's numbers (New York date). Saved each night by pg_cron where available, and also
--     whenever an admin opens Studio, so a missed night fills in on the next visit.
--   * Upvotes per day are kept for past days too: the first run fills them in from cred_votes.

create table if not exists public.cred_daily (
  day          date primary key,
  members      int not null default 0,   -- members with a username
  pro          int not null default 0,
  earning      int not null default 0,   -- earned any Cred in the 30 days up to this day
  can_vote     int not null default 0,
  upvotes      int not null default 0,   -- upvotes cast on this day
  upvotes_30d  int not null default 0,
  voters_30d   int not null default 0,
  contributor  int not null default 0,
  trusted      int not null default 0,
  top_voice    int not null default 0,
  p50 int, p85 int, p90 int, p95 int, p98 int, max_month int,  -- 30-day Cred at each mark among members earning any
  taken_at     timestamptz not null default now()
);
alter table public.cred_daily enable row level security;
revoke all on public.cred_daily from anon, authenticated;
grant all on public.cred_daily to service_role;

-- Save (or refresh) today's row.
create or replace function public.cred_snapshot()
returns void language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'America/New_York')::date;
begin
  with b as (select * from public.cred_board()),
       e as (select month from b where month > 0)
  insert into cred_daily as c (day, members, pro, earning, can_vote, upvotes, upvotes_30d, voters_30d,
                               contributor, trusted, top_voice, p50, p85, p90, p95, p98, max_month, taken_at)
  select today,
         (select count(*) from profiles where username is not null),
         (select count(*) from profiles where plan = 'pro'),
         (select count(*) from e),
         (select count(*) from profiles p where p.username is not null and public.cred_voter_ok(p.id)),
         (select count(*) from cred_votes where (created_at at time zone 'America/New_York')::date = today),
         (select count(*) from cred_votes where created_at > now() - interval '30 days'),
         (select count(distinct voter) from cred_votes where created_at > now() - interval '30 days'),
         (select count(*) from b where tier = 'contributor'),
         (select count(*) from b where tier = 'trusted'),
         (select count(*) from b where tier = 'top_voice'),
         (select percentile_disc(0.50) within group (order by month) from e),
         (select percentile_disc(0.85) within group (order by month) from e),
         (select percentile_disc(0.90) within group (order by month) from e),
         (select percentile_disc(0.95) within group (order by month) from e),
         (select percentile_disc(0.98) within group (order by month) from e),
         (select max(month) from e),
         now()
  on conflict (day) do update set
    members = excluded.members, pro = excluded.pro, earning = excluded.earning, can_vote = excluded.can_vote,
    upvotes = excluded.upvotes, upvotes_30d = excluded.upvotes_30d, voters_30d = excluded.voters_30d,
    contributor = excluded.contributor, trusted = excluded.trusted, top_voice = excluded.top_voice,
    p50 = excluded.p50, p85 = excluded.p85, p90 = excluded.p90, p95 = excluded.p95, p98 = excluded.p98,
    max_month = excluded.max_month, taken_at = excluded.taken_at;
  -- Yesterday's upvotes, recounted now that the day is over (the nightly run can land just after midnight).
  update cred_daily c set upvotes = (select count(*) from cred_votes v where (v.created_at at time zone 'America/New_York')::date = today - 1)
   where c.day = today - 1;
end $$;
revoke execute on function public.cred_snapshot() from public, anon, authenticated;
grant execute on function public.cred_snapshot() to service_role;

-- Past days: upvotes per day can be rebuilt from cred_votes (the other numbers start today).
insert into public.cred_daily (day, upvotes, taken_at)
select (created_at at time zone 'America/New_York')::date, count(*), now()
from public.cred_votes
where (created_at at time zone 'America/New_York')::date < (now() at time zone 'America/New_York')::date
group by 1
on conflict (day) do nothing;

select public.cred_snapshot();

-- Every night around midnight in New York (04:41 UTC).
do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('folio-cred-daily', '41 4 * * *', 'select public.cred_snapshot()');
  end if;
exception when others then
  raise notice 'pg_cron is not available here (%); Studio saves the day''s row when an admin opens it.', sqlerrm;
end $$;

-- Studio: the daily rows for the past p_days (saving today's first). Admins only.
create or replace function public.admin_cred_history(p_days int default 90)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if not exists (select 1 from cred_daily where day = (now() at time zone 'America/New_York')::date and taken_at > now() - interval '1 hour') then
    perform public.cred_snapshot();
  end if;
  return coalesce((select jsonb_agg(to_jsonb(c) - 'taken_at' order by c.day) from cred_daily c
                   where c.day > (now() at time zone 'America/New_York')::date - least(greatest(coalesce(p_days, 90), 7), 730)), '[]'::jsonb);
end $$;
revoke execute on function public.admin_cred_history(int) from public, anon;
grant execute on function public.admin_cred_history(int) to authenticated;
