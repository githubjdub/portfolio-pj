-- Private messages between members who follow each other.
--   * Both have to follow each other. The sender needs a username and a confirmed email.
--   * Anyone can turn messages off, delete what they wrote (gone for both), or remove a conversation from their list.
--   * Blocking someone ends both follows and stops messages, new follows, comments on each other's posts and alerts about replies.
--   * Reporting keeps a copy of the reported messages for the Folio team. The team never sees anything else of a conversation,
--     and can stop someone from sending messages.
--   * Limits against spam: five messages to someone who never answered, a few new conversations a day, no links in a first week.
-- Members never read or write these tables directly, only through the functions below. A deleted account takes its
-- conversations with it.
-- Run after 20270323000000_market_news.sql. Safe to run more than once.

-- ---------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------
create table if not exists public.dm_messages (
  id         bigint generated always as identity primary key,
  sender     uuid not null references auth.users (id) on delete cascade,
  recipient  uuid not null references auth.users (id) on delete cascade,
  body       text not null default '' check (char_length(body) <= 1000),
  share      jsonb,                                    -- a stock {k: 'stock', t} or a trade {k: 'trade', t, s: 'buy' | 'sell', d}
  key        uuid,                                     -- made by the page, so a message that is sent again after a lost answer isn't there twice
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  check (sender <> recipient),
  check (body <> '' or share is not null or removed_at is not null)
);
create index if not exists dm_messages_pair on public.dm_messages (least(sender, recipient), greatest(sender, recipient), id);
create index if not exists dm_messages_to on public.dm_messages (recipient, sender, id);
create index if not exists dm_messages_from on public.dm_messages (sender, created_at);
create index if not exists dm_messages_at on public.dm_messages (created_at);
create unique index if not exists dm_messages_key on public.dm_messages (sender, key) where key is not null;

-- A conversation has two rows, one for how each of the two sees it. The numbers are messages: "up to this one".
create table if not exists public.dm_chats (
  me      uuid not null references auth.users (id) on delete cascade,
  them    uuid not null references auth.users (id) on delete cascade,
  last    bigint not null default 0,                   -- the newest one
  seen    bigint not null default 0,                   -- what I've seen
  told    bigint not null default 0,                   -- what my phone told me about
  cleared bigint not null default 0,                   -- what was in it when I removed the conversation from my list
  primary key (me, them)
);
create index if not exists dm_chats_list on public.dm_chats (me, last desc);

create table if not exists public.dm_settings (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  who        text not null default 'follows' check (who in ('follows', 'nobody')),
  stopped_at timestamptz,                              -- the team stopped them from sending messages
  updated_at timestamptz not null default now()
);

create table if not exists public.member_blocks (
  blocker    uuid not null references auth.users (id) on delete cascade,
  blocked    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked),
  check (blocker <> blocked)
);
create index if not exists member_blocks_blocked on public.member_blocks (blocked);

-- Settled reports are deleted after a year, see ci_prune_alerts() below.
create table if not exists public.dm_reports (
  id            bigint generated always as identity primary key,
  reporter      uuid references auth.users (id) on delete set null,
  reported      uuid references auth.users (id) on delete set null,
  reported_name text not null,
  reason        text not null check (reason in ('spam', 'abuse', 'scam', 'other')),
  note          text check (char_length(note) <= 500),
  messages      jsonb not null,                        -- a copy of what they sent: [{id, at, body, share}]
  created_at    timestamptz not null default now(),
  decided_at    timestamptz,
  decision      text check (decision in ('none', 'stop'))
);
create unique index if not exists dm_reports_open on public.dm_reports (reporter, reported) where decided_at is null;
create index if not exists dm_reports_about on public.dm_reports (reported, created_at);

do $$ declare t text; begin
  foreach t in array array['dm_messages', 'dm_chats', 'dm_settings', 'member_blocks', 'dm_reports'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------------
-- Who can write to whom
-- ---------------------------------------------------------------------------------------------------
create or replace function public.is_blocked(p_a uuid, p_b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from member_blocks where (blocker = p_a and blocked = p_b) or (blocker = p_b and blocked = p_a));
$$;

-- What a member has to sort out before they can write to anyone, or 'ok'.
create or replace function public.dm_ready(p_me uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when not exists (select 1 from profiles where id = p_me and username is not null) then 'username'
    when not exists (select 1 from auth.users where id = p_me and email_confirmed_at is not null) then 'email'
    when exists (select 1 from dm_settings where user_id = p_me and stopped_at is not null) then 'stopped'
    when exists (select 1 from dm_settings where user_id = p_me and who = 'nobody') then 'off'
    else 'ok' end;
$$;

-- Why I can't write to this person right now, or 'ok'. Someone who blocked me looks like someone who turned messages off.
create or replace function public.dm_gate(p_me uuid, p_them uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from member_blocks where blocker = p_me and blocked = p_them) then 'blocked'
    when dm_ready(p_me) <> 'ok' then dm_ready(p_me)
    when exists (select 1 from member_blocks where blocker = p_them and blocked = p_me)
      or exists (select 1 from dm_settings where user_id = p_them and (who = 'nobody' or stopped_at is not null)) then 'closed'
    when not exists (select 1 from profile_follows where follower = p_me and followee = p_them) then 'follow'
    when not exists (select 1 from profile_follows where follower = p_them and followee = p_me) then 'follow_back'
    -- Someone who never answered hears from me five times at most, also when I delete some of it.
    when not exists (select 1 from dm_messages where sender = p_them and recipient = p_me)
     and (select count(*) from dm_messages where sender = p_me and recipient = p_them) >= 5 then 'wait'
    else 'ok' end;
$$;
revoke execute on function public.is_blocked(uuid, uuid), public.dm_ready(uuid), public.dm_gate(uuid, uuid) from public, anon, authenticated;

-- The other person: public, or someone I already follow, blocked or have a conversation with.
create or replace function public.dm_person(p_name text)
returns public.profiles language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  p public.profiles;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Log in to see your messages.'; end if;
  select * into p from profiles where username = lower(btrim(coalesce(p_name, '')));
  if p.id = me then raise exception 'self' using errcode = 'P0001', hint = 'That’s you.'; end if;
  if p.id is null or not (p.is_public or exists (select 1 from profile_follows f where f.follower = me and f.followee = p.id)
      or exists (select 1 from member_blocks b where b.blocker = me and b.blocked = p.id) or exists (select 1 from dm_chats c where c.me = p.id and c.them = auth.uid())) then
    raise exception 'not_found' using errcode = 'P0001', hint = 'That profile is private or doesn’t exist.';
  end if;
  return p;
end $$;
revoke execute on function public.dm_person(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------
-- Reading and writing
-- ---------------------------------------------------------------------------------------------------
-- My conversations, newest first, with how many messages are new; whether I can write at all; and whom I blocked.
create or replace function public.dm_list()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when auth.uid() is not null then jsonb_build_object(
    'ready', dm_ready(auth.uid()),
    'who', coalesce((select who from dm_settings where user_id = auth.uid()), 'follows'),
    'blocked', coalesce((select jsonb_agg(jsonb_build_object('u', p.username, 'name', case when p.is_public then nullif(p.display_name, '') end) order by b.created_at desc)
                         from member_blocks b join profiles p on p.id = b.blocked where b.blocker = auth.uid()), '[]'::jsonb),
    'chats', coalesce((select jsonb_agg(x.chat order by x.last desc) from (
      select c.last, jsonb_build_object('u', p.username, 'name', case when p.is_public then nullif(p.display_name, '') end,
               'new', (select count(*) from (select 1 from dm_messages n where n.recipient = c.me and n.sender = c.them and n.id > greatest(c.seen, c.cleared) and n.removed_at is null limit 10) q),
               'last', jsonb_strip_nulls(jsonb_build_object('id', m.id, 'me', m.sender = c.me, 'at', m.created_at, 'text', left(nullif(m.body, ''), 160), 'share', m.share, 'gone', case when m.removed_at is not null then true end))) as chat
      from dm_chats c join profiles p on p.id = c.them
      join lateral (select * from dm_messages m where least(m.sender, m.recipient) = least(c.me, c.them) and greatest(m.sender, m.recipient) = greatest(c.me, c.them) and m.id > c.cleared order by m.id desc limit 1) m on true
      where c.me = auth.uid() and c.last > c.cleared and not exists (select 1 from member_blocks b where b.blocker = c.me and b.blocked = c.them)
      order by c.last desc limit 60) x), '[]'::jsonb)) end;
$$;

-- One conversation. p_after: only what came after that message, for an open conversation that keeps itself up to date (with
-- the messages that were deleted lately). p_before: older ones. p_seen: they're on the screen, so they aren't new anymore.
create or replace function public.dm_open(p_name text, p_after bigint default null, p_before bigint default null, p_seen boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  p public.profiles := dm_person(p_name);
  c public.dm_chats;
  found_rows jsonb;
  oldest bigint;
  newest bigint;
  from_id bigint;
begin
  select * into c from dm_chats where dm_chats.me = auth.uid() and dm_chats.them = p.id;
  from_id := coalesce(c.cleared, 0);
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', x.id, 'me', x.sender = auth.uid(), 'at', x.created_at, 'text', nullif(x.body, ''), 'share', x.share,
                                                       'gone', case when x.removed_at is not null then true end)) order by x.id), min(x.id), max(x.id)
    into found_rows, oldest, newest
    from (select * from dm_messages m where least(m.sender, m.recipient) = least(auth.uid(), p.id) and greatest(m.sender, m.recipient) = greatest(auth.uid(), p.id)
            and m.id > greatest(from_id, coalesce(p_after, 0)) and (p_before is null or m.id < p_before)
          order by m.id desc limit case when p_after is null then 40 else 200 end) x;
  if coalesce(p_seen, true) and newest > c.seen then
    update dm_chats set seen = newest, told = greatest(told, newest) where dm_chats.me = auth.uid() and dm_chats.them = p.id;
  end if;
  return jsonb_build_object('u', p.username, 'name', case when p.is_public then nullif(p.display_name, '') end, 'gate', dm_gate(auth.uid(), p.id),
    'rows', coalesce(found_rows, '[]'::jsonb),
    'more', p_after is null and exists (select 1 from dm_messages m where least(m.sender, m.recipient) = least(auth.uid(), p.id) and greatest(m.sender, m.recipient) = greatest(auth.uid(), p.id)
                                          and m.id > from_id and m.id < oldest),
    'gone', case when p_after is null then '[]'::jsonb else coalesce((select jsonb_agg(m.id) from dm_messages m where least(m.sender, m.recipient) = least(auth.uid(), p.id) and greatest(m.sender, m.recipient) = greatest(auth.uid(), p.id)
                                          and m.id > from_id and m.id <= p_after and m.removed_at > now() - interval '1 day'), '[]'::jsonb) end);
end $$;

-- People I can start a conversation with: we follow each other, and they take messages.
create or replace function public.dm_people()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('u', x.username, 'name', x.name) order by x.since desc), '[]'::jsonb) from (
    select p.username, case when p.is_public then nullif(p.display_name, '') end as name, greatest(a.created_at, b.created_at) as since
    from profile_follows a join profile_follows b on b.follower = a.followee and b.followee = a.follower join profiles p on p.id = a.followee
    where a.follower = auth.uid() and p.username is not null and not is_blocked(a.follower, a.followee)
      and not exists (select 1 from dm_settings s where s.user_id = p.id and (s.who = 'nobody' or s.stopped_at is not null))
    order by since desc limit 250) x;
$$;

create or replace function public.dm_send(p_name text, p_body text default '', p_share jsonb default null, p_key uuid default null, p_after bigint default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  p public.profiles := dm_person(p_name);
  txt text := btrim(regexp_replace(regexp_replace(replace(coalesce(p_body, ''), E'\r', ''), '[\x01-\x08\x0B-\x1F\x7F\u200B-\u200F\u202A-\u202E\u2066-\u2069]', '', 'g'), '\n{3,}', E'\n\n', 'g'), E' \n\t');
  card jsonb;
  gate text;
  problem text;
  fresh boolean;
  mid bigint;
begin
  perform pg_advisory_xact_lock(hashtext('folio-dm:' || uid::text));
  -- Sent before, but the answer got lost on the way.
  if p_key is not null and exists (select 1 from dm_messages where sender = uid and key = p_key) then return dm_open(p_name, p_after); end if;
  gate := dm_gate(uid, p.id);
  if gate <> 'ok' then
    raise exception '%', gate using errcode = 'P0001', hint = case gate
      when 'username' then 'Pick a username first, so people know who’s writing.'
      when 'email' then 'Confirm your email first. The link is in the message we sent you.'
      when 'stopped' then 'The Folio team turned off sending messages for your account.'
      when 'off' then 'You turned messages off. Turn them on in your profile to write to someone.'
      when 'blocked' then 'You blocked this member. Unblock them to write to them.'
      when 'closed' then 'This member isn’t taking messages right now.'
      when 'wait' then 'You can write more once they answer.'
      else 'You can message each other once you both follow each other.' end;
  end if;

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

  fresh := exists (select 1 from profiles where id = uid and created_at > now() - interval '7 days');
  if fresh and txt ~* '(https?://|www\.)' then
    raise exception 'links' using errcode = 'P0001', hint = 'You can send links once your account is a week old.';
  end if;
  if (select count(*) from dm_messages where sender = uid and created_at > now() - interval '1 day') >= (case when fresh then 60 else 500 end) then
    raise exception 'limit' using errcode = 'P0001', hint = 'That’s a lot of messages for one day. Try again tomorrow.';
  end if;
  if (select count(*) from dm_messages where sender = uid and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'slow' using errcode = 'P0001', hint = 'That’s a lot at once. Give it a minute.';
  end if;
  if not exists (select 1 from dm_messages where least(sender, recipient) = least(uid, p.id) and greatest(sender, recipient) = greatest(uid, p.id))
     and (select count(*) from (select recipient from dm_messages where sender = uid group by recipient having min(created_at) > now() - interval '1 day') q) >= (case when fresh then 5 else 20 end) then
    raise exception 'limit' using errcode = 'P0001', hint = 'That’s a lot of new conversations for one day. Try again tomorrow.';
  end if;

  insert into dm_messages (sender, recipient, body, share, key) values (uid, p.id, txt, card, p_key) returning id into mid;
  insert into dm_chats (me, them, last) values (uid, p.id, mid), (p.id, uid, mid) on conflict (me, them) do update set last = greatest(dm_chats.last, excluded.last);
  return dm_open(p_name, p_after);
end $$;

-- "Mark all read": everything up to that message. What came in after the list was on the screen stays new.
create or replace function public.dm_seen(p_upto bigint)
returns void language sql security definer set search_path = public as $$
  update dm_chats set seen = greatest(seen, least(last, p_upto)), told = greatest(told, least(last, p_upto)) where me = auth.uid() and seen < least(last, p_upto);
$$;

-- Deletes one of my own messages, for both of us.
create or replace function public.dm_delete(p_id bigint)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  update dm_messages set body = '', share = null, removed_at = now() where id = p_id and sender = auth.uid() and removed_at is null;
  return found;
end $$;

-- Removes a conversation from my list. It comes back when one of us writes again, without what was in it. What both
-- removed is deleted for good.
create or replace function public.dm_forget(p_name text)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  p public.profiles := dm_person(p_name);
begin
  update dm_chats set cleared = last, seen = greatest(seen, last), told = greatest(told, last) where me = uid and them = p.id;
  delete from dm_messages m where least(m.sender, m.recipient) = least(uid, p.id) and greatest(m.sender, m.recipient) = greatest(uid, p.id)
    and m.id <= (select min(cleared) from dm_chats where (me = uid and them = p.id) or (me = p.id and them = uid));
  return true;
end $$;

-- Who can write to me: people I follow who follow me back, or nobody.
create or replace function public.dm_allow(p_who text)
returns text language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Log in first.'; end if;
  if coalesce(p_who, '') not in ('follows', 'nobody') then raise exception 'bad' using errcode = 'P0001', hint = 'Pick who can message you.'; end if;
  insert into dm_settings (user_id, who) values (auth.uid(), p_who) on conflict (user_id) do update set who = excluded.who, updated_at = now();
  return p_who;
end $$;

revoke execute on function public.dm_list(), public.dm_open(text, bigint, bigint, boolean), public.dm_people(), public.dm_send(text, text, jsonb, uuid, bigint),
  public.dm_seen(bigint), public.dm_delete(bigint), public.dm_forget(text), public.dm_allow(text) from public, anon;
grant execute on function public.dm_list(), public.dm_open(text, bigint, bigint, boolean), public.dm_people(), public.dm_send(text, text, jsonb, uuid, bigint),
  public.dm_seen(bigint), public.dm_delete(bigint), public.dm_forget(text), public.dm_allow(text) to authenticated;

-- Which of these stocks other members show in public, for "You both own KO". Only what their profile shows anyway.
create or replace function public.stocks_shown(p_names text[], p_tickers text[])
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(x.username, x.both) filter (where x.both is not null), '{}'::jsonb) from (
    select p.username, (select jsonb_agg(upper(h ->> 't') order by n) from jsonb_array_elements(case when jsonb_typeof(v.snap -> 'holdings') = 'array' then v.snap -> 'holdings' else '[]'::jsonb end) with ordinality q(h, n)
                        where upper(h ->> 't') = any (p_tickers[1:300])) as both
    from profiles p join profile_showcase s on s.user_id = p.id cross join lateral (select visible_holdings(p.id, s.snapshot, s) as snap) v
    where p.username = any (p_names[1:50]) and p.is_public and s.enabled and s.holdings <> 'none') x;
$$;
revoke execute on function public.stocks_shown(text[], text[]) from public, anon;
grant execute on function public.stocks_shown(text[], text[]) to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- Blocking and reporting
-- ---------------------------------------------------------------------------------------------------
create or replace function public.member_block(p_name text, p_on boolean default true)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  p public.profiles := dm_person(p_name);
begin
  if not coalesce(p_on, true) then delete from member_blocks where blocker = uid and blocked = p.id; return false; end if;
  if (select count(*) from member_blocks where blocker = uid) >= 1000 then raise exception 'limit' using errcode = 'P0001', hint = 'That’s the most people you can block.'; end if;
  insert into member_blocks (blocker, blocked) values (uid, p.id) on conflict do nothing;
  delete from profile_follows where (follower = uid and followee = p.id) or (follower = p.id and followee = uid);
  return true;
end $$;

-- p_message: one message, or none for the last ten they sent me.
create or replace function public.dm_report(p_name text, p_reason text default 'other', p_note text default null, p_message bigint default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  p public.profiles := dm_person(p_name);
  why text := case when p_reason in ('spam', 'abuse', 'scam') then p_reason else 'other' end;
  told text := left(nullif(btrim(regexp_replace(coalesce(p_note, ''), '[\x01-\x08\x0B-\x1F\x7F]', '', 'g')), ''), 500);
  copy jsonb;
begin
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', x.id, 'at', x.created_at, 'text', nullif(x.body, ''), 'share', x.share)) order by x.id) into copy
    from (select * from dm_messages m where m.recipient = uid and m.sender = p.id and m.removed_at is null and (p_message is null or m.id = p_message)
            and m.id > coalesce((select cleared from dm_chats where me = uid and them = p.id), 0) order by m.id desc limit 10) x;
  if copy is null then raise exception 'empty' using errcode = 'P0001', hint = 'There’s no message from them to report. You can still block them.'; end if;
  perform pg_advisory_xact_lock(hashtext('folio-dm-report:' || uid::text));
  if (select count(*) from dm_reports where reporter = uid and created_at > now() - interval '1 day') >= 10 then
    raise exception 'limit' using errcode = 'P0001', hint = 'Thanks. That’s enough reports for one day.';
  end if;
  -- A second report about the same person adds to the first while nobody has looked at it yet.
  insert into dm_reports (reporter, reported, reported_name, reason, note, messages) values (uid, p.id, p.username, why, told, copy)
  on conflict (reporter, reported) where decided_at is null do update set reason = excluded.reason, note = coalesce(excluded.note, dm_reports.note), created_at = now(),
    messages = (select jsonb_agg(z.m order by (z.m ->> 'id')::bigint) from (select distinct on (m ->> 'id') m from jsonb_array_elements(excluded.messages || dm_reports.messages) m) z);
  return true;
end $$;
revoke execute on function public.member_block(text, boolean), public.dm_report(text, text, text, bigint) from public, anon;
grant execute on function public.member_block(text, boolean), public.dm_report(text, text, text, bigint) to authenticated;

-- The daily clean-up of old alerts deletes settled reports too, a year after they were settled.
create or replace function public.ci_prune_alerts()
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  delete from dm_reports where decided_at < now() - interval '1 year';
  delete from ci_alerts where (read_at is not null and read_at < now() - interval '14 days') or (read_at is null and created_at < now() - interval '28 days');
  get diagnostics n = row_count;
  return n;
end $$;

-- Studio: the reports waiting for a look, whose messages are stopped, and how much is written (only totals).
create or replace function public.admin_dm_reports()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then raise exception 'admins only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'week', (select count(*) from dm_messages where created_at > now() - interval '7 days'),
    'people', (select count(distinct sender) from dm_messages where created_at > now() - interval '7 days'),
    'list', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'u', coalesce(p.username, r.reported_name), 'here', p.id is not null, 'by', q.username, 'reason', r.reason, 'note', r.note, 'messages', r.messages, 'at', r.created_at,
                 'stopped', exists (select 1 from dm_settings s where s.user_id = r.reported and s.stopped_at is not null),
                 'others', (select count(distinct o.reporter) from dm_reports o where o.reported = r.reported and o.reporter is distinct from r.reporter)) order by r.created_at)
      from dm_reports r left join profiles p on p.id = r.reported left join profiles q on q.id = r.reporter where r.decided_at is null), '[]'::jsonb),
    'stopped', coalesce((select jsonb_agg(jsonb_build_object('u', p.username, 'at', s.stopped_at) order by s.stopped_at desc) from dm_settings s join profiles p on p.id = s.user_id where s.stopped_at is not null), '[]'::jsonb));
end $$;

-- p_stop: they can't send messages anymore, which also settles the other reports about them. They're told in their Inbox.
create or replace function public.admin_dm_decide(p_id bigint, p_stop boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.dm_reports;
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then raise exception 'admins only' using errcode = '42501'; end if;
  select * into r from dm_reports where id = p_id and decided_at is null;
  if r.id is null then return admin_dm_reports(); end if;
  update dm_reports set decided_at = now(), decision = case when p_stop then 'stop' else 'none' end where decided_at is null and (id = r.id or (p_stop and reported = r.reported));
  if p_stop and r.reported is not null and not exists (select 1 from dm_settings where user_id = r.reported and stopped_at is not null) then
    insert into dm_settings (user_id, stopped_at) values (r.reported, now()) on conflict (user_id) do update set stopped_at = now(), updated_at = now();
    insert into admin_actions (admin_id, target_user_id, action, detail) values (auth.uid(), r.reported, 'stop_messages', jsonb_build_object('reason', r.reason));
  end if;
  return admin_dm_reports();
end $$;

create or replace function public.admin_dm_allow(p_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare them uuid;
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then raise exception 'admins only' using errcode = '42501'; end if;
  update dm_settings s set stopped_at = null, updated_at = now() from profiles p where p.id = s.user_id and p.username = lower(btrim(coalesce(p_name, ''))) and s.stopped_at is not null returning s.user_id into them;
  if them is not null then insert into admin_actions (admin_id, target_user_id, action) values (auth.uid(), them, 'allow_messages'); end if;
  return admin_dm_reports();
end $$;
revoke execute on function public.admin_dm_reports(), public.admin_dm_decide(bigint, boolean), public.admin_dm_allow(text) from public, anon;
grant execute on function public.admin_dm_reports(), public.admin_dm_decide(bigint, boolean), public.admin_dm_allow(text) to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- Phones: who has a message they haven't seen for a minute or more. Each one is told once. Runs with the scheduled job.
-- ---------------------------------------------------------------------------------------------------
create or replace function public.dm_to_push()
returns table (user_id uuid, username text, name text, n integer) language sql security definer set search_path = public as $$
  with due as (
    select c.me, c.them, max(m.id) as newest, count(*)::int as n
    from dm_messages m join dm_chats c on c.me = m.recipient and c.them = m.sender
    where m.created_at between now() - interval '2 days' and now() - interval '1 minute' and m.removed_at is null and m.id > greatest(c.seen, c.told, c.cleared) and not is_blocked(c.me, c.them)
    group by c.me, c.them
  ), marked as (
    update dm_chats c set told = d.newest from due d where c.me = d.me and c.them = d.them returning c.me, c.them, d.n
  )
  select k.me, p.username, coalesce(case when p.is_public then nullif(p.display_name, '') end, '@' || p.username), k.n from marked k join profiles p on p.id = k.them;
$$;
revoke execute on function public.dm_to_push() from public, anon, authenticated;
grant execute on function public.dm_to_push() to service_role;

-- ---------------------------------------------------------------------------------------------------
-- The rest of Folio respects a block too
-- ---------------------------------------------------------------------------------------------------
-- As before, but not while one of the two has blocked the other.
create or replace function public.follow_member(name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  them uuid;
  cap integer;
  have integer;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in to follow people.'; end if;
  select id into them from public.profiles where username = lower(btrim(coalesce(name, ''))) and is_public;
  if them is null then raise exception 'not_found' using errcode = 'P0001', hint = 'That profile is private or doesn''t exist.'; end if;
  if them = me then raise exception 'self' using errcode = 'P0001', hint = 'You can''t follow yourself.'; end if;
  if exists (select 1 from public.member_blocks where blocker = me and blocked = them) then raise exception 'blocked' using errcode = 'P0001', hint = 'You blocked this member. Unblock them first.'; end if;
  if exists (select 1 from public.member_blocks where blocker = them and blocked = me) then raise exception 'blocked' using errcode = 'P0001', hint = 'You can’t follow this member.'; end if;
  perform pg_advisory_xact_lock(hashtext('folio-follow:' || me::text));
  if exists (select 1 from public.profile_follows where follower = me and followee = them) then
    return jsonb_build_object('following', true, 'count', public.follow_count(me), 'limit', public.follow_limit(me));
  end if;
  cap := public.follow_limit(me);
  have := public.follow_count(me);
  if have >= cap then
    raise exception 'follow_limit' using errcode = 'P0001',
      hint = format('You''re following %s of %s people.', have, cap), detail = cap::text;
  end if;
  insert into public.profile_follows (follower, followee) values (me, them);
  return jsonb_build_object('following', true, 'count', have + 1, 'limit', cap);
end $$;

-- As before, plus whether they follow me, whether I blocked them, and whether I can write to them (see dm_gate).
create or replace function public.member_follow_info(name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'followers', (select count(*) from public.profile_follows f join public.profiles q on q.id = f.follower where f.followee = p.id),
    'following', (select count(*) from public.profile_follows f join public.profiles q on q.id = f.followee where f.follower = p.id and q.is_public and q.username is not null),
    'i_follow', exists (select 1 from public.profile_follows f where f.follower = auth.uid() and f.followee = p.id),
    'notify', exists (select 1 from public.profile_follows f where f.follower = auth.uid() and f.followee = p.id and f.notify),
    'follows_me', exists (select 1 from public.profile_follows f where f.follower = p.id and f.followee = auth.uid()),
    'blocked', exists (select 1 from public.member_blocks b where b.blocker = auth.uid() and b.blocked = p.id),
    'message', case when auth.uid() is null or auth.uid() = p.id then null else public.dm_gate(auth.uid(), p.id) end,
    'posting', public.posts_visible(p.id))
  from public.profiles p
  where p.username = lower(btrim(coalesce(name, ''))) and (p.is_public or p.id = auth.uid());
$$;

-- As before, but closed while one of the two has blocked the other.
create or replace function public.comment_gate(p_owner uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when coalesce((select who from public.comment_settings where user_id = p_owner), 'everyone') = 'off' or public.is_blocked(p_owner, auth.uid()) then 'off'
    when auth.uid() is null then 'sign_in'
    when not exists (select 1 from public.profiles where id = auth.uid() and username is not null) then 'username'
    when auth.uid() = p_owner then 'ok'
    when (select who from public.comment_settings where user_id = p_owner) = 'followers'
         and not exists (select 1 from public.profile_follows f where f.follower = auth.uid() and f.followee = p_owner) then 'followers'
    else 'ok' end;
$$;
revoke execute on function public.comment_gate(uuid) from public, anon, authenticated;

-- A reply from someone they blocked, under another member's post, doesn't reach their alerts.
create or replace function public.ci_alerts_unblocked()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from member_blocks b join post_comments c on c.author = b.blocked where b.blocker = new.user_id and c.id = nullif(split_part(new.trade_id, '-', 2), '')::bigint) then return null; end if;
  return new;
end $$;
revoke execute on function public.ci_alerts_unblocked() from public, anon, authenticated;
drop trigger if exists ci_alerts_unblocked on public.ci_alerts;
create trigger ci_alerts_unblocked before insert on public.ci_alerts for each row when (new.source = 'comment' and new.trade_id ~ '^cmt-[0-9]+-') execute function public.ci_alerts_unblocked();

-- As before, without people one of the two has blocked.
create or replace function public.feed_suggestions(lim integer default 6)
returns table (username text, display_name text, is_pro boolean, followers bigint, ret numeric, confirmed boolean)
language sql stable security definer set search_path = public as $$
  with best as (
    select distinct on (x.uid) x.uid, x.ret, x.confirmed
    from (select c.user_id as uid, c.value as ret, true as confirmed from public.board_counted('1Y') c where c.value > 0 and c.as_of >= public.ny_today() - 10
          union all select s.user_id, s.value, false from public.shared_returns('1Y') s) x
    order by x.uid, x.confirmed desc
  )
  select p.username, p.display_name, p.plan = 'pro',
         (select count(*) from public.profile_follows f where f.followee = p.id),
         b.ret, coalesce(b.confirmed, false)
  from public.profiles p join public.profile_showcase s on s.user_id = p.id left join best b on b.uid = p.id
  where p.is_public and p.username is not null and s.enabled and s.post_activity
    and p.id is distinct from auth.uid()
    and not exists (select 1 from public.profile_follows f where f.follower = auth.uid() and f.followee = p.id)
    and not public.is_blocked(p.id, auth.uid())
  order by coalesce(b.ret > 0, false) desc, coalesce(b.confirmed, false) desc, case when b.ret > 0 then b.ret end desc nulls last, 4 desc, s.updated_at desc
  limit least(greatest(coalesce(lim, 6), 1), 20);
$$;

-- Members are told when the team stops or allows their messages.
create or replace function public.my_account_activity()
returns table (id bigint, action text, detail jsonb, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.id, a.action,
         jsonb_strip_nulls(case a.action
           when 'set_plan' then jsonb_build_object('from', a.detail->'from', 'to', a.detail->'to', 'interval', a.detail->'interval', 'note', a.detail->'note')
           when 'set_username' then jsonb_build_object('from', a.detail->'from', 'to', a.detail->'to', 'note', a.detail->'note')
           when 'moderate_profile' then jsonb_build_object('cleared', a.detail->'cleared', 'made_private', a.detail->'made_private', 'note', a.detail->'note')
           when 'remove_comment' then jsonb_build_object('text', a.detail->'text')
           when 'stop_messages' then '{}'::jsonb
           when 'allow_messages' then '{}'::jsonb
           else jsonb_build_object('trades_before', a.detail->'trades_before', 'trades_after', a.detail->'trades_after', 'note', a.detail->'note')
         end),
         a.created_at
  from public.admin_actions a
  where auth.uid() is not null
    and a.target_user_id = auth.uid()
    and a.admin_id is distinct from auth.uid()
    and a.action in ('edit_portfolio', 'set_plan', 'set_username', 'moderate_profile', 'remove_comment', 'stop_messages', 'allow_messages')
  order by a.created_at desc
  limit 50;
$$;
