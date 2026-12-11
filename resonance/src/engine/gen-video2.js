// Generators made from reference videos (batch 2).
import { VLIB } from './gen-video.js';
const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]) });
const F = (s) => VLIB + s;

// a procedural open hand (palm + 5 fingers) for the photo generators
const HAND = `
float sdCap(vec2 p, vec2 a, vec2 b, float r){ return sdSeg(p, a, b) - r; }
float smin(float a, float b, float k){ float h = clamp(0.5 + 0.5*(b - a)/k, 0.0, 1.0); return mix(b, a, h) - k*h*(1.0 - h); }
float handSD(vec2 p, float sd, float spread){
  float d = sdBox(p - vec2(0.0, -0.05), vec2(0.17, 0.2)) - 0.06;
  d = smin(d, sdCap(p, vec2(0.0, -0.3), vec2(0.0, -0.6), 0.13), 0.05);
  for(int i = 0; i < 4; i++){
    float fi = float(i);
    float x = -0.15 + fi*0.1;
    float ang = (fi - 1.5)*0.12*spread + (hash1(sd + fi) - 0.5)*0.15;
    float L = (fi == 1.0 || fi == 2.0 ? 0.36 : 0.3) + 0.04*hash1(sd*3.0 + fi);
    vec2 a = vec2(x, 0.17); vec2 b = a + vec2(sin(ang), cos(ang))*L;
    d = smin(d, sdCap(p, a, b, 0.045 - fi*0.002), 0.03);
  }
  float ta = -0.9*spread - 0.2 + (hash1(sd*5.0) - 0.5)*0.3;
  vec2 a = vec2(-0.2, -0.12); vec2 b = a + vec2(sin(ta), cos(ta))*0.28;
  d = smin(d, sdCap(p, a, b, 0.05), 0.04);
  return d; }
`;

export const VIDEO_GENERATORS_2 = [
  // ------------------------------------------------------------------ 14. Hand photo cards (VHS)
  {
    id: 'v_handcards', name: 'Hand Photo Cards (VHS archive)',
    params: [
      P('every', 'New card every N beats', 1, 8, 2, { int: true }), P('jitter', 'Card jitter', 0, 1, 0.4), P('vhs', 'VHS noise', 0, 1, 0.6),
      P('spread', 'Finger spread', 0, 1.5, 0.8), P('paper', 'Paper border', 0, 1, 0.8), P('tone', 'Warm tone', 0, 1, 0.3),
    ],
    frag: F(HAND + `
void main(){
  vec2 p = centered(); vec2 fc = gl_FragCoord.xy;
  float seg = floor(uBeats/uP[0]);
  float s = hash1(seg*7.3 + 1.0);
  // VHS line jitter
  float lj = (noise(vec2(fc.y*0.05, uTime*8.0)) - 0.5)*0.01*uP[2] + step(0.985, hash(vec2(floor(fc.y/3.0), floor(uTime*20.0))))*0.03*uP[2];
  p.x += lj;
  vec2 cp = p - (vec2(hash1(s*3.0), hash1(s*5.0)) - 0.5)*vec2(0.5, 0.15)*uP[1];
  float ca = (hash1(s*9.0) - 0.5)*0.12*uP[1];
  cp = rot(ca)*cp;
  vec2 cs = vec2(0.55 + 0.15*hash1(s*2.0), 0.78);
  vec3 col = vec3(0.01);
  float card = sdBox(cp, cs);
  if(card < 0.0){
    float border = 0.04*uP[4];
    vec3 paper = mix(vec3(0.9, 0.88, 0.84), vec3(0.95, 0.9, 0.8), uP[5]);
    vec2 ip = cp;
    float inner = sdBox(ip, cs - border);
    bool dark = hash1(s*11.0) < 0.5;
    vec3 bgc = dark ? vec3(0.08 + 0.1*hash1(s)) : vec3(0.55 + 0.3*hash1(s*4.0));
    bgc *= 0.85 + 0.3*fbm(ip*3.0 + s*10.0);
    vec2 hp = rot((hash1(s*13.0) - 0.5)*0.5)*(ip*1.25/ (0.8 + 0.4*hash1(s*17.0)) + vec2(0.0, 0.2));
    float hd = handSD(hp, s*40.0, uP[3]*(0.4 + 0.8*hash1(s*19.0)));
    float sk = 0.55 + 0.35*fbm(hp*12.0 + s) + 0.2*smoothstep(0.0, -0.08, hd);
    float wr = abs(sin(hp.y*60.0 + fbm(hp*8.0)*6.0))*0.08;
    vec3 skin = vec3(sk - wr)*(dark ? 1.0 : 0.85);
    vec3 photo = mix(bgc, skin, 1.0 - smoothstep(-0.004, 0.004, hd));
    photo = mix(photo, photo*0.4, (1.0 - smoothstep(0.0, 0.03, abs(hd)))*0.4);
    photo *= mix(vec3(1.0), vec3(1.05, 0.98, 0.88), uP[5]);
    col = mix(paper, photo, 1.0 - smoothstep(-0.003, 0.003, inner));
    col *= 0.9 + 0.1*hash(floor(fc/2.0));
  }
  // VHS bottom noise band + chroma
  float band = smoothstep(0.92, 1.0, 1.0 - abs(vUv.y - 0.06)*12.0)*uP[2];
  col = mix(col, vec3(hash(floor(fc/vec2(4.0, 1.0)) + floor(uTime*30.0))), band*0.8);
  col.r = mix(col.r, col.r*1.05, uP[2]);
  col += (grainN(fc) - 0.5)*0.08*uP[2];
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 15. Blue ink bubbles on paper
  {
    id: 'v_inkbubbles', name: 'Blue Ink Bubbles (paper)',
    params: [
      P('count', 'Bubbles', 3, 9, 7, { int: true }), P('size', 'Size', 0.5, 2.5, 1.6), P('speed', 'Drift', 0, 2, 0.5),
      P('fibers', 'Radial fibres', 0, 1, 0.7), P('ink', 'Ink strength', 0.3, 2, 1), P('hue', 'Ink colour', 0, 1, 0.61),
      P('drop', 'Drop + thread', 0, 1, 1),
    ],
    frag: F(`
void main(){
  vec2 p = centered(); float t = uTime*uP[2];
  vec3 paper = vec3(0.97, 0.93, 0.88)*(0.97 + 0.03*noise(p*40.0));
  float A = 0.0;
  int N = int(uP[0] + 0.5);
  for(int i = 0; i < 9; i++){
    if(i >= N) break;
    float fi = float(i);
    float y = 0.62 - fi*(1.3/float(N)) + 0.05*sin(t*0.4 + fi);
    vec2 c = vec2(sin(t*0.3 + fi*1.3)*0.12*(1.0 + fi*0.1), y);
    float r = (0.1 + 0.16*hash1(fi*3.1) + 0.04*sin(t*0.5 + fi*2.0))*uP[1]*(1.0 - fi*0.05) + uBass*0.02;
    vec2 o = c + (vec2(hash1(fi*5.0), hash1(fi*7.0)) - 0.5)*r*0.8;
    float d = length(p - c)/r;
    if(d < 1.15){
      float body = 1.0 - smoothstep(0.97, 1.0, d);
      float a = 0.16*body;
      a += 0.35*smoothstep(0.85, 0.99, d)*body;
      a += 0.7*exp(-length(p - o)/(r*0.18))*body;
      float ang = atan(p.y - o.y, p.x - o.x);
      float fib = smoothstep(0.55, 1.0, sin(ang*120.0 + noise(vec2(ang*8.0, fi))*8.0));
      a += 0.12*fib*uP[3]*body*smoothstep(0.1, 0.6, length(p - o)/r);
      float sp = step(0.985, hash(floor((p - c)*220.0) + fi));
      a += sp*0.5*body;
      a += 0.08*(1.0 - smoothstep(0.0, 0.01, abs(d - 1.06)))*step(0.5, hash1(fi*9.0));
      A += a;
    }
  }
  if(uP[6] > 0.0){
    vec2 dc = vec2(sin(t*0.3 + 9.1)*0.06, -0.82);
    float dd = length((p - dc)*vec2(1.0, 0.8 + 0.4*step(p.y, dc.y)));
    A += (1.0 - smoothstep(0.045, 0.05, dd))*0.9*uP[6];
    A += lineA(abs(p.x - dc.x - 0.01*sin(p.y*10.0)), PX()*0.6)*step(dc.y, p.y)*step(p.y, dc.y + 0.25)*0.4*uP[6];
  }
  vec3 ink = hsv(uP[5], 0.85, 1.0);
  vec3 absorb = (1.0 - ink)*2.2 + 0.25;
  vec3 col = paper*exp(-A*uP[4]*absorb);
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 16. Skin collage (hands windows)
  {
    id: 'v_skincollage', name: 'Skin Collage (hand fragments, grid)',
    params: [
      P('pieces', 'Fragments', 4, 40, 22, { int: true }), P('every', 'Shuffle every N beats', 0.5, 8, 1), P('grid', 'Grid lines', 0, 1, 0.6),
      P('spread', 'Spread', 0.3, 1.5, 0.8), P('tone', 'Skin tone', 0, 1, 0.5), P('glitch', 'Colour glitch', 0, 1, 0.3),
    ],
    frag: F(HAND + `
void main(){
  vec2 p = centered();
  float seg = floor(uBeats/uP[1]);
  vec3 col = vec3(0.0);
  int N = int(uP[0] + 0.5);
  vec3 skinA = mix(vec3(0.72, 0.56, 0.55), vec3(0.85, 0.68, 0.62), uP[4]);
  for(int i = 0; i < 40; i++){
    if(i >= N) break;
    float fi = float(i);
    float h = hash1(fi*3.3 + seg*7.1);
    vec2 c = (vec2(hash1(fi*1.1 + seg), hash1(fi*2.3 + seg*1.3)) - 0.5)*vec2(1.6, 1.2)*uP[3];
    vec2 sz = vec2(0.04 + 0.2*hash1(fi*4.7 + seg), 0.04 + 0.22*hash1(fi*6.1 + seg));
    vec2 q = p - c;
    if(abs(q.x) < sz.x && abs(q.y) < sz.y){
      vec2 tq = q/max(sz.x, sz.y);
      float k = hash1(fi*8.8 + seg);
      vec3 sk = skinA*(0.65 + 0.45*fbm(q*9.0 + fi));
      if(k < 0.4){ float hd = handSD(rot(k*20.0)*tq*0.7, fi + seg, 0.8); sk = mix(sk*0.25, sk*(1.0 + 0.2*smoothstep(0.0, -0.05, hd)), 1.0 - smoothstep(-0.01, 0.01, hd)); }
      else if(k < 0.7){ sk *= 0.7 + 0.4*sin(tq.x*8.0 + fbm(tq*3.0)*3.0); }
      else sk *= 0.8 + 0.3*smoothstep(-1.0, 1.0, tq.y);
      if(hash1(fi*9.9 + seg) < uP[5]*0.2) sk = vec3(0.1, 0.2, 0.6)*sk*2.0;
      col = sk;
    }
    vec2 gq = abs(q) - sz;
    float gl = min(abs(gq.x), abs(gq.y));
    col += vec3(0.35)*lineA(gl, PX()*0.4)*step(max(gq.x, gq.y), 0.08)*uP[2]*0.5;
  }
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 17. Blue windows (glitch rectangles)
  {
    id: 'v_bluewindows', name: 'Blue Windows (rect glitch, stripes)',
    params: [
      P('count', 'Windows', 1, 5, 2, { int: true }), P('every', 'Change every N beats', 0.25, 4, 1), P('stripes', 'Stripe glitch', 0, 1, 0.8),
      P('branches', 'Branch images', 0, 1, 0.5), P('hue', 'Colour', 0, 1, 0.53), P('outline', 'Outlines', 0, 1, 0.7),
    ],
    frag: F(`
void main(){
  vec2 p = centered();
  float seg = floor(uBeats/uP[1]);
  vec3 col = vec3(0.0);
  int N = int(uP[0] + 0.5);
  for(int i = 0; i < 5; i++){
    if(i >= N) break;
    float fi = float(i);
    float s = hash1(seg*3.7 + fi*11.0);
    vec2 c = (vec2(hash1(s*2.0), hash1(s*3.0)) - 0.5)*vec2(1.4, 1.3);
    vec2 sz = vec2(0.2 + 0.35*hash1(s*4.0), 0.12 + 0.18*hash1(s*5.0));
    vec2 q = p - c;
    float d = sdBox(q, sz);
    float m = hash1(s*6.0);
    vec3 cc = hsv(uP[4], 0.75, 1.0), dk = hsv(uP[4] + 0.08, 0.9, 0.5);
    if(d < 0.0){
      vec2 u = q/sz;
      if(m < 0.3) col = cc*(0.85 + 0.15*noise(vec2(u.x*3.0, u.y*40.0)));
      else if(m < 0.55) col = dk*(0.5 + 0.6*fbm(u*3.0 + uTime*0.2));
      else if(m < 0.55 + 0.45*uP[3]){
        float br = 1.0 - smoothstep(0.0, 0.06, abs(fbm(u*2.5 + s*9.0) - 0.5));
        float br2 = 1.0 - smoothstep(0.0, 0.04, abs(fbm(u*5.0 + s*3.0) - 0.5));
        col = mix(vec3(0.03, 0.05, 0.08), vec3(0.75, 0.85, 0.9), max(br, br2*0.7));
      }
      col *= 0.9 + 0.2*kickE(6.0);
    }
    col += vec3(0.6)*lineA(abs(d), PX()*0.5)*uP[5];
    // vertical stripe glitch on one side
    float side = c.x + sz.x*(hash1(s*8.0) < 0.5 ? 1.0 : -1.0);
    float sw = 0.08 + 0.1*hash1(s*9.0);
    if(abs(q.y) < sz.y && abs(p.x - side) < sw){
      float st = hash(vec2(floor(p.x*500.0), s));
      col = mix(col, mix(vec3(0.85), cc, step(0.6, st)), step(0.55, st)*uP[2]);
    }
  }
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 18. Chromatic dream (iridescent glitch)
  {
    id: 'v_chromadream', name: 'Chromatic Dream (rainbow glitch shards)',
    params: [
      P('shards', 'Rainbow shards', 0, 2, 1), P('sparkle', 'Sparkle field', 0, 2, 1), P('split', 'RGB split', 0, 0.03, 0.008),
      P('scan', 'Scanlines', 0, 1, 0.5), P('moon', 'Moon on beat', 0, 1, 0.4), P('speed', 'Speed', 0, 2, 0.7), P('glitch', 'Glitch rows', 0, 1, 0.5),
    ],
    frag: F(`
vec3 shardsAt(vec2 p, float t){
  vec2 q = p*1.6 + vec2(t*0.2, t*0.05);
  float f = fbm(q + vec2(fbm(q*1.7 + t*0.3), fbm(q*1.3 - t*0.2))*1.8);
  float e = smoothstep(0.52, 0.56, f)*(1.0 - smoothstep(0.62, 0.7, f));
  float hue = fract(f*3.0 + p.x*0.6 + t*0.1);
  return hsv(hue, 0.85, 1.0)*e*1.3; }
void main(){
  vec2 p = centered(); vec2 fc = gl_FragCoord.xy; float t = uTime*uP[5];
  float row = floor(fc.y/6.0);
  if(hash(vec2(row, floor(uTime*10.0))) < uP[6]*0.06) p.x += (hash(vec2(row, 3.0)) - 0.5)*0.2;
  vec3 col = mix(vec3(0.02, 0.01, 0.04), vec3(0.18, 0.12, 0.32), smoothstep(0.4, 1.0, p.y));
  float sp = uP[2];
  vec3 sh = vec3(shardsAt(p + vec2(sp, 0.0), t).r, shardsAt(p, t).g, shardsAt(p - vec2(sp, 0.0), t).b);
  col += sh*uP[0]*(0.7 + uMid);
  // perspective sparkle ground
  if(p.y < 0.1){
    float z = 0.6/(0.15 - p.y);
    vec2 g = vec2(p.x*z, z + t*1.5)*6.0;
    vec2 id = floor(g); vec2 f = fract(g) - 0.5;
    float on = step(0.86, hash(id));
    col += hsv(hash(id + 3.0), 0.7, 1.0)*on*(1.0 - smoothstep(0.0, 0.3, length(f)))*uP[1]*smoothstep(0.1, -0.3, p.y)*(0.6 + uHigh);
  }
  // floating sparkles
  vec2 g2 = p*40.0 + vec2(0.0, t); vec2 i2 = floor(g2);
  col += hsv(hash(i2), 0.6, 1.0)*step(0.985, hash(i2 + 7.0))*(1.0 - smoothstep(0.0, 0.35, length(fract(g2) - 0.5)))*uP[1]*0.8;
  // moon
  float mk = step(mod(floor(uBeats/4.0), 3.0), 0.5)*uP[4];
  if(mk > 0.0){
    float d = length(p - vec2(0.0, 0.1));
    vec2 hg = fract(p*60.0) - 0.5;
    float ht = step(length(hg), 0.35);
    float moon = (1.0 - smoothstep(0.38, 0.39, d));
    vec3 mc = vec3(0.9, 0.85, 0.8)*(0.6 + 0.4*fbm(p*6.0))*mix(1.0, ht, 0.5);
    float fig = 1.0 - smoothstep(0.0, 0.01, sdBox(p - vec2(0.03, -0.05), vec2(0.07, 0.22)) - 0.03);
    col = mix(col, mc*(1.0 - fig), moon*mk);
    col += vec3(1.0, 0.5, 0.8)*lineA(abs(d - 0.39), PX()*1.5)*mk;
  }
  col *= 1.0 - uP[3]*0.35*(0.5 + 0.5*sin(fc.y*PI*0.5));
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 19. Cartoon eyes wallpaper
  {
    id: 'v_toons', name: 'Doodle Eyes (cartoon wallpaper)',
    params: [
      P('size', 'Eye size', 0.3, 3, 1.7), P('every', 'New colours every N beats', 1, 16, 4, { int: true }), P('blobs', 'Wavy blobs', 0, 1, 0.6),
      P('scroll', 'Scroll', 0, 1, 0.2), P('look', 'Eyes look around', 0, 1, 0.7), P('outline', 'Outline weight', 0.3, 3, 1),
    ],
    frag: F(`
vec3 pick(float h){ h = fract(h)*6.0; return h < 1.0 ? vec3(0.98, 0.55, 0.78) : h < 2.0 ? vec3(0.65, 0.95, 0.35) : h < 3.0 ? vec3(0.98, 0.92, 0.3) : h < 4.0 ? vec3(0.45, 0.55, 0.98) : h < 5.0 ? vec3(0.55, 0.95, 0.75) : vec3(0.98, 0.35, 0.3); }
void main(){
  vec2 p = centered();
  float seg = floor(uBeats/uP[1]);
  float s = hash1(seg*5.1 + 1.0);
  vec3 bg = pick(s*7.0)*0.85 + 0.1;
  if(hash1(s*3.0) < 0.25) bg = vec3(0.05);
  vec3 col = bg;
  float ow = PX()*2.2*uP[5];
  // wavy blobs
  float b = fbm(p*1.6 + vec2(uTime*0.05, s*10.0));
  if(uP[2] > 0.0){
    float bm = step(0.55, b);
    col = mix(col, pick(s*13.0 + 0.3), bm*uP[2]);
    col = mix(col, vec3(0.05), (1.0 - smoothstep(0.0, ow*2.0, abs(b - 0.55)/max(length(vec2(dFdx(b), dFdy(b)))/PX(), 1e-3)*PX()))*uP[2]);
  }
  // eyes on a jittered grid
  vec2 q = p/(0.36*uP[0]) + vec2(uTime*uP[3], 0.0);
  vec2 id = floor(q); vec2 f = fract(q) - 0.5;
  float h = hash2(id, s);
  if(h < 0.7){
    vec2 c = (vec2(hash2(id, s + 1.0), hash2(id, s + 2.0)) - 0.5)*0.3;
    vec2 e = rot((hash2(id, s + 3.0) - 0.5)*1.2)*(f - c);
    float sz = 0.28 + 0.12*hash2(id, s + 4.0);
    vec2 u = e/sz;
    float lid = abs(u.y) - 0.55*(1.0 - u.x*u.x);
    float inside = step(abs(u.x), 1.0)*step(lid, 0.0);
    vec3 scl = hash2(id, s + 5.0) < 0.6 ? vec3(0.98) : pick(h*9.0);
    vec2 lk = (vec2(sin(uTime*0.8 + h*20.0), cos(uTime*0.6 + h*9.0))*0.25)*uP[4];
    float ir = length(u - lk);
    vec3 ec = scl;
    ec = mix(ec, pick(h*17.0 + 0.5), step(ir, 0.42));
    ec = mix(ec, vec3(0.02), step(ir, 0.2));
    ec = mix(ec, vec3(1.0), step(length(u - lk - vec2(0.08, 0.08)), 0.07));
    col = mix(col, ec, inside);
    float ol = (1.0 - smoothstep(0.0, 0.06*uP[5], abs(lid)))*step(abs(u.x), 1.02);
    col = mix(col, vec3(0.03), ol);
    col = mix(col, vec3(0.03), (1.0 - smoothstep(0.0, 0.03, abs(ir - 0.42)))*inside);
    // lid colour band
    float band = step(0.0, u.y)*step(lid, 0.0)*step(-0.18, lid);
    col = mix(col, pick(h*23.0 + 0.2), band*step(0.5, hash2(id, s + 6.0)));
  }
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 20. Gradient capsule ring
  {
    id: 'v_capsule', name: 'Gradient Capsule (iridescent ring)',
    params: [
      P('len', 'Length', 0, 1, 0.45), P('radius', 'Radius', 0.15, 0.7, 0.42), P('thick', 'Ring thickness', 0.1, 0.9, 0.42),
      P('speed', 'Colour speed', 0, 2, 0.5), P('pal', 'Palette shift', 0, 1, 0), P('vshape', 'Inner W shape', 0, 2, 1),
      P('glow', 'Glow', 0, 1, 0.3),
    ],
    frag: F(`
vec3 iri(float x){ return 0.5 + 0.5*cos(TAU*(x + vec3(0.0, 0.33, 0.67))); }
void main(){
  vec2 p = centered(); float t = uTime*uP[3];
  float h = uP[0]*0.8, R = uP[1]*(1.0 + uBass*0.08);
  vec2 q = vec2(p.x, max(abs(p.y) - h, 0.0));
  float d = length(q) - R;
  float T = R*uP[2];
  float u = clamp(-d/T, 0.0, 1.0);
  vec3 col = vec3(0.0);
  float wv = p.y*1.4 - abs(p.x)*2.2*uP[5] + t;
  vec3 c1 = iri(wv*0.35 + uP[4]);
  vec3 c2 = iri(wv*0.35 + 0.45 + uP[4] + p.y*0.2);
  vec3 c = mix(c1, c2, smoothstep(0.0, 1.0, u));
  c = pow(c, vec3(1.6));
  float shade = 0.35 + 0.65*sin(u*PI);
  if(d < 0.0 && d > -T) col = c*shade*1.15;
  // inner hole: darker, other palette
  if(d < -T){
    vec3 ic = iri(wv*0.3 + 0.7 + uP[4])*0.55;
    float dd = (-d - T)/max(R - T, 1e-3);
    col = pow(ic, vec3(1.8))*(0.25 + 0.75*smoothstep(1.0, 0.0, dd));
  }
  col += c*exp(-max(d, 0.0)*25.0)*0.4*uP[6]*step(0.0, d);
  float aa = 1.0 - smoothstep(-PX(), PX(), d);
  col *= mix(1.0, aa, 0.0);
  col *= step(d, PX()*30.0*uP[6] + PX());
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 21. Ember head (glowing dot profile)
  {
    id: 'v_emberhead', name: 'Ember Head (glowing dot profile)',
    params: [
      P('dot', 'Dot size (px)', 3, 20, 7), P('dissolve', 'Dissolve', 0, 1, 0.35), P('speed', 'Dissolve speed', 0, 2, 0.6),
      P('glow', 'Edge glow', 0, 2, 1), P('hue', 'Colour', 0, 1, 0.04), P('tilt', 'Head tilt', -0.5, 0.5, 0.25), P('fall', 'Falling embers', 0, 1, 0.5),
    ],
    frag: F(`
float smin2(float a, float b, float k){ float h = clamp(0.5 + 0.5*(b - a)/k, 0.0, 1.0); return mix(b, a, h) - k*h*(1.0 - h); }
float headSD(vec2 p){
  float d = length((p - vec2(0.12, 0.2))*vec2(1.0, 0.92)) - 0.36;
  d = smin2(d, sdBox(rot(0.25)*(p - vec2(-0.02, -0.12)), vec2(0.16, 0.2)) - 0.08, 0.1);
  vec2 n = p - vec2(-0.2, -0.02);
  d = smin2(d, sdBox(rot(-0.35)*n, vec2(0.05, 0.08)) - 0.02, 0.06);
  d = smin2(d, sdBox(p - vec2(0.12, -0.55), vec2(0.13, 0.3)), 0.12);
  d = smin2(d, sdBox(p - vec2(0.25, -0.85), vec2(0.45, 0.12)) - 0.05, 0.15);
  return d; }
void main(){
  vec2 fc = gl_FragCoord.xy;
  float cs = uP[0];
  vec2 cid = floor(fc/cs);
  vec2 cc = (cid + 0.5)*cs;
  vec2 p = (cc*2.0 - uRes)/uRes.y;
  vec2 hp = rot(uP[5])*(p - vec2(0.0, 0.05));
  float d = headSD(hp*1.1);
  vec3 hot = hsv(uP[4] + 0.1, 0.85, 1.0), deep = hsv(uP[4], 0.95, 0.75);
  float keep = noise(cid*0.12 + vec2(0.0, uTime*0.4*uP[2])) + noise(cid*0.5)*0.3;
  float th = uP[1] + uLevel*0.2;
  float inside = step(d, 0.0)*step(th, keep*0.8 + smoothstep(-0.05, 0.0, d)*0.6);
  float edge = exp(d*14.0)*step(d, 0.0);
  vec3 dc = mix(deep, hot, clamp(edge*1.4*uP[3], 0.0, 1.0));
  float bri = (0.5 + 0.5*hash(cid + floor(uTime*4.0)))*(0.6 + 0.6*edge);
  vec2 f = fract(fc/cs) - 0.5;
  float dotm = 1.0 - smoothstep(0.28, 0.42, length(f));
  vec3 col = dc*bri*inside*dotm*1.5;
  // falling embers outside
  float fe = step(0.0, d)*step(d, 0.4)*step(0.985 - 0.02*uP[6], hash(cid + vec2(0.0, floor(uTime*6.0))));
  col += deep*fe*dotm*0.8;
  // soft glow of the outline
  vec2 pp = (fc*2.0 - uRes)/uRes.y;
  float dd = headSD(rot(uP[5])*(pp - vec2(0.0, 0.05))*1.1);
  col += hot*exp(-abs(dd)*25.0)*0.25*uP[3];
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 22. Scope rings (chromatic circles + glitch capsules)
  {
    id: 'v_scope', name: 'Scope Rings (chromatic circles, glitch core)',
    params: [
      P('ring', 'Ring size', 0.3, 1.5, 0.85), P('chroma', 'Chromatic edge', 0, 1, 0.6), P('shape', 'Core shapes', 0, 1, 0.8),
      P('every', 'New core every N beats', 0.25, 4, 1), P('tint', 'Background tint', 0, 1, 0.2), P('hue', 'Core colour', 0, 1, 0.6),
    ],
    frag: F(`
void main(){
  vec2 p = centered();
  float seg = floor(uBeats/uP[3]); float s = hash1(seg*3.3 + 1.0);
  vec3 col = hsv(0.65 + 0.3*hash1(s*2.0), 0.6, 0.06)*uP[4];
  float R = uP[0];
  for(int i = 0; i < 2; i++){
    vec2 c = i == 0 ? vec2(0.0, -0.05) : vec2(0.0, 0.25);
    float r = i == 0 ? R : R*1.12;
    float d = length(p - c) - r;
    col.r += lineA(abs(d - 0.004*uP[1]), PX()*0.6)*0.8;
    col.g += lineA(abs(d), PX()*0.6)*0.5;
    col.b += lineA(abs(d + 0.004*uP[1]), PX()*0.6)*0.9;
  }
  // core glitch shape
  float age = fract(uBeats/uP[3]);
  vec2 cq = p - vec2((hash1(s*5.0) - 0.5)*0.4, (hash1(s*7.0) - 0.5)*0.3);
  cq = rot((hash1(s*9.0) - 0.5)*1.2)*cq;
  float m = hash1(s*11.0);
  vec3 cc = hsv(uP[2] > 0.0 ? uP[5] + (hash1(s*13.0) - 0.5)*0.3 : 0.0, 0.7, 1.0);
  if(m < 0.5){
    float d = sdBox(cq, vec2(0.06, 0.16)) - 0.05;
    col += cc*lineA(abs(d), PX()*1.5)*1.2*uP[2];
    col += vec3(0.9)*lineA(abs(cq.x), PX()*1.5)*step(abs(cq.y), 0.22)*(0.5 + 0.5*noise(vec2(cq.y*40.0, uTime*5.0)))*uP[2];
  } else {
    float n = noise(vec2(cq.x*8.0, floor(cq.y*60.0)*0.3 + uTime*2.0));
    float smear = step(abs(cq.y), 0.15)*step(abs(cq.x), 0.25 + 0.2*n)*step(0.45, n);
    col += mix(cc, vec3(1.0), step(0.7, n))*smear*uP[2]*(1.0 - age*0.5);
  }
  col *= 0.8 + 0.4*kickE(6.0);
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 23. Liquid bubbles (vivid gradient refraction)
  {
    id: 'v_liquidbub', name: 'Liquid Bubbles (vivid gradients)',
    params: [
      P('bubbles', 'Bubbles', 2, 8, 5, { int: true }), P('speed', 'Rise speed', 0, 2, 0.4), P('bands', 'Colour bands', 0.3, 3, 1),
      P('mirror', 'Mirror', 0, 1, 1), P('pal', 'Palette shift', 0, 1, 0), P('edge', 'Dark rims', 0, 1, 0.6),
    ],
    frag: F(`
vec3 ramp(float x){
  x = fract(x)*6.0;
  vec3 c0 = vec3(1.0, 0.42, 0.08), c1 = vec3(0.98, 0.62, 0.88), c2 = vec3(0.45, 0.55, 0.98), c3 = vec3(0.3, 0.08, 0.5), c4 = vec3(0.02, 0.0, 0.04), c5 = vec3(0.92, 0.08, 0.12);
  if(x < 1.0) return mix(c0, c1, smoothstep(0.0, 1.0, x));
  if(x < 2.0) return mix(c1, c2, smoothstep(1.0, 2.0, x));
  if(x < 3.0) return mix(c2, c3, smoothstep(2.0, 3.0, x));
  if(x < 4.0) return mix(c3, c4, smoothstep(3.0, 4.0, x));
  if(x < 5.0) return mix(c4, c5, smoothstep(4.0, 5.0, x));
  return mix(c5, c0, smoothstep(5.0, 6.0, x)); }
void main(){
  vec2 p = centered(); float t = uTime*uP[1];
  vec2 q = vec2(mix(p.x, abs(p.x), uP[3]), p.y);
  float f = 0.0, rim = 0.0;
  int N = int(uP[0] + 0.5);
  for(int i = 0; i < 8; i++){
    if(i >= N) break;
    float fi = float(i);
    float y = mod(hash1(fi*3.1)*2.6 + t*(0.2 + 0.2*hash1(fi)), 2.6) - 1.3;
    vec2 c = vec2((hash1(fi*5.3) - 0.5)*0.5*(1.0 - uP[3]*0.8), y);
    float r = 0.12 + 0.22*hash1(fi*7.7) + uBass*0.03;
    float d = length(q - c);
    f += r*r/(d*d + 0.002);
    rim += exp(-abs(d - r)*60.0);
  }
  float v = log(1.0 + f)*0.6*uP[2] + p.y*0.25 + uP[4] + uTime*0.03;
  vec3 col = ramp(v);
  col *= 1.0 - rim*0.5*uP[5];
  col += vec3(1.0)*exp(-abs(fract(v*2.0) - 0.5)*30.0)*0.15;
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 24. Chladni plate (sand patterns)
  {
    id: 'v_chladni', name: 'Chladni Plate (sand on a vibrating disc)',
    params: [
      P('mode', 'Pattern', 0, 7, 2, { int: true }), P('auto', 'Change on beat (every N, 0 = off)', 0, 16, 8, { int: true }), P('sharp', 'Line sharpness', 2, 40, 14),
      P('grains', 'Grain density', 0.2, 1, 0.7), P('size', 'Plate size', 0.4, 1, 0.85), P('hue', 'Sand tint', 0, 1, 0.42), P('shake', 'Shake by level', 0, 2, 1),
    ],
    frag: F(`
float chl(vec2 p, float m){
  float r = length(p), a = atan(p.y, p.x);
  float n = mod(m, 8.0);
  float k = 1.0 + floor(n/2.0);
  float sp = n < 0.5 ? 0.0 : 2.0 + 2.0*mod(n, 4.0);
  return cos(sp*a)*sin(k*PI*r) + 0.25*sin(k*2.0*PI*r)*step(4.0, n); }
void main(){
  vec2 p = centered()/uP[4];
  float r = length(p);
  vec3 col = vec3(0.0);
  int NB = int(uP[1] + 0.5);
  float m = uP[0] + (NB > 0 ? floor(uBeats/float(NB)) : 0.0);
  float tr = NB > 0 ? smoothstep(0.0, 0.25, fract(uBeats/float(NB))) : 1.0;
  if(r < 1.0){
    col = vec3(0.1)*(0.8 + 0.2*(1.0 - r));
    float f = mix(chl(p, m - 1.0), chl(p, m), tr);
    float jit = (hash(floor(gl_FragCoord.xy) + floor(uTime*30.0)) - 0.5)*0.15*uLevel*uP[6];
    float dens = exp(-abs(f + jit)*uP[2]);
    float g = hash(floor(gl_FragCoord.xy/1.5) + floor(uTime*(2.0 + 20.0*uLevel*uP[6])));
    float grain = step(1.0 - dens*uP[3], g);
    float sc = mix(0.02, 1.0, 1.0 - tr);
    col += hsv(uP[5], 0.25, 1.0)*grain*(0.5 + 0.5*dens) + vec3(0.25)*step(0.995 - sc*0.03, g);
  }
  col += vec3(0.35)*lineA(abs(r - 1.0), PX()/uP[4]*0.8);
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 25. Red cross flow (hairy streaks)
  {
    id: 'v_redcross', name: 'Red Cross Flow (hairy streaks, invert)',
    params: [
      P('arms', 'Cross shape', 0, 3, 1, { int: true }), P('hair', 'Streak texture', 0, 2, 1), P('invert', 'Invert every N beats', 0, 16, 2, { int: true }),
      P('hue', 'Colour', 0, 1, 0.98), P('speed', 'Flow speed', 0, 2, 0.6), P('pulse', 'Pulse on kick', 0, 2, 1),
    ],
    frag: F(`
void main(){
  vec2 p = centered(); float t = uTime*uP[4];
  vec2 q = abs(p);
  int A = int(uP[0] + 0.5);
  float dX = abs(q.x - q.y)/1.414, dV = q.x, dH = q.y;
  float shape = A == 0 ? exp(-dX*7.0) : A == 1 ? max(exp(-dX*7.0), exp(-dV*14.0)) : A == 2 ? max(exp(-dV*10.0), exp(-dH*10.0)) : max(exp(-dX*9.0), exp(-abs(length(p) - 0.5)*12.0));
  shape *= smoothstep(1.4, 0.2, length(p));
  vec2 dir = normalize(vec2(1.0, 1.0)*sign(p + 1e-4)*vec2(1.0, 1.0));
  if(A == 2) dir = q.x < q.y ? vec2(0.0, 1.0) : vec2(1.0, 0.0);
  dir = rot((noise(p*2.0 + t*0.2) - 0.5)*1.2)*dir;
  vec2 perp = vec2(-dir.y, dir.x);
  float hairs = noise(vec2(dot(p, dir)*4.0 - t, dot(p, perp)*160.0))*0.6 + noise(vec2(dot(p, dir)*2.0 + t*0.5, dot(p, perp)*60.0))*0.4;
  float v = shape*(0.5 + uP[1]*(hairs - 0.3))*(1.0 + kickE(5.0)*uP[5]);
  v = clamp(v, 0.0, 1.0);
  int NI = int(uP[2] + 0.5);
  float inv = NI > 0 ? mod(floor(uBeats/float(NI)), 3.0) : 0.0;
  vec3 red = hsv(uP[3], 0.95, 0.9);
  vec3 col;
  if(inv < 0.5) col = red*v*1.3;
  else if(inv < 1.5) col = mix(vec3(0.97), red, v);
  else col = mix(vec3(0.95), vec3(0.03), v);
  col += (grainN(gl_FragCoord.xy) - 0.5)*0.05;
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 26. Hand-painted (paper, crayon, blobs)
  {
    id: 'v_painted', name: 'Hand Painted (paper, crayon, gouache)',
    params: [
      P('every', 'New scene every N beats', 1, 16, 4, { int: true }), P('boil', 'Line boil (fps)', 0, 24, 8), P('blobs', 'Paint blobs', 0, 1, 0.7),
      P('pencil', 'Pencil lines', 0, 1, 0.7), P('grain', 'Film grain', 0, 1, 0.5), P('morph', 'Morph speed', 0, 1, 0.3),
    ],
    frag: F(`
vec3 paint(float h){ h = fract(h)*7.0; return h < 1.0 ? vec3(0.85, 0.12, 0.1) : h < 2.0 ? vec3(0.2, 0.3, 0.75) : h < 3.0 ? vec3(0.12, 0.08, 0.06) : h < 4.0 ? vec3(0.95, 0.93, 0.88) : h < 5.0 ? vec3(0.95, 0.8, 0.15) : h < 6.0 ? vec3(0.05, 0.15, 0.1) : vec3(0.92, 0.45, 0.1); }
void main(){
  vec2 p = centered();
  float seg = floor(uBeats/uP[0]); float s = hash1(seg*3.1 + 2.0);
  float bt = uP[1] > 0.0 ? floor(uTime*uP[1]) : 0.0;
  vec2 j = (vec2(hash1(bt*1.3), hash1(bt*2.1)) - 0.5)*0.004;
  vec2 q = p + j;
  vec3 col = paint(s*11.0)*(0.9 + 0.1*fbm(q*30.0));
  // brush texture on the background
  col *= 0.92 + 0.08*noise(vec2(dot(q, vec2(0.8, 0.6))*80.0, dot(q, vec2(-0.6, 0.8))*4.0));
  for(int i = 0; i < 3; i++){
    float fi = float(i);
    float f = fbm(q*(1.0 + fi*0.6) + vec2(s*10.0 + fi*7.0, uTime*0.1*uP[5]));
    float th = 0.52 + 0.05*fi;
    float m = smoothstep(th, th + 0.01, f)*uP[2];
    vec3 pc = paint(s*17.0 + fi*0.37)*(0.85 + 0.2*noise(vec2(dot(q, vec2(0.3, 0.95))*120.0, fi)));
    col = mix(col, pc, m);
    float ed = abs(f - th)/max(fwidth(f), 1e-4)*PX();
    float pen = (1.0 - smoothstep(PX()*0.5, PX()*2.0, ed))*(0.5 + 0.5*noise(q*200.0 + bt));
    col = mix(col, vec3(0.08), pen*uP[3]*step(0.5, hash1(s + fi)));
  }
  col += (grainN(gl_FragCoord.xy) - 0.5)*0.15*uP[4];
  col *= 0.95 + 0.05*hash1(bt);
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 27. Red CRT star
  {
    id: 'v_crtstar', name: 'Red CRT Star (text noise, scanlines)',
    params: [
      P('star', 'Star size', 0.1, 1, 0.35), P('flash', 'Star flash on kick', 0, 2, 1), P('text', 'Text noise', 0, 1, 0.7),
      P('band', 'Bright band', 0, 1, 0.5), P('roll', 'Vertical roll', 0, 1, 0.3), P('hue', 'Colour', 0, 1, 0.99), P('curve', 'Screen curve', 0, 0.3, 0.12),
    ],
    frag: F(`
void main(){
  vec2 uv = vUv*2.0 - 1.0;
  uv *= 1.0 + uP[6]*dot(uv, uv)*0.5;
  if(abs(uv.x) > 1.0 || abs(uv.y) > 1.0){ fragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  vec2 p = uv*vec2(uRes.x/uRes.y, 1.0);
  vec3 red = hsv(uP[5], 0.9, 1.0);
  vec2 fc = (uv*0.5 + 0.5)*uRes;
  float roll = fract(uTime*0.05)*uP[4];
  float blackBar = step(abs(fract(uv.y*0.5 + 0.5 + roll) - 0.5), 0.12*uP[4]);
  // tiny text noise
  vec2 cell = floor(fc/vec2(4.0, 6.0));
  vec2 cf = fract(fc/vec2(4.0, 6.0));
  float ch = hash(cell + floor(uTime*8.0)*step(0.9, hash(cell.yy)));
  float bit = step(0.5, hash(floor(cf*vec2(3.0, 5.0)) + ch*91.0))*step(cf.x, 0.75)*step(cf.y, 0.85);
  float txt = bit*step(0.35, ch)*uP[2]*(0.4 + 0.3*noise(vec2(cell.y*0.3, uTime)));
  float v = 0.3 + txt*0.7;
  // star
  float ss = uP[0];
  vec2 sq = abs(p)/ss;
  float st = pow(sq.x, 0.5) + pow(sq.y, 0.5);
  float star = 1.0 - smoothstep(0.95, 1.0, st);
  float fl = kickE(3.0)*uP[1];
  v = mix(v, mix(0.03, 1.3, fl), star);
  v += (1.0 - smoothstep(0.0, 0.08, abs(st - 1.0)))*0.25*(1.0 - fl);
  v += exp(-length(p)*3.0)*fl*0.4;
  // bright band
  float by = fract(uTime*0.07)*2.0 - 1.0;
  float band = step(abs(uv.y - by), 0.12)*uP[3]*(0.6 + 0.4*hash(vec2(floor(fc.y/2.0), floor(uTime*20.0))));
  v += band*1.2;
  v *= 1.0 - blackBar;
  v *= 0.75 + 0.25*sin(fc.y*PI);
  vec3 col = red*v + vec3(1.0, 0.8, 0.7)*max(v - 1.0, 0.0);
  col *= 1.0 - 0.5*dot(uv, uv)*0.5;
  fragColor = vec4(col, 1.0); }`),
  },
];
