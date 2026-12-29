// Micro Colonies: round crystal colonies under a macro lens. They grow out of the dark, meet and crack into a floor;
// every hit is a new shot (other place, size, light). A height map is drawn first, then it is looked at in 3D with shadows,
// a thin band of focus and streaks on the hits.
import { Program, FULLSCREEN_VS, FBO } from './gl.js';
import { Trigger } from './gen-sim.js';

const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0, extra = {}) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]), ...extra });
const SEC = (sec, list) => list.map((q) => ({ ...q, sec }));
const SND = ['Off', 'Bass', 'Mid', 'High', 'Level (all)', 'Kick hits', 'Graphic: pick on the spectrum…'];
const M = 1.2;   // the height map reaches this much over the edges of the picture

// camera: 1 above the ground, looking down by uCam.x; the height map has the picture's own perspective, so it is equally sharp everywhere
const CAM = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o;
uniform vec4 uCam; uniform vec2 uRes;   // pitch, tan(half fov), aspect, roll
const float HM = 0.17;
vec3 fw(){ return vec3(0.0, -sin(uCam.x), cos(uCam.x)); }
vec3 up(){ return vec3(0.0, cos(uCam.x), sin(uCam.x)); }
vec3 ray(vec2 s){ return fw() + uCam.y*(s.x*uCam.z*vec3(1, 0, 0) + s.y*up()); }
vec2 scr(vec3 p){ vec3 q = p - vec3(0, 1, 0); float d = max(dot(q, fw()), 1e-3); return vec2(q.x/uCam.z, dot(q, up()))/(d*uCam.y); }
float h1(vec2 p){ vec3 q = fract(vec3(p.xyx)*0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }
vec2 h2(vec2 p){ vec3 q = fract(vec3(p.xyx)*vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz)*q.zy); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f); return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y); }
`;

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

const VIEW_FS = CAM + `
uniform sampler2D uMap; uniform vec3 uL, uSpot; uniform vec2 uOff; uniform float uFocus, uAper, uGobo, uSeed, uSpec, uAmb, uShade, uFloor, uFall;
vec2 at(vec3 p){ return scr(vec3(p.x, 0.0, p.z))/${M.toFixed(1)}*0.5 + 0.5; }
float H(vec3 p){ return textureLod(uMap, at(p), 0.0).r; }
float ign(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main(){
  vec2 s = vUv*2.0 - 1.0; float cr = cos(uCam.w), sr = sin(uCam.w); s.x *= uCam.z; s = mat2(cr, sr, -sr, cr)*s; s.x /= uCam.z; s /= 1.0 + 0.55*abs(sr);
  vec3 r = ray(s), e = vec3(0, 1, 0); float ta = -(1.0 - HM)/r.y, tb = -1.0/r.y, j = ign(gl_FragCoord.xy), st = (tb - ta)/40.0, t = ta + st*j, pt = ta; bool hit = false;
  for(int i = 0; i < 41; i++){ vec3 p = e + r*t; if(p.y <= H(p)){ hit = true; break; } pt = t; t += st; }
  if(hit) for(int i = 0; i < 5; i++){ float m = 0.5*(pt + t); vec3 p = e + r*m; if(p.y <= H(p)) t = m; else pt = m; } else t = tb;
  vec3 p = e + r*t; float d = 2.0*t*uCam.y/uRes.y*1.1;
  vec4 m = textureLod(uMap, at(p), 0.0);
  vec3 n = normalize(vec3(H(p - vec3(d, 0, 0)) - H(p + vec3(d, 0, 0)), 2.0*d, H(p - vec3(0, 0, d)) - H(p + vec3(0, 0, d)))), v = -normalize(r);
  // the shadow of what stands between here and the light
  float sh = 1.0; { float hs = (HM - p.y)/max(uL.y, 0.05)/22.0; vec3 q = p + n*d*1.5; for(int i = 0; i < 22; i++){ q += uL*hs*(i == 0 ? 0.3 + 0.7*j : 1.0); sh = min(sh, 1.0 - clamp((H(q) - q.y - 0.0006)/(0.004 + 0.035*hs*float(i)), 0.0, 1.0)); if(sh < 0.02) break; } }
  // shadows of things outside of the picture, thrown along the light
  vec2 ld = normalize(uL.xz + 1e-4), gp = vec2(dot(p.xz, vec2(-ld.y, ld.x)), dot(p.xz, ld)); float gb = vn(gp*vec2(5.5, 1.1) + uSeed*3.1)*0.7 + vn(gp*vec2(14.0, 2.0) - uSeed)*0.3; gb = mix(1.0, smoothstep(0.36, 0.52, gb), uGobo);
  float dif = max(dot(n, uL), 0.0), sp = pow(max(dot(n, normalize(uL + v)), 0.0), 34.0), rimL = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  vec2 sd = p.xz - uSpot.xy; float fall = mix(1.0, 1.0/(1.0 + dot(sd, sd)*uSpot.z), uFall);
  float al = mix(uFloor, 0.45 + 0.55*m.b + m.g*0.35, step(0.01, m.a)), lit = dif*al*mix(0.45, 1.0, m.a) + (sp*0.9*uSpec + rimL*dif*0.5)*step(0.01, m.a);
  float c = (lit*mix(1.0, sh, uShade)*gb*fall*3.6 + uAmb*al*(0.4 + 0.6*n.y));
  float f = uFocus, x = 1.0/f - 1.0/length(p - e), coc = uAper*sign(x)*max(abs(x) - 0.03, 0.0)*0.17;
  o = vec4(c, 0.0, 0.0, coc); }`;

const DOF_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uTex; uniform vec2 uRes; uniform float uMax;
void main(){
  vec4 c = textureLod(uTex, vUv, 0.0); vec2 k = vec2(uRes.y/uRes.x, 1.0); float R = abs(c.a);
  for(int i = 0; i < 6; i++){ float a = float(i)*1.0472; R = max(R, abs(textureLod(uTex, vUv + vec2(cos(a), sin(a))*k*uMax*0.55, 0.0).a)*0.9); }
  R = min(R, uMax); if(R*uRes.y < 0.8){ o = c; return; }
  float a0 = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233)))*43758.5453)*6.2831853, w = 1.0, s = c.r;
  for(int i = 0; i < 40; i++){ float r = sqrt((float(i) + 0.5)/40.0)*R, a = a0 + float(i)*2.3999632; vec4 q = textureLod(uTex, vUv + vec2(cos(a), sin(a))*k*r, 0.0);
    float co = q.a < c.a - 0.002 ? abs(q.a) : min(abs(q.a), abs(c.a) + 0.004), W = smoothstep(r*0.75, r*1.05 + 1e-5, co)*(1.0 + min(q.r, 3.0)*0.7); s += q.r*W; w += W; }
  o = vec4(s/w, 0.0, 0.0, c.a); }`;

const OUT_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uTex; uniform vec2 uRes, uC; uniform vec3 uHi, uLo; uniform float uStreak, uExp, uContrast, uGrain, uVig, uT;
float h1(vec2 p){ vec3 q = fract(vec3(p.xyx)*0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }
void main(){
  float c; float g = h1(gl_FragCoord.xy + fract(uT)*517.0);
  if(uStreak < 0.004) c = textureLod(uTex, vUv, 0.0).r;
  else { vec2 d = vUv - uC; float s = 0.0, m = 0.0; for(int i = 0; i < 18; i++){ float x = textureLod(uTex, uC + d*(1.0 - uStreak*(float(i) + g)/18.0), 0.0).r; s += x; m = max(m, x*(1.0 - float(i)/26.0)); } c = mix(s/18.0, m, 0.42); }
  c = 1.0 - exp(-c*uExp); c = pow(c, uContrast); vec2 q = vUv - 0.5; c *= 1.0 - uVig*smoothstep(0.25, 0.85, length(q))*0.85;
  c += (g - 0.5)*0.07*uGrain*(0.25 + c);
  c = clamp(c, 0.0, 1.0); o = vec4(mix(uLo*c*1.6, mix(uHi, vec3(1), smoothstep(0.75, 1.0, c))*c, smoothstep(0.02, 0.45, c)), 1.0); }`;

const rnd = (a, b) => a + (b - a) * Math.random();
class Colonies {
  constructor(gl) {
    this.gl = gl; const mk = (f, n) => new Program(gl, FULLSCREEN_VS, f, 'colonies ' + n);
    this.pm = mk(MAP_FS, 'map'); this.pv = mk(VIEW_FS, 'view'); this.pd = mk(DOF_FS, 'focus'); this.po = mk(OUT_FS, 'out');
    this.cut = new Trigger(); this.kick = new Trigger(); this.zoom = new Trigger(); this.t = 0; this.streak = 0; this.flash = 0; this.b1 = 0; this.b2 = 0; this.held = 0; this.wait = 0; this.shot({ vary: 1 });
  }
  shot(prm) {
    const v = prm.vary, az = rnd(0, 6.283), m = (r) => 1 + (r - 1) * v;
    this.s = { seed: Math.random() * 90, off: [rnd(-40, 40), rnd(-40, 40)], size: m(Math.exp(rnd(-1.0, 0.75))), az, el: rnd(0.12, 0.7), spot: [rnd(-0.5, 0.5), rnd(0.1, 0.5)], full: m(rnd(0.32, 1.3)), exp: m(Math.exp(rnd(-0.6, 0.45))), gobo: Math.random(), foc: rnd(-0.1, 0.25), c: [rnd(0.35, 0.65), rnd(0.45, 0.7)], dir: rnd(0, 6.283), roll: rnd(-1, 1) };
    this.age = 0; this.g = 0;
  }
  step(prm, a, dt, time, quad, target, hsv) {
    const gl = this.gl, w = target.w, h = target.h, asp = w / h, rt = Math.min(dt, 0.1);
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
    const pitch = 0.95 - prm.tilt * 0.4, tanF = Math.tan(0.36 - 0.06 * prm.tilt) / prm.zoom / (1 + 0.05 * prm.push * Math.min(4, this.age)), cam = [pitch, tanF, asp, S.roll * 0.35 * prm.roll];
    const off = [S.off[0] + Math.cos(S.dir) * this.age * 0.05 * prm.drift, S.off[1] + Math.sin(S.dir) * this.age * 0.05 * prm.drift];
    const az = S.az + prm.light * 6.283 + this.t * 0.12 * prm.lspin, el = Math.max(0.08, Math.min(1.45, S.el * (0.35 + prm.lheight * 1.3))), L = [Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)];
    const fa = pitch - Math.atan(tanF * (S.foc + prm.focus)), foc = 1 / Math.max(0.15, Math.sin(fa));
    this.map ||= new FBO(gl, w, h, 'rgba16f'); this.view ||= new FBO(gl, w, h, 'rgba16f'); this.dof ||= new FBO(gl, w, h, 'rgba16f');
    for (const f of [this.map, this.view, this.dof]) f.resize(w, h);
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    this.map.bind();
    this.pm.use().f4('uCam', ...cam).f2('uRes', w, h).f2('uOff', ...off).f1('uSize', 0.2 * prm.size * S.size).f1('uGrow', this.g).f1('uSpread', 0.9).f1('uSwell', 1 + 0.25 * this.b1 * prm.react)
      .f1('uRough', prm.rough).f1('uRidge', prm.fibres).f1('uSmall', prm.small).f1('uHigh', prm.height).f1('uSeed', S.seed).f1('uT', this.t); quad.draw();
    this.view.bind();
    this.pv.use().tex('uMap', 0, this.map.tex).f4('uCam', ...cam).f2('uRes', w, h).f3('uL', ...L).f3('uSpot', S.spot[0], S.spot[1], 5).f1('uFocus', foc).f1('uAper', prm.blur).f1('uGobo', prm.gobo * Math.min(1, S.gobo * 1.8)).f1('uSeed', S.seed)
      .f1('uSpec', prm.gloss * (1 + this.b2 * prm.react2 * 1.5)).f1('uAmb', prm.fill * 0.12).f1('uShade', prm.shadow).f1('uFloor', prm.floor * 0.3).f1('uFall', prm.pool); quad.draw();
    let out = this.view;
    if (prm.blur > 0.01) { this.dof.bind(); this.pd.use().tex('uTex', 0, this.view.tex).f2('uRes', w, h).f1('uMax', Math.min(0.06, 0.035 * prm.blur)); quad.draw(); out = this.dof; }
    target.bind();
    this.po.use().tex('uTex', 0, out.tex).f2('uRes', w, h).f2('uC', ...S.c).f3('uHi', ...hsv(prm.hueHi, prm.satHi, 1)).f3('uLo', ...hsv(prm.hueLo, prm.satLo, 1)).f1('uStreak', Math.min(0.6, prm.streak * 0.34 * this.streak))
      .f1('uExp', prm.bright * 1.5 * S.exp * (1 + this.b2 * prm.react2 * 0.8 + this.flash * 5)).f1('uContrast', 0.6 + 0.9 * prm.contrast).f1('uGrain', prm.grain).f1('uVig', prm.vig).f1('uT', time); quad.draw();
  }
  dispose() { for (const p of [this.pm, this.pv, this.pd, this.po]) p.dispose(); for (const f of [this.map, this.view, this.dof]) f?.dispose(); }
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
    ...SEC('Light', [
      P('light', 'Light from', 0, 1, 0), P('lheight', 'Light height', 0, 1.5, 0.5), P('lspin', 'Light goes round', -4, 4, 0.5), P('shadow', 'Shadows', 0, 1, 1), P('gobo', 'Shadows from outside', 0, 1, 0.7), P('pool', 'Pool of light', 0, 1, 0.8), P('gloss', 'Gloss', 0, 3, 1), P('fill', 'Light in the shadows', 0, 2, 0.25), P('floor', 'Ground between', 0, 1, 0.08),
    ]),
    ...SEC('Lens', [
      P('focus', 'Focus up / down', -1, 1, 0.05), P('blur', 'Out of focus', 0, 2.5, 1), P('zoom', 'Zoom', 0.5, 3, 1), P('tilt', 'Look along the ground', -0.5, 1, 0.15), P('roll', 'Leaning camera', 0, 1, 0.3), P('push', 'Moves closer', 0, 3, 1), P('drift', 'Drift', 0, 4, 1),
    ]),
    ...SEC('Look', [
      P('hueHi', 'Light hue', 0, 1, 0.68), P('satHi', 'Light colour', 0, 1, 0.025), P('hueLo', 'Shadow hue', 0, 1, 0.7), P('satLo', 'Shadow colour', 0, 1, 0.09), P('bright', 'Brightness', 0.2, 3, 1), P('contrast', 'Contrast', 0, 2.5, 1), P('grain', 'Film grain', 0, 2, 0.5), P('vig', 'Dark corners', 0, 1, 0.35),
    ]),
  ],
};
