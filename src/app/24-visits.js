// =========================================================================
// PAGE-VIEW COUNTING — anonymous: a random id kept in this browser, the page, and the referring site
// =========================================================================
let lastTrackedPath = null, trackedReferrer = false;
// Visits wait until we know who is signed in, so an admin's first page view isn't counted.
// A browser that has been used as an admin is never counted again, signed in or not. A member's account used there is still noted,
// so Studio can tell which accounts are an admin's own and leave them out of its numbers.
let trackAuthKnown = false, pendingViews = [];
setTimeout(() => { trackAuthKnown = true; flushPageViews(); settleProPage(); }, 10_000); // in case sign-in never reports back
// True on a fresh page load until we know who is signed in and which plan they have.
const planPending = () => Boolean(supabaseClient) && (!trackAuthKnown || accountPlan.status === 'loading');
const isStaffBrowser = () => { try { return localStorage.getItem('folio_staff') === '1'; } catch { return false; } };
const isStaffAccount = () => Boolean(accountPlan.user) && localStorage.getItem('folio_staff_marked') === visitorId();   // only once the database knows this browser, so it can't count
function visitorId() {
  let vid = localStorage.getItem('folio_vid');
  if (!vid || vid.length < 8) { vid = (crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`).slice(0, 64); localStorage.setItem('folio_vid', vid); }
  return vid;
}
// Phone, tablet or computer, from what the browser says about itself. No fingerprinting: just the kind.
function deviceKind() {
  try {
    const ua = navigator.userAgent || '';
    if (/iPad|Tablet|PlayBook|Silk|Kindle/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) return 'tablet';
    if (navigator.userAgentData?.mobile || /Mobi|iPhone|iPod|Android/i.test(ua)) return 'mobile';
    return 'desktop';
  } catch { return 'desktop'; }
}

// Time on page: counts only while the page is on screen, and reports when the visitor moves to
// another page, hides the tab or leaves. Uses a keepalive request so it still goes out on close.
const pageTimer = {
  view: null, visitor: null, member: null, shown: 0, since: 0, sent: 0,
  start(visitor) {
    this.flush();
    if (!globalThis.crypto?.randomUUID) { this.view = null; return null; }
    this.view = crypto.randomUUID(); this.visitor = visitor; this.member = accountPlan.user?.id || null; this.shown = 0; this.sent = 0;
    this.since = document.visibilityState === 'visible' ? Date.now() : 0;
    return this.view;
  },
  seconds() { return Math.round((this.shown + (this.since ? Date.now() - this.since : 0)) / 1000); },
  pause() { if (this.since) { this.shown += Date.now() - this.since; this.since = 0; } },
  resume() { if (this.view && !this.since) this.since = Date.now(); },
  // Sends the time so far; the database keeps the larger of what it has and what's sent.
  flush() {
    if (!this.view || !supabaseClient) return;
    const secs = Math.min(1800, this.seconds());
    if (secs < 1 || secs === this.sent) return;
    this.sent = secs;
    try {
      fetch(`${SUPABASE_URL}/rest/v1/rpc/record_view_time`, {
        method: 'POST', keepalive: true,
        headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_view: this.view, p_visitor: this.visitor, p_seconds: secs })
      }).catch(() => {});
    } catch { /* counting must never get in the way */ }
  },
  // Someone who logs in on the page they're on takes that view with them, so the day counts as a member's. Sent as them.
  claim() {
    if (!this.view || this.member || !accountPlan.user) return;
    this.member = accountPlan.user.id;
    supabaseClient.rpc('record_view_time', { p_view: this.view, p_visitor: this.visitor, p_seconds: Math.min(1800, this.seconds()) }).then(() => {}, () => {});
  }
};
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { pageTimer.pause(); pageTimer.flush(); } else pageTimer.resume();
});
addEventListener('pagehide', () => { pageTimer.pause(); pageTimer.flush(); });

function trackPageView(path) {
  if (!supabaseClient || location.protocol === 'file:' || navigator.doNotTrack === '1' || accountPlan.isAdmin) return;
  const clean = String(path || '/').split('?')[0].slice(0, 120) || '/';
  if (planPending()) {
    if (pendingViews[pendingViews.length - 1] !== clean) pendingViews = [...pendingViews, clean].slice(-5);
    return;
  }
  if (isStaffBrowser() && !isStaffAccount()) return;
  if (clean === lastTrackedPath) return;
  lastTrackedPath = clean;
  const vid = visitorId();
  const viewId = pageTimer.start(vid);
  let referrer = null;
  if (!trackedReferrer) {
    trackedReferrer = true;
    try { const host = new URL(document.referrer).hostname.replace(/^www\./, ''); if (host && host !== location.hostname.replace(/^www\./, '')) referrer = host.slice(0, 120); } catch { /* no referrer */ }
  }
  // Counting must never get in the way of the page, so failures are ignored.
  const row = { visitor_id: vid, path: clean, referrer, user_id: accountPlan.user?.id || null, device: deviceKind(), ...(viewId ? { view_id: viewId } : {}) };
  visitorGeo().then(geo => {
    const country = geo.country || visitorCountry();
    const place = country ? { country, ...(country === 'US' && geo.region ? { region: geo.region } : {}) } : {};
    const withCity = geo.city && country === geo.country ? { ...place, city: geo.city } : place;
    // Before the location migrations there are no country/region/city columns; retry with less.
    // Before the device migration there's no device column either: drop it and retry once.
    const insert = (r) => supabaseClient.from('page_views').insert(r).then(({ error }) => error && (r.device || r.view_id) && /device|view_id/i.test(error.message || '')
      ? supabaseClient.from('page_views').insert((({ device, view_id, ...rest }) => (/view_id/i.test(error.message) ? { device, ...rest } : rest))(r)).then(({ error: e2 }) => e2) : error);
    return insert({ ...row, ...withCity })
      .then(err => err && withCity !== place ? insert({ ...row, ...place }) : err)
      .then(err => { if (err && country) return insert(row); });
  }).then(() => {}, () => {});
}

// Runs once sign-in and the plan are known: drops the waiting visits for admins, records them for everyone else.
function flushPageViews() {
  if (planPending()) return;
  if (accountPlan.isAdmin) { pendingViews = []; markStaffBrowser(); return; }
  pageTimer.claim();
  const waiting = pendingViews; pendingViews = [];
  waiting.forEach(trackPageView);
}

// Remembers this browser as an admin's, here and in the database (which also hides its earlier visits from Studio).
let staffMarking = false;
function markStaffBrowser() {
  if (!supabaseClient) return;
  try { localStorage.setItem('folio_staff', '1'); } catch { /* private mode */ }
  const vid = visitorId();
  if (staffMarking || localStorage.getItem('folio_staff_marked') === vid) return;
  staffMarking = true;
  supabaseClient.rpc('mark_staff_visitor', { p_visitor: vid })
    .then(({ error }) => { if (!error) localStorage.setItem('folio_staff_marked', vid); }, () => {})
    .then(() => { staffMarking = false; });
}

// Country and US state from the visitor-geo function (an IP lookup on the server; the IP isn't stored).
// Asked at most once a day per browser; a failed lookup is retried after an hour.
const VISITOR_GEO_URL = `${SUPABASE_URL}/functions/v1/visitor-geo`;
const GEO_CACHE_KEY = 'folio_geo2'; // v2 adds the city
let visitorGeoPromise = null;
function visitorGeo() {
  if (visitorGeoPromise) return visitorGeoPromise;
  const code = (v) => typeof v === 'string' && /^[A-Z]{2}$/.test(v) ? v : null;
  const cityName = (v) => typeof v === 'string' && v.trim() && v.trim().length <= 60 && !/[\u0000-\u001f<>]/.test(v) ? v.trim() : null;
  try {
    const c = JSON.parse(localStorage.getItem(GEO_CACHE_KEY) || 'null');
    if (c && Date.now() - c.at < (c.country ? 86_400_000 : 3_600_000)) return (visitorGeoPromise = Promise.resolve({ country: code(c.country), region: code(c.region), city: cityName(c.city) }));
  } catch { /* bad cache: ask again */ }
  const ctrl = new AbortController();
  setTimeout(() => ctrl.abort(), 4000);
  visitorGeoPromise = fetch(VISITOR_GEO_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY }, body: '{}', signal: ctrl.signal })
    .then(r => r.ok ? r.json() : {}).catch(() => ({}))
    .then(g => {
      const out = { country: code(g?.country), region: code(g?.region), city: cityName(g?.city) };
      try { localStorage.setItem(GEO_CACHE_KEY, JSON.stringify({ ...out, at: Date.now() })); } catch { /* private mode */ }
      return out;
    });
  return visitorGeoPromise;
}

// ---- Visitor country: from the browser's time zone, so no IP address or location request is needed ----
// Format: CC|zone,zone;... with ~A America/, ~E Europe/, ~S Asia/, ~F Africa/, ~P Pacific/, ~U Australia/, ~I Indian/, ~T Atlantic/, ~N Antarctica/
const TZ_COUNTRIES = 'AD|~EAndorra;AE|~SDubai;AF|~SKabul;AG|~AAntigua;AI|~AAnguilla;AL|~ETirane;AM|~SYerevan;AO|~FLuanda;AQ|~NCasey,~NDavis,~NDumontDUrville,~NMawson,~NMcMurdo,~NPalmer,~NRothera,~NSouth_Pole,~NSyowa,~NTroll,~NVostok;AR|~AArgentina/Buenos_Aires,~AArgentina/Catamarca,~AArgentina/ComodRivadavia,~AArgentina/Cordoba,~AArgentina/Jujuy,~AArgentina/La_Rioja,~AArgentina/Mendoza,~AArgentina/Rio_Gallegos,~AArgentina/Salta,~AArgentina/San_Juan,~AArgentina/San_Luis,~AArgentina/Tucuman,~AArgentina/Ushuaia,~ABuenos_Aires,~ACatamarca,~ACordoba,~AJujuy,~AMendoza,~ARosario;AS|~PPago_Pago,~PSamoa,US/Samoa;AT|~EVienna;AU|~NMacquarie,~UACT,~UAdelaide,~UBrisbane,~UBroken_Hill,~UCanberra,~UCurrie,~UDarwin,~UEucla,~UHobart,~ULHI,~ULindeman,~ULord_Howe,~UMelbourne,~UNSW,~UNorth,~UPerth,~UQueensland,~USouth,~USydney,~UTasmania,~UVictoria,~UWest,~UYancowinna;AW|~AAruba;AX|~EMariehamn;AZ|~SBaku;BA|~ESarajevo;BB|~ABarbados;BD|~SDacca,~SDhaka;BE|~EBrussels;BF|~FOuagadougou;BG|~ESofia;BH|~SBahrain;BI|~FBujumbura;BJ|~FPorto-Novo;BL|~ASt_Barthelemy;BM|~TBermuda;BN|~SBrunei;BO|~ALa_Paz;BQ|~AKralendijk;BR|~AAraguaina,~ABahia,~ABelem,~ABoa_Vista,~ACampo_Grande,~ACuiaba,~AEirunepe,~AFortaleza,~AMaceio,~AManaus,~ANoronha,~APorto_Acre,~APorto_Velho,~ARecife,~ARio_Branco,~ASantarem,~ASao_Paulo,Brazil/Acre,Brazil/DeNoronha,Brazil/East,Brazil/West;BS|~ANassau;BT|~SThimbu,~SThimphu;BW|~FGaborone;BY|~EMinsk;BZ|~ABelize;CA|~AAtikokan,~ABlanc-Sablon,~ACambridge_Bay,~ACoral_Harbour,~ACreston,~ADawson,~ADawson_Creek,~AEdmonton,~AFort_Nelson,~AGlace_Bay,~AGoose_Bay,~AHalifax,~AInuvik,~AIqaluit,~AMoncton,~AMontreal,~ANipigon,~APangnirtung,~ARainy_River,~ARankin_Inlet,~ARegina,~AResolute,~ASt_Johns,~ASwift_Current,~AThunder_Bay,~AToronto,~AVancouver,~AWhitehorse,~AWinnipeg,~AYellowknife,Canada/Atlantic,Canada/Central,Canada/Eastern,Canada/Mountain,Canada/Newfoundland,Canada/Pacific,Canada/Saskatchewan,Canada/Yukon;CC|~ICocos;CD|~FKinshasa,~FLubumbashi;CF|~FBangui;CG|~FBrazzaville;CH|~EZurich;CI|~FAbidjan;CK|~PRarotonga;CL|~ACoyhaique,~APunta_Arenas,~ASantiago,Chile/Continental,Chile/EasterIsland,~PEaster;CM|~FDouala;CN|~SChongqing,~SChungking,~SHarbin,~SKashgar,~SShanghai,~SUrumqi;CO|~ABogota;CR|~ACosta_Rica;CU|~AHavana;CV|~TCape_Verde;CW|~ACuracao;CX|~IChristmas;CY|~SFamagusta,~SNicosia,~ENicosia;CZ|~EPrague;DE|~EBerlin,~EBusingen;DJ|~FDjibouti;DK|~ECopenhagen;DM|~ADominica;DO|~ASanto_Domingo;DZ|~FAlgiers;EC|~AGuayaquil,~PGalapagos;EE|~ETallinn;EG|~FCairo;EH|~FEl_Aaiun;ER|~FAsmara,~FAsmera;ES|~FCeuta,~TCanary,~EMadrid;ET|~FAddis_Ababa;FI|~EHelsinki;FJ|~PFiji;FK|~TStanley;FM|~PChuuk,~PKosrae,~PPohnpei,~PPonape,~PTruk,~PYap;FO|~TFaeroe,~TFaroe;FR|~EParis;GA|~FLibreville;GB|~EBelfast,~ELondon;GD|~AGrenada;GE|~STbilisi;GF|~ACayenne;GG|~EGuernsey;GH|~FAccra;GI|~EGibraltar;GL|~ADanmarkshavn,~AGodthab,~ANuuk,~AScoresbysund,~AThule;GM|~FBanjul;GN|~FConakry;GP|~AGuadeloupe;GQ|~FMalabo;GR|~EAthens;GS|~TSouth_Georgia;GT|~AGuatemala;GU|~PGuam;GW|~FBissau;GY|~AGuyana;HK|~SHong_Kong;HN|~ATegucigalpa;HR|~EZagreb;HT|~APort-au-Prince;HU|~EBudapest;ID|~SJakarta,~SJayapura,~SMakassar,~SPontianak,~SUjung_Pandang;IE|~EDublin;IL|~SJerusalem,~STel_Aviv;IM|~EIsle_of_Man;IN|~SCalcutta,~SKolkata;IO|~IChagos;IQ|~SBaghdad;IR|~STehran;IS|~TReykjavik;IT|~ERome;JE|~EJersey;JM|~AJamaica;JO|~SAmman;JP|~STokyo;KE|~FNairobi;KG|~SBishkek;KH|~SPhnom_Penh;KI|~PEnderbury,~PKanton,~PKiritimati,~PTarawa;KM|~IComoro;KN|~ASt_Kitts;KP|~SPyongyang;KR|~SSeoul;KW|~SKuwait;KY|~ACayman;KZ|~SAlmaty,~SAqtau,~SAqtobe,~SAtyrau,~SOral,~SQostanay,~SQyzylorda;LA|~SVientiane;LB|~SBeirut;LC|~ASt_Lucia;LI|~EVaduz;LK|~SColombo;LR|~FMonrovia;LS|~FMaseru;LT|~EVilnius;LU|~ELuxembourg;LV|~ERiga;LY|~FTripoli;MA|~FCasablanca;MC|~EMonaco;MD|~EChisinau,~ETiraspol;ME|~EPodgorica;MF|~AMarigot;MG|~IAntananarivo;MH|~PKwajalein,~PMajuro;MK|~ESkopje;ML|~FBamako,~FTimbuktu;MM|~SRangoon,~SYangon;MN|~SChoibalsan,~SHovd,~SUlaanbaatar,~SUlan_Bator;MO|~SMacao,~SMacau;MP|~PSaipan;MQ|~AMartinique;MR|~FNouakchott;MS|~AMontserrat;MT|~EMalta;MU|~IMauritius;MV|~IMaldives;MW|~FBlantyre;MX|~ABahia_Banderas,~ACancun,~AChihuahua,~ACiudad_Juarez,~AEnsenada,~AHermosillo,~AMatamoros,~AMazatlan,~AMerida,~AMexico_City,~AMonterrey,~AOjinaga,~ASanta_Isabel,~ATijuana,Mexico/BajaNorte,Mexico/BajaSur,Mexico/General;MY|~SKuala_Lumpur,~SKuching;MZ|~FMaputo;NA|~FWindhoek;NC|~PNoumea;NE|~FNiamey;NF|~PNorfolk;NG|~FLagos;NI|~AManagua;NL|~EAmsterdam;NO|~TJan_Mayen,~EOslo;NP|~SKathmandu,~SKatmandu;NR|~PNauru;NU|~PNiue;NZ|~PAuckland,~PChatham;OM|~SMuscat;PA|~APanama;PE|~ALima;PF|~PGambier,~PMarquesas,~PTahiti;PG|~PBougainville,~PPort_Moresby;PH|~SManila;PK|~SKarachi;PL|~EWarsaw;PM|~AMiquelon;PN|~PPitcairn;PR|~APuerto_Rico;PS|~SGaza,~SHebron;PT|~TAzores,~TMadeira,~ELisbon;PW|~PPalau;PY|~AAsuncion;QA|~SQatar;RE|~IReunion;RO|~EBucharest;RS|~EBelgrade;RU|~SAnadyr,~SBarnaul,~SChita,~SIrkutsk,~SKamchatka,~SKhandyga,~SKrasnoyarsk,~SMagadan,~SNovokuznetsk,~SNovosibirsk,~SOmsk,~SSakhalin,~SSrednekolymsk,~STomsk,~SUst-Nera,~SVladivostok,~SYakutsk,~SYekaterinburg,~EAstrakhan,~EKaliningrad,~EKirov,~EMoscow,~ESamara,~ESaratov,~EUlyanovsk,~EVolgograd;RW|~FKigali;SA|~SRiyadh;SB|~PGuadalcanal;SC|~IMahe;SD|~FKhartoum;SE|~EStockholm;SG|~SSingapore;SH|~TSt_Helena;SI|~ELjubljana;SJ|Arctic/Longyearbyen;SK|~EBratislava;SL|~FFreetown;SM|~ESan_Marino;SN|~FDakar;SO|~FMogadishu;SR|~AParamaribo;SS|~FJuba;ST|~FSao_Tome;SV|~AEl_Salvador;SX|~ALower_Princes;SY|~SDamascus;SZ|~FMbabane;TC|~AGrand_Turk;TD|~FNdjamena;TF|~IKerguelen;TG|~FLome;TH|~SBangkok;TJ|~SDushanbe;TK|~PFakaofo;TL|~SDili;TM|~SAshgabat,~SAshkhabad;TN|~FTunis;TO|~PTongatapu;TR|~SIstanbul,~EIstanbul;TT|~APort_of_Spain;TV|~PFunafuti;TW|~STaipei;TZ|~FDar_es_Salaam;UA|~EKiev,~EKyiv,~ESimferopol,~EUzhgorod,~EZaporozhye;UG|~FKampala;UM|~PMidway,~PWake;US|~AAdak,~AAnchorage,~AAtka,~ABoise,~AChicago,~ADenver,~ADetroit,~AFort_Wayne,~AIndiana/Indianapolis,~AIndiana/Knox,~AIndiana/Marengo,~AIndiana/Petersburg,~AIndiana/Tell_City,~AIndiana/Vevay,~AIndiana/Vincennes,~AIndiana/Winamac,~AIndianapolis,~AJuneau,~AKentucky/Louisville,~AKentucky/Monticello,~AKnox_IN,~ALos_Angeles,~ALouisville,~AMenominee,~AMetlakatla,~ANew_York,~ANome,~ANorth_Dakota/Beulah,~ANorth_Dakota/Center,~ANorth_Dakota/New_Salem,~APhoenix,~AShiprock,~ASitka,~AYakutat,~PHonolulu,~PJohnston,US/Alaska,US/Aleutian,US/Arizona,US/Central,US/East-Indiana,US/Eastern,US/Hawaii,US/Indiana-Starke,US/Michigan,US/Mountain,US/Pacific;UY|~AMontevideo;UZ|~SSamarkand,~STashkent;VA|~EVatican;VC|~ASt_Vincent;VE|~ACaracas;VG|~ATortola;VI|~ASt_Thomas,~AVirgin;VN|~SHo_Chi_Minh,~SSaigon;VU|~PEfate;WF|~PWallis;WS|~PApia;YE|~SAden;YT|~IMayotte;ZA|~FJohannesburg;ZM|~FLusaka;ZW|~FHarare';
let tzCountryMap = null;
function visitorCountry() {
  try {
    if (!tzCountryMap) {
      const pre = { A: 'America/', E: 'Europe/', S: 'Asia/', F: 'Africa/', P: 'Pacific/', U: 'Australia/', I: 'Indian/', T: 'Atlantic/', N: 'Antarctica/' };
      tzCountryMap = new Map();
      TZ_COUNTRIES.split(';').forEach(entry => {
        const [cc, zones] = entry.split('|');
        zones.split(',').forEach(z => tzCountryMap.set(z.replace(/^~(.)/, (_, k) => pre[k]), cc));
      });
    }
    const cc = tzCountryMap.get(Intl.DateTimeFormat().resolvedOptions().timeZone || '');
    if (cc) return cc;
  } catch { /* very old browser */ }
  // UTC and other zones with no country: fall back to the region in the browser language (en-GB → GB).
  const region = (navigator.language || '').match(/[-_]([A-Za-z]{2})$/)?.[1]?.toUpperCase();
  return region && /^[A-Z]{2}$/.test(region) ? region : null;
}
