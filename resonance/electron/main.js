// Resonance - Electron main process
// Responsibilities: windows, permissions (audio/MIDI/loopback), NDI send/receive, auto-updates, file dialogs.
const { app, BrowserWindow, ipcMain, session, desktopCapturer, screen, dialog, shell, protocol, net, clipboard, Menu, systemPreferences } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

// app://resonance/... serves the UI (secure, same-origin for the output window, CORS-clean media textures)
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);
const SRC_ROOT = path.join(__dirname, '..', 'src');
function registerAppProtocol() {
  protocol.handle('app', (req) => {
    const u = new URL(req.url);
    const p = decodeURIComponent(u.pathname);
    if (p.startsWith('/@file/')) {
      // user media (videos/images) referenced by absolute path
      return net.fetch(pathToFileURL(p.slice('/@file/'.length)).toString(), { headers: req.headers });
    }
    const fp = path.normalize(path.join(SRC_ROOT, p));
    if (!fp.startsWith(SRC_ROOT)) return new Response('Forbidden', { status: 403 });
    return net.fetch(pathToFileURL(fp).toString());
  });
}

const MAC = process.platform === 'darwin';
let mainWin = null;
let allowClose = false; // the window X asks the renderer first (Save & Quit / Cancel)
const outputWins = new Map(); // screen id -> its output window

// ---------------------------------------------------------------- NDI ----
let ndi = null;
let ndiError = null;
try {
  ndi = require('@stagetimerio/grandiose');
} catch (e) {
  ndiError = String(e && e.message ? e.message : e);
}

const ndiSenders = new Map(); // screen id -> { s, name }
const ndiReceivers = new Map(); // id -> { receiver, running }

async function ndiStartSender(name, id = 'scr1') {
  if (!ndi) throw new Error('NDI module not available: ' + ndiError);
  let e = ndiSenders.get(id);
  if (!e || e.name !== name) {
    await ndiStopSender(id);
    e = { s: await ndi.send({ name, clockVideo: false, clockAudio: false }), name };
    ndiSenders.set(id, e);
  }
  return e.s.sourcename ? e.s.sourcename() : name;
}

// one sender, or all of them (no id)
async function ndiStopSender(id) {
  for (const [k, e] of [...ndiSenders]) {
    if (id && k !== id) continue;
    ndiSenders.delete(k);
    try { await e.s.destroy(); } catch (_) {}
  }
}

ipcMain.handle('ndi:status', () => ({
  available: !!ndi,
  error: ndiError,
  version: ndi && ndi.version ? ndi.version() : null,
  sending: ndiSenders.size > 0,
  connections: [...ndiSenders.values()].reduce((n, e) => n + (e.s.connections ? e.s.connections() : 0), 0),
}));
ipcMain.handle('ndi:start', (_e, name, id) => ndiStartSender(name || 'Resonance', id));
ipcMain.handle('ndi:stop', (_e, id) => ndiStopSender(id));

// Video frames from renderer. Renderer waits for 'ndi:ack' before sending another (back-pressure).
ipcMain.on('ndi:frame', async (e, f) => {
  try {
    const snd = ndiSenders.get(f.id || 'scr1');
    if (snd) {
      await snd.s.video({
        xres: f.w,
        yres: f.h,
        frameRateN: Math.round(f.fps * 1000),
        frameRateD: 1000,
        fourCC: ndi.FOURCC_RGBA,
        pictureAspectRatio: f.w / f.h,
        frameFormatType: ndi.FORMAT_TYPE_PROGRESSIVE,
        lineStrideBytes: f.w * 4,
        data: Buffer.from(f.data.buffer, f.data.byteOffset, f.data.byteLength),
      });
    }
  } catch (err) {
    console.error('NDI send error', err);
  }
  if (!e.sender.isDestroyed()) e.sender.send('ndi:ack', f.id);
});

ipcMain.handle('ndi:find', async () => {
  if (!ndi) return [];
  const finder = await ndi.find({ showLocalSources: true });
  await finder.wait(2500).catch(() => {});
  const list = finder.sources();
  await finder.destroy().catch(() => {});
  return list;
});

ipcMain.handle('ndi:recv-start', async (e, { id, source }) => {
  if (!ndi) throw new Error('NDI module not available');
  await stopReceiver(id);
  const receiver = await ndi.receive({
    source,
    colorFormat: ndi.COLOR_FORMAT_RGBX_RGBA,
    bandwidth: ndi.BANDWIDTH_HIGHEST,
    allowVideoFields: false,
    name: 'Resonance In ' + id,
  });
  const entry = { receiver, running: true, pending: false };
  ndiReceivers.set(id, entry);
  const wc = e.sender;
  (async () => {
    while (entry.running) {
      try {
        const fr = await receiver.video(1000);
        if (!entry.running || wc.isDestroyed()) break;
        if (entry.pending) continue; // drop frame, renderer still busy
        entry.pending = true;
        wc.send('ndi:in-frame', { id, w: fr.xres, h: fr.yres, stride: fr.lineStrideBytes, data: fr.data });
      } catch (err) {
        if (!entry.running) break;
        // timeouts are normal when the source is idle
        await new Promise((r) => setTimeout(r, 50));
      }
    }
  })();
  return true;
});
ipcMain.on('ndi:in-ack', (_e, id) => {
  const r = ndiReceivers.get(id);
  if (r) r.pending = false;
});

async function stopReceiver(id) {
  const r = ndiReceivers.get(id);
  if (!r) return;
  r.running = false;
  ndiReceivers.delete(id);
  try { await r.receiver.destroy?.(); } catch (_) {}
}
ipcMain.handle('ndi:recv-stop', (_e, id) => stopReceiver(id));

// ----------------------------------------------------- output window ----
ipcMain.handle('displays:list', () =>
  screen.getAllDisplays().map((d, i) => ({
    id: d.id,
    label: `Display ${i + 1} (${d.size.width}x${d.size.height})${d.id === screen.getPrimaryDisplay().id ? ' primary' : ''}`,
    bounds: d.bounds,
  }))
);

ipcMain.handle('output:place', (_e, { displayId, fullscreen, id }) => {
  const outputWin = outputWins.get(id || 'scr1');
  if (!outputWin || outputWin.isDestroyed()) return false;
  const d = screen.getAllDisplays().find((x) => x.id === displayId) || screen.getPrimaryDisplay();
  // Mac: the simple full screen, on the same desktop (the normal one slides to a space of its own)
  const full = (on) => (MAC ? outputWin.setSimpleFullScreen(on) : outputWin.setFullScreen(on));
  full(false);
  outputWin.setBounds(d.bounds);
  if (fullscreen) full(true);
  return true;
});

// ----------------------------------------------------- presets / files ---
ipcMain.handle('file:save-json', async (_e, { name, json }) => {
  const r = await dialog.showSaveDialog(mainWin, {
    defaultPath: name || 'resonance-project.json',
    filters: [{ name: 'Resonance project', extensions: ['json'] }],
  });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, json, 'utf8');
  return r.filePath;
});
ipcMain.handle('file:open-json', async () => {
  const r = await dialog.showOpenDialog(mainWin, {
    properties: ['openFile'],
    filters: [{ name: 'Resonance project', extensions: ['json'] }],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  return fs.readFileSync(r.filePaths[0], 'utf8');
});

// ----------------------------------------------------- shows (whole sessions) ---
// Shows live in Documents/Resonance/Shows as .rshow files (JSON). Recent shows are remembered in the app's data
// folder. Writes go to a temp file first and are then renamed, so a crash never leaves half a show behind.
const SHOW_EXT = '.rshow';
const showsDir = () => { const d = path.join(app.getPath('documents'), 'Resonance', 'Shows'); fs.mkdirSync(d, { recursive: true }); return d; };
const recentFile = () => path.join(app.getPath('userData'), 'recent-shows.json');
function readRecent() { try { return JSON.parse(fs.readFileSync(recentFile(), 'utf8')).filter((r) => r && r.path); } catch (_) { return []; } }
function addRecent(p) {
  const list = readRecent().filter((r) => path.resolve(r.path) !== path.resolve(p));
  list.unshift({ path: p, name: path.basename(p).replace(/\.(rshow|json)$/i, ''), time: Date.now() });
  try { fs.writeFileSync(recentFile(), JSON.stringify(list.slice(0, 20), null, 1)); } catch (_) {}
  try { app.addRecentDocument(p); } catch (_) {}
}
function writeAtomic(p, text) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, text, 'utf8');
  try { if (fs.existsSync(p)) fs.copyFileSync(p, p + '.bak'); } catch (_) {}
  fs.renameSync(tmp, p);
}
const statOf = (p) => { try { const st = fs.statSync(p); return { exists: true, mtime: st.mtimeMs, size: st.size }; } catch (_) { return { exists: false }; } };
ipcMain.handle('show:list', () => {
  const dir = showsDir();
  let files = [];
  try {
    files = fs.readdirSync(dir).filter((f) => /\.(rshow|json)$/i.test(f)).map((f) => { const p = path.join(dir, f); return { path: p, name: f.replace(/\.(rshow|json)$/i, ''), ...statOf(p) }; })
      .sort((a, b) => b.mtime - a.mtime);
  } catch (_) {}
  return { dir, recent: readRecent().map((r) => ({ ...r, ...statOf(r.path) })), files };
});
ipcMain.handle('show:read', (_e, p) => { const text = fs.readFileSync(p, 'utf8'); addRecent(p); return { path: p, text }; });
ipcMain.handle('show:write', (_e, { path: p, json }) => { writeAtomic(p, json); addRecent(p); return p; });
ipcMain.handle('show:save-as', async (_e, { name, json }) => {
  const r = await dialog.showSaveDialog(mainWin, {
    defaultPath: path.join(showsDir(), (name || 'My show').replace(/[\\/:*?"<>|]/g, '_') + SHOW_EXT),
    filters: [{ name: 'Resonance show', extensions: ['rshow'] }, { name: 'Resonance project (old)', extensions: ['json'] }],
  });
  if (r.canceled || !r.filePath) return null;
  writeAtomic(r.filePath, json); addRecent(r.filePath);
  return r.filePath;
});
ipcMain.handle('show:open-dialog', async () => {
  const r = await dialog.showOpenDialog(mainWin, { defaultPath: showsDir(), properties: ['openFile'], filters: [{ name: 'Resonance show', extensions: ['rshow', 'json'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  const p = r.filePaths[0];
  const text = fs.readFileSync(p, 'utf8'); addRecent(p);
  return { path: p, text };
});
ipcMain.handle('show:forget', (_e, p) => {
  const list = readRecent().filter((r) => path.resolve(r.path) !== path.resolve(p));
  try { fs.writeFileSync(recentFile(), JSON.stringify(list, null, 1)); } catch (_) {}
  return true;
});
ipcMain.handle('show:reveal', (_e, p) => { if (p && fs.existsSync(p)) shell.showItemInFolder(p); else shell.openPath(showsDir()); return true; });
// a show double-clicked in Explorer: the path arrives on the command line (first start) or via second-instance
const showFromArgs = (argv) => argv.slice(1).find((a) => /\.(rshow)$/i.test(a) && fs.existsSync(a)) || null;
let pendingShow = showFromArgs(process.argv);
ipcMain.handle('show:pending', () => { const p = pendingShow; pendingShow = null; return p; });

// ---------------------------------------------------------- updates -----
let updater = null, macVersion = '';
function setupUpdater() {
  if (!app.isPackaged) return;
  try {
    updater = require('electron-updater').autoUpdater;
  } catch (_) {
    return;
  }
  // Mac: only a build signed with an Apple developer certificate may replace itself, so there the button opens the download
  updater.autoDownload = !MAC;
  updater.autoInstallOnAppQuit = !MAC;
  const send = (status, extra) => mainWin && !mainWin.isDestroyed() && mainWin.webContents.send('update:status', { status, ...extra });
  updater.on('checking-for-update', () => send('checking'));
  updater.on('update-available', (i) => { macVersion = i.version; send(MAC ? 'download' : 'available', { version: i.version }); });
  updater.on('update-not-available', () => send('none'));
  updater.on('download-progress', (p) => send('downloading', { percent: Math.round(p.percent) }));
  updater.on('update-downloaded', (i) => send('ready', { version: i.version }));
  updater.on('error', (err) => send('error', { message: String(err && err.message ? err.message : err) }));
  updater.checkForUpdates().catch(() => {});
  setInterval(() => updater.checkForUpdates().catch(() => {}), 1000 * 60 * 60);
}
ipcMain.handle('update:check', () => (updater ? updater.checkForUpdates().then(() => true).catch(() => false) : false));
ipcMain.handle('update:install', () => {
  if (MAC) { if (macVersion) shell.openExternal(`https://github.com/rokasjakas/nextjs-ai-chatbot/releases/download/v${macVersion}/Resonance-Mac-${macVersion}.dmg`); return; }
  // silent install: the renderer shows its own dark branded overlay, NSIS runs without its wizard,
  // replaces the old version in place and relaunches the new one.
  if (updater) setTimeout(() => { allowClose = true; updater.quitAndInstall(true, true); }, 3300); // let the update screen build the logo first
});

// Remove installers left behind by previous updates (%LOCALAPPDATA%/resonance-updater) so old versions don't pile up.
function cleanupOldUpdates() {
  try {
    const dir = path.join(process.env.LOCALAPPDATA || app.getPath('appData'), 'resonance-updater');
    if (!fs.existsSync(dir)) return;
    // runs before the updater starts: anything left here is from an update that's already installed
    const walk = (d) => {
      for (const f of fs.readdirSync(d)) {
        const fp = path.join(d, f);
        if (fs.statSync(fp).isDirectory()) walk(fp);
        else if (/\.(exe|blockmap)$/i.test(f)) fs.rmSync(fp, { force: true });
      }
    };
    walk(dir);
  } catch (_) {}
}
ipcMain.handle('app:version', () => app.getVersion());

// ---------------------------------------------------------------- Art-Net timecode (UDP)
// OpTimeCode (0x9700) packets from a lighting console / show controller -> the timecode page
let artnetSock = null;
function artnetStop() { if (artnetSock) { try { artnetSock.close(); } catch (_) {} artnetSock = null; } }
ipcMain.handle('tc:artnet-start', (_e, port) => new Promise((resolve) => {
  artnetStop();
  const dgram = require('dgram');
  const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  let done = false;
  sock.on('error', (err) => { if (!done) { done = true; resolve({ ok: false, error: err.message }); } artnetStop(); });
  sock.on('message', (b) => {
    if (b.length < 19 || b.toString('latin1', 0, 8) !== 'Art-Net\0' || b.readUInt16LE(8) !== 0x9700) return;
    const fps = [24, 25, 29.97, 30][b[18] & 3];
    if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('tc:artnet', { f: b[14], s: b[15], m: b[16], h: b[17], fps });
  });
  sock.bind(port || 6454, () => { done = true; artnetSock = sock; resolve({ ok: true }); });
}));
ipcMain.handle('tc:artnet-stop', () => artnetStop());

// ---------------------------------------------------------- PC resources (CPU / RAM / GPU) -----
// CPU: whole-system load from os.cpus() deltas. RAM: system used / total + this app. GPU (Windows): a hidden
// PowerShell reads the GPU performance counters through CIM (class names are not localized, so it works on any
// Windows language) once a second: 3D engine load and dedicated video memory in use.
const os = require('os');
let cpuPrev = null, gpuStat = null, gpuProc = null;
function cpuLoad() {
  const t = os.cpus().reduce((o, c) => { for (const k in c.times) o[k] = (o[k] || 0) + c.times[k]; return o; }, {});
  const total = Object.values(t).reduce((x, y) => x + y, 0);
  let pct = null;
  if (cpuPrev) { const dt = total - cpuPrev.total, di = t.idle - cpuPrev.idle; if (dt > 0) pct = Math.max(0, Math.min(100, (1 - di / dt) * 100)); }
  cpuPrev = { total, idle: t.idle };
  return pct;
}
// Mac: "free" memory leaves out what the system only keeps as a cache, so the memory really in use comes from vm_stat
let macUsed = null, macAsk = 0;
function macRam() {
  if (!MAC || Date.now() - macAsk < 2000) return; macAsk = Date.now();
  require('child_process').execFile('/usr/bin/vm_stat', (err, out) => {
    if (err) return;
    const page = +(/page size of (\d+)/.exec(out)?.[1] || 16384), n = (k) => +(new RegExp(k + ':\\s+(\\d+)').exec(out)?.[1] || 0);
    const used = (n('Pages active') + n('Pages wired down') + n('Pages occupied by compressor')) * page; if (used > 0) macUsed = used;
  });
}
// one line of the reader: "<video memory>|pid_12_luid_0x0_0xC5D5_phys_0_eng_0_engtype_3D=14;..." -> the load of every graphics card on
// its own (a laptop has two; their loads must not be added up) and how much of it is Resonance
function gpuLine(l, mine = null) {
  const k = l.indexOf('|'); if (k < 0) return null;
  let own = mine; if (!own) { try { own = new Set(app.getAppMetrics().map((m) => m.pid)); } catch (_) { own = new Set(); } }
  const cards = new Map();
  for (const x of l.slice(k + 1).split(';')) {
    const r = /pid_(\d+)_luid_(\w+?)_phys_(\d+).*=(\d+)\s*$/.exec(x); if (!r) continue;
    const c = cards.get(r[2] + r[3]) || { load: 0, app: 0 }; cards.set(r[2] + r[3], c); c.load += +r[4]; if (own.has(+r[1])) c.app += +r[4];
  }
  const list = [...cards.values()].map((c) => ({ load: Math.min(100, c.load), app: Math.min(100, c.app) })).sort((a, b) => b.app - a.app || b.load - a.load), vram = parseFloat(l.slice(0, k));
  return { load: list[0]?.load || 0, app: list[0]?.app || 0, cards: list, vram: Number.isFinite(vram) ? vram : null };
}
function gpuStart() {
  if (gpuProc || process.platform !== 'win32') return;
  const ps = "$ErrorActionPreference='SilentlyContinue'; while($true){ " +
    "$u = (Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine | Where-Object { $_.UtilizationPercentage -gt 0 -and $_.Name -like '*engtype_3D' } | ForEach-Object { $_.Name + '=' + $_.UtilizationPercentage }) -join ';'; " +
    "$m = (Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory | Measure-Object -Property DedicatedUsage -Sum).Sum; " +
    "[Console]::Out.WriteLine(\"$m|$u\"); [Console]::Out.Flush(); Start-Sleep -Milliseconds 900 }";
  try {
    gpuProc = require('child_process').spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps], { windowsHide: true });
    let buf = '';
    gpuProc.stdout.on('data', (d) => {
      buf += d.toString();
      const lines = buf.split(/\r?\n/); buf = lines.pop();
      for (const l of lines) { const g = gpuLine(l); if (g) gpuStat = { ...g, t: Date.now() }; }
    });
    gpuProc.on('exit', () => { gpuProc = null; });
    gpuProc.on('error', () => { gpuProc = null; });
  } catch (_) { gpuProc = null; }
}
app.on('will-quit', () => { try { gpuProc?.kill(); } catch (_) {} });
ipcMain.handle('sys:stats', () => {
  gpuStart(); macRam();
  let appMem = 0, appCpu = 0;
  try { for (const m of app.getAppMetrics()) { appMem += m.memory?.workingSetSize || 0; appCpu += m.cpu?.percentCPUUsage || 0; } } catch (_) {}
  const g = gpuStat && Date.now() - gpuStat.t < 5000 ? gpuStat : null;
  return {
    cpu: cpuLoad(), cores: os.cpus().length, appCpu: appCpu / Math.max(1, os.cpus().length),
    ramUsed: macUsed ?? os.totalmem() - os.freemem(), ramTotal: os.totalmem(), appMem: appMem * 1024,
    gpu: g ? g.load : null, gpuApp: g ? g.app : null, gpuCards: g ? g.cards : null, vram: g ? g.vram : null,
  };
});

let closeAcked = false;
ipcMain.on('app:close-ack', () => { closeAcked = true; });
ipcMain.on('app:quit', () => { allowClose = true; if (mainWin && !mainWin.isDestroyed()) mainWin.close(); else app.quit(); });

// ---------------------------------------------------------- windows -----
function createMain() {
  const area = screen.getPrimaryDisplay().workAreaSize;   // never bigger than the screen (laptops)
  mainWin = new BrowserWindow({
    width: Math.min(1600, area.width),
    height: Math.min(960, area.height),
    minWidth: 1200,
    minHeight: 720,
    backgroundColor: '#0b0c10',
    show: false, // shown on first paint: no white flash, no frozen blank window
    icon: path.join(__dirname, '..', 'src', 'assets', 'icon.png'),
    title: 'Resonance',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  // Output windows are opened by the renderer, one per screen: window.open('output.html?s=<screen id>')
  mainWin.webContents.setWindowOpenHandler(({ url }) => {
    if (/\/output\.html(\?|$)/.test(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          frame: false,
          backgroundColor: '#000000',
          autoHideMenuBar: true,
          title: 'Resonance Output',
          webPreferences: { backgroundThrottling: false },
        },
      };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWin.webContents.on('did-create-window', (win, details) => {
    const id = new URL(details.url).searchParams.get('s') || 'scr1';
    outputWins.set(id, win);
    win.on('closed', () => { if (outputWins.get(id) === win) outputWins.delete(id); });
  });

  mainWin.once('ready-to-show', () => { mainWin.maximize(); mainWin.show(); });   // always over the whole screen
  mainWin.loadURL('app://resonance/index.html');
  // the page crashed (out of memory, graphics driver…): the window would stay black for good. Load it again;
  // the show comes back from the autosave (saved every 5 s) and the page says what happened
  let crashes = [];
  mainWin.webContents.on('render-process-gone', (_e, d) => {
    if (d.reason === 'clean-exit' || allowClose) return;
    const now = Date.now(); crashes = crashes.filter((t) => now - t < 60000); crashes.push(now);
    perfAppend(`${stampNow()}  [main] main window crashed (${d.reason}, exit ${d.exitCode}) - reloading${crashes.length > 2 ? ' without the autosave (crashed 3 times in a minute)' : ''}\n`);
    setTimeout(() => { if (mainWin && !mainWin.isDestroyed()) mainWin.loadURL(`app://resonance/index.html?recover=${encodeURIComponent(d.reason)}${crashes.length > 2 ? '&safe=1' : ''}`); }, 400);
  });
  mainWin.on('unresponsive', () => perfAppend(`${stampNow()}  [main] main window not responding\n`));
  mainWin.on('responsive', () => perfAppend(`${stampNow()}  [main] main window responding again\n`));
  // X: the renderer shows its Save & Quit / Cancel dialog; if the page does not answer (hung), close anyway
  let closeAsked = 0;
  mainWin.on('close', (e) => {
    if (allowClose) return;
    e.preventDefault();
    const now = Date.now();
    if (closeAsked && now - closeAsked < 4000 && !closeAcked) { allowClose = true; mainWin.close(); return; }
    closeAsked = now; closeAcked = false;
    mainWin.webContents.send('app:close-request');
  });
  mainWin.on('closed', () => {
    mainWin = null;
    for (const w of outputWins.values()) if (!w.isDestroyed()) w.close();
  });
}

// performance: use the dedicated GPU on hybrid laptops and never fall back to software rendering
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
// Windows: how the finished window reaches the screen. Which one runs smoothly depends on the computer (laptops with two
// graphics cards), so Settings can change it; it is used from the next start.
//   direct  = DirectComposition on the fast graphics card (the usual way)
//   safe    = without DirectComposition (0.8.4 used it for everybody: on some laptops the picture then stutters all the time)
//   display = DirectComposition, the graphics card is left for Windows to choose
const GFX = ['direct', 'safe', 'display'];
const gfxFile = () => path.join(app.getPath('userData'), 'graphics.json');
function gfxRead() { try { const m = JSON.parse(fs.readFileSync(gfxFile(), 'utf8')).mode; return GFX.includes(m) ? m : 'direct'; } catch (_) { return 'direct'; } }
function gfxWrite(mode) { try { fs.writeFileSync(gfxFile(), JSON.stringify({ mode: GFX.includes(mode) ? mode : 'direct' })); return true; } catch (_) { return false; } }
const gfxActive = process.platform === 'win32' ? gfxRead() : 'direct';
if (gfxActive === 'safe') app.commandLine.appendSwitch('disable_direct_composition');
if (gfxActive !== 'display') app.commandLine.appendSwitch('force_high_performance_gpu');
ipcMain.handle('gfx:get', async () => {
  let cards = ''; try { cards = ((await app.getGPUInfo('basic')).gpuDevice || []).map((d) => `${d.vendorId}/${d.deviceId}${d.active ? ' (in use)' : ''}`).join(', '); } catch (_) {}
  return { mode: gfxRead(), active: gfxActive, cards, version: app.getVersion(), displays: screen.getAllDisplays().map((d) => `${d.size.width}x${d.size.height} ${d.displayFrequency} Hz x${d.scaleFactor}`).join(', ') };
});
// a window that is not fully opaque is always put together by Windows itself (see src/ui/steady.js)
ipcMain.handle('gfx:steady', (_e, on) => { if (mainWin && !mainWin.isDestroyed()) mainWin.setOpacity(on ? 0.996 : 1); });
ipcMain.handle('gfx:set', (_e, mode) => gfxWrite(mode));
// Mac: what the computer is playing (macOS 13 or newer; asks for the Screen & System Audio Recording permission)
if (MAC) app.commandLine.appendSwitch('enable-features', 'MacLoopbackAudioForScreenShare,MacSckSystemAudioLoopbackOverride');
// NOTE: no 'disable-frame-rate-limit': it unlocks rendering from the monitor's refresh, the GPU then renders
// 1000+ frames nobody sees and the screen itself only updates a few times per second.
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
// Windows: do not work out whether other windows cover this one (a pop-up or a recorder over it must not pause the picture)
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
if (process.platform === 'win32') app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// one Resonance at a time: a second start (e.g. double-clicking a show) hands its file to the running window
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', (_e, argv) => {
  const p = showFromArgs(argv);
  if (mainWin) { if (mainWin.isMinimized()) mainWin.restore(); mainWin.focus(); if (p) mainWin.webContents.send('show:open-file', p); }
});

// Mac: a double-clicked show arrives as an event; Cmd+Q closes the window the same way as its red button
app.on('open-file', (e, p) => {
  e.preventDefault(); if (!/\.rshow$/i.test(p)) return;
  if (mainWin && !mainWin.webContents.isLoading()) mainWin.webContents.send('show:open-file', p); else pendingShow = p;
});
function macMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Resonance', submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] },
    { label: 'Edit', submenu: [{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'togglefullscreen' }, { type: 'separator' }, { role: 'front' }] },
  ]));
}

// ------------------------------------------------- performance log ---
// <user data>/logs/perf-YYYY-MM-DD.log: slow frames, shader compiles, GPU resets… (the renderer sends batches)
const logsDir = () => { const d = path.join(app.getPath('userData'), 'logs'); fs.mkdirSync(d, { recursive: true }); return d; };
const perfFile = () => path.join(logsDir(), `perf-${new Date().toISOString().slice(0, 10)}.log`);
function perfAppend(txt) {
  try {
    const f = perfFile();
    let size = 0; try { size = fs.statSync(f).size; } catch (_) {}
    if (size > 20 * 1048576) return; // a day's file stops at 20 MB
    fs.appendFileSync(f, txt);
  } catch (_) {}
}
function perfCleanup() {
  try { const d = logsDir(); for (const n of fs.readdirSync(d)) { const p = path.join(d, n); if (/^perf-.*\.log$/.test(n) && Date.now() - fs.statSync(p).mtimeMs > 14 * 864e5) fs.unlinkSync(p); } } catch (_) {}
}
const stampNow = () => new Date().toISOString().replace('T', ' ').slice(0, 23);
ipcMain.on('perf:log', (_e, txt) => { if (typeof txt === 'string') perfAppend(txt); });
ipcMain.handle('perf:reveal', () => { const f = perfFile(); if (fs.existsSync(f)) shell.showItemInFolder(f); else shell.openPath(logsDir()); return true; });
ipcMain.handle('notes:send', async (_e, { txt, url }) => {
  clipboard.writeText(String(txt || ''));
  let file = null;
  try {
    const d = path.join(app.getPath('documents'), 'Resonance', 'Notes'); fs.mkdirSync(d, { recursive: true });
    file = path.join(d, `claude-notes-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.txt`);
    fs.writeFileSync(file, String(txt || ''), 'utf8');
  } catch (_) { file = null; }
  if (/^https:\/\//.test(url || '')) shell.openExternal(url);
  return file;
});
ipcMain.handle('perf:save-report', async (_e, txt) => {
  const r = await dialog.showSaveDialog(mainWin, { defaultPath: `resonance-performance-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.txt`, filters: [{ name: 'Text', extensions: ['txt'] }] });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, txt, 'utf8'); return r.filePath;
});
// the graphics process crashing / being reset is the usual cause of a full freeze: keep it in the log
app.on('child-process-gone', (_e, d) => {
  // graphics that die right after the start: the next start uses the other way of drawing
  if (d.type === 'GPU' && d.reason !== 'clean-exit' && d.reason !== 'killed' && gfxActive !== 'direct' && process.uptime() < 30) gfxWrite('direct');
});
app.on('child-process-gone', (_e, d) => perfAppend(`${stampNow()}  [main] ${d.type} process gone: ${d.reason} (exit ${d.exitCode})${d.name ? ' ' + d.name : ''}\n`));
app.on('render-process-gone', (_e, _wc, d) => perfAppend(`${stampNow()}  [main] renderer gone: ${d.reason} (exit ${d.exitCode})\n`));

// memory of the app's processes once a minute (a crash after a long session is usually memory running out)
setInterval(() => {
  try {
    const m = app.getAppMetrics(), mb = (k) => (k / 1024).toFixed(0);
    const rid = mainWin && !mainWin.isDestroyed() ? mainWin.webContents.getOSProcessId() : -1;
    const ren = m.find((x) => x.pid === rid), gpu = m.find((x) => x.type === 'GPU');
    const tot = m.reduce((a, x) => a + (x.memory?.workingSetSize || 0), 0);
    perfAppend(`${stampNow()}  [main] memory: window ${ren ? mb(ren.memory.workingSetSize) : '?'} MB, GPU process ${gpu ? mb(gpu.memory.workingSetSize) : '?'} MB, all ${mb(tot)} MB\n`);
  } catch (_) {}
}, 60000);

app.whenReady().then(() => {
  if (MAC) { macMenu(); systemPreferences.askForMediaAccess('microphone').catch(() => {}); }
  registerAppProtocol();
  perfCleanup();
  perfAppend(`${stampNow()}  [main] start ${app.getVersion()} · ${process.platform} ${require('os').release()} · ${require('os').cpus()[0]?.model || ''} · RAM ${(require('os').totalmem() / 1073741824).toFixed(0)} GB · window drawing ${gfxActive} · GPU features ${JSON.stringify(app.getGPUFeatureStatus())}\n`);
  app.getGPUInfo('basic').then((g) => perfAppend(`${stampNow()}  [main] GPU devices ${JSON.stringify((g.gpuDevice || []).map((d) => ({ vendor: d.vendorId, device: d.deviceId, active: d.active, driver: d.driverVersion })))}\n`)).catch(() => {});
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_wc, permission, cb) => {
    cb(['media', 'midi', 'midiSysex', 'display-capture', 'fullscreen'].includes(permission));
  });
  ses.setPermissionCheckHandler(() => true);
  // System audio (Windows loopback): renderer calls getDisplayMedia({audio:true, video:true})
  ses.setDisplayMediaRequestHandler((_req, cb) => {
    desktopCapturer.getSources({ types: ['screen'] }).then((sources) => {
      cb({ video: sources[0], audio: 'loopback' });
    }).catch(() => cb({}));   // Mac: no permission for the screen / system audio yet
  });

  createMain();
  // updater checks start a bit later so they don't compete with the first frames
  setTimeout(() => { cleanupOldUpdates(); setupUpdater(); }, 6000);
});

app.on('window-all-closed', async () => {
  await ndiStopSender();
  for (const id of [...ndiReceivers.keys()]) await stopReceiver(id);
  app.quit();
});
