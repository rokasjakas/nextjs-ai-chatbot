// Digital Face: a real 3D low-poly head (see dface-mesh.js) that keeps shedding triangle fragments.
// - Fragments are simulated on the CPU (no loops, no seams): a triangle detaches, its copy flies through 3D space
//   (speed, direction, spread, turbulence, gravity, spin), shrinks / fades, and the hole it left grows back.
// - The dark lines between polygons are drawn on the true triangle edges (barycentric, in pixels) and can glow:
//   Static, Audio Pulse, Traveling Paths (light pulses that walk the edge graph, branch and cross) or Combined.
// - Eyes can glow in their own colour; every reaction can follow the music (bass / mid / high with
//   sensitivity, threshold, attack and release) or be switched off.
import { Program } from './gl.js';
import { buildHead, standInMesh, HEAD_C, NECK_Y } from './dface-mesh.js';
import { MODEL_NAMES, loadModelLite } from './models3d.js';

const TW = 1024; // data texture width

const COMMON = `
uniform mat4 uVP;
uniform float uGrowMode;
vec3 qrot(vec4 q, vec3 v){ return v + 2.0*cross(q.xyz, cross(q.xyz, v) + q.w*v); }
`;
// the head itself: every triangle can be gone (a hole) or growing back (scale from its centre)
const HEAD_VS = `#version 300 es
precision highp float; precision highp int;
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aBary; layout(location=2) in vec3 aE; layout(location=3) in vec3 aO;
layout(location=4) in float aEye; layout(location=5) in float aTri; layout(location=6) in vec3 aN; layout(location=7) in vec3 aC; layout(location=12) in float aTone;
uniform sampler2D uState;
${COMMON}
out vec3 vW; out vec3 vB; flat out vec3 vE; flat out vec3 vO; out float vEye; flat out vec3 vN; out float vA; flat out float vFrag; flat out float vTone;
void main(){
  int t = int(aTri + 0.5);
  float g = texelFetch(uState, ivec2(t % ${TW}, t / ${TW}), 0).x;
  vec3 p = aC + (aPos - aC)*g;
  vW = p; vB = aBary; vE = aE; vO = aO; vEye = aEye; vN = aN; vA = 1.0; vFrag = 0.0; vTone = aTone;
  gl_Position = g <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : uVP*vec4(p, 1.0);
}`;
// flying fragments: instanced copies of triangles (the triangle data comes from a texture)
const FRAG_VS = `#version 300 es
precision highp float; precision highp int;
layout(location=8) in float iTri; layout(location=9) in vec3 iOff; layout(location=10) in vec4 iQ; layout(location=11) in float iA;
uniform sampler2D uTris;
${COMMON}
out vec3 vW; out vec3 vB; flat out vec3 vE; flat out vec3 vO; out float vEye; flat out vec3 vN; out float vA; flat out float vFrag; flat out float vTone;
vec4 tx(int i){ return texelFetch(uTris, ivec2(i % ${TW}, i / ${TW}), 0); }
void main(){
  int t = int(iTri + 0.5), k = gl_VertexID;
  vec4 p0 = tx(t*4), p1 = tx(t*4 + 1), p2 = tx(t*4 + 2), ed = tx(t*4 + 3);
  vec3 c = (p0.xyz + p1.xyz + p2.xyz)/3.0;
  vec4 pk = k == 0 ? p0 : k == 1 ? p1 : p2;
  float s = length(iQ); vec4 q = iQ/max(s, 1e-6);
  vec3 n = normalize(cross(p1.xyz - p0.xyz, p2.xyz - p0.xyz));
  vec3 p = c + iOff + qrot(q, (pk.xyz - c)*s);
  vW = p; vB = vec3(k == 0 ? 1.0 : 0.0, k == 1 ? 1.0 : 0.0, k == 2 ? 1.0 : 0.0);
  vE = ed.xyz; float o = mod(ed.w, 8.0); vTone = floor(ed.w/8.0); vO = vec3(mod(o, 2.0), mod(floor(o/2.0), 2.0), floor(o/4.0));
  vEye = pk.w; vN = qrot(q, n); vA = iA; vFrag = 1.0;
  gl_Position = uVP*vec4(p, 1.0);
}`;
const FS = `#version 300 es
precision highp float; precision highp int;
in vec3 vW; in vec3 vB; flat in vec3 vE; flat in vec3 vO; in float vEye; flat in vec3 vN; in float vA; flat in float vFrag; flat in float vTone;
uniform sampler2D uEdges;
uniform vec3 uEye, uL1, uL2, uMat, uLineBase, uLineAct, uEyeCol;
uniform float uAmb, uContrast, uSpec, uTime, uLineW, uLineBright, uGlow, uGlowR, uTrail, uAfter, uAudLine, uAudColor, uAudGlow, uEyeAmt, uNeck0, uNeck1, uInside, uFacet;
uniform int uMode;
out vec4 fragColor;
void main(){
  vec3 V = normalize(uEye - vW);
  vec3 fn = normalize(cross(dFdx(vW), dFdy(vW)));
  if(dot(fn, V) < 0.0) fn = -fn;
  bool inside = dot(vN, V) < 0.0;
  // light grey facets: key + fill light, a little specular, contrast
  float d1 = max(dot(fn, uL1), 0.0), d2 = max(dot(fn, uL2), 0.0);
  float sh = uAmb + (1.0 - uAmb)*(0.82*d1 + 0.3*d2);
  float sp = pow(max(dot(reflect(-uL1, fn), V), 0.0), 28.0)*uSpec;
  // the model's six graphite shades give each facet its own tone
  float tone = 1.0 + uFacet*((0.23 + vTone*0.048)/0.35 - 1.0);
  vec3 col = pow(uMat*tone*sh, vec3(uContrast)) + sp;
  if(inside) col *= vFrag > 0.5 ? 0.45 : uInside;   // the hollow inside, seen through a hole
  // the nearest true polygon edge, in pixels
  vec3 fw = max(fwidth(vB), vec3(1e-6));
  vec3 dp = vB/fw;
  int k = dp.x < dp.y ? (dp.x < dp.z ? 0 : 2) : (dp.y < dp.z ? 1 : 2);
  float d = dp[k];
  float line = 1.0 - smoothstep(uLineW*0.5 - 0.6, uLineW*0.5 + 0.6, d);
  // traveling light: where is the pulse on this edge?
  float pulse = 0.0;
  if(uMode >= 2){
    int i = (k + 1) % 3, j = (k + 2) % 3;
    float s = vB[j]/max(vB[i] + vB[j], 1e-5);           // 0 at corner i -> 1 at corner j
    float u = vO[k] > 0.5 ? s : 1.0 - s;                 // from the edge's first vertex
    int e = int(vE[k] + 0.5);
    vec4 st = texelFetch(uEdges, ivec2(e % ${TW}, e / ${TW}), 0); // time entered, duration, direction, strength
    if(st.w > 0.0){
      float x = st.z < 0.5 ? u : 1.0 - u;
      float age = uTime - (st.x + x*st.y);
      if(age >= -0.004) pulse = st.w*(exp(-max(age, 0.0)/uTrail) + uAfter*exp(-max(age, 0.0)/(uTrail*8.0 + 0.4)));
    }
  }
  float act = uMode == 1 ? uAudLine : uMode == 2 ? pulse : uMode == 3 ? pulse*(1.0 + 2.0*uAudLine) + 0.15*uAudLine : 0.0;
  float cmix = clamp(act + uAudColor, 0.0, 1.0);
  vec3 lc = mix(uLineBase, uLineAct, cmix)*uLineBright*(1.0 + 0.8*min(act, 2.0));
  col = mix(col, lc, line);
  float glo = (min(act, 3.0) + uAudGlow)*uGlow;
  col += uLineAct*glo*exp(-(d*d)/(uGlowR*uGlowR));
  // glowing eyes
  col += uEyeCol*uEyeAmt*vEye*(1.0 + 0.6*line);
  // the bottom of the neck dissolves into the dark
  col *= smoothstep(uNeck0, uNeck1, vW.y);
  float a = vA;
  fragColor = vec4(col*a, a);
}`;
const BLIT_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 fragColor; uniform sampler2D uTex; uniform vec2 uTexel; uniform float uSS;
void main(){
  if(uSS > 1.2){ // supersampled: a 4-tap box keeps the thin lines smooth
    vec2 o = uTexel*0.5;
    fragColor = 0.25*(texture(uTex, vUv + vec2(-o.x, -o.y)) + texture(uTex, vUv + vec2(o.x, -o.y)) + texture(uTex, vUv + vec2(-o.x, o.y)) + texture(uTex, vUv + vec2(o.x, o.y)));
  } else fragColor = texture(uTex, vUv);
}`;

// ---------------------------------------------------------------- small math
const norm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function perspective(fy, asp, n, f) { const t = 1 / Math.tan(fy / 2); return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]); }
function lookAt(e, c, up) {
  const z = norm3([e[0] - c[0], e[1] - c[1], e[2] - c[2]]), x = norm3(cross3(up, z)), y = cross3(z, x);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot3(x, e), -dot3(y, e), -dot3(z, e), 1]);
}
function mul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; }
const dirOf = (yawT, pitchT) => { const a = yawT * Math.PI * 2, e = pitchT * Math.PI * 0.5; return [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)]; };

// ---------------------------------------------------------------- audio envelopes
// one follower per band: sensitivity -> threshold -> attack / release
class Follower {
  constructor() { this.v = 0; }
  step(x, prm, dt) {
    const sens = prm.aSens ?? 1, thr = prm.aThresh ?? 0.1;
    const g = Math.max(0, Math.min(2, x * sens) - thr) / Math.max(0.05, 1 - thr);
    const tau = g > this.v ? Math.max(0.001, prm.aAttack ?? 0.02) : Math.max(0.01, prm.aRelease ?? 0.3);
    this.v += (g - this.v) * (1 - Math.exp(-dt / tau));
    return this.v;
  }
}

export class DigitalFace {
  constructor(gl, FULLSCREEN_VS) {
    this.gl = gl;
    this.head = new Program(gl, HEAD_VS, FS, 'dface-head');
    this.frag = new Program(gl, FRAG_VS, FS, 'dface-frag');
    this.blit = new Program(gl, FULLSCREEN_VS, BLIT_FS, 'dface-blit');
    this.detail = -1;
    this.t = 0;                 // simulation clock (stops when motion is frozen)
    this.fol = { mix: new Follower(), bass: new Follower(), mid: new Follower(), high: new Follower() };
    this.seed = 12345;
    this.acc = 0; this.wacc = 0;
    this.fb = null;
    this.maxSamples = gl.getParameter(gl.MAX_SAMPLES) || 4;
  }
  rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }

  // ------------------------------------------------ geometry + GPU buffers
  _mesh(detail, mi = 4) {
    // another model in place of the head: loaded in the background, the current one stays until it is ready
    let src = null;
    if (mi !== 4) {
      this.standIns ||= {};
      const k = mi;
      if (!this.standIns[k]) { this.standIns[k] = 'loading'; loadModelLite(k, 8000).then((m) => { this.standIns[k] = standInMesh(m); }).catch((e) => { this.error = e.message; }); }
      if (this.standIns[mi] === 'loading') { if (this.vbo) return; mi = 4; }   // nothing yet: the head meanwhile
      else src = this.standIns[mi];
    }
    const key = detail + ':' + mi;
    if (key === this.detail) return;
    const gl = this.gl;
    this._freeMesh();
    const M = buildHead(src);
    this.M = M; this.detail = key;
    const nt = M.nt, P = M.pos, T = M.tris;
    // per vertex (3 per triangle): pos 3, bary 3, edge ids 3, edge orientation 3, eye 1, tri 1, normal 3, centre 3 = 20
    const S = 21, data = new Float32Array(nt * 3 * S);
    const triTex = new Float32Array(Math.ceil((nt * 4) / TW) * TW * 4);
    this.cent = new Float32Array(nt * 3); this.nrm = new Float32Array(nt * 3); this.dirC = new Float32Array(nt * 3);
    for (let t = 0; t < nt; t++) {
      const v = [T[t * 3], T[t * 3 + 1], T[t * 3 + 2]];
      const p = v.map((i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]);
      const c = [0, 1, 2].map((d) => (p[0][d] + p[1][d] + p[2][d]) / 3);
      let n = norm3(cross3([p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]], [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]]));
      const e = [M.triE[t * 3], M.triE[t * 3 + 1], M.triE[t * 3 + 2]];
      // orientation: is corner (k+1)%3 the edge's first vertex?
      const o = [0, 1, 2].map((k) => (M.ea[e[k]] === v[(k + 1) % 3] ? 1 : 0));
      for (let k = 0; k < 3; k++) {
        const b = (t * 3 + k) * S;
        data.set(p[k], b); data[b + 3 + k] = 1; data.set(e, b + 6); data.set(o, b + 9);
        data[b + 12] = M.eyeW[v[k]]; data[b + 13] = t; data.set(n, b + 14); data.set(c, b + 17); data[b + 20] = M.tone[t];
        triTex.set([...p[k], M.eyeW[v[k]]], (t * 4 + k) * 4);
      }
      triTex.set([e[0], e[1], e[2], o[0] + o[1] * 2 + o[2] * 4 + M.tone[t] * 8], (t * 4 + 3) * 4);
      this.cent.set(c, t * 3); this.nrm.set(n, t * 3);
      this.dirC.set(norm3([c[0] - HEAD_C[0], c[1] - HEAD_C[1], c[2] - HEAD_C[2]]), t * 3);
    }
    this.count = nt * 3; this.nt = nt;
    this.vbo = gl.createBuffer(); this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const at = (loc, n, off) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, S * 4, off * 4); };
    at(0, 3, 0); at(1, 3, 3); at(2, 3, 6); at(3, 3, 9); at(4, 1, 12); at(5, 1, 13); at(6, 3, 14); at(7, 3, 17); at(12, 1, 20);
    gl.bindVertexArray(null);
    const mkTex = (w, h, fmt, ifmt, type, src) => {
      const tx = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tx);
      gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, src);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      return tx;
    };
    this.triTex = mkTex(TW, triTex.length / 4 / TW, gl.RGBA, gl.RGBA32F, gl.FLOAT, triTex);
    // triangle state (scale: 1 in place, 0 a hole, between = growing back)
    this.stRows = Math.ceil(nt / TW);
    this.state = new Float32Array(this.stRows * TW).fill(1);
    this.stTex = mkTex(TW, this.stRows, gl.RED, gl.R32F, gl.FLOAT, this.state);
    // edge pulses: time entered, duration, direction, strength
    this.eRows = Math.ceil(M.ne / TW);
    this.edges = new Float32Array(this.eRows * TW * 4);
    this.eTex = mkTex(TW, this.eRows, gl.RGBA, gl.RGBA32F, gl.FLOAT, this.edges);
    this.eDirty = [Infinity, -Infinity];
    // simulation state
    this.tState = new Uint8Array(nt);   // 0 attached, 1 hole, 2 growing back
    this.tTimer = new Float32Array(nt);
    this.zone = new Float32Array(nt); this.zoneList = []; this.zoneKey = '';
    this.MAXF = 6000;
    this.F = { tri: new Int32Array(this.MAXF), alive: new Uint8Array(this.MAXF), pos: new Float32Array(this.MAXF * 3), vel: new Float32Array(this.MAXF * 3),
      axis: new Float32Array(this.MAXF * 3), ang: new Float32Array(this.MAXF), angV: new Float32Array(this.MAXF), age: new Float32Array(this.MAXF),
      life: new Float32Array(this.MAXF), size: new Float32Array(this.MAXF), free: [] };
    for (let i = this.MAXF - 1; i >= 0; i--) this.F.free.push(i);
    this.nFrag = 0;
    this.inst = new Float32Array(this.MAXF * 9);
    this.ibo = gl.createBuffer(); this.fvao = gl.createVertexArray();
    gl.bindVertexArray(this.fvao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ibo);
    gl.bufferData(gl.ARRAY_BUFFER, this.inst.byteLength, gl.DYNAMIC_DRAW);
    const ia = (loc, n, off) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 36, off * 4); gl.vertexAttribDivisor(loc, 1); };
    ia(8, 1, 0); ia(9, 3, 1); ia(10, 4, 4); ia(11, 1, 8);
    gl.bindVertexArray(null);
    this.walkers = [];
  }
  _freeMesh() {
    const gl = this.gl;
    if (!this.vbo) return;
    gl.deleteBuffer(this.vbo); gl.deleteVertexArray(this.vao); gl.deleteBuffer(this.ibo); gl.deleteVertexArray(this.fvao);
    gl.deleteTexture(this.triTex); gl.deleteTexture(this.stTex); gl.deleteTexture(this.eTex);
    this.vbo = null;
  }

  // ------------------------------------------------ render targets (supersampling + MSAA)
  _targets(w, h, samples) {
    const gl = this.gl;
    const key = w + 'x' + h + 'x' + samples;
    if (this.fb && this.fb.key === key) return this.fb;
    this._freeTargets();
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const res = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, res);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const fb = { key, w, h, tex, res, samples };
    if (samples > 0) {
      fb.ms = gl.createFramebuffer();
      fb.color = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, fb.color); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, w, h);
      fb.depth = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, fb.depth); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb.ms);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, fb.color);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, fb.depth);
    } else {
      fb.depth = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, fb.depth); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, fb.depth);
    }
    this.fb = fb;
    return fb;
  }
  _freeTargets() {
    const gl = this.gl, f = this.fb;
    if (!f) return;
    gl.deleteTexture(f.tex); gl.deleteFramebuffer(f.res);
    if (f.ms) { gl.deleteFramebuffer(f.ms); gl.deleteRenderbuffer(f.color); }
    gl.deleteRenderbuffer(f.depth);
    this.fb = null;
  }

  // ------------------------------------------------ the zone the head breaks in
  _zone(prm) {
    const key = [prm.zYaw, prm.zPitch, prm.zSize, prm.zSoft, prm.zNeck].map((v) => (+v).toFixed(3)).join('|');
    if (key === this.zoneKey) return;
    this.zoneKey = key;
    const zd = dirOf(prm.zYaw, prm.zPitch);
    const th = 1 - 2 * prm.zSize, soft = Math.max(0.02, prm.zSoft);
    this.zoneList = [];
    for (let t = 0; t < this.nt; t++) {
      const d = dot3([this.dirC[t * 3], this.dirC[t * 3 + 1], this.dirC[t * 3 + 2]], zd);
      let z = sstep(th - soft, th + soft, d);
      const y = this.cent[t * 3 + 1];
      z = Math.max(z, prm.zNeck * sstep(NECK_Y + 0.75, NECK_Y + 0.05, y));      // the neck crumbles from the bottom
      this.zone[t] = z;
      if (z > 0.01) this.zoneList.push(t);
    }
  }

  // ------------------------------------------------ fragments
  _spawn(prm, boost) {
    const F = this.F;
    if (!F.free.length || this.nFrag >= prm.maxFrag || !this.zoneList.length) return;
    for (let tries = 0; tries < 16; tries++) {
      const t = this.zoneList[Math.floor(this.rnd() * this.zoneList.length)];
      if (this.tState[t] !== 0 || this.rnd() > this.zone[t]) continue;
      const i = F.free.pop();
      F.alive[i] = 1; F.tri[i] = t; this.nFrag++;
      F.pos.fill(0, i * 3, i * 3 + 3);
      const fd = dirOf(prm.fYaw, prm.fLift);
      const n = [this.nrm[t * 3], this.nrm[t * 3 + 1], this.nrm[t * 3 + 2]];
      const sp = prm.fSpeed * (0.6 + 0.8 * this.rnd()) * (1 + boost * 0.6);
      const r = norm3([this.rnd() - 0.5, this.rnd() - 0.5, this.rnd() - 0.5]);
      for (let d = 0; d < 3; d++) F.vel[i * 3 + d] = sp * (fd[d] + n[d] * 0.45 + r[d] * prm.fSpread);
      F.axis.set(norm3([this.rnd() - 0.5, this.rnd() - 0.5, this.rnd() - 0.5]), i * 3);
      F.ang[i] = 0;
      F.angV[i] = prm.fSpin * (2 + 6 * this.rnd()) * (this.rnd() < 0.5 ? -1 : 1);
      F.age[i] = 0;
      F.life[i] = prm.fLife * (0.7 + 0.6 * this.rnd());
      F.size[i] = Math.max(0.05, prm.fSize * (1 + prm.fSizeRnd * (this.rnd() * 2 - 1)));
      this.tState[t] = 1; this.tTimer[t] = prm.gDelay * (0.7 + 0.6 * this.rnd());
      return;
    }
  }
  _simFragments(prm, dt, boost) {
    const F = this.F;
    // new detachments (an average rate, not a pattern: no visible cycle)
    if (prm.fOn >= 0.5 && prm.fRate > 0) {
      this.acc += prm.fRate * (1 + boost * 3) * dt;
      while (this.acc >= 1) { this.acc -= 1; this._spawn(prm, boost); }
    }
    const tt = this.t, g = prm.fGrav, tb = prm.fTurb, drag = prm.fDrag;
    let n = 0;
    const inst = this.inst;
    for (let i = 0; i < this.MAXF; i++) {
      if (!F.alive[i]) continue;
      F.age[i] += dt;
      const age = F.age[i];
      const ease = sstep(0, 0.45, age); // it loosens first, then accelerates: no jump
      const o = i * 3;
      const px = this.cent[F.tri[i] * 3] + F.pos[o], py = this.cent[F.tri[i] * 3 + 1] + F.pos[o + 1], pz = this.cent[F.tri[i] * 3 + 2] + F.pos[o + 2];
      // smooth, swirling turbulence
      const ax = Math.sin(py * 1.7 + tt * 0.9) + Math.sin(pz * 2.3 - tt * 0.6);
      const ay = Math.sin(pz * 1.9 + tt * 0.7) + Math.sin(px * 1.3 - tt * 0.5);
      const az = Math.sin(px * 2.1 - tt * 0.8) + Math.sin(py * 1.1 + tt * 0.4);
      F.vel[o] += ax * tb * dt; F.vel[o + 1] += (ay * tb - g) * dt; F.vel[o + 2] += az * tb * dt;
      const k = Math.exp(-drag * dt);
      F.vel[o] *= k; F.vel[o + 1] *= k; F.vel[o + 2] *= k;
      F.pos[o] += F.vel[o] * dt * ease; F.pos[o + 1] += F.vel[o + 1] * dt * ease; F.pos[o + 2] += F.vel[o + 2] * dt * ease;
      F.ang[i] += F.angV[i] * dt * ease;
      const fade = Math.max(0.05, prm.fFade);
      const alpha = age < F.life[i] ? 1 : Math.max(0, 1 - (age - F.life[i]) / fade);
      if (alpha <= 0) { F.alive[i] = 0; F.free.push(i); this.nFrag--; continue; }
      const s = (1 + (F.size[i] - 1) * sstep(0, 0.8, age)) * (0.35 + 0.65 * alpha);
      const h = F.ang[i] * 0.5, sh = Math.sin(h) * s;
      const b = n * 9;
      inst[b] = F.tri[i]; inst[b + 1] = F.pos[o]; inst[b + 2] = F.pos[o + 1]; inst[b + 3] = F.pos[o + 2];
      inst[b + 4] = F.axis[o] * sh; inst[b + 5] = F.axis[o + 1] * sh; inst[b + 6] = F.axis[o + 2] * sh; inst[b + 7] = Math.cos(h) * s; inst[b + 8] = alpha;
      n++;
    }
    this.instN = n;
    // holes grow back
    const st = this.state, grow = Math.max(0.05, prm.gTime);
    for (let t = 0; t < this.nt; t++) {
      const s = this.tState[t];
      if (s === 0) continue;
      if (s === 1) { this.tTimer[t] -= dt; st[t] = 0; if (this.tTimer[t] <= 0) { this.tState[t] = 2; this.tTimer[t] = 0; } }
      else { this.tTimer[t] += dt / grow; const x = Math.min(1, this.tTimer[t]); st[t] = x * x * (3 - 2 * x); if (x >= 1) { this.tState[t] = 0; st[t] = 1; } }
    }
  }

  // ------------------------------------------------ light paths along the polygon edges
  _enter(w, e, from, speed, str) {
    const M = this.M, P = M.pos;
    const to = M.ea[e] === from ? M.eb[e] : M.ea[e];
    const dx = P[to * 3] - P[from * 3], dy = P[to * 3 + 1] - P[from * 3 + 1], dz = P[to * 3 + 2] - P[from * 3 + 2];
    const dur = Math.hypot(dx, dy, dz) / Math.max(0.01, speed);
    w.e = e; w.from = from; w.to = to; w.t = 0; w.dur = dur; w.dir = [dx, dy, dz];
    const b = e * 4;
    this.edges[b] = this.t; this.edges[b + 1] = dur; this.edges[b + 2] = M.ea[e] === from ? 0 : 1; this.edges[b + 3] = str;
    if (e < this.eDirty[0]) this.eDirty[0] = e;
    if (e > this.eDirty[1]) this.eDirty[1] = e;
  }
  _next(w, prm, exclude) {
    const M = this.M, P = M.pos, cands = M.vEdges[w.to];
    const din = norm3(w.dir);
    let best = -1, bestS = -Infinity, second = -1, secondS = -Infinity;
    for (const e of cands) {
      if (e === w.e || e === exclude) continue;
      const o = M.ea[e] === w.to ? M.eb[e] : M.ea[e];
      const dd = norm3([P[o * 3] - P[w.to * 3], P[o * 3 + 1] - P[w.to * 3 + 1], P[o * 3 + 2] - P[w.to * 3 + 2]]);
      const sc = (1 - prm.lRandom) * dot3(din, dd) + prm.lRandom * (this.rnd() * 2 - 1);
      if (sc > bestS) { second = best; secondS = bestS; best = e; bestS = sc; } else if (sc > secondS) { second = e; secondS = sc; }
    }
    return [best, second];
  }
  _simPaths(prm, dt, audLine) {
    const M = this.M;
    const traveling = prm.lMode >= 2;
    const speed = prm.lSpeed * (1 + (prm.lMode === 3 ? audLine * 0.8 : 0));
    const maxW = Math.round(prm.lRoutes);
    if (traveling) {
      const rate = prm.lRate * (1 + (prm.lMode === 3 ? audLine * 3 : 0));
      this.wacc += rate * dt;
      while (this.wacc >= 1) {
        this.wacc -= 1;
        if (this.walkers.length >= maxW) break;
        // start on the visible side: a random vertex, preferring the front of the head
        let v = 0;
        for (let k = 0; k < 6; k++) { v = Math.floor(this.rnd() * (M.n - 1)); if (M.pos[v * 3 + 2] > -0.6 || this.rnd() < 0.25) break; }
        const es = M.vEdges[v];
        const w = { left: Math.round(prm.lHops * (0.6 + 0.8 * this.rnd())) };
        this._enter(w, es[Math.floor(this.rnd() * es.length)], v, speed, 1);
        this.walkers.push(w);
      }
    }
    for (let i = this.walkers.length - 1; i >= 0; i--) {
      const w = this.walkers[i];
      w.t += dt;
      if (w.t < w.dur) continue;
      w.left--;
      const [e1, e2] = this._next(w, prm, -1);
      if (w.left <= 0 || e1 < 0 || !traveling) { this.walkers.splice(i, 1); continue; }
      // branch: a second pulse leaves the same corner on another edge
      if (e2 >= 0 && this.rnd() < prm.lBranch && this.walkers.length < maxW) {
        const b = { left: Math.max(2, Math.round(w.left * 0.7)) };
        this._enter(b, e2, w.to, speed, 1);
        this.walkers.push(b);
      }
      this._enter(w, e1, w.to, speed, 1);
    }
  }

  // ------------------------------------------------ every frame
  step(prm, a, dt, time, quad, target, hsv) {
    const gl = this.gl;
    if (this.error) throw new Error(this.error);
    this._mesh(0, Math.max(0, Math.min(MODEL_NAMES.length - 1, Math.round(prm.model ?? 4))));
    this._zone(prm);
    const simDt = prm.freeze >= 0.5 ? 0 : Math.min(dt, 0.1);
    this.t += simDt;
    // audio
    const gb = prm.aBass, gm = prm.aMid, gh = prm.aHigh;
    const bass = (a.bass || 0) * gb, mid = (a.mid || 0) * gm, high = (a.high || 0) * gh;
    const env = {
      mix: this.fol.mix.step((bass + mid + high) / Math.max(0.3, gb + gm + gh) * 1.6, prm, dt),
      bass: this.fol.bass.step(bass, prm, dt), mid: this.fol.mid.step(mid, prm, dt), high: this.fol.high.step(high, prm, dt),
    };
    const SRC = [null, 'mix', 'bass', 'mid', 'high'];
    const route = (src, amt) => { const k = SRC[Math.round(src)]; return k ? env[k] * amt : 0; };
    const aFrag = route(prm.rFragSrc, prm.rFrag), aLine = route(prm.rLineSrc, prm.rLine), aCol = route(prm.rColSrc, prm.rCol);
    const aGlow = route(prm.rGlowSrc, prm.rGlow), aEye = route(prm.rEyeSrc, prm.rEye);
    this.env = env;
    // simulation
    this._simFragments(prm, simDt, aFrag);
    this._simPaths(prm, simDt, aLine);
    // uploads
    gl.bindTexture(gl.TEXTURE_2D, this.stTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TW, this.stRows, gl.RED, gl.FLOAT, this.state);
    if (this.eDirty[0] <= this.eDirty[1]) {
      const r0 = Math.floor(this.eDirty[0] / TW), r1 = Math.floor(this.eDirty[1] / TW);
      gl.bindTexture(gl.TEXTURE_2D, this.eTex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, r0, TW, r1 - r0 + 1, gl.RGBA, gl.FLOAT, this.edges.subarray(r0 * TW * 4, (r1 + 1) * TW * 4));
      this.eDirty = [Infinity, -Infinity];
    }
    if (this.instN) { gl.bindBuffer(gl.ARRAY_BUFFER, this.ibo); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.inst.subarray(0, this.instN * 9)); }
    // camera
    const ss = [1, 1.5, 2][Math.round(prm.ss)] || 1;
    const W = Math.max(1, Math.round(target.w * ss)), H = Math.max(1, Math.round(target.h * ss));
    const samples = Math.min(this.maxSamples, [0, 2, 4, 8][Math.round(prm.msaa)] || 0);
    const fb = this._targets(W, H, samples);
    const yaw = prm.yaw * Math.PI + (prm.autoRot >= 0.5 ? prm.rotSpeed * Math.PI * 2 : 0);
    const pitch = prm.pitch * 1.2, dist = 5.2 / Math.max(0.15, prm.zoom);
    const tgt = [0, -0.4 + prm.camY, -0.5];
    const eye = [tgt[0] + Math.sin(yaw) * Math.cos(pitch) * dist, tgt[1] + Math.sin(pitch) * dist, tgt[2] + Math.cos(yaw) * Math.cos(pitch) * dist];
    const VP = mul(perspective(prm.fov * Math.PI / 180, W / H, 0.05, 60), lookAt(eye, tgt, [0, 1, 0]));
    // lights follow the camera (the face is always lit the same way, like the references), from the side you choose
    const camR = norm3(cross3([0, 1, 0], [eye[0] - tgt[0], eye[1] - tgt[1], eye[2] - tgt[2]]));
    const fwd = norm3([eye[0] - tgt[0], eye[1] - tgt[1], eye[2] - tgt[2]]);
    const la = prm.light * Math.PI;
    const L1 = norm3([0, 1, 0].map((u, d) => fwd[d] * Math.cos(la) + camR[d] * Math.sin(la) + u * prm.lightH));
    const L2 = norm3([0, 1, 0].map((u, d) => fwd[d] * 0.7 - camR[d] * Math.sin(la) * 0.8 - u * 0.2));
    const mat = hsv(prm.matHue, prm.matSat, prm.matBright);
    const lineBase = hsv(prm.lineHue, prm.lineSat, prm.lineBright);
    const lineAct = hsv(prm.actHue, prm.actSat, prm.actBright);
    const eyeCol = hsv(prm.eyeHue, prm.eyeSat, prm.eyeBright);
    const px = H / 1080;
    // draw
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb.ms || fb.res);
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0); gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
    gl.disable(gl.CULL_FACE);
    const setU = (p) => {
      p.use();
      gl.uniformMatrix4fv(p.u('uVP'), false, VP);
      p.v3('uEye', eye).v3('uL1', L1).v3('uL2', L2).v3('uMat', mat).v3('uLineBase', lineBase).v3('uLineAct', lineAct).v3('uEyeCol', eyeCol)
        .f1('uAmb', prm.amb).f1('uContrast', prm.contrast).f1('uSpec', prm.spec).f1('uTime', this.t)
        .f1('uLineW', prm.lWidth * px * ss).f1('uLineBright', prm.lBright).f1('uGlow', prm.lGlow).f1('uGlowR', Math.max(0.5, prm.lGlowR * px * ss))
        .f1('uTrail', Math.max(0.02, prm.lLen / Math.max(0.05, prm.lSpeed))).f1('uAfter', prm.lFade)
        .f1('uAudLine', prm.lMode === 1 || prm.lMode === 3 ? aLine : 0).f1('uAudColor', prm.lMode === 1 || prm.lMode === 3 ? aCol : aCol * 0.5).f1('uAudGlow', aGlow)
        .f1('uEyeAmt', prm.eyeOn >= 0.5 && Math.round(prm.model ?? 4) === 4 ? prm.eyeGlow * (1 + aEye * 3) : 0)
        .f1('uNeck0', NECK_Y - 0.02).f1('uNeck1', NECK_Y + Math.max(0.05, prm.neckFade)).f1('uInside', 0.05).f1('uFacet', prm.facet)
        .i1('uMode', Math.round(prm.lMode));
      p.tex('uEdges', 1, this.eTex);
    };
    setU(this.head);
    this.head.tex('uState', 0, this.stTex);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, this.count);
    if (this.instN) {
      setU(this.frag);
      this.frag.tex('uTris', 0, this.triTex);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(this.fvao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 3, this.instN);
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    if (fb.ms) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb.ms);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, fb.res);
      gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    }
    target.bind();
    this.blit.use().tex('uTex', 0, fb.tex).f2('uTexel', 1 / W, 1 / H).f1('uSS', ss);
    quad.draw();
  }
  dispose() {
    this._freeMesh(); this._freeTargets();
    this.head.dispose(); this.frag.dispose(); this.blit.dispose();
  }
}

// ---------------------------------------------------------------- parameters
const O = (key, label, opts, value = 0, extra = {}) => ({ key, label, min: 0, max: opts.length - 1, value, int: true, options: opts.map((o, i) => [i, o]), ...extra });
const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const SRC = ['Off', 'Mix (all bands)', 'Bass', 'Mid', 'High'];
export const DFACE_GENERATOR = {
  id: 'dface', name: 'Digital Face (3D head)', particles: true, onBlack: true, mouseCamera: true,
  params: [
    { key: 'model', label: 'Model', min: 0, max: MODEL_NAMES.length - 1, value: 4, int: true, options: MODEL_NAMES.map((n, i) => [i, n]), sec: 'Model' },
    // camera
    P('yaw', 'Turn (drag the preview)', -1, 1, -0.22, { sec: 'Camera' }),
    P('pitch', 'Tilt', -1, 1, 0.04),
    P('zoom', 'Zoom (mouse wheel)', 0.3, 4, 0.82),
    P('camY', 'Frame height', -1, 1, 0),
    P('fov', 'Lens (field of view °)', 10, 70, 32),
    O('autoRot', 'Auto rotate', ['Off', 'On'], 0),
    P('rotSpeed', 'Auto rotate speed', -0.3, 0.3, 0.04, { integrate: true }),
    // look
    P('facet', 'Facet tone variation', 0, 2, 0.6, { sec: 'Face' }),
    P('matHue', 'Surface colour', 0, 1, 0.6), P('matSat', 'Surface saturation', 0, 1, 0), P('matBright', 'Surface brightness', 0, 1.5, 1),
    P('amb', 'Ambient light', 0, 1, 0.2),
    P('light', 'Light side', -1, 1, 0.42),
    P('lightH', 'Light height', -1, 2, 0.85),
    P('contrast', 'Shading contrast', 0.5, 2.5, 1.15),
    P('spec', 'Shine', 0, 1, 0.12),
    P('neckFade', 'Neck fade into black', 0.05, 1.5, 0.55),
    // fragments
    O('fOn', 'Fragments', ['Stopped (still face)', 'Breaking'], 1, { sec: 'Fragments' }),
    O('freeze', 'Freeze motion', ['Off', 'Frozen'], 0),
    P('zYaw', 'Break zone direction', -1, 1, -0.62),
    P('zPitch', 'Break zone height', -1, 1, 0.05),
    P('zSize', 'Break zone size', 0, 1, 0.3),
    P('zSoft', 'Break zone softness', 0, 1, 0.22),
    P('zNeck', 'Neck crumbles', 0, 1, 0.8),
    P('fRate', 'Detach rate (per second)', 0, 400, 40),
    P('maxFrag', 'Max fragments at once', 10, 6000, 900),
    P('fSize', 'Fragment size', 0.2, 2, 0.85),
    P('fSizeRnd', 'Size randomness', 0, 1, 0.35),
    P('fSpeed', 'Speed', 0, 3, 0.5),
    P('fYaw', 'Flight direction', -1, 1, -0.62),
    P('fLift', 'Flight up / down', -1, 1, 0.05),
    P('fSpread', 'Spread', 0, 2, 0.55),
    P('fTurb', 'Turbulence', 0, 3, 0.35),
    P('fGrav', 'Gravity', -1, 1, 0.04),
    P('fDrag', 'Air drag', 0, 3, 0.25),
    P('fSpin', 'Spin speed', 0, 3, 0.7),
    P('fLife', 'Lifetime (s)', 0.2, 12, 2.8),
    P('fFade', 'Fade out (s)', 0.05, 6, 1.2),
    P('gDelay', 'New piece appears after (s)', 0, 10, 0.9),
    P('gTime', 'New piece grows in (s)', 0.05, 5, 0.8),
    // lines
    O('lMode', 'Line mode', ['Static', 'Audio Pulse', 'Traveling Paths', 'Combined'], 0, { sec: 'Lines' }),
    P('lineHue', 'Line colour', 0, 1, 0), P('lineSat', 'Line saturation', 0, 1, 0), P('lineBright', 'Line brightness', 0, 1, 0.02),
    P('actHue', 'Active colour', 0, 1, 0.55), P('actSat', 'Active saturation', 0, 1, 0.75), P('actBright', 'Active brightness', 0, 1, 1),
    P('lWidth', 'Line width (px @1080)', 0.2, 6, 1.1),
    P('lBright', 'Line intensity', 0, 3, 1),
    P('lGlow', 'Glow strength', 0, 3, 0.6),
    P('lGlowR', 'Glow radius (px @1080)', 0.5, 30, 5),
    P('lLen', 'Pulse length', 0.01, 2, 0.25),
    P('lSpeed', 'Pulse speed', 0.05, 6, 1.2),
    P('lRoutes', 'Paths at once', 1, 400, 24),
    P('lRate', 'New paths per second', 0, 100, 6),
    P('lHops', 'Path length (edges)', 2, 120, 22),
    P('lBranch', 'Branching', 0, 1, 0.12),
    P('lFade', 'Afterglow', 0, 1, 0.15),
    P('lRandom', 'Randomness', 0, 1, 0.45),
    // eyes
    // (the eyes belong to the head: other models do not show them)
    O('eyeOn', 'Glowing eyes', ['Off', 'On'], 0, { sec: 'Eyes', models: [4] }),
    P('eyeHue', 'Eye colour', 0, 1, 0.55, { models: [4] }), P('eyeSat', 'Eye saturation', 0, 1, 0.8, { models: [4] }), P('eyeBright', 'Eye brightness', 0, 1, 1, { models: [4] }),
    P('eyeGlow', 'Eye glow', 0, 3, 0.8, { models: [4] }),
    // audio
    P('aBass', 'Bass response', 0, 2, 1, { sec: 'Audio' }),
    P('aMid', 'Mid response', 0, 2, 1),
    P('aHigh', 'High response', 0, 2, 1),
    P('aSens', 'Sensitivity', 0, 4, 1.2),
    P('aThresh', 'Threshold', 0, 0.9, 0.12),
    P('aAttack', 'Attack (s)', 0.001, 0.5, 0.02),
    P('aRelease', 'Release (s)', 0.02, 3, 0.35),
    O('rFragSrc', 'Fragments react to', SRC, 0), P('rFrag', 'Fragments amount', 0, 3, 1),
    O('rLineSrc', 'Line pulses react to', SRC, 1), P('rLine', 'Line pulses amount', 0, 3, 1),
    O('rColSrc', 'Line colour reacts to', SRC, 0), P('rCol', 'Line colour amount', 0, 3, 1),
    O('rGlowSrc', 'Glow reacts to', SRC, 2), P('rGlow', 'Glow amount', 0, 3, 1),
    O('rEyeSrc', 'Eyes react to', SRC, 2), P('rEye', 'Eyes amount', 0, 3, 1),
    // quality
    O('ss', 'Supersampling', ['1× (native)', '1.5×', '2×'], 0, { sec: 'Quality' }),
    O('msaa', 'Anti-aliasing (MSAA)', ['Off', '2×', '4×', '8×'], 2),
  ],
  frag: 'void main(){ fragColor = vec4(0.0); }',
};
