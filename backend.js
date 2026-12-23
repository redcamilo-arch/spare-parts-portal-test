'use strict';
/* =========================================================
   Static (GitHub Pages) mode: password unlock + in-browser backend.
   All demo data and drawings are AES-256-GCM encrypted in data.enc;
   nothing is readable without the access password.
   Changes made during the demo are saved in this browser only.
   ========================================================= */
window.STATIC_SITE = true;
(() => {
  // test and live sites share the same origin (github.io) → keep their demo data apart by site folder
  const SITE_ID = location.pathname.split('/').filter(Boolean)[0] || 'root';
  const DB_KEY = 'sp-demo-db-v1:' + SITE_ID, KEY_KEY = 'sp-demo-key:' + SITE_ID, USER_KEY = 'sp-demo-user:' + SITE_ID;
  if (/-test$/.test(SITE_ID)) { document.documentElement.classList.add('is-test'); document.title = '[TEST] ' + document.title; }
  let db = null, ILOGIC0 = '', IMAGES = {}, fresh = null, KEY = null;
  const BUNDLES = {}, BLOBS = {};   // BLOBS: path → Blob (for the ZIP export; fetch() of blob: URLs is blocked by the page's rules)   // product id → promise of its loaded drawing pages (img-<ID>.enc)
  async function decryptRaw(file) {
    const r = await fetch(file, { cache: 'no-cache' }); if (!r.ok) throw err(404, 'File not found: ' + file);
    const buf = new Uint8Array(await r.arrayBuffer());
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(16, 28) }, KEY, buf.slice(28)));
  }
  const MIMES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
  function loadBundle(id) {
    return BUNDLES[id] ||= decryptRaw(`img-${id}.enc`).then(b => {
      const n = new DataView(b.buffer).getUint32(0), idx = JSON.parse(new TextDecoder().decode(b.slice(4, 4 + n)));
      for (const [p, [o, l]] of Object.entries(idx)) if (!IMAGES[p]) { BLOBS[p] = new Blob([b.slice(4 + n + o, 4 + n + o + l)], { type: MIMES[p.split('.').pop()] || 'image/png' }); IMAGES[p] = URL.createObjectURL(BLOBS[p]); }
    }).catch(e => { delete BUNDLES[id]; console.warn(e); });
  }
  // after a route answered: drawing pages of products not loaded yet are fetched now, then the paths become pictures
  async function withPictures(v) {
    const need = new Set(), walk = x => { if (typeof x === 'string') { const m = x.match(/^\/catalog\/pages\/(\w+)\//); if (m && !IMAGES[x.slice(9)]) need.add(m[1]); } else if (x && typeof x === 'object') for (const k in x) walk(x[k]); };
    walk(v); if (!need.size) return v;
    await Promise.all([...need].map(loadBundle));
    const fix = x => typeof x === 'string' ? (x.startsWith('/catalog/pages/') ? IMAGES[x.slice(9)] || x : x) : Array.isArray(x) ? x.map(fix) : (x && typeof x === 'object' && !(x instanceof Blob)) ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, fix(y)])) : x;
    return fix(v);
  }
  const r2 = n => Math.round(n * 100) / 100;
  const enc = new TextEncoder();

  /* ---------- unlock ---------- */
  async function deriveKey(password, salt) {
    const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, true, ['decrypt']);
  }
  async function decryptBundle(buf, key) {
    const iv = buf.slice(16, 28), ct = buf.slice(28);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
    const stream = new Blob([plain]).stream().pipeThrough(new DecompressionStream('gzip'));
    return JSON.parse(await new Response(stream).text());
  }
  async function unlock(password, rawKeyB64) {
    const buf = new Uint8Array(await (await fetch('data.enc', { cache: 'no-cache' })).arrayBuffer());
    const key = rawKeyB64
      ? await crypto.subtle.importKey('raw', Uint8Array.from(atob(rawKeyB64), c => c.charCodeAt(0)), 'AES-GCM', true, ['decrypt'])
      : await deriveKey(password, buf.slice(0, 16));
    const bundle = await decryptBundle(buf, key); // throws if wrong password
    KEY = key;
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw', key));
    sessionStorage.setItem(KEY_KEY, btoa(String.fromCharCode(...raw)));
    for (const [p, b64] of Object.entries(bundle.images)) {
      const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      BLOBS[p] = new Blob([bin], { type: MIMES[p.split('.').pop()] || 'image/png' }); IMAGES[p] = URL.createObjectURL(BLOBS[p]);
    }
    fresh = bundle.db; ILOGIC0 = bundle.ilogic || '';
    // data of this browser (IndexedDB: room for many photos; older browsers' data is moved over from localStorage once)
    let rec = await idb('get').catch(() => null); const old = localStorage.getItem(DB_KEY);
    if (!rec && old) rec = { db: JSON.parse(old), dirty: true };
    STATE = { dirty: !!rec?.dirty, keep: !!rec?.keep, cloudAt: rec?.cloudAt || null, options: rec?.options || null, newer: null, problem: '' };
    const info = await cloudInfo();
    let adopted = null;
    if (info && info.at !== STATE.cloudAt) {
      if (rec && (STATE.dirty || STATE.keep)) STATE.newer = info;        // never throw away unpublished work: ask
      else try { adopted = await cloudLoad(info); } catch (e) { console.warn(e); STATE.problem = 'The published data could not be loaded'; }
    }
    const saved = !!adopted || !!rec;
    db = adopted || rec?.db || structuredClone(fresh);
    if (adopted) STATE.cloudAt = info.at;
    // a new version keeps the data entered in this browser (only "Reset demo data" goes back to the original)
    if (saved && db.builtAt !== fresh.builtAt) db.builtAt = fresh.builtAt;   // (no extra copy: browser storage is small)
    for (const k of Object.keys(localStorage)) if (k.startsWith(DB_KEY + '-before-')) localStorage.removeItem(k);
    for (const k of ['machines', 'assemblies', 'parts', 'customers', 'users', 'orders']) if (!db[k]) db[k] = structuredClone(fresh[k]);
    // products, drawings and parts added to the base data since this browser saved its data
    const merged = saved && !db.published ? window.BomImport.mergeBase(db, fresh) : false;
    // permanent keys: same drawing as in the base data → same key; others get a new one, stored at once
    const baseKey = new Map(fresh.assemblies.filter(a => a.key).map(a => [a.id, a.key])), used = new Set(db.assemblies.map(a => a.key).filter(Boolean));
    const missing = db.assemblies.filter(a => !a.key);
    for (const a of missing) { const k = baseKey.get(a.id); if (k && !used.has(k)) { a.key = k; used.add(k); } }
    window.BomImport.linkAll(db.assemblies);
    const roles = window.Rights.ensureRoles(db);
    let first = false; try { first = PdfKeys.firstKey(db); } catch (e) { console.warn(e); }
    if ((missing.length || merged || roles || adopted || old || first) && saved) { await persist(); localStorage.removeItem(DB_KEY); }
  }
  /* ---------- this browser's storage ---------- */
  let STATE = {};
  const openDb = () => new Promise((ok, ko) => { const r = indexedDB.open('spare-parts-portal', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
  let idbP = null;
  async function idb(op, val, key = DB_KEY) {
    const d = await (idbP ||= openDb());
    return new Promise((ok, ko) => { const t = d.transaction('kv', op === 'get' ? 'readonly' : 'readwrite'), s = t.objectStore('kv'), r = op === 'get' ? s.get(key) : s.put(val, key); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => ko(t.error || r.error); });
  }
  const persist = () => idb('put', { db, dirty: STATE.dirty, keep: STATE.keep, cloudAt: STATE.cloudAt, options: STATE.options })
    .catch(e => { console.warn(e); alert('This browser could not save the last change (storage full?). Publish or export now so nothing is lost.'); });
  const EDIT = ['admin.drawings', 'admin.parts.edit', 'admin.customers.edit', 'admin.settings', 'admin.users'];
  const save = () => { const u = me(); if (u && EDIT.some(r => has(u, r))) STATE.dirty = true; persist(); };

  /* ---------- published data: encrypted with the same key as the site, stored in the online database's file storage ----------
     current.json = which file is the newest (no names, no content); data-*.enc = the encrypted data. Writing needs a personal account. */
  const CLOUD = 'https://atzbyhairckmjbeisgrs.supabase.co', PUBKEY = 'sb_publishable_3wazXAWIzjLGejHhOp1PhA__3Ogcz9f', BUCKET = 'online';
  let token = null, who = '';
  const pubUrl = f => `${CLOUD}/storage/v1/object/public/${BUCKET}/${SITE_ID}/${f}`;
  async function cloudInfo() {
    try { const r = await fetch(pubUrl('current.json') + '?t=' + Date.now(), { cache: 'no-store', signal: AbortSignal.timeout(8000) }); if (!r.ok) return null; const j = await r.json(); return /^data-[\w-]+\.enc$/.test(j.file) ? j : null; } catch { return null; }
  }
  async function cloudLoad(info) {
    const r = await fetch(pubUrl(info.file)); if (!r.ok) throw err(502, 'The published data could not be downloaded');
    return (await decryptBundle(new Uint8Array(await r.arrayBuffer()), KEY)).db;
  }
  async function cloud(path, { method = 'POST', body, headers = {} } = {}) {
    let r; try { r = await fetch(CLOUD + path, { method, body, headers: { apikey: PUBKEY, ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers } }); } catch { throw err(502, 'No connection to the online storage'); }
    const j = await r.json().catch(() => null);
    if (!r.ok) { const m = j?.error_description || j?.msg || j?.message || j?.error || 'Error ' + r.status; if (token && /jwt|expired/i.test(m)) { token = null; throw err(440, 'Your publishing sign-in has expired — sign in again'); } throw err(400, String(m)); }
    return j;
  }
  async function encryptDb(x) {
    const gz = await new Response(new Blob([JSON.stringify({ db: x })]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
    const k = await crypto.subtle.importKey('raw', await crypto.subtle.exportKey('raw', KEY), 'AES-GCM', false, ['encrypt']), iv = crypto.getRandomValues(new Uint8Array(12));
    return new Blob([new Uint8Array(16), iv, await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, gz)]);
  }
  async function publishApi(p, b, u) {
    need(u, 'admin.publish'); const F = window.PublishFilter;
    if (p === '/api/admin/publish') { const info = await cloudInfo(); STATE.newer = info && info.at !== STATE.cloudAt ? info : null;
      const got = db.published?.options; return { choices: F.OPTIONS, options: F.cleanOptions(db, STATE.options || {}), missing: got ? F.OPTIONS.filter(o => got[o[0]] === false).map(o => o[0]) : [], last: info && { at: info.at, mb: info.mb }, newer: !!STATE.newer, dirty: STATE.dirty, who: token ? who : '',
        products: db.machines.slice().sort((x, y) => (x.order || 0) - (y.order || 0)).map(x => ({ id: x.id, name: x.name, series: x.series || '' })) }; }
    if (p === '/api/admin/publish/login') {
      token = null; const r = await cloud('/auth/v1/token?grant_type=password', { body: JSON.stringify({ email: String(b.email || '').trim(), password: String(b.password || '') }), headers: { 'Content-Type': 'application/json' } });
      token = r.access_token; who = r.user?.email || '';
      if (await cloud('/rest/v1/rpc/has_right', { body: '{"r":"admin.publish"}', headers: { 'Content-Type': 'application/json' } }) !== true) { token = null; throw err(403, 'This account is not approved for publishing yet'); }
      return { who };
    }
    if (p === '/api/admin/publish/load') { const info = await cloudInfo(); if (!info) throw err(404, 'Nothing has been published yet'); db = await cloudLoad(info); Object.assign(STATE, { dirty: false, keep: false, cloudAt: info.at, newer: null, options: db.published?.options || null }); window.Rights.ensureRoles(db); window.BomImport.linkAll(db.assemblies); await persist(); return { ok: true }; }
    const options = F.cleanOptions(db, b.options), out = F.filterDb(db, options), sum = F.summary(out);
    if (p === '/api/admin/publish/preview') return sum;
    if (p === '/api/admin/publish/run') {
      if (!token) throw err(440, 'Sign in to publish');
      if (!sum.products) throw err(400, 'Choose at least one product');
      const now = await cloudInfo(); if (now && now.at !== STATE.cloudAt && b.replace !== now.at) throw Object.assign(err(409, 'Someone published newer data'), { newerAt: now.at });
      const note = String(b.note || '').trim().slice(0, 200);
      out.published.note = note; out.published.by = who;
      const file = await encryptDb(out), mb = Math.round(file.size / 1e5) / 10; if (file.size > 49e6) throw err(400, `Too big to publish: ${mb} MB (the limit is 49 MB). Leave out some products or photos.`);
      const at = out.published.at, name = `data-${at.replace(/\D/g, '')}-${crypto.randomUUID().slice(0, 8)}.enc`, dir = `/storage/v1/object/${BUCKET}/${SITE_ID}/`;
      await cloud(dir + name, { body: file, headers: { 'Content-Type': 'application/octet-stream', 'cache-control': 'max-age=31536000' } });
      const all = [name, ...(now?.files || [])], files = all.slice(0, 10);   // the last 10 publications stay available
      await cloud(dir + 'current.json', { body: JSON.stringify({ at, file: name, mb, files }), headers: { 'Content-Type': 'application/json', 'x-upsert': 'true', 'cache-control': 'max-age=0' } });
      if (all.length > 10) cloud(`/storage/v1/object/${BUCKET}`, { method: 'DELETE', body: JSON.stringify({ prefixes: all.slice(10).map(f => `${SITE_ID}/${f}`) }), headers: { 'Content-Type': 'application/json' } }).catch(console.warn);
      // this browser may hold more than what was published (costs, customers …): then it is never replaced without asking
      Object.assign(STATE, { dirty: false, keep: options.skip.length > 0 || F.OPTIONS.some(o => !options[o[0]]), cloudAt: at, newer: null, options }); await persist();
      return { at, mb, summary: sum };
    }
    throw err(404, 'Not found');
  }

  function showGate() {
    const gate = document.createElement('div');
    gate.id = 'gate';
    gate.innerHTML = `<form class="login-card"><div class="logo">🔒</div><h1>Spare Parts Portal</h1><p class="muted">Private demo. Enter the access password.</p>
      <label>Access password<input type="password" name="pw" autocomplete="current-password" required autofocus></label><div class="err"></div>
      <button class="btn pri wide">Unlock</button><p class="muted small">The content is encrypted and can only be opened with this password.</p></form>`;
    document.body.prepend(gate);
    gate.querySelector('form').onsubmit = async e => {
      e.preventDefault(); const btn = gate.querySelector('button'), err = gate.querySelector('.err');
      btn.disabled = true; btn.textContent = 'Unlocking…'; err.textContent = '';
      try { await unlock(e.target.pw.value); gate.remove(); start(); }
      catch { err.textContent = 'Wrong password'; btn.disabled = false; btn.textContent = 'Unlock'; }
    };
  }
  function start() {
    // quick sign-in buttons: the access password already protects the site
    const card = document.querySelector('#login-form');
    if (card && !card.querySelector('.quick')) {
      const q = document.createElement('div'); q.className = 'quick';
      q.innerHTML = '<p class="muted small" style="margin:4px 0">Sign in as:</p>' + db.users.filter(u => u.status === 'active').map(u => `<button type="button" class="btn wide" data-email="${u.email}">${esc(window.Rights.roleOf(db, u)?.name || '?')} — ${esc(u.name)}</button>`).join('');
      card.querySelectorAll('label, #login-err + button, .btn.pri').forEach(el => el.remove());
      card.append(q);
      q.onclick = async e => { const b = e.target.closest('[data-email]'); if (!b) return; await call('/api/login', { body: { email: b.dataset.email } }); window.boot(); };
    }
    window.boot();
  }
  window.addEventListener('DOMContentLoaded', async () => {
    const k = sessionStorage.getItem(KEY_KEY);
    if (k) { try { await unlock(null, k); return start(); } catch { sessionStorage.removeItem(KEY_KEY); } }
    showGate();
  });

  /* ---------- business logic (mirror of server.js) ---------- */
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // published without prices / costs / stock: nobody gets those columns (the numbers are not in the published data either)
  const off = r => !!db?.published?.hidden?.includes(r);
  const has = (u, r) => !off(r) && window.Rights.has(db, u, r), isCust = u => window.Rights.isCustomerUser(db, u);
  const me = () => db.users.find(u => u.id === sessionStorage.getItem(USER_KEY) && u.status === 'active' && u.active !== false);
  const rolesView = () => db.roles.slice().sort((a, b) => (a.sort || 0) - (b.sort || 0)).map(r => ({ ...r, members: db.users.filter(x => x.role === r.id).map(x => ({ id: x.id, name: x.name, email: x.email, status: x.status, customerName: db.customers.find(c => c.id === x.customerId)?.name || '' })) }));
  const custOf = u => db.customers.find(c => c.id === u.customerId);
  const publicUser = u => ({ id: u.id, email: u.email, name: u.name, role: u.role, roleName: window.Rights.roleOf(db, u)?.name || '', isCustomer: isCust(u), rights: window.Rights.rightsOf(db, u).filter(r => !off(r)),
    status: u.status, company: u.company || '', phone: u.phone || '', message: u.message || '', createdAt: u.createdAt || null, approvedAt: u.approvedAt || null,
    customerId: u.customerId, customerName: db.customers.find(c => c.id === u.customerId)?.name, active: u.active });
  const img = p => IMAGES[p.replace(/^\/catalog\//, '')] || p;
  function totals(o) {
    const net = o.lines.reduce((s, l) => s + l.qty * l.unitPrice * (1 - (l.discount || 0) / 100), 0) + (o.shipping?.freightPrice ?? o.freightQuote ?? 0);
    const cost = o.lines.reduce((s, l) => s + l.qty * l.unitCost, 0) + (o.shipping?.freightCost || 0);
    return { net: r2(net), cost: r2(cost), margin: r2(net - cost), vat: r2(net * db.settings.vatRate / 100), gross: r2(net * (1 + db.settings.vatRate / 100)) };
  }
  function makeInvoice(o, date = new Date()) {
    return { number: `INV-${date.getFullYear()}-${String(db.settings.nextInvoice++).padStart(4, '0')}`, date: date.toISOString(), dueDate: new Date(+date + db.settings.paymentDays * 86400000).toISOString(), ...totals(o), paidAt: null };
  }
  function partView(p, u) {
    if (!p) return null;
    const v = { partNo: p.partNo, description: p.description, image: p.image || null, unit: p.unit, listPrice: p.listPrice, availability: p.stock > 0 ? 'in_stock' : 'on_order', leadDays: p.stock > 0 ? 2 : p.leadDays };
    if (isCust(u)) { const c = custOf(u); v.yourPrice = r2(p.listPrice * (1 - (c?.discount || 0) / 100)); v.discount = c?.discount || 0; }
    else {
      if (has(u, 'catalog.stock')) Object.assign(v, { stock: p.stock, minStock: p.minStock, location: p.location, supplier: p.supplier, leadDaysSupplier: p.leadDays });
      if (has(u, 'catalog.costs')) Object.assign(v, { cost: p.cost, marginPct: p.listPrice ? r2((p.listPrice - p.cost) / p.listPrice * 100) : 0 });
    }
    if (!has(u, 'catalog.prices')) { delete v.listPrice; delete v.yourPrice; delete v.discount; }
    return v;
  }
  /* revisions (same rules as the server): a BOM line links to a sub-assembly only on an exact number_rev match */
  const fmtRev = r => (r === null || r === undefined || r === '') ? null : /^\d+$/.test(String(r)) ? String(r).padStart(3, '0') : String(r).toUpperCase();
  const asmId = (n, r) => `${n}_${r ?? '000'}`;
  function linkAssemblies() { window.BomImport.linkAll(db.assemblies); }   // same rule as the server
  const isLinked = a => db.machines.some(m => m.overviewId === a.id) || db.assemblies.some(x => x.items.some(i => i.assemblyId === a.id));
  const findAssembly = id => db.assemblies.find(a => a.id === id) || (s => s.find(isLinked) || s.sort((x, y) => String(y.rev).localeCompare(String(x.rev)))[0])(db.assemblies.filter(a => a.number === id));
  /** every revision of a part/assembly number: its drawings (linked or not) + every BOM line that references a revision */
  function revisionsOf(pn) {
    const revs = new Map();
    for (const a of db.assemblies.filter(a => a.number === pn)) revs.set(a.rev, { rev: a.rev, drawingId: a.id, linked: isLinked(a), usedIn: [] });
    for (const a of db.assemblies) for (const i of a.items) {
      if (i.partNo !== pn || !i.rev) continue;
      if (!revs.has(i.rev)) revs.set(i.rev, { rev: i.rev, drawingId: null, linked: false, usedIn: [] });
      const r = revs.get(i.rev); let w = r.usedIn.find(x => x.assemblyId === a.id);
      if (!w) r.usedIn.push(w = { assemblyId: a.id, number: a.number, rev: a.rev, title: a.title, pos: [] });
      w.pos.push(i.pos);
    }
    return [...revs.values()].sort((x, y) => String(x.rev).localeCompare(String(y.rev)));
  }
  const whereUsed = pn => db.assemblies.filter(a => a.items.some(i => i.partNo === pn)).map(a => ({ assemblyId: a.id, number: a.number, rev: a.rev, title: a.title, machineId: a.machineId, pos: a.items.filter(i => i.partNo === pn).map(i => i.pos) }));
  function orderView(o, u) {
    const c = db.customers.find(c => c.id === o.customerId);
    const v = structuredClone({ ...o, customerName: c?.name, totals: totals(o), createdByName: db.users.find(x => x.id === o.createdBy)?.name, history: o.history.map(h => ({ ...h, byName: db.users.find(x => x.id === h.by)?.name || '' })) });
    if (isCust(u) || !has(u, 'catalog.costs')) {
      v.lines = v.lines.map(({ unitCost, ...l }) => l); delete v.totals.cost; delete v.totals.margin;
      if (v.shipping) v.shipping = { carrier: o.shipping.carrier, tracking: o.shipping.tracking, freightPrice: o.shipping.freightPrice };
      if (v.invoice) { delete v.invoice.cost; delete v.invoice.margin; }
    } else { v.lines = v.lines.map(l => ({ ...l, stock: db.parts[l.partNo]?.stock, location: db.parts[l.partNo]?.location })); v.customer = c; }
    return v;
  }
  const ACTIONS = {
    quote: [['orders.manage'], ['request', 'quoted'], 'quoted'], accept: [['own', 'orders.manage'], ['quoted'], 'accepted'],
    reject: [['own'], ['quoted'], 'cancelled'], cancel: [['orders.manage'], ['request', 'quoted', 'accepted'], 'cancelled'],
    pick: [['warehouse'], ['accepted'], 'picking'], ship: [['warehouse'], ['picking'], 'shipped'],
    invoice: [['accounting'], ['shipped'], 'invoiced'], paid: [['accounting'], ['invoiced'], 'paid'],
  };
  const mayAct = (A, u, o) => A[0].some(r => r === 'own' ? isCust(u) && o.customerId === u.customerId && has(u, 'order.create') : has(u, r));
  const err = (status, msg) => Object.assign(new Error(msg), { status });
  const need = (u, ...rights) => { if (!rights.some(r => has(u, r))) throw err(403, 'Your account type does not allow this'); };
  const log = (o, u, status, note = '') => o.history.push({ at: new Date().toISOString(), by: u.id, status, note });
  const csv = v => { v = String(v ?? ''); return /[";\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };

  async function call(path, opts = {}) { const r = await call0(path, opts); return /\/api\/admin\/export$/.test(path) ? r : withPictures(r); }
  // raw file of the base data (drawing page, product photo, original PDF) for the ZIP export
  async function fileBlob(p) {
    p = String(p);
    const rel = p.replace(/^\/catalog\//, ''), id = rel.match(/^pages\/(\w+)\//)?.[1];
    if (id && !BLOBS[rel]) await loadBundle(id);
    return BLOBS[rel] || null;
  }
  async function call0(path, opts = {}) {
    const url = new URL(path, location.href), p = url.pathname.replace(/^.*\/api\//, '/api/'), M = opts.method || (opts.body ? 'POST' : 'GET'), b = opts.body || {};
    if (!db) throw err(401, 'Locked');
    if (p === '/api/login') { const u = db.users.find(u => u.email === b.email && u.status === 'active' && u.active !== false); if (!u) throw err(401, 'Unknown user'); sessionStorage.setItem(USER_KEY, u.id); return publicUser(u); }
    const u = me(); if (!u) throw err(401, 'Not signed in');
    if (p.startsWith('/api/admin/publish')) return publishApi(p, b, u);
    if (p === '/api/logout') { sessionStorage.removeItem(USER_KEY); return { ok: true }; }
    if (p === '/api/me') return { user: publicUser(u), settings: db.settings, customer: isCust(u) ? custOf(u) : null };
    if (p === '/api/me/password') throw err(400, 'In this online demo, access is protected by the site password.');
    if (p === '/api/pictures') return Object.values(db.parts).filter(pt => pt.image).map(pt => ({ partNo: pt.partNo, description: pt.description, image: pt.image, sig: pt.image.length + ':' + pt.image.slice(-24) }));
    /* Data backup: a ZIP replaces the data of this browser. The data from before is kept (one copy) and can be exchanged back.
       Everything is written in one step: when the browser has no room, nothing changes. The page reloads afterwards. */
    if (p === '/api/admin/backup') { need(u, 'admin.export'); return { now: window.DataBackup.counts(db), prev: await idb('get', null, DB_KEY + ':before-info') || null }; }
    if (p === '/api/admin/backup/import' || p === '/api/admin/backup/undo') {
      need(u, 'admin.export'); need(u, 'admin.users');
      const undo = p.endsWith('undo'), old = undo ? await idb('get', null, DB_KEY + ':before') : null;
      if (undo && !old) throw err(404, 'There is no earlier data');
      const next = undo ? old.db : window.DataBackup.check(b.db);
      const mine = { db, dirty: STATE.dirty, keep: STATE.keep, cloudAt: STATE.cloudAt, options: STATE.options }, state = undo ? { dirty: old.dirty, keep: old.keep, cloudAt: old.cloudAt, options: old.options } : { dirty: true, keep: false, cloudAt: STATE.cloudAt, options: null };
      const d = await (idbP ||= openDb());
      await new Promise((ok, ko) => { const t = d.transaction('kv', 'readwrite'), s = t.objectStore('kv'), bad = () => ko(err(507, 'This browser has no room for the backup. Nothing was changed.'));
        t.oncomplete = ok; t.onerror = t.onabort = bad;
        s.put(mine, DB_KEY + ':before'); s.put({ at: new Date().toISOString(), counts: window.DataBackup.counts(db) }, DB_KEY + ':before-info'); s.put({ db: next, ...state }, DB_KEY); });
      db = next; Object.assign(STATE, state);
      const same = next.users.find(x => x.email === u.email && x.status === 'active' && x.active !== false);
      if (same) sessionStorage.setItem(USER_KEY, same.id); else sessionStorage.removeItem(USER_KEY);
      return { ok: true };
    }
    if (p === '/api/admin/export') { need(u, 'admin.export'); return { exportedAt: new Date().toISOString(), version: document.querySelector('meta[name=app-version]')?.content || '', db: structuredClone(db) }; }
    if (p === '/api/catalog') return db.machines.map(m => ({ ...m, cover: undefined, back: undefined, photo: m.photo ? img(m.photo) : null, assemblyIds: window.BomImport.machineAssemblyIds(db, m), overview: (o => o && { id: o.id, key: o.key, number: o.number, rev: o.rev, title: o.title, image: db.parts[o.number]?.image || null, children: [...new Set(o.items.filter(i => i.assemblyId).map(i => i.assemblyId))] })(db.assemblies.find(o => o.id === m.overviewId)), assemblies: window.BomImport.machineAssemblyIds(db, m).map(id => { const a = db.assemblies.find(a => a.id === id); return { id: a.id, key: a.key, number: a.number, rev: a.rev, title: a.title, items: a.items.length, linked: isLinked(a), children: [...new Set(a.items.filter(i => i.assemblyId).map(i => i.assemblyId))] }; }).sort((x, y) => x.title.localeCompare(y.title) || String(x.rev).localeCompare(String(y.rev))) }));
    let m;
    if ((m = p.match(/^\/api\/assemblies\/(\w+)$/))) {
      const a = findAssembly(m[1]); if (!a) throw err(404, 'Not found');
      return { ...structuredClone(a), sheets: (a.sheets || []).map(s => ({ ...s, image: img(s.image) })), usedIn: db.assemblies.filter(x => x.items.some(i => i.assemblyId === a.id)).map(x => ({ id: x.id, number: x.number, title: x.title })),
        items: a.items.map(i => ({ ...i, part: partView(db.parts[i.partNo], u), subAssembly: i.assemblyId ? (({ id, number, rev, title }) => ({ id, number, rev, title }))(db.assemblies.find(x => x.id === i.assemblyId)) : null })),
        self: db.parts[a.number] ? partView(db.parts[a.number], u) : null, otherRevs: db.assemblies.filter(x => x.number === a.number && x.id !== a.id).map(x => ({ id: x.id, rev: x.rev, linked: isLinked(x) })), linked: isLinked(a) };
    }
    if (p === '/api/search') {
      const terms = (url.searchParams.get('q') || '').toLowerCase().trim().split(/\s+/).filter(Boolean); if (!terms.length || terms.join('').length < 2) return [];
      return Object.values(db.parts).filter(pt => { const h = (pt.partNo + ' ' + pt.description + ' ' + (pt.descriptionDA || '') + ' ' + whereUsed(pt.partNo).map(w => w.title).join(' ')).toLowerCase(); return terms.every(t => h.includes(t)); }).slice(0, 60).map(pt => ({ ...partView(pt, u), whereUsed: whereUsed(pt.partNo), revisions: revisionsOf(pt.partNo) }));
    }
    if ((m = p.match(/^\/api\/parts\/(\w+)$/))) { const pt = db.parts[m[1]]; if (!pt) throw err(404, 'Not found'); return { ...partView(pt, u), whereUsed: whereUsed(pt.partNo), revisions: revisionsOf(pt.partNo) }; }
    const canSee = o => (!isCust(u) && ['orders.manage', 'warehouse', 'accounting'].some(r => has(u, r))) || (!!u.customerId && o.customerId === u.customerId);
    if (p === '/api/orders' && M === 'GET') { const st = url.searchParams.get('status'); return db.orders.filter(o => canSee(o) && (!st || st.split(',').includes(o.status))).slice().reverse().map(o => orderView(o, u)); }
    if (p === '/api/orders' && M === 'POST') {
      need(u, 'order.create');
      const cust = db.customers.find(c => c.id === (isCust(u) ? u.customerId : b.customerId)); if (!cust) throw err(400, 'Invalid customer');
      const lines = (b.lines || []).map(l => ({ p: db.parts[l.partNo], qty: Math.max(1, Math.floor(+l.qty || 1)) })).filter(l => l.p).map(({ p, qty }) => ({ partNo: p.partNo, description: p.description, qty, unitCost: p.cost, unitPrice: p.listPrice, discount: cust.discount }));
      if (!lines.length) throw err(400, 'The order has no lines');
      const o = { id: 'O' + db.settings.nextOrder, number: `ORD-${new Date().getFullYear()}-${String(db.settings.nextOrder++).padStart(4, '0')}`, customerId: cust.id, createdBy: u.id, createdAt: new Date().toISOString(), status: 'request', reference: String(b.reference || ''), machineSerial: String(b.machineSerial || ''), notes: String(b.notes || ''), lines, history: [], shipping: null, invoice: null };
      log(o, u, 'request', o.notes); db.orders.push(o); save(); return orderView(o, u);
    }
    if ((m = p.match(/^\/api\/orders\/(\w+)$/))) { const o = db.orders.find(o => o.id === m[1]); if (!o || !canSee(o)) throw err(404, 'Not found'); return orderView(o, u); }
    if ((m = p.match(/^\/api\/orders\/(\w+)\/action$/))) {
      const o = db.orders.find(o => o.id === m[1]); if (!o || !canSee(o)) throw err(404, 'Not found');
      if (b.action === 'note') { log(o, u, o.status, String(b.note || '')); save(); return orderView(o, u); }
      const A = ACTIONS[b.action]; if (!A) throw err(400, 'Unknown action');
      if (!mayAct(A, u, o)) throw err(403, 'Your account type cannot do this');
      if (!A[1].includes(o.status)) throw err(409, `Cannot "${b.action}" an order with status ${o.status}`);
      if (b.action === 'quote') {
        if (Array.isArray(b.lines)) { o.lines = b.lines.map(l => { const pt = db.parts[l.partNo]; return pt && { partNo: pt.partNo, description: pt.description, qty: Math.max(1, Math.floor(+l.qty || 1)), unitCost: pt.cost, unitPrice: r2(Math.max(0, +l.unitPrice || pt.listPrice)), discount: Math.min(100, Math.max(0, +l.discount || 0)) }; }).filter(Boolean); if (!o.lines.length) throw err(400, 'No lines'); }
        o.validUntil = new Date(Date.now() + 30 * 86400000).toISOString(); o.freightQuote = r2(+b.freightPrice || 0);
      }
      if (b.action === 'ship') {
        for (const l of o.lines) { const pt = db.parts[l.partNo]; if (pt.stock < l.qty) throw err(409, `Not enough stock of ${pt.partNo} (${pt.stock})`); }
        for (const l of o.lines) db.parts[l.partNo].stock -= l.qty;
        o.shipping = { carrier: String(b.carrier || ''), tracking: String(b.tracking || ''), freightCost: r2(+b.freightCost || 0), freightPrice: r2(o.freightQuote ?? 0) };
      }
      if (b.action === 'invoice') o.invoice = makeInvoice(o);
      if (b.action === 'paid') o.invoice.paidAt = new Date().toISOString();
      o.status = A[2]; log(o, u, o.status, String(b.note || '')); save(); return orderView(o, u);
    }
    if (p === '/api/accounting') {
      need(u, 'accounting');
      const inv = db.orders.filter(o => o.invoice).map(o => ({ order: o.number, orderId: o.id, customer: db.customers.find(c => c.id === o.customerId)?.name, ...o.invoice }));
      const sum = k => r2(inv.reduce((s, i) => s + i[k], 0)); const byMonth = {}, pipeline = {};
      inv.forEach(i => { const k = i.date.slice(0, 7); const x = byMonth[k] ||= { month: k, net: 0, cost: 0, margin: 0, count: 0 }; x.net += i.net; x.cost += i.cost; x.margin += i.margin; x.count++; });
      db.orders.forEach(o => { if (!o.invoice && o.status !== 'cancelled') { const x = pipeline[o.status] ||= { status: o.status, count: 0, net: 0 }; x.count++; x.net = r2(x.net + totals(o).net); } });
      return { invoices: inv.reverse(), kpi: { net: sum('net'), cost: sum('cost'), margin: sum('margin'), vat: sum('vat'), receivable: r2(inv.filter(i => !i.paidAt).reduce((s, i) => s + i.gross, 0)), stockValue: r2(Object.values(db.parts).reduce((s, p) => s + p.stock * p.cost, 0)) }, byMonth: Object.values(byMonth).sort((a, b) => a.month.localeCompare(b.month)), pipeline: Object.values(pipeline) };
    }
    if (p === '/api/accounting/export.csv') {
      need(u, 'accounting');
      const rows = [['invoice', 'date', 'due_date', 'order', 'customer', 'vat_no', 'part_no', 'description', 'qty', 'unit_price', 'discount_pct', 'line_net', 'line_cost', 'vat_pct', 'paid']];
      for (const o of db.orders.filter(o => o.invoice)) { const c = db.customers.find(c => c.id === o.customerId); for (const l of o.lines) rows.push([o.invoice.number, o.invoice.date.slice(0, 10), o.invoice.dueDate.slice(0, 10), o.number, c?.name, c?.vatNo, l.partNo, l.description, l.qty, l.unitPrice, l.discount, r2(l.qty * l.unitPrice * (1 - l.discount / 100)), r2(l.qty * l.unitCost), db.settings.vatRate, o.invoice.paidAt ? 'yes' : 'no']); }
      return '﻿' + rows.map(r => r.map(csv).join(';')).join('\r\n');
    }
    if (p === '/api/admin/parts' && M === 'GET') {
      need(u, 'admin.parts', 'admin.parts.edit');
      const hide = [...(has(u, 'catalog.costs') ? [] : ['cost']), ...(has(u, 'catalog.stock') ? [] : ['stock', 'minStock', 'location', 'supplier', 'leadDays']), ...(has(u, 'catalog.prices') ? [] : ['listPrice'])];
      return Object.values(db.parts).map(pt => { const v = { ...pt, usedIn: whereUsed(pt.partNo).length }; for (const k of hide) delete v[k]; return v; });
    }
    if (p === '/api/admin/parts' && M === 'POST') {
      need(u, 'admin.parts.edit'); const pn = String(b.partNo || '').trim(); if (!/^[\w.-]{2,30}$/.test(pn)) throw err(400, 'Invalid part number');
      const prev = db.parts[pn] || { unit: 'pcs' };
      db.parts[pn] = { ...prev, partNo: pn, description: String(b.description || prev.description || ''), cost: r2(+b.cost || 0), listPrice: r2(+b.listPrice || 0), stock: Math.floor(+b.stock || 0), minStock: Math.floor(+b.minStock || 0), location: String(b.location || ''), supplier: String(b.supplier || ''), leadDays: Math.floor(+b.leadDays || 0) };
      save(); return db.parts[pn];
    }
    if ((m = p.match(/^\/api\/admin\/parts\/([\w.-]+)\/image$/)) && M === 'POST') {
      need(u, 'admin.parts.edit'); const pt = db.parts[m[1]]; if (!pt) throw err(404, 'Unknown part');
      if (b.from === 'inventor' && u.role !== 'admin') throw err(403, 'Only administrators can take photos from Inventor');
      if (b.image === null || b.image === '') { if (pt.image) window.Trash.add(db, 'picture', `Picture of ${pt.partNo}${pt.description ? ' · ' + pt.description : ''}`, { partNo: pt.partNo, image: pt.image }, u.name || u.email); delete pt.image; }
      else if (typeof b.image !== 'string' || b.image.length > 600000 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+\/=]+$/.test(b.image)) throw err(400, 'Picture must be a JPEG/PNG/WebP under ~400 KB');
      else pt.image = b.image;
      save(); return { ok: true };
    }
    if (p === '/api/admin/parts/import') throw err(400, 'CSV import is available in the full (server) version.');
    if (p === '/api/admin/customers' && M === 'GET') { need(u, 'admin.customers', 'admin.customers.edit', 'orders.manage', 'admin.users'); return db.customers; }
    if (p === '/api/admin/customers' && M === 'POST') {
      need(u, 'admin.customers.edit'); let c = db.customers.find(c => c.id === b.id);
      if (!c) { c = { id: 'C' + (1001 + db.customers.length), machines: [] }; db.customers.push(c); }
      Object.assign(c, { name: String(b.name || ''), vatNo: String(b.vatNo || ''), country: String(b.country || ''), address: String(b.address || ''), email: String(b.email || ''), discount: Math.min(60, Math.max(0, +b.discount || 0)), machines: Array.isArray(b.machines) ? b.machines : c.machines });
      save(); return c;
    }
    if (p === '/api/admin/users' && M === 'GET') { need(u, 'admin.users'); return db.users.map(publicUser); }
    if ((m = p.match(/^\/api\/admin\/users\/(\w+)\/delete$/))) {
      need(u, 'admin.users'); const x = db.users.find(x => x.id === m[1]); if (!x) throw err(404, 'Not found');
      if (x.id === u.id) throw err(400, 'You cannot delete your own account');
      if (db.orders.some(o => o.createdBy === x.id) && x.status !== 'pending') throw err(409, 'This account has orders — block it instead of deleting it');
      db.users = db.users.filter(y => y !== x); save(); return { ok: true };
    }
    if (p === '/api/admin/roles' && M === 'GET') { need(u, 'admin.users'); return rolesView(); }
    if (p === '/api/admin/roles' && M === 'POST') { need(u, 'admin.users'); window.Rights.saveRole(db, b); save(); return rolesView(); }
    if (p === '/api/admin/roles/order') { need(u, 'admin.users'); window.Rights.orderRoles(db, b.ids || []); save(); return rolesView(); }
    if ((m = p.match(/^\/api\/admin\/roles\/(\w+)\/delete$/))) { need(u, 'admin.users'); window.Rights.deleteRole(db, m[1]); save(); return rolesView(); }
    if (p === '/api/admin/users' && M === 'POST') {
      need(u, 'admin.users');
      const role = db.roles.find(r => r.id === b.role); if (!role) throw err(400, 'Choose the account type');
      if (role.isCustomer && !db.customers.some(c => c.id === b.customerId)) throw err(400, 'Choose the customer for this account');
      const status = b.status || 'active'; if (!['pending', 'active', 'blocked'].includes(status)) throw err(400, 'Invalid status');
      let x = db.users.find(x => x.id === b.id);
      if (!x) { if (db.users.some(y => y.email.toLowerCase() === String(b.email).trim().toLowerCase())) throw err(400, 'Email already exists'); x = { id: 'U' + Date.now().toString(36), createdAt: new Date().toISOString() }; db.users.push(x); }
      const before = { ...x };
      Object.assign(x, { email: String(b.email).trim(), name: String(b.name || ''), company: String(b.company ?? x.company ?? ''), phone: String(b.phone ?? x.phone ?? ''), role: b.role, customerId: role.isCustomer ? b.customerId : null, status, active: status !== 'blocked' });
      if (status === 'active' && before.status !== 'active') { x.approvedAt = new Date().toISOString(); x.approvedBy = u.id; }
      if (!db.users.some(y => y.role === 'admin' && y.status === 'active')) { Object.assign(x, before); throw err(400, 'There must always be at least one active Administrator'); }
      if (x.id === u.id && !window.Rights.has(db, x, 'admin.users')) { Object.assign(x, before); throw err(400, 'You cannot take away your own right to manage users'); }
      save(); return publicUser(x);
    }
    if (p === '/api/admin/import/bom' && M === 'POST') { need(u, 'admin.drawings'); const r = window.BomImport.importBom(db, b, { fmtRev, asmId, linkAssemblies, user: u.name || u.email }); save(); return r; }
    if (p === '/api/admin/machines' && M === 'POST') { need(u, 'admin.drawings'); const r = window.BomImport.addMachine(db, b); save(); return r; }
    if ((m = p.match(/^\/api\/admin\/machines\/(\w+)\/delete$/)) && M === 'POST') { need(u, 'admin.drawings'); const r = window.Trash.removeProduct(db, m[1], u.name || u.email); save(); return r; }
    if ((m = p.match(/^\/api\/admin\/machines\/(\w+)$/))) { need(u, 'admin.drawings'); try { const r = window.BomImport.editMachine(db, m[1], b); save(); return r; } catch (e) { throw err(e.status || 400, e.message); } }
    if ((m = p.match(/^\/api\/admin\/machines\/(\w+)\/top$/))) { need(u, 'admin.drawings'); try { const r = window.BomImport.setTop(db, m[1], b.assemblyId, u.name || u.email); save(); return r; } catch (e) { throw err(e.status || 400, e.message); } }
    if ((m = p.match(/^\/api\/admin\/assemblies\/(\w+)\/rev$/))) { need(u, 'admin.drawings'); try { const r = window.BomImport.changeRev(db, m[1], b.rev, { linkAssemblies, user: u.name || u.email }); save(); return r; } catch (e) { throw err(e.status || 400, e.message); } }
    if ((m = p.match(/^\/api\/admin\/assemblies\/(\w+)\/bom$/))) { need(u, 'admin.drawings'); try { const r = window.BomImport.saveBom(db, m[1], b, { fmtRev, asmId, linkAssemblies, user: u.name || u.email }); save(); return r; } catch (e) { throw err(e.status || 400, e.message); } }
    if ((m = p.match(/^\/api\/admin\/assemblies\/(\w+)\/bom-history$/))) { need(u, 'admin.drawings'); return window.BomImport.history(db, m[1]); }
    if ((m = p.match(/^\/api\/admin\/assemblies\/(\w+)\/bom-undo$/))) { need(u, 'admin.drawings'); try { const r = window.BomImport.undoBom(db, m[1], { linkAssemblies, user: u.name || u.email }); save(); return r; } catch (e) { throw err(e.status || 400, e.message); } }
    if (p === '/api/admin/revlog') { need(u, 'admin.revlog'); return (db.revLog || []).slice().reverse(); }
    if (p === '/api/admin/trash') { need(u, 'admin.drawings'); if (window.Trash.purge(db)) save(); return window.Trash.list(db).map(e => ({ ...e, preview: e.preview && img(e.preview) })); }
    if ((m = p.match(/^\/api\/admin\/trash\/(\w+)\/(restore|delete)$/))) { need(u, 'admin.drawings'); try { const r = m[2] === 'restore' ? window.Trash.restore(db, m[1], { linkAssemblies, by: u.name || u.email }) : window.Trash.remove(db, m[1]); save(); return r; } catch (e) { throw err(e.status || 400, e.message); } }
    /* the iLogic rule for part photos: administrators only, stored apart from the data (never published or exported) */
    if (p.startsWith('/api/admin/ilogic')) {
      if (u.role !== 'admin') throw err(403, 'Only administrators can see the iLogic rule');
      const R = window.IlogicRule, K = 'ilogic:' + SITE_ID; let s = await idb('get', undefined, K) || R.start(ILOGIC0);
      if (M === 'POST') { s = p.endsWith('/use') ? R.use(s, b.id) : R.add(s, b, u.name || u.email); await idb('put', s, K); }
      return s;
    }
    if (p === '/api/admin/import/log') { need(u, 'admin.drawings'); return (db.importLog || []).slice().reverse(); }
    /* printed spare-parts list (PDF): cover/back images + the saved page selection per product */
    if ((m = p.match(/^\/api\/catalog-pdf\/(\w+)$/))) {
      need(u, 'catalog.makepdf', 'admin.settings');
      const mc = db.machines.find(x => x.id === m[1]); if (!mc) throw err(404, 'Not found');
      const cfg = db.settings.catalogPdf?.[mc.id] || {};
      return { id: mc.id, name: mc.name, model: mc.model, cover: mc.cover ? img(mc.cover) : null, back: mc.back ? img(mc.back) : null, layout: cfg.layout || null, edition: cfg.edition || '', pageStyle: cfg.pageStyle === 'portrait' ? 'portrait' : 'landscape', interactive: !!cfg.interactive, colored: cfg.colored !== false, order: cfg.order !== false, compress: cfg.compress || 'normal', interactivePdf: InteractivePdf.clean(db.settings.interactivePdf), revisions: !!cfg.revisions, photos: cfg.photos !== false, design: db.settings.catalogDesign || null, designs: structuredClone(db.settings.drawingDesigns || {}), watermark: db.settings.watermark ? img(db.settings.watermark) : null, savedAt: cfg.savedAt || null, savedBy: cfg.savedBy || null };
    }
    if (p === '/api/admin/catalog-design' && M === 'POST') {   // Catalog Designer: one design for all products (null = standard)
      need(u, 'admin.settings'); db.settings.catalogDesign = b.design ? window.CatalogDesign.clean(b.design) : null; save(); return { design: db.settings.catalogDesign };
    }
    if (p === '/api/admin/error-check' && M === 'POST') { need(u, 'admin.settings'); db.settings.errorCheck = ErrorCheck.change(db.settings.errorCheck, b); save(); return structuredClone(db.settings.errorCheck); }
    if (p === '/api/admin/error-groups') { need(u, 'admin.settings'); return ErrorCheck.groups(db); }
    if (p === '/api/admin/describe' && M === 'POST') {   // error check: write a missing description
      need(u, 'admin.parts.edit'); const l = ErrorCheck.describe(db, String(b.number || ''), b.text, !!b.force); if (!l) throw err(400, 'Write a description that is not the number');
      for (const a of l) window.BomImport.logRev(db, 'edited', a, 'Title written in Error check', u.name || u.email); save(); return { ok: true };
    }
    /* Forside and Top level as ZIP: administrators only. dry = only tell what would change */
    if ((m = p.match(/^\/api\/admin\/design\/(forside|top)$/)) && M === 'GET') { if (u.role !== 'admin') throw err(403, 'Only administrators can do this'); return structuredClone(window.DesignBackup.pick(db, m[1])); }
    if (p === '/api/admin/design/import' && M === 'POST') {
      if (u.role !== 'admin') throw err(403, 'Only administrators can do this');
      const next = structuredClone(db), B = window.BomImport, r = window.DesignBackup.apply(next, structuredClone(b.data), { removeExtra: !!b.removeExtra }, { PdfKeys, ForsideDesign, Trash: window.Trash, editMachine: B.editMachine, setTop: B.setTop, linkAll: B.linkAll, by: u.name || u.email });
      if (!b.dry) { db = next; save(); } return r;
    }
    if (p === '/api/admin/pdf-keys' && M === 'GET') { need(u, 'admin.settings'); return Object.values(db.settings.pdfKeys || {}).sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true })); }
    if (p === '/api/admin/pdf-keys' && M === 'POST') { need(u, 'admin.settings'); try { const k = PdfKeys.clean({ ...b, savedBy: u.name || u.email }, db.settings.pdfKeys || {}); (db.settings.pdfKeys ??= {})[k.id] = k; save(); return k; } catch (e) { throw err(e.status || 400, e.message); } }
    if ((m = p.match(/^\/api\/admin\/pdf-keys\/(\w+)\/delete$/))) { need(u, 'admin.settings', 'admin.drawings'); const r = PdfKeys.removeKey(db, m[1], window.Trash, u.name || u.email); save(); return r; }
    if ((m = p.match(/^\/api\/admin\/pdf-keys\/(\w+)\/card$/)) && M === 'POST') { need(u, 'admin.drawings'); try { const k = PdfKeys.editCard(db, m[1], b); save(); return k; } catch (e) { throw err(e.status || 400, e.message); } }
    if ((m = p.match(/^\/api\/pdf-keys\/(\w+)$/))) { need(u, 'catalog.makepdf', 'admin.settings'); const k = db.settings.pdfKeys?.[m[1]]; if (!k) throw err(404, 'Unknown PDF key'); const mc = db.machines.find(x => x.id === k.coverFrom);
      return { ...k, cover: mc?.cover ? img(mc.cover) : null, back: mc?.back ? img(mc.back) : null, interactivePdf: InteractivePdf.clean(db.settings.interactivePdf), design: db.settings.catalogDesign || null, designs: db.settings.drawingDesigns || {}, watermark: db.settings.watermark ? img(db.settings.watermark) : null }; }
    if ((m = p.match(/^\/api\/admin\/data-sheet\/(\w+)$/))) { const t = DataSheet.TABLES[m[1]]; if (!t) throw err(404, 'Unknown table'); need(u, ...t[1]); return DataSheet.rows(db, m[1]); }
    if (p === '/api/admin/forside-design' && M === 'POST') { need(u, 'admin.settings'); db.settings.forside = ForsideDesign.clean(b); save(); return db.settings.forside; }
    if (p === '/api/admin/interactive-pdf' && M === 'POST') { need(u, 'admin.settings'); db.settings.interactivePdf = InteractivePdf.clean(b); save(); return db.settings.interactivePdf; }
    if (p === '/api/admin/photo-defaults' && M === 'POST') {   // Photo editor: white edge in % and background tolerance
      need(u, 'admin.parts.edit'); if (typeof b.margin !== 'number' || !(b.margin >= 0 && b.margin <= 40) || ![16, 28, 45].includes(b.tol)) throw err(400, 'The white edge must be 0 to 40 %');
      db.settings.photoDefaults = { margin: Math.round(b.margin * 10) / 10, tol: b.tol }; save(); return db.settings.photoDefaults;
    }
    if (p === '/api/admin/crop-default' && M === 'POST') {   // frame in mm for new crops
      need(u, 'admin.drawings'); if (typeof b.mm !== 'number' || !(b.mm >= 0 && b.mm <= 100)) throw err(400, 'The frame must be 0 to 100 mm');
      db.settings.cropMm = Math.round(b.mm * 10) / 10; save(); return { mm: db.settings.cropMm };
    }
    if (p === '/api/admin/watermark' && M === 'POST') {   // picture behind the drawings (null = none)
      need(u, 'admin.settings'); if (b.image !== null && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+\/=]+$/.test(String(b.image || ''))) throw err(400, 'The picture must be PNG, JPG or WebP');
      if (b.image) db.settings.watermark = b.image; else delete db.settings.watermark; save(); return { image: b.image };
    }
    if (p === '/api/admin/drawing-design' && M === 'POST') {   // Catalog Designer: what is different for one drawing (null = like all others)
      need(u, 'admin.settings'); if (!db.assemblies.some(a => a.id === String(b.id))) throw err(404, 'Not found');
      const id = String(b.id || ''), d = window.CatalogDesign.cleanDiff(b.design), all = db.settings.drawingDesigns ||= {}; if (d) all[id] = d; else delete all[id]; save(); return { designs: structuredClone(all) };
    }
    if ((m = p.match(/^\/api\/admin\/catalog-pdf\/(\w+)\/(cover|back)$/)) && M === 'POST') {   // new cover / back cover picture
      need(u, 'admin.settings');
      const mc = db.machines.find(x => x.id === m[1]); if (!mc) throw err(404, 'Not found');
      if (b.image !== null && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+\/=]+$/.test(String(b.image || ''))) throw err(400, 'The picture must be PNG, JPG or WebP');
      mc[m[2]] = b.image; save(); return { image: b.image };
    }
    if ((m = p.match(/^\/api\/admin\/catalog-pdf\/(\w+)$/)) && M === 'POST') {
      need(u, 'admin.settings');
      const mc = db.machines.find(x => x.id === m[1]); if (!mc) throw err(404, 'Not found');
      const layout = window.BomImport.cleanLayout(b.layout, v => v);
      db.settings.catalogPdf ??= {};
      db.settings.catalogPdf[mc.id] = { layout, edition: String(b.edition || '').slice(0, 60), pageStyle: b.pageStyle === 'portrait' ? 'portrait' : 'landscape', interactive: !!b.interactive, colored: !!b.colored, order: b.order !== false, compress: ['high', 'total'].includes(b.compress) ? b.compress : 'normal', revisions: !!b.revisions, photos: b.photos !== false, savedAt: new Date().toISOString(), savedBy: u.name || u.email };
      save(); return db.settings.catalogPdf[mc.id];
    }
    if (p === '/api/admin/drawings') {
      need(u, 'admin.drawings', 'admin.parts', 'admin.settings', 'catalog.makepdf');
      return db.assemblies.map(a => ({ id: a.id, number: a.number, rev: a.rev, title: a.title, machineId: a.machineId,
        overview: db.machines.some(x => x.overviewId === a.id), linked: isLinked(a), lines: a.items.length,
        sheets: (a.sheets || []).map((s, i) => ({ index: i, page: i + 1, balloons: (s.hotspots || []).length, uploaded: String(s.image).startsWith('data:') })),
        usedIn: db.assemblies.filter(x => x.items.some(i => i.assemblyId === a.id)).map(x => ({ id: x.id, number: x.number, rev: x.rev, title: x.title })) }))
        .sort((x, y) => x.number.localeCompare(y.number) || String(x.rev).localeCompare(String(y.rev)));
    }
    if ((m = p.match(/^\/api\/admin\/assemblies\/(\w+)\/delete$/))) {
      need(u, 'admin.drawings'); const a = db.assemblies.find(a => a.id === m[1]); if (!a) throw err(404, 'Not found');
      if (b.confirm !== a.id) throw err(400, `Confirmation does not match — type ${a.id}`);
      if (Number.isInteger(b.sheet)) { if (!a.sheets?.[b.sheet]) throw err(404, 'Page not found'); window.Trash.add(db, 'sheet', `${a.number} rev ${a.rev} — page ${b.sheet + 1}${a.title ? ' · ' + a.title : ''}`, { assemblyId: a.id, index: b.sheet, sheet: a.sheets[b.sheet] }, u.name || u.email); a.sheets.splice(b.sheet, 1); save(); return { ok: true, deleted: `${a.id} page ${b.sheet + 1}` }; }
      if (db.machines.some(x => x.overviewId === a.id)) throw err(409, 'This is the complete-machine drawing and cannot be deleted');
      const users = db.assemblies.filter(x => x.items.some(i => i.assemblyId === a.id));
      if (users.length) throw err(409, `Linked in ${users.map(x => `${x.number} rev ${x.rev}`).join(', ')} — change the revision on those BOM lines first`);
      window.Trash.add(db, 'assembly', `${a.number} rev ${a.rev}${a.title ? ' · ' + a.title : ''}`, { assembly: a, machineIds: db.machines.filter(x => x.assemblyIds.includes(a.id)).map(x => x.id) }, u.name || u.email);
      db.assemblies = db.assemblies.filter(x => x !== a); db.machines.forEach(x => { x.assemblyIds = x.assemblyIds.filter(id => id !== a.id); });
      linkAssemblies(); save(); return { ok: true, deleted: a.id };
    }
    if (p === '/api/admin/assemblies/new-revision') {
      need(u, 'admin.drawings'); const number = String(b.number || '').trim(), rev = fmtRev(String(b.rev || '').trim());
      if (!/^[\w.-]{2,30}$/.test(number) || !rev) throw err(400, 'Number and revision are required');
      const id = asmId(number, rev); if (db.assemblies.some(a => a.id === id)) throw err(409, `${number} rev ${rev} already exists`);
      if (!/^data:image\/(png|jpeg|webp);base64,/.test(String(b.image || ''))) throw err(400, 'A drawing image (PNG/JPG) is required');
      const base = db.assemblies.find(a => a.id === b.copyFrom), machineId = base?.machineId || db.machines[0].id;
      const a = { id, number, rev, title: String(b.title || base?.title || number), machineId, pages: [], note: base ? `Parts list copied from rev ${base.rev} — verify positions against the new drawing.` : '',
        sheets: [{ image: b.image, rotate: 0, w: +b.w || 1600, h: +b.h || 1100, sheetNo: '1', hotspots: [] }], items: base ? structuredClone(base.items).map(({ assemblyId, ...i }) => i) : [] };
      db.assemblies.push(a); db.machines.find(x => x.id === machineId)?.assemblyIds.push(id); linkAssemblies();
      window.BomImport.logRev(db, 'created', a, 'new revision from a drawing upload' + (base ? ' (parts list copied from rev ' + base.rev + ')' : ''), u.name || u.email);
      if (!db.parts[number]) db.parts[number] = { partNo: number, description: a.title, unit: 'pcs', cost: 0, listPrice: 0, stock: 0, minStock: 0, location: '', supplier: 'In-house production', leadDays: 15 };
      save(); return a;
    }
    if ((m = p.match(/^\/api\/admin\/assemblies\/(\w+)$/))) {
      need(u, 'admin.drawings'); const a = db.assemblies.find(a => a.id === m[1]); if (!a) throw err(404, 'Not found');
      const si = Math.max(0, +b.sheet || 0);
      if (b.image) {
        const sheet = { image: b.image, rotate: 0, w: +b.w || 1600, h: +b.h || 1100, sheetNo: 'upload', hotspots: [] }, ri = Number.isInteger(b.replaceSheet) ? b.replaceSheet : -1;
        if (a.sheets?.[ri]) a.sheets[ri] = { ...sheet, sheetNo: a.sheets[ri].sheetNo, hotspots: a.sheets[ri].hotspots }; else (a.sheets ||= []).push(sheet);
      }
      if (Array.isArray(b.hotspots) && a.sheets?.[si]) a.sheets[si].hotspots = b.hotspots.map(h => ({ pos: +h.pos, x: +h.x, y: +h.y }));
      if ('crop' in b && a.sheets?.[si]) { const c = window.CatalogDesign.cropClean(b.crop); if (c) a.sheets[si].crop = c; else delete a.sheets[si].crop; }
      if (b.lineRevs && typeof b.lineRevs === 'object') { for (const i of a.items) if (String(i.pos) in b.lineRevs) i.rev = fmtRev(String(b.lineRevs[i.pos]).trim()); linkAssemblies(); }
      save(); return a;
    }
    throw err(404, 'Route not found');
  }
  window.LocalAPI = { call, fileBlob, reset() { db = structuredClone(fresh); save(); }, state: () => ({ newer: STATE.newer, problem: STATE.problem }) };
})();
