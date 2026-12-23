/* =========================================================
   PRODUCTS: add, delete (two warnings, 30 days in the bin) and download the picture / the text of a product.
   Used by Administration › Forside and › Top level.
   ========================================================= */
const fileName = s => String(s || 'product').replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '') || 'product';
function saveBlob(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); toast('Downloaded: ' + name); }

async function productPictureDownload(m) {
  const url = productPhoto(m); if (!url) return toast('This product has no picture yet');
  if (/^(data|blob):/.test(url)) { const a = document.createElement('a'); a.href = url; a.download = fileName(m.name) + '.' + (url.match(/^data:image\/(png|webp)/)?.[1] || 'jpg'); document.body.append(a); a.click(); a.remove(); return toast('Downloaded: ' + a.download); }
  try {
    const r = await fetch(url, { credentials: 'same-origin' }); if (!r.ok) throw new Error();
    const b = await r.blob(); saveBlob(b, fileName(m.name) + '.' + ({ 'image/png': 'png', 'image/webp': 'webp' }[b.type] || 'jpg'));
  } catch { toast('Could not read the picture'); }
}
function productTextDownload(m) {   // opens in Notepad and Word: UTF-8 with mark, Windows line ends
  const o = m.overview, t = [m.name, ...(m.series ? ['Series: ' + m.series] : []), ...(o ? [`Top level: ${o.number} rev ${o.rev} - ${o.title}`] : []), '', m.description || ''].join('\n');
  saveBlob(new Blob(['﻿' + t.trim().replace(/\r\n?|\n/g, '\r\n') + '\r\n'], { type: 'text/plain' }), fileName(m.name) + '.txt');
}

/** shows the card of one product after the page was drawn again */
function productShow(id) {
  const c = $(`[data-m="${CSS.escape(id)}"]`); if (!c) return;
  c.scrollIntoView({ block: 'center' }); c.classList.add('pflash'); setTimeout(() => c.classList.remove('pflash'), 2500);
}

async function productAdd(done) {
  let drawings; try { drawings = (await api('/api/admin/drawings')).filter(d => !d.overview); } catch (e) { return toast(e.message); }
  modal(`<form class="padd"><div class="mh">Add product</div><div class="mb">
    <label>Name<input name="name" required maxlength="80" autocomplete="off" placeholder="For example: F2 2027"></label>
    <label>Description (shown under the photo)<textarea name="description" rows="3" maxlength="600"></textarea></label>
    <label>Photo (optional)<input type="file" id="paphoto" accept="image/*"></label><img id="paprev" alt="" hidden>
    <div class="plabel">Top level (optional: the complete-machine drawing; you can also choose it later)${asmPicker(drawings, '', 'patop').replace('class="asmpick">', 'class="asmpick"><option value="" selected>— not yet —</option>')}</div>
    <label>Place on the front page<select name="place"><option value="last">Last</option><option value="first">First</option></select></label>
    <label class="chk"><input type="checkbox" name="hidden"> Hidden for customers until it is ready</label>
    </div><div class="mf"><button type="button" class="btn" data-act="close">Cancel</button><button class="btn pri">＋ Add product</button></div></form>`,
  async f => {
    const file = $('#paphoto').files[0], top = $('#patop').value;
    const r = await api('/api/admin/machines', { body: { name: f.name, description: f.description, first: f.place === 'first', hidden: !!f.hidden, ...(file ? { photo: await fileToJpeg(file) } : {}) } });
    let msg = `Product “${f.name.trim()}” added`;
    if (top) try { await api(`/api/admin/machines/${r.id}/top`, { body: { assemblyId: top } }); } catch (e) { msg += ' — but without top level: ' + e.message; }
    await done(msg); productShow(r.id);
  });
  $('#paphoto').onchange = e => { const f = e.target.files[0], i = $('#paprev'); if (i.src) URL.revokeObjectURL(i.src); i.hidden = !f; if (f) i.src = URL.createObjectURL(f); };
  $('.padd [name=name]').focus();
}

function productDelete(m, done) {
  const o = m.overview, name = `<b>“${esc(m.name)}”</b>`;
  const step = second => {
    $('#modal').close();
    modal(`<form><div class="mh">${second ? '⚠⚠ Second warning' : '⚠ First warning'} — delete product</div><div class="mb">${second
      ? `<p class="pwarn">Are you really sure that you want to delete ${name}?</p><p>It disappears from the front page for everybody. You can bring it back for 30 days in Administration › 🗑 Deleted; after that it is gone for good.</p>`
      : m.combo ? `<p>You are about to delete the combined product ${name}.</p><ul><li>Deleted: its card, and its page order and PDF settings in the configurator.</li><li>Not deleted: the products it combines, drawings, parts lists and parts.</li></ul><p class="muted small">Only want to take it away for a while? Use “Hidden for customers” instead.</p>`
      : `<p>You are about to delete the product ${name}${o ? ` (top level ${esc(o.number)} rev ${esc(o.rev)})` : ''}.</p><ul><li>Deleted: its card with photo and description, and its page in Top level and Catalog PDF.</li><li>Not deleted: drawings, parts lists and parts. They stay in the Drawing list.</li></ul><p class="muted small">Only want to take it away for a while? Use “Hidden for customers” instead.</p>`}
      </div><div class="mf"><button type="button" class="btn" data-act="close" id="pdno">Cancel</button><button type="button" class="btn bad" id="pdgo">${second ? '🗑 Yes, delete the product' : 'Continue…'}</button></div></form>`);
    $('#pdno').focus();
    $('#pdgo').onclick = async e => {
      if (!second) return step(true);
      e.target.disabled = true; try { await api(`/api/admin/${m.combo ? 'pdf-keys' : 'machines'}/${m.id}/delete`, { body: {} }); if (m.combo) { const x = { ...SETTINGS.pdfKeys }; delete x[m.id]; SETTINGS = { ...SETTINGS, pdfKeys: x }; } $('#modal').close(); await done(`“${m.name}” deleted — you can restore it in Administration › Deleted`); } catch (er) { toast(er.message); e.target.disabled = false; }
    };
  };
  step(false);
}
const productBar = kind => `<div class="toolbar"><button type="button" class="btn pri" data-padd1>＋ Add product</button>${has('admin.settings') ? '<button type="button" class="btn" data-pcomb title="Combine several top levels in one product">🧩 Combine products…</button>' : ''}<span class="grow"></span>${DesignBackup.bar(kind)}</div>`;
/** saves the card of a product or of a combined product */
async function productSave(m, body) {
  if (!m.combo) return api('/api/admin/machines/' + m.id, { body });
  const k = await api(`/api/admin/pdf-keys/${m.id}/card`, { body }); SETTINGS = { ...SETTINGS, pdfKeys: { ...SETTINGS.pdfKeys, [k.id]: k } }; return k;
}
/** the buttons of one page: redraw = draws that page again */
function productButtons(redraw) {
  const done = async msg => { CATALOG = await api('/api/catalog'); await redraw(); toast(msg); };
  DesignBackup.bind(redraw);
  $$('[data-padd1]').forEach(b => { b.onclick = () => productAdd(done); });
  const of = b => PkNav.all(true).find(m => m.id === b.closest('[data-m]').dataset.m);
  $$('[data-pcomb]').forEach(b => { b.onclick = () => { sessionStorage.setItem('pdfKey', 'new'); location.hash = '#/admin/pdfkeys'; }; });
  $$('[data-goconf]').forEach(b => { b.onclick = () => { sessionStorage.setItem('pdfKey', of(b).id); }; });
  $$('[data-pdel1]').forEach(b => { b.onclick = () => productDelete(of(b), done); });
  $$('[data-phdl]').forEach(b => { b.onclick = () => productPictureDownload(of(b)); });
  $$('[data-txdl]').forEach(b => { b.onclick = () => productTextDownload(of(b)); });
  $$('[data-gotop]').forEach(b => { b.onclick = () => { sessionStorage.setItem('topFocus', of(b).id); }; });
}
