/*
 * Copyright (c) 2026 Somsubhra Daw
 * SPDX-License-Identifier: Elastic-2.0
 * Use of this source code is governed by the Elastic License 2.0
 * that can be found in the LICENSE file.
 */

const CACHE_NAME = "uit-bu-notes-v23";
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
  "/Logo_of_UIT.png",
  "/og-preview.png",
  "/icon-192.png",
  "/icon-512.png",
  "/manifest.webmanifest",
  "/fonts/ZenDots-Regular.ttf",
  "/fonts/Genos-VariableFont_wght.ttf",
  "/fonts/Genos-Italic-VariableFont_wght.ttf",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .then(() => self.skipWaiting())
      .catch(() => {})
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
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
  // Never cache API calls or external origins
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) {
    return;
  }

  // Network-first for HTML/CSS/JS so updates appear right away, with cache fallback offline
  event.respondWith(
    fetch(req)
      .then((response) => {
        if (response && response.ok && response.type === "basic") {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
        }
        return response;
      })
      .catch(() => caches.match(req))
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
