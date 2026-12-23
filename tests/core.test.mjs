import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';

import { freshState, migrate, normalize, validateBackup, SCHEMA_VERSION } from '../js/state-schema.js';
import { isDeviceOnlyKey, isRestorableKey } from '../js/store.js';
import { parseIcs, parseSubmissionDays } from '../js/widgets-more.js';
import { unzip } from '../js/unzip.js';
import { compareVersions } from '../js/updates.js';
import { toFeed } from '../js/pinterest.js';
import { score } from '../js/search.js';
import { stripTop } from '../js/updater.js';
import { coverRect } from '../js/clock-scene.js';
import { jiraJql } from '../js/team-widgets.js';
import { pomoAlarms } from '../js/background.js';

function buildZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { name, data, compress = false } of entries) {
    const nameBytes = Buffer.from(name, 'utf8');
    const raw = Buffer.from(data);
    const body = compress ? deflateRawSync(raw) : raw;
    const method = compress ? 8 : 0;

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt32LE(body.length, 18);
    lfh.writeUInt32LE(raw.length, 22);
    lfh.writeUInt16LE(nameBytes.length, 26);
    localParts.push(lfh, nameBytes, body);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt32LE(body.length, 20);
    cdh.writeUInt32LE(raw.length, 24);
    cdh.writeUInt16LE(nameBytes.length, 28);
    cdh.writeUInt32LE(offset, 42);
    centralParts.push(cdh, nameBytes);

    offset += 30 + nameBytes.length + body.length;
  }

  const cd = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);

  const full = Buffer.concat([...localParts, cd, eocd]);
  return full.buffer.slice(full.byteOffset, full.byteOffset + full.byteLength);
}

test('state-schema: freshState, legacy migrate, normalize, and validateBackup', () => {
  const st = freshState();
  assert.equal(st.schema, SCHEMA_VERSION);
  assert.equal(st.settings.dockMagnify, true);
  assert.ok(st.profiles.every((p) => p.apps.some((a) => a.builtin === 'notes') && Array.isArray(p.shortcuts)));

  const legacy = {
    v: 1,
    activeProfile: 'p2',
    profiles: [
      { id: 'p1', name: 'Person 1', apps: [{ id: 'a1', name: 'YT', url: 'https://youtube.com' }], shortcuts: [{ id: 's1', name: 'Docs', url: 'https://docs.new' }] },
      { id: 'p2', name: 'Person 2', apps: [{ id: 'a2', name: 'GH', url: 'https://github.com' }] },
    ],
    settings: { wallpaper: 'glen', clockScale: 110 },
  };
  const mig = migrate(legacy);
  assert.equal(mig.activeProfile, 'work');
  assert.equal(mig.profiles[0].id, 'chill');
  assert.equal(mig.profiles[1].apps[0].id, 'a2');
  assert.equal(mig.profiles[0].shortcuts[0].id, 's1');

  const norm = normalize(mig);
  assert.equal(norm.schema, SCHEMA_VERSION);
  assert.equal(norm.profiles[0].wallpaper, 'glen');
  assert.equal(norm.profiles[1].wallpaper, 'glen');
  assert.deepEqual(norm.profiles[1].shortcuts, []);

  const normDefault = normalize({ v: 1, profiles: [{ id: 'p1', name: 'P1', apps: [] }] });
  assert.equal(normDefault.profiles[0].wallpaper, 'dusk');

  assert.throws(() => validateBackup({ state: { profiles: [] } }, isRestorableKey));
  const ok = validateBackup({
    horizonTab: 1,
    state: { activeProfile: 'missing', profiles: [{ id: 'chill', name: 'Chill', apps: [], shortcuts: [{ id: 's1', name: 'Docs', url: 'https://docs.new' }] }] },
    'icon:1': 'data:image/png;base64,abc',
    'pinterest:auth': { token: 'secret' },
    randomKey: 123,
  }, isRestorableKey);
  assert.equal(ok.state.activeProfile, 'chill');
  assert.equal(ok.state.profiles[0].shortcuts[0].id, 's1');
  assert.equal(ok['icon:1'], 'data:image/png;base64,abc');
  assert.equal(ok['pinterest:auth'], undefined);
  assert.equal(ok.randomKey, undefined);
});

test('store key classification excludes credentials and caches from backups', () => {
  assert.equal(isDeviceOnlyKey('secret:cal'), true);
  assert.equal(isDeviceOnlyKey('cache:gh:octocat'), true);
  assert.equal(isDeviceOnlyKey('gitlab:auth'), true);
  assert.equal(isDeviceOnlyKey('popicons'), true);
  assert.equal(isRestorableKey('state'), true);
  assert.equal(isRestorableKey('notes'), true);
  assert.equal(isRestorableKey('icon:abc'), true);
  assert.equal(isRestorableKey('cache:gh:octocat'), false);
  assert.equal(isDeviceOnlyKey('wx:coords'), true); // your location
});

test('parseIcs: old daily series, moved and cancelled occurrences, last day of month', () => {
  const ev = (...rows) => ['BEGIN:VEVENT', ...rows, 'END:VEVENT'];
  const ics = [
    ...ev('UID:old', 'DTSTART:20200101T090000', 'SUMMARY:Daily', 'RRULE:FREQ=DAILY'),
    ...ev('UID:wk', 'DTSTART:20261207T100000', 'SUMMARY:Weekly', 'RRULE:FREQ=WEEKLY;COUNT=2'),
    ...ev('UID:wk', 'RECURRENCE-ID:20261214T100000', 'DTSTART:20261215T150000', 'SUMMARY:Weekly'),
    ...ev('UID:off', 'DTSTART:20261208T100000', 'SUMMARY:Off', 'STATUS:CANCELLED'),
    ...ev('UID:rent', 'DTSTART:20261130T100000', 'SUMMARY:Rent', 'RRULE:FREQ=MONTHLY;BYMONTHDAY=-1'),
  ].join('\r\n');
  const events = parseIcs(ics, { from: new Date(2026, 11, 1), to: new Date(2026, 11, 31, 23) });
  const days = (t) => events.filter((e) => e.title === t).map((e) => e.start.getDate()).sort((a, b) => a - b);
  assert.equal(days('Daily').length, 31);
  assert.deepEqual(days('Weekly'), [7, 15]);
  assert.deepEqual(days('Off'), []);
  assert.deepEqual(days('Rent'), [31]);
});

test('parseIcs handles single, escaped, and recurring RRULE/EXDATE events', () => {
  const ics = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT',
    'DTSTART:20261207T090000',
    'DTEND:20261207T093000',
    'SUMMARY:Team Standup\\, Core',
    'RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR;COUNT=4',
    'EXDATE:20261209T090000',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'DTSTART;VALUE=DATE:20261210',
    'SUMMARY:All Day Offsite',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  const events = parseIcs(ics, {
    from: new Date(2026, 11, 1),
    to: new Date(2026, 11, 31),
  });
  const standups = events.filter((e) => e.title === 'Team Standup, Core');
  // 4 occurrences (Dec 7 Mon, Dec 9 Wed [excluded], Dec 11 Fri, Dec 14 Mon) => 3 kept
  assert.equal(standups.length, 3);
  assert.deepEqual(standups.map((e) => e.start.getDate()), [7, 11, 14]);
  assert.equal(standups[0].end.getTime() - standups[0].start.getTime(), 30 * 60 * 1000);

  const offsite = events.find((e) => e.title === 'All Day Offsite');
  assert.equal(offsite.allDay, true);
  assert.equal(offsite.start.getDate(), 10);

  const monthly = parseIcs([
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT',
    'DTSTART:20261109T100000',
    'SUMMARY:2nd Monday Sync',
    'RRULE:FREQ=MONTHLY;BYDAY=2MO;COUNT=3',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\n'), { from: new Date(2026, 10, 1), to: new Date(2027, 1, 1) });
  assert.deepEqual(monthly.map((e) => `${e.start.getMonth() + 1}-${e.start.getDate()}`), ['11-9', '12-14', '1-11']);
});

test('updater stripTop removes common wrapper folder', () => {
  const m = stripTop(new Map([['HorizonTab/manifest.json', new Uint8Array([1])], ['HorizonTab/js/app.js', new Uint8Array([2])]]));
  assert.deepEqual([...m.keys()], ['manifest.json', 'js/app.js']);
});

test('clock-scene coverRect computes cover scale and 42% vertical offset', () => {
  const r = coverRect(1000, 1000, 1600, 900);
  assert.equal(r.w, 1600);
  assert.equal(r.h, 1600);
  assert.equal(r.x, 0);
  assert.equal(r.y, (900 - 1600) * 0.42);
});

test('unzip unpacks both stored and deflate entries', async () => {
  const buf = buildZip([
    { name: 'HorizonTab/manifest.json', data: '{"name":"Horizon Tab"}', compress: false },
    { name: 'HorizonTab/js/hello.js', data: 'export const x = 42;\n'.repeat(10), compress: true },
  ]);
  const files = await unzip(buf);
  assert.equal(files.size, 2);
  assert.equal(new TextDecoder().decode(files.get('HorizonTab/manifest.json')), '{"name":"Horizon Tab"}');
  assert.equal(new TextDecoder().decode(files.get('HorizonTab/js/hello.js')), 'export const x = 42;\n'.repeat(10));
});

test('compareVersions handles v-prefixes and multi-segment versions', () => {
  assert.equal(compareVersions('v1', '1.0.0'), 0);
  assert.ok(compareVersions('1.2.0', '1.1.9') > 0);
  assert.ok(compareVersions('1.0.0', '1.0.1') < 0);
});

test('toFeed parses Pinterest users, boards, and rejects non-feed paths', () => {
  assert.deepEqual(toFeed('@design'), { feed: 'https://www.pinterest.com/design/feed.rss', label: '@design' });
  assert.deepEqual(toFeed('https://www.pinterest.com/alex/cool%20ideas/'), {
    feed: 'https://www.pinterest.com/alex/cool%20ideas.rss',
    label: 'alex/cool ideas',
  });
  assert.equal(toFeed('https://www.pinterest.com/pin/12345/'), null);
});

test('search score ranks exact, prefix, word, and acronym matches', () => {
  const pv = { name: 'Prime Video', url: 'https://www.primevideo.com/' };
  const yt = { name: 'YouTube', url: 'https://www.youtube.com/' };
  assert.ok(score(pv, 'prime video') === 100);
  assert.ok(score(pv, 'pv') > 0);
  assert.ok(score(yt, 'you') > score(pv, 'you'));
  assert.equal(score(yt, 'zzz'), 0);
});

test('jiraJql builds filtered queries and respects custom ORDER BY', () => {
  assert.equal(
    jiraJql({ view: 'mine', projects: 'app, web', hideDone: true, sort: 'priority' }),
    '(assignee = currentUser()) AND project in (APP, WEB) AND statusCategory != Done ORDER BY priority DESC, updated DESC',
  );
  assert.equal(
    jiraJql({ view: 'jql', jql: 'labels = ui ORDER BY created ASC', hideDone: false }),
    '(labels = ui) ORDER BY created ASC',
  );
});

test('parseSubmissionDays aggregates UTC day counts from LeetCode calendar JSON', () => {
  const map = parseSubmissionDays('{"1704067200":2,"1704070800":3,"1704153600":1}');
  assert.equal(map.get('2024-01-01'), 5);
  assert.equal(map.get('2024-01-02'), 1);
});

test('toFeed survives a stray % in a board link', () => {
  assert.equal(toFeed('someone/100%')?.label, 'someone/100%');
});

test('pomoAlarms: one alarm per running timer, gone once paused or finished', () => {
  const pomo = (id, run, data = {}) => ({ id, type: 'pomodoro', data: { ...data, run } });
  const state = { profiles: [
    { widgets: [pomo('a', { running: true, endsAt: 500, phase: 'focus' }), pomo('b', { running: false, endsAt: 500, phase: 'focus' }), { id: 'c', type: 'todo', data: {} }] },
    { widgets: [pomo('d', { running: true, endsAt: 900, phase: 'short' }, { chime: false })] },
    {},
  ] };
  assert.deepEqual([...pomoAlarms(state)], [
    ['pomo:a:500', { at: 500, phase: 'focus', silent: false }],
    ['pomo:d:900', { at: 900, phase: 'short', silent: true }],
  ]);
  assert.equal(pomoAlarms(undefined).size, 0);
});
