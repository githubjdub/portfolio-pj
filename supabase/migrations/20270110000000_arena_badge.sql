-- Arena badge on public profiles: where a member's shared return ranks against other Folio members who share
-- performance, members of Congress and hedge funds. Only counts leave the database, never anyone else's return.
-- Shown only when the member shares performance on a public profile (or to the member themselves).
create or replace function public.public_arena_badge(name text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with me as (
    select p.id, s.snapshot
    from public.profiles p
    join public.profile_showcase s on s.user_id = p.id
    where p.username = lower(btrim(coalesce(name, '')))
      and (p.is_public or p.id = auth.uid())
      and s.enabled and s.show_performance
      and s.updated_at > now() - interval '30 days'
  ),
  mine as (
    select per, (me.snapshot -> 'returns' -> per ->> 'p')::numeric as r0
    from me, unnest(array['YTD', '1Y']) as per
    where jsonb_typeof(me.snapshot -> 'returns' -> per -> 'p') = 'number'
  ),
  field as (
    select p.id, per, (s.snapshot -> 'returns' -> per ->> 'p')::numeric as r
    from public.profiles p
    join public.profile_showcase s on s.user_id = p.id,
    unnest(array['YTD', '1Y']) as per
    where p.is_public and p.username is not null
      and s.enabled and s.show_performance
      and s.updated_at > now() - interval '30 days'
      and jsonb_typeof(s.snapshot -> 'returns' -> per -> 'p') = 'number'
  )
  select jsonb_object_agg(m.per, jsonb_build_object(
    'ret', m.r0,
    'members', (select jsonb_build_object('n', count(*), 'beat', count(*) filter (where f.r < m.r0))
                from field f, me where f.per = m.per and f.id <> me.id),
    'congress', (select jsonb_build_object('n', count(*), 'beat', count(*) filter (where a.est < m.r0))
                 from public.arena_perf a where a.kind = 'congress' and a.period = m.per),
    'funds', (select jsonb_build_object('n', count(*), 'beat', count(*) filter (where a.est < m.r0))
              from public.arena_perf a where a.kind = 'fund' and a.period = m.per)
  ))
  from mine m;
$$;
revoke execute on function public.public_arena_badge(text) from public;
grant execute on function public.public_arena_badge(text) to anon, authenticated, service_role;
