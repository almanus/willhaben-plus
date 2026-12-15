// Plus — update banner + version footer for the popup (shared by Vinted Plus and Willhaben Plus).
// Set the accent colour with --plus-accent on <html> or <body>.
(() => {
  const css = `
  .plus-upd{margin:8px 10px;padding:10px 12px;border-radius:8px;font:13px/1.4 system-ui,-apple-system,sans-serif;
    background:color-mix(in srgb,var(--plus-accent,#007782) 12%,transparent);color:inherit;
    border:1px solid color-mix(in srgb,var(--plus-accent,#007782) 35%,transparent)}
  .plus-upd b{font-weight:600}
  .plus-upd .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px}
  .plus-upd button,.plus-upd a.btn{all:unset;cursor:pointer;padding:6px 12px;border-radius:6px;font-weight:600;
    background:var(--plus-accent,#007782);color:#fff}
  .plus-upd button.ghost{background:none;color:var(--plus-accent,#007782);padding:6px 4px}
  .plus-upd .hint{opacity:.75;font-size:12px;margin-top:6px}
  .plus-upd code{font-size:11px;user-select:all}
  .plus-foot{display:flex;gap:10px;align-items:center;justify-content:center;flex-wrap:wrap;padding:8px 10px 10px;
    font:12px/1.3 system-ui,-apple-system,sans-serif;opacity:.7}
  .plus-foot a{color:inherit;cursor:pointer;text-decoration:underline}
  .plus-foot label{display:inline-flex;gap:4px;align-items:center;cursor:pointer}`;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  const banner = document.createElement('div');
  const foot = document.createElement('div');
  foot.className = 'plus-foot';
  document.body.prepend(banner);
  document.body.append(foot);

  const send = (op, extra) => chrome.runtime.sendMessage({ plusUpdate: op, ...extra });
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function render(s, busy) {
    if (!s || s.ok === false && !s.current) { banner.innerHTML = ''; foot.textContent = ''; return; }
    banner.className = '';
    banner.innerHTML = '';
    if (s.justUpdated) {
      banner.className = 'plus-upd';
      banner.innerHTML = `✓ Aktualisiert auf <b>${esc(s.current)}</b>.<div class="row"><button class="ghost" data-a="dismiss">OK</button>` +
        (s.page ? `<a class="btn" style="background:none;color:var(--plus-accent,#007782)" href="${esc(s.page)}" target="_blank">Was ist neu?</a>` : '') + '</div>';
    } else if (s.available) {
      banner.className = 'plus-upd';
      banner.innerHTML = `<b>Update verfügbar: ${esc(s.latest)}</b> (du hast ${esc(s.current)})` +
        '<div class="row">' +
        (s.helper
          ? `<button data-a="apply">${busy ? 'Wird aktualisiert …' : 'Jetzt aktualisieren'}</button>`
          : `<a class="btn" href="${esc(s.zipUrl || s.page)}" target="_blank">Herunterladen</a>`) +
        `<a class="btn" style="background:none;color:var(--plus-accent,#007782)" href="${esc(s.page)}" target="_blank">Details</a></div>` +
        (s.helper ? '' : '<div class="hint">Für Ein-Klick- und Auto-Updates einmalig im Erweiterungsordner <b>Auto-Update installieren.command</b> (Mac) bzw. <b>Install Auto-Update (Windows).bat</b> doppelklicken.</div>') +
        (s.updateError ? `<div class="hint">Fehler: ${esc(s.updateError)}</div>` : '');
    }
    const checked = s.checkedAt ? new Date(s.checkedAt).toLocaleString('de-AT', { dateStyle: 'short', timeStyle: 'short' }) : '–';
    foot.innerHTML = `<span>v${esc(s.current)}${s.available ? '' : s.error ? ' · Prüfung fehlgeschlagen' : ' · aktuell'}</span>` +
      `<a data-a="check" title="Zuletzt geprüft: ${esc(checked)}">${busy === 'check' ? 'Prüfe …' : 'Nach Updates suchen'}</a>` +
      (s.helper
        ? `<label title="Neue Versionen automatisch installieren"><input type="checkbox" data-a="auto" ${s.auto ? 'checked' : ''}>Auto-Update</label>`
        : `<span title="Helfer nicht installiert – siehe README">Auto-Update: aus</span>`);
  }

  let state = null;
  async function run(op, extra, busy) {
    if (busy) render(state, busy);
    const r = await send(op, extra);
    if (op === 'apply') {
      if (r && r.ok) { banner.innerHTML = '<div class="plus-upd">Aktualisiert – wird neu geladen …</div>'; return; }
      state = { ...state, updateError: (r && r.error) || 'Unbekannter Fehler' };
    } else state = r;
    render(state);
  }

  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]');
    if (!a || !(banner.contains(a) || foot.contains(a))) return;
    if (a.dataset.a === 'auto') return run('setAuto', { value: a.checked });
    e.preventDefault();
    if (a.dataset.a === 'apply') run('apply', null, true);
    else if (a.dataset.a === 'check') run('check', null, 'check');
    else if (a.dataset.a === 'dismiss') run('dismissUpdated');
  });

  // Show the stored state right away, then ask GitHub for the newest release.
  run('status').then(() => run('check', null, 'check'));
})();
