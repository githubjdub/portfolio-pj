-- A syndicate's chat keeps its newest 100 messages: a new one pushes the oldest one out, for good. Run after 20270402000000_clock.sql.
-- Safe to run more than once.
--
-- Only what people wrote counts. Folio's own lines (who joined, a trade, a badge) and the places where a message was deleted go when everything
-- around them goes, and are 100 at most. Private messages between two people stay as they are, and so does what someone reported, which is a copy.

-- How many messages a member wrote on a day, never which or where: for the daily limit, and for the total in Studio. Gone after a week.
create table if not exists public.syndicate_said (
  user_id  uuid not null references auth.users (id) on delete cascade,
  day      date not null,                      -- in New York
  n        integer not null default 0,
  primary key (user_id, day)
);
alter table public.syndicate_said enable row level security;
revoke all on public.syndicate_said from anon, authenticated;
insert into public.syndicate_said (user_id, day, n)
  select author, (created_at at time zone 'America/New_York')::date, count(*) from public.syndicate_messages
  where note is null and created_at > now() - interval '8 days' and not exists (select 1 from public.syndicate_said) group by 1, 2;

-- Two people writing at the same moment don't wait for each other: what one of them is taking away, the other leaves alone.
create or replace function public.syn_trim(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare
  first_said bigint := (select id from syndicate_messages where syndicate_id = p_id and note is null and removed_at is null order by id desc offset 99 limit 1);
  first_rest bigint := (select id from syndicate_messages where syndicate_id = p_id and (note is not null or removed_at is not null) order by id desc offset 99 limit 1);
begin
  delete from syndicate_messages where id in (
    select id from syndicate_messages where syndicate_id = p_id and (id < first_said or (id < first_rest and (note is not null or removed_at is not null))) for update skip locked);
end $$;
create or replace function public.syn_trimmed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform syn_trim(new.syndicate_id);
  return null;
end $$;
revoke execute on function public.syn_trim(bigint), public.syn_trimmed() from public, anon, authenticated;
drop trigger if exists syndicate_messages_trim on public.syndicate_messages;
create trigger syndicate_messages_trim after insert on public.syndicate_messages for each row execute function public.syn_trimmed();
do $$ begin perform public.syn_trim(id) from public.syndicates; end $$;

-- As before, and the page hears how many stay and which one is the oldest, so it takes the older ones off the screen too.
create or replace function public.syndicate_open(p_after bigint default null, p_before bigint default null, p_seen boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.syndicate_members := syn_me();
  found_rows jsonb;
  oldest bigint;
  top bigint;
begin
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', x.id, 'u', p.username, 'name', case when p.is_public then nullif(p.display_name, '') end, 'me', case when x.author = me.user_id then true end, 'at', x.created_at,
                     'text', nullif(x.body, ''), 'share', x.share, 'gone', case when x.removed_at is not null then true end, 'by', q.username,
                     'note', case when x.note ->> 'k' = 'trades' then jsonb_build_object('k', 'trades', 'list', (select coalesce(jsonb_agg(e order by n), '[]'::jsonb) from jsonb_array_elements(x.note -> 'list') with ordinality l(e, n)
                                    where not exists (select 1 from holding_hidden h where h.user_id = x.author and h.ticker = e ->> 't'))) else x.note end)) order by x.id), min(x.id)
    into found_rows, oldest
    from (select * from syndicate_messages m where m.syndicate_id = me.syndicate_id and m.id > greatest(me.since, coalesce(p_after, 0)) and (p_before is null or m.id < p_before) and (m.note is null or m.removed_at is null)
            and not exists (select 1 from member_blocks b where b.blocker = me.user_id and b.blocked = m.author)
          order by m.id desc limit case when p_after is null then 40 else 200 end) x
    join profiles p on p.id = x.author left join profiles q on q.id = x.removed_by and x.removed_by <> x.author;
  if coalesce(p_seen, true) and p_before is null then
    top := greatest(me.since, (select max(id) from syndicate_messages where syndicate_id = me.syndicate_id));
    if top > me.seen then update syndicate_members set seen = top, told = greatest(told, top) where user_id = me.user_id; end if;
  end if;
  return jsonb_build_object('stamp', syn_stamp(me.syndicate_id), 'keep', 100, 'from', (select min(id) from syndicate_messages where syndicate_id = me.syndicate_id), 'rows', coalesce(found_rows, '[]'::jsonb),
    'more', p_after is null and exists (select 1 from syndicate_messages m where m.syndicate_id = me.syndicate_id and m.id > me.since and m.id < oldest and (m.note is null or m.removed_at is null)),
    'gone', case when p_after is null then '[]'::jsonb else coalesce((select jsonb_agg(m.id) from syndicate_messages m where m.syndicate_id = me.syndicate_id and m.id > me.since and m.id <= p_after and m.removed_at > now() - interval '1 day'), '[]'::jsonb) end,
    'gone_by', case when p_after is not null then (select jsonb_object_agg(m.id, p.username) from syndicate_messages m join profiles p on p.id = m.removed_by
      where m.syndicate_id = me.syndicate_id and m.id > me.since and m.id <= p_after and m.removed_at > now() - interval '1 day' and m.removed_by <> m.author) end,
    'own', case when found_rows is null then '{}'::jsonb else syn_owners(me, (select array_agg(distinct t) from (
      select r -> 'share' ->> 't' as t from jsonb_array_elements(found_rows) r union all
      select e ->> 't' from jsonb_array_elements(found_rows) r, jsonb_array_elements(coalesce(r -> 'note' -> 'list', '[]'::jsonb)) e) z where t is not null)) end);
end $$;

-- As before, with the day's messages counted on their own, since the older ones are gone.
create or replace function public.syndicate_say(p_body text default '', p_share jsonb default null, p_key uuid default null, p_after bigint default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.syndicate_members := syn_me();
  txt text := btrim(regexp_replace(regexp_replace(replace(coalesce(p_body, ''), E'\r', ''), '[\x01-\x08\x0B-\x1F\x7F\u200B-\u200F\u202A-\u202E\u2066-\u2069]', '', 'g'), '\n{3,}', E'\n\n', 'g'), E' \n\t');
  card jsonb;
  problem text;
  fresh boolean;
  today integer;
begin
  perform pg_advisory_xact_lock(hashtext('folio-syn-say:' || me.user_id::text));
  -- Sent before, but the answer got lost on the way.
  if p_key is not null and exists (select 1 from syndicate_messages where author = me.user_id and key = p_key) then return syndicate_open(p_after); end if;
  perform syn_say_ready(me.user_id);
  if p_share is not null then
    card := case p_share ->> 'k'
      when 'stock' then jsonb_build_object('k', 'stock', 't', upper(p_share ->> 't'))
      when 'trade' then jsonb_build_object('k', 'trade', 't', upper(p_share ->> 't'), 's', p_share ->> 's', 'd', p_share ->> 'd') end;
    if card is null or coalesce(card ->> 't', '') !~ '^[A-Z0-9^][A-Z0-9.^=-]{0,11}$'
       or (card ->> 'k' = 'trade' and (coalesce(card ->> 's', '') not in ('buy', 'sell') or coalesce(card ->> 'd', '') !~ '^(19|20)[0-9]{2}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' or card ->> 'd' > to_char(now() + interval '1 day', 'YYYY-MM-DD'))) then
      raise exception 'share' using errcode = 'P0001', hint = 'That can’t be shared here.';
    end if;
  end if;
  if txt = '' and card is null then raise exception 'text' using errcode = 'P0001', hint = 'Write something first.'; end if;
  problem := case when txt <> '' then replace(comment_problem(txt), 'Comments', 'Messages') end;
  if problem is not null then raise exception 'text' using errcode = 'P0001', hint = problem; end if;
  fresh := exists (select 1 from profiles where id = me.user_id and created_at > now() - interval '7 days');
  if fresh and txt ~* '(https?://|www\.)' then raise exception 'links' using errcode = 'P0001', hint = 'You can send links once your account is a week old.'; end if;
  insert into syndicate_said as x (user_id, day, n) values (me.user_id, ny_today(), 1) on conflict (user_id, day) do update set n = x.n + 1 returning x.n into today;
  if today > (case when fresh then 60 else 500 end) then
    raise exception 'limit' using errcode = 'P0001', hint = 'That’s a lot of messages for one day. Try again tomorrow.';
  end if;
  if (select count(*) from syndicate_messages where author = me.user_id and note is null and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'slow' using errcode = 'P0001', hint = 'That’s a lot at once. Give it a minute.';
  end if;
  insert into syndicate_messages (syndicate_id, author, body, share, key) values (me.syndicate_id, me.user_id, txt, card, p_key);
  return syndicate_open(p_after);
end $$;

-- As before, and the daily counts go after a week.
create or replace function public.ci_prune_alerts()
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  delete from dm_reports where decided_at < now() - interval '1 year';
  delete from syndicate_reports where decided_at < now() - interval '1 year';
  delete from syndicate_requests where declined_at < now() - interval '30 days' or created_at < now() - interval '60 days';
  delete from board_mix x where not exists (select 1 from syndicate_members m where m.user_id = x.user_id and m.show_own);
  delete from syndicate_said where day < ny_today() - 8;
  delete from ci_alerts where (read_at is not null and read_at < now() - interval '14 days') or (read_at is null and created_at < now() - interval '28 days');
  get diagnostics n = row_count;
  return n;
end $$;

-- As before, with this week's messages from the daily counts.
create or replace function public.admin_syndicates()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform need_admin();
  return jsonb_build_object(
    'total', (select count(*) from syndicates where closed_at is null), 'people', (select count(*) from syndicate_members m join syndicates s on s.id = m.syndicate_id and s.closed_at is null),
    'active', (select count(distinct syndicate_id) from syndicate_messages where created_at > now() - interval '7 days' and note is null), 'week', (select coalesce(sum(n), 0) from syndicate_said where day > ny_today() - 7),
    'list', (select count(*) from syndicates where closed_at is null and wants_list),
    'reports', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', r.id, 'reason', r.reason, 'note', r.note, 'at', r.created_at, 'by', q.username, 'u', case when r.reported_name is not null then coalesce(p.username, r.reported_name) end, 'here', p.id is not null,
                   'about', r.about, 'messages', r.messages, 'open', s.id is not null and s.closed_at is null, 'now', case when s.id is not null then jsonb_build_object('name', s.name, 'bio', s.bio, 'people', (select count(*) from syndicate_members where syndicate_id = s.id)) end,
                   'others', (select count(distinct o.reporter) from syndicate_reports o where o.syndicate_id = r.syndicate_id and o.reporter is distinct from r.reporter))) order by r.created_at)
                 from syndicate_reports r left join syndicates s on s.id = r.syndicate_id left join profiles p on p.id = r.reported left join profiles q on q.id = r.reporter where r.decided_at is null), '[]'::jsonb),
    'closed', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'at', s.closed_at, 'people', (select count(*) from syndicate_members where syndicate_id = s.id)) order by s.closed_at desc) from syndicates s where s.closed_at is not null), '[]'::jsonb));
end $$;
