// Notes: a small built-in notes app that opens as an overlay over the new tab.
// Notes live in storage under 'notes' and are shared by every mode.
import * as store from './store.js';
import { uiConfirm } from './ui-dialog.js';
import { measure, play, reducedMotion } from './motion.js';
import { fmtTime } from './timefmt.js';

const KEY = 'notes';
const STAR = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M12 3.8l2.5 5.1 5.6.8-4 3.9 1 5.6-5.1-2.7-5 2.7 1-5.6-4.1-3.9 5.6-.8z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>';
const uid = () => Math.random().toString(36).slice(2, 10);

// The Notes app's own icon: a glossy notepad with a golden top (assets/notes-icon.svg).
export const NOTES_ICON = new URL('../assets/notes-icon.svg', import.meta.url).href;

let panel, data = { list: [], current: null }, loaded = false, saveT, hideT;

async function load() {
  if (loaded) return;
  data = (await store.get(KEY))[KEY] || data;
  data.list = data.list || [];
  loaded = true;
}
function persist(now = false) {
  clearTimeout(saveT);
  const go = () => { saveT = null; return store.set({ [KEY]: data }); };
  if (now) return go();
  saveT = setTimeout(go, 350);
}
if (typeof addEventListener === 'function') addEventListener('pagehide', () => { if (saveT) persist(true); }); // closing the tab right after typing
export { titleOf, snippetOf, when };

/** Notes for the widget: starred first, then the newest. */
export async function listNotes() { await load(); return ordered(); }
// Starred notes stay on top; otherwise the order notes were last edited.
const ordered = () => [...data.list.filter((n) => n.star), ...data.list.filter((n) => !n.star)];

const blank = (n) => !n.title.trim() && !n.body.trim();
const titleOf = (n) => n.title.trim() || n.body.trim().split('\n')[0].slice(0, 60) || 'New note';
const snippetOf = (n) => (n.title.trim() ? n.body : n.body.split('\n').slice(1).join(' ')).trim().replace(/\s+/g, ' ').slice(0, 80);
function when(at) {
  const d = new Date(at), now = new Date();
  if (d.toDateString() === now.toDateString()) return fmtTime(d);
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}

function build() {
  panel = document.createElement('div');
  panel.className = 'notes-overlay';
  panel.hidden = true;
  panel.innerHTML = `
    <div class="nt-scrim"></div>
    <section class="nt-panel" role="dialog" aria-modal="true" aria-label="Notes">
      <aside class="nt-side">
        <div class="nt-side-head">
          <h2>Notes</h2>
          <button type="button" class="nt-new" aria-label="New note" title="New note">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" d="M12 5v14M5 12h14"/></svg>
          </button>
        </div>
        <ul class="nt-list" role="listbox" aria-label="Your notes"></ul>
      </aside>
      <div class="nt-main">
        <button type="button" class="nt-star-main" aria-pressed="false" aria-label="Star this note" title="Star">${STAR}</button>
        <button type="button" class="nt-close sp-close" aria-label="Close notes">
          <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
        <div class="nt-editor">
          <input class="nt-title" type="text" maxlength="120" placeholder="Title" aria-label="Note title">
          <div class="nt-meta"></div>
          <textarea class="nt-body" placeholder="Start writing…" aria-label="Note"></textarea>
        </div>
        <div class="nt-empty">
          <p>No notes yet</p>
          <button type="button" class="nt-empty-new">New note</button>
        </div>
      </div>
    </section>`;
  document.body.append(panel);
  const $ = (s) => panel.querySelector(s);
  $('.nt-scrim').addEventListener('click', close);
  $('.nt-close').addEventListener('click', close);
  $('.nt-new').addEventListener('click', () => create());
  $('.nt-star-main').addEventListener('click', () => { const n = cur(); if (n) toggleStar(n); });
  $('.nt-empty-new').addEventListener('click', () => create());
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n') { e.preventDefault(); create(); }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') { e.preventDefault(); const n = cur(); if (n) toggleStar(n); }
  });
  const title = $('.nt-title'), body = $('.nt-body');
  title.addEventListener('input', () => edit({ title: title.value }));
  title.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); body.focus(); } });
  body.addEventListener('input', () => edit({ body: body.value }));
}

const cur = () => data.list.find((n) => n.id === data.current);

function edit(patch) {
  const n = cur();
  if (!n) return;
  Object.assign(n, patch, { at: Date.now() });
  // the note being edited moves to the top
  data.list = [n, ...data.list.filter((x) => x !== n)];
  persist();
  drawList();
  drawMeta();
}

function toggleStar(n) {
  n.star = !n.star;
  persist();
  glide(() => drawList());
  drawStarMain(true);
  // a little pop on the star that was pressed
  const btn = panel.querySelector(`.nt-item[data-id="${n.id}"] .nt-star`);
  if (btn && n.star && !reducedMotion()) btn.animate([{ transform: 'scale(.6) rotate(-30deg)' }, { transform: 'scale(1.35) rotate(8deg)' }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.3,1.4,.5,1)' });
}
// Redraw the list with notes gliding to their new places (FLIP).
function glide(redraw) {
  const items = () => [...panel.querySelectorAll('.nt-item')];
  const before = measure(items(), (el) => el.dataset.id);
  redraw();
  play(before, items(), { key: (el) => el.dataset.id, duration: 480 });
}

function dropBlank(except) {
  const before = data.list.length;
  data.list = data.list.filter((n) => n.id === except || !blank(n));
  return before !== data.list.length;
}

function create() {
  dropBlank();
  const n = { id: uid(), title: '', body: '', at: Date.now() };
  data.list.unshift(n);
  data.current = n.id;
  persist();
  glide(() => draw());
  panel.querySelector('.nt-title').focus();
}

function select(id) {
  if (id === data.current) return;
  dropBlank(id);
  data.current = id;
  persist();
  draw();
}

async function removeNote(n) {
  if (!blank(n) && !(await uiConfirm({ title: 'Delete this note?', message: `“${titleOf(n)}” will be deleted.`, confirmLabel: 'Delete', danger: true }))) return;
  const li = panel.querySelector(`.nt-item[data-id="${n.id}"]`);
  if (li && !reducedMotion()) {
    // fold the note away before the rest close the gap
    await li.animate([{ opacity: 1, height: li.offsetHeight + 'px', transform: 'none' }, { opacity: 0, height: '0px', paddingTop: '0px', paddingBottom: '0px', transform: 'translateX(-24px)' }],
      { duration: 260, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' }).finished.catch(() => {});
  }
  data.list = data.list.filter((x) => x.id !== n.id); // by id: another tab may have reloaded the list meanwhile
  if (data.current === n.id) data.current = data.list[0]?.id || null;
  persist(true);
  glide(() => draw());
}

function drawList() {
  const list = panel.querySelector('.nt-list');
  const notes = ordered();
  const hasStar = notes.some((n) => n.star), hasPlain = notes.some((n) => !n.star);
  const label = (t) => { const h = document.createElement('li'); h.className = 'nt-group'; h.setAttribute('role', 'presentation'); h.textContent = t; return h; };
  list.replaceChildren(...notes.flatMap((n, i) => {
    const li = document.createElement('li');
    li.className = 'nt-item' + (n.id === data.current ? ' on' : '') + (n.star ? ' starred' : '');
    li.dataset.id = n.id;
    li.setAttribute('role', 'option');
    li.setAttribute('aria-selected', String(n.id === data.current));
    li.tabIndex = 0;
    li.innerHTML = '<div class="nt-item-title"></div><div class="nt-item-sub"><time></time><span></span></div><button type="button" class="nt-star" aria-label="Star note">' + STAR + '</button><button type="button" class="nt-del" aria-label="Delete note"><svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" d="M6 6l12 12M18 6L6 18"/></svg></button>';
    li.querySelector('.nt-item-title').textContent = titleOf(n);
    li.querySelector('time').textContent = when(n.at);
    li.querySelector('.nt-item-sub span').textContent = snippetOf(n) || 'No more text';
    const star = li.querySelector('.nt-star');
    star.setAttribute('aria-pressed', String(!!n.star));
    star.setAttribute('aria-label', n.star ? 'Unstar note' : 'Star note');
    star.addEventListener('click', () => toggleStar(n));
    li.addEventListener('click', (e) => { if (!e.target.closest('.nt-del, .nt-star')) select(n.id); });
    li.addEventListener('keydown', (e) => { if (e.key === 'Enter') select(n.id); });
    li.querySelector('.nt-del').addEventListener('click', () => removeNote(n));
    const out = [li];
    if (i === 0 && hasStar) out.unshift(label('Starred'));
    if (hasStar && hasPlain && !n.star && i > 0 && notes[i - 1].star) out.unshift(label('Notes'));
    return out;
  }));
}

function drawMeta() {
  const n = cur();
  panel.querySelector('.nt-meta').textContent = n
    ? `${new Date(n.at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })} at ${fmtTime(n.at)}`
    : '';
}

function drawStarMain(pop = false) {
  const n = cur(), b = panel.querySelector('.nt-star-main');
  b.hidden = !n;
  b.setAttribute('aria-pressed', String(!!n?.star));
  b.setAttribute('aria-label', n?.star ? 'Unstar this note' : 'Star this note');
  if (pop && n?.star && !reducedMotion()) b.animate([{ transform: 'scale(.6)' }, { transform: 'scale(1.3)' }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.3,1.4,.5,1)' });
}

function draw() {
  if (!cur()) data.current = data.list[0]?.id || null;
  const n = cur();
  panel.classList.toggle('is-empty', !n);
  panel.querySelector('.nt-title').value = n?.title || '';
  panel.querySelector('.nt-body').value = n?.body || '';
  drawList();
  drawMeta();
  drawStarMain();
  // the editor slides in fresh for each note
  const ed = panel.querySelector('.nt-editor');
  if (n && ed.dataset.id !== n.id && !reducedMotion()) ed.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
  ed.dataset.id = n?.id || '';
}

/** Open Notes; with an id, open that note. With { create: true }, start a new one. */
export async function openNotes(id = null, { create: makeNew = false } = {}) {
  await load();
  if (!panel) build();
  clearTimeout(hideT);
  const wasOpen = !panel.hidden && panel.classList.contains('in');
  if (id && data.list.some((n) => n.id === id)) { dropBlank(id); data.current = id; }
  if (makeNew || !data.list.length) create(); // nothing yet: start a note so you can just type
  else draw();
  if (wasOpen) return;
  panel.hidden = false;
  requestAnimationFrame(() => panel.classList.add('in'));
  // the list fans in, one note after another
  if (!reducedMotion()) panel.querySelectorAll('.nt-item, .nt-group').forEach((el, i) => el.animate(
    [{ opacity: 0, transform: 'translateX(-14px)' }, { opacity: 1, transform: 'none' }],
    { duration: 380, delay: 120 + Math.min(i, 12) * 35, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' }));
  const n = cur();
  const field = panel.querySelector(n && !n.title ? '.nt-title' : '.nt-body');
  if (n) setTimeout(() => field.focus({ preventScroll: true }), 80);
}

export function close() {
  if (!panel || panel.hidden) return;
  if (dropBlank()) { data.current = data.list[0]?.id || null; }
  persist(true);
  panel.classList.remove('in');
  hideT = setTimeout(() => { panel.hidden = true; }, 260);
}

// Another tab changed the notes: pick it up next time (or now, if open and not typing).
store.onChange?.((changes) => {
  if (!changes[KEY] || !loaded) return;
  const typing = panel && !panel.hidden && panel.contains(document.activeElement) && document.activeElement.matches('input, textarea');
  if (typing) return;
  data = changes[KEY].newValue || { list: [], current: null };
  if (panel && !panel.hidden) draw();
});
