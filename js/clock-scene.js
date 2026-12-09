// Shared clock-over-wallpaper positioning and colour swatches used by both
// the new tab page (app.js) and the 3D Wallpaper Engine (engine.js).
import { BASE_SWATCHES, swatchBg } from './palette.js';

export const WALL_OBJ_Y = 0.42; // matches CSS object-position: 50% 42%

/** Rectangle of an image (iw × ih) inside a viewport (W × H) with object-fit: cover at 50% 42%. */
export function coverRect(iw, ih, W, H) {
  const s = Math.max(W / iw, H / ih);
  const w = iw * s, h = ih * s;
  return { x: (W - w) / 2, y: (H - h) * WALL_OBJ_Y, w, h, s };
}

/**
 * Render the White / Dark / 5-wallpaper-colour / Custom colour swatches into `row`.
 * Options:
 *   currentTone(): string ('white' | 'dark' | 'w0'..'w4' | 'custom')
 *   palette: string[]
 *   custom: string
 *   mini?: boolean (only white/dark enabled for the small top-bar clock)
 *   onPick(id): void
 *   onCustom(hex): void
 */
export function renderClockSwatches(row, { currentTone, palette = [], custom = '#ffb36b', mini = false, onPick, onCustom }) {
  row.replaceChildren();
  const mark = () => {
    const tone = currentTone();
    row.querySelectorAll('.cc-swatch').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.id === tone)));
  };
  const opts = [
    ...BASE_SWATCHES,
    ...palette.map((c, i) => ({ id: 'w' + i, label: `From the wallpaper (${c})`, bg: swatchBg(c) })),
  ];
  for (const o of opts) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cc-swatch';
    b.dataset.id = o.id;
    b.title = o.label;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', o.label);
    b.style.background = o.bg;
    b.addEventListener('click', () => { onPick(o.id); mark(); });
    if (mini && o.id !== 'white' && o.id !== 'dark') { b.disabled = true; b.classList.add('off'); }
    row.append(b);
  }
  const lab = document.createElement('label');
  lab.className = 'cc-swatch cc-custom';
  lab.dataset.id = 'custom';
  lab.title = 'Pick your own colour';
  lab.setAttribute('role', 'radio');
  lab.style.setProperty('--cc', custom);
  const inp = Object.assign(document.createElement('input'), { type: 'color', value: custom });
  inp.setAttribute('aria-label', 'Pick your own colour');
  inp.addEventListener('input', () => {
    lab.style.setProperty('--cc', inp.value);
    onCustom(inp.value);
    onPick('custom');
    mark();
  });
  inp.addEventListener('click', () => {
    if (currentTone() !== 'custom') { onPick('custom'); mark(); }
  });
  lab.append(inp);
  if (mini) { inp.disabled = true; lab.classList.add('off'); }
  row.append(lab);
  mark();
}
