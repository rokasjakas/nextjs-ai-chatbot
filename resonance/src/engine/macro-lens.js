// A macro lens for generators: a height map (drawn by the generator in the picture's own perspective) is looked at in 3D with
// shadows, a thin band of focus, streaks on the hits and film grain. Used by gen-colonies.js and gen-folds.js.
import { Program, FULLSCREEN_VS, FBO } from './gl.js';

export const M = 1.2;   // the height map reaches this much over the edges of the picture

// camera: 1 above the ground, looking down by uCam.x; the height map has the picture's own perspective, so it is equally sharp everywhere
export const CAM = `#version 300 es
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

const VIEW_FS = CAM + `
uniform sampler2D uMap; uniform vec3 uL, uSpot; uniform float uFocus, uAper, uGobo, uSeed, uSpec, uAmb, uShade, uFloor, uFall;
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


// the parameters every generator with this lens has
const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
export const LENS_PARAMS = (sec, v = {}) => ({
  Light: [P('light', 'Light from', 0, 1, 0), P('lheight', 'Light height', 0, 1.5, 0.5), P('lspin', 'Light goes round', -4, 4, 0.5), P('shadow', 'Shadows', 0, 1, 1), P('gobo', 'Shadows from outside', 0, 1, 0.7), P('pool', 'Pool of light', 0, 1, 0.8), P('gloss', 'Gloss', 0, 3, 1), P('fill', 'Light in the shadows', 0, 2, 0.25)],
  Lens: [P('focus', 'Focus up / down', -1, 1, 0.05), P('blur', 'Out of focus', 0, 2.5, 1), P('zoom', 'Zoom', 0.5, 3, 1), P('tilt', 'Look along the ground', -0.5, 1, 0.15), P('roll', 'Leaning camera', 0, 1, 0.3), P('push', 'Moves closer', 0, 3, 1), P('drift', 'Drift', 0, 4, 1)],
  Look: [P('hueHi', 'Light hue', 0, 1, 0.68), P('satHi', 'Light colour', 0, 1, 0.025), P('hueLo', 'Shadow hue', 0, 1, 0.7), P('satLo', 'Shadow colour', 0, 1, 0.09), P('bright', 'Brightness', 0.2, 3, 1), P('contrast', 'Contrast', 0, 2.5, 1), P('grain', 'Film grain', 0, 2, 0.5), P('vig', 'Dark corners', 0, 1, 0.35)],
}[sec].map((q) => ({ ...q, value: v[q.key] ?? q.value, sec })));

export class MacroLens {
  constructor(gl, mapFs, name) {
    this.gl = gl; const mk = (f, n) => new Program(gl, FULLSCREEN_VS, f, name + ' ' + n);
    this.pm = mk(mapFs, 'map'); this.pv = mk(VIEW_FS, 'view'); this.pd = mk(DOF_FS, 'focus'); this.po = mk(OUT_FS, 'out');
  }
  // S: the shot { seed, az, el, spot, exp, gobo, foc, c, roll }, t: clock of the light, age: of the shot (s), glow / flash: brighter by, streak 0..1, setMap(program): uniforms of the map
  shoot(prm, S, { t, age, time, glow, flash, streak, floor }, quad, target, hsv, setMap) {
    const gl = this.gl, w = target.w, h = target.h, asp = w / h;
    const pitch = 0.95 - prm.tilt * 0.4, tanF = Math.tan(0.36 - 0.06 * prm.tilt) / prm.zoom / (1 + 0.05 * prm.push * 5 * (1 - Math.exp(-age / 5))), cam = [pitch, tanF, asp, S.roll * 0.35 * prm.roll];
    const az = S.az + prm.light * 6.283 + t * 0.12 * prm.lspin, el = Math.max(0.08, Math.min(1.45, S.el * (0.35 + prm.lheight * 1.3))), L = [Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)];
    const fa = pitch - Math.atan(tanF * (S.foc + prm.focus)), foc = 1 / Math.max(0.15, Math.sin(fa));
    this.map ||= new FBO(gl, w, h, 'rgba16f'); this.view ||= new FBO(gl, w, h, 'rgba16f'); this.dof ||= new FBO(gl, w, h, 'rgba16f');
    for (const f of [this.map, this.view, this.dof]) f.resize(w, h);
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    this.map.bind(); setMap(this.pm.use().f4('uCam', ...cam).f2('uRes', w, h).f1('uSeed', S.seed)); quad.draw();
    this.view.bind();
    this.pv.use().tex('uMap', 0, this.map.tex).f4('uCam', ...cam).f2('uRes', w, h).f3('uL', ...L).f3('uSpot', S.spot[0], S.spot[1], 5).f1('uFocus', foc).f1('uAper', prm.blur).f1('uGobo', prm.gobo * Math.min(1, S.gobo * 1.8)).f1('uSeed', S.seed)
      .f1('uSpec', prm.gloss * (1 + glow * 1.5)).f1('uAmb', prm.fill * 0.12).f1('uShade', prm.shadow).f1('uFloor', floor).f1('uFall', prm.pool); quad.draw();
    let out = this.view;
    if (prm.blur > 0.01) { this.dof.bind(); this.pd.use().tex('uTex', 0, this.view.tex).f2('uRes', w, h).f1('uMax', Math.min(0.06, 0.035 * prm.blur)); quad.draw(); out = this.dof; }
    target.bind();
    this.po.use().tex('uTex', 0, out.tex).f2('uRes', w, h).f2('uC', ...S.c).f3('uHi', ...hsv(prm.hueHi, prm.satHi, 1)).f3('uLo', ...hsv(prm.hueLo, prm.satLo, 1)).f1('uStreak', Math.min(0.6, prm.streak * 0.34 * streak))
      .f1('uExp', prm.bright * 1.5 * S.exp * (1 + glow * 0.8 + flash * 5)).f1('uContrast', 0.6 + 0.9 * prm.contrast).f1('uGrain', prm.grain).f1('uVig', prm.vig).f1('uT', time); quad.draw();
  }
  dispose() { for (const p of [this.pm, this.pv, this.pd, this.po]) p.dispose(); for (const f of [this.map, this.view, this.dof]) f?.dispose(); }
}
