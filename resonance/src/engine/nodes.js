// Node patch system (TouchDesigner / Notch style).
// Image nodes render to their own texture (GPU); value nodes compute numbers each frame (CPU)
// and can drive any numeric parameter of any node through a wire.
import { makeParams, paramsToJSON, disposeParams, Param, SOUND_PARTS } from './params.js';
const PARTS2 = SOUND_PARTS.filter(([k]) => !['kick', 'snare', 'hat', 'bassline', 'melody', 'vocal'].includes(k));
import { PRELUDE, GENERATORS } from './generators.js';
import { LOOK_PARAMS } from './look.js';
import { fitFrom } from './slice-fit.js';
import { EFFECTS, FX_PRELUDE } from './effects.js';

const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]) });
// "Off" listed first; its value comes after the others, so saved patches keep their choice
const OFF = (d) => ({ ...d, max: d.options.length, options: [[d.options.length, 'Off'], ...d.options] });

const NODE_PRELUDE = PRELUDE + `
uniform sampler2D uIn0, uIn1, uIn2, uIn3, uIn4, uIn5, uIn6, uIn7;
uniform int uCount;
// sampler arrays cannot be indexed by a loop variable in GLSL ES 3.0, so select by hand
vec4 inN(int i, vec2 uv){
  if(i==0) return texture(uIn0,uv); if(i==1) return texture(uIn1,uv); if(i==2) return texture(uIn2,uv); if(i==3) return texture(uIn3,uv);
  if(i==4) return texture(uIn4,uv); if(i==5) return texture(uIn5,uv); if(i==6) return texture(uIn6,uv); return texture(uIn7,uv); }
uniform vec3 uC[4];
float luma(vec3 c){ return dot(c, vec3(0.299,0.587,0.114)); }
vec2 aspect(){ return vec2(uRes.x/uRes.y, 1.0); }
vec2 h2(vec2 p){ p = vec2(dot(p,vec2(127.1,311.7)), dot(p,vec2(269.5,183.3))); return -1.0+2.0*fract(sin(p)*43758.5453); }
float gnoise(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
  return mix(mix(dot(h2(i),f), dot(h2(i+vec2(1,0)),f-vec2(1,0)),u.x), mix(dot(h2(i+vec2(0,1)),f-vec2(0,1)), dot(h2(i+vec2(1,1)),f-vec2(1,1)),u.x),u.y); }
float fbmN(vec2 p, float oct, float t){ float v=0.0, a=0.5, n=0.0;
  for(int i=0;i<8;i++){ if(float(i)>=oct) break; v += a*gnoise(p + t*vec2(0.7,-0.4)*(1.0+float(i)*0.37)); n += a; p = rot(0.5)*p*2.02; a *= 0.5; }
  return v/n; }
`;

// ------------------------------------------------------------ image nodes
const IMAGE_NODES = [
  {
    type: 'noise', cat: 'Generate', label: 'Noise', inputs: [],
    help: 'Animated noise field (grayscale). Feed it into Ramp to give it colors.',
    params: [OPT('mode', 'Type', ['Smooth', 'Ridged', 'Billow', 'Cells', 'Warped']), P('scale', 'Scale', 0.2, 20, 3), P('detail', 'Detail', 1, 8, 5, { int: true }),
      P('speed', 'Speed', 0, 3, 0.3, { integrate: true }), P('seed', 'Seed', 0, 100, 0), P('contrast', 'Contrast', 0.2, 4, 1.2), P('x', 'Offset X', -4, 4, 0, { motion: true }), P('y', 'Offset Y', -4, 4, 0, { motion: true })],
    frag: `void main(){
      vec2 p = (vUv-0.5)*aspect()*uP[1] + vec2(uP[6],uP[7]) + uP[4]*vec2(13.17,7.73);
      float t = uP[3]; int m = int(uP[0]+0.5); float v;
      if(m==0) v = fbmN(p,uP[2],t)*1.3+0.5;
      else if(m==1) v = pow(1.0-abs(fbmN(p,uP[2],t))*1.8, 2.0);
      else if(m==2) v = abs(fbmN(p,uP[2],t))*2.2;
      else if(m==3){ vec2 i=floor(p), f=fract(p); float d=8.0;
        for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y); vec2 o=0.5+0.45*sin(t*2.0+TAU*vec2(hash(i+g),hash(i+g+3.1))); d=min(d,length(g+o-f)); }
        v = d; }
      else { vec2 q = vec2(fbmN(p,uP[2],t), fbmN(p+vec2(5.2,1.3),uP[2],t)); v = fbmN(p+3.0*q,uP[2],t*0.7)*1.4+0.5; }
      v = clamp((v-0.5)*uP[5]+0.5, 0.0, 1.0);
      fragColor = vec4(vec3(v),1.0); }`,
  },
  {
    type: 'shape', cat: 'Generate', label: 'Shape', inputs: [], colors: [['fill', 'Color', '#ffffff']],
    help: 'Vector shape with soft edges. Outline > 0 turns it into a ring/outline.',
    params: [OPT('shape', 'Shape', ['Circle', 'Square', 'Polygon', 'Star', 'Cross', 'Line']), P('size', 'Size', 0, 2, 0.5), P('soft', 'Softness', 0.001, 0.5, 0.01),
      P('rotate', 'Rotate', -1, 1, 0, { motion: true }), P('sides', 'Sides / points', 3, 12, 5, { int: true }), P('outline', 'Outline', 0, 1, 0), P('x', 'Position X', -1, 1, 0, { motion: true }), P('y', 'Position Y', -1, 1, 0, { motion: true })],
    frag: `float sdBox(vec2 p, vec2 b){ vec2 d=abs(p)-b; return length(max(d,0.0))+min(max(d.x,d.y),0.0); }
    float sdPoly(vec2 p, float r, float n){ float a=atan(p.x,p.y)+PI; float s=TAU/n; return cos(floor(0.5+a/s)*s-a)*length(p)-r; }
    float sdStar(vec2 p, float r, float n){ float an=PI/n; float en=PI/(n*0.5+1.0); vec2 acs=vec2(cos(an),sin(an)), ecs=vec2(cos(en),sin(en));
      float bn=mod(atan(p.x,p.y),2.0*an)-an; p=length(p)*vec2(cos(bn),abs(sin(bn))); p-=r*acs; p+=ecs*clamp(-dot(p,ecs),0.0,r*acs.y/ecs.y); return length(p)*sign(p.x); }
    void main(){
      vec2 p = (vUv-0.5)*aspect()*2.0 - vec2(uP[6]*aspect().x, uP[7]);
      p = rot(uP[3]*PI)*p; float r = uP[1]; int m = int(uP[0]+0.5); float d;
      if(m==0) d = length(p)-r;
      else if(m==1) d = sdBox(p, vec2(r));
      else if(m==2) d = sdPoly(p, r, uP[4]);
      else if(m==3) d = sdStar(p, r, uP[4]);
      else if(m==4) d = min(sdBox(p, vec2(r, r*0.25)), sdBox(p, vec2(r*0.25, r)));
      else d = sdBox(p, vec2(r*2.0, max(0.002, r*0.05)));
      if(uP[5] > 0.0) d = abs(d) - uP[5]*r*0.5;
      float a = 1.0 - smoothstep(-uP[2], uP[2], d);
      fragColor = vec4(uC[0]*a, a); }`,
  },
  {
    type: 'pattern', cat: 'Generate', label: 'Pattern', inputs: [],
    help: 'Repeating stripes, checkers, dots, grids, waves or rings (grayscale).',
    params: [OPT('mode', 'Pattern', ['Stripes', 'Checker', 'Dots', 'Grid', 'Waves', 'Rings']), P('scale', 'Scale', 1, 60, 10), P('angle', 'Angle', 0, 1, 0, { motion: true }),
      P('width', 'Width', 0, 1, 0.5), P('soft', 'Softness', 0, 0.5, 0.05), P('speed', 'Scroll speed', -4, 4, 0.3, { integrate: true })],
    frag: `void main(){
      vec2 p = rot(uP[2]*TAU)*((vUv-0.5)*aspect())*uP[1]; float t = uP[5]; int m = int(uP[0]+0.5);
      float w = uP[3], s = max(uP[4], 0.001); float v;
      if(m==0){ float d = abs(fract(p.x+t)-0.5)*2.0; v = 1.0-smoothstep(w-s,w+s,d); }
      else if(m==1){ vec2 q = floor(p+vec2(t,0.0)); v = mod(q.x+q.y,2.0); }
      else if(m==2){ float d = length(fract(p+vec2(t,0.0))-0.5)*2.0; v = 1.0-smoothstep(w-s,w+s,d); }
      else if(m==3){ vec2 g = abs(fract(p+vec2(t,0.0))-0.5)*2.0; float d = max(g.x,g.y); v = smoothstep(1.0-w*0.3-s,1.0-w*0.3+s,d); }
      else if(m==4){ float d = abs(fract(p.y + sin(p.x*0.6+t*3.0)*0.8)-0.5)*2.0; v = 1.0-smoothstep(w-s,w+s,d); }
      else { float d = abs(fract(length(p)*0.3-t)-0.5)*2.0; v = 1.0-smoothstep(w-s,w+s,d); }
      fragColor = vec4(vec3(v),1.0); }`,
  },
  {
    type: 'gradient', cat: 'Generate', label: 'Gradient', inputs: [], colors: [['a', 'Color A', '#1b0b3a'], ['b', 'Color B', '#ff6a3d']],
    help: 'Two-color gradient: linear, radial, angular or diamond. Repeat + speed make it scroll.',
    params: [OPT('mode', 'Type', ['Linear', 'Radial', 'Angular', 'Diamond']), P('angle', 'Angle', 0, 1, 0.25, { motion: true }), P('offset', 'Offset', -1, 1, 0),
      P('repeat', 'Repeat', 1, 12, 1), P('speed', 'Speed', -2, 2, 0, { integrate: true })],
    frag: `void main(){
      vec2 p = (vUv-0.5)*aspect(); int m = int(uP[0]+0.5); float t;
      if(m==0) t = dot(p, vec2(cos(uP[1]*TAU), sin(uP[1]*TAU)))+0.5;
      else if(m==1) t = length(p)*1.6;
      else if(m==2) t = fract(atan(p.y,p.x)/TAU + uP[1]);
      else t = (abs(p.x)+abs(p.y))*1.4;
      float x = t*uP[3] + uP[2] + uP[4];
      float k = 1.0-abs(mod(x,2.0)-1.0);
      fragColor = vec4(mix(uC[0], uC[1], k), 1.0); }`,
  },
  {
    type: 'color', cat: 'Generate', label: 'Solid Color', inputs: [], colors: [['c', 'Color', '#ff6a3d']],
    params: [P('alpha', 'Alpha', 0, 1, 1)],
    frag: `void main(){ fragColor = vec4(uC[0]*uP[0], uP[0]); }`,
  },
  // --------------------------------------------------------- transform
  {
    type: 'transform', cat: 'Transform', label: 'Transform', inputs: ['in'],
    help: 'Move / scale / rotate the input. Spin rotates continuously. Wrap tiles it.',
    params: [P('x', 'Position X', -1, 1, 0, { motion: true }), P('y', 'Position Y', -1, 1, 0, { motion: true }), P('scale', 'Scale', 0.05, 10, 1), P('rotate', 'Rotate', -1, 1, 0),
      P('spin', 'Spin (turns/s)', -2, 2, 0, { integrate: true }), OPT('wrap', 'Wrap', ['None', 'Repeat', 'Mirror'])],
    frag: `void main(){
      vec2 c = (vUv-0.5)*aspect() - vec2(uP[0],uP[1])*aspect()*0.5;
      c = rot(-(uP[3]*0.5 + uP[4])*TAU)*c / uP[2];
      vec2 uv = c/aspect()+0.5; int w = int(uP[5]+0.5);
      if(w==1) uv = fract(uv); else if(w==2) uv = 1.0-abs(mod(uv,2.0)-1.0);
      else if(uv.x<0.0||uv.x>1.0||uv.y<0.0||uv.y>1.0){ fragColor = vec4(0); return; }
      fragColor = texture(uIn0, uv); }`,
  },
  {
    type: 'polar', cat: 'Transform', label: 'Polar', inputs: ['in'],
    help: 'Wraps the image around the center (tunnels, radial patterns) or unwraps it.',
    params: [OPT('mode', 'Mode', ['To polar (wrap)', 'From polar (unwrap)']), P('repeat', 'Repeat', 1, 12, 1, { int: true }), P('zoom', 'Zoom', 0.1, 4, 1), P('twist', 'Twist', -4, 4, 0), P('speed', 'Speed', -2, 2, 0, { integrate: true })],
    frag: `void main(){ vec2 uv;
      if(uP[0] < 0.5){ vec2 p = (vUv-0.5)*aspect(); float r = length(p)*uP[2]; float a = atan(p.y,p.x)/TAU+0.5;
        uv = vec2(fract(a*uP[1] + r*uP[3]), fract(r - uP[4])); }
      else { float a = (vUv.x-0.5)*TAU/uP[1]; float r = vUv.y*0.5/uP[2]; uv = vec2(cos(a),sin(a))*r/aspect()+0.5; }
      fragColor = texture(uIn0, uv); }`,
  },
  {
    type: 'displace', cat: 'Transform', label: 'Displace', inputs: ['in', 'map'],
    help: 'Warps the first input using the brightness/colors of the second (e.g. Noise).',
    params: [P('amount', 'Amount', -0.5, 0.5, 0.05), OPT('mode', 'Mode', ['Luma angle', 'RG vector', 'Luma radial']), P('angle', 'Angle', 0, 1, 0, { motion: true })],
    frag: `void main(){ vec4 d = texture(uIn1, vUv); vec2 off; int m = int(uP[1]+0.5);
      if(m==0){ float a = luma(d.rgb)*TAU + uP[2]*TAU; off = vec2(cos(a),sin(a)); }
      else if(m==1) off = d.rg*2.0-1.0;
      else off = normalize(vUv-0.5+1e-5)*luma(d.rgb);
      fragColor = texture(uIn0, vUv + off*uP[0]/aspect()); }`,
  },
  // --------------------------------------------------------- color
  {
    type: 'ramp', cat: 'Color', label: 'Ramp (colorize)', inputs: ['in'],
    colors: [['c1', 'Color 1', '#0b0320'], ['c2', 'Color 2', '#6d1aa8'], ['c3', 'Color 3', '#ff5a36'], ['c4', 'Color 4', '#ffe08a']],
    help: 'Maps brightness to a 4-color palette. Offset/Speed cycle the colors.',
    params: [P('pos2', 'Stop 2', 0, 1, 0.33), P('pos3', 'Stop 3', 0, 1, 0.66), P('offset', 'Offset', -1, 1, 0), P('speed', 'Cycle speed', -2, 2, 0, { integrate: true }),
      P('repeat', 'Repeat', 1, 8, 1), OPT('alpha', 'Alpha', ['From input', 'From brightness', 'Opaque'], 2)],
    frag: `vec3 ramp(float t){ float a = uP[0], b = max(uP[1], uP[0]+0.001);
      if(t < a) return mix(uC[0], uC[1], t/max(a,0.001));
      if(t < b) return mix(uC[1], uC[2], (t-a)/(b-a));
      return mix(uC[2], uC[3], (t-b)/max(1.0-b,0.001)); }
    void main(){ vec4 c = texture(uIn0, vUv); float l = luma(c.rgb);
      float x = l*uP[4] + uP[2] + uP[3]; float t = 1.0-abs(mod(x,2.0)-1.0);
      vec3 col = ramp(t); int m = int(uP[5]+0.5);
      if(m==0) fragColor = vec4(col*c.a, c.a); else if(m==1) fragColor = vec4(col*l, l); else fragColor = vec4(col, 1.0); }`,
  },
  {
    type: 'tint', cat: 'Color', label: 'Tint', inputs: ['in'], colors: [['c', 'Color', '#38bdf8']],
    params: [P('amount', 'Amount', 0, 1, 1)],
    frag: `void main(){ vec4 c = texture(uIn0, vUv); fragColor = vec4(c.rgb*mix(vec3(1.0), uC[0], uP[0]), c.a); }`,
  },
  {
    type: 'threshold', cat: 'Color', label: 'Threshold', inputs: ['in'],
    params: [P('level', 'Level', 0, 1, 0.5), P('soft', 'Softness', 0, 0.5, 0.02), OPT('invert', 'Invert', ['No', 'Yes'])],
    frag: `void main(){ vec4 c = texture(uIn0, vUv); float v = smoothstep(uP[0]-uP[1]-1e-4, uP[0]+uP[1]+1e-4, luma(c.rgb)); if(uP[2]>0.5) v = 1.0-v;
      fragColor = vec4(vec3(v), v); }`,
  },
  {
    type: 'levels', cat: 'Color', label: 'Levels', inputs: ['in'],
    params: [P('black', 'Black', 0, 1, 0), P('white', 'White', 0, 1, 1), P('gamma', 'Gamma', 0.1, 4, 1), P('bright', 'Brightness', 0, 3, 1)],
    frag: `void main(){ vec4 c = texture(uIn0, vUv); vec3 v = clamp((c.rgb-uP[0])/max(uP[1]-uP[0],0.001),0.0,1.0);
      fragColor = vec4(pow(v, vec3(1.0/uP[2]))*uP[3], c.a); }`,
  },
  // --------------------------------------------------------- combine
  {
    type: 'blend', cat: 'Combine', label: 'Blend', inputs: ['A (bottom)', 'B (top)'], multi: { min: 2, max: 8 },
    help: 'Stacks all inputs: the first is the bottom, each next one is blended on top with the chosen mode. Use + input on the node for more.',
    params: [OPT('mode', 'Mode', ['Over', 'Add', 'Screen', 'Multiply', 'Overlay', 'Difference', 'Lighten', 'Darken', 'Subtract']), P('mix', 'Mix', 0, 1, 1)],
    frag: `vec3 bl(vec3 b, vec3 s, int m){
      if(m==1) return b+s; if(m==2) return 1.0-(1.0-b)*(1.0-s); if(m==3) return b*s;
      if(m==4) return mix(2.0*b*s, 1.0-2.0*(1.0-b)*(1.0-s), step(0.5,b)); if(m==5) return abs(b-s);
      if(m==6) return max(b,s); if(m==7) return min(b,s); if(m==8) return max(b-s,0.0); return s; }
    void main(){ vec4 o = texture(uIn0, vUv); int m = int(uP[0]+0.5); float k = uP[1];
      for(int i=1;i<8;i++){ if(i>=uCount) break;
        vec4 B = inN(i, vUv);
        if(m==0){ o = o*(1.0-B.a*k) + B*k; }
        else if(m==3){ vec3 bb = B.a > 0.0 ? B.rgb/B.a : vec3(0.0); o = vec4(mix(o.rgb, o.rgb*bb, B.a*k), o.a); }
        else { o = vec4(mix(o.rgb, bl(o.rgb, B.rgb, m), k), max(o.a, B.a*k)); }
        o = clamp(o, 0.0, 1.0); }
      fragColor = o; }`,
  },
  {
    type: 'mask', cat: 'Combine', label: 'Mask / Mix', inputs: ['A', 'B', 'mask'],
    help: 'Shows A where the mask is dark and B where it is bright.',
    params: [OPT('source', 'Mask from', ['Brightness', 'Alpha']), OPT('invert', 'Invert', ['No', 'Yes']), P('soft', 'Contrast', 0.1, 8, 1)],
    frag: `void main(){ vec4 A = texture(uIn0, vUv), B = texture(uIn1, vUv), M = texture(uIn2, vUv);
      float m = uP[0] < 0.5 ? luma(M.rgb) : M.a; if(uP[1] > 0.5) m = 1.0-m; m = clamp((m-0.5)*uP[2]+0.5, 0.0, 1.0);
      fragColor = mix(A, B, m); }`,
  },
];

// live camera / capture card (webcam, HDMI / SDI capture…) as a node
IMAGE_NODES.push({
  type: 'camera', cat: 'Input', label: 'Camera / capture', inputs: [], camera: true,
  help: 'Live camera or capture card. "Camera #" picks the device (1 = first camera found).',
  params: [P('dev', 'Camera #', 1, 8, 1, { int: true }), OPT('fit', 'Fit', ['Cover', 'Contain', 'Stretch']), OPT('mirror', 'Mirror', ['No', 'Yes']),
    P('zoom', 'Zoom', 0.5, 4, 1), P('x', 'Position X', -1, 1, 0, { motion: true }), P('y', 'Position Y', -1, 1, 0, { motion: true }),
    P('bright', 'Brightness', 0, 3, 1), P('contrast', 'Contrast', 0, 3, 1), P('sat', 'Saturation', 0, 2, 1)],
  frag: `void main(){
    float ca = uP[15] > 0.0 ? uP[15] : 16.0/9.0, la = uRes.x/uRes.y; int fit = int(uP[1]+0.5);
    vec2 uv = (vUv - 0.5 - vec2(uP[4], uP[5])*0.5)/uP[3];
    if(fit == 0){ if(la > ca) uv.y *= ca/la; else uv.x *= la/ca; }
    else if(fit == 1){ if(la > ca) uv.x *= la/ca; else uv.y *= ca/la; }
    uv += 0.5;
    if(uP[2] > 0.5) uv.x = 1.0 - uv.x;
    uv.y = 1.0 - uv.y;                                   // video frames are top-down
    if(uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0){ fragColor = vec4(0); return; }
    vec3 c = texture(uIn0, uv).rgb;
    c = (c - 0.5)*uP[7] + 0.5; c *= uP[6];
    c = mix(vec3(luma(c)), c, uP[8]);
    fragColor = vec4(clamp(c, 0.0, 1.0), 1.0); }`,
});

// wrap the existing generators and effects as nodes
// every generator node: its black background can be made see-through (alpha), so what is below shows through
const BG_ALPHA = { key: 'bgAlpha', label: 'Black background', min: 0, max: 1, value: 0, int: true, options: [[0, 'Solid black'], [1, 'Transparent (alpha)']] };
for (const g of GENERATORS) {
  // GPU particle generators (container foam/clouds, swarm) run their own simulation per node
  if (g.particles) { IMAGE_NODES.push({ type: 'gen:' + g.id, cat: 'Generators', label: g.name, inputs: [], params: [...g.params, BG_ALPHA, ...LOOK_PARAMS], particles: true, genId: g.id }); continue; }
  IMAGE_NODES.push({ type: 'gen:' + g.id, cat: 'Generators', label: g.name, inputs: [], params: [...g.params, BG_ALPHA, ...LOOK_PARAMS], fs: PRELUDE + g.frag, genFrag: true, ownCol: g.ownCol });
}
for (const e of EFFECTS) {
  IMAGE_NODES.push({ type: 'fx:' + e.id, cat: 'Filter', label: e.name, inputs: ['in'], params: [...e.params, { key: 'fxOpacity', label: 'Opacity', min: 0, max: 1, value: 1 }], fs: FX_PRELUDE + e.frag, fx: true, vcol: !!e.vcol, feedback: !!e.feedback, frames: !!e.frames, stage: e.stage, overlay: e.overlay, texts: e.texts });
}
IMAGE_NODES.push({
  type: 'output', cat: null, label: 'Output', inputs: ['in 1'], params: [], multi: { min: 8, max: 8 },
  // several inputs are layered over each other (first = bottom)
  // each input can blend in its own way (the blend mode of the patch fader its node is on)
  frag: `uniform int uModes[8];
vec3 blendM(vec3 b, vec3 s, int m){
  if(m==1) return b+s; if(m==2) return 1.0-(1.0-b)*(1.0-s); if(m==3) return b*s;
  if(m==4) return mix(2.0*b*s, 1.0-2.0*(1.0-b)*(1.0-s), step(0.5,b)); if(m==5) return abs(b-s);
  if(m==6) return max(b,s); if(m==7) return min(b,s); if(m==8) return max(b-s,0.0); if(m==9) return b+s-2.0*b*s;
  if(m==10) return min(b/(1.0-s+1e-3),1.0); return s; }
void main(){ vec4 o = vec4(0);
  for(int i=0;i<8;i++){ if(i>=uCount) break; vec4 B = inN(i, vUv); int md = uModes[i];
    if(md==0) o = o*(1.0-B.a) + B;
    else if(md==11) o.rgb *= luma(B.rgb);                      // luma mask
    else { vec3 s = B.rgb/max(B.a, 1e-4); o.rgb = mix(o.rgb, clamp(blendM(o.rgb, s, md), 0.0, 1.0), B.a); o.a = o.a + B.a*(1.0-o.a); } }
  fragColor = clamp(o,0.0,1.0); }`,
});

// ------------------------------------------------------------ value nodes
const TRIG = ['Tempo beat', 'Every 2 beats', 'Every bar (4)', 'Detected kick', 'Drop', 'Kick drum hit', 'Snare / Clap hit', 'Hi-hat hit'];
const TRIG2 = [['ohat', 'Open hat / Cymbal hit'], ['perc', 'Percussion hit'], ['any', 'Any drum hit'], ['bassn', 'Bass note'], ['meln', 'Synth note']];
const TRIGS = () => { const d = OFF(OPT('trigger', 'Trigger', TRIG)), n = TRIG.length + 1; return { ...d, max: n + TRIG2.length - 1, options: [...d.options, ...TRIG2.map(([, l], i) => [n + i, l])] }; };
function triggered(st, mode, ctx) {
  if (mode === TRIG.length) return false;   // Off
  if (mode > TRIG.length) return !!ctx.partHit?.[TRIG2[mode - TRIG.length - 1][0]];
  if (mode === 3) return ctx.kick;
  if (mode === 4) return !!ctx.dropHit;
  if (mode >= 5) return !!ctx.partHit?.[['kick', 'snare', 'hat'][mode - 5]];
  if (!ctx.clockBeat) return false;
  st.n = (st.n || 0) + 1;
  const every = [1, 2, 4][mode] || 1;
  return st.n % every === 0;
}
function vnoise(x) {
  const i = Math.floor(x), f = x - i;
  const h = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
  const u = f * f * (3 - 2 * f);
  return h(i) * (1 - u) + h(i + 1) * u;
}

const VALUE_NODES = [
  {
    type: 'lfo', label: 'LFO', help: 'Repeating automation. Speed is cycles per beat (Tempo) or per second. Wire anything into Speed to change the automation speed live.',
    params: [OPT('shape', 'Shape', ['Sine', 'Triangle', 'Saw up', 'Saw down', 'Square', 'Smooth random']), P('speed', 'Speed', 0, 8, 0.25), OPT('sync', 'Sync', ['Tempo (per beat)', 'Seconds (Hz)']),
      P('phase', 'Phase', 0, 1, 0), P('min', 'Min', 0, 1, 0), P('max', 'Max', 0, 1, 1)],
    eval(st, v, ctx) {
      st.ph = (st.ph || 0) + ctx.dt * v('speed') * (v('sync') < 0.5 ? ctx.bpm / 60 : 1);
      const x = st.ph + v('phase');
      const f = x - Math.floor(x);
      let w;
      switch (Math.round(v('shape'))) {
        case 0: w = 0.5 - 0.5 * Math.cos(x * Math.PI * 2); break;
        case 1: w = f < 0.5 ? f * 2 : 2 - f * 2; break;
        case 2: w = f; break;
        case 3: w = 1 - f; break;
        case 4: w = f < 0.5 ? 1 : 0; break;
        default: w = vnoise(x * 2);
      }
      return v('min') + (v('max') - v('min')) * w;
    },
  },
  {
    type: 'wander', label: 'Wander (random motion)', help: 'Smooth organic random movement. Use two for X and Y of a Transform.',
    params: [P('speed', 'Speed', 0, 5, 0.4), P('amount', 'Amount', 0, 1, 0.8), P('center', 'Center', 0, 1, 0.5), P('seed', 'Seed', 0, 100, 1, { int: true })],
    eval(st, v, ctx) {
      st.t = (st.t || 0) + ctx.dt * v('speed');
      const s = v('seed') * 17.3;
      const n = vnoise(st.t + s) * 0.6 + vnoise(st.t * 2.1 + s + 5) * 0.3 + vnoise(st.t * 4.3 + s + 9) * 0.1;
      // blended noise clusters around 0.5: stretch it so Amount 1 covers the full 0..1 range
      return v('center') + Math.max(-1, Math.min(1, (n - 0.5) * 3.2)) * v('amount') * 0.5;
    },
  },
  {
    type: 'random', label: 'Random (steps)', help: 'Jumps to a new random value on each trigger. Glide smooths the jump.',
    params: [TRIGS(), P('glide', 'Glide (s)', 0, 2, 0.1), P('min', 'Min', 0, 1, 0), P('max', 'Max', 0, 1, 1)],
    eval(st, v, ctx) {
      if (st.target === undefined) { st.target = Math.random(); st.v = st.target; }
      if (triggered(st, Math.round(v('trigger')), ctx)) st.target = Math.random();
      const g = v('glide');
      st.v = g <= 0.001 ? st.target : st.v + (st.target - st.v) * (1 - Math.exp(-ctx.dt / (g / 4)));
      return v('min') + (v('max') - v('min')) * st.v;
    },
  },
  {
    type: 'step', label: 'Step sequence (color jumps)', help: 'Jumps through a list of values on each trigger – e.g. wire into a Hue to switch colors on the beat (2 steps = A/B toggle).',
    params: [TRIGS(), P('count', 'Steps', 2, 6, 4, { int: true }), P('glide', 'Glide (s)', 0, 1, 0),
      P('s1', 'Step 1', 0, 1, 0.6), P('s2', 'Step 2', 0, 1, 0.5), P('s3', 'Step 3', 0, 1, 0.15), P('s4', 'Step 4', 0, 1, 0.0), P('s5', 'Step 5', 0, 1, 0.08)],
    eval(st, v, ctx) {
      const n = Math.round(v('count'));
      if (triggered(st, Math.round(v('trigger')), ctx)) st.i = ((st.i || 0) + 1) % n;
      const i = (st.i || 0) % n;
      const target = i < 5 ? v('s' + (i + 1)) : (v('s1') + 0.33) % 1;
      const g = v('glide');
      st.v = st.v === undefined || g <= 0.001 ? target : st.v + (target - st.v) * (1 - Math.exp(-ctx.dt / (g / 4)));
      return st.v;
    },
  },
  {
    type: 'audio', label: 'Audio', help: 'Follows the music: a frequency band or the beat.',
    params: [OPT('band', 'Band', ['Bass', 'Mid', 'High', 'Level', 'Beat', 'Energy (slow)', 'Tone (bright sound)', 'Drop', 'Kick (drum hits)', 'Snare / Clap', 'Hi-hat', 'Bass line', 'Melody', 'Vocals', ...PARTS2.map(([, l]) => l)]), P('gain', 'Gain', 0, 4, 1), P('smooth', 'Smoothing', 0, 0.99, 0.3), P('min', 'Min', 0, 1, 0), P('max', 'Max', 0, 1, 1)],
    eval(st, v, ctx) {
      const a = ctx.audio;
      const pt = a.parts || {};
      const raw = [a.bass, a.mid, a.high, a.level, a.beat, a.energy, a.tone, a.drop, pt.kick, pt.snare, pt.hat, pt.bassline, pt.melody, pt.vocal, ...PARTS2.map(([k]) => pt[k])][Math.round(v('band'))] || 0;
      const x = Math.min(1, raw * v('gain'));
      const k = Math.pow(v('smooth'), ctx.dt * 60);
      st.v = st.v === undefined ? x : st.v * k + x * (1 - k);
      return v('min') + (v('max') - v('min')) * st.v;
    },
  },
  {
    type: 'envelope', label: 'Beat Envelope', help: 'A pulse on every trigger: rises over Attack, falls over Decay.',
    params: [TRIGS(), P('attack', 'Attack (s)', 0, 1, 0.01), P('decay', 'Decay (s)', 0.01, 4, 0.4), P('min', 'Min', 0, 1, 0), P('max', 'Max', 0, 1, 1)],
    eval(st, v, ctx) {
      if (triggered(st, Math.round(v('trigger')), ctx)) st.age = 0;
      st.age = (st.age ?? 99) + ctx.dt;
      const at = v('attack'), dc = v('decay');
      const e = st.age < at ? st.age / at : Math.exp(((st.age - at) / dc) * -3);
      return v('min') + (v('max') - v('min')) * e;
    },
  },
  {
    type: 'math', label: 'Math', help: 'Combine two values. Wire value nodes into A and B.',
    params: [OPT('op', 'Operation', ['Add', 'Subtract', 'Multiply', 'Min', 'Max', 'Average', 'Difference', '1 − A']), P('a', 'A', 0, 1, 0.5), P('b', 'B', 0, 1, 0.5), P('scale', 'Scale', 0, 4, 1)],
    eval(st, v) {
      const a = v('a'), b = v('b');
      const r = [a + b, a - b, a * b, Math.min(a, b), Math.max(a, b), (a + b) / 2, Math.abs(a - b), 1 - a][Math.round(v('op'))];
      return r * v('scale');
    },
  },
  {
    type: 'smooth', label: 'Smooth / Steps', help: 'Smooths a jumpy value (lag) and can quantize it into steps.',
    params: [P('input', 'Input', 0, 1, 0), P('lag', 'Lag (s)', 0, 3, 0.3), P('steps', 'Steps (0 = off)', 0, 16, 0, { int: true })],
    eval(st, v, ctx) {
      let x = v('input');
      const s = v('steps');
      if (s > 0) x = Math.round(x * s) / s;
      const lag = v('lag');
      st.v = st.v === undefined || lag <= 0.001 ? x : st.v + (x - st.v) * (1 - Math.exp(-ctx.dt / (lag / 4)));
      return st.v;
    },
  },
  {
    type: 'knob', label: 'Knob', help: 'A plain value - map it to a MIDI controller (right-click the slider) and wire it to several params.',
    params: [P('value', 'Value', 0, 1, 0.5)],
    eval(st, v) { return v('value'); },
  },
];

export const NODE_DEFS = {};
for (const d of IMAGE_NODES) {
  d.kind = 'image';
  d.colors = d.colors || [];
  if (!d.fs && d.frag) d.fs = NODE_PRELUDE + d.frag;
  NODE_DEFS[d.type] = d;
}
for (const d of VALUE_NODES) { d.kind = 'value'; d.cat = 'Animate'; d.inputs = []; d.colors = []; NODE_DEFS[d.type] = d; }

export const NODE_CATEGORIES = ['Input', 'Generate', 'Generators', 'Filter', 'Color', 'Transform', 'Combine', 'Animate'];
// every category has its own colour: in the right-click menu and on the node boxes
export const CAT_COLORS = { Input: '#ff5c5c', Generate: '#4f9dff', Generators: '#a774ff', Filter: '#ff8a3d', Color: '#f2cc3d', Transform: '#35c9b5', Combine: '#ec5fa6', Animate: '#7ed957', Output: '#ffffff' };

// ------------------------------------------------------------------ Patch
let nodeSeq = 1;
export class PatchNode {
  constructor(def, saved = {}) {
    this.def = def;
    this.type = def.type;
    this.id = saved.id || 'n' + Date.now().toString(36) + (nodeSeq++).toString(36);
    this.x = saved.x ?? 0;
    this.y = saved.y ?? 0;
    this.params = makeParams(def.params, saved.params || {}, { virtualColor: !!(def.genFrag || def.particles || def.vcol) });
    this.inputCount = def.multi ? Math.min(def.multi.max, Math.max(def.multi.min, saved.inputs ?? def.inputs.length)) : def.inputs.length;
    this.colors = {};
    for (const [k, , dflt] of def.colors) this.colors[k] = (saved.colors && saved.colors[k]) || dflt;
    this.state = {};
    this.out = 0;
    this.fader = Number.isInteger(saved.fader) ? saved.fader : null; // which of the patch's 8 faders scales this node
    this.sound = saved.sound ? { ...saved.sound } : null;              // own part of the sound (soundband.js)
    this.fit = def.kind === 'image' && def.type !== 'output' ? fitFrom(saved.fit) : null;   // the slices it is drawn in (slice-fit.js)
  }
  get label() { return this.def.label; }
  // input names (multi-input nodes can grow)
  get inputNames() {
    const d = this.def;
    if (!d.multi) return d.inputs;
    return Array.from({ length: this.inputCount }, (_, i) => d.inputs[i] || (this.type === 'output' ? 'in ' + (i + 1) : 'layer ' + (i + 1)));
  }
  toJSON() {
    const j = { id: this.id, type: this.type, x: Math.round(this.x), y: Math.round(this.y), params: paramsToJSON(this.params), colors: { ...this.colors } };
    if (this.def.multi) j.inputs = this.inputCount;
    if (this.fader !== null) j.fader = this.fader;
    if (this.sound) j.sound = { ...this.sound };
    if (this.fit) j.fit = JSON.parse(JSON.stringify(this.fit));
    return j;
  }
  dispose() { disposeParams(this.params); }
}

export const PATCH_FADERS = 8;
export class PatchFader {
  constructor(saved = {}, i = 0) {
    saved ||= {};
    this.index = i;
    this.name = saved.name || 'Fader ' + (i + 1);
    this.param = new Param({ key: 'f' + i, label: this.name, min: 0, max: 1, value: 1 }, saved.value);
    this.bumpRelease = saved.bumpRelease ?? 0.25;
    this.bumpAudio = saved.bumpAudio || null;
    this.bumpKey = saved.bumpKey || null; this.bumpMidi = saved.bumpMidi || null;
    this.bumpHeld = false; this.bumpLevel = 0; this.live = 1;
    this.blend = saved.blend ?? 0; // how its nodes mix into Output (Normal, Add, Screen, Difference…)
  }
  rename(n) { this.name = n; this.param.label = n; }
  toJSON() { return { name: this.name, value: this.param.toJSON(), blend: this.blend || undefined, bumpRelease: this.bumpRelease, bumpAudio: this.bumpAudio || undefined, bumpKey: this.bumpKey || undefined, bumpMidi: this.bumpMidi || undefined }; }
  dispose() { this.param.dispose(); }
}

export class Patch {
  constructor(json = {}) {
    this.nodes = new Map();
    for (const n of json.nodes || []) { const d = NODE_DEFS[n.type]; if (d) this.addNodeObj(new PatchNode(d, n)); }
    this.links = (json.links || []).filter((l) => this.nodes.has(l.from) && this.nodes.has(l.to));
    if (![...this.nodes.values()].some((n) => n.type === 'output')) this.addNode('output', 700, 120);
    // groups: several nodes folded into one box in the editor (display only, rendering is unchanged)
    this.groups = (json.groups || []).map((g) => ({ ...g, nodes: (g.nodes || []).filter((id) => this.nodes.has(id)) })).filter((g) => g.nodes.length);
    // 8 named faders (+ bump buttons): nodes assigned to a fader are scaled by its level
    this.faders = Array.from({ length: PATCH_FADERS }, (_, i) => new PatchFader((json.faders || [])[i], i));
    this.version = 1;
    this._order = null;
    this.lastBeat = null;
  }

  get output() { return [...this.nodes.values()].find((n) => n.type === 'output'); }
  addNodeObj(n) { this.nodes.set(n.id, n); this.changed(); return n; }
  addNode(type, x, y, saved) { return this.addNodeObj(new PatchNode(NODE_DEFS[type], { ...(saved || {}), x, y, id: undefined })); }
  // grow / shrink a multi-input node; removing drops the wire on the last input
  setInputCount(id, count) {
    const n = this.nodes.get(id);
    if (!n || !n.def.multi) return;
    count = Math.min(n.def.multi.max, Math.max(n.def.multi.min, count));
    n.inputCount = count;
    this.links = this.links.filter((l) => !(l.to === id && /^in\d+$/.test(l.port) && +l.port.slice(2) >= count));
    this.changed();
  }

  removeNode(id) {
    const n = this.nodes.get(id);
    if (!n || n.type === 'output') return;
    n.dispose();
    this.nodes.delete(id);
    // the picture that came into the node goes on to everything the node fed, so taking an effect out does not cut the chain
    const ins = this.links.filter((l) => l.to === id && /^in\d+$/.test(l.port)).sort((x, y) => x.port.slice(2) - y.port.slice(2));
    const src = n.def.kind === 'image' && ins.length ? ins[0].from : null;
    this.links = this.links.filter((l) => l.to !== id && (l.from !== id || src)).map((l) => (l.from === id ? { ...l, from: src } : l));
    for (const g of this.groups) g.nodes = g.nodes.filter((x) => x !== id);
    this.groups = this.groups.filter((g) => g.nodes.length);
    this.changed();
  }
  changed() { this.version = (this.version || 0) + 1; this._order = null; }

  linkTo(to, port) { return this.links.find((l) => l.to === to && l.port === port) || null; }
  disconnect(to, port) { this.links = this.links.filter((l) => !(l.to === to && l.port === port)); this.changed(); }

  // returns error string or null
  connect(from, to, port) {
    const a = this.nodes.get(from), b = this.nodes.get(to);
    if (!a || !b || from === to) return 'Invalid connection';
    const isParam = port.startsWith('p:');
    if (isParam && a.def.kind !== 'value') return 'Only value nodes (LFO, Audio, Wander…) can drive parameters';
    if (!isParam && a.def.kind !== 'image') return 'Value nodes connect to parameters, not image inputs';
    if (this.reaches(to, from)) return 'That would create a loop (use a Feedback node for feedback)';
    this.links = this.links.filter((l) => !(l.to === to && l.port === port));
    this.links.push({ from, to, port });
    this.changed();
    return null;
  }
  // is `target` downstream of `start`?
  reaches(start, target) {
    const seen = new Set([start]);
    const stack = [start];
    while (stack.length) {
      const id = stack.pop();
      if (id === target) return true;
      for (const l of this.links) if (l.from === id && !seen.has(l.to)) { seen.add(l.to); stack.push(l.to); }
    }
    return false;
  }

  order() {
    if (this._order) return this._order;
    const out = [], mark = new Map();
    const visit = (id) => {
      if (mark.get(id) === 2) return;
      if (mark.get(id) === 1) return; // cycle guard
      mark.set(id, 1);
      for (const l of this.links) if (l.to === id) visit(l.from);
      mark.set(id, 2);
      out.push(this.nodes.get(id));
    };
    for (const id of this.nodes.keys()) visit(id);
    this._order = out.filter(Boolean);
    return this._order;
  }

  upstream(id) {
    const set = new Set([id]);
    const stack = [id];
    while (stack.length) {
      const x = stack.pop();
      for (const l of this.links) if (l.to === x && !set.has(l.from)) { set.add(l.from); stack.push(l.from); }
    }
    return set;
  }

  // effective value of a node parameter: wire (normalized 0..1 -> range) or slider (+ ~ modulation)
  paramValue(node, key, m) {
    const p = node.params[key];
    if (!p) return 0;
    const l = this.linkTo(node.id, 'p:' + key);
    if (l) {
      const src = this.nodes.get(l.from);
      let x = Math.min(1, Math.max(0, src ? src.out : 0));
      let v = p.min + x * (p.max - p.min);
      if (p.int) v = Math.round(v);
      p.current = v;
      if (p.integrate) { const t = performance.now() / 1000, dt = p._wt ? Math.min(0.25, t - p._wt) : 0; p._wt = t; p._acc = (p._acc || 0) + v * dt; return p._acc; }
      return v;
    }
    return p.evaluate(m);
  }

  evaluateValues(ctx, m) {
    for (const n of this.order()) {
      if (n.def.kind !== 'value') continue;
      n.out = n.def.eval(n.state, (k) => this.paramValue(n, k, m), ctx);
    }
  }

  toJSON() { return { nodes: [...this.nodes.values()].filter((n) => !n._pv).map((n) => n.toJSON()), links: this.links.map((l) => ({ ...l })), groups: this.groups.map((g) => ({ ...g, nodes: [...g.nodes] })), faders: this.faders.map((f) => f.toJSON()) }; }
  structureKey() { return JSON.stringify([[...this.nodes.values()].filter((n) => !n._pv).map((n) => n.id + n.type), this.links]); }
  dispose() { for (const n of this.nodes.values()) n.dispose(); for (const f of this.faders) f.dispose(); }
  faderNodes(i) { return [...this.nodes.values()].filter((n) => n.fader === i); }
}

// ---------------------------------------------------------------- presets
export const PATCH_PRESETS = {
  'Noise Lava': {
    nodes: [
      { id: 'noise', type: 'noise', x: 40, y: 60, params: { mode: 4, scale: 2.2, speed: 0.25, contrast: 1.4 } },
      { id: 'ramp', type: 'ramp', x: 330, y: 60, params: {} },
      { id: 'audio', type: 'audio', x: 40, y: 430, params: { band: 0, smooth: 0.5, min: 0.25, max: 0.6 } },
      { id: 'lfo', type: 'lfo', x: 330, y: 430, params: { speed: 0.125, min: 0.3, max: 0.7 } },
      { id: 'out', type: 'output', x: 640, y: 120 },
    ],
    links: [
      { from: 'noise', to: 'ramp', port: 'in0' }, { from: 'ramp', to: 'out', port: 'in0' },
      { from: 'audio', to: 'noise', port: 'p:contrast' }, { from: 'lfo', to: 'ramp', port: 'p:offset' },
    ],
  },
  'Pulse Shapes': {
    nodes: [
      { id: 'shape', type: 'shape', x: 40, y: 40, params: { shape: 2, sides: 6, outline: 0.15, size: 0.45 }, colors: { fill: '#ff6a3d' } },
      { id: 'xf', type: 'transform', x: 330, y: 40, params: {} },
      { id: 'fb', type: 'fx:feedback', x: 620, y: 40, params: { amount: 0.9, zoom: 1.03, rotate: 0.02, hue: 0.02 } },
      { id: 'kal', type: 'fx:kaleido', x: 900, y: 40, params: { segments: 6 } },
      { id: 'env', type: 'envelope', x: 40, y: 480, params: { trigger: 0, decay: 0.35, min: 0.25, max: 0.8 } },
      { id: 'wx', type: 'wander', x: 330, y: 440, params: { speed: 0.3, amount: 0.6, seed: 3 } },
      { id: 'wy', type: 'wander', x: 330, y: 600, params: { speed: 0.3, amount: 0.6, seed: 11 } },
      { id: 'lfo', type: 'lfo', x: 620, y: 440, params: { shape: 1, speed: 0.125 } },
      { id: 'out', type: 'output', x: 1180, y: 80 },
    ],
    links: [
      { from: 'shape', to: 'xf', port: 'in0' }, { from: 'xf', to: 'fb', port: 'in0' }, { from: 'fb', to: 'kal', port: 'in0' }, { from: 'kal', to: 'out', port: 'in0' },
      { from: 'env', to: 'shape', port: 'p:size' }, { from: 'wx', to: 'xf', port: 'p:x' }, { from: 'wy', to: 'xf', port: 'p:y' }, { from: 'lfo', to: 'xf', port: 'p:rotate' },
    ],
  },
  'Liquid Rings': {
    nodes: [
      { id: 'pat', type: 'pattern', x: 40, y: 40, params: { mode: 5, scale: 18, width: 0.35, speed: 0.4 } },
      { id: 'noise', type: 'noise', x: 40, y: 360, params: { mode: 0, scale: 1.5, speed: 0.4 } },
      { id: 'disp', type: 'displace', x: 330, y: 120, params: { amount: 0.12 } },
      { id: 'ramp', type: 'ramp', x: 620, y: 120, params: { speed: 0.1 }, colors: { c1: '#02010a', c2: '#0e4d92', c3: '#38bdf8', c4: '#e0fbff' } },
      { id: 'audio', type: 'audio', x: 330, y: 470, params: { band: 0, min: 0.55, max: 0.8 } },
      { id: 'out', type: 'output', x: 900, y: 160 },
    ],
    links: [
      { from: 'pat', to: 'disp', port: 'in0' }, { from: 'noise', to: 'disp', port: 'in1' }, { from: 'disp', to: 'ramp', port: 'in0' }, { from: 'ramp', to: 'out', port: 'in0' },
      { from: 'audio', to: 'disp', port: 'p:amount' },
    ],
  },
  // ---- 0.4: looks inspired by reference videos
  Storm: {
    nodes: [
      { id: 'dust', type: 'gen:sparkdust', x: 40, y: 420, params: { amount: 0.5, size: 1.2, speed: 0.6, streak: 0.55, twinkle: 0.5, bright: 1.6, hue: 0.2, rainbow: 0.4, sat: 0.7, react: 1, motion: 0, depth: 4, center: 0.15, beatflash: 0.3 } },
      { id: 'bolt', type: 'gen:lightning', x: 40, y: 40, params: { bolts: 2, branches: 9, growth: 0.18, decay: 0.32, dissolve: 0.65, glow: 1.0, hue: 0.62, tone: 0.5, hold: 0.12, strobe: 0.6, strands: 3, sky: 0.5, hue2: 0.22, alt: 0.35 } },
      { id: 'rays', type: 'fx:lightrays', x: 330, y: 40, params: { intensity: 0.45, length: 0.3, threshold: 0.6, beat: 1 } },
      { id: 'fr', type: 'fx:fringe', x: 620, y: 40, params: { amount: 0.004, rainbow: 1.1 } },
      { id: 'glow', type: 'fx:glow', x: 900, y: 40, params: { threshold: 0.45, intensity: 0.8, radius: 12 } },
      { id: 'out', type: 'output', x: 1180, y: 200, inputs: 2 },
    ],
    links: [
      { from: 'dust', to: 'out', port: 'in0' },
      { from: 'bolt', to: 'rays', port: 'in0' },
      { from: 'rays', to: 'fr', port: 'in0' },
      { from: 'fr', to: 'glow', port: 'in0' },
      { from: 'glow', to: 'out', port: 'in1' }
    ],
  },

  'Iridescent LED': {
    nodes: [
      { id: 'iri', type: 'gen:iridescent', x: 40, y: 60, params: { blobs: 2, size: 0.85, rise: 0.6, breathe: 0.5, bands: 0.3, audio: 0.8 } },
      { id: 'led', type: 'fx:ledgrid', x: 330, y: 60, params: { cells: 70, gap: 0.22, round: 0.55, glow: 0.7, boost: 1.25 } },
      { id: 'lfo', type: 'lfo', x: 40, y: 470, params: { shape: 5, speed: 0.03, min: 0, max: 0.25 } },
      { id: 'out', type: 'output', x: 620, y: 100 },
    ],
    links: [
      { from: 'iri', to: 'led', port: 'in0' },
      { from: 'led', to: 'out', port: 'in0' },
      { from: 'lfo', to: 'iri', port: 'p:hue' },
    ],
  },
  'Ice Totem': {
    nodes: [
      { id: 'noise', type: 'noise', x: 40, y: 40, params: { mode: 4, scale: 3.5, detail: 7, speed: 0.12, contrast: 1.6 } },
      { id: 'rings', type: 'pattern', x: 40, y: 380, params: { mode: 5, scale: 7, width: 0.18, soft: 0.04, speed: 0.15 } },
      { id: 'mix', type: 'blend', x: 330, y: 120, params: { mode: 2, mix: 0.7 } },
      { id: 'mir', type: 'fx:mirror', x: 620, y: 40, params: { mode: 2 } },
      { id: 'rel', type: 'fx:relief', x: 900, y: 40, params: { height: 9, spec: 1.1, metal: 0.35, tint: 0.05 } },
      { id: 'tri', type: 'fx:tritone', x: 1180, y: 40, params: { darkBright: 0, midHue: 0.6, midSat: 0.08, highSat: 0, contrast: 1.5 } },
      { id: 'frame', type: 'fx:softframe', x: 1460, y: 40, params: { w: 0.78, h: 0.92, ragged: 0.8, soft: 0.05 } },
      { id: 'wan', type: 'wander', x: 330, y: 470, params: { speed: 0.15, amount: 0.7 } },
      { id: 'aud', type: 'audio', x: 620, y: 470, params: { band: 5, smooth: 0.6, min: 0.15, max: 0.45 } },
      { id: 'out', type: 'output', x: 1740, y: 80 },
    ],
    links: [
      { from: 'noise', to: 'mix', port: 'in0' }, { from: 'rings', to: 'mix', port: 'in1' },
      { from: 'mix', to: 'mir', port: 'in0' },
      { from: 'mir', to: 'rel', port: 'in0' },
      { from: 'rel', to: 'tri', port: 'in0' },
      { from: 'tri', to: 'frame', port: 'in0' },
      { from: 'frame', to: 'out', port: 'in0' },
      { from: 'wan', to: 'rings', port: 'p:scale' }, { from: 'aud', to: 'rings', port: 'p:width' },
    ],
  },
  'Chrome Crown': {
    nodes: [
      { id: 'crown', type: 'gen:crown', x: 40, y: 60, params: { sym: 4, spikes: 0.65, react: 1, glow: 1.1, hue: 0.76, hue2: 0.36, orbit: 0.25 } },
      { id: 'las', type: 'fx:lasers', x: 330, y: 60, params: { count: 4, width: 1.2, hue: 0.78, beat: 0.9, spread: 0.5 } },
      { id: 'glow', type: 'fx:glow', x: 620, y: 60, params: { threshold: 0.45, intensity: 1.5, radius: 16 } },
      { id: 'out', type: 'output', x: 900, y: 100 },
    ],
    links: [
      { from: 'crown', to: 'las', port: 'in0' },
      { from: 'las', to: 'glow', port: 'in0' },
      { from: 'glow', to: 'out', port: 'in0' },
    ],
  },
  'Neon Creature': {
    nodes: [
      { id: 'fur', type: 'gen:neonfur', x: 40, y: 60, params: { size: 0.85, react: 1.2, curl: 0.9, mirror: 0, hue: 0.58, step: 1, rainbow: 0.6 } },
      { id: 'glow', type: 'fx:glow', x: 330, y: 60, params: { threshold: 0.3, intensity: 1.3, radius: 12 } },
      { id: 'out', type: 'output', x: 620, y: 100 },
    ],
    links: [
      { from: 'fur', to: 'glow', port: 'in0' },
      { from: 'glow', to: 'out', port: 'in0' },
    ],
  },
  Aura: {
    nodes: [
      { id: 'fur', type: 'gen:neonfur', x: 40, y: 60, params: { size: 1.1, react: 1, curl: 0.7, mirror: 1, spine: 0.8, hue: 0.78, step: 0, rainbow: 0.2 } },
      { id: 'zs', type: 'fx:zoomstreak', x: 330, y: 60, params: { strength: 0.05, burst: 0.22, glow: 0.5 } },
      { id: 'glow', type: 'fx:glow', x: 620, y: 60, params: { threshold: 0.3, intensity: 1.2, radius: 14 } },
      { id: 'hue', type: 'step', x: 40, y: 470, params: { trigger: 1, count: 2, glide: 0.25, s1: 0.78, s2: 0.53 } },
      { id: 'out', type: 'output', x: 900, y: 100 },
    ],
    links: [
      { from: 'fur', to: 'zs', port: 'in0' },
      { from: 'zs', to: 'glow', port: 'in0' },
      { from: 'glow', to: 'out', port: 'in0' },
      { from: 'hue', to: 'fur', port: 'p:hue' },
    ],
  },
  'Blood Chrome': {
    nodes: [
      { id: 'liq', type: 'gen:chromeliquid', x: 40, y: 60, params: { blobs: 6, size: 0.33, merge: 0.4, spikes: 0.6, speed: 0.45, mirror: 1, tint: 0 } },
      { id: 'mosh', type: 'fx:datamosh', x: 330, y: 60, params: { amount: 0.25, burst: 0.6, block: 18, smear: 1.8, drift: 0.4 } },
      { id: 'sm', type: 'fx:smear', x: 620, y: 60, params: { threshold: 0.35, length: 0.2, dir: 0, mix: 0.7 } },
      { id: 'tri', type: 'fx:tritone', x: 900, y: 60, params: { darkBright: 0.0, midHue: 0.995, midSat: 1, highHue: 0, highSat: 0.05, contrast: 1.4 } },
      { id: 'out', type: 'output', x: 1180, y: 100 },
    ],
    links: [
      { from: 'liq', to: 'mosh', port: 'in0' },
      { from: 'mosh', to: 'sm', port: 'in0' },
      { from: 'sm', to: 'tri', port: 'in0' },
      { from: 'tri', to: 'out', port: 'in0' },
    ],
  },
  'Liquid HUD': {
    nodes: [
      { id: 'rings', type: 'gen:liquidrings', x: 40, y: 40, params: { rings: 3, thick: 0.11, bubbles: 0.7, swirl: 0.8, hue: 0.47, rays: 0.7, react: 0.6 } },
      { id: 'hud', type: 'gen:hud', x: 40, y: 420, params: { grid: 0.25, reticle: 1, brackets: 1, numbers: 0.8, xmarks: 0.5, flash: 0.7, hue: 0.48, sat: 0.1 } },
      { id: 'fr', type: 'fx:fringe', x: 330, y: 40, params: { amount: 0.003, rainbow: 0.6 } },
      { id: 'out', type: 'output', x: 620, y: 140, inputs: 2 },
    ],
    links: [
      { from: 'rings', to: 'fr', port: 'in0' }, { from: 'fr', to: 'out', port: 'in0' }, { from: 'hud', to: 'out', port: 'in1' },
    ],
  },
  Empty: { nodes: [{ id: 'out', type: 'output', x: 640, y: 120 }], links: [] },
};
