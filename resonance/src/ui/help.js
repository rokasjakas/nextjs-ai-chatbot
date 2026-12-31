// Explanations: a small "?" instead of a paragraph; the text shows while the pointer is on it (or on a click / with Tab).
// help(...)    belongs to the row before it: the "?" goes to the end of that row
// helpTop(...) belongs to the whole block: the "?" goes to its title
// They are made where the text belongs and put into their place as soon as they are on the page.
const make = (top, parts) => {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'help'; b._top = top;
  b._text = parts.flat().filter((x) => x !== null && x !== undefined && x !== false).join(''); b.setAttribute('aria-label', b._text); return b;
};
export const help = (...parts) => make(false, parts);
export const helpTop = (...parts) => make(true, parts);

const TITLE = 'b, .pop-title, .ask-t, .ne-empty-title, .lbl';
const isTitle = (el) => el.matches(TITLE) || el.style.fontWeight === '700';
function target(b) {
  const P = b.parentElement;
  let p = b.previousElementSibling; while (p?.classList.contains('help')) p = p.previousElementSibling;
  if (!b._top) return p && (p.matches('.field, .group, .fit-btns') || isTitle(p)) ? p : null;
  for (; p; p = p.previousElementSibling) if (isTitle(p)) return p;
  if (P.matches('.sec-body')) return P.parentElement.querySelector(':scope > .sec-head');
  if (P.previousElementSibling?.matches('.panel-head')) return P.previousElementSibling;
  return [...P.children].find(isTitle) || (P.closest('#modal-body') && !P.closest('.settings-grid') ? document.getElementById('modal-title') : null);
}
export function placeHelp(root) {
  if (!(root instanceof Element)) return;
  for (const b of root.matches('.help') ? [root] : root.querySelectorAll('.help')) {
    if (b._done) continue; b._done = true;
    if (b.dataset.help) { b._text = b.dataset.help; b.setAttribute('aria-label', b._text); continue; }   // written in index.html
    const t = target(b); if (!t) continue;
    const there = t.querySelector(':scope > .help');
    if (there) { there._text += '\n\n' + b._text; there.setAttribute('aria-label', there._text); b.remove(); } else t.append(b);   // one "?" per title
  }
}

export function setupHelp() {
  const tip = document.createElement('div'); tip.id = 'help-tip'; tip.setAttribute('role', 'tooltip'); document.body.append(tip);
  let on = null;
  const hide = () => { on = null; tip.classList.remove('show'); };
  const show = (b) => {
    on = b; tip.textContent = b._text || ''; tip.classList.toggle('long', tip.textContent.length > 420); tip.classList.add('show');
    const r = b.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight, W = window.innerWidth, H = window.innerHeight;
    tip.style.left = Math.max(8, Math.min(W - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
    tip.style.top = Math.max(8, r.bottom + 8 + h > H - 8 ? (r.top - h - 8 >= 8 ? r.top - h - 8 : H - h - 8) : r.bottom + 8) + 'px';
  };
  placeHelp(document.body);
  new MutationObserver((ms) => {
    for (const m of ms) for (const n of m.addedNodes) if (n.isConnected) placeHelp(n);
    if (on && !on.isConnected) hide();
  }).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('pointerover', (e) => { const b = e.target.closest?.('.help'); if (b) { if (b !== on) show(b); } else if (on) hide(); });
  document.documentElement.addEventListener('pointerleave', hide);
  document.addEventListener('focusin', (e) => { const b = e.target.closest?.('.help'); if (b) show(b); });
  document.addEventListener('focusout', (e) => { if (e.target === on) hide(); });
  document.addEventListener('scroll', () => { if (on) hide(); }, true);
  // a click shows it too (touch screens) and does nothing else: no fold, no drag, the focus stays where it is
  document.addEventListener('pointerdown', (e) => { const b = e.target.closest?.('.help'); if (b) { e.preventDefault(); show(b); } }, true);
  document.addEventListener('click', (e) => { if (e.target.closest?.('.help')) { e.preventDefault(); e.stopPropagation(); } }, true);
}
