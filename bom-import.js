/* BOM import — shared by the local server (require) and the online static build (window.BomImport).
 * importBom(db, body, helpers) changes db and returns a summary, or throws an Error with .status.
 *   body = { number, rev, top, mode, title, productName, lines: [{ pos, qty, partNo, rev, description }] }
 *   mode (normal file):  'create' (number_rev is new) | 'overwrite' (replace its parts list)
 *   mode (_top_ file):   'newproduct' | 'overwrite' | 'newrev' (new top revision of an existing product)
 */
(function (root) {
  const err = (status, message) => Object.assign(new Error(message), { status });

  // every drawing that belongs to a product: its list + everything reachable from the top through the BOMs
  /* Catalog PDF pages as saved: order, tick, turn, own pages and pictures. keep(dataUrl) stores a new picture and returns its address */
  function cleanLayout(list, keep) {
    if (!Array.isArray(list)) return null;
    const pic = v => { v = String(v ?? ''); if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+\/=]+$/.test(v)) return v.length < 12e6 ? keep(v) : null; return /^\/uploads\/[\w.-]+$/.test(v) ? v : null; };
    const num = (v, lo, hi, d) => Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d, turn = v => [90, 180, 270].includes(+v) ? +v : 0;
    // text of a page that came from a PDF: [words, x, y, size, length, angle] in 1/1000 of the picture's width
    const words = t => { const l = (Array.isArray(t) ? t : []).slice(0, 8000).filter(q => Array.isArray(q) && q[0]).map(q => [String(q[0]).slice(0, 400), ...[1, 2, 3, 4, 5].map(i => num(q[i], -20000, 20000, 0))]); return l.length ? l : null; };
    return list.slice(0, 2000).map(x => {
      const o = { key: String(x.key).slice(0, 120), on: !!x.on }; if (turn(x.rot)) o.rot = turn(x.rot);
      if (x.image) { const im = pic(x.image); if (im) o.image = im; }
      const tx = (o.image || o.key === 'cover' || o.key === 'back') && words(x.text); if (tx) o.text = tx;
      if (/^page:\w+$/.test(o.key)) { o.title = String(x.title || 'Page').slice(0, 120); if (x.ref && /^[\w-]+$/.test(x.ref.asm)) o.ref = { asm: String(x.ref.asm), sheet: num(x.ref.sheet, 0, 99, 0) | 0 }; if (x.land) o.land = true; }
      const pics = (Array.isArray(x.pics) ? x.pics : []).slice(0, 40).map(q => ({ image: pic(q.image), x: num(q.x, -2, 2, 0), y: num(q.y, -2, 2, 0), w: num(q.w, 0.01, 2, 0.3), ar: num(q.ar, 0.02, 50, 1), rot: turn(q.rot), p: num(q.p, 0, 99, 0) | 0, ...(words(q.text) ? { text: words(q.text) } : {}) })).filter(q => q.image);
      if (pics.length) o.pics = pics; return o;
    });
  }
  function machineAssemblyIds(db, m) {
    const ids = new Set(m.assemblyIds || []), q = [m.overviewId], seen = new Set();
    while (q.length) {
      const id = q.shift(); if (seen.has(id)) continue; seen.add(id);
      const a = db.assemblies.find(x => x.id === id); if (!a) continue;
      for (const i of a.items) if (i.assemblyId) { ids.add(i.assemblyId); q.push(i.assemblyId); }
    }
    for (const a of db.assemblies) if (a.machineId === m.id) ids.add(a.id);
    ids.delete(m.overviewId);
    return [...ids].filter(id => db.assemblies.some(a => a.id === id));
  }

  function logRev(db, action, a, detail, by) {   // revision log (newest last, keeps the last 5000)
    db.revLog ??= [];
    db.revLog.push({ at: new Date().toISOString(), action, id: a.id, key: a.key || '', number: a.number, rev: a.rev, title: a.title || '', detail: String(detail || '').slice(0, 200), by: String(by || '').slice(0, 80) });
    if (db.revLog.length > 5000) db.revLog.splice(0, db.revLog.length - 5000);
  }

  function importBom(db, b, { fmtRev, asmId, linkAssemblies, user = '' }) {
    const number = String(b.number || '').trim(), rev = fmtRev(String(b.rev || '').trim());
    if (!/^\d{3,20}$/.test(number) || !rev || !/^[0-9A-Z]{1,6}$/.test(rev)) throw err(400, 'File name must be <number>_<rev> or <number>_top_<rev>, e.g. 1010010380_005');
    const id = asmId(number, rev), existing = db.assemblies.find(a => a.id === id), top = !!b.top, mode = String(b.mode || '');
    const lines = (Array.isArray(b.lines) ? b.lines : []).slice(0, 5000).map((l, k) => ({
      pos: (p => /^\d+$/.test(p) ? +p : p)(String(l.pos ?? k + 1).trim().slice(0, 12) || String(k + 1)),   // numeric positions are numbers (balloons match them)
      qty: Number(String(l.qty ?? '').replace(',', '.')),
      partNo: String(l.partNo ?? '').trim().slice(0, 40),
      rev: l.rev === null || l.rev === undefined || /^\s*[-—–]?\s*$/.test(String(l.rev)) ? null : fmtRev(String(l.rev).trim()),
      description: String(l.description ?? '').trim().slice(0, 200),
      descriptionDA: String(l.descriptionDA ?? '').trim().slice(0, 200),
    })).filter(l => l.partNo);
    if (!lines.length) throw err(400, 'The file has no BOM lines');
    const bad = lines.find(l => !Number.isFinite(l.qty) || l.qty < 0); if (bad) throw err(400, `Item ${bad.pos} (${bad.partNo}): QTY is not a number`);
    if (lines.some(l => l.partNo === number && l.rev === rev)) throw err(400, `${number} rev ${rev} cannot contain itself`);

    const product = db.machines.find(m => db.assemblies.find(a => a.id === m.overviewId)?.number === number);
    let machine = null;
    if (!top) {
      if (existing && mode !== 'overwrite') throw err(409, `${number} rev ${rev} already exists`);
      if (!existing && mode !== 'create') throw err(400, 'Unknown import mode');
    } else if (mode === 'overwrite') {
      if (!existing) throw err(404, `${number} rev ${rev} does not exist yet`);
    } else if (mode === 'newrev') {
      if (existing) throw err(409, `${number} rev ${rev} already exists — choose Overwrite`);
      if (!product) throw err(400, `${number} is not the top of any product — choose New product`);
      machine = product;
    } else if (mode === 'newproduct') {
      if (existing) throw err(409, `${number} rev ${rev} already exists — choose Overwrite`);
      if (product) throw err(409, `${number} is already the top of “${product.name}” — choose New revision`);
    } else throw err(400, 'Choose New product, Overwrite or New revision');

    // part numbers that do not exist yet are created (description from the file, price 0, marked new)
    // a different description in the file updates the part (descriptions live on the part, used in every BOM)
    const createdParts = [], descChanged = [], descBefore = new Map(lines.filter(l => db.parts[l.partNo]).map(l => [l.partNo, db.parts[l.partNo].description ?? '']));
    for (const l of lines) {
      const pt = db.parts[l.partNo];
      if (pt && l.descriptionDA) pt.descriptionDA = l.descriptionDA;   // Danish text is kept apart — it never replaces the English one
      // a part that only has its number as name gets the first real text a file brings (English first, else Danish)
      if (pt && (!pt.description || pt.description === pt.partNo) && (l.description || l.descriptionDA)) {
        pt.description = l.description || l.descriptionDA;
        for (const x of db.assemblies) if (x.number === l.partNo && (!x.title || x.title === x.number)) x.title = pt.description;
        continue;
      }
      if (!pt) { db.parts[l.partNo] = { partNo: l.partNo, description: l.description || l.descriptionDA || l.partNo, ...(l.descriptionDA ? { descriptionDA: l.descriptionDA } : {}), unit: 'pcs', cost: 0, listPrice: 0, stock: 0, minStock: 0, location: '', supplier: '', leadDays: 15, isNew: true }; createdParts.push(l.partNo); }
      else if (l.description && l.description !== (pt.description || '').trim() && !descChanged.some(x => x.partNo === l.partNo)) { descChanged.push({ partNo: l.partNo, from: pt.description || '', to: l.description }); pt.description = l.description; }
    }
    const items = lines.map(l => ({ pos: l.pos, partNo: l.partNo, rev: l.rev, qty: l.qty }));
    const now = new Date().toISOString();
    if (existing) {   // the version before this change can be brought back (BOM editor › Previous version); the last 10 are kept
      const h = (db.bomHistory ??= {})[id] ??= [], pns = new Set([...existing.items.map(i => i.partNo), ...lines.map(l => l.partNo)]);
      h.push({ at: now, by: String(user).slice(0, 80), title: existing.title, items: JSON.parse(JSON.stringify(existing.items)), desc: Object.fromEntries([...pns].filter(p => db.parts[p] && !createdParts.includes(p)).map(p => [p, descBefore.get(p) ?? db.parts[p].description ?? ''])), hotspots: (existing.sheets || []).map(s => JSON.parse(JSON.stringify(s.hotspots || []))) });
      if (h.length > 10) h.splice(0, h.length - 10);
    }
    let a = existing;
    if (existing) { existing.items = items; existing.importedAt = now; }
    else {
      const other = db.assemblies.find(x => x.number === number);
      const title = String(b.title || b.productName || other?.title || db.parts[number]?.description || number).trim().slice(0, 120);
      if (top && mode === 'newproduct') {
        machine = b.productId ? db.machines.find(m => m.id === b.productId) : null;   // the file belongs to a product that is already there
        if (machine) machine.overviewId = id; else {
        let mid = 'P' + number; while (db.machines.some(m => m.id === mid)) mid += 'x';
        const name = String(b.productName || title).trim().slice(0, 80);
        machine = { id: mid, model: name, name, source: 'BOM import', overviewId: id, assemblyIds: [], cover: null, back: null };
        db.machines.push(machine); }
      }
      const machineId = machine?.id || other?.machineId
        || db.assemblies.find(x => x.items.some(i => i.partNo === number))?.machineId || db.machines[0]?.id;
      a = { id, number, rev, title, machineId, pages: [], note: '', sheets: [], items, importedAt: now };
      db.assemblies.push(a);
      if (top && mode === 'newrev') machine.overviewId = id;             // the new revision becomes the top
      else if (!top) db.machines.find(m => m.id === machineId)?.assemblyIds.push(id);
    }
    if (!db.parts[number]) db.parts[number] = { partNo: number, description: a.title, unit: 'pcs', cost: 0, listPrice: 0, stock: 0, minStock: 0, location: '', supplier: 'In-house production', leadDays: 15, isNew: true };
    linkAssemblies(db.assemblies);
    const result = { id, number, rev, mode, top, lines: items.length, linked: a.items.filter(i => i.assemblyId).length, createdParts, descChanged, product: machine?.name || null };
    const how = b.source === 'editor' ? ['edited', 'parts list changed in the BOM editor']
      : mode === 'overwrite' ? ['overwritten', 'parts list replaced from ' + (b.file || 'a file')]
      : mode === 'newproduct' ? ['created', (b.productId ? 'top level of “' : 'new product “') + (machine?.name || '') + (b.productId ? '” from ' : '” (top level) from ') + (b.file || 'a file')]
      : mode === 'newrev' ? ['created', 'new top revision of “' + (machine?.name || '') + '” from ' + (b.file || 'a file')]
      : ['created', 'from ' + (b.file || 'a file')];
    logRev(db, how[0], a, `${how[1]} · ${items.length} lines`, user);
    // history of every imported file (newest last, keeps the last 1000)
    db.importLog ??= [];
    db.importLog.push({ at: now, file: String(b.file || '').slice(0, 160), id, number, rev, top, mode, lines: items.length, createdParts: createdParts.length, descChanged: descChanged.length, by: String(user).slice(0, 80) });
    if (db.importLog.length > 1000) db.importLog.splice(0, db.importLog.length - 1000);
    return result;
  }

  /* ---- linking: a BOM line points to a drawing when number + revision match.
     A line WITHOUT revision links automatically to the newest revision of that number (marked autoRev). ---- */
  const padRev = r => { r = String(r ?? '').trim().toUpperCase(); return /^\d+$/.test(r) ? r.padStart(3, '0') : r; };
  const revKey = r => /^\d+$/.test(r) ? r.padStart(9, '0') : '~' + r;   // numeric revisions sort as numbers
  /* every data file (drawing + BOM revision) gets a permanent hex key, e.g. "4F2A9C01" — it never changes,
     also not when the revision is renamed (like the document IDs of drawing archives) */
  function newKey(used) {
    let k;
    do {
      const b = new Uint8Array(4);
      if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(b); else require('crypto').randomFillSync(b);
      k = Array.from(b, x => x.toString(16).padStart(2, '0')).join('').toUpperCase();
    } while (used.has(k));
    used.add(k); return k;
  }
  function ensureKeys(assemblies) {
    const used = new Set(assemblies.map(a => a.key).filter(Boolean));
    const seen = new Set();
    for (const a of assemblies) { if (!a.key || seen.has(a.key)) a.key = newKey(used); seen.add(a.key); }
  }
  /* rename the revision of a data file: id number_rev changes, the key stays; links, top level and logs follow */
  function changeRev(db, id, newRev, { linkAssemblies, user = '' } = {}) {
    const a = db.assemblies.find(x => x.id === id); if (!a) throw Object.assign(new Error('Drawing not found'), { status: 404 });
    const raw = String(newRev ?? '').trim();
    if (!/^[A-Za-z0-9]{1,6}$/.test(raw)) throw Object.assign(new Error('Revision: 1–6 letters or digits'), { status: 400 });
    const rev = padRev(raw), oldRev = String(a.rev), oldId = a.id, newId = a.number + '_' + rev;
    if (rev === oldRev) return { id: oldId, rev, key: a.key, unchanged: true };
    if (db.assemblies.some(x => x !== a && x.id === newId)) throw Object.assign(new Error(a.number + ' rev ' + rev + ' already exists'), { status: 409 });
    a.rev = rev; a.id = newId;
    let lines = 0;
    for (const x of db.assemblies) for (const i of x.items) if (String(i.partNo) === String(a.number) && i.rev && padRev(i.rev) === oldRev) { i.rev = rev; lines++; }
    for (const m of db.machines || []) {
      if (m.overviewId === oldId) m.overviewId = newId;
      if (Array.isArray(m.assemblyIds)) m.assemblyIds = m.assemblyIds.map(v => v === oldId ? newId : v);
    }
    (linkAssemblies || linkAll)(db.assemblies);
    logRev(db, 'rev changed', a, 'rev ' + oldRev + ' → ' + rev + (lines ? ' · ' + lines + ' BOM line(s) updated' : ''), user);
    return { id: newId, rev, key: a.key, lines };
  }

  function linkAll(assemblies) {
    ensureKeys(assemblies);
    const byNum = new Map();
    for (const a of assemblies) { if (!byNum.has(a.number)) byNum.set(a.number, []); byNum.get(a.number).push(a); }
    for (const list of byNum.values()) list.sort((x, y) => revKey(String(y.rev)).localeCompare(revKey(String(x.rev))));   // newest first
    for (const a of assemblies) for (const i of a.items) {
      if (typeof i.pos === 'string' && /^\d+$/.test(i.pos)) i.pos = +i.pos;
      delete i.assemblyId; delete i.autoRev;
      if (String(i.partNo) === String(a.number)) continue;           // never itself / its own other revisions
      const list = byNum.get(String(i.partNo)); if (!list) continue;
      if (i.rev) { const t = list.find(x => String(x.rev) === padRev(i.rev)); if (t) i.assemblyId = t.id; }
      else { i.assemblyId = list[0].id; i.autoRev = true; }
    }
  }

  /* ---- Top level: any revision of a drawing can become the product's top ---- */
  function setTop(db, machineId, assemblyId, by) {
    const m = db.machines.find(x => x.id === machineId); if (!m) throw err(404, 'Unknown product');
    const a = db.assemblies.find(x => x.id === assemblyId); if (!a) throw err(404, 'Unknown drawing');
    const other = db.machines.find(x => x !== m && x.overviewId === a.id); if (other) throw err(409, `${a.number} rev ${a.rev} is already the top of “${other.name}”`);
    const prev = m.overviewId; m.overviewId = a.id; a.machineId = m.id;
    m.assemblyIds = (m.assemblyIds || []).filter(id => id !== a.id);
    linkAll(db.assemblies);
    logRev(db, 'made top', a, `top level of “${m.name}”${prev && prev !== a.id ? ' (was ' + prev.replace('_', ' rev ') + ')' : ''}`, by);
    return { ok: true, product: m.name, top: a.id, previous: prev };
  }

  /* ---- Forside: product card (photo, name, description, order, hidden) ---- */
  function mergeBase(db, base) {
    for (const m of db.machines || []) { const b = (base.machines || []).find(x => x.id === m.id); if (b && String(m.pdf ?? '').startsWith('/catalog/pdfs/')) m.pdf = b.pdf || null; for (const k of ['cover', 'back']) if (String(m[k] ?? '').startsWith('/catalog/pages/')) m[k] = null; }
    let changed = false;
    if (!db.baseMachines) { db.baseMachines = db.machines.map(m => m.id); changed = true; }   // products this data set already knew
    for (const [pn, pt] of Object.entries(base.parts || {})) if (!db.parts[pn]) { db.parts[pn] = structuredClone(pt); changed = true; }
    const have = new Set(db.assemblies.map(a => a.id));
    for (const a of base.assemblies || []) if (!have.has(a.id)) { db.assemblies.push(structuredClone(a)); have.add(a.id); changed = true; }
    for (const m of base.machines || []) {
      const cur = db.machines.find(x => x.id === m.id);
      if (!cur) { if (!db.baseMachines.includes(m.id)) { db.machines.push(structuredClone(m)); db.baseMachines.push(m.id); changed = true; } continue; }   // a product deleted here is not brought back
      for (const k of ['series', 'pdf', 'photo']) if (cur[k] === undefined && m[k] !== undefined) { cur[k] = m[k]; changed = true; }
      if (!cur.order && m.order) { cur.order = m.order; changed = true; }
    }
    return changed;
  }
  function addMachine(db, b) {   // a new product: card on the front page, the top level can be chosen later
    if (!String(b.name ?? '').trim()) throw err(400, 'Name is required');
    const name = String(b.name).trim().slice(0, 80); if (db.machines.some(m => String(m.name).toLowerCase() === name.toLowerCase())) throw err(409, `There is already a product called “${name}”`);
    let id = 'N' + Date.now().toString(36); while (db.machines.some(m => m.id === id)) id += 'x';
    const ord = db.machines.map(m => m.order || 0), m = { id, model: name, name, source: 'Added in the portal', overviewId: null, assemblyIds: [], cover: null, back: null, order: !ord.length ? 10 : b.first ? Math.min(...ord) - 10 : Math.max(...ord) + 10 };
    db.machines.push(m); try { return editMachine(db, id, { name, description: b.description ?? '', hidden: !!b.hidden, ...(b.photo ? { photo: b.photo } : {}) }); } catch (e) { db.machines.pop(); throw e; }
  }
  function editMachine(db, id, b) {
    const m = db.machines.find(x => x.id === id); if (!m) throw err(404, 'Unknown product');
    if (b.name !== undefined) { const n = String(b.name).trim().slice(0, 80); if (!n) throw err(400, 'Name is required'); m.name = n; m.model = n; }
    if (b.description !== undefined) m.description = String(b.description).trim().slice(0, 600);
    if (b.order !== undefined) m.order = Math.round(+b.order || 0);
    if (b.hidden !== undefined) m.hidden = !!b.hidden;
    if (b.locked !== undefined) { if (b.locked) m.locked = true; else delete m.locked; }   // customers see the card but can not open it
    if (b.photo === null || b.photo === '') delete m.photo;
    else if (b.photo !== undefined) {
      if (typeof b.photo !== 'string' || b.photo.length > 2200000 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+\/=]+$/.test(b.photo)) throw err(400, 'Photo must be a JPEG/PNG/WebP under ~1.5 MB');
      m.photo = b.photo;
    }
    return { ok: true, id: m.id };
  }

  /* ---- BOM editor: replace the parts list of one drawing (lines edited in the table) ---- */
  function saveBom(db, id, b, helpers) {
    const a = db.assemblies.find(x => x.id === id); if (!a) throw err(404, 'Unknown drawing');
    const top = db.machines.some(m => m.overviewId === a.id);
    const r = importBom(db, { number: a.number, rev: a.rev, top, mode: 'overwrite', lines: b.items, file: b.file ? `${String(b.file).slice(0, 120)} (BOM editor)` : '(edited in BOM editor)', source: b.file ? '' : 'editor' }, helpers);
    if (b.title !== undefined) { const t = String(b.title).trim().slice(0, 120); if (t) a.title = t; }   // after the import: the saved older version keeps the old title
    const keep = new Set(a.items.map(i => String(i.pos)));
    for (const s of a.sheets || []) s.hotspots = (s.hotspots || []).filter(h => keep.has(String(h.pos)));   // balloons of removed lines go away
    return r;
  }

  /* back to the version before the last save or import of this BOM (lines, descriptions of its parts, balloons) */
  function undoBom(db, id, { linkAssemblies, user = '' }) {
    const a = db.assemblies.find(x => x.id === id); if (!a) throw err(404, 'Unknown drawing');
    const h = db.bomHistory?.[id]; if (!h?.length) throw err(404, 'There is no earlier version of this BOM');
    const s = h.pop(); if (!h.length) delete db.bomHistory[id];
    a.items = s.items; if (s.title) a.title = s.title;
    for (const [pn, d] of Object.entries(s.desc || {})) if (db.parts[pn]) db.parts[pn].description = d;
    (a.sheets || []).forEach((sh, k) => { if (Array.isArray(s.hotspots?.[k])) sh.hotspots = s.hotspots[k]; });
    linkAssemblies(db.assemblies);
    logRev(db, 'restored', a, `parts list back to the version before the save by ${s.by || '?'} · ${a.items.length} lines`, user);
    return { lines: a.items.length, at: s.at, left: h.length };
  }
  const history = (db, id) => (db.bomHistory?.[id] || []).map(s => ({ at: s.at, by: s.by, lines: s.items.length })).reverse();

  const api = { undoBom, history, importBom, cleanLayout, machineAssemblyIds, mergeBase, linkAll, setTop, editMachine, addMachine, saveBom, padRev, logRev, ensureKeys, changeRev };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.BomImport = api;
})(typeof window !== 'undefined' ? window : globalThis);
