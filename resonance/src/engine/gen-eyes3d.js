// Eye Field (from the giant eyeballs video): the user's realistic eyeball model (its own iris and veined sclera
// textures) as a field of floating eyes that look around, jump on the beat, gather every N beats - and never pass
// through each other: they push apart, and when two touch their irises can change colour.
// Replaces the earlier ray-traced 2D version (same id, same main parameters).
import { Program, FULLSCREEN_VS, FBO } from './gl.js';

const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0, extra = {}) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]), ...extra });

let ASSET = null;
function loadEye() {
  const url = (f) => new URL('../assets/models/' + f, import.meta.url);
  return ASSET ||= fetch(url('eye.bin')).then((r) => r.arrayBuffer()).then(async (buf) => {
    const hl = new DataView(buf).getUint32(0, true);
    const hdr = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
    let o = 4 + hl;
    const meshes = [];
    for (const m of hdr.meshes) {
      const pos = new Float32Array(buf, o, m.v * 3); o += m.v * 12;
      const nor = new Float32Array(buf, o, m.v * 3); o += m.v * 12;
      const uv = new Float32Array(buf, o, m.v * 2); o += m.v * 8;
      const idx = new Uint32Array(buf, o, m.i); o += m.i * 4;
      const img = await fetch(url(m.tex)).then((r) => r.blob()).then((b) => createImageBitmap(b));
      meshes.push({ ...m, pos, nor, uv, idx, img });
    }
    return meshes;
  });
}

const VS = `#version 300 es
layout(location = 0) in vec3 aP; layout(location = 1) in vec3 aN; layout(location = 2) in vec2 aT;
uniform mat4 uProj; uniform vec3 uC, uFwd; uniform float uR;
out vec3 vN, vW, vL; out vec2 vT;
void main(){
  vL = aP;
  vec3 z = normalize(uFwd), up = abs(z.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 x = normalize(cross(up, z)), y = cross(z, x);
  mat3 R = mat3(x, y, z);
  vec3 w = uC + R*aP*uR;
  vN = R*aN; vW = w; vT = aT;
  gl_Position = uProj*vec4(w, 1.0);
}`;
const FS = `#version 300 es
precision highp float;
in vec3 vN, vW, vL; in vec2 vT; out vec4 o;
uniform sampler2D uTex; uniform float uIris, uVeins, uTintAmt, uPupil, uIrisR; uniform vec3 uTint; uniform vec2 uIrisC; uniform vec3 uSky; uniform float uCornea;
void main(){
  vec2 t = vT;
  if(uIris > 0.5){
    // pupil: pull the texture toward the pupil centre (a bigger dark pupil), by the bass
    vec2 d = t - uIrisC; float r = length(d)/uIrisR;
    if(r < 1.0) t = uIrisC + d/max(r, 1e-4)*pow(r, max(1.0 + uPupil, 0.6))*uIrisR;
  }
  vec4 c = texture(uTex, t);
  if(uIris < 0.5){
    if(c.a < 0.04) discard;
    // the clear cornea in front of the iris (its texture is a white disc): see-through
    if(vL.z > 0.0 && length(vL.xy) < uCornea) discard;
    // the inside of the ball (seen through the pupil) is dark
    if(gl_FrontFacing){ o = vec4(0.02, 0.015, 0.015, 1.0); return; }
    // veins: less = whiter sclera
    float l = dot(c.rgb, vec3(0.3, 0.55, 0.15));
    c.rgb = mix(vec3(0.93, 0.9, 0.88)*(0.75 + 0.25*l), c.rgb, uVeins);
  } else {
    float l = dot(c.rgb, vec3(0.3, 0.55, 0.15));
    c.rgb = mix(c.rgb, uTint*l*2.6, uTintAmt)*1.35;
  }
  vec3 n = normalize(vN), v = normalize(-vW);
  vec3 L = normalize(vec3(-0.4, 0.7, -0.6));
  float dif = 0.45 + 0.55*max(dot(n, L), 0.0);
  float rim = uIris > 0.5 ? 0.0 : pow(1.0 - max(dot(n, v), 0.0), 3.0);
  vec3 col = c.rgb*dif*1.1 + uSky*rim*0.35;
  // wet cornea highlight
  vec3 hdir = normalize(L + v);
  col += vec3(1.0)*pow(max(dot(n, hdir), 0.0), 80.0)*(uIris > 0.5 ? 0.5 : 0.9);
  float a = uIris > 0.5 ? 1.0 : c.a;
  o = vec4(col*a, a);
}`;
const COMP = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uEyes; uniform vec2 uRes; uniform float uTime, uBg, uSkyB, uGrain; uniform vec3 uBgCol;
float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
void main(){
  vec4 e = texture(uEyes, vUv);
  int bg = int(uBg + 0.5);
  vec3 b = bg == 0 ? mix(vec3(0.70, 0.74, 0.79), vec3(0.83, 0.86, 0.89), vUv.y)*uSkyB : bg == 1 ? uBgCol : vec3(0.0);
  float ba = bg == 3 ? 0.0 : 1.0;
  vec3 col = e.rgb + b*ba*(1.0 - e.a);
  float a = max(e.a, ba);
  col += (h21(vUv*uRes + fract(uTime*7.0)*100.0) - 0.5)*uGrain*0.12*a;
  o = vec4(clamp(col, 0.0, 1.0), a);
}`;

const hs = (x) => { const v = Math.sin(x * 12.9898) * 43758.5453; return v - Math.floor(v); };
const hsv0 = (h, s, v) => { const k = (n) => { const x = Math.abs(((h * 6 + n) % 6 + 6) % 6 - 3) - 1; return Math.min(1, Math.max(0, x)); }; return [0, 4, 2].map((n) => v * (1 - s + s * k(n))); };
const NATURAL = [[0.30, 0.38, 0.20], [0.62, 0.38, 0.10], [0.20, 0.32, 0.50], [0.32, 0.42, 0.36], [0.35, 0.25, 0.15]];

class EyeField {
  constructor(gl) {
    this.gl = gl; this.t = 0; this.ready = false; this.error = null;
    this.prog = new Program(gl, VS, FS, 'eyes3d');
    this.comp = new Program(gl, FULLSCREEN_VS, COMP, 'eyes3d-comp');
    this.fb = null; this.depth = null; this.eyes = []; this.kn = -1; this.jump = 0;
    loadEye().then((m) => this._upload(m)).catch((e) => { this.error = 'eye model: ' + e.message; });
  }
  _upload(meshes) {
    const gl = this.gl;
    this.meshes = meshes.map((m) => {
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      const bufs = [];
      const attr = (loc, data, n) => { const b = gl.createBuffer(); bufs.push(b); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 0, 0); };
      attr(0, m.pos, 3); attr(1, m.nor, 3); attr(2, m.uv, 2);
      const ib = gl.createBuffer(); bufs.push(ib); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, m.img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      // iris centre / radius in texture space (the iris mesh covers a disc of the texture)
      // the front-most vertex sits on the pupil centre; the coloured iris is ~60 % of the mesh disc
      const n = m.v; let fi = 0; for (let i = 1; i < n; i++) if (m.pos[i * 3 + 2] > m.pos[fi * 3 + 2]) fi = i;
      const cu = m.uv[fi * 2], cv = m.uv[fi * 2 + 1];
      let r = 0; for (let i = 0; i < n; i++) r = Math.max(r, Math.hypot(m.uv[i * 2] - cu, m.uv[i * 2 + 1] - cv)); r *= 0.62;
      if (!m.blend) { let rmax = 0; for (let i = 0; i < n; i++) rmax = Math.max(rmax, Math.hypot(m.pos[i * 3], m.pos[i * 3 + 1])); this.cornea = rmax * 0.52; }
      return { vao, bufs, tex, count: m.i, blend: m.blend, ic: [cu, cv], ir: r };
    });
    this.ready = true;
  }
  _targets(w, h) {
    const gl = this.gl;
    if (!this.fb) this.fb = new FBO(gl, w, h);
    if (this.fb.w !== w || this.fb.h !== h || !this.depth) {
      this.fb.resize(w, h);
      if (this.depth) gl.deleteRenderbuffer(this.depth);
      this.depth = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, this.depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb.fb);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depth);
    }
  }
  // where eye i wants to be (drifting toward the camera, or gathered in a clump)
  _home(i, t, prm, g) {
    const L = 16, sp = prm.speed ?? 0.15;
    const z = 1.8 + (((hs(i * 7.3) * L - t * sp * 2) % L) + L) % L;
    const c = [(hs(i * 3.1) - 0.5) * 10 + Math.sin(t * 0.3 + i) * 0.3, (hs(i * 5.7) - 0.5) * 6.5 + Math.cos(t * 0.25 + i * 1.7) * 0.3, z];
    const q = [(hs(i * 13.7) - 0.5) * 3.2 + Math.sin(t * 0.5 + i) * 0.15, (hs(i * 17.3) - 0.5) * 2.0 + Math.cos(t * 0.4 + i) * 0.15, 4.5 + hs(i * 19.1) * 3];
    return c.map((v, k) => v + (q[k] - v) * g);
  }
  step(prm, a, dt, time, quad, target, hsv = hsv0) {
    const gl = this.gl;
    if (this.error) throw new Error(this.error);
    const W = target.w, H = target.h;
    this.t += dt;
    const t = this.t;
    const N = Math.max(1, Math.round(prm.count ?? 22));
    const beats = a.clock || t * 2;
    const GN = Math.max(1, prm.gatherN ?? 8), cyc = Math.floor(beats / GN), ph = beats / GN - cyc;
    const sm = (e0, e1, x) => { const u = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return u * u * (3 - 2 * u); };
    const g = (prm.gather ?? 0.6) * sm(0, 0.35, ph) * sm(1, 0.65, ph);
    // eyes: follow their home position, then push apart so they never overlap
    const E = this.eyes;
    while (E.length < N) { const i = E.length; E.push({ p: this._home(i, t, prm, g), touch: 0, col: null }); }
    E.length = N;
    const size = prm.size ?? 1, gap = (prm.gap ?? 0.15) * size;
    for (let i = 0; i < N; i++) {
      const e = E[i], hpos = this._home(i, t, prm, g), k = 1 - Math.exp(-dt * 3);
      if (Math.abs(hpos[2] - e.p[2]) > 8) e.p = hpos;   // wrapped around: jump, do not fly through the field
      for (let c = 0; c < 3; c++) e.p[c] += (hpos[c] - e.p[c]) * k;
      e.r = (0.5 + hs(i * 11.1)) * size;
      e.near = 0;
    }
    for (let it = 0; it < 6; it++) {
      for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {
        const A = E[i], B = E[j], d = [B.p[0] - A.p[0], B.p[1] - A.p[1], B.p[2] - A.p[2]], L = Math.hypot(...d) || 1e-4, min = A.r + B.r + gap;
        if (L < min + gap) { A.near = Math.max(A.near, 1 - (L - min) / gap); B.near = Math.max(B.near, 1 - (L - min) / gap); }
        if (L < min) { const push = (min - L) / 2 / L; for (let c = 0; c < 3; c++) { A.p[c] -= d[c] * push; B.p[c] += d[c] * push; } }
      }
    }
    // colours
    const cm = Math.round(prm.ccMode ?? 1), vivid = (prm.ccPal ?? 0) >= 0.5, im = Math.round(prm.irisMode ?? 0);
    const pick = (seed) => vivid ? hsv(hs(seed), 0.85, 0.8) : NATURAL[Math.floor(hs(seed) * NATURAL.length)];
    const ev = cm === 2 ? cyc * 2 + (ph > 0.5 ? 1 : 0) : cm === 3 ? Math.floor(beats) : 0;
    if ((a.kickN || 0) !== this.kn) { this.kn = a.kickN || 0; this.jump++; }
    // camera / projection: the camera at the origin looking down +z
    const f = 1 / Math.tan(0.5 * 2 * Math.atan(0.55)), asp = W / H, n0 = 0.1, f0 = 60;
    const proj = [f / asp, 0, 0, 0, 0, f, 0, 0, 0, 0, (f0 + n0) / (f0 - n0), 1, 0, 0, -2 * f0 * n0 / (f0 - n0), 0];
    this._targets(W, H);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb.fb); gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (this.ready) {
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const pr = this.prog.use();
      gl.uniformMatrix4fv(pr.u('uProj'), false, proj);
      const sky = [0.8, 0.83, 0.87].map((v) => v * (prm.sky ?? 1));
      pr.f3('uSky', ...sky).f1('uCornea', this.cornea || 0.85).f1('uVeins', prm.veins ?? 0.6).i1('uTex', 0);
      const order = E.map((e, i) => i).sort((x, y) => E[y].p[2] - E[x].p[2]);   // far to near (the sclera is see-through round the iris)
      const pupil = 0.3 * (prm.pupil ?? 0.5) * (a.bass ?? 0) - 0.15 + 0.05 * Math.sin(t * 0.7);
      for (const i of order) {
        const e = E[i];
        let w = [Math.sin(t * 0.4 * (0.5 + hs(i)) + i * 1.7) * 0.7 * (prm.look ?? 0.6), Math.cos(t * 0.33 + i * 2.2) * 0.7 * (prm.look ?? 0.6)];
        const j = this.jump;
        w = [w[0] + (hs(i + j * 3.1) - 0.5) * 1.6 * (prm.jerk ?? 0.5), w[1] + (hs(i * 2 + j * 1.7) - 0.5) * 1.6 * (prm.jerk ?? 0.5)];
        e.look = e.look ? e.look.map((v, k) => v + (w[k] - v) * (1 - Math.exp(-dt * 14))) : w;
        const fwd = [e.look[0] - e.p[0] * 0.08, e.look[1] - e.p[1] * 0.08, -1];
        // iris colour
        let base = im === 1 ? hsv(prm.irisHue ?? 0.55, prm.irisSat ?? 0.7, 0.75) : im === 2 ? pick(i * 9.3 + 0.5) : null;
        let alt = null;
        if (cm === 1) { e.touch += ((e.near > 0.2 ? 1 : 0) - e.touch) * (1 - Math.exp(-dt * 5)); if (e.touch > 0.02) alt = pick(i * 3.3 + 5); }
        else if (cm >= 2 && (cm === 3 || ev > 0)) alt = pick(i * 7.7 + ev * 13.1);
        let tint = base || [0, 0, 0], amt = base ? 1 : 0;
        if (alt) { const tt = cm === 1 ? e.touch : 1; tint = base ? tint.map((v, k) => v + (alt[k] - v) * tt) : alt; amt = base ? 1 : tt; }
        pr.f3('uC', ...e.p).f3('uFwd', ...fwd).f1('uR', e.r).f3('uTint', ...tint).f1('uTintAmt', amt);
        for (const m of this.meshes) {
          pr.f1('uIris', m.blend ? 0 : 1).f2('uIrisC', ...m.ic).f1('uIrisR', m.ir).f1('uPupil', m.blend ? 0 : pupil);
          gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, m.tex);
          gl.bindVertexArray(m.vao); gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_INT, 0);
        }
      }
      gl.bindVertexArray(null); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    }
    target.bind();
    const bgc = hsv(prm.bgHue ?? 0.6, prm.bgSat ?? 0.3, prm.bgBright ?? 0.3);
    this.comp.use().tex('uEyes', 0, this.fb.tex).f2('uRes', W, H).f1('uTime', t).f1('uBg', Math.round(prm.bg ?? 0))
      .f1('uSkyB', prm.sky ?? 1).f1('uGrain', prm.grain ?? 0.35).f3('uBgCol', ...bgc);
    quad.draw();
  }
  dispose() {
    const gl = this.gl;
    this.prog.dispose(); this.comp.dispose(); this.fb?.dispose();
    if (this.depth) gl.deleteRenderbuffer(this.depth);
    for (const m of this.meshes || []) { gl.deleteVertexArray(m.vao); m.bufs.forEach((b) => gl.deleteBuffer(b)); gl.deleteTexture(m.tex); }
  }
}

export const EYES3D_GENERATOR = {
  id: 'v_eyes', name: 'Eye Field (realistic 3D eyeballs)', particles: true,
  create: (gl) => new EyeField(gl),
  params: [
    P('count', 'Eyes', 1, 28, 22, { int: true }), P('speed', 'Drift', 0, 1, 0.15), P('size', 'Size', 0.3, 2, 1),
    P('look', 'Look around', 0, 1, 0.6), P('veins', 'Veins', 0, 1, 0.6), P('sky', 'Sky brightness', 0, 1.5, 1),
    P('jerk', 'Look jump on beat', 0, 1, 0.5), P('grain', 'Film grain', 0, 1, 0.35), P('pupil', 'Pupil by bass', 0, 1, 0.5),
    OPT('ccMode', 'Iris colour change', ['Off', 'When eyes touch', 'With each gathering', 'Every beat'], 1),
    P('gather', 'Gather together', 0, 1, 0.6), P('gatherN', 'Gather every N beats', 1, 32, 8, { int: true }),
    OPT('ccPal', 'New colours', ['Natural eyes', 'Vivid (any hue)'], 0),
    OPT('irisMode', 'Iris colour', ['Natural (model texture)', 'One colour (below)', 'Random per eye'], 0),
    P('irisHue', 'Iris hue', 0, 1, 0.55), P('irisSat', 'Iris saturation', 0, 1, 0.7),
    OPT('bg', 'Background', ['Sky (grey-blue)', 'Colour (below)', 'Black', 'Transparent'], 0),
    P('bgHue', 'Background hue', 0, 1, 0.6), P('bgSat', 'Background saturation', 0, 1, 0.3), P('bgBright', 'Background brightness', 0, 1, 0.3),
    P('gap', 'Space between eyes', 0, 1, 0.15),
  ],
};
