// Slime Network: thousands of agents grow out of a line (or a point) and follow each other's trails.
// In empty space they are slow and pile up into bright lobes; on a trail they run fast, so used paths thicken into veins.
import { Program, FBO, FULLSCREEN_VS } from './gl.js';
import { Trigger } from './gen-sim.js';

const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0, extra = {}) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]), ...extra });
const SEC = (sec, list) => list.map((q) => ({ ...q, sec }));
const AW = 512, AH = 256;      // up to 131072 agents
const STEP = 1 / 60;

// positions: x 0..asp, y 0 (bottom)..1 (top). prog = how far from the source (0..1), away = the direction of growth
const SHAPE = `
uniform float uAsp, uFrom;
float h1(vec2 p){ vec3 q = fract(vec3(p.xyx)*0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }
float prog(vec2 p){
  if(uFrom < 0.5) return 1.0 - p.y; if(uFrom < 1.5) return p.y; if(uFrom < 2.5) return p.x/uAsp; if(uFrom < 3.5) return 1.0 - p.x/uAsp;
  if(uFrom < 4.5) return min(p.x, uAsp - p.x)/(uAsp*0.5); if(uFrom < 5.5) return min(p.y, 1.0 - p.y)*2.0;
  float r = length(p - vec2(uAsp*0.5, 0.5))/(0.5*length(vec2(uAsp, 1.0))); return uFrom < 6.5 ? r : 1.0 - r; }
vec2 away(vec2 p){
  if(uFrom < 0.5) return vec2(0, -1); if(uFrom < 1.5) return vec2(0, 1); if(uFrom < 2.5) return vec2(1, 0); if(uFrom < 3.5) return vec2(-1, 0);
  if(uFrom < 4.5) return vec2(p.x < uAsp*0.5 ? 1 : -1, 0); if(uFrom < 5.5) return vec2(0, p.y < 0.5 ? 1 : -1);
  vec2 d = p - vec2(uAsp*0.5, 0.5); d /= max(length(d), 1e-4); return uFrom < 6.5 ? d : -d; }`;

const AGENT_FS = `#version 300 es
precision highp float; precision highp sampler2D;
in vec2 vUv; out vec4 o;                       // x, y, heading, life left (below 0: waiting to be born)
uniform sampler2D uA, uT; uniform float uInit, uSeed, uSpd, uSlow, uSA, uSD, uTurn, uPull, uWander, uLife, uEmit, uK, uCrowd, uGain, uRough, uLand, uPile;
${SHAPE}
// uneven ground: slower and faster places, so the front breaks into lobes and the veins bend
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f); return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y); }
float land(vec2 p){ p += uLand; return vn(p*5.0)*0.6 + vn(p*13.0 + 7.0)*0.4; }
vec3 birth(vec2 c){
  float a = h1(c + 1.7), b = h1(c + 9.2); vec2 p;
  if(uFrom < 0.5) p = vec2(a*uAsp, 0.999 - b*0.004); else if(uFrom < 1.5) p = vec2(a*uAsp, 0.001 + b*0.004);
  else if(uFrom < 2.5) p = vec2(0.001 + b*0.004, a); else if(uFrom < 3.5) p = vec2(uAsp - 0.001 - b*0.004, a);
  else if(uFrom < 4.5) p = vec2(h1(c + 4.4) < 0.5 ? 0.002 : uAsp - 0.002, a); else if(uFrom < 5.5) p = vec2(a*uAsp, h1(c + 4.4) < 0.5 ? 0.002 : 0.998);
  else if(uFrom < 6.5) p = vec2(uAsp*0.5, 0.5) + vec2(cos(a*6.2832), sin(a*6.2832))*(0.02 + 0.012*b);
  else { float t = a*(uAsp + 1.0)*2.0; p = t < uAsp ? vec2(t, 0.002) : t < uAsp + 1.0 ? vec2(uAsp - 0.002, t - uAsp) : t < 2.0*uAsp + 1.0 ? vec2(t - uAsp - 1.0, 0.998) : vec2(0.002, t - 2.0*uAsp - 1.0); }
  vec2 g = away(p); return vec3(p, atan(g.y, g.x) + (h1(c + 6.1) - 0.5)*1.2); }
// more trail is better, up to a point: too crowded pushes away, which keeps the lobes wide
// the sides across the growth are joined, so nothing sticks to them
bool wx(){ return uFrom < 1.5 || abs(uFrom - 5.0) < 0.5; } bool wy(){ return uFrom > 1.5 && uFrom < 4.5; }
float sense(vec2 p){ if(wx()) p.x = mod(p.x, uAsp); if(wy()) p.y = fract(p.y); if(p.x < 0.0 || p.y < 0.0 || p.x > uAsp || p.y > 1.0) return -0.5; float v = texture(uT, p/vec2(uAsp, 1.0)).r*uK; return v/(1.0 + v*v*uCrowd); }
void main(){
  vec2 c = gl_FragCoord.xy + uSeed*vec2(17.13, 5.77);
  if(uInit > 0.5){ o = vec4(birth(c), -h1(c + 3.3)*uEmit - 0.001); return; }
  vec4 s = texelFetch(uA, ivec2(gl_FragCoord.xy), 0);
  float r = h1(c + 2.9);
  if(s.w <= 0.0){ s.w += ${STEP.toFixed(6)}; if(s.w > 0.0) s = vec4(birth(c), uLife*(0.4 + 1.2*r)); o = s; return; }
  s.w -= ${STEP.toFixed(6)}; if(s.w <= 0.0){ o = vec4(s.xyz, -0.4*r - 0.001); return; }
  vec2 p = s.xy; float a = s.z;
  float f = sense(p + vec2(cos(a), sin(a))*uSD), l = sense(p + vec2(cos(a + uSA), sin(a + uSA))*uSD), q = sense(p + vec2(cos(a - uSA), sin(a - uSA))*uSD);
  if(f >= l && f >= q){} else if(f < l && f < q) a += (r < 0.5 ? 1.0 : -1.0)*uTurn*min(1.0, (max(l, q) - f)*uGain); else a += clamp((l - q)*uGain, -1.0, 1.0)*uTurn;
  a += (h1(c + 5.5) - 0.5)*uWander;
  vec2 g = away(p), d = vec2(cos(a), sin(a)); float e = 0.02; a += dot(vec2(-d.y, d.x), vec2(land(p + vec2(e, 0)) - land(p - vec2(e, 0)), land(p + vec2(0, e)) - land(p - vec2(0, e))))*uRough*0.35; a += (d.x*g.y - d.y*g.x)*uPull + (dot(d, g) < -0.98 ? 0.05 : 0.0); d = vec2(cos(a), sin(a));
  float here = texture(uT, (p + d*0.004)/vec2(uAsp, 1.0)).r*uK, v = uSpd*mix(uSlow, 1.0, smoothstep(0.0, uPile, here))*(1.0 + uRough*(land(p) - 0.5)*2.4)*(0.75 + 0.5*h1(gl_FragCoord.yx));
  p += d*v;
  if(wx()) p.x = mod(p.x, uAsp); if(wy()) p.y = fract(p.y);
  if(p.x < 0.0 || p.x > uAsp){ a = 3.14159265 - a; p.x = clamp(p.x, 0.0, uAsp); }
  if(p.y < 0.0 || p.y > 1.0){ a = -a; p.y = clamp(p.y, 0.0, 1.0); }
  if(prog(p) > 0.992){ s.w = min(s.w, 1.5 + r); p -= d*v*0.7; }
  a = mod(a + 3.14159265, 6.2831853) - 3.14159265;
  o = vec4(p, a, s.w); }`;

// one pixel per agent into the trail map
const DEP_VS = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uA; uniform float uAsp;
void main(){ vec4 s = texelFetch(uA, ivec2(gl_VertexID % ${AW}, gl_VertexID / ${AW}), 0);
  gl_Position = s.w > 0.0 ? vec4(s.x/uAsp*2.0 - 1.0, s.y*2.0 - 1.0, 0.0, 1.0) : vec4(9.0, 9.0, 0.0, 1.0); gl_PointSize = 1.0; }`;
const DEP_FS = `#version 300 es
precision highp float; out vec4 o; uniform vec3 uD; void main(){ o = vec4(uD, 0.0); }`;

// r: the scent agents follow (spreads), g: the fine drawn trail (barely spreads), b: a slow memory of where they have been
const DIFF_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uT; uniform vec2 uPx; uniform vec3 uKeep, uMix;
void main(){
  vec3 c = texture(uT, vUv).rgb, s = vec3(0);
  s += texture(uT, vUv + vec2(uPx.x, 0)).rgb + texture(uT, vUv - vec2(uPx.x, 0)).rgb + texture(uT, vUv + vec2(0, uPx.y)).rgb + texture(uT, vUv - vec2(0, uPx.y)).rgb;
  s = s*0.17 + (texture(uT, vUv + uPx).rgb + texture(uT, vUv - uPx).rgb + texture(uT, vUv + vec2(uPx.x, -uPx.y)).rgb + texture(uT, vUv + vec2(-uPx.x, uPx.y)).rgb)*0.08;
  o = vec4(min(mix(c, s, uMix)*uKeep, 60.0), 1.0); }`;

// how many agents have arrived at the far side (one pixel, read back without waiting)
const CNT_VS = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uA; ${SHAPE}
void main(){ vec4 s = texelFetch(uA, ivec2((gl_VertexID*7) % ${AW}, gl_VertexID / ${AW}), 0);
  gl_Position = s.w > 0.0 && prog(s.xy) > 0.95 ? vec4(0.0, 0.0, 0.0, 1.0) : vec4(9.0, 9.0, 0.0, 1.0); gl_PointSize = 1.0; }`;
const CNT_FS = `#version 300 es
precision highp float; out vec4 o; void main(){ o = vec4(1.0/255.0); }`;

// agents as small beads: a bright rim with a softer middle
const DOT_VS = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uA, uT; uniform float uSize, uPart, uGain, uHi; uniform vec4 uPulse; uniform float uPA, uPW; ${SHAPE}
out float vI; out float vS;
void main(){ vec4 s = texelFetch(uA, ivec2(gl_VertexID % ${AW}, gl_VertexID / ${AW}), 0); float r = h1(vec2(gl_VertexID % 613, gl_VertexID / 613));
  bool on = s.w > 0.0 && r < uPart; gl_Position = on ? vec4(s.x/uAsp*2.0 - 1.0, s.y*2.0 - 1.0, 0.0, 1.0) : vec4(9.0, 9.0, 0.0, 1.0);
  float q = prog(s.xy); vec4 w = (vec4(q) - uPulse)/uPW; float pu = dot(exp(-w*w), vec4(1));
  float sz = uSize*(0.75 + 0.5*fract(r*91.7)); vS = max(sz, 1.6); gl_PointSize = vS + 1.0;
  vI = uGain*min(1.0, sz*sz/2.56)*min(1.0, s.w*2.0)*(1.0 + pu*uPA + step(0.8, fract(r*37.3))*uHi); }`;
const DOT_FS = `#version 300 es
precision highp float; in float vI; in float vS; out vec4 o;
void main(){ float d = length(gl_PointCoord - 0.5)*(vS + 1.0), R = vS*0.5; float m = smoothstep(R + 0.5, R - 0.5, d); o = vec4(vI*m*(vS > 3.5 ? 0.45 + 0.55*smoothstep(0.1, 0.75, d/R) : 0.85)); }`;

const BLUR_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uT; uniform vec2 uD;
void main(){ float s = texture(uT, vUv).r*0.196; 
  s += (texture(uT, vUv + uD*1.41).r + texture(uT, vUv - uD*1.41).r)*0.297; s += (texture(uT, vUv + uD*3.29).r + texture(uT, vUv - uD*3.29).r)*0.0945; s += (texture(uT, vUv + uD*5.18).r + texture(uT, vUv - uD*5.18).r)*0.0104;
  o = vec4(s); }`;

const OUT_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o;
uniform sampler2D uT, uDots, uB1, uB2; uniform vec3 uTip, uBody, uEdge; uniform float uK, uVein, uGlow, uBright, uFade, uTime, uPA, uPW, uDot; uniform vec4 uPulse; uniform vec2 uRes;
${SHAPE}
void main(){
  vec3 t = texture(uT, vUv).rgb; float g = t.g*uK, d = texture(uDots, vUv).r, b1 = texture(uB1, vUv).r, b2 = texture(uB2, vUv).r;
  float q = prog(vUv*vec2(uAsp, 1.0)); vec4 w = (vec4(q) - uPulse)/uPW; float pu = dot(exp(-w*w), vec4(1))*uPA;
  float thin = 1.0 - exp(-g*0.55), thick = 1.0 - exp(-g*0.075), old = 1.0 - exp(-t.b*uK*0.05);
  vec3 c = uEdge*old*0.16*(1.0 - thick);                                                        // where they have been: a dark tint
  c += mix(uBody*0.62, mix(uBody, vec3(dot(uBody, vec3(0.33))), 0.45)*0.95, thick)*(thin*0.75 + thick*0.8)*uVein*(1.0 + pu*0.8);
  float dd = 1.0 - exp(-d*uDot);
  c = mix(c, uTip + vec3(0.06), dd*0.9);
  vec3 gl = uTip*(1.0 - exp(-b1*0.8))*0.55 + mix(uTip, uTip*uTip, 0.6)*(1.0 - exp(-b2*0.6))*0.45;
  c += gl*uGlow*(1.0 - 0.6*dd);
  c *= uBright*uFade; float m = max(c.r, max(c.g, c.b)); c *= m > 0.8 ? (0.8 + 0.2*(1.0 - exp(-(m - 0.8)*2.5)))/m : 1.0; c += vec3(0.25)*smoothstep(1.1, 2.6, m);
  c += (h1(gl_FragCoord.xy + fract(uTime)*61.0) - 0.5)/255.0;
  o = vec4(clamp(c, 0.0, 1.0), 1.0); }`;

class Slime {
  constructor(gl) {
    this.gl = gl;
    this.agent = new Program(gl, FULLSCREEN_VS, AGENT_FS, 'slime agents');
    this.dep = new Program(gl, DEP_VS, DEP_FS, 'slime trail');
    this.diff = new Program(gl, FULLSCREEN_VS, DIFF_FS, 'slime spread');
    this.cnt = new Program(gl, CNT_VS, CNT_FS, 'slime count');
    this.dot = new Program(gl, DOT_VS, DOT_FS, 'slime beads');
    this.blur = new Program(gl, FULLSCREEN_VS, BLUR_FS, 'slime glow');
    this.out = new Program(gl, FULLSCREEN_VS, OUT_FS, 'slime picture');
    this.vao = gl.createVertexArray();
    gl.getExtension('EXT_color_buffer_float');
    this.A = [0, 1].map(() => {
      const tex = gl.createTexture(), fb = gl.createFramebuffer();
      gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, AW, AH, 0, gl.RGBA, gl.FLOAT, null);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      return { tex, fb };
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.one = new FBO(gl, 1, 1, 'rgba8');
    this.pbo = gl.createBuffer(); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo); gl.bufferData(gl.PIXEL_PACK_BUFFER, 4, gl.STREAM_READ); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.px = new Uint8Array(4);
    this.trig = new Trigger(); this.again = new Trigger(); this.pulses = [9, 9, 9, 9];
    this.acc = 0; this.fresh = true; this.seed = Math.random() * 90; this.full = 0; this.hold = 0; this.fade = 1; this.out_ = false; this.age = 0; this.bar = -1; this.snd = 0;
  }

  // is the far side reached? asked twice a second, the answer is picked up when the graphics card has it
  _count(N, asp, from) {
    const gl = this.gl;
    if (this.sync) {
      const s = gl.clientWaitSync(this.sync, 0, 0);
      if (s === gl.TIMEOUT_EXPIRED) return;
      gl.deleteSync(this.sync); this.sync = null;
      if (this.askedAt === this.born) { gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, this.px); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); this.full = this.px[0]; }
      this.nextAsk = this.age + 0.5; return;
    }
    if (this.age < (this.nextAsk || 0)) return;
    this.one.clear(); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    this.cnt.use().tex('uA', 0, this.A[0].tex).f1('uAsp', asp).f1('uFrom', from);
    gl.bindVertexArray(this.vao); gl.drawArrays(gl.POINTS, 0, Math.min(N, 16384)); gl.bindVertexArray(null); gl.disable(gl.BLEND);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); this.askedAt = this.born; gl.flush();
  }

  step(prm, a, dt, time, quad, target, hsv) {
    const gl = this.gl, w = target.w, h = target.h, asp = w / h, from = Math.round(prm.from);
    const fh = [480, 720, 1080][Math.round(prm.detail)] || 720, fw = Math.min(4096, Math.round(fh * asp));
    if (!this.T) { this.T = [0, 1].map(() => new FBO(gl, fw, fh, 'rgba16f')); this.fresh = true; }
    if (this.T[0].w !== fw || this.T[0].h !== fh) { for (const t of this.T) t.resize(fw, fh); this.fresh = true; }
    if (from !== this.from) { this.from = from; this.fresh = true; }
    const dw = w, dh = h, s1 = [Math.max(1, w >> 2), Math.max(1, h >> 2)], s2 = [Math.max(1, w >> 3), Math.max(1, h >> 3)], s3 = [Math.max(1, w >> 4), Math.max(1, h >> 4)];
    this.D ||= new FBO(gl, dw, dh, 'rgba16f'); this.D.resize(dw, dh);
    this.B ||= [new FBO(gl, ...s1, 'rgba16f'), new FBO(gl, ...s1, 'rgba16f'), new FBO(gl, ...s2, 'rgba16f'), new FBO(gl, ...s2, 'rgba16f'), new FBO(gl, ...s3, 'rgba16f'), new FBO(gl, ...s3, 'rgba16f')];
    this.B[0].resize(...s1); this.B[1].resize(...s1); this.B[2].resize(...s2); this.B[3].resize(...s2); this.B[4].resize(...s3); this.B[5].resize(...s3);
    const N = Math.min(AW * AH, Math.round(prm.count * 1000 * asp));   // per square of the picture, so a wide screen gets more

    // sound
    const si = Math.round(prm.band);
    const raw = si >= 6 ? prm.band_gfx || 0 : [0, a.bass || 0, a.mid || 0, a.high || 0, a.level || 0, Math.exp(-(a.kickT ?? 9) / 0.18)][si] || 0;
    this.snd += (raw - this.snd) * Math.min(1, dt * (raw > this.snd ? 30 : 7));
    const snd = this.snd * prm.react, rt = Math.min(dt, 0.1);
    if (this.trig.hit(Math.round(prm.pulse), a, rt, 2)) { this.pulses.unshift(0); this.pulses.length = 4; }
    this.pulses = this.pulses.map((x) => Math.min(9, x + rt * prm.pspeed));

    // the life of the network: grow, stay a while, fade, start again
    const mode = Math.round(prm.again), drop = this.again.hit(4, a, rt, 1), bar = Math.floor((a.clock || 0) / (mode === 4 ? 32 : 16));
    const beat = (mode === 3 || mode === 4) && this.bar >= 0 && bar !== this.bar; this.bar = bar;
    if (!this.out_ && this.age > 1) {
      if ((mode === 0 || mode === 5) && this.full >= 40) { this.hold += rt; if (this.hold > prm.hold) this.out_ = true; }
      if (((mode === 2 || mode === 5) && drop) || beat) this.out_ = true;
    }
    if (prm.now >= 0.5 && !this._now) this.out_ = true;
    this._now = prm.now >= 0.5;
    if (this.out_) { this.fade -= rt / Math.max(0.05, prm.fadeT); if (this.fade <= 0) this.fresh = true; } else this.fade = Math.min(1, this.fade + rt * 4);

    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    const init = this.fresh;
    if (init) { this.fresh = false; this.land = 10 + Math.random() * 50; this.T[0].clear(); this.T[1].clear(); this.full = 0; this.hold = 0; this.age = 0; this.nextAsk = 0; this.out_ = false; this.fade = 1; this.acc = STEP; this.born = (this.born || 0) + 1; }
    const sp = Math.max(0, prm.speed ?? 1) * prm.flow * 1.3 * (1 + snd * 1.5);
    this.acc += Math.min(dt, 0.05) * Math.min(3, sp);           // more speed = more steps, so the shapes stay the same
    const n = Math.min(6, Math.floor(this.acc / STEP)); this.acc = Math.min(STEP, this.acc - n * STEP); this.age += n * STEP;
    const K = 16 / prm.count * (fh / 720) ** 2 * 0.3, res = (fh / 720) ** 2;  // the same behaviour for every number of agents and detail
    const sc = prm.scale, rad = Math.PI / 180;
    for (let i = 0; i < n; i++) {
      this.seed = (this.seed + 0.6180339) % 97;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.A[1].fb); gl.viewport(0, 0, AW, AH);
      this.agent.use().tex('uA', 0, this.A[0].tex).tex('uT', 1, this.T[0].tex).f1('uInit', init && i === 0 ? 1 : 0).f1('uSeed', this.seed).f1('uAsp', asp).f1('uFrom', from)
        .f1('uSpd', 0.0045 * sc ** 0.5).f1('uSlow', 0.055 + 0.5 * (1 - prm.lobes)).f1('uGain', 2).f1('uRough', prm.rough).f1('uLand', this.land).f1('uPile', 3).f1('uSA', prm.angle * rad).f1('uSD', 0.009 * sc).f1('uTurn', 0.42).f1('uPull', prm.pull * 0.2)
        .f1('uWander', prm.wander * 0.55).f1('uLife', prm.life).f1('uEmit', prm.emit).f1('uK', K).f1('uCrowd', 2 * (0.02 + 0.1 * prm.spread));
      quad.draw(); this.A.reverse();
      this.T[0].bind(); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      this.dep.use().tex('uA', 0, this.A[0].tex).f1('uAsp', asp).f3('uD', 1, 1, 1);
      gl.bindVertexArray(this.vao); gl.drawArrays(gl.POINTS, 0, N); gl.bindVertexArray(null); gl.disable(gl.BLEND);
      this.T[1].bind();
      const tr = Math.max(0.05, prm.trail);
      this.diff.use().tex('uT', 0, this.T[0].tex).f2('uPx', 1 / fw, 1 / fh).f3('uKeep', Math.exp(-STEP / (0.55 * tr)), Math.exp(-STEP / (1.6 * tr)), Math.exp(-STEP / (9 * tr))).f3('uMix', Math.min(1, 0.35 * res * sc), 0.06 * res, 0.06 * res);
      quad.draw(); this.T.reverse();
    }
    if (n) this._count(N, asp, from);

    // beads and their glow
    const pw = 0.05, pu = this.pulses, pa = prm.pamt;
    this.D.clear(); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); this.D.bind();
    this.dot.use().tex('uA', 0, this.A[0].tex).f1('uAsp', asp).f1('uFrom', from).f1('uSize', prm.bead * 4.4 * h / 1080).f1('uPart', prm.beads).f1('uGain', 1 + snd * 0.6).f1('uHi', (a.high || 0) * prm.spark * 2)
      .f4('uPulse', ...pu).f1('uPA', pa * 2).f1('uPW', pw);
    gl.bindVertexArray(this.vao); gl.drawArrays(gl.POINTS, 0, N); gl.bindVertexArray(null); gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.D.tex); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);   // tiny beads: averaged first, or their glow would flicker
    const bl = (src, dst, dx, dy) => { dst.bind(); this.blur.use().tex('uT', 0, src.tex).f2('uD', dx, dy); quad.draw(); };
    const [b0, b1, m0, m1, b2, b3] = this.B;
    bl(this.D, b1, 1 / b1.w, 0); bl(b1, b0, 0, 1 / b0.h); bl(b0, m1, 1 / m1.w, 0); bl(m1, m0, 0, 1 / m0.h); bl(m0, b3, 1 / b3.w, 0); bl(b3, b2, 0, 1 / b2.h);

    const tip = hsv(((prm.hueTip % 1) + 1) % 1, prm.sat * 0.52, 1), body = hsv(prm.hueBody, prm.sat * 0.5, 0.62), edge = hsv(prm.hueEdge, prm.sat * 0.8, 0.8);
    target.bind();
    this.out.use().tex('uT', 0, this.T[0].tex).tex('uDots', 1, this.D.tex).tex('uB1', 2, b0.tex).tex('uB2', 3, b2.tex).f3('uTip', ...tip).f3('uBody', ...body).f3('uEdge', ...edge)
      .f1('uAsp', asp).f1('uFrom', from).f1('uK', K).f1('uVein', prm.vein).f1('uGlow', prm.glow).f1('uBright', prm.bright * (1 + snd * 0.25)).f1('uFade', Math.max(0, this.fade) ** 1.5).f1('uTime', time)
      .f1('uDot', 1.1).f1('uPA', pa).f1('uPW', pw * 1.4).f4('uPulse', ...pu).f2('uRes', w, h);
    quad.draw();
  }

  dispose() {
    const gl = this.gl;
    for (const p of [this.agent, this.dep, this.diff, this.cnt, this.dot, this.blur, this.out]) p.dispose();
    for (const s of this.A) { gl.deleteTexture(s.tex); gl.deleteFramebuffer(s.fb); }
    for (const f of [...(this.T || []), ...(this.B || []), this.D, this.one]) f?.dispose();
    if (this.sync) gl.deleteSync(this.sync);
    gl.deleteBuffer(this.pbo); gl.deleteVertexArray(this.vao);
  }
}

export const SLIME_GENERATOR = {
  id: 'slimenet', name: 'Slime Network (growing veins)', particles: true, onBlack: true,
  create: (gl) => new Slime(gl),
  params: [
    ...SEC('Growth', [
      OPT('from', 'Grows from', ['Top', 'Bottom', 'Left', 'Right', 'Left and right', 'Top and bottom', 'Centre outwards', 'Edges to the centre'], 0),
      P('flow', 'Growth speed', 0, 3, 1), P('count', 'Agents (thousands)', 2, 70, 16), P('emit', 'Come out over (s)', 0.2, 30, 9), P('life', 'Life of an agent (s)', 2, 60, 22),
      P('pull', 'Pull forward', 0, 1, 0.35), P('lobes', 'Pile up at the front', 0, 1, 0.85),
    ]),
    ...SEC('Network', [
      P('scale', 'Size of the cells', 0.4, 3, 1), P('angle', 'Branch angle', 8, 90, 48), P('wander', 'Wander', 0, 2, 0.6), P('spread', 'Keep apart', 0, 1, 0.35), P('rough', 'Uneven ground', 0, 1, 0.5), P('trail', 'Trail length', 0.2, 4, 1),
      OPT('detail', 'Detail', ['Low (faster)', 'Normal', 'High'], 1),
    ]),
    ...SEC('Start again', [
      OPT('again', 'Grow again', ['When the picture is full', 'Never (keeps living)', 'On a drop', 'Every 16 beats', 'Every 32 beats', 'When full or on a drop'], 0),
      P('hold', 'Stay when full (s)', 0, 30, 3), P('fadeT', 'Fade out (s)', 0.05, 5, 1.2), P('now', 'Restart now', 0, 1, 0, { int: true, options: [[0, 'Off'], [1, 'On']] }),
    ]),
    ...SEC('Look', [
      P('hueTip', 'Agent hue', 0, 1, 0.985), P('hueBody', 'Vein hue', 0, 1, 0.575), P('hueEdge', 'Old trail hue', 0, 1, 0.37), P('sat', 'Colour amount', 0, 1.6, 1),
      P('bead', 'Bead size', 0.2, 4, 1), P('beads', 'Beads shown', 0, 1, 1), P('vein', 'Vein brightness', 0, 3, 1), P('glow', 'Glow', 0, 3, 1), P('bright', 'Brightness', 0, 2, 1),
    ]),
    ...SEC('Sound', [
      OPT('band', 'Reacts to', ['Off', 'Bass', 'Mid', 'High', 'Level (all)', 'Kick hits', 'Graphic: pick on the spectrum…'], 1), P('react', 'Grows faster with the sound', 0, 2, 0.6),
      OPT('pulse', 'Light runs through the veins on', ['Kick', 'Every beat', 'Every 2 beats', 'Every 4 beats', 'Drop', 'Every 2 seconds', 'Off'], 0), P('pamt', 'Light strength', 0, 3, 0.8), P('pspeed', 'Light speed', 0.2, 4, 1), P('spark', 'Highs sparkle the beads', 0, 2, 0.6),
    ]),
  ],
};
