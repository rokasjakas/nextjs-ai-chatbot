// Parameters with audio/LFO modulation and MIDI mapping.
export const MOD_SOURCES = [
  ['none', '—'],
  ['bass', 'Bass'],
  ['mid', 'Mid'],
  ['high', 'High'],
  ['level', 'Level'],
  ['beat', 'Beat'],
  ['energy', 'Energy (slow)'],
  ['tone', 'Tone (bright sound)'],
  ['drop', 'Drop'],
  ['band', 'Custom band (Hz)…'],
  ['sine', 'LFO Sine'],
  ['saw', 'LFO Saw'],
  ['tri', 'LFO Tri'],
  ['square', 'LFO Square'],
  ['random', 'Random (per beat)'],
];
export const LFO_RATES = [0.25, 0.5, 1, 2, 4, 8, 16]; // beats per cycle

let nextId = 1;
export const registry = new Map(); // id -> Param (for MIDI)

export class Param {
  constructor(def, saved) {
    this.id = 'p' + nextId++;
    this.key = def.key;
    this.label = def.label || def.key;
    this.min = def.min ?? 0;
    this.max = def.max ?? 1;
    this.step = def.step ?? (def.int ? 1 : 0.001);
    this.int = !!def.int;
    this.options = def.options || null; // [[value,label],...] => select
    this.default = def.value ?? def.default ?? this.min;
    this.value = this.default;
    this.mod = { src: 'none', amount: 0.5, rate: 1, smooth: 0.15, lo: 40, hi: 90 };
    this.anim = null; // parameter animation (Resolume-style): see animDefaults()
    this.midi = null; // {type:'cc'|'note', ch, num}
    this.kbd = null; // keyboard key code (KEYBOARD MAP)
    this.current = this.value; // value after modulation (for UI meters)
    // integrate: a speed. The shader gets the travelled distance (∑ speed·dt) instead of the value, so moving the
    // slider changes how fast things go without the picture jumping (uTime*speed would jump).
    this.integrate = !!def.integrate;
    this.sec = def.sec || null; // a section title shown above this parameter (long generator panels)
    // motion: a position / angle. It gets a companion "speed" slider that keeps moving / spinning it (wraps around).
    if (def.motion) {
      const turn = /angle|rotat|spin|phase/i.test(def.key + def.label);
      this.spd = new Param({ key: def.key + 'Spd', label: (turn ? '↻ ' : '⇢ ') + this.label + (turn ? ' – spin speed' : ' – move speed'), min: -1, max: 1, value: 0 });
    }
    if (saved) this.load(saved);
    registry.set(this.id, this);
  }
  load(s) {
    if (typeof s === 'number') { this.value = s; return; }
    if (s.value !== undefined) this.value = s.value;
    if (s.mod) this.mod = { ...this.mod, ...s.mod };
    if (s.midi) this.midi = s.midi;
    if (s.kbd) this.kbd = s.kbd;
    if (s.anim) this.anim = { ...animDefaults(), ...s.anim };
    if (s.spd && this.spd) this.spd.load(s.spd);
    // saturation / brightness of a hue-only colour (see linkColors)
    if (s.cs !== undefined) { this._cs = s.cs; this.vSat?.load(s.cs); }
    if (s.cb !== undefined) { this._cb = s.cb; this.vBright?.load(s.cb); }
  }
  toJSON() {
    const o = { value: this.value };
    if (this.mod.src !== 'none') o.mod = this.mod;
    if (this.midi) o.midi = this.midi;
    if (this.kbd) o.kbd = this.kbd;
    if (this.anim && (this.anim.play || !isDefaultAnim(this.anim))) o.anim = { ...this.anim };
    if (this.spd) { const j = this.spd.toJSON(); if (j.value !== 0 || j.mod || j.midi || j.kbd) o.spd = j; }
    for (const [k, q] of [['cs', this.vSat], ['cb', this.vBright]]) if (q) { const j = q.toJSON(); if (j.value !== 1 || j.mod || j.midi || j.kbd) o[k] = j; }
    return o;
  }
  set(v) {
    v = Math.min(this.max, Math.max(this.min, Number(v)));
    if (this.int) v = Math.round(v);
    this.value = v;
  }
  setNormalized(n) { this.set(this.min + n * (this.max - this.min)); }
  get normalized() { return (this.value - this.min) / (this.max - this.min || 1); }
  evaluate(m) {
    const now = performance.now() / 1000;
    const dt = this._t ? Math.min(0.25, Math.max(0, now - this._t)) : 0;
    this._t = now;
    let v = this.value;
    const smoothable = !this.int && !this.options;
    // glide: slider / MIDI moves never jump the picture, they ease in over ~60 ms
    if (smoothable) {
      if (this._b === undefined) this._b = v; else if (dt > 0) this._b += (v - this._b) * (1 - Math.exp(-dt / 0.06));
      v = this._b;
    }
    const src = this.mod.src;
    if (src !== 'none' && !this.options) {
      let s = modSignal(src, m, this.mod.rate, this.mod);
      // smooth the audio / LFO signal: quick rise, then it falls back over "smooth" seconds,
      // so the parameter follows the music evenly instead of flicking between nothing and maximum
      const sm = this.mod.smooth ?? 0.15;
      if (this._s === undefined) this._s = s;
      else if (dt > 0) {
        const tau = s > this._s ? Math.min(sm, 0.025) : sm;
        this._s = tau > 0.001 ? this._s + (s - this._s) * (1 - Math.exp(-dt / tau)) : s;
      }
      s = this._s;
      // amount response is curved: small amounts give fine, gentle movement, 100 % is still the full range
      const a = this.mod.amount;
      v += Math.sign(a) * a * a * (this.max - this.min) * s;
      v = Math.min(this.max, Math.max(this.min, v));
    }
    if (this.int) v = Math.round(v);
    this.current = v;
    if (this.integrate) { this._acc = (this._acc || 0) + v * dt; return this._acc; }
    if (this.spd) {
      const r = this.max - this.min, sp = this.spd.evaluate(m);
      // curved: the middle of the slider gives slow, fine motion; full = half the range per second
      this._ph = ((this._ph || 0) + sp * Math.abs(sp) * r * 0.5 * dt) % r;
      if (this._ph) { v = this.min + ((((v - this.min + this._ph) % r) + r) % r); this.current = v; }
    }
    return v;
  }
  // ---- parameter animation: the value travels between In and Out (normalized range) by itself
  animState() { return (this.anim ??= animDefaults()); }
  _animate(m, dt) {
    const a = this.anim;
    let step;
    if (a.unit === 'beat') {
      const b = m?.beats ?? 0;
      step = this._ab === undefined ? 0 : Math.max(0, Math.min(4, b - this._ab));
      this._ab = b;
    } else step = dt;
    const dur = Math.max(0.01, a.dur);
    let pos = a.pos + (step * a.speed * a.play) / dur;
    if (a.mode === 'loop') pos = ((pos % 1) + 1) % 1;
    else if (a.mode === 'bounce') { if (pos > 1) { pos = 2 - pos; a.play = -1; } else if (pos < 0) { pos = -pos; a.play = 1; } }
    else if (a.mode === 'once') { if (pos >= 1 || pos <= 0) { pos = Math.min(1, Math.max(0, pos)); a.play = 0; } }
    else if (a.mode === 'random') {
      // a new random target every period; it glides there (smooth = how much of the period it takes)
      a._rt = (a._rt ?? 0) + (step * a.speed) / dur;
      if (a._to === undefined || a._rt >= 1) { a._rt %= 1; a._from = a.pos; a._to = Math.random(); }
      const k = Math.min(1, a._rt / Math.max(0.001, a.smooth));
      pos = a._from + (a._to - a._from) * k * k * (3 - 2 * k);
    }
    a.pos = Math.min(1, Math.max(0, pos));
    this.setAnimPos(a.pos);
  }
  setAnimPos(pos) {
    const a = this.animState();
    a.pos = pos;
    const n = a.in + (a.out - a.in) * pos;
    if (this.options) { const i = Math.round(n * (this.options.length - 1)); this.set(+this.options[Math.max(0, Math.min(this.options.length - 1, i))][0]); }
    else this.setNormalized(n);
  }
  dispose() { registry.delete(this.id); this.spd?.dispose(); this.vSat?.dispose(); this.vBright?.dispose(); }
}

// called once per frame by the app: every playing parameter animation moves (whether or not it is on screen)
export function animateAll(dt, beats) {
  const m = { beats };
  for (const p of registry.values()) if (p.anim?.play) p._animate(m, dt);
}
export function animDefaults() { return { play: 0, mode: 'bounce', unit: 'sec', in: 0, out: 1, pos: 0, dur: 4, speed: 1, smooth: 0.5 }; }
function isDefaultAnim(a) { const d = animDefaults(); return ['mode', 'unit', 'in', 'out', 'dur', 'speed', 'smooth'].every((k) => a[k] === d[k]); }

function frac(x) { return x - Math.floor(x); }
export function modSignal(src, m, rate = 1, mod = null) {
  switch (src) {
    case 'bass': return m.bass;
    case 'mid': return m.mid;
    case 'high': return m.high;
    case 'level': return m.level;
    case 'beat': return m.beat;
    case 'energy': return m.energy || 0;
    case 'tone': return m.tone || 0;
    case 'drop': return m.drop || 0;
    case 'band': return m.band && mod ? m.band(mod.lo ?? 40, mod.hi ?? 90) : 0;
    case 'sine': return 0.5 + 0.5 * Math.sin((m.beats / rate) * Math.PI * 2);
    case 'saw': return frac(m.beats / rate);
    case 'tri': { const p = frac(m.beats / rate); return p < 0.5 ? p * 2 : 2 - p * 2; }
    case 'square': return frac(m.beats / rate) < 0.5 ? 1 : 0;
    case 'random': return m.random;
    default: return 0;
  }
}

// Build a param set from defs, optionally restoring saved values
// virtualColor: a generator. A hue without saturation / brightness partners gets its own (applied to the whole
// generator picture), so the colour picker works everywhere: white, greys, dark colours.
export function makeParams(defs, saved = {}, opts = {}) {
  const out = {};
  for (const d of defs) out[d.key] = new Param(d, saved[d.key]);
  linkColors(out, opts.virtualColor);
  return out;
}
// A hue parameter becomes a colour control in the UI (swatch, picker, HSB / RGB, palette). Its saturation and
// brightness partners (same prefix: hue -> sat / bright, midHue -> midSat ...) are shown inside it.
export function isHueParam(p) {
  return !p.options && p.min === 0 && p.max === 1 && /hue/i.test(p.key + ' ' + p.label) && !/shift|drift|by |chance|speed/i.test(p.label);
}
export function linkColors(params, virtualColor = false) {
  for (const k in params) {
    const p = params[k];
    if (!isHueParam(p)) continue;
    const part = (w) => { const key = /hue/.test(k) ? k.replace('hue', w) : k.replace('Hue', w[0].toUpperCase() + w.slice(1)); const q = key !== k && params[key]; return q && !q.options && q.min === 0 && q.max <= 1.5 && !q.colorOf ? q : null; };
    let sat = part('sat'), bright = part('bright');
    if (virtualColor && !sat) { sat = p.vSat = new Param({ key: k + '_cs', label: 'Saturation', min: 0, max: 1, value: 1 }, p._cs); }
    if (virtualColor && !bright) { bright = p.vBright = new Param({ key: k + '_cb', label: 'Brightness', min: 0, max: 1, value: 1 }, p._cb); }
    p.color = { sat, bright };
    if (sat) sat.colorOf = p;
    if (bright) bright.colorOf = p;
  }
}
export function paramsToJSON(params) {
  const o = {};
  for (const k in params) o[k] = params[k].toJSON();
  return o;
}
export function disposeParams(params) {
  for (const k in params) params[k].dispose();
}
