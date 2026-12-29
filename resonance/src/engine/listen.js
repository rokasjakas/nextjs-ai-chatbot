// The ear of the show: takes the live sound apart, sample block by sample block, independent of the picture.
// Runs in an audio worklet (listen-worklet.js); the same code computes the features the small network was trained on.
//   Features   two FFT sizes at once every 512 samples (~11 ms): 1024 (exact in time, for hits) and
//              4096 (exact in pitch, a band per semitone), each folded into logarithmic bands, loudness-independent
//   Network    dense + 2 GRU layers: hits (kick, snare, hats, percussion, bass notes, synth notes, voice) and
//              how loud each part of the mix is (drums, bass, melody, voice, noise / effects),
//              which note the bass line and the leading melody play
//   Tempo      autocorrelation of the hits over the last seconds + a phase that locks to them
export const HOP = 512;
export const N_FAST = 40, N_SLOW = 84, N_FEAT = N_FAST + N_SLOW + 1;
export const HITS = ['kick', 'snare', 'hat', 'ohat', 'perc', 'bassn', 'meln', 'voxn'];
export const BASS_LO = 26, BASS_N = 33, MEL_LO = 48, MEL_N = 50; // midi notes the network tells apart
export const PARTS = ['drums', 'bass', 'mel', 'vox', 'fx'];

export class FFT {
  constructor(n) {
    this.n = n; const m = this.m = n / 2; // a real transform through a complex one of half the size
    this.re = new Float64Array(m); this.im = new Float64Array(m); this.pow = new Float32Array(m + 1);
    this.cos = new Float64Array(m); this.sin = new Float64Array(m);
    for (let i = 0; i < m; i++) { this.cos[i] = Math.cos(2 * Math.PI * i / n); this.sin[i] = -Math.sin(2 * Math.PI * i / n); }
    this.rev = new Uint32Array(m); const b = Math.log2(m);
    for (let i = 0; i < m; i++) { let r = 0; for (let k = 0; k < b; k++) if (i >> k & 1) r |= 1 << (b - 1 - k); this.rev[i] = r; }
    this.win = new Float32Array(n); let s = 0;
    for (let i = 0; i < n; i++) s += this.win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n);
    this.norm = 4 / (s * s); // a full-scale sine = 1 at its peak
  }
  // power spectrum of the last n samples of a ring buffer that ends at position p
  run(ring, p) {
    const { n, m, re, im, rev, cos, sin, win, pow } = this, L = ring.length - 1;
    for (let i = 0; i < m; i++) { const j = rev[i], a = p - n + 2 * i; re[j] = ring[a & L] * win[2 * i]; im[j] = ring[(a + 1) & L] * win[2 * i + 1]; }
    for (let s = 2; s <= m; s <<= 1) {
      const h = s >> 1, st = n / s;
      for (let k = 0; k < h; k++) {
        const c = cos[k * st], d = sin[k * st];
        for (let i = k; i < m; i += s) {
          const j = i + h, x = re[j] * c - im[j] * d, y = re[j] * d + im[j] * c;
          re[j] = re[i] - x; im[j] = im[i] - y; re[i] += x; im[i] += y;
        }
      }
    }
    for (let k = 0; k <= m; k++) {
      const a = k % m, b = (m - k) % m, xr = (re[a] + re[b]) / 2, xi = (im[a] - im[b]) / 2, yr = (im[a] + im[b]) / 2, yi = (re[b] - re[a]) / 2;
      const c = k < m ? cos[k] : -1, d = k < m ? sin[k] : 0, r = xr + yr * c - yi * d, i = xi + yr * d + yi * c;
      pow[k] = (r * r + i * i) * this.norm;
    }
    return pow;
  }
}

// triangular bands, evenly spaced in pitch; in the lows (narrower than a bin) they interpolate between bins
function bands(count, lo, hi, n, sr) {
  const out = [], bin = sr / n, f = (i) => lo * Math.pow(hi / lo, i / (count - 1));
  for (let i = 0; i < count; i++) {
    const c = f(i) / bin, a = Math.min(f(i - 1) / bin, c - 1), b = Math.max(f(i + 1) / bin, c + 1), w = [];
    const from = Math.max(1, Math.ceil(a)); let s = 0;
    for (let k = from; k < b && k <= n / 2; k++) { const v = Math.max(0, k <= c ? (k - a) / (c - a) : (b - k) / (b - c)); w.push(v); s += v; }
    out.push({ from, w: Float32Array.from(w, (v) => v / (s || 1)) });
  }
  return out;
}

export class Features {
  constructor(sr) {
    this.sr = sr;
    this.fast = new FFT(1024); this.slow = new FFT(4096);
    this.bf = bands(N_FAST, 60, 16000, 1024, sr); this.bs = bands(N_SLOW, 30, 30 * Math.pow(2, (N_SLOW - 1) / 12), 4096, sr);
    this.ref = -60; this.out = new Float32Array(N_FEAT); this.db = -100;
  }
  // features of the block that ends at ring position p
  run(ring, p, dt) {
    const F = this.fast.run(ring, p), S = this.slow.run(ring, p), o = this.out;
    let mx = 1e-10;
    const put = (P, B, off) => { for (let i = 0; i < B.length; i++) { const { from, w } = B[i]; let e = 0; for (let k = 0; k < w.length; k++) e += P[from + k] * w[k]; if (e > mx) mx = e; o[off + i] = 10 * Math.log10(e + 1e-10); } };
    put(F, this.bf, 0); put(S, this.bs, N_FAST);
    // everything is measured against the recent loudest band, so the volume of the mixer does not matter
    const top = 10 * Math.log10(mx); this.db = top;
    this.ref = top > this.ref ? this.ref + (top - this.ref) * (1 - Math.exp(-dt / 0.05)) : this.ref + (top - this.ref) * (1 - Math.exp(-dt / 6));
    const r = Math.max(this.ref, -75);
    for (let i = 0; i < N_FAST + N_SLOW; i++) o[i] = Math.max(-1, Math.min(1.5, (o[i] - r + 60) / 40)); // -60 dB .. top = 0 .. 1.5
    o[N_FEAT - 1] = Math.max(-1, Math.min(1.5, (top - r + 60) / 40));
    return o;
  }
}

// ------------------------------------------------------------------ network
// weights: { name: { s: [rows, cols], d: base64 int8, k: base64 float32 scale per row } }
const b64 = (s) => { // worklets have no atob
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/', T = new Uint8Array(128); for (let i = 0; i < 64; i++) T[A.charCodeAt(i)] = i;
  const n = s.length, pad = s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0, o = new Uint8Array((n / 4) * 3 - pad);
  for (let i = 0, p = 0; i < n; i += 4) { const v = (T[s.charCodeAt(i)] << 18) | (T[s.charCodeAt(i + 1)] << 12) | (T[s.charCodeAt(i + 2)] << 6) | T[s.charCodeAt(i + 3)]; o[p++] = v >> 16; if (p < o.length) o[p++] = (v >> 8) & 255; if (p < o.length) o[p++] = v & 255; }
  return o;
};
const unpack = (w) => { const [r, c] = w.s, d = new Int8Array(b64(w.d).buffer), k = new Float32Array(b64(w.k).buffer), o = new Float32Array(r * c); for (let i = 0; i < r; i++) for (let j = 0; j < c; j++) o[i * c + j] = d[i * c + j] * k[i]; return o; };
const sig = (x) => 1 / (1 + Math.exp(-x));
function mul(W, x, n, m, out) { // out = W · x
  for (let i = 0, p = 0; i < n; i++) {
    let a = 0, b = 0, c = 0, d = 0, j = 0;
    for (; j + 3 < m; j += 4, p += 4) { a += W[p] * x[j]; b += W[p + 1] * x[j + 1]; c += W[p + 2] * x[j + 2]; d += W[p + 3] * x[j + 3]; }
    for (; j < m; j++, p++) a += W[p] * x[j];
    out[i] = a + b + c + d;
  }
}
class GRU {
  constructor(w, n) { this.W = unpack(w[n + '.weight_ih_l0']); this.U = unpack(w[n + '.weight_hh_l0']); this.b = unpack(w[n + '.bias_ih_l0']); this.c = unpack(w[n + '.bias_hh_l0']); const h = this.n = w[n + '.weight_hh_l0'].s[1]; this.m = w[n + '.weight_ih_l0'].s[1]; this.h = new Float32Array(h); this.x = new Float32Array(3 * h); this.y = new Float32Array(3 * h); }
  step(x) { const { n, h, b, c } = this, X = this.x, Y = this.y; mul(this.W, x, 3 * n, this.m, X); mul(this.U, h, 3 * n, n, Y);
    for (let i = 0; i < n; i++) { const r = sig(X[i] + b[i] + Y[i] + c[i]), z = sig(X[n + i] + b[n + i] + Y[n + i] + c[n + i]), q = Math.tanh(X[2 * n + i] + b[2 * n + i] + r * (Y[2 * n + i] + c[2 * n + i])); h[i] = (1 - z) * q + z * h[i]; }
    return h; }
}
export class Net {
  constructor(w) {
    this.A = unpack(w['a.weight']); this.ab = unpack(w['a.bias']); this.H = w['a.weight'].s[0]; this.O = unpack(w['o.weight']); this.ob = unpack(w['o.bias']); this.K = w['o.weight'].s[0];
    this.g1 = new GRU(w, 'g1'); this.g2 = new GRU(w, 'g2'); this.in = new Float32Array(3 * N_FEAT); this.z = new Float32Array(this.H); this.j = new Float32Array(2 * this.H); this.o = new Float32Array(this.K);
    this.past = Array.from({ length: 5 }, () => new Float32Array(N_FEAT)); this.i = 0;
  }
  step(f) {
    const P = this.past, i = this.i++, N = N_FEAT, x = this.in; if (!i) for (const q of P) q.set(f); P[i % 5].set(f);
    const p1 = P[(i + 4) % 5], p4 = P[(i + 1) % 5];
    for (let k = 0; k < N; k++) { x[k] = f[k]; x[N + k] = (f[k] - p1[k]) * 2; x[2 * N + k] = f[k] - p4[k]; }
    const z = this.z; mul(this.A, x, this.H, 3 * N, z); for (let k = 0; k < this.H; k++) z[k] = Math.max(0, z[k] + this.ab[k]);
    const a = this.g1.step(z), b = this.g2.step(a); this.j.set(a); this.j.set(b, this.H); mul(this.O, this.j, this.K, 2 * this.H, this.o);
    for (let k = 0; k < this.K; k++) this.o[k] = (k < 13 ? sig(this.o[k] + this.ob[k]) : this.o[k] + this.ob[k]);
    return this.o;
  }
}

// ------------------------------------------------------------------ notes
// the network's opinion per note, gathered over a few blocks; a new note has to win clearly before it replaces the old
class Note {
  constructor(from, n, lo) { this.from = from; this.n = n; this.lo = lo; this.p = new Float32Array(n); this.note = 0; this.conf = 0; }
  run(o, dt, fresh) {
    const { from, n, p } = this, k = 1 - Math.exp(-dt / (fresh ? 0.02 : 0.045)); let mx = -1e9, s = 0; for (let i = 0; i < n; i++) mx = Math.max(mx, o[from + i]);
    for (let i = 0; i < n; i++) s += Math.exp(o[from + i] - mx);
    let b = 0; for (let i = 0; i < n; i++) { p[i] += (Math.exp(o[from + i] - mx) / s - p[i]) * k; if (p[i] > p[b]) b = i; }
    this.conf = p[b]; const cur = this.note ? p[this.note - this.lo] : 0;
    if (p[b] > 0.25 && p[b] > cur * 1.3) this.note = this.lo + b;
    return this.note;
  }
}

// ------------------------------------------------------------------ tempo and beat phase
class Tempo {
  constructor(fps) { this.fps = fps; this.n = Math.round(fps * 10); this.e = new Float32Array(this.n); this.i = 0; this.bpm = 0; this.conf = 0; this.cand = 0; this.candN = 0; }
  push(v) { this.e[this.i++ % this.n] = v; }
  at(k) { return this.e[(this.i - 1 - k + this.n * 4) % this.n]; } // k frames ago
  run() {
    const N = Math.min(this.i, this.n), fps = this.fps; if (N < fps * 3.5) return null;
    const ac = (L) => { const a = Math.floor(L), f = L - a; let s = 0; const m = N - a - 1; for (let k = 0; k < m; k++) s += this.at(k) * (this.at(k + a) * (1 - f) + this.at(k + a + 1) * f); return s / m; };
    let z = 0, mean = 0; for (let k = 0; k < N; k++) { z += this.at(k) ** 2; mean += this.at(k); } z /= N; mean /= N; if (z < 1e-5) { this.conf = 0; return null; }
    const maxL = Math.min(N * 0.6, fps * 4), A = new Float32Array(Math.ceil(maxL) + 2); for (let l = Math.floor(fps * 0.14); l < A.length; l++) A[l] = ac(l);
    const get = (l) => { const a = Math.floor(l); return a + 1 < A.length ? A[a] * (1 - (l - a)) + A[a + 1] * (l - a) : 0; };
    let best = -1, bb = 0;
    for (let b = 60; b < 200; b *= 1.0025) {
      const L = fps * 60 / b; let s = 0, w = 0; for (const [h, g] of [[1, 1], [2, 0.9], [3, 0.5], [4, 0.9], [8, 0.6]]) if (L * h < maxL) { s += g * get(L * h); w += g; }
      s = s / w - 0.35 * get(L * 1.5) + 0.25 * get(L / 2); s *= Math.exp(-0.5 * (Math.log2(b / 128) / 0.45) ** 2);
      if (b > 0 && this.bpm && Math.abs(b / this.bpm - 1) < 0.02) s *= 1.12;
      if (s > best) { best = s; bb = b; }
    }
    // exact value: the longest multiple of the beat that still fits
    let L = fps * 60 / bb; for (const h of [4, 8]) { const c = L * h; if (c + 3 > maxL) break; let m = -1, q = c; for (let l = c - h * 0.35; l <= c + h * 0.35; l += 0.1) { const v = get(l); if (v > m) { m = v; q = l; } } L = q / h; }
    bb = fps * 60 / L; this.conf = Math.min(1, Math.max(0, best - mean * mean) / z * 2);
    if (this.bpm && Math.abs(bb / this.bpm - 1) < 0.03) { this.bpm += (bb - this.bpm) * 0.25; this.candN = 0; } else if (this.cand && Math.abs(bb / this.cand - 1) < 0.02) { if (++this.candN >= (this.bpm ? 4 : 1)) { this.bpm = bb; this.candN = 0; } } else { this.cand = bb; this.candN = 0; }
    if (!this.bpm) return null;
    // phase: where the beats lie (comb over the last 8 beats); time since the last beat in frames
    L = fps * 60 / this.bpm; let ph = 0, m = -1; for (let o = 0; o < L; o += 0.5) { let s = 0, w = 1; for (let k = 0; o + k * L < N - 1 && k < 12; k++, w *= 0.9) { const x = o + k * L, a = Math.floor(x); s += w * (this.at(a) * (1 - x + a) + this.at(a + 1) * (x - a)); } if (s > m) { m = s; ph = o; } }
    return { bpm: this.bpm, conf: this.conf, phase: ph / L };
  }
}

// ------------------------------------------------------------------ everything together
export const HIT_THR = { kick: 0.7, snare: 0.6, hat: 0.5, ohat: 0.3, perc: 0.4, bassn: 0.7, meln: 0.4, voxn: 0.9 }; // (voice starts are too unsure to be offered)
const GAP = { kick: 0.11, snare: 0.09, hat: 0.045, ohat: 0.08, perc: 0.06, bassn: 0.07, meln: 0.07, voxn: 0.12 };
export class Listener {
  constructor(sr, weights) {
    this.sr = sr; this.dt = HOP / sr; this.F = new Features(sr); this.net = new Net(weights); this.ring = new Float32Array(8192); this.p = 0; this.n = 0;
    this.bn = new Note(13, BASS_N, BASS_LO); this.mn = new Note(13 + BASS_N, MEL_N, MEL_LO); this.tempo = new Tempo(sr / HOP); this.t = 0;
    this.arm = {}; this.last = {}; this.sens = {}; this.hitsN = {}; for (const k of HITS) { this.arm[k] = true; this.last[k] = -9; this.sens[k] = 1; this.hitsN[k] = 0; }
    this.part = new Float32Array(PARTS.length); this.bass = 0; this.mel = 0; this.ll = 1e-9; this.rr = 1e-9; this.lr = 0; this.width = 0; this.hiS = 0; this.hiL = 0; this.build = 0; this.beat = null;
  }
  // L, R: one block of samples. cb(frame) once per hop
  push(L, R, cb) {
    for (let i = 0; i < L.length; i++) {
      const l = L[i], r = R ? R[i] : l, m = (l + r) * 0.5; this.ring[this.p++ & 8191] = m;
      this.ll = this.ll * 0.9998 + l * l * 0.0002; this.rr = this.rr * 0.9998 + r * r * 0.0002; this.lr = this.lr * 0.9998 + l * r * 0.0002;
      if (++this.n === HOP) { this.n = 0; cb(this.frame()); }
    }
  }
  frame() {
    const dt = this.dt; this.t += dt; const f = this.F.run(this.ring, this.p, dt), quiet = this.F.db < -72, o = this.net.step(f), hits = [], prob = {};
    for (let k = 0; k < HITS.length; k++) {
      const h = HITS[k], v = quiet ? 0 : o[k], thr = Math.min(0.97, Math.max(0.03, 1 - (1 - HIT_THR[h]) * this.sens[h])); prob[h] = v;
      if (this.arm[h] && v > thr && this.t - this.last[h] > GAP[h]) { this.arm[h] = false; this.last[h] = this.t; this.hitsN[h]++; hits.push(h); } else if (v < thr * 0.6) this.arm[h] = true;
    }
    for (let i = 0; i < PARTS.length; i++) this.part[i] = quiet ? 0 : o[HITS.length + i];
    this.tempo.push(quiet ? 0 : o[0] + 0.5 * o[1] + 0.25 * o[2] + 0.3 * o[3] + 0.15 * o[4] + 0.15 * o[5]);
    const fr = Math.round(this.t / dt); this.beat = fr % 47 === 0 ? this.tempo.run() : null;
    // notes: only while that part plays
    if (this.part[1] > 0.25) this.bass = this.bn.run(o, dt, this.t - this.last.bassn < 0.12);
    if (this.part[2] > 0.25) this.mel = this.mn.run(o, dt, this.t - this.last.meln < 0.12);
    const c = this.lr / Math.sqrt(this.ll * this.rr + 1e-18); this.width += ((quiet ? 0 : Math.min(1, Math.max(0, 1 - c))) - this.width) * (1 - Math.exp(-dt / 0.15));
    // build-up: the highs / noise climb above where they were in the last seconds
    let hi = 0; for (let i = 26; i < 40; i++) hi += Math.max(0, f[i]); hi = hi / 14 + 0.6 * this.part[4]; if (quiet) hi = 0;
    this.hiS += (hi - this.hiS) * (1 - Math.exp(-dt / 0.8)); this.hiL += (hi - this.hiL) * (1 - Math.exp(-dt / 7));
    this.build += (Math.min(1, Math.max(0, (this.hiS - this.hiL - 0.06) * 3.2)) - this.build) * (1 - Math.exp(-dt / 0.4));
    return { t: this.t, hits, prob, part: this.part, bass: this.bass, mel: this.mel, width: this.width, build: this.build, beat: this.beat, db: this.F.db };
  }
}
