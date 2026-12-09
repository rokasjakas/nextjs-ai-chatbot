// Startup intro: a white-on-black HUD "digital build" of the logo. HUD brackets and rulers draw in,
// a scan line sweeps across and the letters are traced, then filled block by block, until the
// crisp logo locks in. Click or press any key to skip.
// Returns a promise that resolves once the logo is solid (or the intro is skipped): the heavy app
// start-up runs then, while the screen only shows a still logo, so the animation itself never stutters.
export function playSplash(logoUrl = 'assets/resonance-logo.svg', opts = {}) {
  let ready;
  const readyP = new Promise((r) => { ready = r; });
  const el = document.createElement('div');
  el.id = 'splash';
  const cv = document.createElement('canvas');
  const tag = document.createElement('div');
  tag.className = 'splash-tag';
  tag.textContent = opts.tag || 'audio reactive live visuals';
  el.append(cv, tag);
  if (opts.persist) { el.classList.add('persist'); const bar = document.createElement('div'); bar.className = 'splash-bar'; bar.append(document.createElement('i')); el.append(bar); }
  document.body.append(el);

  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    ready();
    el.classList.add('out');
    setTimeout(() => el.remove(), 650);
  };
  if (!opts.persist) { // the update screen stays until the app restarts
    el.addEventListener('pointerdown', finish);
    window.addEventListener('keydown', finish, { once: true });
  }

  const img = new Image();
  img.onload = () => start();
  img.onerror = () => finish();
  img.src = logoUrl;

  function start() {
    const logoEl = img;
    logoEl.className = 'splash-logo';
    logoEl.style.opacity = '0';
    el.append(logoEl);
    const build = logoBuild(cv, img, () => [window.innerWidth, window.innerHeight]);
    const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const t0 = performance.now();
    const frame = (now) => {
      if (done && !el.isConnected) return;
      const t = (now - t0) / 1000;
      const { lock } = build.draw(t, now);
      // ---- crisp logo (DOM image) locks in with a short horizontal glitch
      logoEl.style.opacity = lock.toFixed(3);
      const jit = t > 2.1 && t < 2.4 ? (Math.random() - 0.5) * 14 * (1 - lock) : 0;
      logoEl.style.transform = `translate(calc(-50% + ${jit.toFixed(1)}px), -50%)`;
      logoEl.style.filter = lock < 1 ? `drop-shadow(0 0 ${(14 * (1 - lock) + 4).toFixed(0)}px rgba(255,255,255,.5))` : 'drop-shadow(0 0 4px rgba(255,255,255,.35))';
      tag.style.opacity = smooth(2.5, 3.1, t).toFixed(3);

      if (t > 2.9) ready();
      if (t > 4.1 && !opts.persist) finish();
      if (!done || el.isConnected) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
  return readyP;
}

// Installing an update: the same HUD logo build as the start-up intro, with the version and a progress line.
export function showUpdateOverlay(version, logoUrl = 'assets/resonance-logo.svg') {
  playSplash(logoUrl, { persist: true, tag: `installing update${version ? ' v' + version : ''} · restarting` });
}

// The HUD "digital build" of the logo drawn on a 2D canvas: brackets, rulers, reticle on the O, traced and
// filled pixel blocks, scan line and readouts. size() gives the canvas size in CSS px; draw(t, now) draws time t.
export function logoBuild(cv, img, size) {
  const g = cv.getContext('2d');
  let W = 0, H = 0, dpr = 1, lw = 0, lh = 0, lx = 0, ly = 0, cs = 4, cells = [], sw = 0, sh = 0;
  // the "O" of the logo (centre in logo units, 1529 x 160) gets the targeting reticle
  const OX = 602.6 / 1529, OY = 82.6 / 160;
  const resize = () => {
    const [cw, ch] = size();
    if (cw === sw && ch === sh && W) return;
    sw = cw; sh = ch;
    dpr = Math.min(window.devicePixelRatio || 1, 1600 / Math.max(1, cw));
    W = Math.max(1, Math.round(cw * dpr));
    H = Math.max(1, Math.round(ch * dpr));
    cv.width = W; cv.height = H;
    // same box as the DOM logo (.splash-logo: 62 % of the width, max 1300 px)
    lw = Math.min(W * 0.62, 1300 * dpr);
    lh = lw * (img.naturalHeight / img.naturalWidth);
    lx = (W - lw) / 2;
    ly = (H - lh) / 2;
    // sample the logo into a coarse grid: every covered cell becomes one "pixel block" of the build
    cs = Math.max(3, Math.round(lw / 230));
    const cols = Math.ceil(lw / cs), rows = Math.ceil(lh / cs);
    const oc = document.createElement('canvas');
    oc.width = cols; oc.height = rows;
    const og = oc.getContext('2d', { willReadFrequently: true });
    og.drawImage(img, 0, 0, cols, rows);
    const d = og.getImageData(0, 0, cols, rows).data;
    const A = (x, y) => (x < 0 || y < 0 || x >= cols || y >= rows ? 0 : d[(y * cols + x) * 4 + 3] / 255);
    cells = [];
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      if (A(x, y) < 0.35) continue;
      const edge = A(x - 1, y) < 0.35 || A(x + 1, y) < 0.35 || A(x, y - 1) < 0.35 || A(x, y + 1) < 0.35;
      cells.push({ x: lx + x * cs, y: ly + y * cs, u: x / cols, edge, r: Math.random(), f: Math.random() });
    }
  };
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const lin = (a, b, x) => Math.min(1, Math.max(0, (x - a) / (b - a)));
  const hex = (n) => Math.floor(n).toString(16).toUpperCase().padStart(4, '0');
  const W_ = (a) => `rgba(255,255,255,${Math.max(0, Math.min(1, a)).toFixed(3)})`;
  // opts.logo: also draw the crisp logo on the canvas (the start-up splash uses a DOM image instead)
  const draw = (t, now, opts = {}) => {
    resize();
    const hud = smooth(0, 0.55, t);             // frame + rulers draw in
    const scan = lin(0.25, 2.1, t);             // scan line position 0..1
    const lock = smooth(2.1, 2.45, t);          // crisp logo locks in
    const outro = smooth(3.2, 3.9, t);          // HUD recedes a little at the end
    g.clearRect(0, 0, W, H);
    g.lineWidth = Math.max(1, dpr);
    const px = (v) => Math.round(v) + 0.5;

    // ---- faint grid + crosshair
    g.strokeStyle = W_(0.045 * hud * (1 - outro * 0.6));
    g.beginPath();
    const step = 48 * dpr;
    for (let x = (W / 2) % step; x < W; x += step) { g.moveTo(px(x), 0); g.lineTo(px(x), H); }
    for (let y = (H / 2) % step; y < H; y += step) { g.moveTo(0, px(y)); g.lineTo(W, px(y)); }
    g.stroke();

    // ---- brackets around the logo (grow out of the centre)
    const pad = lh * 0.9;
    const bx0 = W / 2 - (lw / 2 + pad) * hud, bx1 = W / 2 + (lw / 2 + pad) * hud;
    const by0 = H / 2 - (lh / 2 + pad * 0.8) * hud, by1 = H / 2 + (lh / 2 + pad * 0.8) * hud;
    const arm = Math.min(lh * 0.7, (bx1 - bx0) / 2);
    g.strokeStyle = W_(0.85 * hud * (1 - outro * 0.5));
    g.lineWidth = 2 * dpr;
    g.beginPath();
    for (const [cx, cy, sx, sy] of [[bx0, by0, 1, 1], [bx1, by0, -1, 1], [bx0, by1, 1, -1], [bx1, by1, -1, -1]]) {
      g.moveTo(cx + sx * arm, cy); g.lineTo(cx, cy); g.lineTo(cx, cy + sy * arm * 0.6);
    }
    g.stroke();
    g.lineWidth = Math.max(1, dpr);

    // ---- rulers above / below with ticks that tick in left to right
    const ticks = 64;
    g.strokeStyle = W_(0.5 * hud * (1 - outro * 0.6));
    g.beginPath();
    for (const ry of [by0 - 10 * dpr, by1 + 10 * dpr]) {
      g.moveTo(bx0, px(ry)); g.lineTo(bx0 + (bx1 - bx0) * lin(0.1, 0.9, t), px(ry));
      for (let i = 0; i <= ticks; i++) {
        if (i / ticks > lin(0.2, 1.2, t)) break;
        const x = px(bx0 + ((bx1 - bx0) * i) / ticks);
        const len = (i % 8 === 0 ? 9 : i % 4 === 0 ? 6 : 3) * dpr * (ry < H / 2 ? -1 : 1);
        g.moveTo(x, px(ry)); g.lineTo(x, px(ry + len));
      }
    }
    g.stroke();

    // ---- reticle on the O
    const ox = lx + lw * OX, oy = ly + lh * OY;
    const ret = smooth(0.35, 0.95, t);
    if (ret > 0) {
      const R = lh * (0.95 + 0.6 * (1 - ret));
      g.strokeStyle = W_(0.7 * ret * (1 - outro * 0.7));
      for (let k = 0; k < 2; k++) {
        const rr = R * (k ? 1.22 : 1), rot = t * (k ? -0.9 : 1.4);
        for (let s = 0; s < (k ? 6 : 3); s++) {
          const a0 = rot + (s * Math.PI * 2) / (k ? 6 : 3);
          g.beginPath(); g.arc(ox, oy, rr, a0, a0 + (k ? 0.45 : 1.3)); g.stroke();
        }
      }
      g.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(ox + dx * R * 1.35, oy + dy * R * 1.35); g.lineTo(ox + dx * R * 1.6, oy + dy * R * 1.6); }
      g.stroke();
    }

    // ---- the build: edge cells are traced first (outlines), then every cell fills in, block by block
    const fade = 1 - lock;
    if (fade > 0.001) {
      const c = cs - Math.max(1, Math.round(cs * 0.18));
      for (const k of cells) {
        const tTrace = 0.3 + k.u * 1.0 + k.r * 0.18;
        const tFill = 0.85 + k.u * 1.05 + k.r * 0.35;
        if (t >= tFill) {
          const age = t - tFill;
          const flick = age < 0.12 ? (Math.sin((t + k.f) * 90) > 0 ? 1 : 0.25) : 1;
          g.fillStyle = W_((age < 0.05 ? 1 : 0.92) * flick * fade);
          g.fillRect(k.x, k.y, c, c);
        } else if (k.edge && t >= tTrace) {
          g.strokeStyle = W_((t - tTrace < 0.08 ? 1 : 0.55) * fade);
          g.strokeRect(k.x + 0.5, k.y + 0.5, c - 1, c - 1);
        } else if (t >= tTrace - 0.25 && k.f < 0.06) {
          g.fillStyle = W_(0.25 * fade); // stray "noise" pixels ahead of the scan
          g.fillRect(k.x + c * 0.3, k.y + c * 0.3, c * 0.4, c * 0.4);
        }
      }
    }

    // ---- scan line with a soft trail
    if (scan > 0 && scan < 1) {
      const sx = lx - lw * 0.04 + lw * 1.08 * scan;
      const gr = g.createLinearGradient(sx - 60 * dpr, 0, sx, 0);
      gr.addColorStop(0, 'rgba(255,255,255,0)');
      gr.addColorStop(1, 'rgba(255,255,255,0.16)');
      g.fillStyle = gr;
      g.fillRect(sx - 60 * dpr, by0, 60 * dpr, by1 - by0);
      g.fillStyle = W_(0.95);
      g.fillRect(Math.round(sx), by0 - 18 * dpr, Math.max(1, dpr * 1.5), by1 - by0 + 36 * dpr);
      g.font = `${10 * dpr}px 'Share Tech', Consolas, monospace`;
      g.fillText('X ' + hex(scan * 65535), sx + 6 * dpr, by0 + 14 * dpr);
    }
    // lock-in flash
    const flash = Math.max(0, 1 - Math.abs(t - 2.2) / 0.12);
    if (flash > 0) { g.fillStyle = W_(0.12 * flash); g.fillRect(0, 0, W, H); }

    // ---- readouts
    const fs = 11 * dpr;
    g.font = `${fs}px 'Share Tech', Consolas, monospace`;
    g.fillStyle = W_(0.8 * hud * (1 - outro * 0.5));
    const pct = Math.round(Math.min(1, scan * 1.02) * 100);
    const bar = '█'.repeat(Math.round(pct / 10)) + '░'.repeat(10 - Math.round(pct / 10));
    g.fillText('RSN//CORE   ' + (t < 2.2 ? 'BUILD ' + bar + ' ' + String(pct).padStart(3, '0') + '%' : 'SYSTEM READY'), bx0, by1 + 34 * dpr);
    g.fillText('AUDIO IN  ·  GPU  ·  OUT', bx0, by0 - 26 * dpr);
    g.textAlign = 'right';
    g.fillText(hex(now * 7.3) + ' ' + hex(now * 3.1 + 999) + ' ' + hex(t * 4096), bx1, by0 - 26 * dpr);
    g.fillText(t < 2.2 ? 'LOCK ' + String(Math.round(ret * 100)).padStart(3, '0') : 'LOCKED', bx1, by1 + 34 * dpr);
    g.textAlign = 'left';

    if (opts.logo && lock > 0) {
      {
        const jit = t > 2.1 && t < 2.4 ? (Math.random() - 0.5) * 14 * dpr * (1 - lock) : 0;
        g.save();
        g.globalAlpha = lock;
        g.shadowColor = 'rgba(255,255,255,.45)';
        g.shadowBlur = (14 * (1 - lock) + 4) * dpr;
        g.drawImage(img, lx + jit, ly, lw, lh);
        g.restore();
      }
    }
    return { lock, dpr, lx, ly, lw, lh, W, H };
  };
  return { draw, resize };
}
