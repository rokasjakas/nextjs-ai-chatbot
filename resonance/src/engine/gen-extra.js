// Generators added in 0.4: lightning, iridescent gradient, neon fur, chrome crown, chrome liquid, liquid rings, HUD.
// Same contract as generators.js: PRELUDE + frag, params -> uP[0..7].
// Extra audio uniforms: uKick (s since beat), uKickN (beat counter), uBeats (tempo clock), uEnergy, uTone, uDrop.
import { HUMAN_GLSL, poseTable } from './human-shape.js';
const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]) });

// shared GLSL helpers for the generators below (prepended to each frag)
const LIB = `
float n1(float x){ float i = floor(x); return mix(hash1(i), hash1(i+1.0), fract(x)); }          // linear 1D noise = jagged polyline
float s1(float x){ float i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f); return mix(hash1(i), hash1(i+1.0), f); }
vec4 onBlack(vec3 c){ c = max(c, 0.0); float a = clamp(max(c.r, max(c.g, c.b))*1.5, 0.0, 1.0); return vec4(min(c, vec3(1.0)), a); }   // premultiplied-style: dark = transparent
vec3 rgb2hsv(vec3 c){ vec4 K=vec4(0.,-1./3.,2./3.,-1.); vec4 p=mix(vec4(c.bg,K.wz),vec4(c.gb,K.xy),step(c.b,c.g));
  vec4 q=mix(vec4(p.xyw,c.r),vec4(c.r,p.yzx),step(p.x,c.r)); float d=q.x-min(q.w,q.y); float e=1e-10;
  return vec3(abs(q.z+(q.w-q.y)/(6.*d+e)),d/(q.x+e),q.x); }
vec3 hueShift(vec3 c, float h){ vec3 v = rgb2hsv(c); return hsv(fract(v.x+h), v.y, v.z); }
float noise3(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  float n = i.x + i.y*57.0 + i.z*113.0;
  return mix(mix(mix(hash1(n),hash1(n+1.0),f.x), mix(hash1(n+57.0),hash1(n+58.0),f.x),f.y),
             mix(mix(hash1(n+113.0),hash1(n+114.0),f.x), mix(hash1(n+170.0),hash1(n+171.0),f.x),f.y), f.z); }
// zebra / studio environment for chrome: soft stripes + top light
vec3 envStripes(vec3 r, float freq, vec3 tint){
  float s = 0.5+0.5*sin(r.y*freq + r.x*freq*0.35 + 2.0*sin(r.z*3.0));
  s = smoothstep(0.35, 0.65, s);
  float top = smoothstep(0.2, 1.0, r.y);
  return mix(vec3(0.02), mix(vec3(0.85), tint, 0.25), s) + top*0.35; }
`;

export const EXTRA_GENERATORS = [
  // ------------------------------------------------------------------ Lightning
  {
    id: 'lightning', name: 'Lightning', onBlack: true,
    params: [
      P('bolts', 'Bolts', 1, 3, 1, { int: true }), P('branches', 'Branches', 0, 12, 8, { int: true }),
      P('growth', 'Growth (s)', 0.02, 1, 0.25), P('decay', 'Flash decay (s)', 0.05, 1.5, 0.35),
      P('dissolve', 'Dissolve / smoke', 0, 1, 0.6), P('glow', 'Glow', 0, 3, 1.2),
      P('hue', 'Hue', 0, 1, 0.62), P('tone', 'Hue by highs', 0, 1, 0.7),
      P('hold', 'Flash hold (s)', 0, 0.5, 0.12), P('strobe', 'Restrike strobe', 0, 1, 0.6),
      P('strands', 'Extra strands', 0, 6, 3, { int: true }), P('sky', 'Sky flash', 0, 1, 0.5),
      P('hue2', 'Second hue', 0, 1, 0.22), P('alt', 'Second hue chance', 0, 1, 0.35),
    ],
    frag: LIB + `
// x of the trunk of bolt b at height y (jagged, midpoint-displacement look)
float trunkX(float y, float sd, float x0){
  float x = x0, a = 0.32, f = 1.3;
  for(int k=0;k<6;k++){ x += (n1(y*f + sd*float(k+1)*7.13) - 0.5)*2.0*a; a *= 0.5; f *= 2.1; }
  return x; }
// distance to the trunk, corrected for slope
float trunkD(vec2 p, float sd, float x0){
  float e = 0.004; float x = trunkX(p.y, sd, x0);
  float sl = (trunkX(p.y+e, sd, x0) - trunkX(p.y-e, sd, x0))/(2.0*e);
  return abs(p.x - x)/sqrt(1.0 + sl*sl); }
// branch i of bolt (seed sd): starts on the trunk at height y0, heads sideways and down
vec3 branchD(vec2 p, float sd, float x0, float i, float grow, out float u){
  float h = hash1(sd*3.7 + i*17.31);
  float y0 = 0.85 - h*1.5;                     // start height
  float L = 0.25 + 0.6*hash1(sd + i*5.1);      // length (in y)
  float dir = hash1(sd*1.3 + i*2.9) < 0.5 ? -1.0 : 1.0;
  float spread = (0.35 + 0.9*hash1(sd*2.1 + i*9.7))*dir;
  u = (y0 - p.y)/L;
  if(u < 0.0 || u > 1.0) return vec3(9.0, 0.0, 0.0);
  float sx = trunkX(y0, sd, x0);
  float x = sx + spread*L*u;
  float a = 0.09, f = 4.0;
  for(int k=0;k<4;k++){ x += (n1(p.y*f + sd*3.1 + i*11.0 + float(k)*5.0) - 0.5)*2.0*a*u; a *= 0.5; f *= 2.2; }
  float d = abs(p.x - x)/sqrt(1.0 + spread*spread);
  float visible = step(u, grow*(1.0 + 0.6*hash1(i)) - i*0.02);
  return vec3(d, visible, 1.0 - u); }
void main(){
  vec2 p = centered();
  float asp = uRes.x/uRes.y;
  float t = uKick;
  int nb = int(uP[0]+0.5), nbr = int(uP[1]+0.5);
  // flash envelope: instant hit on the beat, held at full for a moment, then exponential decay
  float dec = max(uP[3], 0.02);
  float th = max(t - uP[8], 0.0);
  float flash = exp(-th/dec);
  // restrike strobe: during the after-glow the bolt flickers back on, on 16th notes (on ~40% of each step)
  float strobeEnv = exp(-th/(dec*2.2)) * step(uP[8] + 0.02, t);
  float pulse = step(fract(uBeats*4.0), 0.4);
  flash = max(flash, uP[9]*strobeEnv*pulse*(0.75 + 0.25*hash1(floor(uBeats*4.0))));
  float cont = smoothstep(0.55, 0.9, uLevel) * (0.55 + 0.45*hash1(floor(uTime*18.0)));
  flash = max(flash, cont*0.8);
  float slow = max(exp(-t/(dec*3.0)), cont*0.6);
  float grow = clamp(t/max(uP[2],0.01), 0.0, 1.0);
  if(cont > 0.3) grow = 1.0;
  vec3 col = vec3(0.0);
  // each strike picks its colour: main hue, or (by chance) the second hue; bright sound pushes towards yellow-green
  float baseHue = hash1(floor(uKickN)*7.31 + 0.5) < uP[13] ? uP[12] : uP[6];
  float hue = mix(baseHue, 0.24, clamp(uTone*uP[7]*1.3, 0.0, 1.0));
  vec3 tint = hsv(hue, 0.75, 1.0);
  float haze = 0.0, core = 0.0, glow = 0.0, spots = 0.0;
  for(int b=0;b<3;b++){
    if(b >= nb) break;
    float fb = float(b);
    // a restrike reuses the same channel (every other beat a new one), with small variation per beat
    float chan = floor(uKickN*0.5) + fb*31.0;
    float sd = chan*1.731 + hash1(uKickN + fb)*0.15;
    if(b > 0 && hash1(uKickN*3.0 + fb) > 0.65) continue;
    float x0 = (hash1(chan*2.3) - 0.5)*asp*0.9*(fb > 0.0 ? 1.0 : 0.6);
    float bf = b == 0 ? 1.0 : 0.75;
    float d = trunkD(p, sd, x0);
    float along = p.y;
    // dissolve: as the flash fades the line breaks into pieces
    float brk = smoothstep(0.0, 0.25, n1(along*40.0 + sd*9.0) - (1.0-flash)*uP[4]*0.9);
    float w = 0.0022 + 0.0022*flash;
    core += smoothstep(w, 0.0, d) * brk * bf;
    glow += 0.005/(d + 0.01) * brk * bf;
    haze += exp(-d*7.0) * bf;
    spots += smoothstep(0.012, 0.0, d) * step(0.78, n1(along*9.0 + sd*4.0)) * brk;
    // extra strands: thin fibres that run beside the trunk and wander off it (the dense "bundle" look)
    int ns = int(uP[10]+0.5);
    for(int j=0;j<6;j++){
      if(j >= ns) break;
      float fj = float(j);
      float sdj = sd + 13.7*(fj+1.0);
      float off = (hash1(sdj) - 0.5)*0.12;
      float xs = trunkX(p.y, sd, x0) + off + (trunkX(p.y*1.7, sdj, 0.0) - 0.0)*0.18*(0.5 + hash1(sdj*2.0));
      float dj = abs(p.x - xs);
      float bj = smoothstep(0.0, 0.25, n1(p.y*30.0 + sdj) - (1.0-flash)*uP[4]) * step(abs(p.y - (hash1(sdj*3.0)-0.5)), 0.75 + 0.4*hash1(sdj*5.0));
      core += smoothstep(0.0022, 0.0, dj) * bj * 0.7 * bf;
      glow += 0.0025/(dj + 0.006) * bj * bf;
      spots += smoothstep(0.006, 0.0, dj) * step(0.82, n1(p.y*16.0 + sdj)) * bj;
    }
    for(int i=0;i<12;i++){
      if(i >= nbr) break;
      float u;
      vec3 br = branchD(p, sd, x0, float(i), grow, u);
      if(br.x > 0.5) continue;
      float tb = br.z;               // thicker near the trunk
      float bk = smoothstep(0.0, 0.25, n1(p.y*45.0 + float(i)*7.0 + sd) - (1.0-flash)*uP[4]);
      float wb = (0.0012 + 0.0028*tb)*(0.6 + 0.6*flash);
      core += smoothstep(wb, 0.0, br.x) * br.y * bk * 1.2 * bf;
      glow += 0.004*tb/(br.x + 0.006) * br.y * bk * bf;
      haze += exp(-br.x*10.0)*0.4*br.y * bf;
      spots += smoothstep(0.01, 0.0, br.x) * step(0.8, n1(p.y*14.0 + float(i)*3.0 + sd)) * br.y * bk;
    }
  }
  // smoke / plasma haze that lingers and swirls after the strike
  float smoke = haze * fbm(p*4.0 + vec2(0.0, uTime*0.4)) * uP[4] * slow * 0.9;
  col += tint*glow*flash*uP[5]*0.35;
  col += mix(tint, vec3(1.0), 0.45)*core*(0.25 + flash*1.2);
  col += hsv(fract(hue + 0.5 + hash1(floor(p.y*20.0))*0.4), 0.9, 1.0)*spots*(0.3 + flash);   // iridescent fringes
  col += mix(tint, vec3(0.7,0.6,1.0), 0.4)*smoke*0.6;
  // whole sky lifts on a big strike
  col += hsv(hue, 0.85, 0.45)*uP[11]*flash*flash*(1.0 - 0.35*length(p));
  // (background particles are the separate, editable "Spark Dust" generator)
  fragColor = onBlack(col); }`,
  },

  // ----------------------------------------------------------------- Spark Dust
  {
    id: 'sparkdust', name: 'Spark Dust (particles)', onBlack: true,
    params: [
      P('amount', 'Amount', 0, 1, 0.45), P('size', 'Size', 0.2, 3, 1), P('speed', 'Speed', 0, 2, 0.6),
      P('streak', 'Streak / tail', 0, 1, 0.5), P('twinkle', 'Twinkle', 0, 1, 0.5), P('bright', 'Brightness', 0, 3, 1),
      P('hue', 'Hue', 0, 1, 0.2), P('rainbow', 'Colour spread', 0, 1, 0.35), P('sat', 'Saturation', 0, 1, 0.7),
      P('react', 'Audio react', 0, 2, 1), OPT('motion', 'Motion', ['Outward (warp)', 'Inward', 'Rise', 'Fall', 'Drift / float']),
      P('depth', 'Depth layers', 1, 6, 4, { int: true }), P('center', 'Empty centre', 0, 1, 0.15), P('beatflash', 'Flash on beat', 0, 1, 0.4),
    ],
    frag: LIB + `
vec2 hash2(vec2 p){ return vec2(hash(p), hash(p + 17.3)); }
void main(){
  vec2 p = centered();
  int mode = int(uP[10]+0.5); int nl = int(uP[11]+0.5);
  float react = uP[9];
  // time runs faster with the bass / energy
  float T = uTime*uP[2]*(0.35 + react*(0.25*uEnergy + 0.35*uBass));
  float bright = uP[5]*(0.6 + react*0.6*uLevel) * (1.0 + uP[13]*2.0*exp(-uKick*6.0));
  vec3 col = vec3(0.0);
  float r = length(p);
  vec2 radial = r > 1e-4 ? p/r : vec2(0.0, 1.0);
  for(int L=0; L<6; L++){
    if(L >= nl) break;
    float fl = float(L);
    float depth, scale; vec2 q, dir;
    if(mode <= 1){
      // fly-through: every layer moves from far (small, dim) to near (big, bright) and loops
      depth = fract(fl/float(nl) + (mode == 0 ? T*0.25 : -T*0.25));
      scale = mix(26.0, 2.5, depth);
      q = p*scale + vec2(fl*7.13, fl*3.71);
      dir = radial;
    } else {
      depth = (fl + 1.0)/float(nl);
      scale = mix(30.0, 8.0, depth);
      vec2 mv = mode == 2 ? vec2(0.0, -1.0) : (mode == 3 ? vec2(0.0, 1.0) : vec2(sin(T*0.3 + fl), cos(T*0.23 + fl*1.7))*0.7);
      q = p*scale + mv*T*(0.6 + depth)*2.0 + vec2(fl*7.13, fl*3.71);
      dir = normalize(-mv + 1e-4);
    }
    vec2 id = floor(q); vec2 f = fract(q) - 0.5;
    float h = hash(id + fl*31.0);
    if(h > uP[0]) continue;                               // amount: how many cells hold a particle
    vec2 o = (hash2(id + fl*5.0) - 0.5)*0.7;
    vec2 d = f - o;
    // streak: stretch the dot along its direction of travel (longer when fast / close)
    float st = 1.0 + uP[3]*8.0*(mode <= 1 ? depth*min(r*3.0, 1.0) : 0.6)*(0.5 + uP[2]);
    float along = dot(d, dir), perp = dot(d, vec2(-dir.y, dir.x));
    along = along > 0.0 ? along/st : along;               // tail trails behind the head
    float sz = 0.035*uP[1]*(mode <= 1 ? (0.4 + depth) : (0.5 + depth*0.6));
    float dd = length(vec2(along, perp));
    float core = smoothstep(sz, 0.0, dd);
    float halo = sz*sz*0.6/(dd*dd + sz*sz*0.6) * 0.35;
    float tw = mix(1.0, 0.5 + 0.5*sin(uTime*(3.0 + 6.0*hash(id + 3.0)) + h*40.0), uP[4]);
    float fade = mode <= 1 ? smoothstep(0.0, 0.25, depth)*smoothstep(1.0, 0.75, depth) : 1.0;
    float hcol = uP[6] + (hash(id + 9.0) - 0.5)*uP[7];
    vec3 c = hsv(fract(hcol), uP[8], 1.0);
    col += mix(c, vec3(1.0), core*0.5) * (core + halo) * tw * fade;
  }
  col *= bright * smoothstep(uP[12]*0.6, uP[12]*0.6 + 0.25, r);
  fragColor = onBlack(col); }`,
  },

  // ---------------------------------------------------------------- Iridescent
  {
    id: 'iridescent', name: 'Iridescent Glow',
    params: [
      P('blobs', 'Glow sources', 1, 3, 1, { int: true }), P('size', 'Size', 0.2, 2, 0.9), P('rise', 'Rise / move', 0, 2, 0.5),
      P('breathe', 'Breathe', 0, 1, 0.4), P('bands', 'Ripples', 0, 1, 0.25), P('hue', 'Hue shift', 0, 1, 0),
      P('audio', 'Audio', 0, 2, 0.8), OPT('flip', 'Direction', ['From bottom', 'From top', 'Center']),
    ],
    frag: LIB + `
vec3 film(float t){
  // thin-film / holographic ramp: deep violet -> blue -> sky -> pale cyan/white -> lavender -> pink -> orange -> warm white
  t = clamp(t, 0.0, 1.0)*7.0;
  vec3 c[8]; c[0]=vec3(0.03,0.01,0.18); c[1]=vec3(0.13,0.12,0.85); c[2]=vec3(0.25,0.55,1.0); c[3]=vec3(0.72,0.92,1.0);
  c[4]=vec3(0.78,0.72,1.0); c[5]=vec3(1.0,0.45,0.72); c[6]=vec3(1.0,0.58,0.22); c[7]=vec3(1.0,0.95,0.7);
  int i = int(floor(t)); float f = fract(t); f = f*f*(3.0-2.0*f);
  vec3 a = c[0], b = c[0];
  for(int k=0;k<8;k++){ if(k==i) a = c[k]; if(k==min(i+1,7)) b = c[k]; }
  return mix(a, b, f); }
void main(){
  vec2 p = centered();
  float asp = uRes.x/uRes.y;
  int nb = int(uP[0]+0.5); int dir = int(uP[7]+0.5);
  float t = uTime;
  float sz = uP[1]*(1.0 + uP[2]*0.0) * (1.0 + uP[6]*(0.5*uEnergy + 0.2*uBass)) * (1.0 + uP[3]*0.25*sin(t*0.7));
  float base = dir==0 ? -1.0 : (dir==1 ? 1.0 : 0.0);
  float f = 0.0;
  for(int i=0;i<3;i++){
    if(i >= nb) break;
    float fi = float(i);
    vec2 c = vec2(sin(t*0.13*uP[2] + fi*2.1)*0.6*asp*(fi > 0.0 ? 1.0 : 0.35), base*0.75 + sin(t*0.21*uP[2] + fi*1.3)*0.45*uP[2]);
    float r = sz*(fi > 0.0 ? 0.65 : 1.0);
    vec2 d = (p - c)/vec2(1.3, 1.0);
    f += exp(-dot(d,d)/(r*r));
  }
  f = clamp(f, 0.0, 1.4);
  float tt = f*0.95 + uP[4]*0.12*sin(f*14.0 - t*1.5) + 0.04*(fbm(p*2.0 + t*0.1) - 0.5);
  vec3 col = film(tt);
  col = hueShift(col, uP[5]);
  col *= 0.75 + 0.35*uLevel*uP[6];
  fragColor = vec4(col, 1.0); }`,
  },

  // ------------------------------------------------------------------- Neon Fur
  {
    id: 'neonfur', name: 'Neon Fur', onBlack: true,
    params: [
      P('size', 'Size', 0.1, 1.5, 0.55), P('react', 'Grow with music', 0, 2, 1), P('curl', 'Curl', 0, 2, 0.8),
      OPT('mirror', 'Symmetry', ['Free', 'Mirror (aura)']), P('spine', 'Spine glow', 0, 1, 0),
      P('hue', 'Hue', 0, 1, 0.58), P('step', 'Color jump every N beats', 0, 8, 1, { int: true }), P('rainbow', 'Rainbow tips', 0, 1, 0.5),
    ],
    frag: LIB + `
float R0; float CURL; int MIR;
vec2 flow(vec2 q){
  vec2 c = MIR==1 ? vec2(0.0, q.y*0.85) : vec2(0.0);   // aura: strands grow out of a vertical spine
  vec2 d = q - c; float r = length(d) + 1e-3;
  vec2 dir = d/r;
  float a = (fbm(q*1.6 + vec2(uTime*0.15, -uTime*0.1)) - 0.5)*CURL*3.2 + (fbm(q*5.0 - uTime*0.3) - 0.5)*CURL*1.2;
  return rot(a)*dir; }
float body(vec2 q){
  vec2 c = MIR==1 ? vec2(0.0, q.y*0.85) : vec2(0.0);
  vec2 d = q - c;
  float ang = atan(d.y, d.x);
  float lobes = MIR==1 ? 0.75 + 0.5*fbm(vec2(q.y*1.5, uTime*0.2)) : 0.55 + 0.75*fbm(vec2(ang*1.3, uTime*0.25) + 3.0);
  float r = MIR==1 ? abs(d.x)*1.3 + abs(q.y)*0.25 : length(d);
  return smoothstep(R0*lobes, R0*lobes*0.35, r); }
void main(){
  vec2 p = centered();
  MIR = int(uP[3]+0.5);
  if(MIR==1) p.x = abs(p.x);
  CURL = uP[2];
  R0 = uP[0]*(0.35 + uP[1]*(0.25*uEnergy + 0.55*uLevel + 0.25*uBass));
  // line integral convolution of fine noise along the flow -> hair strands
  vec2 q = p; float acc = 0.0, wsum = 0.0, tip = 0.0;
  for(int i=0;i<18;i++){
    float w = 1.0 - float(i)/18.0;
    float m = body(q);
    float hair = smoothstep(0.55, 1.0, noise(q*vec2(140.0) + 3.0));
    acc += hair*m*w; wsum += w;
    tip += m*w;
    q -= flow(q)*0.012;
  }
  float fur = acc/wsum;
  float dens = tip/wsum;
  float m0 = body(p);
  float r = length(p - (MIR==1 ? vec2(0.0, p.y*0.85) : vec2(0.0)));
  // color: jumps to a new hue on the beat grid, rainbow toward the strand tips
  float stepN = uP[6] > 0.5 ? floor(uKickN/uP[6]) : 0.0;
  float hue = uP[5] + stepN*0.618 + uP[7]*(r/max(R0,0.05))*0.35 + 0.05*sin(uTime*0.3);
  vec3 c = hsv(hue, 0.85, 1.0);
  vec3 tipC = hsv(hue + uP[7]*0.25, 0.9, 1.0);
  vec3 col = mix(c, tipC, smoothstep(0.3, 1.0, 1.0 - m0))*fur*2.6;
  col += c*dens*0.18;
  col += mix(c, vec3(1.0), 0.6)*smoothstep(R0*0.25, 0.0, r)*0.6;                 // hot core
  if(MIR==1) col += mix(c, vec3(1.0), 0.7)*uP[4]*0.012/(abs(p.x) + 0.008)*smoothstep(1.3, 0.2, abs(p.y));
  // floating bokeh dots
  vec2 g = floor((p + vec2(0.0, uTime*0.02))*8.0);
  vec2 o = fract((p + vec2(0.0, uTime*0.02))*8.0) - 0.5 - (vec2(hash(g), hash(g+7.0)) - 0.5)*0.6;
  col += hsv(hash(g+2.0), 0.7, 1.0)*smoothstep(0.08, 0.0, length(o))*step(0.8, hash(g+5.0))*0.35;
  fragColor = onBlack(col); }`,
  },

  // --------------------------------------------------------------- Chrome Crown
  {
    id: 'crown', name: 'Chrome Crown (3D)', onBlack: true,
    params: [
      P('sym', 'Symmetry', 3, 8, 4, { int: true }), P('spikes', 'Spikes', 0, 1, 0.6), P('react', 'Bass → spikes', 0, 2, 1),
      P('glow', 'Neon', 0, 2, 1), P('hue', 'Neon hue', 0, 1, 0.76), P('hue2', 'Drop accent hue', 0, 1, 0.36),
      P('explode', 'Explode', 0, 1, 0), P('orbit', 'Orbit speed', -1, 1, 0.25, { integrate: true }),
      P('cam', 'Camera angle', 0, 1, 0, { motion: true }), P('tilt', 'Camera height', -1, 1, 0),
    ],
    frag: LIB + `
float N; float SP; float EXP; float GL; float emit;
float sdBox(vec3 p, vec3 b){ vec3 q = abs(p)-b; return length(max(q,0.0)) + min(max(q.x,max(q.y,q.z)),0.0); }
float smin(float a, float b, float k){ float h = clamp(0.5+0.5*(b-a)/k, 0.0, 1.0); return mix(b,a,h) - k*h*(1.0-h); }
float crown(vec3 p){
  float a = atan(p.z, p.x); float r = length(p.xz);
  float seg = TAU/N; float ai = floor(a/seg + 0.5); float af = a - ai*seg;
  vec3 q = vec3(r*cos(af), p.y, r*sin(af));
  // wavy band
  float band = length(vec2(r - 0.62, p.y*0.8)) - 0.11 - 0.03*sin(a*N*2.0 + p.y*9.0 + uTime);
  // blades / spikes pointing up and down, height pumps with the bass
  float hh = 0.35 + SP*(0.35 + 0.25*sin(ai*1.7 + uTime*0.8)) + SP*0.35*uBass*uP[2];
  vec3 b = q - vec3(0.72, 0.0, 0.0);
  float taper = clamp(1.0 - abs(b.y)/hh, 0.0, 1.0);
  float blade = sdBox(b, vec3(0.025 + 0.06*taper, hh, 0.13*taper + 0.01));
  vec3 b2 = q - vec3(0.5, 0.0, 0.0); b2.xz = rot(0.5)*b2.xz;
  float blade2 = sdBox(b2, vec3(0.02, hh*0.7*clamp(1.0-abs(b2.y)/(hh*0.7),0.0,1.0) + 0.02, 0.09));
  float d = smin(band, min(blade, blade2), 0.05);
  // emissive glyph panels inside
  float inner = max(abs(r - 0.42) - 0.015, abs(p.y) - 0.25);
  float glyph = abs(p.y) < 0.22 ? 1.0 : 0.0;
  float gsel = mod(floor(uKickN), 4.0);
  float pat = gsel < 1.0 ? step(abs(abs(af*3.0) - abs(p.y)*2.0), 0.08)              // X
            : gsel < 2.0 ? step(abs(abs(p.y) - 0.12), 0.03)                       // bars
            : gsel < 3.0 ? step(abs(af*3.0), 0.06) + step(abs(p.y), 0.03)           // cross
            : step(max(abs(af*3.0), abs(p.y)), 0.1);                              // square
  float e = max(inner, -0.0) + (1.0 - glyph*clamp(pat,0.0,1.0))*0.2;
  emit = e;
  return min(d, max(inner, 0.0) + 0.02); }
float shards(vec3 p){
  vec3 c = floor(p/0.9); vec3 l = mod(p, 0.9) - 0.45;
  float h = hash1(dot(c, vec3(1.0, 57.0, 113.0)));
  l.xy = rot(h*6.3 + uTime*(h-0.5))*l.xy; l.yz = rot(h*3.1)*l.yz;
  float d = sdBox(l, vec3(0.02, 0.35*h + 0.08, 0.08*h + 0.02));
  emit = length(l.xz) - 0.05 + step(0.12, h)*0.6;
  return d; }
float map(vec3 p){
  if(EXP > 0.5){ float d = shards(p + vec3(0.0, 0.0, uTime*1.5)); float e = emit; float d2 = crown(p*1.3)/1.3; emit = min(e, emit); return min(d, d2); }
  return crown(p); }
vec3 nrm(vec3 p){ vec2 e = vec2(0.002, 0.0); return normalize(vec3(map(p+e.xyy)-map(p-e.xyy), map(p+e.yxy)-map(p-e.yxy), map(p+e.yyx)-map(p-e.yyx))); }
void main(){
  vec2 uv = centered();
  N = floor(uP[0]+0.5); SP = uP[1]*(1.0 + uP[2]*0.0) ; GL = uP[3];
  float ex = clamp(max(uP[6], uDrop), 0.0, 1.0);
  EXP = ex;
  float ang = uP[7]*0.6 + uP[8]*TAU;
  vec3 ro = vec3(sin(ang)*2.4, 0.9 + 0.3*sin(uTime*0.2) + uP[9]*1.6, cos(ang)*2.4);
  if(EXP > 0.5) ro *= 0.55;
  vec3 ta = vec3(0.0);
  vec3 ww = normalize(ta - ro), uu = normalize(cross(ww, vec3(0,1,0))), vv = cross(uu, ww);
  vec3 rd = normalize(uv.x*uu + uv.y*vv + 1.8*ww);
  float t = 0.0, glow = 0.0; bool hit = false; float em = 1.0;
  for(int i=0;i<90;i++){
    vec3 p = ro + rd*t;
    float d = map(p);
    glow += exp(-max(emit,0.0)*30.0)*0.025;
    if(d < 0.001){ hit = true; em = emit; break; }
    t += d*0.8;
    if(t > 8.0) break;
  }
  vec3 neon = mix(hsv(uP[4], 0.8, 1.0), hsv(uP[5], 0.85, 1.0), smoothstep(0.2, 0.8, uDrop));
  float pulse = 0.35 + 0.65*exp(-uKick*5.0);
  vec3 col = mix(vec3(0.05,0.04,0.09), vec3(0.16,0.13,0.22), uv.y*0.5+0.5);           // studio fog
  if(hit){
    vec3 p = ro + rd*t; vec3 n = nrm(p); vec3 r = reflect(rd, n);
    float fre = pow(1.0 - max(dot(-rd, n), 0.0), 3.0);
    col = envStripes(r, 22.0, neon)*(0.55 + 0.45*fre);
    col += neon*exp(-max(em,0.0)*40.0)*GL*pulse*2.0;
  }
  col += neon*glow*GL*pulse;
  fragColor = vec4(col, 1.0); }`,
  },

  // -------------------------------------------------------------- Chrome Liquid
  {
    id: 'chromeliquid', name: 'Chrome Liquid (3D)', onBlack: true,
    params: [
      P('blobs', 'Blobs', 2, 8, 5, { int: true }), P('size', 'Size', 0.1, 0.8, 0.35), P('merge', 'Merge', 0.05, 0.8, 0.35),
      P('spikes', 'Bass → spikes', 0, 1, 0.4), P('speed', 'Speed', 0, 2, 0.5, { integrate: true }), OPT('mirror', 'Mirror', ['Off', 'Left / right']),
      P('hue', 'Tint hue', 0, 1, 0.0), P('tint', 'Tint amount', 0, 1, 0.35),
    ],
    frag: LIB + `
float K; int NB; float SZ;
float smin(float a, float b, float k){ float h = clamp(0.5+0.5*(b-a)/k, 0.0, 1.0); return mix(b,a,h) - k*h*(1.0-h); }
float map(vec3 p){
  float d = 9.0;
  float t = uP[4];
  for(int i=0;i<8;i++){
    if(i >= NB) break;
    float fi = float(i);
    vec3 c = vec3(sin(t*0.7 + fi*1.9)*0.8, sin(t*0.53 + fi*2.7)*0.9, sin(t*0.61 + fi*0.7)*0.4);
    if(int(uP[5]+0.5)==1) c.x = abs(c.x) + 0.15;
    float r = SZ*(0.7 + 0.5*hash1(fi*3.3)) * (1.0 + 0.35*uBass*hash1(fi));
    d = smin(d, length(p - c) - r, K);
  }
  // spiky crown-splash: noise spikes grow with bass
  d -= uP[3]*(0.06 + 0.18*uBass)*pow(noise3(p*7.0 + uTime*0.6), 3.0);
  return d; }
vec3 nrm(vec3 p){ vec2 e = vec2(0.002, 0.0); return normalize(vec3(map(p+e.xyy)-map(p-e.xyy), map(p+e.yxy)-map(p-e.yxy), map(p+e.yyx)-map(p-e.yyx))); }
void main(){
  vec2 uv = centered();
  if(int(uP[5]+0.5)==1) uv.x = abs(uv.x);
  K = uP[2]; NB = int(uP[0]+0.5); SZ = uP[1];
  vec3 ro = vec3(0.0, 0.0, 3.0), rd = normalize(vec3(uv, -2.0));
  float t = 0.0; bool hit = false;
  for(int i=0;i<80;i++){ float d = map(ro + rd*t); if(d < 0.001){ hit = true; break; } t += d*0.85; if(t > 7.0) break; }
  vec3 col = vec3(0.0);
  if(hit){
    vec3 p = ro + rd*t; vec3 n = nrm(p); vec3 r = reflect(rd, n);
    float fre = pow(1.0 - max(dot(-rd, n), 0.0), 2.5);
    vec3 tint = hsv(uP[6], 0.9, 1.0);
    col = envStripes(r, 9.0, tint);
    col = mix(col, col*tint*1.6, uP[7]);
    col += fre*0.4;
  }
  fragColor = onBlack(col); }`,
  },

  // --------------------------------------------------------------- Liquid Rings
  {
    id: 'liquidrings', name: 'Liquid Rings', onBlack: false,
    params: [
      P('rings', 'Rings', 1, 4, 2, { int: true }), P('thick', 'Thickness', 0.03, 0.3, 0.12), P('bubbles', 'Bubbles / foam', 0, 1, 0.6),
      P('swirl', 'Swirl', 0, 2, 0.6), P('hue', 'Hue', 0, 1, 0.47), P('rays', 'Light rays', 0, 1, 0.6),
      P('speed', 'Speed', 0, 2, 0.5, { integrate: true }), P('react', 'Beat pulse', 0, 1, 0.5),
    ],
    frag: LIB + `
float vor(vec2 p){ vec2 i = floor(p), f = fract(p); float m = 9.0;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g = vec2(x,y); vec2 o = vec2(hash(i+g), hash(i+g+5.3));
    o = 0.5 + 0.4*sin(uTime*0.6 + 6.28*o); m = min(m, length(g + o - f)); }
  return m; }
float height(vec2 p){
  float r = length(p), a = atan(p.y, p.x);
  float tw = uP[3]*0.6/(r + 0.25);
  vec2 q = rot(tw + 0.1*uP[6])*p;
  float h = 0.0;
  int n = int(uP[0]+0.5);
  float pulse = 1.0 + uP[7]*0.12*exp(-uKick*6.0);
  for(int i=0;i<4;i++){
    if(i >= n) break;
    float ri = (0.32 + 0.3*float(i))*pulse + 0.02*sin(a*5.0 + uP[6] + float(i));
    float w = uP[1]*(1.0 - 0.15*float(i));
    h = max(h, exp(-pow((r - ri)/w, 2.0)));
  }
  float v = vor(q*14.0);
  h *= 1.0 - uP[2]*smoothstep(0.35, 0.18, v);          // foam holes
  h += uP[2]*0.15*smoothstep(0.25, 0.0, v)*h;          // tiny droplets on the surface
  return h; }
void main(){
  vec2 p = centered();
  float e = 1.5/uRes.y;
  float h = height(p);
  vec3 n = normalize(vec3(height(p - vec2(e,0)) - height(p + vec2(e,0)), height(p - vec2(0,e)) - height(p + vec2(0,e)), e*14.0));
  vec3 tint = hsv(uP[4], 0.55, 1.0);
  // background: sunburst rays + flash on the beat
  float a = atan(p.y, p.x);
  float rays = pow(abs(sin(a*7.0 + uTime*0.2*uP[6])), 10.0)*uP[5];
  vec3 bg = mix(vec3(0.0), mix(tint, vec3(1.0), 0.7), rays*(0.5 + 0.5*exp(-uKick*3.0)))*smoothstep(1.6, 0.2, length(p));
  vec3 r = reflect(vec3(0,0,-1), n);
  vec3 chrome = envStripes(r.xzy, 6.0, tint)*mix(vec3(1.0), tint, 0.55) + pow(max(dot(n, normalize(vec3(-0.4,0.6,0.7))), 0.0), 40.0);
  float m = smoothstep(0.05, 0.25, h);
  vec3 col = mix(bg, chrome, m);
  fragColor = vec4(col, 1.0); }`,
  },

  // ------------------------------------------------------------------ HUD Glyph
  {
    id: 'hud', name: 'HUD Glyph', onBlack: true,
    params: [
      P('grid', 'Grid', 0, 1, 0.35), P('reticle', 'Reticle', 0, 1, 1), P('brackets', 'Brackets', 0, 1, 1), P('numbers', 'Numbers', 0, 1, 0.8),
      P('xmarks', 'X marks / lines', 0, 1, 0.5), P('flash', 'Beat flash', 0, 1, 0.7), P('hue', 'Hue', 0, 1, 0.48), P('sat', 'Color', 0, 1, 0.15),
    ],
    frag: LIB + `
float line(float d, float w){ return smoothstep(w, 0.0, abs(d)); }
float seg(vec2 p, vec2 a, vec2 b, float w){ vec2 pa = p-a, ba = b-a; float h = clamp(dot(pa,ba)/dot(ba,ba), 0.0, 1.0); return smoothstep(w, 0.0, length(pa - ba*h)); }
float digit(vec2 p, int d){
  // 7-segment digit in a 0..1 x 0..2 box
  int m = d==0?63: d==1?6: d==2?91: d==3?79: d==4?102: d==5?109: d==6?125: d==7?7: d==8?127: 111;
  float w = 0.09, v = 0.0;
  if((m & 1) != 0) v = max(v, seg(p, vec2(0.1,2.0), vec2(0.9,2.0), w));
  if((m & 2) != 0) v = max(v, seg(p, vec2(1.0,1.9), vec2(1.0,1.1), w));
  if((m & 4) != 0) v = max(v, seg(p, vec2(1.0,0.9), vec2(1.0,0.1), w));
  if((m & 8) != 0) v = max(v, seg(p, vec2(0.1,0.0), vec2(0.9,0.0), w));
  if((m & 16) != 0) v = max(v, seg(p, vec2(0.0,0.9), vec2(0.0,0.1), w));
  if((m & 32) != 0) v = max(v, seg(p, vec2(0.0,1.9), vec2(0.0,1.1), w));
  if((m & 64) != 0) v = max(v, seg(p, vec2(0.1,1.0), vec2(0.9,1.0), w));
  return v; }
float number(vec2 p, float val, float n){
  // n digits, each 1.4 wide
  if(p.x < 0.0 || p.y < -0.2 || p.y > 2.2 || p.x > n*1.4) return 0.0;
  float i = floor(p.x/1.4);
  float d = mod(floor(val/pow(10.0, n - 1.0 - i)), 10.0);
  return digit(vec2(mod(p.x, 1.4), p.y), int(d)); }
void main(){
  vec2 p = centered();
  float px = 2.0/uRes.y;
  float asp = uRes.x/uRes.y;
  float fl = 1.0 + uP[5]*1.5*exp(-uKick*7.0);
  float v = 0.0;
  // grid
  vec2 g = abs(fract(p*5.0) - 0.5);
  v += uP[0]*0.35*max(line(g.x - 0.5, px*5.0*1.2), line(g.y - 0.5, px*5.0*1.2));
  // crosshair + ticks
  v += uP[1]*0.8*(line(p.x, px)*step(abs(p.y), 0.95) + line(p.y, px)*step(abs(p.x), 0.95)*0.6);
  v += uP[1]*line(fract(p.y*10.0) - 0.5, 0.06)*step(abs(p.x), 0.03)*0.8;
  // reticle: rotating dashed circles
  float r = length(p), a = atan(p.y, p.x);
  float rr = 0.32*(1.0 + 0.08*exp(-uKick*6.0));
  v += uP[1]*line(r - rr, px*1.5)*step(0.5, fract(a*6.0/TAU + uTime*0.1));
  v += uP[1]*line(r - rr*1.35, px)*step(0.85, fract(a*24.0/TAU - uTime*0.05));
  v += uP[1]*smoothstep(0.02, 0.0, abs(r - 0.025));
  // corner brackets (pulse on beat)
  vec2 bq = abs(p) - vec2(0.62, 0.78)*(1.0 + 0.04*exp(-uKick*5.0));
  float br = (line(bq.x, px*1.5)*step(-0.12, bq.y)*step(bq.y, 0.0) + line(bq.y, px*1.5)*step(-0.12, bq.x)*step(bq.x, 0.0));
  v += uP[2]*br;
  // numbers / timecode
  float tc = floor(uTime*10.0);
  v += uP[3]*number((p - vec2(-0.55, -0.9))/0.035, mod(tc, 100000.0), 5.0);
  v += uP[3]*number((p - vec2(0.36, 0.85))/0.025, mod(floor(uBeats*4.0), 10000.0), 4.0)*0.8;
  v += uP[3]*number((p - vec2(-0.85*asp + 0.1, 0.3))/0.02, floor(hash1(floor(uKickN))*9999.0), 4.0)*0.7;
  // x marks + diagonal lines
  vec2 xm = fract(p*vec2(9.0, 18.0)) - 0.5; vec2 xi = floor(p*vec2(9.0, 18.0));
  float xs = (line(xm.x - xm.y, 0.08) + line(xm.x + xm.y, 0.08))*step(max(abs(xm.x), abs(xm.y)), 0.18)*step(0.7, hash(xi + floor(uKickN)));
  v += uP[4]*xs*0.7;
  v += uP[4]*0.5*(line(p.x*1.0 - p.y*0.8, px*1.2) + line(p.x*1.0 + p.y*0.8, px*1.2))*step(r, 0.9)*step(0.18, r);
  vec3 col = hsv(uP[6], uP[7], 1.0)*clamp(v, 0.0, 1.5)*fl;
  fragColor = onBlack(col); }`,
  },
  // ------------------------------------------------------------------ Vortex Grid Tunnel
  {
    id: 'vortex', name: 'Vortex Grid Tunnel',
    params: [
      P('speed', 'Fly speed', -1, 4, 1, { integrate: true }), P('shape', 'Round ↔ square', 0, 1, 1), P('morph', 'Auto morph', 0, 1, 0.35),
      P('grid', 'Grid density', 3, 24, 9), P('glow', 'Line glow', 0, 2, 1), P('portal', 'Portal rings', 0, 1, 0.8),
      P('bolts', 'Lightning', 0, 1, 0.6), P('warp', 'Warp streaks', 0, 1, 0.25), P('hue', 'Grid hue', 0, 1, 0.58),
      P('accent', 'Lightning hue', 0, 1, 0.86), P('fire', 'Fire colours', 0, 1, 0), P('roll', 'Roll', 0, 1, 0, { motion: true }),
      P('bend', 'Bend / sway', 0, 1, 0.3), P('react', 'Audio react', 0, 2, 1),
    ],
    frag: LIB + `
// anti-aliased line on a periodic coordinate x (lines at integers); w = core width in pixels
float gridLineF(float x, float w, float fw){ fw = max(fw, 1e-5); float d = abs(fract(x + 0.5) - 0.5)/fw; return smoothstep(w, 0.0, d) + exp(-d*0.35)*0.22; }
float gridLine(float x, float w){ return gridLineF(x, w, fwidth(x)); }
// pixel footprint of an angle-like coordinate that wraps at 1 (no seam)
float fwWrap(float a){ return min(fwidth(a), fwidth(fract(a + 0.5))); }
void main(){
  float T = uP[0];                                     // travelled distance (speed integrated on the CPU: no jumps)
  float R = uP[13];
  float bass = uBass*R, drop = clamp(uDrop*R, 0.0, 1.0), kick = exp(-uKick*6.0)*R;
  vec2 p = centered();
  p = rot(uP[11]*TAU + 0.04*sin(T*0.21)*uP[12])*p;
  // sway: the vanishing point drifts, strongest in the distance
  vec2 sway = vec2(sin(T*0.23 + 1.3), cos(T*0.17))*0.22*uP[12];
  float r0 = length(p);
  vec2 q = p - sway*smoothstep(1.2, 0.0, r0);
  // cross-section between a circle (n = 2) and a rounded square (n large)
  float sq = clamp(uP[1] + uP[2]*0.6*sin(T*0.13), 0.0, 1.0);
  float n = mix(2.0, 14.0, sq*sq);
  vec2 aq = abs(q) + 1e-5;
  float r = pow(pow(aq.x, n) + pow(aq.y, n), 1.0/n);
  float z = 0.55/max(r, 1e-4);                          // depth: centre = far away
  float W = z + T*2.0;                                  // world position along the tunnel
  float fog = smoothstep(0.02, 0.45, r);                // the far end disappears into black
  // ---- grid: rings across the tunnel + lines along it
  float dens = uP[3];
  float rings = gridLine(W*dens*0.25, 1.1);
  vec2 v = q/r;
  float side = abs(v.x) > abs(v.y) ? v.y : v.x;         // position along one wall (square tunnel)
  float ang = atan(q.y, q.x)/TAU;                       // position around (round tunnel)
  float alongSq = gridLineF(side*dens*0.5, 1.0, dens*0.5*(2.0/uRes.y)/max(r, 1e-3)*1.2); // analytic footprint: no dots on the corners
  float alongRd = gridLineF(ang*dens*4.0, 1.0, fwWrap(ang)*dens*4.0);
  float along = mix(alongRd, alongSq, smoothstep(0.35, 0.75, sq));
  float corner = smoothstep(0.82, 1.0, max(abs(v.x), abs(v.y))*min(abs(v.x), abs(v.y))*1.9)*sq; // edges of the box glow a bit
  float grid = (rings + along)*(0.55 + 0.45*uP[4]) + corner*0.3;
  grid *= fog*(0.75 + 0.4*bass);
  // ---- portal rings: bright, thick frames flying at you (a few stacked copies)
  // two glowing frames take turns flying from the far end to the camera (same cross-section as the tunnel)
  float portal = 0.0;
  for(int k = 0; k < 2; k++){
    float ph = fract(T*0.09 + float(k)*0.5);
    float rp = 0.07*exp(ph*2.9);                         // grows steadily from the far end to past the screen edge             // screen radius of the frame
    float th = max(rp*0.022, 1.5/uRes.y);               // real thickness: thick near, thin far
    float fade = smoothstep(0.0, 0.1, ph)*smoothstep(1.0, 0.94, ph);
    for(int j = 0; j < 4; j++){
      float rr = rp*(1.0 + float(j)*0.045);
      float d = abs(r - rr);
      float w = j == 0 ? th : th*0.35;
      portal += fade*(smoothstep(w + 1.5/uRes.y, max(w - 1.0/uRes.y, 0.0), d)*(j == 0 ? 1.4 : 0.6) + exp(-d/(th*2.5 + 3.0/uRes.y))*(j == 0 ? 0.7 : 0.15));
    }
  }
  portal *= uP[5]*(0.7 + 0.8*bass + 0.6*kick)*smoothstep(0.03, 0.12, r);
  // ---- warp streaks: radial light lines shooting outward
  float ab = (ang + 0.5)*220.0, id = floor(ab);
  float fwA = max(fwWrap(ang)*220.0, 1e-4);
  float lane = smoothstep(1.4, 0.0, abs(fract(ab) - 0.5)/fwA) + exp(-abs(fract(ab)-0.5)/fwA*0.5)*0.3;
  float seg = fract(log(r0 + 0.02)*1.3 - T*0.9 + hash1(id)*13.0);
  float streak = lane*step(1.0 - (uP[7] + drop*0.8)*0.75, hash1(id*1.7 + 3.0))*smoothstep(0.0, 0.25, seg)*smoothstep(0.75, 0.35, seg)*smoothstep(0.03, 0.4, r0);
  // ---- lightning bolts from the centre, jagged, flickering on the beat
  float bolt = 0.0;
  float px = 2.0/uRes.y;
  for(int i = 0; i < 7; i++){
    float fi = float(i);
    float epoch = floor(uKickN + fi*0.37);
    float on = step(hash1(epoch*7.1 + fi*3.3), uP[6]*(0.75 + 0.5*kick));
    float a0 = hash1(epoch*1.31 + fi*11.7)*TAU + T*0.05*(hash1(fi) - 0.5);
    float jag = (s1(r0*4.0 + fi*17.0 + uTime*1.6) - 0.5)*0.45/(1.0 + r0) + (s1(r0*14.0 + fi*5.0 + uTime*4.0) - 0.5)*0.08 + (n1(r0*45.0 + fi*3.0 + uTime*9.0) - 0.5)*0.015;
    float da = abs(mod(atan(p.y, p.x) - a0 - jag + PI, TAU) - PI);
    float d = da*r0;
    float w = px*(1.0 + 1.5*r0);
    float core = smoothstep(w*1.2, 0.0, d), halo = exp(-d/(w*4.0))*0.5 + exp(-d/(w*16.0))*0.06;
    bolt += on*(core + halo)*smoothstep(0.04, 0.25, r0)*(0.6 + 0.6*hash1(fi + epoch));
  }
  // ---- colour
  float fire = clamp(uP[10] + drop*0.9, 0.0, 1.0);
  vec3 gcol = mix(hsv(uP[8], 0.78, 1.0), hsv(0.07, 0.85, 1.0), fire);
  vec3 pcol = mix(hsv(uP[8] - 0.02, 0.68, 1.0), hsv(0.05, 0.6, 1.0), fire);
  vec3 acol = hsv(uP[9], 0.75, 1.0);
  vec3 c = gcol*grid*0.9 + pcol*portal*1.2 + mix(gcol, vec3(0.85, 0.92, 1.0), 0.4)*streak*1.1 + acol*bolt*1.3;
  c += gcol*0.06*fog*fog;                               // faint haze in the tunnel
  c = 1.0 - exp(-c*(1.25 + 0.4*fire));                  // soft highlight roll-off
  fragColor = vec4(c, 1.0); }`,
  },
  // ------------------------------------------------------------------ Nebula Star (volumetric smoke + 4-point star)
  {
    id: 'nebula', name: 'Nebula Smoke Star (3D)', onBlack: true,
    params: [
      P('speed', 'Flow speed', 0, 2, 0.35, { integrate: true }), P('orbit', 'Orbit speed', -1, 1, 0.12, { integrate: true }),
      P('cam', 'Camera angle', 0, 1, 0, { motion: true }), P('density', 'Smoke density', 0, 2, 1.3), P('wisps', 'Filaments', 0, 1, 0.75),
      P('glow', 'Core glow', 0, 2, 1), P('rays', 'Light rays', 0, 1, 0.45), P('star', 'Star flare', 0, 2, 1),
      P('hue', 'Glow hue', 0, 1, 0.975), P('smoke', 'Smoke brightness', 0, 2, 1), P('dust', 'Dust sparkle', 0, 1, 0.6),
      P('fringe', 'Colour fringe', 0, 1, 0.4), P('size', 'Cloud size', 0.5, 2, 1), P('react', 'Audio react', 0, 2, 1),
      OPT('quality', 'Quality (GPU load)', ['Fast', 'Balanced', 'High'], 0),
    ],
    frag: LIB + `
int OCT;
float fbm3(vec3 p){ float v = 0.0, a = 0.5; for(int i = 0; i < 4; i++){ if(i >= OCT) break; v += a*noise3(p); p = p*2.03 + vec3(3.1, 1.7, 5.3); a *= 0.5; } return v + a*0.5; }
float T, S, WI, DE;
float dens(vec3 p){
  if(length(p) > 1.45*S) return 0.0;                     // outside the cloud: skip all the noise
  vec3 q = p*1.25/S;
  float w0 = noise3(q*0.9 + vec3(0.0, 0.0, T*0.3));
  vec3 w = vec3(w0, noise3(q*0.9 + vec3(5.2, 1.3, -T*0.25)), fract(w0*7.3 + 0.37));   // 2 noises instead of 3
  float n = fbm3(q*1.7 + (w - 0.5)*3.8 + vec3(0.0, T*0.12, 0.0));
  float rid = 1.0 - abs(2.0*n - 1.0)*5.0;               // thin sheets along an iso-surface = smoke filaments
  float r = length(p)/S;
  float shape = smoothstep(1.35, 0.25, r + (w.x - 0.5)*0.6);
  float puff = smoothstep(0.62, 0.8, n + shape*0.06);
  float d = mix(puff, max(rid, 0.0)*1.1 + puff*0.08, WI);
  float voids = smoothstep(0.28, 0.6, noise3(q*0.7 + vec3(T*0.05, 2.0, -T*0.04)));   // big empty pockets between the wisps
  return d*shape*voids*DE;
}
void main(){
  T = uP[0]; S = uP[12]; WI = uP[4];
  int Q = int(uP[14] + 0.5);
  OCT = Q == 0 ? 3 : 4;
  float R = uP[13];
  float bass = uBass*R, kick = exp(-uKick*5.0)*R, drop = clamp(uDrop*R, 0.0, 1.0);
  DE = uP[3]*(0.9 + 0.3*bass);
  vec2 p = centered();
  vec3 gc = hsv(uP[8], 0.62, 1.0);                      // glow colour (pink-red)
  // camera orbits the cloud
  float a = uP[1] + uP[2]*TAU, tl = 0.25 + 0.15*sin(uP[1]*0.7);
  vec3 ro = 3.0*vec3(sin(a)*cos(tl), sin(tl), cos(a)*cos(tl));
  vec3 fw = normalize(-ro), rt = normalize(cross(vec3(0.0, 1.0, 0.0), fw)), up = cross(fw, rt);
  vec3 rd = normalize(fw*1.6 + rt*p.x + up*p.y);
  // ---- march the smoke (front to back)
  vec3 col = vec3(0.0); float tr = 1.0;
  int N = Q == 0 ? 14 : Q == 1 ? 22 : 30;
  float t0 = 3.0 - 1.5*S, t1 = 3.0 + 1.5*S, dt = (t1 - t0)/float(N);
  float t = t0 + dt*hash(gl_FragCoord.xy + fract(uTime)*17.0);
  float core = uP[5]*(0.8 + 0.6*bass + 0.9*kick + drop);
  // the ray only marches through the cloud's bounding sphere
  float bb = dot(ro, rd), cc = dot(ro, ro) - 2.1*S*S, disc = bb*bb - cc;
  if(disc < 0.0) N = 0;
  for(int i = 0; i < 30; i++){
    if(i >= N) break;
    vec3 pos = ro + rd*t;
    float d = dens(pos);
    if(d > 0.001){
      float r = length(pos)/S;
      float lit = core*(exp(-r*3.2)*2.2 + 0.1/(1.0 + r*r*8.0));          // light of the star scattered by the smoke
      float var = 0.3 + 1.3*pow(noise3(pos*6.0/S + T*0.2), 2.0);                // fine variation inside the wisps
      float sh = Q == 2 ? clamp(1.0 - (dens(pos + normalize(vec3(0.4, 0.8, 0.3) - pos*0.4)*0.12*S) - d)*1.8, 0.15, 1.6)   // self-shadow: lit ridges, dark folds
                        : 0.55 + 0.9*noise3(pos*4.0/S + vec3(T*0.1, 1.0, 2.0));                                              // cheap stand-in
      var *= sh;
      vec3 sc = vec3(0.36, 0.34, 0.35)*uP[9]*var*(0.3 + 0.7*smoothstep(1.4, 0.2, r)) + gc*lit;
      float aa = 1.0 - exp(-d*dt*24.0);
      col += tr*aa*sc;
      tr *= 1.0 - aa;
      if(tr < 0.02) break;
    }
    t += dt;
  }
  float r0 = length(p);
  // ---- light rays from the centre (seen through the smoke)
  vec2 dir = p/max(r0, 1e-4);
  float rn = noise(dir*9.0 + vec2(uTime*0.15, 0.0)), rn2 = noise(dir*34.0 - vec2(0.0, uTime*0.2)), rn3 = noise(dir*90.0 + uTime*0.1);
  float ray = pow(rn, 5.0)*2.2 + pow(rn2, 8.0)*1.4 + pow(rn3, 10.0)*0.8;
  ray *= exp(-r0*1.6)*smoothstep(0.0, 0.06, r0)*uP[6]*(0.3 + 0.9*kick + 1.2*drop);
  col += gc*ray*(0.35 + 0.65*tr);
  // ---- 4-point star flare (with a little colour fringe)
  vec3 st = vec3(0.0);
  float fr = uP[11]*0.012;
  for(int k = 0; k < 3; k++){
    vec2 q = rot(0.18 + 0.05*sin(uTime*0.3))*(p - dir*fr*float(k - 1));
    float L = 0.55*uP[7]*(0.8 + 0.6*kick);
    float sx = exp(-abs(q.y)*260.0/(1.0 + abs(q.x)*12.0))*exp(-abs(q.x)/max(L*0.35, 1e-3));
    float sy = exp(-abs(q.x)*260.0/(1.0 + abs(q.y)*12.0))*exp(-abs(q.y)/max(L*0.45, 1e-3));
    vec2 qd = rot(0.785)*q;
    float sd = exp(-abs(qd.y)*500.0)*exp(-abs(qd.x)/max(L*0.08, 1e-3)) + exp(-abs(qd.x)*500.0)*exp(-abs(qd.y)/max(L*0.08, 1e-3));
    float s = (sx + sy + sd*0.4)*uP[7] + exp(-length(q)*28.0)*1.4*uP[7] + exp(-length(q)*6.0)*0.25*uP[5];
    st[k] = s;
  }
  vec3 stc = vec3(st.x, st.y, st.z);
  col += mix(gc, vec3(1.0, 0.85, 0.9), 0.35)*stc*(1.0 + 0.5*kick);
  col += vec3(1.0)*exp(-r0*90.0)*uP[7];
  // ---- dust sparkle inside the smoke
  float smk = 1.0 - tr;
  float gh = hash(floor(gl_FragCoord.xy) + floor(uTime*24.0)*7.31);
  col *= 1.0 + (gh - 0.5)*uP[10]*0.9*smk;                                          // sandy particle grain
  col += step(1.0 - 0.006*uP[10], gh)*smk*mix(vec3(0.7), gc, 0.4)*0.5;
  // colour fringe on bright smoke edges
  col.b += uP[11]*0.08*smk*(1.0 - smk)*4.0*smoothstep(0.3, 1.1, r0);
  // background: deep maroon, slightly lit around the core
  vec3 bg = vec3(0.018, 0.009, 0.012) + gc*0.035*exp(-r0*2.0)*core;
  col += bg*tr;
  col = 1.0 - exp(-col*1.35);
  fragColor = vec4(col, 1.0); }`,
  },
  // ------------------------------------------------------------------ Fur Storm (spinning streaky fur blob)
  {
    id: 'furstorm', name: 'Fur Storm (3D)', onBlack: true,
    params: [
      P('spin', 'Spin speed', -3, 3, 1.2, { integrate: true }), P('tumble', 'Tumble speed', -1, 1, 0.25, { integrate: true }),
      P('morph', 'Shape morph speed', 0, 1, 0.3, { integrate: true }), P('size', 'Size', 0.3, 1.6, 1.25), P('lumpy', 'Lumpiness', 0, 1, 0.55),
      P('streak', 'Motion blur', 0, 1, 0.75), P('fur', 'Edge fur', 0, 1, 0.7), P('spray', 'Spray', 0, 1, 0.6),
      P('vortex', 'Swirl', 0, 1, 0.5), P('contrast', 'Contrast', 0, 1, 0.6), P('hue', 'Tint hue', 0, 1, 0.6),
      P('sat', 'Tint amount', 0, 1, 0), P('cam', 'Camera angle', 0, 1, 0, { motion: true }), P('react', 'Audio react', 0, 2, 1),
      OPT('quality', 'Quality (GPU load)', ['Fast', 'Balanced', 'High'], 0),
    ],
    frag: LIB + `
float M, SZ, LU, TW;
vec3 STR;
mat3 OR;
float sdf(vec3 p){
  vec3 q = OR*p;
  q.xz = rot(q.y*TW)*q.xz;                                   // twisted like a wrung towel
  q /= STR;                                                  // morphing stretch (egg, loaf, disc...)
  vec3 d = normalize(q + 1e-5);
  float n = noise3(d*1.6 + vec3(M, M*0.7, -M*0.4))*0.6 + noise3(d*3.3 - vec3(M*0.6))*0.28 + noise3(d*7.0 + M)*0.12;
  return (length(q) - SZ*(1.0 + LU*(n - 0.5)*1.3))*0.55*min(STR.x, min(STR.y, STR.z));
}
mat3 rotAxis(vec3 a, float t){ a = normalize(a); float c = cos(t), s = sin(t), k = 1.0 - c;
  return mat3(c + a.x*a.x*k, a.y*a.x*k + a.z*s, a.z*a.x*k - a.y*s,
              a.x*a.y*k - a.z*s, c + a.y*a.y*k, a.z*a.y*k + a.x*s,
              a.x*a.z*k + a.y*s, a.y*a.z*k - a.x*s, c + a.z*a.z*k); }
float furTex(vec2 c){ return noise(c)*0.6 + noise(c*vec2(2.3, 1.7) + 7.0)*0.4; }
void main(){
  float R = uP[13];
  float bass = uBass*R, kick = exp(-uKick*6.0)*R, drop = clamp(uDrop*R, 0.0, 1.0);
  M = uP[2]; SZ = uP[3]*(1.0 + 0.08*bass + 0.06*kick); LU = uP[4]*(1.0 + 0.4*drop);
  float spin = uP[0], tum = uP[1];
  vec3 axis = normalize(vec3(sin(tum*1.3)*0.8, 1.0, cos(tum*0.9)*0.6));
  OR = rotAxis(axis, spin);
  STR = vec3(1.0 + 0.35*LU*sin(M*1.7), 1.0 + 0.3*LU*sin(M*1.3 + 2.0), 1.0 + 0.3*LU*sin(M*2.1 + 4.0));
  TW = 0.5*LU*sin(M*0.9);
  vec2 p = centered();
  float ca = uP[12]*TAU;
  vec3 ro = vec3(sin(ca), 0.0, cos(ca))*3.2;
  vec3 fw = normalize(-ro), rt = normalize(cross(vec3(0.0, 1.0, 0.0), fw)), up = cross(fw, rt);
  vec3 rd = normalize(fw*1.5 + rt*p.x + up*p.y);
  int Q = int(uP[14] + 0.5);
  int NS = Q == 0 ? 32 : Q == 1 ? 48 : 64, NB = Q == 0 ? 4 : Q == 1 ? 6 : 8;
  float t = 1.2, md = 1e3, mt = 0.0; bool hit = false;
  // skip rays that miss the blob's bounding sphere
  float bb = dot(ro, rd), cc = dot(ro, ro) - pow(SZ*2.6, 2.0);
  if(bb*bb - cc < 0.0) NS = 0;
  for(int i = 0; i < 64; i++){
    if(i >= NS) break;
    float d = sdf(ro + rd*t);
    if(d < md){ md = d; mt = t; }
    if(d < 0.003){ hit = true; break; }
    t += d; if(t > 5.5) break;
  }
  if(!hit && md < 0.5){ float m0 = mt; for(int k = 0; k < 6; k++){ if(k >= NB) break; float tt = m0 + (float(k) - 2.5)*0.05; md = min(md, sdf(ro + rd*tt)); } }   // smooth distance to the silhouette
  vec3 col = vec3(0.0);
  float px = 2.0/uRes.y;
  // object-frame coordinates around the spin axis (local up = y)
  vec3 ax = vec3(0.0, 1.0, 0.0);
  float blur = uP[5];
  if(hit){
    vec3 pos = ro + rd*t;
    vec2 e = vec2(0.004, 0.0);
    vec3 n = normalize(vec3(sdf(pos + e.xyy) - sdf(pos - e.xyy), sdf(pos + e.yxy) - sdf(pos - e.yxy), sdf(pos + e.yyx) - sdf(pos - e.yyx)));
    vec3 qo = OR*pos; qo.xz = rot(qo.y*TW)*qo.xz;
    vec3 q = normalize(qo/STR);
    float h = q.y;
    float phi = atan(q.z, q.x);
    phi += log(1.02 - abs(h))*uP[8]*1.6*sign(h);                 // swirl into the poles
    // motion-blurred fur: average streak samples along the spin direction
    float acc = 0.0;
    for(int k = 0; k < 8; k++){
      if(k >= NB) break;
      float o = phi - float(k)*blur*0.13*8.0/float(NB);
      vec2 c = vec2(cos(o), sin(o));
      float hw = h + 0.12*noise3(vec3(c*1.5, h*2.0) + M);                     // strand bundles wander
      float bund = noise3(vec3(c*1.6, hw*11.0) + M*0.3);                      // bundles: bright locks with dark gaps
      float str = noise3(vec3(c*2.4, hw*60.0) + 3.0)*0.55 + noise3(vec3(c*3.5, hw*170.0) + 7.0)*0.45;
      acc += smoothstep(0.2, 0.8, bund)*0.45 + smoothstep(0.1, 0.9, str)*0.7*(0.5 + bund);
    }
    acc /= float(NB);
    vec2 c0 = vec2(cos(phi), sin(phi));
    float fine = noise3(vec3(c0*30.0, h*140.0));
    float tex = mix(acc, acc*0.75 + fine*0.25, 1.0 - blur);
    tex = mix(tex, smoothstep(0.2, 0.7, tex), uP[9]);
    tex = 0.25 + tex*1.0;
    float patches = smoothstep(0.15, 0.6, noise3(q*2.2 + vec3(M*0.5)));
    vec3 L = normalize(vec3(-0.5, 0.7, 0.6));
    vec3 V = -rd;
    float dif = max(dot(n, L), 0.0)*0.45 + 0.55;
    float rim = pow(1.0 - max(dot(n, V), 0.0), 2.5);
    float v = tex*(0.35 + 0.65*patches)*dif*1.25 + rim*0.35*tex;
    v *= 0.85 + 0.3*bass;
    // silhouette breaks into hair: dark gaps between strands toward the rim
    float sm = smoothstep(0.35, 0.65, noise3(vec3(c0*26.0, h*70.0) + M));
    v *= mix(1.0, sm, smoothstep(0.45, 0.92, rim)*uP[6]);
    col = vec3(v);
    // edge: thin bright hairy outline where the surface turns away
    float edge = smoothstep(0.55, 0.95, rim);
    col += edge*step(0.55, noise3(vec3(c0*40.0, h*8.0)))*0.25;
  }
  // ---- fur strands outside the silhouette
  vec2 bc = vec2(0.0);
  float ang = atan(p.y, p.x);
  float rr = length(p);
  if(!hit){
    vec2 dirp = p/max(rr, 1e-4);
    float clump = smoothstep(0.35, 0.8, noise(dirp*3.0 + vec2(spin*0.25, M)));           // hair grows in tufts
    float tail = pow(max(dot(dirp, normalize(vec2(-cos(spin*0.31), -0.35 + sin(M)))), 0.0), 3.0);  // locks trail behind the spin
    float fl = (0.03 + 0.13*uP[6]*(0.3 + clump + tail*1.8))*(1.0 + 0.5*kick);
    float dd = md/fl;
    if(dd < 1.0){
      float sw = dd*0.35*sin(spin*0.7);                                       // strands bend with the spin
      float lane = (ang/TAU + 0.5)*floor(uRes.y*0.9) + sw*20.0;
      float id = floor(lane), f = fract(lane);
      float len = pow(hash1(id*1.37 + floor(spin*2.0)), 2.0);
      float lw = clamp(0.45/(rr*PI*uRes.y/floor(uRes.y*0.9)), 0.04, 0.45);
      float strand = smoothstep(lw + 0.12, lw*0.4, abs(f - 0.5))*step(dd, len)*(1.0 - dd/max(len, 1e-3))*step(0.35, hash1(id*3.1));
      float lane2 = (ang/TAU + 0.5)*floor(uRes.y*0.4) + sw*9.0;
      float strand2 = smoothstep(lw*0.45 + 0.08, lw*0.15, abs(fract(lane2) - 0.5))*step(dd, hash1(floor(lane2)*2.1)*0.7)*(1.0 - dd)*step(0.5, hash1(floor(lane2)));
      float soft = exp(-dd*3.0)*smoothstep(0.3, 0.7, noise(vec2((ang/TAU + 0.5)*60.0 + sw*8.0, dd*2.0)));  // blurred locks
      col += vec3(0.8)*(strand*0.7 + strand2*0.45)*uP[6] + vec3(0.45)*soft*uP[6]*(0.4 + clump) + vec3(0.05)*exp(-dd*8.0)*uP[6];
    }
  }
  // ---- spray: fine flying specks in sheets swirling around the blob
  {
    float a2 = ang - spin*0.15;
    float sheet = smoothstep(0.55, 0.8, noise(vec2(cos(a2), sin(a2))*1.7 + vec2(rr*1.5 - M, M*0.7)));
    float shell = smoothstep(SZ*0.75, SZ*1.05, rr)*smoothstep(SZ*1.9, SZ*1.1, rr);
    vec2 sc = vec2((a2/TAU + 0.5)*1600.0, log(rr + 0.01)*90.0 - uTime*6.0*(0.3 + uP[7]));
    vec2 ci = floor(sc), cf = fract(sc) - 0.5;
    float hh = hash(ci);
    float dot_ = smoothstep(0.35, 0.05, length(cf*vec2(1.0, 0.35)))*step(0.6, hh);
    float sp = dot_*sheet*shell*uP[7]*(0.7 + 0.6*kick);
    col += vec3(0.85)*sp*(hit ? 0.0 : 1.0);
  }
  // ---- fibre web: fine white lace of sprayed particles behind the blob
  if(!hit){
    vec2 wq = rot(spin*0.05)*p*2.2 + vec2(M*0.4, 0.0);
    float n1w = noise(wq*3.0), n2w = noise(wq*7.5 + 4.0);
    float rid = max(1.0 - abs(2.0*n1w - 1.0)*9.0, 0.0) + max(1.0 - abs(2.0*n2w - 1.0)*12.0, 0.0)*0.6;
    float area = smoothstep(0.45, 0.75, noise(p*0.9 + vec2(M*0.3, spin*0.03)))*smoothstep(SZ*0.9, SZ*1.3, rr);
    float g = hash(floor(gl_FragCoord.xy) + floor(uTime*20.0));
    col += vec3(0.8)*rid*area*uP[7]*(0.35 + 0.65*step(0.45, g))*0.7;
  }
  // tint
  col = mix(col, col*hsv(uP[10], 0.7, 1.2), uP[11]);
  col = 1.0 - exp(-col*1.6);
  fragColor = vec4(col, 1.0); }`,
  },
  // ------------------------------------------------------------------ Scratch Lines (B/W glitch architecture)
  {
    id: 'scratch', name: 'Scratch Lines', onBlack: true,
    params: [
      P('rate', 'Cut rate', 0, 8, 2), OPT('sync', 'Cuts on', ['Time', 'Beat', 'Time + beat'], 2),
      P('lines', 'Grid lines', 0, 1, 0.75), P('bars', 'Glow bars', 0, 1, 0.45), P('scribble', 'Scribbles', 0, 1, 0.75),
      P('sparks', 'Star sparks', 0, 1, 0.55), P('boxes', 'Frames', 0, 1, 0.3), P('grain', 'Particle spray', 0, 1, 0.7),
      P('drift', 'Drift speed', -1, 1, 0.15, { integrate: true }), P('invert', 'Invert on drop', 0, 1, 0.6),
      P('hue', 'Tint hue', 0, 1, 0.55), P('sat', 'Tint amount', 0, 1, 0), P('glow', 'Glow', 0, 2, 1),
      P('react', 'Audio react', 0, 2, 1), P('density', 'Density', 0.3, 2, 1), P('distort', 'Distortion', 0, 1, 0.4),
    ],
    frag: LIB + `
float seg(float x, float a, float b, float fw){ return smoothstep(a - fw, a + fw, x)*smoothstep(b + fw, b - fw, x); }
vec2 FP; float EP, GR, DI;
// one stroke, in pixels: d = distance across, t = position along, w = half width, kind = look, e = seed
// looks: 0 ragged particle line, 1 dotted, 2 ladder (short cross dashes), 3 blown-out fuzzy bar
float stroke(float d, float t, float w, float kind, float e){
  float k = floor(kind*4.0);
  float jit = (noise(vec2(t*0.09, e)) - 0.5)*DI*3.0 + (hash(vec2(floor(t*0.5), e)) - 0.5)*DI*1.2;   // the line wobbles / breaks up
  d = abs(d + jit);
  float g = hash(FP + vec2(e*13.0, EP*7.0));
  float v = 0.0;
  if(k < 1.0){
    float wj = w*(0.5 + 1.0*noise(vec2(t*0.04, e*3.0)));
    v = smoothstep(wj + 1.0, max(wj - 0.6, 0.0), d)*(0.55 + 0.45*g);
    float sp = exp(-d*d/(wj*wj*10.0 + 18.0))*0.55*GR;                 // particles sprayed off the line
    v += step(1.0 - sp, hash(FP*1.3 + e))*0.7;
    v *= 0.55 + 0.45*smoothstep(0.25, 0.7, noise(vec2(t*0.012, e*5.0)));  // brightness varies along it
  } else if(k < 2.0){
    float s = 5.0 + 9.0*hash1(e*2.3);
    float f = (fract(t/s) - 0.5)*s;
    v = smoothstep(1.7, 0.5, length(vec2(d, f)))*(0.6 + 0.4*hash1(floor(t/s) + e));
  } else if(k < 3.0){
    float s = 2.6 + 2.0*hash1(e*3.1);
    float len = w*2.0 + 3.0 + 3.0*noise(vec2(t*0.05, e));
    v = step(d, len)*smoothstep(0.42, 0.18, abs(fract(t/s) - 0.5))*(0.5 + 0.5*g);
    v += smoothstep(1.2, 0.0, d)*0.3;
  } else {
    float wj = w*(2.0 + 2.5*noise(vec2(t*0.03, e)));
    v = smoothstep(wj, wj*0.2, d)*mix(1.2, 0.4 + 0.9*g, GR*0.6);
    v += step(1.0 - exp(-d/(wj*1.5))*0.6*GR, hash(FP + e*3.0))*0.6;
    v += exp(-d/(wj*3.0))*0.25;
  }
  return v;
}
void main(){
  float R = uP[13];
  float bass = uBass*R, kick = exp(-uKick*7.0)*R, drop = clamp(uDrop*R, 0.0, 1.0);
  int sync = int(uP[1] + 0.5);
  float ep = (sync == 1 ? 0.0 : floor(uTime*uP[0])) + (sync == 0 ? 0.0 : uKickN*3.17);
  EP = ep; GR = uP[7]; DI = uP[15]*(1.0 + 0.8*kick);
  vec2 Rs = uRes;
  vec2 P = gl_FragCoord.xy;
  // ---- glitch distortion: horizontal band shifts + a slow wavy warp
  float band = floor(P.y/(6.0 + 40.0*hash1(floor(P.y/60.0) + ep)));
  float on = step(1.0 - 0.1*DI, hash1(band*3.7 + ep*1.3));
  P.x += on*(hash1(band + ep*7.1) - 0.5)*Rs.y*0.12*DI;
  P += vec2(noise(P*0.004 + ep), noise(P*0.004 - ep + 9.0)) * 18.0*DI - 9.0*DI;
  FP = floor(P);
  float asp = Rs.x/Rs.y;
  vec2 uv = P/Rs;
  vec2 pc = vec2(uv.x*asp, uv.y);
  float px = 1.0/Rs.y;
  float D = uP[14];
  float dr = uP[8];
  vec3 col = vec3(0.0);
  // ---- vertical + horizontal lines (some lean into perspective)
  float L = 0.0;
  for(int i = 0; i < 16; i++){
    float fi = float(i), e = ep + fi*13.1;
    if(hash1(e*0.71 + 2.0) > uP[2]*D*0.9) continue;
    bool vert = hash1(e*1.9) < 0.55;
    float len = vert ? Rs.y : Rs.x, acr = vert ? Rs.x : Rs.y;
    float x = vert ? P.x : P.y, y = vert ? P.y : P.x;
    float pos = fract(hash1(e*3.3) + dr*(hash1(fi*5.1) - 0.5)*0.3)*acr;
    float lean = (hash1(e*11.3) < 0.3 ? (hash1(e*12.7) - 0.5)*0.5 : 0.0);
    float cx = pos + lean*(y - len*0.5) + (hash1(e*14.1) - 0.5)*80.0*DI*pow((y - len*0.5)/len, 2.0)*4.0;
    float a0 = hash1(e*4.7)*len, a1 = a0 + (0.1 + hash1(e*6.1)*0.9)*len;
    float w = 0.5 + 2.0*pow(hash1(e*7.3), 3.0);
    float br = 0.4 + 0.6*hash1(e*8.9);
    float m = seg(y, a0, a1, 3.0);
    if(m <= 0.0) continue;
    float kind = hash1(e*15.9);
    float v = stroke(x - cx, y, w, kind, e);
    float halo = exp(-abs(x - cx)/7.0)*0.12*uP[12];
    // bright flare where the line ends
    float cap = exp(-abs(y - a0)/6.0)*exp(-abs(x - cx)/(3.0 + 10.0*exp(-abs(y - a0)/4.0)))*step(0.55, hash1(e*9.7));
    L += (v + halo)*m*br + cap*0.9;
  }
  col += vec3(L)*(0.9 + 0.4*bass);
  // ---- glow bars: wide bright horizontal bands that flash on the beat
  float B = 0.0;
  for(int i = 0; i < 5; i++){
    float fi = float(i), e = ep + fi*31.7 + 100.0;
    if(hash1(e*1.3) > uP[3]*D*0.8) continue;
    float y0 = hash1(e*2.1)*Rs.y, th = 1.5 + 5.0*hash1(e*3.9);
    float a0 = hash1(e*5.3)*0.5*Rs.x, a1 = a0 + (0.3 + hash1(e*6.7)*0.7)*Rs.x;
    float d = P.y - y0;
    float m = seg(P.x, a0, a1, 6.0), ms = seg(P.x, a0 + 0.05*Rs.x, a1 - 0.05*Rs.x, 0.08*Rs.x);
    B += stroke(d, P.x, th, 0.8, e)*1.2*m + (exp(-abs(d)/30.0)*0.3 + exp(-abs(d)/120.0)*0.05)*uP[12]*ms;
  }
  col += vec3(B)*(0.7 + 1.2*kick);
  // ---- frames: nested rectangles, sometimes with a comb of vertical strokes
  for(int i = 0; i < 3; i++){
    float fi = float(i), e = floor(ep*0.5) + fi*17.3 + 300.0;
    if(hash1(e*1.1) > uP[6]*D) continue;
    vec2 c = vec2(0.25 + 0.5*hash1(e*2.3), 0.3 + 0.4*hash1(e*3.1));
    vec2 hs = vec2(0.12 + 0.3*hash1(e*4.3), 0.12 + 0.3*hash1(e*5.9));
    for(int j = 0; j < 3; j++){
      vec2 q = abs(uv - c) - hs*(1.0 - float(j)*0.18);
      float sd = max(q.x*asp, q.y)/px;
      float t = q.x > q.y/asp ? P.y : P.x;
      float open = step(0.3, hash1(e*7.0 + float(j)*3.0 + floor((uv.x + uv.y)*6.0)));   // gaps in the frame
      col += vec3(stroke(sd, t, 1.2, hash1(e + float(j)), e + float(j))*open*0.8 + exp(-abs(sd)/10.0)*0.08*uP[12]*open)*(1.0 - float(j)*0.3);
    }
    if(hash1(e*9.1) < 0.4){
      vec2 q = (uv - c)/hs;
      float comb = smoothstep(0.25, 0.05, abs(fract(q.x*7.0) - 0.5))*step(abs(q.x), 1.0)*step(abs(q.y), 0.9)*step(0.0, -q.y + 0.5);
      col += vec3(comb)*0.3*(0.4 + 0.8*hash(FP));
    }
  }
  // ---- scribbles: wavy arcs drawn with the same particle strokes
  float S = 0.0;
  for(int i = 0; i < 22; i++){
    float fi = float(i), e = ep + fi*7.77 + 500.0;
    if(hash1(e*1.7) > uP[4]*D) continue;
    vec2 c = vec2(hash1(e*2.9)*asp, hash1(e*3.7))*1.6 - 0.3 + vec2(dr*(hash1(fi) - 0.5)*0.2, 0.0);
    float rad = 0.15 + 1.1*hash1(e*4.1);
    vec2 v = pc - c;
    float an = atan(v.y, v.x);
    float a0 = hash1(e*5.5)*TAU, span = 0.3 + 1.6*hash1(e*6.3);
    float da = mod(an - a0 + PI, TAU) - PI;
    float along = da/span;
    float wav = 0.04*sin(an*3.0 + e)*hash1(e*8.1) + 0.015*sin(an*11.0 + e*2.0);
    float d = (length(v) - rad*(1.0 + wav))/px;
    float m = smoothstep(0.0, 0.08, along)*smoothstep(1.0, 0.6, along);
    if(m <= 0.0) continue;
    float kind = hash1(e*12.3) < 0.55 ? 0.0 : hash1(e*13.1)*0.75;        // mostly thin ragged, some dotted / ladder
    S += stroke(d, da*rad/px, 0.35 + 0.6*hash1(e*9.3), kind, e)*m*(0.35 + 0.65*hash1(e*10.1));
  }
  // long straight scratches with a hot streak head
  for(int i = 0; i < 6; i++){
    float fi = float(i), e = ep + fi*3.9 + 900.0;
    if(hash1(e*1.3) > uP[4]*D*0.7) continue;
    vec2 c = vec2(hash1(e*2.2)*asp, hash1(e*3.3));
    float an = hash1(e*4.4)*PI;
    vec2 dv = vec2(cos(an), sin(an));
    vec2 v = pc - c;
    float d = dot(v, vec2(-dv.y, dv.x))/px;
    float t = dot(v, dv), ln = 0.1 + 0.6*hash1(e*5.5);
    S += stroke(d, t/px, 0.5, hash1(e*6.6)*0.5, e)*smoothstep(ln, 0.0, abs(t))*(0.6 + 0.8*smoothstep(-ln*0.6, ln, t));
  }
  col += vec3(S);
  // ---- star sparks: 4-point flares, flickering
  float K = 0.0;
  for(int i = 0; i < 8; i++){
    float fi = float(i), e = ep + fi*11.3 + 700.0;
    if(hash1(e*1.9) > uP[5]*D*0.9) continue;
    vec2 c = vec2(hash1(e*2.7)*asp, hash1(e*3.1));
    vec2 q = rot(hash1(e*4.9)*PI)*(pc - c);
    float sz = (0.03 + 0.14*pow(hash1(e*5.3), 2.0))*(0.8 + 0.8*kick);
    float sx = exp(-abs(q.y)/(px*(1.0 + abs(q.x)*40.0)))*exp(-abs(q.x)/sz);
    float sy = exp(-abs(q.x)/(px*(1.0 + abs(q.y)*40.0)))*exp(-abs(q.y)/(sz*0.6));
    float fl = 0.6 + 0.4*sin(uTime*30.0 + fi*7.0);
    K += (sx + sy*0.8 + exp(-length(q)/(px*3.0))*1.5 + exp(-length(q)/(sz*0.25))*0.25)*fl;
  }
  col += vec3(K)*uP[12];
  // ---- dust specks + faint scanline fuzz
  col += step(0.9975 - 0.003*uP[7], hash(FP + floor(uTime*30.0)))*0.5;
  col += vec3(0.012)*hash(vec2(FP.y, floor(uTime*30.0)));
  col = 1.0 - exp(-col*1.3);
  // ---- drop: flash to the negative (white page, black lines)
  float inv = step(0.5, drop*uP[9]*2.0)*step(0.5, hash1(floor(uTime*8.0)) + drop*0.5);
  col = mix(col, 1.0 - col*1.1, inv);
  col = mix(col, col*hsv(uP[10], 0.6, 1.25), uP[11]);
  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0); }`,
  },
  // ------------------------------------------------------------------ Human Silhouette
  {
    // anatomical human figures (smooth outlines, jointed limbs): athletic / slim / mannequin torso / side profile /
    // robot, in a few poses, drawn in different looks (rim-lit solid, glowing veins, cyber plating, starry white,
    // pixel dissolve). "Light up" fills the body bright on kick / bass / level / drop. Its alpha is the body, so
    // the Clone / Crowd effect can stack it into rows.
    id: 'silhouette', name: 'Human Silhouette',
    params: [
      P('scale', 'Size', 0.3, 2.5, 1), P('x', 'Position X', -1, 1, 0, { motion: true }), P('y', 'Position Y', -1, 1, 0, { motion: true }),
      P('body', 'Body brightness', 0, 1, 0.03), P('rimHue', 'Light colour', 0, 1, 0.0), P('rim', 'Rim light / lines', 0, 3, 1.2),
      P('glow', 'Outer glow', 0, 3, 1), P('eyes', 'Eye glow', 0, 3, 0), P('eyeHue', 'Eye colour', 0, 1, 0.0),
      P('lit', 'Light up', 0, 1, 0), OPT('litOn', 'Light up on', ['Off', 'Kick', 'Bass', 'Level', 'Drop']),
      P('decay', 'Light-up decay (s)', 0.05, 1.5, 0.35), P('sway', 'Breathing / sway', 0, 2, 0.6),
      OPT('pose', 'Pose', ['Standing', 'Palms out', 'Arms open (floating)', 'Arms raised', 'Walking'], 1),
      OPT('figure', 'Figure', ['Athletic', 'Slim', 'Mannequin torso', 'Side profile', 'Robot (side)']),
      OPT('look', 'Look', ['Solid + rim light', 'Light veins', 'Cyber plating', 'Starry white', 'Pixel dissolve']),
    ],
    frag: LIB + `
float smin(float a, float b, float k){ float h = clamp(0.5 + 0.5*(b - a)/k, 0.0, 1.0); return mix(b, a, h) - k*h*(1.0 - h); }
` + HUMAN_GLSL + poseTable('SP', ['stand', 'palms', 'open', 'raised', 'walk']) + `
int FIG, POSE;
float U; vec2 C0; vec4 AR, AL; float WF;
// body at screen point p: distance (body units) of the whole figure, the trunk and the arms; b = body coords
float bodyAt(vec2 p, out float core, out float arms, out vec2 b){
  b = p/U + C0;
  if(FIG >= 3){
    float wf = FIG == 4 ? 0.8 : 1.0;
    vec2 q = vec2(b.x/wf, b.y);
    core = hSide(q)*wf; arms = hSideArm(q)*wf;
    if(FIG == 4){
      // robot: a thin neck rod, segments cut apart at the joints
      core = max(core, -max(abs(b.y - 6.72) - 0.2, -(abs(b.x - 0.02) - 0.08)));
      core = min(core, length(vec2(b.x - 0.02, (b.y - 6.72)*0.35)) - 0.075);
      for(int i = 0; i < 4; i++){ float g = i == 0 ? 3.92 : i == 1 ? 2.12 : i == 2 ? 0.42 : 5.0; core = max(core, -(abs(b.y - g) - 0.03)); }
      arms = max(arms, -(abs(b.y - 4.78) - 0.03)); arms = max(arms, -(abs(b.y - 3.72) - 0.025));
    }
  } else {
    hFront(b, AR, AL, WF, core, arms);
    if(FIG == 2){ core = smin(core, length(max(abs(b - vec2(0.0, 3.62)) - vec2(0.42, 0.3), 0.0)) - 0.05, 0.15); core = max(core, 3.3 - b.y); arms = 1e5; }    // mannequin: no arms, legs cut off
  }
  return smin(core, arms, 0.03);
}
void main(){
  vec2 uv = vUv; float asp = uRes.x/uRes.y;
  FIG = int(uP[14] + 0.5); POSE = int(uP[13] + 0.5);
  int look = int(uP[15] + 0.5);
  vec2 p = (uv - 0.5)*2.0; p.x *= asp;
  p -= vec2(uP[1], uP[2]);
  float sw = uP[12];
  p.x += sin(uTime*0.7)*0.012*sw*(p.y + 1.0);
  p.y -= sin(uTime*1.6)*0.006*sw;
  // framing: the whole figure fits the height
  U = 1.8/8.0; C0 = vec2(0.0, 4.0);
  if(FIG == 2){ U = 1.8/5.0; C0 = vec2(0.0, 5.55); }
  else if(FIG < 2 && POSE == 3){ U = 1.8/10.0; C0 = vec2(0.0, 5.0); }
  if(FIG >= 3) C0.x = 0.05;
  U *= uP[0];
  WF = FIG == 1 ? 0.84 : 1.0;
  AR = SPR[POSE]; AL = SPL[POSE];
  float br = sin(uTime*1.6)*0.03*sw;
  AR.x += br; AL.x += br;
  // light up: a manual amount or a hit of the chosen audio, fading over Decay
  int on = int(uP[10] + 0.5);
  float e = on == 1 ? exp(-uKick/uP[11]) : on == 2 ? uBass : on == 3 ? uLevel : on == 4 ? uDrop : 0.0;
  float lit = clamp(uP[9] + e, 0.0, 1.0);
  // pixel dissolve: the picture is made of square cells; cells on the right drift away to the right
  float cellA = 1.0, cellShade = 1.0;
  vec2 ps = p;
  if(look == 4){
    float cs = 0.022*uP[0];
    vec2 cid = floor(p/cs), cc = (cid + 0.5)*cs;
    float h = hash(cid), h2 = hash(cid + 7.3), tq = floor(uTime*12.0);
    float side = smoothstep(-0.15*uP[0], 0.45*uP[0], cc.x + (h2 - 0.5)*0.2);   // how far into the dissolving side
    float drift = side*pow(h, 2.0)*(0.55 + 0.5*e)*uP[0];
    ps = cc - vec2(drift, 0.0);
    cellA = step(h2*0.9, 1.0 - side*0.8)*(1.0 - step(0.985, hash(cid + tq)));
    cellShade = 0.15 + 0.85*hash(cid + 3.1);
    // thin gaps between cells
    vec2 f = abs(fract(p/cs) - 0.5);
    cellA *= 1.0 - step(0.44, max(f.x, f.y))*step(0.6, h2);
  }
  float core, arms; vec2 b;
  float dU = bodyAt(ps, core, arms, b);
  float d = dU*U, torso = core*U, armS = arms*U;
  float px = 2.0/uRes.y;
  float inside = 1.0 - smoothstep(-px, px, d);
  if(look == 4) inside = step(d, 0.0)*cellA;
  vec3 lc = hsv(uP[4], 0.92, 1.0), ec = hsv(uP[8], 0.85, 1.0);
  float din = max(-d, 0.0);
  vec3 col; float extraA = 0.0;
  float rim = exp(-abs(d)/(px*2.5))*0.9 + exp(-din/0.02)*0.3;
  float armLine = exp(-abs(armS)/(px*1.8))*(1.0 - smoothstep(-px, px, torso))*0.7;
  if(look == 0){
    col = vec3(uP[3]) + lc*(rim + armLine)*uP[5];
  } else if(look == 1){
    // glowing veins: a burst at the base of the neck, cracks running out of it and long streaks down the body
    vec2 q = b - vec2(0.0, 6.3);
    float r = length(q), an = atan(q.x, q.y);
    float n1v = noise(vec2(an*4.0 + fbm(b*1.3)*1.5, log(r + 0.2)*2.5 - uTime*0.15));
    float rad = smoothstep(0.9, 0.985, 1.0 - abs(2.0*n1v - 1.0))*exp(-r*0.55);
    float n2v = noise(vec2(b.x*2.6 + (fbm(b*0.7 + 3.0) - 0.5)*3.0, b.y*0.45));
    float str = smoothstep(0.94, 0.995, 1.0 - abs(2.0*n2v - 1.0))*smoothstep(0.0, 0.15, din/U)*0.8;
    float burst = exp(-r/0.32)*1.4 + exp(-r/1.1)*0.25;
    float v = (rad + str + burst)*(0.75 + 0.6*e);
    col = vec3(uP[3]) + mix(vec3(1.0), lc, 0.25)*v*uP[5] + lc*rim*0.35*uP[5];
  } else if(look == 2){
    // cyber plating: white bands that follow the outline, broken into panels, rings at the joints
    float f = fract(-dU*2.4 + 0.18*sin(b.y*2.2 + b.x*4.0));
    float band = smoothstep(0.09, 0.03, abs(f - 0.5) - 0.05)*step(0.42, noise(b*vec2(1.2, 2.2) + 5.0));
    band *= smoothstep(0.03, 0.08, -dU);
    float ring = 0.0;
    if(FIG < 3){
      for(int k = 0; k < 4; k++){
        for(int sd = 0; sd < 2; sd++){
          vec4 a = sd == 0 ? AR : AL; float sg = sd == 0 ? 1.0 : -1.0;
          vec2 J = hJoint(k, sg, a, WF);
          float rr = length(b - J);
          ring = max(ring, smoothstep(0.035, 0.0, abs(rr - 0.13) - 0.025) + smoothstep(0.05, 0.0, rr - 0.04)*0.8);
        }
      }
    } else {
      for(int k = 0; k < 4; k++){
        vec2 J = k == 0 ? vec2(0.0, 5.92) : k == 1 ? vec2(0.08, 4.78) : k == 2 ? vec2(0.02, 2.12) : vec2(0.38, 7.45);
        ring = max(ring, smoothstep(0.035, 0.0, abs(length(b - J) - 0.13) - 0.022));
      }
    }
    // chest plate and the face visor
    float visor = FIG < 3 ? smoothstep(0.04, 0.0, abs(length((b - vec2(0.0, 7.55))*vec2(1.0, 0.7)) - 0.24) - 0.02)*step(b.y, 7.62) : 0.0;
    float plate = smoothstep(0.04, 0.0, abs(length((vec2(abs(b.x), b.y) - vec2(0.45, 5.6))*vec2(1.0, 1.4)) - 0.34) - 0.025)*step(b.y, 5.75);
    float v = max(max(band, ring), max(visor, plate*step(float(FIG), 2.5)));
    col = vec3(uP[3]) + mix(vec3(1.0), lc, 0.2)*v*uP[5]*(0.8 + 0.5*e) + lc*rim*0.5*uP[5];
  } else if(look == 3){
    // starry white: a pale body with dark speckles (denser on the chest and legs), stars around it
    float sp = step(0.975, hash(floor(b*26.0)))*smoothstep(0.6, 0.2, abs(b.x)*0.5 + noise(b*1.7)*0.6);
    float sp2 = step(0.992, hash(floor(b*40.0) + 3.0));
    vec3 white = mix(vec3(0.95), lc, 0.12 + 0.2*e);
    col = white*(1.0 - 0.85*max(sp, sp2));
    vec2 sc = floor(uv*uRes/3.0);
    float star = step(0.9965, hash(sc))*(0.5 + 0.5*sin(uTime*2.0 + hash(sc + 1.0)*20.0));
    extraA = star*(1.0 - inside);
    col = mix(vec3(1.0)*star, col, inside);
  } else {
    col = vec3(mix(0.02, 0.38, 1.0 - cellShade)*(0.4 + uP[3]*10.0)) + lc*rim*0.25*uP[5];
  }
  // lit body: bright, slightly pink-white with a coloured edge
  vec3 litc = mix(lc, vec3(1.0), 0.82);
  col = mix(col, litc*(0.9 + 0.1*exp(-din/0.05)) + lc*exp(-din/0.03)*0.4, lit*inside*(look == 3 ? 0.4 : 1.0));
  col *= inside;
  // eyes
  float eyeG = 0.0;
  if(uP[7] > 0.001 && FIG != 2){
    vec2 ep = FIG >= 3 ? b - vec2(0.42, 7.44) : vec2(abs(b.x) - 0.13*WF, b.y - 7.43);
    float eye = exp(-(ep.x*ep.x/0.004 + ep.y*ep.y/0.0005));
    eyeG = exp(-length(ep*vec2(0.8, 1.6))/0.14)*0.35;
    col += (ec*0.6 + 0.4)*eye*uP[7]*(1.0 - lit*0.7) + ec*eyeG*uP[7]*(1.0 - lit*0.5);
  }
  // outer glow around the body (stronger when lit)
  float og = exp(-max(d, 0.0)/(0.05 + 0.08*lit))*(1.0 - inside);
  float glow = og*(0.8 + 0.9*lit)*uP[6]*(look == 4 ? 0.3 : 1.0);
  vec3 gc = look == 3 ? mix(vec3(1.0), lc, 0.3) : lc;
  col += gc*glow;
  float al = max(max(inside, extraA), clamp(glow*1.2 + eyeG*uP[7], 0.0, 1.0));
  fragColor = vec4(clamp(col, 0.0, 1.0), al); }`,
  },
  // ------------------------------------------------------------------ Paper Figures
  {
    // hand-drawn (etching-like) human figures on paper: stop-motion frames with boiling lines, a spiked crown and
    // a ring of thorns, poses that change with the music, noise deformation, abstract shapes, edge glitches
    id: 'paperfig', name: 'Paper Figures (drawn silhouettes)',
    params: [
      P('pose', 'Pose', 0, 7, 0, { int: true }), OPT('change', 'Pose changes', ['Fixed', 'On kick', 'Every bar', 'Every 2 bars', 'Random (timer)'], 1),
      OPT('figs', 'Figures', ['One', 'Pair', 'Row of three']), P('fps', 'Stop-motion fps', 2, 30, 8), P('boil', 'Line boil', 0, 2, 1),
      P('deform', 'Noise deformation', 0, 2, 0.4), P('ring', 'Thorn ring', 0, 1, 1), P('crown', 'Spiked crown', 0, 1, 1),
      P('etch', 'Etched detail', 0, 1, 0.7), P('hue', 'Paper colour', 0, 1, 0.995), P('paper', 'Paper brightness', 0, 1.5, 0.85),
      P('ink', 'Ink darkness', 0, 1, 0.85), P('glitch', 'Edge glitch', 0, 1, 0.5), P('abstract', 'Abstract shapes', 0, 1, 0),
      P('scale', 'Size', 0.4, 2, 1), P('flash', 'Kick flash', 0, 1, 0.35),
    ],
    frag: LIB + `
const vec2 PZ[112] = vec2[112](vec2(0.000,0.580),vec2(0.000,0.470),vec2(0.000,0.300),vec2(0.000,-0.120),vec2(-0.130,0.400),vec2(-0.200,0.620),vec2(-0.040,0.800),vec2(0.130,0.400),vec2(0.300,0.250),vec2(0.200,0.520),vec2(-0.050,-0.500),vec2(0.000,-0.920),vec2(0.070,-0.500),vec2(0.020,-0.920),vec2(0.000,0.580),vec2(0.000,0.470),vec2(0.000,0.300),vec2(0.000,-0.120),vec2(-0.130,0.400),vec2(-0.320,0.500),vec2(-0.550,0.620),vec2(0.130,0.400),vec2(0.320,0.500),vec2(0.550,0.620),vec2(-0.100,-0.520),vec2(-0.120,-0.920),vec2(0.100,-0.520),vec2(0.120,-0.920),vec2(0.000,0.580),vec2(0.000,0.470),vec2(0.000,0.300),vec2(0.000,-0.120),vec2(-0.130,0.400),vec2(-0.270,0.120),vec2(-0.380,-0.160),vec2(0.130,0.400),vec2(0.270,0.120),vec2(0.380,-0.160),vec2(-0.080,-0.520),vec2(-0.050,-0.920),vec2(0.080,-0.520),vec2(0.050,-0.920),vec2(0.000,0.580),vec2(0.000,0.470),vec2(0.000,0.300),vec2(0.000,-0.120),vec2(-0.130,0.400),vec2(-0.240,0.600),vec2(-0.070,0.800),vec2(0.130,0.400),vec2(0.240,0.600),vec2(0.070,0.800),vec2(-0.080,-0.520),vec2(-0.050,-0.920),vec2(0.080,-0.520),vec2(0.050,-0.920),vec2(0.000,0.580),vec2(0.000,0.470),vec2(0.000,0.300),vec2(0.000,-0.120),vec2(-0.130,0.400),vec2(-0.200,0.140),vec2(0.090,0.280),vec2(0.130,0.400),vec2(0.210,0.120),vec2(0.190,-0.200),vec2(-0.080,-0.520),vec2(-0.050,-0.920),vec2(0.080,-0.520),vec2(0.050,-0.920),vec2(0.000,0.580),vec2(0.000,0.470),vec2(0.000,0.300),vec2(0.000,-0.120),vec2(-0.130,0.400),vec2(-0.300,0.170),vec2(-0.120,-0.070),vec2(0.130,0.400),vec2(0.300,0.170),vec2(0.120,-0.070),vec2(-0.120,-0.500),vec2(-0.140,-0.920),vec2(0.120,-0.500),vec2(0.140,-0.920),vec2(0.040,0.580),vec2(0.000,0.470),vec2(0.000,0.300),vec2(0.020,-0.120),vec2(-0.130,0.400),vec2(-0.300,0.460),vec2(-0.420,0.720),vec2(0.130,0.400),vec2(0.220,0.150),vec2(0.330,-0.080),vec2(-0.080,-0.520),vec2(-0.050,-0.920),vec2(0.210,-0.400),vec2(0.090,-0.640),vec2(0.000,0.580),vec2(0.000,0.470),vec2(0.000,0.300),vec2(0.000,-0.120),vec2(-0.130,0.400),vec2(-0.220,0.100),vec2(0.120,0.350),vec2(0.130,0.400),vec2(0.220,0.100),vec2(-0.120,0.350),vec2(-0.040,-0.520),vec2(0.000,-0.920),vec2(0.050,-0.520),vec2(0.010,-0.920));
float smin(float a, float b, float k){ float h = clamp(0.5 + 0.5*(b - a)/k, 0.0, 1.0); return mix(b, a, h) - k*h*(1.0 - h); }
float rcone(vec2 p, vec2 a, vec2 b, float r1, float r2){ vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba)/dot(ba, ba), 0.0, 1.0); return length(pa - ba*h) - mix(r1, r2, h); }
float ell(vec2 p, vec2 r){ float k0 = length(p/r), k1 = length(p/(r*r)); return k0*(k0 - 1.0)/max(k1, 1e-5); }
vec2 J(int pose, int i, float seed, float boil){
  vec2 j = PZ[pose*14 + i];
  return j + (vec2(hash1(seed*1.31 + float(i)*7.7), hash1(seed*2.17 + float(i)*3.1)) - 0.5)*0.012*boil;
}
// one figure: body (d) and the crown spikes (c)
void figure(vec2 p, int pose, float seed, float boil, float crown, out float d, out float c){
  vec2 hd = J(pose,0,seed,boil), nk = J(pose,1,seed,boil), ch = J(pose,2,seed,boil), pv = J(pose,3,seed,boil);
  vec2 ls = J(pose,4,seed,boil), le = J(pose,5,seed,boil), lh = J(pose,6,seed,boil), rs = J(pose,7,seed,boil), re = J(pose,8,seed,boil), rh = J(pose,9,seed,boil);
  vec2 lk = J(pose,10,seed,boil), lf = J(pose,11,seed,boil), rk = J(pose,12,seed,boil), rf = J(pose,13,seed,boil);
  vec2 w = mix(ch, pv, 0.62);
  float b = ell(p - hd, vec2(0.072, 0.092));
  b = smin(b, rcone(p, nk, hd, 0.03, 0.028), 0.02);
  b = smin(b, rcone(p, ch, w, 0.12, 0.068), 0.03);
  b = smin(b, rcone(p, w, pv, 0.068, 0.13), 0.04);
  b = smin(b, rcone(p, ls, rs, 0.04, 0.04), 0.04);
  b = smin(b, rcone(p, nk, ch, 0.04, 0.09), 0.03);
  b = smin(b, min(rcone(p, ls, le, 0.046, 0.034), rcone(p, le, lh, 0.034, 0.022)), 0.02);
  b = smin(b, min(rcone(p, rs, re, 0.046, 0.034), rcone(p, re, rh, 0.034, 0.022)), 0.02);
  b = min(b, min(ell(p - lh, vec2(0.025, 0.035)), ell(p - rh, vec2(0.025, 0.035))));
  vec2 hl = pv + vec2(-0.065, -0.03), hr = pv + vec2(0.065, -0.03);
  b = smin(b, min(rcone(p, hl, lk, 0.088, 0.046), rcone(p, lk, lf, 0.046, 0.022)), 0.03);
  b = smin(b, min(rcone(p, hr, rk, 0.088, 0.046), rcone(p, rk, rf, 0.046, 0.022)), 0.03);
  d = b;
  // spiked crown: thin tapering rays out of the head
  c = 1e5;
  if(crown > 0.01){
    vec2 up = normalize(hd - nk);
    for(int k = 0; k < 9; k++){
      float a = (float(k) - 4.0)*0.33 + (hash1(seed + float(k)) - 0.5)*0.05*boil;
      vec2 dir = vec2(up.x*cos(a) - up.y*sin(a), up.x*sin(a) + up.y*cos(a));
      float L = (0.16 + 0.07*hash1(float(k)*3.3))*crown*(k == 4 ? 1.35 : 1.0);
      c = min(c, rcone(p, hd + dir*0.06, hd + dir*(0.06 + L), 0.011, 0.0015));
    }
  }
}
void main(){
  vec2 uv = vUv; float asp = uRes.x/uRes.y;
  float fps = uP[3];
  float frame = floor(uTime*fps), tq = frame/fps;
  float boil = uP[4];
  // ---- edge glitch: some rows slide sideways
  float band = floor(uv.y*140.0);
  float gl = uP[12];
  float gsh = step(1.0 - 0.12*gl, hash1(band*1.7 + frame*0.37))*(hash1(band + frame) - 0.5)*0.04*gl;
  uv.x += gsh;
  vec2 p = (uv - 0.5)*2.0; p.x *= asp; p /= uP[14];
  // noise deformation (changes per stop-motion frame, like redrawn frames) + a tiny boil
  vec2 dq = vec2(fbm(p*1.6 + vec2(tq*0.15, frame*0.013)), fbm(p*1.6 + vec2(5.2, 1.3) - tq*0.12)) - 0.5;
  p += dq*0.09*uP[5];
  p += (vec2(noise(p*22.0 + frame*3.1), noise(p*22.0 - frame*2.3)) - 0.5)*0.006*boil;
  // ---- pose: fixed or changing with the music
  int ch = int(uP[1] + 0.5);
  float pidx = uP[0];
  if(ch == 1) pidx = floor(hash1(floor(uKickN)*1.731)*8.0);
  else if(ch == 2) pidx = floor(hash1(floor(uBeats/4.0)*2.13)*8.0);
  else if(ch == 3) pidx = floor(hash1(floor(uBeats/8.0)*2.13)*8.0);
  else if(ch == 4) pidx = floor(hash1(floor(tq/1.7)*3.7)*8.0);
  int figs = int(uP[2] + 0.5);
  float d = 1e5, cr = 1e5;
  for(int i = 0; i < 3; i++){
    if(i > 0 && figs == 0) break;
    if(i > 1 && figs == 1) break;
    vec2 q = p;
    if(figs == 1){ q.x += i == 0 ? 0.2 : -0.2; if(i == 1) q.x = -q.x; }
    if(figs == 2){ q.x += float(i - 1)*-0.62; q *= 1.3; }
    int pz = int(mod(pidx + float(i)*3.0, 8.0));
    float fd, fc; figure(q - vec2(0.0, -0.02), pz, frame + float(i)*17.0, boil, uP[7], fd, fc);
    if(figs == 2){ fd /= 1.3; fc /= 1.3; }
    d = min(d, fd); cr = min(cr, fc);
  }
  // abstract shapes: the figure melts into noisy blobs
  if(uP[13] > 0.001){
    vec2 bq = p*vec2(1.0, 0.75);
    float blob = length(bq) - 0.42 + (fbm(p*2.3 + vec2(frame*0.05, tq*0.2)) - 0.5)*0.9;
    float blob2 = length(bq - vec2(sin(tq*0.7)*0.4, cos(tq*0.5)*0.3)) - 0.2 + (fbm(p*3.1 - frame*0.07) - 0.5)*0.5;
    float bl = smin(blob, blob2, 0.15);
    d = uP[13] < 0.5 ? mix(d, smin(d, bl, 0.12), uP[13]*2.0) : mix(smin(d, bl, 0.12), bl, uP[13]*2.0 - 1.0);
  }
  // thorn ring
  float rg = 1e5;
  if(uP[6] > 0.01){
    vec2 q = p - vec2(0.0, 0.04);
    float r = length(q), R = 0.86;
    rg = abs(r - R) - 0.02;
    float a = atan(q.y, q.x), N = 34.0;
    float t = clamp((r - R)/0.12, 0.0, 1.0);
    float f = fract(a*N/TAU + t*0.35);                  // hooked thorns
    float th = (abs(f - 0.5) - 0.3*(1.0 - t))*TAU/N*r;
    th = max(th, r - R - 0.12); th = max(th, R - r);
    rg = min(rg, th);
    rg = mix(1e5, rg, step(0.5, uP[6])) + (1.0 - uP[6])*0.0;
  }
  float px = 2.0/uRes.y/uP[14];
  float rough = (hash(floor(p*700.0) + vec2(13.7, 71.3) + frame) - 0.5)*0.004*boil;
  float body = smoothstep(px*1.5, -px*1.5, d + rough);
  float lines = smoothstep(px*1.3, -px*1.3, min(cr, rg) + rough);
  // ---- etching inside the body: contour hatching + mottling, lighter lines show the paper
  float n = noise(p*9.0 + frame*0.7);
  float cont = abs(fract(d*34.0 + n*0.7) - 0.5);
  float hatch = smoothstep(0.32, 0.47, cont)*smoothstep(-0.012, -0.03, d);
  float diag = smoothstep(0.82, 0.95, sin((p.x + p.y)*260.0 + n*6.0))*0.5;
  float outline = exp(-abs(d)/(px*2.2));
  float ink = body*(1.0 - uP[8]*(0.22 + hatch*0.6 + diag*0.3)*(0.55 + 0.45*noise(p*5.0 - frame))*(1.0 - outline));
  ink = max(ink, lines);
  // ---- paper
  float kf = exp(-uKick*6.0)*uP[15];
  vec3 paper = hsv(uP[9], 0.88, uP[10]*0.78*(1.0 + 0.45*kf));
  float grain = hash(floor(vUv*uRes*0.9) + frame*0.13);
  float fib = fbm(vec2(p.x*3.0, p.y*45.0) + frame*0.01);
  paper *= 0.82 + 0.28*grain + 0.12*(fib - 0.5) + 0.15*(fbm(p*1.7 + 3.0) - 0.5);
  vec3 inkc = paper*mix(0.85, 0.16, uP[11]) + vec3(0.03, 0.0, 0.0);
  vec3 col = mix(paper, inkc, clamp(ink, 0.0, 1.0));
  // the glitched rows at the edges: stretched streaks
  float edge = max(smoothstep(0.93 - 0.06*gl, 1.0, uv.x), smoothstep(0.05 + 0.04*gl, 0.0, uv.x))*step(0.01, gl);
  col = mix(col, paper*(0.5 + 0.9*hash1(band + frame*0.1)), edge*step(0.35, hash1(band*3.1 + floor(frame/3.0)))*gl);
  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0); }`,
  },
];
