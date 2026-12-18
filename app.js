// Cooler Inventory — multi-warehouse version (Firebase Auth + Cloud Firestore)
import { firebaseConfig as CFG } from './config.js?v=17';
import { T, LANGS } from './i18n.js?v=17';
import { xlsx } from './xlsx.js?v=17';

const FBV = 'https://www.gstatic.com/firebasejs/10.12.2/';
const SEED = [
  ['lv-riga-centrs', 'Rīga Centrs', 'LV'], ['lv-riga-adazi', 'Rīga Ādaži', 'LV'], ['lv-jelgava', 'Jelgava', 'LV'],
  ['lv-kuldiga', 'Kuldīga', 'LV'], ['lv-daugavpils', 'Daugavpils', 'LV'],
  ['ee-tallinn', 'Tallinn', 'EE'], ['ee-johvi', 'Jõhvi', 'EE'], ['ee-tartu', 'Tartu', 'EE'],
  ['lt-klaipeda', 'Klaipėda', 'LT'], ['lt-siauliai', 'Šiauliai', 'LT'], ['lt-vilnius', 'Vilnius', 'LT'], ['lt-kaunas', 'Kaunas', 'LT']
];
const COUNTRIES = ['LV', 'EE', 'LT'];
const ROLES = ['admin', 'baltic', 'central', 'country', 'manager', 'worker'];
const ALLC = ['admin', 'baltic']; // roles that see all three countries
const allC = () => ALLC.includes(role());
const noC = r => ALLC.includes(r); // roles stored without a country
const seeAll = () => allC() || role() === 'central'; // central warehouse manager: sees every warehouse, manages only its own
const ro = () => role() === 'central' && S.wid !== S.prof.warehouse; // view-only warehouse for this user
const whRole = () => ['manager', 'central'].includes(role()); // tied to one warehouse
const CHUNK = 500;
// Collections share the Firebase project with CS BMS, so they carry an inv_ prefix.
const COL = { config: 'inv_config', users: 'inv_users', usernames: 'inv_usernames', warehouses: 'inv_warehouses' };

/* ---------- small helpers ---------- */
const $ = id => document.getElementById(id);
const APP = $('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = {
  get(k, d) { try { const v = localStorage.getItem('ci-' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('ci-' + k, JSON.stringify(v)); } catch (e) { } }
};
let lang = ls.get('lang', '') || (() => { const n = (navigator.language || 'en').slice(0, 2).toLowerCase(); return { lv: 'lv', lt: 'lt', et: 'et' }[n] || 'en'; })();
function t(k, v) {
  let s = T[lang]?.[k] ?? T.en[k] ?? T.lv[k] ?? k;
  if (v) s = s.replace(/\{(\w+)\}/g, (_, x) => v[x] ?? '');
  return s;
}
const loc = () => ({ lv: 'lv-LV', lt: 'lt-LT', et: 'et-EE', en: 'en-GB' }[lang] || 'en-GB');
const fmt = x => { const d = new Date(x); return isNaN(d) ? '' : d.toLocaleDateString(loc()) + ' ' + d.toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit', second: '2-digit' }); };
const fmtShort = x => { const d = new Date(x); return isNaN(d) ? '' : d.toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit', second: '2-digit' }); };
const nz = (v, norm = true) => { v = String(v ?? '').trim(); return norm ? v.replace(/\s+/g, '').toUpperCase() : v; };
const keyId = k => 'k_' + encodeURIComponent(k).replace(/\./g, '%2E').slice(0, 700);
const iso = () => new Date().toISOString();
const normUser = u => String(u || '').trim().toLowerCase();
const okUser = u => /^[a-z0-9][a-z0-9._-]{2,39}$/.test(u);
const genPass = () => { const a = 'abcdefghjkmnpqrstuvwxyz23456789'; let s = ''; const r = crypto.getRandomValues(new Uint32Array(8)); for (const x of r) s += a[x % a.length]; return s; };
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
const SERIAL_HEAD = /^(serial\s*(number|no\.?|nr\.?|#)|s\/n|s[eē]rijas\s*(numurs|nr\.?)|serijos\s*(numeris|nr\.?)|seerianumber|seerianr\.?)$/i;
const ITEM_HEAD = /^item$/i;

function toast(msg) { const e = $('toast'); e.textContent = msg; e.style.display = 'block'; clearTimeout(toast.h); toast.h = setTimeout(() => e.style.display = 'none', 3400); }
function openModal(html) { $('modalCard').innerHTML = html; $('modal').classList.add('on'); const f = $('modalCard').querySelector('input,select,button'); f && f.focus(); }
function closeModal() { $('modal').classList.remove('on'); $('modalCard').innerHTML = ''; focusScan(); }
function ask(title, text, fn) {
  openModal(`<h2>${esc(title)}</h2><p class="sub">${esc(text)}</p><div class="row" style="margin-top:16px;justify-content:flex-end"><button class="ghost" data-act="mclose">${t('btn.cancel')}</button><button id="askYes">${t('btn.yes')}</button></div>`);
  $('askYes').onclick = () => { closeModal(); fn(); };
}
const modalOpen = () => $('modal').classList.contains('on');
function focusScan() { const s = $('scan'); if (s && !modalOpen()) s.focus({ preventScroll: true }); }

/* ---------- install as an app (PWA) ---------- */
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let installEvt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; });
addEventListener('appinstalled', () => { installEvt = null; toast(t('pwa.done')); });
const installBtn = (cls = 'ghost wide') => standalone ? '' : `<button type="button" class="${cls}" data-act="install">📲 ${t('pwa.install')}</button>`;
async function installApp() {
  if (installEvt) { const e = installEvt; installEvt = null; e.prompt(); await e.userChoice.catch(() => {}); return; }
  const steps = isIOS ? ['pwa.ios1', 'pwa.ios2', 'pwa.ios3'] : ['pwa.and1', 'pwa.and2', 'pwa.and3'];
  openModal(`<h2>${t('pwa.install')}</h2><p class="sub">${t('pwa.why')}</p>
    <ol style="margin:14px 0 0;padding-inline-start:22px;line-height:1.7">${steps.map(k => `<li>${t(k)}</li>`).join('')}</ol>
    <div class="row" style="margin-top:16px;justify-content:flex-end"><button class="ghost" data-act="mclose">${t('btn.close')}</button></div>`);
}
if ('serviceWorker' in navigator && isSecureContext) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));

/* ---------- state ---------- */
let F = {}, auth, db, creator = null;
const S = {
  user: null, prof: null, whs: [], wid: '', wh: null, view: 'scan',
  cur: null, hist: null, periods: null, users: null,
  mine: new Map(), session: [], last: null, pending: 0, online: navigator.onLine, boot: false,
  un: {}, mtab: 'scans', usersLoaded: false,
  hh: ls.get('hh', false), sound: ls.get('sound', true)
};
const role = () => S.prof?.role;
const isMgr = () => ['admin', 'baltic', 'central', 'country', 'manager'].includes(role());
const isTop = () => ['admin', 'baltic', 'country'].includes(role());
const emptyCtx = (pid = '') => ({ pid, period: null, rows: [], headers: [], idx: new Map(), norm: true, listAt: null, scans: new Map(), counters: {} });
function unsub(...names) { for (const n of names) { try { S.un[n] && S.un[n](); } catch (e) { } S.un[n] = null; } }
const whName = id => S.whs.find(w => w.id === id)?.name || id || '—';
const cName = c => c ? t('c.' + c) : '—';

/* ---------- list helpers ---------- */
function buildIdx(ctx) { ctx.idx = new Map(); ctx.rows.forEach((r, i) => { const k = nz(r.split('\t')[0], ctx.norm); if (k && !ctx.idx.has(k)) ctx.idx.set(k, i); }); }
const cols = (ctx, i) => ctx.rows[i] ? ctx.rows[i].split('\t') : [];
const mi = ctx => (ctx.headers || []).findIndex((h, i) => i > 0 && ITEM_HEAD.test(String(h).trim()));
const model = (ctx, i) => { const j = mi(ctx); return i == null || j < 0 ? '' : (cols(ctx, i)[j] || ''); };
function stats(ctx) {
  const okKeys = new Set(), bad = new Set(); let dup = 0, scans = 0;
  for (const s of ctx.scans.values()) { const k = nz(s.sn, ctx.norm); scans += 1 + (s.dup || 0); dup += s.dup || 0; if (ctx.idx.has(k)) okKeys.add(k); else bad.add(k); }
  const total = ctx.idx.size, ok = okKeys.size;
  return { total, ok, bad: bad.size, miss: total - ok, okKeys, dup, scans, pct: total ? Math.round(ok / total * 1000) / 10 : 0 };
}
const scanSt = (ctx, s) => ctx.idx.has(nz(s.sn, ctx.norm)) ? 'ok' : 'bad';
function counterSum(ctx) { let found = 0, extra = 0, dup = 0; const by = {}; for (const c of Object.values(ctx.counters)) { found += c.found || 0; extra += c.extra || 0; dup += c.dup || 0; by[c.who || '—'] = (by[c.who || '—'] || 0) + (c.found || 0) + (c.extra || 0); } return { found: Math.max(0, found), extra: Math.max(0, extra), dup, by }; }

/* ---------- Firebase ---------- */
async function initFirebase() {
  const [A, AU, FS] = await Promise.all([import(FBV + 'firebase-app.js'), import(FBV + 'firebase-auth.js'), import(FBV + 'firebase-firestore.js')]);
  F = { ...A, ...AU, ...FS };
  // Own app name: keeps this app's sign-in and offline cache apart from CS BMS, which uses the same Firebase project on the same site.
  const app = F.initializeApp(CFG, 'cooler-inventory');
  auth = F.getAuth(app);
  try { db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) }); }
  catch (e) { db = F.getFirestore(app); }
}
function creatorAuth() {
  if (!creator) { const a = F.initializeApp(CFG, 'cooler-inventory-creator'); creator = F.initializeAuth(a, { persistence: F.inMemoryPersistence }); }
  return creator;
}
const synthEmail = un => un + '.' + Math.random().toString(36).slice(2, 7) + '@' + (CFG.authDomain || (CFG.projectId + '.firebaseapp.com'));
const D = (...p) => F.doc(db, ...p);
const C = (...p) => F.collection(db, ...p);
function track(p) {
  S.pending++; syncLine();
  return p.then(r => { S.pending--; S.online = true; syncLine(); return r; }, e => { S.pending--; syncLine(); throw e; });
}

/* ---------- start ---------- */
document.addEventListener('click', e => { const a = e.target.closest('[data-act]'); if (a && ACT[a.dataset.act]) ACT[a.dataset.act](a, e); });
$('modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
addEventListener('online', () => { S.online = true; syncLine(); });
addEventListener('offline', () => { S.online = false; syncLine(); });

(async () => {
  if (!CFG) { renderSetup(); return; }
  try { await initFirebase(); } catch (e) { APP.innerHTML = `<div class="centerbox card"><h2>${t('err.load')}</h2><p class="sub">${esc(e.message)}</p></div>`; return; }
  F.onAuthStateChanged(auth, async u => {
    if (S.boot) return;
    if (!u) {
      cleanup();
      let adm = null; try { adm = await withTimeout(F.getDoc(D(COL.config, 'admin')), 8000); } catch (e) { }
      if (adm && !adm.exists()) renderBootstrap(); else renderLogin(S.loginMsg || ''); S.loginMsg = '';
      return;
    }
    await enter(u);
  });
})();

function cleanup() { unsub('wh', 'per', 'scans', 'cnt', 'prof'); S.user = S.prof = null; S.whs = []; S.wid = ''; S.cur = null; S.hist = null; S.periods = null; S.users = null; S.session = []; S.last = null; camClose(); }

function langSelect(id = 'langSel') { return `<select id="${id}" aria-label="Language">${LANGS.map(([c, n]) => `<option value="${c}"${c === lang ? ' selected' : ''}>${n}</option>`).join('')}</select>`; }
function bindLang(id = 'langSel', after) {
  const s = $(id); if (!s) return;
  s.onchange = () => { lang = s.value; ls.set('lang', lang); document.documentElement.lang = lang;
    if (S.prof) F.updateDoc(D(COL.users, S.prof.uid), { lang }).catch(() => { });
    after ? after() : renderShell(); };
}

/* ---------- setup / bootstrap / login ---------- */
function renderSetup() {
  APP.innerHTML = `<div class="centerbox"><div class="card"><h1>${t('app.name')}</h1><p class="sub">${t('setup.text')}</p><p class="hint">${t('setup.file')}</p><div style="margin-top:12px">${langSelect()}</div></div></div>`;
  bindLang('langSel', renderSetup);
}
function renderBootstrap(msg = '') {
  APP.innerHTML = `<div class="centerbox"><form class="card" id="bootForm" autocomplete="off">
    <div class="row" style="justify-content:space-between"><h2 style="margin:0">${t('boot.title')}</h2>${langSelect()}</div>
    <p class="sub" style="margin:8px 0 14px">${t('boot.text')}</p>
    <label for="bUser">${t('f.username')}</label><input type="text" id="bUser" autocapitalize="none" spellcheck="false">
    <label for="bName" style="margin-top:10px">${t('f.name')}</label><input type="text" id="bName">
    <label for="bPass" style="margin-top:10px">${t('f.password')}</label><input type="password" id="bPass">
    <p class="hint">${t('f.userHint')}</p>
    <button type="submit" class="wide">${t('boot.go')}</button><p class="err" id="bErr">${esc(msg)}</p></form></div>`;
  bindLang('langSel', () => renderBootstrap());
  $('bootForm').onsubmit = async e => {
    e.preventDefault();
    const un = normUser($('bUser').value), name = $('bName').value.trim(), pass = $('bPass').value;
    if (!okUser(un)) { $('bErr').textContent = t('f.userHint'); return; }
    if (!name || pass.length < 6) { $('bErr').textContent = t('err.passLen'); return; }
    S.boot = true; $('bErr').textContent = t('boot.working');
    try {
      const email = synthEmail(un);
      const cred = await F.createUserWithEmailAndPassword(auth, email, pass);
      const uid = cred.user.uid;
      const b = F.writeBatch(db);
      b.set(D(COL.config, 'admin'), { uid });
      b.set(D(COL.users, uid), { username: un, name, role: 'admin', country: '', warehouse: '', active: true, lang, createdAt: iso(), createdBy: un });
      b.set(D(COL.usernames, un), { email, uid });
      await b.commit();
      const b2 = F.writeBatch(db);
      SEED.forEach(([id, n, c], i) => b2.set(D(COL.warehouses, id), { name: n, country: c, order: i, current: '', currentName: '', currentStatus: '', count: 0, listAt: 0 }));
      await b2.commit();
      S.boot = false; await enter(cred.user);
    } catch (err) { S.boot = false; $('bErr').textContent = t('err.generic') + ' ' + (err.code || err.message); }
  };
}
function renderLogin(msg = '') {
  APP.innerHTML = `<div class="centerbox"><form class="card" id="loginForm">
    <div class="row" style="justify-content:space-between"><div class="brand"><i></i>${t('app.name')}</div>${langSelect()}</div>
    <h1 style="margin:16px 0 14px">${t('login.title')}</h1>
    <label for="lUser">${t('f.username')}</label><input type="text" id="lUser" autocomplete="username" autocapitalize="none" spellcheck="false" value="${esc(ls.get('lastUser', ''))}">
    <label for="lPass" style="margin-top:10px">${t('f.password')}</label><input type="password" id="lPass" autocomplete="current-password">
    <button type="submit" class="wide">${t('login.go')}</button><p class="err" id="lErr">${esc(msg)}</p>
    <p class="hint">${t('login.forgot')}</p></form><div style="margin-top:12px">${installBtn()}</div></div>`;
  bindLang('langSel', () => renderLogin());
  (ls.get('lastUser', '') ? $('lPass') : $('lUser')).focus();
  $('loginForm').onsubmit = async e => {
    e.preventDefault();
    const un = normUser($('lUser').value), pass = $('lPass').value;
    if (!un || !pass) return;
    $('lErr').textContent = t('login.working');
    try {
      const m = await F.getDoc(D(COL.usernames, un));
      if (!m.exists()) throw { code: 'auth/invalid-credential' };
      ls.set('lastUser', un);
      await F.signInWithEmailAndPassword(auth, m.data().email, pass);
    } catch (err) {
      const c = err.code || '';
      $('lErr').textContent = /too-many/.test(c) ? t('login.tooMany') : /network|unavailable|offline/.test(c + err.message) ? t('login.offline') : t('login.bad');
    }
  };
}

async function enter(u) {
  let p = null;
  try { const s = await F.getDoc(D(COL.users, u.uid)); p = s.exists() ? s.data() : null; } catch (e) { }
  if (!p || !p.active) { S.loginMsg = t('login.inactive'); await F.signOut(auth); return; }
  S.user = u; S.prof = { uid: u.uid, ...p };
  if (p.lang && T[p.lang] && p.lang !== lang) { lang = p.lang; ls.set('lang', lang); }
  document.documentElement.lang = lang;
  S.un.prof = F.onSnapshot(D(COL.users, u.uid), s => {
    const d = s.data();
    if (!d || !d.active) { logout(t('login.inactive')); return; }
    S.prof = { uid: u.uid, ...d };
  }, () => { });
  try {
    const snap = await F.getDocs(C(COL.warehouses));
    const all = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    S.whs = all.filter(w => seeAll() || (role() === 'country' && w.country === S.prof.country) || w.id === S.prof.warehouse)
      .sort((a, b) => COUNTRIES.indexOf(a.country) - COUNTRIES.indexOf(b.country) || (a.order ?? 99) - (b.order ?? 99) || a.name.localeCompare(b.name));
  } catch (e) { S.whs = []; }
  const last = ls.get('wid', '');
  S.wid = S.prof.warehouse && !isTop() ? S.prof.warehouse : (S.whs.find(w => w.id === last)?.id || S.whs[0]?.id || '');
  S.view = isTop() ? 'dash' : (whRole() && innerWidth >= 700 ? 'manage' : 'scan');
  renderShell();
  if (S.wid) selectWh(S.wid);
}
async function logout(msg) {
  S.loginMsg = msg || '';
  cleanup();
  await F.signOut(auth).catch(() => { });
}

/* ---------- warehouse + period subscriptions ---------- */
function selectWh(wid) {
  unsub('wh', 'per', 'scans', 'cnt');
  S.wid = wid; ls.set('wid', wid); S.wh = S.whs.find(w => w.id === wid) || null;
  S.cur = emptyCtx(); S.hist = null; S.periods = null; S.last = null;
  S.un.wh = F.onSnapshot(D(COL.warehouses, wid), snap => {
    if (!snap.exists()) return;
    S.wh = { id: wid, ...snap.data() };
    const i = S.whs.findIndex(w => w.id === wid); if (i >= 0) S.whs[i] = S.wh;
    const pid = S.wh.current || '';
    if (pid !== S.cur.pid) attachPeriod(pid);
    refresh();
  }, () => refresh());
  refresh();
}
function attachPeriod(pid) {
  unsub('per', 'scans', 'cnt');
  S.cur = emptyCtx(pid); S.periods = null;
  if (S.hist && S.hist.pid === pid) S.hist = null;
  if (!pid) { refresh(); return; }
  const base = [COL.warehouses, S.wid, 'periods', pid];
  const ctx = S.cur;
  S.un.per = F.onSnapshot(D(...base), async snap => {
    const p = snap.data(); if (!p || S.cur !== ctx) return;
    ctx.period = p; ctx.norm = p.norm !== false; ctx.headers = p.headers || [];
    if (p.listAt !== ctx.listAt) { ctx.listAt = p.listAt; ctx.listReady = false; await loadList(ctx, base); ctx.listReady = true; }
    refresh(); syncCounters(ctx);
  }, () => refresh());
  S.un.cnt = F.onSnapshot(C(...base, 'counters'), snap => {
    ctx.counters = {}; snap.forEach(d => ctx.counters[d.id] = d.data()); ctx.cntReady = true; refresh(); syncCounters(ctx);
  }, () => { });
  if (isMgr()) S.un.scans = F.onSnapshot(C(...base, 'scans'), { includeMetadataChanges: true }, snap => {
    ctx.scans = new Map(); snap.forEach(d => ctx.scans.set(d.id, { id: d.id, ...d.data(), pending: d.metadata.hasPendingWrites }));
    ctx.scansLive = !snap.metadata.fromCache && !snap.metadata.hasPendingWrites; refresh(); syncCounters(ctx);
  }, () => { });
  refresh();
}
// The overview reads per-person counters that are written at scan time. When the list is uploaded or replaced
// after scanning started, those counters go stale (a scan counted "not in list" may now be in it). Whoever can
// manage the warehouse and has the full list and scans open recounts them from the scans, so both views agree.
const canMgWh = () => { const r = role(); return r === 'admin' || r === 'baltic' || (r === 'country' && S.wh?.country === S.prof.country) || (['manager', 'central'].includes(r) && S.wid === S.prof.warehouse); };
function syncCounters(ctx) {
  clearTimeout(ctx.syncT);
  ctx.syncT = setTimeout(async () => {
    if (S.cur !== ctx || !ctx.pid || !ctx.listReady || !ctx.scansLive || !ctx.cntReady || !canMgWh() || !navigator.onLine) return;
    const want = {};
    for (const sc of ctx.scans.values()) {
      if (!sc.uid) continue;
      const w = want[sc.uid] ||= { found: 0, extra: 0, who: sc.who || '', at: '' };
      if (ctx.idx.has(nz(sc.sn, ctx.norm))) w.found++; else w.extra++;
      if ((sc.t || '') > w.at) { w.at = sc.t || ''; w.who = sc.who || w.who; }
    }
    for (const uid of Object.keys(ctx.counters)) want[uid] ||= { found: 0, extra: 0 };
    const b = F.writeBatch(db); let n = 0;
    for (const [uid, w] of Object.entries(want)) {
      const c = ctx.counters[uid] || {};
      if ((c.found || 0) === w.found && (c.extra || 0) === w.extra) continue;
      const d = { found: w.found, extra: w.extra }; if (w.who) d.who = w.who; if (w.at && !c.at) d.at = w.at;
      b.set(D(COL.warehouses, S.wid, 'periods', ctx.pid, 'counters', uid), d, { merge: true }); n++;
    }
    if (n) { try { await b.commit(); } catch (e) { } }
  }, 3000);
}
async function loadList(ctx, base) {
  const tok = (ctx.tok = (ctx.tok || 0) + 1);
  try {
    const snap = await F.getDocs(C(...base, 'chunks'));
    if (tok !== ctx.tok) return;
    const parts = snap.docs.map(d => d.data()).filter(d => (d.i ?? 0) < (ctx.period?.chunks ?? 1e9)).sort((a, b) => a.i - b.i);
    ctx.rows = parts.flatMap(d => Array.isArray(d.rows) ? d.rows.map(String) : []);
  } catch (e) { }
  buildIdx(ctx);
}
async function loadCtx(wid, pid, withScans = true) {
  const base = [COL.warehouses, wid, 'periods', pid];
  const ctx = emptyCtx(pid);
  const p = await F.getDoc(D(...base)); ctx.period = p.data() || {}; ctx.norm = ctx.period.norm !== false; ctx.headers = ctx.period.headers || [];
  await loadList(ctx, base);
  if (withScans) { const s = await F.getDocs(C(...base, 'scans')); s.forEach(d => ctx.scans.set(d.id, { id: d.id, ...d.data() })); }
  return ctx;
}

/* ---------- shell ---------- */
function renderShell() {
  if (!S.prof) return;
  camClose();
  const tabs = [['scan', t('tab.scan')]];
  if (isMgr()) tabs.push(['manage', t('tab.manage')]);
  if (isTop() || role() === 'central') tabs.push(['dash', t('tab.dash')]);
  if (isMgr()) tabs.push(['users', t('tab.users')]);
  if (!tabs.some(x => x[0] === S.view)) S.view = 'scan';
  const many = S.whs.length > 1;
  const whSel = many ? `<select id="whSel" aria-label="${t('f.warehouse')}">${COUNTRIES.map(c => {
    const ws = S.whs.filter(w => w.country === c); return ws.length ? `<optgroup label="${esc(cName(c))}">${ws.map(w => `<option value="${esc(w.id)}"${w.id === S.wid ? ' selected' : ''}>${esc(w.name)}</option>`).join('')}</optgroup>` : '';
  }).join('')}</select>` : `<span class="chip">${esc(whName(S.wid))}</span>`;
  APP.innerHTML = `<header class="top"><div class="topin">
      <div class="brand"><i></i>${t('app.name')}</div>
      <div class="row">${whSel}
        <span class="chip"><span class="dot" id="syncDot"></span><span id="syncTxt"></span></span>
        ${langSelect()}
        <button class="chip" data-act="me">${esc(S.prof.name)}</button></div></div>
      ${tabs.length > 1 ? `<div class="navband"><div class="tabs" role="tablist">${tabs.map(([k, n]) => `<button role="tab" data-act="view" data-v="${k}" aria-selected="${k === S.view}">${n}</button>`).join('')}</div></div>` : ''}
    </header><main id="view"></main>`;
  bindLang();
  if ($('whSel')) $('whSel').onchange = e => { selectWh(e.target.value); if (S.view === 'users') renderView(); };
  renderView();
  syncLine();
}
function renderView() {
  const v = $('view'); if (!v) return;
  camClose();
  if (S.view === 'scan') { v.innerHTML = scanHTML(); bindScan(); }
  else if (S.view === 'manage') { v.innerHTML = manageHTML(); bindManage(); }
  else if (S.view === 'dash') { v.innerHTML = dashHTML(); loadDash(); }
  else if (S.view === 'users') { v.innerHTML = usersHTML(); bindUsers(); }
  refresh();
}
function refresh() {
  if (!S.prof) return;
  syncLine();
  if (S.view === 'scan') updScan();
  else if (S.view === 'manage') updManage();
}
function syncLine() {
  const d = $('syncDot'), x = $('syncTxt'); if (!d) return;
  let txt, c = '';
  if (!navigator.onLine) { txt = S.pending ? t('sync.offlineN', { n: S.pending }) : t('sync.offline'); c = 'wait'; }
  else if (S.pending) { txt = t('sync.pending', { n: S.pending }); c = 'wait'; }
  else { txt = t('sync.ok'); c = 'on'; }
  d.className = 'dot ' + c; x.textContent = txt;
}

/* ---------- actions ---------- */
const ACT = {
  mclose: () => closeModal(),
  install: () => installApp(),
  view: a => { S.view = a.dataset.v; for (const b of document.querySelectorAll('[data-act=view]')) b.setAttribute('aria-selected', b === a); renderView(); },
  me: () => meModal(),
  logout: () => { closeModal(); logout(); },
  mtab: a => { S.mtab = a.dataset.t; for (const b of document.querySelectorAll('[data-act=mtab]')) b.setAttribute('aria-selected', b === a); updManage(); },
  openWh: a => { const w = a.dataset.w; if ($('whSel')) $('whSel').value = w; selectWh(w); S.view = 'manage'; renderShell(); },
  delScan: a => delScanAsk(a.dataset.id),
  ex: a => exportReport(a.dataset.k),
  newPer: () => newPeriodModal(),
  closePer: () => setPeriodStatus('closed'),
  delPer: () => deletePeriodModal(),
  openPer: () => setPeriodStatus('open'),
  dashRefresh: () => loadDash(),
  dashReport: () => consolidatedReport(),
  uEdit: a => editUserModal(a.dataset.uid),
  uReset: a => resetUserModal(a.dataset.uid),
  whAdd: () => whModal(),
  whEdit: a => whModal(a.dataset.w),
  copy: async () => {
    const ctx = mctx(); if (!ctx?.pid) return;
    const rows = [...ctx.scans.values()].sort((x, y) => x.t < y.t ? -1 : 1).map(s => { const k = nz(s.sn, ctx.norm); return [s.sn, model(ctx, ctx.idx.get(k)), t('st.' + (ctx.idx.has(k) ? 'ok' : 'bad')), fmt(s.t), s.who, s.dup || 0].join('\t'); });
    try { await navigator.clipboard.writeText([t('c.sn'), t('c.model'), t('c.status'), t('c.time'), t('c.worker'), t('c.repeats')].join('\t') + '\n' + rows.join('\n')); toast(t('m.copied')); } catch (e) { toast(t('err.generic')); }
  }
};

/* ---------- me modal ---------- */
function meModal() {
  const p = S.prof;
  const link = location.origin + location.pathname;
  openModal(`<h2>${esc(p.name)}</h2>
    <p class="sub">${esc(p.username)} · ${t('role.' + p.role)}${p.warehouse ? ' · ' + esc(whName(p.warehouse)) : p.country ? ' · ' + esc(cName(p.country)) : ''}</p>
    <form id="pwForm" style="margin-top:16px"><h3>${t('me.changePass')}</h3>
      <label for="pwOld">${t('me.oldPass')}</label><input type="password" id="pwOld" autocomplete="current-password">
      <label for="pwNew" style="margin-top:8px">${t('me.newPass')}</label><input type="password" id="pwNew" autocomplete="new-password">
      <div class="row" style="margin-top:10px"><button type="submit" class="ghost">${t('btn.save')}</button></div><p class="err" id="pwErr"></p></form>
    ${standalone ? '' : `<div style="margin-top:16px">${installBtn()}</div>`}
    <h3 style="margin-top:16px">${t('me.appLink')}</h3><p class="hint" style="margin-top:0">${esc(link)}</p><div class="qr" id="meQr"></div>
    <div class="row" style="margin-top:16px;justify-content:space-between"><button class="danger" data-act="logout">${t('me.logout')}</button><button class="ghost" data-act="mclose">${t('btn.close')}</button></div>`);
  if (window.QRCode) try { new QRCode($('meQr'), { text: link, width: 160, height: 160 }); } catch (e) { }
  $('pwForm').onsubmit = async e => {
    e.preventDefault();
    const o = $('pwOld').value, n = $('pwNew').value;
    if (n.length < 6) { $('pwErr').textContent = t('err.passLen'); return; }
    try {
      await F.reauthenticateWithCredential(auth.currentUser, F.EmailAuthProvider.credential(auth.currentUser.email, o));
      await F.updatePassword(auth.currentUser, n);
      closeModal(); toast(t('me.passChanged'));
    } catch (err) { $('pwErr').textContent = /wrong|invalid/.test(err.code || '') ? t('me.oldWrong') : t('err.generic') + ' ' + (err.code || ''); }
  };
}

/* ====================== SCAN VIEW ====================== */
function scanHTML() {
  return `<div class="band">
    <p class="sub" id="perLine"></p>
    <div class="scantop" style="margin-top:10px">
      <div class="card">
        <form id="scanForm" autocomplete="off">
          <label for="scan">${t('scan.label')}</label>
          <input type="text" id="scan" spellcheck="false" autocapitalize="characters" placeholder="${t('scan.ph')}">
          <div class="row" style="margin-top:10px"><button type="submit">${t('scan.check')}</button><button type="button" class="ghost" id="undoBtn">${t('scan.undo')}</button></div>
        </form>
        <button type="button" class="ghost wide" id="camBtn">${t('scan.cam')}</button>
        <div class="camBox" id="camBox" hidden><video id="camVid" playsinline muted></video><div class="frame"></div></div>
        <p class="hint">${t('scan.hint')} <label for="camFile" style="display:inline;font:inherit;text-decoration:underline;cursor:pointer">${t('scan.photo')}</label></p>
        <input type="file" id="camFile" accept="image/*" capture="environment" hidden>
        <label class="chk"><input type="checkbox" id="optHH"${S.hh ? ' checked' : ''}> ${t('scan.hh')}</label>
        <label class="chk"><input type="checkbox" id="optSound"${S.sound ? ' checked' : ''}> ${t('scan.sound')}</label>
      </div>
      <div class="verdict" id="verdict" aria-live="assertive"><div class="big" id="vBig">${t('v.ready')}</div><div class="sn" id="vSn"></div><div class="info" id="vInfo"></div></div>
    </div>
    <div class="progline"><span id="progTxt"></span><span id="mineTxt" class="sub"></span></div>
    <div class="bar"><i id="progBar"></i></div>
    <h2 style="margin-top:20px">${t('scan.recent')}</h2>
    <ul class="recent" id="recent"></ul>
  </div>`;
}
// Scanner diagnostics: open the app with #debug at the end of the address. Shows what the device sends.
function scanDebug(sc) {
  let box = $('scanDbg');
  if (!box) { box = document.createElement('pre'); box.id = 'scanDbg'; box.style.cssText = 'position:fixed;inset-inline:6px;bottom:6px;max-height:42vh;overflow:auto;z-index:50;margin:0;padding:8px;font:11px/1.35 monospace;background:#101418;color:#d7f7c4;border-radius:10px;opacity:.93;white-space:pre-wrap'; document.body.append(box); }
  const lines = [navigator.userAgent, 'standalone=' + standalone + ' hh=' + S.hh];
  const t0 = performance.now(), log = m => { lines.push(((performance.now() - t0) / 1000).toFixed(2) + 's ' + m); while (lines.length > 40) lines.splice(2, 1); box.textContent = lines.join('\n'); box.scrollTop = 1e9; };
  const q = v => JSON.stringify(v); let last = sc.value;
  sc.addEventListener('keydown', e => log(`keydown key=${q(e.key)} code=${q(e.code)} kc=${e.keyCode}`), true);
  sc.addEventListener('keyup', e => log(`keyup key=${q(e.key)} kc=${e.keyCode}`), true);
  sc.addEventListener('beforeinput', e => log(`beforeinput ${e.inputType} data=${q(e.data)}`), true);
  sc.addEventListener('input', e => { last = sc.value; log(`input ${e.inputType || ''} value=${q(sc.value)}`); }, true);
  sc.addEventListener('focus', () => log('focus'), true); sc.addEventListener('blur', () => log('blur'), true);
  sc.addEventListener('paste', () => log('paste'), true);
  document.addEventListener('keydown', e => { if (e.target !== sc) log(`page keydown key=${q(e.key)} kc=${e.keyCode} on ${e.target.tagName}`); }, true);
  setInterval(() => { if (sc.value !== last) { log(`value now ${q(sc.value)} (no input event)`); last = sc.value; } }, 100);
  setInterval(() => { const a = document.activeElement; box.dataset.f = a ? (a.id || a.tagName) : '-'; }, 500);
  log('ready — scan a barcode');
}
function bindScan() {
  const sc = $('scan');
  sc.setAttribute('inputmode', S.hh ? 'none' : 'text');
  // Re-arm the field after every scan: blur and focus again, the same thing switching handheld mode does.
  // Some handhelds (e.g. Newland) stop delivering scans into a field whose text the page changed until it is focused anew.
  const rearm = () => { if (!document.body.contains(sc) || modalOpen()) return; sc.blur(); setTimeout(() => { if (!modalOpen()) sc.focus({ preventScroll: true }); }, 60); };
  $('scanForm').onsubmit = e => { e.preventDefault(); const v = sc.value; if (v.trim() && !pickSn(v) && role() !== 'admin') { doScan(v); sc.focus({ preventScroll: true }); return; } doScan(v); sc.value = ''; rearm(); };
  sc.addEventListener('keydown', e => { if (e.key === 'Tab' && sc.value.trim()) { e.preventDefault(); doScan(sc.value); sc.value = ''; rearm(); } });
  // Scanners that send no Enter (or whose Enter gets lost): a burst of characters that then stops is a finished scan.
  // Hand typing is far slower than a scanner, so it never triggers this; in handheld mode any pause of 0.3 s does.
  let burstStart = 0, burstTimer = 0, lastIn = 0, evVal = '', polled = '';
  const fire = () => { const v = sc.value; if (!v.trim()) return; sc.value = ''; evVal = ''; doScan(v); rearm(); };
  sc.addEventListener('input', () => {
    clearTimeout(burstTimer);
    const v = sc.value;
    if (/[\r\n]/.test(v)) { // some scanners put the line break into the field instead of pressing Enter
      sc.value = ''; v.split(/[\r\n]+/).filter(x => x.trim()).forEach(x => doScan(x)); rearm(); return;
    }
    const now = performance.now(), gap = now - lastIn; lastIn = now; evVal = sc.value;
    if (!v) { burstStart = 0; return; }
    if (v.length === 1 || !burstStart || gap > 500) burstStart = now; // a pause means a new entry started
    // only a complete serial number (LV/LT/EE + 8 digits) is sent by itself; anything else waits for Enter or Check
    if (!pickSn(v)) return;
    const fast = performance.now() - burstStart < 40 * v.length + 120;
    if (fast || S.hh || fullSn(v)) burstTimer = setTimeout(() => { if (sc.value === v) { burstStart = 0; fire(); } }, S.hh ? 300 : 180);
  });
  // Some scanners (e.g. Newland "Fill in EditText directly") set the field's text without any keyboard or input event.
  // Text that appears that way and then stays put is a scan.
  clearInterval(S.scanPoll);
  S.scanPoll = setInterval(() => {
    if (!document.body.contains(sc)) { clearInterval(S.scanPoll); return; }
    const v = sc.value; if (!v) evVal = '';
    if (v.trim() && v !== evVal && v === polled && pickSn(v)) { polled = ''; evVal = ''; fire(); return; }
    polled = v;
    // keep the field ready: if nothing else has focus (focus fell to the page), take it back
    const a = document.activeElement;
    if (S.hh && S.view === 'scan' && !modalOpen() && (!a || a === document.body) && !document.hidden) rearm();
  }, 250);
  if (!S.scanWake) { // coming back to the app (screen on, switched apps): re-arm
    S.scanWake = () => { const f = $('scan'); if (f && S.view === 'scan' && !modalOpen() && !document.hidden) { f.blur(); setTimeout(() => f.focus({ preventScroll: true }), 60); } };
    document.addEventListener('visibilitychange', S.scanWake); addEventListener('pageshow', S.scanWake); addEventListener('focus', S.scanWake);
  }
  if (/debug/i.test(location.hash)) scanDebug(sc);
  $('undoBtn').onclick = undo;
  $('camBtn').onclick = () => (camStream || zx) ? camClose() : camOpen();
  $('camFile').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return; toast(t('scan.reading'));
    try { const v = await decodeFile(f); if (v) { $('toast').style.display = 'none'; doScan(v); } else toast(t('scan.noCode')); } catch (err) { toast(t('scan.noImage')); }
  };
  $('optHH').onchange = e => { S.hh = e.target.checked; ls.set('hh', S.hh); sc.setAttribute('inputmode', S.hh ? 'none' : 'text'); sc.blur(); sc.focus(); };
  $('optSound').onchange = e => { S.sound = e.target.checked; ls.set('sound', S.sound); rearm(); };
  rearm();
}
document.addEventListener('keydown', e => {
  const a = document.activeElement;
  if (S.view !== 'scan' || modalOpen() || !$('scan')) return;
  if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && !/INPUT|TEXTAREA|SELECT/.test(a?.tagName || '')) $('scan').focus({ preventScroll: true });
});
function updScan() {
  if (!$('perLine')) return;
  const c = S.cur, p = c?.period;
  $('perLine').textContent = !S.wid ? t('scan.noWh') : !c?.pid ? t('scan.noPeriod', { wh: whName(S.wid) })
    : `${whName(S.wid)} · ${t('scan.period')} ${p?.name || ''}${p?.status === 'closed' ? ' · ' + t('per.closed') : ''}`;
  const total = c?.idx.size || 0;
  let found;
  if (isMgr() && c) found = stats(c).ok; else found = c ? Math.min(total, counterSum(c).found) : 0;
  $('progTxt').textContent = total ? t('scan.progress', { a: found, b: total }) : (c?.pid ? t('scan.noList') : '');
  $('progBar').style.width = (total ? Math.round(found / total * 100) : 0) + '%';
  const mine = S.session.filter(s => s.wid === S.wid && s.pid === c?.pid);
  $('mineTxt').textContent = mine.length ? t('scan.mine', { n: mine.length, f: mine.filter(s => s.st === 'ok').length }) : '';
  $('recent').innerHTML = mine.slice(-10).reverse().map(s => `<li><div><b>${esc(s.sn)}</b><small>${s.model ? esc(s.model) + ' · ' : ''}${esc(fmtShort(s.t))}</small></div>${pill(s.st)}</li>`).join('') || `<li class="empty">${t('scan.none')}</li>`;
  $('undoBtn').disabled = !S.last;
}
const pill = st => `<span class="pill ${st}">${t('st.' + st)}</span>`;

let ac = null;
function beep(kind) {
  if (S.sound) { try { ac = ac || new AudioContext(); const o = ac.createOscillator(), g = ac.createGain(); o.connect(g); g.connect(ac.destination);
    o.type = kind === 'ok' ? 'sine' : 'square'; o.frequency.value = { ok: 1200, bad: 220, dup: 600, off: 300 }[kind]; g.gain.value = .15; o.start(); o.stop(ac.currentTime + { ok: .12, bad: .45, dup: .25, off: .3 }[kind]); } catch (e) { } }
  try { navigator.vibrate && navigator.vibrate(kind === 'ok' ? 60 : [200, 80, 200]); } catch (e) { }
}
function verdict(st, big, sn, info) {
  const v = $('verdict'); if (!v) return;
  v.className = 'verdict ' + st; void v.offsetWidth; v.classList.add('flash');
  $('vBig').textContent = big; $('vSn').textContent = sn || ''; $('vInfo').textContent = info || '';
}
function extra(ctx, i) {
  if (i == null) return ''; const c = cols(ctx, i), H = ctx.headers || [], m = mi(ctx);
  return [model(ctx, i) ? t('w.model') + ': ' + model(ctx, i) : '', ...H.map((h, j) => j > 0 && j !== m && c[j] && h ? h + ': ' + c[j] : '')].filter(Boolean).slice(0, 4).join(' · ');
}

// Cooler serial numbers: country code + 8 digits, e.g. LV10010041, LT…, EE….
const SN_RE = /(LV|LT|EE)\d{8}/;
const pickSn = v => (String(v || '').toUpperCase().replace(/\s+/g, '').match(SN_RE) || [null])[0];
const fullSn = v => /^(LV|LT|EE)\d{8}$/.test(String(v || '').toUpperCase().replace(/\s+/g, ''));
async function doScan(raw) {
  const txt = String(raw || '').trim().slice(0, 200); if (!txt) return;
  // administrators may also enter numbers in other formats (typed and confirmed with Enter / Check)
  const sn = pickSn(txt) || (role() === 'admin' ? txt.toUpperCase().replace(/\s+/g, '') : null);
  if (!sn) { verdict('bad', t('v.badFormat'), txt, t('v.badFormatInfo')); beep('bad'); return false; }
  const ctx = S.cur;
  if (!ctx || !ctx.pid || !ctx.period) { verdict('off', t('v.noPeriod'), sn, t('v.noPeriodInfo')); beep('off'); return; }
  if (ctx.period.status !== 'open') { verdict('off', t('v.closed'), sn, t('v.closedInfo')); beep('off'); return; }
  if (ro()) { verdict('off', t('v.viewOnly'), sn, t('m.viewOnly')); beep('off'); return; }
  const wid = S.wid, pid = ctx.pid, k = nz(sn, ctx.norm), id = keyId(k), now = iso(), me = S.prof.name;
  const inList = ctx.idx.has(k), md = model(ctx, ctx.idx.get(k));
  const ref = D(COL.warehouses, wid, 'periods', pid, 'scans', id);
  const cref = D(COL.warehouses, wid, 'periods', pid, 'counters', S.user.uid);
  let prev = ctx.scans.get(id) || S.mine.get(pid + '/' + id) || null;
  if (!prev) { try { const s = await withTimeout(F.getDoc(ref), 2500); if (s.exists()) prev = s.data(); } catch (e) { } }
  let st;
  if (prev) {
    st = 'dup';
    verdict('dup', t('v.dup'), sn, t('v.dupInfo', { who: prev.who || '—', t: fmt(prev.t) }) + (inList ? '' : ' · ' + t('st.bad')));
    track(F.updateDoc(ref, { dup: F.increment(1), lastDupAt: now, lastDupWho: me })).catch(() => { });
    track(F.setDoc(cref, { who: me, dup: F.increment(1), at: now }, { merge: true })).catch(() => { });
    S.last = { type: 'dup', ref, cref, sn, wid, pid };
  } else {
    st = inList ? 'ok' : 'bad';
    const data = { sn, t: now, uid: S.user.uid, who: me, dup: 0 };
    S.mine.set(pid + '/' + id, data);
    verdict(st, st === 'ok' ? t('v.ok') : t('v.bad'), sn, st === 'ok' ? (extra(ctx, ctx.idx.get(k)) || t('v.okInfo')) : (ctx.rows.length ? t('v.badInfo') : t('v.noList')));
    const field = inList ? 'found' : 'extra';
    track(F.setDoc(ref, data)).catch(() => {
      // somebody else saved this serial first: count it as a repeat instead
      S.mine.delete(pid + '/' + id);
      F.updateDoc(ref, { dup: F.increment(1), lastDupAt: now, lastDupWho: me }).catch(() => { });
      F.setDoc(cref, { [field]: F.increment(-1), dup: F.increment(1) }, { merge: true }).catch(() => { });
      toast(t('scan.lateDup', { sn }));
    });
    track(F.setDoc(cref, { who: me, [field]: F.increment(1), at: now }, { merge: true })).catch(() => { });
    S.last = { type: 'new', ref, cref, sn, field, wid, pid, key: pid + '/' + id };
  }
  S.session.push({ sn, st, model: md, t: now, wid, pid });
  if (S.session.length > 500) S.session.shift();
  beep(st); refresh();
}
async function undo() {
  const l = S.last; if (!l) return; S.last = null;
  try {
    if (l.type === 'new') { await track(withTimeout(F.deleteDoc(l.ref), 8000)).catch(() => { }); S.mine.delete(l.key); F.setDoc(l.cref, { [l.field]: F.increment(-1) }, { merge: true }).catch(() => { }); }
    else { F.updateDoc(l.ref, { dup: F.increment(-1) }).catch(() => { }); F.setDoc(l.cref, { dup: F.increment(-1) }, { merge: true }).catch(() => { }); }
    const i = S.session.map(s => s.sn).lastIndexOf(l.sn); if (i >= 0) S.session.splice(i, 1);
    verdict('', t('v.ready'), '', t('scan.undone', { sn: l.sn })); $('verdict') && ($('verdict').className = 'verdict');
  } catch (e) { toast(t('err.generic')); }
  refresh(); focusScan();
}

/* camera */
let camStream = null, camT = null, zx = null, lastCode = '', lastAt = 0;
function hit(v) { const n = Date.now(); if (!v || !pickSn(v) || (v === lastCode && n - lastAt < 3000)) return; lastCode = v; lastAt = n; doScan(v); }
async function camOpen() {
  const v = $('camVid'); if (!v) return; $('camBox').hidden = false; $('camBtn').textContent = t('scan.camOff');
  try {
    if ('BarcodeDetector' in window) {
      const det = new BarcodeDetector();
      camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      v.srcObject = camStream; await v.play();
      const loop = async () => { if (!camStream) return; try { if (v.readyState >= 2) { const r = await det.detect(v); if (r.length) hit(r[0].rawValue); } } catch (e) { } camT = setTimeout(loop, 120); }; loop();
    } else if (window.ZXing) {
      zx = new ZXing.BrowserMultiFormatReader();
      await zx.decodeFromConstraints({ video: { facingMode: { ideal: 'environment' } } }, v, r => { if (r) hit(r.getText()); });
    } else throw new Error('no decoder');
    $('camBox').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  } catch (e) { camClose(); toast(t('scan.camErr')); }
}
function camClose() {
  clearTimeout(camT);
  if (camStream) { camStream.getTracks().forEach(x => x.stop()); camStream = null; }
  if (zx) { try { zx.reset(); } catch (e) { } zx = null; }
  if ($('camVid')) $('camVid').srcObject = null;
  if ($('camBox')) $('camBox').hidden = true;
  if ($('camBtn')) $('camBtn').textContent = t('scan.cam');
}
document.addEventListener('visibilitychange', () => { if (document.hidden) camClose(); });
async function decodeFile(file) {
  const bmp = await createImageBitmap(file), s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  if ('BarcodeDetector' in window) { try { const r = await new BarcodeDetector().detect(bmp); if (r.length) return r[0].rawValue; } catch (e) { } }
  if (window.ZXing) { try { const h = new Map(); h.set(ZXing.DecodeHintType.TRY_HARDER, true); return (await new ZXing.BrowserMultiFormatReader(h).decodeFromImageUrl(c.toDataURL('image/jpeg', .9))).getText(); } catch (e) { } }
  return null;
}

/* ====================== MANAGE VIEW ====================== */
const mctx = () => S.hist || S.cur;
function manageHTML() {
  return `<div class="band">
    <div class="row" style="justify-content:space-between;align-items:flex-end">
      <div><h1 id="mTitle"></h1><p class="sub" id="mPer"></p></div>
      <div style="min-width:220px"><label for="perSel">${t('m.periodSel')}</label><select id="perSel"></select></div>
    </div>
    <div class="stats">
      <div class="stat key"><b id="sProg">0 %</b><span>${t('m.progress')}</span></div>
      <div class="stat"><b id="sTotal">0</b><span>${t('m.total')}</span></div>
      <div class="stat"><b id="sOk" style="color:var(--ok)">0</b><span>${t('m.found')}</span></div>
      <div class="stat"><b id="sMiss" style="color:var(--bad)">0</b><span>${t('m.miss')}</span></div>
      <div class="stat"><b id="sBad" style="color:var(--dup)">0</b><span>${t('m.extra')}</span></div>
    </div>
    <div class="bar"><i id="mBar"></i></div>
    <p class="hint" id="workers"></p>
  </div>
  <div class="band">
    <div class="row" style="justify-content:space-between">
      <div class="tabs" role="tablist">${['scans', 'bad', 'miss', 'list'].map(k => `<button role="tab" data-act="mtab" data-t="${k}" aria-selected="${k === S.mtab}">${t('mt.' + k)}</button>`).join('')}</div>
      <div style="width:min(280px,100%)"><input type="search" id="q" placeholder="${t('m.search')}" aria-label="${t('m.search')}"></div>
    </div>
    <div class="listwrap scroll"><table class="stack" id="tbl"></table></div>
  </div>
  <div class="band"><div class="cols">
    <div class="card" id="listCard">
      <h2>${t('m.listTitle')}</h2>
      <div id="listCtl">
        <label for="file">${t('m.file')}</label>
        <input type="file" id="file" accept=".xlsx,.xls,.xlsm,.xlsb,.csv,.txt,.tsv">
        <p class="hint">${t('m.fileHint')}</p>
        <div id="colPick" hidden style="margin-top:12px">
          <label for="col">${t('m.colPick')}</label><select id="col"></select>
          <label class="chk"><input type="checkbox" id="hasHead" checked> ${t('m.hasHead')}</label>
          <div class="row" style="margin-top:10px"><button type="button" id="useCol">${t('m.useCol')}</button></div>
        </div>
        <label for="paste" style="margin-top:16px">${t('m.paste')}</label>
        <textarea id="paste" placeholder="SN123456&#10;SN123457"></textarea>
        <div class="row" style="margin-top:10px"><button type="button" class="ghost" id="usePaste">${t('m.usePaste')}</button></div>
        <p class="hint">${t('m.replaceHint')}</p>
      </div>
      <p class="sub" id="listOff" hidden></p>
    </div>
    <div class="card">
      <h2>${t('m.reports')}</h2>
      <p class="sub" style="margin-bottom:12px">${t('m.legend')}</p>
      <div class="row">
        <button type="button" data-act="ex" data-k="full">${t('r.full')}</button>
        <button type="button" class="ghost" data-act="ex" data-k="scans">${t('r.scans')}</button>
        <button type="button" class="ghost" data-act="ex" data-k="miss">${t('r.miss')}</button>
      </div>
      <div class="row" style="margin-top:10px"><button type="button" class="ghost" data-act="copy">${t('m.copy')}</button></div>
      <h2 style="margin-top:22px">${t('m.inventory')}</h2>
      <p class="sub" id="perInfo"></p>
      <div class="row" style="margin-top:10px" id="perBtns"></div>
    </div>
  </div></div>`;
}
function bindManage() {
  $('q').oninput = updManage;
  $('perSel').onchange = async e => {
    const pid = e.target.value;
    if (!pid || pid === S.cur?.pid) { S.hist = null; updManage(); return; }
    toast(t('m.loading'));
    try { S.hist = await loadCtx(S.wid, pid); $('toast').style.display = 'none'; } catch (err) { toast(t('err.generic')); S.hist = null; }
    updManage();
  };
  $('file').onchange = onFile;
  $('useCol').onclick = () => buildFromGrid(+$('col').value, $('hasHead').checked ? 0 : -1);
  $('usePaste').onclick = () => {
    const v = $('paste').value; if (!v.trim()) { toast(t('m.nothing')); return; }
    fname = t('m.pasted'); $('paste').value = ''; const g = parseText(v);
    if (!useGrid(g)) { grid = g; if (Math.max(...g.map(r => r.length)) > 1) showPicker(g); else buildFromGrid(0, -1); }
  };
  loadPeriods();
}
async function loadPeriods() {
  if (!S.wid) return;
  try {
    const s = await F.getDocs(F.query(C(COL.warehouses, S.wid, 'periods'), F.orderBy('createdAt', 'desc'), F.limit(36)));
    S.periods = s.docs.map(d => ({ id: d.id, ...d.data() }));
  } catch (e) { S.periods = []; }
  updManage();
}
function updManage() {
  if (!$('mTitle')) return;
  const ctx = mctx(), cur = S.cur, p = ctx?.period;
  $('mTitle').textContent = whName(S.wid);
  $('mPer').textContent = !ctx?.pid ? t('m.noPeriod') : `${t('scan.period')} ${p?.name || ''} · ${p?.status === 'closed' ? t('per.closed') : t('per.open')}${S.hist ? ' · ' + t('m.history') : ''}${p?.src ? ' · ' + p.src : ''}`;
  // period selector
  const ps = S.periods || [];
  const opts = [...ps]; if (cur?.pid && !opts.some(x => x.id === cur.pid) && cur.period) opts.unshift({ id: cur.pid, ...cur.period });
  const sel = $('perSel'), want = ctx?.pid || '';
  const html = opts.length ? opts.map(o => `<option value="${esc(o.id)}"${o.id === want ? ' selected' : ''}>${esc(o.name)}${o.id === cur?.pid ? ' · ' + t('m.current') : ''}</option>`).join('') : `<option value="">—</option>`;
  if (sel.dataset.h !== html) { sel.innerHTML = html; sel.dataset.h = html; }
  // stats
  const st = stats(ctx || emptyCtx());
  $('sTotal').textContent = st.total; $('sOk').textContent = st.ok; $('sMiss').textContent = st.miss; $('sBad').textContent = st.bad;
  $('sProg').textContent = String(st.pct).replace('.', ',') + ' %'; $('mBar').style.width = st.pct + '%';
  const by = {}; for (const s of (ctx?.scans || new Map()).values()) by[s.who || '—'] = (by[s.who || '—'] || 0) + 1;
  $('workers').textContent = Object.keys(by).length ? t('m.byWorker') + ' ' + Object.entries(by).sort((a, b) => b[1] - a[1]).map(([w, n]) => w + ' ' + n).join(' · ') + (st.dup ? ' · ' + t('m.dups', { n: st.dup }) : '') : '';
  // list controls
  const editable = !ro() && !S.hist && cur?.pid && cur.period?.status === 'open';
  $('listCtl').hidden = !editable; $('listOff').hidden = editable;
  $('listOff').textContent = ro() ? t('m.viewOnly') : !cur?.pid ? t('m.startFirst') : S.hist ? t('m.histNoEdit') : t('m.closedNoEdit');
  // period info + buttons
  $('perInfo').textContent = cur?.pid ? t('m.curInfo', { n: cur.period?.name || '', s: cur.period?.status === 'closed' ? t('per.closed') : t('per.open'), d: fmt(cur.period?.createdAt), w: cur.period?.createdBy || '' }) : t('m.noPeriod');
  $('perBtns').innerHTML = ro() ? `<p class="hint" style="margin:0">${t('m.viewOnly')}</p>` : `<button type="button" data-act="newPer">${t('m.newPer')}</button>` +
    (cur?.pid ? (cur.period?.status === 'closed' ? `<button type="button" class="ghost" data-act="openPer">${t('m.reopen')}</button>` : `<button type="button" class="ghost" data-act="closePer">${t('m.close')}</button>`) : '') +
    (role() === 'admin' && ctx?.pid ? `<button type="button" class="danger" data-act="delPer">${t('m.delPer')}</button>` : '');
  // table
  const q = nz($('q').value), m = v => !q || nz(v).includes(q), H = ctx?.headers || [];
  let html2 = '';
  if (!ctx?.pid) html2 = `<tbody><tr><td class="empty">${t('m.noPeriod')}</td></tr></tbody>`;
  else if (S.mtab === 'scans' || S.mtab === 'bad') {
    const rows = [...ctx.scans.values()].map(s => ({ s, st: scanSt(ctx, s) })).filter(o => (S.mtab === 'scans' || o.st === 'bad') && (m(o.s.sn) || m(o.s.who))).sort((a, b) => a.s.t < b.s.t ? 1 : -1);
    html2 = `<thead><tr><th>${t('c.sn')}</th><th>${t('c.model')}</th><th>${t('c.status')}</th><th>${t('c.time')}</th><th>${t('c.worker')}</th><th>${t('c.repeats')}</th><th></th></tr></thead><tbody>` +
      rows.slice(0, 500).map(({ s, st }) => `<tr><td><b>${esc(s.sn)}</b>${s.pending ? `<span class="pend">${t('m.pending')}</span>` : ''}</td><td>${esc(model(ctx, ctx.idx.get(nz(s.sn, ctx.norm))))}</td><td>${pill(st)}</td><td class="t">${esc(fmt(s.t))}</td><td>${esc(s.who)}</td><td class="num">${s.dup ? esc(s.dup) : ''}</td><td>${S.hist || ro() ? '' : `<button class="x" data-act="delScan" data-id="${esc(s.id)}">${t('btn.delete')}</button>`}</td></tr>`).join('') + '</tbody>';
    if (!rows.length) html2 = `<tbody><tr><td class="empty">${ctx.scans.size ? t('m.noMatch') : t('m.noScans')}</td></tr></tbody>`;
  } else {
    const rows = []; ctx.idx.forEach((i, k) => { const c = cols(ctx, i); if ((S.mtab === 'list' || !st.okKeys.has(k)) && c.some(v => m(v))) rows.push({ k, c }); });
    html2 = `<thead><tr><th>${t('c.sn')}</th><th>${t('c.status')}</th>${H.slice(1).map(h => '<th>' + esc(ITEM_HEAD.test(String(h).trim()) ? t('c.model') : h || '—') + '</th>').join('')}</tr></thead><tbody>` +
      rows.slice(0, 1000).map(r => `<tr><td><b>${esc(r.c[0])}</b></td><td>${pill(st.okKeys.has(r.k) ? 'ok' : 'miss')}</td>${H.slice(1).map((h, j) => '<td>' + esc(r.c[j + 1]) + '</td>').join('')}</tr>`).join('') + '</tbody>';
    if (!rows.length) html2 = `<tbody><tr><td class="empty">${ctx.rows.length ? (S.mtab === 'miss' ? t('m.allFound') : t('m.noMatch')) : t('m.noList')}</td></tr></tbody>`;
    else if (rows.length > 1000) html2 += `<tbody><tr><td class="empty">${t('m.first1000', { n: rows.length })}</td></tr></tbody>`;
  }
  $('tbl').innerHTML = html2;
}
function delScanAsk(id) {
  const ctx = S.cur, s = ctx?.scans.get(id); if (!s) return;
  ask(t('m.delTitle'), `${s.sn} · ${fmt(s.t)} · ${s.who}`, async () => {
    const base = [COL.warehouses, S.wid, 'periods', ctx.pid];
    try {
      await track(F.deleteDoc(D(...base, 'scans', id)));
      const field = scanSt(ctx, s) === 'ok' ? 'found' : 'extra';
      F.setDoc(D(...base, 'counters', s.uid), { [field]: F.increment(-1), dup: F.increment(-(s.dup || 0)) }, { merge: true }).catch(() => { });
    } catch (e) { toast(t('err.generic')); }
  });
}

/* periods */
function newPeriodModal() {
  const d = new Date(), def = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  const hasPrev = S.cur?.pid && S.cur.rows.length;
  openModal(`<h2>${t('m.newPer')}</h2><p class="sub">${t('m.newPerText')}</p>
    <label for="npName" style="margin-top:12px">${t('m.perName')}</label><input type="text" id="npName" value="${esc(def)}">
    ${hasPrev ? `<label class="chk"><input type="checkbox" id="npCopy" checked> ${t('m.copyList', { n: S.cur.idx.size })}</label>` : ''}
    <label class="chk"><input type="checkbox" id="npNorm" checked> ${t('m.norm')}</label>
    <div class="row" style="margin-top:16px;justify-content:flex-end"><button class="ghost" data-act="mclose">${t('btn.cancel')}</button><button id="npGo">${t('m.start')}</button></div><p class="err" id="npErr"></p>`);
  $('npGo').onclick = async () => {
    const name = $('npName').value.trim().slice(0, 40) || def, copy = $('npCopy')?.checked, norm = $('npNorm').checked;
    const pid = 'p' + Date.now().toString(36), wid = S.wid, old = S.cur;
    const b = F.writeBatch(db);
    b.set(D(COL.warehouses, wid, 'periods', pid), { name, status: 'open', createdAt: iso(), createdBy: S.prof.name, norm, listAt: 0, chunks: 0, count: 0, src: '', headers: [] });
    if (old?.pid && old.period?.status === 'open') b.update(D(COL.warehouses, wid, 'periods', old.pid), { status: 'closed', closedAt: iso() });
    b.update(D(COL.warehouses, wid), { current: pid, currentName: name, currentStatus: 'open', count: 0, listAt: 0 });
    try {
      $('npGo').disabled = true;
      await track(b.commit());
      if (copy && old?.rows.length) await saveList(wid, pid, old.rows, old.headers, old.period?.src || '');
      closeModal(); toast(t('m.started', { n: name })); S.hist = null; loadPeriods();
    } catch (e) { $('npErr').textContent = t('err.generic') + ' ' + (e.code || ''); $('npGo').disabled = false; }
  };
}
// Admin only: delete the inventory shown (current or one picked from history) with its list, scans and counters.
function deletePeriodModal() {
  const ctx = mctx(); if (!ctx?.pid || role() !== 'admin') return;
  const wid = S.wid, pid = ctx.pid, name = ctx.period?.name || pid;
  ask(t('m.delPerTitle', { n: name, w: whName(wid) }), t('m.delPerText'), async () => {
    toast(t('m.loading'));
    try { await deletePeriod(wid, pid); toast(t('m.delPerDone', { n: name })); S.hist = null; loadPeriods(); refresh(); }
    catch (e) { console.error(e); toast(t('err.generic') + ' ' + (e.code || e.message || '')); }
  });
}
async function deletePeriod(wid, pid) {
  const base = [COL.warehouses, wid, 'periods', pid];
  for (const sub of ['scans', 'chunks', 'counters']) {
    const snap = await F.getDocs(C(...base, sub));
    const ids = snap.docs.map(d => d.id);
    for (let i = 0; i < ids.length; i += 400) {
      const b = F.writeBatch(db); ids.slice(i, i + 400).forEach(id => b.delete(D(...base, sub, id))); await b.commit();
    }
  }
  // the warehouse falls back to its newest remaining inventory, or to none
  const wh = (await F.getDoc(D(COL.warehouses, wid))).data() || {};
  const b = F.writeBatch(db);
  b.delete(D(...base));
  if (wh.current === pid) {
    const rest = await F.getDocs(F.query(C(COL.warehouses, wid, 'periods'), F.orderBy('createdAt', 'desc'), F.limit(3)));
    const nxt = rest.docs.map(d => ({ id: d.id, ...d.data() })).find(p => p.id !== pid);
    b.update(D(COL.warehouses, wid), nxt ? { current: nxt.id, currentName: nxt.name || '', currentStatus: nxt.status || 'closed', count: nxt.count || 0, listAt: nxt.listAt || 0 }
      : { current: '', currentName: '', currentStatus: '', count: 0, listAt: 0 });
  }
  await b.commit();
}
async function setPeriodStatus(status) {
  const c = S.cur; if (!c?.pid) return;
  const go = async () => {
    const b = F.writeBatch(db);
    b.update(D(COL.warehouses, S.wid, 'periods', c.pid), status === 'closed' ? { status, closedAt: iso() } : { status });
    b.update(D(COL.warehouses, S.wid), { currentStatus: status });
    try { await track(b.commit()); loadPeriods(); } catch (e) { toast(t('err.generic')); }
  };
  if (status === 'closed') ask(t('m.close'), t('m.closeText'), go); else go();
}

/* list import */
let grid = null, fname = '';
async function saveList(wid, pid, rows, headers, src) {
  const chunks = []; for (let i = 0; i < rows.length; i += CHUNK) chunks.push(rows.slice(i, i + CHUNK));
  const base = [COL.warehouses, wid, 'periods', pid];
  const p = await F.getDoc(D(...base)); const oldN = p.data()?.chunks || 0;
  const ctx = { rows, norm: p.data()?.norm !== false }; buildIdx(ctx);
  const b = F.writeBatch(db);
  chunks.forEach((r, i) => b.set(D(...base, 'chunks', 'c' + i), { i, rows: r }));
  for (let i = chunks.length; i < oldN; i++) b.delete(D(...base, 'chunks', 'c' + i));
  const at = Date.now();
  b.update(D(...base), { listAt: at, chunks: chunks.length, count: ctx.idx.size, src: String(src || '').slice(0, 200), headers: headers.map(String) });
  b.update(D(COL.warehouses, wid), { count: ctx.idx.size, listAt: at });
  await track(b.commit());
  return ctx.idx.size;
}
async function setList(rows, headers, src) {
  const c = S.cur; if (!c?.pid) return;
  const clean = rows.map(r => r.map(v => String(v ?? '').replace(/[\t\r\n]+/g, ' ').trim()).join('\t'));
  toast(t('m.saving'));
  try { const n = await saveList(S.wid, c.pid, clean, headers, src); toast(t('m.loaded', { n })); }
  catch (e) { toast(t('err.generic') + ' ' + (e.code || '')); }
}
function parseText(x) {
  const lines = x.replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
  const d = [';', '\t', ','].map(c => [c, lines.slice(0, 20).reduce((a, l) => a + (l.split(c).length - 1), 0)]).sort((a, b) => b[1] - a[1])[0];
  return lines.map(l => d[1] ? l.split(d[0]).map(v => v.replace(/^"|"$/g, '').trim()) : [l.trim()]);
}
function findSerial(g) { for (let r = 0; r < Math.min(g.length, 30); r++) { const row = g[r] || []; for (let c = 0; c < row.length; c++) if (SERIAL_HEAD.test(String(row[c] ?? '').replace(/\s+/g, ' ').trim())) return { r, c }; } return null; }
function showPicker(g, why) {
  grid = g; const w = Math.max(1, ...g.slice(0, 50).map(r => r.length)); if (w <= 1) { buildFromGrid(0, -1); return; }
  $('col').innerHTML = Array.from({ length: w }, (_, i) => `<option value="${i}">${esc(String(g[0]?.[i] ?? '') || t('m.column') + ' ' + (i + 1))} — ${esc(g[1]?.[i] ?? '')}</option>`).join('');
  $('hasHead').checked = true; $('colPick').hidden = false; $('col').focus(); if (why) toast(why);
}
function buildFromGrid(c, hr) {
  const body = grid.slice(hr + 1), w = Math.max(1, ...grid.map(r => r.length));
  const ic = hr >= 0 ? (grid[hr] || []).findIndex((v, i) => i !== c && ITEM_HEAD.test(String(v ?? '').trim())) : -1;
  const order = [c, ...(ic >= 0 ? [ic] : []), ...Array.from({ length: w }, (_, i) => i).filter(i => i !== c && i !== ic)];
  const headers = hr >= 0 ? order.map(i => String(grid[hr][i] ?? '')) : ['Serial Number'];
  const rows = body.map(r => hr >= 0 ? order.map(i => r[i]) : [r[c]]).filter(r => { const v = String(r[0] ?? '').trim(); return v && !SERIAL_HEAD.test(v); });
  $('colPick').hidden = true; setList(rows, headers, fname);
}
function useGrid(g) { const f = findSerial(g); if (f) { grid = g; buildFromGrid(f.c, f.r); return true; } return false; }
async function onFile(e) {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return; fname = f.name;
  try {
    if (/\.xls[xmb]?$/i.test(f.name)) {
      if (!window.XLSX) { toast(t('m.noXlsx')); return; }
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' }); let first = null;
      for (const n of wb.SheetNames) {
        const g = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: false, defval: '' }).filter(r => r.some(v => String(v).trim()));
        first = first || g; if (useGrid(g)) { if (wb.SheetNames.length > 1) fname = f.name + ' · ' + n; return; }
      }
      showPicker(first || [], t('m.noSerialCol'));
    } else { const g = parseText(await f.text()); if (!useGrid(g)) showPicker(g, t('m.noSerialCol')); }
  } catch (err) { toast(t('m.fileErr')); }
}

/* reports */
const STY = { ok: 2, bad: 4 };
const stamp = () => new Date().toISOString().slice(0, 16).replace('T', '_').replace(':', '-');
const safeName = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-|-$/g, '');
function saveFile(name, blob) { const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 5000); }
function build(kind, ctx, prevKeys) {
  const st = stats(ctx), m = mi(ctx), HJ = (ctx.headers || []).map((h, j) => j).filter(j => j > 0 && j !== m), H = HJ.map(j => ctx.headers[j]);
  const ex = i => { const c = i == null ? [] : cols(ctx, i); return HJ.map(j => c[j] ?? ''); }, md = i => model(ctx, i);
  const sheet = (name, head) => ({ name, rows: [head], st: [1] }), add = (sh, r, s) => { sh.rows.push(r); sh.st.push(s); }, done = sh => (sh.filter = sh.rows.length, sh);
  const scans = [...ctx.scans.values()].sort((a, b) => a.t < b.t ? -1 : 1);
  if (kind === 'scans') {
    const sh = sheet(t('r.sScans'), [t('c.nr'), t('c.sn'), t('c.model'), t('c.status'), t('c.time'), t('c.worker'), t('c.repeats'), ...H]);
    scans.forEach((s, i) => { const k = nz(s.sn, ctx.norm), st2 = ctx.idx.has(k) ? 'ok' : 'bad'; add(sh, [i + 1, s.sn, md(ctx.idx.get(k)), t('st.' + st2), fmt(s.t), s.who, s.dup || 0, ...ex(ctx.idx.get(k))], STY[st2]); });
    return [done(sh)];
  }
  if (kind === 'miss') {
    const sh = sheet(t('r.sMiss'), [t('c.sn'), t('c.model'), t('c.status'), ...H]);
    ctx.idx.forEach((i, k) => { if (!st.okKeys.has(k)) add(sh, [cols(ctx, i)[0], md(i), t('st.miss'), ...ex(i)], 3); });
    return [done(sh)];
  }
  const first = new Map(); for (const s of scans) { const k = nz(s.sn, ctx.norm); if (!first.has(k)) first.set(k, s); }
  const prevH = prevKeys ? [t('c.prev')] : [];
  const sh = sheet(t('r.sFull'), [t('c.sn'), t('c.model'), t('c.status'), t('c.firstScan'), t('c.worker'), t('c.repeats'), ...prevH, ...H]);
  const pv = k => prevKeys ? [prevKeys.has(k) ? t('r.yes') : t('r.no')] : [];
  ctx.idx.forEach((i, k) => { const f = first.get(k); add(sh, [cols(ctx, i)[0], md(i), f ? t('st.ok') : t('st.miss'), f ? fmt(f.t) : '', f ? f.who : '', f ? f.dup || 0 : 0, ...pv(k), ...ex(i)], f ? 2 : 3); });
  first.forEach((f, k) => { if (!ctx.idx.has(k)) add(sh, [f.sn, '', t('st.bad'), fmt(f.t), f.who, f.dup || 0, ...pv(k), ...H.map(() => '')], 4); });
  const sm = sheet(t('r.sModels'), [t('c.model'), t('r.inList'), t('m.found'), t('m.miss'), t('r.pct')]);
  const by = new Map(); ctx.idx.forEach((i, k) => { const n = md(i) || t('r.noModel'), r = by.get(n) || [0, 0]; r[0]++; if (st.okKeys.has(k)) r[1]++; by.set(n, r); });
  [...by].sort((a, b) => a[0].localeCompare(b[0])).forEach(([n, [tt, f]]) => add(sm, [n, tt, f, tt - f, Math.round(f / tt * 1000) / 10], f === tt ? 2 : f === 0 ? 3 : 4));
  done(sm); add(sm, [t('r.totalRow'), st.total, st.ok, st.miss, st.pct], 5); add(sm, [t('m.extra'), st.bad], 5);
  return [done(sh), sm];
}
async function exportReport(kind) {
  const ctx = mctx(); if (!ctx?.pid) { toast(t('m.noPeriod')); return; }
  try {
    let prevKeys = null;
    if (kind === 'full') {
      const ps = S.periods || []; const i = ps.findIndex(p => p.id === ctx.pid); const prev = i >= 0 ? ps[i + 1] : null;
      if (prev) { toast(t('m.loading')); const s = await F.getDocs(C(COL.warehouses, S.wid, 'periods', prev.id, 'scans')); prevKeys = new Set(s.docs.map(d => nz(d.data().sn, ctx.norm))); }
    }
    const names = { full: 'report', scans: 'scans', miss: 'not-found' };
    saveFile(`${safeName(whName(S.wid))}_${safeName(ctx.period?.name || '')}_${names[kind]}_${stamp()}.xlsx`, xlsx(build(kind, ctx, prevKeys)));
  } catch (e) { toast(t('err.generic')); }
}

/* ====================== DASHBOARD ====================== */
function dashHTML() {
  return `<div class="band">
    <div class="row" style="justify-content:space-between;align-items:flex-end">
      <div><h1>${t('d.title')}</h1><p class="sub" id="dSub">${t('m.loading')}</p></div>
      <div class="row"><button class="ghost" data-act="dashRefresh">${t('d.refresh')}</button><button data-act="dashReport">${t('d.report')}</button></div>
    </div>
    <div id="dBody"></div>
    ${role() === 'admin' ? `<div class="country"><h2>${t('d.whAdmin')}</h2><p class="hint" style="margin-top:0">${t('d.whHint')}</p><div class="row" id="whAdminList" style="margin-top:10px"></div><div class="row" style="margin-top:10px"><button class="ghost" data-act="whAdd">${t('d.whAdd')}</button></div></div>` : ''}
  </div>`;
}
let dashT = null;
async function loadDash() {
  clearTimeout(dashT);
  if (S.view !== 'dash' || !$('dBody')) return;
  try {
    const snap = await F.getDocs(C(COL.warehouses));
    const all = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    const vis = all.filter(w => seeAll() || w.country === S.prof.country);
    S.whs = vis.sort((a, b) => COUNTRIES.indexOf(a.country) - COUNTRIES.indexOf(b.country) || (a.order ?? 99) - (b.order ?? 99));
    const cnt = await Promise.all(S.whs.map(w => w.current ? F.getDocs(C(COL.warehouses, w.id, 'periods', w.current, 'counters')).then(s => { let f = 0, x = 0, at = ''; s.forEach(d => { const c = d.data(); f += c.found || 0; x += c.extra || 0; if ((c.at || '') > at) at = c.at; }); return { f: Math.max(0, f), x: Math.max(0, x), at }; }).catch(() => null) : null));
    if (!$('dBody')) return;
    let tf = 0, tt = 0;
    $('dBody').innerHTML = COUNTRIES.map(c => {
      const ws = S.whs.map((w, i) => ({ w, k: cnt[i] })).filter(o => o.w.country === c); if (!ws.length) return '';
      return `<div class="country"><h2>${esc(cName(c))}</h2><div class="cols3">${ws.map(({ w, k }) => {
        const total = w.count || 0, f = Math.min(total, k?.f || 0), pct = total ? Math.round(f / total * 100) : 0; tf += f; tt += total;
        return `<button class="whcard" data-act="openWh" data-w="${esc(w.id)}"><div class="row" style="justify-content:space-between"><b>${esc(w.name)}</b>${w.current ? `<span class="pill ${w.currentStatus === 'closed' ? 'off' : 'ok'}">${w.currentStatus === 'closed' ? t('per.closed') : t('per.open')}</span>` : ''}</div>
          <div class="pct" style="margin-top:10px">${w.current ? pct + ' %' : '—'}</div>
          <div class="bar"><i style="width:${pct}%"></i></div>
          <div class="meta">${w.current ? `${esc(w.currentName || '')} · ${t('d.found', { a: f, b: total })}${k?.x ? ' · ' + t('d.extra', { n: k.x }) : ''}${k?.at ? ' · ' + t('d.last', { t: fmt(k.at) }) : ''}` : t('d.none')}</div></button>`;
      }).join('')}</div></div>`;
    }).join('');
    $('dSub').textContent = t('d.sub', { a: tf, b: tt, t: fmtShort(iso()) });
    if ($('whAdminList')) $('whAdminList').innerHTML = S.whs.map(w => `<button class="x" data-act="whEdit" data-w="${esc(w.id)}">${esc(w.name)} · ${t('btn.edit')}</button>`).join('');
  } catch (e) { if ($('dSub')) $('dSub').textContent = t('err.generic'); }
  dashT = setTimeout(() => { if (!document.hidden) loadDash(); }, 300000);
}
async function consolidatedReport() {
  toast(t('d.building'));
  try {
    const sum = { name: t('r.sSummary'), rows: [[t('c.country'), t('f.warehouse'), t('scan.period'), t('c.status'), t('r.inList'), t('m.found'), t('m.miss'), t('m.extra'), t('r.pct')]], st: [1] };
    const miss = { name: t('r.sMiss'), rows: [[t('c.country'), t('f.warehouse'), t('c.sn'), t('c.model')]], st: [1] };
    const bad = { name: t('r.sExtra'), rows: [[t('c.country'), t('f.warehouse'), t('c.sn'), t('c.time'), t('c.worker')]], st: [1] };
    for (const w of S.whs) {
      if (!w.current) { sum.rows.push([cName(w.country), w.name, '—', '', 0, 0, 0, 0, 0]); sum.st.push(0); continue; }
      const ctx = await loadCtx(w.id, w.current), s = stats(ctx);
      sum.rows.push([cName(w.country), w.name, ctx.period?.name || '', ctx.period?.status === 'closed' ? t('per.closed') : t('per.open'), s.total, s.ok, s.miss, s.bad, s.pct]);
      sum.st.push(s.total && s.ok === s.total ? 2 : s.ok === 0 ? 3 : 4);
      ctx.idx.forEach((i, k) => { if (!s.okKeys.has(k)) { miss.rows.push([cName(w.country), w.name, cols(ctx, i)[0], model(ctx, i)]); miss.st.push(3); } });
      for (const sc of ctx.scans.values()) if (!ctx.idx.has(nz(sc.sn, ctx.norm))) { bad.rows.push([cName(w.country), w.name, sc.sn, fmt(sc.t), sc.who]); bad.st.push(4); }
    }
    for (const sh of [sum, miss, bad]) sh.filter = sh.rows.length;
    saveFile(`inventory_${safeName(role() === 'country' ? S.prof.country : 'all')}_${stamp()}.xlsx`, xlsx([sum, miss, bad]));
    $('toast').style.display = 'none';
  } catch (e) { toast(t('err.generic')); }
}
function whModal(id) {
  const w = id ? S.whs.find(x => x.id === id) : null;
  openModal(`<h2>${w ? t('d.whEdit') : t('d.whAdd')}</h2>
    <label for="wName">${t('f.name')}</label><input type="text" id="wName" value="${esc(w?.name || '')}">
    <label for="wCountry" style="margin-top:10px">${t('f.country')}</label><select id="wCountry"${w ? ' disabled' : ''}>${COUNTRIES.map(c => `<option value="${c}"${w?.country === c ? ' selected' : ''}>${esc(cName(c))}</option>`).join('')}</select>
    <div class="row" style="margin-top:16px;justify-content:flex-end"><button class="ghost" data-act="mclose">${t('btn.cancel')}</button><button id="wGo">${t('btn.save')}</button></div><p class="err" id="wErr"></p>`);
  $('wGo').onclick = async () => {
    const name = $('wName').value.trim(); if (!name) return;
    try {
      if (w) await F.updateDoc(D(COL.warehouses, w.id), { name });
      else { const c = $('wCountry').value, nid = c.toLowerCase() + '-' + safeName(name).toLowerCase() + '-' + Date.now().toString(36).slice(-3);
        await F.setDoc(D(COL.warehouses, nid), { name, country: c, order: 50, current: '', currentName: '', currentStatus: '', count: 0, listAt: 0 }); }
      closeModal(); loadDash();
    } catch (e) { $('wErr').textContent = t('err.generic') + ' ' + (e.code || ''); }
  };
}

/* ====================== USERS ====================== */
const allowedRoles = () => role() === 'admin' ? ROLES : role() === 'baltic' ? ['central', 'country', 'manager', 'worker'] : role() === 'central' ? ['worker'] : role() === 'country' ? ['manager', 'worker'] : ['worker'];
const allowedCountries = () => allC() ? COUNTRIES : [S.prof.country || whCountry(S.prof.warehouse)];
const whCountry = id => S.whs.find(w => w.id === id)?.country || '';
function usersHTML() {
  return `<div class="band">
    <h1>${t('u.title')}</h1><p class="sub">${t('u.sub.' + role())}</p>
    <div class="cols" style="margin-top:16px">
      <form class="card" id="uForm" autocomplete="off">
        <h2>${t('u.new')}</h2>
        <label for="uUser">${t('f.username')}</label><input type="text" id="uUser" autocapitalize="none" spellcheck="false" placeholder="janis.jelgava">
        <p class="hint" style="margin-top:4px">${t('f.userHint')}</p>
        <label for="uName" style="margin-top:10px">${t('f.name')}</label><input type="text" id="uName">
        <label for="uRole" style="margin-top:10px">${t('f.role')}</label><select id="uRole">${allowedRoles().map(r => `<option value="${r}"${r === 'worker' ? ' selected' : ''}>${t('role.' + r)}</option>`).join('')}</select>
        <div id="uCountryBox"><label for="uCountry" style="margin-top:10px">${t('f.country')}</label><select id="uCountry">${allowedCountries().map(c => `<option value="${c}">${esc(cName(c))}</option>`).join('')}</select></div>
        <div id="uWhBox"><label for="uWh" style="margin-top:10px">${t('f.warehouse')}</label><select id="uWh"></select></div>
        <label for="uLang" style="margin-top:10px">${t('f.lang')}</label><select id="uLang">${LANGS.map(([c, n]) => `<option value="${c}"${c === lang ? ' selected' : ''}>${n}</option>`).join('')}</select>
        <label for="uPass" style="margin-top:10px">${t('f.password')}</label><div class="row"><input type="text" id="uPass" style="flex:1" value="${genPass()}"><button type="button" class="ghost" id="uGen">${t('u.gen')}</button></div>
        <button type="submit" class="wide">${t('u.create')}</button><p class="err" id="uErr"></p>
      </form>
      <div class="card"><h2>${t('u.list')}</h2><div class="scroll"><table class="stack" id="uTbl"><tbody><tr><td class="empty">${t('m.loading')}</td></tr></tbody></table></div></div>
    </div></div>`;
}
function fillWh(selId, country, cur) {
  const s = $(selId); if (!s) return;
  const ws = S.whs.filter(w => w.country === country && (!whRole() || w.id === S.prof.warehouse));
  s.innerHTML = ws.map(w => `<option value="${esc(w.id)}"${w.id === cur ? ' selected' : ''}>${esc(w.name)}</option>`).join('');
}
function bindUsers() {
  const sync = () => {
    const r = $('uRole').value;
    $('uCountryBox').hidden = noC(r) || !allC();
    $('uWhBox').hidden = noC(r) || r === 'country';
    fillWh('uWh', allC() ? $('uCountry').value : allowedCountries()[0], whRole() ? S.prof.warehouse : r === 'central' ? 'lv-riga-adazi' : S.wid);
  };
  $('uRole').onchange = sync; $('uCountry').onchange = sync; sync();
  $('uGen').onclick = () => { $('uPass').value = genPass(); };
  $('uForm').onsubmit = async e => {
    e.preventDefault();
    const r = $('uRole').value, un = normUser($('uUser').value), name = $('uName').value.trim(), pass = $('uPass').value.trim();
    const country = noC(r) ? '' : (allC() ? $('uCountry').value : allowedCountries()[0]);
    const wh = (noC(r) || r === 'country') ? '' : $('uWh').value;
    if (!okUser(un)) { $('uErr').textContent = t('f.userHint'); return; }
    if (!name) { $('uErr').textContent = t('u.needName'); return; }
    if (pass.length < 6) { $('uErr').textContent = t('err.passLen'); return; }
    if (!noC(r) && r !== 'country' && !wh) { $('uErr').textContent = t('u.needWh'); return; }
    $('uErr').textContent = t('u.creating');
    try {
      await createAccount({ username: un, name, role: r, country, warehouse: wh, active: true, lang: $('uLang').value }, pass);
      $('uErr').textContent = '';
      openModal(`<h2>${t('u.created')}</h2><p class="sub">${t('u.giveThese')}</p><div class="card" style="margin-top:12px"><p style="margin:0">${t('f.username')}: <b>${esc(un)}</b></p><p style="margin:6px 0 0">${t('f.password')}: <b>${esc(pass)}</b></p></div><p class="hint">${t('u.changeHint')}</p><div class="row" style="margin-top:14px;justify-content:flex-end"><button data-act="mclose">${t('btn.close')}</button></div>`);
      $('uUser').value = ''; $('uName').value = ''; $('uPass').value = genPass();
      loadUsers();
    } catch (err) { $('uErr').textContent = err.code === 'taken' ? t('u.taken') : t('err.generic') + ' ' + (err.code || err.message || ''); }
  };
  loadUsers();
}
async function createAccount(profile, pass, replaceUid) {
  const un = profile.username;
  const exist = await F.getDoc(D(COL.usernames, un));
  if (exist.exists() && !replaceUid) throw { code: 'taken' };
  const email = synthEmail(un), ca = creatorAuth();
  const cred = await F.createUserWithEmailAndPassword(ca, email, pass);
  const uid = cred.user.uid; await F.signOut(ca).catch(() => { });
  const b = F.writeBatch(db);
  b.set(D(COL.users, uid), { ...profile, createdAt: iso(), createdBy: S.prof.username, ...(replaceUid ? { replaces: replaceUid } : {}) });
  if (replaceUid) b.update(D(COL.users, replaceUid), { active: false, replacedBy: uid });
  b.set(D(COL.usernames, un), { email, uid });
  await b.commit();
  return uid;
}
async function loadUsers() {
  try {
    let q;
    if (allC()) q = C(COL.users);
    else if (role() === 'country') q = F.query(C(COL.users), F.where('country', '==', S.prof.country));
    else q = F.query(C(COL.users), F.where('warehouse', '==', S.prof.warehouse));
    const s = await F.getDocs(q);
    S.users = s.docs.map(d => ({ uid: d.id, ...d.data() })).filter(u => !u.replacedBy)
      .sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || String(a.warehouse).localeCompare(String(b.warehouse)) || a.username.localeCompare(b.username));
  } catch (e) { S.users = []; }
  const tb = $('uTbl'); if (!tb) return;
  const can = u => u.uid !== S.prof.uid && (role() === 'admin' || (role() === 'baltic' && ['central', 'country', 'manager', 'worker'].includes(u.role)) || (role() === 'country' && ['manager', 'worker'].includes(u.role)) || (whRole() && u.role === 'worker'));
  tb.innerHTML = `<thead><tr><th>${t('f.username')}</th><th>${t('f.name')}</th><th>${t('f.role')}</th><th>${t('f.warehouse')}</th><th></th></tr></thead><tbody>` +
    S.users.map(u => `<tr><td><b>${esc(u.username)}</b>${u.active ? '' : ` <span class="pill off">${t('u.inactive')}</span>`}</td><td>${esc(u.name)}</td><td>${t('role.' + u.role)}</td><td>${esc(u.warehouse ? whName(u.warehouse) : u.country ? cName(u.country) : '—')}</td>
      <td>${can(u) ? `<div class="row"><button class="x" data-act="uEdit" data-uid="${esc(u.uid)}">${t('btn.edit')}</button><button class="x" data-act="uReset" data-uid="${esc(u.uid)}">${t('u.reset')}</button></div>` : ''}</td></tr>`).join('') + '</tbody>';
}
function editUserModal(uid) {
  const u = S.users?.find(x => x.uid === uid); if (!u) return;
  openModal(`<h2>${esc(u.username)}</h2>
    <label for="eName">${t('f.name')}</label><input type="text" id="eName" value="${esc(u.name)}">
    <label for="eRole" style="margin-top:10px">${t('f.role')}</label><select id="eRole">${allowedRoles().map(r => `<option value="${r}"${r === u.role ? ' selected' : ''}>${t('role.' + r)}</option>`).join('')}</select>
    <div id="eCountryBox"><label for="eCountry" style="margin-top:10px">${t('f.country')}</label><select id="eCountry">${allowedCountries().map(c => `<option value="${c}"${c === u.country ? ' selected' : ''}>${esc(cName(c))}</option>`).join('')}</select></div>
    <div id="eWhBox"><label for="eWh" style="margin-top:10px">${t('f.warehouse')}</label><select id="eWh"></select></div>
    <label class="chk"><input type="checkbox" id="eActive"${u.active ? ' checked' : ''}> ${t('u.active')}</label>
    <div class="row" style="margin-top:16px;justify-content:flex-end">${role() === 'admin' ? `<button class="danger" id="eDel" style="margin-inline-end:auto">${t('btn.delete')}</button>` : ''}<button class="ghost" data-act="mclose">${t('btn.cancel')}</button><button id="eGo">${t('btn.save')}</button></div><p class="err" id="eErr"></p>`);
  const sync = () => { const r = $('eRole').value; $('eCountryBox').hidden = noC(r) || !allC(); $('eWhBox').hidden = noC(r) || r === 'country'; fillWh('eWh', allC() ? $('eCountry').value : allowedCountries()[0], u.warehouse); };
  $('eRole').onchange = sync; $('eCountry').onchange = sync; sync();
  if ($('eDel')) $('eDel').onclick = () => deleteUserModal(u);
  $('eGo').onclick = async () => {
    const r = $('eRole').value, country = noC(r) ? '' : (allC() ? $('eCountry').value : allowedCountries()[0]);
    const wh = (noC(r) || r === 'country') ? '' : $('eWh').value;
    try { await F.updateDoc(D(COL.users, uid), { name: $('eName').value.trim() || u.name, role: r, country, warehouse: wh, active: $('eActive').checked }); closeModal(); loadUsers(); }
    catch (e) { $('eErr').textContent = t('err.generic') + ' ' + (e.code || ''); }
  };
}
function deleteUserModal(u) {
  openModal(`<h2>${t('u.delTitle', { u: u.username })}</h2><p class="sub">${t('u.delText')}</p>
    <div class="row" style="margin-top:16px;justify-content:flex-end"><button class="ghost" data-act="mclose">${t('btn.cancel')}</button><button class="danger" id="dGo">${t('btn.delete')}</button></div><p class="err" id="dErr"></p>`);
  $('dGo').onclick = async () => {
    $('dGo').disabled = true;
    try {
      // every profile with this user name (password resets leave older, inactive copies) + the user name itself
      const same = await F.getDocs(F.query(C(COL.users), F.where('username', '==', u.username)));
      const b = F.writeBatch(db);
      same.docs.forEach(d => b.delete(D(COL.users, d.id)));
      b.delete(D(COL.usernames, u.username));
      await b.commit();
      closeModal(); toast(t('u.deleted', { u: u.username })); loadUsers();
    } catch (e) { console.error(e); $('dErr').textContent = t('err.generic') + ' ' + (e.code || e.message || ''); $('dGo').disabled = false; }
  };
}
function resetUserModal(uid) {
  const u = S.users?.find(x => x.uid === uid); if (!u) return;
  const pass = genPass();
  openModal(`<h2>${t('u.reset')}: ${esc(u.username)}</h2><p class="sub">${t('u.resetText')}</p>
    <label for="rPass" style="margin-top:12px">${t('me.newPass')}</label><input type="text" id="rPass" value="${pass}">
    <div class="row" style="margin-top:16px;justify-content:flex-end"><button class="ghost" data-act="mclose">${t('btn.cancel')}</button><button id="rGo">${t('u.reset')}</button></div><p class="err" id="rErr"></p>`);
  $('rGo').onclick = async () => {
    const p = $('rPass').value.trim(); if (p.length < 6) { $('rErr').textContent = t('err.passLen'); return; }
    $('rGo').disabled = true;
    try {
      const { uid: _u, createdAt, createdBy, replaces, replacedBy, ...profile } = u;
      await createAccount({ ...profile, active: true }, p, uid);
      openModal(`<h2>${t('u.resetDone')}</h2><div class="card" style="margin-top:12px"><p style="margin:0">${t('f.username')}: <b>${esc(u.username)}</b></p><p style="margin:6px 0 0">${t('f.password')}: <b>${esc(p)}</b></p></div><div class="row" style="margin-top:14px;justify-content:flex-end"><button data-act="mclose">${t('btn.close')}</button></div>`);
      loadUsers();
    } catch (e) { $('rErr').textContent = t('err.generic') + ' ' + (e.code || ''); $('rGo').disabled = false; }
  };
}
