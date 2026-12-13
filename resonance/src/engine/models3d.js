// Shared 3D model library: every 3D generator can pick any of the models the app ships with.
// loadModel(i) -> Promise<{ V, F, N, C? }> (C: rgba bytes per vertex, for the models that carry colours): positions normalised to height 2 (y -1..1), centred on x / z, facing +z;
// F triangle indices (Uint32Array), N smooth vertex normals. decimate() thins a mesh down to a triangle budget.
import { FACE_V, FACE_F } from './face-mesh.js';
import { MODEL_V, MODEL_F } from './dface-model.js';

// models added from files (assets/models/*.bin, converted from the supplied GLB files by the model converter):
// to add another one, convert it and add a line here; every 3D generator picks it up.
//   rig: rigged onto the body skeleton (joints in body3d.js RIGS), col: carries its colours (baked texture),
//   parts: made of separate pieces that can fly apart (explode)
export const EXTRA_MODELS = [
  { key: 'dancer', name: 'Dancer (woman, rigged)', file: 'dancer.bin', rig: true },
  { key: 'man2', name: 'Man (base mesh, rigged)', file: 'man.bin', rig: true },
  { key: 'skull', name: 'Skull (explodes)', file: 'skull.bin', col: true, parts: true },
  { key: 'flower', name: 'Flower (rose)', file: 'flower.bin' },
  { key: 'eyeball', name: 'Eyeball', file: 'eyeball.bin', col: true },
  ...['Oni (orange)', 'Silver filigree', 'Stone spirit', 'Red demon', 'Antler spirit', 'Plague doctor', 'Jester', 'Clown', 'Bronze face', 'Cyber armour', 'Alien skull', 'Zombie']
    .map((n, i) => ({ key: 'mask' + (i + 1), name: 'Mask: ' + n, file: 'mask' + (i + 1) + '.bin', col: true })),
  { key: 'bust', name: 'Bust (man, shoulders up)', file: 'bust.bin' },
  { key: 'chrome', name: 'Seated thinker (chrome statue)', file: 'chrome.bin' },
];
// your own models (Settings → 3D models → Import): names on this computer (localStorage), meshes in IndexedDB.
// Their place in the list never changes (a removed model keeps its slot), so saved projects keep pointing at the same model.
const UKEY = 'resonance.userModels';
function userList() { try { return JSON.parse(localStorage.getItem(UKEY)) || []; } catch (_) { return []; } }
const userEntry = (u) => ({ key: 'user:' + u.id, name: (u.removed ? '(removed) ' : '') + u.name, user: u.id, removed: !!u.removed, col: true });
if (typeof localStorage !== 'undefined') for (const u of userList()) EXTRA_MODELS.push(userEntry(u));
export const MODEL_EXTRA0 = 8;
export const MODEL_NAMES = ['Man (anatomy)', 'Man (mannequin)', 'Woman (wooden mannequin)', 'Man (wooden mannequin)', 'Head (digital face)', 'Face mask', 'Hand', 'Robot (woman)', ...EXTRA_MODELS.map((m) => m.name)];
export const modelIndex = (key) => MODEL_EXTRA0 + EXTRA_MODELS.findIndex((m) => m.key === key);
export const MODEL_BODY = 4;            // the first four are the rigged bodies of body.bin
export const MODEL_HEAD = 4, MODEL_FACE = 5, MODEL_HAND = 6, MODEL_ROBOT = 7;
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
function cluster(V, F, cell, C) {
  const n = V.length / 3, map = new Map(), rep = new Int32Array(n), acc = [], cacc = [];
  for (let i = 0; i < n; i++) {
    const key = Math.floor(V[i * 3] / cell + 4096) * 67108864 + Math.floor(V[i * 3 + 1] / cell + 4096) * 8192 + Math.floor(V[i * 3 + 2] / cell + 4096);
    let id = map.get(key);
    if (id === undefined) { id = acc.length / 4; map.set(key, id); acc.push(0, 0, 0, 0); if (C) cacc.push(0, 0, 0); }
    rep[i] = id; acc[id * 4] += V[i * 3]; acc[id * 4 + 1] += V[i * 3 + 1]; acc[id * 4 + 2] += V[i * 3 + 2]; acc[id * 4 + 3]++;
    if (C) { cacc[id * 3] += C[i * 4]; cacc[id * 3 + 1] += C[i * 4 + 1]; cacc[id * 3 + 2] += C[i * 4 + 2]; }
  }
  const m = acc.length / 4, NV = new Float32Array(m * 3);
  const NC = C ? new Uint8Array(m * 4) : null;
  for (let i = 0; i < m; i++) {
    const c = acc[i * 4 + 3]; NV[i * 3] = acc[i * 4] / c; NV[i * 3 + 1] = acc[i * 4 + 1] / c; NV[i * 3 + 2] = acc[i * 4 + 2] / c;
    if (NC) { NC[i * 4] = cacc[i * 3] / c; NC[i * 4 + 1] = cacc[i * 3 + 1] / c; NC[i * 4 + 2] = cacc[i * 3 + 2] / c; NC[i * 4 + 3] = 255; }
  }
  const seen = new Set(), NF = [];
  for (let t = 0; t < F.length; t += 3) {
    const a = rep[F[t]], b = rep[F[t + 1]], c = rep[F[t + 2]];
    if (a === b || b === c || a === c) continue;
    const s = [a, b, c].sort((p, q) => p - q), key = s[0] + ',' + s[1] + ',' + s[2];
    if (seen.has(key)) continue;
    seen.add(key); NF.push(a, b, c);
  }
  return { V: NV, F: Uint32Array.from(NF), C: NC };
}
export function decimate(mesh, maxTris) {
  if (mesh.F.length / 3 <= maxTris) return mesh;
  let lo = 0.002, hi = 0.5, best = null;
  for (let it = 0; it < 14; it++) {
    const c = Math.sqrt(lo * hi), r = cluster(mesh.V, mesh.F, c, mesh.C);
    if (r.F.length / 3 > maxTris) lo = c; else { hi = c; best = r; }
  }
  best ||= cluster(mesh.V, mesh.F, hi, mesh.C);
  return { V: best.V, F: best.F, N: vertexNormals(best.V, best.F), C: best.C };
}

// the robot (a static textured model; its texture is baked into vertex colours): see assets/robot.bin
let ROBOT_P = null;
export function loadRobot() {
  ROBOT_P ||= fetch(new URL('../assets/robot.bin', import.meta.url)).then((r) => { if (!r.ok) throw new Error('robot.bin missing'); return r.arrayBuffer(); }).then((buf) => {
    const hl = new DataView(buf).getUint32(0, true);
    const hdr = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
    let o = 4 + hl;
    const n = hdr.verts;
    const pos = new Int16Array(buf, o, n * 3); o += n * 6; o += (n * 6) % 4 ? 2 : 0;
    const nrm = new Int8Array(buf, o, n * 4); o += n * 4;
    const col = new Uint8Array(buf, o, n * 4); o += n * 4;
    const idx = new Uint32Array(buf, o, hdr.tris * 3);
    return { hdr, pos, nrm, col, idx };
  });
  return ROBOT_P;
}

// a converted model file: header json, int16 positions (scaled by header.q), int8 normals, rgba colours,
// a part id per vertex, uint32 triangles
const BIN_P = {};
export function loadBinModel(file) {
  BIN_P[file] ||= fetch(new URL('../assets/models/' + file, import.meta.url)).then((r) => { if (!r.ok) throw new Error(file + ' missing'); return r.arrayBuffer(); }).then((buf) => {
    const hl = new DataView(buf).getUint32(0, true);
    const hdr = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
    let o = 4 + hl;
    const n = hdr.verts, al = (x) => (x + 3) & ~3;
    const qi = new Int16Array(buf, o, n * 3); o += al(n * 6);
    const nrm = new Int8Array(buf, o, n * 4); o += n * 4;
    const col = new Uint8Array(buf, o, n * 4); o += n * 4;
    const part = new Uint8Array(buf, o, n); o += al(n);
    const idx = new Uint32Array(buf, o, hdr.tris * 3);
    const k = hdr.q / 32767, pos = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) pos[i] = qi[i] * k;
    return { hdr, pos, nrm, col, part, idx };
  });
  return BIN_P[file];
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
  else if (i >= MODEL_EXTRA0) {
    const e = EXTRA_MODELS[i - MODEL_EXTRA0];
    if (e.user) return (CACHE.set(i, (e.removed ? Promise.reject(new Error('removed')) : idbGet(e.user)).then((d) => {
      if (!d) throw new Error('missing');
      const m = { V: normalise(d.pos), F: d.idx, C: d.col || undefined };
      return { ...m, N: vertexNormals(m.V, m.F) };
    }).catch(() => loadModel(1))), CACHE.get(i)); // a removed / missing model shows the mannequin
    p = loadBinModel(e.file).then((r) => ({ V: normalise(r.pos), F: r.idx, C: e.col ? r.col : undefined, PART: r.part, parts: r.hdr.parts }));
  } else if (i === MODEL_ROBOT) p = loadRobot().then((r) => ({ V: normalise(r.pos), F: r.idx, C: r.col }));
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

// ------------------------------------------------------------------ your own models
const listeners = [];
export function onModelsChanged(fn) { listeners.push(fn); }
function idb() {
  return new Promise((res, rej) => { const r = indexedDB.open('resonance-models', 1); r.onupgradeneeded = () => r.result.createObjectStore('models'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}
async function idbOp(mode, fn) { const db = await idb(); return new Promise((res, rej) => { const tx = db.transaction('models', mode); const r = fn(tx.objectStore('models')); tx.oncomplete = () => res(r?.result); tx.onerror = () => rej(tx.error); }); }
const idbGet = (id) => idbOp('readonly', (s) => s.get(id));
export const userModels = () => EXTRA_MODELS.map((e, k) => ({ ...e, index: MODEL_EXTRA0 + k })).filter((e) => e.user && !e.removed);
// data: { pos: Float32Array, idx: Uint32Array, col: Uint8Array | null } -> the model's index in every model list
export async function addUserModel(name, data) {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  await idbOp('readwrite', (s) => s.put({ pos: data.pos, idx: data.idx, col: data.col || null }, id));
  const list = userList(); list.push({ id, name }); localStorage.setItem(UKEY, JSON.stringify(list));
  const e = userEntry({ id, name }); EXTRA_MODELS.push(e); MODEL_NAMES.push(e.name);
  const index = MODEL_NAMES.length - 1;
  for (const f of listeners) f('add', index, e);
  return index;
}
export function renameUserModel(index, name) {
  const e = EXTRA_MODELS[index - MODEL_EXTRA0]; if (!e?.user) return;
  const list = userList(); const u = list.find((x) => x.id === e.user); if (u) u.name = name; localStorage.setItem(UKEY, JSON.stringify(list));
  e.name = name; MODEL_NAMES[index] = name;
  for (const f of listeners) f('rename', index, e);
}
export async function removeUserModel(index) {
  const e = EXTRA_MODELS[index - MODEL_EXTRA0]; if (!e?.user) return;
  await idbOp('readwrite', (s) => s.delete(e.user)).catch(() => {});
  const list = userList(); const u = list.find((x) => x.id === e.user); if (u) u.removed = true; localStorage.setItem(UKEY, JSON.stringify(list));
  e.removed = true; e.name = '(removed) ' + e.name; MODEL_NAMES[index] = e.name; CACHE.delete(index);
  for (const f of listeners) f('rename', index, e);
}
