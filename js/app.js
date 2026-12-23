import { note } from './quiet-errors.js'; // first: keeps handled failures off chrome://extensions
import * as store from './store.js';
import {
  normalizeUrl, prettyName, scanPage, resolveIcon,
  iconFromImageUrl, iconFromFile, letterTile, SOURCE_LABEL, ICON_PIPELINE,
} from './icons.js';
import { fetchCurrent, searchCities, currentPosition, iconSvg, describe } from './weather.js';
import { uiConfirm, uiAlert } from './ui-dialog.js';
import { createWidgetLayer, WIDGET_TYPES } from './widgets.js';
import { createSearch, ENGINES } from './search.js';
import { flip, exit, measure, play, reducedMotion } from './motion.js';
import { setClock24 } from './timefmt.js';
import { loadGoogleAccounts } from './google-widget.js';
import { checkForUpdate, dismissUpdate, currentVersion, REPO } from './updates.js';
import { pictureColors, clockFillFor } from './palette.js';
import { coverRect, renderClockSwatches } from './clock-scene.js';
import { renderLiquidClock } from './clock-glass.js';
import { runPixelSwap, cancelPixelSwap } from './pixel-swap.js';
import {
  SCHEMA_VERSION, DEFAULT_SETTINGS, BUILTINS, CLOCK_KEYS,
  makeNotesApp, activeOf, wallKey, stashClock, loadClock,
  freshState, normalize, validateBackup,
} from './state-schema.js';
import {
  listWallpapers, getWallpaper, putWallpaper, deleteWallpaper, clearWallpapers, engineInstalled, downloadEngine, removeEngine, MODEL_SIZE_MB,
} from './wallstore.js';

const NOTES_ICON = new URL('../assets/notes-icon.svg', import.meta.url).href;
const loadNotes = () => import('./notes.js');
const loadUpdater = () => import('./updater.js');
const isStoreInstall = () => {
  try { return !!globalThis.chrome?.runtime?.getManifest?.().update_url; } catch { return false; }
};
const canInPlaceUpdate = () => {
  if (isStoreInstall()) return false;
  return typeof window.showDirectoryPicker === 'function' && !!globalThis.chrome?.runtime?.reload;
};

const $ = (s, el = document) => el.querySelector(s);
const uid = () => Math.random().toString(36).slice(2, 10);
const ICON_TTL = 1000 * 60 * 60 * 24 * 30; // re-check cached icons monthly

const WATCH_SERVICES = [
  { id: 'prime', name: 'Prime Video', setting: 'continueWatching', color: '#1399ff', match: /primevideo\.com|amazon\.[a-z.]+\/(gp\/video|prime)/i },
  { id: 'netflix', name: 'Netflix', setting: 'watchNetflix', color: '#e50914', match: /netflix\.com/i },
  { id: 'hotstar', name: 'JioHotstar', setting: 'watchHotstar', color: '#1f6fe5', match: /hotstar\.com/i },
];
const watchKey = (id) => 'watch:' + id;

/** Re-apply everything that depends on settings (after sync). */
function applyAllSettings() {
  lastMinute = '';
  applyWidgetsShown();
  applyTypeStyle();
  applyNight();
  refreshWeather();
  syncAdvanced();
}

const GLASS_TINTS = {
  dark: [14, 26, 30],
  obsidian: [6, 10, 14],
  frost: [210, 228, 236],
  light: [248, 250, 252],
};
function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return [14, 26, 30];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function applyGlass() {
  const st = state.settings;
  const root = document.documentElement.style;
  const blur = Math.max(0, Math.min(48, +(st.glassBlur ?? 28)));
  const vib = Math.max(0, Math.min(200, +(st.glassVibrancy ?? 120)));
  const sat = (1 + 0.75 * (vib / 100)).toFixed(2);
  const op = Math.max(5, Math.min(85, +(st.glassOpacity ?? 34))) / 100;
  const lens = Math.max(0, Math.min(100, +(st.glassLens ?? 60))) / 100;
  const tintKey = st.glassTint || 'dark';
  const [r, g, b] = tintKey === 'custom' ? hexToRgb(st.glassTintCustom) : (GLASS_TINTS[tintKey] || GLASS_TINTS.dark);
  const chrom = st.glassChromatic !== false;
  const depth = st.glassDepth !== false;

  const hiAlpha = (0.10 + 0.36 * lens).toFixed(2);
  const midAlpha = Math.max(0.02, op * 0.22).toFixed(2);
  const rimTop = (0.12 + 0.46 * lens).toFixed(2);
  const rimSide = (0.05 + 0.20 * lens).toFixed(2);
  const strokeAlpha = (0.09 + 0.24 * lens).toFixed(2);
  const contrast = (1 + 0.08 * lens).toFixed(2);
  const bright = (1.02 + 0.06 * lens).toFixed(2);

  root.setProperty('--glass', `linear-gradient(155deg, rgba(255,255,255,${hiAlpha}) 0%, rgba(${r},${g},${b},${midAlpha}) 40%, rgba(${r},${g},${b},${op.toFixed(2)}) 100%)`);
  root.setProperty('--glass-strong', `linear-gradient(155deg, rgba(255,255,255,${Math.min(0.45, +hiAlpha + 0.04).toFixed(2)}) 0%, rgba(${r},${g},${b},${Math.min(0.9, op + 0.42).toFixed(2)}) 46%, rgba(${r},${g},${b},${Math.min(0.94, op + 0.50).toFixed(2)}) 100%)`);
  root.setProperty('--glass-filter', `blur(${blur}px) saturate(${sat}) contrast(${contrast}) brightness(${bright})`);
  root.setProperty('--stroke', `rgba(255, 255, 255, ${strokeAlpha})`);

  const leftRim = chrom ? `rgba(120, 225, 255, ${(0.10 + 0.28 * lens).toFixed(2)})` : `rgba(255, 255, 255, ${rimSide})`;
  const rightRim = chrom ? `rgba(255, 165, 210, ${(0.08 + 0.22 * lens).toFixed(2)})` : `rgba(255, 255, 255, ${(rimSide * 0.6).toFixed(2)})`;
  const bottomRim = depth ? `rgba(0, 0, 0, ${(0.18 + 0.22 * lens).toFixed(2)})` : 'rgba(255, 255, 255, 0.06)';
  root.setProperty('--glass-rim', `inset 0 1.25px 0 rgba(255,255,255,${rimTop}), inset 1.25px 0 0 ${leftRim}, inset -1.25px 0 0 ${rightRim}, inset 0 -1.25px 0 ${bottomRim}`);
  root.setProperty('--glass-shadow', depth ? '0 24px 64px rgba(0,0,0,.42)' : '0 4px 14px rgba(0,0,0,.14)');

  document.body.classList.toggle('glass-no-dock', st.glassDock === false);
  document.body.classList.toggle('glass-no-search', st.glassSearch === false);
  document.body.classList.toggle('glass-no-widgets', st.glassWidgets === false);
  document.body.classList.toggle('glass-no-cards', st.glassCards === false);
}

function applyTypeStyle() {
  const st = state.settings, root = document.documentElement.style;
  const clockStyle = st.clockStyle || 'classic';
  document.body.dataset.clockStyle = st.clockMini ? 'classic' : clockStyle;
  document.body.classList.toggle('no-date', st.showDate === false);
  root.setProperty('--clock-scale', st.clockScale / 100);
  root.setProperty('--clock-weight', st.clockWeight);
  root.setProperty('--wall-blur', st.wallBlur || 0);
  setClock24(st.clock24); // widgets, weather and Notes follow the clock's 12/24-hour choice
  root.setProperty('--bar-scale', st.barScale / 100);
  document.body.classList.toggle('clock-mini', !!st.clockMini);
  const macDockOn = st.dockMagnify !== false && !reducedMotion();
  document.body.classList.toggle('mac-dock', macDockOn);
  if (!macDockOn && typeof resetDockMag === 'function') resetDockMag(true);
  if (typeof invalidateDockRest === 'function') requestAnimationFrame(invalidateDockRest);
  applyGlass();
  applyClockColor();
  if (typeof updateArrows === 'function') requestAnimationFrame(updateArrows);
  if (typeof fitTopbar === 'function') requestAnimationFrame(fitTopbar);
  if (typeof tick === 'function' && state && !st.clockMini && clockStyle === 'glass') {
    lastMinute = '';
    requestAnimationFrame(() => tick());
  }
}

/* ============================ state ============================ */

let state;
const iconCache = new Map(); // appId -> data URL
const inflight = new Set();

const profile = () => activeOf(state);
const shortcutsList = (p = profile()) => (p.shortcuts = p.shortcuts || []);
const allDockItems = (p = profile()) => [...(p.apps || []), ...(p.shortcuts || [])];
const findApp = (id) => allDockItems().find((a) => a.id === id);
const isShortcut = (item, p = profile()) => (p.shortcuts || []).includes(item);
const listForItem = (item, p = profile()) => (isShortcut(item, p) ? shortcutsList(p) : (p.apps = p.apps || []));

let saveTimer = null;
let selfWrite = false;
let clockPending = false; // a new wallpaper is chosen but its own clock settings aren't loaded yet
async function writeState() {
  saveTimer = null;
  selfWrite = true;
  try { await store.set({ state }); } finally { setTimeout(() => (selfWrite = false), 50); }
}
function save() {
  if (!clockPending) stashClock(state);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(writeState, 60);
}
function dropPendingSave() { clearTimeout(saveTimer); saveTimer = null; }
// Leaving the page within those 60 ms must not lose the last change.
addEventListener('pagehide', () => { if (saveTimer) { dropPendingSave(); writeState(); } });

async function loadIcons(apps) {
  const keys = apps.filter((a) => a.icon?.kind === 'data' && !iconCache.has(a.id)).map((a) => 'icon:' + a.id);
  if (!keys.length) return;
  const got = await store.get(keys);
  for (const [k, v] of Object.entries(got)) {
    iconCache.set(k.slice(5), v);
    showIcon(k.slice(5), v);
  }
}
// Icons drawn before their image loaded (e.g. in an app folder) catch up here.
function showIcon(id, src) {
  document.querySelectorAll(`img[data-app-icon="${CSS.escape(id)}"]`).forEach((img) => { img.src = src; });
}

/* ============================ clock ============================ */

const dateEl = $('#dateText');
const clockEl = $('#clock');
const mondTimeEl = $('#mondTime');
let lastMinute = '';
let tickTimer;
function tick() {
  const now = new Date();
  setClock24(state.settings.clock24); // every time on the page follows the clock's 12/24-hour choice
  let h = now.getHours();
  const m = String(now.getMinutes()).padStart(2, '0');
  if (!state.settings.clock24) h = h % 12 || 12;
  const hh = state.settings.clock24 ? String(h).padStart(2, '0') : String(h);
  const style = state.settings.clockMini ? 'classic' : (state.settings.clockStyle || 'classic');
  const key = `${hh}:${m}:${style}`;
  if (key !== lastMinute) {
    lastMinute = key;
    if (style !== 'glass') clockEl.removeAttribute('aria-label');
    if (style === 'mond') {
      const day = now.toLocaleDateString(undefined, { weekday: 'long' }).toUpperCase();
      const dNum = now.getDate();
      const mon = now.toLocaleDateString('en-US', { month: 'short' }).toUpperCase();
      clockEl.textContent = day;
      dateEl.textContent = `${dNum} ${mon} ${now.getFullYear()}`;
      if (mondTimeEl) {
        mondTimeEl.textContent = `-${hh}:${m}-`;
        mondTimeEl.hidden = false;
      }
    } else if (style === 'glass') {
      renderLiquidClock(clockEl, `${hh}:${m}`);
      dateEl.textContent = now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
      if (mondTimeEl) mondTimeEl.hidden = true;
    } else {
      clockEl.textContent = `${hh}:${m}`;
      dateEl.textContent = now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
      if (mondTimeEl) mondTimeEl.hidden = true;
    }
    document.title = 'New Tab';
    if (typeof fitTopbar === 'function') requestAnimationFrame(fitTopbar);
  }
  clearTimeout(tickTimer); // tick() is also called directly: keep a single timer
  tickTimer = setTimeout(tick, 1000 - now.getMilliseconds() + 5);
}

/* ============================ top bar ============================ */

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dockStack = $('#dockStack');

const searchShown = () => profile().showSearch !== false;
const watchShown = () => profile().showWatch !== false;

// The top bar keeps its height at any size, giving things up as the window narrows:
// 1. the small clock drops the date,
// 2. the night button goes, then 3. the widgets button, and the small clock moves to the right end.
// The small clock stays centred until then.
const TB_CLASSES = ['tb-no-date', 'tb-no-night', 'tb-no-widgets', 'tb-clock-right'];
function fitTopbar() {
  const body = document.body, time = $('.time');
  if (!state || !time) return;
  body.classList.remove(...TB_CLASSES);
  const W = innerWidth, pad = 26, room = 16, btn = 44, btnGap = 10;
  const mini = body.classList.contains('clock-mini');
  const span = (els) => {
    const rs = els.filter((e) => e && e.offsetParent !== null).map((e) => e.getBoundingClientRect());
    return rs.length ? Math.max(...rs.map((x) => x.right)) - Math.min(...rs.map((x) => x.left)) : 0;
  };
  const withDate = mini ? span([...time.children]) : 0;
  const timeOnly = mini ? span([clockEl]) : 0;
  const levels = mini
    ? [[], ['tb-no-date'], ['tb-no-date', 'tb-no-night'], ['tb-no-date', 'tb-no-night', 'tb-no-widgets', 'tb-clock-right']]
    : [[], ['tb-no-night'], ['tb-no-night', 'tb-no-widgets']];
  const fits = (lv) => {
    const nBtn = (lv.includes('tb-no-night') ? 0 : 1) + (lv.includes('tb-no-widgets') ? 0 : 1);
    const right = nBtn ? nBtn * btn + (nBtn - 1) * btnGap : 0;
    if (!mini) return pad + room + right + pad <= W;
    const cw = lv.includes('tb-no-date') ? timeOnly : withDate;
    if (lv.includes('tb-clock-right')) return true;
    return W / 2 - cw / 2 >= pad + room && W / 2 + cw / 2 <= W - pad - right - room;
  };
  const pick = levels.find(fits) || levels[levels.length - 1];
  body.classList.add(...pick);
}
addEventListener('resize', () => fitTopbar());

let booted = false;   // no entrance animations on first paint

/** Animate the bar from its old width to its new natural width (FLIP). */
function glideDockWidth(fromW) {
  dock.style.width = '';
  const toW = dock.getBoundingClientRect().width;
  if (Math.abs(toW - fromW) < 1) return;
  dock.style.width = fromW + 'px';
  dock.getBoundingClientRect();     // commit the starting width
  dock.classList.add('gliding');
  dock.style.width = toW + 'px';
  clearTimeout(glideDockWidth.t);
  glideDockWidth.t = setTimeout(() => {
    dock.classList.remove('gliding');
    dock.style.width = '';
    updateArrows();
    invalidateDockRest();
  }, 520);
}

function applyWidgetsShown() {
  const on = state.settings.widgetsShown !== false;
  $('#widgetLayer').classList.toggle('hidden-widgets', !on);
}

/* ---------- linear bookmarks bar ---------- */
const bookmarksBtn = $('#bookmarksBtn');
const bookmarksBar = $('#bookmarksBar');

function faviconFor(url, size = 32) {
  if (!url) return '';
  if (globalThis.chrome?.runtime?.getURL) {
    return chrome.runtime.getURL(`/_favicon/?pageUrl=${encodeURIComponent(url)}&size=${size}`);
  }
  const h = hostOf(url);
  return h ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(h)}&sz=${size}` : '';
}

function flattenBookmarks(nodes, out = []) {
  for (const n of nodes || []) {
    if (n.url && /^https?:|^file:/i.test(n.url)) out.push({ id: n.id, title: n.title || n.url, url: n.url });
    if (n.children) flattenBookmarks(n.children, out);
  }
  return out;
}

const bmMenu = document.createElement('div');
bmMenu.className = 'menu bm-ctx';
bmMenu.setAttribute('role', 'menu');
bmMenu.hidden = true;
document.body.append(bmMenu);
let bmMenuTarget = null;
const closeBmMenu = () => { bmMenu.hidden = true; bmMenuTarget = null; };
document.addEventListener('pointerdown', (e) => { if (!bmMenu.contains(e.target)) closeBmMenu(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeBmMenu(); });

function openBmEdit(bm) {
  if (!bookmarksBar || !bm) return;
  bookmarksBar.querySelector('.bm-edit-pop')?.remove();
  const form = document.createElement('form');
  form.className = 'bm-edit-pop';
  form.autocomplete = 'off';
  form.innerHTML = `
    <div class="bm-edit-title">Edit bookmark</div>
    <input type="text" name="title" placeholder="Name" aria-label="Bookmark name" required>
    <input type="text" name="url" inputmode="url" placeholder="https://example.com" aria-label="Bookmark URL" required>
    <div class="bm-edit-actions">
      <button type="button" class="btn sm ghost bm-edit-cancel">Cancel</button>
      <button type="submit" class="btn sm primary">Save</button>
    </div>`;
  const titleIn = form.querySelector('input[name="title"]');
  const urlIn = form.querySelector('input[name="url"]');
  titleIn.value = bm.title || '';
  urlIn.value = bm.url || '';
  form.querySelector('.bm-edit-cancel').addEventListener('click', () => form.remove());
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = titleIn.value.trim();
    let url = urlIn.value.trim();
    if (!url) return;
    if (!/^[a-z]+:/i.test(url)) url = 'https://' + url;
    try {
      await chrome.bookmarks.update(bm.id, { title: title || url, url });
    } catch { /* ignore */ }
    form.remove();
    renderBookmarksBar();
  });
  bookmarksBar.append(form);
  setTimeout(() => { titleIn.focus(); titleIn.select(); }, 20);
}

bmMenu.addEventListener('click', async (e) => {
  const act = e.target.closest('button')?.dataset.act;
  const bm = bmMenuTarget;
  if (!act || !bm) return;
  closeBmMenu();
  if (act === 'open-new') {
    window.open(bm.url, '_blank', 'noopener');
  } else if (act === 'edit') {
    openBmEdit(bm);
  } else if (act === 'remove') {
    try { await chrome.bookmarks.remove(bm.id); } catch { /* ignore */ }
    renderBookmarksBar();
  }
});

async function renderBookmarksBar() {
  if (!bookmarksBar || !bookmarksBtn) return;
  bookmarksBar.innerHTML = '';
  const br = bookmarksBtn.getBoundingClientRect();
  const startDx = (br.left + br.width / 2) - innerWidth / 2;
  const startDy = (br.top + br.height / 2) - innerHeight / 2;
  bookmarksBar.style.setProperty('--bm-start-x', `${startDx.toFixed(1)}px`);
  bookmarksBar.style.setProperty('--bm-start-y', `${startDy.toFixed(1)}px`);

  const backdrop = document.createElement('div');
  backdrop.className = 'bm-backdrop';
  backdrop.addEventListener('click', () => setBookmarksOpen(false));

  const hub = document.createElement('button');
  hub.type = 'button';
  hub.className = 'bm-hub';
  hub.title = 'Close bookmarks';
  hub.setAttribute('aria-label', 'Close bookmarks');
  hub.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" d="M6.5 4.5h11a1 1 0 0 1 1 1v14.5l-6.5-4-6.5 4V5.5a1 1 0 0 1 1-1Z"/></svg>';
  hub.addEventListener('click', () => setBookmarksOpen(false));

  const hubLabel = document.createElement('div');
  hubLabel.className = 'bm-hub-label';
  hubLabel.textContent = 'Bookmarks';

  bookmarksBar.append(backdrop, hub, hubLabel);

  if (!globalThis.chrome?.bookmarks) {
    hubLabel.textContent = 'Reload extension to enable bookmarks';
    return;
  }

  let items = [];
  try {
    const tree = await chrome.bookmarks.getTree();
    const rootChildren = tree?.[0]?.children || [];
    const barNode = rootChildren.find((n) => n.id === '1' || /bookmarks?\s*bar/i.test(n.title || '')) || rootChildren[0];
    const seen = new Set();
    const pushUnique = (list) => {
      for (const bm of list) {
        if (!seen.has(bm.url)) { seen.add(bm.url); items.push(bm); }
      }
    };
    if (barNode) pushUnique(flattenBookmarks([barNode]));
    for (const node of rootChildren) {
      if (node !== barNode) pushUnique(flattenBookmarks([node]));
    }
  } catch { /* ignore */ }
  if (!hub.isConnected) return; // opened or redrawn again while the bookmarks were loading

  if (!items.length) {
    hubLabel.textContent = 'No bookmarks found';
    return;
  }

  // Full 360° circle around the center hub (up to 10 in inner ring, 10 in outer ring)
  const shown = items.slice(0, 20);
  bookmarksBar.style.setProperty('--bm-n', String(shown.length));
  const ring1Count = Math.min(10, shown.length);
  const ring2Count = Math.max(0, shown.length - ring1Count);
  const r1 = Math.min(148, Math.max(106, Math.min(innerWidth, innerHeight) * 0.19));
  const r2 = Math.min(232, r1 + 78);

  shown.forEach((bm, idx) => {
    const inRing2 = idx >= ring1Count;
    const count = inRing2 ? ring2Count : ring1Count;
    const pos = inRing2 ? idx - ring1Count : idx;
    const r = inRing2 ? r2 : r1;
    const angleOffset = inRing2 ? Math.PI / count : 0;
    const rad = -Math.PI / 2 + (pos / count) * Math.PI * 2 + angleOffset;
    const dx = Math.cos(rad) * r;
    const dy = Math.sin(rad) * r;

    const a = document.createElement('a');
    a.className = 'bm-item';
    a.href = bm.url;
    a.title = bm.title;
    a.setAttribute('aria-label', bm.title);
    if (state.settings.appsNewTab) { a.target = '_blank'; a.rel = 'noopener'; }
    a.style.setProperty('--bm-x', `${dx.toFixed(1)}px`);
    a.style.setProperty('--bm-y', `${dy.toFixed(1)}px`);
    a.style.setProperty('--bm-i', String(idx));
    a.dataset.rad = String(rad);
    a.dataset.r = String(r);

    const img = document.createElement('img');
    img.src = faviconFor(bm.url, 32);
    img.alt = '';
    img.loading = 'lazy';
    img.addEventListener('error', () => {
      img.remove();
      const ch = document.createElement('span');
      ch.className = 'bm-mono';
      ch.textContent = (bm.title || hostOf(bm.url) || '?').trim()[0]?.toUpperCase() || '?';
      a.prepend(ch);
    }, { once: true });

    const label = document.createElement('span');
    label.className = 'bm-tip';
    label.textContent = bm.title;
    a.append(img, label);

    a.addEventListener('pointerenter', () => { hubLabel.textContent = bm.title; });
    a.addEventListener('focus', () => { hubLabel.textContent = bm.title; });
    a.addEventListener('pointerleave', () => { hubLabel.textContent = 'Bookmarks'; });
    a.addEventListener('blur', () => { hubLabel.textContent = 'Bookmarks'; });
    a.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeMenu();
      closePageMenu();
      bmMenuTarget = bm;
      bmMenu.innerHTML = `
        <button type="button" role="menuitem" data-act="edit">Edit bookmark…</button>
        <button type="button" role="menuitem" data-act="open-new">Open in new tab</button>
        <hr>
        <button type="button" role="menuitem" data-act="remove" class="danger">Remove</button>`;
      bmMenu.hidden = false;
      const mw = bmMenu.offsetWidth, mh = bmMenu.offsetHeight;
      bmMenu.style.left = Math.min(e.clientX, innerWidth - mw - 8) + 'px';
      bmMenu.style.top = Math.max(8, Math.min(e.clientY, innerHeight - mh - 8)) + 'px';
      bmMenu.querySelector('button')?.focus();
    });
    bookmarksBar.append(a);
  });
}

/* ---------- open tabs switcher pill & drawer ---------- */
const tabsBtn = $('#tabsBtn');
const tabsCount = $('#tabsCount');
const tabsDrawer = $('#tabsDrawer');
const tabsSearch = $('#tabsSearch');
const tabsList = $('#tabsList');
let openTabsCache = [];

async function queryOpenTabs() {
  if (!globalThis.chrome?.tabs?.query) return [];
  try { return await chrome.tabs.query({}); } catch { return []; }
}

async function updateTabsCount() {
  if (!tabsCount) return;
  const tabs = await queryOpenTabs();
  openTabsCache = tabs;
  tabsCount.textContent = String(tabs.length);
  if (tabsDrawer && !tabsDrawer.hidden) drawTabsList();
}

function drawTabsList() {
  if (!tabsList) return;
  const q = (tabsSearch?.value || '').trim().toLowerCase();
  const filtered = q
    ? openTabsCache.filter((t) => (t.title || '').toLowerCase().includes(q) || (t.url || '').toLowerCase().includes(q))
    : openTabsCache;
  tabsList.innerHTML = '';
  if (!filtered.length) {
    const empty = document.createElement('li');
    empty.className = 'tabs-empty';
    empty.textContent = openTabsCache.length ? 'No matching tabs' : 'No open tabs';
    tabsList.append(empty);
    return;
  }
  for (const t of filtered) {
    const li = document.createElement('li');
    li.className = 'tab-row' + (t.active ? ' active' : '');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tab-go';
    btn.title = t.url || t.title || '';
    const img = document.createElement('img');
    img.src = t.favIconUrl || faviconFor(t.url || '', 32);
    img.alt = '';
    img.loading = 'lazy';
    const meta = document.createElement('span');
    meta.className = 'tab-meta';
    const title = document.createElement('b');
    title.textContent = t.title || 'Untitled';
    const host = document.createElement('span');
    host.textContent = hostOf(t.url || '') || (t.url || '').split('/')[0] || '';
    meta.append(title, host);
    btn.append(img, meta);
    btn.addEventListener('click', async () => {
      try {
        await chrome.tabs.update(t.id, { active: true });
        if (t.windowId != null) await chrome.windows.update(t.windowId, { focused: true });
      } catch { /* ignore */ }
      setTabsOpen(false);
    });

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'tab-x';
    closeBtn.title = 'Close tab';
    closeBtn.setAttribute('aria-label', `Close ${t.title || 'tab'}`);
    closeBtn.innerHTML = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M6 6l12 12M18 6L6 18"/></svg>';
    closeBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      try { await chrome.tabs.remove(t.id); } catch { /* ignore */ }
      openTabsCache = openTabsCache.filter((x) => x.id !== t.id);
      if (tabsCount) tabsCount.textContent = String(openTabsCache.length);
      drawTabsList();
    });

    li.append(btn, closeBtn);
    tabsList.append(li);
  }
}

async function setTabsOpen(open) {
  if (!tabsDrawer || !tabsBtn) return;
  if (open) setBookmarksOpen(false);
  tabsDrawer.hidden = !open;
  tabsBtn.setAttribute('aria-expanded', String(open));
  tabsBtn.setAttribute('aria-pressed', String(open));
  if (open) {
    if (tabsSearch) tabsSearch.value = '';
    openTabsCache = await queryOpenTabs();
    if (tabsCount) tabsCount.textContent = String(openTabsCache.length);
    drawTabsList();
    setTimeout(() => tabsSearch?.focus(), 20);
  }
}

tabsBtn?.addEventListener('click', () => setTabsOpen(tabsDrawer.hidden));
tabsSearch?.addEventListener('input', drawTabsList);
document.addEventListener('pointerdown', (e) => {
  if (tabsDrawer && !tabsDrawer.hidden && !tabsDrawer.contains(e.target) && !tabsBtn?.contains(e.target)) {
    setTabsOpen(false);
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && tabsDrawer && !tabsDrawer.hidden) setTabsOpen(false);
});
if (globalThis.chrome?.tabs) {
  chrome.tabs.onCreated?.addListener(() => updateTabsCount());
  chrome.tabs.onRemoved?.addListener(() => updateTabsCount());
  chrome.tabs.onUpdated?.addListener((_id, info) => { if (info.title || info.status === 'complete') updateTabsCount(); });
}
updateTabsCount();

let bmClosing = false;
async function setBookmarksOpen(open) {
  if (!bookmarksBar || !bookmarksBtn) return;
  if (open) {
    bmClosing = false;
    setTabsOpen(false);
    bookmarksBar.hidden = false;
    bookmarksBar.classList.remove('closing');
    bookmarksBtn.setAttribute('aria-expanded', 'true');
    bookmarksBtn.setAttribute('aria-pressed', 'true');
    bookmarksBtn.classList.add('bm-hidden');
    renderBookmarksBar();
    return;
  }
  if (bookmarksBar.hidden || bmClosing) return;
  closeBmMenu();
  bookmarksBar.querySelector('.bm-edit-pop')?.remove();
  bmClosing = true;
  bookmarksBtn.setAttribute('aria-expanded', 'false');
  bookmarksBtn.setAttribute('aria-pressed', 'false');
  bookmarksBar.classList.add('closing');

  if (reducedMotion()) {
    bookmarksBar.hidden = true;
    bookmarksBar.classList.remove('closing');
    bookmarksBtn.classList.remove('bm-hidden');
    bmClosing = false;
    return;
  }

  const items = [...bookmarksBar.querySelectorAll('.bm-item')];
  const hub = bookmarksBar.querySelector('.bm-hub');
  const backdrop = bookmarksBar.querySelector('.bm-backdrop');
  const hubLabel = bookmarksBar.querySelector('.bm-hub-label');
  const startDx = bookmarksBar.style.getPropertyValue('--bm-start-x') || '35vw';
  const startDy = bookmarksBar.style.getPropertyValue('--bm-start-y') || '-40vh';
  const anims = [];

  if (hubLabel) {
    anims.push(hubLabel.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: 'ease-out', fill: 'forwards' }));
  }

  // Smooth polar-spiral inward into the center hub
  items.forEach((el, idx) => {
    const r0 = parseFloat(el.dataset.r || '120');
    const th0 = parseFloat(el.dataset.rad || '0');
    const frames = [];
    const steps = 8;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const ease = t * t * (3 - 2 * t);
      const r = r0 * (1 - ease);
      const th = th0 + 0.85 * ease;
      const x = Math.cos(th) * r;
      const y = Math.sin(th) * r;
      const sc = 1 - 0.78 * ease;
      const op = t < 0.65 ? 1 : Math.max(0, 1 - (t - 0.65) / 0.35);
      frames.push({ transform: `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${sc.toFixed(3)})`, opacity: op });
    }
    anims.push(el.animate(frames, {
      duration: 380,
      delay: Math.max(0, (items.length - 1 - idx) * 12),
      easing: 'cubic-bezier(.22, 1, .36, 1)',
      fill: 'forwards',
    }));
  });

  // Hub glides smoothly back to #bookmarksBtn as the icons tuck in
  const hubDelay = Math.min(180, Math.max(80, items.length * 10));
  if (hub) {
    anims.push(hub.animate(
      [
        { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 },
        { transform: `translate3d(${startDx}, ${startDy}, 0) scale(.72)`, opacity: 0 },
      ],
      { duration: 400, delay: hubDelay, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'forwards' }
    ));
  }
  if (backdrop) {
    anims.push(backdrop.animate(
      [{ opacity: 1 }, { opacity: 0 }],
      { duration: 360, delay: hubDelay, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'forwards' }
    ));
  }

  await Promise.all(anims.map((a) => a.finished.catch(() => {})));
  if (!bmClosing) return;
  bookmarksBar.hidden = true;
  bookmarksBar.classList.remove('closing');
  bookmarksBtn.classList.remove('bm-hidden');
  bmClosing = false;
}

bookmarksBtn?.addEventListener('click', () => setBookmarksOpen(bookmarksBar.hidden));
document.addEventListener('pointerdown', (e) => {
  if (bookmarksBar && !bookmarksBar.hidden && !bookmarksBar.contains(e.target) && !bookmarksBtn?.contains(e.target) && !bmMenu.contains(e.target)) {
    setBookmarksOpen(false);
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !bookmarksBar || bookmarksBar.hidden) return;
  const editPop = bookmarksBar.querySelector('.bm-edit-pop');
  if (editPop) { editPop.remove(); return; }
  if (!bmMenu.hidden) { closeBmMenu(); return; }
  setBookmarksOpen(false);
});

/* ---------- background right-click menu (Settings, Add widget, Show/Hide widgets) ---------- */
const pageMenu = document.createElement('div');
pageMenu.className = 'menu';
pageMenu.id = 'pageMenu';
pageMenu.setAttribute('role', 'menu');
pageMenu.hidden = true;
document.body.append(pageMenu);
const closePageMenu = () => { pageMenu.hidden = true; };

document.addEventListener('pointerdown', (e) => { if (!pageMenu.contains(e.target)) closePageMenu(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePageMenu(); });
document.addEventListener('contextmenu', (e) => {
  if (e.defaultPrevented) return;
  if (e.target.closest('.widget, .dock, .topbar, .bm-bar, dialog, .menu, input, textarea, select, a, button')) return;
  e.preventDefault();
  closeMenu();
  const widgetsOn = state.settings.widgetsShown !== false;
  pageMenu.innerHTML = `
    <button type="button" role="menuitem" data-act="toggle-widgets">${widgetsOn ? 'Hide widgets' : 'Show widgets'}</button>
    <button type="button" role="menuitem" data-act="add-widget">Create widget…</button>
    <hr>
    <button type="button" role="menuitem" data-act="settings">Settings</button>`;
  pageMenu.hidden = false;
  const mw = pageMenu.offsetWidth, mh = pageMenu.offsetHeight;
  pageMenu.style.left = Math.min(e.clientX, innerWidth - mw - 8) + 'px';
  pageMenu.style.top = Math.max(8, Math.min(e.clientY, innerHeight - mh - 8)) + 'px';
  pageMenu.querySelector('button')?.focus();
});
pageMenu.addEventListener('click', (e) => {
  const act = e.target.closest('button')?.dataset.act;
  if (!act) return;
  closePageMenu();
  if (act === 'toggle-widgets') {
    state.settings.widgetsShown = state.settings.widgetsShown === false;
    applyWidgetsShown();
    save();
  } else if (act === 'add-widget') {
    openAddSheet('widgets');
  } else if (act === 'settings') {
    openSettings();
  }
});

function applyNight() {
  document.body.classList.toggle('night', !!state.settings.night);
  $('#nightBtn').setAttribute('aria-pressed', String(!!state.settings.night));
}
$('#nightBtn').addEventListener('click', () => {
  state.settings.night = !state.settings.night;
  applyNight();
  save();
});

/* ============================ dock ============================ */

const track = $('#track');
const shortcutsTrack = $('#shortcutsTrack');
const shortcutsWrap = $('#shortcutsWrap');
const quickShortcutBtn = $('#quickShortcutBtn');
const dock = $('#dock');
const barRow = dock.querySelector('.bar-row');
const tip = $('#tip');

function iconSrc(app) {
  if (app.builtin === 'notes') return NOTES_ICON;
  if (!app.icon) return iconCache.get(app.id) || letterTile(app.name);
  if (app.icon.kind === 'remote') return app.icon.url;
  return iconCache.get(app.id) || letterTile(app.name);
}

function tileFor(app) {
  const a = document.createElement('a');
  a.className = 'tile';
  a.href = app.url;
  if (state.settings.appsNewTab && !app.builtin) { a.target = '_blank'; a.rel = 'noopener'; }
  a.dataset.id = app.id;
  a.setAttribute('role', 'listitem');
  a.setAttribute('aria-label', app.name);
  a.draggable = true;
  const img = document.createElement('img');
  img.alt = '';
  img.decoding = 'async';
  img.draggable = false;
  if (app.icon?.kind === 'remote') img.referrerPolicy = 'strict-origin-when-cross-origin';
  img.src = iconSrc(app);
  img.addEventListener('error', () => {
    // Brandfetch hotlink failed (blocked / removed) → fall back to the site's own icon.
    if (app.icon?.kind === 'remote') {
      app.icon = null;
      app.bfMissAt = Date.now();
      img.src = letterTile(app.name);
      queueIcon(app, { skipBrandfetch: true });
    }
  }, { once: false });
  a.append(img);
  if (!app.icon || inflight.has(app.id)) a.classList.add('loading');
  return a;
}

const drawerEl = $('#drawer');
const drawerGrid = $('#drawerGrid');

function drawerButton() {
  const b = document.createElement('button');
  b.className = 'tile util drawer-btn';
  b.id = 'drawerBtn';
  b.setAttribute('aria-label', 'All apps');
  b.setAttribute('aria-expanded', String(dock.classList.contains('open')));
  b.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M6 15l6-6 6 6"/></svg>';
  b.addEventListener('click', () => setDrawer(!dock.classList.contains('open')));
  return b;
}

function setDrawer(open, { focus = false } = {}) {
  if (open && state.settings.barStyle !== 'drawer') open = false;
  if (open) { resetDockMag(true); closeShortcutPop(); }
  dock.classList.toggle('open', open);
  drawerEl.inert = !open;
  $('#drawerBtn')?.setAttribute('aria-expanded', String(open));
  hideTip();
  if (open && focus) setTimeout(() => drawerGrid.querySelector('.tile')?.focus(), 60);
}

function renderDrawer(apps) {
  drawerGrid.innerHTML = '';
  $('#drawerTitle').textContent = `${profile().name} apps`;
  $('#drawerCount').textContent = `${apps.length} app${apps.length === 1 ? '' : 's'}`;
  for (const app of apps) {
    const item = document.createElement('div');
    item.className = 'drawer-item';
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = app.name;
    item.append(tileFor(app), name);
    drawerGrid.append(item);
  }
}

function needsIcon(app) {
  if (!app.icon) return true;
  const src = app.icon.source;
  if (src === 'custom') return false;
  const stale = app.icon.kind === 'data' && Date.now() - (app.icon.at || 0) > ICON_TTL;
  const oldPipeline = (app.icon.pv || 1) < ICON_PIPELINE;
  // Try Brandfetch once for icons found before a client ID was set.
  // (App Store and site app icons still win, so those don't need it).
  const upgrade = state.settings.brandfetchId && !['brandfetch', 'appstore', 'touch', 'maskable'].includes(src) && !app.bfTriedAt;
  return stale || oldPipeline || upgrade;
}

// Ids of apps kept in a folder widget in this mode: they're shown there, not on the bar.
// App folders hold shortcuts: every app stays on the bar.
const barApps = () => profile().apps;

async function renderDock() {
  resetDockMag(true);
  const apps = barApps();
  const shortcuts = shortcutsList();
  const { barStyle, barCount } = state.settings;
  const drawerMode = barStyle === 'drawer';
  await loadIcons(allDockItems());

  const animate = booted;
  const fromW = dock.getBoundingClientRect().width;
  const tiles = () => [...track.children, ...shortcutsTrack.children, searchEl, continueEl];
  const tileKey = (el) => el.dataset.id || el.id || el.className;
  const before = animate ? measure(tiles(), tileKey) : null;

  dock.classList.toggle('style-drawer', drawerMode);
  dock.style.setProperty('--count', barCount);
  track.innerHTML = '';
  if (!apps.length) {
    const e = document.createElement('div');
    e.className = 'empty';
    e.innerHTML = 'No apps yet. Press <b>+</b> to add some';
    track.append(e);
  }
  for (const app of drawerMode ? apps.slice(0, barCount) : apps) track.append(tileFor(app));
  if (drawerMode) {
    if (apps.length) track.append(drawerButton());
    renderDrawer(apps);
  } else {
    drawerGrid.innerHTML = '';
    setDrawer(false);
  }
  shortcutsTrack.innerHTML = '';
  for (const sc of shortcuts) shortcutsTrack.append(tileFor(sc));
  if (!apps.length) setDrawer(false);
  updateArrows();
  if (animate) {
    glideDockWidth(fromW);
    play(before, tiles(), { key: tileKey });
  }
  requestAnimationFrame(invalidateDockRest);
  for (const item of allDockItems()) if (needsIcon(item)) queueIcon(item);
}

// The app as it is in the state now: another tab's save swaps the whole state for a fresh copy.
const liveApp = (app) => findApp(app.id) || app;
function refreshTile(app) {
  app = liveApp(app);
  dock.querySelectorAll(`.tile[data-id="${app.id}"]`).forEach((old) => old.replaceWith(tileFor(app)));
}

/* ---------- icon queue (3 at a time) ---------- */

const queue = [];
let running = 0;
function queueIcon(app, opts = {}) {
  if (inflight.has(app.id)) return;
  inflight.add(app.id);
  dock.querySelectorAll(`.tile[data-id="${app.id}"]`).forEach((t) => t.classList.add('loading'));
  queue.push([app, opts]);
  pump();
}
function pump() {
  while (running < 3 && queue.length) {
    const [app, opts] = queue.shift();
    running++;
    fetchIconFor(app, opts).finally(() => { running--; inflight.delete(app.id); refreshTile(app); pump(); });
  }
}
async function fetchIconFor(app, { skipBrandfetch = false } = {}) {
  const bf = state.settings.brandfetchId;
  const recentMiss = app.bfMissAt && Date.now() - app.bfMissAt < ICON_TTL;
  if (bf) app.bfTriedAt = Date.now();
  try {
    const res = await resolveIcon(app.url, { brandfetchId: bf, skipBrandfetch: skipBrandfetch || recentMiss, name: app.name });
    await applyIcon(app, res);
  } catch (err) {
    note('icon lookup failed for', app.url, err); // it keeps its current icon
  }
}

async function applyIcon(app, res) {
  app = liveApp(app);
  if (res.kind === 'remote') {
    app.icon = { kind: 'remote', url: res.url, source: res.source, at: Date.now(), pv: ICON_PIPELINE };
    iconCache.delete(app.id);
    await store.remove('icon:' + app.id);
  } else {
    app.icon = { kind: 'data', source: res.source, at: Date.now(), pv: ICON_PIPELINE };
    iconCache.set(app.id, res.dataUrl);
    showIcon(app.id, res.dataUrl);
    await store.set({ ['icon:' + app.id]: res.dataUrl });
  }
  if (res.source === 'brandfetch') delete app.bfMissAt;
  save();
}

/* ---------- carousel scrolling ---------- */

function updateArrows() {
  const max = track.scrollWidth - track.clientWidth;
  dock.classList.toggle('overflow-l', track.scrollLeft > 4);
  dock.classList.toggle('overflow-r', track.scrollLeft < max - 4);
}
let lastTrackScroll = 0, lastScScroll = 0;
track.addEventListener('scroll', () => {
  const dx = track.scrollLeft - lastTrackScroll;
  lastTrackScroll = track.scrollLeft;
  if (dockRest && dx) {
    for (const [el, info] of dockRest) if (track.contains(el)) info.x -= dx;
  }
  updateArrows();
}, { passive: true });
shortcutsTrack.addEventListener('scroll', () => {
  const dx = shortcutsTrack.scrollLeft - lastScScroll;
  lastScScroll = shortcutsTrack.scrollLeft;
  if (dockRest && dx) {
    for (const [el, info] of dockRest) if (shortcutsTrack.contains(el)) info.x -= dx;
  }
}, { passive: true });
window.addEventListener('resize', () => { updateArrows(); hideTip(); invalidateDockRest(); });
const page = () => Math.max(track.clientWidth * 0.8, 120);
$('#arrowL').addEventListener('click', () => track.scrollBy({ left: -page() }));
$('#arrowR').addEventListener('click', () => track.scrollBy({ left: page() }));
const wheelScrollX = (box, e) => {
  if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && box.scrollWidth > box.clientWidth) {
    e.preventDefault();
    box.scrollBy({ left: e.deltaY, behavior: 'auto' });
  }
};
track.parentElement.addEventListener('wheel', (e) => wheelScrollX(track, e), { passive: false });
shortcutsWrap.addEventListener('wheel', (e) => wheelScrollX(shortcutsTrack, e), { passive: false });

/* ---------- Mac Dock magnification ---------- */

const DOCK_MAX_BOOST = 0.52;
const DOCK_K = 150 / 0.1; // React Bits Dock spring: stiffness 150, mass 0.1
const DOCK_C = 12 / 0.1;  // damping 12, mass 0.1
const DOCK_HOP = 22;      // px bounce height on click
const DOCK_HOP_TIME = 0.38;
let dockRest = null;
let dockTargetX = null;
let dockScales = new WeakMap();
let dockVel = new WeakMap();
let dockHops = new WeakMap();
let dockRaf = 0, dockLastT = 0;
let dockHoveredTile = null;

function hopDockTile(tile) {
  if (!tile || reducedMotion() || state?.settings?.dockMagnify === false) return;
  if (dockHops.get(tile)?.active) return;
  const gravity = (8 * DOCK_HOP) / (DOCK_HOP_TIME * DOCK_HOP_TIME);
  const launch = (gravity * DOCK_HOP_TIME) / 2;
  dockHops.set(tile, { lift: 0, rise: launch, launch, gravity, active: true });
  startDockMag();
}
barRow.addEventListener('click', (e) => {
  const tile = e.target.closest('.tile');
  if (tile) hopDockTile(tile);
});

function invalidateDockRest() { dockRest = null; }
const dockMagnifyActive = () => !!(
  state?.settings?.dockMagnify !== false
  && !reducedMotion()
  && !dock.classList.contains('open')
  && !dock.classList.contains('gliding')
  && !dragId
  && shortcutPop.hidden
);
const dockTiles = () => [...barRow.querySelectorAll('.tile')].filter((t) => t.offsetParent !== null);

function ensureDockRest() {
  if (dockRest) return dockRest;
  const list = dockTiles();
  const hadMag = list.some((t) => (dockScales.get(t) ?? 1) > 1.001);
  if (hadMag) for (const t of list) t.style.removeProperty('--dock-s');
  const m = new Map();
  const tr = track.scrollWidth > track.clientWidth ? track.getBoundingClientRect() : null;
  const sr = shortcutsTrack.scrollWidth > shortcutsTrack.clientWidth ? shortcutsTrack.getBoundingClientRect() : null;
  for (const t of list) {
    const r = t.getBoundingClientRect();
    const clip = track.contains(t) ? tr : shortcutsTrack.contains(t) ? sr : null;
    m.set(t, { x: r.left + r.width / 2, w: r.width, clip });
  }
  if (hadMag) {
    for (const t of list) {
      const s = dockScales.get(t) ?? 1;
      if (s > 1.001) t.style.setProperty('--dock-s', s.toFixed(4));
    }
  }
  dockRest = m;
  return m;
}

function dockTargetScale(el, rest) {
  if (dockTargetX == null) return 1;
  const info = rest.get(el);
  if (!info) return 1;
  if (info.clip && (info.x < info.clip.left - 8 || info.x > info.clip.right + 8)) return 1;
  const radius = Math.max(120, info.w * 2.45);
  const dist = Math.abs(dockTargetX - info.x);
  if (dist >= radius) return 1;
  const wave = 0.5 * (1 + Math.cos((Math.PI * dist) / radius));
  return 1 + DOCK_MAX_BOOST * Math.pow(wave, 1.15);
}

function tickDockMag(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - (dockLastT || now)) / 1000));
  dockLastT = now;
  if (!dockMagnifyActive()) dockTargetX = null;
  const rest = dockTargetX != null ? ensureDockRest() : null;
  const steps = Math.max(1, Math.ceil(dt * 240));
  const h = dt / steps;
  let anyMoving = false, anyActive = false;
  let trackExtra = 0, scExtra = 0;

  for (const t of dockTiles()) {
    let cur = dockScales.get(t) ?? 1;
    let vel = dockVel.get(t) ?? 0;
    const target = rest ? dockTargetScale(t, rest) : 1;
    for (let i = 0; i < steps; i++) {
      vel = (vel + h * DOCK_K * (target - cur)) / (1 + h * DOCK_C + h * h * DOCK_K);
      cur += vel * h;
    }
    if (Math.abs(vel) < 0.004 && Math.abs(target - cur) < 0.0015) {
      cur = target;
      vel = 0;
    } else {
      anyMoving = true;
    }
    dockScales.set(t, cur);
    dockVel.set(t, vel);
    if (cur <= 1.0005) {
      t.style.removeProperty('--dock-s');
    } else {
      t.style.setProperty('--dock-s', cur.toFixed(4));
      anyActive = true;
      const extra = (cur - 1) * (t.offsetWidth || 64);
      if (t.parentElement === track) trackExtra += extra;
      else if (t.parentElement === shortcutsTrack) scExtra += extra;
    }

    const hop = dockHops.get(t);
    if (hop?.active) {
      for (let i = 0; i < steps; i++) {
        if (!hop.active) break;
        hop.rise -= hop.gravity * h;
        hop.lift += hop.rise * h;
        if (hop.lift <= 0) {
          hop.lift = 0;
          hop.rise *= -0.36;
          if (hop.rise < hop.launch * 0.2) { hop.rise = 0; hop.active = false; }
        }
      }
      if (hop.active && hop.lift > 0.1) {
        t.style.setProperty('--dock-hop', `-${hop.lift.toFixed(1)}px`);
        anyMoving = true;
      } else {
        t.style.removeProperty('--dock-hop');
      }
    }
  }

  track.style.setProperty('--dock-extra', trackExtra > 0.2 ? `${trackExtra.toFixed(1)}px` : '0px');
  shortcutsTrack.style.setProperty('--dock-extra', scExtra > 0.2 ? `${scExtra.toFixed(1)}px` : '0px');

  if (dockHoveredTile && tip.classList.contains('show')) positionTip(dockHoveredTile);
  if (anyMoving) {
    dockRaf = requestAnimationFrame(tickDockMag);
  } else {
    dockRaf = 0;
    dockLastT = 0;
    if (!anyActive) dockRest = null;
  }
}

function startDockMag() {
  if (!dockRaf) dockRaf = requestAnimationFrame(tickDockMag);
}

function resetDockMag(immediate = false) {
  dockTargetX = null;
  if (immediate) {
    if (dockRaf) { cancelAnimationFrame(dockRaf); dockRaf = 0; }
    dockLastT = 0;
    dockScales = new WeakMap();
    dockHops = new WeakMap();
    dockRest = null;
    for (const t of barRow.querySelectorAll('.tile')) { t.style.removeProperty('--dock-s'); t.style.removeProperty('--dock-hop'); }
    track.style.setProperty('--dock-extra', '0px');
    shortcutsTrack.style.setProperty('--dock-extra', '0px');
    return;
  }
  startDockMag();
}

barRow.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch' || !dockMagnifyActive()) return;
  dockTargetX = e.clientX;
  startDockMag();
});
barRow.addEventListener('pointerleave', () => {
  dockTargetX = null;
  startDockMag();
});
barRow.addEventListener('click', (e) => {
  const t = e.target.closest('.tile');
  if (!t || reducedMotion()) return;
  t.classList.remove('dock-bounce');
  void t.offsetWidth;
  t.classList.add('dock-bounce');
  clearTimeout(t._bounceT);
  t._bounceT = setTimeout(() => t.classList.remove('dock-bounce'), 560);
});

/* ---------- name tooltip ---------- */

function positionTip(tile) {
  const r = tile.getBoundingClientRect();
  const wrap = tip.parentElement.getBoundingClientRect();
  const bar = dock.getBoundingClientRect();
  const anchorTop = Math.min(bar.top, r.top);
  tip.style.left = (r.left + r.width / 2 - wrap.left) + 'px';
  tip.style.bottom = (wrap.bottom - anchorTop + 10) + 'px';
}
function showTip(tile) {
  const app = findApp(tile.dataset.id);
  const label = app ? app.name : tile.getAttribute('aria-label');
  if (!label) return;
  dockHoveredTile = tile;
  tip.textContent = label;
  positionTip(tile);
  tip.classList.add('show');
}
const hideTip = () => { dockHoveredTile = null; tip.classList.remove('show'); };
const barTile = (el) => { const t = el.closest?.('.tile'); return t && !t.closest('.drawer') && !dock.classList.contains('open') ? t : null; };
dock.addEventListener('pointerover', (e) => { const t = barTile(e.target); if (t) showTip(t); else if (e.target.closest('.drawer')) hideTip(); });
dock.addEventListener('pointerout', (e) => { if (!e.relatedTarget || !dock.contains(e.relatedTarget.closest?.('.tile'))) hideTip(); });
dock.addEventListener('focusin', (e) => {
  const t = e.target.closest('.tile');
  if (!t) return;
  if (barTile(t)) showTip(t); else hideTip();
  t.scrollIntoView({ block: 'nearest', inline: 'nearest' });
});
dock.addEventListener('focusout', hideTip);

document.addEventListener('pointerdown', (e) => {
  if (!dock.classList.contains('open')) return;
  if (dock.contains(e.target) || $('#menu').contains(e.target) || document.querySelector('dialog[open]')) return;
  setDrawer(false);
});

/* ---------- keyboard: TV-style left/right ---------- */

function allTiles() { return [...dock.querySelectorAll('.tile')].filter((t) => !t.closest('[inert]')); }
const hasBlockingOverlay = () => !!(document.querySelector('dialog[open], .notes-overlay:not([hidden])') || !$('#menu').hidden || !$('#engineOverlay').hidden || !shortcutPop.hidden);
document.addEventListener('keydown', (e) => {
  if (!shortcutPop.hidden && e.key === 'Escape') { closeShortcutPop(); quickShortcutBtn.focus(); return; }
  if (hasBlockingOverlay()) return;
  if (e.target.matches('input, textarea')) return;
  const open = dock.classList.contains('open');
  if (e.key === 'Escape' && open) { setDrawer(false); $('#drawerBtn')?.focus(); return; }
  if (e.key === 'ArrowUp' && state.settings.barStyle === 'drawer' && !open && dock.contains(document.activeElement)) {
    e.preventDefault(); setDrawer(true, { focus: true }); return;
  }
  const tiles = allTiles();
  const i = tiles.indexOf(document.activeElement);
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    e.preventDefault();
    const step = e.key === 'ArrowRight' ? 1 : -1;
    const next = i < 0 ? (step > 0 ? 0 : tiles.length - 1) : Math.min(tiles.length - 1, Math.max(0, i + step));
    tiles[next]?.focus();
  } else if (e.key === 'Delete' && i >= 0 && tiles[i].dataset.id) {
    openEditor(findApp(tiles[i].dataset.id));
  }
});

/* ---------- drag to reorder + drop URL shortcuts directly onto the dock ---------- */

let dragId = null;
const clearDropMarks = () => dock.querySelectorAll('.drop-before,.drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after'));
function extractDropUrl(dt) {
  if (!dt) return '';
  const uriList = dt.getData('text/uri-list');
  const lines = uriList ? uriList.split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith('#')) : [];
  const raw = lines[0] || dt.getData('text/plain')?.trim() || '';
  if (!raw || /\s/.test(raw)) return '';
  try { return normalizeUrl(raw); } catch { return ''; }
}
const hasExternalUrl = (dt) => !dragId && dt?.types && ([...dt.types].includes('text/uri-list') || [...dt.types].includes('text/plain'));

dock.addEventListener('dragstart', (e) => {
  const t = e.target.closest('.tile[data-id]');
  if (!t) return;
  dragId = t.dataset.id;
  resetDockMag(true);
  t.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/uri-list', t.href);
  e.dataTransfer.setData('application/x-app-id', dragId); // lets an app folder widget take it
  hideTip();
});
dock.addEventListener('dragover', (e) => {
  if (dragId) {
    const t = e.target.closest('.tile[data-id]');
    e.preventDefault();
    clearDropMarks();
    dock.classList.remove('shortcuts-drop');
    if (t && t.dataset.id !== dragId) {
      const r = t.getBoundingClientRect();
      t.classList.add(e.clientX < r.left + r.width / 2 ? 'drop-before' : 'drop-after');
    } else if (shortcutsWrap.contains(e.target)) {
      dock.classList.add('shortcuts-drop');
    }
    // auto-scroll the bars near their edges
    for (const box of [track, shortcutsTrack]) {
      if (!box.contains(e.target)) continue;
      const tr = box.getBoundingClientRect();
      if (e.clientX < tr.left + 40) box.scrollLeft -= 12;
      else if (e.clientX > tr.right - 40) box.scrollLeft += 12;
    }
    return;
  }
  if (hasExternalUrl(e.dataTransfer)) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    dock.classList.add('shortcuts-drop');
  }
});
dock.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget || !dock.contains(e.relatedTarget)) {
    dock.classList.remove('shortcuts-drop');
    clearDropMarks();
  }
});
dock.addEventListener('drop', async (e) => {
  dock.classList.remove('shortcuts-drop');
  if (dragId) {
    e.preventDefault();
    const t = dock.querySelector('.drop-before,.drop-after');
    const moved = findApp(dragId);
    dragId = null; // redrawing removes the dragged tile, so its dragend never reaches the dock
    if (!moved) return;
    const srcList = listForItem(moved);
    if (t) {
      const targetItem = findApp(t.dataset.id);
      const dstList = targetItem ? listForItem(targetItem) : srcList;
      const from = srcList.indexOf(moved);
      srcList.splice(from, 1);
      let to = dstList.indexOf(targetItem);
      if (t.classList.contains('drop-after')) to++;
      dstList.splice(Math.max(0, to), 0, moved);
      save();
      renderDock();
    } else if (shortcutsWrap.contains(e.target) && srcList !== shortcutsList()) {
      srcList.splice(srcList.indexOf(moved), 1);
      shortcutsList().push(moved);
      save();
      renderDock();
    }
    return;
  }
  const url = extractDropUrl(e.dataTransfer);
  if (!url) return;
  e.preventDefault();
  const sc = { id: uid(), name: prettyName(url).slice(0, 28), url, icon: null };
  const targetTile = e.target.closest('#shortcutsTrack .tile[data-id]');
  const list = shortcutsList();
  if (targetTile) {
    const idx = list.findIndex((x) => x.id === targetTile.dataset.id);
    const r = targetTile.getBoundingClientRect();
    list.splice(idx + (e.clientX < r.left + r.width / 2 ? 0 : 1), 0, sc);
  } else {
    list.push(sc);
  }
  save();
  await renderDock();
  shortcutsTrack.querySelector(`[data-id="${sc.id}"]`)?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
  const page = await scanPage(url).catch(() => null);
  if (page?.name) { sc.name = page.name.slice(0, 28); save(); refreshTile(sc); }
});
dock.addEventListener('dragend', () => {
  dragId = null;
  dock.classList.remove('shortcuts-drop');
  dock.querySelectorAll('.dragging').forEach((x) => x.classList.remove('dragging'));
  clearDropMarks();
});

/* ---------- inline quick-add shortcut popover ---------- */

const shortcutPop = $('#shortcutPop');
const scUrl = $('#scUrl'), scName = $('#scName'), scPopSave = $('#scPopSave');
const scPopIcon = $('#scPopIcon'), scPopHint = $('#scPopHint'), scPopErr = $('#scPopErr');
const scDraft = { seq: 0, url: '', icon: null, busy: false, nameTouched: false };

function drawShortcutPop(err = '') {
  const spin = scPopIcon.querySelector('.spinner');
  scPopIcon.querySelectorAll('img').forEach((x) => x.remove());
  if (scDraft.icon) {
    const img = document.createElement('img');
    img.alt = '';
    img.referrerPolicy = 'strict-origin-when-cross-origin';
    img.src = popSrc(scDraft.icon);
    scPopIcon.prepend(img);
  }
  spin.hidden = !scDraft.busy;
  scPopHint.textContent = scDraft.busy ? 'Finding icon…' : scDraft.icon ? `Icon: ${SOURCE_LABEL[scDraft.icon.source] || scDraft.icon.source}` : 'Paste a link or drag one onto the dock';
  scPopErr.textContent = err;
  scPopErr.hidden = !err;
  scPopSave.disabled = !scUrl.value.trim();
}
function resetShortcutPop() {
  scDraft.seq++;
  Object.assign(scDraft, { url: '', icon: null, busy: false, nameTouched: false });
  scUrl.value = scName.value = '';
  drawShortcutPop();
}
function positionShortcutPop() {
  const dr = dock.getBoundingClientRect();
  const br = quickShortcutBtn.getBoundingClientRect();
  const pw = shortcutPop.offsetWidth || 312;
  const rightOffset = Math.max(0, Math.min(dr.right - br.right, dr.width - pw));
  shortcutPop.style.right = rightOffset + 'px';
}
function openShortcutPop() {
  setDrawer(false);
  closeMenu();
  resetDockMag(true);
  resetShortcutPop();
  shortcutPop.hidden = false;
  quickShortcutBtn.setAttribute('aria-expanded', 'true');
  positionShortcutPop();
  hideTip();
  scUrl.focus();
}
function closeShortcutPop() {
  if (shortcutPop.hidden) return;
  shortcutPop.hidden = true;
  quickShortcutBtn.setAttribute('aria-expanded', 'false');
  resetShortcutPop();
}
async function shortcutLookup() {
  let url;
  try { url = normalizeUrl(scUrl.value); } catch (e) { if (scUrl.value.trim()) drawShortcutPop(e.message); return; }
  if (url === scDraft.url && (scDraft.icon || scDraft.busy)) return;
  const seq = ++scDraft.seq;
  scDraft.url = url;
  scDraft.busy = true;
  scDraft.icon = null;
  drawShortcutPop();
  const res = await lookupSiteDraft(url, {
    nameTouched: scDraft.nameTouched,
    onName: (n) => { if (seq === scDraft.seq) scName.value = n; },
  });
  if (seq !== scDraft.seq) return;
  scDraft.icon = res.icon;
  scDraft.busy = false;
  drawShortcutPop();
}
let scLookupTimer;
scUrl.addEventListener('input', () => {
  drawShortcutPop();
  clearTimeout(scLookupTimer);
  scLookupTimer = setTimeout(shortcutLookup, 550);
});
scUrl.addEventListener('paste', () => { clearTimeout(scLookupTimer); setTimeout(shortcutLookup, 0); });
scUrl.addEventListener('blur', () => { clearTimeout(scLookupTimer); shortcutLookup(); });
scName.addEventListener('input', () => { scDraft.nameTouched = true; });

quickShortcutBtn.addEventListener('click', () => (shortcutPop.hidden ? openShortcutPop() : closeShortcutPop()));
$('#scPopClose').addEventListener('click', closeShortcutPop);
$('#scPopCancel').addEventListener('click', closeShortcutPop);
document.addEventListener('pointerdown', (e) => {
  if (!shortcutPop.hidden && !shortcutPop.contains(e.target) && !quickShortcutBtn.contains(e.target)) closeShortcutPop();
});
shortcutPop.addEventListener('submit', async (e) => {
  e.preventDefault();
  let url;
  try { url = normalizeUrl(scUrl.value); } catch (err) { drawShortcutPop(err.message); return; }
  const customName = scName.value.trim();
  const sc = { id: uid(), name: (customName || prettyName(url)).slice(0, 28), url, icon: null };
  if (scDraft.icon && scDraft.url === url) await applyIcon(sc, scDraft.icon);
  shortcutsList().push(sc);
  save();
  closeShortcutPop();
  await renderDock();
  shortcutsTrack.querySelector(`[data-id="${sc.id}"]`)?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
  if (!customName) {
    const page = await scanPage(url).catch(() => null);
    if (page?.name) { sc.name = page.name.slice(0, 28); save(); refreshTile(sc); }
  }
});

/* ============================ context menu ============================ */

const menu = $('#menu');
let menuApp = null;
const MENU_HTML = menu.innerHTML;
dock.addEventListener('contextmenu', (e) => {
  const t = e.target.closest('.tile[data-id]');
  if (!t) return;
  e.preventDefault();
  closeShortcutPop();
  menu.innerHTML = MENU_HTML;
  menuApp = findApp(t.dataset.id);
  const list = listForItem(menuApp);
  const idx = list.indexOf(menuApp);
  menu.querySelector('[data-act="left"]').disabled = idx === 0;
  menu.querySelector('[data-act="right"]').disabled = idx === list.length - 1;
  menu.querySelector('[data-act="refetch"]').disabled = !!menuApp.builtin;
  menu.querySelector('[data-act="toggle-kind"]').textContent = isShortcut(menuApp) ? 'Move to Apps' : 'Move to Shortcuts';
  menu.hidden = false;
  const { innerWidth: W, innerHeight: H } = window;
  const mw = menu.offsetWidth, mh = menu.offsetHeight;
  menu.style.left = Math.min(e.clientX, W - mw - 8) + 'px';
  menu.style.top = Math.max(8, Math.min(e.clientY - mh, H - mh - 8)) + 'px';
  menu.querySelector('button:not(:disabled)').focus();
  hideTip();
});
const closeMenu = () => { menu.hidden = true; };
document.addEventListener('pointerdown', (e) => { if (!menu.hidden && !menu.contains(e.target)) closeMenu(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) closeMenu(); });
window.addEventListener('blur', closeMenu);
menu.addEventListener('click', async (e) => {
  const btn = e.target.closest('button');
  const act = btn?.dataset.act;
  if (!act || !menuApp) return;
  closeMenu();
  const inShortcuts = isShortcut(menuApp);
  const list = listForItem(menuApp);
  const i = list.indexOf(menuApp);
  switch (act) {
    case 'open-new': window.open(menuApp.url, '_blank', 'noopener'); break;
    case 'edit': openEditor(menuApp); break;
    case 'refetch':
      if (menuApp.icon?.source === 'custom') menuApp.icon = null;
      delete menuApp.bfMissAt;
      queueIcon(menuApp);
      break;
    case 'left': case 'right': {
      const j = i + (act === 'left' ? -1 : 1);
      if (j < 0 || j >= list.length) break;
      [list[i], list[j]] = [list[j], list[i]];
      save(); await renderDock();
      dock.querySelector(`.tile[data-id="${menuApp.id}"]`)?.focus();
      break;
    }
    case 'toggle-kind': {
      list.splice(i, 1);
      const dst = inShortcuts ? profile().apps : shortcutsList();
      dst.push(menuApp);
      save(); renderDock();
      break;
    }
    case 'remove': removeApp(menuApp); break;
  }
});

async function removeApp(app) {
  const p = profile();
  p.apps = (p.apps || []).filter((a) => a !== app);
  p.shortcuts = (p.shortcuts || []).filter((a) => a !== app);
  iconCache.delete(app.id);
  await store.remove('icon:' + app.id);
  save();
  renderDock();
}

/* ============================ add / edit dialog ============================ */

const dlg = $('#appDialog');
const f = {
  title: $('#appTitle'), url: $('#appUrl'), name: $('#appName'),
  prevIcon: $('#previewIcon'), prevName: $('#previewName'), prevSrc: $('#previewSrc'),
  err: $('#appError'), save: $('#appSave'), remove: $('#appRemove'),
  iconUrl: $('#iconUrl'), iconFile: $('#iconFile'), opts: $('.icon-opts'),
};
let draft = null;   // { app (existing or null), url, name, nameTouched, icon:{kind,url|dataUrl,source} }
let lookupSeq = 0;

function setPreview() {
  const img = draft.icon
    ? (draft.icon.kind === 'remote' ? draft.icon.url : draft.icon.dataUrl)
    : null;
  const spin = f.prevIcon.querySelector('.spinner');
  f.prevIcon.querySelectorAll('img').forEach((x) => x.remove());
  if (img) {
    const el = document.createElement('img');
    el.referrerPolicy = 'strict-origin-when-cross-origin';
    el.src = img;
    el.alt = '';
    f.prevIcon.prepend(el);
  }
  spin.hidden = !draft.busy;
  f.prevName.textContent = draft.name || (draft.url ? prettyName(draft.url) : 'New app');
  f.prevSrc.textContent = draft.busy ? 'Finding the best icon…'
    : draft.icon ? `Icon: ${SOURCE_LABEL[draft.icon.source] || draft.icon.source}`
      : 'Paste a link to find its icon';
  f.save.disabled = !!draft.busy || !f.url.value.trim();
}

function showError(msg) {
  f.err.textContent = msg || '';
  f.err.hidden = !msg;
}

function openEditor(app = null) {
  closeShortcutPop();
  resetDockMag(true);
  draft = {
    app,
    url: app?.url || '',
    name: app?.name || '',
    nameTouched: !!app,
    icon: app ? (app.icon?.kind === 'remote' ? { ...app.icon } : app.icon ? { ...app.icon, dataUrl: app.builtin ? NOTES_ICON : iconCache.get(app.id) } : null) : null,
    busy: false,
  };
  f.title.textContent = app ? (isShortcut(app) ? 'Edit shortcut' : 'Edit app') : 'Add an app';
  f.save.textContent = app ? 'Save' : 'Add';
  f.remove.hidden = !app;
  f.url.value = draft.url;
  f.url.disabled = f.opts.hidden = !!app?.builtin; // Notes: only its name can change
  f.name.value = draft.name;
  f.iconUrl.value = '';
  f.opts.open = false;
  showError('');
  setPreview();
  dlg.showModal();
  (app ? f.name : f.url).focus();
}

async function lookupSiteDraft(url, { nameTouched, onName, fetchIcon = true }) {
  const guess = prettyName(url);
  if (!nameTouched) onName(guess);
  const page = await scanPage(url);
  const name = !nameTouched && page.name ? page.name.slice(0, 28) : '';
  if (name) onName(name);
  const icon = fetchIcon ? await resolveIcon(url, { brandfetchId: state.settings.brandfetchId, page, name: name || guess }) : null;
  return { name: name || guess, icon };
}

async function lookup() {
  if (draft.app?.builtin) return;
  let url;
  try { url = normalizeUrl(f.url.value); } catch (e) { if (f.url.value.trim()) showError(e.message); return; }
  showError('');
  if (url === draft.url && draft.icon) return;
  draft.url = url;
  const seq = ++lookupSeq;
  draft.busy = true;
  draft.icon = null;
  setPreview();
  const res = await lookupSiteDraft(url, {
    nameTouched: draft.nameTouched,
    onName: (n) => { if (seq === lookupSeq) { draft.name = n; f.name.value = n; setPreview(); } },
  });
  if (seq !== lookupSeq) return;
  draft.icon = res.icon;
  draft.busy = false;
  setPreview();
}

let urlTimer;
f.url.addEventListener('input', () => {
  f.save.disabled = !!draft.busy || !f.url.value.trim();
  clearTimeout(urlTimer);
  urlTimer = setTimeout(lookup, 650);
});
f.url.addEventListener('blur', () => { clearTimeout(urlTimer); lookup(); });
f.url.addEventListener('paste', () => { clearTimeout(urlTimer); setTimeout(lookup, 0); });
f.name.addEventListener('input', () => { draft.nameTouched = true; draft.name = f.name.value.trim(); setPreview(); });

async function withBusy(fn) {
  draft.busy = true; setPreview(); showError('');
  const seq = ++lookupSeq;
  try {
    const res = await fn();
    if (seq === lookupSeq) draft.icon = res;
  } catch (e) {
    showError(e.message || 'That image could not be loaded');
  } finally {
    if (seq === lookupSeq) { draft.busy = false; setPreview(); }
  }
}
$('#iconUrlBtn').addEventListener('click', () => withBusy(() => iconFromImageUrl(f.iconUrl.value)));
f.iconUrl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#iconUrlBtn').click(); } });
f.iconFile.addEventListener('change', () => { const file = f.iconFile.files[0]; f.iconFile.value = ''; withBusy(() => iconFromFile(file)); });
$('#iconAutoBtn').addEventListener('click', () => {
  let url;
  try { url = normalizeUrl(f.url.value); } catch (e) { showError(e.message); return; }
  draft.url = url;
  withBusy(() => resolveIcon(url, { brandfetchId: state.settings.brandfetchId, name: draft.name }));
});

$('#appCancel').addEventListener('click', () => { lookupSeq++; dlg.close(); });
f.remove.addEventListener('click', () => { if (draft.app) removeApp(draft.app); dlg.close(); });

$('#appForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  let url;
  try { url = draft.app?.builtin ? draft.app.url : normalizeUrl(f.url.value); } catch (err) { showError(err.message); return; }
  if (draft.busy) return;
  const name = (f.name.value.trim() || draft.name || prettyName(url)).slice(0, 28);
  const app = draft.app ? liveApp(draft.app) : { id: uid() };
  app.name = name;
  app.url = url;
  if (app.builtin) {
    // keeps its own icon
  } else if (draft.icon && (draft.icon.kind === 'remote' || draft.icon.dataUrl)) {
    await applyIcon(app, draft.icon);
  } else {
    app.icon = null; // found in the background after saving
  }
  if (!draft.app) profile().apps.push(app);
  save();
  dlg.close();
  await renderDock();
  const tile = dock.querySelector(`[data-id="${app.id}"]`);
  tile?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
});
/* ============================ + menu (apps / widgets) ============================ */

// Popular picks. Chill leans to watching and social, Work to tools.
const POPULAR = {
  chill: [
    ['YouTube', 'https://www.youtube.com/'], ['Netflix', 'https://www.netflix.com/'], ['Prime Video', 'https://www.primevideo.com/'],
    ['Spotify', 'https://open.spotify.com/'], ['Instagram', 'https://www.instagram.com/'], ['WhatsApp', 'https://web.whatsapp.com/'],
    ['YouTube Music', 'https://music.youtube.com/'], ['X', 'https://x.com/'], ['Reddit', 'https://www.reddit.com/'],
    ['Twitch', 'https://www.twitch.tv/'], ['Disney+', 'https://www.disneyplus.com/'], ['JioHotstar', 'https://www.hotstar.com/'],
    ['Crunchyroll', 'https://www.crunchyroll.com/'], ['Apple TV', 'https://tv.apple.com/'], ['Pinterest', 'https://www.pinterest.com/'],
  ],
  work: [
    ['Gmail', 'https://mail.google.com/'], ['Calendar', 'https://calendar.google.com/'], ['Drive', 'https://drive.google.com/'],
    ['Docs', 'https://docs.google.com/'], ['Sheets', 'https://sheets.google.com/'], ['Notion', 'https://www.notion.so/'],
    ['Slack', 'https://app.slack.com/'], ['GitHub', 'https://github.com/'], ['Figma', 'https://www.figma.com/'],
    ['Claude', 'https://claude.ai/'], ['ChatGPT', 'https://chatgpt.com/'], ['LinkedIn', 'https://www.linkedin.com/'],
    ['Outlook', 'https://outlook.office.com/'], ['Teams', 'https://teams.microsoft.com/'], ['Zoom', 'https://app.zoom.us/'],
    ['Canva', 'https://www.canva.com/'], ['Trello', 'https://trello.com/'],
    ['Google Meet', 'https://meet.google.com/'], ['Gemini', 'https://gemini.google.com/'], ['Perplexity', 'https://www.perplexity.ai/'],
    ['Jira', 'https://www.atlassian.com/software/jira'], ['Asana', 'https://app.asana.com/'], ['Linear', 'https://linear.app/'],
    ['Miro', 'https://miro.com/'], ['Dropbox', 'https://www.dropbox.com/'], ['Airtable', 'https://airtable.com/'],
    ['ClickUp', 'https://app.clickup.com/'], ['Google Keep', 'https://keep.google.com/'], ['Microsoft 365', 'https://www.office.com/'],
    ['Stack Overflow', 'https://stackoverflow.com/'], ['Discord', 'https://discord.com/app'], ['Todoist', 'https://app.todoist.com/'],
  ],
};
const addSheet = $('#addSheet');
let popSet = 'chill';
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

function openAddSheet(tab = 'apps') {
  setDrawer(false);
  closeShortcutPop();
  closeSettings();
  popSet = 'chill';
  showAddTab(tab);
  renderPopular();
  renderWidgetCards();
  addSheet.showModal();
}
function showAddTab(tab) {
  addSheet.querySelectorAll('#addTabs button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.tab === tab)));
  addSheet.querySelectorAll('.as-pane').forEach((p) => {
    const was = p.hidden;
    p.hidden = p.dataset.pane !== tab;
    if (was && !p.hidden && !reducedMotion()) p.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.2,.8,.2,1)' });
  });
}
addSheet.querySelectorAll('#addTabs button').forEach((b) => b.addEventListener('click', () => showAddTab(b.dataset.tab)));
$('#addClose').addEventListener('click', () => addSheet.close());
addSheet.addEventListener('click', (e) => { if (e.target === addSheet) addSheet.close(); }); // click on the backdrop
addSheet.addEventListener('close', () => { quick.seq++; resetQuick(); });

/* ---------- popular-pick icons: found like bar icons, cached briefly ---------- */
// Kept for two weeks then dropped; an icon moves to the app itself once it's added.
const POP_KEY = 'popicons';
const POP_TTL = 1000 * 60 * 60 * 24 * 14;
let popIcons = null;
let popSaveTimer;
const popQueue = [];
let popRunning = 0;
async function loadPopIcons() {
  if (popIcons) return popIcons;
  const all = (await store.get(POP_KEY))[POP_KEY] || {};
  popIcons = {};
  for (const [host, v] of Object.entries(all)) if (Date.now() - v.at < POP_TTL) popIcons[host] = v;
  if (Object.keys(popIcons).length !== Object.keys(all).length) savePopIcons();
  return popIcons;
}
function savePopIcons() {
  clearTimeout(popSaveTimer);
  popSaveTimer = setTimeout(() => store.set({ [POP_KEY]: popIcons }), 400);
}
const popSrc = (icon) => (icon.kind === 'remote' ? icon.url : icon.dataUrl);
// A saved pick is reusable once it has a plain icon (nothing drawn behind it).
const popFresh = (v) => v && Date.now() - v.at < POP_TTL && (v.icon?.kind === 'remote' || !!v.bare);
const popPending = new Set();
function queuePopIcon(name, url, host) {
  if (popPending.has(host)) return;
  popPending.add(host);
  popQueue.push([name, url, host]);
  pumpPop();
}
function pumpPop() {
  while (popRunning < 3 && popQueue.length) {
    const [name, url, host] = popQueue.shift();
    if (popFresh(popIcons[host])) { popPending.delete(host); continue; }
    popRunning++;
    resolveIcon(url, { brandfetchId: state.settings.brandfetchId, name, withBare: true })
      .then((res) => {
        if (res.source === 'letter') return;
        const { bare, ...icon } = res;
        popIcons[host] = { at: Date.now(), icon, bare: bare || '' };
        savePopIcons();
        const img = $('#popGrid').querySelector(`[data-host="${host}"] img`);
        if (img) { img.src = bare || popSrc(icon); img.parentElement.classList.add('full'); }
      })
      .catch(() => {})
      .finally(() => { popRunning--; popPending.delete(host); pumpPop(); });
  }
}

/* ---------- add a link, right in the sheet ---------- */
const quick = { seq: 0, url: '', icon: null, custom: false, busy: false, nameTouched: false };
const qUrl = $('#asUrl'), qName = $('#asName'), qBtn = $('#asAddBtn'), qIcon = $('#asAddIcon'), qNote = $('#asAddNote');
const ICON_SVG = qIcon.innerHTML;
function drawQuick(note) {
  qIcon.innerHTML = quick.busy && !quick.custom ? '<span class="spinner"></span>' : quick.icon ? '' : ICON_SVG;
  if (quick.icon && !(quick.busy && !quick.custom)) {
    const img = document.createElement('img');
    img.alt = '';
    img.referrerPolicy = 'strict-origin-when-cross-origin';
    img.src = popSrc(quick.icon);
    qIcon.append(img);
  }
  qIcon.classList.toggle('full', !!quick.icon);
  qBtn.disabled = quick.busy || !qUrl.value.trim();
  const text = note || (quick.busy && !quick.custom ? 'Finding an icon…' : '');
  qNote.textContent = text;
  qNote.classList.toggle('error', !!note);
}
function resetQuick() {
  Object.assign(quick, { url: '', icon: null, custom: false, busy: false, nameTouched: false });
  qUrl.value = qName.value = '';
  $('#asIconUrl').value = '';
  closeIconMenu();
  drawQuick();
}
async function withQuick(fn) {
  const seq = ++quick.seq;
  quick.busy = true;
  drawQuick();
  let err = '';
  try {
    const icon = await fn();
    if (seq === quick.seq) { quick.icon = icon; quick.custom = true; }
  } catch (e) {
    err = e.message || 'That image could not be loaded';
  } finally {
    if (seq === quick.seq) { quick.busy = false; drawQuick(err); }
  }
}
async function quickLookup() {
  let url;
  try { url = normalizeUrl(qUrl.value); } catch (e) { if (qUrl.value.trim()) drawQuick(e.message); return; }
  if (url === quick.url && (quick.icon || quick.busy)) return;
  const seq = ++quick.seq;
  quick.url = url;
  quick.busy = !quick.custom;
  if (!quick.custom) quick.icon = null;
  drawQuick();
  const res = await lookupSiteDraft(url, {
    nameTouched: quick.nameTouched,
    onName: (n) => { if (seq === quick.seq) qName.value = n; },
    fetchIcon: !quick.custom,
  });
  if (seq !== quick.seq) return;
  if (!quick.custom && res.icon) quick.icon = res.icon;
  quick.busy = false;
  drawQuick();
}
let quickTimer;
qUrl.addEventListener('input', () => {
  qBtn.disabled = quick.busy || !qUrl.value.trim();
  clearTimeout(quickTimer);
  quickTimer = setTimeout(quickLookup, 650);
});
qUrl.addEventListener('paste', () => { clearTimeout(quickTimer); setTimeout(quickLookup, 0); });
qUrl.addEventListener('blur', () => { clearTimeout(quickTimer); quickLookup(); });
qName.addEventListener('input', () => { quick.nameTouched = true; });
const iconMenu = $('#asIconMenu');
function closeIconMenu() {
  iconMenu.hidden = true;
  $('#asIconUrlRow').hidden = true;
  qIcon.setAttribute('aria-expanded', 'false');
}
function openIconMenu() {
  iconMenu.hidden = false;
  qIcon.setAttribute('aria-expanded', 'true');
  // The sheet clips anything past its edge, and the button sits at the bottom, so the menu opens upward.
  const d = addSheet.getBoundingClientRect();
  const b = qIcon.getBoundingClientRect();
  const mw = iconMenu.offsetWidth, mh = iconMenu.offsetHeight;
  iconMenu.style.left = Math.max(8, Math.min(b.left - d.left, d.width - mw - 8)) + 'px';
  const above = b.top - d.top - 6 - mh;
  iconMenu.style.top = (above >= 8 ? above : b.bottom - d.top + 6) + 'px';
}
qIcon.addEventListener('click', () => (iconMenu.hidden ? openIconMenu() : closeIconMenu()));
document.addEventListener('pointerdown', (e) => {
  if (!iconMenu.hidden && !iconMenu.contains(e.target) && !qIcon.contains(e.target)) closeIconMenu();
});
addSheet.addEventListener('cancel', (e) => { if (!iconMenu.hidden) { e.preventDefault(); closeIconMenu(); } });
$('#asIconFileBtn').addEventListener('click', () => { closeIconMenu(); $('#asIconFile').click(); });
$('#asIconFile').addEventListener('change', () => {
  const file = $('#asIconFile').files[0];
  $('#asIconFile').value = '';
  if (file) withQuick(() => iconFromFile(file));
});
$('#asIconLink').addEventListener('click', () => {
  $('#asIconUrlRow').hidden = false;
  openIconMenu();
  $('#asIconUrl').focus();
});
$('#asIconUrlBtn').addEventListener('click', () => {
  closeIconMenu();
  withQuick(() => iconFromImageUrl($('#asIconUrl').value));
});
$('#asIconUrl').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#asIconUrlBtn').click(); } });
$('#asAdd').addEventListener('submit', async (e) => {
  e.preventDefault();
  let url;
  try { url = normalizeUrl(qUrl.value); } catch (err) { drawQuick(err.message); return; }
  if (quick.busy) return;
  const app = { id: uid(), name: (qName.value.trim() || prettyName(url)).slice(0, 28), url, icon: null };
  if (quick.icon && (quick.custom || quick.url === url)) await applyIcon(app, quick.icon);
  profile().apps.push(app);
  save();
  resetQuick();
  drawQuick(`${app.name} added`);
  qNote.classList.remove('error');
  renderPopular();
  await renderDock();
});

async function renderPopular({ fan = false } = {}) {
  const sets = $('#popSets');
  sets.innerHTML = '';
  for (const [id, label] of [['chill', 'Everyday'], ['work', 'Work']]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.setAttribute('aria-checked', String(popSet === id));
    b.addEventListener('click', () => { if (popSet === id) return; popSet = id; renderPopular({ fan: true }); });
    sets.append(b);
  }
  $('#popTitle').textContent = 'Popular apps';
  const have = new Map(profile().apps.map((a) => [hostOf(a.url), a]));
  const cache = await loadPopIcons();
  const grid = $('#popGrid');
  grid.innerHTML = '';
  grid.append(notesPopItem());
  for (const [name, url] of POPULAR[popSet]) {
    const host = hostOf(url);
    const mine = have.get(host);
    const saved = cache[host];
    const hit = saved?.bare ? { kind: 'data', dataUrl: saved.bare }
      : mine?.icon ? { kind: 'remote', url: iconSrc(mine) } : saved?.icon;
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.host = host;
    b.className = 'pop-item' + (have.has(host) ? ' added' : '');
    b.title = have.has(host) ? `Remove ${name} from your bar` : `Add ${name}`;
    b.setAttribute('aria-pressed', String(have.has(host)));
    b.innerHTML = `<span class="pop-icon${hit ? ' full' : ''}"><img alt=""></span><span class="pop-name"></span><span class="pop-tick" aria-hidden="true"><svg viewBox="0 0 24 24" width="12" height="12"><path fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>`;
    b.querySelector('.pop-name').textContent = name;
    const img = b.querySelector('img');
    img.referrerPolicy = 'strict-origin-when-cross-origin';
    img.src = hit ? popSrc(hit) : `https://www.google.com/s2/favicons?domain=${host}&sz=64`;
    img.onerror = () => { img.onerror = null; img.parentElement.classList.add('full'); img.src = letterTile(name); };
    if (!popFresh(saved)) queuePopIcon(name, url, host);
    b.addEventListener('click', async () => {
      if (b.classList.contains('added')) {
        // Ticked: untick to take it off the bar.
        const p = profile();
        p.apps = p.apps.filter((a) => hostOf(a.url) !== host);
        popAnim(b, false);
        b.classList.remove('added');
        b.title = `Add ${name}`;
        b.setAttribute('aria-pressed', 'false');
        save();
        await renderDock();
        return;
      }
      const app = { id: uid(), name, url, icon: null };
      const cached = popIcons[host]?.icon;
      if (cached) await applyIcon(app, cached);
      profile().apps.push(app);
      popAnim(b, true);
      b.classList.add('added');
      b.title = `Remove ${name} from your bar`;
      b.setAttribute('aria-pressed', 'true');
      save();
      await renderDock();          // without a cached icon it's looked up in the background
    });
    grid.append(b);
  }
  // Switching between Chill and Work picks: the new ones fan in.
  if (fan && !reducedMotion()) [...grid.children].forEach((el, i) => el.animate(
    [{ opacity: 0, transform: 'translateY(10px) scale(.94)' }, { opacity: 1, transform: 'none' }],
    { duration: 380, delay: Math.min(i, 18) * 18, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' }));
}

// Adding pops the icon up; removing gives it a little squash.
function popAnim(b, added) {
  if (reducedMotion()) return;
  const icon = b.querySelector('.pop-icon');
  icon.animate(added
    ? [{ transform: 'scale(1)' }, { transform: 'scale(.82)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }]
    : [{ transform: 'scale(1)' }, { transform: 'scale(.86)' }, { transform: 'scale(1)' }],
  { duration: added ? 420 : 300, easing: 'cubic-bezier(.3,1.4,.5,1)' });
}

// "Notes" in the add sheet: ticked when it's on the bar; tap to add it back or take it off.
function notesPopItem() {
  const b = document.createElement('button');
  b.type = 'button';
  const sync = () => {
    const on = profile().apps.some((a) => a.builtin === 'notes');
    b.className = 'pop-item builtin' + (on ? ' added' : '');
    b.title = on ? 'Remove Notes from your bar' : 'Add Notes';
    b.setAttribute('aria-pressed', String(on));
  };
  b.innerHTML = `<span class="pop-icon full"><img alt="" src="${NOTES_ICON}"></span><span class="pop-name">Notes</span><span class="pop-tick" aria-hidden="true"><svg viewBox="0 0 24 24" width="12" height="12"><path fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>`;
  b.addEventListener('click', async () => {
    const apps = profile().apps;
    const i = apps.findIndex((a) => a.builtin === 'notes');
    if (i >= 0) apps.splice(i, 1); else apps.push(makeNotesApp());
    popAnim(b, i < 0);
    sync();
    save();
    await renderDock();
  });
  sync();
  return b;
}

function renderWidgetCards() {
  const box = $('#widgetCards');
  box.innerHTML = '';
  for (const [type, t] of Object.entries(WIDGET_TYPES)) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'widget-card';
    card.innerHTML = '<span class="wc-name"></span><span class="wc-desc"></span>';
    card.querySelector('.wc-name').textContent = t.name;
    card.querySelector('.wc-desc').textContent = t.description;
    card.addEventListener('click', async () => {
      if (!reducedMotion()) await card.animate([{ transform: 'scale(1)' }, { transform: 'scale(.95)' }, { transform: 'scale(1.02)' }], { duration: 220, easing: 'cubic-bezier(.3,1.4,.5,1)' }).finished.catch(() => {});
      addSheet.close();
      if (state.settings.widgetsShown === false) { state.settings.widgetsShown = true; applyWidgetsShown(); }
      widgets.add(type);
    });
    box.append(card);
  }
}

$('#addBtn').addEventListener('click', () => openAddSheet());

/* ============================ settings ============================ */

const sdlg = $('#settingsDialog');
const ICON = {
  widgets: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="16" height="7" rx="2"/></svg>',
  wallpaper: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18l6-8 4 5 2.5-3L21 18z"/><circle cx="16.5" cy="7" r="1.6"/></svg>',
  glass: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4.5" width="17" height="15" rx="4"/><path d="M8 9l4-1.5M7.5 13.5l7.5-3"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l4.5 4.5"/></svg>',
  bar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><rect x="3" y="14" width="18" height="6" rx="2.5"/><rect x="5" y="4" width="5" height="5" rx="1.5"/><rect x="14" y="4" width="5" height="5" rx="1.5"/></svg>',
  watch: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><rect x="3" y="5" width="18" height="12" rx="2.5"/><path d="M10 9l4 2-4 2z" fill="currentColor"/><path d="M8 20h8" stroke-linecap="round"/></svg>',
  weather: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="8.5" cy="8" r="3"/><path d="M8.5 2.5v1M3 8h1M4.6 4.1l.7.7"/><path d="M8 19h9.5a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.6 1.2A2.9 2.9 0 0 0 8 19z"/></svg>',
  modes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="18" height="10" rx="5"/><circle cx="16" cy="12" r="3" fill="currentColor"/></svg>',
  about: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5"/><circle cx="12" cy="7.8" r=".6" fill="currentColor"/></svg>',
  data: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="6" rx="7" ry="2.8"/><path d="M5 6v6c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8V6M5 12v6c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-6"/></svg>',
};
const pct = (v) => `${v}%`;
const typeSlider = (key, label, min, max, step, format) => ({
  type: 'slider', key, label, min, max, step, format, onChange: () => applyTypeStyle(),
});

// ---- The settings, by section. Add new settings here. ----
const SETTINGS = [
  {
    id: 'wallpaper',
    title: 'Wallpaper',
    icon: ICON.wallpaper,
    summary: () => `${currentWallRec?.name || BUILTINS[profile().wallpaper]?.name || 'Mountains'}${state.settings.wallBlur ? ' · blurred' : ''}`,
    items: [
      {
        type: 'custom',
        render: (el) => { el.innerHTML = '<div class="s-hint wall-for" id="wallFor"></div><div class="wall-grid" id="wallGrid"></div>'; },
        refresh: () => { $('#wallFor').textContent = 'Wallpaper'; renderWallGrid(); },
      },
      {
        type: 'custom',
        render: (el) => {
          el.innerHTML = `<div class="live-wall-wrap">
            <div class="live-wall-head"><span class="s-title">Wallpaper Gallery</span><span class="live-wall-sub" id="liveWallSub">Hover to preview · click to add</span></div>
            <div class="live-wall-tabs" id="liveWallTabs" role="tablist" aria-label="Filter wallpapers"></div>
            <div class="live-wall-grid" id="liveWallGrid"></div>
          </div>`;
        },
        refresh: () => renderLiveWalls(),
      },
      {
        type: 'custom',
        render: (el) => {
          // A drop-down: the name and its state; the description and buttons open below it.
          el.innerHTML = `<details class="engine-dd">
            <summary><span class="s-title">3D Wallpaper Engine</span><span class="engine-state" id="engineState"></span>
              <svg class="chev" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M9 6l6 6-6 6"/></svg></summary>
            <div class="engine-body">
              <p class="engine-desc" id="engineSub"></p>
              <div class="engine-progress" id="engineProg" hidden><span></span></div>
              <div class="engine-btns" id="engineActions"></div>
            </div></details>`;
        },
        refresh: () => renderEngineRow(),
      },
      { type: 'slider', key: 'wallBlur', label: 'Wallpaper blur', advanced: true, min: 0, max: 20, step: 1, format: (v) => (+v ? String(v) : 'Off'), onChange: () => applyTypeStyle() },
    ],
  },
  {
    id: 'glass',
    title: 'Liquid Glass',
    icon: ICON.glass,
    summary: () => `${Math.round(state.settings.glassBlur ?? 28)}px blur · ${Math.round(state.settings.glassOpacity ?? 34)}% opacity · ${state.settings.glassTint || 'dark'}`,
    items: [
      {
        type: 'segment', key: 'glassTint', label: 'Surface tint',
        options: [
          { value: 'dark', label: 'Dark' },
          { value: 'frost', label: 'Frost' },
          { value: 'light', label: 'Light' },
          { value: 'obsidian', label: 'Obsidian' },
          { value: 'custom', label: 'Custom' },
        ],
        onChange: () => { applyGlass(); settingsUI.refresh(); },
      },
      {
        type: 'custom', when: () => (state.settings.glassTint || 'dark') === 'custom',
        render: (el) => {
          el.innerHTML = '<div class="glass-color-row"><div class="s-label"><div class="s-title">Tint colour</div><div class="s-hint">Custom glass tint base</div></div><input type="color" class="glass-color" id="glassTintPick" aria-label="Custom glass tint colour"></div>';
          const inp = el.querySelector('input');
          inp.addEventListener('input', () => { state.settings.glassTintCustom = inp.value; applyGlass(); });
          inp.addEventListener('change', () => save());
        },
        refresh: () => { const inp = $('#glassTintPick'); if (inp) inp.value = state.settings.glassTintCustom || '#0e1a1e'; },
      },
      { type: 'slider', key: 'glassBlur', label: 'Blur radius', min: 0, max: 48, step: 1, format: (v) => `${v}px`, onChange: () => applyGlass() },
      { type: 'slider', key: 'glassVibrancy', label: 'Vibrancy', min: 0, max: 200, step: 5, format: pct, onChange: () => applyGlass() },
      { type: 'slider', key: 'glassOpacity', label: 'Surface opacity', min: 5, max: 85, step: 5, format: pct, onChange: () => applyGlass() },
      { type: 'slider', key: 'glassLens', label: 'Lens refraction', min: 0, max: 100, step: 5, format: pct, onChange: () => applyGlass() },
      {
        type: 'toggle', key: 'glassChromatic', label: 'Chromatic aberration',
        hint: 'Subtle prism dispersion along glass edges',
        get: () => state.settings.glassChromatic !== false,
        set: (v) => { state.settings.glassChromatic = v; save(); },
        onChange: () => applyGlass(),
      },
      {
        type: 'toggle', key: 'glassDepth', label: 'Depth & shadow',
        hint: 'Ambient elevation shadow and inner edge bevel',
        get: () => state.settings.glassDepth !== false,
        set: (v) => { state.settings.glassDepth = v; save(); },
        onChange: () => applyGlass(),
      },
      {
        type: 'group', label: 'Apply to surfaces', advanced: true,
        items: [
          { type: 'toggle', key: 'glassDock', label: 'Dock', get: () => state.settings.glassDock !== false, set: (v) => { state.settings.glassDock = v; save(); }, onChange: () => applyGlass() },
          { type: 'toggle', key: 'glassSearch', label: 'Search bar', get: () => state.settings.glassSearch !== false, set: (v) => { state.settings.glassSearch = v; save(); }, onChange: () => applyGlass() },
          { type: 'toggle', key: 'glassWidgets', label: 'Widgets', get: () => state.settings.glassWidgets !== false, set: (v) => { state.settings.glassWidgets = v; save(); }, onChange: () => applyGlass() },
          { type: 'toggle', key: 'glassCards', label: 'Top buttons & Keep watching', get: () => state.settings.glassCards !== false, set: (v) => { state.settings.glassCards = v; save(); }, onChange: () => applyGlass() },
        ],
      },
      {
        type: 'buttons',
        buttons: [{
          label: 'Reset glass',
          onClick: () => {
            for (const k of ['glassVibrancy', 'glassBlur', 'glassLens', 'glassOpacity', 'glassTint', 'glassTintCustom', 'glassChromatic', 'glassDepth', 'glassDock', 'glassSearch', 'glassWidgets', 'glassCards']) {
              state.settings[k] = DEFAULT_SETTINGS[k];
            }
            applyGlass(); save(); settingsUI.refresh();
          },
        }],
      },
    ],
  },
  {
    id: 'clock',
    title: 'Clock',
    icon: ICON.clock,
    summary: () => (state.settings.clockMini ? 'Small, in the top bar' : `At ${currentClockTop()}% · ${state.settings.clockScale}% size`) + ` · ${state.settings.clock24 ? '24' : '12'}-hour`,
    items: [
      // Everyday: Position, Size, 24-hour time. Advanced adds Weight, Fade, Colour and the rest.
      {
        type: 'segment', label: 'Style', off: () => !!state.settings.clockMini,
        options: [
          { value: 'classic', label: 'Classic' },
          { value: 'mond', label: 'Mond' },
          { value: 'editorial', label: 'Editorial' },
          { value: 'minimal', label: 'Minimal' },
          { value: 'mono', label: 'Mono' },
          { value: 'glass', label: 'Liquid Glass' },
        ],
        get: () => state.settings.clockStyle || 'classic',
        set: (v) => { state.settings.clockStyle = v; lastMinute = ''; applyTypeStyle(); tick(); save(); },
      },
      {
        type: 'slider', label: 'Position', hint: 'Saved with this wallpaper, along with the rest of the clock', min: 2, max: 40, step: 0.5, format: pct,
        get: currentClockTop, set: setClockTop, off: () => !!state.settings.clockMini,
      },
      { ...typeSlider('clockScale', 'Size', 50, 150, 1, pct), off: () => !!state.settings.clockMini },
      { ...typeSlider('clockWeight', 'Weight', 200, 700, 1), advanced: true, off: () => !!state.settings.clockMini },
      {
        type: 'slider', label: 'Fade', hint: 'Fades out toward the bottom, into the scene', advanced: true, min: 0, max: 100, step: 5, format: (v) => (+v ? v + '%' : 'Off'),
        get: () => state.settings.clockFade ?? 0, set: (v) => { state.settings.clockFade = +v; applyClockColor(); save(); },
        off: () => !!state.settings.clockMini,
      },
      { type: 'custom', advanced: true, render: renderClockColors, refresh: (el) => { if (!el.contains(document.activeElement)) renderClockColors(el); } },
      {
        type: 'toggle', key: 'clock24', label: '24-hour time',
        hint: () => (state.settings.clock24 ? 'Like 15:45, here and in widgets and weather' : 'Off: 12-hour, like 3:45 pm, everywhere'),
        onChange: (v) => { setClock24(v); lastMinute = ''; widgets.reset(); },
      },
      {
        type: 'toggle', label: 'Show date', advanced: true, hint: 'The day and date above the time',
        get: () => state.settings.showDate !== false, set: (v) => { state.settings.showDate = v; save(); }, onChange: () => applyTypeStyle(),
      },
      {
        type: 'toggle', key: 'clockMini', label: 'Small, in the top bar', advanced: true,
        hint: 'Beside the top-right buttons',
        onChange: () => { applyTypeStyle(); settingsUI.refresh(); },
      },
      { type: 'buttons', buttons: [{ label: 'Reset clock', onClick: resetClock }] },
    ],
  },
  {
    id: 'search',
    title: 'Search',
    icon: ICON.search,
    summary: () => (!searchShown() ? 'Off' : `${(ENGINES.find((e) => e.id === state.settings.searchEngine) || ENGINES[0]).name}${state.settings.searchApps === false ? '' : ' · finds your apps too'}`),
    items: [
      {
        type: 'toggle', label: 'Show search bar',
        get: () => searchShown(), set: (v) => { profile().showSearch = v; save(); },
        onChange: () => applySearchOn(),
      },
      {
        type: 'custom', when: () => searchShown(),
        render: (el) => { el.innerHTML = '<div class="s-label"><div class="s-title">Search with</div><div class="s-hint">You can also pick it in the search bar</div></div><select class="s-select" id="engineSelect"></select>'; el.querySelector('select').addEventListener('change', (e) => { state.settings.searchEngine = e.target.value; save(); searchUI.refresh(); settingsUI.refresh(); }); },
        refresh: () => {
          const sel = $('#engineSelect');
          if (!sel.options.length) for (const e of ENGINES) sel.add(new Option(e.name, e.id));
          sel.value = state.settings.searchEngine || 'google';
        },
      },
      {
        type: 'toggle', label: 'Remember last service', advanced: true, when: () => searchShown(),
        hint: () => (state.settings.searchRemember === false ? 'Each new tab starts with the service above' : 'The one you pick in the search bar becomes the default'),
        get: () => state.settings.searchRemember !== false, set: (v) => { state.settings.searchRemember = v; save(); },
      },
      {
        type: 'toggle', label: 'Find my apps', advanced: true, when: () => searchShown(),
        hint: 'Show your apps that match as you type',
        get: () => state.settings.searchApps !== false, set: (v) => { state.settings.searchApps = v; save(); }, onChange: () => searchUI.refresh(),
      },
      {
        type: 'segment', label: 'Open in', advanced: true, when: () => searchShown(),
        options: [{ value: false, label: 'Same tab' }, { value: true, label: 'New tab' }],
        get: () => !!state.settings.searchNewTab, set: (v) => { state.settings.searchNewTab = v; save(); },
      },
      {
        type: 'toggle', label: 'Start typing anywhere', advanced: true, when: () => searchShown(),
        hint: 'Typing on the page jumps into search. / always works',
        get: () => state.settings.searchAnywhere !== false, set: (v) => { state.settings.searchAnywhere = v; save(); },
      },
      {
        type: 'toggle', label: 'Keyboard hints', advanced: true, when: () => searchShown(),
        hint: 'The Enter / Shift + Enter line under the search bar',
        get: () => state.settings.searchHints !== false, set: (v) => { state.settings.searchHints = v; save(); }, onChange: () => searchUI.refresh(),
      },
    ],
  },
  {
    id: 'appbar',
    title: 'App bar',
    icon: ICON.bar,
    summary: () => `${state.settings.barStyle === 'drawer' ? 'Drawer' : 'Bar'} · ${state.settings.barCount} icons · ${state.settings.barScale}% size`,
    items: [
      {
        type: 'segment', key: 'barStyle', label: 'Style',
        hint: () => (state.settings.barStyle === 'drawer' ? 'First apps in the bar, the arrow opens the rest' : 'Scrolls sideways when apps don’t fit'),
        options: [{ value: 'bar', label: 'Bar' }, { value: 'drawer', label: 'Drawer' }],
        onChange: () => renderDock(),
      },
      { type: 'slider', key: 'barScale', label: 'Bar size', min: 70, max: 150, step: 1, format: pct, onChange: () => applyTypeStyle() },
      {
        type: 'toggle', key: 'dockMagnify', label: 'Mac Dock magnification',
        hint: 'Icons scale smoothly as your pointer moves across the dock',
        get: () => state.settings.dockMagnify !== false,
        set: (v) => { state.settings.dockMagnify = v; save(); },
        onChange: () => applyTypeStyle(),
      },
      { type: 'slider', key: 'barCount', label: 'Icons shown', min: 3, max: 16, step: 1, advanced: true, onChange: () => renderDock() },
      {
        type: 'toggle', key: 'appsNewTab', label: 'Open apps in a new tab', advanced: true,
        hint: 'Keeps this page open behind them', onChange: () => renderDock(),
      },
      {
        type: 'text', key: 'brandfetchId', label: 'Brandfetch client ID', advanced: true,
        placeholder: 'Optional',
        hint: 'Extra icon source. Free ID at developers.brandfetch.com',
        onChange: () => {
          for (const p of state.profiles) for (const a of p.apps) { delete a.bfTriedAt; delete a.bfMissAt; }
          renderDock();
        },
      },
      {
        type: 'buttons', label: 'App icons', hint: 'Look up every icon again', advanced: true,
        buttons: [{
          label: 'Refresh icons',
          onClick: (btn) => {
            for (const a of profile().apps) { if (a.icon?.source === 'custom') continue; delete a.bfMissAt; queueIcon(a); }
            btn.textContent = 'Refreshing…';
            setTimeout(() => { btn.textContent = 'Refresh icons'; }, 1500);
          },
        }],
      },
    ],
  },
  {
    id: 'widgets',
    title: 'Widgets',
    icon: ICON.widgets,
    advanced: true,
    summary: () => (state.settings.widgetsFree ? 'Move freely' : 'Snap to grid'),
    items: [
      {
        type: 'toggle', key: 'widgetsFree', label: 'Move widgets freely',
        hint: () => (state.settings.widgetsFree ? 'Widgets stay exactly where you drop them' : 'Widgets snap to an invisible grid that shows while you move them'),
        onChange: () => widgets.render(),
      },
    ],
  },
  {
    id: 'watching',
    title: 'Keep watching',
    icon: ICON.watch,
    summary: () => {
      if (!watchShown()) return 'Off';
      const on = WATCH_SERVICES.filter((svc) => state.settings[svc.setting] !== false).map((svc) => svc.name);
      return on.length ? on.join(', ') : 'Off';
    },
    items: [
      {
        type: 'toggle', label: 'Show Keep watching',
        hint: 'Pick up shows where you left off',
        get: () => watchShown(),
        set: (v) => {
          // Keep watching takes room from the bottom of the widget area: refuse while widgets fill it.
          if (v && !roomForWatch()) {
            uiAlert({ title: 'No room for Keep watching', message: 'Your widgets fill the space Keep watching needs. Remove some widgets to turn on Keep watching.' });
            return;
          }
          profile().showWatch = v; save();
        },
        onChange: () => renderContinue(),
      },
    ].concat(WATCH_SERVICES.map((svc) => ({
      type: 'toggle', key: svc.setting, label: svc.name, advanced: true, when: () => watchShown(),
      hint: {
        prime: 'Your last show with time left',
        netflix: 'Artwork appears once you’ve browsed Netflix in this browser',
        hotstar: 'Best effort: JioHotstar’s pages change often',
      }[svc.id],
      onChange: async (on) => { if (!on) await store.remove(watchKey(svc.id)); renderContinue(); },
    }))),
  },
  {
    id: 'weather',
    title: 'Weather',
    icon: ICON.weather,
    summary: () => (state.settings.weatherOn
      ? `${state.settings.weatherUnit === 'fahrenheit' ? '°F' : '°C'} · ${locName() || 'No location set'}`
      : 'Off'),
    items: [
      { type: 'toggle', key: 'weatherOn', label: 'Show weather', hint: () => (state.settings.weatherOn && !state.settings.weatherLoc ? 'Choose a location below to see it' : 'Next to the date'), onChange: () => { refreshWeather(true); settingsUI.refresh(); } },
      {
        type: 'segment', key: 'weatherUnit', label: 'Units',
        options: [{ value: 'celsius', label: '°C' }, { value: 'fahrenheit', label: '°F' }],
        onChange: () => refreshWeather(true),
      },
      { type: 'custom', render: renderLocationRow, refresh: refreshLocationRow },
    ],
  },
  {
    id: 'data',
    title: 'Backup',
    icon: ICON.data,
    summary: () => 'Export or import your apps, widgets and settings',
    items: [
      {
        type: 'buttons', label: 'Backup file', hint: 'Transfer your apps, widgets, notes and settings to another Chrome profile (excludes custom wallpapers)',
        buttons: [
          { label: 'Export', onClick: exportBackup },
          { label: 'Import', file: true, accept: 'application/json', onFile: importBackup },
        ],
      },
      {
        type: 'buttons', label: 'Start over', advanced: true, hint: 'Apps, shortcuts, widgets, notes, wallpapers and settings',
        buttons: [{ label: 'Reset everything', kind: 'danger-ghost', onClick: resetEverything }],
      },
    ],
  },
  {
    id: 'about',
    title: 'About',
    icon: ICON.about,
    summary: () => `Horizon Tab ${appVersion}${!isStoreInstall() && updateFound ? ` · ${updateFound.version} is out` : ''}`,
    items: [
      {
        type: 'buttons', label: 'Horizon Tab',
        hint: () => `Version ${appVersion || '1.0.0'} · By Kovvuri Nandi Vardhan Reddy · MIT License`,
        buttons: [
          { label: 'GitHub', onClick: () => window.open(`https://github.com/${REPO}`, '_blank', 'noopener') },
        ],
      },
      {
        type: 'toggle', key: 'updateCheck', label: 'Tell me about new versions',
        when: () => !isStoreInstall(),
        hint: 'Checks GitHub once a day and shows a small notice',
        onChange: (v) => { if (v) showUpdate(); else hideUpdate(); },
      },
      {
        type: 'buttons', label: 'Updates', when: () => !isStoreInstall(), hint: () => updateHint,
        buttons: [
          { label: 'Check now', onClick: async () => {
            updateHint = 'Checking…'; settingsUI.refresh();
            try {
              updateFound = await checkForUpdate({ force: true, ignoreDismissed: true });
              updateHint = updateFound ? `Horizon Tab ${updateFound.version} is out` : `You have the latest version (${appVersion})`;
              if (updateFound) showUpdate({ again: true });
            } catch { updateHint = 'Couldn’t reach GitHub. Try again later.'; }
            settingsUI.refresh();
          } },
          { label: 'Releases', onClick: () => window.open(`https://github.com/${REPO}/releases`, '_blank', 'noopener') },
        ],
      },
      {
        type: 'buttons', label: 'Install here', when: () => canInPlaceUpdate(),
        hint: () => (updateFolder ? `Updates install into your “${updateFolder}” folder. Update now installs the latest version from GitHub.` : 'Update now installs the latest version from GitHub. The first time, it asks for the folder Horizon Tab is installed in.'),
        buttons: [
          { label: 'Update now', kind: 'primary', onClick: async () => {
            try { updateFound = await checkForUpdate({ force: true, ignoreDismissed: true }); } catch { updateFound = null; }
            if (!updateFound) { updateHint = `You have the latest version (${appVersion})`; settingsUI.refresh(); return; }
            showUpdate({ again: true });
            await runUpdate(updateFound, $('#updNote'), null);
          } },
          { label: 'Forget folder', onClick: async () => { await (await loadUpdater()).forgetFolder(); updateFolder = ''; settingsUI.refresh(); } },
        ],
      },
    ],
  },
];

let settingsUI = { refresh() {} };

function setClockTop(v) {
  applyClockTop(v);
  const p = profile();
  const id = wallKey(p);
  p.wallClocks = { ...p.wallClocks, [id]: { ...p.wallClocks?.[id], top: v } };
  save();
}

/** Settings → Clock → Reset: everything in the section back to how it starts, for this mode.
    Position and fade go back to what the current wallpaper comes with. */
async function resetClock() {
  if (!(await uiConfirm({ title: 'Reset the clock?', message: 'Position, size, weight, fade, colour, 24-hour time, date and small clock go back to how they started.', confirmLabel: 'Reset' }))) return;
  const st = state.settings, p = profile();
  const id = wallKey(p);
  for (const k of ['clockScale', 'clockWeight', 'clockStyle', 'clockColor', 'clockCustom', 'clockMini', 'clock24']) st[k] = DEFAULT_SETTINGS[k];
  lastMinute = '';
  tick();
  delete st.showDate;
  st.clockFade = BUILTINS[id]?.clockFade ?? currentWallRec?.clockFade ?? 0;
  if (p.wallClocks?.[id]) delete p.wallClocks[id].top;
  stashClock(state);
  setClock24(st.clock24); lastMinute = '';
  applyTypeStyle(); applyClockTop();
  save(); widgets.reset(); settingsUI.refresh();
}

async function exportBackup() {
  const all = await store.getAll();
  for (const k of Object.keys(all)) if (store.isDeviceOnlyKey(k)) delete all[k]; // sign-in and caches stay on this computer
  // The Events widget's calendar link is a secret address (anyone with it can read the calendar):
  // it stays on this computer too. After a restore, the widget asks to connect again.
  for (const p of all.state?.profiles || []) {
    for (const w of p.widgets || []) if (w.type === 'agenda' && w.data?.url) { w.data = { ...w.data }; delete w.data.url; }
  }
  const blob = new Blob([JSON.stringify({ horizonTab: 1, ...all }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'horizontab-backup.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
async function resetEverything() {
  if (!(await uiConfirm({
    title: 'Reset everything?',
    message: 'Horizon Tab goes back to brand new. Apps, modes, widgets, notes, wallpapers and settings are removed. This can’t be undone.',
    confirmLabel: 'Reset everything',
    danger: true,
  }))) return;
  dropPendingSave();
  selfWrite = true;
  await store.clear();
  try { for (const k of Object.keys(localStorage)) if (k.startsWith('gh:')) localStorage.removeItem(k); } catch { /* ignore */ }
  await clearWallpapers().catch(() => {});
  await removeEngine().catch(() => {});
  location.reload();
}
async function importBackup(file) {
  try {
    const raw = JSON.parse(await file.text());
    const data = validateBackup(raw, store.isRestorableKey);
    dropPendingSave();
    selfWrite = true;
    // Write first, then remove what the backup doesn't have: a failed write must not lose what's here.
    const stale = Object.keys(await store.getAll()).filter((k) => store.isRestorableKey(k) && !(k in data));
    await store.set(data);
    if (stale.length) await store.remove(stale);
    location.reload();
  } catch {
    selfWrite = false;
    uiAlert({ title: 'Can’t import this file', message: 'That file isn’t a backup from this new tab page. Choose a file made with Export.' });
  }
}

let settingsReady = false;
let syncAdvSwitch = null;
async function ensureSettingsUI() {
  if (settingsReady) return;
  settingsReady = true;
  const [{ buildSettings, enhanceSquishSwitch }, upd] = await Promise.all([import('./settings-ui.js'), loadUpdater()]);
  updateFolder = await upd.folderName().catch(() => '');
  settingsUI = buildSettings($('#settingsBody'), SETTINGS, {
    settings: () => state.settings,
    save,
    openSections: () => [],
    setOpenSections: () => {},
  });
  syncAdvSwitch = enhanceSquishSwitch($('#showAdvanced'), { width: 44, height: 24 });
  syncAdvanced();
}
const BG_SELECTOR = '#wallBg, #wallVideo, .sky-shade, .time, #wallFg, .night-shade, #widgetLayer, .topbar, .dock-wrap';
function setBackgroundInert(on) {
  document.querySelectorAll(BG_SELECTOR).forEach((el) => { el.inert = on; });
}
let settingsReturnFocus = null;
function syncAdvanced() {
  $('#showAdvanced').checked = !!state.settings.showAdvanced;
  syncAdvSwitch?.();
  sdlg.classList.toggle('show-adv', !!state.settings.showAdvanced);
}
$('#showAdvanced').addEventListener('change', () => {
  state.settings.showAdvanced = $('#showAdvanced').checked;
  save(); syncAdvanced();
});

/* open / close: slides in from the right, slides back out; outside click closes */
async function openSettings() {
  if (sdlg.open) return;
  settingsReturnFocus = document.activeElement;
  setDrawer(false);
  closeShortcutPop();
  await ensureSettingsUI();
  settingsUI.refresh();
  setBackgroundInert(true);
  sdlg.show();
  requestAnimationFrame(() => requestAnimationFrame(() => {
    sdlg.classList.add('in');
    $('#settingsClose').focus({ preventScroll: true });
  }));
}
function closeSettings() {
  if (!sdlg.open || !sdlg.classList.contains('in')) return;
  sdlg.classList.remove('in');
  setBackgroundInert(!$('#engineOverlay').hidden);
  const done = () => {
    if (!sdlg.classList.contains('in')) {
      sdlg.close();
      if ($('#engineOverlay').hidden && settingsReturnFocus?.isConnected) settingsReturnFocus.focus({ preventScroll: true });
    }
  };
  sdlg.addEventListener('transitionend', done, { once: true });
  setTimeout(done, 480);
}
$('#settingsBtn').addEventListener('click', () => (sdlg.open && sdlg.classList.contains('in') ? closeSettings() : openSettings()));
$('#settingsClose').addEventListener('click', closeSettings);
document.addEventListener('pointerdown', (e) => {
  if (!sdlg.open) return;
  const t = e.target;
  if (sdlg.contains(t) || t.closest('#settingsBtn') || t.closest('dialog[open]:not(#settingsDialog)') || t.closest('#menu')) return;
  if (!$('#engineOverlay').hidden) return;
  closeSettings();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sdlg.open && !document.querySelector('dialog[open]:not(#settingsDialog)')) closeSettings(); });

/* ============================ wallpaper ============================ */

// Built-in wallpapers. fg: a cut-out picture drawn over the clock; mask: the same photo again,
// cut to the mask's shape (white = in front of the clock).
const DEFAULT_CLOCK_TOP = 14; // vh
let currentWallRec = null;    // the saved record of the wallpaper on screen (null = built-in)

// The mode's own position, else the one saved with its wallpaper.
function currentClockTop() {
  const p = profile();
  const id = wallKey(p);
  const own = p.wallClocks?.[id]?.top;
  if (own != null) return own;
  if (!BUILTINS[id] && currentWallRec) return currentWallRec.clockTop ?? DEFAULT_CLOCK_TOP;
  const b = BUILTINS[id];
  if (b?.clockTop != null) return b.clockTop;
  if (id === 'builtin' && state.settings.builtinClockTop != null) return state.settings.builtinClockTop;
  return DEFAULT_CLOCK_TOP;
}
// A wallpaper you haven't adjusted yet uses the fade it was saved with.
function tuneUnsavedWallClock() {
  const p = profile();
  const id = wallKey(p);
  if (p.wallClocks?.[id] || !currentWallRec || currentWallRec.clockFade == null) return;
  state.settings.clockFade = currentWallRec.clockFade;
  applyGlass();
  applyClockColor();
}
// The clock's spot is a % of the wallpaper's height, not the window's.
function applyClockTop(v = currentClockTop()) {
  const root = document.documentElement.style;
  const iw = (wallVideo && !wallVideo.hidden && wallVideo.videoWidth) ? wallVideo.videoWidth : wallBg.naturalWidth;
  const ih = (wallVideo && !wallVideo.hidden && wallVideo.videoHeight) ? wallVideo.videoHeight : wallBg.naturalHeight;
  const W = innerWidth, H = innerHeight;
  if (!iw || !ih) { root.setProperty('--clock-top', v + 'vh'); root.removeProperty('--wall-h'); return; }
  const r = coverRect(iw, ih, W, H);
  root.setProperty('--clock-top', (r.y + (v / 100) * r.h) + 'px');
  root.setProperty('--wall-h', r.h + 'px');
}
addEventListener('resize', () => {
  applyClockTop();
  if (document.body.dataset.clockStyle === 'glass' && !document.body.classList.contains('clock-mini')) {
    const txt = clockEl.getAttribute('aria-label');
    if (txt) renderLiquidClock(clockEl, txt);
  }
});
const LIVE_WALL_BASE = `https://raw.githubusercontent.com/${REPO}/main/wallpapers/`;
const wallBg = $('#wallBg'), wallVideo = $('#wallVideo'), wallFg = $('#wallFg');
let shownWall = null;
let wallUrls = [];
let wallGhosts = [];
let wallSeq = 0;

// Listeners, not onload: when a newer picture takes over the element, both loads settle.
const loadImg = (el, src) => new Promise((resolve) => {
  el.addEventListener('load', resolve, { once: true }); el.addEventListener('error', resolve, { once: true });
  el.src = src;
});
const loadVideo = (el, src) => new Promise((resolve) => {
  let done = false;
  const finish = () => { if (done) return; done = true; resolve(); };
  el.onloadeddata = () => {
    if (done) { applyClockTop(); readWallBrightness(); readWallPalette(); } // slower than the wait below
    finish();
  };
  el.onerror = finish;
  setTimeout(finish, 1400);
  el.src = src;
  el.load?.();
  el.play?.().catch(() => {});
});
const wallMediaEl = () => ((wallVideo && !wallVideo.hidden && wallVideo.videoWidth) ? wallVideo : wallBg);
document.addEventListener('visibilitychange', () => {
  if (!wallVideo || wallVideo.hidden) return;
  if (document.hidden) wallVideo.pause?.();
  else wallVideo.play?.().catch(() => {});
});

// Text that sits right on the wallpaper (date, clock, "Keep watching") turns dark when the
// picture behind it is light, so it stays readable on a white or pale wallpaper.
function readWallBrightness() {
  try {
    const W = 96, H = Math.max(24, Math.round(96 * innerHeight / innerWidth));
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true });
    // Same crop as the page: cover, centred at 50% 42%.
    const srcEl = wallMediaEl();
    const iw = srcEl.videoWidth || srcEl.naturalWidth, ih = srcEl.videoHeight || srcEl.naturalHeight;
    if (!iw || !ih) return;
    const k = Math.max(W / iw, H / ih), dw = iw * k, dh = ih * k;
    g.drawImage(srcEl, (W - dw) * 0.5, (H - dh) * 0.42, dw, dh);
    if (!wallFg.classList.contains('none') && wallFg.naturalWidth) g.drawImage(wallFg, (W - dw) * 0.5, (H - dh) * 0.42, dw, dh);
    const band = (y0, y1, x0 = 0.2, x1 = 0.8) => {
      const d = g.getImageData(Math.round(W * x0), Math.round(H * y0), Math.max(1, Math.round(W * (x1 - x0))), Math.max(1, Math.round(H * (y1 - y0)))).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
      return sum / (d.length / 4);
    };
    document.body.classList.toggle('wall-light-top', band(0.05, 0.55) > 0.68);   // date and clock
    document.body.classList.toggle('wall-light-bottom', band(0.62, 0.86) > 0.68); // Keep watching label
    applyGlass();
  applyClockColor();
  } catch { /* a picture we can't read: keep the usual white text */ }
}
// Five colours taken from the wallpaper, for the clock's colour choices.
// Picked by how much of the picture they cover (more vivid counts more), kept apart from each
// other, and lifted to a readable brightness.
let wallPalette = [];
function readWallPalette() {
  wallPalette = pictureColors(wallMediaEl());
  const root = document.documentElement.style;
  if (wallPalette[0]) root.setProperty('--wall-tint', wallPalette[0]);
  if (wallPalette[1]) root.setProperty('--wall-tint-2', wallPalette[1]);
  applyGlass();
  applyClockColor();
  if (sdlg.open) settingsUI.refresh();
}

/** The clock's colour: Default (the usual soft white), Dark, a wallpaper colour, or your own. */
function clockFill() {
  return clockFillFor(state.settings.clockColor || 'default', wallPalette, state.settings.clockCustom);
}
/** The colour actually showing: 'white', 'dark', or a colour choice ('w0'–'w4', 'custom').
    Default follows the wallpaper (dark on a light one). The small clock is only ever white or dark. */
function clockTone() {
  const c = state.settings.clockColor || 'default';
  const lightWall = document.body.classList.contains('wall-light-top');
  if (c === 'white' || c === 'dark') return c;
  if (c === 'default' || state.settings.clockMini) return lightWall ? 'dark' : 'white';
  return c;
}
function applyClockColor() {
  const tone = clockTone();
  const fill = tone === 'white' || tone === 'dark' ? null : clockFill();
  document.body.classList.toggle('clock-tint', !!fill);
  document.body.classList.toggle('clock-dark', tone === 'dark'); // clock, date and weather
  if (fill) document.documentElement.style.setProperty('--clock-fill', fill);
  const fade = (state.settings.clockFade ?? 0) / 100;
  document.body.classList.toggle('clock-fade-off', !fade);
  document.documentElement.style.setProperty('--clock-fade', fade);
}

function renderClockColors(el) {
  const st = state.settings;
  const mini = !!st.clockMini;
  el.innerHTML = `<div class="s-label"><div class="s-title">Colour</div><div class="s-hint">${mini ? 'White or dark in the top bar' : 'Five picked from your wallpaper, or choose your own'}</div></div><div class="cc-row" role="radiogroup" aria-label="Clock colour"></div>`;
  renderClockSwatches(el.querySelector('.cc-row'), {
    currentTone: clockTone,
    palette: wallPalette,
    custom: st.clockCustom || '#ffb36b',
    mini,
    onPick: (id) => {
      // White or Dark matching what the wallpaper picks anyway stays automatic, so it keeps following the wallpaper.
      const auto = document.body.classList.contains('wall-light-top') ? 'dark' : 'white';
      st.clockColor = (id === 'white' || id === 'dark') && id === auto ? 'default' : id;
      applyGlass();
  applyClockColor(); save();
    },
    onCustom: (hex) => { st.clockCustom = hex; },
  });
}

addEventListener('resize', () => { clearTimeout(readWallBrightness.t); readWallBrightness.t = setTimeout(readWallBrightness, 300); });

// Opening a new tab: the clock starts held (hidden, class="time clock-hold" in newtab.html) and
// rises only once it's in its real place: the wallpaper has loaded (its size sets the clock's spot
// and size, its brightness the colour) and the fonts are in. Showing it before then made it jump.
let clockShown = false;
function showClockFirst() {
  if (clockShown) return;
  clockShown = true;
  const time = $('.time');
  const fonts = document.fonts?.ready || Promise.resolve();
  Promise.race([fonts, wait(600)]).then(() => {
    applyClockTop();
    requestAnimationFrame(() => {
      time.classList.remove('clock-hold');
      time.style.animation = 'none'; // start the rise from the top now that it's visible
      void time.offsetWidth;
      time.style.animation = '';
    });
  });
}

function takeClock() {
  if (!clockPending) return;
  clockPending = false;
  loadClock(state);
}

// Same entrance as a new tab: the clock rises into its place for this picture.
function replayClockEntrance() {
  const time = $('.time');
  if (!time) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reduce) {
    time.classList.add('clock-hold');
    void time.offsetWidth;
  }
  takeClock();
  tuneUnsavedWallClock();
  lastMinute = '';
  readWallBrightness();
  readWallPalette();
  applyTypeStyle();
  applyClockTop();
  if (sdlg.open) settingsUI.refresh();
  if (reduce) return;
  time.classList.remove('clock-hold');
  time.style.animation = 'none';
  void time.offsetWidth;
  time.style.animation = '';
}

// onShow runs as soon as the new picture starts showing; the promise settles once the blend is done.
// rise: wallpaper choice only. The clock keeps its old look until the crossfade, then rises in.
async function applyWallpaper(onShow, { rise = false } = {}) {
  const want = wallKey(profile());
  let id = want;
  let pick = BUILTINS[id] || BUILTINS.builtin, urls = [];
  let rec = null;
  let isVideo = false;
  if (!BUILTINS[id]) {
    try {
      const w = await getWallpaper(id);
      if (w?.bg) {
        rec = w;
        isVideo = w.kind === 'video' || !!w.bg.type?.startsWith('video/');
        const bg = URL.createObjectURL(w.bg);
        const fg = w.fg ? URL.createObjectURL(w.fg) : null;
        urls = [bg, fg].filter(Boolean);
        pick = { bg, fg, isVideo };
      } else { id = 'builtin'; pick = BUILTINS.builtin; }
    } catch { id = 'builtin'; pick = BUILTINS.builtin; }
  }
  if (want !== wallKey(profile())) { urls.forEach(URL.revokeObjectURL); return; } // another one was picked meanwhile
  currentWallRec = rec;
  if (!rise || id === shownWall) takeClock();
  if (!rise) tuneUnsavedWallClock();
  if (id === shownWall) { urls.forEach(URL.revokeObjectURL); applyClockTop(); onShow?.(); return; }
  const first = shownWall === null;
  shownWall = id;
  const seq = ++wallSeq;
  const replaced = () => seq !== wallSeq; // a newer switch took over: it finishes the job
  wallUrls.push(...urls);
  cancelPixelSwap();
  const usePixels = !first && !reducedMotion();
  // A copy of the old picture stays underneath while the new one swaps in via PixelSwap.
  const ghosts = first ? [] : [wallBg, wallFg].filter((el) => !el.classList.contains('none') && el.classList.contains('ready')).map((el) => {
    const g = el.cloneNode();
    g.removeAttribute('id');
    g.style.zIndex = el === wallFg ? '0' : '-1';
    el.before(g);
    return g;
  });
  wallGhosts.push(...ghosts);
  await Promise.all(ghosts.map((g) => g.decode().catch(() => {})));
  if (replaced()) return;
  wallFg.classList.remove('ready');
  if (isVideo) {
    wallBg.classList.remove('ready');
    wallVideo.classList.remove('ready');
    wallVideo.hidden = false;
    wallFg.style.webkitMaskImage = wallFg.style.maskImage = '';
    await Promise.all([
      loadVideo(wallVideo, pick.bg),
      pick.fg ? loadImg(wallFg, pick.fg) : Promise.resolve(),
    ]);
    if (replaced()) return;
    wallFg.classList.toggle('none', !pick.fg);
  } else {
    wallVideo.pause?.();
    wallVideo.hidden = true;
    wallVideo.classList.remove('ready');
    wallVideo.removeAttribute('src');
    const fgSrc = pick.fg || (pick.mask ? pick.bg : null);
    wallFg.style.webkitMaskImage = wallFg.style.maskImage = pick.mask ? `url("${pick.mask}")` : '';
    await Promise.all([
      loadImg(wallBg, pick.bg),
      fgSrc ? loadImg(wallFg, fgSrc) : Promise.resolve(),
    ]);
    if (replaced()) return;
    wallFg.classList.toggle('none', !fgSrc);
  }
  if (!rise) {
    readWallBrightness();
    readWallPalette();
    applyClockTop();
    if (sdlg.open) settingsUI.refresh();
    onShow?.();
    showClockFirst(); // first load only: the clock appears now, in its place
  }
  const incoming = [isVideo ? wallVideo : wallBg, !wallFg.classList.contains('none') ? wallFg : null].filter(Boolean);
  if (usePixels && incoming.length) {
    if (rise) {
      replayClockEntrance();
      save();
      onShow?.();
    }
    incoming.forEach((el) => el.classList.add('ready'));
    await runPixelSwap({
      elements: incoming,
      pattern: 'pointer',
      pixelSize: 56,
      pixelRadius: 12,
      duration: 420,
      pixelDuration: 340,
      randomness: 0.22,
      bounce: 0.28,
    });
  } else {
    requestAnimationFrame(() => {
      if (replaced()) return;
      if (rise) {
        replayClockEntrance();
        save();
        onShow?.();
      }
      if (isVideo) { wallVideo.classList.add('ready'); if (!wallFg.classList.contains('none')) wallFg.classList.add('ready'); }
      else { wallBg.classList.add('ready'); wallFg.classList.add('ready'); }
      wallGhosts.forEach((g) => g.classList.remove('ready'));
    });
    await wait(first ? 0 : 1100);
  }
  if (replaced()) return;
  wallGhosts.forEach((g) => g.remove()); wallGhosts = [];
  wallUrls.filter((u) => !urls.includes(u)).forEach(URL.revokeObjectURL);
  wallUrls = urls;
}

// Keep the clock you set on this picture. The next picture fades in, and its clock rises
// the way it does when a new tab opens. Nothing else on the page moves.
function useWallpaper(id) {
  const p = profile();
  if ((p.wallpaper || 'builtin') === id) return;
  if (!clockPending) stashClock(state);
  clockPending = true;
  p.wallpaper = id;
  save();
  applyWallpaper(null, { rise: true });
}

/* wallpaper settings */
let thumbUrls = [];
async function renderWallGrid() {
  const grid = $('#wallGrid');
  thumbUrls.forEach(URL.revokeObjectURL); thumbUrls = [];
  let mine = [];
  try { mine = await listWallpapers(); } catch { /* storage unavailable */ }
  const items = [...['dusk', 'glen', 'mist', 'builtin'].map((id) => ({ id, name: BUILTINS[id].name, thumb: BUILTINS[id].thumb })),
    ...mine.map((w) => { const u = URL.createObjectURL(w.thumb); thumbUrls.push(u); return { id: w.id, name: w.name, thumb: u, mine: true, live: w.kind === 'video' || !!w.bg?.type?.startsWith('video/'), clockFade: w.clockFade }; })];
  grid.innerHTML = '';
  for (const it of items) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'wall-item';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String((profile().wallpaper || 'builtin') === it.id));
    b.title = it.name;
    const im = document.createElement('img'); im.src = it.thumb; im.alt = '';
    const nm = document.createElement('span'); nm.className = 'wi-name'; nm.textContent = it.name;
    b.append(im, nm);
    if (it.live) {
      const lv = document.createElement('span');
      lv.className = 'wi-live';
      lv.textContent = 'LIVE';
      b.append(lv);
    }
    if (it.mine) {
      const dp = document.createElement('span');
      dp.className = 'wi-depth'; dp.title = 'Set depth effect';
      dp.innerHTML = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path fill="currentColor" d="M2 19.5 8.6 9.3a1 1 0 0 1 1.7 0l2.6 4 2-3a1 1 0 0 1 1.7 0l5.4 9.2z"/><circle cx="17.5" cy="5.5" r="2.2" fill="currentColor"/></svg>';
      dp.addEventListener('click', (e) => {
        e.stopPropagation();
        openEngine(it.id);
      });
      const x = document.createElement('span');
      x.className = 'wi-x'; x.title = 'Delete';
      x.innerHTML = '<svg viewBox="0 0 24 24" width="11" height="11"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M6 6l12 12M18 6L6 18"/></svg>';
      x.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!(await uiConfirm({ title: `Delete “${it.name}”?`, message: 'Switches back to Mountains if it is active.', confirmLabel: 'Delete wallpaper', danger: true }))) return;
        await deleteWallpaper(it.id);
        for (const p of state.profiles) if (p.wallpaper === it.id) {
          if (p.wallClocks) delete p.wallClocks[it.id];
          p.wallpaper = 'builtin';
        }
        loadClock(state);
        applyTypeStyle();
        save(); applyWallpaper();
        renderWallGrid();
        renderLiveWalls();
      });
      b.append(dp, x);
    }
    b.addEventListener('click', () => {
      useWallpaper(it.id);
      grid.querySelectorAll('.wall-item').forEach((el) => el.setAttribute('aria-checked', String((profile().wallpaper || 'builtin') === it.id && el === b)));
    });
    grid.append(b);
  }
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'wall-item wall-add';
  add.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M12 5v14M5 12h14"/></svg><span>Add your own</span>';
  add.title = 'Use a photo or MP4/WebM video from your computer';
  add.addEventListener('click', () => wallFile.click());
  grid.append(add);
}

// One file picker for "Add your own" (photos or live MP4/WebM videos).
const wallFile = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*,video/mp4,video/webm,video/ogg', hidden: true });
document.body.append(wallFile);
wallFile.addEventListener('change', async () => {
  const f = wallFile.files?.[0];
  wallFile.value = '';
  if (!f) return;
  const label = $('.wall-add span');
  if (label) label.textContent = 'Adding…';
  try {
    const rec = f.type.startsWith('video/') ? await videoWallpaper(f) : await photoWallpaper(f);
    await putWallpaper(rec);
    useWallpaper(rec.id);
  } catch {
    uiAlert({ title: 'Can’t use this wallpaper', message: 'Choose a JPG, PNG, WebP photo or an MP4 / WebM video.' });
  }
  renderWallGrid();
  renderLiveWalls();
});

// Live video wallpaper: generates a thumbnail frame and keeps the video Blob in IndexedDB.
async function videoWallpaper(blob, customName = '', sourceId = '') {
  const url = URL.createObjectURL(blob);
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto';
  try {
    await new Promise((resolve, reject) => {
      v.onloadeddata = () => resolve();
      v.onerror = () => reject(new Error('bad video'));
      v.src = url;
      v.load();
    });
    if (v.duration > 1.2) {
      await new Promise((resolve) => {
        const done = () => resolve();
        v.onseeked = done;
        setTimeout(done, 400);
        v.currentTime = Math.min(1.5, v.duration * 0.2);
      });
    }
    const vw = v.videoWidth || 640, vh = v.videoHeight || 360;
    const k = Math.min(1, 360 / Math.max(vw, vh));
    const c = new OffscreenCanvas(Math.max(1, Math.round(vw * k)), Math.max(1, Math.round(vh * k)));
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    const thumb = await c.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
    const rawName = customName || blob.name?.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'Live wallpaper';
    return {
      id: sourceId ? `live_${sourceId}` : 'wp_' + Math.random().toString(36).slice(2, 10),
      name: rawName.slice(0, 24),
      createdAt: Date.now(),
      kind: 'video',
      sourceId: sourceId || undefined,
      bg: blob,
      fg: null,
      thumb,
    };
  } finally {
    v.removeAttribute('src');
    URL.revokeObjectURL(url);
  }
}

let liveCatalog = null;
async function loadLiveCatalog() {
  if (liveCatalog) return liveCatalog;
  const bases = [LIVE_WALL_BASE];
  if (!isStoreInstall() && globalThis.chrome?.runtime?.getURL) {
    bases.push(chrome.runtime.getURL('wallpapers/'));
  }
  for (const base of bases) {
    try {
      const res = await fetch(`${base}catalog.json`, { cache: 'no-cache' });
      if (!res.ok) continue;
      const data = await res.json();
      if (Array.isArray(data?.items) && data.items.length) {
        liveCatalog = { base, items: data.items };
        return liveCatalog;
      }
    } catch { /* try next source */ }
  }
  return null;
}

const liveDownloading = new Set();
let liveFilter = 'All';
async function renderLiveWalls() {
  const grid = $('#liveWallGrid');
  const tabsEl = $('#liveWallTabs');
  if (!grid) return;
  const cat = await loadLiveCatalog();
  if (!cat) {
    if (tabsEl) tabsEl.innerHTML = '';
    grid.innerHTML = '<div class="live-wall-msg">Wallpaper gallery is offline right now.</div>';
    return;
  }
  const tagSet = new Set();
  for (const item of cat.items) {
    for (const t of item.tags || []) tagSet.add(t);
  }
  const filters = ['All', 'Live', 'Static', ...tagSet];
  if (!filters.includes(liveFilter)) liveFilter = 'All';
  if (tabsEl) {
    tabsEl.innerHTML = '';
    for (const f of filters) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'lw-tab';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-checked', String(liveFilter === f));
      b.textContent = f;
      b.addEventListener('click', () => { liveFilter = f; renderLiveWalls(); });
      tabsEl.append(b);
    }
  }
  const shown = cat.items.filter((item) => {
    const isPhoto = item.kind === 'image' || item.kind === 'photo';
    if (liveFilter === 'All') return true;
    if (liveFilter === 'Live') return !isPhoto;
    if (liveFilter === 'Static') return isPhoto;
    return (item.tags || []).includes(liveFilter);
  });
  let mine = [];
  try { mine = await listWallpapers(); } catch { /* ignore */ }
  const byId = new Map(mine.map((w) => [w.id, w]));
  const activeId = profile().wallpaper || 'builtin';
  grid.innerHTML = '';
  if (!shown.length) {
    grid.innerHTML = '<div class="live-wall-msg">No wallpapers in this category yet.</div>';
    return;
  }
  for (const item of shown) {
    const recId = `live_${item.id}`;
    const installed = byId.has(recId);
    const active = activeId === recId;
    const busy = liveDownloading.has(item.id);
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'live-wall-card' + (installed ? ' installed' : '');
    card.setAttribute('aria-checked', String(active));
    card.title = installed ? `Use ${item.name}` : `Download and apply ${item.name}`;
    const isPhoto = item.kind === 'image' || item.kind === 'photo';
    const img = document.createElement('img');
    img.src = `${cat.base}${item.thumb}`;
    img.alt = '';
    const foot = document.createElement('div');
    foot.className = 'lw-foot';
    const nameEl = document.createElement('span');
    nameEl.textContent = item.name;
    const act = document.createElement('span');
    act.className = 'lw-act';
    act.textContent = busy ? 'Adding…' : active ? 'Active' : installed ? 'Use' : 'Add';
    foot.append(nameEl, act);
    if (isPhoto) {
      card.append(img, foot);
    } else {
      const vid = document.createElement('video');
      vid.muted = true; vid.loop = true; vid.playsInline = true; vid.preload = 'none';
      const liveBadge = document.createElement('span');
      liveBadge.className = 'wi-live';
      liveBadge.textContent = 'LIVE';
      card.append(img, vid, liveBadge, foot);

      const startPreview = () => {
        if (!vid.getAttribute('src')) vid.src = `${cat.base}${item.file}`;
        card.classList.add('playing');
        vid.play?.().catch(() => {});
      };
      const stopPreview = () => {
        card.classList.remove('playing');
        vid.pause?.();
      };
      card.addEventListener('pointerenter', startPreview);
      card.addEventListener('focusin', startPreview);
      card.addEventListener('pointerleave', stopPreview);
      card.addEventListener('focusout', stopPreview);
    }

    card.addEventListener('click', async () => {
      if (liveDownloading.has(item.id)) return;
      if (byId.has(recId)) {
        useWallpaper(recId);
        renderWallGrid();
        renderLiveWalls();
        return;
      }
      liveDownloading.add(item.id);
      act.textContent = 'Downloading…';
      try {
        const res = await fetch(`${cat.base}${item.file}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        const rec = isPhoto
          ? await photoWallpaper(blob, item.name, item.id)
          : await videoWallpaper(blob, item.name, item.id);
        await putWallpaper(rec);
        useWallpaper(rec.id);
      } catch (err) {
        uiAlert({ title: 'Could not download wallpaper', message: `Please check your connection and try again (${err?.message || 'network error'}).` });
      } finally {
        liveDownloading.delete(item.id);
        renderWallGrid();
        renderLiveWalls();
      }
    });
    grid.append(card);
  }
}

// A plain photo wallpaper: no cut-out, so the clock sits in front of it.
async function photoWallpaper(f, customName = '', sourceId = '') {
  const bmp = await createImageBitmap(f);
  const fit = async (max, q) => {
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = new OffscreenCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return c.convertToBlob({ type: 'image/jpeg', quality: q });
  };
  const [bg, thumb] = [await fit(3840, 0.9), await fit(360, 0.8)];
  bmp.close?.();
  const rawName = customName || f.name?.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'My photo';
  return {
    id: sourceId ? `live_${sourceId}` : 'wp_' + Math.random().toString(36).slice(2, 10),
    name: rawName.slice(0, 24),
    createdAt: Date.now(),
    kind: 'photo',
    sourceId: sourceId || undefined,
    bg,
    fg: null,
    thumb,
  };
}

let engineBusy = false;
async function renderEngineRow() {
  const box = $('#engineActions'), sub = $('#engineSub');
  if (engineBusy) return;
  const installed = await engineInstalled();
  $('#engineState').textContent = installed ? 'Installed' : 'Not installed';
  box.innerHTML = '';
  const mk = (label, cls, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ' + cls; b.textContent = label; b.addEventListener('click', fn); box.append(b); return b; };
  if (installed) {
    sub.textContent = `Turns your photo or live wallpaper into a 3D depth wallpaper with the clock behind the scene. Uses about ${MODEL_SIZE_MB} MB.`;
    if (currentWallRec) mk(currentWallRec.fg ? 'Edit depth' : 'Add depth to current', 'primary sm', () => openEngine(currentWallRec.id));
    mk('Open', currentWallRec ? 'ghost sm' : 'primary sm', () => openEngine());
    mk('Remove', 'ghost sm engine-remove', async () => {
      if (!(await uiConfirm({ title: 'Remove the 3D Wallpaper Engine?', message: `Frees about ${MODEL_SIZE_MB} MB. Wallpapers you’ve made stay, and you can download it again any time.`, confirmLabel: 'Remove', danger: true }))) return;
      await removeEngine();
      renderEngineRow();
    });
  } else {
    sub.textContent = `Turn your own photos into wallpapers with the clock behind the scene. Optional ${MODEL_SIZE_MB} MB download.`;
    mk('Download', 'primary sm', async (e) => {
      engineBusy = true;
      const btn = e.currentTarget, bar = $('#engineProg');
      btn.disabled = true; bar.hidden = false;
      try {
        await downloadEngine((p) => {
          bar.firstElementChild.style.width = `${(p * 100).toFixed(1)}%`;
          btn.textContent = `${Math.round(p * 100)}%`;
        });
      } catch (err) {
        sub.textContent = `Download failed (${err.message}). Check your connection and try again.`;
        engineBusy = false; bar.hidden = true;
        btn.disabled = false; btn.textContent = 'Retry';
        return;
      }
      engineBusy = false; bar.hidden = true;
      renderEngineRow();
    });
  }
}

/* ============================ engine overlay ============================ */

const engineOverlay = $('#engineOverlay');
const engineFrame = $('#engineFrame');
function openEngine(id = '') {
  closeSettings();
  setDrawer(false);
  setBackgroundInert(true);
  engineFrame.src = id ? `engine.html?overlay=1&id=${encodeURIComponent(id)}` : 'engine.html?overlay=1';
  engineOverlay.hidden = false;
  engineFrame.addEventListener('load', () => engineFrame.focus(), { once: true });
}
function closeEngine() {
  if (engineOverlay.hidden) return;
  engineOverlay.hidden = true;
  engineFrame.src = 'about:blank'; // frees the model's memory
  setBackgroundInert(sdlg.open);
}
window.addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.source !== engineFrame.contentWindow) return;
  if (e.data?.type === 'horizontab-engine-close') closeEngine();
  if (e.data?.type === 'horizontab-engine-saved') {
    const { id, look } = e.data;
    if (id) {
      const p = profile();
      p.wallpaper = id;
      if (look) {
        p.wallClocks = { ...(p.wallClocks || {}), [id]: { ...(p.wallClocks?.[id] || {}), ...look } };
        Object.assign(state.settings, look);
      }
      save();
      if (id === shownWall) shownWall = null;
    }
    applyWallpaper();
    setTimeout(closeEngine, 700);
  }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !engineOverlay.hidden) closeEngine(); });
engineOverlay.addEventListener('click', (e) => { if (e.target === engineOverlay) closeEngine(); });

/* ============================ weather ============================ */

const WX_KEY = 'wx:cache';
const WX_TTL = 15 * 60 * 1000;
const wxEl = $('#weather');
let wxBusy = false;

async function weatherCoords() {
  const loc = state.settings.weatherLoc;
  if (!loc) return null;                  // no location chosen yet: nothing to show, nothing asked
  if (!loc.auto) return { lat: loc.lat, lon: loc.lon, name: loc.name };
  try {
    const pos = await currentPosition();
    await store.set({ 'wx:coords': pos });
    return { ...pos, name: '' };
  } catch {
    const saved = (await store.get('wx:coords'))['wx:coords'];
    return saved ? { ...saved, name: '' } : null;
  }
}

function paintWeather(w) {
  if (!w || !state.settings.weatherOn) { wxEl.hidden = true; return; }
  $('#wxIcon').innerHTML = iconSvg(w.code, w.isDay);
  $('#wxTemp').textContent = `${Math.round(w.temp)}°${w.unit === 'fahrenheit' ? 'F' : 'C'}`;
  wxEl.title = [describe(w.code), w.name].filter(Boolean).join(' · ');
  wxEl.hidden = false;
  fitTopbar();
}

async function refreshWeather(force = false) {
  if (!state.settings.weatherOn) { wxEl.hidden = true; fitTopbar(); return; }
  const unit = state.settings.weatherUnit;
  const loc = state.settings.weatherLoc;
  const locKey = !loc ? 'none' : loc.auto ? 'auto' : `${loc.lat},${loc.lon}`;
  const cached = (await store.get(WX_KEY))[WX_KEY];
  const fits = cached && cached.unit === unit && cached.locKey === locKey;
  if (fits) paintWeather(cached);          // show the last reading straight away
  if (!force && fits && Date.now() - cached.at < WX_TTL) return;
  if (wxBusy) return;
  wxBusy = true;
  const changed = () => state.settings.weatherUnit !== unit || state.settings.weatherLoc !== loc;
  try {
    const c = await weatherCoords();
    if (!c) { if (!fits) wxEl.hidden = true; return; }
    const now = await fetchCurrent(c.lat, c.lon, unit);
    const w = { ...now, unit, locKey, name: c.name, at: Date.now() };
    await store.set({ [WX_KEY]: w });
    if (!changed()) paintWeather(w);
  } catch {
    if (!fits) wxEl.hidden = true;        // offline: keep whatever we had
  } finally {
    wxBusy = false;
    if (changed()) refreshWeather(); // the unit or place was switched while this was loading
  }
}
setInterval(() => refreshWeather(), WX_TTL);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshWeather(); });

/* weather location row (rendered inside Settings) */
function renderLocationRow(el) {
  el.innerHTML = `<div class="loc-line">
      <div class="s-label"><div class="s-title">Location</div><div class="s-hint" id="locLabel"></div></div>
      <button type="button" class="btn sm ghost" id="useMyLoc">Use my location</button>
    </div>
    <div class="city-search">
      <input type="text" class="s-input" id="citySearch" placeholder="Search a city" spellcheck="false">
      <button type="button" class="btn sm ghost" id="citySearchBtn">Search</button>
    </div>
    <div class="city-results" id="cityResults"></div>`;
  el.querySelector('#useMyLoc').addEventListener('click', async () => {
    const btn = el.querySelector('#useMyLoc');
    btn.disabled = true; btn.textContent = 'Finding you…';
    try {
      const pos = await currentPosition();   // the browser asks for permission here
      await store.set({ 'wx:coords': pos });
      state.settings.weatherLoc = { auto: true };
      save(); refreshWeather(true);
    } catch {
      $('#locLabel').textContent = 'Couldn’t get your location. Allow it for this page, or search a city.';
      btn.disabled = false; btn.textContent = 'Use my location';
      return;
    }
    settingsUI.refresh();
  });
  el.querySelector('#citySearchBtn').addEventListener('click', runCitySearch);
  el.querySelector('#citySearch').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); runCitySearch(); } });
}
const locName = () => { const l = state.settings.weatherLoc; return !l ? '' : l.auto ? 'My location' : l.name; };
function refreshLocationRow() {
  const loc = state.settings.weatherLoc, btn = $('#useMyLoc');
  $('#locLabel').textContent = !loc ? 'Not set: use your location or search a city'
    : loc.auto ? 'Your current location' : `${loc.name}${loc.detail ? ', ' + loc.detail : ''}`;
  // Always there; shows when it's the one in use.
  const on = !!loc?.auto;
  btn.disabled = on;
  btn.textContent = on ? 'Using my location' : 'Use my location';
  btn.setAttribute('aria-pressed', String(on));
}
async function runCitySearch() {
  const q = $('#citySearch').value.trim();
  const box = $('#cityResults');
  if (q.length < 2) { box.innerHTML = ''; return; }
  box.innerHTML = '<div class="msg">Searching…</div>';
  try {
    const list = await searchCities(q);
    box.innerHTML = list.length ? '' : '<div class="msg">No places found</div>';
    for (const c of list) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = c.name;
      const d = document.createElement('span');
      d.textContent = c.detail;
      b.append(d);
      b.addEventListener('click', () => {
        state.settings.weatherLoc = { name: c.name, detail: c.detail, lat: c.lat, lon: c.lon };
        box.innerHTML = '';
        $('#citySearch').value = '';
        save(); settingsUI.refresh(); refreshWeather(true);
      });
      box.append(b);
    }
  } catch {
    box.innerHTML = '<div class="msg">Couldn’t search right now. Check your connection.</div>';
  }
}

/* ============================ keep watching ============================ */

const WATCH_MAX_AGE = 1000 * 60 * 60 * 24 * 21; // hide after 3 weeks
const MAX_CARDS = 3;
const continueEl = $('#continue');
const continueRow = $('#continueRow');

// Keep watching scrolls sideways when its cards don't fit the bar's width:
// faded edges and arrows show where more cards are; trackpad swipes (sideways or up/down) scroll it.
function updateContinueEdges() {
  const max = continueRow.scrollWidth - continueRow.clientWidth;
  continueEl.classList.toggle('overflow-l', continueRow.scrollLeft > 4);
  continueEl.classList.toggle('overflow-r', continueRow.scrollLeft < max - 4);
  // Fade the cards that cross a scrollable edge (see .watch-card.at-edge in styles.css).
  const row = continueRow.getBoundingClientRect();
  const fl = continueRow.scrollLeft > 4, fr = continueRow.scrollLeft < max - 4;
  for (const card of continueRow.children) {
    const r = card.getBoundingClientRect();
    const a = fl ? row.left - r.left : -9999, b = fr ? row.right - r.left : 9999;
    const edge = a > -72 || b < r.width + 72;
    card.classList.toggle('at-edge', edge);
    if (edge) { card.style.setProperty('--fa', a + 'px'); card.style.setProperty('--fb', b + 'px'); }
  }
}
continueRow.addEventListener('scroll', updateContinueEdges, { passive: true });
new ResizeObserver(updateContinueEdges).observe(continueRow);
new MutationObserver(() => requestAnimationFrame(updateContinueEdges)).observe(continueRow, { childList: true });
continueRow.addEventListener('wheel', (e) => {
  if (continueRow.scrollWidth <= continueRow.clientWidth || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
  e.preventDefault();
  continueRow.scrollBy({ left: e.deltaY, behavior: 'auto' });
}, { passive: false });
continueEl.querySelectorAll('.cw-arrow').forEach((b) => b.addEventListener('click', () => {
  const step = Math.max(continueRow.clientWidth * 0.8, 200);
  continueRow.scrollBy({ left: b.classList.contains('left') ? -step : step });
}));

function timeLeft(sec) {
  const m = Math.max(1, Math.round(sec / 60));
  if (m < 60) return `${m}m left`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h}h ${r}m left` : `${h}h left`;
}

function episodeLabel(rec) {
  if (typeof rec.episode === 'string') return rec.episode;          // older saves ("S3 E2")
  if (rec.season && rec.episode) return `S${rec.season} E${rec.episode}`;
  if (rec.episode) return `E${rec.episode}`;
  return '';                                                       // a movie or video
}

function serviceIcon(svc) {
  for (const p of state.profiles) {
    for (const a of allDockItems(p)) {
      if (svc.match.test(a.url)) {
        if (a.icon?.kind === 'remote') return a.icon.url;
        if (iconCache.has(a.id)) return iconCache.get(a.id);
      }
    }
  }
  return null;
}

async function renderContinue() {
  const shown = watchShown(); // per mode
  const on = !shown ? [] : WATCH_SERVICES.filter((svc) => state.settings[svc.setting] !== false);
  const got = on.length ? await store.get(on.map((svc) => watchKey(svc.id))) : {};
  const items = on
    .map((svc) => ({ svc, rec: got[watchKey(svc.id)] }))
    .filter(({ rec }) => {
      if (!rec?.url || !rec.duration) return false;
      const pct = rec.position / rec.duration;
      return pct > 0.01 && pct < 0.95
        && Date.now() - rec.updatedAt < WATCH_MAX_AGE
        && !(rec.dismissedAt && rec.dismissedAt >= rec.updatedAt);
    })
    .sort((a, b) => b.rec.updatedAt - a.rec.updatedAt)
    .slice(0, MAX_CARDS);

  const quiet = dockStack.classList.contains('mode-out');
  await flip(() => [searchEl, continueEl, ...continueRow.children],
    () => {
      continueEl.hidden = !items.length;
      continueRow.replaceChildren(...items.map((it) => watchCard(it.svc, it.rec)));
    },
    { key: (el) => el.dataset.key || el.id || el, enter: !quiet && booted });
  continueRow.scrollLeft = 0;
  requestAnimationFrame(updateContinueEdges);
  setTimeout(updateContinueEdges, 450); // after the cards' entrance animation
}

function dockTopWithoutWatch() {
  if (continueEl.hidden) return dockStack.getBoundingClientRect().top;
  continueEl.hidden = true;
  const top = dockStack.getBoundingClientRect().top;
  continueEl.hidden = false;
  return top;
}

// Would the widgets still fit with Keep watching showing? Measured by showing a stand-in card for
// a moment (and putting things back) in the same frame, so nothing flashes on screen.
function roomForWatch() {
  let top;
  if (!continueEl.hidden) top = dockStack.getBoundingClientRect().top;
  else {
    const kids = [...continueRow.children];
    continueEl.hidden = false;
    continueRow.replaceChildren(watchCard(WATCH_SERVICES[0], { url: '#', title: ' ', position: 1, duration: 2, updatedAt: Date.now() }));
    top = dockStack.getBoundingClientRect().top;
    continueRow.replaceChildren(...kids);
    continueEl.hidden = true;
  }
  return widgets.fitsAbove(top - 14); // same 14px gap as getBounds
}

function watchCard(svc, rec) {
  const pct = rec.position / rec.duration;
  const card = document.createElement('a');
  card.className = 'watch-card';
  card.dataset.key = svc.id;
  card.href = rec.url;
  card.title = `Continue ${rec.title}${episodeLabel(rec) ? ' — ' + episodeLabel(rec) : ''}${rec.episodeTitle ? ': ' + rec.episodeTitle : ''}`;

  const thumb = document.createElement('div');
  thumb.className = 'wc-thumb';
  const play = '<svg class="wc-play" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>';
  if (rec.poster) {
    const img = document.createElement('img');
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.src = rec.poster;
    img.onerror = () => { thumb.innerHTML = play; };
    thumb.append(img);
  } else {
    thumb.innerHTML = play;
  }

  const body = document.createElement('div');
  body.className = 'wc-body';
  const service = document.createElement('div');
  service.className = 'wc-service';
  const badge = document.createElement('span');
  badge.className = 'wc-badge';
  badge.style.background = svc.color;
  const icon = serviceIcon(svc);
  if (icon) { const i = document.createElement('img'); i.alt = ''; i.src = icon; badge.append(i); }
  else badge.innerHTML = '<svg viewBox="0 0 24 24" width="10" height="10" aria-hidden="true"><path fill="#fff" d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>';
  service.append(badge, document.createTextNode(svc.name));

  const title = document.createElement('div');
  title.className = 'wc-title';
  title.textContent = rec.title;
  const ep = document.createElement('div');
  ep.className = 'wc-ep';
  ep.textContent = [episodeLabel(rec) || rec.sub, timeLeft(rec.duration - rec.position)].filter(Boolean).join(' · ');
  const bar = document.createElement('div');
  bar.className = 'wc-bar';
  bar.innerHTML = `<span style="width:${(pct * 100).toFixed(1)}%"></span>`;
  body.append(service, title, ep, bar);

  const x = document.createElement('button');
  x.className = 'wc-x';
  x.type = 'button';
  x.setAttribute('aria-label', 'Dismiss');
  x.innerHTML = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M6 6l12 12M18 6L6 18"/></svg>';
  x.addEventListener('click', async (e) => {
    e.preventDefault(); e.stopPropagation();
    card.style.pointerEvents = 'none';
    await exit(card);
    await store.set({ [watchKey(svc.id)]: { ...rec, dismissedAt: Date.now() } });
    renderContinue();
  });

  card.append(thumb, body, x);
  return card;
}

/* ============================ search ============================ */

const searchEl = $('#search');
let tabEngine = null;
const searchUI = createSearch({
  root: searchEl,
  // Apps and shortcuts from every mode, the current mode's first, without duplicates.
  getApps: () => {
    const seen = new Set();
    const order = [profile(), ...state.profiles.filter((p) => p !== profile())];
    return order.flatMap(allDockItems).filter((a) => (seen.has(a.url) ? false : seen.add(a.url)));
  },
  iconFor: (a) => iconSrc(a),
  // With "Remember last service" off, a pick in the bar lasts for this tab only.
  getEngine: () => tabEngine || state?.settings?.searchEngine || 'google',
  setEngine: (id) => { if (state.settings.searchRemember === false) tabEngine = id; else { tabEngine = null; state.settings.searchEngine = id; save(); } },
  getOptions: () => ({
    apps: state?.settings?.searchApps !== false,
    newTab: !!state?.settings?.searchNewTab,
    anywhere: state?.settings?.searchAnywhere !== false,
    hints: state?.settings?.searchHints !== false,
  }),
});
function applySearchOn() {
  const hide = !searchShown(); // per mode
  if (searchEl.hidden === hide) return;
  flip(() => [searchEl, continueEl], () => { searchEl.hidden = hide; }, { enter: booted });
}

/* ============================ widgets ============================ */

const widgetLayer = $('#widgetLayer');
// Edge stacks stop just above the bar and the Keep watching cards.
let lastDockTop = -1;
function updateWidgetBounds(force = false) {
  const top = dockStack.getBoundingClientRect().top;
  if (!force && Math.abs(top - lastDockTop) < 1) return;
  lastDockTop = top;
  widgetLayer.style.setProperty('--w-bottom', Math.max(120, innerHeight - top + 14) + 'px');
  if (state) widgets.render(); // the grid ends just above the bar
}
addEventListener('resize', () => updateWidgetBounds(true));
new ResizeObserver(() => updateWidgetBounds(false)).observe(dockStack);
// Opening a tab: the widgets are placed once, with everything around them ready, then fade in.
let widgetsShown = false;
function showWidgetsFirst() {
  if (widgetsShown) return;
  widgetsShown = true;
  updateWidgetBounds(); // measures the bar and Keep watching, then lays the widgets out
  requestAnimationFrame(() => {
    widgetLayer.classList.add('w-enter');
    widgetLayer.classList.remove('w-hold');
    setTimeout(() => widgetLayer.classList.remove('w-enter'), 600);
  });
}
const widgets = createWidgetLayer({
  layer: widgetLayer,
  getList: () => (profile().widgets = profile().widgets || []),
  save,
  getSettings: () => state.settings,
  apps: { all: () => profile().apps, onBar: barApps, icon: iconSrc, changed: () => renderDock() },
  getBounds: ({ noWatch = false } = {}) => {
    const topEl = $('#nightBtn');
    const right = topEl.getBoundingClientRect().right || innerWidth - 16;
    const left = innerWidth - right;
    return {
      left,
      right,
      top: topEl.getBoundingClientRect().bottom + 14,
      bottom: (noWatch ? dockTopWithoutWatch() : dockStack.getBoundingClientRect().top) - 14,
    };
  },
});

/* ============================ boot ============================ */

// Look again when you come back to the tab (e.g. after opening Gmail).
document.addEventListener('visibilitychange', () => { if (!document.hidden && state) addGoogleFolder(2 * 60 * 1000); });
// The first time Gmail accounts are found on this browser, a "Gmail accounts" widget is added
// for them (once; remove it and it stays gone, and it's always in + → Widgets).
async function addGoogleFolder(cooldown = 0) {
  if (state.gaccAdded) return;
  const list = await loadGoogleAccounts({ cooldown }).catch(() => []);
  if (!list.length) return; // not signed in to Gmail yet: try again later
  state.gaccAdded = true;
  save();
  if (!state.profiles.some((p) => (p.widgets || []).some((w) => w.type === 'gaccounts'))) {
    if (state.settings.widgetsShown === false) { state.settings.widgetsShown = true; applyWidgetsShown(); }
    widgets.add('gaccounts');
  }
}

/* ---------- "A new version is out" (js/updates.js) ---------- */
let appVersion = '', updateFound = null, updateHint = 'Checks for a new version once a day', updateFolder = '';
currentVersion().then((v) => { appVersion = v; });
function hideUpdate() {
  const el = $('#updNote');
  if (!el) return;
  el.classList.remove('in');
  setTimeout(() => el.remove(), 300);
}
const X_ICON = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M6 6l12 12M18 6L6 18"/></svg>';
const NOTE_SUB = (inPlace) => (inPlace
  ? 'Installs in a few seconds. Your settings, notes and wallpapers stay.'
  : 'Download it, unzip it over your Horizon Tab folder, then press ↻ on the extensions page.');

/** The update card: Horizon Tab's icon, the version change, a progress bar while it installs. */
async function showUpdate({ again = false } = {}) {
  if (state.settings.updateCheck === false) return;
  const rel = again ? updateFound : await checkForUpdate().catch(() => null);
  if (!rel) return;
  updateFound = rel;
  $('#updNote')?.remove();
  const el = document.createElement('div');
  el.id = 'updNote';
  el.className = 'upd-note';
  el.setAttribute('role', 'status');
  const inPlace = canInPlaceUpdate();
  el.innerHTML = `
    <div class="upd-top">
      <img class="upd-logo" src="assets/icon48.png" alt="">
      <div class="upd-titles"><span class="upd-kicker">Update available</span><b class="upd-title"></b><span class="upd-ver"></span></div>
      <button type="button" class="upd-x" aria-label="Dismiss until the next version" title="Dismiss until the next version">${X_ICON}</button>
    </div>
    <p class="upd-sub"></p>
    <div class="upd-bar" hidden><span></span></div>
    <div class="upd-btns">${inPlace ? '<button type="button" class="upd-btn primary wide" data-k="go">Update now</button>' : ''}<a class="upd-btn" target="_blank" rel="noopener" data-k="notes">What’s new</a><a class="upd-btn${inPlace ? '' : ' primary'}" target="_blank" rel="noopener" data-k="dl">Download</a></div>`;
  el.querySelector('.upd-title').textContent = `Horizon Tab ${rel.version}`;
  el.querySelector('.upd-ver').textContent = appVersion ? `You have ${appVersion}` : '';
  el.querySelector('.upd-sub').textContent = NOTE_SUB(inPlace);
  el.querySelector('[data-k="notes"]').href = rel.notes;
  el.querySelector('[data-k="dl"]').href = rel.download;
  el.querySelector('[data-k="go"]')?.addEventListener('click', (e) => runUpdate(rel, el, e.currentTarget));
  el.querySelector('.upd-x').addEventListener('click', () => { dismissUpdate(rel.version); hideUpdate(); });
  document.body.append(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
}

// Before the folder picker opens (first time only): say exactly which folder to choose.
const askForFolder = () => uiConfirm({
  title: 'Choose your Horizon Tab folder',
  message: 'Next, pick the folder Horizon Tab is installed in: the one you chose with “Load unpacked”, with manifest.json inside. Then allow Horizon Tab to edit it.\n\nNot sure where it is? Open chrome://extensions, click Details on Horizon Tab and look at “Loaded from”.',
  confirmLabel: 'Choose folder',
});

// "Update now" (js/updater.js): writes the new release into the HorizonTab folder, then reloads.
async function runUpdate(rel, note, btn) {
  const sub = note?.querySelector('.upd-sub'), bar = note?.querySelector('.upd-bar');
  const say = (t, bad = false) => { if (sub) { sub.textContent = t; sub.classList.toggle('upd-err', bad); } else if (bad) uiAlert({ title: 'Couldn’t update', message: t }); };
  const progress = (f) => {
    if (!bar) return;
    bar.hidden = f == null;
    if (f != null) bar.firstElementChild.style.width = `${Math.round(f * 100)}%`;
  };
  if (btn) { btn.disabled = true; btn.textContent = 'Updating…'; }
  note?.classList.add('busy');
  try {
    const { installUpdate } = await loadUpdater();
    await installUpdate(rel, (t, f) => { say(t); progress(f); }, { beforePick: askForFolder });
    note?.classList.add('done');
  } catch (e) {
    note?.classList.remove('busy');
    progress(null);
    if (btn) { btn.disabled = false; btn.textContent = 'Update now'; }
    if (e?.name === 'AbortError') { say(NOTE_SUB(true)); return; } // closed the folder picker
    say(`${e?.message || 'The update didn’t finish.'} You can also use Download.`, true);
  }
}
// After an update: a short confirmation on the next new tab.
async function sayUpdated() {
  const v = (await store.get('upd:just'))['upd:just'];
  if (!v) return;
  store.remove('upd:just');
  if (v !== appVersion && v !== (await currentVersion())) return; // didn't take (e.g. not reloaded from that folder)
  const el = document.createElement('div');
  el.className = 'upd-note upd-done';
  el.setAttribute('role', 'status');
  el.innerHTML = `<div class="upd-top"><img class="upd-logo" src="assets/icon48.png" alt=""><div class="upd-titles"><span class="upd-kicker upd-ok">Updated</span><b class="upd-title"></b><span class="upd-ver">Your settings, notes and wallpapers are all here.</span></div></div>`;
  el.querySelector('.upd-title').textContent = `Horizon Tab ${v}`;
  document.body.append(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
  setTimeout(() => { el.classList.remove('in'); setTimeout(() => el.remove(), 400); }, 5000);
}

async function boot() {
  const got = await store.get('state');
  const needsUpgrade = !got.state?.profiles || (got.state.schema || 0) < SCHEMA_VERSION;
  if (needsUpgrade) {
    store.remove(['watch:youtube', 'gacc:seen']);
    try { for (const k of Object.keys(localStorage)) if (k.startsWith('gh:')) localStorage.removeItem(k); } catch { /* ignore */ }
  }
  state = normalize(got.state?.profiles ? got.state : freshState());
  if (needsUpgrade) await store.set({ state });
  // Load every mode's icons before widgets draw, so app folders show real icons, not letters.
  await loadIcons(state.profiles.flatMap(allDockItems));
  document.body.dataset.mode = state.activeProfile;
  applyTypeStyle();
  applyWallpaper();
  applyNight();
  applyWidgetsShown();
  applySearchOn(); searchUI.refresh();
  tick();
  await renderDock();
  // The widgets' area ends above the bar and Keep watching: lay them out once those are drawn.
  await renderContinue().catch(() => {});
  showWidgetsFirst();
  refreshWeather();
  addGoogleFolder();
  setTimeout(showClockFirst, 1500); // a wallpaper that never loads still gets its clock
  setTimeout(showWidgetsFirst, 1500); // and widgets show even if something above got stuck
  setTimeout(() => showUpdate(), 1500); // after the page has settled
  setTimeout(() => sayUpdated(), 900);

  setTimeout(() => { booted = true; }, 600);
  // Notes opens from its tile, search or a folder via #notes.
  const notesFromHash = async () => {
    if (location.hash !== '#notes') return;
    history.replaceState(null, '', location.pathname + location.search);
    (await loadNotes()).openNotes();
  };
  addEventListener('hashchange', notesFromHash);
  notesFromHash();
  // Keep several open tabs in sync, and pick up Prime Video progress live.
  store.onChange(async (changes) => {
    if (Object.keys(changes).some((k) => k.startsWith('watch:') && k !== 'watch:netflix-art')) renderContinue();
    if (!changes.state || selfWrite) return;
    const fresh = (await store.get('state')).state;
    if (!fresh) { dropPendingSave(); location.reload(); return; } // another tab reset everything: don't save the old state back
    state = normalize(fresh);
    clockPending = false;
    applyTypeStyle();
    renderContinue();
    refreshWeather();
    applyWallpaper();
    syncAdvanced();
    if (sdlg.open) settingsUI.refresh();
    document.body.dataset.mode = state.activeProfile;
    iconCache.clear();
    applyNight();
    applyWidgetsShown();
    applySearchOn();
    searchUI.refresh();
    if (!document.activeElement?.closest?.('.widget')) widgets.reset();
    if (!document.querySelector('dialog[open]')) renderDock();
    loadIcons(state.profiles.flatMap(allDockItems)); // folders in other spots catch up too
  });
}
boot();
