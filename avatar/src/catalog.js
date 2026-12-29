// Every item a Foo can wear, in one place. The site, the picture builder and the database migration all read this file.
// Row: [id, name, unlock, look]. Unlock: f free · p Pro · c100 = 100 lifetime Cred · $300 = 300 Coins · b:whale:2 = Whale Tracker badge, level 2 · s:winter = free to get during that season, then kept.
// Free and Pro items are simply there. Cred, badge and seasonal items are collected once from their own page, and stay yours.
// Ids are saved in members' avatars: rename an item freely, but never reuse or delete an id.
export const SKINS = [
  { name: 'Porcelain', c: '#f4f5f7', lip: '#14171c' }, { name: 'Onyx', c: '#1b1e24', ink: '#f4f5f7' },
  { name: 'Shell', c: '#ffe1cc' }, { name: 'Peach', c: '#f6c7a4' }, { name: 'Honey', c: '#e0a47a' }, { name: 'Amber', c: '#bd7c52' }, { name: 'Umber', c: '#8a5438' }, { name: 'Cocoa', c: '#5c3626' },
  { name: 'Mint', c: '#9fe3c4' }, { name: 'Sky', c: '#a9cdf7' }, { name: 'Lilac', c: '#cbb8f5' }, { name: 'Rose', c: '#f7b6cc' }, { name: 'Butter', c: '#f5dd8f' }, { name: 'Slate', c: '#8d97a6' }
];
export const HAIR_COLORS = ['#25211f', '#4a2f22', '#7d4a2a', '#b5713a', '#dfb25f', '#c4c0ba', '#f3efe8', '#b83a2e', '#e889ad', '#7d6be0', '#3f8fe0', '#12a071', '#8c3d22'];
// Faces and hair are never locked.
export const FACE_OPTIONS = {
  hair: ['none', 'buzz', 'crop', 'sidepart', 'swoop', 'quiff', 'spiky', 'mohawk', 'mullet', 'bangs', 'bob', 'long', 'wavy', 'curls', 'afro', 'locs', 'bun', 'halfup', 'ponytail', 'pigtails', 'braids', 'middle', 'sidewave', 'updo', 'highpony', 'sidebob', 'lowpony', 'brushup', 'tousled'],
  eyes: ['classic', 'bright', 'dot', 'lashes', 'happy', 'sleepy', 'wink', 'focused', 'curious', 'star', 'heart', 'dollar'],
  mouth: ['none', 'smile', 'blank', 'grin', 'calm', 'smirk', 'cat', 'o', 'tongue', 'flat'],
  facial: ['none', 'stubble', 'mustache', 'goatee', 'beard', 'sage'],
  extra: ['none', 'blush', 'freckles']
};
export const SLOTS = [
  { id: 'hat', name: 'Headwear' }, { id: 'eyewear', name: 'Eyewear' }, { id: 'neck', name: 'Neckwear' }, { id: 'top', name: 'Tops', required: true }, { id: 'bottom', name: 'Bottoms', required: true },
  { id: 'shoes', name: 'Shoes', required: true }, { id: 'hand', name: 'In hand' }, { id: 'back', name: 'On the back' }, { id: 'pet', name: 'Companions' }, { id: 'scene', name: 'Scenes', required: true }
];

const INK = '#1b1e24', SNOW = '#f4f5f7', EM = '#10b981', DEEP = '#065f46', NAVY = '#1f2f55', SKY = '#4aa8f0', RED = '#e2435b', GOLD = '#f5b730', PINK = '#f58fb4', VIO = '#8b6cf0', SAND = '#dcc3a0', BRN = '#6b4226', GRY = '#9aa3b0', CREAM = '#f1e8d8', ORG = '#f28a35', TEAL = '#1aa5a5';

const RAW = {
  hat: {
    beanie: [['beanie_ink', 'Ink beanie', 'f', { a: INK }], ['beanie_snow', 'Snow beanie', 'f', { a: SNOW }], ['beanie_emerald', 'Emerald beanie', 'f', { a: EM }]],
    pom: [['pom_navy', 'Navy pom-pom beanie', 'f', { a: NAVY, b: SNOW }], ['pom_rose', 'Rose pom-pom beanie', 'c10', { a: PINK, b: SNOW }]],
    cap: [['cap_ink', 'Ink cap', 'f', { a: INK }], ['cap_snow', 'Snow cap', 'f', { a: SNOW, b: INK }], ['cap_dca', 'DCA cap', 'f', { a: NAVY, t: 'DCA' }], ['cap_long', 'LONG cap', 'c25', { a: EM, b: DEEP, t: 'LONG' }], ['cap_10k', '10-K cap', 'b:filing_nerd', { a: SNOW, b: NAVY, t: '10-K', c: NAVY }], ['cap_foo', 'FOO cap', 'f', { a: RED, t: 'FOO' }]],
    backcap: [['backcap_ink', 'Backwards cap', 'f', { a: INK, b: EM }], ['backcap_sky', 'Sky backwards cap', 'f', { a: SKY, b: SNOW }], ['backcap_leather', 'Leather backwards cap', 'c50', { a: BRN, f: 'leather' }]],
    visor: [['visor_green', "Dealer's visor", 'c75', { a: '#1fbf7a' }]],
    bucket: [['bucket_sand', 'Sand bucket hat', 'f', { a: SAND }], ['bucket_ink', 'Ink bucket hat', 'f', { a: INK }], ['bucket_lilac', 'Lilac bucket hat', 'p', { a: '#c3b0f4' }]],
    beret: [['beret_red', 'Red beret', 'f', { a: '#c4304a' }], ['beret_ink', 'Ink beret', 'c10', { a: INK }]],
    tophat: [['tophat_classic', 'Top hat', 'c200', { a: '#15181d', b: '#c4304a' }], ['tophat_emerald', 'Emerald band top hat', 'c300', { a: '#15181d', b: EM }], ['tophat_gold', 'Solid gold top hat', '$1500', { a: GOLD, f: 'gold', b: '#15181d' }]],
    bowler: [['bowler_ink', 'Bowler hat', 'c100', { a: '#1f2228', b: '#3a3f49' }]],
    fedora: [['fedora_grey', 'Gray fedora', 'c50', { a: '#7d8694', b: INK }], ['fedora_sand', 'Sand fedora', 'p', { a: SAND, b: BRN }], ['fedora_ink', 'Midnight fedora', 'b:insider:2', { a: '#20242c', b: RED }]],
    cowboy: [['cowboy_tan', 'Cowboy hat', 'c100', { a: '#a9713f', b: BRN }], ['cowboy_ink', 'Black cowboy hat', 'p', { a: '#22252b', b: '#e8e3d8' }], ['cowboy_pink', 'Disco cowboy hat', '$400', { a: '#ff79b0', b: '#ffffff', f: 'mirror' }]],
    straw: [['straw_sun', 'Sun hat', 'f', { a: '#e8c987', b: EM }]],
    crown: [['crown_gold', 'Gold crown', 'c1000', {}], ['crown_silver', 'Silver crown', 'c500', { f: 'silver', d: NAVY }], ['crown_rose', 'Rose gold crown', 'p', { f: 'rose', d: '#7c3049', b: '#ffffff' }], ['crown_holo', 'Prism crown', '$2500', { a: '#cfd8ff', f: 'holo', d: '#4b3a8f' }]],
    tiara: [['tiara_ice', 'Ice tiara', 'p', {}], ['tiara_ruby', 'Ruby tiara', '$600', { f: 'gold', b: '#ff5b78' }]],
    laurel: [['laurel_green', 'Laurel wreath', 'b:clean_books', { a: '#4fa663' }], ['laurel_gold', 'Gold laurel wreath', 'b:clean_books:3', { a: GOLD, f: 'gold' }]],
    halo: [['halo_gold', 'Halo', 'b:clean_books:2', { a: '#ffd95e' }], ['halo_ice', 'Ice halo', 'p', { a: '#8fe6ff' }]],
    horns: [['horns_bull', 'Bull horns', 'p', { a: '#f4ead8' }], ['horns_ember', 'Ember horns', '$500', { a: '#d92f3f', b: '#5c1420' }]],
    bow: [['bow_red', 'Red hair bow', 'f', { a: RED }], ['bow_pink', 'Pink hair bow', 'f', { a: PINK }], ['bow_ink', 'Ink hair bow', 'f', { a: INK }], ['bow_gingham', 'Gingham bow', 'c25', { a: PINK, b: '#ffffff', t: 'checks' }], ['bow_dots', 'Polka dot bow', '$150', { a: NAVY, b: '#ffffff', t: 'dots' }]],
    bearears: [['ears_bear', 'Bear ears', 'p', { a: '#7d4f30', b: '#4b2f1c', c: '#e3b98f' }], ['ears_panda', 'Panda ears', 'p', { a: INK, b: SNOW, c: '#555b66' }]],
    catears: [['ears_cat', 'Cat ears', 'f', { a: INK, b: INK, c: PINK }], ['ears_fox', 'Fox ears', 'p', { a: '#e8763a', b: '#5b2d16', c: '#fff1e2' }]],
    bunny: [['ears_bunny', 'Bunny ears', 'c50', { a: '#ffffff', b: '#ffffff', c: PINK }]],
    party: [['party_emerald', 'Party hat', 'b:founding', { a: EM, b: '#ffffff', c: GOLD }], ['party_violet', 'Violet party hat', 'c10', { a: VIO, b: '#ffd95e', c: PINK }]],
    wizard: [['wizard_midnight', 'Wizard hat', 'c250', { a: '#2b2f77', b: GOLD }], ['wizard_emerald', 'Emerald wizard hat', 'p', { a: DEEP, b: GOLD }]],
    propeller: [['propeller', 'Propeller cap', '$250', {}]],
    headphones: [['cans_ink', 'Studio headphones', 'f', { a: INK, b: '#3a3f49', c: EM, g: 'gloss' }], ['cans_snow', 'White headphones', 'c25', { a: SNOW, b: '#c9ced6' }], ['cans_rose', 'Rose headphones', 'p', { a: PINK, b: '#ffffff', c: '#ffffff', g: 'gloss' }], ['cans_gold', 'Gold headphones', '$900', { a: GOLD, f: 'gold', b: INK, c: INK, g: 'gloss' }]],
    earmuffs: [['earmuffs', 'Cozy earmuffs', 's:winter', { a: '#fff4e8', b: '#c9a27e' }]],
    headband: [['band_retro', 'Retro headband', 'f', { a: '#ffffff', b: RED }], ['band_ink', 'Ink headband', 'f', { a: INK, b: EM }]],
    headlamp: [['headlamp', 'Headlamp', 'b:explorer', { a: '#1f7a5c', b: '#ffb938', c: INK, d: '#fff4df' }]],
    hardhat: [['hardhat_yellow', 'Hard hat', 'b:bug_hunter', { a: '#ffc21f' }], ['hardhat_white', "Foreman's hard hat", 'c200', { a: '#f8fafc' }]],
    grad: [['grad', 'Graduation cap', 'b:full_house', { a: '#1c1f27', b: GOLD }]],
    chef: [['chef', "Chef's hat", 'c100', { a: '#ffffff' }]],
    santa: [['santa', 'Holiday hat', '$150', { a: '#d92b3c' }]],
    space: [['helmet_white', 'Space helmet', 'p', { a: '#f8fafc', b: ORG }], ['helmet_ink', 'Dark matter helmet', '$800', { a: '#22262e', b: EM }]],
    viking: [['viking', 'Viking helmet', 'c300', { a: GOLD }]],
    knight: [['knight', 'Knight helmet', 'p', { b: RED }]],
    scarfwrap: [['headscarf_sage', 'Sage headscarf', 'f', { a: '#8fae97' }], ['headscarf_ink', 'Ink headscarf', 'f', { a: '#2a2e36' }], ['headscarf_rose', 'Rose headscarf', 'f', { a: '#d9a0a8' }]],
    turban: [['turban_navy', 'Navy turban', 'f', { a: '#28407c' }], ['turban_saffron', 'Saffron turban', 'f', { a: '#ee9a2f' }]],
    flowers: [['flowers_spring', 'Flower crown', 'c25', { a: PINK, b: '#ffffff', c: '#a78bfa' }], ['flowers_sun', 'Sunny flower crown', 'c75', { a: ORG, b: '#ffe08a', c: RED }]],
    sprout: [['sprout', 'Little sprout', 'b:skin', {}]],
    candle: [['candle_green', 'Green candle', 'c50', { a: EM }]],
    rocket: [['rocket_hat', 'Rocket topper', '$350', { b: EM }]],
    coins: [['coin_stack', 'Coin stack', 'b:dividends', {}]],
    bulb: [['bulb', 'Bright idea', 'b:trendsetter', {}]],
    cloud: [['raincloud', 'Rain cloud', 'c100', {}]],
    donut: [['donut_hat', 'Donut hat', '$200', {}]],
    mushroom: [['mushroom_red', 'Toadstool cap', '$300', { a: '#dd3b45' }], ['mushroom_violet', 'Twilight toadstool', 'p', { a: '#7d5fe0' }]],
    pirate: [['pirate', 'Pirate hat', '$450', { a: '#1f2229' }]],
    frog: [['hood_frog', 'Frog hood', 'p', { a: '#5dbb63' }]],
    dino: [['hood_dino', 'Dino hood', '$400', { a: '#3fae8a', b: ORG }]],
    shark: [['hood_shark', 'Shark hood', '$400', { a: '#6d8aa8' }]],
    antlers: [['antlers', 'Antlers', 'p', { a: '#9b6b43', b: BRN }]],
    ufo: [['ufo', 'Pocket UFO', 'p', {}]],
    crystal: [['crystal_aurora', 'Crystal crown', 'p', { a: '#7ff0c8', b: '#8fb8ff', c: '#d0a8ff' }]],
    ticker: [['ticker_ring', 'Live ticker ring', 'p', { t: 'AAPL+1.2 NVDA+3.4 TSLA-2.1 SPY+0.4 MSFT+0.9 AMD-1.7 JPM+0.6 XOM-0.3' }]],
    pumpkin: [['pumpkin', 'Pumpkin', '$150', {}]],
    nest: [['nest_egg', 'Nest egg', '$800', {}]], pancakes: [['short_stack', 'Short stack', '$400', {}]], strawberry: [['beanie_strawberry', 'Strawberry beanie', '$250', { a: '#ee4056', b: '#d8304a' }]],
    catnap: [['catnap_orange', 'Cat nap', '$600', { a: '#f2a24f', b: '#fff3e0', c: '#d97e2e' }], ['catnap_gray', 'Gray cat nap', '$600', { a: '#a3aab8', b: '#f5f6fa', c: '#747d90' }]],
    clockhat: [['midnight_hat', 'Midnight top hat', 's:newyear', { a: '#232a63' }]], heartband: [['heart_band', 'Heart headband', 's:valentine', { a: '#f0476b', b: '#f7a3b9' }]], luckyhat: [['lucky_hat', 'Lucky green hat', 's:patrick', { a: '#1f9a58' }]],
    tricorn: [['tricorn', "Broker's tricorn", 's:market', { a: '#2a2f3d' }]], sunflower: [['sunflower', 'Sunflower', 's:summer', { a: '#ffc526', b: '#7a4a2a' }]], starhat: [['star_hat', 'Star-spangled top hat', 's:july', { a: '#2a4ea0', b: '#e0454f' }]],
    leafcrown: [['leaf_crown', 'Autumn leaf crown', 's:thanks', { a: '#e2762b', b: '#efb13a', c: '#b83a2e' }]]
  },
  eyewear: {
    round: [['round_ink', 'Round glasses', 'f', { a: INK }], ['round_gold', 'Gold round glasses', 'c25', { a: GOLD, f: 'gold' }], ['round_red', 'Red round glasses', 'f', { a: RED }]],
    square: [['square_ink', 'Square glasses', 'f', { a: INK }], ['square_tort', 'Tortoiseshell glasses', 'f', { a: '#7a4a28' }], ['square_clear', 'Clear frame glasses', 'c25', { a: '#dfe8f2', f: 'tint' }]],
    bold: [['bold_ink', 'Bold black glasses', 'f', { a: INK }]],
    shades: [['shades_ink', 'Sunglasses', 'f', { a: INK, l: '#15181d', lo: .93 }], ['shades_snow', 'White sunglasses', 'f', { a: SNOW, l: '#20242c', lo: .9 }], ['shades_emerald', 'Emerald sunglasses', 'c50', { a: DEEP, l: '#0ea271' }], ['shades_rose', 'Rose sunglasses', 'p', { a: PINK, l: '#e2557f' }]],
    aviator: [['aviator_gold', 'Aviators', 'c75', { a: GOLD, f: 'gold', l: '#3a3021', lo: .88 }], ['aviator_silver', 'Silver aviators', 'p', { a: GRY, f: 'silver', l: '#33445e', lo: .86 }], ['aviator_sunset', 'Sunset aviators', 'p', { a: GOLD, f: 'gold', l: '#ff7fa8', l2: '#ff8a2e' }]],
    cateye: [['cateye_ink', 'Cat-eye glasses', 'f', { a: INK }], ['cateye_ruby', 'Ruby cat-eye glasses', 'c50', { a: '#c4304a', l: '#5b1626' }]],
    heart: [['hearts_red', 'Heart glasses', 'c75', { a: RED, l: '#c02643' }], ['hearts_pink', 'Pink heart glasses', '$200', { a: PINK, l: '#ff7fa9' }]],
    star: [['stars_gold', 'Star glasses', 'p', { a: GOLD, f: 'gold', l: '#8a5b12' }], ['stars_violet', 'Violet star glasses', '$200', { a: VIO, l: '#5a3fc4' }]],
    half: [['reading_gold', 'Reading glasses', 'b:filing_nerd:2', { a: GOLD, f: 'gold' }], ['reading_ink', 'Ink reading glasses', '$100', { a: INK }], ['reading_navy', 'Navy reading glasses', 'b:look_back', { a: '#23407a' }]],
    candles: [['candles_green', 'Green candle glasses', 'c100', { a: EM, b: EM }], ['candles_mixed', 'Mixed candle glasses', 'c50', { a: EM, b: '#ef4463' }]],
    monocle: [['monocle_gold', 'Monocle', 'b:filing_nerd:3', {}], ['monocle_silver', 'Silver monocle', 'c200', { f: 'silver' }]],
    terminal: [['terminal_amber', 'Terminal visor', 'p', { a: '#ffb02e' }], ['terminal_green', 'Green terminal visor', 'p', { a: '#3ff0a8' }], ['terminal_ice', 'Ice terminal visor', '$700', { a: '#7fd8ff' }]],
    goggles: [['goggles_prism', 'Prism ski goggles', 'p', { a: SNOW, b: INK, l: '#b7c8ff' }], ['goggles_ember', 'Ember ski goggles', '$300', { a: INK, l: '#ff7a3d', lf: 'gloss' }]],
    vr: [['vr_white', 'VR headset', 'p', { a: '#f4f6f9', b: '#38e0a0' }], ['vr_ink', 'Dark VR headset', '$600', { a: '#22262e', b: '#5cc8f2' }]],
    threeD: [['glasses_3d', '3D glasses', 'c50', {}]],
    lasers: [['lasers_red', 'Laser eyes', '$500', { a: '#ff2d3f' }], ['lasers_green', 'Emerald laser eyes', '$1000', { a: '#1ff0a0' }]],
    patch: [['eyepatch', 'Eye patch', 'c75', { a: '#1f2229' }]],
    pixel: [['pixel_shades', 'Pixel shades', '$300', {}]],
    sleepmask: [['sleepmask', 'Sleep mask', 'c25', { a: '#5a6fc0', b: '#ffffff' }]],
    bandit: [['bandit_ink', 'Bandit mask', 'c100', { a: '#1f2229' }], ['bandit_gold', 'Gold bandit mask', '$800', { a: GOLD, f: 'gold' }]],
    disguise: [['disguise', 'Master of disguise', 'b:insider', {}]],
    snorkel: [['snorkel', 'Snorkel', '$250', { a: SKY, b: ORG }]]
  },
  neck: {
    scarf: [['scarf_red', 'Red scarf', 'f', { a: '#c4304a' }], ['scarf_ink', 'Ink scarf', 'f', { a: INK }], ['scarf_striped', 'Striped scarf', 'c10', { a: EM, b: SNOW }], ['scarf_varsity', 'Varsity scarf', 'c25', { a: NAVY, b: GOLD }]],
    bowtie: [['bowtie_ink', 'Bow tie', 'f', { a: INK }], ['bowtie_red', 'Red bow tie', 'f', { a: RED }], ['bowtie_emerald', 'Emerald bow tie', 'c25', { a: EM }]],
    chain: [['chain_fine', 'Fine gold chain', 'c50', { f: 'gold', r: .011 }], ['chain_gold', 'Gold link chain', 'c250', { f: 'gold', r: .034 }], ['chain_silver', 'Silver link chain', 'p', { f: 'silver', r: .034 }], ['chain_foo', 'Folio medallion', 'p', { f: 'gold', r: .028, i: 'bars' }]],
    gem: [['gem_emerald', 'Emerald pendant', 'p', { a: '#17d18f' }], ['gem_sapphire', 'Sapphire pendant', '$600', { a: '#4c86ff', f: 'silver' }], ['gem_diamond', 'Diamond pendant', 'b:diamond:3', { a: '#e4f6ff', f: 'silver' }]],
    pearls: [['pearls', 'Pearls', 'c100', { a: '#fbf4ea' }]],
    medal: [['medal_gold', 'Gold medal', 'b:trendsetter:3', { a: RED, f: 'gold' }], ['medal_silver', 'Silver medal', 'b:trendsetter:2', { a: SKY, f: 'silver' }], ['medal_bronze', 'Bronze medal', 'c75', { a: EM, f: 'bronze' }]],
    rosette: [['blue_ribbon', 'Blue ribbon', 'b:hometown', { a: '#2b62d9', b: '#eef4ff' }]],
    bandana: [['bandana_red', 'Red bandana', 'f', { a: '#c4304a', b: '#ffffff' }], ['bandana_navy', 'Navy bandana', 'f', { a: NAVY, b: '#ffffff' }]],
    silk: [['silk_deco', 'Patterned silk scarf', 'c75', { a: '#f3e9d6', b: '#b3262e', c: '#1f5c46' }]],
    lanyard: [['lanyard_press', 'Press pass', 'b:capitol', { a: RED, t: 'PRESS' }], ['lanyard_vip', 'VIP pass', 'p', { a: GOLD, t: 'VIP' }]],
    lei: [['lei', 'Flower garland', 'c50', { a: PINK, b: ORG }]],
    ruff: [['ruff', 'Grand ruff', '$250', { a: '#ffffff' }]],
    bell: [['bell_collar', 'Bell collar', 'c25', { a: RED }]],
    cans: [['neck_cans', 'Resting headphones', 'c50', { a: INK, b: EM }]],
    marigolds: [['marigolds', 'Marigold garland', 's:diwali', {}]]
  },
  top: {
    blank: [['blank_ink', 'Standard ink', 'f', { a: INK, b: '#ffffff' }], ['blank_snow', 'Standard snow', 'f', { a: SNOW, b: INK }], ['blank_emerald', 'Standard emerald', 'f', { a: EM, b: '#ffffff' }], ['blank_rose', 'Standard rose', 'f', { a: PINK, b: '#ffffff' }], ['blank_sky', 'Standard sky', 'f', { a: SKY, b: '#ffffff' }]],
    tee: [['tee_white', 'White tee', 'f', { a: '#ffffff' }], ['tee_ink', 'Ink tee', 'f', { a: INK }], ['tee_emerald', 'Emerald tee', 'f', { a: EM }], ['tee_smile', 'Smile tee', 'f', { a: '#ffffff', i: 'smile', b: GOLD, c: INK }], ['tee_candles', 'Candlestick tee', 'c10', { a: INK, i: 'candles', b: '#34d399' }], ['tee_line', 'Up and right tee', 'c10', { a: SNOW, i: 'line', b: EM }], ['tee_moon', 'To the moon tee', '$100', { a: NAVY, i: 'moon', b: '#ffe08a', c: '#ffffff' }], ['tee_hodl', 'HOLD tee', 'b:diamond', { a: '#ffffff', t: 'HOLD' }], ['tee_buydip', 'Buy the dip tee', 'c25', { a: RED, t: 'BUY THE\nDIP' }], ['tee_heart', 'Heart tee', 'f', { a: PINK, i: 'heart', b: '#ffffff' }]],
    stripe: [['stripe_navy', 'Sailor stripes', 'f', { a: '#ffffff', b: NAVY }], ['stripe_emerald', 'Emerald stripes', 'f', { a: CREAM, b: EM }]],
    sweater: [['knit_cream', 'Cream knit', 'f', { a: CREAM, k: true }], ['knit_forest', 'Forest knit', 'c10', { a: '#2f6b4f' }]],
    holiday: [['knit_holiday', 'Holiday knit', '$150', {}]],
    hoodie: [['hoodie_grey', 'Gray hoodie', 'f', { a: '#aab1bc' }], ['hoodie_ink', 'Ink hoodie', 'f', { a: '#262a32' }], ['hoodie_emerald', 'Emerald hoodie', 'c25', { a: EM }], ['hoodie_lilac', 'Lilac hoodie', 'p', { a: '#bda8f2' }], ['hoodie_foo', 'Folio crew hoodie', 'p', { a: DEEP, i: 'bars', b: '#a7f3d0' }]],
    polo: [['polo_white', 'White polo', 'f', { a: '#ffffff', b: NAVY }], ['polo_emerald', 'Club polo', 'c25', { a: '#17805a', b: '#ffffff' }]],
    oxford: [['oxford_white', 'White button-down', 'f', { a: '#ffffff', b: '#cbd5e1' }], ['oxford_blue', 'Blue button-down', 'f', { a: '#a9c8f2' }], ['oxford_striped', 'Striped button-down', 'c25', { a: '#ffffff', p: '#7da7e8' }]],
    vest: [['vest_grey', 'Finance vest', 'c50', { a: '#5a6472' }], ['vest_navy', 'Navy finance vest', 'c75', { a: NAVY, b: '#cfe0f7' }], ['vest_emerald', 'Emerald finance vest', 'p', { a: DEEP, b: '#ffffff' }]],
    suit: [['suit_navy', 'Navy suit', 'c100', { a: '#22335c', b: RED }], ['suit_charcoal', 'Charcoal suit', 'c100', { a: '#3a4049', b: SKY }], ['suit_pinstripe', 'Pinstripe suit', 'c250', { a: '#20242e', b: '#c4304a', p: 'pin', c: '#ffffff' }], ['suit_executive', 'Executive suit', 'p', { a: '#14171d', b: EM, c: EM }], ['suit_check', 'Checked suit', 'p', { a: '#7a6a55', b: DEEP, p: 'check' }], ['suit_gold', 'Gold suit', '$2000', { a: GOLD, b: INK, f: 'gold' }]],
    blazer: [['blazer_grey', 'Gray blazer', 'f', { a: '#8b929c', b: '#ffffff' }], ['blazer_magenta', 'Magenta blazer', 'c50', { a: '#a3195b', b: '#1b1e24' }], ['blazer_coral', 'Coral blazer', 'c150', { a: '#ef7f73', b: '#1d2026', c: '#4b5058', s: true, e: '#1d2026' }], ['blazer_stripe', 'Striped blazer', 'p', { a: '#f0ebe0', b: '#22335c', p: '#4a4f5c', r: true, d: true, g: '#ffffff' }]],
    shortcoat: [['coat_teal', 'Teal short coat', '$300', { a: '#2f7488', b: '#f1ead2', c: '#b7b58a', d: true }]],
    cardigan: [['cardigan_grey', 'Gray cardigan', 'f', { a: '#8f949c', b: '#ffffff' }]],
    pajama: [['pj_stars', 'Starry pajama top', 'f', { a: '#5f86c9', b: '#cfe0ff', c: '#ffe9a6', t: '#ffffff' }], ['pj_plaid', 'Plaid pajama top', 'c25', { a: '#c23a45', b: '#7d1f2c', c: '#f7e6cf', t: '#fbf3e6', k: true }]],
    tank: [['tank_ruby', 'Ruby sleeveless top', 'c10', { a: '#a8182f' }]],
    tux: [['tux_black', 'Tuxedo', 'c500', { a: '#15181e', b: '#15181e', l: '#2a2e37' }], ['tux_white', 'White tuxedo', 'p', { a: '#f5f2ea', b: '#15181e', l: '#ffffff' }]],
    puffer: [['puffer_ink', 'Ink puffer', 'c50', { a: '#23272f' }], ['puffer_orange', 'Summit puffer', 'p', { a: ORG }], ['puffer_silver', 'Silver puffer', '$500', { a: '#dfe5ee', f: 'satin' }]],
    bomber: [['bomber_olive', 'Olive bomber', 'c50', { a: '#5f6b3d', b: '#2f351f', f: 'soft' }], ['bomber_satin', 'Satin bomber', 'p', { a: '#7d2f4f', b: '#ffd6e2', i: 'candles' }]],
    varsity: [['varsity_emerald', 'Folio varsity jacket', 'c150', { a: DEEP, b: CREAM }], ['varsity_navy', 'Navy varsity jacket', 'p', { a: NAVY, b: GOLD, t: 'A' }]],
    leather: [['leather_black', 'Leather jacket', 'c200', { a: '#1d2026' }], ['leather_brown', 'Brown leather jacket', 'p', { a: '#7a4a2c' }]],
    denim: [['denim_blue', 'Denim jacket', 'c50', { a: '#4b77b3' }]],
    overalls: [['overalls_denim', 'Denim overalls', 'f', { a: '#4b77b3', b: '#ffffff', c: RED }], ['overalls_mustard', 'Mustard overalls', 'c25', { a: '#dba32f', b: '#ffffff', c: NAVY }], ['overalls_wash', 'Light wash overalls', 'f', { a: '#8fb4de', b: '#ffffff', k: true }]],
    coat: [['coat_lab', 'Lab coat', 'b:insider:3', { a: '#f8fafc', b: TEAL, pens: true }], ['coat_trench', 'Trench coat', 'p', { a: '#c9a878', b: BRN, c: '#ffffff', belt: true }]],
    robe: [['robe_royal', 'Velvet robe', '$700', { a: '#6d1f3a', b: GOLD }], ['robe_sage', "Sage's robe", 'b:diamond:2', { a: '#3f5f52', b: '#d9c48f' }]],
    spacesuit: [['spacesuit_white', 'Space suit', 'p', { a: '#f4f6f9', b: ORG }], ['spacesuit_ink', 'Dark matter suit', '$900', { a: '#262b34', b: EM }]],
    armour: [['armour_steel', 'Steel armor', 'p', { f: 'silver' }], ['armour_gold', 'Gold armor', '$3000', { f: 'gold', g: 'silver', b: INK }]],
    hawaii: [['aloha_teal', 'Aloha shirt', '$150', { a: '#17a2a6', b: PINK, c: '#ffd23f' }], ['aloha_red', 'Red aloha shirt', '$200', { a: '#d9414f', b: '#ffd23f', c: '#7fe0c0' }]],
    trader: [['trader_blue', 'Floor trader jacket', 'b:founding:2', { a: '#2f62c9', b: GOLD }], ['trader_red', 'Red floor trader jacket', 'c250', { a: '#c9333f', b: '#ffffff' }]],
    jersey: [['jersey_emerald', 'Number 1 jersey', 'b:founding:3', { a: EM, b: '#ffffff', t: '1' }], ['jersey_100', 'Century jersey', 'c100', { a: INK, b: GOLD, t: '100' }]],
    glowsuit: [['glow_green', 'Circuit suit', 'p', { a: '#12161c', b: '#3ff0a8' }], ['glow_pink', 'Neon circuit suit', '$800', { a: '#170d24', b: '#ff5fa8' }]]
  },
  bottom: {
    pajama: [['pjs_stars', 'Starry pajama bottoms', 'f', { a: '#5f86c9', b: '#cfe0ff', c: '#ffe9a6', t: '#ffffff' }], ['pjs_plaid', 'Plaid pajama bottoms', 'c25', { a: '#c23a45', b: '#7d1f2c', c: '#f7e6cf', t: '#fbf3e6', k: true }]],
    pants: [['pants_ink', 'Standard ink trousers', 'f', { a: INK, f: 'matte' }], ['pants_snow', 'Standard snow trousers', 'f', { a: SNOW, f: 'matte' }], ['pants_khaki', 'Khakis', 'f', { a: '#c8ab7e' }], ['pants_grey', 'Gray trousers', 'f', { a: '#7d8694' }], ['pants_navy', 'Navy suit trousers', 'f', { a: '#22335c' }], ['pants_pin', 'Pinstripe trousers', 'c100', { a: '#20242e', p: '#6b7280' }], ['pants_leather', 'Leather trousers', 'p', { a: '#1d2026', f: 'leather' }], ['pants_gold', 'Gold trousers', '$1200', { a: GOLD, f: 'gold' }]],
    jeans: [['jeans_blue', 'Blue jeans', 'f', { a: '#41689f' }], ['jeans_black', 'Black jeans', 'f', { a: '#2b2f38' }]],
    chained: [['pants_chain', 'Pinstripe trousers and chain', 'c25', { a: '#2b2329', p: '#5a4a53' }]],
    joggers: [['joggers_grey', 'Gray joggers', 'f', { a: '#aab1bc' }], ['joggers_track', 'Track joggers', 'c25', { a: '#23272f', b: EM }]],
    shorts: [['shorts_khaki', 'Khaki shorts', 'f', { a: '#c8ab7e' }], ['shorts_sport', 'Sport shorts', 'c10', { a: RED, b: '#ffffff' }], ['shorts_denim', 'Denim shorts', 'f', { a: '#5a86c0', b: '#a9c6ea' }]],
    skirt: [['skirt_ink', 'Pleated skirt', 'f', { a: INK }], ['skirt_tennis', 'Tennis skirt', 'f', { a: '#ffffff', b: EM }]],
    plate: [['legs_steel', 'Steel greaves', 'p', { f: 'silver' }]]
  },
  shoes: {
    sneaker: [['sneaker_white', 'White sneakers', 'f', { a: '#ffffff', b: INK, d: INK }], ['sneaker_ink', 'Ink sneakers', 'f', { a: INK }], ['sneaker_emerald', 'Emerald sneakers', 'f', { a: EM, c: '#ffffff' }], ['sneaker_red', 'Red runners', 'f', { a: RED, c: '#ffffff' }], ['sneaker_retro', 'Retro runners', 'c25', { a: '#f1e8d8', b: '#c98b4b', c: ORG, d: ORG }], ['sneaker_gold', 'Gold sneakers', '$700', { a: GOLD, f: 'gold' }], ['sneaker_glow', 'Glow sole sneakers', 'p', { a: '#15181e', b: '#3ff0a8', g: 'glow', d: '#3ff0a8' }], ['sneaker_holo', 'Prism sneakers', '$600', { a: '#cfd8ff', f: 'holo' }]],
    hightop: [['hightop_ink', 'Black high-tops', 'f', { a: INK }], ['hightop_red', 'Red high-tops', 'c10', { a: '#d1344b' }], ['hightop_mustard', 'Mustard high-tops', 'c25', { a: '#dba32f' }]],
    loafer: [['loafer_brown', 'Brown loafers', 'c50', { a: '#6b3f22' }], ['loafer_black', 'Black loafers', 'f', { a: '#17191f' }], ['loafer_velvet', 'Velvet loafers', 'p', { a: '#6d1f3a', f: 'soft' }]],
    boot: [['boot_tan', 'Work boots', 'c50', { a: '#b98146' }], ['boot_ink', 'Black boots', 'f', { a: '#1d2026', b: '#111317' }], ['boot_oxblood', 'Oxblood boots', 'c50', { a: '#6b1a24', b: '#1a1214', f: 'gloss' }], ['boot_winter', 'Winter boots', 'p', { a: '#7a5a43', c: '#fff6ea' }]],
    wellie: [['wellie_yellow', 'Rain boots', 'c25', { a: '#ffcb2f', b: '#3a3f49' }]],
    slipper: [['slipper_bunny', 'Bunny slippers', 'c100', { a: '#ffffff', b: PINK, ears: true }], ['slipper_bear', 'Bear slippers', 'p', { a: '#8a5a3a', b: INK }]],
    sandal: [['sandal', 'Slides', 'f', { a: INK, b: EM }]],
    skate: [['skate_retro', 'Roller skates', '$350', { a: '#ffffff', b: SKY, c: PINK }]],
    rocketboot: [['rocket_boots', 'Rocket boots', 'p', { a: RED, b: '#ffa12e' }]]
  },
  hand: {
    coffee: [['coffee_to_go', 'Coffee to go', 'f', { a: '#ffffff', b: '#b98a5a' }], ['coffee_emerald', 'Morning brew', 'f', { a: '#ffffff', b: '#0f8a63', c: DEEP }]],
    cocoa: [['cocoa', 'Hot cocoa', 's:winter', { a: '#c7383f', b: '#ffffff' }]],
    gingerbread: [['gingerbread', 'Gingerbread friend', 's:winter', { a: '#b9713a', b: '#fff7ec', c: '#c7383f' }]],
    candycane: [['candy_cane', 'Candy cane', 's:winter', { a: '#ffffff', b: '#d3273a' }]],
    present: [['present', 'Wrapped present', 's:winter', { a: '#f4efe6', b: '#c7383f' }]],
    kitten: [['kitten_cream', 'Sleepy kitten', 'c25', { a: '#f3dfc3', b: '#fffaf2', c: '#d9b48a' }], ['kitten_grey', 'Sleepy gray kitten', '$150', { a: '#a3a9b5', b: '#ffffff', c: '#7b8290' }]],
    teddy: [['teddy', 'Teddy bear', 'c10', { a: '#b07a4a', b: '#ecd2ac', c: '#c7383f' }]],
    mug: [['mug_line', 'Up and right mug', 'c10', { a: '#ffffff', b: EM }]],
    phone: [['phone', 'Phone', 'f', { a: '#20242c' }]],
    tablet: [['tablet_up', 'Green day tablet', 'c25', { a: '#c9ced6' }]],
    newspaper: [['newspaper', 'Morning paper', 'c50', {}]],
    briefcase: [['briefcase_brown', 'Briefcase', 'c50', { a: '#7a4a28' }], ['briefcase_gold', 'Gold briefcase', '$1000', { a: GOLD, f: 'gold' }]],
    magnifier: [['magnifier', 'Magnifying glass', 'b:whale', { a: BRN }]],
    sign: [['sign_dip', 'Buy the dip sign', 'c25', { a: EM, b: '#ffffff', t: 'BUY THE\nDIP' }], ['sign_long', 'LONG sign', 'c25', { a: '#ffffff', b: EM, t: 'LONG' }], ['sign_gm', 'GM sign', 'f', { a: '#ffe08a', b: INK, t: 'GM' }], ['sign_thesis', 'Read the 10-K sign', 'b:filing_nerd:2', { a: NAVY, b: '#ffffff', t: 'READ THE\n10-K' }]],
    flag: [['flag_emerald', 'Emerald flag', 'c50', { a: EM, b: '#ffffff', p: 'line' }], ['flag_finish', 'Finish line flag', 'c150', { a: '#ffffff', b: INK, p: 'check' }], ['flag_folio', 'Folio flag', 'f', { a: INK, b: '#ffffff', p: 'bars' }]],
    balloon: [['balloon_red', 'Red balloon', 'f', { a: RED }], ['balloon_heart', 'Heart balloon', '$100', { a: PINK, h: true }], ['balloon_foil', 'Foil balloon', 'p', { a: '#cfd8ff', f: 'holo', star: true }]],
    handbag: [['bag_ruby', 'Ruby chain bag', '$200', { a: '#a8182f' }]],
    typing: [['typing_bubble', 'Typing bubble', 'c25', { a: '#ffffff', b: '#8b93a1' }]],
    caution: [['sign_caution', 'Caution sign', 'c10', { a: '#ffc21f', b: '#15181d' }]],
    lollipop: [['lollipop', 'Swirl lollipop', 'c10', { a: '#ff7fa9', b: '#ffffff' }]],
    boba: [['boba', 'Bubble tea', 'c25', { a: '#c99a6b', b: RED }]],
    icecream: [['icecream', 'Ice cream', 'f', { a: '#ffc1d6', b: '#fff6e2' }]],
    pizza: [['pizza', 'Pizza slice', 'c10', {}]],
    popcorn: [['popcorn', 'Popcorn', '$100', {}]],
    trophy: [['trophy_gold', 'Gold trophy', 'c500', { f: 'gold' }], ['trophy_silver', 'Silver trophy', 'c250', { f: 'silver' }]],
    diamond: [['diamond_clear', 'Diamond', 'b:diamond:2', { a: '#dff4ff' }], ['diamond_emerald', 'Giant emerald', 'p', { a: '#17d18f' }]],
    goldbar: [['gold_bars', 'Gold bars', 'c300', { f: 'gold' }]],
    coin: [['coin_folio', 'Folio Coin', '$100', { f: 'gold', i: 'bars' }]],
    moneybag: [['moneybag', 'Money bag', 'b:dividends:2', {}]],
    cash: [['cash_fan', 'Cash fan', 'c200', {}]],
    candlestick: [['stick_green', 'Green candlestick', 'c50', { a: EM }]],
    sword: [['sword', 'Sword', 'p', {}], ['sword_gold', 'Gold sword', '$900', { a: GOLD, f: 'gold', g: 'silver' }]],
    wand: [['wand_star', 'Star wand', 'c100', { a: GOLD, b: '#ffffff' }]],
    shield: [['shield_emerald', 'Risk shield', 'b:diversifier:2', { f: 'silver', a: DEEP, i: 'bars' }]],
    umbrella: [['umbrella_ink', 'Umbrella', 'f', { a: INK, b: BRN }], ['umbrella_prism', 'Prism umbrella', 'p', { a: '#cfd8ff', f: 'holo', b: INK }]],
    guitar: [['guitar_sunburst', 'Guitar', '$450', { a: '#c9632b' }]],
    mic: [['mic', 'Microphone', 'c100', { a: INK, b: EM }]],
    camera: [['camera', 'Camera', 'c75', { a: '#2b2f38' }]],
    binoculars: [['binoculars', 'Binoculars', 'b:capitol:2', { a: '#3f5a3c' }]],
    book: [['book_value', 'Book value', 'b:clean_books', { a: '#23395d', b: GOLD, t: 'BOOK\nVALUE' }]],
    calculator: [['calculator', 'Calculator', 'f', {}]],
    pen: [['pen', 'Fountain pen', 'c25', { a: '#1f2f55' }]],
    key: [['key_gold', 'Gold key', 'c150', { f: 'gold' }]],
    lantern: [['lantern', 'Lantern', 'c150', {}]],
    torch: [['torch', 'Torch', 'c250', {}]],
    toyrocket: [['toy_rocket', 'Toy rocket', 'c100', { b: RED }]],
    megaphone: [['megaphone', 'Megaphone', 'b:trendsetter', { a: RED, b: '#ffffff' }]],
    gavel: [['gavel', 'Gavel', 'b:capitol:3', {}]],
    bell: [['opening_bell', 'Opening bell', 'p', {}]],
    crystalball: [['crystal_ball', 'Crystal ball', '$400', { a: '#b69cff' }]],
    plant: [['desk_plant', 'Desk plant', 'f', { a: '#ffffff' }]],
    moneytree: [['money_tree', 'Money tree', 'b:dividends:3', {}]],
    bouquet: [['bouquet', 'Bouquet', 'c50', { a: PINK, b: '#ffd23f' }]],
    plane: [['paper_plane', 'Paper plane', 'f', { a: '#ffffff' }]],
    globe: [['globe', 'Globe', 'b:diversifier', {}]],
    piggy: [['piggy_hand', 'Piggy bank', 'c75', { a: PINK }]],
    gamepad: [['gamepad', 'Game controller', 'c75', { a: '#f4f6f9' }]],
    hourglass: [['hourglass', 'Hourglass', 'b:skin:2', {}]],
    dumbbell: [['dumbbell', 'Dumbbell', 'c25', { a: '#3a3f49' }]],
    skateboard: [['skateboard', 'Skateboard', '$300', { a: VIO, b: '#ffd23f' }]],
    rainyjar: [['rainy_day', 'Rainy-day jar', '$300', {}]], cookie: [['cookie_blue', 'Blue-chip cookie', '$200', {}]], dumplings: [['dumplings', 'Dumpling basket', '$400', {}]], ramen: [['ramen', 'Big bowl of ramen', '$400', {}]],
    watering: [['watering_mint', 'Watering can', '$250', { a: '#8fe3c4', b: '#4fb894' }]], redenvelope: [['red_envelope', 'Red envelope', 's:lunar', {}]],
    popper: [['party_popper', 'Party popper', 's:newyear', {}]], chocbox: [['choc_box', 'Box of chocolates', 's:valentine', {}]], eggbasket: [['egg_basket', 'Basket of painted eggs', 's:spring', {}]], potgold: [['pot_gold', 'Pot of gold', 's:patrick', {}]], sapling: [['sapling', 'Little sapling', 's:earth', {}]],
    canphone: [['can_phone', 'Tin-can phone', 'b:plus_one', { a: '#e5484d', b: '#fff3df', c: '#d8b88a' }]],
    candlecake: [['candle_cake', 'Candlestick cupcake', 's:market', {}]], watermelon: [['watermelon', 'Watermelon slice', 's:summer', {}]], sparkler: [['sparkler', 'Sparkler', 's:july', {}]], caramelapple: [['caramel_apple', 'Caramel apple', 's:fall', {}]], mooncake: [['mooncake', 'Mooncake', 's:moon', {}]],
    candybucket: [['candy_bucket', 'Candy bucket', 's:halloween', {}]], diya: [['diya', 'Diya lamp', 's:diwali', {}]], pumpkinpie: [['pumpkin_pie', 'Slice of pumpkin pie', 's:thanks', {}]]
  },
  back: {
    backpack: [['pack_emerald', 'Emerald backpack', 'f', { a: EM, b: DEEP }], ['pack_ink', 'Ink backpack', 'f', { a: '#2b2f38', b: '#4b5563' }], ['pack_sun', 'Sunny backpack', 'c25', { a: '#ffcb2f', b: ORG }]],
    jetpack: [['jetpack', 'Jetpack', 'p', { a: '#dfe5ee', b: RED }], ['jetpack_gold', 'Gold jetpack', '$1500', { a: GOLD, f: 'gold', b: INK }]],
    blanket: [['blanket_oat', 'Cozy blanket', 'f', { a: '#ecdcc4', b: '#d8bd97', front: true }], ['blanket_plaid', 'Plaid blanket', 'p', { a: '#b5333f', b: '#2f4a3f', c: '#f3e6cf', k: true, front: true }]],
    cape: [['cape_red', 'Red cape', 'c150', { a: '#c4243c', b: '#8f1a2d' }], ['cape_emerald', 'Emerald cape', 'c300', { a: DEEP, b: EM }], ['cape_royal', 'Royal cape', 'p', { a: '#3d2a7d', b: GOLD }]],
    wings: [['wings_white', 'Angel wings', 'c500', { a: '#ffffff', b: '#e8eef7', k: 1.45 }], ['wings_gold', 'Gold wings', '$2500', { a: GOLD, f: 'gold', k: 1.45 }], ['wings_ink', 'Raven wings', 'p', { a: '#20242c', b: '#343a46', k: 1.45 }]],
    candlewings: [['wings_candle', 'Candlestick wings', 'p', {}]],
    batwings: [['wings_bat', 'Bat wings', '$500', { a: '#3b2450', b: '#1e1230' }]],
    butterfly: [['wings_butterfly', 'Butterfly wings', '$700', { a: '#9cc3ff', b: '#d6a6ff' }]],
    shell: [['turtle_shell', 'Turtle shell', '$250', { a: '#4f9a5b', b: '#c9a45a' }]],
    tail: [['tail_fox', 'Fox tail', 'p', { a: '#e8763a', b: '#ffffff' }]],
    dinotail: [['tail_dino', 'Dino tail', '$300', { a: '#3fae8a', b: ORG }]],
    windup: [['windup_key', 'Wind-up key', 'c200', { f: 'gold' }]],
    surfboard: [['surfboard', 'Surfboard', 'p', { a: '#ffffff', b: SKY, c: ORG }]],
    balloons: [['balloon_bunch', 'Balloon bunch', 'b:full_house:2', {}]],
    scuba: [['scuba_tanks', 'Scuba tanks', 'p', { a: '#ffcb2f', b: INK }]],
    rocketpack: [['rocket_pack', 'Rocket pack', '$800', { b: EM }]],
    banner: [['banner_bull', 'Emerald standard', 'c250', { a: DEEP, b: '#a7f3d0', i: 'line' }]]
  },
  pet: {
    bull: [['pet_bull', 'Bull', 'p', { a: '#8a5634', b: '#f0c3a5', c: '#f4ead8' }], ['pet_bull_gold', 'Golden bull', '$2000', { a: '#f0b52e', b: '#ffe6a8', c: '#ffffff', gold: true }]],
    bear: [['pet_bear', 'Bear', 'p', { a: '#6f4630', b: '#dcb189' }], ['pet_polar', 'Polar bear', 'c300', { a: '#f6f8fb', b: '#ffffff', c: '#8cc4ec' }]],
    panda: [['pet_panda', 'Panda', 'p', {}]],
    cat: [['pet_cat_orange', 'Orange cat', 'f', { a: '#ef9546', b: '#ffffff' }], ['pet_cat_ink', 'Black cat', 'c50', { a: '#24272e', e: '#ffd23f' }]],
    dog: [['pet_pup', 'Golden pup', 'f', { a: '#e0a75a', b: '#f7e2bf' }], ['pet_shiba', 'Shiba', 'p', { a: '#e09448', b: '#fff3df', up: true }]],
    fox: [['pet_fox', 'Fox', 'p', { a: '#e8763a' }]],
    bunny: [['pet_bunny', 'Bunny', 'c50', { a: '#f4efe8' }]],
    owl: [['pet_owl', 'Owl', 'b:insider:2', { a: '#8b6b4d', b: '#ead7b8' }]],
    penguin: [['pet_penguin', 'Penguin', 'p', {}]],
    whale: [['pet_whale', 'Whale', 'b:whale:2', { a: '#4b8fd6' }]],
    shark: [['pet_shark', 'Shark', 'b:whale:3', { a: '#6d8aa8' }]],
    parrot: [['pet_parrot', 'Parrot', 'b:copycat', { a: '#e23b48', b: '#ffd23f', c: '#2f7fe0' }]],
    dragon: [['pet_dragon_green', 'Dragon', 'p', { a: '#37b37e', b: '#f5c84b' }]],
    robot: [['pet_robot', 'Helper bot', 'p', { a: '#eef2f7', b: '#38e0a0' }]],
    ghost: [['pet_ghost', 'Ghost', '$250', { a: '#f4f5fb' }]],
    alien: [['pet_alien', 'Alien', '$400', { a: '#7ddc7a', b: '#ffe45e' }]],
    slime: [['pet_slime', 'Slime', 'c75', { a: '#3fd39a' }]],
    duck: [['pet_duck', 'Rubber duck', 'b:bug_hunter', { a: '#ffd23f' }]],
    pig: [['pet_pig', 'Piggy bank', 'c25', { a: PINK, b: '#ee7f9f' }]],
    unicorn: [['pet_unicorn', 'Unicorn', '$900', {}]],
    bee: [['pet_bee', 'Bee', 'c50', {}]],
    turtle: [['pet_turtle', 'Turtle', 'b:skin:3', { a: '#8fcf7a', b: '#4f8a57' }]],
    octopus: [['pet_octopus', 'Octopus', 'b:diversifier:3', { a: '#b06be0' }]],
    crab: [['pet_crab', 'Crab', '$200', { a: '#e8553f' }]],
    frog: [['pet_frog', 'Frog', 'c75', { a: '#5dbb63' }]],
    star: [['pet_star', 'Lucky star', 'b:full_house:3', { a: '#ffcf3f' }]],
    coinbuddy: [['pet_coin', 'Penny', '$150', {}]],
    candlebuddy: [['pet_candle_green', 'Greenie', 'c25', { a: EM }], ['pet_candle_red', 'Reddie', 'c25', { a: '#ef4463', down: true }]],
    cloudbuddy: [['pet_cloud', 'Little cloud', 'c50', {}]],
    hedgehog: [['pet_hedgehog', 'Hedgehog', '$400', {}]], capybara: [['pet_capybara', 'Capybara', '$600', {}]], goose: [['pet_goose', 'Golden goose', '$900', {}]],
    sheep: [['pet_sheep', 'Little sheep', 's:lunar', {}]], sloth: [['pet_sloth', 'Long-term holder', 'b:diamond', {}]],
    lovebirds: [['pet_lovebirds', 'Lovebirds', 's:valentine', {}]], chick: [['pet_chick', 'Little chick', 's:spring', {}]], earth: [['pet_earth', 'Tiny Earth', 's:earth', {}]], squirrel: [['pet_squirrel', 'Little squirrel', 's:fall', {}]],
    moonrabbit: [['pet_moonrabbit', 'Moon rabbit', 's:moon', {}]], bat: [['pet_bat', 'Little bat', 's:halloween', {}]], turkey: [['pet_turkey', 'Little turkey', 's:thanks', {}]]
  },
  scene: {
    plain: [['plain_mist', 'Mist', 'f', { a: '#f5f7fa', b: '#ccd3de' }], ['plain_mint', 'Mint', 'f', { a: '#e6fbf1', b: '#a9e8cc' }], ['plain_sky', 'Sky', 'f', { a: '#e8f4ff', b: '#a9d0f7' }], ['plain_sand', 'Sand', 'f', { a: '#fff6e0', b: '#f0d49a' }], ['plain_rose', 'Rose', 'f', { a: '#fff0f3', b: '#f7b8c6' }], ['plain_lilac', 'Lilac', 'f', { a: '#f5f0ff', b: '#c9b6f5' }], ['plain_ink', 'Ink', 'f', { a: '#3a414d', b: '#14171c' }], ['plain_emerald', 'Emerald', 'c25', { a: '#23c58e', b: '#065f46' }]],
    candles: [['candles_day', 'Candlesticks', 'c50', {}], ['candles_night', 'After hours', 'c100', { dark: true }]],
    night: [['night_emerald', 'Emerald night', 'p', {}]],
    aurora: [['aurora', 'Northern lights', 'p', {}]],
    sunset: [['sunset', 'Sunset', 'c75', {}]],
    skyline: [['skyline', 'City at dusk', 'p', {}]],
    beach: [['beach', 'Beach', 'c100', {}]],
    snow: [['snow', 'Snowy peaks', 'p', {}]],
    coinrain: [['coin_rain', 'Coin rain', '$300', {}]],
    confetti: [['confetti', 'Confetti', 'b:founding', {}]],
    hearts: [['hearts', 'Hearts', 'c50', {}]],
    lovenotes: [['love_notes', 'Love notes', '$250', {}]],
    space: [['space', 'Deep space', 'p', {}]],
    vault: [['vault', 'The vault', '$1500', {}]],
    tradingfloor: [['trading_floor', 'Trading floor', 'p', {}]],
    neon: [['neon_grid', 'Neon grid', '$500', {}]],
    halo: [['ring_emerald', 'Emerald ring', 'p', { a: '#0f3b30', b: '#071a16', c: '#34e0a1' }], ['ring_gold', 'Gold ring', 'c500', { a: '#fff6da', b: '#f3d48a', c: GOLD, f: 'gold' }]],
    bubbles: [['bubbles', 'Bubbles', '$150', {}]],
    firstsnow: [['first_snow', 'First snow', 's:winter', {}]],
    rainywindow: [['rainy_window', 'Rainy window', 'c10', {}]],
    fireside: [['fireside', 'Fireside', 'c50', {}]],
    garden: [['garden', 'Garden', 'c50', {}]],
    rocketpad: [['launch_pad', 'Launch pad', '$700', {}]],
    blossoms: [['blossoms', 'Cherry blossoms', 's:spring', {}]], nook: [['reading_nook', 'Reading nook', '$500', {}]], hotspring: [['hot_spring', 'Hot spring', 's:winter', {}]], lanternnight: [['lantern_night', 'Lantern night', 's:lunar', {}]],
    fireworks: [['fireworks', 'Midnight fireworks', 's:newyear', {}]], rainbow: [['rainbow', 'End of the rainbow', 's:patrick', {}]], meadow: [['meadow', 'Wildflower meadow', 's:earth', {}]],
    buttonwood: [['buttonwood', 'Under the buttonwood', 's:market', {}]], lemonade: [['lemonade_stand', 'Lemonade stand', 's:summer', {}]], lakefireworks: [['lake_fireworks', 'Fireworks over the lake', 's:july', {}]],
    leaves: [['falling_leaves', 'Falling leaves', 's:fall', {}]], fullmoon: [['full_moon', 'Full moon', 's:moon', {}]], spookyhill: [['spooky_hill', 'Spooky hill', 's:halloween', {}]], lamps: [['night_of_lamps', 'Night of lamps', 's:diwali', {}]]
  }
};
export const BADGE_NAMES = { founding: 'Early Member', skin: 'Skin in the Game', full_house: 'Full House', capitol: 'Capitol Watcher', whale: 'Whale Tracker', insider: 'Insider Sleuth', filing_nerd: 'Filing Nerd', diamond: 'Diamond Hands', diversifier: 'Diversifier', copycat: 'Mr Parrot', dividends: 'Dividend Collector', clean_books: 'Clean Books', look_back: 'Look Back', trendsetter: 'Trendsetter', plus_one: 'Plus One', hometown: 'Hometown Hero', bug_hunter: 'Bug Hunter', explorer: 'Explorer' };
// Seasons and celebrations repeat every year, in New York time. Both days are included, and one may run past New Year.
// `when` reads after "free", `each` after "every". `secret` keeps its things out of sight until it opens.
// `day` is the holiday itself; the one whose day is closest goes first when two overlap. A holiday that moves has `years` instead:
// first day, last day and the day itself in that year. In a year without an entry, the wider usual dates count.
export const SEASONS = {
  newyear: { name: 'New Year', when: 'around New Year', each: 'New Year', from: [12, 28], to: [1, 5], day: [1, 1], secret: true },
  winter: { name: 'Winter', when: 'in winter', each: 'winter', from: [12, 1], to: [2, 28] },
  lunar: { name: 'Lunar New Year', when: 'around Lunar New Year', each: 'Lunar New Year', from: [1, 10], to: [2, 20], secret: true, years: { 2027: [[1, 10], [2, 20], [2, 6]] } },   // the day itself falls between January 21 and February 20
  valentine: { name: "Valentine's Day", when: "around Valentine's Day", each: "Valentine's Day", from: [2, 7], to: [2, 16], day: [2, 14], secret: true },
  spring: { name: 'Spring', when: 'in spring', each: 'spring', from: [3, 1], to: [5, 31] },
  patrick: { name: "St. Patrick's Day", when: "around St. Patrick's Day", each: "St. Patrick's Day", from: [3, 10], to: [3, 20], day: [3, 17], secret: true },
  earth: { name: 'Earth Day', when: 'around Earth Day', each: 'Earth Day', from: [4, 16], to: [4, 25], day: [4, 22], secret: true },
  market: { name: "Wall Street's birthday", when: "around Wall Street's birthday", each: 'May', from: [5, 10], to: [5, 20], day: [5, 17], secret: true },   // in 1792: the agreement the New York Stock Exchange grew out of
  summer: { name: 'Summer', when: 'in summer', each: 'summer', from: [6, 1], to: [8, 31] },
  july: { name: 'Independence Day', when: 'around Independence Day', each: 'Independence Day', from: [6, 28], to: [7, 6], day: [7, 4], secret: true },
  fall: { name: 'Fall', when: 'in fall', each: 'fall', from: [9, 1], to: [11, 30] },
  moon: { name: 'Moon Festival', when: 'around the Moon Festival', each: 'Moon Festival', from: [9, 5], to: [10, 8], secret: true, years: { 2027: [[9, 8], [9, 19], [9, 15]] } },
  halloween: { name: 'Halloween', when: 'around Halloween', each: 'Halloween', from: [10, 15], to: [11, 2], day: [10, 31], secret: true },
  diwali: { name: 'Diwali', when: 'around Diwali', each: 'Diwali', from: [10, 14], to: [11, 16], secret: true, years: { 2027: [[10, 21], [11, 3], [10, 29]] } },
  thanks: { name: 'Thanksgiving', when: 'around Thanksgiving', each: 'Thanksgiving', from: [11, 15], to: [11, 28], secret: true, years: { 2027: [[11, 15], [11, 28], [11, 25]] } }
};
// The dates a season is in right now, or its next ones: { from: [year, month, day], to: [year, month, day], open }
export function seasonWindow(id, now = new Date()) {
  const [m, d, y] = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: 'numeric', day: 'numeric' }).format(now).split('/').map(Number);
  const s = SEASONS[id], n = (Y, M, D) => Y * 10000 + M * 100 + D, today = n(y, m, d);
  for (const Y of [y - 1, y, y + 1]) {
    const [a, b] = s.years?.[Y] || [s.from, s.to], last = n(0, ...a) > n(0, ...b) ? Y + 1 : Y;
    if (n(last, ...b) >= today) return { from: [Y, ...a], to: [last, ...b], open: n(Y, ...a) <= today };
  }
}
export const seasonOpen = (id, now) => seasonWindow(id, now).open;
// Out of sight for now: a `secret` season keeps its things hidden until it opens. Whoever already has one always sees it.
export const isAway = (i, me, now) => Boolean(SEASONS[i.unlock.season]?.secret) && !me?.owned?.has(`${i.slot}:${i.id}`) && !seasonOpen(i.unlock.season, now);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const seasonDay = (id, end, now) => { const [, m, d] = seasonWindow(id, now)[end]; return `${MONTHS[m - 1]} ${d}`; };
const unlock = (u) => {
  if (u === 'f') return { type: 'free', need: 0, badge: null };
  if (u === 'p') return { type: 'pro', need: 0, badge: null };
  if (u[0] === 'c') return { type: 'cred', need: +u.slice(1), badge: null };
  if (u[0] === 's') return { type: 'season', need: 0, badge: null, season: u.slice(2) };
  if (u[0] === '$') return { type: 'coins', need: +u.slice(1), badge: null };
  const [, badge, level = '1'] = u.split(':'); return { type: 'badge', need: +level, badge };
};
export const unlockText = (u) => ({ free: 'Free', season: `Free ${SEASONS[u.season]?.when}`, pro: 'Pro', cred: `${u.need.toLocaleString('en-US')} Cred`, coins: `${u.need.toLocaleString('en-US')} Coins`, badge: `${BADGE_NAMES[u.badge]}${u.need > 1 ? ` · level ${u.need}` : ''} badge` }[u.type]);

// Shapes that visibly move in a live view, besides Foo breathing. Every backdrop does, except the plain colors.
const MOVES = { hat: 'propeller ticker ufo rocket cloud bulb halo heartband', hand: 'canphone torch lantern coffee cocoa mug ramen dumplings balloon flag typing crystalball wand popper sparkler candlecake diya candybucket potgold', pet: 'bat earth lovebirds moonrabbit', back: 'wings butterfly batwings candlewings tail balloons jetpack rocketpack windup', shoes: 'rocketboot' };
const lively = (slot, s) => slot === 'scene' ? s !== 'plain' : Boolean(MOVES[slot]?.split(' ').includes(s));
export const LIST = [];
export const ITEMS = Object.fromEntries(Object.entries(RAW).map(([slot, shapes]) => [slot, Object.fromEntries(Object.entries(shapes).flatMap(([s, rows]) => rows.map(([id, name, u, p]) => { const it = { slot, id, name, s, p, unlock: unlock(u), live: lively(slot, s) }; LIST.push(it); return [id, it]; })))]));

export const DEFAULT_AVATAR = Object.freeze({ skin: 0, hairColor: 0, hair: 'none', eyes: 'classic', mouth: 'none', facial: 'none', extra: 'none', hat: null, eyewear: null, neck: null, top: 'blank_ink', bottom: 'pants_ink', shoes: 'sneaker_white', hand: null, back: null, pet: null, scene: 'plain_mist', grip: null, hand2: null });
// Things that can be held in one hand or both, with the way each is held unless the member picks the other. Saved as `grip`.
// Things worn on the back are shown from behind, unless they're meant to be seen from the front.
export const seenFromBehind = (slot, id) => slot === 'back' && Boolean(id) && !ITEMS.back[id]?.p?.front;
export const GRIPS = { coffee: 'one', mug: 'one', cocoa: 'one', boba: 'one', gingerbread: 'one', popcorn: 'both', bouquet: 'both', teddy: 'both', cookie: 'both' };
// `hand2` is a second thing from the same shelf, held in the other hand. Each thing then has one hand to itself.
export const gripOf = (a) => { if (a.hand2) return null; const it = typeof a.hand === 'object' ? a.hand : ITEMS.hand[a.hand], usual = it && GRIPS[it.s]; return usual ? (a.grip === 'one' || a.grip === 'both' ? a.grip : usual) : null; };
// Keeps only values this version knows; anything else falls back to the standard look.
export function normalize(a) {
  const o = { ...DEFAULT_AVATAR }; if (!a || typeof a !== 'object') return o;
  if (SKINS[a.skin]) o.skin = +a.skin; if (HAIR_COLORS[a.hairColor]) o.hairColor = +a.hairColor;
  for (const k in FACE_OPTIONS) if (FACE_OPTIONS[k].includes(a[k])) o[k] = a[k];
  for (const { id } of SLOTS) if (typeof a[id] === 'string' && Object.hasOwn(ITEMS[id], a[id])) o[id] = a[id];
  const other = typeof a.hand2 === 'string' && Object.hasOwn(ITEMS.hand, a.hand2) && a.hand2 !== o.hand ? a.hand2 : null;
  if (o.hand) o.hand2 = other; else o.hand = other;   // an empty first hand takes it over
  if (gripOf(o) && a.grip && gripOf({ ...o, grip: a.grip }) !== gripOf(o)) o.grip = a.grip;   // kept only when it changes something
  return o;
}
// What a member can do with an item. `me` is the answer of my_avatar with `owned` as a Set; `ready` lists what they can collect now.
// A database without collecting yet sends no `ready`: Cred and badge items then open by themselves, as before, and what they wear stays.
export function canWear(i, me) {
  const u = i.unlock; if (u.type === 'free') return true; if (!me) return false; if (me.admin) return true;
  if (u.type === 'pro') return me.pro; if (me.owned.has(`${i.slot}:${i.id}`)) return true;
  return !me.ready && (me.look?.[i.slot] === i.id || (u.type === 'cred' ? me.cred >= u.need : u.type === 'badge' && (me.badges?.[u.badge] || 0) >= u.need));
}
// Really theirs, not just wearable: admins may wear everything, but still collect like everyone else.
export const owns = (i, me) => canWear(i, me && { ...me, admin: false });
export const isReady = (i, me) => Boolean(me?.ready?.some(r => r.slot === i.slot && r.id === i.id));
// Everything from the wardrobe that this look has on, with the part of the look it sits in.
export const wornItems = (a) => [...SLOTS.map(s => [s.id, ITEMS[s.id][a[s.id]]]), ['hand2', ITEMS.hand[a.hand2]]].filter(x => x[1]).map(([at, i]) => ({ at, i }));
// Does this look have anything that moves in a live view, besides Foo breathing?
export const isLively = (a) => wornItems(normalize(a)).some(x => x.i.live);
export const avatarKey = (a) => { const o = normalize(a); return Object.keys(DEFAULT_AVATAR).map(k => o[k] ?? '').join('.'); };
export const isStandard = (a) => avatarKey(a) === avatarKey(DEFAULT_AVATAR);
export const SHEET = { size: 224, cols: 10 };   // layout of the item picture sheets in avatar/items
