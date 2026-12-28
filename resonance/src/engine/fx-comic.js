import { FX_PRELUDE } from './effects.js';
import { FBO, Program } from './gl.js';
import { Cutter, CUT_MODES } from './cutout.js';
// Comic Hits: the person becomes a three-tone comic print, and every beat a hit goes off at a hand or whatever moves:
// flying shards, a jagged slash, a ring or a burst of petals, with streaks, rays, printed dots and a short two-colour
// flash. The hit also lights the person: one colour from its side, the other from behind.
const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]) });

const HITS = 3, MAXV = 24000, TAU = Math.PI * 2;
// colours a shape can have: 0 white, 1 first colour, 2 second colour, 3 black, 4 dark first colour, 5 always white
const SHAPE_VS = `#version 300 es
in vec2 aPos; in vec2 aUv; out vec2 vC; uniform float uAsp;
void main(){ vC = aUv; gl_Position = vec4(aPos.x/uAsp*2.0 - 1.0, aPos.y*2.0 - 1.0, 0.0, 1.0); }`;
const SHAPE_FS = `#version 300 es
precision highp float; in vec2 vC; out vec4 fragColor; uniform vec3 uPal[6];
void main(){ fragColor = vec4(uPal[int(vC.x + 0.5)], vC.y); }`;
const BLUR = `uniform vec2 uDir; void main(){ vec4 s = vec4(0); float w = 0.0;
  for(int i = -7; i <= 7; i++){ float f = float(i), k = exp(-f*f/18.0); vec4 c = tx(vUv + uDir*f); s += vec4(c.rgb*c.a, c.a)*k; w += k; } fragColor = vec4(s.rgb/max(s.a, 1e-3), s.a/w); }`;

const rng = (seed) => { let s = Math.floor(seed * 4294967295) >>> 0; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const hsv = (h, s, v) => [5, 3, 1].map((n) => { const k = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); });

class ComicHits {
  constructor(gl) {
    this.gl = gl; this.cut = new Cutter(gl); this.hits = []; this.t = 0; this.since = 1e9; this.lastType = -1; this.ready = false;
    this.data = new Float32Array(MAXV * 4); this.n = 0;
    this.vao = gl.createVertexArray(); this.vbo = gl.createBuffer();
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo); gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
    gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null);
    // smooth edges: each layer has its own multisampled buffer (one shared by both lost the first layer on some drivers)
    this.ms = [0, 1].map(() => ({ fb: gl.createFramebuffer(), rb: gl.createRenderbuffer() }));
  }
  size(w, h) {
    const gl = this.gl;
    if (this.w === w && this.h === h) return;
    this.w = w; this.h = h;
    for (const [n, a, b] of [['back', w, h], ['front', w, h], ['g1', w >> 2, h >> 2], ['g2', w >> 2, h >> 2], ['m1', 160, 90], ['m2', 160, 90]]) if (this[n]) this[n].resize(a, b); else this[n] = new FBO(gl, a, b, 'rgba8');
    for (const m of this.ms) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, m.rb);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, Math.min(4, gl.getParameter(gl.MAX_SAMPLES)), gl.RGBA8, w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, m.fb); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, m.rb);
    }
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
  }
  // ---- shapes, in units of the picture height
  tri(ax, ay, bx, by, cx, cy, c, a = 1) { if (this.n + 3 > MAXV) return; const d = this.data; let i = this.n * 4; for (const [x, y] of [[ax, ay], [bx, by], [cx, cy]]) { d[i++] = x; d[i++] = y; d[i++] = c; d[i++] = a; } this.n += 3; }
  quad(a, b, c, d, col, al = 1) { this.tri(a[0], a[1], b[0], b[1], c[0], c[1], col, al); this.tri(a[0], a[1], c[0], c[1], d[0], d[1], col, al); }
  // a sliver pointing along an angle: from r0 to r1, widest at `at`
  sliver(x, y, an, r0, r1, w, c, a = 1, at = 0.3) {
    const s = Math.sin(an), k = Math.cos(an), m = r0 + (r1 - r0) * at;
    this.quad([x + k * r0, y + s * r0], [x + k * m - s * w, y + s * m + k * w], [x + k * r1, y + s * r1], [x + k * m + s * w, y + s * m - k * w], c, a);
  }
  line(x0, y0, x1, y1, w0, w1, c, a = 1) { const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l; this.quad([x0 + nx * w0, y0 + ny * w0], [x1 + nx * w1, y1 + ny * w1], [x1 - nx * w1, y1 - ny * w1], [x0 - nx * w0, y0 - ny * w0], c, a); }
  streaks(H, n, o) {
    const r = rng(H.seed), { x, y } = H, out = 1 - Math.exp(-5 * n * o.speed), dir = r() * TAU, N = Math.round(62 * o.amount);
    for (let i = 0; i < N; i++) {
      const an = i % 5 < 3 ? dir + (r() + r() - 1) * 1.25 : r() * TAU, far = (0.16 + r() * 0.85) * o.size, len = (0.08 + r() * 0.24) * o.size, w = (0.0025 + r() * 0.0075) * o.size, die = 0.45 + r() * 0.55, cr = r();
      if (n > die) continue;
      const q = 1 - n / die, r0 = far * out, c = n < 0.1 ? 0 : n > 0.5 + cr * 0.35 ? 1 : cr < 0.12 ? 0 : 2;
      this.sliver(x, y, an, r0, r0 + len * Math.min(1, n * 14) * (0.25 + 0.75 * q), w * Math.sqrt(q), c, 1, 0.7);
    }
    for (let i = 0; i < 26 * o.amount; i++) {      // confetti
      const an = r() * TAU, far = (0.1 + r() * 0.8) * o.size, s = (0.004 + r() * 0.014) * o.size * (1 - n), sp = r() * TAU + n * (r() - 0.5) * 14, c = Math.floor(r() * 3);
      const px = x + Math.cos(an) * far * out, py = y + Math.sin(an) * far * out - n * n * 0.12;
      this.tri(px + Math.cos(sp) * s * 1.7, py + Math.sin(sp) * s * 1.7, px + Math.cos(sp + 2.2) * s, py + Math.sin(sp + 2.2) * s, px + Math.cos(sp + 4) * s, py + Math.sin(sp + 4) * s, c);
    }
  }
  edges(H, n, o, asp) {     // long speed lines coming in from the edges of the picture
    if (n > 0.75 || o.edge <= 0) return;
    const r = rng(H.seed + 0.31), q = 1 - n / 0.75, N = Math.round(34 * o.edge), R = Math.hypot(asp, 1);
    for (let i = 0; i < N; i++) { const an = r() * TAU, r0 = (0.42 + r() * 0.5 + n * 1.1), w = (0.002 + r() * r() * 0.013) * (0.3 + 0.7 * q), c = r() < 0.12 && n > 0.2 ? 1 : 0; this.sliver(H.x, H.y, an, r0, R + 0.3, w, c, 0.25 + 0.75 * q, 1); }
  }
  rays(H, n, o) {
    if (o.rays <= 0) return;
    const r = rng(H.seed + 0.57), N = 19, a = Math.pow(1 - n, 1.3) * o.rays, gr = Math.min(1, n * 12);
    for (let i = 0; i < N; i++) { const an = (i + (r() - 0.5) * 0.7) / N * TAU, l = (0.26 + r() * 0.55) * o.size * gr; this.line(H.x, H.y, H.x + Math.cos(an) * l, H.y + Math.sin(an) * l, 0.0022, 0.0008, 5, a); }
  }
  shards(H, n, o, front) {
    const r = rng(H.seed + 0.11), S = 9, rad = [0.015, 0.075, 0.15, 0.25], out = 1 - Math.exp(-4.2 * n * o.speed), J = [];
    for (let k = 0; k < 4; k++) { J.push([]); for (let i = 0; i < S; i++) J[k].push([(i + (r() - 0.5) * 0.75 + k * 0.5) / S * TAU, rad[k] * (0.75 + r() * 0.5) * o.size]); }
    for (let k = 0; k < 3; k++) for (let i = 0; i < S; i++) {
      const j = (i + 1) % S, kind = r(), c0 = r(), spin = (r() - 0.5) * 5, push = (0.18 + r() * 0.45) * o.size, die = 0.55 + r() * 0.45, isF = r() < 0.16, cut = r();
      if (kind > o.amount * 0.85 || n > die || isF !== front) continue;
      const pt = ([a, q]) => [Math.cos(a) * q, Math.sin(a) * q], p = [pt(J[k][i]), pt(J[k + 1][i]), pt(J[k + 1][j]), pt(J[k][j])];
      const mx = (p[0][0] + p[1][0] + p[2][0] + p[3][0]) / 4, my = (p[0][1] + p[1][1] + p[2][1] + p[3][1]) / 4, ml = Math.hypot(mx, my) || 1;
      const ang = spin * out * 0.8, ca = Math.cos(ang), sa = Math.sin(ang), sc = 0.93 * Math.pow(1 - n / die, 0.45), sq = 1 - 0.55 * Math.abs(Math.sin(spin * n * 2.2)), ox = H.x + mx + mx / ml * push * out, oy = H.y + my + my / ml * push * out - n * n * 0.16;
      const T = p.map(([a, b]) => { const u = (a - mx) * sc, v = (b - my) * sc * sq; return [ox + u * ca - v * sa, oy + u * sa + v * ca]; }), c = c0 < 0.36 ? 0 : c0 < 0.66 ? 2 : 1;
      if (cut < 0.55) this.tri(...T[0], ...T[1], ...T[2], c); else this.quad(...T, c);
      if (cut > 0.8) this.tri(...T[1], ...T[2], (T[0][0] + T[2][0]) / 2, (T[0][1] + T[2][1]) / 2, c === 0 ? 2 : 0);
    }
  }
  slash(H, n, o) {
    const r = rng(H.seed + 0.23), a0 = r() * Math.PI, two = r() < 0.7, q = Math.pow(1 - n, 0.7), gr = 1 - Math.exp(-22 * n);
    for (let b = 0; b < (two ? 2 : 1); b++) {
      const an = a0 + b * (1.1 + r() * 0.8), L = (b ? 0.42 : 0.85) * o.size * (0.25 + 0.75 * gr), W = (b ? 0.03 : 0.052) * o.size * q, ca = Math.cos(an), sa = Math.sin(an), K = 11, e = [];
      for (let i = 0; i <= K; i++) { const u = i / K * 2 - 1; e.push([u, Math.pow(1 - Math.abs(u), 0.85) * (0.7 + (i % 2) * 0.55 + r() * 0.25), Math.pow(1 - Math.abs(u), 0.85) * (0.7 + ((i + 1) % 2) * 0.55 + r() * 0.25)]); }
      const at = (u, v) => [H.x + ca * u * L - sa * v, H.y + sa * u * L + ca * v];
      const open = Math.min(1, Math.max(0, (n - 0.1) * 5));
      for (const [ex, c, k] of [[0.017, 1, 1], [0.0095, 2, 1], [0, 0, 1], [0, 4, 0.62 * open]]) { if (k <= 0) continue; const x = ex * o.size * Math.sqrt(q);
        for (let i = 0; i < K; i++) { const [u0, t0, b0] = e[i], [u1, t1, b1] = e[i + 1], g = c === 4 ? 1 : 1 + ex * 2, z = (v, u) => v * W * k + (v > 0 ? x : 0) * (1 - u * u * 0.4); this.quad(at(u0 * g, z(t0, u0)), at(u1 * g, z(t1, u1)), at(u1 * g, -z(b1, u1)), at(u0 * g, -z(b0, u0)), c); } }
      if (open > 0) for (const s of [-1, 1]) { const A = at(-0.8, 0), B = at(0.8, 0); this.line(...A, ...B, 0.0008, 0.0008, 0, 0.5 * q); void s; }
      for (let i = 0; i < 6; i++) { const u = (r() * 1.5 - 0.75), v = (r() < 0.5 ? -1 : 1) * (0.05 + r() * 0.08 + n * 0.12) * o.size, l = 0.05 + r() * 0.14; this.line(...at(u, v), ...at(u + l, v), 0.0028 * q, 0.0028 * q, 0); }
    }
  }
  ring(H, n, o) {
    const r = rng(H.seed + 0.41), R = (0.05 + 0.27 * (1 - Math.exp(-6 * n * o.speed))) * o.size, K = 22, w = 0.0045 * (1 - n) + 0.0012;
    for (const [m, gap] of [[1, 0.2], [1.09, 0.72]]) { const pt = []; for (let i = 0; i < K; i++) { const a = i / K * TAU, q = R * m * (0.965 + r() * 0.07); pt.push([H.x + Math.cos(a) * q, H.y + Math.sin(a) * q]); }
      for (let i = 0; i < K; i++) { const g = r(); if (g < gap * (0.4 + n)) continue; this.line(...pt[i], ...pt[(i + 1) % K], w, w, 0); } }
    const N = 30, c = (0.02 + 0.13 * (1 - Math.exp(-7 * n))) * o.size;
    for (let i = 0; i < N; i++) { const a = (i + r() * 0.6) / N * TAU, l = (0.03 + r() * r() * 0.17) * o.size * (1 - n), die = 0.35 + r() * 0.6; if (n > die) continue; this.sliver(H.x, H.y, a, c - 0.004, c + l + 0.014, 0.0115 * o.size * (1 - n / die), 1, 1, 0.1); this.sliver(H.x, H.y, a, c, c + l, 0.008 * o.size * (1 - n / die), 5, 1, 0.1); }
  }
  petals(H, n, o) {
    const r = rng(H.seed + 0.73), N = 26, out = 1 - Math.exp(-6 * n * o.speed);
    for (let i = 0; i < N; i++) { const a = (i + (r() - 0.5) * 0.7) / N * TAU, die = 0.3 + r() * 0.6, l = (0.09 + r() * 0.13) * o.size, r0 = (0.03 + 0.15 * out * (0.8 + r() * 0.5)) * o.size, c = r() < 0.2 && n > 0.25 ? 2 : 0; if (n > die) continue; const q = 1 - n / die; this.sliver(H.x, H.y, a, r0, r0 + l * Math.min(1, n * 18) * (0.4 + 0.6 * q), 0.0155 * o.size * Math.sqrt(q), c, 1, 0.72); }
  }
  // where the next hit goes: hands and moving parts are far from the middle of the body, or were not there a moment ago
  place(mode, asp, last) {
    const c = this.cut;
    if (mode === 3) return [0.5 * asp, 0.5];
    if (mode === 1) return [c.ctr[0] * asp, c.ctr[1]];
    if (mode === 0) {
      let tot = 0; const w = [];
      for (let i = 0; i < 576; i++) { let v = 0; if (c.grid[i]) { const x = (i % 32 + 0.5) / 32, y = (Math.floor(i / 32) + 0.5) / 18, d = Math.hypot((x - c.ctr[0]) * asp, y - c.ctr[1]), up = y > c.ctr[1] - 0.05 ? 1 : 0.15; v = up * (d ** 4 * 60 + Math.max(0, 1 - c.slow[i]) * d * 5); if (last && Math.hypot(x * asp - last.x, y - last.y) < 0.25) v *= 0.15; } tot += v; w.push(v); }
      if (tot > 0) { let k = Math.random() * tot; for (let i = 0; i < 576; i++) { k -= w[i]; if (k <= 0) return [(i % 32 + 0.5) / 32 * asp, (Math.floor(i / 32) + 0.5) / 18]; } }
    }
    return [(0.15 + Math.random() * 0.7) * asp, 0.2 + Math.random() * 0.6];
  }
  run(R, src, uP, a, dt, col) {
    const gl = this.gl;
    this.size(R.sw, R.sh);
    if (!this.prog) this.prog = new Program(gl, SHAPE_VS, SHAPE_FS, 'comic shapes', true);
    const blur = R.getProgram('comic:blur', () => FX_PRELUDE + BLUR);
    if (!this.cut.run(R, src, uP, dt, Math.round(uP[0]), 10, false) || !this.prog.ready() || !blur) return this.ready = false;
    this.ready = true; this.t += dt; this.since += dt;
    const asp = R.sw / R.sh, life = uP[8];

    // 1. a new hit?
    const when = Math.round(uP[2]), kick = (a.kickN ?? 0) !== this.lastKick; this.lastKick = a.kickN ?? 0;
    const bt = Math.floor((a.clock ?? 0) * (when === 2 ? 2 : when === 3 ? 0.5 : 1)), beat = bt !== this.lastBeat; this.lastBeat = bt;
    const push = uP[4] > 0.5 && !this.was; this.was = uP[4] > 0.5;
    if (push || (this.since > 0.05 && (when === 0 ? kick : when < 4 ? beat : when === 4 ? this.since >= uP[3] : false))) {
      this.since = 0;
      let type = Math.round(uP[5]) - 1;
      if (type < 0) { do type = Math.floor(Math.random() * 4); while (type === this.lastType); }
      this.lastType = type;
      const [x, y] = this.place(Math.round(uP[6]), asp, this.hits[this.hits.length - 1]);
      this.hits.push({ x, y, type, t: this.t, seed: Math.random(), st: Math.floor(Math.random() * 6) });
      if (this.hits.length > HITS) this.hits.shift();
    }
    this.hits = this.hits.filter((h) => this.t - h.t < life);

    // 2. the shapes
    const o = { size: uP[7], amount: uP[9], speed: uP[10], rays: uP[11], edge: uP[12] };
    const c1 = hsv(uP[18], 0.9 * col[0], col[1]), c2 = hsv(uP[19], col[0], col[1]);
    const last = this.hits[this.hits.length - 1], fa = last ? (this.t - last.t) / Math.max(0.001, uP[14]) : 9;
    // flash: 0 none, 1 black with colour at the edges, 2 full colour, 3 light grey into colour; two pictures per hit
    let style = 0, swap = 0;
    if (fa < 1 && uP[13] > 0.01) { const k = fa < 0.5 ? 0 : 1; style = [[1, 2], [2, 1], [3, 2], [2, 2], [1, 3], [2, 3]][last.st][k]; swap = (last.st + k) % 2; }
    this.style = style; this.swap = swap;
    const ink = style >= 2 ? [0.0, 0.0, 0.0] : null, W = [1, 1, 1];
    const pal = new Float32Array([ink || W, style === 1 ? W : ink || c1, style === 1 ? W : ink || c2, [0, 0, 0], ink || c1.map((v) => v * 0.42), W].flat());
    const draw = (front, to) => {
      const ms = this.ms[front ? 1 : 0].fb; this.n = 0;
      for (const h of this.hits) {
        const n = Math.min(1, (this.t - h.t) / life);
        if (!front) { this.edges(h, n, o, asp); if (h.type === 0 || h.type === 3) this.rays(h, n, o); this.streaks(h, n, o); if (h.type === 1) this.slash(h, n, o); if (h.type === 2) this.ring(h, n, o); if (h.type === 3) this.petals(h, n, o); }
        if (h.type === 0) this.shards(h, n, o, front);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, ms); gl.viewport(0, 0, this.w, this.h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      if (this.n) {
        this.prog.use().f1('uAsp', asp).v3('uPal', pal);
        gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data.subarray(0, this.n * 4));
        gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);   // result: colour × alpha
        gl.drawArrays(gl.TRIANGLES, 0, this.n);
        gl.disable(gl.BLEND); gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null);
      }
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, ms); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to.fb);
      gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, this.w, this.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    };
    draw(false, this.back); draw(true, this.front);

    // 3. glow of the shapes; a soft copy of the person's outline tells which way the body faces
    const bl = (from, to, x, y) => { to.bind(); blur.use().tex('uTex', 0, from).f2('uDir', x / to.w, y / to.h); R.quad.draw(); };
    bl(this.back.tex, this.g2, 1, 0); bl(this.g2.tex, this.g1, 0, 1);
    bl(this.cut.mask.tex, this.m2, 0.75, 0); bl(this.m2.tex, this.m1, 0, 0.75);
    return true;
  }
  bind(p) {
    const c = this.cut, ok = this.ready, h = new Float32Array(HITS * 4);
    if (ok) this.hits.forEach((s, i) => { h[i * 4] = s.x; h[i * 4 + 1] = s.y; h[i * 4 + 2] = this.t - s.t; h[i * 4 + 3] = s.seed; });
    p.f1('uReady', ok ? 1 : 0).i1('uHits', ok ? this.hits.length : 0).f1('uStyle', this.style || 0).f1('uSwap', this.swap || 0).f2('uCtr', c.ctr[0], c.ctr[1]);
    const l = p.u('uHit'); if (l) this.gl.uniform4fv(l, h);
    for (const [n, u, t] of [['uPic', 4, c.pic], ['uMask', 5, c.mask?.tex], ['uBack', 6, this.back?.tex], ['uFront', 7, this.front?.tex], ['uGlow', 13, this.g1?.tex], ['uSoft', 14, this.m1?.tex]]) p.tex(n, u, ok ? t : c.ai);
  }
  resize() {}
  dispose() {
    const gl = this.gl;
    for (const n of ['cut', 'back', 'front', 'g1', 'g2', 'm1', 'm2', 'prog']) this[n]?.dispose();
    gl.deleteVertexArray(this.vao); gl.deleteBuffer(this.vbo); for (const m of this.ms) { gl.deleteFramebuffer(m.fb); gl.deleteRenderbuffer(m.rb); }
  }
}

export const COMIC_HITS = {
  id: 'comichits', name: 'Comic Hits (person + impacts)', vcol: true, stage: (gl) => new ComicHits(gl),
  params: [
    OPT('cut', 'Cut out', CUT_MODES), P('cutThr', 'Cut-out edge', 0.05, 0.95, 0.5),
    OPT('when', 'Hit', ['On every kick', 'Every beat', 'Twice per beat', 'Every 2 beats', 'Every few moments', 'Only with the button'], 1), P('gap', 'Time between hits (s)', 0.1, 5, 0.8), P('hit', 'Hit now', 0, 1, 0, { push: true, int: true }),
    OPT('type', 'Kind of hit', ['Mixed', 'Shards', 'Slash', 'Ring', 'Petals']), OPT('where', 'Where', ['Hands and moving parts', 'Middle of the body', 'Anywhere', 'Middle of the picture']),
    P('size', 'Hit size', 0.2, 3, 1), P('life', 'Hit lasts (s)', 0.2, 4, 0.9), P('amount', 'Pieces', 0, 2, 1), P('speed', 'Fly speed', 0.2, 3, 1), P('rays', 'Rays', 0, 1, 0.8), P('edge', 'Speed lines from the edges', 0, 2, 0.8),
    P('flash', 'Colour flash on the hit', 0, 1, 0.9), P('flashT', 'Flash length (s)', 0.03, 0.6, 0.13),
    P('dots', 'Printed dots size (px)', 3, 40, 11), P('halo', 'Dotted glow around the hit', 0, 2, 1), P('glow', 'Glow', 0, 3, 0.8),
    P('hue1', 'First hue', 0, 1, 0.99), P('hue2', 'Second hue', 0, 1, 0.535),
    OPT('look', 'Person', ['Comic print', 'Original colours', 'Black silhouette', 'Hidden (hits only)']), P('contrast', 'Person contrast', 0, 2, 1), P('light', 'Hits light the person', 0, 1, 0.8),
    P('back', 'Original background', 0, 1, 0),
  ],
  frag: `uniform sampler2D uPic, uMask, uBack, uFront, uGlow, uSoft; uniform float uReady, uStyle, uSwap; uniform int uHits; uniform vec4 uHit[${HITS}]; uniform vec2 uCtr;
// printed dots on a turned grid: 1 where there is ink for a tone 0..1
float dots(float s, float tone){ vec2 p = rot(0.785)*(vUv*uRes)/s; float d = length(fract(p) - 0.5); float r = sqrt(clamp(tone, 0.0, 1.0))*0.74; float aa = 0.9/s; return tone <= 0.003 ? 0.0 : smoothstep(r + aa, r - aa, d); }
void main(){
  if(uReady < 0.5){ fragColor = tx(vUv); return; }
  float asp = uRes.x/uRes.y, ds = max(uP[15]*uRes.y/1080.0, 2.0); vec2 p = vUv*vec2(asp, 1.0);
  vec3 c1 = hsv2rgb(vec3(uP[18], 0.9*uCol.x, uCol.y)), c2 = hsv2rgb(vec3(uP[19], uCol.x, uCol.y));
  vec4 pic = texture(uPic, vUv); float m = smoothstep(0.35, 0.65, texture(uMask, vUv).r);
  // ---- background
  vec3 bg = pic.rgb*uP[23]; float halo = 0.0, lit = 0.0; vec2 lp = vec2(0);
  for(int i = 0; i < uHits; i++){ vec4 h = uHit[i]; float n = h.z/uP[8], q = 1.0 - n; float d = length(p - h.xy)/uP[7];
    halo = max(halo, smoothstep(0.5, 0.02, d)*q); lit = max(lit, q); lp = h.xy; }
  halo *= uP[16]; bg += c1*(dots(ds, halo*0.75)*0.42 + halo*0.2);
  int st = int(uStyle + 0.5); vec3 A = uSwap > 0.5 ? c2 : c1, B = uSwap > 0.5 ? c1 : c2;
  if(st > 0){ float d = length((p - lp)*vec2(0.85, 1.0)); vec3 f;
    if(st == 1) f = A*dots(ds*1.35, smoothstep(0.3, 1.15, d));
    else if(st == 2) f = mix(A*0.86, vec3(0), dots(ds*1.2, smoothstep(0.42, 1.3, d)*0.9));
    else f = mix(vec3(0.78), A*0.88, dots(ds*1.35, smoothstep(0.25, 1.2, d)*1.15));
    bg = mix(bg, f, uP[13]); }
  vec4 g = texture(uGlow, vUv); bg += st > 1 ? vec3(0) : g.rgb*g.a*uP[17]*0.75;
  vec4 s = texture(uBack, vUv); bg = bg*(1.0 - s.a) + s.rgb;
  // ---- person: black, printed grey, white
  float l = luma(pic.rgb); l = clamp((l - 0.42)*(0.8 + uP[21]*0.9) + 0.45, 0.0, 1.0);
  int look = int(uP[20] + 0.5); vec3 who; float ink = smoothstep(0.24, 0.28, l), hi = smoothstep(0.52, 0.56, l);
  float grey = max(hi, dots(ds*0.55, smoothstep(0.1, 0.52, l)*0.8)*step(0.1, l));
  if(look == 0){
    vec3 paper = mix(vec3(0.6, 0.6, 0.86), vec3(1.0), hi);
    // light: the side of the body towards the hit takes the second colour, the far side the first one, with a printed edge
    vec2 e = 3.0/vec2(160.0, 90.0); vec2 nrm = -vec2(texture(uSoft, vUv + vec2(e.x, 0)).r - texture(uSoft, vUv - vec2(e.x, 0)).r, texture(uSoft, vUv + vec2(0, e.y)).r - texture(uSoft, vUv - vec2(0, e.y)).r);
    vec2 dir = normalize(lp - uCtr*vec2(asp, 1.0) + vec2(1e-3, 2e-3));
    float side = dot(nrm, dir)*2.4 + dot(p - uCtr*vec2(asp, 1.0), dir)*0.9 + (l - 0.5)*0.25;
    float th = mix(0.95, 0.14, sqrt(lit)*uP[22]), da = dots(ds*0.55, clamp((side - th)*5.0 + 0.3, 0.0, 1.0)), db = dots(ds*0.55, clamp((-side - th)*5.0 + 0.3, 0.0, 1.0));
    float mid = 1.0 - smoothstep(0.86, 0.9, l)*0.8;
    if(uHits > 0 && uP[22] > 0.01){ paper = mix(paper, B, da*mid); paper = mix(paper, A, db*mid); if(side > th || -side > th) grey = max(grey, ink*0.9); }
    if(st > 0){ vec3 k = st == 2 ? B : side > 0.0 ? B : A; vec3 f = mix(k, vec3(1), smoothstep(0.62, 0.66, l)); paper = mix(paper, f, uP[13]); grey = mix(grey, ink, uP[13]); }
    who = paper*grey + vec3(0.004, 0.004, 0.012)*(1.0 - grey);
  } else if(look == 1) who = clamp((pic.rgb - 0.45)*(0.6 + 0.4*uP[21]) + 0.45, 0.0, 1.0);
  else who = vec3(0);
  float show = look == 3 ? 0.0 : m;
  vec3 o = mix(bg, who, show);
  vec4 fr = texture(uFront, vUv); o = o*(1.0 - fr.a) + fr.rgb;
  o = clamp(o, 0.0, 1.0);
  fragColor = vec4(o, max(max(show, fr.a), max(max(o.r, max(o.g, o.b)), max(uP[23], st > 0 ? uP[13] : 0.0)))); }`,
};
