// "Look": the same colour / texture / distortion controls on every generator (layer sources and generator nodes).
// A post pass on the generator picture; it costs nothing while every setting is at its default.
import { Program, FULLSCREEN_VS } from './gl.js';

const SC = 'Look · colour', SF = 'Look · grain, spikes, deform';
const P = (key, label, min, max, value, sec, extra = {}) => ({ key, label, min, max, value, sec, secFold: true, look: true, ...extra });
const O = (key, label, opts, value, sec) => P(key, label, 0, opts.length - 1, value, sec, { int: true, options: opts.map((t, i) => [i, t]) });

export const LOOK_PARAMS = [
  O('lkMode', 'Colour mode', ['Original', 'Gradient map (3 colours)', 'Duotone (colour 1 → 3)', 'Tint (colour 1)', 'Invert', 'Black & white'], 0, SC),
  P('lkMix', 'Colour mode amount', 0, 1, 1, SC, { aux: true }),
  P('lkShift', 'Hue shift', 0, 1, 0, SC),
  P('lkSat', 'Saturation boost', 0, 2, 1, SC),
  P('lkContrast', 'Contrast', 0, 2, 1, SC),
  P('lkBright', 'Exposure', 0, 3, 1, SC),
  P('lkC1Hue', 'Colour 1 (shadows)', 0, 1, 0.70, SC, { aux: true }),
  P('lkC1Sat', 'Colour 1 sat', 0, 1, 0.92, SC, { aux: true }),
  P('lkC1Bright', 'Colour 1 bright', 0, 1, 0.5, SC, { aux: true }),
  P('lkC2Hue', 'Colour 2 (mids)', 0, 1, 0.955, SC, { aux: true }),
  P('lkC2Sat', 'Colour 2 sat', 0, 1, 0.72, SC, { aux: true }),
  P('lkC2Bright', 'Colour 2 bright', 0, 1, 1, SC, { aux: true }),
  P('lkC3Hue', 'Colour 3 (highlights)', 0, 1, 0.49, SC, { aux: true }),
  P('lkC3Sat', 'Colour 3 sat', 0, 1, 0.7, SC, { aux: true }),
  P('lkC3Bright', 'Colour 3 bright', 0, 1, 0.95, SC, { aux: true }),
  P('lkPoster', 'Posterize', 0, 1, 0, SC),
  P('lkGrain', 'Grain', 0, 1, 0, SF),
  P('lkGrainSize', 'Grain size', 1, 8, 1, SF, { aux: true }),
  P('lkDeform', 'Deform', 0, 1, 0, SF),
  P('lkDefScale', 'Deform scale', 0.2, 8, 2, SF, { aux: true }),
  P('lkDefSpeed', 'Deform speed', 0, 3, 0.4, SF, { aux: true }),
  P('lkSpikes', 'Spikes', 0, 1, 0, SF),
  P('lkSpikeN', 'Spike count', 2, 32, 8, SF, { int: true, aux: true }),
  P('lkWave', 'Wave', 0, 1, 0, SF),
  O('lkMirror', 'Mirror', ['Off', 'Left ↔ right', 'Top ↕ bottom', 'Four corners', 'Kaleidoscope'], 0, SF),
  P('lkPixel', 'Pixelate', 0, 1, 0, SF),
  P('lkGlitch', 'Block glitch (beat)', 0, 1, 0, SF),
  P('lkSlice', 'Slice shift', 0, 1, 0, SF),
  P('lkRgb', 'RGB split', 0, 1, 0, SF),
  P('lkScan', 'Scanlines', 0, 1, 0, SF),
  P('lkVignette', 'Vignette', 0, 1, 0, SF),
  P('lkReact', 'Audio react (look)', 0, 1, 0, SF, { aux: true }),
];
const IDX = Object.fromEntries(LOOK_PARAMS.map((d, i) => [d.key, i]));
const LIVE = LOOK_PARAMS.filter((d) => !d.aux);

function hsv(h, s, v, out, o) {
  h = ((h % 1) + 1) % 1 * 6; const i = Math.floor(h), f = h - i, p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f));
  const r = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
  out[o] = r[0]; out[o + 1] = r[1]; out[o + 2] = r[2];
}

const FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 fragColor;
uniform sampler2D uTex; uniform float uL[${LOOK_PARAMS.length}]; uniform vec3 uLC[3]; uniform vec2 uRes; uniform float uTime, uBass, uKick, uBeats;
float h12(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f);
  return mix(mix(h12(i), h12(i + vec2(1, 0)), f.x), mix(h12(i + vec2(0, 1)), h12(i + vec2(1, 1)), f.x), f.y); }
float fb(vec2 p){ float s = 0.0, a = 0.5; for(int i = 0; i < 4; i++){ s += a*vn(p); p = p*2.03 + 7.1; a *= 0.5; } return s; }
vec3 grad3(float l){
  vec3 c = l < 0.33 ? mix(vec3(0.0), uLC[0], l/0.33) : l < 0.66 ? mix(uLC[0], uLC[1], (l - 0.33)/0.33) : mix(uLC[1], uLC[2], (l - 0.66)/0.34);
  return c + max(l - 0.92, 0.0)*8.0*(vec3(1.0) - uLC[2])*0.5;
}
void main(){
  float asp = uRes.x/uRes.y, t = uTime;
  float R = 1.0 + L(lkReact)*(uBass*1.5 + exp(-uKick*6.0)*1.5);
  vec2 uv = vUv;
  int mi = int(L(lkMirror) + 0.5);
  if(mi == 1 || mi == 3) uv.x = 0.5 - abs(uv.x - 0.5);
  if(mi == 2 || mi == 3) uv.y = 0.5 - abs(uv.y - 0.5);
  if(mi == 4){
    vec2 d = (uv - 0.5)*vec2(asp, 1.0); float a = atan(d.y, d.x), r = length(d), seg = 6.2831853/6.0;
    a = mod(a + t*0.05, seg); a = abs(a - seg*0.5);
    uv = vec2(cos(a), sin(a))*r/vec2(asp, 1.0) + 0.5;
  }
  if(L(lkSpikes) > 0.0){
    vec2 d = (uv - 0.5)*vec2(asp, 1.0); float a = atan(d.y, d.x), r = length(d);
    float s = pow(abs(cos(a*L(lkSpikeN)*0.5 + t*0.3)), 6.0);
    r *= 1.0 - clamp(L(lkSpikes)*R, 0.0, 1.5)*0.55*s*smoothstep(0.0, 0.25, r);
    uv = vec2(cos(a), sin(a))*r/vec2(asp, 1.0) + 0.5;
  }
  if(L(lkDeform) > 0.0){
    vec2 q = uv*vec2(asp, 1.0)*L(lkDefScale); float ts = t*L(lkDefSpeed);
    uv += (vec2(fb(q + ts), fb(q + vec2(5.2, 1.3) - ts)) - 0.5)*L(lkDeform)*0.3*R;
  }
  if(L(lkWave) > 0.0) uv.x += sin(uv.y*18.0 + t*2.5)*L(lkWave)*0.035*R;
  if(L(lkGlitch) > 0.0){
    float st = floor(uBeats*2.0); vec2 cell = floor(uv*vec2(6.0, 12.0));
    if(h12(cell + st*1.7) < L(lkGlitch)*0.45*R) uv += vec2(h12(cell + st + 3.1) - 0.5, (h12(cell + st + 9.4) - 0.5)*0.3)*0.25;
  }
  if(L(lkSlice) > 0.0){
    float row = floor(uv.y*48.0), ft = floor(t*10.0);
    uv.x += (h12(vec2(row, ft)) - 0.5)*L(lkSlice)*0.2*R*step(0.6, h12(vec2(row*1.3, ft + 2.0)));
  }
  if(L(lkPixel) > 0.0){ float n = mix(420.0, 10.0, sqrt(L(lkPixel))); vec2 g = vec2(n*asp, n); uv = (floor(uv*g) + 0.5)/g; }
  vec4 c = texture(uTex, uv);
  float rs = L(lkRgb)*0.014*R;
  if(rs > 0.0){ c.r = texture(uTex, uv + vec2(rs, 0.0)).r; c.b = texture(uTex, uv - vec2(rs, 0.0)).b; }
  vec3 col = c.rgb;
  // hue shift (YIQ rotation), saturation, contrast, exposure
  if(L(lkShift) > 0.0){
    float a = L(lkShift)*6.2831853, ca = cos(a), sa = sin(a);
    vec3 y = mat3(0.299, 0.596, 0.211, 0.587, -0.274, -0.523, 0.114, -0.322, 0.312)*col;
    y.yz = vec2(y.y*ca - y.z*sa, y.y*sa + y.z*ca);
    col = mat3(1.0, 1.0, 1.0, 0.956, -0.272, -1.106, 0.621, -0.647, 1.703)*y;
  }
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(lum), col, L(lkSat));
  col = (col - 0.5*c.a)*L(lkContrast) + 0.5*c.a;
  col = max(col*L(lkBright), 0.0);
  int md = int(L(lkMode) + 0.5);
  if(md > 0){
    float l = clamp(dot(col, vec3(0.299, 0.587, 0.114)), 0.0, 1.0);
    vec3 m = col;
    if(md == 1) m = grad3(l);
    else if(md == 2) m = mix(uLC[0]*0.25, uLC[2], l);
    else if(md == 3) m = col*uLC[0]*1.6;
    else if(md == 4) m = vec3(c.a) - clamp(col, 0.0, 1.0);
    else if(md == 5) m = vec3(l);
    col = mix(col, m, L(lkMix));
  }
  if(L(lkPoster) > 0.0){ float n = mix(24.0, 2.0, L(lkPoster)); col = floor(col*n + 0.5)/n; }
  if(L(lkScan) > 0.0) col *= 1.0 - L(lkScan)*0.6*step(0.5, fract(gl_FragCoord.y/3.0));
  if(L(lkVignette) > 0.0){ vec2 d = (vUv - 0.5)*vec2(asp, 1.0); col *= 1.0 - L(lkVignette)*smoothstep(0.25, 0.95, length(d)); }
  if(L(lkGrain) > 0.0){
    vec2 gp = floor(gl_FragCoord.xy/L(lkGrainSize));
    float g = h12(gp + fract(t*13.7)*vec2(91.0, 37.0)) - 0.5;
    col += g*L(lkGrain)*0.5*R*mix(1.0, 0.6, lum);
  }
  fragColor = vec4(max(col, 0.0), c.a);
}`.replace(/L\((lk\w+)\)/g, (_, k) => `uL[${IDX[k]}]`);

// val(key) gives the current value of a look param (with its modulation)
export function lookActive(val) {
  for (const d of LIVE) { const v = val(d.key); if (v !== undefined && Math.abs(v - d.value) > 1e-4) return true; }
  return false;
}
export function lookProgram(gl, prev) { return prev || new Program(gl, FULLSCREEN_VS, FS, 'look'); }
const U = new Float32Array(LOOK_PARAMS.length), C = new Float32Array(9);
export function lookUniforms(val) {
  LOOK_PARAMS.forEach((d, i) => { const v = val(d.key); U[i] = v === undefined ? d.value : v; });
  for (let j = 0; j < 3; j++) hsv(U[IDX[`lkC${j + 1}Hue`]], U[IDX[`lkC${j + 1}Sat`]], U[IDX[`lkC${j + 1}Bright`]], C, j * 3);
  return { U, C };
}
