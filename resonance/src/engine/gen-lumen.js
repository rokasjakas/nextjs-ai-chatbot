// Lit Equations: small scenes made of thin lines (poles, a knot, a saddle, a tunnel, a lattice ...). The only light is a point
// that travels through them, every line is as bright as I0/r² says; the formula of the scene stands in the corner.
import { Program, FULLSCREEN_VS, FBO, createTexture } from './gl.js';
import { Trigger } from './gen-sim.js';

const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0, extra = {}) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]), ...extra });
const SEC = (sec, list) => list.map((q) => ({ ...q, sec }));
const SND = ['Off', 'Bass', 'Mid', 'High', 'Level (all)', 'Kick hits', 'Graphic: pick on the spectrum…'];

const VS = `#version 300 es
precision highp float; precision highp int;
uniform highp int uScene; uniform int uSub; uniform float uT, uN, uSeed, uWid, uFoc, uK, uDraw, uShell; uniform vec2 uRes; uniform mat3 uR; uniform vec3 uCp;
out vec3 vP; out float vU, vL, vS, vHalf;
const float TAU = 6.2831853;
float h1(float n){ return fract(sin(n*127.1 + uSeed*3.7)*43758.5453); }
vec3 curve(float l, float u){
  float s = u*2.0 - 1.0, t = u*TAU;
  if(uScene == 0){ float k = floor(l*0.5), sd = mod(l, 2.0)*2.0 - 1.0; return vec3(sd*1.35 + (h1(l) - 0.5)*0.7, s*(1.05 + h1(l + 9.0)*0.5), -k*1.15); }
  if(uScene == 1){ float a = h1(l)*TAU, z = h1(l + 3.0)*2.0 - 1.0, R = 0.9 + 1.5*h1(l + 5.0); return vec3(sqrt(1.0 - z*z)*vec2(cos(a), sin(a)), z)*R*s*(0.35 + 0.65*uDraw); }
  if(uScene == 2){ float o = l*0.045; return 1.3*vec3(sin(3.0*t + o), sin(4.0*t + o*1.7), sin(5.0*t)); }
  if(uScene == 3){ float n = uN*0.5, c = mod(l, n)/(n - 1.0)*2.0 - 1.0; vec2 p = (l < n ? vec2(c, s) : vec2(s, c))*1.9; return vec3(p.x, uK*p.x*p.y*0.45, p.y); }
  if(uScene == 4){ float k = floor(l*0.25), e = mod(l, 4.0); vec2 q = e < 0.5 ? vec2(s, 1) : e < 1.5 ? vec2(1, -s) : e < 2.5 ? vec2(-s, -1) : vec2(-1, s); float a = uK*k*0.035; q *= vec2(1.25, 1.8); return vec3(mat2(cos(a), sin(a), -sin(a), cos(a))*q, -k*0.95); }
  if(uScene == 5){ float n = 15.0, x = mod(l, n), y = mod(floor(l/n), n), z = floor(l/n/n); return (vec3(x, y, z) - 7.0)*0.42 + vec3(0, s*0.006, 0); }
  if(uScene == 6){ float x = s*3.4, m = l + 1.0, y = 0.0; for(float k = 1.0; k < 40.0; k += 2.0){ if(k > m) break; y += sin(k*(x + uT*0.35))/k; } return vec3(x*0.75, y*0.95, 1.4 - l*0.11); }
  if(uScene == 7){ float n = uN - 1.0, R = 1.75; if(l > n - 0.5) return vec3(R*cos(t), R*sin(t), 0.0); float a = l/n*TAU, b = a + 3.14159*mix(0.55, 0.97, 0.5 + 0.5*cos(uK)); return mix(vec3(R*cos(a), R*sin(a), -0.35), vec3(R*cos(b), R*sin(b), 0.35), u); }
  if(uScene == 8){ float r = 0.62 + l/uN*1.75; vec3 p = vec3(r*cos(t), 0.0, r*sin(t)); return p; }
  if(uScene == 9){ float o = l/uN*TAU, q = 3.0, pp = 2.0, w = 0.24; float cr = 1.05 + 0.45*cos(q*t); vec3 c = vec3(cr*cos(pp*t), cr*sin(pp*t), 0.5*sin(q*t)); vec3 e1 = normalize(vec3(cos(pp*t), sin(pp*t), 0.0)); return c + w*(e1*cos(o + t*2.0) + vec3(0, 0, 1)*sin(o + t*2.0)); }
  float th = (l + 0.5)/uN*3.14159, m1 = 4.0; float r = 1.05 + 0.5*uK*sin(m1*t)*pow(sin(th), 2.0)*cos(th*3.0 + uT*0.6);              // 10
  return 1.15*r*vec3(sin(th)*cos(t), cos(th), sin(th)*sin(t)); }
// the picture near a heavy body: light from behind it is bent around it
vec3 bend(vec3 v){ if(uScene != 8) return v; float D = length(uCp); float back = -v.z - D; if(back < 0.0) return v; float b = length(v.xy), e = 0.62*back/(back + 0.9); float b2 = 0.5*(b + sqrt(b*b + 4.0*e*e*1.25)); v.xy *= b2/max(b, 1e-3); return v; }
void main(){
  float u0, u1, l; vec3 a, b;
  if(uSub == 0){ l = float(gl_InstanceID); vec3 r = vec3(h1(l*1.3), h1(l*1.7 + 2.0), h1(l*2.1 + 4.0)) - 0.5; float deep = uScene == 0 || uScene == 4 ? 9.0 : 5.0; r *= vec3(7.0, 6.0, deep*1.6); if(deep > 6.0) r.z -= deep*0.5; r += 0.12*sin(uT*0.4*vec3(1.0, 1.3, 0.8) + l); a = b = r; u0 = u1 = 0.5; b.y += 0.004; vL = -1.0; }
  else { int i = gl_InstanceID, ln = i/uSub; float k = float(i - ln*uSub), S = float(uSub); l = float(ln); u0 = k/S; u1 = (k + 1.0)/S; a = curve(l, u0); b = curve(l, u1); vL = l; }
  vec3 A = bend((a - uCp)*uR), B = bend((b - uCp)*uR); const float nz = -0.08;
  int v = gl_VertexID; float e = v == 1 || v == 2 || v == 4 ? 1.0 : 0.0, sd = v < 2 || v == 3 ? -1.0 : 1.0;                                 // two triangles
  gl_Position = vec4(9, 9, 0, 1); vP = vec3(0); vU = 0.0; vS = 0.0; vHalf = 1.0;
  if(A.z > nz && B.z > nz) return;
  if(A.z > nz){ float q = (nz - B.z)/(A.z - B.z); A = mix(B, A, q); a = mix(b, a, q); u0 = mix(u1, u0, q); } else if(B.z > nz){ float q = (nz - A.z)/(B.z - A.z); B = mix(A, B, q); b = mix(a, b, q); u1 = mix(u0, u1, q); }
  vec2 pa = A.xy/-A.z*uFoc*uRes.y*0.5, pb = B.xy/-B.z*uFoc*uRes.y*0.5; vec2 d = pb - pa; float L = length(d); d = L > 1e-4 ? d/L : vec2(0, 1);
  float dist = -mix(A.z, B.z, e), w = max(0.55, uWid*uRes.y/1080.0*(uSub == 0 || uScene == 5 ? 1.5 : 1.0)*clamp(2.6/dist, 0.55, 1.8)), H = w + 1.0;
  vec2 p = mix(pa, pb, e) + vec2(-d.y, d.x)*sd*H + d*(e*2.0 - 1.0)*(uSub == 0 || uScene == 5 ? H*0.7 : 0.3);
  vHalf = w; vS = sd*H; vP = mix(a, b, e); vU = mix(u0, u1, e); gl_Position = vec4(p/(uRes*0.5), 0.0, 1.0); }`;

const FS = `#version 300 es
precision highp float; in vec3 vP; in float vU, vL, vS, vHalf; out vec4 o;
uniform vec3 uLp, uLp2; uniform float uI, uAmb, uDash, uDraw, uSeed, uShell, uDust, uDens; uniform highp int uScene;
float h1(vec2 p){ vec3 q = fract(vec3(p.xyx)*0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }
void main(){
  float r2 = dot(vP - uLp, vP - uLp), s2 = dot(vP - uLp2, vP - uLp2), I = uI*(1.0/(r2 + 0.03) + (uScene == 0 ? 1.0/(s2 + 0.03) : 0.0))*0.55;
  if(vL < -0.5) I *= uDust*0.4;
  else {
    float n = h1(vec2(floor(vU*uDens), vL + uSeed)), f = fract(vU*uDens); n = mix(n, h1(vec2(floor(vU*uDens) + 1.0, vL + uSeed)), f); I += uAmb;
    I *= mix(1.0, smoothstep(0.32, 0.5, n), uDash*smoothstep(0.02, 0.9, r2)) ; if(uScene != 1 && uScene != 5) I *= smoothstep(uDraw + 0.02, uDraw, vU);
    if(uScene == 5){ float d = sqrt(r2) - uShell; I = uAmb*0.8 + uI*(0.25/(r2 + 0.15) + 1.5*exp(-d*d*30.0)/(0.6 + r2*0.35)); } }
  float k = smoothstep(vHalf + 0.7, vHalf - 0.6, abs(vS)); o = vec4(vec3(min(I, 6.0)*k), 1.0); }`;

const BLUR_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uTex; uniform vec2 uD;
void main(){ float s = 0.0, w = 0.0; for(int i = -9; i <= 9; i++){ float g = exp(-float(i*i)/32.0); s += min(texture(uTex, vUv + uD*float(i)).r, 5.0)*g; w += g; } o = vec4(s/w, 0, 0, 1); }`;

const OUT_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uTex, uB1, uB2, uTxt; uniform vec2 uRes, uTxtSz; uniform vec4 uTxtBox; uniform vec3 uS1, uS2, uHi, uLo; uniform float uBright, uBloom, uHalo, uGrain, uT, uTxtOn, uHole, uFog;
float h1(vec2 p){ vec3 q = fract(vec3(p.xyx)*0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f); return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y); }
float halo(vec3 s, vec2 p){ if(s.z <= 0.0) return 0.0; vec2 d = p - s.xy; float r = length(d), z = s.z; float mist = 0.75 + 0.5*vn(p*2.5 + uT*0.1);
  return z*(0.00011/(r*r + 0.00004) + 0.013/(r + 0.05)*uFog*mist*exp(-r*1.6) + 0.004*exp(-abs(d.y)*160.0)*exp(-abs(d.x)*3.0) + 0.0025*exp(-abs(d.x)*200.0)*exp(-abs(d.y)*2.5)); }
void main(){
  vec2 p = (vUv - 0.5)*vec2(uRes.x/uRes.y, 1.0)*2.0; float c = texture(uTex, vUv).r;
  float b = texture(uB1, vUv).r*0.55 + texture(uB2, vUv).r*0.8; float hl = (halo(uS1, p) + halo(uS2, p))*uHalo;
  if(uHole > 0.0) { float r = length(p); float k = smoothstep(uHole*0.97, uHole, r); c *= k; b *= mix(0.12, 1.0, k); hl *= mix(0.08, 1.0, smoothstep(uHole*0.9, uHole*1.05, r)); hl += 0.05*exp(-pow((r - uHole*1.05)*28.0, 2.0)); }
  c = 1.0 - exp(-(c + b*uBloom + hl)*uBright*1.5);
  c += (h1(gl_FragCoord.xy + fract(uT)*431.0) - 0.5)*(0.018 + 0.09*sqrt(max(c, 0.0)))*uGrain;
  if(uTxtOn > 0.01){ vec2 q = (vUv - uTxtBox.xy)/uTxtBox.zw; if(all(greaterThan(q, vec2(0))) && all(lessThan(q, vec2(1)))) c = max(c, texture(uTxt, vec2(q.x, 1.0 - q.y)).r*uTxtOn); }
  c = clamp(c, 0.0, 1.0); o = vec4(mix(uLo, uHi, smoothstep(0.05, 0.55, c))*mix(1.0, 1.0, c)*c + (1.0 - uHi)*smoothstep(0.85, 1.0, c)*c, 1.0); }`;

const f2 = (v) => (v < 0 ? '-' : '') + Math.abs(v).toFixed(2), sg = (v) => (v < 0 ? '-' : '+') + Math.abs(v).toFixed(2);
// lines, pieces of a line, dashes along it, formula, the number under it
const SCENES = [
  { n: 56, s: 1, d: 60, name: 'Poles', f: 'i = random(poles)', v: (g) => `p = (${sg(g.L[0])}, ${f2(-g.L[2])})` },
  { n: 9, s: 1, d: 150, name: 'Burst', f: 'I = I0/r**2', v: (g) => `I0 = ${f2(g.I)}` },
  { n: 3, s: 700, d: 900, name: 'Three sines', f: 'p = sin(3t), sin(4t), sin(5t)', v: (g) => `t = ${f2(g.u * 6.283)}` },
  { n: 84, s: 26, d: 170, name: 'Saddle', f: 'p = (a, k*a*b, b)', v: (g) => `k = ${f2(g.K)}` },
  { n: 240, s: 1, d: 130, name: 'Tunnel', f: 'I = I0/r**2', v: (g) => `z = ${f2(-g.L[2])}` },
  { n: 3375, s: 1, d: 1, name: 'Lattice', f: 'r = c*(t - tq)', v: (g) => `r = ${f2(g.shell)}` },
  { n: 30, s: 170, d: 330, name: 'Square wave', f: 'T(x) = sum(sin(k*x)/k)', v: (g) => 'k = 1 3 5 7 9 11 13'.slice(0, 5 + Math.floor((g.age * 6) % 15)) },
  { n: 91, s: 24, d: 170, name: 'Strings', f: 'r = R*cos(k/2)', v: (g) => `k = ${f2(Math.PI * (0.55 + 0.42 * (0.5 + 0.5 * Math.cos(g.K))))}` },
  { n: 34, s: 130, d: 420, name: 'Bent light', f: 'a = 4*G*M/(c**2*b)', v: (g) => `b = ${f2(Math.hypot(...g.L))}` },
  { n: 12, s: 360, d: 700, name: 'Knot', f: '(p, q) = (2, 3)', v: (g) => `t = ${f2(g.u * 6.283)}` },
  { n: 44, s: 90, d: 360, name: 'Harmonic', f: 'r = 1 + A*Y(l, m)', v: (g) => `A = ${f2(g.K * 0.5)}` },
];
const rnd = (a, b) => a + (b - a) * Math.random();

class Lumen {
  constructor(gl) {
    this.gl = gl; const mk = (v, f, n) => new Program(gl, v, f, 'lumen ' + n);
    this.pl = mk(VS, FS, 'lines'); this.pb = mk(FULLSCREEN_VS, BLUR_FS, 'blur'); this.po = mk(FULLSCREEN_VS, OUT_FS, 'out'); this.vao = gl.createVertexArray();
    this.cut = new Trigger(); this.jump = new Trigger(); this.t = 0; this.b1 = 0; this.b2 = 0; this.hit = 0; this.scene = -1;
    this.cv = document.createElement('canvas'); this.cv.width = 768; this.cv.height = 96; this.ctx = this.cv.getContext('2d'); this.txt = createTexture(gl, 768, 96); this.said = '';
  }
  next(prm) {
    const want = Math.round(prm.scene); let n = want - 1;
    if (want === 0) { do n = Math.floor(Math.random() * SCENES.length); while (n === this.scene); }
    this.scene = n; this.want = want; this.age = 0; this.seed = Math.random() * 50; this.az = rnd(-0.7, 0.7); this.el = rnd(-0.35, 0.5); this.rl = rnd(-0.25, 0.25); this.spin = Math.random() < 0.5 ? -1 : 1; this.pole = 6; this.tq = 0; this.u0 = Math.random();
  }
  step(prm, a, dt, time, quad, target, hsv) {
    const gl = this.gl, w = target.w, h = target.h, asp = w / h, rt = Math.min(dt, 0.1), D = rt * (prm.speed ?? 1) * prm.rate;
    const snd = (key) => { const i = Math.round(prm[key]); return i >= 6 ? prm[key + '_gfx'] || 0 : [0, a.bass || 0, a.mid || 0, a.high || 0, a.level || 0, Math.exp(-(a.kickT ?? 9) / 0.2)][i] || 0; };
    const ease = (v, to, up, dn) => v + (to - v) * Math.min(1, rt * (to > v ? up : dn));
    this.b1 = ease(this.b1, snd('band'), 28, 7); this.b2 = ease(this.b2, snd('band2'), 14, 4);
    if (this.cut.hit(Math.round(prm.change), a, rt, prm.interval) || this.scene < 0 || this.want !== Math.round(prm.scene)) this.next(prm);
    const kick = this.jump.hit(0, a, rt, 1); if (kick) { this.hit = 1; this.tq = this.age; }
    this.hit *= Math.exp(-rt * 6); this.t += D; this.age += D * (1 + this.b2 * prm.react2);
    const g = this.age, S = SCENES[this.scene], sc = this.scene, T = g * 0.5, L = [0, 0, 0], M = [0, 0, 99];
    let I = prm.power * (1 + this.b1 * prm.react * 1.6 + this.hit * prm.kick * 1.2) * Math.min(1, g / 0.12), K = 1, u = (this.u0 + g * 0.07) % 1, shell = 99, draw = Math.min(1.1, 0.25 + g * 1.6);
    const th = u * 6.283;
    let cam = [0, 0, 5.2], look = [this.az + this.spin * g * 0.13 * prm.orbit, this.el, this.rl * prm.lean + g * 0.03 * this.spin * prm.orbit], corridor = false;
    if (sc === 0) {
      if (kick || (g - (this.pj || 0)) > 0.45 || g < (this.pj || 0)) { this.pj = g; this.pole = Math.floor(rnd(0, 26)); }
      const l = this.pole, h1 = (n) => { const v = Math.sin(n * 127.1 + this.seed * 3.7) * 43758.5453; return v - Math.floor(v); }, x = (l % 2) * 2 - 1, y = 1.05 + h1(l + 9) * 0.5;
      L[0] = x * 1.35 + (h1(l) - 0.5) * 0.7; L[1] = y; L[2] = -Math.floor(l / 2) * 1.15; M[0] = L[0]; M[1] = -y; M[2] = L[2]; corridor = true;
    } else if (sc === 1) { I *= 1.1 + 0.5 * Math.sin(g * 5); } else if (sc === 2) { L[0] = 1.3 * Math.sin(3 * th); L[1] = 1.3 * Math.sin(4 * th); L[2] = 1.3 * Math.sin(5 * th); } else if (sc === 3) {
      K = 1.5 * Math.sin(T * 0.9 + 1.2); const x = 1.7 * Math.sin(T * 1.7), z = 1.7 * Math.cos(T * 1.25); L[0] = x; L[2] = z; L[1] = K * x * z * 0.45 + 0.12; look[1] = 0.35 + this.el * 0.5;
    } else if (sc === 4) { L[0] = 0.5 * Math.sin(T * 2.3); L[1] = 0.6 * Math.cos(T * 1.9); L[2] = 1 - ((g * 7) % 34); K = Math.sin(T * 0.6 + this.seed) * 1.2; I *= 2.2; corridor = true; } else if (sc === 5) {
      L[0] = 1.1 * Math.sin(T * 1.3); L[1] = 0.8 * Math.sin(T * 1.7 + 1); L[2] = 0.9 * Math.cos(T); shell = (g - this.tq) * 2.6; if (shell > 5) { this.tq = g; shell = 0; } cam[2] = 3.4;
    } else if (sc === 6) { const x = 3.1 * Math.sin(T * 1.4), l = 6; let y = 0; for (let k = 1; k <= l + 1; k += 2) y += Math.sin(k * (x + g * 0.35)) / k; L[0] = x * 0.75; L[1] = y * 0.95 + 0.1; L[2] = 1.4 - l * 0.11; look[1] = 0.45; I *= 0.8; } else if (sc === 7) {
      K = T * 0.8 + this.seed; const n = 0.55 + 0.42 * (0.5 + 0.5 * Math.cos(K)), q = 1.75 * Math.abs(Math.cos(Math.PI * n / 2)), b = g * 1.5; L[0] = q * Math.cos(b); L[1] = q * Math.sin(b); look[1] *= 1.3; I *= 0.55;
    } else if (sc === 8) { const b = g * 1.6, r = 0.95 + 0.3 * Math.sin(T); L[0] = r * Math.cos(b); L[2] = r * Math.sin(b); look[1] = 0.16 + 0.1 * Math.sin(T); cam[2] = 5; } else if (sc === 9) {
      const cr = 1.05 + 0.45 * Math.cos(3 * th); L[0] = cr * Math.cos(2 * th); L[1] = cr * Math.sin(2 * th); L[2] = 0.5 * Math.sin(3 * th);
    } else { K = 0.7 + 0.5 * Math.sin(T * 1.3) + this.b1 * prm.react * 0.4; L[0] = 1.5 * Math.cos(g); L[2] = 1.5 * Math.sin(g); L[1] = 0.8 * Math.sin(T * 1.6); }
    // the camera: around the thing, or in the middle of a corridor
    const foc = 1.75 * prm.zoom * Math.min(1, Math.max(0.62, asp * 1.05)); let R, C;
    if (corridor) { const yw = 0.16 * Math.sin(T * 0.7 + this.az * 5) * prm.orbit, pt = 0.09 * Math.sin(T * 0.9 + 1) * prm.orbit; look = [yw, pt, look[2] * 0.6]; }
    { const [y, p, r] = look, cy = Math.cos(y), sy = Math.sin(y), cp = Math.cos(p), sp = Math.sin(p), cr = Math.cos(r), sr = Math.sin(r);
      const X = [cy, 0, -sy], Z = [sy * cp, sp, cy * cp], Y = [-sy * sp, cp, -cy * sp], X2 = X.map((v, i) => v * cr + Y[i] * sr), Y2 = Y.map((v, i) => v * cr - X[i] * sr);
      R = [...X2, ...Y2, ...Z]; C = corridor ? [0.12 * Math.sin(T), 0.1 * Math.cos(T * 0.8), sc === 0 ? 3.6 : 3.2] : Z.map((v) => v * cam[2] * (1 - 0.03 * Math.min(4, g))); }
    const eye = (q) => { const d = q.map((v, i) => v - C[i]); return [0, 1, 2].map((k) => d[0] * R[k * 3] + d[1] * R[k * 3 + 1] + d[2] * R[k * 3 + 2]); };
    const spr = (q) => { const e = eye(q), z = -e[2]; return z < 0.05 || q[2] > 50 ? [0, 0, 0] : [e[0] / z * foc, e[1] / z * foc, Math.min(2.5, I * Math.min(1.4, 4.5 / z))]; };
    const bw = Math.max(8, Math.round(w / 4)), bh = Math.max(8, Math.round(h / 4)), F = 'rgba16f';
    this.lin ||= new FBO(gl, w, h, F); this.q1 ||= new FBO(gl, bw, bh, F); this.q2 ||= new FBO(gl, bw, bh, F); this.r1 ||= new FBO(gl, bw >> 2, bh >> 2, F); this.r2 ||= new FBO(gl, bw >> 2, bh >> 2, F);
    this.lin.resize(w, h); this.q1.resize(bw, bh); this.q2.resize(bw, bh); this.r1.resize(Math.max(2, bw >> 2), Math.max(2, bh >> 2)); this.r2.resize(Math.max(2, bw >> 2), Math.max(2, bh >> 2));
    this.lin.bind(); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE);
    const p = this.pl.use(); gl.uniformMatrix3fv(p.u('uR'), false, R);
    p.i1('uScene', sc).f1('uT', g).f1('uN', S.n).f1('uSeed', this.seed).f1('uWid', prm.width * 0.62).f1('uFoc', foc).f1('uK', K).f1('uDraw', draw).f1('uShell', shell).f2('uRes', w, h).f3('uCp', ...C).f3('uLp', ...L).f3('uLp2', ...M).f1('uI', I).f1('uAmb', prm.fill * 0.12).f1('uDash', prm.dash).f1('uDust', prm.dust).f1('uDens', S.d);
    gl.bindVertexArray(this.vao);
    p.i1('uSub', S.s); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, S.n * S.s);
    if (prm.dust > 0.01) { p.i1('uSub', 0); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, 900); }
    gl.bindVertexArray(null); gl.disable(gl.BLEND);
    const blur = (src, dst, x, y) => { dst.bind(); this.pb.use().tex('uTex', 0, src.tex).f2('uD', x, y); quad.draw(); };
    blur(this.lin, this.q2, 1.5 / w * 2, 0); blur(this.q2, this.q1, 0, 1 / bh); blur(this.q1, this.r2, 1 / bw * 2.2, 0); blur(this.r2, this.r1, 0, 2.2 / (bh / 4) * 0.5);
    // the formula
    if (prm.text > 0.01) {
      const s = S.f + '\n' + S.v({ L, I, K, u, shell, age: g });
      if (s !== this.said) { this.said = s; const x = this.ctx, [l1, l2] = s.split('\n'); x.fillStyle = '#000'; x.fillRect(0, 0, 768, 96); x.fillStyle = '#fff'; x.font = '34px Consolas, Menlo, "DejaVu Sans Mono", monospace'; x.fillText(l1, 4, 36); x.font = '26px Consolas, Menlo, "DejaVu Sans Mono", monospace'; x.fillText(l2, 4, 78);
        gl.bindTexture(gl.TEXTURE_2D, this.txt); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, this.cv); }
    }
    const th2 = 0.05 * prm.tsize, tw = th2 * 8 / asp, my = asp < 1 ? 0.12 : 0.06, mx = asp < 1 ? 0.07 : 0.04;
    target.bind();
    this.po.use().tex('uTex', 0, this.lin.tex).tex('uB1', 1, this.q1.tex).tex('uB2', 2, this.r1.tex).tex('uTxt', 3, this.txt).f2('uRes', w, h).f4('uTxtBox', mx, 1 - my - th2, tw, th2).f3('uS1', ...spr(L)).f3('uS2', ...spr(M)).f3('uHi', ...hsv(prm.hue, prm.sat, 1)).f3('uLo', ...hsv(prm.hue2, prm.sat2, 1))
      .f1('uBright', prm.bright).f1('uBloom', prm.bloom).f1('uHalo', prm.halo).f1('uFog', prm.fog).f1('uGrain', prm.grain).f1('uT', time).f1('uTxtOn', prm.text).f1('uHole', sc === 8 ? 0.62 / cam[2] * foc * 1.02 : 0); quad.draw();
  }
  dispose() { for (const p of [this.pl, this.pb, this.po]) p.dispose(); for (const f of [this.lin, this.q1, this.q2, this.r1, this.r2]) f?.dispose(); this.gl.deleteTexture(this.txt); this.gl.deleteVertexArray(this.vao); }
}

export const LUMEN_GENERATOR = {
  id: 'lumen', name: 'Lit Equations (light and lines)', particles: true, onBlack: true,
  create: (gl) => new Lumen(gl),
  params: [
    ...SEC('Scenes', [
      OPT('scene', 'Scene', ['All, one after another', ...SCENES.map((s) => s.name)], 0), OPT('change', 'Next scene', ['On every kick', 'Every beat', 'Every 2 beats', 'Every 4 beats', 'On a drop', 'By timer', 'Never'], 3), P('interval', 'Timer (s)', 0.3, 20, 2), P('rate', 'Speed', 0, 4, 1),
    ]),
    ...SEC('Sound', [
      OPT('band', 'Light flares with', SND, 1), P('react', 'How much it flares', 0, 3, 1), P('kick', 'Kick flash', 0, 3, 1), OPT('band2', 'Moves faster with', SND, 4), P('react2', 'How much faster', 0, 3, 0.6),
    ]),
    ...SEC('Light', [
      P('power', 'Light power', 0.1, 5, 1.2), P('fill', 'Lines in the dark', 0, 2, 0.35), P('halo', 'Glow of the point', 0, 3, 1), P('fog', 'Fog', 0, 3, 1), P('bloom', 'Glow of the lines', 0, 3, 0.8), P('dust', 'Dust', 0, 3, 1),
    ]),
    ...SEC('Lines', [P('width', 'Line width', 0.4, 6, 1), P('dash', 'Broken lines', 0, 1, 0.6)]),
    ...SEC('Camera', [P('zoom', 'Zoom', 0.4, 3, 1), P('orbit', 'Goes round', 0, 4, 1), P('lean', 'Leaning', 0, 2, 1)]),
    ...SEC('Look', [
      P('text', 'Formula', 0, 1, 0.9), P('tsize', 'Formula size', 0.4, 3, 1), P('hue', 'Light hue', 0, 1, 0.6), P('sat', 'Light colour', 0, 1, 0), P('hue2', 'Glow hue', 0, 1, 0.6), P('sat2', 'Glow colour', 0, 1, 0), P('bright', 'Brightness', 0.2, 3, 1), P('grain', 'Film grain', 0, 2, 0.6),
    ]),
  ],
};
