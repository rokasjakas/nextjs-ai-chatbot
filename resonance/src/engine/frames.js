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
