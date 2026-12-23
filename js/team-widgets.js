// Team widgets: GitLab and Jira.
//
// Both follow the other widgets: a `connect` step in the widget's Settings panel, compact settings,
// sizes 2×4 / 4×2 / 4×4, and an own "Default" theme. Sign-in details are kept under
// 'gitlab:auth' and 'jira:auth' in this browser's storage only (left out of backups);
// every widget of that kind shares them.
import * as store from './store.js';

const I = {
  gitlab: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#E24329" d="M22.645 13.713 21.37 9.79l-2.53-7.79a.437.437 0 0 0-.832 0l-2.53 7.79H8.522l-2.53-7.79a.437.437 0 0 0-.832 0L2.63 9.79l-1.275 3.923a.875.875 0 0 0 .318.978L12 22.195l10.327-7.504a.875.875 0 0 0 .318-.978Z"/><path fill="#FC6D26" d="M12 22.195 15.478 9.79H8.522L12 22.195Z"/><path fill="#FCA326" d="M12 22.195 8.522 9.79H2.63L12 22.195Z"/><path fill="#FCA326" d="M12 22.195 21.37 9.79h-5.892L12 22.195Z"/></svg>',
  jira: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#2684FF" d="M11.53 2c0 2.4 1.97 4.35 4.35 4.35h1.78v1.7c0 2.4 1.94 4.34 4.34 4.35V2.84A.84.84 0 0 0 21.16 2h-9.63Z"/><path fill="#2684FF" opacity=".82" d="M6.77 6.8a4.362 4.362 0 0 0 4.34 4.34h1.8v1.72a4.362 4.362 0 0 0 4.34 4.34V7.63a.84.84 0 0 0-.83-.83H6.77Z"/><path fill="#0052CC" d="M2 11.6c0 2.4 1.95 4.34 4.35 4.35h1.78v1.72C8.13 20.07 10.07 22 12.47 22v-9.57a.84.84 0 0 0-.84-.83H2Z"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 0 0-14.6-4.5L4 8M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.6 4.5L20 16M20 20v-4h-4"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
};

/* ---------------- shared bits ---------------- */

const getAuth = async (k) => (await store.get(k))[k] || null;
const setAuth = (k, v) => (v ? store.set({ [k]: v }) : store.remove(k));
const memo = new Map(); // widget id -> { at, items, key } so a redraw is instant
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function ago(iso) {
  const t = Date.parse(iso);
  if (!t) return '';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 60) return `${Math.max(1, m)}m`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h`;
  const d = Math.round(h / 24);
  return d < 45 ? `${d}d` : new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
function dueText(day) {
  if (!day) return null;
  // Whole days between today and the due day (by calendar date, not hours).
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const days = Math.round((new Date(day + 'T00:00') - t) / 86400000);
  const text = days < 0 ? `${-days}d overdue` : days === 0 ? 'Due today' : days === 1 ? 'Due tomorrow' : `Due ${new Date(day + 'T12:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
  return { text, late: days < 0, soon: days >= 0 && days <= 2 };
}

/**
 * The list both widgets draw: a header (icon, title, count, refresh, optional +), then rows.
 * row: { url, title, ref, sub, time, mark: {cls, title}, badges: [{text, cls}], group }
 */
function listShell(body, { icon, onRefresh, onCreate, createLabel }) {
  body.innerHTML = `
    <div class="tw">
      <div class="tw-head">
        <span class="tw-icon">${icon}</span><b class="tw-title"></b><span class="tw-count"></span>
        ${onCreate ? `<button type="button" class="tw-btn tw-new" aria-label="${esc(createLabel)}" title="${esc(createLabel)}">${I.plus}</button>` : ''}
        <button type="button" class="tw-btn tw-refresh" aria-label="Refresh" title="Refresh">${I.refresh}</button>
      </div>
      <ul class="tw-list"></ul>
      <div class="tw-msg" hidden></div>
    </div>`;
  const $ = (s) => body.querySelector(s);
  $('.tw-refresh').addEventListener('click', () => { $('.tw-refresh').classList.add('spin'); onRefresh(); });
  $('.tw-new')?.addEventListener('click', onCreate);
  return {
    title: (t) => { $('.tw-title').textContent = t; },
    busy: (on) => { $('.tw-refresh').classList.toggle('spin', on); },
    message(text, action, onAction) {
      $('.tw-list').hidden = true;
      const m = $('.tw-msg');
      m.hidden = false;
      m.innerHTML = `<p></p>${action ? '<button type="button"></button>' : ''}`;
      m.querySelector('p').textContent = text;
      if (action) { const b = m.querySelector('button'); b.textContent = action; b.addEventListener('click', onAction); }
      $('.tw-count').textContent = '';
    },
    rows(rows, { emptyText, fan }) {
      $('.tw-msg').hidden = true;
      const list = $('.tw-list');
      list.hidden = false;
      $('.tw-count').textContent = rows.length ? String(rows.length) : '';
      if (!rows.length) { this.message(emptyText); return; }
      let last = null;
      list.replaceChildren(...rows.flatMap((r, i) => {
        const out = [];
        if (r.group && r.group !== last) {
          const h = document.createElement('li');
          h.className = 'tw-group';
          h.textContent = r.group;
          out.push(h);
          last = r.group;
        }
        const li = document.createElement('li');
        li.innerHTML = `<a class="tw-row" target="_blank" rel="noopener">
          <i class="tw-mark ${esc(r.mark?.cls || '')}" title="${esc(r.mark?.title || '')}"></i>
          <span class="tw-main"><span class="tw-top"><b></b></span><span class="tw-meta"><span class="tw-sub"></span></span></span>
          <span class="tw-side"></span></a>`;
        const a = li.querySelector('a');
        a.href = r.url;
        a.title = r.title;
        li.querySelector('b').textContent = r.title;
        const sub = [r.ref, r.sub].filter(Boolean).join(' · ');
        li.querySelector('.tw-sub').textContent = sub;
        const side = li.querySelector('.tw-side');
        const meta = li.querySelector('.tw-meta');
        for (const bd of r.badges || []) {
          if (!bd?.text) continue;
          const s = document.createElement('span');
          s.className = 'tw-badge ' + (bd.cls || '');
          s.textContent = bd.text;
          if (bd.title) s.title = bd.title;
          meta.append(s); // badges sit on the second line, so the title gets the full width
        }
        if (r.time) { const t = document.createElement('time'); t.textContent = r.time; side.append(t); }
        if (fan) a.style.animationDelay = `${Math.min(i, 10) * 35}ms`;
        a.classList.toggle('fan', !!fan);
        out.push(li);
        return out;
      }));
    },
  };
}

// Shared machinery: load (cached), refresh on a timer, redraw when sign-in changes.
function runList(body, w, api, ui, { authKey, load, render }) {
  const d = w.data;
  let first = true;
  async function go(force = false) {
    const auth = await getAuth(authKey);
    if (!body.isConnected && !first) return;
    if (!auth) return ui.message('Not connected yet.', 'Connect', () => api.connect?.());
    const key = JSON.stringify(d);
    const hit = memo.get(w.id);
    if (hit && hit.key === key) { render(hit.items, auth, false); if (!force && Date.now() - hit.at < 60000) return; }
    ui.busy(true);
    try {
      const items = await load(auth, d);
      memo.set(w.id, { at: Date.now(), items, key });
      if (body.isConnected || first) render(items, auth, !hit);
    } catch (e) {
      if (body.isConnected || first) {
        if (e.status === 401 || e.status === 403) ui.message('The sign-in was refused. The token may have expired.', 'Reconnect', () => api.connect?.());
        else ui.message(e.message || 'Couldn’t load right now.', 'Try again', () => go(true));
      }
    } finally {
      ui.busy(false);
      first = false;
    }
  }
  const every = Math.max(5, d.every || 15) * 60000;
  const timer = setInterval(() => { if (!body.isConnected) return clearInterval(timer); go(true); }, every);
  const force = !!w._force; delete w._force;
  go(force);
  return go;
}

const refreshEvery = (w) => ({ label: 'Refresh every', choice: [['5', '5m'], ['15', '15m'], ['30', '30m']], get: () => String(w.data.every || 15), set: (v) => { w.data.every = +v; } });

/* ================= GitLab ================= */

async function gl(auth, path) {
  const res = await fetch(`${auth.host}/api/v4${path}`, { headers: { 'PRIVATE-TOKEN': auth.token } });
  if (!res.ok) {
    const e = new Error(res.status === 404 ? 'Not found. Check the project path.' : `GitLab said ${res.status}`);
    e.status = res.status;
    throw e;
  }
  return res.json();
}
const glHost = (s) => {
  s = String(s || '').trim() || 'https://gitlab.com';
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  try { const u = new URL(s); return u.origin; } catch { return null; }
};
// "group/project", or a project URL → "group/project"
const glProject = (s, host) => {
  s = String(s || '').trim();
  if (!s) return '';
  try { if (/^https?:/i.test(s)) s = new URL(s).pathname; } catch { /* keep */ }
  return s.replace(/^\/+|\/+$/g, '').replace(/\/-\/.*$/, '').replace(new RegExp(`^${(host || '').replace(/^https?:\/\//, '')}/`), '');
};

const GL_VIEWS = [
  ['review', 'To review'], ['mine', 'My MRs'], ['assigned', 'Assigned MRs'],
  ['issues', 'Issues'], ['todos', 'To-dos'], ['pipelines', 'Pipelines'],
];
const TODO_WHY = {
  review_requested: 'Review requested', assigned: 'Assigned', mentioned: 'Mentioned', directly_addressed: 'Mentioned',
  approval_required: 'Approval needed', build_failed: 'Pipeline failed', marked: 'To-do', unmergeable: 'Can’t merge', merge_train_removed: 'Removed from train',
};

async function glLoad(auth, d) {
  const me = auth.user.username;
  const proj = glProject(d.project, auth.host);
  const base = proj ? `/projects/${encodeURIComponent(proj)}` : '';
  const q = new URLSearchParams({ state: 'opened', order_by: 'updated_at', sort: 'desc', per_page: '30' });
  if (d.labels?.trim()) q.set('labels', d.labels.trim());
  const view = d.view || 'review';
  if (view === 'pipelines') {
    if (!proj) { const e = new Error('Pick a project in settings to see its pipelines.'); e.needsProject = true; throw e; }
    const p = new URLSearchParams({ per_page: '20', order_by: 'updated_at', sort: 'desc' });
    if (d.branch?.trim()) p.set('ref', d.branch.trim());
    if (d.mineOnly) p.set('username', me);
    return (await gl(auth, `${base}/pipelines?${p}`)).map((x) => ({ kind: 'pipeline', ...x }));
  }
  if (view === 'todos') {
    const t = new URLSearchParams({ state: 'pending', per_page: '30' });
    if (proj) {
      const pj = await gl(auth, base);
      t.set('project_id', String(pj.id));
    }
    return (await gl(auth, `/todos?${t}`)).map((x) => ({ kind: 'todo', ...x }));
  }
  if (view === 'issues') {
    if (!proj) q.set('scope', 'all');
    q.set('assignee_username', me);
    return (await gl(auth, `${base}/issues?${q}`)).map((x) => ({ kind: 'issue', ...x }));
  }
  if (!proj) q.set('scope', 'all');
  if (view === 'review') q.set('reviewer_username', me);
  if (view === 'mine') q.set('author_username', me);
  if (view === 'assigned') q.set('assignee_username', me);
  if (d.hideDrafts) q.set('wip', 'no');
  return (await gl(auth, `${base}/merge_requests?${q}`)).map((x) => ({ kind: 'mr', ...x }));
}

function glRows(items, d) {
  const show = (k) => d[k] !== false;
  const projOf = (ref) => String(ref || '').replace(/[!#].*$/, '').split('/').pop();
  return items.map((x) => {
    if (x.kind === 'pipeline') {
      const ok = { success: 'ok', failed: 'bad', running: 'run', pending: 'wait', canceled: 'off', skipped: 'off', manual: 'wait', created: 'wait' }[x.status] || 'off';
      return {
        url: x.web_url, title: x.ref, ref: `#${x.id}`, sub: show('showAuthor') && x.user?.name ? x.user.name : '',
        time: show('showTime') ? ago(x.updated_at || x.created_at) : '',
        mark: { cls: 'pipe ' + ok, title: x.status },
        badges: [{ text: x.status, cls: 'st-' + ok }],
      };
    }
    if (x.kind === 'todo') {
      const t = x.target || {};
      return {
        url: x.target_url, title: t.title || x.body || 'To-do', ref: t.iid ? `${x.target_type === 'MergeRequest' ? '!' : '#'}${t.iid}` : '',
        sub: [show('showProject') && x.project?.name, show('showAuthor') && x.author?.name].filter(Boolean).join(' · '),
        time: show('showTime') ? ago(x.created_at) : '',
        mark: { cls: x.target_type === 'MergeRequest' ? 'mr' : 'issue', title: x.target_type },
        badges: [{ text: TODO_WHY[x.action_name] || x.action_name, cls: x.action_name === 'build_failed' ? 'st-bad' : 'st-info' }],
      };
    }
    const labels = show('showLabels') && x.labels?.length ? [{ text: x.labels[0] + (x.labels.length > 1 ? ` +${x.labels.length - 1}` : ''), cls: 'label', title: x.labels.join(', ') }] : [];
    if (x.kind === 'issue') {
      const due = dueText(x.due_date);
      return {
        url: x.web_url, title: x.title, ref: `#${x.iid}`,
        sub: [show('showProject') && projOf(x.references?.full), show('showAuthor') && x.author?.name, x.milestone?.title].filter(Boolean).join(' · '),
        time: show('showTime') ? ago(x.updated_at) : '',
        mark: { cls: 'issue', title: 'Issue' },
        badges: [due && { text: due.text, cls: due.late ? 'st-bad' : due.soon ? 'st-warn' : '' }, ...labels],
      };
    }
    return {
      url: x.web_url, title: x.title, ref: `!${x.iid}`,
      sub: [show('showProject') && projOf(x.references?.full), show('showAuthor') && x.author?.name].filter(Boolean).join(' · '),
      time: show('showTime') ? ago(x.updated_at) : '',
      mark: { cls: 'mr' + (x.draft ? ' draft' : ''), title: x.draft ? 'Draft merge request' : 'Merge request' },
      badges: [
        x.draft && { text: 'Draft', cls: 'st-off' },
        x.has_conflicts && { text: 'Conflicts', cls: 'st-bad' },
        x.user_notes_count && { text: `💬 ${x.user_notes_count}`, cls: '', title: `${x.user_notes_count} comments` },
        ...labels,
      ],
    };
  });
}

export const teamWidgets = {
  gitlab: {
    name: 'GitLab',
    description: 'Merge requests waiting for your review, your own MRs, issues, to-dos and pipelines.',
    icon: I.gitlab,
    hideName: true,
    theme: {}, // its own look ("Default"): dark with an orange accent
    size: '4x2',
    sizes: ['2x4', '4x2', '4x4'],
    create: () => ({ view: 'review' }),
    mount(body, w, api) {
      const d = w.data;
      let go;
      const ui = listShell(body, {
        icon: I.gitlab,
        onRefresh: () => go?.(true),
      });
      ui.title((GL_VIEWS.find(([v]) => v === (d.view || 'review')) || GL_VIEWS[0])[1]);
      go = runList(body, w, api, ui, {
        authKey: 'gitlab:auth',
        load: async (auth, data) => {
          try { return await glLoad(auth, data); } catch (e) {
            if (e.needsProject) { ui.message(e.message, 'Settings', () => api.openSettings?.()); return []; }
            throw e;
          }
        },
        render: (items, _auth, fan) => {
          if (!items.length && (d.view === 'pipelines') && !glProject(d.project)) return;
          ui.rows(glRows(items, d), { fan, emptyText: {
            review: 'Nothing waiting for your review. 🎉', mine: 'You have no open merge requests.', assigned: 'No merge requests assigned to you.',
            issues: 'No open issues assigned to you.', todos: 'All caught up: no to-dos.', pipelines: 'No pipelines yet.',
          }[d.view || 'review'] });
        },
      });
    },
    connect: {
      title: 'Connect GitLab',
      render(box, w, { done, close }) {
        getAuth('gitlab:auth').then((auth) => {
          box.innerHTML = `
            <ol class="wcn-steps">
              <li>In GitLab, open <b>Preferences → Access tokens</b> and add a token with the <b>read_api</b> scope.</li>
              <li>Paste it below. For a company GitLab, change the address too.</li>
            </ol>
            <input class="w-input wcn-input tw-host" type="text" placeholder="https://gitlab.com" aria-label="GitLab address" spellcheck="false" autocapitalize="off">
            <input class="w-input wcn-input tw-token" type="password" placeholder="Personal access token" aria-label="Personal access token" autocomplete="off" style="margin-top:8px">
            <p class="wcn-hint">${auth ? `Connected as @${esc(auth.user.username)}. ` : ''}The token stays in this browser and isn’t included in backups.</p>
            <div class="wcn-actions">
              ${auth ? '<button type="button" class="btn danger-ghost wcn-off">Disconnect</button>' : ''}
              <span></span>
              <button type="button" class="btn ghost wcn-cancel">Cancel</button>
              <button type="button" class="btn primary wcn-go">${auth ? 'Save' : 'Connect'}</button>
            </div>`;
          const host = box.querySelector('.tw-host'), token = box.querySelector('.tw-token'), hint = box.querySelector('.wcn-hint'), go = box.querySelector('.wcn-go');
          host.value = auth?.host || 'https://gitlab.com';
          setTimeout(() => token.focus(), 50);
          const submit = async () => {
            const h = glHost(host.value);
            const t = token.value.trim() || (h === auth?.host ? auth.token : ''); // a saved token only goes to its own server
            if (!h) { hint.textContent = 'That address doesn’t look right.'; hint.classList.add('err'); return; }
            if (!t) { hint.textContent = 'Paste your access token.'; hint.classList.add('err'); return; }
            go.disabled = true; go.textContent = 'Checking…';
            try {
              const user = await gl({ host: h, token: t }, '/user');
              await setAuth('gitlab:auth', { host: h, token: t, user: { username: user.username, name: user.name, id: user.id } });
              memo.clear();
              done();
            } catch (e) {
              go.disabled = false; go.textContent = auth ? 'Save' : 'Connect';
              hint.textContent = e.status === 401 ? 'GitLab didn’t accept that token. It needs the read_api scope.' : `Couldn’t reach GitLab: ${e.message}`;
              hint.classList.add('err');
            }
          };
          go.addEventListener('click', submit);
          token.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
          box.querySelector('.wcn-cancel').addEventListener('click', close);
          box.querySelector('.wcn-off')?.addEventListener('click', async () => { await setAuth('gitlab:auth', null); memo.clear(); done(); });
        });
      },
    },
    chips: (w) => [
      { label: 'Project', get: () => w.data.showProject !== false, set: (v) => { w.data.showProject = v; } },
      { label: 'Author', get: () => w.data.showAuthor !== false, set: (v) => { w.data.showAuthor = v; } },
      { label: 'Labels', get: () => w.data.showLabels !== false, set: (v) => { w.data.showLabels = v; } },
      { label: 'Time', get: () => w.data.showTime !== false, set: (v) => { w.data.showTime = v; } },
    ],
    settings: (w) => {
      const d = w.data, view = d.view || 'review';
      const mr = ['review', 'mine', 'assigned'].includes(view);
      return [
        { label: 'Show', choice: GL_VIEWS.slice(0, 3), redraw: true, get: () => (['review', 'mine', 'assigned'].includes(view) ? view : ''), set: (v) => { d.view = v; } },
        { label: 'Or', choice: GL_VIEWS.slice(3), redraw: true, get: () => (!mr ? view : ''), set: (v) => { d.view = v; } },
        {
          label: 'Project', text: true, placeholder: view === 'pipelines' ? 'group/project (needed)' : 'All projects',
          hint: 'A path like team/app, or paste the project’s link', get: () => d.project, set: (v) => { d.project = v; },
        },
        ...(view === 'pipelines' ? [
          { label: 'Branch', text: true, placeholder: 'All branches', get: () => d.branch, set: (v) => { d.branch = v; } },
          { label: 'Only pipelines I started', get: () => !!d.mineOnly, set: (v) => { d.mineOnly = v; } },
        ] : []),
        ...(view !== 'pipelines' && view !== 'todos' ? [{ label: 'Labels', text: true, placeholder: 'Any label', hint: 'Comma-separated, e.g. bug,frontend', get: () => d.labels, set: (v) => { d.labels = v; } }] : []),
        ...(mr ? [{ label: 'Hide drafts', get: () => !!d.hideDrafts, set: (v) => { d.hideDrafts = v; } }] : []),
        refreshEvery(w),
        {
          actions: [
            { label: 'Refresh now', run: () => { memo.delete(w.id); w._force = true; } },
            { label: 'Open GitLab', run: async () => { const a = await getAuth('gitlab:auth'); open(a?.host || 'https://gitlab.com', '_blank', 'noopener'); } },
          ],
        },
      ];
    },
  },

  /* ================= Jira ================= */
  jira: {
    name: 'Jira',
    description: 'Your issues, your sprint or the team’s sprint, with status, priority and due dates.',
    icon: I.jira,
    hideName: true,
    theme: {}, // its own look ("Default"): white with Jira blue
    size: '4x2',
    sizes: ['2x4', '4x2', '4x4'],
    create: () => ({ view: 'mine', hideDone: true }),
    mount(body, w, api) {
      const d = w.data;
      let go;
      const ui = listShell(body, {
        icon: I.jira,
        onRefresh: () => go?.(true),
        createLabel: 'Create issue',
        onCreate: async () => { const a = await getAuth('jira:auth'); if (a) open(`${a.site}/secure/CreateIssue!default.jspa`, '_blank', 'noopener'); else api.connect?.(); },
      });
      ui.title((JIRA_VIEWS.find(([v]) => v === (d.view || 'mine')) || JIRA_VIEWS[0])[1]);
      go = runList(body, w, api, ui, {
        authKey: 'jira:auth',
        load: jiraLoad,
        render: (items, auth, fan) => ui.rows(jiraRows(items, d, auth), { fan, emptyText: d.hideDone !== false ? 'Nothing open here. 🎉' : 'No issues found.' }),
      });
    },
    connect: {
      title: 'Connect Jira',
      render(box, w, { done, close }) {
        getAuth('jira:auth').then((auth) => {
          box.innerHTML = `
            <ol class="wcn-steps">
              <li>Your Jira address, like <b>your-team.atlassian.net</b>.</li>
              <li>The email you sign in to Jira with.</li>
              <li>An API token from <a href="https://id.atlassian.com/manage-profile/security/api-tokens" target="_blank" rel="noopener">id.atlassian.com → Security → API tokens</a>.</li>
            </ol>
            <input class="w-input wcn-input tw-site" type="text" placeholder="your-team.atlassian.net" aria-label="Jira address" spellcheck="false" autocapitalize="off">
            <input class="w-input wcn-input tw-email" type="email" placeholder="you@company.com" aria-label="Email" style="margin-top:8px">
            <input class="w-input wcn-input tw-token" type="password" placeholder="API token" aria-label="API token" autocomplete="off" style="margin-top:8px">
            <p class="wcn-hint">${auth ? `Connected as ${esc(auth.me.displayName)}. ` : ''}The token stays in this browser and isn’t included in backups.</p>
            <div class="wcn-actions">
              ${auth ? '<button type="button" class="btn danger-ghost wcn-off">Disconnect</button>' : ''}
              <span></span>
              <button type="button" class="btn ghost wcn-cancel">Cancel</button>
              <button type="button" class="btn primary wcn-go">${auth ? 'Save' : 'Connect'}</button>
            </div>`;
          const site = box.querySelector('.tw-site'), email = box.querySelector('.tw-email'), token = box.querySelector('.tw-token');
          const hint = box.querySelector('.wcn-hint'), go = box.querySelector('.wcn-go');
          site.value = auth?.site?.replace(/^https:\/\//, '') || '';
          email.value = auth?.email || '';
          setTimeout(() => (auth ? token : site).focus(), 50);
          const submit = async () => {
            let s = site.value.trim();
            if (s && !/^https?:\/\//i.test(s)) s = 'https://' + s;
            let origin = null;
            try { origin = new URL(s).origin; } catch { /* below */ }
            const e = email.value.trim(), t = token.value.trim() || (origin === auth?.site ? auth.token : ''); // a saved token only goes to its own site
            const fail = (m) => { hint.textContent = m; hint.classList.add('err'); };
            if (!origin) return fail('Add your Jira address.');
            if (!e.includes('@')) return fail('Add the email you use for Jira.');
            if (!t) return fail('Paste your API token.');
            go.disabled = true; go.textContent = 'Checking…';
            try {
              const me = await jira({ site: origin, email: e, token: t }, '/rest/api/3/myself');
              await setAuth('jira:auth', { site: origin, email: e, token: t, me: { accountId: me.accountId, displayName: me.displayName } });
              memo.clear();
              done();
            } catch (err) {
              go.disabled = false; go.textContent = auth ? 'Save' : 'Connect';
              fail(err.status === 401 ? 'Jira didn’t accept that email and token.' : `Couldn’t reach Jira: ${err.message}`);
            }
          };
          go.addEventListener('click', submit);
          token.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') submit(); });
          box.querySelector('.wcn-cancel').addEventListener('click', close);
          box.querySelector('.wcn-off')?.addEventListener('click', async () => { await setAuth('jira:auth', null); memo.clear(); done(); });
        });
      },
    },
    chips: (w) => [
      { label: 'Status', get: () => w.data.showStatus !== false, set: (v) => { w.data.showStatus = v; } },
      { label: 'Priority', get: () => w.data.showPriority !== false, set: (v) => { w.data.showPriority = v; } },
      { label: 'Due date', get: () => w.data.showDue !== false, set: (v) => { w.data.showDue = v; } },
      { label: 'Assignee', title: 'Who has it (useful in the team’s sprint)', get: () => w.data.showAssignee !== false, set: (v) => { w.data.showAssignee = v; } },
    ],
    settings: (w) => {
      const d = w.data, view = d.view || 'mine';
      return [
        { label: 'Show', choice: JIRA_VIEWS.slice(0, 3), redraw: true, get: () => (JIRA_VIEWS.slice(0, 3).some(([v]) => v === view) ? view : ''), set: (v) => { d.view = v; } },
        { label: 'Or', choice: JIRA_VIEWS.slice(3), redraw: true, get: () => (JIRA_VIEWS.slice(3).some(([v]) => v === view) ? view : ''), set: (v) => { d.view = v; } },
        ...(view === 'jql' ? [{ label: 'JQL', text: true, placeholder: 'project = APP AND labels = ui', hint: 'Any Jira search. Leave out ORDER BY to use Sort below.', get: () => d.jql, set: (v) => { d.jql = v; } }] : []),
        { label: 'Projects', text: true, placeholder: 'All projects', hint: 'Project keys, comma-separated, e.g. APP, WEB', get: () => d.projects, set: (v) => { d.projects = v; } },
        { label: 'Sort', choice: [['updated', 'Updated'], ['priority', 'Priority'], ['due', 'Due']], get: () => d.sort || 'updated', set: (v) => { d.sort = v; } },
        { label: 'Hide done issues', get: () => d.hideDone !== false, set: (v) => { d.hideDone = v; } },
        { label: 'Group by status', hint: 'To do, In progress, Done', get: () => !!d.group, set: (v) => { d.group = v; } },
        refreshEvery(w),
        {
          actions: [
            { label: 'Refresh now', run: () => { memo.delete(w.id); w._force = true; } },
            { label: 'Open Jira', run: async () => { const a = await getAuth('jira:auth'); if (a) open(`${a.site}/jira/your-work`, '_blank', 'noopener'); } },
          ],
        },
      ];
    },
  },
};

/* ---------------- Jira helpers ---------------- */

const JIRA_VIEWS = [
  ['mine', 'My issues'], ['sprint', 'My sprint'], ['team', 'Team sprint'],
  ['reported', 'Reported'], ['watching', 'Watching'], ['jql', 'Custom'],
];

async function jira(auth, path) {
  const res = await fetch(auth.site + path, {
    headers: { Authorization: 'Basic ' + btoa(`${auth.email}:${auth.token}`), Accept: 'application/json', 'X-Atlassian-Token': 'no-check' },
  });
  if (!res.ok) {
    let msg = `Jira said ${res.status}`;
    try { const j = await res.json(); msg = j.errorMessages?.[0] || msg; } catch { /* keep */ }
    const e = new Error(msg);
    e.status = res.status;
    throw e;
  }
  return res.json();
}

export function jiraJql(d) {
  const view = d.view || 'mine';
  const base = {
    mine: 'assignee = currentUser()',
    sprint: 'assignee = currentUser() AND sprint in openSprints()',
    team: 'sprint in openSprints()',
    reported: 'reporter = currentUser()',
    watching: 'watcher = currentUser()',
    jql: (d.jql || '').trim() || 'assignee = currentUser()',
  }[view];
  // A custom query keeps its own ORDER BY; we add filters in front of it.
  let [where, order] = base.split(/\s+ORDER\s+BY\s+/i);
  const parts = [`(${where})`];
  const keys = String(d.projects || '').split(/[,\s]+/).map((k) => k.trim().toUpperCase()).filter((k) => /^[A-Z][A-Z0-9_]+$/.test(k));
  if (keys.length) parts.push(`project in (${keys.join(', ')})`);
  if (d.hideDone !== false) parts.push('statusCategory != Done');
  order = order || { updated: 'updated DESC', priority: 'priority DESC, updated DESC', due: 'duedate ASC, updated DESC' }[d.sort || 'updated'];
  return `${parts.join(' AND ')} ORDER BY ${order}`;
}

async function jiraLoad(auth, d) {
  const q = new URLSearchParams({
    jql: jiraJql(d), maxResults: '30',
    fields: 'summary,status,priority,issuetype,duedate,assignee,updated,project',
  });
  const r = await jira(auth, `/rest/api/3/search/jql?${q}`);
  return r.issues || [];
}

function jiraRows(issues, d, auth) {
  const show = (k) => d[k] !== false;
  const CAT = { new: ['To do', 'todo'], indeterminate: ['In progress', 'doing'], done: ['Done', 'done'] };
  const order = { new: 0, indeterminate: 1, done: 2 };
  let list = issues;
  if (d.group) list = [...issues].sort((a, b) => (order[a.fields.status?.statusCategory?.key] ?? 1) - (order[b.fields.status?.statusCategory?.key] ?? 1));
  return list.map((it) => {
    const f = it.fields || {};
    const cat = f.status?.statusCategory?.key || 'new';
    const type = (f.issuetype?.name || 'Task').toLowerCase();
    const typeCls = /bug/.test(type) ? 'bug' : /story/.test(type) ? 'story' : /epic/.test(type) ? 'epic' : /sub/.test(type) ? 'subtask' : 'task';
    const pr = (f.priority?.name || '').toLowerCase();
    const prCls = /highest|blocker|critical/.test(pr) ? 'p-top' : /high/.test(pr) ? 'p-high' : /lowest|trivial/.test(pr) ? 'p-min' : /low|minor/.test(pr) ? 'p-low' : 'p-mid';
    const due = show('showDue') ? dueText(f.duedate) : null;
    return {
      url: `${auth.site}/browse/${it.key}`,
      title: f.summary || it.key,
      ref: it.key,
      sub: [show('showAssignee') && (d.view === 'team' || d.view === 'watching' || d.view === 'reported' || d.view === 'jql') && (f.assignee?.displayName || 'Unassigned')].filter(Boolean).join(''),
      time: ago(f.updated),
      group: d.group ? CAT[cat]?.[0] : null,
      mark: { cls: 'jt ' + typeCls, title: f.issuetype?.name || 'Issue' },
      badges: [
        show('showPriority') && f.priority && { text: ' ', cls: 'prio ' + prCls, title: `Priority: ${f.priority.name}` },
        due && { text: due.text, cls: due.late ? 'st-bad' : due.soon ? 'st-warn' : '' },
        show('showStatus') && { text: f.status?.name, cls: 'lozenge ' + (CAT[cat]?.[1] || 'todo') },
      ],
    };
  });
}
