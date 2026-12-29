// Windows: freezes of about half a second that come again and again while something else (a pop-up, a recorder) lies over the
// window. The frames themselves take 1-3 ms then; the rest is Windows changing how it shows the window. "Steady" makes the
// window a hair transparent (254 of 255), so Windows always puts the screen together itself and has nothing to change.
// Auto: starts when such freezes are seen, and goes back when they come all the same.
import { perfEvent } from '../engine/perf.js';

const KEY = 'resonance.steady';
export class Steady {
  constructor(set) { this.set = set; this.on = false; this.t = []; this.failed = false; this.since = 0; this.start = performance.now(); this.apply(this.mode === 'on' || (this.mode === 'auto' && localStorage.getItem(KEY + '.helps') === '1'), 'as last time'); }
  get mode() { const m = localStorage.getItem(KEY); return m === 'on' || m === 'off' ? m : 'auto'; }
  set mode(m) { localStorage.setItem(KEY, m); localStorage.removeItem(KEY + '.helps'); this.failed = false; this.t.length = 0; this.apply(m === 'on', 'set in Settings'); }
  apply(on, why) { if (on === this.on) return; this.on = on; this.since = performance.now(); this.t.length = 0; this.set(on); perfEvent('info', `steady window ${on ? 'on' : 'off'}: ${why}`, 0, true); }
  // called for every slow frame: how long since the one before, how long our own code took
  slow(ms, cpu) {
    const now = performance.now();
    if (this.mode !== 'auto' || this.failed || document.hidden || ms < 250 || ms > 900 || cpu > ms * 0.2 || now - this.start < 15000 || now - this.since < 1500) return;
    this.t = this.t.filter((x) => now - x < 6000); this.t.push(now); if (this.t.length < 3) return;
    if (!this.on) { localStorage.setItem(KEY + '.helps', '1'); this.apply(true, `3 freezes in ${((now - this.t[0]) / 1000).toFixed(1)} s`); }
    else { this.failed = true; localStorage.removeItem(KEY + '.helps'); this.apply(false, 'the freezes came all the same'); }
  }
}
