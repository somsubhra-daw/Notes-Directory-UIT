/*
 * Copyright (c) 2026 Somsubhra Daw
 * SPDX-License-Identifier: Elastic-2.0
 * Use of this source code is governed by the Elastic License 2.0
 * that can be found in the LICENSE file.
 */

/**
 * On-Device Offline Cache Manager (up to 512 MB, 14-day TTL, LRU eviction).
 * Stores PDF/image Responses in Cache Storage and tracks size + lastUsedAt in IndexedDB.
 * Respects the user's "Offline Mode" toggle in Settings.
 */
(() => {
  const CACHE_BUCKET = "uit-bu-notes-offline-v1";
  const DB_NAME = "uit-bu-notes-meta";
  const DB_VERSION = 1;
  const STORE_NAME = "entries";
  const MAX_CACHE_BYTES = 512 * 1024 * 1024; // 512 MB hard cap
  const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000; // 14 days retention
  const OFFLINE_ENABLED_KEY = "uit_offline_mode_enabled";

  function isOfflineEnabled() {
    try {
      const val = localStorage.getItem(OFFLINE_ENABLED_KEY);
      // Enabled by default unless user explicitly turned it off
      return val !== "0";
    } catch {
      return true;
    }
  }

  function setOfflineEnabled(enabled) {
    try {
      localStorage.setItem(OFFLINE_ENABLED_KEY, enabled ? "1" : "0");
    } catch {
      // Ignore storage errors
    }
    if (enabled && navigator.storage && typeof navigator.storage.persist === "function") {
      navigator.storage.persist().catch(() => {});
    }
  }

  function openMetaDb() {
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) {
        reject(new Error("IndexedDB unavailable"));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: "key" });
          store.createIndex("lastUsedAt", "lastUsedAt", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("Could not open cache DB"));
    });
  }

  async function getAllMetaEntries() {
    try {
      const db = await openMetaDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return [];
    }
  }

  async function putMetaEntry(entry) {
    try {
      const db = await openMetaDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(entry);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // Ignore DB write errors
    }
  }

  async function deleteMetaEntry(key) {
    try {
      const db = await openMetaDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // Ignore
    }
  }

  async function getEffectiveMaxBytes() {
    try {
      if (navigator.storage && typeof navigator.storage.estimate === "function") {
        const est = await navigator.storage.estimate();
        if (est && Number.isFinite(est.quota) && est.quota > 0) {
          return Math.min(MAX_CACHE_BYTES, Math.floor(est.quota * 0.6));
        }
      }
    } catch {
      // Fall back to hard cap
    }
    return MAX_CACHE_BYTES;
  }

  async function removeCachedKey(cache, key) {
    try {
      await cache.delete(key);
    } catch {
      // Ignore
    }
    await deleteMetaEntry(key);
  }

  async function pruneExpiredAndOverBudget(neededBytes = 0) {
    if (!("caches" in window)) return { totalBytes: 0, count: 0 };
    const cache = await caches.open(CACHE_BUCKET);
    const maxBytes = await getEffectiveMaxBytes();
    const entries = await getAllMetaEntries();
    const now = Date.now();

    const kept = [];
    for (const entry of entries) {
      if (!entry || !entry.key) continue;
      if (now - Number(entry.lastUsedAt || 0) > MAX_AGE_MS) {
        await removeCachedKey(cache, entry.key);
      } else {
        kept.push(entry);
      }
    }

    // Sort ascending by lastUsedAt so least-recently-used entries are evicted first
    kept.sort((a, b) => Number(a.lastUsedAt || 0) - Number(b.lastUsedAt || 0));

    let totalBytes = kept.reduce((sum, e) => sum + (Number(e.size) || 0), 0);
    while (kept.length > 0 && totalBytes + neededBytes > maxBytes) {
      const oldest = kept.shift();
      await removeCachedKey(cache, oldest.key);
      totalBytes = Math.max(0, totalBytes - (Number(oldest.size) || 0));
    }

    return { totalBytes, count: kept.length, maxBytes };
  }

  async function getCachedFile(urlKey) {
    if (!isOfflineEnabled() || !("caches" in window)) return null;
    try {
      const cache = await caches.open(CACHE_BUCKET);
      const matched = await cache.match(urlKey);
      if (!matched) return null;

      // Refresh lastUsedAt for LRU tracking
      const entries = await getAllMetaEntries();
      const existing = entries.find((e) => e.key === urlKey);
      const now = Date.now();
      if (existing) {
        if (now - Number(existing.lastUsedAt || 0) > MAX_AGE_MS) {
          await removeCachedKey(cache, urlKey);
          return null;
        }
        await putMetaEntry({ ...existing, lastUsedAt: now });
      }
      return matched;
    } catch {
      return null;
    }
  }

  async function putCachedFile(urlKey, blob, meta = {}) {
    if (!isOfflineEnabled() || !("caches" in window) || !blob) return false;
    const size = Number(blob.size) || 0;
    if (size <= 0) return false;
    const maxBytes = await getEffectiveMaxBytes();
    if (size > maxBytes) return false;

    try {
      await pruneExpiredAndOverBudget(size);
      const cache = await caches.open(CACHE_BUCKET);
      const headers = new Headers({
        "Content-Type": meta.mimeType || blob.type || "application/octet-stream",
        "Content-Length": String(size),
        "X-Offline-Cached-At": String(Date.now()),
      });
      await cache.put(urlKey, new Response(blob, { status: 200, headers }));
      const now = Date.now();
      await putMetaEntry({
        key: urlKey,
        fileId: meta.fileId || "",
        title: meta.title || "",
        size,
        cachedAt: now,
        lastUsedAt: now,
      });
      return true;
    } catch {
      return false;
    }
  }

  async function getCacheStats() {
    const maxBytes = await getEffectiveMaxBytes();
    if (!("caches" in window)) {
      return { count: 0, bytes: 0, maxBytes };
    }
    const pruned = await pruneExpiredAndOverBudget(0);
    return {
      count: pruned.count || 0,
      bytes: pruned.totalBytes || 0,
      maxBytes: pruned.maxBytes || maxBytes,
    };
  }

  async function clearOfflineCache() {
    if ("caches" in window) {
      try {
        await caches.delete(CACHE_BUCKET);
      } catch {
        // Ignore
      }
    }
    try {
      const db = await openMetaDb();
      await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {
      // Ignore
    }
  }

  function formatSize(bytes) {
    const num = Number(bytes) || 0;
    if (num < 1024) return `${num} B`;
    if (num < 1024 * 1024) return `${Math.round(num / 1024)} KB`;
    if (num < 1024 * 1024 * 1024) return `${(num / (1024 * 1024)).toFixed(1)} MB`;
    return `${(num / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  window.UITOfflineCache = {
    MAX_CACHE_BYTES,
    MAX_AGE_MS,
    isOfflineEnabled,
    setOfflineEnabled,
    getCachedFile,
    putCachedFile,
    getCacheStats,
    clearOfflineCache,
    pruneExpiredAndOverBudget,
    formatSize,
  };
})();
