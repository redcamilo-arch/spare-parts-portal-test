/* =========================================================
   FORSIDE DESIGN: how the product cards of the front page look (size, space, text, transparency)
   and how a HIDDEN or LOCKED product is shown. Used by the server (clean) and the browser (css).
   ========================================================= */
(function (root, make) { const m = make(); if (typeof module === 'object' && module.exports) module.exports = m; else root.ForsideDesign = m; })(this, () => {
  const STD = {
    cardW: 148, photoH: 111, gap: 12, radius: 10, pad: 8,
    seriesSize: 10.5, titleSize: 13.5, textSize: 11.5, lines: 3, showText: true,
    opacity: 100, fit: 'contain', shadow: true, align: 'left',
    hidden: { opacity: 55, gray: false, blur: 0, label: 'hidden', show: true },
    locked: { opacity: 70, gray: true, blur: 0, label: 'Locked', icon: true, note: 'Contact us for access' },
  };
  const num = (v, lo, hi, d) => { v = Math.round(+v * 2) / 2; return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
  const txt = (v, n, d) => typeof v === 'string' ? v.trim().slice(0, n) : d;
  const look = (b, d) => ({ opacity: num(b?.opacity, 10, 100, d.opacity), gray: b?.gray !== undefined ? !!b.gray : d.gray, blur: num(b?.blur, 0, 12, d.blur), label: txt(b?.label, 40, d.label), ...('show' in d ? { show: b?.show !== undefined ? !!b.show : d.show } : {}), ...('icon' in d ? { icon: b?.icon !== undefined ? !!b.icon : d.icon, note: txt(b?.note, 80, d.note) } : {}) });
  function clean(b) {
    if (!b || typeof b !== 'object') return null;
    const s = STD;
    return {
      cardW: num(b.cardW, 100, 600, s.cardW), photoH: num(b.photoH, 60, 600, s.photoH), gap: num(b.gap, 0, 80, s.gap), radius: num(b.radius, 0, 40, s.radius), pad: num(b.pad, 0, 40, s.pad),
      seriesSize: num(b.seriesSize, 8, 30, s.seriesSize), titleSize: num(b.titleSize, 9, 48, s.titleSize), textSize: num(b.textSize, 8, 30, s.textSize), lines: num(b.lines, 1, 12, s.lines), showText: b.showText !== false,
      opacity: num(b.opacity, 10, 100, s.opacity), fit: b.fit === 'contain' ? 'contain' : 'cover', shadow: b.shadow !== false, align: ['left', 'center'].includes(b.align) ? b.align : 'left',
      hidden: look(b.hidden, s.hidden), locked: look(b.locked, s.locked),
    };
  }
  const get = cfg => clean({ ...STD, ...(cfg || {}), hidden: { ...STD.hidden, ...(cfg?.hidden || {}) }, locked: { ...STD.locked, ...(cfg?.locked || {}) } });
  const filt = l => [l.gray ? 'grayscale(1)' : '', l.blur ? `blur(${l.blur}px)` : ''].filter(Boolean).join(' ') || 'none';
  function vars(cfg) {   // CSS variables for .forside
    const c = get(cfg);
    return `--fd-w:${c.cardW}px;--fd-h:${c.photoH}px;--fd-gap:${c.gap}px;--fd-r:${c.radius}px;--fd-pad:${c.pad}px;--fd-ser:${c.seriesSize}px;--fd-tit:${c.titleSize}px;--fd-txt:${c.textSize}px;--fd-lines:${c.lines};--fd-op:${c.opacity / 100};--fd-fit:${c.fit};--fd-align:${c.align};`
      + `--fd-hop:${c.hidden.opacity / 100};--fd-hf:${filt(c.hidden)};--fd-lop:${c.locked.opacity / 100};--fd-lf:${filt(c.locked)};`;
  }
  return { STD, clean, get, vars };
});
