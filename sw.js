"use strict";

const CACHE_NAME = "pg-reveal-v1.0.0";
const APP_SHELL = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./manifest.json",
  "./series.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
];

async function precacheSeriesImages(cache) {
  try {
    const res = await fetch("series.json", { cache: "reload" });
    if (!res.ok) return;
    const data = await res.json();
    const files = (data.series || []).flatMap((s) => (s && Array.isArray(s.files) ? s.files : []));
    await Promise.allSettled(files.map((file) => cache.add(file).catch(() => {})));
  } catch (e) {
    // Best effort: runtime caching still covers anything missed here.
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await cache.addAll(APP_SHELL);
      await precacheSeriesImages(cache);
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;

  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = (await cache.match("./index.html")) || (await cache.match("./"));
        if (cached) {
          fetch(request)
            .then((response) => {
              if (response && response.ok) cache.put("./index.html", response.clone());
            })
            .catch(() => {});
          return cached;
        }
        try {
          const response = await fetch(request);
          if (response && response.ok) cache.put("./index.html", response.clone());
          return response;
        } catch (e) {
          return Response.error();
        }
      })()
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request)
        .then((response) => {
          if (response && response.status === 200 && response.type === "basic") {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request));
    })
  );
});
