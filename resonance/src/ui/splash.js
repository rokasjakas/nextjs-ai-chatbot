// Startup splash: audio waves sweep in, converge into the RESONANCE letters,
// then the logo sharpens out of a blur. Click or press any key to skip.
// Returns a promise that resolves once the logo is solid (or the splash is skipped): the heavy app
// start-up runs then, while the screen only shows a still logo, so the animation itself never stutters.
export function playSplash(logoUrl = 'assets/resonance-logo.svg') {
  let ready;
  const readyP = new Promise((r) => { ready = r; });
  const el = document.createElement('div');
  el.id = 'splash';
  const cv = document.createElement('canvas');
  const tag = document.createElement('div');
  tag.className = 'splash-tag';
  tag.textContent = 'audio reactive live visuals';
  el.append(cv, tag);
  document.body.append(el);

  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    ready();
    el.classList.add('out');
    setTimeout(() => el.remove(), 650);
  };
  el.addEventListener('pointerdown', finish);
  window.addEventListener('keydown', finish, { once: true });

  const img = new Image();
  img.onload = () => start();
  img.onerror = () => finish();
  img.src = logoUrl;

  function start() {
    const logoEl = img;
    logoEl.className = 'splash-logo';
    logoEl.style.opacity = '0';
    el.append(logoEl);
    const g = cv.getContext('2d');
    const lines = document.createElement('canvas');
    const lg = lines.getContext('2d');
    const masked = document.createElement('canvas');
    const mg = masked.getContext('2d');
    let W = 0, H = 0, dpr = 1, lw = 0, lh = 0, lx = 0, ly = 0;

    const resize = () => {
      // the waves are soft anyway: draw them at a capped resolution (big hi-DPI screens were 3000+ px wide),
      // the sharp logo is a separate <img> on top
      dpr = Math.min(window.devicePixelRatio || 1, 1280 / Math.max(1, window.innerWidth));
      W = Math.round(window.innerWidth * dpr);
      H = Math.round(window.innerHeight * dpr);
      for (const c of [cv, lines, masked]) { c.width = W; c.height = H; }
      lw = Math.min(W * 0.66, 1400 * dpr);
      lh = lw * (img.naturalHeight / img.naturalWidth);
      lx = (W - lw) / 2;
      ly = (H - lh) / 2;
    };
    resize();
    window.addEventListener('resize', resize);

    const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const t0 = performance.now();
    const N = 46;

    const frame = (now) => {
      if (done && !el.isConnected) return;
      const t = (now - t0) / 1000;
      const intro = smooth(0, 0.5, t);          // waves fade in
      const k = smooth(0.5, 2.3, t);            // waves converge into the letters
      const q = smooth(1.7, 2.9, t);            // solid logo sharpens out of blur
      const fadeWaves = 1 - smooth(2.6, 3.4, t);

      g.clearRect(0, 0, W, H);
      lg.clearRect(0, 0, W, H);

      // horizontal "audio" lines: spread band -> letter height, big amplitude -> almost flat
      const band = lh * (3.2 - 2.2 * k);
      const top = ly + lh / 2 - band / 2;
      const amp = (60 * (1 - k) + 2.5) * dpr;
      const grad = lg.createLinearGradient(lx, 0, lx + lw, 0);
      grad.addColorStop(0, '#ff6a3d');
      grad.addColorStop(0.5, '#8b5cf6');
      grad.addColorStop(1, '#38bdf8');
      lg.strokeStyle = grad;
      lg.lineWidth = (1.2 + 2.6 * k) * dpr;
      const x0 = lx - lw * 0.12 * (1 - k), x1 = lx + lw + lw * 0.12 * (1 - k);
      const pulse = 0.6 + 0.4 * Math.pow(Math.max(0, Math.sin(t * Math.PI * 4)), 6); // beat-like throb
      for (let i = 0; i < N; i++) {
        const y0 = top + (i / (N - 1)) * band;
        lg.beginPath();
        for (let x = x0; x <= x1; x += 5 * dpr) {
          const u = (x - x0) / (x1 - x0);
          const env = Math.sin(Math.PI * u);
          const y = y0 + amp * pulse * env * (
            Math.sin(u * 18 + t * 5 + i * 0.35) * 0.6 +
            Math.sin(u * 41 - t * 7 + i * 0.9) * 0.3 +
            Math.sin(u * 7 + t * 2.3 + i * 0.12) * 0.5);
          if (x === x0) lg.moveTo(x, y); else lg.lineTo(x, y);
        }
        lg.stroke();
      }

      // lines outside the letters fade away while the lines inside them stay: the name builds from the waves
      g.globalAlpha = intro * (1 - k) * 0.9 * fadeWaves;
      g.drawImage(lines, 0, 0);
      mg.clearRect(0, 0, W, H);
      mg.globalCompositeOperation = 'source-over';
      mg.drawImage(lines, 0, 0);
      mg.globalCompositeOperation = 'destination-in';
      mg.drawImage(img, lx, ly, lw, lh);
      g.globalAlpha = intro * Math.min(1, k * 1.4) * fadeWaves;
      g.drawImage(masked, 0, 0);

      // solid logo: blurred -> sharp, with a soft colored glow (a DOM image: crisp and composited on the GPU)
      logoEl.style.opacity = q.toFixed(3);
      logoEl.style.filter = q < 1 ? `blur(${((1 - q) * 18).toFixed(1)}px) drop-shadow(0 0 ${(24 * (1.2 - q)).toFixed(0)}px rgba(139,92,246,.55))` : 'drop-shadow(0 0 5px rgba(139,92,246,.45))';
      g.globalAlpha = 1;
      tag.style.opacity = smooth(2.7, 3.3, t).toFixed(3);

      if (t > 3.0) ready();
      if (t > 4.2) finish();
      if (!done || el.isConnected) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
  return readyP;
}

// Full-screen dark overlay shown while an update installs (the installer itself runs silently).
export function showUpdateOverlay(version, logoUrl = 'assets/resonance-logo.svg') {
  const el = document.createElement('div');
  el.id = 'update-overlay';
  el.innerHTML = `<img src="assets/icon.png" class="uo-icon" alt=""><img src="${logoUrl}" class="uo-logo" alt="RESONANCE">
    <div class="uo-text">Installing update${version ? ' v' + version : ''}…</div><div class="uo-bar"><i></i></div>
    <div class="uo-sub">Resonance will restart by itself</div>`;
  document.body.append(el);
}
