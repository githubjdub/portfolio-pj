-- "Followers only": members can keep their returns, their holdings or their trades for the people who follow them.
-- Made so that nothing can leak: show_performance, holdings and snapshot keep meaning "what everyone sees", so every page and list that
-- reads them stays right without a change. What is for followers only sits in a column of its own (followers), which two functions open:
-- public_showcase() and compare_with(), for followers and the member.
-- Nobody's choices change: everything shared today stays for everyone until a member picks Followers.

alter table public.profile_showcase
  add column if not exists followers_perf boolean not null default false,
  add column if not exists followers_holdings text not null default 'none',
  add column if not exists followers jsonb;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'profile_showcase_followers_holdings' and conrelid = 'public.profile_showcase'::regclass) then
    alter table public.profile_showcase add constraint profile_showcase_followers_holdings check (followers_holdings in ('none', 'top', 'all'));
  end if;
end $$;
-- The choices are the member's to make; the followers' part itself is only ever written by the triggers below.
grant insert (followers_perf, followers_holdings) on public.profile_showcase to authenticated;
grant update (followers_perf, followers_holdings) on public.profile_showcase to authenticated;

alter table public.comment_settings drop constraint if exists comment_settings_trades_for;
alter table public.comment_settings add constraint comment_settings_trades_for check (trades_for in ('everyone', 'followers', 'pro'));

-- Whether the person asking follows a member, or is that member. Blocking someone ends the follow, so a blocked person never counts.
create or replace function public.follows_member(p_owner uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_owner is not distinct from auth.uid() or exists (select 1 from public.profile_follows f where f.follower = auth.uid() and f.followee = p_owner);
$$;
revoke execute on function public.follows_member(uuid) from public, anon, authenticated;

-- Without the returns, the record that Folio worked out from them goes as well. Older reports kept it.
create or replace function public.showcase_trim(snap jsonb, perf boolean, holdings text, show_values boolean)
returns jsonb language plpgsql immutable set search_path = public as $$
begin
  snap := case when jsonb_typeof(snap) = 'object' then snap else '{}'::jsonb end;
  if not show_values then
    snap := snap - 'value' - 'gain' - 'cost';
    if jsonb_typeof(snap -> 'holdings') = 'array' then
      snap := jsonb_set(snap, '{holdings}', (select coalesce(jsonb_agg(h - 'v' - 'g' - 'shares'), '[]'::jsonb) from jsonb_array_elements(snap -> 'holdings') h));
    end if;
  end if;
  if holdings = 'none' then
    snap := snap - 'holdings' - 'sectors';
  elsif holdings = 'top' and jsonb_typeof(snap -> 'holdings') = 'array' then
    snap := jsonb_set(snap, '{holdings}', (select coalesce(jsonb_agg(h order by n), '[]'::jsonb) from jsonb_array_elements(snap -> 'holdings') with ordinality x(h, n) where n <= 5));
  end if;
  if not perf then
    snap := snap - 'series' - 'returns' - 'bench' - 'total' - 'traits' - 'radar';
    if jsonb_typeof(snap -> 'checked') = 'object' then snap := jsonb_set(snap, '{checked}', (snap -> 'checked') - 'live'); end if;
  end if;
  return snap;
end $$;

-- ---- One update, kept in two parts ----
-- Everything a member shares, followers' part included.
create or replace function public.showcase_whole(s public.profile_showcase)
returns jsonb language sql immutable set search_path = public as $$
  select s.snapshot || coalesce(s.followers, '{}'::jsonb);
$$;
-- The part everyone sees. With something kept for followers, dollar amounts are for followers too.
create or replace function public.showcase_open(snap jsonb, s public.profile_showcase)
returns jsonb language plpgsql immutable set search_path = public as $$
begin
  if jsonb_typeof(snap) is distinct from 'object' or not (s.followers_perf or s.followers_holdings <> 'none') then return snap; end if;
  return public.showcase_trim(snap, s.show_performance, s.holdings, false) - 'size';
end $$;
revoke execute on function public.showcase_whole(public.profile_showcase), public.showcase_open(jsonb, public.profile_showcase) from public, anon, authenticated;

-- First of the triggers (they run in the order of their names): puts the two parts back together, so the ones after it see one update.
create or replace function public.profile_showcase_join()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- One audience for each part: what everyone sees isn't kept for followers as well.
  if new.show_performance then new.followers_perf := false; end if;
  if new.holdings <> 'none' then new.followers_holdings := 'none'; end if;
  if tg_op = 'INSERT' then new.followers := null; return new; end if;
  new.followers := old.followers;
  if old.followers is not null and new.snapshot is not distinct from old.snapshot then new.snapshot := public.showcase_whole(old); end if;
  return new;
end $$;
drop trigger if exists profile_showcase_aa_join on public.profile_showcase;
create trigger profile_showcase_aa_join before insert or update on public.profile_showcase
  for each row execute function public.profile_showcase_join();
-- Last of them: takes what is for followers only out of what everyone sees.
create or replace function public.profile_showcase_split()
returns trigger language plpgsql security definer set search_path = public as $$
declare open jsonb;
begin
  -- "Insert or update" on a row that's there already: the update comes next and does the work, once.
  if tg_op = 'INSERT' and exists (select 1 from public.profile_showcase where user_id = new.user_id) then return new; end if;
  if jsonb_typeof(new.snapshot) is distinct from 'object' then new.followers := null; return new; end if;
  open := public.showcase_open(new.snapshot, new);
  select jsonb_object_agg(k, v) into new.followers from jsonb_each(new.snapshot) e(k, v) where open -> k is distinct from v;
  new.snapshot := open;
  return new;
end $$;
drop trigger if exists profile_showcase_zz_split on public.profile_showcase;
create trigger profile_showcase_zz_split before insert or update on public.profile_showcase
  for each row execute function public.profile_showcase_split();
revoke execute on function public.profile_showcase_join(), public.profile_showcase_split() from public, anon, authenticated;

-- The same rules as before for what an update may hold and when it shows, now for what followers see as well: perf and hold are the most that
-- anyone besides the member sees.
create or replace function public.profile_showcase_trim()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  incoming jsonb := case when jsonb_typeof(new.snapshot) = 'object' then new.snapshot else '{}'::jsonb end;
  today date := public.ny_today();
  since_d date;
  about date;
  shown date;
  nb jsonb;
  perf boolean := new.show_performance or new.followers_perf;
  hold text := case when new.holdings = 'none' then new.followers_holdings else new.holdings end;
  before jsonb := '{}'::jsonb;   -- what showed until now
begin
  -- "Insert or update" on a row that's there already: the update comes next and does the work, once.
  if tg_op = 'INSERT' and exists (select 1 from public.profile_showcase where user_id = new.user_id) then return new; end if;
  if tg_op = 'UPDATE' then new.user_id := old.user_id; before := public.showcase_whole(old); end if;
  new.updated_at := now();
  incoming := public.showcase_trim(incoming, perf, hold, new.show_values);
  -- First time posting goes on, remember when: "since I started sharing" counts from that day.
  if new.post_activity and new.enabled and new.activity_started_at is null then new.activity_started_at := now(); end if;
  since_d := public.activity_since(new.activity_window, new.activity_started_at);
  incoming := public.showcase_trim_trades(incoming, new.post_activity and new.enabled, new.activity_detail, since_d);
  if pg_column_size(incoming) > 400000 then
    raise exception 'too_large' using errcode = 'P0001', hint = 'The showcase is too large to save.';
  end if;
  if not new.post_activity or not new.enabled then new.activity_base := null; end if;

  if coalesce(current_setting('folio.showcase_release', true), '') = 'on' then
    new.snapshot := incoming;
    if new.post_activity and new.enabled then
      nb := public.showcase_activity(new.user_id, new.activity_base, incoming, hold, perf, new.released_at, new.delay_days, new.trade_delay_days, since_d);
      if nb is not null then new.activity_base := nb; end if;
    end if;
    return new;
  end if;

  if not new.enabled then
    delete from public.profile_showcase_queue where user_id = new.user_id;
    new.snapshot := incoming;
    new.released_at := now();
    return new;
  end if;

  -- Quarterly: only a snapshot dated at or before the last reportable quarter end goes public, and at
  -- once (it is already old enough). Anything newer is ignored; a too-new snapshot left from another
  -- choice is taken down rather than shown.
  if new.delay_days = 90 then
    delete from public.profile_showcase_queue where user_id = new.user_id;
    if coalesce(incoming ->> 'asOf', '') ~ '^\d{4}-\d{2}-\d{2}$' and (incoming ->> 'asOf')::date <= public.showcase_report_date() then
      new.snapshot := incoming;
      new.released_at := now();
      if new.post_activity then
        nb := public.showcase_activity(new.user_id, new.activity_base, incoming, hold, perf, now(), new.delay_days, new.trade_delay_days, since_d);
        if nb is not null then new.activity_base := nb; end if;
      end if;
    else
      new.snapshot := case when coalesce(before ->> 'asOf', '') ~ '^\d{4}-\d{2}-\d{2}$'
                                 and (before ->> 'asOf')::date <= public.showcase_report_date()
                            then public.showcase_trim_trades(public.showcase_trim(before, perf, hold, new.show_values),
                                                             new.post_activity and new.enabled, new.activity_detail, since_d)
                            else '{}'::jsonb end;
      new.past := case when tg_op = 'UPDATE' then old.past end;
    end if;
    return new;
  end if;

  if new.delay_days = 0 then
    delete from public.profile_showcase_queue where user_id = new.user_id;
    new.snapshot := incoming;
    new.released_at := now();
    if new.post_activity then
      nb := public.showcase_activity(new.user_id, new.activity_base, incoming, hold, perf, now(), new.delay_days, new.trade_delay_days, since_d);
      if nb is not null then new.activity_base := nb; end if;
    end if;
    return new;
  end if;

  -- Delayed by days. A copy shows once its own date is that many days back: the portfolio as it was then.
  about := public.showcase_day(incoming);
  -- Another portfolio is shared from now on: waiting copies of the earlier one don't come back.
  if incoming ? 'pid' then delete from public.profile_showcase_queue where user_id = new.user_id and snapshot ->> 'pid' is distinct from incoming ->> 'pid'; end if;
  if incoming <> '{}'::jsonb and about + new.delay_days <= today then
    if before <> '{}'::jsonb then shown := public.showcase_day(before, old.released_at); end if;
    -- Never back to an earlier day, unless what shows now is too new for this wait.
    if shown is null or shown <= about or shown + new.delay_days > today then
      delete from public.profile_showcase_queue where user_id = new.user_id and day <= about;
      new.snapshot := incoming;
      new.released_at := least(now(), (about + time '12:00') at time zone 'America/New_York');
      if new.post_activity then
        nb := public.showcase_activity(new.user_id, new.activity_base, incoming, hold, perf, new.released_at, new.delay_days, new.trade_delay_days, since_d);
        if nb is not null then new.activity_base := nb; end if;
      end if;
      return new;
    end if;
  elsif incoming <> '{}'::jsonb then
    -- Too new to show: it waits. One for each day, so a later one from the same day takes its place.
    update public.profile_showcase_queue set snapshot = incoming, past = new.past, taken_at = now() where user_id = new.user_id and day = about;
    if not found then
      insert into public.profile_showcase_queue (user_id, snapshot, day, past) values (new.user_id, incoming, about, new.past);
    end if;
  end if;
  -- What shows stays as it was, trimmed to the current choices.
  new.snapshot := public.showcase_trim_trades(
    public.showcase_trim(before, perf, hold, new.show_values),
    new.post_activity, new.activity_detail, since_d);
  new.past := case when tg_op = 'UPDATE' then old.past end;
  if tg_op = 'INSERT' then new.released_at := null; end if;
  return new;
end $$;

create or replace function public.profile_showcase_checked()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  snap jsonb := new.snapshot;
  base jsonb;
begin
  -- The release step and the check itself write figures that are already settled. A check has just worked them out from the saved trades.
  if coalesce(current_setting('folio.showcase_release', true), '') = 'on' then
    if coalesce(current_setting('folio.showcase_check', true), '') = 'on' then new.past := showcase_past(new.user_id, snap ->> 'pid', showcase_day(snap)); end if;
    return new;
  end if;
  if jsonb_typeof(snap) <> 'object' or snap = '{}'::jsonb then return new; end if;
  snap := (snap - 'checked') || '{"unchecked": true}'::jsonb;
  new.past := showcase_past(new.user_id, snap ->> 'pid', showcase_day(snap));

  -- Figures already checked for the same day, from the same trades, stay until the next check.
  select c.snapshot into base
    from (select showcase_whole(s) as snapshot, s.past from profile_showcase s where s.user_id = new.user_id
          union all select q.snapshot, q.past from profile_showcase_queue q where q.user_id = new.user_id) c
   where jsonb_typeof(c.snapshot -> 'checked') = 'object' and c.snapshot ->> 'asOf' is not distinct from snap ->> 'asOf' and c.past = new.past
   limit 1;
  if base is not null
     and base ->> 'pid' is not distinct from snap ->> 'pid'
     and base ->> 'bench' is not distinct from snap ->> 'bench'
     and (base ? 'returns') = (snap ? 'returns')
     and (base ? 'value') = (snap ? 'value')
     and coalesce(jsonb_array_length(nullif(base -> 'holdings', 'null'::jsonb)), -1) = coalesce(jsonb_array_length(nullif(snap -> 'holdings', 'null'::jsonb)), -1)
     and (base -> 'checked' ->> 'at')::timestamptz > now() - interval '3 days' then
    snap := (snap - 'unchecked')
         || (select coalesce(jsonb_object_agg(k, base -> k), '{}'::jsonb)
             from unnest(array['checked', 'returns', 'series', 'total', 'positions', 'holdings', 'value', 'gain', 'size']) k where base ? k);
    if jsonb_typeof(base -> 'traits') = 'object' then
      snap := snap || jsonb_build_object(
        'traits', coalesce(snap -> 'traits', '{}'::jsonb) || (select coalesce(jsonb_object_agg(k, base -> 'traits' -> k), '{}'::jsonb) from unnest(array['ret', 'risk', 'def', 'con']) k where base -> 'traits' ? k),
        'radar', coalesce(snap -> 'radar', '{}'::jsonb) || (select coalesce(jsonb_object_agg(k, base -> 'radar' -> k), '{}'::jsonb) from unnest(array['ret', 'risk', 'def', 'con']) k where base -> 'radar' ? k));
    end if;
  end if;
  new.snapshot := snap;
  return new;
end $$;

-- Folio checks the followers' part like the rest.
create or replace function public.share_facts(p_user uuid, p_local text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  pf saved_portfolios%rowtype;
  me profiles%rowtype;
begin
  select * into me from profiles where id = p_user;
  if p_local is null then
    select sp.* into pf from saved_portfolios sp where sp.id = profile_portfolio(p_user);
  else
    select sp.* into pf from saved_portfolios sp where sp.user_id = p_user and sp.local_id = p_local;
  end if;
  if pf.id is null then return null; end if;
  return jsonb_build_object(
    'local_id', pf.local_id, 'name', pf.name, 'saved_at', pf.updated_at,
    'transactions', case jsonb_typeof(pf.data -> 'transactions') when 'array' then pf.data -> 'transactions' else '[]'::jsonb end,
    'username', me.username, 'display_name', me.display_name,
    'broker', coalesce((verify_portfolio(p_user, pf.id) ->> 'verified')::boolean, false),
    'edits_90', (select coalesce(sum(h.edited + h.backdated + h.removed), 0) from history_edits h where h.portfolio_id = pf.id and h.day >= badge_today() - 90),
    'hidden', (select coalesce(jsonb_agg(h.ticker), '[]'::jsonb) from holding_hidden h where h.user_id = p_user),
    'log', (select coalesce(jsonb_agg(jsonb_build_array(l.day, l.shares) order by l.day), '[]'::jsonb) from holdings_log l where l.portfolio_id = pf.id),
    -- Updates to check: the live profile and any still waiting out their delay.
    'updates', coalesce((select jsonb_agg(u) from (
        select null::bigint as id, s.updated_at as seen, showcase_whole(s) as snapshot from profile_showcase s
         where s.user_id = p_user and s.enabled and s.snapshot ->> 'pid' = pf.local_id and showcase_settled(s)
        union all
        select q.id, q.taken_at, q.snapshot from profile_showcase_queue q
         where q.user_id = p_user and q.snapshot ->> 'pid' = pf.local_id and (q.snapshot ? 'unchecked' or not q.snapshot ? 'checked'
               or q.taken_at = (select max(taken_at) from profile_showcase_queue where user_id = p_user))
      ) u), '[]'::jsonb));
end $$;

-- Older reports of the holdings can hold dollar amounts. They follow the same rule: with something kept for followers, no amounts for everyone.
create or replace function public.visible_holdings(p_user uuid, snap jsonb, s public.profile_showcase)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when jsonb_typeof(t -> 'holdings') = 'array' then jsonb_set(t, '{holdings}',
           coalesce((select jsonb_agg(h order by n) from jsonb_array_elements(t -> 'holdings') with ordinality q(h, n)
                     where not exists (select 1 from holding_hidden hh where hh.user_id = p_user and hh.ticker = upper(h ->> 't'))), '[]'::jsonb))
         else t end
  from (select case when s.show_size and not k.kept then x else x - 'size' end as t
        from (select s.followers_perf or s.followers_holdings <> 'none' as kept) k
        cross join lateral (select public.showcase_trim(snap, s.show_performance, s.holdings, s.show_values and not k.kept) as x) y) z;
$$;

-- ---- What a visitor gets ----
-- One shared portfolio for a follower (or the member) or for anyone else, and who can see each part, so the page can say so.
create or replace function public.showcase_view(p_user uuid, s public.profile_showcase, p_inside boolean)
returns jsonb language sql stable security definer set search_path = public as $$
  select (x.snap - 'trades' - 'holdings') || jsonb_build_object(
           'show', jsonb_build_object('performance', s.show_performance or (p_inside and s.followers_perf),
                                      'holdings', case when s.holdings = 'none' and p_inside then s.followers_holdings else s.holdings end,
                                      'values', s.show_values and (p_inside or not x.kept)),
           'seen_by', jsonb_build_object(
             'performance', case when s.show_performance then 'everyone' when s.followers_perf then 'followers' else 'nobody' end,
             'holdings', case when s.holdings <> 'none' then 'everyone' when s.followers_holdings <> 'none' then 'followers' else 'nobody' end,
             'amounts', case when not (s.show_values or s.show_size) then 'nobody' when x.kept then 'followers' else 'everyone' end,
             'trades', case when s.post_activity then coalesce((select c.trades_for from comment_settings c where c.user_id = p_user), 'everyone') else 'nobody' end),
           'updated_at', coalesce(s.released_at, s.updated_at),
           'delay_days', s.delay_days)
         || case when jsonb_typeof(x.snap -> 'holdings') = 'array' then jsonb_build_object('holdings',
              coalesce((select jsonb_agg(h order by n) from jsonb_array_elements(x.snap -> 'holdings') with ordinality q(h, n)
                        where not exists (select 1 from holding_hidden hh where hh.user_id = p_user and hh.ticker = upper(h ->> 't'))), '[]'::jsonb))
            else '{}'::jsonb end
  from (select case when p_inside then showcase_whole(s) else s.snapshot end as snap, s.followers_perf or s.followers_holdings <> 'none' as kept) x;
$$;
revoke execute on function public.showcase_view(uuid, public.profile_showcase, boolean) from public, anon, authenticated;
create or replace function public.public_showcase(name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select showcase_view(p.id, s, follows_member(p.id))
         -- The member can look at their own page the way everyone else gets it.
         || case when p.id = auth.uid() and (s.followers_perf or s.followers_holdings <> 'none') then jsonb_build_object('visitor', showcase_view(p.id, s, false)) else '{}'::jsonb end
  from public.profiles p
  join public.profile_showcase s on s.user_id = p.id
  where p.username = lower(btrim(coalesce(name, '')))
    and (p.is_public or p.id = auth.uid())
    and s.enabled
    and s.snapshot <> '{}'::jsonb;
$$;
-- "Compare with mine": the holdings the person asking can see on that page, and no others.
create or replace function public.compare_with(p_names text[])
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(x.username, jsonb_build_object('top', x.scope <> 'all', 'as_of', x.as_of, 'list', x.list)) filter (where x.list is not null), '{}'::jsonb) from (
    select p.username, v.snap -> 'show' ->> 'holdings' as scope, coalesce(s.snapshot ->> 'asOf', s.updated_at::text) as as_of,
           (select jsonb_agg(jsonb_build_object('t', upper(h ->> 't'), 'w', h -> 'w') order by n)
            from jsonb_array_elements(case when jsonb_typeof(v.snap -> 'holdings') = 'array' then v.snap -> 'holdings' else '[]'::jsonb end) with ordinality q(h, n) where n <= 200) as list
    from profiles p join profile_showcase s on s.user_id = p.id cross join lateral (select showcase_view(p.id, s, follows_member(p.id)) as snap) v
    where auth.uid() is not null and p.username = any (p_names[1:40]) and (p.is_public or p.id = auth.uid()) and s.enabled
      and v.snap -> 'show' ->> 'holdings' <> 'none' and not is_blocked(p.id, auth.uid())) x;
$$;

-- ---- Trades ----
create or replace function public.can_see_trades(p_owner uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case coalesce((select trades_for from public.comment_settings where user_id = p_owner), 'everyone')
    when 'everyone' then true
    when 'followers' then public.follows_member(p_owner)
    else p_owner is not distinct from auth.uid() or public.ci_is_pro(auth.uid()) end;
$$;

create or replace function public.set_trade_audience(p_who text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in first.'; end if;
  if coalesce(p_who, '') not in ('everyone', 'followers', 'pro') then raise exception 'bad' using errcode = 'P0001', hint = 'Pick who can see your trades.'; end if;
  if p_who = 'pro' and not public.ci_is_pro(auth.uid()) then raise exception 'pro' using errcode = 'P0001', hint = 'Sharing with Pro members only is part of Pro.'; end if;
  insert into public.comment_settings (user_id, trades_for) values (auth.uid(), p_who)
  on conflict (user_id) do update set trades_for = excluded.trades_for, updated_at = now();
  return public.my_comment_settings();
end $$;

-- A stock's page listed its members' latest trades without asking who may see them.
create or replace function public.stock_members(p_ticker text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  tk text := upper(left(btrim(coalesce(p_ticker, '')), 12));
  pro boolean := coalesce(ci_is_pro(auth.uid()), false);
  owners jsonb;
  moves jsonb;
begin
  if tk = '' then return null; end if;
  with own as (
    select p.id, p.username, p.display_name, s.delay_days, s.snapshot ->> 'asOf' as as_of, h.x as pos, coalesce(b.tier, '') as tier,
           exists (select 1 from profile_follows f where f.follower = me and f.followee = p.id) as followed
    from profile_showcase s
    join profiles p on p.id = s.user_id
    cross join lateral (select x from jsonb_array_elements(visible_holdings(p.id, s.snapshot, s) -> 'holdings') x where upper(x ->> 't') = tk limit 1) h
    left join cred_board() b on b.user_id = p.id
    where s.enabled and s.holdings <> 'none' and p.is_public and p.username is not null and p.id is distinct from me
      and (s.snapshot -> 'holdings') @> jsonb_build_array(jsonb_build_object('t', tk))
  ), ranked as (
    select o.*, row_number() over (order by followed desc, case tier when 'top_voice' then 0 when 'trusted' then 1 else 2 end,
                                   case when jsonb_typeof(pos -> 'w') = 'number' then (pos ->> 'w')::numeric end desc nulls last, username) as n
    from own o
  )
  select jsonb_build_object('total', (select count(*) from ranked), 'members', coalesce(jsonb_agg(jsonb_build_object(
           'username', username, 'display_name', display_name, 'w', pos -> 'w', 'delay_days', delay_days, 'as_of', as_of,
           'tier', nullif(tier, ''), 'followed', followed) order by n), '[]'::jsonb))
    into owners from ranked where n <= case when pro then 50 else 3 end;

  with t as (
    select p.username, p.display_name, x ->> 's' as side, (x ->> 'd')::date as d,
           coalesce((x ->> 'new')::boolean, false) as is_new, coalesce((x ->> 'all')::boolean, false) as is_all
    from profile_showcase s
    join profiles p on p.id = s.user_id
    cross join lateral jsonb_array_elements(public.shown_trades(p.id, s.snapshot, s.trade_delay_days)) x
    where s.enabled and s.post_activity and p.is_public and p.username is not null and p.id is distinct from me and public.can_see_trades(p.id)
      and upper(x ->> 't') = tk and coalesce(x ->> 'd', '') ~ '^\d{4}-\d{2}-\d{2}$' and (x ->> 'd')::date >= current_date - 90
      and not exists (select 1 from holding_hidden hh where hh.user_id = p.id and hh.ticker = tk)
  )
  select jsonb_build_object('members', (select count(distinct username) from t), 'list', case when pro then coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             'username', username, 'display_name', display_name, 'side', side, 'd', d, 'new', nullif(is_new, false), 'all', nullif(is_all, false))) order by d desc, username)
           from (select * from t order by d desc, username limit 12) y), '[]'::jsonb) end)
    into moves;
  return owners || jsonb_build_object('moves', moves, 'pro', pro);
end $$;

-- The first page shows trades everyone can see, and counts the ones for Pro members. Followers' trades are in neither.
create or replace function public.first_page_make()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  since timestamptz := now() - interval '14 days';
  v_year jsonb;
  v_lately jsonb;
  v_joined int;
begin
  with top as materialized (
    -- Where each index stood a year before its last day follows from the return itself, so the line ends exactly on it.
    select t.user_id, z.day as as_of, z.day - (extract(isodow from z.day)::int + 2) % 7 as friday, s.snapshot -> 'series' as pts,
           (s.snapshot -> 'series' -> -1 ->> 1)::numeric / nullif(1 + t.ret / 100, 0) as p0,
           case when s.snapshot ->> 'bench' like 'S&P 500%' then (s.snapshot -> 'series' -> -1 ->> 2)::numeric / nullif(1 + (s.snapshot -> 'returns' -> '1Y' ->> 'b')::numeric / 100, 0) end as b0,
           (s.snapshot -> 'returns' -> '1Y' ->> 'b')::numeric as b
    from group_top_members('1Y', false) t join profile_showcase s on s.user_id = t.user_id
    cross join lateral (select (s.snapshot -> 'series' -> -1 ->> 0)::date as day) z
    where t.kind = 'pro'
  ),
  day as (
    select t.user_id, (x ->> 0)::date as d, lead((x ->> 0)::date) over (partition by t.user_id order by x ->> 0) as next,
           ((x ->> 1)::numeric / t.p0 - 1) * 100 as p, ((x ->> 2)::numeric / t.b0 - 1) * 100 as b
    from top t cross join lateral jsonb_array_elements(t.pts) x
  ),
  step as (   -- every Friday of the year, then the last day
    select t.user_id, w.n, t.as_of, case when w.n < 0 then t.as_of else t.friday - 7 * w.n end as d from top t cross join generate_series(-1, 51) w(n)
  ),
  line as (
    select s.n, round(avg(s.as_of - s.d))::int as before, round(avg(x.p), 1) as p, case when count(x.b) = count(*) then round(avg(x.b), 1) end as b
    from step s join day x on x.user_id = s.user_id and x.d <= s.d and (x.next > s.d or x.next is null)
    group by s.n
  )
  select jsonb_build_object('line', jsonb_build_array(jsonb_build_array(365, 0, case when (select bool_and(b0 is not null) from top) then 0 end))
             || (select jsonb_agg(jsonb_build_array(l.before, l.p, l.b) order by l.n desc) from line l where l.n < 0 or l.before > 0),
           'sp', case when bool_and(b0 is not null) then round(avg(b), 2) end, 'from', min(as_of), 'to', max(as_of))
    into v_year from top having count(*) > 0;

  with things as (
    -- Trades everyone can see on the profile.
    select a.user_id as uid, a.created_at as at, 'trade' as kind, jsonb_build_object('s', i ->> 'k', 't', upper(i ->> 't')) as what,
           coalesce((select c.trades_for from comment_settings c where c.user_id = a.user_id), 'everyone') <> 'everyone' as pro_only
      from profile_activity a join profile_showcase s on s.user_id = a.user_id
      cross join lateral jsonb_array_elements(case when jsonb_typeof(a.items) = 'array' then a.items else '[]'::jsonb end) i
     where a.kind = 'trades' and a.created_at > since and not a.quiet and a.hidden_at is null and s.enabled and s.post_activity
       and i ->> 'k' in ('buy', 'sell') and i ->> 't' <> ''
       and not exists (select 1 from comment_settings c where c.user_id = a.user_id and c.trades_for = 'followers')
       and not exists (select 1 from holding_hidden h where h.user_id = a.user_id and h.ticker = upper(i ->> 't'))
    union all
    -- Reports of holdings that are out.
    select a.user_id, a.created_at, 'report', jsonb_build_object('p', m.period, 'q', m.pace = 'quarter'), false
      from profile_activity a join member_reports m on m.user_id = a.user_id and m.period = a.period join profile_showcase s on s.user_id = a.user_id
     where a.kind = 'report' and a.created_at > since and a.hidden_at is null and m.public_on <= ny_today()
       and jsonb_array_length(coalesce(nullif(visible_holdings(a.user_id, m.snapshot, s) -> 'holdings', 'null'), '[]')) > 0
    union all
    select b.user_id, b.earned_at, 'badge', jsonb_build_object('id', b.badge), false from profile_badges b where b.earned_at > since and b.badge <> 'founding'   -- comes with Founding 2026
    union all
    -- Things for Foo that took something to get, on the ones that wear them.
    select o.user_id, o.at, 'item', jsonb_build_object('slot', o.slot, 'id', o.item, 'name', i.name), false
      from avatar_owned o join avatar_items i on i.slot = o.slot and i.id = o.item join member_avatars m on m.user_id = o.user_id
     where o.at > since and i.unlock <> 'free' and (m.look ->> o.slot = o.item or (o.slot = 'hand' and m.look ->> 'hand2' = o.item))
  ),
  shown as (   -- two each at most, so one busy member doesn't fill the list
    select t.*, has_pro(p) as pro, row_number() over (partition by t.uid, t.pro_only order by t.at desc, t.kind) as nth
    from things t join profiles p on p.id = t.uid where p.is_public and p.username is not null
  ),
  same as (
    select s.kind, s.what, count(distinct s.uid) as n, bool_and(s.pro) as pro, max(s.at) as at, row_number() over (partition by s.kind order by max(s.at) desc) as of_kind
    from shown s where not s.pro_only and s.nth <= 2 group by s.kind, s.what
  )
  select jsonb_build_object(
      'lately', coalesce((select jsonb_agg(jsonb_build_object('kind', z.kind, 'what', z.what, 'n', z.n, 'pro', z.pro, 'at', z.at) order by z.at desc)
                          from (select * from same where of_kind <= 3 order by at desc limit 6) z), '[]'::jsonb),
      'pro_only', (select count(*) from shown where pro_only))
    into v_lately;

  select count(*) into v_joined from profiles p join auth.users u on u.id = p.id where u.email_confirmed_at is not null and p.created_at > now() - interval '30 days';
  return v_lately || jsonb_build_object(
    'tops', coalesce((select jsonb_agg(to_jsonb(g)) from group_tops('1Y', false) g), '[]'::jsonb),
    'year', v_year,
    'coins', (select jsonb_build_object('month', b.month, 'winners', b.winners, 'coins', b.coins) from board_months b
               where b.closed_at > since and b.winners > 0 and b.coins > 0 order by b.month desc limit 1),
    'joined', case when v_joined >= 25 then v_joined end);
end $$;

notify pgrst, 'reload schema';
