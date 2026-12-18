/* =========================================================
   PHOTO EDITOR (Administration): choose a folder of part photos on this computer; every photo is cut so that the
   object is as big as possible, with a white edge (Margin, saved as default). The size in pixels stays the same and
   the picture is never stretched: the crop has the same width : height as the photo.
   Nothing is written before the administrator has seen how many photos will be changed and pressed the button.
   Chrome and Edge save straight into the folder; other browsers read the folder and download the corrected photos.
   ========================================================= */
const PHOTO_TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const photoStd = () => ({ margin: 5, tol: 28, ...(SETTINGS?.photoDefaults || {}) });

/* where the object is: everything that differs from the colour along the edge of the photo (or is not see-through) */
async function photoFind(file, tol) {
  const bmp = await createImageBitmap(file), k = Math.min(1, 700 / Math.max(bmp.width, bmp.height)), w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data, edge = [[], [], [], []];
  const take = i => { for (let j = 0; j < 4; j++) edge[j].push(d[i * 4 + j]); };
  for (let x = 0; x < w; x++) { take(x); take((h - 1) * w + x); } for (let y = 0; y < h; y++) { take(y * w); take(y * w + w - 1); }
  const bg = edge.map(l => l.sort((a, b) => a - b)[l.length >> 1]), clear = bg[3] < 16, cols = new Uint32Array(w), rows = new Uint32Array(h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, a = d[i + 3], on = clear ? a > 40 : a > 16 && Math.max(Math.abs(d[i] - bg[0]), Math.abs(d[i + 1] - bg[1]), Math.abs(d[i + 2] - bg[2])) > tol;
    if (on) { cols[x]++; rows[y]++; }
  }
  const nc = Math.max(2, h * 0.004), nr = Math.max(2, w * 0.004), first = (l, n) => l.findIndex(v => v >= n), last = (l, n) => l.length - 1 - [...l].reverse().findIndex(v => v >= n);
  const x0 = first(cols, nc), y0 = first(rows, nr); const out = { W: bmp.width, H: bmp.height, bg, clear, box: null }; bmp.close?.();
  if (x0 < 0 || y0 < 0) return out;
  out.box = { x: x0 / k, y: y0 / k, w: (last(cols, nc) - x0 + 1) / k, h: (last(rows, nr) - y0 + 1) / k }; return out;
}
/* how much bigger the object gets with this margin (1 = nothing to do) */
function photoZoom(p, margin) {
  if (!p.box) return 0; const m = Math.min(0.4, margin / 100), s = Math.min(p.W * (1 - 2 * m) / p.box.w, p.H * (1 - 2 * m) / p.box.h);
  return s;
}
/* the new picture: same width and height, cut around the object, same proportion; outside the photo = its background */
function photoDraw(src, p, margin, W = p.W, H = p.H) {
  const s = photoZoom(p, margin), cw = p.W / s, ch = p.H / s, cx = p.box.x + p.box.w / 2, cy = p.box.y + p.box.h / 2, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); if (!p.clear) { g.fillStyle = `rgb(${p.bg[0]},${p.bg[1]},${p.bg[2]})`; g.fillRect(0, 0, W, H); }
  g.imageSmoothingQuality = 'high'; const f = W / cw; g.drawImage(src, W / 2 - cx * f, H / 2 - cy * f, p.W * f, p.H * f); return c;   // same factor both ways: never stretched
}

async function adminPhotoEditor(head) {
  const can = !!window.showDirectoryPicker; let set = photoStd(), dir = null, list = [], busy = false;
  $('#view').innerHTML = `<div class="card">${head}<h2>Photo editor</h2>
    <p class="muted">Choose a folder with part photos. Every photo is cut so that the object is as big as possible, with a white edge. The photo keeps its size in pixels and its proportion: nothing is stretched. You first see how many photos will be changed; nothing is saved before you press the button.</p>
    ${can ? '' : '<p class="muted small">This browser cannot save into a folder: the corrected photos are downloaded instead (or only used as part pictures). Chrome and Edge save straight into the folder.</p>'}
    <div class="toolbar pebar"><label>White edge <input type="number" id="pem" min="0" max="40" step="0.5" value="${set.margin}"> %</label>
      <label title="How different a colour must be from the background to count as part of the object">Background <select id="pet"><option value="16">strict (light objects)</option><option value="28">normal</option><option value="45">loose (shadows, dust)</option></select></label>
      <button type="button" class="btn sm" id="pedef"></button></div>
    <div class="toolbar pebar" ${can ? '' : 'hidden'}><label><input type="radio" name="pew" value="new" checked> Save the new photos in the folder <b>cropped</b> (the originals stay as they are)</label>
      <label><input type="radio" name="pew" value="replace"> Replace the photos (the originals are kept in the folder <b>originals</b>)</label>
      <label title="The file name must be the part number, for example 2010001239.jpg"><input type="checkbox" id="peup"> Also use them as part pictures in the portal</label></div>
    <div class="toolbar"><button type="button" class="btn pri" id="pedir">📁 Choose folder…</button><input type="file" id="pefold" webkitdirectory multiple hidden><span id="peinfo" class="muted"></span><span class="grow"></span><button type="button" class="btn ok" id="pego" hidden></button></div>
    <div id="pelist" class="pegrid"></div></div>`;
  $('#pet').value = String([16, 28, 45].includes(+set.tol) ? set.tol : 28);
  const margin = () => Math.min(40, Math.max(0, parseFloat($('#pem').value) || 0)), tol = () => +$('#pet').value;
  const defBtn = () => { const b = $('#pedef'), is = margin() === photoStd().margin && tol() === +photoStd().tol; b.disabled = is; b.textContent = is ? '★ Default' : '☆ Save as default'; };
  const todo = () => list.filter(p => p.box && photoZoom(p, margin()) > 1.02);
  const show = () => {
    defBtn(); if (!dir) return; const t = todo(), none = list.filter(p => !p.box).length;
    $('#peinfo').innerHTML = `<b>${esc(dir.name)}</b>: ${list.length} photos · <b>${t.length} will be corrected</b>${list.length - t.length - none ? ` · ${list.length - t.length - none} already as big as possible` : ''}${none ? ` · ${none} without an object found` : ''}`;
    $('#pego').hidden = !t.length; $('#pego').textContent = `✔ Correct ${t.length} photo${t.length === 1 ? '' : 's'}`;
    $('#pelist').innerHTML = list.slice(0, 120).map((p, i) => { const z = photoZoom(p, margin()), on = p.box && z > 1.02; return `<figure class="${on ? '' : 'skip'}"><div><img src="${p.url}" alt=""><canvas data-pv="${i}" width="1" height="1"></canvas></div><figcaption title="${esc(p.name)}">${esc(p.name)}<br><span class="muted">${p.W}×${p.H} px · ${!p.box ? 'no object found' : on ? `object ${Math.round(z * 100)} %` : 'already fills it'}</span></figcaption></figure>`; }).join('') + (list.length > 120 ? `<p class="muted small">The first 120 of ${list.length} are shown.</p>` : '');
    previews();
  };
  let job = 0;
  const previews = async () => {   // small "after" pictures beside the originals
    const k = ++job;
    for (const cv of $$('#pelist canvas[data-pv]')) {
      const p = list[+cv.dataset.pv]; if (!p.box || photoZoom(p, margin()) <= 1.02) { cv.remove(); continue; }
      const im = p.img ||= await new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = p.url; }); if (k !== job) return; if (!im) continue;
      const r = Math.min(1, 150 / Math.max(p.W, p.H)), c = photoDraw(im, p, margin(), Math.round(p.W * r), Math.round(p.H * r)); cv.width = c.width; cv.height = c.height; cv.getContext('2d').drawImage(c, 0, 0);
    }
  };
  const read = async () => {
    for (const p of list) URL.revokeObjectURL(p.url); list = []; $('#pego').hidden = true; $('#pelist').innerHTML = ''; let n = 0;
    const each = dir.files ? dir.files.map(f => [f.name, { kind: 'file', getFile: async () => f }]) : dir.entries();   // dir.files: chosen with the plain folder box (only the folder itself, not sub-folders)
    for await (const [name, h] of each) {
      const ext = name.split('.').pop().toLowerCase(); if (h.kind !== 'file' || !PHOTO_TYPES[ext]) continue;
      const file = await h.getFile(); $('#peinfo').textContent = `Reading ${++n}: ${name}…`;
      try { list.push({ name, ext, h, url: URL.createObjectURL(file), ...await photoFind(file, tol()) }); } catch { list.push({ name, ext, h, url: URL.createObjectURL(file), W: 0, H: 0, box: null }); }
    }
    list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (!list.length) { $('#peinfo').textContent = `${dir.name}: no photos (JPG, PNG or WebP) in this folder`; return; }
    show();
  };
  const open = async d => { dir = d; busy = true; try { await read(); } finally { busy = false; } };
  $('#pedir').onclick = async () => { if (!can) return $('#pefold').click(); let d; try { d = await window.showDirectoryPicker({ mode: 'readwrite', id: 'photos' }); } catch { return; } open(d); };
  $('#pefold').onchange = e => { const l = [...e.target.files].filter(f => (f.webkitRelativePath || f.name).split('/').length <= 2); if (!l.length) return; open({ name: (l[0].webkitRelativePath || '').split('/')[0] || 'Folder', files: l }); e.target.value = ''; };
  $('#pem').oninput = () => show(); $('#pet').onchange = async () => { defBtn(); if (dir && !busy) { busy = true; try { await read(); } finally { busy = false; } } };
  $('#pedef').onclick = async () => { try { SETTINGS.photoDefaults = await api('/api/admin/photo-defaults', { body: { margin: margin(), tol: tol() } }); defBtn(); toast(`${margin()} % white edge is now the default`); } catch (er) { toast(er.message); } };
  $('#pego').onclick = async () => {
    const t = todo(), replace = $('[name=pew]:checked').value === 'replace', up = $('#peup').checked, m = margin(); if (!t.length || busy) return; busy = true; $('#pego').disabled = true;
    let parts = new Set(); if (up) try { parts = new Set((await api('/api/admin/parts')).map(p => p.partNo)); } catch { }
    let done = 0, sent = 0; const bad = [];
    try {
      const down = !!dir.files; if (!down && (await dir.requestPermission?.({ mode: 'readwrite' })) === 'denied') throw new Error('The browser did not allow saving in this folder');
      const out = down ? null : replace ? dir : await dir.getDirectoryHandle('cropped', { create: true }), keep = !down && replace ? await dir.getDirectoryHandle('originals', { create: true }) : null;
      for (const p of t) {
        $('#peinfo').textContent = `Correcting ${done + 1} of ${t.length}: ${p.name}…`;
        try {
          const file = await p.h.getFile();
          if (keep) { let there = true; try { await keep.getFileHandle(p.name); } catch { there = false; } if (!there) { const w = await (await keep.getFileHandle(p.name, { create: true })).createWritable(); await w.write(file); await w.close(); } }   // the first original is never overwritten
          const bmp = await createImageBitmap(file), c = photoDraw(bmp, p, m); bmp.close?.();
          const blob = await new Promise(ok => c.toBlob(ok, PHOTO_TYPES[p.ext], 0.92)); if (out) { const w = await (await out.getFileHandle(p.name, { create: true })).createWritable(); await w.write(blob); await w.close(); } else if (!up) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = p.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); await new Promise(ok => setTimeout(ok, 250)); } done++;
          const pn = p.name.replace(/\.\w+$/, ''); if (up && parts.has(pn)) { await api(`/api/admin/parts/${encodeURIComponent(pn)}/image`, { body: { image: await picture600(blob) } }); sent++; }
        } catch (er) { bad.push(`${p.name}: ${er.message || er}`); }
      }
      $('#peinfo').innerHTML = `<b>${done} of ${t.length} corrected</b> — ${down ? (up ? 'used as part pictures' : 'downloaded') : `saved in ${replace ? `<b>${esc(dir.name)}</b> (originals in <b>originals</b>)` : `<b>${esc(dir.name)}/cropped</b>`}`}${up ? ` · ${sent} part pictures changed in the portal` : ''}${bad.length ? ` · <span class="pwarn">${bad.length} failed</span>` : ''}`;
      if (bad.length) console.warn(bad); toast(`${done} photos corrected`); $('#pego').hidden = true;
      if (replace && !down) await read();
    } catch (er) { toast(er.message); } finally { busy = false; $('#pego').disabled = false; }
  };
  defBtn();
}
