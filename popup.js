// Willhaben Plus — popup script
'use strict';

// ── State ─────────────────────────────────────────────────────────────────

let listing = null;      // current extracted listing object
let imgIndex = 0;        // currently focused image index
// Pre-fetched blobs: Map<url, {dataUrl, mimeType}> for instant clipboard writes
const blobCache = new Map();

// ── DOM refs ──────────────────────────────────────────────────────────────

const $ = id => document.getElementById(id);
const btnGrab          = $('btn-grab');
const statusBar        = $('status-bar');
const emptyState       = $('empty-state');
const listingPanel     = $('listing-panel');
const btnCopyAll       = $('btn-copy-all');
const imgGrid          = $('img-grid');
const imgPreview       = $('img-preview');
const imgIndexLabel    = $('img-index-label');
const imgCount         = $('img-count');
const btnPrev          = $('btn-prev');
const btnNext          = $('btn-next');
const btnCopyCurrent   = $('btn-copy-current-img');
const discordUrlInput  = $('discord-url');
const btnToggleWh      = $('btn-toggle-wh');
const btnDiscord       = $('btn-discord');
const pasteProvider    = $('paste-provider');
const btnPaste         = $('btn-paste');

const SVG_NS = 'http://www.w3.org/2000/svg';
function icon(id, extraClass = '') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', ('ico ' + extraClass).trim());
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', '#' + id);
  svg.appendChild(use);
  return svg;
}

// Set the text of a button that carries an icon + .btn-label span
function setLabel(btn, text) {
  const label = btn.querySelector('.btn-label');
  if (label) label.textContent = text; else btn.textContent = text;
}

// ── Status display ────────────────────────────────────────────────────────

let statusTimer;
function showStatus(msg, type = 'ok', ms = 2500) {
  statusBar.textContent = msg;
  statusBar.className = type;
  statusBar.classList.remove('hidden');
  clearTimeout(statusTimer);
  if (ms > 0) statusTimer = setTimeout(() => statusBar.classList.add('hidden'), ms);
}

// ── Copy to clipboard helpers ─────────────────────────────────────────────

async function copyText(text, btn) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    if (btn) flashCopied(btn);
  } catch (e) {
    showStatus('Kopieren fehlgeschlagen: ' + e.message, 'err');
  }
}

function flashCopied(btn) {
  clearTimeout(btn._copiedTimer);
  btn.classList.add('copied');
  // Icon buttons swap their icon via CSS; labelled buttons show "Kopiert"
  const label = btn.querySelector('.btn-label');
  if (label) {
    if (!btn.dataset.label) btn.dataset.label = label.textContent;
    label.textContent = 'Kopiert';
  }
  btn._copiedTimer = setTimeout(() => {
    btn.classList.remove('copied');
    if (label && btn.dataset.label) { label.textContent = btn.dataset.label; delete btn.dataset.label; }
  }, 1200);
}

// Copy image at URL to clipboard (data flows: popup → background fetch → popup clipboard write)
async function copyImageUrl(url, triggerBtn) {
  if (!url) return;
  showStatus('Bild wird geladen…', 'info', 0);

  try {
    let cached = blobCache.get(url);
    if (!cached) {
      cached = await chrome.runtime.sendMessage({ action: 'fetchImage', url });
      if (cached.error) throw new Error(cached.error);
      blobCache.set(url, cached);
    }

    // Must be called synchronously in response to a user gesture — we are in a click handler, so this is fine.
    const res = await fetch(cached.dataUrl);
    const blob = await res.blob();
    await navigator.clipboard.write([new ClipboardItem({ [cached.mimeType || 'image/jpeg']: blob })]);

    showStatus('Bild in die Zwischenablage kopiert');
    if (triggerBtn) flashCopied(triggerBtn);
  } catch (e) {
    showStatus('Bild kopieren fehlgeschlagen: ' + e.message, 'err');
  }
}

// Pre-fetch (warm the cache) without blocking UI
function prefetchImage(url) {
  if (!url || blobCache.has(url)) return;
  chrome.runtime.sendMessage({ action: 'fetchImage', url }, result => {
    if (result && !result.error) blobCache.set(url, result);
  });
}

// ── Render listing ────────────────────────────────────────────────────────

function renderListing(data) {
  listing = data;
  imgIndex = 0;

  $('f-title').textContent       = data.title       || '(kein Titel)';
  $('f-price').textContent       = data.price        || '(kein Preis)';
  $('f-location').textContent    = data.location     || '(kein Ort)';
  $('f-seller').textContent      = data.seller       || '(unbekannt)';
  $('f-description').value       = data.description  || '';
  $('f-url').textContent         = data.url          || '';
  $('f-url').title               = data.url          || '';

  // Seller type badge
  const badge = $('f-seller-type');
  if (data.sellerType) {
    badge.textContent = data.sellerType === 'Unternehmen' ? 'Händler' : data.sellerType;
    badge.className = 'badge ' + (data.sellerType === 'Unternehmen' ? 'badge-biz' : 'badge-priv');
  } else {
    badge.className = 'badge hidden';
  }

  renderImages(data.images || []);

  emptyState.classList.add('hidden');
  listingPanel.classList.remove('hidden');
}

function renderImages(images) {
  imgCount.textContent = images.length ? `${images.length} ${images.length === 1 ? 'Bild' : 'Bilder'}` : 'Keine Bilder';

  // Navigator
  updateNavigator();

  // Pre-fetch first 3 images
  images.slice(0, 3).forEach(prefetchImage);

  // Thumbnail grid
  imgGrid.innerHTML = '';
  images.forEach((url, i) => {
    const wrap = document.createElement('div');
    wrap.className = 'thumb-wrap' + (i === 0 ? ' active' : '');
    wrap.dataset.index = i;

    const img = document.createElement('img');
    img.src = url;
    img.alt = `Bild ${i + 1}`;
    img.loading = 'lazy';

    const num = document.createElement('span');
    num.className = 'thumb-num';
    num.textContent = i + 1;

    const copyBtn = document.createElement('button');
    copyBtn.className = 'thumb-copy';
    copyBtn.title = `Bild ${i + 1} kopieren`;
    copyBtn.append(icon('i-copy', 'i-a'), icon('i-check', 'i-b'));
    copyBtn.addEventListener('click', e => {
      e.stopPropagation();
      copyImageUrl(url, copyBtn);
    });

    // Hovering a thumb pre-fetches it
    wrap.addEventListener('mouseenter', () => prefetchImage(url));

    // Clicking a thumb sets it as current
    wrap.addEventListener('click', () => {
      setImgIndex(i);
    });

    wrap.append(img, num, copyBtn);
    imgGrid.appendChild(wrap);
  });
}

function setImgIndex(i) {
  if (!listing?.images?.length) return;
  imgIndex = Math.max(0, Math.min(i, listing.images.length - 1));
  updateNavigator();

  // Update active thumb
  imgGrid.querySelectorAll('.thumb-wrap').forEach((w, idx) => {
    w.classList.toggle('active', idx === imgIndex);
  });

  // Pre-fetch neighbours
  prefetchImage(listing.images[imgIndex]);
  prefetchImage(listing.images[imgIndex + 1]);
}

function updateNavigator() {
  const images = listing?.images || [];
  if (!images.length) {
    imgPreview.removeAttribute('src');
    imgIndexLabel.textContent = '';
    btnPrev.disabled = true;
    btnNext.disabled = true;
    btnCopyCurrent.disabled = true;
    return;
  }
  imgPreview.src = images[imgIndex];
  imgIndexLabel.textContent = `${imgIndex + 1} / ${images.length}`;
  btnPrev.disabled = imgIndex === 0;
  btnNext.disabled = imgIndex === images.length - 1;
  btnCopyCurrent.disabled = false;
}

// ── Summary formatter ─────────────────────────────────────────────────────

function buildSummary(data) {
  const lines = [];
  if (data.title)       lines.push(`📌 ${data.title}`);
  if (data.price)       lines.push(`💶 ${data.price}`);
  if (data.location)    lines.push(`📍 ${data.location}`);
  if (data.seller)      lines.push(`👤 ${data.seller}${data.sellerType ? ` (${data.sellerType})` : ''}`);
  if (data.description) lines.push('', data.description);
  if (data.url)         lines.push('', `🔗 ${data.url}`);
  return lines.join('\n');
}

// ── Grab from active tab ──────────────────────────────────────────────────

async function grabFromTab() {
  btnGrab.disabled = true;
  showStatus('Anzeige wird erfasst…', 'info', 0);

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    if (!tab.url?.includes('willhaben.at')) {
      showStatus('Keine willhaben.at-Seite', 'err');
      return;
    }

    // Try messaging the content script first
    let data = null;
    try {
      data = await new Promise((resolve, reject) => {
        chrome.tabs.sendMessage(tab.id, { action: 'extractListing' }, res => {
          if (chrome.runtime.lastError) reject(chrome.runtime.lastError);
          else resolve(res);
        });
      });
    } catch {
      // Content script not ready — try storage fallback (user may have clicked in-page button)
    }

    // Fallback: check if the in-page button already stored data
    if (!data) {
      const stored = await chrome.storage.local.get('wg_listing');
      data = stored.wg_listing || null;
    }

    if (!data || (!data.title && !data.price && !data.description)) {
      showStatus('Keine Anzeigendaten gefunden – bist du auf einer Anzeigen-Detailseite?', 'err', 4000);
      return;
    }

    renderListing(data);
    showStatus(`Anzeige erfasst${data.source ? ` (via ${data.source})` : ''}`, 'ok');
  } catch (e) {
    showStatus(e.message, 'err');
  } finally {
    btnGrab.disabled = false;
  }
}

// ── Field copy buttons ────────────────────────────────────────────────────

document.querySelectorAll('.btn-copy').forEach(btn => {
  btn.addEventListener('click', () => {
    const field = btn.dataset.field;
    if (!listing) return;
    const map = {
      title:       listing.title,
      price:       listing.price,
      location:    listing.location,
      seller:      listing.seller,
      description: listing.description,
      url:         listing.url,
    };
    copyText(map[field] || '', btn);
  });
});

// ── Copy All ──────────────────────────────────────────────────────────────

btnCopyAll.addEventListener('click', () => {
  if (!listing) return;
  copyText(buildSummary(listing), btnCopyAll);
});

// ── Image navigation ──────────────────────────────────────────────────────

btnPrev.addEventListener('click', () => setImgIndex(imgIndex - 1));
btnNext.addEventListener('click', () => setImgIndex(imgIndex + 1));

btnCopyCurrent.addEventListener('click', () => {
  if (!listing?.images?.length) return;
  copyImageUrl(listing.images[imgIndex], btnCopyCurrent);
});

// ── Discord ───────────────────────────────────────────────────────────────

btnToggleWh.addEventListener('click', () => {
  discordUrlInput.type = discordUrlInput.type === 'password' ? 'text' : 'password';
});

discordUrlInput.addEventListener('change', () => {
  chrome.storage.sync.set({ discordUrl: discordUrlInput.value });
});

btnDiscord.addEventListener('click', async () => {
  if (!listing) return;
  const webhookUrl = discordUrlInput.value.trim();
  if (!webhookUrl) { showStatus('Bitte zuerst eine Discord-Webhook-URL eingeben', 'err'); return; }

  btnDiscord.disabled = true;
  showStatus('Wird an Discord gesendet…', 'info', 0);

  const images = listing.images || [];
  const EMBED_COLOR = 0x00a4e8; // willhaben blue

  // Build embeds: first embed has all the text fields + first image
  const firstEmbed = {
    title: listing.title || 'Willhaben Listing',
    url: listing.url,
    color: EMBED_COLOR,
    fields: [
      listing.price    && { name: '💶 Price',    value: listing.price,    inline: true },
      listing.location && { name: '📍 Location', value: listing.location, inline: true },
      listing.seller   && { name: '👤 Seller',   value: listing.seller,   inline: true },
    ].filter(Boolean),
    footer: { text: 'willhaben.at • Willhaben Plus' },
    timestamp: new Date().toISOString(),
  };

  if (listing.description) {
    firstEmbed.description = listing.description.slice(0, 4096);
  }
  if (images[0]) firstEmbed.image = { url: images[0] };

  // Additional image embeds (Discord allows up to 10 total embeds)
  const extraEmbeds = images.slice(1, 9).map(url => ({
    url: listing.url, // same URL links them visually in Discord
    image: { url },
    color: EMBED_COLOR,
  }));

  const payload = { embeds: [firstEmbed, ...extraEmbeds] };

  try {
    const result = await chrome.runtime.sendMessage({ action: 'discord', webhookUrl, payload });
    if (!result.ok) throw new Error(result.error || 'Unbekannter Fehler');
    showStatus('An Discord gesendet');
  } catch (e) {
    showStatus('Discord: ' + e.message, 'err');
  } finally {
    btnDiscord.disabled = false;
  }
});

// ── Paste sites ───────────────────────────────────────────────────────────

btnPaste.addEventListener('click', async () => {
  if (!listing) return;
  btnPaste.disabled = true;
  showStatus('Paste wird erstellt…', 'info', 0);

  const content = buildSummary(listing);
  const provider = pasteProvider.value;

  try {
    const result = await chrome.runtime.sendMessage({ action: 'paste', content, provider });
    if (!result.ok) throw new Error(result.error || 'Unbekannter Fehler');
    showStatus('Paste erstellt – wird geöffnet…');
    chrome.tabs.create({ url: result.url });
  } catch (e) {
    showStatus('Paste fehlgeschlagen: ' + e.message, 'err');
  } finally {
    btnPaste.disabled = false;
  }
});

// ── Init ──────────────────────────────────────────────────────────────────

async function init() {
  // Restore saved settings
  const { discordUrl = '', pasteProviderVal = 'dpaste' } = await chrome.storage.sync.get(['discordUrl', 'pasteProviderVal']);
  discordUrlInput.value = discordUrl;
  pasteProvider.value = pasteProviderVal;

  pasteProvider.addEventListener('change', () => {
    chrome.storage.sync.set({ pasteProviderVal: pasteProvider.value });
  });

  // Check if storage already has listing data (from in-page button click)
  const stored = await chrome.storage.local.get('wg_listing');
  if (stored.wg_listing) {
    renderListing(stored.wg_listing);
    showStatus('Von der Seite übernommen', 'ok');
  }

  // Auto-grab if on a willhaben detail page and no stored data
  if (!stored.wg_listing) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.url?.includes('willhaben.at')) {
      grabFromTab();
    }
  }
}

btnGrab.addEventListener('click', grabFromTab);

// ── Tab switching ─────────────────────────────────────────────────────────

const TABS = ['grabber', 'smart', 'ui'];

function showTab(tab) {
  document.querySelectorAll('.tab-btn').forEach(b => {
    const on = b.dataset.tab === tab;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
  });
  for (const t of TABS) $('tab-' + t).classList.toggle('hidden', t !== tab);
  btnGrab.style.display = tab === 'grabber' ? '' : 'none';
}

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => showTab(btn.dataset.tab));
});

init();


// ── Smart-Filter tab ─────────────────────────────────────────────────────
// chrome.storage.sync whp_smart { enabled, autoScan, maxPages }  (pages × 200 listings)
// chrome.storage.local whp_ai_key "sk-ant-…"  (never synced)
// chrome.storage.sync whp_ai { deep }

const SMART_DEFAULTS = { enabled: true, autoScan: true, maxPages: 5 };
const AI_DEFAULTS = { deep: false };
const PAGE_SIZE = 200;
let smartCfg = { ...SMART_DEFAULTS };
let aiCfg = { ...AI_DEFAULTS };

function renderSmart() {
  $('smart-enabled').checked = !!smartCfg.enabled;
  $('smart-autoScan').checked = !!smartCfg.autoScan;
  $('smart-options').classList.toggle('disabled', !smartCfg.enabled);
  $('smart-pages').querySelectorAll('button').forEach(b =>
    b.classList.toggle('active', Number(b.dataset.val) === Number(smartCfg.maxPages)));
  const n = Number(smartCfg.maxPages) || SMART_DEFAULTS.maxPages;
  $('smart-pages-hint').textContent =
    `Bis zu ${(n * PAGE_SIZE).toLocaleString('de-AT')} Anzeigen werden gescannt (${n} × ${PAGE_SIZE} pro Seite).`;
}

function saveSmart(patch) {
  smartCfg = { ...smartCfg, ...patch };
  chrome.storage.sync.set({ whp_smart: smartCfg });
  renderSmart();
}

$('smart-enabled').addEventListener('change', e => saveSmart({ enabled: e.target.checked }));
$('smart-autoScan').addEventListener('change', e => saveSmart({ autoScan: e.target.checked }));
$('smart-pages').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b) saveSmart({ maxPages: Number(b.dataset.val) });
});

chrome.storage.sync.get({ whp_smart: SMART_DEFAULTS, whp_ai: AI_DEFAULTS }, ({ whp_smart, whp_ai }) => {
  smartCfg = { ...SMART_DEFAULTS, ...whp_smart };
  aiCfg = { ...AI_DEFAULTS, ...whp_ai };
  renderSmart();
  $('ai-deep').checked = !!aiCfg.deep;
});

// ── KI-Filter (Claude) ───────────────────────────────────────────────────

let aiKeyStored = false;

function showAiResult(msg, type) {
  const el = $('ai-test-result');
  el.textContent = msg;
  el.className = 'result ' + type;
}

function hideAiResult() {
  $('ai-test-result').className = 'result hidden';
}

async function renderAiKey() {
  const { whp_ai_key } = await chrome.storage.local.get('whp_ai_key');
  aiKeyStored = !!whp_ai_key;
  $('ai-key-empty').classList.toggle('hidden', aiKeyStored);
  $('ai-key-saved').classList.toggle('hidden', !aiKeyStored);
  $('ai-key-mask').textContent = aiKeyStored ? '••••' + String(whp_ai_key).slice(-4) : '';
  $('ai-test').disabled = !aiKeyStored;
}

async function saveAiKey() {
  const input = $('ai-key-input');
  const key = input.value.trim();
  if (!key) { input.focus(); return; }
  if (!key.startsWith('sk-ant-')) {
    showAiResult('Das sieht nicht nach einem Anthropic-Schlüssel aus (beginnt mit „sk-ant-“).', 'err');
    return;
  }
  await chrome.storage.local.set({ whp_ai_key: key });
  input.value = '';
  hideAiResult();
  await renderAiKey();
}

$('ai-key-save').addEventListener('click', saveAiKey);
$('ai-key-input').addEventListener('keydown', e => { if (e.key === 'Enter') saveAiKey(); });

$('ai-key-remove').addEventListener('click', async () => {
  await chrome.storage.local.remove('whp_ai_key');
  hideAiResult();
  await renderAiKey();
});

$('ai-test').addEventListener('click', () => {
  const btn = $('ai-test');
  if (!aiKeyStored) return;
  btn.disabled = true;
  showAiResult('Schlüssel wird geprüft…', 'info');
  chrome.runtime.sendMessage({ action: 'whpAiTest' }, res => {
    btn.disabled = !aiKeyStored;
    if (res?.ok) { showAiResult('Schlüssel funktioniert – der KI-Filter ist bereit.', 'ok'); return; }
    showAiResult('Test fehlgeschlagen: ' + (res?.error || chrome.runtime.lastError?.message || 'Unbekannter Fehler'), 'err');
  });
});

$('ai-key-link').addEventListener('click', e => {
  e.preventDefault();
  chrome.tabs.create({ url: e.currentTarget.href });
});

$('ai-deep').addEventListener('change', e => {
  aiCfg = { ...aiCfg, deep: e.target.checked };
  chrome.storage.sync.set({ whp_ai: aiCfg });
});

renderAiKey();


// ── Ansicht (UI layer) tab ───────────────────────────────────────────────
// Settings live in chrome.storage.sync → ui.js picks changes up live.

const UI_DEFAULTS = { enabled: true, maxWidth: 'full', cardSize: 'M', hdImages: true, bigGallery: true, hideAds: true };
let uiCfg = { ...UI_DEFAULTS };
const uiSegs = document.querySelectorAll('#ui-options .seg[data-key]');

function renderUiTab() {
  for (const k of ['enabled', 'hdImages', 'bigGallery', 'hideAds']) $('ui-' + k).checked = !!uiCfg[k];
  uiSegs.forEach(seg => {
    seg.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.val === String(uiCfg[seg.dataset.key])));
  });
  $('ui-options').classList.toggle('disabled', !uiCfg.enabled);
}

function saveUi(patch) {
  uiCfg = { ...uiCfg, ...patch };
  chrome.storage.sync.set({ whp_ui: uiCfg });
  renderUiTab();
}

for (const k of ['enabled', 'hdImages', 'bigGallery', 'hideAds']) {
  $('ui-' + k).addEventListener('change', e => saveUi({ [k]: e.target.checked }));
}
uiSegs.forEach(seg => {
  seg.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b) saveUi({ [seg.dataset.key]: b.dataset.val });
  });
});

chrome.storage.sync.get({ whp_ui: UI_DEFAULTS }, ({ whp_ui }) => {
  uiCfg = { ...UI_DEFAULTS, ...whp_ui };
  renderUiTab();
});


// ── Fahrzeit (drive time) ────────────────────────────────────────────────

const DRIVE_DEFAULTS = { enabled: true, cards: true, mode: 'auto', manual: null };
let driveCfg = { ...DRIVE_DEFAULTS };

function ago(ts) {
  const min = Math.round((Date.now() - ts) / 60000);
  if (min < 1) return 'gerade eben';
  if (min < 60) return `vor ${min} Min.`;
  const h = Math.round(min / 60);
  return h < 24 ? `vor ${h} Std.` : `vor ${Math.round(h / 24)} Tagen`;
}

async function renderDrive() {
  $('drive-enabled').checked = !!driveCfg.enabled;
  $('drive-cards').checked = driveCfg.cards !== false;
  $('drive-options').classList.toggle('disabled', !driveCfg.enabled);
  $('drive-mode').querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.val === driveCfg.mode));
  $('drive-auto').classList.toggle('hidden', driveCfg.mode !== 'auto');
  $('drive-manual').classList.toggle('hidden', driveCfg.mode !== 'manual');

  const { whp_pos } = await chrome.storage.local.get('whp_pos');
  const pos = $('drive-pos');
  pos.classList.remove('err');
  pos.textContent = whp_pos
    ? `${whp_pos.label || whp_pos.lat.toFixed(3) + ', ' + whp_pos.lon.toFixed(3)} · ${ago(whp_pos.ts)}`
    : 'Noch kein Standort ermittelt';

  const ms = $('drive-manual-status');
  ms.classList.remove('err');
  ms.textContent = driveCfg.manual ? driveCfg.manual.label : 'Noch kein Ort gespeichert';
  if (driveCfg.manual && !$('drive-addr').value) $('drive-addr').value = driveCfg.manual.query || '';
}

function saveDrive(patch) {
  driveCfg = { ...driveCfg, ...patch };
  chrome.storage.sync.set({ whp_drive: driveCfg });
  renderDrive();
}

$('drive-enabled').addEventListener('change', e => saveDrive({ enabled: e.target.checked }));
$('drive-cards').addEventListener('change', e => saveDrive({ cards: e.target.checked }));
$('drive-mode').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b) saveDrive({ mode: b.dataset.val });
});

$('drive-locate').addEventListener('click', () => {
  const btn = $('drive-locate');
  btn.disabled = true;
  setLabel(btn, 'Ermittle Standort…');
  chrome.runtime.sendMessage({ action: 'whpLocate' }, res => {
    btn.disabled = false;
    setLabel(btn, 'Standort jetzt ermitteln');
    if (res?.ok) { renderDrive(); return; }
    const pos = $('drive-pos');
    pos.classList.add('err');
    pos.textContent = (res?.error || chrome.runtime.lastError?.message || 'Fehler') +
      ' – prüfe macOS Systemeinstellungen → Datenschutz → Ortungsdienste → Chrome, oder nutze „Fester Ort“.';
  });
});

function saveManual() {
  const query = $('drive-addr').value.trim();
  if (!query) return;
  const ms = $('drive-manual-status');
  ms.classList.remove('err');
  ms.textContent = 'Suche…';
  chrome.runtime.sendMessage({ action: 'whpGeocode', query }, res => {
    if (res?.ok) { saveDrive({ manual: { lat: res.lat, lon: res.lon, label: res.label, query } }); return; }
    ms.classList.add('err');
    ms.textContent = res?.error || 'Ort nicht gefunden';
  });
}
$('drive-save').addEventListener('click', saveManual);
$('drive-addr').addEventListener('keydown', e => { if (e.key === 'Enter') saveManual(); });

chrome.storage.sync.get({ whp_drive: DRIVE_DEFAULTS }, ({ whp_drive }) => {
  driveCfg = { ...DRIVE_DEFAULTS, ...whp_drive };
  renderDrive();
});
