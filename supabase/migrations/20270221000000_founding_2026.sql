-- Founding 2026: everyone who joins before January 1, 2027 (midnight Pacific) gets a badge and some Coins, once their email is confirmed.
-- Run after 20270220000000_trade_posts.sql. Safe to run more than once.
--
--   * Launch Coins sit in their own ledger bucket, 'promo'. They never expire. They can be spent on Foo items or awarded, and they
--     stay in 'promo' when awarded on, so the cash-out code (which only reads 'earned') can never see them.
--   * Spending order: monthly Pro Coins first (they expire), then launch Coins, then Coins received from members.
--   * The date is when the account was created. Confirming the email later still counts.

alter table public.coin_settings add column if not exists promo_coins int not null default 300;
alter table public.coin_settings add column if not exists promo_ends timestamptz not null default '2027-01-01 00:00:00-08';
alter table public.coin_settings drop constraint if exists coin_settings_promo_coins_check;
alter table public.coin_settings add constraint coin_settings_promo_coins_check check (promo_coins between 0 and 100000);

alter table public.coin_ledger drop constraint if exists coin_ledger_bucket_check;
alter table public.coin_ledger add constraint coin_ledger_bucket_check check (bucket in ('gift', 'promo', 'earned'));
alter table public.coin_ledger drop constraint if exists coin_ledger_kind_check;
alter table public.coin_ledger add constraint coin_ledger_kind_check
  check (kind in ('stipend', 'promo', 'award_sent', 'award_received', 'cashout', 'refund', 'expire', 'adjust', 'item'));
create unique index if not exists coin_ledger_promo_once on public.coin_ledger (user_id, ref) where kind = 'promo';

-- One row per member per promotion. seen_at: when they were shown the welcome.
create table if not exists public.promo_grants (
  user_id     uuid not null references auth.users (id) on delete cascade,
  promo       text not null check (promo ~ '^[a-z0-9_]{2,40}$'),
  coins       int not null default 0,
  granted_at  timestamptz not null default now(),
  seen_at     timestamptz,
  primary key (user_id, promo)
);
alter table public.promo_grants enable row level security;
revoke all on public.promo_grants from anon, authenticated;
grant all on public.promo_grants to service_role;

-- Gives one member the badge and the Coins if they qualify and don't have them yet.
create or replace function public.founding_grant(uid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s public.coin_settings; n int;
begin
  if uid is null or exists (select 1 from public.promo_grants where user_id = uid and promo = 'founding_2026') then return; end if;
  select * into s from public.coin_settings where id = 1;
  if s.id is null or not exists (select 1 from auth.users u where u.id = uid and u.email_confirmed_at is not null and u.created_at < s.promo_ends) then return; end if;
  insert into public.promo_grants (user_id, promo, coins) values (uid, 'founding_2026', s.promo_coins) on conflict do nothing;
  get diagnostics n = row_count;
  if n = 0 then return; end if;   -- another request got here first
  insert into public.profile_badges (user_id, badge, level) values (uid, 'founding_xxvi', 1) on conflict do nothing;
  if s.promo_coins > 0 then
    insert into public.coin_ledger (user_id, bucket, kind, amount, ref) values (uid, 'promo', 'promo', s.promo_coins, 'founding_2026') on conflict do nothing;
  end if;
end $$;
revoke execute on function public.founding_grant(uuid) from public, anon, authenticated;

-- What the offer is, for the banner and the sign-up window.
create or replace function public.founding_offer()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('open', now() < promo_ends, 'ends', promo_ends, 'coins', promo_coins) from public.coin_settings where id = 1;
$$;
revoke execute on function public.founding_offer() from public;
grant execute on function public.founding_offer() to anon, authenticated, service_role;

-- The signed-in member's welcome: {coins} the first time, null once they've seen it (or if they don't qualify).
create or replace function public.founding_welcome()
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); c int;
begin
  if me is null then return null; end if;
  perform public.founding_grant(me);
  update public.promo_grants set seen_at = now() where user_id = me and promo = 'founding_2026' and seen_at is null returning coins into c;
  if c is null then return null; end if;
  return jsonb_build_object('coins', c);
end $$;
revoke execute on function public.founding_welcome() from public, anon;
grant execute on function public.founding_welcome() to authenticated;

-- "gift" is everything that can be spent or awarded but didn't come from another member: monthly Pro Coins plus launch Coins.
create or replace function public.coin_balances(uid uuid)
returns table (gift int, earned int, pending int)
language sql stable security definer set search_path = public as $$
  select coalesce(sum(amount) filter (where bucket = 'gift' or (bucket = 'promo' and available_at <= now())), 0)::int,
         coalesce(sum(amount) filter (where bucket = 'earned' and available_at <= now()), 0)::int,
         coalesce(sum(amount) filter (where bucket in ('earned', 'promo') and available_at > now()), 0)::int
  from public.coin_ledger where user_id = uid;
$$;

create or replace function public.coin_promo(uid uuid)
returns int language sql stable security definer set search_path = public as $$
  select coalesce(sum(amount), 0)::int from public.coin_ledger where user_id = uid and bucket = 'promo' and available_at <= now();
$$;
revoke execute on function public.coin_promo(uuid) from public, anon, authenticated;

-- Which bucket each Coin of a purchase or award comes from.
create or replace function public.coin_split(uid uuid, n int)
returns table (gift int, promo int, earned int)
language sql stable security definer set search_path = public as $$
  with b as (select greatest(0, x.gift - greatest(0, public.coin_promo(uid))) as g, greatest(0, public.coin_promo(uid)) as p from public.coin_balances(uid) x)
  select least(g, n), least(p, n - least(g, n)), greatest(0, n - g - p) from b;
$$;
revoke execute on function public.coin_split(uuid, int) from public, anon, authenticated;

create or replace function public.coin_grant_stipend(uid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  s public.coin_settings;
  m text := 'stipend:' || to_char(now() at time zone 'America/New_York', 'YYYY-MM');
  g int;
  keep int;
begin
  perform public.founding_grant(uid);
  select * into s from public.coin_settings where id = 1;
  if s.id is null or s.stipend <= 0 or uid is null then return; end if;
  if not exists (select 1 from public.profiles where id = uid and plan = 'pro') then return; end if;
  if exists (select 1 from public.coin_ledger where user_id = uid and kind = 'stipend' and ref = m) then return; end if;
  perform pg_advisory_xact_lock(hashtext('folio-coins:' || uid::text));
  if exists (select 1 from public.coin_ledger where user_id = uid and kind = 'stipend' and ref = m) then return; end if;
  select coalesce(sum(amount), 0) into g from public.coin_ledger where user_id = uid and bucket = 'gift';  -- launch Coins never expire
  keep := s.stipend * s.rollover_months;
  if g > keep then
    insert into public.coin_ledger (user_id, bucket, kind, amount, ref) values (uid, 'gift', 'expire', keep - g, 'rollover');
  end if;
  insert into public.coin_ledger (user_id, bucket, kind, amount, ref) values (uid, 'gift', 'stipend', s.stipend, m)
  on conflict do nothing;
end $$;

create or replace function public.my_coins()
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then return null; end if;
  perform public.coin_grant_stipend(me);
  return (
    select jsonb_build_object(
      'gift', b.gift, 'earned', b.earned, 'pending', b.pending, 'promo', public.coin_promo(me),
      'next_release', (select min(available_at) from public.coin_ledger where user_id = me and bucket in ('earned', 'promo') and available_at > now()),
      'received', (select coalesce(sum(amount), 0) from public.coin_ledger where user_id = me and kind = 'award_received'),
      'given', (select coalesce(-sum(amount), 0) from public.coin_ledger where user_id = me and kind = 'award_sent'),
      'given_month', (select coalesce(sum(amount), 0) from public.coin_awards where giver = me and created_at >= public.coin_month_start()),
      'settings', public.coin_public_settings(),
      'checks', public.coin_cashout_checks(me),
      'connect', (select jsonb_build_object('payouts_enabled', payouts_enabled, 'details_submitted', details_submitted, 'country', country)
                  from public.connect_accounts where user_id = me),
      'recent', coalesce((select jsonb_agg(x.r order by x.at desc) from (
                  select jsonb_build_object('kind', l.kind, 'bucket', l.bucket, 'amount', l.amount, 'at', l.created_at,
                                            'available_at', l.available_at, 'ref', l.ref, 'who', o.username) as r, l.created_at as at
                  from public.coin_ledger l left join public.profiles o on o.id = l.other
                  where l.user_id = me order by l.created_at desc, l.id desc limit 30) x), '[]'::jsonb),
      'cashouts', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'coins', coins, 'net_cents', net_cents, 'fee_cents', fee_cents,
                                                                'status', status, 'error', error, 'at', created_at) order by created_at desc)
                            from (select * from public.coin_cashouts where user_id = me order by created_at desc limit 10) c), '[]'::jsonb))
    from public.coin_balances(me) b);
end $$;

create or replace function public.coin_award(name text, target text, amount int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  them uuid;
  t text := btrim(coalesce(target, ''));
  s public.coin_settings;
  ok boolean;
  g int; e int;
  from_gift int; from_promo int; from_earned int;
  given int;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in to award Coins.'; end if;
  select * into s from public.coin_settings where id = 1;
  if not coalesce(s.awards_enabled, false) then raise exception 'off' using errcode = 'P0001', hint = 'Coin awards are paused right now.'; end if;
  if amount is null or not (amount = any (s.sizes)) then raise exception 'bad_amount' using errcode = 'P0001', hint = 'Pick one of the award sizes.'; end if;
  if t !~ '^([pc]:[0-9]{1,18}|f:[0-9]{4}-[0-9]{2}-[0-9]{2})$' then
    raise exception 'bad_target' using errcode = 'P0001', hint = 'That can''t be awarded.';
  end if;
  if not exists (select 1 from public.profiles where id = me and username is not null) then
    raise exception 'username' using errcode = 'P0001', hint = 'Pick a username first.';
  end if;
  select id into them from public.profiles where username = lower(btrim(coalesce(name, ''))) and (is_public or left(t, 2) = 'c:');
  if them is null then raise exception 'not_found' using errcode = 'P0001', hint = 'That profile is private or doesn''t exist.'; end if;
  if them = me then raise exception 'self' using errcode = 'P0001', hint = 'You can''t award yourself.'; end if;
  if left(t, 2) = 'p:' then
    select exists (select 1 from public.profile_activity a where a.id = substr(t, 3)::bigint and a.user_id = them
                     and public.post_items(a) is not null) into ok;
  elsif left(t, 2) = 'c:' then
    select exists (select 1 from public.post_comments c join public.profile_activity a on a.id = c.post_id
                   where c.id = substr(t, 3)::bigint and c.author = them and c.removed_by is null and public.post_items(a) is not null) into ok;
  else
    select exists (select 1 from public.profile_filings f join public.profile_showcase sc on sc.user_id = f.user_id
                   where f.user_id = them and f.period = substr(t, 3)::date and sc.enabled and sc.holdings <> 'none') into ok;
  end if;
  if not ok then raise exception 'not_found' using errcode = 'P0001', hint = 'That post isn''t shared anymore.'; end if;

  perform public.coin_grant_stipend(me);
  perform pg_advisory_xact_lock(hashtext('folio-coins:' || me::text));

  if (select count(*) from public.coin_awards where giver = me and created_at > now() - interval '1 day') >= s.daily_awards then
    raise exception 'award_limit' using errcode = 'P0001', hint = format('That''s %s awards today. Try again tomorrow.', s.daily_awards);
  end if;
  select coalesce(sum(a.amount), 0) into given from public.coin_awards a
  where a.giver = me and a.recipient = them and a.created_at >= public.coin_month_start();
  if given + amount > s.pair_cap then
    raise exception 'pair_cap' using errcode = 'P0001',
      hint = format('You can give one member up to %s Coins a month. %s left for them this month.', s.pair_cap, greatest(s.pair_cap - given, 0));
  end if;
  select b.gift, b.earned into g, e from public.coin_balances(me) b;
  if g + e < amount then
    raise exception 'balance' using errcode = 'P0001',
      hint = case when g + e = 0 then 'You have no Coins to give. Pro members get Coins every month.' else format('You have %s Coins to give.', g + e) end;
  end if;

  select x.gift, x.promo, x.earned into from_gift, from_promo, from_earned from public.coin_split(me, amount) x;
  insert into public.coin_awards (giver, recipient, target, amount) values (me, them, t, amount);
  if from_gift > 0 then
    insert into public.coin_ledger (user_id, bucket, kind, amount, other, ref) values (me, 'gift', 'award_sent', -from_gift, them, t);
  end if;
  if from_promo > 0 then
    insert into public.coin_ledger (user_id, bucket, kind, amount, other, ref) values (me, 'promo', 'award_sent', -from_promo, them, t);
  end if;
  if from_earned > 0 then
    insert into public.coin_ledger (user_id, bucket, kind, amount, other, ref) values (me, 'earned', 'award_sent', -from_earned, them, t);
  end if;
  -- Launch Coins stay launch Coins when they change hands.
  insert into public.coin_ledger (user_id, bucket, kind, amount, other, ref, available_at)
  select them, v.bucket, 'award_received', v.n, me, t, now() + make_interval(days => s.hold_days)
  from (values ('promo', from_promo), ('earned', amount - from_promo)) v (bucket, n) where v.n > 0;

  return jsonb_build_object('target', t, 'amount', amount,
    'coins', (select coalesce(sum(a.amount), 0) from public.coin_awards a where a.recipient = them and a.target = t),
    'awards', (select count(*) from public.coin_awards a where a.recipient = them and a.target = t),
    'balance', (select b.gift + b.earned from public.coin_balances(me) b));
end $$;

create or replace function public.buy_avatar_item(p_slot text, p_item text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  it public.avatar_items;
  g int; e int; from_gift int; from_promo int; from_earned int;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in to buy items.'; end if;
  select * into it from public.avatar_items where slot = p_slot and id = p_item;
  if it.id is null or it.unlock <> 'coins' then raise exception 'not_for_sale' using errcode = 'P0001', hint = 'That item isn''t sold for Coins.'; end if;
  perform public.coin_grant_stipend(me);
  perform pg_advisory_xact_lock(hashtext('folio-coins:' || me::text));
  if exists (select 1 from public.avatar_owned where user_id = me and slot = it.slot and item = it.id) then
    raise exception 'owned' using errcode = 'P0001', hint = 'You already own that.';
  end if;
  select b.gift, b.earned into g, e from public.coin_balances(me) b;
  g := greatest(g, 0); e := greatest(e, 0);
  if g + e < it.need then
    raise exception 'balance' using errcode = 'P0001', hint = format('%s costs %s Coins. You have %s.', it.name, it.need, g + e);
  end if;
  select x.gift, x.promo, x.earned into from_gift, from_promo, from_earned from public.coin_split(me, it.need) x;
  insert into public.avatar_owned (user_id, slot, item, price) values (me, it.slot, it.id, it.need);
  if from_gift > 0 then
    insert into public.coin_ledger (user_id, bucket, kind, amount, ref) values (me, 'gift', 'item', -from_gift, it.slot || ':' || it.id);
  end if;
  if from_promo > 0 then
    insert into public.coin_ledger (user_id, bucket, kind, amount, ref) values (me, 'promo', 'item', -from_promo, it.slot || ':' || it.id);
  end if;
  if from_earned > 0 then
    insert into public.coin_ledger (user_id, bucket, kind, amount, ref) values (me, 'earned', 'item', -from_earned, it.slot || ':' || it.id);
  end if;
  return jsonb_build_object('item', it.slot || ':' || it.id, 'coins', g + e - it.need);
end $$;

create or replace function public.refresh_my_badges()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  st jsonb;
  ups jsonb;
begin
  if uid is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform founding_grant(uid);
  st := badge_status(uid);
  with want as (
    select k badge, (v ->> 'level')::int lvl from jsonb_each(st) e(k, v)
    where k <> 'bug_hunter' and (v ->> 'level')::int > 0
  ),
  prev as (select b.badge, b.level from profile_badges b where b.user_id = uid),
  ins as (
    insert into profile_badges (user_id, badge, level)
    select uid, w.badge, least(w.lvl, 99) from want w
    on conflict (user_id, badge) do update set level = excluded.level, updated_at = now()
      where profile_badges.level < excluded.level
    returning badge, level
  )
  select coalesce(jsonb_agg(jsonb_build_object('badge', i.badge, 'level', i.level, 'from', coalesce(p.level, 0))), '[]'::jsonb)
    into ups from ins i left join prev p on p.badge = i.badge;
  return jsonb_build_object('earned', badge_map(uid), 'progress', st, 'new', ups);
end $$;

create or replace function public.admin_coin_settings(patch jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare cur jsonb;
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then
    raise exception 'admins only' using errcode = '42501';
  end if;
  select to_jsonb(s) into cur from coin_settings s where id = 1;
  update coin_settings s set
    awards_enabled  = coalesce((patch ->> 'awards_enabled')::boolean, s.awards_enabled),
    cashout_enabled = coalesce((patch ->> 'cashout_enabled')::boolean, s.cashout_enabled),
    stipend         = coalesce((patch ->> 'stipend')::int, s.stipend),
    rollover_months = coalesce((patch ->> 'rollover_months')::int, s.rollover_months),
    sizes           = coalesce((select array_agg(v::int order by v::int) from jsonb_array_elements_text(patch -> 'sizes') v where v::int > 0), s.sizes),
    pair_cap        = coalesce((patch ->> 'pair_cap')::int, s.pair_cap),
    daily_awards    = coalesce((patch ->> 'daily_awards')::int, s.daily_awards),
    hold_days       = coalesce((patch ->> 'hold_days')::int, s.hold_days),
    min_cashout     = coalesce((patch ->> 'min_cashout')::int, s.min_cashout),
    fee_pct         = coalesce((patch ->> 'fee_pct')::numeric, s.fee_pct),
    min_age_days    = coalesce((patch ->> 'min_age_days')::int, s.min_age_days),
    require_pro     = coalesce((patch ->> 'require_pro')::boolean, s.require_pro),
    cred_min        = case when patch ? 'cred_min' then (patch ->> 'cred_min')::int else s.cred_min end,
    cred_top        = case when patch ? 'cred_top' then (patch ->> 'cred_top')::numeric else s.cred_top end,
    promo_coins     = coalesce((patch ->> 'promo_coins')::int, s.promo_coins),
    updated_at      = now()
  where id = 1;
  return (select to_jsonb(s) - 'id' from coin_settings s where id = 1);
end $$;

create or replace function public.admin_coin_stats()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'settings', (select to_jsonb(s) - 'id' from coin_settings s where id = 1),
    'gift', (select coalesce(sum(amount), 0) from coin_ledger where bucket = 'gift'),
    'promo', (select coalesce(sum(amount), 0) from coin_ledger where bucket = 'promo'),
    'founding', (select count(*) from promo_grants where promo = 'founding_2026'),
    'earned', (select coalesce(sum(amount), 0) from coin_ledger where bucket = 'earned' and available_at <= now()),
    'pending', (select coalesce(sum(amount), 0) from coin_ledger where bucket = 'earned' and available_at > now()),
    'stipends_month', (select coalesce(sum(amount), 0) from coin_ledger where kind = 'stipend' and created_at >= coin_month_start()),
    'awards_30d', (select count(*) from coin_awards where created_at > now() - interval '30 days'),
    'coins_30d', (select coalesce(sum(amount), 0) from coin_awards where created_at > now() - interval '30 days'),
    'givers_30d', (select count(distinct giver) from coin_awards where created_at > now() - interval '30 days'),
    'paid_cents', (select coalesce(sum(net_cents), 0) from coin_cashouts where status = 'paid'),
    'fees_cents', (select coalesce(sum(fee_cents), 0) from coin_cashouts where status = 'paid'),
    'connect', (select jsonb_build_object('accounts', count(*), 'payouts', count(*) filter (where payouts_enabled)) from connect_accounts),
    'ready', (select count(*) from (select l.user_id from coin_ledger l where l.bucket = 'earned' group by l.user_id
                                    having sum(l.amount) filter (where l.available_at <= now()) > 0) u
              where (coin_cashout_checks(u.user_id) ->> 'ok')::boolean),
    'top', coalesce((select jsonb_agg(x order by (x ->> 'received')::int desc) from (
              select jsonb_build_object('username', p.username, 'display_name', p.display_name, 'pro', p.plan = 'pro',
                       'received', sum(a.amount), 'awards', count(*)) as x
              from coin_awards a join profiles p on p.id = a.recipient
              where a.created_at > now() - interval '30 days'
              group by p.id order by sum(a.amount) desc limit 10) t), '[]'::jsonb),
    'cashouts', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'username', p.username, 'coins', c.coins,
                                   'net_cents', c.net_cents, 'fee_cents', c.fee_cents, 'status', c.status, 'error', c.error,
                                   'transfer', c.stripe_transfer_id, 'at', c.created_at) order by c.created_at desc)
                          from (select * from coin_cashouts order by created_at desc limit 20) c
                          left join profiles p on p.id = c.user_id), '[]'::jsonb));
end $$;

-- Everyone who is already here gets it now.
do $$ declare u record; begin
  for u in select id from auth.users where email_confirmed_at is not null loop perform public.founding_grant(u.id); end loop;
end $$;
