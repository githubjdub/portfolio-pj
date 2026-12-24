-- What keeps members coming back. For Studio: admins only, and only ever totals.
--
-- Folio already counts visits, and most things members do have a date. Three things weren't kept anywhere and can't be worked out later:
--   page_views.came_from   what brought a visit here, noted on its first page: a notification, an email, a shared link, a search ...
--   member_actions         that a member shared a card, sent an invite, opened a stock, brought in a file or downloaded their data. Once a day
--                          each, and only that it happened: never which stock, or what was in it. Goes when the account goes.
--   goodbyes               why someone deleted their account, if they wanted to say. Only the month, the reason and roughly how long they had been a
--                          member. It says nothing about who: the account is gone by then.

-- ---------------------------------------------------------------------------------------------------
-- What brought a visit here. Empty on the visit's other pages.
-- ---------------------------------------------------------------------------------------------------
alter table public.page_views add column if not exists came_from text;
do $$ begin
  alter table public.page_views add constraint page_views_came_from
    check (came_from is null or came_from in ('alert', 'email', 'friend', 'share', 'search', 'site', 'home', 'tab', 'direct'));
exception when duplicate_object then null; end $$;
grant insert (came_from) on public.page_views to anon, authenticated;

create or replace view public.counted_page_views as
  select v.* from public.page_views v
  where not exists (select 1 from public.staff_visitors s where s.visitor_id = v.visitor_id)
    and not exists (select 1 from public.profiles p where p.id = v.user_id and p.is_admin);
revoke all on public.counted_page_views from public, anon, authenticated;
grant select on public.counted_page_views to service_role;

-- ---------------------------------------------------------------------------------------------------
-- What members do that has no date of its own
-- ---------------------------------------------------------------------------------------------------
create table if not exists public.member_actions (
  user_id uuid not null references auth.users (id) on delete cascade,
  kind    text not null check (kind in ('share', 'invite', 'stock', 'import', 'export')),
  day     date not null default current_date,
  at      timestamptz not null default now(),   -- the first time that day
  primary key (user_id, kind, day)
);
alter table public.member_actions enable row level security;
revoke all on public.member_actions from anon, authenticated;
grant all on public.member_actions to service_role;

create or replace function public.note_action(p_kind text)
returns void language sql volatile security definer set search_path = public as $$
  insert into public.member_actions (user_id, kind) select id, p_kind from public.profiles where id = auth.uid() and not is_admin on conflict do nothing;
$$;
revoke execute on function public.note_action(text) from public, anon;
grant execute on function public.note_action(text) to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- Why someone left. The reason waits next to the account while it's being deleted. Once it's gone, only the reason stays.
-- ---------------------------------------------------------------------------------------------------
create table if not exists public.goodbyes (
  id     bigint generated always as identity primary key,
  month  date not null,
  reason text,                                                             -- empty: they didn't say
  stayed text not null check (stayed in ('week', 'month', 'longer'))       -- how long they were a member: up to a week, up to a month, or longer
);
create table if not exists public.leaving (
  user_id uuid primary key references auth.users (id) on delete cascade,
  reason  text check (reason in ('trying', 'effort', 'missing', 'confusing', 'wrong', 'privacy', 'another', 'other')),
  joined  timestamptz not null,
  at      timestamptz not null default now()
);
alter table public.goodbyes enable row level security;
alter table public.leaving enable row level security;
revoke all on public.goodbyes, public.leaving from anon, authenticated;
grant all on public.goodbyes, public.leaving to service_role;

-- Only counted once the account itself is gone, and not from an earlier time they tried.
create or replace function public.keep_goodbye()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.at > now() - interval '1 day' and not exists (select 1 from auth.users where id = old.user_id) then
    insert into public.goodbyes (month, reason, stayed)
    values (date_trunc('month', now())::date, old.reason, case when old.at < old.joined + interval '7 days' then 'week' when old.at < old.joined + interval '30 days' then 'month' else 'longer' end);
  end if;
  return null;
end $$;
revoke execute on function public.keep_goodbye() from public, anon, authenticated;
drop trigger if exists keep_goodbye on public.leaving;
create trigger keep_goodbye after delete on public.leaving for each row execute function public.keep_goodbye();

-- p_stays: the account wasn't deleted after all (a mistyped password), so what they said is thrown away.
create or replace function public.say_goodbye(p_reason text default null, p_stays boolean default false)
returns void language sql volatile security definer set search_path = public as $$
  delete from public.leaving where user_id = auth.uid() or at < now() - interval '1 day';
  insert into public.leaving (user_id, reason, joined) select id, p_reason, created_at from public.profiles where id = auth.uid() and not is_admin and not p_stays;
$$;
revoke execute on function public.say_goodbye(text, boolean) from public, anon;
grant execute on function public.say_goodbye(text, boolean) to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- Everything Studio's Retention page shows, in one call. Pairs are [how many people, how many of them came back].
-- As before, and new at the end: what brings members back, what they use, what they did in their first week, and why people leave.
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
    union all select user_id, 'push', created_at from push_subscriptions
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
          union all select unnest(array['look', 'share', 'invite', 'import']), greatest(counted, noted)) k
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
    -- Who an email or a notification can reach.
    'reach', (select jsonb_build_object('mail', count(*) filter (where mail and confirmed), 'push', count(*) filter (where id in (select user_id from push_subscriptions))) from people),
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
