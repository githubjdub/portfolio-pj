-- "Tell us what's confusing": a short message from anyone on the site, read in Studio.
-- Nobody can read or write the table directly. Messages arrive through send_feedback(), which limits how many,
-- and only admins can list them. No IP address is stored, and a deleted account takes its messages with it.
-- Safe to run more than once.
create table if not exists public.feedback (
  id         bigint generated always as identity primary key,
  user_id    uuid references auth.users (id) on delete cascade, -- empty when someone isn't signed in
  body       text not null check (char_length(body) between 3 and 1000),
  page       text check (char_length(page) <= 120),
  device     text check (device in ('desktop', 'mobile', 'tablet')),
  created_at timestamptz not null default now(),
  done_at    timestamptz
);
create index if not exists feedback_open on public.feedback (created_at desc) where done_at is null;
create index if not exists feedback_sender on public.feedback (user_id, created_at);
alter table public.feedback enable row level security;
revoke all on public.feedback from anon, authenticated;
grant all on public.feedback to service_role;

create or replace function public.send_feedback(p_body text, p_page text default null, p_device text default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  msg text := btrim(regexp_replace(coalesce(p_body, ''), '[\u0001-\u0008\u000B-\u001F\u007F]', '', 'g'), E' \t\n');
begin
  if char_length(msg) < 3 then raise exception 'short' using errcode = 'P0001', hint = 'Write a few words first.'; end if;
  if char_length(msg) > 1000 then raise exception 'long' using errcode = 'P0001', hint = 'Keep it under 1,000 characters.'; end if;
  perform pg_advisory_xact_lock(hashtext('feedback'), hashtext(coalesce(me::text, 'visitor'))); -- one at a time, so many at once can't pass the limits
  if exists (select 1 from feedback where user_id is not distinct from me and body = msg and created_at > now() - interval '1 hour') then return true; end if; -- Send pressed twice
  if me is not null then
    if (select count(*) from feedback where user_id = me and created_at > now() - interval '1 day') >= 10 then
      raise exception 'limit' using errcode = 'P0001', hint = 'Thank you! That’s 10 messages today. Please send the rest tomorrow.';
    end if;
  elsif (select count(*) from feedback where user_id is null and created_at > now() - interval '1 day') >= 50 then
    raise exception 'limit' using errcode = 'P0001', hint = 'We’ve had a lot of messages today. Please try again tomorrow, or sign in to send yours now.';
  end if;
  insert into feedback (user_id, body, page, device)
  values (me, msg, nullif(left(regexp_replace(coalesce(p_page, ''), '[\u0001-\u001F\u007F]', '', 'g'), 120), ''), case when p_device in ('desktop', 'mobile', 'tablet') then p_device end);
  return true;
end $$;
revoke execute on function public.send_feedback(text, text, text) from public;
grant execute on function public.send_feedback(text, text, text) to anon, authenticated;

-- Studio: messages waiting for a look, newest first.
create or replace function public.admin_feedback()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.need_admin();
  return jsonb_build_object('open', (select count(*) from feedback where done_at is null), 'all', (select count(*) from feedback),
    'list', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'at', f.created_at, 'body', f.body, 'page', f.page, 'device', f.device,
        'user', f.user_id, 'u', p.username, 'bugs', coalesce(b.level, 0)) order by f.created_at desc, f.id desc)
      from (select * from feedback where done_at is null order by created_at desc, id desc limit 50) f
      left join profiles p on p.id = f.user_id
      left join profile_badges b on b.user_id = f.user_id and b.badge = 'bug_hunter'), '[]'::jsonb));
end $$;

-- Studio: done with a message, or not after all. p_badge also gives its sender one level of Bug Hunter, once per message.
create or replace function public.admin_feedback_done(p_id bigint, p_done boolean default true, p_badge boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare f feedback%rowtype;
begin
  perform public.need_admin();
  select * into f from feedback where id = p_id for update;
  if f.id is null then return public.admin_feedback(); end if; -- its sender deleted their account
  if p_done and p_badge and f.done_at is null and f.user_id is not null then
    perform public.admin_set_badge(f.user_id, 'bug_hunter', coalesce((select level from profile_badges where user_id = f.user_id and badge = 'bug_hunter'), 0) + 1);
  end if;
  update feedback set done_at = case when p_done then coalesce(f.done_at, now()) end where id = p_id;
  return public.admin_feedback();
end $$;
revoke execute on function public.admin_feedback() from public, anon;
revoke execute on function public.admin_feedback_done(bigint, boolean, boolean) from public, anon;
grant execute on function public.admin_feedback() to authenticated;
grant execute on function public.admin_feedback_done(bigint, boolean, boolean) to authenticated;

-- What the banner, the first page and the sign-up window promise a new member: the Grand Opening gift, and every season
-- gift that's on, with the moment it ends. Two seasons can overlap. 'season' stays for pages opened before this update.
create or replace function public.founding_offer()
returns jsonb language sql stable security definer set search_path = public as $$
  with t as (select (now() at time zone 'America/New_York')::date as today),
  s as (
    select s.id, s.starts, g.coins, least(g.picks, cardinality(g.items)) as items,
      (make_date(extract(year from t.today)::int + case when s.starts > s.ends and to_char(t.today, 'MMDD')::int >= s.starts then 1 else 0 end, s.ends / 100, s.ends % 100) + 1)::timestamp
        at time zone 'America/New_York' as ends
    from public.season_gifts g join public.avatar_seasons s on s.id = g.season cross join t
    where g.enabled and public.avatar_season_open(s.id))
  select jsonb_build_object('open', now() < c.promo_ends, 'ends', c.promo_ends, 'coins', c.promo_coins,
    'season', (select jsonb_build_object('id', id, 'coins', coins, 'items', items) from s order by starts, id limit 1),
    'seasons', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'coins', coins, 'items', items, 'ends', ends) order by ends, id) from s), '[]'::jsonb))
  from public.coin_settings c where c.id = 1;
$$;
revoke execute on function public.founding_offer() from public;
grant execute on function public.founding_offer() to anon, authenticated, service_role;

notify pgrst, 'reload schema';
