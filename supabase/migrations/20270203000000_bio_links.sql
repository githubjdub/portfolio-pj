-- Links in bios. Run after 20270202000000_coins.sql. Safe to run more than once.
-- Bios can now hold up to 3 web links (the site shows them as links, with a "You're leaving Folio" warning).
-- The bio still has to pass text_is_clean, and each link has to pass these rules:
--   * http(s) or www. only. No javascript:, data:, file: or other schemes anywhere in the bio.
--   * A website name, not an IP address, and no "name@" in front of the site (hides the real site).
--   * Not a link shortener (they hide where the link goes) and not a site in blocked_link_domains.
-- Admins add or remove domains in the SQL editor (subdomains are covered too):
--   insert into public.blocked_link_domains (domain, reason) values ('example.com', 'blocked');
--   delete from public.blocked_link_domains where domain = 'example.com';

create table if not exists public.blocked_link_domains (
  domain     text primary key check (domain ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$'),
  reason     text not null default 'blocked' check (reason in ('blocked', 'adult', 'shortener', 'scam')),
  created_at timestamptz not null default now()
);
alter table public.blocked_link_domains enable row level security;
revoke all on public.blocked_link_domains from anon, authenticated;

insert into public.blocked_link_domains (domain, reason) values
  ('bit.ly', 'shortener'), ('bitly.com', 'shortener'), ('tinyurl.com', 'shortener'), ('t.co', 'shortener'), ('goo.gl', 'shortener'),
  ('ow.ly', 'shortener'), ('is.gd', 'shortener'), ('v.gd', 'shortener'), ('buff.ly', 'shortener'), ('rebrand.ly', 'shortener'),
  ('cutt.ly', 'shortener'), ('shorturl.at', 'shortener'), ('tiny.cc', 'shortener'), ('rb.gy', 'shortener'), ('t.ly', 'shortener'),
  ('s.id', 'shortener'), ('lnkd.in', 'shortener'), ('shorte.st', 'shortener'), ('adf.ly', 'shortener'), ('bl.ink', 'shortener'),
  ('pornhub.com', 'adult'), ('xvideos.com', 'adult'), ('xnxx.com', 'adult'), ('xhamster.com', 'adult'), ('redtube.com', 'adult'),
  ('youporn.com', 'adult'), ('onlyfans.com', 'adult'), ('fansly.com', 'adult'), ('chaturbate.com', 'adult'), ('stripchat.com', 'adult'),
  ('grabify.link', 'scam'), ('iplogger.org', 'scam'), ('iplogger.com', 'scam'), ('2no.co', 'scam')
on conflict (domain) do nothing;

-- Null when the bio's links are fine, else a message for the person writing it.
create or replace function public.bio_link_problem(txt text)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  t text := lower(coalesce(txt, ''));
  links text[];
  host text;
  bad text;
  hosts text[] := '{}';
begin
  if t ~ '(javascript|vbscript|data|file|blob)\s*:' then
    return 'Bios can only link to websites (https://…).';
  end if;
  select coalesce(array_agg(m[1]), '{}') into links
    from regexp_matches(t, '((?:https?://|www\.)[^\s<>"'']+)', 'g') m;
  if cardinality(links) > 3 then
    return 'Bios can have up to 3 links.';
  end if;
  foreach host in array links loop
    host := regexp_replace(host, '^(https?://)', '');
    if split_part(split_part(split_part(host, '/', 1), '?', 1), '#', 1) like '%@%' then
      return 'Links can''t have a name and @ before the website.';
    end if;
    host := split_part(split_part(split_part(split_part(host, '/', 1), '?', 1), '#', 1), ':', 1);
    host := regexp_replace(host, '[.,;:!?)\]]+$', '');
    if host ~ '^[0-9.]+$' or host like '[%' then
      return 'Links need a website name, not an IP address.';
    end if;
    if host !~ '^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$' then
      return 'One of the links doesn''t look like a website address.';
    end if;
    hosts := hosts || host;
  end loop;
  -- Plain domain names count too ("visit pornhub.com"), so they can't dodge the list by skipping https://.
  hosts := hosts || coalesce((select array_agg(m[1]) from regexp_matches(t, '([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})', 'g') m), '{}');
  select b.reason into bad
    from public.blocked_link_domains b, unnest(hosts) h
    where h = b.domain or h like '%.' || b.domain
    order by b.reason = 'shortener' limit 1;
  if bad = 'shortener' then
    return 'Link shorteners hide where a link goes. Please use the full address.';
  elsif bad is not null then
    return 'One of the links goes to a site that isn''t allowed on Folio.';
  end if;
  return null;
end $$;
revoke execute on function public.bio_link_problem(text) from public, anon;
grant execute on function public.bio_link_problem(text) to authenticated;

-- Same guard as 20261223000000_name_safety.sql, plus the link rules for bios.
create or replace function public.profiles_display_name_guard()
returns trigger language plpgsql as $$
declare
  by_user boolean := current_user = 'authenticated';
  problem text;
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
    problem := case when by_user and new.bio is not null then public.bio_link_problem(new.bio) end;
    if problem is not null then
      raise exception '%', problem using errcode = 'P0001', hint = 'bio_link';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists profiles_display_name_guard on public.profiles;
create trigger profiles_display_name_guard before update on public.profiles
  for each row execute function public.profiles_display_name_guard();

-- Studio's flagged list now includes bios whose links break today's rules (say, a domain added to the list later).
create or replace function public.flagged_profiles()
returns table (id uuid, email text, username text, display_name text, bio text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, p.email, p.username, p.display_name, p.bio, p.created_at
  from public.profiles p
  where (p.username is not null and not public.text_is_clean(p.username))
     or (p.display_name is not null and (not public.text_is_clean(p.display_name) or public.looks_official(p.display_name)) and not p.is_admin)
     or (p.bio is not null and (not public.text_is_clean(p.bio) or public.bio_link_problem(p.bio) is not null))
  order by p.created_at desc
  limit 200;
$$;
revoke execute on function public.flagged_profiles() from public, anon, authenticated;
grant execute on function public.flagged_profiles() to service_role;
