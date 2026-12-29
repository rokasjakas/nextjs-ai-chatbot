// Node editor (TouchDesigner / Notch style) for the selected layer's node patch.
import { soundBandUI } from './soundband-ui.js';
import { NODE_DEFS, NODE_CATEGORIES, PATCH_PRESETS, CAT_COLORS, PatchNode } from '../engine/nodes.js';
const catColor = (d) => CAT_COLORS[d.type === 'output' ? 'Output' : d.cat] || (d.kind === 'value' ? CAT_COLORS.Animate : '#9a9a9a');
import { askConfirm, h, field, paramControl, openPopover, closePopover, askText } from './widgets.js';
import { shownParam } from '../engine/params.js';

const $ = (id) => document.getElementById(id);

export class NodeEditor {
  constructor(app) {
    this.app = app;
    this.view = $('ne-view');
    this.canvas = $('ne-canvas');
    this.svg = $('ne-wires');
    this.empty = $('ne-empty');
    this.pan = { x: 40, y: 40 };
    this.zoom = 0.85;
    this.layer = null;
    this.patch = null;
    this.builtVersion = -1;
    this.selected = null;
    this.multi = new Set(); // multi-selection (Ctrl/Shift+click, Shift+drag a box)
    this.groupEls = new Map(); // group id -> { box | frame }
    this.dragLink = null;
    this.visible = false;
    this.els = new Map(); // node id -> { el, ports: Map(port -> el), out, bars: [[param, el]], val }
    this.bindView();
    $('ne-add').onclick = (e) => this.addMenu(e.currentTarget, null);
    window.addEventListener('keydown', (e) => this.onKey(e));
  }

  // ------------------------------------------------------------ lifecycle
  show() { this.visible = true; this.sync(true); }
  hide() {
    this.visible = false;
    if (this.layer) this.layer.patchPreviews = null;
  }

  // follow the selected layer / its active clip
  sync(force = false) {
    if (!this.visible) return;
    const layer = this.app.layer;
    const patch = layer && layer.patch;
    if (!force && layer === this.layer && patch === this.patch && patch && patch.version === this.builtVersion) return;
    if (this.layer && this.layer !== layer) this.layer.patchPreviews = null;
    this.layer = layer;
    this.patch = patch;
    if (patch && !patch.nodes.has(this.selected)) this.selected = null;
    this.build();
  }

  build() {
    this._wiresKey = null;
    this.canvas.innerHTML = '';
    this.els.clear();
    const patch = this.patch;
    this.empty.innerHTML = '';
    this.empty.classList.toggle('hidden', !!patch);
    if (!patch) {
      if (this.layer) this.layer.patchPreviews = null;
      const L = this.layer;
      this.empty.append(
        h('div', { class: 'ne-empty-title' }, L ? `"${L.name}" is not playing a node patch` : 'Select a layer'),
        h('div', { class: 'hint' }, 'A node patch builds a visual from nodes: noise, shapes and patterns → transforms → colors → output, with LFOs, random motion and audio driving any parameter.'),
        L ? h('div', { class: 'group', style: 'flex-wrap:wrap;justify-content:center' },
          ...Object.keys(PATCH_PRESETS).map((name) => h('button', { onclick: () => this.createPatchClip(name) }, (name === 'Empty' ? 'Start empty' : 'Start from “' + name + '”')))) : null,
      );
      this.builtVersion = -1;
      return;
    }
    const previews = new Map();
    for (const n of patch.nodes.values()) {
      const rec = this.nodeEl(n);
      this.els.set(n.id, rec);
      this.canvas.append(rec.el);
      if (rec.prev) previews.set(n.id, rec.prev);
    }
    this.layer.patchPreviews = previews;
    this.builtVersion = patch.version;
    this.buildGroups();
    this.applyTransform();
  }

  // ------------------------------------------------------------ groups
  groupOf(id) { return this.patch?.groups.find((g) => g.nodes.includes(id)) || null; }
  hiddenGroupOf(id) { const g = this.groupOf(id); return g && g.collapsed ? g : null; }

  buildGroups() {
    for (const r of this.groupEls.values()) r.el.remove();
    this.groupEls.clear();
    for (const g of this.patch.groups) {
      const members = g.nodes.map((id) => this.patch.nodes.get(id)).filter(Boolean);
      for (const n of members) { const r = this.els.get(n.id); if (r) r.el.style.display = g.collapsed ? 'none' : ''; }
      if (g.x === undefined) { g.x = Math.min(...members.map((n) => n.x)); g.y = Math.min(...members.map((n) => n.y)); }
      const title = h('span', { class: 'ne-gtitle', title: 'Double-click to rename' }, g.name || 'Group');
      title.ondblclick = async (e) => { e.stopPropagation(); const nm = await askText('Group name', g.name || 'Group'); if (nm) { g.name = nm; this.buildGroups(); } };
      if (g.collapsed) {
        const list = h('div', { class: 'ne-glist' }, ...members.map((n) => h('div', { class: 'ne-gitem ' + n.def.kind }, n.label)));
        const head = h('div', { class: 'ne-ghead' }, h('span', { class: 'ne-gtw' }, '▸'), title, h('span', { class: 'dim' }, String(members.length)));
        const el = h('div', { class: 'ne-group', title: 'Click to open the group · drag the header to move · right-click = ungroup' }, head, list);
        el.style.left = g.x + 'px'; el.style.top = g.y + 'px';
        this.dragGroup(el, head, g, members, () => { g.collapsed = false; this.build(); });
        el.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); this.groupMenu(e, g); });
        this.canvas.append(el);
        this.groupEls.set(g.id, { el, g });
      } else {
        const head = h('div', { class: 'ne-fhead', title: 'Click to fold the group · drag to move all its nodes · right-click = ungroup' }, h('span', { class: 'ne-gtw' }, '▾'), title);
        const el = h('div', { class: 'ne-frame' }, head);
        this.dragGroup(el, head, g, members, () => { g.collapsed = true; this.build(); });
        head.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); this.groupMenu(e, g); });
        this.canvas.prepend(el);
        this.groupEls.set(g.id, { el, g, frame: true });
      }
    }
    this.layoutFrames();
  }

  // drag a group header: every member node moves with it; a click without moving toggles open / folded
  dragGroup(el, head, g, members, onClick) {
    head.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      head.setPointerCapture(e.pointerId);
      const sx = e.clientX, sy = e.clientY, gx = g.x, gy = g.y, start = members.map((n) => [n, n.x, n.y]);
      let moved = false;
      const move = (ev) => {
        const dx = (ev.clientX - sx) / this.zoom, dy = (ev.clientY - sy) / this.zoom;
        if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
        if (!moved) return;
        g.x = gx + dx; g.y = gy + dy;
        if (g.collapsed) { el.style.left = g.x + 'px'; el.style.top = g.y + 'px'; }
        for (const [n, x, y] of start) { n.x = x + dx; n.y = y + dy; const r = this.els.get(n.id); if (r) { r.el.style.left = n.x + 'px'; r.el.style.top = n.y + 'px'; } }
      };
      const up = () => { head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); if (!moved) onClick(); };
      head.addEventListener('pointermove', move);
      head.addEventListener('pointerup', up);
    });
    if (g.collapsed) el.addEventListener('pointerdown', (e) => { if (e.button === 0 && !head.contains(e.target)) { e.stopPropagation(); onClick(); } });
  }

  // open groups get a frame around their nodes
  layoutFrames() {
    for (const { el, g, frame } of this.groupEls.values()) {
      if (!frame) continue;
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const id of g.nodes) {
        const r = this.els.get(id), n = this.patch.nodes.get(id);
        if (!r || !n) continue;
        x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y);
        x1 = Math.max(x1, n.x + r.el.offsetWidth); y1 = Math.max(y1, n.y + r.el.offsetHeight);
      }
      el.style.left = x0 - 14 + 'px'; el.style.top = y0 - 34 + 'px';
      el.style.width = x1 - x0 + 28 + 'px'; el.style.height = y1 - y0 + 48 + 'px';
      g.x = x0; g.y = y0;
    }
  }

  async groupSelected() {
    const ids = [...this.multi].filter((id) => this.patch.nodes.has(id));
    if (!ids.length) return;
    // a node belongs to one group: take the chosen nodes out of their old groups first
    for (const g of this.patch.groups) g.nodes = g.nodes.filter((id) => !ids.includes(id));
    this.patch.groups = this.patch.groups.filter((g) => g.nodes.length);
    const name = await askText('Group name', 'Group ' + (this.patch.groups.length + 1));
    if (name === null) return;
    this.patch.groups.push({ id: 'g' + Date.now().toString(36), name: name || 'Group', nodes: ids, collapsed: true });
    this.multi.clear();
    this.build();
  }
  ungroup(g) { this.patch.groups = this.patch.groups.filter((x) => x !== g); this.build(); }

  contextAnchor(e) {
    const anchor = h('div', { style: `position:fixed;left:${e.clientX}px;top:${e.clientY}px;width:1px;height:1px` });
    document.body.append(anchor);
    setTimeout(() => anchor.remove(), 0);
    return anchor;
  }
  groupMenu(e, g) {
    openPopover(this.contextAnchor(e), (pop) => {
      pop.append(h('div', { style: 'font-weight:700' }, g.name || 'Group'),
        h('button', { onclick: () => { closePopover(); g.collapsed = !g.collapsed; this.build(); } }, g.collapsed ? 'Open group' : 'Fold group'),
        h('button', { onclick: async () => { closePopover(); const nm = await askText('Group name', g.name); if (nm) { g.name = nm; this.buildGroups(); } } }, 'Rename'),
        h('button', { onclick: () => { closePopover(); this.ungroup(g); } }, 'Ungroup (keep the nodes)'));
    });
  }
  nodeMenu(e, n) {
    if (!this.multi.has(n.id)) this.setMulti([n.id]);
    const ids = [...this.multi];
    const g = this.groupOf(n.id);
    openPopover(this.contextAnchor(e), (pop) => {
      pop.append(h('div', { style: 'font-weight:700' }, ids.length > 1 ? ids.length + ' nodes selected' : n.label));
      if (n.type !== 'output') {
        // assign the selected node(s) to one of the patch's 8 faders (+ bump)
        const fr = h('div', { class: 'ne-fgrid' });
        this.patch.faders.forEach((F, i) => fr.append(h('button', { class: 'small' + (n.fader === i ? ' on toggle' : ''), title: F.name, onclick: () => { closePopover(); this.assignFader(ids, i); } }, String(i + 1))));
        fr.append(h('button', { class: 'small', title: 'No fader', onclick: () => { closePopover(); this.assignFader(ids, null); } }, '—'));
        pop.append(h('div', { class: 'lbl' }, 'FADER / BUMP'), fr);
      }
      pop.append(h('button', { onclick: () => { closePopover(); this.groupSelected(); } }, ids.length > 1 ? `Group ${ids.length} nodes` : 'Make a group'));
      if (g) pop.append(h('button', { onclick: () => { closePopover(); g.nodes = g.nodes.filter((x) => !ids.includes(x)); this.patch.groups = this.patch.groups.filter((x) => x.nodes.length); this.build(); } }, `Remove from "${g.name}"`),
        h('button', { onclick: () => { closePopover(); this.ungroup(g); } }, `Ungroup "${g.name}"`));
      if (n.type !== 'output') pop.append(h('button', { onclick: () => { closePopover(); this.duplicate(n); } }, 'Duplicate'),
        h('button', { class: 'danger', onclick: () => { closePopover(); this.deleteSelected(); } }, ids.length > 1 ? `Delete ${ids.length} nodes` : 'Delete'));
      pop.append(h('div', { class: 'hint' }, 'Select several: Ctrl/Shift+click nodes, or Shift+drag a box around them.'));
    });
  }
  assignFader(ids, i) {
    for (const id of ids) { const n = this.patch.nodes.get(id); if (n && n.type !== 'output') n.fader = i; }
    this.build();
    this.app.mixMode = 'patch';
    this.app.renderMixer();
    this.app.renderInspector();
    if (i !== null) this.app.toast(`${ids.length > 1 ? ids.length + ' nodes' : 'Node'} → fader ${i + 1} "${this.patch.faders[i].name}" (bottom mixer: Patch faders)`);
  }
  setMulti(ids) {
    this.multi = new Set(ids);
    for (const [nid, r] of this.els) r.el.classList.toggle('multi', this.multi.has(nid) && this.multi.size > 1);
  }
  deleteSelected() {
    const ids = this.multi.size ? [...this.multi] : this.selected ? [this.selected] : [];
    for (const id of ids) this.patch.removeNode(id);
    this.multi.clear(); this.selected = null;
    this.build(); this.app.renderInspector();
  }

  createPatchClip(name) {
    const L = this.layer;
    if (!L) return;
    L.addClip({ type: 'patch', name: name === 'Empty' ? 'Patch' : name, patch: JSON.parse(JSON.stringify(PATCH_PRESETS[name])) });
    this.app.afterClipChange(L);
    this.sync(true);
  }

  loadPreset(name) {
    const L = this.layer;
    if (!L || !L.patch) return;
    L.setSource({ type: 'patch', name, patch: JSON.parse(JSON.stringify(PATCH_PRESETS[name])) });
    this.app.afterClipChange(L);
    this.sync(true);
  }

  // the gear of a node: which slices it is drawn in. On Output = the whole patch.
  gearEl(n) {
    if (n.def.kind !== 'image') return null;
    const own = n.type === 'output' ? this.layer : n;
    const b = h('button', { class: 'ne-gear' + (own.fit ? ' on' : ''), title: 'Slices: draw this node inside a slice, in several, or over a group of them' }, '⚙');
    b.addEventListener('pointerdown', (e) => e.stopPropagation()); b.addEventListener('dblclick', (e) => e.stopPropagation());
    b.onclick = (e) => { e.stopPropagation(); this.select(n.id); this.openGear(b, n, own); };
    return b;
  }
  openGear(b, n, own) {
    openPopover(b, (pop) => {
      pop.classList.add('ne-gearpop');
      const draw = () => { pop.replaceChildren(h('div', { style: 'font-weight:700' }, n.type === 'output' ? 'Output · the whole patch' : n.label + ' · slices'), ...this.fitBody(own, draw)); b.classList.toggle('on', !!own.fit); };
      draw();
    });
  }
  fitBody(own, re) {
    const twice = own !== this.layer && own.fit && this.layer.fit?.ids.length;
    return [...this.app.fitSection(own, re, own !== this.layer), twice ? h('div', { class: 'hint warn' }, 'The whole patch is already put into slices (gear on Output): that one counts, this one waits until it is set to "Whole layer".') : null].filter(Boolean);
  }

  // ------------------------------------------------------------ node DOM
  nodeEl(n) {
    const def = n.def;
    const ports = new Map();
    const bars = [];
    const outPort = def.type === 'output' ? null : h('span', { class: 'ne-port out ' + def.kind, title: def.kind === 'image' ? 'Image output: drag to an image input' : 'Value output: drag to any parameter' });
    const fb = n.fader !== null && this.patch.faders[n.fader] ? h('span', { class: 'ne-fbadge', title: 'Scaled by fader ' + (n.fader + 1) }, 'F' + (n.fader + 1) + ' ' + this.patch.faders[n.fader].name) : null;
    const head = h('div', { class: 'ne-head' }, h('span', { class: 'ne-title' }, def.label), fb, this.gearEl(n), outPort);
    const el = h('div', { class: `ne-node kind-${def.kind}${def.type === 'output' ? ' is-output' : ''}${this.selected === n.id ? ' sel' : ''}`, 'data-id': n.id, style: '--cc:' + catColor(def) });
    el.append(head);
    if (n.inputNames.length) {
      const box = h('div', { class: 'ne-inputs' });
      n.inputNames.forEach((name, i) => {
        const port = h('span', { class: 'ne-port in image', 'data-port': 'in' + i });
        ports.set('in' + i, port);
        const row = h('div', { class: 'ne-row' }, port, h('span', {}, name));
        if (def.type === 'output' && n.inputCount > 1) {
          // reorder the Output inputs: the wire (and the node's fader + bump number) moves with it
          const mv = (d, t) => { const b = h('button', { class: 'ne-mini ne-mv', title: t, disabled: i + d < 0 || i + d >= n.inputCount }, d < 0 ? '▲' : '▼');
            b.addEventListener('pointerdown', (e) => e.stopPropagation()); b.onclick = () => this.moveOutInput(n, i, d); return b; };
          row.append(h('span', { class: 'ne-mvs' }, mv(-1, 'Move up (swaps with the input above; faders + bumps follow)'), mv(1, 'Move down (swaps with the input below; faders + bumps follow)')));
        }
        box.append(row);
      });
      if (def.multi && def.multi.min < def.multi.max) {
        const add = h('button', { class: 'ne-mini', title: 'Add an input', disabled: n.inputCount >= def.multi.max }, '+ input');
        const rem = h('button', { class: 'ne-mini', title: 'Remove the last input', disabled: n.inputCount <= def.multi.min }, '−');
        add.addEventListener('pointerdown', (e) => e.stopPropagation());
        rem.addEventListener('pointerdown', (e) => e.stopPropagation());
        add.onclick = () => this.setInputs(n, n.inputCount + 1);
        rem.onclick = () => this.setInputs(n, n.inputCount - 1);
        box.append(h('div', { class: 'ne-row ne-multi' }, add, rem));
      }
      el.append(box);
    }
    let prev = null, val = null;
    if (def.kind === 'image') {
      const R = this.app.project.resolution, ph = Math.max(20, Math.min(340, Math.round(192 * R.h / R.w)));
      prev = h('canvas', { class: 'ne-prev', width: 192, height: ph, style: `aspect-ratio:192/${ph}` });
      el.append(prev);
    } else {
      val = { i: h('i'), t: h('span') };
      el.append(h('div', { class: 'ne-val' }, h('div', { class: 'bar' }, val.i), val.t));
    }
    const plist = def.params.filter((p) => !p.options && !p.look);
    if (plist.length) {
      const box = h('div', { class: 'ne-params' });
      for (const pd of plist) {
        const p = n.params[pd.key];
        const port = h('span', { class: 'ne-port in value', 'data-port': 'p:' + pd.key, title: 'Drop a value wire here (LFO, Audio, Wander…)' });
        ports.set('p:' + pd.key, port);
        const fill = h('i');
        bars.push([p, fill]);
        box.append(h('div', { class: 'ne-row' }, port, h('span', { class: 'pl' }, pd.label), h('span', { class: 'pbar' }, fill)));
      }
      el.append(box);
    }
    el.style.left = n.x + 'px';
    el.style.top = n.y + 'px';

    // select + drag by header
    el.addEventListener('pointerdown', (e) => {
      if (e.target.classList.contains('ne-port')) return;
      e.stopPropagation();
      if (e.button === 2) return;
      if (e.ctrlKey || e.metaKey || e.shiftKey) {
        const ids = new Set(this.multi.size ? this.multi : this.selected ? [this.selected] : []);
        if (ids.has(n.id)) ids.delete(n.id); else ids.add(n.id);
        this.setMulti([...ids]);
        this.select(n.id);
        return;
      }
      if (!this.multi.has(n.id)) this.setMulti([n.id]);
      this.select(n.id);
      if (!head.contains(e.target)) return;
      head.setPointerCapture(e.pointerId);
      // dragging one of several selected nodes moves them all
      const sx = e.clientX, sy = e.clientY;
      const start = [...this.multi].map((id) => this.patch.nodes.get(id)).filter(Boolean).map((m) => [m, m.x, m.y]);
      const move = (ev) => {
        const dx = (ev.clientX - sx) / this.zoom, dy = (ev.clientY - sy) / this.zoom;
        for (const [m, x, y] of start) { m.x = x + dx; m.y = y + dy; const r = this.els.get(m.id); if (r) { r.el.style.left = m.x + 'px'; r.el.style.top = m.y + 'px'; } }
      };
      const up = (ev) => {
        head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up);
        // one unwired node dropped onto a wire goes into it
        if (start.length === 1 && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 4) {
          const r = el.getBoundingClientRect();
          let re = this.spliceAt(n, r.left + r.width / 2, r.top + r.height / 2) || this.spliceAt(n, ev.clientX, ev.clientY);
          if (this.adoptIntoGroup(n, ev.clientX, ev.clientY)) re = true;
          if (re) this.build();
        }
      };
      head.addEventListener('pointermove', move);
      head.addEventListener('pointerup', up);
    });
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); this.nodeMenu(e, n); });
    if (outPort) outPort.addEventListener('pointerdown', (e) => { e.stopPropagation(); this.startLink(n.id, def.kind, e); });
    for (const [port, pel] of ports) {
      pel.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        const l = this.patch.linkTo(n.id, port);
        if (l) { this.patch.disconnect(n.id, port); this.builtVersion = this.patch.version; this.startLink(l.from, this.patch.nodes.get(l.from).def.kind, e); this.app.renderInspector(); }
      });
    }
    return { el, ports, out: outPort, bars, val, prev };
  }

  moveOutInput(n, i, d) {
    const j = i + d;
    if (j < 0 || j >= n.inputCount) return;
    const pa = 'in' + i, pb = 'in' + j;
    const moved = [];
    for (const l of this.patch.links) {
      if (l.to !== n.id) continue;
      if (l.port === pa) { l.port = pb; moved.push([l.from, j]); } else if (l.port === pb) { l.port = pa; moved.push([l.from, i]); }
    }
    // a node wired straight into Output input k sits on fader k (+ bump k)
    for (const [id, k] of moved) { const src = this.patch.nodes.get(id); if (src && src.type !== 'output' && this.patch.faders[k]) src.fader = k; }
    this.patch.changed();
    this.build();
    this.app.mixMode = 'patch';
    this.app.renderMixer();
    this.app.renderInspector();
  }
  setInputs(n, count) {
    this.patch.setInputCount(n.id, count);
    this.build();
    this.app.renderInspector();
  }

  select(id) {
    if (this.selected === id) return;
    this.selected = id;
    for (const [nid, r] of this.els) r.el.classList.toggle('sel', nid === id);
    this.app.renderInspector();
  }

  // ------------------------------------------------------------ wiring
  startLink(fromId, kind, e, restore = null) {
    this.dragLink = { from: fromId, kind, x: e.clientX, y: e.clientY, restore };
    this.view.classList.add('linking', 'linking-' + kind);
    const move = (ev) => { this.dragLink.x = ev.clientX; this.dragLink.y = ev.clientY; };
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      this.view.classList.remove('linking', 'linking-image', 'linking-value');
      const target = document.elementFromPoint(ev.clientX, ev.clientY);
      const port = target && target.closest && target.closest('.ne-port.in');
      const dl = this.dragLink;
      this.dragLink = null;
      // a picked-up wire dropped nowhere (or just clicked) goes back where it was
      if (!port) { if (dl.restore) { dl.restore(); this.builtVersion = this.patch.version; } return; }
      const nodeId = port.closest('.ne-node').dataset.id;
      const err = this.patch.connect(dl.from, nodeId, port.dataset.port);
      if (err) { this.app.toast(err); if (dl.restore) dl.restore(); }
      else {
        // wired into Output input k → the node gets patch fader k (+ its bump button) automatically
        const to = this.patch.nodes.get(nodeId), from = this.patch.nodes.get(dl.from);
        const m = /^in(\d+)$/.exec(port.dataset.port);
        if (to && to.type === 'output' && from && m && this.patch.faders[+m[1]] && from.fader !== +m[1]) { this.assignFader([from.id], +m[1]); return; }
      }
      this.builtVersion = this.patch.version;
      this.app.renderInspector();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  portPos(el) {
    const r = el.getBoundingClientRect(), v = this.view.getBoundingClientRect();
    return [r.left + r.width / 2 - v.left, r.top + r.height / 2 - v.top];
  }

  // only re-layout wires when something that moves them changed (getBoundingClientRect per port is expensive)
  wiresKey() {
    const P = this.patch;
    let k = `${this.pan.x},${this.pan.y},${this.zoom},${this.view.clientWidth},${this.view.clientHeight},${P ? P.version + ':' + P.links.length : ''}`;
    if (P) for (const n of P.nodes.values()) k += `|${n.x},${n.y}`;
    if (P) for (const g of P.groups) k += `|g${g.collapsed ? 1 : 0},${g.x},${g.y},${g.nodes.length}`;
    if (this.dragLink) k += `|d${this.dragLink.x},${this.dragLink.y}`;
    return k;
  }

  drawWires() {
    const key = this.wiresKey();
    if (key === this._wiresKey) return;
    this._wiresKey = key;
    const svg = this.svg;
    const v = this.view.getBoundingClientRect();
    svg.setAttribute('width', v.width);
    svg.setAttribute('height', v.height);
    const patch = this.patch;
    let html = '';
    const curve = (a, b) => {
      const dx = Math.max(40, Math.abs(b[0] - a[0]) * 0.5);
      return `M${a[0]},${a[1]} C${a[0] + dx},${a[1]} ${b[0] - dx},${b[1]} ${b[0]},${b[1]}`;
    };
    if (patch) {
      this.layoutFrames();
      // wires into / out of a folded group start or end at the group box
      const boxPos = (g, right) => { const r = this.groupEls.get(g.id).el.getBoundingClientRect(); return [right ? r.right - v.left : r.left - v.left, r.top + 14 - v.top]; };
      patch.links.forEach((l, i) => {
        const A = this.els.get(l.from), B = this.els.get(l.to);
        if (!A || !A.out || !B) return;
        const gA = this.hiddenGroupOf(l.from), gB = this.hiddenGroupOf(l.to);
        if (gA && gA === gB) return;
        const pin = B.ports.get(l.port);
        if (!pin) return;
        const d = curve(gA ? boxPos(gA, true) : this.portPos(A.out), gB ? boxPos(gB, false) : this.portPos(pin));
        const kind = l.port.startsWith('p:') ? 'value' : 'image';
        html += `<path class="hit" data-i="${i}" d="${d}"/><path class="wire ${kind}" d="${d}"/>`;
      });
      if (this.dragLink) {
        const A = this.els.get(this.dragLink.from);
        if (A && A.out) html += `<path class="wire ${this.dragLink.kind} temp" d="${curve(this.portPos(A.out), [this.dragLink.x - v.left, this.dragLink.y - v.top])}"/>`;
      }
    }
    svg.innerHTML = html;
  }

  // ------------------------------------------------------------ per frame
  update() {
    if (!this.visible) return;
    if (this.patch !== (this.app.layer && this.app.layer.patch) || this.layer !== this.app.layer) this.sync(true);
    else if (this.patch && this.patch.version !== this.builtVersion) this.build();
    if (!this.patch) return;
    this.drawWires();
    // value readouts at ~30 fps are enough and save a lot of style recalculation
    this._uf = (this._uf || 0) + 1;
    if (this._uf % 2) return;
    for (const [id, r] of this.els) {
      const n = this.patch.nodes.get(id);
      if (!n) continue;
      if (r.val) {
        const x = Math.max(0, Math.min(1, n.out));
        r.val.i.style.width = (x * 100).toFixed(1) + '%';
        const t = n.out.toFixed(2);
        if (r.val.t.textContent !== t) r.val.t.textContent = t;
      }
      for (const [p, fill] of r.bars) {
        const linked = this.patch.linkTo(id, 'p:' + p.key);
        const modded = linked || p.mod.src !== 'none';
        const v = modded ? p.current : p.value;
        fill.style.width = (((v - p.min) / (p.max - p.min || 1)) * 100).toFixed(1) + '%';
        fill.classList.toggle('live', !!modded);
      }
      const err = this.layer.nodeErrors && this.layer.nodeErrors[id];
      r.el.classList.toggle('err', !!err);
      if (err) r.el.title = err;
    }
  }

  // ------------------------------------------------------------ view (pan / zoom / menus)
  applyTransform() {
    this.canvas.style.transform = `translate(${this.pan.x}px, ${this.pan.y}px) scale(${this.zoom})`;
  }

  toCanvas(clientX, clientY) {
    const v = this.view.getBoundingClientRect();
    return [(clientX - v.left - this.pan.x) / this.zoom, (clientY - v.top - this.pan.y) / this.zoom];
  }

  bindView() {
    const view = this.view;
    view.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.ne-node') || e.target.closest('.ne-empty')) return;
      if (e.target.classList.contains('hit')) {
        if (e.button === 2) return;   // right-click on a wire: its menu (delete / go to / insert a node)
        // click a wire: its end comes off the input and sticks to the mouse; drop it on another input
        // (dropped anywhere else it goes back). Deleting is in the right-click menu.
        const l = this.patch.links[+e.target.dataset.i];
        if (!l) return;
        e.preventDefault();
        const { from, to, port } = l;
        this.patch.disconnect(to, port);
        this.builtVersion = this.patch.version;
        this.startLink(from, port.startsWith('p:') ? 'value' : 'image', e, () => this.patch.connect(from, to, port));
        return;
      }
      if (e.button === 2) return;
      closePopover();
      view.setPointerCapture(e.pointerId);
      if (e.shiftKey || e.ctrlKey) {
        // box select
        const vr = view.getBoundingClientRect();
        const box = h('div', { class: 'ne-marquee' });
        view.append(box);
        const sx = e.clientX, sy = e.clientY;
        const add = e.ctrlKey ? new Set(this.multi) : new Set();
        const move = (ev) => {
          const x0 = Math.min(sx, ev.clientX), y0 = Math.min(sy, ev.clientY), x1 = Math.max(sx, ev.clientX), y1 = Math.max(sy, ev.clientY);
          Object.assign(box.style, { left: x0 - vr.left + 'px', top: y0 - vr.top + 'px', width: x1 - x0 + 'px', height: y1 - y0 + 'px' });
          const ids = new Set(add);
          for (const [id, r] of this.els) {
            if (r.el.style.display === 'none') continue;
            const b = r.el.getBoundingClientRect();
            if (b.right > x0 && b.left < x1 && b.bottom > y0 && b.top < y1) ids.add(id);
          }
          this.setMulti([...ids]);
        };
        const up = () => { box.remove(); view.removeEventListener('pointermove', move); view.removeEventListener('pointerup', up); if (this.multi.size > 1) this.app.toast(this.multi.size + ' nodes selected · right-click one of them → Group'); };
        view.addEventListener('pointermove', move);
        view.addEventListener('pointerup', up);
        return;
      }
      this.setMulti([]);
      this.select(null);
      const sx = e.clientX, sy = e.clientY, ox = this.pan.x, oy = this.pan.y;
      const move = (ev) => { this.pan.x = ox + ev.clientX - sx; this.pan.y = oy + ev.clientY - sy; this.applyTransform(); };
      const up = () => { view.removeEventListener('pointermove', move); view.removeEventListener('pointerup', up); };
      view.addEventListener('pointermove', move);
      view.addEventListener('pointerup', up);
    });
    view.addEventListener('wheel', (e) => {
      e.preventDefault();
      const v = view.getBoundingClientRect();
      const cx = e.clientX - v.left, cy = e.clientY - v.top;
      const nz = Math.min(2.5, Math.max(0.25, this.zoom * Math.exp(-e.deltaY * 0.0015)));
      this.pan.x = cx - ((cx - this.pan.x) * nz) / this.zoom;
      this.pan.y = cy - ((cy - this.pan.y) * nz) / this.zoom;
      this.zoom = nz;
      this.applyTransform();
    }, { passive: false });
    const menuAt = (e) => {
      if (e.target.closest('.ne-node') || e.target.closest('.ne-group') || e.target.closest('.ne-fhead') || !this.patch) return;
      e.preventDefault();
      const wl = e.type === 'contextmenu' && e.target.classList.contains('hit') && this.patch.links[+e.target.dataset.i];
      if (wl) { this.wireMenu(wl, e); return; }
      const anchor = h('div', { style: `position:fixed;left:${e.clientX}px;top:${e.clientY}px;width:1px;height:1px` });
      document.body.append(anchor);
      this.addMenu(anchor, this.toCanvas(e.clientX, e.clientY), [e.clientX, e.clientY]);
      setTimeout(() => anchor.remove(), 0);
    };
    view.addEventListener('contextmenu', menuAt);
    view.addEventListener('dblclick', menuAt);
  }

  // right-click on a wire: delete it, jump to either end, or put a node into it
  wireMenu(l, e) {
    const A = this.patch.nodes.get(l.from), B = this.patch.nodes.get(l.to);
    const anchor = h('div', { style: `position:fixed;left:${e.clientX}px;top:${e.clientY}px;width:1px;height:1px` });
    document.body.append(anchor);
    const cx = e.clientX, cy = e.clientY;
    openPopover(anchor, (pop) => {
      pop.classList.add('ne-wmenu');
      const item = (label, fn, cls = '') => h('button', { class: 'ne-witem ' + cls, onclick: () => { closePopover(); fn(); } }, label);
      pop.append(
        h('div', { class: 'dim' }, `${A?.label || '?'} → ${B?.label || '?'}`),
        item('Delete wire', () => { this.patch.disconnect(l.to, l.port); this.builtVersion = this.patch.version; this.app.renderInspector(); }, 'danger'),
        h('div', { class: 'dim', style: 'margin-top:4px' }, 'Go to'),
        item('⟵ ' + (A?.label || '?') + ' (where it starts)', () => this.goTo(l.from)),
        item('⟶ ' + (B?.label || '?') + ' (where it goes)', () => this.goTo(l.to)),
        item('+ Insert a node into this wire…', () => { const an = h('div', { style: `position:fixed;left:${cx}px;top:${cy}px;width:1px;height:1px` }); document.body.append(an); this.addMenu(an, this.toCanvas(cx, cy), [cx, cy]); setTimeout(() => an.remove(), 0); }),
      );
    });
    setTimeout(() => anchor.remove(), 0);
  }

  // centre the view on a node and select it
  goTo(id) {
    const n = this.patch?.nodes.get(id), r = this.els.get(id);
    if (!n || !r) return;
    const v = this.view.getBoundingClientRect();
    this.pan.x = v.width / 2 - (n.x + r.el.offsetWidth / 2) * this.zoom;
    this.pan.y = v.height / 2 - (n.y + Math.min(r.el.offsetHeight, 300) / 2) * this.zoom;
    this.applyTransform();
    this.setMulti([id]); this.select(id);
    r.el.classList.remove('flash'); void r.el.offsetWidth; r.el.classList.add('flash');
  }

  addMenu(anchor, pos, client) {
    if (!this.patch) { this.app.toast('Create a node patch first'); return; }
    const at = pos || this.toCanvas(this.view.getBoundingClientRect().left + 200, this.view.getBoundingClientRect().top + 120);
    openPopover(anchor, (pop) => {
      pop.classList.add('wide');
      const search = h('input', { type: 'text', placeholder: 'Search nodes…' });
      const list = h('div', { class: 'ne-menu' });
      // empty search: categories first; click one to see its nodes. Typing searches everything.
      let cat = null;
      const CAT_NAMES = { Generate: 'Generate (shapes, noise…)', Generators: 'Generators (scenes, particles…)', Transform: 'Transform', Color: 'Color', Combine: 'Combine / mix', Filter: 'Effects / filters', Animate: 'Animate (LFO, audio, random…)', Input: 'Input (camera / capture)' };
      const item = (d, showCat) => {
        const b = h('button', { class: 'ne-item ' + d.kind, title: d.help || '', style: '--cc:' + catColor(d), onclick: () => {
          this.hidePreview();
          closePopover();
          const n = this.patch.addNode(d.type, at[0], at[1]);
          this.build();
          // added on top of a wire: it goes into that wire
          let re = client && this.spliceAt(n, client[0], client[1]);
          if (client && this.adoptIntoGroup(n, client[0], client[1])) re = true;
          if (re) this.build();
          this.setMulti([n.id]);
          this.select(n.id);
        } }, d.label, showCat ? h('span', { class: 'ne-icat' }, d.cat) : null);
        // sources (generators, shapes, noise…): the mouse on one shows a ready picture at once, the live one takes over when it runs
        if (d.kind === 'image' && !(d.inputs || []).length && d.cat !== 'Input' && d.type !== 'output') {
          b.addEventListener('mouseenter', () => { clearTimeout(this._pvTimer); this._pvTimer = setTimeout(() => this.showPreview(d, b), 60); });
          b.addEventListener('mouseleave', () => { clearTimeout(this._pvTimer); this.hidePreview(); });
        }
        return b;
      };
      const render = () => {
        list.innerHTML = '';
        const q = search.value.trim().toLowerCase();
        if (q) {
          const defs = Object.values(NODE_DEFS).filter((d) => d.cat && (d.label.toLowerCase().includes(q) || d.type.toLowerCase().includes(q) || d.cat.toLowerCase().includes(q)));
          defs.sort((a, b) => (a.label.toLowerCase().startsWith(q) ? 0 : 1) - (b.label.toLowerCase().startsWith(q) ? 0 : 1) || a.label.localeCompare(b.label));
          for (const d of defs) list.append(item(d, true));
          if (!defs.length) list.append(h('div', { class: 'hint' }, 'Nothing matches "' + q + '"'));
          return;
        }
        if (!cat) {
          for (const c of NODE_CATEGORIES) {
            const count = Object.values(NODE_DEFS).filter((d) => d.cat === c).length;
            list.append(h('button', { class: 'ne-catbtn', style: '--cc:' + (CAT_COLORS[c] || '#9a9a9a'), onclick: () => { cat = c; render(); search.focus(); } }, h('span', {}, h('i', { class: 'ne-dot' }), CAT_NAMES[c] || c), h('span', { class: 'dim' }, count + ' ›')));
          }
          return;
        }
        list.append(h('button', { class: 'ne-back', onclick: () => { cat = null; render(); search.focus(); } }, '‹ ' + (CAT_NAMES[cat] || cat)));
        for (const d of Object.values(NODE_DEFS).filter((x) => x.cat === cat).sort((a, b) => a.label.localeCompare(b.label))) list.append(item(d, false));
      };
      search.addEventListener('input', render);
      search.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') list.querySelector('.ne-item')?.click();
        if (e.key === 'Backspace' && !search.value && cat) { cat = null; render(); }
        if (e.key === 'Escape') closePopover();
      });
      render();
      pop.append(search, list);
      setTimeout(() => search.focus(), 0);
    });
  }

  // ------------------------------------------------------------ live preview of a node type (menu hover)
  showPreview(d, btn) {
    this.hidePreview();
    if (!this.patch || !this.layer || !this.layer.patchPreviews) return;
    const cv = h('canvas', { width: 320, height: 180 }), still = h('img', { src: 'assets/nodepv/' + d.type.replace(':', '-') + '.webp', onerror: () => still.remove() });
    const r = btn.getBoundingClientRect();
    const box = h('div', { class: 'ne-hoverpv' }, cv, still, h('div', { class: 'ne-hoverpv-l' }, d.label));
    document.body.append(box);
    const bw = 332, left = r.right + 8 + bw > innerWidth ? r.left - bw - 8 : r.right + 8;
    box.style.left = Math.max(4, left) + 'px';
    box.style.top = Math.max(4, Math.min(innerHeight - 220, r.top - 60)) + 'px';
    // a node outside the patch's wiring (no version bump, so the editor does not rebuild): the renderer draws it like the others,
    // only smaller (_pv), and fills its thumbnail; it goes away with the popup. Passing over the list does not start it.
    const pv = this._pv = { node: null, box, btn }, patch = this.patch, layer = this.layer;
    pv.start = setTimeout(() => {
      if (this._pv !== pv || !layer.patchPreviews) return;
      const node = pv.node = new PatchNode(d, { id: '__pv' + Date.now().toString(36), x: -99999, y: -99999 }); node._pv = true;
      patch.nodes.set(node.id, node); patch._order = null;
      layer.patchPreviews = new Map([[node.id, cv], ...layer.patchPreviews]);
    }, 160);
    // the still picture stays until the live one shows something (its shaders may still be compiling)
    const g = h('canvas', { width: 16, height: 9 }).getContext('2d', { willReadFrequently: true }); let lit = 0;
    const watch = () => {
      if (this._pv !== pv) return;
      if (!btn.isConnected) { this.hidePreview(); return; }
      if (still.isConnected && pv.node) { g.clearRect(0, 0, 16, 9); g.drawImage(cv, 0, 0, 16, 9); const q = g.getImageData(0, 0, 16, 9).data; let mx = 0; for (let i = 0; i < q.length; i += 4) mx = Math.max(mx, q[i], q[i + 1], q[i + 2]); lit = mx > 40 ? lit + 1 : 0; if (lit > 3) still.remove(); }
      this._pvWatch = setTimeout(watch, 200);
    };
    watch();
  }
  hidePreview() {
    clearTimeout(this._pvTimer); clearTimeout(this._pvWatch);
    const p = this._pv; this._pv = null;
    if (!p) return;
    clearTimeout(p.start); p.box.remove();
    if (!p.node) return;
    if (this.patch && this.patch.nodes.get(p.node.id) === p.node) { this.patch.nodes.delete(p.node.id); this.patch._order = null; p.node.dispose(); }
    this.layer?.patchPreviews?.delete(p.node.id);
  }

  // a node placed inside an open group's frame (or into a wire between two of its nodes) joins that group
  adoptIntoGroup(n, cx, cy) {
    if (!this.patch || n.type === 'output') return false;
    const cur = this.groupOf(n.id);
    let target = null;
    for (const g of this.patch.groups) {
      if (g.collapsed) continue;
      const r = this.groupEls.get(g.id)?.el.getBoundingClientRect();
      if (r && cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) { target = g; break; }
    }
    if (!target) {
      const ins = this.patch.links.filter((l) => l.to === n.id && !l.port.startsWith('p:')).map((l) => this.groupOf(l.from));
      const outs = this.patch.links.filter((l) => l.from === n.id).map((l) => this.groupOf(l.to));
      const g = ins[0];
      if (g && outs.length && outs.every((x) => x === g)) target = g;
    }
    if (!target || target === cur) return false;
    if (cur) { cur.nodes = cur.nodes.filter((x) => x !== n.id); this.patch.groups = this.patch.groups.filter((x) => x.nodes.length); }
    target.nodes.push(n.id);
    return true;
  }

  // ------------------------------------------------------------ drop a node onto a wire: it goes in between
  // (the wire's source feeds the node's first input, the node feeds where the wire went)
  spliceAt(n, cx, cy) {
    if (!this.patch || n.def.kind !== 'image' || !(n.inputNames || []).length) return false;
    if (this.patch.links.some((l) => l.from === n.id || l.to === n.id)) return false;
    const v = this.view.getBoundingClientRect(), x = cx - v.left, y = cy - v.top;
    let best = null, bd = 14;
    for (const pe of this.svg.querySelectorAll('path.hit')) {
      const l = this.patch.links[+pe.dataset.i];
      if (!l || l.port.startsWith('p:')) continue;
      const L = pe.getTotalLength();
      for (let s = 0; s <= L; s += 6) { const p = pe.getPointAtLength(s); const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = l; } }
    }
    if (!best) return false;
    const { from, to, port } = best;
    if (this.patch.connect(from, n.id, 'in0')) return false;
    const err = this.patch.connect(n.id, to, port);
    if (err) { this.patch.disconnect(n.id, 'in0'); this.patch.connect(from, to, port); return false; }
    this.app.toast?.(`${n.def.label} inserted into the wire`);
    return true;
  }

  onKey(e) {
    if (!this.visible || !this.patch) return;
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
    const n = this.selected && this.patch.nodes.get(this.selected);
    if ((e.key === 'Delete' || e.key === 'Backspace') && (this.multi.size > 1 || (n && n.type !== 'output'))) {
      e.preventDefault();
      this.deleteSelected();
    } else if ((e.ctrlKey || e.metaKey) && (e.key === 'g' || e.key === 'G') && this.multi.size) {
      e.preventDefault();
      this.groupSelected();
    } else if ((e.ctrlKey || e.metaKey) && (e.key === 'd' || e.key === 'D') && n && n.type !== 'output') {
      e.preventDefault();
      this.duplicate(n);
    }
  }

  duplicate(n) {
    const j = n.toJSON();
    const c = this.patch.addNode(n.type, n.x + 30, n.y + 30, { params: j.params, colors: j.colors, fit: j.fit });
    this.build();
    this.select(c.id);
  }

  // ------------------------------------------------------------ inspector
  renderInspector(box) {
    const sec = (title, ...body) => h('div', { class: 'sec' }, h('div', { class: 'sec-head' }, ...[].concat(title)), h('div', { class: 'sec-body' }, ...body));
    const patch = this.patch;
    if (!patch) {
      box.append(sec('NODES', h('div', { class: 'hint' }, 'Select a layer and start a node patch in the editor.')));
      return;
    }
    const n = this.selected && patch.nodes.get(this.selected);
    if (!n) {
      box.append(sec(['PATCH', h('span', { class: 'dim' }, '· ' + (this.layer.clip.name || 'Patch'))],
        field('Name', h('input', { type: 'text', value: this.layer.clip.name || 'Patch', onchange: (e) => { this.layer.clip.name = e.target.value; this.app.renderLayers(); } })),
        field('Load preset', h('select', { onchange: async (e) => { const v = e.target.value; e.target.value = ''; if (v && (await askConfirm('Replace this patch with the preset?', 'The nodes of this patch are replaced.', [{ label: 'Cancel', value: false }, { label: 'Replace', value: true, kind: 'danger' }]))) this.loadPreset(v); } },
          h('option', { value: '' }, 'Choose…'), ...Object.keys(PATCH_PRESETS).map((k) => h('option', { value: k }, k)))),
        paramControl(this.layer.sourceParams._speed, this.app),
        h('div', { class: 'hint' }, [
          'How it works:',
          '• White wires carry images: generators → transforms → color → Output.',
          '• Blue wires carry values: LFO, Wander, Random, Audio, Envelope drive any parameter (its little bar turns blue).',
          '• Automation speed: wire a value into an LFO\'s Speed, or change Speed here.',
          '• Right-click / double-click empty space to add nodes (hold the mouse on a generator to preview it). Right-click a wire (or drop a node on it) to put a node into it. Click a wire to pick up its end and drop it on another input; right-click a wire to delete it or go to either end. Del deletes, Ctrl+D duplicates.',
          '• Groups: Shift+drag a box (or Ctrl+click) to select several nodes, right-click → Group (Ctrl+G). Click a group to open / fold it.',
        ].join('\n')),
      ));
      box.lastChild.querySelector('.hint').style.whiteSpace = 'pre-line';
      return;
    }
    const def = n.def;
    const body = [];
    if (def.help) body.push(h('div', { class: 'hint' }, def.help));
    if (def.multi && def.multi.min < def.multi.max) {
      body.push(field('Inputs', h('div', { class: 'group' },
        h('button', { class: 'small', disabled: n.inputCount <= def.multi.min, onclick: () => this.setInputs(n, n.inputCount - 1) }, '−'),
        h('span', {}, String(n.inputCount)),
        h('button', { class: 'small', disabled: n.inputCount >= def.multi.max, onclick: () => this.setInputs(n, n.inputCount + 1) }, '+'))));
    }
    if (def.type !== 'output') {
      body.push(field('Fader / bump', h('select', { onchange: (e) => this.assignFader([n.id], e.target.value === '' ? null : +e.target.value) },
        h('option', { value: '' }, '— none —'), ...patch.faders.map((F, i) => h('option', { value: String(i), selected: n.fader === i }, `${i + 1} · ${F.name}`)))));
    }
    if (def.kind === 'image' && def.type !== 'output') body.push(soundBandUI(n, this.app, () => this.app.renderer.layerStateFor(this.layer)?.nodes?.get(n.id)));
    for (const [k, label] of def.colors) {
      body.push(field(label, h('input', { type: 'color', value: n.colors[k], oninput: (e) => { n.colors[k] = e.target.value; } })));
    }
    let secBody = null, secName = null;
    const closed = this.app._secClosed || (this.app._secClosed = new Set()), seen = this.app._secSeen || (this.app._secSeen = new Set());
    for (const pd of def.params) {
      const p = n.params[pd.key];
      if (!shownParam(p, n.params)) continue;
      if (p.sec && p.sec !== secName) {   // sections (the Look block starts folded)
        secName = p.sec;
        const id = (p.look ? '' : def.type) + ':' + p.sec;
        if (p.secFold && !seen.has(id)) { seen.add(id); closed.add(id); }
        const open = !closed.has(id), sb = h('div', { class: 'psec-body' + (open ? '' : ' hidden') });
        const head = h('div', { class: 'psec-head' }, (open ? '▾ ' : '▸ ') + p.sec);
        head.onclick = () => { const o = closed.has(id); if (o) closed.delete(id); else closed.add(id); sb.classList.toggle('hidden', !o); head.textContent = (o ? '▾ ' : '▸ ') + p.sec; };
        body.push(head, sb); secBody = sb;
      }
      const tgt = secBody ? { push: (...x) => secBody.append(...x) } : body;
      const l = patch.linkTo(n.id, 'p:' + pd.key);
      tgt.push(paramControl(p, this.app, pd.key === 'model' ? { onchange: () => this.app.renderInspector() } : undefined));
      if (l) {
        const src = patch.nodes.get(l.from);
        tgt.push(h('div', { class: 'linked' }, '⟵ driven by ' + (src ? src.label : '?'),
          h('button', { class: 'small', onclick: () => { patch.disconnect(n.id, 'p:' + pd.key); this.app.renderInspector(); } }, 'unlink')));
      }
    }
    if (def.type === 'output') body.push(h('div', { class: 'hint' }, 'Whatever is wired into Output becomes this layer\'s image (several inputs are layered, the first one at the bottom). Layer effects, blend mode and mapping apply after it.'));
    if (def.type !== 'output') {
      body.push(h('div', { class: 'group' },
        h('button', { onclick: () => this.duplicate(n) }, 'Duplicate'),
        h('button', { class: 'danger', onclick: () => { patch.removeNode(n.id); this.selected = null; this.build(); this.app.renderInspector(); } }, 'Delete')));
    }
    const pb = def.params.length ? this.app.paramPresetButton('node:' + n.type, def.label, n.params, () => this.app.renderInspector()) : null;
    box.append(sec(['NODE', h('span', { class: 'dim', style: 'flex:1' }, '· ' + def.label), pb], ...body));
    if (def.kind === 'image') { const own = def.type === 'output' ? this.layer : n; box.append(sec('SLICES', ...this.fitBody(own, () => { this.els.get(n.id)?.el.querySelector('.ne-gear')?.classList.toggle('on', !!own.fit); this.app.renderInspector(); }))); }
  }
}
