// Minimal WebGL2 helpers
import { perfEvent } from './perf.js';
export const FULLSCREEN_VS = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main(){ vUv = aPos*0.5+0.5; gl_Position = vec4(aPos,0.0,1.0); }`;

export function compile(gl, type, src, label = '') {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s);
    gl.deleteShader(s);
    throw new Error(`Shader compile error (${label}):\n${log}`);
  }
  return s;
}

// Programs can compile in the background (KHR_parallel_shader_compile): nothing blocks until ready() is asked
// and says the driver is done. Without the extension (or with async = false) they are checked immediately.
// Inside deferCompile(fn) every program is left compiling in the background: the caller waits with pending().
const parallelExt = new WeakMap();
let collecting = null;
export function deferCompile(fn) {
  const prev = collecting; collecting = [];
  try { const obj = fn(); return { obj, progs: collecting }; } finally { collecting = prev; }
}
// true while one of the programs is still compiling (throws if one failed)
export function pending(progs) { for (const p of progs) if (!p.ready()) return true; return false; }
export class Program {
  constructor(gl, vs, fs, label = '', async = false) {
    this.gl = gl;
    this._t0 = performance.now();
    if (!parallelExt.has(gl)) parallelExt.set(gl, gl.getExtension('KHR_parallel_shader_compile'));
    this.ext = parallelExt.get(gl);
    const p = gl.createProgram();
    const v = gl.createShader(gl.VERTEX_SHADER); gl.shaderSource(v, vs); gl.compileShader(v);
    const f = gl.createShader(gl.FRAGMENT_SHADER); gl.shaderSource(f, fs); gl.compileShader(f);
    gl.attachShader(p, v);
    gl.attachShader(p, f);
    gl.bindAttribLocation(p, 0, 'aPos');
    gl.bindAttribLocation(p, 1, 'aUv');
    gl.bindAttribLocation(p, 2, 'aSt');
    gl.linkProgram(p);
    this.p = p; this._v = v; this._f = f;
    this.loc = new Map();
    this.label = label;
    this.ok = false;
    this.error = null;
    if (collecting && this.ext) { collecting.push(this); return; }
    if (!async || !this.ext) this._finish();
  }
  // true when usable; false while the driver is still compiling; throws if the shader has an error
  ready() {
    if (this.ok) return true;
    if (this.error) throw this.error;
    if (this.ext && !this.gl.getProgramParameter(this.p, this.ext.COMPLETION_STATUS_KHR)) return false;
    this._finish();
    return true;
  }
  _finish() {
    const gl = this.gl;
    const tb = performance.now();
    const linked = gl.getProgramParameter(this.p, gl.LINK_STATUS);
    const blocked = performance.now() - tb, total = performance.now() - this._t0;
    if (blocked > 8 || total > 120) perfEvent('compile', `shader "${this.label || '?'}" ready after ${total.toFixed(0)} ms, blocked the frame ${blocked.toFixed(0)} ms`, blocked);
    if (!linked) {
      let msg = '';
      if (!gl.getShaderParameter(this._v, gl.COMPILE_STATUS)) msg = `Shader compile error (${this.label}:vs):\n${gl.getShaderInfoLog(this._v)}`;
      else if (!gl.getShaderParameter(this._f, gl.COMPILE_STATUS)) msg = `Shader compile error (${this.label}:fs):\n${gl.getShaderInfoLog(this._f)}`;
      else msg = `Link error (${this.label}): ${gl.getProgramInfoLog(this.p)}`;
      gl.deleteShader(this._v); gl.deleteShader(this._f);
      this.error = new Error(msg);
      throw this.error;
    }
    gl.deleteShader(this._v); gl.deleteShader(this._f);
    this.ok = true;
  }
  use() { if (!this.ok) { if (this.error) throw this.error; this._finish(); } this.gl.useProgram(this.p); return this; }
  u(name) {
    let l = this.loc.get(name);
    if (l === undefined) { l = this.gl.getUniformLocation(this.p, name); this.loc.set(name, l); }
    return l;
  }
  f1(n, v) { const l = this.u(n); if (l) this.gl.uniform1f(l, v); return this; }
  f2(n, a, b) { const l = this.u(n); if (l) this.gl.uniform2f(l, a, b); return this; }
  f3(n, a, b, c) { const l = this.u(n); if (l) this.gl.uniform3f(l, a, b, c); return this; }
  f4(n, a, b, c, d) { const l = this.u(n); if (l) this.gl.uniform4f(l, a, b, c, d); return this; }
  i1(n, v) { const l = this.u(n); if (l) this.gl.uniform1i(l, v); return this; }
  v2(n, arr) { const l = this.u(n); if (l) this.gl.uniform2fv(l, arr); return this; }
  v3(n, arr) { const l = this.u(n); if (l) this.gl.uniform3fv(l, arr); return this; }
  fv(n, arr) { const l = this.u(n); if (l) this.gl.uniform1fv(l, arr); return this; }
  m3(n, m) { const l = this.u(n); if (l) this.gl.uniformMatrix3fv(l, false, m); return this; }
  tex(n, unit, texture) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    this.i1(n, unit);
    return this;
  }
  dispose() { this.gl.deleteProgram(this.p); }
}

export function createTexture(gl, w, h, opts = {}) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  const filter = opts.nearest ? gl.NEAREST : gl.LINEAR;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  const wrap = opts.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  if (opts.format === 'r8') {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, null);
  } else if (opts.format === 'rgba16f') {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
  } else {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  }
  return t;
}

// format: 'rgba8' (default) or 'rgba16f' (half-float: smooth gradients, needs EXT_color_buffer_float)
export class FBO {
  static defaultFormat = 'rgba8';
  constructor(gl, w, h, format) {
    this.gl = gl;
    this.format = format || FBO.defaultFormat;
    this.resize(w, h);
  }
  resize(w, h) {
    const gl = this.gl;
    if (this.w === w && this.h === h) return;
    if (this.tex) perfEvent('alloc', `buffer ${this.w}×${this.h} → ${w}×${h}`);
    this.dispose();
    this.w = w;
    this.h = h;
    this.tex = createTexture(gl, w, h, { format: this.format });
    this.fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tex, 0);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  bind() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.viewport(0, 0, this.w, this.h);
  }
  clear(r = 0, g = 0, b = 0, a = 0) {
    this.bind();
    this.gl.clearColor(r, g, b, a);
    this.gl.clear(this.gl.COLOR_BUFFER_BIT);
  }
  dispose() {
    const gl = this.gl;
    if (this.tex) gl.deleteTexture(this.tex);
    if (this.fb) gl.deleteFramebuffer(this.fb);
    this.tex = null;
    this.fb = null;
  }
}

// Fullscreen triangle-pair quad on attribute 0
export function createQuad(gl) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  return {
    draw() {
      gl.bindVertexArray(vao);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.bindVertexArray(null);
    },
  };
}
