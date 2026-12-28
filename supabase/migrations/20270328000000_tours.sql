-- Tours and first questions. Run after 20270327000000_safe_copies.sql. Safe to run more than once.
--   * When a member was last here, so someone back after 30 days can be asked if they want to be shown around again.
--   * How often each tour, set of questions and offer starts, is finished or is skipped. Counted without who, for Studio.
--   * Studio > Retention shows those totals, and whether members who finished a tour in their first week came back more.

-- The caller's own last visit before this one.
create or replace function public.my_last_visit()
returns timestamptz language sql stable security definer set search_path = public as $$
  select max(created_at) from page_views where user_id = auth.uid() and created_at < now() - interval '1 hour';
$$;
revoke execute on function public.my_last_visit() from public, anon;
grant execute on function public.my_last_visit() to authenticated;

alter table public.member_actions drop constraint if exists member_actions_kind_check;
alter table public.member_actions add constraint member_actions_kind_check
  check (kind in ('share', 'invite', 'stock', 'import', 'export', 'tour'));   -- tour: finished one

-- name: a tour ('home'), a page's first questions ('ask:retirement') or an offer ('offer:back'; done means they said yes).
create table if not exists public.tour_counts (
  day     date not null default current_date,
  name    text not null check (name ~ '^((ask|offer):)?[a-z-]{2,24}$'),
  began   integer not null default 0,
  done    integer not null default 0,
  skipped integer not null default 0,
  primary key (name, day)
);
alter table public.tour_counts enable row level security;
revoke all on public.tour_counts from anon, authenticated;
grant all on public.tour_counts to service_role;

-- Visitors have tours too, so anyone may count one. Admins aren't counted, and made-up names can't fill the table.
create or replace function public.note_tour(p_name text, p_how text)
returns void language sql volatile security definer set search_path = public as $$
  insert into tour_counts as c (name, began, done, skipped)
  select p_name, (p_how = 'began')::int, (p_how = 'done')::int, (p_how = 'skipped')::int
  where p_name ~ '^((ask|offer):)?[a-z-]{2,24}$' and p_how in ('began', 'done', 'skipped')
    and not exists (select 1 from profiles where id = auth.uid() and is_admin)
    and (exists (select 1 from tour_counts where name = p_name) or (select count(distinct name) from tour_counts) < 100)
  on conflict (name, day) do update set began = c.began + excluded.began, done = c.done + excluded.done, skipped = c.skipped + excluded.skipped;
$$;
revoke execute on function public.note_tour(text, text) from public;
grant execute on function public.note_tour(text, text) to anon, authenticated;

-- Studio > Retention: the tours of the past 30 days, and one more thing to compare members' first week by.
do $$
declare src text := pg_get_functiondef('public.admin_retention(text)'::regprocedure);
begin
  if src not like '%tour_counts%' then
    src := replace(src, '''today'', today, ''counted'', counted,', '''today'', today, ''counted'', counted,
    -- Counted without who: [name, began, done, skipped].
    ''tours'', (select jsonb_build_object(''since'', (select min(day) from tour_counts), ''by'', coalesce(jsonb_agg(jsonb_build_array(name, began, done, skipped) order by began desc, name), ''[]''::jsonb))
              from (select name, sum(began) as began, sum(done) as done, sum(skipped) as skipped from tour_counts where day > today - 30 group by 1) x),');
    src := replace(src, 'union all select ''recap'', (select', 'union all select ''tour'', (select (min(at) at time zone tz)::date from member_actions where kind = ''tour'')
          union all select ''recap'', (select');
    execute src;
  end if;
end $$;
