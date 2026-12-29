// Living Folds: a skin of fibres under a macro lens. The fibres run between points like the lines between magnets, so they
// pinch together into fans and petals; the points wander, and the folds open and close with the sound.
import { MacroLens, LENS_PARAMS, CAM, M } from './macro-lens.js';
import { Trigger } from './gen-sim.js';

const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0, extra = {}) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]), ...extra });
const SEC = (sec, list) => list.map((q) => ({ ...q, sec }));
const SND = ['Off', 'Bass', 'Mid', 'High', 'Level (all)', 'Kick hits', 'Graphic: pick on the spectrum…'];
const N = 8;

const MAP_FS = CAM + `
uniform vec4 uPt[${N}]; uniform vec2 uOff; uniform int uN; uniform float uSeed, uT, uBig, uMidF, uFine, uRough, uWob, uOpen, uSharp;
// noise that repeats every n, so the lines close around a point
float pn(float x, float n, float y){ float i = floor(x), f = fract(x); f = f*f*(3.0 - 2.0*f); return mix(vn(vec2(mod(i, n) + 0.5, y)), vn(vec2(mod(i + 1.0, n) + 0.5, y)), f); }
void main(){
  vec2 s = (vUv*2.0 - 1.0)*${M.toFixed(1)}; vec3 r = ray(s); float t = -1.0/min(r.y, -0.02); vec2 g = r.xz*t, w = g + uOff; float px = t*uCam.y*2.0/uRes.y;
  vec2 z = g + (vec2(vn(w*3.1 + uSeed), vn(w*3.1 - uSeed + 7.0)) - 0.5)*0.22*uWob + (vec2(vn(w*11.0 - uSeed), vn(w*11.0 + uSeed)) - 0.5)*0.03*uWob;
  float a = 0.0, l = 0.0; vec2 dA = vec2(0);
  for(int i = 0; i < uN; i++){ vec2 d = z - uPt[i].xy; float q = dot(d, d) + 1e-5; a += uPt[i].z*atan(d.y, d.x); l += uPt[i].z*0.5*log(q); dA += uPt[i].z*vec2(-d.y, d.x)/q; }
  a /= 6.2831853; float k = length(dA)/6.2831853 + 1e-3;                       // turns, and turns per unit of ground
  // three sizes of folds across the lines; every one as high as its own width allows, so they flatten out into the pinch
  float h = 0.075*uBig*0.25, fib = 0.0, crease = 1.0, id = 0.0;
  { float n = 7.0, x = pn(a*n + uT*0.13, n, l*0.55 + uSeed + uT*0.05), v = 1.0 - pow(abs(2.0*x - 1.0), mix(1.0, 0.45, uSharp)); float wd = 1.0/(n*k), am = min(0.15, wd*0.55)*uOpen*uBig; h += (0.25 + v)*am*0.62; crease = mix(1.0, smoothstep(0.0, 0.35, v), 0.6); id = x; }
  { float n = 47.0, x = pn(a*n - uT*0.21, n, l*1.3 - uSeed), v = 1.0 - pow(abs(2.0*x - 1.0), 0.8), wd = 1.0/(n*k); h += v*min(0.024, wd*0.75)*uMidF*smoothstep(1.5, 5.0, wd/px); crease *= mix(1.0, 0.55 + 0.45*smoothstep(0.0, 0.5, v), min(1.0, uMidF)); fib += (v - 0.5)*0.5; }
  { float n = 173.0, x = pn(a*n, n, l*4.5 + uSeed*2.0), wd = 1.0/(n*k), on = smoothstep(1.3, 4.0, wd/px); h += (x - 0.5)*min(0.006, wd*0.95)*uFine*on; fib += (x - 0.5)*on; }
  { float n = 613.0, x = pn(a*n, n, l*13.0 - uSeed), wd = 1.0/(n*k), on = smoothstep(1.3, 4.0, wd/px); h += (x - 0.5)*min(0.0022, wd*0.8)*uFine*on; }
  float w1 = 1.0 - abs(2.0*vn(w*vec2(150.0, 230.0) + uSeed + vec2(vn(w*70.0)*4.0, 0)) - 1.0), w2 = vn(w*vec2(330.0, 420.0) - uSeed);
  h += ((w1 - 0.5)*0.0018 + (w2 - 0.5)*0.0014)*uRough;
  o = vec4(clamp(h, 0.0, HM - 0.002), fib, id, max(crease, 0.02)); }`;

const rnd = (a, b) => a + (b - a) * Math.random();
class Folds {
  constructor(gl) {
    this.gl = gl; this.lens = new MacroLens(gl, MAP_FS, 'folds'); this.cut = new Trigger(); this.zoom = new Trigger(); this.t = 0; this.streak = 0; this.b1 = 0; this.b2 = 0; this.pt = new Float32Array(N * 4); this.asp = 1.78; this.shot({ vary: 1 });
  }
  // the points: a few in the picture, the others around it, as many of one kind as of the other
  place(asp) { return Array.from({ length: N }, (_, i) => { const near = i < 3, b = 0.35 + asp * 0.42; return near ? [rnd(-b, b) * 0.75, rnd(0.4, 1.15)] : [rnd(-1, 1) * (b + 0.35), rnd(-0.1, 2.1)]; }); }
  light(prm) { const v = prm.vary; return { az: rnd(0, 6.283), el: rnd(0.14, 0.5), spot: [rnd(-0.5, 0.5), rnd(0.55, 1.1)], exp: 1 + (Math.exp(rnd(-1.0, 0.0)) - 1) * v, gobo: Math.random(), foc: rnd(-0.15, 0.25), roll: rnd(-1, 1) }; }
  shot(prm) { this.s = { seed: Math.random() * 90, off: [rnd(-40, 40), rnd(-40, 40)], c: [rnd(0.35, 0.65), rnd(0.45, 0.7)], dir: rnd(0, 6.283), ...this.light(prm) }; this.goal = { ...this.s }; this.age = 0; this.now = this.place(this.asp); this.to = this.now.map((p) => [...p]); this.ph = Array.from({ length: N * 2 }, () => rnd(0, 6.283)); }
  step(prm, a, dt, time, quad, target, hsv) {
    const rt = Math.min(dt, 0.1), D = rt * (prm.speed ?? 1) * prm.rate; this.asp = target.w / target.h;
    const snd = (key) => { const i = Math.round(prm[key]); return i >= 6 ? prm[key + '_gfx'] || 0 : [0, a.bass || 0, a.mid || 0, a.high || 0, a.level || 0, Math.exp(-(a.kickT ?? 9) / 0.2)][i] || 0; };
    const ease = (v, to, up, dn) => v + (to - v) * Math.min(1, rt * (to > v ? up : dn));
    this.b1 = ease(this.b1, snd('band'), 14, 4); this.b2 = ease(this.b2, snd('band2'), 30, 9);
    if (this.cut.hit(Math.round(prm.change), a, rt, prm.interval)) {
      if (Math.round(prm.how) === 1) this.shot(prm);
      else { this.to = this.place(this.asp); this.goal = { ...this.s, ...this.light(prm) }; }
    }
    if (this.zoom.hit(0, a, rt, 1)) this.streak = 1;
    this.t += D; this.age += D; this.streak *= Math.exp(-rt * 7);
    const S = this.s, G = this.goal, e = 1 - Math.exp(-D * 1.6); for (const k of ['el', 'exp', 'gobo', 'foc', 'roll']) S[k] += (G[k] - S[k]) * e;
    S.az += Math.atan2(Math.sin(G.az - S.az), Math.cos(G.az - S.az)) * e; S.spot = S.spot.map((v, i) => v + (G.spot[i] - v) * e);
    this.now.forEach((p, i) => { for (const k of [0, 1]) p[k] += (this.to[i][k] - p[k]) * e; const w = 0.13 * prm.wander, T = this.t * 0.45; this.pt.set([p[0] + Math.sin(T * (0.8 + i * 0.07) + this.ph[i]) * w, p[1] + Math.sin(T * (0.7 + i * 0.09) + this.ph[i + N]) * w, i % 2 ? -1 : 1, 0], i * 4); });
    const n = Math.max(2, Math.min(N, Math.round(prm.points))), off = [S.off[0] + Math.cos(S.dir) * this.t * 0.02 * prm.drift, S.off[1] + Math.sin(S.dir) * this.t * 0.02 * prm.drift];
    this.lens.shoot(prm, S, { t: this.t, age: this.age, time, glow: this.b2 * prm.react2, flash: 0, streak: this.streak, floor: 0.4 }, quad, target, hsv, (p) => {
      this.gl.uniform4fv(p.u('uPt[0]') || p.u('uPt'), this.pt);
      p.f2('uOff', ...off).i1('uN', n).f1('uT', this.t).f1('uBig', prm.folds).f1('uMidF', prm.pleats).f1('uFine', prm.fibres).f1('uRough', prm.rough).f1('uWob', prm.wob).f1('uSharp', prm.sharp).f1('uOpen', 0.75 + this.b1 * prm.react);
    });
  }
  dispose() { this.lens.dispose(); }
}

export const FOLDS_GENERATOR = {
  id: 'folds', name: 'Living Folds (macro lens)', particles: true, onBlack: true,
  create: (gl) => new Folds(gl),
  params: [
    ...SEC('Folds', [
      P('points', 'Points where they pinch', 2, N, 6, { int: true }), P('folds', 'Big folds', 0, 2, 1), P('sharp', 'Sharp ridges', 0, 1, 0.4), P('pleats', 'Pleats', 0, 2, 1), P('fibres', 'Fibres', 0, 3, 1), P('rough', 'Fine skin', 0, 3, 1), P('wob', 'Crooked lines', 0, 3, 1),
    ]),
    ...SEC('Motion', [
      P('rate', 'Speed', 0, 4, 1), P('wander', 'Points wander', 0, 3, 1), OPT('change', 'Folds elsewhere', ['On every kick', 'Every beat', 'Every 2 beats', 'Every 4 beats', 'On a drop', 'By timer', 'Never'], 3), OPT('how', 'How it changes', ['Flows over', 'Cuts to a new shot'], 0), P('interval', 'Timer (s)', 0.2, 20, 4), P('vary', 'Light differs', 0, 1, 1),
    ]),
    ...SEC('Sound', [
      OPT('band', 'Folds open with', SND, 1), P('react', 'How much they open', 0, 3, 0.8), OPT('band2', 'Light flares with', SND, 3), P('react2', 'How much it flares', 0, 3, 0.8), P('streak', 'Kick pulls the picture', 0, 2, 0.35),
    ]),
    ...LENS_PARAMS('Light', { pool: 0.6 }), ...LENS_PARAMS('Lens'), ...LENS_PARAMS('Look'),
  ],
};
