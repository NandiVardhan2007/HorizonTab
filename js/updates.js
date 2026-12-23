// "A new version is out": once a day Horizon Tab asks GitHub for the latest release and, when it's
// newer than the version installed, the new tab shows a small notice with What's new and Download.
// It can only tell you: an extension loaded with "Load unpacked" isn't updated by the browser.
//
// The only request is to api.github.com (public, no sign-in), and it sends nothing about you.
// Versions compare by their numbers: manifest "1.0.0" vs a release tagged "v1" or "v1.0.0".
import * as store from './store.js';
import { note } from './quiet-errors.js';

export const REPO = 'NandiVardhan2007/HorizonTab';
const API = `https://api.github.com/repos/${REPO}/releases/latest`;
const KEY = 'upd:last';            // { at, latest } — the last check, so it runs once a day
const DISMISSED = 'upd:dismissed'; // the version whose notice you closed
const DAY = 24 * 60 * 60 * 1000;

/** The installed version, from the manifest. */
export async function currentVersion() {
  try { if (globalThis.chrome?.runtime?.getManifest) return chrome.runtime.getManifest().version; } catch { /* not an extension page */ }
  try { return (await (await fetch('manifest.json', { cache: 'no-store' })).json()).version; } catch { return '0'; }
}

const parts = (v) => String(v || '').replace(/^v/i, '').split(/[.-]/).map((n) => parseInt(n, 10) || 0);
/** > 0 when a is newer than b. "v1" equals "1.0.0". */
export function compareVersions(a, b) {
  const x = parts(a), y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length, 3); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d;
  }
  return 0;
}

async function latestRelease() {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10000);
  try {
    const r = await fetch(API, { headers: { Accept: 'application/vnd.github+json' }, credentials: 'omit', cache: 'no-store', signal: ctrl.signal });
    if (!r.ok) throw new Error('GitHub releases ' + r.status);
    const j = await r.json();
    const zip = (j.assets || []).find((a) => /\.zip$/i.test(a.name))?.browser_download_url;
    return { version: String(j.tag_name || '').replace(/^v/i, ''), title: j.name || j.tag_name, notes: j.html_url, download: zip || j.html_url, at: Date.now() };
  } finally {
    clearTimeout(t);
  }
}

/**
 * The newer release, or null when you're up to date (or it's switched off / dismissed).
 * Asks GitHub at most once a day unless force is set (Settings → About → Check now).
 */
export async function checkForUpdate({ force = false, ignoreDismissed = false } = {}) {
  try { if (!force && globalThis.chrome?.runtime?.getManifest?.().update_url) return null; } catch { /* ignore */ }
  const got = await store.get([KEY, DISMISSED]);
  let latest = got[KEY]?.latest || null;
  if (force || !got[KEY] || Date.now() - got[KEY].at > DAY) {
    try {
      latest = await latestRelease();
      await store.set({ [KEY]: { at: Date.now(), latest } });
    } catch (e) {
      note('update check failed', e);
      await store.set({ [KEY]: { at: Date.now(), latest } }); // still once a day, not on every new tab
      if (force) throw e;
    }
  }
  if (!latest?.version) return null;
  const mine = await currentVersion();
  if (compareVersions(latest.version, mine) <= 0) return null;
  if (!ignoreDismissed && got[DISMISSED] === latest.version) return null;
  return latest;
}

export const dismissUpdate = (version) => store.set({ [DISMISSED]: version });
