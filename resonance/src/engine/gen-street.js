// Lidar Street (from the point cloud street video): the user's rainy street model - buildings, trees, street lamps,
// fences, crates - drawn as the real textured model, as a lidar point cloud, or both. The street is endless: copies
// of the model are chained end to end (each one starts where the last one ends, turned to follow the bend), and the
// camera keeps travelling down it, cutting to a new height / angle every few beats. A scan pulse rolls out on the
// kick, power lines streak overhead, debris floats in the air. Looks: model colours, grey intensity, red / green
// classes, height colours.
import { Program } from './gl.js';

const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0, extra = {}) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]), ...extra });

// street centre line (model units after centring), ground at y = -7.05
const PATH = [[5.4, -54.5], [3.8, -42.4], [-1.5, -30.2], [-6.7, -18.1], [-11.4, -5.9], [-12.3, 6.3], [-5.5, 18.4], [-5.1, 30.6], [-12.0, 42.8], [-13.0, 54.9]];
const GROUND = -7.05;
const pathAt = (t) => {
  t = Math.min(Math.max(t, 0), 0.99999) * (PATH.length - 1);
  const i = Math.floor(t), f = t - i, a = PATH[i], b = PATH[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
};
// one copy -> the next: start point / heading of the street moved onto its end point / heading
const S0 = PATH[0], E0 = PATH[PATH.length - 1];
const ang = (a, b) => Math.atan2(b[0] - a[0], b[1] - a[1]);
const DTH = ang(PATH[PATH.length - 2], E0) - ang(S0, PATH[1]);
// copy k transform (xz): x' = R(k*DTH)·(x - S0) + T_k, with T_0 = S0
const copyXf = (() => {
  const cache = new Map();
  return (k) => {
    if (cache.has(k)) return cache.get(k);
    let th = 0, T = [S0[0], S0[1]];
    const steps = Math.abs(k), dir = Math.sign(k);
    for (let i = 0; i < steps; i++) {
      if (dir > 0) {   // the end of this copy becomes the start of the next
        const c = Math.cos(th), s = Math.sin(th), ex = E0[0] - S0[0], ez = E0[1] - S0[1];
        T = [T[0] + c * ex + s * ez, T[1] - s * ex + c * ez]; th += DTH;
      } else {
        th -= DTH; const c = Math.cos(th), s = Math.sin(th), ex = E0[0] - S0[0], ez = E0[1] - S0[1];
        T = [T[0] - (c * ex + s * ez), T[1] - (-s * ex + c * ez)];
      }
    }
    const r = { th, T };
    if (cache.size > 400) cache.clear();
    cache.set(k, r);
    return r;
  };
})();
const toWorld = (k, x, z) => { const { th, T } = copyXf(k), c = Math.cos(th), s = Math.sin(th), dx = x - S0[0], dz = z - S0[1]; return [T[0] + c * dx + s * dz, T[1] - s * dx + c * dz]; };
// endless path: s = copy index + fraction along the street
const streetAt = (s) => { const k = Math.floor(s), [x, z] = pathAt(s - k); return toWorld(k, x, z); };

const url = (f) => new URL('../assets/models/' + f, import.meta.url);
let PTS_P = null, MESH_P = null;
function loadPoints() {
  return PTS_P ||= fetch(url('street.bin')).then((r) => r.arrayBuffer()).then((buf) => {
    const hl = new DataView(buf).getUint32(0, true);
    const hdr = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
    const n = hdr.n, po = 4 + hl, pb = n * 6, co = po + pb + ((4 - (pb % 4)) % 4);
    return { hdr, pos: new Int16Array(buf, po, n * 3), col: new Uint8Array(buf, co, n * 3) };
  });
}
function loadMesh() {
  return MESH_P ||= Promise.all([
    fetch(url('street_mesh.bin')).then((r) => r.arrayBuffer()),
    fetch(url('street_atlas.webp')).then((r) => r.blob()).then((b) => createImageBitmap(b)),
  ]).then(([buf, img]) => {
    const hl = new DataView(buf).getUint32(0, true);
    const hdr = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
    let o = 4 + hl;
    const pos = new Int16Array(buf, o, hdr.v * 4); o += hdr.v * 8;
    const nor = new Int8Array(buf, o, hdr.v * 4); o += hdr.v * 4;
    const uv = new Float32Array(buf, o, hdr.v * 2); o += hdr.v * 8;
    const idx = new Uint32Array(buf, o, hdr.i);
    // atlas -> pixels (the tiles become the layers of a texture array, so every texture can repeat)
    const cv = new OffscreenCanvas(img.width, img.height), g = cv.getContext('2d');
    g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, img.width, img.height).data;
    return { hdr, pos, nor, uv, idx, px, aw: img.width };
  });
}

// shared colouring: the four looks, the scan pulse, fog
const LOOK = `
uniform float uLook, uThr, uContrast, uH, uPulse, uPulseR, uBright, uFog;
uniform vec3 uPulseC;
vec3 hsv(float h, float s, float v){ vec3 k = clamp(abs(mod(h*6.0 + vec3(0,4,2), 6.0) - 3.0) - 1.0, 0.0, 1.0); return v*mix(vec3(1.0), k, s); }
vec3 lookCol(vec3 c, vec3 p, float shade){
  float lum = dot(c, vec3(0.3, 0.55, 0.15));
  lum = clamp((lum - 0.5)*uContrast + 0.5, 0.0, 1.0);
  int look = int(uLook + 0.5);
  float hgt = (p.y - (${GROUND.toFixed(2)}))/14.0;
  vec3 col;
  if(look == 0) col = c*shade*1.15;
  else if(look == 1) col = vec3(0.2 + lum*0.85)*shade;
  else if(look == 2){ float g = hgt < 0.03 ? step(uThr*0.35, lum) : step(uThr + 0.25, lum); col = mix(vec3(0.9, 0.06, 0.03), vec3(0.25, 0.95, 0.12), g)*(0.8 + lum*0.7)*shade; }
  else col = hsv(0.66 - clamp(hgt, 0.0, 1.0)*0.66 + uH, 0.85, 0.35 + lum*0.7)*shade;
  float d = length(p - uPulseC);
  float sh = exp(-pow((d - uPulseR)/1.6, 2.0))*uPulse;
  return (col + vec3(1.0)*sh*1.2 + col*sh)*uBright;
}`;
// points (lidar)
const PVS = `#version 300 es
layout(location = 0) in vec3 aP; layout(location = 1) in vec3 aC;
uniform mat4 uVP; uniform float uQ, uTime, uSize, uDebris, uTz; uniform vec4 uXf; uniform vec3 uCam;
out vec3 vC; out float vA;
${LOOK}
float h11(float x){ return fract(sin(x*12.9898)*43758.5453); }
void main(){
  vec3 p, c; float sz = 1.0;
  if(uDebris > 0.5){
    float id = float(gl_VertexID);
    p = uCam + vec3(mix(-40.0, 40.0, h11(id)), 0.0, mix(-40.0, 40.0, h11(id + 7.7)));
    p.y = ${GROUND.toFixed(2)} + mod(h11(id + 3.1)*20.0 + uTime*0.15*h11(id + 2.0), 20.0) - 1.0;
    p += vec3(sin(uTime*0.3 + id), 0.0, cos(uTime*0.25 + id*0.7));
    c = vec3(0.85 + 0.15*sin(uTime*4.0 + id)); sz = 1.5 + 2.5*h11(id + 9.0);
    vC = c;
  } else {
    p = aP*uQ;
    vec2 d = p.xz - uXf.zw; float cs = cos(uXf.x), sn = sin(uXf.x);   // copy transform (xz rotate + move)
    p.xz = vec2(cs*d.x + sn*d.y, -sn*d.x + cs*d.y) + vec2(uXf.y, uTz);
    c = aC;
    vC = lookCol(c, p, 1.0);
  }
  vec4 cp = uVP*vec4(p, 1.0);
  gl_Position = cp;
  float dist = max(cp.w, 0.5);
  gl_PointSize = clamp(uSize*sz*28.0/dist, 1.0, 9.0);
  vC *= exp(-dist*0.012*uFog); vA = uDebris > 0.5 ? 0.9 : 0.55;
}`;
const PFS = `#version 300 es
precision highp float;
in vec3 vC; in float vA; out vec4 o;
void main(){ o = vec4(vC*vA, 1.0); }`;
// textured mesh
const MVS = `#version 300 es
layout(location = 0) in vec3 aP; layout(location = 1) in vec3 aN; layout(location = 2) in vec2 aT;
layout(location = 3) in int aL; layout(location = 4) in int aA;
uniform mat4 uVP; uniform float uQ, uTz; uniform vec4 uXf;
out vec3 vN, vW; out vec2 vT; flat out int vL; flat out int vA;
void main(){
  vec3 p = aP*uQ;
  vec2 d = p.xz - uXf.zw; float cs = cos(uXf.x), sn = sin(uXf.x);
  p.xz = vec2(cs*d.x + sn*d.y, -sn*d.x + cs*d.y) + vec2(uXf.y, uTz);
  vec3 n = aN; n.xz = vec2(cs*n.x + sn*n.z, -sn*n.x + cs*n.z);
  vN = n; vW = p; vT = aT; vL = aL; vA = aA;
  gl_Position = uVP*vec4(p, 1.0);
}`;
const MFS = `#version 300 es
precision highp float; precision highp sampler2DArray;
in vec3 vN, vW; in vec2 vT; flat in int vL; flat in int vA; out vec4 o;
uniform sampler2DArray uAtlas; uniform vec3 uCam, uFogC, uMoon;
${LOOK}
void main(){
  vec4 c = vL < 0 ? vec4(0.55, 0.55, 0.55, 1.0) : texture(uAtlas, vec3(vT, float(vL)));
  if(vA > 0 && c.a < 0.45) discard;
  vec3 n = normalize(vN); if(!gl_FrontFacing) n = -n;
  float dif = max(dot(n, normalize(uMoon)), 0.0);
  float shade = 0.35 + 0.75*dif + 0.15*max(n.y, 0.0);
  vec3 col = lookCol(c.rgb, vW, shade);
  float dist = length(vW - uCam);
  col = mix(uFogC, col, exp(-dist*0.012*uFog));
  o = vec4(col, 1.0);
}`;
const LVS = `#version 300 es
layout(location = 0) in vec3 aP;
uniform mat4 uVP; uniform vec4 uXf; uniform float uTz;
out float vF;
void main(){ vec3 p = aP; vec2 d = p.xz - uXf.zw; float cs = cos(uXf.x), sn = sin(uXf.x);
  p.xz = vec2(cs*d.x + sn*d.y, -sn*d.x + cs*d.y) + vec2(uXf.y, uTz);
  vec4 cp = uVP*vec4(p, 1.0); gl_Position = cp; vF = exp(-max(cp.w, 0.0)*0.01); }`;
const LFS = `#version 300 es
precision highp float;
in float vF; uniform float uI; out vec4 o;
void main(){ o = vec4(vec3(1.0, 0.97, 0.9)*vF*uI, 1.0); }`;

function persp(fov, asp, n, f) {
  const t = 1 / Math.tan(fov / 2);
  return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0];
}
function lookAt(e, c) {
  let z = [e[0] - c[0], e[1] - c[1], e[2] - c[2]]; const zl = Math.hypot(...z) || 1; z = z.map((v) => v / zl);
  let x = [z[2], 0, -z[0]]; const xl = Math.hypot(...x) || 1; x = x.map((v) => v / xl);
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
    -(x[0] * e[0] + x[1] * e[1] + x[2] * e[2]), -(y[0] * e[0] + y[1] * e[1] + y[2] * e[2]), -(z[0] * e[0] + z[1] * e[1] + z[2] * e[2]), 1];
}
function mul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
const hs = (x) => { const v = Math.sin(x * 12.9898) * 43758.5453; return v - Math.floor(v); };

class LidarStreet {
  constructor(gl) {
    this.gl = gl; this.t = 0; this.error = null;
    this.pprog = new Program(gl, PVS, PFS, 'lidar-street');
    this.mprog = new Program(gl, MVS, MFS, 'street-mesh');
    this.lprog = new Program(gl, LVS, LFS, 'lidar-wires');
    this.seg = -1; this.shot = null; this.pulseT = 9; this.pulseC = [0, GROUND, 0]; this.kn = -1;
    this.s = 0.05;   // position along the endless street (copies)
    this.wantPts = false; this.wantMesh = false;
  }
  _loadPts() {
    if (this.wantPts) return; this.wantPts = true;
    loadPoints().then((d) => this._uploadPts(d)).catch((e) => { this.error = 'street points: ' + e.message; });
  }
  _loadMesh() {
    if (this.wantMesh) return; this.wantMesh = true;
    loadMesh().then((d) => this._uploadMesh(d)).catch((e) => { this.error = 'street model: ' + e.message; });
  }
  _uploadPts(d) {
    const gl = this.gl;
    this.n = d.hdr.n; this.q = d.hdr.q;
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
    this.bp = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.bp); gl.bufferData(gl.ARRAY_BUFFER, d.pos, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.SHORT, true, 0, 0);
    this.bc = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.bc); gl.bufferData(gl.ARRAY_BUFFER, d.col, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.UNSIGNED_BYTE, true, 0, 0);
    this.dvao = gl.createVertexArray();
    gl.bindVertexArray(null);
    this.ptsReady = true;
  }
  _uploadMesh(d) {
    const gl = this.gl, H = d.hdr;
    this.mq = H.q; this.mcount = H.i;
    this.mvao = gl.createVertexArray(); gl.bindVertexArray(this.mvao);
    this.mbufs = [];
    const buf = (data) => { const b = gl.createBuffer(); this.mbufs.push(b); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
    buf(d.pos);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.SHORT, true, 8, 0);
    gl.enableVertexAttribArray(3); gl.vertexAttribIPointer(3, 1, gl.SHORT, 8, 6);
    buf(d.nor);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.BYTE, true, 4, 0);
    gl.enableVertexAttribArray(4); gl.vertexAttribIPointer(4, 1, gl.BYTE, 4, 3);
    buf(d.uv);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);
    const ib = gl.createBuffer(); this.mbufs.push(ib); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, d.idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    // texture array: one layer per tile of the atlas
    const T = H.tile;
    this.atlas = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.atlas);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.floor(Math.log2(T)) + 1, gl.RGBA8, T, T, H.n);
    // 3D uploads refuse flip / premultiply (the app turns them on for video frames): off while uploading
    const fy = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL), pm = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL), al = gl.getParameter(gl.UNPACK_ALIGNMENT);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    const tile = new Uint8Array(T * T * 4), src = d.px, rowB = d.aw * 4;
    for (let k = 0; k < H.n; k++) {
      const x0 = (k % H.cols) * T * 4, y0 = Math.floor(k / H.cols) * T;
      for (let y = 0; y < T; y++) { const o = (y0 + y) * rowB + x0; tile.set(src.subarray(o, o + T * 4), y * T * 4); }
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, k, T, T, 1, gl.RGBA, gl.UNSIGNED_BYTE, tile);
    }
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, fy); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, pm); gl.pixelStorei(gl.UNPACK_ALIGNMENT, al);
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    this.meshReady = true;
  }
  _wires() {
    if (this.lvao) return;
    const gl = this.gl, L = [];
    for (let i = 0; i < 14; i++) {
      const t = hs(i * 3.1 + 0.4), [cx, cz] = pathAt(t), an = (hs(i * 7.7) - 0.5) * 1.2 + (i % 3 === 0 ? 1.4 : 0);
      const half = 14 + hs(i * 2.3) * 16, hy = GROUND + 8 + hs(i * 5.1) * 6, sag = 0.6 + hs(i) * 1.2;
      const ax = cx - Math.cos(an) * half, az = cz - Math.sin(an) * half, bx = cx + Math.cos(an) * half, bz = cz + Math.sin(an) * half;
      for (let k = 0; k < 16; k++) {
        const f0 = k / 16, f1 = (k + 1) / 16;
        L.push(ax + (bx - ax) * f0, hy - sag * 4 * f0 * (1 - f0), az + (bz - az) * f0, ax + (bx - ax) * f1, hy - sag * 4 * f1 * (1 - f1), az + (bz - az) * f1);
      }
    }
    this.nl = L.length / 3;
    this.lvao = gl.createVertexArray(); gl.bindVertexArray(this.lvao);
    this.bl = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.bl); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(L), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }
  _newShot(seg, mode) {
    const r = (k) => hs(seg * 1.37 + k * 4.11 + 0.3);
    const m = mode === 4 ? Math.floor(r(9) * 4) : mode;
    if (m === 1) return { m, h: 1.6 + r(3) * 2.5, side: (r(4) - 0.5) * 8 };                         // street level
    if (m === 2) return { m, h: 10 + r(3) * 18, rad: 14 + r(4) * 16, a0: r(5) * 6.28, dir: r(6) < 0.5 ? 1 : -1 };   // orbit
    if (m === 3) return { m, h: 30 + r(3) * 20, side: (r(4) - 0.5) * 10 };                           // straight down
    return { m: 0, h: 14 + r(3) * 20, back: 0.06 + r(4) * 0.08, side: (r(6) - 0.5) * 16, tilt: r(7) }; // overhead, behind
  }
  step(prm, a, dt, time, quad, target) {
    const gl = this.gl;
    target.bind();
    const render = Math.round(prm.render ?? 0);   // 0 model, 1 model + points, 2 points
    const fogC = [0.03, 0.035, 0.05].map((v) => v * (prm.sky ?? 1));
    gl.clearColor(render === 2 ? 0 : fogC[0], render === 2 ? 0 : fogC[1], render === 2 ? 0 : fogC[2], 1); gl.clear(gl.COLOR_BUFFER_BIT);
    if (this.error) throw new Error(this.error);
    if (render !== 2) this._loadMesh();
    if (render !== 0) this._loadPts();
    this._wires();
    const sp = prm.speed ?? 1;
    this.t += dt * sp;
    // travel: down the endless street (units / second → copies)
    const LEN = Math.hypot(E0[0] - S0[0], E0[1] - S0[1]);
    this.s += dt * sp * (prm.travel ?? 4) / LEN;
    // camera shot: a new height / angle every N beats, the travel never stops
    const every = Math.max(1, prm.every ?? 8), mode = Math.round(prm.cam ?? 4);
    const seg = Math.floor((a.clock || this.t * 2) / every);
    if (seg !== this.seg || !this.shot || this.shotMode !== mode) { this.seg = seg; this.shotMode = mode; this.shot = this._newShot(seg, mode); this.st = 0; }
    this.st += dt * sp;
    const s = this.shot, here = streetAt(this.s), ahead = streetAt(this.s + 0.08), back = streetAt(this.s - (s.back || 0));
    const fx = ahead[0] - here[0], fz = ahead[1] - here[1], fl = Math.hypot(fx, fz) || 1, rx = fz / fl, rz = -fx / fl;
    let eye, ctr;
    if (s.m === 1) { eye = [here[0] + rx * s.side * 0.5, GROUND + s.h, here[1] + rz * s.side * 0.5]; ctr = [ahead[0], GROUND + s.h * 0.8, ahead[1]]; }
    else if (s.m === 2) { const an = s.a0 + this.st * 0.15 * s.dir * (prm.drift ?? 1); eye = [here[0] + Math.cos(an) * s.rad, GROUND + s.h, here[1] + Math.sin(an) * s.rad]; ctr = [here[0], GROUND + 1, here[1]]; }
    else if (s.m === 3) { eye = [here[0] + rx * s.side, GROUND + s.h, here[1] + rz * s.side + 0.01]; ctr = [here[0] + rx * s.side, GROUND, here[1] + rz * s.side]; }
    else { eye = [back[0] + rx * s.side * 0.4, GROUND + s.h, back[1] + rz * s.side * 0.4]; ctr = [ahead[0] + rx * s.side * 0.1, GROUND + s.tilt * 3, ahead[1]]; }
    const sh = prm.shake ?? 0.3;
    eye[0] += Math.sin(this.t * 1.3) * 0.3 * sh; eye[1] += Math.sin(this.t * 1.7) * 0.2 * sh;
    const W = target.w, H = target.h;
    const VP = mul(persp((prm.fov ?? 60) * Math.PI / 180, W / H, 0.3, 500), lookAt(eye, ctr));
    // scan pulse from the view centre on each kick
    const pOn = prm.pulse ?? 1;
    if ((a.kickN || 0) !== this.kn) { if (this.kn >= 0 && pOn > 0) { this.pulseT = 0; this.pulseC = [ctr[0], GROUND, ctr[2]]; } this.kn = a.kickN || 0; }
    this.pulseT += dt;
    const look = Math.round(prm.look ?? 0);
    const setLook = (p) => p.f1('uLook', look).f1('uThr', prm.thr ?? 0.35).f1('uContrast', prm.contrast ?? 1.1).f1('uH', prm.hue ?? 0)
      .f1('uPulse', pOn * Math.exp(-this.pulseT * 1.2)).f1('uPulseR', this.pulseT * 28).f3('uPulseC', ...this.pulseC)
      .f1('uBright', prm.bright ?? 1.3).f1('uFog', prm.fog ?? 1);
    // the copies around the camera
    const k0 = Math.floor(this.s), copies = [k0 - 1, k0, k0 + 1, k0 + 2];
    // copy k in the shaders: p.xz = R(th)·(p.xz - S0) + T
    const setXf = (p, k) => { const { th, T } = copyXf(k); p.f4('uXf', th, T[0], S0[0], S0[1]).f1('uTz', T[1]); };
    gl.viewport(0, 0, W, H);
    if (render !== 2 && this.meshReady) {
      // the textured model (depth tested): needs a depth buffer on the target
      this._depth(target);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
      const mp = this.mprog.use();
      gl.uniformMatrix4fv(mp.u('uVP'), false, VP);
      setLook(mp).f1('uQ', this.mq).f3('uCam', ...eye).f3('uFogC', ...fogC).f3('uMoon', -0.4, 0.8, 0.3).i1('uAtlas', 0);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.atlas);
      gl.bindVertexArray(this.mvao);
      for (const k of copies) { setXf(mp, k); gl.drawElements(gl.TRIANGLES, this.mcount, gl.UNSIGNED_INT, 0); }
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
      gl.disable(gl.DEPTH_TEST);
      this._undepth(target);
    }
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    if (render !== 0 && this.ptsReady) {
      const pr = this.pprog.use();
      gl.uniformMatrix4fv(pr.u('uVP'), false, VP);
      setLook(pr).f1('uQ', this.q).f1('uTime', this.t).f1('uSize', (prm.size ?? 1) * Math.min(W, H) / 1080 * 1.6).f1('uDebris', 0).f3('uCam', ...eye)
        .f1('uLook', look === 0 ? 1 : look);
      if (render === 1) pr.f1('uBright', (prm.bright ?? 1.3) * 0.5);
      gl.bindVertexArray(this.vao);
      const dens = Math.max(0.05, Math.min(1, prm.dens ?? 1));
      for (const k of copies) { setXf(pr, k); gl.drawArrays(gl.POINTS, 0, Math.floor(this.n * dens)); }
    }
    const nd = Math.round((prm.debris ?? 0.25) * 3000);
    if (nd > 0) {
      const pr = this.pprog.use();
      gl.uniformMatrix4fv(pr.u('uVP'), false, VP);
      setLook(pr).f1('uTime', this.t).f1('uSize', (prm.size ?? 1) * Math.min(W, H) / 1080 * 1.6).f1('uDebris', 1).f3('uCam', ...eye);
      if (!this.dvao) this.dvao = gl.createVertexArray();
      gl.bindVertexArray(this.dvao); gl.drawArrays(gl.POINTS, 0, nd);
    }
    const wi = prm.wires ?? 1;
    if (wi > 0) {
      const lp = this.lprog.use(); gl.uniformMatrix4fv(lp.u('uVP'), false, VP);
      lp.f1('uI', wi * (1.2 + 0.8 * Math.exp(-(a.kickT ?? 9) / 0.2)));
      gl.bindVertexArray(this.lvao);
      for (const k of copies) { setXf(lp, k); gl.drawArrays(gl.LINES, 0, this.nl); }
    }
    gl.bindVertexArray(null); gl.disable(gl.BLEND);
  }
  // a depth buffer attached to the target while the model is drawn
  _depth(target) {
    const gl = this.gl;
    if (!this.db || this.dbW !== target.w || this.dbH !== target.h) {
      if (this.db) gl.deleteRenderbuffer(this.db);
      this.db = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, this.db);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, target.w, target.h); this.dbW = target.w; this.dbH = target.h;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.db);
  }
  _undepth(target) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, null);
  }
  dispose() {
    const gl = this.gl;
    this.pprog.dispose(); this.mprog.dispose(); this.lprog.dispose();
    for (const b of [this.bp, this.bc, this.bl, ...(this.mbufs || [])]) if (b) gl.deleteBuffer(b);
    for (const v of [this.vao, this.lvao, this.dvao, this.mvao]) if (v) gl.deleteVertexArray(v);
    if (this.atlas) gl.deleteTexture(this.atlas);
    if (this.db) gl.deleteRenderbuffer(this.db);
  }
}

export const STREET_GENERATOR = {
  id: 'v_lidarstreet', name: 'Lidar Street (endless 3D street: model / point cloud)', particles: true,
  create: (gl) => new LidarStreet(gl),
  params: [
    OPT('render', 'Draw as', ['Textured model', 'Model + lidar points', 'Lidar points only'], 0),
    OPT('look', 'Look', ['Model colours', 'Grey intensity', 'Red / green classes', 'Height colours'], 0),
    OPT('cam', 'Camera', ['Overhead, following', 'Street level', 'Orbit (moving)', 'Straight down', 'Mixed shots'], 4),
    P('travel', 'Travel speed (along the street)', 0, 20, 4), P('every', 'New shot every N beats', 1, 32, 8, { int: true }),
    P('drift', 'Orbit speed', 0, 3, 1), P('speed', 'Speed', 0, 3, 1),
    P('size', 'Point size', 0.3, 3, 1), P('dens', 'Point density', 0.05, 1, 1), P('contrast', 'Contrast', 0.3, 3, 1.1), P('bright', 'Brightness', 0.2, 4, 1.3),
    P('thr', 'Red / green split', 0, 1, 0.35), P('hue', 'Height colour shift', 0, 1, 0),
    P('pulse', 'Scan pulse on kick', 0, 2, 1), P('wires', 'Power lines', 0, 2, 1), P('debris', 'Floating debris', 0, 1, 0.25),
    P('fog', 'Fog', 0, 3, 1), P('sky', 'Sky brightness', 0, 4, 1),
    P('shake', 'Camera shake', 0, 2, 0.3), P('fov', 'Field of view', 30, 100, 60),
  ],
};
