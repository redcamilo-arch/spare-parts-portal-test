/* =========================================================
   DATA SHEET: all the data as plain tables (read only) for Administration › Data sheet.
   rows(db, table) is used by the server and the online version; pictures are shown as "(picture)".
   ========================================================= */
(function (root, make) { const m = make(); if (typeof module === 'object' && module.exports) module.exports = m; else root.DataSheet = m; })(this, () => {
  const TABLES = {   // key: [name, right needed]
    parts: ['Parts', ['admin.parts', 'admin.parts.edit']],
    bom: ['BOM lines (all drawings)', ['admin.drawings']],
    drawings: ['Drawings', ['admin.drawings']],
    products: ['Products', ['admin.drawings']],
    customers: ['Customers', ['admin.customers', 'admin.customers.edit']],
    revlog: ['Revision log', ['admin.revlog']],
  };
  const flat = v => v == null ? '' : typeof v === 'string' ? (/^data:/.test(v) ? '(picture)' : v) : typeof v === 'object' ? JSON.stringify(v, (k, x) => typeof x === 'string' && /^data:/.test(x) ? '(picture)' : x).slice(0, 300) : v;
  const row = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, flat(v)]));
  function rows(db, t) {
    const asm = db.assemblies || [], mach = db.machines || [], parts = db.parts || {};
    const prodOf = a => mach.find(m => m.id === a.machineId)?.name || '';
    switch (t) {
      case 'parts': return Object.values(parts).map(row);
      case 'bom': return asm.flatMap(a => (a.items || []).map(i => row({ drawing: a.number, drawingRev: a.rev, drawingTitle: a.title, product: prodOf(a), pos: i.pos, partNo: i.partNo, partRev: i.rev, qty: i.qty, description: parts[i.partNo]?.description, descriptionDA: parts[i.partNo]?.descriptionDA })));
      case 'drawings': return asm.map(a => row({ number: a.number, rev: a.rev, title: a.title, titleDA: a.titleDA, product: prodOf(a), sheets: (a.sheets || []).length, pages: a.pages, bomLines: (a.items || []).length, balloons: (a.sheets || []).reduce((n, s) => n + (s.hotspots || []).length, 0), key: a.key, id: a.id }));
      case 'products': return mach.map(m => { const { photo, cover, back, ...o } = m; return row({ ...o, photo: photo ? '(picture)' : '' }); });
      case 'customers': return (db.customers || []).map(c => row({ ...c, machines: (c.machines || []).map(x => mach.find(m => m.id === x.machineId)?.name || x.machineId).join(', ') }));
      case 'revlog': return (db.revLog || []).slice().reverse().map(row);
    }
    return null;
  }
  return { TABLES, rows };
});
