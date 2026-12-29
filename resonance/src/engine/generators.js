import { EXTRA_GENERATORS } from './gen-extra.js';
import { VIDEO_GENERATORS } from './gen-video.js';
import { VIDEO_GENERATORS_2 } from './gen-video2.js';
import { VIDEO_GENERATORS_3 } from './gen-video3.js';
import { VIDEO_GENERATORS_4, PIXEL_TYPO_GENERATOR } from './gen-video4.js';
import { VIDEO_GENERATORS_5, SKULL_MACRO_GENERATOR } from './gen-video5.js';
import { VIDEO_GENERATORS_6 } from './gen-video6.js';
import { SLIME_GENERATOR } from './gen-slime.js';
import { DOTCLOTH_GENERATOR } from './gen-dotcloth.js';
import { COLONIES_GENERATOR } from './gen-colonies.js';
import { FOLDS_GENERATOR } from './gen-folds.js';
import { LUMEN_GENERATOR } from './gen-lumen.js';
import { FUR_GENERATOR } from './gen-fur.js';
import { STREET_GENERATOR } from './gen-street.js';
import { EYES3D_GENERATOR } from './gen-eyes3d.js';
import { PCWALK_GENERATOR } from './gen-pcwalk.js';
import { CITY_GENERATOR } from './gen-city.js';
import { CHROME_TOTEM_GENERATOR } from './gen-chrome.js';
import { SHOWCASE_GENERATOR, SKIN_COLLAGE_GENERATOR, SMOKE_DANCER_GENERATOR, GHOST_RING_GENERATOR, EMBER_HEAD_GENERATOR } from './gen-model.js';
import { BUST_MASKS_GENERATOR } from './gen-bustmasks.js';
import { OBJECT_ENGINE_GENERATOR } from './gen-object.js';
import { PARTICLE_ENGINE_GENERATOR, FIRE_ENGINE_GENERATOR } from './engines-a.js';
import { LIQUID_ENGINE_GENERATOR, CUBES_ENGINE_GENERATOR, OCEAN_ENGINE_GENERATOR } from './engines-b.js';
import { SWARM_GENERATOR } from './particles.js';
import { FOAM_GENERATOR } from './foam.js';
import { FACE_GENERATOR } from './face.js';
import { DFACE_GENERATOR } from './dface.js';
import { FLUID_GENERATOR } from './fluid.js';
import { BODY_GENERATOR, PAPER_GENERATOR } from './body3d.js';
import { HAND_GENERATOR } from './hand.js';
import { SIM_GENERATORS } from './gen-sim.js';
import { OPART_GENERATOR } from './gen-opart.js';
import { MODEL_NAMES, onModelsChanged } from './models3d.js';
// Generative GLSL sources. Each generator gets the common prelude + uP[0..7] mapped from its params.
export const PRELUDE = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform vec2 uRes;
uniform float uTime, uBass, uMid, uHigh, uLevel, uBeat, uPhase;
// uKick: seconds since the last detected beat, uKickN: beat counter, uBeats: tempo clock in beats,
// uEnergy: slow loudness, uTone: 0 bassy .. 1 bright sound, uDrop: 1 right after a drop then decays
uniform float uKick, uKickN, uBeats, uEnergy, uTone, uDrop;
uniform sampler2D uSpec, uWave;
uniform float uP[24];
uniform float uGB[4];   // levels of the "Graphic" (spectrum range) choices of this generator's reacts-to lists
#define PI 3.14159265
#define TAU 6.2831853
float hash(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float hash1(float n){ return fract(sin(n)*43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float v=0.0, a=0.5; for(int i=0;i<5;i++){ v+=a*noise(p); p=p*2.03+vec2(1.7,9.2); a*=0.5; } return v; }
mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }
vec3 hsv(float h, float s, float v){ vec3 k = clamp(abs(mod(h*6.0+vec3(0,4,2),6.0)-3.0)-1.0,0.0,1.0); return v*mix(vec3(1.0),k,s); }
// a colour of the generator's own list: ck = what its saturation / brightness take away (0, 0 = nothing)
uniform vec2 uCK[24];
vec3 hsvk(float h, float s, float v, vec2 ck){ return hsv(h, s*(1.0 - ck.x), v*(1.0 - ck.y)); }
vec3 pal(float t, float hue){ return 0.5+0.5*cos(TAU*(t+vec3(0.0,0.33,0.67)+hue)); }
float spec(float x){ return texture(uSpec, vec2(clamp(x,0.0,1.0),0.5)).r; }
float wave(float x){ return texture(uWave, vec2(clamp(x,0.0,1.0),0.5)).r*2.0-1.0; }
vec2 centered(){ vec2 p = vUv*2.0-1.0; p.x *= uRes.x/uRes.y; return p; }
`;

// saturation x brightness of the hue-only colours of a param set (1, 1 = untouched)
export function genHSB(params, m, out) {
  let s = 1, b = 1;
  for (const k in params) { const p = params[k]; if (p.vSat) s *= p.vSat.evaluate(m); if (p.vBright) b *= p.vBright.evaluate(m); }
  out[0] = s; out[1] = b; return out;
}

// the hue-only colours whose saturation / brightness were changed: [[hue, sat, bright], ...] (max 4).
// Applied only to the pixels of that hue, so a white / grey colour does not wash out the rest of the picture.
// done: colours that were already applied where the generator draws them. The other colours of the list come along
// unchanged, so that every pixel goes to the colour it is nearest to. An empty list = nothing to do.
export function genHSBList(params, m, done) {
  const out = []; let need = false;
  for (const k in params) {
    const p = params[k]; if (!p.color) continue;
    const use = !done?.has(k), s = use && p.vSat ? p.vSat.evaluate(m) : 1, b = use && p.vBright ? p.vBright.evaluate(m) : 1;
    const on = s < 0.999 || b < 0.999; if (on) need = true;
    if (on) out.unshift([p.evaluate(m), s, b]); else out.push([p.evaluate(m), 1, 1]);
  }
  return need ? out.slice(0, 8) : [];
}
// generators with several colours: every hsv(...) of a colour takes that colour's own saturation / brightness, so
// a white, grey or dark colour changes exactly the details it paints. g.ownCol = the colours handled that way.
function ownColors(g) {
  if (!g.frag) return;
  const hues = (g.params || []).map((p, i) => [p, i]).filter(([p]) => !p.options && p.min === 0 && p.max === 1 && /hue/i.test(p.key + ' ' + p.label));
  if (hues.length < 2) return;
  let s = g.frag, at = 0;
  while ((at = s.indexOf('hsv(', at)) >= 0) {
    if (/\w/.test(s[at - 1] || ' ') || /vec3\s+$/.test(s.slice(0, at))) { at += 4; continue; }
    let d = 0, i = at + 3, comma = -1;
    for (; i < s.length; i++) { const c = s[i]; if (c === '(') d++; else if (c === ')' && --d === 0) break; else if (c === ',' && d === 1 && comma < 0) comma = i; }
    const h = s.slice(at + 4, comma), own = hues.filter(([, n]) => h.includes(`uP[${n}]`));
    if (own.length === 1) s = s.slice(0, at) + 'hsvk(' + s.slice(at + 4, i) + `, uCK[${own[0][1]}])` + s.slice(i + 1);
    at += 4;
  }
  g.frag = s; g.ownCol = new Set(hues.filter(([, n]) => s.includes(`uCK[${n}]`)).map(([p]) => p.key));
}

const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const HUE = (v = 0) => P('hue', 'Hue', 0, 1, v);

export const GENERATORS = [
  {
    id: 'plasma', name: 'Plasma',
    params: [P('scale', 'Scale', 0.5, 10, 3), HUE(0), P('sat', 'Saturation', 0, 1, 0.9), P('warp', 'Audio warp', 0, 2, 0.8)],
    frag: `void main(){ vec2 p = centered()*uP[0];
      float t = uTime;
      float v = sin(p.x+t) + sin(p.y*1.3-t*0.7) + sin((p.x+p.y)*0.7+t*0.5) + sin(length(p+vec2(sin(t*0.3),cos(t*0.4)))*2.0 - t);
      v += uBass*uP[3]*sin(length(p)*3.0 - t*4.0);
      vec3 c = mix(vec3(dot(pal(v*0.25,uP[1]),vec3(0.333))), pal(v*0.25, uP[1]), uP[2]);
      fragColor = vec4(c*(0.7+0.5*uLevel),1.0); }`,
  },
  {
    id: 'tunnel', name: 'Tunnel',
    params: [P('twist', 'Twist', -2, 2, 0.4), P('rings', 'Rings', 1, 30, 8), HUE(0.6), P('glow', 'Glow', 0, 3, 1)],
    frag: `void main(){ vec2 p = centered();
      float r = length(p), a = atan(p.y,p.x);
      float z = 1.0/(r+0.05) + uTime*2.0;
      float u = a/TAU + uP[0]*z*0.1;
      float rings = abs(sin(z*uP[1]*0.25*PI));
      float seg = abs(sin(u*TAU*6.0));
      float v = smoothstep(0.7,1.0,rings)*0.8 + smoothstep(0.85,1.0,seg)*0.4*uMid;
      vec3 c = hsv(uP[2] + z*0.02 + uBass*0.1, 0.8, 1.0) * v * uP[3];
      c += hsv(uP[2]+0.5,0.6,1.0) * uBeat * smoothstep(0.6,0.0,r)*0.4;
      c *= smoothstep(0.0,0.4,r);
      fragColor = vec4(c,1.0); }`,
  },
  {
    id: 'fractal', name: 'Kali Fractal',
    params: [P('zoom', 'Zoom', 0.2, 3, 1), P('fold', 'Fold', 0.3, 1.2, 0.75), HUE(0.1), P('bright', 'Brightness', 0.2, 3, 1.2)],
    frag: `void main(){ vec2 p = centered()/uP[0];
      p *= rot(uTime*0.1);
      vec3 z = vec3(p, 0.3+0.2*sin(uTime*0.2));
      float acc = 0.0; float prev = 0.0;
      for(int i=0;i<18;i++){ z = abs(z)/dot(z,z) - (uP[1] + uBass*0.08);
        float m = length(z); acc += exp(-abs(m-prev)*3.0); prev = m; }
      acc /= 18.0;
      vec3 c = pal(acc*1.5 + uTime*0.05, uP[2]) * pow(acc,1.5) * uP[3]*3.0;
      fragColor = vec4(c*(0.6+0.6*uLevel),1.0); }`,
  },
  {
    id: 'radial', name: 'Radial Spectrum',
    params: [P('radius', 'Radius', 0.05, 0.9, 0.35), P('height', 'Bar height', 0.05, 1.5, 0.6), HUE(0.8), P('thick', 'Thickness', 0.1, 1, 0.6)],
    frag: `void main(){ vec2 p = centered();
      float r = length(p); float a = atan(p.y,p.x);
      float x = abs(a)/PI; // mirrored
      float bars = 96.0; float id = floor(x*bars)/bars;
      float s = spec(id*0.8);
      float inner = uP[0]*(1.0+uBass*0.15);
      float outer = inner + s*uP[1];
      float cell = fract(x*bars);
      float bar = step(inner,r)*step(r,outer)*step(abs(cell-0.5), uP[3]*0.5);
      float ring = smoothstep(0.012,0.0,abs(r-inner+0.01));
      vec3 c = hsv(uP[2]+id*0.4, 0.85, 1.0);
      float al = max(bar, ring);
      fragColor = vec4(c*al + vec3(ring)*0.3, al); }`,
  },
  {
    id: 'bars', name: 'Spectrum Bars',
    params: [P('count', 'Bars', 8, 128, 48, { int: true }), P('gap', 'Gap', 0, 0.9, 0.3), HUE(0.0), P('mirror', 'Mirror', 0, 1, 1, { int: true })],
    frag: `void main(){ vec2 uv = vUv;
      float x = uv.x; if(uP[3]>0.5) x = abs(x*2.0-1.0);
      float n = uP[0]; float id = floor(x*n)/n; float cell = fract(x*n);
      float s = pow(spec(id*0.85+0.02), 1.4);
      float y = uP[3]>0.5 ? abs(uv.y*2.0-1.0) : uv.y;
      float bar = step(y, s) * step(uP[1]*0.5, cell) * step(cell, 1.0-uP[1]*0.5);
      float peak = smoothstep(0.02,0.0,abs(y-s))*step(uP[1]*0.5, cell)*step(cell,1.0-uP[1]*0.5);
      vec3 c = hsv(uP[2] + id*0.5 + y*0.2, 0.8, 1.0);
      float al = max(bar,peak);
      fragColor = vec4(c*al, al); }`,
  },
  {
    id: 'scope', name: 'Oscilloscope',
    params: [P('amp', 'Amplitude', 0.1, 2, 0.8), P('thick', 'Thickness', 0.001, 0.05, 0.006), HUE(0.45), P('glow', 'Glow', 0, 2, 1)],
    frag: `void main(){ vec2 uv = vUv;
      float w = wave(uv.x)*uP[0]*0.5;
      float d = abs(uv.y-0.5-w);
      float line = smoothstep(uP[1], 0.0, d);
      float glow = uP[3]*0.02/(d+0.02)*0.3;
      vec3 c = hsv(uP[2]+uv.x*0.2, 0.7, 1.0);
      float al = clamp(line+glow*(0.5+uLevel),0.0,1.0);
      fragColor = vec4(c*al, al); }`,
  },
  {
    id: 'blob', name: 'Raymarch Blob',
    params: [P('disp', 'Displacement', 0, 1, 0.4), HUE(0.55), P('freq', 'Frequency', 1, 10, 4), P('rim', 'Rim light', 0, 3, 1.2)],
    frag: `float map(vec3 p){
      p.xz *= rot(uTime*0.4); p.xy *= rot(uTime*0.27);
      float d = length(p) - (0.9 + uBass*0.25);
      d += sin(p.x*uP[2]+uTime)*sin(p.y*uP[2]+uTime*1.3)*sin(p.z*uP[2])*uP[0]*(0.4+uMid);
      return d*0.6; }
    void main(){ vec2 p = centered();
      vec3 ro = vec3(0,0,3.2), rd = normalize(vec3(p,-1.6));
      float t=0.0; float hit=0.0;
      for(int i=0;i<64;i++){ float d = map(ro+rd*t); if(d<0.002){hit=1.0;break;} t+=d; if(t>8.0)break; }
      vec3 col = vec3(0);
      if(hit>0.5){ vec3 pos = ro+rd*t; vec2 e = vec2(0.002,0);
        vec3 n = normalize(vec3(map(pos+e.xyy)-map(pos-e.xyy), map(pos+e.yxy)-map(pos-e.yxy), map(pos+e.yyx)-map(pos-e.yyx)));
        float diff = max(dot(n, normalize(vec3(0.6,0.8,0.5))),0.0);
        float rim = pow(1.0-max(dot(n,-rd),0.0), 3.0)*uP[3];
        col = hsv(uP[1]+dot(n,vec3(0.1,0.2,0.0)), 0.7, 1.0)*(0.15+diff*0.8) + hsv(uP[1]+0.3,0.5,1.0)*rim*(0.6+uHigh); }
      fragColor = vec4(col, hit); }`,
  },
  {
    id: 'voronoi', name: 'Voronoi Cells',
    params: [P('scale', 'Scale', 1, 20, 6), P('edge', 'Edge', 0.01, 0.3, 0.06), HUE(0.3), P('pulse', 'Pulse', 0, 2, 1)],
    frag: `void main(){ vec2 p = centered()*uP[0]*0.5;
      vec2 i = floor(p), f = fract(p); float d1=8.0, d2=8.0; vec2 idm;
      for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y); vec2 o = vec2(hash(i+g), hash(i+g+7.7));
        o = 0.5+0.45*sin(uTime*0.8 + TAU*o); float d = length(g+o-f);
        if(d<d1){ d2=d1; d1=d; idm=i+g; } else if(d<d2) d2=d; }
      float edge = smoothstep(uP[1], 0.0, d2-d1);
      float h = hash(idm);
      float act = step(1.0-uBeat*uP[3]*0.6, h);
      vec3 c = hsv(uP[2]+h*0.3, 0.7, 0.15+0.6*h*uMid + act) + edge*hsv(uP[2]+0.5,0.4,1.0);
      fragColor = vec4(c,1.0); }`,
  },
  {
    id: 'stars', name: 'Starfield Warp',
    params: [P('density', 'Density', 0.1, 1, 0.5), P('boost', 'Audio boost', 0, 4, 2), HUE(0.6), P('trail', 'Streak', 0, 1, 0.5)],
    frag: `void main(){ vec2 p = centered(); vec3 c = vec3(0);
      for(float l=0.0;l<4.0;l++){
        float z = fract(l*0.25 + uTime*0.15*(1.0+uBass*uP[1]));
        float sc = mix(18.0, 0.5, z);
        vec2 q = p*sc + l*13.1;
        vec2 id = floor(q); vec2 g = fract(q)-0.5;
        float h = hash(id+l);
        if(h > uP[0]) continue;
        vec2 o = vec2(hash(id*1.7), hash(id*3.1))-0.5;
        vec2 dir = normalize(p+1e-4);
        vec2 dd = g-o*0.6; float along = dot(dd, dir); float perp = length(dd - dir*along);
        float s = smoothstep(0.06*z, 0.0, perp) * smoothstep(0.5*uP[3]*z+0.02, 0.0, abs(along));
        c += hsv(uP[2]+h*0.2, 0.5, 1.0)*s*z*2.0*(0.6+uHigh);
      }
      fragColor = vec4(c, clamp(max(c.r,max(c.g,c.b)),0.0,1.0)); }`,
  },
  {
    id: 'synth', name: 'Retro Grid',
    params: [P('horizon', 'Horizon', 0.3, 0.7, 0.5), P('grid', 'Grid density', 2, 20, 8), HUE(0.85), P('sun', 'Sun size', 0, 0.5, 0.25)],
    frag: `void main(){ vec2 uv = vUv; vec2 p = centered(); vec3 c = vec3(0);
      float hz = uP[0];
      if(uv.y < hz){ float y = (hz-uv.y); float z = 0.3/y; float x = p.x*z;
        z += uTime*2.0;
        float gx = abs(fract(x*uP[1]*0.25)-0.5), gz = abs(fract(z*uP[1]*0.1)-0.5);
        float g = smoothstep(0.04*z*0.3+0.01,0.0,gx) + smoothstep(0.04,0.0,gz)*(1.0+uBeat);
        c = hsv(uP[2],0.8,1.0)*g*smoothstep(0.0,0.3,y)*(0.6+uBass);
      } else {
        vec2 sp = vec2(p.x, uv.y-hz-0.15)/vec2(1.0,1.0);
        float r = length(vec2(p.x, (uv.y-hz-uP[3]*0.8)*uRes.y/uRes.x*2.0));
        float sun = smoothstep(uP[3]*(1.0+uBass*0.1), uP[3]*(1.0+uBass*0.1)-0.01, r);
        float stripes = step(0.5, fract((uv.y-hz)*40.0)) + step(0.15+ (uv.y-hz)*1.5, 0.0);
        sun *= mix(1.0, stripes, smoothstep(hz+uP[3]*0.8, hz, uv.y)*1.0);
        c = mix(hsv(uP[2]+0.1,0.9,1.0), hsv(uP[2]-0.15,0.9,1.0), (uv.y-hz)/(1.0-hz)*2.0)*sun;
        c += hsv(uP[2],0.8,0.25)*(1.0-uv.y);
      }
      fragColor = vec4(c,1.0); }`,
  },
  {
    id: 'flow', name: 'Noise Flow',
    params: [P('scale', 'Scale', 0.5, 8, 2.5), P('warp', 'Warp', 0, 4, 1.5), HUE(0.05), P('contrast', 'Contrast', 0.3, 3, 1.2)],
    frag: `void main(){ vec2 p = centered()*uP[0];
      float t = uTime*0.3;
      vec2 q = vec2(fbm(p+t), fbm(p+vec2(5.2,1.3)-t));
      vec2 r = vec2(fbm(p+uP[1]*q+vec2(1.7,9.2)+t*0.5+uBass), fbm(p+uP[1]*q+vec2(8.3,2.8)));
      float v = fbm(p+uP[1]*r);
      v = pow(clamp(v,0.0,1.0), uP[3]);
      vec3 c = pal(v + length(q)*0.5, uP[2]) * (v*1.6) * (0.7+0.6*uLevel);
      fragColor = vec4(c,1.0); }`,
  },
  {
    id: 'rings', name: 'Polygon Rings',
    params: [P('sides', 'Sides', 3, 12, 6, { int: true }), P('count', 'Rings', 1, 16, 6, { int: true }), HUE(0.7), P('thick', 'Thickness', 0.002, 0.08, 0.015)],
    frag: `float poly(vec2 p, float n){ float a = atan(p.x,p.y)+PI; float r = TAU/n; return cos(floor(0.5+a/r)*r-a)*length(p); }
    void main(){ vec2 p = centered(); float al = 0.0; vec3 c = vec3(0);
      for(float i=0.0;i<16.0;i++){ if(i>=uP[1]) break;
        float sz = fract(i/uP[1] + uTime*0.1)*1.6;
        vec2 q = p*rot(uTime*0.2*(mod(i,2.0)*2.0-1.0) + i*0.3);
        float d = abs(poly(q, uP[0]) - sz*(1.0+uBass*0.1));
        float l = smoothstep(uP[3]*(1.0+uBeat), 0.0, d) * smoothstep(0.0,0.2,sz) * smoothstep(1.6,1.2,sz);
        c += hsv(uP[2]+i*0.05, 0.7, 1.0)*l; al = max(al,l); }
      fragColor = vec4(c, al); }`,
  },
  {
    id: 'gradient', name: 'Gradient / Color',
    params: [P('hueA', 'Hue A', 0, 1, 0.6), P('hueB', 'Hue B', 0, 1, 0.9), P('angle', 'Angle', 0, 1, 0.25, { motion: true }), P('sat', 'Saturation', 0, 1, 0.8), P('bright', 'Brightness', 0, 1, 1)],
    frag: `void main(){ vec2 p = vUv-0.5; float a = uP[2]*TAU; float t = dot(p, vec2(cos(a),sin(a)))+0.5;
      vec3 c = mix(hsv(uP[0],uP[3],uP[4]), hsv(uP[1],uP[3],uP[4]), clamp(t,0.0,1.0));
      fragColor = vec4(c,1.0); }`,
  },
  {
    id: 'strobe', name: 'Beat Strobe',
    params: [P('decay', 'Decay', 0.1, 1, 0.5), HUE(0), P('sat', 'Saturation', 0, 1, 0), P('bpmSync', 'BPM sync', 0, 1, 0, { int: true }),
      { key: 'mode', label: 'Flashes on', min: 0, max: 4, value: 0, int: true, options: [[0, 'Beat (detected, or BPM sync)'], [1, 'Rate (free, flashes per second)'], [2, 'Rate in beats (follows the BPM)'], [3, 'Sound level (choose below)'], [4, 'Off – only the FLASH button']] },
      P('rate', 'Rate (flashes / s)', 0.25, 30, 4),
      { key: 'div', label: 'Rate in beats', min: 0, max: 6, value: 2, int: true, options: [[0, 'Every 4 beats'], [1, 'Every 2 beats'], [2, 'Every beat'], [3, '1/2 beat'], [4, '1/4 beat'], [5, '1/8 beat'], [6, '1/16 beat']] },
      { key: 'snd', label: 'Sound', min: 0, max: 5, value: 0, int: true, options: [[0, 'Bass'], [1, 'Mid'], [2, 'High'], [3, 'Level (all)'], [4, 'Kick hits'], [5, 'Graphic: pick on the spectrum…']] },
      P('thr', 'Sound threshold', 0, 1, 0.4), P('bump', 'FLASH (hold)', 0, 1, 0, { push: true }), P('duty', 'Flash shape (0 = sharp, 1 = soft)', 0, 1, 0)],
    frag: `void main(){
      int md = int(uP[4] + 0.5); float f = 0.0, dk = 1.0/uP[0]*3.0;
      if(md == 0) f = uP[3]>0.5 ? pow(1.0-uPhase, dk) : pow(uBeat, 1.0/uP[0]);
      else if(md == 1) f = pow(1.0 - fract(uTime*uP[5]), dk);
      else if(md == 2){ float mul = pow(2.0, uP[6] - 2.0); f = pow(1.0 - fract(uBeats*mul), dk); }
      else if(md == 3){ int si = int(uP[7] + 0.5); float b = si >= 6 ? uGB[min(si - 6, 3)] : si == 0 ? uBass : si == 1 ? uMid : si == 2 ? uHigh : si == 3 ? uLevel : exp(-uKick*6.0); f = smoothstep(uP[8], uP[8] + 0.12, b); }
      f = mix(f, smoothstep(0.0, 1.0, f), uP[10]);
      f = max(f, uP[9]);
      vec3 c = hsv(uP[1],uP[2],1.0)*f; fragColor = vec4(c, f); }`,
  },
];

GENERATORS.push(OPART_GENERATOR, OBJECT_ENGINE_GENERATOR, PARTICLE_ENGINE_GENERATOR, FIRE_ENGINE_GENERATOR, LIQUID_ENGINE_GENERATOR, CUBES_ENGINE_GENERATOR, OCEAN_ENGINE_GENERATOR, ...EXTRA_GENERATORS, ...VIDEO_GENERATORS, ...VIDEO_GENERATORS_2, ...VIDEO_GENERATORS_3, ...VIDEO_GENERATORS_4, PIXEL_TYPO_GENERATOR, ...VIDEO_GENERATORS_5, ...VIDEO_GENERATORS_6, SLIME_GENERATOR, DOTCLOTH_GENERATOR, COLONIES_GENERATOR, FOLDS_GENERATOR, LUMEN_GENERATOR, FUR_GENERATOR, SKULL_MACRO_GENERATOR, SHOWCASE_GENERATOR, SKIN_COLLAGE_GENERATOR, SMOKE_DANCER_GENERATOR, GHOST_RING_GENERATOR, EMBER_HEAD_GENERATOR, BUST_MASKS_GENERATOR, EYES3D_GENERATOR, STREET_GENERATOR, PCWALK_GENERATOR, CITY_GENERATOR, CHROME_TOTEM_GENERATOR, SWARM_GENERATOR, FOAM_GENERATOR, FACE_GENERATOR, DFACE_GENERATOR, FLUID_GENERATOR, BODY_GENERATOR, PAPER_GENERATOR, HAND_GENERATOR, ...SIM_GENERATORS);
GENERATORS.forEach(ownColors);
export const GENERATOR_MAP = Object.fromEntries(GENERATORS.map((g) => [g.id, g]));
// every "Model" list of every 3D generator follows the model library: an imported model appears in all of them
{
  const n0 = MODEL_NAMES.length, lists = [];
  for (const g of GENERATORS) for (const p of g.params || []) if (p.options && p.options.length === n0 && p.options[0][1] === MODEL_NAMES[0]) lists.push(p);
  onModelsChanged((t, i, e) => { for (const p of lists) { const o = p.options.find((x) => x[0] === i); if (o) o[1] = e.name; else { p.options.push([i, e.name]); p.max = Math.max(p.max, i); } } });
}

// Test pattern for mapping
export const TEST_PATTERN = PRELUDE + `void main(){ vec2 px = vUv*uRes; vec3 c = vec3(0.08);
  vec2 g = abs(fract(px/ (uRes.y/12.0))-0.5);
  float grid = smoothstep(0.48,0.5,max(g.x,g.y));
  c += grid*0.6;
  vec2 p = vUv-0.5; p.x *= uRes.x/uRes.y;
  float circ = smoothstep(0.004,0.0,abs(length(p)-0.42));
  c += circ*vec3(1.0,0.4,0.2);
  c += smoothstep(0.003,0.0,abs(p.x))*vec3(0.2,1,0.4) + smoothstep(0.003,0.0,abs(p.y))*vec3(0.2,1,0.4);
  float border = step(min(min(vUv.x,1.0-vUv.x), min(vUv.y,1.0-vUv.y))*uRes.y, 6.0);
  c = mix(c, vec3(1.0,0.9,0.1), border);
  c.rg += vUv*0.15;
  fragColor = vec4(c,1.0); }`;
