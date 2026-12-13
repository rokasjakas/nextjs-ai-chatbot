// Op-Art Club: gradient-mapped club visuals in one palette (black → indigo → hot pink → cyan → white), cut on the bars.
// Six scenes rebuilt from a reference clip: a mirrored corridor of slats, smeared lenses in slit-scan blocks, a tile grid
// pushed into fish scales by a displacement map, ripple rings with a mosaic band, flowing contour lines, coral blocks
// (one line stretched into stripes next to dark streaks shown twice). Each scene is a scalar field the gradient map colours.
const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]) });

export const OPART_GENERATOR = {
  id: 'opart_club', name: 'Op-Art Club (gradient-mapped glitch scenes)',
  params: [
    OPT('scene', 'Scene', ['Mirror bars', 'Smeared blocks', 'Warped grid', 'Ripple rings', 'Flow lines', 'Coral blocks', 'Auto: cycle on the bars'], 6),
    P('bars', 'Cycle every (bars)', 1, 16, 1, { int: true }),
    P('motion', 'Motion', 0, 3, 1),
    P('scale', 'Density', 0.3, 3, 1),
    P('seed', 'Variation', 0, 20, 0, { int: true }),
    P('blocks', 'Block glitch', 0, 1, 0.6),
    P('warp', 'Warp', 0, 2, 1),
    P('lw', 'Line width', 0.3, 3, 1),
    P('fringe', 'Colour fringe', 0, 1, 0),
    P('glow', 'Brightness', 0.3, 2, 1),
    P('grain', 'Grain', 0, 1, 0.06),
    P('bg', 'Background lift', 0, 1, 0),
    P('react', 'Music reaction', 0, 2, 1),
    OPT('mirror', 'Mirror', ['Off', 'Bars scene only', 'Every scene'], 1),
    P('c1Hue', 'Dark colour', 0, 1, 0.678), P('c1Sat', 'Dark saturation', 0, 1, 0.965), P('c1Bright', 'Dark brightness', 0, 1, 0.565),
    P('c2Hue', 'Mid colour', 0, 1, 0.970), P('c2Sat', 'Mid saturation', 0, 1, 0.70), P('c2Bright', 'Mid brightness', 0, 1, 0.94),
    P('c3Hue', 'Bright colour', 0, 1, 0.504), P('c3Sat', 'Bright saturation', 0, 1, 0.70), P('c3Bright', 'Bright brightness', 0, 1, 0.85),
    P('kickCut', 'Glitch on kick', 0, 1, 0.5),
  ],
  frag: `
float SEED, T, S, BLK, WARP, LW, ASP, KICKG, PX;
int CAP;
vec3 C1, C2, C3;
float h2(vec2 p){ return hash(p + SEED*17.31); }
// gradient map: black → dark colour → mid colour → bright colour → white (the coral scene tops out in a muted salmon)
vec3 gmap(float f){
  f = clamp(f, 0.0, 1.2);
  vec3 bk = vec3(0.012, 0.004, 0.03) + C1*uP[11]*0.4;
  if(f < 0.28) return mix(bk, C1, smoothstep(0.03, 0.28, f));
  if(f < 0.52) return mix(C1, C2, (f - 0.28)/0.24);
  if(CAP == 1){ vec3 sal = mix(C2, vec3(dot(C2, vec3(0.3333))), 0.45); return mix(C2, sal, smoothstep(0.52, 0.6, f)); }
  if(f < 0.72) return mix(C2, C3, (f - 0.52)/0.2);
  return mix(C3, vec3(0.86, 0.94, 0.95), smoothstep(0.72, 0.98, f));
}
// slit-scan block mosh: rows grouped in bands, a band cut into 2..4 segments; a segment shows the picture as it is,
// one row of it repeated down the band, or one line of it stretched into vertical stripes. MODE says which.
float MODE, SEGID, STRIPEJ = 1.0, NCUT = 5.0;
vec2 mosh(vec2 uv, float rows, float per, float st, vec4 prob){
  float r = floor(uv.y*rows), fy = fract(uv.y*rows);
  float band = floor(r/per), r0 = band*per;
  float n = 1.0 + floor(h2(vec2(band, st + 0.5))*NCUT), seg = 0.0;
  for(int i = 0; i < 5; i++) if(float(i) < n && uv.x > h2(vec2(band*3.1 + float(i), st + 1.7))) seg += 1.0;
  SEGID = band*7.0 + seg;
  float hh = h2(vec2(SEGID, st + 4.4));
  MODE = hh < prob.x ? 0.0 : hh < prob.x + prob.y ? 1.0 : hh < prob.x + prob.y + prob.z ? 2.0 : 3.0;
  if(MODE == 1.0) uv.y = (r0 + floor(h2(vec2(SEGID, st + 8.0))*per) + fy)/rows;                    // one row repeated
  else if(MODE == 2.0){ float cl = floor(uv.x*48.0); uv.y = (r0 + h2(vec2(SEGID, st + 9.0))*per)/rows + (h2(vec2(cl, SEGID)) - 0.5)*0.012*STRIPEJ; uv.x = (cl + 0.5)/48.0; } // a line stretched into stripes
  else if(MODE == 3.0) uv.x += (h2(vec2(SEGID, st + 3.0)) - 0.5)*0.35;                                  // shifted
  if(MODE == 0.0 && h2(vec2(r, st + 6.0)) < 0.45) uv.x += (h2(vec2(r, st + 7.0)) - 0.5)*0.16;           // a row slipped a little
  return uv;
}

// ---- scene 0: a corridor of slats, mirrored four ways: thin bright bars (white / cyan in the middle, pink further
// out), a blue side face behind each, brightest near the centre
float scBars(vec2 uv){
  vec2 q = abs(uv - 0.5); q.x *= ASP;
  float RH = 0.113/S, ry = (q.y + RH*0.5)/RH, row = floor(ry), fy = fract(ry);
  float lay = floor((uBeats + h2(vec2(row, 2.0))*4.0)*0.5) + KICKG;              // rows re-deal their bars every 2 beats, not all at once
  float SW = 0.047/S, slot = floor(q.x/SW);
  float E = (row == 0.0 ? 0.92 : 1.1)*exp(-q.x*1.6)*exp(-max(row - 1.0, 0.0)*0.32);
  float v = 0.015;
  for(int k = -3; k <= 0; k++){
    float c = slot + float(k), rs = row*31.0 + lay*0.37;
    float pr = row == 0.0 ? 0.45 : row == 1.0 ? 0.62 : 0.32*(0.25 + smoothstep(0.06, 0.22, (c + 0.5)*SW));
    if(c < 0.0 || h2(vec2(c, rs)) > pr) continue;
    float bw = mix(0.0045, 0.0085, h2(vec2(c, rs + 2.0)))*LW;
    float bx = (c + 0.2 + 0.6*h2(vec2(c, rs + 1.0)))*SW;
    float a = h2(vec2(c, rs + 3.0)) < 0.75 ? 0.015 : 0.1 + 0.3*h2(vec2(c, rs + 4.0));
    float b = h2(vec2(c, rs + 5.0)) < 0.75 ? 0.985 : 0.6 + 0.3*h2(vec2(c, rs + 6.0));
    float lift = mix(0.8, 1.05, h2(vec2(c, rs + 7.0)));
    if(c == 0.0 && row == 1.0 && uKick < 0.36*uP[23]){ bw *= 2.6; lift = 1.35; }   // the kick flash
    // across the slat: lit (cyan / white) on the side facing the centre, pink on the far side
    float t = (q.x - bx + bw)/(2.0*bw);
    float pw = 1.5/uRes.y/(2.0*bw);
    float inX = smoothstep(-pw, pw, t)*smoothstep(1.0 + pw, 1.0 - pw, t);
    float cut = 0.07*clamp(t, 0.0, 1.0);                                            // slanted ends
    float py = 1.5/uRes.y/RH;
    float inY = smoothstep(a + cut - py, a + cut + py, fy)*smoothstep(b - cut + py, b - cut - py, fy);
    v = max(v, inX*inY*E*lift*mix(0.92, 0.55, clamp(t, 0.0, 1.0)));
    // the blue side face: outwards, shrinking towards the outside, fading
    float s = (q.x - bx - bw)/(mix(0.03, 0.07, h2(vec2(c, rs + 8.0)))*LW);
    if(s > 0.0 && s < 1.0 && h2(vec2(c, rs + 9.0)) < 0.7){
      float a2 = a + cut + s*0.07, b2 = b - cut - s*0.07, sf = 0.02 + s*0.05;
      float sh = smoothstep(a2 - sf, a2 + sf, fy)*smoothstep(b2 + sf, b2 - sf, fy)*pow(1.0 - s, 1.6);
      v = max(v, sh*0.27*(0.45 + 0.55*smoothstep(0.03, 0.2, q.x)));
    }
  }
  return v*(0.95 + 0.1*uBass*uP[12]);
}

// ---- scene 1: smeared lenses (white core, cyan, a thin pink rim, blue halo) on black, slit-scan blocks
float smearF(vec2 uv){
  vec2 p = vec2(uv.x*4.0*S - T*0.3, uv.y*25.0*S);
  p.y += uv.x*0.9 + sin(uv.x*3.0 + T*0.2)*0.5*WARP;                                // lenses tilt and bend
  p.x += (noise(p*vec2(0.5, 0.2) + T*0.05) - 0.5)*1.6*WARP;
  float n = noise(p)*0.7 + noise(p*vec2(2.1, 1.7) + 5.3)*0.3;
  return 0.3*smoothstep(0.36, 0.5, n) + 0.24*smoothstep(0.5, 0.61, n) + 0.36*smoothstep(0.61, 0.72, n) + 0.12*smoothstep(0.75, 0.87, n);   // a wide pink rim, cyan, a white core
}
float scSmear(vec2 uv){
  vec2 m = mosh(uv, 13.0*S, 3.0, floor(uBeats) + KICKG, mix(vec4(1.0, 0.0, 0.0, 0.0), vec4(0.35, 0.3, 0.15, 0.2), min(1.0, BLK*1.5)));   // Block glitch 0 = no blocks
  return smearF(m);
}

// ---- scene 2: a bevelled tile grid pushed around by a displacement map: wavy vertical folds (pink where the picture
// folds over), an hourglass where it's strongest, rectangles left untouched
vec2 gridD(vec2 uv){
  float big = (fbm(vec2(uv.x*ASP*2.6, uv.y*1.4 + T*0.1)) - 0.5)*0.3;                   // the grid bends in long S curves
  float pinch = (uv.x - 0.5)*0.45*exp(-pow((uv.y - 0.46)/0.22, 2.0));                     // the hourglass
  float wob = (noise(vec2(uv.x*ASP*9.0*S, uv.y*30.0*S - T*0.8)) - 0.5)*0.045;            // wavy vertical lines
  return vec2(big + pinch + wob, 0.0)*WARP;
}
float scGrid(vec2 uv){
  float st = floor(uBeats*0.5) + KICKG;
  vec2 bc = floor(uv*vec2(4.0, 5.0) + vec2(h2(vec2(st, 2.0)), h2(vec2(st, 3.0))));
  float keep = 1.0 - step(h2(bc + st*1.3), 0.06 + 0.1*BLK);                           // a few rectangles without displacement
  float e = PX;
  vec2 D = gridD(uv)*keep;
  float gx = (gridD(uv + vec2(e, 0.0)).x - gridD(uv - vec2(e, 0.0)).x)/(2.0*e)*keep;
  float Jx = 1.0 + gx/ASP;                                                               // < 1 stretched, < 0 folded
  vec2 p = vec2(uv.x*ASP + D.x, uv.y)*26.0*S;
  float col = floor(p.x), cf = fract(p.x);
  // every tile column slides up / down on its own, the tiles curve: scales
  float amt = keep*smoothstep(0.12, 0.45, noise(uv*vec2(ASP*3.0, 2.5) + T*0.07) + (1.0 - abs(uv.x - 0.5)*2.0)*0.25);
  p.y += amt*WARP*((noise(vec2(col*0.7, uv.y*3.0 + T*0.3 + col*0.3)) - 0.5)*1.8 + (cf - 0.5)*(cf - 0.5)*1.4);
  vec2 f = fract(p);
  float aw = fwidth(p.x)*1.5 + 0.03, ah = fwidth(p.y)*1.5 + 0.03;
  float lx = 1.0 - smoothstep(0.0, aw, f.x), ly = 1.0 - smoothstep(0.0, ah, 1.0 - f.y);
  float v = mix(0.25 - 0.06*(1.0 - f.y), mix(0.04, 0.3, pow(f.y, 1.4)), amt) + max(lx*(1.0 + amt), ly)*0.09;                              // a bevelled tile: light top edge, dark bottom
  v *= mix(1.0, clamp(Jx, 0.2, 1.3), 0.7);
  float pink = lx*smoothstep(0.9, 0.25, Jx)*keep;                                          // squeezed vertical lines glow
  float fold = smoothstep(0.0, -0.5, Jx);
  v = max(v, max(pink*0.5, fold*0.45)*(0.85 + 0.3*h2(floor(p))));
  v = max(v, lx*(1.0 - keep)*step(0.85, h2(vec2(floor(p.x), st)))*0.48);               // a few pink grid lines
  return v;
}

// ---- scene 3: dense ripple rings (blue / black troughs, pink crests), a diagonal band of blurred purple in a cell
// mosaic, chains of black squares
float ringsF(vec2 uv, float blur){
  vec2 c = vec2(0.5 + 0.04*sin(T*0.2), 0.47 + 0.03*cos(T*0.17));
  vec2 d = (uv - c)*vec2(ASP, 1.0);
  float a = atan(d.y, d.x), r = length(d*vec2(1.0, 0.92));
  r += 0.03*sin(a + r*6.0 - T*0.3) + (fbm(uv*vec2(ASP, 1.0)*2.2 + T*0.05) - 0.5)*0.12*WARP;
  r += 0.05*(fbm(d*3.0 - T*0.04) - 0.5);
  float w = 0.5 + 0.5*sin(r*68.0*S - T*2.4);
  float r2 = length((uv - vec2(0.15, 0.85))*vec2(ASP, 1.0));                            // a second, weaker ripple interferes
  w = clamp(mix(w, 0.5 + 0.5*sin(r2*60.0*S - T*2.0), 0.22), 0.0, 1.0);
  w = mix(w, 0.5, blur);
  float amp = 0.35 + 0.65*smoothstep(0.25, 0.7, fbm(vec2(a*1.1, r*1.5) + T*0.05));
  float v = 0.19 + 0.17*w + 0.24*pow(w, 1.8)*amp;
  v *= 0.55 + 0.45*smoothstep(0.03, 0.2, r);
  v -= 0.1*smoothstep(0.55, 0.8, fbm(d*1.6 + T*0.03));
  return v;
}
float scRings(vec2 uv){
  float st = floor(uBeats*0.5) + KICKG;
  vec2 res = vec2(ASP, 1.0)*44.0*S, cell = floor(uv*res), cc = (cell + 0.5)/res;
  float ang = -1.0 + (h2(vec2(st, 3.0)) - 0.5)*0.8;
  vec2 dir = vec2(cos(ang), sin(ang)), nrm = vec2(-dir.y, dir.x);
  vec2 o = vec2(0.3 + 0.2*h2(vec2(st, 4.0)), 0.35);
  float bd = dot((cc - o)*vec2(ASP, 1.0), nrm);                                       // distance across the band
  float jag = (h2(cell + st) - 0.5)*0.05;
  float v = ringsF(uv, 0.0);
  float BW = 0.055*(0.5 + BLK);
  if(abs(bd + jag) < BW) v = 0.33 + 0.07*noise(uv*vec2(ASP, 1.0)*3.0 + T*0.2) + 0.06*smoothstep(0.7, 1.0, abs(bd)/BW); // blurred purple
  else if(abs(bd + jag) < BW + 0.03 && h2(cell + 7.0 + st) < 0.5) v = ringsF(cc, 0.0) + 0.06;                     // stair-stepped edge
  // chains of black squares along two diagonals (checkerboard)
  for(int i = 0; i < 2; i++){
    vec2 o2 = vec2(0.2 + 0.6*h2(vec2(st, 10.0 + float(i))), 0.25 + 0.5*h2(vec2(st, 12.0 + float(i))));
    float cd = abs(dot((cc - o2)*vec2(ASP, 1.0), nrm));
    float along = dot((cc - o2)*vec2(ASP, 1.0), dir);
    if(cd < 0.05 && abs(along) < 0.22 && mod(cell.x + cell.y, 2.0) < 0.5){
      float hh = h2(cell + 3.3 + st);
      if(hh < 0.25*(0.4 + BLK)) v = 0.0; else if(hh < 0.75) v = ringsF(cc, 0.0) + 0.08;
    }
  }
  // horizontal runs of dark cells
  float rr = h2(vec2(cell.y, st + 20.0));
  if(rr < 0.16*BLK && cc.y > 0.78){ float x0 = h2(vec2(cell.y, st + 21.0)), x1 = x0 + 0.1 + 0.3*h2(vec2(cell.y, st + 22.0)); if(cc.x > x0 && cc.x < x1) v = h2(vec2(cell.y, 23.0)) < 0.5 ? 0.02 : 0.26; }
  return v;
}

// ---- scene 4: flowing contour lines on deep indigo: thin pink ones, thick ones with a cyan edge, filled lobes,
// fine branching veins
float sm2(vec2 p){ return noise(p)*0.66 + noise(p*2.03 + 3.7)*0.34; }
float scFlow(vec2 uv){
  vec2 p = (uv - 0.5)*vec2(ASP, 1.0)*S;
  p = rot(1.05)*p*vec2(1.0, 2.0);                                                    // long lines, running diagonally
  vec2 q = p + (vec2(sm2(p*1.1 + T*0.06), sm2(p*1.1 + 4.1 - T*0.05)) - 0.5)*3.6*WARP;
  float n = sm2(q*1.2 + vec2(0.0, T*0.03));
  float sc = uRes.y/1280.0;
  float v = 0.16;
  // a filled lobe: pink at its edge, purple inside, a cyan rim
  float g = max(fwidth(n), 1e-5), fd = (n - 0.77)/g;
  if(fd > 0.0) v = 0.5 - 0.16*smoothstep(0.0, 0.05, n - 0.77);
  v = max(v, 0.16 + 0.52*exp(-pow((fd - 3.0*sc)/(2.4*sc), 2.0)));
  // contour lines of the smooth field: long, soft, each drawn only in places
  float k = n*17.0, gk = max(fwidth(k), 1e-5), lvl = floor(k + 0.5), d = (k - lvl)/gk;
  float th = mix(1.2, 6.5, pow(h2(vec2(lvl, 3.0)), 1.6))*LW*sc*(0.6 + 0.8*sm2(q*1.6 + lvl));
  float vis = smoothstep(0.44, 0.6, sm2(q*1.3 + lvl*3.7 + 20.0))*step(0.25, h2(vec2(lvl, 9.0)));
  v = max(v, 0.16 + (exp(-d*d/(th*th))*0.36 + exp(-abs(d)/(th*3.0))*0.06)*vis);
  if(th > 2.4*sc) v = max(v, 0.16 + exp(-pow((d - th*0.7)/(th*0.32), 2.0))*vis*0.5);   // the cyan edge
  // fine threads
  float k2 = sm2(q*2.2 + 9.0)*24.0, d2 = abs(fract(k2) - 0.5)/max(fwidth(k2), 1e-5);
  v = max(v, 0.16 + exp(-d2*d2/(0.8*sc*sc + 0.3))*0.16*smoothstep(0.5, 0.65, sm2(q*0.8 + 40.0)));
  return v;
}

// ---- scene 5: rows of blocks: vertical-stripe blocks (one line stretched: salmon with red and indigo bands)
// next to dark streaky blocks shown twice
float coralStreak(vec2 uv){ vec2 p = vec2(uv.x*ASP*2.6*S - T*0.3, uv.y*17.0*S); p.x += noise(p*vec2(0.4, 0.2))*1.5; float n = noise(p)*0.7 + noise(p*2.1 + 4.0)*0.3; return 0.22*smoothstep(0.22, 0.48, n) + 0.36*smoothstep(0.5, 0.78, n); }
float scCoral(vec2 uv){
  CAP = 1; STRIPEJ = 0.0; NCUT = 3.0;
  float st = floor(uBeats*0.5) + KICKG;
  vec2 m = mosh(uv, 8.0, 1.0, st, vec4(0.0, 0.55, 0.45, 0.0));
  if(MODE == 2.0){
    float x = uv.x*ASP*6.5 + SEGID*1.7 + T*0.15;
    float n = noise(vec2(x, SEGID + st*0.3))*0.75 + noise(vec2(x*2.3, SEGID))*0.25;
    return 0.24 + 0.5*smoothstep(0.28, 0.62, n);
  }
  float r = fract(uv.y*8.0);
  return coralStreak(vec2(m.x, (floor(m.y*8.0) + fract(r*2.0))/8.0 + floor(r*2.0)*0.013));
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
  SEED = uP[4]; S = uP[3]; WARP = uP[6]*(1.0 + uBass*0.4*uP[12]); LW = uP[7]; ASP = uRes.x/uRes.y; PX = 1.5/uRes.x;
  T = uTime*uP[2];
  KICKG = step(uKick, 0.12)*step(0.01, uP[23])*floor(uKickN);
  BLK = clamp(uP[5] + uBass*0.3*uP[12] + (uKick < 0.15 ? uP[23]*0.4 : 0.0), 0.0, 1.0);
  C1 = hsv(uP[14], uP[15], uP[16]); C2 = hsv(uP[17], uP[18], uP[19]); C3 = hsv(uP[20], uP[21], uP[22]);
  CAP = 0;
  int sc = int(uP[0] + 0.5);
  if(sc >= 6) sc = int(mod(floor(uBeats/(4.0*max(1.0, uP[1]))) + uP[4], 6.0));
  vec2 uv = vUv;
  if(uP[13] > 1.5 && sc != 0) uv.x = abs(vUv.x - 0.5) + 0.5;
  if(uP[13] < 0.5 && sc == 0) uv.x = vUv.x*0.5 + 0.5;        // bars without the mirror: one half, stretched
  float off = uP[8]*0.006;
  vec3 col;
  if(off > 1e-5){
    float fm = field(uv, sc), fl = field(uv - vec2(off, 0.0), sc), fr = field(uv + vec2(off, 0.0), sc);
    col = vec3(gmap(fr).r, gmap(fm).g, gmap(fl).b);
  } else col = gmap(field(uv, sc));
  col *= uP[9]*(0.92 + 0.16*uLevel*uP[12]);
  float g = hash(vUv*uRes + fract(uTime*7.13)*91.0) - 0.5;
  col += g*uP[10]*0.22;
  fragColor = vec4(max(col, 0.0), 1.0);
}`,
};
