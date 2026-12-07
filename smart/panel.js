// Willhaben Plus — Smart-Filter panel
// On search pages: scans up to N×200 results, detects the category, extracts
// category-specific facets (smart/facets.js) and lets the user filter ALL scanned
// results — not just the 30 cards willhaben shows. Optional Claude (Haiku) filter.
(function () {
  'use strict';
  const WHP = window.WHP = window.WHP || {};
  const D = WHP.data;

  const SMART_DEFAULTS = { enabled: true, autoScan: true, maxPages: 5 };
  const AI_DEFAULTS = { deep: false };
  const PAGE_SIZE = 60;          // cards rendered per "Mehr anzeigen"
  const AI_CHUNK = 40;           // listings per Claude request
  const AI_FIRST_CHUNK = 15;     // smaller first request → first answer + estimate sooner
  const AI_MAX = 600;            // listings sent per AI run
  const DEEP_MAX = 150;          // full descriptions fetched per AI run

  // ── State ─────────────────────────────────────────────────────────────────
  let cfg = { ...SMART_DEFAULTS };
  let aiCfg = { ...AI_DEFAULTS };
  let hasKey = false;
  let origin = null;
  // drive time on cards (shares the whp_drive setting with the listing-page badge)
  let driveOn = true;                    // whp_drive.enabled && whp_drive.cards !== false
  const drive = new Map();               // listing id → {duration, distance} | {none:true} | 'pending'
  let driveError = '';
  let S = null;

  function freshState(key) {
    return {
      key,
      ctx: null, profile: null, facets: [],
      listings: [], values: new Map(),
      page: 0, rowsFound: 0, scanning: false, scanError: '', abort: null,
      sel: {}, unknown: {}, price: { min: null, max: null }, words: '', wordMode: 'mit', sort: 'relevance',
      ai: { query: '', running: false, done: 0, total: 0, phase: '', results: new Map(), applied: false, error: '' },
      shown: PAGE_SIZE, openFacet: null, facetSearch: '', moreOpen: false,
    };
  }

  // ── Helpers ───────────────────────────────────────────────────────────────
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtInt = n => Number(n || 0).toLocaleString('de-AT');
  const fmtPrice = l => l.price != null ? '€ ' + l.price.toLocaleString('de-AT', { maximumFractionDigits: 2 }) : (l.priceText || 'Preis k. A.');
  const natural = (a, b) => String(a).localeCompare(String(b), 'de', { numeric: true, sensitivity: 'base' });

  function ago(ms) {
    const min = Math.round((Date.now() - ms) / 60000);
    if (min < 60) return `vor ${Math.max(1, min)} Min.`;
    const h = Math.round(min / 60);
    if (h < 24) return `vor ${h} Std.`;
    const d = Math.round(h / 24);
    return d === 1 ? 'gestern' : `vor ${d} Tagen`;
  }

  function searchKey() {
    const u = new URL(location.href);
    u.searchParams.delete('page');
    u.searchParams.delete('rows');
    u.searchParams.delete('sfId');
    u.searchParams.delete('isNavigation');
    return u.pathname + '?' + u.searchParams.toString();
  }

  function isSearchPage() {
    if (/\/d\//.test(location.pathname)) return false;
    return !!document.querySelector('a[data-testid^="search-result-entry-header-"]');
  }

  function nativeResults() {
    return document.getElementById('skip-to-resultlist');
  }

  function syncTheme() {
    const m = getComputedStyle(document.body).backgroundColor.match(/\d+/g);
    if (m) document.documentElement.classList.toggle('whp-dark', (0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2]) / 255 < 0.45);
  }

  // ── Facets ────────────────────────────────────────────────────────────────
  function facetsApi() { return WHP.facets; }

  function setupProfile() {
    const F = facetsApi();
    if (!F) { S.profile = { id: 'none', label: 'Alle Kategorien' }; S.facets = []; return; }
    try {
      S.profile = F.detectProfile(S.ctx, S.listings) || { id: 'generic', label: 'Allgemein', facets: [] };
      S.facets = F.facetsFor(S.profile) || [];
    } catch (e) {
      console.warn('[Willhaben Plus] facets', e);
      S.profile = { id: 'generic', label: 'Allgemein' }; S.facets = [];
    }
  }

  function extractFor(l) {
    const F = facetsApi();
    if (!F || !S.facets.length) { S.values.set(l.id, {}); return; }
    let v = {};
    try { v = F.extract(S.profile, l) || {}; } catch (e) { console.warn('[Willhaben Plus] extract', e); }
    S.values.set(l.id, v);
  }

  // ── Filtering ─────────────────────────────────────────────────────────────
  // Word filter: "mit" = listing must contain ALL words, "ohne" = must contain NONE.
  // Whole-word matching ("m5" ≠ "m55"); "16 GB" and "16gb" are treated the same.
  const squashUnits = t => t.toLowerCase().replace(/(\d)\s+(gb|tb|mb|zoll|mm|cm|kg|w|wh|mah|hz)\b/g, '$1$2');
  const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let wordCache = { src: null, list: [] };
  function wordList() {
    if (wordCache.src !== S.words) {
      const list = squashUnits(S.words).split(/[,;]+|\s+/).map(w => w.trim()).filter(Boolean)
        .map(w => ({ w, re: new RegExp('(^|[^a-z0-9äöüß])' + reEsc(w) + '(?=$|[^a-z0-9äöüß])', 'i') }));
      wordCache = { src: S.words, list };
    }
    return wordCache.list;
  }
  function textOf(l) {
    if (l._norm == null || l._normSrc !== l.text) { l._norm = squashUnits(l.text); l._normSrc = l.text; }
    return l._norm;
  }

  function facetActive(f) {
    const s = S.sel[f.id];
    if (s == null) return false;
    if (f.type === 'enum') return s.size > 0;
    if (f.type === 'range') return s.min != null || s.max != null;
    if (f.type === 'bool') return s === true || s === false;
    return false;
  }

  function passFacet(f, v) {
    const s = S.sel[f.id];
    const empty = v == null || (Array.isArray(v) && !v.length);
    if (empty) return !!S.unknown[f.id];
    if (f.type === 'enum') return Array.isArray(v) ? v.some(x => s.has(x)) : s.has(v);
    if (f.type === 'range') return (s.min == null || v >= s.min) && (s.max == null || v <= s.max);
    if (f.type === 'bool') return v === s;
    return true;
  }

  function passes(l, skipFacet, words, opts = {}) {
    const p = S.price;
    if (p.min != null || p.max != null) {
      if (l.price == null) return false;
      if (p.min != null && l.price < p.min) return false;
      if (p.max != null && l.price > p.max) return false;
    }
    if (words.length) {
      const t = textOf(l);
      if (S.wordMode === 'ohne' ? words.some(x => x.re.test(t)) : !words.every(x => x.re.test(t))) return false;
    }
    const vals = S.values.get(l.id) || {};
    for (const f of S.facets) {
      if (f.id === skipFacet || !facetActive(f)) continue;
      if (!passFacet(f, vals[f.id])) return false;
    }
    if (S.ai.applied && !opts.ignoreAi) {
      const r = S.ai.results.get(l.id);
      if (!r || !r.match) return false;
    }
    return true;
  }

  function isFiltering() {
    return S.facets.some(facetActive) || S.price.min != null || S.price.max != null ||
      wordList().length > 0 || S.ai.applied || S.sort !== 'relevance';
  }

  function filtered() {
    const words = wordList();
    const out = S.listings.filter(l => passes(l, null, words));
    const dist = l => D.distanceKm(origin, l) ?? Infinity;
    switch (S.sort) {
      case 'price-asc': out.sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity)); break;
      case 'price-desc': out.sort((a, b) => (b.price ?? -1) - (a.price ?? -1)); break;
      case 'newest': out.sort((a, b) => b.published - a.published); break;
      case 'distance': out.sort((a, b) => dist(a) - dist(b)); break;
      case 'drive': {
        const dur = l => { const d = drive.get(l.id); return d && d.duration != null ? d.duration : Infinity; };
        out.sort((a, b) => dur(a) - dur(b));
        break;
      }
    }
    return out;
  }

  // Faceted counts: values of facet f among listings passing every OTHER filter
  function facetStats(f) {
    const words = wordList();
    const counts = new Map();
    let unknown = 0, min = Infinity, max = -Infinity, total = 0;
    for (const l of S.listings) {
      if (!passes(l, f.id, words)) continue;
      total++;
      const v = (S.values.get(l.id) || {})[f.id];
      if (v == null || (Array.isArray(v) && !v.length)) { unknown++; continue; }
      if (f.type === 'range') { if (v < min) min = v; if (v > max) max = v; counts.set(v, (counts.get(v) || 0) + 1); continue; }
      for (const x of Array.isArray(v) ? v : [v]) counts.set(String(x), (counts.get(String(x)) || 0) + 1);
    }
    return { counts, unknown, min, max, total };
  }

  // Facets worth showing: at least one listing has a value
  function visibleFacets() {
    return S.facets.filter(f => {
      if (facetActive(f)) return true;
      for (const v of S.values.values()) { const x = v[f.id]; if (x != null && !(Array.isArray(x) && !x.length)) return true; }
      return false;
    });
  }

  // ── Scanning ──────────────────────────────────────────────────────────────
  async function scan(pages) {
    if (S.scanning) return;
    const my = S;
    my.scanning = true; my.scanError = '';
    my.abort = new AbortController();
    render();
    const pageUrl = location.href;
    try {
      const target = my.page + pages;
      while (my.page < target) {
        if (my.page > 0 && my.listings.length >= my.rowsFound) break;
        const r = await D.fetchSearchPage(pageUrl, my.page + 1, my.abort.signal);
        if (S !== my) return;                       // navigated away
        my.page++;
        my.rowsFound = r.rowsFound;
        if (!my.ctx) {
          my.ctx = r.ctx;
          if (!my.ctx.categoryIds.length) my.ctx.categoryIds = D.inferCategory(r.listings);
        }
        const seen = new Set(my.listings.map(l => l.id));
        const fresh = r.listings.filter(l => !seen.has(l.id));
        my.listings.push(...fresh);
        if (!my.profile) setupProfile();
        fresh.forEach(extractFor);
        render();
        if (!r.listings.length) break;
        await new Promise(res => setTimeout(res, 250));
      }
    } catch (e) {
      if (e.name !== 'AbortError') my.scanError = e.message;
    } finally {
      my.scanning = false;
      if (S === my) render();
    }
  }

  // ── AI filter ─────────────────────────────────────────────────────────────
  function sendMsg(msg) {
    return new Promise(resolve => chrome.runtime.sendMessage(msg, res => {
      resolve(chrome.runtime.lastError ? { ok: false, error: chrome.runtime.lastError.message } : res);
    }));
  }

  async function runAi(query) {
    const my = S;
    const ai = my.ai;
    query = query.trim();
    if (!query || ai.running) return;
    if (!hasKey) { ai.error = 'Kein API-Schlüssel – im Popup unter „Smart-Filter“ hinterlegen.'; ai.finishedAt = 0; render(); return; }

    const words = wordList();
    let cands = my.listings.filter(l => passes(l, null, words, { ignoreAi: true }));
    const capped = cands.length > AI_MAX;
    cands = cands.slice(0, AI_MAX);
    if (!cands.length) { ai.error = 'Keine Anzeigen zum Prüfen – lockere zuerst die anderen Filter.'; ai.finishedAt = 0; render(); return; }

    const run = {};                                   // identity token: a cancel or a new run invalidates it
    Object.assign(ai, {
      query, running: true, run, done: 0, total: cands.length, checked: cands.length,
      results: new Map(), applied: true, error: '', note: capped ? `Nur die ersten ${AI_MAX} Treffer werden geprüft – grenze vorher mit Filtern ein.` : '',
      startedAt: Date.now(), firstAnswerAt: 0, finishedAt: 0, cancelled: false, phase: '',
    });
    startTicker();
    render();

    try {
      if (aiCfg.deep) {
        const deep = cands.slice(0, DEEP_MAX).filter(l => l.description == null);
        ai.phase = 'deep'; ai.done = 0; ai.total = deep.length; render();
        await D.pool(deep, 4, async l => {
          if (ai.run !== run) return;
          try { await D.fetchDescription(l); extractFor(l); } catch {}
          ai.done++; if (ai.done % 5 === 0) render();
        });
      }
      if (ai.run !== run) return;
      ai.phase = 'ai'; ai.done = 0; ai.total = cands.length; render();

      // small first batch → first answer (and a time estimate) arrives quickly
      const chunks = [cands.slice(0, AI_FIRST_CHUNK)];
      for (let i = AI_FIRST_CHUNK; i < cands.length; i += AI_CHUNK) chunks.push(cands.slice(i, i + AI_CHUNK));
      let firstError = '';
      await D.pool(chunks, 4, async chunk => {
        if (S !== my || ai.run !== run) return;
        const res = await sendMsg({
          action: 'whpAiFilter',
          query,
          category: my.profile?.label || '',
          listings: chunk.map(l => ({
            id: l.id, title: l.title, price: l.price, location: [l.postcode, l.location].filter(Boolean).join(' '),
            text: (l.description || l.teaser || '').slice(0, 1500),
          })),
        });
        if (ai.run !== run) return;                   // cancelled meanwhile
        if (res?.ok) for (const r of res.results || []) ai.results.set(String(r.id), r);
        else if (!firstError) firstError = res?.error || 'Unbekannter Fehler';
        ai.done += chunk.length;
        if (!ai.firstAnswerAt) ai.firstAnswerAt = Date.now();
        render();
      });
      if (ai.run !== run) return;
      if (firstError) ai.error = firstError + (ai.results.size ? ' – nur teilweise geprüft' : '');
      if (!ai.results.size) ai.applied = false;
    } finally {
      if (ai.run === run) {
        ai.running = false; ai.phase = ''; ai.finishedAt = Date.now();
      }
      stopTicker();
      if (S === my) render();
    }
  }

  function cancelAi() {
    const ai = S.ai;
    if (!ai.running) return;
    ai.run = null; ai.running = false; ai.cancelled = true; ai.phase = ''; ai.finishedAt = Date.now();
    if (!ai.results.size) ai.applied = false;
    stopTicker();
    render();
  }

  // Ticks the elapsed-time / estimate text once a second without a full re-render
  let ticker = null;
  function startTicker() {
    stopTicker();
    ticker = setInterval(() => {
      const el = panel?.querySelector('[data-ai-clock]');
      if (el && S?.ai.running) el.textContent = aiClockText(S.ai);
    }, 1000);
  }
  function stopTicker() { if (ticker) clearInterval(ticker); ticker = null; }

  const secs = ms => Math.max(0, Math.round(ms / 1000));
  function fmtDur(s) { return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`; }

  function aiClockText(ai) {
    const elapsed = secs(Date.now() - ai.startedAt);
    let eta = '';
    if (ai.phase === 'ai' && ai.done > 0 && ai.done < ai.total && ai.firstAnswerAt) {
      const rate = (Date.now() - ai.startedAt) / ai.done;      // ms per listing so far
      eta = ` · noch ca. ${fmtDur(Math.max(1, secs(rate * (ai.total - ai.done))))}`;
    }
    return fmtDur(elapsed) + eta;
  }

  function aiProgressHtml() {
    const ai = S.ai;
    const matches = [...ai.results.values()].filter(r => r.match).length;
    if (ai.running) {
      const pct = ai.total ? Math.round((ai.done / ai.total) * 100) : 0;
      const title = ai.phase === 'deep'
        ? `Lade vollständige Beschreibungen… <b>${fmtInt(ai.done)} / ${fmtInt(ai.total)}</b>`
        : ai.done === 0
          ? `Claude liest ${fmtInt(ai.total)} Anzeigen…`
          : `Claude prüft… <b>${fmtInt(ai.done)} / ${fmtInt(ai.total)}</b> · <b class="whp-aiprog__hit">${fmtInt(matches)} passend</b>`;
      return `<div class="whp-aiprog is-running" role="status" aria-live="polite">
        <div class="whp-aiprog__top">
          <span class="whp-spin"></span><span class="whp-aiprog__title">${title}</span>
          <span class="whp-aiprog__clock" data-ai-clock>${aiClockText(ai)}</span>
          <button class="whp-link" data-act="ai-cancel">Abbrechen</button>
        </div>
        <div class="whp-aiprog__bar"><i style="width:${Math.max(pct, 2)}%"></i></div>
        ${ai.note ? `<div class="whp-aiprog__note">${esc(ai.note)}</div>` : ''}
      </div>`;
    }
    if (ai.error) {
      return `<div class="whp-aiprog is-error" role="alert">⚠️ ${esc(ai.error)}</div>`;
    }
    if (ai.finishedAt && (ai.applied || ai.cancelled)) {
      const took = fmtDur(secs(ai.finishedAt - ai.startedAt));
      const msg = ai.cancelled
        ? `Abgebrochen nach ${took} – ${fmtInt(ai.results.size)} von ${fmtInt(ai.checked)} geprüft, ${fmtInt(matches)} passend.`
        : matches
          ? `✓ Fertig in ${took} – <b>${fmtInt(matches)}</b> von ${fmtInt(ai.results.size)} Anzeigen passen.`
          : `Fertig in ${took} – keine der ${fmtInt(ai.results.size)} Anzeigen passt. Formuliere die Anfrage lockerer.`;
      return `<div class="whp-aiprog is-done${matches ? '' : ' is-zero'}" role="status">${msg}${ai.note ? ` <span class="whp-aiprog__note">${esc(ai.note)}</span>` : ''}</div>`;
    }
    return '';
  }

  // ── Rendering ─────────────────────────────────────────────────────────────
  let panel = null, resultsBox = null;

  function ensureMounted() {
    const native = nativeResults();
    if (!native) return false;
    if (!panel || !panel.isConnected) {
      panel = document.createElement('section');
      panel.id = 'whp-smart';
      panel.addEventListener('click', onClick);
      panel.addEventListener('input', onInput);
      panel.addEventListener('change', onChange);
      panel.addEventListener('keydown', onKey);
    }
    if (!resultsBox || !resultsBox.isConnected) {
      resultsBox = document.createElement('div');
      resultsBox.id = 'whp-results';
      resultsBox.addEventListener('click', e => {
        if (e.target.closest('[data-act="more-results"]')) { S.shown += PAGE_SIZE; renderResults(); }
      });
    }
    if (panel.nextElementSibling !== resultsBox || resultsBox.nextElementSibling !== native) {
      native.before(panel);
      native.before(resultsBox);
    }
    return true;
  }

  function render() {
    if (!S || !cfg.enabled) return;
    if (!ensureMounted()) return;
    syncTheme();
    renderPanel();
    renderResults();
  }

  function facetButtonLabel(f) {
    const s = S.sel[f.id];
    if (!facetActive(f)) return esc(f.label);
    if (f.type === 'enum') {
      const vals = [...s];
      return `${esc(f.label)}: <b>${esc(vals.slice(0, 2).join(', '))}${vals.length > 2 ? ' +' + (vals.length - 2) : ''}</b>`;
    }
    if (f.type === 'range') return `${esc(f.label)}: <b>${s.min ?? '…'}–${s.max ?? '…'}${f.unit ? ' ' + esc(f.unit) : ''}</b>`;
    return `${esc(f.label)}: <b>${s ? 'Ja' : 'Nein'}</b>`;
  }

  function popoverHtml(f) {
    const st = facetStats(f);
    const unk = `<label class="whp-pop__unknown"><input type="checkbox" data-act="unknown" data-f="${esc(f.id)}" ${S.unknown[f.id] ? 'checked' : ''}> Ohne Angabe einschließen <span>${fmtInt(st.unknown)}</span></label>`;
    const foot = `<div class="whp-pop__foot">${unk}<button class="whp-link" data-act="clear-facet" data-f="${esc(f.id)}">Zurücksetzen</button></div>`;

    if (f.type === 'range') {
      const s = S.sel[f.id] || {};
      const hint = st.min !== Infinity ? `In den Daten: ${st.min}–${st.max}${f.unit ? ' ' + esc(f.unit) : ''}` : 'Keine Werte';
      return `<div class="whp-pop" data-f="${esc(f.id)}">
        <div class="whp-pop__range">
          <input type="number" step="any" placeholder="von" data-act="range-min" data-f="${esc(f.id)}" value="${s.min ?? ''}">
          <span>–</span>
          <input type="number" step="any" placeholder="bis" data-act="range-max" data-f="${esc(f.id)}" value="${s.max ?? ''}">
          ${f.unit ? `<span class="whp-muted">${esc(f.unit)}</span>` : ''}
        </div>
        <div class="whp-muted whp-pop__hint">${hint}</div>${foot}</div>`;
    }

    if (f.type === 'bool') {
      const s = S.sel[f.id];
      const yes = st.counts.get('true') || 0, no = st.counts.get('false') || 0;
      const opt = (val, label, n) => `<label class="whp-opt"><input type="radio" name="whp-b-${esc(f.id)}" data-act="bool" data-f="${esc(f.id)}" value="${val}" ${String(s) === val || (val === 'any' && s == null) ? 'checked' : ''}> <span>${label}</span>${n != null ? `<em>${fmtInt(n)}</em>` : ''}</label>`;
      return `<div class="whp-pop" data-f="${esc(f.id)}"><div class="whp-pop__list">${opt('any', 'Egal')}${opt('true', 'Ja', yes)}${opt('false', 'Nein', no)}</div>${foot}</div>`;
    }

    // enum
    const sel = S.sel[f.id] || new Set();
    let entries = [...st.counts.entries()];
    for (const v of sel) if (!st.counts.has(v)) entries.push([v, 0]);   // keep selected visible
    // natural order uses the facet's numeric sortKey when it has one ("512 GB" < "1 TB")
    const key = v => { try { return f.sortKey(v); } catch { return NaN; } };
    const byValue = typeof f.sortKey === 'function'
      ? (a, b) => (key(a) - key(b)) || natural(a, b)
      : natural;
    if (f.sort === 'natural') entries.sort((a, b) => byValue(a[0], b[0]));
    else entries.sort((a, b) => b[1] - a[1] || natural(a[0], b[0]));
    const q = S.openFacet === f.id ? S.facetSearch.toLowerCase() : '';
    if (q) entries = entries.filter(([v]) => v.toLowerCase().includes(q));

    let html = '', lastGroup = null;
    const grouped = typeof f.group === 'function';
    if (grouped) {
      const g = v => { try { return f.group(v) || 'Sonstige'; } catch { return 'Sonstige'; } };
      const order = new Map();
      entries.forEach(([v, c]) => { const k = g(v); order.set(k, (order.get(k) || 0) + c); });
      // catch-all groups ("… (älter)", "Sonstige") go last, the rest by popularity
      const tail = k => /älter|sonstige|andere|other/i.test(k) ? 1 : 0;
      entries.sort((a, b) => (tail(g(a[0])) - tail(g(b[0]))) || (order.get(g(b[0])) - order.get(g(a[0]))) || natural(g(a[0]), g(b[0])) ||
        (f.sort === 'natural' ? byValue(a[0], b[0]) : b[1] - a[1]));
      for (const [v, c] of entries) {
        const k = g(v);
        if (k !== lastGroup) { html += `<div class="whp-pop__group">${esc(k)}</div>`; lastGroup = k; }
        html += optHtml(f, v, c, sel);
      }
    } else {
      for (const [v, c] of entries) html += optHtml(f, v, c, sel);
    }
    if (!entries.length) html = '<div class="whp-muted whp-pop__empty">Keine Werte</div>';
    const search = st.counts.size > 10
      ? `<input class="whp-pop__search" type="search" placeholder="${esc(f.label)} suchen…" data-act="facet-search" value="${esc(S.facetSearch)}">` : '';
    return `<div class="whp-pop" data-f="${esc(f.id)}">${search}<div class="whp-pop__list">${html}</div>${foot}</div>`;
  }

  function optHtml(f, v, c, sel) {
    return `<label class="whp-opt${c === 0 ? ' is-zero' : ''}"><input type="checkbox" data-act="enum" data-f="${esc(f.id)}" value="${esc(v)}" ${sel.has(v) ? 'checked' : ''}> <span>${esc(v)}${f.unit && /^\d/.test(v) && !v.includes(f.unit) ? ' ' + esc(f.unit) : ''}</span><em>${fmtInt(c)}</em></label>`;
  }

  function facetButton(f) {
    const open = S.openFacet === f.id;
    return `<div class="whp-fb${open ? ' is-open' : ''}${facetActive(f) ? ' is-active' : ''}">
      <button class="whp-fb__btn" data-act="toggle-facet" data-f="${esc(f.id)}"><span>${facetButtonLabel(f)}</span><i class="whp-caret"></i></button>
      ${open ? popoverHtml(f) : ''}</div>`;
  }

  function renderPanel() {
    const vf = visibleFacets();
    const primary = vf.filter(f => f.primary);
    const rest = vf.filter(f => !f.primary);
    // if a profile marks nothing primary, show the first four
    const top = primary.length ? primary : rest.splice(0, 4);
    const total = S.listings.length;
    const list = filtered();

    const scanInfo = S.scanning
      ? `<span class="whp-spin"></span> Scanne… ${fmtInt(total)} / ${fmtInt(S.rowsFound || '?')}`
      : total ? `${fmtInt(total)} von ${fmtInt(S.rowsFound)} Anzeigen gescannt` : 'Noch nicht gescannt';
    const canMore = !S.scanning && total < S.rowsFound;
    const ai = S.ai;
    const aiProg = aiProgressHtml();

    const chips = [];
    for (const f of S.facets) {
      if (!facetActive(f)) continue;
      chips.push(`<button class="whp-chip" data-act="clear-facet" data-f="${esc(f.id)}">${facetButtonLabel(f)} <i>×</i></button>`);
    }
    if (S.price.min != null || S.price.max != null) chips.push(`<button class="whp-chip" data-act="clear-price">Preis: <b>${S.price.min ?? 0}–${S.price.max ?? '∞'} €</b> <i>×</i></button>`);
    if (wordList().length) chips.push(`<button class="whp-chip" data-act="clear-words">${S.wordMode === 'ohne' ? 'Ohne' : 'Mit'}: <b>${esc(wordList().map(x => x.w).join(', '))}</b> <i>×</i></button>`);
    if (ai.applied && !ai.running) chips.push(`<button class="whp-chip whp-chip--ai" data-act="clear-ai">KI: <b>${esc(ai.query.slice(0, 40))}</b> <i>×</i></button>`);

    const listScroll = panel.querySelector('.whp-pop__list')?.scrollTop || 0;
    const keepFocus = document.activeElement && panel.contains(document.activeElement) ? document.activeElement.dataset.act : null;
    const caret = keepFocus && document.activeElement.selectionStart;

    panel.innerHTML = `
      <div class="whp-head">
        <div class="whp-head__title">
          <span class="whp-badge">Smart-Filter</span>
          <span class="whp-head__cat">${esc(S.profile?.label || '…')}</span>
        </div>
        <div class="whp-head__scan">
          <button class="whp-toggle${driveOn ? ' is-on' : ''}" data-act="drive-toggle" title="Fahrzeit mit dem Auto auf den Karten anzeigen">🚗 Fahrzeit ${driveOn ? 'an' : 'aus'}</button>
          ${driveOn && driveError ? `<span class="whp-error-inline" title="${esc(driveError)}">${driveError === 'no-origin' ? 'Standort fehlt – im Popup festlegen' : 'Fahrzeit nicht verfügbar'}</span>` : ''}
          <span>${scanInfo}</span>
          ${canMore ? `<button class="whp-btn whp-btn--ghost" data-act="scan-more">${total ? '+ ' + fmtInt(Math.min(S.rowsFound - total, cfg.maxPages * D.ROWS)) + ' scannen' : 'Jetzt scannen'}</button>` : ''}
        </div>
      </div>
      ${S.scanError ? `<div class="whp-error">Scan-Fehler: ${esc(S.scanError)}</div>` : ''}
      <div class="whp-facets">
        ${top.map(facetButton).join('')}
        ${rest.length ? `<button class="whp-btn whp-btn--ghost" data-act="toggle-more">${S.moreOpen ? 'Weniger Filter' : `Weitere Filter (${rest.length})`}</button>` : ''}
      </div>
      ${S.moreOpen && rest.length ? `<div class="whp-facets whp-facets--more">${rest.map(facetButton).join('')}</div>` : ''}
      <div class="whp-row">
        <div class="whp-field whp-field--price">
          <input type="number" min="0" placeholder="Preis von" data-act="price-min" value="${S.price.min ?? ''}">
          <span>–</span>
          <input type="number" min="0" placeholder="bis €" data-act="price-max" value="${S.price.max ?? ''}">
        </div>
        <div class="whp-field whp-field--grow whp-words">
          <div class="whp-seg" role="group" aria-label="Wörter">
            <button class="${S.wordMode === 'mit' ? 'is-on' : ''}" data-act="word-mode" data-mode="mit" title="Nur Anzeigen, die alle Wörter enthalten">Mit</button>
            <button class="${S.wordMode === 'ohne' ? 'is-on' : ''}" data-act="word-mode" data-mode="ohne" title="Anzeigen mit einem dieser Wörter ausblenden">Ohne</button>
          </div>
          <input type="text" data-act="words" value="${esc(S.words)}"
            placeholder="${S.wordMode === 'ohne' ? 'Anzeigen ohne diese Wörter, z.B. defekt, mining, suche' : 'Anzeigen mit diesen Wörtern, z.B. m5, 16gb'}">
        </div>
        <div class="whp-field">
          <select data-act="sort">
            ${[['relevance', 'Sortierung: willhaben'], ['price-asc', 'Preis aufsteigend'], ['price-desc', 'Preis absteigend'], ['newest', 'Neueste zuerst'], ['distance', origin ? 'Entfernung (Luftlinie)' : 'Entfernung (Standort fehlt)'], ...(driveOn ? [['drive', 'Fahrzeit (Auto)']] : [])]
              .map(([v, t]) => `<option value="${v}" ${S.sort === v ? 'selected' : ''} ${v === 'distance' && !origin ? 'disabled' : ''}>${t}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="whp-ai${ai.running ? ' is-running' : ''}">
        <div class="whp-ai__icon">✦</div>
        <input type="text" class="whp-ai__input" data-act="ai-query" value="${esc(ai.query)}"
          placeholder="${hasKey ? 'KI-Filter: beschreibe genau, was du willst – z.B. „nur 3060 Ti mit 8 GB, mit Rechnung, kein Mining“' : 'KI-Filter: Claude-API-Schlüssel im Popup unter „Smart-Filter“ hinterlegen'}" ${ai.running ? 'disabled' : ''}>
        <button class="whp-btn whp-btn--primary whp-ai__go" data-act="ai-run" ${ai.running || !total ? 'disabled' : ''}>${ai.running ? '<span class="whp-spin"></span> Läuft…' : 'KI filtern'}</button>
      </div>
      ${aiProg}
      ${chips.length ? `<div class="whp-chips">${chips.join('')}<button class="whp-link" data-act="reset">Alle zurücksetzen</button></div>` : ''}
      ${isFiltering() ? `<div class="whp-summary">${ai.running ? `Bisher <b>${fmtInt(list.length)}</b> passend – Claude prüft noch…` : `<b>${fmtInt(list.length)}</b> passende Anzeigen aus ${fmtInt(total)} gescannten`}</div>` : ''}
    `;

    const popList = panel.querySelector('.whp-pop__list');
    if (popList && listScroll) popList.scrollTop = listScroll;
    if (keepFocus) {
      const el = panel.querySelector(`[data-act="${keepFocus}"]`);
      if (el) { el.focus(); try { if (caret != null) el.setSelectionRange(caret, caret); } catch {} }
    }
  }

  function cardHtml(l) {
    const vals = S.values.get(l.id) || {};
    const tags = [];
    for (const f of S.facets) {
      if (!f.primary || f.type === 'bool') continue;
      const v = vals[f.id];
      if (v == null || (Array.isArray(v) && !v.length)) continue;
      const s = Array.isArray(v) ? v.slice(0, 2).join(' / ') : String(v) + (f.type === 'range' && f.unit ? ' ' + f.unit : '');
      tags.push(esc(s));
      if (tags.length >= 3) break;
    }
    const ai = S.ai.results.get(l.id);
    const dist = D.distanceKm(origin, l);
    const img = l.image ? l.image.replace(/\.jpg$/, '_hoved.jpg') : '';
    return `<a class="whp-card" href="${esc(l.url)}">
      <div class="whp-card__img">${img ? `<img loading="lazy" src="${esc(img)}" alt="">` : ''}
        ${l.paylivery ? '<span class="whp-card__pl">PayLivery</span>' : ''}</div>
      <div class="whp-card__body">
        <div class="whp-card__title">${esc(l.title)}</div>
        <div class="whp-card__price">${esc(fmtPrice(l))}</div>
        ${tags.length ? `<div class="whp-card__tags">${tags.join(' · ')}</div>` : ''}
        ${ai && S.ai.applied ? `<div class="whp-card__ai">✦ ${esc(ai.reason || '')}</div>` : ''}
        ${driveOn ? driveLine(l) : ''}
        <div class="whp-card__meta">${esc([l.postcode, l.location].filter(Boolean).join(' '))}${dist != null && !(driveOn && drive.get(l.id)?.duration != null) ? ` · ${Math.round(dist)} km Luftlinie` : ''}${l.published ? ' · ' + ago(l.published) : ''}</div>
      </div></a>`;
  }

  function fmtDrive(sec) {
    const min = Math.max(1, Math.round(sec / 60));
    if (min < 60) return `${min} Min.`;
    const h = Math.floor(min / 60), m = min % 60;
    return m ? `${h} Std. ${m} Min.` : `${h} Std.`;
  }
  function driveText(l) {
    const d = drive.get(l.id);
    if (d === 'pending') return '🚗 …';
    if (!d || d.duration == null) return '';
    return `🚗 ${fmtDrive(d.duration)} · ${Math.round(d.distance / 1000)} km`;
  }
  function driveLine(l) {
    const t = driveText(l);
    return t ? `<div class="whp-card__drive${t === '🚗 …' ? ' is-pending' : ''}">${t}</div>` : '';
  }

  // Fetch drive times for listings that don't have one yet (batched in background)
  let driveQueue = new Map(), driveTimer = null, driveBusy = false;
  function ensureDrive(listings) {
    if (!driveOn || driveError === 'no-origin') return;
    for (const l of listings) {
      if (l.lat == null || drive.has(l.id)) continue;
      drive.set(l.id, 'pending');
      driveQueue.set(l.id, { id: l.id, lat: l.lat, lon: l.lon });
    }
    if (driveQueue.size && !driveTimer) driveTimer = setTimeout(flushDrive, 80);
  }
  async function flushDrive() {
    driveTimer = null;
    if (driveBusy || !driveQueue.size) return;
    driveBusy = true;
    const batch = [...driveQueue.values()].slice(0, 270);
    batch.forEach(d => driveQueue.delete(d.id));
    const res = await sendMsg({ action: 'driveTable', dests: batch });
    driveBusy = false;
    if (res?.ok) {
      driveError = '';
      for (const d of batch) drive.set(d.id, res.results?.[d.id] || { none: true });
    } else {
      // never auto-retry (that could loop): mark these as "no time"; a reload or new start point retries
      driveError = res?.error || 'error';
      for (const d of batch) drive.set(d.id, { none: true });
      if (driveError === 'no-origin') { driveQueue.forEach((d, id) => drive.delete(id)); driveQueue.clear(); }
    }
    if (S) { renderResults(); decorateNative(); if (S.sort === 'drive') renderPanel(); }
    if (driveQueue.size && driveError !== 'no-origin') flushDrive();
  }

  // willhaben's own result cards: add the drive time next to the location line
  function decorateNative() {
    if (!S) return;
    const byId = S.byId || (S.byId = new Map());
    if (byId.size !== S.listings.length) { byId.clear(); S.listings.forEach(l => byId.set(l.id, l)); }
    const need = [];
    for (const sub of document.querySelectorAll('[data-testid^="search-result-entry-subheader-"]')) {
      const id = sub.dataset.testid.slice('search-result-entry-subheader-'.length);
      let tag = sub.querySelector(':scope > .whp-ndrive');
      if (!driveOn) { tag?.remove(); continue; }
      const l = byId.get(id);
      if (!l) continue;
      if (!drive.has(id)) need.push(l);
      const t = driveText(l);
      if (!t) { tag?.remove(); continue; }
      if (!tag) { tag = document.createElement('span'); tag.className = 'whp-ndrive'; sub.appendChild(tag); }
      if (tag.textContent !== t) tag.textContent = t;
    }
    if (need.length) ensureDrive(need);
  }

  function renderResults() {
    const native = nativeResults();
    const on = isFiltering() && S.listings.length > 0;
    if (native) native.toggleAttribute('data-whp-hidden', on);
    document.documentElement.classList.toggle('whp-filtering', on);   // hides willhaben's page numbers
    resultsBox.hidden = !on;
    if (!on) { resultsBox.innerHTML = ''; return; }
    const list = filtered();
    const shown = list.slice(0, S.shown);
    if (driveOn) ensureDrive(S.sort === 'drive' ? list.slice(0, 1000) : shown);
    const ai = S.ai;
    if (ai.running && !list.length) {
      // nothing matched YET — say so instead of "no results"
      resultsBox.innerHTML = `<div class="whp-ai-wait"><span class="whp-spin whp-spin--lg"></span>
        <div><b>Claude prüft ${fmtInt(ai.total)} Anzeigen…</b><br>Passende Anzeigen erscheinen hier, sobald sie gefunden werden.</div></div>`;
      return;
    }
    const banner = ai.running
      ? `<div class="whp-ai-banner"><span class="whp-spin"></span> Noch am Prüfen (${fmtInt(ai.done)} / ${fmtInt(ai.total)}) – weitere Treffer kommen dazu.</div>` : '';
    resultsBox.innerHTML = banner + (list.length
      ? `<div class="whp-grid">${shown.map(cardHtml).join('')}</div>
         ${list.length > shown.length ? `<button class="whp-btn whp-btn--ghost whp-more" data-act="more-results">Mehr anzeigen (${fmtInt(list.length - shown.length)} weitere)</button>` : ''}`
      : `<div class="whp-empty">Keine passenden Anzeigen in den gescannten Ergebnissen.${S.listings.length < S.rowsFound ? ' Scanne weitere Seiten oder lockere die Filter.' : ''}</div>`);
  }

  // ── Events ────────────────────────────────────────────────────────────────
  function facetById(id) { return S.facets.find(f => f.id === id); }

  function onClick(e) {
    const t = e.target.closest('[data-act]');
    if (!t) return;
    const act = t.dataset.act, f = t.dataset.f;
    if (['enum', 'unknown', 'bool', 'range-min', 'range-max', 'facet-search', 'price-min', 'price-max', 'words', 'ai-query', 'sort'].includes(act)) return;
    e.preventDefault();
    switch (act) {
      case 'toggle-facet': S.openFacet = S.openFacet === f ? null : f; S.facetSearch = ''; break;
      case 'toggle-more': S.moreOpen = !S.moreOpen; break;
      case 'clear-facet': delete S.sel[f]; delete S.unknown[f]; break;
      case 'clear-price': S.price = { min: null, max: null }; break;
      case 'clear-words': S.words = ''; break;
      case 'word-mode': S.wordMode = t.dataset.mode; break;
      case 'clear-ai': S.ai.run = null; S.ai.running = false; stopTicker(); S.ai.applied = false; S.ai.results = new Map(); S.ai.error = ''; S.ai.finishedAt = 0; S.ai.cancelled = false; break;
      case 'reset': S.sel = {}; S.unknown = {}; S.price = { min: null, max: null }; S.words = ''; S.wordMode = 'mit'; S.sort = 'relevance'; S.ai.run = null; S.ai.running = false; stopTicker(); S.ai.applied = false; S.ai.results = new Map(); S.ai.error = ''; S.ai.finishedAt = 0; S.ai.cancelled = false; break;
      case 'scan-more': scan(cfg.maxPages); return;
      case 'drive-toggle':
        chrome.storage.sync.get({ whp_drive: {} }, ({ whp_drive }) => {
          const on = !driveOn;
          chrome.storage.sync.set({ whp_drive: { ...whp_drive, cards: on, ...(on ? { enabled: true } : {}) } });
        });
        return;
      case 'ai-run': runAi(panel.querySelector('[data-act="ai-query"]').value); return;
      case 'ai-cancel': cancelAi(); return;
    }
    S.shown = PAGE_SIZE;
    render();
  }

  let inputTimer;
  function onInput(e) {
    const t = e.target, act = t.dataset.act;
    const numOrNull = v => (v === '' || v == null ? null : Number(v));
    if (act === 'facet-search') {
      S.facetSearch = t.value;
      const f = facetById(S.openFacet);
      const pop = panel.querySelector('.whp-pop');
      if (f && pop) {
        // re-render only the list so the search box keeps focus
        const tmp = document.createElement('div');
        tmp.innerHTML = popoverHtml(f);
        pop.querySelector('.whp-pop__list').replaceWith(tmp.querySelector('.whp-pop__list'));
      }
      return;
    }
    if (act === 'price-min' || act === 'price-max') S.price[act === 'price-min' ? 'min' : 'max'] = numOrNull(t.value);
    else if (act === 'words') S.words = t.value;
    else if (act === 'range-min' || act === 'range-max') {
      const s = S.sel[t.dataset.f] || (S.sel[t.dataset.f] = { min: null, max: null });
      s[act === 'range-min' ? 'min' : 'max'] = numOrNull(t.value);
    } else if (act === 'ai-query') { S.ai.query = t.value; return; }
    else return;
    clearTimeout(inputTimer);
    inputTimer = setTimeout(() => { S.shown = PAGE_SIZE; render(); }, 300);
  }

  function onChange(e) {
    const t = e.target, act = t.dataset.act, f = t.dataset.f;
    if (act === 'enum') {
      const s = S.sel[f] || (S.sel[f] = new Set());
      t.checked ? s.add(t.value) : s.delete(t.value);
    } else if (act === 'unknown') S.unknown[f] = t.checked;
    else if (act === 'bool') { if (t.value === 'any') delete S.sel[f]; else S.sel[f] = t.value === 'true'; }
    else if (act === 'sort') S.sort = t.value;
    else return;
    S.shown = PAGE_SIZE;
    render();
  }

  function onKey(e) {
    if (e.key === 'Enter' && e.target.dataset.act === 'ai-query') { e.preventDefault(); runAi(e.target.value); }
    if (e.key === 'Escape' && S.openFacet) { S.openFacet = null; render(); }
  }

  // close popovers on outside click
  document.addEventListener('click', e => {
    if (S?.openFacet && panel && !e.target.closest('.whp-fb')) { S.openFacet = null; render(); }
  }, true);

  // ── Lifecycle ─────────────────────────────────────────────────────────────
  function tick() {
    if (!cfg.enabled || !isSearchPage()) {
      if (panel?.isConnected && !isSearchPage()) { panel.remove(); resultsBox?.remove(); }
      return;
    }
    const key = searchKey();
    if (!S || S.key !== key) {
      S?.abort?.abort();
      S = freshState(key);
      render();
      if (cfg.autoScan) scan(cfg.maxPages);
      return;
    }
    if (!panel?.isConnected || !resultsBox?.isConnected || panel.nextElementSibling !== resultsBox) render();
    else if (isFiltering() && !nativeResults()?.hasAttribute('data-whp-hidden')) renderResults();
    decorateNative();
  }

  function loadOrigin(dcfg, pos) {
    const prev = origin ? `${origin.lat},${origin.lon}` : '';
    if (dcfg?.mode === 'manual' && dcfg.manual?.lat != null) origin = dcfg.manual;
    else if (pos?.lat != null) origin = pos;
    else origin = null;
    driveOn = dcfg?.enabled !== false && dcfg?.cards !== false;
    const now = origin ? `${origin.lat},${origin.lon}` : '';
    if (now !== prev) { drive.clear(); driveQueue.clear(); driveError = ''; }   // new start point → recalc
    if (!driveOn) document.querySelectorAll('.whp-ndrive').forEach(e => e.remove());
    if (driveOn && driveError === 'no-origin' && origin) driveError = '';
  }

  chrome.storage.sync.get({ whp_smart: SMART_DEFAULTS, whp_ai: AI_DEFAULTS, whp_drive: {} }, sync => {
    cfg = { ...SMART_DEFAULTS, ...sync.whp_smart };
    aiCfg = { ...AI_DEFAULTS, ...sync.whp_ai };
    chrome.storage.local.get({ whp_ai_key: '', whp_pos: null }, local => {
      hasKey = !!local.whp_ai_key;
      loadOrigin(sync.whp_drive, local.whp_pos);
      document.documentElement.classList.toggle('whp-smart-on', !!cfg.enabled);
      tick();
      setInterval(tick, 600);
      new MutationObserver(() => { clearTimeout(tick.t); tick.t = setTimeout(tick, 120); })
        .observe(document.body, { childList: true, subtree: true });
    });
  });

  chrome.storage.onChanged.addListener((ch, area) => {
    if (area === 'sync' && ch.whp_smart) {
      cfg = { ...SMART_DEFAULTS, ...ch.whp_smart.newValue };
      document.documentElement.classList.toggle('whp-smart-on', !!cfg.enabled);
      if (!cfg.enabled) { panel?.remove(); resultsBox?.remove(); nativeResults()?.removeAttribute('data-whp-hidden'); }
      else tick();
    }
    if (area === 'sync' && ch.whp_ai) aiCfg = { ...AI_DEFAULTS, ...ch.whp_ai.newValue };
    if (area === 'local' && ch.whp_ai_key) { hasKey = !!ch.whp_ai_key.newValue; if (S) render(); }
    if ((area === 'local' && ch.whp_pos) || (area === 'sync' && ch.whp_drive)) {
      chrome.storage.sync.get({ whp_drive: {} }, s => chrome.storage.local.get({ whp_pos: null }, l => { loadOrigin(s.whp_drive, l.whp_pos); if (S) { if (!driveOn && S.sort === 'drive') S.sort = 'relevance'; render(); decorateNative(); } }));
    }
  });
})();
