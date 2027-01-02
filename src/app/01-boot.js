// Folio's page and code are cached separately for a few minutes, so just after an update a browser can hold an
// old page and new code. When that happens, reload once. Returns false if it already tried for this version.
function reloadForUpdate(version) {
  try {
    if (sessionStorage.getItem('folio_reload') === version) return false;
    sessionStorage.setItem('folio_reload', version);
  } catch { return false; }
  location.reload();
  return true;
}
// A signal that gives up on a request after some time.
function timeLimit(ms) { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; }
const SUPABASE_URL = 'https://ngfirkcsgpitfgfimitj.supabase.co';
const SUPABASE_KEY = 'sb_publishable_4vtPHiEi5uRwA7jNjNicCA_It3s-4-n';
// The address this page was opened with, before anything tidies it: 24-visits.js reads from it what brought someone here.
const openedAt = { search: location.search, hash: location.hash };

// Links in the emails about a member's account. Supabase's own link comes back here with a sign-in in the address
// (type=recovery when it's for a new password, signup for a new account), or with an error when it has expired or was
// already used. Both are noted before Supabase's code reads the address. The links in Folio's own emails are #/reset/KEY
// and #/confirm/KEY (see openMailedLink).
// signIn: the member a new-password link belongs to · off: 'reset' or 'confirm', for a link that no longer works
// ask: open "email me a link" · key: finishes a new account, once · joined: Supabase's link just finished one
// ready: the page has started and dealt with these
const emailLink = { signIn: '', off: '', ask: false, key: '', joined: false, ready: false };
(() => {
  const memberIn = (token) => { try { return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub || '?'; } catch { return '?'; } };
  const hash = new URLSearchParams(location.hash.slice(1)), query = new URLSearchParams(location.search), asked = query.has('reset');
  const off = hash.has('error') || hash.has('error_code');
  if (off) emailLink.off = asked ? 'reset' : 'confirm';
  else if (hash.get('type') === 'recovery') emailLink.signIn = memberIn(hash.get('access_token') || '');
  else if (hash.get('type') === 'signup') emailLink.joined = true;
  if (!off && !asked) return;
  query.delete('reset');
  try { history.replaceState(null, '', `${location.pathname}${String(query) && `?${query}`}${off ? '' : location.hash}`); } catch { /* file:// previews */ }
})();
// The new password someone still has to choose. Kept for this tab, so a reload brings the window back:
// the one-time key of Folio's own link, or "user:ID" once a link has signed them in.
let resetNote = '';
try { resetNote = sessionStorage.getItem('folio_reset') || ''; } catch { /* storage is off */ }
function keepReset(note) {
  resetNote = note;
  try { if (note) sessionStorage.setItem('folio_reset', note); else sessionStorage.removeItem('folio_reset'); } catch { /* storage is off */ }
}
// When someone last signed up in this browser, so the link in their email opens the account here without another press.
// Then it's that link's used-up key: people open the email again later to get back to Folio.
function signupHere(note) {
  try { if (note) localStorage.setItem('folio_signup', note); return localStorage.getItem('folio_signup') || ''; } catch { return ''; }
}

// Initialize Supabase client safely so the app still renders cleanly if offline
var supabaseClient = null;
try {
  if (window.supabase && typeof window.supabase.createClient === 'function') {
    // A database request that gets no answer counts as failed after 20 seconds, so the page can say so instead of waiting.
    const timed = (url, o = {}) => /\/rest\/v1\//.test(url?.url || url) && !o.signal ? fetch(url, { ...o, signal: timeLimit(20e3) }) : fetch(url, o);
    supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { global: { fetch: timed } });
  }
} catch (err) {
  console.warn('Accounts couldn’t start:', err);
}

// Helper: route status feedback to modal / toast without browser alert()
function _folioNotify(message, tone) {
  if (typeof window.showToast === 'function') window.showToast(message, tone === 'error' ? 'error' : 'info');
}
function _folioModalMsg(message, tone) {
  if (typeof window.setAuthMessage === 'function') window.setAuthMessage(message, tone);
  else _folioNotify(message, tone);
}

// Sign Up Function (creates user & handles email-confirmation or immediate session)
async function signUpUser(email, password) {
  if (!supabaseClient) {
    showAuthProblem();
    return { error: new Error('Not connected') };
  }
  const marketing = document.getElementById('auth-marketing')?.checked === true;
  // Usernames are chosen at sign-up, free. Check it before creating the account.
  const username = (document.getElementById('auth-username')?.value || '').trim().toLowerCase();
  const check = await checkUsername(username);
  if (check.status !== 'ok' && check.status !== 'error') {
    _folioModalMsg(check.message, 'error');
    document.getElementById('auth-username')?.focus();
    return { error: new Error(check.message) };
  }
  // The database copies these onto the new profile (marketing_opt_in, username), and notes whose invite link it was (friend). An invite to a
  // syndicate goes along too, so it's there on whatever device they confirm their email.
  const friend = window.folioFriends.code(), syndicate = window.folioSyndicate.code();
  const { data, error } = await supabaseClient.auth.signUp({ email, password, options: { data: { marketing_opt_in: marketing, username, ...(friend && { friend }), ...(syndicate && { syndicate }) } } });
  // Where new emails must be confirmed, Supabase answers an address that already has an account with an empty one, and sends nothing.
  const taken = !error && !data?.session && data?.user?.identities?.length === 0;
  if (error || taken) {
    showAuthProblem(error || { code: 'user_already_exists' });
    return { data, error: error || new Error('Already registered') };
  }
  if (data && data.session && data.user) {
    if (typeof window.updateAuthUI === 'function') window.updateAuthUI(data.user);
    if (typeof window.closeAuthModal === 'function') window.closeAuthModal();
    welcomeMember();
    await loadUserPortfolio();
    window.folioSyndicate.welcome();
  } else {
    showAuthSent('signup', email);
  }
  return { data, error: null };
}

// Log In Function (authenticates & automatically loads saved cloud portfolio)
async function signInUser(email, password) {
  if (!supabaseClient) {
    showAuthProblem();
    return { error: new Error('Not connected') };
  }
  const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
  if (error) {
    showAuthProblem(error);
    return { data, error };
  }
  if (typeof window.updateAuthUI === 'function') window.updateAuthUI(data.user);
  if (typeof window.closeAuthModal === 'function') window.closeAuthModal();
  _folioNotify(`Signed in as ${data.user.email}`);
  await loadUserPortfolio();
  return { data, error: null };
}

// Emails the link to choose a new password ('reset'), or the one that confirms a new account ('signup') once more.
// Returns null, or what went wrong (see authProblem).
async function sendAuthEmail(kind, email) {
  if (!supabaseClient) return authProblem();
  const sent = kind === 'reset'
    ? supabaseClient.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}${location.pathname}?reset=1` })
    : supabaseClient.auth.resend({ type: 'signup', email });
  const { error } = await sent.catch((e) => ({ error: e }));
  return error ? authProblem(error) : null;
}

// Log Out Function
async function signOutUser() {
  if (!supabaseClient) return;
  const uid = (await supabaseClient.auth.getUser()).data?.user?.id || null;
  await Promise.all([window.cloudSync?.beforeSignOut(), emptyBin().catch(() => {})]); // finish saving and deleting first
  const { error } = await supabaseClient.auth.signOut();
  if (error) {
    _folioNotify(`Log out failed: ${error.message}`, 'error');
    return;
  }
  if (typeof window.updateAuthUI === 'function') window.updateAuthUI(null);
  window.cloudSync?.afterSignOut(uid);
  _folioNotify('Logged out of Folio. Portfolios saved to your account come back when you log in.');
}

// Account saving lives in CLOUD SYNC (main script); these stay as the entry points.
async function saveUserPortfolio() {
  if (typeof window.isExamplePortfolio === 'function' && window.isExamplePortfolio()) {
    _folioNotify('This is an example portfolio. Open your own to save it.', 'error');
    return { error: new Error('Example portfolio') };
  }
  if (!supabaseClient) {
    _folioNotify('Folio can’t reach your account right now. Refresh the page and try again.', 'error');
    return { error: new Error('Not connected') };
  }
  const { data: { user } } = await supabaseClient.auth.getUser();
  if (!user) {
    if (typeof window.openAuthModal === 'function') {
      window.openAuthModal('signup');
      _folioModalMsg('Create a free account or log in to save your portfolio to your account.', 'info');
    } else {
      _folioNotify('Please log in to save your portfolio.', 'error');
    }
    return { error: new Error('Not authenticated') };
  }
  return window.cloudSync.saveNow({ notify: true });
}

async function loadUserPortfolio(showNotice) {
  if (!supabaseClient || !window.cloudSync) return null;
  const { data: { user } } = await supabaseClient.auth.getUser();
  if (!user) return null;
  return window.cloudSync.pull(user, { notify: Boolean(showNotice) });
}

// Live Market-Data & Stock Quotes Edge Function Endpoints + Client Fetcher
const STOCK_QUOTES_FUNCTION_URL = `${SUPABASE_URL}/functions/v1/stock-quotes`;
const MARKET_DATA_FUNCTION_URL = `${SUPABASE_URL}/functions/v1/market-data`;

async function fetchLiveStockPrices(tickers, options = {}) {
  const { silent = false } = options;
  const list = Array.isArray(tickers) && tickers.length
    ? tickers
    : (typeof window.getTrackedTickers === 'function' ? window.getTrackedTickers() : []);
  if (!list.length) return null;

  if (typeof window.syncQuotesUnified === 'function') {
    return window.syncQuotesUnified(list, { silent });
  }

  try {
    const headers = {
      'Content-Type': 'application/json',
      'apikey': SUPABASE_KEY
    };
    if (supabaseClient) {
      const { data } = await supabaseClient.auth.getSession().catch(() => ({ data: null }));
      if (data && data.session && data.session.access_token) {
        headers['Authorization'] = `Bearer ${data.session.access_token}`;
      }
    }

    const res = await fetch(STOCK_QUOTES_FUNCTION_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({ tickers: list })
    });

    const payload = await res.json().catch(() => ({}));
    if (!res.ok || !payload.quotes) {
      throw new Error(payload.error || `HTTP ${res.status}`);
    }

    if (typeof window.applyLiveQuotes === 'function') {
      window.applyLiveQuotes(payload.quotes, payload.provider || 'edge', payload.updatedAt, payload.marketStatus);
    }
    if (!silent) {
      _folioNotify('Prices updated.');
    }
    return payload;
  } catch (err) {
    console.warn('Prices didn’t load:', err.message);
    if (!silent) {
      _folioNotify('Live prices aren’t loading right now, so some numbers may be out of date.', 'info');
    }
    return null;
  }
}
