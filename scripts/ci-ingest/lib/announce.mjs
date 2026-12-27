// Companies' own announcements to the SEC (Form 8-K), read into one line and a sentence or two for the news on Home.
// The words are the company's: the headline and first sentence of its press release, or the start of the filing itself.
// Whatever can't be read well falls back to a plain title for the kind of news, and routine paperwork is left out.

const C1 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';   // what filings mean by &#128; to &#159;
const NAMED = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', mdash: '—', ndash: '–', bull: '•', reg: '®', trade: '™', copy: '©', middot: '·', hellip: '…', eacute: 'é', egrave: 'è', uuml: 'ü', ouml: 'ö', auml: 'ä', ccedil: 'ç', ntilde: 'ñ', shy: '' };
export const decode = (s) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, dec, hex, name) => {
  if (name) { const c = NAMED[name.toLowerCase()]; return c == null ? all : /^[A-Z][a-z]/.test(name) ? c.toUpperCase() : c; }
  const n = dec ? Number(dec) : parseInt(hex, 16);
  return n >= 128 && n < 160 ? C1[n - 128] : n > 31 && n < 0x110000 ? String.fromCodePoint(n) : ' ';
});

/** The text of a filing page, one line per paragraph, heading or table row. */
export function textLines(html) {
  return decode(html.replace(/<(script|style|title|head|ix:header)\b[\s\S]*?<\/\1>/gi, ' ').replace(/\s+/g, ' ').replace(/<br\b[^>]*>\s*(?:<br\b[^>]*>\s*)+/gi, '\n').replace(/<br\b[^>]*>/gi, ' ')
    .replace(/<\/?(p|div|tr|h\d|li|table|ul|ol|hr)\b[^>]*>/gi, '\n').replace(/<\/t[dh]>/gi, ' ').replace(/<[^>]+>/g, ''))
    .replace(/[\u200b-\u200f\u2028-\u202e\u2060\ufeff\u00ad]/g, '').split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

/** New 8-K filings in the SEC's latest-filings feed (corrections, 8-K/A, are left out). One filing can be for several companies (`ciks`). */
export function parseFeed(atom) {
  const out = new Map();
  for (const [, entry] of atom.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const title = decode(entry.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '').match(/^8-K - (.*) \((\d+)\) \(Filer\)\s*$/);
    const summary = decode(entry.match(/<summary\b[^>]*>([\s\S]*?)<\/summary>/)?.[1] || ''), acc = summary.match(/AccNo:\s*(?:<\/b>)?\s*([\d-]{20})/)?.[1];
    if (!title || !acc) continue;
    const cik = String(Number(title[2])); if (out.has(acc)) { out.get(acc).ciks.push(cik); continue; }
    out.set(acc, { accession: acc, cik, ciks: [cik], at: entry.match(/<updated>([^<]+)</)?.[1] || null, items: [...summary.matchAll(/Item (\d\.\d\d)/g)].map(m => m[1]) });
  }
  return [...out.values()];
}
/** The same from one company's own list (data.sec.gov/submissions), since a day. */
export function parseCompany(json, since) {
  const r = json.filings?.recent || {}, cik = String(Number(json.cik));
  return (r.form || []).flatMap((form, i) => form === '8-K' && r.filingDate[i] >= since ? [{ accession: r.accessionNumber[i], cik, at: r.acceptanceDateTime[i], items: String(r.items[i] || '').split(',').filter(Boolean), main: r.primaryDocument[i] }] : []);
}

export const folder = (cik, accession) => `https://www.sec.gov/Archives/edgar/data/${cik}/${accession.replace(/-/g, '')}`;
export const headersUrl = (cik, accession) => `${folder(cik, accession)}/${accession}-index-headers.html`;
/** The names of the filing itself and of the press release that came with it, from its list of documents. */
export function documents(headers) {
  const docs = [...headers.replace(/&lt;/g, '<').replace(/&gt;/g, '>').matchAll(/<TYPE>([^\s<]+)[\s\S]*?<FILENAME>([^\s<]+)/g)].map(m => ({ type: m[1], file: m[2] }));
  const page = (d) => /\.html?$/i.test(d.file) && /^[\w.-]+$/.test(d.file);
  return { main: docs.find(d => d.type === '8-K' && page(d))?.file || null, press: docs.find(d => /^EX-99(\.0?1)?$/.test(d.type) && page(d))?.file || docs.find(d => /^EX-99/.test(d.type) && page(d))?.file || null };
}

// What each kind of news is about, most telling first. `say` is the title when the company's own headline can't be read.
const TOPICS = [
  ['1.03', 'bankruptcy', (n) => `${n} reported a bankruptcy filing`],
  ['4.02', 'restated', (n) => `${n}: earlier results can’t be relied on`],
  ['5.01', 'control', (n) => `${n} has a new controlling owner`],
  ['2.01', 'deal', (n) => `${n} completed a major purchase or sale`],
  ['2.02', 'results', (n) => `${n} reported its results`],
  ['1.01', 'deal', (n) => `${n} signed a major agreement`],
  ['1.02', 'deal', (n) => `${n} ended a major agreement`],
  ['5.02', 'people', (n) => `${n}: change in leadership`],
  ['1.05', 'security', (n) => `${n} reported a cybersecurity incident`],
  ['2.05', 'cuts', (n) => `${n} is closing or cutting part of its business`],
  ['2.06', 'writedown', (n) => `${n} wrote down the value of some assets`],
  ['3.01', 'listing', (n) => `${n}: notice about its stock listing`],
  ['4.01', 'auditor', (n) => `${n} is changing its auditor`],
  ['8.01', 'update'], ['7.01', 'update']
];
export const topicOf = (items) => TOPICS.find(([code]) => items.includes(code)) || null;

const MONTH = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const DATE = new RegExp(`\\b${MONTH}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+20\\d\\d`, 'i');
// Letterheads, contacts and file names above the headline.
const NOISE = /^\W*$|^ex(hibit)?[\s.-]*99|\.html?\b|@|www\.|https?:|\b(news|press|media|earnings)\s+release\b.{0,40}$|immediate\s+release|\bcontacts?\b|investor\s+relations|media\s+(relations|inquiries)|\(?\d{3}\)?[\s.–-]\d{3}[\s.–-]\d{4}|\b[A-Z]{2}\s+\d{5}\b|^page \d|^news$|a\.?m\.? ET/i;
const BULLET = /^[•▪◦●■○·*➢►§]|^[—–-]\s|^o[A-Z]/;
const VERB = /\b(announc|report|declar|name[sd]?\b|appoint|elect|complet|acquir|launch|enter|clos|rais|updat|provid|reaffirm|deliver|post(s|ed)\b|expand|agree|sign|join|retir|step|reinstat|add(s|ed)\b|submit|secur|outlin|commenc|authoriz|increas|receiv|win(s|ning)?\b|sustain|intend|intention|initiat|terminat|settl|resign|promot|nominat|succe|combin|creat|accelerat|transition|divest|sell|sale of|separat|spin|split|merg|approv|clear|recall|suspend|cut|lower|withdraw|revis|extend|select|partner|collaborat|invest|build|open|power|achiev|grow|grew|advanc|reach|surpass|exceed|set[s]?\b|welcom|form[s]?\b|unveil|introduc|plan|leav|depart|return|rejoin|continu|strengthen|end[s]?\b)/i;
/** Borrowing, meetings, plans and calendar notes: true, but not news to someone who owns the stock. */
const ROUTINE = /\bnotes\b.{0,60}\b(offering|due|exchange|redemption|tender)|\b(offering|pricing|redemption|issuance|sale) of\b.{0,80}\b(notes|bonds|debentures|securities|depositary)|principal amount|\b(credit|loan|underwriting|purchase|indenture|registration rights|equity distribution|guaranty) agreement|\bcredit (facility|and guaranty)|\bindenture\b|blackout|rate case|\b(to|will) (present|speak|participate|host|webcast|hold|announce)\b|conference call|webcast|(slide|investor) presentation|presentation of|reporting changes|segment reporting|at the .{0,70}\bconference\b|annual meeting|charge-off|write-off|delinquency|pro forma|inducement (grant|award)|filing this|hereby furnish|certificate of|articles of|Rule 16a|change in control with/i;
// An update without a press release has to be about something an owner would want to know.
const NEWSY = /\b(dividends?|repurchase|buyback|acqui(re[sd]?|ring|sition)|merger?|business combination|separat\w+|spin-?off|divest\w*|settle\w*|lawsuits?|litigation|court|jury|verdict|investigation|subpoena|recall\w*|approv\w+|FDA|terminat\w+|expects|guidance|outlook|auction|outage|strike|layoffs?|workforce|restructur\w+|tariffs?|awarded)\b/i;
const LEADERS = /\b(resign|appoint|elect|retire|step(ped|ping|s)? down|depart|succeed|promot|terminat|not (to )?stand|named\b|join)/i, PAY = /\b(compensation|equity (award|incentive)|incentive (award|plan)|stock (option|unit|award)|performance stock|award to|bonus|salary|severance|deferred|change in control)/i;

const ABBREV = /(?:\b(?:Inc|Corp|Co|Ltd|Cos|Bros|L\.P|N\.V|S\.A|U\.S|U\.K|E\.U|D\.C|Mr|Ms|Mrs|Dr|Jr|Sr|St|No|vs|approx|Calif|Mass|Conn|Wash|Minn|Tenn|Ill|Fla|Tex|Ariz|Colo|Va|Pa|Ga|Mich|Wis|Jan|Feb|Mar|Apr|Aug|Sept?|Oct|Nov|Dec|e\.g|i\.e|Consol)|\b[A-Z])\.$/;
export function sentences(text) {
  const out = [];
  for (const part of text.split(/(?<=[.!?][”"’)]?)\s+(?=[“"‘(]?[A-Z0-9$])/)) if (out.length && ABBREV.test(out.at(-1))) out[out.length - 1] += ` ${part}`; else out.push(part);
  return out;
}
/** Fits a text into `max` characters, at a word, with an ellipsis. */
export const cut = (s, max) => s.length <= max ? s : `${s.slice(0, max - 1).replace(/[\s,;:–—-]+\S*$/, '')}…`;
// "(NYSE: KO)" and "(the “Company”)" help lawyers, not readers.
const tidy = (s) => s.replace(/\s*\((?:[^()]*(?:NYSE|Nasdaq|TSX|LSE|Euronext|OTC|Cboe)[^()]*|(?:or |the |each |collectively|together|hereinafter|as amended)?[^()]{0,40}[“"][^()]*)\)/gi, '').replace(/\s*\(cc\)\d?/g, ' in constant currency').replace(/\((?:\d{1,2}|[a-z])\)\d?|[®™*†‡]/g, '').replace(/\s+([,.;])/g, '$1').replace(/^[\s—–.…-]+|[\s—–-]+(?=\.?$)/g, '').replace(/\s+/g, ' ').trim();

/** A headline in capitals, in the case its own text uses: "COSTCO WHOLESALE CORPORATION DECLARES…" becomes "Costco Wholesale Corporation declares…". */
export function calm(title, body) {
  const letters = title.replace(/[^A-Za-z]/g, ''), caps = letters.replace(/[^A-Z]/g, '').length;
  if (!letters || caps / letters.length < .6) return title.replace(/\b[A-Z]{4,}\b/g, w => VERB.test(w) ? w.charAt(0) + w.slice(1).toLowerCase() : w);   // "Amgen SECURES Pathway"
  const seen = new Map();
  for (const m of body.matchAll(/(^|[\s“"‘(—–/-])([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ’'&]*(?:\.[A-Z]\.)*)(?=[\s,.;:)”"’!?®™/—–-]|$)/g)) {
    const word = m[2], key = word.toLowerCase().replace(/’/g, "'"), forms = seen.get(key) || new Map(); seen.set(key, forms.set(word, (forms.get(word) || 0) + 1));
  }
  const form = (word) => {
    const forms = seen.get(word.toLowerCase().replace(/’/g, "'")); if (!forms) return word.length <= 1 ? word : null;
    if (forms.has(word.toLowerCase())) return word.toLowerCase();
    // Capitals only count when the text never writes the word another way (AI, EPS, NVIDIA).
    const mixed = [...forms].filter(([w]) => w !== w.toUpperCase() || forms.size === 1).sort((a, b) => b[1] - a[1])[0]?.[0];
    return !mixed || mixed === mixed.toUpperCase() && mixed.length > 3 && VERB.test(mixed) ? null : mixed;
  };
  const out = title.replace(/[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ’']*(?:\.[A-Z]\.)*/g, (w) => w !== w.toUpperCase() ? w : form(w) ?? w.toLowerCase());
  return out.charAt(0).toUpperCase() + out.slice(1);
}

/** Some releases are pictures of pages with all their text in one run; this puts the line breaks back where they matter. */
const unrun = (l) => l.length < 900 ? [l] : l.replace(/(\bimmediate(?: release)?|\S@\S+\.\w{2,4})\s+(?=[A-Z])/gi, '$1\n').replace(/\s+(?=•)/g, '\n').replace(new RegExp(`\\s+(?=(?:[A-Z][A-Za-z.]+,? ){1,4}\\(?${MONTH}\\.? \\d{1,2}, 20\\d\\d\\s*[-–—(])`, 'g'), '\n').replace(/([A-Z]{4,}) (?=[A-Z][a-z]+ [A-Z]?[a-z]+ [a-z])/g, '$1\n').split('\n');

/** The press release's headline and its first sentence; '' for what isn't laid out like one. */
export function readPress(html, name = '') {
  const lines = textLines(html).slice(0, 160).flatMap(unrun);
  // The story starts with "ATLANTA, Dec. 9, 2026 – The Coca-Cola Company today announced…".
  const start = lines.findIndex((l, i) => i < 60 && l.length > 110 && !BULLET.test(l) && !NOISE.test(l.slice(0, 60)) && (DATE.test(l.slice(0, 190)) || /\btoday\b.{0,40}\b(announc|report|declar|releas|said|publish)|\b(announc|report|declar)\w* today\b/i.test(l)));
  const top = [];
  let open = false;   // whether the next line can carry on the one before
  for (const l of lines.slice(0, start < 0 ? 25 : start)) {
    if (NOISE.test(l) || BULLET.test(l) || DATE.test(l) && l.replace(DATE, '').length < 30) { open = false; continue; }
    if (open && (/\b(the|of|for|and|to|in|with|at|a|an|on|by|from|its)$|[—–-]$/i.test(top.at(-1)) || /^(and|of|for|to|in|with|at|on|by|from|its|as)\b/i.test(l) || /^[a-z(]/.test(l))) top[top.length - 1] += ` ${l}`; else top.push(l);
    open = true;
  }
  // Without a story to stand above, or in three words, a headline has to name the company.
  const own = (name.match(/[A-Za-z]{2,}/)?.[0] || '\n').toLowerCase(), prose = (l) => l.length > 120 && /, which\b/.test(l) || l.length > 180 && /\.$/.test(l);
  const headline = (l) => l.length >= 18 && l.length <= 260 && VERB.test(l) && !prose(sentences(l)[0]) && (start >= 0 ? l.split(' ').length > 3 || l.toLowerCase().includes(own) : l.length < 130 && l.toLowerCase().includes(own));
  const told = lines.slice(Math.max(start, 0)).join(' ').slice(0, 40000), found = top.find(headline) || '';
  const story = lines.slice(Math.max(start, 0)).filter(l => l.length > 60 && !BULLET.test(l));
  const first = start < 0 ? '' : tidy(sentences(undate(story[0] || ''))[0] || '');
  const named = (t) => name.length > 3 ? t.replace(new RegExp(`(?<![\\w])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w])`, 'i'), name) : t;   // "Realty income announces…"
  return { title: named(tidy(sentences(calm(found, told))[0] || '').replace(/[;:,.\s]+$/, '')), first: /:$|\bthe following\b/i.test(first) ? '' : first, lines };
}
// Takes "ATLANTA, Dec. 9, 2026 (GLOBE NEWSWIRE) –" off the front, with or without the date.
const undate = (s) => s.replace(new RegExp(`^.{0,110}?\\b${MONTH}\\.?\\s+\\d{1,2},?\\s+20\\d\\d\\)?\\s*(?:\\([^)]{2,60}\\)|/[^/]{2,50}/)?\\s*(?:[-–—―:…]+|\\.{1,3})?\\s*(?=\\S{2,}.{60})`, 'i'), '')
  .replace(/^(?:[A-Z][A-Z.&’' ]{2,40}(?:, [A-Z][A-Za-z.]+)?\s*[-–—]{1,2}\s*)?(?:\([A-Z][A-Za-z ]{2,30}\)\s*[-–—]*\s*)?(?=[A-Z])/, (lead) => /[-–—)]\s*$/.test(lead) ? '' : lead);

// Sales and profit per share in the company's own sentences. Forecasts, table rows and adjusted-only figures are passed over.
const MONEY = /[$€£]\s?[\d,.]+\s*(billion|million|trillion|[BM]\b)/i, CHANGE = /\d\s*(%|percent)/i;
const AHEAD = /\b(expect|outlook|guidance|anticipat|forecast|project(s|ed|ing)\b|will be|range of|target|estimate|planning)|^the impact of/i;
const SALES = /\b(revenues?|net sales|total sales|sales)\b/i, SHARE = /\b(per (diluted |common |basic )?(common )?share|EPS)\b/i;
const TABLE = /[$€£]\s+\(?\d|[$€£][\d,.]+\)?\s+[$€£(\d]/, SPANS = /\b(three|six|nine|twelve)[- ]months?\b.*\b(three|six|nine|twelve)[- ]months?\b/i;
// "Total revenue", "Third quarter net sales": the whole company's, not one product line's.
const WHOLE = /^(?:[\s:,]|the|company|we|today|has|posted|reported|delivered|achieved|record|total|net|consolidated|worldwide|gaap|quarterly|(?:first|second|third|fourth)|quarter(?:ly)?|q[1-4]|fiscal|year|20\d\d|for|in|of|and|operating|inc\.|corporation|corp\.)*$/i;
export function resultText(press, name = '') {
  const parts = press.lines.slice(0, 120).flatMap(l => l.length > 1400 ? [] : sentences(undate(l).replace(BULLET, '').trim())).map(tidy)
    .filter(s => s.length > 24 && s.length < 330 && !AHEAD.test(s) && !TABLE.test(s) && !SPANS.test(s) && !/[“”"]/.test(s));
  const sale = parts.filter(s => SALES.test(s.slice(0, 200)) && MONEY.test(s) && !/\b(non-GAAP|adjusted|organic)\b/i.test(s.slice(0, 60))), names = new Set(name.toLowerCase().split(/[^a-z]+/)), whole = sale.filter(s => WHOLE.test(s.slice(0, s.search(SALES)).split(' ').filter(w => !names.has(w.toLowerCase())).join(' '))), moved = sale.filter(s => CHANGE.test(s));
  const sales = whole.find(s => CHANGE.test(s)) || whole.find(s => /\b(revenues?|sales)\b.{0,30}?(:|\bof\b|\bwas\b|\bwere\b|\btotaled\b)/i.test(s)) || moved.find(s => s.search(SALES) < 90) || moved[0];
  const share = parts.find(s => s !== sales && SHARE.test(s) && /[$€£]\(?\d+\.\d\d/.test(s) && !/^.{0,25}\b(non-GAAP|adjusted|core)\b/i.test(s) && !/dividend/i.test(s));
  const both = [sales, share].filter(Boolean).map(s => `${s.charAt(0).toUpperCase()}${s.slice(1).replace(/[;,.]$/, '')}.`);
  return both.length === 2 && both.join(' ').length > 320 ? cut(both[0], 320) : cut(both.join(' '), 320);
}

// What the company now expects of the year or quarter ahead, against what it said before: 'raised', 'lowered', 'withdrew' or 'kept'.
// Only when it says so itself, about its guidance. Both directions at once, or anything unclear, is null.
const PLAN = '(?:guidance|outlook|forecasts?|financial targets?)', NEAR = '(?:(?!\\b(?:dividends?|repurchase|buyback|capital expenditures?|and (?:rais|increas|lower|cut|reduc))\\b)[^.;]){0,90}?';
const GUIDES = [['raised', 'rais(?:e[sd]?|ing)|increas(?:e[sd]|ing)|lift(?:s|ed|ing)|boost(?:s|ed|ing)|hik(?:es|ed|ing)'], ['lowered', 'lower(?:s|ed|ing)|cut(?:s|ting)?|reduc(?:e[sd]|ing)|trim(?:s|med|ming)'], ['withdrew', 'withdr[ae]w(?:s|n|ing)?|suspend(?:s|ed|ing)'], ['kept', 'reaffirm(?:s|ed|ing)|reiterat(?:e[sd]|ing)|maintain(?:s|ed|ing)|affirm(?:s|ed|ing)|confirm(?:s|ed|ing)']]
  .map(([word, verbs]) => [word, new RegExp(`\\b(?:${verbs})\\b${NEAR}\\b${PLAN}\\b|\\b${PLAN}\\s+(?:(?:is|was|has been|for)\\b[^.;]{0,40}?)?\\b(?:${word === 'kept' ? 'reaffirmed|reiterated|maintained' : word === 'withdrew' ? 'withdrawn|suspended' : word === 'raised' ? 'raised|increased' : 'lowered|cut|reduced'})\\b`, 'i')]);
export function guidance(press) {
  // Its past quarters, what others forecast and the legal notes don't count.
  const said = [press.title, ...press.lines.slice(0, 60).flatMap(l => l.length > 1400 ? [] : sentences(l))].filter(s => s && s.length < 420 && !/\b(forward-looking|no obligation|undertakes?|previously (?:raised|lowered|increased|withdr)|last quarter|analysts?|assum(?:es|ing|ption))\b/i.test(s));
  const found = new Set(said.flatMap(s => GUIDES.filter(([, re]) => re.test(s)).map(([word]) => word))), moved = [...found].filter(w => w !== 'kept');
  return moved.length > 1 ? null : moved[0] || (found.has('kept') ? 'kept' : null);
}

const HEADINGS = { '1.01': 'Entry into a Material Definitive Agreement', '1.02': 'Termination of a Material Definitive Agreement', '1.03': 'Bankruptcy or Receivership', '1.05': 'Material Cybersecurity Incidents', '2.01': 'Completion of Acquisition or Disposition of Assets', '2.05': 'Costs Associated with Exit or Disposal Activities', '2.06': 'Material Impairments', '3.01': 'Notice of Delisting or Failure to Satisfy a Continued Listing Rule or Standard; Transfer of Listing', '4.01': 'Changes in Registrant’s Certifying Accountant', '4.02': 'Non-Reliance on Previously Issued Financial Statements or a Related Audit Report or Completed Interim Review', '5.01': 'Changes in Control of Registrant', '5.02': 'Departure of Directors or Certain Officers; Election of Directors; Appointment of Certain Officers; Compensatory Arrangements of Certain Officers' };
/** What the filing itself says under one of its items, sentence by sentence, without the official heading. */
export function readItem(html, code) {
  const lines = textLines(html), at = lines.findIndex(l => new RegExp(`^item\\s*${code.replace('.', '\\.')}`, 'i').test(l)); if (at < 0) return [];
  const rest = lines.slice(at, at + 40), end = rest.findIndex((l, i) => i && /^item\s*\d\.\d\d|^signatures?\b/i.test(l)), words = (HEADINGS[code] || '').split(/[^A-Za-z]+/).filter(Boolean);
  const heading = new RegExp(`^\\s*item\\s*${code.replace('.', '\\.')}\\W*(?:${words.map(w => `${w.replace(/s$/, '')}s?`).join('[^A-Za-z]+')})?\\W*`, 'i');
  // The heading can run over several lines, and a paragraph can have a small title of its own above it.
  const text = (end < 0 ? rest : rest.slice(0, end)).join('\n').replace(heading, '').split('\n').filter(l => /[.;:,”)]$/.test(l.trim()) || l.length > 140).join(' ').replace(/(^|\s)\(?[a-g]\)\s+/g, ' ').replace(/\s-\s?\d+\s?-(?=\s|$)/g, ' ').trim();
  const said = sentences(text).map(tidy).filter(s => s.length > 40 && !/incorporated (herein )?by reference|set forth (in|under|below|above)|furnished|attached (hereto )?as exhibit|press release/i.test(s));
  // "As previously disclosed, …" is old news, unless the next sentence leans on it.
  const old = /^as (?:previously|already) (?:disclosed|announced|reported)(?: (?:on|by)[^,]*(?:, 20\d\d)?)?,?\s*/i, plain = (s) => { const t = s.replace(old, '').replace(/^(?:and|or|accordingly),?\s+(?=[A-Z]|the\b)/i, ''); return t.charAt(0).toUpperCase() + t.slice(1); };
  return (said.length > 1 && old.test(said[0]) && !/^(the transaction|this|these|such|it|they)\b|\b(both|the) (companies|parties)\b/i.test(said[1].slice(0, 90)) ? said.slice(1) : said).map(plain);
}
const ended = (s) => /[.!?…”)]$/.test(s) ? s : `${s}.`;
/** The first sentence and as many of the next ones as fit, starting with the one that says how it ended. */
const DECIDED = /\b(terminated|dismissed|settled|rejected|withdr[ae]wn?|cancell?ed|abandoned)\b/i;
function fit(list, max) {
  let all = list[0] || '';
  const rest = list.slice(1, 4), key = rest.findIndex(s => DECIDED.test(s));
  for (const s of key > 0 ? rest.slice(key) : rest.slice(0, 2)) if (all.length + s.length < max) all += ` ${s}`; else break;
  return cut(all, max);
}

/** One announcement as a news item, or null when it's routine or can't be told in a sentence or two. */
export function announcement({ items, name, main, press }) {
  const topic = topicOf(items); if (!topic || items.includes('5.04')) return null;   // 5.04: a pause in trading by the retirement plan
  const [code, kind, say] = topic, release = press ? readPress(press, name) : null, title = release?.title || '';
  // Results get the same title for every company, then its own sentences with the numbers.
  if (kind === 'results' && (!title || /result|quarter|earning|financial|revenue|sales|profit|income|\bEPS\b|fiscal|guidance|\bQ[1-4]\b/i.test(title))) {
    const start = `${title} ${release?.lines.slice(0, 40).join(' ') || ''}`;
    const which = /(fourth|4th)[- ]quarter|\bQ4\b/i.test(title) && /full[- ]year|fiscal|year[- ]end|\bannual/i.test(title) ? 'its quarter and year' : /quarter|\bQ[1-4]\b/i.test(start) ? 'its quarter' : 'its results';
    const guide = { raised: ' and raised its guidance', lowered: ' and lowered its guidance', withdrew: ' and withdrew its guidance', kept: ' and kept its guidance' }[release && guidance(release)] || '';
    return { title: `${name} reported ${which}${guide}`, body: release && (resultText(release, name) || (/\d\s*%|[$€£]\d/.test(title) ? `${title}.` : '')) || null };
  }
  if (title) return ROUTINE.test(title) ? null : { title: cut(title, 170), body: release.first.length > 30 ? ended(cut(release.first, 280)) : null };
  // No headline: a plain title, and what the filing (or the release's first sentence) says.
  const own = kind === 'update' && release?.first ? [release.first] : main ? readItem(main, code) : [], all = own.join(' ');
  if (!own.length || ROUTINE.test(own[0]) || kind === 'update' && !NEWSY.test(all.slice(0, 600)) || kind === 'people' && (!LEADERS.test(own[0]) || PAY.test(own[0].slice(0, 260)) && !/\b(resign|retire|step)/i.test(own[0]))) return null;
  return { title: say ? say(name) : `${name}: company update`, body: ended(fit(own, kind === 'people' ? 260 : 450)) };
}
