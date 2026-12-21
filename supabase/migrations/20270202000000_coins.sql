-- Coins: awards members give each other, which can be cashed out through Stripe Connect.
-- Run after 20270201000000_cred_history.sql. Safe to run more than once.
--
-- How Coins work (every number lives in coin_settings, which admins change in Studio):
--   * 100 Coins = $1 (coin_cents = 1).
--   * Pro members get a stipend each month (300). Unused stipend rolls over one month, then expires.
--   * Members award Coins on activity posts and quarterly reports, in fixed sizes (25 / 100 / 300).
--   * Two buckets per member:
--       gift   = stipend. Can only be given away, never cashed out.
--       earned = Coins received from others. Can be given away, or cashed out once the hold (30 days) is over.
--   * A member can give one other member at most 600 Coins a calendar month (Eastern time), and make 50 awards a day.
--   * Receiving Coins never adds Cred.
--   * Cash-out needs: cash-out switched on, active Pro, an account over a week old, 30-day Cred over the bar,
--     a Stripe account that can receive payouts (Stripe checks identity), and at least 2,500 earned Coins ($25).
--     Folio keeps a 20% fee. The money moves as a Stripe transfer from Folio's balance (edge function: coins).
--   * The Cred bar grows with Folio: under 5,000 members 40+ and the top 10% of members earning Cred;
--     under 50,000 100+ and the top 5%; after that 250+ and the top 2%. Admins can override it.
--
-- Nothing here is readable or writable from the browser directly: everything goes through the functions below.

-- ---------------------------------------------------------------------------------------------------
-- Settings (one row)
-- ---------------------------------------------------------------------------------------------------
create table if not exists public.coin_settings (
  id               int primary key default 1 check (id = 1),
  awards_enabled   boolean not null default true,
  cashout_enabled  boolean not null default false,   -- start with gift-only awards; switch on in Studio
  stipend          int not null default 300 check (stipend between 0 and 100000),
  rollover_months  int not null default 1 check (rollover_months between 0 and 12),
  sizes            int[] not null default '{25,100,300}',
  pair_cap         int not null default 600 check (pair_cap between 0 and 1000000),
  daily_awards     int not null default 50 check (daily_awards between 0 and 10000),
  hold_days        int not null default 30 check (hold_days between 0 and 365),
  min_cashout      int not null default 2500 check (min_cashout between 100 and 10000000),
  fee_pct          numeric not null default 20 check (fee_pct between 0 and 90),
  coin_cents       numeric not null default 1 check (coin_cents > 0 and coin_cents <= 100),
  min_age_days     int not null default 7 check (min_age_days between 0 and 3650),
  require_pro      boolean not null default true,
  cred_min         int check (cred_min is null or cred_min >= 0),             -- null: the growing bar above
  cred_top         numeric check (cred_top is null or (cred_top > 0 and cred_top <= 1)),
  updated_at       timestamptz not null default now()
);
insert into public.coin_settings (id) values (1) on conflict (id) do nothing;
alter table public.coin_settings enable row level security;
revoke all on public.coin_settings from anon, authenticated;
grant all on public.coin_settings to service_role;

-- ---------------------------------------------------------------------------------------------------
-- Ledger: every Coin that moves. A balance is a sum of rows.
-- ---------------------------------------------------------------------------------------------------
create table if not exists public.coin_ledger (
  id            bigint generated always as identity primary key,
  user_id       uuid not null references auth.users (id) on delete cascade,
  bucket        text not null check (bucket in ('gift', 'earned')),
  kind          text not null check (kind in ('stipend', 'award_sent', 'award_received', 'cashout', 'refund', 'expire', 'adjust')),
  amount        int not null check (amount <> 0),
  available_at  timestamptz not null default now(),   -- received Coins can be cashed out from here on
  other         uuid references auth.users (id) on delete set null,   -- the other member of an award
  ref           text,                                 -- award target, 'stipend:yyyy-mm', 'cashout:<id>' or a reason
  created_at    timestamptz not null default now()
);
create index if not exists coin_ledger_user_idx on public.coin_ledger (user_id, bucket, available_at);
create unique index if not exists coin_ledger_stipend_once on public.coin_ledger (user_id, ref) where kind = 'stipend';
alter table public.coin_ledger enable row level security;
revoke all on public.coin_ledger from anon, authenticated;
grant all on public.coin_ledger to service_role;

create table if not exists public.coin_awards (
  id          bigint generated always as identity primary key,
  giver       uuid not null references auth.users (id) on delete cascade,
  recipient   uuid not null references auth.users (id) on delete cascade,
  target      text not null check (target ~ '^(p:[0-9]{1,18}|f:[0-9]{4}-[0-9]{2}-[0-9]{2})$'),
  amount      int not null check (amount > 0),
  created_at  timestamptz not null default now(),
  check (giver <> recipient)
);
create index if not exists coin_awards_target_idx on public.coin_awards (recipient, target);
create index if not exists coin_awards_giver_idx on public.coin_awards (giver, created_at);
alter table public.coin_awards enable row level security;
revoke all on public.coin_awards from anon, authenticated;
grant all on public.coin_awards to service_role;

-- Stripe Connect (Express) accounts. Only the edge functions read and write these.
create table if not exists public.connect_accounts (
  user_id            uuid primary key references auth.users (id) on delete cascade,
  stripe_account_id  text not null unique,
  payouts_enabled    boolean not null default false,
  details_submitted  boolean not null default false,
  country            text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
alter table public.connect_accounts enable row level security;
revoke all on public.connect_accounts from anon, authenticated;
grant all on public.connect_accounts to service_role;

create table if not exists public.coin_cashouts (
  id                  bigint generated always as identity primary key,
  user_id             uuid not null references auth.users (id) on delete cascade,
  coins               int not null check (coins > 0),
  gross_cents         int not null,
  fee_cents           int not null,
  net_cents           int not null check (net_cents > 0),
  stripe_account_id   text not null,
  status              text not null default 'pending' check (status in ('pending', 'paid', 'failed')),
  stripe_transfer_id  text,
  error               text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index if not exists coin_cashouts_user_idx on public.coin_cashouts (user_id, created_at desc);
alter table public.coin_cashouts enable row level security;
revoke all on public.coin_cashouts from anon, authenticated;
grant all on public.coin_cashouts to service_role;

-- ---------------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------------
create or replace function public.coin_month_start()
returns timestamptz language sql stable as $$
  select (date_trunc('month', now() at time zone 'America/New_York')) at time zone 'America/New_York';
$$;

create or replace function public.coin_balances(uid uuid)
returns table (gift int, earned int, pending int)
language sql stable security definer set search_path = public as $$
  select coalesce(sum(amount) filter (where bucket = 'gift'), 0)::int,
         coalesce(sum(amount) filter (where bucket = 'earned' and available_at <= now()), 0)::int,
         coalesce(sum(amount) filter (where bucket = 'earned' and available_at > now()), 0)::int
  from public.coin_ledger where user_id = uid;
$$;
revoke execute on function public.coin_balances(uuid) from public, anon, authenticated;

-- This month's stipend for a Pro member, once. Unused stipend over rollover_months' worth expires first.
create or replace function public.coin_grant_stipend(uid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  s public.coin_settings;
  m text := 'stipend:' || to_char(now() at time zone 'America/New_York', 'YYYY-MM');
  g int;
  keep int;
begin
  select * into s from public.coin_settings where id = 1;
  if s.id is null or s.stipend <= 0 or uid is null then return; end if;
  if not exists (select 1 from public.profiles where id = uid and plan = 'pro') then return; end if;
  if exists (select 1 from public.coin_ledger where user_id = uid and kind = 'stipend' and ref = m) then return; end if;
  perform pg_advisory_xact_lock(hashtext('folio-coins:' || uid::text));
  if exists (select 1 from public.coin_ledger where user_id = uid and kind = 'stipend' and ref = m) then return; end if;
  select b.gift into g from public.coin_balances(uid) b;
  keep := s.stipend * s.rollover_months;
  if g > keep then
    insert into public.coin_ledger (user_id, bucket, kind, amount, ref) values (uid, 'gift', 'expire', keep - g, 'rollover');
  end if;
  insert into public.coin_ledger (user_id, bucket, kind, amount, ref) values (uid, 'gift', 'stipend', s.stipend, m)
  on conflict do nothing;
end $$;
revoke execute on function public.coin_grant_stipend(uuid) from public, anon, authenticated;

-- The 30-day Cred a member needs to cash out right now, and where they stand.
create or replace function public.coin_cred_bar(uid uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  with s as (select * from public.coin_settings where id = 1),
       n as (select count(*)::int as members from public.profiles where username is not null),
       bar as (
         select coalesce(s.cred_min, case when n.members < 5000 then 40 when n.members < 50000 then 100 else 250 end) as min,
                coalesce(s.cred_top, case when n.members < 5000 then 0.10 when n.members < 50000 then 0.05 else 0.02 end) as top,
                n.members
         from s, n
       ),
       b as (select * from public.cred_board()),
       me as (select * from b where b.user_id = uid),
       act as (select coalesce(max(active), 0) as active from b)
  select jsonb_build_object(
    'min', bar.min, 'top', bar.top, 'members', bar.members,
    'month', coalesce((select month from me), 0),
    'rank', (select month_rank from me),
    'active', (select active from act),
    'ok', coalesce((select me.month >= bar.min and me.month_rank <= greatest(1, ceil((select active from act) * bar.top)) from me), false))
  from bar;
$$;
revoke execute on function public.coin_cred_bar(uuid) from public, anon, authenticated;

-- Everything cash-out needs, one check each. 'ok' when all pass.
create or replace function public.coin_cashout_checks(uid uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  with s as (select * from public.coin_settings where id = 1),
       p as (select * from public.profiles where id = uid),
       bal as (select * from public.coin_balances(uid)),
       bar as (select public.coin_cred_bar(uid) as j),
       c as (select * from public.connect_accounts where user_id = uid),
       x as (
         select s.cashout_enabled as enabled,
                (not s.require_pro or coalesce((select plan = 'pro' from p), false)) as pro,
                coalesce((select created_at <= now() - make_interval(days => s.min_age_days) from p), false) as age,
                ((select j from bar) ->> 'ok')::boolean as cred,
                coalesce((select payouts_enabled from c), false) as payouts,
                (select earned from bal) >= s.min_cashout as amount,
                not exists (select 1 from public.coin_cashouts where user_id = uid and status = 'pending') as idle,
                s.min_age_days,
                (select created_at + make_interval(days => s.min_age_days) from p) as age_ok_at
         from s
       )
  select jsonb_build_object(
    'enabled', enabled, 'pro', pro, 'age', age, 'cred', cred, 'payouts', payouts, 'amount', amount, 'idle', idle,
    'ok', enabled and pro and age and cred and payouts and amount and idle,
    'age_ok_at', age_ok_at, 'bar', (select j from bar))
  from x;
$$;
revoke execute on function public.coin_cashout_checks(uuid) from public, anon, authenticated;

-- The settings members may see.
create or replace function public.coin_public_settings()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('awards_enabled', awards_enabled, 'cashout_enabled', cashout_enabled, 'stipend', stipend,
    'rollover_months', rollover_months, 'sizes', to_jsonb(sizes), 'pair_cap', pair_cap, 'hold_days', hold_days,
    'min_cashout', min_cashout, 'fee_pct', fee_pct, 'coin_cents', coin_cents, 'min_age_days', min_age_days, 'require_pro', require_pro)
  from public.coin_settings where id = 1;
$$;
revoke execute on function public.coin_public_settings() from public;
grant execute on function public.coin_public_settings() to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------
-- Members
-- ---------------------------------------------------------------------------------------------------
-- Your wallet: balances, what cash-out still needs, Stripe status and recent history. Grants this month's stipend.
create or replace function public.my_coins()
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then return null; end if;
  perform public.coin_grant_stipend(me);
  return (
    select jsonb_build_object(
      'gift', b.gift, 'earned', b.earned, 'pending', b.pending,
      'next_release', (select min(available_at) from public.coin_ledger where user_id = me and bucket = 'earned' and available_at > now()),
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
revoke execute on function public.my_coins() from public, anon;
grant execute on function public.my_coins() to authenticated;

-- Award Coins on a post ('p:<id>') or quarterly report ('f:<yyyy-mm-dd>'). Stipend Coins go first.
create or replace function public.coin_award(name text, target text, amount int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  them uuid;
  t text := btrim(coalesce(target, ''));
  s public.coin_settings;
  ok boolean;
  g int; e int;
  from_gift int;
  given int;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in to award Coins.'; end if;
  select * into s from public.coin_settings where id = 1;
  if not coalesce(s.awards_enabled, false) then raise exception 'off' using errcode = 'P0001', hint = 'Coin awards are paused right now.'; end if;
  if amount is null or not (amount = any (s.sizes)) then raise exception 'bad_amount' using errcode = 'P0001', hint = 'Pick one of the award sizes.'; end if;
  if t !~ '^(p:[0-9]{1,18}|f:[0-9]{4}-[0-9]{2}-[0-9]{2})$' then
    raise exception 'bad_target' using errcode = 'P0001', hint = 'That can''t be awarded.';
  end if;
  if not exists (select 1 from public.profiles where id = me and username is not null) then
    raise exception 'username' using errcode = 'P0001', hint = 'Pick a username first.';
  end if;
  select id into them from public.profiles where username = lower(btrim(coalesce(name, ''))) and is_public;
  if them is null then raise exception 'not_found' using errcode = 'P0001', hint = 'That profile is private or doesn''t exist.'; end if;
  if them = me then raise exception 'self' using errcode = 'P0001', hint = 'You can''t award your own posts.'; end if;
  if left(t, 2) = 'p:' then
    select exists (select 1 from public.profile_activity a where a.id = substr(t, 3)::bigint and a.user_id = them)
           and public.activity_visible(them) into ok;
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

  from_gift := least(g, amount);
  insert into public.coin_awards (giver, recipient, target, amount) values (me, them, t, amount);
  if from_gift > 0 then
    insert into public.coin_ledger (user_id, bucket, kind, amount, other, ref) values (me, 'gift', 'award_sent', -from_gift, them, t);
  end if;
  if amount > from_gift then
    insert into public.coin_ledger (user_id, bucket, kind, amount, other, ref) values (me, 'earned', 'award_sent', -(amount - from_gift), them, t);
  end if;
  insert into public.coin_ledger (user_id, bucket, kind, amount, other, ref, available_at)
  values (them, 'earned', 'award_received', amount, me, t, now() + make_interval(days => s.hold_days));

  return jsonb_build_object('target', t, 'amount', amount,
    'coins', (select coalesce(sum(a.amount), 0) from public.coin_awards a where a.recipient = them and a.target = t),
    'awards', (select count(*) from public.coin_awards a where a.recipient = them and a.target = t),
    'balance', (select b.gift + b.earned from public.coin_balances(me) b));
end $$;
revoke execute on function public.coin_award(text, text, int) from public, anon;
grant execute on function public.coin_award(text, text, int) to authenticated;

-- Upvote counts now carry Coin awards too: [{"u", "t", "count", "mine", "coins", "awards"}].
create or replace function public.cred_vote_counts(items jsonb)
returns jsonb language sql stable security definer set search_path = public as $$
  with i as (
    select distinct lower(btrim(x ->> 'u')) as u, btrim(x ->> 't') as t
    from jsonb_array_elements(case when jsonb_typeof(items) = 'array' then items else '[]'::jsonb end) with ordinality q(x, n)
    where n <= 100
  )
  select coalesce(jsonb_agg(jsonb_build_object('u', i.u, 't', i.t,
           'count', (select count(*) from public.cred_votes v where v.author = p.id and v.target = i.t),
           'mine', auth.uid() is not null and exists (select 1 from public.cred_votes v where v.author = p.id and v.target = i.t and v.voter = auth.uid()),
           'coins', (select coalesce(sum(a.amount), 0) from public.coin_awards a where a.recipient = p.id and a.target = i.t),
           'awards', (select count(*) from public.coin_awards a where a.recipient = p.id and a.target = i.t))), '[]'::jsonb)
  from i join public.profiles p on p.username = i.u and (p.is_public or p.id = auth.uid());
$$;
revoke execute on function public.cred_vote_counts(jsonb) from public;
grant execute on function public.cred_vote_counts(jsonb) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------
-- Stripe side (service role only, called by the coins and stripe-webhook edge functions)
-- ---------------------------------------------------------------------------------------------------
-- Saves a member's Connect account, by member (p_user) or, from webhooks, by account id.
create or replace function public.coin_connect_save(p_user uuid, p_account text, p_payouts boolean, p_details boolean, p_country text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_user is not null then
    insert into public.connect_accounts (user_id, stripe_account_id, payouts_enabled, details_submitted, country)
    values (p_user, p_account, coalesce(p_payouts, false), coalesce(p_details, false), p_country)
    on conflict (user_id) do update set stripe_account_id = excluded.stripe_account_id, payouts_enabled = excluded.payouts_enabled,
      details_submitted = excluded.details_submitted, country = coalesce(excluded.country, connect_accounts.country), updated_at = now();
  else
    update public.connect_accounts set payouts_enabled = coalesce(p_payouts, false), details_submitted = coalesce(p_details, false),
      country = coalesce(p_country, country), updated_at = now()
    where stripe_account_id = p_account;
  end if;
end $$;
revoke execute on function public.coin_connect_save(uuid, text, boolean, boolean, text) from public, anon, authenticated;
grant execute on function public.coin_connect_save(uuid, text, boolean, boolean, text) to service_role;

-- Starts a cash-out: checks everything again, takes the Coins out and records it as pending.
-- p_coins null cashes out all earned Coins that are past the hold.
create or replace function public.coin_cashout_begin(p_user uuid, p_coins int default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.coin_settings;
  chk jsonb;
  e int;
  n int;
  gross int; fee int;
  acct text;
  cid bigint;
begin
  perform pg_advisory_xact_lock(hashtext('folio-coins:' || p_user::text));
  select * into s from public.coin_settings where id = 1;
  chk := public.coin_cashout_checks(p_user);
  if not (chk ->> 'enabled')::boolean then raise exception 'off' using errcode = 'P0001', hint = 'Cash-out isn''t open yet.'; end if;
  if not (chk ->> 'pro')::boolean then raise exception 'pro' using errcode = 'P0001', hint = 'Cash-out is for Pro members.'; end if;
  if not (chk ->> 'age')::boolean then raise exception 'age' using errcode = 'P0001', hint = format('Your account needs to be over %s days old.', s.min_age_days); end if;
  if not (chk ->> 'cred')::boolean then raise exception 'cred' using errcode = 'P0001', hint = 'Your 30-day Cred isn''t over the cash-out bar yet.'; end if;
  if not (chk ->> 'payouts')::boolean then raise exception 'payouts' using errcode = 'P0001', hint = 'Finish setting up payouts with Stripe first.'; end if;
  if not (chk ->> 'idle')::boolean then raise exception 'busy' using errcode = 'P0001', hint = 'A cash-out is already on its way.'; end if;
  select b.earned into e from public.coin_balances(p_user) b;
  n := coalesce(p_coins, e);
  if n < s.min_cashout then raise exception 'amount' using errcode = 'P0001', hint = format('You can cash out from %s Coins.', s.min_cashout); end if;
  if n > e then raise exception 'amount' using errcode = 'P0001', hint = format('You have %s Coins ready to cash out.', e); end if;
  gross := floor(n * s.coin_cents)::int;
  fee := round(gross * s.fee_pct / 100)::int;
  select stripe_account_id into acct from public.connect_accounts where user_id = p_user;
  insert into public.coin_cashouts (user_id, coins, gross_cents, fee_cents, net_cents, stripe_account_id)
  values (p_user, n, gross, fee, gross - fee, acct) returning id into cid;
  insert into public.coin_ledger (user_id, bucket, kind, amount, ref) values (p_user, 'earned', 'cashout', -n, 'cashout:' || cid);
  return jsonb_build_object('id', cid, 'coins', n, 'gross_cents', gross, 'fee_cents', fee, 'net_cents', gross - fee, 'account', acct);
end $$;
revoke execute on function public.coin_cashout_begin(uuid, int) from public, anon, authenticated;
grant execute on function public.coin_cashout_begin(uuid, int) to service_role;

-- Ends a pending cash-out: paid with the Stripe transfer id, or failed (the Coins go back). Safe to call twice.
create or replace function public.coin_cashout_finish(p_id bigint, p_transfer text, p_error text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.coin_cashouts;
begin
  select * into c from public.coin_cashouts where id = p_id for update;
  if c.id is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  if c.status = 'pending' then
    if p_transfer is not null then
      update public.coin_cashouts set status = 'paid', stripe_transfer_id = p_transfer, updated_at = now() where id = p_id;
    else
      update public.coin_cashouts set status = 'failed', error = left(coalesce(p_error, 'Transfer failed'), 300), updated_at = now() where id = p_id;
      insert into public.coin_ledger (user_id, bucket, kind, amount, ref) values (c.user_id, 'earned', 'refund', c.coins, 'cashout:' || c.id);
    end if;
  end if;
  return (select jsonb_build_object('id', id, 'status', status, 'coins', coins, 'net_cents', net_cents) from public.coin_cashouts where id = p_id);
end $$;
revoke execute on function public.coin_cashout_finish(bigint, text, text) from public, anon, authenticated;
grant execute on function public.coin_cashout_finish(bigint, text, text) to service_role;

-- ---------------------------------------------------------------------------------------------------
-- Admins (Studio)
-- ---------------------------------------------------------------------------------------------------
create or replace function public.admin_coin_stats()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'settings', (select to_jsonb(s) - 'id' from coin_settings s where id = 1),
    'gift', (select coalesce(sum(amount), 0) from coin_ledger where bucket = 'gift'),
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
revoke execute on function public.admin_coin_stats() from public, anon;
grant execute on function public.admin_coin_stats() to authenticated;

-- Change settings: any of the coin_settings columns, e.g. {"cashout_enabled": true, "stipend": 300}.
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
    updated_at      = now()
  where id = 1;
  return (select to_jsonb(s) - 'id' from coin_settings s where id = 1);
end $$;
revoke execute on function public.admin_coin_settings(jsonb) from public, anon;
grant execute on function public.admin_coin_settings(jsonb) to authenticated;

-- Add or take away Coins with a reason (gift Coins by default; 'earned' ones can be cashed out).
create or replace function public.admin_adjust_coins(name text, amount int, reason text, p_bucket text default 'gift')
returns jsonb language plpgsql security definer set search_path = public as $$
declare them uuid;
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if coalesce(amount, 0) = 0 or p_bucket not in ('gift', 'earned') or btrim(coalesce(reason, '')) = '' then
    raise exception 'bad_input' using errcode = 'P0001', hint = 'Give an amount, a bucket and a reason.';
  end if;
  select id into them from profiles where username = lower(btrim(coalesce(name, '')));
  if them is null then raise exception 'not_found' using errcode = 'P0001', hint = 'No member with that username.'; end if;
  insert into coin_ledger (user_id, bucket, kind, amount, ref) values (them, p_bucket, 'adjust', amount, left(btrim(reason), 200));
  return (select jsonb_build_object('gift', b.gift, 'earned', b.earned, 'pending', b.pending) from coin_balances(them) b);
end $$;
revoke execute on function public.admin_adjust_coins(text, int, text, text) from public, anon;
grant execute on function public.admin_adjust_coins(text, int, text, text) to authenticated;
