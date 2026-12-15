// Plus — shared service-worker add-ons for Vinted Plus and Willhaben Plus:
//   1. Right-click menus: "Bild-Rückwärtssuche" (Lens, Bing, Yandex, TinEye) on this site, and
//      "Bild auf … suchen" on any image anywhere (uses the site's own Bildersuche).
//   2. Update check against the GitHub release: prompt to download, then reload itself as soon
//      as the new files are in the extension folder.
// Works both via importScripts() (classic worker) and import (module worker). The repository is
// read from manifest.homepage_url, so this file is identical in both extensions.
(() => {
  const manifest = chrome.runtime.getManifest();

  // ── 1. Reverse image search ────────────────────────────────────────────────
  const ENGINES = [
    { id: 'lens', title: 'Google Lens', url: (u) => `https://lens.google.com/uploadbyurl?url=${encodeURIComponent(u)}` },
    { id: 'bing', title: 'Bing', url: (u) => `https://www.bing.com/images/search?view=detailv2&iss=sbi&form=SBIVSP&sbisrc=UrlPaste&q=imgurl:${encodeURIComponent(u)}` },
    { id: 'yandex', title: 'Yandex', url: (u) => `https://yandex.com/images/search?rpt=imageview&url=${encodeURIComponent(u)}` },
    { id: 'tineye', title: 'TinEye', url: (u) => `https://tineye.com/search?url=${encodeURIComponent(u)}` },
  ];
  const MENU = 'plus-revimg';
  // "Search this image on <site>" on every image on every site: the image is fetched here and
  // handed to the site's own "Bildersuche" in a new tab (reverse-image.js does the upload there).
  const SITE_MENU = 'plus-sitesearch';
  const SITE = /vinted/i.test(manifest.name)
    ? { label: 'Vinted', fallback: 'www.vinted.at', match: /(^|\.)vinted\.[a-z.]+$/, path: '/' }
    : { label: 'willhaben', fallback: 'www.willhaben.at', match: /(^|\.)willhaben\.at$/, path: '/iad/kaufen-und-verkaufen' };
  const lensOnSite = (img, host) =>
    `https://lens.google.com/uploadbyurl?url=${encodeURIComponent(img)}&q=${encodeURIComponent(`site:${host.replace(/^www\./, '')}`)}`;
  const pending = new Map(); // tabId -> { dataUrl, at }

  // Fetch the image and re-encode it as JPEG (sites reject webp/avif uploads).
  async function imageAsJpegDataUrl(src) {
    const res = await fetch(src, { credentials: 'omit' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    let blob = await res.blob();
    try {
      const bmp = await createImageBitmap(blob);
      const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      const c = new OffscreenCanvas(Math.round(bmp.width * scale), Math.round(bmp.height * scale));
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(bmp, 0, 0, c.width, c.height);
      blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
    } catch { /* keep the original bytes */ }
    const buf = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return `data:${blob.type || 'image/jpeg'};base64,${btoa(bin)}`;
  }
  const pages = [...new Set((manifest.content_scripts || [])
    .filter((c) => (c.js || []).includes('reverse-image.js'))
    .flatMap((c) => c.matches))];

  function createMenus() {
    chrome.contextMenus.removeAll(() => {
      const base = { contexts: ['image', 'link', 'page', 'video'], documentUrlPatterns: pages };
      chrome.contextMenus.create({ ...base, id: MENU, title: 'Bild-Rückwärtssuche' });
      for (const e of ENGINES) chrome.contextMenus.create({ ...base, id: `${MENU}:${e.id}`, parentId: MENU, title: e.title });
      chrome.contextMenus.create({ ...base, id: `${MENU}:sep`, parentId: MENU, type: 'separator' });
      chrome.contextMenus.create({ ...base, id: `${MENU}:all`, parentId: MENU, title: 'Alle Suchmaschinen öffnen' });
      chrome.contextMenus.create({ id: SITE_MENU, title: `Bild auf ${SITE.label} suchen`, contexts: ['image'] });
    });
  }

  chrome.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId === SITE_MENU) {
      // Ask first (must happen right away, while the click still counts as a user gesture).
      let granted = false;
      try { granted = await chrome.permissions.request({ origins: ['<all_urls>'] }); } catch {}
      const img = info.srcUrl || '';
      if (!/^https?:/i.test(img)) {
        chrome.notifications?.create({ type: 'basic', iconUrl: manifest.icons[Object.keys(manifest.icons).pop()],
          title: manifest.name, message: 'Dieses Bild hat keine öffentliche Adresse und kann nicht gesucht werden.' });
        return;
      }
      const host = (await chrome.storage.local.get('plusSiteHost')).plusSiteHost || SITE.fallback;
      const at = { index: tab ? tab.index + 1 : undefined, openerTabId: tab?.id };
      let dataUrl = null;
      if (granted) { try { dataUrl = await imageAsJpegDataUrl(img); } catch (e) { console.warn('[plus] image fetch failed', e); } }
      if (!dataUrl) { // no permission or the image can't be fetched: Google Lens limited to the site
        chrome.tabs.create({ url: lensOnSite(img, host), ...at });
        return;
      }
      const t = await chrome.tabs.create({ url: `https://${host}${SITE.path}`, ...at });
      pending.set(t.id, { dataUrl, at: Date.now() });
      await chrome.storage.session?.set({ [`plusImg:${t.id}`]: dataUrl }).catch(() => {});
      return;
    }
    if (!String(info.menuItemId).startsWith(`${MENU}:`) || !tab) return;
    const which = String(info.menuItemId).slice(MENU.length + 1);
    const opts = { frameId: info.frameId || 0 };
    let url = null;
    try { url = (await chrome.tabs.sendMessage(tab.id, { plusRevImg: 'get' }, opts))?.url; } catch {}
    if (!url && info.mediaType === 'image' && /^https?:/i.test(info.srcUrl || '')) url = info.srcUrl;
    if (!url) {
      chrome.tabs.sendMessage(tab.id, { plusRevImg: 'toast', text: 'Kein Bild an dieser Stelle gefunden.' }, opts).catch(() => {});
      return;
    }
    const engines = which === 'all' ? ENGINES : ENGINES.filter((e) => e.id === which);
    engines.forEach((e, i) => chrome.tabs.create({ url: e.url(url), index: tab.index + 1 + i, openerTabId: tab.id, active: i === 0 }));
  });

  // ── 2. Updates ─────────────────────────────────────────────────────────────
  // Unpacked extensions can't replace their own files and Chrome only auto-updates Web Store
  // installs. So: check the GitHub release, prompt the user (popup banner + notification) to
  // download it, and as soon as the new files are on disk, reload ourselves automatically
  // (an unpacked extension reads its files straight from the folder).
  const [, OWNER, REPO] = (manifest.homepage_url || '').match(/github\.com\/([^/]+)\/([^/#?]+)/) || [];
  const ALARM = 'plus-update-check';
  const DISK_ALARM = 'plus-disk-check';
  const KEY = 'plusUpdate'; // chrome.storage.local: { latest, notes, page, zipUrl, checkedAt, error, notified, snoozed, justUpdated }

  const newer = (a, b) => { // is version a > b ?
    if (!a || !b) return false;
    const pa = String(a).replace(/^v/, '').split('.').map(Number), pb = String(b).replace(/^v/, '').split('.').map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pa[i] || 0) - (pb[i] || 0);
      if (d) return d > 0;
    }
    return false;
  };

  const getState = async () => (await chrome.storage.local.get(KEY))[KEY] || {};
  const setState = async (patch) => { const s = { ...(await getState()), ...patch }; await chrome.storage.local.set({ [KEY]: s }); return s; };

  /** Version of the manifest.json currently on disk (differs from the running one after unzipping). */
  async function diskVersion() {
    try {
      const r = await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' });
      return (await r.json()).version;
    } catch { return null; }
  }

  /** New files on disk? Reload into them. Returns true if a reload was started. */
  async function reloadIfFilesChanged() {
    const v = await diskVersion();
    if (!v || v === manifest.version) return false;
    await setState({ justUpdated: { from: manifest.version, to: v } });
    setTimeout(() => chrome.runtime.reload(), 200);
    return true;
  }

  async function check() {
    if (await reloadIfFilesChanged()) return getState();
    if (!OWNER) return setState({ error: 'Kein GitHub-Repository im Manifest' });
    try {
      const r = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
      if (!r.ok) throw new Error(`GitHub HTTP ${r.status}`);
      const rel = await r.json();
      const zip = (rel.assets || []).find((a) => /\.zip$/i.test(a.name) && !/firefox/i.test(a.name));
      const s = await setState({
        latest: String(rel.tag_name || '').replace(/^v/, ''),
        notes: rel.body || '',
        page: rel.html_url,
        zipUrl: zip ? zip.browser_download_url : null,
        checkedAt: Date.now(),
        error: null,
      });
      const available = newer(s.latest, manifest.version);
      // While an update is pending, look for the new files every minute so we reload right after unzipping.
      if (available) chrome.alarms.create(DISK_ALARM, { periodInMinutes: 1 });
      else chrome.alarms.clear(DISK_ALARM);
      if (available && s.notified !== s.latest && !(s.snoozed > Date.now()) && chrome.notifications) {
        await setState({ notified: s.latest });
        chrome.notifications.create('plus-update', {
          type: 'basic',
          iconUrl: manifest.icons[Object.keys(manifest.icons).pop()],
          title: `${manifest.name} ${s.latest} ist verfügbar`,
          message: `Du hast ${manifest.version}. Klicke hier für das Update.`,
          priority: 1,
        });
      }
      return s;
    } catch (e) {
      return setState({ checkedAt: Date.now(), error: String(e.message || e) });
    }
  }

  chrome.notifications?.onClicked.addListener((id) => {
    if (id !== 'plus-update') return;
    chrome.notifications.clear(id);
    chrome.tabs.create({ url: chrome.runtime.getURL('popup.html') });
  });

  chrome.runtime.onMessage.addListener((msg, _sender, send) => {
    if (msg && msg.plusSiteHost && SITE.match.test(msg.plusSiteHost)) {
      chrome.storage.local.set({ plusSiteHost: msg.plusSiteHost });
      return;
    }
    if (msg && msg.plusImgSearch === 'take' && _sender.tab) { // the new site tab picks up its image once
      const id = _sender.tab.id, key = `plusImg:${id}`;
      (async () => {
        let d = pending.get(id)?.dataUrl;
        if (!d && chrome.storage.session) d = (await chrome.storage.session.get(key))[key];
        pending.delete(id);
        chrome.storage.session?.remove(key).catch(() => {});
        return { dataUrl: d || null };
      })().then(send);
      return true;
    }
    if (msg && msg.plusImgSearch === 'failed') {
      chrome.notifications?.create({ type: 'basic', iconUrl: manifest.icons[Object.keys(manifest.icons).pop()],
        title: manifest.name, message: `Die ${SITE.label}-Bildersuche konnte nicht gestartet werden (${msg.reason || 'unbekannt'}).` });
      return;
    }
    if (!msg || !msg.plusUpdate) return;
    (async () => {
      switch (msg.plusUpdate) {
        case 'check': await check(); break;
        case 'diskCheck': await reloadIfFilesChanged(); break;
        case 'reloadNow': setTimeout(() => chrome.runtime.reload(), 100); break;
        case 'snooze': await setState({ snoozed: Date.now() + 24 * 3600 * 1000 }); break;
        case 'dismissUpdated': await setState({ justUpdated: null }); break;
        default:
      }
      const s = await getState();
      return {
        ...s,
        current: manifest.version,
        available: newer(s.latest, manifest.version),
        snoozedNow: s.snoozed > Date.now(),
        extId: chrome.runtime.id,
        repo: manifest.homepage_url,
      };
    })().then(send, (e) => send({ ok: false, error: String(e.message || e) }));
    return true;
  });

  chrome.runtime.onInstalled.addListener((d) => {
    createMenus();
    chrome.alarms.create(ALARM, { delayInMinutes: 1, periodInMinutes: 360 });
    if (d.reason === 'update' && d.previousVersion && d.previousVersion !== manifest.version) {
      setState({ justUpdated: { from: d.previousVersion, to: manifest.version } });
    }
  });
  chrome.runtime.onStartup.addListener(() => { check(); });
  chrome.alarms.onAlarm.addListener((a) => {
    if (a.name === ALARM) check();
    if (a.name === DISK_ALARM) reloadIfFilesChanged();
  });
})();
