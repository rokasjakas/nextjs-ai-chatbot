// Micro Colonies: round crystal colonies under a macro lens. They grow out of the dark, meet and crack into a floor;
// every hit is a new shot (other place, size, light). A height map is drawn first, then it is looked at in 3D with shadows,
// a thin band of focus and streaks on the hits.
import { MacroLens, LENS_PARAMS, CAM, M } from './macro-lens.js';
import { Trigger } from './gen-sim.js';

const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0, extra = {}) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]), ...extra });
const SEC = (sec, list) => list.map((q) => ({ ...q, sec }));
const SND = ['Off', 'Bass', 'Mid', 'High', 'Level (all)', 'Kick hits', 'Graphic: pick on the spectrum…'];
const MAP_FS = CAM + `
uniform vec2 uOff; uniform float uSize, uGrow, uSpread, uRough, uRidge, uSmall, uHigh, uSeed, uT, uSwell;
float an(float a, float n, float y){ float x = a*n, i = floor(x), f = fract(x); f = f*f*(3.0 - 2.0*f); return mix(vn(vec2(mod(i, n) + 0.5, y)), vn(vec2(mod(i + 1.0, n) + 0.5, y)), f); }
// colonies of one size: height, fibres, id, rim
vec4 layer(vec2 p, float sd, float dens, float px){
  vec2 c = floor(p); float b1 = 9.0, b2 = 9.0, rr = 1.0; vec2 bd = vec2(0), id = vec2(0);
  for(int j = -1; j <= 1; j++) for(int i = -1; i <= 1; i++){
    vec2 g = c + vec2(i, j), r = h2(g + sd); if(h1(g*1.7 + sd + 3.0) > dens) continue;
    float born = h1(g + sd*1.3 + 11.0), gr = clamp(uGrow*(1.0 + uSpread) - born*uSpread, 0.0, 1.0); gr = 1.0 - (1.0 - gr)*(1.0 - gr); if(gr < 0.01) continue;
    vec2 d = p - g - 0.2 - 0.6*r; float R = mix(0.28, 0.86, h1(g + sd + 5.0))*gr*uSwell, l = length(d);
    float w = l/R; if(w < b1){ b2 = b1; b1 = w; bd = d; id = g; rr = R; } else if(w < b2) b2 = w; }
  if(b1 > 1.4) return vec4(0);
  float l = length(bd), a = atan(bd.y, bd.x)/6.2831853 + 0.5, k = h1(id + sd + 21.0);
  float edge = 1.0 + 0.10*(an(a, 7.0, k*9.0) - 0.5) + 0.07*(an(a, 23.0, k*5.0) - 0.5);
  float rim = edge - b1, gap = (b2 - b1)*0.5, e = min(rim, gap*1.3); if(rim < 0.0) return vec4(0);
  // fibres run out from the middle, finer ones on top; thin rings and grain
  float n1 = floor(26.0 + 34.0*k), f1 = an(a, n1, l*2.0 + k*30.0), f2 = an(a, n1*3.0, l*7.0 + k*17.0), out_ = smoothstep(0.05, 0.6, b1);
  float fib = (0.5 - pow(1.0 - abs(f1*2.0 - 1.0), 3.0) + (f2 - 0.5)*0.8)*out_*(0.35 + 0.9*fract(k*7.3));
  float wall = smoothstep(0.0, 0.045 + px*2.0, e), base = mix(0.35, 1.0, k)*(0.80 + 0.2*sqrt(max(0.0, 1.0 - b1*b1)));
  float tilt = dot(bd, h2(id + sd + 9.0) - 0.5)*0.35;
  return vec4(wall*(base + tilt + fib*0.12*uRidge), fib, k, e); }
void main(){
  vec2 s = (vUv*2.0 - 1.0)*${M.toFixed(1)}; vec3 r = ray(s); float t = -1.0/min(r.y, -0.02); vec2 g = r.xz*t + uOff; float px = t*uCam.y*2.0/uRes.y;
  vec2 wb = (vec2(vn(g*9.0/uSize + uSeed), vn(g*9.0/uSize - uSeed)) - 0.5)*0.10*uSize;
  vec4 A = layer((g + wb)/uSize, uSeed, 0.86, px/uSize), B = layer((g + wb*0.4)/(uSize*0.27) + 7.3, uSeed + 40.0, uSmall, px/uSize*3.7);
  float hA = A.x*uHigh*min(0.13, 0.05 + uSize*0.15)*0.9, hB = B.x*uHigh*min(0.05, 0.016 + uSize*0.09); bool big = hA >= hB; vec4 C = big ? A : B; float h = max(hA, hB);
  // fine skin: worm-like wrinkles, everywhere on the colonies
  float q = 1.0/uSize, w1 = 1.0 - abs(2.0*vn(g*vec2(150.0, 230.0) + uSeed + vec2(vn(g*70.0)*4.0, 0)) - 1.0), w2 = vn(g*vec2(330.0, 420.0) - uSeed), on = smoothstep(0.0, 0.004, h);
  h += on*((w1 - 0.5)*0.0021 + (w2 - 0.5)*0.0014)*uRough;
  h += (1.0 - on)*vn(g*90.0)*0.0015;
  o = vec4(min(h, HM), C.y, C.z, on*(0.5 + 0.5*smoothstep(0.0, 0.10, C.w))); }`;

const rnd = (a, b) => a + (b - a) * Math.random();
class Colonies {
  constructor(gl) {
    this.lens = new MacroLens(gl, MAP_FS, 'colonies');
    this.cut = new Trigger(); this.kick = new Trigger(); this.zoom = new Trigger(); this.t = 0; this.streak = 0; this.flash = 0; this.b1 = 0; this.b2 = 0; this.held = 0; this.wait = 0; this.shot({ vary: 1 });
  }
  shot(prm) {
    const v = prm.vary, az = rnd(0, 6.283), m = (r) => 1 + (r - 1) * v;
    this.s = { seed: Math.random() * 90, off: [rnd(-40, 40), rnd(-40, 40)], size: m(Math.exp(rnd(-1.0, 0.75))), az, el: rnd(0.12, 0.7), spot: [rnd(-0.5, 0.5), rnd(0.1, 0.5)], full: m(rnd(0.32, 1.3)), exp: m(Math.exp(rnd(-0.6, 0.45))), gobo: Math.random(), foc: rnd(-0.1, 0.25), c: [rnd(0.35, 0.65), rnd(0.45, 0.7)], dir: rnd(0, 6.283), roll: rnd(-1, 1) };
    this.age = 0; this.g = 0;
  }
  step(prm, a, dt, time, quad, target, hsv) {
    const rt = Math.min(dt, 0.1);
    const snd = (key) => { const i = Math.round(prm[key]); return i >= 6 ? prm[key + '_gfx'] || 0 : [0, a.bass || 0, a.mid || 0, a.high || 0, a.level || 0, Math.exp(-(a.kickT ?? 9) / 0.2)][i] || 0; };
    const ease = (v, to, up, dn) => v + (to - v) * Math.min(1, rt * (to > v ? up : dn));
    this.b1 = ease(this.b1, snd('band'), 26, 7); this.b2 = ease(this.b2, snd('band2'), 30, 9);
    if (this.cut.hit(Math.round(prm.change), a, rt, prm.interval)) { this.shot(prm); this.wait = 0; this.held = 0; if (Math.random() < prm.flash * 0.5) this.flash = 1; }
    if (this.zoom.hit(0, a, rt, 1)) this.streak = 1;
    // the clock of the shot stands still and jumps, like a cut-up film
    this.held += rt * (prm.speed ?? 1) * prm.rate; this.wait -= rt;
    let D = this.held; if (prm.stutter > 0.01) { if (this.wait > 0) D = 0; else this.wait = Math.random() < prm.stutter ? rnd(0.03, 0.05 + 0.16 * prm.stutter) : 0; }
    if (D) this.held = 0; this.t += D; this.age += D;
    this.streak *= Math.exp(-rt * 7); this.flash *= Math.exp(-rt * 9);
    const S = this.s, full = prm.amount * S.full;
    this.g = Math.min(1.3, full * (1 - Math.exp(-this.age * 1.5 * prm.grow)) + 0.05 * Math.min(1, this.age) + this.b1 * prm.react * 0.5);
    const off = [S.off[0] + Math.cos(S.dir) * this.age * 0.05 * prm.drift, S.off[1] + Math.sin(S.dir) * this.age * 0.05 * prm.drift];
    this.lens.shoot(prm, S, { t: this.t, age: this.age, time, glow: this.b2 * prm.react2, flash: this.flash, streak: this.streak, floor: prm.floor * 0.3 }, quad, target, hsv,
      (p) => p.f2('uOff', ...off).f1('uSize', 0.2 * prm.size * S.size).f1('uGrow', this.g).f1('uSpread', 0.9).f1('uSwell', 1 + 0.25 * this.b1 * prm.react).f1('uRough', prm.rough).f1('uRidge', prm.fibres).f1('uSmall', prm.small).f1('uHigh', prm.height).f1('uT', this.t));
  }
  dispose() { this.lens.dispose(); }
}

export const COLONIES_GENERATOR = {
  id: 'colonies', name: 'Micro Colonies (macro lens)', particles: true, onBlack: true,
  create: (gl) => new Colonies(gl),
  params: [
    ...SEC('Colonies', [
      P('size', 'Size', 0.25, 3, 1), P('amount', 'How far they grow', 0.1, 1.3, 0.9), P('grow', 'Growing speed', 0.05, 6, 1.6), P('small', 'Small ones between', 0, 1, 0.6), P('height', 'Height', 0, 1.5, 1),
      P('fibres', 'Fibres', 0, 3, 1), P('rough', 'Fine skin', 0, 3, 1),
    ]),
    ...SEC('Shots', [
      OPT('change', 'New shot', ['On every kick', 'Every beat', 'Every 2 beats', 'Every 4 beats', 'On a drop', 'By timer', 'Never'], 2), P('interval', 'Timer (s)', 0.2, 20, 2), P('vary', 'Shots differ', 0, 1, 1), P('stutter', 'Jumpy film', 0, 1, 0.5), P('flash', 'White flashes', 0, 1, 0.25),
      P('rate', 'Speed', 0, 4, 1),
    ]),
    ...SEC('Sound', [
      OPT('band', 'Colonies swell with', SND, 1), P('react', 'How much they swell', 0, 2, 0.5), OPT('band2', 'Light flares with', SND, 3), P('react2', 'How much it flares', 0, 3, 0.8), P('streak', 'Kick pulls the picture', 0, 2, 1),
    ]),
    ...LENS_PARAMS('Light'), { ...P('floor', 'Ground between', 0, 1, 0.08), sec: 'Light' }, ...LENS_PARAMS('Lens'), ...LENS_PARAMS('Look'),
  ],
};
