// Liquid Glass clock: SVG displacement filter with RGB channel dispersion + pixel-aligned glass rim.

const SVG_NS = 'http://www.w3.org/2000/svg';
let defsMounted = false;

/** Build a smooth 256x128 lens + bevel displacement map PNG data URL. */
function makeDisplacementMap() {
  const w = 256, h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  const img = g.createImageData(w, h);
  const d = img.data;

  for (let y = 0; y < h; y++) {
    const ny = (y / (h - 1)) * 2 - 1;
    for (let x = 0; x < w; x++) {
      const nx = (x / (w - 1)) * 2 - 1;
      const r2 = nx * nx + ny * ny;
      const wave = Math.sin(nx * 4.2 + ny * 2.6) * 0.22;
      const dx = Math.tanh(nx * (1.35 - 0.3 * r2) + wave * 0.35);
      const dy = Math.tanh(ny * (1.55 - 0.25 * r2) - wave * 0.45);
      const i = (y * w + x) * 4;
      d[i] = Math.round(128 + dx * 110);
      d[i + 1] = Math.round(128 + dy * 110);
      d[i + 2] = 128;
      d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}

export function ensureLiquidClockDefs() {
  if (defsMounted) return;
  defsMounted = true;

  const mapUrl = makeDisplacementMap();
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:fixed;left:-9999px;top:-9999px;pointer-events:none;';
  svg.innerHTML = `
    <defs>
      <filter id="liquidClockFilter" x="-8%" y="-8%" width="116%" height="116%" color-interpolation-filters="sRGB">
        <feImage href="${mapUrl}" result="dispMap" preserveAspectRatio="none"/>
        <feGaussianBlur in="SourceGraphic" stdDeviation="0.5" result="softSrc"/>

        <feDisplacementMap in="softSrc" in2="dispMap" scale="22" xChannelSelector="R" yChannelSelector="G" result="dispR"/>
        <feColorMatrix in="dispR" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="chanR"/>

        <feDisplacementMap in="softSrc" in2="dispMap" scale="26" xChannelSelector="R" yChannelSelector="G" result="dispG"/>
        <feColorMatrix in="dispG" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="chanG"/>

        <feDisplacementMap in="softSrc" in2="dispMap" scale="30" xChannelSelector="R" yChannelSelector="G" result="dispB"/>
        <feColorMatrix in="dispB" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="chanB"/>

        <feBlend in="chanR" in2="chanG" mode="screen" result="rg"/>
        <feBlend in="rg" in2="chanB" mode="screen" result="rgb"/>
      </filter>
      <mask id="clockGlassMask" maskUnits="userSpaceOnUse" x="0" y="0" width="1200" height="400">
        <rect x="0" y="0" width="1200" height="400" fill="black"/>
        <text id="clockGlassMaskText" x="50%" y="50%" text-anchor="middle" dominant-baseline="central" fill="white"></text>
      </mask>
      <linearGradient id="clockGlassRimGrad" x1="0" y1="0" x2="0.2" y2="1">
        <stop offset="0%" stop-color="rgba(255,255,255,0.78)"/>
        <stop offset="35%" stop-color="rgba(255,255,255,0.28)"/>
        <stop offset="70%" stop-color="rgba(255,255,255,0.12)"/>
        <stop offset="100%" stop-color="rgba(255,255,255,0.48)"/>
      </linearGradient>
      <linearGradient id="clockGlassFillGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="rgba(255,255,255,0.24)"/>
        <stop offset="45%" stop-color="rgba(255,255,255,0.04)"/>
        <stop offset="100%" stop-color="rgba(255,255,255,0.14)"/>
      </linearGradient>
    </defs>`;
  document.body.append(svg);
}

// The mask is in pixels, so it has to follow the clock's size: the font loading, the wallpaper
// setting the clock's scale and Settings → Size all change it after the digits are drawn.
let sizeWatch = null;

/** Render or update the Liquid Glass clock layers inside #clock. */
export function renderLiquidClock(clockEl, text) {
  if (!clockEl) return;
  ensureLiquidClockDefs();

  let sizer = clockEl.querySelector(':scope > .clock-sizer');
  let lens = clockEl.querySelector(':scope > .clock-glass-lens');
  let rim = clockEl.querySelector(':scope > .clock-glass-rim');
  if (!sizer || !lens || !rim) {
    clockEl.innerHTML = '';
    sizer = document.createElement('span');
    sizer.className = 'clock-sizer';
    sizer.setAttribute('aria-hidden', 'true');
    lens = document.createElement('div');
    lens.className = 'clock-glass-lens';
    lens.setAttribute('aria-hidden', 'true');
    rim = document.createElementNS(SVG_NS, 'svg');
    rim.setAttribute('class', 'clock-glass-rim');
    rim.setAttribute('aria-hidden', 'true');
    rim.innerHTML = '<text class="clock-glass-fill" text-anchor="middle" dominant-baseline="central"></text><text class="clock-glass-stroke" text-anchor="middle" dominant-baseline="central"></text>';
    clockEl.append(sizer, lens, rim);
    clockEl.setAttribute('aria-label', text);
  }

  sizer.textContent = text;
  clockEl.setAttribute('aria-label', text);

  if (!sizeWatch && typeof ResizeObserver !== 'undefined') {
    sizeWatch = new ResizeObserver(() => layoutLiquidClock(clockEl));
    sizeWatch.observe(clockEl);
  }
  requestAnimationFrame(() => layoutLiquidClock(clockEl));
}

function layoutLiquidClock(clockEl) {
  const rim = clockEl.querySelector(':scope > .clock-glass-rim');
  if (!clockEl.isConnected || !rim) return; // another clock style is showing
  const text = clockEl.querySelector(':scope > .clock-sizer').textContent;
  const w = Math.max(1, Math.round(clockEl.offsetWidth));
  const h = Math.max(1, Math.round(clockEl.offsetHeight));
  const cs = getComputedStyle(clockEl);

  const mask = document.getElementById('clockGlassMask');
  const maskText = document.getElementById('clockGlassMaskText');
  if (mask && maskText) {
    mask.setAttribute('width', String(w));
    mask.setAttribute('height', String(h));
    const rect = mask.firstElementChild;
    rect.setAttribute('width', String(w));
    rect.setAttribute('height', String(h));
    maskText.setAttribute('x', String(w / 2));
    maskText.setAttribute('y', String(h / 2));
    maskText.style.fontFamily = cs.fontFamily;
    maskText.style.fontSize = cs.fontSize;
    maskText.style.fontWeight = cs.fontWeight;
    maskText.style.letterSpacing = cs.letterSpacing;
    maskText.textContent = text;
  }

  rim.setAttribute('viewBox', `0 0 ${w} ${h}`);
  for (const el of rim.querySelectorAll('text')) {
    el.setAttribute('x', String(w / 2));
    el.setAttribute('y', String(h / 2));
    el.style.fontFamily = cs.fontFamily;
    el.style.fontSize = cs.fontSize;
    el.style.fontWeight = cs.fontWeight;
    el.style.letterSpacing = cs.letterSpacing;
    el.textContent = text;
  }
}
