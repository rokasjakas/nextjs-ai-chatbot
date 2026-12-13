// City Blocks (v46, dense city to the horizon): the user's sci-fi "city within the stars" - four stacked platforms
// packed with buildings, towers and hanging blocks - repeated side by side (and stacked) into an endless city.
// The camera flies over the roofs, between the levels or climbs through them, cutting between shots every few
// beats. Looks: golden haze (low sun, dust), night neon (the model's blue / orange lights glow with the music),
// grey concrete, ink silhouettes. Flat-shaded straight from the geometry.
import { Program } from './gl.js';

const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0, extra = {}) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]), ...extra });

const TILE = 4.59, STACK = 7.04;            // tile footprint / height (model units)
const GAPS = [2.0, 3.5, 5.0];               // clear heights between the platforms
const ROOF = 6.4;                           // just over the top platform

const url = (f) => new URL('../assets/models/' + f, import.meta.url);
let LOAD = null;
function load() {
  return LOAD ||= fetch(url('city.bin')).then((r) => r.arrayBuffer()).then((buf) => {
    const hl = new DataView(buf).getUint32(0, true);
    const hdr = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
    const o = 4 + hl;
    return { hdr, pos: new Int16Array(buf, o, hdr.v * 4), idx: new Uint32Array(buf, o + hdr.v * 8, hdr.i) };
  });
}

const SKY_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o;
uniform vec3 uTop, uHor, uSun; uniform float uSunY, uSunA;
void main(){
  float y = vUv.y;
  vec3 c = mix(uHor, uTop, smoothstep(0.35, 1.0, y));
  float s = exp(-pow(length((vUv - vec2(0.62, uSunY))*vec2(1.8, 1.0))/0.18, 2.0));
  c += uSun*s*uSunA;
  o = vec4(c, 1.0);
}`;
const VS = `#version 300 es
layout(location = 0) in vec3 aP; layout(location = 1) in int aK;
uniform mat4 uVP; uniform float uQ; uniform vec3 uOff;
out vec3 vW; flat out int vK; out float vH;
void main(){
  vec3 p = aP*uQ; vH = p.y;
  p += uOff; vW = p; vK = aK;
  gl_Position = uVP*vec4(p, 1.0);
}`;
const FS = `#version 300 es
precision highp float;
in vec3 vW; flat in int vK; in float vH; out vec4 o;
uniform vec3 uCam, uSunD, uSunC, uAmb, uFogC, uBase;
uniform float uFog, uLook, uEmis, uBlue, uOrange, uBright, uContrast, uTime, uScan, uScanY;
void main(){
  vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
  if(dot(n, uCam - vW) < 0.0) n = -n;
  // palette: greys + emissive blue / orange
  vec3 base = vec3(0.47); float em = 0.0; vec3 ec = vec3(0.0);
  if(vK == 245) base = vec3(0.93); else if(vK == 248) base = vec3(0.67); else if(vK == 252) base = vec3(0.27); else if(vK == 253) base = vec3(0.14);
  else if(vK == 62){ em = uOrange; ec = vec3(1.0, 0.45, 0.15); base = vec3(0.75, 0.4, 0.22); }
  else if(vK >= 192 && vK <= 197){ em = uBlue; ec = vec3(0.3, 0.7, 1.0); base = vec3(0.3, 0.6, 0.85); }
  base *= uBase;
  float dif = max(dot(n, uSunD), 0.0);
  float sky = 0.5 + 0.5*n.y;
  // deeper inside the platforms = darker (fake occlusion), the top level catches the sun
  float lv = clamp(vH/7.0, 0.0, 1.0);
  float ao = 0.45 + 0.55*smoothstep(0.0, 1.0, lv);
  vec3 col = base*(uSunC*dif*(0.55 + 0.45*lv) + uAmb*sky*ao);
  int look = int(uLook + 0.5);
  if(look == 3){ float l = dot(col, vec3(0.33)); col = vec3(smoothstep(0.08, 0.5, l)*0.9); }
  col = clamp((col - 0.25)*uContrast + 0.25, 0.0, 10.0);
  col += ec*em*(look == 1 ? 2.2 : 1.0);
  // scan sweep (kick): a bright band climbing the towers
  col += vec3(1.0, 0.95, 0.85)*uScan*exp(-pow((mod(vW.y, ${STACK.toFixed(2)}) - uScanY)/0.06, 2.0))*0.8;
  float dist = length(vW - uCam);
  float f = 1.0 - exp(-dist*0.06*uFog);
  col = mix(col*uBright, uFogC, clamp(f, 0.0, 1.0));
  o = vec4(col, 1.0);
}`;

function persp(fov, asp, n, f) {
  const t = 1 / Math.tan(fov / 2);
  return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0];
}
function lookAt(e, c) {
  let z = [e[0] - c[0], e[1] - c[1], e[2] - c[2]]; const zl = Math.hypot(...z) || 1; z = z.map((v) => v / zl);
  let x = [z[2], 0, -z[0]]; const xl = Math.hypot(...x) || 1; x = x.map((v) => v / xl);
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
    -(x[0] * e[0] + x[1] * e[1] + x[2] * e[2]), -(y[0] * e[0] + y[1] * e[1] + y[2] * e[2]), -(z[0] * e[0] + z[1] * e[1] + z[2] * e[2]), 1];
}
function mul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
const hs = (x) => { const v = Math.sin(x * 12.9898) * 43758.5453; return v - Math.floor(v); };
// looks: sky top, horizon, sun colour, ambient, base tint
const LOOKS = [
  { top: [0.62, 0.66, 0.7], hor: [0.86, 0.78, 0.66], sun: [1.35, 1.05, 0.72], amb: [0.42, 0.42, 0.45], base: 1.0, emis: 0.25 },
  { top: [0.0, 0.01, 0.03], hor: [0.02, 0.05, 0.1], sun: [0.12, 0.15, 0.25], amb: [0.05, 0.07, 0.12], base: 0.8, emis: 1.0 },
  { top: [0.55, 0.6, 0.66], hor: [0.75, 0.77, 0.8], sun: [1.0, 1.0, 0.98], amb: [0.5, 0.52, 0.56], base: 1.0, emis: 0.2 },
  { top: [0.93, 0.9, 0.84], hor: [0.93, 0.9, 0.84], sun: [1.2, 1.2, 1.2], amb: [0.5, 0.5, 0.5], base: 1.0, emis: 0.0 },
];

class CityBlocks {
  constructor(gl) {
    this.gl = gl; this.t = 0; this.x = 0; this.error = null;
    this.prog = new Program(gl, VS, FS, 'city');
    this.sky = new Program(gl, `#version 300 es
in vec2 aPos; out vec2 vUv; void main(){ vUv = aPos*0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`, SKY_FS, 'city-sky');
    this.seg = -1; this.shot = null; this.st = 0; this.kn = -1; this.scanT = 9;
    load().then((d) => this._upload(d)).catch((e) => { this.error = 'city model: ' + e.message; });
  }
  _upload(d) {
    const gl = this.gl;
    this.q = d.hdr.q; this.count = d.hdr.i;
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
    this.bp = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.bp); gl.bufferData(gl.ARRAY_BUFFER, d.pos, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.SHORT, true, 8, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribIPointer(1, 1, gl.SHORT, 8, 6);
    this.bi = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.bi); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, d.idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.ready = true;
  }
  _newShot(seg, mode) {
    const m = mode < 4 ? mode : [0, 1, 0, 2, 3, 1][Math.floor(hs(seg * 2.3 + 0.7) * 6)];
    return { m, gap: GAPS[Math.floor(hs(seg * 5.1) * 3)], lane: (hs(seg * 3.7) - 0.5) * 0.6, h: 1.5 + hs(seg * 1.9) * 4, side: hs(seg * 8.3) < 0.5 ? -1 : 1, yaw: (hs(seg * 6.1) - 0.5) * 0.8 };
  }
  step(prm, a, dt, time, quad, target) {
    const gl = this.gl;
    target.bind();
    if (this.error) throw new Error(this.error);
    const look = Math.min(3, Math.max(0, Math.round(prm.look ?? 0))), L = LOOKS[look];
    const sp = prm.speed ?? 1;
    this.t += dt * sp;
    this.x += dt * sp * (prm.travel ?? 0.6);
    const every = Math.max(1, prm.every ?? 8), mode = Math.round(prm.cam ?? 4);
    const seg = Math.floor((a.clock || this.t * 2) / every);
    if (seg !== this.seg || !this.shot || this.mode !== mode) { this.seg = seg; this.mode = mode; this.shot = this._newShot(seg, mode); this.st = 0; }
    this.st += dt * sp;
    const s = this.shot, sw = prm.sway ?? 1, x = this.x;
    // lanes: the gaps between buildings run along the tile edges
    const zl = TILE * (0.5 + s.lane * 0.3);
    let eye, ctr;
    if (s.m === 0) {        // over the roofs, looking out to the horizon
      const y = ROOF + s.h * 0.5;
      eye = [x, y + Math.sin(this.t * 0.4) * 0.15 * sw, zl + Math.sin(this.t * 0.13) * 0.8 * sw];
      ctr = [x + 6, y - 1.2 - s.h * 0.15, zl + s.yaw * 4];
    } else if (s.m === 1) { // between two platforms
      eye = [x, s.gap + Math.sin(this.t * 0.5) * 0.08 * sw, zl];
      ctr = [x + 4, s.gap - 0.05, zl + s.yaw * 2 + Math.sin(this.t * 0.2) * 0.6 * sw];
    } else if (s.m === 2) { // climbing up through the levels
      const y = 1.6 + ((this.st * 0.25) % 4.6);
      eye = [x, y, zl]; ctr = [x + 3, y + 0.35, zl + s.side * 1.5];
    } else {                // high, looking down at the endless grid
      eye = [x, ROOF + 6 + s.h, zl]; ctr = [x + 7, ROOF - 2, zl + s.side * 2];
    }
    const W = target.w, H = target.h;
    const far = 60;
    const VP = mul(persp((prm.fov ?? 65) * Math.PI / 180, W / H, 0.02, far), lookAt(eye, ctr));
    // kick: scan band climbs the towers
    if ((a.kickN || 0) !== this.kn) { if (this.kn >= 0) this.scanT = 0; this.kn = a.kickN || 0; }
    this.scanT += dt;
    const fogC = L.hor.map((v) => v * (prm.haze ?? 1) + (1 - (prm.haze ?? 1)) * 0.0);
    // sky
    gl.viewport(0, 0, W, H);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    this.sky.use().f3('uTop', ...L.top).f3('uHor', ...fogC).f3('uSun', ...L.sun).f1('uSunY', 0.55).f1('uSunA', look === 0 ? 0.35 : 0);
    quad.draw();
    if (!this.ready) return;
    // sun: low, from ahead-right (golden), or high
    const sun = look === 0 ? [0.55, 0.35, 0.45] : [0.3, 0.85, 0.35];
    const sl = Math.hypot(...sun);
    this._depth(target);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.CULL_FACE);
    const lv = a.level || 0, react = prm.react ?? 1;
    const pr = this.prog.use();
    gl.uniformMatrix4fv(pr.u('uVP'), false, VP);
    pr.f1('uQ', this.q).f3('uCam', ...eye).f3('uSunD', sun[0] / sl, sun[1] / sl, sun[2] / sl).f3('uSunC', ...L.sun).f3('uAmb', ...L.amb)
      .f3('uFogC', ...fogC).f3('uBase', L.base, L.base, L.base).f1('uFog', prm.fog ?? 1).f1('uLook', look)
      .f1('uBlue', (L.emis + (a.bass || 0) * 1.5 * react) * (prm.lights ?? 1))
      .f1('uOrange', (L.emis + Math.exp(-(a.kickT ?? 9) / 0.12) * 1.5 * react) * (prm.lights ?? 1))
      .f1('uBright', (prm.bright ?? 1) * (1 + lv * 0.2 * react)).f1('uContrast', prm.contrast ?? 1.1).f1('uTime', this.t)
      .f1('uScan', (prm.scan ?? 0.6) * Math.exp(-this.scanT * 1.5)).f1('uScanY', this.scanT * 6);
    gl.bindVertexArray(this.vao);
    // the tiles around the camera (skip those behind it), stacked copies above / below
    const R = Math.max(1, Math.round(prm.dist ?? 3)), fx = ctr[0] - eye[0], fz = ctr[2] - eye[2], fl = Math.hypot(fx, fz) || 1;
    const cx = Math.floor(eye[0] / TILE), cz = Math.floor(eye[2] / TILE);
    const layers = Math.max(1, Math.round(prm.stack ?? 1));
    for (let iz = -R; iz <= R; iz++) for (let ix = -R; ix <= R; ix++) {
      const tx = (cx + ix + 0.5) * TILE, tz = (cz + iz + 0.5) * TILE;
      const dx = tx - eye[0], dz = tz - eye[2];
      if ((dx * fx + dz * fz) / fl < -TILE * 1.2) continue;   // behind the camera
      if (Math.hypot(dx, dz) > far) continue;
      for (let l = 0; l < layers; l++) {
        const ly = l === 0 ? 0 : (l % 2 ? -1 : 1) * Math.ceil(l / 2) * STACK;
        pr.f3('uOff', tx, ly, tz);
        gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_INT, 0);
      }
    }
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    this._undepth(target);
  }
  _depth(target) {
    const gl = this.gl;
    if (!this.db || this.dbW !== target.w || this.dbH !== target.h) {
      if (this.db) gl.deleteRenderbuffer(this.db);
      this.db = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, this.db);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, target.w, target.h); this.dbW = target.w; this.dbH = target.h;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.db);
  }
  _undepth(target) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, null);
  }
  dispose() {
    const gl = this.gl;
    this.prog.dispose(); this.sky.dispose();
    for (const b of [this.bp, this.bi]) if (b) gl.deleteBuffer(b);
    if (this.vao) gl.deleteVertexArray(this.vao);
    if (this.db) gl.deleteRenderbuffer(this.db);
  }
}

export const CITY_GENERATOR = {
  id: 'v_cityblocks', name: 'City Blocks (endless 3D sci-fi city)', particles: true,
  create: (gl) => new CityBlocks(gl),
  params: [
    OPT('cam', 'Camera', ['Over the roofs', 'Between the levels', 'Climbing up', 'High, looking down', 'Mixed shots'], 4),
    OPT('look', 'Look', ['Golden haze', 'Night neon', 'Grey concrete', 'Ink'], 0),
    P('travel', 'Flight speed', 0, 3, 0.6), P('every', 'New shot every N beats', 1, 64, 8, { int: true }), P('speed', 'Speed', 0, 3, 1),
    P('dist', 'View distance (tiles, lower = faster)', 1, 6, 3, { int: true }), P('stack', 'Stacked copies (height)', 1, 3, 1, { int: true }),
    P('haze', 'Haze colour', 0, 1.5, 1), P('fog', 'Haze amount', 0, 3, 1), P('bright', 'Brightness', 0.2, 3, 1), P('contrast', 'Contrast', 0.3, 3, 1.1),
    P('lights', 'City lights', 0, 3, 1), P('react', 'Music reaction', 0, 2, 1), P('scan', 'Scan band on kick', 0, 2, 0.6),
    P('sway', 'Camera sway', 0, 2, 1), P('fov', 'Field of view', 30, 110, 65),
  ],
};
