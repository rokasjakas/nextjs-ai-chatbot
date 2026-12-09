// Liquid Ink: a GPU fluid simulation (stable fluids: advection, vorticity, pressure projection) carrying a
// glowing dye that goes white-hot where it is dense, with dark ink streams cut through it. Emitters wander
// inside a container (screen edges, circle, box, diamond) that can open a gap or burst on a drop; the music
// drives it: kick = burst, bass = push, snare / clap = dark ink jets, hi-hat = small flicks.
import { Program, FULLSCREEN_VS } from './gl.js';

const HEAD = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 o;
`;
// the container: a solid wall band around a shape; a gap (Open) lets the fluid out
const WALL = `
uniform float uShape, uSize, uOpen, uGap, uThick, uAsp;
float sdShape(vec2 p){
  int s = int(uShape + 0.5);
  if(s == 1) return length(p) - uSize;
  if(s == 2){ vec2 b = vec2(uSize*1.25, uSize); float r = uSize*0.18; vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
  if(s == 3) return (abs(p.x) + abs(p.y))*0.7071 - uSize*0.85;
  return -1.0;
}
// 1 = solid wall at this point (uv of the simulation)
float solid(vec2 uv){
  int s = int(uShape + 0.5);
  if(s != 4 && (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0)) return 1.0;  // screen edges
  if(s == 0 || s == 4) return 0.0;
  vec2 p = (uv - 0.5)*2.0; p.x *= uAsp;
  float d = sdShape(p);
  float w = step(0.0, d)*step(d, uThick);
  // the gap: an arc of the wall around direction uGap, uOpen = share of the wall that is gone
  float a = atan(p.y, p.x) - uGap*6.2831853;
  a = abs(mod(a + 3.14159265, 6.2831853) - 3.14159265);
  return w*step(uOpen*3.14159265, a);
}
`;

const ADVECT = HEAD + `
uniform sampler2D uVel, uSrc; uniform vec2 uVelTexel; uniform float uDt, uDiss;
void main(){
  vec2 c = vUv - uDt*texture(uVel, vUv).xy*uVelTexel;
  o = texture(uSrc, c)/(1.0 + uDiss*uDt);
}`;
const CURL = HEAD + `
uniform sampler2D uVel; uniform vec2 uTexel;
void main(){
  float L = texture(uVel, vUv - vec2(uTexel.x, 0)).y, R = texture(uVel, vUv + vec2(uTexel.x, 0)).y;
  float B = texture(uVel, vUv - vec2(0, uTexel.y)).x, T = texture(uVel, vUv + vec2(0, uTexel.y)).x;
  o = vec4(0.5*((R - L) - (T - B)), 0, 0, 1);
}`;
const VORT = HEAD + WALL + `
uniform sampler2D uVel, uCurl; uniform vec2 uTexel; uniform float uCurlAmt, uDt;
void main(){
  float L = texture(uCurl, vUv - vec2(uTexel.x, 0)).x, R = texture(uCurl, vUv + vec2(uTexel.x, 0)).x;
  float B = texture(uCurl, vUv - vec2(0, uTexel.y)).x, T = texture(uCurl, vUv + vec2(0, uTexel.y)).x;
  float C = texture(uCurl, vUv).x;
  vec2 f = 0.5*vec2(abs(T) - abs(B), abs(R) - abs(L));
  f /= length(f) + 1e-4;
  f *= uCurlAmt*C*vec2(1.0, -1.0);
  vec2 v = texture(uVel, vUv).xy + f*uDt;
  o = vec4(clamp(v, -1500.0, 1500.0)*(1.0 - solid(vUv)), 0, 1);
}`;
const DIV = HEAD + WALL + `
uniform sampler2D uVel; uniform vec2 uTexel;
vec2 V(vec2 uv){ return solid(uv) > 0.5 ? -texture(uVel, vUv).xy : texture(uVel, uv).xy; }
void main(){
  float L = V(vUv - vec2(uTexel.x, 0)).x, R = V(vUv + vec2(uTexel.x, 0)).x;
  float B = V(vUv - vec2(0, uTexel.y)).y, T = V(vUv + vec2(0, uTexel.y)).y;
  o = vec4(0.5*(R - L + T - B), 0, 0, 1);
}`;
const PRESS = HEAD + WALL + `
uniform sampler2D uP, uDiv; uniform vec2 uTexel;
float P(vec2 uv){ return solid(uv) > 0.5 ? texture(uP, vUv).x : texture(uP, uv).x; }
void main(){
  float L = P(vUv - vec2(uTexel.x, 0)), R = P(vUv + vec2(uTexel.x, 0)), B = P(vUv - vec2(0, uTexel.y)), T = P(vUv + vec2(0, uTexel.y));
  o = vec4((L + R + B + T - texture(uDiv, vUv).x)*0.25, 0, 0, 1);
}`;
const GRAD = HEAD + WALL + `
uniform sampler2D uP, uVel; uniform vec2 uTexel;
float P(vec2 uv){ return solid(uv) > 0.5 ? texture(uP, vUv).x : texture(uP, uv).x; }
void main(){
  float L = P(vUv - vec2(uTexel.x, 0)), R = P(vUv + vec2(uTexel.x, 0)), B = P(vUv - vec2(0, uTexel.y)), T = P(vUv + vec2(0, uTexel.y));
  vec2 v = texture(uVel, vUv).xy - 0.5*vec2(R - L, T - B);
  o = vec4(v*(1.0 - solid(vUv)), 0, 1);
}`;
const FADE = HEAD + `
uniform sampler2D uSrc; uniform float uK;
void main(){ o = texture(uSrc, vUv)*uK; }`;
// splats: uS = (x, y, radius², radial?), uF = (force x, force y, dye, ink). Velocity in cells / second.
const SPLAT = HEAD + `
uniform sampler2D uSrc; uniform vec4 uS[12]; uniform vec4 uF[12]; uniform int uN, uMode; uniform float uAsp;
void main(){
  vec4 c = texture(uSrc, vUv);
  for(int i = 0; i < 12; i++){
    if(i >= uN) break;
    vec2 d = vUv - uS[i].xy; d.x *= uAsp;
    float g = exp(-dot(d, d)/uS[i].z);
    if(uMode == 0){
      vec2 f = uS[i].w > 0.5 ? normalize(d + 1e-5)*uF[i].x : uF[i].xy;
      c.xy += f*g;
    } else {
      c.r = min(c.r + uF[i].z*g, 4.0);
      c.g = clamp(c.g + uF[i].w*g, 0.0, 2.0);
      c.r = max(0.0, c.r - uF[i].w*g*0.6);
    }
  }
  o = c;
}`;
// the look: dye density → colour that goes white-hot, gloss from the density's slope, dark ink, wall glow
const SHADE = HEAD + WALL + `
uniform sampler2D uDye; uniform vec2 uTexel; uniform vec3 uTint; uniform float uBright, uHot, uGloss, uInkDark, uWallGlow, uLevel;
float den(vec2 uv){ vec4 d = texture(uDye, uv); return max(0.0, d.r)*(1.0 - clamp(d.g*uInkDark, 0.0, 1.0)); }
void main(){
  float v = den(vUv);
  float dx = den(vUv + vec2(uTexel.x*3.0, 0)) - den(vUv - vec2(uTexel.x*3.0, 0));
  float dy = den(vUv + vec2(0, uTexel.y*3.0)) - den(vUv - vec2(0, uTexel.y*3.0));
  vec3 n = normalize(vec3(-dx*1.6, -dy*1.6, 1.0));
  vec3 L = normalize(vec3(-0.45, 0.6, 0.65));
  float spec = pow(max(0.0, dot(reflect(-L, n), vec3(0, 0, 1))), 18.0);
  float diff = 0.75 + 0.25*dot(n, L);
  vec3 k = uTint*2.4 + vec3(0.12 + 0.3*uHot);
  vec3 col = (1.0 - exp(-v*k*diff))*uBright;
  col += spec*uGloss*min(1.0, v*2.0)*mix(uTint, vec3(1.0), 0.6);
  // the container wall: a soft glow along it
  if(uWallGlow > 0.0 && uShape > 0.5 && uShape < 3.5){
    vec2 p = (vUv - 0.5)*2.0; p.x *= uAsp;
    float d = sdShape(p);
    float w = exp(-abs(d - uThick*0.5)*40.0)*(1.0 - solid(vUv)*0.0);
    float a = atan(p.y, p.x) - uGap*6.2831853; a = abs(mod(a + 3.14159265, 6.2831853) - 3.14159265);
    col += uTint*w*uWallGlow*0.6*step(uOpen*3.14159265, a)*(0.7 + 0.6*uLevel);
  }
  o = vec4(col, 1.0);
}`;

export class LiquidInk {
  constructor(gl) {
    this.gl = gl;
    const P = (fs, n) => new Program(gl, FULLSCREEN_VS, fs, 'fluid-' + n);
    this.p = { advect: P(ADVECT, 'advect'), curl: P(CURL, 'curl'), vort: P(VORT, 'vort'), div: P(DIV, 'div'), press: P(PRESS, 'press'),
      grad: P(GRAD, 'grad'), fade: P(FADE, 'fade'), splat: P(SPLAT, 'splat'), shade: P(SHADE, 'shade') };
    this.ext = gl.getExtension('EXT_color_buffer_float');
    this.vel = null; this.sw = 0; this.sh = 0; this.dw = 0; this.dh = 0;
    this.init = true;
    this.t = 0; this.lastKick = -1; this.lastSnare = -1; this.lastHat = -1; this.lastDrop = 0; this.burst = 0;
    this.seed = Math.random() * 100;
  }

  _tex(w, h) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    return { t, fb, w, h };
  }
  _pair(w, h) { const r = { a: this._tex(w, h), b: this._tex(w, h), swap() { [this.a, this.b] = [this.b, this.a]; } }; return r; }
  _free() {
    const gl = this.gl;
    for (const x of [this.vel, this.press, this.dye]) if (x) for (const s of [x.a, x.b]) { gl.deleteTexture(s.t); gl.deleteFramebuffer(s.fb); }
    for (const s of [this.divT, this.curlT]) if (s) { gl.deleteTexture(s.t); gl.deleteFramebuffer(s.fb); }
    this.vel = this.press = this.dye = this.divT = this.curlT = null;
  }
  _alloc(tw, th, q) {
    const asp = tw / th;
    const sh = [96, 144, 200][q] || 144, sw = Math.round(sh * asp);
    const dk = [0.34, 0.5, 0.7][q] || 0.5;
    const dh = Math.max(96, Math.min(1080, Math.round(th * dk))), dw = Math.round(dh * asp);
    if (this.vel && sw === this.sw && sh === this.sh && dw === this.dw && dh === this.dh) return;
    this._free();
    this.sw = sw; this.sh = sh; this.dw = dw; this.dh = dh;
    this.vel = this._pair(sw, sh); this.press = this._pair(sw, sh); this.dye = this._pair(dw, dh);
    this.divT = this._tex(sw, sh); this.curlT = this._tex(sw, sh);
    this.init = true;
  }

  _to(s) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, s.fb); gl.viewport(0, 0, s.w, s.h); }
  _wall(p, prm, asp, open) {
    return p.f1('uShape', prm.shape).f1('uSize', prm.size).f1('uOpen', open).f1('uGap', prm.gapDir).f1('uThick', 0.06).f1('uAsp', asp);
  }

  step(prm, a, dt, time, quad, target, hsv) {
    const gl = this.gl;
    const asp = target.w / target.h;
    this._alloc(target.w, target.h, Math.round(prm.quality ?? 1));
    gl.disable(gl.BLEND);
    const D = Math.min(dt, 1 / 30) * (prm.speed ?? 1);
    this.t += D;
    const T = this.t;
    let rnd = this._r || (this._r = 1);
    const rand = () => { rnd = (rnd * 16807) % 2147483647; this._r = rnd; return rnd / 2147483647; };

    // drop: burst the container open (and optionally start again from a new blob)
    const dropHit = (a.drop || 0) > this.lastDrop + 0.5;
    this.lastDrop = a.drop || 0;
    if (dropHit && prm.dropOpen >= 0.5) this.burst = 1;
    if (dropHit && prm.restart >= 0.5) this.init = true;
    this.burst = Math.max(0, this.burst - D / 5);
    const open = Math.min(1, Math.max(prm.open, this.burst));
    const sv = [this.vel.a.w, this.vel.a.h], stx = [1 / sv[0], 1 / sv[1]];

    const splats = [];
    // container centre / radius in uv (emitters and the start blob stay inside it)
    const shape = Math.round(prm.shape);
    const rad = shape === 0 || shape === 4 ? 0.42 : Math.min(0.45, prm.size * 0.45);
    if (this.init) {
      for (const s of [this.vel, this.press, this.dye]) for (const x of [s.a, s.b]) { this._to(x); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
      // a bright blob in the middle that pushes outward: it hits the wall and spreads into a ring, then breaks up
      splats.push({ x: 0.5, y: 0.5, r: 0.0025 + rad * rad * 0.12, radial: 1, fx: 60 * (prm.force ?? 1), fy: 0, dye: 3.5, ink: 0 });
      this.init = false;
    }
    const F = prm.force ?? 1, sz = (prm.splat ?? 1) * 0.0022;
    const bass = a.bass || 0, lvl = a.level || 0, high = a.high || 0;
    // wandering emitters: push along their path, inject dye
    const n = Math.round(prm.emitters ?? 2);
    for (let i = 0; i < n; i++) {
      const w = prm.wander ?? 0.5, ph = i * 2.399 + this.seed;
      const px = Math.sin(T * w * (0.31 + i * 0.07) + ph) * 0.8 + Math.sin(T * w * 0.53 + ph * 1.7) * 0.2;
      const py = Math.cos(T * w * (0.27 + i * 0.05) + ph * 0.7) * 0.8 + Math.sin(T * w * 0.41 + ph * 2.3) * 0.2;
      const x = 0.5 + (px * rad) / asp, y = 0.5 + py * rad;
      const ox = this['ex' + i] ?? x, oy = this['ey' + i] ?? y;
      this['ex' + i] = x; this['ey' + i] = y;
      let vx = (x - ox) * asp, vy = y - oy; const l = Math.hypot(vx, vy) || 1e-6; vx /= l; vy /= l;
      const push = F * (25 + 260 * bass * (prm.bassPush ?? 1)) ;
      splats.push({ x, y, r: sz * (1 + bass), fx: vx * push, fy: vy * push, dye: (prm.dye ?? 1) * (0.25 + 1.6 * lvl) * D * 6, ink: 0 });
    }
    // kick: a burst at one emitter (radial blast + a flash of dye)
    const kn = a.kickN || 0;
    if (kn !== this.lastKick) {
      if (this.lastKick >= 0 && (prm.kick ?? 1) > 0) {
        const i = Math.floor(rand() * Math.max(1, n));
        const x = this['ex' + i] ?? 0.5, y = this['ey' + i] ?? 0.5;
        splats.push({ x, y, r: sz * 3, radial: 1, fx: 700 * (prm.kick ?? 1) * F, fy: 0, dye: 1.2 * (prm.dye ?? 1), ink: 0 });
      }
      this.lastKick = kn;
    }
    // snare / clap: a dark ink jet shot in from near the wall
    const ph = a.partHits || {};
    if ((ph.snare || 0) !== this.lastSnare) {
      if (this.lastSnare >= 0 && (prm.snareInk ?? 1) > 0) {
        const ang = rand() * Math.PI * 2, r0 = rad * 0.85;
        const x = 0.5 + (Math.cos(ang) * r0) / asp, y = 0.5 + Math.sin(ang) * r0;
        const s = 900 * (prm.snareInk ?? 1) * F;
        splats.push({ x, y, r: sz * 0.8, fx: -Math.cos(ang + 0.4) * s, fy: -Math.sin(ang + 0.4) * s, dye: 0, ink: 1.6 * (prm.ink ?? 1) });
      }
      this.lastSnare = ph.snare || 0;
    }
    // hi-hat: a small sideways flick somewhere in the dye
    if ((ph.hat || 0) !== this.lastHat) {
      if (this.lastHat >= 0 && (prm.hatFlick ?? 1) > 0) {
        const x = 0.5 + ((rand() - 0.5) * 2 * rad) / asp, y = 0.5 + (rand() - 0.5) * 2 * rad, ang = rand() * Math.PI * 2;
        const s = 350 * (prm.hatFlick ?? 1) * F;
        splats.push({ x, y, r: sz * 0.4, fx: Math.cos(ang) * s, fy: Math.sin(ang) * s, dye: 0, ink: 0.25 * (prm.ink ?? 1) });
      }
      this.lastHat = ph.hat || 0;
    }
    // slow dark ink seeping in (the black streams)
    if ((prm.ink ?? 1) > 0 && rand() < D * 1.5) {
      const ang = rand() * Math.PI * 2;
      splats.push({ x: 0.5 + (Math.cos(ang) * rad * 0.6) / asp, y: 0.5 + Math.sin(ang) * rad * 0.6, r: sz * 0.6, fx: Math.cos(ang + 1.6) * 300 * F, fy: Math.sin(ang + 1.6) * 300 * F, dye: 0, ink: 0.8 * prm.ink });
    }

    // ---- 1. splats into velocity and dye
    const sp = this.p.splat;
    const S = new Float32Array(48), Fv = new Float32Array(48);
    const cnt = Math.min(12, splats.length);
    for (let i = 0; i < cnt; i++) {
      const s = splats[i];
      S.set([s.x, s.y, s.r, s.radial ? 1 : 0], i * 4); Fv.set([s.fx, s.fy, s.dye, s.ink], i * 4);
    }
    const applySplat = (pair, mode) => {
      this._to(pair.b);
      sp.use().tex('uSrc', 0, pair.a.t).i1('uN', cnt).i1('uMode', mode).f1('uAsp', asp);
      gl.uniform4fv(sp.u('uS'), S); gl.uniform4fv(sp.u('uF'), Fv);
      quad.draw(); pair.swap();
    };
    if (cnt) { applySplat(this.vel, 0); applySplat(this.dye, 1); }

    // ---- 2. vorticity (curl): keeps the small swirls alive; hi-hats and highs add more
    this._to(this.curlT);
    this.p.curl.use().tex('uVel', 0, this.vel.a.t).f2('uTexel', stx[0], stx[1]); quad.draw();
    this._to(this.vel.b);
    this._wall(this.p.vort.use(), prm, asp, open).tex('uVel', 0, this.vel.a.t).tex('uCurl', 1, this.curlT.t).f2('uTexel', stx[0], stx[1])
      .f1('uCurlAmt', (prm.swirl ?? 30) * (1 + high * (prm.highSwirl ?? 1))).f1('uDt', D);
    quad.draw(); this.vel.swap();

    // ---- 3. pressure: make the flow incompressible (and respect the container walls)
    this._to(this.divT);
    this._wall(this.p.div.use(), prm, asp, open).tex('uVel', 0, this.vel.a.t).f2('uTexel', stx[0], stx[1]); quad.draw();
    this._to(this.press.b);
    this.p.fade.use().tex('uSrc', 0, this.press.a.t).f1('uK', 0.8); quad.draw(); this.press.swap();
    const pp = this._wall(this.p.press.use(), prm, asp, open).tex('uDiv', 1, this.divT.t).f2('uTexel', stx[0], stx[1]);
    for (let i = 0; i < 22; i++) { this._to(this.press.b); pp.tex('uP', 0, this.press.a.t); quad.draw(); this.press.swap(); }
    this._to(this.vel.b);
    this._wall(this.p.grad.use(), prm, asp, open).tex('uP', 0, this.press.a.t).tex('uVel', 1, this.vel.a.t).f2('uTexel', stx[0], stx[1]); quad.draw(); this.vel.swap();

    // ---- 4. advection: the flow carries itself and the dye
    const ad = this.p.advect;
    this._to(this.vel.b);
    ad.use().tex('uVel', 0, this.vel.a.t).tex('uSrc', 1, this.vel.a.t).f2('uVelTexel', stx[0], stx[1]).f1('uDt', D).f1('uDiss', prm.visc ?? 0.6); quad.draw(); this.vel.swap();
    this._to(this.dye.b);
    ad.use().tex('uVel', 0, this.vel.a.t).tex('uSrc', 1, this.dye.a.t).f2('uVelTexel', stx[0], stx[1]).f1('uDt', D).f1('uDiss', prm.fade ?? 0.25); quad.draw(); this.dye.swap();

    // ---- 5. shade into the layer
    target.bind();
    const tint = hsv(prm.hue ?? 0.29, prm.sat ?? 0.95, 1);
    this._wall(this.p.shade.use(), prm, asp, open).tex('uDye', 0, this.dye.a.t).f2('uTexel', 1 / this.dye.a.w, 1 / this.dye.a.h)
      .f3('uTint', tint[0], tint[1], tint[2]).f1('uBright', prm.bright ?? 1).f1('uHot', prm.hot ?? 1).f1('uGloss', prm.gloss ?? 0.6)
      .f1('uInkDark', 1.2).f1('uWallGlow', prm.wallGlow ?? 0).f1('uLevel', lvl);
    quad.draw();
  }

  dispose() {
    this._free();
    for (const k in this.p) this.p[k].dispose?.();
  }
}

const OPT = (key, label, options, value = 0, extra = {}) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]), ...extra });
const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
export const FLUID_GENERATOR = {
  id: 'fluid', name: 'Liquid Ink (fluid, container)', particles: true, onBlack: true,
  params: [
    OPT('shape', 'Container', ['Screen edges', 'Circle', 'Rounded box', 'Diamond', 'No walls (open)'], 1, { sec: 'Container' }),
    P('size', 'Container size', 0.15, 1.2, 0.62, { sec: 'Container' }),
    P('open', 'Open (gap in the wall)', 0, 1, 0, { sec: 'Container' }),
    P('gapDir', 'Gap direction', 0, 1, 0.12, { sec: 'Container', motion: true }),
    OPT('dropOpen', 'Drop bursts it open', ['Off', 'On'], 1, { sec: 'Container' }),
    OPT('restart', 'Drop restarts (new blob)', ['Off', 'On'], 0, { sec: 'Container' }),
    P('wallGlow', 'Wall glow', 0, 2, 0, { sec: 'Container' }),
    P('speed', 'Speed', 0.1, 3, 1, { sec: 'Flow' }),
    P('swirl', 'Swirl (vorticity)', 0, 80, 9, { sec: 'Flow' }),
    P('visc', 'Flow fade', 0, 4, 0.5, { sec: 'Flow' }),
    P('fade', 'Ink fade', 0, 2, 0.18, { sec: 'Flow' }),
    P('emitters', 'Emitters', 1, 4, 2, { sec: 'Flow', int: true }),
    P('wander', 'Emitter wander', 0, 2, 0.6, { sec: 'Flow' }),
    P('force', 'Force', 0, 3, 1, { sec: 'Flow' }),
    P('splat', 'Brush size', 0.2, 4, 1, { sec: 'Flow' }),
    P('dye', 'Dye amount', 0, 3, 1, { sec: 'Flow' }),
    P('ink', 'Dark streams', 0, 3, 1, { sec: 'Flow' }),
    P('kick', 'Kick burst', 0, 3, 1, { sec: 'Audio' }),
    P('bassPush', 'Bass push', 0, 3, 1, { sec: 'Audio' }),
    P('snareInk', 'Snare / clap ink jets', 0, 3, 1, { sec: 'Audio' }),
    P('hatFlick', 'Hi-hat flicks', 0, 3, 1, { sec: 'Audio' }),
    P('highSwirl', 'Highs add swirl', 0, 3, 1, { sec: 'Audio' }),
    P('hue', 'Colour', 0, 1, 0.29, { sec: 'Look' }),
    P('sat', 'Saturation', 0, 1, 0.95, { sec: 'Look' }),
    P('hot', 'White-hot core', 0, 3, 1, { sec: 'Look' }),
    P('gloss', 'Gloss', 0, 2, 0.45, { sec: 'Look' }),
    P('bright', 'Brightness', 0, 2, 1, { sec: 'Look' }),
    OPT('quality', 'Quality', ['Low (fast)', 'Medium', 'High'], 1, { sec: 'Look' }),
  ],
  frag: 'void main(){ fragColor = vec4(0.0); }',
};
