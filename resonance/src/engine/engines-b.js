// Real-time simulation engines, part B.
//  Liquid Engine: a 2D PIC/FLIP liquid (the method behind most film / game water): particles carry the fluid,
//   a grid solves incompressibility. Each step: particles -> grid (P2G, tent-kernel splats), gravity, pressure
//   (Jacobi, with a density correction against volume loss), grid -> particles (FLIP blend), advection (RK2),
//   container collisions. The particles are splatted into a thickness field and shaded as a liquid surface:
//   refraction, Beer-Lambert colour, fresnel, specular, foam where it is fast.
//  Cube Field: thousands of instanced cubes (columns or floating cubes) driven by terrain / ripples / waves /
//   equaliser / explosion modes, lit by a sun with a real shadow map, contact darkening and fog: monochrome studio
//   looks with an accent colour on the beat.
//  Ocean: open sea from a sum of Gerstner waves (a spread of directions and wavelengths with physical speeds),
//   per-pixel normals, fresnel sky reflection, deep-water colour with light scattered through the crests, foam
//   where the surface folds (Jacobian), sun glitter; day / sunset / night / storm / mono / neon looks.
import { Program, FULLSCREEN_VS } from './gl.js';
import { ftex, target, freeTarget, persp, mul, rotY, rotX, trans } from './engines-a.js';

const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0, extra = {}) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]), ...extra });
const hsv0 = (h, s, v) => [5, 3, 1].map((n) => { const q = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(q, 4 - q, 1)); });

// ================================================================== LIQUID (PIC / FLIP)
const P2G_VS = `#version 300 es
precision highp float;
uniform sampler2D uPart; uniform vec2 uGrid; uniform int uS;
flat out vec4 vP;
void main(){
  vec4 p = texelFetch(uPart, ivec2(gl_VertexID % uS, gl_VertexID/uS), 0);
  vP = p;
  gl_Position = p.x < 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(p.xy/uGrid*2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = 3.0;
}`;
const P2G_FS = `#version 300 es
precision highp float;
flat in vec4 vP; out vec4 o;
void main(){ vec2 d = abs(gl_FragCoord.xy - vP.xy); float w = max(0.0, 1.0 - d.x)*max(0.0, 1.0 - d.y); if(w <= 0.0) discard; o = vec4(vP.zw*w, w, 0.0); }`;
const LQ_COMMON = `
uniform vec2 uGrid; uniform float uShape;
// solid cells: outside the container
bool solid(vec2 c){
  if(c.x < 1.0 || c.y < 1.0 || c.x > uGrid.x - 1.0 || c.y > uGrid.y - 1.0) return true;
  int s = int(uShape + 0.5);
  if(s == 1){ vec2 m = uGrid*0.5; return length(c - m) > uGrid.y*0.47; }
  if(s == 2){ float x = (c.x/uGrid.x - 0.5)*2.0, y = c.y/uGrid.y; return abs(x) > 0.12 + 0.86*pow(abs(y*2.0 - 1.0), 1.4) ; }  // hourglass
  return false;
}`;
// normalise the splats; mark fluid / air / solid; keep the "old" velocity for FLIP
const NORM_FS = `#version 300 es
precision highp float;
out vec4 o; uniform sampler2D uAcc; ${LQ_COMMON}
void main(){ vec2 c = gl_FragCoord.xy; vec4 a = texelFetch(uAcc, ivec2(c), 0);
  if(solid(c)){ o = vec4(0.0, 0.0, 0.0, -1.0); return; }
  vec2 v = a.z > 1e-4 ? a.xy/a.z : vec2(0.0);
  o = vec4(v, a.z, a.z > 0.08 ? 1.0 : 0.0); }`;
const FORCE_FS = `#version 300 es
precision highp float;
out vec4 o; uniform sampler2D uG; uniform vec2 uGrav; uniform float uDt; ${LQ_COMMON}
void main(){ ivec2 c = ivec2(gl_FragCoord.xy); vec4 g = texelFetch(uG, c, 0);
  if(g.w > 0.5) g.xy += uGrav*uDt;
  o = g; }`;
const DIV_FS = `#version 300 es
precision highp float;
out vec4 o; uniform sampler2D uG; uniform float uDrift, uRest; ${LQ_COMMON}
vec4 at(ivec2 c){ return texelFetch(uG, c, 0); }
void main(){ ivec2 c = ivec2(gl_FragCoord.xy); vec4 g = at(c);
  if(g.w < 0.5){ o = vec4(0.0); return; }
  vec4 L = at(c - ivec2(1, 0)), R = at(c + ivec2(1, 0)), B = at(c - ivec2(0, 1)), T = at(c + ivec2(0, 1));
  float vl = L.w < -0.5 ? 0.0 : L.x, vr = R.w < -0.5 ? 0.0 : R.x, vb = B.w < -0.5 ? 0.0 : B.y, vt = T.w < -0.5 ? 0.0 : T.y;
  float d = 0.5*(vr - vl + vt - vb) - uDrift*max(g.z/uRest - 1.0, 0.0);
  o = vec4(d, 0.0, 0.0, 0.0); }`;
const JAC_FS = `#version 300 es
precision highp float;
out vec4 o; uniform sampler2D uP, uDiv, uG;
void main(){ ivec2 c = ivec2(gl_FragCoord.xy); vec4 g = texelFetch(uG, c, 0);
  if(g.w < 0.5){ o = vec4(0.0); return; }
  float s = 0.0, n = 0.0;
  for(int k = 0; k < 4; k++){ ivec2 d = k == 0 ? ivec2(1, 0) : k == 1 ? ivec2(-1, 0) : k == 2 ? ivec2(0, 1) : ivec2(0, -1);
    float w = texelFetch(uG, c + d, 0).w; if(w < -0.5) continue; n += 1.0; if(w > 0.5) s += texelFetch(uP, c + d, 0).x; }
  o = vec4((s - texelFetch(uDiv, c, 0).x)/max(n, 1.0), 0.0, 0.0, 0.0); }`;
const SUB_FS = `#version 300 es
precision highp float;
out vec4 o; uniform sampler2D uP, uG;
void main(){ ivec2 c = ivec2(gl_FragCoord.xy); vec4 g = texelFetch(uG, c, 0);
  if(g.w < 0.5){ o = g; return; }
  float pc = texelFetch(uP, c, 0).x;
  vec4 L = texelFetch(uG, c - ivec2(1, 0), 0), R = texelFetch(uG, c + ivec2(1, 0), 0), B = texelFetch(uG, c - ivec2(0, 1), 0), T = texelFetch(uG, c + ivec2(0, 1), 0);
  float pl = L.w < -0.5 ? pc : L.w > 0.5 ? texelFetch(uP, c - ivec2(1, 0), 0).x : 0.0, pr = R.w < -0.5 ? pc : R.w > 0.5 ? texelFetch(uP, c + ivec2(1, 0), 0).x : 0.0;
  float pb = B.w < -0.5 ? pc : B.w > 0.5 ? texelFetch(uP, c - ivec2(0, 1), 0).x : 0.0, pt = T.w < -0.5 ? pc : T.w > 0.5 ? texelFetch(uP, c + ivec2(0, 1), 0).x : 0.0;
  vec2 v = g.xy - 0.5*vec2(pr - pl, pt - pb);
  if(L.w < -0.5) v.x = max(v.x, 0.0); if(R.w < -0.5) v.x = min(v.x, 0.0); if(B.w < -0.5) v.y = max(v.y, 0.0); if(T.w < -0.5) v.y = min(v.y, 0.0);
  o = vec4(v, g.z, g.w); }`;
// air cells next to the liquid take the average of their liquid neighbours (smooth sampling at the surface)
const EXT_FS = `#version 300 es
precision highp float;
out vec4 o; uniform sampler2D uG;
void main(){ ivec2 c = ivec2(gl_FragCoord.xy); vec4 g = texelFetch(uG, c, 0);
  if(g.w != 0.0){ o = g; return; }
  vec2 s = vec2(0.0); float n = 0.0;
  for(int k = 0; k < 8; k++){ ivec2 d = ivec2(k < 3 ? -1 : k < 5 ? 0 : 1, k == 0 || k == 3 || k == 5 ? -1 : k == 1 || k == 6 ? 0 : 1); if(d == ivec2(0)) d = ivec2(1, 1);
    vec4 q = texelFetch(uG, c + d, 0); if(q.w > 0.5){ s += q.xy; n += 1.0; } }
  o = vec4(n > 0.0 ? s/n : vec2(0.0), g.z, 0.0); }`;
const G2P_FS = `#version 300 es
precision highp float;
out vec4 o; uniform sampler2D uPart, uNew, uOld; uniform float uDt, uFlip, uSplash, uSplashX, uTime; uniform int uS, uCount; ${LQ_COMMON}
float h1(float n){ return fract(sin(n)*43758.5453123); }
vec2 vel(sampler2D t, vec2 p){ return texture(t, p/uGrid).xy; }
void main(){
  ivec2 ij = ivec2(gl_FragCoord.xy); int id = ij.x + ij.y*uS;
  if(id >= uCount){ o = vec4(-100.0); return; }
  vec4 P = texelFetch(uPart, ij, 0);
  if(P.x < 0.0){ o = P; return; }
  vec2 p = P.xy, v = P.zw;
  vec2 vn = vel(uNew, p), vo = vel(uOld, p);
  v = mix(vn, v + vn - vo, uFlip);
  // splash on the kick: a push up (and out) around one spot of the surface
  if(uSplash > 0.0){ float d = (p.x - uSplashX)/(uGrid.x*0.12); v += vec2(d*0.6, 1.0)*uSplash*exp(-d*d)*uGrid.y; }
  vec2 p1 = p + vel(uNew, p)*uDt*0.5;
  p += vel(uNew, p1)*uDt;
  // collisions with the container
  int s = int(uShape + 0.5);
  if(s == 1){ vec2 m = uGrid*0.5; float R = uGrid.y*0.47 - 0.6; vec2 d = p - m; float l = length(d); if(l > R){ vec2 n = d/l; p = m + n*R; v -= n*max(dot(v, n), 0.0); } }
  else if(s == 2){ for(int k = 0; k < 4; k++){ if(!solid(p)) break; float x = (p.x/uGrid.x - 0.5)*2.0; p.x -= sign(x)*0.6; v.x *= -0.2; } }
  if(p.x < 1.6){ p.x = 1.6; v.x = max(v.x, 0.0); } if(p.x > uGrid.x - 1.6){ p.x = uGrid.x - 1.6; v.x = min(v.x, 0.0); }
  if(p.y < 1.6){ p.y = 1.6; v.y = max(v.y, 0.0); } if(p.y > uGrid.y - 1.6){ p.y = uGrid.y - 1.6; v.y = min(v.y, 0.0); }
  p += (vec2(h1(float(id) + uTime), h1(float(id)*1.7 + uTime)) - 0.5)*0.01;
  o = vec4(p, v);
}`;
// splat the particles (thickness + speed) at screen resolution
const SPL_VS = `#version 300 es
precision highp float;
uniform sampler2D uPart; uniform vec2 uGrid; uniform int uS; uniform float uR;
out float vSpd;
void main(){
  vec4 p = texelFetch(uPart, ivec2(gl_VertexID % uS, gl_VertexID/uS), 0);
  gl_Position = p.x < 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(p.xy/uGrid*2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = uR; vSpd = length(p.zw)/uGrid.y;
}`;
const SPL_FS = `#version 300 es
precision highp float;
in float vSpd; out vec4 o;
void main(){ vec2 q = gl_PointCoord*2.0 - 1.0; float r = dot(q, q); if(r > 1.0) discard; float g = exp(-r*3.0); o = vec4(g, g*vSpd, 0.0, 0.0); }`;
const BLUR_FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o; uniform sampler2D uT; uniform vec2 uDir;
void main(){ vec4 c = texture(uT, vUv)*0.2270270; for(int i = 1; i < 5; i++){ float w = i == 1 ? 0.1945946 : i == 2 ? 0.1216216 : i == 3 ? 0.0540540 : 0.0162162; c += (texture(uT, vUv + uDir*float(i)) + texture(uT, vUv - uDir*float(i)))*w; } o = c; }`;
const LQ_DRAW = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uD; uniform vec2 uRes, uGrid; uniform float uLook, uTh, uAbs, uFoam, uTime, uBgK, uGlass, uShape; uniform vec3 uCol, uBg;
vec3 env(vec3 r){ return mix(vec3(0.05, 0.06, 0.09), vec3(0.95, 0.97, 1.0), smoothstep(-0.3, 0.8, r.y)) + vec3(1.0)*smoothstep(0.92, 1.0, sin(r.x*6.0 + r.y*2.0))*0.5; }
float F(vec2 uv){ return texture(uD, uv).r; }
vec3 back(vec2 uv){
  vec2 g = abs(fract(uv*vec2(uRes.x/uRes.y, 1.0)*10.0) - 0.5);
  float grid = smoothstep(0.47, 0.5, max(g.x, g.y));
  return uBg*uBgK*(0.6 + 0.4*uv.y) + vec3(grid)*0.05*uBgK;
}
void main(){
  vec2 px = 1.5/uRes;
  float t = F(vUv);
  float m = smoothstep(uTh*0.75, uTh*1.25, t);
  vec3 bg = back(vUv);
  // the container outline (glass)
  vec2 c = vUv*uGrid; float wall = 0.0; int s = int(uShape + 0.5);
  if(s == 1){ float d = abs(length(c - uGrid*0.5) - uGrid.y*0.47); wall = exp(-d*d*4.0); }
  else if(s == 2){ float x = (c.x/uGrid.x - 0.5)*2.0, y = c.y/uGrid.y; float e = 0.12 + 0.86*pow(abs(y*2.0 - 1.0), 1.4); wall = exp(-pow((abs(x) - e)*uGrid.x*0.5, 2.0)*4.0); }
  else wall = exp(-pow(min(min(c.x - 1.0, uGrid.x - 1.0 - c.x), c.y - 1.0)*1.0, 2.0)*4.0);
  bg += vec3(0.6, 0.75, 0.9)*wall*0.35*uGlass;
  if(m <= 0.001){ o = vec4(bg, 1.0); return; }
  float dx = F(vUv + vec2(px.x, 0.0)) - F(vUv - vec2(px.x, 0.0)), dy = F(vUv + vec2(0.0, px.y)) - F(vUv - vec2(0.0, px.y));
  vec3 n = normalize(vec3(-dx, -dy, 0.25*uTh));
  vec3 v = vec3(0.0, 0.0, 1.0), L = normalize(vec3(-0.4, 0.7, 0.6));
  float fr = 0.04 + 0.96*pow(1.0 - max(n.z, 0.0), 5.0);
  float spec = pow(max(dot(reflect(-L, n), v), 0.0), 60.0);
  float th = max(t - uTh*0.8, 0.0)/uTh;
  float spd = texture(uD, vUv).g/max(t, 1e-3);
  float foam = smoothstep(0.5, 1.2, spd*uFoam)*smoothstep(0.0, 1.5, th);
  int k = int(uLook + 0.5);
  vec3 col;
  if(k == 0){ vec3 refr = back(vUv + n.xy*0.04); vec3 absorb = exp(-th*uAbs*(1.0 - uCol)*0.9); col = refr*absorb + uCol*0.06*th; col = mix(col, env(reflect(-v, n)), fr*0.8) + vec3(1.0)*spec; }
  else if(k == 1){ col = uCol*0.08 + env(reflect(-v, n))*fr*0.6 + vec3(1.0)*spec*0.9; }
  else if(k == 2){ col = env(reflect(-v, n))*mix(vec3(0.75), uCol, 0.25) + vec3(1.0)*spec; }
  else if(k == 3){ float heat = clamp(th*0.25 + spd*uFoam*0.6, 0.0, 1.0); float dd = max(dot(n, L), 0.0); col = mix(vec3(0.25, 0.02, 0.0), vec3(1.0, 0.35, 0.03), heat)*(0.6 + 0.5*dd) + vec3(1.0, 0.75, 0.2)*smoothstep(0.6, 1.0, heat)*0.6 + vec3(1.0)*spec*0.3; foam = 0.0; }
  else if(k == 4){ float d = max(dot(n, L), 0.0); col = uCol*(0.55 + 0.45*d) + vec3(1.0)*spec*0.5; }
  else { col = uCol*(0.4 + th*0.6) + uCol*smoothstep(0.2, 0.9, spd*uFoam)*1.5 + vec3(1.0)*spec*0.6; foam = 0.0; }
  col = mix(col, vec3(1.0), foam*0.85);
  o = vec4(mix(bg, col, m), 1.0);
}`;

class LiquidEngine {
  constructor(gl) {
    this.gl = gl; this.t = 0; this.key = ''; this.kickN = -1; this.splash = 0; this.sx = 0.5;
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('Liquid Engine needs float render targets (EXT_color_buffer_float)');
    const fp = (fs, n) => new Program(gl, FULLSCREEN_VS, fs, n);
    this.pr = { p2g: new Program(gl, P2G_VS, P2G_FS, 'lq-p2g'), norm: fp(NORM_FS, 'lq-norm'), force: fp(FORCE_FS, 'lq-force'), div: fp(DIV_FS, 'lq-div'), jac: fp(JAC_FS, 'lq-jac'),
      sub: fp(SUB_FS, 'lq-sub'), ext: fp(EXT_FS, 'lq-ext'), g2p: fp(G2P_FS, 'lq-g2p'), spl: new Program(gl, SPL_VS, SPL_FS, 'lq-splat'), blur: fp(BLUR_FS, 'lq-blur'), draw: fp(LQ_DRAW, 'lq-draw') };
    this.vao = gl.createVertexArray();
  }
  _alloc(gw, gh, S, count) {
    const gl = this.gl;
    for (const k of ['pa', 'pb', 'acc', 'gOld', 'gA', 'gB', 'dv', 'p0', 'p1']) freeTarget(gl, this[k]);
    const F32 = (w, h, f = gl.NEAREST) => target(gl, w, h, [ftex(gl, w, h, { internal: gl.RGBA32F, type: gl.FLOAT, filter: f })]);
    const F16 = (w, h, f = gl.NEAREST) => target(gl, w, h, [ftex(gl, w, h, { filter: f })]);
    Object.assign(this, { pa: F32(S, S), pb: F32(S, S), acc: F16(gw, gh), gOld: F16(gw, gh, gl.LINEAR), gA: F16(gw, gh, gl.LINEAR), gB: F16(gw, gh, gl.LINEAR), dv: F32(gw, gh), p0: F32(gw, gh), p1: F32(gw, gh) });
    this.gw = gw; this.gh = gh; this.S = S; this.count = count; this.init = true;
  }
  // fill the container with particles (4 jittered per cell), bottom up (the hourglass: its top bulb)
  _fill(cells) {
    const gl = this.gl, S = this.S, d = new Float32Array(S * S * 4).fill(-100);
    let n = 0;
    for (const [x, y] of cells) for (let k = 0; k < 4 && n < this.count; k++, n++) d.set([x + (k & 1) * 0.5 + 0.1 + Math.random() * 0.3, y + (k >> 1) * 0.5 + 0.1 + Math.random() * 0.3, 0, 0], n * 4);
    gl.bindTexture(gl.TEXTURE_2D, this.pa.texs[0]); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, S, S, gl.RGBA, gl.FLOAT, d);
  }
  _grid(p, u) { return p.f2('uGrid', this.gw, this.gh).f1('uShape', u); }
  step(prm, a, dt, time, quad, tgt, hsv = hsv0) {
    const gl = this.gl, w = tgt.w, h = tgt.h, R = this.pr;
    const gh = [40, 56, 72, 96][Math.round(prm.res ?? 1)], gw = Math.round(gh * w / h), fill = prm.fill ?? 0.4, ppc = 4;
    const shape = Math.round(prm.shape ?? 0);
    const solid = (x, y) => { if (x < 1 || y < 1 || x > gw - 1 || y > gh - 1) return true; if (shape === 1) return Math.hypot(x - gw / 2, y - gh / 2) > gh * 0.47;
      if (shape === 2) return Math.abs((x / gw - 0.5) * 2) > 0.12 + 0.86 * Math.pow(Math.abs((y / gh) * 2 - 1), 1.4); return false; };
    const cells = [];
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) if (!solid(i + 0.5, j + 0.5) && !solid(i + 0.1, j + 0.1) && !solid(i + 0.9, j + 0.9)) cells.push([i, j]);
    if (shape === 2) cells.reverse();
    const count = Math.round(cells.length * fill * (shape === 2 ? 0.9 : 1)) * ppc, S = Math.ceil(Math.sqrt(count));
    const key = gw + 'x' + gh + ':' + count + ':' + shape;
    if (key !== this.key) { this.key = key; this._alloc(gw, gh, S, count); }
    if (prm.reset && !this.wasReset) this.init = true; this.wasReset = !!prm.reset;
    if (this.init) { this._fill(cells); this.init = false; }
    const sp = prm.speed ?? 1, react = prm.react ?? 1;
    const frameDt = Math.min(dt, 1 / 20) * sp; this.t += frameDt;
    const kN = a.kickN ?? 0;
    if (kN !== this.kickN) { if (this.kickN >= 0 && Math.random() < (prm.splashChance ?? 0.5)) { this.splash = (prm.splash ?? 1) * react; this.sx = (0.15 + Math.random() * 0.7) * gw; } this.kickN = kN; }
    // gravity sloshes: tilts with time and with the bass
    const tiltA = (prm.slosh ?? 0.3) * Math.sin(this.t * (prm.sloshRate ?? 0.6)) + (a.bass || 0) * (prm.bassTilt ?? 0.4) * react * Math.sin(this.t * 2.3);
    const g = (prm.gravity ?? 1) * gh * 2.2, grav = [Math.sin(tiltA) * g, -Math.cos(tiltA) * g];
    const sub = 2, sdt = frameDt / sub;
    gl.disable(gl.BLEND);
    for (let s = 0; s < sub; s++) {
      // particles -> grid
      this.acc.bind(); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      {
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
        const p = R.p2g.use().tex('uPart', 0, this.pa.texs[0]).f2('uGrid', gw, gh); gl.uniform1i(p.u('uS'), S);
        gl.bindVertexArray(this.vao); gl.drawArrays(gl.POINTS, 0, count); gl.bindVertexArray(null);
        gl.disable(gl.BLEND);
      }
      this.gOld.bind(); this._grid(R.norm.use(), shape).tex('uAcc', 0, this.acc.texs[0]); quad.draw();
      this.gA.bind(); this._grid(R.force.use(), shape).tex('uG', 0, this.gOld.texs[0]).f2('uGrav', ...grav).f1('uDt', sdt); quad.draw();
      this.dv.bind(); this._grid(R.div.use(), shape).tex('uG', 0, this.gA.texs[0]).f1('uDrift', (prm.volume ?? 1) * 0.25 / sdt).f1('uRest', ppc * 0.9); quad.draw();
      this.p0.bind(); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      const it = [40, 60, 80, 100][Math.round(prm.res ?? 1)];
      for (let i = 0; i < it; i++) { this.p1.bind(); R.jac.use().tex('uP', 0, this.p0.texs[0]).tex('uDiv', 1, this.dv.texs[0]).tex('uG', 2, this.gA.texs[0]); quad.draw(); [this.p0, this.p1] = [this.p1, this.p0]; }
      this.gB.bind(); R.sub.use().tex('uP', 0, this.p0.texs[0]).tex('uG', 1, this.gA.texs[0]); quad.draw();
      this.gA.bind(); R.ext.use().tex('uG', 0, this.gB.texs[0]); quad.draw();                  // new velocity (extrapolated) -> gA
      this.gB.bind(); R.ext.use().tex('uG', 0, this.gOld.texs[0]); quad.draw();               // old velocity (extrapolated) -> gB
      // grid -> particles, advect, collide
      this.pb.bind();
      const q = this._grid(R.g2p.use(), shape).tex('uPart', 0, this.pa.texs[0]).tex('uNew', 1, this.gA.texs[0]).tex('uOld', 2, this.gB.texs[0])
        .f1('uDt', sdt).f1('uFlip', prm.flip ?? 0.95).f1('uSplash', s === 0 ? this.splash * sdt * 6 : 0).f1('uSplashX', this.sx).f1('uTime', this.t);
      gl.uniform1i(q.u('uS'), S); gl.uniform1i(q.u('uCount'), count);
      quad.draw(); [this.pa, this.pb] = [this.pb, this.pa];
    }
    this.splash *= Math.exp(-frameDt * 10);
    // ---- render
    const hw = Math.max(2, Math.round(w / 2)), hh = Math.max(2, Math.round(h / 2));
    if (!this.dens || this.dens.w !== hw || this.dens.h !== hh) { freeTarget(gl, this.dens); freeTarget(gl, this.dens2); this.dens = target(gl, hw, hh, [ftex(gl, hw, hh)]); this.dens2 = target(gl, hw, hh, [ftex(gl, hw, hh)]); }
    this.dens.bind(); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    const rad = (hh / gh) * 2.2;
    const sp2 = R.spl.use().tex('uPart', 0, this.pa.texs[0]).f2('uGrid', gw, gh).f1('uR', rad); gl.uniform1i(sp2.u('uS'), S);
    gl.bindVertexArray(this.vao); gl.drawArrays(gl.POINTS, 0, count); gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    const br = (hh / gh) * 0.6 * (prm.blob ?? 1);
    this.dens2.bind(); R.blur.use().tex('uT', 0, this.dens.texs[0]).f2('uDir', br / hw, 0); quad.draw();
    this.dens.bind(); R.blur.use().tex('uT', 0, this.dens2.texs[0]).f2('uDir', 0, br / hh); quad.draw();
    tgt.bind(); gl.viewport(0, 0, w, h);
    const look = Math.round(prm.look ?? 0);
    const cols = [[0.25, 0.65, 1.0], [0.05, 0.08, 0.2], [0.85, 0.88, 0.95], [1, 0.4, 0.05], [0.95, 0.95, 0.92], hsv(prm.hue ?? 0.55, 0.85, 1)];
    const col = look === 5 || prm.custom ? hsv(prm.hue ?? 0.55, prm.sat ?? 0.7, 1) : cols[look];
    R.draw.use().tex('uD', 0, this.dens.texs[0]).f2('uRes', hw, hh).f2('uGrid', gw, gh).f1('uLook', look).f1('uTh', 1.1 * (prm.thick ?? 1)).f1('uAbs', prm.absorb ?? 1)
      .f1('uFoam', (prm.foam ?? 1) * 1.2).f1('uTime', this.t).f1('uBgK', prm.bg ?? 0.6).f3('uBg', ...hsv(prm.bgHue ?? 0.6, 0.35, 0.35)).f3('uCol', ...col).f1('uGlass', prm.glass ?? 1).f1('uShape', shape);
    quad.draw();
  }
  dispose() {
    const gl = this.gl;
    for (const k of ['pa', 'pb', 'acc', 'gOld', 'gA', 'gB', 'dv', 'p0', 'p1', 'dens', 'dens2']) freeTarget(gl, this[k]);
    for (const p of Object.values(this.pr)) p.dispose(); gl.deleteVertexArray(this.vao);
  }
}

export const LIQUID_ENGINE_GENERATOR = {
  id: 'e_liquid', name: 'Liquid Engine (FLIP water simulation)', particles: true,
  create: (gl) => new LiquidEngine(gl),
  params: [
    OPT('shape', 'Container', ['Box (screen)', 'Glass sphere', 'Hourglass'], 0), OPT('res', 'Simulation detail', ['Low (fast)', 'Medium', 'High', 'Very high'], 1),
    P('fill', 'Amount of liquid', 0.1, 0.8, 0.4), P('gravity', 'Gravity', 0, 3, 1), P('flip', 'Splashy (FLIP) ↔ calm (PIC)', 0, 1, 0.95), P('volume', 'Keep volume', 0, 3, 1),
    P('slosh', 'Slosh (tilt)', 0, 1.2, 0.3), P('sloshRate', 'Slosh speed', 0, 3, 0.6), P('bassTilt', 'Bass shakes the tank', 0, 1.5, 0.4),
    P('splash', 'Splash on kick', 0, 3, 1), P('splashChance', 'Splash chance', 0, 1, 0.5), P('reset', 'Reset (refill)', 0, 1, 0, { int: true }),
    OPT('look', 'Look', ['Water', 'Ink', 'Mercury', 'Lava', 'Milk', 'Neon'], 0), P('custom', 'Custom colour', 0, 1, 0, { int: true }), P('hue', 'Colour', 0, 1, 0.55), P('sat', 'Saturation', 0, 1, 0.7),
    P('blob', 'Surface smoothness', 0.5, 2, 1), P('thick', 'Surface threshold', 0.4, 2, 1), P('absorb', 'Colour depth', 0, 3, 1), P('foam', 'Foam', 0, 3, 1),
    P('glass', 'Container outline', 0, 2, 1), P('bg', 'Background', 0, 1, 0.6), P('bgHue', 'Background colour', 0, 1, 0.6),
    P('react', 'Music reaction', 0, 2, 1), P('speed', 'Speed', 0, 2, 1),
  ],
};

// ================================================================== CUBE FIELD
const CUBE_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN;
uniform mat4 uVP, uLVP; uniform float uN, uSpace, uTime, uMode, uAmp, uFreq, uWspd, uStyle, uKickT, uKickAmp, uBass, uMid, uHigh, uSize, uGap, uSeed;
out vec3 vN, vW, vL; out float vH, vTop, vId; out vec4 vLP;
float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)) + uSeed)*43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f); return mix(mix(hh(i), hh(i + vec2(1,0)), f.x), mix(hh(i + vec2(0,1)), hh(i + vec2(1,1)), f.x), f.y); }
mat3 rotA(vec3 a, float g){ float c = cos(g), s = sin(g), k = 1.0 - c; return mat3(c + a.x*a.x*k, a.y*a.x*k + a.z*s, a.z*a.x*k - a.y*s, a.x*a.y*k - a.z*s, c + a.y*a.y*k, a.z*a.y*k + a.x*s, a.x*a.z*k + a.y*s, a.y*a.z*k - a.x*s, c + a.z*a.z*k); }
void main(){
  float i = float(gl_InstanceID), ix = mod(i, uN), iz = floor(i/uN);
  vec2 g = vec2(ix, iz) - (uN - 1.0)*0.5;
  vec2 w = g*uSpace;
  float d = length(g)/uN;
  float r = hh(vec2(ix, iz));
  int m = int(uMode + 0.5);
  float H = 0.0, rot = 0.0; vec3 lift = vec3(0.0);
  if(m == 0) H = vn(g*uFreq*0.15 + vec2(0.0, uTime*uWspd))*1.4 + vn(g*uFreq*0.4 - uTime*uWspd*0.7)*0.4;
  else if(m == 1){ H = 0.5 + 0.35*sin(d*uFreq*30.0 - uTime*uWspd*4.0)*exp(-d*1.5); float ring = d*2.5 - uKickT*1.6; H += exp(-ring*ring*40.0)*uKickAmp*1.2; }
  else if(m == 2) H = 0.6 + 0.3*sin(g.x*uFreq*0.5 + uTime*uWspd*2.0) + 0.3*sin(g.y*uFreq*0.37 - uTime*uWspd*1.6);
  else if(m == 3){ float band = d < 0.18 ? uBass : d < 0.36 ? uMid : uHigh; H = 0.1 + band*1.6*(0.6 + 0.4*r) + vn(g*0.3 + uTime*0.2)*0.15; H = floor(H*8.0)/8.0; }
  else { H = 0.3 + 0.15*vn(g*0.2);
    float tt = uKickT, v0 = (1.5 + 3.0*r)*uKickAmp*(1.0 - d*0.6), y = v0*tt - 4.9*tt*tt;
    float bounce = abs(y); lift.y = max(y, 0.0) + (y < 0.0 ? bounce*0.25*exp(-tt*3.0) : 0.0);
    rot = tt*v0*2.0*(r - 0.5)*step(0.0, y); }
  H *= uAmp*(1.0 + uBass*0.5);
  vec3 p = aP;
  float S = uSpace*uSize*(1.0 - uGap);
  int st = int(uStyle + 0.5);
  vec3 c;
  if(st == 0){ p *= vec3(S, max(H, 0.02), S); c = vec3(w.x, max(H, 0.02)*0.5, w.y); }            // columns
  else { p *= S; c = vec3(w.x, H + S*0.5, w.y); if(st == 2) rot += uTime*(0.5 + r) + H*2.0; }   // floating / tumbling
  mat3 R = rotA(normalize(vec3(r - 0.5, 1.0, hh(vec2(iz, ix)) - 0.5)), rot);
  vec3 wp = R*p + c + lift;
  vN = R*aN; vW = wp; vL = aP; vH = H; vTop = step(0.5, aN.y); vId = r;
  vLP = uLVP*vec4(wp, 1.0);
  gl_Position = uVP*vec4(wp, 1.0);
}`;
const CUBE_FS = `#version 300 es
precision highp float;
in vec3 vN, vW, vL; in float vH, vTop, vId; in vec4 vLP; out vec4 o;
uniform sampler2D uShadow; uniform vec3 uSun, uCam, uBase, uAccent, uFogC; uniform float uLook, uAccentAmt, uFog, uEdges, uShadowK;
float shadow(){
  vec3 q = vLP.xyz/vLP.w*0.5 + 0.5; if(q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return 1.0;
  float s = 0.0; vec2 t = 1.0/vec2(textureSize(uShadow, 0));
  for(int x = -1; x <= 1; x++) for(int y = -1; y <= 1; y++) s += step(q.z - 0.004, texture(uShadow, q.xy + vec2(x, y)*t*1.5).r);
  return s/9.0;
}
void main(){
  vec3 n = normalize(vN), v = normalize(uCam - vW);
  float sh = mix(1.0, shadow(), uShadowK);
  float dif = max(dot(n, uSun), 0.0)*sh;
  float sky = 0.5 + 0.5*n.y;
  float ao = mix(0.35, 1.0, smoothstep(-0.5, 0.5, vL.y));           // darker towards the ground
  vec3 e = abs(vL); float edge = smoothstep(0.46, 0.5, max(max(min(e.x, e.y), min(e.y, e.z)), min(e.x, e.z)));
  int k = int(uLook + 0.5);
  vec3 base = uBase;
  vec3 c = base*(dif*0.85 + sky*0.25)*ao;
  if(k == 1){ vec3 r = reflect(-v, n); c = base*(dif*0.3 + 0.03)*ao + vec3(1.0)*pow(max(dot(r, uSun), 0.0), 60.0)*sh + vec3(0.9)*pow(1.0 - max(dot(n, v), 0.0), 4.0)*0.3; }
  if(k == 2) c = vec3(1.0) - c*0.9;
  if(k == 3){ c = base*0.02 + uAccent*edge*1.6; }
  // accent colour on the top faces of the tall cubes (on the beat)
  c += uAccent*vTop*smoothstep(0.6, 1.0, vH)*uAccentAmt;
  c = mix(c, c*0.5 + vec3(edge)*0.6, edge*uEdges);
  float fd = length(uCam - vW);
  c = mix(c, uFogC, 1.0 - exp(-max(fd - 6.0, 0.0)*0.06*uFog));
  o = vec4(c, 1.0);
}`;
const DEPTH_FS = `#version 300 es
precision highp float; out vec4 o; void main(){ o = vec4(1.0); }`;
const CUBE_BG = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o; uniform vec3 uTop, uBot;
void main(){ o = vec4(mix(uBot, uTop, smoothstep(0.0, 1.0, vUv.y)), 1.0); }`;
function cubeGeo() {
  const f = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], P = [], N = [];
  for (const n of f) {
    const u = n[1] !== 0 ? [1, 0, 0] : [0, 1, 0], vv = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    const q = (a, b) => [0, 1, 2].map((k) => n[k] * 0.5 + u[k] * a * 0.5 + vv[k] * b * 0.5);
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) { P.push(...q(a, b)); N.push(...n); }
  }
  return [new Float32Array(P), new Float32Array(N)];
}
class CubeField {
  constructor(gl) {
    this.gl = gl; this.t = 0; this.kickT = 9; this.kickN = -1; this.orbit = 0;
    this.prog = new Program(gl, CUBE_VS, CUBE_FS, 'cubes'); this.dprog = new Program(gl, CUBE_VS, DEPTH_FS, 'cubes-depth'); this.bg = new Program(gl, FULLSCREEN_VS, CUBE_BG, 'cubes-bg');
    const [Pp, Nn] = cubeGeo();
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
    this.b1 = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.b1); gl.bufferData(gl.ARRAY_BUFFER, Pp, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    this.b2 = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.b2); gl.bufferData(gl.ARRAY_BUFFER, Nn, gl.STATIC_DRAW); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    // shadow map
    const S = 2048; this.SS = S;
    this.shTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.shTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, S, S, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.shFb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.shFb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shTex, 0);
    gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
  }
  _uniforms(p, prm, a, N, space, VP, LVP) {
    const gl = this.gl;
    gl.uniformMatrix4fv(p.u('uVP'), false, VP); gl.uniformMatrix4fv(p.u('uLVP'), false, LVP);
    p.f1('uN', N).f1('uSpace', space).f1('uTime', this.t).f1('uMode', prm.mode ?? 0).f1('uAmp', prm.height ?? 1).f1('uFreq', prm.freq ?? 1).f1('uWspd', prm.wspeed ?? 0.4)
      .f1('uStyle', prm.style ?? 0).f1('uKickT', this.kickT).f1('uKickAmp', (prm.kickAmp ?? 1) * (prm.react ?? 1)).f1('uBass', (a.bass || 0) * (prm.react ?? 1))
      .f1('uMid', (a.mid || 0) * (prm.react ?? 1)).f1('uHigh', (a.high || 0) * (prm.react ?? 1)).f1('uSize', prm.cube ?? 1).f1('uGap', prm.gap ?? 0.08).f1('uSeed', 0);
  }
  step(prm, a, dt, time, quad, tgt, hsv = hsv0) {
    const gl = this.gl, w = tgt.w, h = tgt.h;
    const sp = prm.speed ?? 1; this.t += dt * sp;
    const kN = a.kickN ?? 0; if (kN !== this.kickN) { if (this.kickN >= 0) this.kickT = 0; this.kickN = kN; }
    this.kickT += dt * sp;
    const N = [24, 40, 64, 96][Math.round(prm.count ?? 2)], space = 12 / N;
    this.orbit += dt * sp * (prm.orbit ?? 0.08);
    const el = ((prm.elev ?? 35) * Math.PI) / 180, dist = 14 / (prm.zoom ?? 1), yaw = this.orbit + ((prm.angle ?? 30) * Math.PI) / 180;
    const cam = [Math.sin(yaw) * Math.cos(el) * dist, Math.sin(el) * dist, Math.cos(yaw) * Math.cos(el) * dist];
    const view = mul(trans(0, 0, -dist), mul(rotX(el), rotY(-yaw)));
    let proj;
    if (prm.ortho) { const s = 7.5 / (prm.zoom ?? 1), asp = w / h; proj = [1 / (s * asp), 0, 0, 0, 0, 1 / s, 0, 0, 0, 0, -2 / 60, 0, 0, 0, -(60 + 0.1) / 60, 1]; }
    else proj = persp(((prm.fov ?? 40) * Math.PI) / 180, w / h, 0.1, 80);
    const VP = mul(proj, view);
    const sa = ((prm.sunAngle ?? 40) * Math.PI) / 180, sun = [Math.cos(sa) * 0.6, 0.75, Math.sin(sa) * 0.6], sl = Math.hypot(...sun); sun.forEach((_, i) => { sun[i] /= sl; });
    // light: orthographic box around the field
    const lview = (() => { const z = sun, x0 = Math.abs(z[1]) > 0.99 ? [1, 0, 0] : [0, 1, 0]; const x = [x0[1] * z[2] - x0[2] * z[1], x0[2] * z[0] - x0[0] * z[2], x0[0] * z[1] - x0[1] * z[0]]; const xl = Math.hypot(...x); x.forEach((_, i) => { x[i] /= xl; }); const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]]; const e = z.map((v) => v * 20); return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -(x[0] * e[0] + x[1] * e[1] + x[2] * e[2]), -(y[0] * e[0] + y[1] * e[1] + y[2] * e[2]), -(z[0] * e[0] + z[1] * e[1] + z[2] * e[2]), 1]; })();
    const L = 9.5, lproj = [1 / L, 0, 0, 0, 0, 1 / L, 0, 0, 0, 0, -2 / 40, 0, 0, 0, -1, 1];
    const LVP = mul(lproj, lview);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.disable(gl.BLEND); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
    const shadows = (prm.shadows ?? 1) > 0;
    if (shadows) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shFb); gl.viewport(0, 0, this.SS, this.SS); gl.clear(gl.DEPTH_BUFFER_BIT);
      const d = this.dprog.use(); this._uniforms(d, prm, a, N, space, LVP, LVP);
      gl.bindVertexArray(this.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, N * N); gl.bindVertexArray(null);
    }
    tgt.bind(); gl.viewport(0, 0, w, h);
    if (!this.db || this.dbW !== w || this.dbH !== h) { if (this.db) gl.deleteRenderbuffer(this.db); this.db = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, this.db); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); this.dbW = w; this.dbH = h; }
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.db);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    const look = Math.round(prm.look ?? 0);
    const tone = prm.tone ?? 0.85;
    const looks = [{ base: [tone, tone, tone], top: [0.92, 0.92, 0.9], bot: [0.6, 0.6, 0.6] }, { base: [0.06, 0.06, 0.07], top: [0.08, 0.08, 0.1], bot: [0.0, 0.0, 0.0] },
      { base: [tone, tone, tone], top: [0.05, 0.05, 0.05], bot: [0, 0, 0] }, { base: [1, 1, 1], top: [0, 0, 0], bot: [0, 0, 0] }][look];
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    this.bg.use().f3('uTop', ...looks.top).f3('uBot', ...looks.bot); quad.draw();
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE);
    const accent = hsv(prm.hue ?? 0.02, prm.sat ?? 0.9, 1), kickE = Math.exp(-this.kickT / 0.25);
    const p = this.prog.use(); this._uniforms(p, prm, a, N, space, VP, LVP);
    p.tex('uShadow', 0, this.shTex).f3('uSun', ...sun).f3('uCam', ...cam).f3('uBase', ...looks.base).f3('uAccent', ...accent).f1('uLook', look)
      .f1('uAccentAmt', (prm.accent ?? 0.5) * kickE * 1.6).f1('uFog', prm.fog ?? 1).f3('uFogC', ...looks.bot.map((v, i) => (v + looks.top[i]) / 2)).f1('uEdges', prm.edges ?? 0).f1('uShadowK', shadows ? (prm.shadows ?? 1) : 0);
    gl.bindVertexArray(this.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, N * N); gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, null);
  }
  dispose() {
    const gl = this.gl;
    this.prog.dispose(); this.dprog.dispose(); this.bg.dispose();
    gl.deleteBuffer(this.b1); gl.deleteBuffer(this.b2); gl.deleteVertexArray(this.vao); gl.deleteTexture(this.shTex); gl.deleteFramebuffer(this.shFb);
    if (this.db) gl.deleteRenderbuffer(this.db);
  }
}
export const CUBES_ENGINE_GENERATOR = {
  id: 'e_cubes', name: 'Cube Field (monochrome cubes, shadows)', particles: true,
  create: (gl) => new CubeField(gl),
  params: [
    OPT('mode', 'Motion', ['Terrain (noise)', 'Ripples + kick ring', 'Waves', 'Equaliser (bass / mid / high)', 'Explode on kick'], 0),
    OPT('style', 'Cubes', ['Columns', 'Floating cubes', 'Tumbling cubes'], 0), OPT('count', 'Grid', ['24 × 24', '40 × 40', '64 × 64', '96 × 96'], 2),
    P('height', 'Height', 0, 4, 1), P('freq', 'Detail', 0.2, 4, 1), P('wspeed', 'Motion speed', 0, 3, 0.4), P('kickAmp', 'Kick strength', 0, 3, 1),
    P('cube', 'Cube size', 0.3, 1.5, 1), P('gap', 'Gap', 0, 0.6, 0.08),
    OPT('look', 'Look', ['White studio', 'Black gloss', 'Inverted', 'Edges only'], 0), P('tone', 'Cube brightness', 0.2, 1, 0.85), P('edges', 'Edge lines', 0, 1, 0),
    P('accent', 'Accent on the beat', 0, 2, 0.5), P('hue', 'Accent colour', 0, 1, 0.02), P('sat', 'Accent saturation', 0, 1, 0.9),
    P('shadows', 'Shadows', 0, 1, 1), P('sunAngle', 'Sun direction (°)', 0, 360, 40), P('fog', 'Fog', 0, 3, 1),
    P('orbit', 'Camera orbit', -1, 1, 0.08), P('angle', 'Camera angle (°)', -180, 180, 30), P('elev', 'Camera height (°)', 5, 89, 35), P('zoom', 'Zoom', 0.4, 3, 1),
    P('fov', 'Lens (°)', 15, 80, 40), P('ortho', 'Isometric (orthographic)', 0, 1, 0, { int: true }), P('react', 'Music reaction', 0, 2, 1), P('speed', 'Speed', 0, 3, 1),
  ],
};

// ================================================================== OCEAN (Gerstner waves)
const NW = 24;
const OCEAN_COMMON = `
uniform vec4 uW[${NW}];   // dir.xy, k, amplitude
uniform vec2 uW2[${NW}];  // omega, phase
uniform float uTime, uChop;
vec3 waves(vec2 x, out vec3 nrm, out float jac, int count){
  vec3 p = vec3(x.x, 0.0, x.y); vec3 dx = vec3(1.0, 0.0, 0.0), dz = vec3(0.0, 0.0, 1.0);
  for(int i = 0; i < ${NW}; i++){
    if(i >= count) break;
    vec4 w = uW[i]; vec2 d = w.xy; float k = w.z, A = w.w;
    float th = k*dot(d, x) - uW2[i].x*uTime + uW2[i].y, c = cos(th), s = sin(th);
    float Q = uChop;
    p.xz -= d*Q*A*s; p.y += A*c;
    dx += vec3(-Q*A*k*d.x*d.x*c, -A*k*d.x*s, -Q*A*k*d.x*d.y*c);
    dz += vec3(-Q*A*k*d.x*d.y*c, -A*k*d.y*s, -Q*A*k*d.y*d.y*c);
  }
  nrm = normalize(cross(dz, dx)); jac = dx.x*dz.z - dx.z*dz.x;
  return p;
}`;
const OCEAN_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aG;
uniform mat4 uVP; uniform vec2 uCamXZ; uniform float uExtent;
${OCEAN_COMMON}
out vec3 vW; out vec2 vX; out float vJ;
void main(){
  // denser near the camera: grid -1..1 squared outward
  vec2 g = sign(aG)*aG*aG*uExtent + uCamXZ;
  vec3 n; float j;
  vec3 p = waves(g, n, j, ${NW});
  vW = p; vX = g; vJ = j;
  gl_Position = uVP*vec4(p, 1.0);
}`;
const OCEAN_FS = `#version 300 es
precision highp float;
in vec3 vW; in vec2 vX; in float vJ; out vec4 o;
uniform vec3 uCam, uSun, uDeep, uShallow, uSkyTop, uSkyHor, uSunC; uniform float uFoam, uFogD, uLook, uGlit;
${OCEAN_COMMON}
vec3 sky(vec3 r){ float y = max(r.y, 0.0); vec3 c = mix(uSkyHor, uSkyTop, pow(y, 0.5)); float s = max(dot(r, uSun), 0.0); c += uSunC*(pow(s, 600.0)*8.0 + pow(s, 12.0)*0.25); return c; }
float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)))*43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f); return mix(mix(hh(i), hh(i + vec2(1,0)), f.x), mix(hh(i + vec2(0,1)), hh(i + vec2(1,1)), f.x), f.y); }
void main(){
  vec3 n; float j;
  waves(vX, n, j, ${NW});
  // fine ripples
  vec2 q = vX*3.0 + uTime*0.6; n = normalize(n + vec3(vn(q) - 0.5, 0.0, vn(q + 11.0) - 0.5)*0.12);
  vec3 v = normalize(uCam - vW);
  float fr = 0.02 + 0.98*pow(1.0 - max(dot(n, v), 0.0), 5.0);
  vec3 r = reflect(-v, n); r.y = abs(r.y);
  vec3 refl = sky(r);
  float crest = clamp(vW.y*0.6 + 0.3, 0.0, 1.0);
  float sss = pow(max(dot(v, -uSun + vec3(0.0, 0.4, 0.0)), 0.0), 3.0)*crest;
  vec3 water = mix(uDeep, uShallow, crest*0.6) + uShallow*sss*0.8;
  vec3 c = mix(water, refl, fr);
  float spec = pow(max(dot(r, uSun), 0.0), 400.0);
  c += uSunC*spec*6.0*uGlit;
  // foam where the surface folds over (Jacobian < 1)
  float foam = smoothstep(0.75, 0.15, vJ)*uFoam;
  foam *= 0.6 + 0.4*vn(vX*4.0 + uTime*0.3);
  c = mix(c, vec3(0.92)*(0.5 + 0.5*max(uSun.y, 0.2)), clamp(foam, 0.0, 1.0));
  if(int(uLook + 0.5) == 4) c = vec3(dot(c, vec3(0.3, 0.55, 0.15)));
  float d = length(uCam - vW);
  c = mix(c, sky(normalize(vec3(-v.x, 0.02, -v.z))), 1.0 - exp(-d*uFogD));
  o = vec4(c, 1.0);
}`;
const SKY_FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform mat4 uInvVP; uniform vec3 uSun, uSkyTop, uSkyHor, uSunC; uniform float uLook, uTime, uClouds;
float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)))*43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f); return mix(mix(hh(i), hh(i + vec2(1,0)), f.x), mix(hh(i + vec2(0,1)), hh(i + vec2(1,1)), f.x), f.y); }
void main(){
  vec4 a = uInvVP*vec4(vUv*2.0 - 1.0, 1.0, 1.0); vec3 r = normalize(a.xyz/a.w);
  float y = max(r.y, 0.0);
  vec3 c = mix(uSkyHor, uSkyTop, pow(y, 0.5));
  float s = max(dot(r, uSun), 0.0); c += uSunC*(pow(s, 600.0)*8.0 + pow(s, 12.0)*0.25);
  vec2 cp = r.xz/(r.y + 0.08)*1.5 + uTime*0.02;
  float cl = smoothstep(0.45, 0.85, vn(cp)*0.6 + vn(cp*2.3)*0.3 + vn(cp*5.1)*0.1)*smoothstep(0.0, 0.2, r.y)*uClouds;
  c = mix(c, mix(uSkyHor, vec3(1.0), 0.5)*(0.6 + 0.4*uSunC.r), cl*0.7);
  if(int(uLook + 0.5) == 2) c += vec3(step(0.9985, hh(floor(r.xz/(r.y + 0.1)*300.0))))*smoothstep(0.1, 0.3, r.y);   // stars at night
  if(int(uLook + 0.5) == 4) c = vec3(dot(c, vec3(0.3, 0.55, 0.15)));
  o = vec4(c, 1.0);
}`;
const SEA_LOOKS = [
  { name: 'Day', deep: [0.0, 0.07, 0.14], shallow: [0.05, 0.35, 0.4], top: [0.18, 0.4, 0.75], hor: [0.75, 0.85, 0.95], sunC: [1, 0.95, 0.85], sunY: 0.5 },
  { name: 'Sunset', deep: [0.02, 0.03, 0.08], shallow: [0.2, 0.15, 0.2], top: [0.12, 0.13, 0.32], hor: [1.0, 0.55, 0.3], sunC: [1, 0.55, 0.25], sunY: 0.06 },
  { name: 'Night', deep: [0.0, 0.01, 0.03], shallow: [0.02, 0.06, 0.1], top: [0.0, 0.01, 0.04], hor: [0.05, 0.08, 0.15], sunC: [0.6, 0.7, 0.9], sunY: 0.25 },
  { name: 'Storm', deep: [0.02, 0.04, 0.05], shallow: [0.12, 0.2, 0.2], top: [0.2, 0.22, 0.25], hor: [0.45, 0.48, 0.5], sunC: [0.5, 0.5, 0.5], sunY: 0.4 },
  { name: 'Mono', deep: [0.02, 0.02, 0.02], shallow: [0.25, 0.25, 0.25], top: [0.3, 0.3, 0.3], hor: [0.85, 0.85, 0.85], sunC: [1, 1, 1], sunY: 0.3 },
  { name: 'Neon', deep: [0.0, 0.0, 0.02], shallow: [0.4, 0.0, 0.5], top: [0.02, 0.0, 0.06], hor: [0.9, 0.1, 0.6], sunC: [0.3, 0.9, 1.0], sunY: 0.08 },
];
class Ocean {
  constructor(gl) {
    this.gl = gl; this.t = 0; this.z = 0; this.kick = 0; this.kickN = -1;
    this.prog = new Program(gl, OCEAN_VS, OCEAN_FS, 'ocean'); this.sky = new Program(gl, FULLSCREEN_VS, SKY_FS, 'ocean-sky');
    const n = 320, verts = [], idx = [];
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) verts.push((i / n) * 2 - 1, (j / n) * 2 - 1);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i; idx.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1); }
    this.count = idx.length;
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
    this.vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(idx), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.seed = 7;
  }
  _waves(prm, a) {
    // a spread of directions around the wind, wavelengths from long swell to short chop, physical speeds (deep water)
    const W = new Float32Array(NW * 4), W2 = new Float32Array(NW * 2);
    const wind = ((prm.windDir ?? 20) * Math.PI) / 180, spread = prm.spread ?? 0.6, Lmax = 60 * (prm.scale ?? 1);
    const amp = (prm.height ?? 1) * (1 + (a.bass || 0) * 0.6 * (prm.react ?? 1)) * (1 + this.kick * 0.5);
    let r = 1; const rnd = () => { r = (r * 16807) % 2147483647; return r / 2147483647; };
    for (let i = 0; i < NW; i++) {
      const L = Lmax * Math.pow(0.8, i), k = (2 * Math.PI) / L, ang = wind + (rnd() - 0.5) * 2 * spread * (i < 3 ? 0.5 : 1.3);
      const A = (L / (2 * Math.PI)) * 0.075 * (prm.steep ?? 1) * amp / Math.sqrt(1 + i * 0.4);
      W.set([Math.cos(ang), Math.sin(ang), k, A], i * 4); W2.set([Math.sqrt(9.81 * k), rnd() * 6.283], i * 2);
    }
    return [W, W2];
  }
  step(prm, a, dt, time, quad, tgt, hsv = hsv0) {
    const gl = this.gl, w = tgt.w, h = tgt.h;
    const sp = prm.speed ?? 1; this.t += dt * sp;
    const kN = a.kickN ?? 0; if (kN !== this.kickN) { if (this.kickN >= 0) this.kick = (prm.kick ?? 0.5) * (prm.react ?? 1); this.kickN = kN; }
    this.kick *= Math.exp(-dt * 3);
    this.z += dt * sp * (prm.travel ?? 3);
    const look = SEA_LOOKS[Math.round(prm.look ?? 0)];
    const sunAz = ((prm.sunDir ?? 0) * Math.PI) / 180, sy = look.sunY + (prm.sunH ?? 0);
    const sun = [Math.sin(sunAz) * Math.cos(Math.asin(Math.min(0.95, sy))), sy, -Math.cos(sunAz) * Math.cos(Math.asin(Math.min(0.95, sy)))]; const sl = Math.hypot(...sun); sun.forEach((_, i) => { sun[i] /= sl; });
    const camH = (prm.camH ?? 6) + Math.sin(this.t * 0.4) * 0.3 * (prm.bob ?? 1);
    const pitch = ((prm.pitch ?? 6) * Math.PI) / 180, yaw = ((prm.yaw ?? 0) * Math.PI) / 180 + Math.sin(this.t * 0.07) * 0.1 * (prm.bob ?? 1);
    const cam = [Math.sin(yaw) * this.z * 0, camH, -this.z];
    const view = mul(rotX(pitch), mul(rotY(yaw), trans(-cam[0], -cam[1], -cam[2])));
    const proj = persp(((prm.fov ?? 55) * Math.PI) / 180, w / h, 0.3, 3000);
    const VP = mul(proj, view);
    const inv = invert(VP);
    tgt.bind(); gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    const s = this.sky.use(); gl.uniformMatrix4fv(s.u('uInvVP'), false, inv);
    s.f3('uSun', ...sun).f3('uSkyTop', ...look.top).f3('uSkyHor', ...look.hor).f3('uSunC', ...look.sunC).f1('uLook', prm.look ?? 0).f1('uTime', this.t).f1('uClouds', prm.clouds ?? 0.6);
    quad.draw();
    if (!this.db || this.dbW !== w || this.dbH !== h) { if (this.db) gl.deleteRenderbuffer(this.db); this.db = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, this.db); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); this.dbW = w; this.dbH = h; }
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.db);
    gl.clear(gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS);
    const [W, W2] = this._waves(prm, a);
    const p = this.prog.use();
    gl.uniformMatrix4fv(p.u('uVP'), false, VP);
    gl.uniform4fv(p.u('uW[0]') || p.u('uW'), W); gl.uniform2fv(p.u('uW2[0]') || p.u('uW2'), W2);
    p.f1('uTime', this.t).f1('uChop', prm.chop ?? 0.7).f2('uCamXZ', cam[0], cam[2]).f1('uExtent', 900).f3('uCam', ...cam).f3('uSun', ...sun)
      .f3('uDeep', ...look.deep).f3('uShallow', ...look.shallow).f3('uSkyTop', ...look.top).f3('uSkyHor', ...look.hor).f3('uSunC', ...look.sunC)
      .f1('uFoam', prm.foam ?? 1).f1('uFogD', 0.0015 * (prm.haze ?? 1)).f1('uLook', prm.look ?? 0).f1('uGlit', prm.glitter ?? 1);
    gl.bindVertexArray(this.vao); gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_INT, 0); gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, null);
  }
  dispose() { const gl = this.gl; this.prog.dispose(); this.sky.dispose(); gl.deleteBuffer(this.vb); gl.deleteBuffer(this.ib); gl.deleteVertexArray(this.vao); if (this.db) gl.deleteRenderbuffer(this.db); }
}
function invert(m) {
  const inv = new Array(16), [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
  const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
  const det = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
  inv[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det; inv[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det; inv[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det; inv[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  inv[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det; inv[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det; inv[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det; inv[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  inv[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det; inv[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det; inv[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det; inv[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  inv[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det; inv[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det; inv[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det; inv[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return inv;
}
export const OCEAN_ENGINE_GENERATOR = {
  id: 'e_ocean', name: 'Ocean (Gerstner waves, sky, foam)', particles: true,
  create: (gl) => new Ocean(gl),
  params: [
    OPT('look', 'Look', SEA_LOOKS.map((l) => l.name), 0), P('height', 'Wave height', 0, 3, 1), P('steep', 'Steepness', 0.2, 2, 1), P('chop', 'Choppiness', 0, 1.2, 0.7),
    P('scale', 'Wave length', 0.3, 3, 1), P('windDir', 'Wind direction (°)', -180, 180, 20), P('spread', 'Direction spread', 0, 1.5, 0.6),
    P('foam', 'Foam', 0, 2, 1), P('glitter', 'Sun glitter', 0, 3, 1), P('clouds', 'Clouds', 0, 1, 0.6), P('haze', 'Haze', 0, 4, 1),
    P('sunDir', 'Sun direction (°)', -180, 180, 0), P('sunH', 'Sun height (+/-)', -0.4, 0.5, 0),
    P('travel', 'Camera travel', 0, 20, 3), P('camH', 'Camera height', 1, 40, 6), P('pitch', 'Camera pitch (°)', -10, 60, 6), P('yaw', 'Camera turn (°)', -180, 180, 0),
    P('fov', 'Lens (°)', 20, 100, 55), P('bob', 'Camera sway', 0, 3, 1), P('kick', 'Swell on kick', 0, 2, 0.5),
    P('react', 'Music reaction', 0, 2, 1), P('speed', 'Speed', 0, 3, 1),
  ],
};
