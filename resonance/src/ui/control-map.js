// MIDI MAP / KEYBOARD MAP: every slider, fader, bump button, scene, layer and node can be tied to a
// MIDI control (CC / note) or a computer key. Turn a map mode on in the top bar, click a control
// (it starts blinking), then move a MIDI control or press a key. Backspace/Delete clears it, Esc stops.
import { registry } from '../engine/params.js';
import { SCENE_SLOTS } from '../engine/project.js';

export function keyName(code) {
  if (!code) return '';
  return code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'Num').replace(/^Arrow/, '')
    .replace('Space', 'Spc').replace('Comma', ',').replace('Period', '.').replace('Slash', '/').replace('Semicolon', ';')
    .replace('Quote', "'").replace('BracketLeft', '[').replace('BracketRight', ']').replace('Backquote', '`').replace('Minus', '-').replace('Equal', '=')
    .replace('Backslash', '\\').replace(/^(Shift|Control|Alt)(Left|Right)$/, '$1');
}
export const midiName = (m) => (m ? (m.type === 'cc' ? 'CC' : 'N') + m.num + (m.ch ? '/' + (m.ch + 1) : '') : '');
const same = (a, b) => a && b && a.type === b.type && a.ch === b.ch && a.num === b.num;

export class ControlMap {
  constructor(app) {
    this.app = app;
    this.mode = null; // null | 'midi' | 'key'
    this.learn = null; // target waiting for a control
    this.once = false; // right-click learn outside of map mode
    this.els = new WeakMap(); // element -> target
    this.cache = new WeakMap(); // holder -> {kind: target}
    this.held = new Map(); // key code -> targets pressed
    this.heldMidi = new Map(); // MIDI note / CC button -> targets pressed

    document.addEventListener('pointerdown', (e) => this.capture(e), true);
    for (const ev of ['click', 'dblclick', 'pointerup', 'contextmenu']) document.addEventListener(ev, (e) => { if (this.mode && e.target.closest?.('.mappable')) { e.preventDefault(); e.stopPropagation(); } }, true);
    window.addEventListener('blur', () => this.releaseAll());
    app.midi.onMessage = (kind, ch, num, v) => this.onMidi(kind, ch, num, v);
  }

  // ------------------------------------------------------------ targets
  t(holder, kind, make) {
    let o = this.cache.get(holder);
    if (!o) { o = {}; this.cache.set(holder, o); }
    return o[kind] || (o[kind] = { h: holder, ...make() });
  }
  param(p) {
    return this.t(p, 'param', () => ({
      label: p.label, mk: 'midi', kk: 'kbd', fader: true,
      cc: (v) => p.setNormalized(v),
      down: () => p.setNormalized(p.normalized > 0.5 ? 0 : 1), // key / pad toggles min <-> max
    }));
  }
  bump(ch) {
    return this.t(ch, 'bump', () => ({
      get label() { return 'Bump ' + ch.name; }, mk: 'bumpMidi', kk: 'bumpKey',
      down: () => { ch.bumpHeld = true; }, up: () => { ch.bumpHeld = false; },
    }));
  }
  // effect knob i: the physical control stays, the parameter it moves follows the selected group / page
  knob(i) {
    const app = this.app;
    const holder = app.project.knobs.ctl[i];
    return this.t(holder, 'knob', () => ({
      label: 'Knob ' + (i + 1), mk: 'midi', kk: 'kbd',
      cc: (v) => { const t = app.project.knobTarget(app.project.knobSlot(i)); if (t) t.p.setNormalized(v); },
      down: () => { const t = app.project.knobTarget(app.project.knobSlot(i)); if (t) t.p.setNormalized(t.p.normalized > 0.5 ? 0 : 1); },
    }));
  }
  node(D, ch) {
    return this.t(ch, 'sel', () => ({ global: true, get label() { return 'Select node ' + ch.name; }, mk: 'selMidi', kk: 'selKey', down: () => this.app.selectNode(D, ch) }));
  }
  deck(D) {
    return this.t(D, 'sel', () => ({ global: true, get label() { return 'Select layer ' + D.name; }, mk: 'selMidi', kk: 'selKey', down: () => this.app.selectDeck(D) }));
  }
  // the pad of a mapping slice: held = the slice plays in Slice Chase / Slice Bump
  pad(s) {
    const app = this.app, held = (app.padHeld ||= new Set());
    return this.t(s.pad, 'pad', () => ({ global: true, get label() { return 'Slice ' + s.name; }, mk: 'midi', kk: 'kbd', down: () => { held.add(s.id); }, up: () => { held.delete(s.id); } }));
  }
  // take a layer live (sequence mode)
  go(D) {
    return this.t(D, 'go', () => ({ global: true, get label() { return 'GO: ' + D.name; }, mk: 'goMidi', kk: 'goKey', down: () => this.app.seqGo(D.tid) }));
  }
  action(id, label, fn) {
    const c = this.app.project.controls;
    const holder = c[id] || (c[id] = {});
    return this.t(holder, 'act', () => ({ label, mk: 'midi', kk: 'kbd', down: fn }));
  }

  *all() {
    for (const p of registry.values()) yield this.param(p);
    const app = this.app;
    for (const D of app.project.layers) {
      yield this.deck(D); yield this.go(D);
      for (const ch of D.channels) {
        yield this.bump(ch); yield this.node(D, ch);
        if (ch.patch) for (const F of ch.patch.faders) yield this.bump(F); // patch fader bumps
      }
    }
    for (let i = 0; i < SCENE_SLOTS; i++) yield this.action('scene' + i, 'Scene ' + (i + 1), () => app.recallScene(i));
    for (let i = 0; i < 16; i++) yield this.knob(i);
    for (let i = 0; i < 4; i++) { yield this.action('knobGroup' + i, 'Knobs: ' + ['Layer Effects 1', 'Layer Effects 2', 'Global Effects 1', 'Global Effects 2'][i], () => { app.project.knobs.group = i; app.renderKnobs(); }); yield this.action('knobPage' + i, 'Knobs: page ' + (i + 1), () => { const k = app.project.knobs; k.pages[k.group] = i; app.renderKnobs(); }); }
    for (const sc of app.project.mapping.screens) for (const s of sc.slices) yield this.pad(s);
    for (const [k, l] of [['comp', 'COMPOSITION'], ['input', 'INPUT'], ['output', 'OUTPUT']]) yield this.action('mon_' + k, 'Monitor: ' + l, () => app.setMonitor(k));
    yield this.action('seqNext', 'Next layer', () => app.seqNext());
    yield this.action('pvLive', 'Take preview LIVE', () => app.pvGo());
    yield this.action('pvPrev', 'Edit in PREVIEW', () => app.pvEnter());
    for (let i = 0; i < 8; i++) yield this.action('pvp' + i, 'Preview preset ' + (i + 1), () => app.pvLoad(i));
    yield this.action('tap', 'Tap tempo', () => app.audio.tap());
    yield this.action('resync', 'Resync', () => app.audio.resync());
  }

  // ------------------------------------------------------------ UI binding
  bind(el, t) {
    el.classList.add('mappable');
    this.els.set(el, t);
    this.badge(el, t);
    return el;
  }
  badge(el, t) {
    const parts = [midiName(t.h[t.mk]), keyName(t.h[t.kk])].filter(Boolean);
    if (parts.length) el.dataset.map = parts.join(' · '); else delete el.dataset.map;
    el.classList.toggle('learning', this.learn === t);
  }
  refresh() {
    for (const el of document.querySelectorAll('.mappable')) { const t = this.els.get(el); if (t) this.badge(el, t); }
  }

  setMode(mode) {
    this.mode = this.mode === mode ? null : mode;
    this.learn = null; this.once = false;
    document.body.classList.toggle('map-midi', this.mode === 'midi');
    document.body.classList.toggle('map-key', this.mode === 'key');
    document.getElementById('btn-midimap').classList.toggle('on', this.mode === 'midi');
    document.getElementById('btn-keymap').classList.toggle('on', this.mode === 'key');
    this.refresh();
    if (this.mode === 'midi') this.app.toast('MIDI MAP: click a slider / fader / button, then move a knob or hit a pad. Delete = clear · Esc = done', 6000);
    if (this.mode === 'key') this.app.toast('KEYBOARD MAP: click a slider / fader / button, then press a key. Delete = clear · Esc = done', 6000);
  }

  capture(e) {
    if (!this.mode) return;
    const el = e.target.closest?.('.mappable');
    if (!el) return;
    e.preventDefault(); e.stopPropagation();
    this.learn = this.els.get(el) || null;
    this.refresh();
  }

  // right-click on a slider: learn just this one (MIDI or key, whichever comes first)
  learnOnce(t) {
    this.learn = t; this.once = true;
    this.refresh();
    this.app.toast(`Learn "${t.label}": move a MIDI control or press a key (Esc cancels)`);
  }
  clear(t) { t.h[t.mk] = null; t.h[t.kk] = null; this.refresh(); }

  // ---- every layer has its own mappings: the layer (tid) a control belongs to, null = works from anywhere
  // (master, global effects, knobs, scenes, select / GO buttons)
  scope(t) {
    if (t.global) return null;
    const x = t.h, P = this.app.project;
    const inP = (o) => { for (const k in o) { const p = o[k]; if (p === x || p.spd === x || p.vSat === x || p.vBright === x) return true; } return false; };
    const inL = (D) => inP(D.params) || D.effects.some((e) => inP(e.params)) || D.channels.some((c) => c === x || inP(c.params) || inP(c.sourceParams) || c.effects.some((e) => inP(e.params))
      || (c.patch && (c.patch.faders.some((F) => F === x || F.param === x) || [...c.patch.nodes.values()].some((n) => inP(n.params)))));
    for (const L of P.pvLive ? [P.layers, P.pvLive.layers] : [P.layers]) for (const D of L) if (inL(D)) return D.tid;
    return null;
  }
  // of the controls mapped to one key / MIDI control: the global ones and those of the open layer. When the open
  // layer does not use it, the live layer gets it (layers stacked without SEQUENCE: all of them)
  pick(list) {
    if (!list.length) return list;
    const P = this.app.project, sc = list.map((t) => this.scope(t)), has = (tid) => sc.includes(tid);
    const open = this.app.deck?.tid, live = (P.layers.find((d) => d.tid === P.seqLive) || P.layers[0])?.tid;
    const use = has(open) ? open : P.seqOn ? live : undefined;
    return list.filter((_, i) => sc[i] === null || use === undefined || sc[i] === use);
  }

  assign(field, value) {
    const t = this.learn, mine = this.scope(t);
    for (const o of this.all()) {
      if (o === t) continue;
      if (field === 'midi' ? same(o.h[o.mk], value) : o.h[o.kk] === value) {
        if (mine !== null) { const s = this.scope(o); if (s !== null && s !== mine) continue; }   // another layer may use the same control
        if (field === 'midi') o.h[o.mk] = null; else o.h[o.kk] = null;
      }
    }
    if (field === 'midi') t.h[t.mk] = value; else t.h[t.kk] = value;
    this.app.toast(`${t.label} → ${field === 'midi' ? midiName(value) : 'key ' + keyName(value)}`);
    this.learn = null;
    if (this.once) this.once = false;
    this.refresh();
  }

  // ------------------------------------------------------------ input
  onMidi(kind, ch, num, v) {
    if (this.learn && (this.mode === 'midi' || this.once) && kind !== 'noteoff') {
      this.assign('midi', { type: kind, ch, num });
      return;
    }
    // a pad / button that is let go releases what it pressed, even if another layer was opened meanwhile
    const id = ch + ':' + num;
    const release = (key) => { const l = this.heldMidi.get(key); if (l) { this.heldMidi.delete(key); for (const t of l) t.up?.(); } };
    if (kind === 'noteoff') { release('n' + id); return; }
    const list = [];
    for (const t of this.all()) { const m = t.h[t.mk]; if (m && m.type === kind && m.ch === ch && m.num === num) list.push(t); }
    const use = this.pick(list);
    if (kind === 'note') { release('n' + id); if (use.length) { this.heldMidi.set('n' + id, use); for (const t of use) t.down(); } return; }
    for (const t of use) if (t.cc) t.cc(v);
    if (v < 0.5) release('c' + id);
    else if (!this.heldMidi.has('c' + id)) { const b = use.filter((t) => !t.cc); if (b.length) { this.heldMidi.set('c' + id, b); for (const t of b) t.down(); } }
  }

  // returns true when the key was used (so the default shortcut is skipped)
  onKey(e, isDown) {
    if (this.learn && (this.mode === 'key' || this.once) && isDown) {
      e.preventDefault();
      if (e.code === 'Escape') { this.learn = null; this.once = false; this.refresh(); return true; }
      if (e.code === 'Backspace' || e.code === 'Delete') { const t = this.learn; this.learn = null; this.once = false; this.clear(t); this.app.toast('Mapping cleared: ' + t.label); return true; }
      this.assign('key', e.code);
      return true;
    }
    if (isDown && this.mode && e.code === 'Escape') { this.setMode(this.mode); return true; }
    if (isDown) {
      if (e.repeat) return this.held.has(e.code);
      const all = [];
      for (const t of this.all()) if (t.h[t.kk] === e.code) all.push(t);
      const list = this.pick(all);
      if (!list.length) return false;
      this.held.set(e.code, list);
      for (const t of list) t.down();
      return true;
    }
    const list = this.held.get(e.code);
    if (!list) return false;
    this.held.delete(e.code);
    for (const t of list) t.up?.();
    return true;
  }
  releaseAll() { for (const list of this.held.values()) for (const t of list) t.up?.(); this.held.clear(); }
}
