// Empty show: while the show has no layers, the stage loops the start-up logo build with a blinking
// arcade-style START GAME under it. START GAME adds the first layer and opens the Nodes page.
import { logoBuild } from './splash.js';

const PERIOD = 7.5; // seconds per loop of the build

export class EmptyShow {
  constructor(app, host) {
    this.app = app;
    this.el = document.createElement('div');
    this.el.className = 'empty-show hidden';
    this.cv = document.createElement('canvas');
    this.btn = document.createElement('button');
    this.btn.className = 'start-game';
    this.btn.innerHTML = '<span class="sg-arrow">▶</span><span class="sg-text">START GAME</span><span class="sg-arrow">◀</span>';
    this.btn.title = 'Add the first layer and start building with nodes';
    this.btn.onclick = () => app.startGame();
    this.el.append(this.cv, this.btn);
    host.append(this.el);
    this.on = false;
    this.img = new Image();
    this.img.onload = () => { this.build = logoBuild(this.cv, this.img, () => [this.el.clientWidth, this.el.clientHeight]); };
    this.img.src = 'assets/resonance-logo.svg';
    this.frame = this.frame.bind(this);
  }

  // shown while the show has no layers (on the pages that show the stage)
  update() {
    const want = this.app.project.layers.length === 0 && (this.app.tab === 'comp' || this.app.tab === 'nodes');
    if (want === this.on) return;
    this.on = want;
    this.el.classList.toggle('hidden', !want);
    if (want) { this.t0 = performance.now(); this.first = true; requestAnimationFrame(this.frame); }
  }

  frame(now) {
    if (!this.on) return;
    requestAnimationFrame(this.frame);
    if (!this.build || !this.el.clientWidth) return;
    const el = (now - this.t0) / 1000;
    if (el > PERIOD) this.first = false;
    const t = el % PERIOD;
    const r = this.build.draw(t, now, { logo: true });
    // the build fades out at the end of each loop and starts again
    const fade = t > PERIOD - 0.7 ? Math.max(0, (PERIOD - t) / 0.7) : 1;
    this.cv.style.opacity = fade.toFixed(3);
    this.btn.style.top = ((r.ly + r.lh) / r.dpr + r.lh / r.dpr * 0.72 + 52) + 'px';
    // START GAME appears after the first build and then stays
    this.btn.classList.toggle('show', !this.first || el > 2.6);
  }
}
