// Point Cloud Passage: a walk through a real laser-scanned building (a medieval hermitage: the nave with its pews,
// the apse, the courtyard, the lower hall and the round tower, 1.5 million coloured points). The camera loops through
// the rooms at eye height, or drifts over the roofless building, or circles it; with "Mixed shots" it cuts between
// these every few beats. Points glow (additive, like a lidar scan) or stay solid; a scan ring runs out from the
// camera on the kick, dust floats in the air.
import { Program } from './gl.js';

const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0, extra = {}) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]), ...extra });

// walking route through the building (x, floor height, z), a closed loop
const ROUTE = [[-7.88, 0.11, 3.85], [-2.76, 0.08, 4.24], [2.36, 0.14, 5.35], [6.3, 0.15, 5.62], [10.64, 0.28, 5.5], [14.58, 0.32, 5.23], [14.97, 0.15, 3.06], [10.24, 0.68, 0.7], [7.88, -0.89, -2.85], [5.52, 0.29, -6.39], [4.14, -0.5, -10.33], [0.79, 0.03, -8.36], [-3.15, 0.19, -7.58], [-7.88, 0.19, -7.38], [-9.06, 0.19, -4.42], [-7.88, -0.01, -0.88], [-8.27, 0.11, 1.88]];
const N = ROUTE.length;
const cr = (a, b, c, d, t) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
const rawAt = (u) => {   // u: 0..N along the loop (Catmull-Rom through the waypoints)
  u = ((u % N) + N) % N;
  const i = Math.floor(u), f = u - i, g = (k) => ROUTE[((i + k) % N + N) % N];
  return [0, 1, 2].map((c) => cr(g(-1)[c], g(0)[c], g(1)[c], g(2)[c], f));
};
// arc length table: the walk keeps an even pace
const LUT = (() => {
  const S = 2000, L = [0]; let prev = rawAt(0);
  for (let k = 1; k <= S; k++) { const p = rawAt((k / S) * N); L.push(L[k - 1] + Math.hypot(p[0] - prev[0], p[2] - prev[2])); prev = p; }
  return { S, L, total: L[S] };
})();
function routeAt(dist) {   // metres along the loop -> point (floor smoothed)
  const T = LUT.total, d = ((dist % T) + T) % T, L = LUT.L;
  let lo = 0, hi = LUT.S;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (L[m] <= d) lo = m; else hi = m; }
  const f = (d - L[lo]) / Math.max(1e-6, L[hi] - L[lo]);
  return rawAt(((lo + f) / LUT.S) * N);
}
const floorAt = (dist) => { let s = 0; for (let k = -3; k <= 3; k++) s += routeAt(dist + k * 1.2)[1]; return s / 7; };

const url = (f) => new URL('../assets/models/' + f, import.meta.url);
let LOAD = null;
function load() {
  return LOAD ||= fetch(url('pcwalk.bin')).then((r) => r.arrayBuffer()).then((buf) => {
    const hl = new DataView(buf).getUint32(0, true);
    const hdr = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
    const n = hdr.n, po = 4 + hl, pb = n * 6, co = po + pb + ((4 - (pb % 4)) % 4);
    return { hdr, pos: new Uint16Array(buf, po, n * 3), col: new Uint8Array(buf, co, n * 3) };
  });
}

const VS = `#version 300 es
layout(location = 0) in vec3 aP; layout(location = 1) in vec3 aC;
uniform mat4 uVP; uniform vec3 uLo, uHi, uCam, uRingC; uniform float uSize, uLook, uContrast, uHue, uBright, uFog, uRing, uRingR, uFlash, uGlow, uTime, uDust;
out vec3 vC;
vec3 hsv(float h, float s, float v){ vec3 k = clamp(abs(mod(h*6.0 + vec3(0,4,2), 6.0) - 3.0) - 1.0, 0.0, 1.0); return v*mix(vec3(1.0), k, s); }
float h11(float x){ return fract(sin(x*12.9898)*43758.5453); }
void main(){
  vec3 p, c; float sz = 1.0;
  if(uDust > 0.5){   // floating dust around the camera
    float id = float(gl_VertexID);
    p = uCam + vec3(h11(id) - 0.5, h11(id + 3.1) - 0.5, h11(id + 7.7) - 0.5)*vec3(16.0, 6.0, 16.0);
    p += vec3(sin(uTime*0.2 + id), sin(uTime*0.13 + id*1.7)*0.5, cos(uTime*0.17 + id*0.7))*0.4;
    c = vec3(0.9 + 0.1*sin(uTime*3.0 + id)); sz = 0.6 + 1.2*h11(id + 9.0);
  } else {
    p = mix(uLo, uHi, aP);
    float lum = clamp((dot(aC, vec3(0.3, 0.55, 0.15)) - 0.5)*uContrast + 0.5, 0.0, 1.0);
    int look = int(uLook + 0.5);
    if(look == 0) c = clamp((aC - 0.5)*uContrast + 0.5, 0.0, 1.0);
    else if(look == 1) c = vec3(0.12 + lum*0.95);
    else if(look == 2) c = hsv(0.62 - clamp((p.y + 0.5)/6.0, 0.0, 1.0)*0.62 + uHue, 0.8, 0.3 + lum*0.8);
    else c = vec3(1.0, 0.62, 0.28)*(0.1 + lum*1.1);
    if(look == 3 || look == 1) c = mix(c, c*hsv(uHue, 0.6, 1.0), step(0.001, uHue));
  }
  float d = length(p - uRingC);
  float ring = exp(-pow((d - uRingR)/0.5, 2.0))*uRing;
  c = (c*(1.0 + uFlash) + vec3(1.0, 0.97, 0.92)*ring*1.4)*uBright;
  vec4 cp = uVP*vec4(p, 1.0);
  gl_Position = cp;
  float dist = max(cp.w, 0.2);
  gl_PointSize = clamp(uSize*sz*6.0/dist, 1.0, 4.5);
  vC = c*exp(-dist*0.045*uFog)*(uDust > 0.5 ? 0.7 : uGlow);
}`;
const FS = `#version 300 es
precision highp float;
in vec3 vC; out vec4 o;
void main(){ o = vec4(vC, 1.0); }`;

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

class PointPassage {
  constructor(gl) {
    this.gl = gl; this.t = 0; this.dist = 0; this.error = null;
    this.prog = new Program(gl, VS, FS, 'pc-passage');
    this.kn = -1; this.ringT = 9; this.ringC = [0, 0, 0]; this.seg = -1; this.shot = 0; this.st = 0;
    load().then((d) => this._upload(d)).catch((e) => { this.error = 'point cloud: ' + e.message; });
  }
  _upload(d) {
    const gl = this.gl;
    this.n = d.hdr.n; this.lo = d.hdr.lo; this.hi = d.hdr.hi;
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
    this.bp = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.bp); gl.bufferData(gl.ARRAY_BUFFER, d.pos, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.UNSIGNED_SHORT, true, 0, 0);
    this.bc = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.bc); gl.bufferData(gl.ARRAY_BUFFER, d.col, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.UNSIGNED_BYTE, true, 0, 0);
    this.dvao = gl.createVertexArray();
    gl.bindVertexArray(null);
    this.ready = true;
  }
  step(prm, a, dt, time, quad, target) {
    const gl = this.gl;
    target.bind();
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    if (this.error) throw new Error(this.error);
    const sp = prm.speed ?? 0.5;
    this.t += dt;
    this.dist += dt * sp * 2.2;   // metres walked
    // shot: walk / overhead / orbit, or cut between them every N beats
    const mode = Math.round(prm.cam ?? 0), every = Math.max(1, prm.every ?? 16);
    const seg = Math.floor((a.clock || this.t * 2) / every);
    if (seg !== this.seg) { this.seg = seg; this.st = 0; this.shot = mode < 3 ? mode : [0, 1, 0, 2][Math.floor(hs(seg * 1.7 + 0.3) * 4)]; }
    if (mode < 3) this.shot = mode;
    this.st += dt;
    const sw = prm.sway ?? 1;
    const here = routeAt(this.dist), ahead = routeAt(this.dist + 3.0), fh = floorAt(this.dist);
    let eye, ctr;
    if (this.shot === 0) {
      eye = [here[0] + Math.sin(this.t * 0.37) * 0.25 * sw, fh + 1.6 + Math.sin(this.t * 1.9) * 0.04 * sw, here[2]];
      const look = Math.sin(this.t * 0.11) * 0.9 * sw;   // glance left / right
      const fx = ahead[0] - here[0], fz = ahead[2] - here[2];
      const c = Math.cos(look), s = Math.sin(look);
      ctr = [eye[0] + c * fx + s * fz, fh + 1.45 + Math.sin(this.t * 0.07) * 0.6 * sw, eye[2] - s * fx + c * fz];
    } else if (this.shot === 1) {
      const an = this.t * 0.04;
      eye = [here[0] + Math.cos(an) * 3, 16 + Math.sin(this.t * 0.1) * 3 * sw, here[2] + Math.sin(an) * 3];
      ctr = [here[0], fh, here[2]];
    } else {
      const an = this.t * 0.06 * Math.max(0.2, sp * 2);
      eye = [Math.cos(an) * 30, 9 + Math.sin(this.t * 0.13) * 4 * sw, Math.sin(an) * 30];
      ctr = [2, 0.5, -1];
    }
    const W = target.w, H = target.h;
    const VP = mul(persp((prm.fov ?? 70) * Math.PI / 180, W / H, 0.05, 200), lookAt(eye, ctr));
    // scan ring out from the camera on the kick
    if ((a.kickN || 0) !== this.kn) { if (this.kn >= 0) { this.ringT = 0; this.ringC = eye.slice(); } this.kn = a.kickN || 0; }
    this.ringT += dt;
    const kk = Math.exp(-(a.kickT ?? 9) / 0.15) * (prm.kick ?? 0.6);
    const glow = Math.round(prm.draw ?? 0) === 1;
    gl.viewport(0, 0, W, H);
    const pr = this.prog.use();
    gl.uniformMatrix4fv(pr.u('uVP'), false, VP);
    pr.f3('uCam', ...eye).f3('uRingC', ...this.ringC).f1('uRing', (prm.ring ?? 1) * Math.exp(-this.ringT * 0.9)).f1('uRingR', this.ringT * 9)
      .f1('uSize', (prm.size ?? 1) * Math.min(W, H) / 1080 * 1.6).f1('uLook', Math.round(prm.look ?? 0)).f1('uContrast', prm.contrast ?? 1.15)
      .f1('uHue', prm.hue ?? 0).f1('uBright', (prm.bright ?? 1.2) * (1 + 0.3 * (a.level || 0) * (prm.react ?? 1))).f1('uFog', prm.fog ?? 1).f1('uFlash', kk)
      .f1('uGlow', glow ? 0.3 : 1).f1('uTime', this.t);
    if (this.ready) {
      pr.f3('uLo', ...this.lo).f3('uHi', ...this.hi).f1('uDust', 0);
      if (glow) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); }
      else { this._depth(target); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT); }
      gl.bindVertexArray(this.vao);
      gl.drawArrays(gl.POINTS, 0, Math.floor(this.n * Math.max(0.05, Math.min(1, prm.pdens ?? 1))));
      if (!glow) { gl.disable(gl.DEPTH_TEST); this._undepth(target); }
    }
    const nd = Math.round((prm.dust ?? 1) * 1500);
    if (nd > 0) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      pr.f1('uDust', 1); gl.bindVertexArray(this.dvao); gl.drawArrays(gl.POINTS, 0, nd);
    }
    gl.bindVertexArray(null); gl.disable(gl.BLEND);
  }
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
    this.prog.dispose();
    for (const b of [this.bp, this.bc]) if (b) gl.deleteBuffer(b);
    for (const v of [this.vao, this.dvao]) if (v) gl.deleteVertexArray(v);
    if (this.db) gl.deleteRenderbuffer(this.db);
  }
}

export const PCWALK_GENERATOR = {
  id: 'v_pcwalk', name: 'Point Cloud Passage (walk through a scanned hermitage)', particles: true,
  create: (gl) => new PointPassage(gl),
  params: [
    OPT('cam', 'Camera', ['Walk through the rooms', 'Overhead drift', 'Orbit outside', 'Mixed shots'], 0),
    OPT('look', 'Look', ['Real colours', 'White scan', 'Height colours', 'Amber'], 0),
    OPT('draw', 'Points', ['Solid', 'Glow (lidar)'], 0),
    P('speed', 'Walk speed', 0, 2, 0.5), P('every', 'Mixed: new shot every N beats', 1, 64, 16, { int: true }),
    P('pdens', 'Point density', 0.05, 1, 1), P('size', 'Point size', 0.3, 3, 1),
    P('contrast', 'Contrast', 0.3, 3, 1.15), P('hue', 'Colour shift', 0, 1, 0), P('bright', 'Brightness', 0, 3, 1.2),
    P('fog', 'Fog', 0, 3, 1), P('ring', 'Scan ring on kick', 0, 2, 1), P('kick', 'Flash on kick', 0, 2, 0.6), P('react', 'Brightness with the music', 0, 2, 1),
    P('sway', 'Camera sway / look around', 0, 2, 1), P('dust', 'Floating dust', 0, 2, 1), P('fov', 'Field of view', 40, 110, 70),
  ],
};
