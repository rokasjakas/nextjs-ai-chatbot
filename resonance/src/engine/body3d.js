// Human Body: real 3D human models (assets/body.bin, converted from the supplied OBJ files) with a digital rig:
// a 16-bone skeleton (pelvis, waist, chest, head, upper arms, forearms, hands, thighs, shins, feet) and per-vertex
// skin weights, so arms / legs / spine / head can be posed. Poses are joint directions; motion modes (breathing,
// walk cycle, dance on kick, floating) drive the rig over time. The figure is drawn into G-buffers (body mask +
// rim + part id, muscles / bones of the anatomy model, glowing vessel and nerve lines) and finished by one of
// several looks: rim-lit silhouette, light veins, cyber plating, x-ray, shaded, starry white, pixel dissolve.
import { Program, FULLSCREEN_VS, createTexture } from './gl.js';
import { EXTRA_MODELS, MODEL_EXTRA0, onModelsChanged } from './models3d.js';

const P = (key, label, min, max, value, extra = {}) => ({ key, label, min, max, value, ...extra });
const OPT = (key, label, options, value = 0, extra = {}) => ({ key, label, min: 0, max: options.length - 1, value, int: true, options: options.map((o, i) => [i, o]), ...extra });
// a trigger choice gets "Off" listed first; its value comes after the others, so saved shows keep their choice
const OFF = (d) => ({ ...d, max: d.options.length, options: [[d.options.length, 'Off'], ...d.options] });

export const BODY_MODELS = ['Man (anatomy)', 'Mannequin (male)', 'Wooden mannequin (female)', 'Wooden mannequin (male)', 'Head (digital face)', 'Face mask', 'Hand', 'Robot (woman)', ...EXTRA_MODELS.map((m) => m.name)];
const MODEL_KEYS = ['anatomy', 'mannequin', 'woodF', 'woodM', 'head', 'face', 'hand', 'robot', ...EXTRA_MODELS.map((m) => m.key)];
// a model you import is added to these lists too
onModelsChanged((t, i, e) => { BODY_MODELS[i] = e.name; if (t === 'add') MODEL_KEYS[i] = e.key; });
export const BODY_LOOKS = ['Solid + rim light', 'Light veins', 'Cyber plating', 'X-ray', 'Shaded 3D', 'Starry white', 'Pixel dissolve', 'Model colours (textured models)', 'Nebula smoke', 'Chrome (silver mirror)'];

// ---------------------------------------------------------------- poses
// every limb segment is a direction in the body frame: [abduction (sideways, away from the body), forward] degrees;
// keys with L / R override one side. spine = [bend forward, side bend, twist], head = [nod, tilt, turn], foot = flex.
export const POSES = {
  stand: { U: [5, 0], F: [5, 6], T: [2, 0], S: [2, 0] },
  palms: { U: [13, 0], F: [22, 4], T: [3, 0], S: [2, 0] },
  open: { U: [60, 4], F: [66, 8], T: [1, 0], S: [0, -8], foot: -35, head: [-8, 0, 0] },
  raised: { U: [155, 0], F: [162, 0], T: [4, 0], S: [3, 0], head: [-12, 0, 0] },
  tpose: { U: [90, 0], F: [90, 0], T: [3, 0], S: [2, 0] },
  hips: { U: [42, -12], F: [-55, 10], T: [6, 0], S: [5, 0] },
  cross: { U: [12, 22], F: [-82, 48], T: [3, 0], S: [2, 0] },
  // dance / paper poses
  oneUp: { UL: [165, 0], FL: [168, 0], UR: [18, 0], FR: [-20, 25], TL: [2, 0], TR: [16, 0], SR: [14, -8], spine: [0, -8, 0], head: [-10, 8, 0] },
  vUp: { U: [140, 8], F: [148, 10], T: [10, 0], S: [8, 0], head: [-15, 0, 0] },
  wide: { U: [95, 0], F: [100, 0], T: [14, 0], S: [12, 0] },
  strong: { U: [88, 0], F: [-5, 0], F2: 0, T: [18, 0], S: [8, 0], spine: [0, 0, 0] },
  reach: { UL: [120, 30], FL: [125, 35], UR: [25, -20], FR: [30, -10], TL: [-2, 15], SL: [0, -15], TR: [10, -20], SR: [8, -35], spine: [10, 4, 20] },
  crouch: { U: [30, 40], F: [10, 75], T: [22, 55], S: [14, -35], spine: [25, 0, 0], head: [-15, 0, 0] },
  lean: { UL: [70, 10], FL: [110, 10], UR: [10, -10], FR: [-30, 30], T: [6, 0], S: [4, 0], spine: [-6, 14, 0], head: [0, 18, 0] },
  kick: { U: [70, 0], F: [75, 0], TL: [8, 70], SL: [8, 40], TR: [4, 0], SR: [3, 0], spine: [-8, 0, 0] },
  pray: { U: [8, 30], F: [-35, 70], T: [2, 0], S: [2, 0], head: [20, 0, 0] },
  // free fall / ragdoll poses (Falling motion)
  ffSpread: { U: [112, -22], F: [125, -12], T: [24, -14], S: [20, -60], foot: -20, spine: [-16, 0, 0], head: [-22, 0, 0] },
  ffTuck: { U: [35, 55], F: [12, 105], T: [12, 85], S: [6, -15], spine: [32, 0, 0], head: [22, 0, 0] },
  ffUp: { U: [165, 12], F: [172, 4], T: [6, 12], S: [4, -35], head: [-16, 0, 0] },
  ffKnee: { UL: [135, 22], FL: [150, 0], UR: [62, -30], FR: [52, -65], TL: [16, 62], SL: [10, -18], TR: [8, -12], SR: [6, -48], spine: [-10, 10, 18], head: [-8, -12, 10] },
  ffFlail: { UL: [100, 42], FL: [152, 40], UR: [140, -32], FR: [102, -62], TL: [30, 22], SL: [26, -42], TR: [5, -26], SR: [10, -75], spine: [10, -10, -22], head: [-10, 15, 0] },
  ffDive: { U: [170, -6], F: [176, 0], T: [3, -6], S: [2, -10], foot: -30, spine: [-10, 0, 0], head: [-25, 0, 0] },
  ffSide: { UL: [80, 60], FL: [40, 95], UR: [150, -10], FR: [165, -5], TL: [40, 30], SL: [30, -40], TR: [12, -30], SR: [8, -70], spine: [5, 22, 10], head: [0, 20, 0] },
};
const FALL_POSES = ['ffSpread', 'ffTuck', 'ffUp', 'ffKnee', 'ffFlail', 'ffDive', 'ffSide', 'reach', 'open'];
const SKYDIVE_POSES = ['ffSpread', 'ffKnee', 'ffUp', 'open'];
const POSE_KEYS = ['stand', 'palms', 'open', 'raised', 'tpose', 'hips', 'cross'];
export const PAPER_POSES = ['oneUp', 'vUp', 'wide', 'strong', 'reach', 'crouch', 'lean', 'kick', 'raised', 'open', 'hips', 'pray', 'cross', 'palms'];
const DANCE = ['oneUp', 'vUp', 'wide', 'strong', 'reach', 'crouch', 'lean', 'kick', 'raised', 'open', 'hips', 'pray'];
export const DANCE_POSES = DANCE;

const D2R = Math.PI / 180;
// flat pose vector: per side (L, R): U a f, F a f, T a f, S a f, foot  (9 values each) + spine 3 + head 3
function poseVec(p) {
  const v = [];
  for (const s of ['L', 'R']) {
    for (const k of ['U', 'F', 'T', 'S']) { const a = p[k + s] || p[k] || [0, 0]; v.push(a[0], a[1]); }
    v.push(p['foot' + s] ?? p.foot ?? 0);
  }
  v.push(...(p.spine || [0, 0, 0]), ...(p.head || [0, 0, 0]));
  return v;
}
const PV = Object.fromEntries(Object.entries(POSES).map(([k, p]) => [k, poseVec(p)]));
const lerpV = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);

// ---------------------------------------------------------------- small math (column-major 4x4)
const ident = () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
function mul(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; }
  return o;
}
const xf = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
// 3x3 rotations as arrays [r00 r10 r20 r01 r11 r21 r02 r12 r22] (column-major)
const R3 = {
  id: () => [1, 0, 0, 0, 1, 0, 0, 0, 1],
  x: (a) => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, s, 0, -s, c]; },
  y: (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, -s, 0, 1, 0, s, 0, c]; },
  z: (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, s, 0, -s, c, 0, 0, 0, 1]; },
  mul: (a, b) => { const o = []; for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) { let s = 0; for (let k = 0; k < 3; k++) s += a[k * 3 + r] * b[c * 3 + k]; o[c * 3 + r] = s; } return o; },
  ap: (m, v) => [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]],
  // shortest rotation taking unit u to unit v
  arc: (u, v) => {
    const c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const d = u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
    if (d < -0.9999) return R3.x(Math.PI);
    const k = 1 / (1 + d);
    return [c[0] * c[0] * k + d, c[0] * c[1] * k + c[2], c[0] * c[2] * k - c[1],
      c[1] * c[0] * k - c[2], c[1] * c[1] * k + d, c[1] * c[2] * k + c[0],
      c[2] * c[0] * k + c[1], c[2] * c[1] * k - c[0], c[2] * c[2] * k + d];
  },
};
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
// bone matrix: rotate by R about the rest joint J, then move the joint to its posed place Jw
function boneM(R, J, Jw) {
  const m = ident();
  m[0] = R[0]; m[1] = R[1]; m[2] = R[2]; m[4] = R[3]; m[5] = R[4]; m[6] = R[5]; m[8] = R[6]; m[9] = R[7]; m[10] = R[8];
  const rj = R3.ap(R, J);
  m[12] = Jw[0] - rj[0]; m[13] = Jw[1] - rj[1]; m[14] = Jw[2] - rj[2];
  return m;
}
// limb direction in the body frame (s = +1 left side (+x), -1 right side)
const dir = (a, f, s) => [s * Math.sin(a * D2R) * Math.cos(f * D2R), -Math.cos(a * D2R) * Math.cos(f * D2R), Math.sin(f * D2R)];

// models without a skeleton (hand, head, face mask) move as one piece: tilt / turn / roll and a motion
const xIdx = (f) => EXTRA_MODELS.map((m, i) => (f(m) ? MODEL_EXTRA0 + i : -1)).filter((i) => i >= 0);
export const STATIC_IDX = [4, 5, 6, ...xIdx((m) => !m.rig)];            // BODY_MODELS that are rigid
export const RIGGED_IDX = [0, 1, 2, 3, 7, ...xIdx((m) => m.rig)];
export const PARTS_IDX = xIdx((m) => m.parts);                          // models that come apart (explode)
export const STATIC_MOTIONS = ['Still', 'Sway', 'Nod', 'Float', 'Spin', 'Beat bounce', 'Wave', 'Look around', 'Shake on kick', 'Tilt on beat'];
export const staticParams = (sec = 'Model motion') => [
  OPT('smotion', 'Motion', STATIC_MOTIONS, 1, { sec, models: STATIC_IDX }),
  P('samt', 'Motion amount', 0, 2, 1, { models: STATIC_IDX }), P('sspeed', 'Motion speed', 0, 4, 1, { models: STATIC_IDX }),
  P('stilt', 'Tilt (forward / back °)', -90, 90, 0, { models: STATIC_IDX }), P('sturn', 'Turn (°)', -180, 180, 0, { models: STATIC_IDX }),
  P('sroll', 'Roll (side °)', -90, 90, 0, { models: STATIC_IDX }),
  P('explode', 'Explode (pieces apart)', 0, 2, 0, { models: PARTS_IDX }),
  OPT('explOn', 'Explode on', ['Slider only', 'Kick', 'Bass', 'Level', 'Open / close every N beats', 'Breathing (slow)'], 0, { models: PARTS_IDX }),
  P('explN', 'Every N beats', 1, 32, 4, { int: true, models: PARTS_IDX }), P('explSpin', 'Pieces tumble', 0, 2, 0.5, { models: PARTS_IDX }),
];
// static models: the rigid bone, and for models that come apart one bone per piece group, pushed out along its
// direction from the centre (and tumbling a little)
export function staticBones(m, prm, t, a, bones) {
  const S = staticBone(prm, t, a);
  bones[0] = S;
  if (!m.explode) return;
  const mo = Math.round(prm.explOn ?? 0), N = Math.max(1, prm.explN ?? 4);
  let e = prm.explode ?? 0;
  if (mo === 1) e *= Math.exp(-(a.kickT ?? 9) * 4);
  else if (mo === 2) e *= Math.min(1, (a.bass ?? 0) * 1.6);
  else if (mo === 3) e *= Math.min(1, (a.level ?? 0) * 2);
  else if (mo === 4) { const ph = ((a.clock || t * 2) / N) % 2; e *= ph < 1 ? 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, ph * 2)) : 0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, (ph - 1) * 2)); }
  else if (mo === 5) e *= 0.5 - 0.5 * Math.cos(t * 0.8);
  const sp = (prm.explSpin ?? 0.5) * e;
  for (const g of m.explode) {
    const d = g.d, c = g.c, k = e * 45;
    const R = R3.mul(R3.y(sp * g.r[0]), R3.x(sp * g.r[1]));
    bones[g.bone] = mul(S, boneM(R, c, [c[0] + d[0] * k, c[1] + d[1] * k, c[2] + d[2] * k]));
  }
}
export function staticBone(prm, t, a) {
  const mo = Math.round(prm.smotion ?? 1), A = prm.samt ?? 1, T = t * (prm.sspeed ?? 1);
  const k = Math.exp(-(a.kickT ?? 9) * 7), bt = (a.clock || t * 2);
  let rx = prm.stilt || 0, ry = prm.sturn || 0, rz = prm.sroll || 0, ox = 0, oy = 0, pivot = [0, 85, 0];
  if (mo === 1) { rz += 12 * A * Math.sin(T * 1.3); ry += 10 * A * Math.sin(T * 0.7); ox = 3 * A * Math.sin(T * 1.3); }
  else if (mo === 2) rx += 14 * A * Math.sin(T * 2.2);
  else if (mo === 3) { oy = 8 * A * Math.sin(T * 0.9); rz += 6 * A * Math.sin(T * 0.6); ry += 8 * A * Math.sin(T * 0.45); }
  else if (mo === 4) ry += (T * 70 * A) % 360;
  else if (mo === 5) { oy = 12 * A * k; rx -= 10 * A * k; }
  else if (mo === 6) { rz += 25 * A * Math.sin(T * 6); pivot = [0, 12, 0]; }     // from the bottom (the wrist of the hand)
  else if (mo === 7) { ry += 35 * A * Math.sin(T * 0.5); rx += 12 * A * Math.sin(T * 0.37 + 1); }
  else if (mo === 8) { rz += 14 * A * k * Math.sin(T * 40); ox = 4 * A * k * Math.sin(T * 33); }
  else if (mo === 9) { const g = Math.sin(bt * Math.PI); rz += 14 * A * g; rx += 5 * A * Math.abs(g); }
  const R = R3.mul(R3.y(ry * D2R), R3.mul(R3.x(rx * D2R), R3.z(rz * D2R)));
  return boneM(R, pivot, [pivot[0] + ox, pivot[1] + oy, pivot[2]]);
}

// the 16 bone matrices for pose vector v on a model with joints J (cm); off = root offset
export function rigPose(J, v, off = [0, 0, 0]) {
  const M = new Array(16);
  const sp = v.slice(18, 21).map((x) => x * D2R), hd = v.slice(21, 24).map((x) => x * D2R);
  const root = J.root;
  const Rp = R3.mul(R3.y(sp[2] * 0.25), R3.z(sp[1] * 0.2));
  M[0] = boneM(Rp, root, [root[0] + off[0], root[1] + off[1], root[2] + off[2]]);
  const half = R3.mul(R3.y(sp[2] * 0.35), R3.mul(R3.z(sp[1] * 0.4), R3.x(sp[0] * 0.45)));
  const Rw = R3.mul(Rp, half);
  M[1] = boneM(Rw, J.waist, xf(M[0], J.waist));
  const Rc = R3.mul(Rw, R3.mul(R3.y(sp[2] * 0.4), R3.mul(R3.z(sp[1] * 0.4), R3.x(sp[0] * 0.55))));
  M[2] = boneM(Rc, J.chest, xf(M[1], J.chest));
  const Rh = R3.mul(Rc, R3.mul(R3.y(hd[2]), R3.mul(R3.z(hd[1]), R3.x(hd[0]))));
  M[3] = boneM(Rh, J.neck, xf(M[2], J.neck));
  for (let si = 0; si < 2; si++) {
    const s = si === 0 ? 1 : -1, S = si === 0 ? 'L' : 'R', o = si * 9, b = si === 0 ? [4, 5, 6, 10, 11, 12] : [7, 8, 9, 13, 14, 15];
    // arm
    const sh = J['sh' + S], el = J['el' + S], wr = J['wr' + S];
    const tU = norm(R3.ap(Rc, dir(v[o], v[o + 1], s)));
    const Ru = R3.arc(norm(sub(el, sh)), tU);
    M[b[0]] = boneM(Ru, sh, xf(M[2], sh));
    const tF = norm(R3.ap(Rc, dir(v[o + 2], v[o + 3], s)));
    const Rf = R3.mul(R3.arc(norm(R3.ap(Ru, norm(sub(wr, el)))), tF), Ru);
    M[b[1]] = boneM(Rf, el, xf(M[b[0]], el));
    M[b[2]] = boneM(Rf, wr, xf(M[b[1]], wr));
    // leg
    const hp = J['hip' + S], kn = J['kn' + S], an = J['an' + S];
    const tT = norm(R3.ap(Rp, dir(v[o + 4], v[o + 5], s)));
    const Rt = R3.arc(norm(sub(kn, hp)), tT);
    M[b[3]] = boneM(Rt, hp, xf(M[0], hp));
    const tS = norm(R3.ap(Rp, dir(v[o + 6], v[o + 7], s)));
    const Rs = R3.mul(R3.arc(norm(R3.ap(Rt, norm(sub(an, kn)))), tS), Rt);
    M[b[4]] = boneM(Rs, kn, xf(M[b[3]], kn));
    M[b[5]] = boneM(R3.mul(Rs, R3.x(-v[o + 8] * D2R)), an, xf(M[b[4]], an));
  }
  return M;
}

// rest pose of each model (the pose vector that reproduces the model as built) is measured from its joints,
// so the same pose looks the same on every model
function restVec(J) {
  const ang = (a, b, s) => { const d = norm(sub(b, a)); return [Math.atan2(s * d[0], -d[1]) / D2R, Math.asin(Math.max(-1, Math.min(1, d[2]))) / D2R]; };
  const v = [];
  for (const [S, s] of [['L', 1], ['R', -1]]) {
    v.push(...ang(J['sh' + S], J['el' + S], s), ...ang(J['el' + S], J['wr' + S], s), ...ang(J['hip' + S], J['kn' + S], s), ...ang(J['kn' + S], J['an' + S], s), 0);
  }
  return v.concat([0, 0, 0, 0, 0, 0]);
}

// ---------------------------------------------------------------- shaders
const VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos; layout(location=1) in vec4 aBW; layout(location=2) in vec3 aN;
uniform mat4 uB[16]; uniform mat4 uVP; uniform mat3 uView;
out vec3 vN; out vec3 vW; flat out float vId;
void main(){
  vec4 p = vec4(aPos*0.01, 1.0);
  int b0 = int(aBW.x + 0.5), b1 = int(aBW.y + 0.5); float w = aBW.z/255.0;
  mat4 M = uB[b0]*(1.0 - w) + uB[b1]*w;
  vec4 wp = M*p;
  vN = uView*(mat3(M)*aN); vW = wp.xyz; vId = aBW.w;
  gl_Position = uVP*wp;
}`;
// skin: mask, rim (facing away = 1), light, part id
const FS_SKIN = `#version 300 es
precision highp float;
in vec3 vN; in vec3 vW; flat in float vId; out vec4 o;
uniform float uEye;
void main(){
  vec3 n = normalize(vN); if(!gl_FrontFacing) n = -n;
  float rim = 1.0 - abs(n.z);
  float dif = clamp(dot(n, normalize(vec3(-0.4, 0.6, 0.7))), 0.0, 1.0);
  o = vec4(1.0, rim, dif, uEye > 0.5 ? 1.0 : vId/255.0);
}`;
// model colours (the robot's texture, baked per vertex); other models are a plain light grey
const VS_COL = VS.replace('layout(location=2) in vec3 aN;', 'layout(location=2) in vec3 aN; layout(location=3) in vec4 aCol;')
  .replace('flat out float vId;', 'flat out float vId; out vec3 vCol;').replace('vId = aBW.w;', 'vId = aBW.w; vCol = aCol.rgb;');
const FS_COL = `#version 300 es
precision highp float;
in vec3 vN; in vec3 vW; flat in float vId; in vec3 vCol; out vec4 o;
void main(){ o = vec4(vCol, 1.0); }`;
// inner layers: muscles (id + light), bones (rim)
const FS_INNER = `#version 300 es
precision highp float;
in vec3 vN; in vec3 vW; flat in float vId; out vec4 o;
void main(){
  vec3 n = normalize(vN); if(!gl_FrontFacing) n = -n;
  float dif = clamp(dot(n, normalize(vec3(-0.4, 0.6, 0.7))), 0.0, 1.0)*0.8 + 0.2;
  o = vec4(vId/255.0, dif, 0.35 + 0.65*pow(1.0 - abs(n.z), 1.5), 1.0);
}`;
// vessels / nerves: additive lines with a pulse running out from the heart on every hit
const FS_LINE = `#version 300 es
precision highp float;
in vec3 vN; in vec3 vW; flat in float vId; out vec4 o;
uniform vec3 uCh; uniform float uWave, uWaveAmt, uTime;
void main(){
  float d = length(vW - vec3(0.0, 128.0, 6.0));
  float pulse = exp(-pow((d - uWave)/9.0, 2.0))*uWaveAmt;
  float flick = 0.75 + 0.25*sin(vW.y*0.35 - uTime*2.0 + vW.x*0.2);
  o = vec4(uCh*(0.32*flick + 1.6*pulse), 1.0);
}`;
// chrome: a silver mirror reflecting a dark studio with soft boxes and a bright horizon
const FS_CHROME = `#version 300 es
precision highp float;
in vec3 vN; in vec3 vW; flat in float vId; out vec4 o;
uniform float uHue;
vec3 env(vec3 r){
  float y = r.y;
  vec3 c = mix(vec3(0.015), vec3(0.62, 0.65, 0.72), smoothstep(-0.1, 0.8, y));
  c += vec3(1.0)*exp(-pow(y*8.0, 2.0))*0.95;                                       // horizon line
  c += vec3(1.0)*smoothstep(0.32, 0.22, abs(r.x - 0.5))*smoothstep(0.15, 0.3, y)*smoothstep(0.95, 0.7, y)*1.3;   // soft box
  c += vec3(0.95, 0.97, 1.0)*exp(-pow((r.x + 0.62)*5.0, 2.0))*smoothstep(-0.25, 0.35, y)*0.85;               // strip light
  c += vec3(0.35, 0.37, 0.42)*smoothstep(0.0, -0.7, y)*(0.5 + 0.5*sin(r.x*9.0));                              // floor
  return c*(0.82 + 0.18*sin(r.x*17.0 + r.y*5.0));
}
void main(){
  vec3 n = normalize(vN); if(!gl_FrontFacing) n = -n;
  vec3 r = reflect(vec3(0.0, 0.0, -1.0), n);
  float fr = pow(1.0 - abs(n.z), 3.0);
  vec3 c = env(r)*vec3(0.93, 0.95, 1.0);
  c = mix(c*0.9, vec3(1.0), fr*0.3);
  o = vec4(c, 1.0);
}`;
// pixel smear: every strip of pixels is dragged out into a streak behind the figure, with prism colours,
// the length driven by the music
const SMEAR = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uSrc;
uniform vec2 uRes, uDir; uniform float uLen, uStrip, uJag, uPrism, uFade, uBright, uMode, uSeed, uTime;
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
vec3 spec(float x){ return clamp(abs(mod(x*6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }
void main(){
  vec2 P = vUv*uRes;
  vec2 d = normalize(uDir), pp = vec2(-d.y, d.x);
  int mode = int(uMode + 0.5);
  // prism split of the figure itself (red and blue pulled apart along the streaks)
  float sh = uPrism*min(uLen, 0.3)*uRes.y*0.03 + uPrism*1.5;
  vec4 base = texture(uSrc, vUv);
  vec4 bR = texture(uSrc, (P - d*sh)/uRes), bB = texture(uSrc, (P + d*sh)/uRes);
  base.rgb = vec3(mix(base.r, bR.r, 0.8), base.g, mix(base.b, bB.b, 0.8));
  base.a = max(base.a, max(bR.a, bB.a)*0.8);
  if(uLen < 0.002){ o = base; return; }
  float sw = max(1.0, uStrip);
  float sid = floor(dot(P, pp)/sw);
  float h = hash(vec2(sid*0.0131, uSeed)), h2 = hash(vec2(sid*0.0173 + 3.1, uSeed + 7.1));
  // this strip's streak length (px): uneven strips, a few very long ones
  float L = uLen*uRes.y*mix(1.0, pow(h, 2.4)*1.8 + 0.05, uJag);
  // hard modes sample down the middle of the strip, so each strip becomes one flat streak
  vec2 Pc = mode == 3 ? P : pp*(sid + 0.5)*sw + d*dot(P, d);
  vec3 acc = vec3(0.0); float aa = 0.0;
  for(int i = 1; i <= 56; i++){
    float s = float(i)/56.0;
    vec2 q = (Pc - d*L*s)/uRes;
    if(q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) continue;
    vec4 c = texture(uSrc, q);
    float w = mode == 2 ? 1.0 : mix(1.0, pow(1.0 - s, 1.6), uFade);
    vec3 tint = mix(vec3(1.0), mix(vec3(0.75), spec(fract(s*0.85 + h2*0.35 - uTime*0.05))*1.3, 0.85), uPrism*smoothstep(0.02, 0.3, s));
    acc = max(acc, c.rgb*tint*w);
    aa = max(aa, c.a*w);
  }
  // the figure stays readable: the streaks show mostly outside it
  acc *= uBright*(mode == 3 ? 0.9 : 1.0)*(1.0 - 0.8*smoothstep(0.3, 0.9, base.a));
  o = vec4(max(base.rgb, acc), max(base.a, clamp(aa*uBright, 0.0, 1.0)));
}`;
const COMP = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uG0, uG1, uG2;
uniform vec2 uRes; uniform float uTime, uLook, uModel, uHue, uLines, uGlow, uBody, uLit, uKick, uAnat;
// running rim lights: lines that run along the outline of the figure
uniform float uRL, uRLN, uRLLen, uRLW, uRLTapS, uRLTapE, uRLFade, uRLPh, uRLBright, uRLGlow, uRLHue, uRLSpread, uRLBeat, uRLSat;
uniform vec2 uCtr; uniform float uFigH;
vec3 hsv(float h, float s, float v){ vec3 k = clamp(abs(mod(h*6.0 + vec3(0,4,2), 6.0) - 3.0) - 1.0, 0.0, 1.0); return v*mix(vec3(1.0), k, s); }
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
void main(){
  int look = int(uLook + 0.5);
  vec2 px = 1.0/uRes;
  vec2 uv = vUv;
  float cellA = 1.0, cellShade = 1.0;
  if(look == 8){
    // nebula smoke: the figure dissolves into glowing smoke that drifts upward, stars behind
    vec2 w = vec2(noise(vUv*6.0 + vec2(0.0, -uTime*0.4)), noise(vUv*6.0 + vec2(5.2, -uTime*0.35))) - 0.5;
    vec2 w2 = vec2(noise(vUv*18.0 - uTime*0.6), noise(vUv*18.0 + 3.1 - uTime*0.5)) - 0.5;
    vec2 q = vUv + w*0.05 + w2*0.012;
    float d = 0.0;
    for(int i = 0; i < 12; i++){ float a = float(i)*0.5236; vec2 dd = vec2(cos(a), sin(a));
      d += texture(uG0, q + dd*px*6.0).r + texture(uG0, q + dd*px*20.0 + w*0.03).r*0.6 + texture(uG0, q + dd*px*45.0 + w*0.06 + vec2(0.0, -0.02)).r*0.35; }
    d /= 12.0*1.95;
    float core = texture(uG0, q).r;
    float n = noise(vUv*9.0 + w*3.0 - vec2(0.0, uTime*0.5))*0.6 + noise(vUv*25.0 - uTime*0.3)*0.4;
    float n2 = noise(vUv*40.0 + w*6.0 - vec2(0.0, uTime*0.8));
    float D = (core*0.4 + d*0.75)*(0.2 + 1.1*n*n + 0.3*n2);
    vec3 c1 = hsv(uHue, 0.6, 1.0), c2 = hsv(uHue - 0.08, 0.35, 1.0);
    vec3 col = mix(c1*0.45, c2*0.8, n)*D*(1.0 + uKick*0.4)*(0.5 + uLines*0.3);
    col += vec3(0.95, 0.95, 1.0)*smoothstep(0.7, 1.2, D)*0.35;
    vec2 sc = floor(vUv*uRes/3.0);
    float star = step(0.996, hash(sc))*(0.5 + 0.5*sin(uTime*3.0 + hash(sc + 1.0)*30.0))*uGlow*0.5;
    col += star;
    o = vec4(col, clamp(max(D*1.2, star), 0.0, 1.0)); return;
  }
  if(look == 6){
    // pixel dissolve: square cells; on the right side they break off and drift away
    float cs = 14.0;
    vec2 cid = floor(vUv*uRes/cs), cc = (cid + 0.5)*cs/uRes;
    float h = hash(cid), h2 = hash(cid + 7.3), tq = floor(uTime*12.0);
    float side = smoothstep(0.42, 0.62, cc.x + (h2 - 0.5)*0.12);
    float drift = side*pow(h, 2.0)*(0.22 + 0.15*uLit);
    uv = cc - vec2(drift, 0.0);
    cellA = step(h2*0.9, 1.0 - side*0.8)*(1.0 - step(0.985, hash(cid + tq)));
    cellShade = hash(cid + 3.1);
    vec2 f = abs(fract(vUv*uRes/cs) - 0.5);
    cellA *= 1.0 - step(0.44, max(f.x, f.y))*step(0.6, h2);
  }
  vec4 g0 = texture(uG0, uv), g1 = texture(uG1, uv), g2 = texture(uG2, uv);
  float m = g0.r;
  // outline from the mask, glow from a ring of samples
  float mx = 0.0, gl = 0.0;
  for(int i = 0; i < 12; i++){
    float a = float(i)*0.5236;
    vec2 d = vec2(cos(a), sin(a));
    mx = max(mx, abs(texture(uG0, uv + d*px*1.5).r - m));
    gl += texture(uG0, uv + d*px*14.0).r + texture(uG0, uv + d*px*34.0).r*0.6 + texture(uG0, uv + d*px*70.0).r*0.3;
  }
  gl /= 12.0*1.9;
  // part / muscle seams (id edges)
  float idc = g0.a, seam = 0.0, mseam = 0.0;
  for(int i = 0; i < 4; i++){
    vec2 d = i == 0 ? vec2(1,0) : i == 1 ? vec2(-1,0) : i == 2 ? vec2(0,1) : vec2(0,-1);
    vec4 s0 = texture(uG0, uv + d*px*1.5), s1 = texture(uG1, uv + d*px*1.5);
    seam = max(seam, step(0.003, abs(s0.a - idc))*s0.r);
    mseam = max(mseam, step(0.003, abs(s1.r - g1.r))*step(0.001, s1.r + g1.r));
  }
  seam *= m;
  vec3 lc = hsv(uHue, 0.9, 1.0);
  float rim = pow(g0.g, 2.5);
  vec3 col = vec3(0.0);
  float inside = m;
  if(look == 0){
    col = vec3(uBody)*(0.6 + 0.4*g0.b) + lc*(rim*1.1 + mx*0.6)*uLines;
  } else if(look == 1){
    vec3 v = uAnat > 0.5 ? (g2.r*mix(vec3(1.0), lc, 0.35) + g2.g*mix(vec3(1.0), lc, 0.15) + g2.b*vec3(0.85, 0.9, 1.0)*0.7) : vec3(0.0);
    if(uAnat < 0.5){
      float n = noise(vec2(uv.x*60.0 + noise(uv*vec2(8.0, 3.0))*6.0, uv.y*5.0));
      v = vec3(smoothstep(0.93, 0.995, 1.0 - abs(2.0*n - 1.0)))*(0.6 + 0.6*uKick) + seam*0.6;
    }
    col = vec3(uBody) + v*uLines*1.4 + lc*rim*0.4*uLines;
  } else if(look == 2){
    float lines = uAnat > 0.5 ? mseam*step(0.01, g1.g) : seam;
    lines = max(lines, mx);
    col = vec3(uBody) + mix(vec3(1.0), lc, 0.2)*lines*uLines*(0.9 + 0.5*uKick) + lc*rim*0.6*uLines;
  } else if(look == 3){
    vec3 xb = vec3(0.55, 0.8, 1.0);
    vec3 bone = uAnat > 0.5 ? xb*g1.b*step(0.01, g1.g + g1.b)*1.2 : vec3(0.0);
    col = lc*0.08 + mix(xb, lc, 0.4)*rim*0.9*uLines + bone*uLines + (g2.r + g2.g + g2.b)*0.12*xb;
    col += vec3(uBody)*0.3;
  } else if(look == 4){
    vec3 base = uAnat > 0.5 && g1.g > 0.0 ? mix(vec3(0.55, 0.12, 0.1), lc, 0.3)*(0.35 + 0.9*g1.g) : mix(vec3(0.75), lc, 0.15)*(0.25 + 0.85*g0.b);
    col = base*(0.4 + uBody*1.5) + lc*rim*0.4*uLines + (uAnat > 0.5 ? (g2.r*vec3(0.5, 0.6, 1.0) + g2.g*vec3(1.0, 0.3, 0.25))*0.5 : vec3(0.0));
  } else if(look == 9){
    // chrome: the mirror shading, a cool rim
    col = g2.rgb*(0.85 + uBody*3.0) + mix(vec3(1.0), lc, 0.5)*rim*0.18*uLines;
  } else if(look == 7){
    // the model's own colours, lit, with a little rim
    col = g2.rgb*(0.3 + 0.85*g0.b)*(0.75 + uBody*3.0) + lc*rim*0.3*uLines;
  } else if(look == 5){
    float sp = step(0.972, hash(floor(vUv*uRes/3.0)))*(0.5 + 0.5*noise(vUv*7.0));
    col = mix(vec3(0.96), lc, 0.12 + 0.2*uKick)*(1.0 - 0.85*sp) - mx*0.3;
    vec2 sc = floor(vUv*uRes/3.0);
    float star = step(0.9965, hash(sc + 9.1))*(0.5 + 0.5*sin(uTime*2.0 + hash(sc + 1.0)*20.0));
    col = mix(vec3(star), col, inside);
    inside = max(inside, star);
  } else {
    col = vec3(mix(0.03, 0.4, cellShade)*(0.5 + uBody*8.0)) + lc*rim*0.25*uLines;
    inside *= cellA;
  }
  // eyes of the anatomy model glow a little
  if(g0.a > 0.99) col += lc*0.5*uLines;
  // light up
  vec3 litc = mix(lc, vec3(1.0), 0.8);
  col = mix(col, litc*(0.85 + 0.15*g0.b) + lc*rim*0.5, uLit*m*(look == 5 ? 0.4 : 1.0));
  col *= inside > 0.0 ? 1.0 : 0.0;
  vec3 gc = look == 5 ? vec3(1.0) : look == 9 ? mix(vec3(1.0), lc, 0.35) : lc;
  float glow = gl*(1.0 - m)*uGlow*(0.6 + 0.9*uLit)*(look == 6 ? 0.3 : 1.0);
  col += gc*glow;
  float al = max(inside*m, clamp(glow*1.2, 0.0, 1.0));
  if(look == 5) al = max(al, inside);
  if(uRL > 0.5){
    // distance (px) to the outline: rings of samples, the nearest one on the other side of the edge
    float sc = uRes.y/1080.0;
    float maxD = max(4.0, (uRLW*0.5 + uRLW*uRLGlow*2.0 + 3.0)*sc);
    float d = 1e3, step0 = max(1.0, maxD/10.0);
    for(int r = 1; r <= 10; r++){
      float rr = float(r)*step0;
      for(int i = 0; i < 8; i++){
        float a = float(i)*0.785398 + float(r)*0.39;
        float smp = texture(uG0, uv + vec2(cos(a), sin(a))*px*rr).r;
        if(abs(smp - m) > 0.5) d = min(d, rr);
      }
      if(d < 1e3) break;
    }
    d = max(0.0, d - step0*0.5);
    if(d < maxD){
      vec2 q = (vUv - uCtr)*vec2(uRes.x/uRes.y, 1.0);
      float ang = atan(q.y, q.x)/6.2831853 + 0.5;
      float hgt = (vUv.y - uCtr.y)/max(0.05, uFigH) + 0.5;
      int md = int(uRL + 0.5);
      // position along the run (0..1, it wraps)
      float s = md == 2 ? hgt : md == 3 ? 1.0 - hgt : md == 4 ? ang + hgt*1.5 : md == 5 ? length(q)/max(0.05, uFigH)*1.6 : ang;
      int N = int(uRLN + 0.5);
      float best = 0.0, bw = 0.0; float bi = 0.0;
      for(int i = 0; i < 24; i++){
        if(i >= N) break;
        float fi = float(i);
        float hi = fi/float(N);
        float sp = 1.0;
        if(md == 6){ hi = hash(vec2(fi, 3.7)); sp = mix(0.45, 1.6, hash(vec2(fi, 9.1)))*(hash(vec2(fi, 1.3)) > 0.3 ? 1.0 : -1.0); }
        float head = fract(hi + uRLPh*sp);
        float x = sp >= 0.0 ? fract(head - s) : fract(s - head);   // how far behind the head
        if(x > uRLLen) continue;
        float u = 1.0 - x/max(1e-3, uRLLen);                      // 1 = head, 0 = tail end
        float wmul = smoothstep(0.0, uRLTapE + 1e-3, u)*smoothstep(0.0, uRLTapS + 1e-3, 1.0 - u);
        wmul = mix(1.0, wmul, step(1e-3, uRLTapE + uRLTapS));
        float inten = mix(1.0, pow(u, 1.5), uRLFade)*(0.35 + 0.65*sqrt(max(wmul, 0.0)));
        float hw = max(0.5, uRLW*0.5*sc*max(wmul, 0.05));
        float core = 1.0 - smoothstep(hw - 0.75, hw + 0.75, d);
        float halo = exp(-max(0.0, d - hw)/(hw*2.5 + 2.0))*uRLGlow*0.6;
        float v = (core + halo)*inten;
        if(v > best){ best = v; bi = fi; }
      }
      vec3 rc = hsv(uRLHue + uRLSpread*bi/max(1.0, float(N)), uRLSat, 1.0);
      float rl = best*uRLBright*(1.0 + uRLBeat);
      col += mix(rc, vec3(1.0), 0.25*smoothstep(0.8, 1.6, rl))*rl;
      al = max(al, clamp(rl, 0.0, 1.0));
    }
  }
  o = vec4(clamp(col, 0.0, 1.0), clamp(al, 0.0, 1.0));
}`;


// Paper Figures: the figures' mask drawn as etched ink on paper (stop motion, boiling lines, crown, thorns)
const PAPER = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uG0;
uniform vec2 uRes; uniform float uFrame, uTq, uKick;
uniform vec3 uHead[3]; uniform int uHeads;
uniform float uBoil, uDeform, uRing, uCrown, uEtch, uHue, uPaper, uInk, uGlitch, uAbstract, uFlash, uScale;
vec3 hsv(float h, float s, float v){ vec3 k = clamp(abs(mod(h*6.0 + vec3(0,4,2), 6.0) - 3.0) - 1.0, 0.0, 1.0); return v*mix(vec3(1.0), k, s); }
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
float hash1(float n){ return fract(sin(n)*43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float s = 0.0, a = 0.5; for(int i = 0; i < 5; i++){ s += a*noise(p); p *= 2.03; a *= 0.5; } return s; }
float smin(float a, float b, float k){ float h = clamp(0.5 + 0.5*(b - a)/k, 0.0, 1.0); return mix(b, a, h) - k*h*(1.0 - h); }
float rcone(vec2 p, vec2 a, vec2 b, float r1, float r2){ vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba)/dot(ba, ba), 0.0, 1.0); return length(pa - ba*h) - mix(r1, r2, h); }
const float TAU = 6.2831853;
uniform float uRingA, uShapeA, uShapeB, uMorph, uTeeth, uTeethN, uTeethL, uRingW, uRingR, uWobble, uWobT, uRings, uRingKick, uSpinDir, uSeedA, uSeedB;
float poly(float a, float n){ float h = TAU/n; float b = mod(a - TAU*0.25, h) - h*0.5; return cos(h*0.5)/cos(b); }
float shapeR(float a, float s, float seed){
  int i = int(s + 0.5);
  if(i == 1) return poly(a + TAU/8.0, 4.0)*0.86;                                           // square
  if(i == 2) return poly(a, 3.0)*0.78;                                                     // triangle
  if(i == 3) return poly(a, 6.0)*0.95;                                                     // hexagon
  if(i == 4) return 0.6 + 0.5*pow(abs(cos((a - TAU*0.25)*2.5)), 3.0);                    // star
  if(i == 5) return 0.92 + 0.08*smoothstep(-0.25, 0.25, sin(a*10.0));                      // gear
  if(i == 6) return 0.9 + 0.12*cos(a*6.0);                                                 // flower
  if(i == 7) return 0.85 + 0.3*(noise(vec2(cos(a), sin(a))*1.6 + seed*7.31) - 0.5)*1.6;    // blob
  return 1.0;                                                                              // circle
}
float ringShape(float a, float k){
  float r = mix(shapeR(a, uShapeA, uSeedA), shapeR(a, uShapeB, uSeedB), smoothstep(0.0, 1.0, uMorph));
  // wobble: the line breathes and bends, slowly, plus a ripple on the kick
  r *= 1.0 + uWobble*0.12*(noise(vec2(cos(a), sin(a))*1.3 + vec2(uWobT*0.35 + k*3.1, k)) - 0.5)*2.0
           + uWobble*0.03*sin(a*7.0 + uWobT*2.0 + k);
  return r;
}
void main(){
  vec2 uv = vUv; float asp = uRes.x/uRes.y; float frame = uFrame, tq = uTq;
  float band = floor(uv.y*140.0), gl = uGlitch;
  uv.x += step(1.0 - 0.12*gl, hash1(band*1.7 + frame*0.37))*(hash1(band + frame) - 0.5)*0.04*gl;
  vec2 p = (uv - 0.5)*2.0; p.x *= asp;
  // noise deformation (redrawn every stop-motion frame) + boil
  vec2 dq = vec2(fbm(p*1.6 + vec2(tq*0.15, frame*0.013)), fbm(p*1.6 + vec2(5.2, 1.3) - tq*0.12)) - 0.5;
  vec2 duv = dq*0.045*uDeform + (vec2(noise(p*22.0 + frame*3.1), noise(p*22.0 - frame*2.3)) - 0.5)*0.003*uBoil;
  vec2 q = uv + duv*vec2(1.0/asp, 1.0);
  vec2 px = 1.0/uRes;
  float m = texture(uG0, q).r;
  // a soft "depth into the body" from rings of samples: drives the etched contour hatching
  float f = m;
  for(int i = 0; i < 8; i++){
    float a = float(i)*0.785 + 0.3;
    vec2 d = vec2(cos(a), sin(a))*px;
    f += texture(uG0, q + d*6.0).r + texture(uG0, q + d*16.0).r + texture(uG0, q + d*34.0).r;
  }
  f /= 25.0;
  float edge = 0.0;
  for(int i = 0; i < 6; i++){ float a = float(i)*1.047; edge = max(edge, abs(texture(uG0, q + vec2(cos(a), sin(a))*px*1.6).r - m)); }
  float d = (0.5 - m)*0.02 - f*0.06;   // pseudo distance (negative inside)
  // abstract shapes: the figures melt into noisy blobs
  float body = m;
  if(uAbstract > 0.001){
    vec2 bq = (p - vec2(0.0, 0.0))*vec2(1.0, 0.75)/uScale;
    float blob = length(bq) - 0.42 + (fbm(p*2.3 + vec2(frame*0.05, tq*0.2)) - 0.5)*0.9;
    float blob2 = length(bq - vec2(sin(tq*0.7)*0.4, cos(tq*0.5)*0.3)) - 0.2 + (fbm(p*3.1 - frame*0.07) - 0.5)*0.5;
    float bl = smoothstep(0.01, -0.01, smin(blob, blob2, 0.15));
    body = uAbstract < 0.5 ? max(body, bl*uAbstract*2.0) : mix(max(body, bl), bl, uAbstract*2.0 - 1.0);
    f = max(f, bl*0.6);
  }
  // crowns: thin tapering rays out of each head
  float cr = 1e5;
  if(uCrown > 0.01){
    for(int h = 0; h < 3; h++){
      if(h >= uHeads) break;
      vec2 hc = (uHead[h].xy*0.5)*2.0; hc.x *= asp; float hr = uHead[h].z;
      for(int k = 0; k < 9; k++){
        float a = (float(k) - 4.0)*0.33 + (hash1(frame + float(k) + float(h)*9.0) - 0.5)*0.05*uBoil;
        vec2 dir = vec2(sin(a), cos(a));
        float L = (1.8 + 0.8*hash1(float(k)*3.3 + float(h)))*hr*uCrown*(k == 4 ? 1.35 : 1.0);
        cr = min(cr, rcone(p, hc + dir*hr*0.55, hc + dir*(hr*0.55 + L), hr*0.12, hr*0.02));
      }
    }
  }
  // the ring: a shape (circle, polygon, star, gear, flower, blob; morphing from one to the next), teeth on it
  // (thorns, saw, spikes, blocks, barbs, waves), spinning like a saw blade; up to three rings, each the other way
  float rg = 1e5;
  if(uRing > 0.5){
    vec2 c = p - vec2(0.0, 0.04);
    float r = length(c);
    int nr = int(uRings + 0.5);
    for(int k = 0; k < 3; k++){
      if(k >= nr) break;
      float fk = float(k);
      float dirk = k == 1 ? -1.0 : 1.0;
      float Rk = uRingR*(k == 0 ? 1.0 : k == 1 ? 0.74 : 1.22)*(1.0 + 0.06*uKick*uRingKick);
      float a = atan(c.y, c.x) - uRingA*dirk*(k == 2 ? 0.6 : 1.0);
      // shape radius at this angle (and a step aside, for the slope)
      float e = 0.01;
      float R0 = Rk*ringShape(a, fk), R1 = Rk*ringShape(a + e, fk);
      float slope = (R1 - R0)/e/max(r, 0.05);
      float g = sqrt(1.0 + slope*slope);
      float dc = (r - R0)/g;                                  // signed distance to the ring line (outside > 0)
      float lw = uRingW*0.02;
      float rgk = abs(dc) - lw;
      // teeth: along the line, outward (the inner ring's point inward)
      float N = max(3.0, floor(uTeethN*(k == 1 ? 0.75 : 1.0) + 0.5));
      float L = uTeethL*0.12*(k == 1 ? 0.8 : 1.0);
      float s = k == 1 ? -dc : dc;
      float t = clamp(s/L, 0.0, 1.0);
      float fr = fract(a*N/TAU + 0.5*fk);
      float arc = TAU/N*R0/g;
      float th = 1e5; int tt = int(uTeeth + 0.5);
      if(tt == 0){ float f2 = fract(fr + t*0.35); th = (abs(f2 - 0.5) - 0.3*(1.0 - t))*arc; }            // thorns
      else if(tt == 1){ float f2 = dirk*uSpinDir > 0.0 ? fr : 1.0 - fr; th = (f2 - (1.0 - t)*0.92)*arc; }   // saw
      else if(tt == 2){ th = (abs(fr - 0.5) - 0.45*(1.0 - t))*arc; }                                      // spikes
      else if(tt == 3){ th = (abs(fr - 0.5) - 0.22)*arc; }                                                // blocks
      else if(tt == 4){ float tb = clamp(abs(s)/(L*0.5), 0.0, 1.0); th = (abs(fract(fr*2.0) - 0.5) - 0.32*(1.0 - tb))*arc*0.5; }  // barbed (both sides)
      else if(tt == 5){ th = s - L*0.5*(0.5 + 0.5*sin(fr*TAU)); }                                         // waves
      if(tt < 6){
        if(tt == 4) th = max(th, abs(s) - L*0.5);
        else if(tt == 5) th = max(th, -s);
        else { th = max(th, s - L); th = max(th, -s); }
        rgk = min(rgk, th);
      }
      rg = min(rg, rgk);
    }
  }
  float pxs = 2.0/uRes.y;
  float rough = (hash(floor(p*700.0) + vec2(13.7, 71.3) + frame) - 0.5)*0.004*uBoil;
  float lines = smoothstep(pxs*1.3, -pxs*1.3, min(cr, rg) + rough);
  // etching: contour hatching inside the body, mottling, a darker outline
  float n = noise(p*9.0 + frame*0.7);
  float cont = abs(fract(f*9.0 + n*0.7) - 0.5);
  float hatch = smoothstep(0.32, 0.47, cont)*smoothstep(0.55, 0.75, f);
  float diag = smoothstep(0.82, 0.95, sin((p.x + p.y)*260.0 + n*6.0))*0.5;
  float outline = clamp(edge*1.5, 0.0, 1.0);
  float ink = body*(1.0 - uEtch*(0.22 + hatch*0.6 + diag*0.3)*(0.55 + 0.45*noise(p*5.0 - frame))*(1.0 - outline));
  ink = max(ink, lines);
  // paper
  float kf = uKick*uFlash;
  vec3 paper = hsv(uHue, 0.88, uPaper*0.78*(1.0 + 0.45*kf));
  float grain = hash(floor(vUv*uRes*0.9) + frame*0.13);
  float fib = fbm(vec2(p.x*3.0, p.y*45.0) + frame*0.01);
  paper *= 0.82 + 0.28*grain + 0.12*(fib - 0.5) + 0.15*(fbm(p*1.7 + 3.0) - 0.5);
  vec3 inkc = paper*mix(0.85, 0.16, uInk) + vec3(0.03, 0.0, 0.0);
  vec3 col = mix(paper, inkc, clamp(ink, 0.0, 1.0));
  float ed = max(smoothstep(0.93 - 0.06*gl, 1.0, uv.x), smoothstep(0.05 + 0.04*gl, 0.0, uv.x))*step(0.01, gl);
  col = mix(col, paper*(0.5 + 0.9*hash1(band + frame*0.1)), ed*step(0.35, hash1(band*3.1 + floor(frame/3.0)))*gl);
  o = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

// ---------------------------------------------------------------- asset loading (shared)
let ASSET = null, ASSET_P = null;
function loadAsset() {
  if (ASSET_P) return ASSET_P;
  ASSET_P = fetch(new URL('../assets/body.bin', import.meta.url)).then((r) => r.arrayBuffer()).then((buf) => {
    const n = new DataView(buf).getUint32(0, true);
    const hdr = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
    const base = 4 + n;
    for (const m of hdr.models) {
      for (const e of m.layers) {
        e.posA = new Int16Array(buf, base + e.pos, e.verts * 3);
        e.idxA = e.u32 ? new Uint32Array(buf, base + e.idx, e.count) : new Uint16Array(buf, base + e.idx, e.count);
        e.bwA = new Uint8Array(buf, base + e.bw, e.verts * 4);
      }
      m.rest = restVec(m.joints);
      // height and centre of the model at rest
      let lo = 1e9, hi = -1e9;
      const sk = m.layers[0].posA;
      for (let i = 1; i < sk.length; i += 3) { lo = Math.min(lo, sk[i]); hi = Math.max(hi, sk[i]); }
      m.y0 = lo / 100; m.y1 = hi / 100;
    }
    ASSET = hdr;
    return hdr;
  });
  return ASSET_P;
}
export { loadAsset as loadBodyAsset };

// the other models (head, face mask, hand) stand in for the body as one rigid piece that rides the pelvis bone:
// they keep the motions' sway and bounce, scaled to the height of a person (feet at 0, cm)
const STATIC_P = {};
function loadStatic(key) {
  if (STATIC_P[key]) return STATIC_P[key];
  const idx = MODEL_KEYS.indexOf(key), ex = EXTRA_MODELS.find((e) => e.key === key);
  STATIC_P[key] = Promise.all([loadAsset(), import('./models3d.js').then((M) => M.loadModel(idx))]).then(([hdr, mesh]) => {
    const ref = hdr.models.find((x) => x.name === 'mannequin');
    const n = mesh.V.length / 3, posA = new Int16Array(n * 3), bwA = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) {
      posA[i * 3] = Math.round(mesh.V[i * 3] * 85 * 100); posA[i * 3 + 1] = Math.round((mesh.V[i * 3 + 1] + 1) * 85 * 100); posA[i * 3 + 2] = Math.round(mesh.V[i * 3 + 2] * 85 * 100);
      bwA[i * 4 + 3] = 1;
    }
    if (key === 'robot') return rigModel(hdr, mesh, 'robot', ROBOT_J);
    if (ex?.rig) return rigModel(hdr, mesh, key, RIGS[key]);
    const m = { name: key, joints: ref.joints, rest: ref.rest, y0: 0, y1: 170, static: true,
      layers: [{ name: 'skin', type: 'tri', posA, idxA: mesh.F, bwA, colA: mesh.C ? Uint8Array.from(mesh.C) : undefined, verts: n, count: mesh.F.length, u32: true }] };
    if (ex?.parts && mesh.PART) partBones(m, mesh, posA, bwA);
    hdr.models.push(m);
    return m;
  });
  return STATIC_P[key];
}

// a model in pieces (the skull's bones): the pieces are grouped onto bones 1..15 (the smallest piece joins the
// piece nearest to it until 15 are left); each group flies out from the centre along its own direction
function partBones(m, mesh, posA, bwA) {
  const n = posA.length / 3, np = (mesh.parts?.length || 1);
  const sum = Array.from({ length: np }, () => [0, 0, 0, 0]);
  for (let i = 0; i < n; i++) { const s = sum[mesh.PART[i]]; s[0] += posA[i * 3] / 100; s[1] += posA[i * 3 + 1] / 100; s[2] += posA[i * 3 + 2] / 100; s[3]++; }
  let groups = sum.map((s, k) => ({ parts: [k], n: s[3], c: s[3] ? [s[0] / s[3], s[1] / s[3], s[2] / s[3]] : [0, 0, 0] })).filter((g) => g.n);
  while (groups.length > 15) {
    groups.sort((a, b) => b.n - a.n);
    const g = groups.pop();
    let bi = 0, bd = 1e9;
    groups.forEach((h, k) => { const d = Math.hypot(h.c[0] - g.c[0], h.c[1] - g.c[1], h.c[2] - g.c[2]); if (d < bd) { bd = d; bi = k; } });
    const h = groups[bi], t = h.n + g.n;
    h.c = h.c.map((x, j) => (x * h.n + g.c[j] * g.n) / t); h.n = t; h.parts.push(...g.parts);
  }
  let cx = 0, cy = 0, cz = 0, tn = 0;
  for (const g of groups) { cx += g.c[0] * g.n; cy += g.c[1] * g.n; cz += g.c[2] * g.n; tn += g.n; }
  const C = [cx / tn, cy / tn, cz / tn], boneOf = new Uint8Array(np);
  m.explode = groups.map((g, k) => {
    g.parts.forEach((p) => { boneOf[p] = k + 1; });
    const d = norm(sub(g.c, C)), h = (x) => { const s = Math.sin(x * 127.1) * 43758.5; return (s - Math.floor(s)) * 2 - 1; };
    return { bone: k + 1, c: g.c, d, r: [h(k + 1.3), h(k + 7.7)] };
  });
  for (let i = 0; i < n; i++) { const b = boneOf[mesh.PART[i]]; bwA[i * 4] = b; bwA[i * 4 + 1] = b; bwA[i * 4 + 2] = 0; }
}

// joints of the rigged model files (cm, feet at 0, measured on each model; +x is the figure's left, it faces +z)
const RIGS = {
  dancer: { root: [0, 52, 32], waist: [0, 75.6, 37.8], chest: [-1.7, 94, 30], neck: [-5, 102.5, 18.5], top: [-8.4, 117.6, -4],
    shL: [11.8, 98, 32], elL: [17.6, 115, 42], wrL: [16.8, 132, 55.4], tipL: [16.8, 137, 67],
    shR: [-14.3, 100.8, 27.7], elR: [-16, 130, 32], wrR: [-11.8, 157, 34.4], tipR: [-10, 167, 36],
    hipL: [6.7, 46, 30], knL: [5, 31, -18.5], anL: [4.2, 11.8, -52], toeL: [4.2, 1.7, -67],
    hipR: [-6.7, 46, 35], knR: [-7.6, 11.8, 47], anR: [-4.2, 8.4, 0], toeR: [-4.2, 2.5, -16.8] },
  man2: { root: [0, 90.7, 0], waist: [0, 105, 0], chest: [0, 122, 0], neck: [0, 143, 0], top: [0, 168, 0],
    shL: [16.8, 136, -1.7], elL: [37, 108.4, -3.4], wrL: [45, 87.4, 0], tipL: [46, 75.6, 1.7],
    shR: [-16.8, 136, -1.7], elR: [-37, 108.4, -3.4], wrR: [-45, 87.4, 0], tipR: [-46, 75.6, 1.7],
    hipL: [8.4, 86.5, 0], knL: [8.4, 42, 1.7], anL: [10, 8.4, -2.5], toeL: [11, 1.7, 10],
    hipR: [-8.4, 86.5, 0], knR: [-8.4, 42, 1.7], anR: [-10, 8.4, -2.5], toeR: [-11, 1.7, 10],
    rad: [12, 10, 8.5, 6, 7, 4.8, 4.5, 7, 4.8, 4.5, 8.5, 5.5, 4, 8.5, 5.5, 4] },
};

// the robot: a standing figure without a skeleton, rigged here onto the body rig (joints measured on the model,
// cm, feet at 0): every vertex goes to the nearest limb (distance in units of that limb's thickness, so the
// thick torso does not steal the arms), blended with the neighbouring bone near a joint. It carries its colours.
const ROBOT_J = {
  root: [0, 86, -2], waist: [0, 100, -2], chest: [0, 114, -2], neck: [0, 142, -2],
  shL: [14, 132, -5], elL: [17, 108, -7.5], wrL: [19.3, 84, -2.5], tipL: [18, 70, -1.5],
  shR: [-14, 132, -5], elR: [-17, 108, -7.5], wrR: [-19.3, 84, -2.5], tipR: [-18, 70, -1.5],
  hipL: [7.5, 86, -3], knL: [6.5, 47, -5.5], anL: [6.5, 9, -7], toeL: [6.5, 1, 7],
  hipR: [-7.5, 86, -3], knR: [-6.5, 47, -5.5], anR: [-6.5, 9, -7], toeR: [-6.5, 1, 7], top: [0, 168, -2],
};
function rigModel(hdr, mesh, name, J) {
  const top = J.top;
  // bone: [from, to, radius, parent]
  const B = [[J.root, J.waist, 12, -1], [J.waist, J.chest, 10, 0], [J.chest, J.neck, 11, 1], [J.neck, top, 7, 2],
    [J.shL, J.elL, 4.2, 2], [J.elL, J.wrL, 4, 4], [J.wrL, J.tipL, 4.5, 5], [J.shR, J.elR, 4.2, 2], [J.elR, J.wrR, 4, 7], [J.wrR, J.tipR, 4.5, 8],
    [J.hipL, J.knL, 7.5, 0], [J.knL, J.anL, 5, 10], [J.anL, J.toeL, 4, 11], [J.hipR, J.knR, 7.5, 0], [J.knR, J.anR, 5, 13], [J.anR, J.toeR, 4, 14]];
  if (J.rad) J.rad.forEach((r, k) => { B[k][2] = r; });
  const segD = (p, a, b) => {
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
    const t = Math.max(0, Math.min(1, (ab[0] * ap[0] + ab[1] * ap[1] + ab[2] * ap[2]) / (ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2])));
    return Math.hypot(ap[0] - ab[0] * t, ap[1] - ab[1] * t, ap[2] - ab[2] * t);
  };
  const n = mesh.V.length / 3, posA = new Int16Array(n * 3), bwA = new Uint8Array(n * 4), col = new Uint8Array(n * 4);
  const lab = new Uint8Array(n), dist = new Float32Array(n * 16);
  for (let i = 0; i < n; i++) {
    const p = [mesh.V[i * 3] * 84, (mesh.V[i * 3 + 1] + 1) * 84, mesh.V[i * 3 + 2] * 84];
    posA[i * 3] = Math.round(p[0] * 100); posA[i * 3 + 1] = Math.round(p[1] * 100); posA[i * 3 + 2] = Math.round(p[2] * 100);
    let b0 = 0, d0 = 1e9;
    for (let k = 0; k < 16; k++) { const d = segD(p, B[k][0], B[k][1]) / B[k][2]; dist[i * 16 + k] = d; if (d < d0) { d0 = d; b0 = k; } }
    lab[i] = b0;
    if (mesh.C) col.set(mesh.C.subarray(i * 4, i * 4 + 4), i * 4);
  }
  // clean the labels: a vertex follows the majority of its neighbours (removes stray islands, e.g. the inside of
  // a hand that touches the thigh)
  const F = mesh.F, nb = Array.from({ length: n }, () => []);
  for (let t = 0; t < F.length; t += 3) for (let k = 0; k < 3; k++) { nb[F[t + k]].push(F[t + (k + 1) % 3], F[t + (k + 2) % 3]); }
  const cnt = new Uint16Array(16);
  for (let it = 0; it < 4; it++) {
    const nl = lab.slice();
    for (let i = 0; i < n; i++) {
      if (!nb[i].length) continue;
      cnt.fill(0); for (const j of nb[i]) cnt[lab[j]]++;
      let best = lab[i], bc = cnt[lab[i]];
      for (let k = 0; k < 16; k++) if (cnt[k] > bc) { bc = cnt[k]; best = k; }
      if (bc > nb[i].length * 0.6) nl[i] = best;
    }
    lab.set(nl);
  }
  for (let i = 0; i < n; i++) {
    const b0 = lab[i];
    // the neighbour (parent or child) it bends with
    let b1 = b0, d1 = 1e9;
    for (let k = 0; k < 16; k++) if (k !== b0 && (B[k][3] === b0 || B[b0][3] === k) && dist[i * 16 + k] < d1) { d1 = dist[i * 16 + k]; b1 = k; }
    // blend only around the joint itself (not along the side of the torso next to a hanging arm)
    let w = 1;
    if (b1 !== b0) {
      const child = B[b1][3] === b0 ? b1 : b0, jp = B[child][0], r = B[child][2] * 1.8;
      const dj = Math.hypot(posA[i * 3] / 100 - jp[0], posA[i * 3 + 1] / 100 - jp[1], posA[i * 3 + 2] / 100 - jp[2]);
      if (dj < r) w = Math.max(0.5, Math.min(1, 0.5 + (d1 - dist[i * 16 + b0]) * 1.2));
    }
    bwA[i * 4] = b0; bwA[i * 4 + 1] = b1; bwA[i * 4 + 2] = Math.round((1 - w) * 255); bwA[i * 4 + 3] = b0 + 1;
  }
  // triangles that join limbs that are not next to each other (a hand resting on the thigh) would stretch: drop them
  const rel = (a, b) => a === b || B[a][3] === b || B[b][3] === a || B[a][3] === B[b][3];
  const keep = [];
  for (let t = 0; t < F.length; t += 3) { const a = lab[F[t]], b = lab[F[t + 1]], c = lab[F[t + 2]]; if (rel(a, b) && rel(b, c) && rel(a, c)) keep.push(F[t], F[t + 1], F[t + 2]); }
  const idxA = Uint32Array.from(keep);
  const m = { name, joints: J, rest: restVec(J), y0: 0, y1: 168,
    layers: [{ name: 'skin', type: 'tri', posA, idxA, bwA, colA: mesh.C ? col : undefined, verts: n, count: idxA.length, u32: true }] };
  hdr.models.push(m);
  return m;
}

function smoothNormals(pos, idx, n) {
  const N = new Float32Array(n * 3);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) { N[k] += nx; N[k + 1] += ny; N[k + 2] += nz; }
  }
  for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  return N;
}

export class HumanBody {
  constructor(gl) {
    this.gl = gl;
    this.vaos = {};
    this.progs = {
      skin: new Program(gl, VS, FS_SKIN, 'body-skin'), inner: new Program(gl, VS, FS_INNER, 'body-inner'),
      line: new Program(gl, VS, FS_LINE, 'body-line'), comp: new Program(gl, FULLSCREEN_VS, COMP, 'body-comp'),
      paper: new Program(gl, FULLSCREEN_VS, PAPER, 'body-paper'), col: new Program(gl, VS_COL, FS_COL, 'body-col'),
      chrome: new Program(gl, VS, FS_CHROME, 'body-chrome'), smear: new Program(gl, FULLSCREEN_VS, SMEAR, 'body-smear'),
    };
    this.w = 0; this.h = 0;
    this.cur = null; this.from = null; this.blendT = 1; this.lastKick = -1; this.danceIdx = 0;
    this.wave = 1e3; this.spin = 0; this.t = 0; this.kickE = 0;
    loadAsset().then(() => { this.ready = true; }).catch((e) => { this.error = e.message; });
  }
  _model(mi) {
    let key = MODEL_KEYS[mi] || 'mannequin';
    let m = ASSET.models.find((x) => x.name === key);
    // a stand-in model still loading: show the mannequin meanwhile
    if (!m) { loadStatic(key).catch((e) => { this.error = e.message; }); key = 'mannequin'; m = ASSET.models.find((x) => x.name === key); }
    if (!this.vaos[key]) {
      const gl = this.gl;
      this.vaos[key] = m.layers.map((e) => {
        const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
        const bp = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bp); gl.bufferData(gl.ARRAY_BUFFER, e.posA, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.SHORT, false, 0, 0);
        const bw = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bw); gl.bufferData(gl.ARRAY_BUFFER, e.bwA, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, false, 0, 0);
        const bufs = [bp, bw];
        if (e.type === 'tri') {
          const bn = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bn); gl.bufferData(gl.ARRAY_BUFFER, smoothNormals(e.posA, e.idxA, e.verts), gl.STATIC_DRAW);
          gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 0, 0); bufs.push(bn);
        } else { gl.disableVertexAttribArray(2); gl.vertexAttrib3f(2, 0, 0, 1); }
        if (e.colA) { const bc = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bc); gl.bufferData(gl.ARRAY_BUFFER, e.colA, gl.STATIC_DRAW);
          gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, 0, 0); bufs.push(bc); }
        const bi = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bi); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, e.idxA, gl.STATIC_DRAW);
        bufs.push(bi);
        gl.bindVertexArray(null);
        return { name: e.name, type: e.type, vao, bufs, count: e.count, it: e.u32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT };
      });
    }
    return { m, layers: this.vaos[key] };
  }
  _targets(w, h) {
    if (this.w === w && this.h === h) return;
    const gl = this.gl;
    this._freeTargets();
    this.w = w; this.h = h;
    this.samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) || 0);
    this.depth = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, this.depth); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    this.g = [0, 1, 2].map(() => {
      const tex = createTexture(gl, w, h);
      const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depth);
      return { tex, fb };
    });
    // multisampled skin pass, resolved into g[0] (smooth outline)
    if (this.samples > 1) {
      this.ms = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.ms);
      this.msC = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, this.msC); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, gl.RGBA8, w, h);
      this.msD = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, this.msD); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.msC);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.msD);
    }
    // the finished frame before the pixel smear
    { const tex = createTexture(gl, w, h); const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); this.post = { tex, fb }; }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  _freeTargets() {
    const gl = this.gl;
    if (this.g) for (const t of this.g) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); }
    if (this.depth) gl.deleteRenderbuffer(this.depth);
    if (this.ms) { gl.deleteFramebuffer(this.ms); gl.deleteRenderbuffer(this.msC); gl.deleteRenderbuffer(this.msD); }
    if (this.post) { gl.deleteTexture(this.post.tex); gl.deleteFramebuffer(this.post.fb); this.post = null; }
    this.g = null; this.depth = null; this.ms = null;
  }
  dispose() {
    const gl = this.gl;
    this._freeTargets();
    for (const k in this.vaos) for (const l of this.vaos[k]) { gl.deleteVertexArray(l.vao); for (const b of l.bufs) gl.deleteBuffer(b); }
    for (const k in this.progs) this.progs[k].dispose();
  }

  // pose vector for this frame from the pose / motion settings
  _animate(prm, a, dt, mdl) {
    const pi = Math.round(prm.pose ?? 1);
    const base = pi === 7 && mdl?.rest ? mdl.rest : PV[POSE_KEYS[pi]] || PV.palms;   // 7: the model's own pose
    const mo = Math.round(prm.motion ?? 1);
    // motion speed: free motions (walk, run, wave...) run faster / slower; beat motions stay on the beat and
    // move twice / half as often (the speed is snapped to x0.25 .. x4); 0 = frozen in place
    const ms = Math.max(0, prm.mspeed ?? 1);
    this.mt = (this.mt || 0) + dt * ms;
    const t = this.mt;
    const bm = ms < 0.05 ? 0 : Math.pow(2, Math.round(Math.log2(Math.min(4, Math.max(0.25, ms)))));
    // (on a speed change the beat count continues from where it was, whole beats only, so it stays on the beat)
    if (this.bmLast !== bm) { this.btOff = this.btPrev === undefined ? 0 : Math.round(this.btPrev - (a.clock || 0) * bm); this.bmLast = bm; }
    // beat clock: the tempo of the music (beats), or 2 beats a second without audio
    const bt = a.clock ? a.clock * bm + this.btOff : t * 2;
    this.btPrev = bt;
    const bf = bt - Math.floor(bt), hit = Math.exp(-bf * 3.2) * (1 - Math.exp(-bf * 40));
    let v = base.slice(), off = [0, 0, 0];
    const L = 0, R = 9, SP = 18, HD = 21;   // pose vector: side blocks [Ua Uf Fa Ff Ta Tf Sa Sf foot], spine, head
    // human gait: arms swing opposite the legs with the elbows trailing, the knee bends softly while the leg
    // swings through and stays nearly straight under the body, hips and shoulders twist against each other,
    // the body bobs twice per stride and shifts its weight over the standing foot, the head stays level
    const gait = (freq, armA, legA, knee, elbow, bob, lean) => {
      const ph = t * Math.PI * 2 * freq, sn = Math.sin(ph);
      const swing = (p) => Math.pow(0.5 + 0.5 * Math.sin(p), 2);     // smooth 0..1 bump while the leg swings forward
      v = PV.stand.slice();
      v[L] = 7; v[R] = 7;
      v[L + 1] = armA * sn; v[L + 3] = armA * Math.sin(ph - 0.35) + elbow + 6 * (0.5 + 0.5 * sn);
      v[R + 1] = -armA * sn; v[R + 3] = -armA * Math.sin(ph - 0.35) + elbow + 6 * (0.5 - 0.5 * sn);
      v[L + 5] = -legA * sn; v[R + 5] = legA * sn;
      v[L + 7] = v[L + 5] - knee * swing(ph - Math.PI * 0.62) - 4; v[R + 7] = v[R + 5] - knee * swing(ph + Math.PI * 0.38) - 4;
      v[L + 8] = 14 * Math.sin(ph - 0.9); v[R + 8] = -14 * Math.sin(ph - 0.9);
      v[L + 4] = 2.5; v[R + 4] = 2.5;
      v[SP] = lean + 2; v[SP + 1] = 2.5 * Math.sin(ph); v[SP + 2] = 8 * sn;
      v[HD + 2] = -5 * sn; v[HD] = -lean * 0.6;
      off = [1.2 * Math.sin(ph), (0.5 - 0.5 * Math.cos(2 * ph)) * bob - bob * 0.5, 0];
    };
    if (mo === 2) gait(0.9, 24, 26, 30, 18, 1.8, 0);
    else if (mo === 3) gait(1.5, 45, 42, 75, 85, 5, 12);
    else if (mo === 4) {
      // dance on kick: a new pose on every hit, reached in a quick move
      const kn = a.kickN || 0;
      if (kn !== this.lastKick) {
        this.lastKick = kn;
        this.danceIdx = (this.danceIdx + 1 + Math.floor(Math.random() * (DANCE.length - 1))) % DANCE.length;
        this.from = this.cur || base; this.blendT = 0;
      }
      v = PV[DANCE[this.danceIdx]].slice();
      // groove: soft knee bounce and a little hip / head on the beat
      const g = 0.5 - 0.5 * Math.cos(bt * Math.PI * 2);
      v[L + 7] -= 9 * g; v[R + 7] -= 9 * g; v[L + 5] += 4 * g; v[R + 5] += 4 * g;
      v[SP + 1] += 4 * Math.sin(bt * Math.PI); v[HD] += 6 * g;
      off = [2 * Math.sin(bt * Math.PI), -2.5 * g, 0];
    } else if (mo === 5) {
      // floating: slow drift, dangling legs
      v = lerpV(base, PV.open, 0.5);
      v[L] += 6 * Math.sin(t * 0.9); v[R] += 6 * Math.sin(t * 0.9 + 0.6);
      v[L + 5] += 6 * Math.sin(t * 0.7); v[R + 5] += 6 * Math.sin(t * 0.7 + 1.3);
      v[L + 7] += -10 + 8 * Math.sin(t * 0.8); v[R + 7] += -10 + 8 * Math.sin(t * 0.8 + 1.0);
      v[HD] += -6 + 4 * Math.sin(t * 0.5);
      off = [0, 6 * Math.sin(t * 0.8), 0];
    } else if (mo === 6) {
      // waving hello with the right hand
      v[R] = 125; v[R + 1] = 10; v[R + 2] = 160 + 28 * Math.sin(t * 7); v[R + 3] = 15; v[HD + 1] = -6;
    } else if (mo === 7) {
      // arms punch up on every beat
      const e = hit;
      for (const o of [L, R]) { v[o] = 20 + 150 * e; v[o + 2] = 10 + 160 * e; v[o + 1] = 5; v[o + 3] = 10 * (1 - e); }
      v[HD] = -18 * e; off = [0, 3 * e, 0];
    } else if (mo === 8) {
      // jumping jacks: open on one beat, closed on the next
      const k = 0.5 - 0.5 * Math.cos(bt * Math.PI);
      for (const o of [L, R]) { v[o] = 8 + 160 * k; v[o + 2] = 12 + 160 * k; v[o + 1] = 0; v[o + 3] = 0; v[o + 4] = 2 + 20 * k; v[o + 6] = 2 + 20 * k; v[o + 8] = -20 * Math.sin(bt * Math.PI) ** 2; }
      off = [0, 9 * Math.sin(bt * Math.PI) ** 2, 0];
    } else if (mo === 9) {
      // head bang: nod down on the beat, the upper body follows
      v[HD] = 32 * hit - 8; v[SP] = 14 * hit; v[L + 3] += 30 * hit; v[R + 3] += 30 * hit;
      v[L + 7] -= 8 * hit; v[R + 7] -= 8 * hit; off = [0, -2 * hit, 0];
    } else if (mo === 10) {
      // side to side sway with the beat
      const sw = Math.sin(bt * Math.PI);
      v[SP + 1] = 12 * sw; v[HD + 1] = -8 * sw; v[L] += 10 * Math.max(0, sw); v[R] += 10 * Math.max(0, -sw);
      v[L + 4] += 4 * sw; v[R + 4] -= 4 * sw; off = [4 * sw, -Math.abs(sw) * 1.5, 0];
    } else if (mo === 11) {
      // robot: a new stiff, square arm position on every beat (snapped)
      const bi = Math.floor(bt);
      if (bi !== this.robBeat) {
        this.robBeat = bi;
        const q = () => [0, 45, 90, 135, 170][Math.floor(Math.random() * 5)];
        this.rob = [q(), q(), q() - 90, q() - 90, (Math.random() - 0.5) * 40];
      }
      const r = this.rob || [0, 0, 0, 0, 0];
      v[L] = r[0]; v[L + 2] = r[0] + r[2]; v[R] = r[1]; v[R + 2] = r[1] + r[3]; v[L + 1] = v[R + 1] = 0; v[L + 3] = v[R + 3] = 0; v[HD + 2] = r[4];
    } else if (mo === 12) {
      // arm circles / swimming
      const ph = t * 3;
      v[L] = 90 + 70 * Math.sin(ph); v[L + 1] = 70 * Math.cos(ph); v[L + 2] = v[L] + 5; v[L + 3] = v[L + 1];
      v[R] = 90 + 70 * Math.sin(ph + Math.PI); v[R + 1] = 70 * Math.cos(ph + Math.PI); v[R + 2] = v[R] + 5; v[R + 3] = v[R + 1];
      v[SP + 2] = 10 * Math.sin(ph);
    }
    if (mo === 1 || mo === 5) {
      const br = Math.sin(t * 1.6);
      v[L] += 2.5 * br; v[R] += 2.5 * br; v[SP + 1] += 1.5 * Math.sin(t * 0.7); v[HD + 2] += 3 * Math.sin(t * 0.37);
    }
    // a living body: tiny weight shifts and breathing in every motion except Still
    if (mo !== 0) {
      const n1 = Math.sin(t * 0.53) + 0.6 * Math.sin(t * 1.31 + 1.7), n2 = Math.sin(t * 0.41 + 2.1) + 0.5 * Math.sin(t * 1.07);
      v[SP + 1] += 1.2 * n1; v[HD + 2] += 2 * n2; v[HD + 1] += 1.2 * n1;
      v[L] += 1.5 * Math.sin(t * 1.6); v[R] += 1.5 * Math.sin(t * 1.6 + 0.3);
    }
    // joints follow their targets like muscles, not like a switch: damped springs, the hands and the head
    // a little later than the shoulders and hips (follow-through), so every move has an ease-in and a settle
    if (!this.sv || this.sv.length !== v.length || mo === 0 && this.lastMo !== 0) { this.sv = v.slice(); this.svv = v.map(() => 0); }
    this.lastMo = mo;
    const K = [80, 80, 48, 48, 160, 160, 140, 140, 90];
    const fast = Math.max(1, ms) ** 2;   // faster motions need quicker muscles
    const stiff = (i) => (i < 18 ? K[i % 9] : i < 21 ? 60 : 38) * (mo === 2 || mo === 3 ? 4 : mo === 11 ? 2.2 : mo >= 7 && mo <= 10 ? 2.6 : 1) * fast;
    const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = Math.min(dt, 0.1) / steps;
    for (let k = 0; k < steps; k++) {
      for (let i = 0; i < v.length; i++) {
        const kk = stiff(i), c = 2 * 0.72 * Math.sqrt(kk);
        this.svv[i] += (kk * (v[i] - this.sv[i]) - c * this.svv[i]) * h;
        this.sv[i] += this.svv[i] * h;
      }
    }
    if (!this.so) this.so = off.slice();
    for (let i = 0; i < 3; i++) this.so[i] += (off[i] - this.so[i]) * (1 - Math.exp(-dt * 14));
    this.cur = this.sv.slice();
    return { v: this.sv.slice(), off: this.so.slice() };
  }

  // framing: fit the posed figure(s) (head top, hands, feet) into the height, eased so poses don't jump the zoom
  _fit(m, figs) {
    let lo = 1e9, hi = -1e9;
    const J = m.joints;
    for (const f of m.static ? [] : figs) {
      const B = f.bones;
      const pts = [[xf(B[3], [J.neck[0], m.y1, J.neck[2]]), 3]];
      for (const [k, b] of [['tipL', 6], ['tipR', 9], ['toeL', 12], ['toeR', 15], ['anL', 12], ['anR', 15]]) pts.push([xf(B[b], J[k]), b]);
      for (const [p] of pts) { lo = Math.min(lo, p[1]); hi = Math.max(hi, p[1]); }
    }
    lo = Math.min(lo, m.y0); hi = Math.max(hi, m.y1 * 0.98);
    const h = hi - lo + 6, c = (hi + lo) / 2;
    if (this.fitH === undefined) { this.fitH = h; this.fitC = c; }
    return [h, c];
  }
  _camera(m, figs, yaw, scale, tx, ty, asp, dt) {
    const [h, c0] = this._fit(m, figs);
    const k = Math.min(1, dt * 4);
    this.fitH += (h - this.fitH) * k; this.fitC += (c0 - this.fitC) * k;
    const zoom = (1.84 / this.fitH) * scale, cy = this.fitC;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const VP = new Float32Array([c * zoom / asp, 0, s * 0.002, 0, 0, zoom, 0, 0, s * zoom / asp, 0, -c * 0.002, 0, tx, -cy * zoom + ty, 0, 1]);
    const view = new Float32Array([c, 0, -s, 0, 1, 0, s, 0, c]);
    return { VP, view, zoom, cy };
  }

  // Paper Figures: 1-3 figures in stop-motion poses, drawn as ink etchings
  stepPaper(prm, a, dt, time, quad, target) {
    const gl = this.gl;
    if (this.error) throw new Error(this.error);
    target.bind();
    if (!this.ready) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); return; }
    const sp = prm.speed ?? 1;
    this.t += dt * sp;
    const { m, layers } = this._model(Math.round(prm.model ?? 1));
    const W = target.w, H = target.h, asp = W / H;
    this._targets(W, H);
    const fps = prm.fps ?? 8, frame = Math.floor(this.t * fps), tq = frame / fps;
    // pose: fixed or changing with the music
    const ch = Math.round(prm.change ?? 1), hs = (x) => { const v = Math.sin(x * 12.9898) * 43758.5453; return v - Math.floor(v); };
    let pidx = Math.round(prm.pose ?? 0);
    if (ch === 1) pidx = Math.floor(hs(Math.floor(a.kickN || 0) * 1.731 + 0.5) * PAPER_POSES.length);
    else if (ch === 2) pidx = Math.floor(hs(Math.floor((a.clock || this.t * 2) / 4) * 2.13 + 0.7) * PAPER_POSES.length);
    else if (ch === 3) pidx = Math.floor(hs(Math.floor((a.clock || this.t * 2) / 8) * 2.13 + 0.7) * PAPER_POSES.length);
    else if (ch === 4) pidx = Math.floor(hs(Math.floor(tq / 1.7) * 3.7 + 0.2) * PAPER_POSES.length);
    const nf = [1, 2, 3][Math.round(prm.figs ?? 0)] || 1;
    const boil = prm.boil ?? 1;
    const figs = [];
    for (let i = 0; i < nf; i++) {
      const key = PAPER_POSES[(pidx + i * 3) % PAPER_POSES.length];
      // boil: every stop-motion frame the joints wobble a little, like a redrawn frame
      const v = PV[key].map((x, j) => x + (hs(frame * 1.31 + j * 7.7 + i * 31.1) - 0.5) * 7 * boil);
      const bones = rigPose(m.joints, v);
      if (m.static) staticBones(m, prm, this.t + i * 1.7, a, bones);
      figs.push({ bones, v });
    }
    const sc = (prm.scale ?? 1) * (nf === 3 ? 0.72 : nf === 2 ? 0.8 : 1);
    gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.CULL_FACE);
    gl.viewport(0, 0, W, H);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.ms || this.g[0].fb);
    gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const sk = this.progs.skin.use(); sk.f1('uEye', 0);
    const heads = new Float32Array(9);
    const BB = new Float32Array(256);
    const fitAll = this._camera(m, figs, 0, sc, 0, 0, asp, dt);
    for (let i = 0; i < nf; i++) {
      const xo = nf === 2 ? (i === 0 ? -0.32 : 0.32) * asp * 0.7 : nf === 3 ? (i - 1) * 0.62 * asp * 0.62 : 0;
      const VP = fitAll.VP.slice(); VP[12] = xo;
      if (nf === 2 && i === 1) { VP[0] = -VP[0]; VP[8] = -VP[8]; }      // the pair mirror each other
      const B = figs[i].bones;
      for (let k = 0; k < 16; k++) BB.set(B[k], k * 16);
      gl.uniformMatrix4fv(sk.u('uB'), false, BB); gl.uniformMatrix4fv(sk.u('uVP'), false, VP); gl.uniformMatrix3fv(sk.u('uView'), false, new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]));
      for (const l of layers) if (l.name === 'skin') { gl.bindVertexArray(l.vao); gl.drawElements(gl.TRIANGLES, l.count, l.it, 0); }
      // head (crown base) in clip space
      const J = m.joints, hp = xf(B[3], [J.neck[0], m.y1 - (m.y1 - m.y0) * 0.06, J.neck[2]]);
      heads[i * 3] = VP[0] * hp[0] + VP[8] * hp[2] + VP[12];
      heads[i * 3 + 1] = VP[5] * hp[1] + VP[13];
      heads[i * 3 + 2] = fitAll.zoom * (m.y1 - m.y0) * 0.065;
    }
    gl.bindVertexArray(null);
    if (this.ms) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.ms); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.g[0].fb);
      gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    }
    gl.disable(gl.DEPTH_TEST);
    target.bind();
    const pp = this.progs.paper.use();
    pp.tex('uG0', 0, this.g[0].tex).f2('uRes', W, H).f1('uFrame', frame).f1('uTq', tq).f1('uKick', Math.exp(-(a.kickT ?? 9) * 6));
    gl.uniform3fv(pp.u('uHead'), heads); pp.i1('uHeads', nf);
    // ring: spin (a saw blade: kicks give it a shove), shape morphs
    const rs = this.ringS ||= { ang: 0, vel: 0, a: 0, b: 0, t: 1, sa: 1, sb: 1, kn: -1, bn: -1, tm: 0, wt: 0 };
    const spin = prm.spin ?? 0.15, D = Math.min(dt, 0.1) * sp;
    const kn = a.kickN || 0;
    if (rs.kn >= 0 && kn !== rs.kn) rs.vel += (prm.spinKick ?? 1) * 1.2 * Math.sign(spin || 1);
    rs.kn = kn;
    rs.vel *= Math.exp(-D * 2.5);
    rs.ang += (spin * Math.PI * 2 + rs.vel) * D;
    rs.wt += D * (prm.wobSpeed ?? 1);
    const shp = Math.round(prm.shape ?? 0), mt = Math.round(prm.morphOn ?? 1);
    if (shp < 8) { if (rs.b !== shp) { rs.a = rs.t >= 1 ? rs.b : rs.a; rs.sa = rs.sb; rs.b = shp; rs.sb = Math.random(); rs.t = 0; } }
    else {
      const bn = Math.floor(a.clock || this.t * 2);
      rs.tm += D;
      const hit = mt === 4 ? false : mt === 0 ? (rs.kn >= 0 && kn !== rs.kn0) : mt === 1 ? bn !== rs.bn && bn % 4 === 0 : mt === 2 ? bn !== rs.bn && bn % 8 === 0 : rs.tm > (prm.morphTime ?? 2) * 2;
      rs.kn0 = kn; rs.bn = bn;
      if (hit && rs.t >= 1) { rs.tm = 0; rs.a = rs.b; rs.sa = rs.sb; let n = rs.b; while (n === rs.b) n = Math.floor(Math.random() * 8); rs.b = n; rs.sb = Math.random(); rs.t = 0; }
    }
    rs.t = Math.min(1, rs.t + D / Math.max(0.05, prm.morphTime ?? 1));
    pp.f1('uRingA', rs.ang).f1('uShapeA', rs.a).f1('uShapeB', rs.b).f1('uMorph', rs.t).f1('uSeedA', rs.sa).f1('uSeedB', rs.sb)
      .f1('uTeeth', prm.teeth ?? 0).f1('uTeethN', prm.teethN ?? 34).f1('uTeethL', prm.teethL ?? 1).f1('uRingW', prm.ringW ?? 1).f1('uRingR', 0.86 * (prm.ringSize ?? 1))
      .f1('uWobble', prm.wobble ?? 0).f1('uWobT', rs.wt).f1('uRings', prm.rings ?? 1).f1('uRingKick', prm.ringKick ?? 0.5).f1('uSpinDir', Math.sign(spin || 1));
    pp.f1('uBoil', boil).f1('uDeform', prm.deform ?? 0.4).f1('uRing', prm.ring ?? 1).f1('uCrown', prm.crown ?? 1).f1('uEtch', prm.etch ?? 0.7)
      .f1('uHue', prm.hue ?? 0.995).f1('uPaper', prm.paper ?? 0.85).f1('uInk', prm.ink ?? 0.85).f1('uGlitch', prm.glitch ?? 0.5)
      .f1('uAbstract', prm.abstract ?? 0).f1('uFlash', prm.flash ?? 0.35).f1('uScale', sc);
    quad.draw();
  }

  step(prm, a, dt, time, quad, target, hsv) {
    const gl = this.gl;
    if (this.error) throw new Error(this.error);
    target.bind();
    if (!this.ready) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); return; }
    const sp = prm.speed ?? 1;
    this.t += dt * sp;
    const { m, layers } = this._model(Math.round(prm.model ?? 1));
    const W = target.w, H = target.h;
    this._targets(W, H);
    // rig
    const { v, off } = this._animate(prm, a, dt * sp, m);
    const rest = m.rest;
    // pose vectors are absolute directions; joints come from the model, so pass them straight
    const bones = rigPose(m.joints, v, off);
    if (m.static) staticBones(m, prm, this.t, a, bones);
    const BB = new Float32Array(256);
    for (let i = 0; i < 16; i++) BB.set(bones[i] || ident(), i * 16);
    void rest;
    const spn = Math.abs(prm.spin ?? 0) < 0.04 ? 0 : (prm.spin ?? 0);
    this.spin += dt * spn * Math.PI;
    // turning stopped: come back to the chosen view angle (the shortest way round)
    if (spn === 0 && this.spin) {
      let ph = ((this.spin % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI); if (ph > Math.PI) ph -= 2 * Math.PI;
      ph *= Math.exp(-dt / 0.3); this.spin = Math.abs(ph) < 1e-4 ? 0 : ph;
    }
    const yaw = (prm.view ?? 0) * Math.PI + this.spin;
    const fall = Math.round(prm.fall ?? 0);
    // falling bodies tumble: the framing stays on the model's own height, not the posed limbs
    const cam = this._camera(m, fall ? [] : [{ bones, x: 0 }], yaw, prm.scale ?? 1, prm.x ?? 0, prm.y ?? 0, W / H, dt);
    const figs = this._clones(prm, a, dt * sp, m, bones, BB, cam, W / H);
    const { VP } = figs[0];
    const draw = (prog, l) => { gl.bindVertexArray(l.vao); gl.drawElements(l.type === 'tri' ? gl.TRIANGLES : gl.LINES, l.count, l.it, 0); };
    // every pass draws every clone
    const each = (p, fn) => { for (const f of figs) { gl.uniformMatrix4fv(p.u('uB'), false, f.BB); gl.uniformMatrix4fv(p.u('uVP'), false, f.VP); gl.uniformMatrix3fv(p.u('uView'), false, f.view); fn(); } };
    const setup = (p) => { p.use(); return p; };
    gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
    gl.disable(gl.CULL_FACE);
    gl.viewport(0, 0, W, H);
    // pass 1: skin (+ eyes) -> g0 (multisampled when possible)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.ms || this.g[0].fb);
    gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const sk = setup(this.progs.skin);
    each(sk, () => { for (const l of layers) {
      if (l.name === 'skin') { sk.f1('uEye', 0); draw(sk, l); }
      if (l.name === 'eyes') { sk.f1('uEye', 1); draw(sk, l); }
    } });
    if (this.ms) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.ms); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.g[0].fb);
      gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    }
    const anat = layers.some((l) => l.name === 'muscle');
    const look = Math.round(prm.look ?? 0);
    // pass 2: muscles (r = id, g = light) and bones (b) -> g1
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.g[1].fb);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (anat && (look === 2 || look === 3 || look === 4)) {
      const ip = setup(this.progs.inner);
      gl.colorMask(true, true, false, false);
      each(ip, () => { for (const l of layers) if (l.name === 'muscle') draw(ip, l); });
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.colorMask(false, false, true, false);
      each(ip, () => { for (const l of layers) if (l.name === 'bone') draw(ip, l); });
      gl.colorMask(true, true, true, true);
    }
    // pass 3: vessels and nerves, additive -> g2
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.g[2].fb);
    gl.clear(gl.COLOR_BUFFER_BIT);
    // a light wave out of the heart on every kick
    const kn = a.kickN || 0;
    if (kn !== this.waveKick) { this.waveKick = kn; this.wave = 0; }
    this.wave += dt * 130;
    const on = Math.round(prm.litOn ?? 1);
    const kickE = Math.exp(-(a.kickT ?? 9) / Math.max(0.05, prm.decay ?? 0.35));
    const e = on === 1 ? kickE : on === 2 ? (a.bass || 0) : on === 3 ? (a.level || 0) : on === 4 ? (a.drop || 0) : 0;
    if (anat && (look === 1 || look === 3 || look === 4)) {
      gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      const lp = setup(this.progs.line);
      lp.f1('uWave', this.wave).f1('uWaveAmt', 0.4 + 1.2 * (on === 0 ? 0.5 : 1)).f1('uTime', time);
      each(lp, () => { for (const l of layers) {
        if (l.type !== 'line') continue;
        lp.f3('uCh', l.name === 'vein' ? 1 : 0, l.name === 'artery' ? 1 : 0, l.name === 'nerve' ? 1 : 0);
        draw(lp, l);
      } });
      gl.disable(gl.BLEND);
    }
    // model colours -> g2 (front-most surface only)
    if (look === 7) {
      gl.enable(gl.DEPTH_TEST); gl.clear(gl.DEPTH_BUFFER_BIT);
      const cp = setup(this.progs.col);
      gl.vertexAttrib4f(3, 0.78, 0.78, 0.8, 1);
      each(cp, () => { for (const l of layers) if (l.name === 'skin') draw(cp, l); });
    }
    // chrome mirror shading -> g2
    if (look === 9) {
      gl.enable(gl.DEPTH_TEST); gl.clear(gl.DEPTH_BUFFER_BIT);
      const hp = setup(this.progs.chrome);
      each(hp, () => { for (const l of layers) if (l.name === 'skin') draw(hp, l); });
    }
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    // composite (into the smear buffer when the pixel smear is on)
    const smM = Math.round(prm.smear ?? 0);
    if (smM) { gl.bindFramebuffer(gl.FRAMEBUFFER, this.post.fb); gl.viewport(0, 0, W, H); } else target.bind();
    const cp = this.progs.comp.use();
    cp.tex('uG0', 0, this.g[0].tex).tex('uG1', 1, this.g[1].tex).tex('uG2', 2, this.g[2].tex);
    cp.f2('uRes', W, H).f1('uTime', time).f1('uLook', look).f1('uModel', Math.round(prm.model ?? 1)).f1('uHue', prm.rimHue ?? 0)
      .f1('uLines', prm.rim ?? 1.2).f1('uGlow', prm.glow ?? 1).f1('uBody', prm.body ?? 0.03)
      .f1('uLit', Math.min(1, (prm.lit ?? 0) + e)).f1('uKick', kickE).f1('uAnat', anat ? 1 : 0);
    // running rim lights: the run moves at Speed, a kick gives it a shove; "Jump on beat" steps one line on every beat
    const rlm = Math.round(prm.rlMode ?? 0);
    if (rlm > 0) {
      const rs = this.rlS ||= { ph: 0, vel: 0, kn: -1, jump: 0, jt: 0 };
      const spd = prm.rlSpeed ?? 0.4, n = Math.max(1, Math.round(prm.rlN ?? 3));
      if (rs.kn >= 0 && (a.kickN || 0) !== rs.kn) rs.vel += (prm.rlKick ?? 1) * 0.8 * Math.sign(spd || 1);
      rs.kn = a.kickN || 0;
      rs.vel *= Math.exp(-dt * 3);
      if (rlm === 7) {
        const b = Math.floor(a.clock || this.t * 2);
        if (b !== rs.jb) { rs.jb = b; rs.jump += Math.sign(spd || 1) / n; }
        rs.ph += (rs.jump - rs.ph) * (1 - Math.exp(-dt * 14));
      } else rs.ph += (spd + rs.vel) * dt;
      // the figure's middle and height on screen (the runs go round / up from there)
      const mp = (x, y, z) => { const B = figs[0].bones[0]; const wx = B[0] * x + B[4] * y + B[8] * z + B[12], wy = B[1] * x + B[5] * y + B[9] * z + B[13], wz = B[2] * x + B[6] * y + B[10] * z + B[14];
        const cx = VP[0] * wx + VP[4] * wy + VP[8] * wz + VP[12], cy = VP[1] * wx + VP[5] * wy + VP[9] * wz + VP[13], cw = VP[3] * wx + VP[7] * wy + VP[11] * wz + VP[15];
        return [cx / cw * 0.5 + 0.5, cy / cw * 0.5 + 0.5]; };
      const top = mp(0, m.y1, 0), bot = mp(0, m.y0, 0);
      const beat = Math.exp(-(a.kickT ?? 9) * 6) * (prm.rlPulse ?? 0.5);
      cp.f1('uRL', rlm).f1('uRLN', n).f1('uRLLen', prm.rlLen ?? 0.25).f1('uRLW', prm.rlW ?? 4).f1('uRLTapS', prm.rlTapS ?? 0.3).f1('uRLTapE', prm.rlTapE ?? 0.8)
        .f1('uRLFade', prm.rlFade ?? 0.6).f1('uRLPh', rs.ph).f1('uRLBright', prm.rlBright ?? 1.5).f1('uRLGlow', prm.rlGlow ?? 0.6)
        .f1('uRLHue', prm.rlHue ?? 0.55).f1('uRLSpread', prm.rlSpread ?? 0).f1('uRLSat', prm.rlSat ?? 0.85).f1('uRLBeat', beat)
        .f2('uCtr', (top[0] + bot[0]) / 2, (top[1] + bot[1]) / 2).f1('uFigH', Math.max(0.05, Math.abs(top[1] - bot[1])));
    } else cp.f1('uRL', 0);
    quad.draw();
    if (smM) this._smear(prm, a, dt, time, quad, target, figs.dir);
    void hsv;
  }

  // pixel smear pass: the streak length follows the music (kick / bass / level / beat / drop)
  _smear(prm, a, dt, time, quad, target, fallDir) {
    const on = Math.round(prm.smOn ?? 0), dec = Math.max(0.05, prm.smDecay ?? 0.35);
    const bt = a.clock || this.t * 2, bf = bt - Math.floor(bt);
    const env = on === 0 ? Math.exp(-(a.kickT ?? 9) / dec) : on === 1 ? Math.min(1, (a.bass || 0) * 1.4) : on === 2 ? Math.min(1, (a.level || 0) * 1.8)
      : on === 3 ? Math.exp(-bf * 0.5 / dec) : on === 4 ? (a.drop || 0) : on === 6 ? 0 : 1;
    const len = Math.max(0, (prm.smBase ?? 0.08) + (prm.smLen ?? 0.5) * env);
    // a new strip pattern on every kick (or beat)
    const seed = on === 0 ? (a.kickN || 0) : Math.floor(bt);
    let d;
    if (Math.round(prm.smDir ?? 0) === 0) d = fallDir ? [-fallDir[0], -fallDir[1]] : [0, 1];
    else { const an = (prm.smAngle ?? -30) * D2R; d = [Math.sin(an), Math.cos(an)]; }
    target.bind();
    const W = target.w, H = target.h;
    const sp = this.progs.smear.use();
    sp.tex('uSrc', 0, this.post.tex).f2('uRes', W, H).f2('uDir', d[0], d[1]).f1('uLen', len).f1('uStrip', (prm.smStrip ?? 4) * H / 1080)
      .f1('uJag', prm.smJag ?? 0.7).f1('uPrism', prm.smPrism ?? 0.7).f1('uFade', prm.smFade ?? 0.5).f1('uBright', prm.smBright ?? 1.2)
      .f1('uMode', Math.round(prm.smear ?? 0)).f1('uSeed', (seed % 997) * 0.731).f1('uTime', time);
    quad.draw();
    void dt;
  }

  // free-fall pose of one clone: a new ragdoll pose on every kick / beat / bar, reached in a quick move, and the
  // limbs flail in the wind
  _fallPose(i, prm, a, dt, st) {
    const pl = st.pose[i] ||= { to: i % FALL_POSES.length, k: 1, ev: undefined, from: null, cur: null };
    const fall = Math.round(prm.fall ?? 0), on = Math.round(prm.fPoseOn ?? 0);
    const list = fall === 2 ? SKYDIVE_POSES : FALL_POSES;
    const bt = a.clock || this.t * 2;
    const ev = on === 4 ? pl.ev : on === 0 ? (a.kickN || 0) : on === 1 ? Math.floor(bt) : on === 2 ? Math.floor(bt / 4) : Math.floor(st.ft * 0.45 + i * 0.37);
    if (ev !== pl.ev) {
      if (pl.ev !== undefined && (on !== 0 || i === 0 || Math.random() < 0.7)) {
        pl.from = pl.cur || PV[list[pl.to % list.length]];
        pl.to = (pl.to + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length; pl.k = 0;
      }
      pl.ev = ev;
    }
    pl.k = Math.min(1, pl.k + dt / 0.42);
    const e = pl.k * pl.k * (3 - 2 * pl.k);
    const tgt = PV[list[pl.to % list.length]];
    const v = pl.from && e < 1 ? lerpV(pl.from, tgt, e) : tgt.slice();
    const A = (prm.fLimbs ?? 1) * (fall === 2 ? 0.45 : 1), t = st.ft * 1.3 + i * 3.1;
    for (const [o, ph] of [[0, 0], [9, 1.9]]) {
      v[o] += 16 * A * Math.sin(t * 2.3 + ph); v[o + 1] += 14 * A * Math.sin(t * 1.7 + ph + 1);
      v[o + 2] += 22 * A * Math.sin(t * 2.9 + ph + 0.5); v[o + 3] += 18 * A * Math.sin(t * 2.1 + ph + 2);
      v[o + 4] += 8 * A * Math.sin(t * 1.5 + ph + 0.7); v[o + 5] += 12 * A * Math.sin(t * 1.9 + ph + 2.4);
      v[o + 7] -= 14 * A * (0.5 + 0.5 * Math.sin(t * 2.4 + ph + 1.1)); v[o + 8] += 15 * A * Math.sin(t * 2.7 + ph);
    }
    v[18] += 8 * A * Math.sin(t * 1.1); v[19] += 6 * A * Math.sin(t * 0.9 + 1); v[20] += 12 * A * Math.sin(t * 0.8 + 2);
    v[21] += 12 * A * Math.sin(t * 1.4 + 0.3); v[23] += 15 * A * Math.sin(t * 0.7 + 1.2);
    pl.cur = v;
    return v;
  }

  // clones: 1-8 copies of the figure (diagonal chain near -> far, scattered, side by side, circle); when Falling
  // they drop through the frame and tumble, each with its own pose; shot cuts swap the wide shot for a close-up
  _clones(prm, a, dt, m, bones0, BB0, cam, asp) {
    const fall = Math.round(prm.fall ?? 0);
    let n = Math.max(1, Math.min(8, Math.round(prm.clones ?? 1)));
    const hs = (x) => { const s = Math.sin(x * 12.9898 + 78.233) * 43758.5453; return s - Math.floor(s); };
    const cut = Math.round(prm.clCut ?? 0);
    if (cut) {
      const ev = cut === 3 ? (a.kickN || 0) : Math.floor((a.clock || this.t * 2) / (cut === 1 ? 4 : 8));
      if (ev !== this.cutEv) { if (this.cutEv !== undefined) this.close = cut === 3 ? Math.random() < 0.45 : !this.close; this.cutEv = ev; }
    } else this.close = false;
    const close = this.close && n > 1;
    if (close) n = 1;
    const st = this.fs ||= { ft: 0, rt: 0, spinV: 0, kn: -1, pose: [] };
    const kn = a.kickN || 0;
    if (st.kn >= 0 && kn !== st.kn) st.spinV += (prm.fKick ?? 1) * 1.4;
    st.kn = kn;
    st.spinV *= Math.exp(-dt * 2.5);
    st.ft += dt * (prm.fSpeed ?? 1);
    st.rt += dt * ((prm.fTumble ?? 1) * (fall === 2 ? 0.3 : 0.9) + st.spinV);
    const layout = Math.round(prm.clLayout ?? 0), spread = prm.clSpread ?? 1, depth = prm.clDepth ?? 0.5, sync = (prm.clSync ?? 0) > 0.5;
    const fa = (prm.fDir ?? 25) * D2R, fv = [Math.sin(fa), -Math.cos(fa)];
    const sc = prm.scale ?? 1;
    const cen = [0, (m.y0 + m.y1) / 2, 0];
    const out = [];
    for (let i = 0; i < n; i++) {
      const h1 = sync ? 0.3 : hs(i + 1.3), h2 = sync ? 0.5 : hs(i * 2.7 + 5.1), h3 = sync ? 0.5 : hs(i * 4.1 + 9.7);
      const u = n > 1 ? i / (n - 1) : 0;
      let bx = 0, by = 0, sz = 1;
      if (n > 1) {
        if (layout === 0) { bx = (u - 0.5) * 1.3 * asp; by = (0.5 - u) * 1.0; }
        else if (layout === 1) { bx = (hs(i + 0.7) - 0.5) * 1.6 * asp; by = (hs(i * 3.3 + 1.1) - 0.5) * 1.3; }
        else if (layout === 2) bx = (n === 1 ? 0 : u - 0.5) * 1.6 * asp;
        else { const an = (i / n) * Math.PI * 2; bx = Math.cos(an) * 0.55 * asp; by = Math.sin(an) * 0.5; }
        bx *= spread; by *= spread;
        sz = (layout === 0 ? 1 - depth * 0.7 * u : 1 - depth * 0.6 * hs(i * 5.3 + 2.2)) * (n > 3 ? 0.62 : 0.78);
      }
      if (close) sz = 1.9;
      let px = bx, py = by, R = R3.id();
      if (fall) {
        const tr = fall === 3 ? 0 : close ? 0.3 : 1;
        if (tr > 0) {
          const ex = Math.abs(fv[0]) > 1e-3 ? asp / Math.abs(fv[0]) : 1e9, ey = Math.abs(fv[1]) > 1e-3 ? 1 / Math.abs(fv[1]) : 1e9;
          const ext = Math.min(ex, ey) + 0.95 * sz * sc + 0.15;
          const vel = 0.55 * (fall === 2 ? 0.6 : 1) * (sync ? 1 : 0.8 + 0.4 * h2);
          let p = (st.ft * vel / (2 * ext) + h1) % 1;
          p = p * 2 - 1;
          // the chain keeps its shape across the fall; off one edge, back in from the other
          px = bx * (1 - Math.abs(fv[0]) * 0.6) + fv[0] * p * ext * tr;
          py = by * (1 - Math.abs(fv[1]) * 0.6) + fv[1] * p * ext * tr;
        } else py += 0.04 * Math.sin(st.ft * 1.3 + i);
        const rt = st.rt * (0.75 + 0.5 * h3), s1 = h2 > 0.5 ? 1 : -1;
        if (fall === 2) R = R3.mul(R3.z(0.35 * Math.sin(rt * 1.1 + h1 * 6)), R3.mul(R3.x(-1.2 + 0.3 * Math.sin(rt * 0.8 + h2 * 6)), R3.y(rt * 0.9 + h3 * 6)));
        else R = R3.mul(R3.y(rt * 1.05 + h1 * 6), R3.mul(R3.x(rt * 1.6 * s1 + h2 * 6), R3.z(rt * 0.85 + h3 * 6)));
      }
      // world matrix: rotate and scale about the body's middle
      const W4 = ident();
      W4[0] = R[0] * sz; W4[1] = R[1] * sz; W4[2] = R[2] * sz; W4[4] = R[3] * sz; W4[5] = R[4] * sz; W4[6] = R[5] * sz; W4[8] = R[6] * sz; W4[9] = R[7] * sz; W4[10] = R[8] * sz;
      const rc = R3.ap(R, cen);
      W4[12] = cen[0] - rc[0] * sz; W4[13] = cen[1] - rc[1] * sz; W4[14] = cen[2] - rc[2] * sz;
      const VPc = mul(cam.VP, W4);
      VPc[12] += px / asp; VPc[13] += py; VPc[14] += n > 1 ? (i - (n - 1) / 2) * 0.12 : 0;
      const view = new Float32Array(R3.mul(Array.from(cam.view), R));
      let BB = BB0, bones = bones0;
      if (fall && !m.static) {
        bones = rigPose(m.joints, this._fallPose(i, prm, a, dt, st));
      } else if (m.static && i > 0 && !sync) {
        bones = bones0.slice(); staticBones(m, prm, this.t + i * 1.7, a, bones);
      }
      if (bones !== bones0) { BB = new Float32Array(256); for (let k = 0; k < 16; k++) BB.set(bones[k] || ident(), k * 16); }
      out.push({ BB, VP: VPc, view, bones });
    }
    out.dir = fall && fall !== 3 ? fv : null;
    return out;
  }
}

export const BODY_GENERATOR = {
  // replaces the old 2D "Human Silhouette" (same id, so old shows open)
  id: 'silhouette', name: 'Human Body (3D silhouette)', particles: true,
  params: [
    OPT('model', 'Model', BODY_MODELS, 1),
    OPT('pose', 'Pose', ['Standing', 'Palms out', 'Arms open (floating)', 'Arms raised', 'T-pose', 'Hands on hips', 'Arms crossed', "Model's own pose (as built)"], 1, { models: RIGGED_IDX }),
    OPT('motion', 'Motion', ['Still', 'Breathing', 'Walk cycle', 'Run', 'Dance on kick', 'Floating', 'Wave hand', 'Arms up on beat', 'Jumping jacks (beat)', 'Head bang (beat)', 'Side sway (beat)', 'Robot (beat)', 'Arm circles'], 1, { models: RIGGED_IDX }),
    P('mspeed', 'Motion speed', 0, 4, 1, { models: RIGGED_IDX }),
    ...staticParams('Model motion (hand / head / face)').map((d, i) => (i ? d : { ...d, sec: null })),
    OPT('look', 'Look', BODY_LOOKS, 0),
    P('view', 'View angle', -1, 1, 0, { motion: true }), P('spin', 'Turn speed', -1, 1, 0),
    P('rimHue', 'Light colour', 0, 1, 0), P('rim', 'Rim / lines', 0, 3, 1.2), P('glow', 'Outer glow', 0, 3, 1),
    P('body', 'Body brightness', 0, 1, 0.03), P('lit', 'Light up', 0, 1, 0),
    OPT('litOn', 'Light up on', ['Off', 'Kick', 'Bass', 'Level', 'Drop']), P('decay', 'Light-up decay (s)', 0.05, 1.5, 0.35),
    P('scale', 'Size', 0.3, 2.5, 1), P('x', 'Position X', -1, 1, 0, { motion: true }), P('y', 'Position Y', -1, 1, 0, { motion: true }),
    OPT('rlMode', 'Running lights', ['Off', 'Chase around', 'Rise up', 'Fall down', 'Spiral', 'Out from the middle', 'Random runners', 'Jump on beat'], 0, { sec: 'Running rim lights' }),
    P('rlN', 'Lines', 1, 24, 3, { int: true }), P('rlLen', 'Line length', 0.02, 1, 0.25), P('rlW', 'Line width (px)', 0.5, 30, 4),
    P('rlTapS', 'Narrow at the head', 0, 1, 0.3), P('rlTapE', 'Narrow at the tail', 0, 1, 0.8), P('rlFade', 'Tail fade', 0, 1, 0.6),
    P('rlSpeed', 'Speed (rounds/s)', -3, 3, 0.4), P('rlKick', 'Kick shove', 0, 4, 1), P('rlPulse', 'Flash on kick', 0, 2, 0.5),
    P('rlBright', 'Brightness', 0, 3, 1.5), P('rlGlow', 'Glow', 0, 2, 0.6), P('rlHue', 'Colour', 0, 1, 0.55, { localColor: true }), P('rlSat', 'Saturation', 0, 1, 0.85), P('rlSpread', 'Colour spread (per line)', 0, 1, 0),
    OPT('fall', 'Falling', ['Off', 'Tumbling fall', 'Skydive (calmer)', 'Tumble in place'], 0, { sec: 'Falling & clones' }),
    P('fSpeed', 'Fall speed', 0, 4, 1), P('fDir', 'Fall direction (°)', -80, 80, 25), P('fTumble', 'Tumble (spin)', 0, 3, 1),
    P('fKick', 'Kick spin shove', 0, 4, 1), P('fLimbs', 'Limbs flail', 0, 2, 1, { models: RIGGED_IDX }),
    OFF(OPT('fPoseOn', 'New fall pose on', ['Kick', 'Every beat', 'Every bar', 'Slowly (timer)'], 0, { models: RIGGED_IDX })),
    P('clones', 'Clones', 1, 8, 1, { int: true }),
    OPT('clLayout', 'Clone layout', ['Diagonal chain (near → far)', 'Scattered', 'Side by side', 'Circle'], 0),
    P('clSpread', 'Clone spread', 0, 2, 1), P('clDepth', 'Depth (size difference)', 0, 1, 0.5),
    OPT('clSync', 'Clones move', ['Each its own way', 'All the same'], 0),
    OPT('clCut', 'Shot cuts (close-up ↔ wide)', ['Off', 'Every bar', 'Every 2 bars', 'On kick (random)'], 0),
    OPT('smear', 'Pixel smear', ['Off', 'Streaks', 'Hard pixel sort', 'Soft melt'], 0, { sec: 'Pixel smear (audio)' }),
    OFF(OPT('smOn', 'Reacts to', ['Kick', 'Bass', 'Level', 'Beat', 'Drop', 'Constant'], 0)),
    P('smLen', 'Length on hit', 0, 1.5, 0.3), P('smBase', 'Length always', 0, 1, 0.06), P('smDecay', 'Decay (s)', 0.05, 1.5, 0.35),
    OPT('smDir', 'Direction', ['Against the fall', 'Angle (below)'], 0), P('smAngle', 'Angle (°, 0 = up)', -180, 180, -30),
    P('smStrip', 'Strip width (px)', 1, 40, 2), P('smJag', 'Uneven lengths', 0, 1, 0.7), P('smPrism', 'Prism colours', 0, 1, 0.45),
    P('smFade', 'Tail fade', 0, 1, 0.7), P('smBright', 'Streak brightness', 0, 3, 1.2),
  ],
};

export const PAPER_GENERATOR = {
  // hand-drawn (etching-like) figures on paper, now from the 3D models: stop-motion poses that change with
  // the music, boiling lines, a spiked crown, a ring of thorns, noise deformation, abstract shapes, edge glitches
  id: 'paperfig', name: 'Paper Figures (drawn silhouettes)', particles: true,
  params: [
    P('pose', 'Pose', 0, PAPER_POSES.length - 1, 0, { int: true, models: RIGGED_IDX }), OPT('change', 'Pose changes', ['Fixed', 'On kick', 'Every bar', 'Every 2 bars', 'Random (timer)'], 1, { models: RIGGED_IDX }),
    OPT('figs', 'Figures', ['One', 'Pair', 'Row of three']), P('fps', 'Stop-motion fps', 2, 30, 8), P('boil', 'Line boil', 0, 2, 1),
    P('deform', 'Noise deformation', 0, 2, 0.4), P('ring', 'Thorn ring', 0, 1, 1), P('crown', 'Spiked crown', 0, 1, 1),
    P('etch', 'Etched detail', 0, 1, 0.7), P('hue', 'Paper colour', 0, 1, 0.995), P('paper', 'Paper brightness', 0, 1.5, 0.85),
    P('ink', 'Ink darkness', 0, 1, 0.85), P('glitch', 'Edge glitch', 0, 1, 0.5), P('abstract', 'Abstract shapes', 0, 1, 0),
    P('scale', 'Size', 0.4, 2, 1), P('flash', 'Kick flash', 0, 1, 0.35), OPT('model', 'Model', BODY_MODELS, 1),
    ...staticParams(),
    OPT('shape', 'Ring shape', ['Circle', 'Square', 'Triangle', 'Hexagon', 'Star', 'Gear', 'Flower', 'Blob', 'Random (morphs)'], 0, { sec: 'Ring' }),
    OFF(OPT('morphOn', 'Random morph on', ['Kick', 'Every bar', 'Every 2 bars', 'Timer'], 1, { sec: 'Ring' })),
    P('morphTime', 'Morph time (s)', 0.05, 4, 0.8, { sec: 'Ring' }),
    OPT('teeth', 'Teeth', ['Thorns', 'Saw', 'Spikes', 'Blocks', 'Barbed wire', 'Waves', 'None'], 0, { sec: 'Ring' }),
    P('teethN', 'Teeth count', 3, 90, 34, { sec: 'Ring', int: true }), P('teethL', 'Teeth length', 0, 3, 1, { sec: 'Ring' }),
    P('ringW', 'Line thickness', 0.2, 4, 1, { sec: 'Ring' }), P('ringSize', 'Ring size', 0.3, 1.6, 1, { sec: 'Ring' }),
    P('spin', 'Spin (turns/s)', -2, 2, 0.1, { sec: 'Ring' }), P('spinKick', 'Kick shove', 0, 4, 0, { sec: 'Ring' }),
    P('wobble', 'Wobble / deform', 0, 2, 0, { sec: 'Ring' }), P('wobSpeed', 'Wobble speed', 0, 4, 1, { sec: 'Ring' }),
    P('rings', 'Rings', 1, 3, 1, { sec: 'Ring', int: true }), P('ringKick', 'Kick pulse', 0, 2, 0.3, { sec: 'Ring' }),
  ],
};
