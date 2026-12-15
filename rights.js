/* =========================================================
   Rights and account types — shared by the server (require), the online version and the page (window.Rights)
   An account type ("role") = a name + a list of rights. "Administrator" always has every right.
   ========================================================= */
(function (root) {
  'use strict';
  const RIGHTS = [
    ['Catalogue', [
      ['catalog.prices', 'See prices'],
      ['catalog.costs', 'See costs and margin'],
      ['catalog.stock', 'See stock, location and supplier'],
      ['catalog.pdf', 'Open the original PDF parts books'],
      ['catalog.makepdf', 'Save as PDF (create the printed spare parts list)'],
      ['tools.photosearch', 'Tools: find a part from a photo'],
    ]],
    ['Orders', [
      ['order.create', 'Place orders'],
      ['orders.manage', 'Manage all orders (quote, change, cancel)'],
      ['warehouse', 'Warehouse: picking and shipping'],
      ['accounting', 'Accounting: invoices and payments'],
    ]],
    ['Administration', [
      ['admin.parts', 'See the parts list'],
      ['admin.parts.edit', 'Edit parts and prices'],
      ['admin.customers', 'See customers'],
      ['admin.customers.edit', 'Edit customers'],
      ['admin.drawings', 'Edit drawings, BOMs, top level, front page, uploads, import, deleted items'],
      ['admin.settings', 'Settings (Catalog PDF pages, covers)'],
      ['admin.revlog', 'Revision log'],
      ['admin.export', 'Export everything (ZIP)'],
      ['admin.publish', 'Publish: choose what goes online and send it'],
      ['admin.users', 'Users, account types and approving new accounts'],
    ]],
  ];
  const ALL = RIGHTS.flatMap(g => g[1].map(r => r[0]));
  const DEFAULT_ROLES = [
    { id: 'admin', name: 'Administrator', rights: ['*'], isCustomer: false, locked: true, sort: 10 },
    { id: 'sales', name: 'Sales', rights: ['catalog.prices', 'catalog.costs', 'catalog.stock', 'catalog.pdf', 'catalog.makepdf', 'tools.photosearch', 'order.create', 'orders.manage', 'admin.parts', 'admin.customers', 'admin.customers.edit', 'admin.revlog'], isCustomer: false, sort: 20 },
    { id: 'warehouse', name: 'Warehouse', rights: ['catalog.prices', 'catalog.stock', 'catalog.pdf', 'catalog.makepdf', 'tools.photosearch', 'warehouse', 'admin.parts', 'admin.revlog'], isCustomer: false, sort: 30 },
    { id: 'accounting', name: 'Accounting', rights: ['catalog.prices', 'catalog.costs', 'catalog.pdf', 'accounting', 'admin.parts', 'admin.customers', 'admin.revlog'], isCustomer: false, sort: 40 },
    { id: 'customer', name: 'Customer', rights: ['catalog.prices', 'catalog.pdf', 'tools.photosearch', 'order.create'], isCustomer: true, sort: 50 },
    { id: 'viewer', name: 'Viewer (catalogue only)', rights: ['catalog.pdf'], isCustomer: false, sort: 60 },
  ];
  /** adds db.roles (the default types) when missing; old users without status are active. Returns true when something changed */
  function ensureRoles(db) {
    let ch = false;
    if (!Array.isArray(db.roles)) { db.roles = structuredClone(DEFAULT_ROLES); ch = true; }
    if (!db.roles.some(r => r.id === 'admin')) { db.roles.unshift(structuredClone(DEFAULT_ROLES[0])); ch = true; }
    for (const u of db.users || []) if (!u.status) { u.status = u.active === false ? 'blocked' : 'active'; ch = true; }
    return ch;
  }
  const roleOf = (db, u) => (db.roles || DEFAULT_ROLES).find(r => r.id === u?.role) || null;
  /** rights of a user: none unless the account is approved (active) */
  function rightsOf(db, u) {
    const r = roleOf(db, u);
    if (!u || !r || u.status !== 'active' || u.active === false) return [];
    return r.locked || r.rights.includes('*') ? ALL.slice() : r.rights.filter(x => ALL.includes(x));
  }
  const has = (db, u, right) => rightsOf(db, u).includes(right);
  const isCustomerUser = (db, u) => !!roleOf(db, u)?.isCustomer;
  /** create / change / delete / reorder account types — same rules everywhere. Returns the new list */
  function saveRole(db, b) {
    const name = String(b.name || '').trim().slice(0, 60); if (!name) throw Object.assign(new Error('The account type needs a name'), { status: 400 });
    let r = db.roles.find(x => x.id === b.id);
    if (r?.locked) { r.name = name; return db.roles; }   // Administrator: only the name can change
    if (db.roles.some(x => x !== r && x.name.toLowerCase() === name.toLowerCase())) throw Object.assign(new Error('An account type with this name exists'), { status: 409 });
    if (!r) { r = { id: 'R' + Date.now().toString(36), sort: Math.max(0, ...db.roles.map(x => x.sort || 0)) + 10 }; db.roles.push(r); }
    Object.assign(r, { name, rights: [...new Set((b.rights || []).filter(x => ALL.includes(x)))], isCustomer: !!b.isCustomer });
    return db.roles;
  }
  function deleteRole(db, id) {
    const r = db.roles.find(x => x.id === id);
    if (!r) throw Object.assign(new Error('Unknown account type'), { status: 404 });
    if (r.locked) throw Object.assign(new Error('The Administrator type cannot be deleted'), { status: 400 });
    const n = (db.users || []).filter(u => u.role === id && u.status !== 'rejected').length;
    if (n) throw Object.assign(new Error(`${n} account(s) still have this type — give them another type first`), { status: 409 });
    db.roles = db.roles.filter(x => x !== r); return db.roles;
  }
  function orderRoles(db, ids) {
    ids.forEach((id, i) => { const r = db.roles.find(x => x.id === id); if (r) r.sort = (i + 1) * 10; });
    db.roles.sort((a, b) => (a.sort || 0) - (b.sort || 0)); return db.roles;
  }
  const api = { RIGHTS, ALL, DEFAULT_ROLES, ensureRoles, roleOf, rightsOf, has, isCustomerUser, saveRole, deleteRole, orderRoles };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.Rights = api;
})(typeof window !== 'undefined' ? window : globalThis);
