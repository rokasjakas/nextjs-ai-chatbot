// GPU particle swarm (Transcend-style): state lives in float textures, simulated by a fragment shader
// (ping-pong, MRT: position + velocity) and drawn as velocity-stretched streaks + small bubble sprites.
import { Program, FULLSCREEN_VS } from './gl.js';

const W = 512, H = 256; // 131072 particles

const SIM_FS = `#version 300 es
precision highp float;
in vec2 vUv;
layout(location=0) out vec4 oPos;
layout(location=1) out vec4 oVel;
uniform sampler2D uPos, uVel;
uniform float uTime, uDt, uShape, uTurb, uSpeed, uSize, uBass, uEnergy, uLevel, uKick, uInit;
float h1(float n){ return fract(sin(n)*43758.5453); }
vec3 h3(float n){ return vec3(h1(n), h1(n+17.31), h1(n+41.7)); }
// cheap divergence-free-ish swirl field (sum of rotated sine waves)
vec3 curl(vec3 p, float t){
  vec3 a = vec3(sin(p.y*1.7 + t*0.6) + cos(p.z*2.3 - t*0.4), sin(p.z*1.9 - t*0.5) + cos(p.x*2.1 + t*0.3), sin(p.x*1.5 + t*0.7) + cos(p.y*2.7 - t*0.2));
  vec3 b = vec3(sin(p.z*4.1 + t) , sin(p.x*3.7 - t*1.1), sin(p.y*4.3 + t*0.9));
  return a + 0.5*b; }
vec3 spawn(float seed, float shape, float R){
  vec3 r = h3(seed + floor(uTime*7.0)*0.013);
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

const DRAW_VS = `#version 300 es
precision highp float;
uniform sampler2D uPos, uVel;
uniform float uStreak, uAspect, uTime, uOrbit, uMode, uPoint;
out float vSpeed; out float vFade; out float vEnd;
void main(){
  int id = uMode > 0.5 ? gl_VertexID : gl_VertexID/2;
  int end = uMode > 0.5 ? 0 : gl_VertexID - (gl_VertexID/2)*2;
  ivec2 tc = ivec2(id % ${W}, id / ${W});
  vec4 P = texelFetch(uPos, tc, 0), V = texelFetch(uVel, tc, 0);
  vec3 p = P.xyz - (end == 1 ? V.xyz*uStreak : vec3(0.0));
  // orbit camera
  float a = uTime*uOrbit;
  float c = cos(a), s = sin(a);
  p.xz = mat2(c, -s, s, c)*p.xz;
  p.yz = mat2(cos(0.25), -sin(0.25), sin(0.25), cos(0.25))*p.yz;
  float z = p.z + 3.2;
  vSpeed = length(V.xyz); vFade = clamp(P.w, 0.0, 1.0)*clamp(4.0 - z, 0.0, 1.0); vEnd = float(end);
  gl_Position = vec4(p.x*1.9/uAspect, p.y*1.9, 0.0, z);
  gl_PointSize = uPoint/z; }`;

const DRAW_FS = `#version 300 es
precision highp float;
in float vSpeed; in float vFade; in float vEnd;
out vec4 fragColor;
uniform vec3 uColA, uColB; uniform float uBright, uMode;
void main(){
  float k = clamp(vSpeed*0.6, 0.0, 1.0);
  vec3 c = mix(uColA, uColB, k);
  float a = (1.0 - vEnd*0.85);
  if(uMode > 0.5){ vec2 q = gl_PointCoord*2.0 - 1.0; float r = length(q); a = smoothstep(1.0, 0.7, r)*(0.35 + 0.65*smoothstep(0.5, 0.95, r)); }
  fragColor = vec4(c*a*vFade*uBright, 1.0); }`;

export class Swarm {
  constructor(gl) {
    this.gl = gl;
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('Swarm needs float render targets (EXT_color_buffer_float)');
    this.sim = new Program(gl, FULLSCREEN_VS, SIM_FS, 'swarm-sim');
    this.draw = new Program(gl, DRAW_VS, DRAW_FS, 'swarm-draw');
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
    this.sim.use().tex('uPos', 0, src.pos).tex('uVel', 1, src.vel)
      .f1('uTime', time).f1('uDt', Math.min(dt, 1 / 20)).f1('uShape', prm.shape).f1('uTurb', prm.turb).f1('uSpeed', prm.speed)
      .f1('uSize', prm.size).f1('uBass', a.bass).f1('uEnergy', a.energy || 0).f1('uLevel', a.level).f1('uKick', a.kickT ?? 9).f1('uInit', this.init ? 1 : 0);
    quad.draw();
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    this.init = false;
    this.cur = 1 - this.cur;
    // 2. draw into the layer target, additive
    target.bind();
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    const bright = 0.05 * (0.6 + a.bass * 0.9 + (a.energy || 0) * 0.5) * prm.bright;
    const ca = hsv(prm.hueA, 0.85, 1), cb = hsv(prm.hueB, 0.6, 1);
    const d = this.draw.use().tex('uPos', 0, dst.pos).tex('uVel', 1, dst.vel)
      .f1('uStreak', prm.streak).f1('uAspect', target.w / target.h).f1('uTime', time).f1('uOrbit', prm.orbit)
      .f3('uColA', ca[0], ca[1], ca[2]).f3('uColB', cb[0], cb[1], cb[2]);
    gl.bindVertexArray(this.vao);
    d.f1('uMode', 0).f1('uBright', bright);
    gl.drawArrays(gl.LINES, 0, W * H * 2);
    d.f1('uMode', 1).f1('uBright', bright * 0.8).f1('uPoint', 9 * (target.h / 1080) + 2);
    gl.drawArrays(gl.POINTS, 0, W * H);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }

  dispose() {
    const gl = this.gl;
    for (const b of this.bufs) { gl.deleteTexture(b.pos); gl.deleteTexture(b.vel); gl.deleteFramebuffer(b.fb); }
    gl.deleteVertexArray(this.vao);
    this.sim.dispose(); this.draw.dispose();
  }
}

export const SWARM_GENERATOR = {
  id: 'swarm', name: 'Particle Swarm (3D)', particles: true,
  params: [
    { key: 'shape', label: 'Shape', min: 0, max: 3, value: 0, int: true, options: [[0, 'Tornado'], [1, 'Cloud'], [2, 'Vortex ring'], [3, 'Wave']] },
    { key: 'turb', label: 'Turbulence', min: 0, max: 3, value: 1 },
    { key: 'speed', label: 'Speed', min: 0.1, max: 3, value: 1 },
    { key: 'size', label: 'Size (grows with music)', min: 0.2, max: 2, value: 1 },
    { key: 'streak', label: 'Streak length', min: 0, max: 0.5, value: 0.12 },
    { key: 'hueA', label: 'Hue (slow)', min: 0, max: 1, value: 0.07 },
    { key: 'hueB', label: 'Hue (fast)', min: 0, max: 1, value: 0.75 },
    { key: 'orbit', label: 'Camera orbit', min: 0, max: 1, value: 0.15 },
  ],
  frag: 'void main(){ fragColor = vec4(0.0); }',
};
