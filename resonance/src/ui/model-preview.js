// A small live preview of a 3D model (software rendered on a 2D canvas, no GPU context needed): it turns around and,
// for an animated model, plays its first animation. Used by the model picker of every 3D generator (hover = preview).
import { loadModelLite, modelPose, EXTRA_MODELS, MODEL_EXTRA0, MODEL_NAMES } from '../engine/models3d.js';
import { h } from './widgets.js';

const L = (() => { const v = [0.45, 0.6, 0.75], l = Math.hypot(...v); return v.map((x) => x / l); })();

export class ModelPreview {
  constructor(w = 230, hgt = 230) {
    this.canvas = h('canvas', { width: w * 2, height: hgt * 2, style: `width:${w}px;height:${hgt}px;border-radius:5px;background:#0b0b0d;display:block` });
    this.info = h('div', { class: 'hint', style: 'min-height:30px' });
    this.el = h('div', { style: 'display:flex;flex-direction:column;gap:6px' }, this.canvas, this.info);
    this.g = this.canvas.getContext('2d');
    this.i = -1; this.m = null; this.t0 = performance.now(); this.raf = 0;
  }
  show(i) {
    if (i === this.i) return;
    this.i = i; this.m = null; this.t0 = performance.now();
    const e = i >= MODEL_EXTRA0 ? EXTRA_MODELS[i - MODEL_EXTRA0] : null;
    this.info.textContent = 'loading…';
    loadModelLite(i, 2500).then((m) => {
      if (this.i !== i) return;
      let r = 0; for (let k = 0; k < m.V.length; k += 3) r = Math.max(r, Math.hypot(m.V[k], m.V[k + 2]), Math.abs(m.V[k + 1]));
      this.m = m; this.r = r || 1;
      const clips = m.A ? m.A.clips.map((c) => c.name) : null;
      this.info.textContent = (MODEL_NAMES[i] || '') + (clips ? ` · animated: ${clips.length} clip${clips.length > 1 ? 's' : ''} (${clips.slice(0, 4).join(', ')}${clips.length > 4 ? '…' : ''})` : '') + (m.C ? ' · colours' : '') + (e?.user ? ' · imported' : '');
    }).catch((err) => { if (this.i === i) this.info.textContent = 'cannot load: ' + err.message; });
    if (!this.raf) this._loop();
  }
  _loop() {
    this.raf = requestAnimationFrame(() => { this.raf = 0; if (!this.canvas.isConnected) { if (this.started) return; } else this.started = true; this.draw(); this._loop(); });
  }
  stop() { cancelAnimationFrame(this.raf); this.raf = 0; }
  draw() {
    const g = this.g, W = this.canvas.width, H = this.canvas.height;
    g.fillStyle = '#0b0b0d'; g.fillRect(0, 0, W, H);
    const m = this.m; if (!m) return;
    const t = (performance.now() - this.t0) / 1000;
    const V = m.A ? modelPose(m, 0, t).V : m.V, F = m.F, C = m.C, nt = F.length / 3;
    const a = t * 0.7 + 0.4, ca = Math.cos(a), sa = Math.sin(a), s = (Math.min(W, H) * 0.44) / (this.r * 1.08), cx = W / 2, cy = H / 2;
    const n = V.length / 3;
    if (!this.P || this.P.length < n * 3) this.P = new Float32Array(n * 3);
    const P = this.P;
    for (let i = 0; i < n; i++) { const x = V[i * 3], y = V[i * 3 + 1], z = V[i * 3 + 2]; P[i * 3] = x * ca + z * sa; P[i * 3 + 1] = y; P[i * 3 + 2] = -x * sa + z * ca; }
    if (!this.ord || this.ord.length < nt) { this.ord = new Uint32Array(nt); this.dep = new Float32Array(nt); }
    const ord = this.ord.subarray(0, nt), dep = this.dep;
    for (let k = 0; k < nt; k++) { ord[k] = k; dep[k] = P[F[k * 3] * 3 + 2] + P[F[k * 3 + 1] * 3 + 2] + P[F[k * 3 + 2] * 3 + 2]; }
    ord.sort((p, q) => dep[p] - dep[q]);   // far (smaller z, the camera looks from +z) first
    for (let k = 0; k < nt; k++) {
      const tr = ord[k], ia = F[tr * 3], ib = F[tr * 3 + 1], ic = F[tr * 3 + 2];
      const ax = P[ia * 3], ay = P[ia * 3 + 1], az = P[ia * 3 + 2], bx = P[ib * 3], by = P[ib * 3 + 1], bz = P[ib * 3 + 2], qx = P[ic * 3], qy = P[ic * 3 + 1], qz = P[ic * 3 + 2];
      const ux = bx - ax, uy = by - ay, uz = bz - az, vx = qx - ax, vy = qy - ay, vz = qz - az;
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const d = 0.22 + 0.78 * Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
      let r = 200, gg = 204, b = 214;
      if (C) { r = (C[ia * 4] + C[ib * 4] + C[ic * 4]) / 3; gg = (C[ia * 4 + 1] + C[ib * 4 + 1] + C[ic * 4 + 1]) / 3; b = (C[ia * 4 + 2] + C[ib * 4 + 2] + C[ic * 4 + 2]) / 3; }
      g.fillStyle = `rgb(${r * d | 0},${gg * d | 0},${b * d | 0})`; g.strokeStyle = g.fillStyle;
      g.beginPath(); g.moveTo(cx + ax * s, cy - ay * s); g.lineTo(cx + bx * s, cy - by * s); g.lineTo(cx + qx * s, cy - qy * s); g.closePath(); g.fill(); g.stroke();
    }
  }
}

// the model picker: a list (with search) and the live preview of the model under the mouse
export function openModelPicker(anchor, p, onPick, app, openPopover, closePopover) {
  openPopover(anchor, (pop) => {
    pop.classList.add('model-pop');
    const pv = new ModelPreview(230, 230);
    const list = h('div', { class: 'mp-list' });
    const q = h('input', { type: 'text', placeholder: 'Search models…' });
    const fill = () => {
      list.innerHTML = '';
      const f = q.value.trim().toLowerCase();
      for (const [v, label] of p.options) {
        if (f && !String(label).toLowerCase().includes(f)) continue;
        if (String(label).startsWith('(removed)')) continue;
        const e = v >= MODEL_EXTRA0 ? EXTRA_MODELS[v - MODEL_EXTRA0] : null;
        const it = h('button', { class: 'mp-item' + (v === Math.round(p.value) ? ' sel' : '') }, label, e?.clips ? h('span', { class: 'mp-tag' }, '▶ anim') : e?.user ? h('span', { class: 'mp-tag' }, 'yours') : null);
        it.onmouseenter = () => pv.show(v);
        it.onclick = () => { closePopover(); onPick(v); };
        list.append(it);
      }
    };
    q.addEventListener('input', fill); q.addEventListener('keydown', (e) => e.stopPropagation());
    fill();
    pop.append(h('div', { class: 'mp-wrap' },
      h('div', { class: 'mp-left' }, q, list, app?.importModelDialog ? h('button', { onclick: () => { closePopover(); app.importModelDialog((i) => onPick(i)); } }, '+ Import your own model…') : null),
      pv.el));
    pv.show(Math.round(p.value));
    setTimeout(() => { list.querySelector('.sel')?.scrollIntoView({ block: 'center' }); q.focus(); }, 0);
  });
}
