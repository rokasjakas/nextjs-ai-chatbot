// Chrome Totem (v54, "Fluid Symmetry"): a 3D model as polished chrome reflecting a red / cyan studio, mirrored into
// a symmetric totem - left / right mirror, four-way, or stacked mirrored copies. Default model: the seated thinker
// in chrome; any model of the library works. The reflections slide with the music, the kick flashes the chrome.
import { Program, FULLSCREEN_VS, FBO } from './gl.js';
import { loadModel, MODEL_NAMES, modelIndex } from './models3d.js';

const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0, extra = {}) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]), ...extra });

const VS = `#version 300 es
layout(location = 0) in vec3 aP; layout(location = 1) in vec3 aN;
uniform mat4 uM, uVP; out vec3 vN, vW;
void main(){ vec4 w = uM*vec4(aP, 1.0); vW = w.xyz; vN = mat3(uM)*aN; gl_Position = uVP*w; }`;
const FS = `#version 300 es
precision highp float;
in vec3 vN, vW; out vec4 o;
uniform vec3 uCam, uA, uB; uniform float uTime, uShift, uFlash, uBands, uSpec;
vec3 env(vec3 r){
  // a studio of coloured light panels: red below / cyan above, moving bands, white strip lights
  float a = atan(r.z, r.x);
  float band = sin(r.y*uBands + uShift*2.0 + sin(a*2.0 + uTime*0.3)*0.8);
  vec3 c = mix(uA, uB, smoothstep(-0.35, 0.35, band));
  c *= 0.25 + 0.9*pow(abs(band), 0.6);
  float strip = smoothstep(0.985, 1.0, sin(a*3.0 + uShift)*0.5 + 0.5) + smoothstep(0.93, 1.0, r.y);
  c += vec3(1.0)*strip*uSpec;
  return c;
}
void main(){
  vec3 n = normalize(vN); vec3 v = normalize(uCam - vW);
  if(dot(n, v) < 0.0) n = -n;
  vec3 r = reflect(-v, n);
  float fr = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  vec3 c = env(r)*(0.7 + 0.6*fr) + uB*fr*0.6;
  c += vec3(1.0)*uFlash*(0.3 + fr);
  o = vec4(c, 1.0);
}`;
// symmetry: mirror / four-way / totem stack
const SYM_FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uObj; uniform float uMode, uStack, uGap, uBright, uGlow; uniform vec2 uRes;
vec4 at(vec2 uv){ return (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) ? vec4(0.0) : texture(uObj, uv); }
vec2 sym(vec2 uv){
  int m = int(uMode + 0.5);
  if(m >= 1) uv.x = 0.5 - abs(uv.x - 0.5);                       // left half mirrored to the right
  if(m == 2) uv.y = 0.5 + abs(uv.y - 0.5);                       // four-way: top mirrored down
  if(m == 3){                                                    // stacked copies, every other one upside down
    float k = uStack, y = uv.y*k, id = floor(y), f = fract(y);
    if(mod(id, 2.0) > 0.5) f = 1.0 - f;
    uv.y = mix(0.5 - 0.5/k, 0.5 + 0.5/k, f)*(1.0 + uGap) - uGap*0.5;
  }
  return uv;
}
void main(){
  vec2 uv = sym(vUv);
  vec4 c = at(uv);
  // soft glow around the chrome
  vec2 px = 1.0/uRes; vec3 g = vec3(0.0);
  for(int i = 0; i < 12; i++){ float a = float(i)*0.5236; g += at(sym(vUv + vec2(cos(a), sin(a))*px*9.0)).rgb + at(sym(vUv + vec2(cos(a), sin(a))*px*20.0)).rgb*0.6; }
  g /= 19.2;
  o = vec4((c.rgb + g*uGlow*0.6)*uBright, 1.0);
}`;

function persp(fov, asp, n, f) { const t = 1 / Math.tan(fov / 2); return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]; }
function mul(a, b) { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; }
function rotY(t) { const c = Math.cos(t), s = Math.sin(t); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; }
function rotX(t) { const c = Math.cos(t), s = Math.sin(t); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; }
function trans(x, y, z, k = 1) { return [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, x, y, z, 1]; }
const hsv0 = (h, s, v) => { const k = [5, 3, 1].map((n) => { const q = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(q, 4 - q, 1)); }); return k; };
const CHROME = modelIndex('chrome');

class ChromeTotem {
  constructor(gl) {
    this.gl = gl; this.t = 0; this.shift = 0; this.model = -1; this.error = null;
    this.prog = new Program(gl, VS, FS, 'chrome');
    this.sym = new Program(gl, FULLSCREEN_VS, SYM_FS, 'chrome-sym');
  }
  _load(i) {
    if (i === this.model) return;
    this.model = i; this.ready = false;
    loadModel(i).then((m) => {
      if (this.model !== i) return;
      const gl = this.gl;
      if (!this.vao) { this.vao = gl.createVertexArray(); this.bp = gl.createBuffer(); this.bn = gl.createBuffer(); this.bi = gl.createBuffer(); }
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bp); gl.bufferData(gl.ARRAY_BUFFER, m.V, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bn); gl.bufferData(gl.ARRAY_BUFFER, m.N, gl.STATIC_DRAW); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.bi); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.F, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      this.count = m.F.length; this.ready = true;
    }).catch((e) => { this.error = 'model: ' + e.message; });
  }
  step(prm, a, dt, time, quad, target, hsv = hsv0) {
    const gl = this.gl, w = target.w, h = target.h;
    if (this.error) throw new Error(this.error);
    this._load(Math.round(prm.model ?? CHROME));
    const sp = prm.speed ?? 1, react = prm.react ?? 1;
    this.t += dt * sp;
    this.shift += dt * sp * (0.4 + (a.bass || 0) * 2.5 * react) * (prm.flow ?? 1);
    if (!this.fb) this.fb = new FBO(gl, w, h); else this.fb.resize(w, h);
    if (!this.db || this.dbW !== w || this.dbH !== h) {
      if (this.db) gl.deleteRenderbuffer(this.db);
      this.db = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, this.db); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); this.dbW = w; this.dbH = h;
    }
    this.fb.bind();
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.db);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const mode = Math.round(prm.sym ?? 3);
    if (this.ready) {
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.disable(gl.CULL_FACE);
      // the model sits just left of the centre line so its mirror image meets it
      const off = mode >= 1 ? -(prm.offset ?? 0.35) : 0;
      const spin = this.t * (prm.turn ?? 0.25) + (prm.angle ?? 0) * Math.PI / 180;
      const M = mul(trans(off, prm.y ?? 0, 0, prm.size ?? 1), mul(rotX((prm.tilt ?? 0) * Math.PI / 180), rotY(spin)));
      const cam = [0, 0, 3.4];
      const VP = mul(persp(0.75, w / h, 0.1, 20), trans(-cam[0], -cam[1], -cam[2]));
      const kick = Math.exp(-(a.kickT ?? 9) / 0.15) * (prm.kick ?? 0.6);
      const hA = prm.hueA ?? 0.97, hB = prm.hueB ?? 0.5;
      const pr = this.prog.use();
      gl.uniformMatrix4fv(pr.u('uM'), false, M); gl.uniformMatrix4fv(pr.u('uVP'), false, VP);
      pr.f3('uCam', ...cam).f3('uA', ...hsv(hA, 0.9, 1)).f3('uB', ...hsv(hB, 0.85, 1)).f1('uTime', this.t).f1('uShift', this.shift)
        .f1('uFlash', kick).f1('uBands', prm.bands ?? 5).f1('uSpec', prm.spec ?? 0.8);
      gl.bindVertexArray(this.vao); gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_INT, 0); gl.bindVertexArray(null);
      gl.disable(gl.DEPTH_TEST);
    }
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, null);
    target.bind(); gl.viewport(0, 0, w, h);
    this.sym.use().tex('uObj', 0, this.fb.tex).f1('uMode', mode).f1('uStack', Math.max(1, Math.round(prm.stack ?? 3))).f1('uGap', prm.gap ?? 0)
      .f1('uBright', (prm.bright ?? 1.1) * (1 + (a.level || 0) * 0.3 * react)).f1('uGlow', prm.glow ?? 0.6).f2('uRes', w, h);
    quad.draw();
  }
  dispose() {
    const gl = this.gl;
    this.prog.dispose(); this.sym.dispose(); this.fb?.dispose();
    for (const b of [this.bp, this.bn, this.bi]) if (b) gl.deleteBuffer(b);
    if (this.vao) gl.deleteVertexArray(this.vao);
    if (this.db) gl.deleteRenderbuffer(this.db);
  }
}

export const CHROME_TOTEM_GENERATOR = {
  id: 'v_chrometotem', name: 'Chrome Totem (mirrored chrome 3D model)', particles: true,
  create: (gl) => new ChromeTotem(gl),
  params: [
    OPT('model', 'Model', MODEL_NAMES, CHROME), OPT('sym', 'Symmetry', ['None', 'Mirror left / right', 'Four-way mirror', 'Totem (stacked mirrors)'], 3),
    P('stack', 'Totem copies', 1, 6, 3, { int: true }), P('offset', 'Distance from the mirror line', -0.5, 1, 0.35), P('gap', 'Totem spacing', -0.5, 0.5, 0),
    P('hueA', 'Colour A (red)', 0, 1, 0.97), P('hueB', 'Colour B (cyan)', 0, 1, 0.5), P('bands', 'Reflection bands', 1, 20, 5), P('spec', 'Strip lights', 0, 2, 0.8),
    P('flow', 'Reflection flow', 0, 3, 1), P('turn', 'Turn speed', -1, 1, 0.25), P('angle', 'Angle (°)', -180, 180, 0), P('tilt', 'Tilt (°)', -60, 60, 0),
    P('size', 'Size', 0.3, 3, 1), P('y', 'Height', -1, 1, 0), P('glow', 'Glow', 0, 2, 0.6), P('kick', 'Flash on kick', 0, 2, 0.6),
    P('react', 'Music reaction', 0, 2, 1), P('speed', 'Speed', 0, 3, 1), P('bright', 'Brightness', 0.3, 3, 1.1),
  ],
};
