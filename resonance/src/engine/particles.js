// GPU particle swarm (Transcend-style): state lives in float textures, simulated by a fragment shader
// (ping-pong, MRT: position + velocity) and drawn as velocity-stretched streaks + small bubble sprites.
import { Program, FULLSCREEN_VS } from './gl.js';
import { MODEL_NAMES, loadModel } from './models3d.js';

const W = 512, H = 256; // 131072 particles

const SIM_FS = `#version 300 es
precision highp float;
in vec2 vUv;
layout(location=0) out vec4 oPos;
layout(location=1) out vec4 oVel;
uniform sampler2D uPos, uVel, uModel;
uniform float uTime, uDt, uShape, uTurb, uSpeed, uSize, uBass, uEnergy, uLevel, uKick, uInit;
float h1(float n){ return fract(sin(n)*43758.5453); }
vec3 h3(float n){ return vec3(h1(n), h1(n+17.31), h1(n+41.7)); }
// cheap divergence-free-ish swirl field (sum of rotated sine waves)
vec3 curl(vec3 p, float t){
  vec3 a = vec3(sin(p.y*1.7 + t*0.6) + cos(p.z*2.3 - t*0.4), sin(p.z*1.9 - t*0.5) + cos(p.x*2.1 + t*0.3), sin(p.x*1.5 + t*0.7) + cos(p.y*2.7 - t*0.2));
  vec3 b = vec3(sin(p.z*4.1 + t) , sin(p.x*3.7 - t*1.1), sin(p.y*4.3 + t*0.9));
  return a + 0.5*b; }
vec3 modelPt(float R){ return texelFetch(uModel, ivec2(gl_FragCoord.xy), 0).xyz*R*1.35; }
vec3 spawn(float seed, float shape, float R){
  vec3 r = h3(seed + floor(uTime*7.0)*0.013);
  if(shape > 3.5) return modelPt(R) + (r - 0.5)*0.02;                                                         // a 3D model's surface
  float a = r.x*6.2831853, u = r.y*2.0 - 1.0;
  if(shape < 0.5) return vec3(cos(a)*R*(0.2 + 0.5*r.z), -1.2 + r.y*0.2, sin(a)*R*(0.2 + 0.5*r.z));            // tornado: base
  if(shape < 1.5){ float s = sqrt(1.0-u*u); return vec3(cos(a)*s, u, sin(a)*s)*R*(0.6 + 0.4*r.z); }           // cloud
  if(shape < 2.5) return vec3(cos(a)*R, (r.z-0.5)*0.2, sin(a)*R);                                              // ring
  return vec3((r.x*2.0-1.0)*1.6, 0.0, (r.y*2.0-1.0)*0.8);                                                       // wave
}
void main(){
  vec4 P = texture(uPos, vUv), V = texture(uVel, vUv);
  float seed = (floor(vUv.x*${W}.0) + floor(vUv.y*${H}.0)*${W}.0);
  float R = uSize*(0.45 + 0.8*uEnergy + 0.25*uBass);
  if(uInit > 0.5){ oPos = vec4(spawn(seed, uShape, R), h1(seed)*4.0); oVel = vec4(0.0, 0.0, 0.0, h1(seed+3.0)); return; }
  vec3 p = P.xyz, v = V.xyz; float life = P.w - uDt;
  vec3 f = vec3(0.0);
  float rxz = length(p.xz) + 1e-3;
  vec3 tang = vec3(-p.z, 0.0, p.x)/rxz;
  if(uShape < 0.5){            // tornado / twister
    float Ry = R*(0.15 + 0.45*clamp((p.y + 1.2)/2.4, 0.0, 1.0));
    f += tang*(1.6/(rxz + 0.25)) + vec3(0.0, 0.55, 0.0);
    f += vec3(p.x, 0.0, p.z)/rxz*(Ry - rxz)*3.0;
    if(p.y > 1.3) life = -1.0;
  } else if(uShape < 1.5){     // cloud: shell attractor
    float r = length(p) + 1e-3; f += -p/r*(r - R)*2.5 + tang*0.6;
  } else if(uShape < 2.5){     // vortex ring
    vec3 c = vec3(p.x, 0.0, p.z)/rxz*R; vec3 d = p - c; float dl = length(d) + 1e-3;
    vec3 around = cross(normalize(c), d/dl);
    f += -d/dl*(dl - 0.18*R)*3.0 + around*1.8 + tang*0.4;
  } else if(uShape > 3.5){     // a 3D model: every particle belongs to a point of its surface and drifts off it as smoke
    vec3 tg = modelPt(R);
    f += (tg - p)*5.0 + vec3(0.0, 0.25, 0.0);
    v *= exp(-uDt*2.5);
  } else {                     // wave sheet
    float y = sin(p.x*2.2 + uTime*0.9)*0.35*(0.6 + uEnergy) + sin(p.z*3.0 - uTime*0.7)*0.15;
    f += vec3(0.25, (y - p.y)*4.0, 0.0);
    if(abs(p.x) > 1.8) life = -1.0;
  }
  f += curl(p*1.3, uTime)*(uTurb*(0.6 + 1.6*uBass));
  f += curl(p*3.1 + 7.0, uTime*1.7)*uTurb*0.6*uLevel;
  v += f*uDt*uSpeed;
  v *= exp(-uDt*1.6);
  p += v*uDt*uSpeed;
  if(life < 0.0 || length(p) > 4.0){ p = spawn(seed, uShape, R); v = vec3(0.0); life = 2.0 + h1(seed + uTime)*3.0; }
  oPos = vec4(p, life); oVel = vec4(v, V.w); }`;

// Drawing: every particle is an anti-aliased ribbon from its position back along its velocity
// ("hair": bright head, fading tail, soft gaussian edge) plus an optional soft glowing dot.
// Everything adds up in a half-float buffer and is tone-mapped at the end: smooth gradients, no banding.
const DRAW_VS = `#version 300 es
precision highp float;
uniform sampler2D uPos, uVel;
uniform float uStreak, uAspect, uTime, uOrbit, uCam, uTilt, uMode, uWidth, uDot, uStride;
uniform vec2 uRes;
out float vSpeed; out float vFade; out vec2 vQ; out float vGain;
vec4 project(vec3 p){
  float a = uOrbit + uCam*6.2831853;
  float c = cos(a), s = sin(a);
  p.xz = mat2(c, -s, s, c)*p.xz;
  float tl = 0.25 + uTilt*1.2;
  p.yz = mat2(cos(tl), -sin(tl), sin(tl), cos(tl))*p.yz;
  float z = p.z + 3.2;
  return vec4(p.x*1.9/uAspect, p.y*1.9, 0.0, z);
}
void main(){
  bool ribbon = uMode < 0.5;
  int id = ribbon ? gl_VertexID/6 : gl_VertexID;
  id = int(float(id)*uStride);
  int corner = gl_VertexID - (gl_VertexID/6)*6;
  ivec2 tc = ivec2(id % ${W}, id / ${W});
  vec4 P = texelFetch(uPos, tc, 0), V = texelFetch(uVel, tc, 0);
  vec4 h = project(P.xyz);
  vSpeed = length(V.xyz);
  vFade = clamp(P.w, 0.0, 1.0)*clamp(4.0 - h.w, 0.0, 1.0)*step(0.2, h.w);
  if(!ribbon){
    gl_Position = h;
    float sz = uDot/h.w;
    gl_PointSize = max(sz, 1.5);
    vGain = min(1.0, sz*sz/2.25); // sub-pixel dots: keep the energy, not the size
    vQ = vec2(0.0);
    return;
  }
  vec4 t = project(P.xyz - V.xyz*uStreak);
  // corners: (along 0 = head / 1 = tail, side -1 / +1)
  int k = corner == 0 ? 0 : corner == 1 ? 1 : corner == 2 ? 2 : corner == 3 ? 2 : corner == 4 ? 1 : 3;
  float along = (k == 2 || k == 3) ? 1.0 : 0.0;
  float side = (k == 1 || k == 3) ? 1.0 : -1.0;
  vec2 hs = h.xy/h.w*0.5*uRes, ts = t.xy/t.w*0.5*uRes;      // screen pixels
  vec2 d = ts - hs; float len = length(d);
  vec2 dir = len > 1e-3 ? d/len : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  float w = uWidth/h.w;                                      // half width in pixels (shrinks with distance)
  float wd = max(w, 0.75);                                   // never thinner than ~1.5 px: no aliasing
  vGain = min(1.0, w/wd)*(len < 1.0 ? 0.5 : 1.0);
  vec2 sp = mix(hs, ts, along) + nrm*side*(wd + 1.0) + dir*(along > 0.5 ? 1.0 : -1.0)*wd;
  float z = mix(h.w, t.w, along);
  gl_Position = vec4(sp/(0.5*uRes)*z, 0.0, z);
  vQ = vec2(along, side*(wd + 1.0)/wd);
}`;

const DRAW_FS = `#version 300 es
precision highp float;
in float vSpeed; in float vFade; in vec2 vQ; in float vGain;
out vec4 fragColor;
uniform vec3 uColA, uColB; uniform float uBright, uMode;
void main(){
  float k = clamp(vSpeed*0.6, 0.0, 1.0);
  vec3 c = mix(uColA, uColB, k);
  float a;
  if(uMode < 0.5){
    float across = vQ.y;
    a = exp(-across*across*2.2);                 // soft gaussian edge (anti-aliased)
    a *= mix(1.0, 0.08, pow(vQ.x, 0.8));          // bright head, tail fades out like a hair
  } else if(uMode < 1.5){
    vec2 q = gl_PointCoord*2.0 - 1.0; float r2 = dot(q, q);
    a = exp(-r2*3.5)*step(r2, 1.0);              // soft glowing dot
  } else {
    vec2 q = gl_PointCoord*2.0 - 1.0; float r = length(q);
    a = smoothstep(1.0, 0.8, r)*(0.3 + 0.7*smoothstep(0.45, 0.92, r)); // bubble
  }
  fragColor = vec4(c*a*vFade*vGain*uBright, 1.0);
}`;

const TONE_FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 fragColor;
uniform sampler2D uAcc; uniform float uExposure;
void main(){
  vec3 x = texture(uAcc, vUv).rgb*uExposure;
  vec3 c = 1.0 - exp(-x);                        // filmic-ish soft shoulder: dense areas glow instead of clipping
  float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233)))*43758.5453);
  fragColor = vec4(c + (n - 0.5)/255.0, 1.0);    // dither: no banding in the dark gradients
}`;

export class Swarm {
  constructor(gl) {
    this.gl = gl;
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('Swarm needs float render targets (EXT_color_buffer_float)');
    this.sim = new Program(gl, FULLSCREEN_VS, SIM_FS, 'swarm-sim');
    this.draw = new Program(gl, DRAW_VS, DRAW_FS, 'swarm-draw');
    this.tone = new Program(gl, FULLSCREEN_VS, TONE_FS, 'swarm-tone');
    this.acc = null; // half-float accumulation buffer at the target size
    this.vao = gl.createVertexArray();
    this.bufs = [this._make(), this._make()];
    this.cur = 0;
    this.init = true;
  }

  _tex() {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, W, H, 0, gl.RGBA, gl.FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  _make() {
    const gl = this.gl;
    const pos = this._tex(), vel = this._tex();
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pos, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, vel, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { pos, vel, fb };
  }

  // prm: { shape, turb, speed, size, streak, hueA, hueB, orbit }, a: audio values; target: FBO (already bound by caller is not assumed)
  step(prm, a, dt, time, quad, target, hsv) {
    const gl = this.gl;
    const src = this.bufs[this.cur], dst = this.bufs[1 - this.cur];
    // 1. simulate
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.viewport(0, 0, W, H);
    gl.disable(gl.BLEND);
    // a 3D model as the shape: its surface sampled once into a texture (one point per particle); cloud meanwhile
    let shape = Math.round(prm.shape);
    if (shape >= 4) {
      const mi = shape - 4;
      this.models ||= {};
      if (!this.models[mi]) { this.models[mi] = 'loading'; loadModel(mi).then((m) => { this.models[mi] = this._modelTex(m); }); }
      if (this.models[mi] === 'loading') shape = 1;
      else { if (this.lastShape !== shape) this.init = true; this.modelTex = this.models[mi]; }
    }
    this.lastShape = shape;
    this.sim.use().tex('uPos', 0, src.pos).tex('uVel', 1, src.vel).tex('uModel', 2, this.modelTex || src.pos)
      .f1('uTime', time).f1('uDt', Math.min(dt, 1 / 20)).f1('uShape', shape).f1('uTurb', prm.turb).f1('uSpeed', prm.speed)
      .f1('uSize', prm.size).f1('uBass', a.bass).f1('uEnergy', a.energy || 0).f1('uLevel', a.level).f1('uKick', a.kickT ?? 9).f1('uInit', this.init ? 1 : 0);
    quad.draw();
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    this.init = false;
    this.cur = 1 - this.cur;
    // 2. draw every particle additively into a half-float buffer at the target's size
    const acc = this._accFor(target.w, target.h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, acc.fb);
    gl.viewport(0, 0, acc.w, acc.h);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    const look = prm.look ?? 0, density = Math.max(0.1, Math.min(1, prm.density ?? 1));
    const n = Math.floor(W * H * density), stride = 1 / density;
    const res = target.h / 1080; // sizes are given for 1080p and scale with the output
    const bright = 0.06 * (0.6 + a.bass * 0.9 + (a.energy || 0) * 0.5) * (prm.bright ?? 1) / Math.sqrt(density);
    const ca = hsv(prm.hueA, 0.85, 1), cb = hsv(prm.hueB, 0.6, 1);
    const d = this.draw.use().tex('uPos', 0, dst.pos).tex('uVel', 1, dst.vel)
      .f1('uStreak', prm.streak).f1('uAspect', target.w / target.h).f1('uTime', time).f1('uOrbit', prm.orbit).f1('uCam', prm.cam || 0).f1('uTilt', prm.tilt || 0)
      .f2('uRes', acc.w, acc.h).f1('uStride', stride)
      .f3('uColA', ca[0], ca[1], ca[2]).f3('uColB', cb[0], cb[1], cb[2]);
    gl.bindVertexArray(this.vao);
    const thick = prm.thick ?? 1;
    if (look === 0) {
      // hair: thin soft ribbons + a faint head dot
      d.f1('uMode', 0).f1('uWidth', 1.1 * thick * res * 3.2).f1('uBright', bright);
      gl.drawArrays(gl.TRIANGLES, 0, n * 6);
      d.f1('uMode', 1).f1('uDot', 7 * thick * res * 3.2 / 3).f1('uBright', bright * 0.5);
      gl.drawArrays(gl.POINTS, 0, n);
    } else if (look === 1) {
      // glowing dust: soft dots, short faint trails
      d.f1('uMode', 0).f1('uWidth', 0.7 * thick * res * 3.2).f1('uBright', bright * 0.35);
      gl.drawArrays(gl.TRIANGLES, 0, n * 6);
      d.f1('uMode', 1).f1('uDot', 12 * thick * res * 3.2 / 3).f1('uBright', bright * 1.4);
      gl.drawArrays(gl.POINTS, 0, n);
    } else {
      // bubbles
      d.f1('uMode', 0).f1('uWidth', 0.8 * thick * res * 3.2).f1('uBright', bright * 0.6);
      gl.drawArrays(gl.TRIANGLES, 0, n * 6);
      d.f1('uMode', 2).f1('uDot', 30 * thick * res * 3.2 / 3).f1('uBright', bright * 0.8);
      gl.drawArrays(gl.POINTS, 0, n);
    }
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    // 3. tone-map into the layer target
    target.bind();
    this.tone.use().tex('uAcc', 0, acc.tex).f1('uExposure', 2.0);
    quad.draw();
  }

  // area-weighted random points on the model's surface, centred (height 2), one per particle
  _modelTex(m) {
    const gl = this.gl, V = m.V, F = m.F, nt = F.length / 3, cum = new Float64Array(nt);
    let acc = 0;
    for (let t = 0; t < nt; t++) {
      const a = F[t * 3] * 3, b = F[t * 3 + 1] * 3, c = F[t * 3 + 2] * 3;
      const ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2], vx = V[c] - V[a], vy = V[c + 1] - V[a + 1], vz = V[c + 2] - V[a + 2];
      acc += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2; cum[t] = acc;
    }
    const D = new Float32Array(W * H * 4);
    let seed = 99; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < W * H; i++) {
      const r = rnd() * acc; let lo = 0, hi = nt - 1; while (lo < hi) { const k = (lo + hi) >> 1; if (cum[k] < r) lo = k + 1; else hi = k; }
      let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
      const a = F[lo * 3] * 3, b = F[lo * 3 + 1] * 3, c = F[lo * 3 + 2] * 3;
      for (let k = 0; k < 3; k++) D[i * 4 + k] = V[a + k] * (1 - u - v) + V[b + k] * u + V[c + k] * v;
      D[i * 4 + 3] = rnd();
    }
    const t = this._tex();
    gl.bindTexture(gl.TEXTURE_2D, t); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RGBA, gl.FLOAT, D);
    return t;
  }

  _accFor(w, h) {
    const gl = this.gl;
    if (this.acc && this.acc.w === w && this.acc.h === h) return this.acc;
    if (this.acc) { gl.deleteTexture(this.acc.tex); gl.deleteFramebuffer(this.acc.fb); }
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    this.acc = { tex, fb, w, h };
    return this.acc;
  }

  dispose() {
    const gl = this.gl;
    for (const b of this.bufs) { gl.deleteTexture(b.pos); gl.deleteTexture(b.vel); gl.deleteFramebuffer(b.fb); }
    gl.deleteVertexArray(this.vao);
    if (this.acc) { gl.deleteTexture(this.acc.tex); gl.deleteFramebuffer(this.acc.fb); }
    for (const k in this.models || {}) if (this.models[k] !== 'loading') gl.deleteTexture(this.models[k]);
    this.sim.dispose(); this.draw.dispose(); this.tone.dispose();
  }
}

export const SWARM_GENERATOR = {
  id: 'swarm', name: 'Particle Swarm (3D)', particles: true,
  params: [
    { key: 'shape', label: 'Shape', min: 0, max: 3 + MODEL_NAMES.length, value: 0, int: true, options: [[0, 'Tornado'], [1, 'Cloud'], [2, 'Vortex ring'], [3, 'Wave'], ...MODEL_NAMES.map((n, i) => [4 + i, 'Model: ' + n])] },
    { key: 'turb', label: 'Turbulence', min: 0, max: 3, value: 1 },
    { key: 'speed', label: 'Speed', min: 0.1, max: 3, value: 1 },
    { key: 'size', label: 'Size (grows with music)', min: 0.2, max: 2, value: 1 },
    { key: 'streak', label: 'Streak length', min: 0, max: 0.5, value: 0.12 },
    { key: 'hueA', label: 'Hue (slow)', min: 0, max: 1, value: 0.07 },
    { key: 'hueB', label: 'Hue (fast)', min: 0, max: 1, value: 0.75 },
    { key: 'orbit', label: 'Orbit speed', min: -1, max: 1, value: 0.15, integrate: true },
    { key: 'cam', label: 'Camera angle', min: 0, max: 1, value: 0, motion: true },
    { key: 'tilt', label: 'Camera tilt', min: -1, max: 1, value: 0 },
    { key: 'look', label: 'Look', min: 0, max: 2, value: 0, int: true, options: [[0, 'Hair (fine strands)'], [1, 'Glowing dust'], [2, 'Bubbles']] },
    { key: 'thick', label: 'Thickness', min: 0.3, max: 3, value: 1 },
    { key: 'bright', label: 'Brightness', min: 0.2, max: 3, value: 1 },
    { key: 'density', label: 'Particle count', min: 0.1, max: 1, value: 1 },
  ],
  frag: 'void main(){ fragColor = vec4(0.0); }',
};
