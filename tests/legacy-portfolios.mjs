// Historical holdings used to test migration and risk calculations.
export const PORTFOLIO_PRESETS = {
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
    accounts: [],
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
