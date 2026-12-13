// Interactive mapping editor: input crop rectangles + output warp control points.
import { evalSlice } from '../engine/mapping.js';

export class MappingEditor {
  constructor(app, ovIn, ovOut) {
    this.app = app;
    this.ovIn = ovIn;
    this.ovOut = ovOut;
    this.selectedId = null;
    this.selPoint = -1;
    this.selMask = null;   // selected output mask id
    this.target = 'slice'; // what the arrows / Delete act on: 'slice' | 'mask' | 'smask' (input mask of the slice)
    this.selMPoint = -1;   // selected point of the output mask / of the slice's input mask
    this.drag = null;
    this.bind(ovOut, 'out');
    this.bind(ovIn, 'in');
    window.addEventListener('keydown', (e) => this.onKey(e));
  }

  get mapping() { return this.app.project.mapping; }
  get slice() { return this.mapping.slices.find((s) => s.id === this.selectedId) || null; }
  get masks() { return (this.mapping.masks ||= []); }
  get mask() { return this.masks.find((m) => m.id === this.selMask) || null; }
  select(id) { this.selectedId = id; this.selPoint = -1; this.target = 'slice'; this.app.onMappingSelect?.(); }
  selectMask(id) { this.selMask = id; this.selMPoint = -1; this.target = id ? 'mask' : 'slice'; this.app.onMappingSelect?.(); }
  // double-click: a new point on the polygon edge nearest the cursor
  insertPoint(pts, x, y, ax = 1) {
    let best = 0, bd = 1e9;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const ex = (b[0] - a[0]) * ax, ey = b[1] - a[1], qx = (x - a[0]) * ax, qy = y - a[1];
      const t = Math.max(0, Math.min(1, (qx * ex + qy * ey) / (ex * ex + ey * ey || 1e-9)));
      const d = Math.hypot(qx - ex * t, qy - ey * t);
      if (d < bd) { bd = d; best = i; }
    }
    if (pts.length >= 32) return -1;
    pts.splice(best + 1, 0, [x, y]);
    return best + 1;
  }
  changed(structural = false) { this.mapping.version++; if (structural) this.app.onMappingSelect?.(); }

  sizeCanvas(c) {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(c.clientWidth * dpr), hh = Math.round(c.clientHeight * dpr);
    if (c.width !== w || c.height !== hh) { c.width = w; c.height = hh; }
    return dpr;
  }

  norm(c, e) {
    const r = c.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, r];
  }

  bind(c, kind) {
    c.addEventListener('pointerdown', (e) => {
      const [x, y, r] = this.norm(c, e);
      const tol = 9 / r.width, tolY = 9 / r.height;
      this.drag = null;
      // output masks: points of the selected mask first
      const mOrder = [...this.masks].sort((a, b) => (a.id === this.selMask ? -1 : b.id === this.selMask ? 1 : 0));
      if (kind === 'out') {
        const mk = this.target === 'mask' && this.mask;
        if (mk) { const i = mk.points.findIndex((p) => Math.abs(p[0] - x) < tol && Math.abs(p[1] - y) < tolY); if (i >= 0) { this.selMPoint = i; this.drag = { kind: 'mpoint', pts: mk.points, i, x0: x, y0: y, p0: [...mk.points[i]] }; } }
      }
      if (kind === 'out' && !this.drag) {
        // points: selected slice first, then others
        const order = [...this.mapping.slices].sort((a, b) => (a.id === this.selectedId ? -1 : b.id === this.selectedId ? 1 : 0));
        for (const s of order) {
          const i = s.points.findIndex((p) => Math.abs(p[0] - x) < tol && Math.abs(p[1] - y) < tolY);
          if (i >= 0) {
            if (s.id !== this.selectedId || this.target !== 'slice') this.select(s.id);
            this.selPoint = i;
            this.drag = { kind: 'point', s, i, x0: x, y0: y, p0: [...s.points[i]] };
            break;
          }
        }
        if (!this.drag) for (const m of mOrder) {
          const i = m.points.findIndex((p) => Math.abs(p[0] - x) < tol && Math.abs(p[1] - y) < tolY);
          if (i >= 0) { if (m.id !== this.selMask || this.target !== 'mask') this.selectMask(m.id); this.selMPoint = i; this.drag = { kind: 'mpoint', pts: m.points, i, x0: x, y0: y, p0: [...m.points[i]] }; break; }
        }
        if (!this.drag) {
          const m = this.target === 'mask' && this.mask && inPoly(this.mask.points, x, y) ? this.mask : null;
          if (m) { if (m.id !== this.selMask || this.target !== 'mask') this.selectMask(m.id); this.selMPoint = -1; this.drag = { kind: 'mmove', obj: m, x0: x, y0: y, pts: m.points.map((p) => [...p]) }; }
        }
        if (!this.drag) {
          const hit = [...this.mapping.slices].reverse().find((s) => this.insideOut(s, x, y));
          if (hit) {
            if (hit.id !== this.selectedId || this.target !== 'slice') this.select(hit.id);
            this.selPoint = -1;
            this.drag = { kind: 'move', s: hit, x0: x, y0: y, pts: hit.points.map((p) => [...p]) };
          }
        }
      } else if (kind === 'in') {
        const sm = this.slice && this.slice.mask;
        if (sm) { const i = sm.points.findIndex((p) => Math.abs(p[0] - x) < tol && Math.abs(p[1] - y) < tolY); if (i >= 0) { this.target = 'smask'; this.selMPoint = i; this.drag = { kind: 'mpoint', pts: sm.points, i, x0: x, y0: y, p0: [...sm.points[i]] }; } }
        if (this.drag) { /* a mask point */ } else {
        const order = [...this.mapping.slices].sort((a, b) => (a.id === this.selectedId ? -1 : b.id === this.selectedId ? 1 : 0));
        for (const s of order) {
          const R = s.input;
          const corners = [[R.x, R.y], [R.x + R.w, R.y], [R.x + R.w, R.y + R.h], [R.x, R.y + R.h]];
          const ci = corners.findIndex((p) => Math.abs(p[0] - x) < tol && Math.abs(p[1] - y) < tolY);
          if (ci >= 0) { if (s.id !== this.selectedId) this.select(s.id); this.drag = { kind: 'corner', s, ci, r0: { ...R } }; break; }
        }
        if (!this.drag) {
          const hit = [...this.mapping.slices].reverse().find((s) => x >= s.input.x && x <= s.input.x + s.input.w && y >= s.input.y && y <= s.input.y + s.input.h);
          if (hit) { if (hit.id !== this.selectedId) this.select(hit.id); this.drag = { kind: 'rect', s: hit, x0: x, y0: y, r0: { ...hit.input }, mpts: hit.mask ? hit.mask.points.map((p) => [...p]) : null }; }
        }
        }
      }
      if (this.drag) { c.setPointerCapture(e.pointerId); this.drag.fine = e.shiftKey; }
    });
    c.addEventListener('dblclick', (e) => {
      const [x, y, r] = this.norm(c, e);
      const ax = r.width / r.height;
      if (kind === 'out' && this.target === 'mask' && this.mask) { this.selMPoint = this.insertPoint(this.mask.points, x, y, ax); this.changed(true); }
      else if (kind === 'in' && this.slice && this.slice.mask) { this.target = 'smask'; this.selMPoint = this.insertPoint(this.slice.mask.points, x, y, ax); this.changed(true); }
    });
    c.addEventListener('pointermove', (e) => {
      const d = this.drag;
      if (!d) { c.style.cursor = 'default'; return; }
      let [x, y] = this.norm(c, e);
      const k = e.shiftKey ? 0.15 : 1;
      const dx = (x - (d.x0 ?? x)) * k, dy = (y - (d.y0 ?? y)) * k;
      if (d.kind === 'mpoint') { d.pts[d.i][0] = d.p0[0] + (x - d.x0) * k; d.pts[d.i][1] = d.p0[1] + (y - d.y0) * k; }
      else if (d.kind === 'mmove') { d.obj.points.splice(0, d.obj.points.length, ...d.pts.map((p) => [p[0] + dx, p[1] + dy])); }
      else if (d.kind === 'point') { d.s.points[d.i] = [d.p0[0] + (x - d.x0) * k, d.p0[1] + (y - d.y0) * k]; }
      else if (d.kind === 'move') { d.s.points = d.pts.map((p) => [p[0] + dx, p[1] + dy]); }
      else if (d.kind === 'rect') {
        const R = d.s.input;
        R.x = clamp(d.r0.x + dx, 0, 1 - R.w); R.y = clamp(d.r0.y + dy, 0, 1 - R.h);
        // the input mask moves with its slice
        if (d.mpts && d.s.mask) d.s.mask.points = d.mpts.map((p) => [p[0] + R.x - d.r0.x, p[1] + R.y - d.r0.y]);
      } else if (d.kind === 'corner') {
        x = clamp(x, 0, 1); y = clamp(y, 0, 1);
        const r0 = d.r0; let x0 = r0.x, y0 = r0.y, x1 = r0.x + r0.w, y1 = r0.y + r0.h;
        if (d.ci === 0 || d.ci === 3) x0 = x; else x1 = x;
        if (d.ci === 0 || d.ci === 1) y0 = y; else y1 = y;
        d.s.input = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.max(0.01, Math.abs(x1 - x0)), h: Math.max(0.01, Math.abs(y1 - y0)) };
      }
      this.changed();
    });
    c.addEventListener('pointerup', () => { if (this.drag) { this.drag = null; this.app.onMappingSelect?.(); } });
  }

  onKey(e) {
    if (!document.body.classList.contains('mode-map')) return;
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
    // Delete: remove the chosen mask point (a polygon keeps at least 3)
    const mpts = this.target === 'mask' ? this.mask?.points : this.target === 'smask' ? this.slice?.mask?.points : null;
    if ((e.key === 'Delete' || e.key === 'Backspace') && mpts && this.selMPoint >= 0 && mpts.length > 3) { e.preventDefault(); mpts.splice(this.selMPoint, 1); this.selMPoint = -1; this.changed(true); return; }
    if (mpts && /^Arrow/.test(e.key)) {
      e.preventDefault();
      const v2 = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      const { w, h } = this.app.project.resolution, st = e.shiftKey ? 10 : 1;
      const list = this.selMPoint >= 0 ? [mpts[this.selMPoint]] : mpts;
      for (const p of list) { p[0] += (v2[0] * st) / w; p[1] += (v2[1] * st) / h; }
      this.changed();
      return;
    }
    const s = this.slice;
    if (!s) return;
    const map = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const v = map[e.key];
    if (!v) return;
    e.preventDefault();
    const { w, h } = this.app.project.resolution;
    const step = e.shiftKey ? 10 : 1;
    const dx = (v[0] * step) / w, dy = (v[1] * step) / h;
    if (this.selPoint >= 0) { const p = s.points[this.selPoint]; p[0] += dx; p[1] += dy; }
    else s.points = s.points.map((p) => [p[0] + dx, p[1] + dy]);
    this.changed();
  }

  outline(s, n = 20) {
    const pts = [];
    for (let i = 0; i <= n; i++) pts.push(evalSlice(s, i / n, 0));
    for (let i = 1; i <= n; i++) pts.push(evalSlice(s, 1, i / n));
    for (let i = n - 1; i >= 0; i--) pts.push(evalSlice(s, i / n, 1));
    for (let i = n - 1; i > 0; i--) pts.push(evalSlice(s, 0, i / n));
    return pts;
  }

  insideOut(s, x, y) {
    const poly = this.outline(s, 12);
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  draw() {
    this.drawOut();
    this.drawIn();
  }

  drawOut() {
    const c = this.ovOut;
    const dpr = this.sizeCanvas(c);
    const g = c.getContext('2d');
    const W = c.width, H = c.height;
    g.clearRect(0, 0, W, H);
    for (const s of this.mapping.slices) {
      const sel = s.id === this.selectedId;
      g.lineWidth = (sel ? 1.5 : 1) * dpr;
      g.strokeStyle = sel ? '#ffffff' : s.enabled ? '#9a9a9aaa' : '#555a';
      // interior grid
      g.beginPath();
      const n = 24;
      for (let gi = 1; gi < s.cols - 1 || gi < 4; gi++) {
        const t = gi / Math.max(s.cols - 1, 4);
        if (t >= 1) break;
        for (let k = 0; k <= n; k++) { const p = evalSlice(s, t, k / n); k ? g.lineTo(p[0] * W, p[1] * H) : g.moveTo(p[0] * W, p[1] * H); }
      }
      for (let gj = 1; gj < s.rows - 1 || gj < 4; gj++) {
        const t = gj / Math.max(s.rows - 1, 4);
        if (t >= 1) break;
        for (let k = 0; k <= n; k++) { const p = evalSlice(s, k / n, t); k ? g.lineTo(p[0] * W, p[1] * H) : g.moveTo(p[0] * W, p[1] * H); }
      }
      g.globalAlpha = 0.35; g.stroke(); g.globalAlpha = 1;
      g.beginPath();
      this.outline(s).forEach((p, i) => (i ? g.lineTo(p[0] * W, p[1] * H) : g.moveTo(p[0] * W, p[1] * H)));
      g.closePath(); g.stroke();
      // label
      const c0 = s.points[0];
      g.fillStyle = sel ? '#ffffff' : '#d0d0d0';
      g.font = `${11 * dpr}px 'Share Tech', Segoe UI, sans-serif`;
      g.fillText(s.name, c0[0] * W + 6 * dpr, c0[1] * H + 14 * dpr);
      // points
      s.points.forEach((p, i) => {
        g.beginPath();
        g.arc(p[0] * W, p[1] * H, (sel ? 5 : 3.5) * dpr, 0, Math.PI * 2);
        g.fillStyle = sel && i === this.selPoint ? '#fff' : sel ? '#ffffff' : '#9a9a9a';
        g.fill();
      });
    }
    for (const m of this.masks) this.drawPoly(g, m.points, W, H, dpr, this.target === 'mask' && m.id === this.selMask, this.selMPoint, m.enabled ? '#ff5a5a' : '#777777', m.name, m.invert);
  }

  // a mask polygon: dashed outline, points as squares
  drawPoly(g, pts, W, H, dpr, sel, selPt, col, name, invert) {
    if (!pts || pts.length < 2) return;
    g.save();
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p[0] * W, p[1] * H) : g.moveTo(p[0] * W, p[1] * H)));
    g.closePath();
    g.fillStyle = col + (sel ? '22' : '12');
    if (invert) { g.rect(0, 0, W, H); g.fill('evenodd'); } else g.fill();
    g.setLineDash([5 * dpr, 4 * dpr]);
    g.lineWidth = (sel ? 1.5 : 1) * dpr;
    g.strokeStyle = col + (sel ? 'ff' : '99');
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p[0] * W, p[1] * H) : g.moveTo(p[0] * W, p[1] * H)));
    g.closePath(); g.stroke();
    g.setLineDash([]);
    if (name) { g.fillStyle = col; g.font = `${10 * dpr}px 'Share Tech', Segoe UI, sans-serif`; g.fillText(name + (invert ? ' (inverted)' : ''), pts[0][0] * W + 6 * dpr, pts[0][1] * H - 6 * dpr); }
    if (sel) pts.forEach((p, i) => { const r = (i === selPt ? 5 : 3.5) * dpr; g.fillStyle = i === selPt ? '#fff' : col; g.fillRect(p[0] * W - r, p[1] * H - r, r * 2, r * 2); });
    g.restore();
  }

  drawIn() {
    const c = this.ovIn;
    const dpr = this.sizeCanvas(c);
    const g = c.getContext('2d');
    const W = c.width, H = c.height;
    g.clearRect(0, 0, W, H);
    for (const s of this.mapping.slices) {
      const sel = s.id === this.selectedId;
      const R = s.input;
      g.lineWidth = (sel ? 1.5 : 1) * dpr;
      g.strokeStyle = sel ? '#ffffff' : '#9a9a9aaa';
      g.fillStyle = sel ? '#ffffff18' : '#9a9a9a10';
      g.fillRect(R.x * W, R.y * H, R.w * W, R.h * H);
      g.strokeRect(R.x * W, R.y * H, R.w * W, R.h * H);
      g.fillStyle = sel ? '#ffffff' : '#d0d0d0';
      g.font = `${11 * dpr}px 'Share Tech', Segoe UI, sans-serif`;
      g.fillText(s.name, R.x * W + 6 * dpr, R.y * H + 14 * dpr);
      if (sel) for (const [x, y] of [[R.x, R.y], [R.x + R.w, R.y], [R.x + R.w, R.y + R.h], [R.x, R.y + R.h]]) {
        g.fillStyle = '#ffffff'; g.fillRect(x * W - 4 * dpr, y * H - 4 * dpr, 8 * dpr, 8 * dpr);
      }
      if (s.mask) this.drawPoly(g, s.mask.points, W, H, dpr, sel, this.target === 'smask' ? this.selMPoint : -1, '#ffb347', sel ? 'mask' : '', s.mask.invert);
    }
  }
}

function inPoly(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
