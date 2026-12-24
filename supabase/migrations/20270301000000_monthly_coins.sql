-- Monthly Coins: the top half of the leaderboard gets 100 Coins each month, and a monthly check-in earns a few more.
--
--   * The board is returns over the past year, the one the leaderboard opens on, so it rewards a good year and not one lucky
--     month. The leaderboard's own rules decide who is listed: worked out by Folio, a full year, a public profile, above zero.
--   * A month closes once, the first time anyone visits (or the hourly job runs) after it ends in New York. The top `share`
--     percent, rounded up, and anyone tied with the last of them get a gift. At least 3 members have to be listed.
--   * The first month that counts is the one this file is run in. Earlier months pay nothing.
--   * Leaderboard Coins keep their own name in the ledger (board_2026_12), and each result keeps the return behind it and where
--     that came from, so they can always be told apart from other gift Coins.
--   * The check-in pays for looking over your holdings once a month. It never depends on trades or returns.
-- Run after 20270228000000_group_tops.sql. Safe to run more than once.

alter table public.gifts drop constraint if exists gifts_kind_check;
alter table public.gifts add constraint gifts_kind_check check (kind in ('launch', 'season', 'team', 'step', 'board', 'friend'));   -- 'friend' comes later; listed so this file can run again

create table if not exists public.monthly_rewards (
  id       text primary key check (id in ('board', 'checkin')),
  coins    int not null check (coins between 0 and 10000),
  share    int check (share between 1 and 100),                 -- the leaderboard: the top this many percent
  enabled  boolean not null default true,
  since    date not null default date_trunc('month', public.ny_today())::date   -- the first month that counts
);
insert into public.monthly_rewards (id, coins, share) values ('board', 100, 50), ('checkin', 25, null) on conflict (id) do nothing;

create table if not exists public.board_months (
  month      date primary key,               -- its first day
  total      int not null default 0,         -- members listed when it closed
  winners    int not null default 0,
  coins      int not null default 0,         -- each
  share      int not null,
  closed_at  timestamptz not null default now()
);
create table if not exists public.board_results (
  month    date not null references public.board_months (month) on delete cascade,
  user_id  uuid not null references auth.users (id) on delete cascade,
  place    int not null,
  value    numeric not null,                 -- the return, in percent
  source   text,                             -- 'broker' if it matched a linked brokerage, 'typed' if not
  coins    int not null default 0,
  primary key (month, user_id)
);
create index if not exists board_results_user_idx on public.board_results (user_id);

create table if not exists public.check_ins (
  user_id  uuid not null references auth.users (id) on delete cascade,
  month    date not null,
  coins    int not null default 0,
  at       timestamptz not null default now(),
  primary key (user_id, month)
);

alter table public.monthly_rewards enable row level security;
alter table public.board_months enable row level security;
alter table public.board_results enable row level security;
alter table public.check_ins enable row level security;
revoke all on public.monthly_rewards, public.board_months, public.board_results, public.check_ins from anon, authenticated;
grant all on public.monthly_rewards, public.board_months, public.board_results, public.check_ins to service_role;

-- ---------------------------------------------------------------------------------------------------
-- The leaderboard
-- ---------------------------------------------------------------------------------------------------
-- Everyone listed on the returns board right now, with their place. Same rules as leaderboard('returns', '1Y').
create or replace function public.board_standing()
returns table (user_id uuid, place int, total int, value numeric)
language sql stable security definer set search_path = public as $$
  select v.user_id, (rank() over (order by v.value desc))::int, (count(*) over ())::int, v.value
  from leaderboard_values('returns', '1Y') v join profiles p on p.id = v.user_id
  where p.is_public and p.username is not null and p.on_leaderboard and v.value > 0;
$$;
revoke execute on function public.board_standing() from public, anon, authenticated;

-- Closes last month if it's still open. Returns how many members get Coins for it.
create or replace function public.board_close()
returns int language plpgsql security definer set search_path = public as $$
declare
  m date := (date_trunc('month', public.ny_today()) - interval '1 month')::date;
  r public.monthly_rewards; n int;
begin
  if exists (select 1 from public.board_months where month = m) then return 0; end if;
  select * into r from public.monthly_rewards where id = 'board';
  if r.id is null or r.since > m then return 0; end if;
  perform pg_advisory_xact_lock(hashtext('folio-board'));   -- two visits at midnight close it once
  if exists (select 1 from public.board_months where month = m) then return 0; end if;
  insert into public.board_months (month, coins, share) values (m, case when r.enabled then r.coins else 0 end, r.share);
  insert into public.board_results (month, user_id, place, value, source, coins)
  select m, s.user_id, s.place, s.value, sc.snapshot -> 'checked' ->> 'src',
         case when r.enabled and s.total >= 3 and s.place <= ceil(s.total * r.share / 100.0) then r.coins else 0 end
  from public.board_standing() s left join public.profile_showcase sc on sc.user_id = s.user_id;
  update public.board_months b set total = x.total, winners = x.winners
  from (select count(*) as total, count(*) filter (where coins > 0) as winners from public.board_results where month = m) x
  where b.month = m returning b.winners into n;
  return n;
end $$;
revoke execute on function public.board_close() from public, anon, authenticated;
grant execute on function public.board_close() to service_role;

-- The gift for each month a member finished in the Coins. The email has to be confirmed first, as with the other gifts.
create or replace function public.board_grant(uid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare b record;
begin
  -- A problem with one profile's numbers must not keep anyone from their other gifts.
  begin perform public.board_close(); exception when others then raise warning 'board_close: %', sqlerrm; end;
  if uid is null or not exists (select 1 from auth.users where id = uid and email_confirmed_at is not null) then return; end if;
  for b in select r.month, r.coins from public.board_results r where r.user_id = uid and r.coins > 0
             and not exists (select 1 from public.gifts g where g.user_id = uid and g.campaign = 'board_' || to_char(r.month, 'YYYY_MM')) order by r.month loop
    perform public.gift_make(uid, 'board', 'board', 'board_' || to_char(b.month, 'YYYY_MM'), jsonb_build_array(jsonb_build_object('type', 'coins', 'amount', b.coins)));
  end loop;
end $$;
revoke execute on function public.board_grant(uuid) from public, anon, authenticated;

-- This month's prize, for everyone: how many Coins, for which share of the board, until when. Signed in, also your own place
-- and how you did last month. Null while it's switched off.
create or replace function public.board_prize()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid(); r public.monthly_rewards; n int; mine int; cut int;
  m date := date_trunc('month', public.ny_today())::date;
begin
  select * into r from public.monthly_rewards where id = 'board';
  if r.id is null or not r.enabled or r.coins = 0 or r.since > m then return null; end if;
  select max(s.total), max(s.place) filter (where s.user_id = me) into n, mine from public.board_standing() s;
  n := coalesce(n, 0); cut := ceil(n * r.share / 100.0);
  return jsonb_strip_nulls(jsonb_build_object(
    'coins', r.coins, 'share', r.share, 'month', to_char(m, 'YYYY-MM'),
    'ends', (m + interval '1 month')::timestamp at time zone 'America/New_York',
    'total', n, 'cut', cut, 'open_at', 3, 'place', case when n >= 3 then mine end,
    'last', (select jsonb_strip_nulls(jsonb_build_object('month', to_char(b.month, 'YYYY-MM'), 'total', b.total, 'winners', b.winners, 'coins', b.coins, 'place', x.place, 'won', nullif(x.coins, 0)))
             from public.board_months b left join public.board_results x on x.month = b.month and x.user_id = me
             where b.month = (m - interval '1 month')::date)));
end $$;
revoke execute on function public.board_prize() from public;
grant execute on function public.board_prize() to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------
-- The check-in
-- ---------------------------------------------------------------------------------------------------
create or replace function public.my_check_in()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid(); r public.monthly_rewards; done boolean; run int;
  m date := date_trunc('month', public.ny_today())::date;
begin
  select * into r from public.monthly_rewards where id = 'checkin';
  if me is null or r.id is null or not r.enabled then return null; end if;
  done := exists (select 1 from public.check_ins where user_id = me and month = m);
  -- Months in a row, ending with this one, or with last month while this one is still open.
  select count(*) into run from (select month, row_number() over (order by month desc) as n from public.check_ins where user_id = me) x
   where x.month = ((case when done then m else m - interval '1 month' end) - make_interval(months => x.n::int - 1))::date;
  return jsonb_build_object('month', to_char(m, 'YYYY-MM'), 'coins', r.coins, 'done', done, 'run', run);
end $$;
revoke execute on function public.my_check_in() from public, anon;
grant execute on function public.my_check_in() to authenticated;

-- Once a month, for members with a confirmed email and at least one saved holding. Checking in twice changes nothing.
create or replace function public.check_in()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); r public.monthly_rewards; n int;
  m date := date_trunc('month', public.ny_today())::date;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in to check in.'; end if;
  select * into r from public.monthly_rewards where id = 'checkin';
  if r.id is null or not r.enabled then raise exception 'off' using errcode = 'P0001', hint = 'Check-ins are taking a break right now.'; end if;
  if not exists (select 1 from auth.users where id = me and email_confirmed_at is not null) then
    raise exception 'confirm' using errcode = 'P0001', hint = 'Confirm your email first, then check in.';
  end if;
  if not exists (select 1 from public.saved_portfolios where user_id = me and trades > 0) then
    raise exception 'empty' using errcode = 'P0001', hint = 'Add a holding first, then check in.';
  end if;
  perform pg_advisory_xact_lock(hashtext('folio-coins:' || me::text));
  insert into public.check_ins (user_id, month, coins) values (me, m, r.coins) on conflict do nothing;
  get diagnostics n = row_count;
  if n = 1 and r.coins > 0 then
    insert into public.coin_ledger (user_id, bucket, kind, amount, ref) values (me, 'promo', 'promo', r.coins, 'checkin_' || to_char(m, 'YYYY_MM')) on conflict do nothing;
  end if;
  return public.my_check_in() || jsonb_build_object('got', case when n = 1 then r.coins else 0 end);
end $$;
revoke execute on function public.check_in() from public, anon;
grant execute on function public.check_in() to authenticated;

-- What the Overview shows for the month, in one request.
create or replace function public.my_month()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when auth.uid() is not null then jsonb_build_object('prize', public.board_prize(), 'check', public.my_check_in()) end;
$$;
revoke execute on function public.my_month() from public, anon;
grant execute on function public.my_month() to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- The same as before, plus the leaderboard's gifts
-- ---------------------------------------------------------------------------------------------------
create or replace function public.my_gifts()
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then return null; end if;
  perform public.founding_grant(me);
  perform public.season_grant(me);
  perform public.steps_grant(me);
  perform public.board_grant(me);
  return coalesce((
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', g.id, 'kind', g.kind, 'theme', g.theme, 'season', s.name, 'note', g.note, 'at', g.created_at, 'ends', g.expires_at,
          'month', to_char(r.month, 'YYYY-MM'), 'place', r.place, 'total', b.total))
        || jsonb_build_object('parts', (
             select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', p.id, 'type', p.type, 'amount', p.amount, 'badge', p.badge, 'slot', p.slot, 'item', p.item, 'name', i.name,
               'done', nullif(p.accepted_at is not null, false))) order by p.id)
             from public.gift_parts p left join public.avatar_items i on i.slot = p.slot and i.id = p.item where p.gift_id = g.id))
      order by array_position('{launch,board,season,team,step}'::text[], g.kind), g.id)
    from public.gifts g
    left join public.avatar_seasons s on g.kind = 'season' and s.id = g.theme
    left join public.board_results r on g.kind = 'board' and r.user_id = g.user_id and g.campaign = 'board_' || to_char(r.month, 'YYYY_MM')
    left join public.board_months b on b.month = r.month
    where g.user_id = me and g.done_at is null and g.taken_back_at is null and (g.expires_at is null or g.expires_at > now())), '[]'::jsonb);
end $$;
revoke execute on function public.my_gifts() from public, anon;
grant execute on function public.my_gifts() to authenticated;

-- The first page, the sign-up window and the Coins guide also mention what a month can bring.
create or replace function public.founding_offer()
returns jsonb language sql stable security definer set search_path = public as $$
  with t as (select (now() at time zone 'America/New_York')::date as today),
  s as (
    select s.id, s.starts, g.coins, least(g.picks, cardinality(g.items)) as items,
      (make_date(extract(year from t.today)::int + case when s.starts > s.ends and to_char(t.today, 'MMDD')::int >= s.starts then 1 else 0 end, s.ends / 100, s.ends % 100) + 1)::timestamp
        at time zone 'America/New_York' as ends
    from public.season_gifts g join public.avatar_seasons s on s.id = g.season cross join t
    where g.enabled and public.avatar_season_open(s.id))
  select jsonb_build_object('open', now() < c.promo_ends, 'ends', c.promo_ends, 'coins', c.promo_coins,
    'season', (select jsonb_build_object('id', id, 'coins', coins, 'items', items) from s order by starts, id limit 1),
    'seasons', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'coins', coins, 'items', items, 'ends', ends) order by ends, id) from s), '[]'::jsonb),
    'board', (select jsonb_build_object('coins', m.coins, 'share', m.share) from public.monthly_rewards m where m.id = 'board' and m.enabled and m.coins > 0),
    'checkin', (select m.coins from public.monthly_rewards m where m.id = 'checkin' and m.enabled and m.coins > 0))
  from public.coin_settings c where c.id = 1;
$$;
revoke execute on function public.founding_offer() from public;
grant execute on function public.founding_offer() to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------
-- Admins
-- ---------------------------------------------------------------------------------------------------
create or replace function public.admin_monthly()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.need_admin();
  return (select jsonb_object_agg(r.id, jsonb_build_object('coins', r.coins, 'share', r.share, 'enabled', r.enabled, 'since', to_char(r.since, 'YYYY-MM')) || case r.id
      when 'board' then jsonb_build_object(
        'total', (select count(*) from public.board_standing()),
        'made', (select count(*) from public.gifts where kind = 'board'), 'opened', (select count(opened_at) from public.gifts where kind = 'board'),
        'months', coalesce((select jsonb_agg(jsonb_build_object('month', to_char(b.month, 'YYYY-MM'), 'total', b.total, 'winners', b.winners, 'coins', b.coins) order by b.month desc)
                            from (select * from public.board_months order by month desc limit 6) b), '[]'::jsonb))
      else jsonb_build_object('this_month', (select count(*) from public.check_ins where month = date_trunc('month', public.ny_today())::date), 'ever', (select count(*) from public.check_ins)) end)
    from public.monthly_rewards r);
end $$;
revoke execute on function public.admin_monthly() from public, anon;
grant execute on function public.admin_monthly() to authenticated;

-- A change counts for the month that's running, and every one after it.
create or replace function public.admin_monthly_set(p_id text, p_coins int default null, p_share int default null, p_enabled boolean default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.need_admin();
  if p_coins is not null and p_coins not between 0 and 10000 then raise exception 'bad_amount' using errcode = 'P0001', hint = 'Pick between 0 and 10,000 Coins.'; end if;
  if p_share is not null and (p_id <> 'board' or p_share not between 1 and 100) then raise exception 'bad_share' using errcode = 'P0001', hint = 'Pick between 1 and 100 percent.'; end if;
  update public.monthly_rewards set coins = coalesce(p_coins, coins), share = coalesce(p_share, share), enabled = coalesce(p_enabled, enabled) where id = p_id;
  if not found then raise exception 'unknown_reward' using errcode = 'P0001', hint = 'That reward doesn''t exist.'; end if;
end $$;
revoke execute on function public.admin_monthly_set(text, int, int, boolean) from public, anon;
grant execute on function public.admin_monthly_set(text, int, int, boolean) to authenticated;
