// Slice Tracer: streaks of light that run around the edges of the mapping slices. How they move together is the point:
// all alike, one after another, each on its own, at random, as one snake through all the slices ...
const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]) });
const MAX = 32;
const MOVES = ['All the same', 'One after another (wave)', 'Each on its own', 'Random jumps', 'One slice at a time', 'Random slice at a time', 'Mirrored left / right', 'Odd ones backwards', 'Back and forth', 'Grow and shrink', 'Draw and erase', 'Snake through all slices', 'Corners to corners'];
const rnd = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
const mod = (a, n) => ((a % n) + n) % n, ease = (x) => x * x * (3 - 2 * x);

const FRAG = `uniform vec2 uSa[${MAX}], uSb[${MAX}]; uniform vec4 uQ[${MAX}]; uniform int uN; uniform float uTop;
// how far along the edge (0..1, clockwise from the top left corner) the nearest point of a rounded frame is
float along(vec2 p, vec2 b, float r){
  vec2 i = max(b - r, 0.0), q = abs(p); float C = r*PI*0.5, T = 4.0*(i.x + i.y + C), s;
  if(q.x > i.x && q.y > i.y){ vec2 d = q - i; float a = atan(d.x, d.y)*r;                      // corners: a = from the vertical
    s = p.x > 0.0 ? (p.y > 0.0 ? 2.0*i.x + a : 2.0*i.x + 2.0*i.y + 2.0*C - a) : (p.y > 0.0 ? T - a : 4.0*i.x + 2.0*i.y + 2.0*C + a); }
  else if(b.y - q.y < b.x - q.x) s = p.y > 0.0 ? p.x + i.x : 3.0*i.x + 2.0*i.y + 2.0*C - p.x;
  else s = p.x > 0.0 ? 2.0*i.x + C + i.y - p.y : 4.0*i.x + 3.0*i.y + 3.0*C + p.y;
  return fract(s/max(T, 1e-4)); }
void main(){
  vec4 src = tx(vUv); if(uTop > 1.5) src.rgb /= max(src.a, 1e-4);   // uTop: 1 whole composition, 2 a layer (premultiplied), 0 a node
  float asp = uRes.x/uRes.y, px = 1.0/uRes.y; vec3 add = vec3(0.0); float cov = 0.0, core = 0.0;
  float w = max(uP[4]*0.05, px)*(1.0 + uP[17]*exp(-uKick*7.0)*1.5), gw = w*6.0 + 0.004, n = uP[3];
  for(int i = 0; i < ${MAX}; i++){
    if(i >= uN) break;
    vec4 q = uQ[i]; if(q.w <= 0.0) continue;
    vec2 b = uSb[i]*0.5*vec2(asp, 1.0), p = (vUv - uSa[i] - uSb[i]*0.5)*vec2(asp, 1.0);
    b = max(b - w*0.5 - uP[5]*0.12, vec2(w)); vec2 far = abs(p) - b; if(max(far.x, far.y) > gw*2.0) continue;
    if(abs(q.y) > 1.5) p.x = -p.x;
    float r = uP[6]*min(b.x, b.y), d = abs(length(max(abs(p) - b + r, 0.0)) + min(max(abs(p).x - b.x, abs(p).y - b.y) + r, 0.0) - r);
    if(d > gw*2.0) continue;
    float s = along(p, b, max(r, 1e-4)), per = 4.0*(b.x + b.y)/n;                             // per = length of the edge one streak has
    float u = fract((q.x - s)*n*sign(q.y)), L = clamp(q.z, 0.0, 1.0), e = min(1.5*px/per, 0.2);
    float on = L >= 0.999 ? 1.0 : smoothstep(L + e, L, u)*smoothstep(0.0, e, u + step(0.999, u)); float k = u/max(L, 1e-3);   // k: 0 head .. 1 tail
    int fd = int(uP[7] + 0.5); if(L < 0.999 || fd > 0) on *= fd == 1 ? pow(max(1.0 - k, 0.0), 1.3) : fd == 2 ? clamp(k, 0.0, 1.0) : fd == 3 ? sin(PI*clamp(k, 0.0, 1.0)) : 1.0;
    float line = smoothstep(w*0.5 + px, max(w*0.5 - px, 0.0), d), gl = exp(-d*d/(gw*gw*0.18))*uP[8];
    int cm = int(uP[10] + 0.5); float hh = cm == 1 ? fract(uP[11] + s + uTime*0.05) : cm == 2 ? fract(uP[11] + float(i)*0.381966) : uP[11];
    vec3 c = cm == 3 ? src.rgb*1.6 + 0.08 : hsv2rgb(vec3(hh, cm == 1 || cm == 2 ? max(uP[12], 0.75) : uP[12], uP[13]));
    float a = q.w*(on*(line + gl*0.7) + uP[9]*line);
    add += c*a + vec3(1.0)*q.w*on*line*uP[8]*0.25*(fd == 1 ? pow(max(1.0 - k, 0.0), 6.0) : 0.0); cov = max(cov, min(a, 1.0)); core = max(core, min(q.w*(on + uP[9])*line, 1.0));
  }
  int bg = int(uP[14] + 0.5);
  if(bg == 1) fragColor = vec4(min(add, 1.0)/max(cov, 1e-3), cov);
  else if(bg == 2) fragColor = vec4(src.rgb, src.a*core);
  else { float al = max(src.a, cov); fragColor = vec4(min((src.rgb*src.a + add)/max(al, 1e-3), 1.0), al); }
  if(uTop > 0.5) fragColor.rgb *= fragColor.a;
  if(uTop > 0.5 && uTop < 1.5) fragColor.a = 1.0; }`;

class Tracer {
  constructor() { this.A = new Float32Array(MAX * 2); this.B = new Float32Array(MAX * 2); this.Q = new Float32Array(MAX * 4); this.n = 0; this.t = 0; }
  run(R, src, uP, a, dt) {
    this.top = R._fxTop ? 1 : R._fxPremul ? 2 : 0;
    const app = R.app, move = Math.round(uP[0]), len = uP[2], nt = Math.max(1, Math.round(uP[3])), sync = Math.round(uP[1]), only = Math.round(uP[16]), wave = uP[15], back = uP[19] > 0.5 ? -1 : 1;
    this.t += dt * uP[18]; const t = sync ? (app.beatInt + app.audio.phase) / [1, 1, 2, 4, 8, 16][sync] : this.t;
    const list = []; app.project.mapping.screens.forEach((sc, i) => { if (only ? only === i + 1 : sc.enabled) for (const s of sc.slices) if (s.enabled && list.length < MAX) list.push(s.input); });
    const n = this.n = list.length, c = Math.floor(t), f = t - c;
    for (let i = 0; i < n; i++) {
      const I = list[i], R1 = rnd(i, 1), R2 = rnd(i, 2); this.A[i * 2] = I.x; this.A[i * 2 + 1] = 1 - I.y - I.h; this.B[i * 2] = I.w; this.B[i * 2 + 1] = I.h;
      let h = t, d = 1, L = len, v = 1;   // h: where the head is, d: 1 / -1 direction (2: the frame mirrored), L: length (of the part one streak has), v: brightness
      const sec = (x) => x / nt;
      switch (move) {
        case 1: h = t - (i / Math.max(1, n)) * wave; break;
        case 2: h = t * (0.45 + R1 * 1.3) + R2; d = rnd(i, 3) > 0.5 ? 1 : 2; L = len * (0.6 + 0.8 * rnd(i, 4)); break;
        case 3: { const q = t * 2 + R1 * wave, k = Math.floor(q), at = (j) => j * 0.5 + rnd(j, i + 9) * 0.9; h = at(k) + (at(k + 1) - at(k)) * ease(Math.min(1, (q - k) * 1.6)); d = R2 > 0.5 ? 1 : 2; break; }
        case 4: v = mod(c, n) === i ? 1 : 0; break;
        case 5: v = Math.floor(rnd(c, 5) * n) === i ? 1 : 0; break;
        case 6: d = I.x + I.w / 2 > 0.501 ? 2 : 1; break;
        case 7: d = i % 2 ? 2 : 1; break;
        case 8: { const q = mod(t, 2), up = q < 1; h = ease(up ? q : 2 - q); d = up ? 1 : -1; break; }
        case 9: h = t * 0.5; L = 0.02 + (0.98 * (1 - Math.cos((t - (i / Math.max(1, n)) * wave) * Math.PI * 2))) / 2; break;
        case 10: { const q = mod(t - (i / Math.max(1, n)) * wave, 1); if (q < 0.5) { h = sec(ease(q * 2)); L = ease(q * 2); } else { h = sec(0.99999); L = 1 - ease(q * 2 - 1); } break; }
        case 11: { const k = mod(c, n); if (k === i) { h = sec(f); L = Math.min(len, f); } else if (mod(k - 1, n) === i && n > 1) { h = sec(0.99999); L = Math.max(0, len - f); } else v = 0; break; }
        case 12: { const q = t * 4, k = Math.floor(q), e = ease(Math.min(1, (q - k) * 1.8)); h = (k + e) / 4; L = Math.min(1, len * (1 + 1.5 * Math.sin(Math.PI * Math.min(1, (q - k) * 1.8)))); break; }
      }
      if (back < 0) { if (d === 2) d = 1; else if (d === 1) d = 2; }
      if (L < 0.002) v = 0;
      this.Q.set([mod(h, 1), d, L, v], i * 4);
    }
  }
  bind(p) { p.v2('uSa', this.A).v2('uSb', this.B).i1('uN', this.n).f1('uTop', this.top); const l = p.u('uQ'); if (l) p.gl.uniform4fv(l, this.Q); }
  dispose() {}
}
export const SLICE_TRACER = {
  id: 'slicetracer', name: 'Slice Tracer', slices: true,
  params: [
    OPT('move', 'Movement', MOVES), OPT('sync', 'Tempo', ['Free (Speed)', '1 round = 1 beat', '1 round = 2 beats', '1 round = 4 beats', '1 round = 8 beats', '1 round = 16 beats']),
    P('len', 'Length', 0.02, 1, 0.5), P('count', 'Streaks per slice', 1, 8, 2, { int: true }), P('width', 'Width', 0, 1, 0.16), P('inset', 'Inner offset', -0.5, 1, 0), P('round', 'Round corners', 0, 1, 0),
    OPT('fade', 'Fade', ['None', 'Tail', 'Head', 'Both ends'], 1), P('glow', 'Glow', 0, 1, 0.45), P('frame', 'Steady frame', 0, 1, 0),
    OPT('colours', 'Colours', ['One colour', 'Rainbow along the edge', 'Each slice its own', 'From the picture']), P('hue', 'Colour', 0, 1, 0.42), P('sat', 'Saturation', 0, 1, 0.8), P('bright', 'Brightness', 0, 1, 1),
    OPT('bg', 'Picture', ['Lines over the picture', 'Only the lines', 'Picture shows only in the lines']), P('delay', 'Delay between slices', 0, 2, 1),
    OPT('screen', 'Slices of', ['All screens', ...Array.from({ length: 8 }, (_, i) => 'Screen ' + (i + 1))]), P('kick', 'Thicker on the kick', 0, 1, 0), P('speed', 'Speed (free)', 0, 2, 0.35), OPT('back', 'Direction', ['Clockwise', 'Anticlockwise']),
  ],
  frag: FRAG,
  stage: () => new Tracer(),
};
