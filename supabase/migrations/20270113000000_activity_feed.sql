-- Activity feed: short posts about changes to a member's public portfolio, for the people who follow them.
--
-- Posts are made here, in the database, whenever a member's public snapshot changes (right away with no
-- delay, or when a delayed snapshot is released), so they always follow the member's delay. They compare
-- the new snapshot with the one at the member's last post, so slow drifts add up instead of being missed:
--   holdings (shared): new positions, positions sold, and weights that moved 3 points or more
--                      (with only the top 5 shared: what joined or left the top 5)
--   performance:       1-year return passing 10/20/30/50/100%, beating the benchmark by 5/10/20 points,
--                      and moving into the top half / quarter / 10% of members who share performance
-- Percentages only, never dollar amounts. Posting is opt-in (post_activity), one post per update with
-- every change in it, at most 5 a day. Posts are deleted after 90 days.
-- Pro members can turn on alerts per person they follow (profile_follows.notify); the scheduled job sends them.

alter table public.profile_showcase add column if not exists post_activity boolean not null default false;
alter table public.profile_showcase add column if not exists activity_base jsonb;
grant insert (post_activity) on public.profile_showcase to authenticated;
grant update (post_activity) on public.profile_showcase to authenticated;

alter table public.profile_follows add column if not exists notify boolean not null default false;

create table if not exists public.profile_activity (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  items      jsonb not null,
  as_of      timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists profile_activity_user on public.profile_activity (user_id, id desc);
alter table public.profile_activity enable row level security;
revoke all on public.profile_activity from anon, authenticated;
grant all on public.profile_activity to service_role;

do $$ begin
  alter table public.ci_alerts drop constraint if exists ci_alerts_source_check;
  alter table public.ci_alerts add constraint ci_alerts_source_check check (source in ('insider', 'congress', 'fund', 'member', 'comment')); -- 'comment' comes later; listed so this file can run again
end $$;

-- How a member's 1-year return ranks among other members who share performance (percent beaten), or null
-- when fewer than 5 others share one.
create or replace function public.member_rank_pct(uid uuid, r numeric)
returns numeric language sql stable security definer set search_path = public as $$
  with field as (
    select (s.snapshot -> 'returns' -> '1Y' ->> 'p')::numeric as v
    from public.profile_showcase s join public.profiles p on p.id = s.user_id
    where s.user_id <> uid and p.is_public and s.enabled and s.show_performance
      and s.updated_at > now() - interval '30 days'
      and jsonb_typeof(s.snapshot -> 'returns' -> '1Y' -> 'p') = 'number'
  )
  select case when count(*) >= 5 then round(100.0 * count(*) filter (where v < r) / count(*)) end from field;
$$;
revoke execute on function public.member_rank_pct(uuid, numeric) from public, anon, authenticated;

-- One sentence for an alert, from a post's items.
create or replace function public.activity_text(items jsonb)
returns text language sql immutable set search_path = public as $$
  select string_agg(
    case i ->> 'k'
      when 'started' then 'started sharing their activity'
      when 'new'     then format('added %s (%s%%)', i ->> 't', i ->> 'to')
      when 'sold'    then format('sold all of %s', i ->> 't')
      when 'top_in'  then format('%s joined their top 5 (%s%%)', i ->> 't', i ->> 'to')
      when 'top_out' then format('%s left their top 5', i ->> 't')
      when 'up'      then format('%s went from %s%% to %s%%', i ->> 't', i ->> 'from', i ->> 'to')
      when 'down'    then format('%s went from %s%% to %s%%', i ->> 't', i ->> 'from', i ->> 'to')
      when 'ret'     then format('is up %s%% over the past year', i ->> 'to')
      when 'beat'    then format('is beating the %s by %s points', coalesce(i ->> 'bench', 'benchmark'), i ->> 'to')
      when 'arena'   then format('moved into the top %s%% of Folio members', 100 - (i ->> 'to')::int)
    end, '; ' order by n)
  from jsonb_array_elements(items) with ordinality x(i, n)
  where n <= 4;
$$;

-- Compares a new public snapshot with the member's last-posted one, makes a post when something changed
-- enough, and returns the new baseline (null when there is nothing to post).
create or replace function public.showcase_activity(uid uuid, base jsonb, snap jsonb, mode text, perf boolean, as_of timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  h jsonb := '{}'::jsonb;
  items jsonb := '[]'::jsonb;
  t text; w numeric; was numeric;
  r numeric := case when perf and jsonb_typeof(snap -> 'returns' -> '1Y' -> 'p') = 'number' then (snap -> 'returns' -> '1Y' ->> 'p')::numeric end;
  b numeric := case when perf and jsonb_typeof(snap -> 'returns' -> '1Y' -> 'b') = 'number' then (snap -> 'returns' -> '1Y' ->> 'b')::numeric end;
  beat numeric := r - b;
  pct numeric;
  tier int;
  th numeric;
  nb jsonb;
  post_id bigint;
begin
  if snap is null or snap = '{}'::jsonb then return null; end if;
  if jsonb_typeof(snap -> 'holdings') = 'array' and mode in ('top', 'all') then
    select coalesce(jsonb_object_agg(x ->> 't', trim_scale(round((x ->> 'w')::numeric, 1))), '{}'::jsonb) into h
    from jsonb_array_elements(snap -> 'holdings') x
    where coalesce(x ->> 't', '') <> '' and jsonb_typeof(x -> 'w') = 'number';
  end if;
  pct := case when r is not null then public.member_rank_pct(uid, r) end;
  tier := case when pct >= 90 then 90 when pct >= 75 then 75 when pct >= 50 then 50 else 0 end;
  nb := jsonb_build_object('pid', snap ->> 'pid', 'mode', mode, 'h', h, 'r', r, 'beat', beat, 'tier', tier);

  if base is null then
    items := jsonb_build_array(jsonb_build_object('k', 'started'));
  elsif (base ->> 'pid') is distinct from (snap ->> 'pid') or (base ->> 'mode') is distinct from mode then
    return nb; -- another portfolio, or other holdings shown: start over without a post
  else
    -- Holdings
    if h <> '{}'::jsonb and jsonb_typeof(base -> 'h') = 'object' and base -> 'h' <> '{}'::jsonb then
      for t, w in select key, value::numeric from jsonb_each_text(h) loop
        was := (base -> 'h' ->> t)::numeric;
        if was is null then
          items := items || jsonb_build_object('k', case when mode = 'top' then 'top_in' else 'new' end, 't', t, 'to', w);
        elsif abs(w - was) >= 3 then
          items := items || jsonb_build_object('k', case when w > was then 'up' else 'down' end, 't', t, 'from', was, 'to', w);
        end if;
      end loop;
      for t in select key from jsonb_each(base -> 'h') where not h ? key loop
        items := items || jsonb_build_object('k', case when mode = 'top' then 'top_out' else 'sold' end, 't', t);
      end loop;
    end if;
    -- Performance milestones, only when passed on the way up
    if r is not null and base ? 'r' and jsonb_typeof(base -> 'r') = 'number' then
      select max(v) into th from unnest(array[10, 20, 30, 50, 100]::numeric[]) v where (base ->> 'r')::numeric < v and r >= v;
      if th is not null then items := items || jsonb_build_object('k', 'ret', 'to', th); end if;
    end if;
    if beat is not null and jsonb_typeof(base -> 'beat') = 'number' then
      select max(v) into th from unnest(array[5, 10, 20]::numeric[]) v where (base ->> 'beat')::numeric < v and beat >= v;
      if th is not null then items := items || jsonb_build_object('k', 'beat', 'to', th, 'bench', snap ->> 'bench'); end if;
    end if;
    if tier > coalesce((base ->> 'tier')::int, 0) then
      items := items || jsonb_build_object('k', 'arena', 'to', tier);
    end if;
  end if;

  if jsonb_array_length(items) = 0 then return null; end if;
  -- At most 5 posts a day; changes wait for the next post instead of being lost.
  if (select count(*) from public.profile_activity where user_id = uid and created_at > now() - interval '1 day') >= 5 then
    return null;
  end if;
  insert into public.profile_activity (user_id, items, as_of) values (uid, items, coalesce(as_of, now())) returning id into post_id;

  -- Alerts for Pro followers who asked for them.
  insert into public.ci_alerts (user_id, source, trade_id, ticker, title, body)
  select f.follower, 'member', 'act-' || post_id,
         (select i ->> 't' from jsonb_array_elements(items) i where i ? 't' limit 1),
         case when jsonb_array_length(items) = 1
              then format('%s %s', coalesce(nullif(p.display_name, ''), '@' || p.username), public.activity_text(items))
              else format('%s made %s changes', coalesce(nullif(p.display_name, ''), '@' || p.username), jsonb_array_length(items)) end,
         format('@%s: %s.', p.username, public.activity_text(items))
  from public.profile_follows f
  join public.profiles p on p.id = uid
  where f.followee = uid and f.notify and p.is_public and p.username is not null and public.ci_is_pro(f.follower)
  on conflict do nothing;
  return nb;
end $$;
revoke execute on function public.showcase_activity(uuid, jsonb, jsonb, text, boolean, timestamptz) from public, anon, authenticated;

-- The publish trigger, now also making posts when the public snapshot changes.
create or replace function public.profile_showcase_trim()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  incoming jsonb := case when jsonb_typeof(new.snapshot) = 'object' then new.snapshot else '{}'::jsonb end;
  bucket interval;
  q record;
  nb jsonb;
begin
  if tg_op = 'UPDATE' then new.user_id := old.user_id; end if;
  new.updated_at := now();
  incoming := public.showcase_trim(incoming, new.show_performance, new.holdings, new.show_values);
  if pg_column_size(incoming) > 200000 then
    raise exception 'too_large' using errcode = 'P0001', hint = 'The showcase is too large to save.';
  end if;
  if not new.post_activity or not new.enabled then new.activity_base := null; end if;

  if coalesce(current_setting('folio.showcase_release', true), '') = 'on' then
    -- showcase_release() is moving a queued snapshot into place.
    new.snapshot := incoming;
    if new.post_activity and new.enabled then
      nb := public.showcase_activity(new.user_id, new.activity_base, incoming, new.holdings, new.show_performance, new.released_at);
      if nb is not null then new.activity_base := nb; end if;
    end if;
    return new;
  end if;

  if not new.enabled then
    delete from public.profile_showcase_queue where user_id = new.user_id;
    new.snapshot := incoming;
    new.released_at := now();
    return new;
  end if;

  if new.delay_days = 0 then
    delete from public.profile_showcase_queue where user_id = new.user_id;
    new.snapshot := incoming;
    new.released_at := now();
    if new.post_activity then
      nb := public.showcase_activity(new.user_id, new.activity_base, incoming, new.holdings, new.show_performance, now());
      if nb is not null then new.activity_base := nb; end if;
    end if;
    return new;
  end if;

  -- Delayed: the public snapshot stays as it was (trimmed to the current choices); the new one waits.
  new.snapshot := public.showcase_trim(case when tg_op = 'UPDATE' then old.snapshot else '{}'::jsonb end,
                                       new.show_performance, new.holdings, new.show_values);
  if tg_op = 'INSERT' then new.released_at := null; end if;
  if incoming = '{}'::jsonb then return new; end if;

  select id, snapshot, started_at into q from public.profile_showcase_queue
   where user_id = new.user_id order by taken_at desc limit 1;
  if found and q.snapshot = incoming then return new; end if;
  if tg_op = 'UPDATE' and old.snapshot = incoming and not found then return new; end if;
  bucket := greatest(interval '1 hour', make_interval(days => new.delay_days) / 30);
  if found and q.started_at > now() - bucket then
    update public.profile_showcase_queue set snapshot = incoming, taken_at = now() where id = q.id;
  else
    insert into public.profile_showcase_queue (user_id, snapshot) values (new.user_id, incoming);
  end if;
  return new;
end $$;

-- Who can be seen in feeds: public profiles that share their portfolio and opted in to posting.
create or replace function public.activity_visible(uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p join public.profile_showcase s on s.user_id = p.id
    where p.id = uid and s.enabled and s.post_activity and (p.is_public or p.id = auth.uid()));
$$;
revoke execute on function public.activity_visible(uuid) from public, anon, authenticated;

-- Posts from the people I follow, newest first. Pass the last id you have to get older ones.
create or replace function public.my_feed(before_id bigint default null, lim integer default 30)
returns table (id bigint, username text, display_name text, is_pro boolean, items jsonb, as_of timestamptz, created_at timestamptz, delay_days smallint)
language sql stable security definer set search_path = public as $$
  select a.id, p.username, p.display_name, p.plan = 'pro', a.items, a.as_of, a.created_at, s.delay_days
  from public.profile_follows f
  join public.profile_activity a on a.user_id = f.followee
  join public.profiles p on p.id = a.user_id
  join public.profile_showcase s on s.user_id = a.user_id
  where f.follower = auth.uid() and p.is_public and s.enabled and s.post_activity
    and (before_id is null or a.id < before_id)
    and a.created_at > now() - interval '90 days'
  order by a.id desc
  limit least(greatest(coalesce(lim, 30), 1), 100);
$$;

-- One member's posts, for the Activity section of their profile.
create or replace function public.member_activity(name text, before_id bigint default null, lim integer default 10)
returns jsonb language sql stable security definer set search_path = public as $$
  with m as (select id from public.profiles where username = lower(btrim(coalesce(name, ''))))
  select case when public.activity_visible((select id from m)) then jsonb_build_object(
    'posting', true,
    'posts', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'items', a.items, 'as_of', a.as_of, 'created_at', a.created_at) order by a.id desc)
      from (select * from public.profile_activity a where a.user_id = (select id from m)
              and (before_id is null or a.id < before_id) and a.created_at > now() - interval '90 days'
            order by a.id desc limit least(greatest(coalesce(lim, 10), 1), 50)) a), '[]'::jsonb))
  else jsonb_build_object('posting', false, 'posts', '[]'::jsonb) end;
$$;

-- People to follow when the feed is empty: public profiles that post, most followed first.
drop function if exists public.feed_suggestions(integer);   -- a later version returns one more column
create or replace function public.feed_suggestions(lim integer default 6)
returns table (username text, display_name text, is_pro boolean, followers bigint, ret numeric)
language sql stable security definer set search_path = public as $$
  select p.username, p.display_name, p.plan = 'pro',
         (select count(*) from public.profile_follows f where f.followee = p.id),
         case when s.show_performance and jsonb_typeof(s.snapshot -> 'returns' -> '1Y' -> 'p') = 'number' then (s.snapshot -> 'returns' -> '1Y' ->> 'p')::numeric end
  from public.profiles p join public.profile_showcase s on s.user_id = p.id
  where p.is_public and p.username is not null and s.enabled and s.post_activity
    and p.id is distinct from auth.uid()
    and not exists (select 1 from public.profile_follows f where f.follower = auth.uid() and f.followee = p.id)
  order by 4 desc, s.updated_at desc
  limit least(greatest(coalesce(lim, 6), 1), 20);
$$;

-- Alerts for one person I follow (Pro). Free members can't turn them on.
create or replace function public.set_follow_notify(name text, on_off boolean)
returns boolean language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in first.'; end if;
  if on_off and not public.ci_is_pro(me) then raise exception 'pro_only' using errcode = 'P0001', hint = 'Alerts for people you follow are part of Pro.'; end if;
  update public.profile_follows f set notify = on_off from public.profiles p
   where f.follower = me and f.followee = p.id and p.username = lower(btrim(coalesce(name, '')));
  return on_off;
end $$;

-- member_follow_info also says whether my alerts are on for this person.
create or replace function public.member_follow_info(name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'followers', (select count(*) from public.profile_follows f join public.profiles q on q.id = f.follower where f.followee = p.id),
    'following', (select count(*) from public.profile_follows f join public.profiles q on q.id = f.followee where f.follower = p.id and q.is_public),
    'i_follow', exists (select 1 from public.profile_follows f where f.follower = auth.uid() and f.followee = p.id),
    'notify', exists (select 1 from public.profile_follows f where f.follower = auth.uid() and f.followee = p.id and f.notify),
    'posting', public.activity_visible(p.id))
  from public.profiles p
  where p.username = lower(btrim(coalesce(name, ''))) and (p.is_public or p.id = auth.uid());
$$;

-- For the scheduled job: member alerts not yet sent to phones.
create or replace function public.ci_member_alerts_to_push()
returns table (alert_id bigint, user_id uuid, title text, body text, ticker text)
language sql stable security definer set search_path = public as $$
  select a.id, a.user_id, a.title, a.body, a.ticker from public.ci_alerts a
  where a.source = 'member' and a.pushed_at is null and a.created_at > now() - interval '2 days'
  order by a.id limit 500;
$$;
revoke execute on function public.ci_member_alerts_to_push() from public, anon, authenticated;
grant execute on function public.ci_member_alerts_to_push() to service_role;

-- Old posts go after 90 days; the release step runs on every scheduled job.
create or replace function public.showcase_release()
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer := 0;
  r record;
begin
  perform set_config('folio.showcase_release', 'on', true);
  for r in
    select distinct on (q.user_id) q.user_id, q.snapshot, q.taken_at
    from public.profile_showcase_queue q
    join public.profile_showcase s on s.user_id = q.user_id
    where q.taken_at <= now() - make_interval(days => s.delay_days)
    order by q.user_id, q.taken_at desc
  loop
    update public.profile_showcase set snapshot = r.snapshot, released_at = r.taken_at where user_id = r.user_id;
    delete from public.profile_showcase_queue where user_id = r.user_id and taken_at <= r.taken_at;
    n := n + 1;
  end loop;
  perform set_config('folio.showcase_release', 'off', true);
  delete from public.profile_activity where created_at < now() - interval '90 days';
  return n;
end $$;
revoke execute on function public.showcase_release() from public, anon, authenticated;
grant execute on function public.showcase_release() to service_role;

revoke execute on function public.my_feed(bigint, integer), public.set_follow_notify(text, boolean) from public, anon;
grant execute on function public.my_feed(bigint, integer), public.set_follow_notify(text, boolean) to authenticated;
revoke execute on function public.member_activity(text, bigint, integer), public.feed_suggestions(integer) from public;
grant execute on function public.member_activity(text, bigint, integer), public.feed_suggestions(integer) to anon, authenticated, service_role;
revoke execute on function public.member_follow_info(text) from public;
grant execute on function public.member_follow_info(text) to anon, authenticated, service_role;
