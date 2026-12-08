// Digital Face head geometry: the approved 3D head model (dface-model.js) prepared for the engine:
// unique edges, per-triangle edge ids (for the lines and the light paths), vertex -> edges, eye weights.
import { MODEL_V, MODEL_F, MODEL_TONE, MODEL_EYES } from './dface-model.js';

export const HEAD_C = [0, 0.15, -0.6];   // roughly the middle of the skull (fragments fly away from it)
export const NECK_Y = -1.79;              // bottom of the neck

let cached = null;
export function buildHead() {
  if (cached) return cached;
  const pos = MODEL_V, F = MODEL_F, n = pos.length / 3, nt = F.length / 3;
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
    for (const e of MODEL_EYES) {
      const dx = (pos[i * 3] - e[0]) / 0.11, dy = (pos[i * 3 + 1] - e[1]) / 0.05, dz = (pos[i * 3 + 2] - e[2]) / 0.12;
      w = Math.max(w, Math.exp(-(dx * dx + dy * dy + dz * dz)));
    }
    eyeW[i] = w;
  }
  cached = { pos, tris: F, tone: MODEL_TONE, triE, ea: new Int32Array(ea), eb: new Int32Array(eb), vEdges, eyeW, n, nt, ne: ea.length };
  return cached;
}
