import { FX_PRELUDE } from './effects.js';
import { FBO, createTexture } from './gl.js';
// Cuts things out of any picture for the effects that need it: people (AI, offline), whatever moves in front of a
// still background, bright parts, transparency or a green screen. Result: cutter.pic (the picture that belongs to
// the mask) and cutter.mask (r = how much of the subject is here, g = brightness).
export const CUT_MODES = ['Person (AI)', 'Bright parts (dark background)', 'Transparency', 'Green screen', 'Anything that moves (still camera)', 'Person + anything that moves', 'Person (AI, precise, uses the graphics card)'];

// ---- the person finders: one worker per model, shared by all effects. w, h = the picture size the model works on
const FAST = { w: 256, h: 144, url: '', state: 'off' }, PRECISE = { w: 256, h: 256, url: '?precise', state: 'off' };
let nextId = 1;
function finder(F) {
  if (F.worker || F.state === 'error') return F.worker;
  F.state = 'loading'; F.waiting = new Map();
  const fail = (msg) => { F.state = 'error'; F.error = msg; F.worker?.terminate(); F.worker = null; for (const cb of F.waiting.values()) cb(null); F.waiting.clear(); console.warn('Person cut-out:', msg); };
  try {
    F.worker = new Worker(new URL('./person-worker.js' + F.url, import.meta.url));
    F.worker.onerror = (e) => fail(e.message || 'worker failed');
    F.worker.onmessage = ({ data }) => {
      if (data.ready) { F.state = 'ready'; return; }
      if (data.error) { fail(data.error); return; }
      const cb = F.waiting.get(data.id); F.waiting.delete(data.id); cb?.(data.mask || null);
    };
  } catch (e) { fail(String(e.message || e)); }
  return F.worker;
}

// reads a small buffer back without making the graphics card wait
class Readback {
  constructor(gl, w, h) { this.gl = gl; this.n = w * h * 4; this.w = w; this.h = h; this.buf = gl.createBuffer(); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buf); gl.bufferData(gl.PIXEL_PACK_BUFFER, this.n, gl.STREAM_READ); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); this.sync = null; }
  start(fbo) {
    const gl = this.gl;
    fbo.bind();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buf);
    gl.readPixels(0, 0, this.w, this.h, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
  }
  poll() {
    const gl = this.gl;
    if (!this.sync || gl.getSyncParameter(this.sync, gl.SYNC_STATUS) !== gl.SIGNALED) return null;
    gl.deleteSync(this.sync); this.sync = null;
    const d = new Uint8Array(this.n);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buf); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, d); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    return d;
  }
  dispose() { if (this.sync) this.gl.deleteSync(this.sync); this.gl.deleteBuffer(this.buf); }
}

const SMALL = `void main(){ vec2 uv = vec2(vUv.x, 1.0 - vUv.y), e = 1.0/uRes; vec3 s = vec3(0);   // top row first, averaged
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec4 c = tx(uv + vec2(x, y)*e*0.33); s += c.rgb; }
  fragColor = vec4(s/9.0, 1.0); }`;
// r = how much of the person is here, g = brightness
const MASK = `uniform sampler2D uAI; uniform vec2 uAIRes; uniform float uCut; uniform sampler2D uMove;
void main(){ vec4 c = tx(vUv); int m = int(uCut + 0.5); float a, t = uP[1];
  float mv = 0.0;
  if(m == 4 || m == 5){ vec2 e = 1.6/uRes; for(int y=-2;y<=2;y++) for(int x=-2;x<=2;x++) mv += texture(uMove, vUv + vec2(x, y)*e).r; mv = smoothstep(0.36, 0.62, mv/25.0); }
  if(m == 0 || m >= 5){                             // the small mask, pulled onto the real edges of the picture by colour
    float s = 0.0, w = 1e-4;
    for(int y=-2;y<=2;y++) for(int x=-2;x<=2;x++){ if(abs(x) + abs(y) == 4) continue;
      vec2 o = vec2(x, y)*1.1/uAIRes, q = vUv + o; vec3 d = tx(q).rgb - c.rgb;
      float k = exp(-dot(d, d)*28.0 - float(x*x + y*y)*0.32);
      s += texture(uAI, vec2(q.x, 1.0 - q.y)).r*k; w += k; }
    a = max(smoothstep(t - 0.16, t + 0.16, s/w), mv); }
  else if(m == 4) a = mv;
  else if(m == 1){ vec2 e = 2.0/uRes; float l = 0.0;   // dark clothes: look a little around, so the shape stays closed
    for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec3 v = tx(vUv + vec2(x, y)*e).rgb; l += max(v.r, max(v.g, v.b)); }
    a = smoothstep(t*0.35, t*0.35 + 0.07, l/9.0)*c.a; }
  else if(m == 2) a = smoothstep(t - 0.3, t + 0.3, c.a);
  else { float g = c.g - max(c.r, c.b); a = 1.0 - smoothstep(t*0.3 - 0.06, t*0.3 + 0.06, g); a *= c.a; }
  fragColor = vec4(a, luma(c.rgb), 0.0, 1.0); }`;

// what the still background looks like. Candidate: the colour a pixel has now and how long (s) it has kept it
const CAND = `uniform sampler2D uOld; uniform float uDt, uReset;
void main(){ vec3 c = tx(vUv).rgb; vec4 o = texture(uOld, vUv); float d = distance(c, o.rgb);
  bool same = d < 0.09 && uReset < 0.5;
  fragColor = same ? vec4(mix(o.rgb, c, 0.08), min(o.a + uDt, 100.0)) : vec4(c, 0.0); }`;
// plate: the learned background; a = 0 until something was learned here. A colour that stays long enough becomes background
const PLATE = `uniform sampler2D uOld, uCand; uniform float uLearn, uReset;
void main(){ vec4 o = texture(uOld, vUv), c = texture(uCand, vUv);
  if(uReset > 0.5){ fragColor = vec4(tx(vUv).rgb, 1.0); return; }
  if(o.a < 0.5){ fragColor = c.a > 0.6 ? vec4(c.rgb, 1.0) : vec4(c.rgb, 0.0); return; }
  if(c.a > uLearn) o.rgb = mix(o.rgb, c.rgb, 0.25);
  else if(distance(o.rgb, c.rgb) < 0.06) o.rgb = mix(o.rgb, c.rgb, 0.02);      // slow light changes
  fragColor = o; }`;
const MOVE = `uniform sampler2D uOld; void main(){ vec4 b = texture(uOld, vUv); vec3 c = tx(vUv).rgb;
  float lc = luma(c), lb = luma(b.rgb); vec3 cc = c - lc, cb = b.rgb - lb;         // colour counts more than light, so shadows stay out
  float d = length(cc - cb)*1.7 + abs(lc - lb)*(lc < lb && lc > lb*0.55 ? 0.6 : 1.0);
  float t = 0.05 + uP[1]*0.22; fragColor = vec4(b.a < 0.5 ? 0.0 : smoothstep(t*0.8, t*1.3, d)); }`;

export class Cutter {
  constructor(gl) {
    this.gl = gl; this.ctr = [0.5, 0.5]; this.grid = new Float32Array(576); this.slow = new Float32Array(576); this.busy = false; this.wait = 0;
    this.tiny = new FBO(gl, 32, 18, 'rgba8'); this.rb2 = new Readback(gl, 32, 18);
    this.model(FAST);
  }
  model(F) {
    if (this.F === F) return;
    const gl = this.gl;
    this.small?.dispose(); this.rb?.dispose(); if (this.ai) gl.deleteTexture(this.ai);
    this.F = F; this.m = null; this.busy = false; this.answer = null; this.aiReady = false; this.gen = (this.gen || 0) + 1;
    this.small = new FBO(gl, F.w, F.h, 'rgba8'); this.rb = new Readback(gl, F.w, F.h);
    this.ai = createTexture(gl, F.w, F.h, { format: 'r8' });
  }
  // the mask has its own fixed size, so the automatic quality can change the picture size without losing anything
  size(w, h, hq) {
    const k = 960 / Math.max(w, h), mw = Math.max(16, Math.round(w * k)), mh = Math.max(16, Math.round(h * k));
    if (this.mask && Math.abs(mw - this.mask.w) < 5 && Math.abs(mh - this.mask.h) < 5) return;
    this.hq = hq;
    const mk = (n, f) => { if (this[n]) this[n].resize(mw, mh); else this[n] = new FBO(this.gl, mw, mh, f); };
    mk('mask', 'rgba8');
    if (this.plate) for (const n of ['cand', 'cand2', 'plate', 'plate2', 'move']) mk(n, n === 'move' ? 'rgba8' : hq);
    this.first = true;
  }
  setMask(mask) {
    const gl = this.gl, { w: AW, h: AH } = this.F;
    let sx = 0, sy = 0, s = 0;
    const m = this.m || (this.m = new Uint8Array(AW * AH));
    for (let y = 0, i = 0; y < AH; y++) for (let x = 0; x < AW; x++, i++) { const v = m[i] = m[i] * 0.2 + mask[i] * 0.8; if (v > 127) { s++; sx += x; sy += y; } }
    if (s > 40) this.centre(sx / s / AW, 1 - sy / s / AH);
    this.mapStart();
    for (let y = 2; y < AH; y += 4) for (let x = 2; x < AW; x += 4) if (m[y * AW + x] > 127) this.grid[(17 - Math.floor(y * 18 / AH)) * 32 + Math.floor(x * 32 / AW)] = 1;
    const f = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL), a = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, this.ai);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, AW, AH, gl.RED, gl.UNSIGNED_BYTE, m);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, f); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, a);
  }
  // a 32 × 18 map of the subject (bottom row first) and a slowly following copy: the difference is what just moved
  mapStart() { for (let i = 0; i < 576; i++) this.slow[i] += (this.grid[i] - this.slow[i]) * 0.25; this.grid.fill(0); }
  centre(x, y) { const c = this.ctr; c[0] += (x - c[0]) * 0.3; c[1] += (y - c[1]) * 0.3; }
  tell(R, msg) { if (!this.told) { this.told = true; R.app?.toast?.(msg); } }
  // learn: seconds a thing must stand still to count as background; relearn: take the picture now as the background.
  // false = no mask yet (still loading)
  run(R, src, uP, dt, mode, learn, relearn) {
    const gl = this.gl;
    this.size(R.sw, R.sh, R.hq);
    const moving = mode === 4 || mode === 5, prog = {};
    for (const [k, f] of [['small', SMALL], ['mask', MASK], ...(moving ? [['cand', CAND], ['plate', PLATE], ['move', MOVE]] : [])]) prog[k] = R.getProgram('cut:' + k, () => FX_PRELUDE + f);
    for (const k in prog) if (!prog[k]) return false;
    const pass = (p, tex, to) => { to.bind(); return p.use().tex('uTex', 0, tex).f2('uRes', to.w, to.h).fv('uP', uP); };
    this.wait += dt;

    // people: the AI answers a moment later, so the picture it looked at is kept and shown with its mask
    let fresh = true;
    if (mode === 6 && PRECISE.state === 'error') { mode = 0; this.tell(R, 'The precise person cut-out could not start on this graphics card, using the fast one'); }
    if ((mode === 0 || mode === 5) && FAST.state === 'error') { mode = mode === 5 ? 4 : 1; this.tell(R, 'The person cut-out could not start: ' + FAST.error); }
    if (mode === 0 || mode >= 5) {
      const F = mode === 6 ? PRECISE : FAST; this.model(F);
      const w = finder(F); fresh = false;
      if (this.answer) {
        if (this.answer.gen === this.gen) { this.setMask(this.answer.mask); [this.held, this.pend] = [this.pend, this.held]; fresh = this.aiReady = true; }
        this.answer = null; this.busy = false;
      }
      if (w && F.state === 'ready' && !this.busy) {
        this.busy = true; this.jobGen = this.gen;
        if (this.pend) this.pend.resize(R.sw, R.sh); else this.pend = new FBO(gl, R.sw, R.sh, 'rgba8');
        R.drawCopyAlpha(src, this.pend);
        pass(prog.small, src, this.small); R.quad.draw(); this.rb.start(this.small);
      }
      const px = this.busy && this.rb.poll();
      if (px && w) {
        const id = nextId++, gen = this.jobGen;
        F.waiting.set(id, (mask) => { if (gen !== this.gen && !mask) return; if (mask) this.answer = { mask, gen }; else this.busy = false; });
        w.postMessage({ id, w: F.w, h: F.h, rgba: px.buffer }, [px.buffer]);
      } else if (!w) this.busy = false;
      if (!this.aiReady) return false;
      this.pic = this.held.tex;
    } else {
      this.pic = src;
      const px = this.rb2.poll();
      if (px) { this.mapStart(); let s = 0, sx = 0, sy = 0; for (let i = 0; i < 576; i++) { const v = px[i * 4]; if (v > 110) this.grid[i] = 1; s += v; sx += v * (i % 32 + 0.5); sy += v * (Math.floor(i / 32) + 0.5); } if (s > 600) this.centre(sx / s / 32, sy / s / 18); }
    }
    if (fresh || this.first) {
      if (moving) {
        if (!this.plate) for (const n of ['cand', 'cand2', 'plate', 'plate2', 'move']) this[n] = new FBO(gl, this.mask.w, this.mask.h, n === 'move' ? 'rgba8' : this.hq);
        const rs = relearn ? 1 : 0;
        pass(prog.cand, this.pic, this.cand2).tex('uOld', 1, this.cand.tex).f1('uDt', this.wait).f1('uReset', rs); R.quad.draw(); [this.cand, this.cand2] = [this.cand2, this.cand];
        pass(prog.plate, this.pic, this.plate2).tex('uOld', 1, this.plate.tex).tex('uCand', 2, this.cand.tex).f1('uLearn', learn).f1('uReset', rs); R.quad.draw(); [this.plate, this.plate2] = [this.plate2, this.plate];
        pass(prog.move, this.pic, this.move).tex('uOld', 1, this.plate.tex); R.quad.draw();
      }
      this.wait = 0; this.first = false;
      pass(prog.mask, this.pic, this.mask).tex('uAI', 1, this.ai).tex('uMove', 2, this.move ? this.move.tex : R.blackTex).f2('uAIRes', this.F.w, this.F.h).f1('uCut', mode); R.quad.draw();
      if (mode && mode < 5 && !this.rb2.sync) { R.drawCopyAlpha(this.mask.tex, this.tiny); this.rb2.start(this.tiny); }
    }
    return true;
  }
  dispose() {
    this.gen = -1;
    for (const n of ['small', 'tiny', 'held', 'pend', 'mask', 'rb', 'rb2', 'cand', 'cand2', 'plate', 'plate2', 'move']) this[n]?.dispose();
    this.gl.deleteTexture(this.ai);
  }
}
