// Renderer: layers -> effects -> blend composite -> mapping slices -> canvas + NDI readback.
import { Program, FBO, createQuad, createTexture, FULLSCREEN_VS, deferCompile, pending } from './gl.js';
import { perfEvent, pBegin, pEnd } from './perf.js';
import { PRELUDE, GENERATOR_MAP, genHSB, genHSBList } from './generators.js';
import { FX_PRELUDE } from './effects.js';
import { lookActive, lookProgram, lookUniforms } from './look.js';
import { SPECTRUM_BINS } from './audio.js';
import { bandAudio } from './soundband.js';
import { parseShaderParams } from './layers.js';
import { fitAreas, MAX_AREAS } from './slice-fit.js';
import { buildSliceMesh, polyUniform, MAX_POLY, sliceSize, groupOf, sliceUnits } from './mapping.js';
import { TestCard, sliceTint } from './test-card.js';
import { Swarm } from './particles.js';
import { DigitalFace } from './dface.js';
import { FaceShatter } from './face.js';
import { FoamBox, FOAM_GENERATOR } from './foam.js';
import { HumanBody } from './body3d.js';
import { HandOfLight } from './hand.js';
import { FrameRing, CanvasLayer } from './frames.js';
import { LiquidInk } from './fluid.js';

const COPY_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 fragColor; uniform sampler2D uTex; uniform float uFlip;
void main(){ vec2 uv = vUv; if(uFlip>0.5) uv.y = 1.0-uv.y; fragColor = vec4(texture(uTex, uv).rgb, 1.0); }`;

// preview -> live transition: crossfade of the two compositions
const XFADE_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 fragColor; uniform sampler2D uA, uB; uniform float uT;
void main(){ fragColor = vec4(mix(texture(uA, vUv).rgb, texture(uB, vUv).rgb, uT), 1.0); }`;

const MEDIA_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 fragColor;
uniform sampler2D uTex; uniform float uFit, uMediaAspect, uCompAspect, uFlip;
void main(){ vec2 uv = vUv; float r = uMediaAspect/uCompAspect;
  if(uFit < 0.5){ if(r>1.0) uv.x = (uv.x-0.5)/r+0.5; else uv.y = (uv.y-0.5)*r+0.5; }
  else if(uFit < 1.5){ if(r>1.0) uv.y = (uv.y-0.5)*r+0.5; else uv.x = (uv.x-0.5)/r+0.5; }
  if(uFlip>0.5) uv.y = 1.0-uv.y;
  if(uv.x<0.0||uv.x>1.0||uv.y<0.0||uv.y>1.0){ fragColor = vec4(0); return; }
  fragColor = texture(uTex, uv); }`;

// a patch node inside slices (straight alpha, nothing outside of them)
const PLACE_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 fragColor;
uniform sampler2D uTex; uniform int uN, uGroup, uFill; uniform vec4 uArea[64], uAll; uniform vec2 uPx; uniform float uAsp, uPic;
void main(){
  int hit = -1;
  for(int i = 0; i < 64; i++){ if(i >= uN) break; vec4 r = uArea[i];
    if(all(greaterThanEqual(vUv, r.xy)) && all(lessThan(vUv, r.zw))){ hit = i; break; }
    if(hit < 0 && all(greaterThanEqual(vUv, r.xy - uPx)) && all(lessThan(vUv, r.zw + uPx))) hit = i; }
  if(hit < 0){ fragColor = vec4(0); return; }
  vec4 r = uGroup > 0 ? uAll : uArea[hit];
  vec2 q = clamp((vUv - r.xy)/(r.zw - r.xy), 0.0, 1.0) - 0.5; float asp = uAsp*(r.z - r.x)/(r.w - r.y);
  vec2 e = uFill == 2 ? vec2(1) : ((uPic < asp) != (uFill == 1) ? vec2(uPic/asp, 1.0) : vec2(1.0, asp/uPic));
  q = q/e + 0.5;
  fragColor = any(lessThan(q, vec2(0))) || any(greaterThan(q, vec2(1))) ? vec4(0) : texture(uTex, q); }`;
const COMPOSITE_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 fragColor;
uniform sampler2D uBase, uLayer; uniform float uOpacity, uAspect, uLAsp, uPremul, uKey, uTrans; uniform int uMode, uTMode; uniform vec4 uXf;
uniform int uAreaN, uGroup, uFill; uniform vec4 uArea[64], uAreaAll; uniform vec2 uPx;   // a node inside slices: their rectangles
float luma(vec3 c){ return dot(c, vec3(0.299,0.587,0.114)); }
vec3 blend(vec3 b, vec3 s, int m){
  if(m==1) return b+s;
  if(m==2) return 1.0-(1.0-b)*(1.0-s);
  if(m==3) return b*s;
  if(m==4) return mix(2.0*b*s, 1.0-2.0*(1.0-b)*(1.0-s), step(0.5,b));
  if(m==5) return abs(b-s);
  if(m==6) return max(b,s);
  if(m==7) return min(b,s);
  if(m==8) return max(b-s,0.0);
  if(m==9) return b+s-2.0*b*s;
  if(m==10) return min(b/(1.0-s+1e-3),1.0);
  return s; }
void main(){
  vec4 base = texture(uBase, vUv);
  vec2 q = vUv; float asp = uAspect;
  if(uAreaN > 0){
    int hit = -1;   // the slice this pixel is in (half a pixel over the edge counts too, so no dark line is left there)
    for(int i = 0; i < 64; i++){ if(i >= uAreaN) break; vec4 r = uArea[i];
      if(all(greaterThanEqual(vUv, r.xy)) && all(lessThan(vUv, r.zw))){ hit = i; break; }
      if(hit < 0 && all(greaterThanEqual(vUv, r.xy - uPx)) && all(lessThan(vUv, r.zw + uPx))) hit = i; }
    if(hit < 0){ fragColor = base; return; }
    vec4 r = uGroup > 0 ? uAreaAll : uArea[hit];
    q = clamp((vUv - r.xy)/(r.zw - r.xy), 0.0, 1.0); asp = uAspect*(r.z - r.x)/(r.w - r.y); }
  vec2 c = (q-0.5)*vec2(asp,1.0) - vec2(uXf.x*asp*0.5, uXf.y*0.5);
  float a = -uXf.w*3.14159265; c = mat2(cos(a),-sin(a),sin(a),cos(a))*c / uXf.z;
  vec2 ext = uLAsp <= 0.0 || uFill == 2 ? vec2(asp,1.0) : ((uLAsp < asp) != (uFill == 1) ? vec2(uLAsp,1.0) : vec2(asp, asp/uLAsp));
  vec2 luv = c/ext+0.5;
  vec4 s = (luv.x<0.0||luv.x>1.0||luv.y<0.0||luv.y>1.0) ? vec4(0) : texture(uLayer, luv);
  if(uPremul > 0.5) s.rgb /= max(s.a, 1e-4);
  // black = transparent: the brightest channel is the coverage (a dark pixel lets what is below through,
  // a bright one covers it) - the same picture over black, see-through everywhere else
  if(uKey > 0.5){ float k = max(max(s.r, s.g), s.b); if(k < s.a){ s.rgb /= max(k, 1e-4); s.a = k; } }
  // layer transition (uTrans = 1 + progress): old picture -> both blended with the chosen mode -> new picture alone
  if(uTrans > 0.5){
    float e = uTrans - 1.0, al = s.a*uOpacity; vec3 A = base.rgb, B = uMode == 11 ? vec3(0) : clamp(blend(vec3(0), s.rgb, uMode), 0.0, 1.0)*al;
    vec3 M = clamp(mix(A, blend(A, s.rgb, uTMode), al), 0.0, 1.0);
    fragColor = vec4(uTMode == 0 ? mix(A, B, e) : e < 0.5 ? mix(A, M, e*2.0) : mix(M, B, e*2.0 - 1.0), max(base.a, al)); return; }
  if(uMode==11){ fragColor = vec4(base.rgb*mix(1.0, luma(s.rgb)*s.a, uOpacity), base.a); return; }
  float al = s.a*uOpacity;
  fragColor = vec4(clamp(mix(base.rgb, blend(base.rgb, s.rgb, uMode), al),0.0,1.0), max(base.a, al)); }`;

// soft polygon mask (uPoly: points, y up; uPolyN of them): 1 inside, 0 outside, uPolyFeather wide soft edge
// inside; uPolyInv flips it. uAspect makes the soft edge the same width across and down.
const POLY_GLSL = `
float polyMask(vec2 p){
  bool inside = false; float d = 1e9;
  vec2 q = vec2(p.x*uAspect, p.y);
  for(int i = 0; i < 32; i++){
    if(i >= uPolyN) break;
    int j = i == 0 ? uPolyN - 1 : i - 1;
    vec2 a = uPoly[i], b = uPoly[j];
    if((a.y > p.y) != (b.y > p.y) && p.x < (b.x - a.x)*(p.y - a.y)/(b.y - a.y) + a.x) inside = !inside;
    vec2 A = vec2(a.x*uAspect, a.y), B = vec2(b.x*uAspect, b.y), e = B - A;
    float h = clamp(dot(q - A, e)/max(dot(e, e), 1e-9), 0.0, 1.0);
    d = min(d, length(q - A - e*h));
  }
  float k = inside ? (uPolyFeather > 0.0 ? smoothstep(0.0, uPolyFeather, d) : 1.0) : 0.0;
  return uPolyInv > 0.5 ? 1.0 - k : k;
}`;
const MASK_FS = `#version 300 es
precision highp float; out vec4 fragColor;
uniform vec2 uRes; uniform vec2 uPoly[32]; uniform int uPolyN; uniform float uPolyInv, uPolyFeather, uAspect;
${POLY_GLSL}
void main(){ float k = polyMask(gl_FragCoord.xy/uRes); fragColor = vec4(vec3(1.0 - k), 1.0); }`; // multiplied onto the output

const MAP_VS = `#version 300 es
in vec2 aPos; in vec2 aUv; in vec2 aSt; out vec2 vUv; out vec2 vSt;
void main(){ vUv = aUv; vSt = aSt; gl_Position = vec4(aPos,0.0,1.0); }`;
const MAP_FS = `#version 300 es
precision highp float; in vec2 vUv; in vec2 vSt; out vec4 fragColor;
uniform sampler2D uTex; uniform vec4 uFeather; uniform float uGamma, uBright, uContrast; uniform vec3 uRGB;
uniform vec2 uPoly[32]; uniform int uPolyN; uniform float uPolyInv, uPolyFeather, uAspect, uCard;
float edge(float x, float w){ return w <= 0.0 ? 1.0 : clamp(x/w, 0.0, 1.0); }
${POLY_GLSL}
void main(){
  float f = edge(vSt.x,uFeather.x)*edge(1.0-vSt.x,uFeather.y)*edge(1.0-vSt.y,uFeather.w)*edge(vSt.y,uFeather.z);
  f = pow(f*f*(3.0-2.0*f), uGamma*0.5);
  if(uPolyN >= 3) f *= polyMask(vUv);
  vec3 c = texture(uTex, uCard > 0.5 ? vec2(vSt.x, 1.0 - vSt.y) : vUv).rgb;
  c = max((c - 0.5)*uContrast + 0.5, 0.0) * uRGB * uBright * f;
  float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233)))*43758.5453) - 0.5;
  fragColor = vec4(max(c + n/255.0, 0.0), 1.0); }`; // dither: 8-bit output without banding

// bump button: held = 100 %, released = fade out over bumpRelease seconds.
// With audio react on (B.bumpAudio = 'beat' | 'bass' | 'mid' | 'high' | 'level') the music presses it too:
// 'beat' fires a full hit on every detected beat, the bands push it up as loud as they are.
const srcLevel = (m, src) => (src.startsWith('p_') ? m.parts?.[src.slice(2)] || 0 : Math.min(1, Math.max(0, (m[src] || 0) * 1.25)));
function fxAudioLevel(fx, m, dt) {
  const src = fx.audio;
  let lvl = Math.max(0, fx.audioLevel - dt / Math.max(0.03, fx.audioRel));
  if (src === 'beat') { if (m.kick) lvl = 1; }
  else lvl = Math.max(lvl, srcLevel(m, src));
  fx.audioLevel = lvl;
  return lvl;
}
function stepBump(B, m, dt) {
  const rel = B.bumpRelease;
  const decay = (v, r) => (r > 0.001 ? Math.max(0, v - dt / r) : 0);
  if (B.bumpHeld) { B.bumpLevel = 1; return; }
  const src = B.bumpAudio;
  if (!src) { B.bumpLevel = decay(B.bumpLevel, rel); return; }
  let lvl = decay(B.bumpLevel, Math.max(rel, src === 'beat' ? 0.12 : 0.05));
  if (src === 'beat') {
    if (m.kick) lvl = 1;                                    // m.kick: a beat was detected this frame
  } else {
    lvl = Math.max(lvl, srcLevel(m, src));
  }
  B.bumpLevel = lvl;
}

// a readable name for the performance log: "Layer 2 › Node 1 (Fire Engine…)"
function chanLabel(D, L) {
  const c = L.clip;
  if (L._plC === c && L._plN === L.name && L._plD === D.name) return L._pl;
  const what = c.type === 'generator' ? (GENERATOR_MAP[c.genId]?.name || c.genId) : c.type === 'patch' ? 'nodes' : c.type;
  L._plC = c; L._plN = L.name; L._plD = D.name;
  return (L._pl = `${D.name} › ${L.name} (${String(what).split(' (')[0]})`);
}
function disposeCustom(h) { if (h.custom) { for (const k in h.custom) h.custom[k].dispose?.(); h.custom = null; } }

export class Renderer {
  constructor(canvas, app) {
    this.canvas = canvas;
    this.app = app;
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: false, premultipliedAlpha: false });
    if (!gl) throw new Error('WebGL2 not supported');
    this.gl = gl;
    // composite buffers are half-float when possible: layer fades / blends stay smooth (no 8-bit banding)
    this.hq = gl.getExtension('EXT_color_buffer_float') ? 'rgba16f' : 'rgba8';
    this.quad = createQuad(gl);
    this.programs = new Map();
    this.layerState = new Map();
    this.media = new Map(); // layer uid -> media runtime
    this.ndiFrames = new Map(); // layer uid -> latest NDI frame
    this.meshes = new Map();
    this.meshVersion = -1;

    this.copyP = new Program(gl, FULLSCREEN_VS, COPY_FS, 'copy');
    this.mediaP = new Program(gl, FULLSCREEN_VS, MEDIA_FS, 'media');
    this.compP = new Program(gl, FULLSCREEN_VS, COMPOSITE_FS, 'composite');
    this.mapP = new Program(gl, MAP_VS, MAP_FS, 'map');
    this.maskP = new Program(gl, FULLSCREEN_VS, MASK_FS, 'mask');
    this.xfadeP = new Program(gl, FULLSCREEN_VS, XFADE_FS, 'xfade');
    this.pvQ = 0.5; this.pvFps = 30; // preview pixel size (of the composition) and frame rate (0 = every frame)
    this.setHist = new WeakMap(); // global effects array -> its feedback history (live and preview sets each have one)

    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.specTex = createTexture(gl, SPECTRUM_BINS, 1, { format: 'r8' });
    this.waveTex = createTexture(gl, SPECTRUM_BINS, 1, { format: 'r8' });
    this.blackTex = createTexture(gl, 1, 1);

    this.w = 0; this.h = 0;
    this.scale = 1; // internal render scale for layers / nodes (composite + mapping + output stay at full res)
    this.sw = 0; this.sh = 0;
    this.setSize(1920, 1080);

    // which GPU are we on? (software / integrated fallback is the #1 cause of lag)
    this.gpu = 'unknown';
    try {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      this.gpu = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    } catch (_) {}
    this.gpuSoftware = /swiftshader|llvmpipe|basic render|software/i.test(this.gpu);
    this.gpuIntegrated = /intel|uhd|iris|radeon\(tm\) graphics|vega \d+ graphics/i.test(this.gpu) && !/arc a\d/i.test(this.gpu);

    // NDI readback state
    this.ndi = { enabled: false, w: 1920, h: 1080, fps: 30, fbo: null, pbo: null, fence: null, busy: false, last: 0, buf: null, sent: 0 };

    const native = window.resonanceNative;
    if (native) native.ndi.onFrame((f) => this.ndiFrames.set(f.id, { ...f, fresh: true }));
  }

  // composition size (layers, effects, mapping input). The output (after mapping: the canvas, the output window)
  // can have its own size per screen (screen.res), whatever the composition has: syncOutputs().
  setSize(w, h) {
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    const gl = this.gl;
    if (!this.accA) {
      this.accA = new FBO(gl, w, h, this.hq); this.accB = new FBO(gl, w, h, this.hq);
      this.accC = new FBO(gl, w, h, this.hq); this.accD = new FBO(gl, w, h, this.hq); this.xf = new FBO(gl, w, h, this.hq);
    }
    else { for (const f of [this.accA, this.accB, this.accC, this.accD, this.xf]) f.resize(w, h); }
    this.syncOutputs();
    this.resizeWork();
  }
  // the screens' pictures share the canvas, side by side (a gap between them): one stream serves every output window,
  // each shows its own part. One screen = the whole canvas.
  syncOutputs(mp = this.app.project?.mapping) {
    if (!mp) return;
    const gl = this.gl, max = this._maxSide ||= Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), 16384);
    const size = (sc) => sc.res;
    const key = mp.screens.map((sc) => sc.id + ':' + size(sc).w + 'x' + size(sc).h).join('|');
    if (key === this._outKey) return;
    this._outKey = key; this.outs ||= new Map();
    const many = mp.screens.length > 1, even = (v) => (many ? v + (v & 1) : v), wrap = Math.min(max, Math.max(8192, ...mp.screens.map((sc) => size(sc).w)));
    let x = 0, y = 0, row = 0, W = 0, H = 0; const live = new Set();
    for (const sc of mp.screens) {
      const { w, h } = size(sc);
      if (x && x + w > wrap) { x = 0; y += row + 8; row = 0; }
      let o = this.outs.get(sc.id); if (!o) { o = { fbo: new FBO(gl, w, h, 'rgba8') }; this.outs.set(sc.id, o); }
      o.fbo.resize(w, h); live.add(sc.id);
      o.over = y + h > max;   // does not fit on the graphics card any more: stays black
      if (o.over) { o.x = o.y = 0; o.w = w; o.h = h; continue; }
      Object.assign(o, { x, y, w, h }); x += even(w) + 8; row = Math.max(row, even(h)); W = Math.max(W, x - 8); H = Math.max(H, y + row);
    }
    for (const [id, o] of this.outs) if (!live.has(id)) { o.fbo.dispose(); this.outs.delete(id); }
    // the canvas shows the output; it is also the scratch area for the previews
    if (this.canvas.width !== W) this.canvas.width = W;
    if (this.canvas.height !== H) this.canvas.height = H;
    this.app.onOutputs?.();
  }
  // where a screen is on the canvas, in pixels from its top left corner
  crop(id) { const o = this.outs?.get(id); return o && !o.over ? { x: o.x, y: o.y, w: o.w, h: o.h, W: this.canvas.width, H: this.canvas.height } : null; }
  get cw() { return this.canvas.width; }
  get ch() { return this.canvas.height; }

  // scale 0.25..1 of the composition size for every layer / node buffer
  setScale(s) {
    s = Math.max(0.25, Math.min(2, s)); // > 1 = supersampling: smooth, anti-aliased edges in every generator
    if (Math.abs(s - this.scale) < 0.001) return;
    this.scale = s;
    this.resizeWork();
  }

  resizeWork() {
    const w = Math.max(16, Math.round(this.w * this.scale)), h = Math.max(16, Math.round(this.h * this.scale));
    if (w === this.sw && h === this.sh) return;
    this.sw = w; this.sh = h;
    for (const st of this.layerState.values()) {
      st.a.resize(w, h); st.b.resize(w, h);
      for (const f of st.hist.values()) f.resize?.(w, h);
      if (st.nodes) for (const ns of st.nodes.values()) { ns.fbo.resize(w, h); ns.hist?.resize(w, h); }
    }
  }

  // ------------------------------------------------------ program cache
  getProgram(key, fsBuilder) {
    let p = this.programs.get(key);
    if (p) return p.ready() ? p : null; // still compiling in the background -> skip this frame
    p = new Program(this.gl, FULLSCREEN_VS, fsBuilder(), key, true);
    this.programs.set(key, p);
    return p.ready() ? p : null;
  }
  // "Graphic" choices of reacts-to lists: the shader gets 6 + slot in that uP, uGB[slot] = the range's level
  gfxSubst(defs, getParam, uP) {
    const gb = this._gb || (this._gb = new Float32Array(4)); gb.fill(0); let k = 0;
    for (let i = 0; i < defs.length && i < 24; i++) {
      const d = defs[i]; if (!d.options) continue;
      const g = d._gfx ?? (d._gfx = d.options.find(([, l]) => /^Graphic/.test(l))?.[0] ?? -1);
      if (g < 0) continue;
      const prm = getParam(d.key);
      if (!prm?.band || Math.round(uP[i]) !== g || k >= 4) continue;
      gb[k] = this.app.audio.bandLevel(prm.band.lo, prm.band.hi, prm.band.part); uP[i] = 6 + k; k++;
    }
    return gb;
  }
  // the same for simulations (JS): prm[key + '_gfx'] = the level
  gfxPrm(defs, getParam, prm) {
    for (const d of defs) {
      if (!d.options) continue;
      const g = d._gfx ?? (d._gfx = d.options.find(([, l]) => /^Graphic/.test(l))?.[0] ?? -1);
      const q = g >= 0 ? getParam(d.key) : null;
      if (q?.band && Math.round(prm[d.key]) === g) prm[d.key + '_gfx'] = this.app.audio.bandLevel(q.band.lo, q.band.hi, q.band.part);
    }
  }
  genProgram(genId) { return this.getProgram('gen:' + genId, () => PRELUDE + GENERATOR_MAP[genId].frag); }
  fxProgram(def) { return this.getProgram('fx:' + def.id, () => FX_PRELUDE + def.frag); }
  shaderProgram(code) {
    const defs = parseShaderParams(code);
    const key = 'glsl:' + hashString(code);
    return this.getProgram(key, () => {
      const lines = code.split('\n').filter((l) => !/^\s*#version/.test(l));
      const defines = defs.map((d, i) => `#define ${d.key} uP[${i}]`).join('\n');
      return PRELUDE + defines + '\n#line 1\n' + lines.join('\n');
    });
  }
  // compile check for the editor; returns error string or null
  tryCompileShader(code) {
    try { this.shaderProgram(code); return null; } catch (e) { return e.message; }
  }

  layerStateFor(layer) {
    let st = this.layerState.get(layer.uid);
    if (!st) {
      st = { a: new FBO(this.gl, this.sw, this.sh), b: new FBO(this.gl, this.sw, this.sh), hist: new Map(), tex: null };
      this.layerState.set(layer.uid, st);
    }
    st.a.resize(this.sw, this.sh); st.b.resize(this.sw, this.sh); // the layer's pixel size can differ per layer
    return st;
  }

  releaseLayer(uid) {
    const st = this.layerState.get(uid);
    if (st) {
      st.a.dispose(); st.b.dispose();
      for (const f of st.hist.values()) f.dispose();
      if (st.nodes) for (const ns of st.nodes.values()) { ns.fbo.dispose(); ns.pic?.dispose(); ns.hist?.dispose(); ns.ring?.dispose(); ns.stage?.dispose(); ns.ovl?.dispose(); ns.foam?.dispose(); ns.swarm?.dispose(); ns.face?.dispose(); ns.dface?.dispose(); ns.fluid?.dispose(); ns.body?.dispose(); ns.hand?.dispose(); disposeCustom(ns); this.stopCamera(ns); }
      if (st.tex) this.gl.deleteTexture(st.tex);
      if (st.swarm) st.swarm.dispose();
      if (st.face) st.face.dispose();
      if (st.dface) st.dface.dispose();
      if (st.foam) st.foam.dispose();
      if (st.fluid) st.fluid.dispose();
      if (st.body) st.body.dispose();
      if (st.hand) st.hand.dispose();
      disposeCustom(st);
      this.layerState.delete(uid);
    }
    this.teardownMedia(uid);
  }

  // ---------------------------------------------------------- media
  teardownMedia(uid) {
    const m = this.media.get(uid);
    if (!m) return;
    if (m.el && m.el.pause) { m.el.pause(); m.el.removeAttribute('src'); m.el.load?.(); }
    if (m.stream) m.stream.getTracks().forEach((t) => t.stop());
    if (m.ndi && window.resonanceNative) window.resonanceNative.ndi.receiveStop(uid);
    this.ndiFrames.delete(uid);
    this.media.delete(uid);
  }

  ensureMedia(layer) {
    const key = layer.version;
    const cur = this.media.get(layer.uid);
    if (cur && cur.key === key) return cur;
    this.teardownMedia(layer.uid);
    const c = layer.clip;
    const m = { key, type: c.type, ready: false, aspect: 16 / 9 };
    this.media.set(layer.uid, m);
    const src = c.path ? fileUrl(c.path) : c.url;
    if (c.type === 'video' && src) {
      const v = document.createElement('video');
      v.muted = true; v.loop = true; v.playsInline = true; v.crossOrigin = 'anonymous';
      v.src = src;
      v.addEventListener('loadeddata', () => { m.ready = true; m.aspect = v.videoWidth / v.videoHeight; });
      v.addEventListener('error', () => { layer.error = 'Cannot load video'; });
      v.play().catch(() => {});
      m.el = v;
    } else if (c.type === 'image' && src) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => { m.ready = true; m.aspect = img.naturalWidth / img.naturalHeight; m.dirty = true; };
      img.onerror = () => { layer.error = 'Cannot load image'; };
      img.src = src;
      m.el = img; m.static = true;
    } else if (c.type === 'camera') {
      navigator.mediaDevices.getUserMedia({ video: { deviceId: c.deviceId ? { exact: c.deviceId } : undefined, width: { ideal: 1920 }, height: { ideal: 1080 } } })
        .then((stream) => {
          if (this.media.get(layer.uid) !== m) { stream.getTracks().forEach((t) => t.stop()); return; }
          const v = document.createElement('video');
          v.muted = true; v.playsInline = true; v.srcObject = stream;
          v.addEventListener('loadeddata', () => { m.ready = true; m.aspect = v.videoWidth / v.videoHeight; });
          v.play().catch(() => {});
          m.el = v; m.stream = stream;
        })
        .catch((e) => { layer.error = 'Camera: ' + e.message; });
    } else if (c.type === 'ndi') {
      if (window.resonanceNative && c.ndiSource) {
        m.ndi = true;
        window.resonanceNative.ndi.receiveStart(layer.uid, c.ndiSource).catch((e) => { layer.error = 'NDI: ' + e.message; });
      } else {
        layer.error = window.resonanceNative ? 'Select an NDI source' : 'NDI input requires the desktop app';
      }
    }
    return m;
  }

  uploadMedia(layer, st, m) {
    const gl = this.gl;
    if (!st.tex) st.tex = createTexture(gl, 2, 2);
    gl.bindTexture(gl.TEXTURE_2D, st.tex);
    if (m.ndi) {
      const f = this.ndiFrames.get(layer.uid);
      if (!f) return false;
      if (f.fresh) {
        gl.pixelStorei(gl.UNPACK_ROW_LENGTH, f.stride ? f.stride / 4 : 0);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, f.w, f.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(f.data.buffer || f.data, f.data.byteOffset || 0, (f.stride || f.w * 4) * f.h));
        gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
        f.fresh = false;
        m.aspect = f.w / f.h;
      }
      m.flip = true;
      return true;
    }
    if (!m.ready || !m.el) return false;
    if (m.static && !m.dirty) return true;
    if (m.el.readyState !== undefined && m.el.readyState < 2) return false;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, m.el);
    m.dirty = false;
    m.flip = true; // DOM sources are top-down
    return true;
  }

  // ----------------------------------------------------- frame render
  setAudioUniforms(p, a) {
    p.f1('uBass', a.bass).f1('uMid', a.mid).f1('uHigh', a.high).f1('uLevel', a.level).f1('uBeat', a.beat).f1('uPhase', a.phase);
    p.f1('uKick', a.kickT ?? 9).f1('uKickN', (a.kickN || 0) % 4096).f1('uBeats', (a.clock || 0) % 4096).f1('uEnergy', a.energy || 0).f1('uTone', a.tone || 0).f1('uDrop', a.drop || 0);
  }

  render(state, a, m, dt, now) {
    const gl = this.gl;
    const { layers, master } = state;
    this.syncOutputs(state.mapping);
    gl.disable(gl.BLEND);
    this._dt = dt;

    gl.bindTexture(gl.TEXTURE_2D, this.specTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SPECTRUM_BINS, 1, gl.RED, gl.UNSIGNED_BYTE, this.app.audio.spectrum);
    gl.bindTexture(gl.TEXTURE_2D, this.waveTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SPECTRUM_BINS, 1, gl.RED, gl.UNSIGNED_BYTE, this.app.audio.wave);

    // Preview mode: the show on the output is state.pvLive (the live set); the layers being edited
    // (state.layers) only show in the preview window until they are taken live (state.pvMix fades them in)
    const pv = state.pvLive;
    this._rendered = new Set();
    let main;
    if (pv) {
      const live = this.composeSet(pv.layers, pv.masterEffects || [], master, this.accA, this.accB, a, m, dt, now, state);
      // the preview costs less: lower pixel size (pvQ) and frame rate (pvFps), and it waits while nobody
      // sees it. Taking it live switches it to full size and every frame.
      const t = state.pvMix || 0, taking = t > 0.0005;
      const visible = !!this.pvView;
      this._pvAcc = (this._pvAcc || 0) + dt;
      const fps = taking ? 0 : (this.pvFps || 0);
      const draw = taking || !this._pvLast || (visible && (!fps || this._pvAcc >= 1 / fps - 0.002));
      if (draw) {
        const q = taking ? 1 : Math.max(0.2, Math.min(1, this.pvQ || 1));
        const W = Math.max(16, Math.round(this.w * q)), H = Math.max(16, Math.round(this.h * q));
        this.accC.resize(W, H); this.accD.resize(W, H);
        const s0 = this.scale, sw0 = this.sw, sh0 = this.sh;
        this.scale = s0 * q; this.sw = Math.max(16, Math.round(sw0 * q)); this.sh = Math.max(16, Math.round(sh0 * q));
        try { this._pvLast = this.composeSet(layers, state.masterEffects || [], master, this.accC, this.accD, a, m, Math.min(this._pvAcc, 0.1), now, state); }
        finally { this.scale = s0; this.sw = sw0; this.sh = sh0; }
        this._pvAcc = 0;
      } else if (!visible) this._pvAcc = 0; // hidden: the preview pauses
      const edit = this._pvLast;
      this.pvTex = edit.tex;
      if (taking) {
        this.xf.bind();
        this.xfadeP.use().tex('uA', 0, live.tex).tex('uB', 1, edit.tex).f1('uT', Math.min(1, t));
        this.quad.draw();
        main = this.xf;
      } else main = live;
    } else {
      main = this.composeSet(layers, state.masterEffects || [], master, this.accA, this.accB, a, m, dt, now, state);
      this.pvTex = null; this._pvLast = null; this._pvAcc = 0;
    }
    const acc = main;
    // preview window (2D canvas): the set being edited, or the live picture when nothing is in preview
    // copying the GL picture into the 2D preview makes the page wait for the graphics card to finish the frame,
    // so it runs at a lower rate: 30 fps in preview mode, 20 fps while it only repeats the output
    this._pvViewAcc = (this._pvViewAcc || 0) + dt;
    if (this.pvView && this._pvViewAcc >= 1 / (pv ? 30 : 20) - 0.004) {
      this._pvViewAcc = 0;
      const k = pBegin('preview window (waits for the GPU)');
      const v = this.pvView;
      const pw = Math.min(this.cw, v.w), ph = Math.min(this.ch, v.h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, pw, ph);
      this.copyP.use().tex('uTex', 0, this.pvTex || main.tex).f1('uFlip', 0);
      this.quad.draw();
      v.draw(this.canvas, this.ch - ph, pw, ph);
      pEnd(k);
    }
    const dk = pBegin('layer list previews');
    this.drawDeckViews(state, a, m, dt, now);
    pEnd(dk);
    this.compTex = acc.tex;
    // mapping editor: grab the raw composition through the canvas before the final output is drawn on it
    if (this.compPreview) {
      const k = pBegin('mapping preview');
      const cp = this.compPreview;
      const pw = Math.min(this.cw, cp.w), ph = Math.min(this.ch, cp.h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, pw, ph);
      this.copyP.use().tex('uTex', 0, acc.tex).f1('uFlip', 0);
      this.quad.draw();
      cp.draw(this.canvas, this.ch - ph, pw, ph);
      pEnd(k);
    }

    // output monitor on COMPOSITION / INPUT: the mix before the mapping, drawn into a picture of its own. The canvas
    // itself always ends with the finished output, because the output window shows it.
    this._monAcc = (this._monAcc || 0) + dt;
    if (this.monView && this._monAcc >= 1 / 30 - 0.004) {
      this._monAcc = 0;
      const k = pBegin('output monitor (waits for the GPU)'), v = this.monView, pw = Math.min(this.cw, v.w), ph = Math.min(this.ch, v.h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, pw, ph);
      this.copyP.use().tex('uTex', 0, acc.tex).f1('uFlip', 0);
      this.quad.draw();
      v.draw(this.canvas, this.ch - ph, pw, ph);
      pEnd(k);
    }

    // 4. mapping
    const mk0 = pBegin('output mapping');
    // (nothing is mapped while the monitor shows the mix and no output window or NDI takes the output: less work for the GPU)
    if (!this.monDirect || this.ndi.enabled) this.mapOutputs(state, acc, a, m, now);

    // 5. present: every screen on its part of the canvas
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (this.monDirect) {   // the monitor shows the mix before the mapping and nothing else needs the canvas
      gl.viewport(0, 0, this.cw, this.ch);
      this.copyP.use().tex('uTex', 0, acc.tex).f1('uFlip', 0);
      this.quad.draw();
    } else if (state.mapping.screens.length > 1) { gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); }
    if (!this.monDirect) for (const o of this.outs.values()) {
      if (o.over) continue;
      gl.viewport(o.x, this.ch - o.y - o.h, o.w, o.h);
      this.copyP.use().tex('uTex', 0, o.fbo.tex).f1('uFlip', 0);
      this.quad.draw();
    }

    pEnd(mk0);
    // 6. NDI
    const nk = pBegin('NDI send');
    if (this.ndi.enabled) state.mapping.screens.forEach((sc, i) => { if (sc.ndi && sc.enabled) this.ndiStep(now, sc.id, i); });
    pEnd(nk);
  }

  // the mix -> effects on the slices -> the slices of every screen, into the screens' own pictures
  mapOutputs(state, acc, a, m, now) {
    const gl = this.gl, { master } = state;
    let source = acc.tex;
    // effects on the slices: on a copy, the composition itself stays as it is
    const sfx = state.mapping.effects;
    if (sfx.some((e) => e.enabled)) {
      if (!this.accS) { this.accS = new FBO(gl, this.w, this.h, this.hq); this.accT = new FBO(gl, this.w, this.h, this.hq); }
      this.accS.resize(this.w, this.h); this.accT.resize(this.w, this.h);
      let hm = this.setHist.get(sfx); if (!hm) { hm = new Map(); this.setHist.set(sfx, hm); }
      gl.disable(gl.BLEND);
      this.drawCopyAlpha(acc.tex, this.accS);
      const sw0 = this.sw, sh0 = this.sh; this.sw = this.w; this.sh = this.h; this._fxTop = true;
      try { source = this.applyEffects(sfx, hm, this.accS, this.accT, a, m, now, this._uPs ||= new Float32Array(24))[0].tex; }
      finally { this.sw = sw0; this.sh = sh0; this._fxTop = false; }
    }
    const test = state.mapping.testPattern === true ? 'comp' : state.mapping.testPattern || '';
    if (test) {
      this.card ||= new TestCard(gl); this.card.begin(now);
      if (test === 'comp') source = this.card.draw(this.quad, this.w, this.h, 'COMPOSITION');
    } else if (this.card?.cards.size) this.card.dispose();
    this.updateMeshes(state.mapping);
    const mb = master.brightness.evaluate(m) * master.fade.evaluate(m);
    const units = test === 'slice' ? sliceUnits(state.mapping.screens) : null;   // the test pattern: a colour for every group, and for every slice without one
    for (const sc of state.mapping.screens) {
      const o = this.outs.get(sc.id);
      if (o.over) continue;
      if (test === 'slice') for (const sl of sc.slices) if (sl.enabled) (this._cardOf ||= new Map()).set(sl.id, this.card.draw(this.quad, ...sliceSize(sl, o.w, o.h), sl.name, sliceTint(units.get(sl)), groupOf(sc, sl)?.name));
      const whole = test === 'screen' && sc.enabled ? this.card.draw(this.quad, o.w, o.h, sc.name) : null;
      o.fbo.clear(0, 0, 0, 1);
      if (!sc.enabled) continue;
      if (whole) { gl.disable(gl.BLEND); this.copyP.use().tex('uTex', 0, whole).f1('uFlip', 0); this.quad.draw(); continue; }
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      this.mapP.use().tex('uTex', 0, source);
      for (const sl of sc.slices) {
        if (!sl.enabled) continue;
        const mesh = this.meshes.get(sl.id);
        if (!mesh) continue;
        if (test === 'slice') this.mapP.tex('uTex', 0, this._cardOf.get(sl.id));
        this.mapP.f1('uCard', test === 'slice' ? 1 : 0);
        const rgb = sl.rgb || [1, 1, 1], mk = sl.mask && sl.mask.points && sl.mask.points.length >= 3 ? sl.mask : null;
        this.mapP.f4('uFeather', sl.feather.l, sl.feather.r, sl.feather.t, sl.feather.b).f1('uGamma', sl.gamma).f1('uBright', sl.brightness * mb * sc.brightness * sc.opacity)
          .f1('uContrast', (sl.contrast ?? 1) * sc.contrast).f3('uRGB', rgb[0] * sc.rgb[0], rgb[1] * sc.rgb[1], rgb[2] * sc.rgb[2]).f1('uAspect', this.w / this.h)
          .i1('uPolyN', mk ? Math.min(MAX_POLY, mk.points.length) : 0);
        if (mk) this.mapP.v2('uPoly', polyUniform(mk.points)).f1('uPolyInv', mk.invert ? 1 : 0).f1('uPolyFeather', mk.feather || 0);
        gl.bindVertexArray(mesh.vao);
        gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
      }
      gl.bindVertexArray(null);
      // output masks: black out (or keep only) polygons of the finished output
      const masks = sc.masks.filter((k) => k.enabled && k.points.length >= 3);
      if (masks.length) {
        gl.blendFunc(gl.ZERO, gl.SRC_COLOR);
        this.maskP.use().f2('uRes', o.w, o.h).f1('uAspect', o.w / o.h);
        for (const k of masks) {
          this.maskP.i1('uPolyN', Math.min(MAX_POLY, k.points.length)).v2('uPoly', polyUniform(k.points)).f1('uPolyInv', k.invert ? 1 : 0).f1('uPolyFeather', k.feather || 0);
          this.quad.draw();
        }
      }
      gl.disable(gl.BLEND);
    }

    if (test) this.card.end();
  }

  // layer list previews: a small, low-quality picture of each layer that has its preview on. A layer that is
  // playing anyway shows what it renders; a stopped one is rendered alone, small, at ~15 fps.
  drawDeckViews(state, a, m, dt, now) {
    const views = this.deckViews;
    if (!views || !views.length) return;
    const gl = this.gl;
    this._dvAcc ||= new WeakMap();
    const fresh = new Set();
    for (const v of views) {
      const D = v.D;
      let ds = this.layerState.get(D.uid);
      if (!this._rendered.has(D) && !fresh.has(D)) {
        fresh.add(D);
        const big = views.some((o) => o.D === D && o.big);   // the node editor's picture: larger and smoother
        const acc = (this._dvAcc.get(D) || 0) + dt;
        if (acc < 1 / (big ? 30 : 15) - 0.004 && ds?.out) { this._dvAcc.set(D, acc); continue; }
        this._dvAcc.set(D, 0);
        const q = Math.min(1, (big ? 960 : 400) / this.w);
        const W = Math.max(16, Math.round(this.w * q)), H = Math.max(16, Math.round(this.h * q));
        if (!this.accP) { this.accP = new FBO(gl, W, H, this.hq); this.accQ = new FBO(gl, W, H, this.hq); }
        this.accP.resize(W, H); this.accQ.resize(W, H);
        const s0 = this.scale, sw0 = this.sw, sh0 = this.sh;
        this.scale = s0 * q; this.sw = W; this.sh = H;
        try { this.composeSet([D], [], state.master, this.accP, this.accQ, a, m, Math.min(acc, 0.1), now, null); }
        finally { this.scale = s0; this.sw = sw0; this.sh = sh0; }
        ds = this.layerState.get(D.uid);
      }
      if (!ds?.out) continue;
      // the copy into the 2D canvas waits for the GPU: ~12 fps is plenty for a thumbnail
      this._dvCopy ||= new WeakMap();
      const ck = v.cv || D, ca = (this._dvCopy.get(ck) || 0) + dt;
      if (ca < 1 / (v.big ? 30 : 12) - 0.004) { this._dvCopy.set(ck, ca); continue; }
      this._dvCopy.set(ck, 0);
      const pw = Math.min(this.cw, v.w), ph = Math.min(this.ch, v.h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, pw, ph);
      this.copyP.use().tex('uTex', 0, ds.out.tex).f1('uFlip', 0);
      this.quad.draw();
      v.draw(this.canvas, this.ch - ph, pw, ph);
    }
  }

  // sequence mode: of a set, only the live layer (and during a transition the one going out) is rendered;
  // returns [layers, transition] (transition = { to, e }: `to` comes in over the other one, e = 0..1)
  seqPick(layers, state) {
    if (!state.seqOn || !layers.length) return [layers, null];
    // (a set that lacks the live layer, e.g. the output while a new layer exists only in the preview, keeps the old one)
    const to = layers.find((d) => d.tid === state.seqLive) || layers.find((d) => d.tid === state.seqFrom) || layers[0];
    const from = state.seqFrom && state.seqFrom !== to.tid ? layers.find((d) => d.tid === state.seqFrom) : null;
    if (!from) return [[to], null];
    return [[to, from], { to, e: Math.max(0, Math.min(1, state.seqMix || 0)) }];
  }

  // one set of layers + its global effects into the accumulators A/B; returns the FBO holding the result
  // the slices a node is drawn in, for the composite program (null = everywhere)
  areaUniforms(ar) {
    this.compP.i1('uAreaN', ar ? ar.rects.length : 0).i1('uGroup', ar?.group ? 1 : 0).i1('uFill', ar ? ar.size : 0); if (!ar) return;
    const v = this._areaV || (this._areaV = new Float32Array(MAX_AREAS * 4)); ar.rects.forEach((r, i) => v.set(r, i * 4));
    this.compP.f4('uAreaAll', ...ar.all).f2('uPx', 0.51 / this.sw, 0.51 / this.sh);
    const l = this.compP.u('uArea[0]') || this.compP.u('uArea'); if (l) this.gl.uniform4fv(l, v);
  }

  composeSet(layersIn, mfx, master, A, B, a, m, dt, now, state) {
    const gl = this.gl;
    const [layers, trans] = state ? this.seqPick(layersIn, state) : [layersIn, null];
    A.clear(0, 0, 0, 1);
    let acc = A, accNext = B;
    const anySolo = layers.some((l) => l.solo);
    const uP = this._uP || (this._uP = new Float32Array(24));
    const gspeed = master.speed.evaluate(m);
    const baseW = this.sw, baseH = this.sh;
    // a show made for another shape (project.adapt): layers without a size of their own keep that shape and are put
    // into the composition whole (bars at the sides) or stretched over it
    const ad = this.app.project?.adapt, adAsp = ad ? ad.w / ad.h : 0, adOn = !!ad && Math.abs(adAsp / (A.w / A.h) - 1) > 0.005, adStretch = adOn && ad.mode === 'stretch';
    const adW = adStretch ? Math.max(baseW, baseH * adAsp) : Math.min(baseW, baseH * adAsp);

    // layers[0] is the top layer: render bottom-up. Each layer mixes its nodes at its own pixel size.
    for (let di = layers.length - 1; di >= 0; di--) {
      const D = layers[di];
      const dop = D.params.opacity.evaluate(m);
      this._rendered?.add(D);
      const dActive = D.visible && (!anySolo || D.solo) && dop > 0.001;
      if (D.res) { this.sw = Math.max(16, Math.round(D.res.w * this.scale)); this.sh = Math.max(16, Math.round(D.res.h * this.scale)); }
      else if (adOn) { this.sw = Math.max(16, Math.round(adW)); this.sh = Math.max(16, Math.round(adW / adAsp)); }
      else { this.sw = baseW; this.sh = baseH; }
      const squeezed = adStretch && !D.res;
      const ds = this.deckStateFor(D);
      let dacc = ds.a, dnext = ds.b;
      dacc.clear(0, 0, 0, 0);
      let any = false;
      for (const L of D.channels) {
        // bump button: held = 100 %, released = fade out over bumpRelease seconds
        stepBump(L, m, dt);
        const op = Math.max(L.params.opacity.evaluate(m), L.bumpLevel);
        L.liveOpacity = op;
        // a node can have its own pixel size (e.g. 400 x 900): it renders at it and is fitted into the layer
        const lw = this.sw, lh = this.sh;
        if (L.res) { this.sw = Math.max(16, Math.round(L.res.w * this.scale)); this.sh = Math.max(16, Math.round(L.res.h * this.scale)); }
        // ... or it is drawn inside chosen slices, at their size
        const ar = !L.fit ? null : squeezed ? fitAreas(L.fit, this.app.project?.mapping, 1, 1, baseW, baseH) : fitAreas(L.fit, this.app.project?.mapping, A.w / A.h, lw / lh, lw, lh);
        if (ar && !L.res) { this.sw = ar.w; this.sh = ar.h; }
        const nAsp = L.res ? L.res.w / L.res.h : ar ? ar.w / ar.h : 0;
        const pk = pBegin(chanLabel(D, L));
        // (for the patch nodes with slices of their own; k = how much a stretched show squeezes the picture)
        this._fitIn = { off: !!ar, ca: squeezed ? 1 : A.w / A.h, la: squeezed ? 1 : lw === this.sw && lh === this.sh ? lw / lh : this.sw / this.sh, k: squeezed ? (A.w / A.h) / (lw / lh) : 1 };
        const src = this.renderChannel(L, a, m, dt, now, gspeed, dActive && L.visible && op > 0.001 && !(ar && !ar.rects.length), uP);
        pEnd(pk);
        this.sw = lw; this.sh = lh;
        if (!src) continue;
        dnext.bind();
        this.compP.use().tex('uBase', 0, dacc.tex).tex('uLayer', 1, src.tex).f1('uOpacity', op).f1('uTrans', 0).f1('uAspect', ar && squeezed ? A.w / A.h : this.sw / this.sh).f1('uLAsp', nAsp).f1('uPremul', 0).f1('uKey', L.keyBlack === false ? 0 : 1)
          .i1('uMode', L.blend)
          .f4('uXf', L.params.x.evaluate(m), L.params.y.evaluate(m), L.params.scale.evaluate(m), L.params.rotation.evaluate(m));
        this.areaUniforms(ar);
        this.quad.draw();
        [dacc, dnext] = [dnext, dacc];
        any = true;
      }
      const coming = trans && trans.to === D;   // (an empty or hidden layer that comes in still fades the old one out)
      const empty = !dActive || !any;
      if (empty && !coming) continue;
      // layer effects
      this._fxPremul = true;   // (a layer's picture is premultiplied, a node's is not)
      try { if (!empty) [dacc, dnext] = this.applyEffects(D.effects, ds.hist, dacc, dnext, a, m, now, uP); } finally { this._fxPremul = false; }
      if (!empty) ds.out = dacc; // this layer alone (its preview in the layer list)
      // layer onto the composition (full resolution; a layer with another aspect is fitted inside)
      this.sw = baseW; this.sh = baseH;
      accNext.bind();
      this.compP.use().tex('uBase', 0, acc.tex).tex('uLayer', 1, dacc.tex).f1('uOpacity', empty ? 0 : dop).f1('uTrans', coming ? 1 + trans.e : 0).i1('uTMode', D.transMode || 0).f1('uAspect', A.w / A.h)
        .f1('uLAsp', D.res ? D.res.w / D.res.h : adOn ? adAsp : 0).f1('uPremul', 1).f1('uKey', 0)
        .i1('uMode', D.blend)
        .f4('uXf', D.params.x.evaluate(m), D.params.y.evaluate(m), D.params.scale.evaluate(m), D.params.rotation.evaluate(m));
      this.areaUniforms(null); if (squeezed) this.compP.i1('uFill', 2);
      this.quad.draw();
      [acc, accNext] = [accNext, acc];
    }
    this.sw = baseW; this.sh = baseH;

    // global effects on the whole composition (full resolution)
    if (mfx.length) {
      this.sw = A.w; this.sh = A.h; // the composition size of this set (the preview can be smaller)
      let hm = this.setHist.get(mfx);
      if (!hm) { hm = new Map(); this.setHist.set(mfx, hm); }
      this._fxTop = true;
      try { [acc, accNext] = this.applyEffects(mfx, hm, acc, accNext, a, m, now, uP); } finally { this._fxTop = false; }
      this.sw = baseW; this.sh = baseH;
    }
    return acc;
  }

  // one node of a layer: source + its own effects, at the current work size (this.sw x this.sh). Returns the FBO or null.
  renderChannel(layer, a, m, dt, now, gspeed, active, uP) {
    const gl = this.gl;
    const speed = layer.sourceParams._speed ? layer.sourceParams._speed.evaluate(m) : 1;
    layer.time += dt * speed * gspeed;
    const c = layer.clip;
    if (layer.sound?.on && c.type !== 'patch') [a, m] = bandAudio(this.app.audio, layer, layer.sound, a, m, dt);
    const isMedia = c.type !== 'generator' && c.type !== 'shader' && c.type !== 'patch';
    // value nodes (LFOs, audio followers...) keep running even while the node is hidden
    if (c.type === 'patch' && layer.patch) layer.patch.evaluateValues({ dt, bpm: a.bpm, audio: a, clockBeat: m.clockBeat, kick: m.kick, dropHit: m.dropHit, partHit: m.partHit }, m);
    if (isMedia) {
      const md = this.ensureMedia(layer);
      if (md.el && md.el.playbackRate !== undefined && c.type === 'video') {
        const r = layer.sourceParams.rate ? layer.sourceParams.rate.evaluate(m) : 1;
        if (Math.abs(md.el.playbackRate - r) > 0.01 && r > 0.06) md.el.playbackRate = r;
        if (r <= 0.06 && !md.el.paused) md.el.pause(); else if (r > 0.06 && md.el.paused) md.el.play().catch(() => {});
        this.videoCut(layer, md.el, m);
      }
    } else if (this.media.has(layer.uid)) this.teardownMedia(layer.uid);
    if (!active) return null;

    const st = this.layerStateFor(layer);
    let src = st.a, dst = st.b;

    // 1. source
    src.bind();
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    try {
      if (c.type === 'patch') {
        if (layer.patch) this.renderPatch(layer, st, a, m);
      } else if (c.type === 'generator' && GENERATOR_MAP[c.genId]?.particles) {
        this.renderSwarm(layer, src, a, m, dt);
        this.applyLook(src, (k) => layer.sourceParams[k]?.evaluate(m), layer.time, a);
      } else if (c.type === 'generator' || c.type === 'shader') {
        let p, defs;
        if (c.type === 'generator') { const g = GENERATOR_MAP[c.genId]; if (!g) return null; p = this.genProgram(c.genId); defs = g.params; }
        else { p = this.shaderProgram(c.code || ''); defs = parseShaderParams(c.code || ''); }
        if (!p) return null; // compiling
        uP.fill(0);
        defs.forEach((d, i) => { const prm = layer.sourceParams[d.key]; if (prm) uP[i] = prm.evaluate(m); });
        const gb = this.gfxSubst(defs, (k) => layer.sourceParams[k], uP);
        p.use().f2('uRes', this.sw, this.sh).f1('uTime', layer.time).fv('uP', uP).fv('uGB', gb).tex('uSpec', 0, this.specTex).tex('uWave', 1, this.waveTex);
        this.setAudioUniforms(p, a);
        const own = c.type === 'generator' && GENERATOR_MAP[c.genId].ownCol; if (own) p.v2('uCK', this.colorK(defs, (k) => layer.sourceParams[k], m));
        this.quad.draw();
        if (c.type === 'generator') this.applyGenColors(src, layer.sourceParams, m, own);
        this.applyLook(src, (k) => layer.sourceParams[k]?.evaluate(m), layer.time, a);
        if (layer.error && c.type === 'shader') layer.error = null;
      } else {
        const md = this.media.get(layer.uid);
        if (md && this.uploadMedia(layer, st, md)) {
          this.mediaP.use().tex('uTex', 0, st.tex).f1('uFit', layer.sourceParams.fit ? layer.sourceParams.fit.value : 0)
            .f1('uMediaAspect', md.aspect || 16 / 9).f1('uCompAspect', this.sw / this.sh).f1('uFlip', md.flip ? 1 : 0);
          this.quad.draw();
        }
      }
    } catch (e) {
      layer.error = e.message;
      return null;
    }
    // 2. the node's own effects
    [src, dst] = this.applyEffects(layer.effects, st.hist, src, dst, a, m, now, uP);
    return src;
  }

  // effect chain: ping-pong between src/dst, feedback history per effect; returns [result, spare]
  applyEffects(effects, histMap, src, dst, a, m, now, uP) {
    const gl = this.gl;
    for (const fx of effects) {
      if (!fx.enabled) continue;
      const def = fx.def;
      const p = this.fxProgram(def);
      if (!p) continue; // compiling: bypass for now
      const fk = pBegin('effect: ' + def.name);
      uP.fill(0);
      def.params.forEach((d, i) => { uP[i] = fx.params[d.key].evaluate(m); });
      dst.bind();
      const col = genHSB(fx.params, m, this._hsb || (this._hsb = [1, 1]));
      p.use().tex('uTex', 0, src.tex).f2('uRes', this.sw, this.sh).f1('uTime', now).fv('uP', uP).f2('uCol', col[0], col[1]);
      this.setAudioUniforms(p, a);
      let hist = null;
      if (def.feedback) {
        hist = histMap.get(fx.uid);
        if (!hist) { hist = new FBO(gl, this.sw, this.sh); histMap.set(fx.uid, hist); }
        hist.resize(this.sw, this.sh);
        p.tex('uPrev', 1, hist.tex);
      } else p.tex('uPrev', 1, this.blackTex);
      if (def.overlay) {   // effects that draw a layout (text, barcodes …) on a 2D canvas, sampled as uOvl
        let ov = histMap.get('o' + fx.uid);
        if (!ov) { ov = new CanvasLayer(gl); histMap.set('o' + fx.uid, ov); }
        ov.draw(def, this.sw, this.sh, uP, fx.texts, now, a);
        dst.bind(); p.use(); p.tex('uOvl', 4, ov.tex);
      }
      if (def.frames) {   // effects that look back in time: a ring of past input frames
        let ring = histMap.get('f' + fx.uid);
        if (!ring) { ring = new FrameRing(gl, this.sw, this.sh); histMap.set('f' + fx.uid, ring); }
        ring.resize(this.sw, this.sh);
        ring.push(src.tex, (t, tg) => this.drawCopyAlpha(t, tg));
        dst.bind(); p.use();
        ring.bind(p, 3);
      }
      if (def.stage) {   // effects with their own passes before the final one
        let sg = histMap.get('s' + fx.uid);
        if (!sg) { sg = def.stage(gl); histMap.set('s' + fx.uid, sg); }
        sg.run(this, src.tex, uP, a, this._dt || 1 / 60, col);
        dst.bind(); p.use().tex('uTex', 0, src.tex).tex('uPrev', 1, this.blackTex); sg.bind(p);
      }
      this.quad.draw();
      if (hist) this.drawCopyAlpha(dst.tex, hist);
      // opacity and audio react: blend the untouched picture back in (the effect is only as strong as the
      // Opacity knob, and as the music when it reacts to audio)
      let w = fx.params.fxOpacity ? Math.max(0, Math.min(1, fx.params.fxOpacity.evaluate(m))) : 1;
      if (fx.audio) w *= 1 - fx.audioDepth * (1 - fxAudioLevel(fx, m, this._dt || 1 / 60));
      else fx.audioLevel = 1;
      if (w < 0.999) {
        gl.enable(gl.BLEND); gl.blendColor(0, 0, 0, 1 - w); gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
        this.drawCopyAlpha(src.tex, dst);  // with the constant-alpha blend: dst = effect·w + original·(1 − w)
        gl.disable(gl.BLEND);
      }
      pEnd(fk);
      [src, dst] = [dst, src];
    }
    // drop history buffers of removed effects
    for (const [uid, f] of histMap) if (!effects.some((e) => e.uid === uid || 'f' + e.uid === uid || 'o' + e.uid === uid || 's' + e.uid === uid)) { f.dispose(); histMap.delete(uid); }
    return [src, dst];
  }

  deckStateFor(D) {
    let ds = this.layerState.get(D.uid);
    if (!ds) { ds = { a: new FBO(this.gl, this.sw, this.sh, this.hq), b: new FBO(this.gl, this.sw, this.sh, this.hq), hist: new Map(), tex: null }; this.layerState.set(D.uid, ds); }
    ds.a.resize(this.sw, this.sh); ds.b.resize(this.sw, this.sh);
    return ds;
  }

  // free everything a set of layers holds on the GPU (preview / live sets, closed projects)
  releaseSet(layers, mfx) {
    for (const d of layers) this.releaseDeck(d);
    const hm = mfx && this.setHist.get(mfx);
    if (hm) { for (const f of hm.values()) f.dispose(); hm.clear(); }
  }

  releaseDeck(D) {
    for (const ch of D.channels) this.releaseLayer(ch.uid);
    this.releaseLayer(D.uid);
  }

  // ------------------------------------------------------ video cutter
  videoCut(layer, el, m) {
    const sp = layer.sourceParams;
    const mode = sp.cut ? Math.round(sp.cut.value) : 0;
    if (!mode || !el.duration || !isFinite(el.duration)) return;
    const vs = (layer._cut ||= { n: 0, anchor: 0 });
    let hit = false;
    if (mode === 4) hit = m.kick;
    else if (mode === 5) hit = m.dropHit;
    else if (m.clockBeat) { vs.n++; hit = vs.n % [1, 1, 2, 4][mode] === 0; }
    if (!hit || Math.random() > (sp.cutChance ? sp.cutChance.value : 1)) return;
    const how = sp.cutMode ? Math.round(sp.cutMode.value) : 0;
    const d = el.duration;
    if (how === 0) el.currentTime = Math.random() * d * 0.95;
    else if (how === 1) el.currentTime = (Math.floor((el.currentTime / d) * 8 + 1) % 8) * d / 8;
    else { if (Math.random() < 0.3 || !vs.anchor) vs.anchor = el.currentTime; el.currentTime = vs.anchor; }
  }

  // ------------------------------------------------------ particle swarm
  renderSwarm(layer, target, a, m, dt) {
    const st = this.layerStateFor(layer);
    const sp = layer.sourceParams;
    const prm = {};
    for (const d of GENERATOR_MAP[layer.clip.genId].params) prm[d.key] = sp[d.key] ? sp[d.key].evaluate(m) : d.value;
    this.gfxPrm(GENERATOR_MAP[layer.clip.genId].params, (k) => sp[k], prm);
    const err = this.particleStep(layer.clip.genId, st, prm, sp._speed ? sp._speed.evaluate(m) : 1, target, a, dt, layer.time, sp, m);
    if (err) layer.error = err;
    else this.applyColors(target, sp, m, this._colDone);
  }

  // a simulation of a holder, created once; its shaders compile in the background (KHR_parallel_shader_compile)
  // and it only starts stepping when they are ready, so switching to a heavy generator does not freeze the show
  _sim(holder, key, make, target) {
    if (!holder[key]) {
      const t0 = performance.now();
      const { obj, progs } = deferCompile(make);
      holder[key] = obj; if (progs.length) (holder._pend ||= {})[key] = progs;
      const ms = performance.now() - t0;
      perfEvent('create', `${key} set up (${progs.length} shaders compiling in the background)`, ms, true);
    }
    const pr = holder._pend?.[key];
    if (pr) {
      if (pending(pr)) { target.clear?.(0, 0, 0, 0); return null; }
      delete holder._pend[key];
    }
    return holder[key];
  }

  // one step of a GPU particle generator; holder keeps its simulation (layer state or patch node state)
  // params / m: the colours of the generator. hsv(h, s, v) of a simulation finds the colour of the list it was given
  // (each one gets a value of its own) and takes that colour's saturation / brightness.
  particleStep(genId, holder, prm, speedMul, target, a, dt, time, params, m) {
    const own = [], done = (this._colDone = new Set());
    if (params) for (const k in params) {
      const p = params[k]; if (!p.vSat && !p.vBright || prm[k] === undefined) continue;
      prm[k] += (own.length + 1) * 1e-7;
      own.push([k, prm[k], p.vSat ? p.vSat.evaluate(m) : 1, p.vBright ? p.vBright.evaluate(m) : 1]);
    }
    const hsvToRgb = !own.length ? hsvRgb : (h, s, v, base = h) => {
      for (const [k, val, ks, kb] of own) { const d = Math.abs(base - val) % 1; if (d < 4e-8 || d > 1 - 4e-8) { done.add(k); return hsvRgb(h, s * ks, v * kb); } }
      return hsvRgb(h, s, v);
    };
    if (!a.spectrum) a.spectrum = this.app.audio.spectrum;   // EQ-style generators read the spectrum
    if (genId === 'dface') {
      try { if (!this._sim(holder, 'dface', () => new DigitalFace(this.gl, FULLSCREEN_VS), target)) return null; } catch (e) { return e.message; }
      holder.dface.step(prm, a, dt, time, this.quad, target, hsvToRgb);
      return null;
    }
    if (genId === 'face') {
      try { if (!this._sim(holder, 'face', () => new FaceShatter(this.gl, FULLSCREEN_VS), target)) return null; } catch (e) { return e.message; }
      holder.face.step(prm, a, dt, time, this.quad, target, hsvToRgb);
      return null;
    }
    if (genId === 'fluid') {
      try { if (!this._sim(holder, 'fluid', () => new LiquidInk(this.gl), target)) return null; } catch (e) { return e.message; }
      prm.speed = (prm.speed ?? 1) * speedMul;
      holder.fluid.step(prm, a, dt, time, this.quad, target, hsvToRgb);
      return null;
    }
    if (genId === 'silhouette' || genId === 'paperfig') {
      try { if (!this._sim(holder, 'body', () => new HumanBody(this.gl), target)) return null; } catch (e) { return e.message; }
      prm.speed = (prm.speed ?? 1) * speedMul;
      try {
        if (genId === 'paperfig') holder.body.stepPaper(prm, a, dt, time, this.quad, target);
        else holder.body.step(prm, a, dt, time, this.quad, target, hsvToRgb);
      } catch (e) { return e.message; }
      return null;
    }
    if (genId === 'hand') {
      try { if (!this._sim(holder, 'hand', () => new HandOfLight(this.gl), target)) return null; } catch (e) { return e.message; }
      prm.speed = (prm.speed ?? 1) * speedMul;
      try { holder.hand.step(prm, a, dt, time, this.quad, target, hsvToRgb); } catch (e) { return e.message; }
      return null;
    }
    // generators that bring their own simulation: def.create(gl) -> { step(prm, a, dt, time, quad, target, hsv), dispose() }
    const gdef = GENERATOR_MAP[genId];
    if (gdef?.create) {
      const cs = (holder.custom ||= {});
      try { if (!this._sim(cs, genId, () => gdef.create(this.gl), target)) return null; } catch (e) { return e.message; }
      prm.speed = (prm.speed ?? 1) * speedMul;
      try { cs[genId].step(prm, a, dt, time, this.quad, target, hsvToRgb); } catch (e) { return e.message; }
      return null;
    }
    if (genId === 'foambox') {
      try { if (!this._sim(holder, 'foam', () => new FoamBox(this.gl), target)) return null; } catch (e) { return e.message; }
      prm.speed = (prm.speed ?? 1) * speedMul;
      holder.foam.step(prm, a, dt, time, this.quad, target, hsvToRgb);
      return null;
    }
    try { if (!this._sim(holder, 'swarm', () => new Swarm(this.gl), target)) return null; } catch (e) { return e.message; }
    const v = (k, d) => prm[k] ?? d;
    holder.swarm.step({
      shape: v('shape', 0), turb: v('turb', 1), speed: v('speed', 1) * speedMul, size: v('size', 1),
      streak: v('streak', 0.12), hueA: v('hueA', 0.07), hueB: v('hueB', 0.75), orbit: v('orbit', 0.15), cam: v('cam', 0), tilt: v('tilt', 0),
      look: Math.round(v('look', 0)), thick: v('thick', 1), bright: v('bright', 1), density: v('density', 1),
    }, a, dt, time, this.quad, target, hsvToRgb);
    return null;
  }

  // multiply an image (rgb and alpha) by k in place: blend with a constant factor, no extra buffer
  // saturation / brightness of a generator's hue-only colour (white, greys, dark colours). A separate small pass,
  // only when the colour is not a full one, so the generator shaders themselves stay untouched.
  // saturation / brightness of each hue-only colour, applied to the pixels of that colour only
  applyColors(fbo, params, m, done) {
    const L = genHSBList(params, m, done);
    if (!L.length) return;
    const gl = this.gl;
    if (!this.hsbSelP) this.hsbSelP = new Program(gl, FULLSCREEN_VS, `#version 300 es
precision highp float; in vec2 vUv; out vec4 fragColor; uniform sampler2D uTex; uniform vec3 uK[8]; uniform int uN;
void main(){ vec4 c = texture(uTex, vUv); vec3 o = c.rgb;
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b)), d = mx - mn;
  float sat = mx > 1e-4 ? d/mx : 0.0;
  float hh = 0.0;
  if(d > 1e-5){ hh = mx == c.r ? mod((c.g - c.b)/d, 6.0) : mx == c.g ? (c.b - c.r)/d + 2.0 : (c.r - c.g)/d + 4.0; hh /= 6.0; }
  float bd = 9.0, sd = 9.0; int b = 0;                       // the nearest colour of the list takes the pixel
  for(int i = 0; i < 8; i++){ if(i >= uN) break; float dh = abs(fract(hh - uK[i].x + 0.5) - 0.5); if(dh < bd){ bd = dh; b = i; } }
  for(int i = 0; i < 8; i++){ if(i >= uN) break; if(abs(fract(uK[i].x - uK[b].x + 0.5) - 0.5) > 0.004) sd = min(sd, abs(fract(hh - uK[i].x + 0.5) - 0.5)); }
  float w = (1.0 - smoothstep(0.06, 0.13, bd))*smoothstep(0.04, 0.22, sat)*smoothstep(0.0, 0.012, sd - bd);
  o = mix(o, mix(vec3(mx), c.rgb, uK[b].y)*uK[b].z, w);
  fragColor = vec4(o, c.a); }`, 'hsbsel');
    const tmp = this._hsbTmp && this._hsbTmp.format === fbo.format ? this._hsbTmp : (this._hsbTmp?.dispose(), this._hsbTmp = new FBO(gl, fbo.w, fbo.h, fbo.format));
    tmp.resize(fbo.w, fbo.h);
    this.drawCopyAlpha(fbo.tex, tmp);
    fbo.bind();
    const k = this._hsbK || (this._hsbK = new Float32Array(24)); k.fill(0);
    L.forEach((e, i) => k.set(e, i * 3));
    this.hsbSelP.use().tex('uTex', 0, tmp.tex).i1('uN', L.length).v3('uK', k);
    this.quad.draw();
  }
  // shader generators: one colour = the whole picture is that colour (classic saturation / brightness);
  // several colours = each one only changes its own pixels
  // the saturation / brightness of every colour, for the shader itself (uCK)
  colorK(defs, get, m) {
    const k = this._ck || (this._ck = new Float32Array(48)); k.fill(0);
    for (let i = 0; i < defs.length && i < 24; i++) { const p = get(defs[i].key); if (p?.vSat) k[i * 2] = 1 - p.vSat.evaluate(m); if (p?.vBright) k[i * 2 + 1] = 1 - p.vBright.evaluate(m); }
    return k;
  }
  applyGenColors(fbo, params, m, done) {
    let n = 0; for (const k in params) if (params[k].vSat || params[k].vBright) n++;
    if (n > 1) return this.applyColors(fbo, params, m, done);
    const hsb = genHSB(params, m, this._hsb || (this._hsb = [1, 1])); this.applyHSB(fbo, hsb[0], hsb[1]);
  }
  // the Look pass (colour mode, grain, spikes, deform… on every generator). val(key) = value of a look param.
  applyLook(fbo, val, t, a) {
    if (!lookActive(val)) return;
    const gl = this.gl;
    this.lookP = lookProgram(gl, this.lookP);
    const tmp = this._hsbTmp && this._hsbTmp.format === fbo.format ? this._hsbTmp : (this._hsbTmp?.dispose(), this._hsbTmp = new FBO(gl, fbo.w, fbo.h, fbo.format));
    tmp.resize(fbo.w, fbo.h);
    this.drawCopyAlpha(fbo.tex, tmp);
    fbo.bind();
    const { U, C } = lookUniforms(val);
    this.lookP.use().tex('uTex', 0, tmp.tex).fv('uL', U).v3('uLC', C).f2('uRes', fbo.w, fbo.h).f1('uTime', t)
      .f1('uBass', a.bass).f1('uKick', a.kickT ?? 9).f1('uBeats', (a.clock || 0) % 4096);
    this.quad.draw();
  }
  // black background → transparent: the brightest channel becomes the coverage (premultiplied, so the picture over
  // black is unchanged while dark parts let the nodes / layers below show through)
  keyBlackFbo(fbo) {
    const gl = this.gl;
    if (!this.keyP) this.keyP = new Program(gl, FULLSCREEN_VS, `#version 300 es
precision highp float; in vec2 vUv; out vec4 fragColor; uniform sampler2D uTex;
void main(){ vec4 c = texture(uTex, vUv); float k = min(max(c.r, max(c.g, c.b)), c.a); fragColor = vec4(c.rgb, k); }`, 'keyblack');
    const tmp = this._hsbTmp && this._hsbTmp.format === fbo.format ? this._hsbTmp : (this._hsbTmp?.dispose(), this._hsbTmp = new FBO(gl, fbo.w, fbo.h, fbo.format));
    tmp.resize(fbo.w, fbo.h);
    this.drawCopyAlpha(fbo.tex, tmp);
    fbo.bind();
    this.keyP.use().tex('uTex', 0, tmp.tex);
    this.quad.draw();
  }
  applyHSB(fbo, s, b) {
    if (s > 0.999 && b > 0.999) return;
    const gl = this.gl;
    if (!this.hsbP) this.hsbP = new Program(gl, FULLSCREEN_VS, `#version 300 es
precision highp float; in vec2 vUv; out vec4 fragColor; uniform sampler2D uTex; uniform vec2 uHSB;
void main(){ vec4 c = texture(uTex, vUv); float mx = max(c.r, max(c.g, c.b)); fragColor = vec4(mix(vec3(mx), c.rgb, uHSB.x)*uHSB.y, c.a); }`, 'hsb');
    const tmp = this._hsbTmp && this._hsbTmp.format === fbo.format ? this._hsbTmp : (this._hsbTmp?.dispose(), this._hsbTmp = new FBO(gl, fbo.w, fbo.h, fbo.format));
    tmp.resize(fbo.w, fbo.h);
    this.drawCopyAlpha(fbo.tex, tmp);
    fbo.bind();
    this.hsbP.use().tex('uTex', 0, tmp.tex).f2('uHSB', s, b);
    this.quad.draw();
  }

  scaleFbo(fbo, k) {
    const gl = this.gl;
    fbo.bind();
    gl.enable(gl.BLEND);
    gl.blendColor(0, 0, 0, k);
    gl.blendFunc(gl.ZERO, gl.CONSTANT_ALPHA);
    this.copyP.use().tex('uTex', 0, this.blackTex).f1('uFlip', 0);
    this.quad.draw();
    gl.disable(gl.BLEND);
  }

  // ------------------------------------------------------ node patches
  renderPatch(layer, st, a0, m0) {
    let a = a0, m = m0;
    const gl = this.gl;
    const P = layer.patch;
    if (!st.nodes) st.nodes = new Map();
    const out = P.output;
    // while the node editor shows this patch, render every node (for previews); otherwise only what reaches Output
    const need = layer.patchPreviews ? null : P.upstream(out.id);
    // the composition view's node squares: render the nodes they show too
    if (need && layer.compPreviews) for (const id of layer.compPreviews.keys()) if (!need.has(id) && P.nodes.has(id)) for (const u of P.upstream(id)) need.add(u);
    const uP = this._nodeP || (this._nodeP = new Float32Array(24));
    const uC = this._nodeC || (this._nodeC = new Float32Array(12));
    layer.nodeErrors = null;
    // patch faders + bump buttons (hold = 100 %, release fades out)
    const dt = this._dt || 1 / 60;
    for (const F of P.faders) {
      stepBump(F, m, dt);
      F.live = Math.max(F.param.evaluate(m), F.bumpLevel);
    }
    let pk = null;
    for (const n of P.order()) {
      const def = n.def;
      if (def.kind !== 'image' || n.type === 'output') continue;
      if (need && !need.has(n.id)) continue;
      if (pk) pEnd(pk);
      pk = pBegin(layer.name + ' › ' + def.label);
      const inputs = n.inputNames;
      let ns = st.nodes.get(n.id);
      if (!ns) { ns = { fbo: new FBO(gl, this.sw, this.sh), hist: null }; st.nodes.set(n.id, ns); }
      // a node put into slices: a source is drawn at the size of the slice (or the group), a node with inputs as usual; then it is placed into them
      const ar = n.fit && !this._fitIn.off ? fitAreas(n.fit, this.app.project?.mapping, this._fitIn.ca, this._fitIn.la, this.sw, this.sh) : null;
      const W = this.sw, H = this.sh, off = ar && !ar.rects.length;
      if (!ar) { ns.pic?.dispose(); ns.pic = null; }
      else { ns.pic ||= new FBO(gl, W, H); ns.pic.resize(W, H); if (off) { ns.pic.clear(0, 0, 0, 0); continue; } if (!inputs.length || def.camera) { this.sw = ar.w; this.sh = ar.h; } }
      if (n._pv) { const k = Math.min(1, 270 / H); this.sw = Math.max(16, Math.round(W * k)); this.sh = Math.max(16, Math.round(H * k)); } // the preview of the node list
      try { this.patchNode(layer, st, n, ns, inputs, a0, m0, uP, uC); if (ar) this.placeNode(ns, ar, W, H); }
      finally { this.sw = W; this.sh = H; }
    }
    if (pk) { pEnd(pk); pk = null; }
    // blend mode per Output input = blend of the patch fader of the node feeding it (or of a node further up)
    const modes = this._outModes || (this._outModes = new Int32Array(8));
    modes.fill(0);
    for (let i = 0; i < Math.min(8, out.inputCount); i++) {
      const l = P.linkTo(out.id, 'in' + i);
      let n = l && P.nodes.get(l.from);
      if (n && n.fader === null) { for (const id of P.upstream(n.id)) { const u = P.nodes.get(id); if (u && u.fader !== null) { n = u; break; } } }
      const F = n && n.fader !== null ? P.faders[n.fader] : null;
      modes[i] = F ? F.blend || 0 : 0;
    }
    const anyMode = modes.some((x) => x);
    // Output has 8 inputs, most often only one is wired: then a plain copy is enough
    let nLinked = 0, lastIn = -1, oneIn = 0;
    for (let i = 0; i < Math.min(8, out.inputCount); i++) if (P.linkTo(out.id, 'in' + i)) { nLinked++; lastIn = i; oneIn = i; }
    const outP = nLinked > 1 || anyMode ? this.getProgram('node:output', () => out.def.fs) : null;
    if (!outP) {
      const l = P.linkTo(out.id, 'in' + oneIn);
      const src = l && st.nodes.get(l.from);
      if (src) this.drawCopyAlpha((src.pic || src.fbo).tex, st.a);
      else st.a.clear(0, 0, 0, 0);
    } else {
      // several inputs into Output: layer them (first = bottom)
      const p = outP;
      st.a.bind();
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      p.use().i1('uCount', Math.max(1, lastIn + 1));
      const ml = p.u('uModes[0]') || p.u('uModes');
      if (ml) gl.uniform1iv(ml, modes);
      for (let i = 0; i < 8; i++) {
        const l = i < out.inputCount && P.linkTo(out.id, 'in' + i);
        const src = l && st.nodes.get(l.from);
        p.tex('uIn' + i, i, src ? (src.pic || src.fbo).tex : this.blackTex);
      }
      this.quad.draw();
    }
    for (const [id, ns] of st.nodes) if (!P.nodes.has(id)) { ns.fbo.dispose(); ns.pic?.dispose(); ns.hist?.dispose(); ns.ring?.dispose(); ns.stage?.dispose(); ns.ovl?.dispose(); ns.foam?.dispose(); ns.swarm?.dispose(); ns.face?.dispose(); ns.dface?.dispose(); ns.fluid?.dispose(); ns.body?.dispose(); ns.hand?.dispose(); disposeCustom(ns); this.stopCamera(ns); st.nodes.delete(id); }
    if (layer.patchPreviews) this.drawPatchPreviews(layer, st, layer.patchPreviews);
    else if (layer.compPreviews) this.drawPatchPreviews(layer, st, layer.compPreviews);
  }

  // the picture of a patch node: inside its slices (ns.pic) or as it was drawn
  placeNode(ns, ar, W, H) {
    const p = this.getProgram('node:place', () => PLACE_FS), v = this._areaV || (this._areaV = new Float32Array(MAX_AREAS * 4)); ar.rects.forEach((r, i) => v.set(r, i * 4));
    this.gl.disable(this.gl.BLEND); ns.pic.bind();
    p.use().tex('uTex', 0, ns.fbo.tex).i1('uN', ar.rects.length).i1('uGroup', ar.group ? 1 : 0).i1('uFill', ar.size).f4('uAll', ...ar.all).f2('uPx', 0.51 / W, 0.51 / H).f1('uAsp', W / H * this._fitIn.k).f1('uPic', this.sw / this.sh * (this.sw === W && this.sh === H ? this._fitIn.k : 1));
    const l = p.u('uArea[0]') || p.u('uArea'); if (l) this.gl.uniform4fv(l, v);
    this.quad.draw();
  }
  // one image node of a patch, into ns.fbo
  patchNode(layer, st, n, ns, inputs, a0, m0, uP, uC) {
    const gl = this.gl, P = layer.patch, def = n.def;
    ns.fbo.resize(this.sw, this.sh); ns.hist?.resize(this.sw, this.sh);
    const fl = n.fader !== null && P.faders[n.fader] ? P.faders[n.fader].live : 1;
    if (fl <= 0.001) { ns.fbo.clear(0, 0, 0, 0); return; } // fader down: the node costs nothing
    // the node listens to its own part of the sound
    let a = a0, m = m0;
    if (n.sound?.on) [a, m] = bandAudio(this.app.audio, ns, n.sound, a0, m0, this._dt || 1 / 60);
    if (def.particles) {
      const prm = {};
      for (const d of def.params) prm[d.key] = P.paramValue(n, d.key, m);
      this.gfxPrm(def.params, (k) => n.params[k], prm);
      const err = this.particleStep(def.genId, ns, prm, 1, ns.fbo, a, this._dt || 1 / 60, layer.time, n.params, m);
      if (err) (layer.nodeErrors ||= {})[n.id] = err;
      else { this.applyColors(ns.fbo, n.params, m, this._colDone); this.applyLook(ns.fbo, (k) => n.params[k] && P.paramValue(n, k, m), layer.time, a); }
      if (n.params.bgAlpha?.value >= 0.5) this.keyBlackFbo(ns.fbo);
      if (fl < 0.999) this.scaleFbo(ns.fbo, fl);
      return;
    }
    let p;
    try { p = this.getProgram('node:' + def.type, () => def.fs); } catch (e) { (layer.nodeErrors ||= {})[n.id] = e.message; return; }
    if (!p) return;
    uP.fill(0);
    def.params.forEach((d, i) => { if (i < 24) uP[i] = P.paramValue(n, d.key, m); });
    const gbN = this.gfxSubst(def.params, (k) => n.params[k], uP);
    let camTex = null;
    if (def.camera) {
      camTex = this.cameraFrame(ns, Math.round(uP[0]) - 1, layer, n.id);
      uP[15] = ns.cam?.aspect || 0;
    }
    uC.fill(0);
    def.colors.forEach(([k], i) => { const c = hexToRgb(n.colors[k]); uC[i * 3] = c[0]; uC[i * 3 + 1] = c[1]; uC[i * 3 + 2] = c[2]; });
    ns.fbo.bind();
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    const col = def.fx ? genHSB(n.params, m, this._hsb || (this._hsb = [1, 1])) : [1, 1];
    p.use().f2('uRes', this.sw, this.sh).f1('uTime', layer.time).fv('uP', uP).fv('uGB', gbN).f2('uCol', col[0], col[1]).v3('uC', uC).tex('uSpec', 8, this.specTex).tex('uWave', 9, this.waveTex);
    this.setAudioUniforms(p, a);
    p.i1('uCount', inputs.length);
    // bind every input slot (unused ones to black) so no stale texture is ever sampled
    const slots = def.fx ? 1 : def.multi ? 8 : inputs.length;
    let in0 = this.blackTex;
    for (let i = 0; i < slots; i++) {
      const l = i < inputs.length && P.linkTo(n.id, 'in' + i);
      const src = l && st.nodes.get(l.from);
      const t = src ? (src.pic || src.fbo).tex : this.blackTex;
      if (i === 0) in0 = t;
      if (def.fx) p.tex('uTex', 0, t); else p.tex('uIn' + i, i, t);
    }
    if (def.camera) p.tex('uIn0', 0, camTex || this.blackTex);
    if (def.feedback) {
      if (!ns.hist) ns.hist = new FBO(gl, this.sw, this.sh);
      p.tex('uPrev', 10, ns.hist.tex);
    } else if (def.fx) p.tex('uPrev', 10, this.blackTex);
    if (def.overlay) {
      if (!ns.ovl) ns.ovl = new CanvasLayer(gl);
      const tx = {}; for (const t of def.texts || []) tx[t.key] = t.value;
      ns.ovl.draw(def, this.sw, this.sh, uP, tx, layer.time, a);
      ns.fbo.bind(); p.use(); p.tex('uOvl', 12, ns.ovl.tex);
    }
    if (def.frames) {
      if (!ns.ring) ns.ring = new FrameRing(gl, this.sw, this.sh);
      ns.ring.resize(this.sw, this.sh);
      ns.ring.push(in0, (t, tg) => this.drawCopyAlpha(t, tg));
      ns.fbo.bind(); p.use();
      ns.ring.bind(p, 11);
    }
    if (def.stage) {
      if (!ns.stage) ns.stage = def.stage(gl);
      ns.stage.run(this, in0, uP, a, this._dt || 1 / 60, col);
      ns.fbo.bind(); p.use().tex('uTex', 0, in0).tex('uPrev', 10, this.blackTex); ns.stage.bind(p);
    }
    if (def.ownCol) p.v2('uCK', this.colorK(def.params, (k) => n.params[k], m));
    this.quad.draw();
    if (def.genFrag) { this.applyGenColors(ns.fbo, n.params, m, def.ownCol); this.applyLook(ns.fbo, (k) => n.params[k] && P.paramValue(n, k, m), layer.time, a); if (n.params.bgAlpha?.value >= 0.5) this.keyBlackFbo(ns.fbo); }
    if (def.feedback) this.drawCopyAlpha(ns.fbo.tex, ns.hist);
    if (def.fx) {   // effect node opacity: mix the untouched input back in
      const w = Math.max(0, Math.min(1, P.paramValue(n, 'fxOpacity', m)));
      if (w < 0.999) {
        gl.enable(gl.BLEND); gl.blendColor(0, 0, 0, 1 - w); gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
        this.drawCopyAlpha(in0, ns.fbo);
        gl.disable(gl.BLEND);
      }
    }
    if (fl < 0.999) this.scaleFbo(ns.fbo, fl);
  }

  // camera node: open the n-th video input once, then upload its newest frame every render
  cameraFrame(ns, idx, layer, nodeId) {
    const gl = this.gl;
    idx = Math.max(0, idx);
    if (!ns.cam || ns.cam.idx !== idx) {
      this.stopCamera(ns);
      const cam = ns.cam = { idx, tex: createTexture(gl, 2, 2), ready: false, aspect: 16 / 9, el: null, stream: null };
      (async () => {
        try {
          // ask once without a device so the browser grants access and reveals device names
          let devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
          if (!devs.length || !devs[0].deviceId) { const s = await navigator.mediaDevices.getUserMedia({ video: true }); s.getTracks().forEach((t) => t.stop()); devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'); }
          if (!devs.length) throw new Error('no camera found');
          const d = devs[Math.min(idx, devs.length - 1)];
          const stream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: d.deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
          if (ns.cam !== cam) { stream.getTracks().forEach((t) => t.stop()); return; }
          const v = document.createElement('video');
          v.muted = true; v.playsInline = true; v.srcObject = stream;
          v.addEventListener('loadeddata', () => { cam.ready = true; cam.aspect = v.videoWidth / v.videoHeight; });
          v.play().catch(() => {});
          cam.el = v; cam.stream = stream; cam.label = d.label;
        } catch (e) { cam.error = 'Camera: ' + e.message; }
      })();
    }
    const cam = ns.cam;
    if (cam.error) (layer.nodeErrors ||= {})[nodeId] = cam.error;
    if (!cam.ready || !cam.el || cam.el.readyState < 2) return null;
    gl.bindTexture(gl.TEXTURE_2D, cam.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, cam.el);
    return cam.tex;
  }
  stopCamera(ns) {
    if (!ns.cam) return;
    ns.cam.stream?.getTracks().forEach((t) => t.stop());
    if (ns.cam.el) ns.cam.el.srcObject = null;
    this.gl.deleteTexture(ns.cam.tex);
    ns.cam = null;
  }

  // node editor thumbnails: every tile is drawn into one strip of the default framebuffer, then the
  // GL canvas is read back ONCE into a 2D atlas and the tiles are copied out of it (~20 fps)
  drawPatchPreviews(layer, st, map) {
    const now = performance.now();
    if (now - (this._pvT || 0) < 90) return; // ~11 fps is plenty for thumbnails
    this._pvT = now;
    const gl = this.gl;
    const list = [...map].filter(([, cv]) => cv.isConnected);
    if (!list.length) return;
    const pw = 160, ph = Math.max(1, Math.round((pw * this.h) / this.w));
    const cols = Math.max(1, Math.floor(this.cw / pw)), rows = Math.max(1, Math.floor(this.ch / ph));
    const max = Math.min(list.length, cols * rows);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.copyP.use().f1('uFlip', 0);
    const tiles = [];
    for (let k = 0; k < max; k++) {
      const [id, cv] = list[k];
      const node = layer.patch.nodes.get(id);
      const tex = node && node.type === 'output' ? st.a.tex : (st.nodes.get(id)?.pic || st.nodes.get(id)?.fbo)?.tex;
      if (!tex) continue;
      const cx = (k % cols) * pw, cy = Math.floor(k / cols) * ph;
      gl.viewport(cx, cy, pw, ph);
      this.copyP.tex('uTex', 0, tex);
      this.quad.draw();
      tiles.push([cv, cx, cy]);
    }
    if (!tiles.length) return;
    const usedRows = Math.ceil(max / cols);
    const aw = Math.min(max, cols) * pw, ah = usedRows * ph;
    if (!this._atlas) { this._atlas = document.createElement('canvas'); this._atlasCtx = this._atlas.getContext('2d'); }
    if (this._atlas.width !== aw || this._atlas.height !== ah) { this._atlas.width = aw; this._atlas.height = ah; }
    // GL origin is bottom-left; canvas origin is top-left
    this._atlasCtx.drawImage(this.canvas, 0, this.ch - ah, aw, ah, 0, 0, aw, ah);
    for (const [cv, cx, cy] of tiles) {
      const ctx = cv.getContext('2d');
      ctx.drawImage(this._atlas, cx, ah - cy - ph, pw, ph, 0, 0, cv.width, cv.height);
    }
    gl.viewport(0, 0, this.cw, this.ch);
  }

  drawCopyAlpha(tex, target) {
    // copy including alpha (feedback history)
    const gl = this.gl;
    if (!this.copyAP) this.copyAP = new Program(gl, FULLSCREEN_VS, `#version 300 es
precision highp float; in vec2 vUv; out vec4 fragColor; uniform sampler2D uTex; void main(){ fragColor = texture(uTex, vUv); }`, 'copyA');
    target.bind();
    this.copyAP.use().tex('uTex', 0, tex);
    this.quad.draw();
  }

  updateMeshes(mapping) {
    // a loaded show brings a new mapping object with the same version number: rebuild for it too
    if (this.meshMapping === mapping && this.meshVersion === mapping.version) return;
    this.meshMapping = mapping;
    this.meshVersion = mapping.version;
    const gl = this.gl;
    const live = new Set();
    for (const sc of mapping.screens) for (const sl of sc.slices) {
      live.add(sl.id);
      let mesh = this.meshes.get(sl.id);
      if (!mesh) {
        mesh = { vao: gl.createVertexArray(), buf: gl.createBuffer(), count: 0 };
        gl.bindVertexArray(mesh.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buf);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 24, 0);
        gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 24, 8);
        gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 24, 16);
        gl.bindVertexArray(null);
        this.meshes.set(sl.id, mesh);
      }
      const data = buildSliceMesh(sl);
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      mesh.count = data.length / 6;
    }
    for (const [id, mesh] of this.meshes) if (!live.has(id)) { gl.deleteVertexArray(mesh.vao); gl.deleteBuffer(mesh.buf); this.meshes.delete(id); }
  }

  // ------------------------------------------------- NDI async readback
  ndiConfigure(opts) { Object.assign(this.ndi, opts); }

  // one sender per screen: the first one has the size set in Settings, the others their own size
  ndiStep(now, id, index) {
    const o = this.outs.get(id); if (!o || o.over) return;
    const all = this.ndiS ||= new Map();
    for (const [k, v] of all) if (!this.outs.has(k)) { v.fbo?.dispose(); if (v.pbo) this.gl.deleteBuffer(v.pbo); all.delete(k); }
    let n = all.get(id); if (!n) { n = { fbo: null, pbo: null, fence: null, busy: false, last: 0, buf: null, sent: 0 }; all.set(id, n); }
    n.enabled = this.ndi.enabled; n.fps = this.ndi.fps; n.w = index ? o.w : this.ndi.w; n.h = index ? o.h : this.ndi.h;
    const native = window.resonanceNative;
    if (!n.enabled || !native) return;
    const gl = this.gl;
    // 1. collect a finished readback (pipelined: GPU copy -> CPU buffer -> IPC run in parallel)
    if (n.fence) {
      const r = gl.clientWaitSync(n.fence, 0, 0);
      if (r === gl.ALREADY_SIGNALED || r === gl.CONDITION_SATISFIED) {
        gl.deleteSync(n.fence); n.fence = null;
        const size = n.rw * n.rh * 4;
        if (!n.buf || n.buf.length !== size) n.buf = new Uint8Array(size);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, n.pbo);
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, n.buf);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        n.pending = { w: n.rw, h: n.rh };
      }
    }
    // 2. hand the newest frame to the main process (IPC copies the buffer synchronously)
    if (n.pending && !n.busy) {
      const { w, h } = n.pending;
      n.pending = null;
      n.busy = true;
      native.ndi.sendFrame(w, h, n.fps, n.buf, id).then(() => { n.busy = false; n.sent++; });
    }
    // 3. start the next readback when due
    if (n.fence || now - n.last < 1 / n.fps - 0.004) return;
    n.last = now;
    const w = n.w, h = n.h;
    if (!n.fbo) n.fbo = new FBO(gl, w, h, 'rgba8'); else n.fbo.resize(w, h);
    n.fbo.bind();
    this.copyP.use().tex('uTex', 0, o.fbo.tex).f1('uFlip', 1); // top row first for NDI
    this.quad.draw();
    if (!n.pbo) n.pbo = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, n.pbo);
    if (n.pboSize !== w * h * 4) { gl.bufferData(gl.PIXEL_PACK_BUFFER, w * h * 4, gl.STREAM_READ); n.pboSize = w * h * 4; }
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    n.rw = w; n.rh = h;
    n.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
  }
}

function hsvRgb(h, s, v) {
  const f = (n) => { const k = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)];
}

function hexToRgb(hex) {
  const v = parseInt(String(hex || '#ffffff').slice(1), 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

function fileUrl(p) {
  // served by the desktop app's app:// protocol handler
  return 'app://resonance/@file/' + encodeURIComponent(p);
}
