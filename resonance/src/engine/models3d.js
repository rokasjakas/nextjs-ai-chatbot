// Shared 3D model library: every 3D generator can pick any of the models the app ships with.
// loadModel(i) -> Promise<{ V, F, N }>: positions normalised to height 2 (y -1..1), centred on x / z, facing +z;
// F triangle indices (Uint32Array), N smooth vertex normals. decimate() thins a mesh down to a triangle budget.
import { FACE_V, FACE_F } from './face-mesh.js';
import { MODEL_V, MODEL_F } from './dface-model.js';

export const MODEL_NAMES = ['Man (anatomy)', 'Man (mannequin)', 'Woman (wooden mannequin)', 'Man (wooden mannequin)', 'Head (digital face)', 'Face mask', 'Hand'];
export const MODEL_BODY = 4;            // the first four are the rigged bodies of body.bin
export const MODEL_HEAD = 4, MODEL_FACE = 5, MODEL_HAND = 6;
const BODY_KEYS = ['anatomy', 'mannequin', 'woodF', 'woodM'];

export function normalise(pos, scale = 1) {
  const n = pos.length / 3, V = new Float32Array(n * 3);
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3] * scale, y = pos[i * 3 + 1] * scale, z = pos[i * 3 + 2] * scale;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
  }
  const k = 2 / Math.max(1e-6, y1 - y0), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
  for (let i = 0; i < n; i++) {
    V[i * 3] = (pos[i * 3] * scale - cx) * k; V[i * 3 + 1] = (pos[i * 3 + 1] * scale - cy) * k; V[i * 3 + 2] = (pos[i * 3 + 2] * scale - cz) * k;
  }
  return V;
}

export function vertexNormals(V, F) {
  const N = new Float32Array(V.length);
  for (let t = 0; t < F.length; t += 3) {
    const a = F[t] * 3, b = F[t + 1] * 3, c = F[t + 2] * 3;
    const ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2];
    const vx = V[c] - V[a], vy = V[c + 1] - V[a + 1], vz = V[c + 2] - V[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) { N[k] += nx; N[k + 1] += ny; N[k + 2] += nz; }
  }
  for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  return N;
}

// vertex clustering on a grid: cells of size `cell` merge their vertices into one (the average)
function cluster(V, F, cell) {
  const n = V.length / 3, map = new Map(), rep = new Int32Array(n), acc = [];
  for (let i = 0; i < n; i++) {
    const key = Math.floor(V[i * 3] / cell + 4096) * 67108864 + Math.floor(V[i * 3 + 1] / cell + 4096) * 8192 + Math.floor(V[i * 3 + 2] / cell + 4096);
    let id = map.get(key);
    if (id === undefined) { id = acc.length / 4; map.set(key, id); acc.push(0, 0, 0, 0); }
    rep[i] = id; acc[id * 4] += V[i * 3]; acc[id * 4 + 1] += V[i * 3 + 1]; acc[id * 4 + 2] += V[i * 3 + 2]; acc[id * 4 + 3]++;
  }
  const m = acc.length / 4, NV = new Float32Array(m * 3);
  for (let i = 0; i < m; i++) { const c = acc[i * 4 + 3]; NV[i * 3] = acc[i * 4] / c; NV[i * 3 + 1] = acc[i * 4 + 1] / c; NV[i * 3 + 2] = acc[i * 4 + 2] / c; }
  const seen = new Set(), NF = [];
  for (let t = 0; t < F.length; t += 3) {
    const a = rep[F[t]], b = rep[F[t + 1]], c = rep[F[t + 2]];
    if (a === b || b === c || a === c) continue;
    const s = [a, b, c].sort((p, q) => p - q), key = s[0] + ',' + s[1] + ',' + s[2];
    if (seen.has(key)) continue;
    seen.add(key); NF.push(a, b, c);
  }
  return { V: NV, F: Uint32Array.from(NF) };
}
export function decimate(mesh, maxTris) {
  if (mesh.F.length / 3 <= maxTris) return mesh;
  let lo = 0.002, hi = 0.5, best = null;
  for (let it = 0; it < 14; it++) {
    const c = Math.sqrt(lo * hi), r = cluster(mesh.V, mesh.F, c);
    if (r.F.length / 3 > maxTris) lo = c; else { hi = c; best = r; }
  }
  best ||= cluster(mesh.V, mesh.F, hi);
  return { V: best.V, F: best.F, N: vertexNormals(best.V, best.F) };
}

const CACHE = new Map();
export function loadModel(i) {
  i = Math.max(0, Math.min(MODEL_NAMES.length - 1, Math.round(i)));
  if (CACHE.has(i)) return CACHE.get(i);
  let p;
  if (i < MODEL_BODY) {
    p = import('./body3d.js').then((b) => b.loadBodyAsset()).then((hdr) => {
      const m = hdr.models.find((x) => x.name === BODY_KEYS[i]);
      const skin = m.layers.find((l) => l.name === 'skin');
      return { V: normalise(skin.posA), F: Uint32Array.from(skin.idxA) };
    });
  } else if (i === MODEL_HEAD) p = Promise.resolve({ V: normalise(MODEL_V), F: Uint32Array.from(MODEL_F) });
  else if (i === MODEL_FACE) p = Promise.resolve({ V: normalise(FACE_V), F: Uint32Array.from(FACE_F) });
  else p = import('./hand.js').then((h) => h.loadHandAsset()).then((a) => ({ V: normalise(a.pos), F: Uint32Array.from(a.idx) }));
  p = p.then((m) => ({ ...m, N: vertexNormals(m.V, m.F) }));
  CACHE.set(i, p);
  return p;
}
// a decimated copy, cached per budget
const DEC = new Map();
export function loadModelLite(i, maxTris) {
  const k = i + ':' + maxTris;
  if (!DEC.has(k)) DEC.set(k, loadModel(i).then((m) => decimate(m, maxTris)));
  return DEC.get(k);
}
