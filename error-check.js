/* =========================================================
   ERROR CHECK (Administration): rules that find mistakes in the data, and where their warnings are shown.
   Used by the page "Error check", by the Catalog Designer (pop-up with an arrow) and by both backends.
   A NEW RULE: add it to RULES and find it in errorsOf().   A NEW PLACE: add it to PLACES and ask ErrorCheck.on(rule, place).
   ========================================================= */
var ErrorCheck = (() => {
  const RULES = {
    photo: { name: 'Photo missing', what: 'The part has no picture', msg: 'Photo missing', where: 'The empty place in the column Photo' },
    desc: { name: 'Number = description', what: 'The description is empty or only repeats the number', msg: 'Description is missing', where: 'The text in the structure, in the title or in the parts list' },
    samephoto: { name: 'Same photo', what: 'Two or more part numbers have exactly the same picture', msg: 'Same photo as another part', where: 'The photo in the parts list' },
    samedesc: { name: 'Same description', what: 'Two or more part numbers have the same description (capitals and spaces do not count)', msg: 'Same description as another part', where: 'The description in the parts list' },
  };
  const PLACES = { designer: 'Catalog Designer' };
  const plain = s => String(s ?? '').trim().toLowerCase();
  const noText = (number, text) => !plain(text) || plain(text) === plain(number);
  const KEY = /^([a-z]+):[\w.-]{1,60}$/, okKey = k => typeof k === 'string' && Object.hasOwn(RULES, (k.match(KEY) || [])[1] || '');
  /* anything → a complete setting; what was never chosen is on, in all places */
  function clean(c) {
    const rules = {}; for (const id in RULES) { const r = c?.rules?.[id]; rules[id] = { on: r?.on !== false, in: Array.isArray(r?.in) ? Object.keys(PLACES).filter(p => r.in.includes(p)) : Object.keys(PLACES) }; }
    return { rules, ignore: [...new Set((Array.isArray(c?.ignore) ? c.ignore : []).filter(okKey))].slice(0, 5000) };
  }
  /* a request → new setting: { rules } and/or { add: key } / { remove: key } for one part that is ignored */
  function change(cfg, b) {
    const c = clean(cfg); if (b?.rules && typeof b.rules === 'object') c.rules = clean({ rules: b.rules }).rules;
    if (okKey(b?.add) && !c.ignore.includes(b.add)) c.ignore.push(b.add); if (b?.remove) c.ignore = c.ignore.filter(k => k !== b.remove);
    return c;
  }
  /* part numbers that share a picture or a description, over all parts → { samephoto: { number: [others] }, samedesc: { … } } */
  function groups(db) {
    const by = f => { const m = new Map(); for (const p of Object.values(db.parts)) { const k = f(p); if (k) { if (!m.has(k)) m.set(k, []); m.get(k).push(p.partNo); } } const o = {}; for (const l of m.values()) if (l.length > 1) for (const n of l) o[n] = l.filter(x => x !== n); return o; };
    return { samephoto: by(p => typeof p.image === 'string' && p.image), samedesc: by(p => !noText(p.partNo, p.description) && plain(p.description).replace(/\s+/g, ' ')) };
  }
  /* write the missing description of a number: on the part and on the drawings with that number; a real text is never replaced → changed drawings, or null when there was nothing to fill in */
  function describe(db, number, text, force = false) {   // force: also replace a description that is the same as another part's
    const t = String(text || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 120), p = Object.hasOwn(db.parts, number) ? db.parts[number] : null; if (noText(number, t)) return null;
    let any = false; const list = [], old = plain(p?.description); if (p && (force || noText(number, p.description))) { p.description = t; any = true; }
    for (const a of db.assemblies) if (a.number === number && (noText(number, a.title) || force && plain(a.title) === old)) { a.title = t; any = true; list.push(a); }
    return any ? list : null;
  }
  return { RULES, PLACES, noText, clean, change, describe, groups, on: (cfg, rule, place) => { const r = clean(cfg).rules[rule]; return r.on && r.in.includes(place); } };
})();
if (typeof module === 'object' && module.exports) module.exports = ErrorCheck;

let ERR_GROUPS = { samephoto: {}, samedesc: {} };   // loaded by the pages that show warnings
async function errorGroupsLoad() { try { ERR_GROUPS = await api('/api/admin/error-groups'); } catch { ERR_GROUPS = { samephoto: {}, samedesc: {} }; } }

/* the errors of one drawing in the Catalog PDF → [{ rule, number, page (0 = first page of the drawing), spot (see pg.spots), item }] */
function catalogErrors(plan, id, D, place, { photos = true } = {}) {
  const C = ErrorCheck, cfg = C.clean(SETTINGS?.errorCheck), on = r => C.on(cfg, r, place), a = plan.asm.get(id), out = []; if (!a) return out;
  const add = (rule, number, spot, page, item, others) => { if (!cfg.ignore.includes(`${rule}:${number}`)) out.push({ rule, number, spot, page, item, others }); };
  if (on('desc')) {
    if (D.tree.on) for (const x of catalogPath(plan, id)) { const b = plan.asm.get(x); if (b && !D.tree.hide.includes(x) && !(x === id && D.heading.on) && C.noText(b.number, b.title)) add('desc', b.number, 'tree:' + x, 0); }
    if (D.heading.on && C.noText(a.number, a.title)) add('desc', a.number, 'title', 0);
  }
  const list = D.table.on && plan.rows.some(r => r.id === id && r.kind === 'bom' && r.on) ? a.items : [], n = CatalogDesign.rows(D), col = c => D.columns.some(x => x.id === c && x.on);
  const ph = photos && col('photo'), de = col('desc'), G = ERR_GROUPS;
  list.forEach((i, k) => {
    const p = Math.floor(k / n), img = !!i.part?.image, txt = !C.noText(i.partNo, i.part?.description), same = r => G[r]?.[i.partNo];
    if (ph && !img && on('photo')) add('photo', i.partNo, 'photo:' + k, p, i.pos); if (ph && img && on('samephoto') && same('samephoto')) add('samephoto', i.partNo, 'photo:' + k, p, i.pos, same('samephoto'));
    if (de && !txt && on('desc')) add('desc', i.partNo, 'desc:' + k, p, i.pos); if (de && txt && on('samedesc') && same('samedesc')) add('samedesc', i.partNo, 'desc:' + k, p, i.pos, same('samedesc'));
  });
  return out;
}

/* ---- Administration › Error check ---- */
async function adminErrorCheck(head) {
  const C = ErrorCheck; let cfg = C.clean(SETTINGS.errorCheck);
  $('#view').innerHTML = `<div class="card">${head}<h2>Error check</h2>
    <p class="muted">The portal looks for these mistakes and shows a pop-up with an arrow at the place of the mistake. The warnings are only for you on the screen: they are never printed.</p>
    <div class="toolbar atbar"><button type="button" class="btn pri" id="ecsave">Save</button><span class="small muted" id="ecinfo"></span></div>
    <table class="ectab"><thead><tr><th>Active</th><th>Rule</th><th>Text of the warning</th><th>The arrow points at</th><th>Where it is used</th></tr></thead><tbody>
    ${Object.entries(C.RULES).map(([id, r]) => `<tr data-rule="${id}"><td><input type="checkbox" data-on aria-label="${r.name}: active" ${cfg.rules[id].on ? 'checked' : ''}></td><td><b>${r.name}</b><div class="muted small">${r.what}</div></td><td>${r.msg}</td><td>${r.where}</td>
      <td>${Object.entries(C.PLACES).map(([p, n]) => `<label><input type="checkbox" data-in="${p}" ${cfg.rules[id].in.includes(p) ? 'checked' : ''}> ${n}</label>`).join('')}</td></tr>`).join('')}</tbody></table>
    <h3>Ignored</h3><div id="ecign"></div></div>`;
  const read = () => Object.fromEntries($$('[data-rule]').map(tr => [tr.dataset.rule, { on: $('[data-on]', tr).checked, in: $$('[data-in]', tr).filter(x => x.checked).map(x => x.dataset.in) }]));
  const paint = () => { const dirty = JSON.stringify(read()) !== JSON.stringify(cfg.rules); $('#ecsave').disabled = !dirty; $('#ecinfo').textContent = dirty ? 'Not saved yet' : ''; };
  const ignored = () => { $('#ecign').innerHTML = cfg.ignore.length ? `<p class="muted small">No warning for these, because you chose “Ignore this one”.</p><table class="ectab"><tbody>${cfg.ignore.map(k => { const [r, n] = [k.slice(0, k.indexOf(':')), k.slice(k.indexOf(':') + 1)]; return `<tr><td><b>${esc(n)}</b></td><td>${C.RULES[r].name}</td><td><button type="button" class="btn sm" data-again="${esc(k)}">Warn again</button></td></tr>`; }).join('')}</tbody></table>` : '<p class="muted small">Nothing is ignored.</p>'; };
  const send = async b => { SETTINGS.errorCheck = await api('/api/admin/error-check', { body: b }); cfg = C.clean(SETTINGS.errorCheck); if (!$('#ecsave')) return; ignored(); paint(); };
  $$('.ectab input').forEach(x => { x.onchange = paint; });
  $('#ecsave').onclick = async () => { try { await send({ rules: read() }); toast('Rules saved'); } catch (er) { toast(er.message); } };
  $('#ecign').onclick = async e => { const b = e.target.closest('[data-again]'); if (b) try { await send({ remove: b.dataset.again }); } catch (er) { toast(er.message); } };
  ignored(); paint();
}
