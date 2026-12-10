// Hand of Light: a real 3D hand + forearm (assets/hand.bin, from a 3D scan, see credit in the file header) with a
// digital rig (forearm, wrist, 3 bones per finger, thumb with its metacarpal = 17 bones, smooth skin weights).
// Motions drive the fingers / wrist / arm (amplitude, speed and smoothness are parameters: every joint follows its
// target through a damped spring). Light particles are born on the skinned hand surface (fingertips, palm) and are
// carried by a curl-noise flow; particles from the same spot are drawn as connected threads, so the smoke forms
// fine fibres and sheets that curl up from the hand. The hand itself is lit from inside the palm.
import { Program, FULLSCREEN_VS } from './gl.js';
import { MODEL_NAMES } from './models3d.js';

const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0, extra = {}) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]), ...extra });

export const HAND_MOTIONS = ['Still', 'Alive (subtle)', 'Finger wave', 'Open / close', 'Spell cast', 'Claw', 'Counting', 'Piano fingers', 'Clench on kick', 'Wrist turn', 'Spread on beat'];
const NB = 17;                 // bones
const SW = 512, SH = 512;      // particle state: 262144 particles
const PER = 64;                // particles per emitter (one thread)
const NE = (SW * SH) / PER;    // 4096 emitters
const FINGERS = ['index', 'middle', 'ring', 'pinky'];

// ---------------------------------------------------------------- small math (column-major 4x4)
const ident = () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
function mul(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
    o[c * 4 + r] = s;
  }
  return o;
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const neg = (a) => [-a[0], -a[1], -a[2]];
// rotation about a unit axis (degrees) as a 4x4
function rotAxis(ax, deg) {
  const t = deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t), k = 1 - c, [x, y, z] = ax;
  return new Float32Array([
    c + x * x * k, y * x * k + z * s, z * x * k - y * s, 0,
    x * y * k - z * s, c + y * y * k, z * y * k + x * s, 0,
    x * z * k + y * s, y * z * k - x * s, c + z * z * k, 0,
    0, 0, 0, 1]);
}
const rotVec = (ax, deg, v) => { const m = rotAxis(ax, deg); return [m[0] * v[0] + m[4] * v[1] + m[8] * v[2], m[1] * v[0] + m[5] * v[1] + m[9] * v[2], m[2] * v[0] + m[6] * v[1] + m[10] * v[2]]; };
const trans = (x, y, z) => { const m = ident(); m[12] = x; m[13] = y; m[14] = z; return m; };
// rotation R about pivot p: T(p) R T(-p)
const about = (p, R) => mul(trans(p[0], p[1], p[2]), mul(R, trans(-p[0], -p[1], -p[2])));
const xf = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
const xfd = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2], m[1] * p[0] + m[5] * p[1] + m[9] * p[2], m[2] * p[0] + m[6] * p[1] + m[10] * p[2]];
function perspective(tanHalf, aspect, n, f) {
  const m = new Float32Array(16);
  m[0] = 1 / (tanHalf * aspect); m[5] = 1 / tanHalf; m[10] = (f + n) / (n - f); m[11] = -1; m[14] = 2 * f * n / (n - f);
  return m;
}
const h1 = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
// smooth 1D value noise (-1..1) for organic finger motion
const vnoise = (x) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return (h1(i) * (1 - u) + h1(i + 1) * u) * 2 - 1; };

// ---------------------------------------------------------------- asset
let ASSET_P = null;
function loadAsset() {
  ASSET_P ||= fetch(new URL('../assets/hand.bin', import.meta.url)).then((r) => { if (!r.ok) throw new Error('hand.bin missing'); return r.arrayBuffer(); }).then((buf) => {
    const hl = new DataView(buf).getUint32(0, true);
    const hdr = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
    let o = 4 + hl;
    const n = hdr.verts;
    const pos = new Int16Array(buf, o, n * 3); o += n * 6; o += (n * 6) % 4 ? 2 : 0;
    const nrm = new Int8Array(buf, o, n * 4); o += n * 4;
    const bw = new Uint8Array(buf, o, n * 4); o += n * 4;
    const idx = hdr.u32 ? new Uint32Array(buf, o, hdr.tris * 3) : new Uint16Array(buf, o, hdr.tris * 3);
    return { hdr, pos, nrm, bw, idx };
  });
  return ASSET_P;
}

export { loadAsset as loadHandAsset };

// ---------------------------------------------------------------- shaders
const NOISE = `
vec3 mod289(vec3 x){ return x - floor(x*(1.0/289.0))*289.0; }
vec4 mod289(vec4 x){ return x - floor(x*(1.0/289.0))*289.0; }
vec4 permute(vec4 x){ return mod289(((x*34.0) + 10.0)*x); }
vec4 taylorInvSqrt(vec4 r){ return 1.79284291400159 - 0.85373472095314*r; }
// 3D simplex noise with its analytic gradient
float snoise(vec3 v, out vec3 gradient){
  const vec2 C = vec2(1.0/6.0, 1.0/3.0); const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy)); vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz); vec3 l = 1.0 - g; vec3 i1 = min(g.xyz, l.zxy); vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx; vec3 x2 = x0 - i2 + C.yyy; vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857; vec3 ns = n_*D.wyz - D.xzx;
  vec4 j = p - 49.0*floor(p*ns.z*ns.z);
  vec4 x_ = floor(j*ns.z); vec4 y_ = floor(j - 7.0*x_);
  vec4 x = x_*ns.x + ns.yyyy; vec4 y = y_*ns.x + ns.yyyy; vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy); vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0)*2.0 + 1.0; vec4 s1 = floor(b1)*2.0 + 1.0; vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw*sh.xxyy; vec4 a1 = b1.xzyw + s1.xzyw*sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x); vec3 p1 = vec3(a0.zw, h.y); vec3 p2 = vec3(a1.xy, h.z); vec3 p3 = vec3(a1.zw, h.w);
  vec4 nr = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2,p2), dot(p3,p3)));
  p0 *= nr.x; p1 *= nr.y; p2 *= nr.z; p3 *= nr.w;
  vec4 m = max(0.5 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
  vec4 m2 = m*m; vec4 m4 = m2*m2;
  vec4 pdotx = vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3));
  vec4 temp = m2*m*pdotx;
  gradient = -8.0*(temp.x*x0 + temp.y*x1 + temp.z*x2 + temp.w*x3);
  gradient += m4.x*p0 + m4.y*p1 + m4.z*p2 + m4.w*p3;
  gradient *= 105.0;
  return 105.0*dot(m4, pdotx);
}
// divergence-free flow: the curl of three noise potentials
vec3 curlN(vec3 q){
  vec3 g1, g2, g3;
  snoise(q, g1); snoise(q + vec3(31.4, -17.7, 9.2), g2); snoise(q + vec3(-11.3, 43.1, -27.9), g3);
  return vec3(g3.y - g2.z, g1.z - g3.x, g2.x - g1.y);
}`;

const SIM_FS = `#version 300 es
precision highp float;
layout(location=0) out vec4 oPos;
layout(location=1) out vec4 oVel;
uniform sampler2D uPos, uVel, uEA, uEB;
uniform mat4 uB[${NB}];
uniform float uT, uDt, uLife, uRise, uTurb, uSwirl, uEmit, uKick, uBass, uInit, uOn;
uniform vec3 uCtr;
float h1(float n){ return fract(sin(n*127.1 + 311.7)*43758.5453); }
vec3 h3(float n){ return vec3(h1(n), h1(n + 17.31), h1(n + 41.7)); }
${NOISE}
// smoke: it rises, calm where it leaves the hand and more and more turbulent higher up; the noise field scrolls
// up with the smoke so the curls travel with it instead of standing still
vec3 flow(vec3 p){
  float hgt = clamp((p.y - uCtr.y + 40.0)/160.0, 0.0, 1.6);
  vec3 q = p/(75.0*uSwirl) + vec3(0.0, -uT*0.33*uRise, uT*0.06);
  vec3 c = curlN(q) + 0.3*curlN(q*2.3 + 7.3);
  vec3 out1 = p - uCtr; out1.y = 0.0;
  return c*uTurb*(4.0 + 13.0*hgt)*(1.0 + 0.7*uBass + 1.5*uKick) + vec3(0.0, uRise*(34.0 + 22.0*hgt), 0.0) + normalize(out1 + 1e-3)*5.0*hgt;
}
void main(){
  ivec2 c = ivec2(gl_FragCoord.xy);
  int i = c.y*${SW} + c.x; int e = i/${PER}; int j = i - e*${PER};
  vec4 P = texelFetch(uPos, c, 0), V = texelFetch(uVel, c, 0);
  float he = h1(float(e)*1.731 + 0.3);
  float life = uLife*(0.6 + 0.8*he);
  float ph = fract(uT/life + float(j)/${PER}.0 + he*7.0);
  if(uInit > 0.5 || ph < P.w){
    ivec2 ec = ivec2(e % 64, e/64);
    vec4 A = texelFetch(uEA, ec, 0), B = texelFetch(uEB, ec, 0);
    int b0 = int(mod(A.w, 32.0) + 0.5), b1 = int(floor(A.w/32.0 + 0.01));
    vec4 rp = vec4(A.xyz, 1.0);
    vec3 p = mix(uB[b1]*rp, uB[b0]*rp, B.w).xyz;
    vec3 n = normalize(mix(mat3(uB[b1])*B.xyz, mat3(uB[b0])*B.xyz, B.w));
    vec3 r = h3(float(i)*0.37 + floor(uT*17.0)) - 0.5;
    p += n*0.6 + r*1.4;
    vec3 v = n*uEmit*(10.0 + 90.0*uKick) + vec3(0.0, uRise*20.0, 0.0);
    // still: particles stay hidden (not born) when emission is off
    oPos = vec4(p, uInit > 0.5 ? ph : ph); oVel = vec4(v, uOn); return;
  }
  vec3 p = P.xyz, v = V.xyz;
  vec3 u = flow(p);
  v = mix(v, u, 1.0 - exp(-uDt*2.2));
  p += v*uDt;
  oPos = vec4(p, ph); oVel = vec4(v, V.w);
}`;

// particles: threads (lines between the consecutive particles of one emitter) or dust (points)
const PART_VS = `#version 300 es
precision highp float;
uniform sampler2D uPos, uVel;
uniform mat4 uVP;
uniform float uMode, uPt;
out float vA; out float vAge;
vec4 fetchP(int i, out float on){ ivec2 c = ivec2(i % ${SW}, i/${SW}); on = texelFetch(uVel, c, 0).w; return texelFetch(uPos, c, 0); }
float fade(float ph){ return smoothstep(0.0, 0.04, ph)*pow(1.0 - ph, 1.4); }
void main(){
  int e, j; float cut = 1.0, on;
  if(uMode < 0.5){
    int s = gl_VertexID/2, end = gl_VertexID - s*2;
    e = s/${PER - 1}; int j0 = s - e*${PER - 1};
    float o0, o1;
    vec4 A = fetchP(e*${PER} + j0, o0), B = fetchP(e*${PER} + j0 + 1, o1);
    // the oldest and the newest particle of a thread are not neighbours; long jumps are not threads either
    if(B.w < A.w || distance(A.xyz, B.xyz) > 22.0 || o0 < 0.5 || o1 < 0.5) cut = 0.0;
    vec4 Q = end == 0 ? A : B;
    gl_Position = uVP*vec4(Q.xyz, 1.0);
    vA = min(fade(A.w), fade(B.w))*cut; vAge = Q.w;
  } else {
    int i = gl_VertexID; e = i/${PER}; j = i - e*${PER};
    vec4 Q = fetchP(i, on);
    gl_Position = uVP*vec4(Q.xyz, 1.0);
    gl_PointSize = uPt;
    vA = fade(Q.w)*step(0.5, on); vAge = Q.w;
  }
}`;
const PART_FS = `#version 300 es
precision highp float;
in float vA; in float vAge;
out vec4 fragColor;
uniform vec3 uCol; uniform float uBright;
void main(){
  if(vA <= 0.001) discard;
  vec3 c = mix(vec3(1.0), uCol, smoothstep(0.0, 0.35, vAge));   // white-hot where it leaves the hand
  fragColor = vec4(c*vA*uBright, 0.0);
}`;

const HAND_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aNrm;
layout(location=2) in vec4 aBW;
uniform mat4 uB[${NB}];
uniform mat4 uVP;
out vec3 vP; out vec3 vN; out float vY;
void main(){
  int b0 = int(aBW.x + 0.5), b1 = int(aBW.y + 0.5); float w = aBW.z/255.0;
  vec4 rp = vec4(aPos*0.1, 1.0);
  vec4 p = mix(uB[b1]*rp, uB[b0]*rp, w);
  vN = normalize(mix(mat3(uB[b1])*aNrm.xyz, mat3(uB[b0])*aNrm.xyz, w));
  vP = p.xyz; vY = rp.y;
  gl_Position = uVP*p;
}`;
const HAND_FS = `#version 300 es
precision highp float;
in vec3 vP; in vec3 vN; in float vY;
out vec4 fragColor;
uniform vec3 uLight, uPalm, uCam, uRimCol, uSkin, uGlowCol;
uniform float uGlow, uLook, uKey;
void main(){
  vec3 n = normalize(vN);
  vec3 vdir = normalize(uCam - vP);
  if(dot(n, vdir) < 0.0) n = -n;
  vec3 skin = uSkin;
  vec3 l = uLight - vP; float d = length(l); l /= d;
  float wrap = max((dot(n, l) + 0.35)/1.35, 0.0);
  float att = uGlow*2600.0/(d*d + 900.0);
  vec3 c = skin*att*wrap*0.6;
  // the palm itself glows
  float hp = distance(vP, uPalm);
  c += uGlowCol*uGlow*0.9*exp(-hp*hp/(2.0*13.0*13.0));
  float fres = pow(1.0 - max(dot(n, vdir), 0.0), 3.0);
  if(uLook > 0.5 && uLook < 1.5) c += uRimCol*fres*0.9;                      // rim light
  if(uLook > 1.5) c += skin*(0.05 + 0.5*max(dot(n, normalize(vec3(0.2, 0.5, -0.8))), 0.0))*uKey + skin*fres*0.15;   // lit hand
  c += skin*0.012;
  c *= smoothstep(-200.0, 10.0, vY)*0.9 + 0.1;                           // the arm fades into the dark
  fragColor = vec4(c, 1.0);
}`;

const BLUR_FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 fragColor;
uniform sampler2D uTex; uniform vec2 uDir;
void main(){
  vec3 s = texture(uTex, vUv).rgb*0.227;
  s += (texture(uTex, vUv + uDir*1.385).rgb + texture(uTex, vUv - uDir*1.385).rgb)*0.316;
  s += (texture(uTex, vUv + uDir*3.231).rgb + texture(uTex, vUv - uDir*3.231).rgb)*0.070;
  fragColor = vec4(s, 1.0);
}`;
const TONE_FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 fragColor;
uniform sampler2D uAcc, uBloom; uniform float uBloomK, uExp;
void main(){
  vec3 x = (texture(uAcc, vUv).rgb + texture(uBloom, vUv).rgb*uBloomK)*uExp;
  vec3 c = 1.0 - exp(-x);
  float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233)))*43758.5453);
  fragColor = vec4(c + (n - 0.5)/255.0, 1.0);
}`;

// ---------------------------------------------------------------- the generator
export class HandOfLight {
  constructor(gl) {
    this.gl = gl;
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('Hand of Light needs float render targets (EXT_color_buffer_float)');
    this.sim = new Program(gl, FULLSCREEN_VS, SIM_FS, 'hand-sim');
    this.part = new Program(gl, PART_VS, PART_FS, 'hand-part');
    this.handP = new Program(gl, HAND_VS, HAND_FS, 'hand-mesh');
    this.blur = new Program(gl, FULLSCREEN_VS, BLUR_FS, 'hand-blur');
    this.tone = new Program(gl, FULLSCREEN_VS, TONE_FS, 'hand-tone');
    this.state = [this._state(), this._state()];
    this.cur = 0; this.init = true;
    this.emitTex = {};
    this.vaoEmpty = gl.createVertexArray();
    this.T = 0; this.mt = 0; this.yawSpin = 0;
    this.sv = null; this.svv = null;
    this.ready = false; this.error = null;
    this.modelIdx = 6;
    loadAsset().then((a) => { this._setup(a); this.ready = true; }).catch((e) => { this.error = e.message; });
  }

  // another model in place of the hand: one rigid piece on the wrist bone (it keeps the wrist / arm motion),
  // filling the frame where the hand is, facing the camera; the particles rise from all of its surface
  _standIn(mi) {
    return Promise.all([loadAsset(), import('./models3d.js').then((M) => M.loadModel(mi))]).then(([h, m]) => {
      const n = m.V.length / 3, pos = new Int16Array(n * 3), nrm = new Int8Array(n * 4), bw = new Uint8Array(n * 4);
      const S = 800, C = [0, 950, -80];                  // 0.1 mm units: 16 cm tall, centred where the hand is
      for (let i = 0; i < n; i++) {
        pos[i * 3] = Math.round(C[0] - m.V[i * 3] * S); pos[i * 3 + 1] = Math.round(C[1] + m.V[i * 3 + 1] * S); pos[i * 3 + 2] = Math.round(C[2] - m.V[i * 3 + 2] * S);
        nrm[i * 4] = Math.round(-m.N[i * 3] * 127); nrm[i * 4 + 1] = Math.round(m.N[i * 3 + 1] * 127); nrm[i * 4 + 2] = Math.round(-m.N[i * 3 + 2] * 127);
        bw[i * 4] = 1; bw[i * 4 + 1] = 1; bw[i * 4 + 2] = 255;
      }
      // keep the winding outward after the mirror (x and z flipped = a 180 degree turn, no mirror)
      return { hdr: { ...h.hdr, verts: n, tris: m.F.length / 3, u32: true }, pos, nrm, bw, idx: m.F, standIn: true };
    });
  }
  _freeMesh() {
    const gl = this.gl;
    for (const k in this.emitTex) { gl.deleteTexture(this.emitTex[k].a); gl.deleteTexture(this.emitTex[k].b); }
    this.emitTex = {};
    if (this.vao) gl.deleteVertexArray(this.vao);
    for (const b of this.bufs || []) gl.deleteBuffer(b);
    this.vao = null; this.bufs = [];
  }

  _ftex(w, h, data = null, internal = null) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal || gl.RGBA32F, w, h, 0, gl.RGBA, internal === gl.RGBA16F ? gl.HALF_FLOAT : gl.FLOAT, data);
    const f = internal === gl.RGBA16F ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  _state() {
    const gl = this.gl, pos = this._ftex(SW, SH), vel = this._ftex(SW, SH), fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pos, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, vel, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { pos, vel, fb };
  }

  _setup(a) {
    const gl = this.gl, { hdr, pos, nrm, bw, idx } = a;
    this.asset = a;
    const J = {}; for (const k in hdr.joints) J[k] = hdr.joints[k];
    this.J = J;
    // GPU mesh
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
    this.bufs = [];
    const attr = (loc, data, size, type, normalized) => {
      const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, type, normalized, 0, 0); this.bufs.push(b);
    };
    attr(0, pos, 3, gl.SHORT, false);
    attr(1, nrm, 4, gl.BYTE, true);
    attr(2, bw, 4, gl.UNSIGNED_BYTE, false);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW); this.bufs.push(ib);
    this.idxType = hdr.u32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT; this.nIdx = idx.length;
    gl.bindVertexArray(null);
    // rig: bones (parent, pivot) and their rest-frame joint axes
    const PALM_N = [0, 0, -1];               // the palm faces -z in the model
    this.palmN = PALM_N;
    const f = (name, i) => J[name + i];
    const bones = [{ parent: -1, pivot: J.root }, { parent: 0, pivot: J.wrist }];
    const chain = (name) => { for (let i = 0; i < 3; i++) bones.push({ parent: i ? bones.length - 1 : 1, pivot: f(name, i), along: norm(sub(f(name, i + 1), f(name, i))) }); };
    chain('thumb'); for (const n of FINGERS) chain(n);
    bones.forEach((b, bi) => {
      if (!b.along) return;
      // flex axis: the tip moves toward the palm side (the thumb: across the palm, toward the little finger);
      // spread axis: + moves the tip toward +x (the thumb side)
      const toward = bi >= 2 && bi <= 4 ? norm([-1, 0, PALM_N[2] * 0.9]) : PALM_N;
      let side = norm(cross(b.along, toward));
      if (dot(rotVec(side, 10, b.along), toward) < dot(b.along, toward)) side = neg(side);
      let spr = PALM_N;
      if (rotVec(spr, 10, b.along)[0] < b.along[0]) spr = neg(spr);
      b.flex = side; b.spread = spr;
    });
    const arm = norm(sub(J.wrist, J.root));
    const handDir = norm(sub(J.middle0, J.wrist));
    let wflex = norm(cross(handDir, PALM_N));
    if (dot(rotVec(wflex, 10, handDir), PALM_N) < dot(handDir, PALM_N)) wflex = neg(wflex);
    let wdev = PALM_N; if (rotVec(wdev, 10, handDir)[0] < handDir[0]) wdev = neg(wdev);
    this.axes = { arm, wflex, wdev };
    this.bones = bones;
    // palm centre on the palm surface (glow + light) and the hand centre
    let best = 1e9, bi = 0;
    for (let i = 0; i < hdr.verts; i++) {
      const x = pos[i * 3] * 0.1, y = pos[i * 3 + 1] * 0.1, z = pos[i * 3 + 2] * 0.1;
      const d = (x - 4) ** 2 + (y - 78) ** 2 + z * 0.6;          // lowest z = the palm side
      if (d < best) { best = d; bi = i; }
    }
    this.palmRest = [pos[bi * 3] * 0.1, pos[bi * 3 + 1] * 0.1, pos[bi * 3 + 2] * 0.1];
  }

  // emitter points on the surface for one "particles from" choice: area-weighted, biased to fingertips / palm
  _emitters(mode) {
    if (this.emitTex[mode]) return this.emitTex[mode];
    const { pos, nrm, bw, idx } = this.asset;
    const nT = idx.length / 3, cum = new Float64Array(nT);
    let acc = 0;
    const pr = this.palmRest;
    const wOf = (v) => {
      const b = bw[v * 4], y = pos[v * 3 + 1] * 0.1, nz = nrm[v * 4 + 2] / 127;
      const x = pos[v * 3] * 0.1, z = pos[v * 3 + 2] * 0.1;
      const tip = b === 4 || b === 7 || b === 10 || b === 13 || b === 16, mid = b === 3 || b === 6 || b === 9 || b === 12 || b === 15;
      const palmSide = nz < -0.25, dp = Math.hypot(x - pr[0], y - pr[1], z - pr[2]);
      if (this.asset.standIn) return 1;                                   // another model: all of it
      if (mode === 3) return y > -150 ? 1 : 0.1;                          // whole hand
      if (mode === 1) return tip ? 1 : mid ? 0.08 : 0;                    // fingertips
      if (mode === 2) return b === 1 && palmSide ? Math.exp(-dp * dp / (2 * 32 * 32)) : 0;   // palm
      // fingertips + palm (default)
      if (tip) return 4; if (mid) return 1.4;
      if (b >= 2) return 0.6;
      if (b === 1) return palmSide ? 0.4 + 5 * Math.exp(-dp * dp / (2 * 26 * 26)) : 0.15;
      return 0.01;
    };
    for (let t = 0; t < nT; t++) {
      const a = idx[t * 3], b = idx[t * 3 + 1], c = idx[t * 3 + 2];
      const A = [pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2]], B = [pos[b * 3], pos[b * 3 + 1], pos[b * 3 + 2]], C = [pos[c * 3], pos[c * 3 + 1], pos[c * 3 + 2]];
      const ar = Math.hypot(...cross(sub(B, A), sub(C, A))) * 0.005;   // (0.1 mm units)^2 -> mm^2 / 2
      acc += ar * (wOf(a) + wOf(b) + wOf(c)) / 3; cum[t] = acc;
    }
    const EA = new Float32Array(NE * 4), EB = new Float32Array(NE * 4);
    let seed = 12345 + mode * 999;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    // emitters come in bundles around a few hundred spots: the threads of one bundle stay together and form a
    // strand / sheet, with dark gaps between the bundles (like real smoke) instead of an even haze
    const NC = 420;
    for (let e = 0; e < NE; e++) {
      if (e >= NC) {
        const k = Math.floor(rnd() * NC), j = (rnd() - 0.5) * 3.2, l = (rnd() - 0.5) * 3.2, m = (rnd() - 0.5) * 3.2;
        EA.set([EA[k * 4] + j, EA[k * 4 + 1] + l, EA[k * 4 + 2] + m, EA[k * 4 + 3]], e * 4);
        EB.set(EB.subarray(k * 4, k * 4 + 4), e * 4);
        continue;
      }
      const r = rnd() * acc;
      let lo = 0, hi = nT - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < r) lo = m + 1; else hi = m; }
      const t = lo, vs = [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]];
      let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
      const ws = [1 - u - v, u, v];
      const p = [0, 0, 0], n = [0, 0, 0];
      for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) { p[c] += pos[vs[k] * 3 + c] * 0.1 * ws[k]; n[c] += nrm[vs[k] * 4 + c] / 127 * ws[k]; }
      // the skin of the vertex with the largest share
      const vk = vs[ws.indexOf(Math.max(...ws))];
      const nn = norm(n);
      EA.set([p[0], p[1], p[2], bw[vk * 4] + bw[vk * 4 + 1] * 32], e * 4);
      EB.set([nn[0], nn[1], nn[2], bw[vk * 4 + 2] / 255], e * 4);
    }
    const tx = { a: this._ftex(64, 64, EA), b: this._ftex(64, 64, EB) };
    this.emitTex[mode] = tx;
    return tx;
  }

  // ------------------------------------------------ motion: pose targets (degrees)
  // pose vector: 4 fingers x [mcp, pip, dip, spread] (0..15), thumb [cmc flex, cmc abd, mcp, ip] (16..19),
  // wrist [flex, deviation] (20, 21), arm [twist, sway x, sway z] (22..24)
  _target(prm, a, t, mo, A) {
    const v = new Array(25).fill(0);
    const spreadSign = [1, 0.2, -0.6, -1];
    // a relaxed open hand: fingers slightly curled, a little spread
    for (let i = 0; i < 4; i++) { v[i * 4] = 6 + i * 2; v[i * 4 + 1] = 10 + i * 3; v[i * 4 + 2] = 5 + i; v[i * 4 + 3] = 4 * spreadSign[i]; }
    v[16] = 4; v[17] = 0; v[18] = 6; v[19] = 8;
    const fist = (k, i) => { v[i * 4] += 78 * k; v[i * 4 + 1] += 92 * k; v[i * 4 + 2] += 55 * k; v[i * 4 + 3] *= 1 - k; };
    const thumbIn = (k) => { v[16] += 30 * k; v[17] -= 22 * k; v[18] += 35 * k; v[19] += 45 * k; };
    const n = (s, o) => vnoise(t * s + o);
    const bt = a.clock ? a.clock : t * 2;
    const bf = bt - Math.floor(bt), hit = Math.exp(-bf * 3.2) * (1 - Math.exp(-bf * 40));
    if (mo === 1) {           // alive: tiny independent drifts
      for (let i = 0; i < 4; i++) { v[i * 4] += A * 9 * n(0.5, i * 7.1); v[i * 4 + 1] += A * 12 * n(0.45, i * 3.3 + 2); v[i * 4 + 2] += A * 6 * n(0.4, i * 5.7 + 9); v[i * 4 + 3] += A * 3 * n(0.3, i + 20); }
      v[18] += A * 8 * n(0.4, 40); v[19] += A * 10 * n(0.5, 41);
      v[20] += A * 6 * n(0.25, 50); v[21] += A * 3 * n(0.2, 51); v[22] += A * 8 * n(0.15, 52);
    } else if (mo === 2) {    // finger wave: a ripple from the little finger to the thumb and back
      const ph = t * Math.PI * 2 * 0.7;
      for (let i = 0; i < 4; i++) { const k = Math.max(0, Math.sin(ph - (3 - i) * 0.8)); v[i * 4] += A * 55 * k; v[i * 4 + 1] += A * 70 * k; v[i * 4 + 2] += A * 45 * k; }
      const k = Math.max(0, Math.sin(ph - 4 * 0.8)); v[16] += A * 15 * k; v[17] -= A * 12 * k; v[18] += A * 25 * k; v[19] += A * 35 * k;
      v[20] += A * 6 * Math.sin(ph * 0.5);
    } else if (mo === 3) {    // open / close (fist), the little finger leads
      for (let i = 0; i < 4; i++) { const k = 0.5 - 0.5 * Math.cos(t * Math.PI * 2 * 0.4 - (3 - i) * 0.25); fist(A * k, i); }
      thumbIn(A * (0.5 - 0.5 * Math.cos(t * Math.PI * 2 * 0.4 - 1.1)));
      v[20] += A * 12 * (0.5 - 0.5 * Math.cos(t * Math.PI * 2 * 0.4));
    } else if (mo === 4) {    // spell cast: fingers spread and curl in slow independent swirls, the wrist turns
      for (let i = 0; i < 4; i++) {
        const c = 0.5 + 0.5 * n(0.35, i * 4.7), s = n(0.28, i * 2.9 + 30);
        v[i * 4] += A * (2 + 22 * c); v[i * 4 + 1] += A * (4 + 32 * c); v[i * 4 + 2] += A * (2 + 22 * c); v[i * 4 + 3] += A * spreadSign[i] * (10 + 8 * s);
      }
      v[16] += A * 12 * n(0.3, 60); v[17] += A * (8 + 10 * n(0.25, 61)); v[18] += A * 15 * n(0.33, 62); v[19] += A * 20 * (0.5 + 0.5 * n(0.4, 63));
      v[20] += A * 14 * n(0.18, 70); v[21] += A * 7 * n(0.16, 71); v[22] += A * 30 * n(0.12, 72);
      v[23] += A * 4 * n(0.1, 73); v[24] += A * 5 * n(0.11, 74);
    } else if (mo === 5) {    // claw: the knuckles stay straight, the fingertips hook in
      const k = 0.5 - 0.5 * Math.cos(t * Math.PI * 2 * 0.35);
      for (let i = 0; i < 4; i++) { v[i * 4] += A * 10 * k; v[i * 4 + 1] += A * 80 * k; v[i * 4 + 2] += A * 60 * k; v[i * 4 + 3] += A * spreadSign[i] * 12 * k; }
      v[18] += A * 25 * k; v[19] += A * 45 * k; v[17] += A * 10 * k; v[20] -= A * 18 * k;
    } else if (mo === 6) {    // counting: a fist, then index, middle, ring, little finger, thumb come out one by one
      const step = Math.floor(t * 1.1) % 7, fr = t * 1.1 % 1, ease = fr < 0.35 ? (fr / 0.35) ** 2 * (3 - 2 * fr / 0.35) : 1;
      for (let i = 0; i < 4; i++) { const out = i < step - 1 ? 1 : i === step - 1 ? ease : 0; fist(A * (1 - out), i); }
      const tout = step === 6 ? ease : step > 6 ? 1 : 0; thumbIn(A * (1 - tout));
    } else if (mo === 7) {    // piano fingers: quick alternating taps
      for (let i = 0; i < 4; i++) { const k = Math.max(0, Math.sin(t * Math.PI * 2 * 1.6 + i * 1.9)) ** 3; v[i * 4] += A * 38 * k; v[i * 4 + 1] += A * 22 * k; v[i * 4 + 2] += A * 10 * k; }
      v[20] += A * 25; v[18] += A * 12 * Math.max(0, Math.sin(t * 10 + 3)) ** 3;
    } else if (mo === 8) {    // clench on kick: a fist on every kick, then slowly open again
      const k = Math.exp(-(a.kickT ?? 9) * 3.5);
      for (let i = 0; i < 4; i++) fist(A * k, i);
      thumbIn(A * k); v[20] += A * 15 * k;
    } else if (mo === 9) {    // wrist turn
      v[22] += A * 70 * Math.sin(t * 1.1); v[20] += A * 12 * Math.sin(t * 0.55); v[21] += A * 8 * Math.sin(t * 0.8 + 1);
      for (let i = 0; i < 4; i++) { v[i * 4] += A * 8 * n(0.5, i); v[i * 4 + 1] += A * 10 * n(0.5, i + 9); }
    } else if (mo === 10) {   // spread on beat: the fingers fly open and straight
      for (let i = 0; i < 4; i++) { v[i * 4] -= A * 18 * hit; v[i * 4 + 1] -= A * 12 * hit; v[i * 4 + 3] += A * spreadSign[i] * 18 * hit; }
      v[17] += A * 25 * hit; v[20] -= A * 10 * hit;
    }
    return v;
  }

  // follow the targets through damped springs (smoothness = how soft the muscles are)
  _animate(prm, a, dt) {
    const mo = Math.round(prm.motion ?? 4), A = prm.amp ?? 1;
    const ms = Math.max(0, prm.mspeed ?? 0.6);
    this.mt += dt * ms;
    const v = this._target(prm, a, this.mt, mo, A);
    if (!this.sv) { this.sv = v.slice(); this.svv = v.map(() => 0); }
    const sm = Math.min(1, Math.max(0, prm.smooth ?? 0.6));
    const K = 1600 * Math.pow(10 / 1600, sm) * Math.max(1, ms) ** 2;
    const steps = Math.max(1, Math.ceil(Math.min(dt, 0.1) * 240)), h = Math.min(dt, 0.1) / steps;
    for (let s = 0; s < steps; s++) for (let i = 0; i < v.length; i++) {
      const k = K * (i >= 20 ? 0.6 : 1), c = 2 * 0.8 * Math.sqrt(k);
      this.svv[i] += (k * (v[i] - this.sv[i]) - c * this.svv[i]) * h;
      this.sv[i] += this.svv[i] * h;
    }
    return this.sv;
  }

  // bone matrices (rest space -> posed) from a pose vector
  _bones(v) {
    const B = this.bones, J = this.J, X = this.axes, out = new Array(NB);
    const L = [];
    L[0] = about(J.root, mul(rotAxis([1, 0, 0], v[23]), mul(rotAxis([0, 0, 1], v[24]), rotAxis(X.arm, v[22]))));
    L[1] = about(J.wrist, mul(rotAxis(X.wflex, v[20]), rotAxis(X.wdev, v[21])));
    // thumb: cmc (flex, abd), mcp, ip
    L[2] = about(B[2].pivot, mul(rotAxis(B[2].flex, v[16]), rotAxis(B[2].spread, v[17])));
    L[3] = about(B[3].pivot, rotAxis(B[3].flex, v[18]));
    L[4] = about(B[4].pivot, rotAxis(B[4].flex, v[19]));
    for (let f = 0; f < 4; f++) {
      const b = 5 + f * 3;
      L[b] = about(B[b].pivot, mul(rotAxis(B[b].flex, v[f * 4]), rotAxis(B[b].spread, v[f * 4 + 3])));
      L[b + 1] = about(B[b + 1].pivot, rotAxis(B[b + 1].flex, v[f * 4 + 1]));
      L[b + 2] = about(B[b + 2].pivot, rotAxis(B[b + 2].flex, v[f * 4 + 2]));
    }
    for (let i = 0; i < NB; i++) out[i] = B[i].parent < 0 ? L[i] : mul(out[B[i].parent], L[i]);
    return out;
  }

  _targets(w, h) {
    const gl = this.gl;
    if (this.tw === w && this.th === h) return;
    this._freeTargets();
    this.tw = w; this.th = h;
    this.acc = this._ftex(w, h, null, gl.RGBA16F);
    this.depth = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, this.depth); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    this.accFb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.accFb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.acc, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depth);
    const bw = Math.max(1, w >> 2), bh = Math.max(1, h >> 2);
    this.bl = [0, 1].map(() => { const t = this._ftex(bw, bh, null, gl.RGBA16F), fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, fb, w: bw, h: bh }; });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  _freeTargets() {
    const gl = this.gl;
    if (!this.acc) return;
    gl.deleteTexture(this.acc); gl.deleteRenderbuffer(this.depth); gl.deleteFramebuffer(this.accFb);
    for (const b of this.bl) { gl.deleteTexture(b.t); gl.deleteFramebuffer(b.fb); }
    this.acc = null; this.tw = 0;
  }

  step(prm, a, dt, time, quad, target, hsv) {
    const gl = this.gl;
    if (this.error) throw new Error(this.error);
    if (!this.ready) { target.bind(); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); return; }
    // model choice: the hand, or another model in its place (loaded once, swapped in when ready)
    const mi = Math.max(0, Math.min(MODEL_NAMES.length - 1, Math.round(prm.model ?? 6)));
    if (mi !== this.modelIdx && !this.switching) {
      this.switching = true;
      (mi === 6 ? loadAsset() : this._standIn(mi)).then((as) => { this._freeMesh(); this._setup(as); this.modelIdx = mi; this.switching = false; })
        .catch((e) => { this.error = e.message; });
    }
    const sp = prm.speed ?? 1;
    dt = Math.min(dt, 1 / 15);
    const W = target.w, H = target.h;
    this._targets(W, H);
    // rig
    const pose = this._animate(prm, a, dt * sp);
    const bones = this._bones(pose);
    const bArr = new Float32Array(NB * 16); bones.forEach((m, i) => bArr.set(m, i * 16));
    // camera: the palm faces the viewer; view angle / tilt / turn speed (returns to the start when stopped)
    const spin = prm.spin ?? 0;
    if (Math.abs(spin) > 0.04) this.yawSpin += spin * dt * 90;
    else { const tgt = Math.round(this.yawSpin / 360) * 360; this.yawSpin += (tgt - this.yawSpin) * (1 - Math.exp(-dt * 3)); }
    const yaw = 180 + (prm.view ?? 0) * 180 + this.yawSpin, pitch = (prm.pitch ?? 0) * 60;
    const C = [0, 95, -8], Dst = 1200, scale = prm.scale ?? 1;
    const model = mul(rotAxis([1, 0, 0], pitch), mul(rotAxis([0, 1, 0], yaw), trans(-C[0], -C[1], -C[2])));
    const view = mul(trans((prm.x ?? 0) * 260 / scale, (prm.y ?? 0) * 260 / scale, -Dst), model);
    const proj = perspective(175 / Dst / scale, W / H, Dst - 700, Dst + 900);
    const VP = mul(proj, view);
    // camera position in model space (for the rim / fresnel)
    const inv = mul(rotAxis([0, 1, 0], -yaw), rotAxis([1, 0, 0], -pitch));
    const camM = xf(inv, [-(prm.x ?? 0) * 260 / scale, -(prm.y ?? 0) * 260 / scale, Dst]);
    const cam = [camM[0] + C[0], camM[1] + C[1], camM[2] + C[2]];
    // palm light (posed)
    const palm = xf(bones[1], this.palmRest), pn = norm(xfd(bones[1], this.palmN));
    const light = [palm[0] + pn[0] * 22, palm[1] + pn[1] * 22, palm[2] + pn[2] * 22];
    const kickE = Math.exp(-(a.kickT ?? 9) * 5) * (prm.kick ?? 0.5);
    const glow = (prm.glow ?? 1) * (1 + 0.6 * kickE + 0.3 * (a.level || 0));

    // 1. particles: simulate (prewarmed on the first frame)
    const emit = Math.round(prm.emit ?? 0), on = emit < 4;
    const et = this._emitters(Math.min(emit, 3));
    const simDt = dt * sp;
    const runSim = (sdt) => {
      const src = this.state[this.cur], dst = this.state[1 - this.cur];
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      gl.viewport(0, 0, SW, SH); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
      this.sim.use().tex('uPos', 0, src.pos).tex('uVel', 1, src.vel).tex('uEA', 2, et.a).tex('uEB', 3, et.b);
      gl.uniformMatrix4fv(this.sim.u('uB[0]'), false, bArr);
      this.sim.f1('uT', this.T).f1('uDt', sdt).f1('uLife', 3.2 * (prm.life ?? 1)).f1('uRise', prm.rise ?? 1).f1('uTurb', prm.turb ?? 1)
        .f1('uSwirl', prm.swirl ?? 1).f1('uEmit', 1).f1('uKick', kickE).f1('uBass', a.bass || 0).f1('uInit', this.init ? 1 : 0).f1('uOn', on ? 1 : 0)
        .f3('uCtr', palm[0], palm[1], palm[2]);
      quad.draw();
      gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
      this.cur = 1 - this.cur; this.init = false; this.T += sdt;
    };
    if (this.init) { runSim(1 / 30); for (let i = 0; i < 100; i++) runSim(1 / 30); }
    else runSim(Math.max(1e-4, simDt));

    // 2. hand (depth + light) into the HDR buffer
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.accFb);
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const look = Math.round(prm.look ?? 0);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND);
    if (look !== 3) {
      const rc = hsv(prm.hue ?? 0.58, Math.min(1, (prm.sat ?? 0.12) + 0.2), 1);
      this.handP.use();
      gl.uniformMatrix4fv(this.handP.u('uB[0]'), false, bArr);
      gl.uniformMatrix4fv(this.handP.u('uVP'), false, VP);
      this.handP.f3('uLight', ...light).f3('uPalm', ...palm).f3('uCam', ...cam).f3('uRimCol', rc[0], rc[1], rc[2])
        .f1('uGlow', glow).f1('uLook', look).f1('uKey', 1);
      // the hand's own colour (skin by default) and the palm glow in the light colour (whitened, like a hot core)
      const sk = hsv(prm.handHue ?? 0.06, prm.handSat ?? 0.3, Math.min(1, prm.handBright ?? 0.86));
      const hb = Math.max(1, prm.handBright ?? 0.86);
      this.handP.f3('uSkin', sk[0] * hb, sk[1] * hb, sk[2] * hb);
      const gc = hsv(prm.hue ?? 0.58, (prm.sat ?? 0.12) * 0.6, 1);
      this.handP.f3('uGlowCol', gc[0], gc[1], gc[2]);
      gl.bindVertexArray(this.vao);
      gl.drawElements(gl.TRIANGLES, this.nIdx, this.idxType, 0);
    }
    // 3. particles (threads + dust), additive, hidden behind the hand
    gl.depthMask(false);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    const st = this.state[this.cur];
    const col = hsv(prm.hue ?? 0.58, prm.sat ?? 0.12, 1);
    const amount = Math.max(0.05, Math.min(1, prm.amount ?? 1));
    const nE = Math.max(1, Math.floor(NE * amount));
    const res = H / 1080;
    const bright = (prm.bright ?? 1) * (0.75 + 0.5 * (a.level || 0) + 1.2 * kickE) / Math.sqrt(res);
    this.part.use().tex('uPos', 0, st.pos).tex('uVel', 1, st.vel).f3('uCol', col[0], col[1], col[2]);
    gl.uniformMatrix4fv(this.part.u('uVP'), false, VP);
    gl.bindVertexArray(this.vaoEmpty);
    if (on) {
      const th = prm.threads ?? 1, du = prm.dust ?? 0.5;
      if (th > 0.001) { this.part.f1('uMode', 0).f1('uBright', 0.06 * th * bright); gl.drawArrays(gl.LINES, 0, nE * (PER - 1) * 2); }
      if (du > 0.001) { this.part.f1('uMode', 1).f1('uPt', Math.max(1, 1.6 * res)).f1('uBright', 0.07 * du * bright); gl.drawArrays(gl.POINTS, 0, nE * PER); }
    }
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.depthMask(true);

    // 4. bloom (quarter size, blurred twice) and tone mapping into the layer
    const bl = this.bl, bk = prm.bloom ?? 1;
    if (bk > 0.001) {
      for (let it = 0; it < 2; it++) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, bl[0].fb); gl.viewport(0, 0, bl[0].w, bl[0].h);
        this.blur.use().tex('uTex', 0, it ? bl[1].t : this.acc).f2('uDir', (it ? 2 : 1) / bl[0].w, 0); quad.draw();
        gl.bindFramebuffer(gl.FRAMEBUFFER, bl[1].fb);
        this.blur.tex('uTex', 0, bl[0].t).f2('uDir', 0, (it ? 2 : 1) / bl[0].h); quad.draw();
      }
    }
    target.bind();
    this.tone.use().tex('uAcc', 0, this.acc).tex('uBloom', 1, bk > 0.001 ? bl[1].t : this.acc).f1('uBloomK', bk > 0.001 ? bk * 0.9 : 0).f1('uExp', 1.4);
    quad.draw();
  }

  dispose() {
    const gl = this.gl;
    this._freeTargets();
    for (const s of this.state) { gl.deleteTexture(s.pos); gl.deleteTexture(s.vel); gl.deleteFramebuffer(s.fb); }
    for (const k in this.emitTex) { gl.deleteTexture(this.emitTex[k].a); gl.deleteTexture(this.emitTex[k].b); }
    if (this.vao) gl.deleteVertexArray(this.vao);
    for (const b of this.bufs || []) gl.deleteBuffer(b);
    gl.deleteVertexArray(this.vaoEmpty);
    for (const p of [this.sim, this.part, this.handP, this.blur, this.tone]) p.dispose();
  }
}

export const HAND_GENERATOR = {
  id: 'hand', name: 'Hand of Light (3D hand + particle smoke)', particles: true, onBlack: true,
  params: [
    OPT('model', 'Model', MODEL_NAMES, 6),
    OPT('motion', 'Motion', HAND_MOTIONS, 4),
    P('amp', 'Motion amplitude', 0, 2, 1), P('mspeed', 'Motion speed', 0, 4, 0.6), P('smooth', 'Smoothness', 0, 1, 0.6),
    OPT('emit', 'Particles from', ['Fingertips + palm', 'Fingertips', 'Palm', 'Whole hand', 'None'], 0, { models: [6] }),
    P('amount', 'Particle amount', 0.05, 1, 1), P('rise', 'Rise', 0, 3, 1), P('turb', 'Turbulence', 0, 3, 1),
    P('swirl', 'Swirl size', 0.3, 3, 1), P('life', 'Trail length', 0.3, 3, 1), P('threads', 'Threads', 0, 2, 1),
    P('dust', 'Dust', 0, 2, 0.5), P('kick', 'Kick burst', 0, 1, 0.5),
    P('hue', 'Particle colour', 0, 1, 0.58), P('sat', 'Saturation', 0, 1, 0.12), P('bright', 'Brightness', 0, 1.5, 1),
    P('handHue', 'Hand colour', 0, 1, 0.06), P('handSat', 'Hand saturation', 0, 1, 0.3), P('handBright', 'Hand brightness', 0, 1.5, 0.86),
    OPT('look', 'Hand look', ['Lit from the palm', 'Rim light', 'Lit hand', 'Particles only'], 0),
    P('glow', 'Palm glow', 0, 3, 1), P('bloom', 'Bloom', 0, 2, 1),
    P('view', 'View angle', -1, 1, 0, { motion: true }), P('pitch', 'Tilt', -1, 1, 0), P('spin', 'Turn speed', -1, 1, 0),
    P('scale', 'Size', 0.4, 2.5, 1), P('x', 'Position X', -1, 1, 0, { motion: true }), P('y', 'Position Y', -1, 1, 0, { motion: true }),
  ],
};
