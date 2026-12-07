// Layer + clip model. A layer has a row of clips (Resolume style); the active clip is its source.
import { makeParams, paramsToJSON, disposeParams } from './params.js';
import { GENERATOR_MAP } from './generators.js';
import { EFFECT_MAP } from './effects.js';
import { Patch } from './nodes.js';

export const BLEND_MODES = [
  'Normal', 'Add', 'Screen', 'Multiply', 'Overlay', 'Difference', 'Lighten', 'Darken', 'Subtract', 'Exclusion', 'Color Dodge', 'Luma Mask',
];

export const SOURCE_TYPES = [
  ['generator', 'Generator'],
  ['patch', 'Node patch'],
  ['shader', 'Custom GLSL'],
  ['video', 'Video file'],
  ['image', 'Image'],
  ['camera', 'Camera / capture'],
  ['ndi', 'NDI input'],
];

export const DEFAULT_SHADER = `// Custom scene. Uniforms: uTime uBass uMid uHigh uLevel uBeat uPhase uRes
// Helpers: centered() hsv() pal() noise() fbm() rot() spec(x) wave(x)
// Declare sliders (max 8) - they become #defines:
// @param size 0.1 2.0 0.6
// @param hue 0 1 0.5
// @param speed 0 4 1

void main(){
  vec2 p = centered();
  float r = length(p);
  float a = atan(p.y, p.x);
  float v = sin(r*20.0*size - uTime*speed*4.0 + a*3.0) * 0.5 + 0.5;
  v *= smoothstep(1.2, 0.0, r) * (0.4 + uBass);
  fragColor = vec4(hsv(hue + r*0.3, 0.8, v), 1.0);
}
`;

export function parseShaderParams(code) {
  const defs = [];
  const re = /@param\s+([A-Za-z_][A-Za-z0-9_]*)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)/g;
  let m;
  while ((m = re.exec(code)) && defs.length < 8) defs.push({ key: m[1], label: m[1], min: +m[2], max: +m[3], value: +m[4] });
  return defs;
}

const SOURCE_COMMON = [
  { key: '_speed', label: 'Speed', min: 0, max: 4, value: 1 },
];
const MEDIA_COMMON = [
  { key: 'fit', label: 'Fit', min: 0, max: 2, value: 0, int: true, options: [[0, 'Cover'], [1, 'Contain'], [2, 'Stretch']] },
  { key: 'rate', label: 'Playback rate', min: 0, max: 4, value: 1 },
];
// Video cutter: jump around inside the video on the beat (Videocutter-style)
const VIDEO_CUT = [
  { key: 'cut', label: 'Beat cut', min: 0, max: 5, value: 0, int: true, options: [[0, 'Off'], [1, 'Every beat'], [2, 'Every 2 beats'], [3, 'Every bar'], [4, 'Detected kick'], [5, 'Drop']] },
  { key: 'cutMode', label: 'Cut jumps to', min: 0, max: 2, value: 0, int: true, options: [[0, 'Random point'], [1, 'Next section'], [2, 'Stutter (repeat)']] },
  { key: 'cutChance', label: 'Cut chance', min: 0, max: 1, value: 1 },
];
export const AUTO_ADVANCE = [[0, 'Off'], [1, 'Every bar'], [2, 'Every 2 bars'], [3, 'Every 4 bars'], [4, 'Every 8 bars'], [5, 'On drop'], [6, 'Random, every 4 bars']];

export function sourceParamDefs(desc) {
  if (desc.type === 'generator') return [...SOURCE_COMMON, ...(GENERATOR_MAP[desc.genId]?.params || [])];
  if (desc.type === 'shader') return [...SOURCE_COMMON, ...parseShaderParams(desc.code || '')];
  if (desc.type === 'patch') return SOURCE_COMMON;
  if (desc.type === 'video') return [...MEDIA_COMMON, ...VIDEO_CUT];
  return MEDIA_COMMON.slice(0, 1);
}

export function clipLabel(desc) {
  switch (desc.type) {
    case 'generator': return GENERATOR_MAP[desc.genId]?.name || desc.genId;
    case 'shader': return desc.name || 'GLSL';
    case 'patch': return desc.name || 'Patch';
    case 'video': return desc.name || 'Video';
    case 'image': return desc.name || 'Image';
    case 'camera': return desc.name || 'Camera';
    case 'ndi': return desc.ndiSource?.name ? 'NDI ' + desc.ndiSource.name.replace(/^.*\(/, '').replace(/\)$/, '') : 'NDI';
    default: return '?';
  }
}

// ----------------------------------------------------------------- Effect
let fxSeq = 1;
export class Effect {
  constructor(fxId, saved = {}) {
    this.uid = 'fx' + fxSeq++;
    this.fxId = fxId;
    this.def = EFFECT_MAP[fxId];
    this.enabled = saved.enabled ?? true;
    this.params = makeParams(this.def.params, saved.params || {});
  }
  toJSON() { return { fxId: this.fxId, enabled: this.enabled, params: paramsToJSON(this.params) }; }
  dispose() { disposeParams(this.params); }
}

// ------------------------------------------------------------------ Layer
let layerSeq = 1;
const LAYER_PARAMS = [
  { key: 'opacity', label: 'Opacity', min: 0, max: 1, value: 1 },
  { key: 'x', label: 'Position X', min: -1, max: 1, value: 0 },
  { key: 'y', label: 'Position Y', min: -1, max: 1, value: 0 },
  { key: 'scale', label: 'Scale', min: 0.05, max: 4, value: 1 },
  { key: 'rotation', label: 'Rotation', min: -1, max: 1, value: 0 },
];

export class Layer {
  constructor(saved = {}) {
    this.uid = 'L' + layerSeq++;
    this.name = saved.name || 'Layer ' + (layerSeq - 1);
    this.visible = saved.visible ?? true;
    this.solo = false;
    this.blend = saved.blend ?? 0;
    this.autoAdvance = saved.autoAdvance ?? 0; // launch the next clip automatically on the beat grid
    this.params = makeParams(LAYER_PARAMS, saved.params || {});
    this.effects = (saved.effects || []).filter((e) => EFFECT_MAP[e.fxId]).map((e) => new Effect(e.fxId, e));
    this.clips = (saved.clips && saved.clips.length ? saved.clips : [{ type: 'generator', genId: 'plasma', params: {} }]).map((c) => ({ ...c }));
    this.activeClip = Math.min(saved.activeClip ?? 0, this.clips.length - 1);
    this.time = 0;
    this.sourceParams = null;
    this.media = null; // runtime media element / ndi receiver info
    this.version = 0; // bumps when source changes (renderer rebuilds)
    this.error = null;
    this._buildSource();
  }

  get clip() { return this.clips[this.activeClip]; }

  _buildSource() {
    if (this.sourceParams) disposeParams(this.sourceParams);
    const c = this.clip;
    this.sourceParams = makeParams(sourceParamDefs(c), c.params || {});
    if (this.patch) this.patch.dispose();
    this.patch = c.type === 'patch' ? new Patch(c.patch || {}) : null;
    this.version++;
    this.error = null;
  }

  // persist runtime params into the current clip descriptor
  syncClip() {
    if (this.sourceParams) this.clip.params = paramsToJSON(this.sourceParams);
    if (this.patch) this.clip.patch = this.patch.toJSON();
  }

  launchClip(i) {
    if (i < 0 || i >= this.clips.length) return;
    this.syncClip();
    this.activeClip = i;
    this.time = 0;
    this._buildSource();
  }

  addClip(desc, launch = true) {
    this.syncClip();
    this.clips.push({ params: {}, ...desc });
    if (launch) this.launchClip(this.clips.length - 1);
  }

  removeClip(i) {
    if (this.clips.length <= 1) return;
    this.syncClip();
    this.clips.splice(i, 1);
    this.activeClip = Math.min(this.activeClip >= i && this.activeClip > 0 ? this.activeClip - 1 : this.activeClip, this.clips.length - 1);
    this._buildSource();
  }

  // replace active clip descriptor (e.g. change generator)
  setSource(desc) {
    this.clips[this.activeClip] = { params: {}, ...desc };
    this.time = 0;
    this._buildSource();
  }

  // shader code edit: keep values of params with same names
  setShaderCode(code) {
    this.syncClip();
    this.clip.code = code;
    this._buildSource();
  }

  toJSON() {
    this.syncClip();
    return {
      name: this.name,
      visible: this.visible,
      blend: this.blend,
      autoAdvance: this.autoAdvance,
      params: paramsToJSON(this.params),
      effects: this.effects.map((e) => e.toJSON()),
      clips: this.clips.map((c) => ({ ...c, url: c.path || (c.url && c.url.startsWith('blob:')) ? undefined : c.url })),
      activeClip: this.activeClip,
    };
  }

  dispose() {
    disposeParams(this.params);
    if (this.sourceParams) disposeParams(this.sourceParams);
    if (this.patch) this.patch.dispose();
    this.effects.forEach((e) => e.dispose());
  }
}
