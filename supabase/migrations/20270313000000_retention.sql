-- Retention: of the people who join, how many come back, and how many stay. For Studio: admins only, and only ever totals.
--
-- Nothing new is recorded about members. This reads the visits Folio already counts. A member is active on a day when they opened Folio while
-- logged in, once or many times. Days follow the admin's own time zone, as everywhere in Studio.

create index if not exists page_views_member_idx on public.page_views (user_id, created_at) where user_id is not null;

-- The time on a page, as before. New: someone who logs in on the page they're already on takes that view with them, so the day counts as theirs.
create or replace function public.record_view_time(p_view uuid, p_visitor text, p_seconds int)
returns void language sql volatile security definer set search_path = public as $$
  update public.page_views
     set seconds = greatest(coalesce(seconds, 0), least(greatest(coalesce(p_seconds, 0), 0), 1800)), user_id = coalesce(user_id, auth.uid())
   where view_id = p_view and visitor_id = p_visitor and created_at > now() - interval '6 hours';
$$;

-- Everything Studio's Retention page shows, in one call. Pairs are [how many people, how many of them came back].
create or replace function public.admin_retention(p_tz text default 'UTC')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  tz text := safe_tz(p_tz);
  today date := (now() at time zone tz)::date;
  counted date := (select (min(created_at) at time zone tz)::date from page_views);   -- the first day visits were counted
  result jsonb;
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  with
  visits as materialized (select user_id as id, (created_at at time zone tz)::date as day from counted_page_views where user_id is not null group by 1, 2),
  -- Members, without the admins' own accounts: theirs, others that reach the same mailbox, and any only ever used on an admin's browser.
  people as materialized (
    select p.id, (p.created_at at time zone tz)::date as joined, u.email_confirmed_at is not null as confirmed,
           exists (select 1 from saved_portfolios s where s.user_id = p.id and s.trades > 0) as stock,
           exists (select 1 from friend_invites f where f.friend = p.id) as invited
    from profiles p join auth.users u on u.id = p.id
    where not p.is_admin
      and coalesce(mailbox(u.email), '') not in (select mailbox(a.email) from auth.users a join profiles q on q.id = a.id where q.is_admin and a.email is not null)
      and (not exists (select 1 from page_views v where v.user_id = p.id) or p.id in (select id from visits))
  ),
  -- The days each member was active. Their last log-in counts too, for browsers that ask not to be tracked. since: days after they joined.
  active as materialized (
    select p.id, d.day, d.day - p.joined as since
    from people p join (select id, day from visits
                        union select id, (last_sign_in_at at time zone tz)::date from auth.users where last_sign_in_at is not null) d using (id)
  ),
  stay as materialized (
    select p.*, coalesce(bool_or(a.since > 0), false) as back, coalesce(bool_or(a.since > 0 and a.day > today - 7), false) as recent
    from people p left join active a using (id) where p.joined < today group by p.id, p.joined, p.confirmed, p.stock, p.invited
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
  by_week as (
    select g::date as day, coalesce(m.n, 0) as members, coalesce(b.n, 0) as visitors
    from generate_series(date_trunc('week', greatest(today - 77, counted))::date, today, interval '7 days') g
    left join (select date_trunc('week', day)::date as day, count(distinct id) as n from active group by 1) m on m.day = g::date
    left join (select day, count(*) filter (where not member) as n
               from (select date_trunc('week', day)::date as day, visitor_id, bool_or(member) as member from browsers group by 1, 2) x group by 1) b on b.day = g::date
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
    'by_week', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'members', members, 'visitors', visitors) order by day) from by_week), '[]'::jsonb),
    'everyone', (select jsonb_agg(pair order by k) from (select k, case when count(*) filter (where done) > 0
                   then jsonb_build_array(count(*) filter (where done), count(*) filter (where done and came)) end as pair from weeks group by k) x),
    'joined', coalesce((select jsonb_agg(jsonb_build_object('week', joined_week, 'members', members, 'weeks', pairs) order by joined_week)
                from (select joined_week, max(members) as members, jsonb_agg(pair order by k) as pairs from cells group by joined_week order by joined_week desc limit 8) x), '[]'::jsonb)
  ) into result;
  return result;
end $$;
revoke execute on function public.admin_retention(text) from public, anon;
grant execute on function public.admin_retention(text) to authenticated;
