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
    // sensitivity of every part the listener reports (0.3 .. 1.8, 1 = normal), per computer
    this.partSens = {}; try { this.partSens = JSON.parse(localStorage.getItem('resonance.partSens')) || {}; } catch (_) {}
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
      // finer lows (12 Hz steps) for ranges picked below 500 Hz
      this.lowAnalyser = this.ctx.createAnalyser();
      this.lowAnalyser.fftSize = 4096; this.lowAnalyser.smoothingTimeConstant = 0.3; this.lowAnalyser.minDecibels = -90; this.lowAnalyser.maxDecibels = -6;
      this.isoOut.connect(this.lowAnalyser);
      this.lowFreq = new Uint8Array(this.lowAnalyser.frequencyBinCount);
      this._startEar();
      this.freq = new Uint8Array(this.analyser.frequencyBinCount);
      const out = this.outputId ?? localStorage.getItem('resonance.audioOutput') ?? '';
      if (out && this.ctx.setSinkId) this.ctx.setSinkId(out).catch(() => {});
      this.time = new Uint8Array(this.analyser.fftSize);
    }
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  // the listener (listen.js): takes the live sound apart on the audio thread
  async _startEar() {
    try {
      // the audio thread loads modules on its own, past the page: hand it one ready script instead
      const src = await Promise.all(['listen.js', 'listen-weights.js', 'listen-worklet.js'].map((f) => fetch(new URL('./' + f, import.meta.url).href).then((r) => { if (!r.ok) throw new Error(f + ' ' + r.status); return r.text(); })));
      const url = URL.createObjectURL(new Blob([src.join('\n').replace(/^import .*$/gm, '').replace(/^export /gm, '')], { type: 'text/javascript' }));
      try { await this.ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
      const n = new AudioWorkletNode(this.ctx, 'resonance-listen', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 2, channelCountMode: 'explicit' });
      n.port.onmessage = (e) => this._heard(e.data);
      n.onprocessorerror = () => { console.warn('listener stopped, using the simple analysis'); this.ear = null; };
      this.isoOut.connect(n);
      this.ear = { node: n, t: 0, hits: [], part: [0, 0, 0, 0, 0], bass: 0, mel: 0, width: 0, build: 0, beat: null };
      this._sendSens();
    } catch (e) { console.warn('no audio worklet, using the simple analysis:', e.message); this.ear = null; }
  }
  _heard(d) {
    const E = this.ear; if (!E) return;
    E.t = performance.now() / 1000; if (d.hits.length) E.hits.push(...d.hits);
    E.part = d.part; E.bass = d.bass; E.mel = d.mel; E.width = d.width; E.build = d.build;
    if (d.beat) { E.beat = d.beat; E.beatT = E.t; }
  }
  setPartSens(k, v) { if (Math.abs(v - 1) < 0.015) delete this.partSens[k]; else this.partSens[k] = v; localStorage.setItem('resonance.partSens', JSON.stringify(this.partSens)); this._sendSens(); }
  _sendSens() { const s = this.partSens, o = {}; for (const k of ['kick', 'snare', 'hat', 'ohat', 'perc', 'bassn', 'meln', 'voxn']) o[k] = s[k] ?? (k === 'ohat' ? s.hat : undefined) ?? 1; this.ear?.node.port.postMessage({ sens: o }); }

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

  async listOutputs() {
    try {
      let devs = await navigator.mediaDevices.enumerateDevices();
      // without an audio permission the devices come without ids / names: ask once, then list again
      if (devs.some((d) => d.kind === 'audiooutput' && (!d.deviceId || !d.label))) {
        try { const st = await navigator.mediaDevices.getUserMedia({ audio: true }); st.getTracks().forEach((t) => t.stop()); devs = await navigator.mediaDevices.enumerateDevices(); } catch (_) {}
      }
      return devs.filter((d) => d.kind === 'audiooutput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications').map((d, i) => ({ id: d.deviceId, label: d.label || `Output ${i + 1}` }));
    } catch (_) {
      return [];
    }
  }
  // where you hear it (audio files, timecode songs, the input when "Listen" is on): '' = the system default
  async setOutput(id) {
    this.outputId = id || '';
    localStorage.setItem('resonance.audioOutput', this.outputId);
    if (this.ctx && this.ctx.setSinkId) await this.ctx.setSinkId(this.outputId);
  }
  // hear a live input (microphone / line in) through the output; files always play
  setListen(on) {
    this.listen = !!on;
    localStorage.setItem('resonance.audioListen', on ? '1' : '0');
    if (this.monitorGain && !this.mediaEl) this.monitorGain.gain.value = this.listen && this.stream && this.inputLabel !== 'System audio' ? 1 : 0;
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
        echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 },
      },
    });
    this.stream = stream;
    this.source = this.ctx.createMediaStreamSource(stream);
    this.source.connect(this.inputGain);
    this.inputLabel = label || 'Microphone';
    this.monitorGain.gain.value = (this.listen ?? localStorage.getItem('resonance.audioListen') === '1') ? 1 : 0;
  }

  // capture what is playing on the system (Electron grants 'loopback'; on a Mac the picture has to stay on for the sound)
  async useSystemAudio() {
    await this.ensureCtx();
    this._disconnect();
    const stream = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true });
    stream.getVideoTracks().forEach((t) => { if (window.resonanceNative?.mac) t.enabled = false; else t.stop(); });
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

  _fireBeat(t, manual = false, ear = false) {
    this.beat = 1;
    this.beatCount++;
    this._lastBeatT = t;
    this.kickT = 0;
    if (!manual && !ear) {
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
    // the listener's beat position pulls the clock in by running it a little faster / slower (never jumping back)
    let pull = 0;
    if (this._phErr) { pull = Math.max(-0.2 * dt * this.bpm / 60, Math.min(0.3 * dt * this.bpm / 60, this._phErr * Math.min(1, dt * 4))); this._phErr -= pull; if (Math.abs(this._phErr) < 1e-3) this._phErr = 0; }
    this.phase += dt * (this.bpm / 60) + pull;
    if (this.phase >= 1) this.phase -= Math.floor(this.phase);
    this.beat = Math.max(0, this.beat - dt * 4);
    this.clock += dt * (this.bpm / 60);
    this.kickT += dt;
    this.drop = Math.max(0, this.drop - dt / 4);

    if (!this.analyser || !this.source) {
      const k = Math.pow(0.02, dt);
      if (this.parts) for (const key in this.parts) this.parts[key] *= k;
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
    let low = false;
    const lowBand = (lo, hi) => {
      if (!low) { this.lowAnalyser.getByteFrequencyData(this.lowFreq); low = true; }
      const F = this.lowFreq, bz = nyq / F.length, a = Math.max(1, Math.round(lo / bz)), b = Math.max(a, Math.round(hi / bz)); let s = 0; for (let i = a; i <= b; i++) s += F[i]; return s / ((b - a + 1) * 255);
    };
    for (const [key, c] of this._custom) {
      if (t - c.used > 3) { this._custom.delete(key); delete this._peaks['c' + key]; continue; }
      const raw = c.hi <= 500 && this.lowAnalyser ? lowBand(c.lo, c.hi) : band(c.lo, c.hi);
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

    this._spectrum(nyq, binHz, isoAt);
    if (this.ear && t - this.ear.t < 0.5) { this._fromEar(t, dt, isoBand); return; }

    // ---- without the listener (no audio worklet): the simple analysis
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

    // instrument parts: kick, snare / clap, hi-hat, bass line, melody, vocals
    this._parts(t, dt, nyq, isoAt);
  }

  _spectrum(nyq, binHz, isoAt) {
    const n = this.freq.length;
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

  // what the listener heard since the last update -> parts (0..1), hits (counters), beats, tempo
  _fromEar(t, dt, isoBand) {
    const E = this.ear, ps = this.parts || (this.parts = {}), N = this.partHits || (this.partHits = {}), sens = (k) => this.partSens[k] ?? 1;
    const S = this._es || (this._es = { pk: {}, fl: {}, lastKick: -9, bn: [0.45, 0.55], mn: [0.4, 0.6] });
    const IS = { kick: [35, 130], snare: [200, 6000], hat: [6000, 15000], ohat: [5000, 15000], perc: [150, 5000], bassn: [35, 250], meln: [250, 6000], voxn: [250, 4000] };
    const DEC = { kick: 0.16, snare: 0.18, hat: 0.08, ohat: 0.25, perc: 0.14, any: 0.14, bassn: 0.2, meln: 0.25, voxn: 0.3 };
    for (const k in DEC) { ps[k] = (ps[k] || 0) * Math.exp(-dt / DEC[k]); N[k] ??= 0; }
    let beat = false;
    for (const k of E.hits) {
      if (isoBand(...IS[k]) < 0.2) continue; // a band killed on the isolator is not heard
      N[k]++; ps[k] = 1;
      if (k === 'kick') { S.lastKick = t; beat = true; }
      if (k === 'kick' || k === 'snare' || k === 'hat' || k === 'ohat' || k === 'perc') { N.any++; ps.any = 1; if (k !== 'hat' && k !== 'ohat' && t - S.lastKick > 4) beat = true; } // no kick in this part of the track: the other drums give the beat
    }
    E.hits.length = 0;
    if (beat && t - this._lastBeatT > 0.1) this._fireBeat(t, false, true);
    // levels: how loud the part is in the mix, opened up between its own quiet and loud moments
    const lev = (k, i, iso, up, down) => {
      const v = E.part[i] * isoBand(...iso) * (sens(k) > 1 ? 1 + (sens(k) - 1) : sens(k));
      S.pk[k] = Math.max(v, (S.pk[k] ?? 0.4) * Math.pow(0.5, dt / 8), 0.25);
      const f = S.fl[k] ?? v; S.fl[k] = v < f ? v : f + (v - f) * (1 - Math.exp(-dt / 6));
      const lo = Math.min(S.fl[k], S.pk[k] * 0.6), x = Math.min(1, Math.max(0, (v - lo) / (S.pk[k] - lo))) * Math.min(1, Math.max(0, (v - 0.12) / 0.2)), p = ps[k] || 0;
      ps[k] = p + (x - p) * (1 - Math.exp(-dt / (x > p ? up : down)));
    };
    lev('drums', 0, [40, 12000], 0.01, 0.12); lev('bassline', 1, [35, 250], 0.02, 0.15); lev('melody', 2, [250, 9000], 0.03, 0.2); lev('vocal', 3, [250, 6000], 0.03, 0.2); lev('fx', 4, [500, 14000], 0.05, 0.3);
    // notes: 0..1 between the lowest and highest note of the last ~20 s; C..B as 0..1
    const glide = (k, v, tau) => { ps[k] = (ps[k] ?? v) + (v - (ps[k] ?? v)) * (1 - Math.exp(-dt / tau)); };
    const span = (note, R) => { const c = (R[0] + R[1]) / 2, r = 1 - Math.exp(-dt / 20); R[0] += (c - R[0]) * r; R[1] += (c - R[1]) * r; R[0] = Math.min(R[0], note); R[1] = Math.max(R[1], note); const w = Math.max(5, R[1] - R[0]), m = (R[0] + R[1]) / 2; return Math.min(1, Math.max(0, 0.5 + (note - m) / w)); };
    if (E.bass) { if (S.bn[0] < 1) S.bn = [E.bass - 2, E.bass + 2]; glide('bassnote', span(E.bass, S.bn), 0.03); } else ps.bassnote ??= 0;
    if (E.mel) { if (S.mn[0] < 1) S.mn = [E.mel - 3, E.mel + 3]; glide('leadnote', span(E.mel, S.mn), 0.03); }  else ps.leadnote ??= 0;
    const nt = E.part[2] > 0.3 && E.mel ? E.mel : E.bass; ps.notecol = nt ? (((Math.round(nt) % 12) + 12) % 12) / 12 : ps.notecol ?? 0;
    glide('width', Math.min(1, E.width * 1.4), 0.1); glide('build', E.build, 0.15);
    // tempo and where the beats lie
    if (E.beat) {
      const b = E.beat; E.beat = null;
      if (b.conf > 0.12) {
        if (this.bpmSource === 'auto') this.bpm = b.bpm;
        if (Math.abs(this.bpm / b.bpm - 1) < 0.02) { let e = (b.phase + (t - E.beatT) * this.bpm / 60 - this.phase) % 1; if (e > 0.5) e -= 1; if (e < -0.5) e += 1; if (this.bpmSource === 'auto' || Math.abs(e) < 0.25) this._phErr = Math.abs(e) < 0.02 ? 0 : e; } // (a tapped beat stays where it was tapped)
      }
    }
  }

  // Simple version, used only when the listener cannot run. Instrument parts from one mixed signal (approximate, no AI stems): the spectrum is split into its harmonic
  // part (steady tones: bass line, melody, voice; median over time) and its percussive part (short broadband hits:
  // drums; median over frequency). Drums are onsets in the percussive part of their range, the tonal parts are
  // levels of the harmonic part. Each is auto-ranged like the bands; the drums also count hits (for triggers).
  _parts(t, dt, nyq, isoAt) {
    const F = this.beatFreq, N = F.length, bHz = nyq / N;
    const top = Math.min(N, Math.ceil(16500 / bHz));
    const S = this._st || (this._st = {
      ring: Array.from({ length: 13 }, () => new Float32Array(N)), ri: 0, mag: new Float32Array(N), H: new Float32Array(N), P: new Float32Array(N),
      tmp: new Float32Array(32), avg: {}, last: {}, prev: {}, pk: {}, fl: {},
    });
    const g = this.gain;
    const mag = S.ring[S.ri]; S.ri = (S.ri + 1) % S.ring.length;
    for (let b = 1; b < top; b++) mag[b] = Math.pow(10, F[b] / 20) * g * Math.min(1, isoAt(b * bHz));
    const tmp = S.tmp, med = (n) => { // insertion sort of tmp[0..n)
      for (let i = 1; i < n; i++) { const v = tmp[i]; let j = i - 1; while (j >= 0 && tmp[j] > v) { tmp[j + 1] = tmp[j]; j--; } tmp[j + 1] = v; }
      return tmp[n >> 1];
    };
    const R = S.ring.length;
    for (let b = 1; b < top; b++) {
      for (let k = 0; k < R; k++) tmp[k] = S.ring[k][b];
      const H = med(R);
      const w = b * bHz < 400 ? 2 : b * bHz < 2000 ? 5 : 9; // narrower window in the lows (few bins there)
      let n = 0;
      for (let k = Math.max(1, b - w); k <= Math.min(top - 1, b + w) && n < 32; k++) tmp[n++] = mag[k];
      const P = med(n);
      const h2 = H * H, p2 = P * P, d = h2 + p2 + 1e-12, m2 = mag[b] * mag[b];
      S.H[b] = m2 * (h2 / d); S.P[b] = m2 * (p2 / d);
    }
    const sum = (A, lo, hi) => { let e = 0; for (let b = Math.max(1, Math.floor(lo / bHz)); b <= Math.min(top - 1, Math.ceil(hi / bHz)); b++) e += A[b]; return e; };
    const ps = this.parts || (this.parts = { kick: 0, snare: 0, hat: 0, bassline: 0, melody: 0, vocal: 0 });
    const hits = this.partHits || (this.partHits = { kick: 0, snare: 0, hat: 0 });
    // auto range: recent peak (slow fall) over a floor that creeps up
    const range = (k, v) => {
      S.pk[k] = Math.max(v, (S.pk[k] || 1e-9) * Math.pow(0.5, dt / 5), 1e-9);
      const f = S.fl[k] === undefined ? v : S.fl[k];
      S.fl[k] = v < f ? v : f + (v - f) * (1 - Math.exp(-dt / 4));
      const lo = Math.min(S.fl[k], S.pk[k] * 0.8);
      return Math.min(1, Math.max(0, (v - lo) / Math.max(1e-12, S.pk[k] - lo)));
    };
    // drums: a hit when the percussive energy jumps well above its recent average and the hit is mostly
    // percussive in its range (a bass note starting is not a kick)
    const drum = (k, e, pure, thr, gap, decay) => {
      const a = S.avg[k] === undefined ? e : S.avg[k];
      S.avg[k] = a + (e - a) * (1 - Math.exp(-dt / 0.6));
      const rising = e > (S.prev[k] || 0) * 1.15; S.prev[k] = e;
      const pk = (S.pk[k] = Math.max(e, (S.pk[k] || 1e-9) * Math.pow(0.5, dt / 6)));
      if (rising && pure && e > a * thr && e > pk * 0.12 && e > 1e-9 && t - (S.last[k] || 0) > gap) {
        S.last[k] = t; hits[k]++;
        ps[k] = Math.max(ps[k], Math.min(1, 0.55 + 0.45 * e / pk));
      }
      ps[k] *= Math.exp(-dt / decay);
    };
    const pK = sum(S.P, 35, 130), hK = sum(S.H, 35, 130);
    const pS = sum(S.P, 1200, 6500), hS = sum(S.H, 1200, 6500);
    const pH = sum(S.P, 7000, 16000), hH = sum(S.H, 7000, 16000);
    drum('kick', pK, pK > hK * 2, 1.9, 0.12, 0.16);
    // snare / clap: a noise burst in the upper mids that is not just the click of a kick or a hi-hat
    drum('snare', pS, pS > hS * 1.2 && pS > pK * 0.04 && pS > pH * 0.6, 1.8, 0.1, 0.18);
    drum('hat', pH, pH > hH && pH > pS * 0.35, 1.6, 0.05, 0.08);
    // tonal parts: levels of the harmonic part, gated by their share of the sound (so a leftover is not
    // stretched up to full by the auto range)
    const sm = (k, v, up, down) => { ps[k] += (v - ps[k]) * (1 - Math.exp(-dt / (v > ps[k] ? up : down))); };
    const gate = (x, a, b) => Math.min(1, Math.max(0, (x - a) / (b - a)));
    const hb = sum(S.H, 35, 250), hm = sum(S.H, 250, 9000), all = sum(S.H, 35, 16000) + sum(S.P, 35, 16000) + 1e-12;
    // (a kick's own tail is tonal too: right after a kick the bass line listens less)
    sm('bassline', range('bassline', hb) * gate(hb / all, 0.08, 0.3) * (1 - Math.min(1, ps.kick * 1.4)), 0.04, 0.25);
    sm('melody', range('melody', hm) * gate(hm / all, 0.06, 0.25), 0.04, 0.3);
    // voice: harmonic sound with formants. Through the peaks of its harmonics (250 Hz - 4 kHz) a voice's spectrum
    // has strong bumps and dips around its overall slope; most synths and plain tones fall off smoothly.
    let res = 0;
    {
      const lo = Math.max(2, Math.floor(250 / bHz)), hi = Math.min(top - 2, Math.ceil(4000 / bHz));
      let mxv = 0; for (let i = lo; i <= hi; i++) mxv = Math.max(mxv, S.H[i]);
      let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
      const px = S.px || (S.px = new Float32Array(128)), py = S.py || (S.py = new Float32Array(128));
      for (let i = lo; i <= hi && n < 128; i++) {
        const v = S.H[i];
        if (v > mxv * 1e-3 && v >= S.H[i - 1] && v > S.H[i + 1]) {
          const x = Math.log2(i * bHz), y = 10 * Math.log10(v);
          px[n] = x; py[n] = y; n++; sx += x; sy += y; sxx += x * x; sxy += x * y;
        }
      }
      if (n >= 5) {
        const sl = (n * sxy - sx * sy) / Math.max(1e-9, n * sxx - sx * sx), ic = (sy - sl * sx) / n;
        for (let i = 0; i < n; i++) { const d = py[i] - (ic + sl * px[i]); res += d * d; }
        res = Math.sqrt(res / n);
      }
    }
    S.form = (S.form ?? 0) + (gate(res, 4.5, 8) - (S.form ?? 0)) * (1 - Math.exp(-dt / 0.25));
    const hv = sum(S.H, 250, 4000);
    sm('vocal', range('vocal', hv) * gate(hv / all, 0.08, 0.3) * S.form, 0.05, 0.3);
  }

  // level 0..1 of any frequency range (auto-gained and smoothed like the bands); registers it on first use
  // or of a part of the music (part = 'kick', 'bassline' …, see SOUND_PARTS)
  bandLevel(lo, hi, part) {
    if (part) return this.source ? this.parts?.[part] || 0 : 0;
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
      parts: this.parts || { kick: 0, snare: 0, hat: 0, bassline: 0, melody: 0, vocal: 0 }, partHits: this.partHits || { kick: 0, snare: 0, hat: 0 },
    };
  }
}
