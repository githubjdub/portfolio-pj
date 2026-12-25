// =========================================================================
// 2. REFERENCE MARKET DATA, SECURITY UNIVERSE & PORTFOLIO PRESETS
// =========================================================================
// Names, sectors and yearly dividends of well-known stocks. Prices are never stored here: they come from the live feed.
const SECURITY_META = {
  MRP:   { name: 'Millrose Properties, Inc.',      sector: 'Real Estate',            exchange: 'NYSE',     annualDiv: 2.86 },
  SIRI:  { name: 'Sirius XM Holdings Inc.',        sector: 'Communication Services', exchange: 'NASDAQ',   annualDiv: 1.08 },
  DELL:  { name: 'Dell Technologies Inc.',         sector: 'Technology',             exchange: 'NYSE',     annualDiv: 2.415 },
  MOS:   { name: 'The Mosaic Company',             sector: 'Basic Materials',        exchange: 'NYSE',     annualDiv: 0.88 },
  GBX:   { name: 'The Greenbrier Companies, Inc.', sector: 'Industrials',            exchange: 'NYSE',     annualDiv: 1.36 },
  EG:    { name: 'Everest Group, Ltd.',            sector: 'Financial',              exchange: 'NYSE',     annualDiv: 8.00 },
  AAPL:  { name: 'Apple Inc.',                     sector: 'Technology',             exchange: 'NASDAQ',   annualDiv: 1.00 },
  MSFT:  { name: 'Microsoft Corporation',          sector: 'Technology',             exchange: 'NASDAQ',   annualDiv: 3.32 },
  NVDA:  { name: 'NVIDIA Corporation',             sector: 'Technology',             exchange: 'NASDAQ',   annualDiv: 0.04 },
  GOOGL: { name: 'Alphabet Inc.',                  sector: 'Communication Services', exchange: 'NASDAQ',   annualDiv: 0.80 },
  AMZN:  { name: 'Amazon.com, Inc.',               sector: 'Consumer Cyclical',      exchange: 'NASDAQ',   annualDiv: 0 },
  META:  { name: 'Meta Platforms, Inc.',           sector: 'Communication Services', exchange: 'NASDAQ',   annualDiv: 2.00 },
  TSLA:  { name: 'Tesla, Inc.',                    sector: 'Consumer Cyclical',      exchange: 'NASDAQ',   annualDiv: 0 },
  AVGO:  { name: 'Broadcom Inc.',                  sector: 'Technology',             exchange: 'NASDAQ',   annualDiv: 2.36 },
  AMD:   { name: 'Advanced Micro Devices, Inc.',   sector: 'Technology',             exchange: 'NASDAQ',   annualDiv: 0 },
  ORCL:  { name: 'Oracle Corporation',             sector: 'Technology',             exchange: 'NYSE',     annualDiv: 1.60 },
  CRM:   { name: 'Salesforce, Inc.',               sector: 'Technology',             exchange: 'NYSE',     annualDiv: 1.60 },
  NFLX:  { name: 'Netflix, Inc.',                  sector: 'Communication Services', exchange: 'NASDAQ',   annualDiv: 0 },
  HPE:   { name: 'Hewlett Packard Enterprise Co.', sector: 'Technology',             exchange: 'NYSE',     annualDiv: 0.52 },
  'BRK.B': { name: 'Berkshire Hathaway Inc.',      sector: 'Financial',              exchange: 'NYSE',     annualDiv: 0 },
  JPM:   { name: 'JPMorgan Chase & Co.',           sector: 'Financial',              exchange: 'NYSE',     annualDiv: 5.00 },
  V:     { name: 'Visa Inc.',                      sector: 'Financial',              exchange: 'NYSE',     annualDiv: 2.36 },
  BAC:   { name: 'Bank of America Corporation',    sector: 'Financial',              exchange: 'NYSE',     annualDiv: 1.04 },
  AXP:   { name: 'American Express Company',       sector: 'Financial',              exchange: 'NYSE',     annualDiv: 2.80 },
  BN:    { name: 'Brookfield Corporation',         sector: 'Financial',              exchange: 'NYSE',     annualDiv: 0.36 },
  O:     { name: 'Realty Income Corporation',      sector: 'Real Estate',            exchange: 'NYSE',     annualDiv: 3.16 },
  AMT:   { name: 'American Tower Corporation',     sector: 'Real Estate',            exchange: 'NYSE',     annualDiv: 6.48 },
  GRBK:  { name: 'Green Brick Partners, Inc.',     sector: 'Real Estate',            exchange: 'NYSE',     annualDiv: 0 },
  DIS:   { name: 'The Walt Disney Company',        sector: 'Communication Services', exchange: 'NYSE',     annualDiv: 1.00 },
  CAT:   { name: 'Caterpillar Inc.',               sector: 'Industrials',            exchange: 'NYSE',     annualDiv: 5.64 },
  TRN:   { name: 'Trinity Industries, Inc.',       sector: 'Industrials',            exchange: 'NYSE',     annualDiv: 1.16 },
  UNP:   { name: 'Union Pacific Corporation',      sector: 'Industrials',            exchange: 'NYSE',     annualDiv: 5.36 },
  NTR:   { name: 'Nutrien Ltd.',                   sector: 'Basic Materials',        exchange: 'NYSE',     annualDiv: 2.16 },
  LIN:   { name: 'Linde plc',                      sector: 'Basic Materials',        exchange: 'NASDAQ',   annualDiv: 5.56 },
  UNH:   { name: 'UnitedHealth Group Inc.',        sector: 'Healthcare',             exchange: 'NYSE',     annualDiv: 8.40 },
  JNJ:   { name: 'Johnson & Johnson',              sector: 'Healthcare',             exchange: 'NYSE',     annualDiv: 4.96 },
  LLY:   { name: 'Eli Lilly and Company',          sector: 'Healthcare',             exchange: 'NYSE',     annualDiv: 6.00 },
  KO:    { name: 'The Coca-Cola Company',          sector: 'Consumer Defensive',     exchange: 'NYSE',     annualDiv: 1.94 },
  PG:    { name: 'The Procter & Gamble Company',   sector: 'Consumer Defensive',     exchange: 'NYSE',     annualDiv: 4.03 },
  COST:  { name: 'Costco Wholesale Corporation',   sector: 'Consumer Defensive',     exchange: 'NASDAQ',   annualDiv: 4.64 },
  XOM:   { name: 'Exxon Mobil Corporation',        sector: 'Energy',                 exchange: 'NYSE',     annualDiv: 3.96 },
  CVX:   { name: 'Chevron Corporation',            sector: 'Energy',                 exchange: 'NYSE',     annualDiv: 6.52 },
  OXY:   { name: 'Occidental Petroleum Corp.',     sector: 'Energy',                 exchange: 'NYSE',     annualDiv: 0.88 },
  VOO:   { name: 'Vanguard S&P 500 ETF',           sector: 'Funds / ETFs',           exchange: 'NYSEArca', annualDiv: 7.12 },
  SPY:   { name: 'SPDR S&P 500 ETF Trust',         sector: 'Funds / ETFs',           exchange: 'NYSEArca', annualDiv: 7.20 },
  IVV:   { name: 'iShares Core S&P 500 ETF',       sector: 'Funds / ETFs',           exchange: 'NYSEArca', annualDiv: 7.35 },
  QQQ:   { name: 'Invesco QQQ Trust',              sector: 'Funds / ETFs',           exchange: 'NASDAQ',   annualDiv: 2.95 },
  QQQM:  { name: 'Invesco NASDAQ 100 ETF',         sector: 'Funds / ETFs',           exchange: 'NASDAQ',   annualDiv: 1.24 },
  SCHD:  { name: 'Schwab US Dividend Equity ETF',  sector: 'Funds / ETFs',           exchange: 'NYSEArca', annualDiv: 1.04 },
  VTI:   { name: 'Vanguard Total Stock Market ETF',sector: 'Funds / ETFs',           exchange: 'NYSEArca', annualDiv: 3.85 },
  BND:   { name: 'Vanguard Total Bond Market ETF', sector: 'Funds / ETFs',           exchange: 'NASDAQ',   annualDiv: 2.84 },
  TLT:   { name: 'iShares 20+ Year Treasury ETF',  sector: 'Funds / ETFs',           exchange: 'NASDAQ',   annualDiv: 3.92 },
  GLD:   { name: 'SPDR Gold Shares',               sector: 'Funds / ETFs',           exchange: 'NYSEArca', annualDiv: 0 },
  'BTC-USD': { name: 'Bitcoin USD',                sector: 'Crypto',                 exchange: 'CRYPTO',   annualDiv: 0 }
};

const SCREENER_CATALOG = Object.keys(SECURITY_META);

// Tax-loss harvesting swaps: something that keeps you invested in the same part of the market without being
// "substantially identical" (IRS wash-sale rule). A fund that follows the same index as the one sold (VOO and IVV
// both track the S&P 500) is risky, so fund swaps here follow a different index.
const SECTOR_ETF = {
  'Technology': ['XLK', 'Technology Select Sector SPDR'],
  'Industrials': ['XLI', 'Industrial Select Sector SPDR'],
  'Communication Services': ['XLC', 'Communication Services Select Sector SPDR'],
  'Consumer Defensive': ['XLP', 'Consumer Staples Select Sector SPDR'],
  'Consumer Cyclical': ['XLY', 'Consumer Discretionary Select Sector SPDR'],
  'Basic Materials': ['XLB', 'Materials Select Sector SPDR'],
  'Energy': ['XLE', 'Energy Select Sector SPDR'],
  'Healthcare': ['XLV', 'Health Care Select Sector SPDR'],
  'Financial': ['XLF', 'Financial Select Sector SPDR'],
  'Real Estate': ['VNQ', 'Vanguard Real Estate ETF'],
  'Utilities': ['XLU', 'Utilities Select Sector SPDR']
};
const HARVEST_PEERS = {
  GBX: [['TRN', 'Trinity Industries also builds and leases railcars, so it tends to move with the same freight cycle']],
  MOS: [['NTR', 'Nutrien also sells potash and phosphate fertilizer to farmers']],
  DELL: [['HPE', 'Hewlett Packard Enterprise sells servers and storage to the same business buyers']],
  SIRI: [['SPOT', 'Spotify also sells paid audio subscriptions']],
  EG: [['RNR', 'RenaissanceRe is also a large property and catastrophe reinsurer']],
  NVDA: [['AVGO', 'Broadcom also sells chips for AI data centers'], ['SMH', 'VanEck Semiconductor ETF holds a basket of chip makers']],
  AMD: [['SMH', 'VanEck Semiconductor ETF holds a basket of chip makers']]
};
const SP500_SWAPS = [['VTI', 'Vanguard Total Stock Market follows the whole US market, a different index from the S&P 500'],
  ['SCHX', 'Schwab U.S. Large-Cap follows a Dow Jones large-company index, not the S&P 500']];
const FUND_SWAPS = {
  VOO: SP500_SWAPS, SPY: SP500_SWAPS, IVV: SP500_SWAPS, SPLG: SP500_SWAPS,
  VTI: [['SCHB', 'Schwab U.S. Broad Market follows a Dow Jones index, not the CRSP index VTI uses'], ['ITOT', 'iShares Core S&P Total U.S. Stock Market follows an S&P index']],
  QQQ: [['VUG', 'Vanguard Growth holds large US growth companies under a CRSP index, not the Nasdaq-100'], ['SCHG', 'Schwab U.S. Large-Cap Growth follows a Dow Jones growth index']],
  QQQM: [['VUG', 'Vanguard Growth holds large US growth companies under a CRSP index, not the Nasdaq-100'], ['SCHG', 'Schwab U.S. Large-Cap Growth follows a Dow Jones growth index']],
  SCHD: [['VYM', 'Vanguard High Dividend Yield follows a different dividend index'], ['DGRO', 'iShares Core Dividend Growth picks companies growing their dividends']],
  VYM: [['SCHD', 'Schwab U.S. Dividend Equity follows a different dividend index'], ['DGRO', 'iShares Core Dividend Growth picks companies growing their dividends']]
};
// Swaps for a ticker: [[symbol, why]], best first. Empty when there's no safe general suggestion.
function harvestSwaps(t) {
  if (FUND_SWAPS[t]) return FUND_SWAPS[t];
  const sector = getMeta(t).sector;
  const out = [...(HARVEST_PEERS[t] || [])];
  const etf = SECTOR_ETF[sector];
  if (etf && etf[0] !== t && !out.some(o => o[0] === etf[0])) out.push([etf[0], `${etf[1]} holds the whole ${sector.toLowerCase()} sector, so you stay invested without betting on one company`]);
  return out;
}


const SECTOR_LIST = [
  'Real Estate', 'Communication Services', 'Technology',
  'Basic Materials', 'Industrials', 'Financial',
  'Healthcare', 'Consumer Cyclical', 'Consumer Defensive',
  'Energy', 'Utilities', 'Funds / ETFs', 'Crypto', 'Other'
];
// A stock whose sector nobody has told us is "Other", never a guess.
const sectorOr = (symbol, sector) => sector || (/-USD$/.test(symbol) ? 'Crypto' : 'Other');
const NOT_A_BUSINESS = new Set(['Funds / ETFs', 'Crypto', 'Other']);
// Funds and crypto have no company insiders who report their trades.
const hasInsiders = (ticker) => !['Funds / ETFs', 'Crypto'].includes(getMeta(ticker).sector);
// How a price source is named on the page.
const PRICE_SOURCES = { yahoo: 'Yahoo Finance', stooq: 'Stooq', finnhub: 'Finnhub', 'finnhub+yahoo': 'Finnhub and Yahoo Finance' };

// Muted, clearly distinct hues so stacked bars read at a glance in light and dark mode.
const SECTOR_COLORS = {
  'Technology':             '#5b7cab',
  'Industrials':            '#8a9a5b',
  'Communication Services': '#e2c044',
  'Consumer Defensive':     '#e08b35',
  'Basic Materials':        '#c8c19b',
  'Energy':                 '#8c6552',
  'Healthcare':             '#7ab5ae',
  'Financial':              '#ad7aa3',
  'Real Estate':            '#d9776f',
  'Funds / ETFs':           '#9aa5b5',
  'Consumer Cyclical':      '#904a8e',
  'Utilities':              '#8390e8',
  'Crypto':                 '#2f7d55',
  'Other':                  '#64748b'
};

// Account buckets. `taxable` decides what the tax pages count.
const ACCOUNT_TYPES = {
  brokerage: { label: 'Brokerage', taxable: true, note: 'Taxable: gains and dividends may be taxed each year' },
  roth: { label: 'Roth IRA', taxable: false, note: 'Qualified withdrawals are tax-free' },
  ira: { label: 'Traditional IRA', taxable: false, note: 'Withdrawals are usually taxed as income' },
  k401: { label: '401(k) / 403(b)', taxable: false, note: 'Withdrawals are usually taxed as income' },
  hsa: { label: 'HSA', taxable: false, note: 'Tax-free for qualified medical costs' },
  college: { label: '529 plan', taxable: false, note: 'Tax-free for qualified education costs' },
  other: { label: 'Other', taxable: true, note: 'Treated as taxable' }
};
const defaultAccounts = () => [{ id: 'acct_main', name: 'Brokerage', type: 'brokerage' }];
const blankPortfolio = (id, name) => ({ id, name, accounts: defaultAccounts(), transactions: [], selectedTickers: [], customSectors: {}, targetWeights: {} });
const DEFAULT_NAME = 'My portfolio';

// Example portfolios. Opened on request only, never mixed with someone's own.
const PORTFOLIO_PRESETS = {
  sample: {
    id: 'sample',
    name: 'Example: steady income',
    example: true,
    accounts: [
      { id: 'acct_main', name: 'Brokerage', type: 'brokerage' },
      { id: 'acct_roth', name: 'Roth IRA', type: 'roth' },
      { id: 'acct_401k', name: 'Work 401(k)', type: 'k401' }
    ],
    transactions: [
      { id: 101, account: 'acct_roth', ticker: 'SCHD', date: '2025-02-10', action: 'Buy', shares: 600, price: 26.80, collapsed: true },
      { id: 102, account: 'acct_401k', ticker: 'VOO',  date: '2025-04-15', action: 'Buy', shares: 35,  price: 485.00, collapsed: true },
      { id: 103, account: 'acct_main', ticker: 'MSFT', date: '2025-08-19', action: 'Buy', shares: 25,  price: 412.00, collapsed: true },
      { id: 104, account: 'acct_roth', ticker: 'O',    date: '2026-01-22', action: 'Buy', shares: 180, price: 54.20, collapsed: true },
      { id: 105, account: 'acct_main', ticker: 'JNJ',  date: '2026-03-11', action: 'Buy', shares: 65,  price: 158.40, collapsed: true },
      { id: 106, account: 'acct_main', ticker: 'KO',   date: '2026-06-08', action: 'Buy', shares: 140, price: 61.50, collapsed: true },
      { id: 107, account: 'acct_main', ticker: 'CVX',  date: '2026-09-14', action: 'Buy', shares: 55,  price: 146.00, collapsed: true }
    ],
    selectedTickers: ['SCHD', 'VOO', 'MSFT', 'O', 'JNJ', 'KO', 'CVX'],
    customSectors: {}
  },
  growth: {
    id: 'growth',
    name: 'Example: tech growth',
    example: true,
    accounts: defaultAccounts(),
    transactions: [
      { id: 201, ticker: 'NVDA', date: '2025-03-04', action: 'Buy', shares: 120, price: 118.00, collapsed: true },
      { id: 202, ticker: 'MSFT', date: '2025-05-12', action: 'Buy', shares: 30,  price: 405.00, collapsed: true },
      { id: 203, ticker: 'AVGO', date: '2025-09-18', action: 'Buy', shares: 60,  price: 168.00, collapsed: true },
      { id: 204, ticker: 'AAPL', date: '2026-02-10', action: 'Buy', shares: 45,  price: 218.00, collapsed: true },
      { id: 205, ticker: 'DELL', date: '2026-05-20', action: 'Buy', shares: 40,  price: 245.00, collapsed: true },
      { id: 206, ticker: 'QQQ',  date: '2026-08-05', action: 'Buy', shares: 22,  price: 472.00, collapsed: true }
    ],
    selectedTickers: ['NVDA', 'MSFT', 'AVGO', 'AAPL', 'DELL', 'QQQ'],
    customSectors: {}
  }
};

// The nine quarters ending with the current one.
const QUARTER_KEYS = Array.from({ length: 9 }, (_, i) => {
  const n = Number(TODAY_STR.slice(0, 4)) * 4 + Math.floor((Number(TODAY_STR.slice(5, 7)) - 1) / 3) - 8 + i;
  return { y: Math.floor(n / 4), q: n % 4 + 1 };
});
const QUARTER_LABELS = QUARTER_KEYS.map(({ y, q }) => `Q${q} '${String(y).slice(2)}`);
const QUARTER_END_DATES = QUARTER_KEYS.map(({ y, q }) => `${y}-${['03-31', '06-30', '09-30', '12-31'][q - 1]}`);

const US_STATES = 'AL:Alabama,AK:Alaska,AZ:Arizona,AR:Arkansas,CA:California,CO:Colorado,CT:Connecticut,DE:Delaware,DC:District of Columbia,FL:Florida,GA:Georgia,HI:Hawaii,ID:Idaho,IL:Illinois,IN:Indiana,IA:Iowa,KS:Kansas,KY:Kentucky,LA:Louisiana,ME:Maine,MD:Maryland,MA:Massachusetts,MI:Michigan,MN:Minnesota,MS:Mississippi,MO:Missouri,MT:Montana,NE:Nebraska,NV:Nevada,NH:New Hampshire,NJ:New Jersey,NM:New Mexico,NY:New York,NC:North Carolina,ND:North Dakota,OH:Ohio,OK:Oklahoma,OR:Oregon,PA:Pennsylvania,RI:Rhode Island,SC:South Carolina,SD:South Dakota,TN:Tennessee,TX:Texas,UT:Utah,VT:Vermont,VA:Virginia,WA:Washington,WV:West Virginia,WI:Wisconsin,WY:Wyoming'
  .split(',').reduce((m, p) => { const [c, n] = p.split(':'); m[c] = n; return m; }, {});
// The places of the local leaderboards: the four regions of the Census Bureau, and ZZ for a US territory or anywhere abroad.
// The same list is in home_area() (20270321000000_local_boards.sql).
const HOME_AREAS = { northeast: 'Northeast', midwest: 'Midwest', south: 'South', west: 'West', else: 'Everywhere else' };
const AREA_STATES = { northeast: 'CT,MA,ME,NH,NJ,NY,PA,RI,VT', midwest: 'IA,IL,IN,KS,MI,MN,MO,ND,NE,OH,SD,WI', south: 'AL,AR,DC,DE,FL,GA,KY,LA,MD,MS,NC,OK,SC,TN,TX,VA,WV', west: 'AK,AZ,CA,CO,HI,ID,MT,NM,NV,OR,UT,WA,WY', else: 'ZZ' };
const homeArea = (code) => Object.keys(AREA_STATES).find(k => AREA_STATES[k].split(',').includes(code)) || null;
const homeName = (id) => HOME_AREAS[id] || { DC: 'Washington, D.C.', ZZ: 'Everywhere else' }[id] || US_STATES[id] || '';
// "in the Midwest", "in Ohio"
const homeIn = (id) => /^(ZZ|else)$/.test(id) ? 'among everyone else' : `in ${HOME_AREAS[id] ? 'the ' : ''}${homeName(id)}`;
const homeOptions = (cur, none) => `<option value="">${none}</option>${[...Object.keys(US_STATES).sort((a, b) => homeName(a).localeCompare(homeName(b))), 'ZZ'].map(c => `<option value="${c}"${c === cur ? ' selected' : ''}>${c === 'ZZ' ? 'Somewhere else' : homeName(c)}</option>`).join('')}`;
