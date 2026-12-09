/* BOM import — shared by the local server (require) and the online static build (window.BomImport).
 * importBom(db, body, helpers) changes db and returns a summary, or throws an Error with .status.
 *   body = { number, rev, top, mode, title, productName, lines: [{ pos, qty, partNo, rev, description }] }
 *   mode (normal file):  'create' (number_rev is new) | 'overwrite' (replace its parts list)
 *   mode (_top_ file):   'newproduct' | 'overwrite' | 'newrev' (new top revision of an existing product)
 */
(function (root) {
  const err = (status, message) => Object.assign(new Error(message), { status });

  // every drawing that belongs to a product: its list + everything reachable from the top through the BOMs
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

  function importBom(db, b, { fmtRev, asmId, linkAssemblies, user = '' }) {
    const number = String(b.number || '').trim(), rev = fmtRev(String(b.rev || '').trim());
    if (!/^\d{3,20}$/.test(number) || !rev || !/^[0-9A-Z]{1,6}$/.test(rev)) throw err(400, 'File name must be <number>_<rev> or <number>_top_<rev>, e.g. 1010010380_005');
    const id = asmId(number, rev), existing = db.assemblies.find(a => a.id === id), top = !!b.top, mode = String(b.mode || '');
    const lines = (Array.isArray(b.lines) ? b.lines : []).slice(0, 5000).map((l, k) => ({
      pos: String(l.pos ?? k + 1).trim().slice(0, 12) || String(k + 1),
      qty: Number(String(l.qty ?? '').replace(',', '.')),
      partNo: String(l.partNo ?? '').trim().slice(0, 40),
      rev: l.rev === null || l.rev === undefined || /^\s*[-—–]?\s*$/.test(String(l.rev)) ? null : fmtRev(String(l.rev).trim()),
      description: String(l.description ?? '').trim().slice(0, 200),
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
    const createdParts = [], descChanged = [];
    for (const l of lines) {
      const pt = db.parts[l.partNo];
      if (!pt) { db.parts[l.partNo] = { partNo: l.partNo, description: l.description || l.partNo, unit: 'pcs', cost: 0, listPrice: 0, stock: 0, minStock: 0, location: '', supplier: '', leadDays: 15, isNew: true }; createdParts.push(l.partNo); }
      else if (l.description && l.description !== (pt.description || '').trim() && !descChanged.some(x => x.partNo === l.partNo)) { descChanged.push({ partNo: l.partNo, from: pt.description || '', to: l.description }); pt.description = l.description; }
    }
    const items = lines.map(l => ({ pos: l.pos, partNo: l.partNo, rev: l.rev, qty: l.qty }));
    const now = new Date().toISOString();
    let a = existing;
    if (existing) { existing.items = items; existing.importedAt = now; }
    else {
      const other = db.assemblies.find(x => x.number === number);
      const title = String(b.title || b.productName || other?.title || db.parts[number]?.description || number).trim().slice(0, 120);
      if (top && mode === 'newproduct') {
        let mid = 'P' + number; while (db.machines.some(m => m.id === mid)) mid += 'x';
        const name = String(b.productName || title).trim().slice(0, 80);
        machine = { id: mid, model: name, name, source: 'BOM import', overviewId: id, assemblyIds: [], cover: null, back: null };
        db.machines.push(machine);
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
    // history of every imported file (newest last, keeps the last 1000)
    db.importLog ??= [];
    db.importLog.push({ at: now, file: String(b.file || '').slice(0, 160), id, number, rev, top, mode, lines: items.length, createdParts: createdParts.length, descChanged: descChanged.length, by: String(user).slice(0, 80) });
    if (db.importLog.length > 1000) db.importLog.splice(0, db.importLog.length - 1000);
    return result;
  }

  const api = { importBom, machineAssemblyIds };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.BomImport = api;
})(typeof window !== 'undefined' ? window : globalThis);
