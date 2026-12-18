-- Server-side access for Folio's edge functions (admin, billing, newsletter, parse-holdings).
-- Projects that don't expose new tables to the API automatically give the service role no access
-- to these tables, and the admin tools then fail with "permission denied" (HTTP 403).
-- Members' own access is unchanged: it stays limited by the grants and row-level security above.
grant usage on schema public to service_role;
grant all on public.profiles, public.screenshot_imports, public.page_views, public.admin_actions,
  public.username_purchases, public.blocked_terms, public.email_campaigns, public.email_deliveries,
  public.saved_portfolios to service_role;
grant usage, select on all sequences in schema public to service_role;
do $$ begin
  -- The older one-per-account table, still read as a fallback, if this project has it.
  if to_regclass('public.portfolios') is not null then
    execute 'grant all on public.portfolios to service_role';
  end if;
end $$;
