// Project state: layers, master, mapping, scenes. Serialization + scene recall with crossfade.
import { Deck, Effect } from './layers.js';
import { EFFECT_MAP } from './effects.js';
import { makeParams, paramsToJSON } from './params.js';
import { makeSlice, sliceToJSON } from './mapping.js';
import { PATCH_PRESETS } from './nodes.js';

const preset = (name) => ({ type: 'patch', name, params: {}, patch: JSON.parse(JSON.stringify(PATCH_PRESETS[name])) });

const MASTER_PARAMS = [
  { key: 'fade', label: 'Master fade', min: 0, max: 1, value: 1 },
  { key: 'brightness', label: 'Brightness', min: 0, max: 2, value: 1 },
  { key: 'speed', label: 'Global speed', min: 0, max: 4, value: 1 },
];

export const SCENE_SLOTS = 8;

export class Project {
  constructor() {
    this.layers = []; // Decks (top-level layers), [0] = top
    this.masterEffects = []; // global effects on the whole composition
    this.master = makeParams(MASTER_PARAMS);
    this.mapping = { slices: [makeSlice({ name: 'Full frame' })], testPattern: false, version: 1 };
    this.scenes = new Array(SCENE_SLOTS).fill(null);
    this.sceneFade = 1.5;
    this.resolution = { w: 1920, h: 1080 };
    this.ndi = { name: 'Resonance', w: 1920, h: 1080, fps: 30 };
    this.audio = { gain: 1, smoothing: 0.6, agc: true, sens: { bass: 1, mid: 1, high: 1 }, ranges: { bass: [20, 150], mid: [150, 2000], high: [2000, 12000] } };
    this.controls = {}; // MIDI / keyboard mappings of buttons (scenes, tap...): id -> {midi, kbd}
    this.transition = null;
  }

  static demo() {
    const p = new Project();
    const gen = (genId) => ({ type: 'generator', genId, params: {} });
    const ch = (name, clip, blend, opacity, extra = {}) => ({ name, clips: [clip], blend, params: { opacity: { value: opacity } }, ...extra });
    p.layers = [
      new Deck({
        name: 'Visuals', blend: 0,
        channels: [
          ch('Flow', gen('flow'), 0, 0.8),
          ch('Tunnel', gen('tunnel'), 1, 0),
          ch('Noise Lava', preset('Noise Lava'), 2, 0),
          ch('Rings', gen('rings'), 1, 0.7, { effects: [{ fxId: 'feedback', params: { amount: { value: 0.8 } } }] }),
          ch('Spectrum', gen('radial'), 1, 0.9),
          ch('Storm', preset('Storm'), 2, 0),
          ch('Foam', gen('foambox'), 0, 0),
          ch('Spark Dust', gen('sparkdust'), 1, 0),
        ],
      }),
      new Deck({ name: 'Overlay', blend: 1, params: { opacity: { value: 0.8 } }, channels: [ch('Polygon Rings', gen('rings'), 0, 1), ch('Pulse Shapes', preset('Pulse Shapes'), 1, 0)] }),
    ];
    // bump buttons of the first layer on the home row: A S D F G H J K
    p.layers[0].channels.forEach((c, i) => { c.bumpKey = ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK'][i]; });
    return p;
  }

  layersJSON() { return this.layers.map((l) => l.toJSON()); }

  toJSON() {
    return {
      app: 'resonance',
      format: 1,
      resolution: this.resolution,
      ndi: this.ndi,
      audio: this.audio,
      master: paramsToJSON(this.master),
      layers: this.layersJSON(),
      masterEffects: this.masterEffects.map((e) => e.toJSON()),
      mapping: { slices: this.mapping.slices.map(sliceToJSON), testPattern: false },
      scenes: this.scenes,
      sceneFade: this.sceneFade,
      controls: this.controls,
    };
  }

  static fromJSON(j) {
    const p = new Project();
    if (!j || j.app !== 'resonance') throw new Error('Not a Resonance project');
    p.resolution = j.resolution || p.resolution;
    p.ndi = { ...p.ndi, ...(j.ndi || {}) };
    p.audio = { ...p.audio, ...(j.audio || {}) };
    p.audio.ranges = { ...new Project().audio.ranges, ...(p.audio.ranges || {}) };
    p.master = makeParams(MASTER_PARAMS, j.master || {});
    p.layers = (j.layers || []).map((l) => new Deck(l));
    p.masterEffects = (j.masterEffects || []).filter((e) => EFFECT_MAP[e.fxId]).map((e) => new Effect(e.fxId, e));
    if (j.mapping && j.mapping.slices && j.mapping.slices.length) p.mapping.slices = j.mapping.slices.map((s) => makeSlice(s));
    p.scenes = (j.scenes || []).concat(new Array(SCENE_SLOTS).fill(null)).slice(0, SCENE_SLOTS);
    p.sceneFade = j.sceneFade ?? 1.5;
    p.controls = j.controls || {};
    return p;
  }

  dispose() { this.layers.forEach((l) => l.dispose()); this.masterEffects.forEach((e) => e.dispose()); }

  // every node of every layer (for clip auto-advance, MIDI, keys...)
  *allChannels() { for (const d of this.layers) yield* d.channels; }

  // ---------------------------------------------------------- scenes
  storeScene(i) {
    this.scenes[i] = { layers: this.layersJSON(), master: paramsToJSON(this.master), name: `Scene ${i + 1}` };
  }

  // returns 'fade' | 'cut' | null ; cut requires caller to rebuild layer UI
  recallScene(i, renderer) {
    const sc = this.scenes[i];
    if (!sc) return null;
    const compatible = this.sceneFade > 0 && sc.layers.length === this.layers.length && sc.layers.every((d, k) => sameDeck(d, this.layers[k]));
    if (compatible) {
      const pairs = [];
      sc.layers.forEach((td, k) => {
        const D = this.layers[k];
        D.visible = td.visible; D.blend = td.blend; D.name = td.name;
        collect(D.params, td.params, pairs);
        D.effects.forEach((fx, n) => { fx.enabled = td.effects[n].enabled; collect(fx.params, td.effects[n].params, pairs); });
        td.channels.forEach((tl, ci) => {
          const L = D.channels[ci];
          L.blend = tl.blend;
          collect(L.params, tl.params, pairs);
          collect(L.sourceParams, tl.clips[tl.activeClip].params || {}, pairs);
          L.effects.forEach((fx, n) => { fx.enabled = tl.effects[n].enabled; collect(fx.params, tl.effects[n].params, pairs); });
          const tp = tl.clips[tl.activeClip].patch;
          if (L.patch && tp) for (const nj of tp.nodes) {
            const node = L.patch.nodes.get(nj.id);
            if (!node) continue;
            collect(node.params, nj.params || {}, pairs);
            Object.assign(node.colors, nj.colors || {});
            node.x = nj.x; node.y = nj.y;
          }
        });
      });
      collect(this.master, sc.master || {}, pairs);
      this.transition = { t: 0, dur: this.sceneFade, pairs };
      return 'fade';
    }
    for (const d of this.layers) { if (renderer) renderer.releaseDeck(d); d.dispose(); }
    this.layers = sc.layers.map((l) => new Deck(l));
    if (sc.master) for (const k in sc.master) this.master[k]?.load(sc.master[k]);
    return 'cut';
  }

  stepTransition(dt) {
    const tr = this.transition;
    if (!tr) return;
    tr.t = Math.min(1, tr.t + dt / tr.dur);
    const e = tr.t * tr.t * (3 - 2 * tr.t);
    for (const p of tr.pairs) p.param.value = p.from + (p.to - p.from) * e;
    if (tr.t >= 1) this.transition = null;
  }
}

function sameDeck(json, deck) {
  if (!json.channels || json.channels.length !== deck.channels.length) return false;
  if (json.effects.length !== deck.effects.length || !json.effects.every((e, i) => e.fxId === deck.effects[i].fxId)) return false;
  return json.channels.every((c, i) => sameStructure(c, deck.channels[i]));
}

function sameStructure(json, layer) {
  const c = json.clips[json.activeClip];
  const lc = layer.clip;
  if (json.activeClip !== layer.activeClip || c.type !== lc.type || c.genId !== lc.genId || (c.code || '') !== (lc.code || '')) return false;
  if (c.type === 'patch') {
    const key = JSON.stringify([(c.patch?.nodes || []).map((n) => n.id + n.type), c.patch?.links || []]);
    if (!layer.patch || key !== layer.patch.structureKey()) return false;
  }
  if (json.effects.length !== layer.effects.length) return false;
  return json.effects.every((e, i) => e.fxId === layer.effects[i].fxId);
}

function collect(params, saved, pairs) {
  for (const k in params) {
    const s = saved[k];
    if (s === undefined) continue;
    const p = params[k];
    const to = typeof s === 'number' ? s : s.value;
    if (typeof s === 'object') { p.mod = { ...p.mod, ...(s.mod || { src: 'none' }) }; }
    if (p.options || p.int) { p.value = to; continue; }
    if (to !== undefined && to !== p.value) pairs.push({ param: p, from: p.value, to });
  }
}
