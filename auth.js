// v0.79: sign-in checks Quickbase live (see signIn below); the notes that follow describe the
// session handling, which is unchanged.
// Phase 1 auth: Supabase email + password over the GoTrue REST API (no SDK, matching the
// page's plain-fetch style). Only Quickbase Users credentials work (decision 23 Oct
// 2026): everyone signs in with their real platform email and password, synced from
// Quickbase by the "Web PoC auth export" workflow; accounts on the staff list carry a
// staff badge. After a fresh sign-in the page logs the login and takes the
// single-session token (web_login in web-poc/db/030_phase1_auth.sql); signing in
// elsewhere rotates the token, and this page notices and signs out - the live
// platform's single-session design, enforced here because its own middleware never was
// (schedule 11.16).
//
// Staff passcode sign-in (v0.24): #/login/{userId}/{passcode} - the PoC's version of the
// live platform's /login/{userId}/{passcode}, opened from the Quickbase Users form. The
// edge function web-passcode-login checks the passcode (Users fid 788) server-side and
// returns a single-use token, exchanged here for a normal session. A passcode session
// is not logged as the teacher's own login and does not take their single-session
// token, so impersonating never signs the real teacher out.
const Auth = (() => {
  const LS_SESSION = 'imoves.session';
  const LS_TOKEN = 'imoves.sessionToken';
  const LS_COOKIE = 'imoves.loginCookie';
  const LS_ME_AT = 'imoves.meAt';      // v0.80: when this user's record was last read from Quickbase
  const LS_VIA = 'imoves.via';         // 'passcode' while impersonating
  let session = null;   // { access_token, refresh_token, expires_at (seconds) }
  let me = null;        // web_me() row, or { staff: true } for staff log-ins
  let timer = null;

  const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} };
  const claims = () => { try { return JSON.parse(atob(session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch (e) { return {}; } };
  const isStaff = () => !!((claims().app_metadata || {}).staff);
  function loginCookie() {
    let c = lsGet(LS_COOKIE);
    if (!c) { c = [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join(''); lsSet(LS_COOKIE, c); }
    return c;
  }
  function store(s) { session = s; lsSet(LS_SESSION, s ? JSON.stringify(s) : null); }

  async function gotrue(path, body, bearer) {
    const headers = { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' };
    if (bearer) headers.Authorization = `Bearer ${bearer}`;
    return fetch(`${SUPABASE_URL}/auth/v1/${path}`, { method: 'POST', headers, body: body ? JSON.stringify(body) : undefined });
  }

  async function refresh() {
    if (!session || !session.refresh_token) return false;
    try {
      const r = await gotrue('token?grant_type=refresh_token', { refresh_token: session.refresh_token });
      if (!r.ok) return false;
      const s = await r.json();
      store({ access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at || Math.floor(Date.now() / 1000) + (s.expires_in || 3600) });
      return true;
    } catch (e) { return false; }
  }

  // After a session exists: profile, login log + single-session token, top bar.
  // Every account is a Quickbase teacher (only Quickbase credentials work); staff
  // is just an extra claim on some of them, shown as a badge.
  // v0.80: the user's record (access, school, switches) is read from Quickbase at sign-in and
  // then at most every 15 minutes, as the legacy platform does (its user cache lasts 900 seconds).
  // The web-me-refresh function brings this user's rows up to date; web_me() then reads them.
  // Returns 'gone' when the user is no longer live in Quickbase. A failure to reach Quickbase
  // leaves the last known record in place and is tried again at the next check.
  const ME_TTL = 15 * 60 * 1000;
  async function refreshMe(force) {
    if (!session) return '';
    if (!force && Date.now() - (+lsGet(LS_ME_AT) || 0) < ME_TTL) return '';
    try {
      const r = await fetch(`${SUPABASE_URL}/functions/v1/web-me-refresh`, { method: 'POST', headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' }, body: '{}' });
      const j = await r.json().catch(() => ({}));
      if (j.gone) return 'gone';
      if (r.ok) { lsSet(LS_ME_AT, String(Date.now())); return 'ok'; }
    } catch (e) { /* tried again at the next check */ }
    return '';
  }
  async function loadMe() {
    try { const rows = await rpc('web_me'); return (rows && rows[0]) || null; } catch (e) { return null; }
  }
  async function afterAuth(freshSignIn) {
    if ((await refreshMe(freshSignIn)) === 'gone') { signOut('gone'); return false; }
    me = await loadMe();
    if (isStaff()) me = Object.assign(me || {}, { staff: true });
    const viaPasscode = lsGet(LS_VIA) === 'passcode';
    if (viaPasscode) me = Object.assign(me || {}, { passcode: true });
    let token = lsGet(LS_TOKEN);
    if (viaPasscode) { /* staff passcode session: no login record, no single-session token */ }
    else if (freshSignIn || !token) {
      try { token = await rpc('web_login', { p_login_cookie: loginCookie(), p_user_agent: navigator.userAgent }); lsSet(LS_TOKEN, token); }
      catch (e) { /* login logging is best-effort */ }
    } else if (!(await sessionStillOk())) { signOut('elsewhere'); return false; }
    if (timer) clearInterval(timer);
    timer = setInterval(watch, 5 * 60 * 1000);
    renderUser();
    return true;
  }
  async function sessionStillOk() {
    const token = lsGet(LS_TOKEN);
    if (!token) return true;
    try { return (await rpc('web_session_ok', { p_token: token })) !== false; }
    catch (e) { return true; }   // a network blip never signs anyone out
  }
  async function watch() {
    checkVersion();
    if (!session) return;
    if (!(await sessionStillOk())) return signOut('elsewhere');
    const st = await refreshMe(false);
    if (st === 'gone') return signOut('gone');
    if (st === 'ok') {   // carry the fresh record into the running page
      const fresh = await loadMe();
      if (fresh && me) { Object.assign(me, fresh); if (typeof onMeRefreshed === 'function') onMeRefreshed(); }
    }
  }

  // v0.89: a browser can keep running the previous release for some minutes after a new one is
  // published (it happened on 3 Dec: a save went through the old code). At start-up and at each
  // 5-minute check the page reads version.txt, never from cache; if it names another version the
  // page reloads itself, once per version, when no form is being filled in.
  async function checkVersion() {
    try {
      const r = await fetch(`version.txt?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) return;
      const live = (await r.text()).trim();
      if (!/^\d+(\.\d+)+$/.test(live) || live === SITE_VERSION) return;
      let tried = null; try { tried = sessionStorage.getItem('imoves.reloadedFor'); } catch (e) {}
      if (tried === live) return;
      const el = document.activeElement;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && session) return;   // mid-typing: next check
      try { sessionStorage.setItem('imoves.reloadedFor', live); } catch (e) { return; }
      location.reload();
    } catch (e) { /* offline: next check */ }
  }
  async function init() {
    checkVersion();
    const m = location.hash.match(/^#\/login\/(\d+)\/([^/?#]+)/);
    if (m) {
      // Take the passcode out of the address bar and history straight away.
      history.replaceState(null, '', location.pathname + location.search + '#/');
      return passcodeSignIn(+m[1], decodeURIComponent(m[2]));
    }
    try { session = JSON.parse(lsGet(LS_SESSION) || 'null'); } catch (e) { session = null; }
    if (session && (session.expires_at || 0) * 1000 < Date.now() + 60000 && !(await refresh())) session = null;
    if (!session) { showLogin(); return false; }
    return afterAuth(false);
  }

  // v0.79: the password is checked against Quickbase at this moment, every time, by the
  // web-login function (web-poc/functions/web-login) - not against a copy taken overnight.
  // The function returns a single-use token, exchanged here for a session as passcodeSignIn does.
  async function signIn(email, password) {
    const fail = 'We can’t check your details right now. Please try again in a moment.';
    let r;
    try {
      r = await fetch(`${SUPABASE_URL}/functions/v1/web-login`, {
        method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, login_cookie: loginCookie() }),
      });
    } catch (e) { throw new Error(fail); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.token_hash) throw new Error(j.error || fail);
    const v = await gotrue('verify', { type: j.type || 'magiclink', token_hash: j.token_hash });
    if (!v.ok) throw new Error(fail);
    const s = await v.json();
    store({ access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at || Math.floor(Date.now() / 1000) + (s.expires_in || 3600) });
    return afterAuth(true);
  }

  function clearSession() {
    const t = session && session.access_token;
    store(null); lsSet(LS_TOKEN, null); lsSet(LS_VIA, null); lsSet(LS_ME_AT, null); me = null;
    if (t) gotrue('logout', null, t).catch(() => {});
  }

  // Staff "log in as" link: whoever is signed in on this browser is signed out first,
  // as on the live platform.
  async function passcodeSignIn(userId, passcode) {
    clearSession();
    app.innerHTML = '<div class="loading">Signing in from Quickbase…</div>';
    try {
      const r = await fetch(`${SUPABASE_URL}/functions/v1/web-passcode-login`, {
        method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId, passcode }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.token_hash) throw new Error(j.error || `Sign-in from Quickbase failed (${r.status}).`);
      const v = await gotrue('verify', { type: j.type || 'magiclink', token_hash: j.token_hash });
      if (!v.ok) throw new Error(`Sign-in from Quickbase failed at the last step (${v.status}). Open the link again.`);
      const s = await v.json();
      store({ access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at || Math.floor(Date.now() / 1000) + (s.expires_in || 3600) });
      lsSet(LS_VIA, 'passcode');
      return afterAuth(true);
    } catch (e) {
      showLogin(e.message);
      return false;
    }
  }

  function signOut(reason) {
    const t = session && session.access_token;
    store(null); lsSet(LS_TOKEN, null); lsSet(LS_VIA, null); lsSet(LS_ME_AT, null); me = null;
    if (timer) clearInterval(timer);
    if (t) gotrue('logout', null, t).catch(() => {});
    renderUser();
    showLogin(reason === 'elsewhere'
      ? 'Your account has signed in somewhere else, so this session has ended. Only one sign-in at a time is allowed.'
      : reason === 'gone' ? 'This account is no longer active. Please contact imoves if you think this is a mistake.'
      : reason === 'bye' ? 'You have signed out.' : '');
  }

  // The live header carries no user name: Log Out lives in the Menu dropdown. The PoC adds
  // a "Passcode" badge beside the school name while impersonating from Quickbase.
  function renderUser() {
    document.body.classList.toggle('signed-out', !session);
    const badge = document.getElementById('passcodebadge');
    if (badge) badge.remove();
    if (!session) {
      for (const id of ['userctx', 'scrollable-navbar', 'usermenu']) { const x = document.getElementById(id); if (x) x.innerHTML = ''; }
      for (const id of ['stickybanner', 'upgradebtn']) { const x = document.getElementById(id); if (x) x.classList.add('hidden'); }
      return;
    }
    if (me && me.passcode) {
      const ctx = document.getElementById('userctx');
      if (ctx) ctx.insertAdjacentHTML('beforeend', ` <span class="badge passcode" id="passcodebadge" title="Signed in from Quickbase with this user’s passcode">Passcode</span>`);
    }
  }

  function showLogin(message = '') {
    document.body.classList.add('signed-out');
    setBg(null);
    // v0.68: the subject buttons moved into #scrollable-navbar in v0.25.6 and #subjectbar went, so this
    // line threw and a signed-out visitor was left on "Loading..." with no sign-in form.
    const bar = document.getElementById('scrollable-navbar'); if (bar) bar.innerHTML = '';
    app.innerHTML = `
      <div class="login-wrap">
        <form class="login-card" id="loginform" novalidate>
          <img src="https://imovesnew.s3.eu-west-1.amazonaws.com/platformlogo/logo" alt="imoves" class="login-logo">
          <h1>Sign in</h1>
          <p class="muted light">Use your imoves email address and password.</p>
          ${message ? `<div class="notice" role="status">${esc(message)}</div>` : ''}
          <div class="notice hidden" id="loginerror" role="alert"></div>
          <label for="le">Email address</label>
          <input id="le" type="email" autocomplete="email" required>
          <label for="lp">Password</label>
          <input id="lp" type="password" autocomplete="current-password" required>
          <div class="text-1 text-end me-2 forgot"><a href="${esc(OLD_PLATFORM_RESET)}" tabindex="-1">Forgot password?</a></div>
          <div class="version-switch">
            <span class="vs-label" id="vs-new">New (Beta)</span>
            <button type="button" role="switch" aria-checked="false" id="versionswitch" aria-label="Use the legacy version instead of the new version"><span></span></button>
            <span class="vs-label" id="vs-old">Legacy version</span>
            <span class="version-info">
              <button type="button" id="versioninfo" aria-label="About the new version" aria-expanded="false" aria-describedby="versiontip"><i class="bi-info-circle"></i></button>
              <span role="tooltip" id="versiontip">The new version includes a range of performance improvements to give you a quicker, smoother imoves.</span>
            </span>
          </div>
          <p class="muted light small hidden" id="legacynote">The legacy version has its own sign-in page. Use the same email address and password there.</p>
          <button class="btn btn-primary" type="submit" id="loginbtn"><i class="bi-box-arrow-in-right"></i> Sign in</button>
        </form>
      </div>`;
    // v0.78: "Forgot password?" is the legacy sign-in page's own link, in the same place and style, with no
    // other text; the version switch is left-aligned.
    // v0.77: the version switch is a small, quiet control under the password (the new version is the one
    // we want used). Off = new (Beta), the default on every visit. On = legacy: the fields are set aside
    // and the button opens the legacy platform's own sign-in page (OLD_PLATFORM_LOGIN in config.js),
    // because the legacy platform cannot accept a sign-in passed from another site.
    const sw = document.getElementById('versionswitch'), btn0 = document.getElementById('loginbtn');
    const SIGN_IN = '<i class="bi-box-arrow-in-right"></i> Sign in';
    const legacy = () => sw.getAttribute('aria-checked') === 'true';
    const setLegacy = on => {
      sw.setAttribute('aria-checked', String(on));
      document.getElementById('loginform').classList.toggle('legacy', on);
      document.getElementById('le').disabled = on; document.getElementById('lp').disabled = on;
      document.getElementById('legacynote').classList.toggle('hidden', !on);
      document.getElementById('loginerror').classList.add('hidden');
      btn0.innerHTML = on ? '<i class="bi-box-arrow-up-right"></i> Go to legacy sign-in' : SIGN_IN;
    };
    sw.addEventListener('click', () => setLegacy(!legacy()));
    document.getElementById('vs-new').addEventListener('click', () => setLegacy(false));
    document.getElementById('vs-old').addEventListener('click', () => setLegacy(true));
    // The (i) beside the switch: hover and keyboard focus show the tip through CSS; a tap or click
    // pins it open, and a tap elsewhere or Esc closes it.
    const info = document.getElementById('versioninfo');
    const tip = open => info.setAttribute('aria-expanded', String(open));
    info.addEventListener('click', e => { e.stopPropagation(); tip(info.getAttribute('aria-expanded') !== 'true'); });
    document.getElementById('loginform').addEventListener('click', () => tip(false));
    document.getElementById('loginform').addEventListener('keydown', e => { if (e.key === 'Escape') tip(false); });
    document.getElementById('loginform').addEventListener('submit', async e => {
      e.preventDefault();
      if (legacy()) { location.href = OLD_PLATFORM_LOGIN; return; }
      const err = document.getElementById('loginerror'), btn = document.getElementById('loginbtn');
      err.classList.add('hidden');
      btn.disabled = true; btn.innerHTML = 'Signing in…';
      try {
        if (await signIn(document.getElementById('le').value.trim(), document.getElementById('lp').value)) await startApp();
      } catch (ex) {
        err.textContent = ex.message; err.classList.remove('hidden');
        btn.disabled = false; btn.innerHTML = SIGN_IN;
      }
    });
    document.getElementById('le').focus();
  }

  document.addEventListener('visibilitychange', () => { if (!document.hidden) watch(); });

  // v0.81: after an action that writes to Quickbase, read the user's record back at once.
  async function refreshNow() {
    if ((await refreshMe(true)) === 'gone') return signOut('gone');
    const fresh = await loadMe(); if (fresh && me) Object.assign(me, fresh);
  }
  return { refreshNow, init, refresh, signOut, showLogin, renderUser, me: () => me, accessToken: () => session && session.access_token, isStaff };
})();
