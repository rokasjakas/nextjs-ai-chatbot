// Notes for Claude: a small Claude button on every block (inspector sections, effect cards, node-editor nodes,
// Settings) and one in the top bar. A note remembers where it was written (block, layer, node, the block's
// parameter values). On quit the notes are copied to the clipboard, saved as a file and the Claude chat opens,
// so they can be pasted into the conversation.
import { h, openPopover, closePopover, askConfirm } from './widgets.js';

const KEY = 'resonance.claudeNotes';
const URL_KEY = 'resonance.claudeUrl';
const ICON = '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path fill="currentColor" d="M12 1.5l1.6 6.1 5.5-3.2-3.2 5.5 6.1 1.6-6.1 1.6 3.2 5.5-5.5-3.2L12 21.5l-1.6-6.1-5.5 3.2 3.2-5.5L2 11.5l6.1-1.6-3.2-5.5 5.5 3.2z"/></svg>';
const HEADS = [
  ['.sec-head', (hd) => textOf(hd)],
  ['.psec-head', (hd) => textOf(hd)],
  ['.fx-head', (hd) => hd.querySelector('.t')?.textContent],
  ['.ne-head', (hd) => hd.querySelector('.ne-title')?.textContent],
  ['.modal-head', (hd) => hd.querySelector('#modal-title')?.textContent],
];

const ALL = HEADS.map(([s]) => s).join(', ');
let app = null, topBtn = null;
// a header's own words, without its buttons / lists
const textOf = (hd) => { const c = hd.cloneNode(true); c.querySelectorAll('button, select, input').forEach((x) => x.remove()); return c.textContent; };
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (_) { return []; } };
const store = (n) => { localStorage.setItem(KEY, JSON.stringify(n)); badge(); };
export const notesCount = () => load().length;
const chatUrl = () => localStorage.getItem(URL_KEY) || 'https://claude.ai/code/session_01EFtMn9DVmGjkWC6T6M74ZV';
const clean = (s) => (s || '').replace(/[▾▸✕~]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);

function badge() {
  if (!topBtn) return;
  const n = load().length;
  topBtn.querySelector('.cn-n').textContent = n ? String(n) : '';
  topBtn.classList.toggle('has', n > 0);
}

// parameter values of a block, so Claude sees what was set when the note was written
function snapshot(block) {
  if (!block) return '';
  const out = [];
  for (const r of block.querySelectorAll('.param')) {
    const l = clean(r.querySelector('.pl')?.textContent);
    if (!l) continue;
    const s = r.querySelector('select');
    const v = s ? s.options[s.selectedIndex]?.textContent : clean(r.querySelector('.pv')?.textContent) || (r.querySelector('input')?.value ?? '');
    out.push(`${l}=${clean(v)}`);
    if (out.length >= 60) break;
  }
  return out.join(', ');
}

// the note editor is its own window: re-drawing the inspector (or any other popover) never closes it, and
// what is typed is kept as a draft, so a note can't get lost while writing
let edEl = null;
const DRAFT = KEY + '.draft';
function editor(anchor, note, onSave) {
  if (edEl) edEl.remove();
  const ta = h('textarea', { class: 'cn-ta', rows: 5, placeholder: 'What should change? What do you not like?' });
  ta.value = note.text || '';
  const close = () => { edEl?.remove(); edEl = null; localStorage.removeItem(DRAFT); };
  const save = () => { const t = ta.value.trim(); close(); onSave(t); };
  ta.addEventListener('input', () => localStorage.setItem(DRAFT, JSON.stringify({ ...note, text: ta.value })));
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); } if (e.key === 'Escape') close(); e.stopPropagation(); });
  edEl = h('div', { class: 'popover cn-pop cn-float' },
    h('div', { class: 'cn-where' }, note.where || 'General note'),
    ta,
    h('div', { class: 'cn-row' }, h('span', { class: 'dim' }, 'Ctrl+Enter = save'), h('span', { style: 'flex:1' }),
      h('button', { onclick: close }, 'Cancel'), h('button', { class: 'active', onclick: save }, 'Save note')));
  for (const ev of ['pointerdown', 'mousedown', 'click', 'keyup']) edEl.addEventListener(ev, (e) => e.stopPropagation());
  document.body.append(edEl);
  const r = anchor?.isConnected ? anchor.getBoundingClientRect() : { left: innerWidth / 2 - 180, bottom: 80, top: 80 };
  const w = edEl.offsetWidth, hh = edEl.offsetHeight;
  let y = r.bottom + 4; if (y + hh > innerHeight - 8) y = Math.max(8, r.top - hh - 4);
  edEl.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left - w + 20)) + 'px';
  edEl.style.top = y + 'px';
  setTimeout(() => ta.focus(), 0);
}

function addNote(anchor, title, block) {
  const where = [clean(title) || 'General', app?.noteContext?.()].filter(Boolean).join(' · ');
  const note = { where, params: snapshot(block), t: Date.now(), text: '' };
  editor(anchor, note, (text) => {
    if (!text) return;
    const n = load(); n.push({ ...note, text }); store(n);
    app?.toast?.(`Note for Claude saved (${n.length})`);
  });
}

export function notesText(notes = load()) {
  const d = new Date();
  const lines = [`Resonance notes for Claude, ${d.toLocaleString()}${app?.appVersion ? ' · v' + app.appVersion : ''}`, ''];
  notes.forEach((n, i) => {
    lines.push(`${i + 1}. [${n.where}] ${n.text}`);
    if (n.params) lines.push(`   settings: ${n.params}`);
  });
  return lines.join('\n');
}

// copy + save to a file + open the chat; the notes are cleared once sent
export async function sendNotes() {
  const notes = load();
  if (!notes.length) return false;
  const txt = notesText(notes);
  let file = null;
  try {
    if (window.resonanceNative?.notesSend) file = await window.resonanceNative.notesSend(txt, chatUrl());
    else { await navigator.clipboard.writeText(txt); window.open(chatUrl(), '_blank'); }
  } catch (_) { try { await navigator.clipboard.writeText(txt); } catch (_) {} }
  localStorage.setItem(KEY + '.last', txt);
  store([]);
  app?.toast?.('Notes copied - paste them (Ctrl+V) into the Claude chat' + (file ? ` · saved: ${file}` : ''), 7000);
  return true;
}

// asked from the quit dialog: true = go on quitting
export async function notesOnQuit() {
  const n = load().length;
  if (!n) return true;
  const r = await askConfirm(`${n} note${n > 1 ? 's' : ''} for Claude`,
    'They are copied to the clipboard, saved as a file and the Claude chat opens: paste them there (Ctrl+V).',
    [{ label: 'Cancel', value: null }, { label: 'Keep for later', value: 'keep' }, { label: 'Copy & open Claude', value: 'send', kind: 'primary' }]);
  if (r === null) return false;
  if (r === 'send') await sendNotes();
  return true;
}

function openPanel(anchor) {
  openPopover(anchor, (pop) => {
    pop.classList.add('cn-pop', 'cn-panel');
    const list = h('div', { class: 'cn-list' });
    const draw = () => {
      const notes = load();
      list.innerHTML = '';
      if (!notes.length) list.append(h('div', { class: 'dim cn-empty' }, 'No notes yet. Click the ✦ button on any block (effect, node, settings section) to write one.'));
      notes.forEach((n, i) => list.append(h('div', { class: 'cn-item' },
        h('div', { class: 'cn-where' }, n.where),
        h('div', { class: 'cn-text' }, n.text),
        h('div', { class: 'cn-row' }, h('span', { style: 'flex:1' }),
          h('button', { onclick: () => { const all = load(); editor(anchor, all[i], (t) => { const a = load(); if (t) a[i].text = t; else a.splice(i, 1); store(a); }); } }, 'Edit'),
          h('button', { onclick: () => { const a = load(); a.splice(i, 1); store(a); draw(); } }, 'Delete')))));
    };
    draw();
    const url = h('input', { class: 'cn-url', value: chatUrl(), title: 'Link of the Claude chat the notes go to (paste the conversation link here)' });
    url.addEventListener('change', () => localStorage.setItem(URL_KEY, url.value.trim() || 'https://claude.ai/code/session_01EFtMn9DVmGjkWC6T6M74ZV'));
    url.addEventListener('keydown', (e) => e.stopPropagation());
    pop.append(
      h('div', { class: 'cn-title' }, 'Notes for Claude'),
      list,
      h('div', { class: 'cn-row' }, h('span', { class: 'dim' }, 'Chat link'), url),
      h('div', { class: 'cn-row' },
        h('button', { onclick: () => addNote(anchor, 'General', null) }, '+ General note'), h('span', { style: 'flex:1' }),
        h('button', { class: 'active', onclick: async () => { closePopover(); if (!(await sendNotes())) app?.toast?.('No notes to send'); } }, 'Copy & open Claude')),
    );
  });
}

function inject(root) {
  if (!(root instanceof Element)) return;
  for (const [sel, titleOf] of HEADS) {
    const heads = root.matches(sel) ? [root] : [...root.querySelectorAll(sel)];
    for (const hd of heads) {
      if (hd.querySelector(':scope > .cn-btn')) continue;
      const b = h('button', { class: 'cn-btn', title: 'Note for Claude: what to change here' });
      b.innerHTML = ICON;
      b.addEventListener('pointerdown', (e) => e.stopPropagation());
      b.addEventListener('click', (e) => {
        e.stopPropagation(); e.preventDefault();
        const block = sel === '.modal-head' ? document.getElementById('modal-body') : sel === '.psec-head' ? hd.nextElementSibling : hd.parentElement;
        addNote(b, titleOf(hd), block);
      });
      if (sel === '.modal-head') hd.insertBefore(b, hd.querySelector('#modal-close'));
      else hd.append(b);
    }
  }
}

export function setupClaudeNotes(theApp) {
  app = theApp;
  topBtn = document.getElementById('btn-claude');
  if (topBtn) {
    topBtn.innerHTML = ICON + '<span class="cn-n"></span>';
    topBtn.onclick = () => openPanel(topBtn);
    badge();
  }
  try { const d = JSON.parse(localStorage.getItem(DRAFT)); if (d?.text?.trim()) { const n = load(); n.push({ ...d, text: d.text.trim() }); store(n); } } catch (_) {}
  localStorage.removeItem(DRAFT);
  inject(document.body);
  new MutationObserver((ms) => { for (const m of ms) { for (const n of m.addedNodes) inject(n); if (m.target.matches?.(ALL)) inject(m.target); } }).observe(document.body, { childList: true, subtree: true });
}
