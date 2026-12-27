// Company names the way people say them. The SEC's list has legal names in capitals ("COSTCO WHOLESALE CORP /NEW").
const SAID = Object.fromEntries((`AAPL=Apple|AMZN=Amazon|META=Meta|NVDA=NVIDIA|MU=Micron|JPM=JPMorgan Chase|AMD=AMD|CSCO=Cisco|PLTR=Palantir|COST=Costco|PG=Procter & Gamble|KO=Coca-Cola|GE=GE Aerospace|GEV=GE Vernova|GEHC=GE HealthCare|UNH=UnitedHealth|
ANET=Arista Networks|PM=Philip Morris|TMO=Thermo Fisher|IBM=IBM|CRWD=CrowdStrike|TM=Toyota|WFC=Wells Fargo|GS=Goldman Sachs|DIS=Disney|LRCX=Lam Research|DELL=Dell|BABA=Alibaba|VZ=Verizon|GILD=Gilead|ARM=Arm|MCD=McDonald’s|PEP=PepsiCo|ABT=Abbott|C=Citi|KLAC=KLA|TMUS=T-Mobile|
NEE=NextEra Energy|QCOM=Qualcomm|NVO=Novo Nordisk|DE=Deere|SCHW=Charles Schwab|T=AT&T|COP=ConocoPhillips|TJX=TJX|ISRG=Intuitive Surgical|MRVL=Marvell|BUD=Anheuser-Busch InBev|IBKR=Interactive Brokers|STX=Seagate|VRTX=Vertex|UBER=Uber|SPOT=Spotify|CRM=Salesforce|ADP=ADP|LOW=Lowe’s|
PH=Parker-Hannifin|BMY=Bristol Myers Squibb|BKNG=Booking|ABNB=Airbnb|SO=Southern Company|TSM=TSMC|PBR=Petrobras|REGN=Regeneron|HCA=HCA Healthcare|MAR=Marriott|COF=Capital One|MPC=Marathon Petroleum|MRSH=Marsh McLennan|PSX=Phillips 66|UPS=UPS|MMM=3M|CMCSA=Comcast|BNY=BNY|GLW=Corning|
CVNA=Carvana|EMR=Emerson|MNST=Monster Beverage|TT=Trane|JCI=Johnson Controls|SPG=Simon Property|RCL=Royal Caribbean|MCO=Moody’s|SHW=Sherwin-Williams|USB=U.S. Bank|ING=ING|NOW=ServiceNow|EPD=Enterprise Products|MDLZ=Mondelez|TRV=Travelers|HLT=Hilton|CDNS=Cadence|MELI=MercadoLibre|DASH=DoorDash|
CL=Colgate-Palmolive|GM=GM|RSG=Republic Services|HON=Honeywell|FDX=FedEx|ORLY=O’Reilly|VRT=Vertiv|TDG=TransDigm|MPWR=Monolithic Power|APO=Apollo|HOOD=Robinhood|ET=Energy Transfer|GWW=Grainger|DLR=Digital Realty|APD=Air Products|NU=Nubank|HPE=Hewlett Packard Enterprise|HPQ=HP|NDAQ=Nasdaq|KMB=Kimberly-Clark|
EW=Edwards Lifesciences|PSA=Public Storage|OKE=ONEOK|IDXX=IDEXX|BDX=BD|MET=MetLife|O=Realty Income|PCAR=PACCAR|AME=AMETEK|DAL=Delta Air Lines|KEYS=Keysight|OXY=Occidental|A=Agilent|LHX=L3Harris|TFC=Truist|F=Ford|NKE=Nike|WAB=Wabtec|KDP=Keurig Dr Pepper|AZO=AutoZone|CMG=Chipotle|SE=Sea|
PYPL=PayPal|LYV=Live Nation|EBAY=eBay|ROP=Roper|IQV=IQVIA|RKT=Rocket|VEEV=Veeva|XYZ=Block|YUM=Yum! Brands|ED=Con Edison|KR=Kroger|AIG=AIG|CBRE=CBRE|MLM=Martin Marietta|NTAP=NetApp|CBOE=Cboe|SYY=Sysco|PRU=Prudential|EL=Estée Lauder|PEG=PSEG|JD=JD.com|MCHP=Microchip|DHI=D.R. Horton|UAL=United Airlines|
HSY=Hershey|WTW=Willis Towers Watson|PCG=PG&E|LH=Labcorp|DG=Dollar General|DLTR=Dollar Tree|AWK=American Water|TTWO=Take-Two|RBLX=Roblox|COIN=Coinbase|SOFI=SoFi|GME=GameStop|AMC=AMC|BBY=Best Buy|LULU=Lululemon|WBD=Warner Bros. Discovery|RIVN=Rivian|LCID=Lucid|PINS=Pinterest|SNAP=Snap|ZM=Zoom|LUV=Southwest Airlines|
AAL=American Airlines|K=Kellanova|KHC=Kraft Heinz|GIS=General Mills|STZ=Constellation Brands|TROW=T. Rowe Price|MSTR=Strategy|INTC=Intel|VICI=VICI Properties|MAIN=Main Street Capital|ARCC=Ares Capital|WPC=W. P. Carey|EPR=EPR Properties|ADC=Agree Realty|CLX=Clorox|SJM=J.M. Smucker|CPB=Campbell’s|BLK=BlackRock|MSFT=Microsoft|
AZN=AstraZeneca|MCK=McKesson|MUFG=MUFG|RIO=Rio Tinto|HDB=HDFC Bank|IBN=ICICI Bank|BAESY=BAE Systems|FCX=Freeport-McMoRan|DB=Deutsche Bank|AMX=América Móvil|MO=Altria|SONY=Sony|PNC=PNC|CI=Cigna|NWSA=News Corp|WM=WM`).replace(/\n/g, '').split('|').map(x => x.split('=')));

const LEGAL = /(?:[\s,]+(?:&\s*)?(?:inc|incorporated|corp|corporation|co|company|companies|cos|ltd|limited|public ltd co|plc|p\.l\.c|llc|l\.?p|n\.?v|s\.?a|s\.?e|a\.?g|a\.?b|asa|s\.?p\.?a|a\/s|holdings?|n\.a|the)\.?)+$/i, SMALL = new Set(['OF', 'AND', 'THE', 'FOR', 'DE', 'IN', 'ON', 'AT']);
/** "STARBUCKS CORP" → "Starbucks". Short words without vowels, and the ticker itself, stay in capitals. */
export function companyName(ticker, legal) {
  if (SAID[ticker]) return SAID[ticker];
  const bare = String(legal || '').replace(/\s*[/\\][A-Z. ]{2,5}[/\\]?\s*$|\/\s*$/i, '').trim().replace(LEGAL, '').replace(/[\s,/]+$/, '') || String(legal || ticker);
  return /[a-z]/.test(bare) && !/\b[A-Z]{5,}\b/.test(bare) ? bare : bare.split(' ').map((w, i) => w === ticker || w.length < 4 && !/[AEIOUY]/.test(w) || /\d|&/.test(w) ? w : i && SMALL.has(w) ? w.toLowerCase() : w.toLowerCase().replace(/(^|[-'’.])([a-z])/g, (m, a, b) => a + b.toUpperCase())).join(' ');
}

/** The SEC's list of companies and tickers, largest first: SEC number → { tickers, name, rank }. A company's first ticker is its main one. */
export function companyList(json) {
  const out = new Map();
  for (const r of Object.values(json)) {
    const cik = String(r.cik_str), ticker = String(r.ticker).toUpperCase();
    if (out.has(cik)) out.get(cik).tickers.push(ticker); else out.set(cik, { tickers: [ticker], name: companyName(ticker, r.title), rank: out.size + 1 });
  }
  return out;
}
