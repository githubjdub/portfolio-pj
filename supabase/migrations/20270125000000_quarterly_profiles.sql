-- Quarterly reporting for profiles, like a hedge fund's 13F.
--
-- A new delay choice, 90 = "Quarterly": visitors see the portfolio as it was at the end of the last
-- quarter, once 45 days have passed since that quarter ended (the deadline funds have for a 13F).
-- On Dec 21 that's the Sep 30 portfolio; the Dec 31 one can go public from Feb 14.
-- The owner's page builds the snapshot as of that quarter end (snapshot.asOf); the database only
-- accepts it if asOf really is that old. Quarters are calendar quarters, dates in UTC.

alter table public.profile_showcase drop constraint if exists profile_showcase_delay_days;
alter table public.profile_showcase add constraint profile_showcase_delay_days check (delay_days in (0, 1, 7, 30, 45, 90));

-- The newest quarter end that is at least 45 days old.
create or replace function public.showcase_report_date(p_today date default (now() at time zone 'UTC')::date)
returns date language sql immutable set search_path = public as $$
  select (date_trunc('quarter', p_today - 44) - interval '1 day')::date;
$$;
grant execute on function public.showcase_report_date(date) to anon, authenticated, service_role;

-- The publish trigger: as before, plus the quarterly choice.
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

  -- Quarterly: only a snapshot dated at or before the last reportable quarter end goes public, and at
  -- once (it is already old enough). Anything newer is ignored; a too-new snapshot left from another
  -- choice is taken down rather than shown.
  if new.delay_days = 90 then
    delete from public.profile_showcase_queue where user_id = new.user_id;
    if coalesce(incoming ->> 'asOf', '') ~ '^\d{4}-\d{2}-\d{2}$' and (incoming ->> 'asOf')::date <= public.showcase_report_date() then
      new.snapshot := incoming;
      new.released_at := now();
      if new.post_activity then
        nb := public.showcase_activity(new.user_id, new.activity_base, incoming, new.holdings, new.show_performance, now());
        if nb is not null then new.activity_base := nb; end if;
      end if;
    else
      new.snapshot := case when tg_op = 'UPDATE' and coalesce(old.snapshot ->> 'asOf', '') ~ '^\d{4}-\d{2}-\d{2}$'
                                 and (old.snapshot ->> 'asOf')::date <= public.showcase_report_date()
                            then public.showcase_trim_trades(public.showcase_trim(old.snapshot, new.show_performance, new.holdings, new.show_values),
                                                             new.post_activity and new.enabled, new.activity_detail)
                            else '{}'::jsonb end;
    end if;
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
