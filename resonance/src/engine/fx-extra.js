// Effects added in 0.4. Same contract as effects.js (FX_PRELUDE + frag, uTex = input, uPrev = own history if feedback).
const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]) });

export const EXTRA_EFFECTS = [
  {
    id: 'lightrays', name: 'Light Rays',
    params: [P('intensity', 'Intensity', 0, 3, 1.2), P('length', 'Length', 0.05, 1, 0.45), P('threshold', 'Threshold', 0, 1, 0.35),
      P('beat', 'Beat boost', 0, 2, 0.8), P('cx', 'Center X', -0.5, 0.5, 0), P('cy', 'Center Y', -0.5, 0.5, 0)],
    frag: `void main(){ vec4 c = tx(vUv);
      vec2 ctr = vec2(0.5) + vec2(uP[4], uP[5]);
      vec2 d = (vUv - ctr)*uP[1]/32.0; vec2 uv = vUv; vec3 s = vec3(0); float w = 1.0, ws = 0.0;
      for(int i=0;i<32;i++){ uv -= d; vec3 t = tx(uv).rgb; s += max(t - uP[2], 0.0)*w; ws += w; w *= 0.95; }
      float boost = 1.0 + uP[3]*exp(-uKick*5.0);
      fragColor = vec4(c.rgb + s/ws*uP[0]*2.5*boost, max(c.a, min(1.0, luma(s/ws)*4.0))); }`,
  },
  {
    id: 'fringe', name: 'Chromatic Fringe',
    params: [P('amount', 'Amount', 0, 0.03, 0.006), P('rainbow', 'Rainbow edges', 0, 2, 0.8), P('beat', 'Beat boost', 0, 3, 1)],
    frag: `void main(){ vec2 e = 1.0/uRes;
      float l = luma(tx(vUv).rgb);
      vec2 g = vec2(luma(tx(vUv+vec2(e.x,0)).rgb) - luma(tx(vUv-vec2(e.x,0)).rgb), luma(tx(vUv+vec2(0,e.y)).rgb) - luma(tx(vUv-vec2(0,e.y)).rgb));
      float amt = uP[0]*(1.0 + uP[2]*exp(-uKick*6.0));
      vec2 dir = normalize(vUv - 0.5 + 1e-4);
      vec4 c = tx(vUv);
      float r = tx(vUv + dir*amt).r, b = tx(vUv - dir*amt).b;
      vec3 o = vec3(r, c.g, b);
      float edge = clamp(length(g)*6.0, 0.0, 1.0);
      vec3 rb = hsv2rgb(vec3(fract(dot(vUv, vec2(3.0, 5.0)) + uTime*0.1 + l), 0.9, 1.0));
      o += rb*edge*uP[1]*l;
      fragColor = vec4(o, c.a); }`,
  },
  {
    id: 'datamosh', name: 'Datamosh', feedback: true,
    params: [P('amount', 'Amount', 0, 1, 0.35), P('burst', 'Beat burst', 0, 1, 0.6), P('block', 'Block size (px)', 4, 64, 16),
      P('smear', 'Smear', 0, 4, 1.5), P('drift', 'Drift', 0, 1, 0.3), P('release', 'Release', 0, 1, 0.15)],
    frag: `void main(){
      vec2 bs = uRes/uP[2]; vec2 bi = floor(vUv*bs); vec2 bc = (bi + 0.5)/bs; vec2 e = 1.5/uRes;
      vec4 cur = tx(vUv);
      // motion vector from current vs previous (optical-flow style): v = -It * grad / |grad|^2
      float It = luma(tx(bc).rgb) - luma(texture(uPrev, bc).rgb);
      vec2 g = vec2(luma(tx(bc+vec2(e.x,0)).rgb) - luma(tx(bc-vec2(e.x,0)).rgb), luma(tx(bc+vec2(0,e.y)).rgb) - luma(tx(bc-vec2(0,e.y)).rgb));
      vec2 v = -It*g/(dot(g,g) + 0.002);
      v = clamp(v, -6.0, 6.0)*uP[3]/uRes*8.0;
      v += (vec2(hash(bi+1.3), hash(bi+7.1)) - 0.5)*uP[4]*0.004;
      float amt = clamp(uP[0] + uP[1]*exp(-uKick*3.0), 0.0, 1.0);
      float hold = step(hash(bi + floor(uKickN)*0.731), amt);
      hold *= step(uP[5]*0.25, hash(bi + floor(uTime*8.0)));      // some blocks release every frame
      vec4 prev = texture(uPrev, vUv - v);
      fragColor = mix(cur, prev, hold); }`,
  },
  {
    id: 'smear', name: 'Pixel Smear',
    params: [P('threshold', 'Threshold', 0, 1, 0.4), P('length', 'Length', 0, 0.6, 0.18), OPT('dir', 'Direction', ['Horizontal', 'Vertical', 'Both']),
      P('mix', 'Mix', 0, 1, 0.8), P('beat', 'Beat boost', 0, 2, 0.6)],
    frag: `void main(){ vec4 c = tx(vUv); vec3 m = vec3(0);
      float len = uP[1]*(1.0 + uP[4]*exp(-uKick*4.0));
      int d = int(uP[2]+0.5);
      for(int i=1;i<=28;i++){ float k = float(i)/28.0;
        vec2 o = d==0 ? vec2(len*k, 0.0) : d==1 ? vec2(0.0, len*k) : (mod(float(i),2.0) < 1.0 ? vec2(len*k, 0.0) : vec2(0.0, len*k));
        o.x *= hash1(floor(vUv.y*uRes.y/3.0)) < 0.5 ? 1.0 : -1.0;
        vec3 s = tx(vUv - o).rgb;
        m = max(m, s*step(uP[0], luma(s))*(1.0 - k*0.85)); }
      fragColor = vec4(mix(c.rgb, max(c.rgb, m), uP[3]), max(c.a, luma(m))); }`,
  },
  {
    id: 'tritone', name: 'Tritone (3 colors)',
    params: [P('darkHue', 'Dark hue', 0, 1, 0.0), P('darkBright', 'Dark brightness', 0, 0.5, 0.0), P('midHue', 'Mid hue', 0, 1, 0.99), P('midSat', 'Mid saturation', 0, 1, 1),
      P('highHue', 'Light hue', 0, 1, 0.0), P('highSat', 'Light saturation', 0, 1, 0.0), P('contrast', 'Contrast', 0.3, 3, 1.3), P('mix', 'Mix', 0, 1, 1)],
    frag: `void main(){ vec4 c = tx(vUv); float l = clamp((luma(c.rgb)-0.5)*uP[6]+0.5, 0.0, 1.0);
      vec3 d = hsv2rgb(vec3(uP[0], 0.9, uP[1])), m = hsv2rgb(vec3(uP[2], uP[3], 0.85)), h = hsv2rgb(vec3(uP[4], uP[5], 1.0));
      vec3 o = l < 0.5 ? mix(d, m, smoothstep(0.0, 0.5, l)) : mix(m, h, smoothstep(0.5, 1.0, l));
      fragColor = vec4(mix(c.rgb, o, uP[7]), c.a); }`,
  },
  {
    id: 'relief', name: 'Relief / Chrome',
    params: [P('height', 'Height', 0, 20, 6), P('angle', 'Light angle', 0, 1, 0.15), P('spec', 'Specular', 0, 2, 0.8), P('metal', 'Chrome stripes', 0, 1, 0.4),
      P('hue', 'Tint hue', 0, 1, 0.6), P('tint', 'Tint', 0, 1, 0.1), P('mix', 'Mix', 0, 1, 1)],
    frag: `void main(){ vec2 e = 1.5/uRes; vec4 c = tx(vUv);
      float hx = luma(tx(vUv+vec2(e.x,0)).rgb) - luma(tx(vUv-vec2(e.x,0)).rgb);
      float hy = luma(tx(vUv+vec2(0,e.y)).rgb) - luma(tx(vUv-vec2(0,e.y)).rgb);
      vec3 n = normalize(vec3(-hx*uP[0], -hy*uP[0], 1.0));
      float a = uP[1]*TAU; vec3 L = normalize(vec3(cos(a), sin(a), 0.8));
      float dif = max(dot(n, L), 0.0); vec3 r = reflect(vec3(0,0,-1), n);
      float spec = pow(max(dot(r, L), 0.0), 24.0)*uP[2];
      float stripes = smoothstep(0.3, 0.7, 0.5+0.5*sin(r.y*18.0 + r.x*6.0));
      float l = luma(c.rgb);
      vec3 base = vec3(l)*(0.35 + 0.8*dif) + spec;
      base = mix(base, base*(0.4 + 0.9*stripes), uP[3]);
      base = mix(base, base*hsv2rgb(vec3(uP[4], 0.8, 1.0))*1.4, uP[5]);
      fragColor = vec4(mix(c.rgb, base, uP[6]), c.a); }`,
  },
  {
    id: 'softframe', name: 'Soft Frame',
    params: [P('w', 'Width', 0.1, 1, 0.8), P('h', 'Height', 0.1, 1, 0.9), P('ragged', 'Ragged edge', 0, 1, 0.6), P('soft', 'Softness', 0.001, 0.3, 0.06),
      OPT('shape', 'Shape', ['Rectangle', 'Ellipse'])],
    frag: `void main(){ vec4 c = tx(vUv); vec2 p = (vUv - 0.5)*2.0;
      float n = (vnoise(vUv*vec2(60.0, 60.0) + uTime*0.3) - 0.5)*0.12*uP[2] + (vnoise(vUv*14.0 - uTime*0.1) - 0.5)*0.08*uP[2];
      float d = int(uP[4]+0.5)==0 ? max(abs(p.x)/uP[0], abs(p.y)/uP[1]) : length(p/vec2(uP[0], uP[1]));
      float m = smoothstep(1.0 + uP[3], 1.0 - uP[3], d + n);
      fragColor = vec4(c.rgb*m, c.a*m); }`,
  },
  {
    id: 'ledgrid', name: 'LED Grid',
    params: [P('cells', 'LEDs (vertical)', 16, 400, 90), P('gap', 'Gap', 0, 0.8, 0.25), P('round', 'Roundness', 0, 1, 0.5), P('glow', 'Glow', 0, 2, 0.6), P('boost', 'Brightness', 0.5, 3, 1.3)],
    frag: `void main(){ float n = uP[0]; vec2 g = vec2(n*uRes.x/uRes.y, n);
      vec2 cell = floor(vUv*g); vec2 f = fract(vUv*g) - 0.5; vec2 cuv = (cell + 0.5)/g;
      vec4 c = tx(cuv);
      float s = 0.5 - uP[1]*0.5; vec2 q = abs(f) - s + uP[2]*s; float d = length(max(q, 0.0)) - uP[2]*s;
      float led = smoothstep(0.03, -0.03, d);
      float glow = exp(-max(d, 0.0)*14.0)*uP[3]*0.4;
      fragColor = vec4(c.rgb*(led + glow)*uP[4], c.a); }`,
  },
  {
    id: 'lasers', name: 'Laser Lines',
    params: [P('count', 'Lasers', 1, 12, 5, { int: true }), P('width', 'Width', 0.5, 6, 1.5), P('speed', 'Speed', 0, 2, 0.4), P('hue', 'Hue', 0, 1, 0.78),
      P('beat', 'Flash on beat', 0, 1, 0.8), P('spread', 'Angle spread', 0, 1, 0.6)],
    frag: `void main(){ vec4 c = tx(vUv); vec2 p = vUv - 0.5; p.x *= uRes.x/uRes.y; vec3 add = vec3(0);
      int n = int(uP[0]+0.5);
      for(int i=0;i<12;i++){ if(i>=n) break; float fi = float(i);
        float a = (hash1(fi*3.1 + floor(uKickN*0.5))-0.5)*PI*uP[5] + sin(uTime*uP[1+1]*0.5 + fi)*0.3 + (mod(fi,2.0) < 1.0 ? 0.0 : PI*0.5);
        vec2 dir = vec2(cos(a), sin(a)); vec2 o = vec2(hash1(fi+1.7)-0.5, hash1(fi+4.1)-0.5)*0.6;
        float d = abs(dot(p - o, vec2(-dir.y, dir.x)))*uRes.y;
        float on = mix(1.0, step(0.35, hash1(fi + floor(uKickN))), uP[4]) * (0.4 + 0.6*mix(1.0, exp(-uKick*4.0), uP[4]));
        add += hsv2rgb(vec3(uP[3] + fi*0.02, 0.7, 1.0))*(smoothstep(uP[1], 0.0, d)*1.5 + 0.6*uP[1]/(d + 2.0))*on; }
      fragColor = vec4(c.rgb + add, max(c.a, min(1.0, luma(add)))); }`,
  },
  {
    id: 'sparks', name: 'Sparks / Dust',
    params: [P('amount', 'Amount', 0, 1, 0.5), P('speed', 'Speed', 0, 3, 1), OPT('dir', 'Direction', ['Falling', 'Rising', 'Floating']), P('hue', 'Hue', 0, 1, 0.08), P('size', 'Size', 0.5, 4, 1.2), P('streak', 'Streak', 0, 1, 0.6)],
    frag: `void main(){ vec4 c = tx(vUv); vec3 add = vec3(0); int d = int(uP[2]+0.5);
      for(int l=0;l<3;l++){ float fl = float(l); float sc = 40.0 + fl*35.0;
        vec2 uv = vUv*vec2(uRes.x/uRes.y, 1.0)*sc;
        float mv = uTime*uP[1]*(3.0 + fl*2.0);
        if(d==0) uv.y += mv; else if(d==1) uv.y -= mv; else uv += vec2(sin(uTime*0.3+fl), cos(uTime*0.2))*mv*0.2;
        vec2 id = floor(uv); vec2 f = fract(uv) - 0.5;
        float h = hash(id + fl*13.0);
        if(h > 1.0 - uP[0]*0.25){ vec2 o = vec2(hash(id+3.1), hash(id+5.7)) - 0.5; vec2 q = (f - o*0.7);
          q.y /= 1.0 + uP[5]*6.0*float(d < 2);
          float s = smoothstep(0.06*uP[4], 0.0, length(q));
          add += hsv2rgb(vec3(uP[3] + h*0.1, 0.6, 1.0))*s*(0.6 + 0.8*uLevel); } }
      fragColor = vec4(c.rgb + add, max(c.a, min(1.0, luma(add)))); }`,
  },
  {
    id: 'zoomstreak', name: 'Zoom Streaks',
    params: [P('strength', 'Strength', 0, 0.4, 0.06), P('burst', 'Kick burst', 0, 0.6, 0.25), P('glow', 'Center glow', 0, 2, 0.4)],
    frag: `void main(){ vec2 d = vUv - 0.5; float s = uP[0] + uP[1]*exp(-uKick*5.0);
      vec4 acc = vec4(0); float w = 0.0;
      for(int i=0;i<24;i++){ float k = float(i)/23.0; float wk = 1.0 - k*0.7; acc += tx(vUv - d*k*s)*wk; w += wk; }
      acc /= w;
      float g = uP[2]*0.02/(length(d) + 0.02)*(0.4 + uBass);
      fragColor = vec4(acc.rgb + g*acc.rgb, acc.a); }`,
  },
];
