/* =========================================================
   EXPORT / IMPORT of the front page (Administration › Forside) and of the top levels (Administration › Top level),
   each as a ZIP in the Downloads folder. Administrators only. Drawings, parts lists, parts, prices and customers are not changed.
   pick() and apply() are used by server.js and static/backend.js; the rest is the browser part.
   ========================================================= */
(function (root, make) { const m = make(); if (typeof module === 'object' && module.exports) module.exports = m; else root.DesignBackup = m; })(this, () => {
  const bad = msg => Object.assign(new Error(msg), { status: 400 }), PAGE = { forside: 'Forside', top: 'Top level' };
  const keys = db => Object.values(db.settings.pdfKeys || {}), titleOf = k => k.title || k.name;

  const card = m => ({ id: m.id, name: m.name, series: m.series || '', description: m.description || '', photo: m.photo || null, order: m.order || 0, hidden: !!m.hidden, locked: !!m.locked });

  function pick(db, kind) {
    if (kind === 'forside') return { kind, v: 1, look: db.settings.forside || null,
      products: db.machines.map(card), combined: keys(db) };
    if (kind !== 'top') throw bad('Unknown page');
    const used = new Set([...db.machines.map(m => m.overviewId), ...keys(db).flatMap(k => k.roots.map(r => r.asm))].filter(Boolean));
    return { kind, v: 1, products: db.machines.map(m => ({ id: m.id, name: m.name, top: m.overviewId || null })), combined: keys(db).map(k => ({ id: k.id, name: titleOf(k), roots: k.roots })), drawings: db.assemblies.filter(a => used.has(a.id)) };
  }

  /* puts the content of a ZIP in db → report for the person. L = { PdfKeys, ForsideDesign, Trash, editMachine, setTop, linkAll, by } */
  function apply(db, data, { removeExtra = false } = {}, L) {
    if (!data || !PAGE[data.kind] || !Array.isArray(data.products) || !Array.isArray(data.combined)) throw bad('This is not a design ZIP of the portal');
    const R = { changed: [], added: [], extra: [], skipped: [] }, all = db.settings.pdfKeys ??= {}, has = i => db.assemblies.some(a => a.id === i);
    const skip = (name, why) => R.skipped.push(`${String(name || '?').slice(0, 80)}: ${why}`);
    if (data.kind === 'forside') {   // a design that holds only some fields or products (partial) leaves the rest as it is
      const look = data.look ? L.ForsideDesign.clean(data.look) : null;
      if (JSON.stringify(look) !== JSON.stringify(db.settings.forside || null)) { R.changed.push('The look of the cards (Forside designer)'); if (look) db.settings.forside = look; else delete db.settings.forside; }
      for (const p of data.products) {
        let m = db.machines.find(x => x.id === p?.id);
        if (!m && p?.new === true && /^\w{1,60}$/.test(p.id || '') && !all[p.id] && String(p.name || '').trim()) {   // a new, empty product: only a card, the top level is chosen later
          if ((db.trash || []).some(e => JSON.stringify(e).includes(`"id":"${p.id}"`))) { skip(p.name, 'it is in Deleted; restore it there'); continue; }
          if (db.machines.some(x => String(x.name).toLowerCase() === String(p.name).trim().toLowerCase())) { skip(p.name, 'there is already a product with this name'); continue; }
          m = { id: p.id, model: '', name: '', source: 'Added with a design ZIP', overviewId: null, assemblyIds: [], cover: null, back: null, order: 0 }; db.machines.push(m);
          try { L.editMachine(db, m.id, { name: p.name, description: p.description || '', order: p.order, hidden: p.hidden, locked: p.locked, ...(p.photo ? { photo: p.photo } : {}) }); m.series = String(p.series || '').trim().slice(0, 80); R.added.push(m.name); }
          catch (e) { db.machines = db.machines.filter(x => x !== m); skip(p.name, e.message); }
          continue;
        }
        if (!m) { skip(p?.name || p?.id, 'this product is not here (perhaps in Deleted)'); continue; }
        const was = JSON.stringify(card(m)), own = String(p.photo || '');
        try { L.editMachine(db, m.id, { ...(p.name !== undefined && String(p.name) !== m.name ? { name: p.name } : {}), description: p.description, order: p.order, hidden: p.hidden, locked: p.locked, ...(own.startsWith('data:') ? { photo: own } : own || p.photo === undefined ? {} : { photo: null }) }); } catch (e) { skip(p.name, e.message); }
        if (/^\/(catalog\/product-photos|uploads)\/[\w./-]+$/.test(own) && !own.includes('..')) m.photo = own;
        const ser = p.series === undefined ? m.series || '' : String(p.series || '').trim().slice(0, 80); if (ser !== (m.series || '')) m.series = ser;
        if (JSON.stringify(card(m)) !== was) R.changed.push(m.name);
      }
      const inZip = new Set(data.combined.map(k => k?.id));
      if (!data.partial) for (const k of keys(db)) if (!inZip.has(k.id)) { R.extra.push(titleOf(k)); if (removeExtra) L.PdfKeys.removeKey(db, k.id, L.Trash, L.by); }
      for (const k of data.combined) {
        if (k && !k.roots) {   // only the card (order, hidden, locked, text): the versions stay as they are
          const o = all[k.id]; if (!o) { skip(titleOf(k), 'this combined product is not here'); continue; }
          const see = x => JSON.stringify([x.order, !!x.hidden, !!x.locked, x.text]), was = see(o), b = {}; for (const [x, y] of [['order', 'order'], ['hidden', 'hidden'], ['locked', 'locked'], ['text', 'description']]) if (k[x] !== undefined) b[y] = k[x];
          try { L.PdfKeys.editCard(db, o.id, b); if (see(all[k.id]) !== was) R.changed.push(titleOf(all[k.id])); } catch (e) { skip(titleOf(o), e.message); } continue;
        }
        const old = all[k?.id], gone = (k?.roots || []).filter(r => !has(r?.asm)); if (gone.length) { skip(titleOf(k), `drawing ${gone.map(r => String(r?.asm).replace('_', ' rev ')).join(', ')} is not here`); continue; }
        try {
          const others = { ...all }; delete others[k.id]; const n = L.PdfKeys.clean(k, others); if (['', 'end'].includes(k.place) || /^\w{1,60}$/.test(k.place || '')) n.place = k.place; if (k.card === false) n.hidden = true;
          all[n.id] = n; L.PdfKeys.editCard(db, n.id, { ...(k.text !== undefined ? { description: k.text } : {}), ...(Number.isFinite(k.order) ? { order: k.order } : {}), ...(k.card === false ? {} : { hidden: k.hidden }), locked: k.locked, photo: k.photo || null });
          const cmp = x => x && JSON.stringify(Object.entries(x).filter(([f]) => !['savedAt', 'savedBy'].includes(f)).sort()); if (!old) R.added.push(titleOf(n)); else if (cmp(old) !== cmp(n)) R.changed.push(titleOf(n));
        } catch (e) { if (old) all[k.id] = old; skip(titleOf(k || {}), e.message); }
      }
      return R;
    }
    /* top levels: a drawing that is not here any more comes back from the ZIP; one that is here is never overwritten */
    for (const a of data.drawings || []) if (a && /^\w{1,60}$/.test(a.id || '') && Array.isArray(a.items) && !has(a.id)) { db.assemblies.push(a); R.added.push(`Drawing ${a.number} rev ${a.rev}`); }
    const todo = data.products.map(p => [p, db.machines.find(m => m.id === p?.id)]).filter(([p, m]) => { if (!m) skip(p?.name, 'this product is not here (perhaps in Deleted)'); return m && (p.top || null) !== (m.overviewId || null); });
    const before = new Map(todo.map(([, m]) => [m, m.overviewId || null])); for (const [, m] of todo) m.overviewId = null;   // so that two products can exchange their top level
    for (const [p, m] of todo) try { if (p.top) L.setTop(db, m.id, p.top, L.by); R.changed.push(`${m.name}: ${p.top ? p.top.replace('_', ' rev ') : 'no top level'}`); } catch (e) { const b = before.get(m); if (b && !db.machines.some(x => x.overviewId === b)) m.overviewId = b; skip(m.name, e.message); }
    for (const c of data.combined) {
      const k = all[c?.id], roots = Array.isArray(c?.roots) ? c.roots : []; if (!k) { skip(c?.name, 'this combined product is not here (import the Forside ZIP first)'); continue; }
      if (JSON.stringify(k.roots) === JSON.stringify(roots)) continue; if (!roots.length || roots.some(r => !has(r?.asm))) { skip(titleOf(k), 'one of its drawings is not here'); continue; }
      const n = L.PdfKeys.clean({ ...k, roots }, all); if (k.layout) n.layout = k.roots.length === n.roots.length ? k.layout.map(x => ({ ...x, key: k.roots.reduce((s, r, i) => s.split(r.asm).join(`\u0001${i}\u0001`), x.key).replace(/\u0001(\d+)\u0001/g, (_, i) => n.roots[i].asm) })) : null;
      all[k.id] = n; R.changed.push(`${titleOf(k)}: ${n.roots.map(r => r.asm.replace('_', ' rev ')).join(' + ')}`);
    }
    L.linkAll(db.assemblies); return R;
  }

  /* ---- browser ---- */
  const may = kind => ME?.role === 'admin' && toolOn(kind === 'top' ? 'topbackup' : 'fdbackup');
  const bar = kind => !may(kind) ? '' : `<span class="dbk dbk-${kind}"><button type="button" class="btn" data-dbexp="${kind}" title="Saves this page as a ZIP in Downloads">⬇ Export ${kind === 'top' ? 'top levels' : 'design'}</button><button type="button" class="btn" data-dbimp="${kind}" title="Puts back a ZIP made with Export. You see the changes first.">⬆ Import…</button><input type="file" accept=".zip,application/zip" data-dbfile="${kind}" hidden></span>`;
  const walk = (v, f) => typeof v === 'string' ? f(v) : Array.isArray(v) ? v.map(x => walk(x, f)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, f)])) : v;
  async function save(kind, note = '') {
    const data = await api('/api/admin/design/' + kind), files = [], seen = new Map(), base = new Set();
    const take = (x, name) => walk(x, s => {
      if (s.startsWith('/catalog/')) { base.add(s); return s; } if (!s.startsWith('data:image/')) return s;
      if (!seen.has(s)) { const d = dataUrlBytes(s); if (!d) return s; const f = `files/${safeName(name)}-${files.length + 1}.${extOf(d.mime)}`; files.push({ name: f, data: d.bytes, pack: false }); seen.set(s, 'zip:' + f); }
      return seen.get(s); });
    const out = { ...data, products: data.products.map(p => take(p, p.name)), combined: data.combined.map(k => take(k, titleOf(k))), ...(data.drawings ? { drawings: data.drawings.map(a => take(a, a.id)) } : {}) };
    if (kind === 'forside') for (const p of base) { const b = window.LocalAPI ? await window.LocalAPI.fileBlob(p) : await fetch(p, { credentials: 'same-origin' }).then(r => r.ok ? r.blob() : null); if (b) files.push({ name: p.slice(1), data: new Uint8Array(await b.arrayBuffer()), pack: false }); }
    const now = new Date(), stamp = new Date(now - now.getTimezoneOffset() * 6e4).toISOString().slice(0, 16).replace('T', '_').replace(':', '');
    const zip = await makeZip([{ name: 'README.txt', data: `SPARE PARTS PORTAL - ${PAGE[kind]}\r\n\r\nExported: ${now.toISOString()}\r\n\r\nPut it back with Administration > ${PAGE[kind]} > Import.\r\n` }, { name: 'design.json', data: JSON.stringify(out, null, 1) }, ...files]);
    saveBlob(zip, `portal-${kind === 'top' ? 'toplevel' : 'forside'}-${stamp}${note}.zip`);
  }
  async function read(buf) {
    const zip = DataBackup.openZip(buf), raw = await zip.read('design.json'); if (!raw) throw new Error(zip.files.has('portal-data.json') ? 'This is a complete backup: import it in 💾 Data backup' : 'This ZIP was not made with Export on this page');
    const data = JSON.parse(new TextDecoder().decode(raw)), url = new Map(); walk(data, s => { if (s.startsWith('zip:files/')) url.set(s, null); return s; });
    for (const s of url.keys()) { const d = await zip.read(s.slice(4)), mime = DataBackup.MIME[s.split('.').pop()]; if (!d || !mime) throw new Error('A picture is missing in the ZIP: ' + s.slice(10)); url.set(s, `data:${mime};base64,${DataBackup.b64(d)}`); }
    return walk(data, s => url.get(s) ?? s);
  }
  function bind(redraw) {
    $$('[data-dbexp]').forEach(b => { b.onclick = async () => { b.disabled = true; try { await save(b.dataset.dbexp); } catch (e) { toast(e.message); } b.disabled = false; }; });
    $$('[data-dbimp]').forEach(b => { b.onclick = () => b.parentElement.querySelector('[data-dbfile]').click(); });
    $$('[data-dbfile]').forEach(i => { i.onchange = async () => {
      const file = i.files[0], kind = i.dataset.dbfile; i.value = ''; if (!file) return;
      try {
        const data = await read(new Uint8Array(await file.arrayBuffer())); if (data.kind !== kind) throw new Error(`This ZIP belongs to the page ${PAGE[data.kind] || '?'}`);
        const r = await api('/api/admin/design/import', { body: { data, dry: true } }), li = (t, l) => l.length ? `<p class="small"><b>${t}</b></p><ul class="small dbl">${l.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
        if (!r.changed.length && !r.added.length && !r.extra.length) return modal(`<form><div class="mh">${esc(file.name)}</div><div class="mb"><p>Everything is already like in this ZIP. Nothing to change.</p>${li('Not possible', r.skipped)}</div><div class="mf"><button type="button" class="btn" data-act="close">Close</button></div></form>`);
        modal(`<form><div class="mh">⬆ Import ${PAGE[kind]}</div><div class="mb"><p><b>${esc(file.name)}</b></p>${li('Is changed', r.changed)}${li('Is added', r.added)}${li('Can not be put back', r.skipped)}
          ${r.extra.length ? `<label class="chk small"><input type="checkbox" name="extra" checked> <span>These combined products are here but not in the ZIP: <b>${r.extra.map(esc).join(', ')}</b>. Move them to Deleted (30 days to restore).</span></label>` : ''}
          <p class="small muted">Before anything changes, the page as it is now is saved as a ZIP in Downloads, so you can go back. Parts lists, drawings and prices that are here are not touched.</p></div>
          <div class="mf"><button type="button" class="btn" data-act="close">Cancel</button><button class="btn pri">Yes, import</button></div></form>`, async f => {
          await save(kind, '-before-import'); await api('/api/admin/design/import', { body: { data, removeExtra: !!f.extra } });
          CATALOG = await api('/api/catalog'); SETTINGS = (await api('/api/me')).settings; await redraw(); toast(`${PAGE[kind]} imported`);
        });
      } catch (e) { modal(`<form><div class="mh">Import is not possible</div><div class="mb"><p>${esc(e.message)}</p></div><div class="mf"><button type="button" class="btn" data-act="close">Close</button></div></form>`); }
    }; });
  }
  return { pick, apply, bar, bind, save, read };
});
