/* =========================================================
   Balloon recognition WITHOUT AI — plain image processing, runs only in this browser (the drawing is sent nowhere):
   1. find small circles of the same size on the drawing   2. read the digits inside by comparing shapes
   3. accept only numbers that exist in the parts list      4. stay out of the title block / parts table (bottom right)
   ========================================================= */
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.BalloonOcr = make(); })(typeof self !== 'undefined' ? self : this, () => {
  'use strict';
  const GW = 14, GH = 18;                       // digit cell
  let PROTO = [];                               // [{ d, v: Float32Array }]
  const norm = v => { let m = 0; for (const x of v) m += x; m /= v.length; let s = 0; const o = new Float32Array(v.length); for (let i = 0; i < v.length; i++) { o[i] = v[i] - m; s += o[i] * o[i]; } s = Math.sqrt(s) || 1; for (let i = 0; i < o.length; i++) o[i] /= s; return o; };
  const setPrototypes = list => { PROTO = list.map(([d, hex]) => ({ d, v: norm(Float32Array.from(hex, c => parseInt(c, 16))) })); };
  const addPrototype = (d, cell) => PROTO.push({ d, v: norm(cell) });

  /* title block + parts table: long horizontal lines that hang together, from the bottom right corner upwards */
  function longLines(g, W, H) {
    const runs = [], min = W * 0.12;
    for (let y = 2; y < H; y++) {
      let x0 = -1, gap = 0;
      for (let x = 0; x <= W; x++) {
        const dk = x < W && (g[y * W + x] < 150 || (y + 1 < H && g[(y + 1) * W + x] < 150));
        if (dk) { if (x0 < 0) x0 = x; gap = 0; } else if (x0 >= 0 && ++gap > 2) { const x1 = x - gap; if (x1 - x0 > min) runs.push({ y, x0, x1 }); x0 = -1; gap = 0; }
      }
    }
    return runs;
  }
  function tables(runs, W, H) {                 // at least 4 lines of the same length under each other = a parts list
    const out = [], lines = runs.filter((r, i) => !runs.some((q, j) => j < i && r.y - q.y > 0 && r.y - q.y <= 2 && Math.abs(q.x0 - r.x0) < 6 && Math.abs(q.x1 - r.x1) < 6)), used = new Set();
    for (const a of lines) { if (used.has(a)) continue; const t = [a]; let last = a;
      for (const b of lines) if (b.y > last.y + 2 && b.y - last.y < H * 0.045 && Math.abs(b.x0 - a.x0) < W * 0.006 && Math.abs(b.x1 - a.x1) < W * 0.006) { t.push(b); last = b; }
      if (t.length >= 4 && a.x1 - a.x0 < W * 0.75) { t.forEach(x => used.add(x)); out.push({ x: a.x0 / W - 0.003, y: a.y / H - 0.025, w: (a.x1 - a.x0) / W + 0.006, h: (last.y - a.y) / H + 0.03 }); } }
    return out;
  }
  function titleZone(g, W, H, all = longLines(g, W, H)) {
    const runs = all.filter(r => r.y > H * 0.25);
    const right = runs.filter(r => r.x1 > W * 0.86 && r.x1 - r.x0 < W * 0.62);
    if (right.length < 2) return { x: 0.72, y: 0.9, w: 0.28, h: 0.1, found: false };
    const ys = right.sort((a, b) => b.y - a.y); let top = ys[0].y, left = ys[0].x0;
    if (top < H * 0.75) return { x: 0.72, y: 0.9, w: 0.28, h: 0.1, found: false };
    for (const r of ys) { if (top - r.y > H * 0.11) break; top = r.y; left = Math.min(left, r.x0); }
    return { x: Math.max(0, left / W - 0.004), y: Math.max(0, top / H - 0.004), w: 1 - Math.max(0, left / W - 0.004), h: 1 - Math.max(0, top / H - 0.004), found: true };
  }

  function circles(g, W, H) {
    const dark = new Uint8Array(W * H), fat = new Uint8Array(W * H);
    for (let i = 0; i < g.length; i++) dark[i] = g[i] < 165 ? 1 : 0;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; fat[i] = dark[i] | dark[i - 1] | dark[i + 1] | dark[i - W] | dark[i + W]; }
    const rMin = Math.max(7, Math.round(W * (W > 2000 ? 0.0046 : 0.0062))), rMax = Math.round(W * 0.026), N = 48, out = [];
    for (let r = rMin; r <= rMax; r++) {
      const ring = [], inn = [], rim = [];
      for (let k = 0; k < N; k++) { const a = ((k * 13) % N) / N * 2 * Math.PI; ring.push(Math.round(Math.sin(a) * r) * W + Math.round(Math.cos(a) * r)); rim.push(Math.round(Math.sin(a) * r * 1.28) * W + Math.round(Math.cos(a) * r * 1.28)); inn.push(Math.round(Math.sin(a) * r * 0.8) * W + Math.round(Math.cos(a) * r * 0.8)); }
      for (let y = r + 1; y < H - r - 1; y++) for (let x = r + 1; x < W - r - 1; x++) {
        const c = y * W + x; let miss = 0, k = 0;
        for (; k < N; k++) if (!fat[c + ring[k]] && ++miss > 6) break;
        if (k < N) continue;
        let dirt = 0; for (k = 0; k < N; k++) dirt += dark[c + inn[k]];
        if (dirt > N * 0.3) continue;
        // around the circle: mostly paper (only the pointer line and parts of the drawing), not text or a table
        let around = 0; for (k = 0; k < N; k++) around += dark[c + rim[k]] || 0;
        if (around > N * 0.42) continue;
        let exact = 0; for (k = 0; k < N; k++) exact += dark[c + ring[k]];
        if (exact < N * 0.3) continue;
        out.push({ x, y, r, q: exact / N, s: (N - miss) / N + exact / N * 0.6 - dirt / N - around / N * 0.4 });
      }
    }
    out.sort((a, b) => b.s - a.s);
    const keep = []; for (const c of out) if (!keep.some(k => Math.abs(k.x - c.x) < k.r * 0.8 && Math.abs(k.y - c.y) < k.r * 0.8)) { keep.push(c); if (keep.length > 900) break; }
    return keep;
  }

  /* digits inside a circle → [cell, cell] (each GW×GH) or null */
  function digitCells(g, W, H, c) {
    const S = 60, R = c.r * 0.86, n = 2 * S + 1, a = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const u = (i - S) / S, v = (j - S) / S; if (u * u + v * v > 1) { a[j * n + i] = 0; continue; }
      const px = c.x + u * R, py = c.y + v * R, x0 = Math.floor(px), y0 = Math.floor(py), fx = px - x0, fy = py - y0, at = (x, y) => g[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))];
      a[j * n + i] = 255 - ((at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy);
    }
    // the paper inside the balloon may be grey or coloured
    const sorted = Float32Array.from(a).filter(v => v > 0).sort(), bg = sorted[Math.floor(sorted.length * 0.4)] || 0; let mx = 0; for (let i = 0; i < a.length; i++) { a[i] = Math.max(0, a[i] - bg); if (a[i] > mx) mx = a[i]; }
    if (mx < 70) return null;
    const th = mx * 0.42, lab = new Int16Array(n * n), comps = [];
    for (let i = 0; i < a.length; i++) if (a[i] > th && !lab[i]) {
      const id = comps.length + 1, st = [i]; lab[i] = id; const b = { x0: n, x1: 0, y0: n, y1: 0, n: 0, id, far: 0 };
      while (st.length) { const p = st.pop(), x = p % n, y = (p / n) | 0; b.n++; if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y; b.far += Math.hypot(x - S, y - S);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const q = p + dy * n + dx; if (q >= 0 && q < a.length && a[q] > th && !lab[q]) { lab[q] = id; st.push(q); } } }
      comps.push(b);
    }
    let cs = comps.filter(b => b.n > 18 && b.far / b.n < S * 0.83 && b.y1 - b.y0 > 4);
    if (!cs.length) return null;
    // pieces of the same digit stand above each other
    cs.sort((p, q) => p.x0 - q.x0); const groups = [];
    for (const b of cs) { const l = groups.at(-1); if (l && Math.min(l.x1, b.x1) - Math.max(l.x0, b.x0) > 0.4 * Math.min(l.x1 - l.x0, b.x1 - b.x0)) { l.x0 = Math.min(l.x0, b.x0); l.x1 = Math.max(l.x1, b.x1); l.y0 = Math.min(l.y0, b.y0); l.y1 = Math.max(l.y1, b.y1); } else groups.push({ ...b }); }
    // thin strokes arrive broken (a 4: slanted stroke + stem side by side): a piece that is not full height belongs to its nearest neighbour
    const H0 = Math.max(...groups.map(b => b.y1)) - Math.min(...groups.map(b => b.y0)) + 1, short = b => b.y1 - b.y0 + 1 < H0 * 0.85;
    for (let again = true; again && groups.length > 1;) { again = false; let bi = -1, bv = 1e9;
      for (let i = 0; i + 1 < groups.length; i++) { const p = groups[i], q = groups[i + 1], gap = q.x0 - p.x1, w = Math.max(p.x1, q.x1) - p.x0 + 1; if (!(short(p) || short(q)) || gap > S * 0.14 || w > H0 * 0.9) continue; const v = gap + (short(p) && short(q) ? 0 : S * 0.1); if (v < bv) { bv = v; bi = i; } }
      if (bi >= 0) { const p = groups[bi], q = groups[bi + 1]; groups.splice(bi, 2, { ...p, x1: Math.max(p.x1, q.x1), y0: Math.min(p.y0, q.y0), y1: Math.max(p.y1, q.y1), n: p.n + q.n }); again = true; } }
    const h = Math.max(...groups.map(b => b.y1 - b.y0 + 1)); if (h < S * 0.42 || h > S * 1.7) return null;
    let gs = groups.filter(b => b.y1 - b.y0 + 1 > h * 0.72);
    if (!gs.length || groups.length > 4) return null;
    // a digit broken in two halves (a thin 0): join the pair that fits best
    if (gs.length === 3) { const w = i => gs[i + 1].x1 - gs[i].x0, i = w(0) < w(1) ? 0 : 1; if (w(i) < h * 0.95) gs.splice(i, 2, { ...gs[i], x1: gs[i + 1].x1, y0: Math.min(gs[i].y0, gs[i + 1].y0), y1: Math.max(gs[i].y1, gs[i + 1].y1) }); }
    // two digits that touch: split at the thinnest column
    gs = gs.flatMap(b => { const w = b.x1 - b.x0 + 1, hh = b.y1 - b.y0 + 1; if (w < hh * 0.95 || gs.length > 1) return [b];
      let bx = 0, bv = 1e9; for (let x = Math.round(b.x0 + w * 0.3); x <= b.x0 + w * 0.7; x++) { let s = 0; for (let y = b.y0; y <= b.y1; y++) s += a[y * n + x]; if (s < bv) { bv = s; bx = x; } }
      return [{ ...b, x1: bx - 1 }, { ...b, x0: bx + 1 }]; });
    if (gs.length > 3) return null;
    const l = gs[0], rr = gs.at(-1), mid = (l.x0 + rr.x1) / 2, my = (l.y0 + l.y1) / 2; if (Math.abs(mid - S) > S * 0.2 || Math.abs(my - S) > S * 0.36) return null;
    return gs.map(b => { const hh = b.y1 - b.y0 + 1, w = b.x1 - b.x0 + 1, k = hh / GH, cell = new Float32Array(GW * GH), cx = (b.x0 + b.x1 + 1) / 2, kx = Math.max(k, w / GW);
      for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { const sx0 = cx + (x - GW / 2) * kx, sy0 = b.y0 + y * k; let s = 0, m = 0;
        for (let yy = Math.floor(sy0); yy < sy0 + k; yy++) for (let xx = Math.floor(sx0); xx < sx0 + kx; xx++) { m++; if (xx >= b.x0 && xx <= b.x1 && yy <= b.y1 && yy >= 0) s += Math.min(1, a[yy * n + xx] / mx); }
        cell[y * GW + x] = s / m; } return cell; });
  }
  function digitScores(cell) {                  // best similarity per digit 0–9
    const v = norm(cell), best = new Float32Array(10).fill(-1);
    for (const p of PROTO) { let s = 0; for (let i = 0; i < v.length; i++) s += v[i] * p.v[i]; if (s > best[p.d]) best[p.d] = s; }
    return best;
  }
  function read(cells, allowed) {               // best number of the parts list for these digits
    const sc = cells.map(digitScores); let b = null, second = -1;
    for (const p of allowed) { const t = String(p); if (t.length !== cells.length) continue; let s = 0, lo = 1; for (let i = 0; i < t.length; i++) { const v = sc[i][+t[i]]; s += v; lo = Math.min(lo, v); } s = (s / t.length + lo) / 2; if (!b || s > b.s) { second = b ? b.s : second; b = { pos: p, s }; } else if (s > second) second = s; }
    // what the digits say without looking at the parts list
    const free = sc.map(v => v.indexOf(Math.max(...v))).join(''), fs = sc.reduce((s, v) => s + Math.max(...v), 0) / sc.length;
    return b && { ...b, margin: b.s - Math.max(0, second), free, fs };
  }

  /* gray: Uint8Array W×H, drawing the right way up · positions: numbers of the parts list
     → { found: [{ pos, x, y, sure }], missing: [pos], zone, r } with x, y from 0 to 1 */
  function recognize(gray, W, H, positions, { zone } = {}) {
    const allowed = [...new Set(positions.map(Number))].filter(p => p > 0 && p < 1000), lines = longLines(gray, W, H), z = zone || titleZone(gray, W, H, lines), tabs = tables(lines, W, H);
    const inZone = c => [z, ...tabs].some(t => c.x / W > t.x && c.x / W < t.x + t.w && c.y / H > t.y && c.y / H < t.y + t.h), other = new Map();
    let cs = circles(gray, W, H).filter(c => !inZone(c)), hits = [];
    for (const c of cs) { const cells = digitCells(gray, W, H, c); if (!cells) continue; const r = read(cells, allowed); if (r && r.s > 0.6) hits.push({ ...c, ring: c.s, ...r, cells }); else if (!r) hits.push({ ...c, ring: c.s, pos: 0, s: 0, fs: 0, cells }); }
    // balloons of one drawing have the same size
    const good = hits.filter(h => h.s > 0.8); let R = 0, bn = 0;
    for (const h of good) { const n = good.reduce((s, q) => s + (Math.abs(q.r - h.r) <= 1 ? q.s * Math.max(0.05, q.ring - 0.75) : 0), 0); if (n > bn) { bn = n; R = h.r; } }
    if (R) hits = hits.filter(h => Math.abs(h.r - R) <= Math.max(1.5, R * 0.14));
    // clearly another number than the parts list has: tell it, do not guess
    hits = hits.filter(h => { if (!h.pos) return false; if (h.free !== String(h.pos) && h.fs > 0.8 && h.fs - h.s > 0.07) { other.set(+h.free, (other.get(+h.free) || 0) + 1); return false; } return true; });
    const found = hits.map(h => ({ pos: h.pos, x: h.x / W, y: h.y / H, sure: h.s > 0.8 && h.free === String(h.pos), s: h.s })).filter(h => h.sure || h.s > 0.72);
    const have = new Set(found.map(f => f.pos));
    return { found, missing: allowed.filter(p => !have.has(p)), zone: z, tables: tabs, other: [...other.keys()].sort((a, b) => a - b), r: R / W, hits };
  }

  /* places for the numbers that could not be read: white paper, in rows, away from drawing, balloons and title block */
  function parking(gray, W, H, count, taken, z) {
    const step = Math.round(W * 0.03), rad = Math.round(step * 0.5), out = [], clean = [];
    for (let y = Math.round(H * 0.06); y < H * 0.95; y += step) for (let x = Math.round(W * 0.05); x < W * 0.95; x += step) {
      if (x / W > z.x - 0.015 && y / H > z.y - 0.02) continue;
      if (taken.some(t => Math.hypot(t.x * W - x, t.y * H - y) < step)) continue;
      let ink = 0; for (let v = -rad; v <= rad; v += 2) for (let u = -rad; u <= rad; u += 2) { const X = x + u, Y = y + v; if (X >= 0 && Y >= 0 && X < W && Y < H && gray[Y * W + X] < 200) ink++; }
      clean.push({ x, y, ink });
    }
    // longest rows first: the waiting balloons stand together, in order
    const rows = new Map(); for (const c of clean) if (!c.ink) (rows.get(c.y) || rows.set(c.y, []).get(c.y)).push(c);
    for (const r of [...rows.values()].sort((a, b) => b.length - a.length)) { for (const c of r) { if (out.length >= count) break; out.push(c); } if (out.length >= count) break; }
    for (const c of clean.filter(c => c.ink).sort((a, b) => a.ink - b.ink)) { if (out.length >= count) break; out.push(c); }
    return out.sort((a, b) => a.y - b.y || a.x - b.x).map(c => ({ x: c.x / W, y: c.y / H }));
  }
  /* smallest rectangle around the object and its balloons: without frame, title block, parts table and marks on the frame
     marks: balloons [{ x, y }] (0…1) → { x, y, w, h } (0…1) or null when nothing was found */
  function autoCrop(gray, W, H, { zone, marks = [] } = {}) {
    const lines = longLines(gray, W, H), z = zone || titleZone(gray, W, H, lines), dk = (x, y) => gray[y * W + x] < 170;
    // the drawn frame: the innermost line near each side that runs along most of the paper
    const run = (n, at) => { let k = 0; for (let i = 0; i < n; i += 2) if (at(i)) k++; return k / (n / 2); }, side = (n, m, at) => { let e = 0; for (let i = 0; i < n * 0.12; i++) if (run(m, j => at(i, j)) > 0.55) e = i + 1; return e; };
    const near = (a, b) => dk(a, b), L = side(W, H, (i, j) => near(i, j) || near(i + 1, j)), R = side(W, H, (i, j) => near(W - 1 - i, j) || near(W - 2 - i, j)), T = side(H, W, (i, j) => near(j, i) || near(j, i + 1)), B = side(H, W, (i, j) => near(j, H - 1 - i) || near(j, H - 2 - i));
    const pad = Math.round(W * 0.004), x0 = L + pad, x1 = W - 1 - R - pad, y0 = T + pad, y1 = H - 1 - B - pad, out = z.found !== false ? [z] : [];
    // title block: a line that ends at the right side of the frame, with an upright line from its left end down to the frame (or to another such block)
    let block = null; const low = lines.reduce((m, r) => r.x1 > W * 0.86 && r.x1 - r.x0 > W * 0.25 && r.y <= y1 ? Math.max(m, r.y) : m, 0), floor = Math.min(y1, low > H * 0.85 ? low : y1);
    for (const r of lines) {
      if (r.y < H * 0.6 || r.y > floor - H * 0.02 || r.x1 < W * 0.86 || r.x1 - r.x0 > W * 0.66 || r.x1 - r.x0 < W * 0.15 || (block && r.y >= block.y * H)) continue;
      for (const X of [r.x0, r.x0 + 1, r.x0 - 1]) { let n = 0, k = 0; const end = block && r.x0 > block.x * W - 4 ? block.y * H : floor - 2; for (let y = r.y + 2; y < end; y += 2) { k++; if (dk(X, y) || dk(X + 1, y)) n++; } if (k > 3 && n / k > 0.85) { block = { x: Math.min(r.x0, block ? block.x * W : W) / W - 0.004, y: r.y / H - 0.005 }; break; } }
    }
    if (block) { block.w = 1 - block.x; block.h = 1 - block.y; out.push(block); }
    // parts lists and other tables stand against the frame, the title block or each other (equal lines inside the object are no table)
    const at = (t, u) => t.x < u.x + u.w + 0.01 && u.x < t.x + t.w + 0.01 && t.y < u.y + u.h + 0.012 && u.y < t.y + t.h + 0.012, all = tables(lines, W, H), tabs = [];
    for (let more = true; more;) { more = false; for (const t of all) if (!tabs.includes(t) && (t.x * W < x0 + W * 0.02 || (t.x + t.w) * W > x1 - W * 0.02 || (block && at(t, block)) || tabs.some(u => at(t, u)))) { tabs.push(t); more = true; } }
    // exact size: from the first line, up and down as long as both side lines go on
    const tight = tabs.map(t => {
      const l = Math.round((t.x + 0.003) * W), r = Math.round((t.x + t.w - 0.003) * W), up = (x, y) => { for (let k = -2; k <= 2; k++) if (x + k >= 0 && x + k < W && dk(x + k, y)) return true; return false; };
      let a = Math.round((t.y + 0.025) * H), b = Math.round((t.y + t.h - 0.005) * H); for (let g = 0, y = a; y > 0 && g < 4; y--) if (up(l, y) && up(r, y)) { a = y; g = 0; } else g++; for (let g = 0, y = b; y < H && g < 4; y++) if (up(l, y) && up(r, y)) { b = y; g = 0; } else g++;
      return { x: (l - 2) / W, y: (a - 2) / H, w: (r - l + 5) / W, h: (b - a + 5) / H };
    });
    out.push(...tight);
    const c = Math.max(3, Math.round(W / 260)), cw = Math.ceil(W / c), ch = Math.ceil(H / c), cell = new Uint16Array(cw * ch);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (dk(x, y)) cell[((y / c) | 0) * cw + ((x / c) | 0)]++;
    for (const t of out) for (let y = Math.max(0, Math.floor(t.y * H / c)); y < Math.min(ch, (t.y + t.h) * H / c); y++) for (let x = Math.max(0, Math.floor(t.x * W / c)); x < Math.min(cw, (t.x + t.w) * W / c); x++) cell[y * cw + x] = 0;
    // things that hang together
    const seen = new Uint8Array(cw * ch), parts = [];
    for (let s = 0; s < cell.length; s++) {
      if (!cell[s] || seen[s]) continue; seen[s] = 1; const q = [s], p = { x0: cw, x1: 0, y0: ch, y1: 0, ink: 0 };
      while (q.length) { const k = q.pop(), x = k % cw, y = (k / cw) | 0; p.ink += cell[k]; p.x0 = Math.min(p.x0, x); p.x1 = Math.max(p.x1, x); p.y0 = Math.min(p.y0, y); p.y1 = Math.max(p.y1, y);
        for (let v = Math.max(0, y - 2); v <= Math.min(ch - 1, y + 2); v++) for (let u = Math.max(0, x - 2); u <= Math.min(cw - 1, x + 2); u++) { const m = v * cw + u; if (cell[m] && !seen[m]) { seen[m] = 1; q.push(m); } } }
      p.w = p.x1 - p.x0 + 1; p.h = p.y1 - p.y0 + 1; parts.push(p);
    }
    const edge = p => p.x0 * c <= x0 + c || p.x1 * c + c >= x1 - c || p.y0 * c <= y0 + c || p.y1 * c + c >= y1 - c, big = cw * 0.06;
    const ok = parts.filter(p => p.ink > 12 && !(edge(p) && Math.max(p.w, p.h) < cw * 0.05 && (p.w < cw * 0.03 || p.h < cw * 0.03)));
    if (!ok.length) return null;
    const gap = (a, b) => Math.max(0, a.x0 - b.x1, b.x0 - a.x1, a.y0 - b.y1, b.y0 - a.y1), main = ok.reduce((a, b) => b.ink > a.ink ? b : a), keep = new Set([main]);
    for (const p of ok) if (p.w > big && p.h > big * 0.6) keep.add(p);                       // other views and large parts
    for (let more = true; more;) { more = false; for (const p of ok) if (!keep.has(p) && [...keep].some(k => gap(p, k) < cw * 0.07)) { keep.add(p); more = true; } }   // small parts and balloons around them
    let a = W, b = 0, d = H, e = 0; for (const p of keep) { a = Math.min(a, p.x0 * c); b = Math.max(b, p.x1 * c + c); d = Math.min(d, p.y0 * c); e = Math.max(e, p.y1 * c + c); }
    for (const m of marks) { const x = m.x * W, y = m.y * H, r = W * 0.012; if (x > x0 && x < x1 && y > y0 && y < y1 && !out.some(t => m.x > t.x && m.x < t.x + t.w && m.y > t.y && m.y < t.y + t.h) && x > a - W * 0.04 && x < b + W * 0.04 && y > d - W * 0.04 && y < e + W * 0.04) { a = Math.min(a, x - r); b = Math.max(b, x + r); d = Math.min(d, y - r); e = Math.max(e, y + r); } }
    a = Math.max(0, a - pad); d = Math.max(0, d - pad); b = Math.min(W, b + pad); e = Math.min(H, e + pad);
    return { x: a / W, y: d / H, w: (b - a) / W, h: (e - d) / H, hide: [...(block ? [block] : []), ...tight] };
  }
  return { GW, GH, setPrototypes, addPrototype, recognize, parking, autoCrop, titleZone, circles, digitCells, read, digitScores, count: () => PROTO.length };
});
