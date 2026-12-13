// Op-Art Club: gradient-mapped club visuals in one palette (black → indigo → hot pink → cyan → white).
// Six scenes, cut on the bars: mirrored slit bars, smeared noise in shifted blocks, a warped tile grid, ripple rings
// with mosaic drop-outs, thin flowing ridge lines, coral blocks with stripes. Every scene is a scalar field that the
// gradient map colours; the colour fringe samples it three times, slightly apart.
const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]) });

export const OPART_GENERATOR = {
  id: 'opart_club', name: 'Op-Art Club (gradient-mapped glitch scenes)',
  params: [
    OPT('scene', 'Scene', ['Mirror bars', 'Smeared blocks', 'Warped grid', 'Ripple rings', 'Flow lines', 'Coral blocks', 'Auto: cycle on the bars'], 6),
    P('bars', 'Cycle every (bars)', 1, 16, 2, { int: true }),
    P('motion', 'Motion', 0, 3, 1),
    P('scale', 'Density', 0.3, 3, 1),
    P('seed', 'Variation', 0, 20, 0, { int: true }),
    P('blocks', 'Block glitch', 0, 1, 0.6),
    P('warp', 'Warp', 0, 2, 1),
    P('lw', 'Line width', 0.3, 3, 1),
    P('fringe', 'Colour fringe', 0, 1, 0.5),
    P('glow', 'Brightness', 0.3, 2, 1),
    P('grain', 'Grain', 0, 1, 0.12),
    P('bg', 'Background lift', 0, 1, 0),
    P('react', 'Music reaction', 0, 2, 1),
    OPT('mirror', 'Mirror', ['Off', 'Bars scene only', 'Every scene'], 1),
    P('c1Hue', 'Dark colour', 0, 1, 0.70), P('c1Sat', 'Dark saturation', 0, 1, 0.92), P('c1Bright', 'Dark brightness', 0, 1, 0.5),
    P('c2Hue', 'Mid colour', 0, 1, 0.955), P('c2Sat', 'Mid saturation', 0, 1, 0.72), P('c2Bright', 'Mid brightness', 0, 1, 1),
    P('c3Hue', 'Bright colour', 0, 1, 0.49), P('c3Sat', 'Bright saturation', 0, 1, 0.7), P('c3Bright', 'Bright brightness', 0, 1, 0.9),
    P('kickCut', 'Glitch on kick', 0, 1, 0.5),
  ],
  frag: `
float SEED, T, S, BLK, WARP, LW, ASP, KICKG;
float h2(vec2 p){ return hash(p + SEED*17.31); }
// gradient map: background → dark colour → mid colour → bright colour → white
vec3 gmap(float f){
  vec3 c1 = hsv(uP[14], uP[15], uP[16]), c2 = hsv(uP[17], uP[18], uP[19]), c3 = hsv(uP[20], uP[21], uP[22]);
  vec3 bg = c1*(0.04 + uP[11]*0.5);
  f = clamp(f, 0.0, 1.0);
  if(f < 0.32) return mix(bg, c1, smoothstep(0.0, 0.32, f));
  if(f < 0.6) return mix(c1, c2, smoothstep(0.32, 0.6, f));
  if(f < 0.82) return mix(c2, c3, smoothstep(0.6, 0.82, f));
  return mix(c3, mix(c3, vec3(1.0), 0.85), smoothstep(0.82, 1.0, f));
}
// blocks of random width in rows of random height, shifted sideways (new layout on every beat / kick)
vec2 blockShift(vec2 uv, float amt, float step){
  float rows = floor(mix(6.0, 18.0, h2(vec2(step, 1.0))));
  float r = floor(uv.y*rows);
  float cols = floor(1.0 + h2(vec2(r, step))*4.0);
  float c = floor(uv.x*cols + h2(vec2(r, 3.0 + step))*0.7);
  float hh = h2(vec2(r*7.0 + c, step + 5.0));
  if(hh < amt) uv.x += (h2(vec2(r, c + step*3.1)) - 0.5)*0.6;
  return uv;
}
// ---- scene 0: mirrored slit bars in rows (straight bars, a bright core with a coloured edge, a soft shadow behind)
float scBars(vec2 uv){
  float rows = floor(5.0*S + 0.5), ry = uv.y*rows, row = floor(ry), fy = fract(ry);
  float cols = 11.0*S, sh = (h2(vec2(row, 7.0)) - 0.5)*T*0.25 + (h2(vec2(row, floor(uBeats))) - 0.5)*0.6*BLK*step(0.5, KICKG + 0.5);
  float x = uv.x*cols + sh, cx = floor(x), f = 0.0;
  for(int k = -1; k <= 1; k++){
    float c = cx + float(k), hh = h2(vec2(c, row));
    if(hh < 0.12) continue;
    float x0 = c + 0.2 + h2(vec2(c*3.1, row))*0.6;
    float w = mix(0.05, 0.12, h2(vec2(c, row*1.7)))*LW;
    // pointed ends: the bar narrows where it meets the next row
    float taper = smoothstep(0.0, 0.12, fy)*smoothstep(1.0, 0.88, fy);
    float d = (x - x0)/(w*mix(0.35, 1.0, taper));
    float core = exp(-d*d*2.5);
    float shadow = d < 0.0 ? exp(d*0.35)*0.5*(1.0 - core) : 0.0;     // the dark-blue wedge behind it
    float lift = mix(0.55, 1.0, h2(vec2(c, row + 9.0)));
    f = max(f, (core*0.92 + shadow)*lift);
  }
  return f*(0.9 + 0.25*uBass*uP[12]);
}
// ---- scene 1: smeared streaks (long lens shapes, bright cores) on black, cut into shifted blocks
float scSmear(vec2 uv){
  vec2 b = blockShift(uv, BLK, floor(uBeats*0.5) + KICKG);
  vec2 q = vec2(b.x*2.6*S - T*0.3, b.y*13.0*S);
  q.x += fbm(b*vec2(1.5, 7.0) + T*0.07)*1.6*WARP;
  float n = fbm(q);
  n = n + (noise(q*vec2(0.5, 2.0) + 4.0) - 0.5)*0.35;
  return smoothstep(0.3, 0.85, n)*1.12;
}
// ---- scene 2: fine tile grid; each tile holds a displaced piece of short vertical streaks, pinched to the middle
float scGrid(vec2 uv){
  vec2 p = uv - 0.5; p.x *= ASP;
  p.x *= 1.0 + 0.55*WARP*(0.5 - abs(p.y))*2.0*(0.6 + 0.4*sin(T*0.3));
  vec2 g = p*22.0*S, tile = floor(g), ft = fract(g);
  vec2 q = p + vec2(h2(tile) - 0.5, (h2(tile + 3.0) - 0.5)*2.0)*0.018*(0.4 + BLK);
  float n = fbm(q*vec2(14.0, 3.5)*S + vec2(0.0, T*0.35) + fbm(q*vec2(3.0, 6.0) + T*0.1)*1.2*WARP);
  float k = n*7.0, l = abs(fract(k) - 0.5), w = fwidth(k)*0.9*LW;
  float ridge = (1.0 - smoothstep(0.0, w + 0.015, l))*smoothstep(0.3, 0.6, fbm(q*9.0 + 2.0 + T*0.05));
  float grid = max(smoothstep(0.9, 1.0, ft.x), smoothstep(0.9, 1.0, ft.y)) - max(smoothstep(0.1, 0.0, ft.x), smoothstep(0.1, 0.0, ft.y))*0.6;
  float spark = ridge*step(0.97, h2(tile + floor(T*2.0)));
  return 0.3 + ridge*0.34 + grid*0.14 - (1.0 - ridge)*0.06*smoothstep(0.3, 0.7, n) + spark*0.35;
}
// ---- scene 3: wide ripple rings, mosaic squares along diagonal bands (some black, some pink)
float rings(vec2 uv, vec2 c){
  vec2 d = (uv - c)*vec2(ASP, 1.0);
  float r = length(d*vec2(1.0, 0.85)) + (fbm(uv*2.5 + T*0.06) - 0.5)*0.3*WARP;
  return 0.42 + 0.24*sin(r*48.0*S - T*1.8) + 0.08*sin(atan(d.y, d.x) + r*5.0 - T*0.4);
}
float scRings(vec2 uv){
  vec2 c = vec2(0.52 + 0.06*sin(T*0.31), 0.56 + 0.05*cos(T*0.23));
  float f = rings(uv, c);
  vec2 res = vec2(ASP, 1.0)*46.0*S, cell = floor(uv*res); float cst = floor(uBeats*2.0);
  float band = abs(sin((uv.x*ASP*0.8 + uv.y)*5.0 + T*0.2 + h2(vec2(cst, 1.0))*6.0));
  float hh = h2(cell + cst*0.37);
  if(hh < BLK*0.7*smoothstep(0.75, 0.98, band)){
    vec2 cc = (cell + 0.5)/res;
    f = h2(cell + 11.0) < 0.45 ? 0.03 : rings(cc, c) + 0.12;
  }
  return f;
}
// ---- scene 4: sparse thin curves (a few levels of a warped field) on an indigo ground
float scFlow(vec2 uv){
  vec2 p = (uv - 0.5)*vec2(ASP, 1.0)*1.3*S;
  vec2 q = p + vec2(fbm(p*1.3 + T*0.08), fbm(p*1.3 + 5.2 - T*0.07))*2.6*WARP;
  float n = fbm(q*1.1 + 3.0), m = fbm(q*2.3 + 9.0 + T*0.03);
  float w = fwidth(n)*LW;
  float f = 0.3;
  for(int i = 0; i < 5; i++){
    float lv = 0.36 + float(i)*0.06, d = n - lv;
    float line = 1.0 - smoothstep(0.0, w*3.0 + 0.004, abs(d));
    float edge = 1.0 - smoothstep(0.0, w*1.6 + 0.002, abs(d - w*3.5 - 0.004));
    float vis = smoothstep(0.3, 0.5, m + float(i)*0.04);              // the curves fade in and out along their length
    f = max(f, 0.3 + line*vis*mix(0.18, 0.34, float(i == 1)) + edge*vis*0.42*step(0.55, m));
  }
  // faint purple threads
  float k = fbm(q*3.0 + 1.0)*10.0; f += (1.0 - smoothstep(0.0, fwidth(k)*1.2, abs(fract(k) - 0.5)))*0.05;
  return f;
}
// ---- scene 5: muted coral blocks between navy blocks with dark streaks
float DES;
float scCoral(vec2 uv){
  float st = floor(uBeats*0.5) + KICKG;
  float rows = 10.0, r = floor(uv.y*rows), fy = fract(uv.y*rows);
  float cols = floor(2.0 + h2(vec2(r, st))*3.0), xc = uv.x*cols + h2(vec2(r, st + 1.0))*0.6, c = floor(xc), fx = fract(xc);
  float solid = step(0.45, h2(vec2(r*3.0 + c, st + 2.0)));
  // coral: a soft vertical-band gradient, darker towards one edge
  float grad = 0.6 + 0.03*sin(fx*9.0 + h2(vec2(r, c))*6.0) - 0.3*smoothstep(0.55, 0.0, fx)*h2(vec2(c, r + 4.0));
  // navy with dark horizontal streaks
  float n = fbm(vec2(uv.x*2.2*S - T*0.3, uv.y*30.0*S));
  float stripes = 0.3 - smoothstep(0.45, 0.8, n)*0.26 + smoothstep(0.75, 0.9, n)*0.2;
  DES = solid*smoothstep(0.45, 0.6, grad)*0.45;
  return mix(stripes, grad, solid);
}
float field(vec2 uv, int sc){
  if(sc == 0) return scBars(uv);
  if(sc == 1) return scSmear(uv);
  if(sc == 2) return scGrid(uv);
  if(sc == 3) return scRings(uv);
  if(sc == 4) return scFlow(uv);
  return scCoral(uv);
}
void main(){
  SEED = uP[4]; S = uP[3]; WARP = uP[6]*(1.0 + uBass*0.4*uP[12]); LW = uP[7]; ASP = uRes.x/uRes.y;
  T = uTime*uP[2];
  KICKG = step(uKick, 0.12)*step(0.5, uP[23])*floor(uKickN);
  BLK = clamp(uP[5] + uBass*0.3*uP[12] + (uKick < 0.15 ? uP[23]*0.4 : 0.0), 0.0, 1.0);
  int sc = int(uP[0] + 0.5);
  if(sc >= 6) sc = int(mod(floor(uBeats/(4.0*max(1.0, uP[1]))) + uP[4], 6.0));
  vec2 uv = vUv;
  if(uP[13] > 1.5 || (uP[13] > 0.5 && sc == 0)) uv.x = abs(vUv.x - 0.5) + 0.5;   // mirrored around the middle
  // colour fringe: the field a little to the left / right for red / blue
  float off = uP[8]*0.006;
  vec3 col; DES = 0.0;
  if(off > 1e-5){
    float fm = field(uv, sc), fl = field(uv - vec2(off, 0.0), sc), fr = field(uv + vec2(off, 0.0), sc);
    col = vec3(gmap(fr).r, gmap(fm).g, gmap(fl).b);
  } else col = gmap(field(uv, sc));
  col = mix(col, vec3(dot(col, vec3(0.3, 0.45, 0.25)))*vec3(1.05, 0.62, 0.6)*1.25, DES);   // the muted coral
  col *= uP[9]*(0.9 + 0.2*uLevel*uP[12]);
  // film grain
  float g = hash(vUv*uRes + fract(uTime*7.13)*91.0) - 0.5;
  col += g*uP[10]*0.22;
  fragColor = vec4(max(col, 0.0), 1.0);
}`,
};
