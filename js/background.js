// Pomodoro alarm: a Horizon Tab page only counts down while you can see it, so this service
// worker tells you when a session ends while you're somewhere else.
//
// The saved state is the only source: one chrome alarm per running timer, named after the widget
// and its end time. It never writes the state; the page moves on to the next session itself.
// shortcut: so "start on its own" sessions begin when you're back on a Horizon Tab page; needs
// the state split into separate keys before this worker can safely write it too.

const PREFIX = 'pomo:';

/** Alarm name -> { at, phase, silent } for every running Pomodoro timer in the saved state. */
export function pomoAlarms(state) {
  const out = new Map();
  for (const p of state?.profiles || []) {
    for (const w of p.widgets || []) {
      const run = w.type === 'pomodoro' && w.data?.run;
      if (!run?.running || !run.endsAt) continue;
      out.set(`${PREFIX}${w.id}:${run.endsAt}`, { at: run.endsAt, phase: run.phase, silent: w.data.chime === false });
    }
  }
  return out;
}

const readState = async () => (await chrome.storage.local.get('state')).state;

async function sync() {
  const want = pomoAlarms(await readState());
  const have = new Set((await chrome.alarms.getAll()).map((a) => a.name).filter((n) => n.startsWith(PREFIX)));
  for (const name of have) if (!want.has(name)) chrome.alarms.clear(name);
  // Only future ones: a timer that ended while the browser was closed is old news.
  for (const [name, { at }] of want) if (!have.has(name) && at > Date.now()) chrome.alarms.create(name, { when: at });
}

async function ring(name) {
  // A visible page finishes the session (and chimes) itself: give it a moment to save that.
  await new Promise((r) => setTimeout(r, 1500));
  const timer = pomoAlarms(await readState()).get(name);
  if (!timer) return;
  const focus = timer.phase === 'focus';
  await chrome.notifications.create(name, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('assets/icon128.png'),
    title: focus ? 'Focus session done' : 'Break’s over',
    message: focus ? 'Time for a break.' : 'Ready to focus again?',
    silent: timer.silent, // the widget's Chime switch
  });
}

// Click: back to an open Horizon Tab, or a new one.
async function openTab(name) {
  chrome.notifications.clear(name);
  const page = chrome.runtime.getURL('newtab.html');
  const tab = (await chrome.tabs.query({})).find((t) => t.url?.startsWith(page) || t.url?.startsWith('chrome://newtab'));
  if (!tab) return chrome.tabs.create({});
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
}

if (globalThis.chrome?.alarms) {
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.state) sync(); });
  chrome.runtime.onStartup.addListener(sync); // alarms may not survive a browser restart
  chrome.runtime.onInstalled.addListener(sync);
  chrome.alarms.onAlarm.addListener((a) => { if (a.name.startsWith(PREFIX)) return ring(a.name); });
  chrome.notifications.onClicked.addListener((id) => { if (id.startsWith(PREFIX)) openTab(id); });
}
