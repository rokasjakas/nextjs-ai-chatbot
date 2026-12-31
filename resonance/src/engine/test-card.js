// Test pattern in the look of the start-up intro: white HUD lines on black that open from the centre, the logo built
// block by block behind a scan line (again every few seconds), a turning reticle on its O and running readouts. What is
// needed to line up a projector stays still all the time: grid, circles, edges, name, size, ratio, grey and colour steps.
// It is laid out for the size it is shown at (wide strips, totems ...). Still things are painted once, the rest is this shader.
import { FBO, Program, FULLSCREEN_VS } from './gl.js';
const FONT = "'Share Tech', 'Segoe UI', sans-serif";
const LOOP = 9;                       // seconds from one build of the logo to the next
const CELLS = [[230, 24], [115, 12]];  // blocks of the logo: large and small cards
const HUD_W = 640, HUD_H = 160;        // the running texts: 96 px time, then two lines of 32 px
const FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 fragColor; uniform sampler2D uTex, uClock, uCells;
uniform vec4 uTime, uStat, uHex, uLogo, uBox, uRing; uniform vec2 uRes, uGrid; uniform vec3 uTint; uniform float uT, uL, uLine;   // boxes: x, y, w, h in px, y down
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
float lin(float a, float b, float x){ return clamp((x - a)/(b - a), 0.0, 1.0); }
float cover(vec2 c){ return c.x < 0.0 || c.y < 0.0 || c.x >= uGrid.x || c.y >= uGrid.y ? 0.0 : texelFetch(uCells, ivec2(c.x, uGrid.y - 1.0 - c.y), 0).r; }
float text(vec4 b, float y0, float y1, vec2 p){ vec2 q = (p - b.xy)/b.zw; if(q.x <= 0.0 || q.y <= 0.0 || q.x >= 1.0 || q.y >= 1.0) return 0.0; return texture(uClock, vec2(q.x, 1.0 - mix(y0, y1, q.y))).r; }
float sweep(float x, float at){ float d = at - x; return smoothstep(1.6, 0.4, abs(d))*0.85 + (d > 0.0 ? 0.13*pow(max(1.0 - d/(0.12*max(uRes.x, uRes.y)), 0.0), 2.0) : 0.0); }
// n pieces of a circle, each "len" radians long
float arcs(vec2 d, float r, float n, float len, float rot, float w){ float a = mod(atan(d.y, d.x) - rot, 6.2831853/n); return smoothstep(w*0.5 + 0.6, max(w*0.5 - 0.6, 0.0), abs(length(d) - r))*step(a, len); }
void main(){
  vec2 p = vec2(vUv.x, 1.0 - vUv.y)*uRes, mid = uBox.xy + uBox.zw*0.5;
  bool inBox = all(greaterThan(p, uBox.xy)) && all(lessThan(p, uBox.xy + uBox.zw));
  vec2 l = (p - uLogo.xy)/uLogo.zw; bool inLogo = l.x > -0.01 && l.x < 1.01 && l.y > -0.1 && l.y < 1.1;
  float lock = smoothstep(2.1, 2.45, uL)*(1.0 - smoothstep(${(LOOP - 0.6).toFixed(1)}, ${LOOP.toFixed(1)}, uL));
  // the still picture; its logo comes and goes, with a short glitch when it locks in
  vec2 at = vUv; if(inLogo && uL > 2.1 && uL < 2.4) at.x += (hash(vec2(floor(l.y*9.0), floor(uL*40.0))) - 0.5)*0.05*(uLogo.z/uRes.x)*(1.0 - lock);
  vec3 c = texture(uTex, at).rgb; if(inLogo) c *= lock;
  float s = 0.0;
  // the logo out of blocks: traced first, then filled
  if(l.x > 0.0 && l.x < 1.0 && l.y > 0.0 && l.y < 1.0 && uL < 2.5){
    vec2 g = l*uGrid, id = floor(g), f = fract(g); vec2 cs = uLogo.zw/uGrid; float r = hash(id + 3.7), r2 = hash(id + 91.3), u = id.x/uGrid.x, on = 0.0;
    if(cover(id) > 0.35){
      bool edge = min(min(cover(id + vec2(1, 0)), cover(id - vec2(1, 0))), min(cover(id + vec2(0, 1)), cover(id - vec2(0, 1)))) < 0.35;
      vec2 q = f*cs, gap = max(cs*0.18, vec2(min(1.0, cs.x*0.3))); bool in1 = q.x < cs.x - gap.x && q.y < cs.y - gap.y;
      float trace = 0.3 + u + r*0.18, fill = 0.85 + u*1.05 + r*0.35;
      if(in1){
        if(uL >= fill){ float age = uL - fill; on = age < 0.12 ? (sin((uL + r2)*90.0) > 0.0 ? 1.0 : 0.25) : 0.92; }
        else if(edge && uL >= trace) on = min(min(q.x, q.y), min(cs.x - gap.x - q.x, cs.y - gap.y - q.y)) < 1.0 ? 0.6 : 0.0;
        else if(uL >= trace - 0.25 && r2 < 0.06) on = max(abs(f.x - 0.4), abs(f.y - 0.4)) < 0.2 ? 0.25 : 0.0;
      }
    }
    s += on*(1.0 - lock);
  }
  // scan line of the build
  float sc = lin(0.25, 2.1, uL), sx = uLogo.x + uLogo.z*(1.08*sc - 0.04); float ly0 = uLogo.y - uLogo.w*0.9, ly1 = uLogo.y + uLogo.w*1.9;
  if(sc > 0.0 && sc < 1.0 && p.y > ly0 && p.y < ly1){ float d = sx - p.x, tr = uLogo.z*0.07; s += smoothstep(uLine + 0.6, uLine - 0.4, abs(d))*0.95 + (d > 0.0 && d < tr ? 0.16*(1.0 - d/tr) : 0.0); }
  // reticle on the O
  vec2 o = p - (uLogo.xy + uLogo.zw*vec2(0.39411, 0.51625)); float ret = smoothstep(0.35, 0.95, uT), R = uLogo.w*(0.95 + 0.6*(1.0 - ret));
  float rt = arcs(o, R, 3.0, 1.3, uT*1.4, uLine) + arcs(o, R*1.22, 6.0, 0.45, -uT*0.9, uLine);
  vec2 ao = abs(o); float m = max(ao.x, ao.y), n = min(ao.x, ao.y); rt += smoothstep(uLine*0.5 + 0.6, 0.0, n)*step(R*1.35, m)*step(m, R*1.6);
  s += rt*0.7*ret;
  // round the big circle, behind the box
  if(!inBox) s += (arcs(p - uRing.xy, uRing.z*1.035, 3.0, 0.9, uT*0.35, uLine*1.5) + arcs(p - uRing.xy, uRing.z*0.965, 6.0, 0.3, -uT*0.25, uLine*1.5))*0.6*ret;
  s += text(uTime, 0.0, 0.6, p) + 0.8*text(uStat, 0.6, 0.8, p) + 0.8*text(uHex, 0.8, 1.0, p);
  // lines that sweep over every pixel of the picture
  float w0 = 1.0 - 0.75*float(inBox); s += w0*(sweep(p.x, (fract(uT*0.10)*1.2)*uRes.x) + sweep(p.y, (fract(uT*0.13 + 0.5)*1.2)*uRes.y));
  c = min(c + s*(inBox ? vec3(1.0) : uTint), 1.0);
  // switched on: everything opens from the centre, the texts come in blocks
  float hud = smoothstep(0.0, 0.9, uT);
  if(hud < 1.0){ vec2 e = abs(p - mid)/max(mid, uRes - mid); float d = (max(e.x, e.y) - hud*1.02); c = d > 0.0 ? vec3(0.0) : c + 0.9*uTint*smoothstep(0.006, 0.0, -d); }
  if(inBox && !inLogo && p.y > ly1 && uT < 2.4){ vec2 b = floor(p/max(uBox.z/90.0, 3.0)); c *= step(hash(b), lin(0.9, 2.2, uT + 0.25*(1.0 - (p.y - uBox.y)/uBox.w))*1.01); }
  c += 0.12*max(0.0, 1.0 - abs(uL - 2.2)/0.12)*float(inBox);
  fragColor = vec4(min(c, 1.0), 1.0); }`;
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
function ratio(w, h) { const g = gcd(w, h), a = w / g, b = h / g; return a <= 64 && b <= 64 ? a + ':' + b : (w / h >= 1 ? (w / h).toFixed(2) + ':1' : '1:' + (h / w).toFixed(2)); }

// a colour of its own for every slice or group of slices: far apart for neighbours, light enough for black letters on it
const TINTS = [[0, 200, 255], [255, 120, 30], [80, 230, 90], [255, 80, 170], [255, 215, 40], [150, 120, 255], [255, 85, 75], [40, 225, 185], [225, 120, 255], [175, 235, 50], [95, 150, 255], [255, 175, 145]];
export function sliceTint(i) {
  if (i < TINTS.length) return TINTS[i];
  const h = (i * 0.618034) % 1, l = 0.6 + 0.1 * (i % 3); return [0, 8, 4].map((n) => { const k = (n + h * 12) % 12; return Math.round(255 * (l - 0.9 * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); });
}
const WHITE = [255, 255, 255];

export class TestCard {
  constructor(gl) {
    this.gl = gl; this.p = new Program(gl, FULLSCREEN_VS, FS, 'test card'); this.cards = new Map(); this.v = 0;
    this.logo = new Image(); this.logo.onload = () => { this.v++; this.cellTex = CELLS.map((n) => this.cells(...n)); }; this.logo.src = new URL('../assets/resonance-logo.svg', import.meta.url).href;
    document.fonts?.load("40px 'Share Tech'").then(() => { this.v++; }).catch(() => {});
    this.clock = document.createElement('canvas'); this.clock.width = HUD_W; this.clock.height = HUD_H; this.clockTex = this.texture(); this.noCells = this.texture();
  }
  // how much of every block the logo covers
  cells(w, h) {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = 'high'; g.drawImage(this.logo, 0, 0, w, h);
    const t = this.texture(); this.upload(t, cv); return t;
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
  // once per frame before draw(): the time and the other running texts
  begin(now) {
    this.t0 ??= now; this.now = now - this.t0; this.loop = this.now % LOOP; this.used = new Set();
    const d = new Date(), k = Math.floor(d.getTime() / 100) + ':' + this.v; if (k === this.ck) return; this.ck = k;
    const g = this.clock.getContext('2d'), p = (n) => String(n).padStart(2, '0'), s = `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${Math.floor(d.getMilliseconds() / 100)}`;
    g.fillStyle = '#000'; g.fillRect(0, 0, HUD_W, HUD_H); g.fillStyle = '#fff'; g.font = `96px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    // every digit has its own place, so the time does not wobble
    const wd = 54, wc = 28, tot = 7 * wd + 3 * wc; let x = (HUD_W - tot) / 2; for (const c of s) { const w = /\d/.test(c) ? wd : wc; g.fillText(c, x + w / 2, 50); x += w; }
    const L = this.loop, pc = Math.round(Math.min(1, Math.max(0, (L - 0.25) / 1.85)) * 100), n = Math.round(pc / 10), hex = (v) => (Math.floor(v) & 0xffff).toString(16).toUpperCase().padStart(4, '0');
    g.font = `26px ${FONT}`; g.textAlign = 'left'; g.fillText(L < 2.2 ? `RSN//CORE   BUILD ${String(pc).padStart(3, '0')}%` : 'RSN//CORE   SYSTEM READY', 2, 113);
    if (L < 2.2) for (let i = 0; i < 10; i++) { g.globalAlpha = i < n ? 1 : 0.25; g.fillRect(330 + i * 17, 102, 13, 20); } g.globalAlpha = 1;
    g.textAlign = 'right'; g.fillText(`${hex(now * 7300)} ${hex(now * 3100 + 999)} ${hex(L * 4096)}`, HUD_W - 2, 145);
    this.upload(this.clockTex, this.clock);
  }
  // the card for a picture of w x h pixels; returns its texture
  draw(quad, w, h, name, tint = WHITE, group = '') {
    w = Math.max(16, Math.round(w)); h = Math.max(16, Math.round(h)); const real = [w, h], k = Math.min(1, 4096 / Math.max(w, h)), W = Math.round(w * k), H = Math.round(h * k), key = name + '|' + w + 'x' + h + '|' + tint + '|' + group;
    let c = this.cards.get(key); this.used.add(key);
    if (!c) { c = { tex: this.texture(), fbo: new FBO(this.gl, W, H, 'rgba8'), v: -1 }; this.cards.set(key, c); }
    if (c.v !== this.v) { const cv = document.createElement('canvas'); cv.width = W; cv.height = H; c.at = this.paint(cv.getContext('2d'), W, H, real, name, tint, group); this.upload(c.tex, cv); c.v = this.v; }
    c.fbo.bind();
    const A = c.at, small = A.logo[2] < CELLS[0][0] * 3 ? 1 : 0;
    this.p.use().tex('uTex', 0, c.tex).tex('uClock', 1, this.clockTex).tex('uCells', 2, this.cellTex?.[small] || this.noCells).f2('uGrid', ...CELLS[small]).f2('uRes', W, H).f1('uT', this.now).f1('uL', this.loop).f1('uLine', A.line)
      .f3('uTint', tint[0] / 255, tint[1] / 255, tint[2] / 255).f4('uTime', ...A.time).f4('uStat', ...A.stat).f4('uHex', ...A.hex).f4('uLogo', ...A.logo).f4('uBox', ...A.box).f4('uRing', ...A.ring, 0);
    quad.draw();
    return c.fbo.tex;
  }
  // after the frame: cards that are not shown any more
  end() { for (const [k, c] of this.cards) if (!this.used.has(k)) { this.gl.deleteTexture(c.tex); c.fbo.dispose(); this.cards.delete(k); } }
  dispose() { this.used = new Set(); this.end(); this.t0 = null; }   // (switched on again: it opens again)

  // the still part of a card; returns where the moving parts go
  paint(g, W, H, [rw, rh], name, tint, group) {
    const u = Math.min(W, H), cx = W / 2, cy = H / 2, line = Math.max(1, Math.round(u / 700)), own = tint !== WHITE, col = `rgb(${tint})`, white = (a) => `rgba(255,255,255,${a})`, ink = (a) => `rgba(${tint},${a})`, px = (v) => Math.round(v) + 0.5;
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H); if (own) { g.fillStyle = ink(0.3); g.fillRect(0, 0, W, H); }
    // squares: whole ones around the centre, a checked row along every edge
    const n = 6, cell = Math.max(6, u / (n * 2)), nx = Math.ceil(cx / cell), ny = Math.ceil(cy / cell);
    for (let j = -ny; j < ny; j++) for (let i = -nx; i < nx; i++) if ((i + j) & 1 && (i < -cx / cell + 1 || i >= cx / cell - 1 || j < -cy / cell + 1 || j >= cy / cell - 1)) { g.fillStyle = ink(0.1); g.fillRect(cx + i * cell, cy + j * cell, cell, cell); }
    g.lineWidth = line; g.strokeStyle = ink(0.17); g.beginPath();
    for (let i = -nx; i <= nx; i++) { const x = px(cx + i * cell); g.moveTo(x, 0); g.lineTo(x, H); }
    for (let j = -ny; j <= ny; j++) { const y = px(cy + j * cell); g.moveTo(0, y); g.lineTo(W, y); }
    g.stroke();
    // small crosses where the lines meet
    g.strokeStyle = ink(0.6); g.beginPath(); const k0 = cell * 0.07;
    for (let j = -ny; j <= ny; j++) for (let i = -nx; i <= nx; i++) { const x = px(cx + i * cell), y = px(cy + j * cell); g.moveTo(x - k0, y); g.lineTo(x + k0, y); g.moveTo(x, y - k0); g.lineTo(x, y + k0); }
    g.stroke();
    g.strokeStyle = ink(0.6); g.beginPath(); g.moveTo(px(cx), 0); g.lineTo(px(cx), H); g.moveTo(0, px(cy)); g.lineTo(W, px(cy)); g.stroke();
    g.strokeStyle = ink(0.2); g.beginPath(); g.moveTo(0, 0); g.lineTo(W, H); g.moveTo(W, 0); g.lineTo(0, H); g.stroke();
    // circles: round on the wall = no stretching. More of them along a long picture
    const ring = (x, y, r, a, wd) => { g.strokeStyle = ink(a); g.lineWidth = wd; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke(); };
    const long = Math.max(W, H) / u, many = Math.floor((long - 1) / 2 / 0.98 + 0.02);
    for (let k = -many; k <= many; k++) ring(cx + (W >= H ? k * u * 0.98 : 0), cy + (W < H ? k * u * 0.98 : 0), u * 0.46, k ? 0.5 : 0.85, line * (k ? 1 : 2));
    const cr = u * 0.085; for (const [x, y] of [[cr * 1.5, cr * 1.5], [W - cr * 1.5, cr * 1.5], [cr * 1.5, H - cr * 1.5], [W - cr * 1.5, H - cr * 1.5]]) { ring(x, y, cr, 0.7, line); g.beginPath(); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(x + a * cr * 0.75, y + b * cr * 0.75); g.lineTo(x + a * cr * 1.25, y + b * cr * 1.25); } g.moveTo(x - cr * 0.2, y); g.lineTo(x + cr * 0.2, y); g.moveTo(x, y - cr * 0.2); g.lineTo(x, y + cr * 0.2); g.stroke(); }
    // the very edge: a line of one pixel and corners
    const corners = (x0, y0, x1, y1, L, wd, col) => { g.strokeStyle = col; g.lineWidth = wd; for (const [x, y, a, b] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) { g.beginPath(); g.moveTo(x + a * L, y); g.lineTo(x, y); g.lineTo(x, y + b * L); g.stroke(); } };
    if (own) { const f = Math.max(2, u * 0.018); g.strokeStyle = col; g.lineWidth = f; g.strokeRect(f / 2, f / 2, W - f, H - f); }
    g.strokeStyle = '#fff'; g.lineWidth = 1; g.strokeRect(0.5, 0.5, W - 1, H - 1);
    const ew = Math.max(2, line * 4), e = ew / 2; corners(e, e, W - e, H - e, u * 0.07, ew, '#fff');
    // texts, each as big as its box allows
    const fit = (t, x, y, w, h, col = '#fff', al = 'center') => { let s = h; g.font = `${s}px ${FONT}`; const m = g.measureText(t).width; if (m > w) { s *= w / m; g.font = `${s}px ${FONT}`; } g.fillStyle = col; g.textAlign = al; g.textBaseline = 'middle'; g.fillText(t, x, y + s * 0.03); };
    const steps = (x, y, w, h) => { for (let i = 0; i < 11; i++) { const v = Math.round((i / 10) * 255); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x + (w * i) / 11, y, w / 11 + 0.5, h / 2 + 0.5); } ['#fff', '#ff0', '#0ff', '#0f0', '#f0f', '#f00', '#00f'].forEach((c, i) => { g.fillStyle = c; g.fillRect(x + (w * i) / 7, y + h / 2, w / 7 + 0.5, h / 2); }); };
    const size = `${rw} × ${rh}`, AR = 160 / 1529, logo = (x, y, w) => { if (this.logo.complete && this.logo.naturalWidth) g.drawImage(this.logo, x, y, w, w * AR); return [x, y, w, w * AR]; };
    // the name: black on a bar of the colour, to be read from far away
    const label = (x, y, w, h) => { g.fillStyle = col; g.fillRect(x - w / 2, y - h / 2, w, h);
      if (!group) return fit(name, x, y, w * 0.94, h * 0.86, '#000');
      const k = h * 0.42; g.fillStyle = '#000'; g.fillRect(x - w / 2 + line * 2, y - h / 2 + line * 2, w - line * 4, k - line * 2); fit(group, x, y - h / 2 + k / 2 + line, w * 0.94, k * 0.82, col); fit(name, x, y + k / 2, w * 0.94, (h - k) * 0.94, '#000');   // the group above, the slice below
    };
    const strip = W / H > 2.6;
    // the box with brackets and rulers, as round the logo of the intro
    const w = strip ? Math.min(W * 0.84, H * 5.2) : Math.min(W * 0.88, u * 1.06), h = strip ? Math.min(H * 0.6, w * 0.17) : w * 0.6, x = cx - w / 2, y = cy - h / 2, m = strip ? h * 0.07 : w * 0.018, rs = strip ? h * 0.1 : w * 0.026;
    const out = m + rs * 1.9; g.fillStyle = '#000'; g.fillRect(x - m, y - out, w + m * 2, h + out * 2);
    corners(x, y, x + w, y + h, Math.min(w, h) * 0.12, line * 2, '#fff');
    g.strokeStyle = white(0.5); g.lineWidth = line; g.beginPath();
    for (const [ry, d] of [[y - m * 0.5, -1], [y + h + m * 0.5, 1]]) { g.moveTo(x, px(ry)); g.lineTo(x + w, px(ry)); for (let i = 0; i <= 64; i++) { const tx = px(x + (w * i) / 64); g.moveTo(tx, px(ry)); g.lineTo(tx, px(ry + d * m * (i % 8 === 0 ? 0.6 : i % 4 === 0 ? 0.4 : 0.2))); } }
    g.stroke();
    const ty = y - m * 1.2 - rs * 0.55, by = y + h + m * 1.2 + rs * 0.55, tw = Math.min(rs * 20, w * 0.62), th = tw / 20;
    fit('TEST PATTERN', x, ty, w * 0.35, th * 0.8, white(0.8), 'left'); fit(ratio(rw, rh), x + w, by, w * 0.3, th * 0.8, white(0.8), 'right');
    const at = { line, ring: [cx, cy, u * 0.46], box: [x - m, y - out, w + m * 2, h + out * 2], stat: [x, by - th / 2, tw, th], hex: [x + w - tw, ty - th / 2, tw, th] };
    if (strip) {
      const c = w / 3, lw = c * 0.84, chh = Math.min(h * 0.3, (c * 0.86 * 96) / 640), cww = (chh * 640) / 96;
      at.logo = logo(x + c * 0.08, cy - h * 0.16 - (lw * AR) / 2, lw); at.time = [x + c / 2 - cww / 2, cy + h * 0.22 - chh / 2, cww, chh];
      label(cx, cy, c * 0.96, h * 0.72); fit(size, x + c * 2.5, cy - h * 0.16, c * 0.84, h * 0.34); steps(x + c * 2.08, cy + h * 0.14, c * 0.84, h * 0.22);
      return at;
    }
    const lw = w * 0.84, cw = w * 0.3, ch = (cw * 96) / 640;
    at.logo = logo(cx - lw / 2, y + w * 0.085, lw); label(cx, y + w * (group ? 0.288 : 0.3), w * 0.84, w * (group ? 0.17 : 0.13));
    fit(size, cx, y + w * 0.41, w * 0.84, w * 0.075); at.time = [cx - cw / 2, y + w * 0.478 - ch / 2, cw, ch];
    steps(x + w * 0.08, y + w * 0.52, w * 0.84, w * 0.045);
    return at;
  }
}
export const TEST_MODES = [['', 'Off'], ['slice', 'Every slice: its name in its own colour'], ['comp', 'Composition (through the slices)'], ['screen', 'Every screen (without the slices)']];
