// Generators added in 0.4: lightning, iridescent gradient, neon fur, chrome crown, chrome liquid, liquid rings, HUD.
// Same contract as generators.js: PRELUDE + frag, params -> uP[0..7].
// Extra audio uniforms: uKick (s since beat), uKickN (beat counter), uBeats (tempo clock), uEnergy, uTone, uDrop.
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
];
