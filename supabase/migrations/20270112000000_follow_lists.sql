-- Followers and following lists on public profiles, like a social profile.
-- Only people with public profiles are listed. Followers with private profiles are counted but not named.

create or replace function public.member_follow_list(name text, which text, lim integer default 50, skip integer default 0)
returns jsonb language sql stable security definer set search_path = public as $$
  with owner as (
    select p.id from public.profiles p
    where p.username = lower(btrim(coalesce(name, ''))) and (p.is_public or p.id = auth.uid())
  ),
  edges as (
    select case when which = 'followers' then f.follower else f.followee end as uid, f.created_at
    from public.profile_follows f, owner o
    where (which = 'followers' and f.followee = o.id) or (which = 'following' and f.follower = o.id)
  ),
  shown as (
    select q.username, q.display_name, q.plan = 'pro' as is_pro, e.created_at,
           exists (select 1 from public.profile_follows m where m.follower = auth.uid() and m.followee = q.id) as i_follow,
           coalesce(q.id = auth.uid(), false) as is_me
    from edges e join public.profiles q on q.id = e.uid
    where q.is_public and q.username is not null
  )
  select case when not exists (select 1 from owner) then null else jsonb_build_object(
    'total', (select count(*) from shown),
    'hidden', (select count(*) from edges) - (select count(*) from shown),
    'people', coalesce((select jsonb_agg(to_jsonb(x) - 'created_at' order by x.created_at desc)
                        from (select * from shown order by created_at desc
                              limit least(greatest(coalesce(lim, 50), 1), 100) offset greatest(coalesce(skip, 0), 0)) x), '[]'::jsonb))
  end
  where which in ('followers', 'following');
$$;
revoke execute on function public.member_follow_list(text, text, integer, integer) from public;
grant execute on function public.member_follow_list(text, text, integer, integer) to anon, authenticated, service_role;
