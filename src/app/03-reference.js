// =========================================================================
// 2. REFERENCE MARKET DATA, SECURITY UNIVERSE & PORTFOLIO PRESETS
// =========================================================================
const SECURITY_META = {
  MRP:   { name: 'Millrose Properties, Inc.',      sector: 'Real Estate',            exchange: 'NYSE',     price: 24.52,  annualDiv: 2.86,  fiftyTwoWeekLow: 19.40, fiftyTwoWeekHigh: 26.85, beta: 0.92, qHistory: [0, 0, 0, 0, 1000] },
  SIRI:  { name: 'Sirius XM Holdings Inc.',        sector: 'Communication Services', exchange: 'NASDAQ',   price: 32.715, annualDiv: 1.08,  fiftyTwoWeekLow: 21.10, fiftyTwoWeekHigh: 35.40, beta: 1.06, qHistory: [580, 580, 580, 580, 480] },
  DELL:  { name: 'Dell Technologies Inc.',         sector: 'Technology',             exchange: 'NYSE',     price: 308.11, annualDiv: 2.415, fiftyTwoWeekLow: 112.00, fiftyTwoWeekHigh: 328.50, beta: 1.36, qHistory: [0, 50, 50, 50, 50] },
  MOS:   { name: 'The Mosaic Company',             sector: 'Basic Materials',        exchange: 'NYSE',     price: 21.39,  annualDiv: 0.88,  fiftyTwoWeekLow: 18.85, fiftyTwoWeekHigh: 31.20, beta: 1.12, qHistory: [0, 0, 150, 400, 400] },
  GBX:   { name: 'The Greenbrier Companies, Inc.', sector: 'Industrials',            exchange: 'NYSE',     price: 33.50,  annualDiv: 1.36,  fiftyTwoWeekLow: 29.80, fiftyTwoWeekHigh: 46.90, beta: 1.20, qHistory: [0, 0, 0, 0, 235] },
  EG:    { name: 'Everest Group, Ltd.',            sector: 'Financial',              exchange: 'NYSE',     price: 393.57, annualDiv: 8.00,  fiftyTwoWeekLow: 310.00, fiftyTwoWeekHigh: 425.00, beta: 0.85, qHistory: [23, 23, 23, 23, 18] },
  AAPL:  { name: 'Apple Inc.',                     sector: 'Technology',             exchange: 'NASDAQ',   price: 242.50, annualDiv: 1.00,  fiftyTwoWeekLow: 188.00, fiftyTwoWeekHigh: 256.40, beta: 1.15, qHistory: [0, 0, 0, 0, 10] },
  MSFT:  { name: 'Microsoft Corporation',          sector: 'Technology',             exchange: 'NASDAQ',   price: 448.20, annualDiv: 3.32,  fiftyTwoWeekLow: 376.00, fiftyTwoWeekHigh: 468.35, beta: 0.98, qHistory: [0, 0, 0, 0, 0] },
  NVDA:  { name: 'NVIDIA Corporation',             sector: 'Technology',             exchange: 'NASDAQ',   price: 152.40, annualDiv: 0.04,  fiftyTwoWeekLow: 92.10, fiftyTwoWeekHigh: 164.80, beta: 1.68, qHistory: [0, 0, 0, 0, 0] },
  GOOGL: { name: 'Alphabet Inc.',                  sector: 'Communication Services', exchange: 'NASDAQ',   price: 194.60, annualDiv: 0.80,  fiftyTwoWeekLow: 148.20, fiftyTwoWeekHigh: 204.50, beta: 1.08, qHistory: [0, 0, 0, 0, 0] },
  AMZN:  { name: 'Amazon.com, Inc.',               sector: 'Consumer Defensive',     exchange: 'NASDAQ',   price: 226.80, annualDiv: 0,     fiftyTwoWeekLow: 166.50, fiftyTwoWeekHigh: 235.90, beta: 1.22, qHistory: [0, 0, 0, 0, 0] },
  META:  { name: 'Meta Platforms, Inc.',           sector: 'Communication Services', exchange: 'NASDAQ',   price: 618.40, annualDiv: 2.00,  fiftyTwoWeekLow: 442.00, fiftyTwoWeekHigh: 638.00, beta: 1.26, qHistory: [0, 0, 0, 0, 0] },
  TSLA:  { name: 'Tesla, Inc.',                    sector: 'Consumer Defensive',     exchange: 'NASDAQ',   price: 382.10, annualDiv: 0,     fiftyTwoWeekLow: 198.40, fiftyTwoWeekHigh: 418.00, beta: 1.92, qHistory: [0, 0, 0, 0, 0] },
  AVGO:  { name: 'Broadcom Inc.',                  sector: 'Technology',             exchange: 'NASDAQ',   price: 214.50, annualDiv: 2.36,  fiftyTwoWeekLow: 132.80, fiftyTwoWeekHigh: 226.00, beta: 1.32, qHistory: [0, 0, 0, 0, 0] },
  AMD:   { name: 'Advanced Micro Devices, Inc.',   sector: 'Technology',             exchange: 'NASDAQ',   price: 138.90, annualDiv: 0,     fiftyTwoWeekLow: 118.40, fiftyTwoWeekHigh: 192.30, beta: 1.65, qHistory: [0, 0, 0, 0, 0] },
  ORCL:  { name: 'Oracle Corporation',             sector: 'Technology',             exchange: 'NYSE',     price: 178.40, annualDiv: 1.60,  fiftyTwoWeekLow: 116.20, fiftyTwoWeekHigh: 198.00, beta: 1.05, qHistory: [0, 0, 0, 0, 0] },
  CRM:   { name: 'Salesforce, Inc.',               sector: 'Technology',             exchange: 'NYSE',     price: 342.10, annualDiv: 1.60,  fiftyTwoWeekLow: 235.00, fiftyTwoWeekHigh: 368.00, beta: 1.18, qHistory: [0, 0, 0, 0, 0] },
  NFLX:  { name: 'Netflix, Inc.',                  sector: 'Communication Services', exchange: 'NASDAQ',   price: 892.30, annualDiv: 0,     fiftyTwoWeekLow: 582.00, fiftyTwoWeekHigh: 938.00, beta: 1.24, qHistory: [0, 0, 0, 0, 0] },
  HPE:   { name: 'Hewlett Packard Enterprise Co.', sector: 'Technology',             exchange: 'NYSE',     price: 22.85,  annualDiv: 0.52,  fiftyTwoWeekLow: 16.40, fiftyTwoWeekHigh: 24.90, beta: 1.12, qHistory: [0, 0, 0, 0, 0] },
  'BRK.B': { name: 'Berkshire Hathaway Inc.',      sector: 'Financial',              exchange: 'NYSE',     price: 468.20, annualDiv: 0,     fiftyTwoWeekLow: 388.00, fiftyTwoWeekHigh: 484.50, beta: 0.86, qHistory: [0, 0, 0, 0, 0] },
  JPM:   { name: 'JPMorgan Chase & Co.',           sector: 'Financial',              exchange: 'NYSE',     price: 244.80, annualDiv: 5.00,  fiftyTwoWeekLow: 184.00, fiftyTwoWeekHigh: 254.00, beta: 1.08, qHistory: [0, 0, 0, 0, 0] },
  V:     { name: 'Visa Inc.',                      sector: 'Financial',              exchange: 'NYSE',     price: 312.60, annualDiv: 2.36,  fiftyTwoWeekLow: 256.00, fiftyTwoWeekHigh: 322.00, beta: 0.94, qHistory: [0, 0, 0, 0, 0] },
  BAC:   { name: 'Bank of America Corporation',    sector: 'Financial',              exchange: 'NYSE',     price: 45.60,  annualDiv: 1.04,  fiftyTwoWeekLow: 34.10, fiftyTwoWeekHigh: 48.20, beta: 1.24, qHistory: [0, 0, 0, 0, 0] },
  AXP:   { name: 'American Express Company',       sector: 'Financial',              exchange: 'NYSE',     price: 298.40, annualDiv: 2.80,  fiftyTwoWeekLow: 212.00, fiftyTwoWeekHigh: 309.00, beta: 1.16, qHistory: [0, 0, 0, 0, 0] },
  BN:    { name: 'Brookfield Corporation',         sector: 'Financial',              exchange: 'NYSE',     price: 58.90,  annualDiv: 0.36,  fiftyTwoWeekLow: 39.80, fiftyTwoWeekHigh: 61.50, beta: 1.28, qHistory: [0, 0, 0, 0, 0] },
  O:     { name: 'Realty Income Corporation',      sector: 'Real Estate',            exchange: 'NYSE',     price: 56.40,  annualDiv: 3.16,  fiftyTwoWeekLow: 50.80, fiftyTwoWeekHigh: 64.90, beta: 0.78, qHistory: [0, 0, 0, 0, 0] },
  AMT:   { name: 'American Tower Corporation',     sector: 'Real Estate',            exchange: 'NYSE',     price: 196.30, annualDiv: 6.48,  fiftyTwoWeekLow: 174.50, fiftyTwoWeekHigh: 243.00, beta: 0.84, qHistory: [0, 0, 0, 0, 0] },
  GRBK:  { name: 'Green Brick Partners, Inc.',     sector: 'Real Estate',            exchange: 'NYSE',     price: 68.40,  annualDiv: 0,     fiftyTwoWeekLow: 49.20, fiftyTwoWeekHigh: 84.50, beta: 1.38, qHistory: [0, 0, 0, 0, 0] },
  DIS:   { name: 'The Walt Disney Company',        sector: 'Communication Services', exchange: 'NYSE',     price: 114.20, annualDiv: 1.00,  fiftyTwoWeekLow: 84.50, fiftyTwoWeekHigh: 122.40, beta: 1.14, qHistory: [0, 0, 0, 0, 0] },
  CAT:   { name: 'Caterpillar Inc.',               sector: 'Industrials',            exchange: 'NYSE',     price: 384.50, annualDiv: 5.64,  fiftyTwoWeekLow: 312.00, fiftyTwoWeekHigh: 418.00, beta: 1.12, qHistory: [0, 0, 0, 0, 0] },
  TRN:   { name: 'Trinity Industries, Inc.',       sector: 'Industrials',            exchange: 'NYSE',     price: 34.80,  annualDiv: 1.16,  fiftyTwoWeekLow: 26.20, fiftyTwoWeekHigh: 39.40, beta: 1.18, qHistory: [0, 0, 0, 0, 0] },
  UNP:   { name: 'Union Pacific Corporation',      sector: 'Industrials',            exchange: 'NYSE',     price: 238.90, annualDiv: 5.36,  fiftyTwoWeekLow: 218.00, fiftyTwoWeekHigh: 258.60, beta: 0.96, qHistory: [0, 0, 0, 0, 0] },
  NTR:   { name: 'Nutrien Ltd.',                   sector: 'Basic Materials',        exchange: 'NYSE',     price: 49.80,  annualDiv: 2.16,  fiftyTwoWeekLow: 43.90, fiftyTwoWeekHigh: 59.40, beta: 1.04, qHistory: [0, 0, 0, 0, 0] },
  LIN:   { name: 'Linde plc',                      sector: 'Basic Materials',        exchange: 'NASDAQ',   price: 452.10, annualDiv: 5.56,  fiftyTwoWeekLow: 408.00, fiftyTwoWeekHigh: 487.00, beta: 0.88, qHistory: [0, 0, 0, 0, 0] },
  UNH:   { name: 'UnitedHealth Group Inc.',        sector: 'Healthcare',             exchange: 'NYSE',     price: 534.20, annualDiv: 8.40,  fiftyTwoWeekLow: 448.00, fiftyTwoWeekHigh: 630.00, beta: 0.72, qHistory: [0, 0, 0, 0, 0] },
  JNJ:   { name: 'Johnson & Johnson',              sector: 'Healthcare',             exchange: 'NYSE',     price: 152.80, annualDiv: 4.96,  fiftyTwoWeekLow: 143.10, fiftyTwoWeekHigh: 168.80, beta: 0.56, qHistory: [0, 0, 0, 0, 0] },
  LLY:   { name: 'Eli Lilly and Company',          sector: 'Healthcare',             exchange: 'NYSE',     price: 812.40, annualDiv: 6.00,  fiftyTwoWeekLow: 688.00, fiftyTwoWeekHigh: 972.50, beta: 0.68, qHistory: [0, 0, 0, 0, 0] },
  KO:    { name: 'The Coca-Cola Company',          sector: 'Consumer Defensive',     exchange: 'NYSE',     price: 64.20,  annualDiv: 1.94,  fiftyTwoWeekLow: 58.10, fiftyTwoWeekHigh: 73.50, beta: 0.58, qHistory: [0, 0, 0, 0, 0] },
  PG:    { name: 'The Procter & Gamble Company',   sector: 'Consumer Defensive',     exchange: 'NYSE',     price: 171.40, annualDiv: 4.03,  fiftyTwoWeekLow: 152.40, fiftyTwoWeekHigh: 180.40, beta: 0.54, qHistory: [0, 0, 0, 0, 0] },
  COST:  { name: 'Costco Wholesale Corporation',   sector: 'Consumer Defensive',     exchange: 'NASDAQ',   price: 964.20, annualDiv: 4.64,  fiftyTwoWeekLow: 708.00, fiftyTwoWeekHigh: 998.00, beta: 0.84, qHistory: [0, 0, 0, 0, 0] },
  XOM:   { name: 'Exxon Mobil Corporation',        sector: 'Energy',                 exchange: 'NYSE',     price: 112.40, annualDiv: 3.96,  fiftyTwoWeekLow: 98.20, fiftyTwoWeekHigh: 126.30, beta: 0.82, qHistory: [0, 0, 0, 0, 0] },
  CVX:   { name: 'Chevron Corporation',            sector: 'Energy',                 exchange: 'NYSE',     price: 154.60, annualDiv: 6.52,  fiftyTwoWeekLow: 138.40, fiftyTwoWeekHigh: 168.90, beta: 0.86, qHistory: [0, 0, 0, 0, 0] },
  OXY:   { name: 'Occidental Petroleum Corp.',     sector: 'Energy',                 exchange: 'NYSE',     price: 51.20,  annualDiv: 0.88,  fiftyTwoWeekLow: 46.80, fiftyTwoWeekHigh: 71.10, beta: 1.18, qHistory: [0, 0, 0, 0, 0] },
  VOO:   { name: 'Vanguard S&P 500 ETF',           sector: 'Funds / ETFs',           exchange: 'NYSEArca', price: 558.40, annualDiv: 7.12,  fiftyTwoWeekLow: 458.00, fiftyTwoWeekHigh: 572.10, beta: 1.00, qHistory: [0, 0, 0, 0, 10] },
  SPY:   { name: 'SPDR S&P 500 ETF Trust',         sector: 'Funds / ETFs',           exchange: 'NYSEArca', price: 604.20, annualDiv: 7.20,  fiftyTwoWeekLow: 496.00, fiftyTwoWeekHigh: 618.40, beta: 1.00, qHistory: [0, 0, 0, 0, 0] },
  IVV:   { name: 'iShares Core S&P 500 ETF',       sector: 'Funds / ETFs',           exchange: 'NYSEArca', price: 607.80, annualDiv: 7.35,  fiftyTwoWeekLow: 499.00, fiftyTwoWeekHigh: 621.20, beta: 1.00, qHistory: [0, 0, 0, 0, 0] },
  QQQ:   { name: 'Invesco QQQ Trust',              sector: 'Funds / ETFs',           exchange: 'NASDAQ',   price: 528.60, annualDiv: 2.95,  fiftyTwoWeekLow: 416.00, fiftyTwoWeekHigh: 544.00, beta: 1.18, qHistory: [0, 0, 0, 0, 0] },
  QQQM:  { name: 'Invesco NASDAQ 100 ETF',         sector: 'Funds / ETFs',           exchange: 'NASDAQ',   price: 217.40, annualDiv: 1.24,  fiftyTwoWeekLow: 171.00, fiftyTwoWeekHigh: 224.00, beta: 1.18, qHistory: [0, 0, 0, 0, 0] },
  SCHD:  { name: 'Schwab US Dividend Equity ETF',  sector: 'Funds / ETFs',           exchange: 'NYSEArca', price: 28.90,  annualDiv: 1.04,  fiftyTwoWeekLow: 25.10, fiftyTwoWeekHigh: 29.85, beta: 0.78, qHistory: [0, 0, 0, 0, 0] },
  VTI:   { name: 'Vanguard Total Stock Market ETF',sector: 'Funds / ETFs',           exchange: 'NYSEArca', price: 298.40, annualDiv: 3.85,  fiftyTwoWeekLow: 244.00, fiftyTwoWeekHigh: 306.80, beta: 1.01, qHistory: [0, 0, 0, 0, 0] },
  BND:   { name: 'Vanguard Total Bond Market ETF', sector: 'Funds / ETFs',           exchange: 'NASDAQ',   price: 72.80,  annualDiv: 2.84,  fiftyTwoWeekLow: 70.10, fiftyTwoWeekHigh: 76.20, beta: 0.14, qHistory: [0, 0, 0, 0, 0] },
  TLT:   { name: 'iShares 20+ Year Treasury ETF',  sector: 'Funds / ETFs',           exchange: 'NASDAQ',   price: 89.40,  annualDiv: 3.92,  fiftyTwoWeekLow: 85.20, fiftyTwoWeekHigh: 101.60, beta: -0.10, qHistory: [0, 0, 0, 0, 0] },
  GLD:   { name: 'SPDR Gold Shares',               sector: 'Funds / ETFs',           exchange: 'NYSEArca', price: 246.20, annualDiv: 0,     fiftyTwoWeekLow: 184.00, fiftyTwoWeekHigh: 258.00, beta: 0.12, qHistory: [0, 0, 0, 0, 0] },
  'BTC-USD': { name: 'Bitcoin USD',                sector: 'Funds / ETFs',           exchange: 'CRYPTO',   price: 98400,  annualDiv: 0,     fiftyTwoWeekLow: 52500, fiftyTwoWeekHigh: 106800, beta: 1.75, qHistory: [0, 0, 0, 0, 0] }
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
  'Healthcare', 'Consumer Defensive', 'Energy', 'Funds / ETFs'
];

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
  'Funds / ETFs':           '#9aa5b5'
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
