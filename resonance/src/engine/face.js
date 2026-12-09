// Shattering 3D face: a procedural head mesh (low-poly triangles) that breaks apart from one side.
// Every triangle is a piece: on the broken side it detaches, flies away (tumbling, shrinking, fading)
// and a new one grows back in its place, over and over. Looks: low-poly, wireframe, glowing grid, voxels.
import { Program } from './gl.js';
import { FACE_V, FACE_F } from './face-mesh.js';
import { MODEL_NAMES, MODEL_FACE, loadModelLite } from './models3d.js';

// ------------------------------------------------------------------ face mesh
// A real human face mask (MediaPipe canonical face, 468 points), its eye and mouth openings closed,
// subdivided (Loop-style edge rule keeps it smooth) and lightly jittered so the triangles look hand-cut.
export function subdivide(V, F) {
  const key = (a, b) => (a < b ? a * 65536 + b : b * 65536 + a);
  const opp = new Map(); // edge -> opposite vertices
  for (let i = 0; i < F.length; i += 3) for (let k = 0; k < 3; k++) {
    const a = F[i + k], b = F[i + (k + 1) % 3], c = F[i + (k + 2) % 3];
    const e = key(a, b); (opp.get(e) || opp.set(e, []).get(e)).push(c);
  }
  const NV = V.slice(), mid = new Map();
  const edgeV = (a, b) => {
    const e = key(a, b);
    if (mid.has(e)) return mid.get(e);
    const o = opp.get(e) || [];
    const idx = NV.length / 3;
    for (let d = 0; d < 3; d++) {
      let v = (V[a * 3 + d] + V[b * 3 + d]) / 2;
      if (o.length === 2) v = 0.375 * (V[a * 3 + d] + V[b * 3 + d]) + 0.125 * (V[o[0] * 3 + d] + V[o[1] * 3 + d]);
      NV.push(v);
    }
    mid.set(e, idx);
    return idx;
  };
  const NF = [];
  for (let i = 0; i < F.length; i += 3) {
    const a = F[i], b = F[i + 1], c = F[i + 2];
    const ab = edgeV(a, b), bc = edgeV(b, c), ca = edgeV(c, a);
    NF.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  return [NV, NF];
}
// close every hole but the outer rim (eyes, mouth): a fan from the hole's centre, set a little back
export function closeHoles(V, F) {
  const cnt = new Map(), next = new Map();
  const key = (a, b) => a + ',' + b;
  for (let i = 0; i < F.length; i += 3) for (let k = 0; k < 3; k++) { const a = F[i + k], b = F[i + (k + 1) % 3]; cnt.set(key(a, b), 1); }
  for (let i = 0; i < F.length; i += 3) for (let k = 0; k < 3; k++) { const a = F[i + k], b = F[i + (k + 1) % 3]; if (!cnt.has(key(b, a))) next.set(b, a); } // boundary, reversed
  const seen = new Set(), loops = [];
  for (const s of next.keys()) {
    if (seen.has(s)) continue;
    const loop = []; let v = s;
    while (v !== undefined && !seen.has(v)) { seen.add(v); loop.push(v); v = next.get(v); }
    if (loop.length > 2) loops.push(loop);
  }
  loops.sort((x, y) => y.length - x.length);
  for (const loop of loops.slice(1)) {
    const c = [0, 0, 0];
    for (const v of loop) for (let d = 0; d < 3; d++) c[d] += V[v * 3 + d] / loop.length;
    c[2] -= 0.025;
    const ci = V.length / 3; V.push(...c);
    for (let i = 0; i < loop.length; i++) F.push(loop[i], loop[(i + 1) % loop.length], ci);
  }
  return [V, F];
}
// another model (from models3d: height 2, centred, facing +z) in the face's frame: front at z = 0.55
function standIn(m) {
  let zMax = -1e9; for (let i = 2; i < m.V.length; i += 3) zMax = Math.max(zMax, m.V[i]);
  const V = Array.from(m.V); for (let i = 2; i < V.length; i += 3) V[i] += 0.55 - zMax;
  return { V, F: Array.from(m.F), zc: 0.55 - zMax, C: m.C };
}
function buildMesh(detail, other) {
  let V, F;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  if (other) { V = other.V; F = other.F; } else {
    V = Array.from(FACE_V); F = Array.from(FACE_F);
    [V, F] = closeHoles(V, F);
    for (let k = 0; k < detail; k++) [V, F] = subdivide(V, F);
    const j = [0.0, 0.012, 0.006][detail];
    for (let i = 468 * 3; i < V.length; i += 3) { V[i] += (rnd() - 0.5) * j; V[i + 1] += (rnd() - 0.5) * j; V[i + 2] += (rnd() - 0.5) * j * 0.5; }
  }
  const P = (i) => [V[i * 3], V[i * 3 + 1], V[i * 3 + 2]];
  const tris = [];
  for (let i = 0; i < F.length; i += 3) tris.push([P(F[i]), P(F[i + 1]), P(F[i + 2])]);
  // per vertex: position(3) centroid(3) normal(3) seed(4) bary(3) colour(3) = 19 floats
  const out = new Float32Array(tris.length * 3 * 19);
  const C = other?.C;
  let ti = 0;
  let o = 0;
  for (const t of tris) {
    const c = [0, 1, 2].map((k) => (t[0][k] + t[1][k] + t[2][k]) / 3);
    const u = [0, 1, 2].map((k) => t[1][k] - t[0][k]), v = [0, 1, 2].map((k) => t[2][k] - t[0][k]);
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const nl = Math.hypot(...n) || 1; n = n.map((x) => x / nl);
    if (other ? n[0] * c[0] + n[2] * (c[2] - other.zc) < 0 : n[0] * c[0] + n[1] * c[1] + n[2] * (c[2] + 0.9) < 0) n = n.map((x) => -x); // outward
    const s = [rnd(), rnd(), rnd(), rnd()];
    for (let k = 0; k < 3; k++) {
      out.set(t[k], o); out.set(c, o + 3); out.set(n, o + 6); out.set(s, o + 9);
      out[o + 13] = k === 0 ? 1 : 0; out[o + 14] = k === 1 ? 1 : 0; out[o + 15] = k === 2 ? 1 : 0;
      // the model's own colour (the piece's average), white for models without colours
      for (let q = 0; q < 3; q++) out[o + 16 + q] = C ? (C[F[ti * 3] * 4 + q] + C[F[ti * 3 + 1] * 4 + q] + C[F[ti * 3 + 2] * 4 + q]) / 765 : 1;
      o += 19;
    }
    ti++;
  }
  return { data: out, count: tris.length * 3, tris: tris.length };
}

// ------------------------------------------------------------------ shaders
const PIECE = `
uniform mat4 uVP;
uniform float uTime, uBreak, uScatter, uCycle, uSpin, uRough, uKick, uVox, uBoth;
uniform vec3 uSide, uWind;
mat3 rotA(vec3 a, float t){ a = normalize(a); float c = cos(t), s = sin(t), k = 1.0 - c;
  return mat3(c + a.x*a.x*k, a.y*a.x*k + a.z*s, a.z*a.x*k - a.y*s, a.x*a.y*k - a.z*s, c + a.y*a.y*k, a.z*a.y*k + a.x*s,
              a.x*a.z*k + a.y*s, a.y*a.z*k - a.x*s, c + a.z*a.z*k); }
// how far a piece has flown (0 = in place) + its scale + its alpha
vec3 pieceState(vec3 c, vec4 sd){
  // break front: across the head from the chosen side, with a ragged edge
  // both sides: the head breaks from the chosen side and the opposite one at the same time (the middle holds)
  float d = dot(c*vec3(0.75, 0.55, 0.3), uSide);
  float f = 0.5 - (uBoth > 0.5 ? abs(d) - 0.2 : d);
  f += (sd.x - 0.5)*uRough*0.5 + sin(c.y*7.0 + sd.y*3.0)*0.05*uRough;
  float br = smoothstep(f - 0.04, f + 0.04, uBreak*1.3 - 0.2);
  if(br <= 0.0) return vec3(0.0, 1.0, 1.0);
  // every broken piece lives in a loop: flies off, fades, a new one grows back in place
  float life = fract(uCycle*(0.6 + 0.8*sd.y) + sd.z*7.0);
  float t = smoothstep(0.06, 1.0, life)*br;
  float grow = smoothstep(0.0, 0.06, life);
  float sc = mix(1.0, grow, br)*(1.0 - 0.6*t);
  float al = 1.0 - smoothstep(0.65, 1.0, t);
  return vec3(t, sc, al);
}
vec3 piecePos(vec3 p, vec3 c, vec3 n, vec4 sd, vec3 st){
  float t = st.x;
  vec3 q = (p - c)*st.y;
  vec3 ax = normalize(vec3(sd.w - 0.5, sd.x - 0.5, sd.y - 0.3) + 1e-3);
  q = rotA(ax, t*uSpin*(3.0 + 6.0*sd.w)*(sd.z > 0.5 ? 1.0 : -1.0))*q;
  vec3 rnd = normalize(vec3(sd.y, sd.z, sd.w) - 0.5 + 1e-3);
  vec3 wd = uWind;
  if(uBoth > 0.5 && dot(c, uSide) < 0.0) wd.xz = -wd.xz;   // each side flies away on its own side
  vec3 fly = (wd*1.6 + n*0.55 + rnd*0.45)*t*uScatter*(1.0 + 0.8*uKick);
  fly += vec3(sin(uTime*0.7 + sd.x*9.0), cos(uTime*0.5 + sd.y*9.0), sin(uTime*0.6 + sd.z*9.0))*0.08*t;
  fly.y += t*t*0.25*(sd.w - 0.3);
  return c + q + fly + n*0.03*uKick*(1.0 - t);
}
`;
const VS = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aC; layout(location=2) in vec3 aN; layout(location=3) in vec4 aS; layout(location=4) in vec3 aB; layout(location=5) in vec3 aCol;
${PIECE}
out vec3 vW; out vec3 vB; out float vA; out float vT; out vec4 vS; out vec3 vCol;
void main(){
  vec3 st = pieceState(aC, aS);
  vec3 w = piecePos(aPos, aC, aN, aS, st);
  vW = w; vB = aB; vA = st.z; vT = st.x; vS = aS; vCol = aCol;
  gl_Position = uVP*vec4(w, 1.0);
}`;
// voxels: one small cube per triangle, snapped to a grid; gl_VertexID 0..35 builds the cube
const VOX_VS = `#version 300 es
layout(location=1) in vec3 aC; layout(location=2) in vec3 aN; layout(location=3) in vec4 aS; layout(location=5) in vec3 aCol;
${PIECE}
out vec3 vW; out vec3 vB; out float vA; out float vT; out vec4 vS; out vec3 vCN; out vec3 vCol;
const vec3 CN[6] = vec3[6](vec3(1,0,0), vec3(-1,0,0), vec3(0,1,0), vec3(0,-1,0), vec3(0,0,1), vec3(0,0,-1));
void main(){
  int f = gl_VertexID/6, k = gl_VertexID - f*6;
  int ki = k == 0 ? 0 : k == 1 ? 1 : k == 2 ? 2 : k == 3 ? 0 : k == 4 ? 2 : 3;
  vec3 n = CN[f];
  vec3 u = abs(n.x) > 0.5 ? vec3(0,1,0) : vec3(1,0,0); vec3 v = cross(n, u);
  vec2 cr = ki == 0 ? vec2(-1,-1) : ki == 1 ? vec2(1,-1) : ki == 2 ? vec2(1,1) : vec2(-1,1);
  vec3 lp = (n + u*cr.x + v*cr.y)*0.5;
  vec3 c = floor(aC/uVox + 0.5)*uVox;
  vec3 st = pieceState(c, aS);
  vec3 p = c + lp*uVox*0.92;
  vec3 w = piecePos(p, c, aN, aS, st);
  vW = w; vB = vec3(abs(cr.x), abs(cr.y), 0.0); vA = st.z; vT = st.x; vS = aS;
  vCN = n; vCol = aCol;
  gl_Position = uVP*vec4(w, 1.0);
}`;
const FS = `#version 300 es
precision highp float;
in vec3 vW; in vec3 vB; in float vA; in float vT; in vec4 vS; in vec3 vCol;
out vec4 fragColor;
uniform int uStyle; uniform vec3 uEye, uLight, uTint0; uniform float uEdges, uBright, uVoxMode, uLevel;
void main(){
  vec3 uTint = uTint0*vCol;
  if(vA < 0.01) discard;
  vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
  vec3 V = normalize(uEye - vW);
  if(dot(n, V) < 0.0) n = -n;
  float dif = max(dot(n, uLight), 0.0);
  float rim = pow(1.0 - max(dot(n, V), 0.0), 3.0);
  float spec = pow(max(dot(reflect(-uLight, n), V), 0.0), 24.0);
  // edges from barycentric coordinates (voxels: the cube face border)
  vec3 fw = fwidth(vB);
  float e;
  if(uVoxMode > 0.5){ vec2 b = vB.xy; vec2 d2 = (1.0 - b)/max(fwidth(b), 1e-4); e = 1.0 - smoothstep(0.5, 1.5, min(d2.x, d2.y)); }
  else { vec3 d3 = vB/max(fw, 1e-4); e = 1.0 - smoothstep(0.4, 1.4, min(d3.x, min(d3.y, d3.z))); }
  vec3 col; float a = vA;
  float shade = (0.12 + 0.88*dif)*uBright;
  if(uStyle == 0){            // low-poly: flat grey facets, thin dark seams
    col = uTint*(shade + spec*0.35 + rim*0.15);
    col = mix(col, col*0.25, e*uEdges);
    col *= 1.0 - 0.25*vT;                                     // flying pieces a bit darker
  } else if(uStyle == 1){     // wireframe: bright edges, dark glassy faces
    col = uTint*(shade*0.18 + rim*0.1) + uTint*e*(0.35 + 0.9*uEdges)*(0.6 + 0.6*dif + 0.4*uLevel);
  } else if(uStyle == 2){     // glowing grid: additive lines + bright vertices
    float vtx = smoothstep(0.86, 0.97, max(vB.x, max(vB.y, vB.z)));
    float fac = max(dot(n, V), 0.0);
    col = uTint*(e*(0.6 + 1.0*uEdges) + vtx*1.6)*(0.3 + 0.9*fac)*(0.6 + 0.5*dif + 0.4*uLevel)*uBright;
    a *= max(max(col.r, max(col.g, col.b)), 0.0);
  } else {                    // voxels
    col = uTint*(shade + spec*0.25) ;
    col = mix(col, col*0.35, e*uEdges*0.8);
    // a few coloured cubes among the flying ones (like the reference)
    if(vT > 0.05 && vS.w > 0.93) col = mix(col, vS.x > 0.5 ? vec3(1.0, 0.55, 0.15) : vec3(0.3, 0.8, 1.0), 0.8);
  }
  a *= smoothstep(-1.9, -1.25, vW.y);                        // pieces falling far below fade out
  fragColor = vec4(col*a, a);
}`;
const BLIT_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 fragColor; uniform sampler2D uTex;
void main(){ vec4 c = texture(uTex, vUv); fragColor = c; }`;

export class FaceShatter {
  constructor(gl, FULLSCREEN_VS) {
    this.gl = gl;
    this.prog = new Program(gl, VS, FS, 'face');
    this.vox = new Program(gl, VOX_VS, FS, 'face-vox');
    this.blit = new Program(gl, FULLSCREEN_VS, BLIT_FS, 'face-blit');
    this.vao = gl.createVertexArray();
    this.buf = gl.createBuffer();
    this.detail = -1;
    this.fb = null;
  }
  _mesh(detail, mi = MODEL_FACE) {
    // another model: decimated to about as many pieces as the face has at this detail, loaded in the background
    let other = null;
    if (mi !== MODEL_FACE) {
      const k = mi + ':' + detail;
      this.others ||= {};
      if (!this.others[k]) { this.others[k] = 'loading'; loadModelLite(mi, [900, 2400, 6000][detail]).then((m) => { this.others[k] = standIn(m); }).catch((e) => { this.error = e.message; }); }
      if (this.others[k] === 'loading') { if (this.detail !== -1) return; mi = MODEL_FACE; }   // nothing yet: the face meanwhile
      else other = this.others[k];
    }
    const key = detail + ':' + mi;
    if (key === this.detail) return;
    const gl = this.gl;
    const m = buildMesh(detail, other);
    this.count = m.count; this.tris = m.tris; this.detail = key;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, m.data, gl.STATIC_DRAW);
    const S = 19 * 4;
    const at = (loc, n, off, div = 0) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, S, off * 4); gl.vertexAttribDivisor(loc, div); };
    at(0, 3, 0); at(1, 3, 3); at(2, 3, 6); at(3, 4, 9); at(4, 3, 13); at(5, 3, 16);
    gl.bindVertexArray(null);
    // voxel instances: one per triangle (its first vertex carries centroid / normal / seed) -> stride of 3 vertices
    if (!this.vvao) { this.vvao = gl.createVertexArray(); }
    gl.bindVertexArray(this.vvao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    const S3 = S * 3;
    for (const [loc, n, off] of [[1, 3, 3], [2, 3, 6], [3, 4, 9], [5, 3, 16]]) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, S3, off * 4); gl.vertexAttribDivisor(loc, 1); }
    gl.bindVertexArray(null);
  }
  _target(w, h) {
    const gl = this.gl;
    if (this.fb && this.fb.w === w && this.fb.h === h) return this.fb;
    if (this.fb) { gl.deleteTexture(this.fb.tex); gl.deleteRenderbuffer(this.fb.depth); gl.deleteFramebuffer(this.fb.fb); }
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const depth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    this.fb = { tex, depth, fb, w, h };
    return this.fb;
  }

  // prm: style, orbit, turn, tilt, zoom, break, side, scatter, cycle, spin, rough, detail, edges, light, hue, sat, bright, react
  step(prm, a, dt, time, quad, target, hsv) {
    const gl = this.gl;
    if (this.error) throw new Error(this.error);
    this._mesh(Math.max(0, Math.min(2, Math.round(prm.detail))), Math.max(0, Math.min(MODEL_NAMES.length - 1, Math.round(prm.model ?? MODEL_FACE))));
    const w = target.w, h = target.h;
    const T = this._target(w, h);
    // camera orbiting the head
    const yaw = (prm.autoRot >= 0.5 ? prm.orbit : 0) + prm.turn * Math.PI * 2, pitch = prm.tilt * 0.6, dist = 4.6 / Math.max(0.2, prm.zoom);
    const tgt = [0, 0, 0.1];
    const eye = [tgt[0] + Math.sin(yaw) * Math.cos(pitch) * dist, tgt[1] + Math.sin(pitch) * dist, tgt[2] + Math.cos(yaw) * Math.cos(pitch) * dist];
    const VP = mul(perspective(0.62, w / h, 0.1, 50), lookAt(eye, tgt, [0, 1, 0]));
    const R = prm.react ?? 1;
    const kick = Math.exp(-(a.kickT ?? 9) * 6) * R;
    const sa = prm.side * Math.PI * 2;
    const side = [Math.sin(sa), 0.15, Math.cos(sa)].map((x, i, v) => x / Math.hypot(...v));
    const wind = [Math.sin(sa) * 1.0, 0.1, Math.cos(sa) * 0.6 - 0.2];
    const la = prm.light * Math.PI * 2;
    const L = [Math.sin(la) * 0.8, 0.55, Math.cos(la) * 0.8].map((x, i, v) => x / Math.hypot(...v));
    const tint = hsv(prm.hue, prm.sat, 1);
    const style = Math.round(prm.style);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.fb);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0); gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    if (style === 2) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false); }
    else { gl.disable(gl.BLEND); gl.depthMask(true); }
    const vox = style === 3;
    const p = vox ? this.vox : this.prog;
    p.use();
    gl.uniformMatrix4fv(p.u('uVP'), false, VP);
    p.f1('uTime', time).f1('uBreak', Math.min(1, prm.break + kick * 0.08)).f1('uScatter', prm.scatter).f1('uCycle', prm.cycle).f1('uSpin', prm.spin)
      .f1('uRough', prm.rough).f1('uBoth', prm.both ?? 0).f1('uKick', kick).f1('uVox', [0.06, 0.042, 0.03][this.detail])
      .v3('uSide', side).v3('uWind', wind).v3('uEye', eye).v3('uLight', L).v3('uTint0', tint)
      .f1('uEdges', prm.edges).f1('uBright', (prm.bright ?? 1) * (1 + 0.25 * (a.bass || 0) * R)).f1('uVoxMode', vox ? 1 : 0).f1('uLevel', (a.level || 0) * R)
      .i1('uStyle', style);
    if (vox) { gl.bindVertexArray(this.vvao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, this.tris); }
    else { gl.bindVertexArray(this.vao); gl.drawArrays(gl.TRIANGLES, 0, this.count); }
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND);
    // into the layer's buffer
    target.bind();
    this.blit.use().tex('uTex', 0, T.tex);
    quad.draw();
  }
  dispose() {
    const gl = this.gl;
    gl.deleteBuffer(this.buf); gl.deleteVertexArray(this.vao); if (this.vvao) gl.deleteVertexArray(this.vvao);
    if (this.fb) { gl.deleteTexture(this.fb.tex); gl.deleteRenderbuffer(this.fb.depth); gl.deleteFramebuffer(this.fb.fb); }
    this.prog.dispose(); this.vox.dispose(); this.blit.dispose();
  }
}

// column-major 4x4 helpers
function perspective(fy, asp, n, f) { const t = 1 / Math.tan(fy / 2); return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]); }
function lookAt(e, c, up) {
  const z = norm([e[0] - c[0], e[1] - c[1], e[2] - c[2]]), x = norm(cross(up, z)), y = cross(z, x);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1]);
}
function mul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; }
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };

const O = (key, label, opts, value = 0) => ({ key, label, min: 0, max: opts.length - 1, value, int: true, options: opts.map((o, i) => [i, o]) });
export const FACE_GENERATOR = {
  id: 'face', name: 'Shattering Face (3D)', particles: true, onBlack: true,
  params: [
    O('model', 'Model', MODEL_NAMES, MODEL_FACE),
    O('style', 'Look', ['Low-poly', 'Wireframe', 'Glowing grid', 'Voxels'], 0),
    { key: 'break', label: 'Break amount', min: 0, max: 1, value: 0.3 },
    { key: 'side', label: 'Break side', min: 0, max: 1, value: 0.75, motion: true },
    O('both', 'Break from', ['One side', 'Both sides'], 0),
    { key: 'scatter', label: 'Scatter distance', min: 0, max: 3, value: 1 },
    { key: 'cycle', label: 'Rebuild speed (pieces fly off, new ones grow)', min: 0, max: 2, value: 0.25, integrate: true },
    { key: 'spin', label: 'Piece tumble', min: 0, max: 2, value: 1 },
    { key: 'rough', label: 'Ragged break edge', min: 0, max: 1, value: 0.6 },
    O('autoRot', 'Auto rotate', ['Off (head stays still)', 'On'], 0),
    { key: 'orbit', label: 'Auto rotate speed', min: -1, max: 1, value: 0.03, integrate: true },
    { key: 'turn', label: 'Turn (camera angle)', min: 0, max: 1, value: 0.985, motion: true },
    { key: 'tilt', label: 'Camera tilt', min: -1, max: 1, value: 0.05 },
    { key: 'zoom', label: 'Zoom', min: 0.4, max: 2.5, value: 1 },
    O('detail', 'Detail (piece size)', ['Big pieces', 'Medium', 'Fine'], 1),
    { key: 'edges', label: 'Edge lines', min: 0, max: 1, value: 0.35 },
    { key: 'light', label: 'Light angle', min: 0, max: 1, value: 0.04, motion: true },
    { key: 'bright', label: 'Brightness', min: 0.2, max: 2, value: 1 },
    { key: 'hue', label: 'Hue', min: 0, max: 1, value: 0.6 },
    { key: 'sat', label: 'Saturation', min: 0, max: 1, value: 0 },
    { key: 'react', label: 'Audio react', min: 0, max: 2, value: 1 },
  ],
  frag: 'void main(){ fragColor = vec4(0.0); }',
};
