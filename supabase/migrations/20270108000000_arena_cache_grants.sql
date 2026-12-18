-- The daily Arena job reads and writes its fund caches with the service role. Without these grants it gets
-- "permission denied" (42501), skips fund sizes and re-downloads every 13F filing on each run.
grant select, insert, update, delete on public.arena_adv, public.arena_13f to service_role;
