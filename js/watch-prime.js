// Prime Video adapter for Keep watching (uses js/watch-core.js).
// Prime Video is a single-page app: moving between titles doesn't reload the page,
// so <meta og:image> in the live document can still describe the first title opened.
// Artwork is read from a fresh copy of the current title's detail page and matched by title.
(() => {
  const W = window.HorizonTabWatch;
  if (!W || window.__horizonTabPrime) return;
  window.__horizonTabPrime = true;

  const isDetailPath = (p) => /\/detail\/|\/dp\//i.test(p);
  const posterByTitle = new Map(); // norm(title) -> poster

  function cleanTitle(t) {
    return W.clean(t)
      .replace(/^\s*(Prime Video|Amazon\.[a-z.]+)\s*[:|–-]\s*/i, '')
      .replace(/\s*[|–]\s*(Prime Video|Amazon\.[a-z.]+).*$/i, '')
      .replace(/\s+-\s+(Prime Video|Amazon\.[a-z.]+).*$/i, '')
      .replace(/^Watch\s+/i, '')
      .trim();
  }
  const sameTitle = (a, b) => { const x = W.norm(a), y = W.norm(b); return !!x && !!y && (x.includes(y) || y.includes(x)); };

  function playerTitle() {
    for (const sel of ['.atvwebplayersdk-title-text', '[class*="atvwebplayersdk-title"]']) {
      const t = W.clean(document.querySelector(sel)?.textContent);
      if (t) return t;
    }
    return '';
  }

  function findEpisode() {
    const texts = [];
    for (const sel of ['.atvwebplayersdk-subtitle-text', '[class*="atvwebplayersdk-subtitle"]', '[class*="subtitle-text"]']) {
      document.querySelectorAll(sel).forEach((el) => texts.push(el.textContent));
    }
    for (const el of document.querySelectorAll('[class*="atvwebplayersdk"]')) {
      if (el.childElementCount === 0) {
        const t = W.clean(el.textContent);
        if (t && t.length < 140) texts.push(t);
      }
    }
    texts.push(document.title);
    for (const t of texts) {
      const r = W.parseEpisode(t);
      if (r) return r;
    }
    return { season: null, episode: null, episodeTitle: '' };
  }

  async function detailInfo(path) {
    if (!isDetailPath(path)) return null;
    const raw = await W.freshMeta(path);
    if (!raw) return null;
    const title = cleanTitle(raw.title);
    if (title && raw.image) posterByTitle.set(W.norm(title.replace(/\s*-\s*Season\s*\d+.*$/i, '')), raw.image);
    return { title, poster: raw.image };
  }

  const handle = W.start({
    service: 'prime',
    settingKey: 'continueWatching',
    video: () => W.longestPlaying(5 * 60),
    key: () => location.pathname + '|' + playerTitle(),
    async describe() {
      const path = location.pathname;
      const info = await detailInfo(path);
      const live = playerTitle();
      const title = cleanTitle(live || info?.title || document.title) || 'Prime Video';
      const showTitle = title.replace(/\s*-\s*Season\s*\d+.*$/i, '');
      let poster = '';
      if (info?.poster && (!live || sameTitle(info.title, live))) poster = info.poster;
      else poster = posterByTitle.get(W.norm(showTitle)) || '';
      return {
        title: showTitle,
        ...findEpisode(),
        url: location.origin + path,
        poster,
      };
    },
  });

  // Warm up artwork as soon as navigation lands on a detail page.
  let lastPath = '';
  const warmTimer = setInterval(() => {
    if (!W.alive()) { clearInterval(warmTimer); return; }
    if (!handle.isEnabled() || document.hidden) return;
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
      detailInfo(lastPath);
    }
  }, 2000);
})();
