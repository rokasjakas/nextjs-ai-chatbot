// A ring of past frames in one 2D texture array, for effects that look back in time (def.frames = true).
// The effect samples it with frameAt(delayInFrames) (see FRAMES_GLSL).
export const FRAME_COUNT = 48;

export const FRAMES_GLSL = `
uniform highp sampler2DArray uHist;
uniform float uHead, uHistN;
vec4 frameAt(vec2 uv, float d){ d = clamp(floor(d), 0.0, uHistN - 1.0); return texture(uHist, vec3(uv, mod(uHead - d + uHistN, uHistN))); }
`;

export class FrameRing {
  constructor(gl, w, h, n = FRAME_COUNT) {
    this.gl = gl; this.n = n; this.head = -1; this.filled = 0;
    this.fb = gl.createFramebuffer();
    this.resize(w, h);
  }
  resize(w, h) {
    // half size above 1280 px wide keeps the memory sensible (48 frames)
    if (w > 1280) { w = Math.ceil(w / 2); h = Math.ceil(h / 2); }
    if (this.w === w && this.h === h) return;
    const gl = this.gl;
    if (this.tex) gl.deleteTexture(this.tex);
    this.w = w; this.h = h; this.head = -1; this.filled = 0;
    this.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tex);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, w, h, this.n);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
  }
  // copy the current frame into the next slot; draw(tex, target) is the renderer's plain copy
  push(srcTex, draw) {
    const gl = this.gl;
    this.head = (this.head + 1) % this.n;
    const target = { bind: () => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.tex, 0, this.head);
      gl.viewport(0, 0, this.w, this.h); } };
    draw(srcTex, target);
    // until the ring is full, older slots repeat the first frame instead of black
    if (this.filled < this.n) {
      this.filled++;
      if (this.filled === 1) for (let i = 1; i < this.n; i++) {
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.tex, 0, i);
        draw(srcTex, { bind: () => { gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.tex, 0, i); gl.viewport(0, 0, this.w, this.h); } });
      }
    }
  }
  bind(prog, unit) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tex);
    prog.i1('uHist', unit).f1('uHead', this.head).f1('uHistN', this.n);
  }
  dispose() {
    const gl = this.gl;
    if (this.tex) gl.deleteTexture(this.tex);
    if (this.fb) gl.deleteFramebuffer(this.fb);
    this.tex = this.fb = null;
  }
}

// A 2D canvas the effect draws its layout on (def.overlay(g, w, h, v, texts, time, audio)), uploaded as a texture.
// v holds the effect's knob values by key.
export class CanvasLayer {
  constructor(gl) {
    this.gl = gl;
    this.cv = document.createElement('canvas');
    this.g = this.cv.getContext('2d');
    this.tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE15);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    this.v = {};
  }
  resize() {}
  draw(def, w, h, uP, texts, time, audio) {
    const { cv, g, gl } = this;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    def.params.forEach((d, i) => { this.v[d.key] = uP[i]; });
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, w, h);
    def.overlay(g, w, h, this.v, texts || {}, time, audio || {});
    gl.activeTexture(gl.TEXTURE15);   // a spare unit, so no texture the effect already bound is replaced
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  }
  dispose() { if (this.tex) this.gl.deleteTexture(this.tex); this.tex = null; }
}
