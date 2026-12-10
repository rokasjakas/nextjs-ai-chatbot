// Composition view, left column: the nodes of the selected layer's node patch, without opening the node editor.
// Group buttons (the same groups as the node editor's right-click menu) pick which nodes the 8 squares show;
// click a square and that node's parameters open above them.
import { NODE_CATEGORIES, CAT_COLORS } from '../engine/nodes.js';
import { h, field, paramControl } from './widgets.js';
import { shownParam } from '../engine/params.js';

const $ = (id) => document.getElementById(id);
const SLOTS = 8;
const short = (c) => ({ Generators: 'Gens', Transform: 'Transf.', Combine: 'Comb.' }[c] || c);

export class CompNodes {
  constructor(app) {
    this.app = app;
    this.root = $('comp-nodes');
    this.cat = 'Generators';
    this.page = 0;
    this.sel = null;     // selected patch node id
    this.key = '';       // what the column was built for (rebuild only when it changes)
    this.slots = [];     // [{ node, cv, bar }]
    this.chan = null;
  }

  // the node patch to show: the selected node of the selected layer, else the first patch node in that layer
  findPatch() {
    const D = this.app.deck;
    if (!D) return null;
    const cur = this.app.layer;
    if (cur && cur.patch) return cur;
    return D.channels.find((c) => c.patch) || null;
  }

  // called every UI frame while the Composition tab is open
  sync(force = false) {
    if (!this.root) return;
    const ch = this.findPatch();
    const P = ch && ch.patch;
    if (ch !== this.chan && this.chan) this.chan.compPreviews = null;
    // a new patch (or a group with nothing in it): jump to the first group that has nodes
    if (P && (ch !== this.chan || P.version !== this._ver) && !this.nodesOf(P, this.cat).length) { const c = NODE_CATEGORIES.find((x) => this.nodesOf(P, x).length); if (c) { this.cat = c; this.page = 0; } }
    this._ver = P ? P.version : -1;
    const key = [ch ? ch.uid : '-', P ? P.version : -1, P ? P.nodes.size : 0, this.cat, this.page, this.sel].join('|');
    this.chan = ch;
    if (force || key !== this.key) { this.key = key; this.build(ch); }
    // value nodes (LFO, audio…) show their live value as a bar
    for (const s of this.slots) if (s.bar) s.bar.style.width = Math.round(Math.max(0, Math.min(1, s.node.out || 0)) * 100) + '%';
  }

  hide() { if (this.chan) this.chan.compPreviews = null; this.key = ''; }

  nodesOf(P, cat) { return P ? [...P.nodes.values()].filter((n) => n.type !== 'output' && n.def.cat === cat) : []; }

  build(ch) {
    const P = ch && ch.patch;
    const root = this.root;
    root.innerHTML = '';
    this.slots = [];
    const D = this.app.deck;
    // header
    root.append(h('div', { class: 'cn-head' }, h('span', { class: 'lbl' }, 'NODES'),
      h('span', { class: 'dim' }, D ? (ch ? ' · ' + D.name + ' › ' + ch.name : ' · ' + D.name + ' (no node patch)') : '')));
    // parameters of the chosen node
    const params = h('div', { class: 'cn-params scroll' });
    const n = P && this.sel && P.nodes.get(this.sel);
    if (n) {
      params.append(h('div', { class: 'cn-ptitle' }, h('span', { class: 'cn-dot', style: 'background:' + (CAT_COLORS[n.def.cat] || '#999') }), n.label));
      for (const [k, label] of n.def.colors) params.append(field(label, h('input', { type: 'color', value: n.colors[k], oninput: (e) => { n.colors[k] = e.target.value; } })));
      for (const pd of n.def.params) {
        if (!shownParam(n.params[pd.key], n.params)) continue;
        params.append(paramControl(n.params[pd.key], this.app, pd.key === 'model' ? { onchange: () => this.sync(true) } : undefined));
        const l = P.linkTo(n.id, 'p:' + pd.key);
        if (l) { const src = P.nodes.get(l.from); params.append(h('div', { class: 'linked' }, '⟵ driven by ' + (src ? src.label : '?'))); }
      }
      if (!n.def.params.length && !n.def.colors.length) params.append(h('div', { class: 'hint' }, 'This node has no parameters.'));
    } else {
      params.append(h('div', { class: 'hint' }, !D ? 'Select a layer.' : !P ? 'This layer has no node patch yet: build one in the Nodes tab, its nodes appear here.'
        : 'Click a square below to edit that node here. The buttons at the bottom switch between node groups.'));
    }
    root.append(params);
    // the 8 squares
    const list = this.nodesOf(P, this.cat);
    const pages = Math.max(1, Math.ceil(list.length / SLOTS));
    if (this.page >= pages) this.page = pages - 1;
    const grid = h('div', { class: 'cn-grid' });
    const previews = new Map();
    for (let i = 0; i < SLOTS; i++) {
      const node = list[this.page * SLOTS + i];
      if (!node) { grid.append(h('div', { class: 'cn-slot empty' })); continue; }
      const col = CAT_COLORS[node.def.cat] || '#999';
      const cell = h('div', { class: 'cn-slot' + (node.id === this.sel ? ' sel' : ''), title: node.label + ' · click to edit', style: '--cc:' + col,
        onclick: () => { this.sel = node.id === this.sel ? null : node.id; this.sync(); } });
      let cv = null, bar = null;
      if (node.def.kind === 'image') {
        cv = h('canvas', { width: 96, height: 54 });
        cell.append(cv);
        previews.set(node.id, cv);
      } else {
        bar = h('div', { class: 'cn-bar' });
        cell.append(h('div', { class: 'cn-val' }, bar));
      }
      cell.append(h('div', { class: 'cn-name' }, node.label));
      grid.append(cell);
      this.slots.push({ node, cv, bar });
    }
    root.append(grid);
    if (ch) ch.compPreviews = previews.size ? previews : null;
    // pages (only when a group holds more than 8 nodes)
    if (pages > 1) {
      root.append(h('div', { class: 'cn-pages' },
        h('button', { class: 'small', disabled: this.page <= 0, onclick: () => { this.page--; this.sync(); } }, '‹'),
        h('span', { class: 'dim' }, `${this.page + 1} / ${pages}`),
        h('button', { class: 'small', disabled: this.page >= pages - 1, onclick: () => { this.page++; this.sync(); } }, '›')));
    }
    // group buttons
    const cats = h('div', { class: 'cn-cats' });
    for (const c of NODE_CATEGORIES) {
      const cnt = this.nodesOf(P, c).length;
      cats.append(h('button', { class: 'cn-cat' + (c === this.cat ? ' on' : '') + (cnt ? '' : ' none'), style: '--cc:' + CAT_COLORS[c], title: c + (cnt ? ` · ${cnt} node${cnt > 1 ? 's' : ''}` : ' · empty'),
        onclick: () => { this.cat = c; this.page = 0; this.sync(); } }, short(c), cnt ? h('span', { class: 'cn-cnt' }, String(cnt)) : null));
    }
    root.append(cats);
  }
}
