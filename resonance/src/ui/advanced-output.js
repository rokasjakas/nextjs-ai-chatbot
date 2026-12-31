// Advanced Output page: the tree of screens / slices / masks on the left, the tool bar over the two views (Input
// Selection = which part of the composition every slice takes, Output Transformation = where it lands on the screen),
// zoom and pan, undo / redo, presets of whole output set-ups, and the properties of a screen on the right.
import { h, select, field, openPopover, closePopover, askText, askDelete } from './widgets.js';
import { TEST_MODES, sliceTint } from '../engine/test-card.js';
import { makeSlice, makeMask, makeScreen, maskToJSON, copyName, newName, newGroup, groupOf, tidyGroups, sliceUnits } from '../engine/mapping.js';
const $ = (id) => document.getElementById(id);
const PRESETS = 'resonance.outPresets';
const HINT = {
  in: ['Input Selection', 'Which part of the composition every slice takes. Drag a slice to move it, its corners to resize it (Shift = keep the proportions). Ctrl + click = choose several (or draw a frame from an empty place), Ctrl + drag = copy, Alt = no snapping, right-click = more.'],
  out: ['Output Transformation', 'Where the slices land on this screen. Drag a slice to move it, its corners to resize it (Shift = keep the proportions). WARP in the bar above: the corners and points bend the slice instead (Shift = fine). Ctrl + click = choose several (or draw a frame from an empty place), Ctrl + drag = copy, Alt = no snapping, arrows = 1 px (Shift: 10 px), right-click = more.'],
  both: ['Input + Output', 'Left: what every slice takes from the composition. Right: where it lands on this screen.'],
};
export class AdvancedOutput {
  constructor(app) {
    this.app = app; this.view = localStorage.getItem('resonance.aoView') || 'in'; if (!HINT[this.view]) this.view = 'in';
    this.z = { in: { z: 1, x: 0, y: 0 }, out: { z: 1, x: 0, y: 0 } }; this.hand = false; this.closed = new Set();
    this.undoList = []; this.redoList = []; this.guides = new Map();
    for (const [id, k] of [['pane-input', 'in'], ['pane-output', 'out']]) {
      const p = $(id);
      p.addEventListener('wheel', (e) => { if (app.tab !== 'map') return; e.preventDefault(); this.zoomAt(k, Math.exp(-e.deltaY * 0.0012), e, p); }, { passive: false });
      p.addEventListener('pointerdown', (e) => {
        if (app.tab !== 'map' || !(e.button === 1 || (this.hand && e.button === 0))) return;
        e.preventDefault(); e.stopPropagation(); p.setPointerCapture(e.pointerId);
        const v = this.z[k], x0 = e.clientX - v.x, y0 = e.clientY - v.y, mv = (ev) => { v.x = ev.clientX - x0; v.y = ev.clientY - y0; app.layoutStage(); };
        const up = () => { p.removeEventListener('pointermove', mv); p.removeEventListener('pointerup', up); p.removeEventListener('pointercancel', up); };
        p.addEventListener('pointermove', mv); p.addEventListener('pointerup', up); p.addEventListener('pointercancel', up);
      }, true);
    }
    this.setView(this.view);
  }
  get mp() { return this.app.project.mapping; }
  get ed() { return this.app.mapEditor; }

  // ---------------------------------------------------------------- views, zoom
  setView(v) {
    this.view = v; localStorage.setItem('resonance.aoView', v);
    for (const k of ['in', 'out', 'both']) document.body.classList.toggle('ao-' + k, k === v);
    this.bar(); this.tree(); this.app.layoutStage?.();
  }
  zoomAt(k, f, e, pane) {
    const v = this.z[k], z = Math.max(0.25, Math.min(8, v.z * f)), q = z / v.z, r = pane.getBoundingClientRect(), cx = e ? e.clientX - r.left - r.width / 2 : 0, cy = e ? e.clientY - r.top - r.height / 2 : 0;
    v.x = cx - (cx - v.x) * q; v.y = cy - (cy - v.y) * q; v.z = z; if (Math.abs(z - 1) < 0.02) { v.z = 1; if (!e) v.x = v.y = 0; }
    this.app.layoutStage();
  }
  keys() { return this.view === 'both' ? ['in', 'out'] : [this.view]; }
  // called by layoutStage: the scale of the picture that is shown, for the tool bar
  scaled(k, fitW) { this.fitW ||= {}; this.fitW[k] = fitW; if (this.zoomEl && k === this.keys()[0]) { const t = Math.round((fitW * this.z[k].z * 100) / (k === 'in' ? this.app.project.resolution.w : this.app.project.outRes.w)) + ' %'; if (this.zoomEl.textContent !== t) this.zoomEl.textContent = t; } }
  zoomMenu(a) {
    openPopover(a, (pop) => {
      const go = (fn) => () => { closePopover(); for (const k of this.keys()) { const v = this.z[k]; fn(v, k); v.x = v.y = 0; } this.app.layoutStage(); };
      pop.append(h('div', { class: 'ne-menu' }, h('button', { onclick: go((v) => { v.z = 1; }) }, 'Fit'), ...[25, 50, 100, 200, 400].map((p) => h('button', { onclick: go((v, k) => { v.z = Math.max(0.25, Math.min(8, (p / 100) * (k === 'in' ? this.app.project.resolution.w : this.app.project.outRes.w) / Math.max(1, this.fitW?.[k] || 1))); }) }, p + ' %'))),
        h('div', { class: 'hint' }, 'Mouse wheel = zoom at the pointer. Hand tool or middle button = move the view.'));
    });
  }

  // ---------------------------------------------------------------- tool bar
  bar() {
    const box = $('ao-bar'), app = this.app, G = this.ed.grid; box.innerHTML = '';
    const tab = (k, l) => h('button', { class: 'ao-tab' + (this.view === k ? ' on' : ''), onclick: () => this.setView(k) }, l);
    this.zoomEl = h('button', { title: 'Zoom' }, this.zoomEl?.textContent || '100 %'); this.zoomEl.onclick = () => this.zoomMenu(this.zoomEl);
    this.undoB = h('button', { title: 'Undo (Ctrl+Z)', onclick: () => this.undo() }, '↶'); this.redoB = h('button', { title: 'Redo (Ctrl+Y)', onclick: () => this.redo() }, '↷');
    const hand = h('button', { class: this.hand ? 'on' : '', title: 'Hand: drag to move the view (or the middle mouse button)' }, 'HAND'); hand.onclick = () => { this.hand = !this.hand; document.body.classList.toggle('ao-hand', this.hand); this.bar(); };
    const mag = h('button', { class: G.snapPts ? 'on' : '', title: 'Snap to points, edges and the centre (Alt while dragging = off)' }, 'SNAP'); mag.onclick = () => { G.snapPts = !G.snapPts; this.ed.saveGrid(); this.bar(); };
    const grid = h('button', { class: G.show || G.snapGrid ? 'on' : '', title: 'Grid' }, '▦ ▾'); grid.onclick = () => this.gridMenu(grid);
    const test = h('button', { class: this.mp.testPattern ? 'on' : '', title: 'A test picture instead of the composition: name, size, time, grid, scan lines' }, 'TEST PATTERN ▾'); test.onclick = () => openPopover(test, (pop) => pop.append(h('div', { class: 'ne-menu seg' }, ...TEST_MODES.map(([k, l]) => h('button', { class: (this.mp.testPattern || '') === k ? 'on' : '', onclick: () => { closePopover(); this.mp.testPattern = k; this.bar(); } }, l)))));
    const mode = (w, l, title) => h('button', { class: 'ao-mode' + (this.ed.warp === w ? ' on' : ''), title, onclick: () => { this.ed.setWarp(w); this.bar(); } }, l);
    const modes = this.view === 'in' ? [] : [mode(false, 'RESIZE', 'The corners of a slice on the output change its size, like in Input Selection (Shift = keep the proportions)'), mode(true, 'WARP', 'Every corner and point moves on its own: corner pin, curved surfaces (Shift = fine)')];
    this.sizeEl = h('span', { class: 'ao-size' });
    box.append(tab('in', 'Input Selection'), tab('out', 'Output Transformation'), tab('both', 'Both'), ...modes, this.zoomEl, this.undoB, this.redoB, hand, mag, grid, test, h('div', { class: 'spacer' }), this.sizeEl);
    this.refresh();
  }
  refresh() {
    if (!this.sizeEl) return; const r = this.app.project.resolution, o = this.app.project.outRes, sc = this.mp.screen;
    this.sizeEl.textContent = (this.view !== 'out' ? `Composition ${r.w}×${r.h}` : '') + (this.view === 'both' ? ' · ' : '') + (this.view !== 'in' ? `${sc.name} ${o.w}×${o.h}` : '');
    this.undoB.disabled = this.undoList.length < 2; this.redoB.disabled = !this.redoList.length;
    $('in-label').textContent = `INPUT SELECTION · ${r.w} × ${r.h} (= composition)`;
  }
  gridMenu(a) {
    const G = this.ed.grid, save = () => { this.ed.saveGrid(); this.bar(); };
    openPopover(a, (pop) => {
      const chk = (l, k) => h('label', { class: 'group' }, h('input', { type: 'checkbox', checked: !!G[k], onchange: (e) => { G[k] = e.target.checked; save(); } }), l);
      pop.append(chk('Show grid', 'show'), chk('Snap to grid', 'snapGrid'),
        field('Grid size (px)', select([8, 10, 16, 20, 25, 32, 40, 50, 64, 80, 100, 128, 160, 200].map((n) => [String(n), String(n)]), String(G.size), (v) => { G.size = +v; save(); })),
        field('Snap distance', h('input', { type: 'number', min: 2, max: 40, step: 1, value: G.tol, onchange: (e) => { G.tol = Math.min(40, Math.max(2, +e.target.value || 10)); save(); } })));
    });
  }

  // ---------------------------------------------------------------- tree
  tree() {
    const box = $('ao-left'), app = this.app, mp = this.mp, ed = this.ed; if (!box || !ed) return;
    const old = $('ao-tree')?.scrollTop || 0; box.innerHTML = '';
    const pre = h('button', { title: 'Whole output set-ups: screens, slices, masks (kept on this computer)' }, 'Presets ▾'); pre.onclick = () => this.presetMenu(pre);
    const add = h('button', { title: 'Add a screen, slice or mask' }, '＋ ▾'); add.onclick = () => this.addMenu(add);
    const list = h('div', { id: 'ao-tree', class: 'scroll' });
    const row = (cls, o, name, sub, pick, opts) => {
      const en = h('input', { type: 'checkbox', checked: opts.list ? opts.list.some((s) => s.enabled) : o.enabled, title: 'On / off', onclick: (e) => e.stopPropagation(), onchange: (e) => { for (const x of opts.list || (opts.kind === 'slice' && ed.picked.includes(o) ? ed.picked : [o])) x.enabled = e.target.checked; opts.screen ? app.screensChanged() : (mp.version++, this.tree()); } });
      const r = h('div', { class: 'ao-row ' + cls + ((opts.list ? opts.list.some((s) => s.enabled) : o.enabled) ? '' : ' off'), draggable: 'true' }, opts.tw || null, en, opts.dot || null, h('span', { class: 'nm' }, name, sub ? h('span', { class: 'sub' }, sub) : null), opts.tail || null);
      r.onclick = (e) => { const mod = opts.kind === 'slice' && (e.ctrlKey || e.metaKey || e.shiftKey); if (e.detail === 2 && !mod) return this.rename(o, opts.screen); pick(mod ? e : {}); };
      r.oncontextmenu = opts.menu;
      r.ondragstart = (e) => { this.dragO = opts.list ? { o: opts.list[0], kind: 'slice', sc: opts.sc, list: opts.list, group: o } : { o, kind: opts.kind, sc: opts.sc }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', name); };
      r.ondragover = (e) => { const d = this.dragO; if (!d || (d.kind === 'screen') !== (opts.kind === 'screen') && d.kind === 'screen') return; e.preventDefault(); r.classList.add('drop'); };
      r.ondragleave = () => r.classList.remove('drop'); r.ondragend = () => { this.dragO = null; };
      r.ondrop = (e) => { e.preventDefault(); r.classList.remove('drop'); this.dropOn(o, opts); };
      list.append(r);
    };
    const units = sliceUnits(mp.screens);
    for (const sc of mp.screens) {
      const R = sc.res, shut = this.closed.has(sc.id), cur = sc === mp.screen;
      const tw = h('span', { class: 'tw', onclick: (e) => { e.stopPropagation(); shut ? this.closed.delete(sc.id) : this.closed.add(sc.id); this.tree(); } }, shut ? '▶' : '▼');
      row((cur ? 'cur ' : '') + (cur && ed.target === 'screen' ? 'sel' : ''), sc, sc.name, `${this.device(sc)} (${R.w}×${R.h})`, () => app.selectScreen(sc.id),
        { kind: 'screen', screen: true, sc, tw, tail: app.outWinOf(sc.id) ? h('span', { class: 'pv-tag live', style: 'font-size:9px' }, 'OUT') : null, menu: (e) => { e.preventDefault(); app.selectScreen(sc.id); this.addMenu({ getBoundingClientRect: () => ({ left: e.clientX, top: e.clientY, bottom: e.clientY }) }); } });
      if (shut) continue;
      for (const s of sc.slices) {
        const g = groupOf(sc, s), inG = g ? sc.slices.filter((x) => x.group === g.id) : null, hid = g && this.closed.has(g.id);
        if (g && inG[0] === s) {
          const all = () => { this.toScreen(sc); ed.selectMany(inG.map((x) => x.id), s.id); };
          row('child grp ' + (cur && inG.every((x) => ed.picked.includes(x)) ? 'sel' : ''), g, g.name, '', all, { kind: 'group', sc, list: inG,
            tw: h('span', { class: 'tw', title: 'Show / hide its slices', onclick: (e) => { e.stopPropagation(); hid ? this.closed.delete(g.id) : this.closed.add(g.id); this.tree(); } }, hid ? '▶' : '▼'),
            dot: h('i', { class: 'grp-dot', title: 'Its colour in the test pattern', style: `background:rgb(${sliceTint(units.get(g))})` }), tail: h('span', { class: 'dim', style: 'font-size:10px' }, String(inG.length)),
            menu: (e) => { all(); app.sliceMenu(e, s); } });
        }
        if (hid) continue;
        row('child ' + (g ? 'ing ' : '') + (cur && ed.picked.includes(s) ? 'sel' : ''), s, s.name, '', (e) => { this.toScreen(sc); e.shiftKey ? ed.selectTo(s.id) : e.ctrlKey || e.metaKey ? ed.toggle(s.id) : ed.select(s.id); }, { kind: 'slice', sc, tail: s.cols * s.rows > 4 ? h('span', { class: 'dim', style: 'font-size:10px' }, s.cols + '×' + s.rows) : null, menu: (e) => { this.toScreen(sc); app.sliceMenu(e, s); } });
      }
      for (const m of sc.masks) row('child ' + (cur && m.id === ed.selMask && ed.target === 'mask' ? 'sel' : ''), m, '◇ ' + m.name, '', () => { this.toScreen(sc); ed.selectMask(m.id); if (this.view === 'in') this.setView('out'); }, { kind: 'mask', sc, menu: (e) => { e.preventDefault(); this.toScreen(sc); ed.selectMask(m.id); } });
    }
    const [t, x] = HINT[this.view];
    box.append(h('div', { class: 'ao-top' }, pre, add), list, h('div', { class: 'ao-hint' }, h('b', {}, t), x));
    list.scrollTop = old; this.refresh();
  }
  device(sc) { return sc.out?.display != null ? sc.out.label.replace(/ \(.*/, '') || 'Display' : sc.out?.window ? 'Window' : sc.ndi && this.app.renderer.ndi.enabled ? 'NDI' : 'Not connected'; }
  toScreen(sc) { if (this.mp.screen !== sc) this.app.selectScreen(sc.id); }
  async rename(o, screen) { const n = await askText('Rename', o.name); if (n) { o.name = n; screen ? this.app.screensChanged() : this.app.sliceChanged(); } }
  dropOn(o, t) {
    const d = this.dragO, mp = this.mp; this.dragO = null; if (!d || d.o === o) return;
    if (d.kind === 'screen') { if (t.kind !== 'screen') return; mp.screens.splice(mp.screens.indexOf(d.o), 1); mp.screens.splice(mp.screens.indexOf(o), 0, d.o); this.app.screensChanged(); return; }
    // one of several chosen slices takes them all along
    const L = d.kind + 's', from = d.sc[L], to = t.sc[L], list = d.list || (d.kind === 'slice' && this.ed.picked.includes(d.o) ? this.ed.picked : [d.o]); if (list.includes(o)) return;
    if (d.kind === 'slice' && from !== to && from.length <= list.length) { this.app.toast('A screen keeps at least one slice'); return; }
    if (d.group && o === d.group) return;
    for (const x of list) from.splice(from.indexOf(x), 1); const at = t.kind === 'group' ? to.findIndex((x) => x.group === o.id) : t.kind === d.kind ? to.indexOf(o) : to.length;
    // dropped on a group or on a slice of one: into that group. A whole group stays a group, also on another screen
    if (d.kind === 'slice') {
      let g = d.group; if (g && d.sc !== t.sc) { d.sc.groups.splice(d.sc.groups.indexOf(g), 1); if (t.sc.groups.some((x) => x.id === g.id)) g = newGroup(g.name); t.sc.groups.push(g); }
      for (const x of list) x.group = g ? g.id : t.kind === 'group' ? o.id : t.kind === 'slice' ? o.group : null;
      if (d.sc !== t.sc) queueMicrotask(() => { tidyGroups(d.sc); this.tree(); });
    } to.splice(at < 0 ? to.length : at, 0, ...list);
    this.toScreen(t.sc); d.kind === 'slice' ? this.ed.selectMany(list.map((x) => x.id), d.o.id) : this.ed.selectMask(d.o.id); this.app.sliceChanged();
  }
  addMenu(a) {
    const app = this.app, ed = this.ed, mp = this.mp, s = ed.target === 'screen' || ed.target === 'mask' ? null : ed.slice, P = ed.picked, w = P.length > 1 ? P.length + ' slices' : 'slice';
    openPopover(a, (pop) => {
      const it = (l, fn, key, cls) => h('button', { class: cls || '', onclick: () => { closePopover(); fn(); } }, l, key ? h('span', { class: 'dim', style: 'float:right;margin-left:14px' }, key) : null);
      pop.append(h('div', { class: 'ne-menu' }, it('New screen', () => app.screenAdd()), it('New slice', () => this.newSlice()), it('New mask', () => this.newMask()),
        s ? it(`Group ${w}…`, () => app.sliceAskGroup(P), 'Ctrl+G') : null, s ? it(`Split ${w} into parts…`, () => app.sliceSplit(P)) : null, it('Duplicate', () => this.duplicate(), 'Ctrl+D'), it('Rename…', () => this.renameSel(), 'F2'), s ? it('Copy ' + w, () => app.sliceCopy(P), 'Ctrl+C') : null, app._sliceClip ? it(app._sliceClip.length > 1 ? `Paste ${app._sliceClip.length} slices` : 'Paste slice', () => app.slicePaste(null), 'Ctrl+V') : null, it('Delete', () => this.remove(), 'Del', 'danger')));
    });
  }
  newSlice() { const mp = this.mp, s = makeSlice({ name: newName('Slice', mp.slices), out: { x0: 0.25, y0: 0.25, x1: 0.75, y1: 0.75 }, input: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 } }); mp.slices.push(s); this.ed.select(s.id); this.app.sliceChanged(); }
  newMask() { const m = makeMask({ name: newName('Mask', this.mp.masks) }); this.mp.masks.push(m); this.ed.selectMask(m.id); if (this.view === 'in') this.setView('out'); this.app.sliceChanged(); }
  duplicate() {
    const ed = this.ed, mp = this.mp;
    if (ed.target === 'screen') this.app.screenAdd(mp.screen);
    else if (ed.target === 'mask' && ed.mask) { const m = makeMask({ ...maskToJSON(ed.mask), name: copyName(ed.mask.name, mp.masks.map((x) => x.name)) }); m.points = m.points.map((p) => [p[0] + 0.03, p[1] + 0.03]); mp.masks.push(m); ed.selectMask(m.id); this.app.sliceChanged(); }
    else if (ed.slice) this.app.sliceDuplicate(ed.picked);
  }
  remove() {
    const ed = this.ed, mp = this.mp;
    if (ed.target === 'screen') this.app.screenDelete(mp.screen);
    else if (ed.target === 'mask' && ed.mask) { mp.masks.splice(mp.masks.indexOf(ed.mask), 1); ed.selectMask(null); this.app.sliceChanged(); }
    else if (ed.slice) this.app.sliceDelete(ed.picked);
  }
  renameSel() { const ed = this.ed; if (ed.target === 'screen') this.rename(this.mp.screen, true); else if (ed.target === 'mask') { if (ed.mask) this.rename(ed.mask); } else this.app.sliceAskName(ed.picked); }
  key(e) {
    const k = e.key.toLowerCase(), ed = this.ed, app = this.app;
    if (k === 'z') { e.shiftKey ? this.redo() : this.undo(); return true; } if (k === 'y') { this.redo(); return true; }
    if (k === 'd') { this.duplicate(); return true; } if (k === 'a') { ed.selectMany(this.mp.slices.map((s) => s.id)); return true; }
    if (k === 'g' && ed.picked.length) { e.shiftKey ? app.sliceSetGroup(ed.picked, null) : app.sliceAskGroup(ed.picked); return true; }
    if (k === 'c' && ed.picked.length) { this.app.sliceCopy(ed.picked); return true; } if (k === 'v') { this.app.slicePaste(null); return true; }
    return false;
  }

  // ---------------------------------------------------------------- undo / redo, presets
  snap() { return JSON.stringify(this.mp.screens, (k, v) => (k === 'guide' ? undefined : v)); }
  // every frame while the page is open: a finished change (not during a drag) is one step
  step() {
    const mp = this.mp, now = performance.now();
    if (this.hMp !== mp) { this.hMp = mp; this.hV = mp.version; this.undoList = [this.snap()]; this.redoList = []; this.refresh(); return; }
    if (mp.version !== this.seenV) { this.seenV = mp.version; this.at = now; return; }
    if (mp.version === this.hV || this.ed.drag || now - this.at < 250) return;
    this.hV = mp.version; const s = this.snap(); if (s === this.undoList[this.undoList.length - 1]) return;
    this.undoList.push(s); if (this.undoList.length > 60) this.undoList.shift(); this.redoList = []; this.refresh();
  }
  undo() { this.at = 0; this.seenV = this.mp.version; this.step(); if (this.undoList.length < 2) return; this.redoList.push(this.undoList.pop()); this.load(this.undoList[this.undoList.length - 1]); }
  redo() { const s = this.redoList.pop(); if (!s) return; this.undoList.push(s); this.load(s); }
  load(str) {
    const mp = this.mp, ed = this.ed, guides = new Map(mp.screens.map((s) => [s.id, s.guide])), si = mp.slices.findIndex((s) => s.id === ed.selectedId), mi = mp.masks.findIndex((m) => m.id === ed.selMask), t = ed.target, pk = ed.picked.map((s) => mp.slices.indexOf(s));
    const L = []; for (const j of JSON.parse(str)) L.push(makeScreen({ ...j, guide: guides.get(j.id) }, L.map((x) => x.id)));
    for (const s of mp.screens) if (!L.some((x) => x.id === s.id)) this.app.closeOutput(s);
    mp.screens = L; if (!L.some((s) => s.id === mp.cur)) mp.cur = L[0].id;
    ed.selectedId = (mp.slices[si] || null)?.id ?? null; ed.sel = new Set(pk.map((i) => mp.slices[i]?.id)); ed.selMask = mp.masks[mi]?.id ?? null; ed.target = (t === 'mask' && !ed.selMask) || (t !== 'screen' && t !== 'mask' && !ed.selectedId) ? 'screen' : t; ed.selPoint = ed.selMPoint = -1;
    this.app.screensChanged(); this.hV = this.seenV = mp.version; this.refresh();
  }
  presetMenu(a) {
    const get = () => { try { return JSON.parse(localStorage.getItem(PRESETS)) || {}; } catch (_) { return {}; } }, put = (o) => localStorage.setItem(PRESETS, JSON.stringify(o)), P = get();
    openPopover(a, (pop) => {
      const L = h('div', { class: 'ne-menu' });
      for (const n of Object.keys(P).sort()) L.append(h('div', { class: 'group' }, h('button', { style: 'flex:1;text-align:left', onclick: () => { closePopover(); this.load(P[n]); this.hV = -1; this.app.toast('Output preset: ' + n); } }, n), h('button', { class: 'icon danger', title: 'Delete this preset', onclick: async () => { closePopover(); if (await askDelete(`Delete the preset "${n}"?`)) { const o = get(); delete o[n]; put(o); } } }, '✕')));
      if (!Object.keys(P).length) L.append(h('div', { class: 'hint' }, 'No presets yet.'));
      L.append(h('button', { onclick: async () => { closePopover(); const n = await askText('Save the output set-up as', ''); if (n) { const o = get(); o[n] = this.snap(); put(o); this.app.toast('Preset saved: ' + n); } } }, '＋ Save as…'));
      pop.append(L);
    });
  }

  // ---------------------------------------------------------------- properties of a screen
  guide(sc) {
    if (!sc.guide) return null; let g = this.guides.get(sc.guide);
    if (!g) { g = new Image(); g.src = sc.guide; this.guides.set(sc.guide, g); if (this.guides.size > 12) this.guides.delete(this.guides.keys().next().value); }
    return g.complete && g.naturalWidth ? g : null;
  }
  loadGuide(sc) {
    const f = h('input', { type: 'file', accept: 'image/*' });
    f.onchange = async () => {
      if (!f.files[0]) return;
      try { const b = await createImageBitmap(f.files[0]), k = Math.min(1, 1600 / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = Math.max(1, b.width * k); c.height = Math.max(1, b.height * k); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); sc.guide = c.toDataURL('image/jpeg', 0.85); this.app.renderInspector(); if (this.view === 'out') this.setView('in'); }
      catch (e) { this.app.toast('This picture could not be opened'); }
    };
    f.click();
  }
  screenProps(sec, range) {
    const app = this.app, sc = this.mp.screen, R = sc.res;
    const out = h('button', { title: 'Choose the display, or open it as a window' }, this.device(sc) + ' ▾'); out.onclick = () => app.outputMenu(out);
    const num = (k) => h('input', { type: 'number', min: 16, max: 16384, step: 1, value: R[k], onchange: (e) => { const v = Math.max(16, Math.min(16384, Math.round(+e.target.value) || R[k])); sc.res = { ...R, [k]: v }; app.screensChanged(); } });
    return sec(sc.name,
      field('Name', h('input', { type: 'text', value: sc.name, onchange: (e) => { sc.name = e.target.value || sc.name; app.screensChanged(); } })),
      field('Device', out), field('Width', num('w')), field('Height', num('h')), field('Size preset', app.screenSizeSel(sc, () => app.screensChanged())),
      app.renderer.crop(sc.id) ? null : h('div', { class: 'hint warn' }, 'The screens together are too big for this graphics card: make some of them smaller.'),
      h('label', { class: 'group' }, h('input', { type: 'checkbox', checked: sc.ndi, onchange: (e) => { sc.ndi = e.target.checked; app.screensChanged(); } }), 'Send over NDI (when NDI OUT is on)'),
      range('Opacity', sc, 'opacity', 0, 1, 0.01), range('Brightness', sc, 'brightness', 0, 2, 0.01), range('Contrast', sc, 'contrast', 0, 2, 0.01),
      range('Red', sc.rgb, 0, 0, 2, 0.01), range('Green', sc.rgb, 1, 0, 2, 0.01), range('Blue', sc.rgb, 2, 0, 2, 0.01),
      h('b', {}, 'Input guide'),
      h('div', { class: 'group' }, h('button', { onclick: () => this.loadGuide(sc) }, sc.guide ? 'Other picture…' : 'Load picture…'), sc.guide ? h('button', { class: 'danger', onclick: () => { sc.guide = null; app.renderInspector(); } }, 'Remove') : null),
      sc.guide ? range('Guide opacity', sc, 'guideOp', 0, 1, 0.01) : null,
      h('div', { class: 'hint' }, 'A plan or photo of the stage under the slices in Input Selection, to draw them by. It is never sent out.'));
  }
}
