// 3D Object Engine: one engine for every 3D model (the library's and the ones you import). Any model can
//  - break into shards (Voronoi pieces of adjustable size, or single triangles = dust) that fly apart, spin, fall
//    and re-form: by hand, on the kick, breathing with the music, or a full explosion with gravity
//  - grow a relief (noise displacement along the surface, pulsing with the bass)
//  - turn into particles sampled on its surface, dissolve into them (a sweep across the model), and leave particle
//    trails that follow the object as it moves
//  - be drawn as shaded, chrome, glass / x-ray, wireframe, its own colours, toon or hologram
import { Program, FULLSCREEN_VS, FBO } from './gl.js';
import { loadModel, loadModelLite, MODEL_NAMES, modelPose, animDuration } from './models3d.js';

const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0, extra = {}) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]), ...extra });

const NOISE = `
float h13(vec3 p){ p = fract(p*0.3183099 + 0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x + p.y + p.z)); }
float vn3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0 - 2.0*f);
  return mix(mix(mix(h13(i), h13(i + vec3(1,0,0)), f.x), mix(h13(i + vec3(0,1,0)), h13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h13(i + vec3(0,0,1)), h13(i + vec3(1,0,1)), f.x), mix(h13(i + vec3(0,1,1)), h13(i + vec3(1,1,1)), f.x), f.y), f.z); }
float fbm3(vec3 p){ return vn3(p)*0.55 + vn3(p*2.03 + 1.7)*0.3 + vn3(p*4.1 + 3.1)*0.15; }
vec3 flow(vec3 p, float t){ return vec3(fbm3(p + vec3(0.0, t, 0.0)), fbm3(p + vec3(5.2, 1.3, t)), fbm3(p + vec3(t, 9.1, 2.7))) - 0.5; }
mat3 axisRot(vec3 a, float ang){ float c = cos(ang), s = sin(ang), k = 1.0 - c;
  return mat3(c + a.x*a.x*k, a.y*a.x*k + a.z*s, a.z*a.x*k - a.y*s, a.x*a.y*k - a.z*s, c + a.y*a.y*k, a.z*a.y*k + a.x*s, a.x*a.z*k + a.y*s, a.y*a.z*k - a.x*s, c + a.z*a.z*k); }
`;

// the mesh as separate triangles: each knows its piece (centre + random numbers) and its corner (barycentric)
const MESH_VS = `#version 300 es
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec3 aC; layout(location=3) in vec4 aR;
layout(location=4) in vec4 aCol; layout(location=5) in vec3 aB; layout(location=6) in vec2 aVid;
uniform mat4 uM, uVP; uniform float uTime, uRelief, uRScale, uShat, uDist, uSpin, uShrink, uGrav, uSweep, uSweepW, uDissolve;
out vec3 vN, vW, vB, vL; out vec4 vCol; out float vPiece, vCut;
${NOISE}
// an animated model: its current pose in float textures (position, normal; piece centres), read by vertex index
uniform highp sampler2D uPoseP, uPoseN, uPoseC; uniform int uPose, uPoseW;
vec3 pf(highp sampler2D s, float i){ int k = int(i + 0.5); return texelFetch(s, ivec2(k % uPoseW, k / uPoseW), 0).xyz; }
void main(){
  vec3 p = aP, n = aN, C = aC;
  if(uPose == 1){ p = pf(uPoseP, aVid.x); n = pf(uPoseN, aVid.x); C = pf(uPoseC, aVid.y); }
  vec3 p0 = p;
  // relief along the surface
  float d = (fbm3(p*uRScale + vec3(0.0, uTime*0.4, 0.0)) - 0.45)*uRelief;
  p += n*d;
  // shards fly from the centre, spin around their own centre, shrink and fall
  float s = uShat*(0.55 + 0.9*aR.w);
  if(s > 0.0){
    vec3 dir = normalize(C*1.2 + (aR.xyz - 0.5)*0.9 + vec3(0.0, 0.15, 0.0));
    mat3 R = axisRot(normalize(aR.zxy - 0.5 + 1e-3), s*uSpin*6.0*(aR.x - 0.3));
    vec3 c = C + n*d;
    p = c + R*(p - c)*max(0.0, 1.0 - uShrink*s) + dir*s*uDist - vec3(0.0, 1.0, 0.0)*s*s*uGrav;
    n = R*n;
  }
  // dissolve sweep (bottom to top): the surface ahead of the sweep is cut away (particles take over)
  vCut = (C.y + (aR.y - 0.5)*uSweepW) - (uSweep*2.4 - 1.2);
  vec4 w = uM*vec4(p, 1.0);
  vW = w.xyz; vN = mat3(uM)*n; vB = aB; vCol = aCol; vPiece = aR.w; vL = p0;
  gl_Position = uVP*w;
}`;
const MESH_FS = `#version 300 es
precision highp float;
in vec3 vN, vW, vB, vL; in vec4 vCol; in float vPiece, vCut; out vec4 o;
uniform vec3 uCam, uTint, uRimC; uniform float uLook, uPieceCol, uWire, uTime, uFlash, uDissolve, uScan, uAlphaLook;
// scan lines: axis (or radial), up to 8 lines with their positions and directions of travel, a mode, width, softness, tail
uniform vec3 uScanAx, uScanC, uObjC; uniform float uScanRadial, uScanMode, uScanW, uScanSoft, uScanTrail, uScanFreq, uScanPh, uScanWorld; uniform int uScanN;
uniform float uScanPos[8], uScanSgn[8]; uniform float uScanCut;
vec3 hsv(vec3 c){ vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0/3.0, 1.0/3.0))*6.0 - 3.0); return c.z*mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y); }
vec3 env(vec3 r){ float b = sin(r.y*5.0 + atan(r.z, r.x)*2.0); vec3 c = mix(vec3(0.05, 0.06, 0.08), vec3(0.85, 0.9, 1.0), smoothstep(-0.2, 0.9, r.y));
  c += vec3(1.0)*smoothstep(0.96, 1.0, abs(b))*0.6; return c; }
float scanLine(float d){   // d = signed distance to the line, in model units (> 0 = ahead of it)
  float w = max(uScanW, 1e-4), core = 1.0 - smoothstep(w*(1.0 - uScanSoft*0.95), w, abs(d));
  float tail = d < 0.0 && uScanTrail > 0.0 ? exp(d/(uScanTrail*0.5))*0.55 : 0.0;
  return max(core, tail);
}
void main(){
  if(uDissolve > 0.0 && vCut < 0.0) discard;
  // ---- scan lines (strength, cut-away modes)
  float scan = 0.0;
  if(uScan > 0.0){
    vec3 P = uScanWorld > 0.5 ? vW - uObjC : vL;
    float co = uScanRadial > 0.5 ? (length(P)*2.0 - 1.35)*uScanRadial : uScanRadial < -0.5 ? 1.35 - length(P)*2.0 : dot(P, uScanAx);
    int mode = int(uScanMode + 0.5);
    if(mode == 4){ float q = co*uScanFreq*0.5 - uScanPh; float d = (fract(q) - 0.5)/(uScanFreq*0.5); scan = scanLine(-d); }
    else {
      float nearest = 1e9;
      for(int i = 0; i < 8; i++){ if(i >= uScanN) break; float d = (co - uScanPos[i])*uScanSgn[i]; scan = max(scan, scanLine(d)); nearest = min(nearest, abs(d)); }
      float d0 = (co - uScanPos[0])*uScanCut;
      if(mode == 1 && d0 > 0.0) discard;                     // reveal: only what the line has passed exists
      if(mode == 2 && d0 < 0.0) discard;                     // erase: what the line has passed is gone
      if(mode == 3 && nearest > uScanW*1.5) discard;         // slice: only the bands
    }
  }
  vec3 n = normalize(vN), v = normalize(uCam - vW);
  if(dot(n, v) < 0.0) n = -n;
  float ndv = max(dot(n, v), 0.0), fr = pow(1.0 - ndv, 3.0);
  vec3 L = normalize(vec3(0.5, 0.8, 0.6)), L2 = normalize(vec3(-0.8, 0.2, -0.4));
  float dif = max(dot(n, L), 0.0), dif2 = max(dot(n, L2), 0.0);
  vec3 r = reflect(-v, n);
  vec3 base = uTint;
  if(uPieceCol > 0.0) base = mix(base, hsv(vec3(fract(vPiece*7.13), 0.75, 1.0)), uPieceCol);
  int look = int(uLook + 0.5);
  vec3 c; float a = 1.0;
  float edge = min(min(vB.x, vB.y), vB.z); float wire = 1.0 - smoothstep(0.0, fwidth(edge)*1.5*uWire, edge);
  if(look == 0){ c = base*(0.08 + dif*0.85 + dif2*0.25) + vec3(1.0)*pow(max(dot(r, L), 0.0), 40.0)*0.4 + uRimC*fr*0.8; }
  else if(look == 1){ c = env(r)*mix(vec3(1.0), base, 0.5)*(0.6 + fr) + uRimC*fr*0.5; }
  else if(look == 2){ c = base*(fr*1.4 + 0.06) + uRimC*fr*0.6; a = clamp(fr*1.2 + 0.08, 0.0, 1.0); }
  else if(look == 3){ c = base*wire*0.55 + base*0.015; a = max(wire*0.5, 0.015); }
  else if(look == 4){ c = vCol.rgb*mix(vec3(1.0), base, 0.15)*(0.25 + dif*0.8 + dif2*0.2) + vec3(1.0)*pow(max(dot(r, L), 0.0), 50.0)*0.25 + uRimC*fr*0.4; }
  else if(look == 5){ float t = dif > 0.55 ? 1.0 : dif > 0.2 ? 0.55 : 0.18; c = base*t + vec3(1.0)*step(0.7, fr)*0.6; }
  else if(look == 7){ c = vec3(0.0); a = 0.0; }
  else { float sl = 0.5 + 0.5*sin(vW.y*120.0 - uTime*6.0); c = base*(fr*1.5 + 0.12 + 0.25*sl) + base*wire*0.6; a = clamp(fr + 0.2 + 0.2*sl, 0.0, 1.0); }
  if(look != 3) c += base*wire*uWire*0.8*step(0.01, uWire);
  // a scan line sweeping over the object
  if(uScan > 0.0){ float k = clamp(scan*uScan, 0.0, 1.0); c = mix(c, uScanC*1.4, k*0.8) + uScanC*scan*uScan*0.7; a = max(a, k); }
  // the dissolve edge glows
  if(uDissolve > 0.0) c += uRimC*exp(-vCut*25.0)*2.0;
  c *= 1.0 + uFlash;
  o = vec4(c*a, a);
}`;

// wire traces: light pulses running along paths over the mesh edges. Each segment is an instance (A -> B, its
// arc position on the path, the path's random numbers); a screen-space quad gives it a width in pixels.
const TRACE_VS = `#version 300 es
layout(location=0) in vec3 aA; layout(location=1) in vec3 aB; layout(location=2) in vec3 aNA; layout(location=3) in vec3 aNB;
layout(location=4) in vec2 aS; layout(location=5) in vec4 aR; layout(location=6) in vec2 aIdx;
uniform mat4 uM, uVP; uniform vec2 uRes; uniform float uWidth, uTime, uRelief, uRScale, uLift;
out float vS, vSide; out vec4 vR;
${NOISE}
// an animated model: its current pose in float textures (position, normal; piece centres), read by vertex index
uniform highp sampler2D uPoseP, uPoseN, uPoseC; uniform int uPose, uPoseW;
vec3 pf(highp sampler2D s, float i){ int k = int(i + 0.5); return texelFetch(s, ivec2(k % uPoseW, k / uPoseW), 0).xyz; }

vec3 disp(vec3 p, vec3 n){ float d = (fbm3(p*uRScale + vec3(0.0, uTime*0.4, 0.0)) - 0.45)*uRelief; return p + n*(d + uLift); }
void main(){
  int k = gl_VertexID % 6;
  float e = (k == 1 || k == 2 || k == 4) ? 1.0 : 0.0;
  float side = (k == 0 || k == 1 || k == 3) ? -1.0 : 1.0;
  vec3 A = aA, B = aB, NA = aNA, NB = aNB;
  if(uPose == 1){ A = pf(uPoseP, aIdx.x); B = pf(uPoseP, aIdx.y); NA = pf(uPoseN, aIdx.x); NB = pf(uPoseN, aIdx.y); }
  vec4 ca = uVP*(uM*vec4(disp(A, NA), 1.0)), cb = uVP*(uM*vec4(disp(B, NB), 1.0));
  vec2 sa = ca.xy/max(ca.w, 1e-4), sb = cb.xy/max(cb.w, 1e-4);
  vec2 dv = (sb - sa)*uRes; float l = length(dv); vec2 dir = l > 1e-5 ? dv/l : vec2(1.0, 0.0), nrm = vec2(-dir.y, dir.x);
  vec4 c = e < 0.5 ? ca : cb;
  c.xy += (nrm*side + dir*(e*2.0 - 1.0)*0.5)*uWidth/uRes*c.w;
  vS = mix(aS.x, aS.y, e); vSide = side; vR = aR;
  gl_Position = c;
}`;
const TRACE_FS = `#version 300 es
precision highp float;
in float vS, vSide; in vec4 vR; out vec4 o;
uniform float uT, uSpeed, uSpeedVar, uTrail, uPulses, uPathVis, uHead, uBright, uColMode, uKickHead, uKickTrail, uHalo, uHueT;
uniform vec3 uC1, uC2;
vec3 hsv(vec3 c){ vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0/3.0, 1.0/3.0))*6.0 - 3.0); return c.z*mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y); }
void main(){
  float spd = uSpeed*(1.0 + (vR.x - 0.5)*2.0*uSpeedVar);
  float tr = max(uTrail, 0.005), b = 0.0, hd = 0.0;
  int n = int(uPulses + 0.5);
  for(int i = 0; i < 6; i++){
    if(i >= n) break;
    float head = fract(uT*spd + vR.y + float(i)/float(n))*(1.0 + tr);
    float d = head - vS;
    if(d >= 0.0 && d <= tr){ float x = 1.0 - d/tr; b = max(b, x*x); }
    hd = max(hd, exp(-d*d/(tr*tr*0.004 + 1e-5)));
  }
  if(uKickHead >= 0.0){ float d = uKickHead - vS; if(d >= 0.0 && d <= uKickTrail){ float x = 1.0 - d/uKickTrail; b = max(b, x*x*1.4); hd = max(hd, exp(-d*d*4000.0)); } }
  float prof = uHalo > 0.5 ? exp(-vSide*vSide*2.5) : 1.0 - smoothstep(0.55, 1.0, abs(vSide));
  int cm = int(uColMode + 0.5);
  vec3 col = cm == 0 ? uC1 : cm == 1 ? hsv(vec3(vR.z, 0.8, 1.0)) : cm == 2 ? mix(uC2, uC1, b) : hsv(vec3(fract(vS*1.5 + uHueT), 0.85, 1.0));
  float v = b + hd*uHead + uPathVis*0.15;
  o = vec4(col*v*uBright*prof, min(1.0, v*prof)*0.6);
}`;

// surface particles: dissolve, swarm / drift, trails that follow the object (drawn with older matrices)
const PT_VS = `#version 300 es
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec4 aR; layout(location=3) in vec4 aCol;
layout(location=4) in vec3 aVi; layout(location=5) in vec2 aUV;
uniform mat4 uM, uVP; uniform float uTime, uSize, uDrift, uSweep, uSweepW, uDissolve, uRelief, uRScale, uTrail, uRes, uLive, uShat, uDist, uGrav;
out vec4 vCol; out float vA;
${NOISE}
// an animated model: its current pose in float textures (position, normal; piece centres), read by vertex index
uniform highp sampler2D uPoseP, uPoseN, uPoseC; uniform int uPose, uPoseW;
vec3 pf(highp sampler2D s, float i){ int k = int(i + 0.5); return texelFetch(s, ivec2(k % uPoseW, k / uPoseW), 0).xyz; }
void main(){
  vec3 p = aP, nn = aN;
  if(uPose == 1){ float w = 1.0 - aUV.x - aUV.y;
    p = pf(uPoseP, aVi.x)*w + pf(uPoseP, aVi.y)*aUV.x + pf(uPoseP, aVi.z)*aUV.y;
    nn = pf(uPoseN, aVi.x)*w + pf(uPoseN, aVi.y)*aUV.x + pf(uPoseN, aVi.z)*aUV.y; }
  float d = (fbm3(p*uRScale + vec3(0.0, uTime*0.4, 0.0)) - 0.45)*uRelief;
  p += nn*d;
  // the particles ride along with the shards
  float s = uShat*(0.55 + 0.9*aR.w);
  vec3 dir = normalize(p*1.2 + (aR.xyz - 0.5)*0.9 + vec3(0.0, 0.15, 0.0));
  p += dir*s*uDist - vec3(0.0, 1.0, 0.0)*s*s*uGrav;
  // free particles: drift away on a flow field (more where the dissolve sweep has passed)
  float cut = (p.y + (aR.y - 0.5)*uSweepW) - (uSweep*2.4 - 1.2);
  float freeA = uDrift + (uDissolve > 0.0 ? clamp(-cut*2.0, 0.0, 1.0)*uDissolve : 0.0);
  float age = fract(aR.z + uTime*0.15);
  vec3 off = flow(p*1.7 + aR.xyz*3.0, uTime*0.3)*2.5 + vec3(0.0, 0.6, 0.0)*age;
  p += off*freeA*(0.3 + age);
  vec4 w = uM*vec4(p, 1.0);
  gl_Position = uVP*w;
  float fade = (uDissolve > 0.0 ? (cut < 0.0 ? 1.0 - age*clamp(freeA, 0.0, 1.0) : uLive) : 1.0)*(1.0 - uTrail);
  vA = fade;
  vCol = aCol;
  gl_PointSize = clamp(uSize*uRes*0.0016/max(gl_Position.w, 0.1)*(0.6 + aR.x), 1.0, 12.0);
}`;
const PT_FS = `#version 300 es
precision highp float;
in vec4 vCol; in float vA; out vec4 o;
uniform vec3 uTint; uniform float uUseCol, uBright;
void main(){
  vec2 q = gl_PointCoord*2.0 - 1.0; float r = dot(q, q); if(r > 1.0) discard;
  float g = exp(-r*3.0);
  vec3 c = mix(uTint, vCol.rgb, uUseCol)*uBright;
  o = vec4(c*g*vA, g*vA);
}`;
const COMP_FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uTex; uniform vec2 uRes; uniform float uGlow, uBright, uBg; uniform vec3 uBgC;
void main(){
  vec4 c = texture(uTex, vUv);
  vec3 g = vec3(0.0); vec2 px = 1.0/uRes;
  for(int i = 0; i < 12; i++){ float a = float(i)*0.5236; vec2 d = vec2(cos(a), sin(a));
    g += texture(uTex, vUv + d*px*6.0).rgb + texture(uTex, vUv + d*px*16.0).rgb*0.7; }
  g /= 20.0;
  vec3 col = c.rgb*uBright + g*uGlow;
  vec3 bg = uBgC*uBg*(1.0 - length(vUv - 0.5)*0.9);
  float al = clamp(c.a + dot(g, vec3(0.33))*uGlow, 0.0, 1.0);
  o = vec4(col + bg*(1.0 - al), max(al, step(0.001, uBg)));
}`;

function persp(fov, asp, n, f) { const t = 1 / Math.tan(fov / 2); return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]; }
function mul(a, b) { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; }
function rotY(t) { const c = Math.cos(t), s = Math.sin(t); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; }
function rotX(t) { const c = Math.cos(t), s = Math.sin(t); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; }
function rotZ(t) { const c = Math.cos(t), s = Math.sin(t); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; }
function trans(x, y, z, k = 1) { return [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, x, y, z, 1]; }
const hsv0 = (h, s, v) => [5, 3, 1].map((n) => { const q = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(q, 4 - q, 1)); });
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }

// split the mesh into pieces: Voronoi cells around K seeds (a grid speeds up the nearest-seed search)
function pieces(V, F, K) {
  const nt = F.length / 3, cen = new Float32Array(nt * 3);
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) cen[t * 3 + k] = (V[F[t * 3] * 3 + k] + V[F[t * 3 + 1] * 3 + k] + V[F[t * 3 + 2] * 3 + k]) / 3;
  const piece = new Int32Array(nt);
  if (K >= nt) { for (let t = 0; t < nt; t++) piece[t] = t; return { piece, n: nt, cen }; }
  const r = rng(K * 7919 + nt), seeds = new Float32Array(K * 3);
  for (let k = 0; k < K; k++) { const t = Math.floor(r() * nt); seeds.set(cen.subarray(t * 3, t * 3 + 3), k * 3); }
  const cell = Math.max(0.02, 2.4 / Math.cbrt(K)), grid = new Map(), key = (x, y, z) => x * 73856093 ^ y * 19349663 ^ z * 83492791;
  for (let k = 0; k < K; k++) { const g = key(Math.floor(seeds[k * 3] / cell), Math.floor(seeds[k * 3 + 1] / cell), Math.floor(seeds[k * 3 + 2] / cell)); (grid.get(g) || grid.set(g, []).get(g)).push(k); }
  for (let t = 0; t < nt; t++) {
    const x = cen[t * 3], y = cen[t * 3 + 1], z = cen[t * 3 + 2], gx = Math.floor(x / cell), gy = Math.floor(y / cell), gz = Math.floor(z / cell);
    let best = 0, bd = 1e9;
    for (let rad = 1; rad <= 3 && bd === 1e9; rad++) for (let a = -rad; a <= rad; a++) for (let b = -rad; b <= rad; b++) for (let c = -rad; c <= rad; c++) {
      const l = grid.get(key(gx + a, gy + b, gz + c)); if (!l) continue;
      for (const k of l) { const d = (seeds[k * 3] - x) ** 2 + (seeds[k * 3 + 1] - y) ** 2 + (seeds[k * 3 + 2] - z) ** 2; if (d < bd) { bd = d; best = k; } }
    }
    if (bd === 1e9) for (let k = 0; k < K; k++) { const d = (seeds[k * 3] - x) ** 2 + (seeds[k * 3 + 1] - y) ** 2 + (seeds[k * 3 + 2] - z) ** 2; if (d < bd) { bd = d; best = k; } }
    piece[t] = best;
  }
  return { piece, n: K, cen };
}

// random walks over the mesh edges -> wire paths. mode: 0 random, 1 straight, 2 circuit (axis-aligned turns),
// 3 climb up, 4 rings around. Returns per segment A, B, normals, arc positions (0..1 along its path) and random numbers.
function buildPaths(V, F, N, count, len, mode, seed) {
  const nv = V.length / 3, deg = new Int32Array(nv + 1);
  for (let i = 0; i < F.length; i += 3) for (let j = 0; j < 3; j++) { deg[F[i + j]] += 2; }
  const off = new Int32Array(nv + 1); for (let i = 0; i < nv; i++) off[i + 1] = off[i] + deg[i];
  const fill = off.slice(0, nv), adj = new Int32Array(off[nv]);
  for (let i = 0; i < F.length; i += 3) for (let j = 0; j < 3; j++) { const a = F[i + j], b = F[i + (j + 1) % 3]; adj[fill[a]++] = b; adj[fill[b]++] = a; }
  const r = rng(seed * 2654435761 + count * 97 + len * 13 + mode);
  const segs = [];
  const AX = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  for (let p = 0, tries = 0; p < count && tries < count * 4; tries++) {
    let cur = Math.floor(r() * nv); if (off[cur + 1] === off[cur]) continue;
    const vis = new Set([cur]), path = [cur];
    let dir = null, axis = null;
    const ring = Math.sign(r() - 0.5) || 1;
    for (let st = 0; st < len; st++) {
      let best = -1, bs = -1e9;
      const cx = V[cur * 3], cy = V[cur * 3 + 1], cz = V[cur * 3 + 2];
      if (mode === 2 && (axis === null || r() < 0.12)) { let na; do { na = AX[Math.floor(r() * 6)]; } while (axis && Math.abs(na[0] * axis[0] + na[1] * axis[1] + na[2] * axis[2]) > 0.5); axis = na; }
      let tx = 0, tz = 0; if (mode === 4) { const l = Math.hypot(cx, cz) || 1; tx = (-cz / l) * ring; tz = (cx / l) * ring; }
      for (let k = off[cur]; k < off[cur + 1]; k++) {
        const nb = adj[k]; if (vis.has(nb)) continue;
        let dx = V[nb * 3] - cx, dy = V[nb * 3 + 1] - cy, dz = V[nb * 3 + 2] - cz; const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
        const q = r();
        const sc = mode === 0 ? q
          : mode === 1 ? (dir ? dx * dir[0] + dy * dir[1] + dz * dir[2] : 0) + q * 0.35
          : mode === 2 ? dx * axis[0] + dy * axis[1] + dz * axis[2] + q * 0.12
          : mode === 3 ? dy + q * 0.5
          : dx * tx + dz * tz - Math.abs(dy) * 0.6 + q * 0.15;
        if (sc > bs) { bs = sc; best = nb; }
      }
      if (best < 0) break;
      if (mode === 2 && bs < 0.35) axis = null;          // could not follow the axis: take a new one next step
      dir = [V[best * 3] - cx, V[best * 3 + 1] - cy, V[best * 3 + 2] - cz];
      vis.add(best); path.push(best); cur = best;
    }
    if (path.length < 3) continue;
    let tot = 0; const cum = [0];
    for (let i = 1; i < path.length; i++) { const a = path[i - 1] * 3, b = path[i] * 3; tot += Math.hypot(V[b] - V[a], V[b + 1] - V[a + 1], V[b + 2] - V[a + 2]); cum.push(tot); }
    const pr = [r(), r(), r(), r()].map((x) => Math.floor(x * 255));
    for (let i = 1; i < path.length; i++) segs.push(path[i - 1], path[i], cum[i - 1] / tot, cum[i] / tot, pr);
    p++;
  }
  const ns = segs.length / 5, A = new Float32Array(ns * 3), B = new Float32Array(ns * 3), NA = new Float32Array(ns * 3), NB = new Float32Array(ns * 3), S = new Float32Array(ns * 2), R4 = new Uint8Array(ns * 4);
  for (let i = 0; i < ns; i++) {
    const a = segs[i * 5], b = segs[i * 5 + 1];
    A.set(V.subarray(a * 3, a * 3 + 3), i * 3); B.set(V.subarray(b * 3, b * 3 + 3), i * 3);
    NA.set(N.subarray(a * 3, a * 3 + 3), i * 3); NB.set(N.subarray(b * 3, b * 3 + 3), i * 3);
    S[i * 2] = segs[i * 5 + 2]; S[i * 2 + 1] = segs[i * 5 + 3]; R4.set(segs[i * 5 + 4], i * 4);
  }
  const seg = new Uint32Array(ns * 2); for (let i = 0; i < ns; i++) { seg[i * 2] = segs[i * 5]; seg[i * 2 + 1] = segs[i * 5 + 1]; }
  return { A, B, NA, NB, S, R: R4, n: ns, seg };
}

class ObjectEngine {
  constructor(gl) {
    this.gl = gl; this.t = 0; this.error = null; this.key = ''; this.ptKey = '';
    this.mesh = new Program(gl, MESH_VS, MESH_FS, 'object-mesh');
    this.pts = new Program(gl, PT_VS, PT_FS, 'object-points');
    this.comp = new Program(gl, FULLSCREEN_VS, COMP_FS, 'object-comp');
    this.trace = new Program(gl, TRACE_VS, TRACE_FS, 'object-traces');
    this.trKey = ''; this.trT = 0; this.trKickT = 99; this.scKickT = 99; this.scKickN = -1; this.trKickN = -1; this.scPh = 0;
    this.shat = 0; this.kickN = -1; this.boom = 99; this.hist = []; this.spin = 0; this.sweep = 0;
  }
  _build(mi, budget, K) {
    const key = mi + ':' + budget + ':' + K;
    if (key === this.key) return;
    this.key = key; this.ready = false;
    loadModelLite(mi, budget).then((m) => {
      if (this.key !== key) return;
      const V = m.V, F = m.F, N = m.N, C = m.C, nt = F.length / 3;
      const { piece, n: np, cen } = pieces(V, F, Math.max(1, K));
      // piece centres + random numbers
      const pc = new Float32Array(np * 4);
      for (let t = 0; t < nt; t++) { const k = piece[t]; pc[k * 4] += cen[t * 3]; pc[k * 4 + 1] += cen[t * 3 + 1]; pc[k * 4 + 2] += cen[t * 3 + 2]; pc[k * 4 + 3]++; }
      const r = rng(np + 17), pr = new Uint8Array(np * 4);
      for (let k = 0; k < np; k++) { const c = pc[k * 4 + 3] || 1; pc[k * 4] /= c; pc[k * 4 + 1] /= c; pc[k * 4 + 2] /= c; for (let j = 0; j < 4; j++) pr[k * 4 + j] = Math.floor(r() * 255); }
      const nv = nt * 3, aP = new Float32Array(nv * 3), aN = new Float32Array(nv * 3), aC = new Float32Array(nv * 3), aR = new Uint8Array(nv * 4), aCol = new Uint8Array(nv * 4), aB = new Uint8Array(nv * 4);
      const aVid = m.A ? new Float32Array(nv * 2) : null;   // animated: vertex index + piece index (the pose comes from textures)
      for (let t = 0; t < nt; t++) {
        const k = piece[t];
        for (let j = 0; j < 3; j++) {
          const v = F[t * 3 + j], o = t * 3 + j;
          aP.set(V.subarray(v * 3, v * 3 + 3), o * 3); aN.set(N.subarray(v * 3, v * 3 + 3), o * 3);
          aC[o * 3] = pc[k * 4]; aC[o * 3 + 1] = pc[k * 4 + 1]; aC[o * 3 + 2] = pc[k * 4 + 2];
          aR.set(pr.subarray(k * 4, k * 4 + 4), o * 4);
          if (C) aCol.set(C.subarray(v * 4, v * 4 + 4), o * 4); else aCol.fill(255, o * 4, o * 4 + 4);
          aB[o * 4 + j] = 255;
          if (aVid) { aVid[o * 2] = v; aVid[o * 2 + 1] = k; }
        }
      }
      const gl = this.gl;
      this._free('m');
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      const bufs = [];
      const att = (loc, data, size, type, norm) => { const b = gl.createBuffer(); bufs.push(b); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, type, norm, 0, 0); };
      att(0, aP, 3, gl.FLOAT, false); att(1, aN, 3, gl.FLOAT, false); att(2, aC, 3, gl.FLOAT, false); att(3, aR, 4, gl.UNSIGNED_BYTE, true); att(4, aCol, 4, gl.UNSIGNED_BYTE, true); att(5, aB, 3, gl.UNSIGNED_BYTE, true);
      if (aVid) att(6, aVid, 2, gl.FLOAT, false);
      gl.bindVertexArray(null);
      this.m = { vao, bufs, count: nv }; this.hasCol = !!C;
      // model bounds: the scan lines travel exactly from one edge of the model to the other
      { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; let rr = 0;
        for (let i = 0; i < V.length; i += 3) { for (let j = 0; j < 3; j++) { const q = V[i + j]; if (q < lo[j]) lo[j] = q; if (q > hi[j]) hi[j] = q; } rr = Math.max(rr, Math.hypot(V[i], V[i + 1], V[i + 2])); }
        this.bnd = { lo, hi, r: rr }; }
      // an animated model: the buffers are rewritten from the pose every frame
      this.anm = m.A ? { m, F, piece, np, nt, cnt: Float32Array.from({ length: np }, (_, k) => pc[k * 4 + 3] || 1), key: '' } : null;
      this.ready = true;
    }).catch((e) => { this.error = 'model: ' + e.message; });
  }
  _buildPts(mi, count) {
    const key = mi + ':' + count;
    if (key === this.ptKey) return;
    this.ptKey = key; this.ptReady = false;
    loadModel(mi).then((m) => {
      if (this.ptKey !== key) return;
      const V = m.V, F = m.F, N = m.N, C = m.C, nt = F.length / 3;
      // area-weighted random points on the surface
      const cum = new Float64Array(nt); let tot = 0;
      for (let t = 0; t < nt; t++) {
        const a = F[t * 3] * 3, b = F[t * 3 + 1] * 3, c = F[t * 3 + 2] * 3;
        const ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2], vx = V[c] - V[a], vy = V[c + 1] - V[a + 1], vz = V[c + 2] - V[a + 2];
        tot += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2; cum[t] = tot;
      }
      const r = rng(count + nt), P = new Float32Array(count * 3), Nn = new Float32Array(count * 3), R = new Uint8Array(count * 4), Cl = new Uint8Array(count * 4);
      const tri = m.A ? new Float32Array(count * 3) : null, uvs = m.A ? new Float32Array(count * 2) : null;
      for (let i = 0; i < count; i++) {
        const x = r() * tot; let lo = 0, hi = nt - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < x) lo = mid + 1; else hi = mid; }
        let u = r(), v = r(); if (u + v > 1) { u = 1 - u; v = 1 - v; } const w = 1 - u - v;
        const ia = F[lo * 3], ib = F[lo * 3 + 1], ic = F[lo * 3 + 2];
        for (let k = 0; k < 3; k++) { P[i * 3 + k] = V[ia * 3 + k] * w + V[ib * 3 + k] * u + V[ic * 3 + k] * v; Nn[i * 3 + k] = N[ia * 3 + k] * w + N[ib * 3 + k] * u + N[ic * 3 + k] * v; }
        for (let k = 0; k < 4; k++) R[i * 4 + k] = Math.floor(r() * 255);
        if (C) for (let k = 0; k < 4; k++) Cl[i * 4 + k] = C[ia * 4 + k] * w + C[ib * 4 + k] * u + C[ic * 4 + k] * v; else Cl.fill(255, i * 4, i * 4 + 4);
        if (tri) { tri[i * 3] = ia; tri[i * 3 + 1] = ib; tri[i * 3 + 2] = ic; uvs[i * 2] = u; uvs[i * 2 + 1] = v; }
      }
      const gl = this.gl;
      this._free('p');
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      const bufs = [];
      const att = (loc, data, size, type, norm) => { const b = gl.createBuffer(); bufs.push(b); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, type, norm, 0, 0); };
      att(0, P, 3, gl.FLOAT, false); att(1, Nn, 3, gl.FLOAT, false); att(2, R, 4, gl.UNSIGNED_BYTE, true); att(3, Cl, 4, gl.UNSIGNED_BYTE, true);
      if (tri) { att(4, tri, 3, gl.FLOAT, false); att(5, uvs, 2, gl.FLOAT, false); }
      gl.bindVertexArray(null);
      this.p = { vao, bufs, count };
      this.ptAn = m.A ? { m } : null;
      this.ptReady = true;
    }).catch((e) => { this.error = 'model: ' + e.message; });
  }
  _buildTraces(mi, budget, count, len, mode, seed) {
    const key = [mi, budget, count, len, mode, seed].join(':');
    if (key === this.trKey) return;
    this.trKey = key; this.trReady = false;
    loadModelLite(mi, budget).then((m) => {
      if (this.trKey !== key) return;
      const t = buildPaths(m.V, m.F, m.N, count, len, mode, seed);
      const gl = this.gl;
      this._free('tr');
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      const bufs = [];
      const att = (loc, data, size, type, norm) => { const b = gl.createBuffer(); bufs.push(b); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, type, norm, 0, 0); gl.vertexAttribDivisor(loc, 1); };
      att(0, t.A, 3, gl.FLOAT, false); att(1, t.B, 3, gl.FLOAT, false); att(2, t.NA, 3, gl.FLOAT, false); att(3, t.NB, 3, gl.FLOAT, false); att(4, t.S, 2, gl.FLOAT, false); att(5, t.R, 4, gl.UNSIGNED_BYTE, true);
      if (m.A) att(6, Float32Array.from(t.seg), 2, gl.FLOAT, false);
      gl.bindVertexArray(null);
      this.tr = { vao, bufs, count: t.n };
      this.trAn = m.A ? { m } : null;
      this.trReady = true;
    }).catch((e) => { this.error = 'model: ' + e.message; });
  }
  // ---- animated models: time of the animation, and the buffers rewritten from the current pose
  _animTime(prm, a, dt, dur) {
    const mode = Math.round(prm.animPlay ?? 1), s = prm.animSpeed ?? 1;
    if (mode === 0) return 0;
    if (mode === 4) return (prm.animPos ?? 0) * dur * 0.999;
    const rate = mode === 2 ? 0.15 + ((a.level || 0) * 1.6 + (a.bass || 0) * 0.8) * (prm.react ?? 1) : 1;
    this.at = (this.at || 0) + dt * s * rate;
    if (mode === 3) { const q = (this.at / dur) % 2; return (q < 1 ? q : 2 - q) * dur * 0.999; }
    return this.at;
  }
  // the pose of a model (shared by the mesh, the points and the traces when they use the same model) -> its textures
  _poseTex(m, ci, t) {
    const gl = this.gl, key = ci + ':' + t.toFixed(4);
    this.poses ||= new Map();
    for (const [mm, e0] of this.poses) if (mm !== this.anm?.m && mm !== this.ptAn?.m && mm !== this.trAn?.m) { gl.deleteTexture(e0.P); gl.deleteTexture(e0.N); this.poses.delete(mm); }
    let e = this.poses.get(m);
    if (!e) {
      const n = m.V.length / 3, W = 1024, H = Math.ceil(n / W);
      const mk = () => { const tx = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tx); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGB32F, W, H); return tx; };
      e = { P: mk(), N: mk(), W, H, buf: new Float32Array(W * H * 3), key: '' };
      this.poses.set(m, e);
    }
    if (e.key !== key) {
      e.key = key;
      const ps = modelPose(m, ci, t);
      gl.bindTexture(gl.TEXTURE_2D, e.P); e.buf.set(ps.V); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, e.W, e.H, gl.RGB, gl.FLOAT, e.buf);
      gl.bindTexture(gl.TEXTURE_2D, e.N); e.buf.set(ps.N); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, e.W, e.H, gl.RGB, gl.FLOAT, e.buf);
    }
    return e;
  }
  _animate(ci, t) {
    const gl = this.gl;
    this.pose = {};
    const an = this.ready && this.anm;
    if (an) {
      const e = this._poseTex(an.m, ci, t);
      // piece centres of the shards (the explode flies from them)
      if (!an.cTex) {
        an.cW = 1024; an.cH = Math.ceil(an.np / 1024); an.cBuf = new Float32Array(an.cW * an.cH * 3);
        an.cTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, an.cTex); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGB32F, an.cW, an.cH);
      }
      if (an.key !== e.key) {
        an.key = e.key;
        const V = an.m._pose.V, F = an.F, pc = an.cBuf.fill(0), piece = an.piece;
        if (an.np > 1) {
          for (let k = 0; k < an.nt; k++) { const q = piece[k] * 3, a = F[k * 3] * 3, b = F[k * 3 + 1] * 3, c = F[k * 3 + 2] * 3; pc[q] += V[a] + V[b] + V[c]; pc[q + 1] += V[a + 1] + V[b + 1] + V[c + 1]; pc[q + 2] += V[a + 2] + V[b + 2] + V[c + 2]; }
          for (let k = 0; k < an.np; k++) { const c = an.cnt[k] * 3; pc[k * 3] /= c; pc[k * 3 + 1] /= c; pc[k * 3 + 2] /= c; }
        }
        gl.bindTexture(gl.TEXTURE_2D, an.cTex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, an.cW, an.cH, gl.RGB, gl.FLOAT, pc);
      }
      this.pose.mesh = { ...e, C: an.cTex };
    }
    if (this.ptReady && this.p && this.ptAn) this.pose.pts = this._poseTex(this.ptAn.m, ci, t);
    if (this.trReady && this.tr && this.trAn) this.pose.tr = this._poseTex(this.trAn.m, ci, t);
  }
  // the pose uniforms of a program (textures on units 5..7)
  _poseU(pr, e) {
    if (!e) { pr.i1('uPose', 0); return pr; }
    pr.i1('uPose', 1).i1('uPoseW', e.W).tex('uPoseP', 5, e.P).tex('uPoseN', 6, e.N);
    if (e.C) pr.tex('uPoseC', 7, e.C);
    return pr;
  }
  _free(w) {
    const gl = this.gl, o = this[w];
    if (!o) return;
    for (const b of o.bufs) gl.deleteBuffer(b);
    gl.deleteVertexArray(o.vao); this[w] = null;
  }
  step(prm, a, dt, time, quad, target, hsv = hsv0) {
    const gl = this.gl, w = target.w, h = target.h;
    if (this.error) throw new Error(this.error);
    const sp = prm.speed ?? 1, react = prm.react ?? 1;
    this.t += dt * sp;
    const mi = Math.round(prm.model ?? 1);
    const pieceN = [0, 24, 80, 250, 800, 3000, 1e9][Math.round(prm.pieces ?? 3)];
    const tris = [20000, 60000, 120000, 250000][Math.round(prm.detail ?? 2)];
    this._build(mi, tris, pieceN);
    const ptMix = prm.ptMix ?? 0, dis = prm.dissolve ?? 0, trails = Math.round(prm.trails ?? 0);
    const wantPts = ptMix > 0 || dis > 0 || trails > 0;
    if (wantPts) this._buildPts(mi, [20000, 60000, 150000, 400000][Math.round(prm.ptCount ?? 2)]);
    // ---- an animated model (imported with its animations): play it
    const am = (this.ready && this.anm?.m) || (this.ptReady && this.ptAn?.m) || (this.trReady && this.trAn?.m);
    if (am?.A) { const ci = Math.round(prm.animClip ?? 0) % am.A.clips.length; this._animate(ci, this._animTime(prm, a, dt * sp, animDuration(am.A, ci))); }

    // ---- break / explode amount
    const kickT = a.kickT ?? 9, kN = a.kickN ?? 0, mode = Math.round(prm.breakMode ?? 0);
    const amt = prm.amount ?? 0;
    let shat = 0;
    if (mode === 1) shat = amt;                                                                // by hand
    else if (mode === 2) {                                                                     // burst on the kick, then re-form
      if (kN !== this.kickN) { this.kickN = kN; if (kN % Math.max(1, Math.round(prm.every ?? 4)) === 0) this.boom = 0; }
      this.boom += dt * sp;
      const hold = prm.hold ?? 0.6, back = prm.back ?? 1.2, b = this.boom;
      shat = b < 0.12 ? b / 0.12 : b < 0.12 + hold ? 1 : Math.max(0, 1 - (b - 0.12 - hold) / back);
      shat = (shat < 1 ? shat * shat * (3 - 2 * shat) : 1) * Math.max(0.05, amt || 1);
    } else if (mode === 3) shat = (0.5 - 0.5 * Math.cos(this.t * (prm.rate ?? 0.5) * Math.PI)) * (amt || 1);   // breathing
    else if (mode === 4) shat = Math.min(1.5, (a.bass || 0) * 1.6 * react) * (amt || 1);         // with the bass
    this.shat += (shat - this.shat) * Math.min(1, dt * 14);
    const grav = mode === 2 ? (prm.gravity ?? 0.6) : (prm.gravity ?? 0.6) * 0.3;

    // ---- dissolve sweep
    const dm = Math.round(prm.dissolveMode ?? 0);
    this.sweep = dm === 0 ? (prm.sweep ?? 0.5) : dm === 1 ? 0.5 + 0.5 * Math.sin(this.t * (prm.rate ?? 0.5)) : (this.t * (prm.rate ?? 0.5) * 0.3) % 1.3;

    // ---- object motion
    const spM = Math.round(prm.spinMode ?? 0);
    if (spM === 0) this.spin += dt * sp * (prm.spin ?? 0.3) * (1 + (a.bass || 0) * 0.5 * react);
    else if (spM === 1) this.spin = 0;                                                                  // still: only Turn (°)
    else { this.swT = (this.swT || 0) + dt * sp * Math.abs(prm.spin ?? 0.3); this.spin = Math.sin(this.swT * 2) * Math.PI * 0.25 * (prm.swing ?? 1); }   // swing
    const kick = Math.exp(-kickT / 0.15) * react;
    const sc = (prm.size ?? 1) * (1 + kick * 0.06 * (prm.bounce ?? 1));
    const wob = spM === 1 ? 0 : prm.wobble ?? 0.3;
    const M = mul(trans(prm.x ?? 0, (prm.y ?? 0) + Math.sin(this.t * 0.7) * 0.05 * wob * 2, 0, sc),
      mul(rotZ(Math.sin(this.t * 0.4) * 0.15 * wob), mul(rotX(((prm.tilt ?? 0) * Math.PI) / 180 + Math.sin(this.t * 0.53) * 0.2 * wob), rotY(this.spin + ((prm.angle ?? 0) * Math.PI) / 180))));
    // matrix history for the following trails
    this.hist.unshift(M); if (this.hist.length > 64) this.hist.length = 64;
    const cam = [0, 0, 4.2 / (prm.zoom ?? 1)];
    const VP = mul(persp(((prm.fov ?? 40) * Math.PI) / 180, w / h, 0.05, 40), mul(trans(0, 0, -cam[2]), rotX(((prm.camTilt ?? 8) * Math.PI) / 180)));
    const camW = [0, Math.sin(((prm.camTilt ?? 8) * Math.PI) / 180) * cam[2], Math.cos(((prm.camTilt ?? 8) * Math.PI) / 180) * cam[2]];

    // ---- render into a buffer (with depth), then glow + composite
    if (!this.fb) this.fb = new FBO(gl, w, h, 'rgba16f'); else this.fb.resize(w, h);
    if (!this.db || this.dbW !== w || this.dbH !== h) {
      if (this.db) gl.deleteRenderbuffer(this.db);
      this.db = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, this.db); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); this.dbW = w; this.dbH = h;
    }
    this.fb.bind();
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.db);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE);
    const tint = hsv(prm.hue ?? 0.58, prm.sat ?? 0.15, 1), rim = hsv(prm.rimHue ?? 0.55, 0.7, 1);
    const look = Math.round(prm.look ?? 0);
    // ---- scan lines: positions of up to 8 lines (model units, -1.35 .. 1.35 along the axis)
    const scN = Math.max(1, Math.min(8, Math.round(prm.scanCount ?? 1))), scMove = Math.round(prm.scanMove ?? 0), scSp = prm.scanSpeed ?? 1;
    const scDir = Math.round(prm.scanDir ?? 0);
    const scAx = [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, -1], [0.7071, 0.7071, 0], [0, 1, 0], [0, 1, 0]][scDir];
    const scRad = scDir === 6 ? 1 : scDir === 7 ? -1 : 0;
    // where the model starts and ends along the scan axis (+ the line's width / tail, so it fully leaves the model)
    let s0 = -1.35, s1 = 1.35;
    if (this.bnd) {
      const B = this.bnd, ws = prm.scanSpace ? sc : 1;
      if (scRad > 0) { s0 = -1.35; s1 = B.r * 2 - 1.35; }
      else if (scRad < 0) { s0 = 1.35 - B.r * 2; s1 = 1.35; }
      else { let mn = 1e9, mx = -1e9; for (let c = 0; c < 8; c++) { const d = (c & 1 ? B.hi[0] : B.lo[0]) * scAx[0] + (c & 2 ? B.hi[1] : B.lo[1]) * scAx[1] + (c & 4 ? B.hi[2] : B.lo[2]) * scAx[2]; mn = Math.min(mn, d); mx = Math.max(mx, d); } s0 = mn * ws; s1 = mx * ws; }
      const mg = (prm.scanWidth ?? 0.03) * 1.2 + 0.01; s0 -= mg; s1 += mg;
    }
    if (kN !== this.scKickN) { if (this.scKickN >= 0 && scMove === 2) this.scKickT = 0; this.scKickN = kN; }
    this.scKickT += dt * sp; this.scPh += dt * sp * scSp * 0.25;
    // scan modes 5 / 6 are a cycle: the line builds the model, then the next pass erases it (or the other way round)
    let scMode = Math.round(prm.scanMode ?? 0), cut = 1;
    const cyc = scMode === 5 || scMode === 6;
    const ease = (q) => q * q * (3 - 2 * q);
    const scPos = new Float32Array(8), scSgn = new Float32Array(8).fill(1);
    for (let i = 0; i < scN; i++) {
      let ph;
      if (scMove === 0) ph = (this.scPh + i / scN) % 1;
      else if (scMove === 1 || scMove === 5) { const q = (this.scPh * 0.5 + i / scN) % 1; ph = q < 0.5 ? q * 2 : 2 - q * 2; if (scMove === 5) ph = ease(ph); scSgn[i] = q < 0.5 ? 1 : -1; }
      else if (scMove === 2) { ph = this.scKickT * scSp * 0.9 - i * 0.12; ph = ph < 0 ? -1 : ph > 1 ? 3 : ph; }
      else if (scMove === 3) ph = Math.min(1, (a.bass || 0) * 1.3 * react) - i * (0.5 / scN);
      else ph = (prm.scanPos ?? 0.5) - i * (1 / scN);
      scPos[i] = s0 + ph * (s1 - s0);
    }
    if (cyc) {
      // loop: odd passes build, even passes erase; bounce: up builds, down un-builds (and the reverse)
      const build = scMove === 0 ? Math.floor(this.scPh) % 2 === 0 : true;
      scMode = (build === (scMode === 5)) ? 1 : 2;
    }
    const relief = (prm.relief ?? 0) * (1 + (a.bass || 0) * 1.5 * react) * 0.25;
    const meshA = 1 - ptMix;
    if (this.ready && meshA > 0.01) {
      const additive = look === 2 || look === 3 || look === 6;
      if (additive) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false); } else gl.disable(gl.BLEND);
      const pr = this._poseU(this.mesh.use(), this.ready && this.anm ? this.pose?.mesh : null);
      gl.uniformMatrix4fv(pr.u('uM'), false, M); gl.uniformMatrix4fv(pr.u('uVP'), false, VP);
      pr.f1('uTime', this.t).f1('uRelief', relief).f1('uRScale', prm.reliefScale ?? 3).f1('uShat', this.shat).f1('uDist', prm.dist ?? 1.2)
        .f1('uSpin', prm.shardSpin ?? 1).f1('uShrink', prm.shrink ?? 0.3).f1('uGrav', grav).f1('uSweep', this.sweep).f1('uSweepW', 0.5).f1('uDissolve', dis)
        .f3('uCam', ...camW).f3('uTint', ...tint.map((x) => x * meshA)).f3('uRimC', ...rim.map((x) => x * (prm.rim ?? 1) * meshA)).f1('uLook', look)
        .f1('uPieceCol', prm.pieceCol ?? 0).f1('uWire', prm.wire ?? 0).f1('uFlash', kick * (prm.flash ?? 0.3)).f1('uScan', (prm.scan ?? 0) * (1 + (a.level || 0) * (prm.scanReact ?? 0) * react))
        .f3('uScanAx', ...scAx).f1('uScanRadial', scRad).f1('uScanMode', scMode).f1('uScanCut', cut).f1('uScanW', prm.scanWidth ?? 0.03).f1('uScanSoft', prm.scanSoft ?? 0.5)
        .f1('uScanTrail', prm.scanTrail ?? 0.2).f1('uScanFreq', prm.scanFreq ?? 12).f1('uScanPh', this.scPh * 2).f1('uScanWorld', prm.scanSpace ?? 0).f3('uObjC', M[12], M[13], M[14])
        .f3('uScanC', ...hsv(prm.scanHue ?? 0.55, prm.scanSat ?? 0.7, 1).map((x) => x * meshA)).fv('uScanPos', scPos).fv('uScanSgn', scSgn);
      gl.uniform1i(pr.u('uScanN'), scMode === 4 ? 1 : scN);
      gl.bindVertexArray(this.m.vao); gl.drawArrays(gl.TRIANGLES, 0, this.m.count); gl.bindVertexArray(null);
      gl.depthMask(true);
    }
    // ---- wire traces
    const trN = Math.round(prm.traces ?? 0);
    if (trN > 0) {
      this._buildTraces(mi, [3000, 10000, 30000, 80000][Math.round(prm.traceGrid ?? 1)], trN, Math.round(prm.traceLen ?? 40), Math.round(prm.tracePath ?? 2), Math.round(prm.traceSeed ?? 1));
      const tk = Math.round(prm.traceKick ?? 0);
      if (kN !== this.trKickN) { if (this.trKickN >= 0) this.trKickT = 0; this.trKickN = kN; }
      this.trKickT += dt * sp;
      const kEnv = Math.exp(-this.trKickT / 0.25) * react;
      this.trT += dt * sp * (1 + (tk === 1 ? kEnv * 4 : 0));
      if (this.trReady && this.tr.count) {
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
        if ((prm.traceThrough ?? 0) > 0.5) gl.disable(gl.DEPTH_TEST);
        const pr = this._poseU(this.trace.use(), this.trAn ? this.pose?.tr : null);
        gl.uniformMatrix4fv(pr.u('uM'), false, M); gl.uniformMatrix4fv(pr.u('uVP'), false, VP);
        const c1 = hsv(prm.traceHue ?? 0.52, prm.traceSat ?? 0.8, 1), c2 = hsv(prm.traceHue2 ?? 0.8, prm.traceSat ?? 0.8, 1);
        const fade = Math.max(0, 1 - this.shat * 2) * (1 + (a.bass || 0) * (prm.traceBass ?? 0.5) * react) * (tk === 3 ? 1 + kEnv * 2 : 1);
        pr.f2('uRes', w, h).f1('uTime', this.t).f1('uRelief', relief).f1('uRScale', prm.reliefScale ?? 3).f1('uLift', 0.004)
          .f1('uT', this.trT).f1('uSpeed', (prm.traceSpeed ?? 1) * 0.3).f1('uSpeedVar', prm.traceVar ?? 0.4).f1('uTrail', prm.traceTrail ?? 0.25).f1('uPulses', prm.tracePulses ?? 1)
          .f1('uPathVis', prm.tracePath0 ?? 0.3).f1('uHead', prm.traceHead ?? 1).f1('uColMode', prm.traceCol ?? 0).f1('uHueT', this.t * 0.1)
          .f1('uKickHead', tk === 2 && this.trKickT < 4 ? this.trKickT * (prm.traceSpeed ?? 1) * 0.6 : -1).f1('uKickTrail', Math.max(0.05, prm.traceTrail ?? 0.25))
          .f3('uC1', ...c1).f3('uC2', ...c2);
        gl.bindVertexArray(this.tr.vao);
        const glow = prm.traceGlow ?? 1, wd = (prm.traceWidth ?? 2) * (h / 720);
        if (glow > 0) { pr.f1('uHalo', 1).f1('uWidth', wd * 6).f1('uBright', (prm.traceBright ?? 1.2) * fade * glow * 0.22); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.tr.count); }
        pr.f1('uHalo', 0).f1('uWidth', Math.max(0.6, wd)).f1('uBright', (prm.traceBright ?? 1.2) * fade);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.tr.count);
        gl.bindVertexArray(null);
        gl.depthMask(true); gl.enable(gl.DEPTH_TEST);
      }
    }
    if (wantPts && this.ptReady) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
      const pr = this._poseU(this.pts.use(), this.ptAn ? this.pose?.pts : null);
      gl.uniformMatrix4fv(pr.u('uVP'), false, VP);
      pr.f1('uTime', this.t).f1('uSize', (prm.ptSize ?? 1) * 3).f1('uDrift', (prm.drift ?? 0) * (1 + (a.level || 0) * react)).f1('uSweep', this.sweep).f1('uSweepW', 0.5)
        .f1('uDissolve', dis).f1('uRelief', relief).f1('uRScale', prm.reliefScale ?? 3).f1('uRes', h).f1('uLive', ptMix).f1('uShat', this.shat).f1('uDist', prm.dist ?? 1.2).f1('uGrav', grav)
        .f3('uTint', ...hsv(prm.ptHue ?? prm.hue ?? 0.58, prm.ptSat ?? 0.4, 1)).f1('uUseCol', look === 4 ? 1 : 0).f1('uBright', (prm.ptBright ?? 1) * (0.6 + 0.4 * ptMix));
      gl.bindVertexArray(this.p.vao);
      const copies = 1 + trails, gap = Math.max(1, Math.round(prm.trailGap ?? 3));
      for (let c = copies - 1; c >= 0; c--) {
        const Mc = this.hist[Math.min(this.hist.length - 1, c * gap)];
        gl.uniformMatrix4fv(pr.u('uM'), false, Mc);
        pr.f1('uTrail', c / copies);
        if (c === 0 && ptMix <= 0 && dis <= 0) continue; // trails only: the object itself stays a mesh
        gl.drawArrays(gl.POINTS, 0, c === 0 ? this.p.count : Math.floor(this.p.count * (1 - c / (copies + 1))));
      }
      gl.bindVertexArray(null);
      gl.depthMask(true);
    }
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, null);
    target.bind(); gl.viewport(0, 0, w, h);
    this.comp.use().tex('uTex', 0, this.fb.tex).f2('uRes', w, h).f1('uGlow', prm.glow ?? 0.5).f1('uBright', (prm.bright ?? 1) * (1 + (a.level || 0) * 0.2 * react))
      .f1('uBg', prm.bg ?? 0).f3('uBgC', ...hsv(prm.bgHue ?? 0.6, 0.5, 0.25));
    quad.draw();
  }
  dispose() {
    this._free('m'); this._free('p'); this._free('tr');
    this.mesh.dispose(); this.pts.dispose(); this.comp.dispose(); this.trace.dispose(); this.fb?.dispose();
    for (const e of this.poses?.values() || []) { this.gl.deleteTexture(e.P); this.gl.deleteTexture(e.N); }
    if (this.anm?.cTex) this.gl.deleteTexture(this.anm.cTex);
    if (this.db) this.gl.deleteRenderbuffer(this.db);
  }
}

export const OBJECT_ENGINE_GENERATOR = {
  id: 'e_object', name: '3D Object Engine (any model: shatter, explode, relief, particles)', particles: true,
  create: (gl) => new ObjectEngine(gl),
  params: [
    OPT('model', 'Model', MODEL_NAMES, 1), OPT('detail', 'Mesh detail', ['20k triangles', '60k', '120k', '250k'], 2),
    OPT('animPlay', 'Animation (animated models)', ['Still (first pose)', 'Play', 'Speed follows the music', 'Ping-pong', 'By hand (position)'], 1),
    OPT('animClip', 'Animation clip', ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'], 0), P('animSpeed', 'Animation speed', 0, 4, 1), P('animPos', 'Animation position (by hand)', 0, 1, 0),
    OPT('look', 'Look', ['Shaded', 'Chrome', 'Glass / x-ray', 'Wireframe', 'Model colours', 'Toon', 'Hologram', 'Invisible (only scan / traces)'], 0),
    P('hue', 'Colour', 0, 1, 0.58), P('sat', 'Saturation', 0, 1, 0.15), P('rimHue', 'Rim colour', 0, 1, 0.55), P('rim', 'Rim light', 0, 3, 1),
    P('wire', 'Wire edges', 0, 3, 0), P('pieceCol', 'Colour per shard', 0, 1, 0),
    P('scan', 'Scan lines (strength)', 0, 3, 0),
    OPT('scanMode', 'Scan mode', ['Glowing lines', 'Reveal (builds the model)', 'Erase (removes the model)', 'Slice (only the bands)', 'Contour lines', 'Build → erase (cycle)', 'Erase → rebuild (cycle)'], 0),
    OPT('scanDir', 'Scan direction', ['Up', 'Down', 'Left → right', 'Right → left', 'Front → back', 'Diagonal', 'From the centre out', 'Into the centre'], 0),
    OPT('scanMove', 'Scan motion', ['Loop (one way, seamless)', 'Bounce (there and back)', 'One sweep on every kick', 'With the bass', 'By hand (position)', 'Bounce, eased (slows at the ends)'], 0),
    P('scanCount', 'Scan line count', 1, 8, 1, { int: true }), P('scanSpeed', 'Scan speed', 0, 4, 1), P('scanPos', 'Scan position (by hand)', 0, 1, 0.5),
    P('scanWidth', 'Scan line width', 0.003, 0.4, 0.03), P('scanSoft', 'Scan softness', 0, 1, 0.5), P('scanTrail', 'Scan tail', 0, 1.5, 0.2),
    P('scanFreq', 'Contour density', 2, 40, 12), OPT('scanSpace', 'Scan space', ['Moves with the model', 'Fixed (the model turns through it)'], 0),
    P('scanHue', 'Scan colour', 0, 1, 0.5), P('scanSat', 'Scan saturation', 0, 1, 0.9), P('scanReact', 'Scan reacts to level', 0, 3, 0),
    P('traces', 'Wire traces (count)', 0, 600, 0, { int: true }), P('traceLen', 'Trace path length (edges)', 3, 300, 40, { int: true }),
    OPT('tracePath', 'Trace paths', ['Random walk', 'Straight', 'Circuit (right angles)', 'Climb up', 'Rings around'], 2), OPT('traceGrid', 'Trace grid', ['Coarse', 'Medium', 'Fine', 'Very fine'], 1),
    P('traceSeed', 'New paths (seed)', 1, 50, 1, { int: true }), P('traceSpeed', 'Trace speed', 0, 5, 1), P('traceVar', 'Speed variation', 0, 1, 0.4),
    P('traceTrail', 'Trace length (tail)', 0.01, 1, 0.25), P('tracePulses', 'Pulses per path', 1, 6, 1, { int: true }), P('traceWidth', 'Trace width (px)', 0.5, 8, 2),
    P('traceGlow', 'Trace glow', 0, 3, 1), P('traceBright', 'Trace brightness', 0, 4, 1.2), P('traceHead', 'Bright head', 0, 3, 1), P('tracePath0', 'Show the whole path', 0, 1, 0.3),
    OPT('traceCol', 'Trace colours', ['One colour', 'Rainbow (per path)', 'Gradient (head → tail)', 'Rainbow along the path'], 0),
    P('traceHue', 'Trace colour', 0, 1, 0.52), P('traceHue2', 'Trace tail colour', 0, 1, 0.8), P('traceSat', 'Trace saturation', 0, 1, 0.8, { shared: true }),
    OPT('traceKick', 'Traces on kick', ['Nothing', 'Speed burst', 'New pulse from the start', 'Flash'], 0), P('traceBass', 'Traces react to bass', 0, 2, 0.5),
    P('traceThrough', 'Traces seen through the model', 0, 1, 0, { int: true }),
    OPT('breakMode', 'Shatter', ['Off', 'By hand (amount)', 'Explode on kick, re-form', 'Breathing', 'With the bass'], 0),
    P('amount', 'Shatter amount', 0, 1.5, 0.5), OPT('pieces', 'Shard size', ['Whole', 'Huge (24)', 'Big (80)', 'Medium (250)', 'Small (800)', 'Tiny (3000)', 'Dust (each triangle)'], 3),
    P('every', 'Explode every N kicks', 1, 16, 4, { int: true }), P('hold', 'Stay apart (s)', 0, 4, 0.6), P('back', 'Re-form time (s)', 0.1, 6, 1.2),
    P('dist', 'Fly distance', 0, 4, 1.2), P('shardSpin', 'Shard spin', 0, 3, 1), P('shrink', 'Shards shrink', 0, 1, 0.3), P('gravity', 'Gravity', 0, 3, 0.6),
    P('relief', 'Relief', 0, 2, 0), P('reliefScale', 'Relief scale', 0.5, 12, 3),
    P('ptMix', 'Mesh → particles', 0, 1, 0), OPT('ptCount', 'Particle count', ['20k', '60k', '150k', '400k'], 2), P('ptSize', 'Particle size', 0.2, 4, 1),
    P('ptHue', 'Particle colour', 0, 1, 0.58), P('ptSat', 'Particle saturation', 0, 1, 0.4), P('ptBright', 'Particle brightness', 0, 3, 1), P('drift', 'Particles drift away', 0, 2, 0),
    P('dissolve', 'Dissolve into particles', 0, 1, 0), OPT('dissolveMode', 'Dissolve sweep', ['By hand (position)', 'Up and down', 'Loop'], 1), P('sweep', 'Sweep position', 0, 1, 0.5),
    P('trails', 'Follow trails (copies)', 0, 12, 0, { int: true }), P('trailGap', 'Trail spacing (frames)', 1, 8, 3, { int: true }),
    P('rate', 'Breathing / sweep speed', 0, 3, 0.5),
    OPT('spinMode', 'Model turning', ['Spin', 'Still (no spin, no wobble)', 'Swing back and forth'], 0), P('swing', 'Swing width', 0, 2, 1),
    P('spin', 'Spin', -2, 2, 0.3), P('angle', 'Turn (°)', -180, 180, 0), P('tilt', 'Tilt (°)', -90, 90, 0), P('wobble', 'Wobble', 0, 2, 0.3), P('bounce', 'Bounce on kick', 0, 3, 1),
    P('size', 'Size', 0.2, 3, 1), P('x', 'X', -2, 2, 0), P('y', 'Y', -2, 2, 0), P('zoom', 'Zoom', 0.3, 3, 1), P('fov', 'Lens (°)', 15, 90, 40), P('camTilt', 'Camera tilt (°)', -40, 60, 8),
    P('glow', 'Glow', 0, 3, 0.5), P('flash', 'Flash on kick', 0, 2, 0.3), P('bg', 'Background', 0, 1, 0), P('bgHue', 'Background colour', 0, 1, 0.6),
    P('react', 'Music reaction', 0, 2, 1), P('speed', 'Speed', 0, 3, 1), P('bright', 'Brightness', 0.2, 3, 1),
  ],
};
