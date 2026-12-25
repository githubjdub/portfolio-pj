-- Foo's weekly recap by email or as a phone notification, for members who turn it on.
--
-- It's off until a member turns it on, separately for email and for their phone. From Saturday morning, in each member's own time zone, the
-- scheduled job (scripts/ci-ingest/lib/recap.mjs) works out their week with the same math as the page and sends the notifications. The emails go
-- out through the weekly-recap function, which has the mail keys.
--   recap_choices   who wants it, since when, and which time zone they're in
--   weekly_recaps   one line per member and week, so nobody gets a week twice. What an email says is only kept until it's out.

create table if not exists public.recap_choices (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  email_since timestamptz,                                -- empty: off
  push_since  timestamptz,
  zone        text not null default 'America/New_York',
  started     timestamptz not null default now()          -- the first time they turned either one on
);
create table if not exists public.weekly_recaps (
  user_id  uuid not null references auth.users (id) on delete cascade,
  week     date not null,                                 -- its Monday
  made_at  timestamptz not null default now(),
  data     jsonb,
  email    text check (email in ('waiting', 'sending', 'sent', 'failed', 'missed')),   -- empty: not asked for. missed: it couldn't go out in time
  email_at timestamptz,
  phones   smallint,                                      -- how many of their devices got the notification. Empty: not asked for
  primary key (user_id, week)
);
create index if not exists weekly_recaps_waiting on public.weekly_recaps (week) where email in ('waiting', 'sending');
alter table public.recap_choices enable row level security;
alter table public.weekly_recaps enable row level security;
revoke all on public.recap_choices, public.weekly_recaps from anon, authenticated;
grant all on public.recap_choices, public.weekly_recaps to service_role;

-- A phone or browser turned on for the recap gets that and nothing else, until trade alerts are turned on there too (Alerts page).
alter table public.push_subscriptions add column if not exists alerts boolean not null default true;
drop function if exists public.save_push_subscription(text, text, text, text);   -- as before, now with p_alerts
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null, p_alerts boolean default true)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if p_endpoint !~ '^https://' or length(p_endpoint) > 1000 or length(p_p256dh) > 200 or length(p_auth) > 100 then
    raise exception 'Not a push subscription' using errcode = '22023';
  end if;
  if (select count(*) from public.push_subscriptions where user_id = auth.uid() and endpoint <> p_endpoint) >= 10 then
    delete from public.push_subscriptions where endpoint = (
      select endpoint from public.push_subscriptions where user_id = auth.uid() order by coalesce(last_ok_at, created_at) limit 1);
  end if;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth, user_agent, alerts)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth, left(p_user_agent, 300), coalesce(p_alerts, true))
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
    user_agent = excluded.user_agent, alerts = excluded.alerts, fail_count = 0;
end $$;
revoke all on function public.save_push_subscription(text, text, text, text, boolean) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text, boolean) to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- A member's own choice
-- ---------------------------------------------------------------------------------------------------
-- can_email: the email sender said it's ready (it notes that in public_config), and their address is confirmed.
create or replace function public.my_recap()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('email', c.email_since is not null, 'push', c.push_since is not null, 'tz', c.zone,
    'phones', (select count(*) from push_subscriptions s where s.user_id = u.id),
    'can_email', u.email_confirmed_at is not null and exists (select 1 from public_config where key = 'recap_email' and value = 'on'),
    'can_push', exists (select 1 from public_config where key = 'vapid_public_key' and value <> ''))
  from auth.users u left join recap_choices c on c.user_id = u.id where u.id = auth.uid();
$$;
-- Null leaves a choice as it is.
create or replace function public.set_my_recap(p_email boolean default null, p_push boolean default null, p_tz text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare known text := (select name from pg_timezone_names where name = p_tz);
begin
  if auth.uid() is null then raise exception 'Log in first' using errcode = '42501'; end if;
  insert into recap_choices as c (user_id, email_since, push_since, zone)
  values (auth.uid(), case when p_email then now() end, case when p_push then now() end, coalesce(known, 'America/New_York'))
  on conflict (user_id) do update set zone = coalesce(known, c.zone),
    email_since = case when p_email is null then c.email_since when p_email then coalesce(c.email_since, now()) end,
    push_since = case when p_push is null then c.push_since when p_push then coalesce(c.push_since, now()) end;
  return my_recap();
end $$;
revoke execute on function public.my_recap() from public, anon;
revoke execute on function public.set_my_recap(boolean, boolean, text) from public, anon;
grant execute on function public.my_recap() to authenticated;
grant execute on function public.set_my_recap(boolean, boolean, text) to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- For the scheduled job: who is due now, with what the recap is made from
-- ---------------------------------------------------------------------------------------------------
-- Due from Saturday 9 am where they are, and not before Friday's closing prices are in. What didn't work out goes on until Monday evening, only
-- ever between 9 am and 9 pm. Someone who turns it on after that Saturday morning starts with the next week.
create or replace function public.recaps_due(p_after uuid default null, p_limit int default 200, p_now timestamptz default now())
returns table (user_id uuid, week date, due timestamptz, by_email boolean, by_push boolean, name text, transactions jsonb, facts jsonb)
language sql stable security definer set search_path = public as $$
  with month as (select date_trunc('month', p_now at time zone 'America/New_York')::date as m),
  board as materialized (select s.* from month cross join lateral board_standing(month.m) s where s.total >= 3),
  now_there as (
    select c.*, p_now at time zone c.zone as here, date_trunc('week', (p_now at time zone c.zone) - interval '5 days')::date as week   -- the last week that's over
    from recap_choices c where (c.email_since is not null or c.push_since is not null) and (p_after is null or c.user_id > p_after)
  ),
  wants as (
    select w.user_id, w.week, w.zone, x.due, coalesce(w.email_since <= x.due and u.email <> '' and u.email_confirmed_at is not null, false) as by_email,
           coalesce(w.push_since <= x.due and exists (select 1 from push_subscriptions s where s.user_id = w.user_id), false) as by_push
    from now_there w join auth.users u on u.id = w.user_id
    cross join lateral (select greatest((w.week + 5 + time '09:00') at time zone w.zone, (w.week + 4 + time '20:00') at time zone 'America/New_York') as due) x
    where extract(isodow from w.here) in (6, 7, 1) and w.here::time >= '09:00' and w.here::time < '21:00' and p_now >= x.due
      and not exists (select 1 from weekly_recaps r where r.user_id = w.user_id and r.week = w.week)
  )
  select w.user_id, w.week, w.due, w.by_email, w.by_push,
    case when (select count(*) from saved_portfolios o where o.user_id = w.user_id and o.trades > 0) > 1 then pf.name end,
    pf.data -> 'transactions',
    -- What else happened: their place this month, new followers, alerts since that Monday, and a check-in they can still do.
    jsonb_strip_nulls(jsonb_build_object('place', b.place, 'total', b.total, 'month', to_char(month.m, 'YYYY-MM'),
      'followers', nullif((select count(*) from profile_follows f where f.followee = w.user_id and f.created_at >= w.week::timestamp at time zone w.zone), 0),
      'stocks', nullif((select count(*) from ci_alerts a where a.user_id = w.user_id and a.source in ('insider', 'congress') and a.created_at >= w.week::timestamp at time zone w.zone), 0),
      'follows', nullif((select count(*) from ci_alerts a where a.user_id = w.user_id and a.source in ('fund', 'member') and a.created_at >= w.week::timestamp at time zone w.zone), 0),
      'check_in', (select r.coins from monthly_rewards r where r.id = 'checkin' and r.enabled and r.coins > 0
                    and not exists (select 1 from check_ins k where k.user_id = w.user_id and k.month = month.m))))
  from wants w cross join month
  join saved_portfolios pf on pf.id = profile_portfolio(w.user_id) and pf.trades > 0 and jsonb_typeof(pf.data -> 'transactions') = 'array'
  left join board b on b.user_id = w.user_id
  where w.by_email or w.by_push order by w.user_id limit least(greatest(p_limit, 1), 500);
$$;

-- ---------------------------------------------------------------------------------------------------
-- For the weekly-recap function: the emails that are ready to go
-- ---------------------------------------------------------------------------------------------------
-- Hands out each one once. One that was handed out and not heard of again is handed out again after ten minutes. Old news isn't sent, and nothing
-- goes to someone who has turned it off since.
create or replace function public.recap_mail(p_limit int default 100)
returns table (user_id uuid, week date, address text, data jsonb)
language plpgsql volatile security definer set search_path = public as $$
begin
  update weekly_recaps r set email = null, data = null where r.email in ('waiting', 'sending')
    and not exists (select 1 from recap_choices c where c.user_id = r.user_id and c.email_since is not null);
  update weekly_recaps r set email = 'missed', data = null where r.email in ('waiting', 'sending') and r.made_at < now() - interval '3 days';
  delete from weekly_recaps r where r.week < current_date - 180;
  return query
    with batch as (
      select r.user_id, r.week from weekly_recaps r where r.email = 'waiting' or (r.email = 'sending' and r.email_at < now() - interval '10 minutes')
      order by r.week, r.user_id limit least(greatest(p_limit, 0), 100) for update skip locked
    ),
    mine as (update weekly_recaps r set email = 'sending', email_at = now() from batch s where r.user_id = s.user_id and r.week = s.week returning r.user_id, r.week, r.data)
    select m.user_id, m.week, u.email::text, m.data from mine m join auth.users u on u.id = m.user_id order by m.week, m.user_id;
end $$;
-- What became of them: [{ "user_id", "week", "sent": true | false | null }]. Null: the mail service didn't answer, so it waits for the next try.
create or replace function public.recap_mailed(p_rows jsonb)
returns void language sql volatile security definer set search_path = public as $$
  update public.weekly_recaps r set email = case when x.sent is null then 'waiting' when x.sent then 'sent' else 'failed' end, email_at = now(), data = case when x.sent is null then r.data end
  from jsonb_to_recordset(p_rows) as x(user_id uuid, week date, sent boolean) where r.user_id = x.user_id and r.week = x.week and r.email = 'sending';
$$;
revoke execute on function public.recaps_due(uuid, int, timestamptz) from public, anon, authenticated;
revoke execute on function public.recap_mail(int) from public, anon, authenticated;
revoke execute on function public.recap_mailed(jsonb) from public, anon, authenticated;
grant execute on function public.recaps_due(uuid, int, timestamptz) to service_role;
grant execute on function public.recap_mail(int) to service_role;
grant execute on function public.recap_mailed(jsonb) to service_role;

-- ---------------------------------------------------------------------------------------------------
-- For Studio: how many get it, and how the last one went. Admins only, and only totals.
-- ---------------------------------------------------------------------------------------------------
create or replace function public.admin_recap()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then raise exception 'Not allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'email', (select count(*) from recap_choices where email_since is not null), 'push', (select count(*) from recap_choices where push_since is not null),
    'last', (select jsonb_build_object('week', r.week, 'at', max(coalesce(r.email_at, r.made_at)), 'sent', count(*) filter (where r.email = 'sent'), 'failed', count(*) filter (where r.email = 'failed'),
                      'waiting', count(*) filter (where r.email in ('waiting', 'sending')), 'missed', count(*) filter (where r.email = 'missed'), 'phones', count(*) filter (where r.phones > 0))
             from weekly_recaps r where r.email is not null or r.phones is not null group by r.week order by r.week desc limit 1));
end $$;
revoke execute on function public.admin_recap() from public, anon;
grant execute on function public.admin_recap() to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- A visit can now have been brought by the recap
-- ---------------------------------------------------------------------------------------------------
alter table public.page_views drop constraint if exists page_views_came_from;
alter table public.page_views add constraint page_views_came_from
  check (came_from is null or came_from in ('alert', 'email', 'recap', 'friend', 'share', 'search', 'site', 'home', 'tab', 'direct'));

-- ---------------------------------------------------------------------------------------------------
-- Studio's Retention page, as before, with the recap in it: how many get it, and whether those who turn it on early stay.
-- ---------------------------------------------------------------------------------------------------
create or replace function public.admin_retention(p_tz text default 'UTC')
returns jsonb language plpgsql stable security definer set search_path = public set jit = off as $$   -- compiling it takes longer than running it
declare
  tz text := safe_tz(p_tz);
  today date := (now() at time zone tz)::date;
  counted date := (select (min(created_at) at time zone tz)::date from page_views);   -- the first day visits were counted
  noted date := (select (min(at) at time zone tz)::date from member_actions);          -- and the first day member_actions were
  month_ago timestamptz := (today - 29)::timestamp at time zone tz;
  result jsonb;
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  with
  visits as materialized (select user_id as id, (created_at at time zone tz)::date as day from counted_page_views where user_id is not null group by 1, 2),
  -- Members, without the admins' own accounts: theirs, others that reach the same mailbox, and any only ever used on an admin's browser.
  people as materialized (
    select p.id, (p.created_at at time zone tz)::date as joined, u.email_confirmed_at is not null as confirmed, p.marketing_opt_in as mail,
           exists (select 1 from saved_portfolios s where s.user_id = p.id and s.trades > 0) as stock,
           exists (select 1 from friend_invites f where f.friend = p.id) as invited
    from profiles p join auth.users u on u.id = p.id
    where not p.is_admin
      and coalesce(mailbox(u.email), '') not in (select mailbox(a.email) from auth.users a join profiles q on q.id = a.id where q.is_admin and a.email is not null)
      and (not exists (select 1 from page_views v where v.user_id = p.id) or p.id in (select distinct id from visits))
  ),
  -- The days each member was active. Their last log-in counts too, for browsers that ask not to be tracked. since: days after they joined.
  active as materialized (
    select p.id, d.day, d.day - p.joined as since
    from people p join (select id, day from visits
                        union select id, (last_sign_in_at at time zone tz)::date from auth.users where last_sign_in_at is not null) d using (id)
  ),
  stay as materialized (
    select p.*, coalesce(bool_or(a.since > 0), false) as back, coalesce(bool_or(a.since > 0 and a.day > today - 7), false) as recent
    from people p left join active a using (id) where p.joined < today group by p.id, p.joined, p.confirmed, p.mail, p.stock, p.invited
  ),
  -- Each member's first eight weeks after the day they joined. done: the week is over, and visits were counted on all of its days.
  weeks as materialized (
    select p.id, date_trunc('week', p.joined)::date as joined_week, k, p.joined + 7 * k < today as past,
           p.joined + 7 * k < today and p.joined + 7 * k - 6 >= counted as done, c.id is not null as came
    from people p cross join generate_series(1, 8) k
    left join (select distinct id, (since + 6) / 7 as k from active where since between 1 and 56) c using (id, k)
  ),
  cells as (
    select joined_week, k, count(*) as members, case when bool_and(past) and count(*) filter (where done) > 0
           then jsonb_build_array(count(*) filter (where done), count(*) filter (where done and came)) end as pair
    from weeks group by 1, 2
  ),
  -- Everyone who opened Folio, by day and by week: members, and browsers where nobody was logged in.
  browsers as materialized (
    select visitor_id, (created_at at time zone tz)::date as day, bool_or(user_id is not null) as member from counted_page_views
    where created_at >= (today - 84)::timestamp at time zone tz group by 1, 2
  ),
  by_day as (
    select g::date as day, coalesce(m.n, 0) as members, coalesce(b.n, 0) as visitors
    from generate_series(greatest(today - 29, counted), today, interval '1 day') g
    left join (select day, count(*) as n from active group by 1) m on m.day = g::date
    left join (select day, count(*) filter (where not member) as n from browsers group by 1) b on b.day = g::date
  ),
  -- Of the members in a week: who had just joined, and who had missed the week before. Then who was there the week before and not in this one.
  -- Only known when the week before was counted from its first day, and the last one only once the week is over.
  seen as materialized (select distinct a.id, date_trunc('week', a.day)::date as week, date_trunc('week', p.joined)::date as first from active a join people p using (id)),
  by_week as (
    select g::date as day, coalesce(m.n, 0) as members, coalesce(b.n, 0) as visitors, coalesce(m.new, 0) as new,
           case when g::date - 7 >= counted then coalesce(m.back, 0) end as back,
           case when g::date - 7 >= counted and g::date + 7 <= today then
             (select count(*) from seen s where s.week = g::date - 7 and not exists (select 1 from seen n where n.id = s.id and n.week = g::date)) end as quiet
    from generate_series(date_trunc('week', greatest(today - 77, counted))::date, today, interval '7 days') g
    left join (select s.week, count(*) as n, count(*) filter (where s.first >= s.week) as new, count(*) filter (where s.first < s.week and l.id is null) as back
               from seen s left join seen l on l.id = s.id and l.week = s.week - 7 group by 1) m on m.week = g::date
    left join (select day, count(*) filter (where not member) as n
               from (select date_trunc('week', day)::date as day, visitor_id, bool_or(member) as member from browsers group by 1, 2) x group by 1) b on b.day = g::date
  ),
  -- The past 30 days of members' visits, page by page.
  recent as materialized (
    select p.id, split_part(v.path, '/', 2) as page, v.came_from, (v.created_at at time zone tz)::date as day, p.joined
    from counted_page_views v join people p on p.id = v.user_id where v.created_at >= month_ago
  ),
  -- Members whose second week is over and was counted in full. stayed: they opened Folio in it, 8 to 14 days after the day they joined.
  -- first_ends: their first week is the day they joined and the 7 days after it.
  newcomers as materialized (
    select p.id, p.joined, (p.joined + 8)::timestamp at time zone tz as first_ends, exists (select 1 from active a where a.id = p.id and a.since between 8 and 14) as stayed
    from people p where p.joined + 14 < today and p.joined + 8 >= counted
  ),
  things (id, what, at) as (
    select user_id, 'stock', first_seen::timestamp at time zone tz from holding_seen
    union all select user_id, 'five', first_seen::timestamp at time zone tz
              from (select user_id, first_seen, row_number() over (partition by user_id order by first_seen) as n
                    from (select user_id, ticker, min(first_seen) as first_seen from holding_seen group by 1, 2) t) f where n = 5
    union all select user_id, 'import', created_at from screenshot_imports
    union all select user_id, 'watch', created_at from ci_watch where label is distinct from 'From my portfolio'   -- those follow along by themselves
    union all select follower, 'follow', created_at from profile_follows
    union all select user_id, 'push', created_at from push_subscriptions where alerts
    union all select user_id, 'recap', started from recap_choices
    union all select user_id, 'post', created_at from profile_activity where kind = 'trades'
    union all select voter, 'talk', created_at from cred_votes
    union all select author, 'talk', created_at from post_comments
    union all select user_id, 'gift', opened_at from gifts
    union all select user_id, case kind when 'stock' then 'look' else kind end, at from member_actions
    union all select user_id, case when page = 'stock' then 'look' when page in ('ci-watch', 'ci-congress', 'ci-insiders', 'congress-insiders', 'hedge-funds') then 'signals' else page end, created_at
              from (select user_id, split_part(path, '/', 2) as page, created_at from counted_page_views where user_id is not null) v
  ),
  did as (select distinct n.id, t.what from newcomers n join things t on t.id = n.id and t.at < n.first_ends),
  -- For each thing: the members who did it in their first week and those who didn't, and how many of either were back in their second.
  -- Members from before it was counted could have done it unseen, so they're left out of that line.
  compared as (
    select k.what, count(d.id) as did, count(d.id) filter (where n.stayed) as did_back,
           count(*) filter (where d.id is null) as others, count(*) filter (where d.id is null and n.stayed) as others_back
    from (select unnest(array['stock', 'five', 'watch', 'follow', 'push', 'post', 'talk', 'gift']) as what, null::date as since
          union all select unnest(array['performance', 'leaderboard', 'arena', 'avatar', 'feed', 'signals']), counted
          union all select unnest(array['look', 'share', 'invite', 'import']), greatest(counted, noted)
          union all select 'recap', (select (min(started) at time zone tz)::date from recap_choices)) k
    join newcomers n on k.since is null or n.joined >= k.since left join did d on d.id = n.id and d.what = k.what group by k.what
  )
  select jsonb_build_object(
    'today', today, 'counted', counted, 'members', (select count(*) from people), 'new_today', (select count(*) from people where joined >= today),
    'left_out', (select count(*) from profiles) - (select count(*) from people),
    'path', (select jsonb_build_object('joined', count(*), 'confirmed', count(*) filter (where confirmed), 'stock', count(*) filter (where stock),
                                       'back', count(*) filter (where back), 'recent', count(*) filter (where recent)) from stay),
    'groups', (select jsonb_build_object(
                 'stock', jsonb_build_array(count(*) filter (where stock), count(*) filter (where stock and back)),
                 'none', jsonb_build_array(count(*) filter (where not stock), count(*) filter (where not stock and back)),
                 'friend', jsonb_build_array(count(*) filter (where invited), count(*) filter (where invited and back)),
                 'own', jsonb_build_array(count(*) filter (where not invited), count(*) filter (where not invited and back))) from stay),
    -- days: the days members were active in the past week, added up. The time before is only there when all of it was counted.
    'active', (select jsonb_build_object(
                 'today', count(*) filter (where day = today), 'week', count(distinct id) filter (where day > today - 7),
                 'week_before', case when counted <= today - 13 then count(distinct id) filter (where day between today - 13 and today - 7) end,
                 'month', count(distinct id) filter (where day > today - 30),
                 'month_before', case when counted <= today - 59 then count(distinct id) filter (where day between today - 59 and today - 30) end,
                 'days', case when counted <= today - 6 then count(*) filter (where day > today - 7) end) from active where day <= today),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'members', members, 'visitors', visitors) order by day) from by_day), '[]'::jsonb),
    'by_week', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'members', members, 'visitors', visitors, 'new', new, 'back', back, 'quiet', quiet) order by day) from by_week), '[]'::jsonb),
    'everyone', (select jsonb_agg(pair order by k) from (select k, case when count(*) filter (where done) > 0
                   then jsonb_build_array(count(*) filter (where done), count(*) filter (where done and came)) end as pair from weeks group by k) x),
    'joined', coalesce((select jsonb_agg(jsonb_build_object('week', joined_week, 'members', members, 'weeks', pairs) order by joined_week)
                from (select joined_week, max(members) as members, jsonb_agg(pair order by k) as pairs from cells group by joined_week order by joined_week desc limit 8) x), '[]'::jsonb),
    -- What brought them, on days after the one they joined on: [what, visits, members]. since: the first day this was noted.
    'came', (select jsonb_build_object('since', (select (min(created_at) at time zone tz)::date from counted_page_views where came_from is not null),
                      'by', coalesce(jsonb_agg(jsonb_build_array(came_from, visits, members) order by visits desc, came_from), '[]'::jsonb))
             from (select came_from, count(*) as visits, count(distinct id) as members from recent where came_from is not null and day > joined group by 1) x),
    -- Who an email or a notification can reach, and who gets the weekly recap by either.
    'reach', (select jsonb_build_object('mail', count(*) filter (where mail and confirmed), 'push', count(*) filter (where id in (select user_id from push_subscriptions)),
                       'recap', count(*) filter (where id in (select user_id from recap_choices where email_since is not null or push_since is not null))) from people),
    -- What they opened: [page, members, days they did, added up].
    'use', (select jsonb_build_object('members', (select count(distinct id) from recent), 'pages', coalesce(jsonb_agg(jsonb_build_array(page, members, days) order by members desc, days desc, page), '[]'::jsonb))
            from (select page, count(distinct id) as members, count(distinct (id, day)) as days from recent where page <> '' group by 1 order by 2 desc, 3 desc limit 20) x),
    -- [what, who did it, how many of them stayed, who didn't, how many of them stayed]. next: when the next member's second week is over.
    'first', jsonb_build_object('members', (select count(*) from newcomers), 'stayed', (select count(*) from newcomers where stayed),
               'next', (select min(joined) + 15 from people where joined + 14 >= today and joined + 8 >= counted),
               'did', coalesce((select jsonb_agg(jsonb_build_array(what, did, did_back, others, others_back) order by what) from compared where did > 0), '[]'::jsonb)),
    'left', jsonb_build_object('all', (select count(*) from goodbyes),
               'why', coalesce((select jsonb_agg(jsonb_build_array(reason, n) order by reason is null, n desc, reason) from (select reason, count(*) as n from goodbyes group by 1) x), '[]'::jsonb),
               'stayed', coalesce((select jsonb_object_agg(stayed, n) from (select stayed, count(*) as n from goodbyes group by 1) x), '{}'::jsonb))
  ) into result;
  return result;
end $$;
revoke execute on function public.admin_retention(text) from public, anon;
grant execute on function public.admin_retention(text) to authenticated;
