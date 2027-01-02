/*
 * Copyright (c) 2026 Somsubhra Daw
 * SPDX-License-Identifier: Elastic-2.0
 * Use of this source code is governed by the Elastic License 2.0
 * that can be found in the LICENSE file.
 */

const CACHE_NAME = "uit-bu-notes-v37";
const VENDOR_CACHE = "uit-bu-notes-vendor-v1";
const STATIC_ASSETS = [
  "/",
  "/index.html",
  "/styles.css",
  "/offline-cache.js",
  "/app.js",
  "/config.js",
  "/tutor.html",
  "/tutor.css",
  "/tutor.js",
  "/privacy.html",
  "/terms.html",
  "/404.html",
  "/Logo_of_UIT.png",
  "/crimson-ribbon.jpg",
  "/og-preview.png",
  "/icon-192.png",
  "/icon-512.png",
  "/manifest.webmanifest",
  "/fonts/ZenDots-Regular.ttf",
  "/fonts/Genos-VariableFont_wght.ttf",
  "/fonts/Genos-Italic-VariableFont_wght.ttf",
];

// Pinned viewer & math libraries so offline Live Preview and Tutor PDF rendering work cleanly
const VENDOR_ASSETS = [
  "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js",
  "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js",
  "https://cdn.jsdelivr.net/npm/marked@12.0.2/marked.min.js",
  "https://cdn.jsdelivr.net/npm/dompurify@3.1.6/dist/purify.min.js",
  "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js",
  "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/contrib/auto-render.min.js",
  "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    Promise.all([
      caches
        .open(CACHE_NAME)
        .then((cache) => cache.addAll(STATIC_ASSETS))
        .catch(() => {}),
      caches
        .open(VENDOR_CACHE)
        .then((cache) =>
          Promise.allSettled(
            VENDOR_ASSETS.map(async (url) => {
              const existing = await cache.match(url);
              if (existing) return;
              const resp = await fetch(url, { mode: "cors" });
              if (resp && resp.ok) {
                await cache.put(url, resp);
              }
            })
          )
        )
        .catch(() => {}),
    ]).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key !== CACHE_NAME &&
                key !== VENDOR_CACHE &&
                key !== "uit-bu-notes-offline-v1"
            )
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // Cache pinned jsDelivr viewer/math assets (and KaTeX font files) cache-first for fast offline rendering
  if (url.origin === "https://cdn.jsdelivr.net") {
    event.respondWith(
      caches.open(VENDOR_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        try {
          const response = await fetch(req);
          if (response && response.ok && (response.type === "cors" || response.type === "basic")) {
            cache.put(req, response.clone()).catch(() => {});
          }
          return response;
        } catch {
          return cached || Response.error();
        }
      })
    );
    return;
  }

  // Never cache API calls, admin dashboard assets, or other external origins here
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/") ||
    url.pathname === "/vegetable" ||
    url.pathname === "/vegetable/" ||
    url.pathname === "/admin" ||
    url.pathname === "/admin.html" ||
    url.pathname === "/admin.css" ||
    url.pathname === "/admin.js" ||
    url.pathname === "/admin-manifest.webmanifest" ||
    url.pathname === "/admin-sw.js"
  ) {
    return;
  }

  // Network-first for HTML/CSS/JS so updates appear right away, with query-agnostic cache fallback offline
  event.respondWith(
    fetch(req)
      .then((response) => {
        if (response && response.ok && response.type === "basic") {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
        }
        return response;
      })
      .catch(async () => {
        const exact = await caches.match(req);
        if (exact) return exact;
        // Crucial for offline navigation to /tutor.html?id=...&title=... or /?title=...
        const byPath = await caches.match(url.pathname, { ignoreSearch: true });
        if (byPath) return byPath;
        if (req.mode === "navigate") {
          if (url.pathname.endsWith("/tutor.html")) {
            return (await caches.match("/tutor.html")) || (await caches.match("/index.html"));
          }
          return (await caches.match("/index.html")) || (await caches.match("/"));
        }
        return Response.error();
      })
  );
});

// Background Web Push notifications (even when the browser tab is closed!)
self.addEventListener("push", (event) => {
  let data = {
    title: "UIT BU Notes — New Upload",
    body: "A new note or PYQ was just added!",
    url: "/",
  };
  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === "object") {
        data = {
          title: parsed.title || data.title,
          body: parsed.body || data.body,
          url: parsed.url || "/",
        };
      }
    } catch {
      data.body = event.data.text() || data.body;
    }
  }

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: "uit-new-notes",
      renotify: true,
      data: { url: data.url },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ("focus" in client && client.url.startsWith(self.location.origin)) {
          if ("navigate" in client && targetUrl) {
            client.navigate(targetUrl).catch(() => {});
          }
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
