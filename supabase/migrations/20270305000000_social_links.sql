-- Social links on a profile.
--
--   * profiles.links holds one handle per network, {"instagram": "you"}, and never an address. The site writes the address
--     itself, so a link can only lead to an account on one of these networks: not to an adult site, a page of links or a
--     shortener.
--   * Handles pass the same word check as names and bios, plus a stricter one for adult accounts, looked for anywhere in the
--     handle since a handle is one word. Names like Essex, Milford and NuDesign still pass.
--     The check runs again each time a profile is shown, so a word added later hides a link at once.
--   * Visitors see the "You're leaving Folio" notice first and can report a link there. Studio can remove someone's links.
-- Bios can hold links too, so more adult sites are blocked there.
-- Run after 20270304000000_fund_vs_congress.sql. Safe to run more than once.

alter table public.profiles add column if not exists links jsonb;        -- null: none
grant update (links) on public.profiles to authenticated;

-- What is wrong with a member's links, in words for them, or null when they're fine. Same patterns as SOCIAL in
-- src/app/21b-social.js (a test compares the two).
create or replace function public.social_links_problem(p_links jsonb)
returns text language plpgsql stable security definer set search_path = public as $$
declare net text; v jsonb; h text; pattern text;
begin
  if p_links is null then return null; end if;
  if jsonb_typeof(p_links) <> 'object' then return 'Those links couldn’t be read.'; end if;
  for net, v in select e.key, e.value from jsonb_each(p_links) e loop
    pattern := case net
      when 'instagram'  then '^[a-z0-9_][a-z0-9._]{0,29}$'
      when 'x'          then '^[a-z0-9_]{1,15}$'
      when 'tiktok'     then '^[a-z0-9._]{2,24}$'
      when 'youtube'    then '^[a-z0-9._-]{3,30}$'
      when 'linkedin'   then '^[a-z0-9-]{3,100}$'
      when 'threads'    then '^[a-z0-9_][a-z0-9._]{0,29}$'
      when 'facebook'   then '^[a-z0-9.]{5,50}$'
      when 'stocktwits' then '^[a-zA-Z0-9_]{1,30}$'
    end;
    if pattern is null then return 'That network isn’t on the list.'; end if;
    h := v #>> '{}';
    if jsonb_typeof(v) <> 'string' or h !~ pattern then return 'One of the handles doesn’t look right.'; end if;
    if not public.text_is_clean(h) or regexp_replace(public.name_normalize(h), '[^a-z]', '', 'g')
       ~ '(onlyfans|fansly|fanvue|nsfw|hentai|camgirl|camsex|sexcam|sexchat|sexting|sextape|sexwork|(?<!es|us|dle)sexy|nudes(?!ign)|nude$|milf(?!o)|bdsm|fetish|erotic(?!k)|hotwife|escort|findom(?!ai|in)|^xxx|xxx$)' then
      return 'That account isn’t allowed on Folio.';
    end if;
  end loop;
  return null;
end $$;
revoke execute on function public.social_links_problem(jsonb) from public, anon;
grant execute on function public.social_links_problem(jsonb) to authenticated;     -- the trigger below runs as the member

create or replace function public.profiles_links_guard()
returns trigger language plpgsql as $$
declare problem text;
begin
  if new.links = '{}'::jsonb then new.links := null; end if;
  if current_user = 'authenticated' and new.links is not null then
    problem := public.social_links_problem(new.links);
    if problem is not null then raise exception '%', problem using errcode = 'P0001', hint = 'social_link'; end if;
  end if;
  return new;
end $$;
drop trigger if exists profiles_links_guard on public.profiles;
create trigger profiles_links_guard before update of links on public.profiles
  for each row execute function public.profiles_links_guard();

-- The links on a public profile, or your own: only the ones that pass today's rules.
create or replace function public.public_links(name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_object_agg(e.key, e.value)
  from public.profiles p cross join lateral jsonb_each(case when jsonb_typeof(p.links) = 'object' then p.links end) e
  where p.username = lower(btrim(coalesce(name, ''))) and (p.is_public or p.id = auth.uid())
    and public.social_links_problem(jsonb_build_object(e.key, e.value)) is null;
$$;
revoke execute on function public.public_links(text) from public;
grant execute on function public.public_links(text) to anon, authenticated;

-- "Names to review" in Studio also lists profiles with a link that breaks today's rules.
create or replace function public.flagged_profiles()
returns table (id uuid, email text, username text, display_name text, bio text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, p.email, p.username, p.display_name, p.bio, p.created_at
  from public.profiles p
  where (p.username is not null and not public.text_is_clean(p.username))
     or (p.display_name is not null and (not public.text_is_clean(p.display_name) or public.looks_official(p.display_name)) and not p.is_admin)
     or (p.bio is not null and (not public.text_is_clean(p.bio) or public.bio_link_problem(p.bio) is not null))
     or public.social_links_problem(p.links) is not null
  order by p.created_at desc
  limit 200;
$$;
revoke execute on function public.flagged_profiles() from public, anon, authenticated;
grant execute on function public.flagged_profiles() to service_role;

-- More sites that links in bios can't go to.
insert into public.blocked_link_domains (domain, reason) values
  ('fanvue.com', 'adult'), ('manyvids.com', 'adult'), ('justfor.fans', 'adult'), ('loyalfans.com', 'adult'), ('fancentro.com', 'adult'),
  ('clips4sale.com', 'adult'), ('allmylinks.com', 'adult'), ('spankbang.com', 'adult'), ('eporner.com', 'adult'), ('tube8.com', 'adult'),
  ('beeg.com', 'adult'), ('brazzers.com', 'adult'), ('bongacams.com', 'adult'), ('cam4.com', 'adult'), ('livejasmin.com', 'adult'),
  ('myfreecams.com', 'adult'), ('camsoda.com', 'adult'), ('literotica.com', 'adult'), ('fetlife.com', 'adult'), ('adultfriendfinder.com', 'adult')
on conflict (domain) do nothing;
