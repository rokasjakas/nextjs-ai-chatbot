// Slice Chase / Slice Bump: the picture lights up, jumps or flashes slice by slice in time with the music. The slices
// are those of the Mapping page (their input rectangles), so it works on a node, a layer, the whole composition or on
// the slices themselves (Mapping page). Which slice plays when: a ready pattern, or a step grid drawn in Mapping.
const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]) });
export const MAX_SLICES = 32, STEPS = 16;
const PATTERNS = ['One by one', 'Two by two', 'Odd / even', 'Centre to edges', 'Fill up', 'Random one', 'Random half', 'All together', 'Step grid A', 'Step grid B', 'Step grid C', 'Step grid D'];
const CLOCKS = ['Beat (tempo)', 'Kick', 'Snare / clap', 'Hi-hat', 'Any drum hit', 'Only by hand (slice pads)'];
const HITS = [null, 'kick', 'snare', 'hat', 'any'];
const BEATS = [8, 4, 2, 1, 0.5, 0.25, 0.125];
const SPEEDS = ['8 beats', '4 beats', '2 beats', '1 beat', '1/2 beat', '1/4 beat', '1/8 beat'];
const LOOKS = ['Light (the others go dark)', 'Light + zoom', 'Zoom', 'Colour flash', 'Blackout'];

const FRAG = `uniform vec2 uSa[${MAX_SLICES}], uSb[${MAX_SLICES}]; uniform float uL[${MAX_SLICES}]; uniform int uN; uniform float uTop;
void main(){
  float L = 0.0, hit = 0.0; vec2 ctr = vec2(0.5);
  for(int i = 0; i < ${MAX_SLICES}; i++){
    if(i >= uN) break;
    vec2 d = vUv - uSa[i]; if(d.x < 0.0 || d.y < 0.0 || d.x > uSb[i].x || d.y > uSb[i].y) continue;
    if(hit < 0.5 || uL[i] > L){ L = uL[i]; ctr = uSa[i] + uSb[i]*0.5; } hit = 1.0;
  }
  int look = int(uP[5] + 0.5); float k = 1.0;
  vec2 q = vUv; if(look == 1 || look == 2) q = ctr + (vUv - ctr)/(1.0 + uP[10]*L);
  vec4 c = tx(q);
  if(uN > 0){
    if(hit < 0.5) k = uP[14] > 0.5 ? 0.0 : 1.0;
    else if(look < 2) k = mix(uP[6], 1.0, L);
    else if(look == 4) k = mix(1.0, uP[6], L);
    if(look == 3 && hit > 0.5){ float f = L*uP[10]; c.rgb = mix(c.rgb, hsv2rgb(vec3(uP[11], uP[12], uP[13])), f); c.a = max(c.a, f); }
  }
  // dark parts of a layer let the layers below through; in the whole composition there is nothing below: black
  if(uP[16] > 0.5 || (uTop > 0.5 && uTop < 1.5)) c.rgb *= k; else if(uTop > 1.5) c *= k; else c.a *= k;   // uTop 2: a layer (premultiplied)
  fragColor = c; }`;

const rnd = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
const mod = (a, n) => ((a % n) + n) % n;
// does item i of n play at step c?
function plays(pat, i, n, c, dir, len, bits) {
  const step = (L) => (dir === 1 ? L - 1 - mod(c, L) : dir === 2 ? (L < 2 ? 0 : ((x) => (x < L ? x : 2 * L - 2 - x))(mod(c, 2 * L - 2))) : dir === 3 ? Math.floor(rnd(c, 7) * L) : mod(c, L));
  if (pat >= 8) return !!((bits >> step(len)) & 1);
  switch (pat) {
    case 0: return step(n) === i;
    case 1: return step(Math.ceil(n / 2)) === i >> 1;
    case 2: return step(2) === i % 2;
    case 3: return step(Math.ceil(n / 2)) === Math.floor(Math.abs(i - (n - 1) / 2));
    case 4: return i < step(n + 1);
    case 5: return Math.floor(rnd(c, 3) * n) === i;
    case 6: return rnd(c, i + 1) > 0.5;
    default: return true;
  }
}

class SliceSeq {
  constructor() { this.v = new Map(); this.c = 0; this.t = 99; this.hits = null; this.A = new Float32Array(MAX_SLICES * 2); this.B = new Float32Array(MAX_SLICES * 2); this.L = new Float32Array(MAX_SLICES); this.n = 0; }
  run(R, src, uP, a, dt) {
    const app = R.app, mp = app.project.mapping, pat = Math.round(uP[0]), order = Math.round(uP[1]), clock = Math.round(uP[2]), beats = BEATS[Math.round(uP[3])], dir = Math.round(uP[4]);
    const only = Math.round(uP[15]);
    let list = [];
    mp.screens.forEach((sc, i) => { if (only ? only === i + 1 : sc.enabled) for (const s of sc.slices) if (s.enabled) list.push(s); });
    if (order) { const k = order === 1 ? (s) => s.input.x + s.input.w / 2 : (s) => s.input.y + s.input.h / 2; list = list.map((s, i) => [k(s), i, s]).sort((p, q) => p[0] - q[0] || p[1] - q[1]).map((e) => e[2]); }
    if (list.length > MAX_SLICES) list.length = MAX_SLICES;
    // the step and how far it is (0..1)
    let c, ph;
    if (clock === 0) { const b = (app.beatInt + app.audio.phase) / beats; c = Math.floor(b); ph = b - c; }
    else if (clock < 5) {
      const h = a.partHits?.[HITS[clock]] || 0;
      this.t += dt; if (this.hits !== null && h !== this.hits) { this.c++; this.t = 0; } this.hits = h;
      c = this.c; ph = Math.min(1, this.t / (60 / Math.max(30, app.audio.bpm || 120) * beats));
      if (this.t > 60) ph = 1;
    } else { c = 0; ph = 1; }
    const len = Math.max(1, Math.round(uP[17])), hold = uP[7], att = uP[8], rel = uP[9], fresh = c !== this.last; this.last = c;
    if (pat >= 8 && clock < 5) (app.stepNow ||= {})[pat - 8] = { c: dir === 1 ? len - 1 - mod(c, len) : dir === 2 ? (len < 2 ? 0 : ((x) => (x < len ? x : 2 * len - 2 - x))(mod(c, 2 * len - 2))) : dir === 3 ? Math.floor(rnd(c, 7) * len) : mod(c, len), t: performance.now() };
    const n = this.n = list.length, held = app.padHeld, seen = new Set();
    for (let i = 0; i < n; i++) {
      const s = list[i], on = clock < 5 && plays(pat, i, n, c, dir, len, s.steps?.[pat - 8] || 0);
      let v = this.v.get(s.id) || 0; seen.add(s.id);
      const lit = uP[18] > 0.5 || held?.has(s.id) || (on && (fresh || (hold > 0.99 ? clock === 0 || ph < 1 : ph < hold)));
      if (lit) v = att > 0.005 ? Math.min(1, v + dt / att) : 1; else v = rel > 0.005 ? Math.max(0, v - dt / rel) : 0;
      this.v.set(s.id, v);
      const I = s.input; this.A[i * 2] = I.x; this.A[i * 2 + 1] = 1 - I.y - I.h; this.B[i * 2] = I.w; this.B[i * 2 + 1] = I.h; this.L[i] = v * v * (3 - 2 * v);
    }
    for (const id of this.v.keys()) if (!seen.has(id)) this.v.delete(id);
    this.top = R._fxTop ? 1 : R._fxPremul ? 2 : 0;
  }
  bind(p) { p.v2('uSa', this.A).v2('uSb', this.B).fv('uL', this.L).i1('uN', this.n).f1('uTop', this.top); }
  dispose() { this.v.clear(); }
}

const make = (id, name, d) => ({
  id, name, slices: true,
  params: [
    OPT('pattern', 'Pattern', PATTERNS, d.pattern), OPT('order', 'Order of the slices', ['As in the list', 'Left to right', 'Top to bottom']),
    OPT('clock', 'Next step on', CLOCKS, d.clock), OPT('speed', 'Step length', SPEEDS, 3), OPT('dir', 'Direction', ['Forward', 'Backward', 'Back and forth', 'Random']),
    OPT('look', 'Look', LOOKS, d.look), P('off', 'Dark level', 0, 1, 0), P('hold', 'Hold (part of the step)', 0.02, 1, d.hold), P('attack', 'Fade in (s)', 0, 2, 0), P('release', 'Fade out (s)', 0, 3, d.release),
    P('amount', 'Zoom / flash amount', 0, 1, d.amount), P('hue', 'Flash colour', 0, 1, 0), P('sat', 'Flash saturation', 0, 1, 0), P('bright', 'Flash brightness', 0, 1, 1),
    OPT('outside', 'Outside the slices', ['Leave as it is', 'Black']), OPT('screen', 'Slices of', ['All screens', ...Array.from({ length: 8 }, (_, i) => 'Screen ' + (i + 1))]),
    OPT('dark', 'Dark parts', ['See-through (layers below show)', 'Black']), P('len', 'Steps in the grid', 1, STEPS, STEPS, { int: true }),
    P('tap', 'Bump all slices', 0, 1, 0, { push: true }),
  ],
  frag: FRAG,
  stage: () => new SliceSeq(),
});
export const SLICE_CHASE = make('slicechase', 'Slice Chase', { pattern: 0, clock: 0, look: 0, hold: 0.6, release: 0.25, amount: 0.3 });
export const SLICE_BUMP = make('slicebump', 'Slice Bump', { pattern: 7, clock: 1, look: 2, hold: 0.05, release: 0.35, amount: 0.25 });
