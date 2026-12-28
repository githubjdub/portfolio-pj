// Foo as seen on the first page, on pages with nothing to show yet, in the weekly recap email and as the guide of the tours. avatar/build.mjs draws
// each one once, on a clear background, into avatar/poses/<name>.webp ("node avatar/build.mjs pictures poses" redraws all of them, "pictures guide" one).
export const POSE_YAW = -.3;
const GUIDE = { mouth: 'smile', top: 'polo_emerald', bottom: 'pants_khaki', hat: 'bucket_sand' };   // turned to its left, where the speech bubble is
export const POSES = {
  hello: { size: 1040, look: { top: 'knit_cream', bottom: 'jeans_blue', hand: 'balloon_red', pet: 'pet_cat_orange' } },
  garden: { look: { top: 'overalls_denim', bottom: 'jeans_blue', hat: 'straw_sun', hand: 'watering_mint' } },
  quiet: { look: { eyes: 'sleepy', top: 'pj_stars', bottom: 'pjs_stars', shoes: 'slipper_bunny', hat: 'catnap_orange', hand: 'cocoa' } },
  friends: { look: { eyes: 'happy', top: 'stripe_navy', neck: 'bandana_red', hand: 'balloon_heart', pet: 'pet_pup' } },
  look: { look: { top: 'hoodie_emerald', bottom: 'pants_khaki', shoes: 'boot_tan', hat: 'bucket_sand', hand: 'binoculars', back: 'pack_sun' } },
  read: { look: { top: 'cardigan_grey', bottom: 'pants_khaki', shoes: 'slipper_bear', hand: 'newspaper', eyewear: 'round_gold' } },
  trophy: { look: { eyes: 'happy', top: 'tee_emerald', bottom: 'shorts_sport', hat: 'band_retro', hand: 'trophy_gold', neck: 'medal_gold' } },
  teddy: { look: { eyes: 'dot', top: 'pj_plaid', bottom: 'pjs_plaid', shoes: 'slipper_bunny', hand: 'teddy', back: 'blanket_oat' } },
  crystal: { look: { top: 'robe_royal', hat: 'wizard_midnight', hand: 'crystal_ball' } },
  guide: { yaw: .2, look: { ...GUIDE, hand: 'flag_emerald' } },
  ask: { yaw: .2, look: { ...GUIDE, hand: 'typing_bubble' } },
  cheer: { yaw: .2, look: { ...GUIDE, eyes: 'happy', mouth: 'grin', hand: 'party_popper' } }
};
