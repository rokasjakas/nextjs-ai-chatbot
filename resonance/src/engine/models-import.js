// Importing your own 3D models: GLB / glTF (+ .bin + textures), OBJ (+ .mtl), STL (binary / ascii), PLY (ascii /
// binary). Every format becomes one triangle mesh: positions, triangles and vertex colours (a base-colour texture is
// baked into the vertex colours). Duplicate vertices are welded, the up axis / facing are fixed, a heavy mesh is
// reduced to the triangle budget, and the result is stored on this computer (IndexedDB) and added to the model list
// of every 3D generator (see models3d.js: addUserModel).
import { decimate } from './models3d.js';

export const IMPORT_EXTS = '.glb,.gltf,.zip,.obj,.stl,.ply,.bin,.mtl,.png,.jpg,.jpeg,.webp';
const base = (s) => decodeURIComponent(String(s).split(/[\\/]/).pop()).toLowerCase();

// ------------------------------------------------------------------ glTF / GLB
async function parseGLTF(buf, files, opt = {}) {
  let json, bin = null;
  const dv = new DataView(buf);
  if (dv.byteLength >= 12 && dv.getUint32(0, true) === 0x46546c67) {
    let o = 12;
    while (o + 8 <= buf.byteLength) {
      const len = dv.getUint32(o, true), type = dv.getUint32(o + 4, true), chunk = buf.slice(o + 8, o + 8 + len);
      if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(chunk)); else if (type === 0x004e4942) bin = chunk;
      o += 8 + len;
    }
  } else json = JSON.parse(new TextDecoder().decode(buf));
  if (!json) throw new Error('not a glTF file');
  const comp = (json.extensionsRequired || []).filter((e) => /draco|meshopt|basisu|ktx/i.test(e));
  if (comp.length) throw new Error('compressed glTF (' + comp.join(', ') + ') is not supported – export it again without compression (Blender: glTF export → uncheck "Compression")');
  const dataUri = (u) => { const b = atob(u.split(',')[1]); const a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a.buffer; };
  const buffers = (json.buffers || []).map((b) => {
    if (b.uri === undefined) return bin;
    if (b.uri.startsWith('data:')) return dataUri(b.uri);
    const f = files.get(base(b.uri));
    if (!f) throw new Error('missing file "' + b.uri + '" – select it together with the .gltf (or use .glb)');
    return f;
  });
  const CT = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
  const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  const acc = (i) => {
    const a = json.accessors[i], nc = NC[a.type], out = new Float32Array(a.count * nc);
    if (a.bufferView === undefined) return { data: out, nc };
    const bv = json.bufferViews[a.bufferView], C = CT[a.componentType], bs = C.BYTES_PER_ELEMENT;
    const stride = bv.byteStride || nc * bs, off = (bv.byteOffset || 0) + (a.byteOffset || 0);
    const v = new DataView(buffers[bv.buffer]);
    const rd = { 5120: (o) => v.getInt8(o), 5121: (o) => v.getUint8(o), 5122: (o) => v.getInt16(o, true), 5123: (o) => v.getUint16(o, true), 5125: (o) => v.getUint32(o, true), 5126: (o) => v.getFloat32(o, true) }[a.componentType];
    const norm = a.normalized ? { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[a.componentType] || 1 : 1;
    for (let k = 0; k < a.count; k++) for (let c = 0; c < nc; c++) out[k * nc + c] = rd(off + k * stride + c * bs) / norm;
    return { data: out, nc };
  };
  // textures -> pixels (decoded once)
  const imgCache = new Map();
  const image = async (ti) => {
    const tex = json.textures?.[ti]; if (!tex) return null;
    const si = tex.source ?? tex.extensions?.EXT_texture_webp?.source;
    if (si === undefined) return null;
    if (imgCache.has(si)) return imgCache.get(si);
    const p = (async () => {
      const im = json.images[si];
      let bytes, type = im.mimeType || 'image/png';
      if (im.bufferView !== undefined) { const bv = json.bufferViews[im.bufferView]; bytes = new Uint8Array(buffers[bv.buffer], bv.byteOffset || 0, bv.byteLength); }
      else if (im.uri?.startsWith('data:')) { bytes = new Uint8Array(dataUri(im.uri)); type = im.uri.slice(5, im.uri.indexOf(';')); }
      else { const f = files.get(base(im.uri || '')); if (!f) return null; bytes = new Uint8Array(f); if (/\.jpe?g$/i.test(im.uri)) type = 'image/jpeg'; }
      return decodeImage(bytes, type);
    })().catch(() => null);
    imgCache.set(si, p);
    return p;
  };
  const meshes = [], prims = [];
  const visit = async (ni, parent) => {
    const n = json.nodes[ni];
    const M = mat4mul(parent, n.matrix || trs(n.translation, n.rotation, n.scale));
    if (n.mesh !== undefined) for (const pr of json.meshes[n.mesh].primitives) {
      const mode = pr.mode ?? 4;
      if (mode < 4 || pr.attributes.POSITION === undefined) continue;
      const P = acc(pr.attributes.POSITION).data, nv = P.length / 3;
      if (json.animations?.length) prims.push({ node: ni, mesh: n.mesh, P, nv,
        J: [0, 1].map((k) => pr.attributes['JOINTS_' + k]).filter((x) => x !== undefined).map((x) => acc(x).data),
        W: [0, 1].map((k) => pr.attributes['WEIGHTS_' + k]).filter((x) => x !== undefined).map((x) => acc(x).data),
        T: (pr.targets || []).map((t) => (t.POSITION !== undefined ? acc(t.POSITION).data : null)) });
      let I = pr.indices !== undefined ? Uint32Array.from(acc(pr.indices).data) : Uint32Array.from({ length: nv }, (_, i) => i);
      if (mode === 5) { const t = []; for (let i = 0; i + 2 < I.length; i++) i % 2 ? t.push(I[i + 1], I[i], I[i + 2]) : t.push(I[i], I[i + 1], I[i + 2]); I = Uint32Array.from(t); }
      if (mode === 6) { const t = []; for (let i = 1; i + 1 < I.length; i++) t.push(I[0], I[i], I[i + 1]); I = Uint32Array.from(t); }
      const pos = new Float32Array(nv * 3);
      for (let i = 0; i < nv; i++) { const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; pos[i * 3] = M[0] * x + M[4] * y + M[8] * z + M[12]; pos[i * 3 + 1] = M[1] * x + M[5] * y + M[9] * z + M[13]; pos[i * 3 + 2] = M[2] * x + M[6] * y + M[10] * z + M[14]; }
      // colour: vertex colours x base colour factor x base colour texture
      const mat = pr.material !== undefined ? json.materials?.[pr.material] : null, pbr = mat?.pbrMetallicRoughness || {};
      const f = pbr.baseColorFactor || mat?.extensions?.KHR_materials_pbrSpecularGlossiness?.diffuseFactor || [1, 1, 1, 1];
      const col = new Float32Array(nv * 3).fill(1);
      for (let i = 0; i < nv; i++) { col[i * 3] = f[0]; col[i * 3 + 1] = f[1]; col[i * 3 + 2] = f[2]; }
      if (pr.attributes.COLOR_0 !== undefined) { const c = acc(pr.attributes.COLOR_0); for (let i = 0; i < nv; i++) for (let k = 0; k < 3; k++) col[i * 3 + k] *= c.data[i * c.nc + k]; }
      const bt = pbr.baseColorTexture || mat?.extensions?.KHR_materials_pbrSpecularGlossiness?.diffuseTexture;
      if (bt) {
        const img = await image(bt.index), uvA = pr.attributes['TEXCOORD_' + (bt.texCoord || 0)];
        if (img && uvA !== undefined) {
          const uv = acc(uvA).data;
          for (let i = 0; i < nv; i++) { const s = sampleImg(img, uv[i * 2], uv[i * 2 + 1]); for (let k = 0; k < 3; k++) col[i * 3 + k] *= s[k]; }
        }
      }
      meshes.push({ pos, idx: I, col, name: json.meshes[n.mesh].name || n.name || '' });
    }
    for (const c of n.children || []) await visit(c, M);
  };
  const scene = json.scenes?.[json.scene ?? 0];
  const roots = scene ? scene.nodes : (json.nodes || []).map((_, i) => i);
  for (const r of roots) await visit(r, IDENT);
  if (!meshes.length) throw new Error('no triangle meshes found in this file');
  // a background (sky sphere, studio backdrop, huge floor) would make the model a dot inside it: left out
  const drop = opt.backdrop === false ? new Set() : backdrops(meshes);
  const keep = (_, k) => !drop.has(k);
  const out = merge(meshes.filter(keep));
  out.removed = [...drop].map((k) => meshes[k].name || 'mesh ' + (k + 1));
  if (json.animations?.length) out.anim = animSampler(json, acc, prims.filter(keep), roots);
  return out;
}

// meshes far larger than the rest that enclose it (or are named like a background) -> their indices
function backdrops(meshes) {
  const bb = meshes.map((m) => { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < m.pos.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], m.pos[i + k]); hi[k] = Math.max(hi[k], m.pos[i + k]); }
    return { lo, hi, ext: Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) }; });
  const out = new Set();
  for (let it = 0; it < 6; it++) {
    const live = meshes.map((_, k) => k).filter((k) => !out.has(k) && bb[k].ext > 0);
    if (live.length < 2) break;
    const big = live.reduce((a, k) => (bb[k].ext > bb[a].ext ? k : a), live[0]);
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const k of live) if (k !== big) for (let d = 0; d < 3; d++) { lo[d] = Math.min(lo[d], bb[k].lo[d]); hi[d] = Math.max(hi[d], bb[k].hi[d]); }
    const core = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1e-9), b = bb[big], tol = b.ext * 0.02;
    const encloses = [0, 1, 2].every((d) => b.lo[d] <= lo[d] + tol && b.hi[d] >= hi[d] - tol);
    const named = /sky|background|backdrop|fond|environment|enviro|dome|hdri|studio|floor|ground/i.test(meshes[big].name);
    if (b.ext > 8 * core || (b.ext > 4 * core && encloses) || (named && b.ext > 2.5 * core)) out.add(big); else break;
  }
  return out;
}

// ------------------------------------------------------------------ glTF animation (skins, node transforms, morph targets)
// returns { clips: [{ name, dur }], pose(ci, t, out) }: the positions of every vertex (in the order of merge()) at time t
function animSampler(json, acc, prims, roots) {
  const nodes = json.nodes || [], NN = nodes.length;
  const clips = (json.animations || []).map((a, k) => {
    const ch = a.channels.map((c) => {
      const sm = a.samplers[c.sampler], inp = acc(sm.input).data, out = acc(sm.output);
      return { node: c.target.node, path: c.target.path, inp, out: out.data, nc: out.nc, interp: sm.interpolation || 'LINEAR' };
    }).filter((c) => c.node !== undefined && c.inp.length);
    let t0 = 1e9, t1 = -1e9; for (const c of ch) { t0 = Math.min(t0, c.inp[0]); t1 = Math.max(t1, c.inp[c.inp.length - 1]); }
    return { name: a.name || 'Animation ' + (k + 1), ch, t0: t0 < 1e9 ? t0 : 0, dur: Math.max(1 / 30, t1 - t0) };
  }).filter((c) => c.ch.length);
  if (!clips.length) return null;
  const skins = (json.skins || []).map((sk) => ({ joints: sk.joints, ibm: sk.inverseBindMatrices !== undefined ? acc(sk.inverseBindMatrices).data : null }));
  const parent = new Int32Array(NN).fill(-1); nodes.forEach((n, i) => (n.children || []).forEach((c) => { parent[c] = i; }));
  const order = []; const walk = (i) => { order.push(i); for (const c of nodes[i].children || []) walk(c); }; for (const r of roots) walk(r);
  // a value of a channel at time t
  const sample = (c, t, size) => {
    const I = c.inp, n = I.length, cub = c.interp === 'CUBICSPLINE', st = cub ? size * 3 : size, vo = cub ? size : 0;
    const at = (k) => Array.from(c.out.subarray(k * st + vo, k * st + vo + size));
    if (t <= I[0]) return at(0);
    if (t >= I[n - 1]) return at(n - 1);
    let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (I[m] <= t) lo = m; else hi = m; }
    const a = at(lo); if (c.interp === 'STEP') return a;
    const b = at(hi), w = (t - I[lo]) / Math.max(1e-9, I[hi] - I[lo]);
    if (c.path === 'rotation') {     // nlerp on the short way round
      let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]; const sg = d < 0 ? -1 : 1;
      const q = a.map((v, k) => v * (1 - w) + b[k] * sg * w), l = Math.hypot(...q) || 1; return q.map((v) => v / l);
    }
    return a.map((v, k) => v * (1 - w) + b[k] * w);
  };
  const world = new Array(NN), mt = new Float32Array(16);
  const pose = (ci, t, outP) => {
    const cl = clips[ci]; t += cl.t0;
    const T = nodes.map((n) => n.translation || [0, 0, 0]), Rr = nodes.map((n) => n.rotation || [0, 0, 0, 1]), S = nodes.map((n) => n.scale || [1, 1, 1]);
    const Wt = nodes.map((n) => (n.mesh !== undefined ? (json.meshes[n.mesh].weights || null) : null)), anim = new Uint8Array(NN);
    for (const c of cl.ch) {
      anim[c.node] = 1;
      if (c.path === 'translation') T[c.node] = sample(c, t, 3); else if (c.path === 'rotation') Rr[c.node] = sample(c, t, 4); else if (c.path === 'scale') S[c.node] = sample(c, t, 3);
      else if (c.path === 'weights') { const nw = c.nc === 1 ? (c.out.length / c.inp.length / (c.interp === 'CUBICSPLINE' ? 3 : 1)) : c.nc; Wt[c.node] = sample(c, t, nw); }
    }
    for (const i of order) { const n = nodes[i], L = n.matrix && !anim[i] ? n.matrix : trs(T[i], Rr[i], S[i]); world[i] = parent[i] >= 0 && world[parent[i]] ? mat4mul(world[parent[i]], L) : L; }
    let o = 0;
    for (const pr of prims) {
      const n = nodes[pr.node], M = world[pr.node], P = pr.P, nv = pr.nv, mw = Wt[pr.node];
      // morph targets
      let base = P;
      if (mw && pr.T.length) { base = Float32Array.from(P); pr.T.forEach((d, k) => { const w = mw[k] || 0; if (d && w) for (let i = 0; i < nv * 3; i++) base[i] += d[i] * w; }); }
      if (n.skin !== undefined && pr.J.length && pr.W.length) {
        const sk = skins[n.skin], nj = sk.joints.length, JM = new Float32Array(nj * 16);
        for (let j = 0; j < nj; j++) {
          const wm = world[sk.joints[j]] || IDENT;
          if (sk.ibm) { for (let q = 0; q < 16; q++) mt[q] = sk.ibm[j * 16 + q]; JM.set(mat4mul(wm, mt), j * 16); } else JM.set(wm, j * 16);
        }
        for (let i = 0; i < nv; i++) {
          const x = base[i * 3], y = base[i * 3 + 1], z = base[i * 3 + 2]; let rx = 0, ry = 0, rz = 0, ws = 0;
          for (let set = 0; set < pr.J.length; set++) for (let k = 0; k < 4; k++) {
            const w = pr.W[set]?.[i * 4 + k] || 0; if (!w) continue;
            const m = (pr.J[set][i * 4 + k] | 0) * 16; ws += w;
            rx += w * (JM[m] * x + JM[m + 4] * y + JM[m + 8] * z + JM[m + 12]); ry += w * (JM[m + 1] * x + JM[m + 5] * y + JM[m + 9] * z + JM[m + 13]); rz += w * (JM[m + 2] * x + JM[m + 6] * y + JM[m + 10] * z + JM[m + 14]);
          }
          if (ws > 1e-6) { outP[o + i * 3] = rx / ws; outP[o + i * 3 + 1] = ry / ws; outP[o + i * 3 + 2] = rz / ws; }
          else { outP[o + i * 3] = M[0] * x + M[4] * y + M[8] * z + M[12]; outP[o + i * 3 + 1] = M[1] * x + M[5] * y + M[9] * z + M[13]; outP[o + i * 3 + 2] = M[2] * x + M[6] * y + M[10] * z + M[14]; }
        }
      } else for (let i = 0; i < nv; i++) {
        const x = base[i * 3], y = base[i * 3 + 1], z = base[i * 3 + 2];
        outP[o + i * 3] = M[0] * x + M[4] * y + M[8] * z + M[12]; outP[o + i * 3 + 1] = M[1] * x + M[5] * y + M[9] * z + M[13]; outP[o + i * 3 + 2] = M[2] * x + M[6] * y + M[10] * z + M[14];
      }
      o += nv * 3;
    }
    return outP;
  };
  return { clips: clips.map((c) => ({ name: c.name, dur: c.dur })), pose };
}

// ------------------------------------------------------------------ ZIP (Sketchfab "glTF" downloads: scene.gltf + scene.bin + textures/)
async function unzip(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf), out = [];
  let e = buf.byteLength - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not a ZIP file');
  let n = dv.getUint16(e + 10, true), o = dv.getUint32(e + 16, true);
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(o, true) !== 0x02014b50) break;
    const meth = dv.getUint16(o + 10, true), csz = dv.getUint32(o + 20, true), nl = dv.getUint16(o + 28, true), xl = dv.getUint16(o + 30, true), cl = dv.getUint16(o + 32, true), lo = dv.getUint32(o + 42, true);
    const name = new TextDecoder().decode(u8.subarray(o + 46, o + 46 + nl)); o += 46 + nl + xl + cl;
    if (name.endsWith('/') || /(^|\/)__MACOSX\//.test(name)) continue;
    const ds = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true), raw = u8.slice(ds, ds + csz);
    let data;
    if (meth === 0) data = raw.buffer;
    else if (meth === 8) data = await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
    else continue;
    out.push({ name, buffer: data });
  }
  return out;
}

const IDENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function mat4mul(a, b) { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; }
function trs(t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]) {
  const [x, y, z, w] = q;
  const R = [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0, 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, 0, 0, 0, 1];
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) R[c * 4 + r] *= s[c];
  R[12] = t[0]; R[13] = t[1]; R[14] = t[2];
  return R;
}
async function decodeImage(bytes, type) {
  const bmp = await createImageBitmap(new Blob([bytes], { type }));
  const w = Math.min(bmp.width, 2048), h = Math.min(bmp.height, 2048);
  const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const g = cv.getContext('2d'); g.drawImage(bmp, 0, 0, w, h);
  return { w, h, d: g.getImageData(0, 0, w, h).data };
}
function sampleImg(img, u, v) {
  u -= Math.floor(u); v -= Math.floor(v);
  const x = Math.min(img.w - 1, Math.floor(u * img.w)), y = Math.min(img.h - 1, Math.floor(v * img.h)), o = (y * img.w + x) * 4;
  // sRGB texture -> linear-ish 0..1 (kept in display space: vertex colours are shown as they are)
  return [img.d[o] / 255, img.d[o + 1] / 255, img.d[o + 2] / 255];
}

// ------------------------------------------------------------------ OBJ (+ MTL)
function parseOBJ(text, files) {
  const mtl = new Map();
  const mtlText = [...files.entries()].filter(([k]) => k.endsWith('.mtl')).map(([, b]) => new TextDecoder().decode(b)).join('\n');
  let cur = null;
  for (const line of mtlText.split('\n')) {
    const t = line.trim().split(/\s+/);
    if (t[0] === 'newmtl') { cur = t.slice(1).join(' '); mtl.set(cur, [1, 1, 1]); } else if (t[0] === 'Kd' && cur) mtl.set(cur, [+t[1], +t[2], +t[3]]);
  }
  const V = [], C = [], F = [], FC = [];
  let col = [1, 1, 1], vc = false;
  for (const line of text.split('\n')) {
    if (line[0] === 'v' && line[1] === ' ') { const t = line.trim().split(/\s+/); V.push(+t[1], +t[2], +t[3]); if (t.length >= 7) { C.push(+t[4], +t[5], +t[6]); vc = true; } else C.push(1, 1, 1); }
    else if (line[0] === 'f' && line[1] === ' ') {
      const t = line.trim().split(/\s+/).slice(1).map((s) => { const i = parseInt(s, 10); return i < 0 ? V.length / 3 + i : i - 1; });
      for (let i = 1; i + 1 < t.length; i++) { F.push(t[0], t[i], t[i + 1]); FC.push(col); }
    } else if (line.startsWith('usemtl')) col = mtl.get(line.slice(6).trim()) || [1, 1, 1];
  }
  if (!F.length) throw new Error('no faces found in the OBJ');
  const pos = Float32Array.from(V), c = new Float32Array(V.length);
  for (let i = 0; i < C.length; i++) c[i] = vc ? C[i] : 1;
  if (!vc && mtl.size) for (let f = 0; f < FC.length; f++) for (let k = 0; k < 3; k++) { const v = F[f * 3 + k]; c[v * 3] = FC[f][0]; c[v * 3 + 1] = FC[f][1]; c[v * 3 + 2] = FC[f][2]; }
  return merge([{ pos, idx: Uint32Array.from(F), col: c }]);
}

// ------------------------------------------------------------------ STL
function parseSTL(buf) {
  const dv = new DataView(buf);
  const n = buf.byteLength >= 84 ? dv.getUint32(80, true) : 0;
  let pos;
  if (buf.byteLength === 84 + n * 50 && n > 0) {
    pos = new Float32Array(n * 9);
    for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) pos[i * 9 + k] = dv.getFloat32(84 + i * 50 + 12 + k * 4, true);
  } else {
    const t = new TextDecoder().decode(buf), out = [];
    for (const m of t.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) out.push(+m[1], +m[2], +m[3]);
    if (!out.length) throw new Error('no triangles found in the STL');
    pos = Float32Array.from(out);
  }
  return merge([{ pos, idx: Uint32Array.from({ length: pos.length / 3 }, (_, i) => i), col: null }]);
}

// ------------------------------------------------------------------ PLY
function parsePLY(buf) {
  const u8 = new Uint8Array(buf);
  let hEnd = 0; const hdrStr = new TextDecoder().decode(u8.subarray(0, Math.min(u8.length, 4096)));
  const k = hdrStr.indexOf('end_header'); if (k < 0) throw new Error('not a PLY file');
  hEnd = new TextEncoder().encode(hdrStr.slice(0, k + 10)).length; while (u8[hEnd] === 10 || u8[hEnd] === 13) hEnd++;
  const lines = hdrStr.slice(0, k).split(/\r?\n/), fmt = (lines.find((l) => l.startsWith('format')) || '').split(' ')[1];
  const els = []; let el = null;
  for (const l of lines) { const t = l.trim().split(/\s+/); if (t[0] === 'element') { el = { name: t[1], n: +t[2], props: [] }; els.push(el); } else if (t[0] === 'property' && el) el.props.push(t[1] === 'list' ? { list: true, ct: t[2], it: t[3], name: t[4] } : { t: t[1], name: t[2] }); }
  const SZ = { char: 1, uchar: 1, int8: 1, uint8: 1, short: 2, ushort: 2, int16: 2, uint16: 2, int: 4, uint: 4, int32: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 };
  const V = [], C = [], F = []; let hasC = false;
  if (fmt === 'ascii') {
    const tok = new TextDecoder().decode(u8.subarray(hEnd)).trim().split(/\s+/).map(Number); let p = 0;
    for (const e of els) for (let i = 0; i < e.n; i++) {
      const rec = {};
      for (const pr of e.props) { if (pr.list) { const c = tok[p++]; rec[pr.name] = tok.slice(p, p + c); p += c; } else rec[pr.name] = tok[p++]; }
      if (e.name === 'vertex') { V.push(rec.x, rec.y, rec.z); if (rec.red !== undefined) { hasC = true; C.push(rec.red / 255, rec.green / 255, rec.blue / 255); } else C.push(1, 1, 1); }
      else if (e.name === 'face') { const f = rec.vertex_indices || rec.vertex_index || []; for (let j = 1; j + 1 < f.length; j++) F.push(f[0], f[j], f[j + 1]); }
    }
  } else {
    const le = fmt !== 'binary_big_endian', dv = new DataView(buf); let o = hEnd;
    const rd = (t) => { let v; switch (t) { case 'char': case 'int8': v = dv.getInt8(o); break; case 'uchar': case 'uint8': v = dv.getUint8(o); break; case 'short': case 'int16': v = dv.getInt16(o, le); break; case 'ushort': case 'uint16': v = dv.getUint16(o, le); break; case 'int': case 'int32': v = dv.getInt32(o, le); break; case 'uint': case 'uint32': v = dv.getUint32(o, le); break; case 'float': case 'float32': v = dv.getFloat32(o, le); break; default: v = dv.getFloat64(o, le); } o += SZ[t]; return v; };
    for (const e of els) for (let i = 0; i < e.n; i++) {
      const rec = {};
      for (const pr of e.props) { if (pr.list) { const c = rd(pr.ct), a = []; for (let j = 0; j < c; j++) a.push(rd(pr.it)); rec[pr.name] = a; } else rec[pr.name] = rd(pr.t); }
      if (e.name === 'vertex') { V.push(rec.x, rec.y, rec.z); if (rec.red !== undefined) { hasC = true; C.push(rec.red / 255, rec.green / 255, rec.blue / 255); } else C.push(1, 1, 1); }
      else if (e.name === 'face') { const f = rec.vertex_indices || rec.vertex_index || []; for (let j = 1; j + 1 < f.length; j++) F.push(f[0], f[j], f[j + 1]); }
    }
  }
  if (!F.length) throw new Error('this PLY is a point cloud without faces – only meshes can be imported');
  return merge([{ pos: Float32Array.from(V), idx: Uint32Array.from(F), col: hasC ? Float32Array.from(C) : null }]);
}

// ------------------------------------------------------------------ merging, welding, orientation
function merge(list) {
  let nv = 0, nt = 0; for (const m of list) { nv += m.pos.length / 3; nt += m.idx.length; }
  const pos = new Float32Array(nv * 3), col = new Float32Array(nv * 3).fill(1), idx = new Uint32Array(nt);
  let ov = 0, ot = 0, colored = false;
  for (const m of list) {
    pos.set(m.pos, ov * 3);
    if (m.col) { col.set(m.col, ov * 3); for (let i = 0; i < m.col.length; i++) if (m.col[i] < 0.995) { colored = true; break; } }
    for (let i = 0; i < m.idx.length; i++) idx[ot + i] = m.idx[i] + ov;
    ov += m.pos.length / 3; ot += m.idx.length;
  }
  return { pos, idx, col: colored ? col : null };
}
// identical positions become one vertex (smooth normals across UV seams, fewer vertices)
function weld(m, P2) {
  const n = m.pos.length / 3;
  let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], m.pos[i * 3 + k]); hi[k] = Math.max(hi[k], m.pos[i * 3 + k]); }
  const q = 1e-5 * Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1e-9);
  const map = new Map(), remap = new Uint32Array(n), P = [], C = [];
  for (let i = 0; i < n; i++) {
    let key = Math.round(m.pos[i * 3] / q) + ',' + Math.round(m.pos[i * 3 + 1] / q) + ',' + Math.round(m.pos[i * 3 + 2] / q);
    if (P2) key += ',' + Math.round(P2[i * 3] / q) + ',' + Math.round(P2[i * 3 + 1] / q) + ',' + Math.round(P2[i * 3 + 2] / q);
    let j = map.get(key);
    if (j === undefined) { j = P.length / 3; map.set(key, j); P.push(m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]); if (m.col) C.push(m.col[i * 3], m.col[i * 3 + 1], m.col[i * 3 + 2]); }
    remap[i] = j;
  }
  const idx = [];
  for (let t = 0; t < m.idx.length; t += 3) { const a = remap[m.idx[t]], b = remap[m.idx[t + 1]], c = remap[m.idx[t + 2]]; if (a !== b && b !== c && a !== c) idx.push(a, b, c); }
  return { pos: Float32Array.from(P), idx: Uint32Array.from(idx), col: m.col ? Float32Array.from(C) : null, remap };
}

// files: [{ name, buffer }]; opt: { up: 'y' | 'z', turn: degrees around the vertical axis, maxTris, colours, anim: false = still only,
// inPlace: remove the walk-forward of the animation, onProgress(text) }
export async function importModelFiles(files, opt = {}) {
  // a ZIP (Sketchfab glTF download): its files instead
  for (const z of files.filter((f) => /\.zip$/i.test(f.name))) files = files.filter((f) => f !== z).concat(await unzip(z.buffer));
  const map = new Map(files.map((f) => [base(f.name), f.buffer]));
  const main = files.find((f) => /\.glb$/i.test(f.name)) || files.find((f) => /\.gltf$/i.test(f.name)) || files.find((f) => /\.(obj|stl|ply)$/i.test(f.name));
  if (!main) throw new Error(files.some((f) => /\.fbx$/i.test(f.name)) ? 'FBX is not supported – export as GLB / glTF (Blender: File → Export → glTF 2.0)' : 'choose a .glb, .gltf, .zip, .obj, .stl or .ply file');
  const ext = main.name.toLowerCase().split('.').pop();
  let m = ext === 'glb' || ext === 'gltf' ? await parseGLTF(main.buffer, map, opt) : ext === 'obj' ? parseOBJ(new TextDecoder().decode(main.buffer), map) : ext === 'stl' ? parseSTL(main.buffer) : parsePLY(main.buffer);
  const S = opt.anim !== false ? m.anim : null, rawN = m.pos.length / 3, removed = m.removed;
  let P2 = null;
  if (S) {   // the still pose = the first frame of the first animation (what the animation starts from)
    m.pos = S.pose(0, 0, new Float32Array(rawN * 3));
    P2 = S.pose(0, S.clips[0].dur * 0.5, new Float32Array(rawN * 3));
  }
  m = weld(m, P2);
  if (!m.idx.length) throw new Error('the mesh has no usable triangles');
  // orientation: Z-up files (CAD, STL, many scans) are turned Y-up; then a turn around the vertical axis; then centred / scaled to ~2 units
  const a = ((opt.turn || 0) * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  const orient = (P, n) => { for (let i = 0; i < n; i++) {
    let x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    if (opt.up === 'z') { const t = y; y = z; z = -t; }
    P[i * 3] = x * ca + z * sa; P[i * 3 + 1] = y; P[i * 3 + 2] = -x * sa + z * ca;
  } };
  const n = m.pos.length / 3, P = m.pos;
  orient(P, n);
  let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[i * 3 + k]); hi[k] = Math.max(hi[k], P[i * 3 + k]); }
  const sc = 2 / Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1e-9), cen = lo.map((v, k) => (v + hi[k]) / 2);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) P[i * 3 + k] = (P[i * 3 + k] - cen[k]) * sc;
  let mesh = { V: m.pos, F: m.idx, C: m.col && opt.colours !== false ? toRGBA(m.col) : undefined };
  const maxT = Math.max(2000, opt.maxTris || 150000), tris0 = mesh.F.length / 3;
  let rep = null;
  if (tris0 > maxT) {
    let V2 = null;   // animated: vertices that touch in the first pose but not in the middle one are kept apart
    if (P2) { V2 = new Float32Array(n * 3); for (let i = 0; i < rawN; i++) V2.set(P2.subarray(i * 3, i * 3 + 3), m.remap[i] * 3); orient(V2, n); for (let i = 0; i < n * 3; i++) V2[i] = (V2[i] - cen[i % 3]) * sc; }
    mesh = decimate(mesh, maxT, V2); rep = mesh.rep;
  }
  const nF = mesh.V.length / 3;
  // ---- animation frames: every raw vertex goes to its welded (and reduced) vertex; frames are the averages
  let anim = null;
  if (S) {
    const fin = new Int32Array(rawN); for (let i = 0; i < rawN; i++) fin[i] = rep ? rep[m.remap[i]] : m.remap[i];
    const cnt = new Float32Array(nF); for (let i = 0; i < rawN; i++) cnt[fin[i]]++;
    const clips = S.clips.slice(0, 12);
    const BUDGET = 24e6, totDur = clips.reduce((s, c) => s + Math.min(c.dur, 60), 0);
    const fps = Math.max(8, Math.min(30, BUDGET / (nF * 3 * totDur)));
    const q = 4 / 32767, raw = new Float32Array(rawN * 3), acc = new Float32Array(nF * 3);
    anim = [];
    for (let ci = 0; ci < clips.length; ci++) {
      const dur = Math.min(clips[ci].dur, 60), nfr = Math.max(1, Math.round(dur * fps)), data = new Int16Array(nfr * nF * 3);
      let x0 = 0, z0 = 0;
      for (let f = 0; f < nfr; f++) {
        S.pose(ci, (f * dur) / nfr, raw);
        acc.fill(0);
        for (let i = 0; i < rawN; i++) { const r = fin[i] * 3; acc[r] += raw[i * 3]; acc[r + 1] += raw[i * 3 + 1]; acc[r + 2] += raw[i * 3 + 2]; }
        for (let i = 0; i < nF; i++) { const k = cnt[i] || 1; acc[i * 3] /= k; acc[i * 3 + 1] /= k; acc[i * 3 + 2] /= k; }
        orient(acc, nF);
        let mx = 0, mz = 0; for (let i = 0; i < nF; i++) { mx += acc[i * 3]; mz += acc[i * 3 + 2]; } mx /= nF; mz /= nF;
        if (f === 0) { x0 = mx; z0 = mz; }
        const dx = opt.inPlace === false ? 0 : mx - x0, dz = opt.inPlace === false ? 0 : mz - z0, o = f * nF * 3;
        for (let i = 0; i < nF; i++) {
          data[o + i * 3] = Math.max(-32767, Math.min(32767, Math.round(((acc[i * 3] - dx) - cen[0]) * sc / q)));
          data[o + i * 3 + 1] = Math.max(-32767, Math.min(32767, Math.round((acc[i * 3 + 1] - cen[1]) * sc / q)));
          data[o + i * 3 + 2] = Math.max(-32767, Math.min(32767, Math.round(((acc[i * 3 + 2] - dz) - cen[2]) * sc / q)));
        }
        if (f % 8 === 7) { opt.onProgress?.(`animation "${clips[ci].name}": frame ${f + 1} / ${nfr}`); await new Promise((r) => setTimeout(r, 0)); }
      }
      anim.push({ name: clips[ci].name, fps: nfr / dur, n: nfr, q, data });
    }
  }
  return { pos: Float32Array.from(mesh.V), idx: Uint32Array.from(mesh.F), col: mesh.C ? Uint8Array.from(mesh.C) : null, tris: mesh.F.length / 3, tris0, verts: nF, anim, removed: removed || [] };
}
function toRGBA(c) {
  const n = c.length / 3, o = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) { o[i * 4] = Math.round(Math.min(1, c[i * 3]) * 255); o[i * 4 + 1] = Math.round(Math.min(1, c[i * 3 + 1]) * 255); o[i * 4 + 2] = Math.round(Math.min(1, c[i * 3 + 2]) * 255); o[i * 4 + 3] = 255; }
  return o;
}
