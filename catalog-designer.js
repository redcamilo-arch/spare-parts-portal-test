/* =========================================================
   CATALOG DESIGNER (Administration): move and resize the segments of the printed page, change colours and
   text sizes, choose the columns of the parts list; the design can be saved as a file and imported again.
   The page shown is drawn by the same code as the PDF.
   ========================================================= */
const DESIGNER = { draft: null, dirty: false, undo: [], sel: 'table', mid: '', row: '', photos: true, revs: true };
window.addEventListener('beforeunload', e => { if (DESIGNER.dirty) e.preventDefault(); });

async function adminDesigner(head) {
  const S = DESIGNER, CD = CatalogDesign, here = location.hash, MM = 72 / 25.4;
  $('#view').innerHTML = `<div class="card">${head}<p class="muted">Reading drawings and structure…</p></div>`;
  const machines = CATALOG.filter(m => m.overviewId);
  if (!machines.length) { $('#view').innerHTML = `<div class="card">${head}<p>The designer needs one product with a top level to show a page.</p></div>`; return; }
  if (!machines.some(m => m.id === S.mid)) S.mid = machines[0].id;
  let plan = await catalogPlan(S.mid), style = PDF_STYLE; const cache = { images: [], idx: new Map() };
  if (location.hash !== here) return;
  let saved = CD.clean(plan.cfg.design); if (!plan.cfg.design) saved.name = 'Standard';
  if (!S.draft || !S.dirty) { S.draft = saved; S.undo = []; S.dirty = false; }

  const SEG = { band: 'Coloured band', heading: 'Number and name', table: 'Parts list', tree: 'Structure', drawing: 'Drawing', footer: 'Footer', toc: 'Contents', bubbles: 'Bubbles on the drawing' };
  const onPage = { dwg: ['tree', 'drawing', 'band', 'heading', 'table', 'footer'], toc: ['band', 'toc', 'footer'] };
  const F = {   // key, label, kind (b tick · n number · c colour · t text · a align)
    band: [['on', 'Show', 'b'], ['bg', 'Background colour', 'c'], ['size', 'Product name: size', 'n'], ['color', 'Product name: colour', 'c'], ['label', 'Text beside it', 't'], ['labelSize', 'Text beside it: size', 'n'], ['labelColor', 'Text beside it: colour', 'c']],
    heading: [['on', 'Show', 'b'], ['size', 'Number: size', 'n'], ['color', 'Number: colour', 'c'], ['titleSize', 'Name: size', 'n'], ['titleColor', 'Name: colour', 'c']],
    table: [['on', 'Show', 'b'], ['size', 'Text size', 'n'], ['color', 'Text colour', 'c'], ['row', 'Row height (and photo size)', 'n'], ['headSize', 'Header: text size', 'n'], ['headBg', 'Header: background', 'c'], ['headColor', 'Header: text colour', 'c'], ['line', 'Lines', 'c'], ['see', '“p. 12” colour', 'c'], ['zebraOn', 'Every second row coloured', 'b'], ['zebra', 'Colour of those rows', 'c']],
    tree: [['on', 'Show', 'b'], ['size', 'Text size', 'n'], ['row', 'Row height', 'n'], ['color', 'Text colour', 'c'], ['active', 'This drawing: text', 'c'], ['activeBg', 'This drawing: background', 'c']],
    drawing: [['on', 'Show', 'b'], ['under', 'Start directly under the structure', 'b']],
    footer: [['on', 'Show', 'b'], ['text', 'Text', 't'], ['size', 'Text size', 'n'], ['color', 'Text colour', 'c'], ['align', 'Alignment', 'a']],
    toc: [['title', 'Title', 't'], ['size', 'Title size', 'n'], ['textSize', 'Text size', 'n'], ['row', 'Row height', 'n'], ['color', 'Text colour', 'c']],
    bubbles: [['part', 'Part', 'c'], ['partRing', 'Part: ring', 'c'], ['sub', 'Sub-assembly', 'c'], ['subRing', 'Sub-assembly: ring', 'c'], ['size', 'Size in %', 'n']],
  };
  const COLN = { item: 'Item', photo: 'Photo', qty: 'Quantity', pn: 'Part number', rev: 'Revision', desc: 'Description', see: 'See page' };
  const pagesOf = () => plan.rows.filter(r => r.kind === 'dwg' && r.sheet === 0 && !r.extra);
  const opts = () => [...pagesOf().map(r => [r.key, `${r.number} — ${r.title}`]), ['toc', 'Contents page']];
  const pickRow = () => { if (opts().some(o => o[0] === S.row)) return; const l = pagesOf(); S.row = (l.find(r => { const n = plan.asm.get(r.id)?.items.length; return n >= 8 && n <= 30; }) || l[0])?.key || 'toc'; };
  const isToc = () => S.row === 'toc', segs = () => isToc() ? onPage.toc : onPage.dwg;
  pickRow();

  $('#view').innerHTML = `<div class="card">${head}
    <div class="toolbar"><select id="dsm">${machines.map(m => `<option value="${esc(m.id)}" ${m.id === S.mid ? 'selected' : ''}>${esc(m.model || m.name)}</option>`).join('')}</select><select id="dsr" style="max-width:280px"></select>
      <span class="dsprev" title="Only changes the example page below, so you can see the design with and without these columns. What is printed is chosen in Catalog PDF.">👁 <b>Example only</b> (not the PDF): <label><input type="checkbox" id="dsph" ${S.photos ? 'checked' : ''}> show photos</label><label><input type="checkbox" id="dsrv" ${S.revs ? 'checked' : ''}> show revisions</label></span><span style="flex:1"></span>
      <button class="btn" data-ds="undo" title="Ctrl+Z">↶ Undo</button><button class="btn pri" data-ds="save">Save design</button></div>
    <div class="toolbar"><label class="small">Design name <input id="dsname" maxlength="80" style="width:180px"></label>
      <button class="btn sm" data-ds="file" title="Saves this design as a file on your computer">⬇ Save design file</button><button class="btn sm" data-ds="import" title="Opens a design file. You see it first; it is used for printing after “Save design”.">⬆ Import design file</button><button class="btn sm" data-ds="std">↺ Standard design</button><input type="file" id="dsf" accept=".json,application/json" hidden></div>
    <p class="muted small">Click a segment and drag it. Corner = make it bigger or smaller with its text; side = only change its room. Arrow keys move it (Shift = faster), Alt while dragging = no snapping. One design is used for all products.</p>
    <p class="small" id="dsnote" hidden>⚠ This product is set to “Portrait” pages in Catalog PDF. The design is made for the Landscape pages; Portrait pages only take the colours and texts of the band.</p>
    <div class="dswrap"><div><div id="dsstage" tabindex="0"><canvas id="dscv"></canvas><div id="dsover"></div></div><div class="small muted" id="dsinfo"></div><div class="small" id="dswarn" style="color:#b91c1c;font-weight:700" hidden>⚠ Part numbers are cut off: make the column “Part number” wider or the text smaller.</div></div><div id="dspanel"></div></div></div>`;

  /* ---- drawing the page ---- */
  let busy = false, again = false, drawTop = null, sample = null;
  const samplePic = () => { if (sample) return sample; const c = document.createElement('canvas'); c.width = 150; c.height = 90; const g = c.getContext('2d'); g.fillStyle = '#cbd5e1'; g.fillRect(0, 0, 150, 90); g.fillStyle = '#64748b'; g.beginPath(); g.arc(75, 45, 28, 0, 7); g.arc(75, 45, 11, 0, 7, true); g.fill(); return sample = c.toDataURL('image/png'); };
  const paint = async () => {
    if (busy) { again = true; return; } busy = true;
    try {
      do {
        again = false; PDF_STYLE = 'landscape'; PDF_DESIGN = CD.clean(S.draft);
        const rows = plan.rows.map(r => ({ ...r, pics: [], rot: 0, on: r.on || r.key === S.row || r.kind === 'toc' })), row = rows.find(r => isToc() ? r.kind === 'toc' : r.key === S.row), asm = new Map(plan.asm);
        if (!row) break;
        const a = asm.get(row.id), bom = rows.find(r => r.kind === 'bom' && r.id === row.id); if (bom) bom.on = true;
        let faked = false; if (a && S.photos && !a.items.some(i => i.part?.image)) { faked = true; asm.set(row.id, { ...a, items: a.items.map(i => ({ ...i, part: { ...i.part, image: samplePic() } })) }); }
        const first = isToc() ? row : catalogGroup(rows.filter(r => r.on), row)[0];
        const out = await renderCatalogPdf({ ...plan, asm, rows, interactive: true, colored: true, photos: S.photos, revisions: S.revs }, plan.cfg.edition || new Date().toISOString().slice(0, 7), () => {}, { only: first, cache });
        const cv = $('#dscv'); if (!cv || location.hash !== here) return;
        const tmp = document.createElement('canvas'); await pdfPreview(tmp, out.pages[0], out.images, 1700); cv.width = tmp.width; cv.height = tmp.height; cv.getContext('2d').drawImage(tmp, 0, 0);
        drawTop = out.pages[0].drawTop ?? null; boxes();
        const n = CD.rows(PDF_DESIGN), lines = a?.items.length || 0;
        $('#dsinfo').textContent = isToc() ? `${CD.tocRows(PDF_DESIGN)} lines fit on one contents page.` : S.draft.table.on ? `${n} parts fit on one page${lines ? ` · this drawing has ${lines} → ${first.pages} page${first.pages > 1 ? 's' : ''}` : ''}.${faked ? ' The grey photos are examples.' : ''}` : 'The parts list is hidden: it will not be printed.';
        const pn = !isToc() && S.draft.table.on && CD.columns(PDF_DESIGN, { photos: S.photos, revisions: S.revs }).find(c => c.id === 'pn'), cut = pn && (a?.items || []).some(i => pdfTextW(i.partNo, PDF_DESIGN.table.size, !!i.subAssembly) > pn.max);
        $('#dswarn').hidden = !cut;
      } while (again);
    } catch (e) { toast('The page could not be drawn: ' + (e.message || e)); console.error(e); } finally { busy = false; }
  };

  /* ---- segments on the page ---- */
  const rect = k => { const s = S.draft[k], r = { x: s.x, y: s.y, w: s.w, h: s.h }; if (k === 'drawing' && s.under && S.draft.tree.on && drawTop !== null) { const b = s.y + s.h; r.y = Math.min(drawTop, b - 8); r.h = b - r.y; } return r; };
  const place = (el, r) => { el.style.left = r.x / CD.W * 100 + '%'; el.style.top = r.y / CD.H * 100 + '%'; el.style.width = r.w / CD.W * 100 + '%'; el.style.height = r.h / CD.H * 100 + '%'; };
  const boxes = () => {
    const o = $('#dsover'); if (!o) return; const want = segs().filter(k => S.draft[k].on !== false);
    for (const el of $$('.dsbox', o)) if (!want.includes(el.dataset.k)) el.remove();
    for (const k of want) {
      let el = $(`.dsbox[data-k=${k}]`, o);
      if (!el) { el = document.createElement('div'); el.className = 'dsbox'; el.dataset.k = k; el.innerHTML = `<b>${SEG[k]}</b>${['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map(h => `<i data-h="${h}"></i>`).join('')}`; o.append(el); }
      el.classList.toggle('sel', S.sel === k); place(el, rect(k));
    }
  };

  /* ---- changes ---- */
  let lastKey = '', lastAt = 0;
  const mark = key => { const now = Date.now(); if (!key || key !== lastKey || now - lastAt > 1500) { S.undo.push(JSON.stringify(S.draft)); if (S.undo.length > 100) S.undo.shift(); } lastKey = key || ''; lastAt = now; };
  const bar = () => { $('[data-ds=undo]').disabled = !S.undo.length; $('[data-ds=save]').textContent = S.dirty ? 'Save design •' : 'Save design'; $('#dsnote').hidden = style !== 'portrait'; if (document.activeElement !== $('#dsname')) $('#dsname').value = S.draft.name; };
  const changed = (withPanel = true) => { S.dirty = true; S.draft = CD.clean(S.draft); bar(); boxes(); if (withPanel) panel(); paint(); };
  const setRect = (k, r) => { const s = S.draft[k], was = rect(k); if (k === 'drawing' && s.under && Math.abs(r.y - was.y) > 0.3) s.under = false; Object.assign(s, r); };
  const select = k => { S.sel = k; boxes(); panel(); };

  const mm = v => Math.round(v / MM * 10) / 10;
  const panel = () => {
    const k = S.sel, s = S.draft[k], p = $('#dspanel'), list = [...segs(), ...(isToc() ? [] : ['bubbles'])], r = k === 'bubbles' ? null : rect(k);
    const field = ([key, label, kind]) => {
      const v = s[key], at = `data-f="${key}" data-kind="${kind}"`;
      return kind === 'b' ? `<label class="dsf"><span>${label}</span><input type="checkbox" ${at} ${v ? 'checked' : ''}></label>`
        : kind === 'c' ? `<label class="dsf"><span>${label}</span><input type="color" ${at} value="${v}"></label>`
        : kind === 'n' ? `<label class="dsf"><span>${label}</span><input type="number" step="${key === 'size' && k === 'bubbles' ? 10 : 0.5}" ${at} value="${v}"></label>`
        : kind === 'a' ? `<label class="dsf"><span>${label}</span><select ${at}>${['left', 'center', 'right'].map(a => `<option ${a === v ? 'selected' : ''}>${a}</option>`).join('')}</select></label>`
        : `<label class="dsf wide"><span>${label}</span><input ${at} maxlength="80" value="${esc(v)}"></label>`;
    };
    p.innerHTML = `<div class="dschips">${list.map(x => `<button type="button" class="${x === k ? 'on' : ''} ${S.draft[x].on === false ? 'off' : ''}" data-seg="${x}">${SEG[x]}</button>`).join('')}</div><h3>${SEG[k]}</h3>
      ${r ? `<div class="dsxy">${[['x', 'Left'], ['y', 'Top'], ['w', 'Width'], ['h', 'Height']].map(([a, l]) => `<label>${l} <input type="number" step="0.5" data-xy="${a}" value="${mm(r[a])}"></label>`).join('')}<span class="muted small">mm</span></div>` : ''}
      ${F[k].map(field).join('')}
      ${k === 'footer' ? '<p class="muted small">{edition} {page} {product} {date} are filled in when the PDF is made.</p>' : ''}
      ${k === 'table' ? `<h4>Columns</h4><table class="dscols"><tr><th></th><th>Column</th><th>Title</th><th>Width</th><th>Align</th><th></th></tr>${S.draft.columns.map((c, i) => `<tr data-c="${i}"><td><input type="checkbox" data-cf="on" ${c.on ? 'checked' : ''} title="Show this column"></td><td>${COLN[c.id]}</td><td><input data-cf="title" maxlength="80" value="${esc(c.title)}"></td>
        <td>${c.id === 'desc' ? '<span class="muted small" title="Takes the room that is left">rest</span>' : `<input type="number" step="0.5" data-cf="w" value="${mm(c.w)}">`}</td><td><select data-cf="align">${['left', 'center', 'right'].map(a => `<option ${a === c.align ? 'selected' : ''}>${a}</option>`).join('')}</select></td><td class="nowrap"><button type="button" class="btn sm" data-mv="-1" ${i ? '' : 'disabled'} title="More to the left">▲</button><button type="button" class="btn sm" data-mv="1" ${i < S.draft.columns.length - 1 ? '' : 'disabled'} title="More to the right">▼</button></td></tr>`).join('')}</table>
        <p class="muted small">Width in mm. “Photo” and “Revision” are printed only when they are also ticked in Catalog PDF.</p>` : ''}`;
  };
  const onField = (e, done) => {
    const t = e.target, k = S.sel, s = S.draft[k], val = t.type === 'checkbox' ? t.checked : t.value;
    if (t.type === 'number' && (t.value === '' || !Number.isFinite(+t.value))) { if (done) panel(); return; }
    if (t.dataset.f) { const v = t.type === 'number' ? +val : val; if (s[t.dataset.f] === v) { if (done && t.type === 'number') panel(); return; } mark(k + t.dataset.f); s[t.dataset.f] = v;
      if (k === 'table' && t.dataset.f === 'size' && base) S.draft.columns.forEach((c, i) => { if (c.id !== 'photo' && base.cols[i]) c.w = base.cols[i] * Math.min(60, Math.max(4, v)) / base.size; }); }   // columns grow with the text
    else if (t.dataset.xy) { const a = t.dataset.xy, r = rect(k), v = +val * MM; if (Math.abs(r[a] - v) < 0.15) { if (done) panel(); return; } mark(k + a); r[a] = Math.max(a === 'w' ? 20 : a === 'h' ? 8 : 0, Math.min(v, a === 'w' ? CD.W - r.x : a === 'h' ? CD.H - r.y : a === 'x' ? CD.W - r.w : CD.H - r.h)); setRect(k, r); }
    else if (t.dataset.cf) { const i = +t.closest('tr').dataset.c, c = S.draft.columns[i], f = t.dataset.cf, v = f === 'w' ? +val * MM : val; if (f === 'w' ? Math.abs(c.w - v) < 0.15 : c[f] === v) return; mark('col' + i + f); c[f] = v; }
    else return;
    changed(done || t.type === 'checkbox');
  };
  let base = null;
  const P = $('#dspanel'); P.addEventListener('focusin', e => { if (e.target.dataset.f === 'size') base = { size: S.draft.table.size, cols: S.draft.columns.map(c => c.w) }; }); P.oninput = e => { if (e.target.type !== 'checkbox' && e.target.tagName !== 'SELECT') onField(e, false); }; P.onchange = e => onField(e, true);
  P.onclick = e => {
    const seg = e.target.closest('[data-seg]'), mv = e.target.closest('[data-mv]'); if (seg) return select(seg.dataset.seg);
    if (mv) { const i = +mv.closest('tr').dataset.c, j = i + +mv.dataset.mv, c = S.draft.columns; if (!c[j]) return; mark(); [c[i], c[j]] = [c[j], c[i]]; changed(); }
  };

  /* ---- mouse: move, side = room, corner = bigger with its text ---- */
  const stage = $('#dsstage'), over = $('#dsover'), SCALE = ['size', 'titleSize', 'labelSize', 'headSize', 'textSize', 'row'];
  over.onpointerdown = e => {
    const el = e.target.closest('.dsbox'); if (!el || e.button) return; e.preventDefault(); stage.focus({ preventScroll: true });
    const k = el.dataset.k, h = e.target.dataset.h || ''; if (S.sel !== k) select(k);
    const r0 = rect(k), d0 = JSON.parse(JSON.stringify(S.draft)), pt = CD.W / over.clientWidth, sx = e.clientX, sy = e.clientY; let moved = false;
    const vs = [24, CD.W - 24, CD.W / 2], hs = [16, CD.H - 16]; for (const o of segs()) if (o !== k && S.draft[o].on !== false) { const r = rect(o); vs.push(r.x, r.x + r.w); hs.push(r.y, r.y + r.h); }
    const snap = (list, vals, off) => { let best = 0, at = null, m = 4.01; if (!off) for (const v of vals) for (const l of list) if (Math.abs(l - v) < m) { m = Math.abs(l - v); best = l - v; at = l; } return [best, at]; };
    const guide = (x, y) => { for (const [c, v, p, t] of [['v', x, 'left', CD.W], ['h', y, 'top', CD.H]]) { let g = $('.dsg.' + c, over); if (!g) { g = document.createElement('div'); g.className = 'dsg ' + c; over.append(g); } g.hidden = v === null; if (v !== null) g.style[p] = v / t * 100 + '%'; } };
    over.setPointerCapture(e.pointerId);
    over.onpointermove = ev => {
      let dx = (ev.clientX - sx) * pt, dy = (ev.clientY - sy) * pt; if (!moved && Math.hypot(dx, dy) < 2) return;
      if (!moved) { moved = true; mark(); }
      const r = { ...r0 }, off = ev.altKey; let gx = null, gy = null;
      S.draft = JSON.parse(JSON.stringify(d0));
      if (!h) {
        const a = snap(vs, [r0.x + dx, r0.x + r0.w + dx], off), b = snap(hs, [r0.y + dy, r0.y + r0.h + dy], off); gx = a[1]; gy = b[1];
        r.x = Math.min(CD.W - r.w, Math.max(0, r0.x + dx + a[0])); r.y = Math.min(CD.H - r.h, Math.max(0, r0.y + dy + b[0]));
      } else if (h.length === 2 && k !== 'drawing') {   // corner: everything in the segment grows with it
        const W2 = h[1] === 'e' ? r0.w + dx : r0.w - dx, H2 = h[0] === 's' ? r0.h + dy : r0.h - dy, roomW = h[1] === 'e' ? CD.W - r0.x : r0.x + r0.w, roomH = h[0] === 's' ? CD.H - r0.y : r0.y + r0.h;
        const f = Math.max(0.3, Math.min((W2 * r0.w + H2 * r0.h) / (r0.w * r0.w + r0.h * r0.h), roomW / r0.w, roomH / r0.h));
        r.w = r0.w * f; r.h = r0.h * f; if (h[1] === 'w') r.x = r0.x + r0.w - r.w; if (h[0] === 'n') r.y = r0.y + r0.h - r.h;
        for (const q of SCALE) if (q in S.draft[k]) S.draft[k][q] = d0[k][q] * f; if (k === 'table') S.draft.columns.forEach((c, i) => { c.w = d0.columns[i].w * f; });
      } else {
        const R = r0.x + r0.w, B = r0.y + r0.h;
        if (h.includes('e')) { const a = snap(vs, [R + dx], off); gx = a[1]; r.w = Math.min(CD.W - r.x, Math.max(20, r0.w + dx + a[0])); }
        if (h.includes('w')) { const a = snap(vs, [r0.x + dx], off); gx = a[1]; r.x = Math.min(R - 20, Math.max(0, r0.x + dx + a[0])); r.w = R - r.x; }
        if (h.includes('s')) { const a = snap(hs, [B + dy], off); gy = a[1]; r.h = Math.min(CD.H - r.y, Math.max(8, r0.h + dy + a[0])); }
        if (h.includes('n')) { const a = snap(hs, [r0.y + dy], off); gy = a[1]; r.y = Math.min(B - 8, Math.max(0, r0.y + dy + a[0])); r.h = B - r.y; }
      }
      setRect(k, r); guide(gx, gy); S.dirty = true; boxes(); paint();
    };
    over.onpointerup = over.onpointercancel = () => { over.onpointermove = over.onpointerup = over.onpointercancel = null; $$('.dsg', over).forEach(g => g.remove()); if (moved) changed(); };
  };
  const undo = () => { const u = S.undo.pop(); if (!u) return; S.draft = JSON.parse(u); lastKey = ''; changed(); };
  stage.onkeydown = e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); return undo(); }
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], k = S.sel; if (!d || k === 'bubbles' || S.draft[k].on === false) return; e.preventDefault();
    const r = rect(k), n = e.shiftKey ? 10 : 1; mark('key' + k); r.x = Math.min(CD.W - r.w, Math.max(0, r.x + d[0] * n)); r.y = Math.min(CD.H - r.h, Math.max(0, r.y + d[1] * n)); setRect(k, r); changed();
  };

  /* ---- files, save, page shown ---- */
  const importFile = async f => {
    if (!f) return; let j = null; try { if (f.size < 1e6) j = JSON.parse(await f.text()); } catch { }
    if (j?.type !== 'catalog-design' || !j.design || typeof j.design !== 'object') return toast('This is not a design file of the Catalog Designer');
    mark(); S.draft = CD.clean(j.design); changed(); toast(`“${S.draft.name}” opened — press Save design to use it for printing`);
  };
  const card = $('#view .card'); card.ondragover = e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); }; card.ondrop = e => { if (e.dataTransfer?.files.length) { e.preventDefault(); importFile(e.dataTransfer.files[0]); } };
  $('#dsf').onchange = e => { const f = e.target.files[0]; importFile(f).finally(() => { e.target.value = ''; }); };
  $('#dsname').oninput = e => { mark('name'); S.draft.name = e.target.value.slice(0, 80); S.dirty = true; bar(); };
  card.onclick = async e => {
    const c = e.target.closest('[data-ds]')?.dataset.ds; if (!c) return;
    if (c === 'undo') undo();
    if (c === 'import') $('#dsf').click();
    if (c === 'std') { mark(); S.draft = CD.std(); changed(); toast('Standard design — press Save design to use it, or Undo'); }
    if (c === 'file') {
      const d = CD.clean(S.draft), a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ type: 'catalog-design', version: 1, savedAt: new Date().toISOString(), design: d }, null, 2)], { type: 'application/json' }));
      a.download = `catalog-design_${d.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'design'}.json`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); toast(`Design file saved: ${a.download}`);
    }
    if (c === 'save') try { const sent = JSON.stringify(S.draft), r = await api('/api/admin/catalog-design', { body: { design: S.draft } }); plan.cfg.design = r.design; if (JSON.stringify(S.draft) === sent) { S.dirty = false; S.draft = CD.clean(r.design); } bar(); toast('Design saved — Catalog PDF uses it now'); } catch (er) { toast(er.message); }
  };
  const rowList = () => { $('#dsr').innerHTML = opts().map(([k, t]) => `<option value="${esc(k)}" ${k === S.row ? 'selected' : ''}>${esc(t)}</option>`).join(''); };
  const show = () => { if (!segs().includes(S.sel) && !(S.sel === 'bubbles' && !isToc())) S.sel = isToc() ? 'toc' : 'table'; drawTop = null; bar(); boxes(); panel(); paint(); };
  $('#dsm').onchange = async e => { S.mid = e.target.value; plan = await catalogPlan(S.mid); style = PDF_STYLE; if (!$('#dsr')) return; S.row = ''; pickRow(); rowList(); show(); };
  $('#dsr').onchange = e => { S.row = e.target.value; show(); };
  $('#dsph').onchange = e => { S.photos = e.target.checked; paint(); }; $('#dsrv').onchange = e => { S.revs = e.target.checked; paint(); };
  rowList(); show();
}
