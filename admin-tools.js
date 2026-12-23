/* =========================================================
   ADMINISTRATOR TOOLS
   Administration › Administrator tools: a tick box for every tool. Without a tick the tool is hidden for this
   administrator (in this browser); nothing is deleted and other accounts are not affected.
   A NEW TOOL: add one line to TOOLS (key, name, what it does, CSS selector of its buttons).
   Use toolOn('key') in the code when hiding the buttons is not enough. New tabs are listed by themselves.
   ========================================================= */
const TOOLS = [
  ['Next to part numbers', [
    ['invphoto', '📷 Photo from Inventor', 'The camera: copies the number and waits for the photo', '.invbtn[data-phpn]'],
    ['ilogic', '⚙ iLogic rule', 'The gear: the rule that takes the photos', '.invbtn[data-ilogic]'],
    ['copy', '⧉ Copy part number', 'Double-click copies the number', '.cpbtn'],
  ]],
  ['Catalogue', [
    ['picup', '＋ Add pictures in the parts lists', 'Double-click on an empty picture; Replace and Remove in the part window', ''],
    ['revedit', 'Change revision in the structure', 'Double-click on a revision in the structure', ''],
    ['mkpdf', '📄 Create catalog PDF (button in the structure)', 'The same button stays on the Catalog PDF page', '.tpdf'],
    ['bkimport', '⬆ Import a backup ZIP (Data backup)', 'Replaces the data of this browser with a ZIP made with Export', '.bkimport'],
    ['pkeytab', '📄 PDF key on the Forside cards', 'The small tab that creates the PDF of a PDF key (PDF configurator)', '.pkeytab'],
    ['thumbpan', '🔍 Look around in the small pictures', 'Mouse over a part picture: it opens bigger, moving the mouse shows every corner, the wheel zooms in and out', ''],
    ['scan', '📷 Find a part from a photo', 'The camera in the search field', '#scanbtn'],
  ]],
  ['Products (Forside and Top level)', [
    ['prodadd', '＋ Add product', '', '[data-padd1]'],
    ['fdviewas', '👁 See the front page as… (front page and Forside designer)', 'Shows the front page as another account type sees it', '.fdas'],
    ['fdfree', 'Free places (Forside designer)', 'Every card in its own place, with empty places; hiding the tool does not change the front page', '.fdfree'],
    ['fdcard', 'Change one card on its own (Forside designer)', 'Click a card in the preview to give it its own size, text and photo position; hiding the tool does not change the front page', '.fdscope'],
    ['fdbackup', '⬇ ⬆ Export / Import design (Forside)', 'The front page as a ZIP in Downloads: cards, photos, texts, order, look and combined products', '.dbk-forside'],
    ['topbackup', '⬇ ⬆ Export / Import top levels (Top level)', 'Which drawing is the top level of every product, as a ZIP in Downloads', '.dbk-top'],
    ['prodcomb', '🧩 Combine products…', 'Opens the configurator with a new combined product', '[data-pcomb]'],
    ['proddel', '🗑 Delete product', 'With two warnings; 30 days in Deleted', '[data-pdel1]'],
    ['proddl', '⬇ Picture / ⬇ Text', 'Save the picture or the text of a product', '[data-phdl],[data-txdl]'],
  ]],
  ['Drawings and balloons', [
    ['ocr', '🔎 OCR recognition', 'Reads the numbers on the drawing and places the balloons', '#ocrgo,#ocrbox'],
    ['crop', 'Crop', 'Frame around the object, for the Catalog PDF', '.cropbar'],
    ['cropdef', '☆ Save as default (crop frame)', 'Button beside the frame in mm', '#cropdef'],
    ['selarea', '⬚ Select area / Select all', 'Move or delete many balloons together', '#areab,#selall'],
    ['chgdrw', '⇄ Change drawing', 'Puts another drawing in place of this one', '#chgdrw'],
    ['addsheet', '🖼 Add sheet to this revision', '', 'label:has(>#aimg)'],
    ['newrev', '📄 New revision', '', '#newrev'],
  ]],
  ['Catalog PDF and Catalog Designer', [
    ['addpages', '＋ Add pages', 'Own pages, pictures and PDF files in the Catalog PDF', '[data-cp=add]'],
    ['owndesign', 'Only this drawing (own design)', 'Also hides Suppress area, which needs it', '.dsmode,[data-ds=saveone],[data-ds=resetone],#dssup'],
    ['suppress', '☒ Suppress area', 'Rectangle that hides a part of the page', '#dssup'],
    ['addtext', 'T Add text', 'Own text boxes with data codes like {page}', '#dstxt'],
    ['dwgsize', 'Drawing size in pixels', 'Width and height on the drawing: red = the longer side, blue = the shorter', '.dsmeas'],
    ['bomfile', '⬆ Load BOM from file (BOM editor)', 'Fills the BOM shown from a CSV or Excel file', '#bfile'],
    ['bomundo', '↶ Previous version (BOM editor)', 'Brings back the BOM as it was before the last save', '#bundo'],
    ['watermark', 'Watermark', 'Picture behind the drawing; hiding the tool does not stop the printing', '#dswm'],
    ['errcheck', '⚠ Show errors', 'Warnings with an arrow in Catalog Designer; the rules are on the page Error check', '#dserr'],
    ['treelines', 'Tick boxes on the structure lines', 'The boxes on the page; the list in the panel stays', '.dsline'],
    ['dsfile', '⬇ ⬆ Design file', 'Save and import a design as a file', '[data-ds=file],[data-ds=import]'],
  ]],
];
const toolsKey = () => 'sp-hidden-tools:' + ME.id, TOOLS_CSS = new CSSStyleSheet(); document.adoptedStyleSheets = [...document.adoptedStyleSheets, TOOLS_CSS];
let TOOLS_OFF = new Set();
const toolOn = k => !TOOLS_OFF.has(k);
function toolsApply() {   // called with every navigation and after signing in: the choice belongs to the account
  let off = [];
  if (isAdminRole()) try {
    const s = localStorage.getItem(toolsKey()); off = s ? JSON.parse(s) : localStorage.getItem('sp-inventor-buttons') === 'off' ? ['invphoto', 'ilogic'] : [];   // the old tick box in Users
    if (!Array.isArray(off)) off = [];
  } catch { off = []; }
  TOOLS_OFF = new Set(off);
  TOOLS_CSS.replaceSync(TOOLS.flatMap(g => g[1]).filter(t => t[3] && !toolOn(t[0])).map(t => t[3] + '{display:none!important}').join('\n'));
}
async function adminToolsPage(head) {
  const pages = adminTabsAll().filter(t => t[0] !== 'atools').map(t => ['tab:' + t[0], t[1].replace(/<span.*/, ''), '', '']);
  const groups = [...TOOLS, ['Pages in Administration', pages]], all = groups.flatMap(g => g[1].map(t => t[0]));
  $('#view').innerHTML = `<div class="card">${head}<h2>Administrator tools</h2>
    <p class="muted">Take the tick away from a tool that disturbs you or does not work well: it is hidden until you tick it again. Nothing is deleted: what you already made with it (photos, crops, designs) stays and is still used.</p>
    <div class="toolbar atbar"><button type="button" class="btn pri" id="atsave">Save</button><button type="button" class="btn" id="atstd" title="Ticks all tools. Press Save to use it.">↺ Standard</button><span class="small muted" id="atinfo"></span><span class="grow"></span><button type="button" class="btn" data-ilogicbtn title="The Inventor rule that takes the photos">⚙ iLogic rule…</button></div>
    <div class="atgrid">${groups.map(([name, list]) => `<section><h3>${name}</h3>${list.map(([k, label, what]) => `<label><input type="checkbox" data-tool="${k}" ${toolOn(k) ? 'checked' : ''}><span>${label}${what ? `<small>${what}</small>` : ''}</span></label>`).join('')}</section>`).join('')}</div>
    <p class="muted small">Only for your account, remembered in this browser. Other accounts are not changed. This page is always shown.</p></div>`;
  const boxes = $$('[data-tool]'), off = () => boxes.filter(b => !b.checked).map(b => b.dataset.tool);
  const paint = () => {
    const l = off(), dirty = all.some(k => l.includes(k) === toolOn(k));
    $('#atsave').disabled = !dirty; $('#atstd').disabled = !l.length; $('#atinfo').textContent = `${l.length ? `${l.length} hidden` : 'All tools are shown'}${dirty ? ' · not saved yet' : ''}`;
  };
  boxes.forEach(b => { b.onchange = paint; });
  $('#atstd').onclick = () => { boxes.forEach(b => { b.checked = true; }); paint(); };
  $('#atsave').onclick = () => {
    const l = off(); try { localStorage.setItem(toolsKey(), JSON.stringify(l)); } catch { return toast('This browser could not remember the choice'); }
    toolsApply(); if (!toolOn('invphoto')) photoStop(); toast(l.length ? `Saved: ${l.length} hidden` : 'Saved: all tools are shown'); route();
  };
  paint();
}
