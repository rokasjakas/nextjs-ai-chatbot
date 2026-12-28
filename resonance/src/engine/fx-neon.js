import { FX_PRELUDE } from './effects.js';
import { FBO } from './gl.js';
import { Cutter, CUT_MODES } from './cutout.js';
// Neon Echo: the person in the picture is cut out (AI, brightness, alpha or green screen) and shown in cold black and
// white; behind them stay copies of their shape from a moment ago. Every copy grows outwards as it ages: a filled
// orange shape first, then a pink one that thins out to a neon outline, then blue lines that crumble away.
const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]) });

const MAX = 24;          // copies kept (layers of the texture array)
// one copy: r = shape, g = outline, b = lines inside (folds, fingers, face)
const STAMP = `void main(){ vec2 e = 1.0/uRes; vec2 c = tx(vUv).rg;
  float l = tx(vUv - vec2(e.x, 0)).r, r = tx(vUv + vec2(e.x, 0)).r, d = tx(vUv - vec2(0, e.y)).r, u = tx(vUv + vec2(0, e.y)).r;
  float g = length(vec2(r - l, u - d))*0.5, w = uP[11]*uRes.y/1080.0*1.4;
  float line = (1.0 - smoothstep(w*0.5, w*0.5 + 1.0, abs(c.x - 0.5)/max(g, 1e-3)))*smoothstep(0.015, 0.05, g);
  vec2 f = e*1.5; float gx = tx(vUv + vec2(f.x, 0)).g - tx(vUv - vec2(f.x, 0)).g, gy = tx(vUv + vec2(0, f.y)).g - tx(vUv - vec2(0, f.y)).g;
  float inner = smoothstep(0.12, 0.4, length(vec2(gx, gy)))*smoothstep(0.8, 1.0, c.x);
  fragColor = vec4(c.x, line, inner, 1.0); }`;
const COLS = `vec3 neon(float n){ vec3 a = hsv2rgb(vec3(uP[14], 0.92*uCol.x, uCol.y)), b = hsv2rgb(vec3(uP[15], 0.86*uCol.x, uCol.y)), c = hsv2rgb(vec3(uP[16], 0.86*uCol.x, uCol.y));
  return n < 0.38 ? mix(a, b, smoothstep(0.1, 0.36, n)) : mix(b, c, smoothstep(0.5, 0.78, n)); }
`;
const TRAIL = COLS + `uniform highp sampler2DArray uSt; uniform int uN; uniform float uAge[${MAX}], uLay[${MAX}], uSeed[${MAX}]; uniform vec2 uCtr[${MAX}];
void main(){ vec2 asp = vec2(uRes.x/uRes.y, 1.0); vec3 col = vec3(0);
  for(int i = 0; i < uN; i++){                       // oldest first
    float t = uAge[i], n = t/uP[4]; if(n >= 1.0) continue;
    float sd = uSeed[i];
    vec2 q = uCtr[i] + (vUv - vec2(0.0, uP[6]*t) - uCtr[i])/(1.0 + uP[5]*t);
    vec2 np = q*asp*7.0 + sd*17.0;
    float wob = uP[7]*n*n*0.09;
    q += (vec2(vnoise(np + t*0.7), vnoise(np + 40.0 - t*0.6)) - 0.5)*wob/asp;
    q += (vec2(vnoise(np*4.0), vnoise(np*4.0 + 9.0)) - 0.5)*wob*0.35/asp;
    if(q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) continue;
    vec3 s = texture(uSt, vec3(q, uLay[i])).rgb;
    if(s.r + s.g + s.b < 0.004) continue;
    float br = vnoise(np*1.6 + 5.0)*0.62 + vnoise(np*4.7)*0.38;
    vec3 c = neon(n);
    float fl = max(uP[9], 0.02), fa = s.r*uP[8]*(1.0 - smoothstep(fl*0.45, fl, n + (br - 0.5)*0.25*fl));
    col = mix(col, c*(0.52 + 0.32*br), clamp(fa, 0.0, 1.0)*0.86);
    float th = uP[12]*smoothstep(0.4, 1.0, n)*0.85;
    float keep = smoothstep(th - 0.05, th + 0.07, br)*(1.0 - smoothstep(0.8, 1.0, n))*smoothstep(0.0, 0.03, n);
    float li = (s.g + s.b*uP[23])*uP[10]*keep;
    col += mix(c, vec3(1.0), 0.16)*li*1.15; }
  fragColor = vec4(col, 1.0); }`;
const BLUR = `uniform vec2 uDir;
void main(){ vec3 s = vec3(0); float w = 0.0;
  for(int i = -7; i <= 7; i++){ float f = float(i), k = exp(-f*f/18.0); s += tx(vUv + uDir*f).rgb*k; w += k; }
  fragColor = vec4(s/w, 1.0); }`;

// the picture work before the final mix
class NeonEcho {
  constructor(gl) {
    this.gl = gl; this.stamps = []; this.head = 0; this.t = 0; this.since = 1e9; this.lastKick = 0; this.lastBeat = null;
    this.ready = false; this.cut = new Cutter(gl);
    this.fb = gl.createFramebuffer();
  }
  size(w, h, hq) {
    const gl = this.gl, k = 960 / Math.max(w, h);   // its own size: a quality change must not wipe the copies
    if (this.arr && Math.abs(w * k - this.mw) < 5 && Math.abs(h * k - this.mh) < 5) return;
    const mw = this.mw = Math.max(16, Math.round(w * k)), mh = this.mh = Math.max(16, Math.round(h * k));
    const mk = (n, a, b, f) => { if (this[n]) this[n].resize(a, b); else this[n] = new FBO(gl, a, b, f); };
    mk('trail', mw, mh, hq);
    for (const n of ['g1', 'g2', 'g3']) mk(n, mw >> 2, mh >> 2, hq);
    if (this.arr) gl.deleteTexture(this.arr);
    this.arr = gl.createTexture();
    gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.arr);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, mw, mh, MAX);
    for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, a, b);
    this.stamps = []; this.ready = false;
  }
  // false = the untouched picture should be shown (still loading)
  run(R, src, uP, a, dt, col) {
    const gl = this.gl;
    this.size(R.sw, R.sh, R.hq);
    const prog = {};
    for (const [k, f] of [['stamp', STAMP], ['trail', TRAIL], ['blur', BLUR]]) { prog[k] = R.getProgram('neon:' + k, () => FX_PRELUDE + f); }
    for (const k in prog) if (!prog[k]) return this.ready = false;
    const pass = (p, tex, to, w = to.w, h = to.h) => { to.bind(); return p.use().tex('uTex', 0, tex).f2('uRes', w, h).fv('uP', uP).f2('uCol', col[0], col[1]); };
    this.t += dt; this.since += dt;

    // 1. who is in the picture
    if (!this.cut.run(R, src, uP, dt, Math.round(uP[0]), 10, false)) return this.ready = false;
    this.pic = this.cut.pic; this.mask = this.cut.mask; this.ctr = this.cut.ctr;
    this.ready = true;

    // 2. leave a copy behind
    const life = Math.max(0.1, uP[4]), when = Math.round(uP[2]);
    const kick = (a.kickN ?? 0) !== this.lastKick; this.lastKick = a.kickN ?? 0;
    const bt = Math.floor((a.clock ?? 0) * (when === 2 ? 2 : when === 3 ? 4 : 1)), beat = bt !== this.lastBeat; this.lastBeat = bt;
    const due = when === 0 ? this.since >= Math.max(uP[3], life / (MAX - 1)) : when === 4 ? kick : beat;
    if (due && this.since > 0.02) {
      this.since = 0;
      const l = this.head; this.head = (l + 1) % MAX;
      const to = { w: this.mw, h: this.mh, bind: () => { gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.arr, 0, l); gl.viewport(0, 0, this.mw, this.mh); } };
      gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
      pass(prog.stamp, this.mask.tex, to); R.quad.draw();
      this.stamps = this.stamps.filter((s) => s.l !== l);
      this.stamps.push({ l, t: this.t, c: [...this.ctr], s: Math.random() });
    }
    this.stamps = this.stamps.filter((s) => this.t - s.t < life);

    // 3. draw the copies, then their glow
    const A = this.A || (this.A = { age: new Float32Array(MAX), lay: new Float32Array(MAX), seed: new Float32Array(MAX), c: new Float32Array(MAX * 2) });
    this.stamps.forEach((s, i) => { A.age[i] = this.t - s.t; A.lay[i] = s.l; A.seed[i] = s.s; A.c[i * 2] = s.c[0]; A.c[i * 2 + 1] = s.c[1]; });
    const tp = pass(prog.trail, this.mask.tex, this.trail).fv('uAge', A.age).fv('uLay', A.lay).fv('uSeed', A.seed).v2('uCtr', A.c).i1('uN', this.stamps.length).i1('uSt', 5);
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.arr);
    tp.use(); R.quad.draw();
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    const bl = (from, to, x, y) => { pass(prog.blur, from.tex, to).f2('uDir', x / to.w, y / to.h); R.quad.draw(); };
    bl(this.trail, this.g3, 0.55, 0); bl(this.g3, this.g1, 0, 0.55);           // tight halo
    bl(this.g1, this.g3, 2.6, 0); bl(this.g3, this.g2, 0, 2.6);               // wide haze
    return true;
  }
  bind(p) {
    p.f1('uReady', this.ready ? 1 : 0);
    if (this.ready) p.tex('uPic', 4, this.pic).tex('uMask', 5, this.mask.tex).tex('uTrail', 6, this.trail.tex).tex('uG1', 7, this.g1.tex).tex('uG2', 13, this.g2.tex);
    else for (const [n, u] of [['uPic', 4], ['uMask', 5], ['uTrail', 6], ['uG1', 7], ['uG2', 13]]) p.tex(n, u, this.cut.ai);
  }
  resize() {}
  dispose() {
    const gl = this.gl;
    for (const n of ['cut', 'trail', 'g1', 'g2', 'g3']) this[n]?.dispose();
    if (this.arr) gl.deleteTexture(this.arr); gl.deleteFramebuffer(this.fb);
  }
}

export const NEON_ECHO = {
  id: 'neonecho', name: 'Neon Echo (person + neon copies)', vcol: true, stage: (gl) => new NeonEcho(gl),
  params: [
    OPT('cut', 'Cut out', CUT_MODES), P('cutThr', 'Cut-out edge', 0.05, 0.95, 0.5),
    OPT('when', 'New copy', ['Every few moments', 'Every beat', 'Twice per beat', '4 per beat', 'On every kick']), P('gap', 'Time between copies (s)', 0.04, 1, 0.14),
    P('life', 'Copies live (s)', 0.3, 6, 1.6), P('grow', 'Copies grow outwards', -0.5, 1.5, 0.22), P('rise', 'Copies rise / fall', -0.5, 0.5, 0), P('wobble', 'Lines bend', 0, 2, 0.5),
    P('fill', 'Filled shapes', 0, 1, 0.85), P('fillLife', 'Filled for (part of life)', 0, 1, 0.5),
    P('line', 'Neon lines', 0, 3, 1.1), P('lineW', 'Line width', 0.5, 8, 2), P('crumble', 'Lines crumble', 0, 1, 0.65), P('glow', 'Glow', 0, 3, 1),
    P('hue1', 'New copy hue', 0, 1, 0.085), P('hue2', 'Middle hue', 0, 1, 0.89), P('hue3', 'Old copy hue', 0, 1, 0.61),
    OPT('look', 'Person', ['Cold black & white', 'Original colours', 'Black silhouette', 'Hidden (copies only)']), P('contrast', 'Person contrast', 0, 2, 1), P('rim', 'Neon edge on the person', 0, 2, 0.6),
    P('back', 'Original background', 0, 1, 0), P('kick', 'Glow jumps on the kick', 0, 3, 0.6), P('sparks', 'Sparks', 0, 1, 0.35), P('inner', 'Lines inside the shape', 0, 1, 0.35),
  ],
  frag: COLS + `uniform sampler2D uPic, uMask, uTrail, uG1, uG2; uniform float uReady;
void main(){
  if(uReady < 0.5){ fragColor = tx(vUv); return; }
  vec4 pic = texture(uPic, vUv); float m = texture(uMask, vUv).r;
  float pump = 1.0 + uP[21]*exp(-uKick*6.0);
  vec3 g1 = texture(uG1, vUv).rgb, g2 = texture(uG2, vUv).rgb;
  vec3 neonC = texture(uTrail, vUv).rgb*(0.85 + 0.15*pump) + (g1*0.6 + g2*0.85)*uP[13]*pump;
  // sparks: tiny dots flying off where the haze is
  vec2 sp = (vUv - 0.5)*vec2(uRes.x/uRes.y, 1.0)*46.0; sp.y -= uTime*1.1; vec2 id = floor(sp); float h = hash(id + 3.7);
  vec2 so = vec2(hash(id + 11.3), hash(id + 27.1))*0.7 + 0.15;
  float dot1 = smoothstep(0.09, 0.0, length(fract(sp) - so))*step(1.0 - uP[22]*0.35, h)*(0.5 + 0.5*sin(uTime*(4.0 + h*9.0) + h*40.0));
  neonC += (g2/(max(g2.r, max(g2.g, g2.b)) + 0.02))*dot1*smoothstep(0.01, 0.08, max(g2.r, max(g2.g, g2.b)));
  vec3 bg = pic.rgb*uP[20] + neonC;
  int look = int(uP[17] + 0.5); vec3 who;
  float l = clamp((luma(pic.rgb) - 0.42)*(0.7 + uP[18]*0.75) + 0.45, 0.0, 1.0); l = mix(l, l*l*(3.0 - 2.0*l), min(uP[18], 1.0));
  if(look == 0) who = mix(mix(vec3(0.012, 0.016, 0.045), vec3(0.36, 0.38, 0.56), smoothstep(0.0, 0.5, l)), vec3(0.97, 0.96, 0.98), smoothstep(0.38, 0.95, l));
  else if(look == 1) who = clamp((pic.rgb - 0.45)*(0.6 + 0.4*uP[18]) + 0.45, 0.0, 1.0);
  else who = vec3(0.0);
  float show = look == 3 ? 0.0 : m;
  vec3 o = mix(bg, who + (g1*0.3 + g2*0.2)*uP[19]*0.5, show);
  float rim = 4.0*m*(1.0 - m);
  if(look != 3) o += mix(neon(0.0), vec3(1.0), 0.25)*rim*uP[19]*0.8*pump;
  float k = max(o.r, max(o.g, o.b)) + 1e-4;                      // soft highlights that keep their colour
  o = mix(o/k*(1.0 - exp(-1.5*k)), vec3(1.0), smoothstep(1.1, 4.0, k)*0.55);
  if(look != 3 && look != 2) o = mix(o, who, show*0.75*(1.0 - rim));
  o = clamp(o, 0.0, 1.0);
  float al = max(show, max(max(o.r, max(o.g, o.b)), uP[20]));
  fragColor = vec4(o, al); }`,
};
