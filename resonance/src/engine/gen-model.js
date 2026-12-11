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
