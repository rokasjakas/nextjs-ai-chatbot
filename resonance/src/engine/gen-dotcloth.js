// Dot Cloth: a cloth made of a grid of lit dots. It wrinkles, and the bass tears it open; the dots around a hole are pushed together.
import { Program } from './gl.js';
import { Trigger } from './gen-sim.js';

const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0, extra = {}) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]), ...extra });
const SEC = (sec, list) => list.map((q) => ({ ...q, sec }));
const SND = ['Off', 'Bass', 'Mid', 'High', 'Level (all)', 'Kick hits', 'Graphic: pick on the spectrum…'];

const VS = `#version 300 es
precision highp float;
uniform vec2 uGrid, uRes; uniform vec4 uHole[9]; uniform vec3 uL; uniform int uHoles, uMirror;
uniform float uT, uWr, uWs, uRag, uSeed, uDot, uZoom, uTiltX, uTiltY, uLayer, uBack, uShock, uShockA, uContrast, uHalo, uEdge;
out float vLit; out float vS; out float vTint; out float vA;
float h1(vec2 p){ vec3 q = fract(vec3(p.xyx)*0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f); return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y); }
vec2 mir(vec2 p){ return uMirror == 0 ? p : uMirror == 1 ? vec2(abs(p.x), p.y) : abs(p); }
float rimR(vec4 H, vec2 e){ return H.z*(1.0 + uRag*((vn(e*2.2 + H.w + uSeed) - 0.5)*1.5 + (vn(e*6.0 + H.w*3.0 + uSeed) - 0.5)*0.7)); }
vec3 cloth(vec2 u){
  vec2 p = u; float z = 0.0, m = 0.0; vec2 q = mir(u);
  // holes: everything inside is pushed out to a ragged rim, which stands up a little
  for(int i = 0; i < uHoles; i++){
    vec4 H = uHole[i]; vec2 d = q - H.xy; float l = length(d) + 1e-4;
    vec2 e = d/l; float R = rimR(H, e); if(R < 0.004) continue;
    float l2 = pow(l*l*l + R*R*R, 1.0/3.0); vec2 mv = e*(l2 - l); if(uMirror > 0) mv.x *= u.x < 0.0 ? -1.0 : 1.0; if(uMirror > 1) mv.y *= u.y < 0.0 ? -1.0 : 1.0;
    p += mv; z += R*0.55*exp(-pow((l2 - R)/(R*0.6 + 0.03), 2.0)); m = max(m, exp(-(l2 - R)/0.05)*smoothstep(0.0, 0.05, R));
  }
  // folds: long ones lying across, small ones on top
  vec2 w = p*uWs + uSeed, r = vec2(w.x*0.8 + w.y*0.6, w.y*0.8 - w.x*0.6);
  float f = vn(r*vec2(3.0, 8.0) + vec2(uT*0.23, uT*0.31)) + 0.55*vn(r*vec2(9.0, 15.0) - vec2(uT*0.4, uT*0.17)) + 0.5*vn(w*2.2 + uT*0.2);
  z += (f - 1.0)*0.075*uWr/max(uWs, 0.3)*1.2;
  float sl = length(u) - uShock; z += uShockA*0.16*exp(-sl*sl*60.0);
  vec2 sh = vec2(vn(w*5.0 + 9.0 + uT*0.3), vn(w*5.0 - 7.0 - uT*0.3)) - 0.5; p += sh*0.025*uWr;
  vLit = m; return vec3(p, z); }
vec3 turn(vec3 p){ float c = cos(uTiltX), s = sin(uTiltX); p.yz = mat2(c, s, -s, c)*p.yz; c = cos(uTiltY); s = sin(uTiltY); p.xz = mat2(c, s, -s, c)*p.xz; return p; }
void main(){
  float asp = uRes.x/uRes.y; ivec2 g = ivec2(uGrid); vec2 id = vec2(gl_VertexID % g.x, gl_VertexID / g.x);
  vec2 u = ((id + 0.5)/uGrid*2.0 - 1.0)*vec2(asp, 1.0)*1.06; vec2 dim = vec2(asp, 1.0);
  vec3 p; float rim = 0.0, lit;
  if(uLayer > 0.5){                                                                 // a flat sheet far behind, cut into strips
    p = vec3(u, -0.35); vec2 q = mir(u); float b = vn(vec2(q.x*2.6 + q.y*0.9, q.y*1.1 - uT*0.12) + uSeed*1.7); float in_ = 0.0; for(int i = 0; i < uHoles; i++){ vec2 d = q*0.9 - uHole[i].xy; float l = length(d) + 1e-4; in_ = max(in_, step(l + 0.012, rimR(uHole[i], d/l))); }   // seen only through the holes
    vA = uBack*in_*smoothstep(0.0, 0.02, b - 0.5)*step(h1(id + floor(uT*2.0)), 0.97); lit = 0.86; vTint = 0.0;
  } else {
    vec2 un = u; float e = 0.012; p = cloth(un); rim = vLit; vec3 a = cloth(un + vec2(e, 0)), b = cloth(un + vec2(0, e));
    vec3 n = normalize(cross(a - p, b - p)); if(n.z < 0.0) n = -n;
    lit = clamp(0.5 + (dot(n, uL) - uL.z)*uContrast + rim*uEdge*(n.x*uL.x + n.y*uL.y > 0.0 ? 0.5 : -0.35), 0.0, 1.0);
    vTint = vn(un*3.0 + uT*0.1 + 5.0); vA = 1.0; }
  p = turn(p); float per = 2.6/(2.6 - p.z); vec2 s = p.xy*per*uZoom/dim;
  float cell = uRes.y/uGrid.y*1.06; vS = max(1.2, cell*uDot*per*uZoom*(0.82 + 0.3*lit));
  gl_Position = vA > 0.01 ? vec4(s, 0.0, 1.0) : vec4(9.0, 9.0, 0.0, 1.0); gl_PointSize = vS*(1.0 + uHalo) + 1.5; vLit = lit; }`;

const FS = `#version 300 es
precision highp float; in float vLit; in float vS; in float vTint; in float vA; out vec4 o;
uniform vec3 uHi, uLo; uniform float uBright, uHalo;
void main(){
  float d = length(gl_PointCoord - 0.5)*(vS*(1.0 + uHalo) + 1.5), R = vS*0.5, k = smoothstep(R + 0.6, R - 0.6, d), g = exp(-max(d - R, 0.0)/(R*0.5 + 0.5))*0.22*uHalo*(1.0 - k)*smoothstep(R*(1.0 + uHalo) + 0.7, R, d);
  float l = smoothstep(0.26, 0.46, vLit); vec3 hi = uHi*mix(vec3(0.93, 1.0, 0.97), vec3(1.0, 0.94, 0.97), smoothstep(0.35, 0.65, vTint))*(0.72 + 0.28*smoothstep(0.5, 0.8, vLit));
  vec3 c = mix(uLo*(0.62 + 1.0*vLit), hi, l); o = vec4(c*(k + g)*vA*uBright, 1.0); }`;

class DotCloth {
  constructor(gl) {
    this.gl = gl; this.prog = new Program(gl, VS, FS, 'dot cloth'); this.vao = gl.createVertexArray();
    this.trig = new Trigger(); this.kick = new Trigger(); this.t = 0; this.tear = 0; this.wr = 0; this.shock = 9; this.sa = 0; this.seed = 3; this.goal = [1, 1, 1, 1, 1]; this.now = [1, 1, 1, 1, 1]; this.holes = new Float32Array(36);
  }
  step(prm, a, dt, time, quad, target, hsv) {
    const gl = this.gl, w = target.w, h = target.h, asp = w / h, rt = Math.min(dt, 0.1), D = rt * (prm.speed ?? 1) * prm.rate;
    this.t += D;
    const snd = (key) => { const i = Math.round(prm[key]); return i >= 6 ? prm[key + '_gfx'] || 0 : [0, a.bass || 0, a.mid || 0, a.high || 0, a.level || 0, Math.exp(-(a.kickT ?? 9) / 0.2)][i] || 0; };
    const ease = (v, to, up, dn) => v + (to - v) * Math.min(1, rt * (to > v ? up : dn));
    this.tear = ease(this.tear, snd('band'), 22, 5); this.wr = ease(this.wr, snd('band2'), 25, 8);
    // now and then the cloth tears in other places
    if (this.trig.hit(Math.round(prm.change), a, rt, prm.interval)) { this.goal = this.goal.map(() => Math.random() < 0.3 ? 0.1 : 0.45 + Math.random()); this.seedTo = (this.seedTo ?? this.seed) + 0.6 + Math.random() * 0.8; }
    this.now = this.now.map((v, i) => v + (this.goal[i] - v) * Math.min(1, rt * 6)); this.seed += ((this.seedTo ?? this.seed) - this.seed) * Math.min(1, rt * 6);
    if (this.kick.hit(0, a, rt, 1)) { this.shock = 0; this.sa = 1; }
    this.shock += rt * 2.6; this.sa *= Math.exp(-rt * 2.2);
    const open = prm.tear * 0.6 + this.tear * prm.react, T = this.t, wb = (i, k) => 0.75 + 0.25 * Math.sin(T * (0.5 + i * 0.13) + i * 2.1 + k), H = this.holes, where = Math.round(prm.where), S = prm.hsize;
    let n = 0; const add = (x, y, r, i) => { H.set([x, y, Math.max(0, r * S * open * this.now[i] * wb(i, 0)), i * 5.3 + T * 0.07], n * 4); n++; };
    if (where !== 2) add(Math.sin(T * 0.21) * 0.05, Math.sin(T * 0.17) * 0.1, 0.2 * Math.max(0, open - 0.35) / Math.max(0.2, open) * 1.7, 0);
    if (where !== 1) {
      const f = prm.mirror > 1.5 ? [[1, 1]] : prm.mirror > 0.5 ? [[1, 1], [1, -1]] : [[1, 1], [1, -1], [-1, 1], [-1, -1]], k = asp > 1 ? 1 : 0.75;
      for (const [sx, sy] of f) { add(sx * asp, sy * (0.92 - 0.1 * Math.sin(T * 0.2)), 0.42 * k, 1 + (n % 2)); add(sx * asp * (asp > 1 ? 0.45 : 0.98), sy * (asp > 1 ? 1.02 : 0.42), 0.3 * k, 3 + (n % 2)); }
    }
    if (where !== 2 && prm.mirror > 0.5) { H[0] = 0; if (prm.mirror > 1.5) H[1] = 0; }
    const rows = Math.round(prm.rows), cols = Math.max(4, Math.round(rows * asp)), an = prm.light * Math.PI * 2, L = [Math.cos(an) * 0.75, Math.sin(an) * 0.75, 0.66];
    const hi = hsv(prm.hueHi, prm.satHi, 1), lo = hsv(prm.hueLo, prm.satLo, 1);
    target.bind(); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND); gl.blendEquation(gl.MAX); gl.blendFunc(gl.ONE, gl.ONE);
    const p = this.prog.use(); gl.uniform4fv(p.u('uHole[0]'), H);
    p.f2('uGrid', cols, rows).f2('uRes', w, h).f3('uL', ...L).i1('uHoles', n).i1('uMirror', Math.round(prm.mirror)).f1('uT', T).f1('uWr', prm.wrinkle * (1 + this.wr * prm.react2 * 1.5)).f1('uWs', prm.wsize).f1('uRag', prm.rag).f1('uSeed', this.seed)
      .f1('uDot', prm.dot).f1('uZoom', prm.zoom).f1('uTiltX', prm.tilt * 0.9 + Math.sin(time * 0.23) * 0.12 * prm.sway).f1('uTiltY', prm.turn * 0.9 + Math.sin(time * 0.31) * 0.16 * prm.sway).f1('uBack', prm.back)
      .f1('uShock', this.shock).f1('uShockA', this.sa * prm.shock).f1('uContrast', 1.1 * prm.contrast).f1('uHalo', prm.halo).f1('uEdge', 0.6).f3('uHi', ...hi).f3('uLo', ...lo).f1('uBright', prm.bright);
    gl.bindVertexArray(this.vao);
    if (prm.back > 0.01) { p.f1('uLayer', 1); gl.drawArrays(gl.POINTS, 0, cols * rows); }
    p.f1('uLayer', 0); gl.drawArrays(gl.POINTS, 0, cols * rows);
    gl.bindVertexArray(null); gl.blendEquation(gl.FUNC_ADD); gl.disable(gl.BLEND);
  }
  dispose() { this.prog.dispose(); this.gl.deleteVertexArray(this.vao); }
}

export const DOTCLOTH_GENERATOR = {
  id: 'dotcloth', name: 'Dot Cloth (torn by the bass)', particles: true, onBlack: true,
  create: (gl) => new DotCloth(gl),
  params: [
    ...SEC('Cloth', [
      P('rows', 'Dots from top to bottom', 20, 220, 104, { int: true }), P('dot', 'Dot size', 0.15, 1.2, 0.62), OPT('mirror', 'Mirror', ['Off', 'Left and right', 'Four ways'], 2),
      P('rate', 'Speed', 0, 4, 1), P('wrinkle', 'Folds', 0, 3, 1), P('wsize', 'Smaller folds', 0.3, 3, 1),
    ]),
    ...SEC('Holes', [
      P('tear', 'Always torn', 0, 2, 0.6), P('hsize', 'Hole size', 0.2, 2.5, 1), OPT('where', 'Where it tears', ['Middle and edges', 'Only the middle', 'Only the edges'], 0), P('rag', 'Ragged rim', 0, 2, 1),
      OPT('change', 'Tears elsewhere', ['On every kick', 'Every beat', 'Every 2 beats', 'Every 4 beats', 'On a drop', 'By timer', 'Never'], 3), P('interval', 'Timer (s)', 0.3, 20, 4), P('back', 'Sheet behind (strips)', 0, 1, 0.75),
    ]),
    ...SEC('Sound', [
      OPT('band', 'Holes open with', SND, 1), P('react', 'How much they open', 0, 3, 1), OPT('band2', 'Folds grow with', SND, 3), P('react2', 'How much they grow', 0, 3, 1), P('shock', 'Kick sends a wave', 0, 2, 0.7),
    ]),
    ...SEC('Look', [
      P('hueHi', 'Light hue', 0, 1, 0.62), P('satHi', 'Light colour', 0, 1, 0.06), P('hueLo', 'Shadow hue', 0, 1, 0.655), P('satLo', 'Shadow colour', 0, 1, 0.9), P('contrast', 'Light and shadow', 0, 3, 1), P('light', 'Light from', 0, 1, 0.36), P('halo', 'Glow', 0, 2, 0.5), P('bright', 'Brightness', 0, 2, 1),
    ]),
    ...SEC('Camera', [P('zoom', 'Zoom', 0.3, 3, 1), P('tilt', 'Tilt', -1, 1, 0), P('turn', 'Turn', -1, 1, 0), P('sway', 'Sway', 0, 2, 0.4)]),
  ],
};
