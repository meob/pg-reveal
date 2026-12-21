# PG Reveal

A small mobile-friendly web game: scratch a cover layer to reveal images in sequence. Each completed image becomes a darker “cover” for the next one, creating a layered reveal experience. The bundled series are original PostgreSQL jokes, but the game logic is image-agnostic: fork the repository and drop in your own series. On load a random series is chosen from a generated manifest; completed series are remembered and not shown again. After a configurable number of discovered series (`SERIES_TO_REVEAL` in `app.js`), the app loops a crossfade slideshow over all images.

![Christmas example from the bundled PostgreSQL series](PGrepack_small.jpg)

> This is intentionally simple and was built as a learning/demo project.

## Features

- Canvas-based scratch (touch + mouse), tuned brush size and reveal threshold
- Multi-image series loaded from `series.json` (random selection among not-yet-revealed series, persisted in `localStorage`)
- Per-series start mode: prefixes in `DIRECT_START_PREFIXES` begin directly from `_01`, other series keep the gray scratch cover
- Configurable discovery length (`SERIES_TO_REVEAL`, default 6) before the all-series finale
- Cinematic transition between steps (zoom toward the last scratch point, darkening, veil fade)
- End-of-series recap slideshow; after `SERIES_TO_REVEAL` series are revealed, a looping crossfade over all series images with a `Restart` action that resets progress
- Responsive layout for mobile browsers
- Installable as a PWA (web app manifest + service worker, fully offline: app shell and all series images pre-cached)

## Project structure

```text
pg-reveal/
├── index.html        # App shell
├── style.css         # Layout, theme, overlay styles
├── app.js            # Game logic, transitions, series loading
├── series.json       # Generated manifest (do not hand-edit by default)
├── manifest.json     # PWA web app manifest
├── sw.js             # Service worker (pre-caches app shell + all series images)
├── icons/            # Generated PWA/app icons
├── series/           # Published series images (PREFIX_NN.ext)
└── scripts/
    └── build-series.mjs
```

## How it works

1. The app fetches `series.json` and picks a random series among those not yet revealed (progress is stored in `localStorage`).
2. Images are shown in order: `*_01`, `*_02`, ...
3. By default, step 1 uses a gray “scratch here” cover. Series whose id matches `DIRECT_START_PREFIXES` (the bundled PostgreSQL jokes) start directly from `_01` shown clearly; after that, the previous image (darkened) is used as the cover above the next image.
4. When the scratched area passes the reveal threshold, the transition plays and the next image appears.
5. After the last image of a series, a short recap slideshow plays and a `Next` button loads another unrevealed series.
6. Once `SERIES_TO_REVEAL` distinct series have been revealed, the app loops a crossfade slideshow over all images from all series. `Restart` resets the revealed-series progress and starts over.

## Naming convention

Published image files live in `series/` and follow:

```text
series/<prefix>_<NN>.<ext>
```

- `prefix`: series id (e.g. `PGtrunc`, `10kinds`, `demo`)
- `NN`: two-digit index starting at `01` (`01`, `02`, …)
- `ext`: one of `jpg`, `jpeg`, `png`, `webp`, `svg`

Files must be numbered **contiguously** with no gaps (the build script skips incomplete series).

## Build the series manifest

From the project root:

```bash
node scripts/build-series.mjs
```

This scans `series/` for `PREFIX_NN.*` files (excluding prefixes listed in the script, currently none), groups them, validates contiguous numbering, and writes `series.json` with `series/`-relative paths.

To add a new series:

1. Add files like `series/myseries_01.jpg`, `series/myseries_02.jpg`, ... 
2. Run the build script.
3. Serve the folder and refresh the app.

## Run locally

Because the app uses `fetch("series.json")`, serve files over HTTP (not `file://`).

**Option A — Python**

```bash
cd pg-reveal
python3 -m http.server 8000
```

Open: <http://localhost:8000>

**Option B — Node (example)**

```bash
npx serve .
```

## Test on mobile (same Wi‑Fi)

1. Start a local server on your computer (see above).
2. Find your computer’s LAN IP (e.g. `ipconfig getifaddr en0` on macOS).
3. On your phone open: `http://<YOUR_COMPUTER_IP>:8000`

Tip: scratch slowly on touch screens for a smoother feel on some devices.

## Install as an app (PWA)

The app is a Progressive Web App: it ships a `manifest.json` and a service worker (`sw.js`) that pre-caches the app shell and every series image on install, so the game runs fully offline after the first online visit.

Requirements:

- Serve over **HTTPS** (or `http://localhost`). Service workers and the install prompt are blocked on plain `http://<LAN-IP>`, so the same Wi‑Fi test URL cannot be installed.
- To install on a phone, deploy the folder to any HTTPS static host (GitHub Pages, Netlify, Cloudflare Pages, Vercel, …) or expose it through a tunnel such as `cloudflared` (e.g. `cloudflared tunnel --url http://localhost:8000`) or `ngrok`.

Install steps:

- **Android (Chrome)**: open the site, then menu → *Install app* (or *Add to Home screen*).
- **iOS (Safari)**: open the site, tap *Share* → *Add to Home Screen*.
- **Desktop (Chrome/Edge)**: click the install icon in the address bar.

Once installed it opens full-screen (`display: standalone`). The service worker pre-caches the app shell and every series image during install, so the app works fully offline. Note that iOS caches per-origin: if your Cloudflare Quick Tunnel URL changes (it is random and regenerates on each restart), the saved app points to a dead origin and must be re-installed from the new URL. Use a named/persistent tunnel or a static host (Cloudflare Pages, Netlify, …) for a stable origin.

To refresh cached assets after changing files, bump `CACHE_NAME` in `sw.js` (e.g. `pg-reveal-v1.0.1`).

## Tuning

Key tunables are defined near the top of `app.js` (with comments), for example:

- `SERIES_TO_REVEAL` — how many distinct series to discover before the looping all-series finale (clamped to the number of available series)
- `DIRECT_START_PREFIXES` — series id prefixes that skip the initial gray cover and start from `_01`
- `DIRECT_COVER_BRIGHTNESS` — brightness of `_01` when it becomes the first cover for those series
- `REVEAL_THRESHOLD` — fraction of scratched area required to advance (default in code is tuned for quick testing; adjust to taste)
- `BRUSH_RADIUS` — scratch brush size
- Transition timings and zoom (`CANVAS_FADE_MS`, `ZOOM_IN_MS`, `ZOOM_SCALE`, etc.)
- Cover appearance (`COVER_BRIGHTNESS`, `COVER_SATURATE`, gray cover colors/text)

Editing these values is the easiest way to change difficulty and “feel”.

## Assets and licensing

- The bundled images are original PostgreSQL jokes created for this project.
- If you add third-party images or fonts, ensure you have the rights to distribute them.


## Scripts

| Command | Description |
|--------|-------------|
| `node scripts/build-series.mjs` | Regenerate `series.json` from `series/` image files |

## Browser support

Best on modern mobile and desktop browsers with Canvas 2D support. Behavior may vary slightly across engines (especially around high-DPI rendering and `fetch` in strict contexts—always use a local server).

## 🧠 Development Notes

This project was developed through iterative collaboration with generative AI tools. AI assistance was used for implementation, refactoring, and debugging, while overall design decisions, customization, validation, and final integration were performed by the author.

## License

Licensed under the [Apache License, Version 2.0](LICENSE).
