// Generators made from reference videos (batch 3).
import { VLIB, SND } from './gen-video.js';
const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0, sec) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]), ...(typeof sec === 'string' ? { sec } : sec || {}) });
const F = (s) => VLIB + s;

export const VIDEO_GENERATORS_3 = [
  // ------------------------------------------------------------------ 28. Dark flower
  {
    id: 'v_flower', name: 'Dark Flower (chrysanthemum)',
    params: [
      P('size', 'Size', 0.3, 1.5, 1.05), P('petals', 'Petal count', 8, 40, 26, { int: true }), P('layers', 'Petal layers', 1, 6, 4, { int: true }),
      P('spin', 'Spin', -1, 1, 0.05), P('breathe', 'Breathe by bass', 0, 1, 0.4), P('curl', 'Centre curl', 0, 2, 1), P('light', 'Light', 0.3, 2, 1),
    ],
    frag: F(`
void main(){
  vec2 p = centered()/uP[0];
  p = rot(uTime*uP[3]*0.2)*p;
  float r = length(p), a = atan(p.y, p.x);
  float br = 1.0 + uBass*0.12*uP[4];
  vec3 col = vec3(0.0);
  float zb = 1e3;
  int NL = int(uP[2] + 0.5) + 3;
  // rings of petals from outside in; inner rings: shorter, more, curled up (brighter cups)
  for(int l = 0; l < 9; l++){
    if(l >= NL) break;
    float fl = float(l), k = fl/float(NL);
    float R0 = (0.95 - k*0.85)*br;              // tip radius of this ring
    float n = floor(uP[1]*(0.6 + k*0.9));
    float off = fl*1.37;
    float aa = (a + off)/TAU*n;
    float id = floor(aa + 0.5);
    float la = (aa - id);                          // -0.5..0.5 across the slot
    float hl = hash1(id*3.1 + fl*7.0);
    float len = R0*(0.8 + 0.3*hl);
    float base = len*(0.25 + 0.35*k);
    float u = (r - base*0.2)/len;
    if(u > 1.0 || u < 0.0) continue;
    float wid = (0.55 + 0.3*hash1(id + fl))*sin(PI*pow(clamp(u, 0.0, 1.0), 0.7))*(1.0 + 0.6*k);
    float ragged = 1.0 - 0.35*smoothstep(0.75, 1.0, u)*abs(sin(la*9.0 + id));
    float edge = abs(la)*2.0/max(wid*ragged, 1e-3);
    if(edge > 1.0) continue;
    // petal shading: folded centre crease, dark edges, lit tips, inner rings curl toward the viewer
    float crease = 1.0 - pow(abs(la*2.0/max(wid, 1e-3)), 1.5);
    float curl = mix(0.4, 1.0, k)*(0.4 + 0.6*u);
    float lit = 0.55 + 0.45*sin(a + off*0.3 + 0.8 + u*2.0);
    float sh = (0.2 + 0.8*crease)*(0.25 + 0.75*curl)*lit;
    sh *= 0.75 + 0.35*noise(vec2(la*30.0, u*20.0 + id));
    sh *= smoothstep(1.0, 0.75, edge)*0.7 + 0.3;
    col = vec3(min(sh*1.5, 1.0)*uP[6]);
  }
  // tight curly centre
  float cR = 0.16*br;
  if(r < cR){
    vec2 q = rot(r*14.0*uP[5])*p;
    float c = fbm(q*22.0 + uTime*0.1);
    float curls = smoothstep(0.35, 0.7, abs(sin(c*10.0 + atan(q.y, q.x)*4.0)));
    vec3 cc = vec3(0.1 + 0.75*curls*c)*smoothstep(0.0, 0.08, r)*uP[6];
    col = mix(col, cc, smoothstep(cR, cR*0.7, r));
  }
  col *= 0.85 + 0.15*noise(p*90.0);
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 29. Light beams (converging rays + horizon line)
  {
    id: 'v_beams', name: 'Light Beams (horizon flash, ray fan)',
    params: [
      P('rays', 'Rays', 2, 24, 10, { int: true }), P('width', 'Ray width', 0.2, 3, 1), P('flash', 'Flash on kick', 0, 2, 1.2),
      P('idle', 'Idle glow', 0, 1, 0.25), P('frame', 'Window frame', 0, 1, 0.6), P('dots', 'Horizon dots', 0, 1, 0.7), P('spread', 'Fan spread', 0.1, 1.5, 0.7),
    ],
    frag: F(`
void main(){
  vec2 p = centered();
  float kb = floor(uKickN);
  float fl = kickE(3.5)*uP[2] + uP[3] + uLevel*0.4;
  vec2 c = vec2((hash1(kb*1.7) - 0.5)*0.4, 0.0);
  vec2 q = p - c;
  float px = PX();
  float v = 0.0;
  // horizon line with dots
  float hl = exp(-abs(q.y)/(px*1.5*uP[1]))*exp(-abs(q.x)*0.8);
  float dots = step(0.6, hash(vec2(floor(q.x*90.0), kb)))*step(abs(fract(q.x*90.0) - 0.5), 0.3)*uP[5];
  v += hl*(0.6 + dots*0.8);
  int N = int(uP[0] + 0.5);
  for(int i = 0; i < 24; i++){
    if(i >= N) break;
    float fi = float(i);
    float side = hash1(fi*3.1 + kb) < 0.5 ? -1.0 : 1.0;
    float ang = (hash1(fi*5.7 + kb) - 0.5)*uP[6]*1.6;
    vec2 d = vec2(side*cos(ang), sin(ang));
    float along = dot(q, d);
    float perp = abs(dot(q, vec2(-d.y, d.x)));
    float w = px*(0.8 + 3.0*hash1(fi*7.7))*uP[1]*(1.0 + along*2.0);
    float ray = (1.0 - smoothstep(w*0.5, w*2.0, perp))*step(0.0, along)*exp(-along*0.6);
    ray += exp(-perp/(w*6.0))*0.15*step(0.0, along);
    v += ray*(0.4 + 0.8*hash1(fi*9.1 + kb));
  }
  v *= fl;
  v += exp(-length(q)*8.0)*fl*0.6;
  vec3 col = vec3(v);
  if(uP[4] > 0.0){
    float fr = sdBox(p, vec2(0.55, 0.9)) + 0.06;
    float inside = 1.0 - smoothstep(0.0, px*2.0, fr);
    col *= mix(1.0, inside, uP[4]);
    col += vec3(0.04)*inside*fl*uP[4];
  }
  col = 1.0 - exp(-col*1.5);
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 30. Blue wave scribbles (spectrum rows)
  {
    id: 'v_scribbles', name: 'Blue Wave Scribbles (spectrum rows)',
    params: [
      P('rows', 'Rows', 4, 40, 16, { int: true }), P('amp', 'Wave height', 0, 2, 1), P('freq', 'Wave detail', 1, 30, 9),
      P('hair', 'Feathering', 0, 2, 1), P('speed', 'Speed', 0, 3, 1), P('hue', 'Colour', 0, 1, 0.58), P('glitch', 'Glitch lines', 0, 1, 0.5),
    ],
    frag: F(`
void main(){
  vec2 p = centered(); float t = uTime*uP[4];
  float K = uP[0];
  float yy = (p.y*0.5 + 0.5)*K;
  float px = PX();
  vec3 col = vec3(0.0);
  vec3 c = hsv(uP[5], 0.55, 1.0);
  for(int k = -1; k <= 1; k++){
    float id = floor(yy) + float(k);
    if(id < 0.0 || id >= K) continue;
    float yc = ((id + 0.5)/K)*2.0 - 1.0;
    float spec = texture(uSpec, vec2((id + 0.5)/K, 0.5)).r;
    float amp = (0.15 + spec*1.8)*uP[1]/K;
    float x = p.x*uP[2] + t*(0.5 + hash1(id)) + id*7.0;
    float w = (noise(vec2(x, id)) - 0.5)*2.0 + (noise(vec2(x*2.7, id + 5.0)) - 0.5)*0.8;
    float y = yc + w*amp*2.0;
    float d = abs(p.y - y);
    float on = smoothstep(0.2, 0.5, noise(vec2(p.x*1.5 + t*0.3, id*3.1)));
    col += c*(exp(-d/(px*1.2))*1.2 + exp(-d/(px*8.0))*0.25)*on;
    float h = noise(vec2(p.x*260.0, (p.y - y)*60.0 + id))*exp(-d*K*3.0)*uP[3];
    col += c*h*0.5*on*step(0.0, (p.y - y)*sign(w + 0.001));
  }
  // glitch lines
  float gr = floor(gl_FragCoord.y/2.0);
  float gl = step(1.0 - uP[6]*0.01, hash(vec2(gr, floor(uTime*4.0))));
  col += c*gl*0.6*step(hash(vec2(gr, 2.0)), 0.6);
  if(kickE(6.0) > 0.5 && hash1(floor(uKickN)) < 0.3){ vec2 b = abs(p - vec2(-0.4, 0.0)); col += c*step(b.x, 0.35)*step(b.y, 0.4)*fbm(p*20.0)*0.8; }
  col = 1.0 - exp(-col*1.3);
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 32. Light prism streaks
  {
    id: 'v_prism', name: 'Prism Streaks (vertical light, hue per beat)',
    params: [
      P('lines', 'Streaks', 4, 40, 22, { int: true }), P('core', 'Core brightness', 0, 2, 1), P('glints', 'Diagonal glints', 0, 1, 0.6),
      P('every', 'Colour change every N beats', 1, 16, 4, { int: true }), P('spread', 'Spread', 0.1, 1.5, 0.5), P('shape', 'Diamond shade', 0, 1, 0.5),
    ],
    frag: F(`
void main(){
  vec2 p = centered();
  float seg = floor(uBeats/uP[3]);
  float hues[7] = float[7](0.6, 0.09, 0.02, 0.95, 0.72, 0.48, 0.12);
  int hi = int(mod(seg, 7.0));
  float sat = mod(seg, 7.0) == 0.0 ? 0.15 : 0.7;
  vec3 c = hsv(hues[hi], sat, 1.0);
  float px = PX();
  float v = 0.0;
  int N = int(uP[0] + 0.5);
  float cx = (hash1(seg*3.1) - 0.5)*0.3;
  for(int i = 0; i < 40; i++){
    if(i >= N) break;
    float fi = float(i);
    float x = cx + (hash1(fi*1.3 + seg) - 0.5)*uP[4]*pow(hash1(fi*2.9), 1.5)*1.5;
    float w = px*(0.6 + 8.0*pow(hash1(fi*4.4 + seg), 3.0));
    float fl = 0.5 + 0.5*sin(uTime*(3.0 + 6.0*hash1(fi)) + fi);
    float len = 0.4 + 0.8*hash1(fi*6.6 + seg);
    float yfade = smoothstep(len, len*0.3, abs(p.y - (hash1(fi*8.0) - 0.5)*0.6));
    v += exp(-abs(p.x - x)/w)*fl*yfade*(0.2 + 0.8*hash1(fi*5.5))*(0.6 + uHigh);
  }
  v += exp(-abs(p.x - cx)/(px*2.0))*1.2*uP[1]*(0.7 + kickE(4.0));
  v += exp(-abs(p.x - cx)/0.08)*0.25*uP[1];
  // diagonal glints
  for(int i = 0; i < 8; i++){
    float fi = float(i);
    vec2 g = vec2(cx + (hash1(fi*3.0 + floor(uTime*2.0)) - 0.5)*0.2, (hash1(fi*5.0 + floor(uTime*2.0)) - 0.5)*0.5);
    vec2 q = rot(0.6)*(p - g);
    v += (1.0 - smoothstep(0.0, px, abs(q.y)))*step(abs(q.x), 0.03 + 0.04*hash1(fi))*uP[2]*0.8;
  }
  vec3 col = c*v;
  float dm = abs(p.x - cx)*1.6 + abs(p.y)*0.4;
  col += c*0.05*smoothstep(1.2, 0.2, dm)*uP[5];
  col = 1.0 - exp(-col*1.4);
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 33. Triangle swarm
  {
    id: 'v_triswarm', name: 'Triangle Swarm (Y rays, invert)',
    params: [
      P('density', 'Density', 0.1, 1, 0.6), P('cluster', 'Cluster size', 0.2, 1.5, 0.7), P('burst', 'Burst on kick', 0, 2, 1),
      P('spin', 'Spin', 0, 2, 0.6), P('rays', 'Y rays', 0, 1, 0.8), P('invert', 'Invert every N beats (0 = off)', 0, 16, 2, { int: true }), P('size', 'Triangle size', 0.3, 2, 1),
    ],
    frag: F(`
float triO(vec2 p, float r){ const float k = 1.7320508; p.x = abs(p.x) - r; p.y = p.y + r/k; if(p.x + k*p.y > 0.0) p = vec2(p.x - k*p.y, -k*p.x - p.y)/2.0; p.x -= clamp(p.x, -2.0*r, 0.0); return -length(p)*sign(p.y); }
void main(){
  vec2 p = centered();
  float px = PX();
  float R = uP[1]*(1.0 + kickE(3.0)*0.6*uP[2] + uBass*0.2);
  float ink = 0.0;
  for(int l = 0; l < 3; l++){
    float fl = float(l);
    float sc = 14.0 + fl*9.0;
    vec2 q = rot(uTime*0.03*(fl + 1.0))*p*sc;
    vec2 id = floor(q); vec2 f = fract(q) - 0.5;
    float h = hash2(id, fl);
    vec2 wc = (id + 0.5)/sc;
    float dens = exp(-dot(wc, wc)/(R*R*0.35))*uP[0] + 0.06*uP[0];
    if(h < dens){
      vec2 o = (vec2(hash2(id, fl + 1.0), hash2(id, fl + 2.0)) - 0.5)*0.4;
      vec2 tq = rot(uTime*uP[3]*(hash2(id, 3.0) - 0.5)*4.0 + h*TAU)*(f - o);
      float s = (0.12 + 0.25*hash2(id, fl + 4.0))*uP[6];
      float d = abs(triO(tq, s));
      ink += lineA(d, px*sc*0.5)*(0.5 + 0.5*hash2(id, 9.0));
    }
  }
  // Y rays + top beam
  if(uP[4] > 0.0){
    for(int i = 0; i < 3; i++){
      float a = PI*0.5 + float(i)*TAU/3.0 + PI;
      vec2 d = vec2(cos(a), sin(a));
      float along = dot(p, d), perp = abs(dot(p, vec2(-d.y, d.x)));
      ink += (1.0 - smoothstep(px*0.5, px*2.5, perp))*step(0.0, along)*smoothstep(1.6, 0.0, along)*uP[4];
    }
    for(int i = 0; i < 6; i++){
      float x = (float(i) - 2.5)*0.006*(1.0 + p.y*2.0);
      ink += (1.0 - smoothstep(0.0, px*1.2, abs(p.x - x)))*step(0.0, p.y)*0.35*uP[4];
    }
  }
  ink = clamp(ink, 0.0, 1.0);
  int NI = int(uP[5] + 0.5);
  float inv = NI > 0 ? mod(floor(uBeats/float(NI)), 2.0) : 0.0;
  vec3 col = inv > 0.5 ? vec3(0.93) - ink*0.9 : vec3(ink);
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 35. Dream HUD
  {
    id: 'v_dreamhud', name: 'Dream HUD (contour moiré, brackets, orbs)',
    params: [
      P('lines', 'Contour lines', 20, 300, 140), P('hud', 'HUD frame', 0, 1, 0.8), P('orbs', 'Glow orbs', 0, 1, 0.7),
      P('shapes', 'Big shapes on beat', 0, 1, 0.6), P('contrast', 'Contrast', 0.3, 3, 1), P('every', 'Scene every N beats', 1, 16, 4, { int: true }),
    ],
    frag: F(`
float hexD(vec2 p, float r){ p = abs(p); return max(p.x*0.866 + p.y*0.5, p.y) - r; }
void main(){
  vec2 p = centered(); float px = PX();
  float seg = floor(uBeats/uP[5]); float s = hash1(seg*3.3 + 1.0);
  float f = fbm(p*1.3 + vec2(uTime*0.03, s*10.0));
  float st = 0.5 + 0.5*sin(f*uP[0]);
  float mode = floor(s*3.0);
  float g = mode < 1.0 ? mix(0.35, 0.75, st) : mode < 2.0 ? step(0.5, st)*0.9 + 0.05 : mix(0.05, 0.4, st);
  g = clamp((g - 0.5)*uP[4] + 0.5, 0.0, 1.0);
  vec3 col = vec3(g);
  // big shapes
  if(uP[3] > 0.0 && hash1(s*7.0) < uP[3]){
    float sh = hash1(s*9.0) < 0.5 ? length(p) - 0.55 : sdBox(p, vec2(0.38));
    col = mix(col, vec3(0.0), 1.0 - smoothstep(0.0, px*1.5, sh));
    if(hash1(s*11.0) < 0.5) col = mix(col, vec3(1.0) - col, 1.0 - smoothstep(0.0, px*1.5, length(p) - 0.85));
  }
  // HUD frame (mirrored)
  vec2 q = abs(p);
  float hud = 0.0;
  hud += lineA(abs(q.x - 0.62), px*1.2)*step(0.3, q.y)*step(q.y, 0.85);
  hud += lineA(abs(q.y - 0.88), px*1.2)*step(0.35, q.x)*step(q.x, 0.62);
  hud += (1.0 - smoothstep(0.0, px*1.5, sdBox(q - vec2(0.08, 0.72), vec2(0.025, 0.09))))*2.0;
  hud += (1.0 - smoothstep(0.0, px*1.5, sdBox(q - vec2(0.15, 0.62), vec2(0.06, 0.02))))*2.0;
  for(int i = 0; i < 3; i++){ float y = 0.15 + float(i)*0.18; hud += lineA(abs(sdBox(q - vec2(0.45, y), vec2(0.04, 0.02)) - 0.01), px); }
  col = mix(col, vec3(mode < 2.0 ? 0.0 : 1.0), clamp(hud, 0.0, 1.0)*uP[1]);
  // orbs + rings + hexagons
  for(int i = 0; i < 6; i++){
    float fi = float(i);
    vec2 c = vec2(sin(uTime*0.2*(1.0 + fi*0.2) + fi*2.0)*0.55, cos(uTime*0.17*(1.0 + fi*0.1) + fi*1.3)*0.6);
    float r = 0.04 + 0.05*hash1(fi*3.0);
    float d = length(p - c);
    col += vec3(1.0)*(1.0 - smoothstep(r*0.6, r, d))*uP[2] + vec3(0.6)*exp(-d/(r*1.5))*0.4*uP[2];
    col = mix(col, vec3(1.0), lineA(abs(d - r*2.0), px)*uP[2]*step(0.5, hash1(fi*5.0)));
    col = mix(col, vec3(1.0), lineA(abs(hexD(p - c, r*1.8)), px*1.2)*uP[2]*step(hash1(fi*5.0), 0.5));
  }
  col *= 0.9 + 0.3*kickE(6.0);
  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0); }`),
  },

  // ------------------------------------------------------------------ 36. Black hole sketch (hand drawn)
  {
    id: 'v_blackhole', name: 'Black Hole Sketch (hand drawn, boiling lines)',
    params: [
      P('size', 'Size', 0.1, 0.8, 0.3), P('disk', 'Accretion disk', 0, 2, 1), P('jets', 'Jets', 0, 2, 0.8), P('hatch', 'Hatching', 0, 1, 0.7),
      P('boil', 'Line boil (fps)', 0, 24, 10), P('hue', 'Disk colour', 0, 1, 0.1), P('sat', 'Colour amount', 0, 1, 0.6, { shared: true }),
      P('dRings', 'Disk rings', 1, 10, 6, { int: true, sec: 'Accretion disk' }), P('dTilt', 'Disk tilt (flat ↔ open)', 0.05, 1, 0.25), P('dAngle', 'Disk angle (°)', -90, 90, 0),
      P('dSpin', 'Ring rotation speed', -3, 3, 0.5), P('dBob', 'Rings move up / down', 0, 1, 0), P('dSpread', 'Ring spacing', 0.05, 0.5, 0.18),
      P('dHue2', 'Outer ring colour', 0, 1, 0.04), OPT('dSnd', 'Disk reacts to', SND, 1), P('dAmt', 'Disk reaction', 0, 2, 0.8),
      P('jWidth', 'Jet width', 0.2, 4, 1, { sec: 'Jets' }), P('jHue', 'Jet colour', 0, 1, 0.58), OPT('jSnd', 'Jets react to', SND, 5), P('jAmt', 'Jet reaction', 0, 2, 0.8),
      P('jDetail', 'Jet detail (streaks)', 0, 1, 0.6),
      OPT('sph', 'Sphere', ['Circle (hatched)', 'Off', 'Radial sound spectrum', 'Spiky (with the sound)', 'Hexagon', 'Double ring'], 0, 'Sphere & hatching'),
      OPT('sSnd', 'Sphere reacts to', SND, 1), P('hDen', 'Hatching density', 0.3, 3, 1),
    ],
    frag: F(`
void main(){
  vec2 p = centered(); float t = uTime;
  float bt = uP[4] > 0.0 ? floor(uTime*uP[4]) : 0.0;
  vec2 j = (vec2(noise(p*6.0 + bt*1.7), noise(p*6.0 + bt*2.3 + 5.0)) - 0.5)*0.012;
  vec2 q = p + j;
  float sS = bandSel(uP[22]), dS = bandSel(uP[14])*uP[15], jS = bandSel(uP[18])*uP[19];
  int sf = int(uP[21] + 0.5);
  float R = uP[0]*(1.0 + uBass*0.1 + sS*0.15);
  float r = length(q), an = atan(q.y, q.x);
  float px = PX();
  float ink = 0.0;
  // ---- sphere (outline in a chosen form) + hatching
  float Rs = R;
  if(sf == 2){ float u = fract(an/TAU + 0.25); u = u < 0.5 ? u*2.0 : 2.0 - u*2.0; Rs = R*(1.0 + spec(u*0.85)*0.7*(0.4 + sS)); }
  else if(sf == 3) Rs = R*(1.0 + pow(noise(vec2(an*4.0 + bt, bt*0.3)), 3.0)*0.7*(0.25 + sS*1.5));
  else if(sf == 4){ float n = 6.0; float a2 = mod(an + PI/n, TAU/n) - PI/n; Rs = R*cos(PI/n)/cos(a2); }
  if(sf != 1){
    ink += lineA(abs(r - Rs), px*1.6);
    if(sf == 5) ink += lineA(abs(r - R*0.78), px*1.2)*0.7;
    if(sf == 2){ float u = fract(an/TAU*72.0); ink += step(R, r)*step(r, Rs)*(1.0 - smoothstep(0.12, 0.3, abs(u - 0.5)))*0.85; }
    if(r < min(R, Rs)){
      vec2 hq = rot(0.7 + bt*0.05)*q;
      float h = abs(fract(hq.x*60.0*uP[23]/(R*6.0)) - 0.5);
      float shade = smoothstep(-R, R, q.x - q.y);
      ink += (1.0 - smoothstep(0.08, 0.2, h))*shade*uP[3]*(0.6 + 0.4*noise(q*40.0 + bt));
    }
  }
  // ---- accretion disk: tilted rings, each turning, bobbing, coloured from the inner to the outer colour
  float da = radians(uP[9]);
  vec2 dq0 = rot(-da)*q;
  int NR = int(uP[7] + 0.5);
  float tl = max(uP[8], 0.05);
  vec3 dcol = vec3(0.0);
  for(int i = 0; i < 10; i++){
    if(i >= NR) break;
    float fi = float(i);
    vec2 dq = dq0; dq.y -= sin(t*0.8 + fi*0.7)*0.06*uP[11];
    dq.y /= tl;
    float dr = length(dq), aa = atan(dq.y, dq.x);
    float rr = R*(1.25 + fi*uP[12])*(1.0 + dS*0.15*(1.0 - fi*0.06)) + 0.01*sin(aa*3.0 + bt + fi);
    float ring = lineA(abs(dr - rr), px*(2.0 + fi*0.3)/tl);
    float front = min(step(0.0, -dq0.y) + step(R*0.95, r) + (sf == 1 ? 1.0 : 0.0), 1.0);
    float dash = 0.6 + 0.4*noise(vec2(aa*5.0 + t*uP[10]*(1.0 + fi*0.25), fi + bt));
    float k = ring*uP[1]*front*dash*(1.0 - fi*0.07)*(1.0 + dS*0.7);
    dcol += k*hsvk(mix(uP[5], uP[13], fi/max(float(NR - 1), 1.0)), uP[6], 1.0, mix(uCK[5], uCK[13], fi/max(float(NR - 1), 1.0)));
  }
  // ---- jets: along the disk's axis, width, colour, streaks and length react to the sound
  vec2 jq = rot(-da)*q;
  float w = (0.01 + abs(jq.y)*0.12)*uP[16];
  float jl = 1.2*(0.75 + jS*0.5);
  float jt = exp(-abs(jq.x)/w)*smoothstep(R, R*1.5, abs(jq.y))*smoothstep(jl, jl*0.25, abs(jq.y));
  float sp = step(0.78 - uP[20]*0.3, noise(vec2(jq.x*80.0/uP[16], jq.y*20.0*(0.5 + uP[20]) - uTime*4.0*(1.0 + jS))));
  vec3 jc = hsv(uP[17], uP[6]*0.6, 1.0)*jt*sp*uP[2]*(1.0 + jS*0.8);
  vec3 col = vec3(ink) + dcol*1.15 + jc;
  if(sf != 1) col += vec3(0.9)*exp(-abs(r - Rs)*40.0)*0.25;
  col = clamp(col, 0.0, 1.0);
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 37. Light paths (god-ray arcs, eclipse)
  {
    id: 'v_lightpaths', name: 'Light Paths (glowing arcs, eclipse, swirl)',
    params: [
      P('arcs', 'Arcs', 1, 12, 6, { int: true }), P('swirl', 'Swirl streaks', 0, 2, 1), P('eclipse', 'Eclipse', 0, 1, 0.8),
      P('rays', 'God rays', 0, 2, 1), P('speed', 'Speed', 0, 2, 0.6), P('hue', 'Tint', 0, 1, 0.58), P('sat', 'Tint amount', 0, 1, 0.3),
    ],
    frag: F(`
void main(){
  vec2 p = centered(); float t = uTime*uP[4];
  float px = PX();
  vec3 tint = hsv(uP[5], uP[6], 1.0);
  float v = 0.0;
  // swirl streaks (log-polar)
  float r = length(p), a = atan(p.y, p.x);
  vec2 lp = vec2(a/TAU*8.0 + log(r + 0.05)*1.5 - t*0.3, log(r + 0.05)*3.0);
  float sw = pow(noise(vec2(lp.x*4.0, lp.y*0.6)), 3.0)*1.5 + pow(noise(vec2(lp.x*12.0, lp.y*2.0)), 4.0);
  v += sw*0.35*uP[1]*smoothstep(0.05, 0.4, r);
  // arcs
  int N = int(uP[0] + 0.5);
  for(int i = 0; i < 12; i++){
    if(i >= N) break;
    float fi = float(i);
    vec2 c = vec2(sin(t*0.3 + fi*1.7)*0.3, cos(t*0.25 + fi*2.3)*0.4);
    float R = 0.3 + 0.5*hash1(fi*3.3);
    float d = abs(length(p - c) - R);
    float aa = atan(p.y - c.y, p.x - c.x);
    float span = smoothstep(0.0, 0.6, sin(aa - t*(0.5 + hash1(fi)) + fi*2.0));
    v += (exp(-d/(px*1.5))*1.2 + exp(-d/0.03)*0.3)*span*(0.5 + 0.5*hash1(fi*7.0));
  }
  // eclipse
  float er = 0.2*(1.0 + uBass*0.1);
  vec2 ec = vec2(0.0, -0.05);
  float de = length(p - ec);
  float corona = exp(-max(de - er, 0.0)*10.0)*1.2 + exp(-abs(de - er)/(px*2.0))*1.5;
  float ra = atan(p.y - ec.y, p.x - ec.x);
  corona += pow(noise(vec2(ra*10.0, uTime*0.5)), 4.0)*exp(-max(de - er, 0.0)*3.0)*2.0*uP[3];
  v = mix(v, v, 1.0);
  v += corona*uP[2];
  v *= mix(1.0, smoothstep(er*0.98, er*1.02, de), uP[2]);
  vec3 col = mix(vec3(0.7, 0.8, 1.0), tint, uP[6])*v;
  col += vec3(0.02, 0.03, 0.05);
  col = 1.0 - exp(-col*1.6);
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 38. Wobbly glass ring (red paint)
  {
    id: 'v_glassring', name: 'Glass Ring (wobbly chrome torus, red paint)',
    params: [
      P('size', 'Size', 0.3, 1.2, 0.7), P('wobble', 'Wobble', 0, 1, 0.5), P('spin', 'Spin', 0, 2, 0.4), P('paint', 'Red paint', 0, 1, 0.6),
      P('hue', 'Paint colour', 0, 1, 0.99), P('thick', 'Thickness', 0.1, 0.5, 0.25), P('bass', 'Bass wobble', 0, 2, 1),
    ],
    frag: F(`
float ringSD(vec3 p, float R, float r, float w, float t){
  float a = atan(p.z, p.x);
  float rr = R*(1.0 + w*0.25*sin(a*3.0 + t) + w*0.12*sin(a*5.0 - t*1.3));
  vec2 q = vec2(length(p.xz) - rr, p.y + w*0.15*sin(a*2.0 + t*0.7));
  return length(q*vec2(1.0, 1.2)) - r*(1.0 + 0.3*w*sin(a*4.0 + t*1.1)); }
void main(){
  vec2 p = centered();
  float t = uTime*uP[2];
  vec3 ro = vec3(0.0, 0.0, -3.0), rd = normalize(vec3(p, 1.6));
  float w = uP[1] + uBass*0.3*uP[6];
  float R = uP[0], r = R*uP[5];
  mat2 m1 = rot(0.9 + 0.2*sin(t*0.5)), m2 = rot(t*0.4);
  float d = 0.0; float hit = 0.0; vec3 pos;
  for(int i = 0; i < 70; i++){
    pos = ro + rd*d;
    vec3 q = pos; q.yz = m1*q.yz; q.xz = m2*q.xz;
    float s = ringSD(q, R, r, w, t*2.0);
    if(s < 0.001){ hit = 1.0; break; }
    d += s*0.7;
    if(d > 6.0) break;
  }
  vec3 col = vec3(0.0);
  if(hit > 0.5){
    vec2 e = vec2(0.002, 0.0);
    vec3 q = pos; q.yz = m1*q.yz; q.xz = m2*q.xz;
    vec3 n;
    {
      vec3 qa = pos + e.xyy; qa.yz = m1*qa.yz; qa.xz = m2*qa.xz;
      vec3 qb = pos + e.yxy; qb.yz = m1*qb.yz; qb.xz = m2*qb.xz;
      vec3 qc = pos + e.yyx; qc.yz = m1*qc.yz; qc.xz = m2*qc.xz;
      float s0 = ringSD(q, R, r, w, t*2.0);
      n = normalize(vec3(ringSD(qa, R, r, w, t*2.0) - s0, ringSD(qb, R, r, w, t*2.0) - s0, ringSD(qc, R, r, w, t*2.0) - s0));
    }
    vec3 rf = reflect(rd, n);
    float env = smoothstep(0.2, 0.9, 0.5 + 0.5*sin(rf.y*6.0 + rf.x*2.0)) + pow(max(rf.y, 0.0), 3.0);
    float fres = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
    vec3 chrome = vec3(0.35 + 0.65*env)*(0.4 + 0.6*fres) + vec3(0.1);
    float pn = fbm(q.xz*3.0 + q.y*2.0 + 3.0);
    float paint = smoothstep(0.5 - uP[3]*0.3, 0.55 - uP[3]*0.3, pn);
    vec3 red = hsv(uP[4], 0.9, 0.75)*(0.5 + 0.7*max(dot(n, normalize(vec3(-0.5, 0.6, -0.6))), 0.0));
    col = mix(chrome, red + fres*0.3, paint);
    col *= 0.8 + 0.3*noise(q.xz*40.0);
    col += pow(max(dot(rf, normalize(vec3(0.3, 0.8, -0.4))), 0.0), 40.0);
  }
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 39. Retro lattice (diamond mesh, pills, windows)
  {
    id: 'v_lattice', name: 'Retro Lattice (diamond mesh, pills, frames)',
    params: [
      OPT('mode', 'Scene', ['Auto (on beat)', 'Diamond mesh', 'Window frames', 'Pill grid']), P('every', 'Scene every N beats', 1, 16, 4, { int: true }),
      P('cells', 'Cells', 3, 16, 7), P('speed', 'Scroll speed', 0, 2, 0.4), P('halftone', 'Halftone print', 0, 1, 0.6), P('laser', 'Laser streaks', 0, 1, 0.5),
    ],
    frag: F(`
void main(){
  vec2 p = centered(); vec2 fc = gl_FragCoord.xy;
  float seg = floor(uBeats/uP[1]); float s = hash1(seg*5.1 + 1.0);
  int md = int(uP[0] + 0.5); if(md == 0) md = 1 + int(mod(seg, 3.0));
  float cn = uP[2];
  vec3 col;
  vec3 pals[4] = vec3[4](vec3(0.35, 0.78, 0.95), vec3(0.6, 0.15, 0.85), vec3(0.95, 0.2, 0.35), vec3(0.45, 0.9, 0.6));
  if(md == 1){
    vec2 q = p*cn*0.5 + vec2(0.0, uTime*uP[3]);
    vec2 g = vec2(q.x*1.0, q.y*0.55);
    vec2 f = fract(g) - 0.5;
    float dm = abs(f.x) + abs(f.y);
    col = mix(pals[int(mod(seg, 4.0))], vec3(0.05), smoothstep(0.42, 0.46, dm));
    float node = 1.0 - smoothstep(0.08, 0.12, length(vec2(f.x, abs(f.y) - 0.5)));
    col = mix(col, pals[int(mod(seg + 1.0, 4.0))], (1.0 - smoothstep(0.03, 0.06, abs(abs(f.x) - 0.5)))*0.8);
    col = mix(col, vec3(0.05), node);
    float blob = smoothstep(0.55, 0.6, fbm(p*1.5 + uTime*0.2));
    col = mix(col, col*pals[int(mod(seg + 2.0, 4.0))]*1.3, blob*0.7);
  } else if(md == 2){
    vec2 q = p*cn*0.35 + vec2(uTime*uP[3]*0.5, 0.0);
    vec2 f = fract(q);
    float frame = step(0.88, f.x) + step(0.85, f.y);
    vec3 fcol = pals[int(mod(seg + 3.0, 4.0))];
    col = mix(vec3(0.75, 0.08, 0.1)*(0.7 + 0.3*noise(q*3.0)), fcol, clamp(frame, 0.0, 1.0));
    vec2 pc = fract(q*vec2(1.0, 1.0)) - vec2(0.45, 0.4);
    float pill = length(pc*vec2(1.0, 1.8)) - 0.12;
    col = mix(col, mix(vec3(0.95, 0.85, 0.2), vec3(0.6, 0.85, 0.95), step(0.5, hash(floor(q)))), (1.0 - smoothstep(0.0, 0.02, pill))*step(0.4, hash(floor(q) + s)));
  } else {
    col = vec3(0.04);
    vec2 q = p*cn*0.4 + vec2(0.0, uTime*uP[3]);
    vec2 id = floor(q); vec2 f = fract(q) - 0.5;
    float pill = length(f*vec2(1.6, 1.0)) - 0.22;
    vec3 pcol = pals[int(mod(hash(id)*4.0, 4.0))];
    col = mix(col, pcol*(0.7 + 0.5*smoothstep(0.2, -0.1, f.y + f.x*0.3)), (1.0 - smoothstep(0.0, 0.02, pill))*step(0.3, hash(id + s)));
    float bars = step(0.9, fract(q.x*0.5))*0.0 + step(abs(f.x), 0.47)*0.0;
    col += bars;
    float fr = step(0.47, abs(f.x));
    col = mix(col, vec3(0.85, 0.75, 0.8), fr*step(0.5, hash(vec2(id.x, s))));
  }
  // laser streaks
  if(uP[5] > 0.0){
    vec2 lq = rot(-0.25)*p;
    float ly = (hash1(seg*7.0) - 0.5)*1.2;
    float lz = exp(-abs(lq.y - ly)/0.006) + exp(-abs(lq.y - ly - 0.08)/0.004)*0.6;
    col += vec3(1.0, 0.9, 0.7)*lz*uP[5]*kickE(2.0);
  }
  // halftone print
  vec2 hg = fract(fc/3.0) - 0.5;
  float lum = dot(col, vec3(0.33));
  col *= mix(1.0, 0.75 + 0.35*step(length(hg), 0.25 + 0.3*lum), uP[4]);
  col += (grainN(fc) - 0.5)*0.06*uP[4];
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 40. Cyan web (wispy symmetric fibres)
  {
    id: 'v_cyanweb', name: 'Cyan Web (wispy mirrored fibres)',
    params: [
      P('fibres', 'Fibres', 4, 40, 24, { int: true }), P('width', 'Frame width', 0.2, 1.5, 0.6), P('speed', 'Flow speed', 0, 2, 0.5),
      P('hue', 'Colour', 0, 1, 0.48), P('glow', 'Glow', 0, 2, 1), P('line', 'Centre line', 0, 1, 0.8),
    ],
    frag: F(`
void main(){
  vec2 p = centered(); float t = uTime*uP[2];
  vec2 q = abs(p);
  float W = uP[1];
  float px = PX();
  float v = 0.0;
  int N = int(uP[0] + 0.5);
  for(int i = 0; i < 40; i++){
    if(i >= N) break;
    float fi = float(i);
    // fibres: curves from the frame edge toward the centre line
    float k = 0.3 + 1.6*hash1(fi*3.3);
    float x0 = W*(0.3 + 0.7*hash1(fi*1.7));
    float y = q.y;
    float x = x0*(1.0 - pow(clamp(1.0 - y/(0.4 + 0.8*hash1(fi*5.0)), 0.0, 1.0), k)) + 0.05*sin(y*6.0 + t + fi);
    float d = abs(q.x - x);
    v += exp(-d/(px*1.2))*0.35 + exp(-d/(px*10.0))*0.06;
  }
  v *= smoothstep(W + 0.05, W - 0.05, q.x);
  v += exp(-abs(q.x - W)/(px*1.5))*0.6;
  v += exp(-abs(p.y)/(px*1.5))*uP[5]*smoothstep(W + 0.1, 0.0, q.x)*1.5;
  v *= 0.6 + 0.6*fbm(p*3.0 + vec2(0.0, t*0.5));
  vec3 col = hsv(uP[3], 0.35, 1.0)*v*uP[4]*(0.8 + uLevel*0.6);
  col = 1.0 - exp(-col*1.6);
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 41. Morph column (fragments + downward smear)
  {
    id: 'v_column', name: 'Morph Column (fragment pillar, smear)',
    params: [
      P('size', 'Size', 0.2, 1, 0.45), P('every', 'New top every N beats', 1, 16, 2, { int: true }), P('smear', 'Downward smear', 0, 1, 0.7),
      P('spin', 'Spin', 0, 2, 0.5), P('detail', 'Detail', 2, 12, 6), P('light', 'Light', 0.3, 2, 1),
    ],
    frag: F(`
void main(){
  vec2 p = centered(); float px = PX();
  float R = uP[0];
  float seg = floor(uBeats/uP[1]); float s = hash1(seg*3.7);
  vec3 col = vec3(0.0);
  // pillar body (cylinder seen from the front, slightly from above)
  if(abs(p.x) < R && p.y < 0.25 && p.y > -1.0){
    float u = p.x/R;
    float z = sqrt(max(1.0 - u*u, 0.0));
    float a = asin(clamp(u, -1.0, 1.0)) + uTime*uP[3];
    float stripes = noise(vec2(a*uP[4], 0.0) + s*10.0);
    float smear = smoothstep(0.25, -0.8, p.y);
    float shade = (0.25 + 0.65*z)*(0.6 + 0.5*stripes);
    col = vec3(shade)*(1.0 - smear*0.8*uP[2])*uP[5];
    col *= 0.85 + 0.15*noise(vec2(a*40.0, p.y*2.0));
  }
  // top cap: fragments on an ellipse
  vec2 tq = (p - vec2(0.0, 0.25))*vec2(1.0, 2.2)/R;
  float tr = length(tq);
  if(tr < 1.15){
    vec2 g = rot(uTime*uP[3])*tq*uP[4]*0.6;
    vec2 id = floor(g); vec2 f = fract(g) - 0.5;
    float h = hash2(id, s);
    float m = mod(seg, 3.0);
    float sh = m < 1.0 ? length(f) - 0.4 : m < 2.0 ? sdBox(rot(h*6.0)*f, vec2(0.3, 0.15)) : abs(length(f) - 0.3) - 0.08;
    float fill = 1.0 - smoothstep(0.0, 0.05, sh);
    vec3 tc = vec3(0.25 + 0.65*h)*(0.5 + 0.5*clamp(-f.y*2.0 + 0.5, 0.0, 1.0));
    float rim = smoothstep(1.15, 1.0, tr);
    col = mix(col, tc*uP[5], fill*rim);
    col = mix(col, vec3(0.08), (1.0 - fill)*rim*0.6);
    // spikes on beat
    float sp = step(0.7, h)*kickE(4.0);
    col += vec3(0.8)*sp*fill*rim;
  }
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 43. Alcohol ink (fiery fibres, cells)
  {
    id: 'v_alcoholink', name: 'Alcohol Ink (fiery fibres, cells, bloom)',
    params: [
      P('fibres', 'Radial fibres', 0, 2, 1), P('cells', 'Dark cells / cracks', 0, 1, 0.5), P('bloom', 'Bloom on kick', 0, 2, 1),
      P('speed', 'Flow speed', 0, 2, 0.4), P('hue', 'Colour', 0, 1, 0.08), P('heat', 'Heat', 0.3, 2, 1), P('zoom', 'Zoom', 0.5, 3, 1),
      OPT('fibSnd', 'Fibres react to', SND, 1, 'Sound'), P('fibAmt', 'Fibres reaction', 0, 2, 0.6),
      OPT('cellSnd', 'Cells react to', SND, 5), P('cellAmt', 'Cells reaction', 0, 2, 0.8),
      OPT('heatSnd', 'Glow reacts to', SND, 4), P('heatAmt', 'Glow reaction', 0, 2, 0.5),
      OPT('cellMove', 'Cells move', ['Wobble with the sound', 'Pulse (grow / shrink)', 'Shake', 'Swirl', 'Still'], 0, 'Cells'),
      P('cellSpeed', 'Cell motion speed', 0, 3, 1), P('cellSize', 'Cell size', 0.3, 3, 1), P('crackGlow', 'Crack glow', 0, 3, 1),
    ],
    frag: F(`
void main(){
  vec2 p = centered()/uP[6]; float t = uTime*uP[3];
  float fS = bandSel(uP[7])*uP[8], cS = bandSel(uP[9])*uP[10], hS = bandSel(uP[11])*uP[12];
  int cmv = int(uP[13] + 0.5); float cT = uTime*uP[14]*(cmv == 4 ? 0.0 : 1.0);
  vec2 c = vec2(0.3*sin(t*0.2), 0.2*cos(t*0.17));
  vec2 d = p - c; float r = length(d), a = atan(d.y, d.x);
  float fib = pow(noise(vec2(a*60.0, log(r + 0.01)*2.0 - t)), 2.0)*0.8 + pow(noise(vec2(a*200.0, log(r + 0.01)*6.0 - t*2.0)), 3.0)*0.6;
  float glow = exp(-r*2.0);
  float f = fbm(p*2.0 + vec2(t*0.2, -t*0.1));
  float heat = (glow*1.2 + fib*uP[0]*(0.4 + glow) + f*0.35)*uP[2] + 0.0;
  fib *= 1.0 + fS*1.5;
  heat = glow*1.2*uP[5] + fib*uP[0]*(0.3 + glow) + f*0.35;
  heat += kickE(3.0)*uP[2]*exp(-r*1.0)*0.8;
  // dark blobby cells with glowing cracks between them (F2 - F1 voronoi edges)
  vec2 q = p;
  if(cmv == 1) q *= 1.0 - cS*0.18;                                                                   // pulse
  if(cmv == 2) q += (vec2(hash(vec2(floor(uTime*24.0), 1.0)), hash(vec2(floor(uTime*24.0), 7.0))) - 0.5)*cS*0.12;   // shake
  if(cmv == 3){ float an = cS*0.6*exp(-length(q)*1.2); q = mat2(cos(an), -sin(an), sin(an), cos(an))*q; }  // swirl
  vec2 g = q*1.3/uP[15] + vec2(cT*0.1, 0.0) + (vec2(fbm(q*2.0), fbm(q*2.0 + 7.0)) - 0.5)*0.8;
  vec2 id = floor(g); vec2 fr = fract(g);
  float d1 = 1e3, d2 = 1e3;
  for(int j = -1; j <= 1; j++) for(int i = -1; i <= 1; i++){
    vec2 o = vec2(float(i), float(j));
    vec2 pt = o + 0.5 + 0.4*sin(vec2(hash(id + o), hash(id + o + 5.0))*TAU + cT*0.5 + (cmv == 0 ? cS*2.2*(hash(id + o + 3.0) - 0.3) : 0.0));
    float dd = length(fr - pt);
    if(dd < d1){ d2 = d1; d1 = dd; } else if(dd < d2) d2 = dd;
  }
  float crack = d2 - d1;
  float cm = uP[1];
  float inside = smoothstep(0.015, 0.09, crack);
  heat = mix(heat, heat*(0.08 + 0.25*fbm(p*8.0)) + (1.0 - inside)*(1.7 + kickE(3.0)*uP[2] + cS)*uP[16], cm);
  heat += exp(-crack*30.0)*0.5*cm*uP[16]*(1.0 + cS);
  heat *= uP[5]*(1.0 + hS);
  vec3 col = heat < 0.5 ? mix(vec3(0.05, 0.02, 0.01), hsv(uP[4], 0.9, 0.6), heat*2.0) : mix(hsv(uP[4], 0.9, 0.6), hsv(uP[4] + 0.05, 0.6, 1.0), clamp(heat - 0.5, 0.0, 1.0));
  col += vec3(1.0, 0.95, 0.85)*max(heat - 1.4, 0.0);
  fragColor = vec4(col, 1.0); }`),
  },
];
