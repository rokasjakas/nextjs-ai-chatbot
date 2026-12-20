import { MOD_SOURCES, LFO_RATES, EASES, envValue, defaultEnvelope } from '../engine/params.js';

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const k in attrs) {
    const v = attrs[k];
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function select(options, value, onchange, attrs = {}) {
  const s = h('select', { ...attrs, onchange: (e) => onchange(e.target.value) });
  for (const [v, label] of options) s.append(h('option', { value: v }, label));
  s.value = value;
  return s;
}

export function field(label, control) {
  return h('div', { class: 'field' }, h('label', {}, label), control);
}

const fmt = (p, v) => (p.int ? String(Math.round(v)) : Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2));

// Registry of live widgets updated every frame
export const live = new Set();
const live_ = live;
export function updateLive() {
  for (const w of live) {
    if (!w.el.isConnected) { live.delete(w); continue; }
    w.update();
  }
}

let popover;
let popCleanup = null;
export function closePopover() {
  if (!popover) popover = document.getElementById('popover');
  popover.classList.add('hidden');
  popover.innerHTML = '';
  if (popCleanup) { popCleanup(); popCleanup = null; }
}
export function openPopover(anchor, build) {
  if (!popover) popover = document.getElementById('popover');
  closePopover();
  popover.className = 'popover hidden';   // classes a previous popover added (wide, …) do not stick
  build(popover);
  popover.classList.remove('hidden');
  const r = anchor.getBoundingClientRect();
  const pw = Math.max(240, popover.offsetWidth), ph = popover.offsetHeight;
  let x = Math.min(window.innerWidth - pw - 8, r.left);
  let y = r.bottom + 4;
  if (y + ph > window.innerHeight - 8) y = r.top - ph - 4;
  popover.style.left = x + 'px';
  popover.style.top = Math.max(8, y) + 'px';
  const onDown = (e) => { if (!popover.contains(e.target) && e.target !== anchor) closePopover(); };
  setTimeout(() => document.addEventListener('pointerdown', onDown), 0);
  popCleanup = () => document.removeEventListener('pointerdown', onDown);
}

// Param slider with modulation + MIDI learn
export function paramControl(p, app, opts = {}) {
  if (p.colorOf && !opts.inColor) return h('span', { style: 'display:none' }); // shown inside its colour control
  if (p.color && !opts.inColor) return colorControl(p, app, opts);
  if (p.spd && !opts.noSpd) return h('div', { class: 'param-pair' }, paramControl(p, app, { ...opts, noSpd: true }), paramControl(p.spd, app, opts));
  if (p.push) {
    const b = h('button', { class: 'push-btn', title: 'Hold = on (bump) · right-click = learn MIDI / key' }, p.label);
    const off = () => { p.value = p.min; b.classList.remove('on'); };
    b.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; b.setPointerCapture(e.pointerId); p.value = p.max; b.classList.add('on'); });
    b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off);
    b.addEventListener('contextmenu', (e) => learnMenu(e, p, app));
    return h('div', { class: 'param push-row' }, h('span', { class: 'pl' }, ''), h('span'), b);
  }
  if (p.options) {
    const sel = select(p.options.map(([v, l]) => [String(v), l]), String(p.value), (v) => { p.set(+v); opts.onchange?.(); });
    // a list of 3D models: "+" imports your own model (it joins every model list)
    const isModels = p.options[0]?.[1] === 'Man (anatomy)' && app?.importModelDialog;
    const imp = isModels ? h('button', { class: 'modbtn', title: 'Import your own 3D model (GLB / glTF / OBJ / STL / PLY)', onclick: () => app.importModelDialog((i) => { p.set(i); opts.onchange?.(); }) }, '+') : null;
    const el = h('div', { class: 'param' }, h('span', { class: 'pl' }, p.label), h('span', { class: 'pv' }, imp), sel);
    let lastO = p.value;
    if (isModels) {
      // own picker: hovering a model shows a live (turning, animated) preview of it before choosing
      const refresh = () => { if (sel.options.length !== p.options.length) { sel.innerHTML = ''; for (const [v, l] of p.options) sel.append(h('option', { value: String(v) }, l)); } sel.value = String(p.value); };
      const open = (e) => { e.preventDefault(); e.stopPropagation(); refresh();
        import('./model-preview.js').then((M) => M.openModelPicker(sel, p, (v) => { p.set(v); refresh(); opts.onchange?.(); }, app, openPopover, closePopover)); };
      sel.dataset.ownPicker = '1';
      sel.addEventListener('mousedown', open); sel.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') open(e); });
    }
    live.add({ el, update() { if (p.value !== lastO) { lastO = p.value; sel.value = String(p.value); } } });
    if (!opts.noAnim) attachAnim(el, el.querySelector('.pv'), p, opts);
    return el;
  }
  const fill = h('div', { class: 'fill' });
  const cur = h('div', { class: 'cur' });
  const dot = h('div', { class: 'dot' }); // the handle at the end of the slider: grab it and drag
  const track = h('div', { class: 'track', title: 'Click / drag = set · mouse wheel = fine steps (Shift = finer) · Shift+drag = fine · double-click = reset · right-click = learn MIDI / key (Shift = clear)' }, fill, cur, dot);
  const val = h('span');
  const modBtn = h('button', { class: 'modbtn', title: 'Audio / LFO modulation' }, '~');
  const el = h('div', { class: 'param' }, h('span', { class: 'pl', title: p.label }, opts.label || p.label), h('span', { class: 'pv' }, val, opts.noMod ? null : modBtn), track);
  if (opts.bg) track.classList.add('grad');
  let lastBg = '';

  let lastV = null, lastC = null, lastMod = null;
  const w = {
    el,
    update() {
      const v = p.value, c = p.current;
      if (v !== lastV) {
        const n = Math.min(1, Math.max(0, p.normalized));
        // the handle stays inside the track: its centre runs from 8 px to (width − 8 px)
        fill.style.width = `calc(${(n * 100).toFixed(2)}% + ${(8 - n * 16).toFixed(2)}px)`;
        dot.style.left = `calc(${(n * 100).toFixed(2)}% - ${(n * 16).toFixed(2)}px)`;
        val.textContent = opts.fmt ? opts.fmt(v) : fmt(p, v); lastV = v; }
      if (opts.bg) { const g = opts.bg(); if (g !== lastBg) { track.style.background = g; lastBg = g; } }
      const modded = p.mod.src !== 'none';
      if (modded !== lastMod) { track.classList.toggle('modded', modded); modBtn.classList.toggle('on', modded); lastMod = modded; }
      if (modded && c !== lastC) { cur.style.left = (((c - p.min) / (p.max - p.min || 1)) * 100).toFixed(2) + '%'; val.textContent = fmt(p, c); lastC = c; }
    },
  };
  live.add(w);
  w.update();

  // ordinary slider: click / drag puts the value where the mouse is. Fine moves: mouse wheel (1 % steps,
  // Shift = 0.1 %), or hold Shift while dragging (10x finer, relative). Double-click the number to type a value.
  let dragging = false, fine = false, lastX = 0;
  const setFromX = (x) => { const r = track.getBoundingClientRect(); p.setNormalized(Math.min(1, Math.max(0, (x - r.left) / Math.max(1, r.width)))); opts.onchange?.(); };
  track.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    track.setPointerCapture(e.pointerId);
    dragging = true; fine = e.shiftKey; lastX = e.clientX;
    if (!fine) setFromX(e.clientX);
  });
  track.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    if (!fine) { setFromX(e.clientX); return; }
    const r = track.getBoundingClientRect();
    const dx = e.clientX - lastX; lastX = e.clientX;
    if (!dx) return;
    p.setNormalized(Math.min(1, Math.max(0, p.normalized + (dx / r.width) * 0.1)));
    opts.onchange?.();
  });
  track.addEventListener('pointerup', () => { dragging = false; });
  track.addEventListener('wheel', (e) => {
    e.preventDefault();
    const step = (e.shiftKey ? 0.001 : 0.01) * (e.deltaY < 0 ? 1 : -1);
    if (p.int) p.set(p.value + Math.sign(step)); else p.setNormalized(Math.min(1, Math.max(0, p.normalized + step)));
    opts.onchange?.();
  }, { passive: false });
  val.title = 'Double-click to type a value';
  val.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    const inp = h('input', { type: 'number', step: p.int ? 1 : 'any', value: +p.value.toFixed(4), class: 'pv-edit' });
    val.replaceWith(inp);
    inp.focus(); inp.select();
    let closed = false;
    const done = (ok) => { if (closed) return; closed = true; if (ok && inp.value !== '') p.set(+inp.value); inp.replaceWith(val); lastV = null; opts.onchange?.(); };
    inp.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') done(true); if (ev.key === 'Escape') done(false); });
    inp.addEventListener('blur', () => done(true));
  });
  track.addEventListener('dblclick', () => { p.set(p.default); opts.onchange?.(); });
  track.addEventListener('contextmenu', (e) => learnMenu(e, p, app));
  modBtn.addEventListener('click', () => openModPopover(modBtn, p));
  app.cmap?.bind(el, app.cmap.param(p));
  if (!opts.noAnim) attachAnim(el, el.querySelector('.pv'), p, opts);
  return el;
}

// ------------------------------------------------------------------ parameter animation (every parameter)
// A small ▸ button opens a panel under the parameter: Position bar with In / Out range and a play head,
// transport (reverse / pause / play), mode (bounce / loop / random / once), duration in seconds or beats, speed.
// Collapsed by default; a playing animation lights the button.
const ANIM_MODES = [['bounce', '↔ Bounce'], ['loop', '⟳ Loop'], ['random', '⤨ Random'], ['once', '→ Play once']];
function attachAnim(el, pv, p, opts) {
  const btn = h('button', { class: 'animbtn', title: 'Parameter animation (play the value between In and Out)' }, '▸');
  pv.append(btn);
  let panel = null;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (panel) { panel.remove(); panel = null; btn.classList.remove('open'); btn.textContent = '▸'; return; }
    panel = animPanel(p, opts);
    el.append(panel); btn.classList.add('open'); btn.textContent = '▾';
  });
  let last = null;
  live.add({ el, update() { const on = !!p.anim?.play; if (on !== last) { btn.classList.toggle('on', on); last = on; } } });
}
export function animPanel(p, opts = {}) {
  const a = p.animState();
  const changed = () => opts.onchange?.();
  const startFromValue = () => {
    if (p.options) { const i = p.options.findIndex(([v]) => +v === p.value); const n = i < 0 ? 0 : i / Math.max(1, p.options.length - 1); a.pos = Math.min(1, Math.max(0, (n - a.in) / ((a.out - a.in) || 1))); }
    else a.pos = Math.min(1, Math.max(0, (p.normalized - a.in) / ((a.out - a.in) || 1)));
    a._to = undefined; p._ab = undefined;
  };
  // position bar
  const range = h('div', { class: 'an-range' });
  const hIn = h('div', { class: 'an-in', title: 'In (drag)' }), hOut = h('div', { class: 'an-out', title: 'Out (drag)' });
  const head = h('div', { class: 'an-head', title: 'Play head (drag to scrub)' });
  const bar = h('div', { class: 'an-bar' }, range, hIn, hOut, head);
  const nx = (e) => { const r = bar.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); };
  let drag = null;
  bar.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    bar.setPointerCapture(e.pointerId);
    const x = nx(e), r = bar.getBoundingClientRect(), y = e.clientY - r.top;
    const pick = [['in', a.in], ['out', a.out]].sort((u, v) => Math.abs(u[1] - x) - Math.abs(v[1] - x))[0];
    drag = y > r.height * 0.5 && Math.abs(pick[1] - x) * r.width < 14 ? pick[0] : 'head';
    move(e);
  });
  const move = (e) => {
    if (!drag) return;
    const x = nx(e);
    if (drag === 'in') { a.in = x; a._to = undefined; }
    else if (drag === 'out') { a.out = x; a._to = undefined; }
    else { const d = a.out - a.in; p.setAnimPos(Math.abs(d) < 1e-6 ? 0 : Math.min(1, Math.max(0, (x - a.in) / d))); a._to = undefined; }
    changed();
  };
  bar.addEventListener('pointermove', move);
  bar.addEventListener('pointerup', () => { drag = null; });
  // transport
  const bRev = h('button', { class: 'an-t', title: 'Play backwards' }, '◀');
  const bPause = h('button', { class: 'an-t', title: 'Pause (the value stays)' }, '❚❚');
  const bPlay = h('button', { class: 'an-t', title: 'Play' }, '▶');
  const play = (d) => { if (!a.play) startFromValue(); if (a.mode === 'once' && ((d > 0 && a.pos >= 1) || (d < 0 && a.pos <= 0))) a.pos = d > 0 ? 0 : 1; a.play = d; changed(); };
  bRev.onclick = () => play(-1); bPlay.onclick = () => play(1); bPause.onclick = () => { a.play = 0; changed(); };
  const mode = select(ANIM_MODES, a.mode, (v) => { a.mode = v; a._to = undefined; smRow.style.display = v === 'random' ? '' : 'none'; changed(); }, { class: 'an-sel', title: 'Play mode' });
  const unit = select([['sec', 'Seconds'], ['beat', 'Beats (BPM)']], a.unit, (v) => { a.unit = v; p._ab = undefined; durV.textContent = durTxt(); changed(); }, { class: 'an-sel', title: 'Duration in seconds or synced to the BPM' });
  const durTxt = () => (a.unit === 'beat' ? +a.dur.toFixed(3) + ' beats' : +a.dur.toFixed(3) + ' s');
  const durV = h('span', { class: 'an-num', title: 'Duration of one pass · double-click to type' }, durTxt());
  const setDur = (d) => { a.dur = Math.min(3600, Math.max(0.01, d)); durV.textContent = durTxt(); changed(); };
  const sb = (t, f, title) => h('button', { class: 'an-s', title, onclick: f }, t);
  const stepD = () => (a.unit === 'beat' ? 1 : a.dur >= 10 ? 1 : 0.1);
  numEdit(durV, () => a.dur, setDur);
  // speed
  const spV = h('span', { class: 'an-num', title: 'Speed · double-click to type' }, +a.speed.toFixed(2) + '');
  const spR = h('input', { type: 'range', min: 0, max: 10, step: 0.01, value: a.speed, class: 'an-range-in' });
  const setSp = (v) => { a.speed = Math.min(10, Math.max(0, +(+v).toFixed(3))); spV.textContent = +a.speed.toFixed(2) + ''; spR.value = a.speed; changed(); };
  spR.oninput = () => setSp(spR.value);
  numEdit(spV, () => a.speed, setSp);
  // random mode: Interval, Distance, Glide
  const sliderRow = (label, key, min, max, step, fmtV, title) => {
    const v = h('span', { class: 'an-num' });
    const r = h('input', { type: 'range', min, max, step, class: 'an-range-in' });
    const set = (x) => { a[key] = Math.min(max, Math.max(min, +(+x).toFixed(4))); show(); changed(); };
    const show = () => { v.textContent = fmtV(a[key] ?? 0); r.value = a[key] ?? 0; };
    r.oninput = () => set(r.value);
    numEdit(v, () => a[key] ?? 0, set);
    show();
    return h('div', { class: 'an-row', title }, h('span', { class: 'an-l' }, label), v, sb('−', () => set((a[key] ?? 0) - step * 10), ''), sb('+', () => set((a[key] ?? 0) + step * 10), ''), r);
  };
  a.interval ??= 0.25; a.dist ??= 0;
  const smRow = h('div', { class: 'an-rnd', style: a.mode === 'random' ? '' : 'display:none' },
    sliderRow('Interval', 'interval', 0.01, 1, 0.001, (x) => x.toFixed(2), 'Time between new random values (part of the duration)'),
    sliderRow('Distance', 'dist', 0, 1, 0.001, (x) => x.toFixed(2), 'How far one jump may go (0 = anywhere in the range)'),
    sliderRow('Glide', 'smooth', 0, 1, 0.001, (x) => Math.round(x * 100) + '%', 'How smoothly it moves to the new value (0 = jumps)'));
  const panel = h('div', { class: 'anim-panel' },
    h('div', { class: 'an-row' }, h('span', { class: 'an-l' }, 'Position'), bar),
    h('div', { class: 'an-row an-tr' }, bRev, bPause, bPlay, mode, unit, h('span', { class: 'an-sp' }), durV,
      sb('−', () => setDur(a.dur - stepD()), 'Shorter'), sb('+', () => setDur(a.dur + stepD()), 'Longer'), sb('/2', () => setDur(a.dur / 2), 'Half the duration'), sb('×2', () => setDur(a.dur * 2), 'Double the duration')),
    h('div', { class: 'an-row' }, h('span', { class: 'an-l' }, 'Speed'), spV, sb('−', () => setSp(a.speed - 0.1), 'Slower'), sb('+', () => setSp(a.speed + 0.1), 'Faster'), spR),
    smRow, envSection(p, a, changed));
  for (const ev of ['pointerdown', 'dblclick', 'wheel', 'contextmenu']) panel.addEventListener(ev, (e) => e.stopPropagation());
  let lp = null, li = null, lo = null, lpl = null;
  live.add({ el: panel, update() {
    if (a.pos !== lp || a.in !== li || a.out !== lo) {
      const x = a.in + (a.out - a.in) * a.pos;
      head.style.left = (x * 100).toFixed(2) + '%';
      hIn.style.left = (a.in * 100).toFixed(2) + '%'; hOut.style.left = (a.out * 100).toFixed(2) + '%';
      range.style.left = (Math.min(a.in, a.out) * 100).toFixed(2) + '%'; range.style.width = (Math.abs(a.out - a.in) * 100).toFixed(2) + '%';
      lp = a.pos; li = a.in; lo = a.out;
    }
    if (a.play !== lpl) { bRev.classList.toggle('on', a.play < 0); bPause.classList.toggle('on', !a.play); bPlay.classList.toggle('on', a.play > 0); lpl = a.play; }
  } });
  return panel;
}
// ---- envelope: phase (time) -> position, points joined by easing curves. Collapsed by default.
const ENV_PRESETS_KEY = 'resonance.envPresets';
const BUILTIN_ENVS = {
  'Ramp up': [{ x: 0, y: 0, c: 'linear' }, { x: 1, y: 1, c: 'linear' }],
  'Ramp down': [{ x: 0, y: 1, c: 'linear' }, { x: 1, y: 0, c: 'linear' }],
  'Triangle': [{ x: 0, y: 0, c: 'linear' }, { x: 0.5, y: 1, c: 'linear' }, { x: 1, y: 0, c: 'linear' }],
  'Smooth wave': [{ x: 0, y: 0, c: 'sineInOut' }, { x: 0.5, y: 1, c: 'sineInOut' }, { x: 1, y: 0, c: 'linear' }],
  'S-curve': [{ x: 0, y: 0, c: 'quadInOut' }, { x: 1, y: 1, c: 'linear' }],
  'Pulse': [{ x: 0, y: 1, c: 'expoOut' }, { x: 0.35, y: 0, c: 'hold' }, { x: 1, y: 0, c: 'linear' }],
  'Steps (4)': [{ x: 0, y: 0, c: 'hold' }, { x: 0.25, y: 0.33, c: 'hold' }, { x: 0.5, y: 0.67, c: 'hold' }, { x: 0.75, y: 1, c: 'hold' }, { x: 1, y: 1, c: 'linear' }],
  'Bounce drop': [{ x: 0, y: 1, c: 'bounceOut' }, { x: 1, y: 0, c: 'linear' }],
};
function envSection(p, a, changed) {
  const head = h('div', { class: 'an-envhead', title: 'Shape the animation: phase (time) → position, with easing curves' }, h('span', { class: 'tri' }, '▸'), 'Envelope', h('span', { class: 'dim an-envstate' }));
  const wrap = h('div', { class: 'an-env' }, head);
  let body = null;
  const state = () => { wrap.querySelector('.an-envstate').textContent = a.env ? ' · ' + a.env.length + ' points' : ''; };
  state();
  head.onclick = () => {
    if (body) { body.remove(); body = null; head.firstChild.textContent = '▸'; return; }
    body = envEditor(p, a, () => { state(); changed(); });
    wrap.append(body); head.firstChild.textContent = '▾';
  };
  return wrap;
}
function envEditor(p, a, changed) {
  const cv = h('canvas', { class: 'an-envcv', title: 'Click = add a point · drag = move · double-click / right-click = delete' });
  const ctx = cv.getContext('2d');
  let sel = 1;
  const env = () => (a.env ??= defaultEnvelope());
  const PAD = 8;
  const geo = () => { const r = cv.getBoundingClientRect(); return { w: r.width, h: r.height, r }; };
  const toPx = (pt, g) => [PAD + pt.x * (g.w - 2 * PAD), PAD + (1 - pt.y) * (g.h - 2 * PAD)];
  const fromPx = (x, y, g) => [Math.min(1, Math.max(0, (x - PAD) / (g.w - 2 * PAD))), Math.min(1, Math.max(0, 1 - (y - PAD) / (g.h - 2 * PAD)))];
  const draw = () => {
    const g = geo(), dpr = window.devicePixelRatio || 1;
    const W = Math.max(1, Math.round(g.w * dpr)), H = Math.max(1, Math.round(g.h * dpr));
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, g.w, g.h);
    ctx.fillStyle = '#0d0d0d'; ctx.fillRect(0, 0, g.w, g.h);
    ctx.strokeStyle = '#222'; ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) { const x = PAD + (i / 4) * (g.w - 2 * PAD), y = PAD + (i / 4) * (g.h - 2 * PAD); ctx.beginPath(); ctx.moveTo(x, PAD); ctx.lineTo(x, g.h - PAD); ctx.moveTo(PAD, y); ctx.lineTo(g.w - PAD, y); ctx.stroke(); }
    const E = env();
    ctx.strokeStyle = '#9fd9c4'; ctx.lineWidth = 1.6; ctx.beginPath();
    const N = Math.max(60, Math.round(g.w));
    for (let i = 0; i <= N; i++) { const t = i / N, [x, y] = toPx({ x: t, y: envValue(E, t) }, g); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.stroke();
    // play head
    const [hx] = toPx({ x: a.pos, y: 0 }, g);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.beginPath(); ctx.moveTo(hx, PAD); ctx.lineTo(hx, g.h - PAD); ctx.stroke();
    const [, hy] = toPx({ x: a.pos, y: envValue(E, a.pos) }, g);
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(hx, hy, 2.5, 0, 7); ctx.fill();
    E.forEach((pt, i) => { const [x, y] = toPx(pt, g); ctx.fillStyle = i === sel ? '#fff' : '#4f9c82'; ctx.beginPath(); ctx.arc(x, y, i === sel ? 5.5 : 4.5, 0, 7); ctx.fill(); });
  };
  const hit = (e) => { const g = geo(), mx = e.clientX - g.r.left, my = e.clientY - g.r.top; let best = -1, bd = 10; env().forEach((pt, i) => { const [x, y] = toPx(pt, g); const d = Math.hypot(x - mx, y - my); if (d < bd) { bd = d; best = i; } }); return best; };
  const del = (i) => { const E = env(); if (i <= 0 || i >= E.length - 1) return; E.splice(i, 1); sel = Math.min(sel, E.length - 1); fields(); changed(); };
  let drag = -1;
  cv.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    cv.setPointerCapture(e.pointerId);
    let i = hit(e);
    if (i < 0) {
      const g = geo(), [x, y] = fromPx(e.clientX - g.r.left, e.clientY - g.r.top, g), E = env();
      i = E.findIndex((pt) => pt.x > x);
      if (i <= 0) i = E.length - 1;
      E.splice(i, 0, { x, y, c: E[i - 1].c });
      changed();
    }
    sel = i; drag = i; fields();
  });
  cv.addEventListener('pointermove', (e) => {
    if (drag < 0) return;
    const g = geo(), [x, y] = fromPx(e.clientX - g.r.left, e.clientY - g.r.top, g), E = env(), pt = E[drag];
    pt.y = +y.toFixed(4);
    if (drag > 0 && drag < E.length - 1) pt.x = +Math.min(E[drag + 1].x, Math.max(E[drag - 1].x, x)).toFixed(4);
    fields(); changed();
  });
  cv.addEventListener('pointerup', () => { drag = -1; });
  cv.addEventListener('dblclick', (e) => del(hit(e)));
  cv.addEventListener('contextmenu', (e) => { e.preventDefault(); del(hit(e)); });
  // fields of the selected point
  const phV = h('span', { class: 'an-num' }), poV = h('span', { class: 'an-num' });
  const curve = select(Object.entries(EASES).map(([k, [l]]) => [k, l]), 'linear', (v) => { const E = env(); E[Math.min(sel, E.length - 2)].c = v; changed(); }, { class: 'an-sel an-curve', title: 'Curve from this point to the next' });
  const setPh = (v) => { const E = env(); if (sel <= 0 || sel >= E.length - 1) return; E[sel].x = +Math.min(E[sel + 1].x, Math.max(E[sel - 1].x, v)).toFixed(4); fields(); changed(); };
  const setPo = (v) => { env()[sel].y = +Math.min(1, Math.max(0, v)).toFixed(4); fields(); changed(); };
  numEdit(phV, () => env()[sel].x * 100, (v) => setPh(v / 100));
  numEdit(poV, () => env()[sel].y, setPo);
  const fields = () => {
    const E = env(); sel = Math.max(0, Math.min(sel, E.length - 1));
    phV.textContent = Math.round(E[sel].x * 100) + ' %'; poV.textContent = E[sel].y.toFixed(2);
    curve.value = E[Math.min(sel, E.length - 2)].c;
  };
  const sb = (t, f, title) => h('button', { class: 'an-s', title, onclick: f }, t);
  const presets = h('button', { class: 'an-s', title: 'Envelope presets: built-in, save / load your own' }, 'P.');
  presets.onclick = () => openPopover(presets, (pop) => {
    const mine = (() => { try { return JSON.parse(localStorage.getItem(ENV_PRESETS_KEY)) || {}; } catch (_) { return {}; } })();
    const use = (E) => { a.env = E.map((q) => ({ ...q })); sel = Math.min(1, a.env.length - 1); fields(); changed(); closePopover(); };
    pop.append(h('div', { style: 'font-weight:700' }, 'Envelope presets'));
    for (const [n, E] of Object.entries(BUILTIN_ENVS)) { const it = h('div', { class: 'fx-item' }, h('span', { class: 'n' }, n)); it.onclick = () => use(E); pop.append(it); }
    const names = Object.keys(mine);
    if (names.length) pop.append(h('div', { class: 'hint' }, 'Saved'));
    for (const n of names) {
      const x = h('button', { class: 'icon small danger', title: 'Delete' }, '✕');
      x.onclick = (e) => { e.stopPropagation(); delete mine[n]; localStorage.setItem(ENV_PRESETS_KEY, JSON.stringify(mine)); closePopover(); };
      const it = h('div', { class: 'fx-item' }, h('span', { class: 'n' }, n), x); it.onclick = () => use(mine[n]); pop.append(it);
    }
    const name = h('input', { type: 'text', placeholder: 'Preset name', style: 'flex:1' });
    name.addEventListener('keydown', (e) => e.stopPropagation());
    pop.append(h('div', { class: 'group', style: 'margin-top:6px' }, name, h('button', { class: 'small', onclick: () => { const n = name.value.trim(); if (!n) return; mine[n] = env().map((q) => ({ ...q })); localStorage.setItem(ENV_PRESETS_KEY, JSON.stringify(mine)); closePopover(); } }, 'Save')),
      h('button', { class: 'small', style: 'margin-top:4px', onclick: () => { a.env = null; sel = 1; fields(); changed(); closePopover(); } }, 'Reset (straight line)'));
  });
  const body = h('div', { class: 'an-envbody' }, cv,
    h('div', { class: 'an-row an-envf' },
      h('span', { class: 'an-l' }, 'Phase'), phV, sb('−', () => setPh(env()[sel].x - 0.01), '−1 %'), sb('+', () => setPh(env()[sel].x + 0.01), '+1 %'),
      h('span', { class: 'an-l', style: 'width:auto;margin-left:6px' }, 'Position'), poV, sb('−', () => setPo(env()[sel].y - 0.01), '−0.01'), sb('+', () => setPo(env()[sel].y + 0.01), '+0.01'),
      h('span', { class: 'an-sp' }), curve, presets));
  fields();
  let lk = '';
  live.add({ el: body, update() { const k = a.pos.toFixed(4) + JSON.stringify(a.env) + sel + cv.clientWidth; if (k !== lk) { lk = k; draw(); } } });
  return body;
}

function numEdit(span, get, set) {
  span.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    const inp = h('input', { type: 'number', step: 'any', value: +get().toFixed(4), class: 'pv-edit' });
    span.replaceWith(inp); inp.focus(); inp.select();
    let closed = false;
    const done = (ok) => { if (closed) return; closed = true; if (ok && inp.value !== '') set(+inp.value); inp.replaceWith(span); };
    inp.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') done(true); if (ev.key === 'Escape') done(false); });
    inp.addEventListener('blur', () => done(true));
  });
}

export function openModPopover(anchor, p) {
  openPopover(anchor, (pop) => {
    pop.classList.add('wide');
    const pct = (x) => Math.round(x * 100) + '%';
    const amtV = h('span', { class: 'dim' }, pct(p.mod.amount));
    const smV = h('span', { class: 'dim' }, (p.mod.smooth ?? 0.15).toFixed(2) + ' s');
    // custom band: a log slider pair 20 Hz .. 16 kHz + number boxes
    const lf = (x) => Math.round(20 * Math.pow(800, x)), fl = (f) => Math.log(f / 20) / Math.log(800);
    p.mod.lo ??= 40; p.mod.hi ??= 90;
    const loN = h('input', { type: 'number', min: 10, max: 20000, value: p.mod.lo, style: 'width:58px' });
    const hiN = h('input', { type: 'number', min: 10, max: 20000, value: p.mod.hi, style: 'width:58px' });
    const loS = h('input', { type: 'range', min: 0, max: 1, step: 0.001, value: fl(p.mod.lo), style: 'flex:1' });
    const hiS = h('input', { type: 'range', min: 0, max: 1, step: 0.001, value: fl(p.mod.hi), style: 'flex:1' });
    const sync = () => { loN.value = p.mod.lo; hiN.value = p.mod.hi; loS.value = fl(p.mod.lo); hiS.value = fl(p.mod.hi); };
    loS.oninput = () => { p.mod.lo = Math.min(lf(+loS.value), p.mod.hi - 5); sync(); };
    hiS.oninput = () => { p.mod.hi = Math.max(lf(+hiS.value), p.mod.lo + 5); sync(); };
    loN.onchange = () => { p.mod.lo = Math.max(10, Math.min(+loN.value || 10, p.mod.hi - 5)); sync(); };
    hiN.onchange = () => { p.mod.hi = Math.min(20000, Math.max(+hiN.value || 20000, p.mod.lo + 5)); sync(); };
    for (const n of [loN, hiN]) n.addEventListener('keydown', (e) => e.stopPropagation());
    const presets = [['Kick', 40, 90], ['Sub', 20, 60], ['Bass', 60, 250], ['Snare', 150, 300], ['Vocal', 300, 3000], ['Hats', 6000, 12000]];
    const bandRow = h('div', { class: 'band-row', style: p.mod.src === 'band' ? '' : 'display:none' },
      field('From', h('div', { class: 'group' }, loS, loN, 'Hz')),
      field('To', h('div', { class: 'group' }, hiS, hiN, 'Hz')),
      h('div', { class: 'group', style: 'flex-wrap:wrap;gap:3px' }, ...presets.map(([n, lo, hi]) => h('button', { class: 'small', onclick: () => { p.mod.lo = lo; p.mod.hi = hi; sync(); } }, n))));
    pop.append(
      h('div', { style: 'font-weight:700' }, 'Modulate: ' + p.label),
      field('Source', select(MOD_SOURCES, p.mod.src, (v) => { p.mod.src = v; bandRow.style.display = v === 'band' ? '' : 'none'; })),
      bandRow,
      field('Amount', h('div', { class: 'group' }, h('input', { type: 'range', min: -1, max: 1, step: 0.005, value: p.mod.amount, style: 'flex:1', oninput: (e) => { p.mod.amount = +e.target.value; amtV.textContent = pct(p.mod.amount); } }), amtV)),
      field('Smooth', h('div', { class: 'group' }, h('input', { type: 'range', min: 0, max: 1.5, step: 0.01, value: p.mod.smooth ?? 0.15, style: 'flex:1', oninput: (e) => { p.mod.smooth = +e.target.value; smV.textContent = p.mod.smooth.toFixed(2) + ' s'; } }), smV)),
      field('LFO length', select(LFO_RATES.map((r) => [String(r), r + (r === 1 ? ' beat' : ' beats')]), String(p.mod.rate), (v) => { p.mod.rate = +v; })),
      h('div', { class: 'hint' }, 'Amount is curved: low values move the parameter gently, 100 % = the full range. Smooth = how slowly it falls back after a hit (0 = raw, jumpy; 0.3–0.6 s = flowing). LFOs and Random follow the BPM.'),
    );
  });
}

function learnMenu(e, p, app) {
  e.preventDefault();
  const t = app.cmap.param(p);
  if (e.shiftKey) { app.cmap.clear(t); app.toast('Mapping removed: ' + p.label); return; }
  app.cmap.learnOnce(t);
}

// Vertical fader for the node mixer. live() (optional) = effective level incl. bump, drawn as a thin bar.
export function vFader(p, app, live) {
  const fill = h('div', { class: 'vf-fill' });
  const knob = h('div', { class: 'vf-knob' });
  const lvl = h('div', { class: 'vf-live' });
  const track = h('div', { class: 'vf-track', title: 'Drag · double-click = reset · right-click = learn MIDI / key' }, fill, lvl, knob);
  const val = h('div', { class: 'vf-val' });
  const el = h('div', { class: 'vfader' }, track, val);
  let lastV = null, lastL = null;
  const w = {
    el,
    update() {
      const n = p.normalized;
      if (n !== lastV) { fill.style.height = (n * 100).toFixed(1) + '%'; knob.style.bottom = `calc(${(n * 100).toFixed(1)}% - 6px)`; val.textContent = Math.round(p.value * 100) + '%'; lastV = n; }
      const l = live ? live() : n;
      if (l !== lastL) { lvl.style.height = (Math.min(1, l) * 100).toFixed(1) + '%'; lastL = l; }
    },
  };
  live_.add(w);
  w.update();
  let drag = false, y0 = 0, n0 = 0;
  const setFrom = (e) => { const r = track.getBoundingClientRect(); p.setNormalized(Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height))); };
  track.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    track.setPointerCapture(e.pointerId);
    drag = true; y0 = e.clientY;
    if (!e.shiftKey) setFrom(e);
    n0 = p.normalized;
  });
  track.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const r = track.getBoundingClientRect();
    p.setNormalized(Math.min(1, Math.max(0, n0 - ((e.clientY - y0) / r.height) * (e.shiftKey ? 0.1 : 1))));
  });
  track.addEventListener('pointerup', () => { drag = false; });
  track.addEventListener('dblclick', () => p.set(p.default));
  track.addEventListener('contextmenu', (e) => learnMenu(e, p, app));
  app.cmap.bind(el, app.cmap.param(p));
  return el;
}

// small live-updating element (e.g. level bars)
export function liveEl(el, update) { live_.add({ el, update }); update(); return el; }

// ------------------------------------------------------------------ colour control (hue params)
// swatch + eyedropper, PICK (2D picker) / HSB / RGB views and a palette with presets ("P.")
export function hsv2rgb(hh, ss, vv) {
  const f = (n) => { const k = (n + hh * 6) % 6; return vv - vv * ss * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)];
}
export function rgb2hsv(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let hh = 0;
  if (d > 1e-6) hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  hh = (hh / 6 + 1) % 1;
  return [hh, mx > 0 ? d / mx : 0, mx];
}
const css = (rgb) => `rgb(${rgb.map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255)).join(',')})`;
const RAINBOW = 'linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)';
const PALETTE_KEY = 'resonance.palette', PALETTES_KEY = 'resonance.palettes';
const DEFAULT_PALETTE = [[0, 0, 0], [0, 1, 1], [0.333, 1, 1], [0.1667, 1, 1], [0, 0, 0.5], [0.6667, 1, 1], [0.8333, 1, 1], [0.5, 1, 1], [0, 0, 1]];
export function getPalette() { try { return JSON.parse(localStorage.getItem(PALETTE_KEY)) || DEFAULT_PALETTE.slice(); } catch (_) { return DEFAULT_PALETTE.slice(); } }
function setPalette(a) { localStorage.setItem(PALETTE_KEY, JSON.stringify(a)); document.dispatchEvent(new Event('palette-changed')); }
export function getPalettes() { try { return JSON.parse(localStorage.getItem(PALETTES_KEY)) || {}; } catch (_) { return {}; } }
export function setPalettes(o) { localStorage.setItem(PALETTES_KEY, JSON.stringify(o)); }

function colorControl(p, app, opts) {
  const { sat, bright } = p.color;
  const getHSV = (cur) => [cur ? p.current : p.value, sat ? (cur ? (sat.current - sat.min) / (sat.max - sat.min || 1) : sat.normalized) : 1, bright ? Math.min(1, cur ? (bright.current - bright.min) / (bright.max - bright.min || 1) : bright.normalized) : 1];
  const setHSV = (hh, ss, vv) => {
    if ((ss ?? 1) > 0.001 && (vv ?? 1) > 0.001) p.set(((hh % 1) + 1) % 1); // grey / black keep the hue
    if (sat && ss !== null) sat.setNormalized(Math.min(1, Math.max(0, ss)));
    if (bright && vv !== null) bright.setNormalized(Math.min(1, Math.max(0, vv)));
    opts.onchange?.();
  };
  p._cmode ||= 'hsb';
  if (p._cpal === undefined) p._cpal = true;
  const swatch = h('div', { class: 'cc-swatch', title: 'Current colour' });
  const tabs = h('div', { class: 'cc-tabs' });
  const body = h('div', { class: 'cc-body' });
  const palRow = h('div', { class: 'cc-pal' });
  const palBtn = h('button', { class: 'small cc-palbtn' + (p._cpal ? ' on' : ''), title: 'Show / hide the palette' }, 'Palette');
  const drop = h('button', { class: 'icon small', title: 'Pick a colour from the screen' }, '⌖');
  drop.disabled = !window.EyeDropper;
  drop.onclick = async () => {
    try {
      const r = await new window.EyeDropper().open();
      const n = parseInt(r.sRGBHex.slice(1), 16);
      const [a, b2, c] = rgb2hsv((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255);
      setHSV(a, b2, c);
    } catch (_) { /* cancelled */ }
  };
  const el = h('div', { class: 'cc' },
    h('div', { class: 'cc-head' }, h('span', { class: 'pl' }, p.label), swatch, drop, tabs, palBtn),
    palRow, body);
  liveEl(swatch, () => { const c = css(hsv2rgb(...getHSV(true))); if (swatch.style.background !== c) swatch.style.background = c; });

  const renderPal = () => {
    palRow.innerHTML = '';
    palRow.style.display = p._cpal ? '' : 'none';
    const pal = getPalette();
    pal.forEach((c, i) => {
      const sw = h('button', { class: 'cc-chip', title: 'Click = use · right-click = remove from palette', style: `background:${css(hsv2rgb(...c))}` });
      sw.onclick = () => setHSV(c[0], c[1], c[2]);
      sw.oncontextmenu = (e) => { e.preventDefault(); pal.splice(i, 1); setPalette(pal); };
      palRow.append(sw);
    });
    const add = h('button', { class: 'cc-chip add', title: 'Add the current colour to the palette' }, '+');
    add.onclick = () => { pal.push(getHSV(false).map((x) => +x.toFixed(4))); setPalette(pal); };
    const pb = h('button', { class: 'small cc-p', title: 'Palette presets: save / load whole palettes' }, 'P.');
    pb.onclick = () => openPopover(pb, (pop) => {
      const all = getPalettes();
      pop.append(h('div', { style: 'font-weight:700' }, 'Palette presets'));
      const names = Object.keys(all);
      if (!names.length) pop.append(h('div', { class: 'hint' }, 'No palette presets yet.'));
      for (const n of names) {
        const del = h('button', { class: 'icon small danger', title: 'Delete' }, '✕');
        del.onclick = (e) => { e.stopPropagation(); delete all[n]; setPalettes(all); closePopover(); };
        const chips = h('span', { class: 'cc-mini' }, ...all[n].slice(0, 12).map((c) => h('i', { style: `background:${css(hsv2rgb(...c))}` })));
        const it = h('div', { class: 'fx-item' }, h('span', { class: 'n' }, n), chips, del);
        it.onclick = () => { setPalette(all[n].slice()); closePopover(); };
        pop.append(it);
      }
      const name = h('input', { type: 'text', placeholder: 'Palette name' });
      const save = () => { const n = name.value.trim(); if (!n) return name.focus(); all[n] = getPalette(); setPalettes(all); closePopover(); app.toast?.(`Palette "${n}" saved`); };
      name.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') save(); });
      pop.append(h('div', { class: 'group' }, name, h('button', { onclick: save }, 'Save')),
        h('button', { class: 'small', onclick: () => { setPalette(DEFAULT_PALETTE.slice()); closePopover(); } }, 'Reset to default colours'));
      setTimeout(() => name.focus(), 0);
    });
    palRow.append(add, pb);
  };
  const onPal = () => { if (!el.isConnected) { document.removeEventListener('palette-changed', onPal); return; } renderPal(); };
  document.addEventListener('palette-changed', onPal);
  palBtn.onclick = () => { p._cpal = !p._cpal; palBtn.classList.toggle('on', p._cpal); renderPal(); };

  // slider with a colour gradient, absolute (click = jump), wheel = fine steps
  const gradSlider = (label, get, set, bg, fmtv) => {
    const knob = h('i');
    const tr = h('div', { class: 'track grad cc-track' }, knob);
    const val = h('span');
    const minus = h('button', { class: 'icon small' }, '−'), plus = h('button', { class: 'icon small' }, '+');
    const row = h('div', { class: 'param' }, h('span', { class: 'pl' }, label), h('span', { class: 'pv' }, val, minus, plus), tr);
    let lb = '', lv = null;
    liveEl(row, () => { const v = get(); if (v !== lv) { knob.style.left = (v * 100).toFixed(2) + '%'; val.textContent = fmtv(v); lv = v; } const g = bg(); if (g !== lb) { tr.style.background = g; lb = g; } });
    let drag = false;
    const at = (e) => { const r = tr.getBoundingClientRect(); set(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))); };
    tr.addEventListener('pointerdown', (e) => { if (e.button) return; tr.setPointerCapture(e.pointerId); drag = true; at(e); });
    tr.addEventListener('pointermove', (e) => { if (drag) at(e); });
    tr.addEventListener('pointerup', () => { drag = false; });
    tr.addEventListener('wheel', (e) => { e.preventDefault(); set(Math.min(1, Math.max(0, get() + (e.deltaY < 0 ? 1 : -1) * (e.shiftKey ? 0.002 : 0.01)))); }, { passive: false });
    minus.onclick = () => set(Math.max(0, get() - 1 / 255));
    plus.onclick = () => set(Math.min(1, get() + 1 / 255));
    return row;
  };

  const renderBody = () => {
    body.innerHTML = '';
    tabs.innerHTML = '';
    for (const [m, l] of [['pick', 'PICK'], ['hsb', 'HSB'], ['rgb', 'RGB']]) {
      const t = h('button', { class: 'small' + (p._cmode === m ? ' on' : '') }, l);
      t.onclick = () => { p._cmode = m; renderBody(); };
      tabs.append(t);
    }
    const o = { ...opts, inColor: true };
    if (p._cmode === 'hsb') {
      body.append(paramControl(p, app, { ...o, label: 'Hue', bg: () => RAINBOW, fmt: (v) => Math.round(v * 360) + '°' }));
      if (sat) body.append(paramControl(sat, app, { ...o, label: 'Saturation', bg: () => `linear-gradient(90deg,#fff,${css(hsv2rgb(p.current, 1, 1))})`, fmt: (v) => Math.round(sat.normalized * 100) + ' %' }));
      if (bright) body.append(paramControl(bright, app, { ...o, label: 'Brightness', bg: () => `linear-gradient(90deg,#000,${css(hsv2rgb(p.current, sat ? sat.normalized : 1, 1))})`, fmt: () => Math.round(bright.normalized * 100) + ' %' }));
    } else if (p._cmode === 'rgb') {
      const rgb = () => hsv2rgb(...getHSV(false));
      const setC = (i) => (x) => { const c = rgb(); c[i] = x; const [a, b2, v] = rgb2hsv(...c); setHSV(a, sat ? b2 : null, bright ? v : null); };
      const names = ['Red', 'Green', 'Blue'];
      names.forEach((n, i) => body.append(gradSlider(n, () => rgb()[i], setC(i), () => { const c0 = rgb(), c1 = rgb(); c0[i] = 0; c1[i] = 1; return `linear-gradient(90deg,${css(c0)},${css(c1)})`; }, (v) => String(Math.round(v * 255)))));
      if (!sat || !bright) body.append(h('div', { class: 'hint' }, 'This parameter only has ' + ['hue', sat && 'saturation', bright && 'brightness'].filter(Boolean).join(' + ') + ': the colour is matched as closely as possible.'));
    } else {
      // classic picker: a square (left -> right = saturation, top -> bottom = brightness) + a hue bar under it.
      // Every colour is reachable: white = top left, greys = the left edge, black = the bottom.
      const hasSq = !!(sat || bright);
      const drag2 = (elm, fn) => {
        let on = false;
        const at = (e) => { const r = elm.getBoundingClientRect(); fn(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))); };
        elm.addEventListener('pointerdown', (e) => { if (e.button) return; e.preventDefault(); elm.setPointerCapture(e.pointerId); on = true; at(e); });
        elm.addEventListener('pointermove', (e) => { if (on) at(e); });
        elm.addEventListener('pointerup', () => { on = false; });
        elm.addEventListener('lostpointercapture', () => { on = false; });
      };
      const rows = [];
      if (hasSq) {
        const sq = h('div', { class: 'cc-sq' }, h('div', { class: 'cc-sq-s' }), h('div', { class: 'cc-sq-v' }));
        const mk = h('i', { class: 'cc-mark' });
        const wrap = h('div', { class: 'cc-pickwrap' }, sq, mk);
        let lh = -1;
        liveEl(mk, () => {
          const [a, b2, v] = getHSV(false);
          if (a !== lh) { sq.style.background = css(hsv2rgb(a, 1, 1)); lh = a; }
          mk.style.left = ((sat ? b2 : 1) * 100) + '%'; mk.style.top = ((1 - (bright ? v : 1)) * 100) + '%';
          mk.style.background = css(hsv2rgb(a, b2, v));
        });
        drag2(sq, (x, y) => setHSV(p.value, sat ? x : null, bright ? 1 - y : null));
        rows.push(h('div', { class: 'param' }, h('span', { class: 'pl' }, sat && bright ? 'Saturation ↔ · Brightness ↕' : sat ? 'Saturation ↔' : 'Brightness ↕'), h('span'), wrap));
      }
      const hb = h('div', { class: 'cc-hue' });
      const hm = h('i', { class: 'cc-mark' });
      liveEl(hm, () => { const [a, b2, v] = getHSV(false); hm.style.left = (a * 100) + '%'; hm.style.top = '50%'; hm.style.background = css(hsv2rgb(a, 1, 1)); });
      drag2(hb, (x) => { p.set(Math.min(0.9999, x)); opts.onchange?.(); });
      rows.push(h('div', { class: 'param' }, h('span', { class: 'pl' }, 'Hue'), h('span'), h('div', { class: 'cc-pickwrap' }, hb, hm)));
      body.append(...rows);
    }
  };
  renderPal();
  renderBody();
  return el;
}

// ------------------------------------------------------------------ text / size input dialog
// window.prompt() does not work in the desktop app (Electron), so every name / size question uses this.
// fields: [{ label, value, type }]; resolves to the array of entered strings, or null when cancelled.
export function askFields(title, fields) {
  return new Promise((resolve) => {
    const back = h('div', { class: 'ask-back' });
    const inputs = fields.map((f) => h('input', { type: f.type || 'text', value: f.value ?? '', min: f.min, max: f.max, step: f.step }));
    const ok = h('button', { class: 'active' }, 'OK'), cancel = h('button', {}, 'Cancel');
    const box = h('div', { class: 'ask' }, h('div', { class: 'ask-t' }, title),
      ...fields.map((f, i) => h('label', { class: 'ask-f' }, h('span', {}, f.label), inputs[i])),
      h('div', { class: 'ask-b' }, cancel, ok));
    back.append(box);
    document.body.append(back);
    const close = (v) => { back.remove(); resolve(v); };
    ok.onclick = () => close(inputs.map((i) => i.value));
    cancel.onclick = () => close(null);
    back.addEventListener('pointerdown', (e) => { if (e.target === back) close(null); });
    for (const i of inputs) i.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') ok.click(); if (e.key === 'Escape') close(null); });
    setTimeout(() => { inputs[0]?.focus(); inputs[0]?.select(); }, 0);
  });
}
// confirmation in the app's own look (window.confirm shows a Windows box). buttons: [{ label, value, kind }]
// kind: 'danger' | 'primary'. Enter = the last button, Escape / click outside = null (cancel).
export function askConfirm(title, message = '', buttons = null) {
  buttons ||= [{ label: 'Cancel', value: false }, { label: 'OK', value: true, kind: 'primary' }];
  return new Promise((resolve) => {
    const back = h('div', { class: 'ask-back' });
    const btns = buttons.map((b) => h('button', { class: b.kind === 'danger' ? 'ask-danger' : b.kind === 'primary' ? 'active' : '' }, b.label));
    const box = h('div', { class: 'ask ask-confirm', tabindex: '-1' }, h('div', { class: 'ask-t' }, title), message ? h('div', { class: 'ask-m' }, message) : null, h('div', { class: 'ask-b' }, ...btns));
    back.append(box);
    document.body.append(back);
    const close = (v) => { back.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); };
    btns.forEach((b, i) => { b.onclick = () => close(buttons[i].value); });
    back.addEventListener('pointerdown', (e) => { if (e.target === back) close(null); });
    const onKey = (e) => { e.stopPropagation(); e.preventDefault(); if (e.key === 'Enter') close(buttons[buttons.length - 1].value); if (e.key === 'Escape') close(null); };
    document.addEventListener('keydown', onKey, true);
    setTimeout(() => btns[btns.length - 1].focus(), 0);
  });
}
export const askDelete = (title, message = '', label = 'Delete') => askConfirm(title, message, [{ label: 'Cancel', value: false }, { label, value: true, kind: 'danger' }]).then((v) => v === true);

export async function askText(title, value = '') {
  const r = await askFields(title, [{ label: '', value }]);
  return r ? r[0] : null;
}

// ------------------------------------------------------------------ isolator knob (bipolar, centre = 0 dB)
// drag up / down (Shift = fine), wheel, double-click = centre, right-click = learn MIDI / key
export function isoKnob(p, app, label) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 32 32'); svg.setAttribute('class', 'iso-svg');
  const mk = (tag, at) => { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); svg.append(e); return e; };
  const R = 12, C = 2 * Math.PI * R, ARC = 0.75;
  mk('circle', { cx: 16, cy: 16, r: R, fill: 'none', stroke: '#2a2a2a', 'stroke-width': 3, 'stroke-dasharray': `${C * ARC} ${C}`, transform: 'rotate(135 16 16)' });
  const val = mk('circle', { cx: 16, cy: 16, r: R, fill: 'none', stroke: 'var(--accent)', 'stroke-width': 3 });
  mk('circle', { cx: 16, cy: 16, r: 8, fill: '#1b1b1b', stroke: '#333' });
  const ptr = mk('line', { x1: 16, y1: 16, x2: 16, y2: 9, stroke: '#fff', 'stroke-width': 2, 'stroke-linecap': 'round' });
  const txt = h('span', { class: 'iso-v' });
  const el = h('div', { class: 'iso-k', title: p.label + ' · drag up/down · double-click = 0 dB · right-click = learn MIDI / key' }, svg, h('span', { class: 'iso-l' }, label), txt);
  const db = (v) => (v <= -0.995 ? 'KILL' : v < 0 ? (20 * Math.log10(Math.pow(1 + v, 2))).toFixed(0) + 'dB' : v > 0.005 ? '+' + (20 * Math.log10(1 + v)).toFixed(1) + 'dB' : '0dB');
  let last = null;
  live.add({ el, update() {
    const v = p.value; if (v === last) return; last = v;
    const ang = v * 135; ptr.setAttribute('transform', `rotate(${ang} 16 16)`);
    // arc from the centre (top) to the value
    const len = C * ARC * Math.abs(v) / 2;
    val.setAttribute('stroke-dasharray', `${len} ${C}`);
    val.setAttribute('transform', `rotate(${v >= 0 ? 270 : 270 + v * 135} 16 16)`);
    txt.textContent = db(v);
    el.classList.toggle('cut', v < -0.005); el.classList.toggle('boost', v > 0.005);
  } });
  let y0 = 0, v0 = 0, drag = false;
  svg.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; svg.setPointerCapture(e.pointerId); drag = true; y0 = e.clientY; v0 = p.value; });
  svg.addEventListener('pointermove', (e) => { if (!drag) return; let v = v0 - ((e.clientY - y0) / 120) * (e.shiftKey ? 0.15 : 1); if (Math.abs(v) < 0.03 && !e.shiftKey) v = 0; p.set(v); });
  svg.addEventListener('pointerup', () => { drag = false; });
  svg.addEventListener('dblclick', () => p.set(0));
  svg.addEventListener('wheel', (e) => { e.preventDefault(); p.set(p.value + (e.deltaY < 0 ? 1 : -1) * (e.shiftKey ? 0.005 : 0.05)); }, { passive: false });
  svg.addEventListener('contextmenu', (e) => learnMenu(e, p, app));
  app.cmap?.bind(el, app.cmap.param(p));
  return el;
}
