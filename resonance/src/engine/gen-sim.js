// Generators that run their own simulation (def.create(gl) -> { step(prm, a, dt, time, quad, target, hsv), dispose() }).
import { Program, FBO, FULLSCREEN_VS } from './gl.js';
import { HumanBody, BODY_MODELS, RIGGED_IDX, staticParams } from './body3d.js';

const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const SEC = (sec, list) => list.map((q) => ({ ...q, sec }));
const OPT = (key, label, options, value = 0, extra = {}) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]), ...extra });
// a trigger choice gets "Off" listed first; its value comes after the others, so saved shows keep their choice
const OFF = (d) => ({ ...d, max: d.options.length, options: [[d.options.length, 'Off'], ...d.options] });

// seeded random (mulberry32)
export function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// audio triggers shared by the generators: kick / beat / drop / timer
export class Trigger {
  constructor() { this.kn = -1; this.bn = -1; this.dr = 0; this.t = 0; }
  // mode 0 kick, 1 every beat, 2 every 2 beats, 3 every 4 beats, 4 drop, 5 timer
  hit(mode, a, dt, interval) {
    const kn = a.kickN || 0, bn = Math.floor(a.clock || 0), dr = a.drop || 0;
    let h = false;
    if (mode === 0) h = this.kn >= 0 && kn !== this.kn;
    else if (mode >= 1 && mode <= 3) { const d = [1, 2, 4][mode - 1]; h = this.bn >= 0 && Math.floor(bn / d) !== Math.floor(this.bn / d); }
    else if (mode === 4) h = dr > this.dr + 0.5;
    this.t += dt;
    if (mode === 5 && this.t >= interval) h = true;
    if (h) this.t = 0;
    this.kn = kn; this.bn = bn; this.dr = dr;
    return h;
  }
}

// ------------------------------------------------------------------ Lichtenberg discharges
const LB_VS = `#version 300 es
in vec2 aPos; in vec2 aUv; in vec2 aSt;
uniform vec4 uArea;   // x0, y0, w, h in clip space
out vec2 vA; out vec2 vB;
void main(){ vA = aUv; vB = aSt; gl_Position = vec4(uArea.xy + aPos*uArea.zw, 0.0, 1.0); }`;
const LB_FS = `#version 300 es
precision highp float;
in vec2 vA; in vec2 vB;     // vA: across (-1..1), core ratio; vB: birth time, brightness
out vec4 o;
uniform float uNow, uCool, uFlash, uGlow, uSteady, uLive;
uniform vec3 uCol, uHot;
void main(){
  if(vB.x > uNow) discard;
  float x = abs(vA.x), cr = vA.y;
  float core = 1.0 - smoothstep(cr*0.55, cr, x);
  float glow = exp(-x*x*6.0)*(1.0 - core)*uGlow;
  float inten = (core + glow*0.6)*vB.y;
  float age = uNow - vB.x;
  float flash = uLive*exp(-age*uCool)*uFlash;
  vec3 c = uCol*inten*uSteady + uHot*inten*flash*(0.55 + 0.9*exp(-age*uCool*4.0));
  o = vec4(c, 1.0); }`;
const FADE_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform float uK; void main(){ o = vec4(0.0, 0.0, 0.0, uK); }`;
const COPY_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uT; uniform float uB; uniform vec4 uFrame; uniform vec2 uRes; uniform vec3 uFc;
void main(){
  vec3 c = texture(uT, vUv).rgb*uB;
  vec2 p = vUv*uRes;
  vec2 lo = uFrame.xy, hi = uFrame.xy + uFrame.zw;
  float fr = 0.0;
  if(uFrame.z > 0.0){
    float dx = min(abs(p.x - lo.x), abs(p.x - hi.x)), dy = min(abs(p.y - lo.y), abs(p.y - hi.y));
    bool inx = p.x > lo.x - 1.0 && p.x < hi.x + 1.0, iny = p.y > lo.y - 1.0 && p.y < hi.y + 1.0;
    fr = max(inx ? smoothstep(1.2, 0.3, dy) : 0.0, iny ? smoothstep(1.2, 0.3, dx) : 0.0); }
  o = vec4(c + uFc*fr, 1.0); }`;

class Lichtenberg {
  constructor(gl) {
    this.gl = gl;
    this.prog = new Program(gl, LB_VS, LB_FS, 'lichtenberg');
    this.fade = new Program(gl, FULLSCREEN_VS, FADE_FS, 'lbfade');
    this.copy = new Program(gl, FULLSCREEN_VS, COPY_FS, 'lbcopy');
    this.vao = gl.createVertexArray();
    this.buf = gl.createBuffer();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 2, gl.FLOAT, false, 24, i * 8); }
    gl.bindVertexArray(null);
    this.n = 0;          // vertices of the live strike
    this.age = 0; this.live = false; this.dur = 0;
    this.trig = new Trigger();
    this.seed = 1; this.first = true;
    this.acc = null;
  }

  // grow one discharge: branching random walkers in area units (0..1, square area), quads with soft edges
  build(prm, areaPx, asp = 1) {
    const R = rng(this.seed++ * 7919 + 13);
    const step = 0.0045 / Math.max(0.3, prm.fine);
    const grow = Math.max(0.05, prm.grow);
    const mainSteps = Math.round(260 * prm.reach * 0.0045 / step);
    const dtStep = grow / mainSteps;
    const px = 1 / areaPx;                       // one pixel in area units
    const verts = [];
    const maxSeg = 60000 * Math.min(1.5, Math.max(0.2, prm.amount));
    let segs = 0;
    // start point
    let x, y, ang;
    const st = Math.round(prm.start);
    if (st === 1) { x = asp / 2; y = 0.5; ang = R() * Math.PI * 2; }
    else if (st === 2) { x = (0.15 + R() * 0.7) * asp; y = 0.15 + R() * 0.7; ang = R() * Math.PI * 2; }
    else {
      const side = Math.floor(R() * 4), u = 0.05 + R() * 0.9;
      [x, y, ang] = [[u * asp, 1, -Math.PI / 2], [u * asp, 0, Math.PI / 2], [0, u, 0], [asp, u, Math.PI]][side];
      ang += (R() - 0.5) * 0.9;
    }
    const W = [{ x, y, a: ang, a0: ang, d: 0, life: mainSteps, left: mainSteps, t: 0, w: prm.thick * 2.6 }];
    const quad = (x0, y0, x1, y1, w, t, b) => {
      const hw = w * (1 + 5 * prm.glow * Math.max(0, Math.min(1, (w - 1.2) / 1.5))) * 0.5 + 0.6;   // half width incl. glow, px
      const cr = (w * 0.5 + 0.35) / hw;
      let nx = -(y1 - y0), ny = x1 - x0; const l = Math.hypot(nx, ny) || 1; nx = nx / l * hw * px; ny = ny / l * hw * px;
      // extend along the segment a little so joints have no gaps
      const ex = (x1 - x0) / l * hw * px * 0.5, ey = (y1 - y0) / l * hw * px * 0.5;
      const A = [x0 - ex + nx, y0 - ey + ny], B = [x0 - ex - nx, y0 - ey - ny], C = [x1 + ex + nx, y1 + ey + ny], D = [x1 + ex - nx, y1 + ey - ny];
      verts.push(A[0], A[1], 1, cr, t, b, B[0], B[1], -1, cr, t, b, C[0], C[1], 1, cr, t, b,
        C[0], C[1], 1, cr, t, b, B[0], B[1], -1, cr, t, b, D[0], D[1], -1, cr, t, b);
    };
    const branchP = 0.06 + 0.3 * prm.branches;
    while (W.length && segs < maxSeg) {
      const k = W.pop();
      while (k.left > 0 && segs < maxSeg) {
        const jit = k.d === 0 ? 0.75 : k.d < 2 ? 0.85 : 1.0;
        k.a += (R() - 0.5) * jit + (k.a0 - k.a) * (k.d === 0 ? 0.06 : 0.02);
        const sl = step * (0.6 + 0.8 * R());
        const nx = k.x + Math.cos(k.a) * sl, ny = k.y + Math.sin(k.a) * sl;
        if (nx < 0 || nx > asp || ny < 0 || ny > 1) break;
        const f = k.left / k.life;                       // tapers toward the tip
        const w = Math.max(0.5, k.w * (0.5 + 0.5 * f));
        quad(k.x, k.y, nx, ny, w, k.t, Math.min(1.2, 0.3 + 0.32 * w));
        segs++;
        k.x = nx; k.y = ny; k.t += dtStep * (0.8 + 0.4 * R()); k.left--;
        // side branches: more of them deeper in the tree, shorter each generation
        if (k.d < 11 && R() < branchP * (k.d === 0 ? 0.5 : k.d < 2 ? 0.7 : 1)) {
          const side = R() < 0.5 ? -1 : 1;
          const thick = k.d === 0 && R() < 0.08 ? 0.7 : 0.42;   // now and then the main channel splits
          const life = Math.round(Math.min(k.left, k.life * 0.8) * (k.d === 0 ? 0.1 + 0.45 * R() : 0.08 + 0.4 * R())) + 3;
          const a0 = k.a + side * (0.35 + 0.8 * R());
          W.push({ x: k.x, y: k.y, a: a0, a0, d: k.d + (thick > 0.6 ? 0.5 : 1), life, left: life, t: k.t, w: Math.max(0.5, k.w * thick) });
        }
      }
    }
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    this.n = verts.length / 6;
    this.dur = grow * 1.6;
  }

  draw(target, area, now, live, prm, hsv) {
    const gl = this.gl;
    target.bind();
    gl.enable(gl.BLEND); gl.blendEquation(gl.MAX); gl.blendFunc(gl.ONE, gl.ONE);
    const col = hsv(prm.hue, prm.sat, prm.bright);
    const hot = hsv(prm.hue, prm.sat * 0.4, 1);
    this.prog.use().f4('uArea', area[0], area[1], area[2], area[3]).f1('uNow', now).f1('uCool', 3 / Math.max(0.05, prm.cool))
      .f1('uFlash', prm.flash).f1('uGlow', prm.glow).f1('uSteady', live ? 0.0 : 0.6).f1('uLive', live ? 1 : 0)
      .f3('uCol', col[0], col[1], col[2]).f3('uHot', hot[0], hot[1], hot[2]);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, this.n);
    gl.bindVertexArray(null);
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
  }

  step(prm, a, dt, time, quad, target, hsv) {
    const gl = this.gl;
    const w = target.w, h = target.h;
    if (!this.acc) this.acc = new FBO(gl, w, h);
    if (this.acc.w !== w || this.acc.h !== h) { this.acc.resize(w, h); this.acc.clear(); }
    // area: centred square or the whole frame (with a margin)
    const sq = prm.area < 0.5;
    const mg = prm.margin;
    const aw = sq ? h * (1 - 2 * mg) : w * (1 - 2 * mg), ah = h * (1 - 2 * mg);
    const ax = (w - aw) / 2, ay = (h - ah) / 2;
    const asp = aw / ah;
    const area = [ax / w * 2 - 1, ay / h * 2 - 1, aw / w * 2 / asp, ah / h * 2];
    const D = Math.min(dt, 0.1) * (prm.speed ?? 1);
    // clear on request
    if (prm.clear >= 0.5 && !this._cl) { this.acc.clear(); this._cl = true; } else if (prm.clear < 0.5) this._cl = false;
    const fire = this.trig.hit(Math.round(prm.trigger), a, D, prm.interval) || this.first;
    this.first = false;
    if (fire) {
      if (this.live) this.bake(area, prm, hsv);
      this.build(prm, ah, asp);
      this.age = 0; this.live = true;
    }
    if (this.live) { this.age += D; if (this.age > this.dur + prm.cool * 1.2) { this.bake(area, prm, hsv); this.live = false; } }
    // output: the stored trees + frame, then the live strike on top
    target.bind();
    this.copy.use().tex('uT', 0, this.acc.tex).f1('uB', 1).f2('uRes', w, h).f4('uFrame', prm.frame > 0 ? ax : 0, ay, prm.frame > 0 ? aw : 0, ah)
      .f3('uFc', 0.32 * prm.frame, 0.34 * prm.frame, 0.38 * prm.frame);
    quad.draw();
    if (this.live) this.draw(target, area, this.age, true, prm, hsv);
  }

  bake(area, prm, hsv) {
    const gl = this.gl;
    // older trees fade a little with every new one
    this.acc.bind();
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.fade.use().f1('uK', 1 - prm.persist);
    // quad is not stored here: draw a fullscreen triangle pair through the copy VAO-less path
    this._fsq ||= (() => { const vao = gl.createVertexArray(); gl.bindVertexArray(vao); const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null); return vao; })();
    gl.bindVertexArray(this._fsq); gl.drawArrays(gl.TRIANGLES, 0, 6); gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    this.draw(this.acc, area, 1e9, false, prm, hsv);
  }

  dispose() {
    const gl = this.gl;
    this.prog.dispose(); this.fade.dispose(); this.copy.dispose();
    gl.deleteBuffer(this.buf); gl.deleteVertexArray(this.vao);
    if (this._fsq) gl.deleteVertexArray(this._fsq);
    this.acc?.dispose();
  }
}

export const LICHTENBERG_GENERATOR = {
  id: 'lichtenberg', name: 'Lichtenberg (branching discharges)', particles: true, onBlack: true,
  create: (gl) => new Lichtenberg(gl),
  params: [
    OFF(OPT('trigger', 'New discharge on', ['Kick', 'Every beat', 'Every 2 beats', 'Every 4 beats', 'Drop', 'Timer'], 3, { sec: 'Trigger' })),
    P('interval', 'Timer (s)', 0.3, 10, 2.5, { sec: 'Trigger' }),
    OPT('start', 'Starts from', ['Edges', 'Centre', 'Anywhere'], 0, { sec: 'Trigger' }),
    P('grow', 'Grow time (s)', 0.1, 3, 0.7, { sec: 'Shape' }),
    P('reach', 'Reach', 0.3, 2, 1.1, { sec: 'Shape' }),
    P('branches', 'Branching', 0, 1, 0.6, { sec: 'Shape' }),
    P('amount', 'Detail', 0.2, 1.5, 1, { sec: 'Shape' }),
    P('fine', 'Fineness', 0.4, 2, 1, { sec: 'Shape' }),
    P('thick', 'Main channel', 0.3, 3, 1.2, { sec: 'Shape' }),
    P('flash', 'Flash', 0, 3, 1.4, { sec: 'Light' }),
    P('cool', 'Cool down (s)', 0.1, 4, 0.9, { sec: 'Light' }),
    P('glow', 'Glow', 0, 2, 0.8, { sec: 'Light' }),
    P('persist', 'Old trees stay', 0, 1, 0.85, { sec: 'Light' }),
    P('hue', 'Colour', 0, 1, 0.6, { sec: 'Look' }), P('sat', 'Saturation', 0, 1, 0.28, { sec: 'Look' }), P('bright', 'Brightness', 0, 2, 1, { sec: 'Look' }),
    OPT('area', 'Area', ['Square (centred)', 'Full frame'], 0, { sec: 'Look' }),
    P('margin', 'Margin', 0, 0.2, 0.05, { sec: 'Look' }),
    P('frame', 'Frame line', 0, 1, 0.6, { sec: 'Look' }),
    OPT('clear', 'Clear', ['Keep', 'Clear now'], 0, { sec: 'Look' }),
  ],
};


// ------------------------------------------------------------------ Pulse shapes (red particles that form shapes on the beat)
const PT_VS = `#version 300 es
in vec2 aPos; in vec2 aUv;
uniform vec2 uScale; uniform float uSize;
out float vA;
void main(){ vA = aUv.x; gl_Position = vec4(aPos*uScale, 0.0, 1.0); gl_PointSize = uSize; }`;
const PT_FS = `#version 300 es
precision highp float; in float vA; out vec4 o; uniform vec3 uCol; uniform float uPt;
void main(){ float a = vA; if(uPt > 0.5){ vec2 d = gl_PointCoord - 0.5; a *= smoothstep(0.5, 0.2, length(d)); } o = vec4(uCol*a, 1.0); }`;
const PULSE_OUT = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o;
uniform sampler2D uT; uniform float uGlow, uFade; uniform vec2 uRes; uniform vec4 uSq[6]; uniform float uSqN; uniform vec3 uCol;
void main(){
  float I = texture(uT, vUv).r;
  float g = textureLod(uT, vUv, 2.5).r*0.35 + textureLod(uT, vUv, 4.5).r*0.3 + textureLod(uT, vUv, 6.0).r*0.15;
  // one colour: intensity tone-mapped so dense areas become solid colour, never white
  vec3 c = uCol*(1.0 - exp(-I*2.2)) + uCol*(1.0 - exp(-g*uGlow*1.5))*0.8;
  // small white HUD squares
  vec2 p = vUv*uRes; float w = 0.0;
  for(int i = 0; i < 6; i++){ if(float(i) >= uSqN) break; vec4 s = uSq[i]; vec2 d = abs(p - s.xy);
    w = max(w, step(max(d.x, d.y), s.z)*step(s.z - 1.0, max(d.x, d.y))*s.w); }
  o = vec4(c + vec3(w*0.85), 1.0); }`;
const DECAY_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform float uK; void main(){ o = vec4(0.0, 0.0, 0.0, uK); }`;

function fsQuad(gl) { const vao = gl.createVertexArray(); gl.bindVertexArray(vao); const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null); return vao; }

class PulseShapes {
  constructor(gl) {
    this.gl = gl;
    this.pt = new Program(gl, PT_VS, PT_FS, 'pulse');
    this.out = new Program(gl, FULLSCREEN_VS, PULSE_OUT, 'pulseout');
    this.dec = new Program(gl, FULLSCREEN_VS, DECAY_FS, 'pulsedecay');
    this.fsq = fsQuad(gl);
    this.vao = gl.createVertexArray(); this.buf = gl.createBuffer();
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 12, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 12, 8);
    gl.bindVertexArray(null);
    this.N = 0; this.R = rng(7);
    this.mode = 0; this.trig = new Trigger(); this.t = 0; this.sqs = []; this.sqT = 0; this.order = 0;
    this.acc = null;
  }
  alloc(n) {
    this.N = n;
    this.x = new Float32Array(n); this.y = new Float32Array(n); this.vx = new Float32Array(n); this.vy = new Float32Array(n);
    this.tx = new Float32Array(n); this.ty = new Float32Array(n); this.r1 = new Float32Array(n); this.r2 = new Float32Array(n); this.on = new Float32Array(n);
    const R = this.R;
    for (let i = 0; i < n; i++) { this.x[i] = (R() - 0.5) * 2; this.y[i] = (R() - 0.5) * 2; this.r1[i] = R(); this.r2[i] = R(); }
    this.lines = new Float32Array(n * 6 * 2);
    this.retarget(true);
  }
  // shapes, in units of the shape half-size (−1..1)
  retarget(all) {
    const R = this.R, n = this.N, m = this.mode;
    const sq = (u, v) => { const e = Math.floor(u * 4), t = (u * 4 % 1) * 2 - 1; return e === 0 ? [t, -1] : e === 1 ? [1, t] : e === 2 ? [-t, 1] : [-1, -t]; };
    this.blobSeed = R() * 100;
    for (let i = 0; i < n; i++) {
      let px = 0, py = 0, on = 1;
      if (m === 0) {           // filled square, hollow (sparse) centre
        const r = Math.pow(R(), 0.28), [bx, by] = sq(R(), 0); px = bx * r; py = by * r;
      } else if (m === 1) {    // scribbles: a few long trails only
        on = i % 160 === 0 ? 1 : 0; px = (R() - 0.5) * 1.8; py = (R() - 0.5) * 1.8;
      } else if (m === 2) {    // dotted outline with busy corners
        const [bx, by] = sq(R(), 0); const j = (R() - 0.5) * 0.025; px = bx * (1 + j); py = by * (1 + j); on = R() < 0.18 ? 1 : 0;
      } else if (m === 3) {    // filled noisy blob
        const a = R() * Math.PI * 2, rr = Math.sqrt(R());
        const edge = 0.82 + 0.12 * Math.sin(a * 3 + this.blobSeed) + 0.07 * Math.sin(a * 7 + this.blobSeed * 2) + 0.04 * Math.sin(a * 13);
        px = Math.cos(a) * rr * edge; py = Math.sin(a) * rr * edge;
      } else if (m === 4) {    // thick double frame
        const [bx, by] = sq(R(), 0); const k = R() < 0.55 ? 1 : 0.94; const j = (R() - 0.5) * 0.014; px = bx * (k + j); py = by * (k + j);
      } else {                 // dissolve: almost nothing left, a few dots drifting
        on = R() < 0.03 ? 1 : 0; px = (R() - 0.5) * 2.2; py = (R() - 0.5) * 2.2;
      }
      this.tx[i] = px; this.ty[i] = py; this.on[i] = on;
    }
  }
  step(prm, a, dt, time, quad, target, hsv) {
    const gl = this.gl, w = target.w, h = target.h;
    const want = Math.round(4000 + prm.count * 36000);
    if (want !== this.N) this.alloc(want);
    if (!this.acc || this.acc.w !== w || this.acc.h !== h) {
      this.acc?.dispose(); this.acc = new FBO(gl, w, h);
      gl.bindTexture(gl.TEXTURE_2D, this.acc.tex); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    }
    const D = Math.min(dt, 1 / 20) * (prm.speed ?? 1);
    this.t += D;
    // shape change on the beat (or fixed shape)
    const auto = Math.round(prm.sequence);
    if (prm.shape > 0.5) { const m = Math.round(prm.shape) - 1; if (m !== this.mode) { this.mode = m; this.retarget(); } }
    else if (this.trig.hit([0, 3, 2, 1, 4, 5][auto], a, D, prm.interval)) {
      const seq = [0, 1, 3, 2, 4, 1, 5, 3];
      this.order = (this.order + 1) % seq.length;
      this.mode = prm.randomOrder > 0.5 ? Math.floor(this.R() * 6) : seq[this.order];
      this.retarget();
      // the burst: everything gets kicked outward a bit
      for (let i = 0; i < this.N; i++) { this.vx[i] += this.x[i] * prm.burst * 2.5 * (0.5 + this.r1[i]); this.vy[i] += this.y[i] * prm.burst * 2.5 * (0.5 + this.r2[i]); }
    }
    // physics: spring to target + curl-ish wobble; scribble pens wander fast between targets
    const k = 30 * prm.pull, damp = Math.exp(-D * 5), wob = prm.wobble, T = this.t;
    const kick = Math.exp(-(a.kickT ?? 9) * 6) * prm.kick, bass = (a.bass || 0) * prm.bassSize;
    const sc = 1 + bass * 0.25 + kick * 0.08;
    const L = this.lines; let li = 0;
    const asp = w / h, size = prm.size;
    const sx = size / asp, sy = size;
    const scrib = this.mode === 1;
    for (let i = 0; i < this.N; i++) {
      const ox = this.x[i], oy = this.y[i];
      let txx = this.tx[i] * sc, tyy = this.ty[i] * sc;
      if (scrib && this.on[i] > 0) {   // pens: chase a target that keeps moving, so they draw loops
        const ph = T * (0.6 + this.r1[i]) * prm.scribble + this.r2[i] * 50;
        txx = (Math.sin(ph * 1.3) * 0.7 + Math.sin(ph * 2.9 + 1) * 0.3) * 0.95; tyy = (Math.cos(ph * 1.1) * 0.7 + Math.sin(ph * 3.3) * 0.3) * 0.95;
        txx = Math.max(-1, Math.min(1, txx * 1.3)); tyy = Math.max(-1, Math.min(1, tyy * 1.3));
      }
      const nx = Math.sin(oy * 7 + T * 1.3 + this.r1[i] * 6) * wob, ny = Math.cos(ox * 7 - T * 1.1 + this.r2[i] * 6) * wob;
      this.vx[i] = (this.vx[i] + ((txx - ox) * k + nx) * D) * damp;
      this.vy[i] = (this.vy[i] + ((tyy - oy) * k + ny) * D) * damp;
      this.x[i] = ox + this.vx[i] * D; this.y[i] = oy + this.vy[i] * D;
      const vis = this.on[i] * (0.65 + 0.35 * this.r1[i]);
      // a line from last to this position (shows as a streak when it moves, a dot when it rests)
      L[li++] = ox * sx; L[li++] = oy * sy; L[li++] = vis; L[li++] = this.x[i] * sx; L[li++] = this.y[i] * sy; L[li++] = vis;
    }
    // draw into the trail buffer
    this.acc.bind();
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.dec.use().f1('uK', 1 - Math.pow(prm.trail, D * 60) * (scrib ? 1 : 1));
    gl.bindVertexArray(this.fsq); gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.blendFunc(gl.ONE, gl.ONE);
    const col = [1, 1, 1];
    const pa = prm.density * (scrib ? 1 : 0.5);
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, L.subarray(0, li), gl.DYNAMIC_DRAW);
    this.pt.use().f2('uScale', 1, 1).f1('uSize', prm.dot * (h / 1080) * 2).f3('uCol', col[0] * pa, col[1] * pa, col[2] * pa).f1('uPt', 0);
    gl.lineWidth(1);
    gl.drawArrays(gl.LINES, 0, li / 3);
    this.pt.f1('uPt', 1).f3('uCol', col[0] * pa * 0.6, col[1] * pa * 0.6, col[2] * pa * 0.6);
    gl.drawArrays(gl.POINTS, 0, li / 3);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.acc.tex); gl.generateMipmap(gl.TEXTURE_2D);
    // white HUD squares: a few, moved now and then
    this.sqT -= D;
    if (this.sqT <= 0) { this.sqT = 0.4 + this.R() * 1.5; const R = this.R; this.sqs = [];
      const n = Math.round(prm.markers); for (let i = 0; i < n; i++) this.sqs.push(w * (0.3 + 0.4 * R()), h * (0.15 + 0.7 * R()), (R() < 0.2 ? 7 : 3) * h / 1080, 1); }
    target.bind();
    const oc = hsv(prm.hue, prm.sat, prm.bright);
    this.out.use().tex('uT', 0, this.acc.tex).f1('uGlow', prm.glow).f3('uCol', oc[0], oc[1], oc[2]).f2('uRes', w, h).f1('uSqN', this.sqs.length / 4);
    const sqv = new Float32Array(24); sqv.set(this.sqs.slice(0, 24));
    gl.uniform4fv(this.out.u('uSq'), sqv);
    quad.draw();
  }
  dispose() { const gl = this.gl; this.pt.dispose(); this.out.dispose(); this.dec.dispose(); gl.deleteBuffer(this.buf); gl.deleteVertexArray(this.vao); gl.deleteVertexArray(this.fsq); this.acc?.dispose(); }
}

export const PULSE_GENERATOR = {
  id: 'pulseshapes', name: 'Pulse Shapes (particles on the beat)', particles: true, onBlack: true,
  create: (gl) => new PulseShapes(gl),
  params: [
    OPT('shape', 'Shape', ['Auto (follow the music)', 'Hollow square', 'Scribbles', 'Dotted outline', 'Blob', 'Double frame', 'Dissolve'], 0, { sec: 'Shape' }),
    OFF(OPT('sequence', 'Auto: change on', ['Kick', 'Every 4 beats', 'Every 2 beats', 'Every beat', 'Drop', 'Timer'], 1, { sec: 'Shape' })),
    P('interval', 'Timer (s)', 0.3, 10, 2, { sec: 'Shape' }),
    OPT('randomOrder', 'Order', ['Sequence', 'Random'], 0, { sec: 'Shape' }),
    P('size', 'Size', 0.1, 0.9, 0.33, { sec: 'Shape' }),
    P('count', 'Particles', 0, 1, 0.6, { sec: 'Particles' }),
    P('pull', 'Snap to shape', 0.05, 2, 0.5, { sec: 'Particles' }),
    P('wobble', 'Wobble', 0, 3, 0.6, { sec: 'Particles' }),
    P('scribble', 'Scribble speed', 0.1, 4, 1.2, { sec: 'Particles' }),
    P('trail', 'Trails', 0, 0.99, 0.82, { sec: 'Particles' }),
    P('dot', 'Dot size', 0.5, 4, 1.4, { sec: 'Particles' }),
    P('density', 'Brightness per dot', 0.05, 1, 0.35, { sec: 'Particles' }),
    P('burst', 'Burst on change', 0, 3, 1, { sec: 'Audio' }),
    P('kick', 'Kick pump', 0, 2, 1, { sec: 'Audio' }),
    P('bassSize', 'Bass grows it', 0, 2, 0.6, { sec: 'Audio' }),
    P('hue', 'Colour', 0, 1, 0.01, { sec: 'Look' }), P('sat', 'Saturation', 0, 1, 0.95, { sec: 'Look' }), P('bright', 'Brightness', 0, 2, 1, { sec: 'Look' }),
    P('glow', 'Glow', 0, 3, 0.9, { sec: 'Look' }),
    P('markers', 'White markers', 0, 6, 3, { int: true, sec: 'Look' }),
  ],
};

// ------------------------------------------------------------------ Particle web (lit tube trails around a square frame + plexus)
const TUBE_VS = `#version 300 es
in vec3 aPos; in vec3 aUv; in vec4 aSt;     // aPos: point, aUv: next point, aSt: side, width px, along 0..1, blue
uniform mat4 uVP; uniform vec2 uRes;
out float vX; out float vZ; out float vB; out float vL;
void main(){
  vec4 a = uVP*vec4(aPos, 1.0), b = uVP*vec4(aUv, 1.0);
  vec2 sa = a.xy/a.w*uRes, sb = b.xy/b.w*uRes;
  vec2 d = normalize(sb - sa + vec2(1e-5, 0.0)); vec2 n = vec2(-d.y, d.x);
  float w = aSt.y*(2.6/a.w);
  a.xy += n*aSt.x*w/uRes*a.w;
  gl_Position = a;
  vX = aSt.x; vZ = a.w; vB = aSt.w; vL = aSt.z; }`;
const TUBE_FS = `#version 300 es
precision highp float;
in float vX; in float vZ; in float vB; in float vL; out vec4 o;
uniform vec3 uCol, uBlue; uniform float uFog;
void main(){
  float x = vX, nz = sqrt(max(0.0, 1.0 - x*x));
  float dif = 0.3 + 0.7*nz*(0.6 + 0.4*(-x*0.5 + 0.5));
  float spec = pow(max(0.0, 1.0 - abs(x + 0.35)*3.0), 6.0)*0.6;
  vec3 c = mix(uCol, uBlue, vB)*dif + vec3(spec)*(1.0 - vB*0.5);
  float fog = exp(-max(0.0, vZ - 1.8)*uFog);
  c *= fog*smoothstep(0.0, 0.12, vL)*smoothstep(1.0, 0.85, vL);
  o = vec4(c, 1.0); }`;
const LINE_VS = `#version 300 es
in vec3 aPos; in vec3 aUv; uniform mat4 uVP; uniform float uPs; out float vA; out float vZ;
void main(){ vec4 p = uVP*vec4(aPos, 1.0); gl_Position = p; vA = aUv.x; vZ = p.w; gl_PointSize = uPs*aUv.y/p.w; }`;
const LINE_FS = `#version 300 es
precision highp float; in float vA; in float vZ; out vec4 o; uniform vec3 uC; uniform float uPt, uFog;
void main(){ float a = vA; if(uPt > 0.5){ vec2 d = gl_PointCoord - 0.5; a *= smoothstep(0.5, 0.0, length(d)); }
  o = vec4(uC*a*exp(-max(0.0, vZ - 1.8)*uFog), 1.0); }`;
const WEB_OUT = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uT; uniform float uGlow;
void main(){ vec3 c = texture(uT, vUv).rgb; vec3 g = textureLod(uT, vUv, 3.0).rgb*0.5 + textureLod(uT, vUv, 5.0).rgb*0.5;
  o = vec4(c + g*uGlow, 1.0); }`;

function perspective(fovy, asp, n, f) { const t = 1 / Math.tan(fovy / 2); return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]; }
function lookAt(e, c, u) {
  const z = norm3([e[0] - c[0], e[1] - c[1], e[2] - c[2]]), x = norm3(cross3(u, z)), y = cross3(z, x);
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot3(x, e), -dot3(y, e), -dot3(z, e), 1];
}
function mul4(a, b) { const o = new Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; } return o; }
const norm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export { perspective, lookAt, mul4 };

class DepthTarget {
  constructor(gl) { this.gl = gl; this.w = 0; this.h = 0; }
  size(w, h) {
    if (w === this.w && h === this.h) return;
    const gl = this.gl; this.dispose(); this.w = w; this.h = h;
    this.tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, this.rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    this.fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.rb);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  bind() { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb); gl.viewport(0, 0, this.w, this.h); }
  mips() { const gl = this.gl; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.generateMipmap(gl.TEXTURE_2D); }
  dispose() { const gl = this.gl; if (this.tex) { gl.deleteTexture(this.tex); gl.deleteRenderbuffer(this.rb); gl.deleteFramebuffer(this.fb); } this.tex = null; }
}
export { DepthTarget };

class ParticleWeb {
  constructor(gl) {
    this.gl = gl;
    this.tube = new Program(gl, TUBE_VS, TUBE_FS, 'webtube');
    this.line = new Program(gl, LINE_VS, LINE_FS, 'webline');
    this.out = new Program(gl, FULLSCREEN_VS, WEB_OUT, 'webout');
    this.rt = new DepthTarget(gl);
    this.vao = gl.createVertexArray(); this.vb = gl.createBuffer(); this.ib = gl.createBuffer();
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.vb);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 40, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 40, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 40, 24);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ib);
    gl.bindVertexArray(null);
    this.lvao = gl.createVertexArray(); this.lb = gl.createBuffer();
    gl.bindVertexArray(this.lvao); gl.bindBuffer(gl.ARRAY_BUFFER, this.lb);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.bindVertexArray(null);
    this.R = rng(3); this.t = 0; this.M = 0; this.L = 0;
  }
  alloc(M, L) {
    this.M = M; this.L = L;
    const R = this.R;
    this.P = new Float32Array(M * L * 3);       // history per trail (ring, newest at head index)
    this.head = new Int32Array(M); this.life = new Float32Array(M); this.maxLife = new Float32Array(M);
    this.wid = new Float32Array(M); this.blue = new Float32Array(M); this.sp = new Float32Array(M);
    for (let m = 0; m < M; m++) this.spawn(m, true);
    this.V = new Float32Array(M * L * 2 * 10);
    const idx = new Uint32Array(M * (L - 1) * 6); let k = 0;
    for (let m = 0; m < M; m++) for (let i = 0; i < L - 1; i++) { const a = (m * L + i) * 2; idx[k++] = a; idx[k++] = a + 1; idx[k++] = a + 2; idx[k++] = a + 2; idx[k++] = a + 1; idx[k++] = a + 3; }
    const gl = this.gl; gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW); gl.bindVertexArray(null);
    this.nIdx = k;
  }
  spawn(m, init) {
    const R = this.R, L = this.L, S = this.S || 0.8;
    // start on the square frame (with spread), random depth
    const u = R() * 4, e = Math.floor(u), t = (u % 1) * 2 - 1;
    const sp = 0.5 * (R() - 0.5) + (R() - 0.5) * 0.15;
    let x = [t, 1, -t, -1][e] * S, y = [-1, t, 1, -t][e] * S;
    x += (Math.abs(x) >= S - 1e-6 ? Math.sign(x) * sp : 0); y += (Math.abs(y) >= S - 1e-6 ? Math.sign(y) * sp : 0);
    const z = (R() - 0.5) * 0.5;
    for (let i = 0; i < L; i++) { const o = (m * L + i) * 3; this.P[o] = x; this.P[o + 1] = y; this.P[o + 2] = z; }
    this.head[m] = 0;
    this.maxLife[m] = 2 + R() * 5; this.life[m] = init ? R() * this.maxLife[m] : this.maxLife[m];
    const r = R(); this.wid[m] = r < 0.55 ? 0.8 + R() * 1.2 : r < 0.9 ? 2 + R() * 2.5 : 4.5 + R() * 3.5;
    this.blue[m] = R() < this.blueFrac ? 1 : 0;
    this.sp[m] = 0.7 + R() * 0.6;
  }
  step(prm, a, dt, time, quad, target, hsv) {
    const gl = this.gl, w = target.w, h = target.h;
    const M = Math.round(150 + prm.count * 850), L = Math.round(16 + prm.length * 48);
    this.S = prm.frame; this.blueFrac = prm.blue;
    if (M !== this.M || L !== this.L) this.alloc(M, L);
    const D = Math.min(dt, 1 / 20) * (prm.speed ?? 1);
    this.t += D; const T = this.t;
    const kick = Math.exp(-(a.kickT ?? 9) * 5) * prm.kick, bass = (a.bass || 0) * prm.bass;
    const fq = prm.curl * 2.2, S = prm.frame;
    const P = this.P;
    // move heads: ABC flow (divergence free swirl) + pull to the square frame + drift around it
    for (let m = 0; m < M; m++) {
      this.life[m] -= D;
      if (this.life[m] <= 0) { this.spawn(m); continue; }
      const ho = (m * L + this.head[m]) * 3;
      let x = P[ho], y = P[ho + 1], z = P[ho + 2];
      const ph = T * 0.15;
      const X = x * fq, Y = y * fq, Z = z * fq;
      let vx = Math.sin(Z + ph) + 0.8 * Math.cos(Y - ph * 0.7), vy = 0.9 * Math.sin(X + ph * 1.1) + Math.cos(Z), vz = 0.8 * Math.sin(Y) + 0.9 * Math.cos(X + ph);
      // nearest point on the square ring
      const c = Math.max(Math.abs(x), Math.abs(y)) || 1e-4;
      const qx = x / c * S, qy = y / c * S;
      const pull = prm.hold * 2.5;
      const v = 0.35 * this.sp[m] * (1 + kick * 2 + bass);
      // flow and circulation move it, the pull keeps it on the frame (independent of the speed)
      const ux = (vx * prm.turb - y / c * prm.circ) * v + (qx - x) * pull, uy = (vy * prm.turb + x / c * prm.circ) * v + (qy - y) * pull, uz = vz * prm.turb * 0.6 * v - z * pull;
      const nh = (this.head[m] + 1) % L; const no = (m * L + nh) * 3;
      P[no] = x + ux * D; P[no + 1] = y + uy * D; P[no + 2] = z + uz * D;
      this.head[m] = nh;
    }
    // build tube strips (oldest -> newest)
    const V = this.V; let k = 0;
    for (let m = 0; m < M; m++) {
      const lf = this.life[m] / this.maxLife[m], fade = Math.min(1, lf * 4, (1 - lf) * 8);
      const wd = this.wid[m] * prm.thick * (h / 1080) * Math.max(0.05, fade);
      for (let i = 0; i < L; i++) {
        const ci = (this.head[m] + 1 + i) % L, ni = (this.head[m] + 1 + Math.min(L - 1, i + 1)) % L, pi = (this.head[m] + i) % L;
        const o = (m * L + ci) * 3; let n = (m * L + ni) * 3;
        if (i === L - 1) n = (m * L + pi) * 3;
        const sgn = i === L - 1 ? -1 : 1;
        for (let s = -1; s <= 1; s += 2) {
          V[k++] = P[o]; V[k++] = P[o + 1]; V[k++] = P[o + 2];
          V[k++] = P[n]; V[k++] = P[n + 1]; V[k++] = P[n + 2];
          V[k++] = s * sgn; V[k++] = wd; V[k++] = i / (L - 1); V[k++] = this.blue[m];
        }
      }
    }
    // camera
    const yaw = Math.sin(T * 0.05 * prm.camMove) * 0.5 + prm.yaw * Math.PI, pitch = Math.sin(T * 0.037 * prm.camMove) * 0.2 + prm.pitch;
    const dist = 2.9 / prm.zoom;
    const eye = [Math.sin(yaw) * Math.cos(pitch) * dist, Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist];
    const VP = mul4(perspective(0.75, w / h, 0.05, 30), lookAt(eye, [0, 0, 0], [0, 1, 0]));
    this.rt.size(w, h); this.rt.bind();
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS);
    const base = hsv(prm.hue, prm.sat, prm.bright), bl = hsv(prm.blueHue, 0.85, prm.bright * 1.1);
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.vb); gl.bufferData(gl.ARRAY_BUFFER, V.subarray(0, k), gl.DYNAMIC_DRAW);
    this.tube.use();
    gl.uniformMatrix4fv(this.tube.u('uVP'), false, VP);
    this.tube.f2('uRes', w / 2, h / 2).f3('uCol', base[0], base[1], base[2]).f3('uBlue', bl[0], bl[1], bl[2]).f1('uFog', prm.fog);
    gl.drawElements(gl.TRIANGLES, this.nIdx, gl.UNSIGNED_INT, 0);
    // plexus: join nearby heads with thin lines, plus dust
    gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    const nodes = Math.min(M, Math.round(prm.plexus * 400)); const lines = [];
    const rr = prm.reach * 0.25, r2 = rr * rr;
    for (let i = 0; i < nodes; i++) {
      const a0 = (i * L + this.head[i]) * 3;
      let cn = 0;
      for (let j = i + 1; j < nodes && cn < 4; j++) {
        const b0 = (j * L + this.head[j]) * 3;
        const dx = P[a0] - P[b0], dy = P[a0 + 1] - P[b0 + 1], dz = P[a0 + 2] - P[b0 + 2], d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < r2) { const al = (1 - d2 / r2) * 0.9; lines.push(P[a0], P[a0 + 1], P[a0 + 2], al, 0, 0, P[b0], P[b0 + 1], P[b0 + 2], al, 0, 0); cn++; }
      }
    }
    const R = this.R;
    const dust = Math.round(prm.dust * 600);
    for (let i = 0; i < dust; i++) { const m = (i * 7919) % M; const o = (m * L + (this.head[m] + 3) % L) * 3;
      lines.push(P[o] + Math.sin(i * 1.7 + T * 0.2) * 0.2, P[o + 1] + Math.cos(i * 2.3 + T * 0.17) * 0.2, P[o + 2] + Math.sin(i) * 0.3, 0.25, 2 + (i % 5), 0); }
    const LB = new Float32Array(lines);
    gl.bindVertexArray(this.lvao); gl.bindBuffer(gl.ARRAY_BUFFER, this.lb); gl.bufferData(gl.ARRAY_BUFFER, LB, gl.DYNAMIC_DRAW);
    this.line.use(); gl.uniformMatrix4fv(this.line.u('uVP'), false, VP);
    const lc = hsv(prm.hue, prm.sat * 0.5, prm.bright);
    this.line.f3('uC', lc[0], lc[1], lc[2]).f1('uPt', 0).f1('uFog', prm.fog).f1('uPs', 4 * h / 1080);
    const nl = (LB.length - dust * 6) / 6;
    gl.drawArrays(gl.LINES, 0, nl);
    this.line.f1('uPt', 1);
    gl.drawArrays(gl.POINTS, nl, dust);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND); gl.depthMask(true); gl.disable(gl.DEPTH_TEST);
    this.rt.mips();
    target.bind();
    this.out.use().tex('uT', 0, this.rt.tex).f1('uGlow', prm.glow);
    quad.draw();
  }
  dispose() { const gl = this.gl; this.tube.dispose(); this.line.dispose(); this.out.dispose(); this.rt.dispose();
    gl.deleteBuffer(this.vb); gl.deleteBuffer(this.ib); gl.deleteBuffer(this.lb); gl.deleteVertexArray(this.vao); gl.deleteVertexArray(this.lvao); }
}

export const WEB_GENERATOR = {
  id: 'particleweb', name: 'Particle Web (tube trails, plexus)', particles: true, onBlack: true,
  create: (gl) => new ParticleWeb(gl),
  params: [
    P('count', 'Trails', 0, 1, 0.6, { sec: 'Trails' }), P('length', 'Trail length', 0, 1, 0.75, { sec: 'Trails' }),
    P('thick', 'Thickness', 0.2, 3, 1, { sec: 'Trails' }), P('speed', 'Speed', 0, 3, 1, { sec: 'Trails' }),
    P('turb', 'Swirl', 0, 3, 1.8, { sec: 'Flow' }), P('curl', 'Swirl size', 0.2, 3, 1.7, { sec: 'Flow' }),
    P('hold', 'Hold to the frame', 0, 2, 0.6, { sec: 'Flow' }), P('circ', 'Circulate', -2, 2, 0.15, { sec: 'Flow' }), P('frame', 'Frame size', 0.3, 1.4, 0.62, { sec: 'Flow' }),
    P('plexus', 'Plexus nodes', 0, 1, 0.7, { sec: 'Plexus' }), P('reach', 'Plexus reach', 0.1, 2, 0.8, { sec: 'Plexus' }), P('dust', 'Dust', 0, 1, 0.5, { sec: 'Plexus' }),
    P('kick', 'Kick rush', 0, 3, 1, { sec: 'Audio' }), P('bass', 'Bass speed', 0, 3, 0.6, { sec: 'Audio' }),
    P('hue', 'Colour', 0, 1, 0.48, { sec: 'Look' }), P('sat', 'Saturation', 0, 1, 0.14, { sec: 'Look' }), P('bright', 'Brightness', 0, 2, 0.85, { sec: 'Look' }),
    P('blue', 'Accent trails', 0, 1, 0.12, { sec: 'Look' }), P('blueHue', 'Accent colour', 0, 1, 0.66, { sec: 'Look' }),
    P('glow', 'Glow', 0, 2, 0.5, { sec: 'Look' }), P('fog', 'Depth fade', 0, 2, 0.5, { sec: 'Look' }),
    P('zoom', 'Zoom', 0.5, 2.5, 0.85, { sec: 'Camera' }), P('yaw', 'Turn', -1, 1, 0, { sec: 'Camera' }), P('pitch', 'Tilt', -1, 1, 0, { sec: 'Camera' }), P('camMove', 'Camera drift', 0, 3, 1, { sec: 'Camera' }),
  ],
};

// ------------------------------------------------------------------ Fire orb (shader): patterned dark sphere inside a swirling fire cloud
export const FIREORB_GENERATOR = {
  id: 'fireorb', name: 'Fire Orb (sphere in flames)',
  params: [P('size', 'Size', 0.15, 1.2, 0.62), P('core', 'Sphere size', 0, 1, 0.55), P('swirl', 'Swirl speed', 0, 3, 0.8), P('detail', 'Flame detail', 0.3, 3, 1.2),
    P('bristle', 'Bristle ring', 0, 2, 1), P('blen', 'Bristle length', 0.1, 2, 1), P('ash', 'Ash (fire → grey)', 0, 1, 0), P('rays', 'Light rays', 0, 2, 0.08),
    P('glow', 'Glow', 0, 2, 1), P('grain', 'Film grain', 0, 1, 0.35), P('cells', 'Bubbles', 0, 1, 0.25), P('kick', 'Kick pulse', 0, 2, 1),
    P('bass', 'Bass boil', 0, 2, 0.8), P('hue', 'Fire colour', 0, 1, 0.05), P('pattern', 'Sphere pattern', 0, 2, 1), P('spin', 'Sphere spin', -2, 2, 0.4),
    OPT('ashOn', 'Turn to ash on', ['Never', 'Drop', 'Every 8 beats'], 0)],
  frag: `
vec2 vor(vec2 p){ vec2 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g = vec2(x,y), o = g + vec2(hash(i+g), hash(i+g+7.3)) - f; float d = dot(o,o);
    if(d < d1){ d2 = d1; d1 = d; } else if(d < d2) d2 = d; } return vec2(sqrt(d1), sqrt(d2)); }
vec3 fireRamp(float f, float hue){
  vec3 c0 = vec3(0.04, 0.015, 0.01), c1 = hsv(hue, 0.92, 0.55), c2 = hsv(hue + 0.025, 0.82, 0.95), c3 = hsv(hue + 0.04, 0.35, 1.0);
  return f < 0.4 ? mix(c0, c1, f/0.4) : f < 0.68 ? mix(c1, c2, (f - 0.4)/0.28) : mix(c2, c3, min(1.0, (f - 0.68)/0.3)); }
void main(){
  vec2 p = centered();
  float t = uTime;
  float kk = uP[11]*exp(-uKick*5.0);
  float R = uP[0]*(1.0 + kk*0.07 + uBass*uP[12]*0.05);
  float r = length(p), a = atan(p.y, p.x);
  vec2 q = p/R;
  // ash: by hand, or driven by the music
  int ao = int(uP[16] + 0.5);
  float ash = uP[6];
  if(ao == 1) ash = max(ash, clamp(uDrop, 0.0, 1.0));
  if(ao == 2) ash = max(ash, smoothstep(0.2, 0.0, abs(fract(uBeats/16.0) - 0.75) - 0.2));
  // swirling fire cloud (domain warped noise, turning faster inside)
  float sw = t*uP[2]*(0.25 + uBass*uP[12]*0.3);
  vec2 qr = rot(sw*(1.2 - min(1.0, length(q))*0.8))*q;
  float D = uP[3];
  vec2 w = vec2(fbm(qr*2.2*D + vec2(t*0.11, 0.0)), fbm(qr*2.2*D + vec2(5.2, -t*0.09)));
  float f = fbm(qr*3.0*D + w*2.6 + vec2(sw*0.3, 0.0));
  float smoke = fbm(qr*1.6*D - w*1.8 + vec2(0.0, t*0.05) + 3.0);
  float edge = r/R + (fbm(vec2(a*2.0, t*0.2))*0.5 - 0.25)*0.35;
  float disc = smoothstep(1.05, 0.8, edge);
  vec3 fire = fireRamp(clamp(f*1.8 - 0.25 + kk*0.1, 0.0, 1.0), uP[13])*1.15;
  vec3 grey = vec3(0.05) + vec3(0.78, 0.76, 0.74)*smoothstep(0.25, 0.85, f);
  vec3 col = mix(fire, grey, ash);
  col *= mix(0.08, 1.0, smoothstep(0.3, 0.5, smoke));                 // dark smoke holes
  // bubbles / cells in the cloud
  vec2 vc = vor(qr*9.0 + w*1.5);
  col *= 1.0 - uP[10]*0.55*smoothstep(0.12, 0.0, vc.y - vc.x)*smoothstep(0.5, 0.75, f);
  col *= disc;
  // bristle ring: radial fibres (like iron filings) around the rim, pale with dark gaps
  float Rb = R*0.93, wb = R*0.2*uP[5];
  float band = exp(-pow((r - Rb)/wb, 2.0));
  // short tangled fibres: noise stretched along a direction that itself wanders
  vec2 bq = q*26.0;
  float ang = fbm(q*3.0 + t*0.05)*6.0 + a;
  vec2 dir = vec2(cos(ang), sin(ang));
  float fib = noise(vec2(dot(bq, dir)*4.0, dot(bq, vec2(-dir.y, dir.x))*0.6 + t*0.2));
  fib *= noise(bq*0.7 + 9.0);
  fib = smoothstep(0.2, 0.5, fib)*smoothstep(0.25, 0.6, fbm(vec2(a*5.0, r/R*3.0 + t*0.1)));
  vec3 bc = mix(hsv(uP[13] + 0.02, 0.35, 1.0), vec3(0.85), ash);
  col = mix(col, bc*(0.55 + 0.6*fib), band*fib*uP[4]*0.85);
  col *= 1.0 - band*(1.0 - fib)*0.35*uP[4];
  // glow around and light rays streaming out
  vec3 gc = mix(hsv(uP[13], 0.85, 1.0), vec3(0.6), ash);
  col += gc*0.45*uP[8]*exp(-max(0.0, r - R*0.95)*5.0/max(0.2, R))*(1.0 - disc*0.6);
  float ray = pow(noise(vec2(a*36.0, t*1.5)), 5.0)*smoothstep(R*0.9, R*1.3, r)*exp(-max(0.0, r - R)*2.5/max(0.3, R));
  col += gc*ray*uP[7]*2.0;
  // the sphere: dark glossy ball with an orange marbled pattern
  float rc = R*(0.12 + 0.3*uP[1]);
  float sh = smoothstep(rc*1.6, rc*0.95, r);
  col *= 1.0 - sh*0.7;                                                     // its shadow in the flames
  if(r < rc){
    vec2 s2 = p/rc; vec3 n = vec3(s2, sqrt(max(0.0, 1.0 - dot(s2, s2))));
    float sa = t*uP[15]; vec3 m = vec3(n.x*cos(sa) - n.z*sin(sa), n.y, n.x*sin(sa) + n.z*cos(sa));
    float pat = sin(m.x*7.0 + fbm(m.xy*2.5 + m.z)*7.0*uP[14] + m.y*3.0);
    float lines = 1.0 - smoothstep(0.04, 0.16, abs(pat));
    vec3 base = mix(vec3(0.03, 0.012, 0.008), mix(hsv(uP[13] + 0.01, 0.9, 0.75), vec3(0.5), ash), lines*0.85);
    float lit = 0.35 + 0.65*max(0.0, dot(n, normalize(vec3(-0.4, 0.5, 0.75))));
    float spec = pow(max(0.0, dot(reflect(vec3(0.0, 0.0, -1.0), n), normalize(vec3(-0.4, 0.5, 0.75)))), 24.0);
    vec3 sc = base*lit + vec3(1.0, 0.8, 0.7)*spec*0.35;
    sc += gc*pow(1.0 - n.z, 3.0)*0.5;                                    // rim lit by the fire
    col = mix(col, sc, smoothstep(rc, rc - 1.5/uRes.y*2.0, r));
  }
  col += (hash(vUv*uRes + fract(t*13.0)*100.0) - 0.5)*uP[9]*0.12;      // film grain
  fragColor = vec4(max(col, 0.0), 1.0); }`,
};


// ------------------------------------------------------------------ Chronos: walking man in front of a tearing grid sheet
const CHRONOS_FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uBody;
uniform vec2 uRes;
uniform float uRimE, uBodyLook, uSheen, uTime, uZoom, uTear, uSeed, uCells, uWave, uCrack, uSpeck, uGlitch, uGrain, uKick, uBass, uWin, uWinOn, uFold, uSheet, uBodyOn, uLineB, uJag;
uniform vec3 uBg, uLine, uSpc;
float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f);
  return mix(mix(h21(i), h21(i + vec2(1,0)), f.x), mix(h21(i + vec2(0,1)), h21(i + vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float s = 0.0, a = 0.5; for(int i = 0; i < 5; i++){ s += a*n2(p); p = p*2.03 + 17.1; a *= 0.5; } return s; }
float rdg(vec2 p){ float s = 0.0, a = 0.5; for(int i = 0; i < 4; i++){ s += a*abs(2.0*n2(p) - 1.0); p = p*2.1 + 3.7; a *= 0.5; } return s; }
float sdRB(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
float holeF(vec2 q){ return fbm(q*1.6 + uSeed*7.31) + 0.22*fbm(q*7.0 + uSeed*3.1); }
void main(){
  vec2 uv = vUv;
  float asp = uRes.x/uRes.y;
  // glitch: horizontal bars slide sideways on the beat
  float row = floor(uv.y*48.0), tg = floor(uTime*24.0);
  float gb = step(1.0 - uGlitch*(0.006 + 0.3*uKick), h21(vec2(row, tg)));
  uv.x += gb*(h21(vec2(row + 3.0, tg)) - 0.5)*0.08*uGlitch;
  vec2 p = (uv - 0.5)*vec2(asp, 1.0);
  vec2 q = p/uZoom;
  float px = 1.0/(uRes.y*uZoom);
  float t = uTime;
  // cloth: slow folds and ripples
  vec2 w = vec2(fbm(q*1.3 + vec2(t*0.07, 0.0)), fbm(q*1.3 + vec2(5.2, t*0.06))) - 0.5;
  w *= 0.07*uWave;
  float rip = sin(length(q)*18.0 - t*6.0)*exp(-length(q)*2.5)*0.006*uKick*uWave;
  w += normalize(q + 1e-4)*rip;
  // folds: jagged "mountain" ridges running across the sheet that push the grid up
  float fold = 0.0, foldL = 0.0;
  for(int i = 0; i < 2; i++){
    float fi = float(i);
    float y0 = -0.2 + fi*0.36 + 0.05*sin(t*0.13 + fi*2.0);
    float yy = y0 + (rdg(vec2(q.x*3.4 + fi*9.0 + t*0.03, fi*4.0)) - 0.4)*0.3*uFold + abs(q.x)*0.22*(fi - 0.5);
    float d = q.y - yy;
    fold += smoothstep(0.0, 0.05, d)*exp(-max(d, 0.0)*7.0)*0.025*uFold;
    foldL = max(foldL, (1.0 - smoothstep(0.5, 1.4, abs(d)/px))*0.5*uFold*smoothstep(0.35, 0.55, fbm(vec2(q.x*1.2 + fi*3.0, t*0.05))));
  }
  w.y += fold;
  // tears: holes grow out of the noise field on the trigger, their edges pull the grid apart
  float hf = holeF(q);
  float thr = 1.06 - min(uTear, 1.4)*0.24;
  vec2 e = vec2(0.01, 0.0);
  vec2 gH = vec2(holeF(q + e) - hf, holeF(q + e.yx) - hf)/0.01;
  float nearH = exp(-max(thr - hf, 0.0)*10.0)*uTear;
  w -= gH*0.006*nearH;
  vec2 g = q + w;
  // sheet edges: wavy, frayed
  vec2 sh = vec2(0.47*asp, 0.45)*uSheet;
  float edn = (fbm(g*vec2(3.0, 3.0) + t*0.05) - 0.5)*0.05 + (n2(g*40.0) - 0.5)*0.006*(1.0 + 3.0*uTear);
  float sheetD = max(abs(g.x) - sh.x, abs(g.y) - sh.y) + edn;
  float sheet = 1.0 - smoothstep(-px, px, sheetD);
  // window: rounded hole around the figure, edges torn
  vec2 wc = vec2(0.0, 0.03);
  vec2 hs = vec2(0.2, 0.2)*uWin*(1.0 + 0.06*uKick + 0.08*uBass);
  float jag = (rdg(g*vec2(9.0, 9.0) + uSeed) - 0.4)*0.05*uJag*(0.3 + uTear) + (n2(g*70.0) - 0.5)*0.008*uJag;
  float wd = sdRB(g - wc, hs, 0.025) + jag;
  float win = (1.0 - smoothstep(-px, px, wd))*uWinOn;
  // around the window the sheet crumples up into ridges
  g.y += exp(-max(wd, 0.0)*16.0)*(rdg(vec2(g.x*7.0 + uSeed, 1.0)) - 0.35)*0.05*uJag*uWinOn*step(0.0, -(g.y - wc.y));
  float hole = smoothstep(thr - 0.004, thr + 0.004, hf);
  // grid
  vec2 gc = g*uCells;
  vec2 fw = fwidth(gc);
  vec2 f = abs(fract(gc - 0.5) - 0.5)/max(fw, 1e-4);
  float line = 1.0 - min(min(f.x, f.y)/0.9, 1.0);
  line *= 0.75 + 0.25*n2(gc*0.7 + t*0.2);
  // background of the sheet: near black with cyan specks and fine cracks
  float sp = fbm(q*3.0 + vec2(0.0, t*0.04) + 11.0);
  float spk = smoothstep(0.55, 0.75, sp)*smoothstep(0.62, 0.9, n2(q*26.0 + 4.0))*uSpeck;
  // cracks: zero lines of a warped noise, broken into segments
  float cr = fbm(q*vec2(2.6, 3.2) + vec2(t*0.015, 0.0) + vec2(fbm(q*4.0 + 2.0), fbm(q*4.0 + 8.0))*0.5) - 0.5;
  float crack = (1.0 - smoothstep(0.4, 1.3, abs(cr)/max(fwidth(cr), 1e-5)))*smoothstep(0.42, 0.62, fbm(q*1.9 + 30.0))*uCrack;
  vec3 sc = vec3(0.012, 0.016, 0.02) + uSpc*spk*0.22;
  vec3 lc = mix(uLine*0.85, uSpc*1.2, spk*0.5)*uLineB;
  sc = mix(sc, lc, line);
  sc += uLine*(crack*0.55 + foldL);
  // frayed bright rims on the tears and the window
  float rimT = (1.0 - smoothstep(0.5, 1.5, abs(hf - thr)/max(fwidth(hf), 1e-5)))*min(uTear, 1.0)*0.7;
  sc += uLine*rimT*step(hf, thr);
  // red backdrop: soft vignette, slow mottling
  vec3 bg = uBg*(0.82 + 0.25*fbm(p*2.0 + t*0.05))*(1.0 - 0.35*dot(p, p));
  float showSheet = sheet*(1.0 - win)*(1.0 - hole);
  vec3 col = mix(bg, sc, showSheet);
  // the figure
  vec4 b = texture(uBody, uv);
  if(uBodyLook > 0.5){
    // glossy: dark steel-blue flesh, white sheen where the light hits, cyan-white rim (red channel = diffuse only)
    float ia = 1.0/max(b.a, 1e-3);
    float d = clamp((b.r*ia - 0.6)/0.4, 0.0, 1.0), rim = clamp((b.b - b.r)*ia, 0.0, 1.5);
    rim = pow(clamp(rim/1.2, 0.0, 1.0), 2.5);
    vec3 bc = vec3(0.03, 0.045, 0.06)*(0.2 + 1.3*d*d) + vec3(0.75, 0.88, 1.0)*smoothstep(0.82, 1.0, d)*0.6*uSheen;
    bc += mix(vec3(0.9, 0.97, 1.0), uSpc, 0.3)*rim*1.1;
    // rim: a thin bright contour where the figure meets the backdrop
    vec2 e2 = 1.6/uRes;
    float an = min(min(texture(uBody, uv + vec2(e2.x, 0.0)).a, texture(uBody, uv - vec2(e2.x, 0.0)).a),
                   min(texture(uBody, uv + vec2(0.0, e2.y)).a, texture(uBody, uv - vec2(0.0, e2.y)).a));
    bc += mix(vec3(0.92, 0.97, 1.0), uSpc, 0.35)*clamp(b.a - an, 0.0, 1.0)*uRimE;
    b.rgb = bc*b.a;
  }
  col = mix(col, b.rgb, b.a*uBodyOn);
  // horizontal streaks with the glitch
  float st = step(0.997 - 0.01*uKick*uGlitch, h21(vec2(floor(uv.y*uRes.y*0.5), tg)))*uGlitch;
  col = mix(col, vec3(0.9, 0.95, 1.0), st*0.5);
  col += (h21(uv*uRes + fract(t*13.0)*100.0) - 0.5)*uGrain*0.16;
  o = vec4(max(col, 0.0), 1.0);
}`;

class Chronos {
  constructor(gl) {
    this.gl = gl;
    this.body = new HumanBody(gl);
    this.prog = new Program(gl, FULLSCREEN_VS, CHRONOS_FS, 'chronos');
    this.bt = null;
    this.trig = new Trigger(); this.tear = 0; this.seed = 1; this.zt = 0; this.t = 0; this.R = rng(5);
  }
  step(prm, a, dt, time, quad, target, hsv) {
    const gl = this.gl, w = target.w, h = target.h;
    const sp = prm.speed ?? 1;
    this.t += dt * sp;
    if (!this.bt) this.bt = new FBO(gl, w, h); else this.bt.resize(w, h);
    // tear on the trigger, heals over time
    if (this.trig.hit(Math.round(prm.trigger), a, dt, prm.interval)) { this.tear = Math.min(1.4, this.tear * 0.4 + prm.tear); this.seed = Math.floor(this.R() * 1000); }
    this.tear *= Math.exp(-dt / Math.max(0.05, prm.heal));
    // the camera walks in with the man, then cuts back
    this.zt += dt * sp / Math.max(2, prm.period);
    if (this.zt >= 1) this.zt -= 1;
    const zoom = 1 + prm.approach * this.zt * this.zt * 1.6;
    const kick = Math.exp(-(a.kickT ?? 9) / 0.25) * prm.kick;
    if (prm.figure > 0.5) {
      this.body.step({
        model: Math.round(prm.model), pose: 1, motion: 2, mspeed: prm.walk, look: 0, view: prm.view, spin: 0,
        rimHue: prm.rimHue, rim: prm.rim, glow: prm.glow, body: prm.bodyLook > 0.5 ? 1 : prm.gloss, lit: 0, litOn: 0, decay: 0.35,
        scale: prm.scale * zoom, x: 0, y: (prm.y - 0.04 * (zoom - 1)) , speed: sp,
        smotion: prm.smotion, samt: prm.samt, sspeed: prm.sspeed, stilt: prm.stilt, sturn: prm.sturn, sroll: prm.sroll,
      }, a, dt, time, quad, this.bt, hsv);
    } else { this.bt.bind(); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
    target.bind();
    const bg = hsv(prm.hue, prm.sat, prm.bright), sc = hsv(prm.speckHue, 0.7, 0.85);
    this.prog.use().tex('uBody', 0, this.bt.tex).f2('uRes', w, h).f1('uTime', this.t).f1('uZoom', zoom)
      .f1('uTear', this.tear).f1('uSeed', this.seed).f1('uCells', prm.cells).f1('uWave', prm.wave).f1('uCrack', prm.cracks)
      .f1('uSpeck', prm.specks).f1('uGlitch', prm.glitch).f1('uGrain', prm.grain).f1('uKick', kick).f1('uBass', (a.bass || 0) * prm.kick)
      .f1('uWin', prm.win).f1('uWinOn', prm.win > 0.02 ? 1 : 0).f1('uFold', prm.folds).f1('uSheet', prm.sheet).f1('uBodyOn', prm.figure > 0.5 ? 1 : 0)
      .f1('uBodyLook', prm.bodyLook).f1('uRimE', prm.rim / 1.3).f1('uSheen', prm.sheen).f1('uLineB', prm.lineB).f1('uJag', prm.jag).f3('uBg', bg[0], bg[1], bg[2]).f3('uLine', 0.86, 0.88, 0.88).f3('uSpc', sc[0], sc[1], sc[2]);
    quad.draw();
  }
  dispose() { this.body.dispose(); this.prog.dispose(); this.bt?.dispose(); }
}

export const CHRONOS_GENERATOR = {
  id: 'chronos', name: 'Chronos (walking man, tearing grid)', particles: true, onBlack: true,
  params: [
    ...SEC('Figure', [
    OPT('figure', 'Walking man', ['Off', 'On'], 1), OPT('model', 'Model', BODY_MODELS, 0),
    P('walk', 'Walk speed', 0, 3, 1, { models: RIGGED_IDX }), P('scale', 'Size', 0.3, 2, 0.82), P('y', 'Height', -1, 1, -0.06), P('view', 'View angle', -1, 1, 0),
    OPT('bodyLook', 'Look', ['Smooth + rim light', 'Glossy muscles'], 1), P('sheen', 'Sheen', 0, 2, 1),
    P('gloss', 'Body tone', 0, 0.5, 0.09), P('rim', 'Rim light', 0, 3, 1.3), P('rimHue', 'Rim colour', 0, 1, 0.55), P('glow', 'Outer glow', 0, 2, 0.25)
    ]),
    ...staticParams(),
    ...SEC('Grid sheet', [
    P('cells', 'Grid density', 10, 80, 28), P('sheet', 'Sheet size', 0.5, 1.3, 1), P('wave', 'Cloth waves', 0, 3, 1), P('folds', 'Ridges', 0, 2, 1),
    P('cracks', 'Cracks', 0, 1.5, 0.6), P('specks', 'Cyan specks', 0, 2, 1), P('speckHue', 'Speck colour', 0, 1, 0.5), P('lineB', 'Grid brightness', 0, 2, 1),
    P('win', 'Window size', 0, 2, 1), P('jag', 'Torn edges', 0, 2, 1)
    ]),
    ...SEC('Music', [
    OFF(OPT('trigger', 'Tear on', ['Kick', 'Every beat', 'Every 2 beats', 'Every 4 beats', 'Drop', 'Timer'], 3)), P('interval', 'Timer (s)', 0.3, 10, 2),
    P('tear', 'Tear amount', 0, 1.4, 0.8), P('heal', 'Heal time (s)', 0.1, 6, 1.2), P('kick', 'Kick pulse', 0, 2, 1),
    P('approach', 'Camera walk-in', 0, 1.5, 0.6), P('period', 'Walk-in time (s)', 2, 60, 16)
    ]),
    ...SEC('Colour / film', [
    P('hue', 'Backdrop hue', 0, 1, 0.02), P('sat', 'Backdrop saturation', 0, 1, 0.68), P('bright', 'Backdrop brightness', 0, 1.5, 0.78),
    P('glitch', 'Glitch', 0, 1, 0.35), P('grain', 'Grain', 0, 1, 0.35),
    ]),
  ],
  create: (gl) => new Chronos(gl),
};

// ------------------------------------------------------------------ Ball Sea: a fluid of matte balls with breaking waves
const BALL_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
layout(location=1) in vec4 aI;         // grid x, grid z, random, layer
uniform mat4 uVP;
uniform vec3 uEye, uR, uU, uL;
uniform float uT, uAmp, uChop, uLen, uRad, uSpray, uBlueP, uNoise, uLean;
uniform vec4 uKw[4];                   // kick waves: front z, amplitude, phase, width
uniform float uEq[16], uEqMode, uEqLift, uEqGain, uHalfW, uZ0;   // glowing balls as an EQ
out vec2 vUv; out vec3 vC; out float vRad; out float vSh; out float vAo; out float vBlue; out float vRnd;
float h1(float n){ return fract(sin(n)*43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f); float n = i.x + i.y*57.0;
  return mix(mix(h1(n), h1(n + 1.0), f.x), mix(h1(n + 57.0), h1(n + 58.0), f.x), f.y); }
// displacement of the surface at rest position p: x, y (height), z, crest (0..1)
vec4 disp(vec2 p){
  vec3 d = vec3(0.0); float crest = 0.0;
  // swell: three Gerstner waves rolling towards the camera (+z) and across
  vec2 dir[3] = vec2[3](normalize(vec2(0.25, 1.0)), normalize(vec2(-0.6, 1.0)), normalize(vec2(1.0, 0.35)));
  float L[3] = float[3](3.4, 1.9, 1.15);
  float A[3] = float[3](1.0, 0.45, 0.22);
  for(int i = 0; i < 3; i++){
    float k = 6.2832/(L[i]*uLen), a = A[i]*uAmp/k*0.55, w = sqrt(9.8*k)*0.55;
    float th = dot(dir[i], p)*k - w*uT + float(i)*1.7;
    d.xz += dir[i]*cos(th)*a*uChop;
    d.y += sin(th)*a;
  }
  // slow noise to break the regularity
  d.y += (vn(p*0.55 + vec2(uT*0.08, -uT*0.05)) - 0.5)*uAmp*0.5*uNoise + (vn(p*2.1 - uT*0.12) - 0.5)*uAmp*0.16*uNoise + (vn(p*5.3 + uT*0.2) - 0.5)*uAmp*0.05*uNoise;
  // kick waves: a crest rolls in from the far side, its top leans forward and breaks
  for(int i = 0; i < 4; i++){
    vec4 k = uKw[i];
    if(k.y <= 0.0) continue;
    float fz = k.x + sin(p.x*0.6 + k.z)*0.7 + sin(p.x*1.7 + k.z*2.0)*0.25;
    float dz = p.y - fz;
    float hw = exp(-dz*dz/(k.w*k.w))*(dz < 0.0 ? 1.0 : exp(-dz*dz*2.0));
    float h = k.y*hw*(0.75 + 0.5*vn(vec2(p.x*0.8, k.z)));
    d.y += h;
    d.z += uLean*h*h/max(k.y, 1e-3)*0.9;
    crest = max(crest, hw*k.y);
  }
  return vec4(d, crest);
}
void main(){
  vec2 p = aI.xy;
  float rnd = aI.z, lay = aI.w;
  vec4 D = disp(p);
  // EQ: each column (across the sea) or row (from the front) is one frequency band
  float eq = 0.0;
  if(uEqMode > 1.5){
    float u = uEqMode < 2.5 ? (p.x + uHalfW)/(2.0*uHalfW) : 1.0 - (p.y - uZ0)/(1.5 - uZ0);
    float bi = clamp(u, 0.0, 0.999)*15.0; int i0 = int(bi);
    eq = mix(uEq[i0], uEq[min(i0 + 1, 15)], fract(bi));
    D.y += eq*uEqLift*uRad*6.0*(1.0 - lay);
  }
  vec3 c = vec3(p.x + D.x, D.y - lay*uRad*1.1, p.y + D.z);
  float sz = uRad*(0.78 + 0.32*fract(rnd*7.13));
  // spray: some balls on the crests are thrown up and forward
  float sp = step(fract(rnd*13.7), uSpray)*smoothstep(0.35, 0.9, D.w)*(1.0 - lay);
  c += vec3((fract(rnd*3.1) - 0.5)*0.3, 1.0 + fract(rnd*5.3)*2.5, 0.6 + fract(rnd*9.1))*sp*uRad*3.0;
  sz *= 1.0 - 0.35*sp;
  // shadow: march towards the light over the swell
  float sh = 1.0;
  for(int i = 1; i <= 4; i++){
    float t = float(i)*0.28;
    vec3 q = c + uL*t;
    float hq = disp(q.xz).y;
    sh = min(sh, clamp((q.y - hq)/(0.12*float(i)) + 0.5, 0.0, 1.0));
  }
  vSh = sh;
  // cavities: lower layer and the troughs are darker
  vAo = (1.0 - lay*0.55)*(0.55 + 0.45*smoothstep(-uAmp*0.4, uAmp*0.5, D.y));
  float bp = uEqMode > 1.5 ? uBlueP*0.25 + eq*eq*uEqGain*0.5 : uBlueP;
  vBlue = step(fract(rnd*31.7), bp)*(1.0 - lay);
  vRnd = rnd;
  vUv = aPos; vC = c; vRad = sz;
  vec3 wp = c + (uR*aPos.x + uU*aPos.y)*sz*1.05;
  gl_Position = uVP*vec4(wp, 1.0);
}`;
const BALL_FS = `#version 300 es
precision highp float;
in vec2 vUv; in vec3 vC; in float vRad; in float vSh; in float vAo; in float vBlue; in float vRnd;
uniform mat4 uVP;
uniform vec3 uEye, uR, uU, uL, uCol, uBlueC;
uniform float uFog, uKick, uGlowB, uFar, uSurf, uRough;
out vec4 o;
float hb(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)))*43758.5453); }
void main(){
  float d2 = dot(vUv, vUv)*1.1025;
  if(d2 > 1.0) discard;
  vec3 F = normalize(uEye - vC);
  vec2 uv = vUv*1.05;
  vec3 n = normalize(uR*uv.x + uU*uv.y + F*sqrt(max(1.0 - d2, 0.0)));
  vec3 P = vC + n*vRad;
  vec4 cp = uVP*vec4(P, 1.0);
  gl_FragDepth = clamp(cp.z/cp.w*0.5 + 0.5, 0.0, 1.0);
  float dif = max(dot(n, uL), 0.0)*vSh;
  float amb = (0.35 + 0.65*max(n.y, 0.0))*vAo;
  vec3 hv = normalize(uL + F);
  // surface grain: a fixed speckle on every ball (fine + coarse), bumps the light and the colour
  vec2 gq = vUv*14.0 + vRnd*37.0;
  float gr = (hb(floor(gq)) - 0.5)*0.7 + (hb(floor(gq*2.7) + 3.1) - 0.5)*0.5 + (hb(floor(gq*0.45) + 7.7) - 0.5)*0.5;
  dif *= 1.0 + gr*uSurf*0.8;
  float spec = pow(max(dot(n, hv), 0.0), mix(30.0, 6.0, uRough))*mix(0.35, 0.12, uRough)*vSh*(1.0 + gr*uSurf);
  float rimL = pow(1.0 - max(dot(n, F), 0.0), 3.0)*0.12*vAo;
  vec3 alb = uCol*(0.85 + 0.3*vRnd)*(1.0 + gr*uSurf*0.6);
  vec3 col = alb*(dif*1.1 + amb*0.3) + vec3(spec)*0.6 + alb*rimL;
  if(vBlue > 0.5){
    float k = 1.0 + 0.8*uKick;
    col = uBlueC*(0.35 + 0.9*pow(max(dot(n, F), 0.0), 1.5))*k*uGlowB + vec3(0.4, 0.6, 1.0)*pow(max(dot(n, hv), 0.0), 20.0)*0.5;
  }
  float dist = length(P - uEye);
  col *= exp(-max(dist - 2.5, 0.0)*uFog*0.22);
  col *= smoothstep(uFar - 0.2, uFar + 1.6, P.z);       // fade at the far edge of the sea
  o = vec4(col, 1.0);
}`;
const BALL_OUT = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uT; uniform float uGlow, uGrain, uTime; uniform vec2 uRes;
float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)))*43758.5453); }
void main(){ vec3 c = texture(uT, vUv).rgb;
  vec3 g = max(textureLod(uT, vUv, 2.0).rgb - 0.35, 0.0)*0.7 + max(textureLod(uT, vUv, 4.0).rgb - 0.18, 0.0)*1.4 + max(textureLod(uT, vUv, 6.0).rgb - 0.08, 0.0)*1.8;
  c += g*uGlow;
  c += (h(vUv*uRes + fract(uTime*7.0)*91.0) - 0.5)*uGrain*0.16;
  o = vec4(max(c, 0.0), 1.0); }`;

class BallSea {
  constructor(gl) {
    this.gl = gl;
    this.ball = new Program(gl, BALL_VS, BALL_FS, 'ballsea');
    this.out = new Program(gl, FULLSCREEN_VS, BALL_OUT, 'ballout');
    this.rt = new DepthTarget(gl);
    this.vao = gl.createVertexArray(); this.qb = gl.createBuffer(); this.ib = gl.createBuffer();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.qb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ib);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(1, 1);
    gl.bindVertexArray(null);
    this.n = 0; this.key = ''; this.t = 0; this.waves = []; this.trig = new Trigger(); this.R = rng(11);
  }
  build(cols, W, D, z0) {
    const s = W / cols, rows = Math.round(D / s), R = rng(3), arr = [];
    for (let l = 0; l < 2; l++) for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const jx = (R() - 0.5) * s * 0.35, jz = (R() - 0.5) * s * 0.35;
      arr.push(-W / 2 + (i + 0.5 + (l ? 0.5 : 0) + (j % 2) * 0.5) * s + jx, z0 + (j + 0.5 + (l ? 0.5 : 0)) * s * 0.88 + jz, R(), l);
    }
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ib); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW);
    this.n = arr.length / 4; this.s = s;
  }
  step(prm, a, dt, time, quad, target, hsv) {
    const gl = this.gl, w = target.w, h = target.h;
    const D = Math.min(dt, 1 / 20) * (prm.speed ?? 1);
    this.t += D;
    const W = 9 * prm.width, Dp = 10, z0 = -Dp + 1.5;
    const cols = Math.round(60 + prm.density * 190);
    const key = cols + ':' + W;
    if (key !== this.key) { this.key = key; this.build(cols, W, Dp, z0); }
    // waves rolling in on the music
    const kick = Math.exp(-(a.kickT ?? 9) / 0.22);
    if (this.trig.hit(Math.round(prm.trigger), a, dt, prm.interval)) {
      this.waves.push({ z: z0 - 1, a: prm.wave * (0.55 + 0.6 * this.R()) * (1 + (a.bass || 0) * prm.bass), ph: this.R() * 20, w: 0.7 + 0.6 * this.R() });
      if (this.waves.length > 4) this.waves.shift();
    }
    for (const wv of this.waves) { wv.z += D * prm.waveSpeed * 2.2; if (wv.z > 1) wv.a *= Math.exp(-D * 3); }
    this.waves = this.waves.filter((wv) => wv.z < 4 && wv.a > 0.01);
    const kw = new Float32Array(16);
    this.waves.forEach((wv, i) => kw.set([wv.z, wv.a, wv.ph, wv.w], i * 4));
    // camera: low, at the side of the sea, drifting
    const T = this.t;
    const yaw = prm.yaw * 0.9 + Math.sin(T * 0.06) * 0.25 * prm.drift;
    const ch = prm.camH + Math.sin(T * 0.045) * 0.15 * prm.drift;
    const dist = 3.2 / prm.zoom;
    const tgt = [0, 0.1, -2.2];
    const eye = [tgt[0] + Math.sin(yaw) * dist, ch, tgt[2] + Math.cos(yaw) * dist];
    const VP = mul4(perspective(0.8, w / h, 0.05, 40), lookAt(eye, tgt, [0, 1, 0]));
    const V = lookAt(eye, tgt, [0, 1, 0]);
    const Rv = [V[0], V[4], V[8]], Uv = [V[1], V[5], V[9]];
    const L = norm3([-0.35, 0.75, -0.55]);
    this.rt.size(w, h); this.rt.bind();
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.disable(gl.BLEND);
    const col = hsv(prm.hue, prm.sat, prm.bright), bl = hsv(prm.blueHue, 0.95, 1);
    // glowing balls: fixed, more with the chosen sound, or an EQ over the sea
    const bm = Math.round(prm.blueMode ?? 0);
    const si = Math.round(prm.blueSnd ?? 1);
    const snd = si >= 6 ? prm.blueSnd_gfx || 0 : [0, a.bass || 0, a.mid || 0, a.high || 0, a.level || 0, Math.exp(-(a.kickT ?? 9) / 0.15)][si] || 0;
    let blueP = prm.blue * 0.012;
    if (bm === 1) blueP *= 0.15 + snd * 2.5 * (prm.eqGain ?? 1);
    const eq = this.eq || (this.eq = new Float32Array(16)), S = a.spectrum;
    for (let i = 0; i < 16; i++) {
      let v = 0;
      if (S) { const i0 = (i * S.length) >> 4, i1 = ((i + 1) * S.length) >> 4; for (let j = i0; j < i1; j++) v += S[j]; v /= (i1 - i0) * 255; }
      v = Math.min(1.5, v * 1.4 * (prm.eqGain ?? 1));
      eq[i] += (v - eq[i]) * Math.min(1, D * (v > eq[i] ? 25 : 6));
    }
    const p = this.ball.use();
    gl.uniformMatrix4fv(p.u('uVP'), false, VP);
    gl.uniform4fv(p.u('uKw'), kw);
    p.f3('uEye', eye[0], eye[1], eye[2]).f3('uR', Rv[0], Rv[1], Rv[2]).f3('uU', Uv[0], Uv[1], Uv[2]).f3('uL', L[0], L[1], L[2])
      .f1('uT', T * prm.swellSpeed).f1('uAmp', prm.swell * (1 + (a.bass || 0) * prm.bass * 0.6)).f1('uChop', prm.chop).f1('uLen', prm.length)
      .f1('uRad', this.s * 0.62 * prm.ball).f1('uSpray', prm.spray * 0.35).f1('uBlueP', blueP).f1('uNoise', prm.noise).f1('uLean', prm.lean)
      .f3('uCol', col[0], col[1], col[2]).f3('uBlueC', bl[0], bl[1], bl[2]).f1('uFog', prm.fog).f1('uKick', kick * prm.kick).f1('uGlowB', prm.blueB).f1('uFar', z0)
      .f1('uSurf', prm.surf ?? 0.6).f1('uRough', prm.rough ?? 0.4).f1('uEqMode', bm).f1('uEqLift', prm.eqLift ?? 0).f1('uEqGain', prm.eqGain ?? 1).f1('uHalfW', W / 2).f1('uZ0', z0);
    gl.uniform1fv(p.u('uEq'), eq);
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.n);
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    this.rt.mips();
    target.bind();
    this.out.use().tex('uT', 0, this.rt.tex).f1('uGlow', prm.glow).f1('uGrain', prm.grain).f1('uTime', time).f2('uRes', w, h);
    quad.draw();
  }
  dispose() { const gl = this.gl; this.ball.dispose(); this.out.dispose(); this.rt.dispose(); gl.deleteBuffer(this.qb); gl.deleteBuffer(this.ib); gl.deleteVertexArray(this.vao); }
}

export const BALLSEA_GENERATOR = {
  id: 'ballsea', name: 'Ball Sea (fluid of spheres)', particles: true, onBlack: true,
  params: [
    ...SEC('Sea', [
      P('density', 'Ball count', 0, 1, 0.6), P('ball', 'Ball size', 0.5, 1.6, 1), P('width', 'Sea width', 0.5, 2, 1),
      P('swell', 'Swell height', 0, 2, 0.8), P('length', 'Wave length', 0.4, 2.5, 1), P('chop', 'Choppiness', 0, 2, 0.9),
      P('swellSpeed', 'Swell speed', 0, 3, 1), P('noise', 'Turbulence', 0, 2, 1),
    ]),
    ...SEC('Music waves', [
      OFF(OPT('trigger', 'Wave on', ['Kick', 'Every beat', 'Every 2 beats', 'Every 4 beats', 'Drop', 'Timer'], 2)), P('interval', 'Timer (s)', 0.3, 10, 2.5),
      P('wave', 'Wave height', 0, 2, 0.9), P('waveSpeed', 'Wave speed', 0.2, 3, 1), P('lean', 'Breaking (lean)', 0, 2, 1), P('spray', 'Spray', 0, 1, 0.5),
      P('bass', 'Bass lifts the sea', 0, 2, 0.6), P('kick', 'Kick flash (blue)', 0, 2, 1),
    ]),
    ...SEC('Look', [
      P('hue', 'Ball hue', 0, 1, 0.6), P('sat', 'Ball saturation', 0, 1, 0.05), P('bright', 'Ball brightness', 0, 1, 0.2),
      P('blue', 'Glowing balls', 0, 3, 0.55), P('blueHue', 'Glow colour', 0, 1, 0.615), P('blueB', 'Glow brightness', 0, 3, 1.4), P('glow', 'Bloom', 0, 3, 1),
      P('fog', 'Depth fade', 0, 3, 1), P('grain', 'Film grain', 0, 1, 0.3), P('surf', 'Ball surface grain', 0, 1.5, 0.6), P('rough', 'Ball roughness (matte)', 0, 1, 0.4),
    ]),
    ...SEC('Glowing balls (EQ)', [
      OPT('blueMode', 'Glowing balls', ['Fixed amount', 'More with the sound', 'EQ across the sea (bass left → highs right)', 'EQ from the front (bass near → highs far)'], 0),
      OPT('blueSnd', 'Sound (for “More with the sound”)', ['Off', 'Bass', 'Mid', 'High', 'Level (all)', 'Kick hits', 'Graphic: pick on the spectrum…'], 1),
      P('eqGain', 'Sound → how many glow', 0, 3, 1), P('eqLift', 'EQ lifts the balls', 0, 2, 0.4),
    ]),
    ...SEC('Camera', [
      P('camH', 'Camera height', 0.1, 4, 0.9), P('zoom', 'Zoom', 0.4, 3, 1), P('yaw', 'Side angle', -1, 1, 0.35), P('drift', 'Drift', 0, 2, 1),
    ]),
  ],
  create: (gl) => new BallSea(gl),
};

export const SIM_GENERATORS = [LICHTENBERG_GENERATOR, PULSE_GENERATOR, WEB_GENERATOR, FIREORB_GENERATOR, CHRONOS_GENERATOR, BALLSEA_GENERATOR];
