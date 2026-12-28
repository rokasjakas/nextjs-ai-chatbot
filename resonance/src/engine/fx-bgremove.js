import { FX_PRELUDE } from './effects.js';
import { FBO } from './gl.js';
import { Cutter, CUT_MODES } from './cutout.js';
// Background Remove: like a virtual green screen. People (AI) or anything that moves stay, the rest goes away,
// or is blurred, coloured or dimmed.
const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]) });

// blurs only the background: colours are weighted by how much background there is, so the person doesn't bleed into it
const PRE = `uniform sampler2D uMask; void main(){ float b = 1.0 - smoothstep(0.02, 0.3, texture(uMask, vUv).r); fragColor = vec4(tx(vUv).rgb*b, b); }`;
const BLUR = `uniform vec2 uDir; void main(){ vec4 s = vec4(0); float w = 0.0;
  for(int i = -8; i <= 8; i++){ float f = float(i), k = exp(-f*f/22.0); s += tx(vUv + uDir*f)*k; w += k; } fragColor = s/w; }`;

class BgRemove {
  constructor(gl) { this.gl = gl; this.cut = new Cutter(gl); this.ready = false; this.was = 0; }
  run(R, src, uP, a, dt) {
    const press = uP[3] > 0.5 && !this.was; this.was = uP[3] > 0.5;
    if (press) this.relearn = true;
    this.ready = this.cut.run(R, src, uP, dt, Math.round(uP[0]), uP[2] >= 59.9 ? 1e9 : uP[2], this.relearn);
    if (!this.ready) return;
    if (this.cut.wait === 0) this.relearn = false;
    this.blurred = false;
    if (Math.round(uP[7]) === 3) {
      const pre = R.getProgram('bgr:pre', () => FX_PRELUDE + PRE), bl = R.getProgram('bgr:blur', () => FX_PRELUDE + BLUR);
      if (!pre || !bl) return;
      const w = this.cut.mask.w >> 1, h = this.cut.mask.h >> 1;
      for (const n of ['b1', 'b2']) if (this[n]) this[n].resize(w, h); else this[n] = new FBO(this.gl, w, h, R.hq);
      this.b1.bind(); pre.use().tex('uTex', 0, this.cut.pic).tex('uMask', 1, this.cut.mask.tex); R.quad.draw();
      for (const k of [0.35, 1]) for (const [f, t, x, y] of [['b1', 'b2', 1, 0], ['b2', 'b1', 0, 1]]) { this[t].bind(); bl.use().tex('uTex', 0, this[f].tex).f2('uDir', x * k * uP[11] * 5 / w, y * k * uP[11] * 5 / h); R.quad.draw(); }
      this.blurred = true;
    }
  }
  bind(p) {
    const c = this.cut, ok = this.ready;
    p.f1('uReady', ok ? 1 : 0).tex('uPic', 4, ok ? c.pic : c.ai).tex('uMask', 5, ok ? c.mask.tex : c.ai).tex('uBlur', 6, ok && this.blurred ? this.b1.tex : c.ai).f1('uHasBlur', this.blurred ? 1 : 0);
  }
  resize() {}
  dispose() { this.cut.dispose(); this.b1?.dispose(); this.b2?.dispose(); }
}

export const BG_REMOVE = {
  id: 'bgremove', name: 'Background Remove (AI)', stage: (gl) => new BgRemove(gl),
  params: [
    OPT('cut', 'Keep', CUT_MODES), P('cutThr', 'Cut-out edge', 0.05, 0.95, 0.5),
    P('learn', 'Moving: still things vanish after (s)', 1, 60, 20), P('relearn', 'Moving: learn empty background now', 0, 1, 0, { push: true, int: true }),
    P('soft', 'Soft edge', 0, 1, 0.3), P('grow', 'Shrink / grow the shape', -1, 1, 0), P('clean', 'Clean background colour off the edge', 0, 1, 0.6),
    OPT('back', 'Background', ['Transparent', 'Black', 'Colour', 'Blurred', 'Black & white', 'Original (dimmed)']), P('hue', 'Background hue', 0, 1, 0.33), P('sat', 'Background saturation', 0, 1, 1), P('bri', 'Background brightness', 0, 1, 1),
    P('blur', 'Background blur', 0, 1, 0.5), OPT('inv', 'Show', ['What was cut out', 'Only the background']),
  ],
  frag: `uniform sampler2D uPic, uMask, uBlur; uniform float uReady, uHasBlur;
void main(){
  if(uReady < 0.5){ fragColor = vec4(0); return; }   // the second it takes to load: rather nothing than the room
  vec2 e = vec2(textureSize(uMask, 0)); e = (0.8 + uP[4]*2.2 + abs(uP[5])*3.0)/e;
  float m = texture(uMask, vUv).r*2.0, w = 2.0;
  for(int i = 0; i < 12; i++){ float an = float(i)*2.39996, r = sqrt((float(i) + 0.5)/12.0); m += texture(uMask, vUv + vec2(cos(an), sin(an))*r*e).r; w += 1.0; }
  m /= w; float c = 0.5 - uP[5]*0.44, s = 0.06 + uP[4]*0.4;
  float a = smoothstep(max(c - s, 0.01), min(c + s, 0.99), m);
  vec4 src = texture(uPic, vUv); vec3 col = src.rgb;
  // at the edge the colour is taken from a little further inside, where no background is mixed in
  if(uP[6] > 0.0 && a > 0.0 && a < 0.995){ vec2 g = vec2(0); vec3 ins = vec3(0); float iw = 1e-4;
    for(int i = 0; i < 12; i++){ float an = float(i)*2.39996, r = sqrt((float(i) + 0.5)/12.0); vec2 q = vUv + vec2(cos(an), sin(an))*r*e*2.0; float k = smoothstep(0.7, 1.0, texture(uMask, q).r); ins += texture(uPic, q).rgb*k; iw += k; }
    col = mix(col, ins/iw, uP[6]*(1.0 - a)*min(iw, 1.0)); }
  if(uP[12] > 0.5) { a = 1.0 - a; col = src.rgb; }
  a *= src.a;
  int b = int(uP[7] + 0.5); vec4 bg = vec4(0);
  if(b == 1) bg = vec4(0, 0, 0, 1);
  else if(b == 2) bg = vec4(hsv2rgb(vec3(uP[8], uP[9], uP[10])), 1.0);
  else if(b == 3){ vec4 q = texture(uBlur, vUv); bg = uHasBlur > 0.5 ? vec4(q.rgb/max(q.a, 0.004)*uP[10], 1.0) : vec4(src.rgb, 1.0); }
  else if(b == 4) bg = vec4(vec3(luma(src.rgb))*uP[10], 1.0);
  else if(b == 5) bg = vec4(src.rgb*uP[10]*0.35, 1.0);
  fragColor = vec4(mix(bg.rgb, col, a), mix(bg.a, 1.0, a)); if(b == 0) fragColor = vec4(col*a, a); }`,
};
