const { contextBridge, ipcRenderer, webUtils } = require('electron');

const acks = new Map(); // screen id -> resolve of the frame that is being sent
ipcRenderer.on('ndi:ack', (_e, id) => {
  const r = acks.get(id); if (r) { acks.delete(id); r(); }
});

const inFrameHandlers = new Set();
ipcRenderer.on('ndi:in-frame', (_e, f) => {
  for (const h of inFrameHandlers) h(f);
  ipcRenderer.send('ndi:in-ack', f.id);
});

const artnetHandlers = new Set();
ipcRenderer.on('tc:artnet', (_e, f) => { for (const h of artnetHandlers) h(f); });

const updateHandlers = new Set();
ipcRenderer.on('update:status', (_e, s) => { for (const h of updateHandlers) h(s); });

contextBridge.exposeInMainWorld('resonanceNative', {
  isElectron: true,
  pathForFile: (file) => { try { return webUtils.getPathForFile(file); } catch (_) { return null; } },
  ndi: {
    status: () => ipcRenderer.invoke('ndi:status'),
    start: (name, id) => ipcRenderer.invoke('ndi:start', name, id),
    stop: (id) => ipcRenderer.invoke('ndi:stop', id),
    // resolves when main has handed the frame to NDI
    sendFrame: (w, h, fps, data, id) =>
      new Promise((resolve) => {
        acks.set(id, resolve);
        ipcRenderer.send('ndi:frame', { w, h, fps, data, id });
      }),
    find: () => ipcRenderer.invoke('ndi:find'),
    receiveStart: (id, source) => ipcRenderer.invoke('ndi:recv-start', { id, source }),
    receiveStop: (id) => ipcRenderer.invoke('ndi:recv-stop', id),
    onFrame: (fn) => { inFrameHandlers.add(fn); return () => inFrameHandlers.delete(fn); },
  },
  displays: () => ipcRenderer.invoke('displays:list'),
  placeOutput: (displayId, fullscreen, id) => ipcRenderer.invoke('output:place', { displayId, fullscreen, id }),
  saveJSON: (name, json) => ipcRenderer.invoke('file:save-json', { name, json }),
  openJSON: () => ipcRenderer.invoke('file:open-json'),
  version: () => ipcRenderer.invoke('app:version'),
  // how the window is drawn (Windows only)
  gfxGet: process.platform === 'win32' ? () => ipcRenderer.invoke('gfx:get') : null,
  gfxSteady: process.platform === 'win32' ? (on) => ipcRenderer.invoke('gfx:steady', on) : null,
  gfxSet: (mode) => ipcRenderer.invoke('gfx:set', mode),
  sysStats: () => ipcRenderer.invoke('sys:stats'),
  perfLog: (txt) => ipcRenderer.send('perf:log', txt),
  perfReveal: () => ipcRenderer.invoke('perf:reveal'),
  perfSaveReport: (txt) => ipcRenderer.invoke('perf:save-report', txt),
  // notes for Claude: clipboard + a file in Documents\Resonance\Notes + open the chat link
  notesSend: (txt, url) => ipcRenderer.invoke('notes:send', { txt, url }),
  // the window X: fn() decides; quit() closes for good
  onCloseRequest: (fn) => ipcRenderer.on('app:close-request', () => { ipcRenderer.send('app:close-ack'); fn(); }),
  quit: () => ipcRenderer.send('app:quit'),
  shows: {
    list: () => ipcRenderer.invoke('show:list'),
    read: (p) => ipcRenderer.invoke('show:read', p),
    write: (p, json) => ipcRenderer.invoke('show:write', { path: p, json }),
    saveAs: (name, json) => ipcRenderer.invoke('show:save-as', { name, json }),
    openDialog: () => ipcRenderer.invoke('show:open-dialog'),
    forget: (p) => ipcRenderer.invoke('show:forget', p),
    reveal: (p) => ipcRenderer.invoke('show:reveal', p),
    pending: () => ipcRenderer.invoke('show:pending'),
    onOpenFile: (fn) => ipcRenderer.on('show:open-file', (_e, p) => fn(p)),
  },
  timecode: {
    artnetStart: (port) => ipcRenderer.invoke('tc:artnet-start', port),
    artnetStop: () => ipcRenderer.invoke('tc:artnet-stop'),
    onArtnet: (fn) => { artnetHandlers.add(fn); return () => artnetHandlers.delete(fn); },
  },
  mac: process.platform === 'darwin',
  update: {
    check: () => ipcRenderer.invoke('update:check'),
    install: () => ipcRenderer.invoke('update:install'),
    onStatus: (fn) => { updateHandlers.add(fn); return () => updateHandlers.delete(fn); },
  },
});
