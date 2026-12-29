// Interface colours: one for the whole interface (buttons that are on, sliders) and one for the effect cards.
import { h } from './widgets.js';

export const THEME_COLOURS = [['White', '#ffffff'], ['Cyan', '#35d6e8'], ['Blue', '#5b9dff'], ['Violet', '#a98bff'], ['Pink', '#ff7ac8'], ['Red', '#ff6a5e'],
  ['Orange', '#ffa04a'], ['Yellow', '#ffd84a'], ['Lime', '#b9ee4e'], ['Green', '#4fe08c']];
const DEF = { ui: '#ffffff', fx: '#35d6e8' }, KEY = 'resonance.theme', HEX = /^#[0-9a-f]{6}$/i;

export function themeGet() {
  let t = {}; try { t = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (_) { /* damaged: the default colours */ }
  return { ui: HEX.test(t.ui) ? t.ui : DEF.ui, fx: HEX.test(t.fx) ? t.fx : DEF.fx };
}
// black or white letters, whichever reads better on the colour
const ink = (c) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); return r * 0.3 + g * 0.59 + b * 0.11 > 110 ? '#111111' : '#ffffff'; };
export function themeApply(t = themeGet()) {
  const s = document.documentElement.style;
  s.setProperty('--accent', t.ui); s.setProperty('--on', ink(t.ui)); s.setProperty('--fx', t.fx); s.setProperty('--fx-on', ink(t.fx));
}
function set(k, c) { const t = { ...themeGet(), [k]: c }; localStorage.setItem(KEY, JSON.stringify(t)); themeApply(t); }

const hueHex = (d) => { const f = (n) => { const k = (n + d / 30) % 12; return Math.round(255 * (0.62 - 0.38 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }; return '#' + f(0) + f(8) + f(4); };
const hueOf = (c) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)), m = Math.max(r, g, b), d = m - Math.min(r, g, b); if (!d) return 0; const x = m === r ? ((g - b) / d + 6) % 6 : m === g ? (b - r) / d + 2 : (r - g) / d + 4; return Math.round(x * 60); };

// one row: ready colours and a slider for any other hue
export function themePicker(k) {
  const chips = THEME_COLOURS.map(([n, c]) => h('button', { class: 'th-chip', title: n, style: 'background:' + c, onclick: () => { set(k, c); mark(); } }));
  const hue = h('input', { type: 'range', class: 'th-hue', min: 0, max: 359, step: 1, title: 'Any other colour', oninput: (e) => { set(k, hueHex(+e.target.value)); mark(false); } });
  const mark = (move = true) => { const c = themeGet()[k]; chips.forEach((b, i) => b.classList.toggle('on', THEME_COLOURS[i][1] === c)); if (move) hue.value = hueOf(c); };
  mark(); return h('div', { class: 'th-pick' }, h('div', { class: 'th-chips' }, ...chips), hue);
}
