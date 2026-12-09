// Digital Face head geometry: the approved 3D head model (dface-model.js) prepared for the engine:
// unique edges, per-triangle edge ids (for the lines and the light paths), vertex -> edges, eye weights.
import { MODEL_V, MODEL_F, MODEL_TONE, MODEL_EYES } from './dface-model.js';

export const HEAD_C = [0, 0.15, -0.6];   // roughly the middle of the skull (fragments fly away from it)
export const NECK_Y = -1.79;              // bottom of the neck

let cached = null;
// another model in place of the head (from models3d: height 2, centred, facing +z): fitted into the head's frame
// (same height, front at the face), facet tone from the facing, no eyes
export function standInMesh(m) {
  const n = m.V.length / 3, pos = new Float32Array(n * 3);
  let zMax = -1e9, xMax = 0; for (let i = 0; i < n; i++) { zMax = Math.max(zMax, m.V[i * 3 + 2]); xMax = Math.max(xMax, Math.abs(m.V[i * 3])); }
  // tall models fill the head's height; wide ones (a face) are kept to the head's width
  const k = Math.min((1.351 + 1.786) / 2, 0.75 / Math.max(xMax, 1e-3));
  for (let i = 0; i < n; i++) { pos[i * 3] = m.V[i * 3] * k; pos[i * 3 + 1] = m.V[i * 3 + 1] * k - 0.2175; pos[i * 3 + 2] = (m.V[i * 3 + 2] - zMax) * k + 0.73; }
  const nt = m.F.length / 3, tone = new Uint8Array(nt);
  for (let t = 0; t < nt; t++) {
    const a = m.F[t * 3] * 3, b = m.F[t * 3 + 1] * 3, c = m.F[t * 3 + 2] * 3;
    const ny = (m.N[a + 1] + m.N[b + 1] + m.N[c + 1]) / 3, nz = (m.N[a + 2] + m.N[b + 2] + m.N[c + 2]) / 3;
    tone[t] = Math.max(0, Math.min(5, Math.floor((0.5 + 0.3 * nz + 0.2 * ny) * 6 + ((t * 7919) % 3) - 1)));
  }
  return { pos, tris: m.F, tone, eyes: [] };
}
const BUILT = new WeakMap();
export function buildHead(src) {
  if (src) { if (!BUILT.has(src)) BUILT.set(src, build(src.pos, src.tris, src.tone, src.eyes)); return BUILT.get(src); }
  if (cached) return cached;
  cached = build(MODEL_V, MODEL_F, MODEL_TONE, MODEL_EYES);
  return cached;
}
function build(pos, F, tone, eyes) {
  const n = pos.length / 3, nt = F.length / 3;
  const emap = new Map(), ea = [], eb = [];
  const triE = new Int32Array(F.length);
  for (let i = 0; i < F.length; i += 3) for (let k = 0; k < 3; k++) {
    const a = F[i + (k + 1) % 3], b = F[i + (k + 2) % 3];
    const lo = Math.min(a, b), hi = Math.max(a, b), key = lo * 65536 + hi;
    let id = emap.get(key);
    if (id === undefined) { id = ea.length; emap.set(key, id); ea.push(lo); eb.push(hi); }
    triE[i + k] = id;
  }
  const vEdges = Array.from({ length: n }, () => []);
  for (let e = 0; e < ea.length; e++) { vEdges[ea[e]].push(e); vEdges[eb[e]].push(e); }
  // eye weight per vertex: an ellipsoid around each eye opening
  const eyeW = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let w = 0;
    for (const e of eyes) {
      const dx = (pos[i * 3] - e[0]) / 0.11, dy = (pos[i * 3 + 1] - e[1]) / 0.05, dz = (pos[i * 3 + 2] - e[2]) / 0.12;
      w = Math.max(w, Math.exp(-(dx * dx + dy * dy + dz * dz)));
    }
    eyeW[i] = w;
  }
  return { pos, tris: F, tone, triE, ea: new Int32Array(ea), eb: new Int32Array(eb), vEdges, eyeW, n, nt, ne: ea.length };
}
