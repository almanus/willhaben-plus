# Willhaben Plus

A Chrome extension (Manifest V3) with extra tools for [willhaben.at](https://www.willhaben.at).
The UI is in German.

## Features

- **Erfassen (listing grabber):** capture a listing (title, price, place, seller, description,
  link, images), copy it as a summary, copy single images, and share or export it to a Discord
  webhook or a paste service (dpaste.com, paste.gg).
- **Smart filters:** a panel on search result pages whose filters adapt to the category, for
  example model and storage for graphics cards. It can scan further result pages in the
  background (1, 3, 5 or 10 pages).
- **AI filter (optional):** free-text filters such as "only with invoice, undamaged", answered by
  Claude Haiku. Needs your own Anthropic API key (about 1-2 cents per 1000 listings). The key is
  stored only on your device and is not synced.
- **New layout:** full-width page, bigger images, a grid like Vinted's, adjustable maximum width
  and card size, HD images, taller gallery, and hidden ad slots.
- **Driving time:** car travel time to each listing, from your current location or a fixed
  start point. Calculated with OpenStreetMap routing (no live traffic). A click opens the route
  in Google Maps.
- **Search any image on willhaben:** right-click an image on *any* website (e.g. a QC gallery) → *Bild auf willhaben suchen*. The extension opens willhaben and puts the image into willhaben's own *Bildersuche* for you. The first time, Chrome asks to let the extension read images on all sites (needed to download the picture); if you decline, it falls back to Google Lens limited to willhaben.
- **Reverse image search:** right-click any photo and pick *Bild-Rückwärtssuche* → Google Lens,
  Bing, Yandex, TinEye, or all at once. Works even where the photo sits under an overlay or link.
- **Update check:** a banner when a newer GitHub release is out; after you unzip it the extension reloads itself.

## Install

### From a release (recommended)

1. Download `willhaben-plus-vX.Y.Z.zip` from the [Releases](../../releases) page and unzip it.
2. Open `chrome://extensions` in Chrome (or any Chromium browser).
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and pick the unzipped folder.
5. Open willhaben.at and click the extension icon for settings.

### From source

Clone this repo and load the folder with **Load unpacked**. There is no build step.

## Updates

The extension checks this repo's latest GitHub release on browser start, every 6 hours and when
you open the popup. When there is a new version, the popup shows a banner (and you get a
notification once): download the zip, unzip it and copy the files over the extension folder.
The extension notices the new files and reloads itself, so there's no need to visit
`chrome://extensions`. (Chrome only installs updates fully automatically for Chrome Web Store
extensions; extensions loaded with *Load unpacked* can't replace their own files.)

## Privacy

- Settings and your API key live in `chrome.storage` on your device. There is no server and no
  account.
- External services are only contacted for the feature that needs them:
  `nominatim.openstreetmap.org` and `router.project-osrm.org` (driving time),
  `api.anthropic.com` (AI filter), your Discord webhook, and `dpaste.com` / `api.paste.gg`
  (paste export).
- The location permission is only used for the driving-time start point.

## Tests

The smart-filter logic also loads in Node. From the repo root:

```bash
node --test tests/
```

`smart/INTERFACE.md` and `smart/CATEGORIES.md` document the filter data format and category
rules.

## Files

| File | Purpose |
| --- | --- |
| `manifest.json` | Extension manifest |
| `popup.html`, `popup.js`, `popup.css` | Settings and grabber UI |
| `content.js`, `drive.js`, `ui.js` | Page scripts (grabber, driving time, layout) |
| `background.js`, `offscreen.*` | Service worker and helper page |
| `reverse-image.js`, `plus-bg.js` | Reverse image search; update check and auto-update |
| `update-banner.js` | Update banner and version footer in the popup |
| `smart/` | Smart-filter panel, facet logic, category data |
| `lib/anthropic-sdk.mjs` | Anthropic SDK (bundled) |
| `willhaben-filter.user.js` | Older standalone userscript version |

## Disclaimer

Unofficial project, not affiliated with or endorsed by willhaben. Respect the site's terms of
use. Use at your own risk.

## License

[MIT](LICENSE)
