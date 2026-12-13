// 3D Object Engine: one engine for every 3D model (the library's and the ones you import). Any model can
//  - break into shards (Voronoi pieces of adjustable size, or single triangles = dust) that fly apart, spin, fall
//    and re-form: by hand, on the kick, breathing with the music, or a full explosion with gravity
//  - grow a relief (noise displacement along the surface, pulsing with the bass)
//  - turn into particles sampled on its surface, dissolve into them (a sweep across the model), and leave particle
//    trails that follow the object as it moves
//  - be drawn as shaded, chrome, glass / x-ray, wireframe, its own colours, toon or hologram
import { Program, FULLSCREEN_VS, FBO } from './gl.js';
import { loadModel, loadModelLite, MODEL_NAMES } from './models3d.js';

const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0, extra = {}) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]), ...extra });

const NOISE = `
float h13(vec3 p){ p = fract(p*0.3183099 + 0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x + p.y + p.z)); }
float vn3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0 - 2.0*f);
  return mix(mix(mix(h13(i), h13(i + vec3(1,0,0)), f.x), mix(h13(i + vec3(0,1,0)), h13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h13(i + vec3(0,0,1)), h13(i + vec3(1,0,1)), f.x), mix(h13(i + vec3(0,1,1)), h13(i + vec3(1,1,1)), f.x), f.y), f.z); }
float fbm3(vec3 p){ return vn3(p)*0.55 + vn3(p*2.03 + 1.7)*0.3 + vn3(p*4.1 + 3.1)*0.15; }
vec3 flow(vec3 p, float t){ return vec3(fbm3(p + vec3(0.0, t, 0.0)), fbm3(p + vec3(5.2, 1.3, t)), fbm3(p + vec3(t, 9.1, 2.7))) - 0.5; }
mat3 axisRot(vec3 a, float ang){ float c = cos(ang), s = sin(ang), k = 1.0 - c;
  return mat3(c + a.x*a.x*k, a.y*a.x*k + a.z*s, a.z*a.x*k - a.y*s, a.x*a.y*k - a.z*s, c + a.y*a.y*k, a.z*a.y*k + a.x*s, a.x*a.z*k + a.y*s, a.y*a.z*k - a.x*s, c + a.z*a.z*k); }
`;

// the mesh as separate triangles: each knows its piece (centre + random numbers) and its corner (barycentric)
const MESH_VS = `#version 300 es
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec3 aC; layout(location=3) in vec4 aR;
layout(location=4) in vec4 aCol; layout(location=5) in vec3 aB;
uniform mat4 uM, uVP; uniform float uTime, uRelief, uRScale, uShat, uDist, uSpin, uShrink, uGrav, uSweep, uSweepW, uDissolve;
out vec3 vN, vW, vB, vL; out vec4 vCol; out float vPiece, vCut;
${NOISE}
void main(){
  vec3 p = aP, n = aN;
  // relief along the surface
  float d = (fbm3(p*uRScale + vec3(0.0, uTime*0.4, 0.0)) - 0.45)*uRelief;
  p += n*d;
  // shards fly from the centre, spin around their own centre, shrink and fall
  float s = uShat*(0.55 + 0.9*aR.w);
  if(s > 0.0){
    vec3 dir = normalize(aC*1.2 + (aR.xyz - 0.5)*0.9 + vec3(0.0, 0.15, 0.0));
    mat3 R = axisRot(normalize(aR.zxy - 0.5 + 1e-3), s*uSpin*6.0*(aR.x - 0.3));
    vec3 c = aC + n*d;
    p = c + R*(p - c)*max(0.0, 1.0 - uShrink*s) + dir*s*uDist - vec3(0.0, 1.0, 0.0)*s*s*uGrav;
    n = R*n;
  }
  // dissolve sweep (bottom to top): the surface ahead of the sweep is cut away (particles take over)
  vCut = (aC.y + (aR.y - 0.5)*uSweepW) - (uSweep*2.4 - 1.2);
  vec4 w = uM*vec4(p, 1.0);
  vW = w.xyz; vN = mat3(uM)*n; vB = aB; vCol = aCol; vPiece = aR.w; vL = aP;
  gl_Position = uVP*w;
}`;
const MESH_FS = `#version 300 es
precision highp float;
in vec3 vN, vW, vB, vL; in vec4 vCol; in float vPiece, vCut; out vec4 o;
uniform vec3 uCam, uTint, uRimC; uniform float uLook, uPieceCol, uWire, uTime, uFlash, uDissolve, uScan, uAlphaLook;
vec3 hsv(vec3 c){ vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0/3.0, 1.0/3.0))*6.0 - 3.0); return c.z*mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y); }
vec3 env(vec3 r){ float b = sin(r.y*5.0 + atan(r.z, r.x)*2.0); vec3 c = mix(vec3(0.05, 0.06, 0.08), vec3(0.85, 0.9, 1.0), smoothstep(-0.2, 0.9, r.y));
  c += vec3(1.0)*smoothstep(0.96, 1.0, abs(b))*0.6; return c; }
void main(){
  if(uDissolve > 0.0 && vCut < 0.0) discard;
  vec3 n = normalize(vN), v = normalize(uCam - vW);
  if(dot(n, v) < 0.0) n = -n;
  float ndv = max(dot(n, v), 0.0), fr = pow(1.0 - ndv, 3.0);
  vec3 L = normalize(vec3(0.5, 0.8, 0.6)), L2 = normalize(vec3(-0.8, 0.2, -0.4));
  float dif = max(dot(n, L), 0.0), dif2 = max(dot(n, L2), 0.0);
  vec3 r = reflect(-v, n);
  vec3 base = uTint;
  if(uPieceCol > 0.0) base = mix(base, hsv(vec3(fract(vPiece*7.13), 0.75, 1.0)), uPieceCol);
  int look = int(uLook + 0.5);
  vec3 c; float a = 1.0;
  float edge = min(min(vB.x, vB.y), vB.z); float wire = 1.0 - smoothstep(0.0, fwidth(edge)*1.5*uWire, edge);
  if(look == 0){ c = base*(0.08 + dif*0.85 + dif2*0.25) + vec3(1.0)*pow(max(dot(r, L), 0.0), 40.0)*0.4 + uRimC*fr*0.8; }
  else if(look == 1){ c = env(r)*mix(vec3(1.0), base, 0.5)*(0.6 + fr) + uRimC*fr*0.5; }
  else if(look == 2){ c = base*(fr*1.4 + 0.06) + uRimC*fr*0.6; a = clamp(fr*1.2 + 0.08, 0.0, 1.0); }
  else if(look == 3){ c = base*wire*0.55 + base*0.015; a = max(wire*0.5, 0.015); }
  else if(look == 4){ c = vCol.rgb*mix(vec3(1.0), base, 0.15)*(0.25 + dif*0.8 + dif2*0.2) + vec3(1.0)*pow(max(dot(r, L), 0.0), 50.0)*0.25 + uRimC*fr*0.4; }
  else if(look == 5){ float t = dif > 0.55 ? 1.0 : dif > 0.2 ? 0.55 : 0.18; c = base*t + vec3(1.0)*step(0.7, fr)*0.6; }
  else { float sl = 0.5 + 0.5*sin(vW.y*120.0 - uTime*6.0); c = base*(fr*1.5 + 0.12 + 0.25*sl) + base*wire*0.6; a = clamp(fr + 0.2 + 0.2*sl, 0.0, 1.0); }
  if(look != 3) c += base*wire*uWire*0.8*step(0.01, uWire);
  // a scan line sweeping over the object
  if(uScan > 0.0){ float y = fract(uTime*0.25)*2.6 - 1.3; c += uRimC*exp(-abs(vL.y - y)*30.0)*uScan*1.5; }
  // the dissolve edge glows
  if(uDissolve > 0.0) c += uRimC*exp(-vCut*25.0)*2.0;
  c *= 1.0 + uFlash;
  o = vec4(c*a, a);
}`;

// surface particles: dissolve, swarm / drift, trails that follow the object (drawn with older matrices)
const PT_VS = `#version 300 es
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec4 aR; layout(location=3) in vec4 aCol;
uniform mat4 uM, uVP; uniform float uTime, uSize, uDrift, uSweep, uSweepW, uDissolve, uRelief, uRScale, uTrail, uRes, uLive, uShat, uDist, uGrav;
out vec4 vCol; out float vA;
${NOISE}
void main(){
  vec3 p = aP;
  float d = (fbm3(p*uRScale + vec3(0.0, uTime*0.4, 0.0)) - 0.45)*uRelief;
  p += aN*d;
  // the particles ride along with the shards
  float s = uShat*(0.55 + 0.9*aR.w);
  vec3 dir = normalize(p*1.2 + (aR.xyz - 0.5)*0.9 + vec3(0.0, 0.15, 0.0));
  p += dir*s*uDist - vec3(0.0, 1.0, 0.0)*s*s*uGrav;
  // free particles: drift away on a flow field (more where the dissolve sweep has passed)
  float cut = (p.y + (aR.y - 0.5)*uSweepW) - (uSweep*2.4 - 1.2);
  float freeA = uDrift + (uDissolve > 0.0 ? clamp(-cut*2.0, 0.0, 1.0)*uDissolve : 0.0);
  float age = fract(aR.z + uTime*0.15);
  vec3 off = flow(p*1.7 + aR.xyz*3.0, uTime*0.3)*2.5 + vec3(0.0, 0.6, 0.0)*age;
  p += off*freeA*(0.3 + age);
  vec4 w = uM*vec4(p, 1.0);
  gl_Position = uVP*w;
  float fade = (uDissolve > 0.0 ? (cut < 0.0 ? 1.0 - age*clamp(freeA, 0.0, 1.0) : uLive) : 1.0)*(1.0 - uTrail);
  vA = fade;
  vCol = aCol;
  gl_PointSize = clamp(uSize*uRes*0.0016/max(gl_Position.w, 0.1)*(0.6 + aR.x), 1.0, 12.0);
}`;
const PT_FS = `#version 300 es
precision highp float;
in vec4 vCol; in float vA; out vec4 o;
uniform vec3 uTint; uniform float uUseCol, uBright;
void main(){
  vec2 q = gl_PointCoord*2.0 - 1.0; float r = dot(q, q); if(r > 1.0) discard;
  float g = exp(-r*3.0);
  vec3 c = mix(uTint, vCol.rgb, uUseCol)*uBright;
  o = vec4(c*g*vA, g*vA);
}`;
const COMP_FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uTex; uniform vec2 uRes; uniform float uGlow, uBright, uBg; uniform vec3 uBgC;
void main(){
  vec4 c = texture(uTex, vUv);
  vec3 g = vec3(0.0); vec2 px = 1.0/uRes;
  for(int i = 0; i < 12; i++){ float a = float(i)*0.5236; vec2 d = vec2(cos(a), sin(a));
    g += texture(uTex, vUv + d*px*6.0).rgb + texture(uTex, vUv + d*px*16.0).rgb*0.7; }
  g /= 20.0;
  vec3 col = c.rgb*uBright + g*uGlow;
  vec3 bg = uBgC*uBg*(1.0 - length(vUv - 0.5)*0.9);
  float al = clamp(c.a + dot(g, vec3(0.33))*uGlow, 0.0, 1.0);
  o = vec4(col + bg*(1.0 - al), max(al, step(0.001, uBg)));
}`;

function persp(fov, asp, n, f) { const t = 1 / Math.tan(fov / 2); return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]; }
function mul(a, b) { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; }
function rotY(t) { const c = Math.cos(t), s = Math.sin(t); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; }
function rotX(t) { const c = Math.cos(t), s = Math.sin(t); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; }
function rotZ(t) { const c = Math.cos(t), s = Math.sin(t); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; }
function trans(x, y, z, k = 1) { return [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, x, y, z, 1]; }
const hsv = (h, s, v) => [5, 3, 1].map((n) => { const q = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(q, 4 - q, 1)); });
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }

// split the mesh into pieces: Voronoi cells around K seeds (a grid speeds up the nearest-seed search)
function pieces(V, F, K) {
  const nt = F.length / 3, cen = new Float32Array(nt * 3);
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) cen[t * 3 + k] = (V[F[t * 3] * 3 + k] + V[F[t * 3 + 1] * 3 + k] + V[F[t * 3 + 2] * 3 + k]) / 3;
  const piece = new Int32Array(nt);
  if (K >= nt) { for (let t = 0; t < nt; t++) piece[t] = t; return { piece, n: nt, cen }; }
  const r = rng(K * 7919 + nt), seeds = new Float32Array(K * 3);
  for (let k = 0; k < K; k++) { const t = Math.floor(r() * nt); seeds.set(cen.subarray(t * 3, t * 3 + 3), k * 3); }
  const cell = Math.max(0.02, 2.4 / Math.cbrt(K)), grid = new Map(), key = (x, y, z) => x * 73856093 ^ y * 19349663 ^ z * 83492791;
  for (let k = 0; k < K; k++) { const g = key(Math.floor(seeds[k * 3] / cell), Math.floor(seeds[k * 3 + 1] / cell), Math.floor(seeds[k * 3 + 2] / cell)); (grid.get(g) || grid.set(g, []).get(g)).push(k); }
  for (let t = 0; t < nt; t++) {
    const x = cen[t * 3], y = cen[t * 3 + 1], z = cen[t * 3 + 2], gx = Math.floor(x / cell), gy = Math.floor(y / cell), gz = Math.floor(z / cell);
    let best = 0, bd = 1e9;
    for (let rad = 1; rad <= 3 && bd === 1e9; rad++) for (let a = -rad; a <= rad; a++) for (let b = -rad; b <= rad; b++) for (let c = -rad; c <= rad; c++) {
      const l = grid.get(key(gx + a, gy + b, gz + c)); if (!l) continue;
      for (const k of l) { const d = (seeds[k * 3] - x) ** 2 + (seeds[k * 3 + 1] - y) ** 2 + (seeds[k * 3 + 2] - z) ** 2; if (d < bd) { bd = d; best = k; } }
    }
    if (bd === 1e9) for (let k = 0; k < K; k++) { const d = (seeds[k * 3] - x) ** 2 + (seeds[k * 3 + 1] - y) ** 2 + (seeds[k * 3 + 2] - z) ** 2; if (d < bd) { bd = d; best = k; } }
    piece[t] = best;
  }
  return { piece, n: K, cen };
}

class ObjectEngine {
  constructor(gl) {
    this.gl = gl; this.t = 0; this.error = null; this.key = ''; this.ptKey = '';
    this.mesh = new Program(gl, MESH_VS, MESH_FS, 'object-mesh');
    this.pts = new Program(gl, PT_VS, PT_FS, 'object-points');
    this.comp = new Program(gl, FULLSCREEN_VS, COMP_FS, 'object-comp');
    this.shat = 0; this.kickN = -1; this.boom = 99; this.hist = []; this.spin = 0; this.sweep = 0;
  }
  _build(mi, budget, K) {
    const key = mi + ':' + budget + ':' + K;
    if (key === this.key) return;
    this.key = key; this.ready = false;
    loadModelLite(mi, budget).then((m) => {
      if (this.key !== key) return;
      const V = m.V, F = m.F, N = m.N, C = m.C, nt = F.length / 3;
      const { piece, n: np, cen } = pieces(V, F, Math.max(1, K));
      // piece centres + random numbers
      const pc = new Float32Array(np * 4);
      for (let t = 0; t < nt; t++) { const k = piece[t]; pc[k * 4] += cen[t * 3]; pc[k * 4 + 1] += cen[t * 3 + 1]; pc[k * 4 + 2] += cen[t * 3 + 2]; pc[k * 4 + 3]++; }
      const r = rng(np + 17), pr = new Uint8Array(np * 4);
      for (let k = 0; k < np; k++) { const c = pc[k * 4 + 3] || 1; pc[k * 4] /= c; pc[k * 4 + 1] /= c; pc[k * 4 + 2] /= c; for (let j = 0; j < 4; j++) pr[k * 4 + j] = Math.floor(r() * 255); }
      const nv = nt * 3, aP = new Float32Array(nv * 3), aN = new Float32Array(nv * 3), aC = new Float32Array(nv * 3), aR = new Uint8Array(nv * 4), aCol = new Uint8Array(nv * 4), aB = new Uint8Array(nv * 4);
      for (let t = 0; t < nt; t++) {
        const k = piece[t];
        for (let j = 0; j < 3; j++) {
          const v = F[t * 3 + j], o = t * 3 + j;
          aP.set(V.subarray(v * 3, v * 3 + 3), o * 3); aN.set(N.subarray(v * 3, v * 3 + 3), o * 3);
          aC[o * 3] = pc[k * 4]; aC[o * 3 + 1] = pc[k * 4 + 1]; aC[o * 3 + 2] = pc[k * 4 + 2];
          aR.set(pr.subarray(k * 4, k * 4 + 4), o * 4);
          if (C) aCol.set(C.subarray(v * 4, v * 4 + 4), o * 4); else aCol.fill(255, o * 4, o * 4 + 4);
          aB[o * 4 + j] = 255;
        }
      }
      const gl = this.gl;
      this._free('m');
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      const bufs = [];
      const att = (loc, data, size, type, norm) => { const b = gl.createBuffer(); bufs.push(b); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, type, norm, 0, 0); };
      att(0, aP, 3, gl.FLOAT, false); att(1, aN, 3, gl.FLOAT, false); att(2, aC, 3, gl.FLOAT, false); att(3, aR, 4, gl.UNSIGNED_BYTE, true); att(4, aCol, 4, gl.UNSIGNED_BYTE, true); att(5, aB, 3, gl.UNSIGNED_BYTE, true);
      gl.bindVertexArray(null);
      this.m = { vao, bufs, count: nv }; this.hasCol = !!C;
      this.ready = true;
    }).catch((e) => { this.error = 'model: ' + e.message; });
  }
  _buildPts(mi, count) {
    const key = mi + ':' + count;
    if (key === this.ptKey) return;
    this.ptKey = key; this.ptReady = false;
    loadModel(mi).then((m) => {
      if (this.ptKey !== key) return;
      const V = m.V, F = m.F, N = m.N, C = m.C, nt = F.length / 3;
      // area-weighted random points on the surface
      const cum = new Float64Array(nt); let tot = 0;
      for (let t = 0; t < nt; t++) {
        const a = F[t * 3] * 3, b = F[t * 3 + 1] * 3, c = F[t * 3 + 2] * 3;
        const ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2], vx = V[c] - V[a], vy = V[c + 1] - V[a + 1], vz = V[c + 2] - V[a + 2];
        tot += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2; cum[t] = tot;
      }
      const r = rng(count + nt), P = new Float32Array(count * 3), Nn = new Float32Array(count * 3), R = new Uint8Array(count * 4), Cl = new Uint8Array(count * 4);
      for (let i = 0; i < count; i++) {
        const x = r() * tot; let lo = 0, hi = nt - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < x) lo = mid + 1; else hi = mid; }
        let u = r(), v = r(); if (u + v > 1) { u = 1 - u; v = 1 - v; } const w = 1 - u - v;
        const ia = F[lo * 3], ib = F[lo * 3 + 1], ic = F[lo * 3 + 2];
        for (let k = 0; k < 3; k++) { P[i * 3 + k] = V[ia * 3 + k] * w + V[ib * 3 + k] * u + V[ic * 3 + k] * v; Nn[i * 3 + k] = N[ia * 3 + k] * w + N[ib * 3 + k] * u + N[ic * 3 + k] * v; }
        for (let k = 0; k < 4; k++) R[i * 4 + k] = Math.floor(r() * 255);
        if (C) for (let k = 0; k < 4; k++) Cl[i * 4 + k] = C[ia * 4 + k] * w + C[ib * 4 + k] * u + C[ic * 4 + k] * v; else Cl.fill(255, i * 4, i * 4 + 4);
      }
      const gl = this.gl;
      this._free('p');
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      const bufs = [];
      const att = (loc, data, size, type, norm) => { const b = gl.createBuffer(); bufs.push(b); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, type, norm, 0, 0); };
      att(0, P, 3, gl.FLOAT, false); att(1, Nn, 3, gl.FLOAT, false); att(2, R, 4, gl.UNSIGNED_BYTE, true); att(3, Cl, 4, gl.UNSIGNED_BYTE, true);
      gl.bindVertexArray(null);
      this.p = { vao, bufs, count };
      this.ptReady = true;
    }).catch((e) => { this.error = 'model: ' + e.message; });
  }
  _free(w) {
    const gl = this.gl, o = this[w];
    if (!o) return;
    for (const b of o.bufs) gl.deleteBuffer(b);
    gl.deleteVertexArray(o.vao); this[w] = null;
  }
  step(prm, a, dt, time, quad, target) {
    const gl = this.gl, w = target.w, h = target.h;
    if (this.error) throw new Error(this.error);
    const sp = prm.speed ?? 1, react = prm.react ?? 1;
    this.t += dt * sp;
    const mi = Math.round(prm.model ?? 1);
    const pieceN = [0, 24, 80, 250, 800, 3000, 1e9][Math.round(prm.pieces ?? 3)];
    const tris = [20000, 60000, 120000, 250000][Math.round(prm.detail ?? 2)];
    this._build(mi, tris, pieceN);
    const ptMix = prm.ptMix ?? 0, dis = prm.dissolve ?? 0, trails = Math.round(prm.trails ?? 0);
    const wantPts = ptMix > 0 || dis > 0 || trails > 0;
    if (wantPts) this._buildPts(mi, [20000, 60000, 150000, 400000][Math.round(prm.ptCount ?? 2)]);

    // ---- break / explode amount
    const kickT = a.kickT ?? 9, kN = a.kickN ?? 0, mode = Math.round(prm.breakMode ?? 0);
    const amt = prm.amount ?? 0;
    let shat = 0;
    if (mode === 1) shat = amt;                                                                // by hand
    else if (mode === 2) {                                                                     // burst on the kick, then re-form
      if (kN !== this.kickN) { this.kickN = kN; if (kN % Math.max(1, Math.round(prm.every ?? 4)) === 0) this.boom = 0; }
      this.boom += dt * sp;
      const hold = prm.hold ?? 0.6, back = prm.back ?? 1.2, b = this.boom;
      shat = b < 0.12 ? b / 0.12 : b < 0.12 + hold ? 1 : Math.max(0, 1 - (b - 0.12 - hold) / back);
      shat = (shat < 1 ? shat * shat * (3 - 2 * shat) : 1) * Math.max(0.05, amt || 1);
    } else if (mode === 3) shat = (0.5 - 0.5 * Math.cos(this.t * (prm.rate ?? 0.5) * Math.PI)) * (amt || 1);   // breathing
    else if (mode === 4) shat = Math.min(1.5, (a.bass || 0) * 1.6 * react) * (amt || 1);         // with the bass
    this.shat += (shat - this.shat) * Math.min(1, dt * 14);
    const grav = mode === 2 ? (prm.gravity ?? 0.6) : (prm.gravity ?? 0.6) * 0.3;

    // ---- dissolve sweep
    const dm = Math.round(prm.dissolveMode ?? 0);
    this.sweep = dm === 0 ? (prm.sweep ?? 0.5) : dm === 1 ? 0.5 + 0.5 * Math.sin(this.t * (prm.rate ?? 0.5)) : (this.t * (prm.rate ?? 0.5) * 0.3) % 1.3;

    // ---- object motion
    this.spin += dt * sp * (prm.spin ?? 0.3) * (1 + (a.bass || 0) * 0.5 * react);
    const kick = Math.exp(-kickT / 0.15) * react;
    const sc = (prm.size ?? 1) * (1 + kick * 0.06 * (prm.bounce ?? 1));
    const wob = prm.wobble ?? 0.3;
    const M = mul(trans(prm.x ?? 0, (prm.y ?? 0) + Math.sin(this.t * 0.7) * 0.05 * wob * 2, 0, sc),
      mul(rotZ(Math.sin(this.t * 0.4) * 0.15 * wob), mul(rotX(((prm.tilt ?? 0) * Math.PI) / 180 + Math.sin(this.t * 0.53) * 0.2 * wob), rotY(this.spin + ((prm.angle ?? 0) * Math.PI) / 180))));
    // matrix history for the following trails
    this.hist.unshift(M); if (this.hist.length > 64) this.hist.length = 64;
    const cam = [0, 0, 4.2 / (prm.zoom ?? 1)];
    const VP = mul(persp(((prm.fov ?? 40) * Math.PI) / 180, w / h, 0.05, 40), mul(trans(0, 0, -cam[2]), rotX(((prm.camTilt ?? 8) * Math.PI) / 180)));
    const camW = [0, Math.sin(((prm.camTilt ?? 8) * Math.PI) / 180) * cam[2], Math.cos(((prm.camTilt ?? 8) * Math.PI) / 180) * cam[2]];

    // ---- render into a buffer (with depth), then glow + composite
    if (!this.fb) this.fb = new FBO(gl, w, h, 'rgba16f'); else this.fb.resize(w, h);
    if (!this.db || this.dbW !== w || this.dbH !== h) {
      if (this.db) gl.deleteRenderbuffer(this.db);
      this.db = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, this.db); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); this.dbW = w; this.dbH = h;
    }
    this.fb.bind();
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.db);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE);
    const tint = hsv(prm.hue ?? 0.58, prm.sat ?? 0.15, 1), rim = hsv(prm.rimHue ?? 0.55, 0.7, 1);
    const look = Math.round(prm.look ?? 0);
    const relief = (prm.relief ?? 0) * (1 + (a.bass || 0) * 1.5 * react) * 0.25;
    const meshA = 1 - ptMix;
    if (this.ready && meshA > 0.01) {
      const additive = look === 2 || look === 3 || look === 6;
      if (additive) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false); } else gl.disable(gl.BLEND);
      const pr = this.mesh.use();
      gl.uniformMatrix4fv(pr.u('uM'), false, M); gl.uniformMatrix4fv(pr.u('uVP'), false, VP);
      pr.f1('uTime', this.t).f1('uRelief', relief).f1('uRScale', prm.reliefScale ?? 3).f1('uShat', this.shat).f1('uDist', prm.dist ?? 1.2)
        .f1('uSpin', prm.shardSpin ?? 1).f1('uShrink', prm.shrink ?? 0.3).f1('uGrav', grav).f1('uSweep', this.sweep).f1('uSweepW', 0.5).f1('uDissolve', dis)
        .f3('uCam', ...camW).f3('uTint', ...tint.map((x) => x * meshA)).f3('uRimC', ...rim.map((x) => x * (prm.rim ?? 1) * meshA)).f1('uLook', look)
        .f1('uPieceCol', prm.pieceCol ?? 0).f1('uWire', prm.wire ?? 0).f1('uFlash', kick * (prm.flash ?? 0.3)).f1('uScan', prm.scan ?? 0);
      gl.bindVertexArray(this.m.vao); gl.drawArrays(gl.TRIANGLES, 0, this.m.count); gl.bindVertexArray(null);
      gl.depthMask(true);
    }
    if (wantPts && this.ptReady) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
      const pr = this.pts.use();
      gl.uniformMatrix4fv(pr.u('uVP'), false, VP);
      pr.f1('uTime', this.t).f1('uSize', (prm.ptSize ?? 1) * 3).f1('uDrift', (prm.drift ?? 0) * (1 + (a.level || 0) * react)).f1('uSweep', this.sweep).f1('uSweepW', 0.5)
        .f1('uDissolve', dis).f1('uRelief', relief).f1('uRScale', prm.reliefScale ?? 3).f1('uRes', h).f1('uLive', ptMix).f1('uShat', this.shat).f1('uDist', prm.dist ?? 1.2).f1('uGrav', grav)
        .f3('uTint', ...hsv(prm.ptHue ?? prm.hue ?? 0.58, prm.ptSat ?? 0.4, 1)).f1('uUseCol', look === 4 ? 1 : 0).f1('uBright', (prm.ptBright ?? 1) * (0.6 + 0.4 * ptMix));
      gl.bindVertexArray(this.p.vao);
      const copies = 1 + trails, gap = Math.max(1, Math.round(prm.trailGap ?? 3));
      for (let c = copies - 1; c >= 0; c--) {
        const Mc = this.hist[Math.min(this.hist.length - 1, c * gap)];
        gl.uniformMatrix4fv(pr.u('uM'), false, Mc);
        pr.f1('uTrail', c / copies);
        if (c === 0 && ptMix <= 0 && dis <= 0) continue; // trails only: the object itself stays a mesh
        gl.drawArrays(gl.POINTS, 0, c === 0 ? this.p.count : Math.floor(this.p.count * (1 - c / (copies + 1))));
      }
      gl.bindVertexArray(null);
      gl.depthMask(true);
    }
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, null);
    target.bind(); gl.viewport(0, 0, w, h);
    this.comp.use().tex('uTex', 0, this.fb.tex).f2('uRes', w, h).f1('uGlow', prm.glow ?? 0.5).f1('uBright', (prm.bright ?? 1) * (1 + (a.level || 0) * 0.2 * react))
      .f1('uBg', prm.bg ?? 0).f3('uBgC', ...hsv(prm.bgHue ?? 0.6, 0.5, 0.25));
    quad.draw();
  }
  dispose() {
    this._free('m'); this._free('p');
    this.mesh.dispose(); this.pts.dispose(); this.comp.dispose(); this.fb?.dispose();
    if (this.db) this.gl.deleteRenderbuffer(this.db);
  }
}

export const OBJECT_ENGINE_GENERATOR = {
  id: 'e_object', name: '3D Object Engine (any model: shatter, explode, relief, particles)', particles: true,
  create: (gl) => new ObjectEngine(gl),
  params: [
    OPT('model', 'Model', MODEL_NAMES, 1), OPT('detail', 'Mesh detail', ['20k triangles', '60k', '120k', '250k'], 2),
    OPT('look', 'Look', ['Shaded', 'Chrome', 'Glass / x-ray', 'Wireframe', 'Model colours', 'Toon', 'Hologram'], 0),
    P('hue', 'Colour', 0, 1, 0.58), P('sat', 'Saturation', 0, 1, 0.15), P('rimHue', 'Rim colour', 0, 1, 0.55), P('rim', 'Rim light', 0, 3, 1),
    P('wire', 'Wire edges', 0, 3, 0), P('pieceCol', 'Colour per shard', 0, 1, 0), P('scan', 'Scan line', 0, 2, 0),
    OPT('breakMode', 'Shatter', ['Off', 'By hand (amount)', 'Explode on kick, re-form', 'Breathing', 'With the bass'], 0),
    P('amount', 'Shatter amount', 0, 1.5, 0.5), OPT('pieces', 'Shard size', ['Whole', 'Huge (24)', 'Big (80)', 'Medium (250)', 'Small (800)', 'Tiny (3000)', 'Dust (each triangle)'], 3),
    P('every', 'Explode every N kicks', 1, 16, 4, { int: true }), P('hold', 'Stay apart (s)', 0, 4, 0.6), P('back', 'Re-form time (s)', 0.1, 6, 1.2),
    P('dist', 'Fly distance', 0, 4, 1.2), P('shardSpin', 'Shard spin', 0, 3, 1), P('shrink', 'Shards shrink', 0, 1, 0.3), P('gravity', 'Gravity', 0, 3, 0.6),
    P('relief', 'Relief', 0, 2, 0), P('reliefScale', 'Relief scale', 0.5, 12, 3),
    P('ptMix', 'Mesh → particles', 0, 1, 0), OPT('ptCount', 'Particle count', ['20k', '60k', '150k', '400k'], 2), P('ptSize', 'Particle size', 0.2, 4, 1),
    P('ptHue', 'Particle colour', 0, 1, 0.58), P('ptSat', 'Particle saturation', 0, 1, 0.4), P('ptBright', 'Particle brightness', 0, 3, 1), P('drift', 'Particles drift away', 0, 2, 0),
    P('dissolve', 'Dissolve into particles', 0, 1, 0), OPT('dissolveMode', 'Dissolve sweep', ['By hand (position)', 'Up and down', 'Loop'], 1), P('sweep', 'Sweep position', 0, 1, 0.5),
    P('trails', 'Follow trails (copies)', 0, 12, 0, { int: true }), P('trailGap', 'Trail spacing (frames)', 1, 8, 3, { int: true }),
    P('rate', 'Breathing / sweep speed', 0, 3, 0.5),
    P('spin', 'Spin', -2, 2, 0.3), P('angle', 'Turn (°)', -180, 180, 0), P('tilt', 'Tilt (°)', -90, 90, 0), P('wobble', 'Wobble', 0, 2, 0.3), P('bounce', 'Bounce on kick', 0, 3, 1),
    P('size', 'Size', 0.2, 3, 1), P('x', 'X', -2, 2, 0), P('y', 'Y', -2, 2, 0), P('zoom', 'Zoom', 0.3, 3, 1), P('fov', 'Lens (°)', 15, 90, 40), P('camTilt', 'Camera tilt (°)', -40, 60, 8),
    P('glow', 'Glow', 0, 3, 0.5), P('flash', 'Flash on kick', 0, 2, 0.3), P('bg', 'Background', 0, 1, 0), P('bgHue', 'Background colour', 0, 1, 0.6),
    P('react', 'Music reaction', 0, 2, 1), P('speed', 'Speed', 0, 3, 1), P('bright', 'Brightness', 0.2, 3, 1),
  ],
};
