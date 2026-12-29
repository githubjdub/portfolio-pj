-- Foo's checklist, daily Coins and shorter tours. Run after 20270328000000_tours.sql. Safe to run more than once.
--   * Foo's checklist: four first things to try. Once all four are done, a gift with a headlamp for Foo and the Explorer badge.
--     A step stays done, even if they unfollow someone later. Nothing here is about trading or about coming back.
--   * Daily Coins: a few free Coins for a member who drops by, once a day in New York time. Only the last day is kept, not every visit.
--     Like every gift, they sit in the 'promo' bucket: spend or give, never cashed out. No streaks: a missed day costs nothing.
--   * Tours: at which step someone stopped, counted without who, and a tour an admin made shorter.

insert into public.avatar_items (slot, id, name, unlock, need, badge, season) values
  ('hat', 'headlamp', 'Headlamp', 'badge', 1, 'explorer', null)
on conflict (slot, id) do update set name = excluded.name, unlock = excluded.unlock, need = excluded.need, badge = excluded.badge, season = excluded.season;

-- ---------------------------------------------------------------------------------------------------
-- What is kept
-- ---------------------------------------------------------------------------------------------------
alter table public.coin_settings add column if not exists daily int not null default 10 check (daily between 0 and 100);   -- 0: switched off

create table if not exists public.daily_coins (
  user_id  uuid primary key references auth.users (id) on delete cascade,
  day      date not null,                        -- the last day they collected, in New York
  times    int not null default 1,
  coins    int not null
);
create index if not exists daily_coins_day_idx on public.daily_coins (day);
alter table public.daily_coins enable row level security;
revoke all on public.daily_coins from anon, authenticated;
grant all on public.daily_coins to service_role;

create table if not exists public.checklist_steps (
  user_id  uuid not null references auth.users (id) on delete cascade,
  step     text not null check (step in ('holding', 'follow', 'watch', 'look')),
  done_at  timestamptz not null default now(),
  primary key (user_id, step)
);
alter table public.checklist_steps enable row level security;
revoke all on public.checklist_steps from anon, authenticated;
grant all on public.checklist_steps to service_role;

-- ---------------------------------------------------------------------------------------------------
-- Foo's checklist
-- ---------------------------------------------------------------------------------------------------
create or replace function public.checklist_did(uid uuid, p_step text)
returns boolean language sql stable security definer set search_path = public as $$
  select case p_step
    when 'holding' then public.first_step_done(uid, 'holding') or public.first_step_given(uid, 'holding')
    when 'follow' then exists (select 1 from public.profile_follows where follower = uid)
                    or exists (select 1 from public.ci_watch where user_id = uid and kind <> 'ticker')          -- a member of Congress or a fund
    when 'watch' then exists (select 1 from public.ci_watch where user_id = uid and kind = 'ticker' and label is distinct from 'From my portfolio')   -- those follow along by themselves
                   or exists (select 1 from public.user_settings where user_id = uid
                              and case when jsonb_typeof(data -> 'watchlist') = 'array' then jsonb_array_length(data -> 'watchlist') > 0 else false end)
    when 'look' then exists (select 1 from public.member_avatars where user_id = uid)
    else false end;
$$;
revoke execute on function public.checklist_did(uuid, text) from public, anon, authenticated;

-- Everything Home needs in one call: the steps, whether their gift was handed out, and today's Coins. Visitors only get what a day is worth.
create or replace function public.my_checklist()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); daily int := (select s.daily from public.coin_settings s where s.id = 1); sure boolean;
begin
  if me is null then return jsonb_build_object('daily', jsonb_build_object('coins', daily)); end if;
  insert into public.checklist_steps (user_id, step)
  select me, s from unnest('{holding,follow,watch,look}'::text[]) s
   where not exists (select 1 from public.checklist_steps c where c.user_id = me and c.step = s) and public.checklist_did(me, s)
  on conflict do nothing;
  sure := exists (select 1 from auth.users where id = me and email_confirmed_at is not null);
  if sure and (select count(*) from public.checklist_steps where user_id = me) = 4 then
    perform public.gift_make(me, 'step', 'step_checklist', 'step_checklist',
      '[{"type": "item", "slot": "hat", "item": "headlamp"}, {"type": "badge", "badge": "explorer"}]'::jsonb);   -- one per member: a second call makes nothing
  end if;
  return jsonb_build_object(
    'steps', (select jsonb_object_agg(s, exists (select 1 from public.checklist_steps c where c.user_id = me and c.step = s)) from unnest('{holding,follow,watch,look}'::text[]) s),
    'gift', (select case when done_at is null then 'waiting' else 'opened' end from public.gifts where user_id = me and campaign = 'step_checklist' and taken_back_at is null),
    'confirmed', sure,
    'daily', jsonb_build_object('coins', daily, 'day', public.ny_today(), 'done', exists (select 1 from public.daily_coins where user_id = me and day >= public.ny_today())));
end $$;
revoke execute on function public.my_checklist() from public;
grant execute on function public.my_checklist() to anon, authenticated;

-- ---------------------------------------------------------------------------------------------------
-- Daily Coins
-- ---------------------------------------------------------------------------------------------------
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
  insert into public.daily_coins as d (user_id, day, coins) values (me, today, n)
  on conflict (user_id) do update set day = excluded.day, times = d.times + 1, coins = d.coins + excluded.coins where d.day < excluded.day;
  if found then
    got := n;   -- one line per month in their Coins, that grows
    insert into public.coin_ledger as l (user_id, bucket, kind, amount, ref) values (me, 'promo', 'promo', n, 'daily_' || to_char(today, 'YYYY_MM'))
    on conflict (user_id, ref) where kind = 'promo' do update set amount = l.amount + excluded.amount, created_at = now();
  end if;
  return (select jsonb_build_object('got', got, 'balance', b.gift + b.earned) from public.coin_balances(me) b);
end $$;
revoke execute on function public.collect_daily() from public, anon;
grant execute on function public.collect_daily() to authenticated;

-- For Studio. Admins' own accounts aren't counted.
create or replace function public.admin_checklist()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.need_admin();
  return jsonb_build_object(
    'daily', (select jsonb_build_object('coins', s.daily,
        'today', (select count(*) from public.daily_coins d join public.profiles p on p.id = d.user_id where not p.is_admin and d.day >= public.ny_today()),
        'week', (select count(*) from public.daily_coins d join public.profiles p on p.id = d.user_id where not p.is_admin and d.day > public.ny_today() - 7),
        'given', (select coalesce(sum(d.coins), 0) from public.daily_coins d join public.profiles p on p.id = d.user_id where not p.is_admin))
      from public.coin_settings s where s.id = 1),
    'steps', (select jsonb_object_agg(s, (select count(*) from public.checklist_steps c join public.profiles p on p.id = c.user_id where not p.is_admin and c.step = s))
              from unnest('{holding,follow,watch,look}'::text[]) s),
    'started', (select count(distinct c.user_id) from public.checklist_steps c join public.profiles p on p.id = c.user_id where not p.is_admin),
    'made', (select count(*) from public.gifts g join public.profiles p on p.id = g.user_id where not p.is_admin and g.campaign = 'step_checklist'),
    'opened', (select count(g.opened_at) from public.gifts g join public.profiles p on p.id = g.user_id where not p.is_admin and g.campaign = 'step_checklist'));
end $$;
revoke execute on function public.admin_checklist() from public, anon;
grant execute on function public.admin_checklist() to authenticated;

create or replace function public.admin_daily_coins(p_coins int)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.need_admin();
  if p_coins is null or p_coins not between 0 and 100 then raise exception 'bad_amount' using errcode = 'P0001', hint = 'Pick between 0 and 100 Coins a day. 0 switches them off.'; end if;
  update public.coin_settings set daily = p_coins, updated_at = now() where id = 1;
end $$;
revoke execute on function public.admin_daily_coins(int) from public, anon;
grant execute on function public.admin_daily_coins(int) to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- Tours: where people stop, and shorter ones
-- ---------------------------------------------------------------------------------------------------
create table if not exists public.tour_stops (
  day      date not null default current_date,
  name     text not null check (name ~ '^[a-z-]{2,24}$'),
  stop     int not null check (stop between 1 and 20),       -- the step that was showing, 1 for the first
  skipped  int not null default 0,
  primary key (name, day, stop)
);
create table if not exists public.tour_lengths (
  name   text primary key check (name ~ '^[a-z-]{2,24}$'),
  steps  int not null check (steps between 2 and 20),
  since  date not null default current_date                  -- numbers count from the day after, so they're about the shorter tour
);
alter table public.tour_stops enable row level security;
alter table public.tour_lengths enable row level security;
revoke all on public.tour_stops, public.tour_lengths from anon, authenticated;
grant all on public.tour_stops, public.tour_lengths to service_role;

-- As before, plus the step where someone skipped the rest.
create or replace function public.note_tour(p_name text, p_how text, p_stop int)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  perform public.note_tour(p_name, p_how);
  insert into public.tour_stops as c (name, stop, skipped)
  select p_name, p_stop, 1
   where p_how = 'skipped' and p_name ~ '^[a-z-]{2,24}$' and p_stop between 1 and 20
     and not exists (select 1 from public.profiles where id = auth.uid() and is_admin)
     and exists (select 1 from public.tour_counts where name = p_name)       -- made-up names stop at the first check
  on conflict (name, day, stop) do update set skipped = c.skipped + 1;
end $$;
revoke execute on function public.note_tour(text, text, int) from public;
grant execute on function public.note_tour(text, text, int) to anon, authenticated;

-- The tours that are shorter than they were written: {"home": 4}
create or replace function public.tour_steps()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(name, steps), '{}'::jsonb) from public.tour_lengths;
$$;
revoke execute on function public.tour_steps() from public;
grant execute on function public.tour_steps() to anon, authenticated;

-- For Studio: the past 30 days of each tour, or since it was made shorter.
create or replace function public.admin_tours()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.need_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object('name', n.name, 'steps', l.steps, 'since', l.since,
             'began', coalesce(c.began, 0), 'done', coalesce(c.done, 0), 'skipped', coalesce(c.skipped, 0), 'stops', coalesce(s.stops, '{}'::jsonb))
             order by coalesce(c.began, 0) desc, n.name)
    from (select name from public.tour_counts where name !~ ':' and day > current_date - 30 union select name from public.tour_lengths) n
    left join public.tour_lengths l on l.name = n.name
    left join lateral (select sum(t.began)::int as began, sum(t.done)::int as done, sum(t.skipped)::int as skipped from public.tour_counts t
                       where t.name = n.name and t.day > greatest(current_date - 30, coalesce(l.since, '-infinity'))) c on true
    left join lateral (select jsonb_object_agg(x.stop, x.k) as stops from (select t.stop, sum(t.skipped)::int as k from public.tour_stops t
                       where t.name = n.name and t.day > greatest(current_date - 30, coalesce(l.since, '-infinity')) group by t.stop) x) s on true), '[]'::jsonb);
end $$;
revoke execute on function public.admin_tours() from public, anon;
grant execute on function public.admin_tours() to authenticated;

-- p_steps: how many to keep. Null is all of them again.
create or replace function public.admin_tour_steps(p_name text, p_steps int)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.need_admin();
  if p_name is null or p_name !~ '^[a-z-]{2,24}$' or p_steps not between 2 and 20 then raise exception 'bad_tour' using errcode = 'P0001', hint = 'A tour keeps at least 2 steps.'; end if;
  if p_steps is null then delete from public.tour_lengths where name = p_name;
  else insert into public.tour_lengths (name, steps) values (p_name, p_steps) on conflict (name) do update set steps = excluded.steps, since = excluded.since; end if;
end $$;
revoke execute on function public.admin_tour_steps(text, int) from public, anon;
grant execute on function public.admin_tour_steps(text, int) to authenticated;
