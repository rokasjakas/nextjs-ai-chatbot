// Audio analysis: input selection, FFT, bands with auto-gain, beat detection, BPM, tap tempo.
export const SPECTRUM_BINS = 256;

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.analyser = null;
    this.source = null;
    this.stream = null;
    this.mediaEl = null;
    this.monitorGain = null;
    this.inputGain = null;
    this.gain = 1;
    this.smoothing = 0.6;
    this.sensitivity = { bass: 1, mid: 1, high: 1 };
    // frequency ranges of the three bands (Hz), adjustable on the spectrum / in Settings
    this.ranges = { bass: [20, 150], mid: [150, 2000], high: [2000, 12000] };
    this._custom = new Map(); // custom bands requested by parameters: 'lo-hi' -> {lo, hi, v, peak, used}
    this.agc = true;
    this.beatThreshold = 1.6; // power ratio over running average
    this.inputLabel = 'None';

    this.freq = null;
    this.time = null;
    this.spectrum = new Uint8Array(SPECTRUM_BINS); // log mapped 0..255
    this.wave = new Uint8Array(SPECTRUM_BINS);
    this.wave.fill(128);

    // outputs (0..1)
    this.bass = 0; this.mid = 0; this.high = 0; this.level = 0;
    this.beat = 0;        // decays from 1 after each beat
    this.beatCount = 0;
    this.onBeat = null;
    this._peaks = { bass: 0.2, mid: 0.2, high: 0.2, level: 0.2 };
    this._bassHist = [];
    this._lastBeatT = 0;
    this._beatTimes = [];

    // tempo
    this.bpm = 120;
    this.bpmSource = 'auto'; // 'auto' | 'tap'
    this._taps = [];
    this.phase = 0; // beat phase 0..1 (free running at bpm, re-synced on beats)
    this.clock = 0;   // running beat count (bpm clock)
    this.kickT = 99;  // seconds since the last detected beat
    this.energy = 0;  // slow loudness envelope (~1.5 s)
    this.tone = 0;    // brightness of the sound: share of highs (0 = bassy/dark, 1 = bright)
    this.drop = 0;    // 1 right after a sudden energy jump (a "drop"), decays over ~4 s
    this._eShort = 0; this._eLong = 0; this._lastDropT = -99;
    this._lastT = performance.now() / 1000;
    // analysis runs on its own fixed clock so beat detection does not depend on render fps
    this._timer = setInterval(() => this.update(), 10);
  }

  async ensureCtx() {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.5;
      // wide dB window: the default (-100..-30 dB) clipped every loud sound to the maximum, so the visuals
      // only knew "nothing" or "full". -90..-6 dB keeps the dynamics of loud music.
      this.analyser.minDecibels = -90;
      this.analyser.maxDecibels = -6;
      this.inputGain = this.ctx.createGain();
      // DJ isolator: the signal splits into bass / mid / high (24 dB/oct crossovers at 250 Hz and 2.5 kHz),
      // each band has its own level (kill .. +6 dB) and they are summed again. Analysis and monitoring hear the result.
      const bq = (type, f) => { const b = this.ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = Math.SQRT1_2; return b; };
      const chain = (...n) => { for (let i = 0; i < n.length - 1; i++) n[i].connect(n[i + 1]); return n; };
      this.isoOut = this.ctx.createGain();
      this.isoGain = { bass: this.ctx.createGain(), mid: this.ctx.createGain(), high: this.ctx.createGain() };
      chain(this.inputGain, bq('lowpass', 250), bq('lowpass', 250), this.isoGain.bass, this.isoOut);
      chain(this.inputGain, bq('highpass', 250), bq('highpass', 250), bq('lowpass', 2500), bq('lowpass', 2500), this.isoGain.mid, this.isoOut);
      chain(this.inputGain, bq('highpass', 2500), bq('highpass', 2500), this.isoGain.high, this.isoOut);
      this.setIsolator(this.iso || { bass: 0, mid: 0, high: 0 });
      this.isoOut.connect(this.analyser);
      this.monitorGain = this.ctx.createGain();
      this.monitorGain.gain.value = 0;
      this.isoOut.connect(this.monitorGain);
      this.monitorGain.connect(this.ctx.destination);
      // separate unsmoothed analyser for transient (beat) detection
      this.beatAnalyser = this.ctx.createAnalyser();
      this.beatAnalyser.fftSize = 1024;
      this.beatAnalyser.smoothingTimeConstant = 0;
      this.isoOut.connect(this.beatAnalyser);
      this.beatFreq = new Float32Array(this.beatAnalyser.frequencyBinCount);
      this.freq = new Uint8Array(this.analyser.frequencyBinCount);
      this.time = new Uint8Array(this.analyser.fftSize);
    }
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  // isolator knobs: -1 = band killed, 0 = unchanged, +1 = +6 dB
  setIsolator(iso) {
    this.iso = { ...iso };
    const lin = (v) => { v = Math.max(-1, Math.min(1, v || 0)); return v < 0 ? Math.pow(1 + v, 2) : 1 + v; };
    this.isoLin = { bass: lin(iso.bass), mid: lin(iso.mid), high: lin(iso.high) };
    if (!this.isoGain) return;
    for (const k of ['bass', 'mid', 'high']) {
      const v = Math.max(-1, Math.min(1, iso[k] || 0));
      const g = v < 0 ? Math.pow(1 + v, 2) : 1 + v;
      const prm = this.isoGain[k].gain;
      if (Math.abs(prm.value - g) > 1e-4) prm.setTargetAtTime(g, this.ctx.currentTime, 0.015);
    }
  }

  async listInputs() {
    try {
      const devs = await navigator.mediaDevices.enumerateDevices();
      return devs.filter((d) => d.kind === 'audioinput').map((d, i) => ({ id: d.deviceId, label: d.label || `Input ${i + 1}` }));
    } catch (_) {
      return [];
    }
  }

  _disconnect() {
    if (this.source) { try { this.source.disconnect(); } catch (_) {} }
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    if (this.mediaEl) { this.mediaEl.pause(); this.mediaEl.src = ''; }
    this.source = null; this.stream = null; this.mediaEl = null;
  }

  async useDevice(deviceId, label) {
    await this.ensureCtx();
    this._disconnect();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: deviceId ? { exact: deviceId } : undefined,
        echoCancellation: false, noiseSuppression: false, autoGainControl: false,
      },
    });
    this.stream = stream;
    this.source = this.ctx.createMediaStreamSource(stream);
    this.source.connect(this.inputGain);
    this.monitorGain.gain.value = 0;
    this.inputLabel = label || 'Microphone';
  }

  // Windows: capture what is playing on the system (Electron grants 'loopback')
  async useSystemAudio() {
    await this.ensureCtx();
    this._disconnect();
    const stream = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true });
    stream.getVideoTracks().forEach((t) => t.stop());
    if (!stream.getAudioTracks().length) throw new Error('No system audio track available');
    this.stream = stream;
    this.source = this.ctx.createMediaStreamSource(stream);
    this.source.connect(this.inputGain);
    this.monitorGain.gain.value = 0;
    this.inputLabel = 'System audio';
  }

  async useFile(file) {
    await this.ensureCtx();
    this._disconnect();
    const el = new Audio();
    el.src = URL.createObjectURL(file);
    el.loop = true;
    el.crossOrigin = 'anonymous';
    this.mediaEl = el;
    this.source = this.ctx.createMediaElementSource(el);
    this.source.connect(this.inputGain);
    this.monitorGain.gain.value = this.fileMuted ? 0 : 1; // you want to hear a file (mute keeps the analysis running)
    await el.play();
    this.inputLabel = file.name;
  }

  // a song from the timecode page: not looped, not started (the timecode player drives it)
  async useUrl(url, label) {
    await this.ensureCtx();
    this._disconnect();
    const el = new Audio();
    el.crossOrigin = 'anonymous';
    el.preload = 'auto';
    el.src = url;
    this.mediaEl = el;
    this.source = this.ctx.createMediaElementSource(el);
    this.source.connect(this.inputGain);
    this.monitorGain.gain.value = this.fileMuted ? 0 : 1;
    this.inputLabel = label || 'Song';
    return el;
  }

  stop() { this._disconnect(); this.inputLabel = 'None'; }

  // audio file transport: mute only silences the speakers, the visuals keep reacting
  setFileMuted(m) { this.fileMuted = m; if (this.mediaEl && this.monitorGain) this.monitorGain.gain.value = m ? 0 : 1; }
  toggleFilePlay() { const el = this.mediaEl; if (!el) return; if (el.paused) el.play().catch(() => {}); else el.pause(); }

  tap() {
    const t = performance.now() / 1000;
    if (this._taps.length && t - this._taps[this._taps.length - 1] > 2) this._taps = [];
    this._taps.push(t);
    if (this._taps.length > 8) this._taps.shift();
    if (this._taps.length >= 2) {
      const iv = [];
      for (let i = 1; i < this._taps.length; i++) iv.push(this._taps[i] - this._taps[i - 1]);
      const avg = iv.reduce((a, b) => a + b, 0) / iv.length;
      this.bpm = Math.max(40, Math.min(220, 60 / avg));
      this.bpmSource = 'tap';
    }
    this.phase = 0;
    this._fireBeat(t, true);
  }

  resync() { this.phase = 0; }

  _fireBeat(t, manual = false) {
    this.beat = 1;
    this.beatCount++;
    this._lastBeatT = t;
    this.kickT = 0;
    if (!manual) {
      this._beatTimes.push(t);
      if (this._beatTimes.length > 24) this._beatTimes.shift();
      if (this.bpmSource === 'auto') this._estimateBpm();
      // soft phase sync
      if (this.phase > 0.5) this.phase = this.phase + (1 - this.phase) * 0.5; else this.phase *= 0.5;
    }
    if (this.onBeat) this.onBeat();
  }

  _estimateBpm() {
    const bt = this._beatTimes;
    if (bt.length < 6) return;
    const iv = [];
    for (let i = 1; i < bt.length; i++) {
      let d = bt[i] - bt[i - 1];
      if (d <= 0) continue;
      // fold into 70..180 bpm range
      while (60 / d < 70) d /= 2;
      while (60 / d > 180) d *= 2;
      iv.push(d);
    }
    if (iv.length < 4) return;
    iv.sort((a, b) => a - b);
    const med = iv[Math.floor(iv.length / 2)];
    const bpm = 60 / med;
    this.bpm = this.bpm * 0.8 + bpm * 0.2;
  }

  update() {
    const t = performance.now() / 1000;
    const dt = Math.min(0.1, t - this._lastT);
    this._lastT = t;
    this.phase += dt * (this.bpm / 60);
    if (this.phase >= 1) this.phase -= Math.floor(this.phase);
    this.beat = Math.max(0, this.beat - dt * 4);
    this.clock += dt * (this.bpm / 60);
    this.kickT += dt;
    this.drop = Math.max(0, this.drop - dt / 4);

    if (!this.analyser || !this.source) {
      const k = Math.pow(0.02, dt);
      this.bass *= k; this.mid *= k; this.high *= k; this.level *= k; this.energy *= k;
      this.spectrum.fill(0);
      return;
    }
    this.inputGain.gain.value = this.gain;
    this.analyser.getByteFrequencyData(this.freq);
    this.analyser.getByteTimeDomainData(this.time);

    const n = this.freq.length; // 1024 bins
    const nyq = this.ctx.sampleRate / 2;
    const binHz = nyq / n;
    const band = (lo, hi) => {
      const a = Math.max(1, Math.floor(lo / binHz));
      const b = Math.min(n - 1, Math.ceil(hi / binHz));
      let s = 0;
      for (let i = a; i <= b; i++) s += this.freq[i];
      return s / ((b - a + 1) * 255);
    };
    const R = this.ranges;
    let rb = band(R.bass[0], R.bass[1]), rm = band(R.mid[0], R.mid[1]), rh = band(R.high[0], R.high[1]);
    let sumSq = 0;
    for (let i = 0; i < this.time.length; i += 2) { const v = (this.time[i] - 128) / 128; sumSq += v * v; }
    let rl = Math.sqrt(sumSq / (this.time.length / 2)) * 2.5;

    // auto gain control: normalise each band to its recent peak
    // auto range: each band is stretched between its recent floor (quiet parts) and its recent peak,
    // so a band moves through the whole 0..1 range with the music instead of sitting near the top
    const fl = (this._floors ||= {});
    const autoRange = (key, v, peaks) => {
      peaks[key] = Math.max(v, peaks[key] * Math.pow(0.5, dt / 4), 0.04);
      const f = fl[key] === undefined ? v : fl[key];
      fl[key] = v < f ? v : f + (v - f) * (1 - Math.exp(-dt / 3)); // falls instantly, creeps up slowly
      const lo = Math.min(fl[key], peaks[key] * 0.85);
      return Math.max(0, (v - lo) / Math.max(1e-4, peaks[key] - lo));
    };
    const norm = (key, v) => (this.agc ? autoRange(key, v, this._peaks) : v);
    // the isolator also scales what the visuals get, after the auto gain (otherwise AGC would lift a killed
    // band's leftovers straight back up): bass killed = the visuals feel no bass at all
    const IL = this.isoLin || { bass: 1, mid: 1, high: 1 };
    const isoAt = (f) => {
      const x = Math.log2(Math.max(10, f));
      const s1 = Math.min(1, Math.max(0, (x - Math.log2(250) + 0.35) / 0.7)), s2 = Math.min(1, Math.max(0, (x - Math.log2(2500) + 0.35) / 0.7));
      return IL.bass * (1 - s1) + IL.mid * (s1 - s2) + IL.high * s2;
    };
    const isoBand = (lo, hi) => { let s = 0; for (let i = 0; i < 8; i++) s += isoAt(lo * Math.pow(hi / lo, (i + 0.5) / 8)); return s / 8; };
    this.isoAt = isoAt;
    const bass = Math.min(1, norm('bass', rb) * this.sensitivity.bass * isoBand(R.bass[0], R.bass[1]));
    const mid = Math.min(1, norm('mid', rm) * this.sensitivity.mid * isoBand(R.mid[0], R.mid[1]));
    const high = Math.min(1, norm('high', rh) * this.sensitivity.high * isoBand(R.high[0], R.high[1]));
    const level = Math.min(1, norm('level', rl) * Math.min(1, (IL.bass + IL.mid + IL.high) / 3));

    const sm = this.smoothing;
    const attack = (prev, v) => (v > prev ? prev + (v - prev) * (1 - sm * 0.5) : prev + (v - prev) * (1 - sm));
    this.bass = attack(this.bass, bass);
    this.mid = attack(this.mid, mid);
    this.high = attack(this.high, high);
    this.level = attack(this.level, level);
    // custom bands (a parameter modulated by e.g. only 40-70 Hz)
    for (const [key, c] of this._custom) {
      if (t - c.used > 3) { this._custom.delete(key); delete this._peaks['c' + key]; continue; }
      const raw = band(c.lo, c.hi);
      c.v = attack(c.v, Math.min(1, (this.agc ? autoRange('c' + key, raw, this._peaks) : raw) * isoBand(c.lo, c.hi)));
    }
    // slow envelopes: energy (growth of big shapes), tone (color by brightness of the sound)
    this.energy += (this.level - this.energy) * (1 - Math.exp(-dt / 1.5));
    const share = rh / (rb + rm + rh + 1e-4);
    this.tone += (Math.min(1, Math.max(0, (share - 0.12) * 4)) - this.tone) * (1 - Math.exp(-dt / 0.6));
    // drop detector on the raw (pre-AGC) loudness: short window jumps well above the long average
    const raw = rl * this.gain;
    this._eShort += (raw - this._eShort) * (1 - Math.exp(-dt / 0.25));
    this._eLong += (raw - this._eLong) * (1 - Math.exp(-dt / 8));
    if (this._eShort > this._eLong * 1.7 && this._eShort > 0.08 && t - this._lastDropT > 8) { this.drop = 1; this._lastDropT = t; }

    // beat detection: linear bass power (unsmoothed) vs. its recent average
    this.beatAnalyser.getFloatFrequencyData(this.beatFreq);
    const bHz = nyq / this.beatFreq.length;
    let e = 0;
    const kLo = Math.max(30, R.bass[0]), kHi = Math.max(kLo + 20, Math.min(250, R.bass[1]));
    for (let i = Math.max(1, Math.floor(kLo / bHz)); i <= Math.ceil(kHi / bHz); i++) e += Math.pow(10, this.beatFreq[i] / 10);
    e *= this.gain * this.gain;
    const h = this._bassHist;
    h.push(e);
    if (h.length > 100) h.shift(); // ~1 s at 100 Hz
    const avg = h.reduce((x, y) => x + y, 0) / h.length;
    const rising = e > (this._prevE || 0);
    this._prevE = e;
    // no kicks from a killed (or nearly killed) bass
    const kickIso = isoBand(kLo, kHi);
    if (rising && kickIso > 0.2 && e > avg * this.beatThreshold && e > 1e-7 && t - this._lastBeatT > 60 / 200) this._fireBeat(t);

    // log-frequency spectrum (for shaders + UI)
    const fMin = 30, fMax = Math.min(16000, nyq);
    for (let i = 0; i < SPECTRUM_BINS; i++) {
      const f0 = fMin * Math.pow(fMax / fMin, i / SPECTRUM_BINS);
      const f1 = fMin * Math.pow(fMax / fMin, (i + 1) / SPECTRUM_BINS);
      const a = Math.floor(f0 / binHz), b = Math.max(a, Math.floor(f1 / binHz));
      let m = 0;
      for (let k = a; k <= b && k < n; k++) m = Math.max(m, this.freq[k]);
      this.spectrum[i] = Math.min(255, m * this.gain * Math.min(1, isoAt(Math.sqrt(f0 * f1))));
    }
    const step = this.time.length / SPECTRUM_BINS;
    for (let i = 0; i < SPECTRUM_BINS; i++) this.wave[i] = this.time[Math.floor(i * step)];
  }

  // level 0..1 of any frequency range (auto-gained and smoothed like the bands); registers it on first use
  bandLevel(lo, hi) {
    lo = Math.round(Math.max(10, Math.min(lo, hi - 5))); hi = Math.round(Math.max(hi, lo + 5));
    const key = lo + '-' + hi;
    let c = this._custom.get(key);
    if (!c) { c = { lo, hi, v: 0, used: 0 }; this._custom.set(key, c); this._peaks['c' + key] = 0.2; }
    c.used = performance.now() / 1000;
    return this.source ? c.v : 0;
  }

  get values() {
    return {
      bass: this.bass, mid: this.mid, high: this.high, level: this.level, beat: this.beat, phase: this.phase, bpm: this.bpm,
      clock: this.clock, kickT: this.kickT, kickN: this.beatCount, energy: this.energy, tone: this.tone, drop: this.drop,
    };
  }
}
