(function () {
  "use strict";

  // Series manifest used to discover and select image sequences.
  const MANIFEST_URL = "series.json";
  const LAST_SERIES_KEY = "reveal:lastSeriesId";
  const REVEALED_SERIES_KEY = "reveal:revealedSeriesIds";
  const AVOID_LAST_SERIES = false;

  // Number of distinct series to discover before the all-series finale.
  const SERIES_TO_REVEAL = 6;

  // Series ids starting with one of these prefixes skip the gray cover and
  // start directly from _01, shown clearly; the surprise is between images.
  const DIRECT_START_PREFIXES = ["PG"];
  const DIRECT_COVER_BRIGHTNESS = 0.6;

  // Scratch interaction tuning.
  const BRUSH_RADIUS = 32;
  const REVEAL_THRESHOLD = 0.69;  // 0.20 for test only, serious game 0.80 or more
  const REVEAL_SAMPLE_STEP = 6;
  const SCRATCH_ALPHA_THRESHOLD = 10;

  // Cinematic transition timing in milliseconds.
  const CANVAS_FADE_MS = 200;
  const ZOOM_IN_MS = 900;
  const HOLD_MS = 400;
  const VEIL_IN_MS = 300;
  const ZOOM_OUT_MS = 800;
  const REDUCED_MOTION_MS_CAP = 120;
  const DONE_HOLD_MS = 1500;

  // Cinematic zoom and easing tuning.
  const BASE_ZOOM = 1;
  const ZOOM_SCALE = 2.0;
  const DEFAULT_ORIGIN_PCT = 50;
  const TRANSITION_EASING = "cubic-bezier(0.22, 0.61, 0.36, 1)";

  // Darkening levels used during the transition.
  const COVER_BRIGHTNESS = 0.45;
  const COVER_SATURATE = 0.95;
  const DONE_IMAGE_BRIGHTNESS = 0.9;
  const DONE_IMAGE_SATURATE = 1;
  const VIGNETTE_OPACITY = 0.95;
  const DARKEN_KEYFRAMES = [
    { brightness: 1, saturate: 1, offset: 0 },
    { brightness: 0.85, saturate: 0.95, offset: 0.35 },
    { brightness: 0.72, saturate: 0.88, offset: 0.7 },
    { brightness: COVER_BRIGHTNESS, saturate: COVER_SATURATE, offset: 1 },
  ];

  // Gray cover appearance.
  const COVER_GRAY = "#2a2a30";
  const COVER_LINE_COLOR = "rgba(255,255,255,0.04)";
  const COVER_LINE_WIDTH = 1;
  const COVER_LINE_MIN_STEP = 8;
  const COVER_LINE_STEP_DIVISOR = 40;
  const COVER_LABEL_COLOR = "rgba(255,255,255,0.35)";
  const COVER_LABEL_SIZE_RATIO = 0.045;
  const COVER_LABEL_TEXT = "SCRATCH HERE";

  // Canvas sizing and UI timing.
  const MAX_DEVICE_PIXEL_RATIO = 2;
  const RESIZE_DEBOUNCE_MS = 120;

  // End-of-series slideshow.
  const SLIDESHOW_HOLD_MS = 1800;
  const SLIDESHOW_FADE_MS = 1500;
  const SLIDESHOW_EASING = "ease-in-out";

  const reduceMotion =
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const imgEl = document.getElementById("revealImg");
  const canvas = document.getElementById("scratchCanvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const vignetteEl = document.getElementById("vignette");
  const veilEl = document.getElementById("transitionVeil");
  const counterEl = document.getElementById("counter");
  const hintEl = document.getElementById("hint");
  const doneOverlay = document.getElementById("doneOverlay");
  const doneText = document.getElementById("doneText");
  const btnRestart = document.getElementById("btnRestart");
  const frameEl = document.getElementById("frame");
  const slideshowEl = document.getElementById("slideshow");
  const slideshowImgA = document.getElementById("slideshowImgA");
  const slideshowImgB = document.getElementById("slideshowImgB");

  let seriesList = [];
  let activeSeries = null;
  let images = [];
  let index = 0;
  let isDrawing = false;
  let revealedForCurrent = false;
  let currentZoom = BASE_ZOOM;
  let lastPointerPct = { x: DEFAULT_ORIGIN_PCT, y: DEFAULT_ORIGIN_PCT };
  const coverImageCache = new Map();
  let slideshowRunId = 0;
  let startFromFirstImage = false;

  function pickRandomSeries(list, lastId, revealedIds) {
    if (!list || list.length === 0) return null;
    const revealed = revealedIds || new Set();
    const remaining = list.filter((s) => !revealed.has(s.id));
    if (remaining.length === 0) return null;
    if (remaining.length === 1) return remaining[0];
    const avoid = AVOID_LAST_SERIES && lastId ? lastId : null;
    const candidates = avoid ? remaining.filter((s) => s.id !== avoid) : remaining;
    const pool = candidates.length > 0 ? candidates : remaining;
    const r = Math.floor(Math.random() * pool.length);
    return pool[r];
  }

  function usesDirectStart(series) {
    return !!series && DIRECT_START_PREFIXES.some((p) => series.id.startsWith(p));
  }

  function allSeriesImages(list) {
    return list.flatMap((s) => s.files);
  }

  function hasReachedFinale(list) {
    if (!list || list.length === 0) return false;
    const target = Math.min(SERIES_TO_REVEAL, list.length);
    const revealed = loadRevealedSeriesIds();
    return list.filter((s) => revealed.has(s.id)).length >= target;
  }

  function loadLastSeriesId() {
    try {
      return localStorage.getItem(LAST_SERIES_KEY);
    } catch (e) {
      return null;
    }
  }

  function saveLastSeriesId(id) {
    try {
      if (id) localStorage.setItem(LAST_SERIES_KEY, id);
    } catch (e) {
      // ignore
    }
  }

  function loadRevealedSeriesIds() {
    try {
      const raw = localStorage.getItem(REVEALED_SERIES_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(arr) ? arr : []);
    } catch (e) {
      return new Set();
    }
  }

  function saveRevealedSeriesIds(set) {
    try {
      localStorage.setItem(REVEALED_SERIES_KEY, JSON.stringify(Array.from(set)));
    } catch (e) {
      // ignore
    }
  }

  function markSeriesRevealed(id) {
    if (!id) return;
    const set = loadRevealedSeriesIds();
    set.add(id);
    saveRevealedSeriesIds(set);
  }

  function clearProgress() {
    try {
      localStorage.removeItem(REVEALED_SERIES_KEY);
      localStorage.removeItem(LAST_SERIES_KEY);
    } catch (e) {
      // ignore
    }
  }

  function clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
  }

  function dur(ms) {
    return Math.max(1, reduceMotion ? Math.min(ms, REDUCED_MOTION_MS_CAP) : ms);
  }

  function wait(ms) {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  function supportsCanvasFilter() {
    if (!("filter" in ctx)) return false;
    try {
      const probe = document.createElement("canvas");
      probe.width = 1;
      probe.height = 1;
      const pctx = probe.getContext("2d");
      pctx.filter = "brightness(0.1)";
      pctx.fillStyle = "#fff";
      pctx.fillRect(0, 0, 1, 1);
      return pctx.getImageData(0, 0, 1, 1).data[0] < 250;
    } catch (e) {
      return false;
    }
  }

  const CANVAS_FILTER_SUPPORTED = supportsCanvasFilter();

  function loadImageElement(src) {
    if (coverImageCache.has(src)) {
      const cached = coverImageCache.get(src);
      if (cached.complete && cached.naturalWidth > 0) return Promise.resolve(cached);
    }
    return new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => {
        coverImageCache.set(src, im);
        resolve(im);
      };
      im.onerror = reject;
      im.src = src;
    });
  }

  async function loadManifest() {
    const res = await fetch(MANIFEST_URL, { cache: "no-store" });
    if (!res.ok) throw new Error(`Failed to load ${MANIFEST_URL}`);
    const data = await res.json();
    if (!data || !Array.isArray(data.series)) return [];
    return data.series.filter(
      (s) => s && typeof s.id === "string" && Array.isArray(s.files) && s.files.length > 0
    );
  }

  function resizeCanvasToFrame() {
    const rect = frameEl.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DEVICE_PIXEL_RATIO);
    const w = Math.max(1, Math.floor(rect.width * dpr));
    const h = Math.max(1, Math.floor(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return { w, h, dpr };
  }

  function drawImageCover(img) {
    const cw = canvas.width;
    const ch = canvas.height;
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    if (!iw || !ih) return;
    const scale = Math.max(cw / iw, ch / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    const dx = (cw - dw) / 2;
    const dy = (ch - dh) / 2;
    ctx.drawImage(img, dx, dy, dw, dh);
  }

  function paintGrayCover() {
    resizeCanvasToFrame();
    canvas.style.filter = "none";
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = COVER_GRAY;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = COVER_LINE_COLOR;
    ctx.lineWidth = COVER_LINE_WIDTH;
    const step = Math.max(COVER_LINE_MIN_STEP, Math.floor(canvas.width / COVER_LINE_STEP_DIVISOR));
    for (let x = 0; x < canvas.width; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvas.height);
      ctx.stroke();
    }

    ctx.fillStyle = COVER_LABEL_COLOR;
    ctx.font = `${Math.floor(Math.min(canvas.width, canvas.height) * COVER_LABEL_SIZE_RATIO)}px DM Sans, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(COVER_LABEL_TEXT, canvas.width / 2, canvas.height / 2);
  }

  async function paintCoverLayer() {
    resizeCanvasToFrame();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = "source-over";

    if (index === 0) {
      paintGrayCover();
      return;
    }

    const coverSrc = images[index - 1];
    if (!coverSrc) {
      paintGrayCover();
      return;
    }

    const isFirstDirectCover = startFromFirstImage && index === 1;
    const brightness = isFirstDirectCover ? DIRECT_COVER_BRIGHTNESS : COVER_BRIGHTNESS;
    const coverFilter = `brightness(${brightness}) saturate(${COVER_SATURATE})`;

    try {
      const coverImg = await loadImageElement(coverSrc);
      if (CANVAS_FILTER_SUPPORTED) {
        ctx.filter = coverFilter;
        drawImageCover(coverImg);
        ctx.filter = "none";
        canvas.style.filter = "none";
      } else {
        ctx.filter = "none";
        drawImageCover(coverImg);
        canvas.style.filter = coverFilter;
      }
    } catch (e) {
      paintGrayCover();
    }
  }

  function getPointerPos(e) {
    const rect = canvas.getBoundingClientRect();
    const dpr = canvas.width / rect.width;
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: (clientX - rect.left) * dpr,
      y: (clientY - rect.top) * dpr,
      dpr,
    };
  }

  function rememberPointer(p) {
    if (!canvas.width || !canvas.height) return;
    lastPointerPct.x = clamp((p.x / canvas.width) * 100, 0, 100);
    lastPointerPct.y = clamp((p.y / canvas.height) * 100, 0, 100);
  }

  function scratchAt(x, y, dpr) {
    const r = BRUSH_RADIUS * dpr;
    ctx.globalCompositeOperation = "destination-out";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  function computeRevealedRatio() {
    const w = canvas.width;
    const h = canvas.height;
    if (!Number.isFinite(w) || !Number.isFinite(h) || w < 2 || h < 2) return 0;
    const sampleStep = REVEAL_SAMPLE_STEP;
    let imageData;
    try {
      imageData = ctx.getImageData(0, 0, Math.floor(w), Math.floor(h));
    } catch (e) {
      return 0;
    }
    const data = imageData.data;

    let transparent = 0;
    let total = 0;
    const maxX = Math.floor(w);
    const maxY = Math.floor(h);

    for (let y = 0; y < maxY; y += sampleStep) {
      for (let x = 0; x < maxX; x += sampleStep) {
        const idx = (y * maxX + x) * 4 + 3;
        if (idx >= data.length) continue;
        total++;
        if (data[idx] < SCRATCH_ALPHA_THRESHOLD) transparent++;
      }
    }

    if (total === 0) return 0;
    return transparent / total;
  }

  function updateCounter(pct) {
    if (images.length === 0) {
      counterEl.textContent = "";
      return;
    }
    const p = typeof pct === "number" ? Math.floor(pct * 100) : 0;
    counterEl.textContent = `${index + 1}/${images.length} ${p}%`;
  }

  async function animateOpacity(el, from, to, duration, easing) {
    const animation = el.animate([{ opacity: from }, { opacity: to }], {
      duration: dur(duration),
      easing: easing || "ease",
      fill: "forwards",
    });
    await animation.finished;
    el.style.opacity = String(to);
    animation.cancel();
  }

  async function animateTransform(el, fromScale, toScale, duration, easing) {
    const animation = el.animate(
      [{ transform: `scale(${fromScale})` }, { transform: `scale(${toScale})` }],
      {
        duration: dur(duration),
        easing: easing || "ease",
        fill: "forwards",
      }
    );
    await animation.finished;
    el.style.transform = `scale(${toScale})`;
    animation.cancel();
  }

  function animateZoom(fromScale, toScale, duration, easing) {
    currentZoom = toScale;
    return Promise.all([
      animateTransform(imgEl, fromScale, toScale, duration, easing),
      animateTransform(canvas, fromScale, toScale, duration, easing),
    ]);
  }

  async function animateDarkening(duration) {
    const keyframes = DARKEN_KEYFRAMES.map((step) => ({
      filter: `brightness(${step.brightness}) saturate(${step.saturate})`,
      offset: step.offset,
    }));
    const animation = imgEl.animate(keyframes, {
      duration: dur(duration),
      easing: "linear",
      fill: "forwards",
    });
    await animation.finished;
    imgEl.style.filter = `brightness(${COVER_BRIGHTNESS}) saturate(${COVER_SATURATE})`;
    animation.cancel();
  }

  function resetVisualState() {
    currentZoom = BASE_ZOOM;
    imgEl.style.transform = `scale(${BASE_ZOOM})`;
    canvas.style.transform = `scale(${BASE_ZOOM})`;
    imgEl.style.filter = "none";
    canvas.style.filter = "none";
    vignetteEl.style.opacity = "0";
    veilEl.style.opacity = "0";
    canvas.style.opacity = "1";
    canvas.style.transition = "";
    frameEl.style.setProperty("--origin-x", `${DEFAULT_ORIGIN_PCT}%`);
    frameEl.style.setProperty("--origin-y", `${DEFAULT_ORIGIN_PCT}%`);
  }

  function stopSlideshow() {
    slideshowRunId += 1;
    slideshowEl.style.transition = "none";
    slideshowEl.classList.remove("active");
    slideshowEl.style.opacity = "";
    slideshowImgA.style.opacity = "0";
    slideshowImgB.style.opacity = "0";
    slideshowImgA.removeAttribute("src");
    slideshowImgB.removeAttribute("src");
  }

  async function playSeriesSlideshow(options) {
    const opts = options || {};
    const slides = Array.isArray(opts.slides) && opts.slides.length > 0 ? opts.slides : images;
    const loopForever = !!opts.loopForever;
    const onLoop = typeof opts.onLoop === "function" ? opts.onLoop : null;

    if (slides.length === 0) {
      showDone();
      return;
    }
    const runId = ++slideshowRunId;
    slideshowImgA.style.transition = `opacity ${SLIDESHOW_FADE_MS}ms ${SLIDESHOW_EASING}`;
    slideshowImgB.style.transition = `opacity ${SLIDESHOW_FADE_MS}ms ${SLIDESHOW_EASING}`;
    slideshowImgA.style.opacity = "0";
    slideshowImgB.style.opacity = "0";
    slideshowEl.style.transition = "none";
    slideshowEl.style.opacity = "0";
    slideshowEl.classList.add("active");

    let front = slideshowImgA;
    let back = slideshowImgB;
    let i = 0;
    front.src = slides[i];
    await loadImageElement(slides[i]).catch(() => {});
    if (runId !== slideshowRunId) return;
    void front.offsetHeight;
    front.style.opacity = "1";
    // fade the slideshow layer in over the final revealed image
    slideshowEl.style.transition = `opacity ${SLIDESHOW_FADE_MS}ms ${SLIDESHOW_EASING}`;
    void slideshowEl.offsetHeight;
    slideshowEl.style.opacity = "1";
    hintEl.textContent = opts.hintText || "Series recap";

    while (runId === slideshowRunId) {
      await wait(dur(SLIDESHOW_HOLD_MS));
      if (runId !== slideshowRunId) return;
      i = (i + 1) % slides.length;
      const nextSrc = slides[i];
      await loadImageElement(nextSrc).catch(() => {});
      if (runId !== slideshowRunId) return;
      back.src = nextSrc;
      back.style.opacity = "0";
      // force reflow so the transition applies
      void back.offsetHeight;
      back.style.opacity = "1";
      front.style.opacity = "0";
      const tmp = front;
      front = back;
      back = tmp;
      await wait(dur(SLIDESHOW_FADE_MS));
      if (runId !== slideshowRunId) return;
      if (i === slides.length - 1) {
        if (loopForever) {
          if (onLoop) onLoop();
          continue;
        }
        await wait(dur(SLIDESHOW_HOLD_MS));
        if (runId !== slideshowRunId) return;
        showDone();
        return;
      }
    }
  }

  function showDone(options) {
    const opts = options || {};
    doneText.textContent =
      opts.text ||
      (images.length > 0
        ? `You revealed all ${images.length} images.`
        : "No images found.");
    btnRestart.textContent = opts.finale ? "Restart" : "Next";
    doneOverlay.classList.toggle("finale", !!opts.finale);
    doneOverlay.hidden = false;
  }

  function hideDone() {
    doneOverlay.hidden = true;
    doneOverlay.classList.remove("finale");
  }

  async function loadCurrentImage() {
    stopSlideshow();
    imgEl.style.filter = "none";
    canvas.style.transition = "";
    canvas.style.opacity = "1";
    hideDone();

    if (images.length === 0) {
      imgEl.removeAttribute("src");
      await paintCoverLayer();
      hintEl.textContent = "No images found (add demo_01.jpg)";
      updateCounter(0);
      return;
    }

    hintEl.textContent = "Drag to scratch";
    updateCounter(0);

    const src = images[index];
    imgEl.src = src;

    await new Promise((resolve) => {
      if (imgEl.complete && imgEl.naturalWidth > 0) {
        resolve();
        return;
      }
      imgEl.onload = () => resolve();
      imgEl.onerror = () => resolve();
    });

    await paintCoverLayer();
    updateCounter(0);
  }

  async function goNext() {
    if (revealedForCurrent) return;
    revealedForCurrent = true;
    isDrawing = false;

    const isLast = index >= images.length - 1;
    const easing = TRANSITION_EASING;

    frameEl.style.setProperty("--origin-x", `${clamp(lastPointerPct.x, 0, 100)}%`);
    frameEl.style.setProperty("--origin-y", `${clamp(lastPointerPct.y, 0, 100)}%`);

    const fadeMs = dur(CANVAS_FADE_MS);
    canvas.style.transition = `opacity ${fadeMs}ms ease`;
    canvas.style.opacity = "0";
    await wait(fadeMs);

    await Promise.all([
      animateZoom(currentZoom, ZOOM_SCALE, ZOOM_IN_MS, easing),
      animateDarkening(ZOOM_IN_MS),
      animateOpacity(vignetteEl, 0, VIGNETTE_OPACITY, ZOOM_IN_MS, "ease"),
    ]);

    await wait(dur(HOLD_MS));

    await animateOpacity(veilEl, 0, 1, VEIL_IN_MS, "ease");

    if (isLast) {
      imgEl.style.filter = `brightness(${DONE_IMAGE_BRIGHTNESS}) saturate(${DONE_IMAGE_SATURATE})`;
      canvas.style.transition = "none";
      canvas.style.opacity = "0";
    } else {
      index += 1;
      await loadCurrentImage();
    }

    await Promise.all([
      animateZoom(currentZoom, BASE_ZOOM, ZOOM_OUT_MS, easing),
      animateOpacity(veilEl, 1, 0, ZOOM_OUT_MS, "ease"),
      animateOpacity(vignetteEl, VIGNETTE_OPACITY, 0, ZOOM_OUT_MS, "ease"),
    ]);

    canvas.style.transition = "";

    if (isLast) {
      revealedForCurrent = true;
      updateCounter(images.length > 0 ? 1 : 0);
      if (activeSeries) markSeriesRevealed(activeSeries.id);
      await wait(dur(DONE_HOLD_MS));
      const finaleReady = hasReachedFinale(seriesList);
      if (finaleReady) {
        counterEl.textContent = "";
        let finaleShown = false;
        playSeriesSlideshow({
          slides: allSeriesImages(seriesList),
          loopForever: true,
          hintText: "All series revealed",
          onLoop: () => {
            if (finaleShown) return;
            finaleShown = true;
            showDone({ text: "You revealed all series.", finale: true });
          },
        });
      } else {
        playSeriesSlideshow();
      }
      return;
    }

    revealedForCurrent = false;
  }

  function maybeAdvance() {
    if (images.length === 0 || revealedForCurrent) return;
    const ratio = computeRevealedRatio();
    updateCounter(ratio);
    if (ratio >= REVEAL_THRESHOLD) {
      goNext();
    }
  }

  function onPointerDown(e) {
    if (images.length === 0 || revealedForCurrent) return;
    e.preventDefault();
    isDrawing = true;
    const p = getPointerPos(e);
    rememberPointer(p);
    scratchAt(p.x, p.y, p.dpr);
    maybeAdvance();
  }

  function onPointerMove(e) {
    if (!isDrawing || revealedForCurrent) return;
    e.preventDefault();
    const p = getPointerPos(e);
    rememberPointer(p);
    scratchAt(p.x, p.y, p.dpr);
    maybeAdvance();
  }

  function onPointerUp() {
    isDrawing = false;
  }

  // Resize handling
  let resizeTimer = null;
  window.addEventListener("resize", () => {
    if (images.length === 0 || revealedForCurrent) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(async () => {
      await paintCoverLayer();
      updateCounter(0);
    }, RESIZE_DEBOUNCE_MS);
  });

  // Input events
  canvas.addEventListener("mousedown", onPointerDown);
  window.addEventListener("mousemove", onPointerMove);
  window.addEventListener("mouseup", onPointerUp);

  canvas.addEventListener(
    "touchstart",
    (e) => {
      onPointerDown(e);
    },
    { passive: false }
  );
  canvas.addEventListener(
    "touchmove",
    (e) => {
      onPointerMove(e);
    },
    { passive: false }
  );
  window.addEventListener("touchend", onPointerUp);
  window.addEventListener("touchcancel", onPointerUp);

  function startFinaleSlideshow() {
    stopSlideshow();
    activeSeries = null;
    startFromFirstImage = false;
    images = allSeriesImages(seriesList);
    index = 0;
    resetVisualState();
    revealedForCurrent = true;
    hideDone();
    imgEl.removeAttribute("src");
    imgEl.style.filter = "none";
    canvas.style.transition = "none";
    canvas.style.opacity = "0";
    counterEl.textContent = "";
    let finaleShown = false;
    playSeriesSlideshow({
      slides: images,
      loopForever: true,
      hintText: "All series revealed",
      onLoop: () => {
        if (finaleShown) return;
        finaleShown = true;
        showDone({ text: "You revealed all series.", finale: true });
      },
    });
  }

  function startRandomSeries() {
    stopSlideshow();
    hideDone();
    if (hasReachedFinale(seriesList)) {
      startFinaleSlideshow();
      return Promise.resolve();
    }
    const revealed = loadRevealedSeriesIds();
    activeSeries = pickRandomSeries(seriesList, loadLastSeriesId(), revealed);
    startFromFirstImage = usesDirectStart(activeSeries);
    if (activeSeries) {
      images = activeSeries.files.slice();
      saveLastSeriesId(activeSeries.id);
      index = startFromFirstImage && images.length > 1 ? 1 : 0;
      resetVisualState();
      revealedForCurrent = false;
      return loadCurrentImage();
    }
    if (seriesList.length > 0) {
      startFinaleSlideshow();
      return Promise.resolve();
    }
    images = [];
    startFromFirstImage = false;
    index = 0;
    resetVisualState();
    revealedForCurrent = false;
    return loadCurrentImage();
  }

  btnRestart.addEventListener("click", () => {
    const wasFinale = doneOverlay.classList.contains("finale");
    if (wasFinale) {
      clearProgress();
    }
    startRandomSeries();
  });

  // Init
  (async function init() {
    hintEl.textContent = "Loading...";
    resetVisualState();
    revealedForCurrent = false;
    try {
      seriesList = await loadManifest();
    } catch (e) {
      seriesList = [];
    }
    await startRandomSeries();
  })();

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js").catch(() => {
        // The app still works without a service worker.
      });
    });
  }
})();
