'use strict';
/* What goes online: takes the data of this browser and returns a reduced COPY with only the chosen things.
   The data in the browser is never changed. Used by the Publish page. */
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(require('./bom-import')); else root.PublishFilter = make(root.BomImport); })(typeof self !== 'undefined' ? self : this, ({ machineAssemblyIds }) => {
const OPTIONS = [   // [id, label, hint, ticked the first time]
  ['drawings', 'Drawings', 'Drawing pages with their balloons. Without them people only see the parts lists.', true],
  ['photos', 'Photos', 'Product photos, part pictures, catalog covers and own catalog pages.', true],
  ['prices', 'Sales prices', 'List prices and the prices on orders.', true],
  ['costs', 'Costs and margins', 'What you pay for parts and freight.', false],
  ['stock', 'Stock and locations', 'Quantities, locations and suppliers. Without it only “in stock / to order” is shown.', true],
  ['customers', 'Customers', 'Names, addresses, VAT numbers, discounts and machines.', false],
  ['orders', 'Orders and invoices', 'Needs Customers.', false],
  ['accounts', 'Accounts', 'Names and e-mails of active accounts (never passwords). Without it there is one general Administrator.', false],
  ['revlog', 'Revision log', 'Who changed which drawing, and when.', false],
];
const RIGHT = { prices: 'catalog.prices', costs: 'catalog.costs', stock: 'catalog.stock' };

function cleanOptions(db, o = {}) {
  const out = {}; for (const [id, , , def] of OPTIONS) out[id] = o[id] === undefined ? def : !!o[id];
  // data that came from a reduced publication: what was left out is not in this browser, so it cannot be published from here
  const got = db.published?.options; if (got) for (const [id] of OPTIONS) if (got[id] === false) out[id] = false;
  if (!out.customers) out.orders = false;
  const all = db.machines.map(m => m.id);
  // remembered as "left out", so a product made later is not left behind without anybody noticing
  out.skip = Array.isArray(o.skip) ? o.skip.filter(id => all.includes(id)) : [];
  return out;
}

function filterDb(src, opts) {
  const o = cleanOptions(src, opts), db = structuredClone(src), skip = new Set(o.skip);
  delete db.trash; delete db.importLog; delete db.bomHistory;                                   // deleted things and file names never go online
  db.machines = db.machines.filter(m => !skip.has(m.id));
  if (skip.size) {
    const keep = new Set(db.machines.flatMap(m => [m.overviewId, ...machineAssemblyIds(src, m)]));
    db.assemblies = db.assemblies.filter(a => keep.has(a.id));
    for (const a of db.assemblies) for (const i of a.items || []) if (i.assemblyId && !keep.has(i.assemblyId)) delete i.assemblyId;
    for (const m of db.machines) m.assemblyIds = (m.assemblyIds || []).filter(id => keep.has(id));
    const pn = new Set(db.assemblies.flatMap(a => [a.number, ...(a.items || []).map(i => i.partNo)]));
    if (o.orders) for (const x of db.orders) for (const l of x.lines) pn.add(l.partNo);
    db.parts = Object.fromEntries(Object.entries(db.parts).filter(([k]) => pn.has(k)));
    for (const c of db.customers) c.machines = (c.machines || []).filter(x => !skip.has(x.machineId));
    if (db.settings.catalogPdf) for (const id of skip) delete db.settings.catalogPdf[id];
  }
  if (!o.drawings) for (const a of db.assemblies) a.sheets = [];
  if (!o.photos) { for (const m of db.machines) m.photo = m.cover = m.back = null; delete db.settings.watermark; for (const p of Object.values(db.parts)) delete p.image;
    for (const c of Object.values(db.settings.catalogPdf || {})) if (c.layout) c.layout = c.layout.filter(x => !x.key.startsWith('page:')).map(x => ({ key: x.key, on: x.on, ...(x.rot ? { rot: x.rot } : {}) })); }
  if (!o.customers) { db.customers = []; db.users = db.users.filter(u => !u.customerId); }
  if (!o.orders) { db.orders = []; db.stockMoves = []; }
  for (const p of Object.values(db.parts)) {
    if (!o.prices) p.listPrice = 0;
    if (!o.costs) p.cost = 0;
    if (!o.stock) { p.stock = p.stock > 0 ? 1 : 0; p.minStock = 0; p.location = ''; p.supplier = ''; }
  }
  if (!o.stock) db.stockMoves = [];
  for (const x of db.orders) {
    if (!o.prices) { for (const l of x.lines) l.unitPrice = 0; delete x.freightQuote; if (x.shipping) delete x.shipping.freightPrice; for (const k of ['net', 'vat', 'gross']) if (x.invoice?.[k] !== undefined) x.invoice[k] = 0; }
    if (!o.costs) { for (const l of x.lines) l.unitCost = 0; if (x.shipping) x.shipping.freightCost = 0; if (x.invoice) x.invoice.cost = x.invoice.margin = 0; }
  }
  if (!o.revlog) delete db.revLog;
  // accounts: never passwords, never people who only asked for an account
  db.users = db.users.filter(u => u.active !== false && u.status === 'active').map(({ salt, hash, ...u }) => u);
  if (!o.accounts) db.users = [{ id: 'U100', email: 'admin@demo.local', name: 'Administrator', role: 'admin', customerId: null, active: true, status: 'active' }];
  db.published = { at: new Date().toISOString(), options: o, hidden: Object.keys(RIGHT).filter(k => !o[k]).map(k => RIGHT[k]) };
  return db;
}

function summary(db) {
  const j = JSON.stringify(db);
  return { products: db.machines.length, assemblies: db.assemblies.length, drawings: db.assemblies.reduce((s, a) => s + (a.sheets || []).length, 0), parts: Object.keys(db.parts).length,
    pictures: db.machines.filter(m => m.photo).length + Object.values(db.parts).filter(p => p.image).length, customers: db.customers.length, orders: db.orders.length, accounts: db.users.length, dataMB: Math.round(j.length / 1e5) / 10 };
}
return { OPTIONS, cleanOptions, filterDb, summary };
});
