// Importing your own 3D models: GLB / glTF (+ .bin + textures), OBJ (+ .mtl), STL (binary / ascii), PLY (ascii /
// binary). Every format becomes one triangle mesh: positions, triangles and vertex colours (a base-colour texture is
// baked into the vertex colours). Duplicate vertices are welded, the up axis / facing are fixed, a heavy mesh is
// reduced to the triangle budget, and the result is stored on this computer (IndexedDB) and added to the model list
// of every 3D generator (see models3d.js: addUserModel).
import { decimate } from './models3d.js';

export const IMPORT_EXTS = '.glb,.gltf,.obj,.stl,.ply,.bin,.mtl,.png,.jpg,.jpeg,.webp';
const base = (s) => decodeURIComponent(String(s).split(/[\\/]/).pop()).toLowerCase();

// ------------------------------------------------------------------ glTF / GLB
async function parseGLTF(buf, files) {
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
  const meshes = [];
  const visit = async (ni, parent) => {
    const n = json.nodes[ni];
    const M = mat4mul(parent, n.matrix || trs(n.translation, n.rotation, n.scale));
    if (n.mesh !== undefined) for (const pr of json.meshes[n.mesh].primitives) {
      const mode = pr.mode ?? 4;
      if (mode < 4 || pr.attributes.POSITION === undefined) continue;
      const P = acc(pr.attributes.POSITION).data, nv = P.length / 3;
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
      meshes.push({ pos, idx: I, col });
    }
    for (const c of n.children || []) await visit(c, M);
  };
  const scene = json.scenes?.[json.scene ?? 0];
  const roots = scene ? scene.nodes : (json.nodes || []).map((_, i) => i);
  for (const r of roots) await visit(r, IDENT);
  if (!meshes.length) throw new Error('no triangle meshes found in this file');
  return merge(meshes);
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
function weld(m) {
  const n = m.pos.length / 3;
  let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], m.pos[i * 3 + k]); hi[k] = Math.max(hi[k], m.pos[i * 3 + k]); }
  const q = 1e-5 * Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1e-9);
  const map = new Map(), remap = new Uint32Array(n), P = [], C = [];
  for (let i = 0; i < n; i++) {
    const key = Math.round(m.pos[i * 3] / q) + ',' + Math.round(m.pos[i * 3 + 1] / q) + ',' + Math.round(m.pos[i * 3 + 2] / q);
    let j = map.get(key);
    if (j === undefined) { j = P.length / 3; map.set(key, j); P.push(m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]); if (m.col) C.push(m.col[i * 3], m.col[i * 3 + 1], m.col[i * 3 + 2]); }
    remap[i] = j;
  }
  const idx = [];
  for (let t = 0; t < m.idx.length; t += 3) { const a = remap[m.idx[t]], b = remap[m.idx[t + 1]], c = remap[m.idx[t + 2]]; if (a !== b && b !== c && a !== c) idx.push(a, b, c); }
  return { pos: Float32Array.from(P), idx: Uint32Array.from(idx), col: m.col ? Float32Array.from(C) : null };
}

// files: [{ name, buffer }]; opt: { up: 'y' | 'z', turn: degrees around the vertical axis, maxTris, colours }
export async function importModelFiles(files, opt = {}) {
  const map = new Map(files.map((f) => [base(f.name), f.buffer]));
  const main = files.find((f) => /\.(glb|gltf)$/i.test(f.name)) || files.find((f) => /\.(obj|stl|ply)$/i.test(f.name));
  if (!main) throw new Error(files.some((f) => /\.fbx$/i.test(f.name)) ? 'FBX is not supported – export as GLB / glTF (Blender: File → Export → glTF 2.0)' : 'choose a .glb, .gltf, .obj, .stl or .ply file');
  const ext = main.name.toLowerCase().split('.').pop();
  let m = ext === 'glb' || ext === 'gltf' ? await parseGLTF(main.buffer, map) : ext === 'obj' ? parseOBJ(new TextDecoder().decode(main.buffer), map) : ext === 'stl' ? parseSTL(main.buffer) : parsePLY(main.buffer);
  m = weld(m);
  if (!m.idx.length) throw new Error('the mesh has no usable triangles');
  // orientation: Z-up files (CAD, STL, many scans) are turned Y-up; then a turn around the vertical axis
  const n = m.pos.length / 3, P = m.pos, a = ((opt.turn || 0) * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  for (let i = 0; i < n; i++) {
    let x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    if (opt.up === 'z') { const t = y; y = z; z = -t; }
    P[i * 3] = x * ca + z * sa; P[i * 3 + 1] = y; P[i * 3 + 2] = -x * sa + z * ca;
  }
  // centre and scale to about 2 units (the reduction works on that scale)
  { let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[i * 3 + k]); hi[k] = Math.max(hi[k], P[i * 3 + k]); }
    const s = 2 / Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1e-9), c = lo.map((v, k) => (v + hi[k]) / 2);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) P[i * 3 + k] = (P[i * 3 + k] - c[k]) * s; }
  let mesh = { V: m.pos, F: m.idx, C: m.col && opt.colours !== false ? toRGBA(m.col) : undefined };
  const maxT = Math.max(2000, opt.maxTris || 150000), tris0 = mesh.F.length / 3;
  if (tris0 > maxT) mesh = decimate(mesh, maxT);
  return { pos: Float32Array.from(mesh.V), idx: Uint32Array.from(mesh.F), col: mesh.C ? Uint8Array.from(mesh.C) : null, tris: mesh.F.length / 3, tris0, verts: mesh.V.length / 3 };
}
function toRGBA(c) {
  const n = c.length / 3, o = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) { o[i * 4] = Math.round(Math.min(1, c[i * 3]) * 255); o[i * 4 + 1] = Math.round(Math.min(1, c[i * 3 + 1]) * 255); o[i * 4 + 2] = Math.round(Math.min(1, c[i * 3 + 2]) * 255); o[i * 4 + 3] = 255; }
  return o;
}
