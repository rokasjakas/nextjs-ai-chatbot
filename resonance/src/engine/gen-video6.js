// Video generators, batch 6: glowing glass capsules stacked into an oval; molten two-colour glitch with changing scenes; neon droplets.
import { SND, VLIB } from './gen-video.js';
const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0, sec) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]), ...(typeof sec === 'string' ? { sec } : sec || {}) });

export const VIDEO_GENERATORS_6 = [
  {
    id: 'v_capsules', name: 'Neon Capsules (glowing glass tubes)',
    params: [
      P('count', 'Capsules', 5, 100, 70, { int: true }), P('width', 'Capsule width', 0.02, 0.4, 0.115), P('len', 'Capsule length', 0, 2, 0.75),
      OPT('shape', 'Shape of the group', ['Oval', 'Circle', 'Full picture', 'Column', 'Ring'], 0), P('gw', 'Group width', 0.1, 2, 0.95), P('gh', 'Group height', 0.1, 2, 0.95), P('tilt', 'Turn', -1, 1, 0),
      P('speed', 'Speed', 0, 4, 1), OPT('step', 'New places', ['Smoothly, one by one', 'In steps on the beat'], 0),
      P('edge', 'Edge light', 0, 3, 1), P('fill', 'Inner glow', 0, 3, 1), P('glow', 'Outer glow', 0, 3, 1), P('hot', 'Bright ones', 0, 1, 0.13), P('bright', 'Brightness', 0, 3, 1),
      P('hue1', 'Main hue', 0, 1, 0.745), P('hue2', 'Accent hue', 0, 1, 0.94), P('hue3', 'Second hue', 0, 1, 0.6),
      OPT('change', 'Change to the second hue', ['Never', 'Every 4 beats', 'Every 8 beats', 'Every 16 beats', 'After a drop', 'Always'], 2),
      OPT('band', 'Reacts to', SND, 5, { sec: 'Sound' }), P('react', 'Light up with the sound', 0, 2, 1, { sec: 'Sound' }), P('spec', 'Each follows its own frequency', 0, 2, 0.7, { sec: 'Sound' }), P('stretch', 'Stretch with the bass', 0, 2, 0.4, { sec: 'Sound' }),
    ],
    frag: VLIB + `
void main(){
  vec2 p = rot(uP[6]*PI)*centered(); float ph = uTime*uP[7]*0.32, asp = uRes.x/uRes.y, R0 = uP[1], px = PX();
  int shp = int(uP[3] + 0.5), chg = int(uP[17] + 0.5); float snd = bandSel(uP[18])*uP[19];
  vec2 G = shp == 0 ? vec2(0.56, 1.0) : shp == 2 ? vec2(asp, 1.0) : shp == 3 ? vec2(0.3, 1.0) : vec2(0.92);
  G *= vec2(uP[4], uP[5])/0.95;
  // which colour set: a quick change that starts at one end of the picture
  float per = chg == 1 ? 4.0 : chg == 3 ? 16.0 : 8.0, second = 0.0;
  if(chg == 5) second = 1.0;
  else if(chg == 4) second = smoothstep(0.05, 0.4, uDrop);
  else if(chg > 0){ float b = uBeats/per, k = floor(b), f = fract(b)*per; float now = step(1.5, mod(k, 3.0)), was = step(1.5, mod(k + 2.0, 3.0)); second = mix(was, now, smoothstep(0.0, 0.5, f - (p.y*0.5 + 0.5)*0.35)); }
  vec3 sum = vec3(0); int N = int(uP[0] + 0.5);
  for(int i = 0; i < 100; i++){
    if(i >= N) break;
    float id = float(i), T = 0.55 + hash1(id*1.7 + 0.3)*0.9, t = uP[8] > 0.5 ? uBeats*0.25*max(uP[7], 0.0)*T + hash1(id*3.1) : ph*T + hash1(id*3.1)*7.0;
    float k = floor(t), f = t - k; if(uP[8] > 0.5) f = min(f, 0.999);
    vec4 h = vec4(hash1(id*7.13 + k*3.77), hash1(id*2.91 + k*5.13 + 0.7), hash1(id*5.37 + k*1.91 + 0.2), hash1(id*9.71 + k*2.33 + 0.5));
    float x = (h.x*2.0 - 1.0)*G.x, r = R0*(0.72 + 0.4*hash1(id*4.4));
    float dx = p.x - x; if(abs(dx) > r + 0.16) continue;                                 // far to the side: nothing to add
    float H = shp >= 2 && shp != 4 ? G.y : G.y*sqrt(max(1.0 - (x/G.x)*(x/G.x), 0.0));
    float cy = (h.y*2.0 - 1.0)*H*0.86; if(shp == 4){ float a = h.x*TAU; x = cos(a)*G.x*0.75; cy = sin(a)*G.y*0.75; dx = p.x - x; if(abs(dx) > r + 0.16) continue; }
    // one end runs ahead, the other one follows, then it closes into a ball and fades
    float L = uP[2]*(0.1 + 0.95*h.z*h.z + 0.25*h.z)*(1.0 + uBass*uP[21]*0.6), a = 1.0 - pow(1.0 - smoothstep(0.0, 0.5, f), 2.0), b = smoothstep(0.5, 1.0, f); b *= b;
    float dir = h.w < 0.5 ? 1.0 : -1.0, y0 = cy + dir*L*(b - 0.5), y1 = cy + dir*L*(a - 0.5);
    float lo = min(y0, y1), hi = max(y0, y1), dy = p.y - clamp(p.y, lo, hi);
    if(abs(dy) > r + 0.16) continue;
    float d = length(vec2(dx, dy)) - r, life = smoothstep(0.0, 0.16, f)*smoothstep(1.0, 0.8, f);
    // light comes from one side and one end of the glass, so the far edge almost disappears
    float an = h.w*TAU*3.0 + uTime*uP[7]*0.25; vec2 nrm = vec2(dx, dy)/max(d + r, 1e-3), ld = vec2(cos(an), sin(an));
    float along = (p.y - (lo + hi)*0.5)/((hi - lo)*0.5 + r);
    float lit = 0.1 + 0.9*pow(clamp(0.5 + 0.38*dot(nrm, ld)*min(1.0, (d + r)/r*1.4) + 0.42*along*sign(ld.y), 0.0, 1.0), 2.2);
    float in_ = smoothstep(px, -px, d), dep = clamp(-d/r, 0.0, 1.0);
    float rim = exp(-abs(d)/(px*0.9 + 0.0012)), body = in_*(0.95*exp(-dep*4.0) + 0.42*exp(-dep*1.3)), out_ = (1.0 - in_)*exp(-max(d, 0.0)*34.0)*0.3*smoothstep(0.16, 0.06, d);
    float sel = hash1(id*6.6 + k*4.1 + 0.9), hot = step(sel, uP[12]), acc = max(hot, step(0.75, sel)*0.4);
    float g = (0.3 + 0.32*hash1(id*8.8 + k) + hot*1.1)*(1.0 + (h.w > 0.4 ? 1.6 : 0.6)*snd) + spec(0.02 + 0.6*hash1(id*12.7))*uP[20]*1.1;
    float hue = mix(uP[14] + (h.z - 0.5)*0.11, uP[15], acc*0.9*(1.0 - second)); if(second > 0.0) hue = mix(hue, uP[16] + (h.z - 0.5)*0.07 - hot*0.05, second);
    vec3 c = hsvk(fract(hue), 0.9, 1.0, mix(mix(uCK[14], uCK[15], acc*0.9*(1.0 - second)), uCK[16], second)); float I = lit*life*g;
    sum += (c*(body*uP[10]*1.25 + out_*uP[11]) + (c*0.75 + 0.25)*rim*uP[9]*0.6)*I;
  }
  if(shp != 2){ float e = shp == 3 ? abs(p.y)/G.y : length(p/G); sum *= mix(0.12, 1.0, smoothstep(1.08, 0.62, e)); }
  sum *= uP[13]*1.15; float m = max(sum.r, max(sum.g, sum.b));
  sum *= (1.0 - exp(-m*1.25))/max(m, 1e-4); sum += vec3(0.75, 0.7, 0.8)*smoothstep(1.2, 3.6, m)*0.8;      // the hue stays, only the hottest spots go white
  sum += (hash(gl_FragCoord.xy + fract(uTime)) - 0.5)/255.0;
  fragColor = vec4(clamp(sum, 0.0, 1.0), 1.0); }`,
  },
  {
    id: 'v_moltenglitch', name: 'Molten Glitch (liquid, bars, waves)',
    params: [
      OPT('scene', 'Scene', ['Changes by itself', 'Molten liquid', 'Mirrored liquid', 'Vertical bars', 'Horizontal bars', 'Waves', 'Scan line'], 0),
      OPT('when', 'Next scene', ['Every beat', 'Every 2 beats', 'Every 4 beats', 'Every 8 beats', 'On every kick'], 2), P('split', 'Two scenes side by side', 0, 1, 0.35),
      P('speed', 'Speed', 0, 4, 1), P('scale', 'Size of the shapes', 0.3, 4, 1), P('fill', 'Amount of liquid', 0, 1, 0.45), P('lines', 'Contour lines', 0, 2, 1), P('lw', 'Line width', 0.3, 4, 1), P('rim', 'Light rim', 0, 2, 1),
      P('bars', 'Number of bars', 4, 120, 44, { int: true }),
      P('glitch', 'Glitch rows', 0, 1, 0.45), P('gsize', 'Glitch jump', 0, 1, 0.35), P('rate', 'Glitch speed (per beat)', 0.5, 16, 4), P('scr', 'White scratches', 0, 2, 0.6),
      P('hue1', 'Main hue', 0, 1, 0.045), P('hue2', 'Rim hue', 0, 1, 0.075), P('sat', 'Colour amount', 0, 1, 0.9), P('bright', 'Brightness', 0, 2, 1),
      OPT('band', 'Reacts to', SND, 5, { sec: 'Sound' }), P('react', 'Liquid swells with the sound', 0, 2, 0.8, { sec: 'Sound' }), P('greact', 'Glitch with the sound', 0, 2, 0.8, { sec: 'Sound' }), P('dark', 'Short blackouts', 0, 1, 0.12, { sec: 'Sound' }),
    ],
    frag: VLIB + `
vec3 C1, C2; float SN, TK;
float warp(vec2 p, float t){ vec2 w = vec2(noise(p*1.3 + vec2(0, t*0.3)), noise(p*1.3 + vec2(7.1, -t*0.25))) - 0.5; p += w*1.1; w = vec2(noise(p*3.1 + t*0.2), noise(p*3.1 + 4.7)) - 0.5; return fbm(p*0.9 + w*0.35 + vec2(t*0.06, 11.0)); }
float iso(float v, float n, float w){ float f = v*n, d = abs(fract(f) - 0.5), g = min(fwidth(f), 0.5) + 1e-4; return smoothstep(w + 0.7, max(w - 0.7, 0.0), d/g)*smoothstep(0.5, 0.2, g); }
vec3 molten(vec2 p, float t, float seed){
  p = p/uP[4] + seed*13.7; float big = warp(p*0.8, t), fine = noise(p*5.0 + big*5.0 + t*0.25)*0.6 + noise(p*10.0 - t*0.2)*0.4;
  float th = mix(0.72, 0.24, uP[5]) - 0.1*SN*uP[19], v = big - th + (fine - 0.5)*0.05, w = uP[7]*uRes.y/1080.0*0.9;
  float inn = smoothstep(-0.004, 0.012, v), rim = exp(-abs(v - 0.01)*34.0)*uP[8];
  vec3 a = C1*(1.0 - 0.75*iso(fine, 5.0, w)*step(0.42, noise(p*3.0 + 9.0))*min(uP[6], 1.0));                    // full of colour with thin dark creases
  a += (C2 - a)*smoothstep(0.62, 0.72, noise(p*4.0 + 31.0 + t*0.1))*0.55*uP[8];
  a = mix(a, C2, clamp(rim*0.95, 0.0, 1.0)); a *= 1.0 - 0.55*smoothstep(0.022, 0.0, abs(v - 0.055))*step(0.5, noise(p*4.0));
  float br = noise(p*3.3 + 20.0), k = iso(fine + big*0.7, 5.5, w)*smoothstep(0.3, 0.6, br);
  vec3 b = mix(C1*0.75, C2, br)*k*uP[6]*0.9 + C1*exp(min(v, 0.0)*60.0)*0.7*uP[8];
  return mix(b, a, inn); }
vec3 vbars(vec2 u, float t, float seed, float row){
  float N = uP[9], jump = (hash(vec2(row, floor(TK*0.5) + seed)) - 0.5)*step(hash(vec2(row + 5.0, floor(TK*0.5))), uP[10]*0.9), x = u.x*N + floor(jump*N*0.5) + floor(t*2.0*hash1(seed))*1.0;
  float id = floor(x), f = fract(x), h = hash(vec2(id, seed + 2.0)), g = floor(id/5.0), dense = hash(vec2(g, seed + 8.0));
  float w = h < 0.32 + dense*0.4 ? 0.35 + 0.65*hash(vec2(id, 4.0)) : 0.0, thin = h > 0.6 ? 1.0 : 0.0;
  float end = hash(vec2(id, seed + 3.0) + floor(t*0.7)*0.0), y = fract(end + t*0.12*(hash(vec2(id, 9.0)) - 0.5)), cut = hash(vec2(id, 6.0)) < 0.4 ? step(u.y, y) : 1.0, aa = fwidth(u.x*N);
  float bar = w*0.0 + smoothstep(w + aa, w, f)*step(0.01, w)*cut; vec3 c = mix(C2, C1*0.72, smoothstep(0.0, 0.75, f/max(w, 0.01)));
  c *= 1.0 - 0.55*step(0.985, fract(u.y*9.0 + h*7.0))*step(f, w*0.7) - 0.6*smoothstep(aa, 0.0, abs(f - w*0.62));
  return c*bar + mix(C1, vec3(0.7), 0.35)*0.75*thin*smoothstep(aa*1.4, 0.0, abs(f - 0.5)); }
vec3 hbars(vec2 u, float t, float seed){
  float y = u.y*uP[9]*0.8, id = floor(y), f = fract(y), h = hash(vec2(id, seed + 1.0)); if(h > 0.68) return C1*0.5*step(h, 0.85)*smoothstep(fwidth(y)*1.5, 0.0, abs(f - 0.5));
  float n = noise(vec2(u.x*2.2 + t*(h - 0.3)*3.0, id*3.7 + seed)), soft = 0.03 + 0.14*hash(vec2(id, 5.0)); float a = hash(vec2(id, 7.0)) < 0.35 ? 1.0 : smoothstep(0.42 - soft, 0.42 + soft, n);
  vec3 c = mix(C1*0.72, C1, hash(vec2(id, 11.0))); c = mix(c, C2, 0.35*step(0.86, h/0.68)); return c*a*(1.0 - 0.5*smoothstep(fwidth(y)*1.5, 0.0, abs(f - 0.93))); }
vec3 waves(vec2 u, float t, float seed){
  float asp = uRes.x/uRes.y, col = floor(u.x*asp*7.0 + 0.5), sh = (hash(vec2(col, floor(TK*0.25) + seed)) - 0.5)*step(hash(vec2(col, floor(TK*0.25) + 3.0)), uP[10])*uP[11];
  float y = u.y*uP[9]*0.3/uP[4] + sin(u.x*asp*5.0/uP[4] + t*1.2)*(0.9 + 0.8*SN*uP[19]) + sin(u.x*asp*2.1 - t*0.7)*0.4 + sh*1.6 - t*0.5, f = fract(y), aa = fwidth(u.y*uP[9]*0.3/uP[4])*1.5;
  float b = smoothstep(0.5 + aa, 0.5, f)*smoothstep(0.0, aa, f); return mix(C1, C2, uP[8]*smoothstep(0.16, 0.0, f)*0.9)*(1.0 - 0.3*smoothstep(0.3, 0.5, f))*b; }
void main(){
  C1 = hsv(uP[14], uP[16], 0.97); C2 = hsv(uP[15], uP[16]*0.78, 1.0); SN = bandSel(uP[18]); TK = floor(uBeats*uP[12]);
  float t = uTime*uP[3]*0.7, asp = uRes.x/uRes.y; vec2 u = vUv;
  int wh = int(uP[1] + 0.5); float per = wh == 0 ? 1.0 : wh == 1 ? 2.0 : wh == 2 ? 4.0 : 8.0, n = wh == 4 ? uKickN : floor(uBeats/per);
  float age = wh == 4 ? uKick*2.0 : fract(uBeats/per)*per;                                                            // beats since the scene came
  // sometimes one part of the picture shows the next scene already; its edge is torn like the rows
  float row = floor(u.y*(18.0 + 22.0*hash1(n))), sp = hash1(n*3.7 + 1.0);
  float gl0 = uP[10]*(0.55 + SN*uP[20]*0.7), on = step(hash(vec2(row, TK)), gl0*step(0.35, noise(vec2(row*0.23, TK*0.37 + 4.0)) + SN*0.3));
  float shift = (hash(vec2(row, TK + 7.0)) - 0.5)*uP[11]*on;
  if(sp < uP[2]){ float ed = 0.25 + 0.5*hash1(n*5.1) + shift*0.5; if((hash1(n*2.3) < 0.5 ? u.x : 1.0 - u.x) > ed) n += 41.0; }
  int sc = int(uP[0] + 0.5);
  if(sc == 0){ float h = hash1(n*1.93 + 0.37); sc = h < 0.34 ? 1 : h < 0.5 ? 2 : h < 0.68 ? 3 : h < 0.82 ? 4 : h < 0.95 ? 5 : 6; }
  vec2 q = u; if(sc != 3 && sc != 5) q.x += shift; vec2 p = vec2((q.x - 0.5)*asp, q.y - 0.5)*2.0; vec3 c = vec3(0);
  if(sc == 1) c = molten(p, t, hash1(n)); else if(sc == 2){ p.x = abs(p.x); c = molten(p, t, hash1(n + 0.5)); }
  else if(sc == 3) c = vbars(q, t, floor(hash1(n)*50.0), row); else if(sc == 4) c = hbars(q, t, floor(hash1(n)*50.0)); else if(sc == 5) c = waves(q, t, floor(hash1(n)*50.0));
  else { float y = 0.15 + 0.7*abs(fract(uBeats*0.125 + hash1(n))*2.0 - 1.0), d = abs(u.y - y), ds = step(hash(vec2(floor(u.x*26.0), floor(TK))), 0.55); c = C2*step(d, 0.003)*ds + C1*exp(-d*70.0)*0.25*ds; c += molten(p, t, 0.3)*smoothstep(0.0, 0.02, u.y - y)*0.3; }
  // scratches: hair-thin grey lines, upright or lying
  float up = step(0.5, hash1(floor(TK*0.25) + 0.2)); vec2 s = up > 0.5 ? u*vec2(asp, 1.0) : u.yx; float X = s.x*150.0, ci = floor(X), patch_ = smoothstep(0.52, 0.7, noise(vec2(s.x*3.0 + floor(TK*0.25)*3.3, s.y*2.5)));
  float seg = step(0.5, noise(vec2(ci*7.7, s.y*9.0 + floor(TK*0.5)*5.0))); c += vec3(0.55)*step(0.72, hash(vec2(ci, floor(TK*0.25))))*smoothstep(150.0*PX()*0.6, 0.0, abs(fract(X) - 0.5))*patch_*seg*uP[13]*(0.6 + SN*uP[20]);
  c += c*0.35*exp(-age*7.0);                                                                                          // a new scene comes in a little brighter
  if(hash1(floor(uBeats*4.0)*1.3 + 0.1) < uP[21]*0.35) c *= 0.06;
  fragColor = vec4(clamp(c*uP[17], 0.0, 1.0), 1.0); }`,
  },
  {
    id: 'v_droplets', name: 'Neon Droplets (rings that change colour)',
    params: [
      P('count', 'Droplets', 5, 90, 58, { int: true }), P('size', 'Droplet size', 0.3, 3, 1), P('vary', 'Different sizes', 0, 1, 0.6),
      OPT('place', 'Where they gather', ['Left side and bottom', 'Everywhere', 'Rain down the glass', 'Circle', 'Row: bass left, highs right'], 0),
      P('speed', 'Speed', 0, 4, 1), P('merge', 'Melt together', 0, 1, 0.5), P('wob', 'Uneven shape', 0, 2, 1),
      P('stretch', 'Stretch towards the sides', 0, 3, 1), P('beams', 'Light beams at the sides', 0, 2, 1), P('dust', 'Small sparks', 0, 2, 0.4),
      OPT('cyc', 'Colours go round', ['By time (speed below)', 'Every 4 beats', 'Every 8 beats', 'Every 16 beats', 'A step on every kick', 'Stay on one colour'], 2), P('cspeed', 'Colour speed', 0, 4, 1), P('phase', 'Colour (start)', 0, 1, 0), P('mix', 'Droplets differ in colour', 0, 1, 0.3),
      P('open', 'Open into rings', 0, 2, 1), P('line', 'Ring thickness', 0.2, 3, 1), P('glow', 'Glow', 0, 3, 1), P('sat', 'Colour amount', 0, 1, 0.92), P('bright', 'Brightness', 0, 2, 1),
      OPT('band', 'Reacts to', SND, 5, { sec: 'Sound' }), P('react', 'Droplets swell with the sound', 0, 2, 0.7, { sec: 'Sound' }), P('spec', 'Each follows its own frequency', 0, 2, 0.8, { sec: 'Sound' }), P('breact', 'Beams with the sound', 0, 2, 1, { sec: 'Sound' }),
    ],
    frag: VLIB + `
void main(){
  vec2 p = centered(); float asp = uRes.x/uRes.y, px = PX(), t = uTime*uP[4], snd = bandSel(uP[19]);
  int place = int(uP[3] + 0.5), cyc = int(uP[10] + 0.5);
  float ph = cyc == 0 ? uTime*0.28*uP[11] : cyc == 1 ? uBeats/4.0 : cyc == 2 ? uBeats/8.0 : cyc == 3 ? uBeats/16.0 : cyc == 4 ? (uKickN - uKick)*0.13 : 0.0; ph += uP[12];
  // droplets are never quite round
  vec2 q = p + (vec2(noise(p*8.0 + vec2(0, t*0.3)), noise(p*8.0 + vec2(9.0, -t*0.3))) - 0.5)*0.03*uP[6] + (vec2(noise(p*17.0 + 3.0), noise(p*17.0 + 21.0)) - 0.5)*0.012*uP[6];
  float F = 0.0, G = 0.0, H = 0.0, W = 1e-4, halo = 0.0, B = 0.0; int N = int(uP[0] + 0.5);
  for(int i = 0; i < 90; i++){
    if(i >= N) break;
    float id = float(i), T = 0.10 + 0.13*hash1(id*1.7 + 0.3), a = t*T + hash1(id*3.1)*9.0, k = floor(a), f = a - k;
    vec4 h = vec4(hash1(id*7.13 + k*3.77), hash1(id*2.91 + k*5.13 + 0.7), hash1(id*5.37 + k*1.91 + 0.2), hash1(id*9.71 + k*2.33 + 0.5));
    vec2 c; float grp = hash1(id*6.6 + 0.9), sz = 1.0;
    if(place == 0){
      if(grp < 0.34){ c = vec2(-0.78 + 0.2*h.x*h.x, h.y*1.5 - 0.85); sz = 1.35; }                         // the column on the left
      else if(grp < 0.62){ c = vec2(-0.8 + 1.45*h.x*h.x, -0.62 - 0.17*h.y); sz = 1.35 - 0.4*h.x; }        // the row at the bottom
      else { c = vec2(h.x*1.35 - 0.62, h.y*1.45 - 0.72); c.y = mix(c.y, -0.7, 0.55*clamp(c.x + 0.2, 0.0, 1.0)); sz = 0.8; }
      c.x *= asp; c += vec2(0.07*(h.z - 0.5), 0.16*(h.w - 0.5))*(f - 0.5)*2.0;
    }
    else if(place == 1) c = vec2((h.x*2.0 - 1.0)*asp*0.95, h.y*1.9 - 0.95) + (vec2(h.z, h.w) - 0.5)*0.4*(f - 0.5);
    else if(place == 2){ float fall = f*f*(3.0 - 2.0*f); c = vec2((h.x*2.0 - 1.0)*asp*0.95 + sin(f*9.0 + h.w*6.0)*0.015, 1.05 - 2.2*(0.35*h.y + 0.75*fall)); }
    else if(place == 3){ float an = h.x*TAU + (f - 0.5)*0.6; c = vec2(cos(an), sin(an))*(0.62 + 0.16*(h.y - 0.5)); }
    else { float u = (id + 0.5)/float(N); c = vec2((u*2.0 - 1.0)*asp*0.92, -0.75 + spec(u*0.75)*1.4 + (h.y - 0.5)*0.12); sz = 1.3; }
    float life = smoothstep(0.0, 0.22, f)*smoothstep(1.0, 0.8, f), big = mix(0.6, 0.18 + 1.25*h.z*h.z*h.z + 0.35*h.z, uP[2]);
    float r = 0.056*uP[1]*sz*big*(1.0 + snd*uP[20]*0.45*(0.4 + h.w))*(1.0 + spec(0.02 + 0.6*grp)*uP[21]*0.7);
    vec2 d = q - c; float side = smoothstep(0.35, 0.95, abs(c.x)/asp); if(dot(d, d) > 0.35) continue;
    d.x /= 1.0 + side*uP[7]*0.8*step(d.x*c.x, 0.0) + side*uP[7]*0.35;
    float an = (h.w - 0.5)*1.6*(1.0 - side); d = rot(an)*d; d.x *= 0.72 + 0.5*h.y;                              // slightly oval, each its own way
    float s = 1.0/max(r, 1e-3), e = dot(d, d)*s*s, amp = life*(0.72 + 0.75*smoothstep(0.15, 0.9, big*sz));
    float g = amp*exp(-e*mix(2.3, 1.2, uP[5])); vec2 o = d - vec2(cos(h.w*TAU), sin(h.w*TAU))*r*0.32*h.x; float gi = amp*exp(-dot(o, o)*s*s*mix(2.3, 1.2, uP[5]));
    F += g; G += gi; W += g; H += g*(h.y - 0.5); halo += life*exp(-sqrt(e)*1.7)*min(1.0, r*16.0);
  }
  // beams: a droplet at the side, pulled out to the edge of the picture
  for(int i = 0; i < 7; i++){
    float id = float(i) + 50.0, a = t*(0.35 + 0.3*hash1(id)) + hash1(id*2.2)*5.0, k = floor(a), f = a - k; vec4 h = vec4(hash1(id*3.3 + k*1.7), hash1(id*5.9 + k*2.9), hash1(id*8.1 + k*4.3), hash1(id*1.3 + k*6.1));
    if(h.x > 0.5*uP[8]*(0.75 + snd*uP[22]*0.9)) continue;
    float sg = h.y < 0.4 ? -1.0 : 1.0, y = place == 0 ? -0.72 + 1.0*h.z*h.z*1.1 : h.z*1.7 - 0.85, x0 = asp*(0.68 + 0.2*h.w), r = mix(0.007, 0.045, h.w*h.w)*uP[1];
    float grow = smoothstep(0.0, 0.1, f), life = smoothstep(1.0, 0.65, f)*grow, xs = p.x*sg; vec2 d = vec2(min(xs - mix(asp, x0, grow), 0.0), mix(p.y, q.y, 0.12) - y); float e = dot(d, d)/(r*r), g = 1.35*life*exp(-e);
    F += g; G += 1.35*life*exp(-dot(d + vec2(0, r*0.25), d + vec2(0, r*0.25))/(r*r)); W += g; H += g*(h.w - 0.5); halo += life*exp(-abs(d.y)/r*0.9 + min(d.x, 0.0)/r)*0.8; B += g;
  }
  H = H/W*uP[13]*0.35; float c = fract(ph + H), w = max(fwidth(F), 1e-4);
  // the round of colours: blue and full, green and open, yellow and red thin rings, back to blue
  float open = smoothstep(0.16, 0.42, c)*smoothstep(1.0, 0.86, c), thin = smoothstep(0.35, 0.8, c)*smoothstep(1.0, 0.9, c);
  float soft = mix(0.22, 0.03, smoothstep(0.05, 0.4, c)*smoothstep(1.0, 0.88, c)), out_ = smoothstep(0.42 - soft, 0.42 + soft + w, F);
  float th = mix(1.75, mix(0.86, 0.6, thin), open*min(uP[14], 1.0)) - max(uP[14] - 1.0, 0.0)*0.12; th = 0.42 + (th - 0.42)*mix(1.0, uP[15], open);
  float hole = smoothstep(th - 0.02, th + 0.05 + w, G)*open*min(uP[14]*1.5, 1.0), body = out_*(1.0 - hole);
  float ring2 = smoothstep(0.10 + w, 0.0, abs(G - th - 0.38))*thin*hole*0.55;                                     // thin rings show a second one inside
  float hue = 0.69 - c - 0.17*smoothstep(0.5, 1.35, F)*(1.0 - open*0.6);
  vec3 col = hsv(fract(hue), uP[17], 1.0), deep = hsv(fract(0.69 - c - 0.07), uP[17], 1.0), sum;
  float shade = 0.5 + 0.45*smoothstep(0.42, 0.95, F); sum = col*body*shade + deep*ring2 + mix(col, vec3(1), 0.55)*body*smoothstep(0.95, 1.7, F)*0.45;
  sum += deep*min(halo, 1.6)*0.16*uP[16]*(1.0 - 0.5*body) + deep*exp(-abs(F - 0.42)*9.0)*step(0.02, F)*0.16*uP[16];
  // small sparks: short dashes that blink for a moment
  vec2 cell = floor(vec2(p.x, p.y)*vec2(16.0, 26.0)), fr = fract(vec2(p.x, p.y)*vec2(16.0, 26.0)); float tk = floor(t*4.0 + hash(cell)*4.0), hh = hash(cell + tk*1.37);
  if(hh < 0.022*uP[9]){ vec2 at = vec2(0.3 + 0.4*hash(cell + 3.0), 0.3 + 0.4*hash(cell + 5.0)), d = abs(fr - at)/vec2(16.0, 26.0); sum += hsv(fract(deep.r*0.3 + hash(cell + 8.0)*0.25 + 0.2), 0.7, 0.55)*smoothstep(px*1.5, 0.0, d.y - 0.0012)*smoothstep(px*1.5, 0.0, d.x - 0.003 - 0.009*hash(cell + 6.0)); }
  sum *= uP[18]*(1.0 + snd*0.25); sum += (hash(gl_FragCoord.xy + fract(uTime)) - 0.5)/255.0;
  fragColor = vec4(clamp(sum, 0.0, 1.0), 1.0); }`,
  },
];
