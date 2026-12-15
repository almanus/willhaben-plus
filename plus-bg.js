// Plus — shared service-worker add-ons for Vinted Plus and Willhaben Plus:
//   1. Right-click "Bild-Rückwärtssuche" (reverse image search) menu.
//   2. Update check against the GitHub release, with one-click / automatic update through the
//      optional native helper (updater/host.sh, installed by "Auto-Update installieren.command").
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
    });
  }

  chrome.contextMenus.onClicked.addListener(async (info, tab) => {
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
  const [, OWNER, REPO] = (manifest.homepage_url || '').match(/github\.com\/([^/]+)\/([^/#?]+)/) || [];
  const HOST = OWNER && `com.${OWNER}.${REPO}`.toLowerCase().replace(/[^a-z0-9_.]/g, '_');
  const ALARM = 'plus-update-check';
  const KEY = 'plusUpdate'; // chrome.storage.local: { latest, notes, page, zipUrl, checkedAt, error, notified, justUpdated }
  const AUTO = 'plusAutoUpdate'; // chrome.storage.local, default true

  const newer = (a, b) => { // is version a > b ?
    const pa = String(a).replace(/^v/, '').split('.').map(Number), pb = String(b).replace(/^v/, '').split('.').map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pa[i] || 0) - (pb[i] || 0);
      if (d) return d > 0;
    }
    return false;
  };

  const getState = async () => (await chrome.storage.local.get(KEY))[KEY] || {};
  const setState = async (patch) => { const s = { ...(await getState()), ...patch }; await chrome.storage.local.set({ [KEY]: s }); return s; };
  const autoOn = async () => (await chrome.storage.local.get(AUTO))[AUTO] !== false;

  function native(msg) {
    return new Promise((resolve) => {
      if (!HOST || !chrome.runtime.sendNativeMessage) return resolve({ ok: false, error: 'unsupported' });
      try {
        chrome.runtime.sendNativeMessage(HOST, msg, (r) => {
          resolve(chrome.runtime.lastError ? { ok: false, error: chrome.runtime.lastError.message, missing: true } : (r || { ok: false, error: 'Keine Antwort' }));
        });
      } catch (e) { resolve({ ok: false, error: String(e.message || e), missing: true }); }
    });
  }

  async function check() {
    if (!OWNER) return setState({ error: 'Kein GitHub-Repository im Manifest' });
    try {
      const r = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
      if (!r.ok) throw new Error(`GitHub HTTP ${r.status}`);
      const rel = await r.json();
      const zip = (rel.assets || []).find((a) => /\.zip$/i.test(a.name));
      const s = await setState({
        latest: String(rel.tag_name || '').replace(/^v/, ''),
        notes: rel.body || '',
        page: rel.html_url,
        zipUrl: zip ? zip.browser_download_url : null,
        checkedAt: Date.now(),
        error: null,
      });
      if (newer(s.latest, manifest.version)) await onUpdateAvailable(s);
      return s;
    } catch (e) {
      return setState({ checkedAt: Date.now(), error: String(e.message || e) });
    }
  }

  async function onUpdateAvailable(s) {
    if (await autoOn()) {
      const ping = await native({ action: 'ping' });
      if (ping.ok) { const r = await apply(); if (r.ok) return; }
    }
    if (s.notified !== s.latest && chrome.notifications) {
      await setState({ notified: s.latest });
      chrome.notifications.create('plus-update', {
        type: 'basic',
        iconUrl: manifest.icons[Object.keys(manifest.icons).pop()],
        title: `${manifest.name} ${s.latest} ist verfügbar`,
        message: `Du hast ${manifest.version}. Klicke hier, um zu aktualisieren.`,
        priority: 1,
      });
    }
  }

  async function apply() {
    const s = await getState();
    if (!newer(s.latest, manifest.version)) return { ok: false, error: 'Bereits aktuell' };
    const r = await native({ action: 'update', zipUrl: s.zipUrl, version: s.latest });
    if (!r.ok) return r;
    await setState({ justUpdated: { from: manifest.version, to: s.latest } });
    setTimeout(() => chrome.runtime.reload(), 300); // pick up the new files from disk
    return { ok: true };
  }

  chrome.notifications?.onClicked.addListener(async (id) => {
    if (id !== 'plus-update') return;
    const r = await apply();
    if (!r.ok) { const s = await getState(); chrome.tabs.create({ url: s.page || manifest.homepage_url }); }
  });

  chrome.runtime.onMessage.addListener((msg, _sender, send) => {
    if (!msg || !msg.plusUpdate) return;
    (async () => {
      switch (msg.plusUpdate) {
        case 'check': await check(); break;
        case 'apply': return apply();
        case 'setAuto': await chrome.storage.local.set({ [AUTO]: !!msg.value }); break;
        case 'dismissUpdated': await setState({ justUpdated: null }); break;
      }
      const s = await getState();
      const ping = await native({ action: 'ping' });
      return {
        ...s,
        current: manifest.version,
        available: newer(s.latest, manifest.version),
        auto: await autoOn(),
        helper: !!ping.ok,
        helperMode: ping.mode,
        extId: chrome.runtime.id,
        repo: manifest.homepage_url,
      };
    })().then(send, (e) => send({ ok: false, error: String(e.message || e) }));
    return true;
  });

  chrome.runtime.onInstalled.addListener(() => {
    createMenus();
    chrome.alarms.create(ALARM, { delayInMinutes: 1, periodInMinutes: 360 });
  });
  chrome.runtime.onStartup.addListener(() => { check(); });
  chrome.alarms.onAlarm.addListener((a) => { if (a.name === ALARM) check(); });
})();
