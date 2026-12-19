// Drop-down lists drawn by the page instead of the operating system. On Windows a native <select> list is its own
// window: while it is open the main window only shows a frame every ~0.4 s (the preview and the output stutter).
// Every <select> keeps working as before (value, options, change events); only the list that opens is ours.
let menu = null, owner = null, hi = -1, items = [];

function close() {
  if (!menu) return;
  menu.remove(); menu = null; owner = null; items = []; hi = -1;
}
function pick(i) {
  const s = owner, o = items[i];
  close();
  if (!s || !o || o.disabled) return;
  if (s.value !== o.value) { s.value = o.value; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); }
  s.focus({ preventScroll: true });
}
function mark(i, scroll) {
  if (!menu) return;
  items.forEach((o, k) => o.el.classList.toggle('hi', k === i));
  hi = i;
  if (scroll && items[i]) items[i].el.scrollIntoView({ block: 'nearest' });
}
function open(s) {
  close();
  owner = s;
  menu = document.createElement('div');
  menu.className = 'dd-menu';
  const add = (o, grp) => {
    const el = document.createElement('div');
    el.className = 'dd-item' + (o.disabled ? ' off' : '') + (grp ? ' in-grp' : '') + (o.selected ? ' sel' : '');
    el.textContent = o.textContent;
    el.title = o.title || '';
    const k = items.length;
    items.push({ el, value: o.value, disabled: o.disabled });
    el.addEventListener('mousemove', () => { if (hi !== k) mark(k); });
    el.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
    el.addEventListener('click', (e) => { e.stopPropagation(); pick(k); });
    menu.append(el);
  };
  for (const c of s.children) {
    if (c.tagName === 'OPTGROUP') {
      const g = document.createElement('div'); g.className = 'dd-grp'; g.textContent = c.label; menu.append(g);
      for (const o of c.children) add(o, true);
    } else if (c.tagName === 'OPTION' && !c.hidden) add(c, false);
  }
  document.body.append(menu);
  // under the list box, or above it when there is no room; as wide as the box at least
  const r = s.getBoundingClientRect(), vh = innerHeight, vw = innerWidth;
  menu.style.minWidth = Math.max(80, r.width) + 'px';
  const below = vh - r.bottom - 6, above = r.top - 6;
  const want = Math.min(menu.scrollHeight, 420);
  const up = want > below && above > below;
  menu.style.maxHeight = Math.max(80, Math.min(420, up ? above : below)) + 'px';
  menu.style.top = (up ? Math.max(4, r.top - Math.min(want, above)) : r.bottom + 2) + 'px';
  const w = menu.getBoundingClientRect().width;
  menu.style.left = Math.max(4, Math.min(r.left, vw - w - 4)) + 'px';
  mark(Math.max(0, s.selectedIndex), true);
}

export function setupDropdowns() {
  document.addEventListener('mousedown', (e) => {
    const s = e.target;
    if (menu && !menu.contains(s)) { const was = owner; close(); if (was === s) { e.preventDefault(); return; } }
    if (!(s instanceof HTMLSelectElement) || e.button !== 0 || s.multiple || s.size > 1 || s.disabled || s.dataset.ownPicker) return;
    e.preventDefault();
    s.focus({ preventScroll: true });
    open(s);
  }, true);
  document.addEventListener('keydown', (e) => {
    const s = e.target;
    if (menu) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); const o = owner; close(); o?.focus(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); e.stopPropagation();
        let i = hi; const d = e.key === 'ArrowDown' ? 1 : -1;
        do { i = Math.max(0, Math.min(items.length - 1, i + d)); } while (items[i]?.disabled && i > 0 && i < items.length - 1);
        mark(i, true); return;
      }
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); pick(hi); return; }
      // type to jump: the first item starting with the letter
      if (e.key.length === 1) { const k = items.findIndex((o, j) => j > hi && o.el.textContent.trim().toLowerCase().startsWith(e.key.toLowerCase())); const k2 = k >= 0 ? k : items.findIndex((o) => o.el.textContent.trim().toLowerCase().startsWith(e.key.toLowerCase())); if (k2 >= 0) mark(k2, true); e.preventDefault(); return; }
      return;
    }
    // Alt+Down / F4 / Enter / Space would open the system list: open ours instead
    if (s instanceof HTMLSelectElement && !s.multiple && !s.dataset.ownPicker && (e.key === 'F4' || (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) || e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(s); }
  }, true);
  const shut = (e) => { if (menu && !(e && e.target instanceof Node && menu.contains(e.target))) close(); };
  window.addEventListener('blur', () => close());
  window.addEventListener('resize', () => close());
  document.addEventListener('scroll', shut, true);
  document.addEventListener('wheel', shut, { capture: true, passive: true });
}
