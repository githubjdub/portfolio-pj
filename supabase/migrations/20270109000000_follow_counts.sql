-- "Most followed on Folio": how many members follow each hedge fund and member of Congress.
-- Counts only; who follows what stays private.
create or replace function public.arena_follow_counts()
returns table (kind text, key text, label text, followers bigint)
language sql
stable
security definer
set search_path = public
as $$
  select w.kind, w.key, max(w.label), count(*)
  from ci_watch w
  where w.kind in ('fund', 'member')
  group by w.kind, w.key
  order by count(*) desc, w.key
  limit 300;
$$;
revoke all on function public.arena_follow_counts() from public, anon;
grant execute on function public.arena_follow_counts() to authenticated, service_role;
