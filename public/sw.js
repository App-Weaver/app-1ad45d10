// Service worker that lets Solitaire load and play without a connection.
// Pages are fetched network-first and kept for offline loads; build assets
// (content-hashed under /_next/static) are cache-first. Server Actions (POST)
// and auth routes always go to the network.
const VERSION = "v1";
const STATIC_CACHE = `solitaire-static-${VERSION}`;
const PAGES_CACHE = `solitaire-pages-${VERSION}`;
const META_CACHE = `solitaire-meta-${VERSION}`;
const PRECACHE_PAGES = ["/", "/play"];
const PRECACHE_ASSETS = ["/manifest.webmanifest", "/icon.svg", "/favicon.ico", "/icons/icon-192.png", "/icons/icon-512.png"];
const NETWORK_TIMEOUT_MS = 4000;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const pages = await caches.open(PAGES_CACHE);
      const assets = await caches.open(STATIC_CACHE);
      await Promise.all([
        ...PRECACHE_PAGES.map((url) => cachePage(pages, url)),
        ...PRECACHE_ASSETS.map((url) => assets.add(url).catch(() => undefined)),
      ]);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([STATIC_CACHE, PAGES_CACHE, META_CACHE]);
      for (const key of await caches.keys()) {
        if (key.startsWith("solitaire-") && !keep.has(key)) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

async function cachePage(cache, url) {
  try {
    const response = await fetch(url, { credentials: "same-origin", cache: "no-store" });
    if (isCacheablePage(response)) await cache.put(url, response);
  } catch {
    /* offline during install; the page is cached on the next visit */
  }
}

const isCacheablePage = (r) =>
  r.ok && r.type === "basic" && !r.redirected && (r.headers.get("content-type") || "").includes("text/html");

function pageKey(url) {
  return new URL(url).pathname;
}

function isBypassed(url, request) {
  if (request.method !== "GET" || url.origin !== self.location.origin) return true;
  if (url.pathname.startsWith("/api/") || url.pathname === "/sw.js") return true;
  // RSC payloads for client navigations stay on the network. When they fail
  // offline, Next.js falls back to a full page load, which is served below.
  if (request.headers.get("RSC") || url.searchParams.has("_rsc")) return true;
  return false;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (isBypassed(url, request)) return;
  if (request.mode === "navigate") {
    event.respondWith(page(event, request));
  } else if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(request));
  } else {
    event.respondWith(staleWhileRevalidate(event, request));
  }
});

async function page(event, request) {
  const cache = await caches.open(PAGES_CACHE);
  const key = pageKey(request.url);
  const network = fetch(request).then(async (response) => {
    if (isCacheablePage(response)) await cache.put(key, response.clone());
    return response;
  });
  event.waitUntil(network.catch(() => undefined));
  try {
    return await withTimeout(network, NETWORK_TIMEOUT_MS);
  } catch {
    const cached = (await cache.match(key)) || (await cache.match("/play"));
    if (cached) return cached;
    try {
      return await network;
    } catch {
      return offlinePage();
    }
  }
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const id = setTimeout(() => reject(new Error("timeout")), ms);
    promise.then(
      (v) => {
        clearTimeout(id);
        resolve(v);
      },
      (e) => {
        clearTimeout(id);
        reject(e);
      },
    );
  });
}

async function cacheFirst(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

async function staleWhileRevalidate(event, request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  const network = fetch(request).then(async (response) => {
    if (response.ok && response.type === "basic") await cache.put(request, response.clone());
    return response;
  });
  if (cached) {
    event.waitUntil(network.catch(() => undefined));
    return cached;
  }
  return network;
}

function offlinePage() {
  return new Response(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline · Solitaire</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0b3f29;color:#fff;font-family:system-ui,sans-serif;text-align:center"><div><p style="font-size:3rem;margin:0">♠</p><h1>You're offline</h1><p>Open Solitaire once while connected and it will work offline after that.</p><button onclick="location.reload()" style="font:inherit;padding:.6rem 1.2rem;border:0;border-radius:.5rem;background:#fbbf24;font-weight:700">Try again</button></div></body>`,
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type === "cache-assets" && Array.isArray(data.urls)) {
    event.waitUntil(cacheAssets(data.urls));
  } else if (data.type === "owner" && typeof data.owner === "string") {
    event.waitUntil(setOwner(data.owner, data.page));
  }
});

/** Caches assets the page loaded before this worker controlled it. */
async function cacheAssets(urls) {
  const cache = await caches.open(STATIC_CACHE);
  await Promise.all(
    urls.map(async (raw) => {
      try {
        const url = new URL(raw, self.location.origin);
        if (url.origin !== self.location.origin || url.pathname.startsWith("/api/") || url.searchParams.has("_rsc")) return;
        if (await cache.match(url.href)) return;
        const response = await fetch(url.href, { credentials: "same-origin" });
        if (response.ok && response.type === "basic") await cache.put(url.href, response);
      } catch {
        /* skip */
      }
    }),
  );
}

/**
 * Pages are rendered per account. When the signed-in account (or guest) changes,
 * drop pages cached for the previous one, keeping the page that just loaded.
 */
async function setOwner(owner, current) {
  const meta = await caches.open(META_CACHE);
  const previous = await meta.match("/__owner");
  const was = previous ? await previous.text() : null;
  if (was === owner) return;
  await meta.put("/__owner", new Response(owner));
  if (was === null) return;
  const pages = await caches.open(PAGES_CACHE);
  const keep = typeof current === "string" ? pageKey(new URL(current, self.location.origin).href) : null;
  for (const request of await pages.keys()) {
    if (pageKey(request.url) !== keep) await pages.delete(request);
  }
  if (keep !== "/play") await cachePage(pages, "/play");
}
