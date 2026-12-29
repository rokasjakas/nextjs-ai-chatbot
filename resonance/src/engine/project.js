import { newTimecode, timecodeJSON } from './timecode.js';
// Project state: layers, master, mapping, scenes. Serialization + scene recall with crossfade.
import { Deck, Effect, clipLabel } from './layers.js';
import { EFFECT_MAP } from './effects.js';
import { makeParams, paramsToJSON } from './params.js';
import { Mapping } from './mapping.js';
import { PATCH_PRESETS } from './nodes.js';

const preset = (name) => ({ type: 'patch', name, params: {}, patch: JSON.parse(JSON.stringify(PATCH_PRESETS[name])) });

const MASTER_PARAMS = [
  { key: 'fade', label: 'Master fade', min: 0, max: 1, value: 1 },
  { key: 'brightness', label: 'Brightness', min: 0, max: 2, value: 1 },
  { key: 'speed', label: 'Global speed', min: 0, max: 4, value: 1 },
];

export const SCENE_SLOTS = 8;
export const PV_PRESETS = 8;

// ------------------------------------------------------------------ effect knobs
// 16 knobs between the node faders and the bump buttons. 4 groups (2 for layer effects, 2 for global effects),
// each with 4 pages of 16 slots. A slot points at one parameter of one effect: { fx: effect id, k: param key }.
export const KNOB_COUNT = 16, KNOB_PAGES = 4;
export const KNOB_GROUPS = [
  { name: 'Layer Effects 1', kind: 'layer' }, { name: 'Layer Effects 2', kind: 'layer' },
  { name: 'Global Effects 1', kind: 'global' }, { name: 'Global Effects 2', kind: 'global' },
];
export function newKnobs() {
  return {
    group: 0, pages: [0, 0, 0, 0],
    slots: KNOB_GROUPS.map(() => Array.from({ length: KNOB_PAGES }, () => new Array(KNOB_COUNT).fill(null))),
    ctl: Array.from({ length: KNOB_COUNT }, () => ({})), // MIDI / key mapping of the physical knob (follows the page)
  };
}
export function loadKnobs(j) {
  const k = newKnobs();
  if (!j) return k;
  k.group = Math.min(KNOB_GROUPS.length - 1, Math.max(0, j.group | 0));
  if (Array.isArray(j.pages)) j.pages.forEach((v, i) => { if (i < KNOB_GROUPS.length) k.pages[i] = Math.min(KNOB_PAGES - 1, Math.max(0, v | 0)); });
  if (Array.isArray(j.slots)) j.slots.forEach((g, gi) => g?.forEach?.((pg, pi) => pg?.forEach?.((s, si) => {
    if (gi < KNOB_GROUPS.length && pi < KNOB_PAGES && si < KNOB_COUNT && s && s.fx && s.k) k.slots[gi][pi][si] = { fx: s.fx, k: s.k };
  })));
  if (Array.isArray(j.ctl)) j.ctl.forEach((c, i) => { if (i < KNOB_COUNT && c) k.ctl[i] = { midi: c.midi || null, kbd: c.kbd || null }; });
  return k;
}

export class Project {
  constructor() {
    this.layers = []; // Decks (top-level layers), [0] = top
    this.masterEffects = []; // global effects on the whole composition
    this.master = makeParams(MASTER_PARAMS);
    this.mapping = new Mapping();
    this.scenes = new Array(SCENE_SLOTS).fill(null);
    this.sceneFade = 1.5;
    // preview / live: while editing in preview, pvLive holds the set that is on the output and layers /
    // masterEffects are the copy being edited; pvMix (0..1) is the transition of the copy onto the output
    // sequence mode: only the live layer plays (seqLive = its tid); NEXT fades to another layer
    // (seqFrom = the one going out, seqMix 0..1); every other layer is stopped and holds nothing on the GPU
    this.seqOn = true;
    this.seqLive = null;
    this.seqFrom = null;
    this.seqMix = 0;
    this.pvLive = null;
    this.pvMix = 0;
    this.pvFade = 2;
    this.pvPresets = new Array(PV_PRESETS).fill(null);
    this.pvWork = null; // preview work found in a saved show (the app opens it in preview again)
    this.resolution = { w: 1920, h: 1080 };
    this.adapt = null;   // a show made for another shape: { mode: 'whole' | 'stretch', w, h (made for) }; null = the layers are drawn in the shape of the composition
    this.ndi = { name: 'Resonance', w: 1920, h: 1080, fps: 30 };
    this.audio = { gain: 1, smoothing: 0.6, agc: true, sens: { bass: 1, mid: 1, high: 1 }, iso: { bass: 0, mid: 0, high: 0 }, ranges: { bass: [20, 150], mid: [150, 2000], high: [2000, 12000] } };
    this.controls = {}; // MIDI / keyboard mappings of buttons (scenes, tap...): id -> {midi, kbd}
    this.transition = null;
    this.knobs = newKnobs();
    this.timecode = newTimecode();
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
  // the layers + global effects being worked on, as saved data (preview presets, copies)
  setJSON(layers = this.layers, mfx = this.masterEffects) { return { layers: layers.map((l) => l.toJSON()), masterEffects: mfx.map((e) => e.toJSON()) }; }

  // size of the chosen screen in pixels (null = the composition size)
  get outputRes() { return this.mapping.screen.res; }
  set outputRes(v) { this.mapping.screen.res = v; }
  get outRes() { return this.outputRes || this.resolution; }

  toJSON() {
    return {
      app: 'resonance',
      format: 1,
      resolution: this.resolution,
      adapt: this.adapt || undefined,
      outputRes: this.mapping.screens[0].res || undefined,
      ndi: this.ndi,
      audio: this.audio,
      master: paramsToJSON(this.master),
      // the show is what is live; unfinished preview work is kept beside it
      layers: (this.pvLive ? this.pvLive.layers : this.layers).map((l) => l.toJSON()),
      masterEffects: (this.pvLive ? this.pvLive.masterEffects : this.masterEffects).map((e) => e.toJSON()),
      pvWork: this.pvLive ? this.setJSON() : undefined,
      pvPresets: this.pvPresets,
      seqOn: this.seqOn,
      seqLive: this.seqLive || undefined,
      pvFade: this.pvFade,
      mapping: this.mapping.toJSON(),
      scenes: this.scenes,
      sceneFade: this.sceneFade,
      controls: this.controls,
      knobs: this.knobs,
      timecode: timecodeJSON(this.timecode),
    };
  }

  static fromJSON(j) {
    const p = new Project();
    if (!j || j.app !== 'resonance') throw new Error('Not a Resonance project');
    p.resolution = j.resolution || p.resolution;
    p.adapt = ['whole', 'stretch'].includes(j.adapt?.mode) && j.adapt.w > 0 && j.adapt.h > 0 ? { mode: j.adapt.mode, w: j.adapt.w, h: j.adapt.h } : null;
    p.mapping = new Mapping(j.mapping || {}, j.outputRes);
    p.mapping.effects = (j.mapping?.effects || []).filter((e) => EFFECT_MAP[e.fxId]).map((e) => new Effect(e.fxId, e));
    p.ndi = { ...p.ndi, ...(j.ndi || {}) };
    p.audio = { ...p.audio, ...(j.audio || {}) };
    p.audio.ranges = { ...new Project().audio.ranges, ...(p.audio.ranges || {}) };
    p.master = makeParams(MASTER_PARAMS, j.master || {});
    p.layers = (j.layers || []).map((l) => new Deck(l));
    p.masterEffects = (j.masterEffects || []).filter((e) => EFFECT_MAP[e.fxId]).map((e) => new Effect(e.fxId, e));
    p.scenes = (j.scenes || []).concat(new Array(SCENE_SLOTS).fill(null)).slice(0, SCENE_SLOTS);
    p.sceneFade = j.sceneFade ?? 1.5;
    p.pvPresets = (j.pvPresets || []).concat(new Array(PV_PRESETS).fill(null)).slice(0, PV_PRESETS);
    p.pvFade = j.pvFade ?? 2;
    p.pvWork = j.pvWork || null;
    p.seqOn = j.seqOn ?? false; // shows from before sequence mode keep all layers stacked
    p.seqLive = j.seqLive || null;
    p.controls = j.controls || {};
    p.knobs = loadKnobs(j.knobs);
    p.timecode = newTimecode(j.timecode || {});
    return p;
  }

  dispose() {
    this.layers.forEach((l) => l.dispose()); this.masterEffects.forEach((e) => e.dispose()); this.mapping.effects.forEach((e) => e.dispose());
    if (this.pvLive) { this.pvLive.layers.forEach((l) => l.dispose()); this.pvLive.masterEffects.forEach((e) => e.dispose()); this.pvLive = null; }
  }

  // every effect the knobs can reach: layer effects + node effects (kind 'layer') or global effects ('global')
  // (layer effects: only those of the layer that is open, every layer has its own knobs)
  *knobFx(kind, D = this.focusDeck) {
    if (kind === 'global') { for (const fx of this.masterEffects) yield { fx, where: 'Global' }; for (const fx of this.mapping.effects) yield { fx, where: 'Slices' }; return; }
    if (D) {
      for (const fx of D.effects) yield { fx, where: D.name };
      for (const ch of D.channels) for (const fx of ch.effects) yield { fx, where: D.name + ' › ' + ch.name };
    }
  }
  // the other things a knob can move, in the shape of an effect: { fx: { id, params, def: { name } }, where }. The id says what it is:
  // M: master, L:<layer> its transform, N:<node> its transform, S:<node> its generator / video, F:<node> the patch faders, P:<node>:<n> a patch node
  *knobParts(kind, D = this.focusDeck) {
    const part = (id, name, params, where) => ({ fx: { id, params, enabled: true, def: { name } }, where });
    if (kind === 'global') { yield part('M:', 'Master', this.master, 'Global'); return; }
    if (!D) return;
    yield part('L:' + D.tid, 'Layer', D.params, D.name);
    for (const ch of D.channels) {
      const w = D.name + ' › ' + ch.name;
      if (ch.sourceParams) yield part('S:' + ch.tid, clipLabel(ch.clip) || 'Source', ch.sourceParams, w);
      yield part('N:' + ch.tid, 'Node', ch.params, w);
      if (ch.patch) {
        yield part('F:' + ch.tid, 'Faders', Object.fromEntries(ch.patch.faders.map((F, i) => [i, F.param])), w);
        for (const n of ch.patch.nodes.values()) yield part(`P:${ch.tid}:${n.id}`, n.label, n.params, w);
      }
    }
  }
  *knobEffects(kind, D = this.focusDeck) { yield* this.knobParts(kind, D); yield* this.knobFx(kind, D); }
  // the parameter a knob slot points at (null when its effect was removed): the open layer first, then global, then the other layers
  knobTarget(slot) {
    if (!slot) return null;
    const part = slot.fx.includes(':'), look = (kind, D) => {
      for (const e of part ? this.knobParts(kind, D) : this.knobFx(kind, D)) if (e.fx.id === slot.fx) { const [k, sub] = slot.k.split('>'); let p = e.fx.params[k]; if (p && sub) p = p[sub]; return p ? { p, fx: e.fx, where: e.where } : null; }  // 'rotate>spd' = its speed slider
      return undefined;
    };
    const D = this.focusDeck; let t = look('layer', D); if (t === undefined) t = look('global');
    if (t === undefined) for (const o of this.layers) if (o !== D && (t = look('layer', o)) !== undefined) break;
    return t || null;
  }
  // the knob slot for a parameter (null: a knob cannot move it)
  knobRef(p) {
    const look = (kind, D) => { for (const { fx } of this.knobEffects(kind, D)) for (const k in fx.params) { const q = fx.params[k]; if (q === p) return { fx: fx.id, k }; for (const s of ['spd', 'vSat', 'vBright']) if (q[s] === p) return { fx: fx.id, k: k + '>' + s }; } return null; };
    const D = this.focusDeck; let r = look('layer', D) || look('global'); for (const o of this.layers) if (!r && o !== D) r = look('layer', o);
    return r;
  }
  get focusDeck() { return this.layers.find((d) => d.uid === this.focusUid) || this.layers[0] || null; }
  // Layer Effects groups are kept in the layer itself (Deck.knobs), Global Effects groups in the show. Shows from
  // before that have all of them in the show: a layer without its own set uses the ones that point at its effects.
  knobSlot(i, g = this.knobs.group, pg = this.knobs.pages[g], D = this.focusDeck) {
    const old = this.knobs.slots[g][pg][i];
    if (KNOB_GROUPS[g].kind === 'global') return old;
    if (!D) return null;
    if (D.knobs) return D.knobs[g]?.[pg]?.[i] || null;
    if (old) for (const e of this.knobFx('layer', D)) if (e.fx.id === old.fx) return old;
    return null;
  }
  setKnobSlot(i, v) {
    const K = this.knobs, g = K.group, pg = K.pages[g], D = this.focusDeck;
    if (KNOB_GROUPS[g].kind === 'global') { K.slots[g][pg][i] = v; return; }
    if (!D) return;
    if (!D.knobs) D.knobs = [0, 1].map((gi) => Array.from({ length: KNOB_PAGES }, (_, p) => Array.from({ length: KNOB_COUNT }, (_, k) => this.knobSlot(k, gi, p, D))));
    D.knobs[g][pg][i] = v;
  }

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
