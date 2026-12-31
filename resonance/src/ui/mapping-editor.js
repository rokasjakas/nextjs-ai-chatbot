// Interactive mapping editor: input crop rectangles + output warp control points.
import { evalSlice } from '../engine/mapping.js';

export class MappingEditor {
  constructor(app, ovIn, ovOut) {
    this.app = app;
    this.ovIn = ovIn;
    this.ovOut = ovOut;
    this.selectedId = null;  // the main one of the chosen slices (its values are shown on the right)
    this.sel = new Set();    // ids of all the chosen slices, see picked
    this.selPoint = -1;
    this.selMask = null;   // selected output mask id
    this.target = 'slice'; // what the arrows / Delete act on: 'slice' | 'mask' | 'smask' (input mask of the slice)
    this.selMPoint = -1;   // selected point of the output mask / of the slice's input mask
    this.drag = null;
    this.guides = null;    // snap guide lines shown while dragging
    this.warp = localStorage.getItem('resonance.aoWarp') === '1';   // Output Transformation: false = corners resize the slice, true = every point bends it
    // grid / snapping (a preference of this computer, shared by all projects)
    let gs = {}; try { gs = JSON.parse(localStorage.getItem(GRID_KEY)) || {}; } catch (_) { /* defaults */ }
    this.grid = { show: true, size: 40, snapGrid: false, snapPts: true, tol: 10, ...gs };
    this.bind(ovOut, 'out');
    this.bind(ovIn, 'in');
    window.addEventListener('keydown', (e) => this.onKey(e));
  }

  get mapping() { return this.app.project.mapping; }
  get slice() { return this.mapping.slices.find((s) => s.id === this.selectedId) || null; }
  get masks() { return (this.mapping.masks ||= []); }
  get mask() { return this.masks.find((m) => m.id === this.selMask) || null; }
  // all the chosen slices of this screen, in the order of the list
  get picked() {
    const m = this.target === 'screen' || this.target === 'mask' ? null : this.slice; if (!m) return [];
    return this.sel.has(m.id) ? this.mapping.slices.filter((s) => this.sel.has(s.id)) : [m];
  }
  select(id) { this.selectMany([id], id); }
  selectMany(ids, main = ids[ids.length - 1]) { this.sel = new Set(ids); this.selectedId = main; this.selPoint = -1; this.target = 'slice'; this.app.onMappingSelect?.(); }
  // Ctrl + click: add the slice to the chosen ones, or take it out
  toggle(id) {
    const p = this.picked.map((s) => s.id), rest = p.filter((x) => x !== id);
    if (rest.length === p.length) this.selectMany([...p, id], id); else if (rest.length) this.selectMany(rest, rest.includes(this.selectedId) ? this.selectedId : undefined);
  }
  // Shift + click in the list: everything from the main one to this one
  selectTo(id) {
    const L = this.mapping.slices, a = this.picked.length ? L.indexOf(this.slice) : -1, b = L.findIndex((s) => s.id === id); if (a < 0) return this.select(id);
    this.selectMany(L.slice(Math.min(a, b), Math.max(a, b) + 1).map((s) => s.id), this.selectedId);
  }
  // a slice is pressed in a view: one of several chosen ones keeps them all; with Ctrl / Shift the click or the drag decides
  press(s, kind, mod) {
    if (mod) return;
    if (!this.picked.includes(s)) { this.select(s.id); return; }
    if (this.selectedId === s.id && !(kind === 'out' && this.target !== 'slice')) return;
    this.selectedId = s.id; this.selPoint = -1; this.target = 'slice'; this.app.onMappingSelect?.();
  }
  // the pressed slice really moves now: with all the chosen ones, or with copies of them (Ctrl)
  begin(d) {
    if (d.s && d.mod && !this.picked.includes(d.s)) this.select(d.s.id);
    if (d.kind === 'point') this.selPoint = d.i;
    if (d.kind === 'move' || d.kind === 'rect') {
      if (d.copy) { const from = this.picked, i = from.indexOf(d.s), to = this.app.sliceClones(from); d.s = to[i]; this.selectMany(to.map((s) => s.id), d.s.id); }
      d.group = this.picked.map((s) => ({ s, pts: s.points.map((p) => [...p]), r0: { ...s.input }, mpts: s.mask ? s.mask.points.map((p) => [...p]) : null }));
      d.pts = d.group.flatMap((o) => o.pts);
      const x = Math.min(...d.group.map((o) => o.r0.x)), y = Math.min(...d.group.map((o) => o.r0.y));
      d.r0 = { x, y, w: Math.max(...d.group.map((o) => o.r0.x + o.r0.w)) - x, h: Math.max(...d.group.map((o) => o.r0.y + o.r0.h)) - y };   // the box round all of them
    }
    d.targets = d.kind === 'box' ? [] : this.snapTargets(d.view, d);
  }
  setWarp(v) { this.warp = v; this.selPoint = -1; localStorage.setItem('resonance.aoWarp', v ? '1' : '0'); }
  // the box round the points of a slice on the output, and its corners (clockwise from the top left)
  outBox(s) {
    const X = s.points.map((p) => p[0]), Y = s.points.map((p) => p[1]), x = Math.min(...X), y = Math.min(...Y);
    return { x, y, w: Math.max(...X) - x, h: Math.max(...Y) - y };
  }
  corners(R) { return [[R.x, R.y], [R.x + R.w, R.y], [R.x + R.w, R.y + R.h], [R.x, R.y + R.h]]; }
  // is the slice bent, so that its box is not its outline?
  bent(s, R = this.outBox(s)) {
    const n = s.cols, m = s.rows;
    return s.points.some((p, i) => Math.abs(p[0] - R.x - (R.w * (i % n)) / (n - 1)) > 1e-4 || Math.abs(p[1] - R.y - (R.h * Math.floor(i / n)) / (m - 1)) > 1e-4);
  }
  // box r0 with its corner ci pulled to x, y: the opposite corner stays. keep = same proportions (never outside 0..1 when inside)
  resized(r0, ci, x, y, keep, inside) {
    const left = ci === 0 || ci === 3, top = ci < 2, ax = left ? r0.x + r0.w : r0.x, ay = top ? r0.y + r0.h : r0.y;
    if (keep && r0.w > 1e-6 && r0.h > 1e-6) {
      const sx = left ? -1 : 1, sy = top ? -1 : 1;
      let k = Math.max(((x - ax) * sx) / r0.w, ((y - ay) * sy) / r0.h, 0.01 / Math.min(r0.w, r0.h));
      if (inside) k = Math.min(k, (left ? ax : 1 - ax) / r0.w, (top ? ay : 1 - ay) / r0.h);
      x = ax + sx * r0.w * k; y = ay + sy * r0.h * k;
    }
    return { x: Math.min(ax, x), y: Math.min(ay, y), w: Math.max(0.01, Math.abs(x - ax)), h: Math.max(0.01, Math.abs(y - ay)) };
  }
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
  saveGrid() { localStorage.setItem(GRID_KEY, JSON.stringify(this.grid)); }
  // fixed things a dragged point can snap to: other points / input rectangles, the edges and the centre of the view
  snapTargets(kind, d) {
    const T = [[0, 0], [0.5, 0.5], [1, 1]];
    if (kind === 'out') {
      for (const sl of this.mapping.slices) {
        if (d.kind === 'move' ? d.group.some((o) => o.s === sl) : d.kind === 'ocorner' && sl === d.s) continue;
        sl.points.forEach((p, i) => { if (!(d.kind === 'point' && sl === d.s && i === d.i)) T.push(p); });
      }
      for (const m of this.masks) {
        if (d.kind === 'mmove' && m === d.obj) continue;
        m.points.forEach((p, i) => { if (!(d.kind === 'mpoint' && m.points === d.pts && i === d.i)) T.push(p); });
      }
    } else {
      for (const sl of this.mapping.slices) {
        if (d.kind === 'corner' ? sl === d.s : d.group?.some((o) => o.s === sl)) continue;
        const R = sl.input; T.push([R.x, R.y], [R.x + R.w, R.y + R.h], [R.x + R.w / 2, R.y + R.h / 2]);
      }
      const sm = this.slice?.mask;
      if (sm) sm.points.forEach((p, i) => { if (!(d.kind === 'mpoint' && sm.points === d.pts && i === d.i)) T.push(p); });
      if (d.kind === 'corner') { const R = d.r0; T.push(d.ci === 0 || d.ci === 3 ? [R.x + R.w, NaN] : [R.x, NaN], d.ci < 2 ? [NaN, R.y + R.h] : [NaN, R.y]); }
    }
    return T;
  }
  // nearest snap on one axis: returns [value, guide or null]
  snap1(v, ax, d) {
    const G = this.grid, tol = d.tol[ax];
    let best = v, bd = tol, guide = null;
    if (G.snapPts) for (const t of d.targets) { const q = t[ax]; if (Math.abs(q - v) < bd) { bd = Math.abs(q - v); best = q; guide = q; } }
    if (G.snapGrid) {
      const res = d.view === 'out' ? this.app.project.outRes : this.app.project.resolution, st = Math.max(1, G.size) / (ax ? res.h : res.w);
      const q = Math.round(v / st) * st;
      if (Math.abs(q - v) < bd) { bd = Math.abs(q - v); best = q; guide = q; }
    }
    return [best, guide];
  }
  snapXY(x, y, d, alt) {
    if (alt || !(this.grid.snapGrid || this.grid.snapPts)) { this.guides = null; return [x, y]; }
    const [sx, gx] = this.snap1(x, 0, d), [sy, gy] = this.snap1(y, 1, d);
    this.guides = { kind: d.view, x: gx, y: gy };
    return [sx, sy];
  }
  // a moving group of points: shift dx / dy so the closest one lands on a snap
  snapShift(pts, dx, dy, d, alt) {
    if (alt || !(this.grid.snapGrid || this.grid.snapPts)) { this.guides = null; return [dx, dy]; }
    let cx = 0, cy = 0, bx = Infinity, by = Infinity, gx = null, gy = null;
    for (const p of pts) {
      const [sx, g1] = this.snap1(p[0] + dx, 0, d), [sy, g2] = this.snap1(p[1] + dy, 1, d);
      if (g1 !== null && Math.abs(sx - p[0] - dx) < bx) { bx = Math.abs(sx - p[0] - dx); cx = sx - p[0] - dx; gx = g1; }
      if (g2 !== null && Math.abs(sy - p[1] - dy) < by) { by = Math.abs(sy - p[1] - dy); cy = sy - p[1] - dy; gy = g2; }
    }
    this.guides = { kind: d.view, x: gx, y: gy };
    return [dx + cx, dy + cy];
  }
  changed(structural = false) { this.mapping.version++; if (structural) this.app.onMappingSelect?.(); }

  sizeCanvas(c) {
    const dpr = Math.min(window.devicePixelRatio || 1, 4096 / Math.max(1, c.clientWidth, c.clientHeight));   // (zoomed in far: not sharper than 4096 px)
    const w = Math.round(c.clientWidth * dpr), hh = Math.round(c.clientHeight * dpr);
    if (c.width !== w || c.height !== hh) { c.width = w; c.height = hh; }
    return dpr;
  }

  norm(c, e) {
    const r = c.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, r];
  }

  bind(c, kind) {
    // right-click a slice: duplicate / copy / paste / delete (menu built by the app)
    c.addEventListener('contextmenu', (e) => {
      e.preventDefault(); this.drag = null;
      const [x, y] = this.norm(c, e);
      const rev = [...this.mapping.slices].reverse();
      const hit = kind === 'out'
        ? (rev.find((s) => s.points.some((p) => Math.hypot(p[0] - x, p[1] - y) < 0.02)) || rev.find((s) => this.insideOut(s, x, y)))
        : rev.find((s) => x >= s.input.x && x <= s.input.x + s.input.w && y >= s.input.y && y <= s.input.y + s.input.h);
      this.app.sliceMenu?.(e, hit || null);
    });
    c.addEventListener('pointerdown', (e) => {
      if (e.button === 2) return;
      const [x, y, r] = this.norm(c, e);
      const mod = e.ctrlKey || e.metaKey || e.shiftKey;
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
        if (!this.warp) for (const s of order) {
          const R = this.outBox(s); if (!this.picked.includes(s) && this.bent(s, R)) continue;   // (its corners are only shown when it is chosen)
          const ci = this.corners(R).findIndex((p) => Math.abs(p[0] - x) < tol && Math.abs(p[1] - y) < tolY);
          if (ci >= 0) { this.press(s, kind, mod); this.selPoint = -1; this.drag = { kind: 'ocorner', s, ci, x0: x, y0: y, r0: R, pts: s.points.map((p) => [...p]) }; break; }
        }
        else for (const s of order) {
          const i = s.points.findIndex((p) => Math.abs(p[0] - x) < tol && Math.abs(p[1] - y) < tolY);
          if (i >= 0) {
            this.press(s, kind, mod);
            if (!mod) this.selPoint = i;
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
            this.press(hit, kind, mod);
            this.selPoint = -1;
            this.drag = { kind: 'move', s: hit, x0: x, y0: y };
          }
        }
      } else if (kind === 'in') {
        const sm = this.slice && this.slice.mask;
        if (sm) { const i = sm.points.findIndex((p) => Math.abs(p[0] - x) < tol && Math.abs(p[1] - y) < tolY); if (i >= 0) { this.target = 'smask'; this.selMPoint = i; this.drag = { kind: 'mpoint', pts: sm.points, i, x0: x, y0: y, p0: [...sm.points[i]] }; } }
        if (this.drag) { /* a mask point */ } else {
        const order = [...this.mapping.slices].sort((a, b) => (a.id === this.selectedId ? -1 : b.id === this.selectedId ? 1 : 0));
        for (const s of order) {
          const R = s.input;
          const ci = this.corners(R).findIndex((p) => Math.abs(p[0] - x) < tol && Math.abs(p[1] - y) < tolY);
          if (ci >= 0) { this.press(s, kind, mod); this.drag = { kind: 'corner', s, ci, r0: { ...R } }; break; }
        }
        if (!this.drag) {
          const hit = [...this.mapping.slices].reverse().find((s) => x >= s.input.x && x <= s.input.x + s.input.w && y >= s.input.y && y <= s.input.y + s.input.h);
          if (hit) { this.press(hit, kind, mod); this.drag = { kind: 'rect', s: hit, x0: x, y0: y }; }
        }
        }
      }
      // an empty place: a frame that chooses every slice it touches
      this.drag ||= { kind: 'box', x0: x, y0: y, x, y };
      {
        c.setPointerCapture(e.pointerId); this.drag.mod = mod; this.drag.copy = e.ctrlKey || e.metaKey; this.drag.at = [e.clientX, e.clientY];
        this.drag.view = kind; this.drag.tol = [this.grid.tol / r.width, this.grid.tol / r.height];
      }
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
      if (!d.moved) { if (Math.hypot(e.clientX - d.at[0], e.clientY - d.at[1]) < 3) return; d.moved = true; this.begin(d); }
      let [x, y] = this.norm(c, e);
      if (d.kind === 'box') { d.x = x; d.y = y; return; }
      const k = e.shiftKey ? 0.15 : 1;
      let dx = (x - (d.x0 ?? x)) * k, dy = (y - (d.y0 ?? y)) * k;
      const alt = e.altKey; // Alt = no snapping
      if (d.kind === 'mpoint') { const q = this.snapXY(d.p0[0] + dx, d.p0[1] + dy, d, alt); d.pts[d.i][0] = q[0]; d.pts[d.i][1] = q[1]; }
      else if (d.kind === 'mmove') { [dx, dy] = this.snapShift(d.pts, dx, dy, d, alt); d.obj.points.splice(0, d.obj.points.length, ...d.pts.map((p) => [p[0] + dx, p[1] + dy])); }
      else if (d.kind === 'point') { d.s.points[d.i] = this.snapXY(d.p0[0] + dx, d.p0[1] + dy, d, alt); }
      else if (d.kind === 'ocorner') {
        const r0 = d.r0, c0 = this.corners(r0)[d.ci], q = this.snapXY(c0[0] + x - d.x0, c0[1] + y - d.y0, d, alt), R = this.resized(r0, d.ci, q[0], q[1], e.shiftKey);
        d.s.points = d.pts.map((p) => [R.x + (r0.w > 1e-6 ? (p[0] - r0.x) / r0.w : 0.5) * R.w, R.y + (r0.h > 1e-6 ? (p[1] - r0.y) / r0.h : 0.5) * R.h]);
      }
      else if (d.kind === 'move') { [dx, dy] = this.snapShift(d.pts, dx, dy, d, alt); for (const o of d.group) o.s.points = o.pts.map((p) => [p[0] + dx, p[1] + dy]); }
      else if (d.kind === 'rect') {
        const r0 = d.r0;
        [dx, dy] = this.snapShift([[r0.x, r0.y], [r0.x + r0.w, r0.y + r0.h], [r0.x + r0.w / 2, r0.y + r0.h / 2]], dx, dy, d, alt);
        dx = clamp(r0.x + dx, 0, 1 - r0.w) - r0.x; dy = clamp(r0.y + dy, 0, 1 - r0.h) - r0.y;
        for (const o of d.group) {
          o.s.input.x = o.r0.x + dx; o.s.input.y = o.r0.y + dy;
          if (o.mpts && o.s.mask) o.s.mask.points = o.mpts.map((p) => [p[0] + dx, p[1] + dy]);   // the input mask moves with its slice
        }
      } else if (d.kind === 'corner') {
        [x, y] = this.snapXY(clamp(x, 0, 1), clamp(y, 0, 1), d, alt);
        d.s.input = this.resized(d.r0, d.ci, x, y, e.shiftKey, true);
      }
      this.changed();
    });
    c.addEventListener('pointerup', () => {
      const d = this.drag; this.guides = null; if (!d) return;
      this.drag = null;
      if (d.kind === 'box') {
        const was = this.picked.map((s) => s.id);
        if (d.moved) {
          const x0 = Math.min(d.x0, d.x), x1 = Math.max(d.x0, d.x), y0 = Math.min(d.y0, d.y), y1 = Math.max(d.y0, d.y);
          const hit = this.mapping.slices.filter((s) => { const P = kind === 'out' ? this.outline(s, 8) : [[s.input.x, s.input.y], [s.input.x + s.input.w, s.input.y + s.input.h]], X = P.map((p) => p[0]), Y = P.map((p) => p[1]); return Math.min(...X) < x1 && Math.max(...X) > x0 && Math.min(...Y) < y1 && Math.max(...Y) > y0; }).map((s) => s.id);
          if (hit.length) this.selectMany(d.mod ? [...new Set([...was, ...hit])] : hit, hit[0]);
        } else if (!d.mod && was.length > 1) this.select(this.selectedId);
        return;
      }
      // only a click: with Ctrl / Shift add or take out, else this one alone
      if (!d.moved && d.s && d.mod) { this.toggle(d.s.id); return; }
      if (!d.moved && (d.kind === 'move' || d.kind === 'rect') && this.picked.length > 1) { this.select(d.s.id); return; }
      this.app.onMappingSelect?.();
    });
  }

  onKey(e) {
    if (!document.body.classList.contains('mode-map')) return;
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
    if ((e.ctrlKey || e.metaKey) && this.app.advOut.key(e)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (e.key === 'F2') { e.preventDefault(); this.app.advOut.renameSel(); return; }
    // Delete: remove the chosen mask point (a polygon keeps at least 3)
    const mpts = this.target === 'mask' ? this.mask?.points : this.target === 'smask' ? this.slice?.mask?.points : null;
    if ((e.key === 'Delete' || e.key === 'Backspace') && mpts && this.selMPoint >= 0 && mpts.length > 3) { e.preventDefault(); mpts.splice(this.selMPoint, 1); this.selMPoint = -1; this.changed(true); return; }
    if (mpts && /^Arrow/.test(e.key)) {
      e.preventDefault();
      const v2 = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      const { w, h } = this.target === 'mask' ? this.app.project.outRes : this.app.project.resolution, st = e.shiftKey ? 10 : 1;
      const list = this.selMPoint >= 0 ? [mpts[this.selMPoint]] : mpts;
      for (const p of list) { p[0] += (v2[0] * st) / w; p[1] += (v2[1] * st) / h; }
      this.changed();
      return;
    }
    const s = this.target === 'screen' ? null : this.slice;
    if (!s) { if (/^Delete$/.test(e.key)) this.app.advOut.remove(); return; }
    if (e.key === 'Delete') { e.preventDefault(); this.app.advOut.remove(); return; }
    const map = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const v = map[e.key];
    if (!v) return;
    e.preventDefault();
    const { w, h } = this.app.project.outRes;   // slice points live on the output
    const step = e.shiftKey ? 10 : 1;
    const dx = (v[0] * step) / w, dy = (v[1] * step) / h;
    const all = this.picked;
    if (this.selPoint >= 0 && all.length < 2) { const p = s.points[this.selPoint]; p[0] += dx; p[1] += dy; }
    else for (const o of all) o.points = o.points.map((p) => [p[0] + dx, p[1] + dy]);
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

  // background grid (every N project pixels, centre lines brighter) and the snap guides of the current drag
  drawGrid(g, W, H, dpr, view) {
    const G = this.grid, res = view === 'out' ? this.app.project.outRes : this.app.project.resolution;
    if (G.show) {
      const sx = (Math.max(1, G.size) / res.w) * W, sy = (Math.max(1, G.size) / res.h) * H;
      g.save(); g.lineWidth = 1;
      if (sx >= 4 * dpr && sy >= 4 * dpr) {
        g.strokeStyle = 'rgba(255,255,255,0.09)'; g.beginPath();
        for (let x = sx; x < W - 0.5; x += sx) { g.moveTo(Math.round(x) + 0.5, 0); g.lineTo(Math.round(x) + 0.5, H); }
        for (let y = sy; y < H - 0.5; y += sy) { g.moveTo(0, Math.round(y) + 0.5); g.lineTo(W, Math.round(y) + 0.5); }
        g.stroke();
      }
      g.strokeStyle = 'rgba(255,255,255,0.22)'; g.setLineDash([4 * dpr, 4 * dpr]); g.beginPath();
      g.moveTo(Math.round(W / 2) + 0.5, 0); g.lineTo(Math.round(W / 2) + 0.5, H); g.moveTo(0, Math.round(H / 2) + 0.5); g.lineTo(W, Math.round(H / 2) + 0.5);
      g.stroke(); g.restore();
    }
    const gd = this.guides;
    if (gd && gd.kind === view) {
      g.save(); g.strokeStyle = '#33e0ff'; g.lineWidth = dpr; g.beginPath();
      if (gd.x !== null) { g.moveTo(gd.x * W, 0); g.lineTo(gd.x * W, H); }
      if (gd.y !== null) { g.moveTo(0, gd.y * H); g.lineTo(W, gd.y * H); }
      g.stroke(); g.restore();
    }
  }

  drawOut() {
    const c = this.ovOut;
    const dpr = this.sizeCanvas(c);
    const g = c.getContext('2d');
    const W = c.width, H = c.height;
    g.clearRect(0, 0, W, H);
    this.drawGrid(g, W, H, dpr, 'out');
    const all = this.picked;
    for (const s of this.mapping.slices) {
      const on = all.includes(s), sel = on && s.id === this.selectedId;   // on: chosen, sel: the main one
      g.lineWidth = (on ? 1.5 : 1) * dpr;
      g.strokeStyle = on ? '#ffffff' : s.enabled ? '#9a9a9aaa' : '#555a';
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
      g.closePath(); g.stroke(); if (on && all.length > 1) { g.fillStyle = '#ffffff18'; g.fill(); }
      // label
      const c0 = s.points[0];
      g.fillStyle = sel ? '#ffffff' : '#d0d0d0';
      g.font = `${11 * dpr}px 'Share Tech', Segoe UI, sans-serif`;
      g.fillText(s.name, c0[0] * W + 6 * dpr, c0[1] * H + 14 * dpr);
      // points to bend it, or the four corners to resize it (a bent slice: of the box round it)
      const R = this.warp ? null : this.outBox(s), bent = R && this.bent(s, R);
      if (bent && on) { g.save(); g.setLineDash([4 * dpr, 4 * dpr]); g.globalAlpha = 0.6; g.strokeRect(R.x * W, R.y * H, R.w * W, R.h * H); g.restore(); }
      (this.warp ? s.points : bent && !on ? [] : this.corners(R)).forEach((p, i) => {
        g.beginPath();
        g.arc(p[0] * W, p[1] * H, (sel ? 5 : 3.5) * dpr, 0, Math.PI * 2);
        g.fillStyle = sel && i === this.selPoint ? '#fff' : sel ? '#ffffff' : '#9a9a9a';
        g.fill();
      });
    }
    for (const m of this.masks) this.drawPoly(g, m.points, W, H, dpr, this.target === 'mask' && m.id === this.selMask, this.selMPoint, m.enabled ? '#ff5a5a' : '#777777', m.name, m.invert);
    this.drawBox(g, W, H, dpr, 'out');
  }

  // the frame that is being drawn to choose slices
  drawBox(g, W, H, dpr, view) {
    const d = this.drag; if (!d || d.kind !== 'box' || !d.moved || d.view !== view) return;
    g.save(); g.strokeStyle = '#fff'; g.fillStyle = '#ffffff14'; g.lineWidth = dpr; g.setLineDash([3 * dpr, 3 * dpr]);
    g.fillRect(d.x0 * W, d.y0 * H, (d.x - d.x0) * W, (d.y - d.y0) * H); g.strokeRect(d.x0 * W, d.y0 * H, (d.x - d.x0) * W, (d.y - d.y0) * H); g.restore();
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
    const sc = this.mapping.screen, gi = this.app.advOut?.guide(sc);
    if (gi) { g.globalAlpha = sc.guideOp; g.drawImage(gi, 0, 0, W, H); g.globalAlpha = 1; }
    this.drawGrid(g, W, H, dpr, 'in');
    const all = this.picked;
    for (const s of this.mapping.slices) {
      const on = all.includes(s), sel = on && s.id === this.selectedId;   // on: chosen, sel: the main one
      const R = s.input;
      g.lineWidth = (on ? 1.5 : 1) * dpr;
      g.strokeStyle = on ? '#ffffff' : '#9a9a9aaa';
      g.fillStyle = on ? '#ffffff18' : '#9a9a9a10';
      g.fillRect(R.x * W, R.y * H, R.w * W, R.h * H);
      if (!on) g.setLineDash([5 * dpr, 4 * dpr]);
      g.strokeRect(R.x * W, R.y * H, R.w * W, R.h * H);
      g.setLineDash([]);
      g.fillStyle = sel ? '#ffffff' : '#d0d0d0';
      g.font = `${11 * dpr}px 'Share Tech', Segoe UI, sans-serif`;
      g.fillText(s.name, R.x * W + 6 * dpr, R.y * H + 14 * dpr);
      if (sel) for (const [x, y] of [[R.x, R.y], [R.x + R.w, R.y], [R.x + R.w, R.y + R.h], [R.x, R.y + R.h]]) {
        g.fillStyle = '#ffffff'; g.fillRect(x * W - 4 * dpr, y * H - 4 * dpr, 8 * dpr, 8 * dpr);
      }
      if (s.mask) this.drawPoly(g, s.mask.points, W, H, dpr, sel, this.target === 'smask' ? this.selMPoint : -1, '#ffb347', sel ? 'mask' : '', s.mask.invert);
    }
    this.drawBox(g, W, H, dpr, 'in');
  }
}

const GRID_KEY = 'resonance.mapGrid';
function inPoly(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
