// Declarative settings panel.
//
// The panel is built from a schema, so adding a setting is one entry in a list:
//
//   { type: 'toggle', key: 'clock24', label: '24-hour clock' }
//
// Section:  { id, title, icon (svg string), summary(): string, advanced?, items: [...] }
// Items (all accept `advanced: true` to hide them until Advanced is on, and `hint`):
//   toggle   { key | get/set, label, onChange(v) }
//   segment  { key | get/set, label, options: [{ value, label }], onChange(v) }
//   slider   { key | get/set, label, min, max, step, format(v), onChange(v) }  — compact, one line
//   text     { key | get/set, label, placeholder, onChange(v) }               — commits on Enter / blur
//   buttons  { label?, buttons: [{ label, kind: 'primary'|'ghost'|'danger', onClick(btn) }] }
//   custom   { render(el), refresh?(el) }
//   group    { label, items: [...] }   — a collapsible "more" drop-down inside a section
// Any item can also have `when: () => boolean` to show it only when that's true.
//
// `key` reads/writes ctx.settings()[key] and calls ctx.save(). `hint` may be a function.

const CHEVRON = '<svg class="chev" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M9 6l6 6-6 6"/></svg>';

export function enhanceSquishSwitch(input, { width = 50, height = 28, speed = 55, stretch = 36, hoverScale = 1.035 } = {}) {
  if (!input || input.dataset.squished) return null;
  input.dataset.squished = '1';
  input.classList.add('ss-native');

  const inset = Math.max(3, Math.round(height * 0.11));
  const thumbSize = height - inset * 2;
  const min = inset;
  const max = width - inset - thumbSize;
  const mid = (min + max) / 2;
  const trackRadius = height / 2;
  const thumbRadius = Math.max(2, trackRadius - inset);

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'squish-switch';
  btn.setAttribute('role', 'switch');
  btn.setAttribute('aria-checked', String(input.checked));
  if (input.id) btn.setAttribute('aria-labelledby', input.id);
  btn.style.setProperty('--ss-w', `${width}px`);
  btn.style.setProperty('--ss-h', `${height}px`);
  btn.style.setProperty('--ss-inset', `${inset}px`);
  btn.style.setProperty('--ss-thumb', `${thumbSize}px`);
  btn.style.setProperty('--ss-r', `${trackRadius}px`);
  btn.style.setProperty('--ss-thumb-r', `${thumbRadius}px`);

  const track = document.createElement('span');
  track.className = 'squish-switch__track';
  const thumb = document.createElement('span');
  thumb.className = 'squish-switch__thumb';
  thumb.setAttribute('aria-hidden', 'true');
  track.append(thumb);
  btn.append(track);
  input.after(btn);

  let x = input.checked ? max : min;
  let vx = 0;
  let swell = 1;
  let swellTarget = 1;
  let swellV = 0;
  let raf = 0;
  let lastT = 0;
  let grip = null;
  let skipClick = false;
  const reduce = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const stiffness = 170 - (50 - Math.min(100, Math.max(0, speed))) * 1.1;
  const damping = 21.5;

  const paint = () => {
    const gain = reduce() ? 0 : Math.min(100, Math.max(0, stretch)) / 100;
    const stretchAmt = 1 + Math.min(0.4, Math.abs(vx) / 600) * gain;
    const sx = stretchAmt * swell;
    const sy = swell / stretchAmt;
    thumb.style.transform = `translate3d(${x.toFixed(2)}px, 0, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
  };

  const tick = (now) => {
    raf = 0;
    const dt = Math.min(0.05, Math.max(0.001, (now - (lastT || now)) / 1000));
    lastT = now;
    const target = input.checked ? max : min;
    if (reduce()) {
      x = target; vx = 0; swell = swellTarget; swellV = 0;
      paint();
      return;
    }
    const steps = Math.max(1, Math.ceil(dt * 240));
    const h = dt / steps;
    let moving = false;
    for (let i = 0; i < steps; i++) {
      if (!grip) {
        const ax = stiffness * (target - x) - damping * vx;
        vx += ax * h;
        x += vx * h;
      }
      const as = 520 * (swellTarget - swell) - 34 * swellV;
      swellV += as * h;
      swell += swellV * h;
    }
    if ((!grip && (Math.abs(target - x) > 0.05 || Math.abs(vx) > 0.5)) || Math.abs(swellTarget - swell) > 0.002 || Math.abs(swellV) > 0.01) {
      moving = true;
    } else {
      if (!grip) { x = target; vx = 0; }
      swell = swellTarget; swellV = 0;
    }
    paint();
    if (moving) raf = requestAnimationFrame(tick);
    else lastT = 0;
  };

  const wake = () => { if (!raf) { lastT = performance.now(); raf = requestAnimationFrame(tick); } };

  const syncFromInput = () => {
    const on = !!input.checked;
    btn.setAttribute('aria-checked', String(on));
    if (on) btn.setAttribute('data-on', '');
    else btn.removeAttribute('data-on');
    wake();
  };

  const commit = (next) => {
    if (next === input.checked) return;
    input.checked = next;
    syncFromInput();
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };

  const localX = (clientX) => {
    const r = track.getBoundingClientRect();
    const scale = r.width / (track.offsetWidth || r.width) || 1;
    return (clientX - r.left) / scale;
  };

  btn.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || input.disabled) return;
    grip = { id: e.pointerId, grab: null, moved: false, startX: e.clientX, prevX: x, prevT: performance.now(), onAtPress: input.checked, slop: e.pointerType === 'touch' ? 8 : 4 };
    try { btn.setPointerCapture(e.pointerId); } catch {}
    btn.setAttribute('data-held', '');
  });
  btn.addEventListener('pointermove', (e) => {
    if (!grip || grip.id !== e.pointerId) return;
    const lx = localX(e.clientX);
    if (grip.grab === null) { grip.grab = lx - x; return; }
    if (!grip.moved && Math.abs(e.clientX - grip.startX) > grip.slop) grip.moved = true;
    if (!grip.moved) return;
    const now = performance.now();
    const dt = Math.max(0.004, (now - grip.prevT) / 1000);
    const nx = Math.min(max, Math.max(min, lx - grip.grab));
    vx = (nx - grip.prevX) / dt;
    grip.prevX = nx; grip.prevT = now;
    x = nx;
    paint();
    commit(nx > mid);
  });
  const endGrip = (e, cancelled) => {
    if (!grip || grip.id !== e.pointerId) return;
    const g = grip;
    grip = null;
    btn.removeAttribute('data-held');
    try { btn.releasePointerCapture(e.pointerId); } catch {}
    if (cancelled) commit(g.onAtPress);
    else if (!g.moved) commit(!input.checked);
    skipClick = true;
    setTimeout(() => { skipClick = false; }, 0);
    wake();
  };
  btn.addEventListener('pointerup', (e) => endGrip(e, false));
  btn.addEventListener('pointercancel', (e) => endGrip(e, true));
  btn.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && !input.disabled) { swellTarget = hoverScale; wake(); } });
  btn.addEventListener('pointerleave', () => { swellTarget = 1; wake(); });
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    if (skipClick) { skipClick = false; return; }
    if (!input.disabled) commit(!input.checked);
  });

  syncFromInput();
  return syncFromInput;
}

export function buildSettings(container, sections, ctx) {
  const refreshers = [];
  const open = new Set(ctx.openSections?.() || [sections[0]?.id]);
  const text = (v) => (typeof v === 'function' ? v() : v) ?? '';

  const binding = (item) => {
    if (item.get) return { get: item.get, set: item.set };
    return {
      get: () => ctx.settings()[item.key],
      set: (v) => { ctx.settings()[item.key] = v; ctx.save(); },
    };
  };
  const commit = (item, b, v) => { b.set(v); item.onChange?.(v); refreshAll(); };

  function row(item, cls = '') {
    const el = document.createElement('div');
    el.className = `s-row ${cls}`.trim();
    if (item.advanced) el.classList.add('adv');
    return el;
  }
  function labelBlock(item) {
    const wrap = document.createElement('div');
    wrap.className = 's-label';
    const t = document.createElement('div');
    t.className = 's-title';
    t.textContent = item.label;
    wrap.append(t);
    if (item.hint) {
      const h = document.createElement('div');
      h.className = 's-hint';
      wrap.append(h);
      refreshers.push(() => { h.textContent = text(item.hint); });
    }
    return wrap;
  }

  const renderers = {
    toggle(item) {
      const b = binding(item);
      const el = row(item);
      const lab = document.createElement('label');
      lab.className = 's-toggle-wrap';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.className = 'toggle';
      input.addEventListener('change', () => commit(item, b, input.checked));
      lab.append(labelBlock(item), input);
      const syncSwitch = enhanceSquishSwitch(input);
      el.append(lab);
      refreshers.push(() => { input.checked = !!b.get(); syncSwitch?.(); });
      return el;
    },

    segment(item) {
      const b = binding(item);
      const el = row(item);
      const seg = document.createElement('div');
      seg.className = 's-seg';
      seg.setAttribute('role', 'radiogroup');
      seg.setAttribute('aria-label', item.label);
      const btns = item.options.map((o) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.setAttribute('role', 'radio');
        btn.textContent = o.label;
        btn.addEventListener('click', () => commit(item, b, o.value));
        seg.append(btn);
        return [o.value, btn];
      });
      el.append(labelBlock(item), seg);
      refreshers.push(() => { const v = b.get(); btns.forEach(([val, btn]) => btn.setAttribute('aria-checked', String(val === v))); });
      return el;
    },

    slider(item) {
      const b = binding(item);
      const el = row(item, 's-slider');
      const lab = document.createElement('label');
      lab.className = 's-slider-label';
      lab.textContent = item.label;
      const input = document.createElement('input');
      input.type = 'range';
      input.min = item.min; input.max = item.max; input.step = item.step ?? 1;
      input.setAttribute('aria-label', item.label);
      const out = document.createElement('output');
      const fmt = item.format || ((v) => String(v));
      const paint = () => {
        input.style.setProperty('--fill', ((input.value - input.min) / (input.max - input.min)) * 100 + '%');
        out.textContent = fmt(+input.value);
      };
      input.addEventListener('input', () => { paint(); b.set(+input.value); item.onChange?.(+input.value); });
      input.addEventListener('change', () => refreshAll());
      el.append(lab, input, out);
      if (item.hint) el.title = text(item.hint);
      refreshers.push(() => { input.value = b.get(); paint(); });
      return el;
    },

    text(item) {
      const b = binding(item);
      const el = row(item, 's-textrow');
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 's-input';
      input.placeholder = item.placeholder || '';
      input.spellcheck = false;
      const go = () => { const v = input.value.trim(); if (v !== (b.get() || '')) commit(item, b, v); };
      input.addEventListener('change', go);
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
      el.append(labelBlock(item), input);
      refreshers.push(() => { if (document.activeElement !== input) input.value = b.get() || ''; });
      return el;
    },

    buttons(item) {
      const el = row(item, 's-btnrow');
      if (item.label) el.append(labelBlock(item));
      const box = document.createElement('div');
      box.className = 's-btns';
      for (const spec of item.buttons) {
        const btn = document.createElement(spec.file ? 'label' : 'button');
        if (!spec.file) btn.type = 'button';
        btn.className = `btn sm ${spec.kind || 'ghost'}`;
        btn.textContent = spec.label;
        if (spec.file) {
          const f = document.createElement('input');
          f.type = 'file'; f.accept = spec.accept || ''; f.hidden = true;
          f.addEventListener('change', () => { const file = f.files[0]; f.value = ''; if (file) spec.onFile(file); });
          btn.append(f);
        } else {
          btn.addEventListener('click', () => spec.onClick(btn));
        }
        box.append(btn);
      }
      el.append(box);
      return el;
    },

    custom(item) {
      const el = row(item, 's-custom');
      item.render(el);
      if (item.refresh) refreshers.push(() => item.refresh(el));
      return el;
    },

    group(item) {
      const el = document.createElement('div');
      el.className = 's-group';
      if (item.advanced) el.classList.add('adv');
      const head = document.createElement('button');
      head.type = 'button';
      head.className = 's-group-head';
      head.setAttribute('aria-expanded', 'false');
      head.innerHTML = `<span></span>${CHEVRON}`;
      head.firstChild.textContent = item.label;
      const body = document.createElement('div');
      body.className = 's-collapse';
      const inner = document.createElement('div');
      inner.className = 's-collapse-inner s-group-body';
      item.items.forEach((it) => inner.append(renderItem(it)));
      body.append(inner);
      body.inert = true;
      head.addEventListener('click', () => {
        const isOpen = head.getAttribute('aria-expanded') !== 'true';
        head.setAttribute('aria-expanded', String(isOpen));
        el.classList.toggle('open', isOpen);
        body.inert = !isOpen; // closed drop-downs can't be tabbed into
      });
      el.append(head, body);
      return el;
    },
  };

  function renderItem(it) {
    const el = renderers[it.type](it);
    if (it.when) refreshers.push(() => { el.hidden = !it.when(); });
    // off: shown but faded and out of reach (e.g. clock settings while the clock is small)
    if (it.off) refreshers.push(() => { const off = !!it.off(); el.classList.toggle('s-off', off); el.inert = off; });
    return el;
  }

  container.innerHTML = '';
  container.classList.add('al-viewport');
  const indicator = document.createElement('span');
  indicator.className = 'al-indicator';
  indicator.setAttribute('aria-hidden', 'true');
  container.append(indicator);

  let secIdx = 0;
  for (const sec of sections) {
    const s = document.createElement('section');
    s.className = 's-section';
    s.dataset.id = sec.id;
    s.style.setProperty('--al-i', String(secIdx++));
    if (sec.advanced) s.classList.add('adv');
    const head = document.createElement('button');
    head.type = 'button';
    head.className = 's-head';
    head.innerHTML = `<span class="s-icon">${sec.icon || ''}</span><span class="s-head-text"><span class="s-head-title"></span><span class="s-head-sum"></span></span>${CHEVRON}`;
    head.querySelector('.s-head-title').textContent = sec.title;
    const sum = head.querySelector('.s-head-sum');
    const body = document.createElement('div');
    body.className = 's-collapse';
    const inner = document.createElement('div');
    inner.className = 's-collapse-inner s-body';
    sec.items.forEach((it) => inner.append(renderItem(it)));
    body.append(inner);
    const setOpen = (v) => {
      s.classList.toggle('open', v);
      head.setAttribute('aria-expanded', String(v));
      body.inert = !v;
      if (v) open.add(sec.id); else open.delete(sec.id);
    };
    setOpen(open.has(sec.id));
    head.addEventListener('click', () => { setOpen(!s.classList.contains('open')); ctx.setOpenSections?.([...open]); });
    if (sec.summary) refreshers.push(() => { sum.textContent = sec.summary(); });
    s.append(head, body);
    container.append(s);
  }

  // AnimatedList spring indicator + scroll edge fades
  const motion = { y: 0, h: 0, vy: 0, vh: 0, ty: 0, th: 0, ready: false, raf: 0, last: 0 };
  let hoveredEl = null;
  const writeInd = () => {
    indicator.style.transform = `translate3d(0, ${motion.y.toFixed(2)}px, 0)`;
    indicator.style.height = `${motion.h.toFixed(2)}px`;
  };
  const stepInd = (now) => {
    motion.raf = 0;
    const dt = Math.min(0.05, (now - motion.last) / 1000 || 0);
    motion.last = now;
    const omega = 30, zeta = 0.78;
    const steps = Math.max(1, Math.ceil(dt * 240));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      motion.vy += (omega * omega * (motion.ty - motion.y) - 2 * zeta * omega * motion.vy) * h;
      motion.vh += (omega * omega * (motion.th - motion.h) - 2 * zeta * omega * motion.vh) * h;
      motion.y += motion.vy * h;
      motion.h += motion.vh * h;
    }
    const moving = Math.abs(motion.ty - motion.y) > 0.05 || Math.abs(motion.th - motion.h) > 0.05 || Math.abs(motion.vy) + Math.abs(motion.vh) > 0.5;
    if (!moving) { motion.y = motion.ty; motion.h = motion.th; motion.vy = motion.vh = 0; }
    writeInd();
    if (moving) motion.raf = requestAnimationFrame(stepInd);
  };
  const placeInd = (target) => {
    if (!target || !container.contains(target)) {
      indicator.style.opacity = '0';
      motion.ready = false;
      return;
    }
    const cRect = container.getBoundingClientRect();
    const tRect = target.getBoundingClientRect();
    motion.ty = tRect.top - cRect.top + container.scrollTop;
    motion.th = tRect.height;
    indicator.style.opacity = '1';
    if (!motion.ready || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      motion.y = motion.ty; motion.h = motion.th; motion.vy = motion.vh = 0; motion.ready = true;
      writeInd();
      return;
    }
    if (!motion.raf) { motion.last = performance.now(); motion.raf = requestAnimationFrame(stepInd); }
  };
  const updateFades = () => {
    const span = 28;
    const { scrollTop, scrollHeight, clientHeight } = container;
    const top = Math.min(span, Math.max(0, scrollTop));
    const bot = Math.min(span, Math.max(0, scrollHeight - clientHeight - scrollTop));
    container.style.setProperty('--al-fade-top', `${top.toFixed(1)}px`);
    container.style.setProperty('--al-fade-bottom', `${bot.toFixed(1)}px`);
  };
  container.addEventListener('pointermove', (e) => {
    const hit = e.target.closest('.s-head, .s-row:not(.s-off)');
    if (hit !== hoveredEl) { hoveredEl = hit; placeInd(hit); }
  });
  container.addEventListener('pointerleave', () => { hoveredEl = null; placeInd(null); });
  container.addEventListener('scroll', updateFades, { passive: true });
  new ResizeObserver(updateFades).observe(container);
  requestAnimationFrame(updateFades);

  function refreshAll() { refreshers.forEach((fn) => fn()); tidyHints(container); }
  refreshAll();
  watchHints(container);
  return { refresh: refreshAll };
}

/* ---------- long hints become an ⓘ button ----------
   A hint that would wrap to 3 lines or more is tucked behind a small ⓘ next to the title, and
   shows in a popup on hover or keyboard focus. Shorter hints stay as they are. The tucked hint
   stays laid out (invisible, out of the flow) so it can be measured again when the panel resizes. */
const INFO = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><circle cx="8" cy="8" r="6.6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 7.2v4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="8" cy="4.9" r=".95" fill="currentColor"/></svg>';
let tip = null, tipFor = null;
function showTip(btn) {
  const hint = btn.closest('.s-label')?.querySelector(':scope > .s-hint');
  if (!hint?.textContent) return;
  // The popup lives in the browser's top layer (a popover), so it shows over everything and is
  // never cut off by the panel it belongs to. Older browsers: inside the panel, as before.
  const top = typeof HTMLElement.prototype.showPopover === 'function';
  const host = top ? document.body : (btn.closest('dialog, .w-menu') || document.body);
  if (!tip) {
    tip = document.createElement('div'); tip.className = 's-tip'; tip.setAttribute('role', 'tooltip'); tip.id = 's-tip';
    if (top) tip.popover = 'manual';
  }
  if (tip.parentNode !== host) host.append(tip);
  if (top && !tip.matches(':popover-open')) tip.showPopover();
  tip.textContent = hint.textContent;
  tipFor = btn;
  btn.setAttribute('aria-describedby', 's-tip');
  tip.classList.remove('show');
  tip.style.left = tip.style.top = '0px';
  tip.style.transform = 'none';
  // Placed at 0,0 first: where it lands is the origin it's measured from (a parent with a
  // transform or backdrop blur moves that origin off the screen's corner).
  const b = btn.getBoundingClientRect(), t = tip.getBoundingClientRect();
  const o = { left: t.left, top: t.top };
  let x = b.left + b.width / 2 - t.width / 2, y = b.top - t.height - 8;
  if (y < 8) y = b.bottom + 8;
  x = Math.max(8, Math.min(x, innerWidth - t.width - 8));
  tip.style.left = (x - o.left) + 'px'; tip.style.top = (y - o.top) + 'px';
  tip.style.transform = '';
  requestAnimationFrame(() => tip.classList.add('show'));
}
function hideTip(btn) {
  if (tipFor !== btn || !tip) return;
  tip.classList.remove('show'); tipFor = null;
  // out of the top layer once it has faded (unless it was shown again meanwhile)
  setTimeout(() => { if (!tipFor && tip.matches?.(':popover-open')) tip.hidePopover(); }, 200);
}

export function tidyHints(root) {
  for (const hint of root.querySelectorAll('.s-label > .s-hint')) {
    const label = hint.parentElement, title = label.querySelector(':scope > .s-title');
    if (!title || hint.hidden || !hint.offsetParent) continue;
    const lh = parseFloat(getComputedStyle(hint).lineHeight) || 16;
    const long = hint.textContent.trim() && Math.round(hint.offsetHeight / lh) >= 3;
    label.classList.toggle('s-tipped', !!long);
    let btn = title.querySelector('.s-info');
    if (long && !btn) {
      btn = document.createElement('button');
      btn.type = 'button'; btn.className = 's-info'; btn.innerHTML = INFO;
      btn.setAttribute('aria-label', 'More about this setting');
      btn.addEventListener('mouseenter', () => showTip(btn));
      btn.addEventListener('focus', () => showTip(btn));
      btn.addEventListener('mouseleave', () => hideTip(btn));
      btn.addEventListener('blur', () => hideTip(btn));
      btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); tipFor === btn ? hideTip(btn) : showTip(btn); });
      title.append(btn);
    }
    if (btn) btn.hidden = !long;
  }
}
/** Re-check the hints whenever the panel's size changes (sections opening, Advanced, window). */
export function watchHints(root) {
  let raf = 0;
  new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => tidyHints(root)); }).observe(root);
}
