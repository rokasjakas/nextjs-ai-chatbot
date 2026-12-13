// Projection mapping: slices with input crop + output warp mesh (corner pin = 2x2, mesh = NxM bicubic).
let sliceSeq = 1;

export function makeSlice(opts = {}) {
  const cols = opts.cols || 2, rows = opts.rows || 2;
  const out = opts.out || { x0: 0, y0: 0, x1: 1, y1: 1 };
  const s = {
    id: 's' + sliceSeq++,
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
  if (opts.mask && opts.mask.points) s.mask = JSON.parse(JSON.stringify(opts.mask));
  return s;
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
