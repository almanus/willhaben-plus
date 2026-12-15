// Plus — reverse image search helper (content script, shared by Vinted Plus and Willhaben Plus).
// Remembers which image was under the cursor on right-click, so the context-menu entry works
// even when the photo is covered by an overlay, a link or a CSS background.
(() => {
  if (window.__plusRevImg) return;
  window.__plusRevImg = true;

  let last = null;

  const usable = (u) => typeof u === 'string' && /^https?:\/\//i.test(u);

  const abs = (u) => { try { return new URL(u, location.href).href; } catch { return null; } };

  // Highest-resolution candidate from a srcset ("a.jpg 310w, b.jpg 800w" or "... 2x").
  function bestFromSrcset(srcset) {
    let best = null, bestW = -1;
    for (const part of (srcset || '').split(/,\s+(?=\S)/)) {
      const [raw, desc = ''] = part.trim().split(/\s+/);
      const url = raw && abs(raw);
      const w = parseFloat(desc) || 1;
      if (usable(url) && w > bestW) { best = url; bestW = w; }
    }
    return best;
  }

  function fromImg(img) {
    const pic = img.closest('picture');
    const sets = [img.getAttribute('srcset'), img.dataset.srcset,
      ...(pic ? [...pic.querySelectorAll('source')].map((s) => s.getAttribute('srcset')) : [])];
    for (const s of sets) { const b = bestFromSrcset(s); if (b) return b; }
    for (const u of [img.currentSrc, img.src, img.dataset.src]) { const a = u && abs(u); if (usable(a)) return a; }
    return null;
  }

  function fromBackground(el) {
    const bg = getComputedStyle(el).backgroundImage;
    const m = bg && bg.match(/url\(["']?(.*?)["']?\)/);
    if (!m) return null;
    const u = abs(m[1]);
    return usable(u) ? u : null;
  }

  function findImage(e) {
    const stack = document.elementsFromPoint(e.clientX, e.clientY);
    for (const el of stack) {
      if (el instanceof HTMLImageElement) { const u = fromImg(el); if (u) return u; }
      if (el instanceof HTMLVideoElement && usable(el.poster)) return el.poster;
      const bg = fromBackground(el); if (bg) return bg;
    }
    // Nothing directly under the cursor: take the first photo inside the card that was clicked.
    const card = e.target instanceof Element &&
      e.target.closest('a, li, article, figure, [class*="item"], [class*="Item"], [class*="card"], [class*="Card"], [class*="gallery"], [class*="Gallery"]');
    const img = card && card.querySelector('img');
    return img ? fromImg(img) : null;
  }

  document.addEventListener('contextmenu', (e) => {
    try { last = findImage(e); } catch { last = null; }
  }, true);

  function toast(text) {
    const t = document.createElement('div');
    t.textContent = text;
    t.style.cssText = 'position:fixed;z-index:2147483647;left:50%;bottom:24px;transform:translateX(-50%);' +
      'background:#15191a;color:#fff;font:14px/1.4 system-ui,sans-serif;padding:10px 16px;border-radius:8px;' +
      'box-shadow:0 4px 16px rgba(0,0,0,.25);pointer-events:none;transition:opacity .3s';
    document.documentElement.appendChild(t);
    setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 400); }, 2200);
  }

  // Tell the background which country site you use, for "Bild auf … suchen" on other sites.
  try { chrome.runtime.sendMessage({ plusSiteHost: location.hostname }).catch?.(() => {}); } catch {}

  // ── "Bild auf … suchen": feed an image from another site into this site's own Bildersuche ──
  // Selectors come from the sites' own code (Vinted: search-by-image modal + cropper,
  // willhaben: "Bildersuche" dialog). Vinted shows a crop step that must be confirmed after its
  // short intro animation; we keep pressing its confirm button until the results page loads.
  const SITES = [
    {
      host: /(^|\.)willhaben\.at$/,
      open: 'button[aria-label="Bildersuche"]',
      input: 'input[type=file][accept*="image"]',
      submit: '[data-testid="image-upload-btn"]',
      done: () => location.pathname.includes('aehnlichkeitssuche'),
    },
    {
      host: /(^|\.)vinted\./,
      open: '[data-testid="search-by-image-button"]',
      input: '[data-testid="search-by-image-upload-input"], input[type=file][accept*="image"]',
      submit: '[data-testid="confirm-crop-button"]',
      done: () => /[?&]search_by_image_id=/.test(location.search),
    },
  ];
  const site = SITES.find((x) => x.host.test(location.hostname));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const visible = (el) => !!(el && (el.offsetParent || el.getClientRects().length));
  async function waitFor(fn, ms = 10000) {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) { const v = fn(); if (v) return v; }
    return null;
  }
  async function runImageSearch(dataUrl) {
    const blob = await (await fetch(dataUrl)).blob();
    const file = new File([blob], 'bild.jpg', { type: 'image/jpeg' });
    const openBtn = await waitFor(() => [...document.querySelectorAll(site.open)].find(visible));
    if (!openBtn) throw new Error('Bildersuche-Knopf nicht gefunden');
    openBtn.click();
    const input = await waitFor(() => {
      if (/\/member\/(login|register|signup)/.test(location.pathname)) return 'login';
      return document.querySelector(site.input);
    });
    if (input === 'login') throw new Error('bitte zuerst einloggen');
    if (!input) throw new Error('Upload-Feld nicht gefunden');
    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    // Press the site's search/confirm button once it is usable, until the results page shows.
    for (const end = Date.now() + 30000; Date.now() < end && !site.done(); ) {
      const btn = document.querySelector(site.submit);
      if (btn && visible(btn) && !btn.disabled) {
        btn.click();
        await sleep(1200);
      } else {
        await sleep(200);
      }
    }
    if (!site.done()) throw new Error('keine Ergebnisse erhalten');
  }
  if (site) {
    chrome.runtime.sendMessage({ plusImgSearch: 'take' }).then((r) => {
      if (!r || !r.dataUrl) return;
      toast('Bildersuche wird gestartet …');
      runImageSearch(r.dataUrl).catch((e) => {
        toast(`Bildersuche fehlgeschlagen: ${e.message}`);
        chrome.runtime.sendMessage({ plusImgSearch: 'failed', reason: e.message }).catch(() => {});
      });
    }).catch(() => {});
  }

  chrome.runtime.onMessage.addListener((msg, _s, send) => {
    if (!msg || !msg.plusRevImg) return;
    if (msg.plusRevImg === 'get') send({ url: last });
    else if (msg.plusRevImg === 'toast') toast(msg.text);
  });
})();
