-- Run after 20270325000000_compare_review_talk.sql.
-- A member's own page: what they wrote, hid from their feed and upvoted. Only ever about whoever is signed in.

-- One post as someone sees it on a list, or null when it isn't shared with them (anymore), or one of them blocked the other.
create or replace function public.post_card(a public.profile_activity)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare it jsonb;
begin
  if a.id is null or is_blocked(a.user_id, auth.uid()) or is_blocked(auth.uid(), a.user_id) then return null; end if;
  it := post_items(a);
  if it is null then return null; end if;
  return (select jsonb_build_object('id', a.id, 'username', p.username, 'display_name', p.display_name, 'is_pro', p.plan = 'pro', 'items', it, 'as_of', a.as_of, 'created_at', a.created_at)
          from profiles p where p.id = a.user_id);
end $$;
revoke execute on function public.post_card(public.profile_activity) from public, anon, authenticated;
grant execute on function public.post_card(public.profile_activity) to service_role;

-- p_what: comments, hidden (from my feed) or upvoted. The newest first, a page at a time: next is where the next page starts, null at the end.
-- Something that isn't shared anymore is left out, so a page can be shorter than p_lim. A comment of mine stays, without the post it was on.
create or replace function public.my_activity(p_what text, p_before timestamptz default null, p_lim integer default 20)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  lim int := least(greatest(coalesce(p_lim, 20), 1), 50);
  upto timestamptz := coalesce(p_before, 'infinity');
  got jsonb;
  n int;
  last timestamptz;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in to see this.'; end if;
  if p_what = 'comments' then
    with page as (select * from post_comments c where c.author = me and c.removed_at is null and c.created_at < upto order by c.created_at desc, c.id desc limit lim)
    select count(*), min(x.created_at), jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', x.id, 'at', x.created_at, 'body', x.body, 'edited', case when x.edited_at is not null then true end, 'stock', x.ticker,
        'post', case when x.ticker is null then post_card(a) end,
        'votes', (select count(*) from cred_votes v where v.author = me and v.target = 'c:' || x.id),
        'replies', (select count(*) from post_comments k where k.parent_id = x.id and k.removed_at is null))) order by x.created_at desc, x.id desc)
      into n, last, got from page x left join profile_activity a on a.id = x.post_id;
  elsif p_what = 'hidden' then
    with page as (select * from post_hides h where h.user_id = me and h.created_at < upto order by h.created_at desc, h.post_id desc limit lim)
    select count(*), min(x.created_at), jsonb_agg(jsonb_build_object('at', x.created_at, 'post', c.card) order by x.created_at desc, x.post_id desc) filter (where c.card is not null)
      into n, last, got from page x join profile_activity a on a.id = x.post_id cross join lateral (select post_card(a) as card) c;
  elsif p_what = 'upvoted' then
    -- A post, a comment, or a quarterly report, which is shown as the post that announced it.
    with page as (select * from cred_votes v where v.voter = me and v.created_at < upto order by v.created_at desc, v.target desc limit lim),
    seen as (
      select x.created_at, x.target, case when left(x.target, 2) = 'c:' then (
          select jsonb_build_object('comment', jsonb_strip_nulls(jsonb_build_object('id', c.id, 'at', c.created_at, 'body', c.body, 'u', p.username, 'name', p.display_name, 'stock', c.ticker, 'post', d.card)))
          from post_comments c join profiles p on p.id = c.author left join profile_activity a on a.id = c.post_id cross join lateral (select case when c.ticker is null then post_card(a) end as card) d
          where c.id = substr(x.target, 3)::bigint and c.author = x.author and c.removed_at is null and (c.ticker is not null or d.card is not null)
            and not is_blocked(c.author, me) and not is_blocked(me, c.author))
        else (select jsonb_build_object('post', d.card) from profile_activity a cross join lateral (select post_card(a) as card) d
          where a.user_id = x.author and d.card is not null and case when left(x.target, 2) = 'p:' then a.id = substr(x.target, 3)::bigint else a.kind <> 'trades' and a.period = substr(x.target, 3)::date end
          order by a.id desc limit 1) end as what
      from page x)
    select count(*), min(s.created_at), jsonb_agg(s.what || jsonb_build_object('at', s.created_at) order by s.created_at desc, s.target desc) filter (where s.what is not null)
      into n, last, got from seen s;
  else raise exception 'what' using errcode = 'P0001', hint = 'That list doesn’t exist.'; end if;
  return jsonb_build_object('rows', coalesce(got, '[]'::jsonb), 'next', case when n = lim then last end);
end $$;
revoke execute on function public.my_activity(text, timestamptz, integer) from public, anon;
grant execute on function public.my_activity(text, timestamptz, integer) to authenticated;
