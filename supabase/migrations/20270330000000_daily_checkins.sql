-- Daily Coins in Studio > Retention. Run after 20270329000000_checklist_and_daily_coins.sql. Safe to run more than once.
--   * How many members collect each day, next to how many were here, and how often one member does. Totals, never who.
--   * Two more things to compare a member's first week by: finishing Foo's checklist and collecting daily Coins.
-- Of one member it still keeps no list of days: only the first and the last day they collected, and how many times.

-- The members Studio's totals are about: not an admin, not another account in an admin's mailbox, and not one only ever used in an
-- admin's browser. The same rule as in admin_retention.
create or replace view public.counted_members as
  select p.id from public.profiles p join auth.users u on u.id = p.id
  where not p.is_admin
    and coalesce(public.mailbox(u.email), '') not in (select public.mailbox(a.email) from auth.users a join public.profiles q on q.id = a.id where q.is_admin and a.email is not null)
    and (not exists (select 1 from public.page_views v where v.user_id = p.id) or exists (select 1 from public.counted_page_views v where v.user_id = p.id));
revoke all on public.counted_members from public, anon, authenticated;
grant select on public.counted_members to service_role;

alter table public.daily_coins add column if not exists first_day date;                   -- the first day they collected, in New York
update public.daily_coins set first_day = day - (times - 1) where first_day is null;     -- from before it was kept: the latest it can have been
alter table public.daily_coins alter column first_day set not null;

create table if not exists public.daily_coin_days (
  day      date primary key,
  members  int not null default 0      -- how many collected that day
);
alter table public.daily_coin_days enable row level security;
revoke all on public.daily_coin_days from anon, authenticated;
grant all on public.daily_coin_days to service_role;
-- It starts with the day this is run, whose number is known: everyone whose last day is today.
insert into public.daily_coin_days (day, members)
select public.ny_today(), count(*) from public.daily_coins d join public.counted_members m on m.id = d.user_id where d.day = public.ny_today()
on conflict (day) do nothing;

-- As before, and the day's count.
create or replace function public.collect_daily()
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); today date := public.ny_today(); n int := (select s.daily from public.coin_settings s where s.id = 1); got int := 0;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Log in to collect your Coins.'; end if;
  if coalesce(n, 0) = 0 then raise exception 'off' using errcode = 'P0001', hint = 'Daily Coins are taking a break right now.'; end if;
  if not exists (select 1 from auth.users where id = me and email_confirmed_at is not null) then
    raise exception 'confirm' using errcode = 'P0001', hint = 'Confirm your email first, then collect your Coins.';
  end if;
  perform pg_advisory_xact_lock(hashtext('folio-coins:' || me::text));
  insert into public.daily_coins as d (user_id, first_day, day, coins) values (me, today, today, n)
  on conflict (user_id) do update set day = excluded.day, times = d.times + 1, coins = d.coins + excluded.coins where d.day < excluded.day;
  if found then
    got := n;   -- one line per month in their Coins, that grows
    insert into public.coin_ledger as l (user_id, bucket, kind, amount, ref) values (me, 'promo', 'promo', n, 'daily_' || to_char(today, 'YYYY_MM'))
    on conflict (user_id, ref) where kind = 'promo' do update set amount = l.amount + excluded.amount, created_at = now();
    insert into public.daily_coin_days as t (day, members) select today, 1 from public.counted_members where id = me
    on conflict (day) do update set members = t.members + 1;
  end if;
  return (select jsonb_build_object('got', got, 'balance', b.gift + b.earned) from public.coin_balances(me) b);
end $$;
revoke execute on function public.collect_daily() from public, anon;
grant execute on function public.collect_daily() to authenticated;

-- For Studio > Retention. Days turn over at midnight in New York, like the Coins.
create or replace function public.admin_daily()
returns jsonb language plpgsql stable security definer set search_path = public set jit = off as $$
declare
  today date := ny_today();
  counted date := (select min(day) from daily_coin_days);
  week_from date := greatest(today - 6, (select min(first_day) from daily_coins));      -- the past 7 days, or since the first Coins were collected
  result jsonb;
begin
  perform need_admin();
  with
  -- The days members were here. Collecting counts too, for browsers that ask not to be tracked.
  active as materialized (
    select m.id, h.day from counted_members m
    join (select user_id as id, (created_at at time zone 'America/New_York')::date as day from counted_page_views
           where user_id is not null and created_at >= (today - 29)::timestamp at time zone 'America/New_York'
          union select id, (last_sign_in_at at time zone 'America/New_York')::date from auth.users where last_sign_in_at is not null
          union select user_id, day from daily_coins) h on h.id = m.id
  ),
  took as materialized (select d.day, d.times from daily_coins d join counted_members m on m.id = d.user_id)
  select jsonb_build_object(
    'coins', (select daily from coin_settings where id = 1),
    'week', (select jsonb_build_object('from', week_from, 'here', (select count(distinct id) from active where day >= week_from), 'took', (select count(*) from took where day >= week_from))),
    -- [day, members who were here, members who collected]
    'days', (select jsonb_agg(jsonb_build_array(g::date, greatest(coalesce(a.n, 0), coalesce(t.members, 0)), coalesce(t.members, 0)) order by g)
             from generate_series(greatest(today - 29, coalesce(counted, today)), today, interval '1 day') g
             left join (select day, count(distinct id) as n from active group by 1) a on a.day = g::date
             left join daily_coin_days t on t.day = g::date),
    -- Members who collected once, 2 to 6 times, and 7 times or more.
    'often', (select jsonb_build_array(count(*) filter (where times = 1), count(*) filter (where times between 2 and 6), count(*) filter (where times > 6)) from took)
  ) into result;
  return result;
end $$;
revoke execute on function public.admin_daily() from public, anon;
grant execute on function public.admin_daily() to authenticated;

-- As before, for the same members: the lines in Studio > Rewards.
create or replace function public.admin_checklist()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare result jsonb;
begin
  perform need_admin();
  with people as materialized (select id from counted_members),
  d as (select x.* from daily_coins x join people p on p.id = x.user_id),
  c as (select x.* from checklist_steps x join people p on p.id = x.user_id),
  g as (select x.* from gifts x join people p on p.id = x.user_id where x.campaign = 'step_checklist')
  select jsonb_build_object(
    'daily', (select jsonb_build_object('coins', s.daily, 'today', (select count(*) from d where day >= ny_today()), 'week', (select count(*) from d where day > ny_today() - 7),
                                        'given', (select coalesce(sum(coins), 0) from d)) from coin_settings s where s.id = 1),
    'steps', (select jsonb_object_agg(s, (select count(*) from c where c.step = s)) from unnest('{holding,follow,watch,look}'::text[]) s),
    'started', (select count(distinct user_id) from c), 'made', (select count(*) from g), 'opened', (select count(opened_at) from g)) into result;
  return result;
end $$;
revoke execute on function public.admin_checklist() from public, anon;
grant execute on function public.admin_checklist() to authenticated;

-- What members who stay do first: two more lines.
do $$
declare src text := pg_get_functiondef('public.admin_retention(text)'::regprocedure);
begin
  if src not like '%checklist_steps%' then
    src := replace(src, 'union all select user_id, ''gift'', opened_at from gifts', 'union all select user_id, ''gift'', opened_at from gifts
    union all select user_id, ''checklist'', max(done_at) from checklist_steps group by user_id having count(*) = 4
    union all select user_id, ''daily'', first_day::timestamp at time zone tz from daily_coins');
    src := replace(src, 'union all select ''recap'', (select', 'union all select ''checklist'', (select (min(done_at) at time zone tz)::date from checklist_steps)
          union all select ''daily'', (select min(first_day) from daily_coins)
          union all select ''recap'', (select');
    execute src;
  end if;
end $$;
