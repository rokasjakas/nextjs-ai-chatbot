// Bust & Masks (v51): a man's bust in a dark metallic finish with a glowing rim outline and red / blue side lights,
// and a carousel of head-sized masks circling his head, each facing outwards. On the beat the carousel steps on and
// the mask that comes round to the front settles onto his face (or the carousel spins continuously and the masks
// slide over the face as they pass). Every mask slot can be chosen separately (or random / off).
import { Program, FULLSCREEN_VS, FBO } from './gl.js';
import { loadModel, MODEL_NAMES, modelIndex } from './models3d.js';

const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0, extra = {}) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]), ...extra });

const VS = `#version 300 es
layout(location = 0) in vec3 aP; layout(location = 1) in vec3 aN; layout(location = 2) in vec4 aC;
uniform mat4 uM, uVP; out vec3 vN, vW; out vec4 vC;
void main(){ vec4 w = uM*vec4(aP, 1.0); vW = w.xyz; vN = mat3(uM)*aN; vC = aC; gl_Position = uVP*w; }`;
const FS = `#version 300 es
precision highp float;
in vec3 vN, vW; in vec4 vC; out vec4 o;
uniform vec3 uCam, uBase, uRimA, uRimB; uniform float uMetal, uUseCol, uSpec, uRim, uFlash, uSide;
void main(){
  vec3 n = normalize(vN), v = normalize(uCam - vW);
  if(dot(n, v) < 0.0) n = -n;
  vec3 base = mix(uBase, vC.rgb*mix(vec3(1.0), uBase*2.0, uMetal*0.5), uUseCol);
  float ndv = max(dot(n, v), 0.0), fr = pow(1.0 - ndv, 2.5);
  vec3 Lk = normalize(vec3(0.15, 0.9, 0.6)), La = normalize(vec3(-1.0, 0.25, -0.15)), Lb = normalize(vec3(1.0, 0.2, -0.2));
  float dk = max(dot(n, Lk), 0.0);
  vec3 r = reflect(-v, n);
  // a dark studio: a soft top key, a red light from the left, a blue / white light from the right
  vec3 c = base*(0.05 + dk*0.55);
  c += (uRimA*max(dot(n, La), 0.0) + uRimB*max(dot(n, Lb), 0.0))*base*0.9*uSide;
  float sp = pow(max(dot(r, Lk), 0.0), 30.0)*0.6 + pow(max(dot(r, La), 0.0), 18.0)*0.5 + pow(max(dot(r, Lb), 0.0), 18.0)*0.5;
  vec3 spc = mix(vec3(1.0), base*1.6 + 0.2, uMetal);
  c += spc*sp*uSpec*(r.x < 0.0 ? mix(vec3(1.0), uRimA, 0.6) : mix(vec3(1.0), uRimB, 0.4));
  c += (n.x < 0.0 ? uRimA : uRimB)*fr*uRim*0.7;
  c *= 1.0 + uFlash;
  o = vec4(c, 1.0);
}`;
// rim outline + halo around everything drawn (coverage blurred outward)
const COMP_FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uTex; uniform vec2 uRes; uniform vec3 uLine, uHalo; uniform float uOutline, uGlow, uBright, uAlpha;
void main(){
  vec4 c = texture(uTex, vUv);
  vec2 px = 1.0/uRes;
  float a1 = 0.0, a2 = 0.0, a3 = 0.0;
  for(int i = 0; i < 16; i++){
    float an = float(i)*0.3927; vec2 d = vec2(cos(an), sin(an));
    a1 += texture(uTex, vUv + d*px*2.5).a; a2 += texture(uTex, vUv + d*px*7.0).a; a3 += texture(uTex, vUv + d*px*18.0).a;
  }
  a1 /= 16.0; a2 /= 16.0; a3 /= 16.0;
  float line = clamp(a1 - c.a, 0.0, 1.0)*2.2 + clamp(a2 - c.a, 0.0, 1.0)*0.6;
  float halo = clamp(a3 - c.a*0.7, 0.0, 1.0);
  // the inner edge of the silhouette glows too
  float inner = clamp(c.a - a1, 0.0, 1.0)*1.5;
  vec3 col = c.rgb*uBright + uLine*(line + inner)*uOutline + uHalo*halo*uGlow*0.6;
  float al = max(c.a, clamp((line + halo)*0.8, 0.0, 1.0));
  o = uAlpha > 0.5 ? vec4(col, al) : vec4(col, 1.0);
}`;

function persp(fov, asp, n, f) { const t = 1 / Math.tan(fov / 2); return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]; }
function mul(a, b) { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; }
function rotY(t) { const c = Math.cos(t), s = Math.sin(t); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; }
function rotX(t) { const c = Math.cos(t), s = Math.sin(t); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; }
function trans(x, y, z, k = 1) { return [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, x, y, z, 1]; }
const hsv0 = (h, s, v) => [5, 3, 1].map((n) => { const q = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(q, 4 - q, 1)); });

const BUST = modelIndex('bust');
const MASKS = MODEL_NAMES.map((n, i) => [n, i]).filter(([n]) => n.startsWith('Mask: '));
const MASK_NAMES = MASKS.map(([n]) => n.slice(6));
const SLOT_OPTS = ['Off', 'Random (changes every N beats)', ...MASK_NAMES];
const mi = (name) => 2 + MASK_NAMES.indexOf(name);
const SLOTS = 6;

class BustMasks {
  constructor(gl) {
    this.gl = gl; this.t = 0; this.error = null;
    this.prog = new Program(gl, VS, FS, 'bust-masks');
    this.comp = new Program(gl, FULLSCREEN_VS, COMP_FS, 'bust-masks-comp');
    this.meshes = new Map(); // model index -> {vao, count, bufs} | 'loading'
    this.rot = 0; this.rotFrom = 0; this.rotTo = 0; this.stepT = 1; this.lastStep = null;
    this.rnd = new Array(SLOTS).fill(0).map((_, i) => MASKS[(i * 5) % MASKS.length][1]); this.lastRoll = null;
  }
  _mesh(i) {
    const m = this.meshes.get(i);
    if (m) return m === 'loading' ? null : m;
    this.meshes.set(i, 'loading');
    loadModel(i).then((d) => {
      const gl = this.gl, vao = gl.createVertexArray(), bufs = [gl.createBuffer(), gl.createBuffer(), gl.createBuffer(), gl.createBuffer()];
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufs[0]); gl.bufferData(gl.ARRAY_BUFFER, d.V, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufs[1]); gl.bufferData(gl.ARRAY_BUFFER, d.N, gl.STATIC_DRAW); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
      if (d.C) { gl.bindBuffer(gl.ARRAY_BUFFER, bufs[3]); gl.bufferData(gl.ARRAY_BUFFER, d.C, gl.STATIC_DRAW); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, 0, 0); }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufs[2]); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, d.F, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      this.meshes.set(i, { vao, bufs, count: d.F.length, col: !!d.C });
    }).catch((e) => { this.error = 'model: ' + e.message; });
    return null;
  }
  _draw(mesh, M) {
    const gl = this.gl, pr = this.prog;
    gl.uniformMatrix4fv(pr.u('uM'), false, M);
    gl.bindVertexArray(mesh.vao);
    if (!mesh.col) gl.vertexAttrib4f(2, 1, 1, 1, 1);
    gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(null);
  }
  step(prm, a, dt, time, quad, target, hsv = hsv0) {
    const gl = this.gl, w = target.w, h = target.h;
    if (this.error) throw new Error(this.error);
    const sp = prm.speed ?? 1, react = prm.react ?? 1;
    this.t += dt * sp;
    // the mask slots in use
    const slots = [];
    for (let i = 0; i < SLOTS; i++) { const v = Math.round(prm['m' + (i + 1)] ?? 0); if (v > 0) slots.push({ i, v }); }
    const n = slots.length;
    const every = Math.max(1, Math.round(prm.every ?? 4)), beat = Math.floor((a.clock ?? 0) / every);
    // random slots pick a new mask every N beats (only the ones not on the face)
    const roll = Math.floor((a.clock ?? 0) / Math.max(1, Math.round(prm.rollEvery ?? 16)));
    if (roll !== this.lastRoll) { if (this.lastRoll !== null) for (let i = 0; i < SLOTS; i++) if (Math.random() < 0.6) this.rnd[i] = MASKS[Math.floor(Math.random() * MASKS.length)][1]; this.lastRoll = roll; }
    // carousel: steps on the beat, spins, or stands still
    const motion = Math.round(prm.motion ?? 0), slot = n ? (Math.PI * 2) / n : 0;
    if (motion === 0) {
      if (this.lastStep === null) this.lastStep = beat;
      if (beat !== this.lastStep) { this.rotFrom = this.rot; const sgn = Math.round(prm.dir ?? 1) ? 1 : -1; this.rotTo = slot ? Math.round((this.rotTo + slot * sgn) / slot) * slot : 0; this.stepT = 0; this.lastStep = beat; }
      this.stepT = Math.min(1, this.stepT + dt / Math.max(0.05, prm.glide ?? 0.9));
      const e = this.stepT < 0.5 ? 4 * this.stepT ** 3 : 1 - (-2 * this.stepT + 2) ** 3 / 2;
      this.rot = this.rotFrom + (this.rotTo - this.rotFrom) * e;
    } else if (motion === 1) { this.rot += dt * sp * (prm.spin ?? 0.4) * (1 + (a.bass || 0) * react); this.rotTo = this.rot; }

    if (!this.fb) this.fb = new FBO(gl, w, h); else this.fb.resize(w, h);
    if (!this.db || this.dbW !== w || this.dbH !== h) {
      if (this.db) gl.deleteRenderbuffer(this.db);
      this.db = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, this.db); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); this.dbW = w; this.dbH = h;
    }
    this.fb.bind();
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.db);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);

    const kick = Math.exp(-(a.kickT ?? 9) / 0.15) * (prm.kick ?? 0.4) * react;
    const hue = (prm.hue ?? 0.95) + Math.sin(this.t * 0.25) * 0.04 * react;
    const rimA = hsv(hue, 0.85, 1, prm.hue), rimB = hsv(prm.hueB ?? 0.62, 0.55, 1);
    const yaw = ((prm.angle ?? 0) * Math.PI) / 180 + Math.sin(this.t * 0.2) * 0.12 * (prm.sway ?? 1);
    const zoom = prm.zoom ?? 1, cam = [0, 0, 4.6 / zoom];
    const VP = mul(persp(0.62, w / h, 0.1, 30), mul(trans(0, -(prm.y ?? 0.15), -cam[2]), rotX(((prm.tilt ?? 4) * Math.PI) / 180)));
    const pr = this.prog.use();
    gl.uniformMatrix4fv(pr.u('uVP'), false, VP);
    pr.f3('uCam', ...cam).f3('uRimA', ...rimA).f3('uRimB', ...rimB).f1('uFlash', kick * 0.5);
    const root = rotY(yaw);
    // the bust
    const body = this._mesh(Math.round(prm.model ?? BUST));
    if (body) {
      const g = (prm.body ?? 0.55);
      pr.f3('uBase', 0.3 * g, 0.36 * g, 0.62 * g).f1('uMetal', 0.4).f1('uUseCol', 0).f1('uSpec', 0.5).f1('uRim', (prm.rim ?? 1.2) * 0.6).f1('uSide', 0.45);
      this._draw(body, root);
    }
    // the masks around the head
    const hy = prm.headY ?? 0.42, R = prm.radius ?? 0.95, face = prm.face ?? 0.62, ms = (prm.msize ?? 1) * 0.5;
    const look = Math.round(prm.look ?? 0);
    const metal = [[0.62, 0.45, 0.28], [0.7, 0.72, 0.78], [0.5, 0.5, 0.55]][Math.min(2, look)];
    slots.forEach((s, k) => {
      const idx = s.v === 1 ? this.rnd[s.i] : MASKS[s.v - 2]?.[1];
      if (idx === undefined) return;
      const mesh = this._mesh(idx);
      if (!mesh) return;
      const th = this.rot + k * slot;
      const front = Math.max(0, Math.cos(th)) ** 8 * (prm.land ?? 1);
      const r = R + (face - R) * front;
      const bob = Math.sin(this.t * 0.9 + k * 1.7) * 0.03 * (prm.bob ?? 1) * (1 - front);
      const M = mul(root, mul(trans(Math.sin(th) * r, hy + bob, Math.cos(th) * r), mul(rotY(th), trans(0, 0, 0, ms))));
      if (look === 3) pr.f3('uBase', 0.6, 0.6, 0.6).f1('uMetal', 0).f1('uUseCol', mesh.col ? 1 : 0);
      else pr.f3('uBase', ...metal).f1('uMetal', 1).f1('uUseCol', 0);
      pr.f1('uSpec', 1.2).f1('uRim', (prm.rim ?? 1.2) * 0.7).f1('uSide', 1);
      this._draw(mesh, M);
    });
    gl.disable(gl.DEPTH_TEST);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, null);

    target.bind(); gl.viewport(0, 0, w, h);
    const lineCol = hsv(hue, 0.35 * (1 - (a.level || 0) * 0.5 * react), 1);
    this.comp.use().tex('uTex', 0, this.fb.tex).f2('uRes', w, h).f3('uLine', ...lineCol).f3('uHalo', ...rimA)
      .f1('uOutline', (prm.outline ?? 1) * (1 + kick)).f1('uGlow', prm.glow ?? 1).f1('uBright', (prm.bright ?? 1.1) * (1 + (a.level || 0) * 0.2 * react))
      .f1('uAlpha', prm.alpha ? 1 : 0);
    quad.draw();
  }
  dispose() {
    const gl = this.gl;
    this.prog.dispose(); this.comp.dispose(); this.fb?.dispose();
    for (const m of this.meshes.values()) if (m && m !== 'loading') { for (const b of m.bufs) gl.deleteBuffer(b); gl.deleteVertexArray(m.vao); }
    if (this.db) gl.deleteRenderbuffer(this.db);
  }
}

export const BUST_MASKS_GENERATOR = {
  id: 'v_bustmasks', name: 'Bust & Masks (masks circling a rim-lit 3D bust)', particles: true,
  create: (gl) => new BustMasks(gl),
  params: [
    OPT('m1', 'Mask 1', SLOT_OPTS, mi('Bronze face')), OPT('m2', 'Mask 2', SLOT_OPTS, mi('Silver filigree')), OPT('m3', 'Mask 3', SLOT_OPTS, mi('Stone spirit')),
    OPT('m4', 'Mask 4', SLOT_OPTS, mi('Plague doctor')), OPT('m5', 'Mask 5', SLOT_OPTS, 0), OPT('m6', 'Mask 6', SLOT_OPTS, 0),
    OPT('motion', 'Carousel', ['Step on the beat', 'Continuous spin', 'Still'], 0), P('every', 'Step every N beats', 1, 32, 4, { int: true }),
    P('glide', 'Step glide time (s)', 0.05, 3, 0.9), OPT('dir', 'Direction', ['Right to left', 'Left to right'], 1), P('spin', 'Spin speed', -2, 2, 0.4),
    P('land', 'Mask settles on the face', 0, 1, 1), P('radius', 'Orbit radius', 0.6, 2, 0.95), P('msize', 'Mask size', 0.4, 2, 1),
    P('rollEvery', 'Random masks change every N beats', 1, 64, 16, { int: true }),
    OPT('look', 'Mask look', ['Bronze metal', 'Silver metal', 'Dark steel', 'Original colours'], 0),
    P('hue', 'Rim / left light colour', 0, 1, 0.95), P('hueB', 'Right light colour', 0, 1, 0.62), P('outline', 'Rim outline', 0, 3, 1), P('glow', 'Halo', 0, 3, 1),
    P('rim', 'Side light', 0, 3, 1.2), P('body', 'Bust brightness', 0, 2, 0.55), P('kick', 'Flash on kick', 0, 2, 0.4),
    P('angle', 'Turn (°)', -90, 90, 0), P('sway', 'Sway', 0, 2, 1), P('bob', 'Mask float', 0, 2, 1), P('tilt', 'Camera tilt (°)', -20, 30, 4),
    P('zoom', 'Zoom', 0.5, 2.5, 1), P('y', 'Height', -1, 1, 0.15), P('headY', 'Head height (other models)', -1, 1, 0.42), P('face', 'Face distance (other models)', 0.2, 1.2, 0.62),
    OPT('model', 'Figure model', MODEL_NAMES, BUST), P('react', 'Music reaction', 0, 2, 1), P('speed', 'Speed', 0, 3, 1), P('bright', 'Brightness', 0.3, 3, 1.1),
  ],
};
