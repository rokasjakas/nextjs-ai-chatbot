// Projection mapping: slices with input crop + output warp mesh (corner pin = 2x2, mesh = NxM bicubic).
let sliceSeq = 1;
const newTid = () => 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export function makeSlice(opts = {}) {
  const cols = opts.cols || 2, rows = opts.rows || 2;
  const out = opts.out || { x0: 0, y0: 0, x1: 1, y1: 1 };
  const s = {
    id: 's' + sliceSeq++,
    tid: opts.tid || newTid(),   // stays the same in saved shows: nodes find their slices by it (engine/slice-fit.js)
    name: opts.name || 'Slice ' + (sliceSeq - 1),
    enabled: true,
    input: opts.input || { x: 0, y: 0, w: 1, h: 1 }, // normalized composition rect, y down
    cols, rows,
    points: [], // output control points, normalized, y down, row-major
    feather: { l: 0, r: 0, t: 0, b: 0 },
    gamma: 1.8,
    brightness: 1,
    // advanced output: picture turned / mirrored inside the slice, colour correction, input mask
    flipH: false, flipV: false, rot: 0,   // rot: quarter turns clockwise
    contrast: 1, rgb: [1, 1, 1],
    group: opts.group || null,            // id of its group in screen.groups
    mask: null,                           // { points: [[x,y]...] (composition, y down), invert, feather }
  };
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++)
      s.points.push([out.x0 + (out.x1 - out.x0) * (i / (cols - 1)), out.y0 + (out.y1 - out.y0) * (j / (rows - 1))]);
  if (opts.points) s.points = opts.points.map((p) => [p[0], p[1]]);
  if (opts.feather) s.feather = { ...s.feather, ...opts.feather };
  if (opts.gamma) s.gamma = opts.gamma;
  if (opts.brightness !== undefined) s.brightness = opts.brightness;
  if (opts.enabled !== undefined) s.enabled = opts.enabled;
  for (const k of ['flipH', 'flipV', 'rot', 'contrast']) if (opts[k] !== undefined) s[k] = opts[k];
  if (Array.isArray(opts.rgb)) s.rgb = [...opts.rgb];
  s.steps = [0, 1, 2, 3].map((i) => (opts.steps?.[i] | 0) & 0xffff); // step grids A-D of Slice Chase / Slice Bump (a bit per step)
  s.pad = { midi: opts.pad?.midi || null, kbd: opts.pad?.kbd || null }; // MIDI / key of the slice's pad
  if (opts.mask && opts.mask.points) s.mask = JSON.parse(JSON.stringify(opts.mask));
  return s;
}

// cut a slice into cols x rows slices that together show the same picture in the same place
export function splitSlice(sl, cols, rows) {
  const out = [], src = (s, t) => { let a = s, b = t; for (let r = 0; r < ((sl.rot || 0) & 3); r++) [a, b] = [b, 1 - a]; if (sl.flipH) a = 1 - a; if (sl.flipV) b = 1 - b; return [sl.input.x + sl.input.w * a, sl.input.y + sl.input.h * b]; };
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const s0 = i / cols, s1 = (i + 1) / cols, t0 = j / rows, t1 = (j + 1) / rows, p = src(s0, t0), q = src(s1, t1), pts = [];
    for (let y = 0; y < sl.rows; y++) for (let x = 0; x < sl.cols; x++) pts.push(evalSlice(sl, s0 + ((s1 - s0) * x) / (sl.cols - 1), t0 + ((t1 - t0) * y) / (sl.rows - 1)));
    out.push(makeSlice({ ...JSON.parse(JSON.stringify(sl)), name: sl.name + ' ' + (out.length + 1), tid: null, pad: null, steps: null, points: pts,
      input: { x: Math.min(p[0], q[0]), y: Math.min(p[1], q[1]), w: Math.abs(q[0] - p[0]), h: Math.abs(q[1] - p[1]) },
      feather: { l: i ? 0 : sl.feather.l, r: i < cols - 1 ? 0 : sl.feather.r, t: j ? 0 : sl.feather.t, b: j < rows - 1 ? 0 : sl.feather.b } }));
  }
  return out;
}

// names of copies: "Slice 2" -> "Slice 2 (1)", "Slice 2 (2)" ...; a copy of a copy counts on from the first name
export const baseName = (n) => n.replace(/( \(\d+\)| \(pasted\)| copy)+$/, '') || n;
export function copyName(name, used) { const b = baseName(name); let n = 1; while (used.includes(`${b} (${n})`)) n++; return `${b} (${n})`; }
export function newName(word, list) { let n = list.length + 1; while (list.some((o) => o.name === `${word} ${n}`)) n++; return `${word} ${n}`; }

// ---- groups of slices: the slices of one group stand together in the list; a group without slices is gone
export const newGroup = (name) => ({ id: 'g' + newTid(), name });
export const groupOf = (sc, s) => (s.group && sc.groups.find((g) => g.id === s.group)) || null;
export function tidyGroups(sc) {
  const out = new Set();
  for (const s of sc.slices) { if (!groupOf(sc, s)) s.group = null; if (s.group) for (const x of sc.slices) if (x.group === s.group) out.add(x); out.add(s); }
  sc.slices.splice(0, sc.slices.length, ...out); sc.groups = sc.groups.filter((g) => sc.slices.some((s) => s.group === g.id));
  return sc;
}
// what the test pattern colours: every group and every slice without a group is one, counted over all the screens. slice / group -> number
export function sliceUnits(screens) {
  const m = new Map(); let n = 0;
  for (const sc of screens) for (const s of sc.slices) { const g = groupOf(sc, s); if (g && !m.has(g)) m.set(g, n++); m.set(s, g ? m.get(g) : n++); }
  return m;
}

// ---- screens: every screen is an output of its own (projector, LED wall, NDI) with its size, slices and masks
export const MAX_SCREENS = 8;
export function makeScreen(o = {}, used = []) {
  let n = 1; while (used.includes('scr' + n)) n++;
  return tidyGroups({
    id: o.id && !used.includes(o.id) ? o.id : 'scr' + n, name: o.name || 'Screen ' + n, enabled: o.enabled ?? true,
    res: o.res && o.res.w > 0 && o.res.h > 0 ? { w: o.res.w, h: o.res.h } : { w: 1920, h: 1080 },   // its own size: the composition can have any other
    ndi: o.ndi ?? true, out: o.out ? { ...o.out } : null,                            // out: where its window goes { display, label } | { window: true }
    opacity: o.opacity ?? 1, brightness: o.brightness ?? 1, contrast: o.contrast ?? 1, rgb: Array.isArray(o.rgb) ? [...o.rgb] : [1, 1, 1],   // of the whole screen
    guide: o.guide || null, guideOp: o.guideOp ?? 0.5,                              // a picture (plan of the stage) under the slices in the editor only
    slices: o.slices?.length ? o.slices.map((s) => makeSlice(s)) : [makeSlice({ name: 'Full frame' })],
    groups: (Array.isArray(o.groups) ? o.groups : []).filter((g) => g?.id).map((g) => ({ id: String(g.id), name: String(g.name || 'Group') })),   // named groups of slices
    masks: (o.masks || []).map((m) => makeMask(m)),
  });
}
export class Mapping {
  // comp: the composition of the show. Up to 0.8.7 a screen could follow its size (res null): such a screen keeps the size it had
  constructor(j = {}, outputRes = null, comp = null) {
    this.testPattern = false; this.version = 1;
    this.effects = [];   // effects on what the slices take (after the global effects)
    this.screens = [];
    // shows from before several screens: one screen with their slices, masks and output size
    const L = j.screens?.length ? j.screens.slice(0, MAX_SCREENS) : [{ res: outputRes, slices: j.slices, masks: j.masks }];
    for (const s of L) this.screens.push(makeScreen({ ...s, res: s.res?.w > 0 && s.res.h > 0 ? s.res : comp }, this.screens.map((x) => x.id)));
    this.cur = this.screens[0].id;
  }
  get screen() { return this.screens.find((s) => s.id === this.cur) || this.screens[0]; }
  get slices() { return this.screen.slices; }
  set slices(v) { this.screen.slices = v; }
  get masks() { return this.screen.masks; }
  set masks(v) { this.screen.masks = v; }
  toJSON() {
    const screens = this.screens.map((s) => ({ ...JSON.parse(JSON.stringify(s)), slices: s.slices.map(sliceToJSON), masks: s.masks.map(maskToJSON) }));
    return { screens, slices: screens[0].slices, masks: screens[0].masks, effects: this.effects.map((e) => e.toJSON()), testPattern: false };   // (slices / masks: for older versions of the app)
  }
}

// the slice on the output without distortion: the part it takes from the composition (comp, px) in its own proportions,
// inside the box it has on the screen now (out, px), or 1 : 1 (one composition pixel = one output pixel) around the middle of the box
export function trueSlice(s, comp, out, oneToOne = false) {
  const xs = s.points.map((p) => p[0]), ys = s.points.map((p) => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), bw = (Math.max(...xs) - x0) * out.w, bh = (Math.max(...ys) - y0) * out.h;
  let w = s.input.w * comp.w, h = s.input.h * comp.h; if ((s.rot || 0) % 2) [w, h] = [h, w];
  const k = oneToOne ? 1 : Math.min(bw / w, bh / h); w *= k; h *= k;
  const x = (x0 * out.w + (bw - w) / 2) / out.w, y = (y0 * out.h + (bh - h) / 2) / out.h;
  s.points = makeSlice({ cols: s.cols, rows: s.rows, out: { x0: x, y0: y, x1: x + w / out.w, y1: y + h / out.h } }).points;
}

// about how many pixels of the screen (W x H) a slice covers: [width, height]
export function sliceSize(sl, W, H) {
  const p = (s, t) => { const q = evalSlice(sl, s, t); return [q[0] * W, q[1] * H]; }, d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), a = p(0, 0), b = p(1, 0), c = p(0, 1), e = p(1, 1);
  return [Math.max(16, Math.round((d(a, b) + d(c, e)) / 2)), Math.max(16, Math.round((d(a, c) + d(b, e)) / 2))];
}

// change the warp grid resolution while preserving current shape
export function resampleSlice(s, cols, rows) {
  const pts = [];
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) pts.push(evalSlice(s, i / (cols - 1), j / (rows - 1)));
  s.cols = cols; s.rows = rows; s.points = pts;
}

function homography(q) {
  const [x0, y0] = q[0], [x1, y1] = q[1], [x2, y2] = q[2], [x3, y3] = q[3];
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  let g = 0, h = 0;
  if (Math.abs(dx3) > 1e-9 || Math.abs(dy3) > 1e-9) {
    const den = dx1 * dy2 - dx2 * dy1 || 1e-9;
    g = (dx3 * dy2 - dx2 * dy3) / den;
    h = (dx1 * dy3 - dx3 * dy1) / den;
  }
  return { a: x1 - x0 + g * x1, b: x3 - x0 + h * x3, c: x0, d: y1 - y0 + g * y1, e: y3 - y0 + h * y3, f: y0, g, h };
}

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

// Evaluate output position (normalized, y down) at slice-local (s,t) in [0,1]
export function evalSlice(sl, s, t) {
  const { cols, rows, points } = sl;
  if (cols === 2 && rows === 2) {
    const H = homography([points[0], points[1], points[3], points[2]]);
    const w = H.g * s + H.h * t + 1;
    return [(H.a * s + H.b * t + H.c) / w, (H.d * s + H.e * t + H.f) / w];
  }
  const P = (i, j) => points[Math.max(0, Math.min(rows - 1, j)) * cols + Math.max(0, Math.min(cols - 1, i))];
  const fx = s * (cols - 1), fy = t * (rows - 1);
  const i = Math.min(cols - 2, Math.floor(fx)), j = Math.min(rows - 2, Math.floor(fy));
  const u = fx - i, v = fy - j;
  const out = [0, 0];
  for (let k = 0; k < 2; k++) {
    const r = [];
    for (let jj = -1; jj <= 2; jj++) r.push(catmull(P(i - 1, j + jj)[k], P(i, j + jj)[k], P(i + 1, j + jj)[k], P(i + 2, j + jj)[k], u));
    out[k] = catmull(r[0], r[1], r[2], r[3], v);
  }
  return out;
}

// Build interleaved vertex data: pos(clip xy), uv(comp), st(local) -> 6 floats per vertex, triangles
export function buildSliceMesh(sl) {
  const seg = Math.max(16, Math.max(sl.cols, sl.rows) * 8);
  const verts = [];
  const grid = [];
  for (let j = 0; j <= seg; j++)
    for (let i = 0; i <= seg; i++) {
      const s = i / seg, t = j / seg;
      const p = evalSlice(sl, s, t);
      let a = s, b = t;
      for (let r = 0; r < ((sl.rot || 0) & 3); r++) [a, b] = [b, 1 - a];
      if (sl.flipH) a = 1 - a;
      if (sl.flipV) b = 1 - b;
      const u = sl.input.x + sl.input.w * a;
      const v = sl.input.y + sl.input.h * b;
      grid.push([p[0] * 2 - 1, 1 - p[1] * 2, u, 1 - v, s, t]);
    }
  const idx = (i, j) => grid[j * (seg + 1) + i];
  for (let j = 0; j < seg; j++)
    for (let i = 0; i < seg; i++) {
      const a = idx(i, j), b = idx(i + 1, j), c = idx(i, j + 1), d = idx(i + 1, j + 1);
      verts.push(...a, ...b, ...c, ...c, ...b, ...d);
    }
  return new Float32Array(verts);
}

// output mask: a polygon on the output that blacks out (or, inverted, keeps only) what is under it
let maskSeq = 1;
export function makeMask(opts = {}) {
  return {
    id: 'm' + maskSeq++ + Date.now().toString(36),
    name: opts.name || 'Mask ' + (maskSeq - 1),
    enabled: opts.enabled !== undefined ? opts.enabled : true,
    points: (opts.points || [[0.35, 0.35], [0.65, 0.35], [0.65, 0.65], [0.35, 0.65]]).map((p) => [p[0], p[1]]),
    invert: !!opts.invert,
    feather: opts.feather || 0,
  };
}
export function maskToJSON(m) { const { id, ...rest } = m; return JSON.parse(JSON.stringify(rest)); }
export const MAX_POLY = 32;
// polygon points (y down, 0..1) -> flat array for the shader (y up), padded to MAX_POLY
export function polyUniform(points) {
  const a = new Float32Array(MAX_POLY * 2);
  points.slice(0, MAX_POLY).forEach((p, i) => { a[i * 2] = p[0]; a[i * 2 + 1] = 1 - p[1]; });
  return a;
}

export function sliceToJSON(s) {
  const { id, ...rest } = s;
  return JSON.parse(JSON.stringify(rest));
}
