// Pure state schema, defaults, migrations, and backup validation for Horizon Tab.
// Kept free of DOM globals so it runs identically in the browser and in Node tests.

export const SCHEMA_VERSION = 3;

export const DEFAULT_SETTINGS = {
  brandfetchId: '',
  clock24: false,
  clockMini: false,    // small clock in the top bar instead of the big one
  night: false,
  barStyle: 'bar',     // 'bar' | 'drawer'
  barCount: 8,         // icons visible in the app bar
  barScale: 100,       // % size of the app bar and its icons
  dockMagnify: true,   // macOS-style dock magnification on hover
  showAdvanced: false,
  widgetsShown: true,      // top-right button shows / hides widgets
  widgetsFree: true,       // widgets can move anywhere on the screen by default
  searchOn: true,          // search bar above the bar / Keep watching
  searchEngine: 'google',  // last service used in the search bar
  watchOn: true,           // Keep watching row; off gives widgets more room
  watchInWork: false,      // Keep watching also in Work mode
  continueWatching: true,  // Keep watching: Prime Video
  watchNetflix: true,      // Keep watching: Netflix
  watchHotstar: true,      // Keep watching: JioHotstar
  modesOn: false,          // single workspace (no mode switcher)
  splitModes: false,       // "Separate setups": Chill and Work keep their own settings
  updateCheck: true,       // once a day, ask GitHub whether a newer Horizon Tab is out
  weatherOn: false,        // off until you turn it on (it needs a location)
  weatherUnit: 'celsius',  // 'celsius' | 'fahrenheit'
  weatherLoc: null,        // null = not set yet, { auto: true } = my location, else a city { name, lat, lon }
  clockScale: 100,     // % of the default clock size
  clockStyle: 'classic',   // 'classic' | 'mond' | 'editorial' | 'minimal' | 'mono'
  clockWeight: 400,    // 200–700 (variable font)
  clockColor: 'default', // 'default' (white, or dark on a light wallpaper) | 'white' | 'dark' | 'w0'–'w4' | 'custom'
  clockCustom: '#ffb36b',  // the colour picker's choice
  wallBlur: 0,             // 0–20: how much the wallpaper is blurred
  clockFade: 0,            // 0–100: how much the clock fades out toward its bottom
  glassVibrancy: 120,      // 0–200 (%): backdrop color saturation boost
  glassBlur: 28,           // 0–48 (px): glass blur radius
  glassLens: 60,           // 0–100 (%): specular rim & lens refraction strength
  glassOpacity: 34,        // 5–85 (%): surface tint opacity
  glassTint: 'dark',       // 'dark' | 'frost' | 'light' | 'obsidian' | 'custom'
  glassTintCustom: '#0e1a1e',
  glassChromatic: true,    // subtle RGB dispersion along glass bevels
  glassDepth: true,        // deep ambient elevation & bevel depth
  glassDock: true,         // apply liquid glass to Dock
  glassSearch: true,       // apply liquid glass to Search bar
  glassWidgets: true,      // apply liquid glass to Widgets
  glassCards: true,        // apply liquid glass to Top buttons & Keep watching
};

export const BUILTINS = {
  builtin: { name: 'Mountains', bg: 'assets/wallpaper.jpg', fg: 'assets/wallpaper-fg.webp', thumb: 'assets/wallpaper-thumb.jpg' },
  dusk: { name: 'Dusk', bg: 'assets/wallpaper-dusk.jpg', fg: 'assets/wallpaper-dusk-fg.webp', thumb: 'assets/wallpaper-dusk-thumb.jpg', clockTop: 20, clockFade: 30 },
  glen: { name: 'Glen', bg: 'assets/wallpaper-glen.jpg', fg: 'assets/wallpaper-glen-fg.webp', thumb: 'assets/wallpaper-glen-thumb.jpg', clockTop: 13.5, clockFade: 20 },
  mist: { name: 'Mist', bg: 'assets/wallpaper-mist.jpg', fg: 'assets/wallpaper-mist-fg.webp', thumb: 'assets/wallpaper-mist-thumb.jpg', clockTop: 10, clockFade: 20 },
};

export const CLOCK_KEYS = ['clock24', 'clockMini', 'clockScale', 'clockWeight', 'clockStyle', 'clockColor', 'clockCustom', 'clockFade'];
export const SHARED_KEYS = ['searchEngine', 'searchApps', 'searchNewTab', 'searchRemember', 'searchAnywhere', 'searchHints', 'modesOn', 'splitModes', 'showAdvanced', 'brandfetchId', 'weatherLoc', 'builtinClockTop', 'updateCheck'];

export const MODES = [
  {
    id: 'chill', name: 'Chill',
    icon: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM16 10h1.5a2.5 2.5 0 0 1 0 5H16M8 3.5c-.6.8-.6 1.7 0 2.5M12 3.5c-.6.8-.6 1.7 0 2.5"/></svg>',
    defaults: [
      ['YouTube', 'https://www.youtube.com/'],
      ['Netflix', 'https://www.netflix.com/'],
      ['Prime Video', 'https://www.primevideo.com/'],
      ['Spotify', 'https://open.spotify.com/'],
    ],
  },
  {
    id: 'work', name: 'Work',
    icon: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3 12.5h18"/></g></svg>',
    defaults: [
      ['Gmail', 'https://mail.google.com/'],
      ['Calendar', 'https://calendar.google.com/'],
      ['GitHub', 'https://github.com/'],
      ['Notion', 'https://www.notion.so/'],
    ],
  },
];

const uid = () => Math.random().toString(36).slice(2, 10);

export const notesUrl = () => {
  try { return new URL('newtab.html#notes', globalThis.location?.href || 'https://extension.invalid/newtab.html').href; }
  catch { return 'newtab.html#notes'; }
};
export const makeNotesApp = () => ({ id: 'notes_' + Math.random().toString(36).slice(2, 8), name: 'Notes', url: notesUrl(), builtin: 'notes', icon: { kind: 'builtin', source: 'custom' } });

export const activeOf = (st) => st.profiles.find((p) => p.id === st.activeProfile) || st.profiles[0];
export const wallKey = (p) => p?.wallpaper || 'builtin';

export function clockDefaults(id) {
  const b = BUILTINS[id];
  const d = {};
  for (const k of CLOCK_KEYS) d[k] = DEFAULT_SETTINGS[k];
  if (b?.clockFade != null) d.clockFade = b.clockFade;
  return d;
}

export function stashClock(st) {
  const p = st?.profiles && activeOf(st);
  if (!p) return;
  const id = wallKey(p);
  const prev = p.wallClocks?.[id] || {};
  const next = { ...prev };
  for (const k of CLOCK_KEYS) next[k] = st.settings[k];
  if ('showDate' in st.settings) next.showDate = st.settings.showDate;
  else delete next.showDate;
  p.wallClocks = { ...p.wallClocks, [id]: next };
}

export function loadClock(st) {
  const p = activeOf(st);
  if (!p) return;
  const id = wallKey(p);
  const saved = p.wallClocks?.[id];
  const d = clockDefaults(id);
  for (const k of CLOCK_KEYS) st.settings[k] = saved && k in saved ? saved[k] : d[k];
  if (saved && 'showDate' in saved) st.settings.showDate = saved.showDate;
  else delete st.settings.showDate;
}

export function swapSettings(st, from, to) {
  st.modeSettings[from] = { ...st.settings };
  const next = st.modeSettings[to] ? { ...DEFAULT_SETTINGS, ...st.modeSettings[to] } : { ...st.settings };
  for (const k of SHARED_KEYS) next[k] = st.settings[k];
  st.settings = next;
  st.settingsMode = to;
}

export function freshState() {
  return {
    v: 2,
    schema: SCHEMA_VERSION,
    settings: { ...DEFAULT_SETTINGS },
    activeProfile: 'chill',
    profiles: MODES.map((m) => ({
      id: m.id, name: m.name,
      apps: [...m.defaults.map(([name, url]) => ({ id: uid(), name, url, icon: null })), makeNotesApp()],
      shortcuts: [],
      wallpaper: m.id === 'chill' ? 'dusk' : 'builtin',
      ...(m.id === 'chill' ? { wallClocks: { dusk: { ...clockDefaults('dusk') } } } : {}),
    })),
    notesAdded: true,
    prairieDefault: true, duskDefault: true, wxLocSet: true,
  };
}

export function migrate(st) {
  if (st.v >= 2 && MODES.every((m) => st.profiles?.some((p) => p.id === m.id))) return st;
  const old = st.profiles || [];
  const chillApps = old[0]?.apps || [];
  const workApps = old.slice(1).flatMap((p) => p.apps || []);
  const activeIdx = Math.max(0, old.findIndex((p) => p.id === st.activeProfile));
  return {
    ...st,
    v: 2,
    activeProfile: activeIdx === 0 ? 'chill' : 'work',
    profiles: [
      { id: 'chill', name: 'Chill', apps: chillApps, shortcuts: old[0]?.shortcuts || [] },
      { id: 'work', name: 'Work', apps: workApps, shortcuts: old.slice(1).flatMap((p) => p.shortcuts || []) },
    ],
  };
}

export function normalize(st) {
  st = migrate(st);
  st.settings = { ...DEFAULT_SETTINGS, ...st.settings };
  st.modeSettings = st.modeSettings || {};

  if ((st.schema || 0) < SCHEMA_VERSION) {
    if (!st.wxLocSet) {
      if (st.settings.weatherOn && !st.settings.weatherLoc) st.settings.weatherLoc = { auto: true };
      st.wxLocSet = true;
    }
    for (const p of st.profiles) {
      p.apps = p.apps || [];
      if (!st.notesAdded && !p.apps.some((a) => a.builtin === 'notes')) p.apps.push(makeNotesApp());
      if (p.showSearch === undefined) p.showSearch = st.settings.searchOn !== false;
      if (p.showWatch === undefined) p.showWatch = st.settings.watchOn !== false && (p.id !== 'work' || !!st.settings.watchInWork);
    }
    st.notesAdded = true;

    const legacyWall = st.settings.wallpaper;
    for (const p of st.profiles) if (!p.wallpaper) p.wallpaper = legacyWall || 'builtin';
    delete st.settings.wallpaper;

    if (!st.prairieDefault) {
      const chill = st.profiles.find((p) => p.id === 'chill');
      if (chill?.wallpaper === 'builtin') { chill.wallpaper = 'dusk'; if (chill.clock) delete chill.clock.top; }
      st.prairieDefault = true;
    }
    for (const p of st.profiles) if (p.wallpaper === 'prairie') p.wallpaper = 'dusk';
    if (!st.duskDefault) {
      const chill = st.profiles.find((p) => p.id === 'chill');
      if (chill?.wallpaper === 'dusk' && chill.clock?.clockFade == null) chill.clock = { ...chill.clock, clockFade: 30 };
      st.duskDefault = true;
    }
    for (const p of st.profiles) {
      if (!p.wallClocks) {
        const snap = { ...(p.clock || {}) };
        const src = st.settings.splitModes
          ? (p.id === st.activeProfile ? st.settings : st.modeSettings[p.id])
          : (p.id === st.activeProfile ? st.settings : null);
        if (src) for (const k of CLOCK_KEYS) if (k in src) snap[k] = src[k];
        if (src && 'showDate' in src) snap.showDate = src.showDate;
        else if (!st.settings.splitModes && 'showDate' in st.settings) snap.showDate = st.settings.showDate;
        p.wallClocks = Object.keys(snap).length ? { [p.wallpaper || 'builtin']: snap } : {};
      }
      for (const w of p.widgets || []) {
        delete w.shape;
        delete w.hideButtons;
      }
    }
    st.schema = SCHEMA_VERSION;
  }

  const nUrl = notesUrl();
  for (const p of st.profiles) {
    p.apps = p.apps || [];
    p.shortcuts = p.shortcuts || [];
    for (const a of p.apps) if (a.builtin === 'notes') a.url = nUrl;
  }
  if (!st.profiles.some((p) => p.id === st.activeProfile)) st.activeProfile = st.profiles[0]?.id || 'chill';

  st.settings.modesOn = false;
  st.settings.splitModes = false;
  delete st.settings.openSections;
  for (const ms of Object.values(st.modeSettings)) delete ms.openSections;
  loadClock(st);
  return st;
}

/** Validate and sanitize a parsed backup object. Throws if invalid. */
export function validateBackup(raw, isAllowedKey) {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid backup object');
  const st = raw.state;
  if (!st || !Array.isArray(st.profiles) || st.profiles.length === 0) throw new Error('Backup has no profile data');
  const validProfiles = st.profiles.every((p) => p && typeof p.id === 'string' && typeof p.name === 'string' && Array.isArray(p.apps));
  if (!validProfiles) throw new Error('Backup profiles are invalid');
  const cleaned = {};
  for (const [k, v] of Object.entries(raw)) {
    if (isAllowedKey(k)) cleaned[k] = v;
  }
  if (!cleaned.state.profiles.some((p) => p.id === cleaned.state.activeProfile)) {
    cleaned.state.activeProfile = cleaned.state.profiles[0].id;
  }
  return cleaned;
}
