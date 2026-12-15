// Plus — update banner + version footer for the popup (shared by Vinted Plus and Willhaben Plus).
// Set the accent colour with --plus-accent on <body>.
(() => {
  const css = `
  .plus-upd{margin:8px 10px;padding:10px 12px;border-radius:8px;font:13px/1.45 system-ui,-apple-system,sans-serif;
    background:color-mix(in srgb,var(--plus-accent,#007782) 12%,transparent);color:inherit;
    border:1px solid color-mix(in srgb,var(--plus-accent,#007782) 35%,transparent)}
  .plus-upd b{font-weight:600}
  .plus-upd .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px}
  .plus-upd .btn{all:unset;cursor:pointer;padding:6px 12px;border-radius:6px;font-weight:600;background:var(--plus-accent,#007782);color:#fff}
  .plus-upd .link{all:unset;cursor:pointer;color:var(--plus-accent,#007782);font-weight:600;padding:6px 4px}
  .plus-upd ol{margin:8px 0 0 18px;padding:0}
  .plus-upd li{margin:2px 0}
  .plus-upd .hint{opacity:.75;font-size:12px;margin-top:6px}
  .plus-foot{display:flex;gap:10px;align-items:center;justify-content:center;flex-wrap:wrap;padding:8px 10px 10px;
    font:12px/1.3 system-ui,-apple-system,sans-serif;opacity:.7}
  .plus-foot a{color:inherit;cursor:pointer;text-decoration:underline}`;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  const banner = document.createElement('div');
  const foot = document.createElement('div');
  foot.className = 'plus-foot';
  document.body.prepend(banner);
  document.body.append(foot);

  const send = (op) => chrome.runtime.sendMessage({ plusUpdate: op });
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let state = null;
  let busy = false;
  let watcher = null;

  function render() {
    const s = state;
    banner.className = '';
    banner.innerHTML = '';
    if (!s || !s.current) { foot.textContent = ''; return; }
    if (s.justUpdated) {
      banner.className = 'plus-upd';
      banner.innerHTML = `✓ Aktualisiert auf <b>${esc(s.current)}</b>.<div class="row"><button class="link" data-a="dismiss">OK</button>` +
        (s.page ? `<a class="link" href="${esc(s.page)}" target="_blank">Was ist neu?</a>` : '') + '</div>';
    } else if (s.available && !s.snoozedNow) {
      banner.className = 'plus-upd';
      banner.innerHTML = `<b>Update verfügbar: ${esc(s.latest)}</b> (du hast ${esc(s.current)})` +
        '<ol>' +
        `<li><a class="link" style="padding:0" href="${esc(s.zipUrl || s.page)}" target="_blank">ZIP herunterladen</a></li>` +
        '<li>Entpacken und die Dateien in den Erweiterungsordner kopieren (vorhandene ersetzen).</li>' +
        '<li>Fertig – die Erweiterung erkennt die neuen Dateien und lädt sich selbst neu.</li>' +
        '</ol>' +
        `<div class="row"><a class="btn" href="${esc(s.zipUrl || s.page)}" target="_blank">Herunterladen</a>` +
        '<button class="link" data-a="reload" title="Falls sie sich nicht von selbst neu lädt">Jetzt neu laden</button>' +
        '<button class="link" data-a="snooze">Morgen erinnern</button>' +
        `<a class="link" href="${esc(s.page)}" target="_blank">Details</a></div>`;
      startWatching();
    }
    const checked = s.checkedAt ? new Date(s.checkedAt).toLocaleString('de-AT', { dateStyle: 'short', timeStyle: 'short' }) : '–';
    let status = ' · aktuell';
    if (s.available) status = ` · ${esc(s.latest)} verfügbar`;
    else if (s.error) status = ' · Prüfung fehlgeschlagen';
    foot.innerHTML = `<span>v${esc(s.current)}${status}</span>` +
      `<a data-a="check" title="Zuletzt geprüft: ${esc(checked)}">${busy ? 'Prüfe …' : 'Nach Updates suchen'}</a>`;
  }

  // While the prompt is showing, look for the unzipped files every 2 s and reload into them.
  function startWatching() {
    if (watcher) return;
    watcher = setInterval(() => send('diskCheck').catch(() => {}), 2000);
  }

  async function run(op) {
    const r = await send(op);
    if (r && r.current) state = r;
    busy = false;
    render();
  }

  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]');
    if (!a || !(banner.contains(a) || foot.contains(a))) return;
    e.preventDefault();
    if (a.dataset.a === 'check') { busy = true; render(); run('check'); }
    else if (a.dataset.a === 'reload') send('reloadNow');
    else if (a.dataset.a === 'snooze') run('snooze');
    else if (a.dataset.a === 'dismiss') run('dismissUpdated');
  });

  // Show the stored state right away, then ask GitHub for the newest release.
  run('status').then(() => { busy = true; render(); return run('check'); });
})();
