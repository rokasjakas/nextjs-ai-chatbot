// Lidar Street (from the point cloud street video): the user's rainy street model as a lidar scan - hundreds of
// thousands of points seen from above, the camera drifting along the curved street and cutting to a new view every
// few beats, a scan pulse rolling out on the kick, power lines as bright streaks, debris floating in the air,
// grey intensity, red / green classification, height colours or the model's own colours.
import { Program } from './gl.js';

const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0, extra = {}) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]), ...extra });

// street centre line (model units after centring), ground at y = -7.05
const PATH = [[5.4, -54.5], [3.8, -42.4], [-1.5, -30.2], [-6.7, -18.1], [-11.4, -5.9], [-12.3, 6.3], [-5.5, 18.4], [-5.1, 30.6], [-12.0, 42.8], [-13.0, 54.9]];
const GROUND = -7.05;
const pathAt = (t) => {
  t = Math.min(Math.max(t, 0), 0.9999) * (PATH.length - 1);
  const i = Math.floor(t), f = t - i, a = PATH[i], b = PATH[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
};

let DATA_P = null;
function loadStreet() {
  return DATA_P ||= fetch(new URL('../assets/models/street.bin', import.meta.url)).then((r) => r.arrayBuffer()).then((buf) => {
    const hl = new DataView(buf).getUint32(0, true);
    const hdr = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
    const n = hdr.n, po = 4 + hl, pb = n * 6, co = po + pb + ((4 - (pb % 4)) % 4);
    return { hdr, pos: new Int16Array(buf, po, n * 3), col: new Uint8Array(buf, co, n * 3) };
  });
}

const VS = `#version 300 es
layout(location = 0) in vec3 aP; layout(location = 1) in vec3 aC;
uniform mat4 uVP; uniform float uBright, uQ, uTime, uSize, uLook, uThr, uPulse, uPulseR, uDebris, uContrast, uH;
uniform vec3 uPulseC, uCam;
out vec3 vC; out float vA;
float h11(float x){ return fract(sin(x*12.9898)*43758.5453); }
vec3 hsv(float h, float s, float v){ vec3 k = clamp(abs(mod(h*6.0 + vec3(0,4,2), 6.0) - 3.0) - 1.0, 0.0, 1.0); return v*mix(vec3(1.0), k, s); }
void main(){
  vec3 p; vec3 c; float sz = 1.0;
  if(uDebris > 0.5){
    // floating debris: little flakes drifting and tumbling above the street
    float id = float(gl_VertexID);
    p = vec3(mix(-30.0, 30.0, h11(id)), mix(-2.0, 18.0, h11(id + 3.1)), mix(-60.0, 60.0, h11(id + 7.7)));
    p += vec3(sin(uTime*0.3 + id), sin(uTime*0.2 + id*1.7)*0.6 + uTime*0.15*h11(id + 2.0), cos(uTime*0.25 + id*0.7));
    p.y = mod(p.y + 2.0, 20.0) - 2.0;
    c = vec3(0.85 + 0.15*sin(uTime*4.0 + id)); sz = 1.5 + 2.5*h11(id + 9.0);
  } else {
    p = aP*uQ; c = aC;
  }
  float lum = dot(c, vec3(0.3, 0.55, 0.15));
  lum = clamp((lum - 0.5)*uContrast + 0.5, 0.0, 1.0);
  vec3 col;
  int look = int(uLook + 0.5);
  float hgt = (p.y - ${GROUND.toFixed(2)})/14.0;
  if(uDebris > 0.5) col = c;
  else if(look == 0) col = vec3(0.2 + lum*0.85);
  else if(look == 1){
    float g = hgt < 0.03 ? step(uThr*0.35, lum) : step(uThr + 0.25, lum);
    col = mix(vec3(0.9, 0.06, 0.03), vec3(0.25, 0.95, 0.12), g)*(0.8 + lum*0.7);
  } else if(look == 2) col = hsv(0.66 - clamp(hgt, 0.0, 1.0)*0.66 + uH, 0.85, 0.35 + lum*0.7);
  else col = c*1.2;
  // scan pulse: a shell expanding from the pulse centre lights the points it passes
  float d = length(p - uPulseC);
  float sh = exp(-pow((d - uPulseR)/1.6, 2.0))*uPulse;
  col += vec3(1.0)*sh*1.2 + col*sh;
  vec4 cp = uVP*vec4(p, 1.0);
  gl_Position = cp;
  float dist = max(cp.w, 0.5);
  gl_PointSize = clamp(uSize*sz*28.0/dist, 1.0, 9.0);
  float fog = exp(-dist*0.012);
  vC = col*fog*uBright; vA = uDebris > 0.5 ? 0.9 : 0.55;
}`;
const FS = `#version 300 es
precision highp float;
in vec3 vC; in float vA; out vec4 o;
void main(){ o = vec4(vC*vA, 1.0); }`;
const LVS = `#version 300 es
layout(location = 0) in vec3 aP;
uniform mat4 uVP; uniform float uTime;
out float vF;
void main(){ vec4 cp = uVP*vec4(aP, 1.0); gl_Position = cp; vF = exp(-max(cp.w, 0.0)*0.01); }`;
const LFS = `#version 300 es
precision highp float;
in float vF; uniform float uI; out vec4 o;
void main(){ o = vec4(vec3(1.0, 0.97, 0.9)*vF*uI, 1.0); }`;

function persp(fov, asp, n, f) {
  const t = 1 / Math.tan(fov / 2);
  return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0];
}
function lookAt(e, c) {
  let z = [e[0] - c[0], e[1] - c[1], e[2] - c[2]]; const zl = Math.hypot(...z); z = z.map((v) => v / zl);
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
    this.gl = gl; this.t = 0; this.ready = false; this.error = null;
    this.prog = new Program(gl, VS, FS, 'lidar-street');
    this.lprog = new Program(gl, LVS, LFS, 'lidar-wires');
    this.seg = -1; this.shot = null; this.pulseT = 9; this.pulseC = [0, GROUND, 0]; this.kn = -1;
    loadStreet().then((d) => this._upload(d)).catch((e) => { this.error = 'street model: ' + e.message; });
  }
  _upload(d) {
    const gl = this.gl;
    this.n = d.hdr.n; this.q = d.hdr.q;
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
    this.bp = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.bp); gl.bufferData(gl.ARRAY_BUFFER, d.pos, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.SHORT, true, 0, 0);
    this.bc = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.bc); gl.bufferData(gl.ARRAY_BUFFER, d.col, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.UNSIGNED_BYTE, true, 0, 0);
    // power lines: sagging wires across and along the street
    const L = [];
    for (let i = 0; i < 14; i++) {
      const t = hs(i * 3.1 + 0.4), [cx, cz] = pathAt(t), ang = (hs(i * 7.7) - 0.5) * 1.2 + (i % 3 === 0 ? 1.4 : 0);
      const half = 14 + hs(i * 2.3) * 16, hy = GROUND + 8 + hs(i * 5.1) * 6, sag = 0.6 + hs(i) * 1.2;
      const ax = cx - Math.cos(ang) * half, az = cz - Math.sin(ang) * half, bx = cx + Math.cos(ang) * half, bz = cz + Math.sin(ang) * half;
      for (let k = 0; k < 16; k++) {
        const f0 = k / 16, f1 = (k + 1) / 16;
        L.push(ax + (bx - ax) * f0, hy - sag * 4 * f0 * (1 - f0), az + (bz - az) * f0, ax + (bx - ax) * f1, hy - sag * 4 * f1 * (1 - f1), az + (bz - az) * f1);
      }
    }
    this.nl = L.length / 3;
    this.lvao = gl.createVertexArray(); gl.bindVertexArray(this.lvao);
    this.bl = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.bl); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(L), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    this.dvao = gl.createVertexArray();
    gl.bindVertexArray(null);
    this.ready = true;
  }
  _newShot(seg, mode) {
    const r = (k) => hs(seg * 1.37 + k * 4.11 + 0.3);
    const m = mode === 3 ? Math.floor(r(9) * 3) : mode;
    const t0 = r(1);
    if (m === 1) return { m, t0, dir: r(2) < 0.5 ? 1 : -1, h: 1.6 + r(3) * 3, side: (r(4) - 0.5) * 6 };
    if (m === 2) return { m, t0, h: 10 + r(3) * 18, rad: 18 + r(4) * 20, a0: r(5) * 6.28 };
    return { m: 0, t0, dir: r(2) < 0.5 ? 1 : -1, h: 16 + r(3) * 22, back: 8 + r(4) * 16, side: (r(6) - 0.5) * 20, tilt: r(7) };
  }
  step(prm, a, dt, time, quad, target) {
    const gl = this.gl;
    target.bind();
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    if (this.error) throw new Error(this.error);
    if (!this.ready) return;
    const sp = prm.speed ?? 1;
    this.t += dt * sp;
    // camera: a new shot every N beats
    const every = Math.max(1, prm.every ?? 8), mode = Math.round(prm.cam ?? 3);
    const seg = Math.floor((a.clock || this.t * 2) / every);
    if (seg !== this.seg || !this.shot || this.shotMode !== mode) { this.seg = seg; this.shotMode = mode; this.shot = this._newShot(seg, mode); this.st = 0; }
    this.st += dt * sp;
    const s = this.shot, drift = this.st * 0.012 * (prm.drift ?? 1);
    let eye, ctr;
    if (s.m === 1) {
      const t = s.t0 + drift * s.dir * 1.5, [x, z] = pathAt(t), [x2, z2] = pathAt(t + 0.05 * s.dir);
      eye = [x + s.side * 0.5, GROUND + s.h, z]; ctr = [x2, GROUND + s.h * 0.7, z2];
    } else if (s.m === 2) {
      const [x, z] = pathAt(s.t0), an = s.a0 + this.st * 0.08 * (prm.drift ?? 1);
      eye = [x + Math.cos(an) * s.rad, GROUND + s.h, z + Math.sin(an) * s.rad]; ctr = [x, GROUND + 1, z];
    } else {
      const t = s.t0 + drift * s.dir, [x, z] = pathAt(t), [xb, zb] = pathAt(t - 0.06 * s.dir);
      eye = [xb + s.side * 0.3, GROUND + s.h, zb - s.back * s.dir * 0.3]; ctr = [x + s.side * 0.2, GROUND + s.tilt * 3, z];
    }
    // a little hand-held shake
    const sh = prm.shake ?? 0.3;
    eye[0] += Math.sin(this.t * 1.3) * 0.3 * sh; eye[1] += Math.sin(this.t * 1.7) * 0.2 * sh;
    const W = target.w, H = target.h;
    const VP = mul(persp((prm.fov ?? 60) * Math.PI / 180, W / H, 0.3, 400), lookAt(eye, ctr));
    // scan pulse from the view centre on each kick
    const pOn = prm.pulse ?? 1;
    if ((a.kickN || 0) !== this.kn) { if (this.kn >= 0 && pOn > 0) { this.pulseT = 0; this.pulseC = [ctr[0], GROUND, ctr[2]]; } this.kn = a.kickN || 0; }
    this.pulseT += dt;
    gl.viewport(0, 0, W, H);
    gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    const pr = this.prog.use();
    gl.uniformMatrix4fv(pr.u('uVP'), false, VP);
    const look = Math.round(prm.look ?? 0);
    pr.f1('uQ', this.q).f1('uTime', this.t).f1('uSize', (prm.size ?? 1) * Math.min(W, H) / 1080 * 1.6).f1('uLook', look).f1('uThr', prm.thr ?? 0.35)
      .f1('uPulse', pOn * Math.exp(-this.pulseT * 1.2)).f1('uPulseR', this.pulseT * 28).f3('uPulseC', ...this.pulseC)
      .f1('uContrast', prm.contrast ?? 1.1).f1('uH', prm.hue ?? 0).f1('uDebris', 0).f1('uBright', prm.bright ?? 1.3);
    gl.bindVertexArray(this.vao);
    const dens = Math.max(0.05, Math.min(1, prm.dens ?? 1));
    gl.drawArrays(gl.POINTS, 0, Math.floor(this.n * dens));
    const nd = Math.round((prm.debris ?? 0.25) * 3000);
    if (nd > 0) { pr.f1('uDebris', 1); gl.bindVertexArray(this.dvao); gl.drawArrays(gl.POINTS, 0, nd); }
    const wi = prm.wires ?? 1;
    if (wi > 0) {
      const lp = this.lprog.use(); gl.uniformMatrix4fv(lp.u('uVP'), false, VP);
      lp.f1('uI', wi * (1.2 + 0.8 * Math.exp(-(a.kickT ?? 9) / 0.2)));
      gl.bindVertexArray(this.lvao); gl.drawArrays(gl.LINES, 0, this.nl);
    }
    gl.bindVertexArray(null); gl.disable(gl.BLEND);
  }
  dispose() {
    const gl = this.gl;
    this.prog.dispose(); this.lprog.dispose();
    for (const b of [this.bp, this.bc, this.bl]) if (b) gl.deleteBuffer(b);
    for (const v of [this.vao, this.lvao, this.dvao]) if (v) gl.deleteVertexArray(v);
  }
}

export const STREET_GENERATOR = {
  id: 'v_lidarstreet', name: 'Lidar Street (point cloud scan of a street)', particles: true,
  create: (gl) => new LidarStreet(gl),
  params: [
    OPT('look', 'Look', ['Grey intensity', 'Red / green classes', 'Height colours', 'Model colours'], 0),
    OPT('cam', 'Camera', ['Overhead drift', 'Street level', 'Orbit', 'Mixed shots'], 3),
    P('every', 'New shot every N beats', 1, 32, 8, { int: true }), P('drift', 'Camera drift', 0, 3, 1), P('speed', 'Speed', 0, 3, 1),
    P('size', 'Point size', 0.3, 3, 1), P('dens', 'Point density', 0.05, 1, 1), P('contrast', 'Contrast', 0.3, 3, 1.1), P('bright', 'Brightness', 0.2, 4, 1.3),
    P('thr', 'Red / green split', 0, 1, 0.35), P('hue', 'Height colour shift', 0, 1, 0),
    P('pulse', 'Scan pulse on kick', 0, 2, 1), P('wires', 'Power lines', 0, 2, 1), P('debris', 'Floating debris', 0, 1, 0.25),
    P('shake', 'Camera shake', 0, 2, 0.3), P('fov', 'Field of view', 30, 100, 60),
  ],
};
