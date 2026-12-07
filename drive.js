// Willhaben Plus — drive time
// Puts "🚗 2 Std. 41 Min. · 241 km" under the seller's address on listing
// pages. The calculation (location, geocoding, routing) runs in background.js.
(function () {
  'use strict';

  const BOX_SEL = '[data-testid="top-contact-box-address-box"], [data-testid="bottom-contact-box-address-box"]';

  // ── Address parsing ───────────────────────────────────────────────────────
  // Private: "4910 Ried im Innkreis" / "Oberösterreich"
  // Dealer:  "Hauptstraße 12" / "1100 Wien, 10. Bezirk, Favoriten" / …
  function parseAddress(box) {
    const lines = [...box.children]
      .filter(el => !el.classList.contains('whp-drive'))
      .map(el => (el.innerText || el.textContent || '').trim())
      .filter(Boolean);
    if (!lines.length) lines.push(...(box.innerText || '').split('\n').map(s => s.trim()).filter(Boolean));

    const idx = lines.findIndex(l => /^\d{4,5}\s+\S/.test(l));
    if (idx === -1) return { street: '', postcode: '', city: (lines[0] || '').split(',')[0].trim() };
    const m = lines[idx].match(/^(\d{4,5})\s+(.+)$/);
    return {
      street: idx > 0 ? lines[idx - 1] : '',
      postcode: m[1],
      city: m[2].split(',')[0].trim(),
    };
  }

  // ── Formatting ────────────────────────────────────────────────────────────
  function fmtDuration(sec) {
    const min = Math.max(1, Math.round(sec / 60));
    if (min < 60) return `${min} Min.`;
    const h = Math.floor(min / 60), m = min % 60;
    return m ? `${h} Std. ${m} Min.` : `${h} Std.`;
  }
  function fmtDistance(m) {
    return m < 10000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(m / 1000)} km`;
  }

  // ── Badge ─────────────────────────────────────────────────────────────────
  function makeBadge() {
    const a = document.createElement('a');
    a.className = 'whp-drive whp-drive--loading';
    a.target = '_blank';
    a.rel = 'noopener';
    setText(a, 'Fahrzeit wird berechnet…');
    return a;
  }

  function setText(badge, text) {
    badge.innerHTML = '<span class="whp-drive__icon">🚗</span><span></span>';
    badge.lastChild.textContent = text;
  }

  function render(badge, res, addr) {
    badge.classList.remove('whp-drive--loading', 'whp-drive--error');
    const dest = res?.dest ? `${res.dest.lat},${res.dest.lon}` : [addr.street, addr.postcode, addr.city, 'Österreich'].filter(Boolean).join(', ');
    // No origin in the link: Google Maps starts from the device's own location
    badge.href = 'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + encodeURIComponent(dest);

    if (res?.ok) {
      setText(badge, `${fmtDuration(res.duration)} · ${fmtDistance(res.distance)}`);
      badge.title = `Fahrzeit mit dem Auto${res.originLabel ? ' ab ' + res.originLabel : ''} (ohne Verkehr, OpenStreetMap/OSRM). Klick öffnet die Route in Google Maps.`;
      return;
    }
    badge.classList.add('whp-drive--error');
    if (res?.error === 'no-origin') {
      setText(badge, 'Standort fehlt – im Popup unter „Ansicht“ festlegen');
      badge.title = 'Chrome konnte deinen Standort nicht ermitteln. Lege im Willhaben-Plus-Popup einen Startort fest.';
    } else if (res?.error === 'geocode') {
      setText(badge, 'Route in Google Maps öffnen');
      badge.title = 'Ort konnte nicht automatisch gefunden werden.';
    } else {
      setText(badge, 'Fahrzeit nicht verfügbar – Route öffnen');
      badge.title = res?.error || '';
    }
  }

  // ── Main ──────────────────────────────────────────────────────────────────
  let enabled = true;

  // willhaben has its own light/dark toggle (not prefers-color-scheme) →
  // read the page background to pick a readable badge colour
  function syncTheme() {
    const m = getComputedStyle(document.body).backgroundColor.match(/\d+/g);
    if (!m) return;
    const lum = (0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2]) / 255;
    document.documentElement.classList.toggle('whp-dark', lum < 0.45);
  }

  function update() {
    syncTheme();
    if (!enabled) {
      document.querySelectorAll('.whp-drive').forEach(b => b.remove());
      return;
    }
    for (const box of document.querySelectorAll(BOX_SEL)) {
      const addr = parseAddress(box);
      if (!addr.postcode && !addr.city) continue;
      const key = [addr.street, addr.postcode, addr.city].join('|');

      // appended as the last line inside the (flex-column) address box so it
      // lines up with the address text
      let badge = box.querySelector(':scope > .whp-drive');
      if (!badge) {
        badge = makeBadge();
        box.appendChild(badge);
      } else if (badge.dataset.for === key) {
        continue;                                    // already done for this address
      }
      badge.dataset.for = key;
      requestDrive(addr).then(res => {
        if (badge.dataset.for === key) render(badge, res, addr);
      });
    }
  }

  // Both address boxes (top + bottom) share one request
  const inflight = new Map();
  function requestDrive(addr) {
    const key = [addr.street, addr.postcode, addr.city].join('|');
    if (!inflight.has(key)) {
      inflight.set(key, new Promise(resolve => {
        chrome.runtime.sendMessage({ action: 'driveTime', address: addr }, res => {
          if (chrome.runtime.lastError) res = { ok: false, error: chrome.runtime.lastError.message };
          resolve(res);
          if (!res?.ok) setTimeout(() => inflight.delete(key), 1000);   // allow retry
        });
      }));
    }
    return inflight.get(key);
  }

  let timer;
  function schedule() { clearTimeout(timer); timer = setTimeout(update, 250); }

  chrome.storage.sync.get({ whp_drive: { enabled: true } }, ({ whp_drive }) => {
    enabled = whp_drive.enabled !== false;
    schedule();
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.whp_drive) {
      enabled = changes.whp_drive.newValue?.enabled !== false;
      // origin may have changed → recalculate everything
      inflight.clear();
      document.querySelectorAll('.whp-drive').forEach(b => b.remove());
      schedule();
    }
    if (area === 'local' && changes.whp_pos) {
      inflight.clear();
      document.querySelectorAll('.whp-drive').forEach(b => { delete b.dataset.for; });
      schedule();
    }
  });
})();
