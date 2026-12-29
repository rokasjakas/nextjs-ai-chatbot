// Performance log: what each frame costs and why a frame was slow.
//  - CPU time of every part of a frame (each node / generator, effects, previews, UI) via begin/end marks
//  - GPU time from timer queries (EXT_disjoint_timer_query_webgl2): one part is sampled per frame in turn, plus the
//    whole frame, so the cost of every node on the graphics card shows up within a few frames without slowing it
//  - events: shader compiles (and how long they blocked), simulations created, buffers allocated, UI tasks, context loss
//  - hitches: every frame slower than ~70 ms is kept with what ran in it (the top costs and the events)
// The log is written to a file (desktop app: <user data>/logs/perf-*.log) and is shown in the Performance window.
const now = () => performance.now();
const RING = (arr, max, v) => { arr.push(v); if (arr.length > max) arr.splice(0, arr.length - max); };

export const perf = {
  frameN: 0,
  stats: new Map(),     // label -> { cpu (avg ms), cpuMax, gpu (avg ms), seen (frame) }
  hitches: [],          // { t, ms, cpu, gpu, top: [[label, ms]], ev: [text] }
  events: [],           // { t, kind, text, ms }
  frame: { cpu: 0, gpu: 0, interval: 16.7, fps: 60 },
  lines: [],            // pending lines for the log file
  gpuOk: false,
  _parts: [], _ev: [], _stack: [], _t0: 0,
};

let gl = null, ext = null, pool = [], pending = [], active = null, gpuTarget = '', rr = 0, labelsPrev = [];
let fileSink = null, lastFlush = 0, lastSummary = 0, frameT0 = 0;

const stamp = () => new Date().toISOString().slice(11, 23);
function line(s) { RING(perf.lines, 4000, `${new Date().toISOString().replace('T', ' ').slice(0, 23)}  ${s}`); }

export function perfInit(glCtx, sink, header) {
  gl = glCtx; fileSink = sink || null;
  ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  perf.gpuOk = !!ext;
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  perf.gpuName = gpu;
  line(`=== Resonance ${header || ''} · GPU: ${gpu} · timer queries: ${ext ? 'yes' : 'no'} · parallel shader compile: ${gl.getExtension('KHR_parallel_shader_compile') ? 'yes' : 'no'}`);
  gl.canvas.addEventListener('webglcontextlost', () => perfEvent('gpu', 'WebGL CONTEXT LOST (the graphics driver reset or ran out of memory)', 0, true));
  gl.canvas.addEventListener('webglcontextrestored', () => perfEvent('gpu', 'WebGL context restored', 0, true));
  // UI tasks that block the page (menus, inspector rebuilds…): the browser reports every task over 50 ms
  try {
    new PerformanceObserver((list) => { for (const e of list.getEntries()) if (e.duration > 80) perfEvent('ui', `main thread busy ${e.duration.toFixed(0)} ms${perf._uiWhat ? ' (' + perf._uiWhat + ')' : ''}`, e.duration); })
      .observe({ type: 'longtask', buffered: false });
  } catch (_) {}
  // long frames as the browser saw them: how much was script (and whose), style / layout, and waiting to paint,
  // so a stall outside our own frame code shows where it went
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (e.duration < 120) continue;
        const end = e.startTime + e.duration;
        const scr = (e.scripts || []).reduce((a, x) => a + x.duration, 0);
        const top = (e.scripts || []).slice().sort((a, b) => b.duration - a.duration).slice(0, 2)
          .map((x) => `${(x.invoker || x.invokerType || '?').slice(0, 50)} ${x.duration.toFixed(0)}ms${x.sourceURL ? ' @' + x.sourceURL.split('/').pop() + (x.sourceFunctionName ? ':' + x.sourceFunctionName : '') : ''}`).join(', ');
        const lay = e.styleAndLayoutStart ? end - e.styleAndLayoutStart : 0;
        const ren = e.renderStart ? end - e.renderStart : 0;
        const idle = Math.max(0, e.duration - scr - lay);
        perfEvent('frame', `browser frame ${e.duration.toFixed(0)} ms: script ${scr.toFixed(0)} ms${top ? ' (' + top + ')' : ''}, style/layout ${lay.toFixed(0)} ms, rendering ${ren.toFixed(0)} ms, other / waiting ${idle.toFixed(0)} ms${document.hidden ? ', window hidden' : ''}${document.hasFocus() ? '' : ', window not focused'}`, e.duration, true);
      }
    }).observe({ type: 'long-animation-frame', buffered: false });
  } catch (_) {}
}

// an event: kind = compile | create | alloc | ui | gpu | info
export function perfEvent(kind, text, ms = 0, important = false) {
  const e = { t: stamp(), kind, text, ms: +ms.toFixed?.(1) || 0 };
  RING(perf.events, 300, e);
  perf._ev.push(`${kind}: ${text}`);
  if (important || ms >= 15 || kind === 'gpu') line(`[${kind}] ${text}${ms ? ` (${ms.toFixed(1)} ms)` : ''}`);
}

// CPU (and sometimes GPU) time of one part of the frame: const k = pBegin('label'); ... pEnd(k);
export function pBegin(label) {
  const k = { label, t: now(), q: null };
  if (ext && !active && label === gpuTarget) {
    const q = pool.pop() || gl.createQuery();
    gl.beginQuery(ext.TIME_ELAPSED_EXT, q); active = q; k.q = q;
  }
  return k;
}
export function pEnd(k) {
  const ms = now() - k.t;
  if (k.q) { gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push({ q: k.q, label: k.label }); active = null; }
  perf._parts.push([k.label, ms]);
  return ms;
}
// a simple wrapper for UI code
export function pTime(label, fn) { const k = pBegin(label); perf._uiWhat = label; try { return fn(); } finally { const ms = pEnd(k); perf._uiWhat = ''; if (ms > 30) perfEvent('ui', `${label} took ${ms.toFixed(0)} ms`, ms); } }

function stat(label) { let s = perf.stats.get(label); if (!s) { s = { cpu: 0, cpuMax: 0, gpu: 0, gpuN: 0, seen: 0 }; perf.stats.set(label, s); } return s; }

function pollGpu() {
  if (!ext) return;
  const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
  for (let i = 0; i < pending.length; i++) {
    const p = pending[i];
    if (!gl.getQueryParameter(p.q, gl.QUERY_RESULT_AVAILABLE)) continue;
    const ns = gl.getQueryParameter(p.q, gl.QUERY_RESULT);
    pending.splice(i--, 1); pool.push(p.q);
    if (disjoint) { perf.disjoint = (perf.disjoint || 0) + 1; const t = now(); if (!perf._djT || t - perf._djT > 5000) { perf._djT = t; perfEvent('gpu', `GPU timer disjoint (graphics card clock / power state changed; ${perf.disjoint} so far)`, 0); } }
    if (disjoint || p.label === '?') continue;
    const ms = ns / 1e6, s = stat(p.label);
    s.gpu = s.gpuN ? s.gpu * 0.8 + ms * 0.2 : ms; s.gpuN++;
    if (p.label === '[frame]') perf.frame.gpu = s.gpu;
  }
  if (pending.length > 40) { for (const p of pending.splice(0, pending.length - 40)) gl.deleteQuery(p.q); } // never piles up
}

export function frameBegin() {
  perf.frameN++;
  perf._parts.length = 0; perf._ev.length = 0;
  if (active) { try { gl.endQuery(ext.TIME_ELAPSED_EXT); } catch (_) {} pending.push({ q: active, label: '?' }); active = null; perf._fq = null; } // a part that threw never ended
  pollGpu();
  // GPU sampling: every other frame the whole frame, in between one of the parts in turn
  if (ext) {
    if (perf.frameN % 2 === 0 || !labelsPrev.length) gpuTarget = '[frame]';
    else gpuTarget = labelsPrev[(rr++) % labelsPrev.length];
  }
  frameT0 = now();
  if (ext && gpuTarget === '[frame]' && !active) { const q = pool.pop() || gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); active = q; perf._fq = q; }
}

// interval = time since the previous frame started (ms), as the screen saw it
export function frameEnd(interval) {
  if (perf._fq) { gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push({ q: perf._fq, label: '[frame]' }); perf._fq = null; active = null; }
  const cpu = now() - frameT0;
  const F = perf.frame;
  F.cpu = F.cpu * 0.9 + cpu * 0.1; F.interval = F.interval * 0.9 + interval * 0.1; F.fps = 1000 / Math.max(1, F.interval);
  const labels = new Set();
  for (const [label, ms] of perf._parts) {
    const s = stat(label);
    s.cpu = s.seen ? s.cpu * 0.9 + ms * 0.1 : ms; s.cpuMax = Math.max(s.cpuMax * 0.995, ms); s.seen = perf.frameN; s.last = ms;
    labels.add(label);
  }
  labelsPrev = [...labels];
  // forget parts that are gone
  if (perf.frameN % 120 === 0) for (const [k, s] of perf.stats) if (perf.frameN - s.seen > 600 && k !== '[frame]') perf.stats.delete(k);
  // a hitch: the frame took much longer than it should
  if (interval > 70 && perf.frameN > 30) {
    if (!perf._ev.length) perf.onSlow?.(interval, Math.max(cpu, perf._cpu0 || 0));   // the gap also holds the frame before
    const top = [...perf._parts].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([l, ms]) => [l, +ms.toFixed(1)]);
    const h = { t: stamp(), ms: Math.round(interval), cpu: +cpu.toFixed(1), gpu: +F.gpu.toFixed(1), top, ev: [...perf._ev] };
    RING(perf.hitches, 80, h);
    const why = cpu > interval * 0.6 ? 'CPU / driver blocked in this frame' : 'waited outside the frame (GPU busy, swap, or UI task)';
    h.why = why + (document.hidden ? '; window hidden' : '') + (typeof document.hasFocus === 'function' && !document.hasFocus() ? '; window not focused' : '');
    line(`[HITCH] ${h.ms} ms frame — ${why}; frame CPU ${h.cpu} ms, GPU avg ${h.gpu} ms; top: ${top.map(([l, m]) => `${l} ${m}ms`).join(', ')}${h.ev.length ? '; events: ' + h.ev.join(' | ') : ''}`);
  }
  perf._cpu0 = cpu;
  const t = now();
  if (t - lastSummary > 60000) { lastSummary = t; line('[summary] ' + summaryText(8).replace(/\n/g, ' · ')); }
  if (fileSink && perf.lines.length && t - lastFlush > 4000) flush();
}

export function flush() {
  lastFlush = now();
  if (!fileSink || !perf.lines.length) return;
  const txt = perf.lines.join('\n') + '\n'; perf._written = (perf._written || 0) + perf.lines.length; perf.lines.length = 0;
  try { fileSink(txt); } catch (_) {}
}

// the most expensive parts, sorted by GPU (when known) and CPU time
export function topParts(n = 20) {
  return [...perf.stats.entries()].filter(([k, s]) => k !== '[frame]' && perf.frameN - s.seen < 120)
    .sort((a, b) => (b[1].gpu + b[1].cpu) - (a[1].gpu + a[1].cpu)).slice(0, n);
}
export function summaryText(n = 10) {
  const F = perf.frame;
  const head = `${F.fps.toFixed(0)} fps · frame ${F.interval.toFixed(1)} ms · CPU ${F.cpu.toFixed(1)} ms${perf.gpuOk ? ` · GPU ${F.gpu.toFixed(1)} ms` : ''}`;
  return head + '\n' + topParts(n).map(([k, s]) => `${k}: CPU ${s.cpu.toFixed(2)} ms (max ${s.cpuMax.toFixed(1)})${s.gpuN ? `, GPU ${s.gpu.toFixed(2)} ms` : ''}`).join('\n');
}
export function reportText() {
  const out = [`Resonance performance report ${new Date().toISOString()}`, `GPU: ${perf.gpuName || '?'}`, perf.env || '', perf.load || '', '', summaryText(40), '', 'Recent slow frames:'];
  for (const h of perf.hitches.slice(-40)) out.push(`${h.t}  ${h.ms} ms (CPU ${h.cpu}, GPU ${h.gpu}) ${h.why ? h.why + ' · ' : ''}top: ${h.top.map(([l, m]) => `${l} ${m}`).join(', ')}${h.ev.length ? ' | ' + h.ev.join(' | ') : ''}`);
  out.push('', 'Recent events:');
  for (const e of perf.events.filter((x) => x.kind !== 'alloc' || x.ms > 5).slice(-120)) out.push(`${e.t}  [${e.kind}] ${e.text}${e.ms ? ` ${e.ms} ms` : ''}`);
  return out.join('\n');
}
