// Effect knobs: 16 knobs between the node faders and the bump buttons.
// 4 groups (Layer Effects 1 / 2, Global Effects 1 / 2) × 4 pages. Click an empty knob (or right-click), then click any
// parameter on the screen (as in MIDI MAP), or choose it from the list. Every layer has its own set in the layer groups.
import { h, liveEl, openPopover, closePopover, openModPopover } from './widgets.js';
import { KNOB_GROUPS, KNOB_PAGES, KNOB_COUNT } from '../engine/project.js';

const ARC = 0.75; // the knob turns through 270°
const R = 15, C = 2 * Math.PI * R;

function fmtV(p) {
  if (p.options) { const o = p.options.find(([v]) => v === Math.round(p.current)); return o ? o[1] : String(p.current); }
  const v = p.current;
  return Math.abs(p.max - p.min) <= 2 ? v.toFixed(2) : Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1);
}

export function renderKnobs(app) {
  const col = document.getElementById('knobs-col');
  if (!col) return;
  col.innerHTML = '';
  // the knob block can be folded to a thin strip (more room for the faders on small screens)
  const folded = localStorage.getItem('resonance.knobsFolded') === '1';
  col.classList.toggle('folded', folded);
  const foldBtn = h('button', { class: 'icon small kn-fold', title: folded ? 'Show the effect knobs' : 'Hide the effect knobs' }, folded ? '▸' : '◂');
  foldBtn.onclick = () => { localStorage.setItem('resonance.knobsFolded', folded ? '0' : '1'); renderKnobs(app); };
  if (folded) { col.append(foldBtn, h('div', { class: 'kn-vert' }, 'EFFECT KNOBS')); return; }
  const P = app.project, K = P.knobs;
  const G = KNOB_GROUPS[K.group];
  const rerender = () => renderKnobs(app);
  // group + page selectors (both can be mapped to MIDI / keys)
  const groups = h('div', { class: 'kn-groups' }, ...KNOB_GROUPS.map((g, i) => {
    const b = h('button', { class: 'small' + (i === K.group ? ' on' : '') + (g.kind === 'global' ? ' glob' : ''), title: g.name },
      (g.kind === 'global' ? 'GLB ' : 'LYR ') + (i % 2 + 1));
    b.onclick = () => { K.group = i; rerender(); };
    app.cmap?.bind(b, app.cmap.action('knobGroup' + i, 'Knobs: ' + g.name, () => { app.project.knobs.group = i; app.renderKnobs(); }));
    return b;
  }));
  const pages = h('div', { class: 'kn-pages' }, h('span', { class: 'lbl' }, 'PAGE'), ...Array.from({ length: KNOB_PAGES }, (_, i) => {
    const b = h('button', { class: 'small' + (i === K.pages[K.group] ? ' on' : '') }, String(i + 1));
    b.onclick = () => { K.pages[K.group] = i; rerender(); };
    app.cmap?.bind(b, app.cmap.action('knobPage' + i, 'Knobs: page ' + (i + 1), () => { const k = app.project.knobs; k.pages[k.group] = i; app.renderKnobs(); }));
    return b;
  }));
  col.append(
    h('div', { class: 'mx-title kn-head' }, foldBtn, groups, pages),
    h('div', { class: 'kn-title' + (G.kind === 'global' ? ' glob' : '') }, G.name, h('span', { class: 'dim' }, (G.kind === 'global' ? '' : ' · ' + (P.focusDeck?.name || '')) + ' / Page ' + (K.pages[K.group] + 1))),
  );
  const grid = h('div', { class: 'kn-grid' });
  for (let i = 0; i < KNOB_COUNT; i++) grid.append(knob(app, i, rerender));
  col.append(grid);
}

function knob(app, i, rerender) {
  const P = app.project;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 40 40'); svg.setAttribute('class', 'kn-svg');
  const mk = (cls) => { const c = document.createElementNS(ns, 'circle'); c.setAttribute('cx', 20); c.setAttribute('cy', 20); c.setAttribute('r', R); c.setAttribute('class', cls); c.setAttribute('transform', 'rotate(135 20 20)'); svg.append(c); return c; };
  const track = mk('kn-track'), arc = mk('kn-arc'), live = mk('kn-live');
  track.setAttribute('stroke-dasharray', `${C * ARC} ${C}`);
  const dot = document.createElementNS(ns, 'line'); dot.setAttribute('class', 'kn-dot'); svg.append(dot);
  const name = h('div', { class: 'kn-name' }), where = h('div', { class: 'kn-where' }), val = h('div', { class: 'kn-val' });
  const aud = h('button', { class: 'small kn-aud', title: 'Audio react: the music moves this parameter (ON / OFF) · right-click = source / amount' }, '♪');
  const el = h('div', { class: 'kn' + (pick?.i === i ? ' picking' : '') }, aud, svg, val, name, where);
  el._knob = i;
  aud.addEventListener('pointerdown', (e) => e.stopPropagation());
  aud.onclick = (e) => {
    e.stopPropagation();
    const t = target(); if (!t) return;
    const p = t.p;
    if (p.mod.src !== 'none') { p._knobSrc = p.mod.src; p.mod.src = 'none'; }
    else { p.mod.src = p._knobSrc || 'beat'; if (!p.mod.amount) p.mod.amount = 0.5; }
  };
  aud.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); const t = target(); if (t) openModPopover(aud, t.p); });
  const target = () => P.knobTarget(P.knobSlot(i));
  let last = '';
  liveEl(el, () => {
    const t = target();
    const key = t ? t.fx.id + t.p.key + t.p.value.toFixed(4) + t.p.current.toFixed(4) + t.fx.enabled + t.where + t.p.mod.src : 'none';
    if (key === last) return;
    last = key;
    el.classList.toggle('empty', !t);
    aud.style.visibility = t ? '' : 'hidden';
    const on = !!t && t.p.mod.src !== 'none';
    aud.classList.toggle('on', on); aud.title = (on ? 'Audio react ON (' + t.p.mod.src + ')' : 'Audio react OFF') + ' · click = on / off · right-click = source / amount';
    if (!t) {
      arc.setAttribute('stroke-dasharray', `0 ${C}`); live.setAttribute('stroke-dasharray', `0 ${C}`);
      dot.setAttribute('x1', 20); dot.setAttribute('y1', 20); dot.setAttribute('x2', 20); dot.setAttribute('y2', 20);
      name.textContent = String(i + 1); where.textContent = '+ assign'; val.textContent = '';
      el.title = 'Knob ' + (i + 1) + ': click to assign an effect parameter';
      return;
    }
    const p = t.p, n = p.normalized, c = Math.min(1, Math.max(0, (p.current - p.min) / (p.max - p.min || 1)));
    arc.setAttribute('stroke-dasharray', `${C * ARC * n} ${C}`);
    live.setAttribute('stroke-dasharray', p.mod.src !== 'none' ? `${C * ARC * c} ${C}` : `0 ${C}`);
    const a = (135 + 270 * n) * Math.PI / 180;
    dot.setAttribute('x1', 20 + Math.cos(a) * 6); dot.setAttribute('y1', 20 + Math.sin(a) * 6);
    dot.setAttribute('x2', 20 + Math.cos(a) * 12); dot.setAttribute('y2', 20 + Math.sin(a) * 12);
    name.textContent = p.label;
    where.textContent = t.fx.def.name + ' · ' + t.where;
    val.textContent = fmtV(p);
    el.classList.toggle('off', !t.fx.enabled);
    el.title = `${p.label} — ${t.fx.def.name} (${t.where})\nDrag up/down (Shift = fine) · wheel · double-click = reset · right-click = menu`;
  });
  // drag up / down
  let drag = false, moved = 0, ly = 0;
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    el.setPointerCapture(e.pointerId); drag = true; moved = 0; ly = e.clientY;
  });
  el.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dy = ly - e.clientY; ly = e.clientY;
    moved += Math.abs(dy);
    const t = target();
    if (!t || !dy) return;
    const p = t.p;
    if (p.int || p.options) { p._kacc = (p._kacc || 0) + dy / 12; const s = Math.trunc(p._kacc); if (s) { p._kacc -= s; p.set(p.value + s); } return; }
    p.setNormalized(Math.min(1, Math.max(0, p.normalized + dy / (e.shiftKey ? 1500 : 160))));
  });
  el.addEventListener('pointerup', () => {
    if (drag && moved < 3 && !target()) startPick(app, i);
    drag = false;
  });
  el.addEventListener('wheel', (e) => {
    const t = target(); if (!t) return;
    e.preventDefault();
    const p = t.p, d = e.deltaY < 0 ? 1 : -1;
    if (p.int || p.options) p.set(p.value + d); else p.setNormalized(Math.min(1, Math.max(0, p.normalized + d * (e.shiftKey ? 0.002 : 0.02))));
  }, { passive: false });
  el.addEventListener('dblclick', () => { const t = target(); if (t) t.p.set(t.p.default); });
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const t = target();
    openPopover(el, (pop) => {
      pop.append(h('div', { style: 'font-weight:700' }, 'Knob ' + (i + 1)));
      const item = (label, fn) => h('div', { class: 'fx-item', onclick: () => { closePopover(); fn(); } }, h('span', { class: 'n' }, label));
      pop.append(item(t ? 'Change parameter…' : 'Assign parameter…', () => startPick(app, i)));
      pop.append(item('Choose from the list…', () => assignMenu(app, el, i, rerender)));
      if (t) pop.append(item('Clear this knob', () => { setSlot(app, i, null); rerender(); }));
      const kt = app.cmap?.knob(i);
      if (kt) {
        pop.append(item('Learn MIDI / key for knob ' + (i + 1), () => app.cmap.learnOnce(kt)));
        if (kt.h.midi || kt.h.kbd) pop.append(item('Clear MIDI / key', () => app.cmap.clear(kt)));
      }
    });
  });
  const kt = app.cmap?.knob(i);
  if (kt) app.cmap.bind(el, kt);
  return el;
}

// a knob waits for its parameter: every parameter on the screen lights up, the clicked one goes onto the knob.
// Everything else stays usable, so another layer, node or page can be opened first. Another knob: that one waits instead.
let pick = null, eat = false;
export function startPick(app, i) {
  closePopover(); if (app.cmap?.mode) app.cmap.setMode(app.cmap.mode);
  stopPick(); pick = { app, i };
  document.body.classList.add('map-knob');
  const list = h('button', {}, 'From the list…'), no = h('button', {}, 'Cancel');
  list.onclick = () => { const k = pick.i; stopPick(); const el = [...document.querySelectorAll('.kn')].find((x) => x._knob === k); if (el) assignMenu(app, el, k, () => renderKnobs(app)); };
  no.onclick = () => stopPick();
  pick.bar = h('div', { class: 'kn-bar' }, h('b', {}, 'KNOB ' + (i + 1)), h('span', {}, 'Click the parameter this knob should move'), list, no);
  document.body.append(pick.bar); mark();
}
function mark() { for (const k of document.querySelectorAll('.kn')) k.classList.toggle('picking', pick?.i === k._knob); }
function stopPick() { if (!pick) return; pick.bar.remove(); pick = null; document.body.classList.remove('map-knob'); mark(); }
document.addEventListener('pointerdown', (e) => {
  eat = false; if (!pick || e.button) return;
  const app = pick.app, kn = e.target.closest?.('.kn'), el = e.target.closest?.('.p-ctl');
  if (!kn && !el) return;
  e.preventDefault(); e.stopPropagation(); eat = true;
  if (kn) { startPick(app, kn._knob); return; }
  const ref = app.project.knobRef(el._param);
  if (!ref) { app.toast('A knob cannot move this one'); return; }
  const i = pick.i; setSlot(app, i, ref); stopPick(); renderKnobs(app);
  const t = app.project.knobTarget(ref); app.toast(`Knob ${i + 1} → ${t ? t.fx.def.name + ' · ' + t.p.label : el._param.label}`);
}, true);
for (const ev of ['mousedown', 'pointerup', 'mouseup', 'click', 'dblclick']) document.addEventListener(ev, (e) => { if (eat) { e.preventDefault(); e.stopPropagation(); } }, true);
window.addEventListener('keydown', (e) => { if (pick && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); stopPick(); } }, true);

function setSlot(app, i, v) {
  app.project.setKnobSlot(i, v);
}

// list every effect of this group's kind with its parameters; click one to put it on the knob.
// "fill →" puts all parameters of an effect on this knob and the following ones.
function assignMenu(app, anchor, i, rerender) {
  const P = app.project, K = P.knobs, G = KNOB_GROUPS[K.group];
  openPopover(anchor, (pop) => {
    pop.classList.add('wide', 'kn-pop');
    pop.append(h('div', { style: 'font-weight:700' }, `Knob ${i + 1} · ${G.name}${G.kind === 'global' ? '' : ' · ' + (P.focusDeck?.name || '')} / Page ${K.pages[K.group] + 1}`));
    const list = [...P.knobEffects(G.kind)];
    if (!list.length) {
      pop.append(h('div', { class: 'hint' }, G.kind === 'global' ? 'No global effects yet: add one under GLOBAL EFFECTS (right panel).' : 'No layer effects yet: add one under LAYER EFFECTS or a node\'s effects (right panel).'));
      return;
    }
    const box = h('div', { class: 'kn-list' });
    let lastWhere = null;
    for (const { fx, where } of list) {
      if (where !== lastWhere) { box.append(h('div', { class: 'kn-sec' }, where)); lastWhere = where; }
      const keys = Object.keys(fx.params).flatMap((k) => [k, ...['spd'].filter((s) => fx.params[k].spd).map((s) => k + '>' + s)]);
      const fill = h('button', { class: 'small', title: 'Put all its parameters on this knob and the next ones' }, 'fill →');
      fill.onclick = (e) => {
        e.stopPropagation();
        keys.forEach((k, j) => { if (i + j < KNOB_COUNT) setSlot(app, i + j, { fx: fx.id, k }); });
        closePopover(); rerender();
      };
      box.append(h('div', { class: 'kn-fx' }, h('span', {}, fx.def.name + (fx.enabled ? '' : ' (off)')), fill));
      for (const k of keys) {
        const [k0, sub] = k.split('>'); const p = sub ? fx.params[k0][sub] : fx.params[k0];
        box.append(h('div', { class: 'fx-item kn-par', onclick: () => { setSlot(app, i, { fx: fx.id, k }); closePopover(); rerender(); } }, h('span', { class: 'n' }, p.label)));
      }
    }
    pop.append(box);
  });
}
