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
  if (p.options) {
    const el = h('div', { class: 'param' }, h('span', { class: 'pl' }, p.label), h('span'),
      select(p.options.map(([v, l]) => [String(v), l]), String(p.value), (v) => { p.set(+v); opts.onchange?.(); }));
    return el;
  }
  const fill = h('div', { class: 'fill' });
  const cur = h('div', { class: 'cur' });
  const track = h('div', { class: 'track', title: 'Drag (Shift = fine) · double-click = reset · right-click = MIDI learn' }, fill, cur);
  const val = h('span');
  const midiTag = h('span', { class: 'midi' });
  const modBtn = h('button', { class: 'modbtn', title: 'Audio / LFO modulation' }, '~');
  const el = h('div', { class: 'param' }, h('span', { class: 'pl', title: p.label }, p.label), h('span', { class: 'pv' }, midiTag, val, opts.noMod ? null : modBtn), track);

  let lastV = null, lastC = null, lastMod = null;
  const w = {
    el,
    update() {
      const v = p.value, c = p.current;
      if (v !== lastV) { fill.style.width = (p.normalized * 100).toFixed(2) + '%'; val.textContent = fmt(p, v); lastV = v; }
      const modded = p.mod.src !== 'none';
      if (modded !== lastMod) { track.classList.toggle('modded', modded); modBtn.classList.toggle('on', modded); lastMod = modded; }
      if (modded && c !== lastC) { cur.style.left = (((c - p.min) / (p.max - p.min || 1)) * 100).toFixed(2) + '%'; val.textContent = fmt(p, c); lastC = c; }
      midiTag.textContent = p.midi ? (p.midi.type === 'cc' ? 'CC' : 'N') + p.midi.num : '';
      el.classList.toggle('learning', app.midi.learnTarget === p);
    },
  };
  live.add(w);
  w.update();

  let dragging = false, startX = 0, startN = 0;
  track.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    track.setPointerCapture(e.pointerId);
    dragging = true;
    const r = track.getBoundingClientRect();
    if (e.shiftKey) { startX = e.clientX; startN = p.normalized; }
    else { p.setNormalized((e.clientX - r.left) / r.width); startX = e.clientX; startN = p.normalized; }
    opts.onchange?.();
  });
  track.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const r = track.getBoundingClientRect();
    const k = e.shiftKey ? 0.1 : 1;
    p.setNormalized(Math.min(1, Math.max(0, startN + ((e.clientX - startX) / r.width) * k)));
    opts.onchange?.();
  });
  track.addEventListener('pointerup', () => { dragging = false; });
  track.addEventListener('dblclick', () => { p.set(p.default); opts.onchange?.(); });
  track.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (p.midi && e.shiftKey) { p.midi = null; app.toast('MIDI mapping removed'); return; }
    app.midi.learn(p);
    app.toast(`MIDI learn: move a control for "${p.label}" (Shift+right-click removes)`);
  });
  modBtn.addEventListener('click', () => openModPopover(modBtn, p));
  return el;
}

export function openModPopover(anchor, p) {
  openPopover(anchor, (pop) => {
    pop.append(
      h('div', { style: 'font-weight:700' }, 'Modulate: ' + p.label),
      field('Source', select(MOD_SOURCES, p.mod.src, (v) => { p.mod.src = v; })),
      field('Amount', h('input', { type: 'range', min: -1, max: 1, step: 0.01, value: p.mod.amount, oninput: (e) => { p.mod.amount = +e.target.value; } })),
      field('LFO length', select(LFO_RATES.map((r) => [String(r), r + (r === 1 ? ' beat' : ' beats')]), String(p.mod.rate), (v) => { p.mod.rate = +v; })),
      h('div', { class: 'hint' }, 'Final value = slider + amount × range × source. LFOs and Random follow the BPM.'),
    );
  });
}
