// Foam Box: GPU particles held inside a container the size of the screen. They drift on a noise flow,
// spread out like a fluid (pressure from last frame's density), bounce off the walls and get squeezed
// into layers on the beat. They are splatted into a density field that is shaded as furry foam over water.
import { Program, FULLSCREEN_VS } from './gl.js';

const W = 384, H = 256; // 98304 particles

const NOISE = `
float fh(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(fh(i), fh(i+vec2(1,0)), f.x), mix(fh(i+vec2(0,1)), fh(i+vec2(1,1)), f.x), f.y); }`;

const SIM_FS = `#version 300 es
precision highp float;
in vec2 vUv;
layout(location=0) out vec4 oPos;
layout(location=1) out vec4 oVel;
uniform sampler2D uPos, uVel, uDen;
uniform float uTime, uDt, uAsp, uMargin, uTurb, uScale, uPressure, uGravity, uBounce, uSqueeze, uLayers, uLayerAmt, uSpeed;
uniform float uBass, uEnergy, uLevel, uKick, uKickN, uInit;
${NOISE}
float h1(float n){ return fract(sin(n)*43758.5453); }
// 2D curl of a noise potential: swirling, divergence-free flow
vec2 curl(vec2 p, float t){
  float e = 0.05;
  float a = vn(p + vec2(0.0, e) + t) - vn(p - vec2(0.0, e) + t);
  float b = vn(p + vec2(e, 0.0) + t) - vn(p - vec2(e, 0.0) + t);
  vec2 c = vec2(a, -b)/(2.0*e);
  p *= 2.3; t *= 1.4;
  a = vn(p + vec2(0.0, e) - t) - vn(p - vec2(0.0, e) - t);
  b = vn(p + vec2(e, 0.0) - t) - vn(p - vec2(e, 0.0) - t);
  return c + 0.5*vec2(a, -b)/(2.0*e); }
void main(){
  vec4 P = texture(uPos, vUv), V = texture(uVel, vUv);
  float seed = floor(vUv.x*${W}.0) + floor(vUv.y*${H}.0)*${W}.0;
  vec2 B = vec2(uAsp, 1.0)*(1.0 - uMargin);
  if(uInit > 0.5){
    // start as a blob in the middle: it bursts out and fills the box
    float a = h1(seed)*6.2831853, r = sqrt(h1(seed + 7.1))*0.35;
    oPos = vec4(cos(a)*r*B.x*0.6, sin(a)*r, 0.0, h1(seed + 3.3)); oVel = vec4(0.0); return; }
  vec2 p = P.xy, v = V.xy;
  float dt = uDt;
  // pressure: push away from crowded areas of the previous frame's density field
  vec2 uv = p/vec2(uAsp, 1.0)*0.5 + 0.5;
  vec2 px = 2.0/vec2(textureSize(uDen, 0));
  float dl = texture(uDen, uv - vec2(px.x, 0.0)).r, dr = texture(uDen, uv + vec2(px.x, 0.0)).r;
  float dd = texture(uDen, uv - vec2(0.0, px.y)).r, du = texture(uDen, uv + vec2(0.0, px.y)).r;
  vec2 f = -vec2(dr - dl, du - dd)*uPressure*2.5;
  // noise flow, stirred up by the bass
  f += curl(p*uScale + 3.0, uTime*0.15)*uTurb*(0.25 + 0.9*uBass + 0.4*uEnergy);
  f.y -= uGravity;
  // beat squeeze: walls push in along one axis (alternating every beat), then let go
  float sq = uSqueeze*exp(-uKick*5.0)*(0.6 + 0.8*uBass);
  float ax = mod(uKickN, 2.0);
  f += -vec2(ax*p.x/B.x, (1.0 - ax)*p.y)*sq*5.0;
  // layering: pull the foam into horizontal bands (the "stacked" look), strongest right after a kick
  float band = sin(p.y*uLayers*3.14159 + h1(floor(uKickN*0.25))*6.28);
  f.y += -band*uLayerAmt*(0.35 + 1.2*exp(-uKick*2.5));
  v += f*dt*uSpeed;
  v *= exp(-dt*2.2);
  p += v*dt*uSpeed;
  // container walls: bounce back in
  if(p.x >  B.x){ p.x =  B.x - (p.x - B.x); v.x = -abs(v.x)*uBounce; }
  if(p.x < -B.x){ p.x = -B.x + (-B.x - p.x); v.x =  abs(v.x)*uBounce; }
  if(p.y >  B.y){ p.y =  B.y - (p.y - B.y); v.y = -abs(v.y)*uBounce; }
  if(p.y < -B.y){ p.y = -B.y + (-B.y - p.y); v.y =  abs(v.y)*uBounce; }
  p = clamp(p, -B, B);
  oPos = vec4(p, 0.0, P.w); oVel = vec4(v, 0.0, 0.0); }`;

// particles -> density field (additive soft dots)
const SPLAT_VS = `#version 300 es
precision highp float;
uniform sampler2D uPos, uVel;
uniform float uAsp, uPoint, uFill;
out float vSpeed;
void main(){
  int id = gl_VertexID;
  ivec2 tc = ivec2(id % ${W}, id / ${W});
  vec4 P = texelFetch(uPos, tc, 0);
  vSpeed = length(texelFetch(uVel, tc, 0).xy);
  bool on = P.w < uFill;
  gl_Position = on ? vec4(P.x/uAsp, P.y, 0.0, 1.0) : vec4(9.0, 9.0, 0.0, 1.0);
  gl_PointSize = on ? uPoint : 0.0; }`;
const SPLAT_FS = `#version 300 es
precision highp float;
in float vSpeed;
out vec4 o;
uniform float uAmt;
void main(){ vec2 q = gl_PointCoord*2.0 - 1.0; float w = max(0.0, 1.0 - dot(q, q)); w *= w;
  o = vec4(w*uAmt, w*uAmt*vSpeed, 0.0, 0.0); }`;

// density field -> foam picture
const SHADE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uDen;
uniform float uAsp, uMirror, uTh, uDetail, uWater, uTime, uBright, uLevel, uStyle, uKick, uVeins;
uniform vec3 uFoam, uWaterCol, uCore, uMid, uLit, uLight;
${NOISE}
vec2 gE;
// slightly blurred density: smooth foam body instead of single particle bumps
// overlapping spheres: height = tallest sphere covering the point, 3 octaves
float puff1(vec2 pp){ vec2 ip = floor(pp), fp = fract(pp); float acc = 0.0;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){
    vec2 g = vec2(float(i), float(j)); vec2 c = g + vec2(fh(ip + g), fh(ip + g + 19.1))*0.7 + 0.15;
    float r = 0.55 + 0.35*fh(ip + g + 7.7); vec2 dv = fp - c;
    acc += exp(10.0*sqrt(max(r*r - dot(dv, dv), 0.0))); }
  return log(acc)/10.0 - 0.22; }                                  // smooth max: soft seams between puffs
float puffs(vec2 p){ return puff1(p)*0.6 + puff1(p*2.1 + 7.7)*0.3 + puff1(p*4.4 + 3.1)*0.15; }
float den(vec2 uv){ return 0.4*texture(uDen, uv).r + 0.15*(texture(uDen, uv + vec2(gE.x, 0.0)).r + texture(uDen, uv - vec2(gE.x, 0.0)).r
  + texture(uDen, uv + vec2(0.0, gE.y)).r + texture(uDen, uv - vec2(0.0, gE.y)).r); }
void main(){
  vec2 uv = vUv;
  if(uMirror > 0.5) uv.x = 0.5 - abs(uv.x - 0.5);           // left half mirrored to the right
  if(uMirror > 1.5) uv.y = 0.5 - abs(uv.y - 0.5);           // and top to bottom
  vec2 e = 1.5/vec2(textureSize(uDen, 0)); gE = e*1.3;
  float d = den(uv);
  float dx = den(uv + vec2(e.x, 0.0)) - den(uv - vec2(e.x, 0.0));
  float dy = den(uv + vec2(0.0, e.y)) - den(uv - vec2(0.0, e.y));
  // relief lighting from the density "height"
  vec3 n = normalize(vec3(-dx*3.0, -dy*3.0, 1.0));
  float light = clamp(dot(n, normalize(vec3(-0.45, 0.6, 0.65))), 0.0, 1.0);
  // fur: fine noise stretched across the slope (the hairy edge of the foam)
  vec2 q = uv*vec2(uAsp, 1.0);
  vec2 g = vec2(dx, dy); float gl = length(g) + 1e-5; vec2 gd = g/gl;
  vec2 qr = vec2(dot(q, gd), dot(q, vec2(-gd.y, gd.x)));
  float fur = vn(qr*vec2(40.0, 260.0)*uDetail + uTime*0.05)*0.6 + vn(q*120.0*uDetail)*0.4;
  if(uStyle > 0.5){
    // ---- storm clouds / smoke: overlapping round puffs at 3 scales (cauliflower cumulus)
    float bs = uStyle > 1.5 ? 0.35 : 1.0;                       // smoke: flatter, softer
    vec2 cq = q*2.2*uDetail + vec2(0.0, uTime*0.02);
    float H0 = puffs(cq), Hx = puffs(cq + vec2(0.01, 0.0)), Hy = puffs(cq + vec2(0.0, 0.01));
    vec2 fz = vec2(vn(cq*14.0) - 0.5, vn(cq*14.0 + 5.3) - 0.5) + 0.5*vec2(vn(cq*31.0) - 0.5, vn(cq*31.0 + 2.1) - 0.5);
    vec3 cn = normalize(vec3(-(Hx - H0)*bs*120.0 + fz.x*1.1*bs, -(Hy - H0)*bs*120.0 + fz.y*1.1*bs, 1.0));   // + fluffy fine detail
    float bump = clamp(H0/1.1, 0.0, 1.0);
    float h = d*(0.7 + 0.6*bump*bs + (1.0 - bs)*0.3);
    float m = smoothstep(uTh*0.3, uTh*0.75, h);
    // light inside the storm, slowly wandering, flaring on the kick
    vec2 lp = vec2(0.12*sin(uTime*0.13), 0.3 + 0.1*cos(uTime*0.17));
    vec2 lv = (uv - 0.5)*vec2(uAsp, 1.0) - lp*vec2(uAsp, 1.0)*0.5;
    float flare = 0.6 + 0.9*exp(-uKick*3.5)*uVeins + 0.3*uLevel;
    float near = exp(-dot(lv, lv)*1.6);
    float ndl = clamp(dot(cn, normalize(vec3(-lv*1.6, 0.3))), 0.0, 1.0);   // grazing light: rims glow, faces stay dark
    float occl = smoothstep(0.05, 0.6, bump);                    // valleys between puffs stay dark
    vec3 c = mix(uCore, uMid, (0.35 + 0.9*ndl)*occl);
    c = mix(c, uLit, pow(ndl, 3.0)*occl*(0.15 + 0.6*near));
    c += uLight*pow(ndl, 6.0)*near*flare*0.7*occl;
    // lightning veins: thin ridged lines over the lit cloud, flashing on the beat
    vec2 vq = q*2.6 + vec2(uTime*0.03, 0.0);
    float fb = vn(vq)*0.5 + vn(vq*2.2 + 5.0)*0.25 + vn(vq*4.7 + 9.0)*0.15 + vn(vq*9.8 + 2.0)*0.1;   // jagged
    float vr = 1.0 - abs(fb*2.0 - 1.0);
    float vein = pow(vr, 70.0);
    c += uLight*vein*uVeins*(0.2 + 1.6*exp(-uKick*4.0))*(0.3 + near)*m;
    // light glowing through the gaps between the clouds
    vec3 bg = uLight*near*0.45*flare + uCore*0.5;
    vec3 colc = mix(bg, c, m)*uBright*(0.9 + 0.25*uLevel);
    fragColor = vec4(colc, max(m, near*0.35*flare)); return;
  }
  float foam = smoothstep(uTh*0.55, uTh*1.15, d + (fur - 0.5)*0.18*uTh);
  float crev = smoothstep(0.0, 0.7, gl*6.0/uTh)*0.35;          // darker creases where foam folds
  vec3 fc = uFoam*(0.62 + 0.5*light)*(0.7 + 0.45*fur)*(1.0 - crev);
  // water: thin film between foam patches (teal), with a little shimmer
  float wm = smoothstep(uTh*0.06, uTh*0.4, d)*(1.0 - foam);
  float sh = vn(q*18.0 + vec2(uTime*0.2, 0.0));
  vec3 wc = uWaterCol*(0.55 + 0.45*sh)*(0.6 + 0.6*light);
  vec3 col = fc*foam + wc*wm*uWater;
  col *= uBright*(0.85 + 0.3*uLevel);
  float a = max(foam, wm*uWater);
  fragColor = vec4(col, a); }`;

export class FoamBox {
  constructor(gl) {
    this.gl = gl;
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('Foam needs float render targets (EXT_color_buffer_float)');
    this.sim = new Program(gl, FULLSCREEN_VS, SIM_FS, 'foam-sim');
    this.splat = new Program(gl, SPLAT_VS, SPLAT_FS, 'foam-splat');
    this.shade = new Program(gl, FULLSCREEN_VS, SHADE_FS, 'foam-shade');
    this.vao = gl.createVertexArray();
    this.bufs = [this._make(), this._make()];
    this.cur = 0;
    this.init = true;
    this.den = null; this.dw = 0; this.dh = 0;
  }

  _tex(w, h, fmt, type, filter) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, fmt, w, h, 0, gl.RGBA, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  _make() {
    const gl = this.gl;
    const pos = this._tex(W, H, gl.RGBA32F, gl.FLOAT, gl.NEAREST), vel = this._tex(W, H, gl.RGBA32F, gl.FLOAT, gl.NEAREST);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pos, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, vel, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { pos, vel, fb };
  }

  // density field at ~1/3 of the layer resolution (soft anyway, and cheap)
  _density(tw, th) {
    const gl = this.gl;
    const w = Math.max(64, Math.round(tw / 3)), h = Math.max(36, Math.round(th / 3));
    if (this.den && this.dw === w && this.dh === h) return;
    if (this.den) { gl.deleteTexture(this.den); gl.deleteFramebuffer(this.denFb); }
    this.den = this._tex(w, h, gl.RGBA16F, gl.HALF_FLOAT, gl.LINEAR);
    this.denFb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.denFb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.den, 0);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    this.dw = w; this.dh = h;
  }

  step(prm, a, dt, time, quad, target, hsv) {
    const gl = this.gl;
    const asp = target.w / target.h;
    this._density(target.w, target.h);
    if (prm.reset) this.init = true;
    const src = this.bufs[this.cur], dst = this.bufs[1 - this.cur];
    // 1. simulate (reads last frame's density for pressure)
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.viewport(0, 0, W, H);
    gl.disable(gl.BLEND);
    this.sim.use().tex('uPos', 0, src.pos).tex('uVel', 1, src.vel).tex('uDen', 2, this.den)
      .f1('uTime', time).f1('uDt', Math.min(dt, 1 / 25)).f1('uAsp', asp).f1('uMargin', prm.margin)
      .f1('uTurb', prm.turb).f1('uScale', prm.scale).f1('uPressure', prm.pressure).f1('uGravity', prm.gravity)
      .f1('uBounce', prm.bounce).f1('uSqueeze', prm.squeeze).f1('uLayers', prm.layers).f1('uLayerAmt', prm.layerAmt)
      .f1('uSpeed', prm.speed).f1('uBass', a.bass).f1('uEnergy', a.energy || 0).f1('uLevel', a.level)
      .f1('uKick', a.kickT ?? 9).f1('uKickN', a.kickN || 0).f1('uInit', this.init ? 1 : 0);
    quad.draw();
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    this.init = false;
    this.cur = 1 - this.cur;

    // 2. splat into the density field
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.denFb);
    gl.viewport(0, 0, this.dw, this.dh);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    const pt = Math.max(4, 11 * (this.dh / 360));
    // a box evenly filled with all particles reads ~1.0
    const amt = (this.dw * this.dh) / (W * H * pt * pt * 0.27);
    this.splat.use().tex('uPos', 0, dst.pos).tex('uVel', 1, dst.vel).f1('uAsp', asp).f1('uPoint', pt).f1('uFill', prm.fill).f1('uAmt', amt);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.POINTS, 0, W * H);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);

    // 3. shade the foam into the layer
    target.bind();
    const fc = hsv(prm.foamHue, prm.foamSat, 1), wc = hsv(prm.waterHue, 0.5, 0.75);
    const ch = prm.cloudHue, cc = hsv(ch, 0.85, 0.09), cm = hsv(ch, 0.7, 0.42), cl = hsv((ch + 0.93) % 1, 0.45, 0.85, ch), lc = hsv(prm.lightHue, 0.6, 1);
    this.shade.use().f1('uStyle', prm.style).f1('uKick', a.kickT ?? 9).f1('uVeins', prm.veins)
      .f3('uCore', cc[0], cc[1], cc[2]).f3('uMid', cm[0], cm[1], cm[2]).f3('uLit', cl[0], cl[1], cl[2]).f3('uLight', lc[0], lc[1], lc[2]).tex('uDen', 0, this.den).f1('uAsp', asp).f1('uMirror', prm.mirror).f1('uTh', 0.75 * Math.max(prm.fill, 0.05))
      .f1('uDetail', prm.detail).f1('uWater', prm.water).f1('uTime', time).f1('uBright', prm.bright).f1('uLevel', a.level)
      .f3('uFoam', fc[0], fc[1], fc[2]).f3('uWaterCol', wc[0], wc[1], wc[2]);
    quad.draw();
  }

  dispose() {
    const gl = this.gl;
    for (const b of this.bufs) { gl.deleteTexture(b.pos); gl.deleteTexture(b.vel); gl.deleteFramebuffer(b.fb); }
    if (this.den) { gl.deleteTexture(this.den); gl.deleteFramebuffer(this.denFb); }
    gl.deleteVertexArray(this.vao);
    this.sim.dispose(); this.splat.dispose(); this.shade.dispose();
  }
}

const OPT = (key, label, options, value = 0) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]) });
export const FOAM_GENERATOR = {
  id: 'foambox', name: 'Container: foam / clouds / smoke', particles: true,
  params: [
    OPT('style', 'Look', ['Foam', 'Storm clouds', 'Smoke']),
    { key: 'fill', label: 'Amount', min: 0.05, max: 1, value: 0.8 },
    { key: 'margin', label: 'Wall inset', min: 0, max: 0.4, value: 0.04 },
    { key: 'turb', label: 'Noise flow', min: 0, max: 3, value: 1.4 },
    { key: 'scale', label: 'Noise size', min: 0.3, max: 6, value: 1.6 },
    { key: 'pressure', label: 'Spread (fluid)', min: 0, max: 3, value: 1.0 },
    { key: 'speed', label: 'Speed', min: 0.1, max: 3, value: 1 },
    { key: 'bounce', label: 'Wall bounce', min: 0, max: 1, value: 0.6 },
    { key: 'gravity', label: 'Gravity', min: -2, max: 2, value: 0 },
    { key: 'squeeze', label: 'Beat squeeze', min: 0, max: 2, value: 0.8 },
    { key: 'layers', label: 'Layer count', min: 2, max: 30, value: 12, int: true },
    { key: 'layerAmt', label: 'Layering', min: 0, max: 2, value: 0.6 },
    OPT('mirror', 'Mirror', ['Off', 'Left / right', '4-way']),
    { key: 'detail', label: 'Fur detail', min: 0.3, max: 3, value: 1 },
    { key: 'foamHue', label: 'Foam tint', min: 0, max: 1, value: 0.58 },
    { key: 'foamSat', label: 'Foam colour', min: 0, max: 1, value: 0.08 },
    { key: 'water', label: 'Water', min: 0, max: 1, value: 0.7 },
    { key: 'waterHue', label: 'Water hue', min: 0, max: 1, value: 0.44 },
    { key: 'cloudHue', label: 'Cloud hue', min: 0, max: 1, value: 0.47 },
    { key: 'lightHue', label: 'Inner light hue', min: 0, max: 1, value: 0.15 },
    { key: 'veins', label: 'Lightning in clouds', min: 0, max: 2, value: 1 },
    { key: 'bright', label: 'Brightness', min: 0, max: 2, value: 1 },
  ],
  frag: 'void main(){ fragColor = vec4(0.0); }',
};
