-- Hair bows and the big cheese: six new things for Foo to wear. The rows are the same as in the avatars migration,
-- which writes them from avatar/src/catalog.js, so running both changes nothing.
insert into public.avatar_items (slot, id, name, unlock, need, badge, season) values
  ('hat', 'bow_red', 'Red hair bow', 'free', 0, null, null),
  ('hat', 'bow_pink', 'Pink hair bow', 'free', 0, null, null),
  ('hat', 'bow_ink', 'Ink hair bow', 'free', 0, null, null),
  ('hat', 'bow_gingham', 'Gingham bow', 'cred', 25, null, null),
  ('hat', 'bow_dots', 'Polka dot bow', 'coins', 150, null, null),
  ('hat', 'big_cheese', 'Big cheese', 'coins', 150, null, null)
on conflict (slot, id) do update set name = excluded.name, unlock = excluded.unlock, need = excluded.need, badge = excluded.badge, season = excluded.season;
