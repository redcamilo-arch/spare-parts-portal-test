/* Recycle bin — shared by server.js (Node) and backend.js (static build).
   Deleted drawings (whole revisions), drawing pages and part pictures are kept for
   KEEP_DAYS days and can be restored. Purging calls onDrop(entry) so the server can
   remove uploaded files. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Trash = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const KEEP_DAYS = 30, DAY = 864e5;
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const clone = x => JSON.parse(JSON.stringify(x));

  function add(db, type, label, data, by) {
    db.trash ??= [];
    const e = { tid: uid(), type, label, at: new Date().toISOString(), by: String(by || '').slice(0, 80), data: clone(data) };
    db.trash.push(e);
    return e;
  }

  // drop entries older than KEEP_DAYS; returns true when something was removed
  function purge(db, onDrop) {
    if (!db.trash?.length) return false;
    const limit = Date.now() - KEEP_DAYS * DAY, keep = [];
    for (const e of db.trash) { if (Date.parse(e.at) < limit) onDrop?.(e); else keep.push(e); }
    const changed = keep.length !== db.trash.length; db.trash = keep; return changed;
  }

  function list(db) {
    return (db.trash || []).slice().reverse().map(e => ({
      tid: e.tid, type: e.type, label: e.label, at: e.at, by: e.by,
      expires: new Date(Date.parse(e.at) + KEEP_DAYS * DAY).toISOString(),
      preview: e.type === 'picture' ? e.data.image : e.type === 'sheet' ? e.data.sheet?.image : e.data.assembly?.sheets?.[0]?.image || null,
      pages: e.type === 'assembly' ? (e.data.assembly?.sheets || []).length : undefined,
      lines: e.type === 'assembly' ? (e.data.assembly?.items || []).length : undefined
    }));
  }

  function take(db, tid) {
    const i = (db.trash || []).findIndex(e => e.tid === tid);
    if (i < 0) { const er = new Error('Not in the bin any more'); er.status = 404; throw er; }
    return [i, db.trash[i]];
  }

  function restore(db, tid, { linkAssemblies }) {
    const [i, e] = take(db, tid), d = e.data, fail = (msg) => { const er = new Error(msg); er.status = 409; throw er; };
    if (e.type === 'assembly') {
      if (db.assemblies.some(a => a.id === d.assembly.id)) fail(`${d.assembly.number} rev ${d.assembly.rev} exists again — delete or rename that one first`);
      db.assemblies.push(d.assembly);
      for (const id of d.machineIds || []) { const m = db.machines.find(m => m.id === id); if (m && !m.assemblyIds.includes(d.assembly.id)) m.assemblyIds.push(d.assembly.id); }
      linkAssemblies?.(db.assemblies);
    } else if (e.type === 'sheet') {
      const a = db.assemblies.find(a => a.id === d.assemblyId);
      if (!a) fail(`Drawing ${d.assemblyId.replace('_', ' rev ')} no longer exists — restore it first`);
      a.sheets ??= []; a.sheets.splice(Math.min(d.index, a.sheets.length), 0, d.sheet);
    } else if (e.type === 'picture') {
      const pt = db.parts[d.partNo];
      if (!pt) fail(`Part ${d.partNo} no longer exists`);
      if (pt.image) fail(`Part ${d.partNo} already has a new picture — delete that one first`);
      pt.image = d.image;
    }
    db.trash.splice(i, 1);
    return { ok: true, restored: e.label };
  }

  function remove(db, tid, onDrop) {
    const [i, e] = take(db, tid);
    onDrop?.(e); db.trash.splice(i, 1);
    return { ok: true, deleted: e.label };
  }

  // image paths an entry holds (the server deletes these files on purge)
  const files = e => e.type === 'assembly' ? (e.data.assembly.sheets || []).map(s => s.image) : e.type === 'sheet' ? [e.data.sheet.image] : [e.data.image];

  return { KEEP_DAYS, add, purge, list, restore, remove, files };
});
