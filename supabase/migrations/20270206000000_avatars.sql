-- Foo avatars. A member's look is a small JSON object: face choices (always free) plus one catalogue item per slot.
-- The site draws it in 3D; the database only decides what each member may wear. Unlock types:
--   free · season (free to get while that season runs, then kept) · cred (lifetime Cred of at least `need`) · badge (that badge at level `need` or higher) · pro (Pro plan) · coins (bought once, kept for good)
-- Pro items disappear from a member's look while they aren't on Pro and return when they are.
-- The item rows below are GENERATED from avatar/src/catalog.js: run `npm run build:avatars` after changing the catalogue.

create table if not exists public.avatar_items (
  slot   text not null check (slot in ('hat', 'eyewear', 'neck', 'top', 'bottom', 'shoes', 'hand', 'back', 'pet', 'scene')),
  id     text not null check (id ~ '^[a-z0-9_]{2,32}$'),
  name   text not null,
  unlock text not null check (unlock in ('free', 'cred', 'badge', 'pro', 'coins')),
  need   int not null default 0 check (need >= 0),
  badge  text,
  primary key (slot, id),
  check (unlock <> 'coins' or need > 0),
  check ((unlock = 'badge') = (badge is not null))
);
create table if not exists public.avatar_owned (
  user_id uuid not null references auth.users (id) on delete cascade,
  slot    text not null,
  item    text not null,
  price   int not null,
  at      timestamptz not null default now(),
  primary key (user_id, slot, item),
  foreign key (slot, item) references public.avatar_items (slot, id)
);
create table if not exists public.member_avatars (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  look       jsonb not null,
  updated_at timestamptz not null default now()
);
-- Seasons repeat every year. Dates are month × 100 + day in New York time, both included; a season may run past New Year.
create table if not exists public.avatar_seasons (
  id     text primary key check (id ~ '^[a-z]{2,16}$'),
  name   text not null,
  starts int not null check (starts between 101 and 1231),
  ends   int not null check (ends between 101 and 1231)
);
alter table public.avatar_items add column if not exists season text references public.avatar_seasons (id);
alter table public.avatar_items drop constraint if exists avatar_items_unlock_check;
alter table public.avatar_items add constraint avatar_items_unlock_check check (unlock in ('free', 'season', 'cred', 'badge', 'pro', 'coins'));
alter table public.avatar_items drop constraint if exists avatar_items_season_check;
alter table public.avatar_items add constraint avatar_items_season_check check ((unlock = 'season') = (season is not null));
alter table public.avatar_seasons enable row level security;
alter table public.avatar_items enable row level security;
alter table public.avatar_owned enable row level security;
alter table public.member_avatars enable row level security;
revoke all on public.avatar_items, public.avatar_seasons, public.avatar_owned, public.member_avatars from anon, authenticated;
grant all on public.avatar_items, public.avatar_seasons, public.avatar_owned, public.member_avatars to service_role;

-- Buying an item is a new kind of line in the Coins ledger.
alter table public.coin_ledger drop constraint if exists coin_ledger_kind_check;
alter table public.coin_ledger add constraint coin_ledger_kind_check
  check (kind in ('stipend', 'promo', 'award_sent', 'award_received', 'cashout', 'refund', 'expire', 'adjust', 'item'));

-- BEGIN GENERATED ITEMS
insert into public.avatar_seasons (id, name, starts, ends) values
  ('newyear', 'New Year', 1228, 105),
  ('winter', 'Winter', 1201, 228),
  ('lunar', 'Lunar New Year', 110, 220),
  ('valentine', 'Valentine''s Day', 207, 216),
  ('spring', 'Spring', 301, 531),
  ('patrick', 'St. Patrick''s Day', 310, 320),
  ('earth', 'Earth Day', 416, 425),
  ('market', 'Wall Street''s birthday', 510, 520),
  ('summer', 'Summer', 601, 831),
  ('july', 'Independence Day', 628, 706),
  ('fall', 'Fall', 901, 1130),
  ('moon', 'Moon Festival', 905, 1008),
  ('halloween', 'Halloween', 1015, 1102),
  ('diwali', 'Diwali', 1014, 1116),
  ('thanks', 'Thanksgiving', 1115, 1128)
on conflict (id) do update set name = excluded.name, starts = excluded.starts, ends = excluded.ends;
insert into public.avatar_items (slot, id, name, unlock, need, badge, season) values
  ('hat', 'beanie_ink', 'Ink beanie', 'free', 0, null, null),
  ('hat', 'beanie_snow', 'Snow beanie', 'free', 0, null, null),
  ('hat', 'beanie_emerald', 'Emerald beanie', 'free', 0, null, null),
  ('hat', 'pom_navy', 'Navy pom-pom beanie', 'free', 0, null, null),
  ('hat', 'pom_rose', 'Rose pom-pom beanie', 'cred', 10, null, null),
  ('hat', 'cap_ink', 'Ink cap', 'free', 0, null, null),
  ('hat', 'cap_snow', 'Snow cap', 'free', 0, null, null),
  ('hat', 'cap_dca', 'DCA cap', 'free', 0, null, null),
  ('hat', 'cap_long', 'LONG cap', 'cred', 25, null, null),
  ('hat', 'cap_10k', '10-K cap', 'badge', 1, 'filing_nerd', null),
  ('hat', 'cap_foo', 'FOO cap', 'free', 0, null, null),
  ('hat', 'backcap_ink', 'Backwards cap', 'free', 0, null, null),
  ('hat', 'backcap_sky', 'Sky backwards cap', 'free', 0, null, null),
  ('hat', 'backcap_leather', 'Leather backwards cap', 'cred', 50, null, null),
  ('hat', 'visor_green', 'Dealer''s visor', 'cred', 75, null, null),
  ('hat', 'bucket_sand', 'Sand bucket hat', 'free', 0, null, null),
  ('hat', 'bucket_ink', 'Ink bucket hat', 'free', 0, null, null),
  ('hat', 'bucket_lilac', 'Lilac bucket hat', 'pro', 0, null, null),
  ('hat', 'beret_red', 'Red beret', 'free', 0, null, null),
  ('hat', 'beret_ink', 'Ink beret', 'cred', 10, null, null),
  ('hat', 'tophat_classic', 'Top hat', 'cred', 200, null, null),
  ('hat', 'tophat_emerald', 'Emerald band top hat', 'cred', 300, null, null),
  ('hat', 'tophat_gold', 'Solid gold top hat', 'coins', 1500, null, null),
  ('hat', 'bowler_ink', 'Bowler hat', 'cred', 100, null, null),
  ('hat', 'fedora_grey', 'Gray fedora', 'cred', 50, null, null),
  ('hat', 'fedora_sand', 'Sand fedora', 'pro', 0, null, null),
  ('hat', 'fedora_ink', 'Midnight fedora', 'badge', 2, 'insider', null),
  ('hat', 'cowboy_tan', 'Cowboy hat', 'cred', 100, null, null),
  ('hat', 'cowboy_ink', 'Black cowboy hat', 'pro', 0, null, null),
  ('hat', 'cowboy_pink', 'Disco cowboy hat', 'coins', 400, null, null),
  ('hat', 'straw_sun', 'Sun hat', 'free', 0, null, null),
  ('hat', 'crown_gold', 'Gold crown', 'cred', 1000, null, null),
  ('hat', 'crown_silver', 'Silver crown', 'cred', 500, null, null),
  ('hat', 'crown_rose', 'Rose gold crown', 'pro', 0, null, null),
  ('hat', 'crown_holo', 'Prism crown', 'coins', 2500, null, null),
  ('hat', 'tiara_ice', 'Ice tiara', 'pro', 0, null, null),
  ('hat', 'tiara_ruby', 'Ruby tiara', 'coins', 600, null, null),
  ('hat', 'laurel_green', 'Laurel wreath', 'badge', 1, 'clean_books', null),
  ('hat', 'laurel_gold', 'Gold laurel wreath', 'badge', 3, 'clean_books', null),
  ('hat', 'halo_gold', 'Halo', 'badge', 2, 'clean_books', null),
  ('hat', 'halo_ice', 'Ice halo', 'pro', 0, null, null),
  ('hat', 'horns_bull', 'Bull horns', 'pro', 0, null, null),
  ('hat', 'horns_ember', 'Ember horns', 'coins', 500, null, null),
  ('hat', 'bow_red', 'Red hair bow', 'free', 0, null, null),
  ('hat', 'bow_pink', 'Pink hair bow', 'free', 0, null, null),
  ('hat', 'bow_ink', 'Ink hair bow', 'free', 0, null, null),
  ('hat', 'bow_gingham', 'Gingham bow', 'cred', 25, null, null),
  ('hat', 'bow_dots', 'Polka dot bow', 'coins', 150, null, null),
  ('hat', 'ears_bear', 'Bear ears', 'pro', 0, null, null),
  ('hat', 'ears_panda', 'Panda ears', 'pro', 0, null, null),
  ('hat', 'ears_cat', 'Cat ears', 'free', 0, null, null),
  ('hat', 'ears_fox', 'Fox ears', 'pro', 0, null, null),
  ('hat', 'ears_bunny', 'Bunny ears', 'cred', 50, null, null),
  ('hat', 'party_emerald', 'Party hat', 'badge', 1, 'founding', null),
  ('hat', 'party_violet', 'Violet party hat', 'cred', 10, null, null),
  ('hat', 'wizard_midnight', 'Wizard hat', 'cred', 250, null, null),
  ('hat', 'wizard_emerald', 'Emerald wizard hat', 'pro', 0, null, null),
  ('hat', 'propeller', 'Propeller cap', 'coins', 250, null, null),
  ('hat', 'cans_ink', 'Studio headphones', 'free', 0, null, null),
  ('hat', 'cans_snow', 'White headphones', 'cred', 25, null, null),
  ('hat', 'cans_rose', 'Rose headphones', 'pro', 0, null, null),
  ('hat', 'cans_gold', 'Gold headphones', 'coins', 900, null, null),
  ('hat', 'earmuffs', 'Cozy earmuffs', 'season', 0, null, 'winter'),
  ('hat', 'band_retro', 'Retro headband', 'free', 0, null, null),
  ('hat', 'band_ink', 'Ink headband', 'free', 0, null, null),
  ('hat', 'headlamp', 'Headlamp', 'badge', 1, 'explorer', null),
  ('hat', 'hardhat_yellow', 'Hard hat', 'badge', 1, 'bug_hunter', null),
  ('hat', 'hardhat_white', 'Foreman''s hard hat', 'cred', 200, null, null),
  ('hat', 'grad', 'Graduation cap', 'badge', 1, 'full_house', null),
  ('hat', 'chef', 'Chef''s hat', 'cred', 100, null, null),
  ('hat', 'santa', 'Holiday hat', 'coins', 150, null, null),
  ('hat', 'helmet_white', 'Space helmet', 'pro', 0, null, null),
  ('hat', 'helmet_ink', 'Dark matter helmet', 'coins', 800, null, null),
  ('hat', 'viking', 'Viking helmet', 'cred', 300, null, null),
  ('hat', 'knight', 'Knight helmet', 'pro', 0, null, null),
  ('hat', 'headscarf_sage', 'Sage headscarf', 'free', 0, null, null),
  ('hat', 'headscarf_ink', 'Ink headscarf', 'free', 0, null, null),
  ('hat', 'headscarf_rose', 'Rose headscarf', 'free', 0, null, null),
  ('hat', 'turban_navy', 'Navy turban', 'free', 0, null, null),
  ('hat', 'turban_saffron', 'Saffron turban', 'free', 0, null, null),
  ('hat', 'flowers_spring', 'Flower crown', 'cred', 25, null, null),
  ('hat', 'flowers_sun', 'Sunny flower crown', 'cred', 75, null, null),
  ('hat', 'sprout', 'Little sprout', 'badge', 1, 'skin', null),
  ('hat', 'candle_green', 'Green candle', 'cred', 50, null, null),
  ('hat', 'rocket_hat', 'Rocket topper', 'coins', 350, null, null),
  ('hat', 'coin_stack', 'Coin stack', 'badge', 1, 'dividends', null),
  ('hat', 'bulb', 'Bright idea', 'badge', 1, 'trendsetter', null),
  ('hat', 'raincloud', 'Rain cloud', 'cred', 100, null, null),
  ('hat', 'donut_hat', 'Donut hat', 'coins', 200, null, null),
  ('hat', 'mushroom_red', 'Toadstool cap', 'coins', 300, null, null),
  ('hat', 'mushroom_violet', 'Twilight toadstool', 'pro', 0, null, null),
  ('hat', 'pirate', 'Pirate hat', 'coins', 450, null, null),
  ('hat', 'hood_frog', 'Frog hood', 'pro', 0, null, null),
  ('hat', 'hood_dino', 'Dino hood', 'coins', 400, null, null),
  ('hat', 'hood_shark', 'Shark hood', 'coins', 400, null, null),
  ('hat', 'antlers', 'Antlers', 'pro', 0, null, null),
  ('hat', 'ufo', 'Pocket UFO', 'pro', 0, null, null),
  ('hat', 'crystal_aurora', 'Crystal crown', 'pro', 0, null, null),
  ('hat', 'ticker_ring', 'Live ticker ring', 'pro', 0, null, null),
  ('hat', 'pumpkin', 'Pumpkin', 'coins', 150, null, null),
  ('hat', 'nest_egg', 'Nest egg', 'coins', 800, null, null),
  ('hat', 'short_stack', 'Short stack', 'coins', 400, null, null),
  ('hat', 'beanie_strawberry', 'Strawberry beanie', 'coins', 250, null, null),
  ('hat', 'catnap_orange', 'Cat nap', 'coins', 600, null, null),
  ('hat', 'catnap_gray', 'Gray cat nap', 'coins', 600, null, null),
  ('hat', 'midnight_hat', 'Midnight top hat', 'season', 0, null, 'newyear'),
  ('hat', 'heart_band', 'Heart headband', 'season', 0, null, 'valentine'),
  ('hat', 'lucky_hat', 'Lucky green hat', 'season', 0, null, 'patrick'),
  ('hat', 'tricorn', 'Broker''s tricorn', 'season', 0, null, 'market'),
  ('hat', 'sunflower', 'Sunflower', 'season', 0, null, 'summer'),
  ('hat', 'star_hat', 'Star-spangled top hat', 'season', 0, null, 'july'),
  ('hat', 'leaf_crown', 'Autumn leaf crown', 'season', 0, null, 'thanks'),
  ('eyewear', 'round_ink', 'Round glasses', 'free', 0, null, null),
  ('eyewear', 'round_gold', 'Gold round glasses', 'cred', 25, null, null),
  ('eyewear', 'round_red', 'Red round glasses', 'free', 0, null, null),
  ('eyewear', 'square_ink', 'Square glasses', 'free', 0, null, null),
  ('eyewear', 'square_tort', 'Tortoiseshell glasses', 'free', 0, null, null),
  ('eyewear', 'square_clear', 'Clear frame glasses', 'cred', 25, null, null),
  ('eyewear', 'bold_ink', 'Bold black glasses', 'free', 0, null, null),
  ('eyewear', 'shades_ink', 'Sunglasses', 'free', 0, null, null),
  ('eyewear', 'shades_snow', 'White sunglasses', 'free', 0, null, null),
  ('eyewear', 'shades_emerald', 'Emerald sunglasses', 'cred', 50, null, null),
  ('eyewear', 'shades_rose', 'Rose sunglasses', 'pro', 0, null, null),
  ('eyewear', 'aviator_gold', 'Aviators', 'cred', 75, null, null),
  ('eyewear', 'aviator_silver', 'Silver aviators', 'pro', 0, null, null),
  ('eyewear', 'aviator_sunset', 'Sunset aviators', 'pro', 0, null, null),
  ('eyewear', 'cateye_ink', 'Cat-eye glasses', 'free', 0, null, null),
  ('eyewear', 'cateye_ruby', 'Ruby cat-eye glasses', 'cred', 50, null, null),
  ('eyewear', 'hearts_red', 'Heart glasses', 'cred', 75, null, null),
  ('eyewear', 'hearts_pink', 'Pink heart glasses', 'coins', 200, null, null),
  ('eyewear', 'stars_gold', 'Star glasses', 'pro', 0, null, null),
  ('eyewear', 'stars_violet', 'Violet star glasses', 'coins', 200, null, null),
  ('eyewear', 'reading_gold', 'Reading glasses', 'badge', 2, 'filing_nerd', null),
  ('eyewear', 'reading_ink', 'Ink reading glasses', 'coins', 100, null, null),
  ('eyewear', 'reading_navy', 'Navy reading glasses', 'badge', 1, 'look_back', null),
  ('eyewear', 'candles_green', 'Green candle glasses', 'cred', 100, null, null),
  ('eyewear', 'candles_mixed', 'Mixed candle glasses', 'cred', 50, null, null),
  ('eyewear', 'monocle_gold', 'Monocle', 'badge', 3, 'filing_nerd', null),
  ('eyewear', 'monocle_silver', 'Silver monocle', 'cred', 200, null, null),
  ('eyewear', 'terminal_amber', 'Terminal visor', 'pro', 0, null, null),
  ('eyewear', 'terminal_green', 'Green terminal visor', 'pro', 0, null, null),
  ('eyewear', 'terminal_ice', 'Ice terminal visor', 'coins', 700, null, null),
  ('eyewear', 'goggles_prism', 'Prism ski goggles', 'pro', 0, null, null),
  ('eyewear', 'goggles_ember', 'Ember ski goggles', 'coins', 300, null, null),
  ('eyewear', 'vr_white', 'VR headset', 'pro', 0, null, null),
  ('eyewear', 'vr_ink', 'Dark VR headset', 'coins', 600, null, null),
  ('eyewear', 'glasses_3d', '3D glasses', 'cred', 50, null, null),
  ('eyewear', 'lasers_red', 'Laser eyes', 'coins', 500, null, null),
  ('eyewear', 'lasers_green', 'Emerald laser eyes', 'coins', 1000, null, null),
  ('eyewear', 'eyepatch', 'Eye patch', 'cred', 75, null, null),
  ('eyewear', 'pixel_shades', 'Pixel shades', 'coins', 300, null, null),
  ('eyewear', 'sleepmask', 'Sleep mask', 'cred', 25, null, null),
  ('eyewear', 'bandit_ink', 'Bandit mask', 'cred', 100, null, null),
  ('eyewear', 'bandit_gold', 'Gold bandit mask', 'coins', 800, null, null),
  ('eyewear', 'disguise', 'Master of disguise', 'badge', 1, 'insider', null),
  ('eyewear', 'snorkel', 'Snorkel', 'coins', 250, null, null),
  ('neck', 'scarf_red', 'Red scarf', 'free', 0, null, null),
  ('neck', 'scarf_ink', 'Ink scarf', 'free', 0, null, null),
  ('neck', 'scarf_striped', 'Striped scarf', 'cred', 10, null, null),
  ('neck', 'scarf_varsity', 'Varsity scarf', 'cred', 25, null, null),
  ('neck', 'bowtie_ink', 'Bow tie', 'free', 0, null, null),
  ('neck', 'bowtie_red', 'Red bow tie', 'free', 0, null, null),
  ('neck', 'bowtie_emerald', 'Emerald bow tie', 'cred', 25, null, null),
  ('neck', 'chain_fine', 'Fine gold chain', 'cred', 50, null, null),
  ('neck', 'chain_gold', 'Gold link chain', 'cred', 250, null, null),
  ('neck', 'chain_silver', 'Silver link chain', 'pro', 0, null, null),
  ('neck', 'chain_foo', 'Folio medallion', 'pro', 0, null, null),
  ('neck', 'gem_emerald', 'Emerald pendant', 'pro', 0, null, null),
  ('neck', 'gem_sapphire', 'Sapphire pendant', 'coins', 600, null, null),
  ('neck', 'gem_diamond', 'Diamond pendant', 'badge', 3, 'diamond', null),
  ('neck', 'pearls', 'Pearls', 'cred', 100, null, null),
  ('neck', 'medal_gold', 'Gold medal', 'badge', 3, 'trendsetter', null),
  ('neck', 'medal_silver', 'Silver medal', 'badge', 2, 'trendsetter', null),
  ('neck', 'medal_bronze', 'Bronze medal', 'cred', 75, null, null),
  ('neck', 'blue_ribbon', 'Blue ribbon', 'badge', 1, 'hometown', null),
  ('neck', 'bandana_red', 'Red bandana', 'free', 0, null, null),
  ('neck', 'bandana_navy', 'Navy bandana', 'free', 0, null, null),
  ('neck', 'silk_deco', 'Patterned silk scarf', 'cred', 75, null, null),
  ('neck', 'lanyard_press', 'Press pass', 'badge', 1, 'capitol', null),
  ('neck', 'lanyard_vip', 'VIP pass', 'pro', 0, null, null),
  ('neck', 'lei', 'Flower garland', 'cred', 50, null, null),
  ('neck', 'ruff', 'Grand ruff', 'coins', 250, null, null),
  ('neck', 'bell_collar', 'Bell collar', 'cred', 25, null, null),
  ('neck', 'neck_cans', 'Resting headphones', 'cred', 50, null, null),
  ('neck', 'marigolds', 'Marigold garland', 'season', 0, null, 'diwali'),
  ('top', 'blank_ink', 'Standard ink', 'free', 0, null, null),
  ('top', 'blank_snow', 'Standard snow', 'free', 0, null, null),
  ('top', 'blank_emerald', 'Standard emerald', 'free', 0, null, null),
  ('top', 'blank_rose', 'Standard rose', 'free', 0, null, null),
  ('top', 'blank_sky', 'Standard sky', 'free', 0, null, null),
  ('top', 'tee_white', 'White tee', 'free', 0, null, null),
  ('top', 'tee_ink', 'Ink tee', 'free', 0, null, null),
  ('top', 'tee_emerald', 'Emerald tee', 'free', 0, null, null),
  ('top', 'tee_smile', 'Smile tee', 'free', 0, null, null),
  ('top', 'tee_candles', 'Candlestick tee', 'cred', 10, null, null),
  ('top', 'tee_line', 'Up and right tee', 'cred', 10, null, null),
  ('top', 'tee_moon', 'To the moon tee', 'coins', 100, null, null),
  ('top', 'tee_hodl', 'HOLD tee', 'badge', 1, 'diamond', null),
  ('top', 'tee_buydip', 'Buy the dip tee', 'cred', 25, null, null),
  ('top', 'tee_heart', 'Heart tee', 'free', 0, null, null),
  ('top', 'stripe_navy', 'Sailor stripes', 'free', 0, null, null),
  ('top', 'stripe_emerald', 'Emerald stripes', 'free', 0, null, null),
  ('top', 'knit_cream', 'Cream knit', 'free', 0, null, null),
  ('top', 'knit_forest', 'Forest knit', 'cred', 10, null, null),
  ('top', 'knit_holiday', 'Holiday knit', 'coins', 150, null, null),
  ('top', 'hoodie_grey', 'Gray hoodie', 'free', 0, null, null),
  ('top', 'hoodie_ink', 'Ink hoodie', 'free', 0, null, null),
  ('top', 'hoodie_emerald', 'Emerald hoodie', 'cred', 25, null, null),
  ('top', 'hoodie_lilac', 'Lilac hoodie', 'pro', 0, null, null),
  ('top', 'hoodie_foo', 'Folio crew hoodie', 'pro', 0, null, null),
  ('top', 'polo_white', 'White polo', 'free', 0, null, null),
  ('top', 'polo_emerald', 'Club polo', 'cred', 25, null, null),
  ('top', 'oxford_white', 'White button-down', 'free', 0, null, null),
  ('top', 'oxford_blue', 'Blue button-down', 'free', 0, null, null),
  ('top', 'oxford_striped', 'Striped button-down', 'cred', 25, null, null),
  ('top', 'vest_grey', 'Finance vest', 'cred', 50, null, null),
  ('top', 'vest_navy', 'Navy finance vest', 'cred', 75, null, null),
  ('top', 'vest_emerald', 'Emerald finance vest', 'pro', 0, null, null),
  ('top', 'suit_navy', 'Navy suit', 'cred', 100, null, null),
  ('top', 'suit_charcoal', 'Charcoal suit', 'cred', 100, null, null),
  ('top', 'suit_pinstripe', 'Pinstripe suit', 'cred', 250, null, null),
  ('top', 'suit_executive', 'Executive suit', 'pro', 0, null, null),
  ('top', 'suit_check', 'Checked suit', 'pro', 0, null, null),
  ('top', 'suit_gold', 'Gold suit', 'coins', 2000, null, null),
  ('top', 'blazer_grey', 'Gray blazer', 'free', 0, null, null),
  ('top', 'blazer_magenta', 'Magenta blazer', 'cred', 50, null, null),
  ('top', 'blazer_coral', 'Coral blazer', 'cred', 150, null, null),
  ('top', 'blazer_stripe', 'Striped blazer', 'pro', 0, null, null),
  ('top', 'coat_teal', 'Teal short coat', 'coins', 300, null, null),
  ('top', 'cardigan_grey', 'Gray cardigan', 'free', 0, null, null),
  ('top', 'pj_stars', 'Starry pajama top', 'free', 0, null, null),
  ('top', 'pj_plaid', 'Plaid pajama top', 'cred', 25, null, null),
  ('top', 'tank_ruby', 'Ruby sleeveless top', 'cred', 10, null, null),
  ('top', 'tux_black', 'Tuxedo', 'cred', 500, null, null),
  ('top', 'tux_white', 'White tuxedo', 'pro', 0, null, null),
  ('top', 'puffer_ink', 'Ink puffer', 'cred', 50, null, null),
  ('top', 'puffer_orange', 'Summit puffer', 'pro', 0, null, null),
  ('top', 'puffer_silver', 'Silver puffer', 'coins', 500, null, null),
  ('top', 'bomber_olive', 'Olive bomber', 'cred', 50, null, null),
  ('top', 'bomber_satin', 'Satin bomber', 'pro', 0, null, null),
  ('top', 'varsity_emerald', 'Folio varsity jacket', 'cred', 150, null, null),
  ('top', 'varsity_navy', 'Navy varsity jacket', 'pro', 0, null, null),
  ('top', 'leather_black', 'Leather jacket', 'cred', 200, null, null),
  ('top', 'leather_brown', 'Brown leather jacket', 'pro', 0, null, null),
  ('top', 'denim_blue', 'Denim jacket', 'cred', 50, null, null),
  ('top', 'overalls_denim', 'Denim overalls', 'free', 0, null, null),
  ('top', 'overalls_mustard', 'Mustard overalls', 'cred', 25, null, null),
  ('top', 'overalls_wash', 'Light wash overalls', 'free', 0, null, null),
  ('top', 'coat_lab', 'Lab coat', 'badge', 3, 'insider', null),
  ('top', 'coat_trench', 'Trench coat', 'pro', 0, null, null),
  ('top', 'robe_royal', 'Velvet robe', 'coins', 700, null, null),
  ('top', 'robe_sage', 'Sage''s robe', 'badge', 2, 'diamond', null),
  ('top', 'spacesuit_white', 'Space suit', 'pro', 0, null, null),
  ('top', 'spacesuit_ink', 'Dark matter suit', 'coins', 900, null, null),
  ('top', 'armour_steel', 'Steel armor', 'pro', 0, null, null),
  ('top', 'armour_gold', 'Gold armor', 'coins', 3000, null, null),
  ('top', 'aloha_teal', 'Aloha shirt', 'coins', 150, null, null),
  ('top', 'aloha_red', 'Red aloha shirt', 'coins', 200, null, null),
  ('top', 'trader_blue', 'Floor trader jacket', 'badge', 2, 'founding', null),
  ('top', 'trader_red', 'Red floor trader jacket', 'cred', 250, null, null),
  ('top', 'jersey_emerald', 'Number 1 jersey', 'badge', 3, 'founding', null),
  ('top', 'jersey_100', 'Century jersey', 'cred', 100, null, null),
  ('top', 'glow_green', 'Circuit suit', 'pro', 0, null, null),
  ('top', 'glow_pink', 'Neon circuit suit', 'coins', 800, null, null),
  ('bottom', 'pjs_stars', 'Starry pajama bottoms', 'free', 0, null, null),
  ('bottom', 'pjs_plaid', 'Plaid pajama bottoms', 'cred', 25, null, null),
  ('bottom', 'pants_ink', 'Standard ink trousers', 'free', 0, null, null),
  ('bottom', 'pants_snow', 'Standard snow trousers', 'free', 0, null, null),
  ('bottom', 'pants_khaki', 'Khakis', 'free', 0, null, null),
  ('bottom', 'pants_grey', 'Gray trousers', 'free', 0, null, null),
  ('bottom', 'pants_navy', 'Navy suit trousers', 'free', 0, null, null),
  ('bottom', 'pants_pin', 'Pinstripe trousers', 'cred', 100, null, null),
  ('bottom', 'pants_leather', 'Leather trousers', 'pro', 0, null, null),
  ('bottom', 'pants_gold', 'Gold trousers', 'coins', 1200, null, null),
  ('bottom', 'jeans_blue', 'Blue jeans', 'free', 0, null, null),
  ('bottom', 'jeans_black', 'Black jeans', 'free', 0, null, null),
  ('bottom', 'pants_chain', 'Pinstripe trousers and chain', 'cred', 25, null, null),
  ('bottom', 'joggers_grey', 'Gray joggers', 'free', 0, null, null),
  ('bottom', 'joggers_track', 'Track joggers', 'cred', 25, null, null),
  ('bottom', 'shorts_khaki', 'Khaki shorts', 'free', 0, null, null),
  ('bottom', 'shorts_sport', 'Sport shorts', 'cred', 10, null, null),
  ('bottom', 'shorts_denim', 'Denim shorts', 'free', 0, null, null),
  ('bottom', 'skirt_ink', 'Pleated skirt', 'free', 0, null, null),
  ('bottom', 'skirt_tennis', 'Tennis skirt', 'free', 0, null, null),
  ('bottom', 'legs_steel', 'Steel greaves', 'pro', 0, null, null),
  ('shoes', 'sneaker_white', 'White sneakers', 'free', 0, null, null),
  ('shoes', 'sneaker_ink', 'Ink sneakers', 'free', 0, null, null),
  ('shoes', 'sneaker_emerald', 'Emerald sneakers', 'free', 0, null, null),
  ('shoes', 'sneaker_red', 'Red runners', 'free', 0, null, null),
  ('shoes', 'sneaker_retro', 'Retro runners', 'cred', 25, null, null),
  ('shoes', 'sneaker_gold', 'Gold sneakers', 'coins', 700, null, null),
  ('shoes', 'sneaker_glow', 'Glow sole sneakers', 'pro', 0, null, null),
  ('shoes', 'sneaker_holo', 'Prism sneakers', 'coins', 600, null, null),
  ('shoes', 'hightop_ink', 'Black high-tops', 'free', 0, null, null),
  ('shoes', 'hightop_red', 'Red high-tops', 'cred', 10, null, null),
  ('shoes', 'hightop_mustard', 'Mustard high-tops', 'cred', 25, null, null),
  ('shoes', 'loafer_brown', 'Brown loafers', 'cred', 50, null, null),
  ('shoes', 'loafer_black', 'Black loafers', 'free', 0, null, null),
  ('shoes', 'loafer_velvet', 'Velvet loafers', 'pro', 0, null, null),
  ('shoes', 'boot_tan', 'Work boots', 'cred', 50, null, null),
  ('shoes', 'boot_ink', 'Black boots', 'free', 0, null, null),
  ('shoes', 'boot_oxblood', 'Oxblood boots', 'cred', 50, null, null),
  ('shoes', 'boot_winter', 'Winter boots', 'pro', 0, null, null),
  ('shoes', 'wellie_yellow', 'Rain boots', 'cred', 25, null, null),
  ('shoes', 'slipper_bunny', 'Bunny slippers', 'cred', 100, null, null),
  ('shoes', 'slipper_bear', 'Bear slippers', 'pro', 0, null, null),
  ('shoes', 'sandal', 'Slides', 'free', 0, null, null),
  ('shoes', 'skate_retro', 'Roller skates', 'coins', 350, null, null),
  ('shoes', 'rocket_boots', 'Rocket boots', 'pro', 0, null, null),
  ('hand', 'coffee_to_go', 'Coffee to go', 'free', 0, null, null),
  ('hand', 'coffee_emerald', 'Morning brew', 'free', 0, null, null),
  ('hand', 'cocoa', 'Hot cocoa', 'season', 0, null, 'winter'),
  ('hand', 'gingerbread', 'Gingerbread friend', 'season', 0, null, 'winter'),
  ('hand', 'candy_cane', 'Candy cane', 'season', 0, null, 'winter'),
  ('hand', 'present', 'Wrapped present', 'season', 0, null, 'winter'),
  ('hand', 'kitten_cream', 'Sleepy kitten', 'cred', 25, null, null),
  ('hand', 'kitten_grey', 'Sleepy gray kitten', 'coins', 150, null, null),
  ('hand', 'teddy', 'Teddy bear', 'cred', 10, null, null),
  ('hand', 'mug_line', 'Up and right mug', 'cred', 10, null, null),
  ('hand', 'phone', 'Phone', 'free', 0, null, null),
  ('hand', 'tablet_up', 'Green day tablet', 'cred', 25, null, null),
  ('hand', 'newspaper', 'Morning paper', 'cred', 50, null, null),
  ('hand', 'briefcase_brown', 'Briefcase', 'cred', 50, null, null),
  ('hand', 'briefcase_gold', 'Gold briefcase', 'coins', 1000, null, null),
  ('hand', 'magnifier', 'Magnifying glass', 'badge', 1, 'whale', null),
  ('hand', 'sign_dip', 'Buy the dip sign', 'cred', 25, null, null),
  ('hand', 'sign_long', 'LONG sign', 'cred', 25, null, null),
  ('hand', 'sign_gm', 'GM sign', 'free', 0, null, null),
  ('hand', 'sign_thesis', 'Read the 10-K sign', 'badge', 2, 'filing_nerd', null),
  ('hand', 'flag_emerald', 'Emerald flag', 'cred', 50, null, null),
  ('hand', 'flag_finish', 'Finish line flag', 'cred', 150, null, null),
  ('hand', 'flag_folio', 'Folio flag', 'free', 0, null, null),
  ('hand', 'balloon_red', 'Red balloon', 'free', 0, null, null),
  ('hand', 'balloon_heart', 'Heart balloon', 'coins', 100, null, null),
  ('hand', 'balloon_foil', 'Foil balloon', 'pro', 0, null, null),
  ('hand', 'bag_ruby', 'Ruby chain bag', 'coins', 200, null, null),
  ('hand', 'typing_bubble', 'Typing bubble', 'cred', 25, null, null),
  ('hand', 'sign_caution', 'Caution sign', 'cred', 10, null, null),
  ('hand', 'lollipop', 'Swirl lollipop', 'cred', 10, null, null),
  ('hand', 'boba', 'Bubble tea', 'cred', 25, null, null),
  ('hand', 'icecream', 'Ice cream', 'free', 0, null, null),
  ('hand', 'pizza', 'Pizza slice', 'cred', 10, null, null),
  ('hand', 'popcorn', 'Popcorn', 'coins', 100, null, null),
  ('hand', 'trophy_gold', 'Gold trophy', 'cred', 500, null, null),
  ('hand', 'trophy_silver', 'Silver trophy', 'cred', 250, null, null),
  ('hand', 'diamond_clear', 'Diamond', 'badge', 2, 'diamond', null),
  ('hand', 'diamond_emerald', 'Giant emerald', 'pro', 0, null, null),
  ('hand', 'gold_bars', 'Gold bars', 'cred', 300, null, null),
  ('hand', 'coin_folio', 'Folio Coin', 'coins', 100, null, null),
  ('hand', 'moneybag', 'Money bag', 'badge', 2, 'dividends', null),
  ('hand', 'cash_fan', 'Cash fan', 'cred', 200, null, null),
  ('hand', 'stick_green', 'Green candlestick', 'cred', 50, null, null),
  ('hand', 'sword', 'Sword', 'pro', 0, null, null),
  ('hand', 'sword_gold', 'Gold sword', 'coins', 900, null, null),
  ('hand', 'wand_star', 'Star wand', 'cred', 100, null, null),
  ('hand', 'shield_emerald', 'Risk shield', 'badge', 2, 'diversifier', null),
  ('hand', 'umbrella_ink', 'Umbrella', 'free', 0, null, null),
  ('hand', 'umbrella_prism', 'Prism umbrella', 'pro', 0, null, null),
  ('hand', 'guitar_sunburst', 'Guitar', 'coins', 450, null, null),
  ('hand', 'mic', 'Microphone', 'cred', 100, null, null),
  ('hand', 'camera', 'Camera', 'cred', 75, null, null),
  ('hand', 'binoculars', 'Binoculars', 'badge', 2, 'capitol', null),
  ('hand', 'book_value', 'Book value', 'badge', 1, 'clean_books', null),
  ('hand', 'calculator', 'Calculator', 'free', 0, null, null),
  ('hand', 'pen', 'Fountain pen', 'cred', 25, null, null),
  ('hand', 'key_gold', 'Gold key', 'cred', 150, null, null),
  ('hand', 'lantern', 'Lantern', 'cred', 150, null, null),
  ('hand', 'torch', 'Torch', 'cred', 250, null, null),
  ('hand', 'toy_rocket', 'Toy rocket', 'cred', 100, null, null),
  ('hand', 'megaphone', 'Megaphone', 'badge', 1, 'trendsetter', null),
  ('hand', 'gavel', 'Gavel', 'badge', 3, 'capitol', null),
  ('hand', 'opening_bell', 'Opening bell', 'pro', 0, null, null),
  ('hand', 'crystal_ball', 'Crystal ball', 'coins', 400, null, null),
  ('hand', 'desk_plant', 'Desk plant', 'free', 0, null, null),
  ('hand', 'money_tree', 'Money tree', 'badge', 3, 'dividends', null),
  ('hand', 'bouquet', 'Bouquet', 'cred', 50, null, null),
  ('hand', 'paper_plane', 'Paper plane', 'free', 0, null, null),
  ('hand', 'globe', 'Globe', 'badge', 1, 'diversifier', null),
  ('hand', 'piggy_hand', 'Piggy bank', 'cred', 75, null, null),
  ('hand', 'gamepad', 'Game controller', 'cred', 75, null, null),
  ('hand', 'hourglass', 'Hourglass', 'badge', 2, 'skin', null),
  ('hand', 'dumbbell', 'Dumbbell', 'cred', 25, null, null),
  ('hand', 'skateboard', 'Skateboard', 'coins', 300, null, null),
  ('hand', 'rainy_day', 'Rainy-day jar', 'coins', 300, null, null),
  ('hand', 'cookie_blue', 'Blue-chip cookie', 'coins', 200, null, null),
  ('hand', 'dumplings', 'Dumpling basket', 'coins', 400, null, null),
  ('hand', 'ramen', 'Big bowl of ramen', 'coins', 400, null, null),
  ('hand', 'watering_mint', 'Watering can', 'coins', 250, null, null),
  ('hand', 'red_envelope', 'Red envelope', 'season', 0, null, 'lunar'),
  ('hand', 'party_popper', 'Party popper', 'season', 0, null, 'newyear'),
  ('hand', 'choc_box', 'Box of chocolates', 'season', 0, null, 'valentine'),
  ('hand', 'egg_basket', 'Basket of painted eggs', 'season', 0, null, 'spring'),
  ('hand', 'pot_gold', 'Pot of gold', 'season', 0, null, 'patrick'),
  ('hand', 'sapling', 'Little sapling', 'season', 0, null, 'earth'),
  ('hand', 'can_phone', 'Tin-can phone', 'badge', 1, 'plus_one', null),
  ('hand', 'candle_cake', 'Candlestick cupcake', 'season', 0, null, 'market'),
  ('hand', 'watermelon', 'Watermelon slice', 'season', 0, null, 'summer'),
  ('hand', 'sparkler', 'Sparkler', 'season', 0, null, 'july'),
  ('hand', 'caramel_apple', 'Caramel apple', 'season', 0, null, 'fall'),
  ('hand', 'mooncake', 'Mooncake', 'season', 0, null, 'moon'),
  ('hand', 'candy_bucket', 'Candy bucket', 'season', 0, null, 'halloween'),
  ('hand', 'diya', 'Diya lamp', 'season', 0, null, 'diwali'),
  ('hand', 'pumpkin_pie', 'Slice of pumpkin pie', 'season', 0, null, 'thanks'),
  ('back', 'pack_emerald', 'Emerald backpack', 'free', 0, null, null),
  ('back', 'pack_ink', 'Ink backpack', 'free', 0, null, null),
  ('back', 'pack_sun', 'Sunny backpack', 'cred', 25, null, null),
  ('back', 'jetpack', 'Jetpack', 'pro', 0, null, null),
  ('back', 'jetpack_gold', 'Gold jetpack', 'coins', 1500, null, null),
  ('back', 'blanket_oat', 'Cozy blanket', 'free', 0, null, null),
  ('back', 'blanket_plaid', 'Plaid blanket', 'pro', 0, null, null),
  ('back', 'cape_red', 'Red cape', 'cred', 150, null, null),
  ('back', 'cape_emerald', 'Emerald cape', 'cred', 300, null, null),
  ('back', 'cape_royal', 'Royal cape', 'pro', 0, null, null),
  ('back', 'wings_white', 'Angel wings', 'cred', 500, null, null),
  ('back', 'wings_gold', 'Gold wings', 'coins', 2500, null, null),
  ('back', 'wings_ink', 'Raven wings', 'pro', 0, null, null),
  ('back', 'wings_candle', 'Candlestick wings', 'pro', 0, null, null),
  ('back', 'wings_bat', 'Bat wings', 'coins', 500, null, null),
  ('back', 'wings_butterfly', 'Butterfly wings', 'coins', 700, null, null),
  ('back', 'turtle_shell', 'Turtle shell', 'coins', 250, null, null),
  ('back', 'tail_fox', 'Fox tail', 'pro', 0, null, null),
  ('back', 'tail_dino', 'Dino tail', 'coins', 300, null, null),
  ('back', 'windup_key', 'Wind-up key', 'cred', 200, null, null),
  ('back', 'surfboard', 'Surfboard', 'pro', 0, null, null),
  ('back', 'balloon_bunch', 'Balloon bunch', 'badge', 2, 'full_house', null),
  ('back', 'scuba_tanks', 'Scuba tanks', 'pro', 0, null, null),
  ('back', 'rocket_pack', 'Rocket pack', 'coins', 800, null, null),
  ('back', 'banner_bull', 'Emerald standard', 'cred', 250, null, null),
  ('pet', 'pet_bull', 'Bull', 'pro', 0, null, null),
  ('pet', 'pet_bull_gold', 'Golden bull', 'coins', 2000, null, null),
  ('pet', 'pet_bear', 'Bear', 'pro', 0, null, null),
  ('pet', 'pet_polar', 'Polar bear', 'cred', 300, null, null),
  ('pet', 'pet_panda', 'Panda', 'pro', 0, null, null),
  ('pet', 'pet_cat_orange', 'Orange cat', 'free', 0, null, null),
  ('pet', 'pet_cat_ink', 'Black cat', 'cred', 50, null, null),
  ('pet', 'pet_pup', 'Golden pup', 'free', 0, null, null),
  ('pet', 'pet_shiba', 'Shiba', 'pro', 0, null, null),
  ('pet', 'pet_fox', 'Fox', 'pro', 0, null, null),
  ('pet', 'pet_bunny', 'Bunny', 'cred', 50, null, null),
  ('pet', 'pet_owl', 'Owl', 'badge', 2, 'insider', null),
  ('pet', 'pet_penguin', 'Penguin', 'pro', 0, null, null),
  ('pet', 'pet_whale', 'Whale', 'badge', 2, 'whale', null),
  ('pet', 'pet_shark', 'Shark', 'badge', 3, 'whale', null),
  ('pet', 'pet_parrot', 'Parrot', 'badge', 1, 'copycat', null),
  ('pet', 'pet_dragon_green', 'Dragon', 'pro', 0, null, null),
  ('pet', 'pet_robot', 'Helper bot', 'pro', 0, null, null),
  ('pet', 'pet_ghost', 'Ghost', 'coins', 250, null, null),
  ('pet', 'pet_alien', 'Alien', 'coins', 400, null, null),
  ('pet', 'pet_slime', 'Slime', 'cred', 75, null, null),
  ('pet', 'pet_duck', 'Rubber duck', 'badge', 1, 'bug_hunter', null),
  ('pet', 'pet_pig', 'Piggy bank', 'cred', 25, null, null),
  ('pet', 'pet_unicorn', 'Unicorn', 'coins', 900, null, null),
  ('pet', 'pet_bee', 'Bee', 'cred', 50, null, null),
  ('pet', 'pet_turtle', 'Turtle', 'badge', 3, 'skin', null),
  ('pet', 'pet_octopus', 'Octopus', 'badge', 3, 'diversifier', null),
  ('pet', 'pet_crab', 'Crab', 'coins', 200, null, null),
  ('pet', 'pet_frog', 'Frog', 'cred', 75, null, null),
  ('pet', 'pet_star', 'Lucky star', 'badge', 3, 'full_house', null),
  ('pet', 'pet_coin', 'Penny', 'coins', 150, null, null),
  ('pet', 'pet_candle_green', 'Greenie', 'cred', 25, null, null),
  ('pet', 'pet_candle_red', 'Reddie', 'cred', 25, null, null),
  ('pet', 'pet_cloud', 'Little cloud', 'cred', 50, null, null),
  ('pet', 'pet_hedgehog', 'Hedgehog', 'coins', 400, null, null),
  ('pet', 'pet_capybara', 'Capybara', 'coins', 600, null, null),
  ('pet', 'pet_goose', 'Golden goose', 'coins', 900, null, null),
  ('pet', 'pet_sheep', 'Little sheep', 'season', 0, null, 'lunar'),
  ('pet', 'pet_sloth', 'Long-term holder', 'badge', 1, 'diamond', null),
  ('pet', 'pet_lovebirds', 'Lovebirds', 'season', 0, null, 'valentine'),
  ('pet', 'pet_chick', 'Little chick', 'season', 0, null, 'spring'),
  ('pet', 'pet_earth', 'Tiny Earth', 'season', 0, null, 'earth'),
  ('pet', 'pet_squirrel', 'Little squirrel', 'season', 0, null, 'fall'),
  ('pet', 'pet_moonrabbit', 'Moon rabbit', 'season', 0, null, 'moon'),
  ('pet', 'pet_bat', 'Little bat', 'season', 0, null, 'halloween'),
  ('pet', 'pet_turkey', 'Little turkey', 'season', 0, null, 'thanks'),
  ('scene', 'plain_mist', 'Mist', 'free', 0, null, null),
  ('scene', 'plain_mint', 'Mint', 'free', 0, null, null),
  ('scene', 'plain_sky', 'Sky', 'free', 0, null, null),
  ('scene', 'plain_sand', 'Sand', 'free', 0, null, null),
  ('scene', 'plain_rose', 'Rose', 'free', 0, null, null),
  ('scene', 'plain_lilac', 'Lilac', 'free', 0, null, null),
  ('scene', 'plain_ink', 'Ink', 'free', 0, null, null),
  ('scene', 'plain_emerald', 'Emerald', 'cred', 25, null, null),
  ('scene', 'candles_day', 'Candlesticks', 'cred', 50, null, null),
  ('scene', 'candles_night', 'After hours', 'cred', 100, null, null),
  ('scene', 'night_emerald', 'Emerald night', 'pro', 0, null, null),
  ('scene', 'aurora', 'Northern lights', 'pro', 0, null, null),
  ('scene', 'sunset', 'Sunset', 'cred', 75, null, null),
  ('scene', 'skyline', 'City at dusk', 'pro', 0, null, null),
  ('scene', 'beach', 'Beach', 'cred', 100, null, null),
  ('scene', 'snow', 'Snowy peaks', 'pro', 0, null, null),
  ('scene', 'coin_rain', 'Coin rain', 'coins', 300, null, null),
  ('scene', 'confetti', 'Confetti', 'badge', 1, 'founding', null),
  ('scene', 'hearts', 'Hearts', 'cred', 50, null, null),
  ('scene', 'love_notes', 'Love notes', 'coins', 250, null, null),
  ('scene', 'space', 'Deep space', 'pro', 0, null, null),
  ('scene', 'vault', 'The vault', 'coins', 1500, null, null),
  ('scene', 'trading_floor', 'Trading floor', 'pro', 0, null, null),
  ('scene', 'neon_grid', 'Neon grid', 'coins', 500, null, null),
  ('scene', 'ring_emerald', 'Emerald ring', 'pro', 0, null, null),
  ('scene', 'ring_gold', 'Gold ring', 'cred', 500, null, null),
  ('scene', 'bubbles', 'Bubbles', 'coins', 150, null, null),
  ('scene', 'first_snow', 'First snow', 'season', 0, null, 'winter'),
  ('scene', 'rainy_window', 'Rainy window', 'cred', 10, null, null),
  ('scene', 'fireside', 'Fireside', 'cred', 50, null, null),
  ('scene', 'garden', 'Garden', 'cred', 50, null, null),
  ('scene', 'launch_pad', 'Launch pad', 'coins', 700, null, null),
  ('scene', 'blossoms', 'Cherry blossoms', 'season', 0, null, 'spring'),
  ('scene', 'reading_nook', 'Reading nook', 'coins', 500, null, null),
  ('scene', 'hot_spring', 'Hot spring', 'season', 0, null, 'winter'),
  ('scene', 'lantern_night', 'Lantern night', 'season', 0, null, 'lunar'),
  ('scene', 'fireworks', 'Midnight fireworks', 'season', 0, null, 'newyear'),
  ('scene', 'rainbow', 'End of the rainbow', 'season', 0, null, 'patrick'),
  ('scene', 'meadow', 'Wildflower meadow', 'season', 0, null, 'earth'),
  ('scene', 'buttonwood', 'Under the buttonwood', 'season', 0, null, 'market'),
  ('scene', 'lemonade_stand', 'Lemonade stand', 'season', 0, null, 'summer'),
  ('scene', 'lake_fireworks', 'Fireworks over the lake', 'season', 0, null, 'july'),
  ('scene', 'falling_leaves', 'Falling leaves', 'season', 0, null, 'fall'),
  ('scene', 'full_moon', 'Full moon', 'season', 0, null, 'moon'),
  ('scene', 'spooky_hill', 'Spooky hill', 'season', 0, null, 'halloween'),
  ('scene', 'night_of_lamps', 'Night of lamps', 'season', 0, null, 'diwali')
on conflict (slot, id) do update set name = excluded.name, unlock = excluded.unlock, need = excluded.need, badge = excluded.badge, season = excluded.season;
-- END GENERATED ITEMS

-- May this member wear this item right now? Admins may wear anything, so they can check every item.
create or replace function public.avatar_can_wear(uid uuid, i public.avatar_items)
returns boolean language sql stable security definer set search_path = public as $$
  select case i.unlock
      when 'free'  then true
      when 'pro'   then exists (select 1 from public.profiles where id = uid and plan = 'pro')
      when 'cred'  then coalesce((select sum(amount) from public.cred_ledger where user_id = uid), 0) >= i.need
      when 'badge' then exists (select 1 from public.profile_badges b where b.user_id = uid and b.badge = i.badge and b.level >= i.need)
      when 'coins' then exists (select 1 from public.avatar_owned o where o.user_id = uid and o.slot = i.slot and o.item = i.id)
      else false end
    or exists (select 1 from public.profiles where id = uid and is_admin);
$$;
revoke execute on function public.avatar_can_wear(uuid, public.avatar_items) from public, anon, authenticated;

-- A look as others see it: Pro items are left out while the member isn't on Pro. Things earned or bought stay.
create or replace function public.avatar_shown(uid uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select a.look - coalesce((
           select array_agg(i.slot) from public.avatar_items i
           where i.unlock = 'pro' and a.look ->> i.slot = i.id), '{}'::text[])
       || case when p.plan = 'pro' or p.is_admin then a.look else '{}'::jsonb end
  from public.member_avatars a join public.profiles p on p.id = a.user_id where a.user_id = uid;
$$;
revoke execute on function public.avatar_shown(uuid) from public, anon, authenticated;

-- Looks for up to 200 members at once: {"username": {look}}. Members left out wear the standard Foo (or aren't public).
create or replace function public.avatars_for(names text[])
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(p.username, public.avatar_shown(p.id)), '{}'::jsonb)
  from public.profiles p join public.member_avatars a on a.user_id = p.id
  where p.username = any (select distinct lower(btrim(n)) from unnest(names[1:200]) n)
    and (p.is_public or p.id = auth.uid());
$$;
revoke execute on function public.avatars_for(text[]) from public;
grant execute on function public.avatars_for(text[]) to anon, authenticated, service_role;

-- Everything the avatar studio needs. Grants this month's Coins first, like the wallet does.
create or replace function public.my_avatar()
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then return null; end if;
  perform public.coin_grant_stipend(me);
  return (select jsonb_build_object(
    'look', public.avatar_shown(me),
    'pro', p.plan = 'pro', 'admin', p.is_admin,
    'cred', greatest(0, coalesce((select sum(amount) from public.cred_ledger where user_id = me), 0)),
    'coins', b.gift + b.earned,
    'badges', coalesce((select jsonb_object_agg(badge, level) from public.profile_badges where user_id = me), '{}'::jsonb),
    'owned', coalesce((select jsonb_agg(slot || ':' || item) from public.avatar_owned where user_id = me), '[]'::jsonb))
  from public.profiles p, public.coin_balances(me) b where p.id = me);
end $$;
revoke execute on function public.my_avatar() from public, anon;
grant execute on function public.my_avatar() to authenticated;

-- Saves a look. Only known keys are kept, and every item has to be unlocked for this member.
create or replace function public.save_avatar(look jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  clean jsonb := '{}'::jsonb;
  k text; v jsonb; it public.avatar_items;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in to save your avatar.'; end if;
  if look is null or jsonb_typeof(look) <> 'object' or length(look::text) > 2000 then
    raise exception 'bad_look' using errcode = 'P0001', hint = 'That avatar couldn''t be read.';
  end if;
  for k, v in select * from jsonb_each(look) loop
    if jsonb_typeof(v) = 'null' then continue; end if;
    if k in ('skin', 'hairColor') then
      if v::text !~ '^[0-9]{1,2}$' then raise exception 'bad_look' using errcode = 'P0001', hint = 'That avatar couldn''t be read.'; end if;
      clean := clean || jsonb_build_object(k, v);
    elsif k in ('hair', 'eyes', 'mouth', 'facial', 'extra') then
      if jsonb_typeof(v) <> 'string' or v #>> '{}' !~ '^[a-z0-9]{1,16}$' then raise exception 'bad_look' using errcode = 'P0001', hint = 'That avatar couldn''t be read.'; end if;
      clean := clean || jsonb_build_object(k, v);
    elsif k in ('hat', 'eyewear', 'neck', 'top', 'bottom', 'shoes', 'hand', 'back', 'pet', 'scene') then
      select * into it from public.avatar_items i where i.slot = k and i.id = v #>> '{}';
      if it.id is null then raise exception 'unknown_item' using errcode = 'P0001', hint = 'One of those items doesn''t exist. Refresh the page and try again.'; end if;
      if not public.avatar_can_wear(me, it) then raise exception 'locked' using errcode = 'P0001', hint = format('%s isn''t unlocked yet.', it.name); end if;
      clean := clean || jsonb_build_object(k, v);
    end if;
  end loop;
  insert into public.member_avatars (user_id, look) values (me, clean)
  on conflict (user_id) do update set look = excluded.look, updated_at = now();
  return clean;
end $$;
revoke execute on function public.save_avatar(jsonb) from public, anon;
grant execute on function public.save_avatar(jsonb) to authenticated;

-- Buys an item for good. Monthly gift Coins are spent before Coins received from other members.
create or replace function public.buy_avatar_item(p_slot text, p_item text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  it public.avatar_items;
  g int; e int; from_gift int;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in to buy items.'; end if;
  select * into it from public.avatar_items where slot = p_slot and id = p_item;
  if it.id is null or it.unlock <> 'coins' then raise exception 'not_for_sale' using errcode = 'P0001', hint = 'That item isn''t sold for Coins.'; end if;
  perform public.coin_grant_stipend(me);
  perform pg_advisory_xact_lock(hashtext('folio-coins:' || me::text));
  if exists (select 1 from public.avatar_owned where user_id = me and slot = it.slot and item = it.id) then
    raise exception 'owned' using errcode = 'P0001', hint = 'You already own that.';
  end if;
  select b.gift, b.earned into g, e from public.coin_balances(me) b;
  g := greatest(g, 0); e := greatest(e, 0);
  if g + e < it.need then
    raise exception 'balance' using errcode = 'P0001', hint = format('%s costs %s Coins. You have %s.', it.name, it.need, g + e);
  end if;
  from_gift := least(g, it.need);
  insert into public.avatar_owned (user_id, slot, item, price) values (me, it.slot, it.id, it.need);
  if from_gift > 0 then
    insert into public.coin_ledger (user_id, bucket, kind, amount, ref) values (me, 'gift', 'item', -from_gift, it.slot || ':' || it.id);
  end if;
  if it.need > from_gift then
    insert into public.coin_ledger (user_id, bucket, kind, amount, ref) values (me, 'earned', 'item', -(it.need - from_gift), it.slot || ':' || it.id);
  end if;
  return jsonb_build_object('item', it.slot || ':' || it.id, 'coins', g + e - it.need);
end $$;
revoke execute on function public.buy_avatar_item(text, text) from public, anon;
grant execute on function public.buy_avatar_item(text, text) to authenticated;
