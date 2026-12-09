// Human body outlines for the silhouette generators, built as smooth polygons (Catmull-Rom through hand-placed
// anatomical points) and turned into GLSL signed-distance functions.
// Units: heads. The body stands on y = 0 and the head top is at y = 8 (eight heads tall), x = 0 is the body axis.
// Front figure = torso (head, neck, trunk, pelvis; drawn as a half outline mirrored on x) + jointed limbs:
// upper arm, forearm with hand, thigh, shin with foot. Each limb is an outline in its own frame (bone along -y,
// +x = away from the body) hung from its joint, so poses are only joint angles.
// Side figure = one closed outline facing +x, plus the near arm drawn over it.

// the front trunk, from the top of the head down the right side to the crotch (x >= 0)
const TORSO = [
  [0, 8.0], [0.21, 7.96], [0.33, 7.85], [0.39, 7.66], [0.4, 7.5], [0.43, 7.42], [0.42, 7.3], [0.37, 7.22], [0.34, 7.08],
  [0.28, 6.97], [0.25, 6.86], [0.25, 6.72], [0.27, 6.56], [0.4, 6.46], [0.62, 6.38], [0.83, 6.3], [0.98, 6.18],
  [1.06, 5.98], [1.07, 5.74], [1.02, 5.52], [0.92, 5.36], [0.88, 5.1], [0.82, 4.78], [0.72, 4.48], [0.66, 4.22],
  [0.68, 3.98], [0.72, 3.76], [0.64, 3.55], [0.44, 3.5], [0.2, 3.64], [0, 3.74],
];
// right upper arm, from the shoulder joint (deltoid cap above), elbow at y = -UA
const UA = 1.35;
const UARM = [
  [0, 0.22], [0.18, 0.14], [0.25, -0.12], [0.26, -0.45], [0.23, -0.9], [0.18, -1.25], [0.14, -1.4], [0.02, -1.48],
  [-0.12, -1.42], [-0.17, -1.22], [-0.2, -0.8], [-0.2, -0.4], [-0.18, -0.05], [-0.1, 0.17],
];
// forearm + open hand (palm forward, thumb out), wrist at about -1.1
const FARM = [
  [0, 0.13], [0.15, 0.06], [0.2, -0.25], [0.18, -0.6], [0.12, -0.95], [0.1, -1.08], [0.14, -1.2], [0.19, -1.34],
  [0.16, -1.42], [0.13, -1.42], [0.13, -1.6], [0.1, -1.76], [0.04, -1.85], [-0.03, -1.84], [-0.08, -1.74],
  [-0.11, -1.55], [-0.12, -1.35], [-0.1, -1.12], [-0.12, -0.8], [-0.16, -0.35], [-0.15, 0.03],
];
// thigh from the hip joint, knee at y = -TH
const TH = 1.8;
const THIGH = [
  [0.05, 0.24], [0.3, 0.17], [0.4, -0.08], [0.4, -0.5], [0.35, -1.0], [0.27, -1.5], [0.21, -1.78], [0.0, -1.88],
  [-0.17, -1.8], [-0.21, -1.5], [-0.3, -1.0], [-0.36, -0.5], [-0.38, -0.12], [-0.28, 0.15],
];
// shin + foot (front view: the foot is a short block), ankle at about -1.6
const SHIN = [
  [0, 0.16], [0.19, 0.08], [0.26, -0.35], [0.23, -0.8], [0.14, -1.35], [0.11, -1.58], [0.16, -1.7], [0.18, -1.92],
  [0.1, -2.0], [-0.04, -2.01], [-0.12, -1.95], [-0.13, -1.75], [-0.1, -1.55], [-0.12, -1.2], [-0.2, -0.5],
  [-0.2, -0.1], [-0.13, 0.11],
];
// joints of the trunk (right side)
const SHOULDER = [0.9, 5.98], HIP = [0.37, 3.84];

// side view, facing +x, clockwise from the top of the head
const SIDE = [
  [0.05, 8.0], [0.33, 7.88], [0.47, 7.66], [0.52, 7.48], [0.5, 7.4], [0.6, 7.25], [0.52, 7.17], [0.53, 7.08],
  [0.48, 7.0], [0.46, 6.9], [0.32, 6.84], [0.22, 6.7], [0.24, 6.45], [0.4, 6.22], [0.52, 5.85], [0.5, 5.45],
  [0.41, 5.05], [0.43, 4.62], [0.4, 4.2], [0.35, 3.94], [0.38, 3.55], [0.36, 3.0], [0.29, 2.4], [0.24, 2.1],
  [0.23, 1.8], [0.18, 1.2], [0.12, 0.5], [0.13, 0.24], [0.32, 0.1], [0.68, 0.03], [0.68, -0.01], [-0.25, -0.01],
  [-0.31, 0.1], [-0.24, 0.32], [-0.22, 0.65], [-0.32, 1.2], [-0.34, 1.5], [-0.25, 2.0], [-0.28, 2.5], [-0.36, 3.1],
  [-0.46, 3.6], [-0.48, 3.95], [-0.37, 4.35], [-0.31, 4.75], [-0.36, 5.25], [-0.45, 5.75], [-0.4, 6.2], [-0.25, 6.52],
  [-0.21, 6.82], [-0.3, 7.1], [-0.37, 7.42], [-0.34, 7.72], [-0.18, 7.95],
];
// the near arm in side view (hanging, slightly bent, loose fist)
const SIDEARM = [
  [-0.14, 6.2], [0.08, 6.22], [0.17, 5.9], [0.15, 5.4], [0.12, 4.95], [0.15, 4.6], [0.22, 4.15], [0.22, 3.8],
  [0.27, 3.6], [0.25, 3.32], [0.16, 3.2], [0.06, 3.25], [0.01, 3.45], [0.0, 3.8], [-0.07, 4.2], [-0.13, 4.6],
  [-0.18, 5.1], [-0.22, 5.6], [-0.24, 5.95],
];

// Catmull-Rom (centripetal enough for these spacings) through the points; `half` = an open chain from the axis
// to the axis whose ends continue mirrored, otherwise a closed loop
function smooth(pts, sub, half) {
  const n = pts.length, out = [];
  const at = (i) => {
    if (half) {
      if (i < 0) return [-pts[-i][0], pts[-i][1]];
      if (i >= n) return [-pts[2 * n - 2 - i][0], pts[2 * n - 2 - i][1]];
      return pts[i];
    }
    return pts[(i + n) % n];
  };
  const segs = half ? n - 1 : n;
  for (let i = 0; i < segs; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    for (let k = 0; k < sub; k++) {
      const t = k / sub, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  if (half) out.push(pts[n - 1]);
  return out;
}

const fmt = (v) => (Math.round(v * 1000) / 1000).toFixed(3);
// GLSL signed distance to the outline (negative inside). A half outline closes along the axis: that closing
// edge counts for inside/outside but not for distance, since the mirrored half continues across it.
function polyFn(name, pts, sub, half) {
  const v = smooth(pts, sub, half);
  if (half) { v[0][0] = 0; v[v.length - 1][0] = 0; }
  const N = v.length;
  let cx = 0, cy = 0; for (const [x, y] of v) { cx += x; cy += y; } cx /= N; cy /= N;
  let R = 0; for (const [x, y] of v) R = Math.max(R, Math.hypot(x - cx, y - cy));
  return `const vec2 ${name}V[${N}] = vec2[${N}](${v.map(([x, y]) => `vec2(${fmt(x)},${fmt(y)})`).join(',')});
float ${name}(vec2 p){
  float far = length(p - vec2(${fmt(cx)}, ${fmt(cy)})) - ${fmt(R)};
  if(far > 1.5) return far;
  float d = 1e9, s = 1.0;
  for(int i = 0; i < ${N}; i++){
    vec2 vi = ${name}V[i], vj = ${name}V[i == 0 ? ${N - 1} : i - 1];
    vec2 e = vj - vi, w = p - vi;
    ${half ? 'if(i != 0){ ' : '{ '}vec2 b = w - e*clamp(dot(w, e)/dot(e, e), 0.0, 1.0); d = min(d, dot(b, b)); }
    bvec3 c = bvec3(p.y >= vi.y, p.y < vj.y, e.x*w.y > e.y*w.x);
    if(all(c) || all(not(c))) s = -s;
  }
  return s*sqrt(d); }
`;
}

const v2 = ([x, y]) => `vec2(${fmt(x)}, ${fmt(y)})`;
// GLSL: outlines + the rig. Needs smin() from the including shader.
export const HUMAN_GLSL = [
  polyFn('hTorso', TORSO, 4, true), polyFn('hUArm', UARM, 3, false), polyFn('hFArm', FARM, 3, false),
  polyFn('hThigh', THIGH, 3, false), polyFn('hShin', SHIN, 3, false), polyFn('hSide', SIDE.map(([x, y]) => [x*1.15, y]), 3, false), polyFn('hSideArm', SIDEARM.map(([x, y]) => [x*1.2, y]), 3, false),
].join('') + `
const vec2 H_SH = ${v2(SHOULDER)}, H_HIP = ${v2(HIP)};
const float H_UA = ${fmt(UA)}, H_TH = ${fmt(TH)};
vec2 hRot(vec2 v, float a){ float c = cos(a), s = sin(a); return vec2(c*v.x - s*v.y, s*v.x + c*v.y); }
// front figure, p in body units. aR / aL = (shoulder, elbow, hip, knee) in radians, 0 = hanging straight down,
// positive = away from the body. wf = width factor (1 athletic, < 1 slim). Returns the trunk + legs and the arms.
void hFront(vec2 p, vec4 aR, vec4 aL, float wf, out float core, out float arms){
  core = hTorso(vec2(abs(p.x)/wf, p.y))*wf;
  float legs = 1e5; arms = 1e5;
  for(int k = 0; k < 2; k++){
    vec4 a = k == 0 ? aR : aL;
    vec2 q = vec2(k == 0 ? p.x : -p.x, p.y);
    vec2 S = H_SH*vec2(wf, 1.0), E = S + hRot(vec2(0.0, -H_UA), a.x);
    vec2 l = hRot(q - S, -a.x); arms = min(arms, hUArm(l*vec2(1.0/wf, 1.0))*wf);
    l = hRot(q - E, -(a.x + a.y)); arms = min(arms, hFArm(l*vec2(1.0/wf, 1.0))*wf);
    vec2 Hp = H_HIP*vec2(wf, 1.0), K = Hp + hRot(vec2(0.0, -H_TH), a.z);
    l = hRot(q - Hp, -a.z); legs = min(legs, hThigh(l*vec2(1.0/wf, 1.0))*wf);
    l = hRot(q - K, -(a.z + a.w)); legs = min(legs, hShin(l*vec2(1.0/wf, 1.0))*wf);
  }
  core = smin(core, legs, 0.12);
}
// joint positions of a front figure (for rings / lights): which = 0 shoulder, 1 elbow, 2 hip, 3 knee
vec2 hJoint(int which, float side, vec4 a, float wf){
  vec2 S = H_SH*vec2(wf, 1.0), Hp = H_HIP*vec2(wf, 1.0);
  vec2 j = which == 0 ? S : which == 1 ? S + hRot(vec2(0.0, -H_UA), a.x) : which == 2 ? Hp : Hp + hRot(vec2(0.0, -H_TH), a.z);
  return vec2(j.x*side, j.y);
}
`;

// poses for the front figure, degrees: [right (shoulder, elbow, hip, knee), left (...)]
export const HUMAN_POSES = {
  stand: [[5, 3, -1.5, 1.5], [5, 3, -1.5, 1.5]],
  palms: [[11, 9, -1, 1.5], [11, 9, -1, 1.5]],
  open: [[62, -6, -2.5, 1], [62, -6, -2.5, 1]],
  raised: [[158, -6, 2, 0], [158, -6, 2, 0]],
  walk: [[11, 10, -3, 2], [4, -4, 3, -5]],
  wide: [[95, 4, 8, 0], [95, 4, 8, 0]],
  oneUp: [[165, 8, 5, 0], [22, -8, 3, 0]],
  vUp: [[145, -4, 9, 0], [145, -4, 9, 0]],
  hips: [[40, -112, 5, 0], [40, -112, 5, 0]],
  dance: [[128, 38, 24, -12], [58, -62, 3, 0]],
  plie: [[82, 82, 40, -42], [82, 82, 40, -42]],
  cross: [[26, -138, 3, 0], [26, -138, 3, 0]],
  reach: [[110, -10, -2, 2], [30, 50, 15, -4]],
};
const rad = (a) => a.map((v) => fmt(v * Math.PI / 180)).join(', ');
// GLSL constant arrays of poses: <name>R[i], <name>L[i]
export function poseTable(name, keys) {
  const R = keys.map((k) => `vec4(${rad(HUMAN_POSES[k][0])})`), L = keys.map((k) => `vec4(${rad(HUMAN_POSES[k][1])})`);
  return `const vec4 ${name}R[${keys.length}] = vec4[${keys.length}](${R.join(',')});
const vec4 ${name}L[${keys.length}] = vec4[${keys.length}](${L.join(',')});
`;
}
