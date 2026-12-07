// Project state: layers, master, mapping, scenes. Serialization + scene recall with crossfade.
import { Layer } from './layers.js';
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
    this.layers = [];
    this.master = makeParams(MASTER_PARAMS);
    this.mapping = { slices: [makeSlice({ name: 'Full frame' })], testPattern: false, version: 1 };
    this.scenes = new Array(SCENE_SLOTS).fill(null);
    this.sceneFade = 1.5;
    this.resolution = { w: 1920, h: 1080 };
    this.ndi = { name: 'Resonance', w: 1920, h: 1080, fps: 30 };
    this.audio = { gain: 1, smoothing: 0.6, agc: true, sens: { bass: 1, mid: 1, high: 1 } };
    this.transition = null;
  }

  static demo() {
    const p = new Project();
    p.layers = [
      new Layer({ name: 'Spectrum', blend: 1, clips: [{ type: 'generator', genId: 'radial', params: {} }, { type: 'generator', genId: 'bars', params: {} }, { type: 'generator', genId: 'scope', params: {} }] }),
      new Layer({
        name: 'Shapes', blend: 2, params: { opacity: { value: 0.8 } },
        clips: [{ type: 'generator', genId: 'rings', params: {} }, { type: 'generator', genId: 'stars', params: {} }, preset('Pulse Shapes')],
        effects: [{ fxId: 'feedback', params: { amount: { value: 0.8 } } }],
      }),
      new Layer({
        name: 'Background',
        clips: [
          { type: 'generator', genId: 'flow', params: {} },
          { type: 'generator', genId: 'tunnel', params: {} },
          { type: 'generator', genId: 'fractal', params: {} },
          { type: 'generator', genId: 'synth', params: {} },
          preset('Noise Lava'),
          preset('Liquid Rings'),
        ],
        params: { opacity: { value: 0.9, mod: { src: 'bass', amount: 0.3, rate: 1 } } },
      }),
    ];
    // background reacts: initial value lower so bass modulation lifts it
    p.layers[2].params.opacity.value = 0.6;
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
      mapping: { slices: this.mapping.slices.map(sliceToJSON), testPattern: false },
      scenes: this.scenes,
      sceneFade: this.sceneFade,
    };
  }

  static fromJSON(j) {
    const p = new Project();
    if (!j || j.app !== 'resonance') throw new Error('Not a Resonance project');
    p.resolution = j.resolution || p.resolution;
    p.ndi = { ...p.ndi, ...(j.ndi || {}) };
    p.audio = { ...p.audio, ...(j.audio || {}) };
    p.master = makeParams(MASTER_PARAMS, j.master || {});
    p.layers = (j.layers || []).map((l) => new Layer(l));
    if (j.mapping && j.mapping.slices && j.mapping.slices.length) p.mapping.slices = j.mapping.slices.map((s) => makeSlice(s));
    p.scenes = (j.scenes || []).concat(new Array(SCENE_SLOTS).fill(null)).slice(0, SCENE_SLOTS);
    p.sceneFade = j.sceneFade ?? 1.5;
    return p;
  }

  dispose() { this.layers.forEach((l) => l.dispose()); }

  // ---------------------------------------------------------- scenes
  storeScene(i) {
    this.scenes[i] = { layers: this.layersJSON(), master: paramsToJSON(this.master), name: `Scene ${i + 1}` };
  }

  // returns 'fade' | 'cut' | null ; cut requires caller to rebuild layer UI
  recallScene(i, renderer) {
    const sc = this.scenes[i];
    if (!sc) return null;
    const compatible = this.sceneFade > 0 && sc.layers.length === this.layers.length && sc.layers.every((l, k) => sameStructure(l, this.layers[k]));
    if (compatible) {
      const pairs = [];
      sc.layers.forEach((tl, k) => {
        const L = this.layers[k];
        L.visible = tl.visible; L.blend = tl.blend; L.name = tl.name;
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
      collect(this.master, sc.master || {}, pairs);
      this.transition = { t: 0, dur: this.sceneFade, pairs };
      return 'fade';
    }
    for (const l of this.layers) { if (renderer) renderer.releaseLayer(l.uid); l.dispose(); }
    this.layers = sc.layers.map((l) => new Layer(l));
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
