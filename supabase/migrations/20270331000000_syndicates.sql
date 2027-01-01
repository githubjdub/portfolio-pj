-- Syndicates: a small private group of people who compare notes about investing.
--   * For talking and comparing only. Nobody pools money, trades as a group or pays to get in. The page shows that with every description,
--     names and descriptions that ask for money are refused, and the Folio team can close a syndicate that breaks the rules.
--   * Anyone can start one, with room for 5 people. While its founder has Pro there's room for 50. When Pro ends everything stays and
--     everyone stays: only new people and a new crest wait, until the founder has Pro again or hands over to someone who does.
--   * One at a time. People join with the link, or they ask and the founder or a co-lead says yes.
--   * What the others see of a member's portfolio is off until the member turns it on: their return, what they own, new trades, new badges.
--     Only names and percent, never an amount. Turning it off takes it away at once, from the chat too.
--   * A new member reads the chat from the day they join. The Folio team sees only what's reported.
-- Members never read or write these tables directly, only through the functions below. A deleted account takes what it wrote with it.
-- Run after 20270330000000_daily_checkins.sql. Safe to run more than once.

-- ---------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------
create table if not exists public.syndicates (
  id          bigint generated always as identity primary key,
  name        text not null check (char_length(name) between 2 and 24),
  bio         text not null default '' check (char_length(bio) <= 140),
  symbol      text not null check (symbol ~ '^[a-z]{2,12}$'),                       -- the crest
  shape       text not null check (shape ~ '^[a-z]{2,12}$'),
  color       text not null check (color ~ '^[a-z]{2,12}$'),
  entry       text not null default 'link' check (entry in ('link', 'ask')),        -- everyone with the link, or who the founder or a co-lead says yes to
  code        text not null unique check (code ~ '^[a-hjkmnp-z2-9]{10}$'),          -- in the link; no letters that look like numbers
  wants_list  boolean not null default false,                                       -- would like to be found by anyone, once that opens
  offer_by    uuid references auth.users (id) on delete set null,                   -- a co-lead with Pro who offers to lead
  offer_at    timestamptz,                                                          -- since when, or when the founder last said not now
  created_at  timestamptz not null default now(),
  closed_at   timestamptz                                                           -- closed by the Folio team
);

create table if not exists public.syndicate_members (
  user_id       uuid primary key references auth.users (id) on delete cascade,      -- one syndicate at a time
  syndicate_id  bigint not null references public.syndicates (id) on delete cascade,
  role          text not null default 'member' check (role in ('founder', 'lead', 'scout', 'member')),
  joined_at     timestamptz not null default now(),
  agreed_at     timestamptz not null default now(),                                 -- to the house rules
  show_return   boolean not null default false,
  show_own      boolean not null default false,
  show_trades   boolean not null default false,
  show_badges   boolean not null default false,
  push          boolean not null default false,                                     -- new messages on their phone
  since         bigint not null default 0,                                          -- they read what came after this message
  seen          bigint not null default 0,
  told          bigint not null default 0,                                          -- what their phone told them about, and when
  told_at       timestamptz
);
create index if not exists syndicate_members_in on public.syndicate_members (syndicate_id, joined_at);
create unique index if not exists syndicate_members_founder on public.syndicate_members (syndicate_id) where role = 'founder';

create table if not exists public.syndicate_requests (
  id            bigint generated always as identity primary key,
  syndicate_id  bigint not null references public.syndicates (id) on delete cascade,
  user_id       uuid not null references auth.users (id) on delete cascade,
  invited_by    uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),                                 -- also when they agreed to the house rules
  declined_at   timestamptz,
  told          boolean not null default false,
  unique (syndicate_id, user_id)
);
create index if not exists syndicate_requests_who on public.syndicate_requests (user_id);

-- People who were removed. They can't come back with the link until the founder or a co-lead allows it.
create table if not exists public.syndicate_removed (
  syndicate_id  bigint not null references public.syndicates (id) on delete cascade,
  user_id       uuid not null references auth.users (id) on delete cascade,
  created_at    timestamptz not null default now(),
  primary key (syndicate_id, user_id)
);

create table if not exists public.syndicate_messages (
  id            bigint generated always as identity primary key,
  syndicate_id  bigint not null references public.syndicates (id) on delete cascade,
  author        uuid not null references auth.users (id) on delete cascade,
  body          text not null default '' check (char_length(body) <= 1000),
  share         jsonb,                      -- a stock {k: 'stock', t} or a trade {k: 'trade', t, s: 'buy' | 'sell', d}
  note          jsonb,                      -- written by Folio: {k: 'made' | 'joined' | 'lead'}, {k: 'trades', list: [{i, t, s, d}]}, {k: 'badges', list: [id]}
  day           date,                       -- of a note, in New York. One of a kind for each member and day
  key           uuid,                       -- made by the page, so a message that is sent again after a lost answer isn't there twice
  created_at    timestamptz not null default now(),
  removed_at    timestamptz,
  removed_by    uuid references auth.users (id) on delete set null,
  check (body <> '' or share is not null or note is not null or removed_at is not null),
  check (note is null or day is not null)
);
create index if not exists syndicate_messages_in on public.syndicate_messages (syndicate_id, id);
create index if not exists syndicate_messages_from on public.syndicate_messages (author, created_at);
create unique index if not exists syndicate_messages_key on public.syndicate_messages (author, key) where key is not null;
create unique index if not exists syndicate_messages_note on public.syndicate_messages (syndicate_id, author, (note ->> 'k'), day) where note is not null and removed_at is null;

create table if not exists public.syndicate_pins (
  id            bigint generated always as identity primary key,
  syndicate_id  bigint not null references public.syndicates (id) on delete cascade,
  author        uuid not null references auth.users (id) on delete cascade,
  kind          text not null check (kind in ('stock', 'fund', 'congress')),
  key           text not null check (char_length(key) between 1 and 24),            -- the ticker, the fund's or the member of Congress's id
  label         text check (char_length(label) <= 120),                             -- the name of a fund or a member of Congress
  why           text not null default '' check (char_length(why) <= 140),
  created_at    timestamptz not null default now(),
  unique (syndicate_id, kind, key)
);

-- Settled reports are deleted after a year, see ci_prune_alerts() below.
create table if not exists public.syndicate_reports (
  id            bigint generated always as identity primary key,
  reporter      uuid references auth.users (id) on delete set null,
  syndicate_id  bigint references public.syndicates (id) on delete set null,
  reported      uuid references auth.users (id) on delete set null,                 -- who wrote the message; nobody when it's about the syndicate
  reported_name text,
  reason        text not null check (reason in ('money', 'spam', 'abuse', 'scam', 'other')),
  note          text check (char_length(note) <= 500),
  about         jsonb not null,                                                     -- a copy: {name, bio, people}
  messages      jsonb not null default '[]'::jsonb,                                 -- a copy: [{id, u, at, text, share}]
  created_at    timestamptz not null default now(),
  decided_at    timestamptz,
  decision      text check (decision in ('none', 'stop', 'close'))
);
create index if not exists syndicate_reports_open on public.syndicate_reports (created_at) where decided_at is null;
create index if not exists syndicate_reports_from on public.syndicate_reports (reporter, created_at);

-- When a member first joined or started one. Kept when they leave, so Studio's comparison isn't only about those who stayed.
create table if not exists public.syndicate_first (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  at         timestamptz not null default now(),
  barred_at  timestamptz                                                            -- the Folio team closed one they led: they can't start or lead another
);

-- For members who show what they own: what share each stock was at the last close, worked out by the scheduled job.
create table if not exists public.board_mix (
  user_id       uuid primary key references auth.users (id) on delete cascade,
  portfolio_id  uuid references public.saved_portfolios (id) on delete cascade,
  as_of         date not null,
  mix           jsonb not null,             -- [[ticker, percent], …], largest first
  updated_at    timestamptz not null default now()
);

do $$ declare t text; begin
  foreach t in array array['syndicates', 'syndicate_members', 'syndicate_requests', 'syndicate_removed', 'syndicate_messages', 'syndicate_pins', 'syndicate_reports', 'syndicate_first', 'board_mix'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------------
-- The rules
-- ---------------------------------------------------------------------------------------------------
-- What a member has to sort out before they can be in one, or 'ok'. Private messages can be off.
create or replace function public.syn_ready(p_me uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when not exists (select 1 from profiles where id = p_me and username is not null) then 'username'
    when not exists (select 1 from auth.users where id = p_me and email_confirmed_at is not null) then 'email'
    when exists (select 1 from dm_settings where user_id = p_me and stopped_at is not null) then 'stopped'
    else 'ok' end;
$$;

create or replace function public.syn_pro(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select has_pro(p) or p.is_admin from profiles p where p.id = p_user), false);
$$;

-- How many people fit.
create or replace function public.syn_room(p_id bigint)
returns integer language sql stable security definer set search_path = public as $$
  select case when syn_pro((select user_id from syndicate_members where syndicate_id = p_id and role = 'founder')) then 50 else 5 end;
$$;

create or replace function public.syn_code()
returns text language sql volatile set search_path = public as $$
  select string_agg(substr('abcdefghjkmnpqrstuvwxyz23456789', 1 + get_byte(r.b, n) % 31, 1), '')
  from (select uuid_send(gen_random_uuid()) b) r, unnest('{0,1,2,3,4,5,10,11,12,13}'::int[]) n;
$$;

-- Tidy text: no control characters, single spaces, one line.
create or replace function public.syn_line(p_text text)
returns text language sql immutable set search_path = public as $$
  select btrim(regexp_replace(regexp_replace(coalesce(p_text, ''), '[\x01-\x1F\x7F]', ' ', 'g'), '[\s\u200B-\u200F\u202A-\u202E\u2066-\u2069]+', ' ', 'g'));
$$;

-- Null when a name, a description or a pin's reason is fine, else a message for the person writing it. "We never pool money" is fine,
-- "let's pool our money" isn't.
create or replace function public.syn_text_problem(p_text text, p_name boolean default false)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  t text := lower(coalesce(p_text, ''));
  said text := regexp_replace(t, '\m(no|never|not|nobody|none|zero|without|don.?t|doesn.?t|won.?t|can.?t|cannot)\M[^.!?,;:]{0,40}', ' ', 'g');
begin
  if t = '' then return null; end if;
  if t ~ '(https?:|www\.|[a-z0-9-]\.(com|net|org|io|me|co|app|gg|xyz|info|link)\M)' then return 'Please leave out links.'; end if;
  if p_name and looks_official(t) then return 'Names can’t look like they come from Folio.'; end if;
  if (p_name and not text_is_clean(t)) or comment_problem(t) is not null then return 'Please keep it friendly: one of those words isn’t allowed on Folio.'; end if;
  if said ~ '\m(pool|pooled|pooling|combine|combining|chip in)\M.{0,30}\m(money|funds?|cash|capital|savings|dollars?)\M' or said ~ '\m(pooled|joint|shared) (fund|account|pot)\M' then
    return 'Syndicates never pool money. Please change that part.';
  end if;
  if said ~ '\$ ?[0-9][0-9,.]*k? ?(to (join|enter|get in)|entry|buy.?in|(a|per|each|/) ?(month|mo|week|wk|year|yr|person|head|member))'
     or said ~ '\m(entry|entrance|joining|join|membership|sign.?up|monthly) fees?\M'
     or said ~ '\m(venmo|zelle|cash ?app|paypal|western union|gift ?cards?|usdt|wallet address)\M'
     or said ~ '\mguaranteed?\M.{0,20}\m(returns?|profits?|gains?|income|wins?)\M' or said ~ '\mrisk.?free (returns?|profits?|gains?|money)\M'
     or said ~ '\m(double|triple|[0-9]+x) your (money|investment|portfolio)\M' then
    return 'Syndicates never ask for money or promise returns. Please change that part.';
  end if;
  return null;
end $$;
revoke execute on function public.syn_ready(uuid), public.syn_pro(uuid), public.syn_room(bigint), public.syn_code(), public.syn_line(text), public.syn_text_problem(text, boolean) from public, anon, authenticated;

-- My place in one that's open. p_lead: only for its founder and co-leads.
create or replace function public.syn_me(p_lead boolean default false)
returns public.syndicate_members language plpgsql stable security definer set search_path = public as $$
declare m public.syndicate_members;
begin
  if auth.uid() is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Log in first.'; end if;
  select * into m from syndicate_members where user_id = auth.uid();
  if m.user_id is null then raise exception 'not_in' using errcode = 'P0001', hint = 'You’re not in this syndicate anymore.'; end if;
  if exists (select 1 from syndicates where id = m.syndicate_id and closed_at is not null) then raise exception 'closed' using errcode = 'P0001', hint = 'The Folio team closed this syndicate.'; end if;
  if p_lead and m.role not in ('founder', 'lead') then raise exception 'lead' using errcode = 'P0001', hint = 'Only the founder and co-leads can do that.'; end if;
  return m;
end $$;

-- Someone in my syndicate.
create or replace function public.syn_person(p_me public.syndicate_members, p_name text)
returns public.syndicate_members language plpgsql stable security definer set search_path = public as $$
declare m public.syndicate_members;
begin
  select x.* into m from syndicate_members x join profiles p on p.id = x.user_id where x.syndicate_id = p_me.syndicate_id and p.username = lower(btrim(coalesce(p_name, '')));
  if m.user_id is null then raise exception 'person' using errcode = 'P0001', hint = 'They’re not in this syndicate anymore.'; end if;
  return m;
end $$;

-- Who leads when the founder leaves: a co-lead with Pro, else a co-lead, else whoever has been in it longest.
create or replace function public.syn_next(p_id bigint, p_but uuid default null)
returns uuid language sql stable security definer set search_path = public as $$
  select m.user_id from syndicate_members m where m.syndicate_id = p_id and m.user_id is distinct from p_but
  order by (m.role = 'lead') desc, (m.role = 'lead' and syn_pro(m.user_id)) desc, m.joined_at, m.user_id limit 1;
$$;

-- A line Folio writes in the chat. A second one of its kind on the same day isn't needed.
create or replace function public.syn_note(p_id bigint, p_user uuid, p_note jsonb)
returns void language sql security definer set search_path = public as $$
  insert into syndicate_messages (syndicate_id, author, note, day) values (p_id, p_user, p_note, ny_today()) on conflict do nothing;
$$;

-- Results and shares that nobody is shown anymore are deleted.
create or replace function public.syn_tidy(p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from board_mix where user_id = p_user and not exists (select 1 from syndicate_members m where m.user_id = p_user and m.show_own);
  delete from board_perf b using profiles p where p.id = p_user and b.user_id = p_user and not board_in(p)
    and not exists (select 1 from syndicate_members m where m.user_id = p_user and m.show_return);
end $$;

-- Someone left, was removed or deleted their account: what Folio wrote about their portfolio goes too, and a syndicate without a founder
-- gets a new one. The last one out closes the door.
create or replace function public.syndicate_left()
returns trigger language plpgsql security definer set search_path = public as $$
declare who uuid;
begin
  if not exists (select 1 from syndicates where id = old.syndicate_id) then return null; end if;
  update syndicate_messages set note = note - 'list', removed_at = now() where syndicate_id = old.syndicate_id and author = old.user_id and note ->> 'k' in ('trades', 'badges') and removed_at is null;
  perform syn_tidy(old.user_id);
  update syndicates set offer_by = null, offer_at = null where id = old.syndicate_id and offer_by = old.user_id;
  who := syn_next(old.syndicate_id);
  if who is null then delete from syndicates where id = old.syndicate_id; return null; end if;
  if old.role = 'founder' and exists (select 1 from syndicates where id = old.syndicate_id and closed_at is null) then
    update syndicate_members set role = 'founder' where user_id = who;
    update syndicates set offer_by = null, offer_at = null where id = old.syndicate_id;
    perform syn_note(old.syndicate_id, who, '{"k": "lead"}');
  end if;
  return null;
end $$;
drop trigger if exists syndicate_left on public.syndicate_members;
create trigger syndicate_left after delete on public.syndicate_members for each row execute function public.syndicate_left();
revoke execute on function public.syn_me(boolean), public.syn_person(public.syndicate_members, text), public.syn_next(bigint, uuid), public.syn_note(bigint, uuid, jsonb), public.syn_tidy(uuid), public.syndicate_left() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------
-- What the page shows
-- ---------------------------------------------------------------------------------------------------
-- Changes when anything but the chat does, so an open page knows when to ask for the rest again.
create or replace function public.syn_stamp(p_id bigint)
returns text language sql stable security definer set search_path = public as $$
  select md5(concat_ws('|', to_jsonb(s)::text, syn_room(s.id),
    (select string_agg(concat_ws(',', m.user_id, m.role, m.show_return, m.show_own, m.show_trades, m.show_badges, m.push, p.username, p.display_name, p.is_public), ';' order by m.user_id)
       from syndicate_members m join profiles p on p.id = m.user_id where m.syndicate_id = s.id),
    (select string_agg(concat_ws(',', i.id, i.why), ';' order by i.id) from syndicate_pins i where i.syndicate_id = s.id),
    (select string_agg(concat_ws(',', r.id, r.declined_at), ';' order by r.id) from syndicate_requests r where r.syndicate_id = s.id),
    (select string_agg(x.user_id::text, ';' order by x.user_id) from syndicate_removed x where x.syndicate_id = s.id)))
  from syndicates s where s.id = p_id;
$$;

-- Who of the others owns these stocks, of those who show what they own: {ticker: [username, …]}.
create or replace function public.syn_owners(p_me public.syndicate_members, p_tickers text[])
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(z.t, z.who), '{}'::jsonb) from (
    select e.t, jsonb_agg(p.username order by e.w desc, p.username) as who
    from syndicate_members m join profiles p on p.id = m.user_id join board_mix x on x.user_id = m.user_id and x.portfolio_id = profile_portfolio(m.user_id)
      cross join lateral (select q ->> 0 as t, (q ->> 1)::numeric as w from jsonb_array_elements(x.mix) q) e
    where m.syndicate_id = p_me.syndicate_id and m.user_id <> p_me.user_id and m.show_own and e.t = any (p_tickers)
      and not exists (select 1 from holding_hidden h where h.user_id = m.user_id and h.ticker = e.t)
    group by e.t) z;
$$;

-- My syndicate, or what I need before I can be in one. p_stamp: what the page has. When that's still right, only what's new comes back.
create or replace function public.my_syndicate(p_stamp text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  m public.syndicate_members;
  s public.syndicates;
  leads boolean;
  room integer;
  stamp text;
  light jsonb;
begin
  if uid is null then return null; end if;
  select * into m from syndicate_members where user_id = uid;
  if m.user_id is null then
    return jsonb_strip_nulls(jsonb_build_object('ready', syn_ready(uid), 'pro', syn_pro(uid), 'barred', (select true from syndicate_first where user_id = uid and barred_at is not null),
      'asked', (select jsonb_build_object('name', x.name, 'symbol', x.symbol, 'shape', x.shape, 'color', x.color, 'code', x.code, 'at', r.created_at, 'declined', r.declined_at)
                from syndicate_requests r join syndicates x on x.id = r.syndicate_id where r.user_id = uid and x.closed_at is null order by r.created_at desc limit 1)));
  end if;
  select * into s from syndicates where id = m.syndicate_id;
  if s.closed_at is not null then
    return jsonb_build_object('ready', syn_ready(uid), 'closed', s.closed_at, 'name', s.name, 'symbol', s.symbol, 'shape', s.shape, 'color', s.color, 'role', m.role);
  end if;

  leads := m.role in ('founder', 'lead');
  stamp := syn_stamp(s.id);
  light := jsonb_strip_nulls(jsonb_build_object('stamp', stamp, 'let_in', case when m.seen < m.since then true end,
    'new', (select count(*) from (select 1 from syndicate_messages x where x.syndicate_id = s.id and x.id > greatest(m.seen, m.since) and x.note is null and x.removed_at is null and x.author <> uid
                                    and not exists (select 1 from member_blocks b where b.blocker = uid and b.blocked = x.author) limit 10) q),
    'last', (select jsonb_build_object('id', x.id, 'u', p.username, 'name', case when p.is_public then nullif(p.display_name, '') end, 'at', x.created_at, 'text', left(nullif(x.body, ''), 160), 'share', x.share, 'note', x.note,
                                       'gone', case when x.removed_at is not null then true end)
             from syndicate_messages x join profiles p on p.id = x.author where x.syndicate_id = s.id and x.id > m.since and (x.note is null or x.removed_at is null)
               and not exists (select 1 from member_blocks b where b.blocker = uid and b.blocked = x.author) order by x.id desc limit 1)));
  if p_stamp = stamp then return light; end if;

  room := syn_room(s.id);
  return light || jsonb_strip_nulls(jsonb_build_object('ready', syn_ready(uid), 'pro', syn_pro(uid),
    'name', s.name, 'bio', s.bio, 'symbol', s.symbol, 'shape', s.shape, 'color', s.color, 'entry', s.entry, 'code', s.code, 'made', s.created_at, 'room', room, 'list', s.wants_list,
    'role', m.role, 'joined', m.joined_at, 'share', jsonb_build_object('return', m.show_return, 'own', m.show_own, 'trades', m.show_trades, 'badges', m.show_badges), 'push', m.push,
    'own_at', case when m.show_own then (select x.as_of from board_mix x where x.user_id = uid and x.portfolio_id = profile_portfolio(uid)) end,
    'people', (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('u', p.username, 'name', case when p.is_public then nullif(p.display_name, '') end, 'role', x.role, 'joined', x.joined_at, 'me', case when x.user_id = uid then true end,
                 'pro', case when (p.is_public or s.offer_by = p.id or p.id = uid) and syn_pro(p.id) then true end, 'own', case when x.show_own then true end))
                 order by array_position(array['founder', 'lead', 'scout', 'member'], x.role), x.joined_at, p.username)
               from syndicate_members x join profiles p on p.id = x.user_id where x.syndicate_id = s.id),
    -- Who would lead if I left.
    'next', case when m.role = 'founder' then (select p.username from profiles p where p.id = syn_next(s.id, uid)) end,
    -- Someone with Pro who offers to lead: the founder can say yes or not now, and after a week the one who offered can take over.
    'offer', case when leads and room = 5 then (select jsonb_build_object('u', p.username, 'at', s.offer_at, 'due', s.offer_at + interval '7 days', 'ready', s.offer_at < now() - interval '7 days') from profiles p where p.id = s.offer_by) end,
    'offer_after', case when m.role = 'lead' and s.offer_by is null and s.offer_at > now() - interval '30 days' then s.offer_at + interval '30 days' end,
    'asks', case when leads then (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('u', p.username, 'name', case when p.is_public then nullif(p.display_name, '') end, 'at', r.created_at, 'by', q.username)) order by r.created_at)
               from syndicate_requests r join profiles p on p.id = r.user_id left join profiles q on q.id = r.invited_by where r.syndicate_id = s.id and r.declined_at is null) end,
    'removed', case when leads then (select jsonb_agg(p.username order by x.created_at desc) from syndicate_removed x join profiles p on p.id = x.user_id where x.syndicate_id = s.id) end,
    'pins', (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', i.id, 'kind', i.kind, 'key', i.key, 'label', i.label, 'why', nullif(i.why, ''), 'u', p.username, 'at', i.created_at)) order by i.id desc)
             from syndicate_pins i join profiles p on p.id = i.author where i.syndicate_id = s.id),
    'owners', syn_owners(m, (select array_agg(i.key) from syndicate_pins i where i.syndicate_id = s.id and i.kind = 'stock'))));
end $$;

-- What an invite link shows, before and after logging in: the crest, the name, the description and how many people are in it, never who.
-- by: whoever sent the link, when they're in it. mine: where I stand.
create or replace function public.syndicate_peek(p_code text, p_friend text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  s public.syndicates;
  n integer;
  room integer;
  other text;
  ask public.syndicate_requests;
begin
  select * into s from syndicates where code = lower(btrim(coalesce(p_code, ''))) and closed_at is null;
  if s.id is null then return '{"state": "gone"}'::jsonb; end if;
  n := (select count(*) from syndicate_members where syndicate_id = s.id);
  room := syn_room(s.id);
  if uid is not null then
    select x.name into other from syndicate_members m join syndicates x on x.id = m.syndicate_id where m.user_id = uid;
    select * into ask from syndicate_requests where syndicate_id = s.id and user_id = uid;
  end if;
  return jsonb_strip_nulls(jsonb_build_object('state', case when n >= room then 'full' else 'ok' end, 'name', s.name, 'bio', s.bio, 'symbol', s.symbol, 'shape', s.shape, 'color', s.color, 'entry', s.entry, 'people', n, 'room', room,
    'by', (select jsonb_build_object('u', p.username, 'name', case when p.is_public then nullif(p.display_name, '') end) from friend_codes f join syndicate_members m on m.user_id = f.user_id and m.syndicate_id = s.id join profiles p on p.id = f.user_id
           where f.code = lower(btrim(coalesce(p_friend, ''))) and f.user_id is distinct from uid),
    'ready', case when uid is not null then syn_ready(uid) end,
    'mine', case when exists (select 1 from syndicate_members where syndicate_id = s.id and user_id = uid) then 'in' when other is not null then 'other' when uid is not null and syn_kept_out(s.id, uid) then 'no'
                 when ask.declined_at > now() - interval '7 days' then 'declined' when ask.id is not null and ask.declined_at is null then 'asked' end,
    'other', other, 'again', case when ask.declined_at > now() - interval '7 days' then ask.declined_at + interval '7 days' end));
end $$;

-- Someone who was removed, or who the founder blocked or who blocked the founder.
create or replace function public.syn_kept_out(p_id bigint, p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from syndicate_removed where syndicate_id = p_id and user_id = p_user)
      or exists (select 1 from syndicate_members m where m.syndicate_id = p_id and m.role = 'founder' and is_blocked(m.user_id, p_user));
$$;
revoke execute on function public.syn_stamp(bigint), public.syn_owners(public.syndicate_members, text[]), public.syn_kept_out(bigint, uuid) from public, anon, authenticated;
revoke execute on function public.my_syndicate(text), public.syndicate_peek(text, text) from public, anon;
grant execute on function public.my_syndicate(text) to authenticated;
grant execute on function public.syndicate_peek(text, text) to anon, authenticated;

-- As before, and people in the same syndicate see each other's Foo, also when a profile is private.
create or replace function public.avatars_for(names text[])
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(p.username, public.avatar_shown(p.id)), '{}'::jsonb)
  from public.profiles p join public.member_avatars a on a.user_id = p.id
  where p.username = any (select distinct lower(btrim(n)) from unnest(names[1:200]) n)
    and (p.is_public or p.id = auth.uid() or exists (select 1 from public.syndicate_members x join public.syndicate_members y on y.syndicate_id = x.syndicate_id where x.user_id = p.id and y.user_id = auth.uid()));
$$;
revoke execute on function public.avatars_for(text[]) from public;
grant execute on function public.avatars_for(text[]) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------
-- Starting, joining and leaving
-- ---------------------------------------------------------------------------------------------------
create or replace function public.syn_say_ready(p_me uuid)
returns void language plpgsql stable security definer set search_path = public as $$
declare r text := syn_ready(p_me);
begin
  if p_me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Log in first.'; end if;
  if r <> 'ok' then
    raise exception '%', r using errcode = 'P0001', hint = case r when 'username' then 'Pick a username first, so people know who you are.'
      when 'email' then 'Confirm your email first. The link is in the message we sent you.' else 'The Folio team turned off writing for your account.' end;
  end if;
end $$;

-- p_opened: they did it themselves, so they're looking at it. Someone who was let in hears about it.
create or replace function public.syn_add(p_id bigint, p_user uuid, p_role text, p_opened boolean)
returns void language plpgsql security definer set search_path = public as $$
declare top bigint := (select coalesce(max(id), 0) from syndicate_messages where syndicate_id = p_id);
begin
  insert into syndicate_members (user_id, syndicate_id, role, agreed_at, since, seen, told)
  values (p_user, p_id, p_role, coalesce((select created_at from syndicate_requests where syndicate_id = p_id and user_id = p_user), now()), top, case when p_opened then top else 0 end, case when p_opened then top else 0 end);
  insert into syndicate_first (user_id) values (p_user) on conflict do nothing;
  delete from syndicate_requests where user_id = p_user;
  perform syn_note(p_id, p_user, jsonb_build_object('k', case when p_role = 'founder' then 'made' else 'joined' end));
end $$;

create or replace function public.syn_check_words(p_name text, p_bio text)
returns void language plpgsql stable security definer set search_path = public as $$
declare problem text;
begin
  if char_length(p_name) not between 2 and 24 then raise exception 'name' using errcode = 'P0001', hint = 'A name has 2 to 24 characters.'; end if;
  problem := syn_text_problem(p_name, true);
  if problem is not null then raise exception 'name' using errcode = 'P0001', hint = problem; end if;
  if char_length(p_bio) > 140 then raise exception 'bio' using errcode = 'P0001', hint = 'Keep the description to 140 characters.'; end if;
  problem := syn_text_problem(p_bio);
  if problem is not null then raise exception 'bio' using errcode = 'P0001', hint = problem; end if;
end $$;

create or replace function public.syndicate_start(p_name text, p_symbol text, p_shape text, p_color text, p_entry text default 'link', p_bio text default '', p_agree boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  title text := syn_line(p_name);
  about text := syn_line(p_bio);
  sid bigint;
begin
  perform syn_say_ready(uid);
  if not coalesce(p_agree, false) then raise exception 'rules' using errcode = 'P0001', hint = 'Agree to the house rules first.'; end if;
  if exists (select 1 from syndicate_first where user_id = uid and barred_at is not null) then
    raise exception 'barred' using errcode = 'P0001', hint = 'The Folio team closed a syndicate you led, so you can’t start another one.';
  end if;
  perform pg_advisory_xact_lock(hashtext('folio-syn-me:' || uid::text));
  if exists (select 1 from syndicate_members where user_id = uid) then raise exception 'other' using errcode = 'P0001', hint = 'You’re already in a syndicate. Leave it first to start another.'; end if;
  perform syn_check_words(title, about);
  for i in 1..5 loop
    insert into syndicates (name, bio, symbol, shape, color, entry, code) values (title, about, p_symbol, p_shape, p_color, case when p_entry = 'ask' then 'ask' else 'link' end, syn_code())
    on conflict (code) do nothing returning id into sid;
    exit when sid is not null;
  end loop;
  perform syn_add(sid, uid, 'founder', true);
  return my_syndicate();
end $$;

-- Joins with the link, or asks: when the founder or a co-lead says yes to everyone, or when it's full.
create or replace function public.syndicate_join(p_code text, p_friend text default null, p_agree boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  s public.syndicates;
  ask public.syndicate_requests;
begin
  perform syn_say_ready(uid);
  select * into s from syndicates where code = lower(btrim(coalesce(p_code, ''))) and closed_at is null;
  if s.id is null then raise exception 'gone' using errcode = 'P0001', hint = 'This link doesn’t work anymore. Ask your friend for a new one.'; end if;
  perform pg_advisory_xact_lock(hashtext('folio-syn-me:' || uid::text));
  perform pg_advisory_xact_lock(hashtext('folio-syn:' || s.id::text));
  if exists (select 1 from syndicate_members where user_id = uid and syndicate_id = s.id) then return my_syndicate(); end if;
  if exists (select 1 from syndicate_members where user_id = uid) then raise exception 'other' using errcode = 'P0001', hint = 'You can be in one syndicate at a time. Leave yours first.'; end if;
  if syn_kept_out(s.id, uid) then raise exception 'no' using errcode = 'P0001', hint = 'You can’t join this syndicate right now.'; end if;
  if not coalesce(p_agree, false) then raise exception 'rules' using errcode = 'P0001', hint = 'Agree to the house rules first.'; end if;
  select * into ask from syndicate_requests where syndicate_id = s.id and user_id = uid;
  if ask.declined_at > now() - interval '7 days' then raise exception 'declined' using errcode = 'P0001', hint = 'They said not now. You can ask again a week after your last try.'; end if;
  if s.entry = 'ask' or (select count(*) from syndicate_members where syndicate_id = s.id) >= syn_room(s.id) then
    delete from syndicate_requests where user_id = uid and (syndicate_id <> s.id or declined_at is not null);   -- one at a time
    insert into syndicate_requests (syndicate_id, user_id, invited_by)
    values (s.id, uid, (select f.user_id from friend_codes f join syndicate_members m on m.user_id = f.user_id and m.syndicate_id = s.id where f.code = lower(btrim(coalesce(p_friend, '')))))
    on conflict (syndicate_id, user_id) do nothing;
  else
    perform syn_add(s.id, uid, 'member', true);
  end if;
  return my_syndicate();
end $$;

create or replace function public.syndicate_unask()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  delete from syndicate_requests where user_id = auth.uid() and declined_at is null;
  return my_syndicate();
end $$;

create or replace function public.syndicate_let_in(p_name text, p_yes boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.syndicate_members := syn_me(true);
  r public.syndicate_requests;
begin
  perform pg_advisory_xact_lock(hashtext('folio-syn:' || me.syndicate_id::text));
  select q.* into r from syndicate_requests q join profiles p on p.id = q.user_id where q.syndicate_id = me.syndicate_id and q.declined_at is null and p.username = lower(btrim(coalesce(p_name, '')));
  if r.id is null then raise exception 'gone' using errcode = 'P0001', hint = 'They took their request back.'; end if;
  if not coalesce(p_yes, true) then update syndicate_requests set declined_at = now() where id = r.id; return my_syndicate(); end if;
  if (select count(*) from syndicate_members where syndicate_id = me.syndicate_id) >= syn_room(me.syndicate_id) then
    raise exception 'full' using errcode = 'P0001', hint = case when syn_room(me.syndicate_id) = 5 then 'There’s room for 5 people. With Pro, the founder makes room for 50.' else 'All 50 places are taken.' end;
  end if;
  if syn_ready(r.user_id) <> 'ok' or exists (select 1 from syndicate_members where user_id = r.user_id) then
    delete from syndicate_requests where id = r.id;
    return my_syndicate() || '{"missed": true}'::jsonb;   -- they're somewhere else by now
  end if;
  perform syn_add(me.syndicate_id, r.user_id, 'member', false);
  return my_syndicate();
end $$;

-- p_forget: also deletes what I wrote there.
create or replace function public.syndicate_leave(p_forget boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare m public.syndicate_members;
begin
  select * into m from syndicate_members where user_id = auth.uid();
  if m.user_id is null then return my_syndicate(); end if;
  perform pg_advisory_xact_lock(hashtext('folio-syn:' || m.syndicate_id::text));
  if coalesce(p_forget, false) then
    update syndicate_messages set body = '', share = null, note = note - 'list', removed_at = now(), removed_by = null
    where syndicate_id = m.syndicate_id and author = m.user_id and removed_at is null and coalesce(note ->> 'k', '') not in ('made', 'joined', 'lead');
  end if;
  delete from syndicate_members where user_id = m.user_id;
  return my_syndicate();
end $$;

-- ---------------------------------------------------------------------------------------------------
-- The chat
-- ---------------------------------------------------------------------------------------------------
-- p_after: only what came after that message, for an open page that keeps itself up to date (with what was deleted lately).
-- p_before: older ones. p_seen: they're on the screen, so they aren't new anymore. own: who else owns the stocks in it.
-- gone_by: who deleted it, when that wasn't the one who wrote it.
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
  return jsonb_build_object('stamp', syn_stamp(me.syndicate_id), 'rows', coalesce(found_rows, '[]'::jsonb),
    'more', p_after is null and exists (select 1 from syndicate_messages m where m.syndicate_id = me.syndicate_id and m.id > me.since and m.id < oldest and (m.note is null or m.removed_at is null)),
    'gone', case when p_after is null then '[]'::jsonb else coalesce((select jsonb_agg(m.id) from syndicate_messages m where m.syndicate_id = me.syndicate_id and m.id > me.since and m.id <= p_after and m.removed_at > now() - interval '1 day'), '[]'::jsonb) end,
    'gone_by', case when p_after is not null then (select jsonb_object_agg(m.id, p.username) from syndicate_messages m join profiles p on p.id = m.removed_by
      where m.syndicate_id = me.syndicate_id and m.id > me.since and m.id <= p_after and m.removed_at > now() - interval '1 day' and m.removed_by <> m.author) end,
    'own', case when found_rows is null then '{}'::jsonb else syn_owners(me, (select array_agg(distinct t) from (
      select r -> 'share' ->> 't' as t from jsonb_array_elements(found_rows) r union all
      select e ->> 't' from jsonb_array_elements(found_rows) r, jsonb_array_elements(coalesce(r -> 'note' -> 'list', '[]'::jsonb)) e) z where t is not null)) end);
end $$;

create or replace function public.syndicate_say(p_body text default '', p_share jsonb default null, p_key uuid default null, p_after bigint default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.syndicate_members := syn_me();
  txt text := btrim(regexp_replace(regexp_replace(replace(coalesce(p_body, ''), E'\r', ''), '[\x01-\x08\x0B-\x1F\x7F\u200B-\u200F\u202A-\u202E\u2066-\u2069]', '', 'g'), '\n{3,}', E'\n\n', 'g'), E' \n\t');
  card jsonb;
  problem text;
  fresh boolean;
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
  if (select count(*) from syndicate_messages where author = me.user_id and note is null and created_at > now() - interval '1 day') >= (case when fresh then 60 else 500 end) then
    raise exception 'limit' using errcode = 'P0001', hint = 'That’s a lot of messages for one day. Try again tomorrow.';
  end if;
  if (select count(*) from syndicate_messages where author = me.user_id and note is null and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'slow' using errcode = 'P0001', hint = 'That’s a lot at once. Give it a minute.';
  end if;
  insert into syndicate_messages (syndicate_id, author, body, share, key) values (me.syndicate_id, me.user_id, txt, card, p_key);
  return syndicate_open(p_after);
end $$;

-- "Mark all read": everything up to that message. What came in after the Inbox was on the screen stays new.
create or replace function public.syndicate_seen(p_upto bigint)
returns void language sql security definer set search_path = public as $$
  update syndicate_members set seen = greatest(seen, since, p_upto), told = greatest(told, since, p_upto) where user_id = auth.uid() and p_upto <= (select max(id) from syndicate_messages where syndicate_id = syndicate_members.syndicate_id);
$$;

-- Deletes a message for everyone: my own, or as the founder or a co-lead anyone's. The founder's are the founder's to delete.
create or replace function public.syndicate_unsay(p_id bigint)
returns boolean language plpgsql security definer set search_path = public as $$
declare me public.syndicate_members := syn_me();
begin
  update syndicate_messages m set body = '', share = null, note = note - 'list', removed_at = now(), removed_by = me.user_id
  where m.id = p_id and m.syndicate_id = me.syndicate_id and m.id > me.since and m.removed_at is null and coalesce(m.note ->> 'k', '') not in ('made', 'joined', 'lead')
    and (m.author = me.user_id or me.role = 'founder' or (me.role = 'lead' and not exists (select 1 from syndicate_members f where f.user_id = m.author and f.syndicate_id = me.syndicate_id and f.role = 'founder')));
  return found;
end $$;
revoke execute on function public.syn_say_ready(uuid), public.syn_add(bigint, uuid, text, boolean), public.syn_check_words(text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------
-- The watchlist
-- ---------------------------------------------------------------------------------------------------
-- Everyone can pin, up to 20 in all. Pinning the same thing again changes the reason, for whoever pinned it, the founder and co-leads.
create or replace function public.syndicate_pin(p_kind text, p_key text, p_why text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.syndicate_members := syn_me();
  k text := btrim(coalesce(p_key, ''));
  note text := syn_line(p_why);
  title text;
  had public.syndicate_pins;
  problem text;
begin
  perform syn_say_ready(me.user_id);
  if p_kind = 'stock' then
    k := upper(k);
    if k !~ '^[A-Z0-9^][A-Z0-9.^=-]{0,11}$' then raise exception 'pin' using errcode = 'P0001', hint = 'Pick a stock from the list.'; end if;
  elsif p_kind = 'fund' then
    select f.name into title from arena_perf f where f.kind = 'fund' and f.key = k order by f.updated_at desc limit 1;
    if title is null then raise exception 'pin' using errcode = 'P0001', hint = 'Pick a fund from the list.'; end if;
  elsif p_kind = 'congress' then
    select c.name into title from congress_members c where c.bioguide = k;
    if title is null then raise exception 'pin' using errcode = 'P0001', hint = 'Pick someone from the list.'; end if;
  else raise exception 'pin' using errcode = 'P0001', hint = 'Pick a stock, a fund or a member of Congress.'; end if;
  if char_length(note) > 140 then raise exception 'why' using errcode = 'P0001', hint = 'Keep it to 140 characters.'; end if;
  problem := syn_text_problem(note);
  if problem is not null then raise exception 'why' using errcode = 'P0001', hint = problem; end if;
  perform pg_advisory_xact_lock(hashtext('folio-syn:' || me.syndicate_id::text));
  select * into had from syndicate_pins where syndicate_id = me.syndicate_id and kind = p_kind and key = k;
  if had.id is not null then
    if had.author <> me.user_id and me.role not in ('founder', 'lead') then raise exception 'pinned' using errcode = 'P0001', hint = 'That’s already on your watchlist.'; end if;
    update syndicate_pins set why = note where id = had.id;
    return my_syndicate();
  end if;
  if (select count(*) from syndicate_pins where syndicate_id = me.syndicate_id) >= 20 then raise exception 'full' using errcode = 'P0001', hint = 'The watchlist has room for 20. Take one off first.'; end if;
  insert into syndicate_pins (syndicate_id, author, kind, key, label, why) values (me.syndicate_id, me.user_id, p_kind, k, left(title, 120), note);
  return my_syndicate();
end $$;

-- My own, or as the founder, a co-lead or a scout anyone's.
create or replace function public.syndicate_unpin(p_id bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me public.syndicate_members := syn_me();
begin
  delete from syndicate_pins where id = p_id and syndicate_id = me.syndicate_id and (author = me.user_id or me.role <> 'member');
  return my_syndicate();
end $$;

-- ---------------------------------------------------------------------------------------------------
-- The people
-- ---------------------------------------------------------------------------------------------------
-- The founder picks co-leads (they can let people in, remove them and tidy the chat) and scouts (they look after the watchlist).
create or replace function public.syndicate_role(p_name text, p_role text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.syndicate_members := syn_me(true);
  them public.syndicate_members := syn_person(me, p_name);
begin
  if me.role <> 'founder' then raise exception 'lead' using errcode = 'P0001', hint = 'Only the founder can do that.'; end if;
  if them.role = 'founder' or coalesce(p_role, '') not in ('lead', 'scout', 'member') then raise exception 'bad' using errcode = 'P0001', hint = 'Pick a role from the list.'; end if;
  update syndicate_members set role = p_role where user_id = them.user_id;
  update syndicates set offer_by = null, offer_at = null where id = me.syndicate_id and offer_by = them.user_id and p_role <> 'lead';
  return my_syndicate();
end $$;

create or replace function public.syn_hand(p_id bigint, p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from syndicate_first where user_id = p_user and barred_at is not null) then raise exception 'barred' using errcode = 'P0001', hint = 'They can’t lead a syndicate right now.'; end if;
  update syndicate_members set role = 'lead' where syndicate_id = p_id and role = 'founder';
  update syndicate_members set role = 'founder' where syndicate_id = p_id and user_id = p_user;
  update syndicates set offer_by = null, offer_at = null where id = p_id;
  update syndicate_messages set removed_at = now() where syndicate_id = p_id and note ->> 'k' = 'lead' and day = ny_today() and removed_at is null;   -- only the last one of a day counts
  perform syn_note(p_id, p_user, '{"k": "lead"}');
end $$;

-- The founder hands over to someone in it, and stays as a co-lead.
create or replace function public.syndicate_hand_over(p_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.syndicate_members := syn_me(true);
  them public.syndicate_members := syn_person(me, p_name);
begin
  if me.role <> 'founder' then raise exception 'lead' using errcode = 'P0001', hint = 'Only the founder can do that.'; end if;
  perform pg_advisory_xact_lock(hashtext('folio-syn:' || me.syndicate_id::text));
  if them.user_id <> me.user_id then perform syn_hand(me.syndicate_id, them.user_id); end if;
  return my_syndicate();
end $$;

-- While the founder has no Pro and all 5 places are taken, a co-lead who has it can offer to lead. The founder says yes (syndicate_hand_over)
-- or not now, which counts for 30 days. After a week without an answer, the co-lead can take over by offering again. p_no: not now, or taking it back.
create or replace function public.syndicate_offer(p_no boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.syndicate_members := syn_me(true);
  s public.syndicates;
begin
  perform pg_advisory_xact_lock(hashtext('folio-syn:' || me.syndicate_id::text));
  select * into s from syndicates where id = me.syndicate_id;
  if me.role = 'founder' then
    update syndicates set offer_by = null, offer_at = now() where id = s.id and offer_by is not null and coalesce(p_no, false);
    return my_syndicate();
  end if;
  if coalesce(p_no, false) then update syndicates set offer_by = null, offer_at = null where id = s.id and offer_by = me.user_id; return my_syndicate(); end if;
  if syn_room(s.id) > 5 or (select count(*) from syndicate_members where syndicate_id = s.id) < 5 then raise exception 'room' using errcode = 'P0001', hint = 'There’s still room, so nothing needs to change.'; end if;
  if not syn_pro(me.user_id) then raise exception 'pro' using errcode = 'P0001', hint = 'Whoever leads needs Pro to make room for more people.'; end if;
  if s.offer_by = me.user_id then
    if s.offer_at < now() - interval '7 days' then perform syn_hand(s.id, me.user_id); end if;
    return my_syndicate();
  end if;
  if s.offer_by is not null then raise exception 'offered' using errcode = 'P0001', hint = 'Another co-lead already offered. The founder has a week to answer.'; end if;
  if s.offer_at > now() - interval '30 days' then raise exception 'later' using errcode = 'P0001', hint = 'The founder said not now. You can offer again 30 days after that.'; end if;
  update syndicates set offer_by = me.user_id, offer_at = now() where id = s.id;
  return my_syndicate();
end $$;

-- The founder can remove anyone, a co-lead everyone but the founder and other co-leads. They can't come back with the link until someone allows it.
create or replace function public.syndicate_remove(p_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.syndicate_members := syn_me(true);
  them public.syndicate_members := syn_person(me, p_name);
begin
  if them.user_id = me.user_id or them.role = 'founder' or (me.role = 'lead' and them.role = 'lead') then raise exception 'lead' using errcode = 'P0001', hint = 'Only the founder can do that.'; end if;
  insert into syndicate_removed (syndicate_id, user_id) values (me.syndicate_id, them.user_id) on conflict do nothing;
  delete from syndicate_members where user_id = them.user_id;
  return my_syndicate();
end $$;

create or replace function public.syndicate_allow(p_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me public.syndicate_members := syn_me(true);
begin
  delete from syndicate_removed x using profiles p where p.id = x.user_id and x.syndicate_id = me.syndicate_id and p.username = lower(btrim(coalesce(p_name, '')));
  return my_syndicate();
end $$;

-- Null leaves a thing as it is. A new crest waits while there are more people than there's room for.
create or replace function public.syndicate_edit(p_name text default null, p_bio text default null, p_symbol text default null, p_shape text default null, p_color text default null, p_entry text default null, p_list boolean default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.syndicate_members := syn_me(true);
  s public.syndicates;
  title text;
  about text;
begin
  select * into s from syndicates where id = me.syndicate_id;
  title := case when p_name is null then s.name else syn_line(p_name) end;
  about := case when p_bio is null then s.bio else syn_line(p_bio) end;
  if (title, about) is distinct from (s.name, s.bio) then
    perform syn_say_ready(me.user_id);
    perform syn_check_words(title, about);
  end if;
  if (coalesce(p_symbol, s.symbol), coalesce(p_shape, s.shape), coalesce(p_color, s.color)) is distinct from (s.symbol, s.shape, s.color)
     and (select count(*) from syndicate_members where syndicate_id = s.id) > syn_room(s.id) then
    raise exception 'pro' using errcode = 'P0001', hint = 'A new crest has to wait until the founder has Pro.';
  end if;
  update syndicates set name = title, bio = about, symbol = coalesce(p_symbol, symbol), shape = coalesce(p_shape, shape), color = coalesce(p_color, color),
    entry = case when p_entry in ('link', 'ask') then p_entry else entry end, wants_list = coalesce(p_list, wants_list) where id = s.id;
  return my_syndicate();
end $$;

-- A new link. The old one stops working.
create or replace function public.syndicate_new_link()
returns jsonb language plpgsql security definer set search_path = public as $$
declare me public.syndicate_members := syn_me(true);
begin
  for i in 1..5 loop
    begin update syndicates set code = syn_code() where id = me.syndicate_id; exit; exception when unique_violation then null; end;
  end loop;
  return my_syndicate();
end $$;

-- What the others see of me, and whether my phone tells me about new messages. Everything starts off, and turning it off takes it away.
create or replace function public.syndicate_share(p_what text, p_on boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.syndicate_members := syn_me();
  yes boolean := coalesce(p_on, false);
begin
  if coalesce(p_what, '') not in ('return', 'own', 'trades', 'badges', 'push') then raise exception 'bad' using errcode = 'P0001', hint = 'Pick what to show.'; end if;
  update syndicate_members set show_return = case when p_what = 'return' then yes else show_return end, show_own = case when p_what = 'own' then yes else show_own end,
    show_trades = case when p_what = 'trades' then yes else show_trades end, show_badges = case when p_what = 'badges' then yes else show_badges end,
    push = case when p_what = 'push' then yes else push end, told = case when p_what = 'push' then greatest(told, seen, (select max(id) from syndicate_messages where syndicate_id = me.syndicate_id)) else told end
  where user_id = me.user_id;
  if not yes then
    perform syn_tidy(me.user_id);
    if p_what in ('trades', 'badges') then update syndicate_messages set note = note - 'list', removed_at = now() where syndicate_id = me.syndicate_id and author = me.user_id and note ->> 'k' = p_what and removed_at is null; end if;
  end if;
  return my_syndicate();
end $$;
revoke execute on function public.syn_hand(bigint, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------
-- What members show each other
-- ---------------------------------------------------------------------------------------------------
-- New trades and badges appear in the chat, one line per member and day, for members who turned that on. Only what they add themselves to
-- the portfolio on their profile, dated in the past two weeks; stocks they hide stay hidden. A trade they undo disappears from the line.
create or replace function public.syndicate_trades()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  m public.syndicate_members;
  today date := ny_today();
  added jsonb;
  had public.syndicate_messages;
begin
  if auth.uid() is distinct from new.user_id then return null; end if;
  select x.* into m from syndicate_members x join syndicates s on s.id = x.syndicate_id and s.closed_at is null where x.user_id = new.user_id and x.show_trades;
  if m.user_id is null or profile_portfolio(new.user_id) is distinct from new.id then return null; end if;

  update syndicate_messages x set note = jsonb_build_object('k', 'trades', 'list', z.list), removed_at = case when z.list = '[]'::jsonb then now() end
  from (select o.id, coalesce((select jsonb_agg(syn_trade(t) order by e.n) from jsonb_array_elements(o.note -> 'list') with ordinality e(x, n)
                               join lateral (select t from jsonb_array_elements(new.data -> 'transactions') t where t ->> 'id' = e.x ->> 'i' limit 1) q on syn_trade(t) is not null), '[]'::jsonb) as list
        from syndicate_messages o where o.syndicate_id = m.syndicate_id and o.author = m.user_id and o.note ->> 'k' = 'trades' and o.day > today - 14 and o.removed_at is null) z
  where x.id = z.id and x.note -> 'list' is distinct from z.list;

  select jsonb_agg(syn_trade(t) order by t ->> 'date' desc) into added from jsonb_array_elements(new.data -> 'transactions') t
  where syn_trade(t) is not null and tx_date(t) between today - 14 and today + 1
    and not exists (select 1 from jsonb_array_elements(case jsonb_typeof(old.data -> 'transactions') when 'array' then old.data -> 'transactions' else '[]'::jsonb end) o where o ->> 'id' = t ->> 'id')
    and not exists (select 1 from holding_hidden h where h.user_id = m.user_id and h.ticker = upper(btrim(t ->> 'ticker')));
  if added is null then return null; end if;
  -- A second one on the same day makes a new line with both, so it's seen.
  select * into had from syndicate_messages where syndicate_id = m.syndicate_id and author = m.user_id and note ->> 'k' = 'trades' and day = today and removed_at is null;
  update syndicate_messages set note = note - 'list', removed_at = now() where id = had.id;
  perform syn_note(m.syndicate_id, m.user_id, jsonb_build_object('k', 'trades', 'list', (select jsonb_agg(e order by n) from jsonb_array_elements(added || coalesce(had.note -> 'list', '[]'::jsonb)) with ordinality l(e, n) where n <= 20)));
  return null;
exception when others then
  return null;   -- saving a portfolio never fails because of this
end $$;

-- One trade as the chat keeps it, or null when it isn't one it can show: no shares, no price.
create or replace function public.syn_trade(t jsonb)
returns jsonb language sql immutable set search_path = public as $$
  select case when t ->> 'id' is not null and tx_date(t) is not null and coalesce(t ->> 'dateUnknown', 'false') <> 'true' and upper(btrim(t ->> 'ticker')) ~ '^[A-Z0-9^][A-Z0-9.^=-]{0,11}$'
              then jsonb_build_object('i', t ->> 'id', 't', upper(btrim(t ->> 'ticker')), 's', case when t ->> 'action' = 'Sell' then 'sell' else 'buy' end, 'd', to_char(tx_date(t), 'YYYY-MM-DD')) end;
$$;

create or replace function public.syndicate_badges()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  m public.syndicate_members;
  had public.syndicate_messages;
begin
  if tg_op = 'UPDATE' and new.level <= old.level then return null; end if;
  select x.* into m from syndicate_members x join syndicates s on s.id = x.syndicate_id and s.closed_at is null where x.user_id = new.user_id and x.show_badges;
  if m.user_id is null then return null; end if;
  select * into had from syndicate_messages where syndicate_id = m.syndicate_id and author = m.user_id and note ->> 'k' = 'badges' and day = ny_today() and removed_at is null;
  update syndicate_messages set note = note - 'list', removed_at = now() where id = had.id;
  perform syn_note(m.syndicate_id, m.user_id, jsonb_build_object('k', 'badges', 'list', jsonb_build_array(jsonb_build_object('b', new.badge, 'l', new.level))
    || coalesce((select jsonb_agg(e order by n) from jsonb_array_elements(had.note -> 'list') with ordinality l(e, n) where e ->> 'b' <> new.badge and n < 20), '[]'::jsonb)));
  return null;
exception when others then
  return null;
end $$;
revoke execute on function public.syndicate_trades(), public.syn_trade(jsonb), public.syndicate_badges() from public, anon, authenticated;
drop trigger if exists syndicate_trades on public.saved_portfolios;
create trigger syndicate_trades after update of data on public.saved_portfolios for each row when (old.data is distinct from new.data) execute function public.syndicate_trades();
drop trigger if exists syndicate_badges on public.profile_badges;
create trigger syndicate_badges after insert or update of level on public.profile_badges for each row execute function public.syndicate_badges();

-- What someone in it owns: names and percent, at the last close the job saw.
create or replace function public.syndicate_holdings(p_name text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me public.syndicate_members := syn_me();
  them public.syndicate_members := syn_person(me, p_name);
begin
  if not them.show_own then return jsonb_build_object('on', false); end if;
  return coalesce((select jsonb_build_object('on', true, 'as_of', x.as_of, 'mix', coalesce((select jsonb_agg(e order by n) from jsonb_array_elements(x.mix) with ordinality l(e, n)
                     where not exists (select 1 from holding_hidden h where h.user_id = them.user_id and h.ticker = e ->> 0)), '[]'::jsonb))
                   from board_mix x where x.user_id = them.user_id and x.portfolio_id = profile_portfolio(them.user_id)), jsonb_build_object('on', true));
end $$;

-- The board: this month, this quarter and this year, next to the S&P 500 over the same days. Only members who show their return, and only
-- results that count on the public board too (board_why). avg: once three of them are there. wait: who shows it, without a result yet.
-- off: how many keep theirs to themselves. why: what's in the way of mine.
create or replace function public.syndicate_board()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me public.syndicate_members := syn_me();
  r public.monthly_rewards;
  newest date;
begin
  select * into r from monthly_rewards where id = 'board';
  select max(b.as_of) into newest from syndicate_members m join board_perf b on b.user_id = m.user_id where m.syndicate_id = me.syndicate_id and m.show_return and b.as_of >= ny_today() - 10;
  return jsonb_strip_nulls(jsonb_build_object('as_of', newest, 'on', me.show_return, 'max_one', r.max_one,
    'off', (select count(*) from syndicate_members where syndicate_id = me.syndicate_id and not show_return),
    'periods', (select jsonb_object_agg(k.period, (
        with x as (select p.username, b, case when b.as_of >= greatest(k.first, newest - 10) then coalesce(board_why(b, r), 'ok') else 'soon' end as why
                   from syndicate_members m join profiles p on p.id = m.user_id left join board_perf b on b.user_id = m.user_id and b.period = k.period
                   where m.syndicate_id = me.syndicate_id and m.show_return)
        select jsonb_strip_nulls(jsonb_build_object(
          'rows', coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('u', x.username, 'ret', (x.b).ret, 'to', case when (x.b).as_of < newest then (x.b).as_of end)) order by (x.b).ret desc, x.username) filter (where x.why = 'ok'), '[]'::jsonb),
          'avg', case when count(*) filter (where x.why = 'ok') >= 3 then round(avg((x.b).ret) filter (where x.why = 'ok'), 1) end,
          'bench', (array_agg((x.b).bench order by (x.b).as_of desc) filter (where (x.b).bench is not null and (x.b).as_of >= k.first))[1],
          'wait', jsonb_agg(x.username order by x.username) filter (where x.why <> 'ok'),
          'why', max(x.why) filter (where x.why <> 'ok' and x.username = (select username from profiles where id = me.user_id))))
        from x))
      from (values ('M', date_trunc('month', newest)::date), ('Q', date_trunc('quarter', newest)::date), ('YTD', date_trunc('year', newest)::date)) k(period, first)),
    'mine', case when me.show_return then (select jsonb_strip_nulls(jsonb_build_object('since', b.since, 'big', round(b.big), 'big_in', b.big_in)) from board_perf b where b.user_id = me.user_id and b.period = 'M') end));
end $$;

-- The leaderboard's job works these results out too. A quarter joins its periods, with the S&P 500 for each.
alter table public.board_perf drop constraint if exists board_perf_period_check;
alter table public.board_perf add constraint board_perf_period_check check (period in ('M', 'Q', 'YTD', '1Y', '3Y'));
alter table public.board_perf add column if not exists bench numeric;   -- the S&P 500 over the same days, in percent

-- As before, and quarter tells the job that this file has been run.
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
  return jsonb_build_object('month', m, 'close', c, 'quarter', true);
end $$;

-- As before, and also members who show their syndicate their return or what they own. Their numbers stay off the public board, which only
-- counts who's in it (board_in). counts: work out their return. own: {pf, day, shares}, what they hold now, to work out the shares of.
-- p_all: also members without a quarter for that close, which an older job doesn't know about.
drop function if exists public.board_facts(date, date, uuid, timestamptz);
create or replace function public.board_facts(p_month date, p_day date, p_after uuid default null, p_before timestamptz default null, p_all boolean default false)
returns table (user_id uuid, log jsonb, broker boolean, counts boolean, own jsonb)
language sql stable security definer set search_path = public as $$
  with who as (
    select e.user_id, e.portfolio_id, board_in(p) or coalesce(m.show_return, false) as counts, case when m.show_own then profile_portfolio(e.user_id) end as pf
    from board_entries e join profiles p on p.id = e.user_id
      left join (syndicate_members m join syndicates s on s.id = m.syndicate_id and s.closed_at is null) on m.user_id = e.user_id
    where e.month = p_month and (p_after is null or e.user_id > p_after) and (board_in(p) or m.show_return or (p_all and m.show_own))
  ),
  due as (
    select w.*, own.day, own.shares from who w left join lateral (select l.day, l.shares from holdings_log l where l.portfolio_id = w.pf and l.shares <> '{}'::jsonb order by l.day desc limit 1) own on p_all
    where (w.counts and (not exists (select 1 from board_perf b where b.user_id = w.user_id and b.period = 'M' and b.as_of = p_day and (p_before is null or b.updated_at >= p_before))
                         or (p_all and not exists (select 1 from board_perf b where b.user_id = w.user_id and b.period = 'Q' and b.as_of = p_day))))
       or (own.day is not null and not exists (select 1 from board_mix x where x.user_id = w.user_id and x.portfolio_id = w.pf and x.as_of = p_day))
  )
  select d.user_id,
    coalesce(case when d.counts then (select jsonb_agg(jsonb_build_array(l.day, l.shares) order by l.day) from holdings_log l where l.portfolio_id = d.portfolio_id and l.day <= p_day) end, '[]'::jsonb),
    d.counts and d.portfolio_id is not null and coalesce((verify_portfolio(d.user_id, d.portfolio_id) ->> 'verified')::boolean, false),
    d.counts, case when d.day is not null then jsonb_build_object('pf', d.pf, 'day', d.day, 'shares', d.shares) end
  from due d order by d.user_id limit 200;
$$;
revoke execute on function public.board_job() from public, anon, authenticated;
revoke execute on function public.board_facts(date, date, uuid, timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.board_job() to service_role;
grant execute on function public.board_facts(date, date, uuid, timestamptz, boolean) to service_role;

-- ---------------------------------------------------------------------------------------------------
-- Reporting
-- ---------------------------------------------------------------------------------------------------
-- p_message: one message, about whoever wrote it. Without it: the syndicate, with its last 20 messages that I can read. p_code: from an invite
-- page, by someone who isn't in it, with only what that page shows.
create or replace function public.syndicate_report(p_reason text default 'other', p_note text default null, p_message bigint default null, p_code text default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  m public.syndicate_members;
  s public.syndicates;
  why text := case when p_reason in ('money', 'spam', 'abuse', 'scam') then p_reason else 'other' end;
  said text := left(nullif(btrim(regexp_replace(coalesce(p_note, ''), '[\x01-\x08\x0B-\x1F\x7F]', '', 'g')), ''), 500);
  them uuid;
  copy jsonb := '[]';
  open_one bigint;
begin
  if uid is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Log in first.'; end if;
  select * into m from syndicate_members where user_id = uid;
  select * into s from syndicates where case when p_code is not null then code = lower(btrim(p_code)) else id = m.syndicate_id end;
  if s.id is null then raise exception 'gone' using errcode = 'P0001', hint = 'This syndicate isn’t there anymore.'; end if;
  if m.syndicate_id = s.id then
    select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', x.id, 'u', p.username, 'at', x.created_at, 'text', nullif(x.body, ''), 'share', x.share)) order by x.id), '[]'::jsonb), case when p_message is not null then (array_agg(x.author))[1] end
      into copy, them
      from (select * from syndicate_messages y where y.syndicate_id = s.id and y.id > m.since and y.note is null and y.removed_at is null and (p_message is null or (y.id = p_message and y.author <> uid)) order by y.id desc limit 20) x
      join profiles p on p.id = x.author;
    if p_message is not null and them is null then raise exception 'empty' using errcode = 'P0001', hint = 'That message is gone.'; end if;
  end if;
  perform pg_advisory_xact_lock(hashtext('folio-syn-report:' || uid::text));
  if (select count(*) from syndicate_reports where reporter = uid and created_at > now() - interval '1 day') >= 10 then raise exception 'limit' using errcode = 'P0001', hint = 'Thanks. That’s enough reports for one day.'; end if;
  -- A second report about the same adds to the first while nobody has looked at it yet.
  select id into open_one from syndicate_reports where reporter = uid and syndicate_id = s.id and reported is not distinct from them and decided_at is null;
  if open_one is null then
    insert into syndicate_reports (reporter, syndicate_id, reported, reported_name, reason, note, about, messages)
    values (uid, s.id, them, (select username from profiles where id = them), why, said, jsonb_build_object('name', s.name, 'bio', s.bio, 'people', (select count(*) from syndicate_members where syndicate_id = s.id)), copy);
  else
    update syndicate_reports r set reason = why, note = coalesce(said, r.note), created_at = now(),
      messages = coalesce((select jsonb_agg(z.x order by (z.x ->> 'id')::bigint) from (select distinct on (x ->> 'id') x from jsonb_array_elements(copy || r.messages) x) z), '[]'::jsonb) where r.id = open_one;
  end if;
  return true;
end $$;

-- As before, and settled reports about syndicates go after a year, answered requests after a month and forgotten ones after two.
create or replace function public.ci_prune_alerts()
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  delete from dm_reports where decided_at < now() - interval '1 year';
  delete from syndicate_reports where decided_at < now() - interval '1 year';
  delete from syndicate_requests where declined_at < now() - interval '30 days' or created_at < now() - interval '60 days';
  delete from board_mix x where not exists (select 1 from syndicate_members m where m.user_id = x.user_id and m.show_own);
  delete from ci_alerts where (read_at is not null and read_at < now() - interval '14 days') or (read_at is null and created_at < now() - interval '28 days');
  get diagnostics n = row_count;
  return n;
end $$;

-- Studio: the reports waiting for a look, the ones that are closed, and how much they're used (only totals).
create or replace function public.admin_syndicates()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform need_admin();
  return jsonb_build_object(
    'total', (select count(*) from syndicates where closed_at is null), 'people', (select count(*) from syndicate_members m join syndicates s on s.id = m.syndicate_id and s.closed_at is null),
    'active', (select count(distinct syndicate_id) from syndicate_messages where created_at > now() - interval '7 days' and note is null), 'week', (select count(*) from syndicate_messages where created_at > now() - interval '7 days' and note is null),
    'list', (select count(*) from syndicates where closed_at is null and wants_list),
    'reports', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', r.id, 'reason', r.reason, 'note', r.note, 'at', r.created_at, 'by', q.username, 'u', case when r.reported_name is not null then coalesce(p.username, r.reported_name) end, 'here', p.id is not null,
                   'about', r.about, 'messages', r.messages, 'open', s.id is not null and s.closed_at is null, 'now', case when s.id is not null then jsonb_build_object('name', s.name, 'bio', s.bio, 'people', (select count(*) from syndicate_members where syndicate_id = s.id)) end,
                   'others', (select count(distinct o.reporter) from syndicate_reports o where o.syndicate_id = r.syndicate_id and o.reporter is distinct from r.reporter))) order by r.created_at)
                 from syndicate_reports r left join syndicates s on s.id = r.syndicate_id left join profiles p on p.id = r.reported left join profiles q on q.id = r.reporter where r.decided_at is null), '[]'::jsonb),
    'closed', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'at', s.closed_at, 'people', (select count(*) from syndicate_members where syndicate_id = s.id)) order by s.closed_at desc) from syndicates s where s.closed_at is not null), '[]'::jsonb));
end $$;

-- 'none': nothing wrong. 'stop': whoever wrote the message can't write to anyone anymore, here or in private messages. 'close': nobody can use
-- the syndicate anymore, and its founder can't start another. Both settle the other reports about the same, and are told to who it's about.
create or replace function public.admin_syndicate_decide(p_id bigint, p_decision text default 'none')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.syndicate_reports;
  s public.syndicates;
  boss uuid;
  what text := case when p_decision in ('stop', 'close') then p_decision else 'none' end;
begin
  perform need_admin();
  select * into r from syndicate_reports where id = p_id and decided_at is null;
  if r.id is null then return admin_syndicates(); end if;
  update syndicate_reports set decided_at = now(), decision = what
  where decided_at is null and (id = r.id or (what = 'stop' and reported = r.reported) or (what = 'close' and syndicate_id = r.syndicate_id));
  if what = 'stop' and r.reported is not null and not exists (select 1 from dm_settings where user_id = r.reported and stopped_at is not null) then
    insert into dm_settings (user_id, stopped_at) values (r.reported, now()) on conflict (user_id) do update set stopped_at = now(), updated_at = now();
    insert into admin_actions (admin_id, target_user_id, action, detail) values (auth.uid(), r.reported, 'stop_messages', jsonb_build_object('reason', r.reason));
  elsif what = 'close' then
    update syndicates set closed_at = now() where id = r.syndicate_id and closed_at is null returning * into s;
    if s.id is not null then
      select user_id into boss from syndicate_members where syndicate_id = s.id and role = 'founder';
      update syndicate_first set barred_at = now() where user_id = boss;
      delete from syndicate_requests where syndicate_id = s.id;
      insert into admin_actions (admin_id, target_user_id, action, detail) values (auth.uid(), boss, 'close_syndicate', jsonb_build_object('name', s.name, 'reason', r.reason));
    end if;
  end if;
  return admin_syndicates();
end $$;

create or replace function public.admin_syndicate_reopen(p_id bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.syndicates;
  boss uuid;
begin
  perform need_admin();
  update syndicates set closed_at = null where id = p_id and closed_at is not null returning * into s;
  if s.id is not null then
    if not exists (select 1 from syndicate_members where syndicate_id = s.id and role = 'founder') then update syndicate_members set role = 'founder' where user_id = syn_next(s.id); end if;
    select user_id into boss from syndicate_members where syndicate_id = s.id and role = 'founder';
    update syndicate_first set barred_at = null where user_id = boss;
    insert into admin_actions (admin_id, target_user_id, action, detail) values (auth.uid(), boss, 'open_syndicate', jsonb_build_object('name', s.name));
  end if;
  return admin_syndicates();
end $$;

-- As before, and founders are told when the team closes or reopens their syndicate.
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
           when 'close_syndicate' then jsonb_build_object('name', a.detail->'name', 'reason', a.detail->'reason')
           when 'open_syndicate' then jsonb_build_object('name', a.detail->'name')
           else jsonb_build_object('trades_before', a.detail->'trades_before', 'trades_after', a.detail->'trades_after', 'note', a.detail->'note')
         end),
         a.created_at
  from public.admin_actions a
  where auth.uid() is not null
    and a.target_user_id = auth.uid()
    and a.admin_id is distinct from auth.uid()
    and a.action in ('edit_portfolio', 'set_plan', 'set_username', 'moderate_profile', 'remove_comment', 'stop_messages', 'allow_messages', 'close_syndicate', 'open_syndicate')
  order by a.created_at desc
  limit 50;
$$;

-- ---------------------------------------------------------------------------------------------------
-- Phones. Each thing is told once, and new messages at most once an hour. Runs with the scheduled job.
-- in: someone was let in. ask: someone asks to join, for a founder or co-lead who turned it on. new: what people wrote, for members who turned it on.
-- ---------------------------------------------------------------------------------------------------
create or replace function public.syndicate_to_push()
returns table (user_id uuid, kind text, name text, who jsonb, n integer) language sql security definer set search_path = public as $$
  with let_in as (
    update syndicate_members m set told = m.since from syndicates s
    where s.id = m.syndicate_id and s.closed_at is null and m.seen < m.since and m.told < m.since and m.joined_at > now() - interval '2 days' returning m.user_id, s.name
  ), asked as (
    update syndicate_requests r set told = true where not r.told and r.declined_at is null and r.created_at between now() - interval '2 days' and now() - interval '1 minute' returning r.syndicate_id, r.user_id
  ), due as (
    select m.user_id, s.name, max(x.id) as newest, count(*)::int as n, jsonb_agg(distinct coalesce(case when p.is_public then nullif(p.display_name, '') end, '@' || p.username)) as who
    from syndicate_members m join syndicates s on s.id = m.syndicate_id and s.closed_at is null join syndicate_messages x on x.syndicate_id = m.syndicate_id and x.id > greatest(m.seen, m.told, m.since) join profiles p on p.id = x.author
    where m.push and m.seen >= m.since and x.note is null and x.removed_at is null and x.author <> m.user_id and x.created_at between now() - interval '2 days' and now() - interval '1 minute'
      and (m.told_at is null or m.told_at < now() - interval '1 hour') and not exists (select 1 from member_blocks b where b.blocker = m.user_id and b.blocked = x.author)
    group by m.user_id, s.name
  ), marked as (
    update syndicate_members m set told = d.newest, told_at = now() from due d where m.user_id = d.user_id returning m.user_id, d.name, d.who, d.n
  )
  select l.user_id, 'in', l.name, null::jsonb, 1 from let_in l
  union all
  select m.user_id, 'ask', s.name, jsonb_agg(coalesce(case when p.is_public then nullif(p.display_name, '') end, '@' || p.username)), count(*)::int
  from asked a join syndicates s on s.id = a.syndicate_id join syndicate_members m on m.syndicate_id = a.syndicate_id and m.role in ('founder', 'lead') and m.push join profiles p on p.id = a.user_id group by m.user_id, s.name
  union all
  select k.user_id, 'new', k.name, k.who, k.n from marked k;
$$;
revoke execute on function public.syndicate_to_push() from public, anon, authenticated;
grant execute on function public.syndicate_to_push() to service_role;

do $$ declare f text; begin
  foreach f in array array['syndicate_start(text, text, text, text, text, text, boolean)', 'syndicate_join(text, text, boolean)', 'syndicate_unask()', 'syndicate_let_in(text, boolean)', 'syndicate_leave(boolean)', 'syndicate_open(bigint, bigint, boolean)',
    'syndicate_say(text, jsonb, uuid, bigint)', 'syndicate_seen(bigint)', 'syndicate_unsay(bigint)', 'syndicate_pin(text, text, text)', 'syndicate_unpin(bigint)', 'syndicate_role(text, text)', 'syndicate_hand_over(text)', 'syndicate_offer(boolean)',
    'syndicate_remove(text)', 'syndicate_allow(text)', 'syndicate_edit(text, text, text, text, text, text, boolean)', 'syndicate_new_link()', 'syndicate_share(text, boolean)', 'syndicate_holdings(text)', 'syndicate_board()',
    'syndicate_report(text, text, bigint, text)', 'admin_syndicates()', 'admin_syndicate_decide(bigint, text)', 'admin_syndicate_reopen(bigint)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- What members who stay do first: joining a syndicate is one more line in Studio > Retention.
do $$
declare src text := pg_get_functiondef('public.admin_retention(text)'::regprocedure);
begin
  if src not like '%syndicate_first%' then
    src := replace(src, 'union all select user_id, ''gift'', opened_at from gifts', 'union all select user_id, ''gift'', opened_at from gifts
    union all select user_id, ''syndicate'', at from syndicate_first');
    src := replace(src, 'union all select ''recap'', (select', 'union all select ''syndicate'', (select (min(at) at time zone tz)::date from syndicate_first)
          union all select ''recap'', (select');
    execute src;
  end if;
end $$;
