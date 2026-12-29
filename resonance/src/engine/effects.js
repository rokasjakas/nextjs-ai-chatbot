import { EXTRA_EFFECTS } from './fx-extra.js';
import { NEON_ECHO } from './fx-neon.js';
import { BLOCK_BURST } from './fx-blocks.js';
import { COMIC_HITS } from './fx-comic.js';
import { BG_REMOVE } from './fx-bgremove.js';
import { SLICE_CHASE, SLICE_BUMP } from './fx-slices.js';
import { WATER } from './fx-water.js';
import { SLICE_TRACER } from './fx-tracer.js';
// Layer effects. Each effect samples uTex (layer so far). Feedback effects also get uPrev (own history).
export const FX_PRELUDE = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uTex, uPrev;
uniform vec2 uRes;
uniform float uTime, uBass, uMid, uHigh, uLevel, uBeat;
uniform float uKick, uKickN, uBeats, uEnergy, uTone, uDrop;
uniform float uP[24];
uniform vec2 uCol; // saturation x brightness of the effect's hue-only colour (1, 1 = full colour)
#define PI 3.14159265
#define TAU 6.2831853
mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }
vec3 rgb2hsv(vec3 c){ vec4 K=vec4(0.,-1./3.,2./3.,-1.); vec4 p=mix(vec4(c.bg,K.wz),vec4(c.gb,K.xy),step(c.b,c.g));
  vec4 q=mix(vec4(p.xyw,c.r),vec4(c.r,p.yzx),step(p.x,c.r)); float d=q.x-min(q.w,q.y); float e=1e-10;
  return vec3(abs(q.z+(q.w-q.y)/(6.*d+e)),d/(q.x+e),q.x); }
vec3 hsv2rgb(vec3 c){ vec3 p=abs(fract(c.xxx+vec3(1.,2./3.,1./3.))*6.-3.); return c.z*mix(vec3(1.),clamp(p-1.,0.,1.),c.y); }
vec4 tx(vec2 uv){ return texture(uTex, uv); }
float luma(vec3 c){ return dot(c, vec3(0.299,0.587,0.114)); }
float hash(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float hash1(float n){ return fract(sin(n)*43758.5453); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
`;

const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });

export const EFFECTS = [
  {
    id: 'feedback', name: 'Feedback', feedback: true,
    params: [P('amount', 'Amount', 0, 0.99, 0.85), P('zoom', 'Zoom', 0.9, 1.1, 1.02), P('rotate', 'Rotate', -0.1, 0.1, 0.01), P('hue', 'Hue drift', 0, 0.1, 0.01)],
    frag: `void main(){ vec4 c = tx(vUv);
      vec2 p = (vUv-0.5); p.x *= uRes.x/uRes.y; p = rot(uP[2])*p/uP[1]; p.x /= uRes.x/uRes.y; p += 0.5;
      vec4 prev = texture(uPrev, p);
      vec3 h = rgb2hsv(prev.rgb); h.x = fract(h.x+uP[3]); prev.rgb = hsv2rgb(h);
      prev *= uP[0] * step(0.0, p.x)*step(p.x,1.0)*step(0.0,p.y)*step(p.y,1.0);
      vec4 o; o.rgb = c.rgb*c.a + prev.rgb*(1.0-c.a*0.5); o.a = max(c.a, prev.a);
      fragColor = clamp(o,0.0,1.0); }`,
  },
  {
    id: 'kaleido', name: 'Kaleidoscope',
    params: [P('segments', 'Segments', 2, 24, 6, { int: true }), P('rotate', 'Rotation', 0, 1, 0, { motion: true }), P('zoom', 'Zoom', 0.2, 3, 1)],
    frag: `void main(){ vec2 p = vUv-0.5; p.x *= uRes.x/uRes.y;
      float r = length(p)/uP[2]; float a = atan(p.y,p.x) + uP[1]*TAU;
      float seg = TAU/uP[0]; a = mod(a, seg); a = abs(a - seg*0.5);
      vec2 q = vec2(cos(a),sin(a))*r; q.x /= uRes.x/uRes.y;
      fragColor = tx(fract(q+0.5)); }`,
  },
  {
    id: 'mirror', name: 'Mirror',
    params: [P('mode', 'Mode', 0, 3, 0, { int: true, options: [[0, 'Horizontal'], [1, 'Vertical'], [2, 'Quad'], [3, 'Flip H']] })],
    frag: `void main(){ vec2 uv = vUv; int m = int(uP[0]+0.5);
      if(m==0||m==2) uv.x = uv.x>0.5 ? 1.0-uv.x : uv.x;
      if(m==1||m==2) uv.y = uv.y>0.5 ? 1.0-uv.y : uv.y;
      if(m==3) uv.x = 1.0-uv.x;
      fragColor = tx(uv); }`,
  },
  {
    id: 'rgbshift', name: 'RGB Shift',
    params: [P('amount', 'Amount', 0, 0.05, 0.008), P('angle', 'Angle', 0, 1, 0, { motion: true })],
    frag: `void main(){ vec2 d = vec2(cos(uP[1]*TAU), sin(uP[1]*TAU))*uP[0];
      vec4 r = tx(vUv+d), g = tx(vUv), b = tx(vUv-d);
      fragColor = vec4(r.r, g.g, b.b, max(max(r.a,g.a),b.a)); }`,
  },
  {
    id: 'pixelate', name: 'Pixelate',
    params: [P('size', 'Cell size', 1, 100, 12)],
    frag: `void main(){ vec2 cells = uRes/uP[0]; vec2 uv = (floor(vUv*cells)+0.5)/cells; fragColor = tx(uv); }`,
  },
  {
    id: 'color', name: 'Color Adjust',
    params: [P('hue', 'Hue', -0.5, 0.5, 0), P('sat', 'Saturation', 0, 2, 1), P('bright', 'Brightness', 0, 2, 1), P('contrast', 'Contrast', 0, 2, 1)],
    frag: `void main(){ vec4 c = tx(vUv); vec3 h = rgb2hsv(c.rgb); h.x = fract(h.x+uP[0]); h.y *= uP[1];
      vec3 o = hsv2rgb(h)*uP[2]; o = (o-0.5)*uP[3]+0.5; fragColor = vec4(clamp(o,0.0,1.0), c.a); }`,
  },
  {
    id: 'invert', name: 'Invert',
    params: [P('amount', 'Amount', 0, 1, 1)],
    frag: `void main(){ vec4 c = tx(vUv); fragColor = vec4(mix(c.rgb, 1.0-c.rgb, uP[0]), c.a); }`,
  },
  {
    id: 'edge', name: 'Edge Detect',
    params: [P('strength', 'Strength', 0, 5, 2), P('mix', 'Mix original', 0, 1, 0)],
    frag: `void main(){ vec2 e = 1.0/uRes;
      float tl=luma(tx(vUv+vec2(-e.x,e.y)).rgb), t=luma(tx(vUv+vec2(0,e.y)).rgb), tr=luma(tx(vUv+e).rgb);
      float l=luma(tx(vUv-vec2(e.x,0)).rgb), r=luma(tx(vUv+vec2(e.x,0)).rgb);
      float bl=luma(tx(vUv-e).rgb), b=luma(tx(vUv-vec2(0,e.y)).rgb), br=luma(tx(vUv+vec2(e.x,-e.y)).rgb);
      float gx = -tl-2.0*l-bl+tr+2.0*r+br, gy = -tl-2.0*t-tr+bl+2.0*b+br;
      float g = length(vec2(gx,gy))*uP[0]; vec4 c = tx(vUv);
      fragColor = vec4(mix(vec3(g)*normalize(c.rgb+0.3), c.rgb, uP[1]), max(c.a*uP[1], clamp(g,0.0,1.0))); }`,
  },
  {
    id: 'blur', name: 'Blur',
    params: [P('radius', 'Radius', 0, 20, 4)],
    frag: `void main(){ vec4 s = vec4(0); float w = 0.0; vec2 e = uP[0]/uRes;
      for(int x=-3;x<=3;x++) for(int y=-3;y<=3;y++){ float k = exp(-float(x*x+y*y)/8.0); s += tx(vUv+vec2(x,y)*e/1.5)*k; w += k; }
      fragColor = s/w; }`,
  },
  {
    id: 'glow', name: 'Glow / Bloom',
    params: [P('threshold', 'Threshold', 0, 1, 0.5), P('intensity', 'Intensity', 0, 4, 1.2), P('radius', 'Radius', 1, 30, 10)],
    frag: `void main(){ vec4 c = tx(vUv); vec3 s = vec3(0); float w = 0.0; vec2 e = uP[2]/uRes;
      for(int i=0;i<24;i++){ float a = float(i)*2.39996; float r = sqrt(float(i)/24.0);
        vec2 o = vec2(cos(a),sin(a))*r*e*3.0; vec3 t = tx(vUv+o).rgb;
        s += max(t-uP[0],0.0); w += 1.0; }
      s /= w; vec3 o = c.rgb + s*uP[1]*2.0;
      fragColor = vec4(o, max(c.a, clamp(luma(s)*uP[1]*2.0,0.0,1.0))); }`,
  },
  {
    id: 'wave', name: 'Wave Distort',
    params: [P('amp', 'Amplitude', 0, 0.1, 0.02), P('freq', 'Frequency', 1, 50, 10), P('speed', 'Speed', 0, 10, 2, { integrate: true })],
    frag: `void main(){ vec2 uv = vUv; uv.x += sin(uv.y*uP[1]+uP[2])*uP[0]; uv.y += cos(uv.x*uP[1]*0.7+uP[2])*uP[0]*0.5;
      fragColor = tx(uv); }`,
  },
  {
    id: 'posterize', name: 'Posterize',
    params: [P('levels', 'Levels', 2, 16, 4, { int: true })],
    frag: `void main(){ vec4 c = tx(vUv); fragColor = vec4(floor(c.rgb*uP[0]+0.5)/uP[0], c.a); }`,
  },
  {
    id: 'tile', name: 'Tile',
    params: [P('x', 'Tiles X', 1, 12, 2, { int: true }), P('y', 'Tiles Y', 1, 12, 2, { int: true }), P('mirror', 'Mirror tiles', 0, 1, 1, { int: true })],
    frag: `void main(){ vec2 uv = vUv*vec2(uP[0],uP[1]); vec2 id = floor(uv); uv = fract(uv);
      if(uP[2]>0.5){ if(mod(id.x,2.0)>0.5) uv.x = 1.0-uv.x; if(mod(id.y,2.0)>0.5) uv.y = 1.0-uv.y; }
      fragColor = tx(uv); }`,
  },
  {
    id: 'lumakey', name: 'Luma Key',
    params: [P('threshold', 'Threshold', 0, 1, 0.1), P('soft', 'Softness', 0, 0.5, 0.1), P('invert', 'Invert', 0, 1, 0, { int: true })],
    frag: `void main(){ vec4 c = tx(vUv); float l = luma(c.rgb); if(uP[2]>0.5) l = 1.0-l;
      float a = smoothstep(uP[0], uP[0]+uP[1]+1e-4, l); fragColor = vec4(c.rgb, c.a*a); }`,
  },
  {
    id: 'chromakey', name: 'Chroma Key',
    params: [P('hue', 'Key hue', 0, 1, 0.33), P('tol', 'Tolerance', 0, 0.5, 0.1), P('soft', 'Softness', 0, 0.3, 0.05)],
    frag: `void main(){ vec4 c = tx(vUv); vec3 h = rgb2hsv(c.rgb); float d = abs(fract(h.x-uP[0]+0.5)-0.5);
      float a = smoothstep(uP[1], uP[1]+uP[2]+1e-4, d) + (1.0-smoothstep(0.15,0.3,h.y));
      fragColor = vec4(c.rgb, c.a*clamp(a,0.0,1.0)); }`,
  },
  {
    id: 'vignette', name: 'Vignette',
    params: [P('amount', 'Amount', 0, 2, 0.8), P('size', 'Size', 0.1, 1.5, 0.7)],
    frag: `void main(){ vec4 c = tx(vUv); float d = length(vUv-0.5)*1.414; float v = smoothstep(uP[1], uP[1]-0.5, d);
      fragColor = vec4(c.rgb*mix(1.0, v, uP[0]), c.a); }`,
  },
  {
    id: 'zoomblur', name: 'Zoom Blur',
    params: [P('strength', 'Strength', 0, 0.3, 0.08)],
    frag: `void main(){ vec4 s = vec4(0); vec2 d = (vUv-0.5);
      for(int i=0;i<16;i++){ float k = float(i)/15.0; s += tx(vUv - d*k*uP[0]); }
      fragColor = s/16.0; }`,
  },
];

EFFECTS.push(...EXTRA_EFFECTS, BG_REMOVE, NEON_ECHO, COMIC_HITS, BLOCK_BURST, SLICE_CHASE, SLICE_BUMP, SLICE_TRACER, WATER);
export const EFFECT_MAP = Object.fromEntries(EFFECTS.map((e) => [e.id, e]));
