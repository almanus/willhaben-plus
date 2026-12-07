# Willhaben Plus — Smart Filter interfaces (shared contract)

All content scripts share the isolated-world global `window.WHP`.
Files must also load in Node for tests: end with
`if (typeof module !== 'undefined') module.exports = WHP.facets;`

## Listing (produced by smart/data.js from willhaben's __NEXT_DATA__)
{
  id: "1537558863",
  title: "AMD RADEON RX 6650 XT Speedster",       // HEADING
  teaser: "Verkaufe meine RX 6650XT ...",          // BODY_DYN (cut at ~250 chars)
  description: null | "full text",                 // only after a detail fetch
  text: title + "\n" + (description || teaser),    // what extractors should read
  price: 250 | null,                               // PRICE (number) — null = "zu verschenken"/VB/none
  postcode: "3021", location: "Pressbaum", state: "Niederösterreich", district: "...",
  lat: 48.18, lon: 16.08,                          // COORDINATES
  isPrivate: true, paylivery: true,
  published: 1795869587853,                        // ms
  categoryIds: [5824, 5878, 5882],                 // categorytreeids (root → leaf)
  url: "https://www.willhaben.at/iad/kaufen-und-verkaufen/d/...", image: "https://cache.willhaben.at/mmo/....jpg",
  attrs: { RAW_NAME: "value", ... }                // every raw attribute (first value)
}

## SearchContext
{ categoryIds: number[] (root → leaf, from breadcrumbs / most common categorytreeids),
  categoryNames: string[] (breadcrumb names root → leaf, e.g. ["Computer / Software","PC-Komponenten","Grafikkarten"]),
  keyword: string, rowsFound: number }

## smart/facets.js  →  WHP.facets
WHP.facets = {
  profiles: Profile[],
  detectProfile(ctx: SearchContext, sampleListings?: Listing[]) -> Profile   // never null: falls back to generic profile
  facetsFor(profile) -> Facet[]          // profile facets followed by COMMON facets
  extract(profile, listing) -> { [facetId]: value }   // runs every facet of facetsFor(profile)
}

Profile = {
  id: "gpu", label: "Grafikkarten",
  match: { categoryIds?: number[], categoryNames?: RegExp[], keywords?: RegExp[] },
  facets: Facet[]
}

Facet = {
  id: "gpu_model", label: "Modell",
  type: "enum" | "range" | "bool",
  multi?: boolean,               // enum: extract returns string[] (listing may name several)
  unit?: "GB",                   // range/enum display unit
  sort?: "count" | "natural",    // enum ordering in UI (natural = numeric/semantic asc)
  group?: (value) => string,     // enum: optional group label, e.g. "NVIDIA RTX 30"
  primary?: boolean,             // show prominently (first row) in the panel
  extract: (listing) => string | string[] | number | boolean | null
}

Values:
- enum  → canonical display strings ("RTX 3060 Ti", "8 GB"). Same thing written differently
          ("3060ti", "3060-TI", "RTX3060 Ti") MUST normalize to the same value.
- range → number in `unit` (e.g. screen 15.6, battery 87, frame 54)
- bool  → true / false / null (null = not mentioned)
- null  → unknown / not mentioned. The panel lets users include or exclude unknowns.

Selection semantics (implemented by the panel, not facets.js):
OR within one enum facet, AND across facets; counts are faceted (computed with all
*other* facets' selections applied).

## Settings / storage (popup ⇄ content ⇄ background)
chrome.storage.sync  whp_ui      { enabled, maxWidth, cardSize, hdImages, bigGallery, hideAds }   (exists)
chrome.storage.sync  whp_drive   { enabled, mode: 'auto'|'manual', manual }                       (exists)
chrome.storage.local whp_pos     { lat, lon, ts, label }                                           (exists)
chrome.storage.sync  whp_smart   { enabled: true, maxPages: 5, autoScan: true }   // pages × 200 listings scanned
chrome.storage.local whp_ai_key  "sk-ant-..."                                      // never sync
chrome.storage.sync  whp_ai      { deep: false }   // deep = load full descriptions before AI filtering

## Runtime messages handled by background.js
{action:'whpAiTest'}                         -> { ok: true } | { ok: false, error }
{action:'whpAiFilter', query, listings:[{id,title,price,location,text}]} -> { ok, results:[{id, match, reason}] }
(existing: driveTime, whpLocate, whpGeocode, fetchImage, discord, paste, openPopup)
