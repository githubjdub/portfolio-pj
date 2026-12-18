-- Safety checks for usernames, display names and bios. Run after 20261222000000_profiles_usernames.sql. Safe to run again.
--  * public.blocked_terms holds the words that aren't allowed. Admins add or remove them in the SQL editor:
--      insert into public.blocked_terms (term, match) values ('someword', 'word');
--      delete from public.blocked_terms where term = 'someword';
--    match = 'anywhere': blocked even inside a longer name (for slurs with no innocent use).
--    match = 'word':     blocked only as a whole word (plus -s, -es, -er, -ing), so "Dickens" or "analyst" stay allowed.
--  * Text is normalized first: lowercase, common look-alikes (0→o, 1→i, 3→e, 4→a, 5→s, 7→t, @→a, $→s),
--    and stretched letters ("fuuuck", "shiiit") still match.
--  * Names that look like Folio staff ("Folio Team", "Admin", "Official"...) are refused too.
--  * Admins (service role, SQL editor) are not limited, so they can fix anything by hand.

create table if not exists public.blocked_terms (
  term       text primary key check (term ~ '^[a-z]{2,40}$'),
  match      text not null default 'word' check (match in ('word', 'anywhere')),
  created_at timestamptz not null default now()
);
alter table public.blocked_terms enable row level security;
revoke all on public.blocked_terms from anon, authenticated;

-- Starter list. Deliberately short on 'anywhere' terms to avoid blocking innocent names; extend as needed.
insert into public.blocked_terms (term, match) values
  ('fuck', 'anywhere'), ('fuk', 'word'), ('fck', 'word'), ('shit', 'word'), ('bullshit', 'anywhere'), ('asshole', 'anywhere'),
  ('ass', 'word'), ('bitch', 'word'), ('bastard', 'word'), ('cunt', 'word'), ('twat', 'word'), ('wank', 'word'), ('wanker', 'anywhere'),
  ('dick', 'word'), ('cock', 'word'), ('pussy', 'word'), ('penis', 'word'), ('vagina', 'word'), ('boobs', 'word'), ('tits', 'word'),
  ('cum', 'word'), ('jizz', 'anywhere'), ('dildo', 'anywhere'), ('porn', 'anywhere'), ('porno', 'anywhere'), ('xxx', 'word'),
  ('sex', 'word'), ('slut', 'word'), ('whore', 'anywhere'), ('rape', 'word'), ('rapist', 'word'),
  ('pedo', 'word'), ('pedophile', 'anywhere'), ('paedophile', 'anywhere'), ('molest', 'anywhere'), ('incest', 'anywhere'),
  ('nigger', 'anywhere'), ('nigga', 'anywhere'), ('faggot', 'anywhere'), ('fag', 'word'), ('dyke', 'word'), ('tranny', 'word'),
  ('retard', 'word'), ('retarded', 'anywhere'), ('spic', 'word'), ('chink', 'word'), ('gook', 'word'), ('kike', 'word'),
  ('wetback', 'anywhere'), ('beaner', 'word'), ('raghead', 'anywhere'), ('towelhead', 'anywhere'), ('coon', 'word'),
  ('hitler', 'anywhere'), ('nazi', 'word'), ('heil', 'word'), ('kkk', 'word'),
  ('killyourself', 'anywhere'), ('kys', 'word')
on conflict (term) do nothing;
update public.blocked_terms set match = 'word' where term = 'rapist' and match = 'anywhere'; -- would block "therapist"

-- Lowercase and undo common look-alike characters.
create or replace function public.name_normalize(txt text)
returns text language sql immutable as $$
  select translate(lower(coalesce(txt, '')), '013457@$!|', 'oieastasil');
$$;

-- A regex for a term where each letter may be stretched: 'ass' -> 'a{1,}s{2,}' (matches "asss", not "as").
create or replace function public.term_pattern(term text)
returns text language plpgsql immutable as $$
declare
  pat text := '';
  i int := 1;
  n int;
  c text;
begin
  while i <= length(term) loop
    c := substr(term, i, 1);
    n := 1;
    while i + n <= length(term) and substr(term, i + n, 1) = c loop n := n + 1; end loop;
    pat := pat || c || '{' || n || ',}';
    i := i + n;
  end loop;
  return pat;
end $$;

-- True when the text contains no blocked term.
create or replace function public.text_is_clean(txt text)
returns boolean language sql stable security definer set search_path = public as $$
  with parts as (
    select regexp_replace(public.name_normalize(txt), '[^a-z]', '', 'g') as squashed,
           array_remove(regexp_split_to_array(regexp_replace(public.name_normalize(txt), '[^a-z]+', ' ', 'g'), ' '), '') as words
  )
  select not exists (
    select 1 from public.blocked_terms b, parts p
    where (b.match = 'anywhere' and p.squashed ~ public.term_pattern(b.term))
       or (b.match = 'word' and exists (select 1 from unnest(p.words) w where w ~ ('^' || public.term_pattern(b.term) || '(e?s|ers?|ing)?$')))
  );
$$;
-- Signed-in users need it: the profile trigger runs as them. It only answers true or false.
revoke execute on function public.text_is_clean(text) from public, anon;
grant execute on function public.text_is_clean(text) to authenticated;

-- True for names that could pass as Folio staff.
create or replace function public.looks_official(txt text)
returns boolean language sql immutable as $$
  select regexp_replace(public.name_normalize(txt), '[^a-z]', '', 'g') ~ '(folio(team|staff|admin|support|official|help|mod))|^folio$'
      or exists (select 1 from unnest(regexp_split_to_array(regexp_replace(public.name_normalize(txt), '[^a-z]+', ' ', 'g'), ' ')) w
                 where w in ('admin', 'administrator', 'moderator', 'mod', 'staff', 'official', 'support', 'helpdesk'));
$$;

-- Usernames: 'ok', 'invalid', 'reserved', 'inappropriate' or 'taken'.
create or replace function public.username_status(name text)
returns text language sql stable security definer set search_path = public as $$
  select case
    when lower(btrim(coalesce(name, ''))) !~ '^[a-z0-9_]{3,20}$' then 'invalid'
    when public.username_reserved(lower(btrim(name))) or public.looks_official(name) then 'reserved'
    when not public.text_is_clean(name) then 'inappropriate'
    when exists (select 1 from public.profiles where username = lower(btrim(name)) and id is distinct from auth.uid()) then 'taken'
    else 'ok' end;
$$;
revoke execute on function public.username_status(text) from public;
grant execute on function public.username_status(text) to anon, authenticated;

create or replace function public.set_username(name text)
returns text language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  wanted text := lower(btrim(coalesce(name, '')));
  cur record;
  st text;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  select username, username_credits into cur from public.profiles where id = me for update;
  if not found then raise exception 'Your account is still being set up.' using errcode = 'P0001'; end if;
  if cur.username = wanted then return 'unchanged'; end if;
  st := public.username_status(wanted);
  if st = 'invalid' then raise exception 'Use 3-20 lowercase letters, numbers or underscores.' using errcode = 'P0001', hint = 'invalid'; end if;
  if st = 'reserved' then raise exception 'That username is reserved.' using errcode = 'P0001', hint = 'reserved'; end if;
  if st = 'inappropriate' then raise exception 'That username isn''t allowed. Pick another.' using errcode = 'P0001', hint = 'inappropriate'; end if;
  if st = 'taken' then raise exception 'That username is taken.' using errcode = 'P0001', hint = 'taken'; end if;
  if st <> 'ok' then raise exception 'Pick a different username.' using errcode = 'P0001'; end if;
  if cur.username is not null and cur.username_credits < 1 then
    raise exception 'Changing your username costs $10.' using errcode = 'P0001', hint = 'payment_required';
  end if;
  update public.profiles
     set username = wanted, username_changed_at = now(),
         username_credits = username_credits - case when cur.username is null then 0 else 1 end
   where id = me;
  return 'changed';
exception when unique_violation then
  raise exception 'That username is taken.' using errcode = 'P0001', hint = 'taken';
end $$;
revoke execute on function public.set_username(text) from public, anon;
grant execute on function public.set_username(text) to authenticated;

-- Paid changes apply the requested name only if it passes every check; otherwise the credit is kept.
create or replace function public.grant_username_change(p_session text, p_user uuid, p_desired text, p_amount integer default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  wanted text := lower(btrim(coalesce(p_desired, '')));
  outcome text := 'credited';
begin
  insert into public.username_purchases (session_id, user_id, amount, desired) values (p_session, p_user, p_amount, wanted)
  on conflict (session_id) do nothing;
  if not found then return 'duplicate'; end if;
  update public.profiles set username_credits = username_credits + 1 where id = p_user;
  if not found then
    update public.username_purchases set result = 'no_profile' where session_id = p_session;
    return 'no_profile';
  end if;
  if public.username_status(wanted) = 'ok' and not exists (select 1 from public.profiles where username = wanted and id <> p_user) then
    begin
      update public.profiles set username = wanted, username_changed_at = now(), username_credits = username_credits - 1 where id = p_user;
      outcome := 'applied';
    exception when unique_violation then outcome := 'credited';
    end;
  end if;
  update public.username_purchases set result = outcome where session_id = p_session;
  return outcome;
end $$;
revoke execute on function public.grant_username_change(text, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.grant_username_change(text, uuid, text, integer) to service_role;

-- Display name and bio: the 30-day rule plus the word and look-alike checks, for users only.
create or replace function public.profiles_display_name_guard()
returns trigger language plpgsql as $$
declare
  by_user boolean := current_user = 'authenticated';
begin
  if new.display_name is distinct from old.display_name then
    new.display_name := nullif(btrim(regexp_replace(new.display_name, '\s+', ' ', 'g')), '');
    if new.display_name is distinct from old.display_name then
      if by_user and old.display_name_changed_at > now() - interval '30 days' then
        raise exception 'You can change your display name again on %.', to_char(old.display_name_changed_at + interval '30 days', 'FMMonth FMDD, YYYY')
          using errcode = 'P0001', hint = 'display_name_locked';
      end if;
      if by_user and new.display_name is not null and not public.text_is_clean(new.display_name) then
        raise exception 'That display name isn''t allowed. Please choose another.' using errcode = 'P0001', hint = 'inappropriate';
      end if;
      if by_user and new.display_name is not null and public.looks_official(new.display_name) then
        raise exception 'Display names can''t look like Folio staff.' using errcode = 'P0001', hint = 'reserved';
      end if;
      new.display_name_changed_at := now();
    end if;
  end if;
  if new.bio is distinct from old.bio then
    new.bio := nullif(btrim(new.bio), '');
    if by_user and new.bio is not null and not public.text_is_clean(new.bio) then
      raise exception 'Your bio has words that aren''t allowed. Please edit it.' using errcode = 'P0001', hint = 'inappropriate';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists profiles_display_name_guard on public.profiles;
create trigger profiles_display_name_guard before update on public.profiles
  for each row execute function public.profiles_display_name_guard();

-- Profiles that fail today's checks (for names set before a word was added). Read by the admin function.
create or replace function public.flagged_profiles()
returns table (id uuid, email text, username text, display_name text, bio text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, p.email, p.username, p.display_name, p.bio, p.created_at
  from public.profiles p
  where (p.username is not null and not public.text_is_clean(p.username))
     or (p.display_name is not null and (not public.text_is_clean(p.display_name) or public.looks_official(p.display_name)) and not p.is_admin)
     or (p.bio is not null and not public.text_is_clean(p.bio))
  order by p.created_at desc
  limit 200;
$$;
revoke execute on function public.flagged_profiles() from public, anon, authenticated;
grant execute on function public.flagged_profiles() to service_role;

-- Users also see when the team removed their display name or bio.
create or replace function public.my_account_activity()
returns table (id bigint, action text, detail jsonb, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.id, a.action,
         jsonb_strip_nulls(case a.action
           when 'set_plan' then jsonb_build_object('from', a.detail->'from', 'to', a.detail->'to', 'interval', a.detail->'interval', 'note', a.detail->'note')
           when 'set_username' then jsonb_build_object('from', a.detail->'from', 'to', a.detail->'to', 'note', a.detail->'note')
           when 'moderate_profile' then jsonb_build_object('cleared', a.detail->'cleared', 'made_private', a.detail->'made_private', 'note', a.detail->'note')
           else jsonb_build_object('trades_before', a.detail->'trades_before', 'trades_after', a.detail->'trades_after', 'note', a.detail->'note')
         end),
         a.created_at
  from public.admin_actions a
  where auth.uid() is not null
    and a.target_user_id = auth.uid()
    and a.admin_id is distinct from auth.uid()
    and a.action in ('edit_portfolio', 'set_plan', 'set_username', 'moderate_profile')
  order by a.created_at desc
  limit 50;
$$;
revoke execute on function public.my_account_activity() from public, anon;
grant execute on function public.my_account_activity() to authenticated;
