// Starts the real app and checks it on this computer: does it open, does the graphics card take every shader, does
// every generator draw. Used by the Mac build (nobody has tried that one by hand). Run: npx electron test/smoke.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), path = require('path'), os = require('os');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'resonance-smoke-')));
const OUT = path.join(__dirname, '..', 'dist', 'smoke'); fs.mkdirSync(OUT, { recursive: true });
const say = (...a) => console.log('[smoke]', ...a);
setTimeout(() => { say('TIMEOUT'); app.exit(2); }, 12 * 60000);
require('../electron/main.js');
app.whenReady().then(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  let win; for (let i = 0; i < 60 && !win; i++) { await wait(500); win = BrowserWindow.getAllWindows()[0]; }
  if (!win) { say('no window'); return app.exit(1); }
  const errs = []; win.webContents.on('console-message', (_e, level, msg) => { if (level >= 3) errs.push(msg.slice(0, 400)); });
  const shot = async (n) => { try { fs.writeFileSync(path.join(OUT, n + '.png'), (await win.webContents.capturePage()).toPNG()); } catch (e) { say('no picture', e.message); } };
  const js = (c) => win.webContents.executeJavaScript(c, true);
  await wait(15000); await shot('start');
  const info = await js(`(async () => { const R = app.renderer; return { gpu: R.gpu, software: !!R.gpuSoftware, size: R.w + 'x' + R.h, float: !!R.gl.getExtension('EXT_color_buffer_float'), ndi: await window.resonanceNative.ndi?.status?.().catch((e) => e.message), gens: (await import('./engine/generators.js')).GENERATORS.map((g) => g.id) }; })()`);
  say(JSON.stringify({ ...info, gens: info.gens.length }));
  const bad = [];
  // two screens, each with a window of its own that shows only its part of the output
  try {
    await js(`(async () => { const mp = app.project.mapping; mp.testPattern = true; app.screenAdd(); mp.screen.res = { w: 600, h: 900 }; mp.slices[0].rgb = [1, 0, 0]; app.screensChanged(); for (const s of mp.screens) app.openOutput(null, false, s); })()`);
    await wait(5000);
    const wins = BrowserWindow.getAllWindows().filter((w) => /output\.html/.test(w.webContents.getURL())), seen = [];
    for (const w of wins) {
      const id = new URL(w.webContents.getURL()).searchParams.get('s'), im = await w.webContents.capturePage(), d = im.toBitmap(); let r = 0, b = 0; for (let i = 0; i < d.length; i += 4) { b += d[i]; r += d[i + 2]; }
      fs.writeFileSync(path.join(OUT, 'window-' + id + '.png'), im.toPNG());
      seen.push([id, r, b, await w.webContents.executeJavaScript('document.getElementById("box").offsetWidth + "x" + document.getElementById("box").offsetHeight')]);
    }
    say('output windows', JSON.stringify(seen));
    if (seen.length !== 2 || !seen.some((x) => x[0] === 'scr1' && x[1] && x[2]) || !seen.some((x) => x[0] === 'scr2' && x[1] > 5 * x[2])) bad.push('output windows: ' + JSON.stringify(seen));
    for (const w of wins) w.close();
    await js(`(() => { const mp = app.project.mapping; mp.screens.length = 1; mp.testPattern = false; app.selectScreen(mp.screens[0].id); app.screensChanged(); })()`);
  } catch (e) { bad.push('output windows: ' + e.message); }
  for (const id of info.gens.slice(0, +process.env.SMOKE_GENS || undefined)) {
    const r = await Promise.race([wait(25000).then(() => ({ err: 'no answer in 25 s' })), js(`(async () => {
      const { Deck } = await import('./engine/layers.js'); const R = app.renderer, gl = R.gl, t0 = performance.now();
      const D = new Deck({ name: 'S', channels: [{ name: 'g', clips: [], effects: [] }] }); app.project.layers.length = 0; app.project.layers.push(D); app.selectedUid = D.uid;
      D.channels[0].setSource({ type: 'generator', genId: ${JSON.stringify(id)}, params: {} }); app.selectNode(D, D.channels[0]); app.renderAll();
      let lit = 0; for (let i = 0; i < 24 && !(lit > 0.0005 && i > 3); i++) { await new Promise((q) => setTimeout(q, 250)); const w = R.w, h = R.h, d = new Uint8Array(w * h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, [...R.outs.values()][0].fbo.fb); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, d); let n = 0; for (let k = 0; k < d.length; k += 16) if (d[k] + d[k + 1] + d[k + 2] > 24) n++; lit = n / d.length * 16; }
      return { lit: +lit.toFixed(4), err: D.channels[0].error || null, ms: Math.round(performance.now() - t0) }; })()`).catch((e) => ({ err: e.message }))]);
    if (r.err) bad.push(id + ': ' + String(r.err).slice(0, 500));
    say(id, JSON.stringify(r));
    if (['slimenet', 'dotcloth', 'e_object', 'plasma', 'v_droplets'].includes(id)) { await wait(1500); await shot(id); }
  }
  say('console errors', errs.length, errs.slice(0, 20).join('\n   '));
  say(bad.length ? 'FAILED:\n' + bad.join('\n') : 'all generators drawn without an error');
  app.exit(bad.length ? 1 : 0);
});
