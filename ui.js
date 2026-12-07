// Willhaben Plus — UI layer
// Makes willhaben use the full screen: drops the fixed 970px column, turns the
// result list into a responsive grid with bigger (HD) pictures and enlarges the
// gallery on listing pages. All styling lives in ui.css; this script only
// tags willhaben's elements with data-whp="…" so the CSS has stable hooks
// (willhaben's own class names are hashed and change with every deploy).
(function () {
  'use strict';

  const root = document.documentElement;

  const DEFAULTS = {
    enabled:   true,
    maxWidth:  'full',   // 'full' | '1920' | '1600' | '1440'
    cardSize:  'M',      // 'S' | 'M' | 'L'  → min card width in grid view
    hdImages:  true,     // swap 300×400 thumbnails for the 900×1200 originals
    bigGallery:true,     // taller photo carousel on listing pages
    hideAds:   true,     // hide the empty ad column + inline ad slots
  };

  const CARD_PX    = { S: 190, M: 240, L: 300 };
  const LISTIMG_PX = { S: 240, M: 300, L: 380 };
  const MAXW       = { full: 'none', '1920': '1920px', '1600': '1600px', '1440': '1440px' };

  let cfg = { ...DEFAULTS };

  // Turn the layout on right away (document_start) so there's no flash of the
  // narrow page; it is switched off again below if the user disabled it.
  root.classList.add('whp-on', 'whp-hd', 'whp-gallery', 'whp-noads');

  function applyConfig() {
    root.classList.toggle('whp-on',      !!cfg.enabled);
    root.classList.toggle('whp-hd',      !!cfg.enabled && !!cfg.hdImages);
    root.classList.toggle('whp-gallery', !!cfg.enabled && !!cfg.bigGallery);
    root.classList.toggle('whp-noads',   !!cfg.enabled && !!cfg.hideAds);
    root.style.setProperty('--whp-maxw',    MAXW[cfg.maxWidth] || 'none');
    root.style.setProperty('--whp-card',    (CARD_PX[cfg.cardSize] || 240) + 'px');
    root.style.setProperty('--whp-listimg', (LISTIMG_PX[cfg.cardSize] || 300) + 'px');
    schedule();
    // Flickity (the gallery) measures itself on resize only
    setTimeout(() => window.dispatchEvent(new Event('resize')), 50);
  }

  chrome.storage.sync.get({ whp_ui: DEFAULTS }, ({ whp_ui }) => {
    cfg = { ...DEFAULTS, ...whp_ui };
    applyConfig();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.whp_ui) {
      cfg = { ...DEFAULTS, ...changes.whp_ui.newValue };
      applyConfig();
    }
  });

  // ── Tagging ───────────────────────────────────────────────────────────────

  const HEADER_SEL = 'a[data-testid^="search-result-entry-header-"]';

  function setTag(el, val) {
    if (el && el.getAttribute('data-whp') !== val) el.setAttribute('data-whp', val);
  }

  function tagPageGrids() {
    // willhaben's page skeleton = two nested CSS grids:
    //   outer: "columnLeft columnRight"  (970px + leftover for skyscraper ads)
    //   inner: "header" "verticalLinks" "leaderboard" "main" "footer" (970px)
    for (const g of document.querySelectorAll('[class*="Grid__GridContainer"]')) {
      if (g.hasAttribute('data-whp')) continue;
      const areas = getComputedStyle(g).gridTemplateAreas || '';
      if (areas.includes('columnLeft')) {
        setTag(g, 'outer');
        for (const c of g.children) {
          const ga = getComputedStyle(c).gridArea || '';
          if (ga.startsWith('columnLeft'))  setTag(c, 'left');
          if (ga.startsWith('columnRight')) setTag(c, 'right');
        }
      } else if (areas.includes('main') && areas.includes('header')) {
        setTag(g, 'inner');
      }
    }
  }

  function findResults() {
    const byId = document.getElementById('skip-to-resultlist');
    if (byId && byId.querySelector(HEADER_SEL)) return byId;
    // Fallback (other verticals / future markup): the closest ancestor that
    // holds most of the result headers.
    const headers = document.querySelectorAll(HEADER_SEL);
    if (headers.length < 2) return null;
    let el = headers[0].parentElement;
    while (el && el !== document.body) {
      if (el.querySelectorAll(HEADER_SEL).length >= headers.length * 0.6) return el;
      el = el.parentElement;
    }
    return null;
  }

  function tagResults() {
    const results = findResults();
    if (!results) return;
    setTag(results, 'results');

    // The old Tampermonkey version of the hardware filter (willhaben-filter.user.js)
    // drops its bar inside the first result cell — lift it above the grid.
    const legacyBar = document.getElementById('wg-filter-bar');
    if (legacyBar && results.contains(legacyBar)) results.before(legacyBar);

    let view = null;
    for (const child of results.children) {
      const link = child.querySelector(HEADER_SEL);
      if (!link) {
        if (/^apn-/.test(child.id)) setTag(child, 'ad');
        // not-yet-rendered result (willhaben virtualizes the list): empty
        // cell whose id is the ad id → keep it a normal grid cell
        else if (/^\d+$/.test(child.id) || child.classList.contains('grid-view-ad-cell')) setTag(child, 'card');
        // filter bars, "TOP-Anzeige" teasers, notices → full row
        else setTag(child, 'full');
        continue;
      }
      setTag(child, 'card');
      setTag(link, 'card-link');
      // wrappers between the grid cell and the <a>
      for (let w = link.parentElement; w && w !== child; w = w.parentElement) setTag(w, 'card-wrap');
      // first child of the link is the picture box
      const pic = link.firstElementChild;
      if (pic && pic.querySelector('img')) setTag(pic, 'card-img');
      if (!view) view = getComputedStyle(link).flexDirection === 'column' ? 'grid' : 'list';
    }
    if (view && results.getAttribute('data-whp-view') !== view) results.setAttribute('data-whp-view', view);
  }

  // ── HD images ─────────────────────────────────────────────────────────────
  // willhaben thumbnails: …/982_-1797684070_hoved.jpg (300×400)
  // original:            …/982_-1797684070.jpg       (900×1200)

  const HOVED = /^(https:\/\/cache\.willhaben\.at\/.+)_hoved\.jpg(\?.*)?$/;

  function upgradeImages() {
    const on = cfg.enabled && cfg.hdImages;
    for (const img of document.querySelectorAll('img[src*="_hoved.jpg"]')) {
      const m = img.src.match(HOVED);
      if (!m) continue;
      if (!on) {
        if (img.dataset.whpFor) { img.removeAttribute('srcset'); img.removeAttribute('sizes'); delete img.dataset.whpFor; }
        continue;
      }
      if (img.dataset.whpFor === img.src) continue;
      img.dataset.whpFor = img.src;
      img.srcset = `${img.src} 300w, ${m[1]}.jpg 900w`;
      img.sizes = Math.max(200, Math.round(img.getBoundingClientRect().width) || 300) + 'px';
    }
  }

  // ── Scheduler ─────────────────────────────────────────────────────────────

  let pending = false;
  function run() {
    pending = false;
    if (!document.body) return;
    if (cfg.enabled) {
      tagPageGrids();
      tagResults();
    }
    upgradeImages();
  }
  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => setTimeout(run, 0));
  }

  new MutationObserver(muts => {
    for (const m of muts) {
      if (m.type === 'childList' || (m.type === 'attributes' && m.target.tagName === 'IMG')) { schedule(); return; }
    }
  }).observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });

  // Willhaben is a Next.js app → client-side navigation; re-fire Flickity sizing
  let lastPath = location.pathname;
  setInterval(() => {
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
      setTimeout(() => window.dispatchEvent(new Event('resize')), 400);
    }
  }, 500);

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule);
  else schedule();
  window.addEventListener('load', () => {
    schedule();
    setTimeout(() => window.dispatchEvent(new Event('resize')), 300);
  });
})();
