const path = require('node:path');
const root = path.join(__dirname, '..');
const sans = ['Inter', 'system-ui', '-apple-system', 'sans-serif'];
module.exports = {
  content: [path.join(root, 'index.html'), path.join(root, 'src/**/*.js'), ...['studio', 'item'].map(f => path.join(root, `avatar/${f}.js`))],
  safelist: [1, 2, 3, 4, 5, 6].flatMap(n => [`sm:grid-cols-${n}`, `lg:grid-cols-${n}`]), // column counts chosen in code
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans,
        // Figures: the normal font with fixed-width digits, so columns line up. Tickers get the monospace font.
        mono: [sans, { fontFeatureSettings: '"tnum"', fontVariationSettings: 'normal' }],
        ticker: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace']
      },
      textColor: { slate: { 500: '#5f6f86' } },   // one shade darker than Tailwind's, so it reads on tinted backgrounds
      colors: {
        folio: {
          nav: '#090e16', green: '#1e7e4f', greenHover: '#17663f', greenSoft: '#eef7f2', bg: '#f4f6f9',
          darkBg: '#070b11', darkCard: '#0f1621', darkSurface: '#141d2b', darkBorder: '#1e293b'
        }
      }
    }
  }
};
