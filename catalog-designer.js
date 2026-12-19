/* =========================================================
   CATALOG DESIGNER (Administration): move and resize the segments of the printed page, change colours and
   text sizes, choose the columns of the parts list; the design can be saved as a file and imported again.
   The page shown is drawn by the same code as the PDF.
   ========================================================= */
const DESIGNER = {
  all: { draft: null, dirty: false, undo: [] }, owns: {}, one: false,   // the common design · designs of single drawings (by assembly id) · which of them is being changed
  sel: 'table', mid: '', row: '', pg: 0, photos: true, revs: true, errors: true, errOpen: true, errAt: 0,   // errors: warnings on · errOpen: the pop-up is shown · errAt: which error
  get id() { return this.row.startsWith('dwg:') ? this.row.split(':')[1] : ''; },
  get cur() { return this.one && this.owns[this.id] || this.all; },
  get draft() { return this.cur.draft; }, set draft(v) { this.cur.draft = v; }, get dirty() { return this.cur.dirty; }, set dirty(v) { this.cur.dirty = v; }, get undo() { return this.cur.undo; },
  get unsaved() { return this.all.dirty || Object.values(this.owns).some(o => o.dirty); },
};
window.addEventListener('beforeunload', e => { if (DESIGNER.unsaved) e.preventDefault(); });

async function adminDesigner(head) {
  const S = DESIGNER, CD = CatalogDesign, here = location.hash, MM = 72 / 25.4;
  $('#view').innerHTML = `<div class="card">${head}<p class="muted">Reading drawings and structure…</p></div>`;
  const machines = CATALOG.filter(m => m.overviewId);
  if (!machines.length) { $('#view').innerHTML = `<div class="card">${head}<p>The designer needs one product with a top level to show a page.</p></div>`; return; }
  if (!machines.some(m => m.id === S.mid)) S.mid = machines[0].id;
  let plan = await catalogPlan(S.mid), style = PDF_STYLE; await errorGroupsLoad(); const cache = { images: [], idx: new Map() };
  if (location.hash !== here) return;
  let saved = CD.clean(plan.cfg.design); if (!plan.cfg.design) saved.name = 'Standard';
  if (!S.all.draft || !S.all.dirty) S.all = { draft: saved, dirty: false, undo: [] };
  for (const id in S.owns) if (!S.owns[id].dirty) delete S.owns[id];
  const designs = () => plan.cfg.designs ||= {}, common = () => CD.clean(plan.cfg.design), clean = d => CD.clean(d, { own: S.one });
  const own = id => S.owns[id] ||= { draft: CD.merge(common(), designs()[id]), dirty: false, undo: [] };   // the design of one drawing
  const isSup = k => k.startsWith('sup:'), isTxt = k => k.startsWith('txt:'), seg = k => isSup(k) ? S.draft.suppress?.[+k.slice(4)] : isTxt(k) ? S.draft.texts?.[+k.slice(4)] : S.draft[k],
    txts = () => isToc() ? [] : (S.draft.texts || []).map((t, i) => [`txt:${i}`, t]), sups = () => S.one && toolOn('suppress') ? (S.draft.suppress || []).map((q, i) => [`sup:${i}`, q]).filter(([, q]) => q.p === S.pg) : [];
  let pagesN = 1, tool = false, around = null, spots = new Map(), errs = [], flags = new Map(), treeLines = [];   // treeLines: the printed lines of the structure on the page shown

  const SEG = { band: 'Coloured band', heading: 'Number and name', table: 'Parts list', tree: 'Structure', drawing: 'Drawing', watermark: 'Watermark', footer: 'Footer', toc: 'Contents', bubbles: 'Bubbles on the drawing' };
  const onPage = { dwg: ['tree', 'drawing', 'watermark', 'band', 'heading', 'table', 'footer'], toc: ['band', 'toc', 'footer'] };
  const F = {   // key, label, kind (b tick · n number · c colour · t text · a align)
    band: [['on', 'Show', 'b'], ['bg', 'Background colour', 'c'], ['size', 'Product name: size', 'n'], ['color', 'Product name: colour', 'c'], ['label', 'Text beside it', 't'], ['labelSize', 'Text beside it: size', 'n'], ['labelColor', 'Text beside it: colour', 'c']],
    heading: [['on', 'Show', 'b'], ['size', 'Number: size', 'n'], ['color', 'Number: colour', 'c'], ['titleSize', 'Name: size', 'n'], ['titleColor', 'Name: colour', 'c']],
    table: [['on', 'Show', 'b'], ['size', 'Text size', 'n'], ['color', 'Text colour', 'c'], ['row', 'Row height (and photo size)', 'n'], ['headSize', 'Header: text size', 'n'], ['headBg', 'Header: background', 'c'], ['headColor', 'Header: text colour', 'c'], ['line', 'Lines', 'c'], ['see', '“p. 12” colour', 'c'], ['more', 'Small arrow when the list goes on', 'b'], ['zebraOn', 'Every second row coloured', 'b'], ['zebra', 'Colour of those rows', 'c']],
    tree: [['on', 'Show', 'b'], ['size', 'Text size', 'n'], ['row', 'Row height', 'n'], ['color', 'Text colour', 'c'], ['bold', 'Clickable lines in bold', 'b'], ['see', 'Page number “p. 2” at the right', 'b']],
    drawing: [['on', 'Show', 'b'], ['under', 'Start directly under the structure', 'b']],
    watermark: [['on', 'Print the watermark', 'b'], ['strength', 'Visibility', 's'], ['gray', 'Grey instead of colours', 'b'], ['auto', 'As big as the drawing, centred', 'b']],
    footer: [['on', 'Show', 'b'], ['text', 'Text', 't'], ['size', 'Text size', 'n'], ['color', 'Text colour', 'c'], ['align', 'Alignment', 'a']],
    toc: [['title', 'Title', 't'], ['size', 'Title size', 'n'], ['textSize', 'Text size', 'n'], ['row', 'Row height', 'n'], ['color', 'Text colour', 'c']],
    bubbles: [['part', 'Part', 'c', 'partOn'], ['partRing', 'Part: ring', 'c', 'partRingOn'], ['sub', 'Sub-assembly', 'c', 'subOn'], ['subRing', 'Sub-assembly: ring', 'c', 'subRingOn'], ['size', 'Size in %', 'n']],
  };
  const COLN = { item: 'Item', photo: 'Photo', qty: 'Quantity', pn: 'Part number', rev: 'Revision', desc: 'Description', see: 'See page' };
  // the pages that are ticked in Catalog PDF, in the order and with the page numbers of the PDF; a drawing and its parts list are one page
  const opts = () => {
    const rows = plan.rows.map(r => ({ ...r })), keep = PDF_STYLE, out = []; PDF_STYLE = style; catalogNumber(rows); PDF_STYLE = keep;
    for (const r of rows.filter(r => r.on && r.pages !== undefined)) {
      if (r.kind === 'toc') out.push({ key: 'toc', title: 'Contents page', number: '', from: r.page, to: r.page + r.pages - 1 });
      else if (r.kind === 'dwg' || r.kind === 'bom') { const o = out.find(x => x.key === 'dwg:' + r.id), to = r.page + r.pages - 1; if (o) { if (r.pages) o.to = Math.max(o.to, to); } else out.push({ key: 'dwg:' + r.id, id: r.id, title: r.title, number: r.number, from: r.page, to }); }
    }
    return out.length ? out : [{ key: 'toc', title: 'Contents page', number: '', from: 0, to: 0 }];
  };
  const errOn = () => S.errors && toolOn('errcheck'), errCount = id => { if (!errOn()) return 0; if (!flags.has(id)) flags.set(id, catalogErrors(plan, id, designOf(id), 'designer', { photos: S.photos }).length); return flags.get(id); };
  const pageNo = o => !o.from ? '' : o.to > o.from ? `${o.from}–${o.to}` : `${o.from}`, marks = o => `${o.id && errCount(o.id) ? `<em title="Errors found">⚠ ${errCount(o.id)}</em>` : ''}${o.id && designs()[o.id] ? ' ✎' : ''}${o.id && S.owns[o.id]?.dirty ? ' •' : ''}`;
  const pickRow = () => { const l = opts(); if (l.some(o => o.key === S.row)) return; const d = l.filter(o => o.id); S.row = (d.find(o => { const n = plan.asm.get(o.id)?.items.length; return n >= 8 && n <= 30; }) || d[0] || l[0]).key; };
  const isToc = () => S.row === 'toc', segs = () => isToc() ? onPage.toc : onPage.dwg.filter(k => k !== 'watermark' || toolOn('watermark'));
  pickRow(); const ownFirst = () => { S.one = toolOn('owndesign') && !!S.id && !!(designs()[S.id] || S.owns[S.id]); if (S.one) own(S.id); }; ownFirst();

  $('#view').innerHTML = `<div class="card">${head}
    <div class="toolbar"><select id="dsm">${machines.map(m => `<option value="${esc(m.id)}" ${m.id === S.mid ? 'selected' : ''}>${esc(m.model || m.name)}</option>`).join('')}</select><span class="dspick"><button type="button" id="dsr" aria-haspopup="listbox" aria-expanded="false" title="The pages that are ticked in Catalog PDF · ✎ = own design · • = not saved yet"></button><div id="dsrpop" hidden><input id="dsrq" type="search" placeholder="Search page, number or name…" autocomplete="off" spellcheck="false"><div id="dsrl" role="listbox"></div><div class="muted small" id="dsrn"></div></div></span>
      <span class="dsmode" id="dsmode"><button type="button" data-ds="all" title="Changes count for all drawings of all products">All drawings</button><button type="button" data-ds="one" title="Changes count for this drawing only">Only this drawing</button></span>
      <button type="button" class="btn" id="dssup" data-ds="sup" title="Draw a rectangle on the page: everything behind it is not printed (only on this drawing)"><svg width="20" height="12" viewBox="0 0 20 12"><path d="M1 1h18v10H1zL19 11M19 1L1 11" fill="none" stroke="currentColor" stroke-width="1.6"/></svg> Suppress area</button>
      <button type="button" class="btn" id="dstxt" data-ds="addtxt" title="A new text box on the page. Codes like {page} are filled in when the PDF is made.">T Add text</button>
      <label class="dswm" id="dswm" title="Picture behind the drawing, almost invisible. Upload, change and download it in the panel at the right."><input type="checkbox" id="dswmon"> Watermark</label>
      <span class="dserrbar" id="dserr"><label title="Shows the mistakes found on this page. The rules are in Administration › Error check."><input type="checkbox" id="dserron" ${S.errors ? 'checked' : ''}> ⚠ Show errors</label><span id="dserrnav"><button type="button" data-ds="errp" title="Previous error">‹</button><b id="dserrn"></b><button type="button" data-ds="errn" title="Next error">›</button></span></span>
      <span class="dsprev" title="Only changes the example page below, so you can see the design with and without these columns. What is printed is chosen in Catalog PDF.">👁 <b>Example only</b> (not the PDF): <label><input type="checkbox" id="dsph" ${S.photos ? 'checked' : ''}> show photos</label><label><input type="checkbox" id="dsrv" ${S.revs ? 'checked' : ''}> show revisions</label></span><span style="flex:1"></span>
      <button class="btn" data-ds="undo" title="Ctrl+Z">↶ Undo</button><button class="btn" data-ds="save">Save design</button><button class="btn" data-ds="saveone" title="Saves the changes for the drawing shown, not for the others">Save drawing design</button><button class="btn" data-ds="resetone" title="Removes the own design of this drawing, with its suppressed areas: it looks like all other drawings again">↺ Reset drawing design</button></div>
    <div class="toolbar"><label class="small">Design name <input id="dsname" maxlength="80" style="width:180px"></label>
      <button class="btn sm" data-ds="file" title="Saves this design as a file on your computer">⬇ Save design file</button><button class="btn sm" data-ds="import" title="Opens a design file. You see it first; it is used for printing after “Save design”.">⬆ Import design file</button><button class="btn sm" data-ds="std">↺ Standard design</button><input type="file" id="dsf" accept=".json,application/json" hidden></div>
    <p class="muted small">Click a segment and drag it. Corner = make it bigger or smaller with its text; side = only change its room. Arrow keys move it (Shift = faster), Alt while dragging = no snapping. “Save design” = all drawings of all products; “Save drawing design” = only the drawing shown: what you do not change there keeps following the common design.</p>
    <p class="small" id="dsnote" hidden>⚠ This product is set to “Portrait” pages in Catalog PDF. The design is made for the Landscape pages; Portrait pages only take the colours and texts of the band; designs of single drawings and suppressed areas are not used there.</p>
    <div class="dswrap"><div><div id="dsstage" tabindex="0"><canvas id="dscv"></canvas><div id="dsover"></div></div><div class="small" id="dspg" hidden><button type="button" class="btn sm" data-ds="pgm">‹</button> <span></span> <button type="button" class="btn sm" data-ds="pgp">›</button></div><div class="small muted" id="dsinfo"></div><div class="small" id="dswarn" style="color:#b91c1c;font-weight:700" hidden>⚠ Part numbers are cut off: make the column “Part number” wider or the text smaller.</div></div><div id="dspanel"></div></div></div>`;

  /* ---- drawing the page ---- */
  let busy = false, again = false, drawTop = null, sample = null;
  const samplePic = () => { if (sample) return sample; const c = document.createElement('canvas'); c.width = 150; c.height = 90; const g = c.getContext('2d'); g.fillStyle = '#cbd5e1'; g.fillRect(0, 0, 150, 90); g.fillStyle = '#64748b'; g.beginPath(); g.arc(75, 45, 28, 0, 7); g.arc(75, 45, 11, 0, 7, true); g.fill(); return sample = c.toDataURL('image/png'); };
  const paint = async () => {
    if (busy) { again = true; return; } busy = true;
    try {
      do {
        again = false; PDF_STYLE = 'landscape'; PDF_DESIGN = S.one ? common() : CD.clean(S.draft); const D = S.one ? CD.clean(S.draft, { own: true }) : PDF_DESIGN;
        if (S.id) { if (S.one) PDF_OWN.set(S.id, D); else PDF_OWN.delete(S.id); }
        const rows = plan.rows.map(r => ({ ...r, pics: [], rot: 0, on: r.on || r.kind === 'toc' })), row = rows.find(r => isToc() ? r.kind === 'toc' : r.id === S.id && r.on), asm = new Map(plan.asm);
        if (!row) break;
        const a = asm.get(row.id);
        let faked = false; if (a && S.photos && !(errOn() && ErrorCheck.on(SETTINGS.errorCheck, 'photo', 'designer')) && !a.items.some(i => i.part?.image)) { faked = true; asm.set(row.id, { ...a, items: a.items.map(i => ({ ...i, part: { ...i.part, image: samplePic() } })) }); }
        const first = isToc() ? row : catalogGroup(rows.filter(r => r.on), row)[0];
        const out = await renderCatalogPdf({ ...plan, asm, rows, interactive: true, colored: true, photos: S.photos, revisions: S.revs }, plan.cfg.edition || new Date().toISOString().slice(0, 7), () => {}, { only: first, cache });
        const cv = $('#dscv'); if (!cv || location.hash !== here) return;
        const tmp = document.createElement('canvas'); pagesN = out.pages.length; S.pg = Math.min(S.pg, pagesN - 1); const pg = out.pages[S.pg]; await pdfPreview(tmp, pg, out.images, 1700); cv.width = tmp.width; cv.height = tmp.height; cv.getContext('2d').drawImage(tmp, 0, 0);
        drawTop = pg.drawTop ?? null; around = pg.around || null; spots = pg.spots || new Map(); treeLines = pg.tree || []; $('#dspg').hidden = pagesN < 2 || isToc(); $('#dspg span').textContent = `Page ${S.pg + 1} of ${pagesN} of this drawing`; boxes();
        flags.clear(); errPaint(); rowList(); const n = CD.rows(D), lines = a?.items.length || 0;
        $('#dsinfo').textContent = isToc() ? `${CD.tocRows(PDF_DESIGN)} lines fit on one contents page.` : S.draft.table.on ? `${n} parts fit on one page${lines ? ` · this drawing has ${lines} → ${first.pages} page${first.pages > 1 ? 's' : ''}` : ''}.${faked ? ' The grey photos are examples.' : ''}` : 'The parts list is hidden: it will not be printed.';
        const pn = !isToc() && S.draft.table.on && CD.columns(D, { photos: S.photos, revisions: S.revs }).find(c => c.id === 'pn'), cut = pn && (a?.items || []).some(i => pdfTextW(i.partNo, D.table.size, !!i.subAssembly) > pn.max);
        $('#dswarn').hidden = !cut;
      } while (again);
    } catch (e) { toast('The page could not be drawn: ' + (e.message || e)); console.error(e); } finally { busy = false; }
  };

  /* ---- segments on the page ---- */
  const rect = k => { const s = seg(k), r = { x: s.x, y: s.y, w: s.w, h: s.h }; if (k === 'drawing' && s.under && S.draft.tree.on && drawTop !== null) { const b = s.y + s.h; r.y = Math.min(drawTop, b - 8); r.h = b - r.y; } if (k === 'watermark' && s.auto && around) Object.assign(r, around); return r; };
  const place = (el, r) => { el.style.left = r.x / CD.W * 100 + '%'; el.style.top = r.y / CD.H * 100 + '%'; el.style.width = r.w / CD.W * 100 + '%'; el.style.height = r.h / CD.H * 100 + '%'; };
  const boxes = () => {
    const o = $('#dsover'); if (!o) return; const want = segs().filter(k => S.draft[k].on !== false);
    for (const el of $$('.dsbox:not(.dssup)', o)) if (!want.includes(el.dataset.k)) el.remove();
    for (const k of want) {
      let el = $(`.dsbox[data-k=${k}]`, o);
      if (!el) { el = document.createElement('div'); el.className = 'dsbox'; el.dataset.k = k; el.innerHTML = `<b>${SEG[k]}</b>${['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map(h => `<i data-h="${h}"></i>`).join('')}`; if (k === 'watermark') o.prepend(el); else o.append(el); }   // the watermark lies behind everything
      el.classList.toggle('sel', S.sel === k); place(el, rect(k));
    }
    const tl = txts(); for (const el of $$('.dstxt', o)) if (!tl.some(q => q[0] === el.dataset.k)) el.remove();
    for (const [k, t] of tl) {
      let el = $(`.dstxt[data-k="${k}"]`, o);
      if (!el) { el = document.createElement('div'); el.className = 'dsbox dstxt'; el.dataset.k = k; el.innerHTML = `<b>Text</b>${['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map(h => `<i data-h="${h}"></i>`).join('')}`; o.append(el); }
      el.classList.toggle('sel', S.sel === k); el.classList.toggle('off', !t.on); place(el, rect(k)); el.style.transform = t.rot ? `rotate(${t.rot}deg)` : '';
    }
    let ms = $('.dsmeas', o); const px = !isToc() && S.draft.drawing.on && around?.px;   // width and height of the drawing in pixels: red = the longer side, blue = the shorter
    if (!px) ms?.remove(); else {
      if (!ms) { ms = document.createElement('div'); ms.className = 'dsmeas'; ms.innerHTML = '<div class="mw"><span></span></div><div class="mh"><span></span></div>'; o.append(ms); }
      const [pw, ph] = px, wide = pw >= ph, pc = Math.round(Math.min(pw, ph) / Math.max(pw, ph) * 100), sq = `Short side = ${pc} % of the long side (100 % = square)`;
      place(ms, around); const [sw, sh] = $$('span', ms);
      sw.textContent = `${pw} px`; sh.textContent = `${ph} px`;
      ms.firstChild.className = 'mw ' + (wide ? 'big' : 'small'); ms.lastChild.className = 'mh ' + (wide ? 'small' : 'big'); ms.title = `Drawing: ${pw} × ${ph} px · ${sq}`; sw.title = sh.title = ms.title;
    }
    const list = isToc() ? [] : sups(); for (const el of $$('.dssup', o)) if (!list.some(q => q[0] === el.dataset.k)) el.remove();
    for (const [k] of list) {
      let el = $(`.dssup[data-k="${k}"]`, o);
      if (!el) { el = document.createElement('div'); el.className = 'dsbox dssup'; el.dataset.k = k; el.innerHTML = `<svg preserveAspectRatio="none" viewBox="0 0 10 10"><path d="M0 0L10 10M10 0L0 10"/></svg><b>Suppress area</b>${['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map(h => `<i data-h="${h}"></i>`).join('')}`; o.append(el); }
      el.classList.toggle('sel', S.sel === k); place(el, rect(k));
    }
    // tick box at the right of every line of the structure; without it the line is not printed
    const T = S.draft.tree; $$('.dsline', o).forEach(x => x.remove());
    if (!isToc() && T.on) for (const l of treeLines) if (!T.hide.includes(l.id)) { const c = document.createElement('input'); c.type = 'checkbox'; c.checked = true; c.className = 'dsline'; c.dataset.line = l.id; c.title = 'Untick: this line is not printed'; c.style.left = `calc(${(T.x + T.w) / CD.W * 100}% + 10px)`; c.style.top = (l.y + l.h / 2) / CD.H * 100 + '%'; o.append(c); }
    o.classList.toggle('tool', tool); $('#dssup').classList.toggle('pri', tool);
  };

  /* ---- error check: red frames on the page, one pop-up with an arrow ---- */
  const errPaint = () => {
    const o = $('#dsover'); if (!o) return; $$('.dserr,.dspop,.dsarr', o).forEach(x => x.remove());
    errs = errOn() && !isToc() ? catalogErrors(plan, S.id, designOf(S.id), 'designer', { photos: S.photos }) : []; S.errAt = Math.max(0, Math.min(S.errAt, errs.length - 1));
    $('#dserrnav').hidden = !errOn() || isToc(); $('#dserrn').textContent = errs.length ? `Error ${S.errAt + 1} of ${errs.length}` : 'No errors'; $('#dserr').classList.toggle('bad', !!errs.length); $$('#dserrnav button').forEach(b => { b.disabled = !errs.length; });
    errs.forEach((e, i) => { const r = e.page === S.pg && spots.get(e.spot); if (!r) return; const d = document.createElement('div'); d.className = 'dserr' + (i === S.errAt && S.errOpen ? ' at' : ''); d.dataset.err = i; d.title = ErrorCheck.RULES[e.rule].msg; place(d, r); o.append(d); });
    const e = errs[S.errAt], r = e && S.errOpen && e.page === S.pg && spots.get(e.spot); if (!r) return;
    const cx = (r.x + r.w / 2) / CD.W * 100, up = r.y + r.h > CD.H * 0.66, arrow = document.createElement('div'), pop = document.createElement('div'), y = up ? `bottom:calc(${100 - r.y / CD.H * 100}% + ` : `top:calc(${(r.y + r.h) / CD.H * 100}% + `;
    arrow.className = 'dsarr'; arrow.style.cssText = `left:${cx}%;${y}2px)`; arrow.innerHTML = `<svg width="16" height="30" viewBox="0 0 16 30" ${up ? 'style="transform:rotate(180deg)"' : ''}><path d="M8 30V3M2 10L8 2L14 10" fill="none" stroke="#dc2626" stroke-width="2.5"/></svg>`;
    pop.className = 'dspop'; pop.setAttribute('role', 'status'); pop.style.cssText = `left:clamp(2px, calc(${cx}% - 125px), calc(100% - 252px));${y}32px)`;
    pop.innerHTML = `<button type="button" data-er="close" title="Close" aria-label="Close">✕</button><b>${ErrorCheck.RULES[e.rule].msg}</b><div>${e.item !== undefined ? `Item ${esc(e.item)} · ` : ''}${esc(e.number)}</div>${e.others ? `<div class="muted small">Same as ${e.others.slice(0, 4).map(esc).join(', ')}${e.others.length > 4 ? ` and ${e.others.length - 4} more` : ''}</div>` : ''}<p>${has('admin.parts.edit') ? `<button type="button" class="btn sm pri" data-er="fix">${{ photo: '📷 Add photo…', samephoto: '📷 Change photo…', desc: '✏ Write description…', samedesc: '✏ Change description…' }[e.rule]}</button>` : ''}<button type="button" class="btn sm" data-er="ignore" title="No warning for this number any more. You can bring it back in Error check.">Ignore this one</button></p>`;
    o.append(arrow, pop);
  };
  const errGo = i => { S.errAt = (i + errs.length) % errs.length; S.errOpen = true; const e = errs[S.errAt]; if (e.page === S.pg) return errPaint(); S.pg = e.page; drawTop = null; panel(); boxes(); paint(); };
  const errReload = async () => { const id = S.mid; CATALOG = await api('/api/catalog'); const p = await catalogPlan(id); await errorGroupsLoad(); if (!$('#dsr') || S.mid !== id) return; plan = p; bar(); paint(); };
  const errFix = e => {
    if (e.rule === 'photo' || e.rule === 'samephoto') return pickPicture(e.number, errReload); const old = e.rule === 'samedesc' ? plan.asm.get(S.id)?.items.find(i => i.partNo === e.number)?.part?.description || '' : '';
    modal(`<form><div class="mh">Description of ${esc(e.number)}</div><div class="mb"><label style="display:block">Description<input name="text" maxlength="120" required autocomplete="off" style="width:100%" value="${esc(old)}"></label>${e.others ? `<p class="small">The same description is used by ${e.others.slice(0, 6).map(esc).join(', ')}${e.others.length > 6 ? ' …' : ''}.</p>` : ''}<p class="muted small">It is saved for this number everywhere: in the parts lists and as the title of its drawing.</p></div><div class="mf"><button type="button" class="btn" data-act="close">Cancel</button><button class="btn pri">Save</button></div></form>`,
      async f => { await api('/api/admin/describe', { body: { number: e.number, text: f.text, force: e.rule === 'samedesc' } }); toast('Description saved'); await errReload(); });
    $('#modal input[name=text]').focus();
  };
  $('#dsover').addEventListener('click', async e => {
    const f = e.target.closest('.dserr'), b = e.target.closest('[data-er]')?.dataset.er, x = errs[S.errAt]; if (f) return errGo(+f.dataset.err); if (!b || !x) return;
    if (b === 'close') { S.errOpen = false; errPaint(); } else if (b === 'fix') errFix(x);
    else try { SETTINGS.errorCheck = await api('/api/admin/error-check', { body: { add: `${x.rule}:${x.number}` } }); flags.clear(); if (!$('#dsr')) return; toast(`${x.number} is ignored — bring it back in Error check`); rowList(); errPaint(); } catch (er) { toast(er.message); }
  });
  $('#dserron').onchange = e => { S.errors = e.target.checked; S.errOpen = true; flags.clear(); paint(); };

  /* ---- changes ---- */
  let lastKey = '', lastAt = 0;
  const mark = key => { const now = Date.now(); if (!key || key !== lastKey || now - lastAt > 1500) { S.undo.push(JSON.stringify(S.draft)); if (S.undo.length > 100) S.undo.shift(); } lastKey = key || ''; lastAt = now; };
  const bar = () => { $('[data-ds=undo]').disabled = !S.undo.length; const sv = $('[data-ds=save]'), so = $('[data-ds=saveone]'), id = S.id, mine = S.owns[id]?.dirty;
    sv.textContent = S.all.dirty ? 'Save design •' : 'Save design'; sv.classList.toggle('pri', !S.one); sv.disabled = S.one; sv.title = S.one ? 'Choose “All drawings” to change the common design' : 'Saves the design for all drawings of all products';
    so.textContent = S.one && mine ? 'Save drawing design •' : 'Save drawing design'; so.classList.toggle('pri', S.one); so.disabled = !id; $('[data-ds=sup]').disabled = !id; $('[data-ds=one]').disabled = !id;
    $('[data-ds=all]').classList.toggle('on', !S.one); $('[data-ds=one]').classList.toggle('on', S.one); $('#dsname').disabled = S.one; $('[data-ds=std]').hidden = S.one; $('[data-ds=resetone]').disabled = !id || !(designs()[id] || mine);
    $('#dswmon').checked = S.draft.watermark.on; $('#dswmon').disabled = isToc();
    rowList();
    $('#dsnote').hidden = style !== 'portrait'; if (document.activeElement !== $('#dsname')) $('#dsname').value = S.draft.name; };
  const changed = (withPanel = true) => { S.dirty = true; S.draft = clean(S.draft); bar(); boxes(); if (withPanel) panel(); paint(); };
  const setRect = (k, r) => { const s = seg(k), was = rect(k); if (k === 'drawing' && s.under && Math.abs(r.y - was.y) > 0.3) s.under = false; if (k === 'watermark') s.auto = false; Object.assign(s, r); };
  const select = k => { S.sel = k; boxes(); panel(); };

  const mm = v => Math.round(v / MM * 10) / 10;
  /* ---- watermark: one picture for all pages; on/off, place and visibility belong to the design ---- */
  const markPanel = () => { const u = plan.cfg.watermark; return `<div class="dsmark ${u ? '' : 'none'}">${u ? `<img src="${esc(u)}" alt="Watermark">` : 'No picture yet'}</div>
      <div class="dsmarkb"><button type="button" class="btn sm ${u ? '' : 'pri'}" data-wm="up">⬆ ${u ? 'Change picture' : 'Upload picture'}</button>${u ? '<button type="button" class="btn sm" data-wm="down">⬇ Download</button><button type="button" class="btn sm" data-wm="del">🗑 Remove</button>' : ''}</div>
      <p class="muted small">The picture is the same for all drawings and is stored at once. The settings below are used for printing after “${S.one ? 'Save drawing design' : 'Save design'}”.</p>`; };
  const markPicture = async f => {   // PNG, JPG, WebP or SVG → the file itself, or a smaller copy when it is very big
    const read = b => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ko(new Error('Could not read the file')); r.readAsDataURL(b); });
    const url = await read(f), im = new Image(); await new Promise((ok, ko) => { im.onload = ok; im.onerror = () => ko(new Error(`“${f.name}” is not a picture (use PNG, JPG, WebP or SVG)`)); im.src = url; });
    const w = im.naturalWidth || 800, h = im.naturalHeight || 600, svg = f.type === 'image/svg+xml', ok = ['image/png', 'image/jpeg', 'image/webp'].includes(f.type); if (ok && f.size < 2e6 && Math.max(w, h) <= 2400) return url;
    const s = svg ? 1600 / Math.max(w, h) : Math.min(1, 1600 / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s)); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    return f.type === 'image/jpeg' ? c.toDataURL('image/jpeg', 0.9) : c.toDataURL('image/png');
  };
  const markSave = async image => { const r = await api('/api/admin/watermark', { body: { image } }); plan.cfg.watermark = r.image; };
  const markUpload = async f => {
    if (!f) return; try {
      await markSave(await markPicture(f)); if (!$('#dsr')) return;
      if (!S.draft.watermark.on) { mark(); S.draft.watermark.on = true; S.sel = 'watermark'; changed(); toast(`Watermark uploaded — press ${S.one ? 'Save drawing design' : 'Save design'} to print it`); } else { panel(); paint(); toast('Watermark picture changed'); }
    } catch (er) { toast(er.message); }
  };
  const markClick = async what => {
    if (what === 'up') { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/png,image/jpeg,image/webp,image/svg+xml'; i.onchange = () => markUpload(i.files[0]); i.click(); }
    if (what === 'down') { const u = plan.cfg.watermark, a = document.createElement('a'); a.href = u; a.download = 'watermark.' + (u.match(/^data:image\/(png|webp)|\.(png|webp)$/)?.slice(1).find(Boolean) || 'jpg'); document.body.append(a); a.click(); a.remove(); toast('Downloaded: ' + a.download); }
    if (what === 'del' && confirm('Remove the watermark picture? It is not printed on any drawing any more.')) try { await markSave(null); if (!$('#dsr')) return; panel(); paint(); toast('Watermark picture removed'); } catch (er) { toast(er.message); }
  };
  $('#dswmon').onchange = e => { mark(); S.draft.watermark.on = e.target.checked; S.sel = 'watermark'; changed(); if (e.target.checked && !plan.cfg.watermark) toast('Now upload the picture in the panel at the right'); };

  const panel = () => {
    if (isSup(S.sel) && (!S.one || !sups().some(q => q[0] === S.sel)) || isTxt(S.sel) && !seg(S.sel)) S.sel = isToc() ? 'toc' : 'table';
    const k = S.sel, s = seg(k), p = $('#dspanel'), list = [...segs(), ...(isToc() ? [] : ['bubbles'])], r = k === 'bubbles' ? null : rect(k);
    const field = ([key, label, kind, tick]) => {   // tick: the part of the page that this colour belongs to can be left out
      const v = s[key], at = `data-f="${key}" data-kind="${kind}"`;
      if (kind === 's') return `<label class="dsf"><span>${label}</span><span class="dsrange"><input type="range" min="2" max="60" step="1" ${at} value="${v}"><output>${v} %</output></span></label>`;
      if (tick) return `<div class="dsf ${s[tick] ? '' : 'dsoff'}"><label><input type="checkbox" data-f="${tick}" data-kind="b" title="Without a tick it is not printed" ${s[tick] ? 'checked' : ''}> ${label}</label><input type="color" ${at} value="${v}" aria-label="${label}: colour" ${s[tick] ? '' : 'disabled'}></div>`;
      return kind === 'b' ? `<label class="dsf"><span>${label}</span><input type="checkbox" ${at} ${v ? 'checked' : ''}></label>`
        : kind === 'c' ? `<label class="dsf"><span>${label}</span><input type="color" ${at} value="${v}"></label>`
        : kind === 'n' ? `<label class="dsf"><span>${label}</span><input type="number" step="${key === 'size' && k === 'bubbles' ? 10 : 0.5}" ${at} value="${v}"></label>`
        : kind === 'a' ? `<label class="dsf"><span>${label}</span><select ${at}>${['left', 'center', 'right'].map(a => `<option ${a === v ? 'selected' : ''}>${a}</option>`).join('')}</select></label>`
        : `<label class="dsf wide"><span>${label}</span><input ${at} maxlength="80" value="${esc(v)}"></label>`;
    };
    p.innerHTML = `<div class="dschips">${list.map(x => `<button type="button" class="${x === k ? 'on' : ''} ${S.draft[x].on === false ? 'off' : ''}" data-seg="${x}">${SEG[x]}</button>`).join('')}${txts().map(([x, t], i) => `<button type="button" class="${x === k ? 'on' : ''} ${t.on ? '' : 'off'}" data-seg="${x}">T ${i + 1}</button>`).join('')}${sups().map(([x], i) => `<button type="button" class="${x === k ? 'on' : ''}" data-seg="${x}">☒ ${i + 1}</button>`).join('')}</div><h3>${isSup(k) ? 'Suppress area' : isTxt(k) ? 'Text ' + (+k.slice(4) + 1) : SEG[k]}</h3>
      ${r ? `<div class="dsxy">${[['x', 'Left'], ['y', 'Top'], ['w', 'Width'], ['h', 'Height']].map(([a, l]) => `<label>${l} <input type="number" step="0.5" data-xy="${a}" value="${mm(r[a])}"></label>`).join('')}<span class="muted small">mm</span></div>` : ''}
      ${k === 'tree' && !isToc() ? `<h4>Lines to print</h4>${catalogPath(plan, S.id).map(id => { const a = plan.asm.get(id) || {}; return `<label class="dsl"><span><b>${esc(a.number || id)}</b> ${esc(a.title || '')}</span><input type="checkbox" data-line="${esc(id)}" ${s.hide.includes(id) ? '' : 'checked'}></label>`; }).join('')}<p class="muted small">From the top level down to this drawing. Lines without a tick are not printed${S.one ? ' on this drawing' : ', on any drawing. Choose “Only this drawing” to leave them out only here'}.</p>` : ''}
      ${k === 'watermark' ? markPanel() : ''}
      ${isTxt(k) ? txtPanel(s) : ''}
      ${isTxt(k) ? '' : isSup(k) ? '<p class="muted small">Everything behind this rectangle is not printed, only on this drawing. Drag to move, drag the sides or corners to change the size.</p><button type="button" class="btn" data-supdel title="Delete key">🗑 Delete this area</button>' : F[k].map(field).join('')}
      ${k === 'footer' ? '<p class="muted small">{edition} {page} {product} {date} are filled in when the PDF is made.</p><button type="button" class="btn sm" data-split title="Every part of the footer becomes its own text box: move, resize, turn and change each one">✂ Make text boxes of the footer</button>' : ''}
      ${k === 'table' ? `<h4>Columns</h4><table class="dscols"><tr><th></th><th>Column</th><th>Title</th><th>Width</th><th>Align</th><th></th></tr>${S.draft.columns.map((c, i) => `<tr data-c="${i}"><td><input type="checkbox" data-cf="on" ${c.on ? 'checked' : ''} title="Show this column"></td><td>${COLN[c.id]}</td><td><input data-cf="title" maxlength="80" value="${esc(c.title)}"></td>
        <td>${c.id === 'desc' ? '<span class="muted small" title="Takes the room that is left">rest</span>' : `<input type="number" step="0.5" data-cf="w" value="${mm(c.w)}">`}</td><td><select data-cf="align">${['left', 'center', 'right'].map(a => `<option ${a === c.align ? 'selected' : ''}>${a}</option>`).join('')}</select></td><td class="nowrap"><button type="button" class="btn sm" data-mv="-1" ${i ? '' : 'disabled'} title="More to the left">▲</button><button type="button" class="btn sm" data-mv="1" ${i < S.draft.columns.length - 1 ? '' : 'disabled'} title="More to the right">▼</button></td></tr>`).join('')}</table>
        <p class="muted small">Width in mm. “Photo” and “Revision” are printed only when they are also ticked in Catalog PDF.</p>` : ''}`;
  };
  const onField = (e, done) => {
    const t = e.target, k = S.sel, s = seg(k), val = t.type === 'checkbox' ? t.checked : t.value;
    if (t.type === 'number' && (t.value === '' || !Number.isFinite(+t.value))) { if (done) panel(); return; }
    if (t.dataset.line) return setLine(t.dataset.line, val);
    if (t.type === 'range') t.nextElementSibling.textContent = val + ' %';
    if (t.dataset.f) { const v = t.type === 'number' || t.type === 'range' ? +val : val; if (s[t.dataset.f] === v) { if (done && t.type === 'number') panel(); return; } mark(k + t.dataset.f); s[t.dataset.f] = v; if (isTxt(k) && (t.dataset.f === 'text' || t.dataset.f === 'size')) s.h = Math.max(s.h, Math.min(CD.H - s.y, s.text.split('\n').length * s.size * 1.25 + 4));   // the box grows with its lines
      if (k === 'table' && t.dataset.f === 'size' && base) S.draft.columns.forEach((c, i) => { if (c.id !== 'photo' && base.cols[i]) c.w = base.cols[i] * Math.min(60, Math.max(4, v)) / base.size; }); }   // columns grow with the text
    else if (t.dataset.xy) { const a = t.dataset.xy, r = rect(k), v = +val * MM; if (Math.abs(r[a] - v) < 0.15) { if (done) panel(); return; } mark(k + a); r[a] = Math.max(a === 'w' ? minW(k) : a === 'h' ? minH(k) : 0, Math.min(v, a === 'w' ? CD.W - r.x : a === 'h' ? CD.H - r.y : a === 'x' ? CD.W - r.w : CD.H - r.h)); setRect(k, r); }
    else if (t.dataset.cf) { const i = +t.closest('tr').dataset.c, c = S.draft.columns[i], f = t.dataset.cf, v = f === 'w' ? +val * MM : val; if (f === 'w' ? Math.abs(c.w - v) < 0.15 : c[f] === v) return; mark('col' + i + f); c[f] = v; }
    else return;
    changed(done || t.type === 'checkbox');
  };
  const txtPanel = t => `<label class="dsf wide dsta"><span>Text</span><textarea data-f="text" data-kind="t" rows="3" maxlength="400">${esc(t.text)}</textarea></label>
      <div class="dscodes"><span class="muted small">Insert data:</span>${CD.CODES.map(c => `<button type="button" class="btn sm" data-code="${c}" title="{${c}} is filled in when the PDF is made">${c}</button>`).join('')}</div>
      <label class="dsf"><span>Print</span><input type="checkbox" data-f="on" data-kind="b" ${t.on ? 'checked' : ''}></label>
      <label class="dsf"><span>Text size</span><input type="number" step="0.5" data-f="size" data-kind="n" value="${t.size}"></label>
      <label class="dsf"><span>Colour</span><input type="color" data-f="color" data-kind="c" value="${t.color}"></label>
      <label class="dsf"><span>Bold</span><input type="checkbox" data-f="bold" data-kind="b" ${t.bold ? 'checked' : ''}></label>
      <label class="dsf"><span>Alignment</span><select data-f="align" data-kind="a">${['left', 'center', 'right'].map(a => `<option ${a === t.align ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
      <label class="dsf"><span>Turn (degrees)</span><span class="nowrap"><input type="number" step="15" data-f="rot" data-kind="n" value="${t.rot}"> <button type="button" class="btn sm" data-rot="-90" title="Turn 90° to the left">⟲</button><button type="button" class="btn sm" data-rot="90" title="Turn 90° to the right">⟳</button></span></label>
      <p class="muted small">Several lines: press Enter. Codes in { } are filled in for every page: ${CD.CODES.map(c => `{${c}}`).join(' ')}.</p>
      <button type="button" class="btn sm" data-txtcopy>⧉ Copy</button> <button type="button" class="btn sm" data-txtdel title="Delete key">🗑 Delete this text</button>`;
  const addText = (t = {}) => { mark(); const l = S.draft.texts ||= []; l.push({ on: true, text: 'New text', x: CD.W / 2 - 100, y: CD.H / 2 - 12, w: 200, h: 24, size: 12, color: '#000000', bold: false, align: 'left', rot: 0, ...t }); S.sel = 'txt:' + (l.length - 1); changed(); };
  const delTxt = () => { if (!isTxt(S.sel) || !seg(S.sel)) return; mark(); S.draft.texts.splice(+S.sel.slice(4), 1); S.sel = 'footer'; changed(); };
  const splitFooter = () => {
    const f = S.draft.footer, parts = f.text.split(/\s*·\s*|\s{3,}/).map(x => x.trim()).filter(Boolean); if (!parts.length) return;
    mark(); const w = f.w / parts.length, l = S.draft.texts ||= [];
    parts.forEach((p, i) => l.push({ on: true, text: p, x: f.x + i * w, y: f.y, w, h: Math.max(f.h, f.size * 1.6), size: f.size, color: f.color, bold: false, align: parts.length === 1 ? f.align : i === parts.length - 1 ? 'right' : i ? 'center' : 'left', rot: 0 }));
    f.on = false; S.sel = 'txt:' + (l.length - parts.length); changed(); toast(`${parts.length} text boxes made — the old footer is switched off`);
  };
  const minW = k => isSup(k) ? 3 : 20, minH = k => isSup(k) ? 3 : 8;
  const setLine = (id, on) => { const h = S.draft.tree.hide; if (on !== h.includes(id)) return; mark(); S.draft.tree.hide = on ? h.filter(x => x !== id) : [...h, id]; S.sel = 'tree'; changed(); };
  $('#dsover').addEventListener('change', e => { if (e.target.dataset.line) setLine(e.target.dataset.line, e.target.checked); });
  const delSup = () => { if (!isSup(S.sel) || !seg(S.sel)) return; const i = +S.sel.slice(4); mark(); S.draft.suppress.splice(i, 1); S.sel = 'drawing'; changed(); };
  let base = null;
  const P = $('#dspanel'); P.addEventListener('focusin', e => { if (e.target.dataset.f === 'size') base = { size: S.draft.table.size, cols: S.draft.columns.map(c => c.w) }; }); P.oninput = e => { if (e.target.type !== 'checkbox' && e.target.tagName !== 'SELECT') onField(e, false); }; P.onchange = e => onField(e, true);
  P.onclick = e => {
    const chip = e.target.closest('[data-seg]'), mv = e.target.closest('[data-mv]'); if (e.target.closest('[data-supdel]')) return delSup(); if (e.target.closest('[data-txtdel]')) return delTxt(); if (e.target.closest('[data-split]')) return splitFooter();
    if (e.target.closest('[data-txtcopy]')) { const t = seg(S.sel); return addText({ ...JSON.parse(JSON.stringify(t)), x: Math.min(CD.W - t.w, t.x + 12), y: Math.min(CD.H - t.h, t.y + 12) }); }
    const rb = e.target.closest('[data-rot]'); if (rb && isTxt(S.sel)) { const t = seg(S.sel); mark(); t.rot = ((t.rot + +rb.dataset.rot + 540) % 360) - 180; if (t.rot === -180) t.rot = 180; return changed(); }
    const cb = e.target.closest('[data-code]'); if (cb && isTxt(S.sel)) { const ta = $('#dspanel textarea[data-f=text]'), c = `{${cb.dataset.code}}`, a = ta.selectionStart ?? ta.value.length, b = ta.selectionEnd ?? a; ta.value = ta.value.slice(0, a) + c + ta.value.slice(b); ta.focus(); ta.setSelectionRange(a + c.length, a + c.length); ta.dispatchEvent(new Event('input', { bubbles: true })); return; } if (e.target.closest('[data-wm]')) return markClick(e.target.closest('[data-wm]').dataset.wm); if (chip) return select(chip.dataset.seg);
    if (mv) { const i = +mv.closest('tr').dataset.c, j = i + +mv.dataset.mv, c = S.draft.columns; if (!c[j]) return; mark(); [c[i], c[j]] = [c[j], c[i]]; changed(); }
  };

  /* ---- mouse: move, side = room, corner = bigger with its text ---- */
  const stage = $('#dsstage'), over = $('#dsover'), SCALE = ['size', 'titleSize', 'labelSize', 'headSize', 'textSize', 'row'];
  over.onpointerdown = e => {
    if (tool && !e.button) {   // draw a new suppressed area
      e.preventDefault(); stage.focus({ preventScroll: true }); const b = over.getBoundingClientRect(), at = ev => [Math.min(CD.W, Math.max(0, (ev.clientX - b.left) / b.width * CD.W)), Math.min(CD.H, Math.max(0, (ev.clientY - b.top) / b.height * CD.H))], [x0, y0] = at(e), g = document.createElement('div');
      let r = null; g.className = 'dsnew'; over.append(g); over.setPointerCapture(e.pointerId);
      over.onpointermove = ev => { const [x, y] = at(ev); r = { x: Math.min(x, x0), y: Math.min(y, y0), w: Math.abs(x - x0), h: Math.abs(y - y0) }; place(g, r); };
      over.onpointerup = over.onpointercancel = ev => { over.onpointermove = over.onpointerup = over.onpointercancel = null; g.remove(); if (ev.type === 'pointercancel' || !r || r.w < 4 || r.h < 4) return; mark(); (S.draft.suppress ||= []).push({ ...r, p: S.pg }); tool = false; S.sel = 'sup:' + (S.draft.suppress.length - 1); changed(); };
      return;
    }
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
      } else if (h.length === 2 && k !== 'drawing' && !isSup(k)) {   // corner: everything in the segment grows with it
        const W2 = h[1] === 'e' ? r0.w + dx : r0.w - dx, H2 = h[0] === 's' ? r0.h + dy : r0.h - dy, roomW = h[1] === 'e' ? CD.W - r0.x : r0.x + r0.w, roomH = h[0] === 's' ? CD.H - r0.y : r0.y + r0.h;
        const f = Math.max(0.3, Math.min((W2 * r0.w + H2 * r0.h) / (r0.w * r0.w + r0.h * r0.h), roomW / r0.w, roomH / r0.h));
        r.w = r0.w * f; r.h = r0.h * f; if (h[1] === 'w') r.x = r0.x + r0.w - r.w; if (h[0] === 'n') r.y = r0.y + r0.h - r.h;
        const sk = seg(k), s0 = isTxt(k) ? d0.texts[+k.slice(4)] : d0[k]; for (const q of SCALE) if (q in sk) sk[q] = s0[q] * f; if (k === 'table') S.draft.columns.forEach((c, i) => { c.w = d0.columns[i].w * f; });
      } else {
        const R = r0.x + r0.w, B = r0.y + r0.h;
        if (h.includes('e')) { const a = snap(vs, [R + dx], off); gx = a[1]; r.w = Math.min(CD.W - r.x, Math.max(minW(k), r0.w + dx + a[0])); }
        if (h.includes('w')) { const a = snap(vs, [r0.x + dx], off); gx = a[1]; r.x = Math.min(R - minW(k), Math.max(0, r0.x + dx + a[0])); r.w = R - r.x; }
        if (h.includes('s')) { const a = snap(hs, [B + dy], off); gy = a[1]; r.h = Math.min(CD.H - r.y, Math.max(minH(k), r0.h + dy + a[0])); }
        if (h.includes('n')) { const a = snap(hs, [r0.y + dy], off); gy = a[1]; r.y = Math.min(B - minH(k), Math.max(0, r0.y + dy + a[0])); r.h = B - r.y; }
      }
      setRect(k, r); guide(gx, gy); S.dirty = true; boxes(); paint();
    };
    over.onpointerup = over.onpointercancel = () => { over.onpointermove = over.onpointerup = over.onpointercancel = null; $$('.dsg', over).forEach(g => g.remove()); if (moved) changed(); };
  };
  const undo = () => { const u = S.undo.pop(); if (!u) return; S.draft = JSON.parse(u); lastKey = ''; changed(); };
  stage.onkeydown = e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); return undo(); }
    if (e.key === 'Escape' && tool) { tool = false; return boxes(); }
    if ((e.key === 'Delete' || e.key === 'Backspace') && isSup(S.sel)) { e.preventDefault(); return delSup(); }
    if ((e.key === 'Delete' || e.key === 'Backspace') && isTxt(S.sel)) { e.preventDefault(); return delTxt(); }
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], k = S.sel; if (!d || k === 'bubbles' || !seg(k) || seg(k).on === false) return; e.preventDefault();
    const r = rect(k), n = e.shiftKey ? 10 : 1; mark('key' + k); r.x = Math.min(CD.W - r.w, Math.max(0, r.x + d[0] * n)); r.y = Math.min(CD.H - r.h, Math.max(0, r.y + d[1] * n)); setRect(k, r); changed();
  };

  /* ---- files, save, page shown ---- */
  const importFile = async f => {
    if (!f) return; let j = null; try { if (f.size < 1e6) j = JSON.parse(await f.text()); } catch { }
    if (j?.type !== 'catalog-design' || !j.design || typeof j.design !== 'object') return toast('This is not a design file of the Catalog Designer');
    mark(); S.draft = clean(j.design); changed(); toast(`“${S.draft.name}” opened — press ${S.one ? 'Save drawing design to use it for this drawing' : 'Save design to use it for printing'}`);
  };
  const card = $('#view .card'); card.ondragover = e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); }; card.ondrop = e => { if (e.dataTransfer?.files.length) { e.preventDefault(); importFile(e.dataTransfer.files[0]); } };
  $('#dsf').onchange = e => { const f = e.target.files[0]; importFile(f).finally(() => { e.target.value = ''; }); };
  $('#dsname').oninput = e => { mark('name'); S.draft.name = e.target.value.slice(0, 80); S.dirty = true; bar(); };
  card.onclick = async e => {
    const c = e.target.closest('[data-ds]')?.dataset.ds; if (!c) return;
    if (c === 'undo') undo();
    if (c === 'addtxt') { if (isToc()) return toast('Text boxes are printed on the drawing pages: choose a drawing page'); addText(); setTimeout(() => { const ta = $('#dspanel textarea'); ta?.focus(); ta?.select(); }, 0); }
    if ((c === 'errn' || c === 'errp') && errs.length) errGo(S.errOpen ? S.errAt + (c === 'errn' ? 1 : -1) : S.errAt);
    if (c === 'import') $('#dsf').click();
    if (c === 'std') { mark(); S.draft = CD.std(); changed(); toast('Standard design — press Save design to use it, or Undo'); }
    if (c === 'all' || c === 'one') mode(c === 'one');
    if (c === 'sup') { if (tool) { tool = false; return boxes(); } if (!S.one) { mode(true); toast('Suppressed areas belong to this drawing only'); } tool = true; boxes(); stage.focus({ preventScroll: true }); }
    if (c === 'pgm' || c === 'pgp') { S.pg = Math.min(pagesN - 1, Math.max(0, S.pg + (c === 'pgp' ? 1 : -1))); drawTop = null; panel(); boxes(); paint(); }
    if (c === 'resetone') {
      const id = S.id, a = plan.asm.get(id); if (!id || !confirm(`Reset the design of ${a?.number || id}${a?.title ? ' — ' + a.title : ''}? Its own design and its suppressed areas are removed; it follows the common design again.`)) return;
      try {
        if (designs()[id]) plan.cfg.designs = (await api('/api/admin/drawing-design', { body: { id, design: null } })).designs;
        const o = own(id); o.undo.push(JSON.stringify(o.draft)); o.draft = CD.clean(common(), { own: true }); o.dirty = false; if (!$('#dsr')) return; mode(true); toast('Drawing design reset — Undo brings it back');
      } catch (er) { toast(er.message); }
    }
    if (c === 'saveone') {
      const id = S.id; if (!id) return;
      if (!S.one) {   // changed in the common design, but meant for this drawing only
        if (!S.all.dirty) { mode(true); return toast('Now you change only this drawing'); }
        const d = CD.diff(common(), S.all.draft), o = own(id); if (d) { o.undo.push(JSON.stringify(o.draft)); o.draft = CD.merge(o.draft, d); o.dirty = true; }
        const back = common(); if (!plan.cfg.design) back.name = 'Standard'; S.all = { draft: back, dirty: false, undo: [] }; mode(true);
      }
      const o = own(id), sent = JSON.stringify(o.draft), d = CD.diff(common(), o.draft);
      try { const r = await api('/api/admin/drawing-design', { body: { id, design: d } }); plan.cfg.designs = r.designs; if (JSON.stringify(o.draft) === sent) o.dirty = false; if (!$('#dsr')) return; bar(); toast(d ? 'Drawing design saved — only this drawing uses it' : 'Saved — this drawing looks like all others'); } catch (er) { toast(er.message); }
    }
    if (c === 'file') {
      const d = clean(S.draft), a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ type: 'catalog-design', version: 1, savedAt: new Date().toISOString(), design: d }, null, 2)], { type: 'application/json' }));
      a.download = `catalog-design_${d.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'design'}.json`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); toast(`Design file saved: ${a.download}`);
    }
    if (c === 'save') try {
      const A = S.all, was = common(), sent = JSON.stringify(A.draft), r = await api('/api/admin/catalog-design', { body: { design: A.draft } }); plan.cfg.design = r.design; if (JSON.stringify(A.draft) === sent) { A.dirty = false; A.draft = CD.clean(r.design); }
      for (const id in S.owns) { const o = S.owns[id]; if (!o.dirty) delete S.owns[id]; else { o.draft = CD.merge(common(), CD.diff(was, o.draft)); o.undo = []; } }   // what a drawing did not change follows the common design
      PDF_OWN = new Map(Object.entries(designs()).map(([id, d]) => [id, CD.merge(common(), d)])); bar(); toast('Design saved — Catalog PDF uses it now'); } catch (er) { toast(er.message); }
  };
  /* ---- list of pages with a search field ---- */
  const plainText = t => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ø/g, 'o').replace(/æ/g, 'ae');
  const pop = $('#dsrpop'), find = $('#dsrq'); let at = 0, hits = [];
  function rowList() {
    const o = opts().find(x => x.key === S.row); if (o) $('#dsr').innerHTML = `<b>${pageNo(o)}</b><span>${esc([o.number, o.title].filter(Boolean).join(' — '))}</span><i>${marks(o)}</i>`;
    if (!pop.hidden) listRows(false);
  }
  function listRows(first = true) {
    const all = opts(), w = plainText(find.value).split(/\s+/).filter(Boolean); hits = all.filter(o => { const t = plainText(`${pageNo(o)} ${o.number} ${o.title}`); return w.every(x => t.includes(x)); });
    if (first) at = w.length ? 0 : Math.max(0, hits.findIndex(o => o.key === S.row)); at = Math.min(at, Math.max(0, hits.length - 1));
    $('#dsrl').innerHTML = hits.map((o, i) => `<div role="option" data-o="${i}" class="${i === at ? 'at' : ''} ${o.key === S.row ? 'cur' : ''}"><b>${pageNo(o)}</b><span>${o.number ? `<small>${esc(o.number)}</small> ` : ''}${esc(o.title)}</span><i>${marks(o)}</i></div>`).join('') || '<p class="muted small">No page found</p>';
    $('#dsrn').textContent = `${w.length ? `${hits.length} of ${all.length}` : all.length} pages · ticked in Catalog PDF`; $('#dsrl .at')?.scrollIntoView({ block: 'nearest' });
  }
  const openList = on => { pop.hidden = !on; $('#dsr').setAttribute('aria-expanded', on); if (on) { find.value = ''; listRows(); find.focus(); } };
  const choose = o => { openList(false); $('#dsr').focus(); if (!o || o.key === S.row) return; S.row = o.key; S.pg = 0; S.errAt = 0; tool = false; ownFirst(); lastKey = ''; show(); };
  $('#dsr').onclick = () => openList(pop.hidden); find.oninput = () => listRows();
  find.onkeydown = e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = Math.max(0, Math.min(hits.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1))); listRows(false); }
    else if (e.key === 'Enter') { e.preventDefault(); if (hits[at]) choose(hits[at]); } else if (e.key === 'Escape') { e.preventDefault(); openList(false); $('#dsr').focus(); }
  };
  $('#dsrl').onclick = e => { const x = e.target.closest('[data-o]'); if (x) choose(hits[+x.dataset.o]); };
  const away = e => { if (!pop.isConnected) return document.removeEventListener('pointerdown', away); if (!pop.hidden && !e.target.closest('.dspick')) openList(false); }; document.addEventListener('pointerdown', away);
  const mode = one => { if (one && !S.id) return; tool = false; S.one = one; if (one) own(S.id); lastKey = ''; show(); };
  const show = () => { if (!segs().includes(S.sel) && !(isSup(S.sel) && S.one && seg(S.sel)) && !(isTxt(S.sel) && seg(S.sel) && !isToc()) && !(S.sel === 'bubbles' && !isToc())) S.sel = isToc() ? 'toc' : 'table'; drawTop = null; bar(); boxes(); panel(); paint(); };
  $('#dsm').onchange = async e => { S.mid = e.target.value; plan = await catalogPlan(S.mid); style = PDF_STYLE; if (!$('#dsr')) return; S.row = ''; S.pg = 0; S.errAt = 0; flags.clear(); tool = false; pickRow(); ownFirst(); rowList(); show(); };
  $('#dsph').onchange = e => { S.photos = e.target.checked; paint(); }; $('#dsrv').onchange = e => { S.revs = e.target.checked; paint(); };
  rowList(); show();
}
