// Model Showcase (from the headphones product video): any 3D model of the library as a backlit object on a pale
// studio background - silhouette with a soft halo, focus pulls, stacked cards, mirrored pairs, extreme close-ups
// drifting past, an x-ray / blueprint look. New models added to the library show up here by themselves.
import { Program, FULLSCREEN_VS, FBO } from './gl.js';
import { HumanBody, BODY_MODELS, RIGGED_IDX, staticParams } from './body3d.js';

const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0, extra = {}) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]), ...extra });

const FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uObj; uniform vec2 uRes; uniform float uTime, uLayout, uFocus, uHalo, uLook, uGrain, uHue, uSat, uBright, uKick, uZoomT, uSeed, uFrame, uTint;
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)))*43758.5453); }
// the object (alpha = coverage, rgb = shaded colour), blurred by r (in uv)
vec4 obj(vec2 uv, float r){
  if(uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec4(0.0);
  if(r < 0.0005) return texture(uObj, uv);
  vec4 s = vec4(0.0); float w = 0.0;
  for(int i = 0; i < 16; i++){
    float a = float(i)*2.39996, rr = sqrt((float(i) + 0.5)/16.0)*r;
    vec2 q = uv + vec2(cos(a), sin(a))*rr*vec2(uRes.y/uRes.x, 1.0);
    s += texture(uObj, clamp(q, 0.0, 1.0)); w += 1.0;
  }
  return s/w; }
vec3 studio(vec2 uv){
  vec3 top = mix(vec3(0.55, 0.65, 0.75), vec3(0.78, 0.86, 0.93), uBright);
  vec3 c = mix(top*0.8, top, uv.y);
  c += vec3(1.0, 1.0, 1.0)*exp(-length((uv - vec2(0.5, 0.42))*vec2(uRes.x/uRes.y, 1.0))*2.2)*0.35*uBright;
  float h = uHue; vec3 tint = clamp(abs(mod(h*6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  return mix(c, c*mix(vec3(1.0), tint*1.3, uSat), uTint); }
// one view of the object on the studio background
vec3 shot(vec2 uv, vec2 cuv, float blur){
  vec4 b = obj(cuv, blur);
  vec4 bh = obj(cuv, 0.05 + blur);
  vec3 bg = studio(uv);
  vec3 col;
  int look = int(uLook + 0.5);
  if(look == 1){
    // x-ray / blueprint: white ground, object as glowing dark lines and see-through layers
    vec3 g = vec3(0.92, 0.95, 0.98);
    float e = length(vec2(dFdx(b.a), dFdy(b.a)))*6.0;
    float lum = dot(b.rgb, vec3(0.33));
    float edges = clamp(e + abs(dFdx(lum)) * 8.0 + abs(dFdy(lum))*8.0, 0.0, 1.0);
    col = mix(g, vec3(0.1, 0.13, 0.17), clamp(b.a*0.35 + edges, 0.0, 1.0));
    vec2 gp = fract(uv*uRes/24.0);
    col = mix(col, col*0.85, (step(gp.x, 0.04) + step(gp.y, 0.04))*b.a*0.6);
  } else if(look == 2){
    // shaded object (its own colours) on the studio ground
    col = mix(bg, b.rgb, b.a);
  } else {
    // backlit silhouette: dark object, light wraps around the edges
    vec3 dark = mix(vec3(0.03, 0.04, 0.05), b.rgb*0.35, 0.35);
    col = mix(bg, dark, b.a);
    float rim = clamp(bh.a - b.a*0.9, 0.0, 1.0);
    col += vec3(0.9, 0.95, 1.0)*rim*uHalo*0.5;
  }
  // halo behind
  col += vec3(1.0)*bh.a*(1.0 - b.a)*uHalo*0.25*(1.0 + uKick);
  return col; }
void main(){
  vec2 uv = vUv; float ar = uRes.x/uRes.y;
  int L = int(uLayout + 0.5);
  float blur = uFocus*0.03;
  vec3 col;
  if(L == 1){
    // three cards stacked (white rounded frames on black)
    float cell = floor(uv.y*3.0);
    vec2 lc = vec2(uv.x, fract(uv.y*3.0));
    vec2 q = (lc - 0.5)*vec2(ar*3.0, 1.0);
    float card = max(abs(q.x) - 0.5, abs(q.y) - 0.43);
    vec2 cuv = 0.5 + (lc - 0.5)*vec2(3.0, 1.0)*1.25;
    col = shot(lc, cuv, blur*(0.5 + 0.5*sin(cell + uTime)));
    col = mix(vec3(0.0), col, 1.0 - smoothstep(-0.01, 0.0, card));
  } else if(L == 2){
    // mirrored pair, one above the other
    vec2 lc = vec2(uv.x, fract(uv.y*2.0));
    vec2 cuv = 0.5 + (lc - 0.5)*vec2(2.0, 1.0)*1.15;
    col = shot(lc, cuv, uv.y > 0.5 ? blur : blur + 0.01);
  } else if(L == 3){
    // extreme close-up drifting past (focus breathing)
    float z = 3.2 + sin(uZoomT*0.7)*0.6;
    vec2 c = vec2(0.5 + 0.18*sin(uZoomT*0.31 + uSeed), 0.5 + 0.2*cos(uZoomT*0.23 + uSeed*1.7));
    vec2 cuv = (uv - 0.5)/z + c;
    col = shot(uv, cuv, blur + 0.006*(1.0 + sin(uZoomT*1.3)));
  } else if(L == 4){
    // framed card in the middle (dark surround)
    vec2 q = (uv - 0.5)*vec2(ar, 1.0);
    float card = max(abs(q.x) - 0.48, abs(q.y) - 0.38) - 0.02;
    col = shot(uv, (uv - 0.5)*1.25 + 0.5, blur);
    col = mix(vec3(0.0), col, 1.0 - smoothstep(-0.003, 0.003, card));
  } else {
    col = shot(uv, uv, blur);
  }
  // white frame border (optional)
  if(uFrame > 0.0){ vec2 f = min(uv, 1.0 - uv)*vec2(ar, 1.0); col = mix(col, vec3(0.96), (1.0 - smoothstep(0.012, 0.016, min(f.x, f.y)))*uFrame); }
  col *= 1.0 - 0.25*pow(length(uv - 0.5)*1.3, 2.0);
  col += (h21(uv*uRes + fract(uTime*7.0)*100.0) - 0.5)*uGrain*0.14;
  o = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

class Showcase {
  constructor(gl) {
    this.gl = gl;
    this.body = new HumanBody(gl);
    this.prog = new Program(gl, FULLSCREEN_VS, FS, 'model-showcase');
    this.bt = null; this.t = 0; this.zt = 0; this.focus = 0; this.seed = 1; this.lastSeg = -1;
  }
  step(prm, a, dt, time, quad, target, hsv) {
    const gl = this.gl, w = target.w, h = target.h, sp = prm.speed ?? 1;
    this.t += dt * sp; this.zt += dt * sp;
    if (!this.bt) this.bt = new FBO(gl, w, h); else this.bt.resize(w, h);
    // layout: fixed, or a new one every N beats
    let lay = Math.round(prm.layout ?? 0);
    if (lay === 5) {
      const seg = Math.floor((a.clock || this.t * 2) / Math.max(1, prm.every ?? 4));
      if (seg !== this.lastSeg) { this.lastSeg = seg; this.seed = (seg * 7.31) % 10; }
      const s = Math.sin(seg * 12.9898) * 43758.5; lay = Math.floor((s - Math.floor(s)) * 5);
    }
    // focus pull: kick blurs, then it settles back to sharp
    const kick = Math.exp(-(a.kickT ?? 9) / 0.3);
    this.focus = Math.max(this.focus * Math.exp(-dt * 3), kick * (prm.focusKick ?? 0.6));
    const look = Math.round(prm.look ?? 0);
    this.body.step({
      model: Math.round(prm.model ?? 0), pose: Math.round(prm.pose ?? 7), motion: Math.round(prm.motion ?? 1), mspeed: prm.mspeed ?? 1,
      look: look === 2 ? 7 : 4, view: prm.view ?? 0, spin: prm.spin ?? 0.15,
      rimHue: 0.58, rim: 0.4, glow: 0, body: 1, lit: 0, litOn: 0, decay: 0.35,
      scale: prm.scale ?? 1, x: 0, y: prm.y ?? 0, speed: sp,
      smotion: prm.smotion, samt: prm.samt, sspeed: prm.sspeed, stilt: prm.stilt, sturn: prm.sturn, sroll: prm.sroll,
      explode: prm.explode, explOn: prm.explOn, explN: prm.explN, explSpin: prm.explSpin,
    }, a, dt, time, quad, this.bt, hsv);
    if (this.body.error) throw new Error(this.body.error);
    target.bind();
    this.prog.use().tex('uObj', 0, this.bt.tex).f2('uRes', w, h).f1('uTime', this.t).f1('uLayout', lay)
      .f1('uFocus', (prm.focus ?? 0.1) + this.focus).f1('uHalo', prm.halo ?? 1).f1('uLook', look).f1('uGrain', prm.grain ?? 0.4)
      .f1('uHue', prm.hue ?? 0.58).f1('uSat', prm.sat ?? 0.3).f1('uTint', prm.tint ?? 0).f1('uBright', prm.bright ?? 0.8)
      .f1('uKick', kick).f1('uZoomT', this.zt * 0.6).f1('uSeed', this.seed).f1('uFrame', prm.frame ?? 0);
    quad.draw();
  }
  dispose() { this.body.dispose(); this.prog.dispose(); this.bt?.dispose(); }
}

export const SHOWCASE_GENERATOR = {
  id: 'modelshow', name: 'Model Showcase (backlit 3D object, cards, x-ray)', particles: true,
  create: (gl) => new Showcase(gl),
  params: [
    OPT('model', 'Model', BODY_MODELS, 10),
    OPT('look', 'Look', ['Backlit silhouette', 'X-ray / blueprint', 'Shaded (model colours)'], 0),
    OPT('layout', 'Layout', ['Single', 'Three cards', 'Mirrored pair', 'Extreme close-up', 'Framed card', 'Auto (changes on beat)'], 5),
    P('every', 'Layout every N beats', 1, 32, 4, { int: true }),
    P('focus', 'Defocus', 0, 1, 0.08), P('focusKick', 'Focus pull on kick', 0, 1.5, 0.6), P('halo', 'Back light halo', 0, 2, 1),
    P('bright', 'Background brightness', 0, 1.2, 0.8), P('tint', 'Background tint', 0, 1, 0), P('hue', 'Tint colour', 0, 1, 0.58), P('sat', 'Tint strength', 0, 1, 0.5),
    P('grain', 'Film grain', 0, 1, 0.4), P('frame', 'White frame', 0, 1, 0),
    P('scale', 'Size', 0.3, 3, 1), P('y', 'Height', -1, 1, 0), P('view', 'View angle', -1, 1, 0), P('spin', 'Turn speed', -1, 1, 0.15),
    OPT('pose', 'Pose (rigged models)', ['Standing', 'Palms out', 'Arms open (floating)', 'Arms raised', 'T-pose', 'Hands on hips', 'Arms crossed', "Model's own pose (as built)"], 7, { models: RIGGED_IDX }),
    OPT('motion', 'Motion (rigged models)', ['Still', 'Breathing', 'Walk cycle', 'Run', 'Dance on kick', 'Floating', 'Wave hand', 'Arms up on beat', 'Jumping jacks (beat)', 'Head bang (beat)', 'Side sway (beat)', 'Robot (beat)', 'Arm circles'], 1, { models: RIGGED_IDX }),
    P('mspeed', 'Motion speed', 0, 4, 1, { models: RIGGED_IDX }),
    ...staticParams(),
  ],
};

// Skin Collage (from the hand-fragment video): real 3D bodies from the model library (a turning hand and a
// moving figure) rendered with skin shading, then cut into rectangles that are copied, shifted, scaled and
// smeared across a thin grid on black; the arrangement reshuffles every N beats.
const SKIN_FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uA, uB; uniform vec2 uRes; uniform float uTime, uSeg, uN, uGrid, uSpread, uTone, uGlitch, uSmear, uKick, uZoom;
float h1(float n){ return fract(sin(n*12.9898)*43758.5453); }
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)))*43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
// shaded grey -> skin (deep reddish shadows, pink mids, pale highlights), pores and a little mottling
vec3 skin(vec4 s, vec2 uv){
  float l = clamp((dot(s.rgb, vec3(0.333)) - 0.12)*1.35, 0.0, 1.0); l = l*l*(3.0 - 2.0*l);
  vec3 sh = mix(vec3(0.28, 0.16, 0.17), vec3(0.36, 0.22, 0.2), uTone);
  vec3 md = mix(vec3(0.6, 0.44, 0.46), vec3(0.7, 0.5, 0.45), uTone);
  vec3 hi = mix(vec3(0.86, 0.74, 0.74), vec3(0.92, 0.8, 0.72), uTone);
  vec3 c = l < 0.5 ? mix(sh, md, l*2.0) : mix(md, hi, (l - 0.5)*2.0);
  c *= 0.97 + 0.05*vn(uv*uRes/1.5);
  c *= 0.94 + 0.1*vn(uv*7.0);
  return c; }
void main(){
  vec2 uv = vUv; float ar = uRes.x/uRes.y;
  vec2 p = (uv - 0.5)*vec2(ar, 1.0);
  vec3 col = vec3(0.0);
  // the base figure (partly), as in the video the whole thing is built from fragments
  float N = uN;
  for(int i = 0; i < 48; i++){
    float fi = float(i); if(fi >= N) break;
    float s = uSeg*7.13 + fi*3.71;
    vec2 c = (vec2(h1(s), h1(s + 1.3)) - 0.5)*vec2(ar*0.75, 0.8)*uSpread*(0.4 + 0.6*h1(s + 9.0));
    vec2 sz = vec2(0.02 + 0.22*pow(h1(s + 2.1), 1.6), 0.02 + 0.24*pow(h1(s + 3.3), 1.6));
    if(h1(s + 4.4) < 0.25) sz.y *= 0.15;      // thin slivers
    if(h1(s + 4.9) < 0.15) sz.x *= 0.12;
    vec2 q = p - c;
    vec2 gq = abs(q) - sz;
    float inside = step(max(gq.x, gq.y), 0.0);
    // grid / frame lines around every fragment (also the empty ones)
    float px = 1.0/uRes.y;
    float fr = (1.0 - smoothstep(0.0, px*1.2, abs(max(gq.x, gq.y))));
    col = mix(col, vec3(0.22, 0.2, 0.21), fr*uGrid*0.45*(1.0 - inside*0.5));
    if(inside < 0.5) continue;
    // which body, where from, how big
    float src = h1(s + 5.5);
    vec2 off = (vec2(h1(s + 6.1), h1(s + 6.7)) - 0.5)*0.35*uSpread;
    float zm = mix(0.55, 1.5, pow(h1(s + 7.7), 1.5))*uZoom;
    vec2 lq = q/zm + c*0.25 + off;
    if(h1(s + 8.1) < uSmear*0.5){ // smear: one column / row stretched across the fragment
      if(h1(s + 8.3) < 0.5) lq.x = c.x*0.25 + off.x + sz.x*0.3; else lq.y = c.y*0.25 + off.y;
    }
    vec2 suv = lq/vec2(ar, 1.0) + 0.5;
    vec4 t = src < 0.5 ? texture(uA, suv) : texture(uB, suv);
    if(t.a < 0.05) { if(h1(s + 10.0) < 0.35) col = mix(col, skin(vec4(vec3(0.55 + 0.3*vn(q*3.0 + fi)), 1.0), uv), 0.95); continue; }
    vec3 sk = skin(t, suv);
    if(h1(s + 9.9) < uGlitch*0.08) sk = mix(sk, vec3(0.08, 0.15, 0.55)*2.0*dot(sk, vec3(0.4)), 0.85);
    col = mix(col, sk, t.a);
    col += vec3(0.5)*fr*0.15;
  }
  col *= 1.0 + 0.15*uKick;
  o = vec4(col, 1.0);
}`;

class SkinCollage {
  constructor(gl) {
    this.gl = gl;
    this.bodyA = new HumanBody(gl); this.bodyB = new HumanBody(gl);
    this.prog = new Program(gl, FULLSCREEN_VS, SKIN_FS, 'skin-collage');
    this.fa = null; this.fb = null; this.t = 0;
  }
  step(prm, a, dt, time, quad, target, hsv) {
    const gl = this.gl, w = target.w, h = target.h, sp = prm.speed ?? 1;
    this.t += dt * sp;
    const rw = Math.max(64, Math.round(w * 0.75)), rh = Math.max(64, Math.round(h * 0.75));
    if (!this.fa) { this.fa = new FBO(gl, rw, rh); this.fb = new FBO(gl, rw, rh); } else { this.fa.resize(rw, rh); this.fb.resize(rw, rh); }
    const base = { look: 4, rimHue: 0, rim: 0.2, glow: 0, body: 1, lit: 0, litOn: 0, decay: 0.35, x: 0, y: 0, speed: sp, view: 0,
      smotion: 3, samt: 1.2, sspeed: 0.8, stilt: 0, sturn: 0, sroll: 0 };
    this.bodyA.step({ ...base, model: Math.round(prm.modelA ?? 6), pose: 1, motion: 6, mspeed: 1, spin: prm.spin ?? 0.3, scale: 1.6 }, a, dt, time, quad, this.fa, hsv);
    this.bodyB.step({ ...base, model: Math.round(prm.modelB ?? 9), pose: 3, motion: 4, mspeed: 1, spin: -(prm.spin ?? 0.3) * 0.5, scale: 1.25 }, a, dt, time, quad, this.fb, hsv);
    if (this.bodyA.error || this.bodyB.error) throw new Error(this.bodyA.error || this.bodyB.error);
    const seg = Math.floor((a.clock || this.t * 2) / Math.max(0.25, prm.every ?? 1));
    target.bind();
    this.prog.use().tex('uA', 0, this.fa.tex).tex('uB', 1, this.fb.tex).f2('uRes', w, h).f1('uTime', this.t).f1('uSeg', seg)
      .f1('uN', prm.pieces ?? 26).f1('uGrid', prm.grid ?? 0.6).f1('uSpread', prm.spread ?? 0.8).f1('uTone', prm.tone ?? 0.5)
      .f1('uGlitch', prm.glitch ?? 0.3).f1('uSmear', prm.smear ?? 0.5).f1('uKick', Math.exp(-(a.kickT ?? 9) / 0.2)).f1('uZoom', prm.zoom ?? 1);
    quad.draw();
  }
  dispose() { this.bodyA.dispose(); this.bodyB.dispose(); this.prog.dispose(); this.fa?.dispose(); this.fb?.dispose(); }
}

export const SKIN_COLLAGE_GENERATOR = {
  // replaces the earlier 2D version (same id, so old shows open)
  id: 'v_skincollage', name: 'Skin Collage (3D hand + body fragments, grid)', particles: true,
  create: (gl) => new SkinCollage(gl),
  params: [
    P('pieces', 'Fragments', 4, 48, 26, { int: true }), P('every', 'Shuffle every N beats', 0.25, 8, 1), P('grid', 'Grid lines', 0, 1, 0.6),
    P('spread', 'Spread', 0.3, 1.5, 0.8), P('tone', 'Skin tone', 0, 1, 0.4), P('glitch', 'Colour glitch', 0, 1, 0.3),
    P('smear', 'Stretched smears', 0, 1, 0.5), P('zoom', 'Fragment zoom', 0.4, 3, 1), P('spin', 'Turn speed', -1, 1, 0.3),
    OPT('modelA', 'Model A', BODY_MODELS, 6), OPT('modelB', 'Model B', BODY_MODELS, 9),
  ],
};

// Smoke Dancer (from the nebula dancer video): the user's dancer model (rigged) dancing, dissolved into glowing
// nebula smoke that drifts upward, with stars behind and a ground cloud that swells on the bass.
// Replaces the earlier 2D version (same id).
const SMOKE_FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uObj; uniform vec2 uRes; uniform float uTime, uSmoke, uStars, uHue, uBright, uGround, uBass, uKick;
float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
float nz(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ float s = 0.0, a = 0.5; for(int i = 0; i < 5; i++){ s += a*nz(p); p = p*2.03 + 1.7; a *= 0.5; } return s; }
vec3 hsv(float h, float s, float v){ vec3 k = clamp(abs(mod(h*6.0 + vec3(0,4,2), 6.0) - 3.0) - 1.0, 0.0, 1.0); return v*mix(vec3(1.0), k, s); }
void main(){
  vec2 p = (vUv - 0.5)*vec2(uRes.x/uRes.y, 1.0);
  // smoke: the figure layer pulled upward and sideways by a slow flow field
  vec4 c = texture(uObj, vUv);
  vec4 sm = vec4(0.0);
  for(int i = 1; i <= 6; i++){
    float f = float(i)/6.0;
    vec2 w = vec2(fbm(p*3.0 + vec2(0.0, -uTime*0.3) + f), fbm(p*3.0 + vec2(4.0, -uTime*0.25) - f)) - 0.5;
    vec2 q = vUv + (w*0.06 + vec2(0.0, -0.035*f))*uSmoke;
    sm += texture(uObj, q)*(1.0 - f*0.7);
  }
  sm /= 3.6;
  vec3 col = c.rgb + sm.rgb*0.7*uSmoke;
  // ground cloud on the bass
  float g = smoothstep(0.32, 0.0, vUv.y)*fbm(p*vec2(3.0, 6.0) + vec2(uTime*0.15, 0.0))*(0.25 + uBass*1.5)*uGround;
  col += mix(hsv(uHue, 0.6, 0.7), hsv(uHue - 0.08, 0.35, 1.0), fbm(p*4.0 - uTime*0.1))*g;
  // faint nebula behind + stars
  col += hsv(uHue, 0.7, 0.18)*fbm(p*1.5 + 9.0 + uTime*0.02);
  vec2 sc = floor(gl_FragCoord.xy/3.0);
  col += step(0.996, h21(sc))*(0.5 + 0.5*sin(uTime*3.0 + h21(sc + 1.0)*30.0))*uStars*(1.0 - c.a);
  col *= uBright*(1.0 + uKick*0.25);
  o = vec4(1.0 - exp(-col*1.5), 1.0);
}`;

class SmokeDancer {
  constructor(gl) {
    this.gl = gl; this.body = new HumanBody(gl);
    this.prog = new Program(gl, FULLSCREEN_VS, SMOKE_FS, 'smoke-dancer');
    this.fb = null; this.t = 0;
  }
  step(prm, a, dt, time, quad, target, hsv) {
    const gl = this.gl, w = target.w, h = target.h;
    this.t += dt;
    if (!this.fb) this.fb = new FBO(gl, w, h); else this.fb.resize(w, h);
    this.body.step({
      model: Math.round(prm.model ?? 8), pose: Math.round(prm.pose ?? 7), motion: Math.round(prm.motion ?? 4), mspeed: prm.dance ?? 0.8,
      look: 8, view: prm.view ?? 0, spin: prm.spin ?? 0, rimHue: prm.hue ?? 0.68, rim: 1.4 * (prm.bright ?? 1), glow: 0, body: 1,
      lit: 0, litOn: 0, decay: 0.35, scale: prm.size ?? 1, x: 0, y: 0, speed: 1,
      smotion: 4, samt: 1, sspeed: prm.dance ?? 0.8, stilt: 0, sturn: 0, sroll: 0,
    }, a, dt, time, quad, this.fb, hsv);
    if (this.body.error) throw new Error(this.body.error);
    target.bind();
    this.prog.use().tex('uObj', 0, this.fb.tex).f2('uRes', w, h).f1('uTime', this.t).f1('uSmoke', prm.smoke ?? 1)
      .f1('uStars', prm.stars ?? 0.6).f1('uHue', prm.hue ?? 0.68).f1('uBright', prm.bright ?? 1).f1('uGround', prm.ground ?? 1)
      .f1('uBass', a.bass ?? 0).f1('uKick', Math.exp(-(a.kickT ?? 9) / 0.25));
    quad.draw();
  }
  dispose() { this.body.dispose(); this.prog.dispose(); this.fb?.dispose(); }
}

const MOTIONS = ['Still', 'Breathing', 'Walk cycle', 'Run', 'Dance on kick', 'Floating', 'Wave hand', 'Arms up on beat', 'Jumping jacks (beat)', 'Head bang (beat)', 'Side sway (beat)', 'Robot (beat)', 'Arm circles'];
const POSES = ['Standing', 'Palms out', 'Arms open (floating)', 'Arms raised', 'T-pose', 'Hands on hips', 'Arms crossed', "Model's own pose (as built)"];

export const SMOKE_DANCER_GENERATOR = {
  id: 'v_smokedancer', name: 'Smoke Dancer (3D dancer as nebula smoke)', particles: true,
  create: (gl) => new SmokeDancer(gl),
  params: [
    P('dance', 'Dance speed', 0, 2, 0.8), P('smoke', 'Smoke spread', 0, 2, 1), P('stars', 'Stars', 0, 1, 0.6),
    P('hue', 'Colour', 0, 1, 0.68), P('bright', 'Brightness', 0.3, 2, 1), P('ground', 'Ground cloud on bass', 0, 2, 1), P('size', 'Figure size', 0.5, 1.5, 1),
    OPT('model', 'Model', BODY_MODELS, 8), OPT('motion', 'Motion (rigged models)', MOTIONS, 4, { models: RIGGED_IDX }),
    OPT('pose', 'Pose (rigged models)', POSES, 7, { models: RIGGED_IDX }), P('spin', 'Turn', -1, 1, 0),
  ],
};

// Ghost Ring (from the floating figures video): a real 3D figure floating, copied around one to three rings
// that turn in opposite directions, each copy standing on the ring (head outward), soft glow, a figure in the middle.
const GHOST_FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uObj; uniform vec2 uRes; uniform float uTime, uCount, uRings, uSpin, uGlow, uBlur, uPulse, uSize, uKick;
#define TAU 6.2831853
float h11(float x){ return fract(sin(x*12.9898)*43758.5453); }
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float fig(vec2 lp, float sc, float flip, float bl){
  vec2 uv = vec2(lp.x*flip, lp.y)/sc*vec2(uRes.y/uRes.x, 1.0) + 0.5;
  if(uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return 0.0;
  if(bl < 0.001) return texture(uObj, uv).r;
  float s = 0.0;
  for(int i = 0; i < 5; i++) s += texture(uObj, clamp(uv + vec2(float(i - 2)*bl, 0.0), 0.0, 1.0)).r;
  return s/5.0; }
void main(){
  vec2 p = (vUv - 0.5)*vec2(uRes.x/uRes.y, 1.0);
  float r = length(p), a = atan(p.y, p.x);
  float col = 0.0, glow = 0.0;
  float pk = 1.0 + uKick*0.15*uPulse;
  int NR = int(uRings + 0.5);
  for(int k = 0; k < 3; k++){
    if(k >= NR) break;
    float fk = float(k);
    float n = floor(uCount*(1.0 - fk*0.3));
    float rr = (0.35 + fk*0.42)*pk;
    float dir = mod(fk, 2.0) < 0.5 ? 1.0 : -1.0;
    float sa = a + uTime*uSpin*(fk + 1.0)*dir;
    float id = floor(sa/TAU*n + 0.5);
    float la = sa - id/n*TAU;
    id = mod(id, n);
    vec2 lp = vec2(la*r, r - rr);
    lp = rot(-(h11(id + fk*9.0)*1.2 - 0.6))*vec2(lp.x, lp.y);
    float sc = min(0.24*uSize*(1.0 + 0.25*fk), 1.25*TAU*rr/n/(uRes.x/uRes.y));
    float v = fig(lp, sc, h11(id*3.1 + fk) < 0.5 ? 1.0 : -1.0, uBlur*0.02*abs(uSpin)*(fk + 1.0));
    col += v;
    glow += fig(lp*0.85, sc, 1.0, 0.03)*0.5;
  }
  col += fig(p, 0.32*pk, 1.0, 0.0);
  vec3 c = vec3(0.95)*col + vec3(0.7, 0.75, 0.8)*glow*0.4*uGlow;
  o = vec4(1.0 - exp(-c*1.4), 1.0);
}`;

class GhostRing {
  constructor(gl) {
    this.gl = gl; this.body = new HumanBody(gl);
    this.prog = new Program(gl, FULLSCREEN_VS, GHOST_FS, 'ghost-ring');
    this.fb = null; this.t = 0;
  }
  step(prm, a, dt, time, quad, target, hsv) {
    const gl = this.gl, w = Math.max(64, Math.round(target.w * 0.5)), h = Math.max(64, Math.round(target.h * 0.5));
    this.t += dt;
    if (!this.fb) this.fb = new FBO(gl, w, h); else this.fb.resize(w, h);
    this.body.step({
      model: Math.round(prm.model ?? 1), pose: Math.round(prm.pose ?? 2), motion: Math.round(prm.motion ?? 5), mspeed: prm.mspeed ?? 1,
      look: 4, view: 0, spin: prm.turn ?? 0.2, rimHue: 0.6, rim: 0.3, glow: 0, body: 1, lit: 0, litOn: 0, decay: 0.35,
      scale: 1, x: 0, y: 0, speed: 1, smotion: 3, samt: 1, sspeed: 1, stilt: 0, sturn: 0, sroll: 0,
    }, a, dt, time, quad, this.fb, hsv);
    if (this.body.error) throw new Error(this.body.error);
    target.bind();
    this.prog.use().tex('uObj', 0, this.fb.tex).f2('uRes', target.w, target.h).f1('uTime', this.t).f1('uCount', prm.count ?? 12)
      .f1('uRings', prm.rings ?? 2).f1('uSpin', prm.spin ?? 0.15).f1('uGlow', prm.glow ?? 1).f1('uBlur', prm.blur ?? 0.4)
      .f1('uPulse', prm.pulse ?? 0.5).f1('uSize', prm.size ?? 1).f1('uKick', Math.exp(-(a.kickT ?? 9) / 0.25));
    quad.draw();
  }
  dispose() { this.body.dispose(); this.prog.dispose(); this.fb?.dispose(); }
}

export const GHOST_RING_GENERATOR = {
  id: 'v_ghostring', name: 'Ghost Ring (3D figures floating in a circle)', particles: true,
  create: (gl) => new GhostRing(gl),
  params: [
    P('count', 'Figures per ring', 4, 24, 12, { int: true }), P('rings', 'Rings', 1, 3, 2, { int: true }), P('spin', 'Spin', -1, 1, 0.15),
    P('glow', 'Glow', 0, 2, 1), P('blur', 'Motion blur', 0, 1, 0.4), P('pulse', 'Pulse on kick', 0, 1, 0.5), P('size', 'Figure size', 0.3, 2, 1),
    OPT('model', 'Model', BODY_MODELS, 1), OPT('motion', 'Motion (rigged models)', MOTIONS, 5, { models: RIGGED_IDX }),
    OPT('pose', 'Pose (rigged models)', POSES, 2, { models: RIGGED_IDX }), P('mspeed', 'Motion speed', 0, 3, 1), P('turn', 'Figure turn', -1, 1, 0.2),
  ],
};

// Ember Head (from the glowing dot head video): a real 3D head (the head model, or any model of the library) in
// profile, bowed, lit from behind. The picture is a grid of round dots: the rim burns yellow-white, the face falls
// off into deep red, the dots dissolve away and fall as embers; the camera slowly pushes in.
// Replaces the earlier 2D version (same id).
const EMBER_FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uObj; uniform vec2 uRes; uniform float uTime, uDot, uDiss, uDSpeed, uGlow, uHue, uFall, uLevel, uKick, uBright;
float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
float nz(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
vec3 hsv(float h, float s, float v){ vec3 k = clamp(abs(mod(h*6.0 + vec3(0,4,2), 6.0) - 3.0) - 1.0, 0.0, 1.0); return v*mix(vec3(1.0), k, s); }
// heat ramp: deep red -> orange -> yellow -> white
vec3 heat(float x){ x = clamp(x, 0.0, 1.5);
  vec3 c = mix(hsv(uHue, 1.0, 0.35), hsv(uHue + 0.02, 1.0, 0.85), smoothstep(0.0, 0.35, x));
  c = mix(c, hsv(uHue + 0.09, 0.95, 1.0), smoothstep(0.3, 0.7, x));
  return mix(c, vec3(1.0, 0.97, 0.8), smoothstep(0.85, 1.4, x)); }
void main(){
  vec2 fc = gl_FragCoord.xy;
  float cs = uDot;
  vec2 cid = floor(fc/cs), cc = (cid + 0.5)*cs/uRes;
  vec4 s = texture(uObj, cc);
  float cov = s.a;
  // rim: how close to the outline (coverage blurred away from the edge)
  float bl = 0.0;
  for(int i = 0; i < 12; i++){ float a = float(i)*0.5236; vec2 d = vec2(cos(a), sin(a))/uRes;
    bl += texture(uObj, cc + d*cs*1.6).a + texture(uObj, cc + d*cs*4.0).a*0.7; }
  bl /= 12.0*1.7;
  float rim = clamp((cov - bl)*3.0, 0.0, 1.0);
  float shade = dot(s.rgb, vec3(0.3, 0.55, 0.15));
  float x = pow(shade, 1.6)*0.45 + rim*1.25*uGlow;
  // dissolve: dots go out in drifting patches, the rim survives longest
  // each dot has its own chance; drifting patches raise / lower it
  float field = nz(cid*0.07 + vec2(0.0, uTime*0.3*uDSpeed))*0.8 + 0.2;
  float th = uDiss*(1.0 - rim*0.85)*(1.4 - field) + uLevel*0.1;
  float on = cov*step(th, h21(cid + floor(uTime*uDSpeed*2.0 + h21(cid)*3.0)*0.37)*0.9 + 0.1);
  float flick = 0.75 + 0.25*h21(cid + floor(uTime*5.0));
  vec2 f = fract(fc/cs) - 0.5;
  float dotm = 1.0 - smoothstep(0.26, 0.42, length(f));
  vec3 col = heat(x*(1.0 + uKick*0.3))*on*flick*dotm*uBright;
  // embers: loose dots falling below the head
  float fall = floor(uTime*7.0);
  vec2 eid = cid + vec2(0.0, fall);
  float near = texture(uObj, (cid + vec2(0.0, fall*0.0 + 6.0) + 0.5)*cs/uRes).a;
  float ember = (1.0 - cov)*step(0.992 - 0.03*uFall, h21(eid))*max(near, 0.3*step(0.5, h21(eid + 3.0)))*uFall;
  col += heat(0.25)*ember*dotm;
  // soft glow around the rim
  col += hsv(uHue + 0.06, 0.9, 1.0)*bl*(1.0 - cov)*0.35*uGlow;
  o = vec4(col, 1.0);
}`;

class EmberHead {
  constructor(gl) {
    this.gl = gl; this.body = new HumanBody(gl);
    this.prog = new Program(gl, FULLSCREEN_VS, EMBER_FS, 'ember-head');
    this.fb = null; this.t = 0;
  }
  step(prm, a, dt, time, quad, target, hsv) {
    const gl = this.gl, w = Math.max(64, Math.round(target.w * 0.5)), h = Math.max(64, Math.round(target.h * 0.5));
    this.t += dt;
    if (!this.fb) this.fb = new FBO(gl, w, h); else this.fb.resize(w, h);
    // camera push: slowly in, then back out (a long cycle)
    const push = prm.push ?? 0.5, z = 1 + push * 1.4 * (0.5 - 0.5 * Math.cos(this.t * 0.12));
    this.body.step({
      model: Math.round(prm.model ?? 4), pose: 0, motion: 1, mspeed: 0.5, look: 4, view: prm.view ?? 0.5, spin: 0,
      rimHue: 0.08, rim: 1.2, glow: 0, body: 1, lit: 0, litOn: 0, decay: 0.35,
      scale: (prm.size ?? 0.85) * z, x: 0, y: (prm.y ?? 0.1) * z, speed: 1,
      smotion: 1, samt: 0.4, sspeed: 0.5, stilt: prm.tilt ?? 25, sturn: 0, sroll: 0,
    }, a, dt, time, quad, this.fb, hsv);
    if (this.body.error) throw new Error(this.body.error);
    target.bind();
    this.prog.use().tex('uObj', 0, this.fb.tex).f2('uRes', target.w, target.h).f1('uTime', this.t)
      .f1('uDot', Math.max(2, (prm.dot ?? 7) * target.h / 1080)).f1('uDiss', prm.dissolve ?? 0.35).f1('uDSpeed', prm.speed ?? 0.6)
      .f1('uGlow', prm.glow ?? 1).f1('uHue', prm.hue ?? 0.02).f1('uFall', prm.fall ?? 0.5).f1('uLevel', a.level ?? 0)
      .f1('uKick', Math.exp(-(a.kickT ?? 9) / 0.25)).f1('uBright', prm.bright ?? 1.3);
    quad.draw();
  }
  dispose() { this.body.dispose(); this.prog.dispose(); this.fb?.dispose(); }
}

export const EMBER_HEAD_GENERATOR = {
  id: 'v_emberhead', name: 'Ember Head (3D head as glowing dots)', particles: true,
  create: (gl) => new EmberHead(gl),
  params: [
    P('dot', 'Dot size (px)', 3, 20, 7), P('dissolve', 'Dissolve', 0, 1, 0.35), P('speed', 'Dissolve speed', 0, 2, 0.6),
    P('glow', 'Rim glow', 0, 2, 1), P('hue', 'Colour', 0, 1, 0.02), P('tilt', 'Head bow (°)', -60, 60, 25), P('fall', 'Falling embers', 0, 1, 0.5),
    P('bright', 'Brightness', 0.3, 3, 1.3), P('push', 'Camera push in', 0, 1, 0.5), P('size', 'Size', 0.4, 3, 0.85), P('y', 'Height', -1, 1, 0.1),
    P('view', 'View (0 front, 0.5 profile)', -1, 1, 0.5), OPT('model', 'Model', BODY_MODELS, 4),
  ],
};

// ---------------------------------------------------------------- Bust & Masks (v51)
// A man's bust lit from behind (a coloured rim light around the head and shoulders), two masks floating at his
// sides. Every few beats the masks change (any of the 12 mask models); now and then one glides over his face and
// back. The rim colour swings pink / red / white with the music.
const BUST_FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uB, uL, uR; uniform vec3 uBT; uniform vec2 uRes; uniform float uGlow, uHue, uKick, uLevel, uFront, uBright, uTime;
vec3 hsv(float h, float s, float v){ vec3 k = clamp(abs(mod(h*6.0 + vec3(0,4,2), 6.0) - 3.0) - 1.0, 0.0, 1.0); return v*mix(vec3(1.0), k, s); }
void main(){
  vec4 b = texture(uB, vUv), l = texture(uL, vUv), r = texture(uR, vUv);
  // outer glow: blurred coverage of the bust, minus the bust itself
  float g = 0.0; vec2 px = 1.0/uRes;
  for(int i = 0; i < 16; i++){ float a = float(i)*0.3927; for(int k = 1; k <= 3; k++){ g += texture(uB, vUv + vec2(cos(a), sin(a))*px*float(k)*7.0).a; } }
  g = g/48.0;
  float halo = max(g - b.a*0.85, 0.0);
  vec3 rc = mix(hsv(uHue, 0.55, 1.0), vec3(1.0, 0.92, 0.95), 0.3 + 0.4*uKick);
  vec3 col = vec3(0.0);
  b.rgb *= uBT;
  vec4 m = l + r*(1.0 - l.a);
  if(uFront < 0.5){ col = m.rgb*(1.0 - b.a) + b.rgb; }
  else { col = b.rgb*(1.0 - m.a) + m.rgb; }
  col += rc*halo*uGlow*(1.6 + 1.4*uLevel + 1.5*uKick);
  col *= uBright;
  o = vec4(col, 1.0);
}`;
class BustMasks {
  constructor(gl) {
    this.gl = gl; this.t = 0; this.seg = -1;
    this.bust = new HumanBody(gl); this.ml = new HumanBody(gl); this.mr = new HumanBody(gl);
    this.prog = new Program(gl, FULLSCREEN_VS, BUST_FS, 'bust-masks');
    this.pick = [MASK0, MASK0 + 3]; this.over = 0; this.overSide = 0;
  }
  step(prm, a, dt, time, quad, target, hsv) {
    const gl = this.gl, w = target.w, h = target.h;
    this.t += dt;
    for (const k of ['fb', 'fl', 'fr']) { if (!this[k]) this[k] = new FBO(gl, w, h); else this[k].resize(w, h); }
    const every = Math.max(1, prm.every ?? 8), seg = Math.floor((a.clock || this.t * 2) / every);
    if (seg !== this.seg) {
      this.seg = seg;
      const fixed = Math.round(prm.mask ?? 0);
      const r = (x) => { const v = Math.sin(x * 12.9898) * 43758.5453; return v - Math.floor(v); };
      this.pick = fixed > 0 ? [MASK0 + fixed - 1, MASK0 + fixed - 1] : [MASK0 + Math.floor(r(seg + 0.3) * 12), MASK0 + Math.floor(r(seg + 5.1) * 12)];
      this.overStart = r(seg * 2.7) < (prm.over ?? 0.35) ? this.t : -99; this.overSide = r(seg * 9.3) < 0.5 ? 0 : 1;
    }
    // a mask over the face: glides in, stays, glides back (about 3 s)
    const ot = this.t - this.overStart, ov = ot >= 0 && ot < 3.2 ? Math.sin(Math.min(1, ot / 3.2) * Math.PI) : 0;
    const ovS = Math.min(1, ov * 1.6);
    const by = prm.y ?? -0.3, sz = prm.size ?? 0.85;
    const base = { pose: 0, motion: 1, mspeed: 0.5, spin: 0, glow: 0, lit: 0, litOn: 0, decay: 0.35, speed: 1, sspeed: 0.5, sturn: 0, sroll: 0 };
    this.bust.step({ ...base, model: BUST, look: Math.round(prm.look ?? 1) === 1 ? 4 : 0, view: 0, rimHue: prm.hue ?? 0.92, rim: (prm.rim ?? 1.3) * (1 + 0.6 * Math.exp(-(a.kickT ?? 9) / 0.2)), body: prm.body ?? 0.38,
      scale: 1.15 * sz, x: 0, y: by, smotion: 1, samt: 0.25, stilt: 0 }, a, dt, time, quad, this.fb, hsv);
    const mk = (side, fb, i) => {
      const s = side < 0 ? 0 : 1, isOver = ov > 0 && s === this.overSide;
      const sp = (prm.spread ?? 0.55) * sz;
      const x = isOver ? side * sp * (1 - ovS) : side * sp, y = by + 0.42 * sz * (isOver ? 1 - 0.15 * ovS : 1) + Math.sin(this.t * 0.7 + s * 2) * 0.03;
      this[i].step({ ...base, model: this.pick[s], look: 7, view: isOver ? -side * 0.4 * (1 - ovS) : -side * (prm.turn ?? 0.42), rimHue: prm.hue ?? 0.92, rim: 0.6, body: 1,
        scale: 0.36 * sz * (isOver ? 1 + 0.1 * ovS : 1), x, y, smotion: 3, samt: 0.6, stilt: 0 }, a, dt, time, quad, fb, hsv);
    };
    mk(-1, this.fl, 'ml'); mk(1, this.fr, 'mr');
    for (const b of [this.bust, this.ml, this.mr]) if (b.error) throw new Error(b.error);
    target.bind(); gl.viewport(0, 0, w, h);
    this.prog.use().tex('uB', 0, this.fb.tex).tex('uL', 1, this.fl.tex).tex('uR', 2, this.fr.tex).f2('uRes', w, h)
      .f1('uGlow', prm.glow ?? 1).f1('uHue', (prm.hue ?? 0.92) + (a.bass || 0) * 0.05 * (prm.react ?? 1)).f1('uKick', Math.exp(-(a.kickT ?? 9) / 0.2) * (prm.react ?? 1))
      .f3('uBT', ...[0.5, 0.58, 0.85].map((v) => v * (prm.body ?? 0.38) * 1.7)).f1('uLevel', (a.level || 0) * (prm.react ?? 1)).f1('uFront', ov > 0.3 ? 1 : 0).f1('uBright', prm.bright ?? 1.1).f1('uTime', this.t);
    quad.draw();
    gl.activeTexture(gl.TEXTURE0);
  }
  dispose() { for (const b of [this.bust, this.ml, this.mr]) b.dispose(); this.prog.dispose(); this.fb?.dispose(); this.fl?.dispose(); this.fr?.dispose(); }
}
const BUST = BODY_MODELS.indexOf('Bust (man, shoulders up)'), MASK0 = BODY_MODELS.findIndex((n) => n.startsWith('Mask: '));
const MASK_NAMES = BODY_MODELS.filter((n) => n.startsWith('Mask: ')).map((n) => n.slice(6));
export const BUST_MASKS_GENERATOR = {
  id: 'v_bustmasks', name: 'Bust & Masks (rim-lit 3D bust, floating masks)', particles: true,
  create: (gl) => new BustMasks(gl),
  params: [
    OPT('mask', 'Masks', ['Change every N beats', ...MASK_NAMES], 0), P('every', 'Change every N beats', 1, 64, 8, { int: true }),
    P('over', 'Mask over the face (chance)', 0, 1, 0.35), OPT('look', 'Bust look', ['Glass + rim light', 'Shaded'], 1),
    P('hue', 'Rim colour', 0, 1, 0.92), P('rim', 'Rim light', 0, 3, 1.3), P('glow', 'Halo', 0, 3, 1), P('body', 'Bust brightness', 0, 2, 0.38),
    P('react', 'Music reaction', 0, 2, 1), P('spread', 'Masks apart', 0.2, 1.2, 0.55), P('turn', 'Masks turned in', 0, 1, 0.42),
    P('size', 'Size', 0.4, 2, 0.85), P('y', 'Height', -1, 1, -0.3), P('bright', 'Brightness', 0.3, 3, 1.1),
  ],
};
