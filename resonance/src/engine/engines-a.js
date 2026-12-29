// Real-time simulation engines, part A.
//  Particle Engine: GPU particles in the spirit of Particle Illusion / Trapcode Particular. State lives in float
//   textures (position + age, velocity + life span) updated by a fragment shader every frame. Emitters (point,
//   fountain, line, ring, sphere, box, rain, galaxy, a 3D model's surface) give birth; forces act on every particle
//   (gravity, wind, drag, curl-noise turbulence, vortex, attractor, floor with bounce); size, colour and opacity
//   follow the particle's life. Drawn as soft sprites or motion streaks, additive or as smoke, with trails and glow.
//  Fire & Smoke Engine: an Eulerian (grid) fluid solver - semi-Lagrangian advection, buoyancy from temperature,
//   vorticity confinement, Jacobi pressure projection - with a combustion model: fuel burns above the ignition
//   temperature, releasing heat and soot. Temperature is shown as black-body light, soot as lit smoke.
import { Program, FULLSCREEN_VS } from './gl.js';
import { loadModel, MODEL_NAMES, animPose, animDuration } from './models3d.js';

const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0, extra = {}) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]), ...extra });
const hsv0 = (h, s, v) => [5, 3, 1].map((n) => { const q = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(q, 4 - q, 1)); });

// ------------------------------------------------------------------ small GL helpers (float targets)
export function ftex(gl, w, h, { internal = gl.RGBA16F, format = gl.RGBA, type = gl.HALF_FLOAT, filter = gl.LINEAR, data = null } = {}) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
  return t;
}
export function target(gl, w, h, texs) {
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  texs.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
  if (texs.length > 1) gl.drawBuffers(texs.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  return { fb, texs, w, h, bind() { gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, w, h); } };
}
export function freeTarget(gl, t) { if (!t) return; gl.deleteFramebuffer(t.fb); for (const x of t.texs) gl.deleteTexture(x); }
export function persp(fov, asp, n, f) { const t = 1 / Math.tan(fov / 2); return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]; }
export function mul(a, b) { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; }
export function rotY(t) { const c = Math.cos(t), s = Math.sin(t); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; }
export function rotX(t) { const c = Math.cos(t), s = Math.sin(t); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; }
export function trans(x, y, z) { return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]; }
// final pass shared by the engines: tone mapping (exposure) + glow, optional transparent background
const FINISH_FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uTex; uniform vec2 uRes; uniform float uExp, uGlow, uAlpha;
void main(){
  vec3 c = texture(uTex, vUv).rgb;
  vec3 g = vec3(0.0); vec2 px = 1.0/uRes;
  if(uGlow > 0.0){
    for(int i = 0; i < 12; i++){ float a = float(i)*0.5236 + 0.2; vec2 d = vec2(cos(a), sin(a));
      g += texture(uTex, vUv + d*px*5.0).rgb*0.6 + texture(uTex, vUv + d*px*14.0).rgb*0.4 + texture(uTex, vUv + d*px*32.0).rgb*0.25; }
    g /= 12.0;
  }
  vec3 x = (c + g*uGlow)*uExp;
  vec3 col = 1.0 - exp(-x);
  float a = clamp(max(col.r, max(col.g, col.b))*1.5, 0.0, 1.0);
  o = uAlpha > 0.5 ? vec4(col, a) : vec4(col, 1.0);
}`;
const CURL = `
float hh(vec3 p){ p = fract(p*0.3183099 + 0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x + p.y + p.z)); }
float vn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0 - 2.0*f);
  return mix(mix(mix(hh(i), hh(i + vec3(1,0,0)), f.x), mix(hh(i + vec3(0,1,0)), hh(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hh(i + vec3(0,0,1)), hh(i + vec3(1,0,1)), f.x), mix(hh(i + vec3(0,1,1)), hh(i + vec3(1,1,1)), f.x), f.y), f.z); }
vec3 pot(vec3 p){ return vec3(vn(p), vn(p + vec3(31.4, 7.2, 3.3)), vn(p + vec3(-9.1, 17.7, 23.5))); }
// curl of a noise potential: divergence-free swirls (smoke-like motion without sinks)
vec3 curl(vec3 p){ const float e = 0.08;
  vec3 dx = pot(p + vec3(e,0,0)) - pot(p - vec3(e,0,0)), dy = pot(p + vec3(0,e,0)) - pot(p - vec3(0,e,0)), dz = pot(p + vec3(0,0,e)) - pot(p - vec3(0,0,e));
  return vec3(dy.z - dz.y, dz.x - dx.z, dx.y - dy.x)/(2.0*e); }
`;

// ================================================================== PARTICLE ENGINE
const PSIM_FS = `#version 300 es
precision highp float;
in vec2 vUv;
layout(location=0) out vec4 oPos; layout(location=1) out vec4 oVel;
uniform sampler2D uPos, uVel, uModel;
uniform float uDt, uTime, uInit, uRate, uLife, uLifeVar, uSpeed, uSpread, uGrav, uWind, uDrag, uTurb, uTurbScale, uTurbSpeed,
  uVortex, uAttract, uFloor, uBounce, uBurst, uBurstNow, uEmit, uEmitSize, uModelN, uAudio, uSeed;
uniform vec3 uEmitPos;
uniform vec2 uN;
${CURL}
float h1(float n){ return fract(sin(n)*43758.5453123); }
vec3 h3(float n){ return vec3(h1(n), h1(n + 17.31), h1(n + 41.77)); }
void spawn(float id, float k, out vec3 p, out vec3 v){
  vec3 r = h3(id*1.618 + k*7.31 + uSeed), r2 = h3(id*0.731 + k*3.17 + 11.0);
  int e = int(uEmit + 0.5); float S = uEmitSize;
  vec3 dir = vec3(0.0, 1.0, 0.0);
  float a = r.x*6.2831853, u = r.y*2.0 - 1.0, sq = sqrt(1.0 - u*u);
  vec3 sph = vec3(cos(a)*sq, u, sin(a)*sq);
  if(e == 0){ p = uEmitPos + sph*0.03*S; dir = sph; }                                             // point burst
  else if(e == 1){ p = uEmitPos + vec3(-0.0, -1.0, 0.0) + vec3((r.z - 0.5)*0.08*S, 0.0, (r2.x - 0.5)*0.08*S); dir = vec3(0.0, 1.0, 0.0); } // fountain
  else if(e == 2){ p = uEmitPos + vec3((r.z - 0.5)*3.2*S, -1.05, (r2.x - 0.5)*0.3); dir = vec3(0.0, 1.0, 0.0); }   // line at the bottom
  else if(e == 3){ p = uEmitPos + vec3(cos(a), sin(a), 0.0)*0.8*S; dir = vec3(cos(a), sin(a), 0.0); }   // ring
  else if(e == 4){ p = uEmitPos + sph*0.7*S; dir = sph; }                                                // sphere surface
  else if(e == 5){ p = uEmitPos + (r - 0.5)*vec3(3.4, 2.0, 1.6)*S; dir = normalize(r2 - 0.5); }       // box volume
  else if(e == 6){ p = vec3((r.z - 0.5)*4.0*S, 1.25, (r2.x - 0.5)*2.0); dir = vec3(0.0, -1.0, 0.0); }   // rain from above
  else if(e == 7){ float rr = pow(r.z, 0.7)*1.3*S, arm = floor(r2.x*3.0)*2.094 + rr*2.2; p = uEmitPos + vec3(cos(arm + r.x*0.5)*rr, (r.y - 0.5)*0.06, sin(arm + r.x*0.5)*rr); dir = normalize(vec3(-p.z, 0.0, p.x) + 1e-4); } // galaxy
  else {                                                                                                 // a 3D model's surface
    float i = floor(h1(id*3.1 + k)*uModelN*uModelN);
    vec4 m = texelFetch(uModel, ivec2(mod(i, uModelN), floor(i/uModelN)), 0);
    p = uEmitPos + m.xyz*S; dir = normalize(m.xyz + 1e-4);
  }
  vec3 jit = normalize(r2 - 0.5 + 1e-4);
  v = normalize(mix(dir, jit, clamp(uSpread, 0.0, 1.0)))*uSpeed*(0.6 + 0.8*r.y);
}
void main(){
  ivec2 ij = ivec2(gl_FragCoord.xy);
  float id = float(ij.x) + float(ij.y)*uN.x;
  vec4 P = texelFetch(uPos, ij, 0), V = texelFetch(uVel, ij, 0);
  float alive = step(h1(id*0.4711 + 3.0), uRate);
  float life = uLife*(1.0 - uLifeVar*h1(id*1.37));
  if(uInit > 0.5){
    vec3 p, v; spawn(id, 0.0, p, v);
    oPos = vec4(p, h1(id*9.1)*life*alive + (1.0 - alive)*1e4); oVel = vec4(v, life); return;
  }
  vec3 p = P.xyz, v = V.xyz; float age = P.w + uDt;
  bool burst = uBurstNow > 0.5 && h1(id*2.13 + uTime) < uBurst;
  if((age > V.w && alive > 0.5) || burst){ vec3 np, nv; spawn(id, floor(uTime*13.0) + id*0.001, np, nv); p = np; v = nv*(burst ? 1.6 : 1.0); age = 0.0; V.w = life; }
  if(alive < 0.5 && !burst){ oPos = vec4(p, 1e4); oVel = vec4(v, life); return; }
  vec3 f = vec3(uWind, -uGrav, 0.0);
  f += curl(p*uTurbScale + vec3(0.0, uTime*uTurbSpeed, 0.0))*uTurb*(1.0 + uAudio);
  vec3 axis = vec3(0.0, 1.0, 0.0), rel = p - uEmitPos;
  f += cross(axis, rel)/(dot(rel.xz, rel.xz) + 0.15)*uVortex;
  f += -rel*uAttract;
  v += f*uDt;
  v *= exp(-uDrag*uDt);
  p += v*uDt;
  if(uFloor > 0.5 && p.y < -1.1){ p.y = -1.1; v.y = abs(v.y)*uBounce; v.xz *= 0.85; }
  oPos = vec4(p, age); oVel = vec4(v, V.w);
}`;
const PDRAW_VS = `#version 300 es
precision highp float;
uniform sampler2D uPos, uVel; uniform mat4 uVP; uniform vec2 uN;
uniform float uSize, uStreak, uRes, uPal, uHue, uSizeLife, uFadeIn, uLines, uHueVar;
out vec4 vC; out float vLine;
vec3 hsv(float h, float s, float v){ vec3 p = abs(fract(vec3(h) + vec3(1.0, 2.0/3.0, 1.0/3.0))*6.0 - 3.0); return v*mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), s); }
// colour over life: x = life fraction 0..1
vec3 pal(float x, float r){
  int k = int(uPal + 0.5);
  if(k == 0) return mix(mix(vec3(1.0, 0.95, 0.8), vec3(1.0, 0.55, 0.12), smoothstep(0.0, 0.35, x)), vec3(0.6, 0.06, 0.02), smoothstep(0.35, 1.0, x))*2.0; // sparks
  if(k == 1) return mix(mix(vec3(1.0, 0.9, 0.6)*2.5, vec3(1.0, 0.35, 0.05)*1.6, smoothstep(0.0, 0.4, x)), vec3(0.25, 0.22, 0.2)*0.4, smoothstep(0.4, 1.0, x)); // fire -> smoke
  if(k == 2) return mix(vec3(0.85, 0.95, 1.0)*1.8, vec3(0.1, 0.4, 1.0), smoothstep(0.0, 1.0, x));                                    // ice
  if(k == 3) return hsv(uHue + x*0.35 + r*0.15*uHueVar, 0.75, 1.6);                                                                   // magic
  if(k == 4) return vec3(0.75 - 0.35*x);                                                                                              // smoke grey
  if(k == 5) return hsv(r + x*0.2, 0.85, 1.6);                                                                                         // rainbow
  if(k == 6) return vec3(1.4);                                                                                                         // white
  return hsv(uHue + (r - 0.5)*0.12*uHueVar, 0.85, 1.5);                                                                               // one colour
}
float h1(float n){ return fract(sin(n)*43758.5453123); }
void main(){
  int idx = uLines > 0.5 ? gl_VertexID/2 : gl_VertexID;
  ivec2 ij = ivec2(idx % int(uN.x), idx/int(uN.x));
  vec4 P = texelFetch(uPos, ij, 0), V = texelFetch(uVel, ij, 0);
  float x = P.w/max(V.w, 1e-3);
  if(x > 1.0 || x < 0.0){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vC = vec4(0.0); return; }
  vec3 p = P.xyz;
  if(uLines > 0.5 && (gl_VertexID & 1) == 1) p -= V.xyz*uStreak*0.05;
  gl_Position = uVP*vec4(p, 1.0);
  float r = h1(float(idx)*0.917);
  float fade = smoothstep(0.0, uFadeIn, x)*(1.0 - smoothstep(0.6, 1.0, x));
  float sz = uSize*(0.5 + r)*mix(1.0, (1.0 - x)*1.4 + 0.15, uSizeLife);
  if(int(uPal + 0.5) == 4 || int(uPal + 0.5) == 1) sz *= 1.0 + x*2.5*uSizeLife;   // smoke grows
  gl_PointSize = clamp(sz*uRes*0.004/max(gl_Position.w, 0.1), 1.0, 64.0);
  vC = vec4(pal(x, r), fade);
  vLine = float(gl_VertexID & 1);
}`;
const PDRAW_FS = `#version 300 es
precision highp float;
in vec4 vC; in float vLine; out vec4 o;
uniform float uLines, uSmoke, uBright;
void main(){
  float g = 1.0;
  if(uLines < 0.5){ vec2 q = gl_PointCoord*2.0 - 1.0; float r = dot(q, q); if(r > 1.0) discard; g = uSmoke > 0.5 ? (1.0 - r)*(1.0 - r) : exp(-r*4.0); }
  else g = 1.0 - vLine*0.85;
  float a = vC.a*g;
  o = uSmoke > 0.5 ? vec4(vC.rgb*a*uBright*0.35, a*0.35) : vec4(vC.rgb*a*uBright, a);
}`;
const FADE_FS = `#version 300 es
precision highp float;
out vec4 o; uniform float uKeep;
void main(){ o = vec4(0.0, 0.0, 0.0, uKeep); }`;

class ParticleEngine {
  constructor(gl) {
    this.gl = gl; this.t = 0; this.N = 0; this.cur = 0; this.kickN = -1; this.model = -1; this.error = null;
    this.sim = new Program(gl, FULLSCREEN_VS, PSIM_FS, 'pe-sim');
    this.draw = new Program(gl, PDRAW_VS, PDRAW_FS, 'pe-draw');
    this.fade = new Program(gl, FULLSCREEN_VS, FADE_FS, 'pe-fade');
    this.fin = new Program(gl, FULLSCREEN_VS, FINISH_FS, 'pe-finish');
    this.vao = gl.createVertexArray();
    this.modelTex = ftex(gl, 1, 1, { internal: gl.RGBA32F, type: gl.FLOAT, filter: gl.NEAREST }); this.modelN = 1;
  }
  _alloc(N) {
    const gl = this.gl;
    for (const s of this.st || []) freeTarget(gl, s);
    const mk = () => target(gl, N, N, [ftex(gl, N, N, { internal: gl.RGBA32F, type: gl.FLOAT, filter: gl.NEAREST }), ftex(gl, N, N, { internal: gl.RGBA32F, type: gl.FLOAT, filter: gl.NEAREST })]);
    this.st = [mk(), mk()]; this.N = N; this.init = true;
  }
  _loadModel(i) {
    if (i === this.model) return; this.model = i;
    loadModel(i).then((m) => {
      if (this.model !== i) return;
      const V = m.V, F = m.F, nt = F.length / 3, S = 256, n = S * S, cum = new Float64Array(nt); let tot = 0;
      for (let t = 0; t < nt; t++) { const a = F[t * 3] * 3, b = F[t * 3 + 1] * 3, c = F[t * 3 + 2] * 3; const ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2], vx = V[c] - V[a], vy = V[c + 1] - V[a + 1], vz = V[c + 2] - V[a + 2]; tot += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx); cum[t] = tot; }
      const d = new Float32Array(n * 4);
      const tri = m.A ? new Uint32Array(n) : null, uvs = m.A ? new Float32Array(n * 2) : null;
      for (let i2 = 0; i2 < n; i2++) {
        const x = Math.random() * tot; let lo = 0, hi = nt - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < x) lo = mid + 1; else hi = mid; }
        let u = Math.random(), v = Math.random(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
        if (tri) { tri[i2] = lo; uvs[i2 * 2] = u; uvs[i2 * 2 + 1] = v; }
        for (let k = 0; k < 3; k++) d[i2 * 4 + k] = V[F[lo * 3] * 3 + k] * (1 - u - v) + V[F[lo * 3 + 1] * 3 + k] * u + V[F[lo * 3 + 2] * 3 + k] * v;
      }
      const gl = this.gl;
      gl.deleteTexture(this.modelTex);
      this.modelTex = ftex(gl, S, S, { internal: gl.RGBA32F, type: gl.FLOAT, filter: gl.NEAREST, data: d }); this.modelN = S;
      // an animated model: the emitter points follow its animation
      this.modelAn = m.A ? { m, tri, uvs, d, V: new Float32Array(m.V.length), t: 0 } : null;
    }).catch((e) => { this.error = 'model: ' + e.message; });
  }
  step(prm, a, dt, time, quad, tgt, hsv = hsv0) {
    const gl = this.gl, w = tgt.w, h = tgt.h;
    if (this.error) throw new Error(this.error);
    const N = [128, 256, 512, 1024][Math.round(prm.count ?? 2)];
    if (N !== this.N) this._alloc(N);
    const emit = Math.round(prm.emitter ?? 1);
    if (emit === 8) this._loadModel(Math.round(prm.model ?? 1));
    if (emit === 8 && this.modelAn) {
      const an = this.modelAn, A = an.m.A, F = an.m.F, V = an.V, d = an.d, n = an.tri.length;
      an.t += Math.min(dt, 0.1) * (prm.speed ?? 1) * (prm.animSpeed ?? 1);
      animPose(A, 0, an.t, V);
      for (let i = 0; i < n; i++) {
        const tr = an.tri[i] * 3, u = an.uvs[i * 2], v = an.uvs[i * 2 + 1], w = 1 - u - v, ia = F[tr] * 3, ib = F[tr + 1] * 3, ic = F[tr + 2] * 3;
        d[i * 4] = V[ia] * w + V[ib] * u + V[ic] * v; d[i * 4 + 1] = V[ia + 1] * w + V[ib + 1] * u + V[ic + 1] * v; d[i * 4 + 2] = V[ia + 2] * w + V[ib + 2] * u + V[ic + 2] * v;
      }
      gl.bindTexture(gl.TEXTURE_2D, this.modelTex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.modelN, this.modelN, gl.RGBA, gl.FLOAT, d);
    }
    const sp = prm.speed ?? 1, react = prm.react ?? 1;
    dt = Math.min(dt, 1 / 20) * sp; this.t += dt;
    const kN = a.kickN ?? 0, burstNow = kN !== this.kickN && this.kickN >= 0 ? 1 : 0; this.kickN = kN;
    // ---- simulate
    const src = this.st[this.cur], dst = this.st[1 - this.cur];
    dst.bind(); gl.disable(gl.BLEND);
    const s = this.sim.use().tex('uPos', 0, src.texs[0]).tex('uVel', 1, src.texs[1]).tex('uModel', 2, this.modelTex);
    s.f1('uDt', dt).f1('uTime', this.t).f1('uInit', this.init ? 1 : 0).f1('uRate', prm.amount ?? 0.6).f1('uLife', prm.life ?? 2.5).f1('uLifeVar', prm.lifeVar ?? 0.5)
      .f1('uSpeed', (prm.vel ?? 1.4) * (1 + (a.bass || 0) * 0.6 * react)).f1('uSpread', prm.spread ?? 0.25).f1('uGrav', prm.gravity ?? 0.8).f1('uWind', prm.wind ?? 0).f1('uDrag', prm.drag ?? 0.4)
      .f1('uTurb', prm.turb ?? 0.8).f1('uTurbScale', prm.turbScale ?? 1.5).f1('uTurbSpeed', prm.turbSpeed ?? 0.3).f1('uVortex', prm.vortex ?? 0).f1('uAttract', prm.attract ?? 0)
      .f1('uFloor', prm.floor ? 1 : 0).f1('uBounce', prm.bounce ?? 0.4).f1('uBurst', (prm.burst ?? 0.15) * react).f1('uBurstNow', burstNow).f1('uEmit', emit).f1('uEmitSize', prm.emitSize ?? 1)
      .f1('uModelN', this.modelN).f1('uAudio', (a.level || 0) * react).f1('uSeed', 0).f2('uN', this.N, this.N).f3('uEmitPos', prm.ex ?? 0, prm.ey ?? 0, 0);
    quad.draw();
    this.cur = 1 - this.cur; this.init = false;
    // ---- draw into a float buffer (kept for trails)
    if (!this.acc || this.acc.w !== w || this.acc.h !== h) { freeTarget(gl, this.acc); this.acc = target(gl, w, h, [ftex(gl, w, h)]); }
    this.acc.bind();
    const keep = prm.trail ?? 0;
    if (keep > 0) { gl.enable(gl.BLEND); gl.blendFunc(gl.ZERO, gl.SRC_ALPHA); this.fade.use().f1('uKeep', Math.pow(keep, dt * 60 * 0.25)); quad.draw(); }
    else { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
    const smoke = Math.round(prm.blend ?? 0) === 1, lines = Math.round(prm.shape ?? 0) === 1;
    gl.enable(gl.BLEND);
    if (smoke) gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); else gl.blendFunc(gl.ONE, gl.ONE);
    this.orbit = (this.orbit || 0) + dt * (prm.orbit ?? 0.1);
    const cam = 3.4 / (prm.zoom ?? 1), VP = mul(persp(0.9, w / h, 0.05, 50), mul(trans(0, 0, -cam), mul(rotX(((prm.camTilt ?? 10) * Math.PI) / 180), rotY(this.orbit))));
    const d = this.draw.use().tex('uPos', 0, this.st[this.cur].texs[0]).tex('uVel', 1, this.st[this.cur].texs[1]);
    gl.uniformMatrix4fv(d.u('uVP'), false, VP);
    d.f2('uN', this.N, this.N).f1('uSize', (prm.size ?? 1) * (512 / this.N) ** 0.5 * (1 + (a.high || 0) * 0.5 * react)).f1('uStreak', prm.streak ?? 1).f1('uRes', h).f1('uPal', prm.palette ?? 0)
      .f1('uHue', prm.hue ?? 0.6).f1('uHueVar', prm.hueVar ?? 0.5).f1('uSizeLife', prm.sizeLife ?? 0.6).f1('uFadeIn', 0.06).f1('uLines', lines ? 1 : 0).f1('uSmoke', smoke ? 1 : 0)
      .f1('uBright', (prm.bright ?? 1) * (1.6 / Math.sqrt(this.N / 128)));
    gl.bindVertexArray(this.vao);
    gl.drawArrays(lines ? gl.LINES : gl.POINTS, 0, this.N * this.N * (lines ? 2 : 1));
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    tgt.bind(); gl.viewport(0, 0, w, h);
    this.fin.use().tex('uTex', 0, this.acc.texs[0]).f2('uRes', w, h).f1('uExp', (prm.exposure ?? 1) * (1 + (a.level || 0) * 0.3 * react)).f1('uGlow', prm.glow ?? 0.6).f1('uAlpha', prm.alpha ? 1 : 0);
    quad.draw();
  }
  dispose() {
    const gl = this.gl;
    for (const s of this.st || []) freeTarget(gl, s);
    freeTarget(gl, this.acc); gl.deleteTexture(this.modelTex); gl.deleteVertexArray(this.vao);
    this.sim.dispose(); this.draw.dispose(); this.fade.dispose(); this.fin.dispose();
  }
}

export const PARTICLE_ENGINE_GENERATOR = {
  id: 'e_particles', name: 'Particle Engine (emitters, forces, life)', particles: true,
  create: (gl) => new ParticleEngine(gl),
  params: [
    OPT('emitter', 'Emitter', ['Point burst', 'Fountain', 'Line (bottom)', 'Ring', 'Sphere', 'Box (volume)', 'Rain from above', 'Galaxy', '3D model surface'], 1),
    OPT('model', 'Model (3D model emitter)', MODEL_NAMES, 1), P('animSpeed', 'Model animation speed (animated models)', 0, 4, 1), OPT('count', 'Particles', ['16 000', '65 000', '262 000', '1 million'], 2),
    P('amount', 'Emission (share alive)', 0, 1, 0.6), P('life', 'Life (s)', 0.2, 10, 2.5), P('lifeVar', 'Life variation', 0, 1, 0.5),
    P('vel', 'Start speed', 0, 6, 2.2), P('spread', 'Spread', 0, 1, 0.25), P('emitSize', 'Emitter size', 0.1, 3, 1), P('ex', 'Emitter X', -2, 2, 0), P('ey', 'Emitter Y', -2, 2, 0),
    P('gravity', 'Gravity', -3, 5, 2.2), P('wind', 'Wind', -3, 3, 0), P('drag', 'Drag', 0, 5, 0.4),
    P('turb', 'Turbulence', 0, 6, 0.8), P('turbScale', 'Turbulence scale', 0.2, 6, 1.5), P('turbSpeed', 'Turbulence evolve', 0, 3, 0.3),
    P('vortex', 'Vortex', -4, 4, 0), P('attract', 'Attractor (− = repel)', -4, 6, 0), P('floor', 'Floor (bounce)', 0, 1, 1, { int: true }), P('bounce', 'Bounciness', 0, 1, 0.4),
    P('burst', 'Burst on kick (share)', 0, 1, 0.15),
    OPT('palette', 'Colour over life', ['Sparks', 'Fire → smoke', 'Ice', 'Magic', 'Smoke', 'Rainbow', 'White', 'One colour'], 0), P('hue', 'Colour', 0, 1, 0.6), P('hueVar', 'Colour variation', 0, 1, 0.5),
    OPT('shape', 'Draw as', ['Soft sprites', 'Motion streaks'], 0), OPT('blend', 'Blend', ['Additive (glow)', 'Smoke (over)'], 0),
    P('size', 'Size', 0.1, 6, 1), P('sizeLife', 'Size over life', 0, 1, 0.6), P('streak', 'Streak length', 0, 6, 1), P('trail', 'Trails', 0, 0.98, 0),
    P('orbit', 'Camera orbit', -1, 1, 0.1), P('camTilt', 'Camera tilt (°)', -60, 80, 10), P('zoom', 'Zoom', 0.3, 3, 1),
    P('glow', 'Glow', 0, 3, 0.6), P('exposure', 'Exposure', 0.1, 4, 1), P('react', 'Music reaction', 0, 2, 1), P('speed', 'Speed', 0, 3, 1), P('bright', 'Brightness', 0.1, 4, 1),
  ],
};

// ================================================================== FIRE & SMOKE ENGINE
const ADV_VEL = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uVel; uniform vec2 uTx; uniform float uDt, uDiss;
void main(){ vec2 v = texture(uVel, vUv).xy; vec2 back = vUv - uDt*v*uTx; o = vec4(texture(uVel, back).xy*uDiss, 0.0, 1.0); }`;
// field: r temperature, g fuel, b smoke. Advection + burning + sources.
const ADV_FIELD = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uVel, uField; uniform vec2 uTx, uAsp; uniform float uDt, uTime, uCool, uSmokeDiss, uBurn, uHeat, uSoot, uIgnite, uSrc, uSrcTemp, uShape, uSrcSize, uKick, uNoise;
uniform vec2 uKickPos;
float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)))*43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f); return mix(mix(hh(i), hh(i + vec2(1,0)), f.x), mix(hh(i + vec2(0,1)), hh(i + vec2(1,1)), f.x), f.y); }
float src(vec2 uv){
  vec2 p = (uv - 0.5)*uAsp; int s = int(uShape + 0.5); float S = uSrcSize;
  if(s == 0) return smoothstep(0.03, 0.0, abs(p.y + 0.46))*step(abs(p.x), 0.47*uAsp.x*S);                    // wall of fire along the bottom
  if(s == 1) return smoothstep(0.12*S, 0.0, length((p - vec2(0.0, -0.42))*vec2(0.6, 1.4)));                    // camp fire
  if(s == 2){ float d = 1e3; for(int i = 0; i < 3; i++) d = min(d, length(p - vec2(float(i - 1)*0.38*S, -0.38))); return smoothstep(0.045, 0.0, d); } // torches
  if(s == 3) return smoothstep(0.025, 0.0, abs(length(p) - 0.26*S));                                           // ring
  if(s == 4) return smoothstep(0.16*S, 0.0, length(p));                                                       // fireball
  vec2 c = vec2(sin(uTime*0.7), cos(uTime*0.53))*vec2(0.3, 0.2)*S; return smoothstep(0.06, 0.0, length(p - c)); // a moving burner
}
void main(){
  vec2 v = texture(uVel, vUv).xy;
  vec4 f = texture(uField, vUv - uDt*v*uTx);
  float T = f.r, fuel = f.g, smoke = f.b;
  float burn = min(fuel, uBurn*uDt)*smoothstep(uIgnite*0.7, uIgnite, T + 0.02);
  T += burn*uHeat; smoke += burn*uSoot; fuel -= burn;
  T *= exp(-uCool*uDt); smoke *= exp(-uSmokeDiss*uDt);
  float n = mix(1.0, vn(vUv*vec2(40.0, 20.0)*uAsp.x + vec2(0.0, -uTime*6.0)), uNoise);
  float s = src(vUv)*n;
  fuel += s*uSrc*uDt; T += s*uSrcTemp*uDt;
  // a fireball on the kick
  float kb = smoothstep(0.09, 0.0, length((vUv - uKickPos)*uAsp))*uKick;
  fuel += kb*6.0; T += kb*2.0;
  o = vec4(T, min(fuel, 3.0), min(smoke, 4.0), 1.0);
}`;
const CURL_FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o; uniform sampler2D uVel; uniform vec2 uTx;
void main(){ float L = texture(uVel, vUv - vec2(uTx.x, 0.0)).y, R = texture(uVel, vUv + vec2(uTx.x, 0.0)).y, B = texture(uVel, vUv - vec2(0.0, uTx.y)).x, T = texture(uVel, vUv + vec2(0.0, uTx.y)).x;
  o = vec4(0.5*(R - L - T + B), 0.0, 0.0, 1.0); }`;
const FORCE_FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uVel, uCurl, uField; uniform vec2 uTx; uniform float uDt, uBuoy, uWeight, uVort, uWind, uTurb, uTime, uAmb;
float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)))*43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f); return mix(mix(hh(i), hh(i + vec2(1,0)), f.x), mix(hh(i + vec2(0,1)), hh(i + vec2(1,1)), f.x), f.y); }
void main(){
  vec2 v = texture(uVel, vUv).xy; vec4 f = texture(uField, vUv);
  float L = abs(texture(uCurl, vUv - vec2(uTx.x, 0.0)).x), R = abs(texture(uCurl, vUv + vec2(uTx.x, 0.0)).x), B = abs(texture(uCurl, vUv - vec2(0.0, uTx.y)).x), T = abs(texture(uCurl, vUv + vec2(0.0, uTx.y)).x);
  float C = texture(uCurl, vUv).x;
  vec2 N = vec2(R - L, T - B); N /= length(N) + 1e-5;
  vec2 force = uVort*vec2(N.y, -N.x)*C;
  force.y += (f.r - uAmb)*uBuoy - f.b*uWeight;
  force.x += uWind*(0.5 + f.r);
  vec2 q = vUv*vec2(6.0, 9.0) + vec2(0.0, -uTime*1.5);
  force += (vec2(vn(q), vn(q + 7.7)) - 0.5)*uTurb*(0.3 + f.r);
  v += force*uDt;
  o = vec4(v, 0.0, 1.0);
}`;
const DIV_FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o; uniform sampler2D uVel; uniform vec2 uTx;
void main(){ float L = texture(uVel, vUv - vec2(uTx.x, 0.0)).x, R = texture(uVel, vUv + vec2(uTx.x, 0.0)).x, B = texture(uVel, vUv - vec2(0.0, uTx.y)).y, T = texture(uVel, vUv + vec2(0.0, uTx.y)).y;
  if(vUv.x - uTx.x < 0.0) L = 0.0; if(vUv.x + uTx.x > 1.0) R = 0.0; if(vUv.y - uTx.y < 0.0) B = 0.0;
  o = vec4(0.5*(R - L + T - B), 0.0, 0.0, 1.0); }`;
const JAC_FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o; uniform sampler2D uP, uDiv; uniform vec2 uTx;
void main(){ float L = texture(uP, vUv - vec2(uTx.x, 0.0)).x, R = texture(uP, vUv + vec2(uTx.x, 0.0)).x, B = texture(uP, vUv - vec2(0.0, uTx.y)).x, T = texture(uP, vUv + vec2(0.0, uTx.y)).x;
  if(vUv.y + uTx.y > 1.0) T = 0.0; // open top: the smoke leaves
  o = vec4((L + R + B + T - texture(uDiv, vUv).x)*0.25, 0.0, 0.0, 1.0); }`;
const GRAD_FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o; uniform sampler2D uP, uVel; uniform vec2 uTx;
void main(){ float L = texture(uP, vUv - vec2(uTx.x, 0.0)).x, R = texture(uP, vUv + vec2(uTx.x, 0.0)).x, B = texture(uP, vUv - vec2(0.0, uTx.y)).x, T = texture(uP, vUv + vec2(0.0, uTx.y)).x;
  vec2 v = texture(uVel, vUv).xy - 0.5*vec2(R - L, T - B);
  if(vUv.x < uTx.x || vUv.x > 1.0 - uTx.x) v.x = 0.0; if(vUv.y < uTx.y) v.y = max(v.y, 0.0);
  o = vec4(v, 0.0, 1.0); }`;
const FIRE_DRAW = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uField; uniform vec2 uTx; uniform float uPal, uHue, uFire, uSmoke, uSmokeLit, uBgK; uniform vec3 uBg;
vec3 hsv(float h, float s, float v){ vec3 p = abs(fract(vec3(h) + vec3(1.0, 2.0/3.0, 1.0/3.0))*6.0 - 3.0); return v*mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), s); }
// black-body-like ramp: deep red -> orange -> yellow -> white as the temperature rises
vec3 bb(float T){ T = max(T, 0.0); vec3 c = pow(vec3(T*0.9), vec3(1.0, 2.1, 4.5))*vec3(3.0, 1.9, 1.3); return c; }
void main(){
  vec4 f = texture(uField, vUv);
  // a softened copy for the glow light that falls on the smoke
  vec4 g = (texture(uField, vUv + vec2(uTx.x*4.0, 0.0)) + texture(uField, vUv - vec2(uTx.x*4.0, 0.0)) + texture(uField, vUv + vec2(0.0, uTx.y*4.0)) + texture(uField, vUv - vec2(0.0, uTx.y*6.0)))*0.25;
  int k = int(uPal + 0.5);
  vec3 e = bb(f.r);
  if(k == 1) e = e.bgr*vec3(0.6, 0.9, 1.3);                     // blue gas
  else if(k == 2) e = e.grb*vec3(0.8, 1.2, 0.7);                // green chemical
  else if(k == 3) e = vec3(e.r*0.9 + e.b, e.b*0.5, e.r*1.2);    // purple magic
  else if(k == 4) e = vec3(dot(e, vec3(0.4, 0.4, 0.2)));        // white / mono
  else if(k == 5){ float l = dot(e, vec3(0.4, 0.4, 0.2)); e = hsv(uHue, 0.85, 1.0)*l*1.6 + vec3(max(l - 1.5, 0.0)); }
  float sm = 1.0 - exp(-f.b*uSmoke*1.6);
  vec3 smokeC = vec3(0.09, 0.085, 0.08) + bb(g.r*0.8)*0.25*uSmokeLit;
  if(k == 4) smokeC = vec3(0.5)*(0.4 + 0.6*uSmokeLit);
  vec3 bg = uBg*uBgK;
  vec3 c = mix(bg, smokeC, sm) + e*uFire;
  o = vec4(c, 1.0);
}`;

class FireEngine {
  constructor(gl) {
    this.gl = gl; this.t = 0; this.res = 0; this.kickN = -1; this.kick = 0; this.kpos = [0.5, 0.3];
    const prog = (fs, n) => new Program(gl, FULLSCREEN_VS, fs, n);
    this.p = { advV: prog(ADV_VEL, 'fire-advv'), advF: prog(ADV_FIELD, 'fire-advf'), curl: prog(CURL_FS, 'fire-curl'), force: prog(FORCE_FS, 'fire-force'),
      div: prog(DIV_FS, 'fire-div'), jac: prog(JAC_FS, 'fire-jac'), grad: prog(GRAD_FS, 'fire-grad'), draw: prog(FIRE_DRAW, 'fire-draw'), fin: prog(FINISH_FS, 'fire-fin') };
  }
  _alloc(W, H) {
    const gl = this.gl;
    for (const k of ['v0', 'v1', 'f0', 'f1', 'p0', 'p1', 'dv', 'cu']) freeTarget(gl, this[k]);
    const T = () => target(gl, W, H, [ftex(gl, W, H)]);
    Object.assign(this, { v0: T(), v1: T(), f0: T(), f1: T(), p0: T(), p1: T(), dv: T(), cu: T() });
    this.W = W; this.H = H;
  }
  step(prm, a, dt, time, quad, tgt, hsv = hsv0) {
    const gl = this.gl, w = tgt.w, h = tgt.h, P = this.p;
    const H = [96, 144, 200, 280][Math.round(prm.res ?? 2)], W = Math.round(H * w / h);
    if (W !== this.W || H !== this.H) this._alloc(W, H);
    const sp = prm.speed ?? 1, react = prm.react ?? 1;
    dt = Math.min(dt, 1 / 30) * sp * 1.6; this.t += dt;
    const tx = [1 / W, 1 / H], asp = [W / H, 1];
    gl.disable(gl.BLEND);
    const kN = a.kickN ?? 0;
    if (kN !== this.kickN) { if (this.kickN >= 0 && Math.random() < (prm.kickBall ?? 0.3)) { this.kick = 1; this.kpos = [0.25 + Math.random() * 0.5, 0.15 + Math.random() * 0.35]; } this.kickN = kN; }
    this.kick *= Math.exp(-dt * 12);
    const energy = 1 + (a.bass || 0) * 1.2 * react;
    // velocity self-advection
    this.v1.bind(); P.advV.use().tex('uVel', 0, this.v0.texs[0]).f2('uTx', ...tx).f1('uDt', dt).f1('uDiss', 0.995); quad.draw(); [this.v0, this.v1] = [this.v1, this.v0];
    // fields + combustion + sources
    this.f1.bind(); P.advF.use().tex('uVel', 0, this.v0.texs[0]).tex('uField', 1, this.f0.texs[0]).f2('uTx', ...tx).f2('uAsp', ...asp).f1('uDt', dt).f1('uTime', this.t)
      .f1('uCool', prm.cool ?? 1.6).f1('uSmokeDiss', prm.smokeFade ?? 0.35).f1('uBurn', (prm.burn ?? 2.5)).f1('uHeat', prm.heat ?? 1.2).f1('uSoot', prm.soot ?? 0.6).f1('uIgnite', 0.25)
      .f1('uSrc', (prm.fuel ?? 4) * energy).f1('uSrcTemp', 3 * energy).f1('uShape', prm.shape ?? 1).f1('uSrcSize', prm.size ?? 1).f1('uKick', this.kick).f2('uKickPos', ...this.kpos).f1('uNoise', prm.flicker ?? 0.8);
    quad.draw(); [this.f0, this.f1] = [this.f1, this.f0];
    // vorticity + buoyancy + wind
    this.cu.bind(); P.curl.use().tex('uVel', 0, this.v0.texs[0]).f2('uTx', ...tx); quad.draw();
    this.v1.bind(); P.force.use().tex('uVel', 0, this.v0.texs[0]).tex('uCurl', 1, this.cu.texs[0]).tex('uField', 2, this.f0.texs[0]).f2('uTx', ...tx).f1('uDt', dt)
      .f1('uBuoy', (prm.buoy ?? 1.2) * H * 0.5).f1('uWeight', H * 0.02).f1('uVort', (prm.vort ?? 1) * 14).f1('uWind', (prm.wind ?? 0) * H * 0.15).f1('uTurb', (prm.turb ?? 1) * H * 0.6).f1('uTime', this.t).f1('uAmb', 0);
    quad.draw(); [this.v0, this.v1] = [this.v1, this.v0];
    // pressure projection
    this.dv.bind(); P.div.use().tex('uVel', 0, this.v0.texs[0]).f2('uTx', ...tx); quad.draw();
    const it = [12, 20, 28, 36][Math.round(prm.res ?? 2)];
    for (let i = 0; i < it; i++) { this.p1.bind(); P.jac.use().tex('uP', 0, this.p0.texs[0]).tex('uDiv', 1, this.dv.texs[0]).f2('uTx', ...tx); quad.draw(); [this.p0, this.p1] = [this.p1, this.p0]; }
    this.v1.bind(); P.grad.use().tex('uP', 0, this.p0.texs[0]).tex('uVel', 1, this.v0.texs[0]).f2('uTx', ...tx); quad.draw(); [this.v0, this.v1] = [this.v1, this.v0];
    // velocities are in cells per second
    // ---- draw
    if (!this.img || this.img.w !== w || this.img.h !== h) { freeTarget(gl, this.img); this.img = target(gl, w, h, [ftex(gl, w, h)]); }
    this.img.bind();
    P.draw.use().tex('uField', 0, this.f0.texs[0]).f2('uTx', ...tx).f1('uPal', prm.palette ?? 0).f1('uHue', prm.hue ?? 0.6).f1('uFire', (prm.fire ?? 1) * (1 + (a.level || 0) * 0.3 * react))
      .f1('uSmoke', prm.smoke ?? 1).f1('uSmokeLit', prm.smokeLit ?? 1).f1('uBgK', prm.bg ?? 0).f3('uBg', ...hsv(prm.bgHue ?? 0.6, 0.4, 0.3));
    quad.draw();
    tgt.bind(); gl.viewport(0, 0, w, h);
    P.fin.use().tex('uTex', 0, this.img.texs[0]).f2('uRes', w, h).f1('uExp', prm.exposure ?? 1.2).f1('uGlow', prm.glow ?? 0.7).f1('uAlpha', prm.alpha ? 1 : 0);
    quad.draw();
  }
  dispose() { const gl = this.gl; for (const k of ['v0', 'v1', 'f0', 'f1', 'p0', 'p1', 'dv', 'cu', 'img']) freeTarget(gl, this[k]); for (const p of Object.values(this.p)) p.dispose(); }
}

export const FIRE_ENGINE_GENERATOR = {
  id: 'e_fire', name: 'Fire & Smoke Engine (fluid simulation, combustion)', particles: true,
  create: (gl) => new FireEngine(gl),
  params: [
    OPT('shape', 'Source', ['Wall of fire (bottom)', 'Camp fire', 'Three torches', 'Ring', 'Fireball (centre)', 'Moving burner'], 1), P('size', 'Source size', 0.3, 2.5, 1),
    OPT('res', 'Simulation detail', ['Low (fast)', 'Medium', 'High', 'Very high'], 2),
    P('fuel', 'Fuel', 0, 12, 4), P('burn', 'Burn rate', 0.2, 8, 2.5), P('heat', 'Heat', 0.2, 4, 1.2), P('cool', 'Cooling', 0.2, 5, 1.6), P('soot', 'Smoke (soot)', 0, 3, 0.6),
    P('smokeFade', 'Smoke fades', 0, 3, 0.35), P('buoy', 'Buoyancy (rise)', 0, 4, 1.2), P('vort', 'Swirl (vorticity)', 0, 4, 1), P('turb', 'Turbulence', 0, 4, 1),
    P('wind', 'Wind', -3, 3, 0), P('flicker', 'Source flicker', 0, 1, 0.8), P('kickBall', 'Fireball on kick (chance)', 0, 1, 0.3),
    OPT('palette', 'Flame colour', ['Natural (black body)', 'Blue gas', 'Green chemical', 'Purple magic', 'White / mono', 'Custom colour'], 0), P('hue', 'Custom colour', 0, 1, 0.6),
    P('fire', 'Flame brightness', 0, 3, 1), P('smoke', 'Smoke density', 0, 3, 1), P('smokeLit', 'Smoke lit by flames', 0, 3, 1), P('bg', 'Background', 0, 1, 0), P('bgHue', 'Background colour', 0, 1, 0.6),
    P('glow', 'Glow', 0, 3, 0.7), P('exposure', 'Exposure', 0.2, 4, 1.2), P('react', 'Music reaction', 0, 2, 1), P('speed', 'Speed', 0, 3, 1),
  ],
};
