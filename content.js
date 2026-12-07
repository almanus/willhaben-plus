// Willhaben Plus — grabber content script
(function () {
  'use strict';

  // ── Selectors (all data-testid based — stable across CSS changes) ─────────
  const T = id => `[data-testid="${id}"]`;

  const SEL = {
    priceValue:   T('contact-box-price-box-price-value-0'),
    description:  T('ad-description-Beschreibung'),
    sellerNameTop:T('top-contact-box-seller-name'),
    sellerNameBot:T('bottom-contact-box-seller-name'),
    addrBoxTop:   T('top-contact-box-address-box'),
    addrBoxBot:   T('bottom-contact-box-address-box'),
    dealerBoxTop: T('ad-detail-contact-box-dealer-top'),  // exists only for Unternehmen
    adHeader:     T('ad-detail-header'),
    // Button insertion point (after this element)
    btnAnchorDealer: T('top-contact-box-seller-info-button'), // dealer: "Weitere Anzeigen"
    btnAnchorContact:T('contact-box-contact-button'),          // private fallback
  };

  // ── Utilities ─────────────────────────────────────────────────────────────

  function clean(s) { return (s || '').replace(/\s+/g, ' ').trim(); }

  // Preserve line breaks while collapsing horizontal whitespace within each line
  function cleanLines(s) {
    return (s || '')
      .split('\n')
      .map(line => line.replace(/\s+/g, ' ').trim())
      .filter(line => line.length > 0)
      .join('\n');
  }

  function ogMeta(prop) {
    return clean(document.querySelector(
      `meta[property="${prop}"], meta[name="${prop}"]`
    )?.getAttribute('content') || '');
  }

  // Strip CDN resize params for full-resolution image
  function fullRes(url) {
    if (!url || url.startsWith('data:')) return '';
    try {
      const u = new URL(url);
      ['width','height','crop','fit','auto','quality','format','w','h','q'].forEach(p => u.searchParams.delete(p));
      return u.toString();
    } catch { return url; }
  }

  // ── Core extraction ───────────────────────────────────────────────────────

  function extractListing() {
    const isDetail = /\/d\//.test(window.location.pathname) ||
                     /\/\d{6,}\/?$/.test(window.location.pathname);
    if (!isDetail) return null;

    const title       = clean(document.querySelector('h1')?.textContent) || ogMeta('og:title');
    const price       = extractPrice();
    const description = extractDescription();
    const location    = extractLocation();
    const seller      = extractSeller();
    const sellerType  = extractSellerType();
    const images      = extractImages();

    return { title, price, description, location, seller, sellerType, images, url: window.location.href };
  }

  function extractPrice() {
    // Primary: testid on the price value element
    const el = document.querySelector(SEL.priceValue);
    if (el) return clean(el.textContent);

    // Sticky header also has a price
    const sticky = document.querySelector(T('sticky-header-price'));
    if (sticky) return clean(sticky.textContent);

    // Fallback: any leaf element that looks like a price
    for (const el of document.querySelectorAll('span, strong, b, h2, h3')) {
      if (el.children.length) continue;
      const t = el.textContent.trim();
      if (/^€\s*[\d.,]+$/.test(t)) return clean(t);
    }
    return '';
  }

  function extractDescription() {
    // Primary: willhaben uses testid "ad-description-Beschreibung"
    // Use innerText so the browser gives us text with visual line breaks preserved
    const el = document.querySelector(SEL.description);
    if (el) return cleanLines(el.innerText || el.textContent);

    // Fallback: look for a section with "Beschreibung" as header
    for (const h of document.querySelectorAll('h2, h3, h4, strong')) {
      if (!/^Beschreibung$/i.test(h.textContent.trim())) continue;
      let sib = h.nextElementSibling;
      while (sib) {
        const t = cleanLines(sib.innerText || sib.textContent);
        if (t.length > 40) return t;
        sib = sib.nextElementSibling;
      }
    }

    return ogMeta('og:description');
  }

  function extractLocation() {
    // Best: full dealer address box (has street + city + district)
    const addrTop = document.querySelector(SEL.addrBoxTop);
    if (addrTop) return clean(addrTop.textContent);

    const addrBot = document.querySelector(SEL.addrBoxBot);
    if (addrBot) return clean(addrBot.textContent);

    // For private sellers: location is displayed under the title in the header
    const header = document.querySelector(SEL.adHeader);
    if (header) {
      // Walk children looking for an address-pattern text node
      for (const el of header.querySelectorAll('*')) {
        if (el.children.length) continue;
        const t = clean(el.textContent);
        if (/\d{4}\s+\w+/.test(t) && t.length < 150) return t;
      }
    }

    // Fallback: scan page for Austrian postal-code pattern
    for (const el of document.querySelectorAll('span, p, div, li')) {
      if (el.children.length) continue;
      const t = clean(el.textContent);
      if (/\d{4}\s+\w+/.test(t) && t.length < 150) return t;
    }

    return '';
  }

  function extractSeller() {
    const top = document.querySelector(SEL.sellerNameTop);
    if (top) return clean(top.textContent);

    const bot = document.querySelector(SEL.sellerNameBot);
    if (bot) return clean(bot.textContent);

    // Private seller: name is in a different element
    const privateName = document.querySelector(T('top-contact-box-private-name'));
    if (privateName) return clean(privateName.textContent);

    return '';
  }

  function extractSellerType() {
    // "dealer" in the testid → Unternehmen; absent → Privat
    if (document.querySelector(SEL.dealerBoxTop)) return 'Unternehmen';

    // Double-check with "dealer-bottom"
    if (document.querySelector(T('ad-detail-contact-box-dealer-bottom'))) return 'Unternehmen';

    // If a seller name was found at all, it's private
    const hasSeller = document.querySelector(SEL.sellerNameTop) || document.querySelector(SEL.sellerNameBot);
    if (hasSeller) return 'Privat';

    return '';
  }

  function extractImages() {
    const seen = new Set();
    const imgs = [];

    function add(url) {
      url = fullRes(url);
      if (!url || seen.has(url)) return;
      seen.add(url);
      imgs.push(url);
    }

    // Primary: iterate image-0, image-1, image-2 … until none found
    // These are the <img> elements inside carousel cells
    for (let i = 0; i < 50; i++) {
      const imgEl = document.querySelector(T(`image-${i}`));
      if (!imgEl) break;
      add(imgEl.src || imgEl.getAttribute('data-src') || '');
    }

    // Also check background-image-N divs (willhaben renders images as CSS backgrounds too)
    // Only needed if the img elements had no src (lazy-loaded)
    if (!imgs.length) {
      for (let i = 0; i < 50; i++) {
        const bgEl = document.querySelector(T(`background-image-${i}`));
        if (!bgEl) break;
        const style = bgEl.getAttribute('style') || '';
        const m = style.match(/url\(["']?([^"')]+)["']?\)/);
        if (m) add(m[1]);
        // Also check any child img
        const child = bgEl.querySelector('img');
        if (child) add(child.src || child.getAttribute('data-src') || '');
      }
    }

    // Last resort: thumbnail images (lower res but always loaded)
    if (!imgs.length) {
      for (let i = 0; i < 50; i++) {
        const thumb = document.querySelector(T(`thumbnail-${i}`));
        if (!thumb) break;
        add(thumb.src || thumb.getAttribute('data-src') || '');
      }
    }

    return imgs;
  }

  // ── In-page button injection ──────────────────────────────────────────────

  function injectButton() {
    const isDetail = /\/d\//.test(window.location.pathname) ||
                     /\/\d{6,}\/?$/.test(window.location.pathname);
    if (!isDetail || document.getElementById('wg-host')) return;

    const host = document.createElement('div');
    host.id = 'wg-host';

    const shadow = host.attachShadow({ mode: 'closed' });

    shadow.innerHTML = `
      <style>
        :host { all: initial; display: block; }
        #wg-btn {
          display: flex; align-items: center; justify-content: center; gap: 8px;
          width: 100%; padding: 12px 16px; margin: 12px 0 4px;
          background: #e6000a; color: #fff;
          border: none; border-radius: 6px;
          font: 600 14px/1 -apple-system, BlinkMacSystemFont, sans-serif;
          cursor: pointer; white-space: nowrap;
          box-shadow: 0 2px 8px rgba(230,0,10,0.25);
          transition: filter 0.15s, transform 0.1s;
          box-sizing: border-box;
        }
        #wg-btn:hover  { filter: brightness(1.08); }
        #wg-btn:active { transform: scale(0.98); }
        #wg-btn:disabled { opacity: 0.55; cursor: default; }
        #wg-toast {
          position: fixed; bottom: 20px; right: 20px; z-index: 2147483647;
          background: #111; color: #fff; border-radius: 8px;
          padding: 9px 16px; font: 13px -apple-system, sans-serif;
          opacity: 0; transition: opacity 0.25s; pointer-events: none;
        }
        #wg-toast.show { opacity: 1; }
      </style>
      <button id="wg-btn">📋 Grab listing</button>
      <div id="wg-toast"></div>
    `;

    const btn   = shadow.getElementById('wg-btn');
    const toast = shadow.getElementById('wg-toast');
    let toastTimer;

    function showToast(msg, ms = 2800) {
      toast.textContent = msg;
      toast.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toast.classList.remove('show'), ms);
    }

    btn.addEventListener('click', () => {
      btn.disabled = true;
      btn.textContent = '⏳ Extracting…';
      const data = extractListing();
      if (!data) {
        showToast('❌ Could not extract listing data');
        btn.textContent = '📋 Grab listing';
        btn.disabled = false;
        return;
      }
      chrome.storage.local.set({ wg_listing: data }, () => {
        // Open the extension popup immediately
        chrome.runtime.sendMessage({ action: 'openPopup' });
        btn.textContent = '✓ Opening…';
        setTimeout(() => {
          btn.textContent = '📋 Grab listing';
          btn.disabled = false;
        }, 2000);
      });
    });

    // Insert host into the sidebar at the right location
    function mount() {
      // Dealer listing: insert after "Weitere Anzeigen von diesem Shop"
      const afterDealer = document.querySelector(SEL.btnAnchorDealer);
      if (afterDealer) {
        afterDealer.insertAdjacentElement('afterend', host);
        return true;
      }
      // Private listing: insert after "Anbieter kontaktieren" button's container
      const contactBtn = document.querySelector(SEL.btnAnchorContact);
      if (contactBtn) {
        // Walk up to find the buttons wrapper
        let node = contactBtn.parentElement;
        for (let i = 0; i < 5 && node; i++) {
          if (node.querySelectorAll('a, button').length >= 2) {
            node.insertAdjacentElement('afterend', host);
            return true;
          }
          node = node.parentElement;
        }
        contactBtn.insertAdjacentElement('afterend', host);
        return true;
      }
      return false;
    }

    if (!mount()) {
      // Retry after dynamic content loads
      setTimeout(() => {
        if (!mount()) {
          // Floating fallback
          Object.assign(host.style, {
            position: 'fixed', bottom: '24px', right: '24px', zIndex: '2147483647',
          });
          btn.style.margin = '0';
          document.body.appendChild(host);
        }
      }, 1800);
    }
  }

  // ── Message listener (popup requests data) ────────────────────────────────

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.action === 'extractListing') {
      sendResponse(extractListing());
    }
    return false;
  });

  // ── Init ──────────────────────────────────────────────────────────────────

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', injectButton);
  } else {
    injectButton();
  }

})();
