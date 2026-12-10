// Vanilla JS port of React Bits <PixelSwap /> spring-driven SVG clip-path transition.

const MAX_PIXELS = 600;
const STEP = 1 / 240;
const PATTERNS = [
  'pointer',
  'random',
  'center',
  'edges',
  'left-to-right',
  'right-to-left',
  'top-to-bottom',
  'bottom-to-top',
  'diagonal',
  'spiral',
];

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const round = (value) => Math.round(value * 10) / 10;

const smoothstep = (edge0, edge1, value) => {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

const hash = (index) => {
  let h = Math.imul(index + 1, 0x27d4eb2d);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

function buildGrid(width, height, pixelSize, gap) {
  let size = pixelSize;
  let columns = Math.max(1, Math.ceil((width + gap) / (size + gap)));
  let rows = Math.max(1, Math.ceil((height + gap) / (size + gap)));
  if (columns * rows > MAX_PIXELS) {
    size = Math.ceil(size * Math.sqrt((columns * rows) / MAX_PIXELS));
    columns = Math.max(1, Math.ceil((width + gap) / (size + gap)));
    rows = Math.max(1, Math.ceil((height + gap) / (size + gap)));
  }
  const stride = size + gap;
  const startX = (width - (columns * stride - gap)) / 2;
  const startY = (height - (rows * stride - gap)) / 2;
  const count = columns * rows;
  const cx = new Float32Array(count);
  const cy = new Float32Array(count);
  const gx = new Float32Array(count);
  const gy = new Float32Array(count);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const index = row * columns + column;
      cx[index] = startX + column * stride + size / 2;
      cy[index] = startY + row * stride + size / 2;
      gx[index] = columns > 1 ? column / (columns - 1) : 0.5;
      gy[index] = rows > 1 ? row / (rows - 1) : 0.5;
    }
  }
  return { count, size, stride, gap, width, height, cx, cy, gx, gy };
}

function orderOf(grid, index, pattern, point) {
  const x = grid.gx[index];
  const y = grid.gy[index];
  if (pattern === 'random') return hash(index + 11);
  if (pattern === 'center') return Math.hypot(x - 0.5, y - 0.5) / Math.SQRT1_2;
  if (pattern === 'edges') return 1 - Math.min(x, 1 - x, y, 1 - y) * 2;
  if (pattern === 'left-to-right') return x;
  if (pattern === 'right-to-left') return 1 - x;
  if (pattern === 'top-to-bottom') return y;
  if (pattern === 'bottom-to-top') return 1 - y;
  if (pattern === 'diagonal') return (x + y) / 2;
  if (pattern === 'spiral') {
    const angle = (Math.atan2(y - 0.5, x - 0.5) + Math.PI) / (Math.PI * 2);
    return (angle + Math.hypot(x - 0.5, y - 0.5) / Math.SQRT1_2) / 2;
  }
  const px = point ? point.x : grid.width / 2;
  const py = point ? point.y : grid.height / 2;
  const reach = Math.max(
    Math.hypot(px, py),
    Math.hypot(grid.width - px, py),
    Math.hypot(px, grid.height - py),
    Math.hypot(grid.width - px, grid.height - py),
    1
  );
  return Math.hypot(grid.cx[index] - px, grid.cy[index] - py) / reach;
}

function pixelPath(x, y, half, radius, angle) {
  if (!angle) {
    const x0 = round(x - half);
    const x1 = round(x + half);
    const y0 = round(y - half);
    const y1 = round(y + half);
    if (radius < 0.2) return `M${x0} ${y0}H${x1}V${y1}H${x0}Z`;
    const r = round(radius);
    return `M${round(x0 + r)} ${y0}H${round(x1 - r)}A${r} ${r} 0 0 1 ${x1} ${round(y0 + r)}V${round(y1 - r)}A${r} ${r} 0 0 1 ${round(x1 - r)} ${y1}H${round(x0 + r)}A${r} ${r} 0 0 1 ${x0} ${round(y1 - r)}V${round(y0 + r)}A${r} ${r} 0 0 1 ${round(x0 + r)} ${y0}Z`;
  }
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const at = (u, v) => `${round(x + u * cos - v * sin)} ${round(y + u * sin + v * cos)}`;
  const h = half;
  if (radius < 0.2) return `M${at(-h, -h)}L${at(h, -h)}L${at(h, h)}L${at(-h, h)}Z`;
  const r = round(radius);
  const k = h - radius;
  return `M${at(-k, -h)}L${at(k, -h)}A${r} ${r} 0 0 1 ${at(h, -k)}L${at(h, k)}A${r} ${r} 0 0 1 ${at(k, h)}L${at(-k, h)}A${r} ${r} 0 0 1 ${at(-h, k)}L${at(-h, -k)}A${r} ${r} 0 0 1 ${at(-k, -h)}Z`;
}

let activeSwap = null;

/** Cancel any in-flight PixelSwap and clear clip-paths. */
export function cancelPixelSwap() {
  if (!activeSwap) return;
  cancelAnimationFrame(activeSwap.raf);
  for (const el of activeSwap.elements) el.style.clipPath = '';
  activeSwap.resolve(false);
  activeSwap = null;
}

/**
 * Reveal `elements` using PixelSwap spring-animated SVG clip-path grid.
 * Resolves to true when the wave completes, or false if skipped/cancelled.
 */
export function runPixelSwap({
  elements,
  width = window.innerWidth,
  height = window.innerHeight,
  pattern = 'pointer',
  pixelSize = 56,
  gap = 0,
  pixelRadius = 12,
  pixelScale = 0,
  pixelSpin = 0,
  duration = 420,
  pixelDuration = 340,
  randomness = 0.22,
  bounce = 0.28,
  point = null,
} = {}) {
  cancelPixelSwap();
  const els = (elements || []).filter(Boolean);
  const reduce = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  if (!els.length || reduce || !width || !height) return Promise.resolve(false);

  const pat = PATTERNS.includes(pattern) ? pattern : 'pointer';
  const pxSize = Math.max(8, Math.round(pixelSize));
  const pxGap = Math.max(0, gap);
  const pxRadius = clamp(pixelRadius, 0, 50);
  const pop = clamp(pixelScale, 0, 0.9);
  const spin = (clamp(pixelSpin, -360, 360) * Math.PI) / 180;
  const dur = Math.max(0, duration);
  const pxDur = Math.max(60, pixelDuration);
  const rand = clamp(randomness, 0, 1);
  const bnc = clamp(bounce, 0, 1);

  const grid = buildGrid(width, height, pxSize, pxGap);
  const now = performance.now();
  const value = new Float32Array(grid.count);
  const velocity = new Float32Array(grid.count);
  const flipAt = new Float64Array(grid.count);
  const target = new Uint8Array(grid.count);
  const orders = new Float32Array(grid.count);

  let first = Infinity;
  for (let i = 0; i < grid.count; i++) {
    orders[i] = orderOf(grid, i, pat, point) * (1 - rand) + hash(i) * rand;
    if (orders[i] < first) first = orders[i];
  }
  if (first === Infinity) first = 0;
  for (let i = 0; i < grid.count; i++) flipAt[i] = now + Math.max(0, orders[i] - first) * dur;

  const omega = (Math.PI * 2) / (pxDur / 1000);
  const zeta = clamp(1 - bnc, 0.15, 1);
  const half = grid.size / 2;
  const cover = grid.gap / 2 + 0.5;

  return new Promise((resolve) => {
    const engine = { raf: 0, last: now, elements: els, resolve };
    activeSwap = engine;

    const frame = (t) => {
      if (activeSwap !== engine) return;
      const elapsed = clamp((t - engine.last) / 1000, 0, 1 / 20);
      engine.last = t;
      const steps = Math.max(1, Math.ceil(elapsed / STEP));
      const dt = elapsed / steps;
      let moving = false;
      let path = '';

      for (let i = 0; i < grid.count; i++) {
        if (t >= flipAt[i] && target[i] !== 1) {
          target[i] = 1;
          if (value[i] < pop) value[i] = pop;
        }
        let x = value[i];
        let v = velocity[i];
        const goal = target[i];
        for (let n = 0; n < steps; n++) {
          v += (-omega * omega * (x - goal) - 2 * zeta * omega * v) * dt;
          x += v * dt;
        }
        if (Math.abs(x - goal) > 0.001 || Math.abs(v) > 0.01 || t < flipAt[i]) moving = true;
        else { x = goal; v = 0; }
        value[i] = x;
        velocity[i] = v;
        if (x <= 0.002) continue;
        const size = Math.min(x * 1.08, 1.25) * (half + cover * smoothstep(0.6, 0.93, x));
        const radius = Math.min(size, (pxRadius / 50) * size * (1 - smoothstep(0.6, 0.93, x)));
        path += pixelPath(grid.cx[i], grid.cy[i], size, radius, spin * (1 - x));
      }

      const clip = path ? `path('${path}')` : 'inset(100%)';
      for (const el of els) el.style.clipPath = clip;

      if (moving) {
        engine.raf = requestAnimationFrame(frame);
      } else {
        for (const el of els) el.style.clipPath = '';
        activeSwap = null;
        resolve(true);
      }
    };

    for (const el of els) el.style.clipPath = 'inset(100%)';
    engine.raf = requestAnimationFrame(frame);
  });
}
