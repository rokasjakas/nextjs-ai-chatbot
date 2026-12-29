// Test pattern in the look of Resonance: logo, name, size, ratio and the running time, a grid with circles, grey and
// colour steps, and scan lines that sweep over it. It is laid out for the size it is shown at (wide strips, totems ...).
import { FBO, Program, FULLSCREEN_VS } from './gl.js';
const FONT = "'Share Tech', 'Segoe UI', sans-serif";
const FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 fragColor; uniform sampler2D uTex, uClock; uniform vec4 uBox; uniform vec2 uRes; uniform float uT;
float sweep(float x, float at, float dir, float px){ float d = (at - x)*dir; return smoothstep(1.6*px, 0.4*px, abs(d))*0.95 + (d > 0.0 ? 0.20*pow(max(1.0 - d/0.14, 0.0), 2.0) : 0.0); }
void main(){
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y); vec3 c = texture(uTex, vUv).rgb;
  vec2 q = (uv - uBox.xy)/uBox.zw; if(q.x > 0.0 && q.y > 0.0 && q.x < 1.0 && q.y < 1.0) c = max(c, texture(uClock, vec2(q.x, 1.0 - q.y)).rgb);
  vec2 px = 1.0/uRes; float s = sweep(uv.y, fract(uT*0.13)*1.2, 1.0, px.y) + 0.7*sweep(uv.y, 1.1 - fract(uT*0.09 + 0.45)*1.2, -1.0, px.y)
    + sweep(uv.x, fract(uT*0.10 + 0.2)*1.2, 1.0, px.x) + 0.7*sweep(uv.x, 1.1 - fract(uT*0.07 + 0.7)*1.2, -1.0, px.x);
  fragColor = vec4(min(c + s*0.8, 1.0), 1.0); }`;
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
function ratio(w, h) { const g = gcd(w, h), a = w / g, b = h / g; return a <= 64 && b <= 64 ? a + ':' + b : (w / h >= 1 ? (w / h).toFixed(2) + ':1' : '1:' + (h / w).toFixed(2)); }

export class TestCard {
  constructor(gl) {
    this.gl = gl; this.p = new Program(gl, FULLSCREEN_VS, FS, 'test card'); this.cards = new Map(); this.v = 0;
    this.logo = new Image(); this.logo.onload = () => { this.v++; }; this.logo.src = new URL('../assets/resonance-logo.svg', import.meta.url).href;
    document.fonts?.load("40px 'Share Tech'").then(() => { this.v++; }).catch(() => {});
    this.clock = document.createElement('canvas'); this.clock.width = 640; this.clock.height = 96; this.clockTex = this.texture();
  }
  texture() {
    const gl = this.gl, t = gl.createTexture(); gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }
  upload(t, cv) {
    const gl = this.gl; gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  }
  // once per frame before draw(): the time
  begin(now) {
    this.now = now; this.used = new Set(); const d = new Date(), k = Math.floor(d.getTime() / 100) + ':' + this.v; if (k === this.ck) return; this.ck = k;
    const g = this.clock.getContext('2d'), p = (n) => String(n).padStart(2, '0'), s = `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${Math.floor(d.getMilliseconds() / 100)}`;
    g.fillStyle = '#000'; g.fillRect(0, 0, 640, 96); g.fillStyle = '#fff'; g.font = `96px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    // every digit has its own place, so the time does not wobble
    const wd = 54, wc = 28, tot = 7 * wd + 3 * wc; let x = (640 - tot) / 2; for (const c of s) { const w = /\d/.test(c) ? wd : wc; g.fillText(c, x + w / 2, 50); x += w; }
    this.upload(this.clockTex, this.clock);
  }
  // the card for a picture of w x h pixels; returns its texture
  draw(quad, w, h, name) {
    w = Math.max(16, Math.round(w)); h = Math.max(16, Math.round(h)); const real = [w, h], k = Math.min(1, 4096 / Math.max(w, h)), W = Math.round(w * k), H = Math.round(h * k), key = name + '|' + w + 'x' + h;
    let c = this.cards.get(key); this.used.add(key);
    if (!c) { c = { tex: this.texture(), fbo: new FBO(this.gl, W, H, 'rgba8'), v: -1 }; this.cards.set(key, c); }
    if (c.v !== this.v) { const cv = document.createElement('canvas'); cv.width = W; cv.height = H; c.box = this.paint(cv.getContext('2d'), W, H, real, name); this.upload(c.tex, cv); c.v = this.v; }
    c.fbo.bind();
    this.p.use().tex('uTex', 0, c.tex).tex('uClock', 1, this.clockTex).f4('uBox', c.box[0] / W, c.box[1] / H, c.box[2] / W, c.box[3] / H).f2('uRes', W, H).f1('uT', this.now);
    quad.draw();
    return c.fbo.tex;
  }
  // after the frame: cards that are not shown any more
  end() { for (const [k, c] of this.cards) if (!this.used.has(k)) { this.gl.deleteTexture(c.tex); c.fbo.dispose(); this.cards.delete(k); } }
  dispose() { this.used = new Set(); this.end(); }

  paint(g, W, H, [rw, rh], name) {
    const u = Math.min(W, H), cx = W / 2, cy = H / 2, line = Math.max(1, Math.round(u / 700)), white = (a) => `rgba(255,255,255,${a})`;
    g.fillStyle = '#060606'; g.fillRect(0, 0, W, H);
    // squares: whole ones around the centre, a checked row along every edge
    const n = 6, cell = Math.max(6, u / (n * 2)), nx = Math.ceil(cx / cell), ny = Math.ceil(cy / cell);
    for (let j = -ny; j < ny; j++) for (let i = -nx; i < nx; i++) if ((i + j) & 1 && (i < -cx / cell + 1 || i >= cx / cell - 1 || j < -cy / cell + 1 || j >= cy / cell - 1)) { g.fillStyle = white(0.13); g.fillRect(cx + i * cell, cy + j * cell, cell, cell); }
    g.lineWidth = line; g.strokeStyle = white(0.2); g.beginPath();
    for (let i = -nx; i <= nx; i++) { const x = Math.round(cx + i * cell) + 0.5; g.moveTo(x, 0); g.lineTo(x, H); }
    for (let j = -ny; j <= ny; j++) { const y = Math.round(cy + j * cell) + 0.5; g.moveTo(0, y); g.lineTo(W, y); }
    g.stroke();
    g.strokeStyle = white(0.75); g.beginPath(); g.moveTo(cx, 0); g.lineTo(cx, H); g.moveTo(0, cy); g.lineTo(W, cy); g.stroke();
    g.strokeStyle = white(0.28); g.beginPath(); g.moveTo(0, 0); g.lineTo(W, H); g.moveTo(W, 0); g.lineTo(0, H); g.stroke();
    // circles: round on the wall = no stretching. More of them along a long picture
    const ring = (x, y, r, a, wd) => { g.strokeStyle = white(a); g.lineWidth = wd; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke(); };
    const long = Math.max(W, H) / u, many = Math.floor((long - 1) / 2 / 0.98 + 0.02);
    for (let k = -many; k <= many; k++) ring(cx + (W >= H ? k * u * 0.98 : 0), cy + (W < H ? k * u * 0.98 : 0), u * 0.46, k ? 0.5 : 0.9, line * 2);
    const cr = u * 0.1; for (const [x, y] of [[cr * 1.3, cr * 1.3], [W - cr * 1.3, cr * 1.3], [cr * 1.3, H - cr * 1.3], [W - cr * 1.3, H - cr * 1.3]]) { ring(x, y, cr, 0.7, line); g.beginPath(); g.moveTo(x - cr * 0.4, y); g.lineTo(x + cr * 0.4, y); g.moveTo(x, y - cr * 0.4); g.lineTo(x, y + cr * 0.4); g.stroke(); }
    // the very edge: a line of one pixel and corners
    g.strokeStyle = '#fff'; g.lineWidth = 1; g.strokeRect(0.5, 0.5, W - 1, H - 1);
    g.lineWidth = Math.max(2, line * 4); const e = g.lineWidth / 2, L = u * 0.07; for (const [x, y, a, b] of [[e, e, 1, 1], [W - e, e, -1, 1], [e, H - e, 1, -1], [W - e, H - e, -1, -1]]) { g.beginPath(); g.moveTo(x + a * L, y); g.lineTo(x, y); g.lineTo(x, y + b * L); g.stroke(); }
    // texts, each as big as its box allows
    const fit = (t, x, y, w, h, col = '#fff') => { let s = h; g.font = `${s}px ${FONT}`; const m = g.measureText(t).width; if (m > w) { s *= w / m; g.font = `${s}px ${FONT}`; } g.fillStyle = col; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, x, y + s * 0.03); };
    const logo = (x, y, w) => { if (this.logo.complete && this.logo.naturalWidth) g.drawImage(this.logo, x - w / 2, y - (w * 160) / 1529 / 2, w, (w * 160) / 1529); else fit('RESONANCE', x, y, w, w * 0.12); };
    const size = `${rw} × ${rh}`, panel = (x, y, w, h) => { g.fillStyle = 'rgba(0,0,0,.9)'; g.fillRect(x, y, w, h); g.strokeStyle = '#fff'; g.lineWidth = line * 1.5; g.strokeRect(x, y, w, h); };
    const steps = (x, y, w, h) => { for (let i = 0; i < 11; i++) { const v = Math.round((i / 10) * 255); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x + (w * i) / 11, y, w / 11 + 0.5, h / 2 + 0.5); } ['#fff', '#ff0', '#0ff', '#0f0', '#f0f', '#f00', '#00f'].forEach((c, i) => { g.fillStyle = c; g.fillRect(x + (w * i) / 7, y + h / 2, w / 7 + 0.5, h / 2); }); g.strokeStyle = '#fff'; g.lineWidth = line; g.strokeRect(x, y, w, h); };
    if (W / H > 2.6) {   // a strip: everything in one row
      const c = Math.min(W * 0.27, H * 1.9), ph = Math.min(H * 0.62, c * 0.42), x = cx - c * 1.5, y = cy - ph / 2; panel(x, y, c * 3, ph);
      logo(x + c / 2, cy - ph * 0.2, c * 0.84); fit(name, x + c / 2, cy + ph * 0.2, c * 0.84, ph * 0.26, '#cfcfcf');
      fit(size, cx, cy - ph * 0.13, c * 0.86, ph * 0.46); fit(ratio(rw, rh), cx, cy + ph * 0.3, c * 0.8, ph * 0.2, '#9b9b9b');
      const cw = c * 0.88, chh = Math.min(ph * 0.42, (cw * 96) / 640), cww = (chh * 640) / 96; steps(cx + c * 0.56, cy + ph * 0.14, c * 0.88, ph * 0.24);
      return [cx + c - cww / 2, cy - ph * 0.17 - chh / 2, cww, chh];
    }
    const w = Math.min(W * 0.84, H * 1.02, u * 1.25), ph = w * 0.66, x = cx - w / 2, y = cy - ph / 2; panel(x, y, w, ph);
    logo(cx, y + w * 0.1, w * 0.84); fit(name, cx, y + w * 0.205, w * 0.84, w * 0.062, '#cfcfcf');
    fit(size, cx, y + w * 0.32, w * 0.86, w * 0.135); fit(ratio(rw, rh), cx, y + w * 0.415, w * 0.8, w * 0.045, '#9b9b9b');
    steps(x + w * 0.06, y + w * 0.565, w * 0.88, w * 0.06);
    const cw = w * 0.52, chh = (cw * 96) / 640; return [cx - cw / 2, y + w * 0.495 - chh / 2, cw, chh];
  }
}
export const TEST_MODES = [['', 'Off'], ['comp', 'Composition (through the slices)'], ['slice', 'Every slice its own'], ['screen', 'Every screen (without the slices)']];
