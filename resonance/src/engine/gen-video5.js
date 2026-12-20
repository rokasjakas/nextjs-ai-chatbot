// Video generators, batch 5: fire-edged frame (v52), skull macro (v53, 3D model), black liquid blob / dodecahedron
// (v55), red kaleidoscope squares (v56), blue fiery smoke rings (v57), blue rainy landscape (v58).
import { VLIB } from './gen-video.js';
import { Program } from './gl.js';
import { loadModel, MODEL_NAMES, modelIndex } from './models3d.js';
const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0, sec) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]), ...(typeof sec === 'string' ? { sec } : sec || {}) });
const F = (s) => VLIB + s;

export const VIDEO_GENERATORS_5 = [
  // ------------------------------------------------------------------ 52. Fire frame (rectangle of burning filaments)
  {
    id: 'v_fireframe', name: 'Fire Frame (burning rectangle edges)',
    params: [
      P('w', 'Frame width', 0.3, 2, 1.45), P('h', 'Frame height', 0.2, 1, 0.8), P('edge', 'Edge flames', 0, 2, 1),
      P('fil', 'Filaments', 0, 2, 1), P('tend', 'Inner tendrils', 0, 2, 0.35), P('sparks', 'Sparks', 0, 2, 0.7),
      P('flare', 'Corner flares', 0, 2, 0.8), P('hue', 'Colour', 0, 1, 0.03), P('react', 'Music reaction', 0, 2, 1),
      P('speed', 'Speed', 0, 3, 1), P('bright', 'Brightness', 0, 3, 1),
    ],
    frag: F(`
float ridge(vec2 p){ return 1.0 - abs(fbm(p)*2.0 - 1.0); }
void main(){
  vec2 p = centered(); float t = uTime*uP[9];
  vec2 w = vec2(fbm(p*2.5 + vec2(t*0.4, 0.0)), fbm(p*2.5 + vec2(5.2, -t*0.35))) - 0.5;
  vec2 q = p + w*0.16;
  vec2 b = vec2(uP[0], uP[1]);
  float sb = sdBox(q, b), d = abs(sb);
  float along = fbm(q*3.0 + vec2(0.0, t*0.8));
  float th = (0.015 + 0.045*(0.3 + along))*(1.0 + uBass*uP[8]*0.8);
  float I = exp(-d/th)*(0.4 + 1.4*along*along)*uP[2];
  float near = exp(-d/0.16);
  float fil = pow(ridge(q*6.0 + w*3.0 + vec2(t*0.2, -t*0.15)), 10.0);
  I += fil*near*near*1.3*uP[3];
  float inside = 1.0 - smoothstep(-0.02, 0.02, sb);
  float tend = pow(ridge(q*3.2 + vec2(t*0.15, -t*0.1)), 14.0)*inside*(0.3 + 0.9*fbm(q*1.5 - t*0.2));
  I += tend*0.9*uP[4];
  float sp = step(1.0 - 0.09*uP[5], hash(floor(gl_FragCoord.xy*0.6) + floor(t*24.0)*vec2(3.1, 7.7)));
  I += sp*(near*0.7 + tend*2.0 + fil*near)*1.4;
  I += 0.02*inside*fbm(q*7.0 + t);
  for(int i = 0; i < 4; i++){
    vec2 c = vec2((i == 0 || i == 3) ? -b.x : b.x, i < 2 ? -b.y : b.y);
    float k = 0.5 + 0.5*sin(t*1.3 + float(i)*2.1); k = k*k*k + kickE(5.0)*uP[8]*0.8*step(0.5, hash1(uBeats + float(i)));
    vec2 r = p - c; float l = length(r), star = 0.0;
    for(int j = 0; j < 4; j++){ vec2 rr = rot(float(j)*0.785 + 0.3)*r; star += 0.0012/(abs(rr.y) + 0.0025)*exp(-abs(rr.x)*4.0)*((j == 0 || j == 2) ? 1.0 : 0.45); }
    I += (star*0.35 + 0.025/(l + 0.03))*k*uP[6];
  }
  I *= uP[10]*(1.0 + uLevel*uP[8]*0.3);
  vec3 base = hsv(uP[7], 0.95, 1.0);
  vec3 col = base*I + vec3(1.0, 0.85, 0.55)*pow(max(I - 0.6, 0.0), 1.5)*0.8;
  fragColor = vec4(1.0 - exp(-col*1.3), 1.0); }`),
  },

  // ------------------------------------------------------------------ 55. Black liquid blob / dodecahedron
  {
    id: 'v_blackblob', name: 'Black Liquid (glossy blob / dodecahedron morph)',
    params: [
      P('every', 'Change shape every N beats', 1, 32, 4, { int: true }), P('morph', 'Morph time', 0.05, 1, 0.5), P('wave', 'Liquid waves', 0, 2, 1),
      P('petals', 'Petals', 3, 12, 7, { int: true }), P('spin', 'Spin', -1, 1, 0.2), P('size', 'Size', 0.3, 1.5, 0.9),
      P('env', 'Reflected nebula', 0, 2, 1), P('bg', 'Nebula background', 0, 1, 0), P('spec', 'Highlights', 0, 2, 1),
      P('react', 'Music reaction', 0, 2, 1), P('speed', 'Speed', 0, 3, 1),
      OPT('shMode', 'Shape change', ['Every N beats (auto)', 'Off (stays one shape)', 'By hand (morph slider)', 'Every N kicks'], 0, 'Shape'),
      OPT('shA', 'Shape', ['Liquid blob', 'Dodecahedron', 'Sphere', 'Rounded cube', 'Torus (ring)', 'Star blob'], 0),
      OPT('shB', 'Second shape', ['Liquid blob', 'Dodecahedron', 'Sphere', 'Rounded cube', 'Torus (ring)', 'Star blob'], 1),
      P('shMix', 'Morph (by hand)', 0, 1, 0),
      P('hue', 'Body colour', 0, 1, 0.6, { sec: 'Colour' }), P('bodyAmt', 'Body colour amount (black → coloured)', 0, 1, 0),
      P('envHue', 'Reflection colour', 0, 1, 0.65), P('envAmt', 'Reflection colour amount', 0, 1, 0.2),
    ],
    frag: F(`
float T;
float sdDodec(vec3 p, float r){ vec3 n = normalize(vec3(1.618034, 1.0, 0.0)); p = abs(p); return max(max(dot(p, n), dot(p, n.zxy)), dot(p, n.yzx)) - r; }
float blob(vec3 p, float r){
  float a = atan(p.y, p.x), L = length(p.xy);
  float pet = sin(a*uP[3] + T*0.4)*0.06*uP[2]*smoothstep(0.2, 0.8, L);
  float rip = sin(p.z*7.0 + T*1.3)*sin(a*3.0 - T)*0.03*uP[2];
  float n = (vnoise3(p*3.0 + vec3(0.0, 0.0, T*0.5)) - 0.5)*0.12*uP[2];
  return length(p*vec3(1.0, 1.0, 1.35)) - r + pet + rip + n*(1.0 + uBass*uP[9]);
}
mat3 R;
float shape(int k, vec3 p, float r){
  if(k == 1) return sdDodec(p, r*0.72) - 0.02;
  if(k == 2) return length(p) - r*0.85 + (vnoise3(p*3.0 + T*0.5) - 0.5)*0.05*uP[2];
  if(k == 3){ vec3 d = abs(p) - vec3(r*0.52); return length(max(d, 0.0)) + min(max(d.x, max(d.y, d.z)), 0.0) - r*0.16; }
  if(k == 4){ vec2 q = vec2(length(p.xz) - r*0.62, p.y); return length(q) - r*0.26; }
  if(k == 5){ float a = atan(p.y, p.x); return blob(p, r*(0.85 + 0.22*abs(sin(a*2.5 + T*0.3)))); }
  return blob(p, r); }
float M; int K0, K1;
float map(vec3 p){ p = R*p; float r = uP[5]*(1.0 + 0.05*kickE(6.0)*uP[9]); return mix(shape(K0, p, r), shape(K1, p, r), M); }
vec3 nrm(vec3 p){ vec2 e = vec2(0.002, 0.0); return normalize(vec3(map(p + e.xyy) - map(p - e.xyy), map(p + e.yxy) - map(p - e.yxy), map(p + e.yyx) - map(p - e.yyx))); }
vec3 env(vec3 r){
  float n = fbm(r.xy*2.0 + r.z*1.3 + 3.0);
  vec3 c = mix(vec3(0.6, 0.62, 0.78), hsv(uP[17], 0.8, 0.85), uP[18])*pow(n, 2.2)*2.2*uP[6];
  c += vec3(1.0)*step(0.996, hash(floor((r.xy + r.z)*140.0)))*0.8*uP[6];
  c += vec3(1.0)*smoothstep(0.75, 0.95, r.y)*0.9*uP[8];
  c += vec3(0.9, 0.95, 1.0)*smoothstep(0.8, 0.97, -r.x*0.8 + r.y*0.3)*0.5*uP[8];
  return c;
}
void main(){
  vec2 p = centered();
  T = uTime*uP[10];
  float n = max(1.0, uP[0]);
  int sm = int(uP[11] + 0.5), sA = int(uP[12] + 0.5), sB = int(uP[13] + 0.5);
  if(sm == 1){ K0 = sA; K1 = sA; M = 0.0; }
  else if(sm == 2){ K0 = sA; K1 = sB; M = uP[14]; }
  else {
    float cnt = sm == 3 ? uKickN : uBeats;
    float id = floor(cnt/n), f = fract(cnt/n);
    bool odd = mod(id, 2.0) > 0.5;
    K0 = odd ? sA : sB; K1 = odd ? sB : sA;
    M = sm == 3 ? (mod(cnt, n) < 0.5 ? smoothstep(0.0, 1.0, uKick/(uP[1]*1.5 + 0.02)) : 1.0) : smoothstep(0.0, uP[1], f);
  }
  float a = T*uP[4]*1.5, b = T*uP[4]*0.9 + 0.5;
  R = mat3(cos(a), 0.0, sin(a), 0.0, 1.0, 0.0, -sin(a), 0.0, cos(a))*mat3(1.0, 0.0, 0.0, 0.0, cos(b), -sin(b), 0.0, sin(b), cos(b));
  vec3 ro = vec3(0.0, 0.0, 3.2), rd = normalize(vec3(p, -3.0));
  float t = 0.0, hit = 0.0;
  for(int i = 0; i < 90; i++){ float d = map(ro + rd*t); if(d < 0.001){ hit = 1.0; break; } t += d*0.8; if(t > 6.0) break; }
  vec3 bgc = env(rd)*0.5*uP[7];
  vec3 col = bgc;
  if(hit > 0.5){
    vec3 q = ro + rd*t, nn = nrm(q);
    float ndv = max(dot(nn, -rd), 0.0);
    float fr = 0.04 + 0.96*pow(1.0 - ndv, 5.0);
    vec3 r = reflect(rd, nn);
    vec3 body = mix(vec3(0.012), hsv(uP[15], 0.85, 0.55)*(0.25 + 0.75*max(dot(nn, normalize(vec3(-0.4, 0.7, 0.6))), 0.0)), uP[16]);
    col = body + env(r)*(0.25 + fr*1.4);
    vec3 L1 = normalize(vec3(-0.5, 0.8, 0.6)), L2 = normalize(vec3(0.7, 0.2, 0.5));
    col += vec3(1.0)*(pow(max(dot(r, L1), 0.0), 120.0)*1.2 + pow(max(dot(r, L2), 0.0), 60.0)*0.4)*uP[8];
  }
  col *= 1.0 + uLevel*uP[9]*0.2;
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 56. Red kaleidoscope squares
  {
    id: 'v_redkaleido', name: 'Red Kaleidoscope Squares (ornaments on beats)',
    params: [
      P('zoom', 'Grid zoom', 0.6, 3, 1.4), P('every', 'Change every N beats', 1, 16, 1, { int: true }), P('density', 'Ornament density', 0, 1, 0.45),
      P('detail', 'Filigree detail', 2, 14, 7), P('glow', 'Glow', 0, 2, 1), P('flare', 'Horizontal flares', 0, 2, 0.6),
      P('hue', 'Colour', 0, 1, 0.98), P('drift', 'Pattern drift', 0, 2, 0.4), P('react', 'Music reaction', 0, 2, 1), P('bright', 'Brightness', 0, 3, 1),
    ],
    frag: F(`
float orn(vec2 c, float s, float k, float t, out float glow){
  vec2 a = abs(c), b = a; if(b.y > b.x) b = b.yx;
  float box = sdBox(c, vec2(s));
  int ty = int(mod(k*37.0, 5.0));
  float keep = 1.0;
  if(ty == 1) keep = step(min(a.x, a.y), s*0.38);                                   // cross
  if(ty == 2) keep = step(a.y, s*0.32)*step(s*0.1, a.y);                            // pair of bars
  if(ty == 3) keep = step(s*0.5, min(a.x, a.y));                                     // four corner blocks
  if(ty == 4) keep = step(s*0.25, max(a.x, a.y));                                    // square with a hole
  float m = (1.0 - smoothstep(0.0, 0.005, box))*keep;
  float fil = smoothstep(0.5, 0.58, fbm(b/s*uP[3]*0.5 + k*13.0 + t*0.15*uP[7]));
  float fr = 0.0;
  for(int i = 0; i < 3; i++){ float r = s*(0.98 - float(i)*0.1); fr += 1.0 - smoothstep(0.0, 0.004, abs(max(a.x, a.y) - r)); }
  fr *= keep*step(float(ty == 0 || ty == 4), 0.5) + keep*0.6;
  glow = exp(-max(box, 0.0)*14.0)*0.25*keep + exp(-a.y*60.0)*exp(-max(a.x - s, 0.0)*3.0)*0.25*uP[5];
  return m*(fil*0.95 + 0.1) + fr*0.7;
}
void main(){
  vec2 p = centered()*uP[0];
  vec2 id = floor(p + 0.5), c = p - id;
  float n = max(1.0, uP[1]);
  float beat = floor(uBeats/n), f = fract(uBeats/n);
  float h = hash(id + beat*vec2(1.7, 3.1));
  float on = step(1.0 - uP[2], h);
  if(length(id) < 0.1) on = max(on, step(0.25, hash1(beat*3.3)));
  float env = on*(0.35 + 0.65*exp(-f*2.0))*(1.0 + kickE(6.0)*uP[8]*0.6);
  float s = 0.18 + 0.24*hash(id + beat + 5.0);
  float g;
  float ink = orn(c, s, hash(id + beat*1.3 + 2.0), uTime, g)*env;
  // second, larger mirrored echo in the centre cell
  float ink2 = 0.0, g2 = 0.0;
  if(length(id) < 0.1){ ink2 = orn(rot(0.0)*c, s*1.6, hash1(beat + 9.0), uTime, g2)*0.5*on*exp(-f*3.0); }
  float I = (ink + ink2 + (g*env + g2*0.5)*uP[4])*uP[9];
  vec3 base = hsv(uP[6], 0.78, 1.0);
  vec3 col = base*I + vec3(1.0, 0.8, 0.8)*max(I - 0.9, 0.0)*0.5;
  fragColor = vec4(1.0 - exp(-col*1.4), 1.0); }`),
  },

  // ------------------------------------------------------------------ 57. Blue fiery smoke rings
  {
    id: 'v_smokerings', name: 'Smoke Rings (blue fiery rings)',
    params: [
      P('rings', 'Rings', 1, 3, 2, { int: true }), P('size', 'Ring size', 0.2, 1, 0.45), P('wisps', 'Flame wisps', 0, 2, 1),
      P('tilt', 'Ring tilt', 0, 1.4, 0.9), P('smoke', 'Background smoke', 0, 2, 0.6), P('hue', 'Colour', 0, 1, 0.58),
      P('kick', 'Burst on kick', 0, 2, 0.8), P('react', 'Music reaction', 0, 2, 1), P('speed', 'Speed', 0, 3, 1), P('bright', 'Brightness', 0, 3, 1),
    ],
    frag: F(`
float ring(vec2 p, float r, float sq, float ang, float t, float seed){
  vec2 q = rot(ang)*p; q.y /= max(sq, 0.08);
  float L = length(q); vec2 dir = q/max(L, 1e-4);
  float n = fbm(dir*2.2 + vec2(seed, t*0.25) + L*2.5 - vec2(0.0, t*0.6));
  float n2 = fbm(q*5.0 + dir*1.5 + vec2(seed*3.0, -t*0.9));
  float rr = r + (n - 0.5)*0.1*uP[2];
  float d = abs(L - rr)*mix(1.0, sq, 0.5);
  float side = L - rr;
  float core = exp(-d*55.0);
  float wisp = exp(-max(side, 0.0)*(4.0 + 6.0*(1.0 - n2)) - max(-side, 0.0)*14.0)*pow(n2, 2.5)*1.6*uP[2];
  float fil = pow(1.0 - abs(n2*2.0 - 1.0), 9.0)*exp(-d*7.0)*uP[2];
  return core*0.9 + wisp + fil*0.8;
}
void main(){
  vec2 p = centered(); float t = uTime*uP[8];
  float k = kickE(4.0)*uP[6];
  float I = 0.0;
  int nr = int(uP[0] + 0.5);
  for(int i = 0; i < 3; i++){
    if(i >= nr) break;
    float fi = float(i);
    float r = uP[1]*(1.0 - fi*0.28)*(1.0 + k*0.12 + uBass*uP[7]*0.05);
    float sq = i == 0 ? 1.0 : cos(uP[3]*(0.6 + 0.4*sin(t*0.4 + fi*1.7)));
    float ang = t*0.25*(fi + 1.0) + fi*1.3;
    vec2 off = vec2(sin(t*0.3 + fi*2.0), cos(t*0.23 + fi))*0.05*fi;
    I += ring(p - off, r, sq, ang, t, fi*7.3)*(1.0 - fi*0.15);
  }
  // burst ring expanding on the kick
  float br = uP[1]*(1.0 + uKick*2.0);
  I += exp(-abs(length(p) - br)*20.0)*fbm(p*4.0 + t)*k*0.8;
  float sm = pow(fbm(p*1.4 + vec2(t*0.05, -t*0.08)), 3.0)*1.4*uP[4] + pow(fbm(p*3.0 - vec2(0.0, t*0.15)), 4.0)*0.6*uP[4]*exp(-length(p)*1.2);
  I *= uP[9]*(1.0 + uLevel*uP[7]*0.3);
  vec3 base = hsv(uP[5], 0.55, 1.0);
  vec3 col = base*(I + sm*0.35) + vec3(0.85, 0.95, 1.0)*max(I - 1.0, 0.0)*0.6;
  col += vec3(0.02, 0.03, 0.05);
  fragColor = vec4(1.0 - exp(-col*1.3), 1.0); }`),
  },

  // ------------------------------------------------------------------ 58. Rainy landscape (blue, droplets)
  {
    id: 'v_rainland', name: 'Rainy Landscape (blue, droplets, low camera)',
    params: [
      P('rain', 'Rain', 0, 2, 1), P('drops', 'Close droplets', 0, 2, 1), P('splash', 'Ground splashes', 0, 2, 1),
      P('horizon', 'Horizon height', -0.6, 0.6, 0.0), P('mount', 'Mountains', 0, 2, 1), P('move', 'Camera glide', 0, 2, 0.4),
      P('hue', 'Tint', 0, 1, 0.58), P('fog', 'Haze', 0, 2, 1), P('react', 'Music reaction', 0, 2, 1), P('speed', 'Speed', 0, 3, 1),
    ],
    frag: F(`
float T;
float gravel(vec2 w){
  vec2 g = w*7.0, i = floor(g), f = fract(g);
  float md = 9.0, v = 0.0;
  for(int y = -1; y <= 1; y++) for(int x = -1; x <= 1; x++){
    vec2 o = vec2(float(x), float(y)), h = vec2(hash(i + o), hash(i + o + 3.7));
    float d = length(f - o - h);
    if(d < md){ md = d; v = hash(i + o + 9.1); }
  }
  return (0.35 + 0.65*v)*smoothstep(0.75, 0.15, md);
}
void main(){
  vec2 p = centered();
  T = uTime*uP[9];
  float hz = uP[3]*0.6;
  vec3 col;
  if(p.y > hz){
    float y = p.y - hz;
    vec3 sky = mix(vec3(0.85, 0.92, 1.0), vec3(0.35, 0.5, 0.72), smoothstep(0.0, 0.9, y));
    float cl = fbm(vec2(p.x*1.2 + T*0.04, y*2.5 + 1.0));
    sky = mix(sky, vec3(0.25, 0.33, 0.48), smoothstep(0.45, 0.8, cl)*0.7);
    sky += vec3(0.3)*smoothstep(0.55, 0.75, fbm(p*2.0 + T*0.03))*0.4;
    col = sky;
    // two mountain ridges, the near one darker
    float m1 = hz + uP[4]*(0.08 + 0.38*fbm(vec2(p.x*1.1 + 3.0, 0.0)) - 0.1);
    float m2 = hz + uP[4]*(0.02 + 0.3*fbm(vec2(p.x*1.7 - 1.0, 5.0)) - 0.09);
    col = mix(col, mix(col, vec3(0.45, 0.55, 0.7), 0.6), step(p.y, m1));
    col = mix(col, vec3(0.12, 0.16, 0.24) + 0.08*fbm(p*12.0), step(p.y, m2));
    col = mix(col, vec3(0.8, 0.88, 0.97), exp(-y*10.0)*0.5*uP[7]);
  } else {
    float y = hz - p.y;
    float z = 0.18/max(y, 0.002);
    vec2 w = vec2(p.x*z, z + T*uP[5]);
    float gv = gravel(w)*0.7 + gravel(w*2.3 + 5.0)*0.3;
    vec3 g = vec3(0.1, 0.14, 0.22)*(0.4 + gv*1.1);
    // wet glints and ripples of falling drops
    float gl = step(0.992, hash(floor(gl_FragCoord.xy*0.5) + floor(T*6.0)))*gv;
    vec2 rc = floor(w*3.0), rf = fract(w*3.0) - 0.5;
    float ph = fract(T*0.9 + hash(rc + 1.3)), rr = length(rf + (vec2(hash(rc), hash(rc + 2.0)) - 0.5)*0.6);
    float rip = sin((rr - ph*0.5)*60.0)*exp(-abs(rr - ph*0.5)*25.0)*(1.0 - ph)*uP[2];
    g += vec3(0.7, 0.85, 1.0)*(gl*1.2 + max(rip, 0.0)*0.35)*smoothstep(4.0, 0.5, z);
    g = mix(g, vec3(0.65, 0.75, 0.88), (1.0 - exp(-z*0.06*uP[7]))*0.9);
    col = g;
  }
  // falling rain streaks, three depths
  for(int i = 0; i < 3; i++){
    float fi = float(i), sc = 30.0 + fi*28.0;
    vec2 q = vec2(p.x*sc + fi*13.0 + p.y*1.5, p.y*sc*0.08 + T*(3.0 + fi*1.5));
    vec2 id = floor(q), f = fract(q);
    float h = hash(id + fi);
    float s = step(0.86, h)*smoothstep(0.0, 0.3, f.y)*smoothstep(1.0, 0.6, f.y)*(1.0 - smoothstep(0.0, 0.08 + fi*0.03, abs(f.x - 0.5)));
    col += vec3(0.75, 0.85, 1.0)*s*0.35*uP[0]*(1.0 - fi*0.25)*(1.0 + uLevel*uP[8]*0.5);
  }
  // big out-of-focus drops close to the lens
  for(int i = 0; i < 2; i++){
    float fi = float(i), sc = 3.0 + fi*3.0;
    vec2 q = p*sc + vec2(fi*5.0, 0.0);
    float cx = floor(q.x), v = 0.5 + hash1(cx + fi*7.0)*0.9;
    float qy = q.y + T*v + hash1(cx*3.1)*7.0;
    vec2 id = vec2(cx, floor(qy));
    float h = hash(id + fi*7.0);
    vec2 c = vec2(fract(q.x) - 0.5 - (hash(id + 4.0) - 0.5)*0.5, fract(qy) - 0.5);
    float r = 0.08 + 0.12*hash(id + 2.0);
    float d = length(c*vec2(1.0, 0.85));
    float drop = smoothstep(r, r*0.8, d)*step(0.72, h);
    float rim = smoothstep(r*0.6, r, d)*drop;
    float hl = smoothstep(r*0.35, 0.0, length(c - vec2(-r*0.3, r*0.35)))*drop;
    col = mix(col, col*0.75 + vec3(0.25, 0.32, 0.45), drop*0.5*uP[1]);
    col += vec3(0.8, 0.9, 1.0)*(rim*0.35 + hl*0.9)*uP[1];
  }
  col *= 1.0 + kickE(6.0)*0.15*uP[8];
  // blue grade
  float lu = dot(col, vec3(0.3, 0.55, 0.15));
  vec3 tint = hsv(uP[6], 0.65, 1.0);
  col = mix(vec3(lu)*tint*1.15, col, 0.35);
  col = vign(col, 0.6);
  fragColor = vec4(col, 1.0); }`),
  },
];

// ------------------------------------------------------------------ 53. Skull macro (close-up drift over a 3D skull)
const SK_VS = `#version 300 es
layout(location = 0) in vec3 aP; layout(location = 1) in vec3 aN;
uniform mat4 uM, uVP; out vec3 vN, vW, vL;
void main(){ vec4 w = uM*vec4(aP, 1.0); vW = w.xyz; vL = aP; vN = mat3(uM)*aN; gl_Position = uVP*w; }`;
const SK_FS = `#version 300 es
precision highp float;
in vec3 vN, vW, vL; out vec4 o;
uniform vec3 uCam, uLight, uTint, uRim; uniform float uBump, uDepth, uFocus, uGrain, uTime, uFlash, uBright;
float h1(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7)))*43758.5453); }
float vn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f);
  return mix(mix(mix(h1(i), h1(i + vec3(1, 0, 0)), f.x), mix(h1(i + vec3(0, 1, 0)), h1(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h1(i + vec3(0, 0, 1)), h1(i + vec3(1, 0, 1)), f.x), mix(h1(i + vec3(0, 1, 1)), h1(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
float bump(vec3 p){ return vn(p*30.0)*0.45 + vn(p*90.0)*0.25 + sin(p.y*380.0 + vn(p*9.0)*20.0)*0.02; }
void main(){
  vec3 n = normalize(vN), v = normalize(uCam - vW);
  if(dot(n, v) < 0.0) n = -n;
  vec2 e = vec2(0.004, 0.0); float b0 = bump(vL);
  vec3 g = vec3(bump(vL + e.xyy) - b0, bump(vL + e.yxy) - b0, bump(vL + e.yyx) - b0)/e.x;
  n = normalize(n - (g - n*dot(g, n))*0.012*uBump);
  vec3 l = normalize(uLight);
  float dif = max(dot(n, l), 0.0), wrap = max(dot(n, l)*0.5 + 0.5, 0.0);
  float sp = pow(max(dot(reflect(-l, n), v), 0.0), 40.0);
  float cav = 0.55 + 0.45*b0;
  vec3 c = uTint*(0.04 + dif*0.9 + wrap*0.12)*cav + vec3(1.0)*sp*0.35;
  float fr = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  c += uRim*fr*0.5;
  float dist = length(uCam - vW);
  c *= exp(-max(dist - uFocus, 0.0)*uDepth);
  c *= uBright*(1.0 + uFlash);
  o = vec4(c, 1.0);
}`;
function persp(fov, asp, n, f) { const t = 1 / Math.tan(fov / 2); return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]; }
function lookAt(e, c) {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], nz = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
  const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dt = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const z = nz(sub(e, c)), x = nz(cr([0, 1, 0], z)), y = cr(z, x);
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dt(x, e), -dt(y, e), -dt(z, e), 1];
}
function mul(a, b) { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; }
const SKULL = modelIndex('skull');
// points of interest on the normalised skull (height 2): eye sockets, nasal cavity, cheek, temple, teeth
const SPOTS = [[0.22, -0.1, 0.6], [-0.22, -0.1, 0.6], [0.0, -0.32, 0.7], [0.42, -0.35, 0.45], [-0.55, 0.15, 0.2], [0.0, -0.7, 0.6], [0.2, 0.35, 0.55]];

class SkullMacro {
  constructor(gl) {
    this.gl = gl; this.t = 0; this.model = -1; this.error = null; this.spot = 0; this.prev = 0; this.blend = 1; this.lastBeat = -1;
    this.prog = new Program(gl, SK_VS, SK_FS, 'skull-macro');
  }
  _load(i) {
    if (i === this.model) return;
    this.model = i; this.ready = false;
    loadModel(i).then((m) => {
      if (this.model !== i) return;
      const gl = this.gl;
      if (!this.vao) { this.vao = gl.createVertexArray(); this.bp = gl.createBuffer(); this.bn = gl.createBuffer(); this.bi = gl.createBuffer(); }
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bp); gl.bufferData(gl.ARRAY_BUFFER, m.V, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bn); gl.bufferData(gl.ARRAY_BUFFER, m.N, gl.STATIC_DRAW); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.bi); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.F, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      this.count = m.F.length; this.ready = true;
    }).catch((e) => { this.error = 'model: ' + e.message; });
  }
  step(prm, a, dt, time, quad, target) {
    const gl = this.gl, w = target.w, h = target.h;
    if (this.error) throw new Error(this.error);
    this._load(Math.round(prm.model ?? SKULL));
    const sp = prm.speed ?? 1, react = prm.react ?? 1;
    this.t += dt * sp;
    // jump to another spot of the skull every N beats (with a smooth glide)
    const every = Math.max(1, Math.round(prm.every ?? 16)), bi = Math.floor((a.clock ?? 0) / every);
    if (bi !== this.lastBeat) { if (this.lastBeat >= 0) { this.prev = this.spot; this.spot = (this.spot + 1 + Math.floor(Math.random() * (SPOTS.length - 1))) % SPOTS.length; this.blend = 0; } this.lastBeat = bi; }
    this.blend = Math.min(1, this.blend + dt * sp / Math.max(0.1, prm.glide ?? 2.5));
    const s = this.blend * this.blend * (3 - 2 * this.blend);
    const A = SPOTS[this.prev], B = SPOTS[this.spot];
    const tgt = A.map((x, i) => x + (B[i] - x) * s);
    const dist = (prm.dist ?? 0.55) * (1 - Math.exp(-(a.kickT ?? 9) / 0.12) * 0.04 * react);
    const ang = Math.sin(this.t * 0.13) * 0.5 * (prm.drift ?? 1), el = Math.sin(this.t * 0.09 + 1) * 0.25 * (prm.drift ?? 1);
    const dir = [Math.sin(ang) * Math.cos(el), Math.sin(el), Math.cos(ang) * Math.cos(el)];
    const lt = [tgt[0] + Math.sin(this.t * 0.21) * 0.06, tgt[1] + Math.cos(this.t * 0.17) * 0.05, tgt[2]];
    const cam = [lt[0] + dir[0] * dist, lt[1] + dir[1] * dist, lt[2] + dir[2] * dist];
    target.bind(); gl.viewport(0, 0, w, h);
    if (!this.db || this.dbW !== w || this.dbH !== h) {
      if (this.db) gl.deleteRenderbuffer(this.db);
      this.db = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, this.db); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); this.dbW = w; this.dbH = h;
    }
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.db);
    gl.clearColor(0, 0, 0, 1); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (this.ready) {
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.disable(gl.CULL_FACE);
      const VP = mul(persp((prm.fov ?? 50) * Math.PI / 180, w / h, 0.01, 10), lookAt(cam, lt));
      const M = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
      const la = this.t * 0.2 * (prm.lightMove ?? 1);
      const g = prm.tone ?? 0.85, warm = prm.warm ?? 0.4;
      const pr = this.prog.use();
      gl.uniformMatrix4fv(pr.u('uM'), false, M); gl.uniformMatrix4fv(pr.u('uVP'), false, VP);
      pr.f3('uCam', ...cam).f3('uLight', Math.sin(la) * 0.8 + 0.3, 0.9, 0.6 + Math.cos(la) * 0.3).f3('uTint', g, g, g * 1.04)
        .f3('uRim', 0.9 * warm, 0.25 * warm, 0.15 * warm).f1('uBump', prm.bump ?? 1).f1('uDepth', (prm.depth ?? 1) * 4).f1('uFocus', dist * 0.9)
        .f1('uTime', this.t).f1('uFlash', Math.exp(-(a.kickT ?? 9) / 0.12) * (prm.kick ?? 0.4)).f1('uBright', (prm.bright ?? 1.1) * (1 + (a.level || 0) * 0.2 * react));
      gl.bindVertexArray(this.vao); gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_INT, 0); gl.bindVertexArray(null);
      gl.disable(gl.DEPTH_TEST);
    }
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, null);
  }
  dispose() {
    const gl = this.gl;
    this.prog.dispose();
    for (const b of [this.bp, this.bn, this.bi]) if (b) gl.deleteBuffer(b);
    if (this.vao) gl.deleteVertexArray(this.vao);
    if (this.db) gl.deleteRenderbuffer(this.db);
  }
}

export const SKULL_MACRO_GENERATOR = {
  id: 'v_skullmacro', name: 'Skull Macro (close-up camera over a 3D skull)', particles: true,
  create: (gl) => new SkullMacro(gl),
  params: [
    OPT('model', 'Model', MODEL_NAMES, SKULL), P('dist', 'Camera distance', 0.2, 2.5, 0.75), P('fov', 'Lens angle (°)', 20, 90, 50),
    P('every', 'Move to a new spot every N beats', 1, 64, 16, { int: true }), P('glide', 'Glide time (s)', 0.2, 8, 2.5), P('drift', 'Camera drift', 0, 2, 1),
    P('bump', 'Bone texture', 0, 3, 0.6), P('depth', 'Depth darkening', 0, 3, 1), P('tone', 'Bone brightness', 0.2, 1.5, 0.85), P('warm', 'Red rim', 0, 2, 0.4),
    P('lightMove', 'Light movement', 0, 2, 1), P('kick', 'Flash on kick', 0, 2, 0.4), P('react', 'Music reaction', 0, 2, 1),
    P('speed', 'Speed', 0, 3, 1), P('bright', 'Brightness', 0.3, 3, 1.1),
  ],
};
