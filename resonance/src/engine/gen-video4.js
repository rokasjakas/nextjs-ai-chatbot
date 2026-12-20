// Generators made from reference videos (batch 4): v45 star morph, v47 sand ripple disc, v48 wet rock,
// v49 square mandala, v50 pixel typography.
import { VLIB } from './gen-video.js';
import { Program, FULLSCREEN_VS } from './gl.js';
const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0, sec) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]), ...(typeof sec === 'string' ? { sec } : sec || {}) });
const F = (s) => VLIB + s;

export const VIDEO_GENERATORS_4 = [
  // ------------------------------------------------------------------ 45. Star morph (white grainy shapes on magenta)
  {
    id: 'v_starmorph', name: 'Star Morph (grainy white shapes on magenta)',
    params: [
      P('every', 'Change shape every N beats', 1, 16, 2, { int: true }), P('morph', 'Morph time', 0.05, 1, 0.35), P('size', 'Window size', 0.3, 1.6, 0.9),
      P('grain', 'Grain', 0, 1, 0.5), P('hue', 'Background colour', 0, 1, 0.92), P('sat', 'Background saturation', 0, 1, 0.88),
      P('spin', 'Spin', -1, 1, 0.05), P('tile', 'Tile neighbours', 0, 1, 1), P('wobble', 'Wobble with bass', 0, 1, 0.4),
    ],
    frag: F(`
// signed fields of the shapes (negative inside), cell coords p in -0.5..0.5
float sh(int k, vec2 p, float t){
  vec2 a = abs(p);
  if(k == 0){ float s = pow(pow(a.x, 0.42) + pow(a.y, 0.42), 1.0/0.42); return s - 0.42; }                 // thin 4-point star
  if(k == 1){ float s = pow(pow(a.x, 0.6) + pow(a.y, 0.6), 1.0/0.6); return s - 0.33; }                   // fat star
  if(k == 2){ return min(sdBox(p, vec2(0.38, 0.045)), sdBox(p, vec2(0.045, 0.38))) - 0.035 + 0.03*smoothstep(0.0, 0.3, 0.3 - max(a.x, a.y)); } // cross
  if(k == 3){ return 0.5 - fbm(p*5.0 + vec2(t*0.3, 0.0)) - 0.0; }                                         // noise blobs
  if(k == 4){ vec2 q = rot(0.785)*p; q.y = mod(q.y + 0.125, 0.25) - 0.125; return sdBox(q, vec2(0.12, 0.03)) - 0.035; } // diagonal capsules
  if(k == 5){ float n = abs(noise(p*6.0 + t*0.2) - 0.5); float d = min(abs(p.x - p.y), abs(p.x + p.y))*0.9; return min(n*0.35, d) - 0.035; } // veins
  if(k == 6){ return length(vec2(p.x*1.6, p.y)) - 0.25 + 0.12*sin(atan(p.y, p.x)*2.0)*sign(p.x*p.y); }    // twisted bow
  return min(length(p) - 0.12, 0.6 - length(p - vec2(0.5)));
}
void main(){
  vec2 uv = centered();
  float win = uP[2];
  vec3 bg = hsv(uP[4], uP[5], 0.93);
  vec2 q = uv/win;                       // window -0.5..0.5 in height units
  float inWin = step(abs(q.x), 0.5)*step(abs(q.y), 0.5);
  float beat = floor((uBeats + uTime*0.0)/max(1.0, uP[0]));
  float f = fract(uBeats/max(1.0, uP[0]));
  float m = smoothstep(0.0, uP[1], f);
  int k0 = int(mod(hash1(beat - 1.0)*8.0, 8.0)), k1 = int(mod(hash1(beat)*8.0, 8.0));
  vec2 p = rot(uTime*uP[6])*q;
  p *= 1.0 + 0.06*uBass*uP[8]*sin(uTime*3.0);
  // the shape repeats around (quarter arcs in the corners), centre cell only when "tile" is off
  vec2 c = p - floor(p + 0.5);
  float d0 = sh(k0, c, uTime), d1 = sh(k1, c, uTime);
  float d = mix(d0, d1, m);
  float centreOnly = step(length(floor(p + 0.5)), 0.1);
  d = mix(max(d, (1.0 - centreOnly)*1.0 - 0.5), d, uP[7]);
  float g = (grainN(gl_FragCoord.xy) - 0.5)*0.06*uP[3] + (noise(gl_FragCoord.xy*0.35) - 0.5)*0.03*uP[3];
  float ink = 1.0 - smoothstep(-0.004, 0.004, d + g);
  vec3 col = mix(bg, vec3(1.0), ink*inWin);
  col *= 1.0 - 0.04*uP[3]*grainN(gl_FragCoord.xy + 7.0);
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 47. Sand ripple disc (dotted rings in perspective)
  {
    id: 'v_sanddisc', name: 'Sand Ripple Disc (dotted rings, 3D)',
    params: [
      P('rings', 'Ripple rings', 1, 12, 4), P('amp', 'Ripple height', 0, 0.5, 0.12), P('speed', 'Ripple speed', 0, 3, 0.6),
      P('dots', 'Dot grid', 30, 200, 90), P('tilt', 'Camera height', 0.2, 1.2, 0.55), P('pulse', 'Brightness pulse (music)', 0, 2, 1),
      P('hue', 'Colour', 0, 1, 0.08), P('bright', 'Brightness', 0, 3, 1.1), P('spin', 'Spin', -1, 1, 0.03),
    ],
    frag: F(`
float H(vec2 xz){ float r = length(xz); float fall = smoothstep(1.0, 0.75, r);
  return uP[1]*(1.0 + uBass*uP[5]*0.8)*sin(r*uP[0]*6.2832 - uTime*uP[2]*3.0)*exp(-r*1.2)*fall; }
void main(){
  vec2 p = centered();
  vec3 ro = vec3(0.0, uP[4]*1.1 + 0.25, 1.45);
  vec3 ta = vec3(0.0, -0.05, 0.0);
  vec3 fw = normalize(ta - ro), rt = normalize(cross(fw, vec3(0.0, 1.0, 0.0))), up = cross(rt, fw);
  vec3 rd = normalize(fw*1.25 + rt*p.x + up*p.y);
  // march the ripple height field
  float t = (0.0 - ro.y)/rd.y; vec3 col = vec3(0.0);
  float tt = max(0.0, (uP[1]*1.5 - ro.y)/rd.y); bool hit = false; vec3 q;
  for(int i = 0; i < 64; i++){
    q = ro + rd*tt;
    float h = q.y - H(q.xz);
    if(h < 0.002){ hit = true; break; }
    tt += h*0.6;
    if(tt > 8.0) break;
  }
  if(hit && length(q.xz) < 1.05){
    vec2 xz = rot(uTime*uP[8])*q.xz;
    vec2 g = xz*uP[3]*0.5; vec2 f = fract(g) - 0.5;
    float px = tt*PX()*uP[3]*0.5/max(-rd.y, 0.2);
    float dotA = 1.0 - smoothstep(0.18, 0.18 + px*1.2 + 0.05, length(f));
    // light: the slopes facing the camera catch it
    float e = 0.01; vec3 n = normalize(vec3(H(q.xz - vec2(e, 0.0)) - H(q.xz + vec2(e, 0.0)), 2.0*e, H(q.xz - vec2(0.0, e)) - H(q.xz + vec2(0.0, e))));
    float li = 0.35 + 0.9*max(dot(n, normalize(vec3(0.0, 0.6, 1.0))), 0.0) + 3.0*max(H(q.xz), 0.0);
    float r = length(q.xz);
    float edge = smoothstep(1.05, 0.9, r);
    float lv = 0.5 + 0.8*uLevel*uP[5] + 0.6*kickE(4.0)*uP[5];
    col = hsv(uP[6], 0.45, 1.0)*dotA*li*edge*lv;
  }
  // warm floor glow under the disc
  col += hsv(uP[6], 0.5, 1.0)*0.05*exp(-length(p - vec2(0.0, -0.1))*2.5)*(0.5 + uLevel*uP[5]);
  col *= uP[7];
  fragColor = vec4(1.0 - exp(-col*1.3), 1.0); }`),
  },

  // ------------------------------------------------------------------ 48. Wet rock (dark glossy rock texture)
  {
    id: 'v_wetrock', name: 'Wet Rock (dark glossy texture)',
    params: [
      P('scale', 'Scale', 0.5, 6, 1.3), P('drift', 'Drift', 0, 1, 0.15), P('rough', 'Roughness', 0, 1, 0.6),
      P('gloss', 'Wet gloss', 0, 3, 1.2), P('light', 'Light sweep', 0, 2, 0.6), P('bright', 'Brightness', 0, 3, 1),
      P('hue', 'Tint', 0, 1, 0.6), P('tint', 'Tint amount', 0, 1, 0.1), P('kick', 'Glint on kick', 0, 2, 0.6),
    ],
    frag: F(`
float hgt(vec2 p){
  float h = fbm(p);
  h += 0.5*uP[2]*fbm(p*3.1 + 7.0);
  h -= 0.35*abs(noise(p*1.7 + 3.0) - 0.5);
  return h; }
void main(){
  vec2 p = centered()*uP[0] + vec2(uTime*uP[1]*0.3, uTime*uP[1]*0.1);
  float e = 0.004*uP[0];
  float hc = hgt(p);
  vec3 n = normalize(vec3(hgt(p - vec2(e, 0.0)) - hgt(p + vec2(e, 0.0)), hgt(p - vec2(0.0, e)) - hgt(p + vec2(0.0, e)), 2.0*e*4.0));
  float la = uTime*0.2*uP[4];
  vec3 L = normalize(vec3(cos(la), sin(la), 0.6));
  float dif = max(dot(n, L), 0.0);
  vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
  float sp = pow(max(dot(n, H), 0.0), 90.0)*0.5*uP[3]*(1.0 + kickE(6.0)*uP[8]*2.0);
  float cav = smoothstep(0.2, 0.75, hc);
  vec3 base = mix(vec3(0.05), hsv(uP[6], 0.5, 0.12), uP[7]);
  vec3 col = base*(0.2 + dif*1.1)*cav + vec3(0.9, 0.92, 1.0)*sp*cav;
  col *= uP[5]*(0.8 + 0.4*uLevel);
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 49. Square mandala (rotating squares in smoke)
  {
    id: 'v_sqmandala', name: 'Square Mandala (rotating squares, smoke)',
    params: [
      P('rings', 'Square rings', 2, 10, 6, { int: true }), P('spin', 'Rotation', 0, 2, 0.5), P('smoke', 'Smoke', 0, 2, 1),
      P('grow', 'Grow on beat', 0, 1, 0.4), P('edge', 'Edge glow', 0, 3, 1.2), P('hole', 'Centre hole', 0, 0.3, 0.06),
      P('size', 'Size', 0.3, 1.5, 0.9), P('bright', 'Brightness', 0, 3, 1), P('hue', 'Tint', 0, 1, 0.6),
    ],
    frag: F(`
void main(){
  vec2 p = centered()/uP[6];
  // smoke warps the frame
  vec2 w = vec2(fbm(p*2.0 + uTime*0.15), fbm(p*2.0 + 5.2 - uTime*0.12)) - 0.5;
  vec2 q = p + w*0.18*uP[2];
  float grow = 1.0 + 0.08*kickE(3.0)*uP[3];
  float n = uP[0];
  vec3 col = vec3(0.0);
  for(int i = 0; i < 10; i++){
    if(float(i) >= n) break;
    float fi = float(i), s = (0.12 + fi*0.11)*grow;
    float dir = mod(fi, 2.0) < 0.5 ? 1.0 : -1.0;
    vec2 r = rot(uTime*uP[1]*0.25*dir*(1.0 + fi*0.15) + fi*0.4)*q;
    float d = sdBox(r, vec2(s));
    float wdt = 0.012 + 0.02*hash1(fi);
    float band = exp(-abs(d)/wdt);
    // broken, textured edges: a noise mask along the square
    float tx = noise(r*14.0 + fi*3.0 + uTime*0.4);
    float inner = smoothstep(0.0, -0.05, d)*exp(-abs(d + 0.03)/0.05)*0.35;
    col += vec3(band*(0.4 + 0.9*tx) + inner*tx)*uP[4]*(1.0 - fi/(n + 2.0)*0.5);
  }
  float smk = fbm(q*3.0 - uTime*0.1)*exp(-length(p)*1.2)*0.35*uP[2];
  col += vec3(smk);
  col *= smoothstep(uP[5], uP[5] + 0.05, length(p));
  col *= 0.8 + 0.4*uLevel;
  col = mix(col, col*hsv(uP[8], 0.2, 1.0), 0.6);
  col *= uP[7];
  col = vign(col, 0.6);
  fragColor = vec4(1.0 - exp(-col*1.2), 1.0); }`),
  },
];

// ------------------------------------------------------------------ 50. Pixel typography (Tonotopia)
// Italic serif words drawn on a 2D canvas, then pixelated into blocks, dithered into halftone blobs and flipped
// between blue-on-white and white-on-blue panels with the beat.
const WORDS = ['Tonotopia', 'Resonance', 'Frequency', 'Signal', 'Noise', 'Pulse'];
const TYPO_FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uTxt; uniform vec2 uRes; uniform float uTime, uBlock, uDither, uInv, uHue, uBlob, uSplit;
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)))*43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float bayer(vec2 p){ vec2 q = mod(floor(p), 4.0); int i = int(q.x) + int(q.y)*4;
  int b[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5); return (float(b[i]) + 0.5)/16.0; }
vec3 hsv(float h, float s, float v){ vec3 k = clamp(abs(mod(h*6.0 + vec3(0,4,2), 6.0) - 3.0) - 1.0, 0.0, 1.0); return v*mix(vec3(1.0), k, s); }
void main(){
  vec2 fc = gl_FragCoord.xy;
  float B = max(1.0, uBlock);
  vec2 cell = (floor(fc/B) + 0.5)*B;
  float txt = texture(uTxt, cell/uRes).r;
  float sharp = texture(uTxt, vUv).r;
  float t = mix(sharp, txt, step(1.5, B));
  // drifting halftone blobs
  float blob = vn(fc/uRes.y*vec2(3.0, 4.0) + vec2(uTime*0.15, -uTime*0.1));
  blob = smoothstep(0.55, 0.85, blob)*uBlob;
  float dv = blob > bayer(fc/max(2.0, B*0.5)) ? 1.0 : 0.0;
  float ink = max(t, dv*uDither);
  // panels: a vertical split where the colours swap
  float inv = uInv;
  if(uSplit > 0.0 && vUv.x > uSplit) inv = 1.0 - inv;
  vec3 blue = hsv(uHue, 0.95, 0.85), white = vec3(0.97, 0.97, 1.0);
  vec3 bg = mix(white, blue, inv), fg = mix(blue, white, inv);
  o = vec4(mix(bg, fg, clamp(ink, 0.0, 1.0)), 1.0);
}`;
class PixelTypo {
  constructor(gl) {
    this.gl = gl; this.t = 0; this.seg = -1;
    this.cv = document.createElement('canvas'); this.g = this.cv.getContext('2d');
    this.tex = gl.createTexture();
    this.prog = new Program(gl, FULLSCREEN_VS, TYPO_FS, 'pixel-typo');
  }
  _layout(seg, w, h, word) {
    const r = (x) => { const v = Math.sin((seg * 7.13 + x) * 12.9898) * 43758.5453; return v - Math.floor(v); };
    const g = this.g;
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff'; g.textBaseline = 'middle';
    const n = 1 + Math.floor(r(1) * 4);
    for (let i = 0; i < n; i++) {
      const big = i === 0 && r(2) < 0.35;
      const fs = h * (big ? 0.45 + r(3) * 0.4 : 0.06 + r(4 + i) * 0.1);
      g.save();
      g.translate(w * (0.2 + r(10 + i) * 0.6), h * (0.2 + r(20 + i) * 0.6));
      g.rotate(-Math.PI / 2 * (r(30 + i) < 0.7 ? 1 : 0));
      g.font = `italic ${Math.round(fs)}px Georgia, 'Times New Roman', serif`;
      const txt = big ? word.slice(0, 1 + Math.floor(r(5) * 2)) : word;
      // the word split in two like the reference: "Tono" + smaller "topia"
      if (!big && r(40 + i) < 0.6) {
        const k = Math.ceil(txt.length * 0.45), a = txt.slice(0, k), b = txt.slice(k);
        g.fillText(a, 0, 0); const wa = g.measureText(a).width;
        g.font = `italic ${Math.round(fs * 0.55)}px Georgia, 'Times New Roman', serif`; g.fillText(b, wa * 0.92, -fs * 0.28);
      } else g.fillText(txt, -g.measureText(txt).width * (big ? 0.5 : 0), 0);
      g.restore();
    }
  }
  step(prm, a, dt, time, quad, target) {
    const gl = this.gl, w = target.w, h = target.h;
    this.t += dt;
    const every = Math.max(1, prm.every ?? 2), seg = Math.floor((a.clock || this.t * 2) / every);
    const cw = Math.max(64, Math.round(w / 2)), ch = Math.max(64, Math.round(h / 2));
    if (seg !== this.seg || this.cv.width !== cw || this.cv.height !== ch || this.word !== prm.word) {
      this.seg = seg; this.word = prm.word;
      if (this.cv.width !== cw || this.cv.height !== ch) { this.cv.width = cw; this.cv.height = ch; }
      this._layout(seg, cw, ch, WORDS[Math.round(prm.word ?? 0)] || WORDS[0]);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const fy = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.cv);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, fy);
      const r = (x) => { const v = Math.sin((seg * 3.7 + x) * 12.9898) * 43758.5453; return v - Math.floor(v); };
      this.look = { block: r(1) < (prm.pixel ?? 0.5) ? [4, 8, 16, 32][Math.floor(r(2) * 4)] : 1, inv: r(3) < 0.5 ? 1 : 0, split: r(4) < 0.3 ? 0.25 + r(5) * 0.5 : 0 };
    }
    const L = this.look, k = Math.exp(-(a.kickT ?? 9) / 0.15);
    target.bind(); gl.viewport(0, 0, w, h);
    this.prog.use().tex('uTxt', 0, this.tex).f2('uRes', w, h).f1('uTime', this.t)
      .f1('uBlock', L.block * (h / 1080) * (1 + k * (prm.kick ?? 0.5))).f1('uDither', prm.dither ?? 1).f1('uBlob', (prm.blobs ?? 0.7) * (0.6 + (a.bass || 0)))
      .f1('uInv', L.inv).f1('uSplit', L.split).f1('uHue', prm.hue ?? 0.64);
    quad.draw();
  }
  dispose() { this.prog.dispose(); this.gl.deleteTexture(this.tex); }
}
export const PIXEL_TYPO_GENERATOR = {
  id: 'v_pixeltypo', name: 'Pixel Typography (blue / white, Tonotopia)', particles: true,
  create: (gl) => new PixelTypo(gl),
  params: [
    OPT('word', 'Word', WORDS, 0), P('every', 'New layout every N beats', 1, 16, 2, { int: true }), P('pixel', 'Pixelated layouts (share)', 0, 1, 0.5),
    P('blobs', 'Halftone blobs', 0, 2, 0.7), P('dither', 'Dither', 0, 1, 1), P('kick', 'Bigger pixels on kick', 0, 2, 0.5), P('hue', 'Colour', 0, 1, 0.64),
  ],
};
