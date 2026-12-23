/* =========================================================
   DATA BACKUP — Import: reads a ZIP made with Export and puts its data in this browser.
   (Export itself is adminExport in app.js.) The data that was here is kept, see backend.js /api/admin/backup.
   ========================================================= */
(function (root, make) { const m = make(); if (typeof module === 'object' && module.exports) module.exports = m; else root.DataBackup = m; })(this, () => {
  const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf' };
  function counts(db) {
    const A = db.assemblies || [], P = Object.values(db.parts || {});
    return { Products: (db.machines || []).length, Drawings: A.length, 'BOM lines': A.reduce((n, a) => n + (a.items || []).length, 0), Parts: P.length, 'Part pictures': P.filter(p => p.image).length,
      Customers: (db.customers || []).length, Orders: (db.orders || []).length, 'PDF keys': Object.keys(db.settings?.pdfKeys || {}).length };
  }
  function check(db) {   // is this really the data of a portal, and can somebody still sign in afterwards?
    const bad = m => { throw Object.assign(new Error(m), { status: 400 }); };
    if (!db || typeof db !== 'object') bad('There is no portal data in this file');
    for (const k of ['machines', 'assemblies', 'customers', 'users', 'orders']) if (!Array.isArray(db[k])) bad(`The backup is not complete: "${k}" is missing`);
    for (const k of ['parts', 'settings']) if (!db[k] || typeof db[k] !== 'object' || Array.isArray(db[k])) bad(`The backup is not complete: "${k}" is missing`);
    if ([...db.machines, ...db.assemblies].some(x => !/^[\w.-]+$/.test(String(x?.id ?? '')))) bad('The backup has a product or drawing without a valid id');
    if (!db.users.some(u => u.role === 'admin' && u.status === 'active' && u.active !== false)) bad('The backup has no active administrator: nobody could manage the portal');
    return db;
  }
  function openZip(buf) {
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength), files = new Map(); let e = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('This is not a ZIP file, or it was not copied completely');
    let p = dv.getUint32(e + 16, true);
    for (let k = 0, n = dv.getUint16(e + 10, true); k < n && dv.getUint32(p, true) === 0x02014b50; k++) {
      const nl = dv.getUint16(p + 28, true);
      files.set(new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nl)), { method: dv.getUint16(p + 10, true), size: dv.getUint32(p + 20, true), off: dv.getUint32(p + 42, true) });
      p += 46 + nl + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
    }
    return { files, async read(name) {
      const f = files.get(name); if (!f) return null;
      const s = f.off + 30 + dv.getUint16(f.off + 26, true) + dv.getUint16(f.off + 28, true), d = buf.subarray(s, s + f.size);
      if (f.method === 0) return d;
      if (f.method !== 8) throw new Error('The ZIP uses a compression the portal can not read');
      return new Uint8Array(await new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    } };
  }
  const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode.apply(null, u8.subarray(i, i + 32768)); return btoa(s); };
  /* bytes of the ZIP → { db, exported, version, missing }: "zip:files/…" becomes the picture again */
  async function open(buf, progress = () => {}) {
    const zip = openZip(buf), raw = await zip.read('portal-data.json');
    if (!raw) throw new Error('This ZIP was not made with Export in the portal (portal-data.json is missing)');
    const db = check(JSON.parse(new TextDecoder().decode(raw))), names = new Set(), url = new Map(), readme = new TextDecoder().decode(await zip.read('README.txt') || new Uint8Array());
    const walk = (v, f) => typeof v === 'string' ? f(v) : Array.isArray(v) ? v.map(x => walk(x, f)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, f)])) : v;
    let missing = 0;
    walk(db, s => { if (s.startsWith('zip:files/')) names.add(s.slice(4)); else if (s.startsWith('/uploads/')) missing++; return s; });
    let n = 0;
    for (const f of names) {
      const mime = MIME[f.split('.').pop()], d = mime && await zip.read(f);
      if (d) url.set(f, `data:${mime};base64,${b64(d)}`); else missing++;
      if (++n % 25 === 0) { progress(`Reading pictures ${n} / ${names.size}…`); await new Promise(r => setTimeout(r)); }
    }
    return { db: walk(db, s => s.startsWith('zip:files/') ? url.get(s.slice(4)) ?? null : s), exported: readme.match(/Exported: (\S+)/)?.[1] || '', version: readme.match(/version: v?(\S+)/)?.[1] || '', missing };
  }

  /* ---- the Import half of Administration › Data backup ---- */
  const may = () => window.LocalAPI && has('admin.users') && toolOn('bkimport');
  const table = (heads, cols) => `<table class="bktab"><tr><th></th>${heads.map(h => `<th>${h}</th>`).join('')}</tr>${Object.keys(cols[0]).map(k => `<tr><td>${k}</td>${cols.map(c => `<td>${c[k] ?? ''}</td>`).join('')}</tr>`).join('')}</table>`;
  const html = () => !may() ? '' : `<section class="bkbox bkimport"><h3>⬆ Import</h3>
      <p class="small muted">Choose a ZIP that was made with Export. You first see what is in it; nothing changes before you say Yes.</p>
      <div class="row"><button class="btn pri" id="bkpick">⬆ Choose ZIP…</button><input type="file" id="bkfile" accept=".zip,application/zip" hidden><span id="bkmsg" class="muted small"></span></div>
      <div id="bkout"></div><div id="bkprev"></div></section>`;
  async function bind(again) {
    if (!may()) return;
    const out = $('#bkout'), msg = t => { $('#bkmsg').textContent = t; }, pick = $('#bkpick'), done = sessionStorage.getItem('bkdone');
    if (done) { sessionStorage.removeItem('bkdone'); out.innerHTML = `<div class="bkok">✔ ${esc(done)}</div>`; }
    const send = async (path, body, text) => { await api(path, { body }); sessionStorage.setItem('bkdone', text); location.reload(); };
    pick.onclick = () => $('#bkfile').click();
    $('#bkfile').onchange = async e => {
      const file = e.target.files[0]; e.target.value = ''; if (!file) return;
      out.innerHTML = ''; pick.disabled = true; msg('Reading the ZIP…');
      try {
        const x = await open(new Uint8Array(await file.arrayBuffer()), msg), { now } = await api('/api/admin/backup'); msg('');
        out.innerHTML = `<p><b>${esc(file.name)}</b><br><span class="small muted">${x.exported ? 'Exported ' + esc(fdt(x.exported)) : ''}${x.version ? ' · portal v' + esc(x.version) : ''}</span></p>
          ${table(['In the ZIP', 'Here now'], [counts(x.db), now])}
          ${x.missing ? `<div class="bkwarn">${x.missing} pictures are not in this ZIP and will be empty.</div>` : ''}
          <div class="bkwarn"><b>Replace the data in this browser with this ZIP?</b><br>It is not mixed: what is here now is replaced. The data from before is kept, so you can go back.</div>
          <div class="row"><button class="btn pri" id="bkyes">Yes, replace</button><button class="btn" id="bkno">Cancel</button></div>`;
        $('#bkno').onclick = () => { out.innerHTML = ''; };
        $('#bkyes').onclick = async () => { $('#bkyes').disabled = $('#bkno').disabled = true; msg('Saving…');
          try { await send('/api/admin/backup/import', { db: x.db }, `The data of ${file.name} is now in this browser.`); } catch (er) { msg(''); out.innerHTML = `<div class="bkwarn">${esc(er.message)}</div>`; } };
      } catch (er) { msg(''); out.innerHTML = `<div class="bkwarn">${esc(er.message)}</div>`; }
      pick.disabled = false;
    };
    const { prev } = await api('/api/admin/backup'), box = $('#bkprev'); if (!prev || !box) return;
    box.innerHTML = `<hr><p class="small">Kept from before the last change (${esc(fdt(prev.at))}): ${prev.counts.Products} products, ${prev.counts.Drawings} drawings, ${prev.counts.Parts} parts.</p><button class="btn" id="bkundo">↶ Go back to the earlier data</button>`;
    $('#bkundo').onclick = () => modal(`<form><h3>Go back to the earlier data?</h3><p class="small">The data in this browser is exchanged with the data kept on ${esc(fdt(prev.at))}. What is here now is kept in its place, so you can change your mind.</p>
      <div class="mf"><button type="button" class="btn" data-act="close">Cancel</button><button class="btn pri">Yes, go back</button></div></form>`, () => send('/api/admin/backup/undo', {}, 'The earlier data is back.'));
  }
  return { counts, check, open, html, bind, openZip, b64, MIME };
});
