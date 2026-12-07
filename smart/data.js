// Willhaben Plus — Smart-Filter data layer
// Fetches willhaben search pages (200 listings each) and listing pages, parses the
// embedded Next.js data (__NEXT_DATA__) and normalizes ads into the Listing shape
// documented in smart/INTERFACE.md.
(function (root) {
  'use strict';
  const WHP = root.WHP = root.WHP || {};

  const NEXT_RE = /<script id="__NEXT_DATA__" type="application\/json"[^>]*>([\s\S]*?)<\/script>/;
  const IMG_BASE = 'https://cache.willhaben.at/mmo/';
  const ROWS = 200;

  function parseNextData(html) {
    const m = html.match(NEXT_RE);
    if (!m) throw new Error('Keine Seitendaten gefunden');
    return JSON.parse(m[1]).props?.pageProps || {};
  }

  function attrMap(ad) {
    const out = {};
    for (const a of ad?.attributes?.attribute || []) out[a.name] = a.values?.[0];
    return out;
  }

  function stripHtml(html) {
    return String(html || '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h\d)>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function num(v) {
    if (v == null || v === '') return null;
    const n = parseFloat(String(v).replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }

  function normalize(ad) {
    const a = attrMap(ad);
    let [lat, lon] = String(a.COORDINATES || '').split(',').map(num);
    // some ads carry "0,0" (no real location) — treat as unknown
    if (!(Math.abs(lat) > 0.01 || Math.abs(lon) > 0.01) || Math.abs(lat) > 90 || Math.abs(lon) > 180) { lat = null; lon = null; }
    const title = a.HEADING || ad.description || '';
    const teaser = a.BODY_DYN || '';
    const l = {
      id: String(ad.id || a.ADID),
      title,
      teaser,
      description: null,
      text: title + '\n' + teaser,
      price: num(a.PRICE),
      priceText: a.PRICE_FOR_DISPLAY || '',
      postcode: a.POSTCODE || '',
      location: a.LOCATION || '',
      state: a.STATE || '',
      district: a.DISTRICT || '',
      lat: Number.isFinite(lat) ? lat : null,
      lon: Number.isFinite(lon) ? lon : null,
      isPrivate: a.ISPRIVATE === '1',
      paylivery: a.p2penabled === 'true',
      published: num(a.PUBLISHED) || 0,
      categoryIds: String(a.categorytreeids || '').split(';').map(Number).filter(Boolean),
      url: a.SEO_URL ? 'https://www.willhaben.at/iad/' + a.SEO_URL.replace(/^\//, '') : '',
      image: a.MMO ? IMG_BASE + a.MMO : '',
      attrs: a,
    };
    return l;
  }

  // ── Search context ────────────────────────────────────────────────────────

  function contextFrom(sr, pageUrl) {
    const crumbs = (sr.breadcrumbs || []).filter(b => b.displayName);
    // Breadcrumbs: Startseite › Marktplatz › Computer / Software › … ; the
    // category ones end with "-<treeId>" in their URL.
    const cats = crumbs
      .map(b => ({ name: b.displayName, id: Number((String(b.seoUrl || '').match(/-(\d+)\/?(?:\?|$)/) || [])[1]) }))
      .filter(c => c.id);
    let keyword = '';
    try { keyword = new URL(pageUrl).searchParams.get('keyword') || ''; } catch {}
    return {
      categoryIds: cats.map(c => c.id),
      categoryNames: cats.map(c => c.name),
      keyword,
      rowsFound: sr.rowsFound || 0,
      verticalId: sr.verticalId,
      heading: sr.heading || '',
    };
  }

  // When the user searched a keyword in "Alle Kategorien", infer the category
  // from what most results are listed in (longest common path held by ≥ 50 %).
  function inferCategory(listings) {
    if (!listings.length) return [];
    const counts = new Map();
    for (const l of listings) {
      for (let i = 1; i <= l.categoryIds.length; i++) {
        const key = l.categoryIds.slice(0, i).join(';');
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    }
    let best = '';
    for (const [k, c] of counts) {
      if (c >= listings.length * 0.5 && k.split(';').length > best.split(';').filter(Boolean).length) best = k;
    }
    return best ? best.split(';').map(Number) : [];
  }

  // ── Fetching ──────────────────────────────────────────────────────────────

  function searchUrl(pageUrl, page) {
    const u = new URL(pageUrl);
    u.searchParams.set('rows', String(ROWS));
    u.searchParams.set('page', String(page));
    return u.toString();
  }

  async function fetchSearchPage(pageUrl, page, signal) {
    const res = await fetch(searchUrl(pageUrl, page), { credentials: 'include', signal });
    if (!res.ok) throw new Error('willhaben ' + res.status);
    const sr = parseNextData(await res.text()).searchResult;
    if (!sr) throw new Error('Keine Suchergebnisse');
    const listings = (sr.advertSummaryList?.advertSummary || []).map(normalize);
    return { ctx: contextFrom(sr, pageUrl), listings, rowsFound: sr.rowsFound || 0 };
  }

  async function fetchDescription(listing, signal) {
    if (listing.description != null) return listing.description;
    const res = await fetch(listing.url, { credentials: 'include', signal });
    if (!res.ok) throw new Error('willhaben ' + res.status);
    const ad = parseNextData(await res.text()).advertDetails;
    const desc = stripHtml(attrMap(ad).DESCRIPTION || '');
    listing.description = desc;
    listing.text = listing.title + '\n' + (desc || listing.teaser);
    return desc;
  }

  // Run async jobs with limited concurrency
  async function pool(items, limit, fn) {
    let i = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++;
        await fn(items[idx], idx);
      }
    });
    await Promise.all(workers);
  }

  // Great-circle distance in km
  function distanceKm(a, b) {
    if (a?.lat == null || b?.lat == null) return null;
    const R = 6371, rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  WHP.data = { ROWS, parseNextData, normalize, contextFrom, inferCategory, fetchSearchPage, fetchDescription, pool, distanceKm, stripHtml };

  if (typeof module !== 'undefined') module.exports = WHP.data;
})(typeof window !== 'undefined' ? window : globalThis);
