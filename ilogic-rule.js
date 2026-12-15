'use strict';
/* Versions of the one iLogic rule that takes part photos in Inventor (administrators only).
   The rule is TEXT here: it is stored, shown and downloaded, never run.
   Kept apart from the portal's data, so it is not in /api/me, the ZIP export or a publication. */
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.IlogicRule = make(); })(typeof self !== 'undefined' ? self : this, () => {
  const MAX = 200000, err = (status, message) => Object.assign(new Error(message), { status });
  const norm = t => String(t ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const start = text => ({ active: 1, versions: [{ id: 1, at: null, by: '', note: 'First version (not tested in Inventor yet)', text: norm(text) }] });
  const active = s => s.versions.find(v => v.id === s.active) || s.versions.at(-1);
  function add(s, b, by) {
    const text = norm(b.text); if (!text.trim()) throw err(400, 'The rule is empty');
    if (text.length > MAX) throw err(400, 'The rule is too long'); if (text.includes('\0')) throw err(400, 'This is not a text file');
    if (text === active(s).text) throw err(400, 'Nothing has changed');
    const id = Math.max(...s.versions.map(v => v.id)) + 1;
    return { active: id, versions: [...s.versions, { id, at: new Date().toISOString(), by: String(by || '').slice(0, 80), note: String(b.note || '').trim().slice(0, 200), text }] };
  }
  function use(s, id) { if (!s.versions.some(v => v.id === +id)) throw err(404, 'This version does not exist'); return { ...s, active: +id }; }
  return { start, add, use };
});
