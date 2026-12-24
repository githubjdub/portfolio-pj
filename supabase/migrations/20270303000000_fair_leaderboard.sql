-- A fair Returns leaderboard: only results Folio can confirm are ranked, and only those earn the monthly Coins.
--
--   * What counts is Folio's own record of what a portfolio held at every market close (holdings_log). It is written when the
--     portfolio is saved, so a trade added later with an old date changes nothing. A portfolio that also matches a linked
--     brokerage says so, and "Linked brokerage only" (Studio) can make that a must once linking is open to everyone.
--   * After each market day a scheduled job works out everyone's return for the same days from the same closing prices
--     (scripts/ci-ingest, source "board") and saves it in board_perf. Staying away can't freeze a good day.
--   * One entry per member: the portfolio on their profile when the month starts (board_entries).
--   * On average over the period, at most max_one percent may be in one stock, or in stocks under $5 and leveraged funds
--     together.
--   * Coins go by the calendar month. Everyone who's in counts toward the top half, in a down month too; only gains are listed
--     by name. The first month is January 2027, because the record starts in late December 2026.
--   * These numbers are fresher than a delayed or quarterly profile. So members who share that way join with one tap
--     (profiles.board_returns), and members who share their returns live are in already.
--   * Every board also comes as a list of just you and the members you follow (leaderboard_following).
-- The averages on the first page and the Membership page stay as they were (shared_returns).
-- Run after 20270302000000_rivals.sql. Safe to run more than once.

alter table public.profiles add column if not exists board_returns boolean;                       -- null: in while they share returns live
alter table public.monthly_rewards add column if not exists broker_only boolean not null default false;
alter table public.monthly_rewards add column if not exists max_one int not null default 50 check (max_one between 10 and 100);   -- 100: no limit
update public.monthly_rewards set since = greatest(since, date '2027-01-01') where id = 'board';

create table if not exists public.board_entries (
  month         date not null,             -- its first day
  user_id       uuid not null references auth.users (id) on delete cascade,
  portfolio_id  uuid references public.saved_portfolios (id) on delete set null,
  at            timestamptz not null default now(),
  primary key (month, user_id)
);
create table if not exists public.board_perf (
  user_id     uuid not null references auth.users (id) on delete cascade,
  period      text not null check (period in ('M', 'YTD', '1Y', '3Y')),
  as_of       date not null,               -- the last market close in it
  ret         numeric,                     -- percent, and a yearly rate for 3Y. Null: nothing to go by
  src         text not null default 'live' check (src in ('live', 'broker')),
  since       date,                        -- the first day on record
  idle        int not null default 0,      -- market days in the period with no holdings on record
  big         numeric,                     -- average share of the largest single stock, in percent
  big_in      text,
  risky       numeric,                     -- average share of stocks under $5 and leveraged funds together
  updated_at  timestamptz not null default now(),
  primary key (user_id, period)
);
create index if not exists board_perf_period_idx on public.board_perf (period, as_of);

alter table public.board_entries enable row level security;
alter table public.board_perf enable row level security;
revoke all on public.board_entries, public.board_perf from anon, authenticated;
grant all on public.board_entries, public.board_perf to service_role;

-- ---------------------------------------------------------------------------------------------------
-- Who counts
-- ---------------------------------------------------------------------------------------------------
create or replace function public.board_in(p public.profiles)
returns boolean language sql stable security definer set search_path = public as $$
  select p.is_public and p.username is not null and p.on_leaderboard and coalesce(p.board_returns,
    exists (select 1 from profile_showcase s where s.user_id = p.id and s.enabled and s.show_performance and s.delay_days = 0));
$$;

-- Why a result isn't ranked, or null when it is. Up to five market days may be missing, so a member who saves their portfolio
-- in the first week of a month is in from that month.
create or replace function public.board_why(b public.board_perf, r public.monthly_rewards)
returns text language sql immutable set search_path = public as $$
  select case when b.user_id is null then 'soon'
              when b.ret is null or b.idle > 5 then 'new'
              when r.broker_only and b.src <> 'broker' then 'broker'
              when b.big > r.max_one then 'big'
              when b.risky > r.max_one then 'risky' end;
$$;

-- Every confirmed result for a period. "M" is the month of the newest results.
create or replace function public.board_counted(p_period text)
returns table (user_id uuid, value numeric, as_of date, src text)
language sql stable security definer set search_path = public as $$
  select b.user_id, b.ret, b.as_of, b.src
  from board_perf b join profiles p on p.id = b.user_id join monthly_rewards r on r.id = 'board'
  where b.period = p_period and board_in(p) and board_why(b, r) is null
    and (p_period <> 'M' or b.as_of >= (select date_trunc('month', max(x.as_of))::date from board_perf x where x.period = 'M'));
$$;
revoke execute on function public.board_in(public.profiles) from public, anon, authenticated;
revoke execute on function public.board_why(public.board_perf, public.monthly_rewards) from public, anon, authenticated;
revoke execute on function public.board_counted(text) from public, anon, authenticated;

-- One number per member for a board, whoever they are. leaderboard() decides who can be listed.
create or replace function public.leaderboard_values(p_board text, p_period text)
returns table (user_id uuid, value numeric, extra integer, as_of date)
language plpgsql stable security definer set search_path = public as $$
declare since timestamptz := case when p_period = '30D' then now() - interval '30 days' else '-infinity'::timestamptz end;
begin
  if p_board = 'returns' then
    return query select c.user_id, c.value, null::integer, c.as_of from board_counted(p_period) c
      where c.as_of >= ny_today() - 10;                                                -- nothing old if the job ever stops
  elsif p_board = 'cred' then
    return query select b.user_id, (case when p_period = '30D' then b.month else b.cred end)::numeric, b.cred, null::date from cred_board() b;
  elsif p_board = 'posts' then
    return query
      select l.user_id, count(*)::numeric, count(distinct l.ref)::integer, null::date
      from cred_ledger l join profile_activity a on a.user_id = l.user_id and l.ref = 'p:' || a.id
      where l.kind = 'upvote' and l.at > since and posts_visible(a.user_id)
      group by l.user_id;
  elsif p_board = 'coins' then
    return query
      select a.recipient, sum(a.amount)::numeric, count(distinct a.giver)::integer, null::date
      from coin_awards a join profiles g on g.id = a.giver
      where a.created_at > since and g.created_at < now() - interval '7 days'          -- gift Coins from a brand-new account don't lift anyone's place
      group by a.recipient;
  elsif p_board = 'followers' then
    return query
      select f.followee, count(*)::numeric, null::integer, null::date
      from profile_follows f join profiles fp on fp.id = f.follower
      where f.created_at > since and f.created_at > fp.created_at + interval '5 minutes'
      group by f.followee;
  end if;
end $$;
revoke all on function public.leaderboard_values(text, text) from public, anon, authenticated;

-- {"total", "open_at", "rows": [top 25], "me": your own place, or why you don't have one, "follows": how many public profiles you follow}
-- Returns also has the month its results are for, how many confirmed results each period has, and the rules in force.
-- With p_group it ranks only you and the members you follow. A loss isn't counted there: in a small group, a total that is
-- higher than the list would give away who is down.
create or replace function public.leaderboard_view(p_board text, p_period text, p_group boolean)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  board text := case when p_board in ('returns', 'cred', 'posts', 'coins', 'followers') then p_board else 'returns' end;
  per text := case when board = 'returns' then case when p_period in ('YTD', '1Y', '3Y') then p_period else 'M' end
                   else case when p_period = 'ALL' then 'ALL' else '30D' end end;
  open_at constant integer := case when p_group then 1 else 3 end;
  me uuid := auth.uid();
  res jsonb;
begin
  if p_group and me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in first.'; end if;
  with v as materialized (select * from leaderboard_values(board, per)),
  r as materialized (
    select v.*, p.username, p.display_name, p.plan = 'pro' as is_pro, rank() over (order by v.value desc) as place
    from v join profiles p on p.id = v.user_id
    where p.is_public and p.username is not null and p.on_leaderboard and (v.value > 0 or (board = 'returns' and not p_group))
      and (not p_group or v.user_id = me or exists (select 1 from profile_follows f where f.follower = me and f.followee = v.user_id))
  ),
  n as (select count(*)::integer as total from r)
  select jsonb_build_object(
    'board', board, 'period', per, 'total', n.total, 'open_at', open_at,
    'rows', case when n.total < open_at then '[]'::jsonb else
      (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('place', t.place, 'username', t.username, 'display_name', t.display_name, 'is_pro', t.is_pro,
                'tier', c.tier, 'value', t.value, 'extra', t.extra, 'as_of', t.as_of, 'src', b.src, 'is_me', t.user_id is not distinct from me))
              order by t.place, t.username), '[]'::jsonb)
       from (select * from r where value > 0 order by place, username limit case when p_group then 100 else 25 end) t left join cred_board() c on c.user_id = t.user_id
         left join board_perf b on board = 'returns' and b.user_id = t.user_id and b.period = per) end,
    'me', (select jsonb_strip_nulls(jsonb_build_object(
              'username', p.username, 'display_name', p.display_name, 'on', p.on_leaderboard, 'value', v.value, 'extra', v.extra,
              'place', case when n.total >= open_at then (select r.place from r where r.user_id = me) end,
              'why', case when p.username is null or not p.is_public then 'private'
                          when not p.on_leaderboard then 'off'
                          when board = 'returns' and v.value is null then
                            case when not exists (select 1 from saved_portfolios sp where sp.user_id = me and sp.trades > 0) then 'empty'
                                 when not board_in(p) then 'join' else coalesce(board_why(b, w), 'soon') end
                          when coalesce(v.value, 0) <= 0 then 'zero' end))
              || case when board = 'returns' and board_in(p) then jsonb_strip_nulls(jsonb_build_object('since', b.since, 'big', round(b.big), 'big_in', b.big_in, 'risky', round(b.risky),
                   'portfolio', (select sp.name from board_entries e join saved_portfolios sp on sp.id = e.portfolio_id where e.user_id = me order by e.month desc limit 1))) else '{}'::jsonb end
           from profiles p left join v on v.user_id = p.id left join board_perf b on b.user_id = p.id and b.period = per left join monthly_rewards w on w.id = 'board' where p.id = me))
    || case when board <> 'returns' then '{}'::jsonb else jsonb_strip_nulls(jsonb_build_object(
      'month', (select to_char(max(v.as_of), 'YYYY-MM') from v where per = 'M'), 'as_of', (select max(v.as_of) from v),
      'periods', (select jsonb_object_agg(q.k, (select count(*) from board_counted(q.k) c where c.as_of >= ny_today() - 10)) from unnest(array['M', 'YTD', '1Y', '3Y']) q(k)),
      'broker_only', (select w.broker_only from monthly_rewards w where w.id = 'board'), 'max_one', (select w.max_one from monthly_rewards w where w.id = 'board'))) end
    || case when me is null then '{}'::jsonb else jsonb_build_object('follows',
      (select count(*) from profile_follows f join profiles p on p.id = f.followee where f.follower = me and p.is_public and p.username is not null)) end
  into res from n;
  return res;
end $$;
create or replace function public.leaderboard(p_board text default 'returns', p_period text default null)
returns jsonb language sql stable security definer set search_path = public as $$ select public.leaderboard_view(p_board, p_period, false) $$;
create or replace function public.leaderboard_following(p_board text default 'returns', p_period text default null)
returns jsonb language sql stable security definer set search_path = public as $$ select public.leaderboard_view(p_board, p_period, true) $$;
revoke execute on function public.leaderboard_view(text, text, boolean) from public, anon, authenticated;
revoke execute on function public.leaderboard(text, text) from public;
grant execute on function public.leaderboard(text, text) to anon, authenticated, service_role;
revoke execute on function public.leaderboard_following(text, text) from public, anon;
grant execute on function public.leaderboard_following(text, text) to authenticated, service_role;

create or replace function public.my_leaderboard()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('on', p.on_leaderboard, 'returns', coalesce(p.board_returns,
    exists (select 1 from profile_showcase s where s.user_id = p.id and s.enabled and s.show_performance and s.delay_days = 0)))
  from public.profiles p where p.id = auth.uid();
$$;
revoke execute on function public.my_leaderboard() from public, anon;
grant execute on function public.my_leaderboard() to authenticated;

-- Joins or leaves the Returns board. Joining also turns the leaderboard as a whole back on.
create or replace function public.set_board_returns(p_on boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in first.'; end if;
  update public.profiles set board_returns = coalesce(p_on, false), on_leaderboard = on_leaderboard or coalesce(p_on, false) where id = auth.uid();
  return public.my_leaderboard();
end $$;
revoke execute on function public.set_board_returns(boolean) from public, anon;
grant execute on function public.set_board_returns(boolean) to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- The scheduled job
-- ---------------------------------------------------------------------------------------------------
-- Enters everyone for the month, and says which finished month still has to be closed, oldest first.
create or replace function public.board_job()
returns jsonb language plpgsql security definer set search_path = public as $$
declare m date := date_trunc('month', public.ny_today())::date; r public.monthly_rewards; c date;
begin
  insert into public.board_entries (month, user_id, portfolio_id)
  select m, x.id, x.pf from (select p.id, public.profile_portfolio(p.id) as pf from public.profiles p
    where not exists (select 1 from public.board_entries e where e.month = m and e.user_id = p.id)) x
  where x.pf is not null on conflict do nothing;
  select * into r from public.monthly_rewards where id = 'board';
  select min(d)::date into c from generate_series(greatest(r.since, (m - interval '6 months')::date), (m - interval '1 month')::date, interval '1 month') d
   where not exists (select 1 from public.board_months b where b.month = d::date);
  return jsonb_build_object('month', m, 'close', c);
end $$;

-- What the job needs to work out the next members: what they held, day by day. Without p_before, only members who don't have a
-- result for that close yet; with it, also everyone whose result is older than that.
create or replace function public.board_facts(p_month date, p_day date, p_after uuid default null, p_before timestamptz default null)
returns table (user_id uuid, log jsonb, broker boolean)
language sql stable security definer set search_path = public as $$
  select e.user_id,
    coalesce((select jsonb_agg(jsonb_build_array(l.day, l.shares) order by l.day) from holdings_log l where l.portfolio_id = e.portfolio_id and l.day <= p_day), '[]'::jsonb),
    e.portfolio_id is not null and coalesce((verify_portfolio(e.user_id, e.portfolio_id) ->> 'verified')::boolean, false)
  from board_entries e join profiles p on p.id = e.user_id
  where e.month = p_month and board_in(p) and (p_after is null or e.user_id > p_after)
    and not exists (select 1 from board_perf b where b.user_id = e.user_id and b.period = 'M' and b.as_of = p_day and (p_before is null or b.updated_at >= p_before))
  order by e.user_id limit 200;
$$;
revoke execute on function public.board_job() from public, anon, authenticated;
revoke execute on function public.board_facts(date, date, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.board_job() to service_role;
grant execute on function public.board_facts(date, date, uuid, timestamptz) to service_role;

-- ---------------------------------------------------------------------------------------------------
-- The monthly Coins
-- ---------------------------------------------------------------------------------------------------
-- Everyone with a confirmed result for a month, best first. A tie shares a place.
drop function if exists public.board_standing();
create or replace function public.board_standing(p_month date)
returns table (user_id uuid, place int, total int, value numeric, src text)
language sql stable security definer set search_path = public as $$
  select c.user_id, (rank() over (order by c.value desc))::int, (count(*) over ())::int, c.value, c.src
  from board_counted('M') c where date_trunc('month', c.as_of)::date = p_month;
$$;
revoke execute on function public.board_standing(date) from public, anon, authenticated;

-- Closes a finished month, once. Only the job does this, after it has worked out everyone's result up to the month's last close.
-- Returns how many members get Coins. Asked without a month (an older job), it does nothing.
drop function if exists public.board_close();
create or replace function public.board_close(p_month date default null)
returns int language plpgsql security definer set search_path = public as $$
declare r public.monthly_rewards; n int;
begin
  if p_month is null or extract(day from p_month) <> 1 or p_month >= date_trunc('month', public.ny_today())::date then return 0; end if;
  perform pg_advisory_xact_lock(hashtext('folio-board'));
  select * into r from public.monthly_rewards where id = 'board';
  if r.id is null or r.since > p_month or exists (select 1 from public.board_months where month = p_month) then return 0; end if;
  insert into public.board_months (month, coins, share) values (p_month, case when r.enabled then r.coins else 0 end, r.share);
  insert into public.board_results (month, user_id, place, value, source, coins)
  select p_month, s.user_id, s.place, s.value, s.src, case when r.enabled and s.total >= 3 and s.place <= ceil(s.total * r.share / 100.0) then r.coins else 0 end
  from public.board_standing(p_month) s;
  update public.board_months b set total = x.total, winners = x.winners
  from (select count(*) as total, count(*) filter (where coins > 0) as winners from public.board_results where month = p_month) x
  where b.month = p_month returning b.winners into n;
  return n;
end $$;
revoke execute on function public.board_close(date) from public, anon, authenticated;
grant execute on function public.board_close(date) to service_role;

-- The gift for each month a member finished in the Coins. The email has to be confirmed first, as with the other gifts.
create or replace function public.board_grant(uid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare b record;
begin
  if uid is null or not exists (select 1 from auth.users where id = uid and email_confirmed_at is not null) then return; end if;
  for b in select r.month, r.coins from public.board_results r where r.user_id = uid and r.coins > 0
             and not exists (select 1 from public.gifts g where g.user_id = uid and g.campaign = 'board_' || to_char(r.month, 'YYYY_MM')) order by r.month loop
    perform public.gift_make(uid, 'board', 'board', 'board_' || to_char(b.month, 'YYYY_MM'), jsonb_build_array(jsonb_build_object('type', 'coins', 'amount', b.coins)));
  end loop;
end $$;
revoke execute on function public.board_grant(uuid) from public, anon, authenticated;

-- This month's prize, for everyone: how many Coins, for which share of the board, until when. Signed in, also your own place
-- and how you did last month. "starts" is there until the first month that counts begins. Null while it's switched off.
create or replace function public.board_prize()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid(); r public.monthly_rewards; n int; mine int; cut int; m date := date_trunc('month', public.ny_today())::date; soon boolean;
begin
  select * into r from public.monthly_rewards where id = 'board';
  if r.id is null or not r.enabled or r.coins = 0 then return null; end if;
  soon := r.since > m; m := greatest(m, r.since);
  select max(s.total), max(s.place) filter (where s.user_id = me) into n, mine from public.board_standing(m) s;
  n := coalesce(n, 0); cut := ceil(n * r.share / 100.0);
  return jsonb_strip_nulls(jsonb_build_object(
    'coins', r.coins, 'share', r.share, 'month', to_char(m, 'YYYY-MM'), 'starts', case when soon then m end,
    'ends', (m + interval '1 month')::timestamp at time zone 'America/New_York',
    'total', n, 'cut', cut, 'open_at', 3, 'place', case when n >= 3 then mine end,
    'broker_only', r.broker_only, 'max_one', r.max_one,
    'last', (select jsonb_strip_nulls(jsonb_build_object('month', to_char(b.month, 'YYYY-MM'), 'total', b.total, 'winners', b.winners, 'coins', b.coins, 'place', x.place, 'won', nullif(x.coins, 0)))
             from public.board_months b left join public.board_results x on x.month = b.month and x.user_id = me
             where b.month = (m - interval '1 month')::date)));
end $$;
revoke execute on function public.board_prize() from public;
grant execute on function public.board_prize() to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------
-- Studio
-- ---------------------------------------------------------------------------------------------------
create or replace function public.admin_monthly()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.need_admin();
  return (select jsonb_object_agg(r.id, jsonb_build_object('coins', r.coins, 'share', r.share, 'enabled', r.enabled, 'since', to_char(r.since, 'YYYY-MM')) || case r.id
      when 'board' then jsonb_build_object('broker_only', r.broker_only, 'max_one', r.max_one,
        'total', (select count(*) from public.board_counted('M')),
        'linked', (select count(*) from public.board_perf b where b.period = 'M' and b.src = 'broker'),   -- who'd be left with "Linked brokerage only"
        'as_of', (select max(b.as_of) from public.board_perf b),
        'made', (select count(*) from public.gifts where kind = 'board'), 'opened', (select count(opened_at) from public.gifts where kind = 'board'),
        'months', coalesce((select jsonb_agg(jsonb_build_object('month', to_char(b.month, 'YYYY-MM'), 'total', b.total, 'winners', b.winners, 'coins', b.coins) order by b.month desc)
                            from (select * from public.board_months order by month desc limit 6) b), '[]'::jsonb))
      else jsonb_build_object('this_month', (select count(*) from public.check_ins where month = date_trunc('month', public.ny_today())::date), 'ever', (select count(*) from public.check_ins)) end)
    from public.monthly_rewards r);
end $$;
revoke execute on function public.admin_monthly() from public, anon;
grant execute on function public.admin_monthly() to authenticated;

-- A change counts for the month that's running, and every one after it.
drop function if exists public.admin_monthly_set(text, int, int, boolean);
create or replace function public.admin_monthly_set(p_id text, p_coins int default null, p_share int default null, p_enabled boolean default null, p_broker_only boolean default null, p_max_one int default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.need_admin();
  if p_coins is not null and p_coins not between 0 and 10000 then raise exception 'bad_amount' using errcode = 'P0001', hint = 'Pick between 0 and 10,000 Coins.'; end if;
  if p_share is not null and (p_id <> 'board' or p_share not between 1 and 100) then raise exception 'bad_share' using errcode = 'P0001', hint = 'Pick between 1 and 100 percent.'; end if;
  if p_max_one is not null and (p_id <> 'board' or p_max_one not between 10 and 100) then raise exception 'bad_limit' using errcode = 'P0001', hint = 'Pick between 10 and 100 percent.'; end if;
  update public.monthly_rewards set coins = coalesce(p_coins, coins), share = coalesce(p_share, share), enabled = coalesce(p_enabled, enabled),
    broker_only = coalesce(p_broker_only, broker_only), max_one = coalesce(p_max_one, max_one) where id = p_id;
  if not found then raise exception 'unknown_reward' using errcode = 'P0001', hint = 'That reward doesn''t exist.'; end if;
end $$;
revoke execute on function public.admin_monthly_set(text, int, int, boolean, boolean, int) from public, anon;
grant execute on function public.admin_monthly_set(text, int, int, boolean, boolean, int) to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- Averages: Top Pro players, top free members and top hedge funds
-- ---------------------------------------------------------------------------------------------------
-- The returns members share on their profiles, worked out by Folio from their saved trades. Not confirmed.
create or replace function public.shared_returns(p_period text)
returns table (user_id uuid, value numeric, as_of date)
language sql stable security definer set search_path = public as $$
  with s as (
    select sc.user_id as uid, (sc.snapshot -> 'returns' -> p_period ->> 'p')::numeric as ret,
           case when sc.snapshot -> 'series' -> 0 ->> 0 ~ '^\d{4}-(0[1-9]|1[0-2])-([01]\d|2[0-8])' then to_date(left(sc.snapshot -> 'series' -> 0 ->> 0, 10), 'YYYY-MM-DD')
                when sc.snapshot -> 'series' -> 0 ->> 0 ~ '^\d{4}-(0[1-9]|1[0-2])' then to_date(left(sc.snapshot -> 'series' -> 0 ->> 0, 7) || '-28', 'YYYY-MM-DD') end as first_day,
           case when sc.snapshot -> 'series' -> -1 ->> 0 ~ '^\d{4}-(0[1-9]|1[0-2])-([01]\d|2[0-8])' then to_date(left(sc.snapshot -> 'series' -> -1 ->> 0, 10), 'YYYY-MM-DD')
                when sc.snapshot -> 'series' -> -1 ->> 0 ~ '^\d{4}-(0[1-9]|1[0-2])' then to_date(left(sc.snapshot -> 'series' -> -1 ->> 0, 7) || '-28', 'YYYY-MM-DD') end as last_day
    from profile_showcase sc
    where sc.enabled and sc.show_performance
      and jsonb_typeof(sc.snapshot -> 'checked') = 'object'                       -- worked out by Folio, not typed in
      and jsonb_typeof(sc.snapshot -> 'returns' -> p_period -> 'p') = 'number'
      and jsonb_typeof(sc.snapshot -> 'series') = 'array'
  )
  select s.uid, s.ret, s.last_day from s
  where s.last_day >= ny_today() - 140                                             -- a quarterly report is up to 138 days old
    and case p_period when '1Y' then s.last_day - s.first_day >= 358               -- the full period, with a week of slack
                      when 'YTD' then s.first_day < date_trunc('year', s.last_day)::date and extract(year from s.last_day) = extract(year from ny_today())
                      else true end;                                               -- 3Y is only there with three full years
$$;
revoke execute on function public.shared_returns(text) from public, anon, authenticated;

-- As before (20270228000000_group_tops.sql). p_confirmed: only the leaderboard's own results, for the leaderboard page.
drop function if exists public.group_tops(text);
create or replace function public.group_tops(p_period text default '1Y', p_confirmed boolean default false)
returns table (kind text, ret numeric, who text, as_of date)
language sql stable security definer set search_path = public as $$
  with vals as (
    select 'fund' as grp, a.est as v, a.as_of as day from arena_perf a where a.kind = 'fund' and a.period = p_period
    union all
    select case when has_pro(p) then 'pro' else 'free' end, b.value, b.as_of
    from (select c.user_id, c.value, c.as_of from board_counted(p_period) c where p_confirmed and c.as_of >= ny_today() - 10
          union all select s.user_id, s.value, s.as_of from shared_returns(p_period) s where not coalesce(p_confirmed, false)) b
    join profiles p on p.id = b.user_id
    where p_period in ('M', 'YTD', '1Y', '3Y') and p.is_public and p.username is not null and p.on_leaderboard
  ),
  ranked as (
    select grp, v, day, count(*) over (partition by grp) as n, row_number() over (partition by grp order by v desc) as place
    from vals where v is not null
  )
  select r.grp, round(avg(r.v), 2), case when max(r.n) >= 5 then 'top' when max(r.n) > 1 then 'all' else 'one' end, min(r.day)
  from ranked r
  where r.n < 5 or r.place <= ceil(r.n / 4.0)
  group by r.grp
  having r.grp <> 'fund' or max(r.n) >= 10;
$$;
revoke all on function public.group_tops(text, boolean) from public;
grant execute on function public.group_tops(text, boolean) to anon, authenticated, service_role;
