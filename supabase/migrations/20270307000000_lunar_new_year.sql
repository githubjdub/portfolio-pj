-- Lunar New Year opens on January 10 instead of January 21, and still ends on February 20 (New York time). During that time
-- everyone who logs in finds the season's gift: a scene, a pet, something to hold and Coins. Unclaimed gifts end with it.
-- The avatars migration has the same dates, so running both changes nothing.
update public.avatar_seasons set starts = 110, ends = 220 where id = 'lunar';
