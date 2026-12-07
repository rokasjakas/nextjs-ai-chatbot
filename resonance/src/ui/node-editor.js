// Node editor (TouchDesigner / Notch style) for the selected layer's node patch.
import { NODE_DEFS, NODE_CATEGORIES, PATCH_PRESETS } from '../engine/nodes.js';
import { h, field, paramControl, openPopover, closePopover } from './widgets.js';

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
    this.applyTransform();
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

  // ------------------------------------------------------------ node DOM
  nodeEl(n) {
    const def = n.def;
    const ports = new Map();
    const bars = [];
    const outPort = def.type === 'output' ? null : h('span', { class: 'ne-port out ' + def.kind, title: def.kind === 'image' ? 'Image output: drag to an image input' : 'Value output: drag to any parameter' });
    const head = h('div', { class: 'ne-head' }, h('span', { class: 'ne-title' }, def.label), outPort);
    const el = h('div', { class: `ne-node kind-${def.kind}${def.type === 'output' ? ' is-output' : ''}${this.selected === n.id ? ' sel' : ''}`, 'data-id': n.id });
    el.append(head);
    if (n.inputNames.length) {
      const box = h('div', { class: 'ne-inputs' });
      n.inputNames.forEach((name, i) => {
        const port = h('span', { class: 'ne-port in image', 'data-port': 'in' + i });
        ports.set('in' + i, port);
        box.append(h('div', { class: 'ne-row' }, port, h('span', {}, name)));
      });
      if (def.multi) {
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
      prev = h('canvas', { class: 'ne-prev', width: 192, height: 108 });
      el.append(prev);
    } else {
      val = { i: h('i'), t: h('span') };
      el.append(h('div', { class: 'ne-val' }, h('div', { class: 'bar' }, val.i), val.t));
    }
    const plist = def.params.filter((p) => !p.options);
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
      this.select(n.id);
      if (!head.contains(e.target)) return;
      head.setPointerCapture(e.pointerId);
      const sx = e.clientX, sy = e.clientY, ox = n.x, oy = n.y;
      const move = (ev) => { n.x = ox + (ev.clientX - sx) / this.zoom; n.y = oy + (ev.clientY - sy) / this.zoom; el.style.left = n.x + 'px'; el.style.top = n.y + 'px'; };
      const up = () => { head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); };
      head.addEventListener('pointermove', move);
      head.addEventListener('pointerup', up);
    });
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
  startLink(fromId, kind, e) {
    this.dragLink = { from: fromId, kind, x: e.clientX, y: e.clientY };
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
      if (!port) return;
      const nodeId = port.closest('.ne-node').dataset.id;
      const err = this.patch.connect(dl.from, nodeId, port.dataset.port);
      if (err) this.app.toast(err);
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
      patch.links.forEach((l, i) => {
        const A = this.els.get(l.from), B = this.els.get(l.to);
        if (!A || !A.out || !B) return;
        const pin = B.ports.get(l.port);
        if (!pin) return;
        const d = curve(this.portPos(A.out), this.portPos(pin));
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
        const l = this.patch.links[+e.target.dataset.i];
        if (l) { this.patch.disconnect(l.to, l.port); this.builtVersion = this.patch.version; this.app.renderInspector(); }
        return;
      }
      if (e.button === 2) return;
      this.select(null);
      closePopover();
      view.setPointerCapture(e.pointerId);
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
      if (e.target.closest('.ne-node') || !this.patch) return;
      e.preventDefault();
      const anchor = h('div', { style: `position:fixed;left:${e.clientX}px;top:${e.clientY}px;width:1px;height:1px` });
      document.body.append(anchor);
      this.addMenu(anchor, this.toCanvas(e.clientX, e.clientY));
      setTimeout(() => anchor.remove(), 0);
    };
    view.addEventListener('contextmenu', menuAt);
    view.addEventListener('dblclick', menuAt);
  }

  addMenu(anchor, pos) {
    if (!this.patch) { this.app.toast('Create a node patch first'); return; }
    const at = pos || this.toCanvas(this.view.getBoundingClientRect().left + 200, this.view.getBoundingClientRect().top + 120);
    openPopover(anchor, (pop) => {
      pop.classList.add('wide');
      const search = h('input', { type: 'text', placeholder: 'Search nodes…' });
      const list = h('div', { class: 'ne-menu' });
      const render = () => {
        list.innerHTML = '';
        const q = search.value.trim().toLowerCase();
        for (const cat of NODE_CATEGORIES) {
          const defs = Object.values(NODE_DEFS).filter((d) => d.cat === cat && (!q || d.label.toLowerCase().includes(q) || cat.toLowerCase().includes(q)));
          if (!defs.length) continue;
          list.append(h('div', { class: 'ne-cat' }, cat === 'Animate' ? 'Animate (automation)' : cat));
          for (const d of defs) {
            list.append(h('button', { class: 'ne-item ' + d.kind, title: d.help || '', onclick: () => {
              closePopover();
              const n = this.patch.addNode(d.type, at[0], at[1]);
              this.build();
              this.select(n.id);
            } }, d.label));
          }
        }
      };
      search.addEventListener('input', render);
      search.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') list.querySelector('.ne-item')?.click();
        if (e.key === 'Escape') closePopover();
      });
      render();
      pop.append(search, list);
      setTimeout(() => search.focus(), 0);
    });
  }

  onKey(e) {
    if (!this.visible || !this.patch) return;
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
    const n = this.selected && this.patch.nodes.get(this.selected);
    if ((e.key === 'Delete' || e.key === 'Backspace') && n && n.type !== 'output') {
      e.preventDefault();
      this.patch.removeNode(n.id);
      this.selected = null;
      this.build();
      this.app.renderInspector();
    } else if ((e.ctrlKey || e.metaKey) && (e.key === 'd' || e.key === 'D') && n && n.type !== 'output') {
      e.preventDefault();
      this.duplicate(n);
    }
  }

  duplicate(n) {
    const j = n.toJSON();
    const c = this.patch.addNode(n.type, n.x + 30, n.y + 30, { params: j.params, colors: j.colors });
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
        field('Load preset', h('select', { onchange: (e) => { if (e.target.value && confirm('Replace this patch with the preset?')) this.loadPreset(e.target.value); e.target.value = ''; } },
          h('option', { value: '' }, 'Choose…'), ...Object.keys(PATCH_PRESETS).map((k) => h('option', { value: k }, k)))),
        paramControl(this.layer.sourceParams._speed, this.app),
        h('div', { class: 'hint' }, [
          'How it works:',
          '• Orange wires carry images: generators → transforms → color → Output.',
          '• Blue wires carry values: LFO, Wander, Random, Audio, Envelope drive any parameter (its little bar turns blue).',
          '• Automation speed: wire a value into an LFO\'s Speed, or change Speed here.',
          '• Right-click / double-click empty space to add nodes. Click a wire to remove it. Del deletes, Ctrl+D duplicates.',
        ].join('\n')),
      ));
      box.lastChild.querySelector('.hint').style.whiteSpace = 'pre-line';
      return;
    }
    const def = n.def;
    const body = [];
    if (def.help) body.push(h('div', { class: 'hint' }, def.help));
    if (def.multi) {
      body.push(field('Inputs', h('div', { class: 'group' },
        h('button', { class: 'small', disabled: n.inputCount <= def.multi.min, onclick: () => this.setInputs(n, n.inputCount - 1) }, '−'),
        h('span', {}, String(n.inputCount)),
        h('button', { class: 'small', disabled: n.inputCount >= def.multi.max, onclick: () => this.setInputs(n, n.inputCount + 1) }, '+'))));
    }
    for (const [k, label] of def.colors) {
      body.push(field(label, h('input', { type: 'color', value: n.colors[k], oninput: (e) => { n.colors[k] = e.target.value; } })));
    }
    for (const pd of def.params) {
      const p = n.params[pd.key];
      const l = patch.linkTo(n.id, 'p:' + pd.key);
      body.push(paramControl(p, this.app));
      if (l) {
        const src = patch.nodes.get(l.from);
        body.push(h('div', { class: 'linked' }, '⟵ driven by ' + (src ? src.label : '?'),
          h('button', { class: 'small', onclick: () => { patch.disconnect(n.id, 'p:' + pd.key); this.app.renderInspector(); } }, 'unlink')));
      }
    }
    if (def.type === 'output') body.push(h('div', { class: 'hint' }, 'Whatever is wired into Output becomes this layer\'s image (several inputs are layered, the first one at the bottom). Layer effects, blend mode and mapping apply after it.'));
    if (def.type !== 'output') {
      body.push(h('div', { class: 'group' },
        h('button', { onclick: () => this.duplicate(n) }, 'Duplicate'),
        h('button', { class: 'danger', onclick: () => { patch.removeNode(n.id); this.selected = null; this.build(); this.app.renderInspector(); } }, 'Delete')));
    }
    box.append(sec(['NODE', h('span', { class: 'dim' }, '· ' + def.label)], ...body));
  }
}
