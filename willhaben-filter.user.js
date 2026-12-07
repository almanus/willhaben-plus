// ==UserScript==
// @name         Willhaben Hardware Filter
// @namespace    https://willhaben-filter
// @version      1.1.0
// @description  Filter search results by chip, storage and RAM — chip filter works across all pages via URL, storage/RAM filter works on each page with auto-persistence
// @author       You
// @match        *://*.willhaben.at/iad/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  // Skip detail pages (they have /d/ in the URL)
  if (/\/d\//.test(window.location.pathname)) return;

  // ── Matching tables ───────────────────────────────────────────────────────

  const GB = n => [`${n}gb`, `${n} gb`];
  const TB = n => [`${n}tb`, `${n} tb`, `${n * 1000}gb`, `${n * 1000} gb`];

  const STORAGE_TERMS = {
    'any':  null,
    '256':  GB(256),
    '512':  GB(512),
    '≥1tb': [...TB(1), ...TB(2), ...TB(4), ...TB(8)],
    '≥2tb': [...TB(2), ...TB(4), ...TB(8)],
  };

  // RAM: include all common values ≥ the chosen minimum
  const RAM_TERMS = {
    'any':   null,
    '8':     GB(8),
    '≥16':   [...GB(16), ...GB(24), ...GB(32), ...GB(36), ...GB(48), ...GB(64), ...GB(96), ...GB(128)],
    '≥24':   [...GB(24), ...GB(32), ...GB(36), ...GB(48), ...GB(64), ...GB(96), ...GB(128)],
    '≥32':   [...GB(32), ...GB(36), ...GB(48), ...GB(64), ...GB(96), ...GB(128)],
  };

  function hasAnyTerm(text, terms) {
    if (!terms) return true;
    return terms.some(t => text.includes(t));
  }

  // ── localStorage keys ─────────────────────────────────────────────────────

  const LS = {
    chipSel:    'wg_chip_sel',    // dropdown value ('M4', 'custom', 'any', …)
    chipKw:     'wg_chip_kw',     // actual string injected into keyword URL
    customChip: 'wg_custom_chip', // free-text custom chip value
    storage:    'wg_storage',
    ram:        'wg_ram',
  };

  // ── State (restored from localStorage) ───────────────────────────────────

  const state = {
    chipSel:    localStorage.getItem(LS.chipSel)    || 'any',
    customChip: localStorage.getItem(LS.customChip) || '',
    storage:    localStorage.getItem(LS.storage)    || 'any',
    ram:        localStorage.getItem(LS.ram)        || 'any',
  };

  // ── Card detection ────────────────────────────────────────────────────────
  // Multiple strategies — most stable first

  function findCards() {
    // 1. Most reliable: data-testid prefixed with known patterns
    for (const prefix of ['advert-summary-', 'search-result-entry-', 'ad-entry-']) {
      const cards = [...document.querySelectorAll(`[data-testid^="${prefix}"]`)];
      if (cards.length) return cards;
    }
    // 2. article elements that contain a /d/ link
    const articles = [...document.querySelectorAll('article')]
      .filter(a => a.querySelector('a[href*="/d/"]'));
    if (articles.length) return articles;

    // 3. Walk up from each /d/ link to find its card container
    const links = [...document.querySelectorAll('a[href*="/d/"]')];
    const seen = new Set();
    const cards = [];
    for (const link of links) {
      let el = link.parentElement;
      for (let i = 0; i < 6 && el; i++, el = el.parentElement) {
        if (seen.has(el)) break;
        const tag = el.tagName;
        const tid = el.getAttribute('data-testid') || '';
        if (tag === 'ARTICLE' || tag === 'LI' || tid.includes('result') || tid.includes('entry') || tid.includes('advert')) {
          seen.add(el);
          cards.push(el);
          break;
        }
      }
    }
    return cards;
  }

  // ── DOM filtering (storage + RAM) ─────────────────────────────────────────

  let filterTimer;
  function applyFilters() {
    clearTimeout(filterTimer);
    filterTimer = setTimeout(_doFilter, 60);
  }

  function _doFilter() {
    const cards = findCards();
    const storageTerms = STORAGE_TERMS[state.storage];
    const ramTerms     = RAM_TERMS[state.ram];
    const activeFilter = storageTerms || ramTerms;

    let shown = 0;
    for (const card of cards) {
      const text = (card.innerText || '').toLowerCase();
      const ok = hasAnyTerm(text, storageTerms) && hasAnyTerm(text, ramTerms);
      card.style.display = ok ? '' : 'none';
      if (ok) shown++;
    }

    const counter = document.getElementById('wg-counter');
    if (counter) {
      if (activeFilter) {
        counter.textContent = `Showing ${shown} of ${cards.length} listings on this page`;
        counter.style.display = 'block';
      } else {
        counter.style.display = 'none';
      }
    }
  }

  // ── Chip: URL keyword injection ───────────────────────────────────────────

  function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  function applyChipUrl(chipSel, customValue) {
    const url  = new URL(location.href);
    const prev = localStorage.getItem(LS.chipKw) || '';
    let kw = url.searchParams.get('keyword') || '';

    // Remove previously injected chip term
    if (prev) {
      kw = kw.replace(new RegExp('(^|\\s)' + escRe(prev) + '(\\s|$)', 'gi'), ' ').trim();
    }

    const newKw = chipSel === 'custom' ? customValue.trim()
                : chipSel !== 'any'    ? chipSel
                : '';

    if (newKw) {
      kw = (kw + ' ' + newKw).replace(/\s+/g, ' ').trim();
      localStorage.setItem(LS.chipKw, newKw);
    } else {
      localStorage.removeItem(LS.chipKw);
    }

    localStorage.setItem(LS.chipSel,    chipSel);
    localStorage.setItem(LS.customChip, customValue || '');

    url.searchParams.set('keyword', kw || '');
    url.searchParams.delete('page'); // always reset to page 1 when chip changes
    location.href = url.toString();
  }

  function clearAll() {
    const prevKw = localStorage.getItem(LS.chipKw) || '';
    Object.values(LS).forEach(k => localStorage.removeItem(k));

    if (prevKw) {
      const url = new URL(location.href);
      let kw = (url.searchParams.get('keyword') || '')
        .replace(new RegExp('(^|\\s)' + escRe(prevKw) + '(\\s|$)', 'gi'), ' ').trim();
      url.searchParams.set('keyword', kw);
      url.searchParams.delete('page');
      location.href = url.toString();
      return;
    }

    // No chip filter — reset DOM filters in-place
    state.chipSel = 'any'; state.storage = 'any'; state.ram = 'any';
    document.getElementById('wg-chip-sel').value    = 'any';
    document.getElementById('wg-storage-sel').value = 'any';
    document.getElementById('wg-ram-sel').value     = 'any';
    document.getElementById('wg-custom-wrap').style.display = 'none';
    applyFilters();
  }

  // ── Build filter bar HTML ─────────────────────────────────────────────────

  function sel(val, cur) { return val === cur ? 'selected' : ''; }

  function buildBar() {
    const bar = document.createElement('div');
    bar.id = 'wg-filter-bar';
    bar.innerHTML = `
<style>
#wg-filter-bar {
  background:#fff; border:1px solid #ddd; border-left:4px solid #e6000a;
  border-radius:8px; padding:12px 16px; margin-bottom:16px;
  font:13px/1.4 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;
  box-shadow:0 2px 10px rgba(0,0,0,.07);
  position:sticky; top:70px; z-index:9998;
  box-sizing:border-box;
}
#wg-filter-bar *{box-sizing:border-box;}
#wg-top-row{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;}
#wg-title{font-weight:700;font-size:13px;color:#1a1a1a;display:flex;align-items:center;gap:6px;}
#wg-clear{background:none;border:1px solid #ddd;border-radius:5px;padding:3px 10px;
  font:11px -apple-system,sans-serif;color:#666;cursor:pointer;}
#wg-clear:hover{background:#f5f5f5;color:#333;}
#wg-controls{display:flex;align-items:center;gap:14px;flex-wrap:wrap;}
.wg-group{display:flex;align-items:center;gap:6px;}
.wg-label{font-size:12px;font-weight:600;color:#555;white-space:nowrap;}
.wg-sel{border:1px solid #ccc;border-radius:5px;padding:5px 8px;
  font:12px -apple-system,sans-serif;color:#1a1a1a;background:#fafafa;
  cursor:pointer;min-width:90px;}
.wg-sel:focus{outline:none;border-color:#e6000a;}
#wg-custom-wrap{display:flex;align-items:center;gap:6px;}
#wg-custom-input{border:1px solid #ccc;border-radius:5px;padding:5px 8px;
  font:12px -apple-system,sans-serif;width:120px;}
#wg-custom-input:focus{outline:none;border-color:#e6000a;}
#wg-apply-btn{background:#e6000a;color:#fff;border:none;border-radius:5px;
  padding:5px 12px;font:600 12px -apple-system,sans-serif;cursor:pointer;}
#wg-apply-btn:hover{background:#c50008;}
#wg-counter{font-size:11px;color:#888;margin-top:8px;display:none;}
</style>
<div id="wg-top-row">
  <div id="wg-title">🔍 Hardware Filter</div>
  <button id="wg-clear">Clear all</button>
</div>
<div id="wg-controls">
  <div class="wg-group">
    <span class="wg-label">Chip</span>
    <select class="wg-sel" id="wg-chip-sel">
      <option value="any" ${sel('any', state.chipSel)}>Any</option>
      <optgroup label="Apple M4">
        <option value="M4 Max"  ${sel('M4 Max',  state.chipSel)}>M4 Max</option>
        <option value="M4 Pro"  ${sel('M4 Pro',  state.chipSel)}>M4 Pro</option>
        <option value="M4"      ${sel('M4',      state.chipSel)}>M4 (all)</option>
      </optgroup>
      <optgroup label="Apple M3">
        <option value="M3 Max"  ${sel('M3 Max',  state.chipSel)}>M3 Max</option>
        <option value="M3 Pro"  ${sel('M3 Pro',  state.chipSel)}>M3 Pro</option>
        <option value="M3"      ${sel('M3',      state.chipSel)}>M3 (all)</option>
      </optgroup>
      <optgroup label="Apple M2">
        <option value="M2 Max"  ${sel('M2 Max',  state.chipSel)}>M2 Max</option>
        <option value="M2 Pro"  ${sel('M2 Pro',  state.chipSel)}>M2 Pro</option>
        <option value="M2 Ultra"${sel('M2 Ultra',state.chipSel)}>M2 Ultra</option>
        <option value="M2"      ${sel('M2',      state.chipSel)}>M2 (all)</option>
      </optgroup>
      <optgroup label="Apple M1">
        <option value="M1 Max"  ${sel('M1 Max',  state.chipSel)}>M1 Max</option>
        <option value="M1 Pro"  ${sel('M1 Pro',  state.chipSel)}>M1 Pro</option>
        <option value="M1 Ultra"${sel('M1 Ultra',state.chipSel)}>M1 Ultra</option>
        <option value="M1"      ${sel('M1',      state.chipSel)}>M1 (all)</option>
      </optgroup>
      <optgroup label="Intel">
        <option value="i9"      ${sel('i9',      state.chipSel)}>Intel i9</option>
        <option value="i7"      ${sel('i7',      state.chipSel)}>Intel i7</option>
        <option value="i5"      ${sel('i5',      state.chipSel)}>Intel i5</option>
      </optgroup>
      <optgroup label="AMD">
        <option value="Ryzen 9" ${sel('Ryzen 9', state.chipSel)}>Ryzen 9</option>
        <option value="Ryzen 7" ${sel('Ryzen 7', state.chipSel)}>Ryzen 7</option>
        <option value="Ryzen 5" ${sel('Ryzen 5', state.chipSel)}>Ryzen 5</option>
      </optgroup>
      <option value="custom"    ${sel('custom',  state.chipSel)}>Custom…</option>
    </select>
  </div>
  <div id="wg-custom-wrap" style="display:${state.chipSel === 'custom' ? 'flex' : 'none'}">
    <input id="wg-custom-input" type="text" placeholder="e.g. Snapdragon X" value="${state.customChip}">
    <button id="wg-apply-btn">Search</button>
  </div>
  <div class="wg-group">
    <span class="wg-label">Storage</span>
    <select class="wg-sel" id="wg-storage-sel">
      <option value="any"  ${sel('any',  state.storage)}>Any</option>
      <option value="256"  ${sel('256',  state.storage)}>256 GB</option>
      <option value="512"  ${sel('512',  state.storage)}>512 GB</option>
      <option value="≥1tb" ${sel('≥1tb', state.storage)}>≥ 1 TB</option>
      <option value="≥2tb" ${sel('≥2tb', state.storage)}>≥ 2 TB</option>
    </select>
  </div>
  <div class="wg-group">
    <span class="wg-label">RAM</span>
    <select class="wg-sel" id="wg-ram-sel">
      <option value="any"  ${sel('any',  state.ram)}>Any</option>
      <option value="8"    ${sel('8',    state.ram)}>8 GB</option>
      <option value="≥16"  ${sel('≥16',  state.ram)}>≥ 16 GB</option>
      <option value="≥24"  ${sel('≥24',  state.ram)}>≥ 24 GB</option>
      <option value="≥32"  ${sel('≥32',  state.ram)}>≥ 32 GB</option>
    </select>
  </div>
</div>
<div id="wg-counter"></div>`;

    return bar;
  }

  // ── Inject bar and wire events ────────────────────────────────────────────

  function inject() {
    if (document.getElementById('wg-filter-bar')) return;

    const cards = findCards();
    if (!cards.length) return;

    const bar = buildBar();

    // Insert before the first card (inside its parent)
    const firstCard = cards[0];
    firstCard.parentElement.insertBefore(bar, firstCard);

    // ── Events ────────────────────────────────────────────────────────────

    const chipSel    = document.getElementById('wg-chip-sel');
    const customWrap = document.getElementById('wg-custom-wrap');
    const customInp  = document.getElementById('wg-custom-input');
    const applyBtn   = document.getElementById('wg-apply-btn');
    const storageSel = document.getElementById('wg-storage-sel');
    const ramSel     = document.getElementById('wg-ram-sel');
    const clearBtn   = document.getElementById('wg-clear');

    chipSel.addEventListener('change', () => {
      const v = chipSel.value;
      customWrap.style.display = v === 'custom' ? 'flex' : 'none';
      if (v !== 'custom') applyChipUrl(v, '');
    });

    applyBtn.addEventListener('click', () => applyChipUrl('custom', customInp.value));
    customInp.addEventListener('keydown', e => {
      if (e.key === 'Enter') applyChipUrl('custom', customInp.value);
    });

    storageSel.addEventListener('change', () => {
      state.storage = storageSel.value;
      localStorage.setItem(LS.storage, state.storage);
      applyFilters();
    });

    ramSel.addEventListener('change', () => {
      state.ram = ramSel.value;
      localStorage.setItem(LS.ram, state.ram);
      applyFilters();
    });

    clearBtn.addEventListener('click', clearAll);

    // Apply DOM filters immediately on page load
    applyFilters();

    // Re-apply when willhaben loads more cards into the container
    let mutationTimer;
    const observer = new MutationObserver(() => {
      clearTimeout(mutationTimer);
      mutationTimer = setTimeout(applyFilters, 150);
    });
    observer.observe(firstCard.parentElement, { childList: true });
  }

  // ── Wait for cards to appear (willhaben renders client-side) ─────────────

  function init() {
    if (findCards().length) {
      inject();
      return;
    }
    // Poll via MutationObserver until cards appear (up to 10s)
    let done = false;
    const obs = new MutationObserver(() => {
      if (done || !findCards().length) return;
      done = true;
      obs.disconnect();
      inject();
    });
    obs.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => { if (!done) obs.disconnect(); }, 10000);
  }

  init();

})();
