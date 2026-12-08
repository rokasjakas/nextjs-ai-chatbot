// Digital Face head geometry: one closed, star-shaped head (face, skull, neck) built once per detail level.
// 1. The face is a real human face mask (MediaPipe canonical face, see face-mesh.js), smoothed by subdivision.
// 2. Skull and neck are analytic shapes around the same centre; the mask is blended in, fading out at its rim.
// 3. The whole head is re-triangulated as one surface: blue-noise points (dense around the eyes, nose and lips,
//    sparse on the skull, like the reference low-poly portraits), spherical Delaunay triangulation.
// The result never changes for a detail level: the same face and the same polygon layout from every side.
import { FACE_V, FACE_F } from './face-mesh.js';
import { subdivide, closeHoles } from './face.js';

export const HEAD_C = [0, 0.15, -0.66];             // centre the head surface is star-shaped around
const NECK = { z: -0.66, rx: 0.52, rz: 0.55, top: -0.3, bottom: -2.15 };

const len = (v) => Math.hypot(v[0], v[1], v[2]);
const norm = (v) => { const l = len(v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const smax = (a, b, k) => { const h = Math.max(0, Math.min(1, 0.5 + (a - b) / (2 * k))); return b + (a - b) * h + k * h * (1 - h); };

// ---------------------------------------------------------------- the face mask, prepared for ray casting
let MASK = null;
function prepMask() {
  if (MASK) return MASK;
  let V = Array.from(FACE_V), F = Array.from(FACE_F);
  const n0 = V.length / 3;
  [V, F] = closeHoles(V, F);
  // the filled holes: the two upper ones are the eyes, the lower one the mouth
  const holes = [];
  for (let i = n0; i < V.length / 3; i++) holes.push([V[i * 3], V[i * 3 + 1], V[i * 3 + 2]]);
  const eyes = holes.filter((p) => p[1] > 0).sort((a, b) => a[0] - b[0]);
  const mouth = holes.find((p) => p[1] <= 0) || [0, -0.5, 0.35];
  // the mouth closes flat (no fold the rays could catch); the eyes stay slightly set in
  for (let i = n0; i < V.length / 3; i++) if (V[i * 3 + 1] <= 0) V[i * 3 + 2] += 0.03;
  [V, F] = subdivide(V, F);
  const nv = V.length / 3;
  // rim weight: hops from the outer rim (0 at the rim -> 1 inside), so the mask melts into the skull
  const adj = Array.from({ length: nv }, () => []);
  const ecount = new Map();
  for (let i = 0; i < F.length; i += 3) for (let k = 0; k < 3; k++) {
    const a = F[i + k], b = F[i + (k + 1) % 3];
    adj[a].push(b);
    const key = a < b ? a * 1e6 + b : b * 1e6 + a;
    ecount.set(key, (ecount.get(key) || 0) + 1);
  }
  const hop = new Int32Array(nv).fill(-1), q = [];
  for (const [key, c] of ecount) if (c === 1) { const a = Math.floor(key / 1e6), b = key % 1e6; for (const v of [a, b]) if (hop[v] < 0) { hop[v] = 0; q.push(v); } }
  for (let qi = 0; qi < q.length; qi++) { const v = q[qi]; for (const w of adj[v]) if (hop[w] < 0) { hop[w] = hop[v] + 1; q.push(w); } }
  const W = new Float32Array(nv);
  for (let i = 0; i < nv; i++) W[i] = sstep(0, 5, hop[i] < 0 ? 99 : hop[i]);
  // triangles with an angular bound around the head centre (fast reject)
  const tris = [];
  for (let i = 0; i < F.length; i += 3) {
    const a = F[i], b = F[i + 1], c = F[i + 2];
    const P = [a, b, c].map((v) => [V[v * 3], V[v * 3 + 1], V[v * 3 + 2]]);
    const dirs = P.map((p) => norm(sub(p, HEAD_C)));
    const cd = norm([dirs[0][0] + dirs[1][0] + dirs[2][0], dirs[0][1] + dirs[1][1] + dirs[2][1], dirs[0][2] + dirs[1][2] + dirs[2][2]]);
    const cosR = Math.min(...dirs.map((d) => dot(d, cd))) - 1e-4;
    tris.push({ P, w: [W[a], W[b], W[c]], cd, cosR });
  }
  let nose = [0, 0, -9];
  for (let i = 0; i < nv; i++) if (V[i * 3 + 2] > nose[2]) nose = [V[i * 3], V[i * 3 + 1], V[i * 3 + 2]];
  MASK = { tris, eyes, mouth, nose };
  return MASK;
}

// the farthest hit of a ray from the head centre on the mask: [distance, rim weight] or null
function castMask(u) {
  const M = prepMask();
  let best = null;
  for (const T of M.tris) {
    if (dot(u, T.cd) < T.cosR) continue;
    const [p0, p1, p2] = T.P;
    const e1 = sub(p1, p0), e2 = sub(p2, p0), pv = cross(u, e2), det = dot(e1, pv);
    if (Math.abs(det) < 1e-12) continue;
    const inv = 1 / det, tv = sub(HEAD_C, p0);
    const bu = dot(tv, pv) * inv; if (bu < -1e-6 || bu > 1 + 1e-6) continue;
    const qv = cross(tv, e1), bv = dot(u, qv) * inv; if (bv < -1e-6 || bu + bv > 1 + 1e-6) continue;
    const t = dot(e2, qv) * inv;
    if (t > 0 && (!best || t > best[0])) best = [t, T.w[0] * (1 - bu - bv) + T.w[1] * bu + T.w[2] * bv];
  }
  return best;
}

// skull + jaw (analytic, around HEAD_C)
function skullR(u) {
  const down = Math.max(0, -u[1]);
  const ax = 0.87 * (1 - 0.22 * sstep(0.1, 0.8, down));
  const ay = u[1] > 0 ? 1.2 : 1.36;
  const az = u[2] > 0 ? 1.0 + 0.1 * sstep(0, 0.7, down) : 1.12 - 0.1 * sstep(0.2, 0.9, down);
  return 1 / Math.sqrt((u[0] / ax) ** 2 + (u[1] / ay) ** 2 + (u[2] / az) ** 2);
}
// neck: a slightly oval cylinder, cut flat at the bottom (that end dissolves in the shader)
function neckR(u) {
  const C = HEAD_C;
  const ox = C[0], oz = C[2] - NECK.z;
  const A = (u[0] / NECK.rx) ** 2 + (u[2] / NECK.rz) ** 2;
  const B = 2 * (ox * u[0] / NECK.rx ** 2 + oz * u[2] / NECK.rz ** 2);
  const Cc = (ox / NECK.rx) ** 2 + (oz / NECK.rz) ** 2 - 1;
  let t = A > 1e-9 ? (-B + Math.sqrt(Math.max(0, B * B - 4 * A * Cc))) / (2 * A) : 1e9;
  const y = C[1] + t * u[1];
  if (u[1] < 0 && y < NECK.bottom) t = (NECK.bottom - C[1]) / u[1];
  if (C[1] + t * u[1] > NECK.top) return 0;
  return t;
}
function surfR(u) {
  let r = skullR(u);
  const hit = u[2] > -0.35 ? castMask(u) : null;
  if (hit) r = r + (hit[0] - r) * hit[1];
  const rn = neckR(u);
  if (rn > 0) r = smax(r, rn, 0.22);
  return r;
}

// ---------------------------------------------------------------- spherical Delaunay (stereographic + Bowyer-Watson)
function delaunay(X, Y) {
  const n = X.length;
  let mnx = Infinity, mny = Infinity, mxx = -Infinity, mxy = -Infinity;
  for (let i = 0; i < n; i++) { mnx = Math.min(mnx, X[i]); mny = Math.min(mny, Y[i]); mxx = Math.max(mxx, X[i]); mxy = Math.max(mxy, Y[i]); }
  const d = Math.max(mxx - mnx, mxy - mny) * 40, cx = (mnx + mxx) / 2, cy = (mny + mxy) / 2;
  const px = Array.from(X).concat([cx - d, cx + d, cx]), py = Array.from(Y).concat([cy - d, cy - d, cy + d]);
  const tv = [n, n + 1, n + 2], tn = [-1, -1, -1], alive = [1];
  const orient = (a, b, c) => (px[b] - px[a]) * (py[c] - py[a]) - (py[b] - py[a]) * (px[c] - px[a]);
  const inCirc = (t, p) => {
    const a = tv[t * 3], b = tv[t * 3 + 1], c = tv[t * 3 + 2];
    const ax = px[a] - px[p], ay = py[a] - py[p], bx = px[b] - px[p], by = py[b] - py[p], qx = px[c] - px[p], qy = py[c] - py[p];
    return (ax * ax + ay * ay) * (bx * qy - qx * by) - (bx * bx + by * by) * (ax * qy - qx * ay) + (qx * qx + qy * qy) * (ax * by - bx * ay) > 0;
  };
  // insert in a spatially coherent order (grid snake) so the walk stays short
  const G = Math.max(1, Math.ceil(Math.sqrt(n / 4)));
  const order = Array.from({ length: n }, (_, i) => i).sort((i, j) => {
    const gi = Math.min(G - 1, Math.floor(((py[i] - mny) / (mxy - mny + 1e-9)) * G)), gj = Math.min(G - 1, Math.floor(((py[j] - mny) / (mxy - mny + 1e-9)) * G));
    if (gi !== gj) return gi - gj;
    return gi % 2 ? px[j] - px[i] : px[i] - px[j];
  });
  let last = 0;
  const bad = [], mark = [];
  for (const p of order) {
    // walk to the triangle that holds p
    let t = last, guard = 0;
    for (;;) {
      if (!alive[t]) { t = alive.lastIndexOf(1); }
      let moved = false;
      for (let k = 0; k < 3; k++) {
        const a = tv[t * 3 + (k + 1) % 3], b = tv[t * 3 + (k + 2) % 3];
        if (orient(a, b, p) < 0 && tn[t * 3 + k] >= 0) { t = tn[t * 3 + k]; moved = true; break; }
      }
      if (!moved || ++guard > 100000) break;
    }
    // cavity: every triangle whose circumcircle holds p
    bad.length = 0;
    const stack = [t]; mark[t] = p + 1;
    while (stack.length) {
      const x = stack.pop(); bad.push(x);
      for (let k = 0; k < 3; k++) { const y = tn[x * 3 + k]; if (y >= 0 && mark[y] !== p + 1 && alive[y] && inCirc(y, p)) { mark[y] = p + 1; stack.push(y); } }
    }
    const starts = new Map(), ends = new Map(), made = [];
    for (const x of bad) {
      alive[x] = 0;
      for (let k = 0; k < 3; k++) {
        const y = tn[x * 3 + k];
        if (y >= 0 && mark[y] === p + 1) continue;
        const a = tv[x * 3 + (k + 1) % 3], b = tv[x * 3 + (k + 2) % 3];
        const nt = alive.length;
        tv.push(a, b, p); tn.push(-1, -1, y); alive.push(1); made.push(nt);
        if (y >= 0) for (let j = 0; j < 3; j++) if (tn[y * 3 + j] === x) tn[y * 3 + j] = nt;
        starts.set(a, nt); ends.set(b, nt);
      }
    }
    for (const nt of made) { const a = tv[nt * 3], b = tv[nt * 3 + 1]; tn[nt * 3] = starts.get(b) ?? -1; tn[nt * 3 + 1] = ends.get(a) ?? -1; }
    last = made[made.length - 1];
  }
  const out = [], hull = [];
  for (let t = 0; t < alive.length; t++) {
    if (!alive[t]) continue;
    const a = tv[t * 3], b = tv[t * 3 + 1], c = tv[t * 3 + 2];
    const sup = (a >= n) + (b >= n) + (c >= n);
    if (!sup) out.push(a, b, c);
    else if (sup === 1) { const r = [a, b, c].filter((v) => v < n); hull.push(r); } // an edge of the convex hull
  }
  return { tris: out, hull };
}

// ---------------------------------------------------------------- the head mesh
const DETAIL = [300, 640, 1400];   // points on the head per detail level
const cache = new Map();
export function buildHead(detail = 1) {
  if (cache.has(detail)) return cache.get(detail);
  const M = prepMask();
  const C = HEAD_C;
  const fdir = (p) => norm(sub(p, C));
  const feats = [
    [fdir(M.eyes[0] || [-0.3, 0.2, 0.3]), 0.11, 16], [fdir(M.eyes[1] || [0.3, 0.2, 0.3]), 0.11, 16],
    [fdir(M.nose), 0.09, 9], [fdir([M.nose[0], M.nose[1] - 0.12, M.nose[2] - 0.08]), 0.09, 11],
    [fdir(M.mouth), 0.12, 13], [fdir([0, -0.78, 0.25]), 0.14, 2.5],
  ];
  const faceDir = fdir([0, -0.05, 0.4]);
  const density = (u) => {
    let d = 1 + 1.3 * sstep(0.55, 0.85, dot(u, faceDir));
    for (const [f, s, k] of feats) { const a = Math.acos(Math.max(-1, Math.min(1, dot(u, f)))); d += k * Math.exp(-(a * a) / (s * s)); }
    return d;
  };
  // candidates: a Fibonacci sphere, shuffled; Poisson-disk thinning with a radius that follows the density
  const NC = DETAIL[detail] * 9;
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const cand = [];
  const ga = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < NC; i++) {
    const y = 1 - (2 * (i + 0.5)) / NC, r = Math.sqrt(1 - y * y), th = ga * i;
    const u = [Math.cos(th) * r, y, Math.sin(th) * r];
    if (u[1] < -0.985) continue;                       // the projection pole (bottom of the neck)
    cand.push({ u, d: density(u), o: rnd() });
  }
  cand.sort((a, b) => b.d - a.d || a.o - b.o);         // dense places first: their small radius wins
  const pick = (r0) => {
    // grid cell = the largest radius, so only the 27 neighbouring cells need checking
    const cell = r0, G = Math.ceil(2 / cell) + 2;
    const grid = new Map(), pts = [];
    const cellOf = (v) => Math.floor((v + 1) / cell) + 1;
    for (const c of cand) {
      const r = r0 / Math.sqrt(c.d);
      const gx = cellOf(c.u[0]), gy = cellOf(c.u[1]), gz = cellOf(c.u[2]);
      let ok = true;
      for (let x = gx - 1; x <= gx + 1 && ok; x++) for (let y = gy - 1; y <= gy + 1 && ok; y++) for (let z = gz - 1; z <= gz + 1 && ok; z++) {
        const l = grid.get((x * G + y) * G + z); if (!l) continue;
        for (const q of l) { const dx = q.u[0] - c.u[0], dy = q.u[1] - c.u[1], dz = q.u[2] - c.u[2]; const rr = Math.min(r, q.r); if (dx * dx + dy * dy + dz * dz < rr * rr) { ok = false; break; } }
      }
      if (!ok) continue;
      const q = { u: c.u, r }; pts.push(q);
      const k = (gx * G + gy) * G + gz; (grid.get(k) || grid.set(k, []).get(k)).push(q);
    }
    return pts;
  };
  let r0 = Math.sqrt((4 * Math.PI * 2.2) / DETAIL[detail]) * 0.95, pts = pick(r0);
  for (let it = 0; it < 2; it++) { r0 *= Math.sqrt(pts.length / DETAIL[detail]); pts = pick(r0); }
  // surface points
  const U = pts.map((p) => p.u);
  U.push([0, -1, 0]);                                   // pole vertex (neck bottom)
  const n = U.length;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const r = surfR(U[i]); for (let d = 0; d < 3; d++) pos[i * 3 + d] = C[d] + U[i][d] * r; }
  // triangulate on the sphere of directions: stereographic projection from the pole
  const X = new Float64Array(n - 1), Y = new Float64Array(n - 1);
  for (let i = 0; i < n - 1; i++) { const u = U[i], k = 1 / (1 + u[1]); X[i] = u[0] * k; Y[i] = u[2] * k; }
  const D = delaunay(X, Y);
  const F = D.tris;
  for (const [a, b] of D.hull) F.push(a, b, n - 1);     // close the pole with a fan
  // outward winding
  for (let i = 0; i < F.length; i += 3) {
    const a = F[i], b = F[i + 1], c = F[i + 2];
    const pa = [pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2]], pb = [pos[b * 3], pos[b * 3 + 1], pos[b * 3 + 2]], pc = [pos[c * 3], pos[c * 3 + 1], pos[c * 3 + 2]];
    const nn = cross(sub(pb, pa), sub(pc, pa));
    const ce = [(pa[0] + pb[0] + pc[0]) / 3 - C[0], (pa[1] + pb[1] + pc[1]) / 3 - C[1], (pa[2] + pb[2] + pc[2]) / 3 - C[2]];
    if (dot(nn, ce) < 0) { F[i + 1] = c; F[i + 2] = b; }
  }
  // edges (unique) + per-triangle edge ids (edge k = opposite corner k)
  const emap = new Map(), ea = [], eb = [];
  const triE = new Int32Array(F.length);
  for (let i = 0; i < F.length; i += 3) for (let k = 0; k < 3; k++) {
    const a = F[i + (k + 1) % 3], b = F[i + (k + 2) % 3];
    const lo = Math.min(a, b), hi = Math.max(a, b), key = lo * 65536 + hi;
    let id = emap.get(key);
    if (id === undefined) { id = ea.length; emap.set(key, id); ea.push(lo); eb.push(hi); }
    triE[i + k] = id;
  }
  // vertex -> edges (for the light paths)
  const vEdges = Array.from({ length: n }, () => []);
  for (let e = 0; e < ea.length; e++) { vEdges[ea[e]].push(e); vEdges[eb[e]].push(e); }
  // eye weight per vertex (the eyes can glow)
  const eyeW = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
    let w = 0;
    for (const e of M.eyes) { const dx = (p[0] - e[0]) / 0.12, dy = (p[1] - e[1] - 0.005) / 0.05, dz = (p[2] - e[2]) / 0.12; w = Math.max(w, Math.exp(-(dx * dx + dy * dy + dz * dz))); }
    eyeW[i] = w;
  }
  const res = { pos, tris: new Uint32Array(F), triE, ea: new Int32Array(ea), eb: new Int32Array(eb), vEdges, eyeW, n, nt: F.length / 3, ne: ea.length };
  cache.set(detail, res);
  return res;
}
