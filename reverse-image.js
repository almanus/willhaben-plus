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

  chrome.runtime.onMessage.addListener((msg, _s, send) => {
    if (!msg || !msg.plusRevImg) return;
    if (msg.plusRevImg === 'get') send({ url: last });
    else if (msg.plusRevImg === 'toast') toast(msg.text);
  });
})();
