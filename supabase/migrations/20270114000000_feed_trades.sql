-- Feed posts are about trades only, not price moves.
--
-- The page now adds the member's recent trades (last 60 days) to the snapshot it publishes: ticker, buy or
-- sell, the change in the position (+25%, a new position, sold all) and, if the member chooses, a dollar
-- range like the ones members of Congress report ($1,001 - $15,000, ...). Never exact amounts.
-- A post lists the trades that weren't in the member's last post. Weights drifting with prices, return
-- milestones and Arena ranks no longer make posts.
-- activity_detail: 'percent' (default) shows the change in position; 'range' shows the dollar range instead.
-- Trades are only kept in the snapshot while posting is on, and ranges only when the member picked them.

alter table public.profile_showcase add column if not exists activity_detail text not null default 'percent';
do $$ begin
  alter table public.profile_showcase add constraint profile_showcase_activity_detail check (activity_detail in ('percent', 'range'));
exception when duplicate_object then null; end $$;
grant insert (activity_detail) on public.profile_showcase to authenticated;
grant update (activity_detail) on public.profile_showcase to authenticated;

-- Trades kept in a snapshot: only while posting is on, only the fields the member chose, at most 30.
create or replace function public.showcase_trim_trades(snap jsonb, posting boolean, detail text)
returns jsonb language sql immutable set search_path = public as $$
  select case
    when jsonb_typeof(snap -> 'trades') <> 'array' then snap
    when not posting then snap - 'trades'
    else jsonb_set(snap, '{trades}', coalesce((
      select jsonb_agg(
               jsonb_strip_nulls(jsonb_build_object(
                 'k', left(x ->> 'k', 40), 't', upper(left(x ->> 't', 12)),
                 's', case when x ->> 's' = 'sell' then 'sell' else 'buy' end,
                 'd', left(x ->> 'd', 10),
                 'new', case when (x ->> 'new')::boolean then true end,
                 'all', case when (x ->> 'all')::boolean then true end,
                 'chg', case when detail = 'percent' and jsonb_typeof(x -> 'chg') = 'number' then round((x ->> 'chg')::numeric) end,
                 'rng', case when detail = 'range' then left(x ->> 'rng', 40) end))
               order by n)
      from jsonb_array_elements(snap -> 'trades') with ordinality y(x, n)
      where n <= 30 and coalesce(x ->> 'k', '') <> '' and coalesce(x ->> 't', '') <> ''), '[]'::jsonb))
  end;
$$;

-- One sentence for an alert, from a post's items (old posts' items still read sensibly).
create or replace function public.activity_text(items jsonb)
returns text language sql immutable set search_path = public as $$
  select string_agg(
    case i ->> 'k'
      when 'started' then 'started sharing their trades'
      when 'buy' then case when (i ->> 'new')::boolean then format('opened a position in %s', i ->> 't')
                           else format('bought more %s', i ->> 't') end
                      || case when i ? 'rng' then format(' (%s)', i ->> 'rng') when i ? 'chg' and not coalesce((i ->> 'new')::boolean, false) then format(' (+%s%%)', i ->> 'chg') else '' end
      when 'sell' then case when (i ->> 'all')::boolean then format('sold all of %s', i ->> 't') else format('sold some %s', i ->> 't') end
                      || case when i ? 'rng' then format(' (%s)', i ->> 'rng') when i ? 'chg' and not coalesce((i ->> 'all')::boolean, false) then format(' (%s%%)', i ->> 'chg') else '' end
      when 'new'     then format('added %s', i ->> 't')
      when 'sold'    then format('sold all of %s', i ->> 't')
      else null
    end, '; ' order by n)
  from jsonb_array_elements(items) with ordinality x(i, n)
  where n <= 4;
$$;

-- Makes a post from trades that weren't in the last post. Returns the new baseline, or null when there's
-- nothing new (the baseline then stays, so trades held back by the daily limit go in the next post).
create or replace function public.showcase_activity(uid uuid, base jsonb, snap jsonb, mode text, perf boolean, as_of timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  trades jsonb := case when jsonb_typeof(snap -> 'trades') = 'array' then snap -> 'trades' else '[]'::jsonb end;
  keys jsonb;
  items jsonb := '[]'::jsonb;
  nb jsonb;
  post_id bigint;
begin
  if snap is null or snap = '{}'::jsonb then return null; end if;
  select coalesce(jsonb_agg(x ->> 'k'), '[]'::jsonb) into keys from jsonb_array_elements(trades) x;
  -- Remember recent keys (and the ones from the last baseline still in the window) so a trade posts once.
  nb := jsonb_build_object('pid', snap ->> 'pid', 'seen', keys);

  if base is null then
    items := jsonb_build_array(jsonb_build_object('k', 'started'));
  elsif not base ? 'seen' or (base ->> 'pid') is distinct from (snap ->> 'pid') then
    return nb; -- an older kind of baseline, or another portfolio: start over without a post
  else
    select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             'k', x ->> 's', 't', x ->> 't', 'd', x ->> 'd', 'new', x -> 'new', 'all', x -> 'all', 'chg', x -> 'chg', 'rng', x -> 'rng'))
             order by x ->> 'd', n), '[]'::jsonb)
      into items
    from jsonb_array_elements(trades) with ordinality y(x, n)
    where not (base -> 'seen') ? (x ->> 'k');
  end if;

  if jsonb_array_length(items) = 0 then return nb; end if;
  if (select count(*) from public.profile_activity where user_id = uid and created_at > now() - interval '1 day') >= 5 then
    return null;
  end if;
  insert into public.profile_activity (user_id, items, as_of) values (uid, items, coalesce(as_of, now())) returning id into post_id;

  insert into public.ci_alerts (user_id, source, trade_id, ticker, title, body)
  select f.follower, 'member', 'act-' || post_id,
         (select i ->> 't' from jsonb_array_elements(items) i where i ? 't' limit 1),
         case when jsonb_array_length(items) = 1
              then format('%s %s', coalesce(nullif(p.display_name, ''), '@' || p.username), public.activity_text(items))
              else format('%s made %s trades', coalesce(nullif(p.display_name, ''), '@' || p.username), jsonb_array_length(items)) end,
         format('@%s: %s.', p.username, public.activity_text(items))
  from public.profile_follows f
  join public.profiles p on p.id = uid
  where f.followee = uid and f.notify and p.is_public and p.username is not null and public.ci_is_pro(f.follower)
  on conflict do nothing;
  return nb;
end $$;
revoke execute on function public.showcase_activity(uuid, jsonb, jsonb, text, boolean, timestamptz) from public, anon, authenticated;

-- The publish trigger: as before, plus trimming trades to the member's posting choices.
create or replace function public.profile_showcase_trim()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  incoming jsonb := case when jsonb_typeof(new.snapshot) = 'object' then new.snapshot else '{}'::jsonb end;
  bucket interval;
  q record;
  nb jsonb;
begin
  if tg_op = 'UPDATE' then new.user_id := old.user_id; end if;
  new.updated_at := now();
  incoming := public.showcase_trim(incoming, new.show_performance, new.holdings, new.show_values);
  incoming := public.showcase_trim_trades(incoming, new.post_activity and new.enabled, new.activity_detail);
  if pg_column_size(incoming) > 200000 then
    raise exception 'too_large' using errcode = 'P0001', hint = 'The showcase is too large to save.';
  end if;
  if not new.post_activity or not new.enabled then new.activity_base := null; end if;

  if coalesce(current_setting('folio.showcase_release', true), '') = 'on' then
    new.snapshot := incoming;
    if new.post_activity and new.enabled then
      nb := public.showcase_activity(new.user_id, new.activity_base, incoming, new.holdings, new.show_performance, new.released_at);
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

  if new.delay_days = 0 then
    delete from public.profile_showcase_queue where user_id = new.user_id;
    new.snapshot := incoming;
    new.released_at := now();
    if new.post_activity then
      nb := public.showcase_activity(new.user_id, new.activity_base, incoming, new.holdings, new.show_performance, now());
      if nb is not null then new.activity_base := nb; end if;
    end if;
    return new;
  end if;

  -- Delayed: the public snapshot stays as it was (trimmed to the current choices); the new one waits.
  new.snapshot := public.showcase_trim_trades(
    public.showcase_trim(case when tg_op = 'UPDATE' then old.snapshot else '{}'::jsonb end, new.show_performance, new.holdings, new.show_values),
    new.post_activity and new.enabled, new.activity_detail);
  if tg_op = 'INSERT' then new.released_at := null; end if;
  if incoming = '{}'::jsonb then return new; end if;

  select id, snapshot, started_at into q from public.profile_showcase_queue
   where user_id = new.user_id order by taken_at desc limit 1;
  if found and q.snapshot = incoming then return new; end if;
  if tg_op = 'UPDATE' and old.snapshot = incoming and not found then return new; end if;
  bucket := greatest(interval '1 hour', make_interval(days => new.delay_days) / 30);
  if found and q.started_at > now() - bucket then
    update public.profile_showcase_queue set snapshot = incoming, taken_at = now() where id = q.id;
  else
    insert into public.profile_showcase_queue (user_id, snapshot) values (new.user_id, incoming);
  end if;
  return new;
end $$;

-- The public snapshot never lists trades (they only appear as posts), and queued ones are trimmed on release.
create or replace function public.public_showcase(name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select (s.snapshot - 'trades') || jsonb_build_object(
           'show', jsonb_build_object('performance', s.show_performance, 'holdings', s.holdings, 'values', s.show_values),
           'updated_at', coalesce(s.released_at, s.updated_at),
           'delay_days', s.delay_days)
  from public.profiles p
  join public.profile_showcase s on s.user_id = p.id
  where p.username = lower(btrim(coalesce(name, '')))
    and (p.is_public or p.id = auth.uid())
    and s.enabled
    and s.snapshot <> '{}'::jsonb;
$$;
revoke execute on function public.public_showcase(text) from public;
grant execute on function public.public_showcase(text) to anon, authenticated, service_role;
