// "Listens to" block of a node: pick on the live spectrum which part of the sound drives the node.
// Drag across the spectrum to choose the range (drag its edges to adjust), or press a preset. The meter on the
// right shows the range's level, the line on it is the hit threshold (a hit = the node's kick).
import { help } from './help.js';
import { h } from './widgets.js';
import { SOUND_PRESETS, defaultSound } from '../engine/soundband.js';
import { SOUND_PARTS } from '../engine/params.js';

const F0 = 30, F1 = 16000;
const xOfF = (f, W) => (Math.log(f / F0) / Math.log(F1 / F0)) * W;
const fOfX = (x, W) => F0 * Math.pow(F1 / F0, Math.max(0, Math.min(1, x / W)));
const fmt = (f) => (f >= 1000 ? (f / 1000).toFixed(f >= 10000 ? 0 : 1) + ' kHz' : Math.round(f) + ' Hz');

// the spectrum picker on its own: o = { lo, hi } (Hz, changed in place). level() = 0..1.5 for the meter,
// thr: an object with .thr (a draggable hit line on the meter), hit() = true right after a hit
export function spectrumPicker(o, app, { level, thr, hit } = {}) {
  o.lo ??= 45; o.hi ??= 110;
  const W = 250, H = 64;
  const cv = h('canvas', { class: 'sb-cv', width: W * 2, height: H * 2, title: 'Drag across the spectrum to choose the part of the sound (drag an edge to adjust it)' });
  const meter = h('canvas', { class: 'sb-meter', width: 24, height: H * 2, title: thr ? 'Level of the chosen range · line = hit threshold (drag it)' : 'Level of the chosen range' });
  const info = h('div', { class: 'sb-info' });
  // instead of a range: a part of the music the listener takes out (kick, bass line, voice …)
  const partSel = h('select', { class: 'sb-part', title: 'Follow a part of the music instead of a frequency range', onchange: (e) => { if (e.target.value) o.part = e.target.value; else delete o.part; setInfo(); } },
    h('option', { value: '' }, 'Frequency range (drag above)'), ...SOUND_PARTS.map(([k, l]) => h('option', { value: k }, l)));
  const setInfo = () => { info.textContent = o.part ? 'Follows: ' + (SOUND_PARTS.find(([k]) => k === o.part)?.[1] || o.part) : `${fmt(o.lo)} – ${fmt(o.hi)}`; cv.style.opacity = o.part ? 0.4 : 1; if (partSel) partSel.value = o.part || ''; };
  setInfo();
  let drag = null;
  const px = (e) => { const r = cv.getBoundingClientRect(); return ((e.clientX - r.left) / r.width) * W; };
  cv.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation(); cv.setPointerCapture(e.pointerId);
    delete o.part;
    const x = px(e), xl = xOfF(o.lo, W), xh = xOfF(o.hi, W);
    drag = Math.abs(x - xl) < 6 ? { edge: 'lo' } : Math.abs(x - xh) < 6 ? { edge: 'hi' } : { from: x };
  });
  cv.addEventListener('pointermove', (e) => {
    if (!drag) { const x = px(e); cv.style.cursor = Math.abs(x - xOfF(o.lo, W)) < 6 || Math.abs(x - xOfF(o.hi, W)) < 6 ? 'ew-resize' : 'crosshair'; return; }
    const f = fOfX(px(e), W);
    if (drag.edge === 'lo') o.lo = Math.min(f, o.hi - 5);
    else if (drag.edge === 'hi') o.hi = Math.max(f, o.lo + 5);
    else { const g = fOfX(drag.from, W); o.lo = Math.min(f, g); o.hi = Math.max(f, g, o.lo + 5); }
    o.lo = Math.round(o.lo); o.hi = Math.round(o.hi); setInfo();
  });
  cv.addEventListener('pointerup', () => { drag = null; });
  if (thr) {
    let mDrag = false;
    const setThr = (e) => { const r = meter.getBoundingClientRect(); thr.thr = Math.max(0.05, Math.min(1.2, (1 - (e.clientY - r.top) / r.height) * 1.5)); };
    meter.addEventListener('pointerdown', (e) => { e.stopPropagation(); mDrag = true; meter.setPointerCapture(e.pointerId); setThr(e); });
    meter.addEventListener('pointermove', (e) => { if (mDrag) setThr(e); });
    meter.addEventListener('pointerup', () => { mDrag = false; });
  }
  const presets = h('div', { class: 'sb-presets' }, ...SOUND_PRESETS.map(([n, lo, hi]) => h('button', { class: 'small', onclick: (e) => { e.stopPropagation(); delete o.part; o.lo = lo; o.hi = hi; setInfo(); } }, n)));
  const g = cv.getContext('2d'), gm = meter.getContext('2d');
  const loop = () => {
    if (!cv.isConnected) { if (!cv._seen && (cv._w = (cv._w || 0) + 1) < 300) requestAnimationFrame(loop); return; }
    cv._seen = true;
    requestAnimationFrame(loop);
    const S = app?.audio?.spectrum; g.setTransform(2, 0, 0, 2, 0, 0);
    g.fillStyle = '#0d0d10'; g.fillRect(0, 0, W, H);
    const xl = xOfF(o.lo, W), xh = xOfF(o.hi, W);
    g.fillStyle = '#d9775726'; g.fillRect(xl, 0, xh - xl, H);
    if (S) {
      const n = S.length;
      for (let i = 0; i < n; i++) {
        const x = (i / n) * W, v = S[i] / 255, inb = x >= xl && x <= xh;
        g.fillStyle = inb ? '#ffb38a' : '#4a4a55';
        g.fillRect(x, H - v * H, W / n + 0.3, v * H);
      }
    }
    g.fillStyle = '#d97757'; g.fillRect(xl - 1, 0, 2, H); g.fillRect(xh - 1, 0, 2, H);
    g.fillStyle = '#777'; g.font = '8px sans-serif';
    for (const f of [50, 100, 250, 500, 1000, 2500, 5000, 10000]) { const x = xOfF(f, W); g.fillRect(x, H - 3, 1, 3); g.fillText(f >= 1000 ? f / 1000 + 'k' : String(f), x + 2, 9); }
    const L = level ? level() : 0, ht = hit ? hit() : false;
    gm.setTransform(2, 0, 0, 2, 0, 0);
    gm.fillStyle = ht ? '#fff' : '#0d0d10'; gm.fillRect(0, 0, 12, H);
    gm.fillStyle = '#d97757'; const lh = Math.min(1, L / 1.5) * H; gm.fillRect(2, H - lh, 8, lh);
    if (thr) { const ty = H - Math.min(1, (thr.thr ?? 0.55) / 1.5) * H; gm.fillStyle = '#fff'; gm.fillRect(0, ty, 12, 1.5); }
  };
  requestAnimationFrame(loop);
  return h('div', { class: 'sb-pick' }, h('div', { class: 'sb-row' }, cv, meter), info, presets, partSel);
}

// node: anything with a .sound property (a patch node or a composition node); holder: where the renderer keeps
// its band state (st.L / st.hit) for the meter
export function soundBandUI(node, app, holderFn) {
  const wrap = h('div', { class: 'sb-wrap' });
  const draw = () => {
    wrap.innerHTML = '';
    const sb = node.sound;
    const on = !!sb?.on;
    const mode = h('select', { onchange: (e) => { if (e.target.value === '1') node.sound = { ...(node.sound || defaultSound()), on: true }; else if (node.sound) node.sound.on = false; draw(); } },
      h('option', { value: '0', selected: !on }, 'All sound (bass / mid / high as usual)'),
      h('option', { value: '1', selected: on }, 'Only a part of the sound (pick it below)'));
    wrap.append(h('div', { class: 'param sb-mode' }, h('span', { class: 'pl' }, 'Listens to'), h('span'), mode));
    if (!on) return;
    const st = () => holderFn?.()?._snd;
    const pick = spectrumPicker(sb, app, { level: () => st()?.L ?? 0, thr: sb, hit: () => { const x = st(); return !!x && performance.now() - x.hit < 120; } });
    const gain = h('input', { type: 'range', min: '0.2', max: '4', step: '0.05', value: String(sb.gain ?? 1), oninput: (e) => { sb.gain = +e.target.value; gv.textContent = sb.gain.toFixed(2); } });
    const gv = h('span', { class: 'dim' }, (sb.gain ?? 1).toFixed(2));
    wrap.append(pick,
      h('div', { class: 'param sb-gain' }, h('span', { class: 'pl' }, 'Sensitivity'), h('span', { class: 'pv' }, gv), gain),
      help('Everything in this node that reacts to music (bass / mid / high / level, kicks, ♪ modulation) now follows only this range. Hits of the range count as kicks.'));
  };
  draw();
  return wrap;
}
