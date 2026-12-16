import { FRAMES_GLSL } from './frames.js';
// Effects added in 0.4. Same contract as effects.js (FX_PRELUDE + frag, uTex = input, uPrev = own history if feedback).
// tiny 3x5 pixel digits for HUD readouts: digit(p, d) with p in character cells (0..3 x 0..5), d = 0..9, 10 = '.', 11 = '-', 12 = ':'
const DIGITS_GLSL = `
float digitBits(int d){
  return d==0?31599.0:d==1?11415.0:d==2?29671.0:d==3?29647.0:d==4?23497.0:d==5?31183.0:d==6?31215.0:d==7?29257.0:d==8?31727.0:d==9?31695.0:d==10?2.0:d==11?448.0:d==12?1040.0:0.0; }
float digit(vec2 p, int d){   // p: pixel offset inside the char in units of one font pixel, origin bottom-left
  if(p.x < 0.0 || p.y < 0.0 || p.x >= 3.0 || p.y >= 5.0) return 0.0;
  int bit = 14 - (int(4.0 - floor(p.y))*3 + int(floor(p.x)));
  return mod(floor(digitBits(d)/exp2(float(bit))), 2.0); }
// a number like 0.219 (decimals digits after the point), drawn at pixel position o with font pixel size sz
float numText(vec2 px, vec2 o, float v, int decimals, float sz){
  vec2 p = (px - o)/sz;
  if(p.y < 0.0 || p.y >= 5.0 || p.x < 0.0) return 0.0;
  int ci = int(floor(p.x/4.0)); vec2 q = vec2(mod(p.x, 4.0), p.y);
  float iv = floor(abs(v)); float fr = abs(v) - iv;
  int nInt = iv >= 100.0 ? 3 : iv >= 10.0 ? 2 : 1;
  if(ci < nInt) return digit(q, int(mod(floor(iv/exp2(0.0)/pow(10.0, float(nInt - 1 - ci))), 10.0)));
  if(ci == nInt) return digit(q, 10);
  int k = ci - nInt - 1; if(k >= decimals) return 0.0;
  return digit(q, int(mod(floor(fr*pow(10.0, float(k + 1))), 10.0))); }
`;
const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]) });
// a trigger choice gets "Off" listed first; its value comes after the others, so saved shows keep their choice
const OFF = (d) => ({ ...d, max: d.options.length, options: [[d.options.length, 'Off'], ...d.options] });

export const EXTRA_EFFECTS = [
  {
    id: 'lightrays', name: 'Light Rays',
    params: [P('intensity', 'Intensity', 0, 3, 1.2), P('length', 'Length', 0.05, 1, 0.45), P('threshold', 'Threshold', 0, 1, 0.35),
      P('beat', 'Beat boost', 0, 2, 0.8), P('cx', 'Center X', -0.5, 0.5, 0, { motion: true }), P('cy', 'Center Y', -0.5, 0.5, 0, { motion: true })],
    frag: `void main(){ vec4 c = tx(vUv);
      vec2 ctr = vec2(0.5) + vec2(uP[4], uP[5]);
      vec2 d = (vUv - ctr)*uP[1]/32.0; vec2 uv = vUv; vec3 s = vec3(0); float w = 1.0, ws = 0.0;
      for(int i=0;i<32;i++){ uv -= d; vec3 t = tx(uv).rgb; s += max(t - uP[2], 0.0)*w; ws += w; w *= 0.95; }
      float boost = 1.0 + uP[3]*exp(-uKick*5.0);
      fragColor = vec4(c.rgb + s/ws*uP[0]*2.5*boost, max(c.a, min(1.0, luma(s/ws)*4.0))); }`,
  },
  {
    id: 'fringe', name: 'Chromatic Fringe',
    params: [P('amount', 'Amount', 0, 0.03, 0.006), P('rainbow', 'Rainbow edges', 0, 2, 0.8), P('beat', 'Beat boost', 0, 3, 1)],
    frag: `void main(){ vec2 e = 1.0/uRes;
      float l = luma(tx(vUv).rgb);
      vec2 g = vec2(luma(tx(vUv+vec2(e.x,0)).rgb) - luma(tx(vUv-vec2(e.x,0)).rgb), luma(tx(vUv+vec2(0,e.y)).rgb) - luma(tx(vUv-vec2(0,e.y)).rgb));
      float amt = uP[0]*(1.0 + uP[2]*exp(-uKick*6.0));
      vec2 dir = normalize(vUv - 0.5 + 1e-4);
      vec4 c = tx(vUv);
      float r = tx(vUv + dir*amt).r, b = tx(vUv - dir*amt).b;
      vec3 o = vec3(r, c.g, b);
      float edge = clamp(length(g)*6.0, 0.0, 1.0);
      vec3 rb = hsv2rgb(vec3(fract(dot(vUv, vec2(3.0, 5.0)) + uTime*0.1 + l), 0.9, 1.0));
      o += rb*edge*uP[1]*l;
      fragColor = vec4(o, c.a); }`,
  },
  {
    // Resolume-style trails: the picture leaves fading copies of itself behind (optionally drifting / zooming)
    id: 'trails', name: 'Trails', feedback: true,
    params: [P('length', 'Length', 0, 0.99, 0.88), OPT('mode', 'Blend', ['Lighten', 'Add', 'Behind']),
      P('dx', 'Drift X', -0.02, 0.02, 0), P('dy', 'Drift Y', -0.02, 0.02, 0), P('zoom', 'Zoom', 0.95, 1.05, 1),
      P('beat', 'Beat cut', 0, 1, 0), P('mix', 'Mix', 0, 1, 1)],
    frag: `void main(){ vec4 c = tx(vUv);
      vec2 p = (vUv - 0.5)/uP[4] + 0.5 - vec2(uP[2], uP[3]);
      float inb = step(0.0,p.x)*step(p.x,1.0)*step(0.0,p.y)*step(p.y,1.0);
      float decay = uP[0]*(1.0 - uP[5]*exp(-uKick*6.0));   // Beat cut: a kick shortens the trail
      vec4 pr = texture(uPrev, p)*decay*inb;
      int m = int(uP[1]+0.5); vec4 o;
      if(m==0) o = max(c, pr);
      else if(m==1) o = vec4(c.rgb + pr.rgb*0.6, max(c.a, pr.a));
      else o = vec4(c.rgb*c.a + pr.rgb*(1.0-c.a), max(c.a, pr.a));
      fragColor = clamp(mix(c, o, uP[6]), 0.0, 1.0); }`,
  },
  {
    // motion blur: every frame is blended with the frames before it (frame accumulation), moving things smear
    id: 'motionblur', name: 'Motion Blur', feedback: true,
    params: [P('amount', 'Amount', 0, 0.97, 0.6), P('beat', 'Beat sharpen', 0, 1, 0), P('mix', 'Mix', 0, 1, 1)],
    frag: `void main(){ vec4 c = tx(vUv);
      float a = uP[0]*(1.0 - uP[1]*exp(-uKick*6.0));
      vec4 o = mix(c, texture(uPrev, vUv), a);
      fragColor = mix(c, o, uP[2]); }`,
  },
  {
    // watercolor: soft wobbly edges, wet paint that bleeds and flows over the frames, pigment pooling at the
    // edges and paper grain
    id: 'aquarelle', name: 'Aquarelle', feedback: true,
    params: [P('wet', 'Wet (bleed)', 0, 0.98, 0.82), P('flow', 'Flow', 0, 1, 0.45), P('scale', 'Brush scale', 1, 20, 6),
      P('edge', 'Pigment edges', 0, 1, 0.55), P('grain', 'Paper grain', 0, 1, 0.35), P('sat', 'Saturation', 0, 2, 1.15),
      P('beat', 'Beat splash', 0, 1, 0.3), P('mix', 'Mix', 0, 1, 1), P('washes', 'Washes', 2, 12, 5)],
    frag: `void main(){
      vec2 px = 1.0/uRes; vec2 q = vUv*uP[2]*vec2(uRes.x/uRes.y, 1.0);
      vec2 wob = (vec2(vnoise(q + uTime*0.05), vnoise(q + 17.3 - uTime*0.04)) - 0.5)*px*7.0*(0.4 + uP[1]);
      // the fresh paint: a soft, wobbly-edged copy of the picture
      vec4 c = tx(vUv + wob)*0.5; vec4 s = vec4(0);
      for(int i=0;i<8;i++){ float a = float(i)*0.785398; vec2 d = vec2(cos(a), sin(a));
        s += tx(vUv + wob + d*px*3.0) + tx(vUv + wob + rot(0.39)*d*px*7.0); }
      c = c*0.4 + s*0.6/16.0;
      // the wet paint of the frames before flows along a slow noise field and diffuses
      float fa = vnoise(q*0.6 + uTime*0.08)*TAU*2.0;
      float splash = 1.0 + uP[6]*3.0*exp(-uKick*5.0);
      vec2 fl = vec2(cos(fa), sin(fa))*px*uP[1]*2.5*splash;
      vec2 pp = vUv - fl;
      vec4 pr = (texture(uPrev, pp)*2.0 + texture(uPrev, pp + vec2(px.x,0)) + texture(uPrev, pp - vec2(px.x,0))
        + texture(uPrev, pp + vec2(0,px.y)) + texture(uPrev, pp - vec2(0,px.y)))/6.0;
      vec4 o = max(c, pr*uP[0]);
      // pigment pools at the edges of a stroke: darker, richer rims
      float l = luma(o.rgb);
      float gx = luma(tx(vUv + wob + vec2(px.x*2.0,0)).rgb) - luma(tx(vUv + wob - vec2(px.x*2.0,0)).rgb);
      float gy = luma(tx(vUv + wob + vec2(0,px.y*2.0)).rgb) - luma(tx(vUv + wob - vec2(0,px.y*2.0)).rgb);
      float e = clamp(length(vec2(gx,gy))*3.0, 0.0, 1.0)*uP[3];
      o.rgb = mix(o.rgb, o.rgb*o.rgb*1.7, e);
      vec3 h = rgb2hsv(max(o.rgb, 0.0)); h.y = clamp(h.y*uP[5], 0.0, 1.0);
      // flat washes of colour with a darker pigment rim where one wash meets the next
      float L = uP[8], v = h.z*L, f = fract(v);
      h.z = mix(h.z, (floor(v) + 0.4 + 0.6*smoothstep(0.75, 1.0, f))/L, 0.8);
      h.z *= 1.0 - smoothstep(0.55, 0.97, f)*(1.0 - smoothstep(0.97, 1.0, f))*uP[3]*0.4;
      o.rgb = hsv2rgb(h);
      // paper grain
      float paper = vnoise(vUv*uRes/3.0)*0.55 + vnoise(vUv*uRes/11.0)*0.45;
      o.rgb *= 1.0 - uP[4]*(paper - 0.5)*0.7;
      fragColor = clamp(mix(tx(vUv), o, uP[7]), 0.0, 1.0); }`,
  },
  {
    id: 'datamosh', name: 'Datamosh', feedback: true,
    params: [P('amount', 'Amount', 0, 1, 0.35), P('burst', 'Beat burst', 0, 1, 0.6), P('block', 'Block size (px)', 4, 64, 16),
      P('smear', 'Smear', 0, 4, 1.5), P('drift', 'Drift', 0, 1, 0.3), P('release', 'Release', 0, 1, 0.15)],
    frag: `void main(){
      vec2 bs = uRes/uP[2]; vec2 bi = floor(vUv*bs); vec2 bc = (bi + 0.5)/bs; vec2 e = 1.5/uRes;
      vec4 cur = tx(vUv);
      // motion vector from current vs previous (optical-flow style): v = -It * grad / |grad|^2
      float It = luma(tx(bc).rgb) - luma(texture(uPrev, bc).rgb);
      vec2 g = vec2(luma(tx(bc+vec2(e.x,0)).rgb) - luma(tx(bc-vec2(e.x,0)).rgb), luma(tx(bc+vec2(0,e.y)).rgb) - luma(tx(bc-vec2(0,e.y)).rgb));
      vec2 v = -It*g/(dot(g,g) + 0.002);
      v = clamp(v, -6.0, 6.0)*uP[3]/uRes*8.0;
      v += (vec2(hash(bi+1.3), hash(bi+7.1)) - 0.5)*uP[4]*0.004;
      float amt = clamp(uP[0] + uP[1]*exp(-uKick*3.0), 0.0, 1.0);
      float hold = step(hash(bi + floor(uKickN)*0.731), amt);
      hold *= step(uP[5]*0.25, hash(bi + floor(uTime*8.0)));      // some blocks release every frame
      vec4 prev = texture(uPrev, vUv - v);
      fragColor = mix(cur, prev, hold); }`,
  },
  {
    id: 'smear', name: 'Pixel Smear',
    params: [P('threshold', 'Threshold', 0, 1, 0.4), P('length', 'Length', 0, 0.6, 0.18), OPT('dir', 'Direction', ['Horizontal', 'Vertical', 'Both']),
      P('mix', 'Mix', 0, 1, 0.8), P('beat', 'Beat boost', 0, 2, 0.6)],
    frag: `void main(){ vec4 c = tx(vUv); vec3 m = vec3(0);
      float len = uP[1]*(1.0 + uP[4]*exp(-uKick*4.0));
      int d = int(uP[2]+0.5);
      for(int i=1;i<=28;i++){ float k = float(i)/28.0;
        vec2 o = d==0 ? vec2(len*k, 0.0) : d==1 ? vec2(0.0, len*k) : (mod(float(i),2.0) < 1.0 ? vec2(len*k, 0.0) : vec2(0.0, len*k));
        o.x *= hash1(floor(vUv.y*uRes.y/3.0)) < 0.5 ? 1.0 : -1.0;
        vec3 s = tx(vUv - o).rgb;
        m = max(m, s*step(uP[0], luma(s))*(1.0 - k*0.85)); }
      fragColor = vec4(mix(c.rgb, max(c.rgb, m), uP[3]), max(c.a, luma(m))); }`,
  },
  {
    id: 'tritone', name: 'Tritone (3 colors)',
    params: [P('darkHue', 'Dark hue', 0, 1, 0.0), P('darkBright', 'Dark brightness', 0, 0.5, 0.0), P('midHue', 'Mid hue', 0, 1, 0.99), P('midSat', 'Mid saturation', 0, 1, 1),
      P('highHue', 'Light hue', 0, 1, 0.0), P('highSat', 'Light saturation', 0, 1, 0.0), P('contrast', 'Contrast', 0.3, 3, 1.3), P('mix', 'Mix', 0, 1, 1)],
    frag: `void main(){ vec4 c = tx(vUv); float l = clamp((luma(c.rgb)-0.5)*uP[6]+0.5, 0.0, 1.0);
      vec3 d = hsv2rgb(vec3(uP[0], 0.9, uP[1])), m = hsv2rgb(vec3(uP[2], uP[3], 0.85)), h = hsv2rgb(vec3(uP[4], uP[5], 1.0));
      vec3 o = l < 0.5 ? mix(d, m, smoothstep(0.0, 0.5, l)) : mix(m, h, smoothstep(0.5, 1.0, l));
      fragColor = vec4(mix(c.rgb, o, uP[7]), c.a); }`,
  },
  {
    id: 'relief', vcol: true, name: 'Relief / Chrome',
    params: [P('height', 'Height', 0, 20, 6), P('angle', 'Light angle', 0, 1, 0.15, { motion: true }), P('spec', 'Specular', 0, 2, 0.8), P('metal', 'Chrome stripes', 0, 1, 0.4),
      P('hue', 'Tint hue', 0, 1, 0.6), P('tint', 'Tint', 0, 1, 0.1), P('mix', 'Mix', 0, 1, 1)],
    frag: `void main(){ vec2 e = 1.5/uRes; vec4 c = tx(vUv);
      float hx = luma(tx(vUv+vec2(e.x,0)).rgb) - luma(tx(vUv-vec2(e.x,0)).rgb);
      float hy = luma(tx(vUv+vec2(0,e.y)).rgb) - luma(tx(vUv-vec2(0,e.y)).rgb);
      vec3 n = normalize(vec3(-hx*uP[0], -hy*uP[0], 1.0));
      float a = uP[1]*TAU; vec3 L = normalize(vec3(cos(a), sin(a), 0.8));
      float dif = max(dot(n, L), 0.0); vec3 r = reflect(vec3(0,0,-1), n);
      float spec = pow(max(dot(r, L), 0.0), 24.0)*uP[2];
      float stripes = smoothstep(0.3, 0.7, 0.5+0.5*sin(r.y*18.0 + r.x*6.0));
      float l = luma(c.rgb);
      vec3 base = vec3(l)*(0.35 + 0.8*dif) + spec;
      base = mix(base, base*(0.4 + 0.9*stripes), uP[3]);
      base = mix(base, base*hsv2rgb(vec3(uP[4], 0.8*uCol.x, uCol.y))*1.4, uP[5]);
      fragColor = vec4(mix(c.rgb, base, uP[6]), c.a); }`,
  },
  {
    id: 'softframe', name: 'Soft Frame',
    params: [P('w', 'Width', 0.1, 1, 0.8), P('h', 'Height', 0.1, 1, 0.9), P('ragged', 'Ragged edge', 0, 1, 0.6), P('soft', 'Softness', 0.001, 0.3, 0.06),
      OPT('shape', 'Shape', ['Rectangle', 'Ellipse'])],
    frag: `void main(){ vec4 c = tx(vUv); vec2 p = (vUv - 0.5)*2.0;
      float n = (vnoise(vUv*vec2(60.0, 60.0) + uTime*0.3) - 0.5)*0.12*uP[2] + (vnoise(vUv*14.0 - uTime*0.1) - 0.5)*0.08*uP[2];
      float d = int(uP[4]+0.5)==0 ? max(abs(p.x)/uP[0], abs(p.y)/uP[1]) : length(p/vec2(uP[0], uP[1]));
      float m = smoothstep(1.0 + uP[3], 1.0 - uP[3], d + n);
      fragColor = vec4(c.rgb*m, c.a*m); }`,
  },
  {
    id: 'ledgrid', name: 'LED Grid',
    params: [P('cells', 'LEDs (vertical)', 16, 400, 90), P('gap', 'Gap', 0, 0.8, 0.25), P('round', 'Roundness', 0, 1, 0.5), P('glow', 'Glow', 0, 2, 0.6), P('boost', 'Brightness', 0.5, 3, 1.3)],
    frag: `void main(){ float n = uP[0]; vec2 g = vec2(n*uRes.x/uRes.y, n);
      vec2 cell = floor(vUv*g); vec2 f = fract(vUv*g) - 0.5; vec2 cuv = (cell + 0.5)/g;
      vec4 c = tx(cuv);
      float s = 0.5 - uP[1]*0.5; vec2 q = abs(f) - s + uP[2]*s; float d = length(max(q, 0.0)) - uP[2]*s;
      float led = smoothstep(0.03, -0.03, d);
      float glow = exp(-max(d, 0.0)*14.0)*uP[3]*0.4;
      fragColor = vec4(c.rgb*(led + glow)*uP[4], c.a); }`,
  },
  {
    id: 'lasers', vcol: true, name: 'Laser Lines',
    params: [P('count', 'Lasers', 1, 12, 5, { int: true }), P('width', 'Width', 0.5, 6, 1.5), P('speed', 'Speed', 0, 2, 0.4), P('hue', 'Hue', 0, 1, 0.78),
      P('beat', 'Flash on beat', 0, 1, 0.8), P('spread', 'Angle spread', 0, 1, 0.6)],
    frag: `void main(){ vec4 c = tx(vUv); vec2 p = vUv - 0.5; p.x *= uRes.x/uRes.y; vec3 add = vec3(0);
      int n = int(uP[0]+0.5);
      for(int i=0;i<12;i++){ if(i>=n) break; float fi = float(i);
        float a = (hash1(fi*3.1 + floor(uKickN*0.5))-0.5)*PI*uP[5] + sin(uTime*uP[1+1]*0.5 + fi)*0.3 + (mod(fi,2.0) < 1.0 ? 0.0 : PI*0.5);
        vec2 dir = vec2(cos(a), sin(a)); vec2 o = vec2(hash1(fi+1.7)-0.5, hash1(fi+4.1)-0.5)*0.6;
        float d = abs(dot(p - o, vec2(-dir.y, dir.x)))*uRes.y;
        float on = mix(1.0, step(0.35, hash1(fi + floor(uKickN))), uP[4]) * (0.4 + 0.6*mix(1.0, exp(-uKick*4.0), uP[4]));
        add += hsv2rgb(vec3(uP[3] + fi*0.02, 0.7*uCol.x, uCol.y))*(smoothstep(uP[1], 0.0, d)*1.5 + 0.6*uP[1]/(d + 2.0))*on; }
      fragColor = vec4(c.rgb + add, max(c.a, min(1.0, luma(add)))); }`,
  },
  {
    id: 'sparks', vcol: true, name: 'Sparks / Dust',
    params: [P('amount', 'Amount', 0, 1, 0.5), P('speed', 'Speed', 0, 3, 1, { integrate: true }), OPT('dir', 'Direction', ['Falling', 'Rising', 'Floating']), P('hue', 'Hue', 0, 1, 0.08), P('size', 'Size', 0.5, 4, 1.2), P('streak', 'Streak', 0, 1, 0.6)],
    frag: `void main(){ vec4 c = tx(vUv); vec3 add = vec3(0); int d = int(uP[2]+0.5);
      for(int l=0;l<3;l++){ float fl = float(l); float sc = 40.0 + fl*35.0;
        vec2 uv = vUv*vec2(uRes.x/uRes.y, 1.0)*sc;
        float mv = uP[1]*(3.0 + fl*2.0);
        if(d==0) uv.y += mv; else if(d==1) uv.y -= mv; else uv += vec2(sin(uTime*0.3+fl), cos(uTime*0.2))*mv*0.2;
        vec2 id = floor(uv); vec2 f = fract(uv) - 0.5;
        float h = hash(id + fl*13.0);
        if(h > 1.0 - uP[0]*0.25){ vec2 o = vec2(hash(id+3.1), hash(id+5.7)) - 0.5; vec2 q = (f - o*0.7);
          q.y /= 1.0 + uP[5]*6.0*float(d < 2);
          float s = smoothstep(0.06*uP[4], 0.0, length(q));
          add += hsv2rgb(vec3(uP[3] + h*0.1, 0.6*uCol.x, uCol.y))*s*(0.6 + 0.8*uLevel); } }
      fragColor = vec4(c.rgb + add, max(c.a, min(1.0, luma(add)))); }`,
  },
  {
    id: 'zoomstreak', name: 'Zoom Streaks',
    params: [P('strength', 'Strength', 0, 0.4, 0.06), P('burst', 'Kick burst', 0, 0.6, 0.25), P('glow', 'Center glow', 0, 2, 0.4)],
    frag: `void main(){ vec2 d = vUv - 0.5; float s = uP[0] + uP[1]*exp(-uKick*5.0);
      vec4 acc = vec4(0); float w = 0.0;
      for(int i=0;i<24;i++){ float k = float(i)/23.0; float wk = 1.0 - k*0.7; acc += tx(vUv - d*k*s)*wk; w += wk; }
      acc /= w;
      float g = uP[2]*0.02/(length(d) + 0.02)*(0.4 + uBass);
      fragColor = vec4(acc.rgb + g*acc.rgb, acc.a); }`,
  },
  {
    // noise that lives inside the generated details (lines, shapes, particles): black stays black
    id: 'detailnoise', name: 'Detail Noise',
    params: [OPT('mode', 'Mode', ['Grain in details', 'Gritty / crackled edges', 'Wobble (warp the details)', 'Dissolve into dust', 'Static shimmer']),
      P('amount', 'Amount', 0, 1, 0.5), P('size', 'Noise size (px)', 1, 24, 2), P('speed', 'Speed', 0, 10, 3, { integrate: true }),
      P('threshold', 'Detail threshold', 0, 1, 0.18), P('color', 'Colour noise', 0, 1, 0.2), P('react', 'Audio react', 0, 2, 0.5)],
    frag: `void main(){
      vec2 g = vUv*uRes/uP[2];
      float t = uP[3];
      float A = clamp(uP[1]*(1.0 + uP[6]*(uBass*0.8 + exp(-uKick*6.0)*0.6)), 0.0, 1.5);
      int m = int(uP[0] + 0.5);
      vec2 uv = vUv;
      if(m == 2){ // wobble: the details shiver and bend; empty space stays empty
        vec2 w = vec2(vnoise(g*0.35 + vec2(t, 0.0)), vnoise(g*0.35 + vec2(7.3, -t))) - 0.5;
        w += (vec2(vnoise(g*1.3 + floor(t*12.0)*3.7), vnoise(g*1.3 + floor(t*12.0)*5.1 + 3.1)) - 0.5)*0.35;
        uv += w*A*5.0*uP[2]/uRes; }
      vec4 c = tx(uv);
      float l = luma(c.rgb);
      float mk = smoothstep(uP[4], uP[4] + 0.2, l);          // where the details are
      // smooth (interpolated) noise, re-seeded 24x per second: round soft grains, never square blocks
      vec2 fr = vec2(floor(t*24.0)*13.7, floor(t*24.0)*31.1);
      float n = vnoise(g + fr);
      vec3 cn = vec3(vnoise(g + fr + 17.0), vnoise(g + fr + 53.0), vnoise(g + fr + 91.0)) - 0.5;
      float sn = vnoise(g*0.5 + vec2(t*0.7, -t*0.4));          // smooth, drifting noise
      if(m == 0){
        float k = (mix(sn, n, 0.65) - 0.5)*2.0;
        c.rgb *= 1.0 + k*A*1.4*mk;
        c.rgb += cn*A*uP[5]*0.6*mk*l;
      } else if(m == 1){
        vec2 px = 1.0/uRes;
        float e = abs(luma(tx(uv + vec2(px.x, 0.0)).rgb) - luma(tx(uv - vec2(px.x, 0.0)).rgb))
                + abs(luma(tx(uv + vec2(0.0, px.y)).rgb) - luma(tx(uv - vec2(0.0, px.y)).rgb));
        float edge = smoothstep(0.02, 0.25, e)*step(uP[4]*0.5, l);
        float bite = smoothstep(mix(1.0, 0.25, A), mix(1.0, 0.25, A) + 0.08, mix(sn, n, 0.5));  // chunks eaten out of the edges
        float spark = smoothstep(1.0 - 0.12*A, 1.0 - 0.04*A, n);                     // bright specks on the edges
        c.rgb *= 1.0 - edge*bite*0.9;
        c.rgb += edge*spark*(c.rgb*2.0 + 0.2) + cn*edge*A*uP[5];
      } else if(m == 3){
        float field = sn*0.55 + n*0.45;
        float keep = smoothstep(A - 0.06, A + 0.06, field + 0.12);
        float rim = smoothstep(0.08, 0.0, abs(field + 0.12 - A))*mk;  // glowing dust at the dissolving border
        c.rgb = c.rgb*mix(1.0, keep, mk) + c.rgb*rim*1.5;
        c.a *= mix(1.0, keep, mk);
      } else if(m == 4){
        vec3 st = vec3(n) + cn*uP[5]*1.5;
        c.rgb = mix(c.rgb, st*l*1.6, clamp(A, 0.0, 1.0)*mk);
      } else {
        c.rgb *= 1.0 + (n - 0.5)*0.3*A*mk;
      }
      fragColor = vec4(max(c.rgb, 0.0), c.a); }`,
  },
  {
    // Lightroom-style film grain: Amount / Size / Roughness, plus roundness, colour, where it sits and how it moves
    id: 'grain', name: 'Film Grain',
    params: [P('amount', 'Amount', 0, 1, 0.35), P('size', 'Size (px)', 0.5, 12, 1.6), P('rough', 'Roughness', 0, 1, 0.5),
      P('round', 'Roundness', 0, 1, 0.3), P('color', 'Colour grain', 0, 1, 0), OPT('where', 'Apply to', ['Whole image', 'Details only (black stays clean)', 'Shadows + midtones', 'Highlights']),
      P('fps', 'Animation (fps)', 0, 30, 24), P('soft', 'Softness', 0, 1, 0.3)],
    frag: `
// soft round grains: nearest jittered dot in a 3x3 neighbourhood, random size and sign
float dots(vec2 g, float seed, float soft){
  vec2 c = floor(g), f = fract(g); float v = 0.0;
  for(int y = -1; y <= 1; y++) for(int x = -1; x <= 1; x++){
    vec2 o = vec2(float(x), float(y)); vec2 id = c + o + seed;
    vec2 pt = o + vec2(hash(id), hash(id + 7.1))*0.8 + 0.1;
    float r = 0.3 + 0.45*hash(id + 3.3);
    float d = length(f - pt);
    v += (hash(id + 5.7)*2.0 - 1.0)*smoothstep(r, r*mix(0.6, 0.05, soft), d);
  }
  return v*0.5; }
void main(){
  vec4 c = tx(vUv);
  float l = luma(c.rgb);
  vec2 g = vUv*uRes/uP[1];
  float fr = uP[6] < 0.5 ? 0.0 : floor(uTime*uP[6]);
  float seed = fr*17.31;
  float soft = uP[7];
  // value-noise grain (fine film grain) ...
  float vn = vnoise(g + seed) - 0.5;
  // ... roughness breaks it up: finer octave + uneven grain strength
  vn += (vnoise(g*2.7 + seed*1.3 + 11.0) - 0.5)*uP[2]*0.8;
  vn *= mix(1.0, 0.4 + 1.2*vnoise(g*0.45 + seed + 3.0), uP[2]);
  // sharpen / soften the grain edges
  vn = mix(sign(vn)*pow(abs(vn)*2.0, 0.6)*0.5, vn, soft);
  float gr = mix(vn, dots(g, seed, soft), uP[3]);
  vec3 col = vec3(gr);
  if(uP[4] > 0.0) col += (vec3(vnoise(g + seed + 41.0), vnoise(g + seed + 77.0), vnoise(g + seed + 113.0)) - 0.5)*uP[4]*1.2;
  int w = int(uP[5] + 0.5);
  float wt = 0.45 + 2.2*l*(1.0 - l);                       // like film: strongest in the midtones
  if(w == 1) wt *= smoothstep(0.05, 0.25, l);
  else if(w == 2) wt *= smoothstep(0.85, 0.35, l);
  else if(w == 3) wt *= smoothstep(0.35, 0.85, l);
  c.rgb = max(c.rgb + col*uP[0]*0.45*wt, 0.0);
  fragColor = c; }`,
  },
  {
    // Clone / Crowd: copies of the picture in staggered rows (back rows smaller and higher, front rows cover them
    // by their alpha). Per clone a reaction to the music: random clones light up, change colour, pump, blink.
    id: 'clone', name: 'Clone / Crowd',
    params: [P('cols', 'Columns', 1, 10, 5, { int: true }), P('rows', 'Rows', 1, 6, 5, { int: true }), P('size', 'Clone size', 0.3, 3, 1.5),
      P('stagger', 'Row offset', 0, 1, 0.5), P('depth', 'Depth (back rows smaller)', 0, 1, 0.35), P('spread', 'Row spacing', 0.3, 2.5, 1.4),
      OPT('react', 'Clone reaction', ['Light up', 'Colour shift', 'Size pump', 'Blink off', 'Brightness']),
      OFF(OPT('trig', 'Reacts to', ['Kick', 'Snare / tempo beat', 'Level', 'Bass', 'Random flicker'])),
      P('chance', 'Clones that react', 0, 1, 0.25), P('decay', 'Reaction decay (s)', 0.05, 1.5, 0.35), P('hue', 'Light / shift colour', 0, 1, 0.0),
      OPT('cut', 'Cut-out by', ['Alpha', 'Brightness']), P('bob', 'Clone bob', 0, 1, 0.2), P('zoom', 'Zoom into the picture', 1, 4, 2.2),
      P('count', 'Clones shown', 0, 72, 72, { int: true }), P('hide', 'Hide clones with music', 0, 1, 0),
      OFF(OPT('hideBy', 'Hide on', ['Kick', 'Tempo beat', 'Bass', 'Level', 'Drop', 'Random flicker']))],
    frag: `
// order in which clones appear when "Clones shown" goes up: a fixed random order, the inner ones first,
// the half-visible ones at the left / right edge last
float cloneRank(int r, int c, int rows, int cols){
  bool edge = c < 0 || c >= cols;
  float h = hash1(float(r*16 + c + 1)*3.17), rk = 0.0;
  for(int r2 = 0; r2 < 6; r2++){
    if(r2 >= rows) break;
    for(int c2 = -1; c2 < 11; c2++){
      if(c2 > cols) break;
      bool e2 = c2 < 0 || c2 >= cols;
      if(e2 && !edge) continue;
      if((!e2 && edge) || hash1(float(r2*16 + c2 + 1)*3.17) < h) rk += 1.0;
    }
  }
  return rk;
}
float cut(vec4 c){ return int(uP[11]+0.5) == 1 ? clamp(luma(c.rgb)*3.0, 0.0, 1.0) : c.a; }
void main(){
  int cols = int(uP[0]+0.5), rows = int(uP[1]+0.5), react = int(uP[6]+0.5), trig = int(uP[7]+0.5);
  float W = uP[2]/float(cols);                 // clone box width (uv), height = W (same aspect as the picture)
  vec3 rgb = vec3(0.0); float al = 0.0;
  vec3 hc = hsv2rgb(vec3(uP[10], 0.75, 1.0));
  bool counted = uP[14] < float(rows*(cols + 2)) - 0.5;
  int hb = int(uP[16] + 0.5);
  // how strong the music hides clones right now, and which clones (a new choice on every hit)
  float hs = 0.0, hseed = 0.0;
  if(hb == 0){ hs = exp(-uKick/uP[9]); hseed = floor(uKickN); }
  else if(hb == 1){ hs = exp(-fract(uBeats)*0.5/uP[9]); hseed = floor(uBeats); }
  else if(hb == 2) hs = smoothstep(0.05, 0.8, uBass);
  else if(hb == 3) hs = smoothstep(0.03, 0.6, uLevel);
  else if(hb == 4) hs = uDrop;
  else if(hb == 5){ hs = 1.0; hseed = floor(uTime*8.0); }
  for(int r = 0; r < 6; r++){
    if(r >= rows) break;
    float back = rows > 1 ? float(rows - 1 - r)/float(rows - 1) : 0.0;  // 1 = back row
    float sc = 1.0 - uP[4]*back*0.45;
    float w = W*sc;
    // front row at the bottom; each row further back sits higher (row spacing) and smaller (depth)
    float yc = 0.32*W + float(rows - 1 - r)*W*0.42*uP[5];
    float off = mod(float(r), 2.0)*uP[3]*0.5;
    for(int c = -1; c < 11; c++){
      if(c > cols) break;
      float id = float(r*16 + c + 1);
      float xc = (float(c) + 0.5 + off)/float(cols);
      // the reaction of this clone: which clones, and how strong right now
      float e = 0.0;
      if(trig == 0) e = step(hash1(id*1.37 + floor(uKickN)*7.13), uP[8])*exp(-uKick/uP[9]);
      else if(trig == 1){ float bt = fract(uBeats); e = step(hash1(id*1.37 + floor(uBeats)*3.71), uP[8])*exp(-bt*0.5/uP[9]); }
      else if(trig == 2){ float h = hash1(id*2.11); e = smoothstep(h, h + 0.15, uLevel*(0.6 + uP[8])); }
      else if(trig == 3){ float h = hash1(id*2.11); e = smoothstep(h, h + 0.15, uBass*(0.6 + uP[8])); }
      else if(trig == 4) e = step(hash1(id*1.37 + floor(uTime*10.0)), uP[8]*0.4);
      float ws = w*(react == 2 ? 1.0 + 0.18*e : 1.0);
      float bob = sin(uTime*(1.1 + hash1(id)*0.8) + id)*0.006*uP[12];
      vec2 luv = (vUv - vec2(xc, yc + bob))/(ws*uP[13]) + 0.5;
      if(luv.x < 0.0 || luv.x > 1.0 || luv.y < 0.0 || luv.y > 1.0) continue;
      if(counted && cloneRank(r, c, rows, cols) >= uP[14] - 0.5) continue;
      vec4 s = tx(luv);
      float a = cut(s);
      if(uP[15] > 0.001){
        float pick = hash1(id*4.71 + hseed*5.37);
        if(hb >= 2 && hb <= 4) a *= 1.0 - smoothstep(0.0, 0.08, uP[15]*hs - pick);     // louder = more clones gone
        else a *= 1.0 - step(pick, uP[15])*hs;                                          // a new set vanishes on each hit
      }
      vec3 cc = s.rgb*(1.0 - back*uP[4]*0.35);
      if(react == 0) cc = mix(cc, mix(hc, vec3(1.0), 0.85), min(1.0, e*1.15));
      else if(react == 1){ vec3 hh = rgb2hsv(max(cc, 0.0)); hh.x = fract(hh.x + uP[10] + 0.5*e*hash1(id*5.3)); cc = mix(cc, hsv2rgb(hh), min(1.0, e*1.5)); }
      else if(react == 3) a *= 1.0 - e;
      else if(react == 4) cc *= 1.0 + 2.5*e;
      rgb = cc*a + rgb*(1.0 - a); al = a + al*(1.0 - a);
    }
  }
  fragColor = vec4(clamp(rgb, 0.0, 1.0), al); }`,
  },
  {
    // chroma key: a colour (green screen by default) becomes transparent
    id: 'chromakey', name: 'Chroma Key',
    params: [P('hue', 'Key colour', 0, 1, 0.33), P('range', 'Hue range', 0, 0.5, 0.09), P('satMin', 'Min saturation', 0, 1, 0.25),
      P('soft', 'Softness', 0, 0.3, 0.06), P('spill', 'Spill removal', 0, 1, 0.6), OPT('inv', 'Invert', ['Off', 'On'])],
    frag: `void main(){ vec4 c = tx(vUv); vec3 h = rgb2hsv(max(c.rgb, 0.0));
      float dh = abs(fract(h.x - uP[0] + 0.5) - 0.5);
      float k = (1.0 - smoothstep(uP[1], uP[1] + uP[3] + 1e-3, dh))*smoothstep(uP[2], uP[2] + uP[3] + 1e-3, h.y)*smoothstep(0.05, 0.12, h.z);
      if(uP[5] > 0.5) k = 1.0 - k;
      float a = 1.0 - k;
      // spill: pull the key colour out of what stays (greenish edges)
      vec3 kc = hsv2rgb(vec3(uP[0], 1.0, 1.0));
      float sp = max(0.0, dot(c.rgb, kc)/dot(kc, kc) - dot(c.rgb, vec3(1.0) - kc)/max(1e-3, dot(vec3(1.0) - kc, vec3(1.0) - kc)));
      vec3 rgb = c.rgb - kc*sp*uP[4]*(1.0 - k)*0.8;
      fragColor = vec4(max(rgb, 0.0)*a, c.a*a); }`,
  },
  {
    // luma (linear) key: dark parts (or bright ones) become transparent, with a linear ramp between Low and High
    id: 'lumakey', name: 'Luma Key (linear)',
    params: [P('low', 'Low (fully cut)', 0, 1, 0.08), P('high', 'High (fully kept)', 0, 1, 0.3), OPT('inv', 'Cut', ['Darks', 'Brights'])],
    frag: `void main(){ vec4 c = tx(vUv); float l = luma(c.rgb);
      float a = clamp((l - uP[0])/max(1e-3, uP[1] - uP[0]), 0.0, 1.0);
      if(uP[2] > 0.5) a = 1.0 - a;
      fragColor = vec4(c.rgb*a, c.a*a); }`,
  },
  {
    // auto mask (like Resolume): the picture's own brightness becomes its transparency, so black disappears and
    // the rest blends naturally over the layers below
    id: 'automask', name: 'Auto Mask',
    params: [P('gain', 'Strength', 0, 4, 1), P('gamma', 'Curve', 0.2, 3, 1), OPT('col', 'Colours', ['Keep', 'Boost (unmultiply)'])],
    frag: `void main(){ vec4 c = tx(vUv); float m = max(c.r, max(c.g, c.b));
      float a = clamp(pow(m, uP[1])*uP[0], 0.0, 1.0);
      vec3 rgb = uP[2] > 0.5 ? c.rgb/max(m, 1e-3)*a : c.rgb;
      fragColor = vec4(rgb, c.a*a); }`,
  },
  {
    // glowing contour scan: the bright parts of the picture get thin "circuit" outlines along their brightness
    // levels (sparkling dotted lines) and red LED dots along the inner edges; the picture underneath is darkened,
    // warm, with a vignette, an RGB split and motion trails (made for camera input, works on anything)
    id: 'contour', name: 'Contour Scan (glowing outlines)', feedback: true,
    params: [P('levels', 'Contour lines', 2, 24, 8), P('thr', 'Starts at brightness', 0, 1, 0.22), P('lines', 'Line glow', 0, 3, 1.3),
      P('hue', 'Line colour', 0, 1, 0.46), P('dots', 'LED dots', 0, 3, 1), P('dotHue', 'Dot colour', 0, 1, 0.02),
      P('dotSize', 'Dot grid (px)', 3, 16, 6), P('sparkle', 'Sparkle', 0, 1, 0.5), P('smooth', 'Smoothing', 0, 4, 1.5),
      P('image', 'Picture', 0, 1.5, 0.75), P('warm', 'Warm grade', 0, 1, 0.6), P('trail', 'Trails', 0, 0.95, 0.45),
      P('split', 'RGB split', 0, 1, 0.3), P('vign', 'Vignette', 0, 1, 0.5), P('kick', 'Kick flash', 0, 1, 0.5),
      P('drift', 'Line drift', 0, 1, 0.25)],
    frag: `
float L(vec2 uv){ // smoothed brightness (a small blur keeps the contours clean on noisy camera pictures)
  vec2 d = uP[8]/uRes;
  return (luma(tx(uv).rgb)*2.0 + luma(tx(uv + vec2(d.x, 0.0)).rgb) + luma(tx(uv - vec2(d.x, 0.0)).rgb)
        + luma(tx(uv + vec2(0.0, d.y)).rgb) + luma(tx(uv - vec2(0.0, d.y)).rgb))/6.0; }
float band(float l, float ph){ return floor(l*uP[0] + ph); }
void main(){
  vec2 px = 1.0/uRes;
  float ph = uTime*uP[15]*0.6;
  float kf = exp(-uKick*5.0)*uP[14];
  // contour lines: where the brightness level changes between this pixel and its neighbours
  float l0 = L(vUv), lx = L(vUv + vec2(px.x, 0.0)), ly = L(vUv + vec2(0.0, px.y));
  float b0 = band(l0, ph);
  float edge = (b0 != band(lx, ph) || b0 != band(ly, ph)) ? 1.0 : 0.0;
  float on = smoothstep(uP[1], uP[1] + 0.08, max(l0, max(lx, ly)));
  // dotted, sparkling trace: a fine pixel dash pattern with bright dots travelling along it
  vec2 fc = gl_FragCoord.xy;
  float dash = 0.55 + 0.45*step(0.5, fract((fc.x + fc.y)*0.34));
  float sp = hash(floor(fc/2.0) + floor(uTime*9.0));
  float spark = 1.0 + uP[7]*3.0*step(0.93, sp);
  float line = edge*on*dash*spark;
  // LED dots: a dot grid; a dot lights where the brightness level changes at the coarse (cell) scale, half a level
  // off the lines, so the red dots sit next to the outlines on the inner side of bright edges
  float cs = uP[6];
  vec2 cell = floor(fc/cs), cc = (cell + 0.5)*cs/uRes;
  float lc = L(cc), lcx = L(cc + vec2(cs, 0.0)/uRes), lcy = L(cc + vec2(0.0, cs)/uRes);
  float bc = band(lc, ph + 0.5);
  float dEdge = (bc != band(lcx, ph + 0.5) || bc != band(lcy, ph + 0.5)) ? 1.0 : 0.0;
  float dr = length(fract(fc/cs) - 0.5);
  float strong = smoothstep(0.03, 0.08, abs(lc - lcx) + abs(lc - lcy));
  float dot1 = dEdge*strong*smoothstep(uP[1], uP[1] + 0.1, lc)*smoothstep(0.38, 0.22, dr);
  // the picture: darker, warm, RGB split, vignette
  float sh = uP[12]*3.0*px.x;
  vec3 img = vec3(tx(vUv + vec2(sh, 0.0)).r, tx(vUv).g, tx(vUv - vec2(sh, 0.0)).b);
  // soft dreamy glow: a wide blur of the picture mixed in
  vec3 bl = vec3(0.0);
  for(int i = 0; i < 8; i++){ float a = float(i)*0.785; bl += tx(vUv + vec2(cos(a), sin(a))*px*9.0).rgb + tx(vUv + vec2(cos(a + 0.39), sin(a + 0.39))*px*18.0).rgb; }
  img = mix(img, bl/16.0, 0.45) + bl/16.0*0.25;
  img = mix(img, img*vec3(1.08, 0.86, 0.72) + vec3(0.025, 0.012, 0.0), uP[10]);
  img = pow(max(img, 0.0), vec3(1.0 + 0.4*uP[10]))*uP[9];
  vec2 q = vUv - 0.5; q.x *= uRes.x/uRes.y;
  img *= 1.0 - uP[13]*smoothstep(0.35, 1.0, length(q));
  vec3 lc1 = hsv2rgb(vec3(uP[3], 0.7, 1.0)), dc = hsv2rgb(vec3(uP[5], 0.75, 1.0));
  float lk = min(1.0, line*uP[2]*0.6);
  vec3 o = mix(img, img*0.35, lk) + lc1*line*uP[2]*0.75*(1.0 + 1.5*kf);
  o = mix(o, o*0.5, min(1.0, dot1*uP[4]*0.5)) + dc*dot1*uP[4]*0.8*(0.8 + 1.2*kf);
  // motion trails (own history)
  vec3 pr = texture(uPrev, vUv).rgb*uP[11];
  o = max(o, pr);
  fragColor = vec4(clamp(o, 0.0, 1.0), max(tx(vUv).a, max(line, dot1))); }`,
  },
  {
    // scan lines (Rutt-Etra / CRT): the picture becomes horizontal lines that the brightness lifts up, bright parts
    // thick and glowing, dark parts thin; one colour (or the picture's colours), CRT flicker, rolling band, vignette
    id: 'scanlines', vcol: true, name: 'Scan Lines (CRT displace)',
    params: [P('spacing', 'Line spacing (px)', 3, 30, 9), P('height', 'Height (lift)', 0, 80, 26), P('thick', 'Line thickness', 0.3, 4, 1.2),
      P('glow', 'Glow', 0, 3, 1.2), P('hue', 'Line colour', 0, 1, 0.56), OPT('colMode', 'Colours', ['Single colour', 'Picture colours', 'White']),
      P('gamma', 'Contrast', 0.5, 3, 1.4), P('bg', 'Picture underneath', 0, 1, 0.06), P('smooth', 'Smoothing', 0, 4, 1.5),
      P('flicker', 'CRT flicker', 0, 1, 0.3), P('roll', 'Rolling band', 0, 1, 0.3), P('vign', 'Vignette', 0, 1, 0.4),
      P('bass', 'Bass push', 0, 2, 0.6), P('kick', 'Kick flash', 0, 1, 0.4), OPT('dir', 'Lines', ['Horizontal', 'Vertical']),
      P('jitter', 'Line jitter', 0, 1, 0.2)],
    frag: `
bool VERT;
vec2 toUv(vec2 a){ return VERT ? vec2(a.y, a.x)/uRes : a/uRes; }   // a = (along, across) in pixels
float lum(vec2 a){
  vec2 d = vec2(uP[8], 0.0);
  float l = (luma(tx(toUv(a)).rgb)*2.0 + luma(tx(toUv(a + d)).rgb) + luma(tx(toUv(a - d)).rgb) + luma(tx(toUv(a + d.yx)).rgb) + luma(tx(toUv(a - d.yx)).rgb))/6.0;
  return pow(clamp(l, 0.0, 1.0), uP[6]); }
void main(){
  VERT = uP[14] > 0.5;
  vec2 fc = gl_FragCoord.xy;
  vec2 a = VERT ? fc.yx : fc;                       // along the line, across the lines
  float S = uP[0];
  float H = uP[1]*(1.0 + uP[12]*uBass) + 12.0*uP[13]*exp(-uKick*6.0);
  float k0 = floor(a.y/S);
  int R = int(ceil(H/S)) + 1;
  float best = 0.0; vec3 bc = vec3(0.0);
  for(int i = 0; i < 24; i++){
    if(i > R) break;
    float k = k0 - float(i);                       // lines below can be lifted up to this pixel
    float jit = (hash(vec2(k, floor(uTime*12.0))) - 0.5)*uP[15]*3.0;
    vec2 base = vec2(a.x + jit, k*S);
    float l = lum(base);
    float y = k*S + l*H;
    float w = uP[2]*(0.35 + 1.2*l);
    float d = abs(a.y - y);
    float core = exp(-d*d/(w*w)), halo = exp(-d/(w*3.0 + 1.0))*0.35*uP[3];
    float v = (core + halo)*(0.08 + l*1.4);
    if(v > best){
      best = v;
      int cm = int(uP[5] + 0.5);
      bc = cm == 1 ? tx(toUv(base)).rgb/max(0.15, luma(tx(toUv(base)).rgb))*0.6 : cm == 2 ? vec3(1.0) : hsv2rgb(vec3(uP[4], 0.85*uCol.x, uCol.y));
      bc = mix(bc, vec3(1.0), clamp(core*l - 0.6, 0.0, 0.5));   // hot white core on the brightest parts
    }
  }
  vec3 o = bc*best*(1.0 + uP[13]*1.5*exp(-uKick*5.0));
  o += tx(vUv).rgb*uP[7];
  // CRT: flicker, a slow rolling brighter band, vignette
  o *= 1.0 - uP[9]*0.25*(0.5 + 0.5*sin(uTime*60.0))*hash1(floor(uTime*20.0));
  o *= 1.0 + uP[10]*0.35*smoothstep(0.12, 0.0, abs(fract(vUv.y*0.7 - uTime*0.15) - 0.5));
  vec2 q = vUv - 0.5; q.x *= uRes.x/uRes.y;
  o *= 1.0 - uP[11]*smoothstep(0.3, 1.0, length(q));
  fragColor = vec4(clamp(o, 0.0, 1.0), 1.0); }`,
  },
  {
    // wet chrome / water caustics: the picture looks lit underwater. It refracts and flows, bright areas break into
    // a glowing caustic web, edges become wet glowing rims, darks are crushed, teal-green grade (Will o' the Wisps look)
    id: 'wisps', vcol: true, name: 'Liquid Caustics (wet glow)',
    params: [P('speed', 'Flow speed', 0, 3, 0.6), P('refract', 'Refraction', 0, 3, 1), P('flowSize', 'Ripple size', 0.3, 4, 1.4),
      P('caust', 'Caustic web', 0, 2, 1), P('cell', 'Web cell size', 0.2, 3, 1), P('rims', 'Wet rims', 0, 3, 1.3),
      P('rimW', 'Rim sharpness', 0.3, 3, 1.2), P('hue', 'Tint', 0, 1, 0.44), P('keep', 'Keep picture colours', 0, 1, 0.25),
      P('crush', 'Crush darks', 0.5, 3, 1.6), P('image', 'Picture brightness', 0, 2, 1), P('thr', 'Web threshold', 0, 1, 0.35),
      P('sparkle', 'Sparkles', 0, 2, 0.6), P('bloom', 'Glow', 0, 2, 0.8), P('kick', 'Kick ripple', 0, 2, 0.6), P('bass', 'Bass flow', 0, 2, 0.5)],
    frag: `
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<4;i++){ s+=a*vn(p); p=p*2.03+vec2(7.1,3.3); a*=0.5; } return s; }
// voronoi: distance to the cell border (F2-F1), cells drift slowly
float web(vec2 p, float t){
  vec2 i=floor(p), f=fract(p); float d1=8.0, d2=8.0;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    vec2 g=vec2(x,y), h=vec2(hash(i+g), hash(i+g+17.3));
    vec2 o=g + 0.5 + 0.42*sin(t + 6.2831*h) - f; float d=dot(o,o);
    if(d<d1){ d2=d1; d1=d; } else if(d<d2) d2=d; }
  return sqrt(d2) - sqrt(d1); }
float L(vec2 uv){ return luma(tx(uv).rgb); }
void main(){
  float asp = uRes.x/uRes.y;
  float t = uTime*uP[0]*(1.0 + uP[15]*uBass);
  float kk = uP[14]*exp(-uKick*5.0);
  vec2 q = vUv*vec2(asp,1.0)*uP[2]*3.0;
  // flowing refraction: the gradient of a moving noise field bends the picture like a water surface
  float e = 0.05;
  float n0 = fbm(q + vec2(t*0.4, -t*0.3)), nx = fbm(q + vec2(e,0) + vec2(t*0.4, -t*0.3)), ny = fbm(q + vec2(0,e) + vec2(t*0.4, -t*0.3));
  vec2 g = vec2(nx-n0, ny-n0)/e;
  float ring = sin(length((vUv-0.5)*vec2(asp,1.0))*40.0 - uTime*12.0)*kk;   // a ripple ring on the kick
  vec2 uv = vUv + g*0.012*uP[1]*(1.0 + kk) + normalize(vUv-0.5+1e-4)*ring*0.006;
  vec3 src = tx(uv).rgb;
  float l = luma(src);
  // wet rims: gradient of the refracted brightness, made thin and hot
  vec2 px = 1.5/uRes;
  float gx = L(uv+vec2(px.x,0)) - L(uv-vec2(px.x,0)), gy = L(uv+vec2(0,px.y)) - L(uv-vec2(0,px.y));
  float edge = length(vec2(gx,gy));
  float rim = pow(clamp(edge*4.0, 0.0, 1.0), uP[6])*uP[5];
  // caustic web on the bright parts
  vec2 wq = vUv*vec2(asp,1.0)*12.0/uP[4] + g*0.6;
  float w = web(wq, t*1.5);
  float wl = exp(-w*w*90.0) + 0.5*exp(-w*w*12.0);
  float mask = smoothstep(uP[11], uP[11] + 0.35, l);
  float caust = wl*mask*uP[3];
  // grade: crushed darks, bright parts washed toward the tint, part of the original colour kept
  vec3 tint = hsv2rgb(vec3(uP[7], 0.65*uCol.x, uCol.y));
  float lc = pow(clamp(l, 0.0, 1.0), uP[9]);
  vec3 base = mix(tint*lc*1.15, src*pow(max(l,1e-3), uP[9]-1.0), uP[8]);
  base = mix(base, vec3(1.0), smoothstep(0.85, 1.0, lc)*0.3);
  // inside the web the cells go dark like water drops, the borders stay lit
  base *= 1.0 - mask*uP[3]*0.6*smoothstep(0.05, 0.3, w);
  base += tint*0.05*(1.0 - lc);                          // dark teal haze instead of pure black
  vec3 hot = mix(tint, vec3(1.0), 0.55);
  vec3 o = base*uP[10] + hot*(rim*(0.4 + l) + caust*(0.6 + l));
  // soft glow from a few blurred taps of the bright areas
  vec3 gl = vec3(0.0);
  for(int i=0;i<8;i++){ float a = float(i)*0.785 + 0.3; vec2 d = vec2(cos(a), sin(a))*(0.012 + 0.008*float(i&1));
    gl += max(tx(uv + d).rgb - 0.5, 0.0); }
  o += tint*luma(gl)/8.0*uP[13]*2.5;
  // floating sparkles drifting through the bright parts
  vec2 sp = vUv*uRes/6.0 + vec2(0.0, uTime*4.0);
  float s = step(0.996, hash(floor(sp)))*smoothstep(0.5, 0.0, length(fract(sp)-0.5));
  o += hot*s*uP[12]*(0.3 + mask)*(0.5 + 0.5*sin(uTime*7.0 + hash(floor(sp))*40.0));
  o *= 1.0 + kk*0.3;
  fragColor = vec4(clamp(o, 0.0, 1.0), 1.0); }`,
  },
  {
    // broken glass: the picture is seen through a shattered pane. Shards spread out from an impact point,
    // each shard shifted, rotated and zoomed a little, with bright cut edges, dark cracks, colour split,
    // scratches and dust; shards can fall out, and on the kick the glass breaks again in a new pattern
    id: 'glass', name: 'Broken Glass (shards)',
    params: [P('shards', 'Shard count', 2, 30, 9), P('rings', 'Rings (radial split)', 1, 12, 4), P('cx', 'Impact X', 0, 1, 0.42), P('cy', 'Impact Y', 0, 1, 0.55),
      P('shift', 'Shard shift', 0, 3, 1), P('rot', 'Shard rotation', 0, 3, 1), P('zoom', 'Shard zoom', 0, 2, 0.6),
      P('crack', 'Crack width', 0, 3, 1), P('edge', 'Edge glow', 0, 3, 0.8), P('split', 'Colour split', 0, 3, 1),
      P('missing', 'Missing shards', 0, 1, 0.12), P('dust', 'Scratches & dust', 0, 2, 0.7), P('kick', 'Kick shake', 0, 2, 0.8),
      OPT('reshatter', 'New pattern', ['Never', 'Every kick', 'Every 4 kicks', 'Every beat']), P('drift', 'Slow drift', 0, 2, 0.4),
      P('mix', 'Intact picture', 0, 1, 0)],
    frag: `
float SEED, NA, G, LG;
float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)))*43758.5453); }
vec2 C;
// shard seed points sit on a jittered polar grid around the impact: ring k, sector j (in aspect-corrected units)
vec2 seedPt(float k, float j){
  j = mod(j, NA);
  float h1 = hh(vec2(k, j) + SEED), h2 = hh(vec2(k, j) + SEED + 13.1);
  float rr = 0.035*pow(G, k + 0.5 + (h1 - 0.5)*0.7);
  float aa = (j + 0.5 + (h2 - 0.5)*0.8 + hash1(k + SEED)*0.5)/NA*TAU;
  return C + vec2(cos(aa), sin(aa))*rr; }
void main(){
  float asp = uRes.x/uRes.y;
  int rs = int(uP[13] + 0.5);
  float cnt = rs == 1 ? uKickN : rs == 2 ? floor(uKickN/4.0) : rs == 3 ? uBeats : 0.0;
  SEED = floor(cnt)*7.31;
  NA = floor(uP[0]); G = pow(50.0, 1.0/uP[1]); LG = log(G);
  C = vec2(uP[2]*asp, uP[3]);
  vec2 x = vUv*vec2(asp, 1.0);
  vec2 d = x - C;
  float r = length(d) + 1e-5, a = atan(d.y, d.x);
  float kr = floor(log(r/0.035)/LG), ja = floor((a/TAU + 1.0)*NA);
  // nearest seed among the neighbouring rings/sectors (a tiny core cell sits on the impact itself)
  vec2 p1 = C; vec2 id = vec2(-9.0, 0.0); float d1 = length(x - C)*1.6;
  for(int dk=-2; dk<=1; dk++) for(int dj=-2; dj<=2; dj++){
    float k = kr + float(dk); if(k < 0.0) continue;
    vec2 p = seedPt(k, ja + float(dj)); float dd = length(x - p);
    if(dd < d1){ d1 = dd; p1 = p; id = vec2(k, mod(ja + float(dj), NA)); } }
  // distance to the nearest straight cut (bisector to every other neighbour)
  float bd = 9.0;
  for(int dk=-2; dk<=1; dk++) for(int dj=-2; dj<=2; dj++){
    float k = kr + float(dk); if(k < 0.0) continue;
    vec2 p = seedPt(k, ja + float(dj)); if(length(p - p1) < 1e-5) continue;
    vec2 n = normalize(p - p1); bd = min(bd, dot(x - (p + p1)*0.5, -n)); }
  if(id.x > -1.0){ vec2 n = normalize(C - p1); bd = min(bd, dot(x - (C + p1)*0.5, -n)); }
  float bpx = bd*uRes.y;                                  // distance to the cut in pixels
  float h1 = hh(id + SEED + 1.3), h2 = hh(id + SEED + 5.9), h3 = hh(id + SEED + 9.1), h4 = hh(id + SEED + 2.2);
  float kk = uP[12]*exp(-uKick*6.0);
  float t = uTime*uP[14];
  // each shard: own small rotation, zoom and shift (plus a slow drift and a kick shake)
  float ang = (h1 - 0.5)*0.12*uP[5]*(1.0 + kk) + sin(t + h2*TAU)*0.02*uP[5];
  float zm = 1.0 + (h2 - 0.5)*0.15*uP[6];
  vec2 sh2 = (vec2(h3, h4) - 0.5)*0.04*uP[4]*(1.0 + kk*2.0) + vec2(sin(t*0.7 + h1*TAU), cos(t*0.6 + h3*TAU))*0.006*uP[14];
  vec2 p = mat2(cos(ang), -sin(ang), sin(ang), cos(ang))*(x - p1)/zm;
  vec2 suv = (p1 + p)/vec2(asp, 1.0) + sh2;
  // colour split grows toward the shard's cut edges
  float near = exp(-bpx/25.0);
  vec2 cs = normalize(d + 1e-4)/uRes*uP[9]*(1.5 + 8.0*near);
  vec3 col = vec3(tx(suv + cs).r, tx(suv).g, tx(suv - cs).b);
  col *= 0.88 + 0.24*h2;                                  // each pane a slightly different brightness
  // scratches and dust on the glass
  vec2 q = vUv*uRes;
  float sa = h1*TAU; vec2 sd = vec2(cos(sa), sin(sa));
  float scr = smoothstep(0.92, 1.0, sin(dot(q, vec2(-sd.y, sd.x))*0.3 + h3*50.0))*step(0.75, hash(floor(dot(q, sd)/60.0) + id));
  float dst = step(0.997, hash(floor(q/2.0) + SEED));
  col += vec3(0.8)*(scr*0.1 + dst*0.45)*uP[11];
  // missing shards fall out to black (with a little dust)
  if(h4 < uP[10] && id.x > 0.5) col = vec3(dst*0.35*uP[11]);
  // cracks: thin dark gap, a hot rim on the cut and a soft bevel highlight
  float cw = 1.2*uP[7]*(1.0 + kk);
  float crack = 1.0 - smoothstep(cw*0.5, cw + 0.8, bpx);
  float rim = exp(-pow((bpx - cw - 1.2)/1.3, 2.0))*uP[8]*(0.4 + 0.6*h3);
  float bev = exp(-bpx/6.0)*uP[8]*0.25*(0.5 + 0.5*sin(a*2.0 + h1*TAU));
  col = mix(col, vec3(0.0), crack*0.92);
  col += vec3(0.85, 0.95, 1.0)*(rim*0.6 + bev);
  col = mix(col, tx(vUv).rgb, uP[15]);
  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0); }`,
  },
  {
    // time echo: copies of the picture from a moment ago laid over each other (a frame cache + composite),
    // so moving arms and heads leave a fan of themselves. Darkest wins on light backgrounds, lightest on dark ones
    id: 'echo', frames: true, vcol: true, name: 'Time Echo (delay copies)',
    params: [P('copies', 'Copies', 1, 16, 8, { int: true }), P('step', 'Frames between copies', 1, 12, 3, { int: true }),
      OPT('mode', 'Combine', ['Darkest (light background)', 'Lightest (dark background)', 'Average (ghosts)', 'Stack (newest on top)', 'Difference']),
      P('fade', 'Older copies fade', 0, 1, 0.3), P('key', 'Background cut (stack)', 0, 1, 0.25),
      P('tint', 'Tint old copies', 0, 1, 0), P('hue', 'Tint colour', 0, 1, 0.55), P('hueStep', 'Rainbow per copy', 0, 0.3, 0),
      P('shift', 'Copies drift (px)', 0, 40, 0), P('angle', 'Drift direction', 0, 1, 0.25),
      OPT('react', 'Music', ['None', 'Copies follow level', 'Freeze on kick', 'Step follows bass']), P('now', 'Live picture on top', 0, 1, 1)],
    frag: FRAMES_GLSL + `
void main(){
  int mode = int(uP[2] + 0.5), react = int(uP[10] + 0.5);
  float copies = uP[0], stp = uP[1];
  if(react == 1) copies = max(1.0, floor(copies*clamp(uLevel*1.6, 0.0, 1.0) + 0.5));
  if(react == 3) stp = max(1.0, floor(stp*(0.4 + uBass*1.4) + 0.5));
  float freeze = react == 2 ? min(floor(uKick*60.0), uHistN - 1.0 - copies*stp) : 0.0;   // hold the copies still right after a kick
  freeze = max(freeze, 0.0);
  vec3 cur = tx(vUv).rgb;
  vec3 acc = mode == 0 ? vec3(1.0) : vec3(0.0);
  float wsum = 0.0;
  vec2 dir = vec2(cos(uP[9]*TAU), sin(uP[9]*TAU))*uP[8]/uRes;
  for(int i = 16; i >= 1; i--){            // oldest first, so Stack puts the newer ones on top
    float fi = float(i);
    if(fi > copies) continue;
    float d = fi*stp + freeze;
    if(d > uHistN - 1.0) continue;
    float age = fi/max(copies, 1.0);
    vec3 c = frameAt(vUv - dir*fi, d).rgb;
    vec3 tc = hsv2rgb(vec3(fract(uP[6] + uP[7]*fi), 0.8*uCol.x, uCol.y));
    c = mix(c, tc*luma(c)*1.6, uP[5]*age);
    float w = 1.0 - uP[3]*age;
    if(mode == 0) acc = min(acc, mix(vec3(1.0), c, w));
    else if(mode == 1) acc = max(acc, c*w);
    else if(mode == 2){ acc += c*w; wsum += w; }
    else if(mode == 3){
      vec3 bg = frameAt(vUv, uHistN - 1.0).rgb;            // the oldest frame stands in for the background
      float m = smoothstep(uP[4]*0.5, uP[4] + 0.05, length(c - bg));
      acc = mix(acc, c, m*w); }
    else acc = max(acc, abs(c - cur)*w*2.0);
  }
  vec3 o;
  if(mode == 0) o = min(acc, mix(vec3(1.0), cur, uP[11]));
  else if(mode == 1) o = max(acc, cur*uP[11]);
  else if(mode == 2) o = (acc + cur*uP[11]*2.0)/(wsum + uP[11]*2.0 + 1e-4);
  else if(mode == 3){ vec3 bg = frameAt(vUv, uHistN - 1.0).rgb; float m = smoothstep(uP[4]*0.5, uP[4] + 0.05, length(cur - bg));
    o = mix(mix(cur, acc, step(0.001, length(acc))), cur, m*uP[11]); }
  else o = acc + cur*uP[11]*0.3;
  fragColor = vec4(clamp(o, 0.0, 1.0), 1.0); }`,
  },
  {
    // blob track: the picture is cut into a coarse grid, cells where something moves (or is bright / dark / colourful)
    // light up as blocky blobs: dark scanline glitch inside with rainbow fringes, a thin light outline around each
    // merged blob, long thin lines joining blobs, and a horizontal pixel stretch that smears the picture sideways
    id: 'blobtrack', frames: true, name: 'Blob Track (boxes, lines, stretch)',
    params: [P('cell', 'Cell size (px)', 6, 80, 22), OPT('track', 'Track', ['Motion', 'Bright', 'Dark', 'Colourful', 'Random']),
      P('thr', 'Threshold', 0, 1, 0.35), P('amount', 'Amount', 0, 1, 0.45), P('rate', 'Updates per second', 1, 30, 10),
      OPT('fill', 'Inside boxes', ['Scan glitch', 'Invert', 'Dark', 'Edges', 'Clear']), P('rainbow', 'Rainbow fringe', 0, 2, 1),
      P('outline', 'Outline', 0, 2, 1), P('lines', 'Lines', 0, 16, 6, { int: true }), P('lineOp', 'Line brightness', 0, 1, 0.7),
      P('stretch', 'Pixel stretch', 0, 1, 0), P('keepW', 'Stretch: sharp strip width', 0, 1, 0.25), OFF(OPT('stretchOn', 'Stretch on', ['Always', 'Kick', 'Drop', 'Random'])),
      P('kick', 'Kick: more boxes', 0, 1, 0.5), P('big', 'Merge into bigger blocks', 0, 1, 0.4)],
    frag: FRAMES_GLSL + `
float TQ;   // quantised time (the tracker updates a few times per second)
float act(vec2 c){   // activity of grid cell c (0..1)
  vec2 cs = uP[0]/uRes;
  // bigger blocks: some cells take the value of their 2x2 parent
  if(hash(floor(c/2.0) + TQ*0.37) < uP[14]) c = floor(c/2.0)*2.0 + 0.5;
  vec2 uv = (c + 0.5)*cs;
  int tm = int(uP[1] + 0.5);
  float a = 0.0;
  for(int j = 0; j < 4; j++){
    vec2 o = (vec2(hash1(float(j)*3.1), hash1(float(j)*7.7)) - 0.5)*cs*0.8;
    vec3 c0 = tx(uv + o).rgb, c1 = frameAt(uv + o, 3.0).rgb;
    float v = tm == 0 ? length(c0 - c1)*3.0 : tm == 1 ? luma(c0) : tm == 2 ? 1.0 - luma(c0) :
      tm == 3 ? (max(c0.r, max(c0.g, c0.b)) - min(c0.r, min(c0.g, c0.b)))*1.6 : hash(c + TQ);
    a += v*0.25; }
  float jit = (hash(c + TQ*1.3) - 0.5)*0.5;         // per-cell jitter makes the blobs ragged
  float th = mix(0.9, 0.05, uP[3]) + uP[2]*0.5 - 0.25 - uP[13]*0.3*exp(-uKick*5.0);
  return step(th, a + jit*0.4); }
float seg(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba)/dot(ba, ba), 0.0, 1.0); return length(pa - ba*h); }
void main(){
  TQ = floor(uTime*uP[4]);
  vec2 px = vUv*uRes;
  // pixel stretch: outside a sharp vertical strip each row repeats the pixel at the strip's edge
  vec2 uv = vUv;
  int so = int(uP[12] + 0.5);
  float sOn = so == 0 ? 1.0 : so == 1 ? step(uKick, 0.25) : so == 2 ? step(0.5, uDrop) : so == 3 ? step(0.6, hash1(TQ*0.71)) : 0.0;
  float sAmt = uP[10]*sOn;
  if(sAmt > 0.0){
    float c0 = 0.2 + 0.6*hash1(floor(uTime*uP[4]*0.25) + 3.0), w = uP[11]*0.5;
    float band = hash(vec2(floor(px.y/(4.0 + 40.0*hash1(floor(px.y/60.0)))), TQ));   // ragged row bands
    if(band < sAmt*1.2) uv.x = clamp(uv.x, c0 - w, c0 + w); }
  vec3 src = tx(uv).rgb;
  vec2 cell = floor(px/uP[0]);
  float a = act(cell);
  vec3 o = src;
  if(a > 0.5){
    int fm = int(uP[5] + 0.5);
    vec2 e1 = vec2(2.0/uRes.x, 0.0);
    vec3 edge = abs(tx(uv + e1).rgb - tx(uv - e1).rgb) + abs(tx(uv + e1.yx*uRes.x/uRes.y).rgb - tx(uv - e1.yx*uRes.x/uRes.y).rgb);
    vec3 g;
    if(fm == 0){
      // scan glitch: dark, greenish, horizontal scan lines, each channel slipped sideways
      float sh = (hash(vec2(floor(px.y/3.0), TQ)) - 0.5)*6.0/uRes.x;
      vec3 sl = vec3(tx(uv + vec2(sh + 3.0/uRes.x, 0.0)).r, tx(uv).g, tx(uv - vec2(sh + 3.0/uRes.x, 0.0)).b);
      g = sl*0.35 + edge*1.2;
      g *= vec3(0.75, 1.1, 0.7);
      g *= 0.55 + 0.45*step(1.0, mod(px.y, 3.0));
    } else if(fm == 1) g = 1.0 - src;
    else if(fm == 2) g = src*0.2;
    else if(fm == 3) g = edge*2.0;
    else g = src;
    // rainbow fringe where things move or change fast
    float mv = length(src - frameAt(uv, 2.0).rgb);
    float rb = smoothstep(0.08, 0.4, mv + luma(edge)*0.6)*uP[6];
    g += hsv2rgb(vec3(fract(px.x*0.004 - px.y*0.006 + uTime*0.3), 0.9, 1.0))*rb*0.5*step(0.7, hash(floor(cell/3.0) + TQ*0.9))*smoothstep(0.3, 0.6, luma(edge)*2.0);
    o = g;
  }
  // outline on blob borders (where the neighbouring cell is off)
  vec2 f = fract(px/uP[0])*uP[0];
  float lw = 1.0;
  if(a > 0.5 && uP[7] > 0.0){
    float bL = step(act(cell - vec2(1, 0)), 0.5)*step(f.x, lw), bR = step(act(cell + vec2(1, 0)), 0.5)*step(uP[0] - lw, f.x);
    float bD = step(act(cell - vec2(0, 1)), 0.5)*step(f.y, lw), bU = step(act(cell + vec2(0, 1)), 0.5)*step(uP[0] - lw, f.y);
    o = mix(o, vec3(0.85, 0.9, 0.88), clamp(max(max(bL, bR), max(bD, bU))*uP[7], 0.0, 1.0)); }
  // long thin lines joining active cells (candidates picked at random each update)
  float ln = 0.0; vec2 prev = vec2(-1.0); int nl = int(uP[8] + 0.5);
  vec2 gridN = floor(uRes/uP[0]);
  for(int i = 0; i < 24; i++){
    if(i >= nl*2) break;
    vec2 c = floor(vec2(hash1(float(i)*1.7 + TQ*0.13), hash1(float(i)*2.9 + TQ*0.29))*gridN);
    if(act(c) < 0.5) continue;
    vec2 p = (c + vec2(step(0.5, hash1(float(i) + TQ)), step(0.5, hash1(float(i)*5.0 + TQ))))*uP[0];   // a corner of the cell
    if(prev.x >= 0.0) ln = max(ln, smoothstep(1.2, 0.2, seg(px, prev, p)));
    prev = p; }
  o = mix(o, vec3(0.92), ln*uP[9]);
  fragColor = vec4(clamp(o, 0.0, 1.0), 1.0); }`,
  },
  {
    // tracking HUD: the picture crushed almost to black, feature points on its bright spots get small boxes with a
    // crosshair and a readout (0.219), thin lines join them, big thin circles with tick marks, dotted rulers across
    id: 'trackhud', name: 'Tracking HUD (readouts)',
    params: [P('contrast', 'Contrast', 0, 1, 0.46), P('gamma', 'Gamma', 0, 1, 0.44), P('bright', 'Brightness', 0, 2, 0.5),
      P('density', 'Node density', 0, 1, 0.9), P('thr', 'Track threshold', 0, 1, 0.3), P('opacity', 'Overlay opacity', 0, 1, 1),
      P('rate', 'Overlay FPS', 1, 30, 8), P('readouts', 'Readouts', 0, 1, 1), P('box', 'Box size (px)', 10, 120, 46),
      P('circles', 'Circles', 0, 4, 2, { int: true }), P('lines', 'Lines', 0, 1, 1), P('rulers', 'Dotted rulers', 0, 1, 1),
      P('push', 'Audio push', 0, 1, 0.3), P('glitch', 'Kick glitch bars', 0, 1, 0.3), P('hue', 'Overlay tint', 0, 1, 0.1), P('tintS', 'Tint amount', 0, 1, 0)],
    frag: DIGITS_GLSL + `
float seg(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba)/dot(ba, ba), 0.0, 1.0); return length(pa - ba*h); }
float TQ;
vec2 nodePos(int i){ return vec2(hash1(float(i)*1.31 + TQ*0.173), hash1(float(i)*2.77 + TQ*0.291 + 5.0))*uRes; }
void main(){
  TQ = floor(uTime*uP[6]);
  vec2 px = vUv*uRes;
  vec2 uv = vUv;
  // kick glitch: a few rows slide sideways / stretch
  float gk = uP[13]*step(uKick, 0.2);
  float row = floor(px.y/(6.0 + 30.0*hash1(floor(px.y/50.0) + TQ)));
  if(hash(vec2(row, TQ)) < gk*0.25) uv.x = clamp(uv.x + (hash(vec2(row, TQ + 1.0)) - 0.5)*0.2, 0.0, 1.0);
  vec3 src = tx(uv).rgb;
  // grade: contrast + gamma crush, only the highlights survive
  vec3 g = pow(src, vec3(1.2 + uP[1]*5.5))*(0.4 + uP[0]*2.4)*uP[2]*2.0;
  g = mix(vec3(luma(g)), g, 0.8);
  vec3 o = g;
  // overlay
  vec3 oc = mix(vec3(0.82), hsv2rgb(vec3(uP[14], 0.8, 1.0)), uP[15]);
  float ov = 0.0;
  int N = int(4.0 + uP[3]*28.0);
  float bs = uP[8];
  vec2 prev = vec2(-1.0); int circles = int(uP[9] + 0.5), nc = 0;
  float push = uP[12]*uBass*12.0;
  for(int i = 0; i < 32; i++){
    if(i >= N) break;
    vec2 p = nodePos(i);
    // keep only nodes on bright (tracked) spots; jitter them with the bass
    float l = luma(tx(p/uRes).rgb);
    if(l < uP[4]) continue;
    p += (vec2(hash1(float(i) + uTime*7.0), hash1(float(i)*3.0 + uTime*7.0)) - 0.5)*push;
    vec2 d = abs(px - p);
    float h = hash1(float(i)*9.1 + TQ);
    // box (some nodes only), with crosshair at the node
    if(h < 0.7){
      vec2 hb = vec2(bs*(0.7 + 0.6*hash1(float(i)*4.3)), bs*(0.8 + 0.6*hash1(float(i)*6.1)))*0.5;
      float edge = max(step(abs(d.x - hb.x), 0.5)*step(d.y, hb.y), step(abs(d.y - hb.y), 0.5)*step(d.x, hb.x));
      ov = max(ov, edge*0.55);
      // readout above-right inside the box
      ov = max(ov, numText(px, p + vec2(hb.x - 26.0, hb.y - 9.0), fract(l*7.31 + h)*0.999, 3, 1.4)*uP[7]*0.9); }
    float cross = max(step(d.x, 0.5)*step(d.y, 3.5), step(d.y, 0.5)*step(d.x, 3.5));
    ov = max(ov, cross*0.9);
    // three-line coordinates on one node
    if(i == 1 && uP[7] > 0.0){
      for(int k = 0; k < 3; k++) ov = max(ov, numText(px, p + vec2(8.0, 4.0 - float(k)*9.0), 100.0 + hash1(float(k) + TQ)*800.0, 3, 1.4)*uP[7]); }
    // lines joining consecutive nodes, and the odd long line out
    if(prev.x >= 0.0) ov = max(ov, smoothstep(1.1, 0.2, seg(px, prev, p))*0.6*uP[10]);
    if(h > 0.85) ov = max(ov, smoothstep(1.1, 0.2, seg(px, p, p + vec2(uRes.x*0.35*(h - 0.9)*20.0, (hash1(h*10.0) - 0.5)*uRes.y*0.4)))*0.45*uP[10]);
    prev = p;
    // big circles with outward ticks
    if(nc < circles && h > 0.3){
      nc++;
      float R = uRes.y*(0.18 + 0.2*hash1(float(i)*11.0 + floor(TQ/8.0)));
      float r = length(px - p), a = atan(px.y - p.y, px.x - p.x);
      float arc = step(0.25, fract(a/TAU + hash1(float(i)) ));   // part of the circle missing
      ov = max(ov, smoothstep(1.2, 0.2, abs(r - R))*0.5*arc);
      float tk = step(fract(a/TAU*90.0), 0.12)*step(R, r)*step(r, R + 5.0 + 4.0*step(fract(a/TAU*9.0), 0.012));
      ov = max(ov, tk*0.5*arc); }
  }
  // dotted rulers across the screen with ticks
  for(int k = 0; k < 3; k++){
    float y = floor(hash1(float(k)*5.3 + floor(TQ/6.0))*uRes.y);
    float on = step(abs(px.y - y), 0.5)*step(mod(px.x, 6.0), 2.0);
    float tick = step(abs(px.y - y), 4.0)*step(mod(px.x, 64.0), 1.0);
    ov = max(ov, (on*0.35 + tick*0.4)*uP[11]); }
  o = mix(o, oc, clamp(ov*uP[5], 0.0, 1.0));
  fragColor = vec4(clamp(o, 0.0, 1.0), 1.0); }`,
  },
  {
    // stipple poster: the picture becomes two-tone ink (cream on black) made of fine stipple dots, framed by a poster
    // layout: thin border with a ruler, big vertical title in a side column, checker strip, crosshair target,
    // caption block with a highlighted first line and a running timecode, barcode, twinkling four-point stars
    id: 'poster', vcol: true, name: 'Stipple Poster (layout)',
    params: [P('contrast', 'Contrast', 0, 1, 0.55), P('level', 'Ink level', 0, 1, 0.5), P('grain', 'Dot size (px)', 1, 4, 1.4),
      P('soft', 'Dot spread', 0, 1, 0.45), P('grainFps', 'Dot shimmer (fps)', 0, 30, 12), P('hue', 'Ink colour', 0, 1, 0.12),
      P('paper', 'Background', 0, 0.3, 0.04), P('layout', 'Layout', 0, 1, 1), P('stars', 'Stars', 0, 6, 3, { int: true }),
      P('kick', 'Kick punch', 0, 1, 0.4), OPT('fit', 'Poster', ['Full frame', 'Square (centred)']), P('margin', 'Margin', 0, 0.15, 0.035),
      P('colW', 'Title column', 0.04, 0.2, 0.085)],
    texts: [{ key: 'title', label: 'Title', value: 'UNIVERSE' }, { key: 'l1', label: 'Line 1', value: 'BP / RESTRICTED VISUAL' },
      { key: 'l2', label: 'Line 2', value: 'BURROWS PRODUCTION' }, { key: 'l3', label: 'Line 3', value: 'LOOK STIPPLE / GOLD' }],
    overlay(g, w, h, v, t, time, a) {
      if (v.layout < 0.01) return;
      const sq = v.fit > 0.5;
      const S = sq ? h : w, x0 = sq ? (w - h) / 2 : 0;
      const m = Math.round(v.margin * h), L = x0 + m, T = m, R = x0 + S - m, B = h - m;
      // same ink as the stipple: hsv(hue, 0.36, 0.97)
      const hh = v.hue * 6, f = hh - Math.floor(hh), V = 0.97, p0 = V * (1 - 0.36), q = V * (1 - 0.36 * f), t0 = V * (1 - 0.36 * (1 - f));
      const rgb = [[V, t0, p0], [q, V, p0], [p0, V, t0], [p0, q, V], [t0, p0, V], [V, p0, q]][Math.floor(hh) % 6];
      const ink = `rgb(${rgb.map((c) => Math.round(c * 255)).join(',')})`;
      g.globalAlpha = v.layout; g.strokeStyle = ink; g.fillStyle = ink; g.lineWidth = Math.max(1, h / 900);
      const px = h / 1080;
      g.strokeRect(L + 0.5, T + 0.5, R - L, B - T);
      // title column on the right
      const cw = Math.round(v.colW * S), cx = R - cw;
      g.beginPath(); g.moveTo(cx + 0.5, T); g.lineTo(cx + 0.5, B); g.stroke();
      const title = (t.title || '').toUpperCase();
      if (title) {
        g.save(); g.translate(cx + cw / 2, (T + B) / 2); g.rotate(-Math.PI / 2);
        let fs = cw * 0.86;
        g.font = `bold ${fs}px Impact, "Arial Narrow", "Haettenschweiler", sans-serif`;
        const tw = g.measureText(title).width, maxW = (B - T) * 0.62;
        if (tw > maxW) { fs *= maxW / tw; g.font = `bold ${fs}px Impact, "Arial Narrow", "Haettenschweiler", sans-serif`; }
        g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(title, 0, fs * 0.04); g.restore();
      }
      // ruler ticks down the left border
      for (let y = T + 20 * px, i = 0; y < B - 100 * px; y += 18 * px, i++) { g.fillRect(L, Math.round(y), (i % 5 ? 6 : 11) * px, Math.max(1, px)); }
      // checker strip top-left
      const cs = 7 * px;
      for (let i = 0; i < 10; i++) for (let j = 0; j < 2; j++) if ((i + j) % 2 === 0) g.fillRect(L + 16 * px + i * cs, T + 14 * px + j * cs, cs, cs);
      // crosshair target top-right of the picture area
      const tx = cx - 28 * px, ty = T + 34 * px, tr = 9 * px;
      g.beginPath(); g.arc(tx, ty, tr, 0, Math.PI * 2); g.moveTo(tx - tr * 1.7, ty); g.lineTo(tx + tr * 1.7, ty); g.moveTo(tx, ty - tr * 1.7); g.lineTo(tx, ty + tr * 1.7); g.stroke();
      // caption block bottom-left: first line highlighted, then two lines, then the running timecode
      const fs = Math.round(17 * px);
      g.font = `${fs}px Consolas, "Courier New", monospace`; g.textBaseline = 'top';
      const fr = Math.floor(time * 30), tc = 'TC ' + [Math.floor(fr / 108000) % 24, Math.floor(fr / 1800) % 60, Math.floor(fr / 30) % 60, fr % 30].map((n) => String(n).padStart(2, '0')).join(':');
      const lines = [t.l1 || '', t.l2 || '', t.l3 || '', tc];
      let ly = B - 16 * px - lines.length * fs * 1.3;
      lines.forEach((ln, i) => {
        if (i === 0 && ln) { const lw = Math.max(g.measureText(ln).width + 8 * px, 360 * px); g.fillRect(L + 14 * px, ly - 2 * px, lw, fs * 1.2); g.fillStyle = '#0b0a08'; g.fillText(ln, L + 18 * px, ly); g.fillStyle = ink; }
        else g.fillText(ln, L + 18 * px, ly);
        ly += fs * 1.3; });
      // barcode bottom-right of the picture area
      let bx = cx - 70 * px; const by = B - 46 * px, bh = 30 * px;
      for (let i = 0; i < 26; i++) { const bw = (1 + ((i * 7919) % 3)) * px; if ((i * 31) % 5 !== 0) g.fillRect(Math.round(bx), by, Math.max(1, Math.round(bw)), bh); bx += bw + 1.6 * px; }
      // small cross at bottom centre of the picture
      const mx = (L + cx) / 2; g.fillRect(mx - 5 * px, B - 24 * px, 10 * px, Math.max(1, px)); g.fillRect(mx - px / 2, B - 29 * px, Math.max(1, px), 10 * px);
      // twinkling four-point stars
      const n = Math.round(v.stars);
      for (let i = 0; i < n; i++) {
        const seed = Math.floor(time / 4 + i * 0.37);
        const rnd = (k) => { const x = Math.sin((seed * 12.9898 + i * 78.233 + k * 37.719)) * 43758.5453; return x - Math.floor(x); };
        const sx = L + (0.08 + 0.8 * rnd(1)) * (cx - L), sy = T + (0.1 + 0.8 * rnd(2)) * (B - T);
        const tw = 0.5 + 0.5 * Math.sin(time * (2 + rnd(3) * 3) + i * 2), r = (10 + 10 * rnd(4)) * px * (0.6 + 0.6 * tw);
        g.beginPath(); g.moveTo(sx, sy - r); g.quadraticCurveTo(sx, sy, sx + r * 0.75, sy); g.quadraticCurveTo(sx, sy, sx, sy + r);
        g.quadraticCurveTo(sx, sy, sx - r * 0.75, sy); g.quadraticCurveTo(sx, sy, sx, sy - r); g.fill();
      }
      g.globalAlpha = 1;
    },
    frag: `
uniform sampler2D uOvl;
void main(){
  vec2 px = gl_FragCoord.xy;
  float gs = uP[2];
  vec2 cell = floor(px/gs);
  vec2 uv = (cell + 0.5)*gs/uRes;
  float l = luma(tx(uv).rgb);
  // tone curve: contrast around the ink level, the kick punches it up
  float k = uP[9]*exp(-uKick*5.0);
  float c = 1.0 + uP[0]*3.0 + k*1.5;
  float tone = clamp((l + (uP[1] - 0.5)*0.8 + k*0.1 - 0.5)*c + 0.5, 0.0, 1.0);
  // stipple: a dot is inked where the tone beats a random threshold; spread curves the grey zone
  float seed = floor(uTime*uP[4]);
  float r = hash(cell + seed*17.0);
  tone = pow(tone, mix(2.0, 0.6, uP[3]));
  float ink = step(r, tone)*step(0.002, tone);
  vec3 inkC = hsv2rgb(vec3(uP[5], 0.36*uCol.x, 0.97*uCol.y));
  vec3 paper = vec3(uP[6]*1.1, uP[6], uP[6]*0.8);
  vec3 o = mix(paper, inkC, ink);
  // poster mode: outside the square stays paper
  if(uP[10] > 0.5 && abs(px.x - uRes.x*0.5) > uRes.y*0.5) o = paper;
  vec4 ov = texture(uOvl, vUv);
  o = mix(o, ov.rgb, ov.a);
  fragColor = vec4(o, 1.0); }`,
  },
];
