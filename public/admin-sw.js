/*
 * Copyright (c) 2026 Somsubhra Daw
 * SPDX-License-Identifier: Elastic-2.0
 * Use of this source code is governed by the Elastic License 2.0
 * that can be found in the LICENSE file.
 */

// Minimal installability-only Service Worker for the separate Admin Console PWA.
// Intentionally does NOT cache /vegetable, /api/*, or any admin assets.

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  // Pure network pass-through — never serve stale or cached admin responses.
  // Skip cross-origin requests (Google avatars, Drive previews, GSI) so the browser handles them natively.
  if (event.request.method !== "GET") return;
  try {
    if (new URL(event.request.url).origin !== self.location.origin) return;
  } catch {
    return;
  }
  event.respondWith(fetch(event.request));
});
