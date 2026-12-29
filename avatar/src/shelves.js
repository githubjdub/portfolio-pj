// How the wardrobe is laid out: the picture on each tab, and the shelves a long part is sorted into.
// A shelf lists shapes (the `s` of an item), so new colors of something land on the right shelf by themselves.
export const TAB_PICTURES = ['new', 'looks', 'outfits', 'face', 'hat', 'eyewear', 'neck', 'top', 'bottom', 'shoes', 'hand', 'back', 'pet', 'scene'];

export const SHELVES = {
  hat: {
    'Hair bows': 'bow',
    'Beanies and caps': 'beanie pom strawberry cap backcap visor propeller',
    Hats: 'straw bucket beret fedora bowler cowboy tophat',
    'Headphones, bands and wraps': 'headphones earmuffs headband headlamp scarfwrap turban',
    'Ears and hoods': 'catears bearears bunny antlers horns frog dino shark',
    'Flowers and crowns': 'flowers sunflower laurel leafcrown crown tiara halo',
    'Balanced on top': 'catnap nest pancakes sprout mushroom donut coins bulb cloud candle rocket ufo crystal ticker',
    'Dress up': 'party clockhat starhat luckyhat tricorn heartband chef grad hardhat santa pirate wizard viking knight space pumpkin'
  },
  eyewear: {
    Glasses: 'round square bold cateye half monocle',
    Sunglasses: 'shades aviator heart star',
    'Just for fun': 'sleepmask snorkel disguise patch pixel threeD candles bandit terminal goggles vr lasers'
  },
  neck: {
    Scarves: 'scarf bandana silk',
    'Bow ties and collars': 'bowtie bell ruff',
    Jewelry: 'chain gem pearls',
    'Medals and more': 'medal rosette lanyard lei marigolds cans'
  },
  top: {
    Everyday: 'blank tee stripe tank polo',
    'Knits and hoodies': 'sweater holiday cardigan hoodie',
    'Cozy at home': 'pajama robe',
    'Dressed up': 'oxford vest suit blazer shortcoat tux',
    Jackets: 'denim puffer bomber varsity leather coat',
    'Overalls and costumes': 'overalls hawaii jersey trader glowsuit spacesuit armour'
  },
  hand: {
    'Food and drinks': 'coffee cocoa mug boba cookie gingerbread candycane chocbox candlecake caramelapple candybucket watermelon mooncake pumpkinpie icecream lollipop dumplings ramen pizza popcorn',
    'To hold close': 'kitten teddy piggy present canphone eggbasket plant sapling moneytree bouquet watering rainyjar redenvelope',
    'Balloons, flags and signs': 'balloon flag sign caution typing plane umbrella',
    'At work': 'phone tablet newspaper book pen calculator briefcase globe magnifier hourglass key bell megaphone gavel',
    'Play and explore': 'guitar mic camera gamepad skateboard dumbbell toyrocket crystalball wand sparkler popper lantern diya torch binoculars sword shield',
    Treasure: 'coin cash moneybag potgold goldbar diamond trophy handbag candlestick'
  },
  back: {
    'Bags and blankets': 'backpack blanket',
    'Capes and wings': 'cape wings butterfly batwings candlewings',
    'Just for fun': 'balloons tail dinotail shell windup surfboard scuba banner jetpack rocketpack'
  },
  pet: {
    'Soft and furry': 'cat dog bunny moonrabbit squirrel hedgehog capybara sheep sloth fox panda bear bull pig unicorn',
    'Feathers, fins and shells': 'duck chick goose owl penguin parrot lovebirds turkey bee turtle frog crab octopus whale shark',
    'Out of this world': 'earth cloudbuddy star ghost bat dragon alien robot slime coinbuddy candlebuddy'
  },
  scene: {
    'Plain colors': 'plain',
    Places: 'fireside rainywindow nook garden blossoms meadow rainbow lemonade beach sunset leaves firstsnow snow hotspring lanternnight fullmoon lamps spookyhill aurora buttonwood skyline tradingfloor vault rocketpad space',
    'Patterns and lights': 'fireworks lakefireworks hearts lovenotes confetti bubbles coinrain candles night neon halo'
  }
};

// Sorts items onto their shelves: [{ name, items }], empty shelves left out. Items marked `first` lead their shelf.
// Anything no shelf mentions goes on a last one, so it can't go missing.
export function shelve(slot, items, first = () => false) {
  const shelves = Object.entries(SHELVES[slot] || {}); if (!shelves.length) return items.length ? [{ name: '', items: [...items].sort((a, b) => first(b) - first(a)) }] : [];
  const rows = [...shelves.map(([name, shapes]) => ({ name, shapes: shapes.split(' '), items: [] })), { name: 'More', shapes: [], items: [] }];
  for (const i of items) (rows.find(r => r.shapes.includes(i.s)) || rows.at(-1)).items.push(i);
  for (const r of rows) r.items.sort((a, b) => first(b) - first(a) || r.shapes.indexOf(a.s) - r.shapes.indexOf(b.s));
  return rows.filter(r => r.items.length).map(({ name, items: list }) => ({ name, items: list }));
}
