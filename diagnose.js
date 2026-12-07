// Paste this into the browser console on a willhaben listing page
// It will log exactly what's available and where
(function diagnose() {
  const nd = document.getElementById('__NEXT_DATA__');
  if (!nd) { console.log('[WG] No __NEXT_DATA__ found'); return; }

  const root = JSON.parse(nd.textContent);
  const pp = root?.props?.pageProps;

  console.log('[WG] pageProps keys:', Object.keys(pp || {}));

  // Show all top-level values that look like objects (candidate listing nodes)
  for (const k of Object.keys(pp || {})) {
    const v = pp[k];
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      console.log(`[WG] pageProps.${k} keys:`, Object.keys(v));
    }
  }

  // Try common paths
  const paths = [
    'advertDetails', 'advert', 'listing', 'ad', 'item',
    'data.advertDetails', 'data.advert', 'searchResult',
    'serverSideProps', 'initialState', 'pageData',
  ];
  for (const p of paths) {
    const parts = p.split('.');
    let node = pp;
    for (const part of parts) node = node?.[part];
    if (node) console.log(`[WG] FOUND at pageProps.${p}:`, JSON.stringify(node).slice(0, 300));
  }

  // Find anything with a price field
  function scan(obj, path, depth = 0) {
    if (depth > 6 || !obj || typeof obj !== 'object') return;
    for (const [k, v] of Object.entries(obj)) {
      const here = `${path}.${k}`;
      if ((k === 'price' || k === 'heading' || k === 'description') && v) {
        console.log(`[WG] candidate at ${here}:`, typeof v === 'object' ? JSON.stringify(v).slice(0,200) : v);
      }
      if (k === 'images' && Array.isArray(v) && v.length) {
        console.log(`[WG] images at ${here}:`, v.slice(0,2));
      }
      scan(v, here, depth + 1);
    }
  }
  scan(pp, 'pageProps', 0);

  // DOM fallback report
  console.log('[WG] --- DOM report ---');
  const imgs = [...document.querySelectorAll('img')].filter(i => i.src && i.naturalWidth > 50);
  console.log('[WG] imgs with src (w>50):', imgs.map(i => i.src));

  const h1 = document.querySelector('h1');
  console.log('[WG] h1:', h1?.textContent?.trim());

  // Look for price-like elements
  [...document.querySelectorAll('*')].filter(e =>
    e.children.length === 0 && e.textContent.match(/^\s*€\s*[\d.,]+\s*$/)
  ).forEach(e => console.log('[WG] price-like el:', e.tagName, e.className, e.textContent.trim()));

  // Seller type
  [...document.querySelectorAll('*')].filter(e =>
    e.children.length === 0 && (e.textContent.trim() === 'Unternehmen' || e.textContent.trim() === 'Privatperson')
  ).forEach(e => console.log('[WG] seller type el:', e.tagName, e.className, e.textContent.trim()));

  // All data-testid attributes
  const testIds = [...document.querySelectorAll('[data-testid]')].map(e => e.getAttribute('data-testid'));
  console.log('[WG] all data-testid:', [...new Set(testIds)]);
})();
