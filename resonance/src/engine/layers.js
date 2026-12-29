// Layer + clip model. A layer has a row of clips (Resolume style); the active clip is its source.
import { fitFrom } from './slice-fit.js';
import { makeParams, paramsToJSON, disposeParams } from './params.js';
import { GENERATOR_MAP } from './generators.js';
import { LOOK_PARAMS } from './look.js';
import { EFFECT_MAP } from './effects.js';
import { Patch } from './nodes.js';

export const BLEND_MODES = [
  'Normal', 'Add', 'Screen', 'Multiply', 'Overlay', 'Difference', 'Lighten', 'Darken', 'Subtract', 'Exclusion', 'Color Dodge', 'Luma Mask',
];

// how a layer comes in when it goes live (sequence mode): a plain fade, or blended over the old picture on the way
export const TRANS_MODES = [[0, 'Crossfade'], ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => [i, BLEND_MODES[i]])];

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
  if (desc.type === 'generator') return [...SOURCE_COMMON, ...(GENERATOR_MAP[desc.genId]?.params || []), ...LOOK_PARAMS];
  if (desc.type === 'shader') return [...SOURCE_COMMON, ...parseShaderParams(desc.code || ''), ...LOOK_PARAMS];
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
export const FX_OPACITY = { key: 'fxOpacity', label: 'Opacity', min: 0, max: 1, value: 1 };
export class Effect {
  constructor(fxId, saved = {}) {
    this.uid = 'fx' + fxSeq++;
    // persistent id (saved): the effect knobs remember which effect they control by it
    this.id = saved.id || 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    this.fxId = fxId;
    this.def = EFFECT_MAP[fxId];
    this.enabled = saved.enabled ?? true;
    // every effect has an Opacity (first knob): how much of the effect is mixed over the untouched picture
    this.params = makeParams([FX_OPACITY, ...this.def.params], saved.params || {}, { virtualColor: !!this.def.vcol });
    // audio react: the music sets how strong the effect is (null = always full)
    // source 'beat' | 'bass' | 'mid' | 'high' | 'level'; depth 0..1 (how far it drops between hits); release in s
    this.audio = saved.audio || null;
    this.audioDepth = saved.audioDepth ?? 1;
    this.audioRel = saved.audioRel ?? 0.3;
    this.audioLevel = 0;
    // text fields of effects that draw a layout (title, captions …)
    this.texts = {};
    for (const t of this.def.texts || []) this.texts[t.key] = saved.texts?.[t.key] ?? t.value;
  }
  toJSON() { return { id: this.id, fxId: this.fxId, enabled: this.enabled, params: paramsToJSON(this.params), texts: this.def.texts ? { ...this.texts } : undefined, audio: this.audio || undefined, audioDepth: this.audio ? this.audioDepth : undefined, audioRel: this.audio ? this.audioRel : undefined }; }
  dispose() { disposeParams(this.params); }
}

// ------------------------------------------------------------------ Layer
let layerSeq = 1;
const newTid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const LAYER_PARAMS = [
  { key: 'opacity', label: 'Opacity', min: 0, max: 1, value: 1 },
  { key: 'x', label: 'Position X', min: -1, max: 1, value: 0, motion: true },
  { key: 'y', label: 'Position Y', min: -1, max: 1, value: 0, motion: true },
  { key: 'scale', label: 'Scale', min: 0.05, max: 4, value: 1 },
  { key: 'rotation', label: 'Rotation', min: -1, max: 1, value: 0, motion: true },
];

export class Layer {
  constructor(saved = {}) {
    this.uid = 'L' + layerSeq++;
    this.tid = saved.tid || newTid('n'); // persistent id (timecode tracks find their node by it)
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
    // bump button (piano key): while held the node is at 100 %, on release it fades out over bumpRelease seconds
    this.bumpRelease = saved.bumpRelease ?? 0.25;
    this.keyBlack = saved.keyBlack ?? true; // black parts of the picture are see-through (false = solid black background)
    this.bumpAudio = saved.bumpAudio || null; // audio react: null | 'beat' | 'bass' | 'mid' | 'high' | 'level'
    this.res = saved.res && saved.res.w ? { w: saved.res.w, h: saved.res.h } : null; // own pixel size (null = the layer's)
    this.fit = fitFrom(saved.fit); // drawn inside chosen slices (slice-fit.js), null = the whole layer
    this.bumpHeld = false;
    this.bumpLevel = 0;
    this.bumpKey = saved.bumpKey || null; // keyboard / MIDI mapping of the bump button
    this.bumpMidi = saved.bumpMidi || null;
    this.selKey = saved.selKey || null; this.selMidi = saved.selMidi || null; // select this node
    this.liveOpacity = 0;
    this._buildSource();
  }

  get clip() { return this.clips[this.activeClip]; }

  _buildSource() {
    if (this.sourceParams) disposeParams(this.sourceParams);
    const c = this.clip;
    this.sourceParams = makeParams(sourceParamDefs(c), c.params || {}, { virtualColor: c.type === 'generator' });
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
      tid: this.tid,
      name: this.name,
      visible: this.visible,
      blend: this.blend,
      autoAdvance: this.autoAdvance,
      params: paramsToJSON(this.params),
      effects: this.effects.map((e) => e.toJSON()),
      clips: this.clips.map((c) => ({ ...c, url: c.path || (c.url && c.url.startsWith('blob:')) ? undefined : c.url })),
      activeClip: this.activeClip,
      keyBlack: this.keyBlack,
      bumpRelease: this.bumpRelease,
      bumpAudio: this.bumpAudio || undefined,
      sound: this.sound || undefined,
      res: this.res || undefined,
      fit: this.fit || undefined,
      bumpKey: this.bumpKey || undefined,
      bumpMidi: this.bumpMidi || undefined,
      selKey: this.selKey || undefined,
      selMidi: this.selMidi || undefined,
    };
  }

  dispose() {
    disposeParams(this.params);
    if (this.sourceParams) disposeParams(this.sourceParams);
    if (this.patch) this.patch.dispose();
    this.effects.forEach((e) => e.dispose());
  }
}

// ------------------------------------------------------------------- Deck
// A top-level layer ("deck"): its own little show. Holds up to 8 nodes (each a full source + effects,
// mixed with its own fader, blend mode and bump button), its own pixel size, layer effects and transform.
export const MAX_NODES = 8;
let deckSeq = 1;
export class Deck {
  constructor(saved = {}) {
    this.uid = 'D' + deckSeq++;
    this.tid = saved.tid || newTid('d');
    this.name = saved.name || 'Layer ' + deckSeq;
    this.visible = saved.visible ?? true;
    this.solo = false;
    this.blend = saved.blend ?? 0;
    this.res = saved.res && saved.res.w ? { w: saved.res.w, h: saved.res.h } : null; // null = composition size
    this.selKey = saved.selKey || null;
    this.selMidi = saved.selMidi || null;
    this.knobs = Array.isArray(saved.knobs) ? JSON.parse(JSON.stringify(saved.knobs)) : null; // effect knobs (Layer Effects 1 / 2) of this layer: [group][page][knob]
    this.goKey = saved.goKey || null; this.goMidi = saved.goMidi || null; // GO button of this layer
    if (saved.channels) {
      this.params = makeParams(LAYER_PARAMS, saved.params || {});
      this.effects = (saved.effects || []).filter((e) => EFFECT_MAP[e.fxId]).map((e) => new Effect(e.fxId, e));
      this.channels = saved.channels.slice(0, MAX_NODES).map((c) => new Layer(c));
    } else {
      // older projects: a layer with clips becomes a layer with one node
      this.params = makeParams(LAYER_PARAMS, saved.params || {});
      this.effects = (saved.effects || []).filter((e) => EFFECT_MAP[e.fxId]).map((e) => new Effect(e.fxId, e));
      this.channels = [new Layer({ name: 'Node 1', clips: saved.clips, activeClip: saved.activeClip, autoAdvance: saved.autoAdvance })];
    }
    if (!this.channels.length) this.channels.push(new Layer({ name: 'Node 1' }));
    this.selected = Math.min(saved.selected ?? 0, this.channels.length - 1);
    this.transMode = saved.transMode ?? 0; // and how (TRANS_MODES)
    this.transIn = saved.transIn ?? 2; // sequence mode: seconds this layer takes to fade in when it goes live
  }

  get channel() { return this.channels[this.selected] || this.channels[0]; }

  addChannel(desc) {
    if (this.channels.length >= MAX_NODES) return null;
    const ch = new Layer({ name: 'Node ' + (this.channels.length + 1), clips: [{ params: {}, ...desc }], blend: this.channels.length ? 1 : 0 });
    this.channels.push(ch);
    this.selected = this.channels.length - 1;
    return ch;
  }

  removeChannel(i) {
    if (this.channels.length <= 1) return null;
    const [ch] = this.channels.splice(i, 1);
    this.selected = Math.min(this.selected, this.channels.length - 1);
    return ch;
  }

  toJSON() {
    return {
      tid: this.tid,
      name: this.name,
      visible: this.visible,
      blend: this.blend,
      res: this.res || undefined,
      selKey: this.selKey || undefined,
      selMidi: this.selMidi || undefined,
      knobs: this.knobs || undefined,
      goKey: this.goKey || undefined, goMidi: this.goMidi || undefined,
      params: paramsToJSON(this.params),
      effects: this.effects.map((e) => e.toJSON()),
      channels: this.channels.map((c) => c.toJSON()),
      selected: this.selected,
      transIn: this.transIn,
      transMode: this.transMode || undefined,
    };
  }

  dispose() {
    disposeParams(this.params);
    this.effects.forEach((e) => e.dispose());
    this.channels.forEach((c) => c.dispose());
  }
}
