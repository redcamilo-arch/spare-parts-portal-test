'use strict';
/* =========================================================
   Spare Parts Portal — web client (single-page app, no dependencies)
   ========================================================= */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let ME = null, SETTINGS = null, CUSTOMER = null, CATALOG = null;
const money = n => (n == null ? '—' : (+n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + (SETTINGS?.currency || ''));
const fdate = d => d ? new Date(d).toLocaleDateString('en-GB') : '';
const fdt = d => d ? new Date(d).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' }) : '';
const isStaff = () => ME && !ME.isCustomer;
const has = (...r) => !!ME && r.some(x => (ME.rights || []).includes(x));   // does my account type have one of these rights?

function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2600); }
async function api(path, opts = {}) {
  if (window.LocalAPI) { try { return await window.LocalAPI.call(path, opts); } catch (e) { if (e.status === 401 && path !== '/api/login') showLogin(); throw e; } }
  const r = await fetch(path, { method: opts.method || (opts.body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'portal' }, body: opts.body ? JSON.stringify(opts.body) : undefined, credentials: 'same-origin' });
  if (r.status === 401 && path !== '/api/login') { showLogin(); throw new Error('Session expired'); }
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text();
  if (!r.ok) throw new Error(data.error || 'Error');
  return data;
}

/* ---------------- Order workflow ---------------- */
const FLOW = ['request', 'quoted', 'accepted', 'picking', 'shipped', 'invoiced', 'paid'];
const ST = {
  request: ['Request received', 'b-info'], quoted: ['Quoted', 'b-warn'], accepted: ['Accepted', 'b-info'], picking: ['Picking', 'b-warn'],
  shipped: ['Shipped', 'b-ok'], invoiced: ['Invoiced', 'b-ok'], paid: ['Paid', 'b-gray'], cancelled: ['Cancelled', 'b-bad'],
};
const badge = s => `<span class="badge ${ST[s]?.[1] || ''}">${esc(ST[s]?.[0] || s)}</span>`;
const avail = p => p.availability === 'in_stock' ? '<span class="badge b-ok">In stock</span>' : `<span class="badge b-warn">On order · ${p.leadDays} days</span>`;

/* ---------------- Cart (per user, kept in the browser) ---------------- */
const cartKey = () => 'cart.' + ME.id;
const getCart = () => { try { return JSON.parse(localStorage.getItem(cartKey())) || {}; } catch { return {}; } };
const setCart = c => { localStorage.setItem(cartKey(), JSON.stringify(c)); renderNav(); };
function addToCart(partNo, qty = 1) { const c = getCart(); c[partNo] = (c[partNo] || 0) + qty; setCart(c); toast(`Added ${partNo} to the order`); }

/* ---------------- Sign in ---------------- */
function showLogin() { $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); }
$('#login-form').addEventListener('submit', async e => {
  e.preventDefault(); const f = new FormData(e.target);
  try { await api('/api/login', { body: { email: f.get('email'), password: f.get('password') } }); e.target.reset(); $('#login-err').textContent = ''; boot(); }
  catch (er) { $('#login-err').textContent = er.message; }
});
$('#logout').onclick = async () => { await api('/api/logout', { method: 'POST', body: {} }).catch(() => { }); ME = null; location.hash = ''; showLogin(); };
// discreet camera button inside the search field → photo scan
$('#gsearch').insertAdjacentHTML('beforeend', '<button type="button" id="scanbtn" title="Find a part from a photo"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13.2" r="3.6"/></svg></button>');
$('#scanbtn').addEventListener('click', () => scanOpen());
// sign-in page: "Request an account" (server version; the online version gets it with the online accounts)
if (!window.LocalAPI) {
  $('#login-form').insertAdjacentHTML('beforeend', '<p class="small center" style="margin:14px 0 0">No account yet? <a href="#" id="signup-link">Request an account</a></p>');
  $('#signup-link').onclick = e => { e.preventDefault(); showSignup(); };
}
$('#gsearch').addEventListener('submit', e => { e.preventDefault(); location.hash = '#/search?q=' + encodeURIComponent($('#gq').value.trim()); });

async function boot() {
  try { const r = await api('/api/me'); ME = r.user; SETTINGS = r.settings; CUSTOMER = r.customer; } catch { return showLogin(); }
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  $('#company').textContent = SETTINGS.company; $('#uname').textContent = `${ME.name}${ME.customerName ? ' · ' + ME.customerName : ''}`;
  CATALOG = await api('/api/catalog');
  $('#scanbtn').hidden = !has('tools.photosearch');
  renderNav(); route(); newerBar();
  if (has('admin.users')) api('/api/admin/users').then(us => { ME.pendingCount = us.filter(u => u.status === 'pending').length; renderNav(); }).catch(() => { });
}

/* ---------------- Navigation ---------------- */
/* what another account type sees: fn draws with the rights of that type, only for this moment. The account itself does not change. */
function seeAs(role, fn) {
  if (!role || role.id === ME.role) return fn();
  const me = ME; ME = { ...me, role: role.id, isCustomer: !!role.isCustomer, pendingCount: 0, rights: role.locked || role.rights.includes('*') ? Rights.ALL.slice() : role.rights.slice() };
  try { return fn(); } finally { ME = me; }
}
function navItems() {
  const n = Object.keys(getCart()).length;
  return [
    ['catalog', 'Catalogue', true],
    ['cart', `Current order${n ? `<span class="count">${n}</span>` : ''}`, has('order.create')],
    ['orders', ME.isCustomer ? 'My orders' : 'Orders', has('order.create', 'orders.manage', 'warehouse', 'accounting')],
    ['warehouse', 'Warehouse', has('warehouse')],
    ['accounting', 'Accounting', has('accounting')],
    ['admin', `Administration${ME.pendingCount ? `<span class="count" title="New account requests">${ME.pendingCount}</span>` : ''}`, adminTabs().length > 0],
  ].filter(i => i[2]);
}
function renderNav() {
  if (!ME) return; toolsApply(); const items = navItems();
  const cur = location.hash.split(/[/?]/)[1] || 'catalog';
  $('#nav').innerHTML = items.map(([k, l]) => `<a href="#/${k}" class="${cur === k || (cur === 'order' && k === 'orders') ? 'active' : ''}">${l}</a>`).join('');
}
window.addEventListener('hashchange', () => { renderNav(); route(); });
function route() {
  if (!ME) return;
  const [p, qs] = location.hash.slice(2).split('?'); const parts = p.split('/'); const q = new URLSearchParams(qs || '');
  const R = {
    catalog: () => parts[1] ? viewCatalog(parts[1], q.get('pos'), +q.get('sheet') || 0) : viewForside(), product: () => viewProduct(parts[1]), search: () => viewSearch(q.get('q') || ''), cart: viewCart,
    orders: () => viewOrders(q.get('status')), order: () => viewOrder(parts[1]), warehouse: () => viewOrders('accepted,picking', 'Warehouse — orders to pick and ship'),
    accounting: viewAccounting, admin: () => viewAdmin(parts[1]), account: viewAccount,
  };
  $('#view').classList.toggle('wide', parts[0] === 'catalog' && !!parts[1]);
  (R[parts[0]] || R.catalog)().catch(e => { $('#view').innerHTML = `<div class="card err">${esc(e.message)}</div>`; });
}

/* ---- Product structure tree (like Quanos): the machine at the top, sub-assemblies nested
   below the drawing whose parts list uses them, revision in its own aligned column ---- */
const TREE_OPEN = new Set();          // nodes the user opened/closed by hand (path keys)
const TREE_CLOSED = new Set();
function buildTree(m, asmId) {
  const all = new Map(m.assemblies.map(x => [x.id, x]));
  const o = m.overview || { id: m.overviewId, title: m.name, rev: '', children: [] };
  all.set(o.id, { ...o, linked: true });
  // path from the top to the open drawing → those nodes start expanded
  const onPath = new Set();
  const find = (id, trail) => { if (id === asmId) { trail.forEach(t => onPath.add(t)); return true; }
    const n = all.get(id); if (!n || trail.includes(id)) return false;
    return (n.children || []).some(c => find(c, [...trail, id])); };
  find(o.id, []);
  const row = (n, depth, hasKids, key) => `<a href="#/catalog/${n.id}" class="tn ${n.id === asmId ? 'active' : ''} ${n.linked ? '' : 'unlinked'}" style="--d:${depth}" title="${esc(n.title)} — ${esc(n.number || '')} rev ${esc(n.rev)}${n.key ? ' · key ' + n.key : ''}">
      ${hasKids ? `<span class="tw" data-tkey="${key}"></span>` : '<span class="tw none"></span>'}<span class="tt">${esc(n.title)}</span><span class="tp">${esc(n.number || '')}</span><span class="tr${has('admin.drawings') && toolOn('revedit') ? ' revedit' : ''}" data-asm="${esc(n.id)}" data-rev="${esc(n.rev)}"${has('admin.drawings') && toolOn('revedit') ? ' title="Double-click to change the revision"' : ''}>${esc(n.rev)}</span></a>`;
  const node = (id, depth, trail) => {
    const n = all.get(id); if (!n || trail.includes(id)) return '';
    const kids = (n.children || []).filter(c => all.has(c) && !trail.includes(c)), key = [...trail, id].join('/');
    if (!kids.length) return row(n, depth, false, key);
    const open = TREE_CLOSED.has(key) ? false : TREE_OPEN.has(key) || (depth === 0 && trail[0] !== 'nl') || onPath.has(id) || (trail[0] === 'nl' && n.id === asmId);
    return `<details class="tnode" data-tkey="${key}" ${open ? 'open' : ''}><summary>${row(n, depth, true, key)}</summary>${kids.map(c => node(c, depth + 1, [...trail, id])).join('')}</details>`;
  };
  const loose = m.assemblies.filter(x => !x.linked);
  return `<div class="thead"><span class="tt">Name</span><span class="tp">Part no.</span><span class="tr">Rev.</span></div>
    <div class="tgrp prod"><span>Product</span>${has('catalog.makepdf') ? `<button class="btn sm tpdf" data-act="mkpdf" data-m="${m.id}" title="Create the printed spare parts list (PDF) from the current drawings and structure. Choose the pages in Administration › Catalog PDF.">📄 Create catalog PDF</button>` : ''}</div>${node(o.id, 0, [])}
    ${loose.length ? `<div class="tgrp" title="Drawings whose number + revision is not referenced by any parts list (BOM)">Not linked drawings</div>${loose.map(x => node(x.id, 0, ['nl'])).join('')}` : ''}`;
}
function initTree(host) {
  host.querySelectorAll('details.tnode').forEach(d => d.addEventListener('toggle', () => {
    const k = d.dataset.tkey; if (d.open) { TREE_OPEN.add(k); TREE_CLOSED.delete(k); } else { TREE_CLOSED.add(k); TREE_OPEN.delete(k); }
  }));
  // the triangle opens/closes; the name opens the drawing
  host.addEventListener('click', e => {
    const tw = e.target.closest('.tw[data-tkey]'); if (!tw) return;
    e.preventDefault(); e.stopPropagation(); const d = tw.closest('details'); d.open = !d.open;
  }, true);
  // clicking the name must open the drawing (and not toggle the branch): cancel the summary toggle, then navigate ourselves
  host.querySelectorAll('details.tnode > summary').forEach(s => s.addEventListener('click', e => {
    if (e.target.closest('.tw')) return;
    e.preventDefault(); const a = e.target.closest('a.tn'); if (!a) return;
    const h = a.getAttribute('href'); if (location.hash !== h) location.hash = h; else route();
  }));
  host.querySelector('a.tn.active')?.scrollIntoView({ block: 'nearest' });
  // admin: double-click the revision → change it (the key and all links follow)
  host.addEventListener('click', e => { if (e.target.closest('.revedit, .revinput')) { e.preventDefault(); e.stopPropagation(); } }, true);
  host.addEventListener('dblclick', e => {
    const t = e.target.closest('.revedit'); if (!t || t.querySelector('input')) return;
    e.preventDefault(); e.stopPropagation();
    const old = t.dataset.rev, id = t.dataset.asm;
    t.innerHTML = `<input class="revinput" value="${esc(old)}" maxlength="6" spellcheck="false">`;
    const inp = t.querySelector('input'); inp.focus(); inp.select();
    let done = false;
    const finish = async ok => {
      if (done) return; done = true;
      const v = inp.value.trim();
      if (!ok || !v || v === old) { t.textContent = old; return; }
      try {
        const r = await api(`/api/admin/assemblies/${encodeURIComponent(id)}/rev`, { body: { rev: v } });
        CATALOG = await api('/api/catalog'); toast(`Rev ${old} → ${r.rev}${r.lines ? ` · ${r.lines} BOM line(s) updated` : ''}`);
        const h = location.hash; location.hash = h.includes(id) ? h.replace(id, r.id) : h; if (location.hash === h) route();
      } catch (er) { toast(er.message); t.textContent = old; }
    };
    inp.addEventListener('keydown', k => { k.stopPropagation(); if (k.key === 'Enter') { k.preventDefault(); finish(true); } if (k.key === 'Escape') finish(false); });
    inp.addEventListener('blur', () => finish(true));
  }, true);
}

/* =========================================================
   CATALOGUE — structure tree + interactive drawing + parts list
   ========================================================= */
let CUR_ASM = null, SEL_POS = null;
async function viewCatalog(asmId, pos, sheetIdx) {
  const myMachines = new Set((CUSTOMER?.machines || []).map(m => m.machineId));
  if (!asmId) asmId = (CATALOG.find(m => m.overviewId) || CATALOG[0]).overviewId;
  const a = CUR_ASM = await api('/api/assemblies/' + asmId); asmId = a.id;
  const mine = CATALOG.filter(m => m.overviewId && (m.overviewId === a.id || (m.assemblyIds || []).includes(a.id)));
  const set = PkNav.context(a.id);   // opened through a combined product: show the structure of the chosen version
  if (!set && !has('admin.drawings') && mine.length && mine.every(m => m.locked)) { const D = ForsideDesign.get(SETTINGS?.forside); $('#view').innerHTML = `<div class="card plockpage"><h2>🔒 ${esc(mine[0].name)}</h2><p class="muted">${esc(D.locked.note || 'This product is locked.')}</p><a class="btn" href="#/catalog">‹ All products</a></div>`; return; }
  const tree = set ? `<div class="ptree">${buildTree(set.m, asmId)}</div>` : (mine.length ? mine : CATALOG.filter(m => m.overviewId)).map(m => `<div class="ptree">${myMachines.has(m.id) ? '<div class="mine">● my machine</div>' : ''}${buildTree(m, asmId)}</div>`).join('');
  const m = CATALOG.find(x => x.id === a.machineId);
  const staff = isStaff(), buy = has('order.create');
  const sheets = a.sheets || [];
  sheetIdx = Math.min(sheetIdx, Math.max(0, sheets.length - 1));
  const parents = (a.usedIn || []).map(p => `<a href="#/catalog/${p.id}">${esc(p.title)}</a> ›`).join(' ');
  SEL_POS = null;
  $('#view').innerHTML = `<div class="viewer" id="viewer">
    <div class="gutter outer" data-g="left" title="Drag to resize · double-click to reset"></div>
    <aside class="tree"><h4>Structure</h4>${tree}</aside>
    <div class="gutter" data-g="tree" title="Drag to resize · double-click to reset"></div>
    <section class="right">
      <div class="crumb"><span class="muted">${set ? set.crumb : `${esc(m?.name)} › ${parents}`}</span><h2>${esc(a.title)}</h2><span class="muted">(${a.number})</span><span class="revtag ${a.linked ? '' : 'nl'}" title="Drawing revision">Rev ${esc(a.rev ?? '—')}</span>${a.key ? `<span class="keytag" title="Permanent key of this data file — it never changes, also not when the revision is renamed">⌗ ${esc(a.key)}</span>` : ''}
        ${(a.otherRevs || []).map(o => `<a class="revtag other" href="#/catalog/${o.id}" title="${o.linked ? 'Linked in a parts list' : 'Not linked to any parts list'}">rev ${esc(o.rev)}${o.linked ? '' : ' ⛓︎̸'}</a>`).join('')}
        ${sheets.length > 1 ? `<span class="sheets">${sheets.map((s, i) => `<a href="#/catalog/${a.id}?sheet=${i}" class="${i === sheetIdx ? 'active' : ''}">Sheet ${i + 1}</a>`).join('')}</span>` : ''}
        <span style="flex:1"></span>${(a.pages || []).length ? `<span class="muted small">Parts book p. ${a.pages.join(', ')}</span>` : ''}<button class="btn sm noprint" data-act="print">🖨 Print</button></div>
      ${!a.linked || a.note ? `<div class="revnote">${!a.linked ? `⚠ <b>Not linked:</b> no parts list (BOM) uses <b>${esc(a.number)} rev ${esc(a.rev)}</b>, so this drawing stands alone. It is linked automatically when a BOM line references this exact number + revision.` : ''} ${a.note ? `<span class="muted">${esc(a.note)}</span>` : ''}</div>` : ''}
      <div class="draw" id="draw"></div>
    </section>
    <div class="gutter" data-g="bom" title="Drag to resize · double-click to reset"></div>
    <section class="bompanel"><div class="bomhead">Parts list <span class="muted small">(${a.items.length} lines)</span></div>
      <div class="bom"><table class="rcols">${bomHead(staff)}
        <tbody>${m && a.id === m.overviewId && a.self ? selfRow(a, staff) : ''}${a.items.map(i => `<tr data-pos="${i.pos}" class="${i.subAssembly ? 'asmrow' : ''}"><td><b>${i.pos}</b></td><td>${i.subAssembly ? `<a class="badge b-asm" href="#/catalog/${i.subAssembly.id}" title="Open assembly drawing and parts list">📂 Assembly ›</a>` : '<span class="badge b-part">⚙ Part</span>'}</td><td>${thumb(i)}</td><td class="pncell"><a href="#" data-act="part" data-pn="${i.partNo}">${i.partNo}</a>${cpBtn(i.partNo)}</td><td class="rev">${i.rev ? esc(i.rev) : i.subAssembly ? `<span class="autorev" title="No revision in the parts list — linked automatically to the newest revision">${esc(i.subAssembly.rev)}<sup>auto</sup></span>` : '<span class="muted">—</span>'}</td>
          <td>${i.subAssembly ? `<a href="#/catalog/${i.subAssembly.id}">📂 ${esc(i.part.description)} ›</a>` : esc(i.part.description)}</td><td class="num">${i.qty}</td>
          ${staff ? `<td class="num">${money(i.part.cost)}</td><td class="num">${money(i.part.listPrice)}</td><td class="num">${i.part.stock}</td><td>${esc(i.part.location)}</td>` : `<td class="num">${money(i.part.yourPrice)}</td>`}
          <td>${avail(i.part)}</td><td class="num">${buy ? `<button class="btn sm pri" data-act="add" data-pn="${i.partNo}">🛒 Add</button>` : ''}</td></tr>`).join('')}</tbody></table></div>
    </section>
    <div class="gutter outer" data-g="right" title="Drag to resize · double-click to reset"></div></div>`;
  initGutters($('#viewer')); initTree($('.tree')); initColResize($('.bom table')); initBomSort($('.bom table')); initBomFilter($('.bom table')); initBalloonTips($('#draw'), a.items);
  const asmPos = new Set(a.items.filter(i => i.subAssembly).map(i => i.pos));
  if (sheets[sheetIdx]) drawSheet($('#draw'), sheets[sheetIdx], { asmPos, onPick: p => { const it = a.items.find(i => i.pos === p && i.subAssembly); selectPos(p, true); if (it) setTimeout(() => location.hash = '#/catalog/' + it.subAssembly.id, 350); } });
  else $('#draw').innerHTML = '<p class="muted" style="padding:20px">No drawing for this assembly yet.</p>';
  $$('.bom tr[data-pos]').forEach(tr => {
    tr.addEventListener('mouseenter', () => highlight(+tr.dataset.pos));
    tr.addEventListener('mouseleave', () => highlight(SEL_POS));
    tr.addEventListener('click', e => { if (!e.target.closest('button,a')) selectPos(+tr.dataset.pos, false); });
  });
  if (pos) setTimeout(() => selectPos(+pos, true), 60);
}
/* line 0 of the top-level parts list: the machine itself */
function selfRow(a, staff) {
  const p = a.self, cols = bomCols(staff).length;
  return `<tr class="selfrow"><td><b>0</b></td><td><span class="badge b-asm">Product</span></td><td>${thumb({ part: p, partNo: a.number })}</td><td class="pncell"><a href="#" data-act="part" data-pn="${esc(a.number)}">${esc(a.number)}</a>${cpBtn(a.number)}</td><td class="rev">${esc(a.rev)}</td><td><b>${esc(p.description)}</b></td><td class="num">1</td><td colspan="${cols - 7}"></td></tr>`;
}
function selectPos(pos, scroll) {
  SEL_POS = pos; highlight(pos);
  $$('.bom tr').forEach(tr => tr.classList.toggle('sel', +tr.dataset.pos === pos));
  const tr = $(`.bom tr[data-pos="${pos}"]`);
  if (tr && scroll) tr.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
function highlight(pos) { $$('#draw .hs').forEach(el => el.classList.toggle('on', +el.dataset.pos === pos)); }

/* ---- Drawing sheet (exported from the parts book / CAD) with clickable balloons ---- */
/* resizable columns (Structure | Drawing | Parts list), widths remembered in localStorage */
const LAYOUT_KEY = 'sp-layout-v2', LAYOUT_DEF = { tree: 380, bom: 560, left: 0, right: 0 };
function initGutters(v) {
  if (!v) return;
  let L; try { L = { ...LAYOUT_DEF, ...JSON.parse(localStorage.getItem(LAYOUT_KEY) || '{}') }; } catch { L = { ...LAYOUT_DEF }; }
  const apply = () => { v.style.setProperty('--tw', L.tree + 'px'); v.style.setProperty('--bw', L.bom + 'px'); v.style.marginLeft = L.left + 'px'; v.style.marginRight = L.right + 'px'; };
  const save = () => { try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(L)); } catch {} };
  apply();
  v.querySelectorAll('.gutter').forEach(g => {
    g.addEventListener('pointerdown', e => {
      e.preventDefault(); g.setPointerCapture(e.pointerId); g.classList.add('drag'); document.body.classList.add('resizing');
      const move = ev => {
        const r = v.getBoundingClientRect(), minDraw = 320, host = v.parentElement.getBoundingClientRect(), pad = 16;
        const room = w => w - L.tree - L.bom - 40 >= minDraw;  // keep the drawing at least minDraw wide
        if (g.dataset.g === 'left') { const m = Math.max(0, Math.round(ev.clientX - host.left - pad)); if (m <= L.left || room(r.right - host.left - pad - m)) L.left = m; }
        else if (g.dataset.g === 'right') { const m = Math.max(0, Math.round(host.right - pad - ev.clientX)); if (m <= L.right || room(host.right - pad - m - r.left)) L.right = m; }
        else if (g.dataset.g === 'tree') L.tree = Math.round(Math.max(150, Math.min(ev.clientX - r.left, r.width - L.bom - minDraw)));
        else L.bom = Math.round(Math.max(260, Math.min(r.right - ev.clientX, r.width - L.tree - minDraw)));
        apply();
      };
      const up = () => { g.removeEventListener('pointermove', move); g.classList.remove('drag'); document.body.classList.remove('resizing'); save(); };
      g.addEventListener('pointermove', move); g.addEventListener('pointerup', up, { once: true }); g.addEventListener('pointercancel', up, { once: true });
    });
    g.addEventListener('dblclick', () => { L[g.dataset.g] = LAYOUT_DEF[g.dataset.g]; apply(); save(); });
  });
}

/* hover a balloon → small preview (picture + part no. + description) just above the mouse */
function initBalloonTips(host, items) {
  if (!host) return;
  let tip = $('#hstip'); if (!tip) { tip = document.createElement('div'); tip.id = 'hstip'; tip.hidden = true; document.body.appendChild(tip); }
  tip.hidden = true;
  const byPos = new Map(); items.forEach(i => { if (!byPos.has(i.pos)) byPos.set(i.pos, []); byPos.get(i.pos).push(i); });
  let cur = null;
  host.addEventListener('mousemove', e => {
    const g = e.target.closest?.('.hs');
    if (!g || document.body.classList.contains('resizing')) { tip.hidden = true; cur = null; return; }
    if (cur !== g) {
      cur = g; const list = byPos.get(+g.dataset.pos) || byPos.get(g.dataset.pos) || [];
      const pic = list.find(i => i.part?.image)?.part.image;
      tip.innerHTML = (pic ? `<img src="${pic}" alt="">` : '') + list.map(i => `<div><b>${esc(i.partNo)}</b> · ${esc(i.part?.description || '')}${i.subAssembly ? ' 📂' : ''}</div>`).join('') || `<div>Pos. ${esc(g.dataset.pos)}</div>`;
    }
    tip.style.left = e.clientX + 'px'; tip.style.top = e.clientY + 'px'; tip.hidden = false;
  });
  host.addEventListener('mouseleave', () => { tip.hidden = true; cur = null; });
}
window.addEventListener('hashchange', () => { const t = $('#hstip'); if (t) t.hidden = true; });

/* parts-list columns: [key, label, default width, numeric] — widths resizable and remembered */
const COLS_KEY = 'sp-cols-v1';
function bomCols(staff) {
  return [['pos', 'Pos.', 52], ['type', 'Type', 100], ['pic', 'Picture', 74], ['pn', 'Part no.', PN_W()], ['rev', 'Rev.', 58], ['desc', 'Description', 240], ['qty', 'Qty', 52, 1],
    ...(staff ? [['cost', 'Cost', 105, 1], ['list', 'List price', 110, 1], ['stock', 'Stock', 64, 1], ['loc', 'Location', 86]] : [['price', 'Your price', 110, 1]]),
    ['avail', 'Availability', 130], ['add', '', 86]];
}
function bomHead(staff) {
  let W = {}; try { W = JSON.parse(localStorage.getItem(COLS_KEY) || '{}'); } catch {}
  const cols = bomCols(staff);
  return `<colgroup>${cols.map(([k, , w]) => `<col data-col="${k}" style="width:${k === 'pn' ? Math.max(W[k] || 0, w) : W[k] || w}px">`).join('')}</colgroup>
    <thead><tr>${cols.map(([k, l, , n]) => `<th class="${n ? 'num' : ''}${l ? ' sorth' : ''}" data-sort="${k}"${l ? ' title="Double-click to sort A→Z / Z→A"' : ''}>${l}${k === 'pn' ? '<input class="pnfilter" type="text" spellcheck="false" autocomplete="off" title="Filter part numbers" aria-label="Filter part numbers">' : ''}<span class="sortmark"></span><span class="colrs" data-col="${k}" title="Drag to resize column · double-click to reset"></span></th>`).join('')}</tr></thead>`;
}
/* parts-list sorting: double-click a column name → A→Z, again → Z→A. The last column used decides the order
   (remembered for every parts list). Line 0 (the product itself) always stays on top. */
const SORT_KEY = 'sp-bomsort-v1';
function initBomSort(t) {
  if (!t) return;
  const ths = [...t.querySelectorAll('thead th')], body = t.tBodies[0];
  const numCol = k => ['pos', 'qty', 'cost', 'list', 'stock', 'price'].includes(k);
  const toNum = s => { const n = parseFloat(String(s).replace(/[^0-9.\-]/g, '')); return Number.isFinite(n) ? n : null; };   // money is "1,234.50 DKK"
  const val = (tr, i, k) => {
    const td = tr.cells[i]; if (!td) return null;
    if (k === 'pic') return td.querySelector('img') ? '1' : '';
    const txt = td.innerText.replace(/^[^\p{L}\p{N}]+|[\s›]+$/gu, '').trim(); if (!txt) return null;   // ignore icons (📂, ›) and "—"
    return numCol(k) ? toNum(txt) : txt;
  };
  const apply = (k, dir) => {
    const i = ths.findIndex(th => th.dataset.sort === k); if (i < 0) return;
    const rows = [...body.rows], top = rows.filter(r => r.classList.contains('selfrow')), rest = rows.filter(r => !r.classList.contains('selfrow'));
    rest.sort((a, b) => {
      const x = val(a, i, k), y = val(b, i, k);
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;   // empty cells always last
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en', { numeric: true, sensitivity: 'base' });
      return (c || (+a.dataset.pos - +b.dataset.pos)) * (c ? dir : 1);
    });
    body.append(...top, ...rest);
    ths.forEach(th => { th.classList.toggle('sorted', th.dataset.sort === k); th.querySelector('.sortmark').textContent = th.dataset.sort === k ? (dir > 0 ? ' ▲' : ' ▼') : ''; });
  };
  let st = null; try { st = JSON.parse(localStorage.getItem(SORT_KEY)); } catch {}
  if (st?.k && !(st.k === 'pos' && st.dir === 1)) apply(st.k, st.dir);
  ths.forEach(th => th.addEventListener('dblclick', e => {
    if (e.target.closest('.colrs, .pnfilter') || !th.classList.contains('sorth')) return;
    window.getSelection()?.removeAllRanges();
    const k = th.dataset.sort, dir = st?.k === k ? -st.dir : 1;
    st = { k, dir }; try { localStorage.setItem(SORT_KEY, JSON.stringify(st)); } catch {}
    apply(k, dir);
  }));
}
/* part-number filter: type in the small box next to PART NO. → only matching lines are shown */
function initBomFilter(t) {
  const inp = t?.querySelector('.pnfilter'); if (!inp) return;
  const i = [...t.querySelectorAll('thead th')].findIndex(th => th.dataset.sort === 'pn');
  const run = () => {
    const q = inp.value.replace(/\s+/g, '').toLowerCase(); let n = 0;
    for (const tr of t.tBodies[0].rows) {
      const pn = (tr.cells[i]?.innerText || '').replace(/\s+/g, '').toLowerCase();
      const show = !q || pn.includes(q); tr.hidden = !show; if (show) n++;
    }
    inp.classList.toggle('on', !!q);
    inp.title = q ? `${n} line(s) match "${inp.value.trim()}" — Esc clears` : 'Filter part numbers';
  };
  for (const ev of ['click', 'dblclick', 'pointerdown', 'mousedown']) inp.addEventListener(ev, e => e.stopPropagation());
  inp.addEventListener('input', run);
  inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') { inp.value = ''; run(); inp.blur(); } });
}
function initColResize(t) {
  if (!t) return;
  const fit = () => { t.style.width = [...t.querySelectorAll('col')].reduce((s, c) => s + parseFloat(c.style.width), 0) + 'px'; };
  const save = () => { let W = {}; try { W = JSON.parse(localStorage.getItem(COLS_KEY) || '{}'); } catch {}
    t.querySelectorAll('col').forEach(c => W[c.dataset.col] = parseFloat(c.style.width)); try { localStorage.setItem(COLS_KEY, JSON.stringify(W)); } catch {} };
  fit();
  t.querySelectorAll('.colrs').forEach(h => {
    const col = t.querySelector(`col[data-col="${h.dataset.col}"]`);
    h.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation(); h.setPointerCapture(e.pointerId); h.classList.add('drag'); document.body.classList.add('resizing');
      const x0 = e.clientX, w0 = parseFloat(col.style.width);
      const move = ev => { col.style.width = Math.max(36, Math.round(w0 + ev.clientX - x0)) + 'px'; fit(); };
      const up = () => { h.removeEventListener('pointermove', move); h.classList.remove('drag'); document.body.classList.remove('resizing'); save(); };
      h.addEventListener('pointermove', move); h.addEventListener('pointerup', up, { once: true }); h.addEventListener('pointercancel', up, { once: true });
    });
    h.addEventListener('dblclick', e => { e.stopPropagation(); const d = bomCols(true).concat(bomCols(false)).find(c => c[0] === h.dataset.col); col.style.width = d[2] + 'px'; fit(); save(); });
  });
}

function drawSheet(host, sheet, { onPick, editMode, asmPos = new Set() } = {}) {
  const W = 1000, H = Math.round(1000 * sheet.h / sheet.w);
  const img = sheet.rotate === 90
    ? `<image href="${esc(sheet.image)}" x="0" y="0" width="${H}" height="${W}" transform="translate(${W},0) rotate(90)"/>`
    : `<image href="${esc(sheet.image)}" x="0" y="0" width="${W}" height="${H}"/>`;
  const hs = (sheet.hotspots || []).map((h, i) => `<g class="hs${asmPos.has(h.pos) ? ' asm' : ''}${editMode?.sels?.has(i) ? ' picked' : ''}${h.st ? ' st-' + h.st : ''}" data-pos="${h.pos}" data-i="${i}" transform="translate(${h.x * W},${h.y * H})"><circle r="11"/>${editMode ? `<text text-anchor="middle" dy="4.5">${h.pos}</text>` : ''}</g>`).join('');
  host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg"><rect width="${W}" height="${H}" fill="#fff"/>${img}${editMode?.zone ? `<g class="ozone"><rect x="${editMode.zone.x * W}" y="${editMode.zone.y * H}" width="${(1 - editMode.zone.x) * W}" height="${(1 - editMode.zone.y) * H}"/><circle data-zc r="9" cx="${editMode.zone.x * W}" cy="${editMode.zone.y * H}"/></g>` : ''}${hs}${editMode?.crop ? `<g class="crop"><path class="wht"/><path class="out"/><rect class="blue"/><rect class="red"/>${['n', 's', 'w', 'e'].map(k => `<line class="ln" data-ch="${k}"/>`).join('')}${['n', 's', 'w', 'e', 'nw', 'ne', 'sw', 'se'].map(k => `<rect class="gr" data-ch="${k}" width="12" height="12"/>`).join('')}</g>` : ''}<rect class="areasel" width="0" height="0"/></svg>
    <div class="zoom noprint"><button data-z="1.3" title="Zoom in">+</button><button data-z="0.77" title="Zoom out">−</button><button data-z="0" title="Fit">⤢</button></div>
    <div class="hint noprint">${editMode?.area ? 'Drag on the drawing: select the balloons in the area (Shift: add to the selection) · Drag a selected balloon: move all together · Arrow keys: move a little · Delete: remove · Esc: clear' : editMode ? 'Click drawing: add balloon for the chosen line (hold Shift to stay on the line) · Click a balloon: select it (Shift: several) · Drag it: move · Ctrl+A: all · Delete key: remove · Ctrl+Z: undo' : 'Scroll: zoom · Drag: pan · Click a balloon: <span class="lg-part">●</span> part = select it · <span class="lg-asm">●</span> assembly = open its drawing'}</div>`;
  const svg = $('svg', host), vbKey = sheet.image + '|' + W + '|' + H; const cropView = () => { const b = CatalogDesign.cropPage(editMode.crop, W, H), x0 = Math.min(0, b.x * W - 8), y0 = Math.min(0, b.y * H - 8); return [x0, y0, Math.max(W, (b.x + b.w) * W + 8) - x0, Math.max(H, (b.y + b.h) * H + 8) - y0]; };
  let vb = editMode && host._vbKey === vbKey && host._vb ? [...host._vb] : editMode?.crop ? cropView() : [0, 0, W, H];
  const cropDraw = c => {   // red = round the object, blue = red + frame = the page in the PDF; what stays white or is cut off is shown pale
    const g = $('.crop', svg), b = CatalogDesign.cropPage(c, W, H), at = (el, o) => { for (const k in o) el.setAttribute(k, o[k]); }, r = { x: c.x * W, y: c.y * H, width: c.w * W, height: c.h * H }, p = { x: b.x * W, y: b.y * H, width: b.w * W, height: b.h * H };
    const P = q => `M${q.x} ${q.y}h${q.width}v${q.height}h${-q.width}z`, X = [r.x, r.x + r.width / 2, r.x + r.width], Y = [r.y, r.y + r.height / 2, r.y + r.height];
    at($('.red', g), r); at($('.blue', g), p); $('.out', g).setAttribute('d', P({ x: -3 * W, y: -3 * H, width: 7 * W, height: 7 * H }) + P(p));
    $('.wht', g).setAttribute('d', P(p) + P(r) + (c.clean ? c.hide : []).map(h => { const x = Math.max(c.x, h.x), y = Math.max(c.y, h.y), w = Math.min(c.x + c.w, h.x + h.w) - x, k = Math.min(c.y + c.h, h.y + h.h) - y; return w > 0 && k > 0 ? P({ x: x * W, y: y * H, width: w * W, height: k * H }) : ''; }).join(''));
    for (const l of $$('.ln', g)) { const k = l.dataset.ch; at(l, k === 'n' || k === 's' ? { x1: X[0], x2: X[2], y1: Y[k === 'n' ? 0 : 2], y2: Y[k === 'n' ? 0 : 2] } : { x1: X[k === 'w' ? 0 : 2], x2: X[k === 'w' ? 0 : 2], y1: Y[0], y2: Y[2] }); }
    for (const l of $$('.gr', g)) { const k = l.dataset.ch; at(l, { x: X[/w/.test(k) ? 0 : /e/.test(k) ? 2 : 1] - 6, y: Y[/n/.test(k) ? 0 : /s/.test(k) ? 2 : 1] - 6 }); }
  };
  if (editMode?.crop) cropDraw(editMode.crop);
  const setVB = () => { svg.setAttribute('viewBox', vb.join(' ')); host._vb = vb; host._vbKey = vbKey; }; setVB();
  const toSvg = (cx, cy) => { const r = svg.getBoundingClientRect(); const s = Math.max(vb[2] / r.width, vb[3] / r.height); const ox = (r.width * s - vb[2]) / 2, oy = (r.height * s - vb[3]) / 2; return [vb[0] + (cx - r.left) * s - ox, vb[1] + (cy - r.top) * s - oy]; };
  const zoom = (f, cx, cy) => { if (!f) { vb = editMode?.crop ? cropView() : [0, 0, W, H]; return setVB(); } const r = svg.getBoundingClientRect(); const [px, py] = toSvg(cx ?? r.left + r.width / 2, cy ?? r.top + r.height / 2); const nw = Math.min(W * 1.5, Math.max(60, vb[2] / f)); const k = nw / vb[2]; vb = [px - (px - vb[0]) * k, py - (py - vb[1]) * k, nw, vb[3] * k]; setVB(); };
  svg.addEventListener('wheel', e => { e.preventDefault(); zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX, e.clientY); }, { passive: false });
  $$('.zoom button', host).forEach(b => b.onclick = () => zoom(+b.dataset.z));
  let drag = null, moved = false, bdrag = null, band = null, zdrag = false, cdrag = null; const bandEl = $('.areasel', svg);
  if (editMode?.area) svg.classList.add('areamode');
  svg.addEventListener('pointerdown', e => {
    if (editMode && e.button) return;
    if (editMode && e.target.closest('[data-zc]')) { zdrag = true; moved = true; e.preventDefault(); return; }
    const ch = editMode?.crop && e.target.closest('[data-ch]'); if (ch) { const [x, y] = toSvg(e.clientX, e.clientY); cdrag = { k: ch.dataset.ch, x, y, c: { ...editMode.crop }, n: null }; moved = true; e.preventDefault(); return; }
    const g = editMode && e.target.closest('.hs');
    if (g) {
      const i = +g.dataset.i, ids = editMode.sels.has(i) ? [...editMode.sels] : [i], all = $$('.hs', svg), [px, py] = toSvg(e.clientX, e.clientY), xs = ids.map(k => sheet.hotspots[k].x), ys = ids.map(k => sheet.hotspots[k].y);
      // the group stops at the edge of the paper, the distances between the balloons never change
      bdrag = { i, ids, px, py, dx: 0, dy: 0, els: ids.map(k => all[k]), lim: [-Math.min(...xs), 1 - Math.max(...xs), -Math.min(...ys), 1 - Math.max(...ys)], x: e.clientX, y: e.clientY }; moved = false; e.preventDefault(); return;
    }
    if (editMode?.area) { const [x, y] = toSvg(e.clientX, e.clientY); band = { x, y, x1: x, y1: y }; moved = true; e.preventDefault(); return; }
    drag = { x: e.clientX, y: e.clientY, vb: [...vb] }; moved = false;
  });
  const onMove = e => {
    if (bdrag) { if (Math.abs(e.clientX - bdrag.x) + Math.abs(e.clientY - bdrag.y) > 3) moved = true; if (moved) { const b = bdrag, [x, y] = toSvg(e.clientX, e.clientY), cl = (v, a, z) => Math.min(Math.max(v, a), z); b.dx = cl((x - b.px) / W, b.lim[0], b.lim[1]); b.dy = cl((y - b.py) / H, b.lim[2], b.lim[3]); b.ids.forEach((k, n) => { const h = sheet.hotspots[k]; b.els[n].setAttribute('transform', `translate(${(h.x + b.dx) * W},${(h.y + b.dy) * H})`); }); } return; }
    if (cdrag) {
      const { k, c } = cdrag, [x, y] = toSvg(e.clientX, e.clientY), dx = (x - cdrag.x) / W, dy = (y - cdrag.y) / H, cl = (v, a, z) => Math.min(Math.max(v, a), z), m = 0.04; let x0 = c.x, y0 = c.y, x1 = c.x + c.w, y1 = c.y + c.h;
      if (/w/.test(k)) x0 = cl(x0 + dx, 0, x1 - m); if (/e/.test(k)) x1 = cl(x1 + dx, x0 + m, 1); if (/n/.test(k)) y0 = cl(y0 + dy, 0, y1 - m); if (/s/.test(k)) y1 = cl(y1 + dy, y0 + m, 1);
      cdrag.n = { x: +x0.toFixed(4), y: +y0.toFixed(4), w: +(x1 - x0).toFixed(4), h: +(y1 - y0).toFixed(4) }; return cropDraw({ ...c, ...cdrag.n });
    }
    if (zdrag) { const [x, y] = toSvg(e.clientX, e.clientY), cx = Math.min(W * 0.99, Math.max(0, x)), cy = Math.min(H * 0.99, Math.max(0, y)), [r, c] = $('.ozone', svg).children; r.setAttribute('x', cx); r.setAttribute('y', cy); r.setAttribute('width', W - cx); r.setAttribute('height', H - cy); c.setAttribute('cx', cx); c.setAttribute('cy', cy); return; }
    if (band) { [band.x1, band.y1] = toSvg(e.clientX, e.clientY); for (const [k, v] of Object.entries({ x: Math.min(band.x, band.x1), y: Math.min(band.y, band.y1), width: Math.abs(band.x1 - band.x), height: Math.abs(band.y1 - band.y) })) bandEl.setAttribute(k, v); return; }
    if (!drag) return; const r = svg.getBoundingClientRect(); const s = Math.max(vb[2] / r.width, vb[3] / r.height); const dx = (e.clientX - drag.x) * s, dy = (e.clientY - drag.y) * s; if (Math.abs(dx) + Math.abs(dy) > 3) { moved = true; svg.classList.add('panning'); } vb = [drag.vb[0] - dx, drag.vb[1] - dy, vb[2], vb[3]]; setVB(); };
  const onUp = e => {
    if (bdrag) { const b = bdrag; bdrag = null; if (moved) editMode.move(b.ids, b.dx, b.dy); else editMode.select([b.i], e.shiftKey); moved = true; return; }
    if (cdrag) { const n = cdrag.n; cdrag = null; if (n) editMode.setCrop(n); return; }
    if (zdrag) { zdrag = false; const c = $('[data-zc]', svg); return editMode.setZone(c.getAttribute('cx') / W, c.getAttribute('cy') / H); }
    if (band) { const b = band, x0 = Math.min(b.x, b.x1) / W, x1 = Math.max(b.x, b.x1) / W, y0 = Math.min(b.y, b.y1) / H, y1 = Math.max(b.y, b.y1) / H; band = null; return editMode.select(sheet.hotspots.map((h, i) => h.x >= x0 && h.x <= x1 && h.y >= y0 && h.y <= y1 ? i : -1).filter(i => i >= 0), e.shiftKey, true); }
    drag = null; svg.classList.remove('panning');
  };
  // the editor repaints often: drop the listeners of the previous drawing
  host._off?.(); window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp);
  host._off = () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); };
  svg.addEventListener('click', e => {
    if (moved) return;
    if (editMode) { if (e.target.closest('.hs')) return; const [x, y] = toSvg(e.clientX, e.clientY); return editMode.add(+(x / W).toFixed(4), +(y / H).toFixed(4), e.shiftKey); }
    const g = e.target.closest('[data-pos]'); if (g && onPick) onPick(+g.dataset.pos);
  });
  svg.addEventListener('mouseover', e => { const g = e.target.closest('[data-pos]'); if (g && !editMode) highlight(+g.dataset.pos); });
  svg.addEventListener('mouseout', () => { if (!editMode) highlight(SEL_POS); });
}

/* ---------------- Part details (modal) ---------------- */
/* ---------------- Part pictures ---------------- */
function thumb(i) {
  const p = i.part || {}, admin = has('admin.parts.edit') && toolOn('picup');
  if (p.image) return `<img class="thumb" src="${p.image}" alt="" data-act="part" data-pn="${esc(i.partNo)}" title="Click for details">`;
  return `<span class="thumb ph${admin ? ' up' : ''}" ${admin ? `data-act="picup" data-pn="${esc(i.partNo)}" title="Double-click to upload a picture"` : 'title="No picture yet"'}>${i.subAssembly ? '📂' : '⚙'}${admin ? '<b>+</b>' : ''}</span>`;
}
async function picture600(f) {   // part pictures are stored with max 600 px
  const img = await createImageBitmap(f), s = Math.min(1, 600 / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}
function pickPicture(pn, after) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    try {
      await api(`/api/admin/parts/${encodeURIComponent(pn)}/image`, { body: { image: await picture600(f) } });
      toast('Picture saved'); after ? after() : route();
    } catch (er) { toast(er.message || 'Could not read the picture'); }
  };
  inp.click();
}

async function showPart(pn) {
  const p = await api('/api/parts/' + pn), admin = has('admin.parts.edit') && toolOn('picup');
  modal(`<div class="mh">${esc(p.partNo)} — ${esc(p.description)}</div><div class="mb">
    <div class="partpic">${p.image ? `<img src="${p.image}" alt="">` : '<div class="ph">⚙<div class="muted small">No picture yet</div></div>'}
      ${admin ? `<div class="noprint"><button type="button" class="btn sm" data-act="picup" data-pn="${esc(p.partNo)}" data-reopen="1" title="Double-click to upload">📷 ${p.image ? 'Replace' : 'Upload'} picture</button>${p.image ? ` <button type="button" class="btn sm" data-act="picdel" data-pn="${esc(p.partNo)}">Remove</button>` : ''}</div>` : ''}</div>
    <div class="grid3">
      <div><div class="muted small">${isStaff() ? 'List price' : 'Your price'}</div><b>${money(isStaff() ? p.listPrice : p.yourPrice)}</b>${!isStaff() && p.discount ? `<div class="muted small">List ${money(p.listPrice)} · −${p.discount}%</div>` : ''}</div>
      <div><div class="muted small">Availability</div>${avail(p)}</div>
      <div><div class="muted small">Unit</div>${esc(p.unit)}</div>
      ${isStaff() ? `<div><div class="muted small">Cost</div><b>${money(p.cost)}</b> <span class="muted small">margin ${p.marginPct}%</span></div><div><div class="muted small">Stock / min.</div>${p.stock} / ${p.minStock}</div><div><div class="muted small">Location · Supplier</div>${esc(p.location)} · ${esc(p.supplier)} (${p.leadDaysSupplier} d)</div>` : ''}
    </div>
    ${p.revisions?.length ? `<h3 style="margin:18px 0 8px">Revisions</h3><table><tr><th>Rev.</th><th>Where this revision is used</th></tr>${p.revisions.map(r => `<tr><td style="white-space:nowrap">${revCell(r)}</td><td class="small">${r.usedIn.length ? usedLinks(r.usedIn) : '<span class="muted">Not used in any parts list (BOM)</span>'}</td></tr>`).join('')}</table>` : ''}
    <h3 style="margin:18px 0 8px">Where used</h3>
    <table><tr><th>Machine</th><th>Assembly</th><th>Pos.</th></tr>${p.whereUsed.map(w => `<tr class="click" data-go="#/catalog/${w.assemblyId}?pos=${w.pos[0]}"><td>${esc(CATALOG.find(m => m.id === w.machineId)?.name)}</td><td>${esc(w.title)} <span class="muted small">${w.number}</span></td><td>${w.pos.join(', ')}</td></tr>`).join('')}</table>
  </div><div class="mf"><button class="btn" data-act="close">Close</button>${has('order.create') ? `<button class="btn pri" data-act="add" data-pn="${p.partNo}">🛒 Add to order</button>` : ''}</div>`);
}

/* ---------------- Search ---------------- */
async function viewSearch(q) {
  $('#gq').value = q;
  const r = q.length >= 2 ? await api('/api/search?q=' + encodeURIComponent(q)) : [];
  $('#view').innerHTML = `<div class="card"><h2>Results for “${esc(q)}” <span class="muted small">${r.length} parts</span></h2>
    ${r.length ? `<table class="srch"><thead><tr><th>Part no.</th><th>Rev.</th><th>Description</th><th>Where used</th><th class="num">${isStaff() ? 'List price' : 'Your price'}</th>${isStaff() ? '<th class="num">Stock</th>' : ''}<th>Availability</th><th></th></tr></thead><tbody>
    ${r.map(searchRows).join('')}</tbody></table>`
      : '<p class="muted">No results. Try a part number, part of a description (e.g. “bearing 6205”, “gearbox”, “nut M10”) or an assembly name.</p>'}</div>`;
}

/* one row per part — or, when the number has revisions, one row per revision (drawing + where that revision is used) */
const usedLinks = list => list.map(w => `<a href="#/catalog/${w.assemblyId}?pos=${w.pos[0]}">${esc(w.title)}${w.rev ? ` <span class="muted">rev ${esc(w.rev)}</span>` : ''} (pos. ${w.pos.join(', ')})</a>`).join('<br>');
function revCell(r) {
  return `<span class="revtag ${r.linked ? '' : 'nl'}">${esc(r.rev)}</span>`
    + (r.drawingId ? ` <a class="small" href="#/catalog/${r.drawingId}">drawing ›</a>` : ' <span class="muted small">no drawing</span>')
    + (r.drawingId && !r.linked ? ' <span class="badge b-warn">not linked</span>' : '');
}
function searchRows(p) {
  const revs = p.revisions || [], n = Math.max(1, revs.length), rs = n > 1 ? ` rowspan="${n}"` : '';
  const fixed = `<td${rs}><a href="#" data-act="part" data-pn="${p.partNo}"><b>${p.partNo}</b></a>${cpBtn(p.partNo)}</td>`;
  const tail = `<td class="num"${rs}>${money(isStaff() ? p.listPrice : p.yourPrice)}</td>${isStaff() ? `<td class="num"${rs}>${p.stock}</td>` : ''}<td${rs}>${avail(p)}</td>
      <td${rs}>${has('order.create') ? `<button class="btn sm pri" data-act="add" data-pn="${p.partNo}">🛒</button>` : ''}</td>`;
  if (!revs.length) return `<tr>${fixed}<td><span class="muted">—</span></td><td>${esc(p.description)}</td><td class="small">${usedLinks(p.whereUsed)}</td>${tail}</tr>`;
  return revs.map((r, k) => `<tr class="${k ? 'revrow' : ''}">${k ? '' : fixed}<td>${revCell(r)}</td>${k ? '' : `<td${rs}>${esc(p.description)}</td>`}
      <td class="small">${r.usedIn.length ? usedLinks(r.usedIn) : '<span class="muted">Not used in any parts list (BOM)</span>'}</td>${k ? '' : tail}</tr>`).join('');
}

/* ---------------- Cart / new order ---------------- */
async function viewCart() {
  const cart = getCart(); const pns = Object.keys(cart);
  const parts = await Promise.all(pns.map(pn => api('/api/parts/' + pn).catch(() => null)));
  const customers = isStaff() ? await api('/api/admin/customers').catch(() => []) : [];
  const lines = parts.filter(Boolean).map(p => ({ p, qty: cart[p.partNo] }));
  const price = p => isStaff() ? p.listPrice : p.yourPrice;
  const total = lines.reduce((s, l) => s + l.qty * price(l.p), 0);
  const myMach = CUSTOMER?.machines || [];
  $('#view').innerHTML = `<div class="grid2"><div class="card"><h2>Current order</h2>
    ${lines.length ? `<table><thead><tr><th>Part no.</th><th>Description</th><th>Availability</th><th class="num">Qty</th><th class="num">Price</th><th class="num">Total</th><th></th></tr></thead><tbody>
    ${lines.map(l => `<tr><td>${l.p.partNo}</td><td>${esc(l.p.description)}</td><td>${avail(l.p)}</td><td class="num"><input type="number" min="1" class="qty" value="${l.qty}" data-cartqty="${l.p.partNo}"></td><td class="num">${money(price(l.p))}</td><td class="num">${money(l.qty * price(l.p))}</td><td><button class="btn sm bad" data-act="cartdel" data-pn="${l.p.partNo}">✕</button></td></tr>`).join('')}
    <tr><td colspan="5" class="num"><b>Net total (excl. VAT and freight)</b></td><td class="num"><b>${money(total)}</b></td><td></td></tr></tbody></table>
    <p class="muted small">${isStaff() ? 'List prices: the customer discount is applied when the order is created.' : 'Prices include your customer discount. Sales will confirm the final price, freight and delivery time in the quotation.'}</p>`
      : '<p class="muted">The order is empty. Find parts in the <a href="#/catalog">catalogue</a>.</p>'}
  </div><div class="card"><h3>Send request</h3><form id="cartform" class="form">
    ${isStaff() ? `<label class="full">Customer<select name="customerId" required><option value="">— choose —</option>${customers.map(c => `<option value="${c.id}">${esc(c.name)} (−${c.discount}%)</option>`).join('')}</select></label>` : ''}
    <label class="full">Machine / serial no.${myMach.length ? `<select name="machineSerial"><option value="">—</option>${myMach.map(m => `<option>${esc(m.serial)}</option>`).join('')}</select>` : '<input name="machineSerial" placeholder="Optional">'}</label>
    <label class="full">Your reference<input name="reference" placeholder="Purchase order no., breakdown…"></label>
    <label class="full">Comments<textarea name="notes" placeholder="Urgency, delivery address…"></textarea></label>
    <button class="btn pri full" ${lines.length ? '' : 'disabled'}>Send order request</button></form></div></div>`;
  $$('[data-cartqty]').forEach(i => i.onchange = () => { const c = getCart(); c[i.dataset.cartqty] = Math.max(1, +i.value || 1); setCart(c); viewCart(); });
  $('#cartform').onsubmit = async e => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    const o = await api('/api/orders', { body: { ...f, lines: lines.map(l => ({ partNo: l.p.partNo, qty: l.qty })) } }).catch(er => toast(er.message));
    if (o) { setCart({}); toast('Request sent: ' + o.number); location.hash = '#/order/' + o.id; }
  };
}

/* ---------------- Order list ---------------- */
async function viewOrders(status, title) {
  const list = await api('/api/orders' + (status ? '?status=' + status : ''));
  const staff = isStaff();
  $('#view').innerHTML = `<div class="card"><div class="toolbar"><h2 class="grow" style="margin:0">${esc(title || (staff ? 'Orders' : 'My orders'))}</h2>
    <select id="stf"><option value="">All statuses</option>${Object.entries(ST).map(([k, v]) => `<option value="${k}" ${status === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></div>
    <table><thead><tr><th>Order</th><th>Date</th>${staff ? '<th>Customer</th>' : ''}<th>Reference</th><th>Status</th><th class="num">Net</th>${staff ? '<th class="num">Margin</th>' : ''}<th>Next step</th></tr></thead><tbody>
    ${list.map(o => `<tr class="click" data-go="#/order/${o.id}"><td><b>${o.number}</b></td><td>${fdate(o.createdAt)}</td>${staff ? `<td>${esc(o.customerName)}</td>` : ''}<td>${esc(o.reference)}</td><td>${badge(o.status)}</td><td class="num">${money(o.totals.net)}</td>${staff ? `<td class="num">${o.totals.net ? Math.round(o.totals.margin / o.totals.net * 100) : 0}%</td>` : ''}<td class="small muted">${nextStep(o)}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">No orders.</td></tr>'}
    </tbody></table></div>`;
  $('#stf').onchange = e => location.hash = '#/orders' + (e.target.value ? '?status=' + e.target.value : '');
}
function nextStep(o) {
  return { request: 'Sales: prepare quotation', quoted: 'Customer: accept quotation', accepted: 'Warehouse: pick', picking: 'Warehouse: ship', shipped: 'Accounting: invoice', invoiced: 'Accounting: record payment', paid: 'Closed', cancelled: '—' }[o.status];
}

/* ---------------- Order details: the full workflow ---------------- */
async function viewOrder(id) {
  const o = await api('/api/orders/' + id);
  const staff = isStaff();
  const editLines = has('orders.manage') && ['request', 'quoted'].includes(o.status);
  const idx = FLOW.indexOf(o.status);
  const steps = o.status === 'cancelled' ? '<div class="badge b-bad">Order cancelled</div>' : `<div class="steps">${FLOW.map((s, i) => `<div class="step ${i < idx ? 'done' : i === idx ? 'cur done' : ''}">${ST[s][0]}</div>`).join('')}</div>`;
  const lineNet = l => l.qty * l.unitPrice * (1 - (l.discount || 0) / 100);
  const rows = o.lines.map((l, i) => `<tr data-i="${i}"><td>${l.partNo}</td><td>${esc(l.description)}</td>
    ${staff ? `<td class="num">${l.stock ?? ''}</td><td>${esc(l.location || '')}</td>` : ''}
    <td class="num">${editLines ? `<input type="number" min="1" class="qty" data-f="qty" value="${l.qty}">` : l.qty}</td>
    <td class="num">${editLines ? `<input type="number" step="0.01" min="0" style="width:100px" data-f="unitPrice" value="${l.unitPrice}">` : money(l.unitPrice)}</td>
    <td class="num">${editLines ? `<input type="number" min="0" max="100" class="qty" data-f="discount" value="${l.discount}">` : (l.discount || 0) + '%'}</td>
    <td class="num">${money(lineNet(l))}</td>
    ${staff ? `<td class="num">${money(l.qty * l.unitCost)}</td><td class="num">${lineNet(l) ? Math.round((lineNet(l) - l.qty * l.unitCost) / lineNet(l) * 100) : 0}%</td>` : ''}
    ${editLines ? `<td><button class="btn sm bad" data-act="ldel" data-i="${i}">✕</button></td>` : ''}</tr>`).join('');
  const t = o.totals, freight = o.shipping?.freightPrice ?? o.freightQuote;
  const act = actionsFor(o);
  $('#view').innerHTML = `<div class="card"><div class="toolbar"><h2 class="grow" style="margin:0">${o.number} ${badge(o.status)}</h2>
      <a class="btn noprint" href="#/orders">← Orders</a><button class="btn noprint" data-act="print">🖨 ${o.invoice ? 'Print invoice' : 'Print'}</button></div>
    ${steps}
    <div class="grid3 small"><div><span class="muted">Customer</span><br><b>${esc(o.customerName)}</b>${o.customer ? `<br>VAT ${esc(o.customer.vatNo)} · discount ${o.customer.discount}%<br>${esc(o.customer.address)}` : ''}</div>
      <div><span class="muted">Reference · Machine</span><br>${esc(o.reference) || '—'} · ${esc(o.machineSerial) || '—'}<br><span class="muted">Created</span> ${fdt(o.createdAt)} by ${esc(o.createdByName)}${o.validUntil ? `<br><span class="muted">Quotation valid until</span> ${fdate(o.validUntil)}` : ''}</div>
      <div>${o.shipping ? `<span class="muted">Shipment</span><br>${esc(o.shipping.carrier)} · ${esc(o.shipping.tracking)}` : ''}${o.invoice ? `<br><span class="muted">Invoice</span> <b>${o.invoice.number}</b> · ${fdate(o.invoice.date)}<br>Due ${fdate(o.invoice.dueDate)} · ${o.invoice.paidAt ? `<span class="badge b-ok">Paid ${fdate(o.invoice.paidAt)}</span>` : '<span class="badge b-warn">Awaiting payment</span>'}` : ''}</div></div>
  </div>
  <div class="grid2"><div class="card"><h3>Lines</h3>
    <table id="lines"><thead><tr><th>Part no.</th><th>Description</th>${staff ? '<th class="num">Stock</th><th>Location</th>' : ''}<th class="num">Qty</th><th class="num">Price</th><th class="num">Disc.</th><th class="num">Net</th>${staff ? '<th class="num">Cost</th><th class="num">Margin</th>' : ''}${editLines ? '<th></th>' : ''}</tr></thead><tbody>${rows}</tbody></table>
    ${editLines ? `<div class="toolbar" style="margin-top:10px"><input id="addpn" placeholder="Add part no." style="width:180px"><button class="btn sm" data-act="ladd">+ Add line</button>
      <span class="grow"></span><label class="small muted">Freight charged <input id="frp" type="number" min="0" step="1" style="width:100px" value="${o.freightQuote ?? 250}"></label></div>` : ''}
    <table style="margin-top:10px;max-width:400px;margin-left:auto">
      <tr><td>Parts subtotal</td><td class="num">${money(o.lines.reduce((s, l) => s + lineNet(l), 0))}</td></tr>
      ${freight != null ? `<tr><td>Freight</td><td class="num">${money(freight)}</td></tr>` : ''}
      <tr><td><b>Net</b></td><td class="num"><b>${money(t.net)}</b></td></tr><tr><td>VAT ${SETTINGS.vatRate}%</td><td class="num">${money(t.vat)}</td></tr><tr><td><b>Total</b></td><td class="num"><b>${money(t.gross)}</b></td></tr>
      ${staff ? `<tr><td class="muted">Total cost (parts + freight)</td><td class="num muted">${money(t.cost)}</td></tr><tr><td class="muted">Gross margin</td><td class="num"><b>${money(t.margin)}</b> (${t.net ? Math.round(t.margin / t.net * 100) : 0}%)</td></tr>` : ''}
    </table></div>
    <div><div class="card noprint"><h3>Actions</h3>${act || '<p class="muted small">Nothing for your role to do at this stage.</p>'}</div>
      <div class="card noprint"><h3>History and messages</h3><div class="hist">${o.history.map(h => `<div>${badge(h.status)} <span class="muted small">${fdt(h.at)} · ${esc(h.byName)}</span>${h.note ? `<br>${esc(h.note)}` : ''}</div>`).join('')}</div>
        <textarea id="note" placeholder="Write a message…" style="margin-top:10px"></textarea><button class="btn sm" data-act="note">Send message</button></div></div></div>`;
  const doAct = async (action, extra = {}) => {
    const r = await api(`/api/orders/${o.id}/action`, { body: { action, note: $('#anote')?.value || '', ...extra } }).catch(e => toast(e.message));
    if (r) { toast('Done: ' + (ST[r.status]?.[0] || action)); viewOrder(o.id); }
  };
  const readLines = () => $$('#lines tbody tr').map((tr, i) => ({ partNo: o.lines[i].partNo, qty: +$('[data-f=qty]', tr).value, unitPrice: +$('[data-f=unitPrice]', tr).value, discount: +$('[data-f=discount]', tr).value }));
  $('#view').onclick = async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const a = b.dataset.act;
    if (a === 'note') { const n = $('#note').value.trim(); if (n) doAct('note', { note: n }); }
    if (a === 'quote') doAct('quote', { lines: readLines(), freightPrice: +$('#frp').value });
    if (a === 'ldel') { const ls = readLines(); ls.splice(+b.dataset.i, 1); if (!ls.length) return toast('An order needs at least one line'); doAct('quote', { lines: ls, freightPrice: +$('#frp').value, note: 'Line removed' }); }
    if (a === 'ladd') { const pn = $('#addpn').value.trim(); const p = await api('/api/parts/' + pn).catch(() => null); if (!p) return toast('Unknown part ' + pn); const ls = readLines(); ls.push({ partNo: p.partNo, qty: 1, unitPrice: p.listPrice, discount: o.customer?.discount || 0 }); doAct('quote', { lines: ls, freightPrice: +$('#frp').value, note: 'Line added: ' + p.partNo }); }
    if (['accept', 'reject', 'cancel', 'pick', 'invoice', 'paid'].includes(a)) { if (['reject', 'cancel'].includes(a) && !confirm('Are you sure?')) return; doAct(a); }
    if (a === 'ship') doAct('ship', { carrier: $('#carrier').value, tracking: $('#tracking').value, freightCost: +$('#fcost').value });
  };
}
function actionsFor(o) {
  const note = '<textarea id="anote" placeholder="Note (optional)"></textarea>';
  const r = ME.isCustomer ? 'customer' : 'staff', s = o.status, A = [];
  if (has('orders.manage') && ['request', 'quoted'].includes(s)) A.push(`<p class="small muted">Check quantities, prices and discounts (cost and margin are shown), add freight and send the quotation to the customer.</p>${note}<button class="btn pri wide" data-act="quote">${s === 'quoted' ? 'Update quotation' : 'Send quotation to customer'}</button>`);
  if (s === 'quoted' && (r === 'customer' || has('orders.manage'))) A.push(`${r === 'customer' ? note : ''}<button class="btn ok wide" data-act="accept" style="margin-top:8px">✔ ${r === 'customer' ? 'Accept quotation and confirm order' : 'Accept on behalf of customer'}</button>${r === 'customer' ? '<button class="btn bad wide" data-act="reject" style="margin-top:6px">Reject</button>' : ''}`);
  if (has('orders.manage') && ['request', 'quoted', 'accepted'].includes(s)) A.push('<button class="btn bad wide" data-act="cancel" style="margin-top:6px">Cancel order</button>');
  if (has('warehouse') && s === 'accepted') A.push(`<p class="small muted">Pick list: see the Stock and Location columns.</p>${note}<button class="btn pri wide" data-act="pick">Start picking</button>`);
  if (has('warehouse') && s === 'picking') A.push(`<div class="form"><label>Carrier<select id="carrier"><option>DHL</option><option>GLS</option><option>PostNord</option><option>Customer pick-up</option></select></label><label>Tracking no.<input id="tracking"></label><label class="full">Actual freight cost<input id="fcost" type="number" min="0" value="0"></label></div>${note}<button class="btn pri wide" data-act="ship" style="margin-top:8px">📦 Mark as shipped (deducts stock)</button>`);
  if (has('accounting') && s === 'shipped') A.push(`<p class="small muted">Creates the invoice with ${SETTINGS.vatRate}% VAT, due in ${SETTINGS.paymentDays} days. Cost and margin are recorded.</p>${note}<button class="btn pri wide" data-act="invoice">🧾 Create invoice</button>`);
  if (has('accounting') && s === 'invoiced') A.push(`${note}<button class="btn ok wide" data-act="paid">💰 Record payment received</button>`);
  return A.join('');
}

/* ---------------- Accounting ---------------- */
async function viewAccounting() {
  const d = await api('/api/accounting'); const k = d.kpi;
  const max = Math.max(1, ...d.byMonth.map(m => m.net));
  $('#view').innerHTML = `<div class="kpis">
    <div class="kpi"><div class="l">Invoiced (net)</div><div class="v">${money(k.net)}</div></div>
    <div class="kpi"><div class="l">Cost of sales</div><div class="v">${money(k.cost)}</div></div>
    <div class="kpi"><div class="l">Gross margin</div><div class="v" style="color:var(--ok)">${money(k.margin)}</div><div class="muted small">${k.net ? Math.round(k.margin / k.net * 100) : 0}% of net</div></div>
    <div class="kpi"><div class="l">Receivables (incl. VAT)</div><div class="v" style="color:var(--warn)">${money(k.receivable)}</div></div>
    <div class="kpi"><div class="l">Inventory value (at cost)</div><div class="v">${money(k.stockValue)}</div></div></div>
  <div class="grid2"><div class="card"><div class="toolbar"><h3 class="grow" style="margin:0">Invoices</h3><button class="btn" data-act="expcsv">⬇ Export CSV for accounting</button></div>
    <table><thead><tr><th>Invoice</th><th>Date</th><th>Order</th><th>Customer</th><th class="num">Net</th><th class="num">VAT</th><th class="num">Cost</th><th class="num">Margin</th><th>Status</th></tr></thead><tbody>
    ${d.invoices.map(i => `<tr class="click" data-go="#/order/${i.orderId}"><td><b>${i.number}</b></td><td>${fdate(i.date)}</td><td>${i.order}</td><td>${esc(i.customer)}</td><td class="num">${money(i.net)}</td><td class="num">${money(i.vat)}</td><td class="num">${money(i.cost)}</td><td class="num">${money(i.margin)}</td><td>${i.paidAt ? '<span class="badge b-ok">Paid</span>' : new Date(i.dueDate) < new Date() ? '<span class="badge b-bad">Overdue</span>' : '<span class="badge b-warn">Open</span>'}</td></tr>`).join('') || '<tr><td colspan="9" class="muted">No invoices.</td></tr>'}</tbody></table></div>
  <div><div class="card"><h3>Sales by month</h3><div class="bars">${d.byMonth.map(m => `<div class="b"><span>${Math.round(m.net / 1000)}k</span><div style="height:${m.net / max * 110}px;background:var(--pri)"></div><span>${m.month.slice(2)}</span></div>`).join('')}</div></div>
    <div class="card"><h3>Orders in progress (not invoiced yet)</h3><table>${d.pipeline.map(p => `<tr class="click" data-go="#/orders?status=${p.status}"><td>${badge(p.status)}</td><td class="num">${p.count}</td><td class="num">${money(p.net)}</td></tr>`).join('') || '<tr><td class="muted">Nothing pending.</td></tr>'}</table></div></div></div>`;
}

/* ---------------- Administration ---------------- */
async function viewAdmin(tab) {
  const tabs = adminTabs();
  tab = adminTabsAll().some(t => t[0] === tab) ? tab : tabs[0][0];   // a hidden page still opens from a link
  const head = `<div class="tabs">${tabs.map(t => `<a href="#/admin/${t[0]}" class="${t[0] === tab ? 'active' : ''}">${t[1]}</a>`).join('')}</div>`;
  return { pdfkeys: adminPdfConfigurator, datasheet: adminDataSheet, fdesign: adminForsideDesign, atools: adminToolsPage, publish: adminPublish, parts: adminParts, customers: adminCustomers, users: adminUsers, drawings: adminDrawings, dlist: adminDrawingList, plist: adminPictureList, cpdf: adminCatalogPdf, designer: adminDesigner, errors: adminErrorCheck, ipdf: adminInteractivePdf, photos: adminPhotoEditor, upload: adminUpload, import: adminImport, trash: adminTrash, export: adminExport, roles: adminRoles, forside: adminForside, top: adminTopLevel, bomed: adminBomEditor, revlog: adminRevLog }[tab](head);
}
async function adminParts(head) {
  const parts = await api('/api/admin/parts');
  const edit = has('admin.parts.edit');
  const render = q => parts.filter(p => !q || (p.partNo + ' ' + p.description + ' ' + p.location).toLowerCase().includes(q)).map(p => `<tr class="${edit ? 'click' : ''}" data-pn="${p.partNo}"><td><b>${p.partNo}</b></td><td>${esc(p.description)}</td><td class="num">${money(p.cost)}</td><td class="num">${money(p.listPrice)}</td><td class="num">${p.listPrice ? Math.round((p.listPrice - p.cost) / p.listPrice * 100) : 0}%</td><td class="num">${p.stock <= p.minStock ? `<span class="badge ${p.stock ? 'b-warn' : 'b-bad'}">${p.stock}</span>` : p.stock}</td><td class="num">${p.minStock}</td><td>${esc(p.location)}</td><td>${esc(p.supplier)}</td><td class="num">${p.usedIn}</td></tr>`).join('');
  $('#view').innerHTML = `<div class="card">${head}<div class="toolbar"><input id="pq" class="grow" placeholder="Filter…"><button class="btn" data-act="pexp">⬇ Export CSV</button>${window.LocalAPI ? '<button class="btn bad" data-act="resetdemo">↺ Reset demo data</button>' : ''}${edit ? '<label class="btn">⬆ Import CSV<input type="file" id="pimp" accept=".csv" hidden></label><button class="btn pri" data-act="pnew">+ New part</button>' : ''}</div>
    <p class="muted small">CSV (separator ; or ,): partNo; description; cost; listPrice; stock; minStock; location; supplier; leadDays — this is how prices and costs are loaded from the ERP or Excel. Prices shown in this demo are fictitious.</p>
    <div style="max-height:65vh;overflow:auto"><table><thead><tr><th>Part no.</th><th>Description</th><th class="num">Cost</th><th class="num">List price</th><th class="num">Margin</th><th class="num">Stock</th><th class="num">Min.</th><th>Location</th><th>Supplier</th><th class="num">Assemblies</th></tr></thead><tbody id="ptb">${render('')}</tbody></table></div></div>`;
  $('#pq').oninput = e => $('#ptb').innerHTML = render(e.target.value.toLowerCase());
  const form = p => modal(`<form><div class="mh">${p ? 'Edit ' + p.partNo : 'New part'}</div><div class="mb form">
    <label>Part no.<input name="partNo" value="${esc(p?.partNo)}" ${p ? 'readonly' : 'required'}></label><label>Location<input name="location" value="${esc(p?.location)}"></label>
    <label class="full">Description<input name="description" value="${esc(p?.description)}" required></label>
    <label>Cost<input name="cost" type="number" step="0.01" value="${p?.cost ?? 0}"></label><label>List price<input name="listPrice" type="number" step="0.01" value="${p?.listPrice ?? 0}"></label>
    <label>Stock<input name="stock" type="number" value="${p?.stock ?? 0}"></label><label>Minimum stock<input name="minStock" type="number" value="${p?.minStock ?? 0}"></label>
    <label>Supplier<input name="supplier" value="${esc(p?.supplier)}"></label><label>Supplier lead time (days)<input name="leadDays" type="number" value="${p?.leadDays ?? 10}"></label>
  </div><div class="mf"><button type="button" class="btn" data-act="close">Cancel</button><button class="btn pri">Save</button></div></form>`, async f => { await api('/api/admin/parts', { body: f }); toast('Saved'); adminParts(head); });
  $('#view').onclick = e => {
    const b = e.target.closest('[data-act]'); const tr = e.target.closest('tr[data-pn]');
    if (b?.dataset.act === 'pnew') form(null);
    else if (b?.dataset.act === 'pexp') download('parts.csv', '﻿' + [['partNo', 'description', 'cost', 'listPrice', 'stock', 'minStock', 'location', 'supplier', 'leadDays'].join(';'), ...parts.map(p => [p.partNo, p.description, p.cost, p.listPrice, p.stock, p.minStock, p.location, p.supplier, p.leadDays].map(v => /[;"]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v).join(';'))].join('\r\n'));
    else if (tr && edit) form(parts.find(p => p.partNo === tr.dataset.pn));
  };
  if ($('#pimp')) $('#pimp').onchange = async e => { const t = await e.target.files[0].text(); const r = await api('/api/admin/parts/import', { body: { csv: t } }).catch(er => toast(er.message)); if (r) { toast(`${r.created} created, ${r.updated} updated`); adminParts(head); } };
}
async function adminCustomers(head) {
  const cs = await api('/api/admin/customers');
  const edit = has('admin.customers.edit');
  $('#view').innerHTML = `<div class="card">${head}<div class="toolbar"><span class="grow"></span>${edit ? '<button class="btn pri" data-act="cnew">+ New customer</button>' : ''}</div>
    <table><thead><tr><th>ID</th><th>Name</th><th>VAT no.</th><th>Country</th><th>Email</th><th class="num">Discount</th><th>Machines</th></tr></thead><tbody>
    ${cs.map(c => `<tr class="${edit ? 'click' : ''}" data-cid="${c.id}"><td>${c.id}</td><td><b>${esc(c.name)}</b></td><td>${esc(c.vatNo)}</td><td>${esc(c.country)}</td><td>${esc(c.email)}</td><td class="num">${c.discount}%</td><td class="small">${c.machines.map(m => esc(m.machineId + ' · ' + m.serial)).join('<br>')}</td></tr>`).join('')}</tbody></table></div>`;
  const form = c => modal(`<form><div class="mh">${c ? 'Edit customer' : 'New customer'}</div><div class="mb form"><input type="hidden" name="id" value="${esc(c?.id)}">
    <label class="full">Name<input name="name" value="${esc(c?.name)}" required></label><label>VAT no.<input name="vatNo" value="${esc(c?.vatNo)}"></label><label>Country<input name="country" value="${esc(c?.country)}"></label>
    <label class="full">Address<input name="address" value="${esc(c?.address)}"></label><label>Email<input name="email" value="${esc(c?.email)}"></label><label>Discount %<input name="discount" type="number" value="${c?.discount ?? 0}"></label>
    <label class="full">Machines (one per line: MODEL;serial no.)<textarea name="machines">${esc((c?.machines || []).map(m => m.machineId + ';' + m.serial).join('\n'))}</textarea></label>
  </div><div class="mf"><button type="button" class="btn" data-act="close">Cancel</button><button class="btn pri">Save</button></div></form>`, async f => {
    f.machines = f.machines.split('\n').map(l => l.split(';')).filter(x => x[0].trim()).map(([m, s]) => ({ machineId: m.trim(), serial: (s || '').trim() }));
    await api('/api/admin/customers', { body: f }); toast('Saved'); adminCustomers(head);
  });
  $('#view').onclick = e => { if (!edit) return; if (e.target.closest('[data-act=cnew]')) form(null); const tr = e.target.closest('tr[data-cid]'); if (tr) form(cs.find(c => c.id === tr.dataset.cid)); };
}
/* adminUsers: see USERS AND ACCOUNT TYPES below *//* drawing picker used by the editors: aligned columns (number · rev · title), product tops first */
function asmPicker(list, sel, id = 'asel') {
  const nb = '\u00a0', pad = (t, n) => String(t).padEnd(n, nb).replace(/ /g, nb);
  const w = Math.max(10, ...list.map(d => String(d.number).length));
  const opt = d => `<option value="${d.id}" ${d.id === sel ? 'selected' : ''}>${esc(pad(d.number, w + 2) + pad(d.rev, 5) + d.title)}</option>`;
  const tops = list.filter(d => d.overview), linked = list.filter(d => !d.overview && d.linked), loose = list.filter(d => !d.overview && !d.linked);
  const prod = d => (CATALOG.find(m => m.overviewId === d.id) || {}).name;
  return `<select id="${id}" class="asmpick">
    ${tops.length ? `<optgroup label="★ Top level (product)">${tops.map(d => opt({ ...d, title: d.title + (prod(d) ? '  — ' + prod(d) : '') })).join('')}</optgroup>` : ''}
    ${linked.length ? `<optgroup label="Assemblies">${linked.map(opt).join('')}</optgroup>` : ''}
    ${loose.length ? `<optgroup label="Not linked drawings">${loose.map(opt).join('')}</optgroup>` : ''}</select>`;
}
/* revision choice for a BOM line: auto (newest) or one of the existing revisions of that number */
function revSelect(partNo, cur, drawings, attrs) {
  const revs = drawings.filter(d => d.number === partNo).map(d => d.rev);
  if (!revs.length && !cur) return '<span class="muted">—</span>';
  const newest = revs.slice().sort((x, y) => String(y).localeCompare(String(x), 'en', { numeric: true }))[0];
  const all = [...new Set([...revs, ...(cur ? [cur] : [])])].sort((x, y) => String(x).localeCompare(String(y), 'en', { numeric: true }));
  return `<select ${attrs}><option value="" ${!cur ? 'selected' : ''}>${newest ? `auto (${esc(newest)})` : '—'}</option>${all.map(r => `<option value="${esc(r)}" ${r === cur ? 'selected' : ''}>${esc(r)}${revs.includes(r) ? '' : ' (no drawing)'}</option>`).join('')}</select>`;
}
async function adminDrawings(head) {
  const drawings = await api('/api/admin/drawings');
  const all = drawings;
  const sel = sessionStorage.getItem('editAsm') || all[0].id;
  const a = await api('/api/assemblies/' + sel);
  const si = Math.min(+sessionStorage.getItem('editSheet') || 0, Math.max(0, (a.sheets || []).length - 1));
  const sheet = a.sheets?.[si];
  let curPos = a.items[0]?.pos; let hs = JSON.parse(JSON.stringify(sheet?.hotspots || [])); const lineRevs = {};
  let sels = new Set(), area = false, zone = null, ocr = null; let crop = sheet?.crop ? JSON.parse(JSON.stringify(sheet.crop)) : null; const undo = [], snap = () => JSON.stringify({ hs, crop }), back = t => { ({ hs, crop } = JSON.parse(t)); }, saved = snap(), plain = () => hs.map(({ pos, x, y }) => ({ pos, x, y }));
  const change = fn => { undo.push(snap()); if (undo.length > 100) undo.shift(); fn(); paint(); };
  const only = i => { sels = new Set(i < 0 ? [] : [i]); };
  $('#view').innerHTML = `<div class="card">${head}<div class="toolbar">${asmPicker(all, sel)}
    ${(a.sheets || []).length > 1 ? `<select id="ssel">${a.sheets.map((s, i) => `<option value="${i}" ${i === si ? 'selected' : ''}>Sheet ${i + 1} (${s.hotspots.length} balloons)</option>`).join('')}</select>` : ''}
    ${sheet ? '<button type="button" class="btn" id="chgdrw" title="Put another drawing in place of this one; you choose whether the balloons stay">⇄ Change drawing…</button>' : ''}<label class="btn">🖼 Add sheet to this revision<input type="file" id="aimg" accept="image/png,image/jpeg,image/webp,application/pdf,.pdf" hidden></label><button type="button" class="btn" id="newrev">📄 New revision…</button></div>
    <div class="toolbar">${sheet ? '<button type="button" class="btn ocrbtn" id="ocrgo" title="Reads the numbers printed on the drawing and puts the balloons of the parts list on them. No AI; nothing leaves this computer.">🔎 OCR recognition</button>' : ''}<button type="button" class="btn" id="areab" title="Select balloons with a rectangle and move them together">⬚ Select area</button><button type="button" class="btn" id="selall" title="Ctrl+A">Select all</button><span class="small muted" id="selinfo"></span><span class="grow"></span><button type="button" class="btn" data-act="hdel" title="Delete the selected balloons (Delete key)">🗑 Delete balloon</button><button type="button" class="btn" data-act="hundo" title="Undo (Ctrl+Z)">↶ Undo</button><button type="button" class="btn" data-act="hdiscard">Discard changes</button><button class="btn pri" data-act="hsave">Save balloons + revisions</button></div>
    ${sheet ? `<div class="toolbar cropbar"><label title="Cuts the drawing for the Catalog PDF: the object fills the page. The drawing itself is not changed."><input type="checkbox" id="cropon"> <b>Crop</b></label>
      <label title="Distance between the red and the blue rectangle. The blue rectangle is the page. (Long side of the drawing = 297 mm)">Frame <input type="number" id="cropmm" min="0" max="100" step="1" value="${crop?.mm ?? cropStd()}"> mm</label><button type="button" class="btn sm" id="cropdef"></button>
      <button type="button" class="btn" id="cropreset" title="Removes the crop: the whole drawing again">↺ Reset to original</button>
      <label id="cropcl" title="Title block, drawing number and tables inside the red rectangle are left white"><input type="checkbox" id="cropclean"> Hide title block and parts list</label><span class="small muted" id="cropinfo"></span></div>` : ''}
    <div id="ocrbox"></div>
    <div class="grid2"><div class="draw" id="draw" style="height:62vh;border:1px solid var(--line);border-radius:8px"></div>
    <div style="max-height:62vh;overflow:auto"><table><thead><tr><th>Pos.</th><th>Part</th><th title="Revision of the referenced part / assembly drawing. A line links to a sub-assembly only when number + revision match.">Rev.</th><th>Balloon</th></tr></thead><tbody id="hpl"></tbody></table></div></div>
    <p class="muted small"><b>OCR recognition</b> reads the numbers printed on the drawing and places the balloons; you correct the rest. Pick a line in the list and click on the drawing to add a balloon (a line can have several — hold Shift to add more without jumping to the next line). Click a balloon to select it, drag to move it, Delete key or 🗑 to remove it, ✖ in the list removes all balloons of that line. Nothing is stored until you press Save. For new assemblies, export the exploded view from Inventor/AutoCAD as an image and upload it here.</p></div>`;
  const paint = () => {
    if (sheet) drawSheet($('#draw'), { ...sheet, hotspots: hs }, { asmPos: new Set(a.items.filter(i => i.subAssembly).map(i => i.pos)), editMode: {
      sels, area, zone, crop: crop?.on && toolOn('crop') ? crop : null, setCrop: n => change(() => { Object.assign(crop, n); }), setZone: (x, y) => { zone = { x, y, w: 1 - x, h: 1 - y, own: true }; paint(); },
      add: (x, y, stay) => { if (curPos == null) return; change(() => { hs.push({ pos: curPos, x, y }); only(hs.length - 1); if (!stay) { const i = a.items.findIndex(i => i.pos === curPos); curPos = a.items[i + 1]?.pos ?? curPos; } }); },
      select: (ids, more, isArea) => {
        if (!more) sels = new Set(ids); else for (const i of ids) sels.has(i) && !isArea ? sels.delete(i) : sels.add(i);
        if (ids.length === 1) curPos = hs[ids[0]].pos; paint(); $(`#hpl tr[data-hpos="${curPos}"]`)?.scrollIntoView({ block: 'nearest' }); },
      move: (ids, dx, dy) => change(() => { for (const i of ids) { const h = hs[i]; h.x = +(h.x + dx).toFixed(4); h.y = +(h.y + dy).toFixed(4); if (ids.length === 1) delete h.st; } if (!ids.every(i => sels.has(i))) sels = new Set(ids); if (ids.length === 1) curPos = hs[ids[0]].pos; })
    } });
    else $('#draw').innerHTML = '<p class="muted" style="padding:20px">No drawing yet — upload one.</p>';
    $('#hpl').innerHTML = a.items.map(i => `<tr class="click ${i.pos === curPos ? 'pick' : ''}" data-hpos="${i.pos}"><td><b>${i.pos}</b></td><td class="small">${esc(i.partNo)} ${esc(i.part?.description)}${i.subAssembly ? ' <span class="badge b-asm">📂 linked</span>' : ''}</td><td>${revSelect(i.partNo, lineRevs[i.pos] ?? i.rev ?? '', drawings, `class="lrev" data-pos="${i.pos}"`)}</td><td class="nowrap">${(n => n ? `<b title="${n} balloon${n > 1 ? 's' : ''}">●${n > 1 ? n : ''}</b> <button type="button" class="lnk hclr" data-clr="${i.pos}" title="Remove all balloons of this line">✖</button>` : '<span class="badge b-warn">missing</span>')(hs.filter(h => h.pos === i.pos).length)}</td></tr>`).join('');
    highlight(curPos);
    if (sheet) {
      const on = !!crop?.on, m = $('#cropmm'); $('#cropon').checked = on; if (document.activeElement !== m) m.value = crop?.mm ?? m.value; cropDefBtn(); $('#cropreset').disabled = !crop; $('#cropcl').hidden = !on || !crop.hide.length; $('#cropclean').checked = !!crop?.clean;
      $('#cropinfo').textContent = on ? 'Drag the red sides or corners. Blue = the page in the Catalog PDF.' : '';
    }
    const dirty = snap() !== saved; $('[data-act=hdel]').disabled = !sels.size; $('[data-act=hdel]').textContent = sels.size > 1 ? `🗑 Delete ${sels.size} balloons` : '🗑 Delete balloon'; $('#selinfo').textContent = sels.size > 1 ? `${sels.size} selected — drag one to move all` : ''; $('#areab').classList.toggle('pri', area); ocrPanel(); $('[data-act=hundo]').disabled = !undo.length; $('[data-act=hdiscard]').disabled = !dirty;
    $('[data-act=hsave]').textContent = dirty ? 'Save balloons + revisions •' : 'Save balloons + revisions';
  };
  const delSel = () => { if (!sels.size) return; change(() => { hs = hs.filter((_, i) => !sels.has(i)); only(-1); }); };
  /* ---- OCR recognition ---- */
  const ocrPanel = () => {
    const n = { check: 0, place: 0 }; for (const h of hs) if (h.st) n[h.st]++;
    $('#ocrbox').innerHTML = !ocr ? '' : `<div class="ocrres"><b>OCR recognition</b> <span class="od ok"></span>${ocr.sure} read${n.check ? ` <span class="od check"></span>${n.check} to check` : ''}${n.place ? ` <span class="od place"></span>${n.place} not found — waiting on the paper, drag them: <b>${[...new Set(hs.filter(h => h.st === 'place').map(h => h.pos))].join(', ')}</b>` : ''}
      ${ocr.other.length ? `<span class="muted small">Printed on the drawing but not in the parts list: ${ocr.other.join(', ')}</span>` : ''}<span class="grow"></span>${n.check + n.place ? '<button type="button" class="btn sm" data-o="next">Next to check ›</button>' : ''}<button type="button" class="btn sm" data-o="again" title="The grey area stays free of balloons. Drag its blue corner, then read again.">↻ Read again</button><button type="button" class="btn sm" data-o="hide">✕</button></div>`;
  };
  const ocrGo = async replace => {
    const box = document.createElement('div'); box.id = 'pdfprog'; box.innerHTML = '<div><b>OCR recognition</b><div class="muted small"></div></div>'; document.body.appendChild(box);
    try {
      const positions = [...new Set(a.items.map(i => +i.pos).filter(p => p > 0))], r = await ocrRun(sheet, positions, zone?.own ? zone : undefined, t => { $('.small', box).textContent = t; });
      if (!$('#ocrbox')) return; const have = new Set(replace ? [] : hs.map(h => h.pos)), keep = replace ? [] : hs.map(h => ({ ...h }));
      const add = r.found.filter(f => !have.has(f.pos)).map(f => ({ pos: f.pos, x: +f.x.toFixed(4), y: +f.y.toFixed(4), ...(f.sure ? {} : { st: 'check' }) })), all = [...keep, ...add], got = new Set(all.map(h => h.pos)), miss = positions.filter(p => !got.has(p)).sort((x, y) => x - y);
      const spots = BalloonOcr.parking(r.im.g, r.im.W, r.im.H, miss.length, all, r.zone); miss.forEach((p, i) => { if (spots[i]) all.push({ pos: p, x: +spots[i].x.toFixed(4), y: +spots[i].y.toFixed(4), st: 'place' }); });
      ocr = { sure: add.filter(h => !h.st).length, other: r.other, replace }; zone = { ...r.zone, own: zone?.own }; change(() => { hs = all; only(-1); });
    } catch (er) { toast('OCR failed: ' + (er.message || er)); console.error(er); } finally { box.remove(); }
  };
  const ocrAsk = () => {
    if (!a.items.length) return toast('This assembly has no parts list yet');
    if (!hs.length) return ocrGo(true);
    modal(`<form><div class="mh">OCR recognition</div><div class="mb"><p>This drawing already has ${hs.length} balloons. Nothing is stored until you press Save, and Undo brings everything back.</p></div><div class="mf"><button type="button" class="btn" data-act="close">Cancel</button><button type="button" class="btn" id="oadd">Only add the missing numbers</button><button type="button" class="btn pri" id="orep">Start again: replace all</button></div></form>`);
    $('#oadd').onclick = () => { $('#modal').close(); ocrGo(false); }; $('#orep').onclick = () => { $('#modal').close(); ocrGo(true); };
  };
  const ocrNext = () => { const l = hs.map((h, i) => h.st ? i : -1).filter(i => i >= 0); if (!l.length) return; const at = l.find(i => i > Math.max(-1, ...sels)) ?? l[0], H = 1000 * (sheet.h / sheet.w), d = $('#draw'); curPos = hs[at].pos; only(at); d._vb = [hs[at].x * 1000 - 200, hs[at].y * H - 200 * H / 1000, 400, 400 * H / 1000]; paint(); };
  const changeDrawing = async () => {
    const f = (await pickFiles())[0]; if (!f) return; let p; try { p = await drawingFile(f); } catch (er) { return toast(er.message); } if (!p) return;
    modal(`<form><div class="mh">Change drawing</div><div class="mb"><p>The new drawing replaces sheet ${si + 1} of ${esc(a.number)}. What happens to the ${hs.length} balloons?</p></div><div class="mf"><button type="button" class="btn" data-act="close">Cancel</button><button type="button" class="btn" id="cdel">Remove the balloons</button><button type="button" class="btn pri" id="ckeep">Keep them in the same place</button></div></form>`);
    const go = async keep => { $('#modal').close(); try { await api('/api/admin/assemblies/' + a.id, { body: { ...p, replaceSheet: si, sheet: si, hotspots: keep ? plain() : [] } }); CATALOG = await api('/api/catalog'); toast('Drawing changed'); adminDrawings(head); } catch (er) { toast(er.message); } };
    $('#cdel').onclick = () => go(false); $('#ckeep').onclick = () => go(true);
  };
  const doUndo = () => { if (!undo.length) return; const was = crop?.on; back(undo.pop()); if (was !== crop?.on) $('#draw')._vb = null; only(-1); paint(); };
  /* ---- crop for the Catalog PDF ---- */
  const cropDefBtn = () => { const b = $('#cropdef'); if (!b) return; const v = parseFloat($('#cropmm').value), is = v === cropStd(); b.disabled = is || !(v >= 0 && v <= 100); b.textContent = is ? '★ Default' : '☆ Save as default'; b.title = is ? 'New crops start with this frame' : `New crops start with this frame (now ${cropStd()} mm). Crops that are already made do not change.`; };
  const cropOn = async on => {
    if (!on) { $('#draw')._vb = null; return change(() => { crop.on = false; }); }
    const mm = Math.min(100, Math.max(0, +($('#cropmm').value || cropStd())));
    if (crop) { $('#draw')._vb = null; return change(() => { crop.on = true; crop.mm = mm; }); }   // the rectangle as it was left
    try {
      const im = await sheetGray(sheet, 1700), r = BalloonOcr.autoCrop(im.g, im.W, im.H, { marks: hs.filter(h => h.st !== 'place') }); if (!$('#cropon')) return;
      if (!r) toast('No object found on the drawing: set the red rectangle with the mouse');
      $('#draw')._vb = null; change(() => { crop = CatalogDesign.cropClean({ ...(r || { x: 0.1, y: 0.1, w: 0.8, h: 0.8 }), on: true, mm, clean: true }); });
    } catch (er) { toast(er.message); paint(); }
  };
  if (sheet) {
    $('#cropon').onchange = e => { e.target.blur(); cropOn(e.target.checked); };
    $('#cropclean').onchange = e => { e.target.blur(); const v = e.target.checked; change(() => { crop.clean = v; }); };
    $('#cropdef').onclick = async () => { const mm = parseFloat($('#cropmm').value); try { SETTINGS.cropMm = (await api('/api/admin/crop-default', { body: { mm } })).mm; cropDefBtn(); toast(`${SETTINGS.cropMm} mm is now the default frame`); } catch (er) { toast(er.message); } };
    $('#cropmm').oninput = e => { cropDefBtn(); const v = parseFloat(e.target.value); if (!crop || !(v >= 0)) return; const mm = Math.min(100, v); if (mm !== crop.mm) { $('#draw')._vb = null; change(() => { crop.mm = mm; }); } };
    $('#cropmm').onblur = e => { const v = parseFloat(e.target.value); e.target.value = crop?.mm ?? (v >= 0 ? Math.min(100, v) : cropStd()); cropDefBtn(); };
    $('#cropreset').onclick = () => { $('#draw')._vb = null; $('#cropmm').value = cropStd(); change(() => { crop = null; }); $('#cropmm').value = cropStd(); cropDefBtn(); };
  }
  document.onkeydown = e => {
    if (!$('#hpl')) { document.onkeydown = null; return; }   // left the editor
    if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); delSel(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); doUndo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); sels = new Set(hs.keys()); paint(); }
    else if (e.key === 'Escape') { only(-1); paint(); }
    else if (e.key.startsWith('Arrow') && sels.size) {
      e.preventDefault(); const d = e.shiftKey ? 0.01 : 0.001, L = [...sels].map(i => hs[i]), X = L.map(h => h.x), Y = L.map(h => h.y);
      const dx = Math.max(-Math.min(...X), Math.min(1 - Math.max(...X), e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0)), dy = Math.max(-Math.min(...Y), Math.min(1 - Math.max(...Y), e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0));
      change(() => L.forEach(h => { h.x = +(h.x + dx).toFixed(4); h.y = +(h.y + dy).toFixed(4); if (L.length === 1) delete h.st; }));
    }
  };
  paint();
  $('#view').oninput = $('#view').onchange = e => { if (e.target.classList.contains('lrev')) lineRevs[e.target.dataset.pos] = e.target.value; };
  $('#asel').onchange = e => { sessionStorage.setItem('editAsm', e.target.value); sessionStorage.removeItem('editSheet'); adminDrawings(head); };
  if ($('#ssel')) $('#ssel').onchange = e => { sessionStorage.setItem('editSheet', e.target.value); adminDrawings(head); };
  $('#aimg').onchange = async e => {
    const f = e.target.files[0]; if (!f) return; let p; try { p = await drawingFile(f); } catch (er) { return toast(er.message); } if (!p) return;
    await api('/api/admin/assemblies/' + a.id, { body: p }); sessionStorage.setItem('editSheet', (a.sheets || []).length); toast('Drawing uploaded — now place the balloons'); adminDrawings(head);
  };
  $('#view').onclick = async e => {
    const clr = e.target.closest('[data-clr]'); if (clr) { const p = +clr.dataset.clr; change(() => { hs = hs.filter(h => h.pos !== p); only(-1); }); return; }
    const o = e.target.closest('[data-o]')?.dataset.o; if (o === 'next') return ocrNext(); if (o === 'again') return ocrGo(ocr.replace); if (o === 'hide') { ocr = zone = null; return paint(); }
    if (e.target.closest('#ocrgo')) return ocrAsk();
    if (e.target.closest('#chgdrw')) return changeDrawing();
    if (e.target.closest('#areab')) { area = !area; return paint(); }
    if (e.target.closest('#selall')) { sels = new Set(hs.keys()); return paint(); }
    if (e.target.closest('[data-act=hdel]')) return delSel();
    if (e.target.closest('[data-act=hundo]')) return doUndo();
    if (e.target.closest('[data-act=hdiscard]')) { if (confirm('Discard all unsaved changes of balloons and crop?')) { undo.length = 0; $('#draw')._vb = null; back(saved); if (!crop && $('#cropmm')) $('#cropmm').value = cropStd(); ocr = zone = null; only(-1); paint(); } return; }
    const tr = e.target.closest('tr[data-hpos]'); if (tr && !e.target.closest('input')) { curPos = +tr.dataset.hpos; only(-1); paint(); }
    if (e.target.closest('[data-act=hsave]')) {
      const w = hs.filter(h => h.st === 'place').length; if (w && !confirm(`${w} red balloon(s) are still waiting on the paper. Save them where they are? (Cancel: go back and place them)`)) return;
      await api('/api/admin/assemblies/' + a.id, { body: { sheet: si, ...(sheet ? { hotspots: plain(), crop } : {}), lineRevs } }); CATALOG = await api('/api/catalog'); toast('Saved — links updated (number + revision)'); adminDrawings(head); }
    if (e.target.closest('#newrev')) newRevision(a, head);
  };
}

/* ---- Drawings and balloons: read the numbers printed on the drawing (no AI, public/balloon-ocr.js) ---- */
async function sheetGray(sheet, width) {   // drawing the right way up as grey values
  const im = new Image(); await new Promise((ok, ko) => { im.onload = ok; im.onerror = () => ko(new Error('The drawing could not be opened')); im.src = sheet.image; });
  const turn = sheet.rotate === 90, iw = turn ? im.naturalHeight : im.naturalWidth, ih = turn ? im.naturalWidth : im.naturalHeight, W = iw < 1000 ? 1300 : iw <= 1830 || iw <= width ? iw : width, H = Math.round(W * ih / iw), k = W / iw;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.imageSmoothingQuality = 'high';
  if (turn) { g.translate(W, 0); g.rotate(Math.PI / 2); } g.drawImage(im, 0, 0, im.naturalWidth * k, im.naturalHeight * k);
  const d = g.getImageData(0, 0, W, H).data, out = new Uint8Array(W * H); for (let i = 0, j = 0; i < out.length; i++, j += 4) out[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;
  return { g: out, W, H };
}
let ocrFonts = false;
function ocrAddFonts() {   // digits of common drawing fonts, for drawings in another style than the parts books
  if (ocrFonts) return; ocrFonts = true; const S = 120, cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d', { willReadFrequently: true });
  for (const f of ['Arial', 'bold Arial', 'Arial Narrow', 'Tahoma', 'Segoe UI', 'Times New Roman', 'Courier New', 'ISOCPEUR', 'RomanS', 'Century Gothic']) for (let d = 0; d < 10; d++) {
    g.fillStyle = '#fff'; g.fillRect(0, 0, S, S); g.fillStyle = '#000'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; const [, b, n] = f.match(/^(bold )?(.*)$/); g.font = `${b || ''}56px "${n}", sans-serif`; g.fillText(d, S / 2, S / 2 + 20);
    const p = g.getImageData(0, 0, S, S).data, gray = new Uint8Array(S * S); for (let i = 0; i < gray.length; i++) gray[i] = p[i * 4];
    const c = BalloonOcr.digitCells(gray, S, S, { x: S / 2, y: S / 2, r: 50 }); if (c?.length === 1) BalloonOcr.addPrototype(d, c[0]);
  }
}
async function ocrRun(sheet, positions, zone, say = () => {}) {
  const pause = () => new Promise(r => setTimeout(r, 40)), score = r => new Set(r.found.filter(f => f.sure).map(f => f.pos)).size, need = Math.max(1, positions.length * 0.75);
  say('Reading the drawing…'); await pause(); let im = await sheetGray(sheet, 1700), best = BalloonOcr.recognize(im.g, im.W, im.H, positions, { zone });
  if (score(best) < need) { say('Trying other lettering…'); await pause(); ocrAddFonts(); const r = BalloonOcr.recognize(im.g, im.W, im.H, positions, { zone }); if (score(r) > score(best)) best = r; }
  if (score(best) < need) { say('Looking for smaller balloons…'); await pause(); const b = await sheetGray(sheet, 2600); if (b.W > im.W * 1.2) { const r = BalloonOcr.recognize(b.g, b.W, b.H, positions, { zone }); if (score(r) > score(best)) { best = r; im = b; } } }
  return { ...best, im };
}
/* drawing file (picture or PDF page) → { image, w, h } */
async function drawingFile(f) {
  if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') { const p = (await pdfPictures(f, true))[0]; return p && { image: p.image, w: p.w, h: p.h }; }
  if (f.size > 12e6) throw new Error('Image too large (max 12 MB)');
  const image = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(f); });
  return new Promise((ok, ko) => { const im = new Image(); im.onload = () => ok({ image, w: im.naturalWidth, h: im.naturalHeight }); im.onerror = () => ko(new Error('The file is not a picture')); im.src = image; });
}

/* upload a NEW drawing revision of an assembly — it stays "not linked" until a BOM line references number + rev */
function newRevision(cur, head) {
  modal(`<form><div class="mh">New drawing revision</div><div class="mb form">
    <label>Assembly number<input name="number" value="${esc(cur.number)}" required></label>
    <label>Revision<input name="rev" placeholder="e.g. 002" required></label>
    <label class="full">Title<input name="title" value="${esc(cur.title)}"></label>
    <label class="full">Copy parts list (BOM) from<select name="copyFrom"><option value="">— start empty —</option>${CATALOG.flatMap(m => [{ id: m.overviewId, t: m.overview ? `${m.overview.title} (${m.overview.number} rev ${m.overview.rev}) — top level` : 'Top level' }, ...m.assemblies.map(x => ({ id: x.id, t: `${x.title} (${x.number} rev ${x.rev})` }))]).map(o => `<option value="${o.id}" ${o.id === cur.id ? 'selected' : ''}>${esc(o.t)}</option>`).join('')}</select></label>
    <label class="full">Drawing (PNG/JPG exported from CAD)<input type="file" name="file" accept="image/png,image/jpeg,image/webp" required></label>
    <p class="full muted small">The new revision will not be linked to any parts list until a BOM line references exactly this number + revision (set it in the Rev. column of the parent assembly).</p>
  </div><div class="mf"><button type="button" class="btn" data-act="close">Cancel</button><button class="btn pri">Create revision</button></div></form>`, async f => {
    const file = $('#modal input[name=file]').files[0]; if (!file) return toast('Choose the drawing file');
    if (file.size > 12e6) return toast('Image too large (max 12 MB)');
    const image = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(file); });
    const dim = await new Promise(r => { const im = new Image(); im.onload = () => r({ w: im.naturalWidth, h: im.naturalHeight }); im.src = image; });
    const a = await api('/api/admin/assemblies/new-revision', { body: { number: f.number, rev: f.rev, title: f.title, copyFrom: f.copyFrom, image, ...dim } });
    CATALOG = await api('/api/catalog'); sessionStorage.setItem('editAsm', a.id); sessionStorage.removeItem('editSheet');
    toast(`Revision ${a.rev} created (not linked) — place the balloons`); adminDrawings(head);
  });
}

/* ---------------- Drawing register: every drawing number + revision, from rev 000 upwards ---------------- */
async function adminDrawingList(head) {
  const list = await api('/api/admin/drawings'), admin = has('admin.drawings');
  const status = d => d.overview ? '<span class="badge b-info" title="Top level of the structure (the machine itself)">top level</span>' : d.linked ? '<span class="badge b-ok">linked</span>' : '<span class="badge b-warn">not linked</span>';
  const render = q => {
    const rows = list.filter(d => !q || `${d.number} ${d.rev} ${d.title} ${d.id}`.toLowerCase().includes(q));
    let prev = null;
    return rows.map(d => {
      const first = d.number !== prev; prev = d.number;
      return `<tr class="${first ? 'grpstart' : 'grpcont'}">
        <td>${first ? `<b>${esc(d.number)}</b>` : ''}</td>
        <td><span class="revtag ${d.linked || d.overview ? '' : 'nl'}">${esc(d.rev)}</span></td>
        <td>${esc(d.title)}</td>
        <td>${status(d)}</td>
        <td class="small">${d.usedIn.length ? d.usedIn.map(x => `<a href="#/catalog/${x.id}">${esc(x.title)} <span class="muted">rev ${esc(x.rev)}</span></a>`).join('<br>') : '<span class="muted">—</span>'}</td>
        <td class="small">${d.sheets.length ? d.sheets.map(s => `<span class="pagechip" title="${s.balloons} balloons${s.uploaded ? ' · uploaded' : ' · from parts book'}"><a href="#/catalog/${d.id}?sheet=${s.index}">sp${s.page}</a>${admin ? `<button class="x" data-del="${d.id}" data-sheet="${s.index}" title="Delete page ${s.page}">×</button>` : ''}</span>`).join(' ') : '<span class="muted">no drawing</span>'}</td>
        <td class="num">${d.lines}</td>
        <td class="nowrap"><a class="btn sm" href="#/catalog/${d.id}">Open</a>${admin ? ` <button class="btn sm bad" data-del="${d.id}" ${d.overview || d.linked ? `disabled title="${d.overview ? 'The complete-machine drawing cannot be deleted' : 'Linked in a parts list — change the BOM line revision first'}"` : 'title="Delete this revision"'}>🗑</button>` : ''}</td></tr>`;
    }).join('') || '<tr><td colspan="8" class="muted">No drawings match.</td></tr>';
  };
  const numbers = new Set(list.map(d => d.number)).size;
  $('#view').innerHTML = `<div class="card">${head}
    <div class="toolbar"><input id="dq" class="grow" placeholder="Filter by number, revision or title…">
      <span class="muted small">${numbers} drawing numbers · ${list.length} revisions · ${list.reduce((s, d) => s + d.sheets.length, 0)} pages</span></div>
    <div style="max-height:68vh;overflow:auto"><table class="dlist"><thead><tr><th>Number</th><th>Rev.</th><th>Title</th><th>Status</th><th>Used in (parts list)</th><th>Pages</th><th class="num">BOM lines</th><th></th></tr></thead>
    <tbody id="dtb">${render('')}</tbody></table></div>
    ${admin ? '<p class="muted small">Deleting needs an extra confirmation: you must type the exact drawing id. Linked revisions and the complete-machine drawing cannot be deleted.</p>' : ''}</div>`;
  $('#dq').oninput = e => { $('#dtb').innerHTML = render(e.target.value.toLowerCase().trim()); };
  $('#view').onclick = e => {
    const b = e.target.closest('[data-del]'); if (!b || b.disabled || !admin) return;
    e.preventDefault();
    const d = list.find(x => x.id === b.dataset.del), sheet = b.dataset.sheet !== undefined ? +b.dataset.sheet : null;
    const what = sheet === null ? `the whole revision <b>${esc(d.number)} rev ${esc(d.rev)}</b> (${d.sheets.length} page(s), ${d.lines} BOM lines)` : `<b>page sp${sheet + 1}</b> of ${esc(d.number)} rev ${esc(d.rev)} (${d.sheets[sheet].balloons} balloons)`;
    modal(`<form><div class="mh">⚠ Delete drawing</div><div class="mb">
      <p>You are about to permanently delete ${what}.</p>
      ${sheet !== null && d.sheets.length === 1 ? '<p class="err">This is the only page — the revision will remain without a drawing.</p>' : ''}
      <p class="small">It goes to <b>Administration › 🗑 Deleted</b> and can be restored there for 30 days. To confirm, type the drawing id <code>${esc(d.id)}</code>:</p>
      <input name="confirm" autocomplete="off" spellcheck="false" placeholder="Type the drawing id here" style="width:100%">
      <div id="delhint" class="small muted" style="margin-top:4px">✗ Not typed yet</div>
      <label class="small" style="display:flex;gap:6px;margin-top:10px"><input type="checkbox" name="sure" value="1"> I understand this deletes the drawing permanently</label>
    </div><div class="mf"><button type="button" class="btn" data-act="close">Cancel</button><button class="btn bad" id="delgo" disabled>Delete</button></div></form>`, async f => {
      const r = await api(`/api/admin/assemblies/${encodeURIComponent(d.id)}/delete`, { body: { confirm: d.id, ...(sheet !== null ? { sheet } : {}) } });
      CATALOG = await api('/api/catalog'); toast('Deleted: ' + r.deleted); adminDrawingList(head);
    });
    const form = $('#modal form'), norm = v => String(v || '').toLowerCase().replace(/rev\.?/g, '_').replace(/[\s_\-]+/g, '_').replace(/^_|_$/g, '');
    const ok = () => norm(form.confirm.value) === norm(d.id);
    const check = () => {
      const idOk = ok(), h = $('#delhint');
      h.textContent = !form.confirm.value.trim() ? '✗ Not typed yet' : idOk ? '✓ Id matches' : '✗ Does not match ' + d.id;
      h.style.color = idOk ? '#15803d' : '#b91c1c';
      $('#delgo').disabled = !(idOk && form.sure.checked);
    };
    ['input', 'keyup', 'change', 'paste'].forEach(ev => form.addEventListener(ev, () => setTimeout(check, 0)));
    form.confirm.focus();
  };
}

/* ---------------- Picture list (part pictures / icons) ----------------
 * All parts sorted by part number with their picture. Admin can add, replace or delete;
 * deleting asks for an extra confirmation (type the part number + tick the box). */
async function adminPictureList(head) {
  const parts = (await api('/api/admin/parts')).sort((a, b) => String(a.partNo).localeCompare(String(b.partNo), 'en', { numeric: true }));
  const admin = has('admin.parts.edit');
  let q = '', show = 'all';
  const rows = () => parts.filter(p => (show === 'all' || (show === 'with') === !!p.image) && (!q || `${p.partNo} ${p.description}`.toLowerCase().includes(q)));
  const render = () => {
    const r = rows();
    $('#pcount').textContent = `${r.length} shown · ${parts.filter(p => p.image).length} of ${parts.length} parts have a picture`;
    $('#ptb').innerHTML = r.map(p => `<tr>
      <td class="pcell">${p.image ? `<img class="plimg" src="${p.image}" alt="" data-act="part" data-pn="${esc(p.partNo)}" title="Click for details">` : '<span class="plimg ph">⚙</span>'}</td>
      <td><b>${esc(p.partNo)}</b></td><td>${esc(p.description)}</td>
      <td>${p.image ? '<span class="badge b-ok">picture</span>' : '<span class="badge b-warn">missing</span>'}</td>
      <td class="num">${p.usedIn}</td>
      <td class="nowrap">${admin ? `<button class="btn sm" data-padd="${esc(p.partNo)}">📷 ${p.image ? 'Replace' : 'Add'}</button>${p.image ? ` <button class="btn sm bad" data-pdel="${esc(p.partNo)}" title="Delete picture">🗑</button>` : ''}` : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">No parts match.</td></tr>';
  };
  $('#view').innerHTML = `<div class="card">${head}
    <div class="toolbar"><input id="plq" class="grow" placeholder="Filter by part number or description…">
      <select id="pls"><option value="all">All parts</option><option value="with">With picture</option><option value="without">Without picture</option></select>
      <span id="pcount" class="muted small"></span></div>
    ${admin ? '<p class="muted small">Add or replace a picture per part here, or upload many at once in “⬆ Upload drawings &amp; pictures” (file name = part number, e.g. 1010010380.png).</p>' : ''}
    <div style="max-height:68vh;overflow:auto"><table class="plist"><thead><tr><th>Picture</th><th>Part no.</th><th>Description</th><th>Status</th><th class="num">Used in</th><th></th></tr></thead><tbody id="ptb"></tbody></table></div></div>`;
  render();
  $('#plq').oninput = e => { q = e.target.value.toLowerCase().trim(); render(); };
  $('#pls').onchange = e => { show = e.target.value; render(); };
  const reload = () => adminPictureList(head);
  $('#view').onclick = e => {
    if (!admin) return;
    const add = e.target.closest('[data-padd]'), del = e.target.closest('[data-pdel]');
    if (add) { e.preventDefault(); pickPicture(add.dataset.padd, reload); }
    if (del) {
      e.preventDefault();
      const p = parts.find(x => x.partNo === del.dataset.pdel);
      modal(`<form><div class="mh">⚠ Delete picture</div><div class="mb">
        <div style="display:flex;gap:14px;align-items:center"><img src="${p.image}" alt="" style="max-width:120px;max-height:90px;border:1px solid #ddd;border-radius:6px">
        <p>You are about to delete the picture of <b>${esc(p.partNo)}</b> — ${esc(p.description)}.</p></div>
        <p class="small">To confirm, type the part number <code>${esc(p.partNo)}</code>:</p>
        <input name="confirm" autocomplete="off" spellcheck="false" placeholder="Type the part number here" style="width:100%">
        <div id="delhint" class="small muted" style="margin-top:4px">✗ Not typed yet</div>
        <label class="small" style="display:flex;gap:6px;margin-top:10px"><input type="checkbox" name="sure" value="1"> I understand this deletes the picture</label>
      </div><div class="mf"><button type="button" class="btn" data-act="close">Cancel</button><button class="btn bad" id="delgo" disabled>Delete picture</button></div></form>`, async () => {
        await api(`/api/admin/parts/${encodeURIComponent(p.partNo)}/image`, { body: { image: null } });
        toast('Picture deleted: ' + p.partNo); reload();
      });
      const form = $('#modal form'), ok = () => form.confirm.value.replace(/\s+/g, '') === String(p.partNo);
      const check = () => {
        const idOk = ok(), h = $('#delhint');
        h.textContent = !form.confirm.value.trim() ? '✗ Not typed yet' : idOk ? '✓ Part number matches' : '✗ Does not match ' + p.partNo;
        h.style.color = idOk ? '#15803d' : '#b91c1c';
        $('#delgo').disabled = !(idOk && form.sure.checked);
      };
      ['input', 'keyup', 'change', 'paste'].forEach(ev => form.addEventListener(ev, () => setTimeout(check, 0)));
      form.confirm.focus();
    }
  };
}

/* ---------------- Upload drawings and pictures (administrator only) ----------------
 * The FILE NAME says where each file goes:
 *   1010010380sp1_002.png     drawing of 1010010380, page (sheet) 1, revision 002
 *   1010010380sp2_002.png     page 2 of the same revision — a part number can have several drawings
 *   1010010380.png            picture (icon) of part 1010010380
 * Separators between number, "sp" and revision are optional (1010010380_sp1_002.png also works).
 */
const UPLOAD_HELP = 'Use 1010010380sp1_002.png for drawings (page 1, rev 002) or 1010010380.png for pictures';
function parseUploadName(fileName) {
  const ext = (fileName.match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
  const base = fileName.replace(/\.[^.]+$/, '').trim();
  const r = { fileName, ext, number: null, kind: null, rev: null, sheet: 1, error: null };
  if (!['png', 'jpg', 'jpeg', 'webp'].includes(ext)) return { ...r, error: 'Only PNG / JPG / WebP images' };
  let m = base.match(/^(\d{5,})[\s_\-]*sp\s*(\d{1,2})[\s_\-]*(?:rev\.?)?[\s_\-]*([0-9A-Z]{1,3})$/i);
  if (m) return { ...r, kind: 'drawing', number: m[1], sheet: +m[2] || 1, rev: /^\d+$/.test(m[3]) ? m[3].padStart(3, '0') : m[3].toUpperCase() };
  if (/^\d{5,}$/.test(base)) return { ...r, kind: 'photo', number: base };
  if (/^\d{5,}[\s_\-]*sp\s*\d{1,2}$/i.test(base)) return { ...r, error: 'Revision missing — ' + UPLOAD_HELP };
  return { ...r, error: 'Name not recognised — ' + UPLOAD_HELP };
}

async function adminUpload(head) {
  if (!has('admin.drawings')) { $('#view').innerHTML = `<div class="card">${head}<p class="err">Only the administrator can upload files.</p></div>`; return; }
  const parts = await api('/api/admin/parts');
  const P = Object.fromEntries(parts.map(p => [p.partNo, p]));
  let rows = [];
  $('#view').innerHTML = `<div class="card">${head}
    <div id="drop" class="drop"><b>Drop drawings and pictures here</b> or <label class="btn sm pri">choose files<input type="file" id="upf" multiple accept="image/png,image/jpeg,image/webp" hidden></label>
      <div class="muted small" style="margin-top:8px">The file name decides where each file goes:
        <code>1010010380sp1_002.png</code> = drawing page 1, rev 002 ·
        <code>1010010380sp2_002.png</code> = page 2 (a part can have several drawings) ·
        <code>1010010380.png</code> = part picture (icon)</div></div>
    <div id="uplist"></div></div>`;
  const plan = r => {
    if (r.error) return { ok: false, text: r.error };
    if (r.kind === 'photo') {
      const p = P[r.number]; if (!p) return { ok: false, text: `Unknown part number ${r.number}` };
      return { ok: true, text: `${p.image ? 'Replace' : 'Set'} picture of <b>${r.number}</b> ${esc(p.description)}` };
    }
    const all = CATALOG.flatMap(m => [{ id: m.overviewId }, ...m.assemblies]);
    const id = `${r.number}_${r.rev}`;
    const sameNo = CATALOG.flatMap(m => m.assemblies).filter(a => a.number === r.number);
    const exists = all.some(a => a.id === id) || sameNo.some(a => a.id === id);
    if (exists) {
      r.target = id; const n = r.sheetsNow ?? null;
      return { ok: true, text: `Drawing <b>${r.number} rev ${r.rev}</b> — page ${r.sheet}${n !== null && r.sheet <= n ? ' (replaces the image, balloons are kept)' : ' (added)'}` };
    }
    const base = sameNo.sort((x, y) => String(y.rev).localeCompare(String(x.rev)))[0];
    r.newRev = true; r.copyFrom = base?.id || '';
    if (r.sheet > 1) return { ok: false, text: `Rev ${r.rev} of ${r.number} does not exist yet — upload page 1 (sp1) first` };
    return { ok: true, warn: true, text: `<b>New revision</b> ${r.number} rev ${r.rev} — created <b>not linked</b>${base ? `; parts list copied from rev ${esc(base.rev)}` : P[r.number] ? '' : '; new number (not in the parts list yet)'}` };
  };
  const paint = () => {
    $('#uplist').innerHTML = rows.length ? `<table class="uptab"><thead><tr><th></th><th>File</th><th>Goes to</th><th>Status</th></tr></thead><tbody>${rows.map((r, i) => `<tr class="${r.plan.ok ? '' : 'bad'}">
      <td><img class="thumb" src="${r.url}" alt=""></td><td class="small">${esc(r.fileName)}</td>
      <td class="small">${r.plan.warn ? '⚠ ' : ''}${r.plan.text}</td>
      <td class="small">${r.status || (r.plan.ok ? '<span class="badge b-ok">ready</span>' : '<span class="badge b-bad">skipped</span>')}</td></tr>`).join('')}</tbody></table>
      <div class="toolbar" style="margin-top:10px"><span class="muted small">${rows.filter(r => r.plan.ok && !r.done).length} file(s) ready</span><span class="grow"></span>
        <button class="btn" id="upclear">Clear</button><button class="btn pri" id="upgo" ${rows.some(r => r.plan.ok && !r.done) ? '' : 'disabled'}>⬆ Upload</button></div>` : '';
  };
  const addFiles = async files => {
    for (const f of files) {
      const r = { ...parseUploadName(f.name), file: f, url: URL.createObjectURL(f) };
      if (r.kind === 'drawing') { const a = await api('/api/assemblies/' + `${r.number}_${r.rev}`).catch(() => null); r.sheetsNow = a && a.id === `${r.number}_${r.rev}` ? (a.sheets || []).length : null; }
      r.plan = plan(r); rows.push(r);
    }
    paint();
  };
  const toDataURL = f => new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(f); });
  const dims = src => new Promise(res => { const im = new Image(); im.onload = () => res({ w: im.naturalWidth, h: im.naturalHeight }); im.src = src; });
  const photoData = async f => {   // part pictures are resized to max 600 px
    const img = await createImageBitmap(f), s = Math.min(1, 600 / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.85);
  };
  const go = async () => {
    $('#upgo').disabled = true;
    for (const r of rows.filter(r => r.plan.ok && !r.done)) {
      r.status = '⏳ uploading…'; paint();
      try {
        if (r.file.size > 12e6) throw new Error('File too large (max 12 MB)');
        if (r.kind === 'photo') await api(`/api/admin/parts/${encodeURIComponent(r.number)}/image`, { body: { image: await photoData(r.file) } });
        else {
          const image = await toDataURL(r.file), dim = await dims(image);
          if (r.newRev) await api('/api/admin/assemblies/new-revision', { body: { number: r.number, rev: r.rev, copyFrom: r.copyFrom, image, ...dim } });
          else await api('/api/admin/assemblies/' + r.target, { body: { image, ...dim, ...(r.sheetsNow !== null && r.sheet <= r.sheetsNow ? { replaceSheet: r.sheet - 1 } : {}) } });
          CATALOG = await api('/api/catalog');
        }
        r.done = true; r.status = '<span class="badge b-ok">✔ saved</span>';
      } catch (er) { r.status = `<span class="badge b-bad">✖ ${esc(er.message)}</span>`; }
      paint();
    }
    toast('Upload finished');
  };
  const dz = $('#drop');
  dz.ondragover = e => { e.preventDefault(); dz.classList.add('over'); };
  dz.ondragleave = () => dz.classList.remove('over');
  dz.ondrop = e => { e.preventDefault(); dz.classList.remove('over'); addFiles([...e.dataTransfer.files]); };
  $('#upf').onchange = e => { addFiles([...e.target.files]); e.target.value = ''; };
  $('#view').onclick = e => {
    if (e.target.closest('#upgo')) go();
    if (e.target.closest('#upclear')) { rows = []; paint(); }
  };
}

/* ---------------- My account ---------------- */
async function viewAccount() {
  $('#view').innerHTML = `<div class="card" style="max-width:520px"><h2>My account</h2><p>${esc(ME.name)} · ${esc(ME.email)} · account type <b>${esc(ME.roleName)}</b></p>
    <form id="pwf" class="form"><label class="full">Current password<input name="current" type="password" required autocomplete="current-password"></label><label class="full">New password (min. 10)<input name="next" type="password" minlength="10" required autocomplete="new-password"></label><button class="btn pri">Change password</button></form></div>`;
  $('#pwf').onsubmit = async e => { e.preventDefault(); const r = await api('/api/me/password', { body: Object.fromEntries(new FormData(e.target)) }).catch(er => toast(er.message)); if (r) { toast('Password changed'); e.target.reset(); } };
}

/* ---------------- UI helpers ---------------- */
function modal(html, onSubmit) {
  const d = $('#modal'); $('#modal-body').innerHTML = html; d.showModal();
  const f = $('form', d);
  if (f && onSubmit) f.onsubmit = async e => { e.preventDefault(); try { await onSubmit(Object.fromEntries(new FormData(f))); d.close(); } catch (er) { toast(er.message); } };
}
function download(name, text) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = name; a.click(); }

// Upload picture needs a DOUBLE-click (avoids opening the file dialog by mistake)
document.addEventListener('dblclick', e => {
  const b = e.target.closest('[data-act=picup]'); if (!b) return;
  e.preventDefault(); const pn = b.dataset.pn, reopen = b.dataset.reopen; pickPicture(pn, () => { route(); if (reopen) showPart(pn); });
});
// copy button: a single click only hints, a double-click copies the part number
const CP_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/></svg>';
function cpBtn(pn) { return `<button type="button" class="cpbtn" data-cp="${esc(pn)}" title="Double-click to copy ${esc(pn)}">${CP_SVG}</button>${photoBtns(pn)}`; }
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; }
  catch { const ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.append(ta); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch {} ta.remove(); return ok; }
}
document.addEventListener('click', e => { const b = e.target.closest('.cpbtn'); if (b) { e.preventDefault(); e.stopPropagation(); } }, true);
document.addEventListener('dblclick', async e => {
  const b = e.target.closest('.cpbtn'); if (!b) return; e.preventDefault(); e.stopPropagation(); getSelection()?.removeAllRanges();
  if (await copyText(b.dataset.cp)) { b.classList.add('done'); toast('Copied ' + b.dataset.cp); setTimeout(() => b.classList.remove('done'), 1200); } else toast('Could not copy');
}, true);
// Global click delegation (the Content-Security-Policy forbids inline onclick)
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b) {
    const a = b.dataset.act;
    if (a === 'add') { e.preventDefault(); addToCart(b.dataset.pn); }
    if (a === 'mkpdf') { e.preventDefault(); if (SETTINGS?.pdfKeys?.[b.dataset.m]) createKeyPdf(b.dataset.m); else createCatalogPdf(b.dataset.m); }
    if (a === 'part') { e.preventDefault(); showPart(b.dataset.pn); }
    if (a === 'picup') { e.preventDefault(); e.stopPropagation(); b.classList.remove('dblhint'); void b.offsetWidth; b.classList.add('dblhint'); }   // single click does nothing: upload needs a double-click
    if (a === 'picdel' && confirm('Remove this picture?')) { const pn = b.dataset.pn; api(`/api/admin/parts/${encodeURIComponent(pn)}/image`, { body: { image: null } }).then(() => { toast('Picture removed'); route(); showPart(pn); }).catch(er => toast(er.message)); }
    if (a === 'close') $('#modal').close();
    if (a === 'print') window.print();
    if (a === 'expcsv') api('/api/accounting/export.csv').then(t => download('invoices.csv', t)).catch(er => toast(er.message));
    if (a === 'resetdemo' && confirm('Reset all demo orders and changes in this browser?')) { window.LocalAPI.reset(); toast('Demo data reset'); route(); }
    if (a === 'cartdel') { const c = getCart(); delete c[b.dataset.pn]; setCart(c); viewCart(); }
    return;
  }
  const go = e.target.closest('[data-go]');
  if (go && !e.target.closest('a,button,input')) { if ($('#modal').open) $('#modal').close(); location.hash = go.dataset.go; }
});

window.boot = boot;
if (!window.STATIC_SITE) boot();

/* =========================================================
   PRINTED SPARE PARTS LIST (PDF) — built in the browser from the database.
   Order (like the printed parts book):  cover → contents → for every drawing in the
   product structure (depth-first, each assembly once): its drawing page(s) + its parts
   list page(s) → back cover.  Administration › Catalog PDF decides which pages go in.
   ========================================================= */
const PDF_W = 595.28, PDF_H = 841.89;
let PDF_DESIGN = CatalogDesign.std();   // places, sizes and colours (Administration › Catalog Designer)
let PDF_OWN = new Map();                // drawings with their own design: assembly id → complete design
const designOf = id => PDF_OWN.get(id) || PDF_DESIGN;
const BOM_ROWS = 44, TOC_ROWS = 40;
// interior pages: 'landscape' = one page per drawing with structure | drawing | parts list; 'portrait' = drawing page + parts list page
let PDF_STYLE = 'landscape';
const cropStd = () => SETTINGS?.cropMm ?? 5;   // frame in mm for new crops
const pdfNum = v => String(Math.round(v * 100) / 100);
function pdfStr(s) {   // WinAnsi literal string (Danish æøå work; unknown characters become ?)
  const map = { '–': 0x96, '—': 0x97, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '€': 0x80, '…': 0x85 };
  let out = '';
  for (const ch of String(s ?? '')) {
    let c = map[ch] ?? ch.codePointAt(0); if (c > 255) c = 63;
    if (c === 40 || c === 41 || c === 92) out += '\\' + String.fromCharCode(c);
    else if (c < 32 || c > 126) out += '\\' + c.toString(8).padStart(3, '0');
    else out += String.fromCharCode(c);
  }
  return '(' + out + ')';
}
const _pdfCtx = document.createElement('canvas').getContext('2d');
function pdfTextW(s, size, bold) { _pdfCtx.font = `${bold ? 'bold ' : ''}${size}px Helvetica, Arial, sans-serif`; return _pdfCtx.measureText(String(s ?? '')).width; }
function pdfFit(s, size, bold, maxW) {
  s = String(s ?? ''); if (pdfTextW(s, size, bold) <= maxW) return s;
  while (s.length > 1 && pdfTextW(s + '…', size, bold) > maxW) s = s.slice(0, -1);
  return s + '…';
}
class PdfPage {
  constructor(w = PDF_W, h = PDF_H) { this.ops = []; this.d = []; this.rot = 0; this.imgs = new Set(); this.w = w; this.h = h; this.links = []; this.gs = {}; this.blend = false; this.fields = []; }   // fields: form fields of the interactive PDF (order list)   // d: the same drawing steps for the preview on screen
  // clickable area → another page (fit) or a spot on a page (zoomed): { page: 0-based index, xyz: [left, top, zoom] }
  link(x1, y1, x2, y2, page, xyz = null) { if (page >= 0) this.links.push({ r: [x1, y1, x2, y2], page, xyz }); }
  text(x, y, s, { size = 10, bold = false, color = '0 0 0', align = 'left', maxW, rot = 0, pivot = null } = {}) {   // rot: degrees clockwise around pivot [x, y]
    s = maxW ? pdfFit(s, size, bold, maxW) : String(s ?? '');
    const w = pdfTextW(s, size, bold); if (align === 'right') x -= w; else if (align === 'center') x -= w / 2;
    let pos = `${pdfNum(x)} ${pdfNum(y)} Td`;
    if (rot) { const a = -rot * Math.PI / 180, c = Math.cos(a), n = Math.sin(a), [px, py] = pivot || [x, y], dx = x - px, dy = y - py; x = px + dx * c - dy * n; y = py + dx * n + dy * c; pos = `${c.toFixed(5)} ${n.toFixed(5)} ${(-n).toFixed(5)} ${c.toFixed(5)} ${pdfNum(x)} ${pdfNum(y)} Tm`; }
    const t = ['t', x, y, s, size, bold, color, w, rot]; t.op = this.ops.length; this.d.push(t); this.ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${color} rg ${pos} ${pdfStr(s)} Tj ET`);
  }
  poly(pts, fill) { this.d.push(['p', pts, fill]); this.ops.push(`${fill} rg ${pts.map((p, i) => `${pdfNum(p[0])} ${pdfNum(p[1])} ${i ? 'l' : 'm'}`).join(' ')} h f`); }
  bubble(cx, cy, r, fill, stroke) {   // like the portal: see-through fill (/GA = 40 %) + solid ring
    const k = 0.5523 * r, P = (x, y) => `${pdfNum(x)} ${pdfNum(y)}`;
    const path = `${P(cx + r, cy)} m ${P(cx + r, cy + k)} ${P(cx + k, cy + r)} ${P(cx, cy + r)} c ${P(cx - k, cy + r)} ${P(cx - r, cy + k)} ${P(cx - r, cy)} c ${P(cx - r, cy - k)} ${P(cx - k, cy - r)} ${P(cx, cy - r)} c ${P(cx + k, cy - r)} ${P(cx + r, cy - k)} ${P(cx + r, cy)} c`;
    this.d.push(['b', cx, cy, r, fill, stroke]); this.ops.push([fill && `q /GA gs ${fill} rg ${path} f Q`, stroke && `${stroke} RG 0.9 w ${path} S`].filter(Boolean).join(' '));   // without colour (null): not printed
  }
  circle(cx, cy, r, fill) {
    const k = 0.5523 * r, P = (x, y) => `${pdfNum(x)} ${pdfNum(y)}`;
    this.d.push(['c', cx, cy, r, fill]); this.ops.push(`${fill} rg ${P(cx + r, cy)} m ${P(cx + r, cy + k)} ${P(cx + k, cy + r)} ${P(cx, cy + r)} c ${P(cx - k, cy + r)} ${P(cx - r, cy + k)} ${P(cx - r, cy)} c ${P(cx - r, cy - k)} ${P(cx - k, cy - r)} ${P(cx, cy - r)} c ${P(cx + k, cy - r)} ${P(cx + r, cy - k)} ${P(cx + r, cy)} c f`);
  }
  rect(x, y, w, h, fill) { this.d.push(['r', x, y, w, h, fill]); this.ops.push(`${fill} rg ${pdfNum(x)} ${pdfNum(y)} ${pdfNum(w)} ${pdfNum(h)} re f`); }
  // nothing is left to see in this area: white on top, words completely inside are taken out, no links
  suppress(x, y, w, h) {
    const inside = (a, b) => a >= x && a <= x + w && b >= y && b <= y + h;
    for (const t of this.d) if (t[0] === 't' && t.op !== undefined && inside(t[1], t[2] - t[4] * 0.2) && inside(t[1] + t[7], t[2] + t[4] * 0.7)) { this.ops[t.op] = ''; t[3] = ''; }
    this.links = this.links.filter(l => !inside((l.r[0] + l.r[2]) / 2, (l.r[1] + l.r[3]) / 2)); this.rect(x, y, w, h, '1 1 1');
  }
  line(x1, y1, x2, y2, color = '0.8 0.8 0.8', width = 0.5) { this.d.push(['l', x1, y1, x2, y2, color, width]); this.ops.push(`${color} RG ${width} w ${pdfNum(x1)} ${pdfNum(y1)} m ${pdfNum(x2)} ${pdfNum(y2)} l S`); }
  // watermark behind a drawing: the place in the drawing order is kept free first, because its size can depend on the drawing.
  // The drawing is then laid over it like ink (Multiply): its white paper lets the watermark through
  markSlot() { this.slot = [this.ops.push('') - 1, this.d.push(['n']) - 1]; this.blend = true; this.gs.GM = '/BM /Multiply'; }
  mark(k, im, box, alpha) {
    const s = Math.min(box.w / im.w, box.h / im.h), w = im.w * s, h = im.h * s, x = box.x + (box.w - w) / 2, y = box.y + (box.h - h) / 2;
    this.imgs.add(k); this.gs.GW = `/ca ${alpha}`; this.d[this.slot[1]] = ['i', k, x, y, w, h, null, { alpha }];
    this.ops[this.slot[0]] = `q /GW gs ${pdfNum(w)} 0 0 ${pdfNum(h)} ${pdfNum(x)} ${pdfNum(y)} cm /Im${k} Do Q`;
  }
  // suppressed areas are white: the watermark is laid over them once more, only inside these areas (together, so that it is not darker where two overlap)
  markOver(areas) {
    const i = this.d[this.slot[1]]; this.d.push([...i.slice(0, 7), { ...i[7], clip: areas }]);
    this.ops.push(`q ${areas.map(a => a.map(pdfNum).join(' ') + ' re').join(' ')} W n ${this.ops[this.slot[0]]} Q`);
  }
  // fit an image in a box, optionally turned 90°: rot = 'cw' (clockwise) or 'ccw'
  // text: words of the original PDF page, written invisibly over its picture → can be searched and copied
  image(k, im, box, rot = null, top = false, text = null) {
    const iw = rot && rot !== 'half' ? im.h : im.w, ih = rot && rot !== 'half' ? im.w : im.h;
    const s = Math.min(box.w / iw, box.h / ih), dw = iw * s, dh = ih * s, x = box.x + (box.w - dw) / 2, y = top ? box.y + box.h - dh : box.y + (box.h - dh) / 2;
    this.imgs.add(k); this.d.push(['i', k, x, y, dw, dh, rot, this.blend ? { multiply: true } : null]);
    const m = rot === 'half' ? `${pdfNum(-dw)} 0 0 ${pdfNum(-dh)} ${pdfNum(x + dw)} ${pdfNum(y + dh)}` : rot === 'cw' ? `0 ${pdfNum(-dh)} ${pdfNum(dw)} 0 ${pdfNum(x)} ${pdfNum(y + dh)}`
      : rot === 'ccw' ? `0 ${pdfNum(dh)} ${pdfNum(-dw)} 0 ${pdfNum(x + dw)} ${pdfNum(y)}`
      : `${pdfNum(dw)} 0 0 ${pdfNum(dh)} ${pdfNum(x)} ${pdfNum(y)}`;
    this.ops.push(`q ${this.blend ? '/GM gs ' : ''}${m} cm /Im${k} Do Q`);
    if (text?.length) {
      const H = 1000 * im.h / im.w, out = [`q ${m} cm 0.001 0 0 ${(1 / H).toFixed(9)} 0 0 cm 3 Tr`];
      for (const [s, tx, ty, size, len, ang] of text) {
        const nat = pdfTextW(s, size, false), a = -ang * Math.PI / 180, c = Math.cos(a), n = Math.sin(a); if (!(size > 0) || !(nat > 0)) continue;
        out.push(`BT /F1 ${size.toFixed(2)} Tf ${Math.min(900, Math.max(10, len > 0 ? 100 * len / nat : 100)).toFixed(1)} Tz ${c.toFixed(5)} ${n.toFixed(5)} ${(-n).toFixed(5)} ${c.toFixed(5)} ${tx.toFixed(2)} ${(H - ty).toFixed(2)} Tm ${pdfStr(s)} Tj ET`);
      }
      this.ops.push(out.join('\n') + ' Q');
    }
    return { x, y, w: dw, h: dh };
  }
}
function pdfBuild(pages, images, title, form = null) {   // form: { scripts: { key: JavaScript } } for the fields of the pages
  const enc = new TextEncoder(), chunks = [], offsets = []; let len = 0;
  const push = b => { if (typeof b === 'string') b = enc.encode(b); chunks.push(b); len += b.length; };
  const write = (num, dict, stream) => { offsets[num] = len; push(`${num} 0 obj\n${dict}`); if (stream) { push('\nstream\n'); push(stream); push('\nendstream'); } push('\nendobj\n'); };
  const imgBase = 6, pageBase = imgBase + images.length; let total = pageBase + pages.length * 2;
  push(new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52, 10, 37, 226, 227, 207, 211, 10]));   // %PDF-1.4 + binary marker
  write(2, `<< /Type /Pages /Kids [${pages.map((_, i) => `${pageBase + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  write(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  write(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const d = new Date(), pad = v => String(v).padStart(2, '0');
  write(5, `<< /Title ${pdfStr(title)} /Producer ${pdfStr('Spare Parts Portal')} /CreationDate (D:${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}) >>`);
  images.forEach((im, k) => write(imgBase + k, `<< /Type /XObject /Subtype /Image /Width ${im.pw} /Height ${im.ph} ${im.bw ? '/ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /FlateDecode' : '/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode'} /Length ${im.bytes.length} >>`, im.bytes));
  // ---- form fields (tick boxes, text fields, buttons): one field per name, several widgets of one name = kids ----
  let next = total; const all = pages.flatMap((pg, i) => (pg.fields || []).map(f => ({ ...f, pi: i }))), groups = new Map(), top = [], widgetsOf = pages.map(() => []), js = {}, ap = {};
  for (const f of all) { if (!groups.has(f.name)) groups.set(f.name, []); groups.get(f.name).push(f); }
  const jsRef = k => js[k] ??= next++, apRef = (k, w, h) => (ap[k + w + 'x' + h] ??= { n: next++, k, w, h }).n;
  const keys = f => `/T ${pdfStr(f.name)}${f.tip ? ` /TU ${pdfStr(f.tip)}` : ''} ${f.type === 'text' ? `/FT /Tx /DA (/Helv ${f.size || 9} Tf 0 g)${f.ro ? ' /Ff 1' : ''}${f.q ? ` /Q ${f.q}` : ''} /V ()` : f.type === 'push' ? '/FT /Btn /Ff 65536' : '/FT /Btn /V /Off'}`;
  const widget = f => { const w = f.r[2] - f.r[0], h = f.r[3] - f.r[1]; return `/Type /Annot /Subtype /Widget /Rect [${f.r.map(pdfNum).join(' ')}] /P ${pageBase + f.pi * 2} 0 R /F 4${f.type === 'check' ? ` /AS /Off /MK << /CA (4) >> /AP << /N << /Yes ${apRef('y', w, h)} 0 R /Off ${apRef('o', w, h)} 0 R >> >>` : f.type === 'push' ? ' /H /P' : ''}${f.js && form?.scripts?.[f.js] ? ` /A << /S /JavaScript /JS ${jsRef(f.js)} 0 R >>` : ''}`; };
  const fieldObjs = [];
  for (const [, l] of groups) {
    if (l.length === 1) { const n = next++; fieldObjs.push([n, `<< ${keys(l[0])} ${widget(l[0])} >>`]); top.push(n); widgetsOf[l[0].pi].push(n); continue; }
    const p = next++, kids = l.map(f => { const n = next++; fieldObjs.push([n, `<< ${widget(f)} /Parent ${p} 0 R >>`]); widgetsOf[f.pi].push(n); return n; });
    fieldObjs.push([p, `<< ${keys(l[0])} /Kids [${kids.map(k => k + ' 0 R').join(' ')}] >>`]); top.push(p);
  }
  pages.forEach((pg, i) => {
    const content = enc.encode(pg.ops.join('\n'));
    const xo = [...pg.imgs].map(k => `/Im${k} ${imgBase + k} 0 R`).join(' ');
    const annots = (pg.links || []).filter(l => l.page < pages.length).map(l => `<< /Type /Annot /Subtype /Link /Rect [${l.r.map(pdfNum).join(' ')}] /Border [0 0 0] /H /I /Dest [${pageBase + l.page * 2} 0 R /XYZ ${l.xyz ? `${pdfNum(l.xyz[0])} ${pdfNum(l.xyz[1])}` : `0 ${pdfNum(pages[l.page].h)}`} 0] >>`).join(' ') + widgetsOf[i].map(n => ` ${n} 0 R`).join('');
    write(pageBase + i * 2, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pdfNum(pg.w)} ${pdfNum(pg.h)}]${pg.rot ? ` /Rotate ${pg.rot}` : ''} /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /ExtGState << /GA << /ca 0.4 >>${Object.entries(pg.gs || {}).map(([n, v]) => ` /${n} << ${v} >>`).join('')} >>${xo ? ` /XObject << ${xo} >>` : ''} >>${pg.gs?.GM ? ' /Group << /S /Transparency /CS /DeviceRGB >>' : ''}${annots ? ` /Annots [${annots}]` : ''} /Contents ${pageBase + i * 2 + 1} 0 R >>`);
    write(pageBase + i * 2 + 1, `<< /Length ${(pg.z || content).length}${pg.z ? ' /Filter /FlateDecode' : ''} >>`, pg.z || content);   // z: the content packed (compression High / Total)
  });
  for (const [n, s] of fieldObjs) write(n, s);
  for (const [k, n] of Object.entries(js)) { const b = enc.encode(form.scripts[k].replace(/[^\x00-\x7e]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))); write(n, `<< /Length ${b.length} >>`, b); }   // only ASCII: other letters as \uXXXX
  for (const a of Object.values(ap)) { const s = a.k === 'y' ? `q 0.1 0.1 0.12 RG ${pdfNum(Math.max(1, a.w / 7))} w 1 J 1 j ${pdfNum(a.w * 0.2)} ${pdfNum(a.h * 0.52)} m ${pdfNum(a.w * 0.42)} ${pdfNum(a.h * 0.28)} l ${pdfNum(a.w * 0.82)} ${pdfNum(a.h * 0.78)} l S Q` : ''; write(a.n, `<< /Type /XObject /Subtype /Form /BBox [0 0 ${pdfNum(a.w)} ${pdfNum(a.h)}] /Length ${s.length} >>`, enc.encode(s)); }
  write(1, `<< /Type /Catalog /Pages 2 0 R${top.length ? ` /AcroForm << /Fields [${top.map(n => n + ' 0 R').join(' ')}] /NeedAppearances true /DA (/Helv 0 Tf 0 g) /DR << /Font << /Helv 3 0 R >> >> >>` : ''} >>`);
  const xref = len; total = next;
  push(`xref\n0 ${total}\n0000000000 65535 f \n` + offsets.slice(1, total).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join(''));
  push(`trailer\n<< /Size ${total} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks, { type: 'application/pdf' });
}
const pdfDeflate = async u8 => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());   // zlib = PDF FlateDecode
async function pdfEncode(c, q = 0.92, bw = false) {   // canvas → { bytes, filter } : JPEG, or black/white 1 bit packed and deflated (line drawings)
  if (!bw) { const jpg = await new Promise(r => c.toBlob(r, 'image/jpeg', q)); return { bytes: new Uint8Array(await jpg.arrayBuffer()) }; }
  const W = c.width, H = c.height, d = c.getContext('2d').getImageData(0, 0, W, H).data, row = (W + 7) >> 3, out = new Uint8Array(row * H).fill(255);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114 < 150) out[y * row + (x >> 3)] &= ~(0x80 >> (x & 7)); }
  return { bytes: await pdfDeflate(out), bw: true };
}
async function pdfLoadImage(url, max = 3000, cut = null, gray = false, { q = 0.92, bw = false } = {}) {   // q: JPEG quality; bw: black/white (only for the PDF file, not the preview)   // any picture → JPEG bytes (white background), max 3000 px
  // via <img> (allowed by the page security policy for self, data: and blob: images — fetch() of blob: is not)
  const bmp = new Image();
  await new Promise((ok, ko) => { bmp.onload = ok; bmp.onerror = () => ko(new Error('Picture could not be read: ' + String(url).slice(0, 80))); bmp.src = url; });   // (onload: decode() can hang in some browsers)
  if (cut) {   // crop: { crop, rotate } → the page (blue) the right way up; only the object (red) is drawn, frame and title block stay white
    const turn = ((+cut.rotate || 0) % 360 + 360) % 360, side = turn % 180 === 90, w = side ? bmp.height : bmp.width, h = side ? bmp.width : bmp.height, q = cut.crop, b = CatalogDesign.cropPage(q, w, h), s = Math.min(1, max / Math.max(b.w * w, b.h * h));
    const c = document.createElement('canvas'), X = v => (v - b.x) * w * s, Y = v => (v - b.y) * h * s; c.width = Math.max(1, Math.round(b.w * w * s)); c.height = Math.max(1, Math.round(b.h * h * s));
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.save(); g.beginPath(); g.rect(X(q.x), Y(q.y), q.w * w * s, q.h * h * s); g.clip(); g.imageSmoothingQuality = 'high';
    g.save(); g.translate(X(0.5), Y(0.5)); g.rotate(turn * Math.PI / 180); g.scale(s, s); g.drawImage(bmp, -bmp.width / 2, -bmp.height / 2); g.restore();
    if (q.clean) for (const r of q.hide) g.fillRect(X(r.x), Y(r.y), r.w * w * s, r.h * h * s); g.restore();
    return { ...await pdfEncode(c, q, bw), pw: c.width, ph: c.height, w: c.width, h: c.height, page: b, nw: Math.round(q.w * w), nh: Math.round(q.h * h) };   // nw, nh: pixels of the object in the original drawing
  }
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
  if (gray) { const px = g.getImageData(0, 0, c.width, c.height), q = px.data; for (let i = 0; i < q.length; i += 4) q[i] = q[i + 1] = q[i + 2] = q[i] * 0.299 + q[i + 1] * 0.587 + q[i + 2] * 0.114; g.putImageData(px, 0, 0); }
  return { ...await pdfEncode(c, Math.min(q, 0.9), bw), pw: c.width, ph: c.height, w: c.width, h: c.height, nw: bmp.width, nh: bmp.height };
}

/* ---- which pages: default = the product structure; merged with the saved selection ---- */
async function catalogPlan(machineId, { ignoreSaved = false } = {}) {
  const m = CATALOG.find(x => x.id === machineId) || CATALOG.find(x => x.overviewId);
  const cfg = await api('/api/catalog-pdf/' + m.id), asm = new Map(), rows = [], seen = new Set();
  PDF_STYLE = cfg.pageStyle === 'portrait' ? 'portrait' : 'landscape'; PDF_DESIGN = CatalogDesign.clean(cfg.design);
  PDF_OWN = new Map(Object.entries(cfg.designs || {}).map(([id, d]) => [id, CatalogDesign.merge(PDF_DESIGN, d)]));
  const get = async id => { if (!asm.has(id)) asm.set(id, await api('/api/assemblies/' + id).catch(() => null)); return asm.get(id); };
  rows.push({ key: 'cover', kind: 'cover', title: 'Cover (front page)' });
  rows.push({ key: 'toc', kind: 'toc', title: 'Contents (from the product structure)' });
  const walk = async (id, depth, extra) => {
    if (seen.has(id)) return; seen.add(id);
    const a = await get(id); if (!a) return;
    const base = { id, depth, extra, title: a.title, number: a.number, rev: a.rev };
    (a.sheets || []).forEach((s, i) => rows.push({ ...base, key: `dwg:${id}:${i}`, kind: 'dwg', sheet: i }));
    rows.push({ ...base, key: `bom:${id}`, kind: 'bom', lines: a.items.length });
    for (const k of [...new Set(a.items.filter(i => i.subAssembly).map(i => i.subAssembly.id))]) await walk(k, depth + 1, extra);
  };
  await walk(m.overviewId, 0, false);
  for (const x of m.assemblies.filter(x => !seen.has(x.id))) await walk(x.id, 0, true);   // not in the structure: listed, off by default
  rows.push({ key: 'back', kind: 'back', title: 'Back cover' });
  let out = rows.map(r => ({ ...r, on: !r.extra }));
  if (cfg.layout && !ignoreSaved) {
    const byKey = new Map(rows.map(r => [r.key, r]));
    cfg.text = Object.fromEntries(cfg.layout.filter(x => (x.key === 'cover' || x.key === 'back') && x.text).map(x => [x.key, x.text]));
    for (const x of cfg.layout) if (x.key.startsWith('page:')) { byKey.set(x.key, { kind: 'page' }); if (x.ref) try { await get(x.ref.asm); } catch { } }   // own pages (a drawing deleted later leaves the page empty)
    out = cfg.layout.filter(x => byKey.has(x.key)).map(x => ({ ...byKey.get(x.key), ...x, pics: (x.pics || []).map(q => ({ ...q })) }));
    rows.forEach((r, i) => {
      if (out.some(o => o.key === r.key)) return;
      if (r.kind === 'cover') return out.unshift({ ...r, on: true });
      if (r.kind === 'back') return out.push({ ...r, on: true });
      // a page that is new since the selection was saved goes right after the page before it in the structure
      const prev = rows.slice(0, i).reverse().find(p => out.some(o => o.key === p.key));
      out.splice(prev ? out.findIndex(o => o.key === prev.key) + 1 : 0, 0, { ...r, on: !r.extra, isNew: true });
    });
  }
  for (const r of out) if ((r.kind === 'cover' || r.kind === 'back') && !cfg[r.kind]) r.on = false;   // no picture yet
  return { m, cfg, asm, rows: out };
}
function catalogPageCount(r, on) {
  if (PDF_STYLE === 'landscape' && (r.kind === 'dwg' || r.kind === 'bom')) {
    // all ticked pages of one drawing become one landscape page (more when there are more sheets or a long parts list),
    // printed where the first of them stands
    const mine = on.filter(x => x.id === r.id && (x.kind === 'dwg' || x.kind === 'bom'));
    if (mine[0] !== r) return 0;
    const sheets = mine.filter(x => x.kind === 'dwg').length, bom = mine.find(x => x.kind === 'bom');
    return Math.max(1, sheets, bom ? Math.ceil(bom.lines / CatalogDesign.rows(designOf(r.id))) : 0);
  }
  if (r.kind === 'bom') return Math.max(1, Math.ceil(r.lines / BOM_ROWS));
  if (r.kind === 'toc') return Math.max(1, Math.ceil(catalogTocEntries(on).length / (PDF_STYLE === 'landscape' ? CatalogDesign.tocRows(PDF_DESIGN) : TOC_ROWS)));
  return 1;
}
/* rows that are printed on the same page: in the landscape style the drawing and its parts list share one */
const catalogGroup = (rows, r) => PDF_STYLE === 'landscape' && (r.kind === 'dwg' || r.kind === 'bom') ? rows.filter(x => x.id === r.id && (x.kind === 'dwg' || x.kind === 'bom')) : [r];
function catalogTocEntries(on) {   // one line per assembly that has a page in the PDF, in PDF order
  const out = [];
  for (const r of on) if ((r.kind === 'dwg' || r.kind === 'bom') && !out.some(e => e.id === r.id)) out.push(r);
  return out;
}
/* the way from the top level down to this drawing (assembly ids); the first parent of every drawing in the product structure counts */
function catalogPath({ rows, asm }, id) {
  const up = new Map(), path = [];
  for (const x of rows) if (x.id) for (const i of asm.get(x.id)?.items || []) if (i.subAssembly && i.subAssembly.id !== x.id && !up.has(i.subAssembly.id)) up.set(i.subAssembly.id, x.id);
  for (; id && path.length < 25 && !path.includes(id); id = up.get(id)) path.unshift(id);
  return path;
}
function catalogNumber(rows) {     // printed page numbers for the ticked pages
  const on = rows.filter(r => r.on); let p = 1;
  for (const r of rows) { r.page = null; r.pages = 0; }
  for (const r of on) { r.page = p; r.pages = catalogPageCount(r, on); p += r.pages; }
  return p - 1;
}

/* ---- draw the PDF ---- */
async function renderCatalogPdf(plan, edition, progress = () => {}, { only = null, cache = null } = {}) {   // only: preview of one row → { pages, images }; cache: keeps the pictures between previews
  const { m, cfg, asm } = plan, rows = plan.rows.filter(r => r.on), D = PDF_DESIGN, C = CatalogDesign.rgb, PDF_RED = C(D.band.bg);
  catalogNumber(plan.rows);
  const firstPage = new Map(); for (const r of rows) if (r.id && !firstPage.has(r.id)) firstPage.set(r.id, r.page);
  const dwgPage = new Map(); for (const r of rows) if (r.kind === 'dwg' && !dwgPage.has(r.id)) dwgPage.set(r.id, r.page);
  const ver = document.querySelector('meta[name="app-version"]')?.content || '';
  const today = new Date().toISOString().slice(0, 10), product = m.model || m.name;
  const images = cache?.images || [], imgIdx = cache?.idx || new Map(), pages = [];
  // compression: normal = as always; high = smaller pictures + packed pages; total = also drawings in black/white (1 bit)
  const ZL = only ? 'normal' : plan.compress || 'normal', ZQ = { normal: { pic: [3000, 0.92], dwg: [3000, 0.92], th: [160, 0.92], wm: 1600 }, high: { pic: [2000, 0.8], dwg: [2000, 0.8], th: [160, 0.75], wm: 1200 }, total: { pic: [1500, 0.7], dwg: [2200, 0.8, true], th: [120, 0.6], wm: 900 } }[ZL] || {};
  const loadImg = async (url, kind = 'pic') => { const key = (kind === 'dwg' ? 'dwg:' : '') + url; if (!imgIdx.has(key)) { imgIdx.set(key, images.length); const [mx, q, bw] = ZQ[kind]; images.push(await pdfLoadImage(url, mx, null, false, { q, bw })); } return imgIdx.get(key); };
  const loadSheet = async s => { if (!s.crop?.on) return loadImg(s.image, 'dwg'); const key = 'crop:' + JSON.stringify([s.crop, s.rotate]) + s.image; if (!imgIdx.has(key)) { const im = await pdfLoadImage(s.image, ZQ.dwg[0], s, false, { q: ZQ.dwg[1], bw: ZQ.dwg[2] }); imgIdx.set(key, images.length); images.push(im); } return imgIdx.get(key); };
  const sheetTurn = s => !s || s.crop?.on ? 0 : ((+s.rotate || 0) % 360 + 360) % 360;   // a cropped picture already stands the right way up
  const L = 36, R = PDF_W - 36;
  const band = (pg, sub, lm = L) => {
    const H = pg.h, rm = pg.w - lm;
    pg.rect(0, H - 46, pg.w, 46, PDF_RED);
    pg.text(lm, H - 30, product, { size: 16, bold: true, color: C(D.band.color) });
    pg.text(lm + pdfTextW(product, 16, true) + 10, H - 30, D.band.label, { size: 10, bold: true, color: C(D.band.labelColor) });
    pg.text(rm, H - 30, sub, { size: 9, color: '1 1 1', align: 'right' });
  };
  const footer = (pg, no, lm = L) => {
    const rm = pg.w - lm;
    pg.line(lm, 34, rm, 34, '0.75 0.75 0.75', 0.5);
    pg.text(pg.w / 2, 22, `Edition ${edition} · generated ${today}${ver ? ' · portal ' + ver : ''}`, { size: 7.5, color: '0.4 0.4 0.4', align: 'center' });
    pg.text(rm, 22, `Page ${no}`, { size: 8, bold: true, color: '0.25 0.25 0.25', align: 'right' });
  };
  const drawImg = async (pg, s, box, top = true) => {
    const k = await loadSheet(s), im = images[k], rv = sheetTurn(s), p = pg.image(k, im, box, rv === 90 ? 'cw' : rv === 270 ? 'ccw' : null, top, s.text), b = im.page;
    if (!b) return p;   // cropped: the place of the whole drawing, so that the balloons (0…1) find their spot
    const w = p.w / b.w, h = p.h / b.h; return { x: p.x - b.x * w, y: p.y + p.h + b.y * h - h, w, h };
  };
  // ---- landscape interior page (style sheet): structure tree + drawing (left) · red band, number, parts list (right) ----
  const GREY = '0.55 0.57 0.6', LINE = '0.87 0.88 0.9';
  const productName = m.name || product;
  // picture of a drawing page: the drawing of the portal, or the picture chosen for this PDF instead
  const sheetOf = x => x.image ? { image: x.image, rotate: 0, hotspots: [], text: x.text } : onlyCrop(asm.get(x.id)?.sheets?.[x.sheet]);
  const onlyCrop = s => { const c = s?.crop; return c?.on ? { ...s, hotspots: (s.hotspots || []).filter(h => h.x >= c.x && h.x <= c.x + c.w && h.y >= c.y && h.y <= c.y + c.h && !(c.clean && c.hide.some(q => h.x > q.x && h.x < q.x + q.w && h.y > q.y && h.y < q.y + q.h))) } : s; };   // no links to balloons that were cut off
  const loadThumb = async url => { const key = 'thumb:' + url; if (!imgIdx.has(key)) { imgIdx.set(key, images.length); images.push(await pdfLoadImage(url, ZQ.th[0], null, false, { q: ZQ.th[1] })); } return imgIdx.get(key); };
  const loadMark = async gray => { const key = `mark:${gray}:${cfg.watermark}`; if (!imgIdx.has(key)) { const im = await pdfLoadImage(cfg.watermark, ZQ.wm, null, gray, { q: ZQ.pic[1] }); imgIdx.set(key, images.length); images.push(im); } return imgIdx.get(key); };
  const bandR = (pg, D = PDF_DESIGN) => {   // coloured band with the product name
    const b = D.band, y = pg.h - b.y - b.h / 2 - b.size * 0.375, x = b.x + 16, R = b.x + b.w - 6; if (!b.on) return;
    pg.rect(b.x, pg.h - b.y - b.h, b.w, b.h, C(b.bg));
    pg.text(x, y, productName, { size: b.size, bold: true, color: C(b.color), maxW: R - x });
    const lx = x + pdfTextW(productName, b.size, true) + 10; if (b.label && lx < R - 20) pg.text(lx, y, b.label, { size: b.labelSize, color: C(b.labelColor), maxW: R - lx });
  };
  const footR = (pg, no, D = PDF_DESIGN) => {
    const f = D.footer, t = f.text.replace(/\{edition\}/gi, edition).replace(/\{page\}/gi, no).replace(/\{product\}/gi, productName).replace(/\{date\}/gi, today); if (!f.on) return;
    pg.text(f.align === 'left' ? f.x : f.align === 'center' ? f.x + f.w / 2 : f.x + f.w, pg.h - f.y - f.h / 2 - f.size * 0.36, t, { size: f.size, color: C(f.color), align: f.align, maxW: f.w });
  };
  const allPages = rows.length ? rows.at(-1).page + rows.at(-1).pages - 1 : 0;
  const IA = InteractivePdf.clean(cfg.interactivePdf), lk = k => plan.interactive && IA.links[k], ORD = plan.interactive && !!plan.order, OR = IA.order;   // which links; order list
  const partIdx = new Map(), parts = [], partNo = (pn, ds) => { if (!partIdx.has(pn)) { partIdx.set(pn, parts.length); parts.push([pn, ds]); } return partIdx.get(pn); };
  const tick = (pg, x, cy, i) => { pg.rect(x, cy - 4.5, 9, 9, '0.35 0.36 0.4'); pg.rect(x + 0.6, cy - 3.9, 7.8, 7.8, '1 1 1'); pg.fields.push({ type: 'check', name: 'sel_' + partNo(i.partNo, i.part?.description || ''), tip: `${i.partNo} ${i.part?.description || ''}`.trim(), r: [x, cy - 4.5, x + 9, cy + 4.5], js: 'check' }); };
  const ownTexts = (pg, D, data) => {   // text boxes of the Catalog Designer; {codes} are filled in
    for (const t of D.texts || []) {
      if (!t.on) continue; const s = t.text.replace(/\{(\w+)\}/g, (m, c) => Object.hasOwn(data, c.toLowerCase()) ? String(data[c.toLowerCase()] ?? '') : m), lh = t.size * 1.25, top = pg.h - t.y, pivot = [t.x + t.w / 2, top - t.h / 2];
      const x = t.align === 'right' ? t.x + t.w - 2 : t.align === 'center' ? t.x + t.w / 2 : t.x + 2;
      s.split('\n').forEach((l, i) => { if (l) pg.text(x, top - t.size * 0.9 - i * lh, l, { size: t.size, bold: t.bold, color: C(t.color), align: t.align, maxW: t.w - 4, rot: t.rot, pivot }); });
    }
  };
  const spread = async r => {
    const D = designOf(r.id), LS_ROWS = CatalogDesign.rows(D);   // this drawing can have its own design
    const a = asm.get(r.id), mine = rows.filter(x => x.id === r.id && (x.kind === 'dwg' || x.kind === 'bom'));
    const sheets = mine.filter(x => x.kind === 'dwg'), items = mine.some(x => x.kind === 'bom') ? (a?.items || []) : [];
    // structure: the way from the top level down to this drawing, without the lines that were unticked in the designer
    const entries = catalogPath(plan, r.id).filter(id => !D.tree.hide.includes(id)).map((id, d) => ({ id, d, cur: id === r.id }));
    const T = D.tree, TB = D.table, G = D.drawing, HD = D.heading, cols = CatalogDesign.columns(D, { photos: plan.photos !== false, revisions: !!plan.revisions }), HH = CatalogDesign.headH(D), rh = TB.row;
    const MAXE = T.on ? Math.max(1, Math.floor(T.h / T.row + 1e-6)) : 0, shown = entries.slice(0, MAXE);
    for (let p = 0; p < r.pages; p++) {
      const pg = new PdfPage(PDF_H, PDF_W), H = pg.h, no = r.page + p;

      // structure tree (like the portal)
      const TT = H - T.y, EH = T.row, z = T.size / 8, tx = e => T.x + 8 * z + e.d * 11 * z, numOf = e => asm.get(e.id)?.number || e.id, goes = e => !e.cur && firstPage.has(e.id);   // goes: the line leads to another page → bold with its page number, like sub-assemblies in the parts list
      const dx = Math.max(0, ...shown.map(e => tx(e) + 8 * z + pdfTextW(numOf(e), T.size, T.bold && goes(e)))) + 12 * z; pg.tree = []; pg.spots = new Map();   // spots: where a warning of the error check can point at (for the designer)   // the descriptions stand under each other
      shown.forEach((e, k) => {
        const y = TT - (k + 1) * EH, cy = y + EH / 2, x = tx(e), info = asm.get(e.id) || {}, see = T.see && goes(e) ? `p. ${firstPage.get(e.id)}` : '', end = T.x + T.w - 4, right = end - (see ? pdfTextW(see, T.size) + 8 * z : 0), o = { size: T.size, color: C(T.color), bold: T.bold && goes(e) }; pg.tree.push({ id: e.id, y: H - y - EH, h: EH });   // (for the designer)
        if (e.d) pg.line(x - 11 * z, y, x - 11 * z, y + EH, LINE, 0.6);     // guide line of the parent level
        if (!e.cur) pg.poly([[x - 3 * z, cy + 1.8 * z], [x + 3 * z, cy + 1.8 * z], [x, cy - 2.4 * z]], GREY);
        else pg.circle(x, cy, 2.1 * z, GREY);
        pg.text(x + 8 * z, cy - 0.35 * T.size, numOf(e), { ...o, maxW: Math.max(10, right - x - 8 * z) });
        if (right - dx > 15) pg.text(dx, cy - 0.35 * T.size, info.title || '', { ...o, maxW: right - dx });
        pg.spots.set('tree:' + e.id, { x: Math.min(dx, right - 20) - 2, y: H - y - EH + 1, w: Math.max(20, Math.min(right - dx, pdfTextW(info.title || '', T.size, o.bold) || 60)) + 4, h: EH - 2 });
        if (see) pg.text(end, cy - 0.35 * T.size, see, { size: T.size, color: C(TB.see), align: 'right' });
        if (lk('tree') && goes(e)) pg.link(T.x, y, T.x + T.w, y + EH, firstPage.get(e.id) - 1);
      });
      let treeBottom = TT - shown.length * EH;
      if (T.on && entries.length > MAXE) { pg.text(T.x + 8, treeBottom - 10, `+ ${entries.length - MAXE} more`, { size: 7, color: GREY }); treeBottom -= 12; }

      // the drawing (directly under the structure, or in its own place)
      const DB = H - G.y - G.h, DT = Math.max(DB + 20, G.under && T.on ? treeBottom - 10 : H - G.y);
      const s = G.on && sheets.length ? sheetOf(sheets[Math.min(p, sheets.length - 1)]) : null;
      const WM = D.watermark, mark = WM.on && cfg.watermark ? await loadMark(WM.gray).catch(() => -1) : -1; if (mark >= 0) pg.markSlot();
      const place = s ? await drawImg(pg, s, { x: G.x, y: DB, w: G.w, h: DT - DB }) : null; pg.blend = false;
      const im0 = s && pg.d.at(-1), around = im0 ? { x: im0[2], y: im0[3], w: im0[4], h: im0[5] } : { x: G.x, y: DB, w: G.w, h: DT - DB };   // what is printed of the drawing
      if (mark >= 0) pg.mark(mark, images[mark], WM.auto ? around : { x: WM.x, y: H - WM.y - WM.h, w: WM.w, h: WM.h }, WM.strength / 100);
      pg.around = { x: around.x, y: H - around.y - around.h, w: around.w, h: around.h };   // for the designer
      if (im0) { const im = images[im0[1]], side = im0[6] === 'cw' || im0[6] === 'ccw', nw = im.nw || im.w, nh = im.nh || im.h; pg.around.px = side ? [nh, nw] : [nw, nh]; }   // drawing size in pixels
      if (G.on && !s) pg.text(G.x + G.w / 2, (DT + DB) / 2, 'Drawing not included', { size: 9, color: GREY, align: 'center' });
      pg.drawTop = H - DT;   // for the designer

      // band, number, parts list
      bandR(pg, D);
      const hx = HD.x + 2, hy = H - HD.y - HD.size * 0.9412;
      if (HD.on) {
        pg.text(hx, hy, r.number, { size: HD.size, bold: true, color: C(HD.color), maxW: HD.w - 4 });
        const sub2 = [plan.revisions ? `Rev. ${r.rev}` : '', p ? '(continued)' : ''].filter(Boolean).join('   ');
        if (sub2) pg.text(hx + pdfTextW(r.number, HD.size, true) + 10, hy, sub2, { size: HD.size * 9 / 17, color: GREY });
        pg.spots.set('title', { x: hx - 3, y: H - hy + 3.5, w: Math.min(HD.w - 2, pdfTextW(a?.title || r.title, HD.titleSize) || 80) + 6, h: HD.titleSize * 1.5 + 2 });
        pg.text(hx, hy - HD.titleSize * 1.2 - 4.8, a?.title || r.title, { size: HD.titleSize, color: C(HD.titleColor), maxW: HD.w - 4 });
      }
      if (ORD && TB.on && (OR.button || OR.count)) {   // order list: button and count above the parts list
        const bw = Math.max(70, pdfTextW(OR.buttonText, 8.5, true) + 16), bx = TB.x + TB.w - bw, by = H - TB.y + 4;
        if (OR.button) { pg.rect(bx, by + 10, bw, 15, C(OR.color)); pg.text(bx + bw / 2, by + 14.5, OR.buttonText, { size: 8.5, bold: true, color: '1 1 1', align: 'center' }); pg.fields.push({ type: 'push', name: 'go_' + no, r: [bx, by + 10, bx + bw, by + 25], js: 'go' }); }
        if (OR.count) pg.fields.push({ type: 'text', name: 'orderCount', r: [TB.x + TB.w - 170, by - 1, TB.x + TB.w, by + 9], size: 6.5, ro: true, q: 2 });
      }
      const top = H - TB.y - HH, list = TB.on ? items.slice(p * LS_ROWS, (p + 1) * LS_ROWS) : [], cy = (y, sz) => y + rh / 2 - sz * 0.35, ink = C(TB.color);   // top: lower edge of the header
      if (TB.on) { pg.rect(TB.x, top, TB.w, HH, C(TB.headBg)); for (const c of cols) pg.text(c.tx, top + 5, c.title, { size: TB.headSize, bold: true, align: c.align, color: C(TB.headColor) }); }
      for (let k = 0; k < list.length; k++) {
        const i = list[k], y = top - (k + 1) * rh, ty = cy(y, TB.size), sub = i.subAssembly;
        if (TB.zebraOn && k % 2) pg.rect(TB.x, y, TB.w, rh, C(TB.zebra));
        for (const c of cols) {
          const o = { size: TB.size, align: c.align, color: ink, maxW: c.max }; if (c.id === 'photo' || c.id === 'desc') pg.spots.set(`${c.id}:${p * LS_ROWS + k}`, { x: c.x, y: H - y - rh + 1.5, w: c.w, h: rh - 3 });
          if (c.id === 'photo') { if (i.part?.image) try { const kk = await loadThumb(i.part.image); pg.image(kk, images[kk], { x: c.x + 1, y: y + 2, w: c.w - 2, h: rh - 4 }); } catch {} }
          else if (c.id === 'see') { if (sub && firstPage.has(sub.id)) pg.text(c.tx, ty, `p. ${firstPage.get(sub.id)}`, { ...o, color: C(TB.see) }); }
          else pg.text(c.tx, ty, c.id === 'item' ? i.pos : c.id === 'qty' ? i.qty : c.id === 'pn' ? i.partNo : c.id === 'rev' ? i.rev || '—' : i.part?.description || '', { ...o, bold: !!sub && (c.id === 'pn' || c.id === 'desc') });
        }
        pg.line(TB.x, y, TB.x + TB.w, y, C(TB.line), 0.5);
        const pn = cols.find(c => c.id === 'pn');
        if (ORD && OR.ticks) tick(pg, TB.x + TB.w + 13 <= pg.w ? TB.x + TB.w + 3 : TB.x - 12, y + rh / 2, i);   // order list: tick box beside the line
        if (lk('partno') && pn) {
          // the part number is clickable: sub-assembly → its page; part → its bobble on the drawing
          const hs = place && (s.hotspots || []).find(h => String(h.pos) === String(i.pos));
          if (sub && firstPage.has(sub.id)) pg.link(pn.x, y, pn.x + pn.w, y + rh, firstPage.get(sub.id) - 1);
          else if (hs) pg.link(pn.x, y, pn.x + pn.w, y + rh, no - 1, [place.x + hs.x * place.w - 70, place.y + place.h - hs.y * place.h + 55, 0]);
        }
      }
      if (TB.on && TB.more && (p + 1) * LS_ROWS < items.length) {   // small arrow: the list goes on on the next page (and leads there)
        const ax = TB.x + TB.w / 2, ay = top - list.length * rh - 7, s = Math.max(3, rh / 5), g = '0.6 0.62 0.66';
        pg.line(ax - s, ay + s / 2, ax, ay - s / 2, g, 0.9); pg.line(ax, ay - s / 2, ax + s, ay + s / 2, g, 0.9);
        if (lk('more')) pg.link(ax - 3 * s, ay - 2 * s, ax + 3 * s, ay + 2 * s, no);
      }
      if (TB.on && !items.length) pg.text(TB.x + TB.w / 2, top - 25, 'Parts list not included', { size: 8, color: GREY, align: 'center' });
      const B = D.bubbles, bz = B.size / 100;
      // coloured bobbles (yellow = part, green = sub-assembly), like in the portal
      if (plan.interactive && plan.colored && place) for (const h of s.hotspots || []) {
        const it = items.find(i => String(i.pos) === String(h.pos)) || (a?.items || []).find(i => String(i.pos) === String(h.pos)); if (!it) continue;
        const bx = place.x + h.x * place.w, by = place.y + place.h - h.y * place.h, rr = Math.max(4, 11 / 1000 * place.w) * bz;
        const t = it.subAssembly ? 'sub' : 'part', fill = B[t + 'On'] ? C(B[t]) : null, ring = B[t + 'RingOn'] ? C(B[t + 'Ring']) : null; if (fill || ring) pg.bubble(bx, by, rr, fill, ring);
      }
      // bobbles: sub-assembly → its page; part → its line in the parts list
      if (lk('bubbles') && place) for (const h of s.hotspots || []) {
        const bx = place.x + h.x * place.w, by = place.y + place.h - h.y * place.h, rr = Math.max(5, 12 / 1000 * place.w) * bz;
        const idx = items.findIndex(i => String(i.pos) === String(h.pos)); if (idx < 0) continue;
        const it = items[idx], sp = it.subAssembly && firstPage.get(it.subAssembly.id);
        if (sp) { pg.link(bx - rr, by - rr, bx + rr, by + rr, sp - 1); continue; }
        if (!TB.on) continue;
        const pp = Math.floor(idx / LS_ROWS), ry = top - ((idx % LS_ROWS) + 1) * rh;
        pg.link(bx - rr, by - rr, bx + rr, by + rr, r.page + pp - 1, [TB.x - 8, ry + rh + 70, 2]);
      }
      footR(pg, no, D); ownTexts(pg, D, { edition, page: no, pages: allPages, product: productName, number: r.number, title: a?.title || r.title, rev: r.rev, date: today }); const gone = (D.suppress || []).filter(q => q.p === p).map(q => [q.x, H - q.y - q.h, q.w, q.h]); for (const q of gone) pg.suppress(...q); if (mark >= 0 && gone.length) pg.markOver(gone);
      pages.push(pg);
    }
  };
  let n = 0;
  for (const r of rows) {
    if (only && r !== only) continue;
    const at = pages.length;
    progress(`Page ${r.page} of ${rows.at(-1).page + rows.at(-1).pages - 1}: ${r.title}`);
    if (r.kind === 'cover' || r.kind === 'back') {
      const k = await loadImg(cfg[r.kind]), im = images[k], pg = im.w > im.h ? new PdfPage(PDF_H, PDF_W) : new PdfPage();
      pg.image(k, im, { x: 0, y: 0, w: pg.w, h: pg.h }, null, false, cfg.text?.[r.kind]);
      pages.push(pg);
    } else if (r.kind === 'page') {   // own page: a picture, a drawing of the portal, or a blank page with pictures on it
      const s = r.image ? { image: r.image, text: r.text } : r.ref ? asm.get(r.ref.asm)?.sheets?.[r.ref.sheet] : null;
      const k = s ? await loadSheet(s) : -1, im = images[k], rv = sheetTurn(s), side = rv === 90 || rv === 270;
      const pg = (im ? (side ? im.h > im.w : im.w > im.h) : r.land) ? new PdfPage(PDF_H, PDF_W) : new PdfPage();
      if (im) pg.image(k, im, { x: 10, y: 16, w: pg.w - 20, h: pg.h - 26 }, rv === 90 ? 'cw' : rv === 270 ? 'ccw' : rv === 180 ? 'half' : null, false, s.text);
      pg.text(pg.w - 28, 6, `Page ${r.page}`, { size: 7, color: GREY, align: 'right' });
      pages.push(pg);
    } else if (PDF_STYLE === 'landscape' && (r.kind === 'dwg' || r.kind === 'bom')) {
      if (r.pages) await spread(r);
    } else if (r.kind === 'dwg') {
      // drawings are landscape pages that read the right way up when the PDF opens:
      // parts-book scans (portrait, drawing turned) are turned back clockwise; CAD exports (landscape) go in as they are
      const a = asm.get(r.id), s = sheetOf(r), pg = new PdfPage(PDF_H, PDF_W);
      if (s) {
        const k = await loadSheet(s), im = images[k], rv = sheetTurn(s);
        const rot = rv === 90 ? 'cw' : rv === 270 ? 'ccw' : im.h > im.w && !r.image && !s.crop?.on ? 'cw' : null;
        pg.image(k, im, { x: 8, y: 14, w: pg.w - 16, h: pg.h - 22 }, rot, false, s.text);
      }
      pg.text(pg.w / 2, 5, `${r.page}`, { size: 7, color: '0.45 0.45 0.45', align: 'center' });
      pages.push(pg);
    } else if (r.kind === 'bom') {
      const a = asm.get(r.id), items = a?.items || [];
      for (let p = 0; p < r.pages; p++) {
        const pg = new PdfPage(), no = r.page + p;
        band(pg, `Edition ${edition}`);
        pg.text(L, PDF_H - 78, r.title + (p ? '  (continued)' : ''), { size: 15, bold: true, maxW: R - L });
        const meta = [`Part no. ${r.number}`, ...(plan.revisions ? [`Rev. ${r.rev}`] : []), dwgPage.has(r.id) ? `Drawing: page ${dwgPage.get(r.id)}` : 'Drawing: not included'];
        pg.text(L, PDF_H - 95, meta.join('      '), { size: 9.5, color: '0.3 0.3 0.3' });
        const cols = { item: L + 4, qty: L + 62, pn: L + 74, rev: L + 152, desc: plan.revisions ? L + 190 : L + 152, see: R - 4 }, top = PDF_H - 122, rh = 14;
        pg.rect(L, top - 4, R - L, 18, '0.92 0.93 0.95');
        pg.text(cols.item, top + 1, 'ITEM', { size: 8, bold: true });
        pg.text(cols.qty, top + 1, 'QTY', { size: 8, bold: true, align: 'right' });
        pg.text(cols.pn, top + 1, 'PART NUMBER', { size: 8, bold: true });
        if (plan.revisions) pg.text(cols.rev, top + 1, 'REV.', { size: 8, bold: true });
        pg.text(cols.desc, top + 1, 'DESCRIPTION', { size: 8, bold: true });
        pg.text(cols.see, top + 1, 'SEE PAGE', { size: 8, bold: true, align: 'right' });
        items.slice(p * BOM_ROWS, (p + 1) * BOM_ROWS).forEach((i, k) => {
          const y = top - 4 - (k + 1) * rh;
          if (k % 2) pg.rect(L, y, R - L, rh, '0.975 0.978 0.985');
          const sub = i.subAssembly, ty = y + 4;
          pg.text(cols.item, ty, i.pos, { size: 9 });
          pg.text(cols.qty, ty, i.qty, { size: 9, align: 'right' });
          pg.text(cols.pn, ty, i.partNo, { size: 9, bold: !!sub });
          if (plan.revisions) pg.text(cols.rev, ty, i.rev || '—', { size: 9 });
          pg.text(cols.desc, ty, i.part?.description || '', { size: 9, bold: !!sub, maxW: cols.see - 50 - cols.desc });
          if (sub && firstPage.has(sub.id)) pg.text(cols.see, ty, `p. ${firstPage.get(sub.id)}`, { size: 9, bold: true, color: PDF_RED, align: 'right' });
          if (ORD && OR.ticks) tick(pg, R + 3, y + rh / 2, i);
          if (lk('bom') && sub && firstPage.has(sub.id)) pg.link(cols.pn - 2, y, cols.desc - 4, y + rh, firstPage.get(sub.id) - 1);
          pg.line(L, y, R, y, '0.88 0.88 0.9', 0.4);
        });
        footer(pg, no); pages.push(pg);
      }
    } else if (r.kind === 'toc') {
      const entries = catalogTocEntries(rows);
      for (let p = 0; p < r.pages; p++) {
        const ls = PDF_STYLE === 'landscape', pg = ls ? new PdfPage(PDF_H, PDF_W) : new PdfPage(), no = r.page + p, K = ls ? D.toc : { ...CatalogDesign.std().toc, title: D.toc.title, x: L, w: R - L };
        const X = K.x, XR = K.x + K.w, ts = K.textSize, hs = ts * 8 / 9.5, TR = ls ? CatalogDesign.tocRows(D) : TOC_ROWS, ink = C(K.color), top = pg.h - K.y - 62, rh = K.row, f = ts / 9.5;
        if (ls) bandR(pg); else band(pg, `Edition ${edition}`);
        pg.text(X, top + 44, K.title + (p ? ' (continued)' : ''), { size: K.size, bold: true, color: ink });
        pg.text(X, top + 27, `Product structure of ${m.overview?.title || product}`, { size: 9.5, color: '0.3 0.3 0.3' });
        pg.text(X + 4, top, 'ASSEMBLY', { size: hs, bold: true }); pg.text(XR - 150 * f, top, 'PART NUMBER', { size: hs, bold: true });
        if (plan.revisions) pg.text(XR - 64 * f, top, 'REV.', { size: hs, bold: true }); pg.text(XR - 4, top, 'PAGE', { size: hs, bold: true, align: 'right' });
        pg.line(X, top - 5, XR, top - 5, '0.6 0.6 0.6', 0.6);
        entries.slice(p * TR, (p + 1) * TR).forEach((e, k) => {
          const b = top - 5 - (k + 1) * rh, y = b + rh / 2 - 3 - (ts - 9.5) * 0.35, x = X + 4 + e.depth * 14, top0 = e.depth === 0 && !e.extra;
          pg.text(x, y, (e.depth ? '– ' : '') + e.title, { size: ts, bold: top0, maxW: XR - 160 * f - x, color: ink });
          pg.text(XR - 150 * f, y, e.number, { size: ts, color: ink }); if (plan.revisions) pg.text(XR - 64 * f, y, e.rev, { size: ts, color: ink });
          pg.text(XR - 4, y, firstPage.get(e.id), { size: ts, bold: true, align: 'right', color: ink });
          if (lk('contents') && firstPage.has(e.id)) pg.link(X, b, XR, b + rh, firstPage.get(e.id) - 1);
          pg.line(X, b, XR, b, '0.9 0.9 0.92', 0.4);
        });
        if (PDF_STYLE === 'landscape') footR(pg, no); else footer(pg, no);
        pages.push(pg);
      }
    }
    // pictures placed on the page, and the page turned as a whole
    const grp = catalogGroup(rows, r);
    for (const q of grp.flatMap(x => x.pics || [])) {
      const pg = pages[at + q.p]; if (!pg) continue; const k = await loadImg(q.image), w = q.w * pg.w, h = w / q.ar;
      pg.image(k, images[k], { x: q.x * pg.w, y: pg.h - q.y * pg.h - h, w, h }, { 90: 'cw', 180: 'half', 270: 'ccw' }[q.rot] || null, false, q.text); pg.d.at(-1).placed = true;
    }
    if (plan.stamp) plan.stamp(plan, r, pages.slice(at));   // only PDF keys: which version this page belongs to
    const turn = grp.find(x => x.rot)?.rot || 0; for (const pg of pages.slice(at)) pg.rot = turn;
    n++;
  }
  if (only) return { pages, images };
  let form = null;
  if (ORD) {   // the order list pages at the end
    const backPage = plan.orderBeforeBack && rows.at(-1)?.kind === 'back' ? pages.pop() : null;   // PDF keys: the back cover stays the last page
    const at = pages.length, op = InteractivePdf.orderPages(IA, { PdfPage, textW: pdfTextW, rgb: C, product, edition }), toc = rows.find(r => r.kind === 'toc');
    pages.push(...op, ...(backPage ? [backPage] : [])); form = { scripts: InteractivePdf.scripts(IA, { parts, first: at, last: at + op.length - 1, back: toc ? toc.page - 1 : 0 }) };
  }
  if (ZL !== 'normal') { progress('Packing the pages…'); for (const pg of pages) pg.z = await pdfDeflate(new TextEncoder().encode(pg.ops.join('\n'))); }
  progress('Writing the PDF file…');
  return pdfBuild(pages, images, `${product} spare parts list - edition ${edition}`, form);
}

/* ---- "Create catalog PDF": ask where to save first (needs the click), then build and write ---- */
async function createCatalogPdf(machineId, override) {
  const m = (override?.plan && !machineId ? override.plan.m : null) || CATALOG.find(x => x.id === machineId) || CATALOG.find(x => x.overviewId);   // PDF keys (PDF configurator) bring their own name
  const edition0 = override?.edition, today = new Date().toISOString().slice(0, 10);
  const name = `${String(m.model || m.name).replace(/[^\w-]+/g, '-')}_spare_parts_list_${today}.pdf`;
  let handle = null, view = null;
  if (override?.print) { view = window.open('', '_blank'); if (view) { view.document.title = 'Creating the PDF…'; view.document.body.textContent = 'Creating the PDF…'; } }   // new tab blocked: the PDF is downloaded instead
  else if (!override?.download && window.showSaveFilePicker) {   // download: straight to Downloads, no window and no question
    try { handle = await window.showSaveFilePicker({ suggestedName: name, id: 'catalog-pdf', startIn: 'documents', types: [{ description: 'PDF document', accept: { 'application/pdf': ['.pdf'] } }] }); }
    catch (e) { if (e.name === 'AbortError') return; handle = null; }
  }
  const box = document.createElement('div'); box.id = 'pdfprog';
  box.innerHTML = '<div><b>Creating catalog PDF…</b><div class="muted small" id="pdfprogt">Collecting drawings and parts lists</div></div>';
  document.body.appendChild(box);
  try {
    const plan = override?.plan ? { ...override.plan } : await catalogPlan(m.id);
    if (override?.pageStyle) PDF_STYLE = override.pageStyle;
    plan.interactive = override && 'interactive' in override ? !!override.interactive : !!plan.cfg.interactive;
    plan.revisions = override && 'revisions' in override ? !!override.revisions : !!plan.cfg.revisions;
    plan.photos = override && 'photos' in override ? !!override.photos : plan.cfg.photos !== false;
    plan.colored = plan.interactive && (override && 'colored' in override ? !!override.colored : plan.cfg.colored !== false);
    plan.order = plan.interactive && (override && 'order' in override ? !!override.order : plan.cfg.order !== false);
    plan.compress = override?.compress || plan.cfg.compress || 'normal';
    if (override?.plan) plan.rows = override.plan.rows.map(r => ({ ...r }));
    const edition = edition0 || plan.cfg.edition || today.slice(0, 7);
    if (!plan.rows.some(r => r.on)) throw new Error('No pages selected');
    const blob = await renderCatalogPdf(plan, edition, t => { const el = $('#pdfprogt'); if (el) el.textContent = t; });
    if (view) { view.location.href = URL.createObjectURL(blob); toast('The PDF is open in a new tab — print it from there'); }
    else if (handle) { const w = await handle.createWritable(); await w.write(blob); await w.close(); toast(`Saved: ${handle.name} (${(blob.size / 1e6).toFixed(1)} MB)`); }
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); toast(`Downloaded: ${name} (${(blob.size / 1e6).toFixed(1)} MB)`); }
  } catch (er) { view?.close(); toast('PDF failed: ' + (er.message || er)); console.error(er); }
  finally { box.remove(); }
}

/* ---- pages of the catalog PDF on screen: the same drawing steps as in the PDF file ---- */
async function pdfPreview(cv, pg, images, width) {
  const k = width / pg.w, g = cv.getContext('2d'), col = c => `rgb(${c.split(' ').map(v => Math.round(v * 255)).join(',')})`, Y = y => (pg.h - y) * k;
  cv.width = Math.round(pg.w * k); cv.height = Math.round(pg.h * k); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
  for (const c of pg.d) {
    if (c[0] === 'i') {
      const [, i, x, y, w, h, rot, look] = c, im = images[i]; im.bmp ||= await createImageBitmap(new Blob([im.bytes], { type: 'image/jpeg' }));
      const side = rot === 'cw' || rot === 'ccw', W = (side ? h : w) * k, H = (side ? w : h) * k;
      g.save(); if (look?.clip) { g.beginPath(); for (const [a, b, cw, ch] of look.clip) g.rect(a * k, Y(b + ch), cw * k, ch * k); g.clip(); } g.translate((x + w / 2) * k, Y(y + h / 2)); g.rotate(({ cw: 1, ccw: -1, half: 2 }[rot] || 0) * Math.PI / 2); g.imageSmoothingQuality = 'high'; if (look?.alpha) g.globalAlpha = look.alpha; if (look?.multiply) g.globalCompositeOperation = 'multiply'; g.drawImage(im.bmp, -W / 2, -H / 2, W, H); g.restore();
    } else if (c[0] === 't') { const [, x, y, t, size, bold, color, w, rot] = c; if (!t) continue; g.fillStyle = col(color); g.font = `${bold ? 'bold ' : ''}${size * k}px Helvetica, Arial, sans-serif`; if (rot) { g.save(); g.translate(x * k, Y(y)); g.rotate(rot * Math.PI / 180); g.fillText(t, 0, 0, w * k * 1.04 || undefined); g.restore(); } else g.fillText(t, x * k, Y(y), w * k * 1.04 || undefined); }
    else if (c[0] === 'r') { g.fillStyle = col(c[5]); g.fillRect(c[1] * k, Y(c[2] + c[4]), c[3] * k, c[4] * k); }
    else if (c[0] === 'l') { g.strokeStyle = col(c[5]); g.lineWidth = Math.max(0.6, c[6] * k); g.beginPath(); g.moveTo(c[1] * k, Y(c[2])); g.lineTo(c[3] * k, Y(c[4])); g.stroke(); }
    else if (c[0] === 'p') { g.fillStyle = col(c[2]); g.beginPath(); c[1].forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p[0] * k, Y(p[1]))); g.fill(); }
    else if (c[0] === 'c') { g.beginPath(); g.arc(c[1] * k, Y(c[2]), c[3] * k, 0, 7); g.fillStyle = col(c[4]); g.fill(); }
    else if (c[0] === 'b') { g.beginPath(); g.arc(c[1] * k, Y(c[2]), c[3] * k, 0, 7); if (c[4]) { g.globalAlpha = 0.4; g.fillStyle = col(c[4]); g.fill(); g.globalAlpha = 1; } if (c[5]) { g.strokeStyle = col(c[5]); g.lineWidth = 0.9 * k; g.stroke(); } }
  }
}
/* picture file → JPEG for a page (max 2400 px) */
async function pagePicture(file) {
  const src = URL.createObjectURL(file), im = new Image();
  try {
    await new Promise((ok, ko) => { im.onload = ok; im.onerror = () => ko(new Error(`“${file.name}” is not a picture (use PNG, JPG or WebP)`)); im.src = src; });
    const k = Math.min(1, 2400 / Math.max(im.naturalWidth, im.naturalHeight)), cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(im.naturalWidth * k)); cv.height = Math.max(1, Math.round(im.naturalHeight * k));
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(im, 0, 0, cv.width, cv.height);
    return { image: cv.toDataURL('image/jpeg', 0.9), w: cv.width, h: cv.height, name: file.name.replace(/\.\w+$/, '') };
  } finally { URL.revokeObjectURL(src); }
}
const pickFiles = many => new Promise(ok => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/png,image/jpeg,image/webp,application/pdf,.pdf'; i.multiple = !!many; i.onchange = () => ok([...i.files]); i.click(); });
/* pages of a PDF file → pictures. Read inside the browser with PDF.js (public/pdfreader); the file itself is not stored or sent */
async function pdfPictures(file, one) {
  const dir = new URL('pdfreader/', document.baseURI).href, box = document.createElement('div'); box.id = 'pdfprog';
  box.innerHTML = '<div><b>Reading the PDF…</b><div class="muted small" id="pdfprogt"></div></div>'; const say = t => { $('#pdfprogt', box).textContent = t; };
  document.body.appendChild(box); say(file.name); let task = null;
  try {
    const lib = await import(dir + 'pdf.js'); lib.GlobalWorkerOptions.workerSrc = dir + 'pdf.worker.js';
    task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), cMapUrl: dir + 'cmaps/', standardFontDataUrl: dir + 'standard_fonts/', wasmUrl: dir + 'wasm/', useWasm: false, useWorkerFetch: true });
    let doc; try { doc = await task.promise; } catch (er) { throw new Error(er.name === 'PasswordException' ? `“${file.name}” is protected with a password — save it without the password first` : `“${file.name}” could not be read as a PDF`); }
    const draw = async (n, max, cv = document.createElement('canvas')) => {
      const pg = await doc.getPage(n), v = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: max / Math.max(v.width, v.height) });
      cv.width = Math.round(vp.width); cv.height = Math.round(vp.height); await pg.render({ canvas: cv, viewport: vp, background: '#fff' }).promise; pg.cleanup(); return cv;
    };
    let want = [1]; if (doc.numPages > 1) { box.remove(); want = await pdfChoose(file.name, doc.numPages, draw, one); document.body.appendChild(box); }
    // the words on a page and where they are, in 1/1000 of the page width
    const words = async n => {
      const pg = await doc.getPage(n), vp = pg.getViewport({ scale: 1 }), k = 1000 / vp.width, r = v => Math.round(v * 100) / 100;
      return (await pg.getTextContent()).items.filter(t => t.str?.trim()).map(t => { const m = lib.Util.transform(vp.transform, t.transform); return [t.str, r(m[4] * k), r(m[5] * k), r(Math.hypot(m[2], m[3]) * k), r(t.width * k), r(Math.atan2(m[1], m[0]) * 180 / Math.PI)]; });
    };
    const out = [], name = file.name.replace(/\.pdf$/i, '');
    for (const n of want) { say(`Page ${out.length + 1} of ${want.length}`); const cv = await draw(n, 3000); out.push({ text: await words(n).catch(() => []), image: cv.toDataURL('image/jpeg', 0.88), w: cv.width, h: cv.height, name: doc.numPages > 1 ? `${name} p. ${n}` : name }); cv.width = cv.height = 0; }
    const no = out.filter(p => !p.text.length).length; if (no) toast(`${no} page(s) of “${file.name}” are scanned pictures without text: they cannot be searched`);
    return out;
  } finally { box.remove(); task?.destroy(); }
}
/* choose pages of a PDF with several pages → [page numbers] */
function pdfChoose(name, count, draw, one) {
  return new Promise(done => {
    modal(`<form><div class="mh">${one ? 'Choose one page' : 'Choose the pages to add'}</div><div class="mb"><div class="toolbar"><b>${esc(name)}</b> <span class="muted small">${count} pages</span>${one ? '' : '<button type="button" class="btn sm" id="ppa">Tick all</button><button type="button" class="btn sm" id="ppn">Untick all</button><label class="small">Pages <input id="ppr" placeholder="e.g. 1-3, 7" autocomplete="off"></label>'}</div>
      <div class="ppgrid">${[...Array(count)].map((_, i) => `<label class="pp"><canvas data-n="${i + 1}"></canvas><span><input type="${one ? 'radio' : 'checkbox'}" name="pp" value="${i + 1}" ${!one || !i ? 'checked' : ''}> ${i + 1}</span></label>`).join('')}</div></div>
      <div class="mf"><button type="button" class="btn" data-act="close">Cancel</button><button type="button" class="btn pri" id="ppok"></button></div></form>`);
    const d = $('#modal'), all = $$('[name=pp]', d); let res = [], chain = Promise.resolve(); d.classList.add('wide');
    const sync = () => { const n = all.filter(x => x.checked).length; $('#ppok', d).textContent = one ? 'Use this page' : `Add ${n} page${n === 1 ? '' : 's'}`; $('#ppok', d).disabled = !n; };
    const seen = new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) return; seen.unobserve(e.target); chain = chain.then(() => d.open && e.target.isConnected ? draw(+e.target.dataset.n, 300, e.target) : 0).catch(() => {}); }), { root: $('.ppgrid', d), rootMargin: '200px' });
    $$('canvas', d).forEach(c => seen.observe(c));
    $('form', d).onsubmit = e => e.preventDefault(); $('form', d).onchange = sync; sync();
    if (!one) {
      const tick = fn => { all.forEach(x => { x.checked = fn(+x.value); }); sync(); };
      $('#ppa', d).onclick = () => tick(() => true); $('#ppn', d).onclick = () => tick(() => false);
      $('#ppr', d).oninput = e => { const r = e.target.value.split(/[,; ]+/).map(t => t.match(/^(\d+)(?:-(\d+))?$/)).filter(Boolean); tick(n => r.some(m => n >= +m[1] && n <= +(m[2] || m[1]))); };
    }
    $('#ppok', d).onclick = () => { res = all.filter(x => x.checked).map(x => +x.value); d.close(); };
    d.addEventListener('close', async () => { seen.disconnect(); d.classList.remove('wide'); await chain; done(res); }, { once: true });
  });
}
/* pictures and PDF files → list of pictures; a file that cannot be read is reported and skipped */
async function filePictures(files, one = false) {
  const out = [];
  for (const f of files) try { if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') out.push(...await pdfPictures(f, one)); else out.push(await pagePicture(f)); } catch (er) { toast(er.message); }
  return out;
}
const picsOf = dt => [...(dt?.files || [])].filter(f => f.type.startsWith('image/') || f.type === 'application/pdf' || /\.pdf$/i.test(f.name));

/* ---- Administration › Catalog PDF: the pages of the printed book ---- */
async function adminCatalogPdf(head) {
  const mid = (location.hash.match(/[?&]m=(\w+)/) || [])[1] || CATALOG.find(x => x.overviewId).id, here = location.hash;
  $('#view').innerHTML = `<div class="card">${head}<p class="muted">Reading drawings and structure…</p></div>`;
  const plan = await catalogPlan(mid), rows = plan.rows, undo = [];
  if (location.hash !== here) return;
  let edition = plan.cfg.edition || '', saveT = null, saving = null;
  const kindName = { cover: 'Cover', toc: 'Contents', dwg: 'Drawing', bom: 'Parts list', back: 'Back cover', page: 'Own page' }, isCov = r => r.kind === 'cover' || r.kind === 'back';
  const portalSheet = r => r.image ? null : r.kind === 'dwg' ? plan.asm.get(r.id)?.sheets?.[r.sheet] : r.ref ? plan.asm.get(r.ref.asm)?.sheets?.[r.ref.sheet] : null;
  const picOf = r => isCov(r) ? plan.cfg[r.kind] : r.image || portalSheet(r)?.image || null;
  const turnOf = r => catalogGroup(rows, r).find(x => x.rot)?.rot || 0;
  const textOf = r => isCov(r) ? (plan.cfg[r.kind] && plan.cfg.text?.[r.kind]) || null : r.image && r.text?.length ? r.text : null;
  const strip = () => rows.map(r => ({ r, ...r })).map(({ r, key, on, rot, image, title, ref, land, pics }) => ({ key, on, ...(rot ? { rot } : {}), ...(image ? { image } : {}), ...(textOf(r) ? { text: textOf(r) } : {}), ...(key.startsWith('page:') ? { title, ref, land } : {}), ...(pics?.length ? { pics } : {}) }));
  const opts = { edition: () => edition, interactive: !!plan.cfg.interactive, colored: !!plan.cfg.interactive && plan.cfg.colored !== false, order: !!plan.cfg.interactive && plan.cfg.order !== false, revisions: !!plan.cfg.revisions, photos: plan.cfg.photos !== false, compress: plan.cfg.compress || 'normal' };
  const settings = () => ({ edition, pageStyle: PDF_STYLE, interactive: opts.interactive, colored: opts.colored, order: opts.order, compress: opts.compress, revisions: opts.revisions, photos: opts.photos });
  const status = t => { if ($('#cpstat')) $('#cpstat').textContent = t; };
  // every change is stored by itself, one save after the other
  const saveNow = () => {
    clearTimeout(saveT); saveT = null; const body = { layout: strip(), ...settings() };
    return saving = (saving || Promise.resolve()).then(() => api('/api/admin/catalog-pdf/' + plan.m.id, { body })).then(r => {
      for (const x of r.layout || []) { const o = rows.find(q => q.key === x.key); if (!o) continue; if (o.image?.startsWith('data:') && x.image) o.image = x.image; if (o.pics?.length && o.pics.length === x.pics?.length) x.pics.forEach((q, i) => { if (o.pics[i].image.startsWith('data:')) o.pics[i].image = q.image; }); }
      if (!saveT) status('✔ Saved');
    }).catch(er => { status('⚠ Not saved'); toast('Not saved: ' + er.message); });
  };
  const changed = () => { status('Saving…'); clearTimeout(saveT); saveT = setTimeout(saveNow, 500); };
  const snap = () => { undo.push(rows.map(r => ({ ...r, pics: (r.pics || []).map(q => ({ ...q })) }))); if (undo.length > 40) undo.shift(); };
  const act = fn => { snap(); fn(); render(); changed(); };
  const pageLabel = r => {
    if (!r.on) return '<span class="muted">—</span>';
    const g = r.pages ? r : rows.find(x => x.on && x.id === r.id && x.pages) || r;   // landscape: shares the page of its drawing
    const t = g.pages > 1 ? `${g.page}–${g.page + g.pages - 1}` : g.page;
    return r.pages ? t : `<span class="muted" title="On the same page as the line above">${t}</span>`;
  };
  // a drawing and its parts list that share a page move together
  const blockAt = i => { let a = i, b = i; if (PDF_STYLE === 'landscape' && rows[i].id) { while (a > 0 && rows[a - 1].id === rows[i].id) a--; while (b < rows.length - 1 && rows[b + 1].id === rows[i].id) b++; } return [a, b]; };
  const moveTo = (i, j, after) => {
    const [a, b] = blockAt(i), [c, e] = blockAt(j); if (c === a) return; const n = b - a + 1, at = after ? e + 1 : c;
    act(() => { const blk = rows.splice(a, n); rows.splice(at > a ? at - n : at, 0, ...blk); });
  };
  const step = (i, d) => { const [a, b] = blockAt(i); if (d < 0 ? a > 0 : b < rows.length - 1) moveTo(i, d < 0 ? a - 1 : b + 1, d > 0); };
  const insertAt = i => i == null ? (rows.at(-1)?.kind === 'back' ? rows.length - 1 : rows.length) : blockAt(i)[1] + 1;
  const newKey = () => 'page:' + crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  const flash = key => { const tr = $(`#cptb tr[data-k="${key}"]`); tr?.scrollIntoView({ block: 'center' }); tr?.classList.add('flash'); };
  const insert = (list, i) => { act(() => rows.splice(insertAt(i), 0, ...list)); flash(list[0].key); };
  async function addPages(files, i) {
    const add = (await filePictures(files)).map(p => ({ key: newKey(), kind: 'page', on: true, title: p.name || 'Page', image: p.image, text: p.text, pics: [] }));
    if (add.length && $('#cptb')) { insert(add, i); toast(`${add.length} page(s) added`); }
  }
  const setCover = async (r, p) => { const x = await api(`/api/admin/catalog-pdf/${plan.m.id}/${r.kind}`, { body: { image: p ? p.image : null } }); plan.cfg[r.kind] = x.image; (plan.cfg.text ||= {})[r.kind] = p?.text?.length ? p.text : null; r.on = !!x.image; render(); changed(); };
  const rotate = r => { const v = (turnOf(r) + 90) % 360; catalogGroup(rows, r).forEach(x => { x.rot = v; }); };

  const render = () => {
    const total = catalogNumber(rows);
    $('#cptb').innerHTML = rows.map((r, i) => {
      const pic = picOf(r), empty = isCov(r) && !pic, turn = turnOf(r), n = catalogGroup(rows, r).flatMap(x => x.pics || []).length, rot = ((+portalSheet(r)?.rotate || 0) + turn) % 360;
      const btn = (a, label, title, on = true) => `<button class="btn sm" data-${a} title="${title}" ${on ? '' : 'disabled'}>${label}</button>`;
      return `<tr class="${r.on ? '' : 'off'} ${r.kind === 'dwg' && r.sheet === 0 ? 'grpstart' : ''}" data-i="${i}" data-k="${esc(r.key)}">
      <td class="nowrap"><span class="cpgrip" draggable="true" title="Drag to another place">⠿</span> <input type="checkbox" data-on="${i}" ${r.on ? 'checked' : ''} ${empty ? 'disabled' : ''} title="Print this page"></td>
      <td class="num">${pageLabel(r)}</td>
      <td><button type="button" class="cpthumb big ${empty ? 'ph' : ''}" data-${empty ? 'chg' : 'ed'}="${i}" title="${empty ? 'Upload a picture' : 'Open the page: see it, turn it, put pictures on it'}">${pic ? `<img loading="lazy" src="${esc(pic)}" alt="" data-r="${rot}">` : r.kind === 'bom' ? '☰' : r.kind === 'page' ? '▭' : empty ? '+' : '≡'}</button></td>
      <td><span class="badge ${{ dwg: 'b-asm', bom: 'b-part', page: 'b-ok' }[r.kind] || 'b-info'}">${kindName[r.kind]}${r.kind === 'dwg' && (plan.asm.get(r.id)?.sheets?.length || 0) > 1 ? ' sheet ' + (r.sheet + 1) : ''}</span>${r.isNew ? ' <span class="badge b-warn" title="Added to the structure after the selection was saved">new</span>' : ''}</td>
      <td class="cpind${Math.min(8, r.depth || 0)}">${r.kind === 'page' ? `<input class="cptitle" data-title="${i}" value="${esc(r.title)}" maxlength="120" title="Name in this list">` : esc(r.title)}${empty ? ' <span class="muted small">no picture yet</span>' : ''}${r.image && r.kind === 'dwg' ? ' <span class="badge b-warn" title="Another picture is used in the PDF; the drawing in the portal is unchanged">own picture</span>' : ''}${r.kind === 'dwg' && r.sheet === 0 && plan.cfg.designs?.[r.id] ? ' <span class="badge b-info" title="This drawing has its own design (Catalog Designer)">✎ own design</span>' : ''}${portalSheet(r)?.crop?.on ? ' <span class="badge b-info" title="Printed with the crop set on Drawings and balloons">✂ cropped</span>' : ''}${r.extra ? ' <span class="muted small">(not in structure)</span>' : ''}${r.kind === 'bom' ? ` <span class="muted small">${r.lines} lines</span>` : ''}${n ? ` <span class="small" title="Pictures placed on this page">🖼 ${n}</span>` : ''}${textOf(r) ? ' <span class="small muted" title="The text of this page can be searched and copied in the finished PDF">🔍 text</span>' : ''}${turn ? ` <span class="small muted">↻ ${turn}°</span>` : ''}</td>
      <td>${esc(r.number || '')}</td><td>${esc(r.rev || '')}</td>
      <td class="nowrap cpact">${r.kind === 'bom' || r.kind === 'toc' ? '' : btn(`chg="${i}"`, empty ? '⬆ Upload' : '⇄ Change', empty ? 'Upload a picture for this page (PDF, PNG or JPG)' : 'Use another picture for this page')}${pic ? btn(`dl="${i}"`, '⬇', 'Download this picture') : ''}${empty ? '' : btn(`rot="${i}"`, '↻', 'Turn the page 90°')}${btn(`ins="${i}"`, '＋', 'Add a page after this one')}${r.kind === 'dwg' && r.image ? btn(`rm="${i}"`, '↺', 'Back to the drawing of the portal') : r.kind === 'page' || (isCov(r) && pic) ? btn(`rm="${i}"`, '🗑', 'Remove') : ''}${btn(`mv="${i}" data-d="-1"`, '↑', 'Move up', i > 0)}${btn(`mv="${i}" data-d="1"`, '↓', 'Move down', i < rows.length - 1)}</td></tr>`;
    }).join('');
    $$('#cptb img[data-r]').forEach(x => { x.style.transform = `rotate(${x.dataset.r}deg)`; });
    $('#cpsum').textContent = `${rows.filter(r => r.on).length} of ${rows.length} items ticked · ${total} PDF pages`;
    $('[data-cp=undo]').disabled = !undo.length;
  };

  $('#view').innerHTML = `<div class="card">${head}
    <div class="toolbar"><select id="cpm" title="Product">${productsSorted(true).filter(x => x.overviewId).map(x => `<option value="${esc(x.id)}" ${x.id === plan.m.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
      <button class="btn" data-cp="add" title="You can also drop PDF files and pictures on the list, or paste a picture with Ctrl+V">＋ Add pages…</button><button class="btn" data-cp="undo">↶ Undo</button>
      <span id="cpsum" class="muted small"></span><span id="cpstat" class="small muted"></span><span style="flex:1"></span>
      <button class="btn" data-cp="print" title="Opens the PDF in a new tab, ready to print">🖨 Open / print</button><button class="btn pri" data-cp="make">📄 Create catalog PDF</button></div>
    <div class="toolbar"><button class="btn sm" data-cp="all">Tick all</button><button class="btn sm" data-cp="none">Untick all</button><button class="btn sm" data-cp="reset" title="Back to the order of the product structure">↺ Reset to structure</button>
      <label class="small">Interior pages <select id="cpstyle"><option value="landscape" ${PDF_STYLE === 'landscape' ? 'selected' : ''}>Landscape — structure | drawing | parts list</option><option value="portrait" ${PDF_STYLE === 'portrait' ? 'selected' : ''}>Portrait — drawing page + parts list page</option></select></label>
      <label class="small">Edition <input id="cped" value="${esc(edition)}" placeholder="${new Date().toISOString().slice(0, 7)}" style="width:90px"></label><span style="flex:1"></span>
      <span class="cpopts"><span class="cprow"><label title="Ticked: bobbles, part numbers, “p. N”, the structure and the contents can be clicked in the PDF (on screen). Unticked: plain PDF for printing."><input type="checkbox" id="cpint" ${opts.interactive ? 'checked' : ''}> Interactive</label><span class="cparrow">›</span><label id="cpcoll" title="Bobbles in colour, like in the portal: yellow = part, green = sub-assembly (only with Interactive)"><input type="checkbox" id="cpcol" ${opts.colored ? 'checked' : ''}> <b>Colored bubbles</b></label><label id="cpordl" title="Tick boxes beside the parts and order list pages at the end (only with Interactive). Set them up on the page Interactive PDF."><input type="checkbox" id="cpord" ${opts.order ? 'checked' : ''}> <b>Order list</b></label></span><span class="cprow"><label title="Show the revision numbers in the PDF. Off by default."><input type="checkbox" id="cprev" ${opts.revisions ? 'checked' : ''}> Revisions</label><label id="cpphol" title="Ticked: small part photos in the parts list. Unticked: parts list without photos. Pictures you placed on pages yourself always stay."><input type="checkbox" id="cppho" ${opts.photos ? 'checked' : ''}> Photo column</label><label class="small" title="Normal: as always. High: smaller pictures and packed pages (recommended for e-mail). Total: also the drawings in black and white, the smallest file — shaded drawings lose their grey."> Compression <select id="cpzip">${[['normal', 'Normal'], ['high', 'High'], ['total', 'Total']].map(([v, l]) => `<option value="${v}" ${opts.compress === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></span></span></div>
    <p class="muted small">Tick the pages to print. Click a small picture to open the page, turn it or put pictures on it. Drag ⠿ to change the order. Everything is saved automatically.</p>
    <div id="cpwrap" style="max-height:66vh;overflow:auto"><table class="cplist"><thead><tr><th>Print</th><th class="num">PDF page</th><th></th><th>Page</th><th>Name</th><th>Part no.</th><th>Rev.</th><th></th></tr></thead><tbody id="cptb"></tbody></table></div></div>`;
  render();
  $('#cpm').onchange = async e => { const id = e.target.value; if (saveT) await saveNow(); location.hash = '#/admin/cpdf?m=' + id; };
  $('#cped').oninput = e => { edition = e.target.value.trim(); changed(); };
  $('#cpstyle').onchange = e => { PDF_STYLE = e.target.value; render(); syncCol(); changed(); };
  const syncCol = () => { $('#cpcol').disabled = $('#cpord').disabled = !opts.interactive; $('#cpcoll').classList.toggle('off', !opts.interactive); $('#cpordl').classList.toggle('off', !opts.interactive); $('#cppho').disabled = PDF_STYLE === 'portrait'; $('#cpphol').classList.toggle('off', PDF_STYLE === 'portrait'); };   // colours only with Interactive
  $('#cpint').onchange = e => { opts.interactive = opts.colored = opts.order = $('#cpcol').checked = $('#cpord').checked = e.target.checked; syncCol(); changed(); };
  $('#cpcol').onchange = e => { opts.colored = e.target.checked; changed(); };
  $('#cpord').onchange = e => { opts.order = e.target.checked; changed(); };
  $('#cpzip').onchange = e => { opts.compress = e.target.value; changed(); };
  $('#cprev').onchange = e => { opts.revisions = e.target.checked; changed(); };
  $('#cppho').onchange = e => { opts.photos = e.target.checked; changed(); }; syncCol();

  const addDialog = i => {
    const seen = new Set(), asms = CATALOG.flatMap(m => [m.overview && { ...m.overview, id: m.overviewId }, ...(m.assemblies || [])]).filter(a => a && !seen.has(a.id) && seen.add(a.id)).map(a => ({ id: a.id, t: `${a.number} rev ${a.rev} — ${a.title}` }));
    modal(`<form><div class="mh">Add pages</div><div class="mb form">
      <div class="full"><button type="button" class="btn pri" id="apf">📄 PDF or pictures from this computer…</button> <span class="muted small">PDF (you choose the pages), PNG, JPG or WebP</span></div>
      <div class="full"><button type="button" class="btn" data-bl="">▯ Blank page, portrait</button> <button type="button" class="btn" data-bl="1">▭ Blank page, landscape</button> <span class="muted small">to put several pictures on</span></div>
      <label class="full">Or a drawing that is already in the portal <input id="apq" list="apl" placeholder="Type a number or a name…" autocomplete="off"><datalist id="apl">${asms.map(a => `<option value="${esc(a.t)}">`).join('')}</datalist></label></div>
      <div class="mf"><button type="button" class="btn" data-act="close">Cancel</button><button type="button" class="btn pri" id="apd">Add drawing</button></div></form>`);
    const done = () => $('#modal').close(); $('#modal form').onsubmit = e => e.preventDefault();
    $('#apf').onclick = async () => { const f = await pickFiles(true); done(); addPages(f, i); };
    $$('#modal [data-bl]').forEach(b => { b.onclick = () => { const p = { key: newKey(), kind: 'page', on: true, title: 'Blank page', land: !!b.dataset.bl, pics: [] }; done(); insert([p], i); openPage(p); }; });
    $('#apd').onclick = async () => {
      const a = asms.find(x => x.t === $('#apq').value); if (!a) return toast('Choose a drawing from the list');
      const d = plan.asm.get(a.id) || await api('/api/assemblies/' + a.id); plan.asm.set(a.id, d); if (!d.sheets?.length) return toast('This assembly has no drawing');
      done(); insert(d.sheets.map((_, n) => ({ key: newKey(), kind: 'page', on: true, title: `${d.number} ${d.title}${d.sheets.length > 1 ? ' sheet ' + (n + 1) : ''}`, ref: { asm: a.id, sheet: n }, pics: [] })), i);
    };
  };
  const savePic = async r => {
    const url = picOf(r); let href = url, blob = null;
    if (!/^(data|blob):/.test(url)) { const q = await fetch(url, { credentials: 'same-origin' }); if (!q.ok) return toast('Could not read the picture'); blob = await q.blob(); href = URL.createObjectURL(blob); }
    const ext = (String(url).match(/^data:image\/(\w+)/)?.[1] || String(url).match(/\.(png|jpe?g|webp)(\?|$)/i)?.[1] || 'png').replace('jpeg', 'jpg');
    const a = document.createElement('a'); a.href = href; a.download = `${plan.m.id}-${isCov(r) ? (r.kind === 'cover' ? 'cover' : 'back-cover') : String(r.number || r.title).replace(/[^\w-]+/g, '_')}.${ext}`; document.body.appendChild(a); a.click(); a.remove();
    if (blob) setTimeout(() => URL.revokeObjectURL(href), 4000); toast('Downloaded: ' + a.download);
  };
  const change = async r => { const p = (await filePictures(await pickFiles(), true))[0]; if (!p) return; try { if (isCov(r)) await setCover(r, p); else { act(() => { r.image = p.image; r.text = p.text; delete r.ref; }); } } catch (er) { toast(er.message); } };

  $('#view').onchange = null;
  $('#view').oninput = e => { const t = e.target.dataset?.title; if (t !== undefined && $('#cptb')) { rows[+t].title = e.target.value; changed(); } };
  $('#view').onclick = async e => {
    const on = e.target.closest('[data-on]'); if (on) return act(() => { rows[+on.dataset.on].on = on.checked; });
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.mv) return step(+d.mv, +d.d);
    if (d.ed) return openPage(rows[+d.ed]);
    if (d.chg) return change(rows[+d.chg]);
    if (d.dl) return savePic(rows[+d.dl]);
    if (d.ins) return addDialog(+d.ins);
    if (d.rot) return act(() => rotate(rows[+d.rot]));
    if (d.rm) {
      const r = rows[+d.rm];
      if (!isCov(r)) return act(() => { if (r.kind === 'dwg') { delete r.image; delete r.text; } else rows.splice(rows.indexOf(r), 1); });
      if (confirm(`Remove the picture of the ${r.kind === 'cover' ? 'cover' : 'back cover'}?`)) setCover(r, null).catch(er => toast(er.message)); return;
    }
    const c = d.cp; if (!c) return;
    if (c === 'add') return addDialog(null);
    if (c === 'undo' && undo.length) { const old = undo.pop(); rows.length = 0; rows.push(...old); for (const r of rows) if (isCov(r) && !plan.cfg[r.kind]) r.on = false; render(); changed(); }
    if (c === 'all' || c === 'none') act(() => rows.forEach(r => { r.on = c === 'all' && !(isCov(r) && !picOf(r)); }));
    if (c === 'reset' && confirm('Go back to the order of the product structure? Your own pages are kept at the end; pictures on pages and turned pages are kept.')) {
      const style = PDF_STYLE, fresh = await catalogPlan(plan.m.id, { ignoreSaved: true }); PDF_STYLE = style;
      act(() => { const old = new Map(rows.map(r => [r.key, r])), own = rows.filter(r => r.kind === 'page'), nw = fresh.rows.map(r => { const o = old.get(r.key) || {}; return { ...r, rot: o.rot, image: o.image, text: o.text, pics: o.pics || [] }; }); nw.splice(nw.length - 1, 0, ...own); rows.length = 0; rows.push(...nw); });
    }
    if (c === 'make' || c === 'print') createCatalogPdf(plan.m.id, { plan, ...settings(), print: c === 'print' });
  };

  /* drag a line to another place, or drop pictures from the computer between the lines */
  const wrap = $('#cpwrap'); let dragI = -1;
  const mark = e => { $$('#cptb .dropb,#cptb .dropa').forEach(x => x.classList.remove('dropb', 'dropa')); const tr = e?.target.closest?.('tr[data-i]'); if (!tr) return null; const q = tr.getBoundingClientRect(), after = e.clientY > q.top + q.height / 2; tr.classList.add(after ? 'dropa' : 'dropb'); return { i: +tr.dataset.i, after }; };
  wrap.ondragstart = e => { const g = e.target.closest?.('.cpgrip'); if (!g) return e.preventDefault(); dragI = +g.closest('tr').dataset.i; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', 'page'); e.dataTransfer.setDragImage(g.closest('tr'), 10, 10); };
  wrap.ondragover = e => { e.preventDefault(); mark(e); const q = wrap.getBoundingClientRect(); if (e.clientY < q.top + 50) wrap.scrollTop -= 14; else if (e.clientY > q.bottom - 50) wrap.scrollTop += 14; };
  wrap.ondragend = () => { mark(); dragI = -1; };
  wrap.ondrop = e => { e.preventDefault(); const at = mark(e), f = picsOf(e.dataTransfer); mark(); if (f.length) addPages(f, at ? (at.after || !at.i ? at.i : at.i - 1) : null); else if (dragI >= 0 && at) moveTo(dragI, at.i, at.after); dragI = -1; };
  document.onpaste = e => { if (!$('#cptb')) { document.onpaste = null; return; } if (/INPUT|TEXTAREA/.test(e.target.tagName)) return; const f = picsOf(e.clipboardData); if (!f.length) return; e.preventDefault(); if ($('#pged')) $('#pged')._add(f); else addPages(f, null); };

  /* ---- one page, large: exactly as in the PDF; put pictures on it, move, size and turn them ---- */
  function openPage(row) {
    $('#pged')?.remove(); const box = document.createElement('div'); box.id = 'pged'; document.body.appendChild(box);
    box.innerHTML = `<div class="pgbar"><button class="btn" data-g="prev" title="Page before">‹</button><button class="btn" data-g="next" title="Next page">›</button><b id="pgt"></b><span class="grow"></span>
      <button class="btn pri" data-g="add">＋ Add picture</button><button class="btn" data-g="turn" title="Turn the whole page 90°">↻ Turn page</button><span class="pgsep"></span><button class="btn" data-g="prot" title="Turn the chosen picture">↻ Picture</button><button class="btn" data-g="pdel" title="Remove the chosen picture (Delete)">🗑 Picture</button><span class="pgsep"></span><button class="btn" data-g="undo">↶ Undo</button><button class="btn" data-g="close">✕ Close</button></div>
      <div class="pgstage"><div class="pgrot"><canvas></canvas><div class="pglay"></div></div></div><div class="pghint">Add pictures with the button, drop them here or paste with Ctrl+V · drag to move · drag the blue corner to change the size · Delete removes</div>`;
    let cur = null, p = 0, pg = null, scale = 1, sel = null, job = 0; const undo0 = undo.length, stage = $('.pgstage', box);
    const stops = () => rows.filter(r => r.on && r.pages).flatMap(r => [...Array(r.pages)].map((_, n) => [r, n]));
    const all = () => catalogGroup(rows.filter(r => r.on), cur).flatMap(r => (r.pics || []).map(q => ({ r, q }))).filter(x => x.q.p === p);
    const draw = async () => {
      const k = ++job, c = cur; catalogNumber(rows); $('#pgt', box).textContent = `Page ${c.page + p} · ${c.title}`;
      const out = await renderCatalogPdf({ ...plan, rows, interactive: opts.interactive, colored: opts.colored, order: opts.order, revisions: opts.revisions, photos: opts.photos }, edition || new Date().toISOString().slice(0, 7), () => {}, { only: c }).catch(er => { toast(er.message); });
      if (k !== job || !out || !box.isConnected) return; pg = out.pages[p]; if (!pg) return;
      pg.d = pg.d.filter(x => !x.placed);   // placed pictures are shown as movable things instead
      const side = pg.rot % 180, fw = stage.clientWidth - 40, fh = stage.clientHeight - 40; scale = Math.min(fw / (side ? pg.h : pg.w), fh / (side ? pg.w : pg.h));
      const cv = document.createElement('canvas'); await pdfPreview(cv, pg, out.images, pg.w * scale * Math.min(2, devicePixelRatio || 1)); if (k !== job) return;
      const R = $('.pgrot', box); $('canvas', R).replaceWith(cv); R.style.width = cv.style.width = pg.w * scale + 'px'; R.style.height = cv.style.height = pg.h * scale + 'px'; R.style.transform = `translate(-50%,-50%) rotate(${pg.rot}deg)`; layer();
    };
    const layer = () => {
      if (!pg) return; const L = $('.pglay', box); L.innerHTML = '';
      for (const { q } of all()) {
        const el = document.createElement('div'), w = q.w * pg.w * scale, h = w / q.ar, side = q.rot % 180; el.className = 'pgpic' + (q === sel ? ' sel' : ''); Object.assign(el.style, { left: q.x * pg.w * scale + 'px', top: q.y * pg.h * scale + 'px', width: w + 'px', height: h + 'px' });
        const im = new Image(); im.src = q.image; im.draggable = false; Object.assign(im.style, { width: (side ? h : w) + 'px', height: (side ? w : h) + 'px', transform: `translate(-50%,-50%) rotate(${q.rot || 0}deg)` }); el.append(im); if (q === sel) el.append(document.createElement('i')); el._q = q; L.append(el);
      }
      $('[data-g=prot]', box).disabled = $('[data-g=pdel]', box).disabled = !sel; $('[data-g=undo]', box).disabled = undo.length <= undo0;
    };
    const go = (r, n) => { cur = r; p = n; sel = null; draw(); };
    const move = d => { const s = stops(), t = s[s.findIndex(([r, n]) => r === cur && n === p) + d]; if (t) go(...t); };
    const edit = fn => { snap(); fn(); layer(); changed(); };
    const add = box._add = async files => {
      for (const im of await filePictures(files)) {
        const ar = im.w / im.h, w = Math.min(0.4, 0.5 * pg.h * ar / pg.w), n = all().length % 6;
        const q = { image: im.image, ...(im.text?.length ? { text: im.text } : {}), ar, w, x: (1 - w) / 2 + 0.03 * n, y: 0.25 + 0.03 * n, rot: 0, p }; edit(() => { (cur.pics ||= []).push(q); sel = q; });
      }
    };
    const del = () => { const x = sel && all().find(a => a.q === sel); if (x) edit(() => { x.r.pics.splice(x.r.pics.indexOf(sel), 1); sel = null; }); };
    const back = () => { if (undo.length <= undo0) return; const key = cur.key, old = undo.pop(); rows.length = 0; rows.push(...old); catalogNumber(rows); changed(); go(rows.find(r => r.key === key), p); };
    const close = () => { box.remove(); window.removeEventListener('keydown', key, true); window.removeEventListener('resize', draw); if ($('#cptb')) render(); };
    const key = e => {
      if (!$('#cptb')) return close(); if ($('#modal').open) return; if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return; const k = e.key;
      if (k === 'Escape') { e.preventDefault(); if (sel) { sel = null; layer(); } else close(); }
      else if (k === 'z' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); back(); }
      else if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); del(); }
      else if (k.startsWith('Arrow') && sel) { e.preventDefault(); const d = e.shiftKey ? 0.02 : 0.003; edit(() => { sel.x += k === 'ArrowLeft' ? -d : k === 'ArrowRight' ? d : 0; sel.y += k === 'ArrowUp' ? -d : k === 'ArrowDown' ? d : 0; }); }
      else if (k === 'ArrowLeft' || k === 'PageUp') move(-1); else if (k === 'ArrowRight' || k === 'PageDown') move(1);
    };
    window.addEventListener('keydown', key, true); window.addEventListener('resize', draw);
    box.onclick = async e => {
      const g = e.target.closest('[data-g]')?.dataset.g; if (!g) return;
      if (g === 'close') close(); if (g === 'prev') move(-1); if (g === 'next') move(1); if (g === 'pdel') del(); if (g === 'undo') back();
      if (g === 'add') add(await pickFiles(true)); if (g === 'turn') { snap(); rotate(cur); changed(); draw(); }
      if (g === 'prot' && sel) edit(() => { const w = sel.w * pg.w, h = w / sel.ar; sel.x += (w - h) / 2 / pg.w; sel.y += (h - w) / 2 / pg.h; sel.w = h / pg.w; sel.ar = 1 / sel.ar; sel.rot = ((sel.rot || 0) + 90) % 360; });
    };
    stage.onpointerdown = e => {
      const el = e.target.closest('.pgpic'); if (!el) { if (sel) { sel = null; layer(); } return; } e.preventDefault();
      const q = el._q, size = e.target.tagName === 'I', x0 = e.clientX, y0 = e.clientY, o = { ...q }, a = -pg.rot * Math.PI / 180; let moved = false; sel = q; layer(); try { stage.setPointerCapture(e.pointerId); } catch { }
      stage.onpointermove = v => {
        const dx = v.clientX - x0, dy = v.clientY - y0; if (!moved) { if (Math.abs(dx) + Math.abs(dy) < 3) return; moved = true; snap(); }
        const X = (dx * Math.cos(a) - dy * Math.sin(a)) / scale / pg.w, Y = (dx * Math.sin(a) + dy * Math.cos(a)) / scale / pg.h;
        if (size) q.w = Math.min(1.5, Math.max(0.03, o.w + (X + Y * pg.h * o.ar / pg.w) / 2)); else { q.x = Math.min(0.97, Math.max(0.03 - q.w, o.x + X)); q.y = Math.min(0.97, Math.max(0.03 - q.w * pg.w / q.ar / pg.h, o.y + Y)); } layer();
      };
      stage.onpointerup = stage.onpointercancel = () => { stage.onpointermove = stage.onpointerup = stage.onpointercancel = null; if (moved) changed(); };
    };
    stage.ondragover = e => e.preventDefault(); stage.ondrop = e => { e.preventDefault(); const f = picsOf(e.dataTransfer); if (f.length) add(f); };
    if (!row.on) act(() => { row.on = true; });   // a page that was not ticked has no place in the PDF: opening it ticks it
    catalogNumber(rows); go(row.pages ? row : catalogGroup(rows.filter(r => r.on), row).find(r => r.pages) || row, 0);
  }
}

/* =========================================================
   DATA IMPORT (Administration › Import data) — step 1: parts lists (BOM) from CSV or Excel (.xlsx)
   File name = where it goes:   <number>_<rev>.csv|xlsx        e.g. 1010010380_005.xlsx
                                <number>_top_<rev>.csv|xlsx    top level of a product, e.g. 1010032931_top_008.csv
   ========================================================= */
const bomRev = r => (r === null || r === undefined || String(r).trim() === '' || /^[-—–]$/.test(String(r).trim())) ? null : /^\d+$/.test(String(r).trim()) ? String(r).trim().padStart(3, '0') : String(r).trim().toUpperCase();
function parseBomName(fn) {
  const base = String(fn).replace(/\.(csv|xlsx)$/i, '').trim();
  const m = base.match(/^(\d{3,20})(?:[\s_\-]+(top))?[\s_\-]+(?:rev\.?[\s_\-]*)?([0-9A-Z]{1,3})$/i);
  return m ? { number: m[1], top: !!m[2], rev: bomRev(m[3]) } : null;
}
// columns we agreed on (header row may be English or Danish); more can be added here later
const BOM_COLS = {
  pos: ['item', 'pos', 'position', 'itemno', 'nr', 'no'],
  qty: ['qty', 'antal', 'quantity', 'stk', 'amount'],
  partNo: ['partnumber', 'partno', 'partnr', 'varenummer', 'varenr', 'vare', 'number', 'articleno', 'artikelnr'],
  rev: ['rev', 'revision', 'revnr'],
  descriptionDA: ['descriptiondk', 'descriptionda', 'beskrivelsedk', 'beskrivelseda', 'danish', 'dansk'],
  parent: ['parentitemno', 'parentitem', 'parentno', 'parent', 'parentnumber', 'overordnet'],
  description: ['description', 'beskrivelse', 'desc', 'betegnelse', 'text', 'tekst', 'name', 'navn'],
};
const colNorm = s => String(s ?? '').toLowerCase().replace(/[\s._\-#:]/g, '');

// ---- readers ----
function decodeText(buf) {   // Excel's "CSV (semicolon)" in Denmark is usually Windows-1252, newer ones UTF-8
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, ''); }
  catch { return new TextDecoder('windows-1252').decode(buf); }
}
function parseCsv(text) {
  const first = text.split(/\r?\n/).find(l => l.trim()) || '';
  const d = [';', '\t', ','].map(c => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === d) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
async function unzipEntries(buf) {   // tiny .zip reader (an .xlsx is a zip of XML files)
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Not a valid .xlsx file');
  const files = new Map(); let p = dv.getUint32(eocd + 16, true);
  for (let k = 0, n = dv.getUint16(eocd + 10, true); k < n && dv.getUint32(p, true) === 0x02014b50; k++) {
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    files.set(new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nl)), { method: dv.getUint16(p + 10, true), csize: dv.getUint32(p + 20, true), off: dv.getUint32(p + 42, true) });
    p += 46 + nl + xl + cl;
  }
  return async name => {
    const f = files.get(name); if (!f) return null;
    const start = f.off + 30 + dv.getUint16(f.off + 26, true) + dv.getUint16(f.off + 28, true), data = buf.subarray(start, start + f.csize);
    if (f.method === 0) return new TextDecoder().decode(data);
    if (f.method !== 8) throw new Error('Unsupported compression inside the .xlsx');
    return new TextDecoder().decode(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  };
}
async function readXlsx(arrayBuffer) {   // first worksheet → array of rows (strings)
  const read = await unzipEntries(new Uint8Array(arrayBuffer)), X = s => new DOMParser().parseFromString(s || '<x/>', 'application/xml');
  const tags = (node, t) => [...node.getElementsByTagNameNS('*', t)];
  const wb = X(await read('xl/workbook.xml')), sheet = tags(wb, 'sheet')[0];
  const rid = sheet?.getAttribute('r:id') || sheet?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
  let target = 'xl/worksheets/sheet1.xml';
  const rels = await read('xl/_rels/workbook.xml.rels');
  if (rels && rid) for (const r of tags(X(rels), 'Relationship')) if (r.getAttribute('Id') === rid) { const t = r.getAttribute('Target'); target = t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\//, ''); }
  const ssx = await read('xl/sharedStrings.xml');
  const shared = ssx ? tags(X(ssx), 'si').map(si => tags(si, 't').map(t => t.textContent).join('')) : [];
  const col = ref => [...ref.replace(/\d+/g, '').toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  return tags(X(await read(target)), 'row').map(r => {
    const row = []; let ci = 0;
    for (const c of tags(r, 'c')) {
      const ref = c.getAttribute('r'); if (ref) ci = col(ref);
      const t = c.getAttribute('t'), v = tags(c, 'v')[0]?.textContent ?? '';
      row[ci] = t === 's' ? shared[+v] ?? '' : t === 'inlineStr' ? tags(c, 't').map(x => x.textContent).join('') : v;
      ci++;
    }
    return Array.from(row, x => x ?? '');
  });
}
function bomFromRows(rows) {
  for (let h = 0; h < Math.min(rows.length, 15); h++) {
    const idx = {};
    (rows[h] || []).forEach((c, i) => { const n = colNorm(c); for (const [k, al] of Object.entries(BOM_COLS)) if (idx[k] === undefined && al.includes(n)) idx[k] = i; });
    if (idx.partNo === undefined || idx.qty === undefined) continue;
    const lines = [], errors = [];
    rows.slice(h + 1).forEach((r, k) => {
      const get = key => idx[key] === undefined ? '' : String(r[idx[key]] ?? '').trim();
      let partNo = get('partNo').replace(/\.0+$/, ''); if (!partNo) return;
      const qtyS = get('qty'), qty = Number(qtyS.replace(',', '.'));
      if (!qtyS || !Number.isFinite(qty)) errors.push(`Row ${h + k + 2}: QTY “${qtyS}” is not a number (${partNo})`);
      lines.push({ pos: get('pos').replace(/\.0+$/, '') || String(lines.length + 1), qty, partNo, rev: bomRev(get('rev').replace(/\.0+$/, '')), description: get('description'), descriptionDA: get('descriptionDA'), parent: get('parent').replace(/\.0+$/, '') });
    });
    const found = Object.keys(idx).map(k => ({ pos: 'ITEM', qty: 'QTY', partNo: 'PART NUMBER', rev: 'REV', description: 'DESCRIPTION', descriptionDA: 'DESCRIPTION (DK)', parent: 'PARENT' })[k]);
    return { lines, errors, columns: found };
  }
  throw new Error('No header row found — the file needs at least the columns PART NUMBER (or VARENUMMER) and QTY (or ANTAL)');
}
async function readBomFile(file) {
  const buf = await file.arrayBuffer();
  const rows = /\.xlsx$/i.test(file.name) ? await readXlsx(buf) : parseCsv(decodeText(buf));
  return bomFromRows(rows);
}
const bomToCsv = items => ['ITEM;QTY;PART NUMBER;REV;DESCRIPTION', ...items.map(i => [i.pos, String(i.qty).replace('.', ','), i.partNo, i.rev || '', i.part?.description ?? i.description ?? ''].map(v => /[;"\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v).join(';'))].join('\r\n');

// ---- the import sheet ----
async function adminImport(head) {
  const [drawings, parts] = await Promise.all([api('/api/admin/drawings'), api('/api/admin/parts')]);
  const partSet = new Set(parts.map(p => p.partNo)), partDesc = new Map(parts.map(p => [p.partNo, String(p.description || '').trim()])), byId = new Map(drawings.map(d => [d.id, d]));
  const jobs = [];
  $('#view').innerHTML = `<div class="card">${head}
    <h3 style="margin:4px 0 6px">Step 1 — Parts lists (BOM)</h3>
    <p class="small">Upload <b>.csv</b> or <b>.xlsx</b> (Excel). The <b>file name</b> says where the BOM goes:</p>
    <table class="uptab" style="max-width:760px"><tr><th>File name</th><th>Goes to</th></tr>
      <tr><td><code>1010010380_005.xlsx</code></td><td>Parts list of <b>1010010380 rev 005</b></td></tr>
      <tr><td><code>1010032931_top_008.csv</code></td><td><b>Top level</b> of a product, rev 008 — choose: New product · Overwrite · New revision</td></tr></table>
    <p class="small" style="margin-top:8px">Columns (first row = headers, English or Danish): <b>ITEM</b> (POS) · <b>QTY</b> (ANTAL) · <b>PART NUMBER</b> (VARENUMMER) · <b>REV</b> (only for sub-assemblies — links to exactly that number_rev) · <b>DESCRIPTION</b> (BESKRIVELSE). Separator ; or , is detected. Part numbers that do not exist yet are created with the description from the file (price 0, marked “new”).</p>
    <div class="toolbar"><button class="btn" data-imp="tpl">⬇ Download template (CSV)</button></div>
    <label class="drop" id="bomdrop"><input type="file" id="bomfiles" accept=".csv,.xlsx" multiple hidden>
      <b>Drop BOM files here</b> or click to choose · .csv / .xlsx</label>
    <div id="bomjobs"></div>
    <h3 style="margin:22px 0 6px">Import history</h3><div id="implog" class="small muted">Loading…</div></div>`;
  const render = () => { $('#bomjobs').innerHTML = jobs.map((j, i) => jobCard(j, i)).join(''); };
  const modeName = { create: 'new revision', overwrite: 'overwritten', newproduct: 'new product', newrev: 'new top revision' };
  const loadLog = async () => {
    const log = await api('/api/admin/import/log').catch(() => []);
    $('#implog').outerHTML = log.length ? `<div id="implog" style="max-height:40vh;overflow:auto"><table class="uptab"><thead><tr><th>When</th><th>File</th><th>Went to</th><th>Action</th><th class="num">Lines</th><th class="num">New parts</th><th class="num">Descriptions</th><th>By</th></tr></thead><tbody>${log.map(e => `<tr><td class="nowrap">${esc(new Date(e.at).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' }))}</td><td><b>${esc(e.file || '—')}</b></td><td><a href="#/catalog/${esc(e.id)}">${esc(e.number)} rev ${esc(e.rev)}</a>${e.top ? ' <span class="badge b-info">top</span>' : ''}</td><td>${esc(modeName[e.mode] || e.mode)}</td><td class="num">${e.lines}</td><td class="num">${e.createdParts || ''}</td><td class="num">${e.descChanged || ''}</td><td>${esc(e.by || '')}</td></tr>`).join('')}</tbody></table></div>` : '<div id="implog" class="small muted">No files imported yet.</div>';
  };
  loadLog();
  const jobCard = (j, i) => {
    if (j.error) return `<div class="impcard bad"><div class="imphead"><b>${esc(j.file)}</b><span class="badge b-bad">error</span><span style="flex:1"></span><button class="btn sm" data-imp="drop" data-i="${i}">Remove</button></div><div class="err small">${esc(j.error)}</div></div>`;
    if (j.done) return `<div class="impcard ok"><div class="imphead"><b>${esc(j.file)}</b><span class="badge b-ok">✓ imported</span><span>${esc(j.number)} rev ${esc(j.rev)}${j.top ? ' · top level' : ''}</span><span style="flex:1"></span><a class="btn sm" href="#/catalog/${j.done.id}">Open</a></div>
      <div class="small muted">${j.done.lines} lines · ${j.done.linked} linked sub-assemblies${j.done.createdParts.length ? ` · ${j.done.createdParts.length} new part numbers created` : ''}${j.done.descChanged?.length ? ` · ${j.done.descChanged.length} description${j.done.descChanged.length > 1 ? 's' : ''} updated` : ''}${j.done.product ? ` · product “${esc(j.done.product)}”` : ''}</div></div>`;
    const d = j.diff, opts = j.top ? topOptions(j) : null;
    return `<div class="impcard ${j.existing ? 'warn' : ''}"><div class="imphead"><b>${esc(j.file)}</b>
        <span>→ <b>${esc(j.number)} rev ${esc(j.rev)}</b>${j.top ? ` <span class="badge b-info" ${j.autoTop ? 'title="Recognised as the top level of a product (its number is a product top)"' : ''}>TOP LEVEL${j.autoTop ? ' (recognised)' : ''}</span>` : ''}</span>
        ${j.existing ? '<span class="badge b-warn">⚠ already exists</span>' : '<span class="badge b-ok">new</span>'}<span style="flex:1"></span>
        <button class="btn sm" data-imp="view" data-i="${i}">👁 View ${j.existing ? 'and compare ' : ''}BOM</button></div>
      <div class="small">${j.lines.length} lines · ${j.subs} sub-assemblies (${j.linked} linked to a drawing) · ${j.newParts.length ? `<b>${j.newParts.length} new part numbers</b> will be created` : 'all part numbers exist'}${j.descChanges.length ? ` · <b>${j.descChanges.length} description${j.descChanges.length > 1 ? 's' : ''} will be updated</b> <span class="muted">(${j.descChanges.slice(0, 3).map(l => esc(l.partNo) + ': “' + esc(l.description) + '”').join(', ')}${j.descChanges.length > 3 ? ' …' : ''})</span>` : ''}
        ${d ? ` · compared with the current BOM: <span class="dplus">+${d.added}</span> <span class="dminus">−${d.removed}</span> <span class="dchg">~${d.changed}</span> <span class="muted">(${d.same} unchanged)</span>` : ''}</div>
      ${j.errors.length ? `<div class="err small">${j.errors.slice(0, 5).map(esc).join('<br>')}${j.errors.length > 5 ? `<br>… ${j.errors.length - 5} more` : ''}</div>` : ''}
      ${j.existing && !j.top ? `<p class="small warnline">${esc(j.number)} rev ${esc(j.rev)} already exists with ${j.existing.lines} lines. Check it with “View and compare BOM”, then overwrite or cancel.</p>` : ''}
      ${opts ? `<div class="topopts">${opts.map(o => `<label class="${o.ok ? '' : 'dis'}" title="${esc(o.why || '')}"><input type="radio" name="mode${i}" value="${o.mode}" ${o.ok ? '' : 'disabled'} ${j.mode === o.mode ? 'checked' : ''} data-mode="${i}"> <b>${o.label}</b> <span class="muted small">${esc(o.ok ? o.hint : o.why)}</span></label>`).join('')}
        ${j.mode === 'newproduct' ? `<label class="small">Product name <input data-pname="${i}" value="${esc(j.productName)}" style="width:280px"></label>` : ''}</div>` : ''}
      ${!j.existing && !j.top ? `<label class="small">Title <input data-title="${i}" value="${esc(j.title)}" style="width:320px"></label>` : ''}
      <div class="toolbar" style="margin:8px 0 0"><button class="btn" data-imp="drop" data-i="${i}">Cancel</button>
        <button class="btn ${j.existing && (!j.top || j.mode === 'overwrite') ? 'bad' : 'pri'}" data-imp="go" data-i="${i}" ${j.errors.length || (j.top && !j.mode) ? 'disabled' : ''}>${j.mode === 'overwrite' ? '⚠ Overwrite' : j.mode === 'newproduct' ? 'Create product' : j.mode === 'newrev' ? 'Create new revision' : 'Import'}</button></div></div>`;
  };
  const topOptions = j => {
    const product = CATALOG.find(m => m.overview?.number === j.number);
    return [
      { mode: 'newproduct', label: 'New product', ok: !j.existing && !product, hint: 'creates a new product with this BOM as its top level', why: j.existing ? 'this number_rev already exists' : `${j.number} is already the top of “${product?.name}”` },
      { mode: 'overwrite', label: 'Overwrite', ok: !!j.existing, hint: `replaces the parts list of ${j.number} rev ${j.rev}`, why: 'this number_rev does not exist yet' },
      { mode: 'newrev', label: 'New revision', ok: !j.existing && !!product, hint: product ? `becomes the new top of “${product.name}” (rev ${product.overview.rev} is kept)` : '', why: j.existing ? 'this number_rev already exists — use Overwrite' : `${j.number} is not the top of any product yet` },
    ];
  };
  const addFiles = async files => {
    for (const f of files) {
      const meta = parseBomName(f.name), job = { file: f.name };
      if (!/\.(csv|xlsx)$/i.test(f.name)) job.error = 'Only .csv and .xlsx files (save old .xls files as .xlsx)';
      else if (!meta) job.error = 'File name must be <number>_<rev> or <number>_top_<rev>, e.g. 1010010380_005.csv';
      else {
        Object.assign(job, meta);
        try {
          const { lines, errors } = await readBomFile(f);
          if (!lines.length) throw new Error('No BOM lines found under the header row');
          const wrongParent = [...new Set(lines.map(l => l.parent).filter(p => p && p !== meta.number))];
          if (wrongParent.length) errors.push(`Parent_Itemno is ${wrongParent.join(', ')} but the file name says ${meta.number} — check the file`);
          if (!meta.top) { const t = drawings.find(x => x.overview && x.number === meta.number); if (t) { meta.top = true; job.top = true; job.autoTop = true; } }
          const id = `${meta.number}_${meta.rev}`, ex = byId.get(id);
          Object.assign(job, { lines, errors, id, existing: ex || null, newParts: [...new Set(lines.map(l => l.partNo).filter(pn => !partSet.has(pn)))], descChanges: lines.filter(l => l.description && partDesc.has(l.partNo) && partDesc.get(l.partNo) !== l.description),
            subs: lines.filter(l => l.rev || drawings.some(x => x.number === l.partNo)).length, linked: lines.filter(l => l.rev ? byId.has(`${l.partNo}_${l.rev}`) : drawings.some(x => x.number === l.partNo)).length,
            title: drawings.find(x => x.number === meta.number)?.title || parts.find(p => p.partNo === meta.number)?.description || '' });
          job.productName = job.title || meta.number;
          if (ex) { job.current = await api('/api/assemblies/' + id); job.diff = bomDiff(job.current.items, lines).count; }
          if (meta.top) { const o = topOptions(job).filter(x => x.ok); job.mode = o.length === 1 && o[0].mode !== 'overwrite' ? o[0].mode : null; }
          else job.mode = ex ? 'overwrite' : 'create';
        } catch (er) { job.error = er.message; }
      }
      jobs.push(job);
    }
    render();
  };
  const drop = $('#bomdrop');
  $('#bomfiles').onchange = e => { addFiles([...e.target.files]); e.target.value = ''; };
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); addFiles([...e.dataTransfer.files]); };
  $('#view').oninput = e => {
    const t = e.target;
    if (t.dataset.title !== undefined) jobs[+t.dataset.title].title = t.value;
    if (t.dataset.pname !== undefined) jobs[+t.dataset.pname].productName = t.value;
  };
  $('#view').onchange = e => { const t = e.target; if (t.dataset.mode !== undefined) { jobs[+t.dataset.mode].mode = t.value; render(); } };
  $('#view').onclick = async e => {
    const b = e.target.closest('[data-imp]'); if (!b) return;
    const a = b.dataset.imp, j = jobs[+b.dataset.i];
    if (a === 'tpl') { e.preventDefault(); download('1010099999_001.csv', '﻿ITEM;QTY;PART NUMBER;REV;DESCRIPTION\r\n1;2;1010008909;;Belt roller Ø75 PEH\r\n2;1;1010010380;000;Belt frame SG, complete\r\n3;12;2010001120;;M24 nut FZV\r\n'); }
    if (a === 'drop') { jobs.splice(+b.dataset.i, 1); render(); }
    if (a === 'view') showBomCompare(j);
    if (a === 'go') {
      if (j.mode === 'overwrite' && !confirm(`Overwrite the parts list of ${j.number} rev ${j.rev}?\nCurrent: ${j.existing.lines} lines → file: ${j.lines.length} lines.\nDrawing and balloons are kept.`)) return;
      b.disabled = true;
      try {
        j.done = await api('/api/admin/import/bom', { body: { file: j.file, number: j.number, rev: j.rev, top: j.top, mode: j.mode, title: j.title, productName: j.productName, lines: j.lines } });
        CATALOG = await api('/api/catalog'); toast(`Imported ${j.number} rev ${j.rev}`);
        const fresh = await api('/api/admin/drawings'); byId.clear(); fresh.forEach(d => byId.set(d.id, d)); drawings.splice(0, drawings.length, ...fresh);
        j.done.createdParts.forEach(pn => partSet.add(pn)); (j.done.descChanged || []).forEach(x => partDesc.set(x.partNo, x.to)); loadLog();
      } catch (er) { toast(er.message); b.disabled = false; }
      render();
    }
  };
}
function bomDiff(curItems, lines) {   // compare by item + part number
  const key = x => `${x.pos}|${x.partNo}`, cur = new Map(curItems.map(i => [key(i), i])), nw = new Map(lines.map(l => [key(l), l]));
  const rows = [], count = { added: 0, removed: 0, changed: 0, same: 0 };
  for (const l of lines) {
    const c = cur.get(key(l));
    if (!c) { rows.push({ st: 'added', n: l }); count.added++; }
    else {
      const f = { qty: +c.qty !== +l.qty, rev: (c.rev || null) !== (l.rev || null), desc: !!l.description && l.description !== String(c.part?.description || '').trim() };
      if (f.qty || f.rev || f.desc) { rows.push({ st: 'changed', n: l, c, f }); count.changed++; } else { rows.push({ st: 'same', n: l, c }); count.same++; }
      continue;
    }
  }
  for (const c of curItems) if (!nw.has(key(c))) { rows.push({ st: 'removed', c }); count.removed++; }
  return { rows, count };
}
function showBomCompare(j) {
  const sub = l => l?.rev ? `${esc(l.rev)}` : '<span class="muted">—</span>';
  const label = { added: '+ new line', removed: '− removed', changed: '~ changed', same: '' };
  const rows = j.current ? bomDiff(j.current.items, j.lines).rows : j.lines.map(n => ({ st: 'added', n }));
  modal(`<div class="mh">${esc(j.number)} rev ${esc(j.rev)} — ${j.current ? 'current BOM vs. file' : 'BOM in the file'}</div><div class="mb">
    ${j.current ? `<p class="small">Left: what is in the system now (${j.current.items.length} lines). Right: the file <b>${esc(j.file)}</b> (${j.lines.length} lines). Changes are coloured.</p>` : ''}
    <div style="max-height:62vh;overflow:auto"><table class="cmp"><thead><tr><th>Item</th><th>Part no.</th>${j.current ? '<th>Qty now</th><th>Rev now</th>' : ''}<th>Qty${j.current ? ' file' : ''}</th><th>Rev${j.current ? ' file' : ''}</th><th>Description</th><th></th></tr></thead><tbody>
    ${rows.map(r => { const x = r.n || r.c, desc = r.f?.desc ? `<s class="muted">${esc(r.c.part?.description || '')}</s> → <b>${esc(r.n.description)}</b>` : esc(r.n?.description || r.c?.part?.description || '');
      return `<tr class="st-${j.current ? r.st : 'same'}"><td>${esc(x.pos)}</td><td>${esc(x.partNo)}${r.n && j.newParts.includes(r.n.partNo) ? ' <span class="badge b-warn">new part</span>' : ''}</td>
        ${j.current ? `<td class="num">${r.c ? esc(r.c.qty) : ''}</td><td>${r.c ? sub(r.c) : ''}</td>` : ''}<td class="num">${r.n ? esc(r.n.qty) : ''}</td><td>${r.n ? sub(r.n) : ''}</td><td>${desc}</td><td class="small">${j.current ? label[r.st] + (r.f ? ' (' + Object.keys(r.f).filter(k => r.f[k]).map(k => ({ qty: 'qty', rev: 'rev', desc: 'description' })[k]).join(', ') + ')' : '') : ''}</td></tr>`; }).join('')}
    </tbody></table></div></div>
    <div class="mf">${j.current ? `<button type="button" class="btn" id="cmpcsv">⬇ Current BOM as CSV</button>` : ''}<button type="button" class="btn" data-act="close">Close</button></div>`);
  $('#cmpcsv')?.addEventListener('click', () => download(`${j.number}_${j.rev}_current.csv`, '﻿' + bomToCsv(j.current.items)));
}

/* ---------------- Recycle bin (Administration › Deleted) ---------------- */
async function adminTrash(head) {
  const list = await api('/api/admin/trash');
  const kind = { assembly: 'Drawing (whole revision)', sheet: 'Drawing page', picture: 'Part picture', product: 'Product (card)', pdfkey: 'Combined product (configurator)' };
  const when = d => new Date(d).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' });
  $('#view').innerHTML = `<div class="card">${head}
    <p class="muted small">Deleted products, drawings, drawing pages and part pictures are kept here for 30 days. <b>Restore</b> puts them back exactly where they were; after 30 days they are removed for good.</p>
    ${list.length ? `<table class="trashtab"><thead><tr><th></th><th>What</th><th>Type</th><th>Deleted</th><th>By</th><th>Removed for good</th><th></th></tr></thead><tbody>${list.map(e => `<tr>
      <td>${e.preview ? `<img class="tthumb" src="${esc(e.preview)}" alt="">` : ''}</td>
      <td><b>${esc(e.label)}</b>${e.type === 'assembly' ? `<div class="small muted">${e.pages} page${e.pages === 1 ? '' : 's'} · ${e.lines} BOM lines</div>` : ''}</td>
      <td class="small">${kind[e.type] || e.type}</td><td class="nowrap small">${when(e.at)}</td><td class="small">${esc(e.by || '')}</td><td class="nowrap small muted">${when(e.expires)}</td>
      <td class="nowrap"><button class="btn pri" data-tr="${e.tid}">↺ Restore</button> <button class="btn" data-tdel="${e.tid}" title="Delete for good now">✖</button></td></tr>`).join('')}</tbody></table>` : '<p class="muted" style="padding:20px 0">The bin is empty.</p>'}</div>`;
  $('#view').onclick = async e => {
    const r = e.target.closest('[data-tr]'), d = e.target.closest('[data-tdel]');
    if (r) { try { const x = await api(`/api/admin/trash/${r.dataset.tr}/restore`, { body: {} }); CATALOG = await api('/api/catalog'); SETTINGS = (await api('/api/me')).settings; toast('Restored: ' + x.restored); } catch (er) { toast(er.message); } adminTrash(head); }
    if (d) { if (!confirm('Delete this for good? It cannot be restored afterwards.')) return; try { await api(`/api/admin/trash/${d.dataset.tdel}/delete`, { body: {} }); toast('Deleted for good'); } catch (er) { toast(er.message); } adminTrash(head); }
  };
}

/* =========================================================
   FORSIDE (front page) — one card per product with a real photo; click opens its top level
   ========================================================= */
const productPhoto = m => m.photo || m.overview?.image || m.fallback || null;
function productsSorted(all = false) {
  return CATALOG.filter(m => all || !m.hidden).slice().sort((x, y) => (x.order || 0) - (y.order || 0) || String(x.name).localeCompare(String(y.name)));
}
function forsideCards(list, cfg, asCustomer = !has('admin.drawings'), side = false) {   // the product cards; cfg = settings.forside
  const D = ForsideDesign.get(cfg);
  return list.map(m => { const shut = m.locked && asCustomer, tag = shut ? 'div' : 'a', E = ForsideDesign.card(D, m.id, side), st = ForsideDesign.cardVars(E);
    return `<${tag} class="pcard${m.hidden ? ' phidden' : ''}${m.locked ? ' plocked' : ''}${E.side ? ' pside' : ''}${E.titleTop && !E.side ? ' ctop' : ''}${E.upper ? ' cupper' : ''}${E.line ? ' cline' : ''}" data-pc="${esc(m.id)}" ${st ? `style="${esc(st)}"` : ''} ${shut ? `title="${esc(D.locked.note || D.locked.label)}"` : `href="${m.overviewId ? '#/catalog/' + esc(m.overviewId) : '#/product/' + esc(m.id)}" title="${m.overviewId ? 'Open the structure of ' : 'Open '}${esc(m.name)}"`}>
      ${E.titleTop && !E.side ? `<div class="phead"><b>${esc(m.name)}</b></div>` : ''}<div class="pphoto">${productPhoto(m) ? `<img src="${esc(productPhoto(m))}" alt="" loading="lazy">` : '<span class="pnone">⚙</span>'}${m.locked && D.locked.icon ? '<span class="plock">🔒</span>' : ''}${!shut && has('catalog.makepdf') ? Object.values(SETTINGS?.pdfKeys || {}).filter(x => (x.products?.includes(m.id) || x.id === m.id) && x.roots?.length).map((x, n) => `<span class="pkeytab" style="top:${6 + n * 20}px" data-pkey="${esc(x.id)}" title="Create the catalogue PDF ${esc(x.name)} (key ${esc(x.key)})">📄 ${esc(x.key)}</span>`).join('') : ''}${m.pdf && has('catalog.pdf') && !shut ? `<span class="pdftab" data-pdf="${esc(m.id)}" title="Open the original spare parts book (PDF)">PDF</span>` : ''}</div>
      <div class="pbody">${m.series ? `<div class="pseries">${esc(m.series)}</div>` : ''}${E.titleTop && !E.side ? '' : `<b>${esc(m.name)}</b>`}${m.hidden && D.hidden.show && D.hidden.label ? ` <span class="badge b-warn">${esc(D.hidden.label)}</span>` : ''}${m.locked && D.locked.label ? ` <span class="badge b-gray plockb">${esc(D.locked.label)}</span>` : ''}
        ${m.description && E.showText ? `<p>${esc(m.description)}</p>` : ''}${m.locked && D.locked.note ? `<div class="pnote">${esc(D.locked.note)}</div>` : ''}</div></${tag}>`; }).join('');
}
const forsideAttrs = cfg => { const D = ForsideDesign.get(cfg); return `class="forside${D.shadow ? '' : ' noshadow'}${D.upper ? ' tupper' : ''}${D.line ? ' tline' : ''}" style="${ForsideDesign.vars(cfg)}"`; };
/* the cards: one after the other, or in their own places with empty places between them (edit = Forside designer) */
function forsideBody(list, cfg, edit = false) {
  const D = ForsideDesign.get(cfg); const fix = D.cardH ? ' ffix' : ''; if (D.layout !== 'free') return `<div class="pgrid${fix}">${forsideCards(list, cfg)}</div>`;
  const A = ForsideDesign.arrange(list, cfg, edit ? 1 : 0), taken = new Set(), at = ([c, r, w, h]) => `style="--a:${r + 1}/${c + 1}/span ${h}/span ${w}"`;
  const cell = ({ id, m, mod, box }) => { for (let c = box[0]; c < box[0] + box[2]; c++) for (let r = box[1]; r < box[1] + box[3]; r++) taken.add(c + ',' + r);
    return `<div class="fslot${mod ? ' fmod f' + mod.type : ''}${box[3] > 1 ? ' ftall' : ''}${D.cardH || Array.from({ length: box[3] }, (_, i) => box[1] + i).some(r => D.rowH[r]) ? ' ffix' : ''}" ${at(box)} ${edit ? `data-slot="${box}" data-it="${esc(id)}"` : ''}>${m ? forsideCards([m], cfg, undefined, D.colCard[box[0]] === 'side') : mod.type === 'title' ? `<h3 class="fcolh"><span>${esc(mod.text) || (edit ? 'Title' : '&nbsp;')}</span></h3>` : edit ? 'space' : ''}</div>`; };
  let html = A.items.map(cell).join('');
  if (edit) for (let r = 0; r < A.n; r++) for (let c = 0; c < D.cols; c++) if (!taken.has(c + ',' + r)) html += `<div class="fslot fempty" ${at([c, r, 1, 1])} data-slot="${c},${r},1,1">empty</div>`;
  return `<div class="ffree" style="--rows:${A.rows.join(' ')}">${html}</div>
    ${A.rest.length || edit ? `<div class="frest" ${edit ? 'data-slot="rest"' : ''}>${D.rest && A.rest.length ? `<h3 class="fcolh"><span>${esc(D.rest)}</span></h3>` : ''}<div class="pgrid${fix}">${forsideCards(A.rest, cfg)}</div></div>` : ''}`;
}
function forsideHtml(cfg, edit = false) {
  const list = PkNav.all(has('admin.drawings'));   // products and combined products
  return `<div ${forsideAttrs(cfg)}>
    ${list.length ? forsideBody(list, cfg, edit) : '<div class="card muted">No products yet.</div>'}</div>`;
}
/* a yellow note that floats over the page at the left: only its icon until you click it, and it takes no room in the page */
const ynote = (id, icon, title, html, cls = '') => `<div class="ynote ${cls}${sessionStorage.getItem('yn:' + id) ? ' open' : ''}" data-yn="${esc(id)}"><button type="button" class="ynb" title="${esc(title)}" aria-label="${esc(title)}" aria-expanded="${!!sessionStorage.getItem('yn:' + id)}">${icon}</button><div class="ynx">${html}</div></div>`;
document.addEventListener('click', e => { const b = e.target.closest('.ynb'), n = b?.closest('.ynote'); if (!n) return; const on = n.classList.toggle('open'); b.setAttribute('aria-expanded', on); if (on) sessionStorage.setItem('yn:' + n.dataset.yn, '1'); else sessionStorage.removeItem('yn:' + n.dataset.yn); });
new ResizeObserver(([x]) => document.documentElement.style.setProperty('--head-h', Math.round(x.target.offsetHeight) + 'px')).observe($('header'));   // the note starts right under the top bar
/* the front page as another account type sees it: the choice is shared with the Forside designer (this browser tab only) */
const asOptions = (roles, as) => roles.map(r => `<option value="${esc(r.id)}" ${r.id === as?.id ? 'selected' : ''}>${esc(r.name)}${r.id === ME.role ? ' (you)' : ''}</option>`).join('');
async function viewForside() {
  const hash = location.hash, roles = has('admin.users') && toolOn('fdviewas') ? await api('/api/admin/roles').catch(() => []) : []; if (location.hash !== hash) return;
  const as = roles.find(r => r.id === sessionStorage.getItem('fdAs')) || roles.find(r => r.id === ME.role), other = as && as.id !== ME.role;
  sessionStorage.removeItem('pkSet');
  $('#view').innerHTML = (roles.length ? ynote('fdAs', '👁', `See the front page as${other ? ' (now: ' + as.name + ')' : ''}`, `<label>See the front page as <select id="fsas">${asOptions(roles, as)}</select></label>${other ? `<span class="small">This is what “${esc(as.name)}” sees. You are still signed in as ${esc(ME.name)}.</span><button type="button" class="btn sm" id="fsback">Back to my view</button>` : ''}`, 'fdas') : '')
    + (has('admin.drawings') && !other ? '<a class="ynote yedit" href="#/admin/forside">✏ Edit front page</a>' : '')   // floats under the eye, always open, takes no room
    + seeAs(other ? as : null, () => forsideHtml(SETTINGS?.forside));
  const go = id => { sessionStorage.setItem('fdAs', id); viewForside(); };
  if ($('#fsas')) $('#fsas').onchange = e => go(e.target.value); if ($('#fsback')) $('#fsback').onclick = e => { e.preventDefault(); go(ME.role); };
  $('#view').onclick = e => {
    const kt = e.target.closest('[data-pkey]'); if (kt) { e.preventDefault(); e.stopPropagation(); createKeyPdf(kt.dataset.pkey, { download: true }); return; }
    const t = e.target.closest('[data-pdf]'); if (!t) return; e.preventDefault(); e.stopPropagation(); openPdf(CATALOG.find(m => m.id === t.dataset.pdf)); };
}

/* original spare parts book of a product: opens in a new tab (online demo: decrypted in the browser) */
async function openPdf(m) {   // the original parts book is on the maker's website: open its page in a new tab
  if (!m?.pdf) return;
  if (!/^https:\/\//.test(m.pdf)) { toast('No link to the parts book'); return; }
  const w = window.open(m.pdf, '_blank', 'noopener,noreferrer');
  if (!w) toast('The browser blocked the new tab — allow pop-ups for this site');
}

/* a product without imported drawings: photo, name and its PDF — nothing below */
async function viewProduct(id) {
  const m = CATALOG.find(x => x.id === id); if (!m && SETTINGS?.pdfKeys?.[id]) return PkNav.view(id); if (!m) { location.hash = '#/catalog'; return; }
  if (m.overviewId) { location.hash = '#/catalog/' + m.overviewId; return; }
  $('#view').innerHTML = `<div class="forside"><div class="fhead"><a href="#/catalog">‹ All products</a></div>
    <div class="card prodone"><div class="pphoto big">${productPhoto(m) ? `<img src="${esc(productPhoto(m))}" alt="">` : '<span class="pnone">⚙</span>'}</div>
      <div>${m.series ? `<div class="pseries">${esc(m.series)}</div>` : ''}<h2>${esc(m.name)}</h2>${m.description ? `<p class="muted">${esc(m.description)}</p>` : ''}
        ${m.pdf && has('catalog.pdf') ? '<button class="btn pri" data-pdf1>📄 Open the spare parts book (PDF)</button>' : ''}</div></div></div>`;
  const b = $('[data-pdf1]'); if (b) b.onclick = () => openPdf(m);
}

/* picture file → JPEG data URL, longest side max px */
function fileToJpeg(file, max = 1400) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => { const im = new Image(); im.onload = () => {
      const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
      c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
      res(c.toDataURL('image/jpeg', 0.86)); }; im.onerror = () => rej(new Error('Not a picture')); im.src = fr.result; };
    fr.onerror = () => rej(new Error('Could not read the file')); fr.readAsDataURL(file);
  });
}

/* Administration › Forside — edit the product cards */
async function adminForside(head) {
  const list = PkNav.all(true);
  $('#view').innerHTML = `<div class="card">${head}
    <p class="muted small">The front page shows one card per product: photo, name and description. Clicking the card opens the product's top level. <a href="#/catalog">Open the front page ›</a></p>${productBar('forside')}
    <div class="fedit">${list.map(m => `<form class="fcard${m.combo ? ' combo' : ''}" data-m="${esc(m.id)}">
      <div class="fphoto">${productPhoto(m) ? `<img src="${esc(productPhoto(m))}" alt="">` : '<span class="pnone">⚙</span>'}
        <div class="row"><label class="btn sm">📷 ${m.photo ? 'Change' : 'Add'} photo<input type="file" accept="image/*" data-photo hidden></label>${m.photo ? '<button type="button" class="btn sm" data-nophoto>✖ Remove</button>' : ''}${productPhoto(m) ? '<button type="button" class="btn sm" data-phdl title="Save this picture on your computer">⬇ Picture</button>' : ''}<button type="button" class="btn sm" data-txdl title="Save name, top level and description as a text file">⬇ Text</button></div>
        ${!m.photo && m.overview?.image ? '<div class="small muted">Showing the top-level part picture until a photo is added</div>' : ''}${!m.photo && m.fallback ? '<div class="small muted">Showing the photo of one of its products until an own photo is added</div>' : ''}</div>
      <div class="ffields">${m.combo ? `<div>${PkNav.badge(m)}</div>` : ''}
        <label>Name <input name="name" value="${esc(m.name)}" required maxlength="80"></label>
        <label>Description (shown under the photo) <textarea name="description" rows="3" maxlength="600">${esc(m.description || '')}</textarea></label>
        <div class="row"><span class="nowrap"><button type="button" class="btn sm" data-fmv="-1" title="Move earlier on the front page" ${list.indexOf(m) ? '' : 'disabled'}>↑</button><button type="button" class="btn sm" data-fmv="1" title="Move later on the front page" ${list.indexOf(m) < list.length - 1 ? '' : 'disabled'}>↓</button></span> <span class="small muted">place ${list.indexOf(m) + 1} of ${list.length}</span><input name="order" type="hidden" value="${m.order || 0}">
          <label class="chk"><input type="checkbox" name="hidden" ${m.hidden ? 'checked' : ''}> Hidden for customers</label> <label class="chk" title="Customers see the card but can not open the product"><input type="checkbox" name="locked" ${m.locked ? 'checked' : ''}> 🔒 Locked for customers</label></div>
        ${m.combo ? `<div class="small muted">Versions: <b>${m.roots.map(r => esc(r.label || r.asm.replace('_', ' rev '))).join(' + ')}</b> · <a href="#/admin/top" data-gotop>top levels ›</a> · <a href="#/admin/pdfkeys" data-goconf>🧩 configurator ›</a></div>` : `<div class="small muted">Top level: <b>${m.overview ? `${esc(m.overview.number)} rev ${esc(m.overview.rev)} · ${esc(m.overview.title)}` : 'not chosen yet'}</b> · <a href="#/admin/top" data-gotop>${m.overview ? 'change' : '★ choose'} ›</a></div>`}
        <div class="row"><button class="btn pri">Save</button><span class="grow"></span><button type="button" class="btn bad" data-pdel1>🗑 Delete product…</button></div></div></form>`).join('')}</div></div>`;
  const reload = async msg => { CATALOG = await api('/api/catalog'); if (msg) toast(msg); adminForside(head); };
  productButtons(() => adminForside(head));
  // ↑ ↓: swap with the neighbour, then number all products 10, 20, 30 … and store the ones that changed
  $$('[data-fmv]').forEach(btn => btn.onclick = async () => {
    const i = list.findIndex(m => m.id === btn.closest('.fcard').dataset.m), j = i + +btn.dataset.fmv; if (j < 0 || j >= list.length) return;
    const ord = list.slice(); [ord[i], ord[j]] = [ord[j], ord[i]];
    try { for (const [k, m] of ord.entries()) if ((m.order || 0) !== (k + 1) * 10) await productSave(m, { order: (k + 1) * 10 }); reload(); } catch (er) { toast(er.message); }
  });
  $$('.fcard').forEach(f => {
    const m = list.find(x => x.id === f.dataset.m);
    f.onsubmit = async e => { e.preventDefault(); const d = new FormData(f);
      try { await productSave(m, { name: d.get('name'), description: d.get('description'), ...(m.combo ? {} : { order: +d.get('order') || 0 }), hidden: !!d.get('hidden'), locked: !!d.get('locked') }); reload('Saved'); } catch (er) { toast(er.message); } };
    $('[data-photo]', f).onchange = async e => { const file = e.target.files[0]; if (!file) return;
      try { await productSave(m, { photo: await fileToJpeg(file) }); reload('Photo saved'); } catch (er) { toast(er.message); } };
    const rm = $('[data-nophoto]', f); if (rm) rm.onclick = async () => { if (!confirm('Remove this photo?')) return; await productSave(m, { photo: null }); reload('Photo removed'); };
  });
}

/* Administration › Top level — which revision is the top of each product, upload a new top revision */
async function adminTopLevel(head) {
  const drawings = await api('/api/admin/drawings'), list = PkNav.all(true);
  const revOf = n => drawings.filter(d => d.number === n).sort((x, y) => String(y.rev).localeCompare(String(x.rev), 'en', { numeric: true }));
  $('#view').innerHTML = `<div class="card">${head}
    <p class="muted small">Each product has one active top level (★). Older revisions stay available. Upload a new top revision as Excel/CSV named <code>&lt;number&gt;_&lt;rev&gt;</code> (for example <code>1010032931_009.xlsx</code>); <code>_top_</code> in the name is optional.</p>${productBar('top')}
    ${list.map(m => { if (m.combo) return PkNav.topCard(m, drawings, revOf); const top = drawings.find(d => d.id === m.overviewId), revs = top ? revOf(top.number) : [];
      return `<div class="topcard" data-m="${esc(m.id)}">
        <div class="tophead"><b>${esc(m.name)}</b><span class="muted small">${top ? `${esc(top.number)} · active rev <b>${esc(top.rev)}</b> · ${top.lines} lines · ${top.sheets.length} drawing page${top.sheets.length === 1 ? '' : 's'}` : 'no top level'}</span><span style="flex:1"></span>
          <label class="btn sm pri">⬆ Upload top revision (Excel/CSV)<input type="file" accept=".xlsx,.csv" data-topfile hidden></label><button type="button" class="btn sm bad" data-pdel1>🗑 Delete product…</button></div>
        <table class="toptab"><thead><tr><th></th><th>Rev.</th><th>Title</th><th class="num">Lines</th><th class="num">Pages</th><th></th></tr></thead><tbody>
          ${revs.map(d => `<tr class="${d.id === m.overviewId ? 'active' : ''}"><td>${d.id === m.overviewId ? '<span class="star" title="Active top level">★</span>' : ''}</td><td><b>${esc(d.rev)}</b></td><td><a href="#/catalog/${esc(d.id)}">${esc(d.title)}</a></td><td class="num">${d.lines}</td><td class="num">${d.sheets.length}</td>
            <td class="nowrap">${d.id === m.overviewId ? '<span class="muted small">active</span>' : `<button class="btn sm" data-maketop="${esc(d.id)}">★ Make top</button>`}
              <button class="btn sm" data-editbom="${esc(d.id)}">✏ BOM</button> <button class="btn sm" data-editdwg="${esc(d.id)}">🖼 Drawing</button></td></tr>`).join('')}
        </tbody></table>
        <div class="row small"><span class="muted">Make another drawing the top level:</span> ${asmPicker(drawings, '', 'othertop-' + m.id)} <button class="btn sm" data-maketopsel="${esc(m.id)}">★ Make top</button></div>
      </div>`; }).join('')}</div>`;
  const reload = async msg => { CATALOG = await api('/api/catalog'); if (msg) toast(msg); adminTopLevel(head); };
  productButtons(() => adminTopLevel(head)); const focus = sessionStorage.getItem('topFocus'); if (focus) { sessionStorage.removeItem('topFocus'); setTimeout(() => productShow(focus), 60); }
  const makeTop = async (mid, aid) => { if (!aid) return; const d = drawings.find(x => x.id === aid);
    if (!confirm(`Make ${d.number} rev ${d.rev} the top level of “${CATALOG.find(x => x.id === mid).name}”?`)) return;
    try { await api(`/api/admin/machines/${mid}/top`, { body: { assemblyId: aid } }); reload(`${d.number} rev ${d.rev} is now the top level`); } catch (er) { toast(er.message); } };
  $('#view').onclick = e => {
    const c = e.target.closest('[data-combotop]'); if (c) return PkNav.setTop(c, drawings, reload);
    const t = e.target.closest('[data-maketop]'); if (t) return makeTop(t.closest('.topcard').dataset.m, t.dataset.maketop);
    const s = e.target.closest('[data-maketopsel]'); if (s) return makeTop(s.dataset.maketopsel, $('#othertop-' + s.dataset.maketopsel).value);
    const b = e.target.closest('[data-editbom]'); if (b) { sessionStorage.setItem('bomEdit', b.dataset.editbom); location.hash = '#/admin/bomed'; }
    const w = e.target.closest('[data-editdwg]'); if (w) { sessionStorage.setItem('editAsm', w.dataset.editdwg); sessionStorage.removeItem('editSheet'); location.hash = '#/admin/drawings'; }
  };
  $$('[data-topfile]').forEach(inp => inp.onchange = async e => {
    const file = e.target.files[0]; if (!file) return; const m = CATALOG.find(x => x.id === inp.closest('.topcard').dataset.m), top = drawings.find(d => d.id === m.overviewId);
    try {
      const meta = parseBomName(file.name); if (!meta) throw new Error('File name must be <number>_<rev>, e.g. ' + (top?.number || '1010032931') + '_009.xlsx');
      if (top && meta.number !== top.number && !confirm(`The file is for ${meta.number}, but the top of “${m.name}” is ${top.number}. Make ${meta.number} rev ${meta.rev} the new top anyway?`)) return;
      const { lines, errors } = await readBomFile(file); if (errors.length) throw new Error(errors.slice(0, 3).join(' · '));
      const exists = drawings.find(d => d.number === meta.number && d.rev === meta.rev);
      if (exists && !confirm(`${meta.number} rev ${meta.rev} already exists (${exists.lines} lines). Overwrite its parts list?`)) return;
      const isTopNumber = top && meta.number === top.number;
      const r = await api('/api/admin/import/bom', { body: { file: file.name, number: meta.number, rev: meta.rev, top: true, mode: exists ? 'overwrite' : isTopNumber ? 'newrev' : 'newproduct', lines, productName: m.name, productId: m.id } }).catch(async er => {
        if (isTopNumber || exists) throw er;   // another number: import as a normal drawing, then make it the top
        return api('/api/admin/import/bom', { body: { file: file.name, number: meta.number, rev: meta.rev, top: false, mode: 'create', lines } });
      });
      if (!isTopNumber && !exists && !r.top) await api(`/api/admin/machines/${m.id}/top`, { body: { assemblyId: r.id } });
      if (exists && m.overviewId !== exists.id && confirm(`Make ${meta.number} rev ${meta.rev} the active top level?`)) await api(`/api/admin/machines/${m.id}/top`, { body: { assemblyId: exists.id } });
      reload(`Imported ${meta.number} rev ${meta.rev} — ${r.lines} lines`);
    } catch (er) { toast(er.message); } finally { e.target.value = ''; }
  });
}

/* Administration › BOM editor — edit every line of a parts list, add/delete lines, delete the whole BOM */
async function adminBomEditor(head) {
  const [drawings, parts] = await Promise.all([api('/api/admin/drawings'), api('/api/admin/parts')]);
  if (!drawings.length) { $('#view').innerHTML = `<div class="card">${head}<p class="muted">No drawings / BOMs yet.</p></div>`; return; }
  let sel = sessionStorage.getItem('bomEdit'); if (!drawings.some(d => d.id === sel)) sel = drawings.find(d => d.overview)?.id || drawings[0].id;
  const a = await api('/api/assemblies/' + sel), partMap = new Map(parts.map(p => [p.partNo, p]));
  let rows = a.items.map(i => ({ pos: String(i.pos), qty: i.qty, partNo: i.partNo, rev: i.rev || '', description: i.part?.description || '' }));
  const original = JSON.stringify(rows), isTop = drawings.find(d => d.id === a.id)?.overview;
  const render = () => {
    const dup = new Set(rows.map(r => r.pos).filter((p, k, all) => p && all.indexOf(p) !== k));
    $('#bomrows').innerHTML = rows.map((r, k) => { const p = partMap.get(r.partNo), changedDesc = p && r.description.trim() && r.description.trim() !== String(p.description || '').trim();
      return `<tr data-k="${k}">
        <td><input class="bpos${dup.has(r.pos) ? ' invalid' : ''}" data-f="pos" value="${esc(r.pos)}" size="4" title="${dup.has(r.pos) ? 'This position is used twice' : ''}"></td>
        <td><input data-f="qty" value="${esc(r.qty)}" size="5" class="num${Number.isFinite(+String(r.qty).replace(',', '.')) && String(r.qty) !== '' ? '' : ' invalid'}"></td>
        <td><input data-f="partNo" value="${esc(r.partNo)}" size="13" list="bomparts" class="${r.partNo ? '' : 'invalid'}">${r.partNo && !p ? ' <span class="badge b-warn" title="This part number does not exist yet — it is created on save">new</span>' : ''}</td>
        <td>${revSelect(r.partNo, r.rev, drawings, 'data-f="rev"')}</td>
        <td><input data-f="description" value="${esc(r.description)}" style="width:100%" class="${changedDesc ? 'changed' : ''}" title="${changedDesc ? 'Changes the description of this part everywhere (was: ' + esc(p.description) + ')' : ''}"></td>
        <td class="nowrap"><button type="button" class="lnk" data-up="${k}" title="Move up">▲</button><button type="button" class="lnk" data-down="${k}" title="Move down">▼</button><button type="button" class="lnk bad" data-del="${k}" title="Delete this line">✖</button></td></tr>`; }).join('');
    const dirty = JSON.stringify(rows) !== original || $('#btitle').value !== a.title;
    $('#bsave').disabled = !dirty; $('#bdiscard').disabled = !dirty; $('#bsave').textContent = dirty ? 'Save BOM •' : 'Save BOM';
    $('#bcount').textContent = `${rows.length} lines`;
  };
  $('#view').innerHTML = `<div class="card">${head}
    <div class="toolbar">${asmPicker(drawings, sel, 'bsel')}<span class="grow"></span>
      <button type="button" class="btn" id="bfile" title="Fill this BOM from a CSV or Excel file (columns ITEM, QTY, PART NUMBER, REV, DESCRIPTION). Only this BOM is changed, and only after Save BOM.">⬆ Load from file…</button><input type="file" id="bfin" accept=".csv,.xlsx,.txt" hidden>
      <button type="button" class="btn" id="bundo" disabled title="No earlier version yet">↶ Previous version</button>
      <a class="btn" href="#/catalog/${esc(a.id)}">Open in catalogue</a><button type="button" class="btn bad" id="bdelete">🗑 Delete this BOM…</button></div>
    <div class="row" style="margin:8px 0"><label>Title <input id="btitle" value="${esc(a.title)}" style="width:420px" maxlength="120"></label>
      <span class="muted small">${esc(a.number)} rev <b>${esc(a.rev)}</b>${isTop ? ' · <span class="badge b-info">TOP LEVEL</span>' : ''} · <span id="bcount"></span></span></div>
    <datalist id="bomparts">${parts.slice(0, 5000).map(p => `<option value="${esc(p.partNo)}">${esc(p.description || '')}</option>`).join('')}</datalist>
    <div style="max-height:62vh;overflow:auto"><table class="bomed"><thead><tr><th>Pos.</th><th class="num">Qty</th><th>Part no.</th><th>Rev.</th><th style="width:45%">Description (of the part)</th><th></th></tr></thead><tbody id="bomrows"></tbody></table></div>
    <div class="row" style="margin-top:10px"><button type="button" class="btn" id="badd">＋ Add line</button><span class="grow"></span>
      <button type="button" class="btn" id="bdiscard">Discard changes</button><button type="button" class="btn pri" id="bsave">Save BOM</button></div>
    <p class="muted small">Rev. “auto” links the line to the newest revision of that number. A changed description is saved on the part (it changes in every BOM). Unknown part numbers are created. Balloons of deleted positions are removed. Every save is written to the Revision log.</p></div>`;
  render();
  $('#bsel').onchange = e => { if (JSON.stringify(rows) !== original && !confirm('Discard the unsaved changes?')) { e.target.value = sel; return; } sessionStorage.setItem('bomEdit', e.target.value); adminBomEditor(head); };
  $('#btitle').oninput = render;
  const tb = $('#bomrows');
  tb.oninput = tb.onchange = e => { const tr = e.target.closest('tr[data-k]'), f = e.target.dataset.f; if (!tr || !f) return;
    const r = rows[+tr.dataset.k]; r[f] = e.target.value;
    if (f === 'partNo' && e.type === 'change') { const p = partMap.get(r.partNo.trim()); r.partNo = r.partNo.trim(); if (p && !r.description) r.description = p.description || ''; r.rev = ''; render(); }
    else if (e.type === 'change') render(); else { const keep = document.activeElement; const pos = keep?.selectionStart; render(); const again = $(`#bomrows tr[data-k="${tr.dataset.k}"] [data-f="${f}"]`); if (again && keep?.tagName === 'INPUT') { again.focus(); try { again.setSelectionRange(pos, pos); } catch {} } } };
  tb.onclick = e => { const b = e.target.closest('button'); if (!b) return; const k = +(b.dataset.del ?? b.dataset.up ?? b.dataset.down);
    if (b.dataset.del !== undefined) { if (!confirm(`Delete line ${rows[k].pos} (${rows[k].partNo})?`)) return; rows.splice(k, 1); }
    else if (b.dataset.up !== undefined && k > 0) [rows[k - 1], rows[k]] = [rows[k], rows[k - 1]];
    else if (b.dataset.down !== undefined && k < rows.length - 1) [rows[k + 1], rows[k]] = [rows[k], rows[k + 1]];
    render(); };
  $('#badd').onclick = () => { const next = Math.max(0, ...rows.map(r => +r.pos || 0)) + 1; rows.push({ pos: String(next), qty: 1, partNo: '', rev: '', description: '' }); render(); $('#bomrows tr:last-child [data-f="partNo"]').focus(); };
  $('#bdiscard').onclick = () => { if (confirm('Discard all unsaved changes?')) adminBomEditor(head); };
  // ---- load the lines from a file: they replace what is shown (nothing is saved before Save BOM) ----
  let fromFile = '';
  $('#bfile').onclick = () => $('#bfin').click();
  $('#bfin').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const nm = parseBomName(f.name);
      if (nm && (nm.number !== a.number || nm.rev !== a.rev) && !confirm(`The file name says ${nm.number} rev ${nm.rev}, but the BOM shown is ${a.number} rev ${a.rev}.\n\nLoad its lines into ${a.number} rev ${a.rev} anyway?`)) return;
      const r = await readBomFile(f); let lines = r.lines;
      if (lines.some(l => l.parent)) { const own = lines.filter(l => l.parent === a.number); if (own.length) lines = own; }   // a file with several levels: only the lines of this BOM
      if (!lines.length) return toast('The file has no BOM lines');
      if (r.errors.length) toast(r.errors[0]);
      rows = lines.map(l => ({ pos: String(l.pos), qty: l.qty, partNo: l.partNo, rev: l.rev || '', description: l.description || l.descriptionDA || partMap.get(l.partNo)?.description || '' }));
      fromFile = f.name; render();
      const changed = rows.filter(x => { const p = partMap.get(x.partNo); return p && x.description.trim() && x.description.trim() !== String(p.description || '').trim(); }).length;
      toast(`${rows.length} lines loaded from ${f.name}${changed ? ` · ${changed} new descriptions` : ''} — check them and press Save BOM`);
    } catch (er) { toast(er.message); }
  };
  // ---- back to the version before the last save ----
  api(`/api/admin/assemblies/${a.id}/bom-history`).then(h => {
    const b = $('#bundo'); if (!b || !h.length) return; const last = h[0], when = new Date(last.at).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' });
    b.disabled = false; b.title = `Back to the BOM as it was before the save of ${when}${last.by ? ' by ' + last.by : ''} · ${h.length} earlier version${h.length > 1 ? 's' : ''} kept`;
    b.onclick = () => modal(`<form><h3>Go back to the previous version?</h3>
      <p class="small">BOM <b>${esc(a.number)} rev ${esc(a.rev)}</b> goes back to how it was <b>before ${esc(when)}</b>${last.by ? ` (saved by ${esc(last.by)})` : ''}: ${last.lines} lines, their descriptions and the balloons.</p>
      <p class="small muted">What is shown now is replaced. ${JSON.stringify(rows) !== original ? '<b>Your unsaved changes are lost.</b> ' : ''}Going back is written to the Revision log.</p>
      <div class="mf"><button type="button" class="btn" data-act="close">Cancel</button><button class="btn pri">Yes, go back</button></div></form>`,
      async () => { const r = await api(`/api/admin/assemblies/${a.id}/bom-undo`, { body: {} }); CATALOG = await api('/api/catalog'); toast(`Back to the earlier version — ${r.lines} lines`); adminBomEditor(head); });
  }).catch(() => {});
  $('#bsave').onclick = async () => {
    const bad = rows.find(r => !r.partNo.trim() || !Number.isFinite(+String(r.qty).replace(',', '.')) || String(r.qty).trim() === '');
    if (bad) return toast(`Line ${bad.pos}: part number and a numeric quantity are required`);
    const dup = rows.map(r => r.pos).find((p, k, all) => all.indexOf(p) !== k); if (dup && !confirm(`Position ${dup} is used more than once. Save anyway?`)) return;
    try { const r = await api(`/api/admin/assemblies/${a.id}/bom`, { body: { title: $('#btitle').value, ...(fromFile ? { file: fromFile } : {}), items: rows.map(r => ({ ...r, qty: String(r.qty).replace(',', '.') })) } });
      CATALOG = await api('/api/catalog'); toast(`Saved — ${r.lines} lines${r.createdParts.length ? `, ${r.createdParts.length} new parts` : ''}${r.descChanged.length ? `, ${r.descChanged.length} descriptions updated` : ''}`); adminBomEditor(head);
    } catch (er) { toast(er.message); } };
  $('#bdelete').onclick = () => modal(`<form><h3>Delete BOM ${esc(a.number)} rev ${esc(a.rev)}?</h3>
      <p class="small">The whole revision (parts list, drawing pages and balloons) goes to <b>Administration › 🗑 Deleted</b> and can be restored there for 30 days.${isTop ? ' <b>This is a product top level — make another revision the top first.</b>' : ''}</p>
      <p class="small">To confirm, type <code>${esc(a.id)}</code>:</p><input name="confirm" autocomplete="off" style="width:100%">
      <div class="mf"><button type="button" class="btn" data-act="close">Cancel</button><button class="btn bad">Delete</button></div></form>`,
    async f => { await api(`/api/admin/assemblies/${a.id}/delete`, { body: { confirm: f.confirm.trim() } }); sessionStorage.removeItem('bomEdit'); CATALOG = await api('/api/catalog'); toast('Moved to the bin'); adminBomEditor(head); });
}

/* Administration › Revision log — every change of a revision, newest first */
async function adminRevLog(head) {
  const log = await api('/api/admin/revlog');
  const when = d => new Date(d).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' });
  const acts = [...new Set(log.map(e => e.action))];
  $('#view').innerHTML = `<div class="card">${head}
    <div class="toolbar"><input id="rlq" placeholder="Filter: number, key, title, person…" style="width:280px"><select id="rla"><option value="">All actions</option>${acts.map(a => `<option>${esc(a)}</option>`).join('')}</select><span class="grow"></span><span class="muted small" id="rln"></span></div>
    <div style="max-height:68vh;overflow:auto"><table class="revlog"><thead><tr><th>When</th><th>Action</th><th>Drawing</th><th>Key</th><th>Title</th><th>Details</th><th>By</th></tr></thead><tbody id="rlb"></tbody></table></div>
    <p class="muted small">Every created, imported, edited, deleted and restored revision and every change of a product top level is recorded here.</p></div>`;
  const cls = { created: 'b-ok', 'made top': 'b-info', 'rev changed': 'b-warn', deleted: 'b-bad', 'page deleted': 'b-bad', restored: 'b-ok', edited: 'b-warn', overwritten: 'b-warn' };
  const draw = () => { const q = $('#rlq').value.toLowerCase().trim(), a = $('#rla').value;
    const rows = log.filter(e => (!a || e.action === a) && (!q || `${e.number} ${e.rev} ${e.key || ''} ${e.title} ${e.detail} ${e.by}`.toLowerCase().includes(q)));
    $('#rln').textContent = `${rows.length} of ${log.length}`;
    $('#rlb').innerHTML = rows.length ? rows.map(e => `<tr><td class="nowrap small">${when(e.at)}</td><td><span class="badge ${cls[e.action] || ''}">${esc(e.action)}</span></td><td class="nowrap"><a href="#/catalog/${esc(e.id)}">${esc(e.number)} rev ${esc(e.rev)}</a></td><td class="mono small">${esc(e.key || '')}</td><td>${esc(e.title)}</td><td class="small">${esc(e.detail)}</td><td class="small">${esc(e.by)}</td></tr>`).join('')
      : '<tr><td colspan="6" class="muted">Nothing recorded yet — changes from now on appear here.</td></tr>'; };
  $('#rlq').oninput = draw; $('#rla').onchange = draw; draw();
}

/* =========================================================
   PHOTO SCAN — find a part from one or more photos (runs in the browser, nothing is sent anywhere)
   1. background removal: the colours along the photo edge are the background; everything connected
      to the edge with those colours is removed (a box drawn by the user limits the search area)
   2. features of the remaining object: silhouette grid, radial profile, colour histogram,
      edge directions, aspect ratio and fill
   3. every part picture gets the same treatment; parts are ranked by similarity
      (with several photos: the best photo counts most, the others add to it)
   ========================================================= */
const SCAN = { index: null, sigs: '', photos: [], results: [], at: 0 };
const SCAN_SIDE = 220, GRID = 16;

function scanLoadImage(src) {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('Picture could not be read')); im.src = src; });
}
// image (optionally a box [x0,y0,x1,y1] in 0..1) → ImageData, longest side SCAN_SIDE
function scanPixels(im, box) {
  const W = im.naturalWidth, H = im.naturalHeight, b = box || [0, 0, 1, 1];
  const sx = b[0] * W, sy = b[1] * H, sw = Math.max(4, (b[2] - b[0]) * W), sh = Math.max(4, (b[3] - b[1]) * H);
  const k = SCAN_SIDE / Math.max(sw, sh), c = document.createElement('canvas');
  c.width = Math.max(8, Math.round(sw * k)); c.height = Math.max(8, Math.round(sh * k));
  const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(im, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return g.getImageData(0, 0, c.width, c.height);
}
// background removal → mask (1 = object)
function scanCutout(d) {
  const { width: W, height: H, data: px } = d, N = W * H, rgb = i => [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]];
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  // border ring → up to 3 background colours (small k-means)
  const ring = []; const r = 3;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x < r || y < r || x >= W - r || y >= H - r) ring.push(y * W + x);
  let cent = [rgb(ring[0]), rgb(ring[Math.floor(ring.length / 3)]), rgb(ring[Math.floor(2 * ring.length / 3)])];
  let lab = new Uint8Array(ring.length);
  for (let it = 0; it < 6; it++) {
    const sum = cent.map(() => [0, 0, 0, 0]);
    ring.forEach((p, k) => { const c = rgb(p); let best = 0, bd = 1e9; cent.forEach((m, j) => { const dd = dist(c, m); if (dd < bd) { bd = dd; best = j; } }); lab[k] = best; const s = sum[best]; s[0] += c[0]; s[1] += c[1]; s[2] += c[2]; s[3]++; });
    cent = cent.map((m, j) => sum[j][3] ? [sum[j][0] / sum[j][3], sum[j][1] / sum[j][3], sum[j][2] / sum[j][3]] : m);
  }
  const bg = cent.map((m, j) => { let n = 0, v = 0; ring.forEach((p, k) => { if (lab[k] === j) { n++; v += dist(rgb(p), m) ** 2; } }); return { m, n, thr: Math.min(70, Math.max(24, 20 + 2.4 * Math.sqrt(v / Math.max(1, n)))) }; })
    .filter(b => b.n >= ring.length * 0.08);
  const isBg = c => bg.some(b => dist(c, b.m) < b.thr);
  // flood fill from the border through background-coloured pixels (also follows soft gradients)
  const seen = new Uint8Array(N), q = new Int32Array(N); let qh = 0, qt = 0;
  for (const p of ring) if (isBg(rgb(p))) { seen[p] = 1; q[qt++] = p; }
  while (qh < qt) {
    const p = q[qh++], x = p % W, y = (p - x) / W, cp = rgb(p);
    for (const n of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1]) {
      if (n < 0 || seen[n]) continue; const cn = rgb(n);
      if (isBg(cn) || dist(cn, cp) < 9) { seen[n] = 1; q[qt++] = n; }
    }
  }
  // holes inside the object that have the background colour (e.g. the hole in a bracket)
  const mask = new Uint8Array(N); for (let i = 0; i < N; i++) mask[i] = seen[i] ? 0 : 1;
  const vis = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (!mask[i] || vis[i] || !isBg(rgb(i))) continue;
    const comp = [i]; vis[i] = 1;
    for (let h = 0; h < comp.length; h++) { const p = comp[h], x = p % W, y = (p - x) / W;
      for (const n of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1]) if (n >= 0 && !vis[n] && mask[n] && isBg(rgb(n))) { vis[n] = 1; comp.push(n); } }
    if (comp.length > N * 0.002) for (const p of comp) mask[p] = 0;
  }
  // keep the big object(s), drop specks
  const lbl = new Int32Array(N).fill(-1), sizes = [];
  for (let i = 0; i < N; i++) {
    if (!mask[i] || lbl[i] >= 0) continue; const id = sizes.length, st = [i]; lbl[i] = id; let n = 0;
    while (st.length) { const p = st.pop(); n++; const x = p % W, y = (p - x) / W;
      for (const m of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1]) if (m >= 0 && mask[m] && lbl[m] < 0) { lbl[m] = id; st.push(m); } }
    sizes.push(n);
  }
  const big = Math.max(0, ...sizes);
  for (let i = 0; i < N; i++) if (mask[i] && sizes[lbl[i]] < Math.max(N * 0.004, big * 0.12)) mask[i] = 0;
  const fg = mask.reduce((s, v) => s + v, 0) / N;
  if (fg < 0.01 || fg > 0.985) mask.fill(1);           // nothing sensible found: use the whole (boxed) picture
  return mask;
}
function scanFeatures(d, mask) {
  const { width: W, height: H, data: px } = d;
  let x0 = W, y0 = H, x1 = -1, y1 = -1, area = 0, cx = 0, cy = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mask[y * W + x]) { area++; cx += x; cy += y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1; cx /= area; cy /= area;
  // silhouette grid (longest side → GRID cells, centred)
  const grid = new Float32Array(GRID * GRID), cnt = new Float32Array(GRID * GRID), s = GRID / Math.max(bw, bh), ox = (GRID - bw * s) / 2, oy = (GRID - bh * s) / 2;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const gx = Math.min(GRID - 1, Math.floor((x - x0) * s + ox)), gy = Math.min(GRID - 1, Math.floor((y - y0) * s + oy)), k = gy * GRID + gx; cnt[k]++; if (mask[y * W + x]) grid[k]++; }
  for (let k = 0; k < grid.length; k++) grid[k] = cnt[k] ? grid[k] / cnt[k] : 0;
  // radial profile (turning the part does not change it)
  const radial = new Float32Array(12); let rmax = 1;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (mask[y * W + x]) rmax = Math.max(rmax, Math.hypot(x - cx, y - cy));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (mask[y * W + x]) radial[Math.min(11, Math.floor(Math.hypot(x - cx, y - cy) / rmax * 12))]++;
  // colour histogram: 4 grey levels + 12 hues × 2 saturations
  const color = new Float32Array(28);
  // edge directions (12 bins over 180°), inside the object
  const edges = new Float32Array(12), gray = i => 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * W + x; if (!mask[i]) continue;
    const r = px[i * 4] / 255, g = px[i * 4 + 1] / 255, b = px[i * 4 + 2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), v = mx, sat = mx ? (mx - mn) / mx : 0;
    if (sat < 0.2 || v < 0.15) color[Math.min(3, Math.floor(v * 4))]++;
    else { let h = mx === r ? (g - b) / (mx - mn) : mx === g ? 2 + (b - r) / (mx - mn) : 4 + (r - g) / (mx - mn); h = ((h * 60) + 360) % 360; color[4 + Math.floor(h / 30) * 2 + (sat > 0.55 ? 1 : 0)]++; }
    if (x > 0 && y > 0 && x < W - 1 && y < H - 1) {
      const gx = gray(i + 1) - gray(i - 1), gy = gray(i + W) - gray(i - W), m = Math.hypot(gx, gy);
      if (m > 12) edges[Math.floor(((Math.atan2(gy, gx) + Math.PI) % Math.PI) / Math.PI * 12) % 12] += m;
    }
  }
  const norm = a => { const t = a.reduce((s, v) => s + v, 0) || 1; return Array.from(a, v => +(v / t).toFixed(4)); };
  return { grid: Array.from(grid, v => +v.toFixed(3)), radial: norm(radial), color: norm(color), edges: norm(edges), aspect: Math.min(bw, bh) / Math.max(bw, bh), fill: area / (bw * bh) };
}
// the 8 ways a photo can lie (4 turns × mirror) — the best one is compared
function scanGridVariants(g) {
  const at = (a, x, y) => a[y * GRID + x], out = [];
  let cur = g;
  for (let r = 0; r < 4; r++) {
    out.push(cur);
    out.push(Array.from({ length: GRID * GRID }, (_, k) => at(cur, GRID - 1 - (k % GRID), Math.floor(k / GRID))));
    cur = Array.from({ length: GRID * GRID }, (_, k) => { const x = k % GRID, y = Math.floor(k / GRID); return at(cur, y, GRID - 1 - x); });
  }
  return out;
}
const scanInter = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.min(a[i], b[i]); return s; };
function scanCompare(q, c) {
  let grid = 0; for (const v of q.gridVars) { let mn = 0, mx = 0; for (let i = 0; i < v.length; i++) { mn += Math.min(v[i], c.grid[i]); mx += Math.max(v[i], c.grid[i]); } grid = Math.max(grid, mx ? mn / mx : 0); }
  let edges = 0; for (let sh = 0; sh < 12; sh++) { let s = 0; for (let i = 0; i < 12; i++) s += Math.min(q.edges[i], c.edges[(i + sh) % 12]); edges = Math.max(edges, s); }
  const radial = scanInter(q.radial, c.radial), color = scanInter(q.color, c.color);
  return 0.27 * grid + 0.2 * radial + 0.25 * color + 0.13 * edges + 0.1 * (1 - Math.abs(q.aspect - c.aspect)) + 0.05 * (1 - Math.abs(q.fill - c.fill));
}
async function scanAnalyse(src, box) {
  const d = scanPixels(await scanLoadImage(src), box), mask = scanCutout(d), f = scanFeatures(d, mask);
  f.gridVars = scanGridVariants(f.grid);
  // preview: object in colour, background light grey
  const c = document.createElement('canvas'); c.width = d.width; c.height = d.height; const g = c.getContext('2d'), out = g.createImageData(d.width, d.height);
  for (let i = 0; i < mask.length; i++) { const o = i * 4; if (mask[i]) { out.data[o] = d.data[o]; out.data[o + 1] = d.data[o + 1]; out.data[o + 2] = d.data[o + 2]; } else { out.data[o] = 236; out.data[o + 1] = 240; out.data[o + 2] = 245; } out.data[o + 3] = 255; }
  g.putImageData(out, 0, 0);
  return { f, preview: c.toDataURL('image/jpeg', 0.85) };
}
// part pictures → features (kept for this visit; rebuilt when pictures change)
async function scanIndex(progress) {
  const pics = await api('/api/pictures'), sigs = pics.map(p => p.partNo + p.sig).join('|');
  if (SCAN.index && SCAN.sigs === sigs) return SCAN.index;
  const idx = [];
  for (let k = 0; k < pics.length; k++) {
    try { const d = scanPixels(await scanLoadImage(pics[k].image)); idx.push({ ...pics[k], f: scanFeatures(d, scanCutout(d)) }); } catch {}
    if (k % 4 === 0) { progress?.(k / pics.length); await new Promise(r => setTimeout(r)); }
  }
  SCAN.index = idx; SCAN.sigs = sigs; return idx;
}
function scanRank(photos, idx) {
  return idx.map(p => { const s = photos.map(ph => scanCompare(ph.f, p.f)).sort((a, b) => b - a);
      const score = s.length > 1 ? 0.7 * s[0] + 0.3 * (s.reduce((t, v) => t + v, 0) / s.length) : s[0];
      return { ...p, score }; })
    .sort((a, b) => b.score - a.score).slice(0, 12);
}

/* ---- the scan window ---- */
function scanOpen() {
  let el = $('#scanapp');
  if (!el) { el = document.createElement('div'); el.id = 'scanapp'; document.body.append(el); }
  el.hidden = false; scanRender();
}
function scanClose() { const el = $('#scanapp'); if (el) el.hidden = true; }
function scanRender(view = SCAN.results.length ? 'results' : 'photos', at = 0) {
  const el = $('#scanapp'), P = SCAN.photos;
  const head = (t, icon) => `<div class="sc-head"><span class="sc-icon">${icon}</span><span>${t}</span><span class="grow"></span><button type="button" class="sc-x" data-sc="close" title="Close">✕</button></div>`;
  if (view === 'photos') {
    el.innerHTML = `<div class="sc-panel">${head('Scan a part', '⌗')}
      <div class="sc-body">
        <p class="sc-hint">Add <b>1–5 photos of the same part</b>, from different sides. A plain background works best. Tap a photo to mark the part with a box.</p>
        <div class="sc-photos">${P.map((p, i) => `<div class="sc-ph"><img src="${p.preview || p.src}" alt="" data-sc="box" data-i="${i}" title="Mark the part"><button type="button" class="sc-rm" data-sc="rm" data-i="${i}" title="Remove">✕</button>${p.box ? '<span class="sc-tag">box</span>' : ''}</div>`).join('')}
          ${P.length < 5 ? `<label class="sc-add" title="Add photos">＋<span>Add photo${P.length ? '' : 's'}</span><input type="file" accept="image/*" multiple hidden data-sc="add"></label>` : ''}</div>
        <div class="sc-note">${P.length ? 'Grey = background that is ignored. ' : ''}Nothing leaves this computer.</div>
      </div>
      <div class="sc-foot"><button type="button" class="sc-go" data-sc="find" ${P.length ? '' : 'disabled'}>⌕ Find part</button></div></div>`;
  } else if (view === 'box') {
    const p = P[at];
    el.innerHTML = `<div class="sc-panel">${head('Mark the part', '▢')}
      <div class="sc-body"><p class="sc-hint">Drag a box around the part. Only what is inside the box is compared.</p>
        <div class="sc-boxwrap"><img src="${p.src}" alt="" id="scboximg" draggable="false"><div id="scbox" ${p.box ? '' : 'hidden'}></div></div></div>
      <div class="sc-foot two"><button type="button" class="sc-sec" data-sc="clearbox" data-i="${at}">No box</button><button type="button" class="sc-go" data-sc="donebox" data-i="${at}">Done</button></div></div>`;
    scanBoxEditor(p);
  } else {
    const R = SCAN.results, cur = R[at];
    el.innerHTML = `<div class="sc-panel">${head('Scan completed', '⌗')}
      <div class="sc-body">
        <div class="sc-res">${cur ? `
          <div class="sc-car"><button type="button" class="sc-nav" data-sc="prev" ${at ? '' : 'disabled'}>‹</button>
            <img src="${esc(cur.image)}" alt="" data-sc="open" data-pn="${esc(cur.partNo)}" title="Open this part">
            <button type="button" class="sc-nav" data-sc="next" ${at < R.length - 1 ? '' : 'disabled'}>›</button></div>
          <div class="sc-dots">${R.map((_, k) => `<i class="${k === at ? 'on' : ''}" data-sc="dot" data-i="${k}"></i>`).join('')}</div>
          <div class="sc-main"><b>${esc(cur.partNo)}</b> · ${esc(cur.description || '')}<span class="sc-pct">${Math.round(cur.score * 100)}%</span></div>
          <button type="button" class="sc-open" data-sc="open" data-pn="${esc(cur.partNo)}">Open in catalogue ›</button>` : '<p class="muted">No part pictures to compare with yet.</p>'}</div>
        <div class="sc-list">${R.map((r, k) => `<div class="sc-row ${k === at ? 'on' : ''}" data-sc="open" data-pn="${esc(r.partNo)}"><img src="${esc(r.image)}" alt=""><span><b>${esc(r.partNo)}</b><br><span class="small muted">${esc(r.description || '')}</span></span><span class="sc-pct">${Math.round(r.score * 100)}%</span></div>`).join('')}</div>
      </div>
      <div class="sc-foot two"><button type="button" class="sc-sec" data-sc="edit">Change photos</button><button type="button" class="sc-go" data-sc="new">⌗ Start new scan</button></div></div>`;
  }
  el.onclick = async e => {
    const b = e.target.closest('[data-sc]'); if (!b) { if (e.target === el) scanClose(); return; }
    const a = b.dataset.sc, i = +b.dataset.i;
    if (a === 'close') scanClose();
    else if (a === 'rm') { P.splice(i, 1); SCAN.results = []; scanRender('photos'); }
    else if (a === 'box') scanRender('box', i);
    else if (a === 'clearbox') { P[i].box = null; await scanRefresh(P[i]); scanRender('photos'); }
    else if (a === 'donebox') { await scanRefresh(P[i]); scanRender('photos'); }
    else if (a === 'find') {
      const go = b; go.disabled = true; go.textContent = 'Reading part pictures…';
      try { const idx = await scanIndex(f => go.textContent = `Reading part pictures… ${Math.round(f * 100)}%`);
        SCAN.results = scanRank(P.filter(p => p.f), idx); scanRender('results', 0);
      } catch (er) { toast(er.message); go.disabled = false; go.textContent = '⌕ Find part'; }
    }
    else if (a === 'prev' || a === 'next') scanRender('results', at + (a === 'next' ? 1 : -1));
    else if (a === 'dot') scanRender('results', i);
    else if (a === 'edit') { SCAN.results = []; scanRender('photos'); }
    else if (a === 'new') { SCAN.photos = []; SCAN.results = []; scanRender('photos'); }
    else if (a === 'open') scanGoTo(b.dataset.pn);
  };
  const add = el.querySelector('[data-sc="add"]');
  if (add) add.onchange = async () => {
    for (const file of [...add.files].slice(0, 5 - P.length)) {
      const src = await fileToJpeg(file, 1200), p = { src, box: null }; P.push(p); await scanRefresh(p);
    }
    SCAN.results = []; scanRender('photos');
  };
}
async function scanRefresh(p) { const r = await scanAnalyse(p.src, p.box); p.f = r.f; p.preview = r.preview; }
function scanBoxEditor(p) {
  const img = $('#scboximg'), box = $('#scbox');
  const show = b => { if (!b) { box.hidden = true; return; } box.hidden = false; Object.assign(box.style, { left: b[0] * 100 + '%', top: b[1] * 100 + '%', width: (b[2] - b[0]) * 100 + '%', height: (b[3] - b[1]) * 100 + '%' }); };
  show(p.box);
  const pt = e => { const r = img.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]; };
  let start = null;
  img.parentElement.onpointerdown = e => { e.preventDefault(); img.parentElement.setPointerCapture(e.pointerId); start = pt(e); };
  img.parentElement.onpointermove = e => { if (!start) return; const q = pt(e); show([Math.min(start[0], q[0]), Math.min(start[1], q[1]), Math.max(start[0], q[0]), Math.max(start[1], q[1])]); };
  img.parentElement.onpointerup = e => { if (!start) return; const q = pt(e), b = [Math.min(start[0], q[0]), Math.min(start[1], q[1]), Math.max(start[0], q[0]), Math.max(start[1], q[1])]; start = null;
    if (b[2] - b[0] > 0.04 && b[3] - b[1] > 0.04) p.box = b; show(p.box); };
}
async function scanGoTo(pn) {
  try { const p = await api('/api/parts/' + encodeURIComponent(pn)), w = (p.whereUsed || [])[0];
    scanClose();
    if (w) location.hash = `#/catalog/${w.assemblyId}?pos=${w.pos[0]}`; else showPart(pn);
  } catch (er) { toast(er.message); }
}


/* =========================================================
   EXPORT — all the portal's information in one ZIP file (made in the browser, no libraries)
   ========================================================= */
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = u8 => { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
async function deflateRaw(u8) { return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()); }
/** entries: [{ name, data: Uint8Array|string, pack?: boolean }] → Blob (ZIP, UTF-8 names; text is compressed, pictures/PDFs stored) */
async function makeZip(entries, onStep) {
  const parts = [], central = [], enc = new TextEncoder(), d = new Date();
  const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  let off = 0, i = 0;
  for (const e of entries) {
    const raw = typeof e.data === 'string' ? enc.encode(e.data) : e.data, name = enc.encode(e.name);
    const crc = crc32(raw), packed = e.pack !== false && raw.length > 64 ? await deflateRaw(raw) : null;
    const body = packed && packed.length < raw.length ? packed : raw, method = body === raw ? 0 : 8;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, method, true); h.setUint16(10, dosTime, true); h.setUint16(12, dosDate, true);
    h.setUint32(14, crc, true); h.setUint32(18, body.length, true); h.setUint32(22, raw.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    parts.push(h, name, body);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, method, true); c.setUint16(12, dosTime, true); c.setUint16(14, dosDate, true);
    c.setUint32(16, crc, true); c.setUint32(20, body.length, true); c.setUint32(24, raw.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    central.push(c, name);
    off += 30 + name.length + body.length;
    if (onStep) onStep(++i, entries.length);
  }
  const cdSize = central.reduce((s, x) => s + (x.byteLength ?? x.length), 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true); end.setUint32(12, cdSize, true); end.setUint32(16, off, true);
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}
const csvCell = v => { const s = v === null || v === undefined ? '' : String(v); return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const toCsv = (head, rows) => '\uFEFF' + [head, ...rows].map(r => r.map(csvCell).join(';')).join('\r\n');   // ; and BOM: opens directly in Excel
const dataUrlBytes = u => { const m = String(u).match(/^data:([\w/+.-]+);base64,(.*)$/); if (!m) return null; const b = atob(m[2]), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return { mime: m[1], bytes: a }; };
const extOf = mime => ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' })[mime] || 'bin';
const safeName = s => String(s).replace(/[^\w.-]+/g, '_').slice(0, 80);

/* Administration › Publish (online version) — send this browser's data to everybody, from any computer */
async function loadPublished() {
  if (!confirm('Load the published data? Changes in this browser that were not published are lost, also costs or customers that were left out of the publication.')) return;
  try { await api('/api/admin/publish/load', { body: {} }); toast('Published data loaded'); $('#newbar')?.remove(); await boot(); } catch (er) { toast(er.message); }
}
function newerBar() {
  $('#newbar')?.remove(); const st = window.LocalAPI?.state(); if (!st || !ME || !(st.newer || st.problem)) return;
  if (st.newer && !has('admin.publish')) return;
  $('#view').insertAdjacentHTML('beforebegin', `<div id="newbar">${st.newer ? `Newer data was published on <b>${fdt(st.newer.at)}</b>. This browser has its own changes, so it was not replaced. <button class="btn sm" data-ld>Load published data</button>` : esc(st.problem)} <button class="btn sm" data-x>${st.newer ? 'Keep mine' : 'Close'}</button></div>`);
  $('#newbar').onclick = e => { if (e.target.closest('[data-x]')) $('#newbar').remove(); else if (e.target.closest('[data-ld]')) loadPublished(); };
}
async function adminPublish(head) {
  const d = await api('/api/admin/publish'), skip = new Set(d.options.skip), miss = new Set(d.missing);
  $('#view').innerHTML = `<div class="card">${head}
    <p class="muted small">Sends the data of <b>this browser</b> to everybody who opens this page. It is encrypted first; everyone with the access password can read what you publish.</p>
    <p class="small">${d.last ? `Last published: <b>${fdt(d.last.at)}</b> (${d.last.mb} MB)` : 'Nothing has been published yet.'} ${d.newer ? '<span class="badge b-warn">Not loaded in this browser</span> <button type="button" class="btn sm" id="pubload">Load published data</button>' : d.dirty ? '<span class="badge b-warn">This browser has unpublished changes</span>' : d.last ? '<span class="badge b-ok">This browser is up to date</span>' : ''}</p>
    <form id="pubf"><div class="grid2"><div><h3>What to include</h3><div class="expopts">${d.choices.map(([id, l, h]) => `<label><input type="checkbox" name="${id}" ${d.options[id] ? 'checked' : ''} ${miss.has(id) ? 'disabled' : ''}><span><b>${esc(l)}</b><br><span class="muted small">${miss.has(id) ? 'Not in this browser: it was left out of the published data.' : esc(h)}</span></span></label>`).join('')}</div></div>
      <div><h3>Products</h3><p class="small"><a href="#" data-all="1">All</a> · <a href="#" data-all="0">None</a></p><div class="expopts pubprod">${d.products.map(p => `<label><input type="checkbox" data-prod="${esc(p.id)}" ${skip.has(p.id) ? '' : 'checked'}><span>${esc(p.name)} <span class="muted small">${esc(p.series)}</span></span></label>`).join('')}</div></div></div>
      <h3>This will be published</h3><p id="pubsum" class="small">…</p>
      <div class="row"><label>Note <input name="note" maxlength="200" placeholder="What is new? (optional)"></label></div>
      <div id="publog" class="row ${d.who ? 'hidden' : ''}"><label>E-mail <input type="email" name="email" autocomplete="username"></label><label>Password <input type="password" name="password" autocomplete="current-password"></label><span class="muted small">Your personal publishing account, not the access password.</span></div>
      <div class="row"><button class="btn pri" id="pubgo">☁ Publish</button><span id="pubmsg" class="small">${d.who ? 'Signed in as ' + esc(d.who) : ''}</span></div></form></div>`;
  const f = $('#pubf'), el = f.elements, msg = t => { if (f.isConnected) $('#pubmsg').textContent = t; }; let n = 0, sum = null;
  if ($('#pubload')) $('#pubload').onclick = loadPublished;
  const opts = () => ({ ...Object.fromEntries(d.choices.map(([id]) => [id, el[id].checked])), skip: $$('[data-prod]').filter(x => !x.checked).map(x => x.dataset.prod) });
  const preview = async () => {
    if (!el.customers.checked) el.orders.checked = false;
    el.orders.disabled = miss.has('orders') || !el.customers.checked;
    const k = ++n, s = await api('/api/admin/publish/preview', { body: { options: opts() } }).catch(er => { toast(er.message); }); if (k !== n || !s || !f.isConnected) return; sum = s;
    const no = d.choices.filter(([id]) => !el[id].checked).map(c => c[1].toLowerCase());
    $('#pubsum').innerHTML = `<b>${s.products}</b> products · <b>${s.drawings}</b> drawing pages · <b>${s.assemblies}</b> parts lists · <b>${s.parts}</b> parts · <b>${s.pictures}</b> pictures · <b>${s.customers}</b> customers · <b>${s.orders}</b> orders · <b>${s.accounts}</b> accounts<br><span class="muted">Left out: ${esc(no.join(', ') || 'nothing')}</span>`;
  };
  f.onchange = e => { if (!['note', 'email', 'password'].includes(e.target.name)) preview(); };
  f.onclick = e => { const a = e.target.closest('[data-all]'); if (!a) return; e.preventDefault(); $$('[data-prod]').forEach(x => { x.checked = a.dataset.all === '1'; }); preview(); };
  f.onsubmit = async e => { e.preventDefault(); if (!sum) return;
    const btn = $('#pubgo'), needLogin = !$('#publog').classList.contains('hidden'); btn.disabled = true;
    try {
      if (needLogin) { msg('Signing in…'); const r = await api('/api/admin/publish/login', { body: { email: el.email.value, password: el.password.value } }); el.password.value = ''; $('#publog').classList.add('hidden'); msg('Signed in as ' + r.who); }
      if (!confirm(`Publish ${sum.products} products, ${sum.pictures} pictures, ${sum.customers} customers and ${sum.orders} orders for everybody?`)) return;
      msg('Encrypting and sending… keep this page open.');
      const body = { options: opts(), note: el.note.value };
      try { await api('/api/admin/publish/run', { body }); }
      catch (er) { if (!er.newerAt) throw er; if (!confirm(`Newer data was published on ${fdt(er.newerAt)} and it is not in this browser. Replace it with the data of this browser?`)) { msg('Not published'); return; } await api('/api/admin/publish/run', { body: { ...body, replace: er.newerAt } }); }
      toast('Published'); $('#newbar')?.remove(); if (f.isConnected) adminPublish(head);
    } catch (er) { if (er.status === 440 && f.isConnected) $('#publog').classList.remove('hidden'); msg(er.message); }
    finally { btn.disabled = false; } };
  preview();
}
async function adminExport(head) {
  $('#view').innerHTML = `<div class="card">${head}
    <p class="muted small">The portal keeps its data in <b>this browser on this computer</b>. Export it to a ZIP file to have a backup or to move it; import the ZIP on the other computer. Nothing is sent anywhere.</p>
    <div class="bkgrid"><section class="bkbox"><h3>⬇ Export</h3><p class="small muted">Everything in this browser → one ZIP file. It contains prices and customers: keep it in a safe place.</p>
    <div class="expopts">
      <label><input type="checkbox" checked disabled> <b>Data</b> — products, structure, BOMs, parts, prices, customers, orders, revision log (JSON + CSV files for Excel)</label>
      <label><input type="checkbox" checked disabled> <b>Pictures you added</b> — part pictures, product photos, uploaded drawings and covers</label>
      <label><input type="checkbox" id="expdwg"> Drawing pages of the parts books <span class="muted">(about 130 MB)</span></label>
    </div>
    <div class="row"><button class="btn pri" id="expgo">⬇ Create ZIP</button><span id="expmsg" class="muted small"></span></div></section>${DataBackup.html()}</div></div>`;
  DataBackup.bind(() => adminExport(head));
  $('#expgo').onclick = async () => {
    const btn = $('#expgo'), msg = t => { $('#expmsg').textContent = t; };
    btn.disabled = true;
    try {
      msg('Reading the data…');
      const { db, exportedAt, version } = await api('/api/admin/export');
      const files = [], seen = new Map();
      // pictures stored inside the data (data: URLs) become files; the JSON keeps a reference "zip:files/…"
      const take = (url, name) => { if (seen.has(url)) return seen.get(url); const x = dataUrlBytes(url); if (!x) return url; const f = `files/${name}.${extOf(x.mime)}`; files.push({ name: f, data: x.bytes, pack: false }); seen.set(url, 'zip:' + f); return 'zip:' + f; };
      const walk = (v, where) => {
        if (typeof v === 'string') return v.startsWith('data:') ? take(v, where) : v;
        if (Array.isArray(v)) return v.map((x, i) => walk(x, `${where}-${i + 1}`));
        if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, `${where}/${safeName(k)}`)]));
        return v;
      };
      const data = {
        ...db,
        parts: Object.fromEntries(Object.entries(db.parts || {}).map(([pn, pt]) => [pn, walk(pt, 'part-pictures/' + safeName(pn))])),
        machines: (db.machines || []).map(m => walk(m, 'products/' + safeName(m.id))),
        assemblies: (db.assemblies || []).map(a => walk(a, 'drawings/' + safeName(a.id))),
      };
      for (const k of Object.keys(data)) if (!['parts', 'machines', 'assemblies'].includes(k)) data[k] = walk(data[k], 'other/' + safeName(k));
      // files of the base data (paths /catalog/…): drawing pages, product photos, PDFs
      const wantDwg = $('#expdwg').checked, wantPdf = false, base = new Set();
      for (const m of data.machines) { if (String(m.photo).startsWith('/catalog/')) base.add(m.photo); if (wantPdf && m.pdf) base.add(m.pdf); for (const c of [m.cover, m.back]) if (wantDwg && String(c).startsWith('/catalog/')) base.add(c); }
      if (wantDwg) for (const a of data.assemblies) for (const s of a.sheets || []) if (String(s.image).startsWith('/catalog/')) base.add(s.image);
      let k = 0;
      for (const p of base) {
        msg(`Collecting files ${++k} / ${base.size}…`);
        const blob = window.LocalAPI ? await window.LocalAPI.fileBlob(p) : await fetch(p, { credentials: 'same-origin' }).then(r => r.ok ? r.blob() : null);
        if (blob) files.push({ name: p.replace(/^\/catalog\//, 'catalog/'), data: new Uint8Array(await blob.arrayBuffer()), pack: false });
      }
      // CSV for Excel
      const P = Object.values(db.parts || {});
      const csv = [
        { name: 'csv/products.csv', data: toCsv(['id', 'name', 'series', 'description', 'top level', 'hidden', 'order'], (db.machines || []).map(m => [m.id, m.name, m.series, m.description, m.overviewId, m.hidden ? 'yes' : '', m.order])) },
        { name: 'csv/parts.csv', data: toCsv(['part no.', 'description', 'description (DA)', 'unit', 'cost', 'list price', 'stock', 'min. stock', 'location', 'supplier', 'lead days', 'picture'], P.map(p => [p.partNo, p.description, p.descriptionDA, p.unit, p.cost, p.listPrice, p.stock, p.minStock, p.location, p.supplier, p.leadDays, p.image ? 'yes' : ''])) },
        { name: 'csv/drawings.csv', data: toCsv(['id', 'number', 'rev', 'key', 'title', 'title (DA)', 'product', 'drawing pages', 'BOM lines'], (db.assemblies || []).map(a => [a.id, a.number, a.rev, a.key, a.title, a.titleDA, a.machineId, (a.sheets || []).length, (a.items || []).length])) },
        { name: 'csv/bom-lines.csv', data: toCsv(['drawing number', 'drawing rev', 'pos.', 'part no.', 'part rev', 'qty', 'description', 'links to drawing'], (db.assemblies || []).flatMap(a => (a.items || []).map(i => [a.number, a.rev, i.pos, i.partNo, i.rev, i.qty, db.parts?.[i.partNo]?.description || '', i.assemblyId || '']))) },
        { name: 'csv/customers.csv', data: toCsv(['id', 'name', 'VAT no.', 'country', 'address', 'e-mail', 'discount %'], (db.customers || []).map(c => [c.id, c.name, c.vatNo, c.country, c.address, c.email, c.discount])) },
        { name: 'csv/orders.csv', data: toCsv(['order', 'date', 'customer', 'status', 'reference', 'lines'], (db.orders || []).map(o => [o.number, o.createdAt || o.date || '', o.customerId, o.status, o.reference, (o.lines || []).length])) },
        { name: 'csv/revision-log.csv', data: toCsv(['date', 'action', 'drawing', 'rev', 'key', 'by', 'details'], (db.revLog || []).map(r => [r.at, r.action, r.number, r.rev, r.key, r.by, r.details || r.note || ''])) },
      ];
      const readme = [
        'SPARE PARTS PORTAL — EXPORT', '', `Exported: ${exportedAt}`, `Portal version: ${version}`, '',
        'portal-data.json   all the information (the same structure the portal uses). Pictures are not inside it:',
        '                   a value "zip:files/…" points to the picture file in this ZIP.',
        'csv/               the same information as tables for Excel (separator ;).',
        'files/             pictures that were added in the portal (part pictures, photos, uploaded drawings, covers).',
        'catalog/           files of the imported parts books (product photos; drawing pages and PDFs if chosen).',
        '', 'User log-ins are listed without passwords.', '',
      ].join('\r\n');
      const entries = [{ name: 'README.txt', data: readme }, { name: 'portal-data.json', data: JSON.stringify(data, null, 1) }, ...csv, ...files];
      msg('Packing the ZIP…');
      const zip = await makeZip(entries, (i, n) => { if (i % 25 === 0) msg(`Packing ${i} / ${n}…`); });
      const fname = `portal-export-${new Date().toISOString().slice(0, 10)}.zip`, url = URL.createObjectURL(zip);
      const a = document.createElement('a'); a.href = url; a.download = fname; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
      msg(`Ready: ${fname} — ${(zip.size / 1e6).toFixed(1)} MB, ${entries.length} files`); toast('Downloaded: ' + fname);
    } catch (er) { msg(''); toast('Export failed: ' + (er.message || er)); }
    btn.disabled = false;
  };
}

/* =========================================================
   SEARCHABLE DRAWING PICKER — every <select class="asmpick"> gets a filter box.
   The real <select> stays (hidden) and keeps its value, so the editors' code is unchanged;
   choosing an entry sets the select's value and fires its normal "change" event.
   ========================================================= */
function enhancePicker(sel) {
  if (sel.dataset.enh) return; sel.dataset.enh = '1';
  const norm = s => String(s).replace(/ /g, ' ').toLowerCase();
  const items = [...sel.querySelectorAll('option')].map(o => ({ o, group: o.parentElement.tagName === 'OPTGROUP' ? o.parentElement.label : '', text: o.textContent, key: norm(o.textContent + ' ' + (o.parentElement.label || '') + ' ' + (typeof CATALOG !== 'undefined' ? CATALOG : []).filter(m => m.overviewId === o.value || (m.assemblyIds || []).includes(o.value)).map(m => m.name).join(' ')) }));
  const box = document.createElement('div'); box.className = 'apk';
  box.innerHTML = `<button type="button" class="apk-btn asmpick"></button><div class="apk-pop" hidden><input class="apk-q" placeholder="Filter: drawing number, title or product (e.g. K45)…" autocomplete="off"><div class="apk-info muted small"></div><div class="apk-list" role="listbox"></div></div>`;
  sel.after(box); sel.style.display = 'none';
  const btn = box.querySelector('.apk-btn'), pop = box.querySelector('.apk-pop'), q = box.querySelector('.apk-q'), list = box.querySelector('.apk-list'), info = box.querySelector('.apk-info');
  let shown = [], hi = 0;
  const label = () => { const o = sel.selectedOptions[0]; btn.textContent = o ? o.textContent : '— choose a drawing —'; btn.title = btn.textContent.replace(/ +/g, ' '); };
  const draw = () => {
    const words = norm(q.value).trim().split(/\s+/).filter(Boolean);
    shown = items.filter(it => words.every(w => it.key.includes(w)));
    hi = Math.max(0, Math.min(hi, shown.length - 1));
    let g = null, h = '';
    shown.forEach((it, i) => {
      if (it.group !== g) { g = it.group; if (g) h += `<div class="apk-grp">${esc(g)}</div>`; }
      h += `<div class="apk-opt${i === hi ? ' hi' : ''}${it.o.value === sel.value ? ' cur' : ''}" data-i="${i}" role="option">${esc(it.text)}</div>`;
    });
    list.innerHTML = h || '<div class="apk-none muted">No drawing matches</div>';
    info.textContent = words.length ? `${shown.length} of ${items.length} drawings` : `${items.length} drawings — type to filter`;
    list.querySelector('.hi')?.scrollIntoView({ block: 'nearest' });
  };
  const open = () => { pop.hidden = false; q.value = ''; hi = Math.max(0, items.findIndex(it => it.o.value === sel.value)); draw(); q.focus(); };
  const close = () => { pop.hidden = true; };
  const pick = it => { close(); if (!it || it.o.value === sel.value) return; sel.value = it.o.value; label(); sel.dispatchEvent(new Event('change', { bubbles: true })); };
  btn.onclick = () => pop.hidden ? open() : close();
  q.oninput = () => { hi = 0; draw(); };
  q.onkeydown = e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); hi = Math.max(0, Math.min(shown.length - 1, hi + (e.key === 'ArrowDown' ? 1 : -1))); draw(); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(shown[hi]); }
    else if (e.key === 'Escape') { close(); btn.focus(); }
  };
  list.onmousedown = e => { const d = e.target.closest('.apk-opt'); if (d) { e.preventDefault(); pick(shown[+d.dataset.i]); } };
  document.addEventListener('mousedown', e => { if (!box.contains(e.target)) close(); });
  sel.addEventListener('change', label);
  label();
}
new MutationObserver(() => document.querySelectorAll('select.asmpick:not([data-enh])').forEach(enhancePicker)).observe(document.body, { childList: true, subtree: true });

/* =========================================================
   USERS AND ACCOUNT TYPES
   ========================================================= */
/** Administration tabs this account may open (by its rights) */
const adminTabs = () => adminTabsAll().filter(t => t[0] === 'atools' || toolOn('tab:' + t[0]));   // without the pages hidden in Administrator tools
function adminTabsAll() {
  return [['pdfkeys', '🧩 PDF configurator', has('admin.settings')], ['datasheet', '📋 Data sheet', has('admin.parts', 'admin.parts.edit', 'admin.drawings', 'admin.customers', 'admin.customers.edit', 'admin.revlog')], ['forside', '🏠 Forside', has('admin.drawings')], ['fdesign', '🖌 Forside designer', has('admin.settings')], ['top', '★ Top level', has('admin.drawings')], ['bomed', '✏ BOM editor', has('admin.drawings')],
    ['parts', 'Parts and prices', has('admin.parts', 'admin.parts.edit')], ['customers', 'Customers', has('admin.customers', 'admin.customers.edit')],
    ['users', `Users${ME?.pendingCount ? ` <span class="count">${ME.pendingCount}</span>` : ''}`, has('admin.users')], ['roles', '🔑 Account types', has('admin.users')],
    ['dlist', 'Drawing list', has('admin.drawings', 'admin.parts')], ['plist', 'Picture list', has('admin.drawings', 'admin.parts')],
    ['cpdf', '📄 Catalog PDF', has('admin.settings')], ['designer', '🎨 Catalog Designer', has('admin.settings')], ['errors', '⚠ Error check', has('admin.settings')], ['ipdf', '🖱 Interactive PDF', has('admin.settings')], ['photos', '🖼 Photo editor', has('admin.parts.edit')], ['drawings', 'Drawings and balloons', has('admin.drawings')],
    ['upload', '⬆ Upload drawings & pictures', has('admin.drawings')], ['import', '⬆ Import data', has('admin.drawings')],
    ['revlog', 'Revision log', has('admin.revlog')], ['trash', '🗑 Deleted', has('admin.drawings')], ['export', '💾 Data backup', has('admin.export')], ['publish', '☁ Publish', has('admin.publish') && !!window.LocalAPI], ['atools', '🧰 Administrator tools', isAdminRole()]].filter(t => t[2]);
}
const STATUS = { pending: ['Waiting for approval', 'b-warn'], active: ['Active', 'b-ok'], blocked: ['Blocked', 'b-bad'] };
const stBadge = s => `<span class="badge ${STATUS[s]?.[1] || ''}">${STATUS[s]?.[0] || esc(s)}</span>`;

async function adminUsers(head) {
  const [us, cs, roles] = await Promise.all([api('/api/admin/users'), api('/api/admin/customers'), api('/api/admin/roles')]);
  const pend = us.filter(u => u.status === 'pending'), rest = us.filter(u => u.status !== 'pending');
  if (ME) { ME.pendingCount = pend.length; renderNav(); }
  const roleName = id => roles.find(r => r.id === id)?.name || '—';
  $('#view').innerHTML = `<div class="card">${head}
    <h3 style="margin:6px 0">New account requests ${pend.length ? `<span class="badge b-warn">${pend.length}</span>` : ''}</h3>
    ${pend.length ? `<table><thead><tr><th>Asked on</th><th>Name</th><th>Company</th><th>E-mail</th><th>Phone</th><th>Message</th><th></th></tr></thead><tbody>
      ${pend.map(u => `<tr><td class="nowrap">${fdt(u.createdAt)}</td><td><b>${esc(u.name)}</b></td><td>${esc(u.company)}</td><td>${esc(u.email)}</td><td>${esc(u.phone)}</td><td class="small">${esc(u.message)}</td>
        <td class="nowrap"><button class="btn sm ok" data-approve="${u.id}">✔ Approve…</button> <button class="btn sm bad" data-reject="${u.id}">✕ Reject</button></td></tr>`).join('')}</tbody></table>`
      : '<p class="muted small">No requests waiting. People ask for an account on the sign-in page (“Request an account”); you approve them here and choose their account type.</p>'}
    <div class="toolbar" style="margin-top:18px"><h3 style="margin:0">Accounts</h3><input id="uq" placeholder="Filter: name, e-mail, company, type…" style="width:260px"><span class="grow"></span><a class="btn" href="#/admin/roles">🔑 Account types</a> <button class="btn pri" data-act="unew">+ New user</button></div>
    <table><thead><tr><th>Name</th><th>E-mail</th><th>Account type</th><th>Customer / company</th><th>Status</th></tr></thead><tbody id="ubody"></tbody></table></div>`;
  const draw = () => { const q = $('#uq').value.toLowerCase().trim(); $('#ubody').innerHTML = rest.filter(u => !q || [u.name, u.email, u.company, u.customerName, roleName(u.role)].join(' ').toLowerCase().includes(q))
    .map(u => `<tr class="click" data-uid="${u.id}"><td><b>${esc(u.name)}</b>${u.id === ME.id ? ' <span class="muted small">(you)</span>' : ''}</td><td>${esc(u.email)}</td><td>${esc(roleName(u.role))}</td><td>${esc(u.customerName || u.company || '')}</td><td>${stBadge(u.status)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No accounts match</td></tr>'; };
  $('#uq').oninput = draw; draw();
  const form = (u, approving) => {
    modal(`<form><div class="mh">${approving ? 'Approve account request' : u ? 'Edit user' : 'New user'}</div><div class="mb form"><input type="hidden" name="id" value="${esc(u?.id)}">
      ${approving ? `<p class="full small muted" style="margin:0">${esc(u.name)}${u.company ? ' · ' + esc(u.company) : ''} asked on ${fdt(u.createdAt)}${u.message ? `: “${esc(u.message)}”` : ''}</p>` : ''}
      <label>Name<input name="name" value="${esc(u?.name)}" required></label><label>E-mail<input name="email" type="email" value="${esc(u?.email)}" required></label>
      <label>Company<input name="company" value="${esc(u?.company)}"></label><label>Phone<input name="phone" value="${esc(u?.phone)}"></label>
      <label>Account type<select name="role" id="urole" required><option value="">— choose —</option>${roles.map(r => `<option value="${r.id}" ${u?.role === r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></label>
      <label id="ucustl">Customer (prices, discount and orders of this customer)<select name="customerId"><option value="">— choose —</option>${cs.map(c => `<option value="${c.id}" ${u?.customerId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      <label>Status<select name="status">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${(approving ? 'active' : u?.status || 'active') === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></label>
      ${approving ? '' : `<label>${u ? 'New password (leave empty to keep)' : 'Password (min. 10)'}<input name="password" type="password" autocomplete="new-password" ${u ? '' : 'required minlength="10"'}></label>`}
      <div class="full small muted" id="urights"></div>
    </div><div class="mf">${u && !approving && u.id !== ME.id ? '<button type="button" class="btn bad" data-udel style="margin-right:auto">Delete account</button>' : ''}<button type="button" class="btn" data-act="close">Cancel</button><button class="btn pri">${approving ? '✔ Approve' : 'Save'}</button></div></form>`,
    async f => { await api('/api/admin/users', { body: f }); toast(approving ? `Approved: ${f.name} can sign in now` : 'Saved'); adminUsers(head); });
    const sync = () => { const r = roles.find(x => x.id === $('#urole').value); $('#ucustl').style.display = r?.isCustomer ? '' : 'none';
      $('#urights').innerHTML = r ? `<b>${esc(r.name)}</b> may: ${r.locked || r.rights.includes('*') ? 'everything' : r.rights.map(id => esc(rightLabel(id))).join(' · ') || 'nothing yet'}` : ''; };
    $('#urole').onchange = sync; sync();
    const del = $('[data-udel]'); if (del) del.onclick = async () => { if (!confirm(`Delete the account of ${u.name} (${u.email})?`)) return; try { await api(`/api/admin/users/${u.id}/delete`, { body: {} }); $('#modal').close(); toast('Account deleted'); adminUsers(head); } catch (er) { toast(er.message); } };
  };
  $('#view').onclick = async e => {
    if (e.target.closest('[data-act=unew]')) return form(null);
    const ap = e.target.closest('[data-approve]'); if (ap) return form(us.find(u => u.id === ap.dataset.approve), true);
    const rj = e.target.closest('[data-reject]');
    if (rj) { const u = us.find(x => x.id === rj.dataset.reject); if (!confirm(`Reject the request of ${u.name} (${u.email})? The request is deleted.`)) return; try { await api(`/api/admin/users/${u.id}/delete`, { body: {} }); toast('Request rejected'); adminUsers(head); } catch (er) { toast(er.message); } return; }
    const tr = e.target.closest('tr[data-uid]'); if (tr) form(us.find(u => u.id === tr.dataset.uid));
  };
}
const rightLabel = id => window.Rights.RIGHTS.flatMap(g => g[1]).find(r => r[0] === id)?.[1] || id;

async function adminRoles(head) {
  let roles = await api('/api/admin/roles');
  const render = () => {
    $('#view').innerHTML = `<div class="card">${head}
      <div class="toolbar"><p class="muted small" style="margin:0">Each account type has a list of what its people may see and do. Order them with ↑ ↓; a type can be deleted when nobody has it.</p><span class="grow"></span><button class="btn pri" data-rnew>+ New account type</button></div>
      <div class="rolelist">${roles.map((r, i) => {
        const all = r.locked || r.rights.includes('*');
        return `<div class="rolecard" data-rid="${r.id}">
          <div class="rolehead"><span class="roleord"><button class="btn sm" data-rmv="-1" ${i === 0 ? 'disabled' : ''} title="Move up">↑</button><button class="btn sm" data-rmv="1" ${i === roles.length - 1 ? 'disabled' : ''} title="Move down">↓</button></span>
            <b class="rolename">${esc(r.name)}</b>${r.isCustomer ? ' <span class="badge b-info">linked to a customer</span>' : ''}${r.locked ? ' <span class="badge b-gray">always everything</span>' : ''}
            <span class="grow"></span><button class="btn sm" data-redit>✏ ${r.locked ? 'Rename' : 'Edit rights'}</button>${r.locked ? '' : ` <button class="btn sm bad" data-rdel ${r.members.length ? `disabled title="${r.members.length} account(s) have this type"` : ''}>🗑 Delete</button>`}</div>
          <div class="rolerights small">${all ? '<span class="rr on">✔ everything</span>' : window.Rights.RIGHTS.map(([g, list]) => `<span class="rg">${esc(g)}:</span> ${list.map(([id, l]) => `<span class="rr ${r.rights.includes(id) ? 'on' : 'off'}">${r.rights.includes(id) ? '✔' : '✕'} ${esc(l)}</span>`).join(' ')}`).join('<br>')}</div>
          <div class="rolemembers small"><b>${r.members.length ? `${r.members.length} ${r.members.length === 1 ? 'person' : 'people'} now:` : 'Nobody has this type now.'}</b> ${r.members.map(m => `<span class="rm ${m.status}" title="${esc(m.email)} · ${STATUS[m.status]?.[0] || ''}">${esc(m.name)}${m.customerName ? ` <i>(${esc(m.customerName)})</i>` : ''}${m.status !== 'active' ? ` · ${STATUS[m.status]?.[0] || m.status}` : ''}</span>`).join('')}</div>
        </div>`; }).join('')}</div></div>`;
  };
  const form = r => {
    const all = r?.locked;
    modal(`<form><div class="mh">${r ? (all ? 'Rename account type' : `Account type: ${esc(r.name)}`) : 'New account type'}</div><div class="mb rolef">
      <label class="full">Name<input name="name" value="${esc(r?.name)}" required maxlength="60" placeholder="e.g. Dealer, Service technician"></label>
      ${all ? '<p class="muted small">The Administrator type always has every right, so you can never lock yourself out.</p>' : `
      <label class="chk"><input type="checkbox" name="isCustomer" ${r?.isCustomer ? 'checked' : ''}> <span>Accounts of this type belong to a <b>customer</b> (they see that customer’s prices and discount, and only its orders)</span></label>
      <div class="rightsform">${window.Rights.RIGHTS.map(([g, list]) => `<fieldset><legend>${esc(g)} <a href="#" class="small" data-rall>all</a> · <a href="#" class="small" data-rnone>none</a></legend>${list.map(([id, l]) => `<label class="chk"><input type="checkbox" name="r:${id}" ${r?.rights.includes(id) ? 'checked' : ''}> <span>${esc(l)}</span></label>`).join('')}</fieldset>`).join('')}</div>`}
    </div><div class="mf"><button type="button" class="btn" data-act="close">Cancel</button><button class="btn pri">Save</button></div></form>`,
    async f => { roles = await api('/api/admin/roles', { body: { id: r?.id, name: f.name, isCustomer: !!f.isCustomer, rights: Object.keys(f).filter(k => k.startsWith('r:')).map(k => k.slice(2)) } }); toast('Saved'); await refreshMe(); render(); });
    $('#modal-body').onclick = e => { const a = e.target.closest('[data-rall],[data-rnone]'); if (!a) return; e.preventDefault(); a.closest('fieldset').querySelectorAll('input').forEach(i => { i.checked = a.hasAttribute('data-rall'); }); };
  };
  render();
  $('#view').onclick = async e => {
    if (e.target.closest('[data-rnew]')) return form(null);
    const card = e.target.closest('[data-rid]'); if (!card) return;
    const r = roles.find(x => x.id === card.dataset.rid);
    try {
      if (e.target.closest('[data-redit]')) return form(r);
      if (e.target.closest('[data-rdel]')) { if (!confirm(`Delete the account type “${r.name}”?`)) return; roles = await api(`/api/admin/roles/${r.id}/delete`, { body: {} }); toast('Deleted'); return render(); }
      const mv = e.target.closest('[data-rmv]');
      if (mv) { const ids = roles.map(x => x.id), i = ids.indexOf(r.id), j = i + +mv.dataset.rmv; [ids[i], ids[j]] = [ids[j], ids[i]]; roles = await api('/api/admin/roles/order', { body: { ids } }); render(); }
    } catch (er) { toast(er.message); }
  };
}
/** my own rights may have changed (I edited my own account type) */
async function refreshMe() { try { const r = await api('/api/me'); ME = { ...r.user, pendingCount: ME?.pendingCount }; renderNav(); } catch { } }

/* ---------- "Request an account" (sign-in page) ---------- */
function showSignup() {
  const card = $('#login-form'); card.classList.add('hidden');
  let f = $('#signup-form');
  if (!f) {
    card.insertAdjacentHTML('afterend', `<form id="signup-form" class="login-card"><div class="logo">⚙️</div><h1>Request an account</h1>
      <p class="muted small">Fill in the form. The administrator checks your request and chooses what your account can see; you can sign in when it is approved.</p>
      <label>Name<input name="name" required maxlength="120" autocomplete="name"></label>
      <label>Company<input name="company" maxlength="120" autocomplete="organization"></label>
      <label>E-mail<input name="email" type="email" required maxlength="120" autocomplete="email"></label>
      <label>Phone<input name="phone" maxlength="40" autocomplete="tel"></label>
      <label>Message (optional)<textarea name="message" maxlength="1000" rows="2" placeholder="e.g. customer number, which machines you have"></textarea></label>
      <label>Password (min. 10 characters)<input name="password" type="password" required minlength="10" autocomplete="new-password"></label>
      <label>Repeat the password<input name="password2" type="password" required minlength="10" autocomplete="new-password"></label>
      <div id="signup-err" class="err"></div>
      <button class="btn pri wide">Send request</button>
      <p class="small center" style="margin:12px 0 0"><a href="#" id="signin-link">Back to sign in</a></p></form>`);
    f = $('#signup-form');
    $('#signin-link').onclick = e => { e.preventDefault(); f.classList.add('hidden'); card.classList.remove('hidden'); };
    f.onsubmit = async e => {
      e.preventDefault(); const d = Object.fromEntries(new FormData(f));
      if (d.password !== d.password2) { $('#signup-err').textContent = 'The two passwords are not the same'; return; }
      try {
        await api('/api/signup', { body: d });
        f.innerHTML = `<div class="logo">✉️</div><h1>Request sent</h1><p>Thank you, ${esc(d.name)}. The administrator will check your request. You can sign in with <b>${esc(d.email)}</b> when your account is approved.</p><p class="small center"><a href="#" id="signin-link2">Back to sign in</a></p>`;
        $('#signin-link2').onclick = ev => { ev.preventDefault(); f.remove(); card.classList.remove('hidden'); };
      } catch (er) { $('#signup-err').textContent = er.message; }
    };
  }
  f.classList.remove('hidden');
}

/* ---- small part pictures: with the mouse over one, a bigger window opens on top of it; moving the mouse moves the
   picture (every corner can be seen), the wheel zooms in and out. Off with Administrator tools › Look around (thumbpan) ---- */
(() => {
  let box = null, src = null, z = 1, nat = null, last = [0.5, 0.5], S = 114;   // S: size of the square = the picture made 2.6 times bigger, as before; it never changes, only its content
  const close = () => { box?.remove(); box = null; src?.classList.remove('pan'); src = null; };
  const paint = () => {
    if (!box || !nat) return;
    const f = Math.min(S / nat.w, S / nat.h) * z, w = nat.w * f, h = nat.h * f, [rx, ry] = last;
    const x = w <= S ? (S - w) / 2 : (S - w) * rx, y = h <= S ? (S - h) / 2 : (S - h) * ry;
    box.style.backgroundSize = `${w}px ${h}px`; box.style.backgroundPosition = `${x}px ${y}px`; box.dataset.z = z > 1.01 ? `${Math.round(z * 100)} %` : '';
  };
  document.addEventListener('mouseover', e => {
    const im = e.target.closest?.('img.thumb, img.plimg'); if (!im || im === src || !toolOn('thumbpan') || !im.complete || !im.naturalWidth) return;
    close(); src = im; im.classList.add('pan'); z = 1; last = [0.5, 0.5]; nat = { w: im.naturalWidth, h: im.naturalHeight };
    const r = im.getBoundingClientRect(); S = Math.round(Math.max(r.width, r.height) * 2.6); box = document.createElement('div'); box.className = 'thpan'; box.title = 'Move the mouse to look around · wheel = zoom · click = details';
    box.style.cssText = `width:${S}px;height:${S}px;left:${Math.max(4, Math.min(innerWidth - S - 4, r.left + r.width / 2 - S / 2))}px;top:${Math.max(4, Math.min(innerHeight - S - 4, r.top + r.height / 2 - S / 2))}px;background-image:url("${im.currentSrc || im.src}")`;
    box.onmousemove = ev => { const b = box.getBoundingClientRect(); last = [Math.min(1, Math.max(0, (ev.clientX - b.left) / b.width)), Math.min(1, Math.max(0, (ev.clientY - b.top) / b.height))]; paint(); };
    box.onmouseleave = close;
    box.addEventListener('wheel', ev => { ev.preventDefault(); z = Math.min(10, Math.max(1, z * (ev.deltaY < 0 ? 1.25 : 0.8))); paint(); }, { passive: false });
    box.onclick = () => { const t = src; close(); t?.click(); };
    document.body.append(box); paint();
  });
  addEventListener('scroll', close, true); addEventListener('hashchange', close);
})();

/* ---- Administration › Forside designer: how the product cards look (size, space, text, transparency, hidden, locked) ---- */
async function adminForsideDesign(head) {
  let cfg = ForsideDesign.get(SETTINGS?.forside), saved = JSON.stringify(cfg);
  const R = (k, label, lo, hi, unit = 'px', step = 1) => ({ k, label, lo, hi, unit, step }), C = (k, label) => ({ k, label, ck: 1 }), T = (k, label) => ({ k, label, tx: 1 }), O = (k, label, opts) => ({ k, label, opts }), H = (k, label) => ({ k, label, col: 1 });
  const roles = has('admin.users') ? await api('/api/admin/roles').catch(() => []) : [];
  let ids = [], multi = false;   // ids = the cards the panel changes; empty = all cards
  let as = roles.find(r => r.id === sessionStorage.getItem('fdAs')) || roles.find(r => r.id === ME.role) || null, sel = null;   // sel = the chosen place { box, id }
  const GROUPS = [
    ['Places', [O('layout', 'Cards', [['auto', 'Automatic, one after the other'], ['free', 'Free places']]), R('cols', 'Columns', 1, 5, ''),
      ...[0, 1, 2, 3, 4].flatMap(i => [O(`colCard.${i}`, `Cards column ${i + 1}`, [['', 'Photo on top'], ['side', 'Text left, photo right']])]), R('headSize', 'Size of the titles', 10, 60, 'px'), T('rest', 'Title of the part below')]],
    ['Cards', [R('cardW', 'Width (smallest)', 100, 600), R('cardH', 'Height of every row (0 = automatic)', 0, 600, 'px', 5), R('photoH', 'Photo height', 60, 600), R('photoW', 'Photo width (text left)', 20, 80, '%'), R('gap', 'Space between', 0, 80), R('pad', 'Space inside', 0, 40), R('radius', 'Round corners', 0, 40), R('opacity', 'Visible', 10, 100, '%', 5),
      O('fit', 'Photo', [['contain', 'Whole photo'], ['cover', 'Fill the box (cut)']]), C('shadow', 'Lift the card under the mouse')]],
    ['Only for the chosen card', [O('kind', 'Shape', [['', 'As its column'], ['top', 'Photo on top'], ['side', 'Text left, photo right']]), R('zoom', 'Photo zoom', 30, 300, '%', 5), R('px', 'Photo left – right', 0, 100, '%'), R('py', 'Photo up – down', 0, 100, '%'), C('low', 'Only as high as its content')]],
    ['Text', [R('seriesSize', 'Series size', 8, 30, 'px', 0.5), R('titleSize', 'Name size', 9, 48, 'px', 0.5), R('textSize', 'Description size', 8, 30, 'px', 0.5), R('lines', 'Description lines', 1, 12, ''), C('titleTop', 'Name above the photo'), C('upper', 'Name in capital letters'), C('line', 'Line under the name'), H('lineColor', 'Colour of the line'),
      O('align', 'Alignment', [['left', 'Left'], ['center', 'Centre']]), C('showText', 'Show the description')]],
    ['Hidden product (only administrators see it)', [R('hidden.opacity', 'Visible', 10, 100, '%', 5), C('hidden.gray', 'Black and white'), R('hidden.blur', 'Blur', 0, 12), C('hidden.show', 'Show the label'), T('hidden.label', 'Label')]],
    ['Locked product (customers see it, can not open it)', [R('locked.opacity', 'Visible', 10, 100, '%', 5), C('locked.gray', 'Black and white'), R('locked.blur', 'Blur', 0, 12), C('locked.icon', 'Padlock on the photo'), T('locked.label', 'Label'), T('locked.note', 'Text under the name')]],
  ];
  const nm = id => list.find(m => m.id === id)?.name || id, sideOf = id => cfg.layout === 'free' && cfg.colCard[cfg.places[id]?.[0]] === 'side';
  const getK = k => ids.length && ForsideDesign.OWN[k] ? (k === 'kind' ? cfg.cards?.[ids[0]]?.kind || '' : ForsideDesign.card(cfg, ids[0], sideOf(ids[0]))[k]) : k.split('.').reduce((o, x) => o?.[x], cfg);
  const setK = (k, v) => { if (ids.length) { if (ForsideDesign.OWN[k]) { cfg.cards = { ...cfg.cards }; for (const id of ids) { const c = { ...cfg.cards[id], [k]: v }; if (k === 'kind' && !v) delete c.kind; if (Object.keys(c).length) cfg.cards[id] = c; else delete cfg.cards[id]; } } return; } const p = k.split('.'); if (p.length > 1) cfg[p[0]][p[1]] = v; else cfg[k] = v; };
  const list = PkNav.all(true), ex = list.find(m => productPhoto(m)) || list[0];
  const sample = ex ? [{ ...ex, hidden: false, locked: false }, { ...ex, hidden: true, locked: false }, { ...ex, hidden: false, locked: true }] : [];
  $('#view').innerHTML = `<div class="card">${head}
    <p class="muted small">How the product cards of the front page look. The preview on the right changes while you move the sliders; customers see it after <b>Save</b>. To hide or lock a product: tick it in <a href="#/admin/forside">🏠 Forside</a>.</p>
    <div class="fdgrid"><div class="fdctl"><div class="fdscope" id="fdscope"></div>${GROUPS.map(([g, items]) => `<div class="${g === 'Places' ? 'fdfree' : 'fdg'}" data-g="${g === 'Only for the chosen card' ? 'one' : g.slice(0, 6)}"><h4>${g}</h4>${items.map(i => i.ck ? `<label class="ck"><input type="checkbox" data-k="${i.k}"> ${i.label}</label>`
      : i.col ? `<label class="tx">${i.label}<input type="color" data-k="${i.k}"></label>`
      : i.tx ? `<label class="tx">${i.label}<input data-k="${i.k}" maxlength="80"></label>`
      : i.opts ? `<label class="tx">${i.label}<select data-k="${i.k}">${i.opts.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>`
      : `<label>${i.label}<input type="range" data-k="${i.k}" min="${i.lo}" max="${i.hi}" step="${i.step}"><output data-o="${i.k}"></output></label>`).join('')}</div>`).join('')}
      <div class="row" style="margin-top:12px"><button class="btn pri" id="fdsave">Save</button><button class="btn" id="fdundo">Discard</button><button class="btn" id="fdstd" title="Back to the standard look (press Save to keep it)">Standard</button></div></div>
      <div class="fdprev">${roles.length ? `<label class="fdas">👁 See the front page as <select id="fdas">${asOptions(roles, as)}</select><span class="small muted">The picture below and your Catalogue page change; you stay signed in as you are.</span></label>` : ''}<h5>Front page</h5><p class="small muted" id="fdhint"></p><div class="fdbar" id="fdbar" hidden></div><div class="fdwin"><div id="fdp1"></div></div><div id="fdsample"><h5>Examples only, not part of the front page: normal · hidden · locked</h5><div id="fdp2"></div></div></div></div></div>`;
  const unit = Object.fromEntries(GROUPS.flatMap(g => g[1]).map(i => [i.k, i.unit]));
  const fill = () => { const one = ids.length > 0;
    $('#fdscope').hidden = !toolOn('fdcard'); $('#fdscope').classList.toggle('on', one); $('#fdscope').innerHTML = one ? `<div>✏ Changes only: <b>${ids.map(i => esc(nm(i))).join(', ')}</b></div><div class="row"><button type="button" class="btn sm" data-sc="all">All cards</button>${ids.length === 1 && cfg.layout === 'free' && cfg.places[ids[0]] ? '<button type="button" class="btn sm" data-sc="col">＋ Whole column</button>' : ''}${ids.some(i => cfg.cards?.[i]) ? '<button type="button" class="btn sm" data-sc="same" title="Removes the own settings of the chosen cards">↺ Same as the others</button>' : ''}</div>`
      : '<div>✏ Changes <b>all cards</b></div><div class="small muted">Click a card in the preview to change only that one. Ctrl + click: several cards.</div>';
    $$('.fdctl [data-g]').forEach(g => { g.hidden = one ? !['one', 'Cards', 'Text'].includes(g.dataset.g) : g.dataset.g === 'one'; });
    $$('[data-k]').forEach(el => { const v = getK(el.dataset.k); if (el.type === 'checkbox') el.checked = !!v; else el.value = v; const o = $(`[data-o="${el.dataset.k}"]`); if (o) o.textContent = v + (unit[el.dataset.k] || '');
    const i = +(el.dataset.k.match(/^colCard\.(\d)/)?.[1] ?? -1), free = cfg.layout === 'free'; if (i >= 0 || ['cols', 'rest', 'headSize'].includes(el.dataset.k)) el.closest('label').hidden = !free || i >= cfg.cols; if (el.dataset.k === 'cardW') el.closest('label').title = free ? 'Used for the part below the free places' : '';
    if (ForsideDesign.OWN[el.dataset.k] || ['cardW', 'cardH', 'gap', 'shadow'].includes(el.dataset.k)) { const l = el.closest('label'); l.hidden = one && !ForsideDesign.OWN[el.dataset.k]; l.classList.toggle('own', one && ids.some(x => cfg.cards?.[x]?.[el.dataset.k] !== undefined)); } }); };
  const paint = () => {
    const mine = !as || as.id === ME.role, edit = mine && cfg.layout === 'free' && toolOn('fdfree');
    $('#fdp1').innerHTML = seeAs(mine ? null : as, () => `<div class="fdnav"><b>${esc(SETTINGS?.company?.name || SETTINGS?.company || '')}</b>${navItems().map(([k, l]) => `<span class="${k === 'catalog' ? 'on' : ''}">${l}</span>`).join('')}<i>${esc(as?.name || ME.name)}</i></div>${forsideHtml(cfg, edit)}`);
    $('#fdp1').classList.toggle('fdedit', edit); $('#fdhint').textContent = edit ? 'Works like a table: drag a card to its place, or click it and then an empty place. Click a card, title or empty place to change its width and height; hold Shift and click another place to merge them. “Empty” places stay empty on the front page. Drop a card in the part below to take it out.' : mine ? '' : `This is what “${as.name}” sees: the menu, the products and the buttons on the cards.`;
    $('#fdbar').hidden = !edit; $('#fdsample').hidden = !mine; if (sel && edit) $$('#fdp1 [data-slot]').forEach(x => { if (x.dataset.slot !== 'rest' && ForsideDesign.hit(x.dataset.slot.split(',').map(Number), sel.box)) x.classList.add('fpick'); }); if (mine) ids.forEach(i => $(`#fdp1 [data-pc="${CSS.escape(i)}"]`)?.classList.add('fpick')); $('#fdp1').classList.toggle('fdpick', mine && toolOn('fdcard'));
    $('#fdp2').innerHTML = `<div ${forsideAttrs(cfg)}><div class="pgrid">${forsideCards(sample.slice(0, 2), cfg, false)}${forsideCards(sample.slice(2), cfg, true)}</div></div>`;
    $('#fdsave').textContent = JSON.stringify(cfg) !== saved ? 'Save •' : 'Save';
    $$('#fdp1 [data-pc], #fdp1 .fmod').forEach(x => { x.draggable = edit; }); $$('#fdp1 img').forEach(x => { x.draggable = false; });
    $$('#fdp2 a').forEach(a => a.onclick = e => e.preventDefault());
  };
  $('#fdscope').onclick = e => { const b = e.target.closest('[data-sc]')?.dataset.sc; if (!b) return; if (b === 'same') { cfg.cards = { ...cfg.cards }; ids.forEach(i => delete cfg.cards[i]); fill(); return paint(); }
    if (b === 'all') { sel = null; multi = false; } else { const c = cfg.places[ids[0]][0]; multi = true; sel = null; ids = list.filter(m => cfg.places[m.id]?.[0] === c).map(m => m.id); } bar(); paint(); };
  $('.fdctl').oninput = e => { const el = e.target.closest('[data-k]'); if (!el) return; setK(el.dataset.k, el.type === 'checkbox' ? el.checked : el.type === 'range' ? +el.value : el.value);
    if (el.dataset.k === 'layout' && cfg.layout === 'free' && !Object.keys(cfg.places).length) list.filter(m => !m.hidden).forEach((m, i) => { cfg.places[m.id] = [i % cfg.cols, Math.floor(i / cfg.cols), 1, 1]; });   // start with the order of today
    if (['layout', 'cols'].includes(el.dataset.k)) { sel = null; multi = false; bar(); } fill(); paint(); };
  if ($('#fdas')) $('#fdas').onchange = e => { as = roles.find(r => r.id === e.target.value); sessionStorage.setItem('fdAs', as.id); sel = null; multi = false; bar(); paint(); };
  /* free places, like a table: drag, click, merge, width and height */
  const P1 = $('#fdp1'), editing = () => P1.classList.contains('fdedit'), nums = s => s.split(',').map(Number);
  const pick = id => { const b = ForsideDesign.get(cfg).places[id]; sel = b ? { id, box: b } : null; };
  const use = (r, id) => { multi = false; if (!r) return toast('The table can not be longer'); Object.assign(cfg, r); if (id) pick(id); else sel = null; bar(); paint(); };
  const put = (id, s) => use(ForsideDesign.place(cfg, id, s === 'rest' ? null : nums(s).slice(0, 2)), s === 'rest' ? null : id);
  const inBox = b => Object.entries(ForsideDesign.get(cfg).places).filter(([k, x]) => (cfg.mods[k] || list.some(m => m.id === k)) && ForsideDesign.hit(x, b));
  const add = type => { const id = 'zz_' + Date.now().toString(36); let base = cfg, box = sel && !sel.id && !inBox(sel.box).length ? sel.box : null;
    if (!box) { const r = sel?.id && !sel.rest ? sel.box[1] : 0; base = ForsideDesign.addRow(cfg, r); if (!base) return use(null); box = [0, r, cfg.cols, 1]; }
    cfg.mods = { ...cfg.mods, [id]: { type, text: '' } }; use(ForsideDesign.place({ ...cfg, ...base }, id, box), id); $('#fbtext')?.focus(); };
  const merge = () => { const all = inBox(sel.box); if (all.length > 1) return toast('Only one card or title can stand in merged places. Move the others first.');
    if (all.length) return use(ForsideDesign.place(cfg, all[0][0], sel.box), all[0][0]); add('space'); };
  const bar = () => { if (!multi) ids = toolOn('fdcard') && sel?.id && !cfg.mods[sel.id] ? [sel.id] : []; fill(); const mod = sel?.id && cfg.mods[sel.id], one = sel && !sel.rest, many = one && !sel.id && sel.box[2] * sel.box[3] > 1, sz = (k, l, v) => `<span class="fbsz">${l} <button class="btn sm" data-sz="${k},-1">−</button><b>${v}</b><button class="btn sm" data-sz="${k},1">＋</button></span>`;
    $('#fdbar').innerHTML = `<button class="btn sm" data-b="title" title="A title in the chosen place, or in a new row above it">＋ Title</button><button class="btn sm" data-b="space" title="An empty block that keeps its place">＋ Space</button><button class="btn sm" data-b="row" title="A new empty row above the chosen place">＋ Row</button>
      ${one ? `<button class="btn sm" data-b="delrow" title="Removes this row; cards in it go to the part below">✕ Row</button>` : ''}${many ? '<button class="btn sm pri" data-b="merge">⊞ Merge</button>' : ''}
      ${one && sel.id ? `${sz(2, 'Columns wide', sel.box[2])}${sz(3, 'Rows high', sel.box[3])}${sel.box[2] * sel.box[3] > 1 ? '<button class="btn sm" data-b="split">Split</button>' : ''}<button class="btn sm" data-b="out">${mod ? '🗑 Remove' : '↓ Take out'}</button>` : ''}
      ${one ? `<label class="fbsz">Row height <input type="number" id="fbh" min="0" max="800" step="10" value="${cfg.rowH[sel.box[1]] || ''}" placeholder="auto"> px</label>` : ''}
      ${mod?.type === 'title' ? `<input id="fbtext" maxlength="80" placeholder="Text of the title" value="${esc(mod.text)}">` : ''}`; };
  $('#fdbar').onclick = e => { const z = e.target.closest('[data-sz]')?.dataset.sz.split(','), b = e.target.closest('[data-b]')?.dataset.b, r = sel && !sel.rest ? sel.box[1] : 0;
    if (z) { const x = [...sel.box]; x[z[0]] += +z[1]; if (x[2] < 1 || x[3] < 1 || x[2] > cfg.cols || x[3] > 10) return; return use(ForsideDesign.place(cfg, sel.id, x), sel.id); }
    if (b === 'title' || b === 'space') add(b); else if (b === 'row') use(ForsideDesign.addRow(cfg, r)); else if (b === 'delrow') use(ForsideDesign.delRow(cfg, r));
    else if (b === 'merge') merge(); else if (b === 'split') use(ForsideDesign.place(cfg, sel.id, [sel.box[0], r, 1, 1]), sel.id); else if (b === 'out') use(ForsideDesign.place(cfg, sel.id, null)); };
  $('#fdbar').oninput = e => { if (e.target.id === 'fbtext') cfg.mods[sel.id].text = e.target.value; else if (e.target.id === 'fbh') { const r = sel.box[1], v = +e.target.value; cfg.rowH = { ...cfg.rowH }; if (v >= 10) cfg.rowH[r] = Math.min(800, v); else delete cfg.rowH[r]; } paint(); };
  P1.onclick = e => { e.preventDefault(); const pc = e.target.closest('[data-pc]')?.dataset.pc, mine = !as || as.id === ME.role;
    if (pc && mine && toolOn('fdcard') && (e.ctrlKey || e.metaKey)) { multi = true; sel = null; ids = ids.includes(pc) ? ids.filter(x => x !== pc) : [...ids, pc]; if (!ids.length) multi = false; bar(); return paint(); }
    if (mine && !editing()) { sel = pc && sel?.id !== pc ? { id: pc, rest: true, box: [-1, -1, 1, 1] } : null; multi = false; bar(); return paint(); }
    if (!editing()) return; multi = false; const el = e.target.closest('[data-slot]'), s = el?.dataset.slot, card = e.target.closest('[data-pc]')?.dataset.pc; if (!s) return;
    if (s === 'rest') sel = card && sel?.id !== card ? { id: card, rest: true, box: [-1, -1, 1, 1] } : null;
    else { const b = nums(s), id = el.dataset.it;
      if (e.shiftKey && sel && !sel.rest) { const a = sel.box, c = Math.min(a[0], b[0]), r = Math.min(a[1], b[1]); sel = { box: [c, r, Math.max(a[0] + a[2], b[0] + b[2]) - c, Math.max(a[1] + a[3], b[1] + b[3]) - r] }; }
      else if (!id && sel?.id) return put(sel.id, s); else sel = id && id !== sel?.id ? { id, box: b } : id || (sel && sel.box.join() === s) ? null : { box: b }; }
    bar(); paint(); };
  P1.ondragstart = e => { const id = e.target.closest?.('[data-it]')?.dataset.it || e.target.closest?.('[data-pc]')?.dataset.pc; if (!editing() || !id) return e.preventDefault(); e.dataTransfer.setData('text/plain', 'card:' + id); e.dataTransfer.effectAllowed = 'move'; };
  P1.ondragover = e => { if (!editing()) return; const s = e.target.closest('[data-slot]'); $$('#fdp1 .fover').forEach(x => x.classList.remove('fover')); if (s) { e.preventDefault(); s.classList.add('fover'); } };
  P1.ondrop = e => { const t = e.dataTransfer.getData('text/plain'), s = e.target.closest('[data-slot]')?.dataset.slot, id = t.slice(5); if (!editing() || !s || !t.startsWith('card:')) return; e.preventDefault(); if (cfg.mods[id] ? s !== 'rest' : list.some(m => m.id === id)) put(id, s); };
  const size = () => { const w = $('.fdwin')?.clientWidth; if (w) P1.style.zoom = Math.min(1, w / 1300); };   // the preview is the page on a wide screen, made smaller
  new ResizeObserver(size).observe($('.fdwin'));
  $('#fdstd').onclick = () => { cfg = ForsideDesign.get(null); sel = null; multi = false; bar(); paint(); };
  $('#fdundo').onclick = () => { cfg = JSON.parse(saved); sel = null; multi = false; bar(); paint(); };
  $('#fdsave').onclick = async () => { try { const r = await api('/api/admin/forside-design', { body: cfg }); SETTINGS = { ...SETTINGS, forside: r }; cfg = ForsideDesign.get(r); saved = JSON.stringify(cfg); sel = null; multi = false; bar(); paint(); toast('Front page design saved'); } catch (er) { toast(er.message); } };
  fill(); bar(); paint();
}

/* ---- Administration › Data sheet: every table with all its columns, read only; a filter above each column ---- */
async function adminDataSheet(head) {
  const tabs = Object.entries(DataSheet.TABLES).filter(([, [, r]]) => has(...r));
  let t = sessionStorage.getItem('dsTable'); if (!tabs.some(x => x[0] === t)) t = tabs[0]?.[0];
  $('#view').innerHTML = `<div class="card">${head}
    <p class="muted small">All the data as a sheet — only to look at, nothing can be changed here. Type above a column to filter it (<b>&gt;10</b>, <b>&lt;5</b> and <b>=text</b> also work); click a column name to sort.</p>
    <div class="row dstop"><select id="dst">${tabs.map(([k, [n]]) => `<option value="${k}" ${k === t ? 'selected' : ''}>${n}</option>`).join('')}</select>
      <input id="dsall" placeholder="Filter all columns…" style="min-width:260px"><button class="btn" id="dsclr">✖ Clear filters</button><span class="small muted" id="dsn"></span></div>
    <div class="dswrap" id="dsw"><p class="muted">Loading…</p></div></div>`;
  let data = [], cols = [], sort = null, f = {};
  const match = (v, q) => { const s = String(v ?? '').toLowerCase(); q = q.trim().toLowerCase(); if (!q) return true;
    const n = q.match(/^([<>])\s*(-?[\d.,]+)$/); if (n) { const x = parseFloat(String(v).replace(',', '.')), y = parseFloat(n[2].replace(',', '.')); return Number.isFinite(x) && (n[1] === '>' ? x > y : x < y); }
    if (q[0] === '=') return s === q.slice(1); return s.includes(q); };
  const draw = () => {
    const all = $('#dsall').value;
    let list = data.filter(r => (!all.trim() || cols.some(c => match(r[c], all))) && cols.every(c => !f[c] || match(r[c], f[c])));
    if (sort) { const [c, d] = sort; list = list.slice().sort((a, b) => { const x = a[c], y = b[c], nx = +x, ny = +y; return d * (x !== '' && y !== '' && !isNaN(nx) && !isNaN(ny) ? nx - ny : String(x).localeCompare(String(y), 'en', { numeric: true })); }); }
    $('#dsn').textContent = `${list.length} of ${data.length} lines · ${cols.length} columns`;
    $('#dsbody').innerHTML = list.map(r => `<tr>${cols.map(c => `<td title="${esc(String(r[c]))}">${esc(String(r[c]))}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${cols.length}" class="muted">No lines</td></tr>`;
    $$('#dsw th[data-c]').forEach(th => th.dataset.s = sort?.[0] === th.dataset.c ? (sort[1] > 0 ? '▲' : '▼') : '');
  };
  const load = async () => {
    sessionStorage.setItem('dsTable', t); f = {}; sort = null;
    try { data = await api('/api/admin/data-sheet/' + t); } catch (er) { $('#dsw').innerHTML = `<p class="muted">${esc(er.message)}</p>`; return; }
    const seen = new Set(); data.forEach(r => Object.keys(r).forEach(k => seen.add(k))); cols = [...seen];
    data = data.map(r => Object.fromEntries(cols.map(c => [c, r[c] ?? ''])));
    $('#dsw').innerHTML = `<table class="dstab"><thead><tr>${cols.map(c => `<th data-c="${esc(c)}">${esc(c)}</th>`).join('')}</tr><tr class="dsfrow">${cols.map(c => `<th><input data-f="${esc(c)}" placeholder="filter"></th>`).join('')}</tr></thead><tbody id="dsbody"></tbody></table>`;
    $('#dsw').oninput = e => { const i = e.target.closest('[data-f]'); if (i) { f[i.dataset.f] = i.value; draw(); } };
    $$('#dsw th[data-c]').forEach(th => th.onclick = () => { sort = sort?.[0] === th.dataset.c ? (sort[1] > 0 ? [th.dataset.c, -1] : null) : [th.dataset.c, 1]; draw(); });
    draw();
  };
  $('#dst').onchange = e => { t = e.target.value; $('#dsall').value = ''; load(); };
  $('#dsall').oninput = draw;
  $('#dsclr').onclick = () => { $('#dsall').value = ''; f = {}; $$('[data-f]').forEach(i => i.value = ''); draw(); };
  if (t) load(); else $('#dsw').innerHTML = '<p class="muted">You have no right to see any of the tables.</p>';
}
