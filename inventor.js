/* =========================================================
   PART PHOTOS FROM AUTODESK INVENTOR
   📸 copies the part number and waits for <part number>.png in the photo folder. The picture is made by the external
   iLogic rule FotoVare, which the user runs in Inventor: a web page cannot start Inventor.
   ⚙ (administrator) keeps the text of that rule, with its versions. The rule is never run here.
   ========================================================= */
const PH_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7.5h3.2L9 5h6l1.8 2.5H20a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8.500a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.600"/></svg>';
const GEAR_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="3.200"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.100 2.100M16.300 16.300l2.100 2.100M5.600 18.400l2.100-2.100M16.300 7.700l2.100-2.100"/></svg>';
const isAdminRole = () => ME?.role === 'admin';
const INV_KEY = 'sp-inventor-buttons', invOn = () => { try { return localStorage.getItem(INV_KEY) !== 'off'; } catch { return true; } };   // tick box in Administration › Users, remembered in this browser
const PN_W = () => isAdminRole() && invOn() ? 166 : 138;   // room for the buttons in the part-number column
function photoBtns(pn) {
  if (!isAdminRole() || !invOn()) return '';   // both tools are for administrators only (the backends refuse other accounts too)
  return `<button type="button" class="invbtn" data-phpn="${esc(pn)}" title="Photo from Inventor: double-click copies ${esc(pn)} and waits for the photo that the rule FotoVare makes">${PH_SVG}</button>`
    + `<button type="button" class="invbtn" data-ilogic title="iLogic rule: the Inventor rule that takes the photos (one rule for all parts)">${GEAR_SVG}</button>`;
}

/* Administration › Users: administrator tools */
function adminTools() {
  if (!isAdminRole()) return '';
  return `<div class="invtools"><b>Administrator tools</b><label><input type="checkbox" id="invshow" ${invOn() ? 'checked' : ''}> Show Inventor buttons next to part numbers</label><button type="button" class="btn sm" data-ilogicbtn>⚙ iLogic rule</button><span class="muted small">Remembered in this browser. Other accounts never see these buttons.</span></div>`;
}
document.addEventListener('change', e => {
  if (e.target.id !== 'invshow') return; try { localStorage.setItem(INV_KEY, e.target.checked ? 'on' : 'off'); } catch { return toast('This browser could not remember the choice'); }
  if (!e.target.checked) photoStop(); toast(e.target.checked ? 'Inventor buttons are shown next to part numbers' : 'Inventor buttons are hidden');
});
document.addEventListener('click', e => { if (e.target.closest('[data-ilogicbtn]')) ilogicEditor(); });

/* ---- the photo folder: chosen once, remembered in this browser ---- */
const PHDIR = {
  db: () => new Promise((ok, ko) => { const r = indexedDB.open('spare-parts-inventor', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); }),
  async run(mode, f) { const d = await this.db(); try { return await new Promise((ok, ko) => { const t = d.transaction('kv', mode), r = f(t.objectStore('kv')); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => ko(t.error || r.error); }); } finally { d.close(); } },
  get() { return this.run('readonly', s => s.get('dir')).catch(() => null); },
  set(h) { return this.run('readwrite', s => s.put(h, 'dir')).catch(e => console.warn('The folder could not be remembered', e)); },
};
async function photoDirReady(dir) {   // permission (asked again when the browser forgot it) and the folder still exists
  try {
    if (await dir.queryPermission({ mode: 'read' }) !== 'granted' && await dir.requestPermission({ mode: 'read' }) !== 'granted') return false;
    await dir.values().next(); return true;
  } catch (e) { console.warn(e); return false; }
}
const PHOTO = { job: null, WAIT: 5 * 60e3, POLL: 700 };
function photoStop() { const j = PHOTO.job; PHOTO.job = null; if (j) { j.off = true; clearTimeout(j.t); j.wake?.(); } $('#phwait')?.remove(); }
function photoBox(html) { let b = $('#phwait'); if (!b) { b = document.createElement('div'); b.id = 'phwait'; } ($('#modal').open ? $('#modal') : document.body).append(b); b.innerHTML = html; return b; }

async function photoFromInventor(pn) {
  photoStop(); if (!isAdminRole()) return toast('Only administrators can use this');
  if (!/^[\w.-]+$/.test(pn)) return toast('This part number cannot be used as a file name');
  const job = PHOTO.job = { pn, t0: Date.now(), hash: location.hash, off: false };
  if (!await copyText(pn)) { photoStop(); return toast('Could not copy the part number'); }
  if (job.off) return;
  if (!window.showDirectoryPicker) {
    const b = photoBox(`<div><b>📸 ${esc(pn)}</b> is copied.</div><p>This browser cannot read the photo folder by itself. Use Chrome or Edge on a computer for that, or run the rule in Inventor and add the photo with the normal picture upload.</p><div class="row"><button type="button" class="btn sm" data-ph="pick">📷 Upload picture…</button><button type="button" class="btn sm" data-ph="cancel">Close</button></div>`);
    b.onclick = e => { const a = e.target.closest('[data-ph]')?.dataset.ph; if (a) photoStop(); if (a === 'pick') pickPicture(pn, () => photoShown(pn, job.hash)); }; return;
  }
  const dir = await PHDIR.get(); if (job.off) return;
  if (dir && await photoDirReady(dir)) { if (!job.off) photoWait(job, dir); } else if (!job.off) photoFolder(job, dir);
}
function photoFolder(job, old) {
  const b = photoBox(`<div><b>📸 ${esc(job.pn)}</b> is copied.</div><p>${old ? `The photo folder “${esc(old.name)}” cannot be opened. Choose it again:` : 'Choose the folder where Inventor saves the photos (the folder “fotos” in the rule, for example C:\\Fotos). You do this only once in this browser.'}</p><div class="row"><button type="button" class="btn sm pri" data-ph="dir">📁 Choose folder…</button><button type="button" class="btn sm" data-ph="cancel">Cancel</button></div>`);
  b.onclick = async e => {
    const a = e.target.closest('[data-ph]')?.dataset.ph; if (a === 'cancel') photoStop(); if (a !== 'dir') return;
    let dir; try { dir = await window.showDirectoryPicker({ id: 'fotovare', mode: 'read' }); } catch (er) { if (er.name !== 'AbortError') toast(er.message); return; }
    if (job.off) return; if (!await photoDirReady(dir)) return toast('The folder could not be opened'); await PHDIR.set(dir); if (!job.off) photoWait(job, dir);
  };
}
const photoStat = async (dir, name) => { try { return await (await dir.getFileHandle(name)).getFile(); } catch (e) { if (e.name === 'NotFoundError') return null; throw e; } };
async function photoWhole(f) {   // a complete PNG: right beginning and right end
  const b = new Uint8Array(await f.arrayBuffer()), sig = [137, 80, 78, 71, 13, 10, 26, 10], end = [73, 69, 78, 68], n = b.length;
  return n > 60 && sig.every((v, i) => b[i] === v) && end.every((v, i) => b[n - 8 + i] === v);
}
async function photoWait(job, dir) {
  const name = job.pn + '.png', key = f => f && f.lastModified + ':' + f.size; let before, last = null, bad = '';
  try { before = await photoStat(dir, name); } catch { before = undefined; }
  // a photo that was already there only counts when it was written after the click
  const old = before && before.lastModified < job.t0 ? key(before) : null;
  if (job.off) return; let until = Date.now() + PHOTO.WAIT;
  const b = photoBox(`<div><b>📸 ${esc(job.pn)}</b> is copied.</div><p>Now run the rule <b>FotoVare</b> in Inventor.<br>Waiting for <b>${esc(name)}</b> in “${esc(dir.name)}”… <span id="phleft"></span></p><p class="small" id="phbad" style="color:#b91c1c" hidden></p><div class="row"><button type="button" class="btn sm" data-ph="dir">📁 Other folder…</button><button type="button" class="btn sm" data-ph="cancel">Cancel</button></div>`);
  b.onclick = e => { const a = e.target.closest('[data-ph]')?.dataset.ph; if (a === 'cancel') { photoStop(); toast('Cancelled — the picture was not changed'); } if (a === 'dir') { const j = { ...job, off: false }; photoStop(); PHOTO.job = j; photoFolder(j, null); } };
  while (!job.off) {
    try {
      const f = await photoStat(dir, name), k = key(f); if (job.off) return;
      if (f && f.size && k !== old && (before !== undefined || f.lastModified >= job.t0)) {
        if (k === last) {   // same size and time twice: the file is finished
          if (await photoWhole(f)) {
            const img = await picture600(f); if (job.off) return;
            await api(`/api/admin/parts/${encodeURIComponent(job.pn)}/image`, { body: { image: img, from: 'inventor' } });
            if (job.off) return; photoStop(); toast(`Photo of ${job.pn} saved`); return photoShown(job.pn, job.hash);
          }
          bad = 'The file is not a complete PNG picture. Run the rule again.';
        }
        last = k;
      }
    } catch (e) {
      if (job.off) return; if (e.status || e.name === 'NotAllowedError') { photoStop(); return toast('The photo was not saved: ' + e.message); }
      bad = 'The file cannot be read yet…';
    }
    const left = until - Date.now();
    if (left <= 0) {
      const t = photoBox(`<div><b>📸 ${esc(job.pn)}</b></div><p>No new photo arrived in “${esc(dir.name)}”. The picture was not changed.</p><div class="row"><button type="button" class="btn sm pri" data-ph="again">Try again</button><button type="button" class="btn sm" data-ph="cancel">Close</button></div>`);
      job.off = true; t.onclick = e => { const a = e.target.closest('[data-ph]')?.dataset.ph; if (a === 'again') photoFromInventor(job.pn); else if (a) photoStop(); }; return;
    }
    if ($('#phleft')) $('#phleft').textContent = `${Math.floor(left / 60e3)}:${String(Math.floor(left / 1e3) % 60).padStart(2, '0')}`;
    if ($('#phbad')) { $('#phbad').hidden = !bad; $('#phbad').textContent = bad; }
    await new Promise(r => { job.wake = r; job.t = setTimeout(r, PHOTO.POLL); });
  }
}
function photoShown(pn, hash) {   // show the new picture, without disturbing other work
  const m = $('#modal'), part = m.open && $(`[data-act=picup][data-pn="${CSS.escape(pn)}"]`, m);
  if (location.hash === hash && (!m.open || part)) route(); if (part) showPart(pn);
}
for (const ev of ['focus', 'visibilitychange']) (ev === 'focus' ? window : document).addEventListener(ev, () => PHOTO.job?.wake?.());   // back from Inventor: look at once

document.addEventListener('click', e => { const b = e.target.closest('.invbtn'); if (!b) return; e.preventDefault(); e.stopPropagation(); if ('ilogic' in b.dataset) ilogicEditor(); }, true);
document.addEventListener('dblclick', e => { const b = e.target.closest('.invbtn'); if (!b) return; e.preventDefault(); e.stopPropagation(); getSelection()?.removeAllRanges(); if (b.dataset.phpn) photoFromInventor(b.dataset.phpn); }, true);

/* ---- the rule and its versions ---- */
const ILOGIC_FILE = 'FotoVare.iLogicVb';
async function ilogicText(file) {   // UTF-8 or UTF-16 (with mark), otherwise the Windows character set
  if (!/\.(ilogicvb|vb|txt)$/i.test(file.name)) throw new Error('Choose a .iLogicVb, .vb or .txt file'); if (file.size > 400000) throw new Error('The file is too big for a rule');
  const b = new Uint8Array(await file.arrayBuffer()); let t;
  if (b[0] === 0xFF && b[1] === 0xFE) t = new TextDecoder('utf-16le').decode(b); else if (b[0] === 0xFE && b[1] === 0xFF) t = new TextDecoder('utf-16be').decode(b);
  else try { t = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { t = new TextDecoder('windows-1252').decode(b); }
  if (t.includes('\0')) throw new Error('This is not a text file'); if (!t.trim()) throw new Error('The file is empty'); return t.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}
function ilogicDownload(text) {   // UTF-8 with mark and Windows line ends, as Inventor expects
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\uFEFF' + text.replace(/\r\n?|\n/g, '\r\n')], { type: 'application/octet-stream' })); a.download = ILOGIC_FILE; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  toast('Downloaded: ' + ILOGIC_FILE);
}
async function ilogicEditor() {
  if (!isAdminRole()) return toast('Only administrators can use this');
  let S; try { S = await api('/api/admin/ilogic'); } catch (e) { return toast(e.message); }
  let shown = S.active, preview = null; const d = $('#modal'), ver = id => S.versions.find(v => v.id === id);
  modal(`<form class="ilrule"><div class="mh">iLogic rule “FotoVare” <span class="muted small">one rule for all parts</span></div><div class="mb">
    <p class="ilnote">⚠ Saving here does <b>not</b> change Inventor. Download the file and put it in place of <b>${ILOGIC_FILE}</b> in Inventor’s folder for external rules.</p>
    <div id="ilhead"></div><textarea id="iltext" spellcheck="false" autocomplete="off" autocapitalize="off" wrap="off" aria-label="Text of the rule"></textarea>
    <div class="row"><input id="ilnoteb" maxlength="200" placeholder="Note for this version (optional)" style="flex:1;min-width:180px"><button type="button" class="btn pri" data-il="save">Save as new version</button></div>
    <div class="row"><button type="button" class="btn sm" data-il="down">⬇ Download</button><button type="button" class="btn sm" data-il="copy">Copy</button><button type="button" class="btn sm" data-il="up">⬆ Upload file…</button><input type="file" id="ilfile" accept=".iLogicVb,.vb,.txt" hidden></div>
    <h3>Versions</h3><div class="ilvers"><table><thead><tr><th>No.</th><th>Date</th><th>Note</th><th></th></tr></thead><tbody id="ilvers"></tbody></table></div>
    <p class="muted small">${window.LocalAPI ? 'The versions are stored in this browser only, not on other computers. Use Download and Upload to take the rule with you.' : 'The versions are stored on the portal’s server.'}</p>
    </div><div class="mf"><button type="button" class="btn" data-il="close">Close</button></div></form>`);
  const T = $('#iltext'), dirty = () => T.value !== ver(shown).text;
  const head = () => {
    const a = S.active === shown;
    $('#ilhead').innerHTML = preview ? `<div class="ilprev">👁 Preview of <b>${esc(preview)}</b> — not saved yet. <button type="button" class="btn sm" data-il="drop">Discard</button></div>`
      : `<div class="small">Version ${shown}${a ? ' <span class="badge b-ok">in use</span>' : ' <span class="badge b-warn">not in use</span>'}${dirty() ? ' · <b>changed, not saved</b>' : ''}</div>`;
    $('[data-il=save]', d).disabled = !T.value.trim() || T.value === ver(S.active).text;
  };
  const list = () => { $('#ilvers').innerHTML = S.versions.slice().reverse().map(v => `<tr class="${v.id === shown ? 'on' : ''}"><td>${v.id}</td><td class="nowrap">${v.at ? esc(new Date(v.at).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' })) : '—'}</td><td>${esc(v.note) || '<span class="muted">—</span>'}${v.by ? ` <span class="muted small">(${esc(v.by)})</span>` : ''}</td>
    <td class="nowrap"><button type="button" class="btn sm" data-il="view" data-v="${v.id}">View</button> ${v.id === S.active ? '<span class="badge b-ok">in use</span>' : `<button type="button" class="btn sm" data-il="use" data-v="${v.id}">Use this one</button>`}</td></tr>`).join(''); };
  const show = id => { shown = id; preview = null; T.value = ver(id).text; T.scrollTop = 0; head(); list(); };
  let auto = ''; const noteAuto = () => { if (auto && $('#ilnoteb').value === auto) $('#ilnoteb').value = ''; auto = ''; };   // the note made from a file name goes with that file
  const leave = () => !dirty() || confirm('The text has changes that are not saved. Continue without saving them?');
  const onCancel = e => { if (!leave()) e.preventDefault(); };
  d.classList.add('wide'); d.addEventListener('cancel', onCancel); d.addEventListener('close', () => { d.removeEventListener('cancel', onCancel); d.classList.remove('wide'); }, { once: true });
  const f = $('form', d); f.onsubmit = e => e.preventDefault(); T.oninput = head;
  T.onkeydown = e => { if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey) { e.preventDefault(); T.setRangeText('    ', T.selectionStart, T.selectionEnd, 'end'); head(); } };
  f.onclick = async e => {
    const b = e.target.closest('[data-il]'), a = b?.dataset.il; if (!a) return;
    try {
      if (a === 'close' && leave()) d.close();
      if (a === 'down') ilogicDownload(T.value);
      if (a === 'copy') toast(await copyIn(T) ? 'Rule copied' : 'Could not copy');
      if (a === 'up' && leave()) $('#ilfile').click();
      if (a === 'drop') { noteAuto(); show(shown); }
      if (a === 'view' && leave()) { noteAuto(); show(+b.dataset.v); }
      if (a === 'use' && leave()) { S = await api('/api/admin/ilogic/use', { body: { id: +b.dataset.v } }); show(S.active); toast(`Version ${S.active} is in use here — download it for Inventor`); }
      if (a === 'save') { b.disabled = true; S = await api('/api/admin/ilogic', { body: { text: T.value, note: $('#ilnoteb').value } }); $('#ilnoteb').value = ''; show(S.active); toast(`Saved as version ${S.active} — download it for Inventor`); }
    } catch (er) { toast(er.message); head(); }
  };
  $('#ilfile').onchange = async e => { const file = e.target.files[0]; e.target.value = ''; if (!file) return; try { const t = await ilogicText(file); T.value = t; T.scrollTop = 0; preview = file.name; noteAuto(); if (!$('#ilnoteb').value) $('#ilnoteb').value = auto = 'From file ' + file.name; head(); if (!dirty()) toast('This file is the same as version ' + shown); } catch (er) { toast(er.message); } };
  show(S.active);
}
async function copyIn(T) { try { await navigator.clipboard.writeText(T.value); return true; } catch { T.select(); try { return document.execCommand('copy'); } catch { return false; } } }
