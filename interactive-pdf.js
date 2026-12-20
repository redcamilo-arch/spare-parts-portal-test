/* =========================================================
   INTERACTIVE PDF: which links the catalogue PDF gets, and the ORDER LIST at the end
   (a tick box beside every part → the part is written on the order list pages; there it can be
   changed, moved, removed and printed). The PDF fields work with JavaScript in Adobe Acrobat Reader;
   browsers show the fields, but run little or none of the JavaScript.
   The same module is used by the server (clean) and the browser (pages + scripts).
   ========================================================= */
(function (root, make) { const m = make(); if (typeof module === 'object' && module.exports) module.exports = m; else root.InteractivePdf = m; })(this, () => {
  const LINKS = {
    tree: ['Structure lines', 'The lines of the structure (top left) lead to their page'],
    partno: ['Part numbers', 'Part number → its bubble on the drawing, or the page of the sub-assembly'],
    bubbles: ['Bubbles on the drawing', 'Bubble → its line in the parts list, or the page of the sub-assembly'],
    bom: ['Parts list pages', 'Sub-assemblies on the separate parts list pages lead to their page'],
    contents: ['Contents', 'The lines of the contents lead to their page'],
    more: ['Arrow under the list', 'The small arrow leads to the next page of the list'],
  };
  const FIELDS = { customer: 'Customer', machine: 'Machine / serial no.', date: 'Date', order: 'Order no.', contact: 'Contact / phone' };
  const BTNS = { update: 'Update list', clear: 'Clear all', print: 'Print list', back: '< Catalogue' };
  const STD = {
    links: Object.fromEntries(Object.keys(LINKS).map(k => [k, true])),
    order: {
      ticks: true, button: true, buttonText: 'Order list »', count: true, countText: '{n} parts in the order list',
      pages: 2, title: 'ORDER LIST', sub: '{product} · spare parts · page {page} of {pages}', titleSize: 20, color: '#e3272b', rowH: 19,
      fields: Object.fromEntries(Object.entries(FIELDS).map(([k, l], i) => [k, { on: i < 3, label: l }])),
      cols: { pn: 'Part number', desc: 'Description', qty: 'Qty', note: 'Note', noteOn: true },
      arrows: true, btn: Object.fromEntries(Object.entries(BTNS).map(([k, l]) => [k, { on: true, label: l }])),
      hint: 'Tick the box next to a part in the catalogue to add it, untick to remove it. Change quantities here. Arrows reorder, X removes.',
      full: 'The order list is full ({n} lines).', ask: 'Remove all parts from the order list?',
    },
  };
  const copy = o => JSON.parse(JSON.stringify(o));
  const txt = (v, d, n = 160) => typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').slice(0, n) : d;
  const num = (v, lo, hi, d) => Number.isFinite(+v) && v !== '' && v !== null ? Math.min(hi, Math.max(lo, +v)) : d;
  function clean(c) {
    const o = copy(STD); if (!c || typeof c !== 'object') return o;
    for (const k in o.links) if (typeof c.links?.[k] === 'boolean') o.links[k] = c.links[k];
    const q = c.order || {}, O = o.order;
    for (const k of ['ticks', 'button', 'count', 'arrows']) if (typeof q[k] === 'boolean') O[k] = q[k];
    for (const k of ['buttonText', 'countText', 'title', 'sub', 'full', 'ask']) O[k] = txt(q[k], O[k]);
    O.hint = txt(q.hint, O.hint, 400); O.pages = Math.round(num(q.pages, 1, 6, O.pages)); O.titleSize = num(q.titleSize, 8, 40, O.titleSize); O.rowH = num(q.rowH, 14, 30, O.rowH);
    if (/^#[0-9a-f]{6}$/i.test(q.color)) O.color = q.color.toLowerCase();
    for (const k in O.fields) { const f = q.fields?.[k]; if (typeof f?.on === 'boolean') O.fields[k].on = f.on; O.fields[k].label = txt(f?.label, O.fields[k].label, 60); }
    for (const k of ['pn', 'desc', 'qty', 'note']) O.cols[k] = txt(q.cols?.[k], O.cols[k], 40); if (typeof q.cols?.noteOn === 'boolean') O.cols.noteOn = q.cols.noteOn;
    for (const k in O.btn) { const b = q.btn?.[k]; if (typeof b?.on === 'boolean') O.btn[k].on = b.on; O.btn[k].label = txt(b?.label, O.btn[k].label, 40); }
    return o;
  }

  /* ---- the order list pages (portrait A4). ctx: { PdfPage, textW, rgb, product, edition, at (0-based index of the first order page) } ---- */
  const PW = 595.28, PH = 841.89, LM = 40, RM = PW - 40;
  function layout(O) {   // rows of each page
    const top1 = Object.values(O.fields).some(f => f.on) ? PH - 150 : PH - 106, topN = PH - 106, bottom = 58;
    return [...Array(O.pages)].map((_, p) => Math.max(1, Math.floor(((p ? topN : top1) - bottom) / O.rowH)));
  }
  function rows(O) { return layout(O).reduce((a, b) => a + b, 0); }
  function orderPages(cfg, ctx) {
    const O = cfg.order, { PdfPage, textW, rgb } = ctx, per = layout(O), ink = '0.1 0.1 0.12', grey = '0.45 0.47 0.5', line = '0.8 0.81 0.83', acc = rgb(O.color), out = [];
    const fill = (s, p) => s.replace(/\{product\}/g, ctx.product).replace(/\{edition\}/g, ctx.edition).replace(/\{page\}/g, p + 1).replace(/\{pages\}/g, O.pages);
    const btns = Object.entries(O.btn).filter(([, b]) => b.on);
    let n = 0;
    per.forEach((count, p) => {
      const pg = new PdfPage(PW, PH); pg.fields = [];
      pg.text(LM, PH - 62, fill(O.title, p), { size: O.titleSize, bold: true, color: ink, maxW: 300 });
      pg.text(LM, PH - 76, fill(O.sub, p), { size: 8, color: grey, maxW: 300 });
      let bx = RM; for (const [k, b] of [...btns].reverse()) {   // buttons, right to left
        const w = Math.max(48, textW(b.label, 7.5, false) + 18); bx -= w;
        pg.rect(bx, PH - 74, w, 18, '0.25 0.25 0.27'); pg.rect(bx + 0.6, PH - 73.4, w - 1.2, 16.8, '1 1 1');
        pg.text(bx + w / 2, PH - 68, b.label, { size: 7.5, color: ink, align: 'center' });
        pg.fields.push({ type: 'push', name: 'btn_' + k + '_' + p, r: [bx, PH - 74, bx + w, PH - 56], js: k }); bx -= 6;
      }
      pg.line(LM, PH - 84, RM, PH - 84, ink, 1);
      let top = PH - 106;
      const fl = Object.entries(O.fields).filter(([, f]) => f.on);
      if (!p && fl.length) {   // customer, machine … (first page only)
        const gap = 14, w = (RM - LM - gap * (fl.length - 1)) / fl.length;
        fl.forEach(([k, f], i) => { const x = LM + i * (w + gap); pg.text(x, PH - 106, f.label, { size: 6.5, color: grey, maxW: w }); pg.line(x, PH - 128, x + w, PH - 128, '0.2 0.2 0.2', 0.6); pg.fields.push({ type: 'text', name: 'info_' + k, r: [x, PH - 127, x + w, PH - 113], size: 9 }); });
        top = PH - 150;
      }
      const C = O.cols, xs = { no: LM, pn: LM + 18, desc: LM + 100, qty: C.noteOn ? 370 : 440, note: 406, end: O.arrows ? 510 : RM };
      pg.text(xs.no, top + 4, '#', { size: 7.5, bold: true, color: ink }); pg.text(xs.pn, top + 4, C.pn, { size: 7.5, bold: true, color: ink });
      pg.text(xs.desc, top + 4, C.desc, { size: 7.5, bold: true, color: ink }); pg.text(xs.qty, top + 4, C.qty, { size: 7.5, bold: true, color: ink });
      if (C.noteOn) pg.text(xs.note, top + 4, C.note, { size: 7.5, bold: true, color: ink });
      pg.line(LM, top, RM, top, ink, 0.8);
      for (let k = 0; k < count; k++) {
        const i = ++n, y = top - (k + 1) * O.rowH, fy = y + (O.rowH - 15) / 2;
        pg.text(xs.no, y + O.rowH / 2 - 2.5, String(i), { size: 7, color: grey });
        pg.fields.push({ type: 'text', name: 'l_pn_' + i, r: [xs.pn, fy, xs.desc - 4, fy + 15], size: 8.5 });
        pg.fields.push({ type: 'text', name: 'l_desc_' + i, r: [xs.desc, fy, xs.qty - 4, fy + 15], size: 8.5 });
        pg.fields.push({ type: 'text', name: 'l_qty_' + i, r: [xs.qty, fy, (C.noteOn ? xs.note : xs.end) - 4, fy + 15], size: 8.5, q: 1 });
        if (C.noteOn) pg.fields.push({ type: 'text', name: 'l_note_' + i, r: [xs.note, fy, xs.end - 4, fy + 15], size: 8.5 });
        if (O.arrows) ['up', 'down', 'del'].forEach((a, j) => {
          const x = 514 + j * 14, cy = y + O.rowH / 2, s = 2.6;
          pg.rect(x, cy - 6, 12, 12, '0.8 0.81 0.83'); pg.rect(x + 0.5, cy - 5.5, 11, 11, '1 1 1');
          if (a === 'up') pg.poly([[x + 6 - s, cy - s * 0.7], [x + 6 + s, cy - s * 0.7], [x + 6, cy + s * 0.9]], '0.45 0.47 0.5');
          else if (a === 'down') pg.poly([[x + 6 - s, cy + s * 0.7], [x + 6 + s, cy + s * 0.7], [x + 6, cy - s * 0.9]], '0.45 0.47 0.5');
          else { pg.line(x + 6 - s, cy - s, x + 6 + s, cy + s, acc, 1); pg.line(x + 6 - s, cy + s, x + 6 + s, cy - s, acc, 1); }
          pg.fields.push({ type: 'push', name: `row_${i}_${j}`, r: [x, cy - 6, x + 12, cy + 6], js: 'row' });
        });
        pg.line(LM, y, RM, y, line, 0.5);
      }
      if (O.hint) pg.text(LM, top - count * O.rowH - 12, O.hint, { size: 6.5, color: grey, maxW: RM - LM });
      out.push(pg);
    });
    return out;
  }

  /* ---- the JavaScript of the fields (Acrobat). parts: [[part number, description], …] ---- */
  function scripts(cfg, { parts, first, last, back }) {
    const O = cfg.order, M = rows(O), S = JSON.stringify;
    const lib = `var d=this,M=${M},P=${S(parts)},NOTE=${O.cols.noteOn ? 1 : 0};
function g(n){return d.getField(n);}
function v(n){var f=g(n);if(!f)return "";var y=f.value;if(y===null||y===undefined)return "";y=String(y).replace(/^\\s+|\\s+$/g,"");return y;}
function line(j){return [v("l_pn_"+j),v("l_desc_"+j),v("l_qty_"+j),NOTE?v("l_note_"+j):""];}
function rd(){var r=[];for(var i=1;i<=M;i++){var x=line(i);if(x[0])r.push(x);}return r;}
function put(j,x){g("l_pn_"+j).value=x?x[0]:"";g("l_desc_"+j).value=x?x[1]:"";g("l_qty_"+j).value=x?(x[2]||"1"):"";if(NOTE)g("l_note_"+j).value=x?x[3]:"";}
function cnt(n){var c=g("orderCount");if(c)c.value=n?${S(O.countText)}.replace("{n}",n).replace(n==1?/\\bparts\\b/:/^$/,"part"):"";}
function wr(r){for(var j=1;j<=M;j++)put(j,r[j-1]);cnt(r.length);}
function sync(r){for(var i=0;i<P.length;i++){var f=g("sel_"+i);if(!f)continue;var on=false;for(var k=0;k<r.length;k++)if(r[k][0]==P[i][0]){on=true;break;}f.value=on?"Yes":"Off";}}
function find(r,p){for(var k=0;k<r.length;k++)if(r[k][0]==p)return k;return -1;}
`;
    return {
      check: lib + `var i=+event.target.name.substring(4),p=P[i],r=rd(),k=find(r,p[0]);
if(event.target.value!="Off"){if(k<0){if(r.length>=M){app.alert(${S(O.full)}.replace("{n}",M));event.target.value="Off";}else r.push([p[0],p[1],"1",""]);}}
else if(k>=0)r.splice(k,1);
wr(r);sync(r);`,
      row: lib + `var a=event.target.name.split("_"),i=+a[1],t=+a[2];
if(t==2){var r=[];for(var j=1;j<=M;j++){var x=line(j);if(j!=i&&x[0])r.push(x);}wr(r);sync(r);}
else{var o=t==0?i-1:i+1;if(o>=1&&o<=M){var x=line(i),y=line(o);put(i,y[0]?y:null);put(o,x[0]?x:null);}}`,
      update: lib + `var r=rd();for(var k=0;k<r.length;k++)if(!r[k][1])for(var i=0;i<P.length;i++)if(P[i][0]==r[k][0]){r[k][1]=P[i][1];break;}
wr(r);sync(r);`,
      clear: lib + `if(app.alert(${S(O.ask)},2,2)==4){wr([]);sync([]);}`,
      print: `this.print({bUI:true,nStart:${first},nEnd:${last}});`,
      back: `this.pageNum=${back};`,
      go: `this.pageNum=${first};`,
    };
  }
  return { STD: () => copy(STD), clean, LINKS, FIELDS, BTNS, rows, layout, orderPages, scripts };
});

/* ---- the page "Interactive PDF" (Administration) ---- */
async function adminInteractivePdf(head) {
  const m = CATALOG.find(x => x.overviewId) || CATALOG[0], base = await api('/api/catalog-pdf/' + m.id);
  let cfg = InteractivePdf.clean(base.interactivePdf), saved = JSON.stringify(cfg), job = 0;
  const get = p => p.split('.').reduce((o, k) => o?.[k], cfg), set = (p, v) => { const k = p.split('.'), last = k.pop(); k.reduce((o, x) => o[x], cfg)[last] = v; };
  const chk = (p, label, tip = '') => `<label class="ipck" title="${esc(tip)}"><input type="checkbox" data-k="${p}" ${get(p) ? 'checked' : ''}> ${label}</label>`;
  const inp = (p, label, w = 220, tip = '') => `<label class="ipin" title="${esc(tip)}"><span>${label}</span><input data-k="${p}" value="${esc(get(p))}" style="width:${w}px"></label>`;
  const nmb = (p, label, step, tip = '') => `<label class="ipin" title="${esc(tip)}"><span>${label}</span><input type="number" step="${step}" data-k="${p}" data-n value="${get(p)}" style="width:70px"></label>`;
  const O = () => cfg.order, I = InteractivePdf;
  const form = () => `
    <section><h3>Links in the PDF</h3><p class="muted small">Only when <b>Interactive</b> is ticked in Catalog PDF.</p>${Object.entries(I.LINKS).map(([k, [l, t]]) => chk('links.' + k, l, t)).join('')}</section>
    <section><h3>On the catalogue pages</h3><p class="muted small">Only when <b>Order list</b> is ticked in Catalog PDF.</p>
      ${chk('order.ticks', 'Tick box beside every part', 'Ticked → the part is written on the order list')}
      <div class="iprow">${chk('order.button', 'Button to the order list')}${inp('order.buttonText', 'Text', 140)}</div>
      <div class="iprow">${chk('order.count', 'How many parts are on the list')}${inp('order.countText', 'Text', 200, '{n} = the number of parts')}</div></section>
    <section><h3>Order list pages at the end</h3>
      <div class="iprow"><label class="ipin"><span>Pages</span><select data-k="order.pages" data-n>${[1, 2, 3, 4, 5, 6].map(n => `<option ${n === O().pages ? 'selected' : ''}>${n}</option>`).join('')}</select></label><span class="muted small" id="iplines"></span></div>
      ${inp('order.title', 'Title', 260)}${inp('order.sub', 'Under the title', 330, 'Codes: {product} {edition} {page} {pages}')}
      <div class="iprow">${nmb('order.titleSize', 'Title size', 1)}${nmb('order.rowH', 'Row height', 1)}<label class="ipin"><span>Colour</span><input type="color" data-k="order.color" value="${O().color}"></label></div></section>
    <section><h3>Fields on the first page</h3>${Object.keys(I.FIELDS).map(k => `<div class="iprow">${chk(`order.fields.${k}.on`, '')}${inp(`order.fields.${k}.label`, '', 200)}</div>`).join('')}</section>
    <section><h3>Columns</h3><div class="iprow">${inp('order.cols.pn', 'Part number', 110)}${inp('order.cols.desc', 'Description', 110)}</div><div class="iprow">${inp('order.cols.qty', 'Quantity', 60)}${chk('order.cols.noteOn', '')}${inp('order.cols.note', 'Note', 90)}</div>${chk('order.arrows', 'Arrows ▲ ▼ and ✕ on every line', 'Move a line up or down, or take it away')}</section>
    <section><h3>Buttons</h3>${Object.keys(I.BTNS).map(k => `<div class="iprow">${chk(`order.btn.${k}.on`, '')}${inp(`order.btn.${k}.label`, '', 140)}<span class="muted small">${{ update: 'tidies the list, fills missing descriptions', clear: 'empties the list (asks first)', print: 'prints only the order list', back: 'goes to the contents' }[k]}</span></div>`).join('')}</section>
    <section><h3>Texts</h3><label class="ipin wide"><span>Help under the list</span><textarea data-k="order.hint" rows="2">${esc(O().hint)}</textarea></label>${inp('order.full', 'List full', 300, '{n} = number of lines')}${inp('order.ask', 'Clear all asks', 300)}</section>`;
  $('#view').innerHTML = `<div class="card">${head}<h2>Interactive PDF</h2>
    <p class="muted">What can be clicked in the catalogue PDF, and the <b>order list</b> at the end: tick a part in the catalogue and it is written on the order list, where the quantity, a note, the customer and the machine can be filled in and the list printed. Switch it on with the tick boxes <b>Interactive</b> and <b>Order list</b> in Catalog PDF.</p>
    <p class="pwarn small">The tick boxes and buttons of the order list need <b>Adobe Acrobat Reader</b> (free). Browsers show the PDF and the links, but most of them do not run the order list.</p>
    <div class="toolbar"><button class="btn pri" id="ipsave" disabled>Save</button><button class="btn" id="ipstd" title="Everything back to the standard; press Save to keep it">↺ Standard</button><span class="muted small" id="ipinfo"></span></div>
    <div class="ipgrid"><div class="ipform" id="ipform">${form()}</div><div class="ipprev"><div class="muted small">Preview of the order list pages (product ${esc(m.model || m.name)}) · blue = fields to fill in</div><div id="ippages"></div></div></div></div>`;
  const paint = async () => {
    const k = ++job, dirty = JSON.stringify(cfg) !== saved; $('#ipsave').disabled = !dirty; $('#ipinfo').textContent = dirty ? 'Not saved yet' : 'Saved';
    $('#iplines').textContent = `= ${I.rows(O())} lines`;
    const pages = I.orderPages(cfg, { PdfPage, textW: pdfTextW, rgb: CatalogDesign.rgb, product: m.model || m.name, edition: base.edition || new Date().toISOString().slice(0, 7) });
    const box = $('#ippages'), cvs = [];
    for (const pg of pages) { pg.d.unshift(...pg.fields.filter(f => f.type === 'text').map(f => ['r', f.r[0], f.r[1], f.r[2] - f.r[0], f.r[3] - f.r[1], '0.9 0.94 1'])); const cv = document.createElement('canvas'); await pdfPreview(cv, pg, [], 430 * Math.min(2, devicePixelRatio || 1)); cv.style.width = '430px'; cvs.push(cv); if (k !== job) return; }
    box.replaceChildren(...cvs);
  };
  const P = $('#ipform');
  P.oninput = P.onchange = e => { const t = e.target, p = t.dataset.k; if (!p) return; set(p, t.type === 'checkbox' ? t.checked : 'n' in t.dataset ? +t.value : t.value); if (e.type === 'change') { cfg = I.clean(cfg); } paint(); };
  $('#ipstd').onclick = () => { cfg = I.clean(null); P.innerHTML = form(); paint(); };
  $('#ipsave').onclick = async () => { try { cfg = await api('/api/admin/interactive-pdf', { body: I.clean(cfg) }); saved = JSON.stringify(cfg); P.innerHTML = form(); paint(); toast('Interactive PDF saved'); } catch (er) { toast(er.message); } };
  paint();
}
