// Parameters with audio/LFO modulation and MIDI mapping.
// what the live listener (listen.js) takes out of the music: usable everywhere a sound can be chosen
export const SOUND_PARTS = [
  ['kick', 'Kick (drum hits)'], ['snare', 'Snare / Clap'], ['hat', 'Hi-hat'], ['ohat', 'Open hat / Cymbal'], ['perc', 'Percussion / Toms'],
  ['any', 'Any drum hit'], ['drums', 'All drums (level)'],
  ['bassline', 'Bass line'], ['bassn', 'Bass note hit'], ['bassnote', 'Bass note: low – high'],
  ['melody', 'Melody / Synth'], ['meln', 'Synth note hit'], ['leadnote', 'Melody note: low – high (approximate)'], ['notecol', 'Note C – B, for colours (approximate)'],
  ['vocal', 'Vocals'], ['fx', 'Noise / Effects'], ['build', 'Build-up (riser)'], ['width', 'Stereo width'],
];
export const MOD_SOURCES = [
  ['none', '—'],
  ['band', 'Graphic: pick on the spectrum…'],
  ['bass', 'Bass'],
  ['mid', 'Mid'],
  ['high', 'High'],
  ['level', 'Level'],
  ['beat', 'Beat'],
  ['energy', 'Energy (slow)'],
  ['tone', 'Tone (bright sound)'],
  ['drop', 'Drop'],
  ...SOUND_PARTS.map(([k, l]) => ['p_' + k, l]),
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
    this.push = !!def.push; // a hold button (bump): max while held, min when released
    this.sec = def.sec || null; // a section title shown above this parameter (long generator panels)
    this.secFold = !!def.secFold; this.look = !!def.look; // look params: a folded section, kept off node cards
    this.shared = !!def.shared;         // a saturation used by several colours: stays a slider of its own
    this.localColor = !!def.localColor; // a colour of one element only: no whole-output saturation / brightness partners
    this.models = def.models || null; // only for these 3D models (the generator's "model" parameter): hidden otherwise
    // motion: a position / angle. It gets a companion "speed" slider that keeps moving / spinning it (wraps around).
    if (def.motion) {
      const turn = /angle|rotat|spin|phase/i.test(def.key + def.label);
      this.spd = new Param({ key: def.key + 'Spd', label: (turn ? '↻ ' : '⇢ ') + this.label + (turn ? ' – spin speed' : ' – move speed'), min: -1, max: 1, value: 0 });
      this.spd.snap0 = true;
    }
    if (saved) this.load(saved);
    registry.set(this.id, this);
  }
  load(s) {
    if (typeof s === 'number') { this.value = s; return; }
    if (s.value !== undefined) this.value = s.value;
    if (s.mod) this.mod = { ...this.mod, ...s.mod };
    if (s.band) this.band = { ...s.band };   // a "Graphic" choice of a reacts-to list: its spectrum range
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
    if (this.band) o.band = { ...this.band };
    if (this.midi) o.midi = this.midi;
    if (this.kbd) o.kbd = this.kbd;
    if (this.anim && (this.anim.play || !isDefaultAnim(this.anim))) o.anim = { ...this.anim };
    if (this.spd) { const j = this.spd.toJSON(); if (j.value !== 0 || j.mod || j.midi || j.kbd) o.spd = j; }
    for (const [k, q] of [['cs', this.vSat], ['cb', this.vBright]]) if (q) { const j = q.toJSON(); if (j.value !== 1 || j.mod || j.midi || j.kbd) o[k] = j; }
    return o;
  }
  set(v) {
    v = Math.min(this.options ? Math.max(this.max, this.options.length - 1) : this.max, Math.max(this.min, Number(v)));
    if (this.int) v = Math.round(v);
    // speed sliders: near the middle = exactly stopped (a hand can't hit 0.000, and a tiny speed slowly drifts)
    if (this.snap0 && Math.abs(v) < 0.04 * (this.max - this.min) / 2) v = 0;
    this.value = v;
  }
  setNormalized(n) { this.set(this.min + n * (this.max - this.min)); }
  get normalized() { return (this.value - this.min) / (this.max - this.min || 1); }
  // "Show where" of a colour: its brightness blinks for a moment, so its details give themselves away
  evaluate(m) {
    const v = this._eval(m);
    if (!this._blink) return v;
    const t = performance.now() - this._blink; if (t > 3200) { this._blink = 0; return v; }
    return t % 400 < 200 ? this.min : Math.max(v, this.min + (this.max - this.min) * 0.8);
  }
  _eval(m) {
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
      const r = this.max - this.min;
      let sp = this.spd.evaluate(m);
      if (Math.abs(sp) < 0.04) sp = 0;
      // curved: the middle of the slider gives slow, fine motion; full = half the range per second
      this._ph = ((this._ph || 0) + sp * Math.abs(sp) * r * 0.5 * dt) % r;
      // stopped: glide back to where it started (the shortest way round), so turning / moving always returns
      if (sp === 0 && this._ph) {
        let ph = ((this._ph % r) + r) % r; if (ph > r / 2) ph -= r;
        ph *= Math.exp(-dt / 0.25);
        this._ph = Math.abs(ph) < r * 1e-4 ? 0 : ph;
      }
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
      // Interval = time between new values (part of the duration), Distance = how far one jump may go (0 = anywhere)
      a._rt = (a._rt ?? 0) + (step * a.speed) / (dur * Math.max(0.01, a.interval ?? 0.25));
      if (a._to === undefined || a._rt >= 1) {
        a._rt %= 1; a._from = a.pos;
        const d = a.dist ?? 0;
        a._to = d > 0 ? Math.min(1, Math.max(0, a.pos + (Math.random() * 2 - 1) * d)) : Math.random();
      }
      const k = Math.min(1, a._rt / Math.max(0.001, a.smooth));
      pos = a._from + (a._to - a._from) * k * k * (3 - 2 * k);
    }
    a.pos = Math.min(1, Math.max(0, pos));
    this.setAnimPos(a.pos);
  }
  setAnimPos(pos) {
    const a = this.animState();
    a.pos = pos;
    const f = (x) => a.in + (a.out - a.in) * (a.env ? envValue(a.env, x) : x);
    let n = f(pos);
    // Loop: no jump from Out back to In. A full-circle value (hue, angle over the whole range) just keeps going
    // round; anything else travels In -> Out and then glides back to In in the last part of the cycle.
    if (a.mode === 'loop') {
      const cyclic = /hue|angle|rotat|phase|spin/i.test(this.key + ' ' + this.label) && Math.abs(a.out - a.in) >= 0.999 && !a.env;
      const jump = Math.abs(f(1) - f(0));
      if (!cyclic && jump > 0.01) {
        const R = 0.25;
        if (pos > 1 - R) { const k = (pos - (1 - R)) / R, e = k * k * (3 - 2 * k); n = f(1) + (f(0) - f(1)) * e; }
        else n = f(pos / (1 - R));
      }
    }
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
// the parameters to show: those that belong to the chosen 3D model (when the generator has a model choice)
export function shownParam(p, params) {
  if (!p.models || !params.model) return true;
  return p.models.includes(Math.round(params.model.value));
}

export function animDefaults() { return { play: 0, mode: 'bounce', unit: 'sec', in: 0, out: 1, pos: 0, dur: 4, speed: 1, smooth: 0.5, interval: 0.25, dist: 0 }; }
function isDefaultAnim(a) { const d = animDefaults(); return !a.env && ['mode', 'unit', 'in', 'out', 'dur', 'speed', 'smooth', 'interval', 'dist'].every((k) => a[k] === d[k]); }

// ---- envelopes: the animation's phase (0..1) -> position (0..1) through points joined by easing curves.
// env = [{ x, y, c }]: sorted by x, first x = 0, last x = 1; c = the curve from this point to the next.
const PI = Math.PI, c1 = 1.70158, c2 = c1 * 1.525, c3 = c1 + 1, c4 = (2 * PI) / 3, c5 = (2 * PI) / 4.5;
const bounceOut = (x) => { const n = 7.5625, d = 2.75; if (x < 1 / d) return n * x * x; if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75; if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375; return n * (x -= 2.625 / d) * x + 0.984375; };
export const EASES = {
  linear: ['Linear', (x) => x],
  quadIn: ['Quadratic In', (x) => x * x], quadOut: ['Quadratic Out', (x) => 1 - (1 - x) * (1 - x)],
  quadInOut: ['Quadratic In/Out', (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2)],
  sineIn: ['Sine In', (x) => 1 - Math.cos((x * PI) / 2)], sineOut: ['Sine Out', (x) => Math.sin((x * PI) / 2)],
  sineInOut: ['Sine In/Out', (x) => -(Math.cos(PI * x) - 1) / 2],
  circIn: ['Circular In', (x) => 1 - Math.sqrt(1 - x * x)], circOut: ['Circular Out', (x) => Math.sqrt(1 - Math.pow(x - 1, 2))],
  circInOut: ['Circular In/Out', (x) => (x < 0.5 ? (1 - Math.sqrt(1 - Math.pow(2 * x, 2))) / 2 : (Math.sqrt(1 - Math.pow(-2 * x + 2, 2)) + 1) / 2)],
  expoIn: ['Exponential In', (x) => (x === 0 ? 0 : Math.pow(2, 10 * x - 10))], expoOut: ['Exponential Out', (x) => (x === 1 ? 1 : 1 - Math.pow(2, -10 * x))],
  expoInOut: ['Exponential In/Out', (x) => (x === 0 ? 0 : x === 1 ? 1 : x < 0.5 ? Math.pow(2, 20 * x - 10) / 2 : (2 - Math.pow(2, -20 * x + 10)) / 2)],
  elasticIn: ['Elastic In', (x) => (x === 0 ? 0 : x === 1 ? 1 : -Math.pow(2, 10 * x - 10) * Math.sin((x * 10 - 10.75) * c4))],
  elasticOut: ['Elastic Out', (x) => (x === 0 ? 0 : x === 1 ? 1 : Math.pow(2, -10 * x) * Math.sin((x * 10 - 0.75) * c4) + 1)],
  elasticInOut: ['Elastic In/Out', (x) => (x === 0 ? 0 : x === 1 ? 1 : x < 0.5 ? -(Math.pow(2, 20 * x - 10) * Math.sin((20 * x - 11.125) * c5)) / 2 : (Math.pow(2, -20 * x + 10) * Math.sin((20 * x - 11.125) * c5)) / 2 + 1)],
  backIn: ['Back In', (x) => c3 * x * x * x - c1 * x * x], backOut: ['Back Out', (x) => 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2)],
  backInOut: ['Back In/Out', (x) => (x < 0.5 ? (Math.pow(2 * x, 2) * ((c2 + 1) * 2 * x - c2)) / 2 : (Math.pow(2 * x - 2, 2) * ((c2 + 1) * (x * 2 - 2) + c2) + 2) / 2)],
  bounceIn: ['Bounce In', (x) => 1 - bounceOut(1 - x)], bounceOut: ['Bounce Out', bounceOut],
  bounceInOut: ['Bounce In/Out', (x) => (x < 0.5 ? (1 - bounceOut(1 - 2 * x)) / 2 : (1 + bounceOut(2 * x - 1)) / 2)],
  hold: ['Hold', (x) => (x < 1 ? 0 : 1)],
};
export function envValue(env, t) {
  if (!env.length) return t;
  if (t <= env[0].x) return env[0].y;
  for (let i = 0; i < env.length - 1; i++) {
    const a = env[i], b = env[i + 1];
    if (t <= b.x) {
      const u = b.x - a.x > 1e-9 ? (t - a.x) / (b.x - a.x) : 1;
      const f = (EASES[a.c] || EASES.linear)[1];
      return Math.min(1.5, Math.max(-0.5, a.y + (b.y - a.y) * f(u)));
    }
  }
  return env[env.length - 1].y;
}
export const defaultEnvelope = () => [{ x: 0, y: 0, c: 'linear' }, { x: 1, y: 1, c: 'linear' }];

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
    case 'band': return m.band && mod ? m.band(mod.lo ?? 40, mod.hi ?? 90, mod.part) : 0;
    case 'sine': return 0.5 + 0.5 * Math.sin((m.beats / rate) * Math.PI * 2);
    case 'saw': return frac(m.beats / rate);
    case 'tri': { const p = frac(m.beats / rate); return p < 0.5 ? p * 2 : 2 - p * 2; }
    case 'square': return frac(m.beats / rate) < 0.5 ? 1 : 0;
    case 'random': return m.random;
    default: return src.startsWith('p_') ? m.parts?.[src.slice(2)] || 0 : 0;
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
    const part = (w) => { const key = /hue/.test(k) ? k.replace('hue', w) : k.replace('Hue', w[0].toUpperCase() + w.slice(1)); const q = key !== k && params[key]; return q && !q.options && q.min === 0 && q.max <= 1.5 && !q.colorOf && !q.shared ? q : null; };
    let sat = part('sat'), bright = part('bright');
    if (virtualColor && !sat && !p.localColor) { sat = p.vSat = new Param({ key: k + '_cs', label: 'Saturation', min: 0, max: 1, value: 1 }, p._cs); }
    if (virtualColor && !bright && !p.localColor) { bright = p.vBright = new Param({ key: k + '_cb', label: 'Brightness', min: 0, max: 1, value: 1 }, p._cb); }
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
