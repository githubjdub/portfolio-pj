// ---- Social links on a profile ----
// A link is a network and a handle, never an address: Folio writes the address itself. So it can only lead to an account on one of
// these networks, not to an adult site, a page of links or a shortener. The database checks the same patterns, and the words
// (social_links_problem in 20270305000000_social_links.sql). A click goes through the "You're leaving Folio" notice (02-helpers.js).
// at: what comes before the handle. not: pages of theirs that aren't profiles. Icons from Simple Icons (CC0); the Stocktwits one is drawn here.
const SOCIAL = [
  { id: 'instagram', name: 'Instagram', at: 'instagram.com/', hosts: ['instagram.com'], handle: /^[a-z0-9_][a-z0-9._]{0,29}$/, not: 'p reel reels explore stories tv accounts direct share',
    icon: 'M7.0301.084c-1.2768.0602-2.1487.264-2.911.5634-.7888.3075-1.4575.72-2.1228 1.3877-.6652.6677-1.075 1.3368-1.3802 2.127-.2954.7638-.4956 1.6365-.552 2.914-.0564 1.2775-.0689 1.6882-.0626 4.947.0062 3.2586.0206 3.6671.0825 4.9473.061 1.2765.264 2.1482.5635 2.9107.308.7889.72 1.4573 1.388 2.1228.6679.6655 1.3365 1.0743 2.1285 1.38.7632.295 1.6361.4961 2.9134.552 1.2773.056 1.6884.069 4.9462.0627 3.2578-.0062 3.668-.0207 4.9478-.0814 1.28-.0607 2.147-.2652 2.9098-.5633.7889-.3086 1.4578-.72 2.1228-1.3881.665-.6682 1.0745-1.3378 1.3795-2.1284.2957-.7632.4966-1.636.552-2.9124.056-1.2809.0692-1.6898.063-4.948-.0063-3.2583-.021-3.6668-.0817-4.9465-.0607-1.2797-.264-2.1487-.5633-2.9117-.3084-.7889-.72-1.4568-1.3876-2.1228C21.2982 1.33 20.628.9208 19.8378.6165 19.074.321 18.2017.1197 16.9244.0645 15.6471.0093 15.236-.005 11.977.0014 8.718.0076 8.31.0215 7.0301.0839m.1402 21.6932c-1.17-.0509-1.8053-.2453-2.2287-.408-.5606-.216-.96-.4771-1.3819-.895-.422-.4178-.6811-.8186-.9-1.378-.1644-.4234-.3624-1.058-.4171-2.228-.0595-1.2645-.072-1.6442-.079-4.848-.007-3.2037.0053-3.583.0607-4.848.05-1.169.2456-1.805.408-2.2282.216-.5613.4762-.96.895-1.3816.4188-.4217.8184-.6814 1.3783-.9003.423-.1651 1.0575-.3614 2.227-.4171 1.2655-.06 1.6447-.072 4.848-.079 3.2033-.007 3.5835.005 4.8495.0608 1.169.0508 1.8053.2445 2.228.408.5608.216.96.4754 1.3816.895.4217.4194.6816.8176.9005 1.3787.1653.4217.3617 1.056.4169 2.2263.0602 1.2655.0739 1.645.0796 4.848.0058 3.203-.0055 3.5834-.061 4.848-.051 1.17-.245 1.8055-.408 2.2294-.216.5604-.4763.96-.8954 1.3814-.419.4215-.8181.6811-1.3783.9-.4224.1649-1.0577.3617-2.2262.4174-1.2656.0595-1.6448.072-4.8493.079-3.2045.007-3.5825-.006-4.848-.0608M16.953 5.5864A1.44 1.44 0 1 0 18.39 4.144a1.44 1.44 0 0 0-1.437 1.4424M5.8385 12.012c.0067 3.4032 2.7706 6.1557 6.173 6.1493 3.4026-.0065 6.157-2.7701 6.1506-6.1733-.0065-3.4032-2.771-6.1565-6.174-6.1498-3.403.0067-6.156 2.771-6.1496 6.1738M8 12.0077a4 4 0 1 1 4.008 3.9921A3.9996 3.9996 0 0 1 8 12.0077' },
  { id: 'x', name: 'X', at: 'x.com/', hosts: ['x.com', 'twitter.com'], handle: /^[a-z0-9_]{1,15}$/, not: 'i home explore search hashtag intent share settings messages notifications',
    icon: 'M14.234 10.162 22.977 0h-2.072l-7.591 8.824L7.251 0H.258l9.168 13.343L.258 24H2.33l8.016-9.318L16.749 24h6.993zm-2.837 3.299-.929-1.329L3.076 1.56h3.182l5.965 8.532.929 1.329 7.754 11.09h-3.182z' },
  { id: 'tiktok', name: 'TikTok', at: 'tiktok.com/@', hosts: ['tiktok.com'], handle: /^[a-z0-9._]{2,24}$/, not: '',
    icon: 'M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z' },
  { id: 'youtube', name: 'YouTube', at: 'youtube.com/@', hosts: ['youtube.com'], handle: /^[a-z0-9._-]{3,30}$/, not: '',
    icon: 'M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z' },
  { id: 'linkedin', name: 'LinkedIn', at: 'linkedin.com/in/', hosts: ['linkedin.com'], handle: /^[a-z0-9-]{3,100}$/, not: '',
    icon: 'M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z' },
  { id: 'threads', name: 'Threads', at: 'threads.com/@', hosts: ['threads.com', 'threads.net'], handle: /^[a-z0-9_][a-z0-9._]{0,29}$/, not: '',
    icon: 'M12.186 24h-.007c-3.581-.024-6.334-1.205-8.184-3.509C2.35 18.44 1.5 15.586 1.472 12.01v-.017c.03-3.579.879-6.43 2.525-8.482C5.845 1.205 8.6.024 12.18 0h.014c2.746.02 5.043.725 6.826 2.098 1.677 1.29 2.858 3.13 3.509 5.467l-2.04.569c-1.104-3.96-3.898-5.984-8.304-6.015-2.91.022-5.11.936-6.54 2.717C4.307 6.504 3.616 8.914 3.589 12c.027 3.086.718 5.496 2.057 7.164 1.43 1.783 3.631 2.698 6.54 2.717 2.623-.02 4.358-.631 5.8-2.045 1.647-1.613 1.618-3.593 1.09-4.798-.31-.71-.873-1.3-1.634-1.75-.192 1.352-.622 2.446-1.284 3.272-.886 1.102-2.14 1.704-3.73 1.79-1.202.065-2.361-.218-3.259-.801-1.063-.689-1.685-1.74-1.752-2.964-.065-1.19.408-2.285 1.33-3.082.88-.76 2.119-1.207 3.583-1.291a13.853 13.853 0 0 1 3.02.142c-.126-.742-.375-1.332-.75-1.757-.513-.586-1.308-.883-2.359-.89h-.029c-.844 0-1.992.232-2.721 1.32L7.734 7.847c.98-1.454 2.568-2.256 4.478-2.256h.044c3.194.02 5.097 1.975 5.287 5.388.108.046.216.094.321.142 1.49.7 2.58 1.761 3.154 3.07.797 1.82.871 4.79-1.548 7.158-1.85 1.81-4.094 2.628-7.277 2.65Zm1.003-11.69c-.242 0-.487.007-.739.021-1.836.103-2.98.946-2.916 2.143.067 1.256 1.452 1.839 2.784 1.767 1.224-.065 2.818-.543 3.086-3.71a10.5 10.5 0 0 0-2.215-.221z' },
  { id: 'facebook', name: 'Facebook', at: 'facebook.com/', hosts: ['facebook.com'], handle: /^[a-z0-9.]{5,50}$/, not: 'share groups watch events marketplace photo photo.php story.php permalink.php pages people reel login help gaming',
    icon: 'M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978.401 0 .955.042 1.468.103a8.68 8.68 0 0 1 1.141.195v3.325a8.623 8.623 0 0 0-.653-.036 26.805 26.805 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.686 1.686 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647Z' },
  { id: 'stocktwits', name: 'Stocktwits', at: 'stocktwits.com/', hosts: ['stocktwits.com'], handle: /^[a-zA-Z0-9_]{1,30}$/, not: 'symbol message discover rankings news about sentiment',
    icon: 'M4 2h16a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3h-8.6L6 22.6V18H4a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3Zm14.6 3.6-4.7 5-3.4-3.2-5.6 5.4 1.5 1.5 4.1-4 3.5 3.2 6.1-6.5Z' }
];
const socialIcon = (n, cls = 'w-4 h-4') => `<svg class="${cls} shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${n.icon}"/></svg>`;
// "@you", "instagram.com/you" or a pasted address, as { net, handle }, or { problem } to show the member. picked: the network chosen in the list.
function socialFrom(text, picked) {
  const typed = String(text || '').trim();
  let net = SOCIAL.find(n => n.id === picked), handle = typed.replace(/^@/, '');
  if (!typed) return { problem: 'Type your handle first.' };
  if (/^https?:|\//i.test(typed)) {
    let url; try { url = new URL(/^https?:/i.test(typed) ? typed : `https://${typed}`); } catch { url = null; }
    const host = url ? url.hostname.replace(/^www\./, '') : '';
    net = SOCIAL.find(n => n.hosts.some(h => host === h || host.endsWith(`.${h}`)));
    if (!net) return { problem: `Only accounts on ${SOCIAL.slice(0, -1).map(n => n.name).join(', ')} and ${SOCIAL[SOCIAL.length - 1].name} can be linked.` };
    const [first = '', second = ''] = url.pathname.split('/').filter(Boolean), lead = net.at.split('/')[1];
    handle = lead === 'in' ? (first === 'in' ? second : '') : lead === '@' ? (first[0] === '@' ? first.slice(1) : '') : first === 'profile.php' ? url.searchParams.get('id') || '' : first;
    if (!handle || net.not.split(' ').includes(handle.toLowerCase())) return { net, problem: `That isn’t the link to ${/^[IX]/.test(net.name) ? 'an' : 'a'} ${net.name} profile. Type your handle instead.` };
  }
  if (!net) return { problem: 'Pick a network first.' };
  if (net.id !== 'stocktwits') handle = handle.toLowerCase();
  return net.handle.test(handle) ? { net, handle } : { net, problem: `That doesn’t look like ${/^[IX]/.test(net.name) ? 'an' : 'a'} ${net.name} handle. It’s the part after ${net.at}` };
}
// The links on a profile page: a small icon and the handle each. Anything that isn't a known network or handle is left out.
function socialRow(links) {
  const on = SOCIAL.filter(n => typeof links?.[n.id] === 'string' && n.handle.test(links[n.id]));
  return !on.length ? '' : `<ul class="soc" aria-label="Social links">${on.map(n => `<li><a href="https://${n.at}${encodeURIComponent(links[n.id])}" data-outbound="social" target="_blank" rel="nofollow noopener noreferrer ugc" title="${n.name}">${socialIcon(n, 'w-3.5 h-3.5')}<span class="sr-only">${n.name}: </span><span class="truncate">${escapeHtml(links[n.id])}</span></a></li>`).join('')}</ul>`;
}

// Profile > Profile: add and remove them. Each change is saved right away.
const socialEdit = { net: '', text: '', busy: false, msg: '' };
function renderProfileSocial() {
  const el = document.getElementById('profile-social-card'), a = accountPlan, has = Boolean(a.user && a.hasProfile && a.links);
  el.classList.toggle('hidden', !has); if (!has) { el.dataset.key = ''; return; }
  const key = JSON.stringify([a.user.id, a.links, a.isPublic, socialEdit.busy, socialEdit.msg]);
  if (el.dataset.key === key) return;
  el.dataset.key = key;
  const on = SOCIAL.filter(n => a.links[n.id]), left = SOCIAL.filter(n => !a.links[n.id]), dis = socialEdit.busy ? 'disabled' : '', field = 'px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-folio-darkSurface';
  if (!left.some(n => n.id === socialEdit.net)) socialEdit.net = left[0]?.id || '';
  el.innerHTML = `<h2 class="sec-title">Social links</h2>
    <p class="fx-muted mt-1">They show on your profile${on.length && !a.isPublic ? ' once it’s public' : ''}. Visitors see a “You’re leaving Folio” notice before one opens.</p>
    ${on.length ? `<ul class="mt-2 divide-y divide-slate-100 dark:divide-slate-800">${on.map(n => `<li class="flex items-center gap-3 py-2.5 text-slate-700 dark:text-slate-200">${socialIcon(n)}<span class="min-w-0 flex-1 truncate"><span class="fx-muted">${n.at}</span><span class="font-semibold text-slate-900 dark:text-white">${escapeHtml(a.links[n.id])}</span></span><button type="button" data-soc-remove="${n.id}" class="fx-chip" aria-label="Remove ${n.name}" ${dis}>Remove</button></li>`).join('')}</ul>` : ''}
    ${left.length ? `<form id="soc-form" class="mt-3 flex flex-wrap gap-2"><select id="soc-net" aria-label="Network" class="${field}" ${dis}>${left.map(n => `<option value="${n.id}" ${n.id === socialEdit.net ? 'selected' : ''}>${n.name}</option>`).join('')}</select>
      <input id="soc-handle" type="text" maxlength="200" autocapitalize="none" autocomplete="off" spellcheck="false" value="${escapeHtml(socialEdit.text)}" placeholder="@yourname, or paste your link" aria-label="Your handle, or the link to your profile" aria-describedby="soc-note" class="flex-1 min-w-[12rem] ${field}" />
      <button type="submit" class="btn btn-main" ${dis}>Add</button></form>` : ''}
    <p id="soc-note" role="status" class="mt-2 text-[11px] ${socialEdit.msg ? 'text-rose-600 dark:text-rose-400' : 'fx-muted'}">${escapeHtml(socialEdit.msg || 'Adult accounts aren’t allowed.')}</p>`;
}
// next: the handles by network, as they should be.
async function saveSocial(next, done) {
  if (socialEdit.busy) return;
  Object.assign(socialEdit, { busy: true, msg: '' }); renderProfileSocial();
  const uid = accountPlan.user.id;
  const { error } = await supabaseClient.from('profiles').update({ links: Object.keys(next).length ? next : null }).eq('id', uid).then(r => r, (e) => ({ error: e }));
  socialEdit.busy = false;
  if (accountPlan.user?.id !== uid) return renderProfileSocial();
  if (error) socialEdit.msg = error.code === 'P0001' ? error.message : 'That didn’t save. Please try again.';
  else { accountPlan.links = next; done(); if (memberView.name && memberView.name === accountPlan.username) memberView.status = 'stale'; }
  renderProfileSocial();
}
function bindProfileSocial() {
  const el = document.getElementById('profile-social-card');
  el.addEventListener('input', (e) => {
    if (e.target.id === 'soc-net') { socialEdit.net = e.target.value; return; }
    socialEdit.text = e.target.value;
    // A pasted link says which network it is.
    const net = /\//.test(socialEdit.text) && socialFrom(socialEdit.text).net, pick = document.getElementById('soc-net');
    if (net && !accountPlan.links[net.id]) pick.value = socialEdit.net = net.id;
  });
  el.addEventListener('submit', (e) => {
    e.preventDefault();
    const { net, handle, problem } = socialFrom(socialEdit.text, socialEdit.net);
    if (problem) { socialEdit.msg = problem; renderProfileSocial(); return document.getElementById('soc-handle')?.focus(); }
    saveSocial({ ...accountPlan.links, [net.id]: handle }, () => { socialEdit.text = ''; window.showToast(`${net.name} is on your profile.`, 'success', { label: 'See it', run: () => window.openMember(accountPlan.username) }); });
  });
  el.addEventListener('click', (e) => {
    const id = e.target.closest('[data-soc-remove]')?.dataset.socRemove; if (!id) return;
    const { [id]: gone, ...rest } = accountPlan.links;
    saveSocial(rest, () => window.showToast(`${SOCIAL.find(n => n.id === id).name} is off your profile.`));
  });
}
