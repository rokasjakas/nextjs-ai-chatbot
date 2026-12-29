// Water Reflection: the lower part of the picture (or the lower part of every mapping slice) becomes water that mirrors
// what is above it. Four surfaces: lake, wet street with puddles, rain drops, rippled glass. The kick sends a ring over it.
const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]) });
const MAX = 32;

class Areas {
  constructor() { this.A = new Float32Array(MAX * 2); this.B = new Float32Array(MAX * 2); this.n = 0; this.t = 0; }
  run(R, src, uP, a, dt) {
    this.t += dt * uP[5]; this.n = 0; const only = Math.round(uP[20]);
    R.app.project.mapping.screens.forEach((sc, i) => {
      if (only ? only !== i + 1 : !sc.enabled) return;
      for (const s of sc.slices) if (s.enabled && this.n < MAX) { const I = s.input, k = this.n++ * 2; this.A[k] = I.x; this.A[k + 1] = 1 - I.y - I.h; this.B[k] = I.w; this.B[k + 1] = I.h; }
    });
  }
  bind(p) { p.v2('uSa', this.A).v2('uSb', this.B).i1('uN', this.n).f1('uT', this.t); }
  dispose() {}
}

export const WATER = {
  id: 'waterreflect', name: 'Water Reflection',
  params: [
    OPT('where', 'Where', ['Below the water line', 'In every slice (Advanced Output)', 'Whole picture under water']), OPT('style', 'Surface', ['Lake', 'Wet street', 'Rain', 'Rippled glass']),
    P('line', 'Water line', 0.05, 0.95, 0.42), P('waves', 'Waves', 0, 1, 0.45), P('size', 'Wave size', 0, 1, 0.5), P('speed', 'Speed', 0, 3, 0.8), P('wind', 'Wind', -1, 1, 0.15),
    P('blur', 'Blur', 0, 1, 0.12), P('mirror', 'Reflection', 0, 1, 0.9), P('persp', 'Perspective', 0, 1, 0.75),
    P('glint', 'Glints', 0, 1, 0.45), P('hue', 'Glint colour', 0, 1, 0.55), P('sat', 'Glint saturation', 0, 1, 0), P('bright', 'Glint brightness', 0, 1, 1),
    P('waterHue', 'Water colour', 0, 1, 0.55), P('waterSat', 'Water saturation', 0, 1, 0.7), P('waterBright', 'Water brightness', 0, 1, 0.25), P('tint', 'Water colour amount', 0, 1, 0.15),
    P('kick', 'Ring on the kick', 0, 1, 0.35), P('edge', 'Soft shore', 0, 1, 0.05),
    OPT('screen', 'Slices of', ['All screens', ...Array.from({ length: 8 }, (_, i) => 'Screen ' + (i + 1))]),
  ],
  frag: `uniform vec2 uSa[${MAX}], uSb[${MAX}]; uniform int uN; uniform float uT;
float fb(vec2 p){ return vnoise(p)*0.55 + vnoise(p*2.1 + 7.3)*0.3 + vnoise(p*4.3 - 3.1)*0.15; }
// rain: every cell gets a drop now and then, its ring grows and fades; returns the slope of the rings
vec2 rain(vec2 p, float t){
  vec2 g = vec2(0.0), c0 = floor(p);
  for(int j = -1; j <= 1; j++) for(int i = -1; i <= 1; i++){
    vec2 c = c0 + vec2(i, j); float h = hash(c + 3.7), tt = t*(0.7 + 0.5*h) + h*9.0, n = floor(tt), f = fract(tt);
    vec2 o = c + 0.15 + 0.7*vec2(hash(c + n*1.7), hash(c.yx + n*2.3 + 5.0)); vec2 d = p - o; float r = length(d);
    float w = (r - f*1.1)*18.0; g += d/max(r, 1e-3)*sin(w)*exp(-w*w*0.09)*(1.0 - f)*(1.0 - f);
  }
  return g; }
float height(vec2 p, int st){ float s = uT; vec2 w = vec2(uP[6]*uT*1.4, 0.0);
  if(st == 3) return vnoise(p*0.55 + vec2(s*0.35, -s*0.2) + w) + 0.5*vnoise(p*1.1 - vec2(s*0.3, s*0.25) + w);
  return fb(p + vec2(s*0.25, s*0.9) + w)*0.6 + fb(p*1.37 + vec2(-s*0.35, s*0.6) + w*1.3 + 11.0)*0.4; }
void main(){
  int where = int(uP[0] + 0.5), st = int(uP[1] + 0.5); vec4 src = tx(vUv); fragColor = src;
  vec2 A = vec2(0.0), B = vec2(1.0);
  if(where == 1){ bool hit = false; for(int i = 0; i < ${MAX}; i++){ if(i >= uN) break; vec2 d = vUv - uSa[i]; if(d.x >= 0.0 && d.y >= 0.0 && d.x <= uSb[i].x && d.y <= uSb[i].y){ A = uSa[i]; B = uSb[i]; hit = true; } } if(!hit) return; }
  vec2 l = (vUv - A)/B; float L = where == 2 ? 1.0 : uP[2]; if(l.y > L) return;
  float asp = uRes.x*B.x/(uRes.y*B.y), dep = (L - l.y)/L;                                   // 0 at the shore, 1 at the bottom
  float per = where == 2 ? 0.0 : uP[9], z = mix(1.0, 1.0/(dep*1.6 + 0.12), per), sc = mix(9.0, 1.6, uP[4]);
  // the surface seen at an angle: far waves are small and flat, near ones big
  vec2 p = vec2((l.x - 0.5)*asp*mix(1.0, z*0.55, per), mix(-dep*1.2, z*0.9, per))*sc; if(st < 2) p.y *= mix(1.0, 2.6, per);
  float e = 0.06; vec2 g;
  float h0 = height(p, st);
  if(st == 2) g = rain(p*1.1, uT*1.3)*0.95 + 0.25*vec2(height(p + vec2(e, 0), 0) - h0, height(p + vec2(0, e), 0) - h0)/e*0.3;
  else g = vec2(height(p + vec2(e, 0), st) - h0, height(p + vec2(0, e), st) - h0)/e*(st == 3 ? 0.8 : 0.45);
  if(uP[18] > 0.0){ float t = uKick, r = length((l - vec2(0.5, L*0.45))*vec2(asp, mix(1.0, 2.6, per))), w = (r - t*1.3)*16.0; g += vec2(l.x - 0.5, 0.6)*sin(w)*exp(-w*w*0.05)*exp(-t*2.2)*uP[18]*2.2; }
  float pud = 1.0; if(st == 1){ pud = smoothstep(0.42, 0.56, fb(vec2((l.x - 0.5)*asp*mix(1.0, z*0.5, per), z*1.3)*1.5 + 4.0)); g = g*mix(0.55, 0.3, pud) + (1.0 - pud)*(vec2(hash(floor(vUv*uRes*0.5)), hash(floor(vUv*uRes*0.5) + 9.0)) - 0.5)*0.35; }
  float amp = uP[3]*mix(1.0, 0.25 + dep*0.9, per);
  vec2 d = g*amp*vec2(0.045/asp*1.6, 0.11); vec2 q; float k = min(1.0, (1.0 - L)/max(L, 1e-3));
  if(where == 2) q = l + d; else q = vec2(l.x + d.x, L + abs((L - l.y)*k + d.y));
  // rough water smears the reflection up and down, more with the distance from the shore
  float bl = (uP[7] + (1.0 - pud)*0.35)*(where == 2 ? 0.05 : 0.02 + 0.1*dep); vec4 s = vec4(0.0); float ws = 0.0, jit = hash(vUv*uRes) - 0.5;
  for(int i = 0; i < 11; i++){ float f = bl < 0.0006 ? 0.0 : (float(i) - 5.0 + jit)/5.0, w = exp(-f*f*2.0); vec2 u = q + vec2(sin(float(i)*2.4)*0.25, f)*bl; u = 1.0 - abs(1.0 - abs(u)); s += tx(A + clamp(u, 0.001, 0.999)*B)*w; ws += w; if(bl < 0.0006) break; }
  s /= ws;
  float fres = where == 2 ? 1.0 : mix(1.0, 1.0 - 0.35*dep, 0.8)*mix(0.4, 1.0, pud);
  vec3 wat = hsv2rgb(vec3(uP[14], uP[15], uP[16]));
  vec4 o = vec4(mix(s.rgb*fres, wat, uP[17]*(0.6 + 0.4*dep)), max(s.a, uP[17]));
  // glints: the crests that catch the light, long and flat
  float gl = 0.0; if(uP[10] > 0.0){
    // short bright strokes: a long flat wave broken up by finer ripples, more of them where the waves are steep
    if(st < 2){ vec2 gp = p*vec2(0.8, 2.3) + vec2(uT*0.35 + uP[6]*uT, uT*0.8); float a = fb(gp), b = vnoise(p*vec2(3.2, 8.0) + vec2(-uT*0.9, uT*1.7)), n = a*0.62 + b*0.38;
      float th = 0.80 - uP[10]*0.2; gl = smoothstep(th, th + 0.035 + 0.03*dep, n)*pud; }
    else gl = smoothstep(0.45, 1.1, length(g))*0.55;
    gl *= min(1.0, 0.35 + uP[10])*(0.75 + 0.25*luma(s.rgb)); }
  o.rgb += hsv2rgb(vec3(uP[11], uP[12], uP[13]))*gl; o.a = max(o.a, min(gl, 1.0));
  float m = uP[8]*(where == 2 ? 1.0 : smoothstep(0.0, uP[19]*0.4 + 0.004, dep));
  fragColor = clamp(mix(src, o, m), 0.0, 1.0); }`,
  stage: () => new Areas(),
};
