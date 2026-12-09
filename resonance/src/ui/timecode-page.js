// TIMECODE page: songs on the left, the selected song's waveform and tracks on the right.
// Cue lanes hold blocks (move, stretch from either end, fades), automation lanes hold keys joined by lines.
// Select (click, Shift/Ctrl+click, drag a box), Del, Ctrl+C / X / V (pastes at the playhead), Ctrl+D, Ctrl+A,
// drag the bracket over a selection (in the ruler) to stretch / squeeze it in time. Alt = no snapping.
import { TC_FPS, SOURCES, tcFormat, tcParse, loadSong, loadTrack, targetsFor, trackLabel, findDeck, resolveParam, keyValue, newId } from '../engine/timecode.js';
import { Deck } from '../engine/layers.js';
import { askDelete, h, field, openPopover, closePopover } from './widgets.js';

const $ = (id) => document.getElementById(id);
const HEAD = 230, ROW = 38, RULER = 24, WAVE = 96;
const COL = { bump: '#ff5c5c', fxon: '#ff8a3d', cue: '#4f9dff', auto: '#7ed957' };

export class TimecodePage {
  constructor(app) {
    this.app = app;
    this.root = $('tc-editor');
    this.zoom = 30;        // px per second
    this.scroll = 0;       // seconds at the left edge
    this.sel = new Set();  // selected blocks / keys (the objects themselves)
    this.selTrack = null;
    this.clip = null;      // clipboard: [{ track id, kind, items }]
    this.visible = false;
    this.builtKey = '';
    this.fileInput = h('input', { type: 'file', accept: 'audio/*,.mp3,.wav,.flac,.ogg,.m4a,.aac', multiple: true, hidden: true, onchange: (e) => this.addSongs([...e.target.files]) });
    document.body.append(this.fileInput);
    window.addEventListener('keydown', (e) => this.onKey(e), true);
  }
  get P() { return this.app.tc; }
  get cfg() { return this.app.project.timecode; }
  get song() { return this.P.selSong; }

  show() { this.visible = true; this.build(); }
  hide() { this.visible = false; }

  // ------------------------------------------------------------ build (DOM)
  build() {
    const r = this.root, c = this.cfg, P = this.P;
    r.innerHTML = '';
    // ---- source / transport bar
    this.tcEl = h('div', { class: 'tc-time', title: 'Timecode (hours:minutes:seconds:frames)' }, '00:00:00:00');
    this.stEl = h('span', { class: 'dim tc-status' });
    const srcSel = h('select', { onchange: async (e) => { await P.setSource(e.target.value); this.build(); } }, ...SOURCES.map(([v, l]) => h('option', { value: v, selected: c.source === v }, l)));
    const fpsSel = h('select', { title: 'Frame rate of the timecode display / snapping', onchange: (e) => { c.fps = +e.target.value; } }, ...TC_FPS.map((f) => h('option', { value: f, selected: c.fps === f }, f + ' fps')));
    const extra = [];
    if (c.source === 'ltc') {
      const dev = h('select', { onchange: async (e) => { c.ltcDevice = e.target.value; await P.setSource('ltc'); } }, h('option', { value: '' }, 'Default input'));
      this.app.audio.listInputs().then((l) => { for (const d of l) dev.append(h('option', { value: d.id, selected: d.id === c.ltcDevice }, d.label)); });
      extra.push(dev, h('select', { title: 'Which channel carries the LTC', onchange: (e) => { c.ltcChannel = +e.target.value; P.ltc.setChannel(c.ltcChannel); } },
        h('option', { value: 0, selected: c.ltcChannel === 0 }, 'Left'), h('option', { value: 1, selected: c.ltcChannel === 1 }, 'Right')));
      this.lvlEl = h('div', { class: 'tc-lvl' }, h('div'));
      extra.push(this.lvlEl);
    } else this.lvlEl = null;
    if (c.source === 'artnet') extra.push(h('span', { class: 'dim' }, 'UDP'), h('input', { type: 'number', value: c.artnetPort, style: 'width:64px', onchange: async (e) => { c.artnetPort = +e.target.value || 6454; await P.setSource('artnet'); } }));
    if (c.source !== 'internal') {
      extra.push(h('label', { class: 'chk', title: 'Play the song audio in sync with the incoming timecode (so the visuals also react to it)' }, h('input', { type: 'checkbox', checked: c.chaseAudio, onchange: (e) => { c.chaseAudio = e.target.checked; } }), 'play audio'));
      extra.push(h('span', { class: 'dim' }, 'offset'), h('input', { type: 'text', value: tcFormat(c.offset, c.fps, true), style: 'width:92px', title: 'Added to the incoming timecode',
        onchange: (e) => { const neg = e.target.value.trim().startsWith('-'); c.offset = (neg ? -1 : 1) * tcParse(e.target.value.replace('-', ''), c.fps); } }));
    } else {
      extra.push(h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: c.autoNext, onchange: (e) => { c.autoNext = e.target.checked; } }), 'next song automatically'));
    }
    const playBtn = h('button', { class: 'tc-play', title: 'Play / pause (Space)', onclick: () => P.toggle(), disabled: c.source !== 'internal' }, '▶');
    this.playBtn = playBtn;
    r.append(h('div', { class: 'tc-bar' },
      h('span', { class: 'lbl' }, 'TIMECODE'), srcSel, fpsSel, this.tcEl,
      h('button', { title: 'To the start of the song (Home)', onclick: () => P.stop(), disabled: c.source !== 'internal' }, '⏮'), playBtn,
      ...extra, this.stEl));

    // ---- body: songs | timeline
    const songs = h('div', { class: 'tc-songs' });
    songs.append(h('div', { class: 'tc-shead' }, h('span', { class: 'lbl' }, 'SONGS'), h('span', { class: 'dim' }, String(c.songs.length)),
      h('div', { style: 'flex:1' }), h('button', { class: 'small', onclick: () => this.fileInput.click(), title: 'Add one or more audio files (each becomes a song)' }, '+ Add songs')));
    const list = h('div', { class: 'tc-slist scroll' });
    c.songs.forEach((s, i) => {
      const D = findDeck(this.app.project, s.deck);
      const row = h('div', { class: 'tc-song' + (s === this.song ? ' sel' : ''), onclick: () => this.selectSong(s) },
        h('div', { class: 'tc-sname' }, h('span', { class: 'tc-snum' }, String(i + 1)), s.name),
        h('div', { class: 'tc-smeta dim' }, tcFormat(s.start, c.fps) + ' · ' + fmtDur(s.dur) + (D ? ' · ' + D.name : '')),
        h('div', { class: 'tc-sbtns' },
          h('button', { class: 'icon', title: 'Move up', disabled: i === 0, onclick: (e) => { e.stopPropagation(); [c.songs[i - 1], c.songs[i]] = [c.songs[i], c.songs[i - 1]]; this.build(); } }, '▲'),
          h('button', { class: 'icon', title: 'Move down', disabled: i === c.songs.length - 1, onclick: (e) => { e.stopPropagation(); [c.songs[i + 1], c.songs[i]] = [c.songs[i], c.songs[i + 1]]; this.build(); } }, '▼'),
          h('button', { class: 'icon danger', title: 'Remove the song (its layer stays)', onclick: async (e) => { e.stopPropagation(); if (await askDelete(`Remove song "${s.name}"?`, 'Its tracks are removed too (its layer stays).', 'Remove')) { c.songs.splice(i, 1); if (c.sel === s.id) c.sel = c.songs[0]?.id || null; this.build(); } } }, '✕')));
      list.append(row);
    });
    if (!c.songs.length) list.append(h('div', { class: 'hint', style: 'padding:8px' }, 'No songs yet. "+ Add songs" loads audio files: each song gets its own timecode start, waveform, layer and tracks.'));
    songs.append(list);

    const main = h('div', { class: 'tc-main' });
    const s = this.song;
    if (!s) {
      main.append(h('div', { class: 'ne-empty' }, h('div', { class: 'ne-empty-title' }, 'Timecode show'),
        h('div', { class: 'hint' }, 'Add songs, give every song a layer, then lay out its node faders, bump buttons, effects and parameters along the waveform. Play it from the internal clock or follow LTC, MIDI timecode or Art-Net timecode from a console.'),
        h('button', { onclick: () => this.fileInput.click() }, '+ Add songs')));
      r.append(h('div', { class: 'tc-body' }, songs, main));
      this.cv = this.topCv = null;
      this.renderInspector();
      return;
    }
    P.loadWave(s);
    // ---- song bar
    const deckSel = h('select', { onchange: (e) => { const v = e.target.value; if (v === '+new') this.newLayerFor(s); else { s.deck = v || null; } this.build(); } },
      h('option', { value: '' }, '— no layer —'), ...this.app.project.layers.map((D) => h('option', { value: D.tid, selected: D.tid === s.deck }, D.name)), h('option', { value: '+new' }, '+ New layer for this song'));
    const snapSel = h('select', { title: 'Snap (hold Alt while dragging = free)', onchange: (e) => { s.snap = +e.target.value; } },
      ...['Snap off', 'Snap: frames', 'Snap: beats', 'Snap: bars'].map((l, i) => h('option', { value: i, selected: s.snap === i }, l)));
    main.append(h('div', { class: 'tc-songbar' },
      h('input', { type: 'text', value: s.name, class: 'tc-name', onchange: (e) => { s.name = e.target.value; this.build(); } }),
      h('span', { class: 'dim' }, 'starts at'),
      h('input', { type: 'text', value: tcFormat(s.start, c.fps), style: 'width:92px', title: 'Timecode where this song begins', onchange: (e) => { s.start = tcParse(e.target.value, c.fps); this.build(); } }),
      h('span', { class: 'dim' }, 'layer'), deckSel,
      h('label', { class: 'chk', title: 'While this song plays, only its layer is shown (of the layers that belong to songs)' }, h('input', { type: 'checkbox', checked: s.solo, onchange: (e) => { s.solo = e.target.checked; } }), 'only its layer'),
      h('span', { class: 'dim' }, 'BPM'), h('input', { type: 'number', value: s.bpm, step: 0.1, style: 'width:62px', onchange: (e) => { s.bpm = Math.max(30, +e.target.value || 120); } }),
      h('button', { class: 'small', title: 'Beat 1 = the playhead (lines the beat grid up with the music)', onclick: () => { s.beat0 = Math.max(0, P.time - s.start); } }, 'beat 1 here'),
      snapSel,
      h('div', { style: 'flex:1' }),
      h('button', { class: 'small', title: 'Fader + bump tracks for every node of the song\'s layer', onclick: () => this.addNodeTracks(s) }, '+ All nodes'),
      h('button', { class: 'small', onclick: (e) => this.addTrackMenu(e.currentTarget, s) }, '+ Track'),
      h('button', { class: 'small', title: 'Whole song in view', onclick: () => this.fit() }, 'Fit')));
    // ---- ruler + waveform
    this.topCv = h('canvas', { class: 'tc-topcv' });
    main.append(h('div', { class: 'tc-top' }, h('div', { class: 'tc-tophead', style: `width:${HEAD}px` }, h('div', { class: 'dim', style: 'font-size:10px' }, 'drag = scrub · wheel = scroll · Ctrl+wheel = zoom')), this.topCv));
    // ---- tracks
    const rows = h('div', { class: 'tc-heads', style: `width:${HEAD}px` });
    s.tracks.forEach((t) => rows.append(this.trackHead(s, t)));
    this.cv = h('canvas', { class: 'tc-lanes' });
    const tracks = h('div', { class: 'tc-tracks scroll' }, h('div', { class: 'tc-tin', style: `height:${Math.max(1, s.tracks.length) * ROW}px` }, rows, this.cv));
    if (!s.tracks.length) tracks.append(h('div', { class: 'hint', style: 'padding:10px 12px' }, 'No tracks yet: "+ Track" adds a node fader, bump button, effect on/off or any parameter. "+ All nodes" adds the faders and bumps of the whole layer.'));
    this.tracksEl = tracks;
    main.append(tracks);
    r.append(h('div', { class: 'tc-body' }, songs, main));
    this.bindCanvas();
    this.renderInspector();
  }

  trackHead(s, t) {
    const auto = t.type === 'param' && t.mode === 'auto';
    const col = t.type === 'param' ? (auto ? COL.auto : COL.cue) : COL[t.type];
    return h('div', { class: 'tc-thead' + (t === this.selTrack ? ' sel' : '') + (t.on ? '' : ' off'), style: `height:${ROW}px;--cc:${col}`, onclick: () => { this.selTrack = t; this.build(); } },
      h('div', { class: 'tc-tlabel', title: trackLabel(this.app.project, t) }, trackLabel(this.app.project, t)),
      h('div', { class: 'tc-tbtns' },
        h('button', { class: 'icon' + (t.on ? ' on' : ''), title: 'Track on / off', onclick: (e) => { e.stopPropagation(); t.on = !t.on; this.build(); } }, t.on ? '●' : '○'),
        t.type === 'param' ? h('button', { class: 'icon', title: auto ? 'Automation (keys joined by lines). Click: cue blocks' : 'Cue blocks (value while a block runs). Click: automation', onclick: (e) => { e.stopPropagation(); t.mode = auto ? 'cue' : 'auto'; this.build(); } }, auto ? '⟋' : '▭') : null,
        auto ? h('button', { class: 'icon', title: 'Key at the playhead with the parameter\'s current value', onclick: (e) => { e.stopPropagation(); this.keyHere(s, t); } }, '◆') : null,
        h('button', { class: 'icon danger', title: 'Delete track', onclick: (e) => { e.stopPropagation(); s.tracks.splice(s.tracks.indexOf(t), 1); this.build(); } }, '✕')));
  }

  // ------------------------------------------------------------ songs
  selectSong(s) {
    const c = this.cfg;
    c.sel = s.id; this.sel.clear(); this.selTrack = null;
    if (c.source === 'internal') { const was = this.P.running; this.P.pause(); this.P.time = s.start; this.P.active = null; if (was) this.P.play(); }
    this.scroll = 0;
    this.build();
  }
  async addSongs(files) {
    const c = this.cfg, nat = window.resonanceNative;
    let last = null;
    for (const f of files) {
      const hour = c.songs.length ? Math.floor(Math.max(...c.songs.map((s) => s.start + s.dur)) / 3600) + 1 : 1;
      const s = loadSong({ name: f.name.replace(/\.[^.]+$/, ''), path: nat?.pathForFile?.(f) || null, start: hour * 3600 });
      if (!s.path) this.P.urls.set(s.id, URL.createObjectURL(f));
      c.songs.push(s);
      last = s;
    }
    this.fileInput.value = '';
    if (last) this.selectSong(last);
    if (!nat) this.app.toast('Browser version: songs must be added again after a reload (the desktop app remembers the files).', 5000);
  }
  newLayerFor(s) {
    const D = new Deck({ name: s.name, channels: [{ name: 'Node 1', clips: [{ type: 'generator', genId: 'plasma', params: {} }] }] });
    this.app.project.layers.unshift(D);
    s.deck = D.tid;
    this.app.selectedUid = D.uid;
    this.app.renderLayers(); this.app.renderMixer?.();
  }
  addNodeTracks(s) {
    const D = findDeck(this.app.project, s.deck);
    if (!D) { this.app.toast('Choose a layer for this song first.'); return; }
    const has = (type, ref) => s.tracks.some((t) => t.type === type && JSON.stringify(t.ref) === JSON.stringify(ref));
    for (const ch of D.channels) {
      const f = { d: D.tid, c: ch.tid, s: 'chan', k: 'opacity' }, b = { d: D.tid, c: ch.tid };
      if (!has('param', f)) s.tracks.push(loadTrack({ type: 'param', ref: f, mode: 'auto' }));
      if (!has('bump', b)) s.tracks.push(loadTrack({ type: 'bump', ref: b }));
    }
    this.build();
  }
  addTrackMenu(anchor, s) {
    const D = findDeck(this.app.project, s.deck);
    const all = targetsFor(this.app.project, D);
    let pop = null;
    openPopover(anchor, (p) => { pop = p; p.innerHTML = ''; });
    const q = h('input', { type: 'text', placeholder: 'Search…', style: 'width:100%;margin-bottom:6px' });
    const box = h('div', { class: 'tc-poplist' });
    const fill = () => {
      box.innerHTML = '';
      const t = q.value.trim().toLowerCase();
      let g = null;
      for (const it of all) {
        if (t && !(it.group + ' ' + it.label).toLowerCase().includes(t)) continue;
        if (it.group !== g) { g = it.group; box.append(h('div', { class: 'tc-popgrp' }, g)); }
        box.append(h('button', { class: 'tc-popitem', onclick: () => {
          closePopover();
          const tr = loadTrack({ type: it.type, ref: it.ref, mode: it.type === 'param' ? 'auto' : 'cue' });
          s.tracks.push(tr); this.selTrack = tr; this.build();
        } }, it.label));
      }
      if (!box.childNodes.length) box.append(h('div', { class: 'hint' }, 'Nothing found.'));
    };
    q.oninput = fill;
    if (!D) pop.append(h('div', { class: 'hint', style: 'margin-bottom:6px' }, 'The song has no layer yet: only master / global effect targets are listed.'));
    pop.append(q, box);
    fill();
    pop.style.width = '320px';
    setTimeout(() => q.focus(), 0);
  }
  keyHere(s, t) {
    const p = resolveParam(this.app.project, t.ref);
    if (!p) return;
    const lt = this.snapT(s, this.P.time - s.start);
    t.keys = t.keys.filter((k) => Math.abs(k.t - lt) > 1e-4);
    t.keys.push({ t: Math.max(0, lt), v: p.normalized });
    t.keys.sort((a, b) => a.t - b.t);
  }
  fit() { const s = this.song; if (!s || !this.cv) return; const w = this.cv.clientWidth || 800; this.zoom = Math.max(1, (w - 20) / Math.max(1, s.dur)); this.scroll = 0; }

  // ------------------------------------------------------------ time helpers
  x(t) { return (t - this.scroll) * this.zoom; }
  t(x) { return x / this.zoom + this.scroll; }
  snapT(s, t, free = false) {
    if (free || !s.snap) return t;
    const fps = this.cfg.fps;
    if (s.snap === 1) return Math.round(t * fps) / fps;
    const step = (60 / s.bpm) * (s.snap === 3 ? 4 : 1);
    return s.beat0 + Math.round((t - s.beat0) / step) * step;
  }
  snapStep(s) { return !s.snap ? 1 / this.cfg.fps : s.snap === 1 ? 1 / this.cfg.fps : (60 / s.bpm) * (s.snap === 3 ? 4 : 1); }

  // ------------------------------------------------------------ hit tests
  itemsOf(t) { return t.type === 'param' && t.mode === 'auto' ? t.keys : t.blocks; }
  isAuto(t) { return t.type === 'param' && t.mode === 'auto'; }
  hit(x, y) {
    const s = this.song;
    const row = Math.floor(y / ROW), t = s.tracks[row];
    if (!t) return null;
    const top = row * ROW;
    if (this.isAuto(t)) {
      for (const k of t.keys) { const kx = this.x(k.t), ky = top + 5 + (1 - k.v) * (ROW - 10); if (Math.abs(kx - x) < 6 && Math.abs(ky - y) < 6) return { t, it: k, part: 'key' }; }
      return { t, row };
    }
    for (const b of t.blocks) {
      const x0 = this.x(b.t), x1 = this.x(b.t + b.d);
      if (x < x0 - 4 || x > x1 + 4) continue;
      if (x1 - x0 > 14 && Math.abs(x - x0) < 5) return { t, it: b, part: 'l' };
      if (Math.abs(x - x1) < 5) return { t, it: b, part: 'r' };
      if (x >= x0 && x <= x1) return { t, it: b, part: 'body' };
    }
    return { t, row };
  }
  trackOf(it) { for (const t of this.song.tracks) if (t.keys.includes(it) || t.blocks.includes(it)) return t; return null; }
  selRange() {
    let a = Infinity, b = -Infinity;
    for (const it of this.sel) { a = Math.min(a, it.t); b = Math.max(b, it.t + (it.d || 0)); }
    return a <= b ? [a, b] : null;
  }

  // ------------------------------------------------------------ pointer
  bindCanvas() {
    const cv = this.cv, top = this.topCv;
    const pos = (e, el) => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    // lanes
    cv.addEventListener('pointerdown', (e) => {
      const s = this.song; if (!s) return;
      const [x, y] = pos(e, cv);
      const hit = this.hit(x, y);
      cv.setPointerCapture(e.pointerId);
      if (hit && hit.it) {
        const add = e.shiftKey || e.ctrlKey || e.metaKey;
        if (!this.sel.has(hit.it)) { if (!add) this.sel.clear(); this.sel.add(hit.it); }
        else if (add) { this.sel.delete(hit.it); this.renderInspector(); return; }
        this.selTrack = hit.t;
        const items = [...this.sel].map((it) => ({ it, t: it.t, d: it.d, v: it.v }));
        this.drag = { mode: hit.part === 'key' ? 'key' : hit.part === 'body' ? 'move' : hit.part, x0: x, y0: y, items, anchor: hit.it, moved: false };
      } else {
        if (!(e.shiftKey || e.ctrlKey || e.metaKey)) this.sel.clear();
        this.drag = { mode: 'box', x0: x, y0: y, x1: x, y1: y, base: new Set(this.sel) };
      }
      this.renderInspector();
    });
    cv.addEventListener('pointermove', (e) => {
      const [x, y] = pos(e, cv);
      const d = this.drag;
      if (!d) { const hit = this.hit(x, y); cv.style.cursor = hit && hit.it ? (hit.part === 'l' || hit.part === 'r' ? 'ew-resize' : 'move') : 'crosshair'; return; }
      const s = this.song, free = e.altKey;
      if (d.mode === 'box') { d.x1 = x; d.y1 = y; this.boxSelect(d); return; }
      d.moved = true;
      const dt = (x - d.x0) / this.zoom;
      if (d.mode === 'move' || d.mode === 'key') {
        // snap the item that was grabbed, move the rest with it
        const a = d.items.find((o) => o.it === d.anchor);
        const shift = this.snapT(s, a.t + dt, free) - a.t;
        const minT = Math.min(...d.items.map((o) => o.t));
        const sh = Math.max(-minT, shift);
        const dv = d.mode === 'key' ? -(y - d.y0) / (ROW - 10) : 0;
        for (const o of d.items) { o.it.t = o.t + sh; if (d.mode === 'key' && o.it.d === undefined) o.it.v = clamp01(o.v + dv); }
      } else if (d.mode === 'l') {
        for (const o of d.items) { if (o.it.d === undefined) continue; const end = o.t + o.d; const nt = Math.min(end - 1 / this.cfg.fps, Math.max(0, this.snapT(s, o.t + dt, free))); o.it.t = nt; o.it.d = end - nt; }
      } else if (d.mode === 'r') {
        for (const o of d.items) { if (o.it.d === undefined) continue; const ne = Math.max(o.t + 1 / this.cfg.fps, this.snapT(s, o.t + o.d + dt, free)); o.it.d = ne - o.t; }
      }
      this.renderInspectorLive();
    });
    const up = () => {
      const d = this.drag; this.drag = null;
      if (!d) return;
      if (d.moved) for (const t of this.song.tracks) t.keys.sort((a, b) => a.t - b.t);
      this.renderInspector();
    };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('dblclick', (e) => {
      const s = this.song; const [x, y] = pos(e, cv);
      const hit = this.hit(x, y);
      if (!hit || hit.it) return;
      const t = hit.t;
      const at = Math.max(0, this.snapT(s, this.t(x), e.altKey));
      if (this.isAuto(t)) {
        const top = hit.row * ROW;
        const k = { t: at, v: clamp01(1 - (y - top - 5) / (ROW - 10)) };
        t.keys.push(k); t.keys.sort((a, b) => a.t - b.t);
        this.sel.clear(); this.sel.add(k);
      } else {
        const len = s.snap >= 2 ? (60 / s.bpm) * 4 : 2;
        const b = { id: newId('b'), t: at, d: len, v: 1, fi: 0, fo: 0 };
        t.blocks.push(b); t.blocks.sort((a, c) => a.t - c.t);
        this.sel.clear(); this.sel.add(b);
      }
      this.selTrack = t;
      this.renderInspector();
    });
    cv.addEventListener('wheel', (e) => this.onWheel(e, cv), { passive: false });
    // ruler + waveform: scrub, stretch bracket
    top.addEventListener('pointerdown', (e) => {
      const s = this.song; if (!s) return;
      const [x, y] = pos(e, top);
      top.setPointerCapture(e.pointerId);
      const r = this.selRange();
      if (r && y < RULER && this.sel.size > 1) {
        const xa = this.x(r[0]), xb = this.x(r[1]);
        const side = Math.abs(x - xb) < 8 ? 'r' : Math.abs(x - xa) < 8 ? 'l' : null;
        if (side) { this.drag = { mode: 'scale', side, r, x0: x, items: [...this.sel].map((it) => ({ it, t: it.t, d: it.d })) }; return; }
      }
      this.drag = { mode: 'scrub' };
      this.scrub(x);
    });
    top.addEventListener('pointermove', (e) => {
      const [x, y] = pos(e, top);
      const d = this.drag;
      if (!d) { const r = this.selRange(); top.style.cursor = r && y < RULER && this.sel.size > 1 && (Math.abs(x - this.x(r[0])) < 8 || Math.abs(x - this.x(r[1])) < 8) ? 'ew-resize' : 'text'; return; }
      if (d.mode === 'scrub') { this.scrub(x); return; }
      if (d.mode === 'scale') {
        const s = this.song;
        const [a, b] = d.r;
        const pivot = d.side === 'r' ? a : b;
        const edge = this.snapT(s, this.t(x), e.altKey);
        const k = Math.max(0.02, d.side === 'r' ? (edge - a) / Math.max(1e-6, b - a) : (b - edge) / Math.max(1e-6, b - a));
        for (const o of d.items) {
          o.it.t = Math.max(0, pivot + (o.t - pivot) * k);
          if (o.d !== undefined) o.it.d = Math.max(1 / this.cfg.fps, o.d * k);
        }
      }
    });
    const tup = () => { const d = this.drag; this.drag = null; if (d && d.mode === 'scale') { for (const t of this.song.tracks) t.keys.sort((a, b) => a.t - b.t); this.renderInspector(); } };
    top.addEventListener('pointerup', tup);
    top.addEventListener('pointercancel', tup);
    top.addEventListener('wheel', (e) => this.onWheel(e, top, true), { passive: false });
  }
  scrub(x) {
    const s = this.song, P = this.P;
    const lt = Math.max(0, Math.min(s.dur, this.t(x)));
    if (this.cfg.source === 'internal') P.seek(s.start + lt);
    else P.time = s.start + lt; // preview only: the next incoming frame wins
  }
  onWheel(e, el, horizontal = false) {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const r = el.getBoundingClientRect(), x = e.clientX - r.left, at = this.t(x);
      this.zoom = Math.max(0.5, Math.min(2000, this.zoom * Math.exp(-e.deltaY * 0.0015)));
      this.scroll = Math.max(0, at - x / this.zoom);
      return;
    }
    if (horizontal || e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      e.preventDefault();
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      this.scroll = Math.max(0, this.scroll + d / this.zoom);
    }
  }
  boxSelect(d) {
    const s = this.song;
    const xa = Math.min(d.x0, d.x1), xb = Math.max(d.x0, d.x1), ya = Math.min(d.y0, d.y1), yb = Math.max(d.y0, d.y1);
    this.sel = new Set(d.base);
    s.tracks.forEach((t, row) => {
      const top = row * ROW;
      if (top + ROW < ya || top > yb) return;
      for (const it of this.itemsOf(t)) {
        const x0 = this.x(it.t), x1 = this.x(it.t + (it.d || 0));
        if (x1 >= xa && x0 <= xb) this.sel.add(it);
      }
    });
  }

  // ------------------------------------------------------------ keys
  onKey(e) {
    if (!this.visible || this.app.tab !== 'tc') return;
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
    const s = this.song;
    const mod = e.ctrlKey || e.metaKey;
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (e.code === 'Space') { stop(); this.P.toggle(); return; }
    if (e.key === 'Home') { stop(); this.P.stop(); return; }
    if (!s) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && this.sel.size) { stop(); this.deleteSel(); return; }
    if (mod && e.key.toLowerCase() === 'a') { stop(); this.sel = new Set(s.tracks.flatMap((t) => this.itemsOf(t))); this.renderInspector(); return; }
    if (mod && e.key.toLowerCase() === 'c' && this.sel.size) { stop(); this.copy(); return; }
    if (mod && e.key.toLowerCase() === 'x' && this.sel.size) { stop(); this.copy(); this.deleteSel(); return; }
    if (mod && e.key.toLowerCase() === 'v' && this.clip) { stop(); this.paste(this.P.time - s.start); return; }
    if (mod && e.key.toLowerCase() === 'd' && this.sel.size) { stop(); const r = this.selRange(); this.copy(); this.paste(r[1]); return; }
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && this.sel.size) {
      stop();
      const step = (e.shiftKey ? 4 : 1) * this.snapStep(s) * (e.key === 'ArrowLeft' ? -1 : 1);
      const minT = Math.min(...[...this.sel].map((it) => it.t));
      const sh = Math.max(-minT, step);
      for (const it of this.sel) it.t += sh;
      for (const t of s.tracks) t.keys.sort((a, b) => a.t - b.t);
      this.renderInspector();
    }
    if (e.key === 'Escape') { this.sel.clear(); this.renderInspector(); }
  }
  deleteSel() {
    for (const t of this.song.tracks) { t.keys = t.keys.filter((k) => !this.sel.has(k)); t.blocks = t.blocks.filter((b) => !this.sel.has(b)); }
    this.sel.clear(); this.renderInspector();
  }
  copy() {
    const r = this.selRange();
    this.clip = [];
    for (const t of this.song.tracks) {
      const items = this.itemsOf(t).filter((it) => this.sel.has(it)).map((it) => ({ ...it, t: it.t - r[0] }));
      if (items.length) this.clip.push({ id: t.id, type: t.type, ref: t.ref, mode: t.mode, items });
    }
    this.app.toast(`Copied ${this.sel.size} item${this.sel.size > 1 ? 's' : ''}`, 1200);
  }
  // paste at time t: into the same tracks (or tracks with the same target, e.g. in another song)
  paste(at) {
    const s = this.song;
    at = Math.max(0, this.snapT(s, at));
    this.sel.clear();
    for (const c of this.clip) {
      let t = s.tracks.find((x) => x.id === c.id) || s.tracks.find((x) => x.type === c.type && x.mode === c.mode && JSON.stringify(x.ref) === JSON.stringify(c.ref));
      if (!t) { t = loadTrack({ type: c.type, ref: c.ref, mode: c.mode }); s.tracks.push(t); }
      for (const it of c.items) {
        const n = { ...it, t: it.t + at };
        if (n.d !== undefined) { n.id = newId('b'); t.blocks.push(n); } else t.keys.push(n);
        this.sel.add(n);
      }
      t.keys.sort((a, b) => a.t - b.t); t.blocks.sort((a, b) => a.t - b.t);
    }
    this.build();
  }

  // ------------------------------------------------------------ inspector (right panel)
  renderInspectorLive() { this._inspDirty = true; }
  renderInspector() { if (this.app.tab === 'tc') this.app.renderInspector(); }
  inspector(box) {
    const sec = (title, ...body) => h('div', { class: 'sec' }, h('div', { class: 'sec-head' }, title), h('div', { class: 'sec-body' }, ...body));
    const c = this.cfg, s = this.song;
    const items = [...this.sel];
    if (s && items.length) {
      const blocks = items.filter((i) => i.d !== undefined), keys = items.filter((i) => i.d === undefined);
      const body = [h('div', { class: 'dim' }, `${items.length} selected` + (blocks.length && keys.length ? ` (${blocks.length} blocks, ${keys.length} keys)` : ''))];
      const one = items[0];
      const num = (label, get, set, step = 0.01, min = 0, max = 1) => field(label, h('input', { type: 'number', step, min, max, value: +get().toFixed(3), onchange: (e) => { set(+e.target.value); this.renderInspector(); } }));
      if (items.length === 1) {
        body.push(field('Start', h('input', { type: 'text', value: tcFormat(one.t, c.fps), onchange: (e) => { one.t = tcParse(e.target.value, c.fps); this.trackOf(one)?.keys.sort((a, b) => a.t - b.t); this.renderInspector(); } })));
        if (one.d !== undefined) body.push(field('Length', h('input', { type: 'text', value: tcFormat(one.d, c.fps), onchange: (e) => { one.d = Math.max(1 / c.fps, tcParse(e.target.value, c.fps)); this.renderInspector(); } })));
      }
      const tr = this.trackOf(one);
      const isParam = tr && tr.type === 'param';
      if (isParam || keys.length) {
        const p = tr && resolveParam(this.app.project, tr.ref);
        body.push(num('Value 0..1', () => one.v ?? 1, (v) => items.forEach((i) => { i.v = clamp01(v); })));
        if (p && items.length === 1) body.push(h('div', { class: 'dim' }, `= ${(p.min + (p.max - p.min) * (one.v ?? 1)).toFixed(2)} ${p.label}`));
        if (p) body.push(h('button', { onclick: () => { items.forEach((i) => { i.v = p.normalized; }); this.renderInspector(); } }, 'Take the parameter\'s current value'));
      }
      if (blocks.length) {
        body.push(num('Fade in (s)', () => blocks[0].fi, (v) => blocks.forEach((b) => { b.fi = Math.max(0, v); }), 0.05, 0, 600));
        body.push(num('Fade out (s)', () => blocks[0].fo, (v) => blocks.forEach((b) => { b.fo = Math.max(0, v); }), 0.05, 0, 600));
      }
      body.push(h('div', { class: 'group' },
        h('button', { onclick: () => this.copy() }, 'Copy'),
        h('button', { onclick: () => { this.copy(); this.deleteSel(); } }, 'Cut'),
        h('button', { onclick: () => { const r = this.selRange(); this.copy(); this.paste(r[1]); } }, 'Duplicate'),
        h('button', { class: 'danger', onclick: () => this.deleteSel() }, 'Delete')));
      box.append(sec('TIMECODE · SELECTION', ...body));
    } else if (s && this.selTrack) {
      const t = this.selTrack;
      box.append(sec('TIMECODE · TRACK', h('div', {}, trackLabel(this.app.project, t)),
        h('div', { class: 'dim' }, this.isAuto(t) ? `${t.keys.length} keys` : `${t.blocks.length} blocks`),
        this.clip ? h('button', { onclick: () => this.paste(this.P.time - s.start) }, 'Paste at the playhead') : null));
    }
    box.append(sec('TIMECODE · HOW TO', h('div', { class: 'hint', style: 'white-space:pre-line' }, [
      '• + Add songs: every audio file is a song with its own timecode start (1 h, 2 h, 3 h…), waveform, layer and tracks.',
      '• Layer: give the song its own layer (“+ New layer for this song”). “only its layer” shows just that layer while the song plays.',
      '• + Track: a node fader, bump button, effect on/off or any parameter. “+ All nodes” = fader + bump for every node.',
      '• Automation lanes (⟋): double-click = key, drag keys (up/down = value). ◆ = key with the current value at the playhead.',
      '• Cue lanes (▭): double-click = block; drag to move, drag an end to stretch; value and fades in this panel.',
      '• Select: click, Shift/Ctrl+click, drag a box. Del, Ctrl+C / X / V (at the playhead), Ctrl+D, Ctrl+A, ← → nudge.',
      '• Several items selected: drag the bracket ends in the ruler to stretch / squeeze them in time. Alt = no snap.',
      '• Sources: Internal plays the song; LTC listens to an audio input; MTC to MIDI; Art-Net to the network (grandMA, ChamSys, show control).',
    ].join('\n'))));
  }

  // ------------------------------------------------------------ every UI frame
  update() {
    if (!this.visible) return;
    const P = this.P, c = this.cfg;
    if (this.tcEl) this.tcEl.textContent = tcFormat(P.time, c.fps);
    if (this.tcEl) this.tcEl.classList.toggle('run', P.running);
    if (this.stEl) this.stEl.textContent = P.status;
    if (this.playBtn) this.playBtn.textContent = P.running ? '❚❚' : '▶';
    if (this.lvlEl) this.lvlEl.firstChild.style.width = Math.min(100, P.ltcLevel * 140) + '%';
    if (this._inspDirty) { this._inspDirty = false; this.renderInspector(); }
    // the selected song changed under us (external timecode moved to another song)
    const key = c.sel + '|' + c.songs.length;
    if (key !== this.builtKey) { this.builtKey = key; if (this._built) this.build(); this._built = true; }
    const s = this.song;
    if (!s || !this.cv) return;
    // keep the playhead in view while playing
    const lt = P.time - s.start;
    const vw = (this.cv.clientWidth || 800) / this.zoom;
    if (P.running && !this.drag && (lt > this.scroll + vw * 0.92 || lt < this.scroll)) this.scroll = Math.max(0, lt - vw * 0.1);
    this.drawTop(s, lt);
    this.drawLanes(s, lt);
  }

  sizeCanvas(cv, hgt) {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(10, cv.clientWidth), hh = hgt ?? Math.max(10, cv.clientHeight);
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(hh * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(hh * dpr); }
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return [g, w, hh];
  }
  gridLines(g, s, w, y0, y1) {
    const z = this.zoom, beat = 60 / s.bpm;
    let step, strong;
    if (s.snap >= 2 || beat * z > 6) { step = beat; strong = 4; } else { step = [1, 2, 5, 10, 15, 30, 60].find((v) => v * z > 50) || 60; strong = 0; }
    const base = strong ? s.beat0 : 0;
    let i = Math.floor((this.scroll - base) / step);
    for (; ; i++) {
      const t = base + i * step, x = this.x(t);
      if (x > w) break;
      if (x < 0) continue;
      g.fillStyle = strong && i % strong === 0 ? '#ffffff22' : '#ffffff0d';
      g.fillRect(Math.round(x), y0, 1, y1 - y0);
    }
  }
  drawTop(s, lt) {
    const cv = this.topCv;
    const [g, w, hh] = this.sizeCanvas(cv, RULER + WAVE);
    g.fillStyle = '#0b0b0b'; g.fillRect(0, 0, w, hh);
    // ruler: timecode labels
    const c = this.cfg, z = this.zoom;
    const step = [1 / c.fps, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300].find((v) => v * z > 80) || 600;
    g.font = '10px system-ui, sans-serif'; g.textBaseline = 'top';
    for (let t = Math.floor(this.scroll / step) * step; this.x(t) < w; t += step) {
      const x = this.x(t); if (x < -1) continue;
      g.fillStyle = '#ffffff40'; g.fillRect(Math.round(x), RULER - 8, 1, 8);
      g.fillStyle = '#9a9a9a'; g.fillText(tcFormat(s.start + t, c.fps).slice(step < 1 ? 3 : 0, step < 1 ? 11 : 8), x + 3, 3);
    }
    g.fillStyle = '#2c2c2c'; g.fillRect(0, RULER - 1, w, 1);
    // waveform
    const W = this.P.waves.get(s.id);
    const y0 = RULER, mid = y0 + WAVE / 2, H = WAVE / 2 - 3;
    this.gridLines(g, s, w, y0, hh);
    if (W && W.peak) {
      const cols = W.peak.length;
      for (let x = 0; x < w; x++) {
        const t0 = this.t(x), t1 = this.t(x + 1);
        if (t1 < 0 || t0 > s.dur) continue;
        let a = Math.max(0, Math.floor(t0 * W.rate)), b = Math.min(cols, Math.max(a + 1, Math.ceil(t1 * W.rate)));
        let pk = 0, lo = 0, md = 0, hi = 0;
        for (let i = a; i < b; i++) { if (W.peak[i] > pk) pk = W.peak[i]; if (W.low[i] > lo) lo = W.low[i]; if (W.mid[i] > md) md = W.mid[i]; if (W.high[i] > hi) hi = W.high[i]; }
        const past = t0 < lt;
        g.fillStyle = past ? '#3a3a3a' : '#2a2a2a'; g.fillRect(x, mid - pk * H, 1, pk * H * 2);
        g.fillStyle = past ? '#1d4fa8' : '#2f7bff'; g.fillRect(x, mid - lo * pk * H, 1, lo * pk * H * 2);
        g.fillStyle = past ? '#a8661d' : '#ffa53d'; g.fillRect(x, mid - md * pk * H * 0.7, 1, md * pk * H * 1.4);
        g.fillStyle = past ? '#9a9a9a' : '#ffffff'; g.fillRect(x, mid - hi * pk * H * 0.4, 1, hi * pk * H * 0.8);
      }
    } else {
      g.fillStyle = '#777'; g.fillText(W === 'error' ? 'Cannot read this audio file' : W === 'loading' ? 'Reading the waveform…' : (this.P.songUrl(s) ? '' : 'No audio file (the song plays as a silent clock)'), 8, y0 + 8);
    }
    // song end
    const xe = this.x(s.dur); if (xe < w) { g.fillStyle = '#000a'; g.fillRect(xe, 0, w - xe, hh); g.fillStyle = '#ff5c5c'; g.fillRect(xe, 0, 1, hh); }
    // selection bracket (stretch handles)
    const r = this.selRange();
    if (r && this.sel.size > 1) {
      const xa = this.x(r[0]), xb = this.x(r[1]);
      g.fillStyle = '#ffffff30'; g.fillRect(xa, 2, xb - xa, RULER - 6);
      g.fillStyle = '#fff'; g.fillRect(xa - 2, 2, 4, RULER - 6); g.fillRect(xb - 2, 2, 4, RULER - 6);
    }
    // playhead
    const xp = this.x(lt);
    g.fillStyle = '#ff3b3b'; g.fillRect(Math.round(xp) - 1, 0, 2, hh);
  }
  drawLanes(s, lt) {
    const cv = this.cv;
    const n = Math.max(1, s.tracks.length);
    const [g, w] = this.sizeCanvas(cv, n * ROW);
    g.fillStyle = '#0c0c0c'; g.fillRect(0, 0, w, n * ROW);
    s.tracks.forEach((t, row) => {
      const top = row * ROW;
      g.fillStyle = row % 2 ? '#111' : '#0e0e0e'; g.fillRect(0, top, w, ROW);
      if (t === this.selTrack) { g.fillStyle = '#ffffff08'; g.fillRect(0, top, w, ROW); }
    });
    this.gridLines(g, s, w, 0, n * ROW);
    s.tracks.forEach((t, row) => {
      const top = row * ROW;
      g.globalAlpha = t.on ? 1 : 0.35;
      if (this.isAuto(t)) {
        const ks = t.keys;
        const yv = (v) => top + 5 + (1 - v) * (ROW - 10);
        g.strokeStyle = COL.auto; g.lineWidth = 1.5; g.fillStyle = COL.auto + '22';
        if (ks.length) {
          g.beginPath();
          g.moveTo(0, yv(keyValue(ks, this.t(0))));
          for (const k of ks) { const x = this.x(k.t); if (x > -50 && x < w + 50) g.lineTo(x, yv(k.v)); }
          g.lineTo(w, yv(keyValue(ks, this.t(w))));
          g.stroke();
          g.lineTo(w, top + ROW); g.lineTo(0, top + ROW); g.closePath(); g.fill();
          for (const k of ks) {
            const x = this.x(k.t); if (x < -6 || x > w + 6) continue;
            g.fillStyle = this.sel.has(k) ? '#fff' : COL.auto;
            g.beginPath(); g.moveTo(x, yv(k.v) - 5); g.lineTo(x + 5, yv(k.v)); g.lineTo(x, yv(k.v) + 5); g.lineTo(x - 5, yv(k.v)); g.closePath(); g.fill();
          }
        }
      } else {
        const col = t.type === 'param' ? COL.cue : COL[t.type];
        for (const b of t.blocks) {
          const x0 = this.x(b.t), x1 = this.x(b.t + b.d);
          if (x1 < 0 || x0 > w) continue;
          const y0 = top + 4, hh = ROW - 8;
          const vh = t.type === 'param' ? Math.max(3, hh * b.v) : hh;
          g.fillStyle = col + '44'; g.fillRect(x0, y0, x1 - x0, hh);
          // body with the fades as slopes
          const fi = Math.min(b.d, b.fi) * this.zoom, fo = Math.min(b.d, b.fo) * this.zoom;
          g.fillStyle = col + 'cc';
          g.beginPath(); g.moveTo(x0, y0 + hh); g.lineTo(x0 + fi, y0 + hh - vh); g.lineTo(x1 - fo, y0 + hh - vh); g.lineTo(x1, y0 + hh); g.closePath(); g.fill();
          if (this.sel.has(b)) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.strokeRect(x0 + 1, y0 + 1, x1 - x0 - 2, hh - 2); }
          else { g.strokeStyle = col; g.lineWidth = 1; g.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0 - 1, hh - 1); }
          if (x1 - x0 > 40) { g.fillStyle = '#000c'; g.font = '10px system-ui, sans-serif'; g.textBaseline = 'top'; g.fillText(t.type === 'param' ? Math.round(b.v * 100) + '%' : t.type === 'bump' ? 'BUMP' : 'ON', x0 + 4, y0 + 3); }
        }
      }
      g.globalAlpha = 1;
      g.fillStyle = '#ffffff10'; g.fillRect(0, top + ROW - 1, w, 1);
    });
    // box selection
    const d = this.drag;
    if (d && d.mode === 'box') { g.strokeStyle = '#fff'; g.setLineDash([4, 3]); g.strokeRect(Math.min(d.x0, d.x1), Math.min(d.y0, d.y1), Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0)); g.setLineDash([]); }
    const xe = this.x(s.dur); if (xe < w) { g.fillStyle = '#000a'; g.fillRect(xe, 0, w - xe, n * ROW); }
    const xp = this.x(lt);
    g.fillStyle = '#ff3b3b'; g.fillRect(Math.round(xp) - 1, 0, 2, n * ROW);
  }
}

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const fmtDur = (d) => `${Math.floor(d / 60)}:${String(Math.floor(d % 60)).padStart(2, '0')}`;
