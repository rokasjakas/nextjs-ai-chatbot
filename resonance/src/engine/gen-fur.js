// Wind Fur: long soft fur seen from above. Gusts part it and press it flat, clumps of tips catch the light.
// Drawn in layers from the tips down to the skin; the wind is a small picture of its own.
import { Program, FULLSCREEN_VS, FBO } from './gl.js';
import { Trigger } from './gen-sim.js';

const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0, extra = {}) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]), ...extra });
const SEC = (sec, list) => list.map((q) => ({ ...q, sec }));
const SND = ['Off', 'Bass', 'Mid', 'High', 'Level (all)', 'Kick hits', 'Graphic: pick on the spectrum…'];
const N = 8;
const HASH = `
float h1(vec2 p){ vec3 q = fract(vec3(p.xyx)*0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }
vec2 h2(vec2 p){ return vec2(h1(p), h1(p + 57.3)); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f); return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y); }`;

// one tile of fur, repeated: r = how long the hair here is, gb = where its clump pulls it, a = tone of the clump
const HAIR_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; ${HASH}
vec3 cell(vec2 p, float n){ vec2 i = floor(p), f = p - i, best = vec2(0); float d = 9.0, id = 0.0; for(int y = -1; y <= 1; y++) for(int x = -1; x <= 1; x++){ vec2 c = vec2(x, y), k = mod(i + c, n), q = c + 0.15 + 0.7*h2(k + n) - f; float e = dot(q, q); if(e < d){ d = e; best = q; id = h1(k + n*3.0); } } return vec3(best, id); }
void main(){ vec3 a = cell(vUv*26.0, 26.0), b = cell(vUv*61.0, 61.0), h = cell(vUv*256.0, 256.0); float r = length(h.xy);
  o = vec4(smoothstep(0.85, 0.1, r)*(0.6 + 0.4*h.z), a.xy/26.0*0.75 + b.xy/61.0*0.6, a.z*0.6 + b.z*0.4); }`;

const WIND_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform vec4 uG[${N}]; uniform int uN; uniform vec2 uSpan; uniform vec3 uFlow; uniform float uT, uTurb, uFlut; ${HASH}
void main(){ vec2 p = (vUv*2.0 - 1.0)*uSpan; vec2 q = p*0.55 + uFlow.xy*uT*0.25; float e = 0.05;
  float n0 = vn(q*1.6 + uT*0.05), nx = vn((q + vec2(e, 0))*1.6 + uT*0.05), ny = vn((q + vec2(0, e))*1.6 + uT*0.05);
  vec2 w = vec2(ny - n0, n0 - nx)/e*0.33*uTurb + uFlow.xy*uFlow.z*(0.6 + 0.8*vn(p*1.1 - uFlow.xy*uT*0.8));
  float press = 0.0;
  for(int i = 0; i < uN; i++){ vec2 d = p - uG[i].xy; float r = length(d) + 1e-4, R = uG[i].z, k = r/R; w += d/r*uG[i].w*1.35*k*exp(1.0 - k*1.0)*smoothstep(2.8, 1.0, k); press += abs(uG[i].w)*exp(-k*k*1.6); }
  vec2 f = p*4.5 - uFlow.xy*uT*1.5; w += (vec2(vn(f + vec2(uT*0.9, 0)), vn(f + vec2(7.0, uT*0.8))) - 0.5)*0.42*uFlut;
  float l = length(w); w *= 1.0/(1.0 + 0.35*l); o = vec4(w, press, 1.0); }`;

const FUR_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uHair, uWind; uniform vec2 uRes, uOff, uSpan, uLd; uniform vec3 uRoot, uMid, uTip; uniform float uLen, uDen, uClump, uZoom, uSoft, uBright, uContrast, uPress, uDeep, uGlow, uT, uGrain, uEye; uniform int uL; ${HASH}
void main(){
  vec2 s = (vUv*2.0 - 1.0)*vec2(uRes.x/uRes.y, 1.0)/uZoom; float A = 0.0, H = 0.0, T = 0.0, S = 0.0, n = float(uL), j = h1(gl_FragCoord.xy) - 0.5;
  for(int i = 0; i < uL; i++){
    float h = 1.0 - (float(i) + 0.5 + j*0.45)/n; vec2 p = s*(1.0 + (1.0 - h)*uLen*uEye);                  // the deeper, the further out the ray lands
    vec3 w = textureLod(uWind, p/uSpan*0.5 + 0.5, 0.0).xyz; float b = pow(h, 1.6); vec2 q = p - w.xy*b*uLen*0.62;
    vec2 u = (q + uOff)*0.34*uDen; vec4 c = texture(uHair, u); c = texture(uHair, u + c.yz*b*uClump*0.55);
    float up = c.x*(1.0 - clamp(w.z*uPress, 0.0, 0.8)*0.75)*(0.8 + 0.35*c.w), near = smoothstep(0.034, 0.004, length(c.yz)), a = smoothstep(h*0.8 - uSoft*0.3, h*0.8 + 0.12 + uSoft*0.35, up)*(0.3 + 0.2*h);
    a *= 1.0 - A; A += a; H += a*h; T += a*(0.45*c.w + near*(0.3 + 0.9*h)); S += a*dot(w.xy, uLd); if(A > 0.97) break; }
  H /= max(A, 1e-3); T /= max(A, 1e-3); S /= max(A, 1e-3); vec3 wc = textureLod(uWind, s/uSpan*0.5 + 0.5, 0.0).xyz;
  float v = clamp(H*A*1.25, 0.0, 1.3); v = mix(v, v*v*1.3, uDeep); v *= 0.1 + 1.0*T; float comb = smoothstep(0.1, 1.15, length(wc.xy)); v *= mix(1.0, 0.38 + 0.8*comb, min(uGlow, 1.5)*0.8); v *= 1.0 + 0.5*clamp(S, -0.8, 1.2); v += uGlow*0.2*comb*comb*H;
  v *= 1.0 - 0.82*smoothstep(0.05, 0.75, wc.z*uPress); v = max(0.0, (v - 0.4)*uContrast + 0.4)*uBright; v = v < 0.5 ? v : 0.5 + 0.75*(1.0 - exp(-(v - 0.5)*1.05));
  vec3 col = v < 0.55 ? mix(uRoot, uMid, smoothstep(0.0, 0.55, v)) : mix(uMid, uTip, min(1.0, (v - 0.55)/0.6)); col += uTip*max(0.0, v - 1.3)*0.2;
  col += (h1(gl_FragCoord.xy + fract(uT)*317.0) - 0.5)*0.05*uGrain*(0.3 + v); o = vec4(max(col, 0.0), 1.0); }`;

const rnd = (a, b) => a + (b - a) * Math.random();
class Fur {
  constructor(gl) {
    this.gl = gl; const mk = (f, n) => new Program(gl, FULLSCREEN_VS, f, 'fur ' + n);
    this.ph = mk(HAIR_FS, 'hair'); this.pw = mk(WIND_FS, 'wind'); this.pf = mk(FUR_FS, 'layers');
    this.trig = new Trigger(); this.t = 0; this.b1 = 0; this.b2 = 0; this.g = []; this.gu = new Float32Array(N * 4); this.dir = rnd(0, 6.28); this.off = [rnd(0, 9), rnd(0, 9)]; this.wait = 0;
  }
  gust(asp, k) { const a = rnd(0, 6.283); if (this.g.length >= N) this.g.shift(); this.g.push({ x: rnd(-asp, asp), y: rnd(-1, 1), vx: Math.cos(a) * 0.3, vy: Math.sin(a) * 0.3, r: rnd(0.45, 0.95), k: k * rnd(0.75, 1.2), age: 0, life: rnd(1.6, 3.6), s: rnd(0, 9) }); }
  step(prm, a, dt, time, quad, target, hsv) {
    const gl = this.gl, w = target.w, h = target.h, asp = w / h, rt = Math.min(dt, 0.1), D = rt * (prm.speed ?? 1) * prm.rate;
    const snd = (key) => { const i = Math.round(prm[key]); return i >= 6 ? prm[key + '_gfx'] || 0 : [0, a.bass || 0, a.mid || 0, a.high || 0, a.level || 0, Math.exp(-(a.kickT ?? 9) / 0.2)][i] || 0; };
    const ease = (v, to, up, dn) => v + (to - v) * Math.min(1, rt * (to > v ? up : dn));
    this.b1 = ease(this.b1, snd('band'), 9, 3); this.b2 = ease(this.b2, snd('band2'), 24, 7);
    if (this.trig.hit(Math.round(prm.gusts), a, rt, prm.interval) && prm.force > 0.01) this.gust(asp / prm.zoom, 1);
    this.wait -= D; if (this.wait < 0 && prm.calm > 0.01) { this.wait = rnd(0.5, 1.3) / prm.calm; this.gust(asp / prm.zoom, 0.7); }
    this.t += D * (1 + this.b1 * prm.react); this.dir += Math.sin(this.t * 0.37) * D * 0.35 * prm.turn; const fl = [Math.cos(this.dir), Math.sin(this.dir)];
    const span = [asp / prm.zoom * 1.9 + 0.2, 1.9 / prm.zoom + 0.2]; this.gu.fill(0); let n = 0;
    this.g = this.g.filter((g) => (g.age += D) < g.life);
    for (const g of this.g) { g.x += (g.vx + fl[0] * 0.25 + Math.sin(this.t * 1.3 + g.s) * 0.2) * D; g.y += (g.vy + fl[1] * 0.25 + Math.cos(this.t * 1.1 + g.s) * 0.2) * D; const u = g.age / g.life, e = Math.min(1, g.age / 0.28) * (1 - u) ** 0.8; this.gu.set([g.x, g.y, g.r * prm.gsize * (0.75 + 0.5 * u), g.k * e * prm.force * (1 + this.b1 * prm.react)], n++ * 4); }
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    if (!this.hair) { this.hair = new FBO(gl, 1024, 1024, 'rgba16f'); this.hair.bind(); this.ph.use(); quad.draw(); gl.bindTexture(gl.TEXTURE_2D, this.hair.tex); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT); }
    const wh = 160, ww = Math.max(32, Math.min(480, Math.round(wh * asp))); this.wind ||= new FBO(gl, ww, wh, 'rgba16f'); this.wind.resize(ww, wh); this.wind.bind();
    const p = this.pw.use(); gl.uniform4fv(p.u('uG[0]') || p.u('uG'), this.gu); p.i1('uN', n).f2('uSpan', ...span).f3('uFlow', fl[0], fl[1], prm.breeze * (1 + 0.6 * this.b1 * prm.react)).f1('uT', this.t).f1('uTurb', prm.turb).f1('uFlut', prm.flutter); quad.draw();
    const hue = prm.hue + this.t * 0.02 * prm.cycle, A = 2.2 + this.t * 0.1; target.bind();
    this.pf.use().tex('uHair', 0, this.hair.tex).tex('uWind', 1, this.wind.tex).f2('uRes', w, h).f2('uOff', this.off[0] + this.t * 0.03 * prm.drift, this.off[1] + this.t * 0.02 * prm.drift).f2('uSpan', ...span).f2('uLd', Math.cos(A) * prm.side, Math.sin(A) * prm.side)
      .f3('uRoot', ...hsv(prm.hue2, prm.sat, 0.13 * prm.root)).f3('uMid', ...hsv(hue, prm.sat, 0.6)).f3('uTip', ...hsv(hue + 0.004, prm.sat * 0.97, 1)).f1('uLen', prm.length).f1('uEye', prm.view).f1('uDen', prm.density).f1('uClump', prm.clump).f1('uZoom', prm.zoom).f1('uSoft', prm.soft)
      .f1('uBright', prm.bright * (1 + this.b2 * prm.react2 * 0.7)).f1('uContrast', prm.contrast).f1('uPress', prm.press * 0.55).f1('uDeep', prm.deep).f1('uGlow', prm.glow).f1('uT', time).f1('uGrain', prm.grain).i1('uL', Math.round(prm.layers)); quad.draw();
  }
  dispose() { for (const p of [this.ph, this.pw, this.pf]) p.dispose(); this.hair?.dispose(); this.wind?.dispose(); }
}

export const FUR_GENERATOR = {
  id: 'fur', name: 'Wind Fur', particles: true, onBlack: false,
  create: (gl) => new Fur(gl),
  params: [
    ...SEC('Fur', [P('length', 'Hair length', 0.05, 2, 0.8), P('density', 'Fine / thick hairs', 0.3, 3, 1), P('clump', 'Tips stick together', 0, 3, 1.4), P('soft', 'Softness', 0, 2, 0.6), P('layers', 'Layers (quality)', 12, 80, 40, { int: true })]),
    ...SEC('Wind', [
      P('rate', 'Speed', 0, 4, 1), OPT('gusts', 'Gust', ['On every kick', 'Every beat', 'Every 2 beats', 'Every 4 beats', 'On a drop', 'By timer', 'Never'], 1), P('interval', 'Timer (s)', 0.2, 10, 1.5), P('force', 'Gust strength', 0, 3, 1), P('gsize', 'Gust size', 0.2, 3, 1), P('press', 'Gusts press it flat', 0, 2, 1),
      P('calm', 'Gusts without sound', 0, 3, 0.6), P('breeze', 'Steady wind', 0, 3, 0.35), P('turn', 'Wind turns', 0, 4, 1), P('turb', 'Swirls', 0, 3, 1), P('flutter', 'Flutter', 0, 3, 0.7),
    ]),
    ...SEC('Sound', [OPT('band', 'Wind grows with', SND, 1), P('react', 'How much it grows', 0, 3, 0.8), OPT('band2', 'Light flares with', SND, 3), P('react2', 'How much it flares', 0, 3, 0.5)]),
    ...SEC('Camera', [P('zoom', 'Zoom', 0.4, 4, 1), P('view', 'Seen from close up', 0, 2, 1), P('drift', 'Drift', 0, 5, 1)]),
    ...SEC('Look', [
      P('hue', 'Fur hue', 0, 1, 0.752), P('hue2', 'Root hue', 0, 1, 0.8), P('sat', 'Colour', 0, 1, 0.94), P('cycle', 'Hue travels', 0, 5, 0), P('root', 'Light at the roots', 0, 3, 1), P('deep', 'Deep shadows', 0, 1, 0.3), P('glow', 'Combed fur shines', 0, 2, 1), P('side', 'Light from the side', 0, 1, 0.35), P('bright', 'Brightness', 0.2, 3, 1), P('contrast', 'Contrast', 0.3, 2.5, 1.4), P('grain', 'Film grain', 0, 2, 0.2),
    ]),
  ],
};
