import { Steady } from './steady.js';
import { themeApply, themePicker } from './theme.js';
import { AudioEngine } from '../engine/audio.js';
import { Renderer } from '../engine/renderer.js';
import { Project, SCENE_SLOTS, PV_PRESETS } from '../engine/project.js';
import { Deck, Layer, MAX_NODES, Effect, BLEND_MODES, TRANS_MODES, SOURCE_TYPES, DEFAULT_SHADER, clipLabel, AUTO_ADVANCE } from '../engine/layers.js';
import { GENERATORS } from '../engine/generators.js';
import { EFFECTS, EFFECT_MAP } from '../engine/effects.js';
import { makeParams, animateAll, shownParam, SOUND_PARTS } from '../engine/params.js';
import { makeSlice, resampleSlice, trueSlice, makeMask, makeScreen, splitSlice, MAX_SCREENS, baseName, copyName, newName, newGroup, groupOf, tidyGroups } from '../engine/mapping.js';
import { Midi } from '../engine/midi.js';
import { isoKnob, h, select, field, paramControl, vFader, liveEl, updateLive, openPopover, closePopover, getPalettes, setPalettes, askFields, askText, askConfirm, askDelete } from './widgets.js';
import { setupCollapse } from './collapse.js';
import { setupDropdowns } from './dropdown.js';
import { soundBandUI } from './soundband-ui.js';
import { setupClaudeNotes, notesOnQuit } from './claude-notes.js';
import { renderKnobs } from './knobs.js';
import { ControlMap } from './control-map.js';
import { MappingEditor } from './mapping-editor.js';
import { AdvancedOutput } from './advanced-output.js';
import { NodeEditor } from './node-editor.js';
import { help, helpTop, setupHelp } from './help.js';
import { EmptyShow } from './empty-show.js';
import { CompNodes } from './comp-nodes.js';
import { TimecodePage } from './timecode-page.js';
import { TimecodePlayer } from '../engine/timecode.js';
import { playSplash, showUpdateOverlay } from './splash.js';
import { PATCH_PRESETS } from '../engine/nodes.js';
import { importModelFiles, IMPORT_EXTS } from '../engine/models-import.js';
import { addUserModel, userModels, renameUserModel, removeUserModel } from '../engine/models3d.js';
import { perf, perfInit, perfEvent, frameBegin, frameEnd, pBegin, pEnd, pTime, topParts, reportText, flush as perfFlush } from '../engine/perf.js';

const $ = (id) => document.getElementById(id);
import { CHANGELOG } from '../changelog.js';

themeApply();
const MONITORS = [['comp', 'COMPOSITION', 'The whole mix of layers and effects, before the mapping.'], ['input', 'INPUT', 'The composition with the part every mapping slice takes of it; the rest is dark.'], ['output', 'OUTPUT', 'The finished output after the mapping: what the projector gets.']];
const native = window.resonanceNative || null;
const steady = native?.gfxSteady ? new Steady((on) => native.gfxSteady(on)) : null; if (steady) perf.onSlow = (ms, cpu) => steady.slow(ms, cpu);
native?.gfxGet?.().then((g) => { perf.env = `Resonance ${g.version} · window drawing: ${g.active} · cards: ${g.cards} · displays: ${g.displays}`; }).catch(() => {});
const AUTOSAVE_KEY = 'resonance.autosave.v1';
const LAYER_SIZES = [[3840, 2160], [2560, 1440], [1920, 1080], [1280, 720], [960, 540], [640, 360], [2160, 3840], [1080, 1920], [720, 1280], [1080, 1350], [1080, 1080], [800, 800], [512, 512], [256, 256]];
const RESOLUTIONS = [[1280, 720], [1920, 1080], [2560, 1440], [3840, 2160], [1080, 1920], [1920, 1200], [1024, 768]];

// audio react for a bump button: ON / OFF toggle above it + what in the music presses it
const BUMP_SRC = [['beat', 'Beat'], ['bass', 'Bass'], ['mid', 'Mid'], ['high', 'High'], ['level', 'Level'], ...SOUND_PARTS.map(([k, l]) => ['p_' + k, l])];
function bumpAudioCtl(B) {
  const btn = h('button', { class: 'small bump-aud', title: 'Audio react: the music presses this bump (ON / OFF)' });
  const sel = h('select', { class: 'bump-src', title: 'What in the music presses the bump' }, ...BUMP_SRC.map(([v, l]) => h('option', { value: v }, l)));
  let last = B.bumpAudio || 'beat';
  const sync = () => { btn.textContent = B.bumpAudio ? '♪ ON' : '♪ OFF'; btn.classList.toggle('on', !!B.bumpAudio); sel.value = B.bumpAudio || last; sel.disabled = !B.bumpAudio; };
  btn.onclick = () => { B.bumpAudio = B.bumpAudio ? null : last; sync(); };
  sel.onchange = () => { last = sel.value; if (B.bumpAudio) B.bumpAudio = last; };
  sync();
  return h('div', { class: 'bump-audio' }, btn, sel);
}

class App {
  constructor() {
    this.audio = new AudioEngine();
    this.midi = new Midi();
    this.cmap = new ControlMap(this);
    // an untitled show that is still the old built-in demo starts empty (the stage then loops the logo)
    // a start of the program is always a new empty show (the stage loops the logo with START GAME); only a reload
    // of the page (graphics reset) brings the last state back from the autosave
    const qs = new URLSearchParams(location.search);
    this.recovered = qs.get('recover');
    this.fresh = !sessionStorage.getItem('resonance.reloading') && !this.recovered || qs.get('safe') === '1';
    sessionStorage.removeItem('resonance.reloading');
    if (this.fresh) { localStorage.removeItem('resonance.show'); localStorage.removeItem('resonance.showHash'); }
    this.project = (!this.fresh && this.loadAutosave()) || new Project();
    this.renderer = new Renderer($('gl'), this);
    this.renderer.setSize(this.project.resolution.w, this.project.resolution.h);
    perfInit(this.renderer.gl, native?.perfLog ? (txt) => native.perfLog(txt) : null, navigator.userAgent.match(/Electron\/[\d.]+|Chrome\/[\d.]+/g)?.join(' ') || '');
    native?.version?.().then((v) => (this.appVersion = v, perfEvent('info', 'Resonance ' + v, 0, true))).catch(() => {});
    // UI work that can block the page shows up in the performance log by name
    for (const k of ['renderInspector', 'renderLayers', 'renderMixer', 'openSettings', 'renderAll']) {
      if (typeof this[k] !== 'function') continue;
      const f = this[k].bind(this); this[k] = (...args) => pTime(k, () => f(...args));
    }
    // render quality is a per-computer setting, not part of the project
    this.quality = localStorage.getItem('resonance.quality') || 'auto';
    this.autoScale = { refresh: 60, low: 0, high: 0, holdUntil: 0 };
    // frame-rate limit: rendering more frames than this is wasted GPU/CPU (default 60)
    this.fpsCap = +(localStorage.getItem('resonance.fpsCap') || 60);
    this._nextT = 0; this._uiN = 0;
    if (this.quality !== 'auto') this.renderer.setScale(+this.quality);
    this.selectedUid = this.project.layers[0]?.uid || null;
    this.tab = 'comp';
    this.random = Math.random();
    this.beatInt = 0;
    this.lastPhase = 0;
    this.currentScene = -1;
    this.deckPv = new Set(); // layers (tid) whose small preview is on in the layer list
    this.fps = 0; this._fpsAcc = 0; this._fpsN = 0;
    this.errEls = new Map();
    this.topMeters = [];
    this.bandEls = {};
    this.audio.onBeat = () => { this.random = Math.random(); };

    this.mapEditor = new MappingEditor(this, $('ov-input'), $('ov-output'));
    this.mapEditor.selectedId = this.project.mapping.slices[0]?.id;
    this.advOut = new AdvancedOutput(this);
    this.onMappingSelect = () => { if (this.tab === 'map') this.renderInspector(); };
    this.compCtx = $('comp-preview').getContext('2d');
    this.nodeEditor = new NodeEditor(this);
    this.emptyShow = new EmptyShow(this, $('stage'));
    this.compNodes = new CompNodes(this);
    this.tc = new TimecodePlayer(this);
    this.tcPage = new TimecodePage(this);
    this.midi.onTimecode = (kind, d) => { if (this.project.timecode.source !== 'mtc') return; if (kind === 'qf') this.tc.mtc.quarter(d); else this.tc.mtc.sysex(d); };
    this.onAudioSourceChanged = (name) => { $('audio-label').textContent = name; const sel = $('audio-input'); if (sel) sel.value = ''; };
    if (this.project.timecode.source !== 'internal') setTimeout(() => this.tc.setSource(this.project.timecode.source), 1500);
    this.lastBeatCount = 0;

    this.setupAudioParams();
    this.setupTopbar();
    this.setupTabs();
    this.setupAudioBar();
    this.setupKeys();
    this.setupPreview();
    this.renderAll();
    this.layoutStage();
    this.setupCorner();
    new ResizeObserver(() => this.layoutStage()).observe($('stage'));
    if (this.renderer.gpuSoftware || this.renderer.gpuIntegrated) {
      setTimeout(() => this.toast((this.renderer.gpuSoftware ? 'Running on SOFTWARE rendering' : 'Running on integrated graphics') + ' (' + this.renderer.gpu.slice(0, 60) + '). Open Settings for how to switch to the dedicated GPU.', 9000), 4500);
    }

    this.midi.init().then(() => { $('midi-status').textContent = 'MIDI: ' + this.midi.status; });

    setInterval(() => this.autosave(), 5000);
    // the show: which file is open, unsaved marker, autosave into the file, a show double-clicked in Explorer
    this.autosaveSec = +(localStorage.getItem('resonance.autosaveSec') ?? 60);
    try { const sh = JSON.parse(localStorage.getItem('resonance.show') || 'null'); this.show = sh; } catch (_) { this.show = null; }
    this.savedHash = localStorage.getItem('resonance.showHash') || this._projHash();
    this.updateShowLabel(true);
    setInterval(() => this.updateShowLabel(), 1500);
    setInterval(() => { if (this.autosaveSec && (this._autoT = (this._autoT || 0) + 5) >= this.autosaveSec) { this._autoT = 0; this.autosaveShow(); } }, 5000);
    if (native?.shows) {
      native.shows.onOpenFile((p) => this.openShowPath(p));
      native.shows.pending().then((p) => { if (p) this.openShowPath(p); });
    }
    window.addEventListener('beforeunload', () => this.autosave());
    native?.onCloseRequest?.(() => this.quitRequest());
    // the GPU driver can reset the WebGL context (too heavy a frame, driver update, sleep...). Without this the
    // picture stays black for good: save and restart the page, the project comes back from the autosave.
    $('gl').addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.toast('The graphics card reset (frame too heavy?). Restarting the renderer…', 4000);
      this.autosave();
      sessionStorage.setItem('resonance.skipSplash', '1');
      sessionStorage.setItem('resonance.reloading', '1');
      setTimeout(() => location.reload(), 600);
    });
    if (this.recovered) {
      history.replaceState(null, '', location.pathname);
      setTimeout(() => this.toast(this.fresh ? 'Resonance crashed several times and restarted with an empty show (open your show again).' : `Resonance crashed (${this.recovered}) and restarted - your show was restored from the autosave.`, 7000), 800);
    }
    window.resonanceGetStream = () => this.getOutputStream();
    window.resonanceCrop = (id) => this.renderer.crop(id);
    this.setupPreviewCamera();
    document.addEventListener('fullscreenchange', () => setTimeout(() => this.layoutStage(), 50));

    this.last = performance.now() / 1000;
    requestAnimationFrame((t) => this.frame(t));
  }

  // 3D generators (Digital Face): drag the preview to turn the camera, wheel to zoom
  cameraTarget() {
    const isCam = (ch) => ch && ch.clip.type === 'generator' && GENERATORS.find((g) => g.id === ch.clip.genId)?.mouseCamera;
    if (isCam(this.layer)) return this.layer;
    const D = this.deck;
    const inDeck = D && D.channels.find((ch) => isCam(ch) && ch.params.opacity.value > 0);
    if (inDeck) return inDeck;
    for (const ch of this.project.allChannels()) if (isCam(ch)) return ch;
    return null;
  }
  setupPreviewCamera() {
    const cv = $('gl');
    let drag = null;
    cv.addEventListener('pointerdown', (e) => {
      if (this.tab === 'map' || e.button !== 0) return;
      const ch = this.cameraTarget();
      if (!ch) return;
      drag = { ch, x: e.clientX, y: e.clientY };
      cv.setPointerCapture(e.pointerId);
    });
    cv.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const sp = drag.ch.sourceParams, dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX; drag.y = e.clientY;
      const fine = e.shiftKey ? 0.25 : 1;
      if (sp.yaw) { let v = sp.yaw.value - (dx / 260) * fine; v = ((((v + 1) % 2) + 2) % 2) - 1; sp.yaw.value = v; }
      if (sp.pitch) sp.pitch.value = Math.max(-1, Math.min(1, sp.pitch.value + (dy / 300) * fine));
    });
    const up = () => { drag = null; };
    // double-click the preview: the 3D camera goes back to its start (turn, tilt, zoom)
    cv.addEventListener('dblclick', () => {
      if (this.tab === 'map') return;
      const ch = this.cameraTarget();
      if (!ch) return;
      for (const k of ['yaw', 'pitch', 'zoom']) { const p = ch.sourceParams[k]; if (p) { p.value = p.default; if (p.spd) p.spd.value = 0; } }
      this.toast('3D camera reset');
    });
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('lostpointercapture', up);
    cv.addEventListener('wheel', (e) => {
      if (this.tab === 'map') return;
      const ch = this.cameraTarget();
      if (!ch || !ch.sourceParams.zoom) return;
      e.preventDefault();
      const z = ch.sourceParams.zoom;
      z.value = Math.max(z.min, Math.min(z.max, z.value * Math.exp(-e.deltaY * 0.0012)));
    }, { passive: false });
  }

  // ------------------------------------------------------------ util
  toast(msg, ms = 2600) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => t.classList.add('hidden'), ms);
  }
  // the open layer; the project knows it too (effect knobs)
  get selectedUid() { return this._selUid; }
  set selectedUid(v) { this._selUid = v; this.project.focusUid = v; }
  get deck() { return this.project.layers.find((l) => l.uid === this.selectedUid) || this.project.layers[0] || null; }
  // the selected node of the selected layer (the node editor and the inspector work on it)
  // where a note for Claude was written: page, layer, node and its generator / clip
  noteContext() {
    const D = this.deck, ch = this.layer;
    const src = ch?.clip?.type === 'generator' ? GENERATORS.find((g) => g.id === ch.clip.genId)?.name : ch?.clip?.name;
    return [this.tab && `page ${this.tab}`, D && `layer "${D.name || ''}"`, ch && `node "${ch.name || ''}"${src ? ' (' + src + ')' : ''}`].filter(Boolean).join(' · ');
  }
  get layer() { return this.deck?.channel || null; }

  // ------------------------------------------------------------ loop
  frame(tms) {
    requestAnimationFrame((t) => this.frame(t));
    // frame pacing: render at most fpsCap frames per second (0 = display rate, still capped at 250).
    // While the window is hidden and nothing is sent out (output window / NDI), drop to ~8 fps.
    const idle = document.hidden && !this.anyOutWin() && !this.renderer.ndi.enabled;
    const cap = idle ? 8 : this.fpsCap || 250;
    const interval = 1000 / cap;
    if (tms < this._nextT - 1.5) return;
    this._nextT = Math.max(this._nextT + interval, tms + interval * 0.5); // keeps an even rhythm, no drift
    const gap = this._lastTms ? tms - this._lastTms : 16.7; this._lastTms = tms;
    frameBegin();
    try { this.tick(tms); } catch (e) { console.error(e); perfEvent('error', String(e?.message || e).slice(0, 200), 0, true); }
    frameEnd(gap);
  }

  tick(tms) {
    const now = tms / 1000;
    const rawDt = Math.max(0, now - this.last);
    const dt = Math.min(0.1, rawDt);
    this.last = now;
    const a = this.audio;
    const clockBeat = a.phase < this.lastPhase - 0.5;
    if (clockBeat) this.beatInt++;
    this.lastPhase = a.phase;
    const kick = a.beatCount !== this.lastBeatCount;
    this.lastBeatCount = a.beatCount;
    // a drum hit (kick / snare / hat) since the last frame
    const ph = a.partHits || {}, lh = this._lastHits || (this._lastHits = {});
    const partHit = {};
    for (const k of ['kick', 'snare', 'hat', 'ohat', 'perc', 'any', 'bassn', 'meln', 'voxn']) { partHit[k] = (ph[k] || 0) !== (lh[k] || 0); lh[k] = ph[k] || 0; }
    const dropHit = a.drop > (this.lastDrop || 0) + 0.5;
    this.lastDrop = a.drop;
    const m = { bass: a.bass, mid: a.mid, high: a.high, level: a.level, beat: a.beat, beats: this.beatInt + a.phase, random: this.random, clockBeat, kick,
      energy: a.energy, tone: a.tone, drop: a.drop, dropHit, parts: a.parts, partHit, band: this._bandFn || (this._bandFn = (lo, hi, part) => this.audio.bandLevel(lo, hi, part)) };
    this.syncAudioParams();
    this.project.stepTransition(dt);
    this.pvStep(dt);
    this.seqStep(dt);
    if (clockBeat || dropHit) this.autoAdvance(clockBeat, dropHit);

    if (this.tab === 'map') {
      const c = $('comp-preview');
      const dpr = Math.min(window.devicePixelRatio || 1, 2560 / Math.max(1, c.clientWidth, c.clientHeight));
      const w = Math.max(1, Math.round(c.clientWidth * dpr)), hh = Math.max(1, Math.round(c.clientHeight * dpr));
      if (c.width !== w || c.height !== hh) { c.width = w; c.height = hh; }
      // ~30 fps is plenty for the mapping preview
      this._cpFrame = (this._cpFrame || 0) + 1;
      this.renderer.compPreview = this._cpFrame % 2 || !c.offsetParent ? null : { w, h: hh, draw: (src, sy, sw, sh) => this.compCtx.drawImage(src, 0, sy, sw, sh, 0, 0, w, hh) };
    } else this.renderer.compPreview = null;
    // COMPOSITION / INPUT: the canvas itself shows the mix. Only while an output window streams the canvas (it needs the
    // finished output there) the mix is copied into a second canvas: that copy makes the browser wait for the graphics card.
    const mon = this.monOn(), direct = mon && !this.anyOutWin();
    if (direct !== !!this.renderer.monDirect) { this.renderer.monDirect = direct; document.body.classList.toggle('mon-direct', direct); this._monKey = null; this.placeGl(); }
    this.renderer.monView = mon && !direct ? this.monitorView() : null;
    if (direct && this.monMode === 'input') this.monOverlay();
    // preview screen (next to the output, or floating in the node editor while editing in preview)
    const pc = $('pv-canvas');
    if (pc.offsetParent && pc.clientWidth > 4) {
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.round(pc.clientWidth * dpr)), hh = Math.max(1, Math.round(pc.clientHeight * dpr));
      if (pc.width !== w || pc.height !== hh) { pc.width = w; pc.height = hh; }
      this.pvCtx ||= pc.getContext('2d');
      this.renderer.pvView = this._pvView || (this._pvView = { w, h: hh, draw: (src, sy, sw, sh) => this.pvCtx.drawImage(src, 0, sy, sw, sh, 0, 0, this._pvView.w, this._pvView.h) });
      this._pvView.w = w; this._pvView.h = hh;
    } else this.renderer.pvView = null;
    // small previews in the layer list
    const views = this._deckViews || (this._deckViews = []);
    views.length = 0;
    if (this.deckCanvas?.size) for (const [D, cv] of this.deckCanvas) {
      if (!cv.isConnected || !cv.offsetParent || !this.project.layers.includes(D)) continue;
      const w = Math.max(1, Math.round(cv.clientWidth)), hh = Math.max(1, Math.round(cv.clientHeight));
      if (cv.width !== w || cv.height !== hh) { cv.width = w; cv.height = hh; }
      const ctx = cv._ctx || (cv._ctx = cv.getContext('2d'));
      views.push({ D, cv, w, h: hh, draw: (src, sy, sw, sh) => ctx.drawImage(src, 0, sy, sw, sh, 0, 0, w, hh) });
    }
    this.nodeLayerView(views);
    this.renderer.deckViews = views;

    animateAll(dt, m.beats);
    try { this.tc.update(dt); } catch (e) { console.error(e); }
    try {
      this.renderer.render(this.project, a.values, m, dt, now);
    } catch (e) {
      console.error(e);
    }

    // UI: sliders, meters, editors refresh at ~30 fps; the picture itself runs at the full frame rate
    const uiFrame = (this._uiN = (this._uiN + 1) % (this.fps > 45 ? 2 : 1)) === 0;
    const uk = pBegin('UI refresh (sliders, meters, editors)');
    try { this.uiTick(a, uiFrame, rawDt, now); } finally { pEnd(uk); }
  }

  uiTick(a, uiFrame, rawDt, now) {
    if (uiFrame) updateLive();
    this._fpsAcc += rawDt; this._fpsN++;
    if (this._fpsAcc > 0.5) {
      this.fps = this._fpsN / this._fpsAcc; this._fpsAcc = 0; this._fpsN = 0;
      $('fps').textContent = this.fps.toFixed(0) + ' fps' + (this.renderer.scale < 0.999 ? ` · ${Math.round(this.renderer.scale * 100)}%` : '');
      $('fps').classList.toggle('warn', this.fps < 40);
      if (this.quality === 'auto') this.adaptQuality(now);
      this.pollSysStats();
      for (const l of this.project.allChannels()) { const el = this.errEls.get(l.uid); if (el) { el.textContent = l.error ? '⚠' : ''; el.title = l.error || ''; } }
    }
    $('beat-lamp').classList.toggle('on', a.beat > 0.6);
    if (!uiFrame) return;
    $('bpm').textContent = a.bpm.toFixed(1);
    this.drawAudio();
    if (this.tab === 'map') { this.mapEditor.draw(); this.advOut.step(); }
    if (this.tab === 'nodes') this.nodeEditor.update();
    if (this.tab === 'comp') this.compNodes.sync();
    if (this.tab === 'tc') this.tcPage.update();
    this.emptyShow.update();
  }

  // clips launch themselves on the beat grid (per layer setting)
  autoAdvance(clockBeat, dropHit) {
    let changed = false;
    const live = this.project.pvLive ? this.project.pvLive.layers.flatMap((d) => d.channels) : [];
    for (const L of [...this.project.allChannels(), ...live]) {
      const mode = L.autoAdvance || 0;
      if (!mode || L.clips.length < 2) continue;
      let go = false;
      if (mode === 5) go = dropHit;
      else if (clockBeat) { const every = [0, 4, 8, 16, 32, 0, 16][mode]; go = every > 0 && this.beatInt % every === 0; }
      if (!go) continue;
      const next = mode === 6 ? (L.activeClip + 1 + Math.floor(Math.random() * (L.clips.length - 1))) % L.clips.length : (L.activeClip + 1) % L.clips.length;
      L.launchClip(next);
      changed = true;
    }
    if (changed) { this.renderLayers(); this.renderMixer(); if (this.tab !== 'nodes') this.renderInspector(); }
  }

  // Auto quality: lower the internal render scale while frames are slow, raise it again when there is headroom
  adaptQuality(now) {
    const q = this.autoScale, r = this.renderer;
    q.refresh = Math.min(240, Math.max(q.refresh * 0.995, this.fps)); // ≈ reachable frame rate
    const goal = Math.min(q.refresh, this.fpsCap || 60, 60);
    const target = goal * 0.9;
    if (this.fps < target) { q.low++; q.high = 0; } else if (this.fps > goal * 0.96) { q.high++; q.low = 0; } else { q.low = 0; q.high = 0; }
    // no hunting: a step up that has to be taken back within a few seconds becomes a ceiling for a while
    // (60 s, then 2, 4, 8 min...). Every change re-allocates the render targets, so it must stay rare.
    if (q.low >= 2 && r.scale > 0.65) {
      if (q.climbAt && now - q.climbAt < 10) { q.backoff = Math.min(960, (q.backoff || 30) * 2); q.ceil = r.scale; q.ceilUntil = now + q.backoff; }
      r.setScale(Math.max(0.65, Math.round((r.scale - 0.1) * 20) / 20));
      q.low = 0; q.climbAt = 0; q.holdUntil = now + 8; // don't immediately climb back
    } else if (q.high >= 8 && r.scale < 1 && now > q.holdUntil) {
      const next = Math.min(1, Math.round((r.scale + 0.1) * 20) / 20); // auto never supersamples
      if (q.ceil && now < q.ceilUntil && next >= q.ceil - 0.001) { q.high = 0; return; }
      r.setScale(next);
      q.high = 0; q.climbAt = now;
    }
    if (q.ceil && now > q.ceilUntil + 600) { q.ceil = 0; q.backoff = 30; } // a long calm period forgets it
  }

  // pixel size picker for a layer (deck) or a node (channel): presets + custom W x H
  resSelect(obj, defLabel, promptLabel, title, done) {
    const rk = obj.res ? `${obj.res.w}x${obj.res.h}` : '';
    const opts = [['', defLabel], ...LAYER_SIZES.map(([w, hh]) => [`${w}x${hh}`, `${w} × ${hh}`]), ['custom', 'Custom…']];
    if (rk && !opts.some((o) => o[0] === rk)) opts.splice(1, 0, [rk, obj.res.w + ' × ' + obj.res.h]);
    return select(opts, rk, async (v) => {
      if (v === 'custom') {
        const cur = obj.res || { w: 1280, h: 720 };
        const r = await askFields(promptLabel + ' (pixels)', [{ label: 'Width', value: cur.w, type: 'number', min: 16, max: 7680, step: 1 }, { label: 'Height', value: cur.h, type: 'number', min: 16, max: 7680, step: 1 }]);
        if (r && +r[0] > 0 && +r[1] > 0) obj.res = { w: Math.max(16, Math.min(7680, Math.round(+r[0]))), h: Math.max(16, Math.min(7680, Math.round(+r[1]))) };
      } else if (!v) obj.res = null;
      else { const [w, hh] = v.split('x').map(Number); obj.res = { w, h: hh }; }
      done();
    }, { title });
  }

  setQuality(v) {
    this.quality = v;
    localStorage.setItem('resonance.quality', v);
    this.autoScale.holdUntil = 0;
    this.renderer.setScale(v === 'auto' ? 1 : +v);
  }

  // ------------------------------------------------------- PC resources next to the fps (CPU / RAM / GPU)
  pollSysStats() {
    const now = performance.now();
    if (this._sysBusy || now - (this._sysT || 0) < 1500) return;
    this._sysT = now;
    const el = $('sysres');
    const gb = (b) => (b / 1073741824).toFixed(1);
    const seg = (label, pct, extra) => `<b class="${pct >= 90 ? 'hot' : pct >= 70 ? 'warm' : ''}">${label} ${Math.round(pct)}%</b>${extra ? ' ' + extra : ''}`;
    if (!native?.sysStats) {
      const m = performance.memory;
      if (m) { el.innerHTML = `RAM ${(m.usedJSHeapSize / 1048576).toFixed(0)} MB`; el.title = 'JS memory of this page (CPU / GPU load: desktop app only)'; }
      return;
    }
    this._sysBusy = true;
    native.sysStats().then((s) => {
      const parts = [];
      if (s.cpu !== null) parts.push(seg('CPU', s.cpu));
      parts.push(seg('RAM', (s.ramUsed / s.ramTotal) * 100, `${gb(s.ramUsed)}/${gb(s.ramTotal)} GB`));
      if (s.gpu !== null) parts.push(seg('GPU', s.gpu, s.vram ? `${gb(s.vram)} GB` : ''));
      el.innerHTML = parts.join(' · ');
      if (s.gpuCards) perf.load = 'GPU load per card (whole PC / Resonance): ' + s.gpuCards.map((c) => `${c.load}% / ${c.app}%`).join(' · ') + ` · window ${innerWidth}x${innerHeight} at ${devicePixelRatio} · quality ${this.quality}, ${Math.round(this.renderer.scale * 100)}% · limit ${this.fpsCap} fps`;
      el.title = `CPU: whole PC (${s.cores} threads) · Resonance ${Math.round(s.appCpu)}%\nRAM: whole PC · Resonance ${gb(s.appMem)} GB` +
        (s.gpu !== null ? `\nGPU: 3D load of the graphics card Resonance uses the most · Resonance ${Math.round(s.gpuApp)}%, other programs ${Math.round(Math.max(0, s.gpu - s.gpuApp))}%${s.vram ? ' · video memory in use ' + gb(s.vram) + ' GB' : ''}` : native?.mac ? '' : '\nGPU: reading the graphics card counters (Windows)…');
    }).catch(() => {}).finally(() => { this._sysBusy = false; });
  }

  // ------------------------------------------------------- audio UI
  setupAudioParams() {
    const pa = this.project.audio;
    this.audioParams = makeParams([
      { key: 'gain', label: 'Gain', min: 0, max: 8, value: pa.gain },
      { key: 'smoothing', label: 'Smoothing', min: 0, max: 0.95, value: pa.smoothing },
      { key: 'bass', label: 'Bass sens', min: 0, max: 3, value: pa.sens.bass },
      { key: 'mid', label: 'Mid sens', min: 0, max: 3, value: pa.sens.mid },
      { key: 'high', label: 'High sens', min: 0, max: 3, value: pa.sens.high },
      { key: 'isoBass', label: 'Isolator BASS', min: -1, max: 1, value: pa.iso?.bass ?? 0 },
      { key: 'isoMid', label: 'Isolator MID', min: -1, max: 1, value: pa.iso?.mid ?? 0 },
      { key: 'isoHigh', label: 'Isolator HIGH', min: -1, max: 1, value: pa.iso?.high ?? 0 },
    ]);
    this.audio.agc = pa.agc;
    this.audio.ranges = pa.ranges; // the same object: edits on the spectrum are saved with the project
  }
  syncAudioParams() {
    const p = this.audioParams, a = this.audio, pa = this.project.audio;
    a.gain = pa.gain = p.gain.value;
    a.smoothing = pa.smoothing = p.smoothing.value;
    a.sensitivity.bass = pa.sens.bass = p.bass.value;
    a.sensitivity.mid = pa.sens.mid = p.mid.value;
    a.sensitivity.high = pa.sens.high = p.high.value;
    pa.iso = { bass: p.isoBass.value, mid: p.isoMid.value, high: p.isoHigh.value };
    const ik = pa.iso.bass + ',' + pa.iso.mid + ',' + pa.iso.high;
    if (ik !== this._isoKey || !a.isoGain !== !this._isoReady) { this._isoKey = ik; this._isoReady = !!a.isoGain; a.setIsolator(pa.iso); }
    pa.agc = a.agc;
  }

  async setupAudioBar() {
    const sel = $('audio-input');
    const refresh = async () => {
      const devs = await this.audio.listInputs();
      const cur = sel.value;
      sel.innerHTML = '';
      sel.append(h('option', { value: '' }, '— no input —'));
      sel.append(h('option', { value: '__system' }, native ? 'System audio (what you hear)' : 'Tab / system audio (share)'));
      for (const d of devs) sel.append(h('option', { value: d.id }, d.label));
      sel.value = cur;
    };
    await refresh();
    navigator.mediaDevices?.addEventListener?.('devicechange', refresh);
    sel.addEventListener('change', async () => {
      try {
        if (!sel.value) this.audio.stop();
        else if (sel.value === '__system') await this.audio.useSystemAudio();
        else await this.audio.useDevice(sel.value, sel.selectedOptions[0].textContent);
        await refresh();
        localStorage.setItem('resonance.audioInput', sel.value);
      } catch (e) {
        this.toast('Audio input failed: ' + e.message);
        sel.value = '';
      }
      $('audio-label').textContent = this.audio.inputLabel === 'None' ? '' : this.audio.inputLabel;
    });
    $('btn-audio-file').onclick = () => $('audio-file').click();
    $('audio-file').onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try { await this.audio.useFile(f); sel.value = ''; $('audio-label').textContent = f.name; } catch (err) { this.toast('Cannot play file: ' + err.message); }
      e.target.value = '';
    };
    // file transport: play / pause, mute (visuals keep reacting), scrub
    $('file-play').onclick = () => this.audio.toggleFilePlay();
    $('file-mute').onclick = () => { this.audio.setFileMuted(!this.audio.fileMuted); };
    const seek = $('file-seek');
    seek.addEventListener('input', () => { const el = this.audio.mediaEl; if (el && el.duration) { el.currentTime = (seek.value / 1000) * el.duration; } });
    seek.addEventListener('pointerdown', () => { this._seeking = true; });
    seek.addEventListener('pointerup', () => { this._seeking = false; });
    seek.addEventListener('keydown', (e) => e.stopPropagation());
    // restore previous device (needs a user gesture in browsers; Electron allows it)
    const prev = localStorage.getItem('resonance.audioInput');
    if (prev && native && prev !== '__system') {
      sel.value = prev;
      if (sel.value === prev) sel.dispatchEvent(new Event('change'));
    }

    const ctr = $('audio-controls');
    ctr.innerHTML = '';
    ctr.append(paramControl(this.audioParams.gain, this, { noMod: true, noAnim: true }), paramControl(this.audioParams.smoothing, this, { noMod: true, noAnim: true }));
    const agc = h('button', { class: 'toggle small' + (this.audio.agc ? ' on' : ''), title: 'Auto gain: normalise each band to its recent peak' }, 'AGC');
    agc.onclick = () => { this.audio.agc = !this.audio.agc; agc.classList.toggle('on', this.audio.agc); };
    ctr.append(agc);
    ctr.append(h('div', { class: 'iso', title: 'Isolator: turn a band down to kill it, up for +6 dB · double-click = reset' },
      isoKnob(this.audioParams.isoBass, this, 'BASS'), isoKnob(this.audioParams.isoMid, this, 'MID'), isoKnob(this.audioParams.isoHigh, this, 'HIGH')));

    const bands = $('bands');
    bands.innerHTML = '';
    this.bandEls = {};
    for (const [k, color] of [['bass', '#ffffff'], ['mid', '#cfcfcf'], ['high', '#a8a8a8'], ['level', '#8a8a8a']]) {
      const i = h('i', { style: `background:${color}` });
      const b = h('div', { class: 'b', title: k + (this.audioParams[k] ? ' — right-click to set sensitivity' : '') }, h('div', { class: 'bar' }, i), k.toUpperCase().slice(0, 4));
      if (this.audioParams[k]) b.addEventListener('contextmenu', (e) => { e.preventDefault(); openPopover(b, (pop) => pop.append(paramControl(this.audioParams[k], this, { noMod: true }))); });
      bands.append(b);
      this.bandEls[k] = i;
    }
    // instrument parts (drums are hits, the rest levels): any parameter can follow one (Audio → Kick, Vocals…)
    this.partEls = {};
    for (const [k, lb, tip] of [['kick', 'KICK', 'Kick drum hits'], ['snare', 'SNR', 'Snare / clap hits'], ['hat', 'HAT', 'Hi-hat hits'],
      ['bassline', 'BSL', 'Bass line (tonal bass)'], ['melody', 'MEL', 'Melody (tonal mids / highs)'], ['vocal', 'VOX', 'Vocals']]) {
      const i = h('i', { style: 'background:#9fd6ff' });
      bands.append(h('div', { class: 'b part', title: tip + ' — pick it as a parameter\'s audio source · right-click = sensitivity' }, h('div', { class: 'bar' }, i), lb));
      bands.lastChild.addEventListener('contextmenu', (e) => { e.preventDefault(); this.partSensMenu(e.currentTarget, k, tip); });
      this.partEls[k] = i;
    }
    this.setupBandEditor();
    const top = $('top-meters');
    top.innerHTML = '';
    this.topMeters = ['bass', 'mid', 'high'].map((k) => { const i = h('i'); top.append(h('div', { class: 'm', title: k }, i)); return [k, i]; });
  }

  // how easily the listener reports a part (drums: more hits / only the clear ones; the others: louder / quieter)
  partSensMenu(el, k, tip) {
    openPopover(el, (pop) => {
      const val = h('span', { class: 'dim' }), a = this.audio, show = (v) => { val.textContent = Math.round(v * 100) + ' %'; };
      const inp = h('input', { type: 'range', min: 0.3, max: 1.8, step: 0.01, value: a.partSens[k] ?? 1, oninput: (e) => { a.setPartSens(k, +e.target.value); show(+e.target.value); } });
      show(a.partSens[k] ?? 1);
      inp.ondblclick = () => { inp.value = 1; a.setPartSens(k, 1); show(1); };
      pop.append(h('div', { style: 'font-weight:700' }, tip), h('div', { class: 'group' }, 'Sensitivity', inp, val), help('Double-click = normal. Saved on this computer.'));
    });
  }
  // ---- band ranges drawn over the spectrum; drag a band's edges (or the band itself) to change its Hz range
  specX(f, W) { return (Math.log(f / 30) / Math.log(16000 / 30)) * W; }
  specF(x, W) { return 30 * Math.pow(16000 / 30, Math.min(1, Math.max(0, x / W))); }
  setupBandEditor() {
    const c = $('spectrum');
    if (c._bands) return;
    c._bands = true;
    const keys = ['bass', 'mid', 'high'];
    let drag = null;
    const hit = (e) => {
      const r = c.getBoundingClientRect(), x = e.clientX - r.left, W = r.width, R = this.audio.ranges;
      let best = null, bd = 7;
      for (const k of keys) for (const side of [0, 1]) { const d = Math.abs(this.specX(R[k][side], W) - x); if (d < bd) { bd = d; best = { k, side }; } }
      if (best) return best;
      for (const k of keys) { const x0 = this.specX(R[k][0], W), x1 = this.specX(R[k][1], W); if (x > x0 && x < x1) return { k, side: 2, f0: this.specF(x, W), r0: [...R[k]] }; }
      return null;
    };
    c.addEventListener('pointermove', (e) => {
      const r = c.getBoundingClientRect(), W = r.width;
      const f = this.specF(e.clientX - r.left, W);
      if (!drag) {
        const ht = hit(e);
        c.style.cursor = ht ? (ht.side === 2 ? 'grab' : 'ew-resize') : 'default';
        c.title = Math.round(f) + ' Hz · drag the edges of BASS / MID / HIGH to change their range · double-click = reset';
        return;
      }
      const R = this.audio.ranges[drag.k];
      if (drag.side === 2) {
        const k = f / drag.f0;
        let lo = drag.r0[0] * k, hi = drag.r0[1] * k;
        if (lo < 20) { hi *= 20 / lo; lo = 20; }
        if (hi > 16000) { lo *= 16000 / hi; hi = 16000; }
        R[0] = Math.round(lo); R[1] = Math.round(hi);
      } else if (drag.side === 0) R[0] = Math.round(Math.max(20, Math.min(f, R[1] - 10)));
      else R[1] = Math.round(Math.min(16000, Math.max(f, R[0] + 10)));
      this.toastBand(drag.k);
    });
    c.addEventListener('pointerdown', (e) => { drag = hit(e); if (drag) c.setPointerCapture(e.pointerId); });
    c.addEventListener('pointerup', () => { drag = null; });
    c.addEventListener('dblclick', () => { Object.assign(this.audio.ranges, { bass: [20, 150], mid: [150, 2000], high: [2000, 12000] }); this.toast('Band ranges reset'); });
  }
  toastBand(k) { const R = this.audio.ranges[k]; this.toast(`${k.toUpperCase()}: ${R[0]}–${R[1]} Hz`, 1200); }

  drawAudio() {
    const a = this.audio;
    const el = a.mediaEl;
    $('file-ctl').classList.toggle('hidden', !el);
    if (el) {
      const fmtT = (x) => (isFinite(x) ? Math.floor(x / 60) + ':' + String(Math.floor(x % 60)).padStart(2, '0') : '0:00');
      $('file-play').textContent = el.paused ? '▶' : '❚❚';
      $('file-mute').textContent = a.fileMuted ? '🔇' : '🔊';
      $('file-mute').classList.toggle('on', !!a.fileMuted);
      if (!this._seeking && el.duration) $('file-seek').value = Math.round((el.currentTime / el.duration) * 1000);
      $('file-time').textContent = fmtT(el.currentTime) + ' / ' + fmtT(el.duration);
    }
    for (const k in this.bandEls) this.bandEls[k].style.height = (a[k] * 100).toFixed(1) + '%';
    if (a.parts) for (const k in this.partEls) this.partEls[k].style.height = ((a.parts[k] || 0) * 100).toFixed(1) + '%';
    for (const [k, i] of this.topMeters) i.style.height = (a[k] * 100).toFixed(1) + '%';
    const c = $('spectrum');
    const dpr = window.devicePixelRatio || 1;
    const W = Math.round(c.clientWidth * dpr), H = Math.round(c.clientHeight * dpr);
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const g = c.getContext('2d');
    g.clearRect(0, 0, W, H);
    const n = a.spectrum.length, bw = W / n;
    for (let i = 0; i < n; i++) {
      const v = a.spectrum[i] / 255;
      g.fillStyle = `hsl(0, 0%, ${30 + v * 60}%)`;
      g.fillRect(i * bw, H - v * H, Math.ceil(bw), v * H);
    }
    // band ranges
    const cols = { bass: '255,255,255', mid: '200,200,200', high: '150,150,150' };
    g.font = `${10 * dpr}px 'Share Tech', sans-serif`;
    for (const k of ['bass', 'mid', 'high']) {
      const R = a.ranges[k], x0 = this.specX(R[0], W), x1 = this.specX(R[1], W);
      g.fillStyle = `rgba(${cols[k]},0.10)`; g.fillRect(x0, 0, x1 - x0, H);
      g.fillStyle = `rgba(${cols[k]},0.9)`; g.fillRect(x0, 0, Math.max(1, dpr), H); g.fillRect(x1 - Math.max(1, dpr), 0, Math.max(1, dpr), H);
      g.fillRect(x0, H - 3 * dpr * 1, (x1 - x0) * Math.min(1, a[k]), 3 * dpr);
      g.fillText(k.toUpperCase(), x0 + 3 * dpr, 10 * dpr);
    }
    g.strokeStyle = '#ffffff55';
    g.beginPath();
    for (let i = 0; i < n; i++) { const y = (a.wave[i] / 255) * H; i ? g.lineTo(i * bw, y) : g.moveTo(0, y); }
    g.stroke();
  }

  // ------------------------------------------------------- top bar
  setupTopbar() {
    $('btn-tap').onclick = () => { this.audio.tap(); $('btn-autobpm').classList.remove('on'); };
    this.cmap.bind($('btn-tap'), this.cmap.action('tap', 'Tap tempo', () => this.audio.tap()));
    this.cmap.bind($('btn-resync'), this.cmap.action('resync', 'Resync', () => this.audio.resync()));
    $('btn-tap').addEventListener('contextmenu', (e) => { e.preventDefault(); this.cmap.learnOnce(this.cmap.action('tap', 'Tap tempo')); });
    $('btn-midimap').onclick = () => this.cmap.setMode('midi');
    $('btn-keymap').onclick = () => this.cmap.setMode('key');
    $('btn-resync').onclick = () => { this.audio.resync(); this.beatInt = Math.ceil(this.beatInt); };
    $('btn-autobpm').onclick = () => { this.audio.bpmSource = 'auto'; $('btn-autobpm').classList.add('on'); };
    $('btn-new').onclick = () => this.newShow();
    $('btn-save').onclick = () => this.saveProject();
    $('btn-open').onclick = (e) => this.openShowsMenu(e.currentTarget);
    $('project-file').onchange = async (e) => {
      const f = e.target.files[0];
      if (f) this.loadProjectText(await f.text(), null, f.name.replace(/\.(rshow|json)$/i, ''));
      e.target.value = '';
    };
    $('btn-ndi').onclick = () => this.toggleNdi();
    $('btn-output').onclick = (e) => this.outputMenu(e.currentTarget);
    $('btn-settings').onclick = () => this.openSettings();
    $('fps').onclick = () => this.openPerf();
    $('fps').style.cursor = 'pointer'; $('fps').title = 'Performance: what each part costs, slow frames, log';
    $('modal-close').onclick = () => this.closeModal();
    $('modal').addEventListener('pointerdown', (e) => { if (e.target.id === 'modal') this.closeModal(); });

    if (native) {
      native.update.onStatus((s) => {
        const b = $('btn-update');
        if (s.status === 'available' || s.status === 'downloading') { b.classList.remove('hidden'); b.textContent = `Downloading update ${s.percent ?? 0}%`; b.onclick = null; }
        else if (s.status === 'download') { b.classList.remove('hidden'); b.textContent = `Download the update (v${s.version})`; b.onclick = () => native.update.install(); }
        else if (s.status === 'ready') { b.classList.remove('hidden'); b.textContent = `Restart to update (v${s.version})`; b.onclick = () => { this.autosave(); showUpdateOverlay(s.version); native.update.install(); }; }
        else if (s.status === 'error') { b.classList.add('hidden'); console.warn('update error', s.message); }
      });
      setInterval(() => this.pollNdi(), 2000);
    }
  }

  // ------------------------------------------------------------ NDI
  async toggleNdi() {
    const btn = $('btn-ndi');
    if (!native) { this.toast('NDI output needs the Resonance desktop app.'); return; }
    if (this.renderer.ndi.enabled) {
      this.renderer.ndiConfigure({ enabled: false });
      await native.ndi.stop();
      btn.classList.remove('on');
      $('ndi-status').textContent = '';
      return;
    }
    try {
      const st = await native.ndi.status();
      if (!st.available) { this.toast('NDI runtime not available: ' + (st.error || 'unknown')); return; }
      const nd = this.project.ndi;
      if (!this.ndiScreens().length) { this.toast('No screen has NDI switched on (Advanced Output)'); return; }
      let name = '';
      for (const [sc, nm] of this.ndiScreens()) { const got = await native.ndi.start(nm, sc.id); name ||= got; }
      this.renderer.ndiConfigure({ enabled: true, w: nd.w, h: nd.h, fps: nd.fps });
      this._ndiOn = new Set(this.ndiScreens().map(([sc]) => sc.id));
      if (this._ndiOn.size > 1) name += ` +${this._ndiOn.size - 1}`;
      btn.classList.add('on');
      $('ndi-status').textContent = name;
    } catch (e) {
      this.toast('NDI start failed: ' + e.message);
    }
  }
  // the screens that go out over NDI and the names of their sources (the first one has the name from Settings)
  ndiScreens() { return this.project.mapping.screens.map((sc, i) => [sc, this.project.ndi.name + (i ? ' ' + sc.name : '')]).filter(([sc]) => sc.ndi && sc.enabled); }
  // screens added, removed, renamed or switched while NDI is running
  async syncNdi() {
    if (!native || !this.renderer.ndi.enabled) return;
    const want = this.ndiScreens(), ids = new Set(want.map(([sc]) => sc.id)), old = this._ndiOn || new Set(); this._ndiOn = ids;
    try { for (const id of old) if (!ids.has(id)) await native.ndi.stop(id); for (const [sc, nm] of want) await native.ndi.start(nm, sc.id); } catch (e) { this.toast('NDI: ' + e.message); }
  }
  async pollNdi() {
    if (!this.renderer.ndi.enabled) return;
    const st = await native.ndi.status();
    $('ndi-status').textContent = `${this.project.ndi.name} · ${st.connections} rx`;
  }

  // ------------------------------------------------- output window
  getOutputStream() {
    if (!this.outStream) this.outStream = $('gl').captureStream(this.fpsCap || 60);
    return this.outStream;
  }
  // ---- output windows: one per screen
  outWinOf(id) { const w = this.outWins?.get(id); return w && !w.closed ? w : null; }
  anyOutWin() { if (this.outWins) for (const w of this.outWins.values()) if (!w.closed) return true; return false; }
  async outputMenu(anchor) {
    const displays = native ? await native.displays() : [], P = this.project.mapping, many = P.screens.length > 1;
    openPopover(anchor, (pop) => {
      pop.append(h('div', { style: 'font-weight:700' }, many ? 'Output windows' : 'Output window'));
      const go = (fn) => () => { closePopover(); fn(); };
      if (many && P.screens.some((s) => s.enabled && s.out)) pop.append(h('button', { class: 'accent', title: 'Every screen where it was shown last', onclick: go(() => this.openAllOutputs(displays)) }, 'Open all screens'));
      for (const sc of P.screens) {
        if (many) pop.append(h('div', { class: 'dim', style: 'margin-top:4px' }, sc.name + (sc.enabled ? '' : ' (off)')));
        for (const d of displays) pop.append(h('button', { class: sc.out?.display === d.id ? 'on' : '', onclick: go(() => this.openOutput(d.id, true, sc, d.label)) }, 'Fullscreen on ' + d.label));
        pop.append(h('button', { onclick: go(() => this.openOutput(null, false, sc)) }, 'Open as window'));
        if (this.outWinOf(sc.id)) pop.append(h('button', { class: 'danger', onclick: go(() => this.closeOutput(sc)) }, 'Close output'));
      }
      pop.append(helpTop('The output window shows the mapped result. ' + (many ? 'Every screen has a window of its own. ' : 'More projectors: add screens in Advanced Output. ') + 'NDI output works independently.' + (native ? '' : ' In the browser, double-click the window for fullscreen.')));
    });
  }
  openOutput(displayId, fullscreen, sc = this.project.mapping.screens[0], label = '') {
    let w = this.outWinOf(sc.id);
    if (!w) {
      const n = (this.outWins ||= new Map()).size;
      w = window.open('output.html?s=' + encodeURIComponent(sc.id), 'resonance-output-' + sc.id, `width=960,height=540,left=${60 + n * 40},top=${60 + n * 40}`);
      if (!w) { this.toast('Popup blocked: allow popups for the output window'); return; }
      this.outWins.set(sc.id, w);
    } else w.focus();
    sc.out = displayId != null ? { display: displayId, label } : { window: true };
    if (native && displayId != null) setTimeout(() => native.placeOutput(displayId, fullscreen, sc.id), 300);
    setTimeout(() => { if (this.tab === 'map') this.renderInspector(); }, 400);
  }
  closeOutput(sc) { this.outWinOf(sc.id)?.close(); this.outWins?.delete(sc.id); setTimeout(() => { if (this.tab === 'map') this.renderInspector(); }, 200); }
  openAllOutputs(displays) {
    for (const sc of this.project.mapping.screens) {
      if (!sc.enabled || !sc.out) continue;
      if (sc.out.window) { this.openOutput(null, false, sc); continue; }
      const d = displays.find((x) => x.id === sc.out.display);
      if (d) this.openOutput(d.id, true, sc, d.label); else this.toast(`${sc.name}: ${sc.out.label || 'its display'} is not connected`);
    }
  }

  // ---- screens (Mapping)
  // the canvas holds every screen: the monitor shows the part of the chosen one
  onOutputs() { this.placeGl(); this.layoutStage?.(); }
  placeGl() {
    if (this.renderer?.monDirect) { Object.assign($('gl').style, { visibility: '', width: '100%', height: '100%', left: '0', top: '0' }); return; }
    const c = this.renderer?.crop(this.project.mapping.screen.id), st = $('gl').style;
    $('gl').style.visibility = c ? '' : 'hidden'; if (!c) return;
    st.width = (c.W / c.w) * 100 + '%'; st.height = (c.H / c.h) * 100 + '%'; st.left = (-c.x / c.w) * 100 + '%'; st.top = (-c.y / c.h) * 100 + '%';
  }
  selectScreen(id) {
    const mp = this.project.mapping; mp.cur = id;
    this.mapEditor.selectedId = null; this.mapEditor.selMask = null; this.mapEditor.selPoint = -1; this.mapEditor.target = 'screen';
    this.screenUI(); this.placeGl(); this.layoutStage(); if (this.tab === 'map') this.renderInspector();
  }
  screenUI() {
    const mp = this.project.mapping, many = mp.screens.length > 1, lab = $('scr-label'), box = $('mon-screen');
    lab.innerHTML = ''; box.innerHTML = '';
    lab.append('OUTPUT (warp)'); if (!many) return;
    for (const sc of mp.screens) lab.append(h('button', { class: sc === mp.screen ? 'on' : '', onclick: () => this.selectScreen(sc.id) }, sc.name));
    box.append(select(mp.screens.map((sc) => [sc.id, sc.name]), mp.screen.id, (v) => this.selectScreen(v), { title: 'Which screen the monitor shows' }));
  }
  screensChanged() { this.project.mapping.version++; this.renderer.syncOutputs(); this.screenUI(); this.syncNdi(); this.renderInspector(); }
  screenAdd(from) {
    const mp = this.project.mapping, used = mp.screens.map((x) => x.id);
    if (used.length >= MAX_SCREENS) { this.toast(`At most ${MAX_SCREENS} screens`); return; }
    const j = from ? JSON.parse(JSON.stringify(from)) : { res: mp.screen.res };
    delete j.id; delete j.out; if (from) { j.name = copyName(from.name, this.project.mapping.screens.map((x) => x.name)); for (const s of j.slices) { delete s.pad; delete s.tid; } }
    const sc = makeScreen(j, used); mp.screens.push(sc); this.screensChanged(); this.selectScreen(sc.id);
  }
  async screenDelete(sc) {
    const mp = this.project.mapping;
    if (mp.screens.length < 2) { this.toast('The last screen cannot be deleted'); return; }
    if (!(await askDelete(`Delete "${sc.name}"?`, 'Its slices and masks go with it.'))) return;
    this.closeOutput(sc); mp.screens.splice(mp.screens.indexOf(sc), 1);
    this.selectScreen(mp.screens[0].id); this.screensChanged();
  }
  // sizes in pixels: presets or Custom… (any width × height)
  async askSize(title, cur) {
    const r = await askFields(title + ' (pixels)', [{ label: 'Width', value: cur.w, type: 'number', min: 16, max: 16384, step: 1 }, { label: 'Height', value: cur.h, type: 'number', min: 16, max: 16384, step: 1 }]);
    if (!r || !(+r[0] > 0) || !(+r[1] > 0)) return null;
    return { w: Math.max(16, Math.min(16384, Math.round(+r[0]))), h: Math.max(16, Math.min(16384, Math.round(+r[1]))) };
  }
  sizeSel(cur, first, onPick, more = []) {
    const opts = [...(first ? [first] : []), ...RESOLUTIONS.map(([w, hh]) => [`${w}x${hh}`, `${w} × ${hh}`]), ...more, ['custom', 'Custom…']];
    const val = cur ? `${cur.w}x${cur.h}` : first ? first[0] : '';
    if (cur && !opts.some((o) => o[0] === val)) opts.splice(first ? 1 : 0, 0, [val, `${cur.w} × ${cur.h}`]);
    return select(opts, val, onPick);
  }
  // the size of a screen; done() draws the page it was chosen on again
  screenSizeSel(sc, done) {
    const C = this.project.resolution;
    return this.sizeSel(sc.res, null, async (v) => {
      if (v === 'custom') { const r = await this.askSize(sc.name + ' size', sc.res); if (r) sc.res = r; }
      else if (v === 'comp') sc.res = { w: C.w, h: C.h };
      else { const [w, hh] = v.split('x').map(Number); sc.res = { w, h: hh }; }
      this.project.mapping.version++; this.renderer.syncOutputs(); this.layoutStage(); done();
    }, C.w === sc.res.w && C.h === sc.res.h ? [] : [['comp', `Take the composition size now (${C.w} × ${C.h})`]]);
  }

  // ---------------------------------------------------- project I/O
  autosave() {
    try { localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(this.project.toJSON())); } catch (_) {}
    try { if (this.savedHash) localStorage.setItem('resonance.showHash', this.savedHash); } catch (_) {}
  }
  loadAutosave() {
    try {
      const s = localStorage.getItem(AUTOSAVE_KEY);
      return s ? Project.fromJSON(JSON.parse(s)) : null;
    } catch (e) {
      console.warn('autosave ignored', e);
      return null;
    }
  }
  // ---------------------------------------------------- shows: the whole session in one file
  // A show = the project + presets + session state (open tab, selected layer, audio input, fps cap, quality).
  // Desktop: .rshow files in Documents/Resonance/Shows, Recent list, Save / Save As, autosave into the show file.
  showJSON(pretty = true) {
    const j = this.project.toJSON();
    j.presets = { fx: fxPresets(), favs: fxFavs(), nodes: nodePresets(), palettes: getPalettes() };
    j.session = {
      tab: this.tab, layer: Math.max(0, this.project.layers.findIndex((d) => d.uid === this.selectedUid)),
      audioInput: localStorage.getItem('resonance.audioInput') || '', fpsCap: this.fpsCap, quality: this.quality,
    };
    return JSON.stringify(j, null, pretty ? 1 : 0);
  }
  _projHash() { const t = JSON.stringify(this.project.toJSON()); let h = 0; for (let i = 0; i < t.length; i += 7) h = (h * 31 + t.charCodeAt(i)) | 0; return t.length + ':' + h; }
  get showName() { return this.show?.name || 'Untitled show'; }
  setShow(path, name) {
    this.show = path || name ? { path: path || null, name: name || (path ? path.split(/[\\/]/).pop().replace(/\.(rshow|json)$/i, '') : 'Untitled show') } : null;
    this.savedHash = this._projHash();
    localStorage.setItem('resonance.show', JSON.stringify(this.show));
    this.updateShowLabel(true);
  }
  updateShowLabel(force) {
    const dirty = this._projHash() !== this.savedHash;
    if (!force && dirty === this._dirty) return;
    this._dirty = dirty;
    const el = $('show-name');
    if (el) { el.textContent = this.showName + (dirty ? ' •' : ''); el.title = (this.show?.path || 'Not saved yet') + (dirty ? '\nUnsaved changes' : '\nAll changes saved'); el.classList.toggle('dirty', dirty); }
    document.title = this.showName + (dirty ? ' •' : '') + ' — Resonance';
  }
  async saveProject(as = false) {
    const json = this.showJSON();
    if (!native?.shows) {
      const a = h('a', { href: URL.createObjectURL(new Blob([json], { type: 'application/json' })), download: this.showName.replace(/[\\/:*?"<>|]/g, '_') + '.rshow' });
      a.click(); this.setShow(null, this.showName); return true;
    }
    try {
      let p = !as && this.show?.path;
      if (p) await native.shows.write(p, json);
      else { p = await native.shows.saveAs(this.show?.name || 'My show', json); if (!p) return false; }
      this.setShow(p); this._baseText = { path: p, text: json };
      this.toast('Saved: ' + this.showName);
      return true;
    } catch (e) { this.toast('Save failed: ' + e.message, 6000); return false; }
  }
  // autosave into the show file (only when it has one and something changed)
  async autosaveShow() {
    if (!native?.shows || !this.show?.path || this.autosaveSec === 0) return;
    if (this._projHash() === this.savedHash) return;
    try { await native.shows.write(this.show.path, this.showJSON()); this.savedHash = this._projHash(); this.updateShowLabel(true); } catch (e) { console.warn('autosave', e); }
  }
  async confirmLeave() {
    if (this._projHash() === this.savedHash) return true;
    if (this.show?.path) return this.saveProject();
    const r = await askConfirm(`"${this.showName}" has unsaved changes`, 'Save it before you continue?',
      [{ label: 'Cancel', value: null }, { label: "Don't save", value: 'discard', kind: 'danger' }, { label: 'Save…', value: 'save', kind: 'primary' }]);
    if (r === 'save') return this.saveProject();
    return r === 'discard';
  }
  // START GAME on an empty show: the first layer with a node patch, opened on the Nodes page
  startGame() {
    const D = new Deck({ name: 'Layer 1', blend: 0,
      channels: [{ name: 'Node 1', clips: [{ type: 'patch', name: 'Patch', patch: JSON.parse(JSON.stringify(PATCH_PRESETS.Empty)) }] }] });
    this.project.layers.unshift(D);
    this.selectedUid = D.uid;
    this.renderAll();
    document.querySelector('.tab[data-tab="nodes"]')?.click();
    this.emptyShow.update();
  }
  // the window X: Save & Quit / Cancel
  async quitRequest() {
    if (this._quitOpen) return;
    this._quitOpen = true;
    if (!(await notesOnQuit())) { this._quitOpen = false; return; }
    const empty = !this.project.layers.length && !this.show?.path;
    const r = await askConfirm('Quit Resonance?', empty ? 'The show is empty, nothing to save.'
      : this.show?.path && this._projHash() === this.savedHash ? `"${this.showName}" is saved.` : `"${this.showName}" will be saved before Resonance closes.`,
      empty ? [{ label: 'Cancel', value: null }, { label: 'Quit', value: 'save', kind: 'primary' }]
        : [{ label: 'Cancel', value: null }, { label: 'Quit without saving', value: 'discard', kind: 'danger' }, { label: 'Save & Quit', value: 'save', kind: 'primary' }]);
    this._quitOpen = false;
    if (r === 'discard') {
      // undo what the timed autosave already wrote into the show file: put back the last saved / opened version
      const b = this._baseText;
      if (b && this.show?.path === b.path) { try { await native.shows.write(b.path, b.text); } catch (_) {} }
      this.autosaveSec = 0;
      native.quit(); return;
    }
    if (r !== 'save') return;
    // an empty untitled show has nothing to keep; otherwise save (untitled → Save As dialog; cancelled → stay)
    if (this.show?.path || this.project.layers.length) { if (this._projHash() !== this.savedHash || !this.show?.path) { if (!(await this.saveProject())) return; } }
    this.autosave();
    native.quit();
  }
  async newShow() {
    if (!(await this.confirmLeave())) return;
    this.setProject(new Project());
    this.setShow(null);
    this.toast('New show');
  }
  async openProject() {
    if (native?.shows) { if (!(await this.confirmLeave())) return; const r = await native.shows.openDialog(); if (r) this.loadProjectText(r.text, r.path); }
    else $('project-file').click();
  }
  async openShowPath(p) {
    if (!(await this.confirmLeave())) return;
    try { const r = await native.shows.read(p); if (this.loadProjectText(r.text, r.path)) this._baseText = { path: r.path, text: r.text }; } catch (e) { this.toast('Cannot open ' + p + ': ' + e.message, 7000); }
  }
  loadProjectText(t, path = null, name = null) {
    let j;
    try { j = JSON.parse(t); } catch (e) { this.toast('Cannot open: the file is not valid (' + e.message + ')', 7000); return false; }
    try {
      this.setProject(Project.fromJSON(j));
      const n = mergePresets(j.presets);
      this.applySession(j.session);
      this.setShow(path, name);
      this.toast('Opened: ' + this.showName + (n ? ` · ${n} preset(s) added` : ''));
      return true;
    } catch (e) { console.error(e); this.toast('Cannot open: ' + e.message, 7000); return false; }
  }
  applySession(s) {
    if (!s) return;
    if (s.fpsCap !== undefined) { this.fpsCap = s.fpsCap; localStorage.setItem('resonance.fpsCap', String(s.fpsCap)); }
    if (s.quality && s.quality !== this.quality && this.setQuality) this.setQuality(s.quality);
    const d = this.project.layers[s.layer || 0];
    if (d) { this.selectedUid = d.uid; this.renderAll(); }
    if (s.tab) document.querySelector(`.tab[data-tab="${s.tab}"]`)?.click();
    if (s.audioInput && s.audioInput !== localStorage.getItem('resonance.audioInput')) {
      const sel = $('audio-input');
      if (sel && [...sel.options].some((o) => o.value === s.audioInput)) { sel.value = s.audioInput; sel.dispatchEvent(new Event('change')); }
    }
  }
  // Open ▾: actions on the left, Recent shows and the Shows folder on the right
  async openShowsMenu(anchor) {
    const data = native?.shows ? await native.shows.list().catch(() => null) : null;
    const when = (t) => { if (!t) return ''; const d = new Date(t), now = new Date(); return d.toDateString() === now.toDateString() ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString(); };
    openPopover(anchor, (pop) => {
      pop.classList.add('shows-pop');
      const act = (label, key, fn, title) => h('button', { class: 'sp-act', title, onclick: () => { closePopover(); fn(); } }, h('span', {}, label), key ? h('span', { class: 'dim' }, key) : null);
      const auto = select([['30', 'every 30 s'], ['60', 'every 1 min'], ['300', 'every 5 min'], ['0', 'off']], String(this.autosaveSec), (v) => { this.autosaveSec = +v; localStorage.setItem('resonance.autosaveSec', v); });
      const left = h('div', { class: 'sp-left' },
        act('New show', '', () => this.newShow()),
        act('Open file…', 'Ctrl+O', () => this.openProject()),
        act('Save', 'Ctrl+S', () => this.saveProject()),
        act('Save as…', 'Ctrl+Shift+S', () => this.saveProject(true)),
        native?.shows ? act('Shows folder', '', () => native.shows.reveal(null), data?.dir || '') : null,
        native?.shows ? h('div', { class: 'sp-auto', title: 'Saves the open show into its file by itself (after the first Save)' }, h('span', { class: 'dim' }, 'Autosave'), auto) : null,
        h('div', { class: 'hint' }, this.show?.path ? 'Open: ' + this.show.path : 'This show is not saved to a file yet.'));
      const item = (r, canForget) => {
        const cur = this.show?.path && r.path === this.show.path;
        const x = canForget ? h('button', { class: 'icon small', title: 'Remove from Recent' }, '✕') : null;
        if (x) x.onclick = async (e) => { e.stopPropagation(); await native.shows.forget(r.path); it.remove(); };
        const it = h('div', { class: 'sp-item' + (cur ? ' cur' : '') + (r.exists === false ? ' missing' : ''), title: r.path + (r.exists === false ? '\n(file not found)' : '') },
          h('span', { class: 'sp-n' }, r.name), h('span', { class: 'sp-t dim' }, r.exists === false ? 'missing' : when(r.mtime || r.time)), x);
        it.onclick = () => { if (r.exists === false) return; closePopover(); this.openShowPath(r.path); };
        return it;
      };
      const right = h('div', { class: 'sp-right' });
      if (!data) right.append(h('div', { class: 'hint' }, 'Recent shows are available in the desktop app.'));
      else {
        right.append(h('div', { class: 'sp-h' }, 'Recent'));
        if (!data.recent.length) right.append(h('div', { class: 'hint' }, 'Nothing yet – saved and opened shows appear here.'));
        data.recent.slice(0, 12).forEach((r) => right.append(item(r, true)));
        const rec = new Set(data.recent.map((r) => r.path));
        const more = data.files.filter((f) => !rec.has(f.path));
        if (more.length) { right.append(h('div', { class: 'sp-h' }, 'Shows folder')); more.slice(0, 30).forEach((r) => right.append(item(r, false))); }
      }
      pop.append(h('div', { class: 'sp-wrap' }, left, right));
    });
  }
  setProject(p) {
    this.cmap.releaseAll();
    this.pvDrop(); this._madeFor = null;
    this.seqT = null;
    this.renderer.releaseSet(this.project.layers, this.project.masterEffects); this.renderer.releaseSet([], this.project.mapping.effects);
    this.project.dispose();
    this.project = p;
    this.tc.pause(); this.tc.active = null; this.tc.state.clear(); this.tc.setSource(p.timecode.source);
    if (this.tab === 'tc') this.tcPage.build();
    this.renderer.setSize(p.resolution.w, p.resolution.h);
    this.renderer.syncOutputs(p.mapping);
    this.layoutStage?.(); this.syncNdi();
    this.selectedUid = p.layers[0]?.uid || null;
    if (p.pvWork) { const w = p.pvWork; p.pvWork = null; this.pvEnter(w, true); }
    this.pvUI();
    this.mapEditor.selectedId = p.mapping.slices[0]?.id;
    for (const k in this.audioParams) this.audioParams[k].dispose();
    this.setupAudioParams();
    this.setupAudioBar();
    this.renderAll();
    this.layoutStage();
    this.autosave();
  }

  // ---------------------------------------------------- tabs/layout
  setupTabs() {
    for (const b of document.querySelectorAll('.tab')) {
      b.onclick = () => {
        this.tab = b.dataset.tab;
        document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === b));
        document.body.classList.toggle('mode-map', this.tab === 'map');
        document.body.classList.toggle('mode-nodes', this.tab === 'nodes');
        if (this.tab === 'nodes') this.nodeEditor.show(); else this.nodeEditor.hide();
        document.body.classList.toggle('mode-comp', this.tab === 'comp');
        document.body.classList.toggle('mode-tc', this.tab === 'tc');
        if (this.tab === 'tc') this.tcPage.show(); else this.tcPage.hide();
        if (this.tab === 'comp') this.compNodes.sync(true); else this.compNodes.hide();
        this.layoutStage();
        this.renderInspector();
      };
    }
  }
  // sequence mode: the layer open in the node editor is not the live one. It plays here only (its nodes and the
  // corner picture), the output keeps showing the live layer.
  stoppedDeck() {
    const P = this.project, D = this.deck;
    if (!P.seqOn || this.tab !== 'nodes' || !D) return null;
    const live = (P.layers.find((d) => d.tid === P.seqLive) || P.layers[0])?.tid;
    return D.tid === live || D.tid === P.seqFrom ? null : D;
  }
  nodeLayerView(views) {
    const D = this.stoppedDeck(), old = this._nlD;
    if (D !== old) {
      this._nlD = D;
      if (old) this._seqFree(old.tid);
      document.body.classList.toggle('nl-on', !!D);
      this.layoutStage();
    }
    if (!D) return;
    const nm = $('nl-name'); if (nm.textContent !== D.name) nm.textContent = D.name;
    const cv = $('nl-canvas'), dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(cv.clientWidth * dpr)), hh = Math.max(1, Math.round(cv.clientHeight * dpr));
    if (cv.width !== w || cv.height !== hh) { cv.width = w; cv.height = hh; }
    const ctx = this._nlCtx ||= cv.getContext('2d');
    views.push({ D, cv, big: true, w, h: hh, draw: (src, sy, sw, sh) => ctx.drawImage(src, 0, sy, sw, sh, 0, 0, w, hh) });
  }
  // the picture in the corner of the node editor: drag its top-left corner to make it bigger or smaller
  setupCorner() {
    this.cornerW = +(localStorage.getItem('resonance.cornerW') || 380);
    for (const id of ['pane-output', 'pane-preview', 'pane-layer']) {
      const g = h('div', { class: 'ne-size', title: 'Drag: bigger / smaller picture · double-click = normal size' });
      g.onpointerdown = (e) => {
        e.preventDefault(); e.stopPropagation(); g.setPointerCapture(e.pointerId); g.classList.add('drag');
        const right = $(id).getBoundingClientRect().right, bottom = $(id).getBoundingClientRect().bottom, { w, h: hh } = this.project.resolution;
        g.onpointermove = (ev) => { this.cornerW = Math.round(Math.max(right - ev.clientX, (bottom - ev.clientY - 8) * w / hh)); this.layoutStage(); };
        g.onpointerup = g.onpointercancel = () => { g.onpointermove = null; g.classList.remove('drag'); this.cornerW = this._cornerNow; localStorage.setItem('resonance.cornerW', String(this.cornerW)); };
      };
      g.ondblclick = () => { this.cornerW = 380; localStorage.setItem('resonance.cornerW', '380'); this.layoutStage(); };
      $(id).append(g);
    }
    $('nl-go').onclick = () => { const D = this.stoppedDeck(); if (D) this.seqGo(D.tid); };
  }
  layoutStage() {
    const { w, h: hh } = this.project.resolution;
    const ar = w / hh, oar = this.project.outRes.w / this.project.outRes.h;
    if (this.tab === 'nodes') {
      const st = $('stage'), two = this._nlD || document.body.classList.contains('pvw-edit');
      const max = Math.min(st.clientWidth - (two ? 320 : 60), (st.clientHeight - 90) * ar), cw = Math.round(Math.max(200, Math.min(this.cornerW || 380, max)));
      this._cornerNow = cw;
      st.style.setProperty('--cw', cw + 'px');
      st.style.setProperty('--ch', Math.round((cw - 8) / ar + 8) + 'px');
    }
    // preview screen beside the output: the divider sets how the width is shared
    const pvOn = document.body.classList.contains('pvw-show') && this.tab === 'comp';
    const r = Math.max(0.15, Math.min(0.85, this.pvSplit ?? 0.5));
    $('pane-preview').style.flex = this.tab === 'comp' ? `${r} 1 0` : '';
    $('pane-output').style.flex = pvOn ? `${1 - r} 1 0` : '';
    for (const [pane, fit] of [['pane-input', 'fit-input'], ['pane-preview', 'fit-preview'], ['pane-output', 'fit-output'], ['pane-layer', 'fit-layer']]) {
      const p = $(pane);
      if (!p.offsetParent) continue;
      const head = pane === 'pane-preview' || pane === 'pane-layer' || (this.tab === 'comp' && pane === 'pane-output' && !document.fullscreenElement) ? 22 : 0;
      const pw = p.clientWidth - (getComputedStyle(p).position === 'absolute' ? 8 : 0);
      const ph = p.clientHeight - (this.tab === 'map' ? 16 : 0) - head - (getComputedStyle(p).position === 'absolute' ? 8 : 0);
      const a = fit === 'fit-output' && !this.monOn() ? oar : ar;
      let fw = pw, fh = pw / a;
      if (fh > ph) { fh = ph; fw = ph * a; }
      // Advanced Output: zoomed and moved
      const v = this.tab === 'map' && this.advOut?.z[fit === 'fit-input' ? 'in' : 'out']; if (v) { this.advOut.scaled(fit === 'fit-input' ? 'in' : 'out', fw); fw *= v.z; fh *= v.z; }
      $(fit).style.transform = v && (v.x || v.y) ? `translate(${v.x}px, ${v.y}px)` : '';
      $(fit).style.width = Math.floor(fw) + 'px';
      $(fit).style.height = Math.floor(fh) + 'px';
    }
  }

  setupKeys() {
    window.addEventListener('keydown', (e) => {
      if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
      if (!e.ctrlKey && !e.metaKey && !e.altKey && this.cmap.onKey(e, true)) return;
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) { e.preventDefault(); this.saveProject(e.shiftKey); return; }
      if ((e.ctrlKey || e.metaKey) && e.key === 'o') { e.preventDefault(); this.openProject(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 't' || e.key === 'T') this.audio.tap();
      if (e.code === 'Space' && this.audio.mediaEl) { e.preventDefault(); this.audio.toggleFilePlay(); }
      const n = parseInt(e.code.replace('Digit', ''), 10);
      if (n >= 1 && n <= SCENE_SLOTS) { if (e.shiftKey) this.storeScene(n - 1); else this.recallScene(n - 1); }
      if (e.key === 'Escape') { closePopover(); this.closeModal(); }
    });
    window.addEventListener('keyup', (e) => this.cmap.onKey(e, false));
    document.addEventListener('pointerdown', () => this.audio.ctx?.state === 'suspended' && this.audio.ctx.resume(), { capture: true });
  }

  // ----------------------------------------------------------- render
  renderAll() {
    this.renderLayers();
    this.renderMixer();
    this.renderInspector();
    this.renderGlobalFx();
    this.renderMaster();
    this.renderScenes();
  }

  renderMaster() {
    const m = $('master');
    m.innerHTML = '';
    for (const k of ['fade', 'brightness', 'speed']) m.append(paramControl(this.project.master[k], this));
  }

  renderScenes() {
    const box = $('scene-slots');
    box.innerHTML = '';
    this.project.scenes.forEach((s, i) => {
      const b = h('button', {
        class: 'scene' + (s ? ' filled' : '') + (i === this.currentScene ? ' cur' : ''),
        title: s ? `Recall scene ${i + 1} (${i + 1}) · Shift+click / right-click = overwrite` : `Empty · click or Shift+${i + 1} to store current state`,
      }, String(i + 1));
      b.onclick = (e) => { if (e.shiftKey || !s) this.storeScene(i); else this.recallScene(i); };
      b.oncontextmenu = (e) => { e.preventDefault(); this.storeScene(i); };
      this.cmap.bind(b, this.cmap.action('scene' + i, 'Scene ' + (i + 1), () => this.recallScene(i)));
      box.append(b);
    });
    const fade = $('scene-fade');
    fade.value = this.project.sceneFade;
    fade.onchange = () => { this.project.sceneFade = Math.max(0, +fade.value || 0); };
  }
  storeScene(i) { this.project.storeScene(i); this.currentScene = i; this.renderScenes(); this.toast(`Scene ${i + 1} stored`); }
  recallScene(i) {
    const r = this.project.recallScene(i, this.renderer);
    if (!r) return;
    this.currentScene = i;
    if (r === 'cut') { if (!this.project.layers.some((d) => d.uid === this.selectedUid)) this.selectedUid = this.project.layers[0]?.uid; }
    this.renderAll();
  }

  // ------------------------------------------------- preview / live
  // LIVE: every change goes straight to the output. PREVIEW: the layers are copied, the copy is what you edit
  // and it shows only on the preview screen; LIVE fades the copy onto the output over the transition time.
  setupPreview() {
    this.pvShowOn = localStorage.getItem('resonance.pvShow') !== '0';
    this.pvSplit = +(localStorage.getItem('resonance.pvSplit') || 0.5);
    this.pvPreset = -1;
    const mon = localStorage.getItem('resonance.monitor'); this.monMode = MONITORS.some((x) => x[0] === mon) ? mon : 'output';
    document.body.classList.toggle('mon-on', this.monMode !== 'output'); document.body.classList.toggle('mon-input', this.monMode === 'input');
    $('pv-show').onclick = () => { this.pvShowOn = !this.pvShowOn; localStorage.setItem('resonance.pvShow', this.pvShowOn ? '1' : '0'); this.pvUI(); this.layoutStage(); };
    $('pv-live').onclick = () => this.pvGo();
    $('pv-prev').onclick = () => this.pvEnter();
    $('pv-drop').onclick = () => this.pvDiscard();
    // preview cost (per computer, like render quality)
    const q = $('pv-q'), f = $('pv-fps');
    q.value = localStorage.getItem('resonance.pvQ') || '0.5';
    f.value = localStorage.getItem('resonance.pvFps') || '30';
    const apply = () => { this.renderer.pvQ = +q.value; this.renderer.pvFps = +f.value; localStorage.setItem('resonance.pvQ', q.value); localStorage.setItem('resonance.pvFps', f.value); };
    q.onchange = apply; f.onchange = apply; apply();
    const fade = $('pv-fade');
    fade.onchange = () => { this.project.pvFade = Math.max(0, Math.min(30, +fade.value || 0)); };
    // divider: drag to share the width between the preview and the output
    const sp = $('pv-split');
    sp.onpointerdown = (e) => {
      e.preventDefault(); sp.setPointerCapture(e.pointerId); sp.classList.add('drag');
      const a = $('pane-preview').getBoundingClientRect(), b = $('pane-output').getBoundingClientRect();
      const x0 = a.left, x1 = b.right;
      sp.onpointermove = (ev) => { this.pvSplit = Math.max(0.15, Math.min(0.85, (ev.clientX - x0) / Math.max(1, x1 - x0))); this.layoutStage(); };
      sp.onpointerup = () => { sp.onpointermove = null; sp.classList.remove('drag'); localStorage.setItem('resonance.pvSplit', String(this.pvSplit)); };
    };
    sp.ondblclick = () => { this.pvSplit = 0.5; localStorage.setItem('resonance.pvSplit', '0.5'); this.layoutStage(); };
    if (this.project.pvWork) { const w = this.project.pvWork; this.project.pvWork = null; this.pvEnter(w, true); }
    this.pvUI();
  }

  // the set being edited is replaced by a new one built from saved data; the selection keeps its place
  _pvReplace(data) {
    const P = this.project;
    const di = Math.max(0, P.layers.findIndex((d) => d.uid === this.selectedUid));
    const old = { layers: P.layers, masterEffects: P.masterEffects };
    P.layers = (data.layers || []).map((l) => new Deck(l));
    P.masterEffects = (data.masterEffects || []).filter((e) => EFFECT_MAP[e.fxId]).map((e) => new Effect(e.fxId, e));
    this.selectedUid = (P.layers[di] || P.layers[0])?.uid || null;
    return old;
  }
  _pvFree(set) {
    this.renderer.releaseSet(set.layers, set.masterEffects);
    set.layers.forEach((d) => d.dispose()); set.masterEffects.forEach((e) => e.dispose());
  }

  // start editing in preview (a copy of what is live), or load saved data (a preset) into the preview
  pvEnter(data, quiet) {
    const P = this.project;
    if (this.pvTake) this.pvFinish();
    if (!P.pvLive) {
      if (!data) data = P.setJSON();
      P.pvLive = { layers: P.layers, masterEffects: P.masterEffects };
      P.layers = []; P.masterEffects = [];
      this._pvReplace(data);
      if (!this.pvShowOn && this.tab === 'comp' && !quiet) { this.pvShowOn = true; localStorage.setItem('resonance.pvShow', '1'); }
    } else if (data) this._pvFree(this._pvReplace(data));
    else return;
    if (!quiet) { this.renderAll(); this.layoutStage(); }
    this.pvUI();
  }

  // LIVE: in preview, fade the preview onto the output (then it simply is the live show)
  pvGo() {
    const P = this.project;
    if (!P.pvLive || this.pvTake) return;
    this.pvTake = { t: 0, dur: P.pvFade };
    if (P.pvFade <= 0.001) this.pvFinish();
    this.pvUI();
  }
  pvStep(dt) {
    const tr = this.pvTake;
    if (!tr) return;
    tr.t = Math.min(1, tr.t + dt / Math.max(0.001, tr.dur));
    this.project.pvMix = tr.t * tr.t * (3 - 2 * tr.t);
    const bar = $('pv-live').querySelector('i');
    if (bar) bar.style.width = (tr.t * 100).toFixed(1) + '%';
    if (tr.t >= 1) this.pvFinish();
  }
  pvFinish() {
    const P = this.project;
    this.pvTake = null;
    P.pvMix = 0;
    if (!P.pvLive) return;
    const old = P.pvLive;
    P.pvLive = null;
    this._pvFree(old);
    this.pvUI();
  }
  // throw the preview away: the output never changed, editing goes back to it
  pvDiscard() {
    const P = this.project;
    if (!P.pvLive) return;
    this.pvTake = null; P.pvMix = 0;
    const di = Math.max(0, P.layers.findIndex((d) => d.uid === this.selectedUid));
    this._pvFree({ layers: P.layers, masterEffects: P.masterEffects });
    P.layers = P.pvLive.layers; P.masterEffects = P.pvLive.masterEffects;
    P.pvLive = null;
    this.selectedUid = (P.layers[di] || P.layers[0])?.uid || null;
    this.renderAll(); this.pvUI();
  }
  pvDrop() { this.pvTake = null; this.project.pvMix = 0; if (this.project.pvLive) { this._pvFree(this.project.pvLive); this.project.pvLive = null; } }

  // presets: what the preview shows, kept to load back into the preview later
  pvStore(i) {
    this.project.pvPresets[i] = { name: `Preset ${i + 1}`, ...this.project.setJSON() };
    this.pvPreset = i; this.pvUI(); this.toast(`Preview preset ${i + 1} stored`);
  }
  pvLoad(i) {
    const pr = this.project.pvPresets[i];
    if (!pr) { this.pvStore(i); return; }
    this.pvPreset = i;
    this.pvEnter(JSON.parse(JSON.stringify(pr)));
  }
  pvClear(i) { this.project.pvPresets[i] = null; if (this.pvPreset === i) this.pvPreset = -1; this.pvUI(); }

  // ---- what the monitor of the Composition page shows: the mix, the mix with what every slice takes of it, or the
  // finished output. Only the monitor changes; the output window, projector and NDI always get the output.
  monOn() { return this.tab === 'comp' && this.monMode !== 'output' && !document.fullscreenElement; }
  setMonitor(k) {
    this.monMode = k; localStorage.setItem('resonance.monitor', k);
    document.body.classList.toggle('mon-on', k !== 'output'); document.body.classList.toggle('mon-input', k === 'input');
    this._monKey = null; this.monUI(); this.layoutStage();
  }
  monUI() {
    const box = $('mon-tabs'); box.innerHTML = '';
    for (const [k, l, t] of MONITORS) {
      const b = h('button', { class: this.monMode === k ? 'on' : '', title: t + ' Changes only this monitor, never the real output.', onclick: () => this.setMonitor(k) }, l);
      this.cmap.bind(b, this.cmap.action('mon_' + k, 'Monitor: ' + l, () => this.setMonitor(k)));
      box.append(b);
    }
  }
  monitorView() {
    const c = $('mon-canvas'), r = c.getBoundingClientRect(), k = Math.min(2, devicePixelRatio || 1), w = Math.max(16, Math.round(r.width * k)), hh = Math.max(16, Math.round(r.height * k));
    if (c.width !== w || c.height !== hh) { c.width = w; c.height = hh; }
    return { w, h: hh, draw: (src, sy, sw, sh) => { const g = c.getContext('2d'); g.drawImage(src, 0, sy, sw, sh, 0, 0, w, hh); if (this.monMode === 'input') this.monSlices(g, w, hh, k); } };
  }
  // INPUT over the picture itself: drawn only when a slice or the size of the monitor has changed
  monOverlay() {
    const c = $('mon-canvas'), k = Math.min(2, devicePixelRatio || 1), w = Math.max(16, Math.round(c.clientWidth * k)), hh = Math.max(16, Math.round(c.clientHeight * k));
    const key = w + 'x' + hh + this.project.mapping.slices.map((s) => (s.enabled ? [s.name, s.input.x, s.input.y, s.input.w, s.input.h, s.mask?.invert, s.mask?.points] : 0)).join('|');
    if (key === this._monKey) return; this._monKey = key;
    c.width = w; c.height = hh; this.monSlices(c.getContext('2d'), w, hh, k);
  }
  // INPUT: the parts no slice takes are dark, every slice has its outline and name
  monSlices(g, w, hh, k) {
    const list = this.project.mapping.slices.filter((s) => s.enabled);
    const path = (s) => { const i = s.input, x = i.x * w, y = i.y * hh, p = new Path2D(); p.rect(x, y, i.w * w, i.h * hh); return p; };
    const poly = (s) => { if (!(s.mask?.points?.length >= 3)) return null; const p = new Path2D(); s.mask.points.forEach(([x, y], i) => (i ? p.lineTo(x * w, y * hh) : p.moveTo(x * w, y * hh))); p.closePath(); return p; };
    // the dark cover with the slices cut out of it
    const c = (this._monCover ||= document.createElement('canvas')); if (c.width !== w || c.height !== hh) { c.width = w; c.height = hh; }
    const o = c.getContext('2d'); o.globalCompositeOperation = 'source-over'; o.clearRect(0, 0, w, hh); o.fillStyle = 'rgba(0,0,0,.72)'; o.fillRect(0, 0, w, hh); o.globalCompositeOperation = 'destination-out'; o.fillStyle = '#000';
    for (const s of list) {
      o.save(); o.clip(path(s)); const m = poly(s);
      if (m) { if (s.mask.invert) { const all = new Path2D(); all.rect(0, 0, w, hh); all.addPath(m); o.fill(all, 'evenodd'); } else o.fill(m); } else o.fillRect(0, 0, w, hh);
      o.restore();
    }
    g.drawImage(c, 0, 0);
    g.font = `600 ${Math.round(11 * k)}px sans-serif`; g.textBaseline = 'top'; g.lineWidth = 1.5 * k;
    list.forEach((s, n) => {
      const col = `hsl(${(n * 67 + 190) % 360} 90% 65%)`; g.strokeStyle = col; g.stroke(path(s)); const m = poly(s); if (m) { g.setLineDash([5 * k, 4 * k]); g.stroke(m); g.setLineDash([]); }
      const x = Math.max(0, s.input.x) * w + 3 * k, y = Math.max(0, s.input.y) * hh + 3 * k, tw = g.measureText(s.name).width;
      g.fillStyle = 'rgba(0,0,0,.7)'; g.fillRect(x, y, tw + 8 * k, 16 * k); g.fillStyle = col; g.fillText(s.name, x + 4 * k, y + 3 * k);
    });
  }

  pvUI() {
    const P = this.project, edit = !!P.pvLive;
    document.body.classList.toggle('pvw-show', !!this.pvShowOn);
    document.body.classList.toggle('pvw-edit', edit);
    $('pv-show').classList.toggle('on', !!this.pvShowOn);
    $('pv-live').classList.toggle('on', !edit);
    $('pv-live').classList.toggle('ready', edit && !this.pvTake);
    $('pv-prev').classList.toggle('on', edit);
    const bar = $('pv-live').querySelector('i');
    if (bar && !this.pvTake) bar.style.width = '0';
    $('pv-live').title = edit ? `Take the preview LIVE (fades over ${P.pvFade} s)` : 'LIVE: changes go straight to the output';
    if (document.activeElement !== $('pv-fade')) $('pv-fade').value = P.pvFade;
    this.cmap.bind($('pv-live'), this.cmap.action('pvLive', 'Take preview LIVE', () => this.pvGo()));
    this.cmap.bind($('pv-prev'), this.cmap.action('pvPrev', 'Edit in PREVIEW', () => this.pvEnter()));
    this.monUI(); this.screenUI(); this.placeGl();
    const box = $('pv-presets');
    box.innerHTML = '';
    for (let i = 0; i < PV_PRESETS; i++) {
      const s = P.pvPresets[i];
      const b = h('button', {
        class: 'pvp' + (s ? ' filled' : '') + (i === this.pvPreset && edit ? ' cur' : ''),
        title: s ? `Load preset ${i + 1} into the preview · Shift+click / right-click = overwrite with the preview · Ctrl+click = clear` : `Empty · click = store what the preview shows`,
      }, String(i + 1));
      b.onclick = (e) => { if (e.ctrlKey || e.metaKey) this.pvClear(i); else if (e.shiftKey) this.pvStore(i); else this.pvLoad(i); };
      b.oncontextmenu = (e) => { e.preventDefault(); this.pvStore(i); };
      this.cmap.bind(b, this.cmap.action('pvp' + i, 'Preview preset ' + (i + 1), () => this.pvLoad(i)));
      box.append(b);
    }
  }

  // ---------------------------------------------------------- layers
  selectDeck(D) {
    if (this.selectedUid === D.uid) return;
    this.selectedUid = D.uid;
    this.renderLayers(); this.renderMixer(); this.renderInspector();
  }
  selectNode(D, ch) {
    const i = D.channels.indexOf(ch);
    if (i < 0) return;
    if (this.selectedUid === D.uid && D.selected === i) return;
    this.selectedUid = D.uid; D.selected = i;
    this.renderLayers(); this.renderMixer(); this.renderInspector();
  }

  renderLayers() {
    const box = $('layers');
    box.innerHTML = '';
    const layers = this.project.layers;
    $('btn-add-layer').onclick = () => {
      const D = new Deck({ name: 'Layer ' + (layers.length + 1), blend: layers.length ? 1 : 0,
        channels: [{ name: 'Node 1', clips: [{ type: 'generator', genId: GENERATORS[Math.floor(Math.random() * GENERATORS.length)].id, params: {} }] }] });
      if (this.project.seqOn) layers.push(D); else layers.unshift(D); // a sequence goes on downwards
      this.selectedUid = D.uid;
      this.renderAll();
    };
    this.deckCanvas = new Map();
    this._seqGapBar = null;
    const P = this.project;
    document.body.classList.toggle('seq-on', !!P.seqOn);
    $('btn-seq').classList.toggle('on', !!P.seqOn);
    $('btn-seq').onclick = () => this.seqToggle();
    $('btn-next').onclick = () => this.seqNext();
    this.cmap.bind($('btn-next'), this.cmap.action('seqNext', 'Next layer', () => this.seqNext()));
    const liveTid = P.seqOn ? (layers.find((d) => d.tid === P.seqLive) || layers[0])?.tid : null;
    const liveIdx = layers.findIndex((d) => d.tid === liveTid);
    layers.forEach((D, idx) => {
      const sel = D.uid === this.selectedUid;
      const vis = h('button', { class: 'icon vis' + (D.visible ? '' : ' off'), title: 'Show / hide layer' }, '👁');
      vis.onclick = (e) => { e.stopPropagation(); D.visible = !D.visible; vis.classList.toggle('off', !D.visible); };
      const solo = h('button', { class: 'icon solo' + (D.solo ? ' on' : ''), title: 'Solo' }, 'S');
      solo.onclick = (e) => { e.stopPropagation(); D.solo = !D.solo; solo.classList.toggle('on', D.solo); };
      const name = h('span', { class: 'name', title: 'Click = select · double-click = rename' }, D.name);
      name.ondblclick = async () => { const n = await askText('Layer name', D.name); if (n) { D.name = n; this.renderLayers(); this.renderMixer(); this.renderInspector(); } };
      this.cmap.bind(name, this.cmap.deck(D));
      const up = h('button', { class: 'icon', title: 'Move up', disabled: idx === 0 }, '▲');
      up.onclick = (e) => { e.stopPropagation(); [layers[idx - 1], layers[idx]] = [layers[idx], layers[idx - 1]]; this.renderLayers(); };
      const down = h('button', { class: 'icon', title: 'Move down', disabled: idx === layers.length - 1 }, '▼');
      down.onclick = (e) => { e.stopPropagation(); [layers[idx + 1], layers[idx]] = [layers[idx], layers[idx + 1]]; this.renderLayers(); };
      const dup = h('button', { class: 'icon', title: 'Duplicate layer' }, '⧉');
      dup.onclick = (e) => {
        e.stopPropagation();
        const j = JSON.parse(JSON.stringify(D.toJSON()));
        // buttons that work from anywhere (select, GO) stay on the original; the layer's own mappings are copied
        delete j.selKey; delete j.selMidi; delete j.goKey; delete j.goMidi;
        j.channels.forEach((c) => { delete c.selKey; delete c.selMidi; });
        // the copy's effects are new effects, its knobs point at them
        const ids = new Map();
        const noIds = (o) => { if (o.tid) { const id = o.tid[0] + Math.random().toString(36).slice(2, 12); ids.set(o.tid, id); o.tid = id; } o.effects?.forEach((e) => { const id = 'e' + Math.random().toString(36).slice(2, 12); ids.set(e.id, id); e.id = id; }); o.channels?.forEach(noIds); };
        j.knobs = [0, 1].map((g) => P.knobs.slots[g].map((pg, p) => pg.map((_, k) => { const s = P.knobSlot(k, g, p, D); return s && { ...s }; })));
        noIds(j);
        for (const g of j.knobs) for (const pg of g) pg.forEach((s, k) => { if (!s) return; const a = s.fx.split(':'), at = a.length > 1 ? 1 : 0; if (ids.has(a[at])) pg[k] = { fx: a.map((x, n) => (n === at ? ids.get(x) : x)).join(':'), k: s.k }; });   // (master, global effects: the same ones)
        const c = new Deck(j);
        c.name = D.name + ' copy';
        layers.splice(idx, 0, c);
        this.selectedUid = c.uid;
        this.renderAll();
      };
      const del = h('button', { class: 'icon danger', title: 'Delete layer' }, '✕');
      del.onclick = async (e) => {
        e.stopPropagation();
        if (!(await askDelete(`Delete layer "${D.name}"?`, `Its ${D.channels.length} node(s) are deleted too.`))) return;
        layers.splice(idx, 1);
        this.renderer.releaseDeck(D);
        D.dispose();
        if (sel) this.selectedUid = layers[0]?.uid || null;
        this.renderAll();
      };
      const res = D.res ? `${D.res.w}×${D.res.h}` : 'comp size';
      const isLive = P.seqOn && D.tid === liveTid, isOut = P.seqOn && D.tid === P.seqFrom;
      const badge = P.seqOn ? h('span', { class: 'badge ' + (isLive ? 'live' : isOut ? 'out' : 'off') }, isLive ? 'LIVE' : isOut ? 'OUT' : 'STOP') : null;
      // sequence: every layer has its own GO button, transition time and transition blend
      let goRow = null;
      if (P.seqOn) {
        const bar = h('i');
        const go = h('button', { class: 'go' + (isLive ? ' live' : idx === liveIdx + 1 ? ' next' : ''), title: isLive ? `"${D.name}" is on the output` : `Take "${D.name}" to the output: fades from the live layer over the time on the right` }, isLive ? '● LIVE' : '▶ GO', bar);
        if (isLive && this.seqT) this._seqGapBar = bar;
        go.onclick = (e) => { e.stopPropagation(); this.seqGo(D.tid); };
        this.cmap.bind(go, this.cmap.go(D));
        const tv = h('span', { class: 'tv' });
        const show = () => { tv.textContent = D.transIn < 0.05 ? 'cut' : D.transIn.toFixed(1) + ' s'; };
        // the slider is finer at the short end: 0 .. 30 s
        const t = h('input', { type: 'range', min: 0, max: 1, step: 0.001, value: Math.sqrt(D.transIn / 30), title: 'Transition time into this layer: 0 (cut) to 30 s · double-click = type it' });
        const setT = (v) => { D.transIn = Math.max(0, Math.min(30, Math.round(v * 10) / 10)); this._seqTwin(D, (d) => { d.transIn = D.transIn; }); show(); };
        t.oninput = () => setT(30 * t.value * t.value);
        t.ondblclick = tv.ondblclick = async (e) => { e.stopPropagation(); const n = await askText('Transition time (seconds)', String(D.transIn)); if (n && isFinite(+n.replace(',', '.'))) { setT(+n.replace(',', '.')); t.value = Math.sqrt(D.transIn / 30); } };
        const tm = select(TRANS_MODES.map(([k, b]) => [String(k), b]), String(D.transMode), (v) => { D.transMode = +v; this._seqTwin(D, (d) => { d.transMode = D.transMode; }); }, { title: 'How this layer comes in: a plain crossfade, or blended over the old one on the way (Screen, Difference…)' });
        goRow = h('div', { class: 'seq-go' }, go, t, tv, tm);
        goRow.onclick = (e) => e.stopPropagation();
        show();
      }
      const pvOn = this.deckPv.has(D.tid);
      const pvb = h('button', { class: 'icon pvb' + (pvOn ? ' on' : ''), title: 'Preview: a small low-quality picture of this layer (plays even while the layer is stopped)' }, '▣');
      pvb.onclick = (e) => { e.stopPropagation(); this.deckPvToggle(D); };
      const cv = pvOn ? h('canvas', { class: 'deck-pv' }) : null;
      if (cv) this.deckCanvas.set(D, cv);
      const chips = h('div', { class: 'node-chips' });
      D.channels.forEach((ch, ci) => {
        const bar = h('i');
        const chip = h('div', { class: 'nchip' + (sel && D.selected === ci ? ' on' : '') + (ch.visible ? '' : ' off'), title: ch.name + ' — ' + clipLabel(ch.clip) }, h('span', {}, ch.name), bar);
        liveEl(bar, () => { bar.style.width = (Math.min(1, ch.liveOpacity || 0) * 100).toFixed(0) + '%'; });
        chip.onclick = (e) => { e.stopPropagation(); this.selectNode(D, ch); };
        chips.append(chip);
      });
      const row = h('div', { class: 'layer' + (sel ? ' sel' : '') + (isLive ? ' is-live' : '') + (P.seqOn && !isLive && !isOut ? ' stopped' : '') },
        h('div', { class: 'row' }, vis, name, badge, pvb, solo, up, down, dup, del),
        cv,
        h('div', { class: 'meta dim' }, `${D.channels.length}/${MAX_NODES} nodes · ${res} · ${BLEND_MODES[D.blend]}`),
        h('div', { class: 'row', style: 'margin-top:4px' }, h('div', { class: 'op' }, paramControl(D.params.opacity, this))),
        goRow,
        chips);
      row.onclick = () => this.selectDeck(D);
      box.append(row);
    });
    if (!layers.length) box.append(h('div', { class: 'hint', style: 'padding:12px' }, 'No layers. Click "+ Layer".'));
  }

  // ------------------------------------------------- sequence mode
  // Only the live layer plays. NEXT LAYER / a GO button between layers fades to another layer over its
  // transition time; the layer that went out is then stopped and gives its GPU memory back.
  _seqSets() { const P = this.project; return P.pvLive ? [P.layers, P.pvLive.layers] : [P.layers]; }
  _seqTwin(D, fn) { for (const L of this._seqSets()) for (const d of L) if (d !== D && d.tid === D.tid) fn(d); }
  // free a stopped layer (in the output and the preview copy) unless it is live, going out or previewed
  _seqFree(tid) {
    const P = this.project;
    if (!P.seqOn || !tid || tid === P.seqLive || tid === P.seqFrom || this.deckPv.has(tid) || this.stoppedDeck()?.tid === tid) return;
    for (const L of this._seqSets()) for (const d of L) if (d.tid === tid) this.renderer.releaseDeck(d);
  }
  seqToggle() {
    const P = this.project;
    if (this.seqT) this.seqFinish();
    P.seqOn = !P.seqOn;
    if (P.seqOn) {
      const D = this.deck || P.layers[0];
      P.seqLive = D?.tid || null;
      for (const d of P.layers) this._seqFree(d.tid);
      this.toast('Sequence: only the live layer plays · NEXT LAYER fades to the next one');
    }
    this.renderLayers();
  }
  seqGo(tid) {
    const P = this.project;
    if (!P.seqOn) return;
    if (this.seqT && tid === P.seqFrom) {   // back to the layer that is still fading out: turn the fade around
      [P.seqFrom, P.seqLive] = [P.seqLive, P.seqFrom];
      this.seqT.t = 1 - this.seqT.t; P.seqMix = 1 - P.seqMix;
      const B = P.layers.find((d) => d.tid === tid); if (B) this.selectDeck(B);
      this.renderLayers();
      return;
    }
    if (this.seqT) this.seqFinish();
    const cur = (P.layers.find((d) => d.tid === P.seqLive) || P.layers[0])?.tid;
    if (!tid || tid === cur) return;
    const D = P.layers.find((d) => d.tid === tid);
    P.seqFrom = cur; P.seqLive = tid; P.seqMix = 0;
    this.seqT = { t: 0, dur: D?.transIn ?? 2 };
    if (D) this.selectDeck(D);   // the faders, knobs and MIDI now play the layer that goes on
    if (this.seqT.dur <= 0.001) this.seqFinish(); else this.renderLayers();
  }
  seqNext() {
    const P = this.project;
    if (!P.seqOn || !P.layers.length) return;
    const i = P.layers.findIndex((d) => d.tid === P.seqLive);
    const next = P.layers[(i < 0 ? 0 : i) + 1];
    if (!next) { this.toast('This is the last layer'); return; }
    this.seqGo(next.tid);
  }
  seqStep(dt) {
    const tr = this.seqT;
    if (!tr) return;
    tr.t = Math.min(1, tr.t + dt / Math.max(0.001, tr.dur));
    this.project.seqMix = tr.t * tr.t * (3 - 2 * tr.t);
    const w = (tr.t * 100).toFixed(1) + '%';
    const b = $('btn-next').querySelector('i'); if (b) b.style.width = w;
    if (this._seqGapBar) this._seqGapBar.style.width = w;
    if (tr.t >= 1) this.seqFinish();
  }
  seqFinish() {
    const P = this.project;
    const from = P.seqFrom;
    this.seqT = null; P.seqFrom = null; P.seqMix = 0;
    const b = $('btn-next').querySelector('i'); if (b) b.style.width = '0';
    this._seqFree(from);
    this.renderLayers();
  }
  deckPvToggle(D) {
    if (this.deckPv.has(D.tid)) { this.deckPv.delete(D.tid); this._seqFree(D.tid); }
    else this.deckPv.add(D.tid);
    this.renderLayers();
  }

  // ----------------------------------------------------------- mixer
  // bottom: one vertical fader + blend mode per node, and the bump buttons (piano keys) next to them
  renderKnobs() { renderKnobs(this); }
  renderMixer() {
    this.renderKnobs();
    const fb = $('faders'), bb = $('bumps');
    fb.innerHTML = ''; bb.innerHTML = '';
    const D = this.deck;
    const tt = $('mixer-title');
    tt.innerHTML = '';
    if (!D) { fb.append(h('div', { class: 'hint', style: 'padding:12px' }, 'Add a layer to mix nodes.')); return; }
    // two views: the 8 faders of the selected patch (nodes assigned on the Nodes page) or the layer's node mixer
    const P = this.layer?.patch;
    const patchMode = !!P && this.mixMode !== 'layer';
    const tab = (label, on, fn) => h('button', { class: 'mx-tab' + (on ? ' on' : ''), onclick: fn }, label);
    tt.append(tab('Layer · ' + D.name, !patchMode, () => { this.mixMode = 'layer'; this.renderMixer(); }));
    if (P) tt.append(tab('Patch faders · ' + this.layer.name, patchMode, () => { this.mixMode = 'patch'; this.renderMixer(); }));
    if (patchMode) { this.renderPatchMixer(P, fb, bb); return; }
    D.channels.forEach((ch, i) => {
      const sel = D.selected === i;
      const head = h('button', { class: 'mx-name' + (sel ? ' on' : ''), title: 'Select node · double-click = rename' }, `${i + 1} ${ch.name}`);
      head.onclick = () => this.selectNode(D, ch);
      head.ondblclick = async () => { const n = await askText('Node name', ch.name); if (n) { ch.name = n; this.renderLayers(); this.renderMixer(); this.renderInspector(); } };
      this.cmap.bind(head, this.cmap.node(D, ch));
      const blend = select(BLEND_MODES.map((b, k) => [String(k), b]), String(ch.blend), (v) => { ch.blend = +v; if (sel) this.renderInspector(); }, { title: 'Blend mode of this node over the nodes left of it', class: 'mx-blend' });
      const vis = h('button', { class: 'icon small vis' + (ch.visible ? '' : ' off'), title: 'Mute / unmute node' }, 'M');
      vis.onclick = () => { ch.visible = !ch.visible; vis.classList.toggle('off', !ch.visible); this.renderLayers(); };
      const rm = h('button', { class: 'icon small danger', title: 'Remove node', disabled: D.channels.length <= 1 }, '✕');
      rm.onclick = async () => {
        if (!(await askDelete(`Remove node "${ch.name}"?`, '', 'Remove'))) return;
        const c = D.removeChannel(i);
        if (c) { this.renderer.releaseLayer(c.uid); c.dispose(); }
        this.renderLayers(); this.renderMixer(); this.renderInspector();
      };
      const err = h('div', { class: 'mx-err', title: '' });
      this.errEls.set(ch.uid, err);
      const strip = h('div', { class: 'strip' + (sel ? ' sel' : '') + (ch.visible ? '' : ' muted') },
        head, h('div', { class: 'mx-clip dim', title: clipLabel(ch.clip) }, clipLabel(ch.clip)),
        vFader(ch.params.opacity, this, () => ch.liveOpacity), blend, h('div', { class: 'group', style: 'gap:3px' }, vis, rm), err);
      // selecting by touching a strip must not rebuild the mixer (that would break the fader drag)
      strip.addEventListener('pointerdown', () => {
        if (this.selectedUid === D.uid && D.selected === i) return;
        this.selectedUid = D.uid; D.selected = i;
        fb.querySelectorAll('.strip').forEach((s, k) => { s.classList.toggle('sel', k === i); s.querySelector('.mx-name')?.classList.toggle('on', k === i); });
        this.renderLayers(); this.renderInspector();
      });
      fb.append(strip);

      // bump button: held = 100 %, released = fades out over the release time
      const lvl = h('i');
      const pad = h('button', { class: 'bump', title: 'Hold = node at 100 % · release = fade out' }, h('span', { class: 'bn' }, String(i + 1)), h('span', { class: 'bt' }, ch.name), lvl);
      liveEl(lvl, () => { lvl.style.opacity = ch.bumpLevel.toFixed(2); pad.classList.toggle('held', ch.bumpHeld); });
      pad.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; pad.setPointerCapture(e.pointerId); ch.bumpHeld = true; });
      const off = () => { ch.bumpHeld = false; };
      pad.addEventListener('pointerup', off); pad.addEventListener('pointercancel', off); pad.addEventListener('lostpointercapture', off);
      pad.addEventListener('contextmenu', (e) => { e.preventDefault(); const t = this.cmap.bump(ch); if (e.shiftKey) this.cmap.clear(t); else this.cmap.learnOnce(t); });
      this.cmap.bind(pad, this.cmap.bump(ch));
      const rel = h('input', { type: 'number', min: 0, max: 10, step: 0.05, value: ch.bumpRelease, title: 'Release: seconds to fade out after letting go (0 = instant)',
        onchange: (e) => { ch.bumpRelease = Math.max(0, Math.min(10, +e.target.value || 0)); } });
      bb.append(h('div', { class: 'bump-cell' }, bumpAudioCtl(ch), pad, h('label', { class: 'rel' }, 'rel', rel, 's')));
    });
    if (D.channels.length < MAX_NODES) {
      const add = h('button', { class: 'strip add', title: 'Add a node to this layer (max ' + MAX_NODES + ')' }, '+', h('small', {}, 'Node'));
      add.onclick = () => this.addNodeMenu(add, D);
      fb.append(add);
    }
  }

  // 8 named faders of a node patch; each scales the nodes assigned to it (right-click a node on the Nodes page)
  renderPatchMixer(P, fb, bb) {
    P.faders.forEach((F, i) => {
      const nodes = P.faderNodes(i);
      const name = h('button', { class: 'mx-name' + (nodes.length ? ' on' : ''), title: 'Double-click = rename' }, `${i + 1} ${F.name}`);
      name.ondblclick = async () => { const n = await askText('Fader name', F.name); if (n) { F.rename(n); this.renderMixer(); this.nodeEditor.build?.(); } };
      const list = h('div', { class: 'mx-clip dim', title: nodes.map((n) => n.label).join(', ') || 'No nodes yet: right-click a node on the Nodes page → Fader ' + (i + 1) }, nodes.length ? nodes.length + ' node' + (nodes.length > 1 ? 's' : '') + ': ' + nodes.map((n) => n.label).join(', ') : '— empty —');
      const blend = select(BLEND_MODES.map((b, k) => [String(k), b]), String(F.blend || 0), (v) => { F.blend = +v; }, { title: 'How the nodes on this fader mix into Output (Normal, Add, Screen, Difference…)', class: 'mx-blend' });
      fb.append(h('div', { class: 'strip' + (nodes.length ? '' : ' muted') }, name, list, vFader(F.param, this, () => F.live), blend));
      const lvl = h('i');
      const pad = h('button', { class: 'bump', title: 'Hold = 100 % · release = fade out' }, h('span', { class: 'bn' }, String(i + 1)), h('span', { class: 'bt' }, F.name), lvl);
      liveEl(lvl, () => { lvl.style.opacity = F.bumpLevel.toFixed(2); pad.classList.toggle('held', F.bumpHeld); });
      pad.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; pad.setPointerCapture(e.pointerId); F.bumpHeld = true; });
      const off = () => { F.bumpHeld = false; };
      pad.addEventListener('pointerup', off); pad.addEventListener('pointercancel', off); pad.addEventListener('lostpointercapture', off);
      pad.addEventListener('contextmenu', (e) => { e.preventDefault(); const t = this.cmap.bump(F); if (e.shiftKey) this.cmap.clear(t); else this.cmap.learnOnce(t); });
      this.cmap.bind(pad, this.cmap.bump(F));
      const rel = h('input', { type: 'number', min: 0, max: 10, step: 0.05, value: F.bumpRelease, title: 'Release: seconds to fade out after letting go (0 = instant)',
        onchange: (e) => { F.bumpRelease = Math.max(0, Math.min(10, +e.target.value || 0)); } });
      bb.append(h('div', { class: 'bump-cell' }, bumpAudioCtl(F), pad, h('label', { class: 'rel' }, 'rel', rel, 's')));
    });
  }

  addNodeMenu(anchor, D) {
    const done = (desc) => {
      closePopover();
      const ch = D.addChannel(desc);
      if (!ch) return;
      ch.params.opacity.set(1);
      this.selectedUid = D.uid;
      this.renderLayers(); this.renderMixer(); this.renderInspector();
    };
    openPopover(anchor, (pop) => {
      pop.append(h('div', { style: 'font-weight:700' }, 'New node in ' + D.name),
        select([['', 'Generator…'], ...GENERATORS.map((g) => [g.id, g.name])], '', (v) => v && done({ type: 'generator', genId: v })),
        select([['', 'Node patch…'], ...Object.keys(PATCH_PRESETS).map((k) => [k, k === 'Empty' ? 'Empty patch' : 'Patch: ' + k])], '', (v) => v && done({ type: 'patch', name: v === 'Empty' ? 'Patch' : v, patch: JSON.parse(JSON.stringify(PATCH_PRESETS[v])) })),
        h('button', { onclick: () => done({ type: 'shader', name: 'GLSL', code: DEFAULT_SHADER }) }, 'Custom GLSL scene'),
        h('button', { onclick: () => { closePopover(); this.pickMedia('video', (d) => done(d)); } }, 'Video file…'),
        h('button', { onclick: () => { closePopover(); this.pickMedia('image', (d) => done(d)); } }, 'Image…'),
        h('button', { onclick: () => done({ type: 'camera', name: 'Camera' }) }, 'Camera / capture card'),
        h('button', { onclick: () => done({ type: 'ndi' }) }, 'NDI input'));
      const np = nodePresets();
      if (np.length) {
        pop.append(select([['', '★ Node preset…'], ...np.map((pr, i) => [String(i), pr.name])], '', (v) => {
          if (v === '') return;
          closePopover();
          if (D.channels.length >= MAX_NODES) return;
          const nd = JSON.parse(JSON.stringify(np[+v].data)); nd.effects?.forEach((e) => delete e.id);
          const ch = new Layer(nd);
          D.channels.push(ch); D.selected = D.channels.length - 1;
          this.selectedUid = D.uid;
          this.renderLayers(); this.renderMixer(); this.renderInspector();
        }));
      }
    });
  }

  addClipMenu(anchor, layer) {
    openPopover(anchor, (pop) => {
      pop.append(h('div', { style: 'font-weight:700' }, 'Add clip to ' + layer.name));
      const gens = select([['', 'Generator…'], ...GENERATORS.map((g) => [g.id, g.name])], '', (v) => {
        if (!v) return;
        closePopover();
        layer.addClip({ type: 'generator', genId: v });
        this.afterClipChange(layer);
      });
      pop.append(gens);
      const mk = (label, fn) => h('button', { onclick: () => { closePopover(); fn(); } }, label);
      pop.append(
        select([['', 'Node patch…'], ...Object.keys(PATCH_PRESETS).map((k) => [k, k === 'Empty' ? 'Empty patch' : 'Patch: ' + k])], '', (v) => {
          if (!v) return;
          closePopover();
          layer.addClip({ type: 'patch', name: v === 'Empty' ? 'Patch' : v, patch: JSON.parse(JSON.stringify(PATCH_PRESETS[v])) });
          this.afterClipChange(layer);
        }),
        mk('Custom GLSL scene', () => { layer.addClip({ type: 'shader', name: 'GLSL', code: DEFAULT_SHADER }); this.afterClipChange(layer); this.openShaderEditor(layer); }),
        mk('Video file…', () => this.pickMedia('video', (d) => { layer.addClip(d); this.afterClipChange(layer); })),
        mk('Image…', () => this.pickMedia('image', (d) => { layer.addClip(d); this.afterClipChange(layer); })),
        mk('Camera / capture card', () => { layer.addClip({ type: 'camera', name: 'Camera' }); this.afterClipChange(layer); }),
        mk('NDI input', () => { layer.addClip({ type: 'ndi' }); this.afterClipChange(layer); }),
      );
    });
  }
  afterClipChange() {
    this.renderLayers();
    this.renderMixer();
    this.renderInspector();
  }

  pickMedia(kind, cb) {
    const inp = $('media-file');
    inp.accept = kind === 'video' ? 'video/*' : 'image/*';
    inp.onchange = () => {
      const f = inp.files[0];
      inp.value = '';
      if (!f) return;
      const path = native?.pathForFile?.(f) || null;
      cb({ type: kind, name: f.name, path, url: path ? null : URL.createObjectURL(f) });
    };
    inp.click();
  }

  // effect chain editor (node, layer and global effects all use it)
  effectsEditor(list, rerender, hint) {
    const out = [];
    const addBtn = h('button', { class: 'fx-add', title: 'Add effect: search, favourites (★) and presets' }, '+ Add effect…');
    addBtn.onclick = () => this.effectPicker(addBtn, (id, preset) => {
      const fx = new Effect(id);
      if (preset) applyFxPreset(fx, preset);
      list.push(fx);
      rerender();
    });
    out.push(addBtn);
    list.forEach((fx, i) => {
      let card;
      const en = h('input', { type: 'checkbox', checked: fx.enabled, title: 'Enable', onchange: (e) => { fx.enabled = e.target.checked; card.classList.toggle('off', !fx.enabled); } });
      const up = h('button', { class: 'icon', disabled: i === 0, onclick: () => { [list[i - 1], list[i]] = [list[i], list[i - 1]]; rerender(); } }, '▲');
      const dn = h('button', { class: 'icon', disabled: i === list.length - 1, onclick: () => { [list[i + 1], list[i]] = [list[i], list[i + 1]]; rerender(); } }, '▼');
      const rm = h('button', { class: 'icon danger', onclick: () => { fx.dispose(); list.splice(i, 1); rerender(); } }, '✕');
      // audio react: ♪ ON / OFF in the header; when on, a row with source, depth and release
      const aud = h('button', { class: 'small fx-aud' + (fx.audio ? ' on' : ''), title: 'Audio react: the music sets how strong this effect is' }, fx.audio ? '♪ ON' : '♪ OFF');
      const audRow = h('div', { class: 'fx-audrow' });
      const buildAud = () => {
        audRow.innerHTML = '';
        audRow.style.display = fx.audio ? '' : 'none';
        if (!fx.audio) return;
        const meter = h('i');
        liveEl(meter, () => { meter.style.width = Math.round((fx.audioLevel || 0) * 100) + '%'; });
        audRow.append(
          select(BUMP_SRC, fx.audio, (v) => { fx.audio = v; }),
          h('label', { title: 'Depth: how much the effect drops between hits' }, 'depth', h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: fx.audioDepth, oninput: (e) => { fx.audioDepth = +e.target.value; } })),
          h('label', { title: 'Release: seconds to fade after a hit' }, 'rel', h('input', { type: 'number', min: 0, max: 5, step: 0.05, value: fx.audioRel, onchange: (e) => { fx.audioRel = Math.max(0, Math.min(5, +e.target.value || 0)); } }), 's'),
          h('span', { class: 'fx-audmeter' }, meter));
      };
      aud.onclick = () => { fx.audio = fx.audio ? null : (fx._lastAudio || 'beat'); if (fx.audio) fx._lastAudio = fx.audio; aud.textContent = fx.audio ? '♪ ON' : '♪ OFF'; aud.classList.toggle('on', !!fx.audio); buildAud(); };
      buildAud();
      card = h('div', { class: 'fx' + (fx.enabled ? '' : ' off') },
        h('div', { class: 'fx-head' }, en, h('span', { class: 't' }, fx.def.name), aud, this.fxPresetButton(fx, rerender), up, dn, rm),
        audRow,
        h('div', { class: 'fx-body' }, ...Object.values(fx.params).map((p) => paramControl(p, this)),
          ...(fx.def.texts || []).map((t) => h('label', { class: 'fx-text' }, h('span', {}, t.label),
            h('input', { type: 'text', value: fx.texts[t.key] ?? '', onkeydown: (e) => e.stopPropagation(), oninput: (e) => { fx.texts[t.key] = e.target.value; } })))));
      out.push(card);
    });
    if (hint) out.push(helpTop(hint));
    return out;
  }

  // effect picker: search box, favourites on top (click ★ to pin), saved presets listed under each effect
  effectPicker(anchor, pick) {
    openPopover(anchor, (pop) => {
      pop.classList.add('wide');
      const search = h('input', { type: 'text', placeholder: 'Search effects…' });
      const list = h('div', { class: 'fx-menu' });
      let first = null;
      const render = () => {
        list.innerHTML = '';
        first = null;
        const q = search.value.trim().toLowerCase();
        const favs = fxFavs();
        const presets = fxPresets();
        const match = (e) => !q || e.name.toLowerCase().includes(q) || e.id.includes(q) || (presets[e.id] || []).some((pr) => pr.name.toLowerCase().includes(q));
        const fav = EFFECTS.filter((e) => favs.includes(e.id) && match(e));
        const rest = EFFECTS.filter((e) => !favs.includes(e.id) && match(e)).sort((a, b) => a.name.localeCompare(b.name));
        const row = (e) => {
          const on = favs.includes(e.id);
          const star = h('span', { class: 'star' + (on ? ' on' : ''), title: on ? 'Remove from favourites' : 'Add to favourites' }, on ? '★' : '☆');
          star.onclick = (ev) => { ev.stopPropagation(); saveFavs(on ? favs.filter((x) => x !== e.id) : [...favs, e.id]); render(); };
          const item = h('div', { class: 'fx-item' }, star, h('span', { class: 'n' }, e.name));
          item.onclick = () => { closePopover(); pick(e.id); };
          first ||= () => { closePopover(); pick(e.id); };
          list.append(item);
          for (const pr of presets[e.id] || []) {
            const pi = h('div', { class: 'fx-item preset', title: 'Add ' + e.name + ' with this preset' }, h('span', { class: 'n' }, '↳ ' + pr.name));
            pi.onclick = () => { closePopover(); pick(e.id, pr); };
            list.append(pi);
          }
        };
        if (fav.length) { list.append(h('div', { class: 'ne-cat' }, '★ Favourites')); fav.forEach(row); }
        if (rest.length) { list.append(h('div', { class: 'ne-cat' }, fav.length ? 'All effects' : 'Effects')); rest.forEach(row); }
        if (!fav.length && !rest.length) list.append(h('div', { class: 'hint' }, 'No effect matches "' + q + '"'));
      };
      search.addEventListener('input', render);
      search.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && first) first(); if (e.key === 'Escape') closePopover(); });
      render();
      pop.append(search, list);
      setTimeout(() => search.focus(), 0);
    });
  }

  // P. on an effect card: apply / save / delete presets of this effect type
  fxPresetButton(fx, rerender) { return this.paramPresetButton(fx.fxId, fx.def.name, fx.params, rerender); }

  // P. button: presets of any parameter set (effect, generator, patch node …). storeKey groups them by type.
  paramPresetButton(storeKey, title, params, rerender) {
    const b = h('button', { class: 'small p-btn', title: 'Presets: ' + title }, 'P.');
    b.onclick = () => openPopover(b, (pop) => {
      const all = fxPresets();
      const mine = all[storeKey] || [];
      pop.append(h('div', { style: 'font-weight:700' }, title + ' presets'));
      if (!mine.length) pop.append(h('div', { class: 'hint' }, 'No presets yet.'));
      mine.forEach((pr, i) => {
        const del = h('button', { class: 'icon small danger', title: 'Delete preset' }, '✕');
        del.onclick = async (e) => { e.stopPropagation(); if (!(await askDelete(`Delete preset "${pr.name}"?`))) return; mine.splice(i, 1); all[storeKey] = mine; saveFxPresets(all); closePopover(); };
        const it = h('div', { class: 'fx-item' }, h('span', { class: 'n' }, pr.name), del);
        it.onclick = () => { applyFxPreset({ params }, pr); closePopover(); rerender?.(); };
        pop.append(it);
      });
      const name = h('input', { type: 'text', placeholder: 'Preset name' });
      const save = async () => {
        const n = name.value.trim();
        if (!n) { name.focus(); return; }
        const ps = {};
        for (const k in params) { const p = params[k]; ps[k] = { value: p.value, ...(p.mod.src !== 'none' ? { mod: { ...p.mod } } : {}), ...(p.spd && p.spd.value ? { spd: p.spd.value } : {}) }; }
        const k = mine.findIndex((x) => x.name === n);
        if (k >= 0) { if (!(await askConfirm(`Overwrite "${n}"?`, 'A preset with this name exists.', [{ label: 'Cancel', value: false }, { label: 'Overwrite', value: true, kind: 'danger' }]))) return; mine[k] = { name: n, params: ps }; } else mine.push({ name: n, params: ps });
        all[storeKey] = mine; saveFxPresets(all);
        closePopover(); this.toast(`Preset "${n}" saved (${title})`);
      };
      name.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') save(); });
      pop.append(h('div', { class: 'group' }, name, h('button', { onclick: save }, 'Save')),
        help('Saves the current settings (with modulation and speeds). Presets are kept on this computer and inside saved project files.'));
      setTimeout(() => name.focus(), 0);
    });
    return b;
  }

  // ☰ on the node section: save the whole node (source, clips, effects, mix) as a preset, load or delete presets
  nodePresetButton(D, ch) {
    const b = h('button', { class: 'small p-btn', title: 'Node presets: the whole node (source, clips, effects, mix)' }, 'P.');
    b.onclick = () => openPopover(b, (pop) => {
      pop.classList.add('wide');
      const all = nodePresets();
      pop.append(h('div', { style: 'font-weight:700' }, 'Node presets'));
      const search = h('input', { type: 'text', placeholder: 'Search presets…' });
      const list = h('div', { class: 'fx-menu' });
      const render = () => {
        list.innerHTML = '';
        const q = search.value.trim().toLowerCase();
        all.forEach((pr, i) => {
          if (q && !pr.name.toLowerCase().includes(q)) return;
          const del = h('button', { class: 'icon small danger', title: 'Delete preset' }, '✕');
          del.onclick = async (e) => { e.stopPropagation(); if (!(await askDelete(`Delete node preset "${pr.name}"?`))) return; all.splice(i, 1); saveNodePresets(all); render(); };
          const it = h('div', { class: 'fx-item', title: 'Replace this node with the preset (its bump / MIDI / key mappings stay)' }, h('span', { class: 'n' }, pr.name), del);
          it.onclick = () => {
            closePopover();
            const k = D.channels.indexOf(ch);
            if (k < 0) return;
            const data = JSON.parse(JSON.stringify(pr.data)); data.effects?.forEach((e) => delete e.id);
            Object.assign(data, { bumpKey: ch.bumpKey, bumpMidi: ch.bumpMidi, selKey: ch.selKey, selMidi: ch.selMidi });
            const nc = new Layer(data);
            D.channels[k] = nc;
            this.renderer.releaseLayer(ch.uid); ch.dispose();
            this.afterClipChange();
          };
          list.append(it);
        });
        if (!list.children.length) list.append(h('div', { class: 'hint' }, all.length ? 'No match.' : 'No node presets yet.'));
      };
      search.addEventListener('input', render);
      search.addEventListener('keydown', (e) => e.stopPropagation());
      render();
      const name = h('input', { type: 'text', placeholder: 'Preset name', value: ch.name });
      const save = async () => {
        const n = name.value.trim();
        if (!n) { name.focus(); return; }
        const data = JSON.parse(JSON.stringify(ch.toJSON()));
        delete data.bumpKey; delete data.bumpMidi; delete data.selKey; delete data.selMidi;
        data.name = n;
        const k = all.findIndex((x) => x.name === n);
        if (k >= 0) { if (!(await askConfirm(`Overwrite "${n}"?`, 'A preset with this name exists.', [{ label: 'Cancel', value: false }, { label: 'Overwrite', value: true, kind: 'danger' }]))) return; all[k] = { name: n, data }; } else all.push({ name: n, data });
        saveNodePresets(all);
        closePopover(); this.toast(`Node preset "${n}" saved`);
      };
      name.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') save(); });
      pop.append(search, list, h('div', { class: 'group' }, name, h('button', { onclick: save }, 'Save current')),
        help('A node preset keeps the source, all clips, effects, blend and fader. Use it here or in "+ Node" of the mixer. Presets are also stored in the project file when you Save.'));
    });
    return b;
  }

  renderGlobalFx() {
    const box = $('global-fx'), head = box.previousElementSibling; head.querySelector('.help')?.remove();
    box.innerHTML = '';
    box.append(...this.effectsEditor(this.project.masterEffects, () => this.renderGlobalFx(), 'Effects on the whole composition (all layers), before mapping and output.'));
  }

  // ------------------------------------------------------- inspector
  // drawn again after a change: the panel stays scrolled where it was (another page / layer / kind of thing starts at the top)
  renderInspector() {
    const box = $('inspector'), y = box.scrollTop, ed = this.mapEditor, key = this.tab + ':' + (this.tab === 'map' ? (ed.target === 'screen' || ed.target === 'mask' ? ed.target : 'slice') : this.tab === 'comp' ? this.selectedUid + ':' + this.deck?.channel?.uid : '');
    this.drawInspector(box);
    const same = key === this._inspKey; this._inspKey = key; box.scrollTop = same ? y : 0;
    if (same && y) requestAnimationFrame(() => { if (this._inspKey === key) box.scrollTop = y; });   // (sections folded a moment later)
  }
  drawInspector(box) {
    box.innerHTML = '';
    closePopover();
    if (this.tab === 'map') { this.renderMappingInspector(box); return; }
    if (this.tab === 'nodes') { this.nodeEditor.sync(); this.nodeEditor.renderInspector(box); return; }
    if (this.tab === 'tc') { this.tcPage.inspector(box); return; }
    const D = this.deck;
    if (!D) { box.append(h('div', { class: 'hint', style: 'padding:12px' }, 'Select a layer.')); return; }
    const l = D.channel;
    const c = l.clip;
    const sec = (title, ...body) => h('div', { class: 'sec' }, h('div', { class: 'sec-head' }, ...[].concat(title)), h('div', { class: 'sec-body' }, ...body));
    const re = () => this.renderInspector();

    // ---- layer settings
    const resSel = this.resSelect(D, `Composition (${this.project.resolution.w}×${this.project.resolution.h})`, 'Layer pixel size',
      'Pixel size the nodes of this layer render at. They adapt to it; the layer is fitted into the composition.', () => { this.renderLayers(); re(); });
    box.append(sec(['LAYER SETTINGS', h('span', { class: 'dim', style: 'flex:1' }, '· ' + D.name), this.paramPresetButton('layer', 'Layer transform', D.params, re)],
      field('Name', h('input', { type: 'text', value: D.name, onchange: (e) => { D.name = e.target.value || D.name; this.renderLayers(); this.renderMixer(); } })),
      field('Blend', select(BLEND_MODES.map((b, i) => [String(i), b]), String(D.blend), (v) => { D.blend = +v; this.renderLayers(); })),
      field('Pixel size', resSel),
      paramControl(D.params.opacity, this),
      h('b', {}, 'Position and size'), ...['x', 'y', 'scale', 'rotation'].map((k) => paramControl(D.params[k], this))));
    box.append(sec('LAYER EFFECTS', ...this.effectsEditor(D.effects, re, 'Run on the mix of all nodes of this layer.')));

    // ---- selected node
    const srcBody = [];
    const clips = h('div', { class: 'clips' });
    l.clips.forEach((cl, ci) => {
      const x = h('span', { class: 'x', title: 'Remove clip' }, '✕');
      x.onclick = (e) => { e.stopPropagation(); l.removeClip(ci); this.afterClipChange(); };
      const el = h('div', { class: 'clip' + (ci === l.activeClip ? ' on' : ''), title: clipLabel(cl) + ' — click to launch', style: clipStyle(cl) }, h('span', {}, clipLabel(cl)), l.clips.length > 1 ? x : null);
      el.onclick = () => { l.launchClip(ci); this.afterClipChange(); };
      clips.append(el);
    });
    const add = h('div', { class: 'clip add', title: 'Add clip' }, '+');
    add.onclick = () => this.addClipMenu(add, l);
    clips.append(add);
    srcBody.push(clips);
    srcBody.push(field('Type', select(SOURCE_TYPES, c.type, (v) => {
      const d = v === 'generator' ? { type: v, genId: 'plasma' } : v === 'shader' ? { type: v, name: 'GLSL', code: DEFAULT_SHADER } : v === 'patch' ? { type: v, name: 'Noise Lava', patch: JSON.parse(JSON.stringify(PATCH_PRESETS['Noise Lava'])) } : { type: v };
      if (v === 'video' || v === 'image') { this.pickMedia(v, (desc) => { l.setSource(desc); this.afterClipChange(); }); return; }
      l.setSource(d);
      this.afterClipChange();
    })));
    if (c.type === 'generator') {
      const gsel = select(GENERATORS.map((g) => [g.id, g.name]), c.genId, (v) => { l.setSource({ type: 'generator', genId: v }); this.afterClipChange(); });
      gsel.style.flex = '1'; gsel.style.minWidth = '0';
      srcBody.push(field('Generator', h('div', { style: 'display:flex;gap:4px;min-width:0' }, gsel,
        this.paramPresetButton('gen:' + c.genId, clipLabel(c), l.sourceParams, () => this.renderInspector()))));
    } else if (c.type === 'patch') {
      srcBody.push(h('button', { onclick: () => document.querySelector('.tab[data-tab=nodes]').click() }, 'Open node editor'));
    } else if (c.type === 'shader') {
      srcBody.push(field('Name', h('input', { type: 'text', value: c.name || 'GLSL', onchange: (e) => { c.name = e.target.value; this.renderMixer(); } })));
      srcBody.push(h('button', { onclick: () => this.openShaderEditor(l) }, 'Edit GLSL code…'));
    } else if (c.type === 'video' || c.type === 'image') {
      srcBody.push(field('File', h('span', { class: 'dim' }, c.name || '(none)')));
      srcBody.push(h('button', { onclick: () => this.pickMedia(c.type, (d) => { l.setSource(d); this.afterClipChange(); }) }, 'Choose file…'));
      if (!c.path && !native) srcBody.push(h('div', { class: 'hint' }, 'Browser version: media files must be re-selected after reload.'));
    } else if (c.type === 'camera') {
      const s = select([['', 'Default camera']], c.deviceId || '', (v) => { l.setSource({ type: 'camera', deviceId: v, name: s.selectedOptions[0].textContent }); this.afterClipChange(); });
      navigator.mediaDevices.enumerateDevices().then((ds) => {
        ds.filter((d) => d.kind === 'videoinput').forEach((d, i) => s.append(h('option', { value: d.deviceId }, d.label || 'Camera ' + (i + 1))));
        s.value = c.deviceId || '';
      });
      srcBody.push(field('Device', s));
    } else if (c.type === 'ndi') {
      if (!native) srcBody.push(h('div', { class: 'hint' }, 'NDI input is available in the desktop app.'));
      else {
        const s = select([[c.ndiSource ? JSON.stringify(c.ndiSource) : '', c.ndiSource ? c.ndiSource.name : '— choose source —']], c.ndiSource ? JSON.stringify(c.ndiSource) : '', (v) => {
          if (!v) return;
          l.setSource({ type: 'ndi', ndiSource: JSON.parse(v) });
          this.afterClipChange();
        });
        const find = h('button', {}, 'Find NDI sources');
        find.onclick = async () => {
          find.textContent = 'Searching…';
          const list = await native.ndi.find().catch(() => []);
          find.textContent = `Find NDI sources (${list.length})`;
          for (const src of list) s.append(h('option', { value: JSON.stringify(src) }, src.name));
        };
        srcBody.push(field('Source', s), find);
      }
    }
    if (l.clip.type !== 'patch') srcBody.push(soundBandUI(l, this, () => l));
    srcBody.push(field('Auto-advance clips', select(AUTO_ADVANCE.map(([v, t]) => [String(v), t]), String(l.autoAdvance || 0), (v) => { l.autoAdvance = +v; })));
    const gdef = c.type === 'generator' ? GENERATORS.find((g) => g.id === c.genId) : null;
    if (gdef && gdef.mouseCamera) {
      srcBody.push(h('div', { class: 'group' },
        h('button', { title: 'Every setting of this generator back to its default', onclick: async () => { if (!(await askConfirm('Reset all ' + gdef.name + ' settings?', 'Every setting goes back to its default.', [{ label: 'Cancel', value: false }, { label: 'Reset', value: true, kind: 'danger' }]))) return; for (const k in l.sourceParams) { const p = l.sourceParams[k]; p.value = p.default; p.mod = { ...p.mod, src: 'none' }; if (p.spd) p.spd.value = 0; } this.renderInspector(); } }, 'Reset'),
        h('button', { title: 'Preview fullscreen (Esc to leave). For the show use OUTPUT WINDOW.', onclick: () => $('pane-output').requestFullscreen?.() }, 'Fullscreen'),
        help('Drag the preview = rotate\nWheel = zoom\nDouble-click = reset')));
    }
    // long generator panels come in sections (click a title to fold it)
    let secBody = null, secName = null;
    this._secClosed = this._secClosed || new Set();
    let flat = false;
    for (const k in l.sourceParams) {
      const p = l.sourceParams[k];
      // only what belongs to the chosen 3D model (a hand gets tilt / motions, a body gets poses...)
      if (!shownParam(p, l.sourceParams)) continue;
      if (p.sec && p.sec !== secName) {
        secName = p.sec;
        const id = (p.look ? '' : gdef ? gdef.id : '') + ':' + p.sec;
        if (p.secFold && !(this._secSeen ||= new Set()).has(id)) { this._secSeen.add(id); this._secClosed.add(id); }   // Look sections start folded
        const open = !this._secClosed.has(id);
        secBody = h('div', { class: 'psec-body' + (open ? '' : ' hidden') });
        const head = h('div', { class: 'psec-head' }, (open ? '▾ ' : '▸ ') + p.sec);
        head.onclick = () => { const o = this._secClosed.has(id); if (o) this._secClosed.delete(id); else this._secClosed.add(id); secBody2.classList.toggle('hidden', !o); head.textContent = (o ? '▾ ' : '▸ ') + p.sec; };
        const secBody2 = secBody;
        srcBody.push(head, secBody);
      }
      if (!secBody && !flat) { flat = true; srcBody.push(h('b', {}, 'Parameters')); }
      const ctl = paramControl(p, this, k === 'model' ? { onchange: () => this.renderInspector() } : undefined);
      if (secBody) secBody.append(ctl); else srcBody.push(ctl);
    }
    const err = h('div', { class: 'err-line' }, l.error ? '⚠ ' + l.error.split('\n')[0] : '');
    srcBody.push(err);
    box.append(sec([`NODE ${D.selected + 1}`, h('span', { class: 'dim', style: 'flex:1' }, '· ' + l.name + ' · ' + clipLabel(c)), this.nodePresetButton(D, l)], ...srcBody));
    box.append(sec(['NODE MIX', h('span', { style: 'flex:1' }), this.paramPresetButton('mix', 'Node mix / transform', l.params, re)],
      field('Blend', select(BLEND_MODES.map((b, i) => [String(i), b]), String(l.blend), (v) => { l.blend = +v; this.renderMixer(); })),
      field('Black background', select([['1', 'Transparent'], ['0', 'Solid black']], l.keyBlack === false ? '0' : '1', (v) => { l.keyBlack = v === '1'; }, { title: 'Transparent: black parts of this node let the nodes / layers below show through' })),
      paramControl(l.params.opacity, this),
      field('Pixel size', this.resSelect(l, 'Same as the layer', 'Node pixel size', 'Pixel size this node (generator) renders at, e.g. 1920 × 1080 or a custom 400 × 900. It is fitted into the layer; Scale / Position move it.', re)),
      field('Bump release (s)', h('input', { type: 'number', min: 0, max: 10, step: 0.05, value: l.bumpRelease, onchange: (e) => { l.bumpRelease = Math.max(0, +e.target.value || 0); this.renderMixer(); } })),
      h('b', {}, 'Position and size'), ...['x', 'y', 'scale', 'rotation'].map((k) => paramControl(l.params[k], this))));
    box.append(sec('NODE SLICES', ...this.fitSection(l, re)));
    box.append(sec('NODE EFFECTS', ...this.effectsEditor(l.effects, re, 'Effects run top to bottom on this node, then it is mixed into the layer with its fader.')));
    box.firstElementChild?.querySelector('.sec-body')?.prepend(helpTop('"~" on a slider = audio/LFO modulation. Right-click a slider or bump = learn MIDI / key (Shift = clear). MIDI MAP / KEY MAP in the top bar maps everything.'));
  }

  // ---------------------------------------------------- shader editor
  openShaderEditor(layer) {
    const clip = layer.clip;
    if (clip.type !== 'shader') return;
    const ta = h('textarea', { class: 'code', spellcheck: 'false' });
    ta.value = clip.code || DEFAULT_SHADER;
    const status = h('div', { class: 'code-ok' }, 'Compiled ✓');
    let timer = null;
    const compile = () => {
      if (layer.clip !== clip) return;
      const err = this.renderer.tryCompileShader(ta.value);
      if (err) { status.className = 'code-err'; status.textContent = err.replace(/^Shader compile error \([^)]*\):\n?/, ''); return; }
      status.className = 'code-ok'; status.textContent = 'Compiled ✓ (live)';
      layer.setShaderCode(ta.value);
      layer.error = null;
      this.renderInspector();
    };
    ta.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(compile, 350); });
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') { e.preventDefault(); const s = ta.selectionStart; ta.setRangeText('  ', s, ta.selectionEnd, 'end'); }
      e.stopPropagation();
    });
    this.openModal('GLSL scene — ' + layer.name, [
      helpTop('Write a fragment shader; it recompiles as you type. Use "// @param name min max default" to create sliders (modulatable & MIDI-learnable). Available: uTime uRes uBass uMid uHigh uLevel uBeat uPhase, spec(x), wave(x), centered(), hsv(), pal(), noise(), fbm(), rot().'),
      ta, status,
    ]);
    ta.focus();
  }

  // ------------------------------------------------------- performance window (click the fps)
  openPerf() {
    const fmt = (v) => (v >= 10 ? v.toFixed(0) : v.toFixed(2));
    const head = h('div', { class: 'perf-head' });
    const table = h('div', { class: 'perf-table' });
    const hitches = h('div', { class: 'perf-list' });
    const events = h('div', { class: 'perf-list' });
    const bar = (v, max, cls) => h('span', { class: 'perf-bar ' + cls }, h('i', { style: `width:${Math.min(100, (v / Math.max(0.5, max)) * 100)}%` }));
    const draw = () => {
      if (!body.isConnected) { clearInterval(timer); return; }
      const F = perf.frame;
      head.innerHTML = '';
      head.append(h('b', {}, `${F.fps.toFixed(0)} fps`), ` · frame ${F.interval.toFixed(1)} ms · CPU ${F.cpu.toFixed(1)} ms`,
        perf.gpuOk ? ` · GPU ${F.gpu.toFixed(1)} ms` : ' · GPU time: not available on this driver', h('div', { class: 'dim' }, perf.gpuName || ''));
      const rows = topParts(30), max = Math.max(1, ...rows.map(([, s]) => Math.max(s.cpu, s.gpu)));
      table.innerHTML = '';
      table.append(h('div', { class: 'perf-row th' }, h('span', {}, 'Part of the frame'), h('span', {}, 'CPU ms'), h('span', {}, 'GPU ms')));
      for (const [k, st] of rows) table.append(h('div', { class: 'perf-row' }, h('span', { class: 'pn', title: k }, k),
        h('span', {}, bar(st.cpu, max, 'cpu'), fmt(st.cpu), h('em', {}, ' max ' + fmt(st.cpuMax))), h('span', {}, st.gpuN ? [bar(st.gpu, max, 'gpu'), fmt(st.gpu)] : '–')));
      hitches.innerHTML = '';
      const hl = perf.hitches.slice(-12).reverse();
      if (!hl.length) hitches.append(h('div', { class: 'dim' }, 'No slow frames so far.'));
      for (const x of hl) hitches.append(h('div', { class: 'perf-item' }, h('b', { class: x.ms > 250 ? 'hot' : 'warm' }, `${x.t}  ${x.ms} ms`),
        ` CPU ${x.cpu} · ${x.top.slice(0, 3).map(([l, m]) => `${l} ${m}`).join(', ')}`, x.ev.length ? h('div', { class: 'dim' }, x.ev.slice(0, 4).join(' | ')) : ''));
      events.innerHTML = '';
      const el = perf.events.filter((e) => e.kind !== 'alloc' || e.ms > 5).slice(-14).reverse();
      if (!el.length) events.append(h('div', { class: 'dim' }, 'Nothing yet.'));
      for (const e of el) events.append(h('div', { class: 'perf-item' }, h('b', {}, `${e.t} [${e.kind}]`), ' ' + e.text + (e.ms ? ` · ${e.ms} ms` : '')));
    };
    const copy = h('button', { onclick: async () => { try { await navigator.clipboard.writeText(reportText()); copy.textContent = 'Copied ✓'; } catch (_) { copy.textContent = 'Copy failed'; } setTimeout(() => (copy.textContent = 'Copy report'), 1500); } }, 'Copy report');
    const save = h('button', { onclick: () => { const t = reportText(); if (native?.perfSaveReport) native.perfSaveReport(t); else { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t], { type: 'text/plain' })); a.download = 'resonance-performance.txt'; a.click(); } } }, 'Save report…');
    const folder = native?.perfReveal ? h('button', { onclick: () => { perfFlush(); native.perfReveal(); } }, 'Open log folder') : null;
    const body = h('div', { class: 'perf' }, head,
      helpTop('Every part of a frame with what it costs on the processor (CPU) and on the graphics card (GPU, sampled in turn). Slow frames are kept with what ran in them, and everything goes to a log file. To find a freeze: leave this open or save the report after it happens and send it.'),
      h('div', { class: 'group' }, copy, save, folder), table,
      h('h4', {}, 'Slow frames (newest first)'), hitches, h('h4', {}, 'Events: shader compiles, new simulations, UI, GPU'), events);
    this.openModal('Performance', [body]);
    draw();
    const timer = setInterval(draw, 700);
  }

  openModal(title, children, cls = '') {
    $('modal').className = 'modal ' + cls;
    $('modal-title').textContent = title;
    const body = $('modal-body');
    body.innerHTML = '';
    body.append(...children);
    $('modal').classList.remove('hidden');
  }
  closeModal() { $('modal').classList.add('hidden'); $('modal-body').innerHTML = ''; }

  // ------------------------------------------------------- your own 3D models
  // file picker -> options -> parse / weld / reduce -> stored on this computer -> in every Model list
  importModelDialog(onDone) {
    const inp = h('input', { type: 'file', multiple: true, accept: IMPORT_EXTS, style: 'display:none' });
    document.body.append(inp);
    inp.onchange = async () => {
      const files = [...inp.files]; inp.remove();
      if (!files.length) return;
      const main = files.find((f) => /\.(glb|gltf|zip|obj|stl|ply)$/i.test(f.name)) || files[0];
      const o = await this.askImportOptions(main.name.replace(/\.[^.]+$/, ''), /\.stl$/i.test(main.name));
      if (!o) return;
      this.toast('Importing ' + main.name + '…', 4000);
      try {
        const bufs = await Promise.all(files.map(async (f) => ({ name: f.name, buffer: await f.arrayBuffer() })));
        let lastT = 0;
        const r = await importModelFiles(bufs, { ...o, onProgress: (t) => { const n = performance.now(); if (n - lastT > 400) { lastT = n; this.toast('Importing ' + main.name + ' – ' + t, 2000); } } });
        const idx = await addUserModel(o.name, r);
        const an = r.anim?.length ? `, ${r.anim.length} animation${r.anim.length > 1 ? 's' : ''} (${r.anim.slice(0, 4).map((a) => a.name).join(', ')}${r.anim.length > 4 ? '…' : ''})` : '';
        this.toast(`"${o.name}" added: ${r.tris.toLocaleString()} triangles${r.tris0 > r.tris ? ' (reduced from ' + r.tris0.toLocaleString() + ')' : ''}${r.col ? ', with colours' : ''}${an}. ${r.removed?.length ? ` Background left out: ${r.removed.slice(0, 3).join(', ')}${r.removed.length > 3 ? '…' : ''}.` : ''} It is now in the Model list of every 3D generator${an ? ' – the 3D Object Engine and the Particle Engine play its animation' : ''}.`, 9000);
        onDone?.(idx);
        this.renderInspector?.();
      } catch (e) { console.error(e); this.toast('Import failed: ' + e.message, 10000); }
    };
    inp.click();
  }
  askImportOptions(name, zUp) {
    return new Promise((resolve) => {
      const back = h('div', { class: 'ask-back' });
      const nm = h('input', { type: 'text', value: name });
      const up = select([['y', 'Y is up (glTF, OBJ, most files)'], ['z', 'Z is up (STL, CAD, scans)']], zUp ? 'z' : 'y', () => {});
      const turn = select([['0', '0°'], ['90', '90°'], ['180', '180° (faces the other way)'], ['270', '270°']], '0', () => {});
      const tris = select([['30000', '30 000 – light'], ['80000', '80 000'], ['150000', '150 000 – recommended'], ['300000', '300 000 – detailed (strong GPU)'], ['600000', '600 000 – very heavy']], '150000', () => {});
      const col = h('input', { type: 'checkbox', checked: true });
      const anim = h('input', { type: 'checkbox', checked: true }), inPlace = h('input', { type: 'checkbox', checked: true }), bdrop = h('input', { type: 'checkbox', checked: true });
      const ok = h('button', { class: 'active' }, 'Import'), cancel = h('button', {}, 'Cancel');
      const row = (l, el) => h('label', { class: 'ask-f' }, h('span', {}, l), el);
      back.append(h('div', { class: 'ask' }, h('div', { class: 'ask-t' }, 'Import 3D model'),
        row('Name', nm), row('Up axis', up), row('Turn around', turn), row('Max triangles', tris), h('label', { class: 'group', style: 'margin:6px 0' }, col, 'Keep colours / texture (baked into the vertices)'),
        h('label', { class: 'group', style: 'margin:2px 0' }, anim, 'Import animations (animated GLB / glTF, e.g. from Sketchfab)'),
        h('label', { class: 'group', style: 'margin:2px 0' }, inPlace, 'Animate in place (a walk / run does not leave the frame)'),
        h('label', { class: 'group', style: 'margin:2px 0' }, bdrop, 'Remove the background (sky sphere, backdrop, huge floor)'),
        helpTop('GLB is best (one file, with its textures and animations). A Sketchfab "glTF" download can be chosen as the .zip itself. For glTF / OBJ otherwise select the .bin / .mtl / texture files together with it. FBX: export it as GLB first (Blender → File → Export → glTF 2.0). Heavy models are reduced to the triangle budget; animated models keep every animation clip (up to 12).'),
        h('div', { class: 'ask-b' }, cancel, ok)));
      document.body.append(back);
      const close = (v) => { back.remove(); resolve(v); };
      ok.onclick = () => close({ name: nm.value.trim() || name, up: up.value, turn: +turn.value, maxTris: +tris.value, colours: col.checked, anim: anim.checked, inPlace: inPlace.checked, backdrop: bdrop.checked });
      cancel.onclick = () => close(null);
      nm.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') ok.click(); if (e.key === 'Escape') close(null); });
      setTimeout(() => { nm.focus(); nm.select(); }, 0);
    });
  }
  // what the updates brought: the installed version open, the older ones folded
  updatesSection(ver) {
    const part = (t, cls, l) => l?.length ? h('div', { class: 'upd-part' }, h('span', { class: 'upd-tag ' + cls }, t), h('ul', {}, ...l.map((x) => h('li', {}, x)))) : null;
    return h('div', { class: 'sec-body upd' }, h('b', {}, 'What is new'), ...CHANGELOG.map((e, i) => h('details', { open: i === 0 },
      h('summary', {}, h('b', {}, 'v' + e.v), h('span', { class: 'dim' }, ` ${e.d}${e.v === ver ? ' · installed' : ''}`)), part('Added', 'a', e.a), part('Improved', 'c', e.c), part('Fixed', 'f', e.f))));
  }
  modelsSection() {
    const list = userModels();
    return h('div', { class: 'sec-body' }, h('b', {}, 'Your models'),
      helpTop('Your own models (GLB / glTF / OBJ / STL / PLY). They appear in the Model list of every 3D generator, e.g. 3D Object Engine (shatter, explode, relief, particles).'),
      ...list.map((m) => h('div', { class: 'group', style: 'margin:3px 0' }, h('span', { style: 'flex:1' }, m.name, m.clips ? h('span', { class: 'dim' }, ` · ▶ ${m.clips.length} animation${m.clips.length > 1 ? 's' : ''}`) : null),
        h('button', { onclick: async () => { const n = await askText('Rename model', m.name); if (n) { renameUserModel(m.index, n); this.openSettings(); this.renderInspector?.(); } } }, 'Rename'),
        h('button', { class: 'danger', onclick: async () => { if (await askDelete('Remove "' + m.name + '"?', 'Layers using it will show the mannequin instead.', 'Remove')) { await removeUserModel(m.index); this.openSettings(); this.renderInspector?.(); } } }, 'Remove'))),
      h('button', { onclick: () => this.importModelDialog(() => this.openSettings()) }, '+ Import 3D model…'));
  }

  // ------------------------------------------------------- settings
  async openSettings() {
    const p = this.project;
    const resSel = this.sizeSel(p.resolution, null, async (v) => {
      let r;
      if (v === 'custom') { r = await this.askSize('Composition size', p.resolution); if (!r) { this.openSettings(); return; } }
      else { const [w, hh] = v.split('x').map(Number); r = { w, h: hh }; }
      // another shape: what happens to the layers that were made for the old one
      const old = p.adapt || p.resolution, other = (a, b) => Math.abs((a.w / a.h) / (b.w / b.h) - 1) > 0.005;
      if (!other(old, r)) p.adapt = null;
      else if (p.layers.length && (!p.adapt || other(p.resolution, r))) {
        const v2 = await askConfirm(`The show was made for ${old.w} × ${old.h}. How should it fit ${r.w} × ${r.h}?`,
          'Whole picture: everything stays visible, with black bars. Stretch: fills the new size, the picture is squeezed. Redraw: generators are drawn for the new shape, their sides can be cut off. You can change it later in Settings.',
          [{ label: 'Cancel', value: null }, { label: 'Redraw', value: '' }, { label: 'Stretch', value: 'stretch' }, { label: 'Whole picture', value: 'whole', kind: 'primary' }]);
        if (v2 === null) { this.openSettings(); return; }
        p.adapt = v2 ? { mode: v2, w: old.w, h: old.h } : null; this._madeFor = { w: old.w, h: old.h };
      }
      p.resolution = r;
      this.renderer.setSize(r.w, r.h);
      this.layoutStage(); this.advOut?.refresh(); if (this.tab === 'nodes') this.nodeEditor.sync(true); this.renderInspector(); this.openSettings();
    });
    const outSel = this.screenSizeSel(p.mapping.screen, () => this.openSettings());
    // (a show that was changed to another shape before 0.8.7 does not know its old size: 1920 × 1080 is the usual one)
    const made = p.adapt || this._madeFor || { w: 1920, h: 1080 }, adapts = Math.abs((made.w / made.h) / (p.resolution.w / p.resolution.h) - 1) > 0.005;
    const adaptSel = adapts ? field('Fit the show', select([['', 'Redraw for this shape (sides can be cut)'], ['whole', `Whole picture of ${made.w} × ${made.h} (bars)`], ['stretch', `Stretch ${made.w} × ${made.h} over it`]], p.adapt?.mode || '', (v) => {
      this._madeFor = { w: made.w, h: made.h }; p.adapt = v ? { mode: v, w: made.w, h: made.h } : null;
    }, { title: 'How layers made for another shape are put into this composition. Layers with a pixel size of their own are not changed.' })) : null;
    const nd = p.ndi;
    const apply = () => { if (this.renderer.ndi.enabled) this.renderer.ndiConfigure({ w: nd.w, h: nd.h, fps: nd.fps }); };
    const ndiRes = select(RESOLUTIONS.map(([w, hh]) => [`${w}x${hh}`, `${w} × ${hh}`]), `${nd.w}x${nd.h}`, (v) => { [nd.w, nd.h] = v.split('x').map(Number); apply(); });
    const ndiFps = select([['25', '25'], ['30', '30'], ['50', '50'], ['60', '60']], String(nd.fps), (v) => { nd.fps = +v; apply(); });
    const ndiName = h('input', { type: 'text', value: nd.name, onchange: (e) => { nd.name = e.target.value || 'Resonance'; if (this.renderer.ndi.enabled) this.toast('Turn NDI off/on to apply the new name'); } });
    let ndiInfo = 'Desktop app only.';
    let ver = 'web';
    if (native) {
      const st = await native.ndi.status();
      ndiInfo = st.available ? 'NDI SDK ' + (st.version || '') : 'NDI not available: ' + st.error;
      ver = await native.version();
    }
    const upd = native ? h('button', { onclick: async (e) => { e.target.textContent = 'Checking…'; const ok = await native.update.check(); e.target.textContent = ok ? (native.mac ? 'Checked ✓' : 'Checked ✓ (downloads automatically)') : 'Update check unavailable (dev build?)'; } }, 'Check for updates') : null;
    const capSel = select([['60', '60 fps (recommended)'], ['50', '50 fps (PAL / 50 Hz)'], ['30', '30 fps – lightest'], ['0', 'Unlimited (display rate)']], String(this.fpsCap), (v) => {
      this.fpsCap = +v; localStorage.setItem('resonance.fpsCap', v); this.autoScale.refresh = 60; this._nextT = 0;
    });
    const qSel = select([['auto', 'Auto (keeps it smooth, 65–100%)'], ['2', '200% – ultra (supersampling, smoothest edges)'], ['1.5', '150% – high (supersampling)'], ['1', '100% – full'], ['0.75', '75%'], ['0.5', '50% – fastest']], this.quality, (v) => this.setQuality(v));
    // audio in / out: the same input list as the audio bar (changing one changes the other)
    const barSel = $('audio-input');
    const inSel = select([...barSel.options].map((o) => [o.value, o.textContent]), barSel.value, (v) => { barSel.value = v; barSel.dispatchEvent(new Event('change')); });
    // the saved output is kept even before the device list has loaded (the list fills in a moment later)
    const outCur = this.audio.outputId ?? localStorage.getItem('resonance.audioOutput') ?? '';
    const audOut = select([['', `System default (${native?.mac ? 'Mac' : 'Windows'} sound settings)`]], '', async (v) => {
      try { await this.audio.setOutput(v); this.toast('Audio out: ' + (audOut.selectedOptions[0]?.textContent || 'System default')); }
      catch (e) { this.toast('Audio output failed: ' + e.message); audOut.value = this.audio.outputId || ''; }
    });
    this.audio.listOutputs().then((ds) => {
      for (const d of ds) audOut.append(h('option', { value: d.id }, d.label));
      if (outCur && !ds.some((d) => d.id === outCur)) audOut.append(h('option', { value: outCur }, 'Saved device (not connected)'));
      audOut.value = outCur;
    });
    const canOut = typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype;
    const listen = h('label', { class: 'group', style: 'cursor:pointer' }, h('input', { type: 'checkbox', checked: (this.audio.listen ?? localStorage.getItem('resonance.audioListen') === '1'), onchange: (e) => this.audio.setListen(e.target.checked) }), 'Listen to the input (microphone / line in) on the output');
    // Windows: how the finished window reaches the screen (see electron/main.js); used from the next start
    let gfx = null;
    if (native?.gfxGet) {
      const g = await native.gfxGet(), note = h('div', { class: 'hint warn' }, g.mode !== g.active ? 'Restart Resonance to use this.' : '');
      gfx = h('div', { class: 'sec-body' }, h('b', {}, 'Window drawing (Windows)'),
        steady ? field('Pop-ups over the window', select([['auto', 'Auto: steady when it freezes'], ['on', 'Always steady'], ['off', 'Off']], steady.mode, (v) => { steady.mode = v; })) : null,
        steady ? help('For freezes while a Windows pop-up or another program is over Resonance. Works at once, without a restart.') : null,
        field('Mode', select([['direct', 'Direct (usual)'], ['display', 'Direct, graphics card chosen by Windows'], ['safe', 'Without DirectComposition']], g.mode, (v) => { native.gfxSet(v); note.textContent = v !== g.active ? 'Restart Resonance to use this.' : ''; })),
        help('Only for when the picture stutters although the fps is high (laptops with two graphics cards): try another mode and restart. If it gets worse, go back to Direct.'), note);
    }
    const r = this.renderer;
    const gpuHint = h('div', { class: 'hint' + (r.gpuSoftware || r.gpuIntegrated ? ' warn' : '') }, 'GPU: ' + r.gpu +
      (r.gpuSoftware ? ' — SOFTWARE rendering! Update your graphics driver.' : r.gpuIntegrated ? ' — integrated graphics. On a laptop with NVIDIA/AMD: Windows Settings → System → Display → Graphics → Resonance → High performance, then restart.' : ''));
    const key = (k, t) => [h('kbd', {}, k), h('span', {}, t)];
    // [name in the list, title of the page, ...blocks]
    const pages = [
      ['General', 'General settings',
        h('div', { class: 'sec-body' }, h('b', {}, 'Interface colours'), field('Interface', themePicker('ui')), field('Effects', themePicker('fx')),
          helpTop('Interface: buttons that are on and sliders. Effects: the effect cards. Kept on this computer.')),
        h('div', { class: 'sec-body' }, h('b', {}, 'Start'), h('label', { class: 'group', style: 'cursor:pointer' }, h('input', { type: 'checkbox', checked: localStorage.getItem('resonance.startSound') !== '0', onchange: (e) => localStorage.setItem('resonance.startSound', e.target.checked ? '1' : '0') }), 'Play sound when the app has loaded'))],
      ['Video', 'Video settings',
        h('div', { class: 'sec-body' }, h('b', {}, 'Size'), field('Composition size', resSel), help('Pixel size of the composition: every layer, effect and the mapping input (left view of Mapping).'), adaptSel,
          field('Output size' + (p.mapping.screens.length > 1 ? ' · ' + p.mapping.screen.name : ''), outSel), help('Pixel size of the advanced output after mapping: the right view of Mapping, the output window and the projector. E.g. a 3840 × 1080 output for two projectors from a 1920 × 1080 composition. More screens: Advanced Output.')),
        h('div', { class: 'sec-body' }, h('b', {}, 'Speed and quality'), field('Frame rate limit', capSel), help('Frames above this are never rendered: less GPU/CPU load, cooler laptop, smoother UI.'),
          field('Render quality', qSel), help('Internal resolution of layers and nodes. 150% / 200% render bigger and scale down: smooth, anti-aliased lines and particles (needs a strong GPU). Lower = faster; the output stays at full resolution.'), gpuHint),
        gfx],
      ['Audio', 'Audio settings',
        h('div', { class: 'sec-body' }, h('b', {}, 'Audio in / out'), field('Audio in', inSel), field('Audio out', audOut), listen,
          helpTop('Audio in: what the visuals react to (also in the audio bar). Audio out: where you hear audio files, timecode songs and the input when Listen is on.' + (canOut ? '' : ' Choosing the output needs a newer app build.'))),
        h('div', { class: 'sec-body' }, h('b', {}, 'Audio bands (Hz)'),
          ...['bass', 'mid', 'high'].map((k) => field(k[0].toUpperCase() + k.slice(1), h('div', { class: 'group' },
            h('input', { type: 'number', min: 10, max: 20000, value: this.audio.ranges[k][0], onchange: (e) => { this.audio.ranges[k][0] = Math.max(10, Math.min(+e.target.value || 10, this.audio.ranges[k][1] - 5)); } }), '–',
            h('input', { type: 'number', min: 10, max: 20000, value: this.audio.ranges[k][1], onchange: (e) => { this.audio.ranges[k][1] = Math.min(20000, Math.max(+e.target.value || 20000, this.audio.ranges[k][0] + 5)); } }), 'Hz'))),
          helpTop('Also: drag the coloured edges on the spectrum in the audio bar (double-click it = reset). Typical: kick 40–100, bass 60–250, snare 150–300 + 2–5 k, vocals 300–3 k, hats 6–12 k. For one parameter only: modulation source "Custom band (Hz)".'))],
      ['NDI', 'NDI output',
        h('div', { class: 'sec-body' }, h('b', {}, 'Stream'), field('Source name', ndiName), field('Resolution', ndiRes), field('Frame rate', ndiFps), h('div', { class: 'hint' }, ndiInfo))],
      ['MIDI', 'MIDI and keyboard',
        h('div', { class: 'sec-body' }, h('b', {}, 'MIDI'), h('div', { class: 'hint' }, 'Status: ' + this.midi.status), helpTop('MIDI MAP / KEY MAP (top bar): click any slider, fader, bump, scene, layer or node, then move a MIDI control or press a key. Delete clears, Esc ends. Right-click a slider = learn just that one; Shift+right-click clears.')),
        h('div', { class: 'sec-body' }, h('b', {}, 'Shortcuts'), helpTop('Keys you map in KEY MAP take priority.'),
          h('div', { class: 'set-keys' }, ...key('T', 'Tap tempo'), ...key('1 – 8', 'Recall a scene'), ...key('Shift + 1 – 8', 'Store a scene'), ...key('Ctrl + S', 'Save'), ...key('Ctrl + O', 'Open'), ...key('Esc', 'Cancel')))],
      ['3D models', '3D models', this.modelsSection()],
      ['Updates', 'Updates',
        h('div', { class: 'sec-body' }, h('b', {}, 'Version'), h('div', { class: 'hint' }, `Resonance ${ver}`), helpTop((native?.mac ? 'When there is an update, a button at the top opens its download.' : 'Updates download automatically in the background and install on restart.')), upd),
        this.updatesSection(ver)],
    ];
    // the list on the left, the chosen page on the right; the page and its scroll position stay when a setting redraws the window
    const was = $('modal-body').querySelector('.set-pages'), keep = was ? was.scrollTop : 0;
    const title = h('div', { class: 'set-title' }), nav = h('div', { class: 'set-nav' }), body = h('div', { class: 'set-pages' });
    const els = pages.map(([, , ...blocks]) => h('div', { class: 'settings-grid' }, ...blocks));
    const show = (i) => {
      title.textContent = pages[i][1]; localStorage.setItem('resonance.settingsPage', pages[i][0]); body.scrollTop = 0;
      els.forEach((e, j) => e.classList.toggle('hidden', j !== i)); [...nav.children].forEach((e, j) => e.classList.toggle('on', j === i));
    };
    nav.append(...pages.map((q, i) => h('button', { onclick: () => show(i) }, q[0]))); body.append(...els);
    this.openModal('Settings', [h('div', { class: 'set-side' }, nav), h('div', { class: 'set-main' }, title, body)], 'settings');
    show(Math.max(0, pages.findIndex((q) => q[0] === localStorage.getItem('resonance.settingsPage')))); body.scrollTop = keep;
  }

  // -------------------------------------------------------- mapping
  // slice actions (buttons, right-click on the list or on a slice in the editor)
  // slices (one or several) put into the chosen screen as new ones, each with a name of its own
  sliceInsert(list, at, shift = 0) {
    const mp = this.project.mapping, sc = mp.screen, out = [], G = new Map();
    // the copy of a whole group is a new group; a copied part of one stays in it (on the same screen)
    for (const id of new Set(list.map((s) => s.group).filter(Boolean))) {
      const from = [sc, ...mp.screens].find((x) => x.groups.some((g) => g.id === id)), g = from?.groups.find((x) => x.id === id); if (!g) continue;
      const n = list.filter((s) => s.group === id).length; if (from === sc && (n < 2 || n < sc.slices.filter((s) => s.group === id).length)) { G.set(id, id); continue; }
      const c = newGroup(sc.groups.some((x) => x.name === g.name) ? copyName(g.name, sc.groups.map((x) => x.name)) : g.name); sc.groups.push(c); G.set(id, c.id);
    }
    for (const s of list) {
      const used = [...mp.slices, ...out].map((x) => x.name), c = makeSlice({ ...JSON.parse(JSON.stringify(s)), name: used.includes(s.name) ? copyName(s.name, used) : s.name, tid: null, pad: null, group: G.get(s.group) || null });
      if (shift) c.points = c.points.map((p) => [p[0] + shift, p[1] + shift]);
      out.push(c);
    }
    mp.slices.splice(at, 0, ...out); tidyGroups(sc); mp.version++; return out;
  }
  // copies in the same place, listed after the copies there already are (Ctrl + drag moves them away)
  sliceClones(list, shift = 0) {
    const L = this.project.mapping.slices, b = list.map((s) => baseName(s.name)); let at = Math.max(...list.map((s) => L.indexOf(s))) + 1;
    while (L[at] && L[at].name !== baseName(L[at].name) && b.includes(baseName(L[at].name))) at++;
    return this.sliceInsert(list, at, shift);
  }
  // ---- groups: chosen slices under one name; the test pattern gives them one colour
  // the group that all these slices are in, or null
  sliceGroupOf(list) { const sc = this.project.mapping.screen, g = list.length ? groupOf(sc, list[0]) : null; return g && list.every((s) => s.group === g.id) ? g : null; }
  sliceSetGroup(list, g) { for (const s of list) s.group = g?.id || null; this.sliceChanged(); }
  sliceGroup(list, name) { const sc = this.project.mapping.screen, g = newGroup(name); sc.groups.push(g); this.sliceSetGroup(list, g); }
  async sliceAskGroup(list) { if (!list.length) return; const n = (await askText(list.length > 1 ? `Group ${list.length} slices as` : 'Group with this slice', newName('Group', this.project.mapping.screen.groups)) || '').trim(); if (n) this.sliceGroup(list, n); }
  // a name typed for the group of these slices: empty = no group, a name there is = into that group, else the group is renamed or a new one is made
  sliceGroupName(list, name) {
    name = name.trim(); const sc = this.project.mapping.screen, g = this.sliceGroupOf(list), to = sc.groups.find((x) => x.name === name);
    if (!name || to) this.sliceSetGroup(list, to); else if (g && sc.slices.filter((s) => s.group === g.id).length === list.length) { g.name = name; this.sliceChanged(); } else this.sliceGroup(list, name);
  }
  sliceChanged() { tidyGroups(this.project.mapping.screen); this.project.mapping.version++; this.renderInspector(); }
  sliceDuplicate(list) { this.mapEditor.selectMany(this.sliceClones(list, 0.03).map((s) => s.id)); this.sliceChanged(); }
  sliceCopy(list) { this._sliceClip = JSON.parse(JSON.stringify(list)); this.toast(list.length > 1 ? list.length + ' slices copied' : 'Slice copied'); }
  slicePaste(targets) {
    const clip = this._sliceClip; if (!clip?.length) return;
    if (targets) {   // paste the settings onto these slices (shape, crop, edges, colour…), they keep their names
      for (const t of targets) Object.assign(t, JSON.parse(JSON.stringify(clip[0])), { id: t.id, tid: t.tid, name: t.name, pad: t.pad, group: t.group });
    } else this.mapEditor.selectMany(this.sliceInsert(clip, this.project.mapping.slices.length).map((s) => s.id));
    this.sliceChanged();
  }
  sliceDelete(list) {
    const mp = this.project.mapping, i = mp.slices.indexOf(list[0]);
    if (i < 0) return;
    if (mp.slices.length <= list.length) { this.toast('A screen keeps at least one slice'); return; }
    mp.slices.splice(0, mp.slices.length, ...mp.slices.filter((s) => !list.includes(s))); this.mapEditor.select(mp.slices[Math.max(0, i - 1)].id); this.sliceChanged();
  }
  // one: the name as typed. Several: "Wall" gives Wall (1), Wall (2) ..., "Wall #" gives Wall 1, Wall 2 ...
  sliceRename(list, name) {
    name = (name || '').trim(); if (!name || !list.length) return;
    if (list.length === 1) list[0].name = name;
    else {
      const used = this.project.mapping.slices.filter((s) => !list.includes(s)).map((s) => s.name), make = (n) => (name.includes('#') ? name.replace(/#/g, n) : `${name} (${n})`); let n = 0;
      for (const s of list) { do n++; while (used.includes(make(n))); s.name = make(n); }
    }
    this.sliceChanged();
  }
  async sliceAskName(list) {
    if (!list.length) return; const n = await askText(list.length > 1 ? `Rename ${list.length} slices (# = the number)` : 'Rename slice', list.length > 1 ? baseName(list[0].name) : list[0].name);
    if (n) this.sliceRename(list, n);
  }
  async sliceSplit(list) {
    const r = await askFields(list.length > 1 ? `Split ${list.length} slices into parts` : `Split "${list[0].name}" into parts`, [{ label: 'Across', value: 4, type: 'number', min: 1, max: 16, step: 1 }, { label: 'Down', value: 1, type: 'number', min: 1, max: 16, step: 1 }]);
    if (!r) return; const c = Math.max(1, Math.min(16, Math.round(+r[0]) || 1)), n = Math.max(1, Math.min(16, Math.round(+r[1]) || 1)); if (c * n < 2) return;
    const mp = this.project.mapping, all = []; for (const s of list) { const parts = splitSlice(s, c, n); mp.slices.splice(mp.slices.indexOf(s), 1, ...parts); all.push(...parts); this.fitReplace(s, parts); }
    this.mapEditor.selectMany(all.map((s) => s.id), all[0].id); this.sliceChanged();
  }
  // a slice cut into parts: nodes that were in it are in all its parts
  fitReplace(s, parts) {
    const P = this.project;
    for (const D of new Set([...P.layers, ...(P.pvLive?.layers || [])])) for (const c of D.channels.flatMap((x) => [x, ...(x.patch ? x.patch.nodes.values() : [])])) if (c.fit?.ids.includes(s.tid)) {
      c.fit.ids = c.fit.ids.flatMap((id) => (id === s.tid ? parts.map((x) => x.tid) : [id])); if (c.fit.main === s.tid) c.fit.main = parts[0].tid;
    }
  }
  // NODE SLICES: the node inside one slice, the same in several, or over a group of them
  fitSection(l, re, patchNode = false) {
    const mp = this.project.mapping, f = l.fit, many = mp.screens.length > 1, all = mp.screens.flatMap((sc) => sc.slices.map((s) => ({ s, sc })));
    const mode = select([['', 'Whole layer'], ['each', 'Each slice (the same picture in all)'], ['group', 'Slices as one group']], f?.mode || '', (v) => {
      l.fit = v ? { ids: [], main: null, size: 'fill', ...(l.fit || l._fit0), mode: v } : (l._fit0 = l.fit, null); re();
    }, { title: 'Where this node is drawn: over the whole layer, or only inside the slices you choose' });
    const out = [field('Draw in', mode)]; if (!f) return out;
    const live = all.filter(({ s }) => f.ids.includes(s.tid)), set = (ids) => { f.ids = ids; if (!ids.includes(f.main)) f.main = null; re(); };
    out.push(h('div', { class: 'group fit-btns' }, h('button', { class: 'small', onclick: () => set(all.map(({ s }) => s.tid)) }, 'All'), h('button', { class: 'small', onclick: () => set([]) }, 'None'),
      h('button', { class: 'small', title: 'The slices that are selected in Advanced Output', onclick: () => set(this.mapEditor.picked.map((s) => s.tid)) }, 'Selected in Advanced Output'),
      ...mp.screens.flatMap((sc) => sc.groups.map((g) => { const ids = sc.slices.filter((s) => s.group === g.id).map((s) => s.tid), on = ids.every((x) => f.ids.includes(x)); return h('button', { class: 'small' + (on ? ' active' : ''), title: 'All the slices of this group', onclick: () => set(on ? f.ids.filter((x) => !ids.includes(x)) : [...new Set([...f.ids, ...ids])]) }, '▣ ' + g.name); }))));
    for (const sc of mp.screens) out.push(many ? h('div', { class: 'dim fit-scr' }, sc.name) : null, h('div', { class: 'fit-list' }, ...sc.slices.map((s) => h('button', { class: 'small' + (f.ids.includes(s.tid) ? ' active' : '') + (s.enabled ? '' : ' dim'), title: s.name,
      onclick: () => set(f.ids.includes(s.tid) ? f.ids.filter((x) => x !== s.tid) : [...f.ids, s.tid]) }, s.name))));
    if (f.mode === 'each' && live.length > 1) {
      const cur = live.find(({ s }) => s.tid === f.main) || live.find(({ s }) => s.tid === f.ids.find((id) => live.some((x) => x.s.tid === id)));
      out.push(field('Shape of', select(live.map(({ s, sc }) => [s.tid, many ? sc.name + ' · ' + s.name : s.name]), cur.s.tid, (v) => { f.main = v; }, { title: 'The picture has the width and height of this slice; the other slices show the same picture' })),
        field('Other shapes', select([['fill', 'Fill the slice (cut the edges)'], ['whole', 'Whole picture (empty edges)'], ['stretch', 'Stretch']], f.size, (v) => { f.size = v; })));
    }
    // two slices can take the same part of the composition: what is in one is then in the other too
    const over = (a, b) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.002 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.002;
    const same = live.length ? all.filter(({ s }) => s.enabled && !f.ids.includes(s.tid) && live.some((x) => over(x.s.input, s.input))) : [];
    out.push(!live.length ? h('div', { class: 'hint' }, 'Choose one or more slices. Until then the node covers the whole layer.') : helpTop(f.mode === 'each' ? 'The node is drawn at the size of the slice and stays inside it. ' + (patchNode ? '' : 'Position, Scale and Rotation move it inside the slice.') : 'The node is drawn once over the size of all the chosen slices together; every slice shows its own part.'),
      same.length ? h('div', { class: 'hint warn' }, `Also seen in ${same.slice(0, 4).map(({ s }) => s.name).join(', ')}${same.length > 4 ? '…' : ''}: takes the same part of the composition (Advanced Output → Input Selection).`) : null);
    return out.filter(Boolean);
  }
  sliceMenu(e, s) {
    e.preventDefault(); const ed = this.mapEditor;
    if (s && !ed.picked.includes(s)) { ed.select(s.id); this.renderInspector(); }
    const L = s ? ed.picked : [], many = L.length > 1, G = this.sliceGroupOf(L), sc = this.project.mapping.screen;
    const anchor = h('div', { style: `position:fixed;left:${e.clientX}px;top:${e.clientY}px;width:1px;height:1px` });
    document.body.append(anchor); setTimeout(() => anchor.remove(), 0);
    const item = (label, fn, cls) => h('button', { class: cls || '', onclick: () => { closePopover(); fn(); } }, label);
    const each = (label, fn) => (s ? item(label, () => { L.forEach(fn); this.sliceChanged(); }) : null);
    openPopover(anchor, (pop) => {
      pop.append(h('div', { style: 'font-weight:700' }, many ? L.length + ' slices' : s ? s.name : 'Slices'),
        h('div', { class: 'ne-menu' },
          s ? item('Duplicate', () => this.sliceDuplicate(L)) : null,
          s ? item('Copy', () => this.sliceCopy(L)) : null,
          this._sliceClip ? item(this._sliceClip.length > 1 ? `Paste ${this._sliceClip.length} slices` : 'Paste as new slice', () => this.slicePaste(null)) : null,
          s && this._sliceClip ? item(many ? 'Paste settings onto these slices' : 'Paste settings onto this slice', () => this.slicePaste(L)) : null,
          s ? item('Split into parts…', () => this.sliceSplit(L)) : null,
          s ? item(many ? `Rename ${L.length} slices…` : 'Rename…', () => this.sliceAskName(L)) : null,
          s ? item(many ? `Group ${L.length} slices…` : 'New group…', () => this.sliceAskGroup(L)) : null,
          ...(s ? sc.groups.filter((g) => g !== G).map((g) => item(`Put into "${g.name}"`, () => this.sliceSetGroup(L, g))) : []),
          G ? item('Rename group…', () => this.advOut.rename(G)) : null,
          L.some((x) => x.group) ? item(many ? 'Ungroup' : 'Take out of the group', () => this.sliceSetGroup(L, null)) : null,
          each('Input: whole composition', (s) => { s.input = { x: 0, y: 0, w: 1, h: 1 }; }),
          each('Input: same place as the output', (s) => { const xs = s.points.map((p) => p[0]), ys = s.points.map((p) => p[1]), c = (v) => Math.max(0, Math.min(1, v)), x = c(Math.min(...xs)), y = c(Math.min(...ys)); s.input = { x, y, w: Math.max(0.01, c(Math.max(...xs)) - x), h: Math.max(0.01, c(Math.max(...ys)) - y) }; }),
          each('Output: same place as the input', (s) => { const I = s.input; s.points = makeSlice({ cols: s.cols, rows: s.rows, out: { x0: I.x, y0: I.y, x1: I.x + I.w, y1: I.y + I.h } }).points; }),
          each('Output: right proportions', (s) => trueSlice(s, this.project.resolution, this.project.outRes)),
          each('Output: real pixels (1:1)', (s) => trueSlice(s, this.project.resolution, this.project.outRes, true)),
          s ? each(s.enabled ? 'Disable' : 'Enable', ((v) => (x) => { x.enabled = v; })(!s.enabled)) : null,
          this.project.mapping.slices.length > 1 ? item('Choose all slices', () => ed.selectMany(this.project.mapping.slices.map((x) => x.id))) : null,
          item('+ New slice', () => this.advOut.newSlice()),
          s ? item(many ? `Delete ${L.length} slices` : 'Delete', () => this.sliceDelete(L), 'danger') : null));
    });
  }

  // step grids A-D: which slice plays on which step in Slice Chase / Slice Bump
  stepsSection(sec) {
    const mp = this.project.mapping, g = this._stepG || 0, sl = mp.slices, tabs = h('div', { class: 'group seg' }), rows = h('div', {});
    ['A', 'B', 'C', 'D'].forEach((l, i) => tabs.append(h('button', { class: i === g ? 'on' : '', onclick: () => { this._stepG = i; this.renderInspector(); } }, l)));
    const cells = Array.from({ length: 16 }, () => []);
    let paint = null;
    for (const s of sl) {
      const pad = h('button', { class: 'pad', title: 'Hold: the slice plays now (needs Slice Chase or Slice Bump on). MIDI MAP / KEY MAP: give it a pad or a key' }, '●'), t = this.cmap.pad(s), up = () => { t.up(); pad.classList.remove('on'); };
      pad.onpointerdown = (e) => { if (e.button) return; pad.setPointerCapture(e.pointerId); t.down(); pad.classList.add('on'); }; pad.onpointerup = pad.onpointercancel = up;
      this.cmap.bind(pad, t);
      const row = h('div', { class: 'step-row' }, h('span', { class: 'n', title: s.name }, s.name), pad);
      for (let k = 0; k < 16; k++) {
        const c = h('i', { class: (s.steps[g] >> k) & 1 ? 'on' : '' });
        const put = (v) => { s.steps[g] = v ? s.steps[g] | (1 << k) : s.steps[g] & ~(1 << k); c.classList.toggle('on', v); };
        c.onpointerdown = (e) => { e.preventDefault(); paint = !((s.steps[g] >> k) & 1); put(paint); window.addEventListener('pointerup', () => { paint = null; mp.version++; }, { once: true }); };
        c.onpointerenter = () => { if (paint !== null) put(paint); };
        row.append(c); cells[k].push(c);
      }
      rows.append(row);
    }
    // the step that plays now
    let was = -1;
    liveEl(rows, () => { const n = this.stepNow?.[g], k = n && performance.now() - n.t < 200 ? n.c : -1; if (k === was) return; if (was >= 0) for (const c of cells[was]) c.classList.remove('now'); if (k >= 0) for (const c of cells[k]) c.classList.add('now'); was = k; });
    const fill = (label, fn) => h('button', { onclick: () => { sl.forEach((s, i) => { let b = 0; for (let k = 0; k < 16; k++) if (fn(i, k)) b |= 1 << k; s.steps[g] = b; }); mp.version++; this.renderInspector(); } }, label);
    const n = sl.length;
    return sec('STEP GRID', tabs, rows,
      h('div', { class: 'group', style: 'flex-wrap:wrap' }, fill('One by one', (i, k) => k % n === i), fill('Odd / even', (i, k) => k % 2 === i % 2), fill('Every 4th', (i, k) => k % 4 === 0), fill('Random', () => Math.random() < 0.35), fill('Clear', () => false)),
      helpTop('Draw which slice plays on which of the 16 steps, then choose Pattern → Step grid A–D in Slice Chase or Slice Bump. Different layers can use different grids.'));
  }

  renderMappingInspector(box) {
    const mp = this.project.mapping;
    const ed = this.mapEditor;
    const sec = (title, ...body) => h('div', { class: 'sec' }, h('div', { class: 'sec-head' }, title), h('div', { class: 'sec-body' }, ...body));
    const changed = (structural) => { mp.version++; if (structural) this.renderInspector(); };

    this.advOut.tree();
    const s = ed.target === 'screen' || ed.target === 'mask' ? null : ed.slice;
    const num = (obj, key, min, max, step, structural = false) => h('input', { type: 'number', min, max, step, value: +obj[key].toFixed(4), onchange: (e) => { obj[key] = Math.min(max, Math.max(min, +e.target.value)); changed(structural); } });
    // several slices chosen: a change goes to the same setting of all of them
    const all = s ? ed.picked : [], peers = (obj) => (!s ? [obj] : obj === s ? all : obj === s.feather ? all.map((x) => x.feather) : obj === s.rgb ? all.map((x) => x.rgb) : obj === s.mask ? all.map((x) => x.mask).filter(Boolean) : [obj]);
    const range = (label, obj, key, min, max, step) => {
      const out = h('span', { class: 'dim', style: 'width:34px;flex:0 0 auto' }, (+obj[key]).toFixed(2));
      return field(label, h('div', { class: 'group' }, h('input', { type: 'range', min, max, step, value: obj[key], style: 'flex:1', oninput: (e) => { for (const o of peers(obj)) o[key] = +e.target.value; out.textContent = (+e.target.value).toFixed(2); changed(); } }), out));
    };
    if (ed.target === 'screen' || (!s && ed.target !== 'mask')) box.append(this.advOut.screenProps(sec, range));
    if (s) box.append(sec(all.length > 1 ? all.length + ' SLICES' : 'SLICE · ' + s.name,
      all.length > 1 ? helpTop(`What you change here changes in all ${all.length} slices. The values shown are those of "${s.name}".`) : null,
      field(all.length > 1 ? 'Rename all' : 'Name', h('input', { type: 'text', value: all.length > 1 ? '' : s.name, placeholder: all.length > 1 ? baseName(s.name) : '', title: all.length > 1 ? '"Wall" gives Wall (1), Wall (2) …   "Wall #" gives Wall 1, Wall 2 …' : '', onchange: (e) => this.sliceRename(all, e.target.value) })),
      field('Group', h('input', { type: 'text', value: this.sliceGroupOf(all)?.name || '', placeholder: 'no group', title: 'Slices of one group share a colour in the test pattern. Type a new name, the name of a group there is, or nothing to take them out', onchange: (e) => this.sliceGroupName(all, e.target.value) })),
      field('Warp grid', h('div', { class: 'group' },
        select([2, 3, 4, 5, 6, 8].map((n) => [String(n), String(n)]), String(s.cols), (v) => { for (const x of all) resampleSlice(x, +v, x.rows); changed(true); }), '×',
        select([2, 3, 4, 5, 6, 8].map((n) => [String(n), String(n)]), String(s.rows), (v) => { for (const x of all) resampleSlice(x, x.cols, +v); changed(true); }))),
      help('To bend the slice: Output Transformation → WARP, then drag its points. 2×2 = perspective corner pin. More points = curved/bezier mesh warp (domes, columns, curved screens).'),
      h('b', {}, `Input crop (composition px, ${this.project.resolution.w} × ${this.project.resolution.h})`),
      h('div', { class: 'grid2' }, ...[['X', 'x', 'w'], ['Y', 'y', 'h'], ['W', 'w', 'w'], ['H', 'h', 'h']].map(([L, k, ax]) => {
        const R0 = this.project.resolution[ax];
        return field(L, h('input', { type: 'number', step: 1, value: Math.round(s.input[k] * R0), onchange: (e) => {
          let v = Math.round(+e.target.value) / R0; if (!isFinite(v)) return;
          if (k === 'w' || k === 'h') v = Math.max(1 / R0, v);
          for (const x of all) x.input[k] = v; changed(true); } }));
      })),
      h('b', {}, `Output position / size (output px, ${this.project.outRes.w} × ${this.project.outRes.h})`),
      (() => {
        // the bounding box of the warp points, in output pixels; editing it moves / scales the whole shape
        const O = this.project.outRes, box = (q) => { const xs = q.points.map((p) => p[0]), ys = q.points.map((p) => p[1]); return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }; }, now = box(s);
        const set = (k, px) => {
          const ax = k === 'x' || k === 'w' ? 'w' : 'h', v = px / O[ax];
          for (const q of all) {
            const bb = box(q), nb = { ...bb, [k]: k === 'w' || k === 'h' ? Math.max(1 / O[ax], v) : v };
            q.points = q.points.map(([x, y]) => [nb.x + (bb.w > 1e-9 ? (x - bb.x) / bb.w : 0) * nb.w, nb.y + (bb.h > 1e-9 ? (y - bb.y) / bb.h : 0) * nb.h]);
          }
          changed(true);
        };
        return h('div', { class: 'grid2' }, ...[['X', 'x', 'w'], ['Y', 'y', 'h'], ['W', 'w', 'w'], ['H', 'h', 'h']].map(([L, k, ax]) =>
          field(L, h('input', { type: 'number', step: 1, value: Math.round(now[k] * O[ax]), onchange: (e) => { const v = Math.round(+e.target.value); if (isFinite(v)) set(k, v); } }))));
      })(),
      helpTop('Pixel sizes. The output box is the outline of the slice on the output: changing it moves / stretches the whole warp shape.'),
      h('div', { class: 'group' },
        h('button', { onclick: () => { for (const x of all) x.points = makeSlice({ cols: x.cols, rows: x.rows }).points; changed(true); } }, 'Reset warp to full'),
        h('button', { onclick: () => { for (const x of all) { const I = x.input; x.points = makeSlice({ cols: x.cols, rows: x.rows, out: { x0: I.x, y0: I.y, x1: I.x + I.w, y1: I.y + I.h } }).points; } changed(true); } }, 'Match input'),
        h('button', { title: 'Not stretched: the proportions of the input, inside the box the slice has on the output now', onclick: () => { for (const x of all) trueSlice(x, this.project.resolution, this.project.outRes); changed(true); } }, 'Right proportions'),
        h('button', { title: 'One composition pixel = one output pixel, around the middle of the slice', onclick: () => { for (const x of all) trueSlice(x, this.project.resolution, this.project.outRes, true); changed(true); } }, '1:1 pixels')),
      h('b', {}, 'Soft edge / edge blend'),
      range('Left', s.feather, 'l', 0, 0.5, 0.005), range('Right', s.feather, 'r', 0, 0.5, 0.005),
      range('Top', s.feather, 't', 0, 0.5, 0.005), range('Bottom', s.feather, 'b', 0, 0.5, 0.005),
      range('Blend gamma', s, 'gamma', 0.5, 4, 0.05),
      h('b', {}, 'Transform'),
      h('div', { class: 'group' },
        h('label', { class: 'group' }, h('input', { type: 'checkbox', checked: !!s.flipH, onchange: (e) => { for (const x of all) x.flipH = e.target.checked; changed(); } }), 'Flip H'),
        h('label', { class: 'group' }, h('input', { type: 'checkbox', checked: !!s.flipV, onchange: (e) => { for (const x of all) x.flipV = e.target.checked; changed(); } }), 'Flip V')),
      field('Rotate', select([['0', '0°'], ['1', '90°'], ['2', '180°'], ['3', '270°']], String(s.rot || 0), (v) => { for (const x of all) x.rot = +v; changed(); })),
      helpTop('Turns / mirrors the picture inside the slice (projector on its side, rear projection, ceiling mount).'),
      h('b', {}, 'Colour'),
      range('Brightness', s, 'brightness', 0, 2, 0.01), range('Contrast', s, 'contrast', 0, 2, 0.01),
      range('Red', s.rgb, 0, 0, 2, 0.01), range('Green', s.rgb, 1, 0, 2, 0.01), range('Blue', s.rgb, 2, 0, 2, 0.01),
      helpTop('Match projectors to each other: brightness, contrast and the red / green / blue gain of this slice.'),
      h('b', {}, 'Input mask'),
      s.mask ? h('div', {},
        h('label', { class: 'group' }, h('input', { type: 'checkbox', checked: !!s.mask.invert, onchange: (e) => { s.mask.invert = e.target.checked; changed(); } }), 'Invert (cut the shape out)'),
        range('Mask soft edge', s.mask, 'feather', 0, 0.2, 0.002),
        h('div', { class: 'group' },
          h('button', { onclick: () => { s.mask.points = rectPts(s.input); changed(true); } }, 'Reset to slice'),
          h('button', { class: 'danger', onclick: () => { s.mask = null; changed(true); } }, 'Remove mask')))
        : h('button', { onclick: () => { s.mask = { points: rectPts(s.input), invert: false, feather: 0 }; ed.target = 'smask'; changed(true); } }, '+ Polygon mask'),
      helpTop('A polygon on the left view: only what is inside it reaches the slice (inverted: everything except it). Drag the orange points, double-click an edge = new point, Delete = remove the chosen point.'),
    ));
    const mk = ed.target === 'mask' ? ed.mask : null;
    if (mk) box.append(sec('MASK · ' + mk.name,
      mk ? h('div', {},
        field('Name', h('input', { type: 'text', value: mk.name, onchange: (e) => { mk.name = e.target.value; this.renderInspector(); } })),
        h('label', { class: 'group' }, h('input', { type: 'checkbox', checked: !!mk.invert, onchange: (e) => { mk.invert = e.target.checked; changed(true); } }), 'Invert (black outside the shape)'),
        range('Soft edge', mk, 'feather', 0, 0.2, 0.002)) : null,
      helpTop('Black polygons over the finished output: hide doors, windows, a stage truss... Drag the red points on the right view, double-click an edge = new point, Delete = remove the chosen point, arrows nudge (Shift = 10 px).')));
    box.append(sec('SLICE EFFECTS', ...this.effectsEditor(mp.effects, () => this.renderInspector(), 'Effects on what the slices of all screens take, after the global effects. Slice Chase, Slice Bump and Slice Tracer make the slices play to the music; they can also be added to a node, a layer or the global effects.')));
    box.append(this.stepsSection(sec));
  }
}

const rectPts = (R) => [[R.x, R.y], [R.x + R.w, R.y], [R.x + R.w, R.y + R.h], [R.x, R.y + R.h]];

// effect presets and favourites live on this computer (shared by all projects)
const FX_PRESETS_KEY = 'resonance.fxPresets', FX_FAVS_KEY = 'resonance.fxFavs';
function fxPresets() { try { return JSON.parse(localStorage.getItem(FX_PRESETS_KEY)) || {}; } catch (_) { return {}; } }
function saveFxPresets(o) { localStorage.setItem(FX_PRESETS_KEY, JSON.stringify(o)); }
function fxFavs() { try { return JSON.parse(localStorage.getItem(FX_FAVS_KEY)) || []; } catch (_) { return []; } }
function saveFavs(a) { localStorage.setItem(FX_FAVS_KEY, JSON.stringify(a)); }
const NODE_PRESETS_KEY = 'resonance.nodePresets';
function nodePresets() { try { return JSON.parse(localStorage.getItem(NODE_PRESETS_KEY)) || []; } catch (_) { return []; } }
function saveNodePresets(a) { localStorage.setItem(NODE_PRESETS_KEY, JSON.stringify(a)); }
// presets from an opened project file are added to this computer's presets (existing names are kept)
function mergePresets(pr) {
  if (!pr) return 0;
  let n = 0;
  const fx = fxPresets();
  for (const id in pr.fx || {}) for (const p of pr.fx[id]) { const l = (fx[id] ||= []); if (!l.some((x) => x.name === p.name)) { l.push(p); n++; } }
  saveFxPresets(fx);
  saveFavs([...new Set([...fxFavs(), ...(pr.favs || [])])]);
  const np = nodePresets();
  for (const p of pr.nodes || []) if (!np.some((x) => x.name === p.name)) { np.push(p); n++; }
  saveNodePresets(np);
  const pl = getPalettes();
  for (const k in pr.palettes || {}) if (!pl[k]) { pl[k] = pr.palettes[k]; n++; }
  setPalettes(pl);
  return n;
}
function applyFxPreset(fx, pr) {
  for (const k in pr.params) {
    const p = fx.params[k];
    if (!p) continue;
    p.set(pr.params[k].value);
    p.mod = pr.params[k].mod ? { ...p.mod, ...pr.params[k].mod } : { ...p.mod, src: 'none' };
    if (p.spd) p.spd.set(pr.params[k].spd || 0);
  }
}

function clipStyle(c) {
  if (c.type === 'generator') {
    let hsh = 0;
    for (const ch of c.genId) hsh = (hsh * 31 + ch.charCodeAt(0)) % 360;
    return `background: linear-gradient(135deg, hsl(${hsh},60%,22%), hsl(${(hsh + 60) % 360},60%,12%))`;
  }
  const colors = { patch: '#2c1446', shader: '#3a2a10', video: '#10283a', image: '#1d3a10', camera: '#3a1030', ndi: '#103a35' };
  return `background:${colors[c.type] || '#222'}`;
}

(sessionStorage.getItem('resonance.skipSplash') || /[?&]recover=/.test(location.search) ? (sessionStorage.removeItem('resonance.skipSplash'), Promise.resolve()) : playSplash()).then(() => {
  try {
    window.app = new App();
    setupCollapse(); setupHelp();
    setupDropdowns();
    setupClaudeNotes(window.app);
    // start-up sound once the app is loaded (Settings → App → Start-up sound)
    if (localStorage.getItem('resonance.startSound') !== '0') { const snd = new Audio('assets/sounds/startup.wav'); snd.volume = 0.9; snd.play().catch(() => {}); }
  } catch (e) {
    document.body.innerHTML = `<pre style="padding:20px;color:#f88">Resonance failed to start:\n${e.stack || e}</pre>`;
  }
});

