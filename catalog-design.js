/* =========================================================
   Design of the printed spare parts list (landscape pages): places, sizes, colours and text sizes.
   Used by the PDF, by the page "Catalog Designer" and by both backends (which only store checked values).
   Places are in points on a landscape A4 page (841.89 × 595.28), measured from the top left corner.
   ========================================================= */
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.CatalogDesign = make(); })(typeof self !== 'undefined' ? self : this, () => {
  'use strict';
  const W = 841.89, H = 595.28;
  const STD = {
    name: 'Standard',
    tree: { on: true, x: 24, y: 30, w: 300, h: 245, size: 8, row: 17.5, color: '#333338', bold: true, see: true, hide: [] },
    drawing: { on: true, under: true, x: 24, y: 285, w: 423, h: 286.28 },
    watermark: { on: false, auto: true, gray: true, strength: 12, x: 24, y: 285, w: 423, h: 286.28 },   // picture behind the drawing (the picture itself: settings.watermark); auto = as big as the drawing, strength in %
    band: { on: true, x: 463, y: 16, w: 378.89, h: 48, bg: '#e3272b', color: '#ffffff', size: 16, label: 'SPARE PARTS LIST', labelColor: '#ffffff', labelSize: 10 },
    heading: { on: true, x: 477, y: 82, w: 336.89, h: 38, size: 17, color: '#000000', titleSize: 8.5, titleColor: '#66666b' },
    table: { on: true, x: 477, y: 128, w: 336.89, h: 431, size: 8, row: 18, color: '#000000', headSize: 7.5, headBg: '#edf0f2', headColor: '#000000', line: '#dee0e6', zebraOn: false, zebra: '#f7f8fa', see: '#e3272b', more: true },
    footer: { on: true, x: 620, y: 571.8, w: 193.89, h: 14, size: 7, color: '#8c9199', text: 'Edition {edition}   ·   Page {page}', align: 'right' },
    toc: { x: 36, y: 62, w: 769.89, h: 456, title: 'Contents', size: 18, color: '#000000', row: 16, textSize: 9.5 },
    bubbles: { part: '#ffde57', partRing: '#c98a05', sub: '#87f0ab', subRing: '#17a34a', size: 100, partOn: true, partRingOn: true, subOn: true, subRingOn: true },
    columns: [
      { id: 'item', on: true, w: 26, title: 'ITEM', align: 'left' }, { id: 'photo', on: true, w: 28, title: 'PHOTO', align: 'center' }, { id: 'qty', on: true, w: 24, title: 'QTY', align: 'center' },
      { id: 'pn', on: true, w: 60, title: 'PART NUMBER', align: 'left' }, { id: 'rev', on: true, w: 26, title: 'REV.', align: 'left' }, { id: 'desc', on: true, w: 130, title: 'DESCRIPTION', align: 'left' }, { id: 'see', on: true, w: 34, title: 'SEE PAGE', align: 'right' }],
  };
  // limits of the numbers that are not places
  const LIM = { size: [4, 60], titleSize: [4, 40], labelSize: [4, 40], headSize: [4, 30], textSize: [4, 30], row: [8, 120], strength: [2, 60] };
  const copy = v => JSON.parse(JSON.stringify(v)), num = (v, lo, hi, d) => v !== null && v !== '' && Number.isFinite(+v) ? Math.round(Math.min(hi, Math.max(lo, +v)) * 100) / 100 : d;
  const str = (v, d) => typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').slice(0, 80) : d, align = (v, d) => ['left', 'center', 'right'].includes(v) ? v : d;

  /* anything (a file, a request) → a complete design; unknown things are ignored, wrong values become the standard value */
  function clean(d, { own = false, raw = false } = {}) {   // own: the design of one drawing (with suppressed areas) · raw: single values, not yet a complete page
    const o = copy(STD); o.texts = texts(d?.texts); if (own) o.suppress = areas(d?.suppress); if (!d || typeof d !== 'object') return o;
    o.name = str(d.name, '').trim() || 'My design';
    for (const [sec, std] of Object.entries(STD)) {
      const s = d[sec]; if (sec === 'name' || sec === 'columns' || !s || typeof s !== 'object') continue;
      for (const [k, v] of Object.entries(std)) {
        if (Array.isArray(v)) o[sec][k] = [...new Set((Array.isArray(s[k]) ? s[k] : []).filter(x => typeof x === 'string' && /^[\w.-]{1,80}$/.test(x)))].slice(0, 500);   // lines of the structure that are not printed (assembly ids)
        else if (typeof v === 'boolean') o[sec][k] = typeof s[k] === 'boolean' ? s[k] : v;
        else if (k === 'align') o[sec][k] = align(s[k], v);
        else if (typeof v === 'string') o[sec][k] = v[0] === '#' ? (/^#[0-9a-f]{6}$/i.test(s[k]) ? s[k].toLowerCase() : v) : str(s[k], v);
        else if (sec === 'bubbles') o[sec][k] = num(s[k], 40, 300, v);
        else if (LIM[k]) o[sec][k] = num(s[k], ...LIM[k], v);
        else o[sec][k] = num(s[k], k === 'w' ? 20 : k === 'h' ? 8 : 0, k === 'x' || k === 'w' ? W : H, v);
      }
      if ('x' in std && !raw) { o[sec].x = Math.min(o[sec].x, num(W - o[sec].w, 0, W, 0)); o[sec].y = Math.min(o[sec].y, num(H - o[sec].h, 0, H, 0)); }   // always on the page
    }
    if (Array.isArray(d.columns)) {
      const out = [];
      for (const c of d.columns) { const std = STD.columns.find(x => x.id === c?.id); if (!std || out.some(x => x.id === std.id)) continue; out.push({ id: std.id, on: c.on !== false, w: num(c.w, 10, 500, std.w), title: str(c.title, std.title), align: align(c.align, std.align) }); }
      for (const std of STD.columns) if (!out.some(x => x.id === std.id)) out.push(copy(std));
      o.columns = out;
    }
    return o;
  }
  /* suppressed areas: nothing is printed there; p = which page of the drawing (0 = first) */
  function areas(l) {
    return (Array.isArray(l) ? l : []).slice(0, 60).filter(a => a && typeof a === 'object').map(a => { const w = num(a.w, 3, W, 60), h = num(a.h, 3, H, 40); return { x: num(Math.min(+a.x || 0, W - w), 0, W, 0), y: num(Math.min(+a.y || 0, H - h), 0, H, 0), w, h, p: Math.min(99, Math.max(0, Math.round(+a.p) || 0)) }; });
  }
  /* own text boxes: free text and data codes like {page}; place = the box before it is turned, rot = degrees clockwise around its middle */
  function texts(l) {
    return (Array.isArray(l) ? l : []).slice(0, 40).filter(t => t && typeof t === 'object').map(t => { const w = num(t.w, 10, W, 160), h = num(t.h, 6, H, 20); return {
      on: t.on !== false, text: typeof t.text === 'string' ? t.text.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').slice(0, 400) : 'Text',
      x: num(Math.min(+t.x || 0, W - w), 0, W, 0), y: num(Math.min(+t.y || 0, H - h), 0, H, 0), w, h, size: num(t.size, 4, 60, 10), color: /^#[0-9a-f]{6}$/i.test(t.color) ? t.color.toLowerCase() : '#000000', bold: !!t.bold, align: align(t.align, 'left'), rot: num(t.rot, -360, 360, 0) }; });
  }
  /* the design of one drawing is stored as its differences from the common design: what was not changed follows the common design */
  const same = (a, b) => typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 0.02 : JSON.stringify(a) === JSON.stringify(b);
  function diff(base, full) {
    const o = {};
    for (const [sec, std] of Object.entries(STD)) {
      if (sec === 'name') continue; if (sec === 'columns') { if (!same(base.columns, full.columns)) o.columns = copy(full.columns); continue; }
      for (const k of Object.keys(std)) if (!same(base[sec][k], full[sec][k])) (o[sec] ||= {})[k] = full[sec][k];
    }
    if (full.suppress?.length) o.suppress = copy(full.suppress);
    if (!same(base.texts || [], full.texts || [])) o.texts = copy(full.texts || []);
    return Object.keys(o).length ? o : null;
  }
  function merge(base, d) {
    const o = copy(base); for (const [sec, v] of Object.entries(d || {})) o[sec] = Array.isArray(v) ? copy(v) : { ...o[sec], ...v };
    return clean(o, { own: true });
  }
  function cleanDiff(d) {   // a request → checked differences (null = none)
    if (!d || typeof d !== 'object') return null; const c = clean(d, { own: true, raw: true }), o = {};
    for (const [sec, std] of Object.entries(STD)) {
      if (sec === 'name') continue; if (sec === 'columns') { if (Array.isArray(d.columns)) o.columns = c.columns; continue; }
      if (d[sec] && typeof d[sec] === 'object') for (const k of Object.keys(std)) if (k in d[sec]) (o[sec] ||= {})[k] = c[sec][k];
    }
    if (c.suppress.length) o.suppress = c.suppress; if (Array.isArray(d.texts)) o.texts = c.texts;
    return Object.keys(o).length ? o : null;
  }
  const headH = D => D.table.headSize + 9.5;
  const rows = D => D.table.on ? Math.max(1, Math.floor((D.table.h - headH(D)) / D.table.row + 1e-6)) : Infinity;
  const tocRows = D => Math.max(1, Math.floor((D.toc.h - 67) / D.toc.row + 1e-6));
  /* columns with their places; the description gets the room that is left */
  function columns(D, { photos = true, revisions = true } = {}) {
    const list = D.columns.filter(c => c.on && (c.id !== 'photo' || photos) && (c.id !== 'rev' || revisions)).map(c => ({ ...c })), flex = list.find(c => c.id === 'desc') || list.at(-1);
    const fixed = list.reduce((t, c) => t + (c === flex ? 0 : c.w), 0), min = Math.min(40, D.table.w / 4), k = fixed > D.table.w - min ? (D.table.w - min) / fixed : 1;
    let x = D.table.x;
    list.forEach((c, i) => {
      c.w = c === flex ? D.table.w - fixed * k : c.w * k; c.x = x; x += c.w;
      const L = c.x + (i ? 2 : 4), R = c.x + c.w - 4; c.tx = c.align === 'left' ? L : c.align === 'right' ? R : c.x + c.w / 2; c.max = Math.max(4, R - L + (c === flex ? 4 : 2));
    });
    return list;
  }
  const rgb = hex => [1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) / 255 * 1000) / 1000).join(' ');
  /* crop of a drawing: red rectangle {x, y, w, h} (0…1 of the drawing the right way up), frame in mm (the long side of the drawing = A4, 297 mm)
     and the title block / tables that are left white */
  function cropClean(c) {
    if (!c || typeof c !== 'object') return null; const f = v => +Math.min(1, Math.max(0, +v || 0)).toFixed(4), box = r => { const x = f(r?.x), y = f(r?.y); return { x, y, w: +Math.min(1 - x, f(r?.w)).toFixed(4), h: +Math.min(1 - y, f(r?.h)).toFixed(4) }; };
    const r = box(c); if (r.w < 0.02 || r.h < 0.02) return null;
    return { on: !!c.on, ...r, mm: Math.min(100, Math.max(0, Math.round((+c.mm || 0) * 10) / 10)), clean: c.clean !== false, hide: (Array.isArray(c.hide) ? c.hide : []).slice(0, 20).map(box).filter(b => b.w && b.h) };
  }
  /* blue rectangle = the page: red + frame on all sides (can go past the paper, that is white) */
  function cropPage(c, w, h) { const L = Math.max(w, h) / 297 * c.mm, X = L / w, Y = L / h; return { x: c.x - X, y: c.y - Y, w: c.w + 2 * X, h: c.h + 2 * Y }; }
  return { W, H, cropClean, cropPage, std: () => clean(null), clean, CODES: ['edition', 'page', 'pages', 'product', 'number', 'title', 'rev', 'date'], diff, merge, cleanDiff, columns, rows, tocRows, headH, rgb };
});
