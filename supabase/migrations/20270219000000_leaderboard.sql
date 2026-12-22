-- Leaderboard: members with a public profile, ranked by returns, Cred, posts, Coins or followers. Free, and open to
-- visitors too. It only uses what a profile already shows, and anyone can leave it (set_leaderboard).
--
-- Kept fair:
--   returns    only numbers Folio worked out itself from saved trades, over the whole period, from members who share them
--   posts      upvotes on posts, not how many were posted, under Cred's own limits on who can upvote and how often
--   coins      awards from other members, never a balance
--   followers  leaves out the follow every account makes automatically at sign-up
-- A board opens once 3 members are on it. Only results above zero are listed.

alter table public.profiles add column if not exists on_leaderboard boolean not null default true;

-- One number per member for a board, whoever they are. leaderboard() decides who can be listed.
create or replace function public.leaderboard_values(p_board text, p_period text)
returns table (user_id uuid, value numeric, extra integer, as_of date)
language plpgsql stable security definer set search_path = public as $$
declare since timestamptz := case when p_period = '30D' then now() - interval '30 days' else '-infinity'::timestamptz end;
begin
  if p_board = 'returns' then
    return query
      with s as (
        select sc.user_id as uid, (sc.snapshot -> 'returns' -> p_period ->> 'p')::numeric as ret,
               case when sc.snapshot -> 'series' -> 0 ->> 0 ~ '^\d{4}-(0[1-9]|1[0-2])-([01]\d|2[0-8])' then to_date(left(sc.snapshot -> 'series' -> 0 ->> 0, 10), 'YYYY-MM-DD')
                    when sc.snapshot -> 'series' -> 0 ->> 0 ~ '^\d{4}-(0[1-9]|1[0-2])' then to_date(left(sc.snapshot -> 'series' -> 0 ->> 0, 7) || '-28', 'YYYY-MM-DD') end as first_day,
               case when sc.snapshot -> 'series' -> -1 ->> 0 ~ '^\d{4}-(0[1-9]|1[0-2])-([01]\d|2[0-8])' then to_date(left(sc.snapshot -> 'series' -> -1 ->> 0, 10), 'YYYY-MM-DD')
                    when sc.snapshot -> 'series' -> -1 ->> 0 ~ '^\d{4}-(0[1-9]|1[0-2])' then to_date(left(sc.snapshot -> 'series' -> -1 ->> 0, 7) || '-28', 'YYYY-MM-DD') end as last_day
        from profile_showcase sc
        where sc.enabled and sc.show_performance
          and jsonb_typeof(sc.snapshot -> 'checked') = 'object'                       -- worked out by Folio, not typed in
          and jsonb_typeof(sc.snapshot -> 'returns' -> p_period -> 'p') = 'number'
          and jsonb_typeof(sc.snapshot -> 'series') = 'array'
      )
      select s.uid, s.ret, null::integer, s.last_day from s
      where s.last_day >= ny_today() - 140                                             -- a quarterly report is up to 138 days old
        and case p_period when '1Y' then s.last_day - s.first_day >= 358               -- the full period, with a week of slack
                          when 'YTD' then s.first_day < date_trunc('year', s.last_day)::date and extract(year from s.last_day) = extract(year from ny_today())
                          else true end;                                               -- 3Y is only there with three full years
  elsif p_board = 'cred' then
    return query select b.user_id, (case when p_period = '30D' then b.month else b.cred end)::numeric, b.cred, null::date from cred_board() b;
  elsif p_board = 'posts' then
    return query
      select l.user_id, count(*)::numeric, count(distinct l.ref)::integer, null::date
      from cred_ledger l join profile_activity a on a.user_id = l.user_id and l.ref = 'p:' || a.id
      where l.kind = 'upvote' and l.at > since and posts_visible(a.user_id)
      group by l.user_id;
  elsif p_board = 'coins' then
    return query
      select a.recipient, sum(a.amount)::numeric, count(distinct a.giver)::integer, null::date
      from coin_awards a where a.created_at > since group by a.recipient;
  elsif p_board = 'followers' then
    return query
      select f.followee, count(*)::numeric, null::integer, null::date
      from profile_follows f join profiles fp on fp.id = f.follower
      where f.created_at > since and f.created_at > fp.created_at + interval '5 minutes'
      group by f.followee;
  end if;
end $$;
revoke all on function public.leaderboard_values(text, text) from public, anon, authenticated;

-- {"total", "open_at", "rows": [top 25], "me": your own place, or why you aren't listed}
create or replace function public.leaderboard(p_board text default 'returns', p_period text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  board text := case when p_board in ('returns', 'cred', 'posts', 'coins', 'followers') then p_board else 'returns' end;
  per text := case when board = 'returns' then case when p_period in ('YTD', '1Y', '3Y') then p_period else '1Y' end
                   else case when p_period = 'ALL' then 'ALL' else '30D' end end;
  open_at constant integer := 3;
  me uuid := auth.uid();
  res jsonb;
begin
  with v as materialized (select * from leaderboard_values(board, per)),
  r as materialized (
    select v.*, p.username, p.display_name, p.plan = 'pro' as is_pro, rank() over (order by v.value desc) as place
    from v join profiles p on p.id = v.user_id
    where p.is_public and p.username is not null and p.on_leaderboard and v.value > 0
  ),
  n as (select count(*)::integer as total from r)
  select jsonb_build_object(
    'board', board, 'period', per, 'total', n.total, 'open_at', open_at,
    'rows', case when n.total < open_at then '[]'::jsonb else
      (select jsonb_agg(jsonb_build_object('place', t.place, 'username', t.username, 'display_name', t.display_name, 'is_pro', t.is_pro,
                'tier', c.tier, 'value', t.value, 'extra', t.extra, 'as_of', t.as_of, 'is_me', t.user_id is not distinct from me)
              order by t.place, t.username)
       from (select * from r order by place, username limit 25) t left join cred_board() c on c.user_id = t.user_id) end,
    'me', (select jsonb_strip_nulls(jsonb_build_object(
              'username', p.username, 'display_name', p.display_name, 'on', p.on_leaderboard, 'value', v.value, 'extra', v.extra,
              'place', case when n.total >= open_at then (select r.place from r where r.user_id = me) end,
              'why', case when p.username is null or not p.is_public then 'private'
                          when not p.on_leaderboard then 'off'
                          when board = 'returns' and v.value is null then
                            case when not exists (select 1 from profile_showcase s where s.user_id = me and s.enabled and s.show_performance) then 'returns_off'
                                 when not exists (select 1 from profile_showcase s where s.user_id = me and jsonb_typeof(s.snapshot -> 'checked') = 'object') then 'unchecked'
                                 else 'history' end
                          when coalesce(v.value, 0) <= 0 then 'zero' end))
           from profiles p left join v on v.user_id = p.id where p.id = me))
  into res from n;
  return res;
end $$;
revoke execute on function public.leaderboard(text, text) from public;
grant execute on function public.leaderboard(text, text) to anon, authenticated, service_role;

create or replace function public.my_leaderboard()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('on', p.on_leaderboard) from public.profiles p where p.id = auth.uid();
$$;
create or replace function public.set_leaderboard(p_on boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in first.'; end if;
  update public.profiles set on_leaderboard = coalesce(p_on, true) where id = auth.uid();
  return public.my_leaderboard();
end $$;
revoke execute on function public.my_leaderboard() from public, anon;
revoke execute on function public.set_leaderboard(boolean) from public, anon;
grant execute on function public.my_leaderboard() to authenticated;
grant execute on function public.set_leaderboard(boolean) to authenticated;
