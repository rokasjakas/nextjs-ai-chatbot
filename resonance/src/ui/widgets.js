import { MOD_SOURCES, LFO_RATES } from '../engine/params.js';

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
  build(popover);
  popover.classList.remove('hidden');
  const r = anchor.getBoundingClientRect();
  const pw = 240, ph = popover.offsetHeight;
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
  if (p.spd && !opts.noSpd) return h('div', { class: 'param-pair' }, paramControl(p, app, { ...opts, noSpd: true }), paramControl(p.spd, app, opts));
  if (p.options) {
    const el = h('div', { class: 'param' }, h('span', { class: 'pl' }, p.label), h('span'),
      select(p.options.map(([v, l]) => [String(v), l]), String(p.value), (v) => { p.set(+v); opts.onchange?.(); }));
    return el;
  }
  const fill = h('div', { class: 'fill' });
  const cur = h('div', { class: 'cur' });
  const track = h('div', { class: 'track', title: 'Drag left/right (Shift = fine) · wheel = small steps · double-click = reset · right-click = learn MIDI / key (Shift = clear)' }, fill, cur);
  const val = h('span');
  const modBtn = h('button', { class: 'modbtn', title: 'Audio / LFO modulation' }, '~');
  const el = h('div', { class: 'param' }, h('span', { class: 'pl', title: p.label }, p.label), h('span', { class: 'pv' }, val, opts.noMod ? null : modBtn), track);

  let lastV = null, lastC = null, lastMod = null;
  const w = {
    el,
    update() {
      const v = p.value, c = p.current;
      if (v !== lastV) { fill.style.width = (p.normalized * 100).toFixed(2) + '%'; val.textContent = fmt(p, v); lastV = v; }
      const modded = p.mod.src !== 'none';
      if (modded !== lastMod) { track.classList.toggle('modded', modded); modBtn.classList.toggle('on', modded); lastMod = modded; }
      if (modded && c !== lastC) { cur.style.left = (((c - p.min) / (p.max - p.min || 1)) * 100).toFixed(2) + '%'; val.textContent = fmt(p, c); lastC = c; }
    },
  };
  live.add(w);
  w.update();

  // relative drag: the value never jumps to where you click. Full range = ~3 track widths (Shift = 10x finer).
  // Mouse wheel = 1 % steps (Shift = 0.1 %). Double-click the number to type a value.
  let dragging = false, lastX = 0;
  track.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    track.setPointerCapture(e.pointerId);
    dragging = true; lastX = e.clientX;
  });
  track.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const r = track.getBoundingClientRect();
    const k = e.shiftKey ? 0.03 : 0.33;
    const dx = e.clientX - lastX; lastX = e.clientX;
    if (!dx) return;
    p.setNormalized(Math.min(1, Math.max(0, p.normalized + (dx / r.width) * k)));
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
  return el;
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
      if (n !== lastV) { fill.style.height = (n * 100).toFixed(1) + '%'; knob.style.bottom = `calc(${(n * 100).toFixed(1)}% - 5px)`; val.textContent = Math.round(p.value * 100) + '%'; lastV = n; }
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
