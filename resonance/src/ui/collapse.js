// Every block that has parameters (inspector sections, effect cards, colour controls) can be folded:
// click its header (or the ▾ / ▸ arrow). The state is remembered per block type on this computer.
const KEY = 'resonance.collapsed';
let state;
try { state = new Set(JSON.parse(localStorage.getItem(KEY)) || []); } catch (_) { state = new Set(); }
const save = () => localStorage.setItem(KEY, JSON.stringify([...state]));

const KINDS = [
  ['.sec', '.sec-head', (el) => 'sec:' + clean(el.querySelector('.sec-head'))],
  ['.fx', '.fx-head', (el) => 'fx:' + clean(el.querySelector('.fx-head .t'))],
  ['.cc', '.cc-head', (el) => 'cc:' + clean(el.querySelector('.cc-head .pl'))],
];
function clean(n) { return (n?.textContent || '').split('·')[0].replace(/[▾▸]/g, '').replace(/\d+/g, '#').trim().slice(0, 40); }

function prep(el, head, keyFn) {
  if (el.dataset.fold) return;
  const k = keyFn(el);
  el.dataset.fold = k;
  const h = el.querySelector(head);
  if (h && !h.querySelector(':scope > .fold')) { const a = document.createElement('span'); a.className = 'fold'; h.prepend(a); }
  el.classList.toggle('folded', state.has(k));
}
function scan(root) {
  if (!(root instanceof Element)) return;
  for (const [sel, head, keyFn] of KINDS) {
    if (root.matches(sel)) prep(root, head, keyFn);
    root.querySelectorAll(sel).forEach((el) => prep(el, head, keyFn));
  }
}

export function setupCollapse() {
  scan(document.body);
  new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) scan(n); }).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('click', (e) => {
    for (const [sel, head] of KINDS) {
      const hd = e.target.closest?.(head);
      if (!hd) continue;
      // controls inside the header keep working; only the header itself / arrow / title folds
      if (e.target.closest('button:not(.fold), select, input, .cc-swatch') ) return;
      const el = hd.closest(sel);
      if (!el || !el.dataset.fold) return;
      const on = !el.classList.contains('folded');
      el.classList.toggle('folded', on);
      if (on) state.add(el.dataset.fold); else state.delete(el.dataset.fold);
      save();
      return;
    }
  });
}
