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
const SUPABASE_URL = 'https://ngfirkcsgpitfgfimitj.supabase.co';
const SUPABASE_KEY = 'sb_publishable_4vtPHiEi5uRwA7jNjNicCA_It3s-4-n';

// Initialize Supabase client safely so the app still renders cleanly if offline
var supabaseClient = null;
try {
  if (window.supabase && typeof window.supabase.createClient === 'function') {
    supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  }
} catch (err) {
  console.warn('Supabase initialization skipped:', err);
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
    _folioModalMsg('Supabase client is unavailable in this environment.', 'error');
    return { error: new Error('Supabase client unavailable') };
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
  // The database copies these onto the new profile (marketing_opt_in, username).
  const { data, error } = await supabaseClient.auth.signUp({ email, password, options: { data: { marketing_opt_in: marketing, username } } });
  if (error) {
    _folioModalMsg(error.message, 'error');
    return { data, error };
  }
  if (data && data.session && data.user) {
    if (typeof window.updateAuthUI === 'function') window.updateAuthUI(data.user);
    if (typeof window.closeAuthModal === 'function') window.closeAuthModal();
    _folioNotify(`Welcome to Folio, ${data.user.email}!`);
    await loadUserPortfolio();
  } else {
    _folioModalMsg(`Account created! Check your email for the confirmation link, then log in.${window.folioFounding.signupNote()}`, 'success');
  }
  return { data, error: null };
}

// Log In Function (authenticates & automatically loads saved cloud portfolio)
async function signInUser(email, password) {
  if (!supabaseClient) {
    _folioModalMsg('Supabase client is unavailable in this environment.', 'error');
    return { error: new Error('Supabase client unavailable') };
  }
  const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
  if (error) {
    _folioModalMsg(error.message, 'error');
    return { data, error };
  }
  if (typeof window.updateAuthUI === 'function') window.updateAuthUI(data.user);
  if (typeof window.closeAuthModal === 'function') window.closeAuthModal();
  _folioNotify(`Signed in as ${data.user.email}`);
  await loadUserPortfolio();
  return { data, error: null };
}

// Password Reset Function
async function resetUserPassword(email) {
  if (!supabaseClient) {
    _folioModalMsg('Supabase client is unavailable in this environment.', 'error');
    return { error: new Error('Supabase client unavailable') };
  }
  if (!email) {
    _folioModalMsg('Enter your email address first to receive a password reset link.', 'info');
    return { error: new Error('Email required') };
  }
  const { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
    redirectTo: window.location.origin + window.location.pathname
  });
  if (error) {
    _folioModalMsg(error.message, 'error');
    return { error };
  }
  _folioModalMsg('Password reset link sent — check your inbox.', 'success');
  return { error: null };
}

// Log Out Function
async function signOutUser() {
  if (!supabaseClient) return;
  const uid = (await supabaseClient.auth.getUser()).data?.user?.id || null;
  await window.cloudSync?.beforeSignOut(); // finish saving first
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
    _folioNotify('Supabase client is unavailable.', 'error');
    return { error: new Error('Supabase client unavailable') };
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
      const extra = payload.rateLimited ? ' (rate-limited on some symbols)' : '';
      _folioNotify(`Synced ${payload.count || Object.keys(payload.quotes).length} live quotes via ${payload.provider || 'Supabase Edge'}${extra}.`);
    }
    return payload;
  } catch (err) {
    console.warn('Edge stock-quotes fallback:', err.message);
    if (!silent) {
      _folioNotify('Edge function offline or FINNHUB_API_KEY unset — using cached session quotes.', 'info');
    }
    return null;
  }
}
