/* =========================================================
   PDF CONFIGURATOR — "PDF keys": a key is a part number of its own (for example a public 40… number) that joins
   one or more top-level BOMs (10… / 20…) into ONE catalogue PDF, with its own page order. The key decides which
   Forside card gives which PDF. Completely apart from the products, their top level and the sub levels: nothing
   of those is changed; the key only reads the drawings. Server part: clean(). Browser part: the page and the PDF.
   ========================================================= */
(function (root, make) { const m = make(); if (typeof module === 'object' && module.exports) module.exports = m; else root.PdfKeys = m; })(this, () => {
  const s = (v, n) => typeof v === 'string' ? v.trim().slice(0, n) : '';
  const id = v => /^\w{1,60}$/.test(String(v || '')) ? String(v) : '';
  function clean(b, all = {}) {
    if (!b || typeof b !== 'object') throw Object.assign(new Error('Nothing to save'), { status: 400 });
    const key = s(b.key, 40); if (!key) throw Object.assign(new Error('The key (part number) is needed'), { status: 400 });
    const kid = /^K\w{1,24}$/.test(b.id || '') ? b.id : 'K' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    if (Object.values(all).some(k => k.id !== kid && k.key.toLowerCase() === key.toLowerCase())) throw Object.assign(new Error(`The key ${key} is already used`), { status: 400 });
    const old = all[kid] || {}, card = {};   // the card (photo, text, place, hidden, locked) is edited in Forside: kept as it is there
    for (const f of ['photo', 'text', 'order', 'hidden', 'locked', 'card', 'place']) if (old[f] !== undefined) card[f] = old[f];
    return {
      ...card, id: kid, key, name: s(b.name, 80) || key, title: s(b.title, 120), edition: s(b.edition, 60),
      roots: (Array.isArray(b.roots) ? b.roots : []).map(r => ({ asm: id(r?.asm), label: s(r?.label, 80), group: s(r?.group, 80) })).filter(r => r.asm).slice(0, 20),
      products: [...new Set((Array.isArray(b.products) ? b.products : []).map(id).filter(Boolean))].slice(0, 30),
      shared: b.shared === 'once' ? 'once' : 'repeat',   // parts lists used by several top levels: complete in every version, or printed once
      coverFrom: id(b.coverFrom), pageStyle: b.pageStyle === 'portrait' ? 'portrait' : 'landscape',
      interactive: !!b.interactive, photos: b.photos !== false, revisions: !!b.revisions, compress: ['high', 'total'].includes(b.compress) ? b.compress : 'normal',
      layout: Array.isArray(b.layout) ? b.layout.filter(x => x && typeof x.key === 'string' && x.key.length < 200).slice(0, 3000).map(x => ({ key: x.key, on: !!x.on })) : null,
      savedAt: new Date().toISOString(), savedBy: s(b.savedBy, 80),
    };
  }
  /* the first combined catalogue, "SG all" (SG, then SGS): made once, as soon as this browser's data has both top levels.
     Deleted or changed in the PDF configurator, it stays that way. */
  function firstKey(db) {
    if (db.settings.sgAllMade) return false;
    const top = no => { const l = db.assemblies.filter(a => a.number === no && !a.deleted); return l.find(a => db.machines.some(m => m.overviewId === a.id)) || l.sort((a, b) => String(b.rev).localeCompare(String(a.rev), 'en', { numeric: true }))[0]; };
    const sg = top('1010032931'), sgs = top('1010032926'); if (!sg || !sgs) return false;
    const keys = db.settings.pdfKeys ??= {}, m = db.machines.find(x => x.overviewId === sg.id) || db.machines.find(x => x.overviewId === sgs.id); db.settings.sgAllMade = true;
    if (!Object.values(keys).some(k => k.key.toLowerCase() === 'sg-all')) keys.KSGall = clean({ id: 'KSGall', key: 'SG-ALL', name: 'SG all', title: 'SG all', roots: [{ asm: sg.id, label: 'SG' }, { asm: sgs.id, label: 'SGS' }], coverFrom: m?.id, interactive: true }, keys);
    return true;
  }
  /* the card of a combined product, edited like the card of any product (Forside, Top level) */
  function editCard(db, kid, b) {
    const err = (status, msg) => Object.assign(new Error(msg), { status }), k = db.settings.pdfKeys?.[kid]; if (!k) throw err(404, 'Unknown combined product');
    if (b.name !== undefined) { const n = s(b.name, 80); if (!n) throw err(400, 'Name is required'); k.title = n; }
    if (b.description !== undefined) k.text = s(b.description, 600);
    if (b.order !== undefined) { k.order = Math.round(+b.order || 0); delete k.place; }
    if (b.hidden !== undefined) { delete k.card; if (b.hidden) k.hidden = true; else delete k.hidden; }
    if (b.locked !== undefined) { if (b.locked) k.locked = true; else delete k.locked; }
    if (b.photo === null || b.photo === '') delete k.photo;
    else if (b.photo !== undefined) {
      if (typeof b.photo !== 'string' || b.photo.length > 2200000 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+\/=]+$/.test(b.photo)) throw err(400, 'Photo must be a JPEG/PNG/WebP under ~1.5 MB');
      k.photo = b.photo;
    }
    if (b.top !== undefined) {   // another revision as top level of one version; ticks and page order follow
      const r = k.roots[b.top?.n], to = String(b.top?.asm || ''); if (!r) throw err(404, 'Unknown version');
      if (!db.assemblies.some(a => a.id === to)) throw err(404, 'Unknown drawing');
      if (k.roots.some(x => x !== r && x.asm === to)) throw err(409, 'This drawing is already a version of this product');
      const from = r.asm; r.asm = to; if (k.layout) k.layout = k.layout.map(x => ({ ...x, key: x.key.split(from).join(to) }));
    }
    return k;
  }
  /* to the bin (30 days); the products, drawings and parts lists it combines are not touched */
  function removeKey(db, kid, Trash, by) {
    const k = db.settings.pdfKeys?.[kid]; if (!k) throw Object.assign(new Error('Unknown combined product'), { status: 404 });
    Trash.add(db, 'pdfkey', k.title || k.name, { key: k }, by); delete db.settings.pdfKeys[kid]; return { ok: true };
  }
  return { clean, firstKey, editCard, removeKey };
});

if (typeof window !== 'undefined') {
  /* the pages of a key, in the form the catalogue PDF engine reads (the same engine as Catalog PDF) */
  window.catalogPlanKey = async function (kid, { ignoreSaved = false } = {}) {
    const cfg = await api('/api/pdf-keys/' + kid), asm = new Map(), rows = [], seen = new Set();
    PDF_STYLE = cfg.pageStyle === 'portrait' ? 'portrait' : 'landscape'; PDF_DESIGN = CatalogDesign.clean(cfg.design);
    PDF_OWN = new Map(Object.entries(cfg.designs || {}).map(([i, d]) => [i, CatalogDesign.merge(PDF_DESIGN, d)]));
    const get = async i => { if (!asm.has(i)) asm.set(i, await api('/api/assemblies/' + i).catch(() => null)); return asm.get(i); };
    rows.push({ key: 'cover', kind: 'cover', title: 'Cover (front page)' }, { key: 'toc', kind: 'toc', title: 'Contents' });
    /* "repeat": every top level is a complete part of its own. Its drawings get the id "<drawing>~<top level>", so links,
       page numbers, structure and contents stay inside that part; the pictures are stored only once in the file. */
    const repeat = cfg.shared !== 'once', top = n => cfg.roots[n].asm, raw = key => key.replace(/~\w+/, '');
    const copy = (a, i, own) => {
      const c = x => `${x}~${own}`, d = PDF_OWN.get(i) || PDF_DESIGN;
      asm.set(c(i), { ...a, items: a.items.map(x => x.subAssembly ? { ...x, subAssembly: { ...x.subAssembly, id: c(x.subAssembly.id) } } : x) });
      if (PDF_OWN.has(i) || d.tree.hide.length) PDF_OWN.set(c(i), { ...d, tree: { ...d.tree, hide: d.tree.hide.map(c) } });
      return c(i);
    };
    const walk = async (i0, depth, part) => {
      const i = repeat ? `${i0}~${top(part)}` : i0;
      if (seen.has(i)) return; seen.add(i);
      const a = await get(i0); if (!a) return;
      if (repeat) copy(a, i0, top(part));
      const lab = !depth && cfg.roots[part].label, base = { id: i, depth, part, title: lab ? `${lab} – ${a.title}` : a.title, number: a.number, rev: a.rev };
      (a.sheets || []).forEach((sh, k) => rows.push({ ...base, key: `dwg:${i}:${k}`, kind: 'dwg', sheet: k }));
      rows.push({ ...base, key: `bom:${i}`, kind: 'bom', lines: a.items.length });
      for (const k of [...new Set(a.items.filter(x => x.subAssembly).map(x => x.subAssembly.id))]) await walk(k, depth + 1, part);
    };
    const gOrder = [...new Set(cfg.roots.map(r => r.group || '\u0000' + r.asm))], order = cfg.roots.map((r, n) => [r, n]).sort((a, b) => gOrder.indexOf(a[0].group || '\u0000' + a[0].asm) - gOrder.indexOf(b[0].group || '\u0000' + b[0].asm) || a[1] - b[1]);
    for (const [r, n] of order) await walk(r.asm, 0, n);   // top levels of one group follow each other
    rows.push({ key: 'back', kind: 'back', title: 'Back cover' });
    let out = rows.map(r => ({ ...r, on: true }));
    if (cfg.layout && !ignoreSaved) {   // saved order and ticks; pages that are new since then come right after the page before them
      const byKey = new Map(rows.map(r => [r.key, r])), used = new Set(), ticked = new Map(cfg.layout.map(x => [raw(x.key), x.on]));
      out = [];   // a page saved with the other setting of "shared" is found by its drawing
      for (const x of cfg.layout) { const r = byKey.has(x.key) ? byKey.get(x.key) : rows.find(q => !used.has(q.key) && raw(q.key) === raw(x.key)); if (r && !used.has(r.key)) { used.add(r.key); out.push({ ...r, on: x.on }); } }
      rows.forEach((r, i) => {
        if (out.some(o => o.key === r.key)) return;
        const prev = rows.slice(0, i).reverse().find(p => out.some(o => o.key === p.key));
        out.splice(prev ? out.findIndex(o => o.key === prev.key) + 1 : 0, 0, { ...r, on: ticked.get(raw(r.key)) ?? true, isNew: !ticked.has(raw(r.key)) });
      });
    }
    if (repeat) {   // one version after the other, in the order of step 1; inside a version the saved order counts
      const pos = new Map(order.map(([, n], i) => [n, i])), a = out.findIndex(r => r.part !== undefined);
      out = out.map((r, i) => [r.part !== undefined ? pos.get(r.part) : i < a ? -1 : 1e9, i, r]).sort((x, y) => x[0] - y[0] || x[1] - y[1]).map(x => x[2]);
    }
    for (const r of out) if ((r.kind === 'cover' || r.kind === 'back') && !cfg[r.kind]) r.on = false;   // no picture
    const name = cfg.title || cfg.name;
    /* bottom left on every page: the version it belongs to, and the way back to the contents */
    const stamp = (plan, r, pgs) => {
      if (r.part === undefined) return;
      const root = cfg.roots[r.part], text = root.label || root.group || (asm.get(root.asm)?.title ?? ''), toc = plan.rows.find(x => x.kind === 'toc' && x.on), n = order.findIndex(x => x[1] === r.part);
      const bg = CatalogDesign.rgb(['#1f3a5f', '#2f6b3f', '#7a4b12', '#5b3a7a'][n % 4]), back = toc?.page && plan.interactive && InteractivePdf.clean(cfg.interactivePdf).links.contents;
      for (const pg of pgs) {
        const w = Math.min(230, pdfTextW(text, 8, true) + 14), x = 20, y = 8;
        pg.rect(x, y, w, 14, bg); pg.text(x + 7, y + 4.4, text, { size: 8, bold: true, color: '1 1 1', maxW: w - 12 });
        if (back) { pg.text(x + w + 10, y + 4.4, '« Contents', { size: 8, bold: true, color: bg }); pg.link(x + w + 6, y - 1, x + w + 62, y + 15, toc.page - 1); }
      }
    };
    return { m: { id: cfg.id, name, model: name, overview: { title: name } }, cfg, asm, rows: out, orderBeforeBack: true, ...(repeat && cfg.roots.length > 1 ? { stamp } : {}) };
  };

  window.createKeyPdf = async function (kid, { print = false, download = false, plan = null } = {}) {
    try {
      const p = plan || await catalogPlanKey(kid);
      return createCatalogPdf(null, { plan: p, edition: p.cfg.edition, pageStyle: PDF_STYLE, interactive: p.cfg.interactive, colored: p.cfg.interactive, order: p.cfg.interactive, revisions: p.cfg.revisions, photos: p.cfg.photos, compress: p.cfg.compress, print, download });
    } catch (er) { toast(er.message); }
  };

  /* ---- the way through the portal: Forside card of the key → page to choose the version → its top level ---- */
  const KEYS = () => Object.values(SETTINGS?.pdfKeys || {}), titleOf = k => k.title || k.name, hid = k => !!k.hidden || k.card === false;
  const nodes = () => new Map(CATALOG.flatMap(m => [...(m.assemblies || []), ...(m.overview ? [{ ...m.overview, linked: true }] : [])]).map(x => [x.id, x]));
  window.PkNav = {
    /* products and combined products together, in the order of the front page; combined ones are edited like any product */
    all(every = false) {
      const list = productsSorted(true);
      const cards = KEYS().filter(k => k.roots?.length).map(k => {
        const src = [k.coverFrom, ...(k.products || [])].map(i => CATALOG.find(m => m.id === i)).find(m => m && productPhoto(m)) || CATALOG.find(m => k.roots.some(r => m.overviewId === r.asm) && productPhoto(m)) || CATALOG.find(m => k.roots.some(r => (m.assemblyIds || []).includes(r.asm)) && productPhoto(m));
        const after = list.find(m => m.id === k.place), order = Number.isFinite(k.order) ? k.order : k.place === 'end' ? 1e9 : after ? (after.order || 0) + 0.5 : -1;
        return { id: k.id, combo: true, key: k.key, roots: k.roots, name: titleOf(k), series: k.roots.length > 1 ? `${k.roots.length} versions` : '', description: k.text ?? k.roots.map(r => r.label).filter(Boolean).join(' · '), photo: k.photo || null, fallback: src ? productPhoto(src) : null, order, hidden: hid(k), locked: !!k.locked };
      });
      return [...list, ...cards].filter(m => every || !m.hidden).sort((x, y) => (x.order || 0) - (y.order || 0) || String(x.name).localeCompare(String(y.name)));
    },
    badge: m => `<span class="badge b-info" title="Made in the PDF configurator from several top levels">🧩 Combined product · ${esc(m.key)}</span>`,
    /* Administration › Top level: one table of revisions for every version */
    topCard(m, drawings, revOf) {
      return `<div class="topcard combo" data-m="${esc(m.id)}"><div class="tophead"><b>${esc(m.name)}</b>${this.badge(m)}<span style="flex:1"></span><a class="btn sm" href="#/admin/pdfkeys" data-goconf>🧩 Configurator ›</a><button type="button" class="btn sm bad" data-pdel1>🗑 Delete product…</button></div>
        ${m.roots.map((r, n) => { const top = drawings.find(d => d.id === r.asm), revs = top ? revOf(top.number) : [];
          return `<div class="small" style="margin-top:10px"><b>${n + 1} · ${esc(r.label || top?.title || r.asm)}</b> <span class="muted">${top ? `${esc(top.number)} · active rev <b>${esc(top.rev)}</b>` : 'the drawing was not found'}</span></div>
          <table class="toptab"><thead><tr><th></th><th>Rev.</th><th>Title</th><th class="num">Lines</th><th class="num">Pages</th><th></th></tr></thead><tbody>${revs.map(d => `<tr class="${d.id === r.asm ? 'active' : ''}"><td>${d.id === r.asm ? '<span class="star" title="Active top level">★</span>' : ''}</td><td><b>${esc(d.rev)}</b></td><td><a href="#/catalog/${esc(d.id)}?set=${esc(m.id)}.${n}">${esc(d.title)}</a></td><td class="num">${d.lines}</td><td class="num">${d.sheets.length}</td>
            <td class="nowrap">${d.id === r.asm ? '<span class="muted small">active</span>' : `<button class="btn sm" data-combotop="${n}" data-asm="${esc(d.id)}">★ Make top</button>`} <button class="btn sm" data-editbom="${esc(d.id)}">✏ BOM</button> <button class="btn sm" data-editdwg="${esc(d.id)}">🖼 Drawing</button></td></tr>`).join('')}</tbody></table>`; }).join('')}</div>`;
    },
    async setTop(btn, drawings, reload) {
      const m = this.all(true).find(x => x.id === btn.closest('[data-m]').dataset.m), n = +btn.dataset.combotop, d = drawings.find(x => x.id === btn.dataset.asm);
      if (!confirm(`Use ${d.number} rev ${d.rev} as the top level of “${m.roots[n].label || d.title}” in “${m.name}”? The single products are not changed.`)) return;
      try { await productSave(m, { top: { n, asm: d.id } }); reload(`${d.number} rev ${d.rev} is now used in ${m.name}`); } catch (er) { toast(er.message); }
    },
    /* is this drawing part of the version that was chosen? → its structure and the way back */
    context(id) {
      const no = k => !has('admin.drawings') && (k.locked || hid(k)), q = location.hash.match(/[?&]set=(\w+)\.(\d+)/); if (q) sessionStorage.setItem('pkSet', `${q[1]}.${q[2]}`);
      const [kid, n] = (sessionStorage.getItem('pkSet') || '').split('.'), k = SETTINGS?.pdfKeys?.[kid], r = k?.roots[+n]; if (!r || no(k)) return null;
      const all = nodes(), got = new Map(), walk = i => { const x = all.get(i); if (!x || got.has(i)) return; got.set(i, { ...x, linked: true }); (x.children || []).forEach(walk); };
      walk(r.asm); if (!got.has(id)) return null;
      return { m: { id: k.id, name: titleOf(k), overviewId: r.asm, overview: got.get(r.asm), assemblies: [...got.values()] },
        crumb: `<a href="#/product/${k.id}">${esc(titleOf(k))}</a> › ${id === r.asm ? esc(r.label || '') : `<a href="#/catalog/${esc(r.asm)}">${esc(r.label || got.get(r.asm).title)}</a> ›`}` };
    },
    async view(kid) {
      const k = SETTINGS.pdfKeys[kid], here = location.hash, L = (i, n) => `#/catalog/${esc(i)}?set=${kid}.${n}`;
      if (!has('admin.drawings')) {
        if (hid(k)) return location.replace('#/catalog');
        if (k.locked) { const D = ForsideDesign.get(SETTINGS?.forside); $('#view').innerHTML = `<div class="card plockpage"><h2>🔒 ${esc(titleOf(k))}</h2><p class="muted">${esc(D.locked.note || 'This product is locked.')}</p><a class="btn" href="#/catalog">‹ All products</a></div>`; return; }
      }
      if (k.roots.length === 1) return location.replace(L(k.roots[0].asm, 0));
      const asm = await Promise.all(k.roots.map(r => api('/api/assemblies/' + r.asm).catch(() => null))); if (location.hash !== here) return;
      $('#view').innerHTML = `<div class="forside"><div class="fhead"><a href="#/catalog">‹ All products</a><h2>${esc(titleOf(k))}</h2><span class="muted">Choose your version</span><span style="flex:1"></span>${has('catalog.makepdf') ? '<button class="btn pri" id="pkvpdf" title="One PDF with all versions, one after the other, as set in the PDF configurator. It is saved in Downloads.">⬇ Save combined PDF</button>' : ''}</div>
        <div class="pkver">${k.roots.map((r, n) => { const a = asm[n]; if (!a) return ''; const im = a.self?.image || a.sheets?.[0]?.image;
          const subs = [...new Map(a.items.filter(i => i.subAssembly).map(i => [i.subAssembly.id, i])).values()];
          return `<section class="pkv"><a class="pkvtop" href="${L(a.id, n)}"><div class="pkvimg">${im ? `<img src="${esc(im)}" alt="">` : '⚙'}</div><div><b>${esc(r.label || a.title)}</b>${r.group ? `<span class="badge b-info">${esc(r.group)}</span>` : ''}<small>${esc(a.number)} · ${esc(a.title)}</small></div><span class="pkvgo">›</span></a>
            <div class="pkvidx"><h4>Contents</h4>${subs.map(i => `<a href="${L(i.subAssembly.id, n)}"><span>${esc(i.part?.description || i.subAssembly.title)}</span><span class="muted">${esc(i.partNo)}</span></a>`).join('') || '<p class="muted small">No sub-assemblies</p>'}</div></section>`; }).join('')}</div></div>`;
      $('#view').onclick = null; const b = $('#pkvpdf'); if (b) b.onclick = () => createKeyPdf(kid, { download: true });
    },
  };

  /* ---- Administration › PDF configurator ---- */
  window.adminPdfConfigurator = async function (head) {
    const [keys, drawings] = await Promise.all([api('/api/admin/pdf-keys'), api('/api/admin/drawings')]);
    let sel = sessionStorage.getItem('pdfKey'); if (sel !== 'new' && !keys.some(k => k.id === sel)) sel = keys[0]?.id || 'new';
    const blank = { id: '', key: '', name: '', title: '', edition: '', roots: [], products: [], coverFrom: '', shared: 'repeat', pageStyle: 'landscape', interactive: false, photos: true, revisions: false, compress: 'normal', layout: null };
    let k = JSON.parse(JSON.stringify(keys.find(x => x.id === sel) || blank)), plan = null, dirty = false;
    const dw = new Map(drawings.map(d => [d.id, d])), prods = productsSorted(true);
    const dname = i => { const d = dw.get(i); return d ? `${d.number} rev ${d.rev} · ${d.title}` : `${i} (not found)`; };
    $('#view').innerHTML = `<div class="card">${head}
      <p class="muted small">A <b>PDF key</b> is a part number of its own (for example a public 40… number). It joins one or more top-level BOMs (10… / 20…) into <b>one catalogue PDF</b> with its own page order, and decides which Forside card gives which PDF. The products, their top level and the sub levels are not changed — the key only reads the drawings.</p>
      <div class="pkgrid"><div class="pklist">${keys.map(x => `<button class="pkitem ${x.id === sel ? 'on' : ''}" data-k="${x.id}"><b>${esc(x.key)}</b><span>${esc(x.name)}</span><small>${x.roots.length} top level${x.roots.length === 1 ? '' : 's'}</small></button>`).join('')}
        <button class="pkitem new ${sel === 'new' ? 'on' : ''}" data-k="new">＋ New PDF key</button></div>
      <div class="pkedit" id="pke"></div></div></div>`;
    const render = () => {
      $('#pke').innerHTML = `
        <div class="pkrow"><label>Key (part number)<input data-f="key" value="${esc(k.key)}" maxlength="40" placeholder="40xxxxxxx"></label><label>Name<input data-f="name" value="${esc(k.name)}" maxlength="80" placeholder="SG / SGS complete"></label></div>
        <div class="pkrow"><label>Title on the card and in the PDF<input data-f="title" value="${esc(k.title)}" maxlength="120" placeholder="(the name)"></label><label>Edition<input data-f="edition" value="${esc(k.edition)}" maxlength="60" placeholder="2026-12"></label></div>
        <h4>1 · Top-level BOMs in this PDF <span class="muted small">(in this order)</span></h4>
        <div class="pkroots">${k.roots.map((r, i) => `<div class="pkroot"><span class="pkn">${i + 1}</span><span class="grow">${esc(dname(r.asm))}</span><input data-rg="${i}" value="${esc(r.group || '')}" placeholder="group (optional)" maxlength="80" list="pkgroups" class="pkg"><input data-rl="${i}" value="${esc(r.label)}" placeholder="label, e.g. SG basic (mechanical)" maxlength="80"><button class="btn sm" data-rmv="${i},-1" ${i ? '' : 'disabled'}>↑</button><button class="btn sm" data-rmv="${i},1" ${i < k.roots.length - 1 ? '' : 'disabled'}>↓</button><button class="btn sm" data-rdel="${i}">✖</button></div>`).join('') || '<p class="muted small">No top level yet — add one below.</p>'}</div>
        <datalist id="pkgroups">${[...new Set(k.roots.map(r => r.group).filter(Boolean))].map(g => `<option value="${esc(g)}">`).join('')}</datalist>
        <p class="small muted">Top levels with the same <b>group</b> are printed together under the group name (for example "Mechanical" and "Automatic"). Leave it empty for no group. The same BOM can be used in several keys.</p>
        <label class="pkshare">Drawings used by several top levels <select data-f="shared"><option value="repeat">Repeat in every version — one complete part list after the other</option><option value="once" ${k.shared === 'once' ? 'selected' : ''}>Print once — fewer pages on paper</option></select></label>
        <div class="row">${asmPicker(drawings, '', 'pkadd')}<button class="btn" id="pkaddb">＋ Add top level</button></div>
        <h4>2 · Forside</h4>
        <p class="small muted">After Save it is a product like any other: photo, name, text, place, hide, lock and delete are in <a href="#/admin/forside">🏠 Forside</a>, the revisions in <a href="#/admin/top">★ Top level</a>, the look of the cards in <a href="#/admin/fdesign">🖌 Forside designer</a>. Its card leads to a page like an index, where the customer chooses the version. ${k.id && k.roots.length ? `<a href="#/product/${k.id}"><b>Open it ›</b></a>` : ''}</p>
        <p class="small">Also put the PDF tab on these product cards:</p>
        <div class="pkprods">${prods.map(m => `<label class="chk"><input type="checkbox" data-pp="${m.id}" ${k.products.includes(m.id) ? 'checked' : ''}> ${esc(m.name)}</label>`).join('')}</div>
        <h4>3 · PDF</h4>
        <div class="pkrow3"><label>Cover and back cover from<select data-f="coverFrom"><option value="">(none)</option>${prods.map(m => `<option value="${m.id}" ${k.coverFrom === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>
          <label>Pages<select data-f="pageStyle"><option value="landscape">Landscape (drawing + list)</option><option value="portrait" ${k.pageStyle === 'portrait' ? 'selected' : ''}>Portrait</option></select></label>
          <label>Compression<select data-f="compress">${[['normal', 'Normal'], ['high', 'High'], ['total', 'Total']].map(([v, l]) => `<option value="${v}" ${k.compress === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
        <div class="row"><label class="chk"><input type="checkbox" data-c="interactive" ${k.interactive ? 'checked' : ''}> Interactive (links and order list)</label><label class="chk"><input type="checkbox" data-c="photos" ${k.photos ? 'checked' : ''}> Photo column</label><label class="chk"><input type="checkbox" data-c="revisions" ${k.revisions ? 'checked' : ''}> Revisions</label></div>
        <h4>4 · Pages <span class="muted small" id="pkn"></span></h4>
        <div id="pkpages"><button class="btn" id="pkread" ${k.roots.length ? '' : 'disabled'}>Show the pages</button></div>
        <div class="row pkbar"><button class="btn pri" id="pksave">Save</button><button class="btn" id="pkmake" ${k.id ? '' : 'disabled'}>📄 Create PDF</button><button class="btn" id="pkprint" ${k.id ? '' : 'disabled'}>🖨 Print</button><span class="grow"></span>${k.id ? '<button class="btn bad" id="pkdel">🗑 Delete key…</button>' : ''}</div>
        ${k.savedAt ? `<p class="small muted">Saved ${esc(new Date(k.savedAt).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' }))}${k.savedBy ? ' by ' + esc(k.savedBy) : ''}</p>` : ''}`;
      if (plan) pages();
      mark();
    };
    const mark = () => { const b = $('#pksave'); if (b) b.textContent = dirty ? 'Save •' : 'Save'; };
    const kindName = { cover: 'Cover', toc: 'Contents', dwg: 'Drawing', bom: 'Parts list', back: 'Back cover' };
    const pages = () => {
      const n = catalogNumber(plan.rows);
      $('#pkn').textContent = `· ${plan.rows.filter(r => r.on).length} of ${plan.rows.length} ticked · ${n} PDF pages`;
      let part = -1, grp = null;
      $('#pkpages').innerHTML = `<table class="pktab"><tbody>${plan.rows.map((r, i) => { let head = ''; if (r.part !== undefined && r.part !== part) { part = r.part; const g = k.roots[part]?.group || ''; if (g && g !== grp) head += `<tr class="pkgrp"><td colspan="6">${esc(g)}</td></tr>`; grp = g; head += `<tr class="pkpart"><td colspan="6">${part + 1} · ${esc(k.roots[part]?.label || dname(k.roots[part]?.asm))}</td></tr>`; }
        return `${head}<tr class="${r.on ? '' : 'off'}"><td><input type="checkbox" data-on="${i}" ${r.on ? 'checked' : ''}></td><td class="small muted">${r.on ? r.page : ''}</td><td><span class="badge ${r.kind === 'bom' ? 'b-warn' : r.kind === 'dwg' ? 'b-ok' : 'b-info'}">${kindName[r.kind]}</span></td>
          <td style="padding-left:${8 + (r.depth || 0) * 16}px">${esc(r.title || '')}${r.kind === 'dwg' && plan.asm.get(r.id)?.sheets?.length > 1 ? ` <span class="muted small">sheet ${r.sheet + 1}</span>` : ''}${r.kind === 'bom' ? ` <span class="muted small">${r.lines} lines</span>` : ''}${r.isNew ? ' <span class="badge b-info">new</span>' : ''}</td>
          <td class="small muted">${r.number ? esc(r.number + ' ' + r.rev) : ''}</td><td class="nowrap"><button class="btn sm" data-mv="${i},-1" ${i ? '' : 'disabled'}>↑</button><button class="btn sm" data-mv="${i},1" ${i < plan.rows.length - 1 ? '' : 'disabled'}>↓</button></td></tr>`; }).join('')}</tbody></table>
        <div class="row"><button class="btn sm" id="pkall">Tick all</button><button class="btn sm" id="pkstd" title="Back to the order of the structure, all ticked">Standard order</button></div>`;
    };
    const readPages = async (ignoreSaved = false) => {
      if (!k.id) { toast('Save the key first'); return; }
      $('#pkpages').innerHTML = '<p class="muted">Reading drawings…</p>';
      try { plan = await catalogPlanKey(k.id, { ignoreSaved }); pages(); } catch (er) { $('#pkpages').innerHTML = `<p class="muted">${esc(er.message)}</p>`; }
    };
    const body = () => ({ ...k, layout: plan ? plan.rows.map(r => ({ key: r.key, on: r.on })) : k.layout });
    const save = async () => {
      try { const r = await api('/api/admin/pdf-keys', { body: body() }); k = r; dirty = false; sel = r.id; sessionStorage.setItem('pdfKey', r.id); SETTINGS = { ...SETTINGS, pdfKeys: { ...(SETTINGS?.pdfKeys || {}), [r.id]: r } }; toast('Saved'); return true; }
      catch (er) { toast(er.message); return false; }
    };
    const box = $('#pke');
    box.oninput = e => {
      const t = e.target;
      if (t.dataset.f) { k[t.dataset.f] = t.value; dirty = true; if (t.tagName === 'SELECT' && t.dataset.f === 'pageStyle' && plan) { PDF_STYLE = t.value; pages(); } if (t.dataset.f === 'shared') { plan = null; render(); } }
      else if (t.dataset.rl) { k.roots[+t.dataset.rl].label = t.value; dirty = true; }
      else if (t.dataset.rg) { k.roots[+t.dataset.rg].group = t.value; dirty = true; }
      else if (t.dataset.pp) { k.products = t.checked ? [...k.products, t.dataset.pp] : k.products.filter(x => x !== t.dataset.pp); dirty = true; }
      else if (t.dataset.c) { k[t.dataset.c] = t.checked; dirty = true; }
      else if (t.dataset.on) { plan.rows[+t.dataset.on].on = t.checked; dirty = true; pages(); }
      mark();
    };
    box.onclick = async e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.id === 'pkaddb') { const v = $('#pkadd').value; if (!v) return; if (k.roots.some(r => r.asm === v)) return toast('Already in this key'); k.roots.push({ asm: v, label: '' }); dirty = true; plan = null; render(); }
      else if (b.dataset.rmv) { const [i, d] = b.dataset.rmv.split(',').map(Number); [k.roots[i], k.roots[i + d]] = [k.roots[i + d], k.roots[i]]; dirty = true; plan = null; render(); }
      else if (b.dataset.rdel) { k.roots.splice(+b.dataset.rdel, 1); dirty = true; plan = null; render(); }
      else if (b.dataset.mv) { const [i, d] = b.dataset.mv.split(',').map(Number); if (k.shared !== 'once' && plan.rows[i].part !== plan.rows[i + d].part) return toast('Each version stays together — change the order of the versions in step 1'); [plan.rows[i], plan.rows[i + d]] = [plan.rows[i + d], plan.rows[i]]; dirty = true; pages(); mark(); }
      else if (b.id === 'pkread') { if (dirty && !(await save())) return; render(); readPages(); }
      else if (b.id === 'pkall') { plan.rows.forEach(r => { if (r.kind !== 'cover' && r.kind !== 'back' || plan.cfg[r.kind]) r.on = true; }); dirty = true; pages(); mark(); }
      else if (b.id === 'pkstd') { if (!confirm('Back to the order of the structure, all pages ticked?')) return; await readPages(true); dirty = true; mark(); }
      else if (b.id === 'pksave') { if (await save()) { const keep = plan; adminPdfConfigurator(head).then(() => { if (keep) $('#pkread')?.click(); }); } }
      else if (b.id === 'pkmake' || b.id === 'pkprint') {
        if (dirty && !(await save())) return;
        if (!plan) plan = await catalogPlanKey(k.id); else PDF_STYLE = k.pageStyle;
        createKeyPdf(k.id, { plan: { ...plan, rows: plan.rows.map(r => ({ ...r })) }, print: b.id === 'pkprint' });
      }
      else if (b.id === 'pkdel') { if (!confirm(`Delete the PDF key ${k.key} and its card on the front page? The drawings and products are not touched. You can restore it for 30 days in Deleted.`)) return; await api(`/api/admin/pdf-keys/${k.id}/delete`, { body: {} }); sessionStorage.removeItem('pdfKey'); const x = { ...(SETTINGS?.pdfKeys || {}) }; delete x[k.id]; SETTINGS = { ...SETTINGS, pdfKeys: x }; toast('Deleted'); adminPdfConfigurator(head); }
    };
    $$('.pkitem').forEach(b => b.onclick = () => { if (dirty && !confirm('Leave without saving?')) return; sessionStorage.setItem('pdfKey', b.dataset.k); adminPdfConfigurator(head); });
    render();
  };
}
