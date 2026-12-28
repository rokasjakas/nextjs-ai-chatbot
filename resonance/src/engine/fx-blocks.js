import { FX_PRELUDE } from './effects.js';
import { FBO, Program } from './gl.js';
import { Cutter, CUT_MODES } from './cutout.js';
// Block Burst: patches of the person turn into bevelled cubes, the hands crumble into them, and hundreds of 3D cubes
// in two colours fly off the hands: thrown by the movement and pushed out by the beat.
const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]) });

const MAX = 3000, STR = 8;
const CUBE_VS = `#version 300 es
in vec4 iA; in vec4 iB; uniform float uAsp; out vec3 vN; out vec2 vF; out vec3 vInfo;
mat3 rx(float a){ float c = cos(a), s = sin(a); return mat3(1,0,0, 0,c,s, 0,-s,c); }
mat3 ry(float a){ float c = cos(a), s = sin(a); return mat3(c,0,-s, 0,1,0, s,0,c); }
mat3 rz(float a){ float c = cos(a), s = sin(a); return mat3(c,s,0, -s,c,0, 0,0,1); }
void main(){
  int f = gl_VertexID/6, k = gl_VertexID%6; vec2 q = k == 0 ? vec2(-1,-1) : k == 1 || k == 3 ? vec2(1,-1) : k == 2 || k == 5 ? vec2(-1,1) : vec2(1,1); if(k == 5) q = vec2(1,1); if(k == 4) q = vec2(-1,1);
  float s = f%2 == 0 ? 1.0 : -1.0; vec3 n = f < 2 ? vec3(0,0,s) : f < 4 ? vec3(s,0,0) : vec3(0,s,0);
  vec3 v = f < 2 ? vec3(q, s) : f < 4 ? vec3(s, q) : vec3(q.x, s, q.y);
  mat3 m = rz(iB.x)*ry(iB.y)*rx(iB.y*0.7 + iA.w*6.0);
  v = m*v; vN = m*n; vF = q; vInfo = vec3(iB.z, iB.w, iA.z);
  float w = 1.0 - v.z*iA.z*0.9; vec2 p = iA.xy + v.xy*iA.z/w;
  gl_Position = vec4(p.x/uAsp*2.0 - 1.0, p.y*2.0 - 1.0, clamp(-v.z*iA.z*0.5 - iA.w*0.5, -0.99, 0.99), 1.0); }`;
const CUBE_FS = `#version 300 es
precision highp float; in vec3 vN; in vec2 vF; in vec3 vInfo; out vec4 fragColor; uniform vec3 uA, uB; uniform float uPx;
void main(){
  if(vN.z < 0.0) discard;
  vec3 c = vInfo.x < 0.5 ? uA : uB; float big = vInfo.z*uPx;                       // half size in pixels
  float l = 0.42 + 0.5*max(dot(normalize(vN), normalize(vec3(-0.45, 0.65, 0.6))), 0.0) + 0.12*vN.z;
  float e = max(abs(vF.x), abs(vF.y)), wd = clamp(1.6/max(big, 1.0), 0.05, 0.5);
  float rim = smoothstep(1.0 - wd*1.6, 1.0 - wd*0.6, e)*smoothstep(3.0, 7.0, big);
  float ins = smoothstep(wd, 0.0, abs(e - 0.36))*smoothstep(13.0, 24.0, big);       // a smaller square inside the big ones
  vec3 o = c*l + (c*0.55 + 0.22)*(rim*0.55 + ins*0.35); o *= 1.0 - 0.13*step(e, 0.36)*smoothstep(13.0, 24.0, big);
  fragColor = vec4(clamp(o*vInfo.y, 0.0, 1.0), 1.0); }`;
const BLUR = `uniform vec2 uDir; void main(){ vec4 s = vec4(0); float w = 0.0;
  for(int i = -9; i <= 9; i++){ float f = float(i), k = exp(-f*f/32.0); s += tx(vUv + uDir*f)*k; w += k; } fragColor = s/w; }`;
const hsv = (h, s, v) => [5, 3, 1].map((n) => { const k = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); });
const R_ = Math.random;

class Blocks {
  constructor(gl) {
    this.gl = gl; this.cut = new Cutter(gl); this.t = 0; this.ps = []; this.owe = [0, 0, 0]; this.ready = false;
    this.em = [-1, 1].map(() => ({ x: 0.9, y: 0.5, vx: 0, vy: 0, on: 0, seen: false }));
    this.data = new Float32Array(MAX * STR);
    this.vao = gl.createVertexArray(); this.vbo = gl.createBuffer();
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo); gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null);
    // smooth edges + depth, one buffer per layer (behind / in front of the person)
    this.ms = [0, 1].map(() => ({ fb: gl.createFramebuffer(), rb: gl.createRenderbuffer(), z: gl.createRenderbuffer() }));
  }
  size(w, h) {
    const gl = this.gl;
    if (this.w === w && this.h === h) return;
    this.w = w; this.h = h;
    for (const [n, a, b] of [['back', w, h], ['front', w, h], ['g1', w >> 3, h >> 3], ['g2', w >> 3, h >> 3], ['m1', 160, 90], ['m2', 160, 90]]) if (this[n]) this[n].resize(a, b); else this[n] = new FBO(gl, a, b, 'rgba8');
    const n = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
    for (const m of this.ms) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, m.fb);
      for (const [rb, f, at] of [[m.rb, gl.RGBA8, gl.COLOR_ATTACHMENT0], [m.z, gl.DEPTH_COMPONENT16, gl.DEPTH_ATTACHMENT]]) { gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, f, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, rb); }
    }
    gl.bindRenderbuffer(gl.RENDERBUFFER, null); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  // the hands: on each side, the point of the body that is farthest from its middle (the upper half counts more)
  hands(asp, dt) {
    const c = this.cut, cx = c.ctr[0] * asp, cy = c.ctr[1];
    for (const s of [0, 1]) {
      const e = this.em[s], sg = s ? 1 : -1; let best = 0, bx = 0, by = 0;
      for (let i = 0; i < 576; i++) if (c.grid[i]) {
        const x = (i % 32 + 0.5) / 32 * asp, y = (Math.floor(i / 32) + 0.5) / 18, dx = (x - cx) * sg, dy = y - cy;
        if (dx < 0.02) continue;
        const v = Math.hypot(dx * 1.25, Math.max(dy, dy * -0.45)) + (1 - Math.min(1, c.slow[i])) * 0.12;
        if (v > best) { best = v; bx = x; by = y; }
      }
      e.vx *= Math.exp(-dt * 6); e.vy *= Math.exp(-dt * 6); e.on += ((best > 0.1 ? 1 : 0) - e.on) * Math.min(1, dt * 5);
      if (best <= 0.1) continue;
      if (!e.seen) { e.x = bx; e.y = by; e.seen = true; continue; }
      const k = 1 - Math.exp(-dt * 11), mx = (bx - e.x) * k, my = (by - e.y) * k; e.x += mx; e.y += my;
      if (dt > 0) { e.vx += (Math.max(-2.5, Math.min(2.5, mx / dt)) - e.vx) * 0.35; e.vy += (Math.max(-2.5, Math.min(2.5, my / dt)) - e.vy) * 0.35; }
    }
  }
  // the head: the highest part of the body right above its middle
  findHead(asp, dt) {
    const c = this.cut, h = this.head || (this.head = [c.ctr[0], c.ctr[1] + 0.2]); let top = -1, sx = 0, n = 0;
    for (let i = 0; i < 576; i++) if (c.grid[i] && Math.abs((i % 32 + 0.5) / 32 - c.ctr[0]) * asp < 0.11) { const y = Math.floor(i / 32); if (y > top) { top = y; sx = n = 0; } if (y === top) { sx += (i % 32 + 0.5) / 32; n++; } }
    if (!n) return;
    const k = 1 - Math.exp(-dt * 6); h[0] += (sx / n - h[0]) * k; h[1] += ((top + 1) / 18 - 0.075 - h[1]) * k;
  }
  // a random body cell on the outline (or one that just appeared, when `moving`)
  bodyPoint(asp, moving) {
    const g = this.cut.grid, sl = this.cut.slow;
    for (let n = 0; n < 40; n++) { const i = Math.floor(R_() * 576); if (!g[i]) continue; if (moving ? sl[i] < 0.6 : !(g[i - 1] && g[i + 1])) return [(i % 32 + R_()) / 32 * asp, (Math.floor(i / 32) + R_()) / 18]; }
    return null;
  }
  spawn(x, y, vx, vy, side, uP, push, spread) {
    if (this.ps.length >= MAX) return;
    const a = R_() * Math.PI * 2, r = Math.sqrt(R_()) * spread, u = R_(), sp = (0.05 + 0.5 * R_() * R_()) * push * uP[11];
    const sz = (u < 0.66 ? 0.001 + R_() * 0.003 : u < 0.972 ? 0.0035 + R_() * 0.0055 : u < 0.996 ? 0.009 + R_() * 0.007 : 0.018 + R_() * 0.012) * uP[9];
    this.ps.push({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, vx: vx + Math.cos(a) * sp, vy: vy + Math.sin(a) * sp, s: sz, seed: R_(), r: R_() * 6, ry: R_() * 6, wr: (R_() - 0.5) * 3, wy: (R_() - 0.5) * 5, c: R_() < uP[18] ? 1 - side : side, t: 0, life: (0.45 + R_() * 0.9) * uP[10] * (sz > 0.015 ? 1.2 : 1), f: R_() < 0.22 });
  }
  run(R, src, uP, a, dt, col) {
    const gl = this.gl;
    this.size(R.sw, R.sh);
    if (!this.prog) this.prog = new Program(gl, CUBE_VS, CUBE_FS, 'block cubes', true);
    const blur = R.getProgram('blocks:blur', () => FX_PRELUDE + BLUR);
    if (!this.cut.run(R, src, uP, dt, Math.round(uP[0]), 10, false) || !this.prog.ready() || !blur) return this.ready = false;
    this.ready = true; this.t += dt;
    const asp = R.sw / R.sh, from = Math.round(uP[7]), when = Math.round(uP[14]);
    this.hands(asp, dt); this.findHead(asp, dt);

    // 1. new cubes: a steady stream, more when the hand moves, and a burst on the beat
    const kick = (a.kickN ?? 0) !== this.lastKick; this.lastKick = a.kickN ?? 0;
    const bt = Math.floor((a.clock ?? 0) * (when === 3 ? 0.5 : 1)), beat = bt !== this.lastBeat; this.lastBeat = bt;
    const hit = when === 1 ? kick : when > 1 && beat;
    for (const s of [0, 1]) {
      const e = this.em[s]; if (e.on < 0.3 || !e.seen || from === 2) continue;
      const v = Math.hypot(e.vx, e.vy);
      this.owe[s] += dt * uP[8] * (70 + 420 * Math.min(1.5, v * uP[13]) + 90 * (a.level ?? 0));
      let n = Math.floor(this.owe[s]); this.owe[s] -= n; if (hit) n += Math.round(110 * uP[15] * uP[8]);
      for (let i = 0; i < n; i++) { const b = R_(); this.spawn(e.x - e.vx * dt * b, e.y - e.vy * dt * b, e.vx * uP[13] * (0.2 + 0.5 * R_()), e.vy * uP[13] * (0.2 + 0.5 * R_()) + 0.05, s, uP, hit && i > 4 ? 0.6 + 1.3 * uP[15] : 0.55, 0.05); }
    }
    if (from) {
      this.owe[2] += dt * uP[8] * (from === 2 ? 420 : 90); let n = Math.floor(this.owe[2]); this.owe[2] -= n; if (hit) n += Math.round(90 * uP[15] * uP[8]);
      for (let i = 0; i < n; i++) { const p = this.bodyPoint(asp, from === 2); if (p) this.spawn(p[0], p[1], 0, 0, p[0] > this.cut.ctr[0] * asp ? 1 : 0, uP, hit ? 1 : 0.4, 0.01); }
    }

    // 2. flight: air drag, a slow swirl, gravity
    const dr = Math.exp(-dt * 1.7), T = this.t, buf = [[], []];
    this.ps = this.ps.filter((p) => (p.t += dt) < p.life);
    for (const p of this.ps) {
      const w = 0.16 * uP[11];
      p.vx = p.vx * dr + (Math.sin(p.y * 7 + T * 1.1 + p.seed * 2) + Math.sin(p.y * 15 - T)) * w * dt; p.vy = p.vy * dr + (Math.cos(p.x * 6 - T * 0.9 + p.seed * 2) + Math.cos(p.x * 13 + T)) * w * dt - uP[12] * 0.5 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.wr * dt; p.ry += p.wy * dt;
      buf[p.f ? 1 : 0].push(p);
    }
    const d = this.data; let i = 0;
    for (const l of buf) for (const p of l) { const q = p.t / p.life, z = p.s * Math.min(1, p.t * 9) * (q > 0.65 ? 1 - (q - 0.65) / 0.35 : 1); d[i++] = p.x; d[i++] = p.y; d[i++] = z; d[i++] = p.seed; d[i++] = p.r; d[i++] = p.ry; d[i++] = p.c; d[i++] = (1.12 - 0.5 * q) * (0.75 + 0.4 * p.seed); }

    // 3. draw them
    const cA = hsv(uP[16], 0.88 * col[0], col[1]), cB = hsv(uP[17], 0.92 * col[0], col[1]);
    this.cA = cA; this.cB = cB;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo); if (i) gl.bufferSubData(gl.ARRAY_BUFFER, 0, d.subarray(0, i));
    const draw = (k, to, first, n) => {
      const m = this.ms[k];
      gl.bindFramebuffer(gl.FRAMEBUFFER, m.fb); gl.viewport(0, 0, this.w, this.h); gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (n) {
        this.prog.use().f1('uAsp', asp).f1('uPx', this.h).v3('uA', new Float32Array(cA)).v3('uB', new Float32Array(cB));
        gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
        for (const [name, off] of [['iA', 0], ['iB', 16]]) { const l = gl.getAttribLocation(this.prog.p, name); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 4, gl.FLOAT, false, STR * 4, first * STR * 4 + off); gl.vertexAttribDivisor(l, 1); }
        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.BLEND);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, n);
        gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(null);
      }
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, m.fb); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to.fb);
      gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, this.w, this.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    };
    draw(0, this.back, 0, buf[0].length); draw(1, this.front, buf[0].length, buf[1].length);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);

    const bl = (f, to, x, y) => { to.bind(); blur.use().tex('uTex', 0, f).f2('uDir', x / to.w, y / to.h); R.quad.draw(); };
    bl(this.back.tex, this.g2, 1, 0); bl(this.g2.tex, this.g1, 0, 1); bl(this.g1.tex, this.g2, 1.6, 0); bl(this.g2.tex, this.g1, 0, 1.6);
    bl(this.cut.mask.tex, this.m2, 0.6, 0); bl(this.m2.tex, this.m1, 0, 0.6);
    return true;
  }
  bind(p) {
    const c = this.cut, ok = this.ready, e = this.em;
    p.f1('uReady', ok ? 1 : 0).f1('uT', this.t).f2('uCtr', c.ctr[0], c.ctr[1]).v3('uA', new Float32Array(this.cA || 3)).v3('uB', new Float32Array(this.cB || 3));
    if (this.head) p.f2('uHead', this.head[0], this.head[1]);
    const l = p.u('uEm'); if (l) this.gl.uniform3fv(l, new Float32Array([e[0].x, e[0].y, e[0].on, e[1].x, e[1].y, e[1].on]));
    for (const [n, u, t] of [['uPic', 4, c.pic], ['uMask', 5, c.mask?.tex], ['uBack', 6, this.back?.tex], ['uFront', 7, this.front?.tex], ['uGlow', 13, this.g1?.tex], ['uSoft', 14, this.m1?.tex]]) p.tex(n, u, ok ? t : c.ai);
  }
  resize() {}
  dispose() {
    const gl = this.gl;
    for (const n of ['cut', 'back', 'front', 'g1', 'g2', 'm1', 'm2', 'prog']) this[n]?.dispose();
    gl.deleteVertexArray(this.vao); gl.deleteBuffer(this.vbo); for (const m of this.ms) { gl.deleteFramebuffer(m.fb); gl.deleteRenderbuffer(m.rb); gl.deleteRenderbuffer(m.z); }
  }
}

export const BLOCK_BURST = {
  id: 'blockburst', name: 'Block Burst (person into cubes)', vcol: true, stage: (gl) => new Blocks(gl),
  params: [
    OPT('cut', 'Cut out', CUT_MODES), P('cutThr', 'Cut-out edge', 0.05, 0.95, 0.5),
    P('blocks', 'Body in blocks', 0, 1, 0.65), P('bsize', 'Block size (px)', 8, 100, 24), P('mixed', 'Bigger blocks', 0, 1, 0.3), P('bevel', 'Block depth', 0, 2, 1), OPT('head', 'Keep the head clear', ['Off', 'On'], 1),
    OPT('from', 'Cubes fly from', ['Hands', 'Hands and body edge', 'Anything that moves']), P('amount', 'Cubes', 0, 2, 1.1), P('csize', 'Cube size', 0.3, 4, 1.1), P('life', 'Cube life (s)', 0.3, 6, 2), P('spread', 'Spread', 0, 3, 1), P('grav', 'Gravity', -1, 1, 0.08), P('throw', 'Thrown by movement', 0, 2, 1),
    OPT('when', 'Burst', ['Off', 'On every kick', 'Every beat', 'Every 2 beats'], 1), P('burst', 'Burst strength', 0, 2, 0.8),
    P('hue1', 'Left hue', 0, 1, 0.57), P('hue2', 'Right hue', 0, 1, 0.075), P('swap', 'Mix the colours', 0, 0.5, 0.14),
    P('light', 'Coloured light on the person', 0, 1, 0.85), P('halo', 'Glow at the hands', 0, 2, 0.8), P('glow', 'Cube glow', 0, 3, 1), P('crumble', 'Hands crumble', 0, 1, 0.6), P('back', 'Original background', 0, 1, 0),
  ],
  frag: `uniform sampler2D uPic, uMask, uBack, uFront, uGlow, uSoft; uniform float uReady, uT; uniform vec2 uCtr, uHead; uniform vec3 uA, uB, uEm[2];
float msk(vec2 u){ return texture(uMask, u).r; }
// the person lit by both colours: the left side takes the right hand's colour and the other way round
vec3 body(vec2 u){
  vec3 c = texture(uPic, u).rgb; float l = clamp((luma(c) - 0.4)*1.25 + 0.42, 0.0, 1.0);
  vec2 e = 3.0/vec2(160.0, 90.0); float nx = texture(uSoft, u - vec2(e.x, 0)).r - texture(uSoft, u + vec2(e.x, 0)).r;
  float s = (u.x - uCtr.x)*uRes.x/uRes.y*3.2 + nx*0.9 + (vnoise(vec2(u.y*5.0, uT*0.35))*2.0 - 1.0)*0.55;
  float k = smoothstep(-0.45, 0.45, s); vec3 tint = mix(uB, uA, k), lav = mix(vec3(1.0, 0.78, 0.86), vec3(0.8, 0.82, 1.0), k);
  vec3 lit = tint*(0.16 + 1.25*l); lit = mix(lit, lav*(0.55 + 0.5*l), smoothstep(0.55, 1.0, l)*0.85);
  lit *= 0.25 + 0.85*smoothstep(0.0, 0.35, l);
  return mix(c, lit, uP[19]); }
void main(){
  if(uReady < 0.5){ fragColor = tx(vUv); return; }
  float asp = uRes.x/uRes.y; vec2 p = vUv*vec2(asp, 1.0); float m = smoothstep(0.35, 0.65, msk(vUv));
  float bs = max(uP[3]*uRes.y/1080.0, 4.0); vec2 px = vUv*uRes;
  float near = max(uEm[0].z*smoothstep(0.24, 0.05, length(p - uEm[0].xy)), uEm[1].z*smoothstep(0.24, 0.05, length(p - uEm[1].xy)))*uP[22];
  // ---- blocks: a grid of small cubes where some 2 x 2 groups join into a bigger one
  vec2 big = floor(px/(bs*2.0)); float s = hash(big + 3.7) < uP[4] ? bs*2.0 : bs;
  float row = floor(px.y/s); vec2 sh = vec2(0);
  if(near > 0.02){ vec2 c0 = floor(px/s); sh = (vec2(hash(c0 + 1.3), hash(c0 + 8.1)) - 0.5)*s*0.55*near; }
  vec2 cell = floor((px - sh*0.0)/s), cu = (cell + 0.5)*s/uRes, q = ((px - (cell + 0.5)*s) - sh)/(s*0.5*(1.0 - 0.28*near));
  float h = hash(cell + s), inside = step(0.45, msk(cu));
  // patches of blocks wander over the body; the head stays a face
  float patch_ = vnoise(cu*vec2(asp, 1.0)*4.5 + vec2(uT*0.13, -uT*0.3)) + (h - 0.5)*0.12;
  float on = step(patch_, mix(-0.1, 0.92, uP[2])); on = max(on, step(0.12 + h*0.5, near));
  float hd = length((cu - uHead)*vec2(asp*1.15, 1.0));
  if(uP[6] > 0.5 && near < 0.25) on *= step(0.115 + h*0.035, hd);
  on *= step(0.01, uP[2] + near);
  float gone = step(h, near*0.55);                                                     // some are already in the air
  vec3 who = body(vUv);
  float e = max(abs(q.x), abs(q.y)), pxl = 2.0/s, cov = m;
  if(on > 0.5){
    vec3 b = body(cu)*(0.85 + 0.3*hash(cell + 5.5)); b = mix(b, body(vUv), 0.25);
    float lim = 0.93, bw = 0.2;
    float face = step(e, lim - bw); vec2 aq = abs(q);
    float side = aq.x > aq.y ? (q.x < 0.0 ? 0.25 : -0.35) : (q.y > 0.0 ? 0.55 : -0.5);
    float rim = (1.0 - face)*step(e, lim);
    b *= 1.0 + side*rim*uP[5]; b += vec3(0.16)*max(side, 0.0)*rim*uP[5]*luma(b)*2.0;
    float ins = step(0.8, hash(cell + 9.2))*step(bs*1.0, s); b *= 1.0 - 0.38*ins*step(e, 0.42)*uP[5]*0.8; b += b*0.5*ins*smoothstep(pxl*1.5, 0.0, abs(e - 0.42))*uP[5];
    float edge = smoothstep(lim + pxl, lim - pxl*0.2, e);
    who = b*mix(0.12, 1.0, edge); cov = inside*(1.0 - gone)*(near > 0.05 ? edge : 1.0);
  }
  // ---- background, glow, cubes behind
  vec3 bg = texture(uPic, vUv).rgb*uP[23];
  vec3 deep1 = uA*vec3(0.12, 0.25, 0.85), deep2 = uB*vec3(0.62, 0.22, 0.3);
  if(uP[20] > 0.0) for(int i = 0; i < 2; i++){ float d = length(p - uEm[i].xy); bg += (i == 0 ? deep1 : deep2)*uEm[i].z*smoothstep(0.27, 0.0, d)*0.95*uP[20]; }
  vec4 g = texture(uGlow, vUv); vec3 halo = pow(max(g.rgb, 0.0), vec3(0.85))*vec3(0.95, 0.55, 1.0)*uP[21]*1.3; bg += halo;
  vec4 b = texture(uBack, vUv); bg = bg*(1.0 - b.a) + b.rgb;
  vec3 o = mix(bg, who + halo*0.35, cov);
  vec4 f = texture(uFront, vUv); o = o*(1.0 - f.a) + f.rgb;
  o = clamp(o + (hash(px + fract(uT)) - 0.5)/255.0, 0.0, 1.0);
  fragColor = vec4(o, max(max(cov, f.a), max(max(o.r, max(o.g, o.b)), uP[23]))); }`,
};
