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
