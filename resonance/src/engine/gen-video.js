// Generators made from reference videos (batch 1). Same contract as generators.js: PRELUDE + frag, params -> uP[].
const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]) });

// shared helpers
export const VLIB = `
float PX(){ return 2.0/uRes.y; }
float kickE(float k){ return exp(-uKick*k); }
float sdBox(vec2 p, vec2 b){ vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
float sdSeg(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba)/dot(ba, ba), 0.0, 1.0); return length(pa - ba*h); }
float lineA(float d, float w){ float e = PX(); return 1.0 - smoothstep(w, w + e*1.5, d); }
float grainN(vec2 fc){ return hash(fc*0.731 + fract(uTime*13.7)*vec2(71.3, 19.1)); }
float hash2(vec2 p, float s){ return hash(p + s*vec2(17.13, 31.7)); }
float vnoise3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f);
  float n = i.x + i.y*57.0 + i.z*113.0;
  return mix(mix(mix(hash1(n), hash1(n + 1.0), f.x), mix(hash1(n + 57.0), hash1(n + 58.0), f.x), f.y),
             mix(mix(hash1(n + 113.0), hash1(n + 114.0), f.x), mix(hash1(n + 170.0), hash1(n + 171.0), f.x), f.y), f.z); }
float fbm3(vec3 p){ float v = 0.0, a = 0.5; for(int i = 0; i < 4; i++){ v += a*vnoise3(p); p = p*2.02 + 3.1; a *= 0.5; } return v; }
vec3 vign(vec3 c, float k){ vec2 q = vUv - 0.5; return c*(1.0 - k*dot(q, q)*2.2); }
`;
const F = (s) => VLIB + s;

export const VIDEO_GENERATORS = [
  // ------------------------------------------------------------------ 1. Eye field
  {
    id: 'v_eyes', name: 'Eye Field (giant eyeballs)',
    params: [
      P('count', 'Eyes', 6, 28, 22, { int: true }), P('speed', 'Drift', 0, 1, 0.15), P('size', 'Size', 0.3, 2, 1),
      P('look', 'Look around', 0, 1, 0.6), P('veins', 'Veins', 0, 1, 0.6), P('sky', 'Sky brightness', 0, 1.5, 1),
      P('jerk', 'Look jump on beat', 0, 1, 0.5), P('grain', 'Film grain', 0, 1, 0.35), P('pupil', 'Pupil by bass', 0, 1, 0.5),
      { key: 'ccMode', label: 'Iris colour change', min: 0, max: 3, value: 1, int: true, options: [[0, 'Off'], [1, 'When eyes touch'], [2, 'With each gathering'], [3, 'Every beat']] },
      P('gather', 'Gather together', 0, 1, 0.6), P('gatherN', 'Gather every N beats', 1, 32, 8, { int: true }),
      { key: 'ccPal', label: 'New colours', min: 0, max: 1, value: 0, int: true, options: [[0, 'Natural eyes'], [1, 'Vivid (any hue)']] },
    ],
    frag: F(`
vec3 eyePos(float fi, float t, float L, float g){
  vec3 c = vec3((hash1(fi*3.1) - 0.5)*10.0, (hash1(fi*5.7) - 0.5)*6.5, 1.8 + mod(hash1(fi*7.3)*L - t*uP[1]*2.0, L));
  c.xy += vec2(sin(t*0.3 + fi), cos(t*0.25 + fi*1.7))*0.3;
  // gathered: a tight clump in front of the camera
  vec3 q = vec3((hash1(fi*13.7) - 0.5)*3.2, (hash1(fi*17.3) - 0.5)*2.0, 4.5 + hash1(fi*19.1)*3.0);
  q.xy += vec2(sin(t*0.5 + fi), cos(t*0.4 + fi))*0.15;
  return mix(c, q, g); }
float eyeR(float fi){ return (0.5 + 1.0*hash1(fi*11.1))*uP[2]; }
void main(){
  vec2 p = centered();
  float t = uTime;
  vec3 ro = vec3(0.0);
  vec3 rd = normalize(vec3(p*0.55, 1.0));
  int N = int(uP[0] + 0.5);
  // gathering: every N beats the eyes crowd together, then drift apart again
  float GN = max(uP[11], 1.0), cyc = floor(uBeats/GN), ph = fract(uBeats/GN);
  float g = uP[10]*smoothstep(0.0, 0.35, ph)*smoothstep(1.0, 0.65, ph);
  float L = 16.0, best = 1e9, bi = 0.0, br = 1.0; vec3 bc = vec3(0.0);
  for(int i = 0; i < 28; i++){
    if(i >= N) break;
    float fi = float(i);
    vec3 c = eyePos(fi, t, L, g);
    float r = eyeR(fi);
    vec3 oc = ro - c; float b = dot(oc, rd); float h = b*b - dot(oc, oc) + r*r;
    if(h > 0.0){ float d = -b - sqrt(h); if(d > 0.0 && d < best){ best = d; bc = c; bi = fi; br = r; } }
  }
  // how much the hit eye touches the others
  float touch = 0.0;
  int cm = int(uP[9] + 0.5);
  if(best < 1e8 && cm == 1){
    for(int i = 0; i < 28; i++){
      if(i >= N) break;
      float fi = float(i); if(fi == bi) continue;
      float d = length(eyePos(fi, t, L, g) - bc) - eyeR(fi) - br;
      touch = max(touch, smoothstep(0.35, -0.05, d));
    }
  }
  vec3 sky = mix(vec3(0.70, 0.74, 0.79), vec3(0.83, 0.86, 0.89), clamp(p.y*0.4 + 0.5, 0.0, 1.0))*uP[5];
  vec3 col = sky;
  if(best < 1e8){
    vec3 pos = ro + rd*best; vec3 n = normalize(pos - bc);
    float ph = bi*1.7;
    vec2 w = vec2(sin(t*0.4*(0.5 + hash1(bi)) + ph), cos(t*0.33 + ph*1.3))*0.7*uP[3];
    float j = floor(uKickN);
    w += (vec2(hash1(bi + j*3.1), hash1(bi*2.0 + j*1.7)) - 0.5)*1.6*uP[6];
    vec3 look = normalize(vec3(w - bc.xy*0.08, -1.0));
    float ang = acos(clamp(dot(n, look), -1.0, 1.0));
    float irisA = 0.40 + 0.12*hash1(bi*4.0);
    float rr = ang/irisA;
    vec3 up = abs(look.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0);
    vec3 tx = normalize(cross(up, look)), ty = cross(look, tx);
    float th = atan(dot(n, ty), dot(n, tx));
    float k = hash1(bi*9.3);
    vec3 ic = k < 0.3 ? vec3(0.30, 0.38, 0.20) : k < 0.5 ? vec3(0.62, 0.38, 0.10) : k < 0.8 ? vec3(0.27, 0.28, 0.28) : vec3(0.32, 0.42, 0.36);
    // iris colour changes: while touching another eye / with each gathering / every beat
    float ev = cm == 2 ? cyc + step(0.5, ph) : cm == 3 ? floor(uBeats) : 0.0;
    float hk = hash1(bi*7.7 + ev*13.1);
    vec3 alt = uP[12] < 0.5 ? (hk < 0.25 ? vec3(0.30, 0.38, 0.20) : hk < 0.5 ? vec3(0.62, 0.38, 0.10) : hk < 0.75 ? vec3(0.20, 0.30, 0.45) : vec3(0.32, 0.42, 0.36))
                           : hsv(hk, 0.8, 0.75);
    if(cm == 1) ic = mix(ic, uP[12] < 0.5 ? vec3(0.62, 0.38, 0.10) : hsv(hash1(bi*3.3 + 5.0), 0.85, 0.8), touch);
    else if(cm >= 2 && (cm == 3 || ev > 0.0)) ic = alt;
    float fib = noise(vec2(th*9.0, rr*3.0 + bi))*0.55 + noise(vec2(th*38.0, rr*7.0 + bi))*0.45;
    vec3 iris = ic*(0.45 + 0.95*fib)*(0.65 + 0.55*rr);
    iris += ic*0.6*smoothstep(0.38, 0.5, rr)*smoothstep(0.7, 0.52, rr);
    iris *= mix(1.0, 0.25, smoothstep(0.8, 1.0, rr));
    float pr = 0.34 + 0.05*sin(t*0.7 + bi) + uBass*0.12*uP[8];
    vec3 eyeC = mix(vec3(0.015), iris, smoothstep(pr - 0.02, pr + 0.04, rr));
    vec3 scl = vec3(0.94, 0.85, 0.87);
    vec2 vq = vec2(th*2.2, ang*2.6) + bi*3.0;
    float v1 = abs(fbm(vq)*2.0 - 1.0), v2 = abs(fbm(vq*2.3 + 7.0)*2.0 - 1.0);
    float vein = ((1.0 - smoothstep(0.0, 0.05, v1)) + 0.6*(1.0 - smoothstep(0.0, 0.035, v2)))*smoothstep(1.15, 2.2, rr);
    scl = mix(scl, vec3(0.72, 0.16, 0.2), clamp(vein, 0.0, 1.0)*uP[4]*0.75);
    scl *= mix(vec3(1.0), vec3(0.93, 0.78, 0.84), smoothstep(1.4, 2.8, ang));
    scl *= 0.92 + 0.08*fbm(n.xy*6.0 + bi);
    vec3 base = mix(eyeC, scl, smoothstep(0.98, 1.08, rr));
    vec3 ld = normalize(vec3(-0.3, 0.8, -0.5));
    float dif = 0.5 + 0.5*max(dot(n, ld), 0.0);
    vec3 hv = normalize(ld - rd);
    float spec = pow(max(dot(n, hv), 0.0), 90.0)*0.9 + pow(max(dot(n, hv), 0.0), 12.0)*0.06;
    col = base*dif*(0.78 + 0.22*n.y) + spec;
    col = mix(col, col*0.7, pow(1.0 - max(dot(n, -rd), 0.0), 3.0));
    col = mix(col, sky, smoothstep(7.0, 18.0, best)*0.75);
  }
  col += (grainN(gl_FragCoord.xy) - 0.5)*0.1*uP[7];
  fragColor = vec4(vign(col, 0.5), 1.0); }`),
  },

  // ------------------------------------------------------------------ 2. Point-cloud passage
  {
    id: 'v_pcwalk', name: 'Point Cloud Passage',
    params: [
      P('speed', 'Walk speed', 0, 2, 0.5), P('dens', 'Point density', 2, 20, 9), P('fog', 'Fog', 0, 2, 1),
      P('lines', 'Floor lines', 0, 2, 1), P('ring', 'Light ring', 0, 2, 1), P('sway', 'Camera sway', 0, 2, 1),
      P('dust', 'Floating dust', 0, 2, 1), P('bright', 'Brightness', 0, 3, 1.2), P('kick', 'Flash on kick', 0, 2, 0.6),
    ],
    frag: F(`
float dots(vec2 uv, float den, float fp, float sd){
  vec2 g = uv*den; vec2 id = floor(g); vec2 f = fract(g) - 0.5 - (vec2(hash2(id, sd), hash2(id, sd + 3.0)) - 0.5)*0.7;
  float d = length(f)/den; float r = 0.010; float w = max(fp, r);
  return (1.0 - smoothstep(w*0.4, w, d))*(r*r)/(w*w)*(0.35 + 0.9*hash2(id, sd + 9.0)); }
void main(){
  vec2 p = centered();
  float t = uTime*uP[0];
  float sw = uP[5];
  vec3 ro = vec3(sin(uTime*0.13)*0.35*sw, -0.15 + 0.15*sin(uTime*0.21)*sw, t*2.0);
  vec3 rd = normalize(vec3(p*0.75, 1.0));
  rd.xz *= rot(sin(uTime*0.11)*0.45*sw); rd.xy *= rot(sin(uTime*0.07)*0.5*sw);
  float W = 1.4, Y0 = -1.0, Y1 = 1.7, tb = 1e9; vec2 uv = vec2(0.0); float kind = 0.0; float cs = 1.0;
  if(rd.y < 0.0){ float tt = (Y0 - ro.y)/rd.y; if(tt < tb){ tb = tt; vec3 h = ro + rd*tt; uv = h.xz; kind = 0.0; cs = -rd.y; } }
  if(rd.y > 0.0){ float tt = (Y1 - ro.y)/rd.y; if(tt < tb){ tb = tt; vec3 h = ro + rd*tt; uv = h.xz; kind = 1.0; cs = rd.y; } }
  if(rd.x > 0.0){ float tt = (W - ro.x)/rd.x; if(tt < tb){ tb = tt; vec3 h = ro + rd*tt; uv = h.yz; kind = 2.0; cs = rd.x; } }
  if(rd.x < 0.0){ float tt = (-W - ro.x)/rd.x; if(tt < tb){ tb = tt; vec3 h = ro + rd*tt; uv = h.yz; kind = 3.0; cs = -rd.x; } }
  float fp = tb*PX()*0.75/max(cs, 0.12);
  float fog = exp(-tb*0.08*uP[2]);
  float v = dots(uv, uP[1], fp, kind)*1.6 + dots(uv*1.7 + 3.1, uP[1], fp, kind + 5.0)*0.8;
  float kk = kickE(5.0)*uP[8];
  if(kind < 0.5){
    float dl = abs(fract(uv.x*3.0 + 0.5) - 0.5)/3.0;
    float dotted = 0.4 + 0.6*step(0.35, hash(vec2(floor(uv.y*25.0), floor(uv.x*3.0 + 0.5))));
    v += lineA(dl, max(fp*0.6, 0.004))*0.7*uP[3]*dotted*(1.0 + kk);
  } else if(kind > 1.5){
    float zz = uv.y*2.5; float id = floor(zz);
    float on = step(hash1(id*7.7 + kind), 0.35);
    float dz = abs(fract(zz) - 0.5 - (hash1(id*3.3) - 0.5)*0.6)/2.5;
    float streak = lineA(dz, max(fp*0.5, 0.003))*on*(0.5 + 0.5*noise(vec2(uv.x*6.0, id)));
    v += streak*0.9*(1.0 + kk);
  }
  vec3 col = vec3(1.0, 0.97, 0.92)*v*fog;
  // light ring
  float zr = (floor(ro.z/18.0) + 1.0)*18.0;
  if(rd.z > 0.0){
    float tt = (zr - ro.z)/rd.z;
    if(tt < tb){
      vec3 q = ro + rd*tt; vec2 c = vec2(0.0, 0.25);
      float a = atan(q.y - c.y, q.x - c.x);
      float R = 1.0 + 0.08*noise(vec2(a*6.0, uTime));
      float dd = abs(length(q.xy - c) - R);
      float fq = tt*PX()*0.8;
      float ring = exp(-dd/(0.02 + fq))*(0.5 + 0.8*noise(vec2(a*30.0, uTime*2.0)));
      float spikes = step(0.82, hash(vec2(floor(a*90.0), 1.0)))*exp(-max(length(q.xy - c) - R, 0.0)*6.0)*step(R, length(q.xy - c))*exp(-abs(fract(a*90.0/TAU*TAU) - 0.5)*4.0);
      col += vec3(1.0, 0.96, 0.9)*(ring*1.6 + spikes*0.4)*uP[4]*exp(-tt*0.06)*(1.0 + uBass);
    }
  }
  // floating dust / stars
  for(int l = 0; l < 3; l++){
    float s = 60.0 + float(l)*70.0;
    vec2 g = (p + vec2(sin(uTime*0.05 + float(l)), uTime*0.02*float(l + 1)))*s;
    vec2 id = floor(g); vec2 f = fract(g) - 0.5;
    float on = step(0.985, hash2(id, float(l)));
    col += on*(1.0 - smoothstep(0.0, 0.25, length(f)))*0.6*uP[6]*(0.6 + 0.4*sin(uTime*3.0 + hash2(id, 4.0)*20.0));
  }
  col *= uP[7]*(1.0 + kk*0.5);
  col = 1.0 - exp(-col*1.4);
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 3. Overgrown (dark garden, ferns, mushrooms, light streaks)
  {
    id: 'v_overgrown', name: 'Overgrown Garden (dark ferns + light streaks)',
    params: [
      P('density', 'Plant density', 0.2, 1, 0.75), P('spin', 'Camera spin', -1, 1, 0.15), P('zoom', 'Zoom', 0.5, 2, 1),
      P('green', 'Green glow', 0, 1, 0.6), P('streaks', 'Light streaks', 0, 2, 1), P('panel', 'Light panel on beat', 0, 1, 0.6),
      P('shrooms', 'Mushrooms', 0, 1, 0.6), P('hud', 'HUD marks', 0, 1, 0.6), P('bright', 'Brightness', 0, 2, 1),
    ],
    frag: F(`
float leaf(vec2 p, vec2 a, vec2 b, float w){ vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba)/dot(ba, ba), 0.0, 1.0); return length(pa - ba*h) - w*sin(h*3.1416); }
// one fern sprig: local coords, stem along +x of length L
float fern(vec2 q, float L, float sd){
  float d = 1e3;
  if(q.x > -0.02 && q.x < L) d = abs(q.y + 0.04*sin(q.x*6.0 + sd)) - 0.006;
  float sp = L/9.0;
  float j = clamp(floor(q.x/sp), 0.0, 8.0);
  for(int k = 0; k < 2; k++){
    float jj = j + float(k);
    if(jj > 8.0) break;
    float x0 = jj*sp; float l = (0.5 - 0.4*jj/9.0)*L*0.45;
    vec2 a = vec2(x0, 0.0);
    d = min(d, leaf(q, a, a + vec2(l*0.55, l), l*0.22));
    d = min(d, leaf(q, a, a + vec2(l*0.55, -l), l*0.22));
  }
  return d; }
void main(){
  vec2 p = centered()*uP[2];
  float t = uTime;
  vec3 col = vec3(0.0);
  float px = PX()*uP[2];
  for(int l = 0; l < 6; l++){
    float fl = float(l);
    float sc = 0.55 + fl*0.45;
    vec2 q = rot(t*0.05*uP[1]*(1.0 + fl*0.3) + fl)*p;
    q *= sc; q += vec2(fl*3.7, t*0.03*fl);
    vec2 id = floor(q); vec2 f = fract(q) - 0.5;
    float depth = (fl + 1.0)/6.0;
    for(int n = 0; n < 2; n++){
      vec2 o = vec2(float(n)*0.5, float(n)*0.37);
      vec2 cid = floor(q + o); vec2 cf = fract(q + o) - 0.5;
      float h = hash2(cid, fl + float(n)*11.0);
      if(h > uP[0]) continue;
      vec2 lq = rot(h*TAU + sin(t*0.4 + h*10.0)*0.08)*(cf + vec2(0.3, 0.0));
      float d = fern(lq, 0.75, h*20.0)/sc;
      float a = 1.0 - smoothstep(0.0, px*1.5, d);
      float g = hash2(cid, 7.0 + fl);
      vec3 c = g < 0.35 ? mix(vec3(0.35, 0.6, 0.15), vec3(0.75, 1.0, 0.4), noise(cid + t*0.2))*uP[3] + 0.05 : vec3(0.45, 0.52, 0.6)*(0.5 + 0.6*g);
      c *= 0.12 + 0.88*depth*depth;
      c *= 0.55 + 0.6*clamp(lq.y*3.0 + 0.5, 0.0, 1.0);
      c *= 0.5 + 0.7*noise(cid*0.7 + t*0.3);
      col = mix(col, c, a);
    }
    // mushrooms: dotted caps
    float mh = hash2(id, 40.0 + fl);
    if(mh < 0.08*uP[6]){
      vec2 mc = f - (vec2(hash2(id, 41.0), hash2(id, 42.0)) - 0.5)*0.5;
      float r = 0.12 + 0.12*hash2(id, 43.0);
      float d = length(mc*vec2(1.0, 1.25)) - r;
      vec2 dg = fract(mc*28.0) - 0.5;
      float dt = 0.75 + 0.25*step(0.3, length(dg));
      float sh = 0.6 + 0.4*clamp(-mc.y/r + 0.4, 0.0, 1.0);
      vec3 mcol = mix(vec3(0.75, 0.8, 0.86), vec3(0.95), step(0.5, mh/(0.08*uP[6] + 1e-3)))*sh*dt*(0.35 + 0.65*depth);
      col = mix(col, mcol, 1.0 - smoothstep(-px*sc, px*sc, d*1.0));
      col = mix(col, mcol*0.8, lineA(abs(mc.x), px*sc*1.2)*step(mc.y, 0.0)*step(-r*2.2, mc.y));
    }
  }
  // dotted light streaks (diagonal, moving)
  float burst = 0.4 + 0.6*smoothstep(0.0, 1.0, sin(uBeats*0.25*PI)*0.5 + 0.5);
  vec2 r = rot(0.35)*p;
  float row = floor(r.y*14.0);
  float on = step(hash1(row*3.17 + floor(uBeats/8.0)), 0.28);
  float dy = abs(fract(r.y*14.0) - 0.5)/14.0;
  float dd = abs(fract(r.x*55.0 - t*(2.0 + 4.0*hash1(row))) - 0.5);
  col += vec3(0.85, 0.9, 1.0)*on*lineA(dy, PX()*1.4)*(1.0 - smoothstep(0.1, 0.3, dd))*uP[4]*burst*(0.6 + 0.6*uHigh);
  // light panel (3x3) on beat
  float pk = kickE(2.0)*step(mod(uKickN, 4.0), 0.5)*uP[5];
  if(pk > 0.01){
    vec2 g = p/0.11; vec2 gi = clamp(floor(g + 1.5), 0.0, 2.0);
    vec2 gf = g + 1.5 - gi - 0.5;
    float inside = step(abs(g.x), 1.5)*step(abs(g.y), 1.5);
    float tile = 1.0 - smoothstep(0.34, 0.4, max(abs(gf.x), abs(gf.y)));
    col += (vec3(0.85, 0.92, 1.0)*tile*inside*1.4 + vec3(0.4, 0.5, 0.7)*exp(-length(p)*5.0))*pk;
  }
  // HUD marks
  float hs = floor(uBeats/4.0);
  vec2 hc = (vec2(hash1(hs*1.3), hash1(hs*2.7)) - 0.5)*vec2(1.2, 1.0);
  float hd = abs(length(p - hc) - 0.05);
  float hx = min(abs((p - hc).x), abs((p - hc).y));
  col += vec3(0.8)*(lineA(hd, PX()*0.6) + lineA(hx, PX()*0.5)*step(length(p - hc), 0.03))*uP[7]*0.7;
  col *= uP[8];
  fragColor = vec4(vign(col, 0.9), 1.0); }`),
  },

  // ------------------------------------------------------------------ 4. Glitch columns
  {
    id: 'v_glitchcol', name: 'Glitch Columns (black, white smears)',
    params: [
      P('cuts', 'Cuts per beat', 0.25, 4, 1), P('cols', 'Columns', 0, 4, 2, { int: true }), P('bars', 'Horizontal bars', 0, 1, 0.5),
      P('blocks', 'Noise blocks', 0, 1, 0.5), P('color', 'Teal / red accents', 0, 1, 0.5), P('grain', 'Grain', 0, 1, 0.5),
      P('cross', 'Cross shapes', 0, 1, 0.3), P('bright', 'Brightness', 0, 2, 1),
    ],
    frag: F(`
void main(){
  vec2 p = centered(); float asp = uRes.x/uRes.y;
  float seg = floor(uBeats*uP[0] + uTime*0.0);
  float s = hash1(seg*13.1 + 1.0);
  vec3 col = vec3(0.0);
  vec2 fc = gl_FragCoord.xy;
  int NC = int(uP[1] + 0.5);
  for(int i = 0; i < 4; i++){
    if(i >= NC) break;
    float fi = float(i);
    float cx = (hash1(s*7.0 + fi) - 0.5)*asp*1.7;
    float w = 0.015 + 0.3*pow(hash1(s*3.0 + fi*5.0), 2.0);
    float dx = (p.x - cx)/w;
    if(abs(dx) < 1.2){
      float tex = noise(vec2(p.x*90.0/max(w*4.0, 0.3), p.y*2.0 + s*10.0 + uTime*0.6))*0.6 + noise(vec2(p.x*400.0, p.y*8.0 + s))*0.4;
      float v = smoothstep(0.35 - 0.3*hash1(s + fi), 0.7, tex)*(1.0 - smoothstep(0.7, 1.2, abs(dx)));
      v *= smoothstep(-1.1, -0.5 + hash1(fi + s*2.0)*0.4, p.y)*smoothstep(1.1, 0.4 - hash1(fi + s)*0.4, p.y) + step(0.6, hash1(fi*9.0 + s));
      float edge = step(0.94, hash(vec2(floor(fc.y/2.0), fi + s)))*step(0.85, abs(dx));
      col += vec3(v + edge*0.8);
      if(hash1(s*5.0 + fi) < uP[6]){   // cross bar
        float cy = (hash1(s*11.0 + fi) - 0.5)*1.2;
        float hb = step(abs(p.y - cy), 0.04 + 0.05*hash1(fi + s*3.0))*step(abs(p.x - cx), w*2.5);
        col += vec3(hb)*(0.6 + 0.4*noise(vec2(p.x*80.0, p.y*20.0)));
      }
    }
  }
  // horizontal bars
  float row = floor((p.y + 1.0)*30.0);
  float hr = hash(vec2(row, s*17.0));
  if(hr < uP[2]*0.35){
    float a = (hash(vec2(row, s + 1.0)) - 0.5)*asp*2.0, b = a + hash(vec2(row, s + 2.0))*asp*1.2;
    float on = step(a, p.x)*step(p.x, b);
    float ty = hash(vec2(row, s + 3.0));
    vec3 c = ty < 0.5 ? vec3(0.55) : ty < 0.5 + 0.25*uP[4] ? vec3(0.15, 0.45, 0.4) : ty < 0.5 + 0.4*uP[4] ? vec3(0.45, 0.12, 0.18) : vec3(0.85);
    float thin = step(fract((p.y + 1.0)*30.0), 0.35 + 0.6*hash(vec2(row, s + 4.0)));
    col += c*on*thin*(0.6 + 0.4*noise(vec2(p.x*200.0, row)));
  }
  // noise blocks
  vec2 bid = floor(fc/vec2(18.0, 6.0));
  float bh = hash2(bid, s*3.3);
  if(bh < uP[3]*0.08){
    float tx = hash2(floor(fc/vec2(3.0, 2.0)), s);
    col += mix(vec3(0.7), vec3(0.2, 0.6, 0.55), step(0.7, hash2(bid, s + 2.0))*uP[4])*step(0.45, tx)*0.6;
  }
  // dust specks
  col += step(0.9985, grainN(fc))*0.6;
  col += (grainN(fc*1.3) - 0.5)*0.08*uP[5];
  col *= uP[7]*(0.85 + 0.3*kickE(6.0));
  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0); }`),
  },

  // ------------------------------------------------------------------ 5. Red ink fall
  {
    id: 'v_redink', name: 'Red Ink Fall (smoke, shards, bokeh)',
    params: [
      P('speed', 'Flow speed', 0, 2, 0.6), P('tendrils', 'Ink tendrils', 0, 2, 1), P('smoke', 'Smoke', 0, 2, 1),
      P('burst', 'Light burst', 0, 2, 0.8), P('shards', 'Shards on kick', 0, 2, 1), P('orbs', 'Bokeh orbs', 0, 2, 1),
      P('hue', 'Colour', 0, 1, 0.0), P('grain', 'Grain', 0, 1, 0.5),
    ],
    frag: F(`
void main(){
  vec2 p = centered(); float t = uTime*uP[0];
  vec2 q = p*1.1; q.y += t*0.12;
  vec2 w = vec2(fbm(q*1.4 + vec2(t*0.1, 0.0)), fbm(q*1.4 + vec2(5.2, -t*0.08)));
  float f = fbm(q*2.0 + w*2.8);
  float f2 = fbm(q*4.0 + w*4.0 + 11.0);
  float tend = ((1.0 - smoothstep(0.0, 0.035, abs(f - 0.52))) + 0.7*(1.0 - smoothstep(0.0, 0.025, abs(f2 - 0.5))))*smoothstep(0.3, 0.6, fbm(q*0.8 + 3.0));
  float smoke = smoothstep(0.5, 0.95, f)*0.45;
  float lum = 0.18 + 0.25*exp(-length(p)*1.2);
  lum += smoke*uP[2]*0.6 - tend*0.35*uP[1];
  float edge = (1.0 - smoothstep(0.0, 0.012, abs(f - 0.6)))*0.6*uP[1];
  lum += edge;
  // light burst (moves around, flares on drops)
  vec2 bc = vec2(0.5*sin(uTime*0.13), 0.55 + 0.2*cos(uTime*0.17));
  float bl = exp(-length((p - bc)*vec2(0.7, 1.4))*1.6)*(0.25 + 1.2*kickE(3.0) + uDrop)*uP[3];
  lum += bl*(0.6 + 0.6*fbm(p*3.0 + t*0.3));
  // bokeh orbs
  for(int i = 0; i < 18; i++){
    float fi = float(i);
    vec2 c = vec2((hash1(fi*3.3) - 0.5)*3.6, mod(hash1(fi*7.1)*2.6 + uTime*0.04*(0.5 + hash1(fi)), 2.6) - 1.3);
    float r = 0.008 + 0.03*hash1(fi*5.5);
    float d = length(p - c);
    lum += (smoothstep(r, r*0.5, d)*0.9 + exp(-d/(r*3.0))*0.25)*uP[5]*(0.5 + 0.5*sin(uTime*2.0 + fi));
  }
  // shards fly out on the kick
  float age = uKick;
  if(age < 1.2){
    float kb = floor(uKickN);
    for(int i = 0; i < 26; i++){
      float fi = float(i);
      float a = hash1(fi*1.7 + kb)*TAU;
      vec2 dir = vec2(cos(a), sin(a));
      vec2 c = dir*(0.1 + age*(0.8 + 1.6*hash1(fi*3.1 + kb)));
      vec2 lq = rot(a + age*hash1(fi)*4.0)*(p - c);
      float L = 0.03 + 0.07*hash1(fi*2.2 + kb), Wd = 0.004 + 0.01*hash1(fi*4.4);
      float d = sdBox(lq, vec2(L, Wd));
      lum += (1.0 - smoothstep(0.0, PX()*1.5, d))*(1.0 - age/1.2)*uP[4]*1.2;
    }
  }
  lum += (grainN(gl_FragCoord.xy) - 0.5)*0.12*uP[6 + 1];
  lum = max(lum, 0.0);
  vec3 dk = vec3(0.12, 0.0, 0.01), md = vec3(0.62, 0.03, 0.06), hi = vec3(1.0, 0.86, 0.82);
  vec3 col = lum < 0.5 ? mix(dk, md, lum*2.0) : mix(md, hi, clamp((lum - 0.5)*1.4, 0.0, 1.0));
  col = hueShiftV(col, uP[6]);
  fragColor = vec4(vign(col, 0.6), 1.0); }`).replace('void main(){', 'vec3 hueShiftV(vec3 c, float h){ if(h < 0.001) return c; float l = dot(c, vec3(0.3, 0.59, 0.11)); vec3 k = hsv(h, 1.0, 1.0); return mix(vec3(l), k*l*2.2, 0.85) + max(c - 0.8, 0.0); }\nvoid main(){'),
  },

  // ------------------------------------------------------------------ 6. Hair sphere with HUD
  {
    id: 'v_hairsphere', name: 'Resonance Sphere (hair strands + HUD)',
    params: [
      P('size', 'Sphere size', 0.15, 0.7, 0.36), P('hair', 'Hair length', 0, 2, 1), P('dens', 'Hair density', 0.2, 1, 0.75),
      P('swirl', 'Surface swirl', 0, 2, 1), P('hud', 'HUD lines', 0, 1, 0.8), P('ui', 'Bottom UI', 0, 1, 0.8),
      P('bass', 'Bass push', 0, 2, 1), P('flash', 'Flash on kick', 0, 2, 0.8),
    ],
    frag: F(`
void main(){
  vec2 p = centered() - vec2(0.0, 0.08); float t = uTime;
  float R = uP[0]*(1.0 + uBass*0.12*uP[6]);
  float r = length(p), a = atan(p.y, p.x);
  vec3 col = vec3(0.0);
  float px = PX();
  // hair: 3 layers of radial strands
  float hairL = R*1.6*uP[1]*(1.0 + uBass*0.6*uP[6] + kickE(4.0)*0.4);
  for(int l = 0; l < 3; l++){
    float N = 160.0*pow(3.0, float(l));
    float aa = a + sin(r*6.0 + float(l))*0.05*(r - R)/R;
    float id = floor(aa/TAU*N); float fa = fract(aa/TAU*N);
    float h = hash1(id*1.37 + float(l)*7.0);
    if(h > uP[2]) continue;
    float len = hairL*(0.25 + pow(hash1(id*3.1 + float(l)), 2.0)*1.5)*(1.0 - 0.3*float(l)/3.0);
    float off = (hash1(id*5.7) - 0.5)*0.6;
    float dang = abs(fa - 0.5 - off*0.3)*TAU/N*r;
    float u = (r - R*0.9)/len;
    if(u > 0.0 && u < 1.0){
      float lw = px*(0.45 + 0.3*(1.0 - u));
      col += vec3(lineA(dang, lw)*(1.0 - u)*(0.25 + 0.6*hash1(id*9.1))*(1.2 - 0.3*float(l)));
    }
  }
  // sphere
  if(r < R){
    float z = sqrt(R*R - r*r); vec3 n = vec3(p, z)/R;
    vec2 sp = rot(r/R*3.0*uP[3] + t*0.2)*n.xy;
    float tex = fbm(sp*5.0 + t*0.15) ;
    float strands = 0.5 + 0.5*sin(atan(sp.y, sp.x)*40.0 + tex*12.0);
    float lit = 0.25 + 0.75*max(dot(n, normalize(vec3(-0.4, 0.5, 0.8))), 0.0);
    vec3 sc = vec3(0.18 + 0.4*tex*strands)*lit;
    sc += vec3(0.6)*pow(1.0 - n.z, 3.0)*0.6;
    float hole = smoothstep(0.035, 0.02, length(p - vec2(-R*0.25, R*0.05)));
    sc = mix(sc, vec3(0.0), hole);
    col = mix(col, sc, smoothstep(R, R - px*2.0, r));
  }
  col += vec3(0.7)*exp(-abs(r - R)/(px*3.0))*0.4;
  // HUD ellipses + long lines
  for(int i = 0; i < 4; i++){
    float fi = float(i);
    vec2 q = rot(t*0.05*(fi + 1.0) + fi*1.3)*p;
    vec2 rad = vec2(0.5 + 0.35*hash1(fi*3.0), 0.25 + 0.4*hash1(fi*5.0));
    float d = abs(length(q/rad) - 1.0)*min(rad.x, rad.y);
    col += vec3(0.85)*lineA(d, px*0.5)*uP[4]*0.8;
  }
  for(int i = 0; i < 7; i++){
    float fi = float(i); float seg = floor(uBeats/8.0);
    vec2 o = (vec2(hash1(fi + seg*3.1), hash1(fi*2.0 + seg)) - 0.5)*1.4;
    float an = hash1(fi*7.0 + seg)*PI + t*0.02;
    vec2 nn = vec2(-sin(an), cos(an));
    float d = abs(dot(p - o, nn));
    col += vec3(0.8)*lineA(d, px*0.4)*uP[4]*0.6;
  }
  // bottom UI
  vec2 u = p - vec2(0.0, -0.78);
  if(abs(u.y) < 0.12 && abs(u.x) < 0.75){
    float bx = floor((u.x + 0.75)/0.07);
    vec2 bq = vec2(mod(u.x + 0.75, 0.07) - 0.035, u.y - 0.07);
    float box = abs(sdBox(bq, vec2(0.012))) ;
    col += vec3(0.8)*lineA(box, px*0.6)*step(bx, 6.0)*uP[5];
    float wv = texture(uWave, vec2((u.x + 0.75)/1.5, 0.5)).r - 0.5;
    col += vec3(0.85)*lineA(abs(u.y + 0.02 - wv*0.08), px*0.6)*step(0.0, u.x + 0.75)*step(u.x, 0.0)*uP[5];
    col += vec3(0.6)*lineA(abs(u.y + 0.09), px*0.5)*step(fract(u.x*40.0), 0.5)*uP[5];
    float frame = min(abs(abs(u.x) - 0.75), abs(abs(u.y) - 0.12));
    col += vec3(0.7)*lineA(frame, px*0.6)*step(0.65, abs(u.x))*uP[5];
  }
  col *= 1.0 + kickE(6.0)*uP[7];
  col = 1.0 - exp(-col*1.6);
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 7. Pathfinder core
  {
    id: 'v_core', name: 'Pathfinder Core (icy core + light streaks)',
    params: [
      P('size', 'Core size', 0.05, 0.4, 0.14), P('rays', 'Streaks', 4, 60, 34, { int: true }), P('len', 'Streak length', 0.2, 2, 1),
      P('speed', 'Speed', 0, 3, 1), P('curl', 'Curl', 0, 1, 0.35), P('hue', 'Core colour', 0, 1, 0.5), P('glow', 'Glow', 0, 2, 1),
      P('kick', 'Big streak on kick', 0, 2, 1),
    ],
    frag: F(`
void main(){
  vec2 p = centered(); float t = uTime*uP[3];
  float R = uP[0]*(1.0 + uBass*0.3);
  float r = length(p), a = atan(p.y, p.x);
  vec3 bg = mix(vec3(0.06, 0.05, 0.08), vec3(0.11, 0.09, 0.14), exp(-r*1.2));
  vec3 col = bg;
  vec3 cc = hsv(uP[5], 0.35, 1.0);
  // core
  float cr = r/R;
  if(cr < 1.4){
    vec3 n = vec3(p/R, sqrt(max(1.0 - cr*cr, 0.0)));
    float f = fbm3(n*3.5 + vec3(0.0, 0.0, uTime*0.3));
    float vein = 1.0 - smoothstep(0.0, 0.07, abs(f - 0.5));
    float vein2 = 1.0 - smoothstep(0.0, 0.05, abs(fbm3(n*7.0 - uTime*0.2) - 0.5));
    float body = smoothstep(1.05, 0.7, cr);
    col += cc*(vein*1.2 + vein2*0.6)*body*(0.8 + uLevel);
    col += cc*0.35*body*(0.3 + 0.7*f);
  }
  col += cc*exp(-max(r - R*0.8, 0.0)/(R*0.6))*0.5*uP[6];
  // streaks
  int N = int(uP[1] + 0.5);
  vec3 sc = vec3(0.85, 0.82, 1.0);
  for(int i = 0; i < 60; i++){
    if(i >= N) break;
    float fi = float(i);
    float base = hash1(fi*3.7)*TAU + sin(uTime*0.2 + fi)*0.1;
    float ang = base + (r - R)*uP[4]*(hash1(fi*9.0) - 0.5)*2.0;
    float da = abs(mod(a - ang + PI, TAU) - PI)*r;
    float L = (0.3 + 1.2*hash1(fi*5.1))*uP[2];
    float ph = fract(t*(0.15 + 0.3*hash1(fi*2.3)) + hash1(fi));
    float head = R + ph*L*1.6;
    float u = (head - r)/(L*0.6);
    if(u > 0.0 && u < 1.0 && r > R*0.8){
      float wdt = PX()*(0.6 + 2.0*hash1(fi*4.0))*(1.0 + (r - R)*2.0);
      float v = (1.0 - smoothstep(wdt*0.3, wdt, da))*(1.0 - u)*smoothstep(0.0, 0.1, u);
      col += sc*v*(0.5 + 1.2*hash1(fi*8.8))*(1.0 + uHigh);
      col += sc*exp(-da/(wdt*6.0))*(1.0 - u)*0.08*uP[6];
    }
  }
  // big streak on kick
  float kb = floor(uKickN);
  float age = uKick;
  if(age < 0.8){
    float ang = hash1(kb*3.3)*TAU;
    float da = abs(mod(a - ang + PI, TAU) - PI)*r;
    float head = R + age*2.5;
    float u = (head - r)/0.9;
    float w = 0.02*(1.0 - age);
    if(u > 0.0 && u < 1.0) col += vec3(0.95, 0.9, 1.0)*(1.0 - smoothstep(w*0.2, w, da))*(1.0 - u)*(1.0 - age/0.8)*2.0*uP[7];
  }
  col = 1.0 - exp(-col*1.3);
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 8. ASCII glitch
  {
    id: 'v_ascii', name: 'ASCII Glitch',
    params: [
      P('cell', 'Character size (px)', 4, 20, 8, { int: true }), P('speed', 'Motion', 0, 2, 0.6), P('glitch', 'Row glitch', 0, 1, 0.5),
      P('blocks', 'Dark blocks', 0, 1, 0.4), P('contrast', 'Contrast', 0.3, 3, 1.4), P('hue', 'Tint', 0, 1, 0.33),
      P('tint', 'Tint amount', 0, 1, 0.15), P('shape', 'Shape', 0, 2, 1),
    ],
    frag: F(`
const int GL[10] = int[10](0, 4, 131200, 14336, 1016800, 4357252, 22511061, 11512810, 29342715, 33421311);
float glyph(int k, vec2 f){ ivec2 b = ivec2(floor(f*5.0)); if(b.x < 0 || b.y < 0 || b.x > 4 || b.y > 4) return 0.0; return float((GL[k] >> (b.y*5 + b.x)) & 1); }
float scene(vec2 q, float t){
  float v = fbm(q*1.5 + vec2(t*0.2, -t*0.1))*0.6;
  vec2 c = vec2(0.25*sin(t*0.3), 0.1*cos(t*0.27));
  float head = smoothstep(0.55, 0.2, length((q - c)*vec2(1.3, 1.0)));
  float eyes = smoothstep(0.1, 0.04, length(vec2(abs(q.x - c.x) - 0.16, q.y - c.y - 0.08)));
  float mouth = smoothstep(0.05, 0.02, abs(q.y - c.y + 0.2 + 0.03*sin(q.x*20.0)))*step(abs(q.x - c.x), 0.15);
  v += head*0.8*uP[7] - (eyes + mouth)*0.7*uP[7];
  v += 0.3*sin(q.y*3.0 + t)*sin(q.x*2.0 - t*0.7);
  return v; }
void main(){
  vec2 fc = gl_FragCoord.xy;
  float cs = uP[0];
  vec2 cid = floor(fc/vec2(cs*0.62, cs));
  float seg = floor(uTime*6.0);
  // row glitch
  float rowJ = hash(vec2(cid.y, seg));
  if(rowJ < uP[2]*0.15) cid.x += floor((hash(vec2(cid.y, seg + 1.0)) - 0.5)*40.0);
  vec2 cuv = cid*vec2(cs*0.62, cs)/uRes.y*2.0 - vec2(uRes.x/uRes.y, 1.0);
  float L = scene(cuv, uTime*uP[1]);
  L = clamp((L - 0.25)*uP[4], 0.0, 1.0);
  float bb = hash(floor(cid/vec2(14.0, 4.0)) + seg*0.1);
  if(bb < uP[3]*0.15) L *= 0.15;
  L *= 0.85 + 0.3*hash(cid + seg);
  int k = int(clamp(L*9.99, 0.0, 9.0));
  vec2 f = fract(fc/vec2(cs*0.62, cs));
  f = (f - vec2(0.1, 0.1))/vec2(0.8, 0.8);
  float g = glyph(k, f);
  vec3 col = vec3(g*(0.35 + 0.75*L));
  col = mix(col, col*hsv(uP[5], 0.6, 1.3), uP[6]);
  // white bars + small red patch
  float wb = step(0.997, hash(vec2(cid.y, floor(uTime*3.0))));
  col += vec3(0.7)*wb*step(0.5, f.y);
  col *= 0.9 + 0.2*kickE(8.0);
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 9. String-art creature (mirrored curves with hairs)
  {
    id: 'v_strings', name: 'String Creature (mirrored feather lines)',
    params: [
      P('curves', 'Curves', 4, 40, 34, { int: true }), P('hairs', 'Hairs', 0, 1, 0.8), P('spread', 'Spread', 0.3, 2, 1),
      P('speed', 'Morph speed', 0, 2, 0.5), P('circle', 'Centre circle', 0, 1, 1), P('invert', 'Invert every N beats (0 = off)', 0, 16, 4, { int: true }),
      P('thick', 'Line weight', 0.3, 3, 1), P('bass', 'Bass bloom', 0, 2, 1),
    ],
    frag: F(`
void main(){
  vec2 p = centered(); float t = uTime*uP[3];
  vec2 q = vec2(abs(p.x), p.y);
  float px = PX()*uP[6];
  float ink = 0.0;
  int N = int(uP[0] + 0.5);
  float env = smoothstep(1.25, 0.4, length(p*vec2(0.8, 0.9)/uP[2]));
  for(int i = 0; i < 40; i++){
    if(i >= N) break;
    float fi = float(i);
    float h1 = hash1(fi*1.7), h2 = hash1(fi*3.9), h3 = hash1(fi*7.3);
    // y = c + a*x^2 + b*x  (mirrored)
    float c = (h1 - 0.5)*1.2 + 0.15*sin(t + fi);
    float aa = (h2 - 0.5)*3.0*uP[2] + 0.6*sin(t*0.7 + fi*0.5) + uBass*uP[7]*(h3 - 0.5);
    float bb = (h3 - 0.5)*1.5 + 0.4*cos(t*0.5 + fi);
    float y = c + aa*q.x*q.x + bb*q.x;
    float dy = 2.0*aa*q.x + bb;
    float d = abs(q.y - y)/sqrt(1.0 + dy*dy);
    float range = step(q.x, 0.3 + 0.9*h1*uP[2]);
    ink += lineA(d, px*0.5)*0.55*range;
    // hairs: short ticks on one side of the curve
    float s = q.x*(60.0 + 40.0*h2);
    float side = sign(q.y - y)*sign(h1 - 0.5);
    float tick = 1.0 - smoothstep(0.0, 0.06 + px*20.0, abs(fract(s) - 0.5));
    float hl = 0.03 + 0.05*h3;
    ink += tick*step(d, hl)*step(0.0, side)*(1.0 - d/hl)*0.6*uP[1]*range;
  }
  // arcs (loops)
  for(int i = 0; i < 6; i++){
    float fi = float(i);
    vec2 c = vec2(0.15 + 0.5*hash1(fi*2.1), (hash1(fi*4.3) - 0.5)*1.0 + 0.1*sin(t + fi));
    float r = 0.15 + 0.3*hash1(fi*6.6);
    ink += lineA(abs(length(q - c) - r), px*0.5)*0.5;
  }
  ink *= env;
  if(uP[4] > 0.0) ink += lineA(abs(length(p - vec2(0.0, -0.02)) - 0.13*(1.0 + uBass*0.3)), px*0.9)*uP[4];
  ink = 1.0 - exp(-ink*1.4);
  int NI = int(uP[5] + 0.5);
  float inv = NI > 0 ? mod(floor(uBeats/float(NI)), 2.0) : 0.0;
  vec3 col = inv > 0.5 ? vec3(0.93) - vec3(ink)*0.9 : vec3(ink)*vec3(1.0, 0.98, 0.95);
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 10. Halftone squares
  {
    id: 'v_halftone', name: 'Halftone Squares (pixel blocks)',
    params: [
      P('cells', 'Cells across', 8, 60, 20), P('speed', 'Scroll speed', 0, 2, 0.5), P('blocky', 'Block letters', 0, 1, 0.7),
      OPT('pal', 'Palette', ['Pink / mint on olive', 'Grey on blue', 'White on black', 'Red / cream']), P('outline', 'Outline squares', 0, 1, 0.5),
      P('paper', 'Paper texture', 0, 1, 0.6), P('pulse', 'Beat pulse', 0, 2, 0.8),
    ],
    frag: F(`
void main(){
  vec2 p = centered();
  float t = uTime*uP[1];
  float cn = uP[0]/ (uRes.x/uRes.y);
  vec2 g = p*cn*0.5;
  vec2 id = floor(g); vec2 f = fract(g) - 0.5;
  vec2 sid = id + vec2(floor(t*2.0), 0.0);
  float blk = step(0.5, noise(floor(sid/3.0)*0.61 + floor(t*0.25)*3.7));
  float smooth1 = noise(id*0.09 + vec2(t*0.35, t*0.1));
  float v = mix(smooth1, blk*0.9 + smooth1*0.15, uP[2]);
  v = clamp(v*(1.0 + kickE(4.0)*0.4*uP[6]), 0.0, 1.0);
  float sel = step(0.5, noise(id*0.07 + vec2(-t*0.2, 3.0)));
  int pal = int(uP[3] + 0.5);
  vec3 bg, A, B, I;
  if(pal == 0){ bg = vec3(0.16, 0.15, 0.12); A = vec3(0.95, 0.35, 0.78); B = vec3(0.78, 0.9, 0.78); I = vec3(0.15, 0.55, 0.35); }
  else if(pal == 1){ bg = vec3(0.14, 0.17, 0.88); A = vec3(0.82, 0.8, 0.76); B = vec3(0.14, 0.14, 0.17); I = vec3(0.4, 0.4, 0.42); }
  else if(pal == 2){ bg = vec3(0.02); A = vec3(0.95); B = vec3(0.55); I = vec3(0.1); }
  else { bg = vec3(0.93, 0.89, 0.8); A = vec3(0.85, 0.12, 0.1); B = vec3(0.15, 0.12, 0.1); I = vec3(0.95, 0.6, 0.5); }
  vec3 cc = sel > 0.5 ? A : B;
  float size = mix(0.08, 0.46, v);
  float d = size < 0.17 ? length(f) - size : sdBox(f, vec2(size - 0.06)) - 0.06;
  float e = 1.5*cn*0.5*PX();
  vec3 col = bg;
  float fill = 1.0 - smoothstep(-e, e, d);
  float ol = hash(id + floor(t)) < uP[4]*0.4 && size > 0.2 ? 1.0 : 0.0;
  if(ol > 0.5){
    float ring = 1.0 - smoothstep(0.0, e*1.5, abs(d) - 0.035);
    col = mix(col, cc, ring);
    float inner = 1.0 - smoothstep(-e, e, sdBox(f, vec2(size*0.45)));
    col = mix(col, I, inner*step(0.5, hash(id + 3.0)));
  } else {
    vec3 c2 = cc*(0.85 + 0.15*hash(floor(gl_FragCoord.xy/1.5)));
    col = mix(col, c2, fill);
    col = mix(col, cc*1.15, (1.0 - smoothstep(0.0, e*1.2, abs(d) - 0.01))*0.6*fill);
    col = mix(col, I, (1.0 - smoothstep(-e, e, sdBox(f, vec2(size*0.4))))*step(0.75, hash(id + 7.0))*fill);
  }
  float pn = (grainN(gl_FragCoord.xy) - 0.5)*0.12 + (noise(gl_FragCoord.xy*0.02) - 0.5)*0.08;
  col += pn*uP[5];
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 11. Blue circuit blocks
  {
    id: 'v_bluecircuit', name: 'Blue Circuit Blocks (from above)',
    params: [
      P('zoom', 'Zoom', 0.5, 4, 1.5), P('levels', 'Detail', 1, 6, 5, { int: true }), P('speed', 'Drift', 0, 1, 0.15),
      P('extrude', 'Extrusion lines', 0, 1, 0.6), P('dots', 'White dots', 0, 1, 0.6), P('hue', 'Colour', 0, 1, 0.66),
      P('pulse', 'Zoom pulse on kick', 0, 1, 0.4),
    ],
    frag: F(`
void main(){
  vec2 p = centered();
  float z = uP[0]*(1.0 - kickE(5.0)*0.08*uP[6]);
  vec2 q = p*z + vec2(uTime*uP[2], uTime*uP[2]*0.4);
  vec2 lo = floor(q), hi = lo + 1.0; float cid = hash(lo);
  int LV = int(uP[1] + 0.5);
  float depth = 0.0;
  for(int l = 0; l < 6; l++){
    if(l >= LV) break;
    float h = hash1(cid*13.1 + float(l));
    if(h < 0.12) break;
    float sp = 0.3 + 0.4*hash1(cid*7.7 + float(l));
    if(hash1(cid*3.3 + float(l)) < 0.5){ float m = mix(lo.x, hi.x, sp); if(q.x < m){ hi.x = m; cid += 1.1; } else { lo.x = m; cid += 2.3; } }
    else { float m = mix(lo.y, hi.y, sp); if(q.y < m){ hi.y = m; cid += 3.7; } else { lo.y = m; cid += 4.1; } }
    cid = hash1(cid);
    depth += 1.0;
  }
  vec2 sz = hi - lo; vec2 lq = q - lo;
  float edge = min(min(lq.x, lq.y), min(sz.x - lq.x, sz.y - lq.y));
  float e = PX()*z;
  float gap = 0.012 + 0.02*hash1(cid*2.0);
  vec3 blue = hsv(uP[5], 0.88, 0.95);
  vec3 col = vec3(0.0);
  float fill = smoothstep(gap, gap + e, edge);
  vec3 c = blue*(0.75 + 0.35*hash1(cid*5.0));
  // nested inner rectangle outline
  float inner = abs(edge - gap - 0.03 - 0.06*hash1(cid*8.0));
  c = mix(c, vec3(0.0), (1.0 - smoothstep(0.0, e*1.2, inner))*step(0.4, hash1(cid*9.0)));
  // extrusion lines toward the centre (tower shading)
  vec2 dir = normalize(p + 1e-4);
  float ex = abs(fract(dot(q, vec2(-dir.y, dir.x))*18.0) - 0.5);
  c = mix(c, c*0.25, step(0.6, hash1(cid*4.4))*(1.0 - smoothstep(0.05, 0.12, ex))*uP[3]*smoothstep(0.1, 0.6, length(p)));
  col = c*fill;
  // white dots / tiles
  vec2 dq = fract(lq*12.0) - 0.5;
  float dot1 = step(length(dq), 0.18)*step(0.93, hash(floor(lq*12.0) + cid*31.0))*uP[4];
  col = mix(col, vec3(0.95), dot1*fill);
  float tile = step(0.97, hash1(cid*11.0))*uP[4];
  vec2 tq = fract(lq*30.0);
  col = mix(col, vec3(0.9)*(0.6 + 0.4*step(0.5, tq.x)), tile*fill*step(edge, 0.1));
  fragColor = vec4(col, 1.0); }`),
  },

  // ------------------------------------------------------------------ 12. Red eye landscape (hatched strokes)
  {
    id: 'v_redeye', name: 'Red Eye Landscape (hatched strokes, cypress trees)',
    params: [
      P('stroke', 'Stroke size', 0.4, 2, 1), P('flow', 'Stroke flow', 0, 2, 0.6), P('boil', 'Boil (fps)', 0, 24, 8),
      P('trees', 'Trees', 0, 4, 2, { int: true }), P('eye', 'Eye size', 0, 2, 1), P('blink', 'Blink on beat', 0, 1, 0.3),
      P('hue', 'Colour', 0, 1, 0.02), P('dark', 'Darkness', 0, 1, 0.55),
    ],
    frag: F(`
void main(){
  vec2 p = centered();
  float bt = uP[2] > 0.0 ? floor(uTime*uP[2]) : 0.0;
  vec2 eye = vec2(-0.35, 0.28);
  float hill = -0.15 - 0.35*p.x + 0.05*sin(p.x*3.0);
  float ground = step(p.y, hill);
  // flow direction: radiate from the eye in the sky, along the slope on the ground
  vec2 rdir = normalize(p - eye + 1e-4);
  vec2 gdir = normalize(vec2(1.0, -0.35));
  vec2 dir = normalize(mix(rdir, gdir, ground) + (vec2(noise(p*3.0 + bt*0.1), noise(p*3.0 + 9.0)) - 0.5)*0.6);
  float cs = 0.03*uP[0];
  vec3 red = hsv(uP[6], 0.95, 0.95);
  float ink = 0.0;
  for(int l = 0; l < 2; l++){
    vec2 o = vec2(float(l)*0.5, float(l)*0.31)*cs;
    vec2 g = (p + o)/cs;
    vec2 id = floor(g);
    vec2 f = fract(g) - 0.5 + (vec2(hash2(id, bt + float(l)), hash2(id, bt + 3.0 + float(l))) - 0.5)*0.5;
    float ang = atan(dir.y, dir.x) + (hash2(id, 5.0 + bt) - 0.5)*0.5;
    vec2 lq = rot(-ang)*f;
    lq.x += fract(uTime*uP[1]*0.5 + hash2(id, 1.0)) - 0.5;
    float d = sdBox(lq, vec2(0.38, 0.06)) ;
    float dens = mix(0.5, 0.92, ground)*uP[7]/0.55;
    float de = length(p - eye);
    dens *= mix(smoothstep(0.08, 0.5, de), 1.0, ground);
    ink = max(ink, (1.0 - smoothstep(0.0, 0.08, d))*step(hash2(id, 9.0 + float(l)), dens));
  }
  vec3 col = mix(red*mix(1.0, 0.8, ground), vec3(0.0), ink);
  // eye glow
  float de = length((p - eye)*vec2(1.0, 1.8));
  col += red*exp(-de*6.0)*0.6;
  // trees
  int NT = int(uP[3] + 0.5);
  for(int i = 0; i < 4; i++){
    if(i >= NT) break;
    float fi = float(i);
    float x0 = -0.75 + fi*0.85 + 0.2*hash1(fi);
    float base = -1.05 + 0.3*hash1(fi*7.0);
    float H = 1.2 + 0.8*hash1(fi*3.0), Wt = 0.12 + 0.1*hash1(fi*5.0);
    float u = (p.y - base)/H;
    if(u > -0.05 && u < 1.0){
      float w = Wt*pow(max(1.0 - u, 0.0), 0.65)*(0.85 + 0.3*noise(vec2(p.y*30.0, fi)))*smoothstep(-0.05, 0.08, u);
      col = mix(col, vec3(0.0), 1.0 - smoothstep(w - 0.005, w + 0.005, abs(p.x - x0)));
    }
  }
  // eye
  float bl = 1.0 - kickE(10.0)*step(hash1(floor(uKickN)*1.3), uP[5]);
  float es = 0.12*uP[4];
  vec2 eq = (p - eye)/es;
  float lid = abs(eq.y) - 0.45*bl*(1.0 - eq.x*eq.x);
  float almond = step(abs(eq.x), 1.0)*step(lid, 0.0);
  col = mix(col, red*1.05, almond);
  col = mix(col, vec3(0.0), step(length(eq), 0.32)*almond);
  col = mix(col, vec3(0.0), (1.0 - smoothstep(0.0, 0.08, abs(lid)))*step(abs(eq.x), 1.0)*0.8);
  fragColor = vec4(col, 1.0); }`),
  },
];
