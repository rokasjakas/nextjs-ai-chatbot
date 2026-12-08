// TIMECODE: a show laid out on time, song by song (like the timecode pools of a lighting console).
// Sources: the internal clock (plays the song audio), LTC audio timecode (any audio input), MIDI timecode (MTC)
// and Art-Net timecode over the network (grandMA, ChamSys, Resolume, show controllers...).
// Every song has its own layer and its own tracks: node faders, bump buttons, effects on/off and any parameter,
// either as automation (keys joined by lines) or as cue blocks (value / bump / on while the block runs, with fades).

export const TC_FPS = [24, 25, 29.97, 30];
export const SOURCES = [['internal', 'Internal (plays the song)'], ['ltc', 'LTC (audio timecode)'], ['mtc', 'MIDI timecode (MTC)'], ['artnet', 'Art-Net timecode (network)']];
export const newId = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

export function newTimecode(j = {}) {
  return {
    source: j.source || 'internal',
    fps: TC_FPS.includes(j.fps) ? j.fps : 25,
    ltcDevice: j.ltcDevice || '',
    ltcChannel: j.ltcChannel || 0,
    artnetPort: j.artnetPort || 6454,
    offset: j.offset || 0,          // seconds added to incoming timecode
    chaseAudio: !!j.chaseAudio,     // play the song audio in sync with external timecode
    autoNext: j.autoNext ?? true,   // internal clock: go on with the next song when one ends
    sel: j.sel || null,
    songs: (j.songs || []).map(loadSong),
  };
}
export function loadSong(s = {}) {
  return {
    id: s.id || newId('s'),
    name: s.name || 'Song',
    path: s.path || null,
    dur: s.dur || 180,
    start: s.start ?? 0,
    deck: s.deck || null,
    solo: s.solo ?? true,          // while the song plays only its layer is shown (of the layers that belong to songs)
    bpm: s.bpm || 120,
    beat0: s.beat0 || 0,           // where beat 1 is (s)
    snap: s.snap ?? 1,             // 0 off · 1 frame · 2 beat · 3 bar
    tracks: (s.tracks || []).map(loadTrack),
  };
}
export function loadTrack(t = {}) {
  return {
    id: t.id || newId('t'),
    type: t.type || 'param',       // 'param' | 'bump' | 'fxon'
    ref: t.ref || {},
    mode: t.mode || (t.type === 'param' ? 'auto' : 'cue'), // param: 'auto' (keys) or 'cue' (blocks)
    on: t.on ?? true,
    keys: (t.keys || []).map((k) => ({ t: k.t, v: k.v })),
    blocks: (t.blocks || []).map((b) => ({ id: b.id || newId('b'), t: b.t, d: b.d, v: b.v ?? 1, fi: b.fi || 0, fo: b.fo || 0 })),
  };
}
export function songJSON(s) {
  return { id: s.id, name: s.name, path: s.path || undefined, dur: s.dur, start: s.start, deck: s.deck, solo: s.solo, bpm: s.bpm, beat0: s.beat0, snap: s.snap,
    tracks: s.tracks.map((t) => ({ id: t.id, type: t.type, ref: t.ref, mode: t.mode, on: t.on, keys: t.keys, blocks: t.blocks })) };
}
export function timecodeJSON(tc) {
  const { songs, ...rest } = tc;
  return { ...rest, songs: songs.map(songJSON) };
}

// ---------------------------------------------------------------- timecode text
export function tcFormat(sec, fps = 25, signed = false) {
  const neg = sec < 0; sec = Math.abs(sec);
  const nf = Math.round(fps);
  let f = Math.floor(sec * fps + 1e-6);
  const ff = f % nf; f = Math.floor(f / nf);
  const s = f % 60, m = Math.floor(f / 60) % 60, hh = Math.floor(f / 3600);
  const p = (x) => String(x).padStart(2, '0');
  return (neg && signed ? '-' : '') + `${p(hh)}:${p(m)}:${p(s)}:${p(ff)}`;
}
export function tcParse(str, fps = 25) {
  const parts = String(str).trim().split(/[:;.]/).map((x) => parseInt(x, 10) || 0);
  while (parts.length < 4) parts.unshift(0);
  const [hh, m, s, f] = parts.slice(-4);
  return hh * 3600 + m * 60 + s + f / fps;
}

// ---------------------------------------------------------------- targets
// ref: { d: deck tid, c: node tid, s: 'deck'|'chan'|'src'|'fx'|'node'|'master', k: param key ('x>spd' = its speed), fx: effect id, n: patch node id }
export function findDeck(project, tid) { return project.layers.find((D) => D.tid === tid) || null; }
export function findChan(project, ref) {
  const D = findDeck(project, ref.d);
  return D ? D.channels.find((c) => c.tid === ref.c) || null : null;
}
export function findEffect(project, id) {
  for (const fx of project.masterEffects) if (fx.id === id) return { fx, where: 'Global' };
  for (const D of project.layers) {
    for (const fx of D.effects) if (fx.id === id) return { fx, where: D.name };
    for (const ch of D.channels) for (const fx of ch.effects) if (fx.id === id) return { fx, where: D.name + ' › ' + ch.name };
  }
  return null;
}
function pick(params, k) {
  if (!params) return null;
  const [a, sub] = String(k).split('>');
  let p = params[a];
  if (p && sub) p = p[sub];
  return p || null;
}
export function resolveParam(project, ref) {
  switch (ref.s) {
    case 'master': return pick(project.master, ref.k);
    case 'deck': { const D = findDeck(project, ref.d); return D ? pick(D.params, ref.k) : null; }
    case 'chan': { const c = findChan(project, ref); return c ? pick(c.params, ref.k) : null; }
    case 'src': { const c = findChan(project, ref); return c ? pick(c.sourceParams, ref.k) : null; }
    case 'fx': { const e = findEffect(project, ref.fx); return e ? pick(e.fx.params, ref.k) : null; }
    case 'node': { const c = findChan(project, ref); const n = c && c.patch && c.patch.nodes.get(ref.n); return n ? pick(n.params, ref.k) : null; }
  }
  return null;
}
export function trackLabel(project, t) {
  const r = t.ref;
  if (t.type === 'bump') { const c = findChan(project, r); return c ? 'Bump · ' + c.name : 'Bump · (missing node)'; }
  if (t.type === 'fxon') { const e = findEffect(project, r.fx); return e ? 'FX on · ' + e.fx.def.name + ' (' + e.where + ')' : 'FX on · (missing effect)'; }
  const p = resolveParam(project, r);
  if (!p) return '(missing parameter)';
  let where = '';
  if (r.s === 'master') where = 'Master';
  else if (r.s === 'deck') where = findDeck(project, r.d)?.name || '';
  else if (r.s === 'fx') { const e = findEffect(project, r.fx); where = e ? e.fx.def.name : ''; }
  else { const c = findChan(project, r); where = c ? c.name : ''; if (r.s === 'node') { const n = c?.patch?.nodes.get(r.n); if (n) where += ' › ' + n.label; } }
  if (r.s === 'chan' && r.k === 'opacity') return 'Fader · ' + where;
  return (where ? where + ' · ' : '') + p.label;
}

// every target of a song's layer (for "add track"), grouped
export function targetsFor(project, D) {
  const out = [];
  const add = (group, label, type, ref) => out.push({ group, label, type, ref });
  const params = (group, prefix, params, mk) => {
    for (const k in params) {
      const p = params[k];
      if (!p || p.colorOf || p.options) continue;
      add(group, prefix + p.label, 'param', mk(k));
      if (p.spd) add(group, prefix + p.spd.label, 'param', mk(k + '>spd'));
    }
  };
  if (D) {
    for (const ch of D.channels) {
      const base = { d: D.tid, c: ch.tid };
      const g = 'Node · ' + ch.name;
      add(g, 'Fader (node opacity)', 'param', { ...base, s: 'chan', k: 'opacity' });
      add(g, 'Bump button', 'bump', base);
      params(g, '', ch.sourceParams, (k) => ({ ...base, s: 'src', k }));
      for (const k of ['x', 'y', 'scale', 'rotation']) if (ch.params[k]) add(g, ch.params[k].label, 'param', { ...base, s: 'chan', k });
      for (const fx of ch.effects) {
        add(g + ' · FX', fx.def.name + ' – on / off', 'fxon', { fx: fx.id });
        params(g + ' · FX', fx.def.name + ' › ', fx.params, (k) => ({ s: 'fx', fx: fx.id, k }));
      }
      if (ch.patch) for (const n of ch.patch.nodes.values()) {
        if (n.type === 'output') continue;
        params(g + ' · Patch', n.label + ' › ', n.params, (k) => ({ ...base, s: 'node', n: n.id, k }));
      }
    }
    const lg = 'Layer · ' + D.name;
    params(lg, '', D.params, (k) => ({ d: D.tid, s: 'deck', k }));
    for (const fx of D.effects) {
      add(lg + ' · FX', fx.def.name + ' – on / off', 'fxon', { fx: fx.id });
      params(lg + ' · FX', fx.def.name + ' › ', fx.params, (k) => ({ s: 'fx', fx: fx.id, k }));
    }
  }
  params('Master', '', project.master, (k) => ({ s: 'master', k }));
  for (const fx of project.masterEffects) {
    add('Global FX', fx.def.name + ' – on / off', 'fxon', { fx: fx.id });
    params('Global FX', fx.def.name + ' › ', fx.params, (k) => ({ s: 'fx', fx: fx.id, k }));
  }
  return out;
}

// ---------------------------------------------------------------- evaluation
export function keyValue(keys, t) {
  if (!keys.length) return null;
  if (t <= keys[0].t) return keys[0].v;
  const last = keys[keys.length - 1];
  if (t >= last.t) return last.v;
  let lo = 0, hi = keys.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (keys[mid].t <= t) lo = mid; else hi = mid; }
  const a = keys[lo], b = keys[hi];
  return a.v + (b.v - a.v) * ((t - a.t) / Math.max(1e-6, b.t - a.t));
}
// the block under t and how much of it is faded in (0..1)
export function blockAt(blocks, t) {
  for (const b of blocks) {
    if (t < b.t || t >= b.t + b.d) continue;
    let w = 1;
    if (b.fi > 0) w = Math.min(w, (t - b.t) / b.fi);
    if (b.fo > 0) w = Math.min(w, (b.t + b.d - t) / b.fo);
    return { b, w: Math.max(0, Math.min(1, w)) };
  }
  return null;
}

// ---------------------------------------------------------------- LTC decoder (AudioWorklet)
const LTC_WORKLET = `
class LtcDecoder extends AudioWorkletProcessor {
  constructor(){ super(); this.ch = 0; this.port.onmessage = (e) => { if (e.data && e.data.ch !== undefined) this.ch = e.data.ch; };
    this.sign = 0; this.cnt = 0; this.P = 0; this.half = false; this.bits = []; this.env = 0.01; this.lvl = 0; this.n = 0; }
  bit(b){ const B = this.bits; B.push(b); if (B.length > 80) B.shift(); if (B.length < 80) return;
    // sync word (bits 64..79): 0011 1111 1111 1101
    const S = [0,0,1,1,1,1,1,1,1,1,1,1,1,1,0,1];
    for (let i = 0; i < 16; i++) if (B[64 + i] !== S[i]) return;
    const v = (o, n) => { let x = 0; for (let i = 0; i < n; i++) x |= B[o + i] << i; return x; };
    const f = v(0,4) + v(8,2)*10, s = v(16,4) + v(24,3)*10, m = v(32,4) + v(40,3)*10, h = v(48,4) + v(56,2)*10;
    this.port.postMessage({ h, m, s, f, drop: B[10] });
    this.bits = [];
  }
  edge(iv){
    if (!this.P || iv > this.P * 2.6 || iv < this.P * 0.18) { this.P = iv; this.half = false; return; }   // (re)lock
    if (iv > this.P * 0.72) { this.half = false; this.bit(0); this.P = this.P * 0.9 + iv * 0.1; }
    else { this.P = this.P * 0.9 + iv * 2 * 0.1; if (this.half) { this.half = false; this.bit(1); } else this.half = true; }
  }
  process(inputs){
    const inp = inputs[0]; if (!inp || !inp.length) return true;
    const x = inp[Math.min(this.ch, inp.length - 1)];
    for (let i = 0; i < x.length; i++) {
      const a = x[i], aa = a < 0 ? -a : a;
      this.env = Math.max(aa, this.env * 0.9995);
      const th = this.env * 0.25;
      this.cnt++;
      const sg = a > th ? 1 : a < -th ? -1 : this.sign;
      if (sg !== this.sign && this.sign !== 0 && this.env > 0.005) { this.edge(this.cnt); this.cnt = 0; }
      else if (sg !== this.sign) this.cnt = 0;
      this.sign = sg;
    }
    if (++this.n % 40 === 0) this.port.postMessage({ level: this.env });
    return true;
  }
}
registerProcessor('ltc-decoder', LtcDecoder);`;

export class LtcInput {
  constructor(onFrame, onLevel) { this.onFrame = onFrame; this.onLevel = onLevel; this.ctx = null; this.stream = null; this.node = null; this.maxF = 0; this.fps = 25; }
  async start(deviceId, ch = 0) {
    this.stop();
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    const url = URL.createObjectURL(new Blob([LTC_WORKLET], { type: 'application/javascript' }));
    await this.ctx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: deviceId ? { exact: deviceId } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 } });
    const src = this.ctx.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.ctx, 'ltc-decoder', { channelCount: 2, channelCountMode: 'explicit' });
    this.node.port.postMessage({ ch });
    this.node.port.onmessage = (e) => {
      const d = e.data;
      if (d.level !== undefined) { this.onLevel?.(d.level); return; }
      // frame rate: the highest frame number seen (+1)
      if (d.f + 1 > this.maxF) { this.maxF = d.f + 1; this.fps = this.maxF <= 24 ? 24 : this.maxF <= 25 ? 25 : d.drop ? 29.97 : 30; }
      // the frame just finished being read: it started one frame ago
      this.onFrame?.(d.h * 3600 + d.m * 60 + d.s + (d.f + 1) / this.fps, this.fps);
    };
    src.connect(this.node);
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }
  setChannel(ch) { this.node?.port.postMessage({ ch }); }
  stop() {
    try { this.node?.disconnect(); } catch (_) {}
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close().catch(() => {});
    this.ctx = this.stream = this.node = null;
    this.maxF = 0;
  }
}

// ---------------------------------------------------------------- MTC parser
export class MtcParser {
  constructor(onTime) { this.onTime = onTime; this.q = new Array(8).fill(0); this.got = 0; }
  static RATES = [24, 25, 29.97, 30];
  quarter(d) {
    const piece = d >> 4, v = d & 15;
    this.q[piece] = v; this.got |= 1 << piece;
    if (piece === 7 && this.got === 255) {
      const q = this.q, fps = MtcParser.RATES[(q[7] >> 1) & 3];
      const f = q[0] | (q[1] << 4), s = q[2] | (q[3] << 4), m = q[4] | (q[5] << 4), h = q[6] | ((q[7] & 1) << 4);
      // the 8 quarter frames span 2 frames: the time is now 2 frames later than the frame they spell
      this.onTime(h * 3600 + m * 60 + s + (f + 2) / fps, fps);
      this.got = 0;
    }
  }
  sysex(data) {
    // full frame: F0 7F 7F 01 01 hr mn sc fr F7
    if (data.length >= 10 && data[1] === 0x7f && data[3] === 0x01 && data[4] === 0x01) {
      const hr = data[5], fps = MtcParser.RATES[(hr >> 5) & 3];
      this.onTime((hr & 31) * 3600 + data[6] * 60 + data[7] + data[8] / fps, fps, true);
      this.got = 0;
    }
  }
}

// ---------------------------------------------------------------- waveform analysis
// peak + low / mid / high energy, 100 columns per second (drawn like a DJ waveform: low = blue, mid = ..., high = white)
export async function analyseAudio(arrayBuf) {
  const ac = new OfflineAudioContext(1, 1, 44100);
  const buf = await ac.decodeAudioData(arrayBuf);
  const sr = buf.sampleRate, n = buf.length, chs = buf.numberOfChannels;
  const L = buf.getChannelData(0), R = chs > 1 ? buf.getChannelData(1) : L;
  const RATE = 100, per = Math.max(1, Math.floor(sr / RATE)), cols = Math.ceil(n / per);
  const peak = new Float32Array(cols), low = new Float32Array(cols), mid = new Float32Array(cols), high = new Float32Array(cols);
  const aL = 1 - Math.exp((-2 * Math.PI * 180) / sr), aH = 1 - Math.exp((-2 * Math.PI * 2500) / sr);
  let lp = 0, lp2 = 0;
  for (let c = 0; c < cols; c++) {
    let pk = 0, el = 0, em = 0, eh = 0;
    const end = Math.min(n, (c + 1) * per);
    for (let i = c * per; i < end; i++) {
      const x = (L[i] + R[i]) * 0.5;
      lp += aL * (x - lp); lp2 += aH * (x - lp2);
      const lo = lp, hi = x - lp2, md = lp2 - lp;
      const ax = x < 0 ? -x : x; if (ax > pk) pk = ax;
      el += lo * lo; em += md * md; eh += hi * hi;
    }
    const k = 1 / Math.max(1, end - c * per);
    peak[c] = pk; low[c] = Math.sqrt(el * k); mid[c] = Math.sqrt(em * k); high[c] = Math.sqrt(eh * k);
  }
  // normalise each band so quiet bands still show
  for (const a of [low, mid, high]) { let mx = 1e-6; for (const v of a) if (v > mx) mx = v; for (let i = 0; i < a.length; i++) a[i] = Math.min(1, a[i] / mx * 1.15); }
  let mx = 1e-6; for (const v of peak) if (v > mx) mx = v; for (let i = 0; i < peak.length; i++) peak[i] /= mx;
  return { rate: RATE, dur: buf.duration, peak, low, mid, high };
}

// ---------------------------------------------------------------- the player
// time: global timecode (s). A song covers [start, start + dur): its tracks run in song time (t - start).
export class TimecodePlayer {
  constructor(app) {
    this.app = app;
    this.time = 0;
    this.running = false;
    this.rx = null;          // last external frame { t, at, fps }
    this.status = '';
    this.active = null;      // song being played
    this.state = new Map();  // track id -> { inBlock, base }
    this.audioEl = null;     // song audio (internal clock / chase)
    this.audioSong = null;
    this.ltc = new LtcInput((t, fps) => this.receive(t, fps, 'LTC'), (lv) => { this.ltcLevel = lv; });
    this.ltcLevel = 0;
    this.mtc = new MtcParser((t, fps, full) => { if (this.cfg.source === 'mtc') this.receive(t, fps, 'MTC', full); });
    this.waves = new Map();  // song id -> waveform | 'loading' | 'error'
    this.urls = new Map();   // song id -> blob url (files dropped in the browser build)
    this._artnetOff = null;
  }
  get cfg() { return this.app.project.timecode; }
  song(id) { return this.cfg.songs.find((s) => s.id === id) || null; }
  get selSong() { return this.song(this.cfg.sel) || this.cfg.songs[0] || null; }

  // ------------------------------------------------ sources
  async setSource(src) {
    const c = this.cfg;
    c.source = src;
    this.rx = null;
    this.ltc.stop();
    if (this._artnetOff) { this._artnetOff(); this._artnetOff = null; }
    const nat = window.resonanceNative?.timecode;
    if (nat) nat.artnetStop?.();
    this.status = '';
    if (src !== 'internal') this.pause();
    try {
      if (src === 'ltc') { await this.ltc.start(c.ltcDevice, c.ltcChannel); this.status = 'listening for LTC…'; }
      if (src === 'artnet') {
        if (!nat) { this.status = 'Art-Net needs the desktop app'; return; }
        const r = await nat.artnetStart(c.artnetPort);
        this.status = r && r.ok ? `listening on UDP ${c.artnetPort}…` : 'cannot open UDP port: ' + (r && r.error);
        this._artnetOff = nat.onArtnet((f) => { if (this.cfg.source === 'artnet') this.receive(f.h * 3600 + f.m * 60 + f.s + f.f / f.fps, f.fps, 'Art-Net'); });
      }
      if (src === 'mtc') this.status = this.app.midi.access ? 'listening for MTC…' : 'no MIDI access';
    } catch (e) { this.status = 'error: ' + e.message; }
  }
  receive(t, fps, from, jump = false) {
    const now = performance.now();
    this.rx = { t: t + (this.cfg.offset || 0), at: now, fps, from };
    this.status = `${from} · ${fps} fps`;
    if (jump) this.time = this.rx.t;
  }

  // ------------------------------------------------ transport (internal clock)
  play() {
    if (this.cfg.source !== 'internal') return;
    const s = this.selSong;
    if (s && (this.time < s.start || this.time >= s.start + s.dur)) this.time = s.start;
    this.running = true;
    this._syncAudio(true);
  }
  pause() { this.running = false; if (this.audioEl) this.audioEl.pause(); }
  toggle() { if (this.running) this.pause(); else this.play(); }
  stop() { this.pause(); const s = this.selSong; this.time = s ? s.start : 0; this._syncAudio(false); }
  seek(t) {
    this.time = t;
    if (this.audioEl && this.audioSong) { const lt = t - this.audioSong.start; if (lt >= 0 && lt < this.audioSong.dur) this.audioEl.currentTime = lt; }
  }
  // seconds inside the selected song
  get local() { const s = this.selSong; return s ? this.time - s.start : 0; }

  songUrl(s) {
    if (this.urls.has(s.id)) return this.urls.get(s.id);
    return s.path ? 'app://resonance/@file/' + encodeURIComponent(s.path) : null;
  }
  // the song's audio goes into the audio engine, so the visuals react to it
  async _ensureAudio(s) {
    if (this.audioSong === s && this.audioEl) return this.audioEl;
    const url = s && this.songUrl(s);
    if (!url) { this.audioSong = s; this.audioEl = null; return null; }
    const el = await this.app.audio.useUrl(url, s.name);
    this.audioEl = el; this.audioSong = s;
    this.app.onAudioSourceChanged?.(s.name);
    return el;
  }
  async _syncAudio(play) {
    const s = this.active || this.selSong;
    if (!s) return;
    const el = await this._ensureAudio(s).catch(() => null);
    if (!el) return;
    const lt = this.time - s.start;
    if (lt >= 0 && lt < s.dur) { if (Math.abs(el.currentTime - lt) > 0.05) el.currentTime = lt; if (play) el.play().catch(() => {}); }
  }

  // ------------------------------------------------ every frame
  update(dt) {
    const c = this.cfg;
    if (!c) return;
    const now = performance.now();
    if (c.source === 'internal') {
      if (this.running) {
        const s = this.active || this.selSong;
        const el = this.audioEl;
        if (el && this.audioSong === s && !el.paused && s) this.time = s.start + el.currentTime;
        else this.time += dt;
        if (s && this.time >= s.start + s.dur) {
          const i = c.songs.indexOf(s);
          const next = c.autoNext && c.songs[i + 1];
          if (next) { c.sel = next.id; this.time = next.start; this.active = next; this._syncAudio(true); this.app.onTimecodeSong?.(next); }
          else { this.time = s.start + s.dur; this.pause(); }
        }
      }
    } else if (this.rx) {
      const age = (now - this.rx.at) / 1000;
      // freewheel over short gaps (dropouts), then stop
      this.running = age < 0.4;
      this.time = this.rx.t + Math.min(age, 0.4);
      if (age > 1.5) this.status = this.status.replace(' · running', '') ;
    }
    // which song plays
    let song = null;
    if (c.source === 'internal') song = this.selSong;
    else song = c.songs.find((s) => this.time >= s.start && this.time < s.start + s.dur) || null;
    if (song !== this.active) this._enterSong(song);
    if (c.source !== 'internal' && song && song.id !== c.sel && this.running) { c.sel = song.id; this.app.onTimecodeSong?.(song); }
    // external clock with audio chase
    if (c.source !== 'internal' && c.chaseAudio && song) {
      const el = this.audioSong === song ? this.audioEl : null;
      if (!el) { if (!this._loadingAudio) { this._loadingAudio = true; this._ensureAudio(song).finally(() => { this._loadingAudio = false; }); } }
      else {
        const lt = this.time - song.start;
        if (this.running) { if (el.paused) el.play().catch(() => {}); if (Math.abs(el.currentTime - lt) > 0.12) el.currentTime = lt; }
        else if (!el.paused) el.pause();
      }
    }
    if (song) this.applySong(song, this.time - song.start);
  }

  _enterSong(song) {
    const P = this.app.project;
    // release everything the old song was holding
    if (this.active) for (const t of this.active.tracks) this._release(t);
    this.state.clear();
    this.active = song;
    if (song && song.solo && song.deck) {
      const own = new Set(this.cfg.songs.map((s) => s.deck).filter(Boolean));
      let changed = false;
      for (const D of P.layers) if (own.has(D.tid)) { const v = D.tid === song.deck; if (D.visible !== v) { D.visible = v; changed = true; } }
      if (changed) this.app.renderLayers?.();
    }
  }
  _release(t) {
    const st = this.state.get(t.id);
    if (!st || !st.inBlock) return;
    const P = this.app.project;
    if (t.type === 'bump') { const ch = findChan(P, t.ref); if (ch) ch.bumpHeld = false; }
    else if (t.type === 'fxon') { const e = findEffect(P, t.ref.fx); if (e) e.fx.enabled = st.wasOn; }
    else if (t.mode === 'cue') { const p = resolveParam(P, t.ref); if (p && st.base !== undefined) p.value = st.base; }
  }

  applySong(song, lt) {
    const P = this.app.project;
    for (const t of song.tracks) {
      if (!t.on) { this._release(t); this.state.delete(t.id); continue; }
      let st = this.state.get(t.id);
      if (!st) { st = { inBlock: false }; this.state.set(t.id, st); }
      if (t.type === 'param' && t.mode === 'auto') {
        const v = keyValue(t.keys, lt);
        if (v === null) continue;
        const p = resolveParam(P, t.ref);
        if (p) p.setNormalized(v);
        continue;
      }
      const hit = blockAt(t.blocks, lt);
      if (t.type === 'bump') {
        const ch = findChan(P, t.ref);
        if (!ch) continue;
        if (hit && !st.inBlock) ch.bumpHeld = true;
        if (!hit && st.inBlock) ch.bumpHeld = false;
      } else if (t.type === 'fxon') {
        const e = findEffect(P, t.ref.fx);
        if (!e) continue;
        if (hit && !st.inBlock) { st.wasOn = e.fx.enabled; e.fx.enabled = true; }
        if (!hit && st.inBlock) e.fx.enabled = st.wasOn ?? false;
      } else {
        const p = resolveParam(P, t.ref);
        if (!p) continue;
        if (hit) {
          if (!st.inBlock) st.base = p.value;
          const target = p.min + (p.max - p.min) * hit.b.v;
          p.value = st.base + (target - st.base) * hit.w;
        } else if (st.inBlock && st.base !== undefined) p.value = st.base;
      }
      st.inBlock = !!hit;
    }
  }

  // ------------------------------------------------ songs
  async loadWave(s) {
    if (this.waves.has(s.id)) return;
    const url = this.songUrl(s);
    if (!url) return;
    this.waves.set(s.id, 'loading');
    try {
      const buf = await (await fetch(url)).arrayBuffer();
      const w = await analyseAudio(buf);
      this.waves.set(s.id, w);
      if (w.dur && Math.abs(w.dur - s.dur) > 0.01) s.dur = w.dur;
    } catch (e) { this.waves.set(s.id, 'error'); console.warn('waveform', e); }
    this.app.onTimecodeWave?.(s);
  }
  dispose() { this.ltc.stop(); if (this._artnetOff) this._artnetOff(); }
}
