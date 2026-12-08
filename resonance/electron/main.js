// Resonance - Electron main process
// Responsibilities: windows, permissions (audio/MIDI/loopback), NDI send/receive, auto-updates, file dialogs.
const { app, BrowserWindow, ipcMain, session, desktopCapturer, screen, dialog, shell, protocol, net } = require('electron');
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

let mainWin = null;
let outputWin = null;

// ---------------------------------------------------------------- NDI ----
let ndi = null;
let ndiError = null;
try {
  ndi = require('@stagetimerio/grandiose');
} catch (e) {
  ndiError = String(e && e.message ? e.message : e);
}

let ndiSender = null;
let ndiSenderName = '';
const ndiReceivers = new Map(); // id -> { receiver, running }

async function ndiStartSender(name) {
  if (!ndi) throw new Error('NDI module not available: ' + ndiError);
  if (ndiSender && ndiSenderName === name) return ndiSender.sourcename ? ndiSender.sourcename() : name;
  await ndiStopSender();
  ndiSender = await ndi.send({ name, clockVideo: false, clockAudio: false });
  ndiSenderName = name;
  return ndiSender.sourcename ? ndiSender.sourcename() : name;
}

async function ndiStopSender() {
  if (ndiSender) {
    const s = ndiSender;
    ndiSender = null;
    try { await s.destroy(); } catch (_) {}
  }
}

ipcMain.handle('ndi:status', () => ({
  available: !!ndi,
  error: ndiError,
  version: ndi && ndi.version ? ndi.version() : null,
  sending: !!ndiSender,
  connections: ndiSender && ndiSender.connections ? ndiSender.connections() : 0,
}));
ipcMain.handle('ndi:start', (_e, name) => ndiStartSender(name || 'Resonance'));
ipcMain.handle('ndi:stop', () => ndiStopSender());

// Video frames from renderer. Renderer waits for 'ndi:ack' before sending another (back-pressure).
ipcMain.on('ndi:frame', async (e, f) => {
  try {
    if (ndiSender) {
      await ndiSender.video({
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
  if (!e.sender.isDestroyed()) e.sender.send('ndi:ack');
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

ipcMain.handle('output:place', (_e, { displayId, fullscreen }) => {
  if (!outputWin || outputWin.isDestroyed()) return false;
  const d = screen.getAllDisplays().find((x) => x.id === displayId) || screen.getPrimaryDisplay();
  outputWin.setFullScreen(false);
  outputWin.setBounds(d.bounds);
  if (fullscreen) outputWin.setFullScreen(true);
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

// ---------------------------------------------------------- updates -----
let updater = null;
function setupUpdater() {
  if (!app.isPackaged) return;
  try {
    updater = require('electron-updater').autoUpdater;
  } catch (_) {
    return;
  }
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  const send = (status, extra) => mainWin && !mainWin.isDestroyed() && mainWin.webContents.send('update:status', { status, ...extra });
  updater.on('checking-for-update', () => send('checking'));
  updater.on('update-available', (i) => send('available', { version: i.version }));
  updater.on('update-not-available', () => send('none'));
  updater.on('download-progress', (p) => send('downloading', { percent: Math.round(p.percent) }));
  updater.on('update-downloaded', (i) => send('ready', { version: i.version }));
  updater.on('error', (err) => send('error', { message: String(err && err.message ? err.message : err) }));
  updater.checkForUpdates().catch(() => {});
  setInterval(() => updater.checkForUpdates().catch(() => {}), 1000 * 60 * 60);
}
ipcMain.handle('update:check', () => (updater ? updater.checkForUpdates().then(() => true).catch(() => false) : false));
ipcMain.handle('update:install', () => {
  // silent install: the renderer shows its own dark branded overlay, NSIS runs without its wizard,
  // replaces the old version in place and relaunches the new one.
  if (updater) setTimeout(() => updater.quitAndInstall(true, true), 3300); // let the update screen build the logo first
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

// ---------------------------------------------------------- windows -----
function createMain() {
  mainWin = new BrowserWindow({
    width: 1600,
    height: 960,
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

  // Output window is opened by the renderer with window.open('output.html', 'resonance-output')
  mainWin.webContents.setWindowOpenHandler(({ url }) => {
    if (url.endsWith('output.html')) {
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
  mainWin.webContents.on('did-create-window', (win) => {
    outputWin = win;
    win.on('closed', () => { outputWin = null; });
  });

  mainWin.once('ready-to-show', () => mainWin.show());
  mainWin.loadURL('app://resonance/index.html');
  mainWin.on('closed', () => {
    mainWin = null;
    if (outputWin && !outputWin.isDestroyed()) outputWin.close();
  });
}

// performance: use the dedicated GPU on hybrid laptops and never fall back to software rendering
app.commandLine.appendSwitch('force_high_performance_gpu');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
// NOTE: no 'disable-frame-rate-limit': it unlocks rendering from the monitor's refresh, the GPU then renders
// 1000+ frames nobody sees and the screen itself only updates a few times per second.
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

app.whenReady().then(() => {
  registerAppProtocol();
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_wc, permission, cb) => {
    cb(['media', 'midi', 'midiSysex', 'display-capture', 'fullscreen'].includes(permission));
  });
  ses.setPermissionCheckHandler(() => true);
  // System audio (Windows loopback): renderer calls getDisplayMedia({audio:true, video:true})
  ses.setDisplayMediaRequestHandler((_req, cb) => {
    desktopCapturer.getSources({ types: ['screen'] }).then((sources) => {
      cb({ video: sources[0], audio: 'loopback' });
    });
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
