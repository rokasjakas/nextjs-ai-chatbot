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
    this.group = null;   // open group id (its nodes are listed in a side panel)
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
    if (P && (ch !== this.chan || P.version !== this._ver) && !this.itemsOf(P, this.cat).length) { const c = NODE_CATEGORIES.find((x) => this.itemsOf(P, x).length); if (c) { this.cat = c; this.page = 0; } }
    if (ch !== this.chan) this.group = null;
    this._ver = P ? P.version : -1;
    const gk = P ? (P.groups || []).map((g) => g.id + ':' + g.name + ':' + g.nodes.join(',')).join(';') : '';
    const key = [ch ? ch.uid : '-', P ? P.version : -1, P ? P.nodes.size : 0, this.cat, this.page, this.sel, this.group, gk].join('|');
    this.chan = ch;
    if (force || key !== this.key) { this.key = key; this.build(ch); }
    // value nodes (LFO, audio…) show their live value as a bar
    for (const s of this.slots) if (s.bar) s.bar.style.width = Math.round(Math.max(0, Math.min(1, s.node.out || 0)) * 100) + '%';
  }

  hide() { if (this.chan) this.chan.compPreviews = null; this.key = ''; this.root?.querySelector('.cn-side')?.remove(); }

  nodesOf(P, cat) { return P ? [...P.nodes.values()].filter((n) => n.type !== 'output' && n.def.cat === cat) : []; }

  // the group's members (nodes that still exist) and the category it is shown under (the one most of its nodes have)
  groupNodes(P, g) { return g.nodes.map((id) => P.nodes.get(id)).filter((n) => n && n.type !== 'output'); }
  groupCat(P, g) {
    const cnt = {};
    for (const n of this.groupNodes(P, g)) cnt[n.def.cat] = (cnt[n.def.cat] || 0) + 1;
    let best = null;
    for (const c of NODE_CATEGORIES) if (cnt[c] && (!best || cnt[c] > cnt[best])) best = c;
    return best;
  }
  // what one group button shows: loose nodes of that category plus groups (one square each) that live there
  itemsOf(P, cat) {
    if (!P) return [];
    const groups = (P.groups || []).filter((g) => this.groupNodes(P, g).length);
    const inGroup = new Set(groups.flatMap((g) => g.nodes));
    const items = this.nodesOf(P, cat).filter((n) => !inGroup.has(n.id)).map((node) => ({ node }));
    for (const g of groups) if (this.groupCat(P, g) === cat) items.push({ group: g });
    return items;
  }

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
      let sb = null, sn = null;
      const closed = this.app._secClosed || (this.app._secClosed = new Set()), seen = this.app._secSeen || (this.app._secSeen = new Set());
      for (const pd of n.def.params) {
        const q = n.params[pd.key];
        if (!shownParam(q, n.params)) continue;
        if (q.sec && q.sec !== sn) {   // folding sections (Look starts folded)
          sn = q.sec;
          const id = (q.look ? '' : n.def.type) + ':' + q.sec;
          if (q.secFold && !seen.has(id)) { seen.add(id); closed.add(id); }
          const open = !closed.has(id), b = h('div', { class: 'psec-body' + (open ? '' : ' hidden') });
          const head = h('div', { class: 'psec-head' }, (open ? '▾ ' : '▸ ') + q.sec);
          head.onclick = () => { const o = closed.has(id); if (o) closed.delete(id); else closed.add(id); b.classList.toggle('hidden', !o); head.textContent = (o ? '▾ ' : '▸ ') + q.sec; };
          params.append(head, b); sb = b;
        }
        (sb || params).append(paramControl(n.params[pd.key], this.app, pd.key === 'model' ? { onchange: () => this.sync(true) } : undefined));
        const l = P.linkTo(n.id, 'p:' + pd.key);
        if (l) { const src = P.nodes.get(l.from); (sb || params).append(h('div', { class: 'linked' }, '⟵ driven by ' + (src ? src.label : '?'))); }
      }
      if (!n.def.params.length && !n.def.colors.length) params.append(h('div', { class: 'hint' }, 'This node has no parameters.'));
    } else {
      params.append(h('div', { class: 'hint' }, !D ? 'Select a layer.' : !P ? 'This layer has no node patch yet: build one in the Nodes tab, its nodes appear here.'
        : 'Click a square below to edit that node here. The buttons at the bottom switch between node groups.'));
    }
    root.append(params);
    // the 8 squares
    const list = this.itemsOf(P, this.cat);
    const pages = Math.max(1, Math.ceil(list.length / SLOTS));
    if (this.page >= pages) this.page = pages - 1;
    const grid = h('div', { class: 'cn-grid' });
    const previews = new Map();
    const openG = P && this.group ? (P.groups || []).find((g) => g.id === this.group && this.groupNodes(P, g).length) : null;
    if (!openG) this.group = null;
    for (let i = 0; i < SLOTS; i++) {
      const it = list[this.page * SLOTS + i];
      if (!it) { grid.append(h('div', { class: 'cn-slot empty' })); continue; }
      if (it.group) {
        // a group takes one square: it previews its last picture node, a click opens the list of its nodes at the side
        const g = it.group, mem = this.groupNodes(P, g);
        const col = CAT_COLORS[this.groupCat(P, g)] || '#999';
        const cell = h('div', { class: 'cn-slot cn-gslot' + (g.id === this.group ? ' sel' : ''), title: g.name + ' · group of ' + mem.length + ' · click to list its nodes', style: '--cc:' + col,
          onclick: () => { this.group = g.id === this.group ? null : g.id; if (this.group && !mem.some((n) => n.id === this.sel)) this.sel = null; this.sync(); } });
        const img = [...mem].reverse().find((n) => n.def.kind === 'image');
        if (img && !previews.has(img.id)) { const cv = h('canvas', { width: 96, height: 54 }); cell.append(cv); previews.set(img.id, cv); }
        cell.append(h('div', { class: 'cn-gbadge' }, '▣ ' + mem.length), h('div', { class: 'cn-name' }, g.name));
        grid.append(cell);
        continue;
      }
      const node = it.node;
      const col = CAT_COLORS[node.def.cat] || '#999';
      const cell = h('div', { class: 'cn-slot' + (node.id === this.sel ? ' sel' : ''), title: node.label + ' · click to edit', style: '--cc:' + col,
        onclick: () => { this.sel = node.id === this.sel ? null : node.id; this.group = null; this.sync(); } });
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
    // side panel of the open group: its nodes; click one to edit it in the parameter area
    if (openG) {
      const side = h('div', { class: 'cn-side scroll' },
        h('div', { class: 'cn-shead' }, h('b', {}, openG.name), h('button', { class: 'small', title: 'Close', onclick: () => { this.group = null; this.sync(); } }, '✕')));
      for (const m of this.groupNodes(P, openG)) {
        const row = h('div', { class: 'cn-sitem' + (m.id === this.sel ? ' sel' : ''), onclick: () => { this.sel = m.id === this.sel ? null : m.id; this.sync(); } },
          h('span', { class: 'cn-dot', style: 'background:' + (CAT_COLORS[m.def.cat] || '#999') }), h('span', { class: 'cn-sname' }, m.label));
        if (m.def.kind === 'image' && !previews.has(m.id)) { const cv = h('canvas', { width: 64, height: 36 }); row.append(cv); previews.set(m.id, cv); }
        else if (m.def.kind !== 'image') { const bar = h('div', { class: 'cn-bar' }); row.append(h('div', { class: 'cn-sval' }, bar)); this.slots.push({ node: m, cv: null, bar }); }
        side.append(row);
      }
      root.append(side);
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
      const cnt = this.itemsOf(P, c).length;
      cats.append(h('button', { class: 'cn-cat' + (c === this.cat ? ' on' : '') + (cnt ? '' : ' none'), style: '--cc:' + CAT_COLORS[c], title: c + (cnt ? ` · ${cnt} item${cnt > 1 ? 's' : ''}` : ' · empty'),
        onclick: () => { this.cat = c; this.page = 0; this.group = null; this.sync(); } }, short(c), cnt ? h('span', { class: 'cn-cnt' }, String(cnt)) : null));
    }
    root.append(cats);
  }
}
