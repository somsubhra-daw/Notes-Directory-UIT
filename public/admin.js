/*
 * Copyright (c) 2026 Somsubhra Daw
 * SPDX-License-Identifier: Elastic-2.0
 * Use of this source code is governed by the Elastic License 2.0
 * that can be found in the LICENSE file.
 */

(() => {
  "use strict";

  const TARGET_COMPRESS_BYTES = 280 * 1024; // 280 KB primary target (sharp MB -> KB compression)
  const TARGET_PDF_PER_PAGE_BYTES = 45 * 1024; // ~45 KB/page smart budget for readable PDFs
  const HARD_MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB hard cap after quality-retained compression
  const MAX_RAW_SELECT_BYTES = 50 * 1024 * 1024; // Accept raw inputs up to 50 MB for auto-compression
  const MAX_BATCH_FILES = 10;
  const UPLOAD_CONCURRENCY = 3;
  const MOVE_CONCURRENCY = 4;

  const ADMIN_INSTALLED_KEY = "uit_admin_pwa_installed";
  const ADMIN_INSTALL_DISMISSED_SESSION_KEY = "uit_admin_install_dismissed";
  const INITIAL_FOLDER_PARAM = (() => {
    try {
      const raw = new URL(window.location.href).searchParams.get("folder") || "";
      return /^[A-Za-z0-9_-]{10,80}$/.test(raw) ? raw : null;
    } catch {
      return null;
    }
  })();
  const DEFAULT_IDLE_TIMEOUT_MS = 2 * 24 * 60 * 60 * 1000; // 2 days inactivity timeout
  const ALERT_POLL_INTERVAL_MS = 15 * 1000; // 15s real-time polling while tab visible

  let deferredInstallPrompt = null;
  let installPromptWaiters = [];
  let pendingUploadSeq = 0;

  function resolveInstallPromptWaiters(evt) {
    if (installPromptWaiters.length === 0) return;
    const waiters = installPromptWaiters.splice(0, installPromptWaiters.length);
    waiters.forEach((fn) => fn(evt));
  }

  function waitForInstallPrompt(timeoutMs = 2500) {
    if (deferredInstallPrompt) return Promise.resolve(deferredInstallPrompt);
    return new Promise((resolve) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        resolve(deferredInstallPrompt);
      }, timeoutMs);
      installPromptWaiters.push((evt) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(evt || deferredInstallPrompt);
      });
    });
  }

  const PDFJS_URL = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js";
  const PDFJS_WORKER_URL = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
  const PDFLIB_URL = "https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js";
  const JSZIP_URL = "https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js";

  const IMAGE_EXTS = new Set(["jpg", "jpeg", "png", "webp", "bmp", "tif", "tiff", "avif", "heic", "heif"]);
  const OFFICE_ZIP_EXTS = new Set(["docx", "pptx", "xlsx", "odt", "odp", "ods"]);
  const TEXT_EXTS = new Set(["txt", "md", "csv", "rtf"]);

  const state = {
    config: null,
    user: null,
    activeTab: "drive",
    rootFolders: [],
    currentFolderId: null, // null = root view
    currentFolderCanMutateSelf: false,
    breadcrumbs: [],
    folders: [],
    files: [],
    filterQuery: "",
    users: [],
    auditLogs: [],
    folderModalMode: "create", // "create" | "rename"
    folderModalTarget: null,
    permsModalEmail: null,
    moveTarget: null,
    moveTargets: null, // array for multi-select batch move
    moveCurrentId: null,
    moveBreadcrumbs: [],
    moveFolders: [],
    trashTarget: null,
    trashTargets: null, // array for multi-select batch delete
    selectedFileIds: new Set(),
    selectMode: false,
    pendingUploads: [], // [{ id, file, baseName, ext, noteDate }]
    csrfToken: "",
    idleTimeoutMs: DEFAULT_IDLE_TIMEOUT_MS,
    unmaskEmails: false,
    alerts: [],
    unreadAlerts: 0,
    lastAlertId: 0,
  };

  let lastActivityAt = Date.now();
  let lastActivityThrottle = 0;
  let idleCheckTimer = null;
  let alertPollTimer = null;
  let skipAutoSelectNext = false;
  let alertsInitialized = false;

  function maskEmail(email) {
    const s = String(email || "").trim();
    const at = s.indexOf("@");
    if (at <= 0) return s ? "***" : "";
    const local = s.slice(0, at);
    const domain = s.slice(at + 1);
    return `${local.slice(0, Math.min(2, local.length))}***@${domain}`;
  }

  function displayEmail(email) {
    return state.unmaskEmails ? String(email || "") : maskEmail(email);
  }

  function safeHttpsUrl(url) {
    const s = String(url || "").trim();
    try {
      const u = new URL(s);
      return u.protocol === "https:" ? u.toString() : "";
    } catch {
      return "";
    }
  }

  function recordUserActivity() {
    const now = Date.now();
    if (now - lastActivityThrottle < 2000) return;
    lastActivityThrottle = now;
    lastActivityAt = now;
  }

  function stopSecurityTimers() {
    if (idleCheckTimer) {
      clearInterval(idleCheckTimer);
      idleCheckTimer = null;
    }
    if (alertPollTimer) {
      clearInterval(alertPollTimer);
      alertPollTimer = null;
    }
  }

  function setIdleHint(msg) {
    const box = el("adminIdleHint");
    if (!box) return;
    box.textContent = msg || "";
    box.hidden = !msg;
  }

  function triggerIdleReverify(message) {
    stopSecurityTimers();
    state.user = null;
    state.csrfToken = "";
    skipAutoSelectNext = false;
    setIdleHint(message || "Session paused after 2 days of inactivity — verifying your Google account…");
    showLoginError("");
    renderAuthGate({ autoVerify: true });
  }

  function startSecurityTimers() {
    stopSecurityTimers();
    lastActivityAt = Date.now();

    idleCheckTimer = setInterval(() => {
      if (!state.user) return;
      if (Date.now() - lastActivityAt >= state.idleTimeoutMs) {
        triggerIdleReverify();
      }
    }, 15000);

    if (state.user && state.user.role === "super_admin") {
      pollSecurityAlerts({ initial: true });
      alertPollTimer = setInterval(() => {
        if (!state.user || state.user.role !== "super_admin") return;
        if (document.visibilityState === "hidden") return;
        pollSecurityAlerts({ initial: false });
      }, ALERT_POLL_INTERVAL_MS);
    }
  }

  ["pointerdown", "keydown", "touchstart", "scroll"].forEach((evt) => {
    window.addEventListener(evt, recordUserActivity, { passive: true });
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && state.user) {
      if (Date.now() - lastActivityAt >= state.idleTimeoutMs) {
        triggerIdleReverify();
      } else if (state.user.role === "super_admin") {
        pollSecurityAlerts({ initial: false });
      }
    }
  });

  /* ---------- DOM Helpers ---------- */
  const el = (id) => document.getElementById(id);

  function node(tag, className, text) {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }

  let toastTimer = null;
  function showToast(msg, isError = false) {
    const t = el("adminToast");
    if (!t) return;
    t.textContent = msg;
    t.classList.toggle("is-error", Boolean(isError));
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      t.hidden = true;
    }, 3600);
  }

  function showLoginError(msg) {
    const box = el("adminLoginError");
    if (!box) return;
    if (!msg) {
      box.hidden = true;
      box.textContent = "";
      return;
    }
    box.textContent = msg;
    box.hidden = false;
  }

  function formatDate(iso) {
    if (!iso) return "Never";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
    return d.toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function formatBytes(bytes) {
    const num = Number(bytes) || 0;
    if (num < 1024) return `${num} B`;
    if (num < 1024 * 1024) return `${Math.round(num / 1024)} KB`;
    if (num < 1024 * 1024 * 1024) return `${(num / (1024 * 1024)).toFixed(1)} MB`;
    return `${(num / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  async function api(path, options = {}) {
    const opts = {
      credentials: "same-origin",
      headers: { Accept: "application/json", ...(options.headers || {}) },
      ...options,
    };
    if (opts.body && typeof opts.body !== "string") {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(opts.body);
    }
    const methodUpper = String(opts.method || "GET").toUpperCase();
    if (state.csrfToken && methodUpper !== "GET" && methodUpper !== "HEAD" && methodUpper !== "OPTIONS") {
      opts.headers["X-CSRF-Token"] = state.csrfToken;
    }
    const resp = await fetch(path, opts);
    const data = await resp.json().catch(() => null);
    if (resp.status === 401 && !path.includes("/auth/google") && !path.includes("/api/admin/me")) {
      if (data && data.code === "SESSION_IDLE_EXPIRED") {
        triggerIdleReverify(data.error);
      } else {
        stopSecurityTimers();
        state.user = null;
        state.csrfToken = "";
        renderAuthGate({ autoVerify: true });
        showLoginError((data && data.error) || "Your session expired. Please sign in again with Google.");
      }
      throw new Error((data && data.error) || "Session expired.");
    }
    if (!resp.ok || !data || data.error) {
      throw new Error((data && data.error) || `Request failed (HTTP ${resp.status}).`);
    }
    return data;
  }

  /* ---------- Modal Helpers ---------- */
  function openModal(id) {
    const m = el(id);
    if (m) m.hidden = false;
  }

  function closeModal(id) {
    const m = el(id);
    if (m) m.hidden = true;
  }

  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
  });

  document.querySelectorAll(".admin-modal-backdrop").forEach((backdrop) => {
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) {
        if (backdrop.id === "adminInstallModal") dismissAdminInstallForSession();
        else if (backdrop.id === "uploadReviewModal") closeUploadReviewModal();
        else backdrop.hidden = true;
      }
    });
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      let closedModal = false;
      document.querySelectorAll(".admin-modal-backdrop").forEach((b) => {
        if (!b.hidden) {
          if (b.id === "adminInstallModal") dismissAdminInstallForSession();
          else if (b.id === "uploadReviewModal") closeUploadReviewModal();
          else b.hidden = true;
          closedModal = true;
        }
      });
      const pf = el("previewModalFrame");
      if (pf) pf.src = "about:blank";
      if (!closedModal && state.selectMode) {
        clearFileSelection();
      }
    }
  });

  /* ---------- Google One Tap Auth ---------- */
  function renderAuthGate({ autoVerify = false } = {}) {
    el("adminLoginView").hidden = false;
    el("adminAppView").hidden = true;
    initGoogleOneTap({ autoVerify });
  }

  function waitForGoogleScript(maxMs = 8000) {
    return new Promise((resolve) => {
      if (window.google && window.google.accounts && window.google.accounts.id) {
        return resolve(true);
      }
      const start = Date.now();
      const timer = setInterval(() => {
        if (window.google && window.google.accounts && window.google.accounts.id) {
          clearInterval(timer);
          resolve(true);
        } else if (Date.now() - start >= maxMs) {
          clearInterval(timer);
          resolve(false);
        }
      }, 150);
    });
  }

  let gsiInitialized = false;
  async function initGoogleOneTap({ autoVerify = false } = {}) {
    const banner = el("adminSetupBanner");
    if (!state.config) return;

    const missing = [];
    if (!state.config.googleClientId) missing.push("GOOGLE_CLIENT_ID");
    if (!state.config.d1Bound) missing.push("ADMIN_DB (Cloudflare D1 binding)");
    if (!state.config.adminScriptConfigured) missing.push("ADMIN_APPS_SCRIPT_URL / SECRET");

    if (missing.length > 0) {
      banner.textContent = `Setup pending: configure ${missing.join(", ")} in Cloudflare Worker settings.`;
      banner.hidden = false;
    } else {
      banner.hidden = true;
    }

    if (!state.config.googleClientId) return;

    const loaded = await waitForGoogleScript();
    if (!loaded) {
      showLoginError("Could not load Google Sign-In script. Check your internet connection or content blockers.");
      return;
    }

    const allowAutoSelect = autoVerify && !skipAutoSelectNext;
    if (!gsiInitialized) {
      window.google.accounts.id.initialize({
        client_id: state.config.googleClientId,
        callback: handleGoogleCredential,
        auto_select: true,
        use_fedcm_for_prompt: true,
        cancel_on_tap_outside: false,
        ux_mode: "popup",
      });
      gsiInitialized = true;
    }

    const slot = el("gsiButtonSlot");
    if (slot) {
      slot.replaceChildren();
      window.google.accounts.id.renderButton(slot, {
        theme: "filled_black",
        size: "large",
        shape: "pill",
        text: "signin_with",
        width: 280,
      });
    }

    if (!skipAutoSelectNext) {
      try {
        window.google.accounts.id.prompt((notification) => {
          if (allowAutoSelect && notification && (notification.isNotDisplayed() || notification.isSkippedMoment())) {
            setIdleHint("Tap Sign in with Google below to resume your session.");
          }
        });
      } catch {
        // Button fallback stays ready.
      }
    }
  }

  async function handleGoogleCredential(response) {
    if (!response || !response.credential) {
      showLoginError("No Google credential was received. Please try again.");
      return;
    }
    showLoginError("");
    el("adminAuthSpinner").hidden = false;
    try {
      const data = await api("/api/admin/auth/google", {
        method: "POST",
        body: { credential: response.credential },
      });
      state.user = data.user;
      state.csrfToken = data.csrfToken || "";
      if (Number(data.idleTimeoutSeconds) > 0) {
        state.idleTimeoutMs = Number(data.idleTimeoutSeconds) * 1000;
      }
      setIdleHint("");
      skipAutoSelectNext = false;
      await enterDashboard();
    } catch (err) {
      showLoginError(err.message || "Google sign-in failed.");
    } finally {
      el("adminAuthSpinner").hidden = true;
    }
  }

  async function enterDashboard() {
    el("adminLoginView").hidden = true;
    el("adminAppView").hidden = false;

    const isSuper = state.user.role === "super_admin";
    const badge = el("userRoleBadge");
    badge.textContent = isSuper ? "SUPER ADMIN" : "ADMIN";
    badge.classList.toggle("is-super", isSuper);

    el("userEmailLabel").textContent = state.user.email;
    const avatarImg = el("userAvatarImg");
    const avatarFallback = el("userAvatarFallback");
    const initialChar = (state.user.displayName || state.user.email || "A").charAt(0).toUpperCase();
    avatarFallback.textContent = initialChar;
    if (state.user.pictureUrl) {
      avatarImg.referrerPolicy = "no-referrer";
      avatarImg.decoding = "async";
      avatarImg.onerror = () => {
        avatarImg.hidden = true;
        avatarFallback.hidden = false;
      };
      avatarImg.onload = () => {
        avatarImg.hidden = false;
        avatarFallback.hidden = true;
      };
      avatarImg.src = state.user.pictureUrl;
      avatarImg.hidden = false;
      avatarFallback.hidden = true;
    } else {
      avatarImg.hidden = true;
      avatarFallback.hidden = false;
    }

    // Always clear any previous account's cached folders BEFORE rendering this user's dashboard!
    invalidateFolderCache();
    state.rootFolders = [];
    state.folders = [];
    state.files = [];
    state.miniPermFolders = [];

    el("usersTabBtn").hidden = !isSuper;
    el("auditTabBtn").hidden = !isSuper;
    el("alertsTabBtn").hidden = !isSuper;
    el("superStorageStrip").hidden = !isSuper;
    switchTab("drive");

    startSecurityTimers();
    if (isSuper) {
      loadSuperStorageStats();
    }

    const initialFolder = INITIAL_FOLDER_PARAM;
    if (initialFolder) {
      pushFolderHistory(initialFolder, { replace: true });
      await openFolder(initialFolder, { fromPopstate: true });
      fetchFolderCached(null).catch(() => {});
    } else {
      pushFolderHistory(null, { replace: true });
      await loadRootFolders({ fromPopstate: true });
    }
    maybeShowAdminInstallPrompt();
  }

  el("adminLogoutBtn").addEventListener("click", async () => {
    try {
      await api("/api/admin/auth/logout", { method: "POST" });
    } catch {
      // Clear local state regardless
    }
    if (window.google && window.google.accounts && window.google.accounts.id) {
      try {
        window.google.accounts.id.disableAutoSelect();
      } catch {
        // Ignore
      }
    }
    invalidateFolderCache();
    stopSecurityTimers();
    skipAutoSelectNext = true;
    state.user = null;
    state.csrfToken = "";
    state.currentFolderId = null;
    state.rootFolders = [];
    state.folders = [];
    state.files = [];
    state.miniPermFolders = [];
    const strip = el("superStorageStrip");
    if (strip) strip.hidden = true;
    setIdleHint("");
    renderAuthGate({ autoVerify: false });
    showToast("Signed out.");
  });

  /* ---------- Tabs ---------- */
  function switchTab(tabName) {
    const isSuper = state.user && state.user.role === "super_admin";
    const target = !isSuper && tabName !== "drive" ? "drive" : tabName;
    state.activeTab = target;

    document.querySelectorAll(".admin-tab").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.adminTab === target);
    });
    el("tabDrive").hidden = target !== "drive";
    el("tabUsers").hidden = target !== "users";
    el("tabAudit").hidden = target !== "audit";
    el("tabAlerts").hidden = target !== "alerts";

    if (target === "users") loadUsers();
    if (target === "audit") loadAuditLogs();
    if (target === "alerts") loadSecurityAlerts();
  }

  document.querySelectorAll(".admin-tab").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.adminTab));
  });

  /* ---------- Drive Manager + Instant Local/Edge SWR Cache & Eager Prefetch ---------- */
  const FOLDER_CACHE_TTL_MS = 15 * 60 * 1000; // 15 min client cache for instant back/repeat opens
  const ROOT_CACHE_KEY = "__root__";
  const folderCache = new Map(); // key -> { data, ts }
  const inFlightFolders = new Map(); // key -> Promise
  let navSeq = 0;

  /* ---------- Folder Navigation History (Always stays on /vegetable/ so refresh never leaves Admin Console) ---------- */
  function pushFolderHistory(folderId, { replace = false } = {}) {
    try {
      const nextUrl = new URL("/vegetable/", window.location.origin);
      if (folderId && /^[A-Za-z0-9_-]{10,80}$/.test(folderId)) {
        nextUrl.searchParams.set("folder", folderId);
      }
      const histState = { uitAdminFolder: folderId || null };
      const targetPath = nextUrl.pathname + nextUrl.search;
      if (replace) {
        window.history.replaceState(histState, "", targetPath);
      } else {
        const curId = (window.history.state && window.history.state.uitAdminFolder) || null;
        if (curId !== (folderId || null)) {
          window.history.pushState(histState, "", targetPath);
        }
      }
    } catch {
      // Ignore restricted history edge cases
    }
  }

  /* ---------- Separate Admin Console PWA Install Popup ---------- */
  function isAdminAppInstalled() {
    try {
      if (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) return true;
      if (window.navigator && window.navigator.standalone === true) return true;
      if (localStorage.getItem(ADMIN_INSTALLED_KEY) === "1") return true;
    } catch {
      // Ignore storage restrictions
    }
    return false;
  }

  function isAdminInstallDismissedThisSession() {
    try {
      return sessionStorage.getItem(ADMIN_INSTALL_DISMISSED_SESSION_KEY) === "1";
    } catch {
      return false;
    }
  }

  function dismissAdminInstallForSession() {
    try {
      sessionStorage.setItem(ADMIN_INSTALL_DISMISSED_SESSION_KEY, "1");
    } catch {
      // Ignore
    }
    closeModal("adminInstallModal");
  }

  function maybeShowAdminInstallPrompt() {
    if (isAdminAppInstalled() || isAdminInstallDismissedThisSession()) return;
    const modal = el("adminInstallModal");
    if (!modal || !modal.hidden) return;
    const fallback = el("adminInstallFallbackBox");
    if (fallback) fallback.hidden = true;
    openModal("adminInstallModal");
  }

  function initAdminPwaAndMasking() {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/admin-sw.js", { scope: "/vegetable/" })
        .catch(() => {});
    }

    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      resolveInstallPromptWaiters(e);
      // Keep the visible URL at /vegetable/ while installing so browsers target the
      // Admin Console manifest (NOT the already-installed main site at "/").
      maybeShowAdminInstallPrompt();
    });

    window.addEventListener("appinstalled", () => {
      deferredInstallPrompt = null;
      resolveInstallPromptWaiters(null);
      try {
        localStorage.setItem(ADMIN_INSTALLED_KEY, "1");
      } catch {
        // Ignore
      }
      closeModal("adminInstallModal");
      showToast("UIT Admin Console installed!");
    });

    const dismissBtn = el("adminInstallDismissBtn");
    const closeBtn = el("adminInstallCloseBtn");
    const installBtn = el("adminInstallBtn");
    if (dismissBtn) dismissBtn.addEventListener("click", dismissAdminInstallForSession);
    if (closeBtn) closeBtn.addEventListener("click", dismissAdminInstallForSession);
    if (installBtn) {
      installBtn.addEventListener("click", async () => {
        const fallback = el("adminInstallFallbackBox");
        if (fallback) fallback.hidden = true;

        let promptEvent = deferredInstallPrompt;
        if (!promptEvent) {
          installBtn.disabled = true;
          installBtn.textContent = "Preparing…";
          promptEvent = await waitForInstallPrompt(2500);
          installBtn.disabled = false;
          installBtn.textContent = "Install App";
        }

        if (promptEvent) {
          installBtn.disabled = true;
          try {
            await promptEvent.prompt();
            const choice = await promptEvent.userChoice;
            if (choice && choice.outcome === "accepted") {
              try {
                localStorage.setItem(ADMIN_INSTALLED_KEY, "1");
              } catch {
                // Ignore
              }
              closeModal("adminInstallModal");
            } else {
              dismissAdminInstallForSession();
            }
          } catch {
            dismissAdminInstallForSession();
          } finally {
            deferredInstallPrompt = null;
            installBtn.disabled = false;
            installBtn.textContent = "Install App";
          }
          return;
        }
        // Only reached when the browser genuinely withholds native install prompt
        // (e.g. iOS Safari, or Android Chrome matching the already-installed root "/" app scope).
        if (fallback) {
          const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent || "");
          fallback.textContent = isIOS
            ? "iPhone/iPad Safari does not allow auto-install buttons. Tap Share → Add to Home Screen while on /vegetable/."
            : "Your browser blocked auto-install because the main app is installed on this same domain (scope '/'). Tap the browser menu (⋮) → Install / Add to Home screen, or ask me to give Admin Console its own separate subdomain for 1-tap auto-install.";
          fallback.hidden = false;
        }
      });
    }
  }

  function closeAnyOpenModal() {
    let closed = false;
    document.querySelectorAll(".admin-modal-backdrop").forEach((b) => {
      if (!b.hidden) {
        b.hidden = true;
        closed = true;
      }
    });
    const pf = el("previewModalFrame");
    if (pf && pf.src !== "about:blank") pf.src = "about:blank";
    return closed;
  }

  // Browser Back button / mobile swipe-back gesture navigates to previous folder
  // (or closes open preview/edit modal first) instead of leaving /vegetable!
  window.addEventListener("popstate", (event) => {
    if (!state.user) return;
    if (closeAnyOpenModal()) {
      return;
    }
    if (state.selectMode) {
      clearFileSelection();
      return;
    }
    const targetFolderId =
      event.state && "uitAdminFolder" in event.state
        ? event.state.uitAdminFolder
        : null;
    if (targetFolderId) {
      openFolder(targetFolderId, { fromPopstate: true });
    } else {
      loadRootFolders({ fromPopstate: true });
    }
  });

  function setDriveStatus(msg) {
    const b = el("driveStatusBanner");
    if (!msg) {
      b.hidden = true;
      b.textContent = "";
      return;
    }
    b.textContent = msg;
    b.hidden = false;
  }

  function renderFolderSkeletons(count = 4) {
    const fGrid = el("foldersGrid");
    if (!fGrid) return;
    fGrid.replaceChildren();
    for (let i = 0; i < count; i++) {
      fGrid.appendChild(node("div", "admin-skeleton-card"));
    }
  }

  function cacheKeyForCurrentUser(key) {
    const emailTag = (state.user && state.user.email ? state.user.email : "anon")
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, "_");
    return `uit_adm_fc_${emailTag}_${key}`;
  }

  function saveLocalCache(key, data) {
    if (!state.user || !state.user.email) return;
    try {
      localStorage.setItem(cacheKeyForCurrentUser(key), JSON.stringify({ data, ts: Date.now() }));
    } catch {
      // Ignore quota errors
    }
  }

  function readFolderCache(key) {
    if (!state.user || !state.user.email) return null;
    const scopedKey = cacheKeyForCurrentUser(key);
    const mem = folderCache.get(scopedKey);
    if (mem && Date.now() - mem.ts < FOLDER_CACHE_TTL_MS) return mem;
    try {
      const raw = localStorage.getItem(scopedKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.data && Date.now() - Number(parsed.ts || 0) < FOLDER_CACHE_TTL_MS) {
        folderCache.set(scopedKey, parsed);
        return parsed;
      }
    } catch {
      // Ignore
    }
    return null;
  }

  function invalidateFolderCache(key) {
    if (key) {
      const scopedKey = cacheKeyForCurrentUser(key);
      folderCache.delete(scopedKey);
      try {
        localStorage.removeItem(scopedKey);
      } catch {
        // Ignore
      }
      return;
    }
    folderCache.clear();
    try {
      Object.keys(localStorage)
        .filter((k) => k.startsWith("uit_adm_fc_"))
        .forEach((k) => localStorage.removeItem(k));
    } catch {
      // Ignore
    }
  }

  function isSameFolderListing(prevData, nextData) {
    if (!prevData || !nextData) return false;
    const prevFolders = Array.isArray(prevData.folders) ? prevData.folders : [];
    const nextFolders = Array.isArray(nextData.folders) ? nextData.folders : [];
    if (prevFolders.length !== nextFolders.length) return false;
    for (let i = 0; i < prevFolders.length; i++) {
      const a = prevFolders[i] || {};
      const b = nextFolders[i] || {};
      if (a.id !== b.id || a.name !== b.name || a.description !== b.description || Boolean(a.owned) !== Boolean(b.owned)) {
        return false;
      }
    }
    const prevFiles = Array.isArray(prevData.files) ? prevData.files : [];
    const nextFiles = Array.isArray(nextData.files) ? nextData.files : [];
    if (prevFiles.length !== nextFiles.length) return false;
    for (let i = 0; i < prevFiles.length; i++) {
      const a = prevFiles[i] || {};
      const b = nextFiles[i] || {};
      if (a.id !== b.id || a.name !== b.name || a.size !== b.size || Boolean(a.owned) !== Boolean(b.owned)) {
        return false;
      }
    }
    return true;
  }

  function fetchFolderCached(folderId, { force = false } = {}) {
    const key = folderId || ROOT_CACHE_KEY;
    const scopedKey = cacheKeyForCurrentUser(key);
    if (!force && inFlightFolders.has(scopedKey)) return inFlightFolders.get(scopedKey);
    const url = folderId
      ? `/api/admin/folders?id=${encodeURIComponent(folderId)}${force ? "&refresh=1" : ""}`
      : `/api/admin/folders/root${force ? "?refresh=1" : ""}`;
    const p = api(url)
      .then((data) => {
        const entry = { data, ts: Date.now() };
        folderCache.set(scopedKey, entry);
        saveLocalCache(key, data);
        return data;
      })
      .finally(() => {
        inFlightFolders.delete(scopedKey);
      });
    inFlightFolders.set(scopedKey, p);
    return p;
  }

  function prefetchFolder(folderId) {
    if (!folderId) return;
    const scopedKey = cacheKeyForCurrentUser(folderId);
    if (readFolderCache(folderId) || inFlightFolders.has(scopedKey)) return;
    fetchFolderCached(folderId).catch(() => {});
  }

  // Gently warm-cache visible subfolders (delayed 600ms, concurrency 1, max 4) so we NEVER
  // starve Apps Script when the user clicks a semester folder right after opening a branch!
  let warmQueueId = 0;
  let warmTimer = null;
  function warmPrefetchVisibleFolders(folders) {
    clearTimeout(warmTimer);
    if (!Array.isArray(folders) || folders.length === 0) return;
    const myRun = ++warmQueueId;
    const ownerFolderId = state.currentFolderId;
    warmTimer = setTimeout(async () => {
      if (myRun !== warmQueueId || state.currentFolderId !== ownerFolderId) return;
      const targets = folders
        .map((f) => f && f.id)
        .filter((id) => id && !readFolderCache(id) && !inFlightFolders.has(cacheKeyForCurrentUser(id)))
        .slice(0, 4);
      for (const fid of targets) {
        if (myRun !== warmQueueId || state.currentFolderId !== ownerFolderId) return;
        if (!readFolderCache(fid)) {
          await fetchFolderCached(fid).catch(() => {});
        }
      }
    }, 600);
  }

  function applyRootData(data) {
    const rawFolders = Array.isArray(data.folders) ? data.folders : [];
    const isSuper = state.user && state.user.role === "super_admin";
    // Defensive client-side permission filter: regular admins can NEVER flash another user's folders!
    if (isSuper) {
      state.rootFolders = rawFolders;
    } else {
      const allowedIds = new Set(((state.user && state.user.permissions) || []).map((p) => p.folderId));
      state.rootFolders = rawFolders.filter((f) => allowedIds.has(f.id));
    }
    state.currentFolderId = null;
    state.currentFolderCanMutateSelf = false;
    state.breadcrumbs = [{ id: null, name: data.rootName || "Root" }];
    state.folders = state.rootFolders;
    state.files = [];
    state.filterQuery = "";
    el("driveFilterInput").value = "";
    setDriveStatus("");
    renderDriveView();
    if (isSuper) {
      renderRootPermissionCheckboxes();
      loadRecentlyUploadedMiniFolders();
    }
    warmPrefetchVisibleFolders(state.rootFolders);
  }

  function applyFolderData(folderId, data) {
    if (state.currentFolderId !== folderId) {
      state.selectedFileIds.clear();
      state.selectMode = false;
    }
    state.currentFolderId = folderId;
    state.currentFolderCanMutateSelf = Boolean(data.canMutateSelf);
    const isSuper = state.user.role === "super_admin";
    state.breadcrumbs = isSuper
      ? [{ id: null, name: "Root" }, ...(data.breadcrumbs || []).slice(1)]
      : [{ id: null, name: "Assigned" }, ...(data.breadcrumbs || [])];
    state.folders = data.folders || [];
    state.files = data.files || [];
    state.filterQuery = "";
    el("driveFilterInput").value = "";
    setDriveStatus("");
    renderDriveView();
    warmPrefetchVisibleFolders(state.folders);
  }

  let openingFolderId = null;

  async function loadRootFolders({ force = false, fromPopstate = false } = {}) {
    const mySeq = ++navSeq;
    openingFolderId = ROOT_CACHE_KEY;
    if (!fromPopstate) {
      pushFolderHistory(null, { replace: !state.currentFolderId });
    }
    const cached = !force ? readFolderCache(ROOT_CACHE_KEY) : null;
    if (cached) {
      openingFolderId = null;
      applyRootData(cached.data);
      if (Date.now() - cached.ts > 90000) {
        fetchFolderCached(null, { force: false })
          .then((fresh) => {
            if (mySeq === navSeq && state.currentFolderId === null && !isSameFolderListing(cached.data, fresh)) {
              applyRootData(fresh);
            }
          })
          .catch(() => {});
      }
      return;
    }

    const prevState = { folders: state.folders, files: state.files, currentFolderId: state.currentFolderId };
    state.currentFolderId = null;
    setDriveStatus("");
    renderFolderSkeletons(4);
    try {
      const data = await fetchFolderCached(null, { force });
      if (mySeq === navSeq) {
        openingFolderId = null;
        applyRootData(data);
      }
    } catch (err) {
      if (mySeq === navSeq) {
        openingFolderId = null;
        state.folders = prevState.folders;
        state.files = prevState.files;
        state.currentFolderId = prevState.currentFolderId;
        renderDriveView();
        setDriveStatus(err.message || "Could not load root folders.");
      }
    }
  }

  async function openFolder(folderId, { force = false, fromPopstate = false } = {}) {
    if (!folderId) {
      return loadRootFolders({ force, fromPopstate });
    }
    // Avoid cancelling/restarting when a user double-taps the same folder that is already loading.
    if (!force && openingFolderId === folderId) return;

    const mySeq = ++navSeq;
    openingFolderId = folderId;
    if (!fromPopstate) {
      pushFolderHistory(folderId);
    }
    const cached = !force ? readFolderCache(folderId) : null;
    if (cached) {
      openingFolderId = null;
      applyFolderData(folderId, cached.data);
      if (Date.now() - cached.ts > 90000) {
        fetchFolderCached(folderId, { force: false })
          .then((fresh) => {
            if (mySeq === navSeq && state.currentFolderId === folderId && !isSameFolderListing(cached.data, fresh)) {
              applyFolderData(folderId, fresh);
            }
          })
          .catch(() => {});
      }
      return;
    }

    const prevView = {
      currentFolderId: state.currentFolderId,
      breadcrumbs: state.breadcrumbs,
      folders: state.folders,
      files: state.files,
    };
    setDriveStatus("");
    renderFolderSkeletons(3);
    try {
      const data = await fetchFolderCached(folderId, { force });
      if (mySeq === navSeq) {
        openingFolderId = null;
        applyFolderData(folderId, data);
      }
    } catch (err) {
      if (mySeq === navSeq) {
        openingFolderId = null;
        state.currentFolderId = prevView.currentFolderId;
        state.breadcrumbs = prevView.breadcrumbs;
        state.folders = prevView.folders;
        state.files = prevView.files;
        renderDriveView();
        setDriveStatus(err.message || "Could not open folder.");
        showToast(err.message || "Could not open folder.", true);
      }
    }
  }

  function openFilePreview(file) {
    if (!file || !file.id) {
      if (file && file.url) window.open(file.url, "_blank", "noopener,noreferrer");
      return;
    }
    el("previewModalTitle").textContent = file.name || "Preview";
    const driveLink = el("previewModalDriveLink");
    const safeUrl = safeHttpsUrl(file.url);
    if (safeUrl) {
      driveLink.href = safeUrl;
      driveLink.hidden = false;
    } else {
      driveLink.hidden = true;
    }
    el("previewModalFrame").src = `https://drive.google.com/file/d/${encodeURIComponent(file.id)}/preview`;
    try {
      window.history.pushState(
        { uitAdminFolder: state.currentFolderId || null, uitAdminModal: "previewModal" },
        "",
        window.location.pathname + window.location.search
      );
    } catch {
      // Ignore
    }
    openModal("previewModal");
  }

  if (el("previewModalCloseBtn")) {
    el("previewModalCloseBtn").addEventListener("click", () => {
      el("previewModalFrame").src = "about:blank";
    });
  }
  el("previewModal").addEventListener("click", (e) => {
    if (e.target === el("previewModal")) {
      el("previewModalFrame").src = "about:blank";
    }
  });

  function renderDriveView() {
    const isSuper = state.user && state.user.role === "super_admin";
    const canWriteHere = Boolean(state.currentFolderId) || isSuper;

    // Can create folders / upload directly inside an open folder (Super Admin can also create root folders)
    el("cloneStructureBtn").hidden = !(isSuper && state.currentFolderId === null);
    el("newFolderBtn").disabled = !canWriteHere;
    el("adminDropZone").hidden = !state.currentFolderId;

    // Breadcrumbs
    const bc = el("adminBreadcrumbs");
    bc.replaceChildren();
    state.breadcrumbs.forEach((crumb, idx) => {
      if (idx > 0) bc.appendChild(node("span", "admin-crumb-sep", "/"));
      const btn = node(
        "button",
        `admin-crumb-btn${idx === state.breadcrumbs.length - 1 ? " is-current" : ""}`,
        crumb.name
      );
      btn.type = "button";
      btn.addEventListener("click", () => {
        if (idx < state.breadcrumbs.length - 1) openFolder(crumb.id);
      });
      bc.appendChild(btn);
    });

    const q = state.filterQuery.trim().toLowerCase();
    const visibleFolders = q
      ? state.folders.filter(
          (f) => f.name.toLowerCase().includes(q) || (f.description || "").toLowerCase().includes(q)
        )
      : state.folders;
    const visibleFiles = q
      ? state.files.filter(
          (f) => f.name.toLowerCase().includes(q) || (f.description || "").toLowerCase().includes(q)
        )
      : state.files;

    // Folders Grid
    el("folderCountLabel").textContent = String(visibleFolders.length);
    const fGrid = el("foldersGrid");
    fGrid.replaceChildren();

    if (visibleFolders.length === 0) {
      fGrid.appendChild(
        node(
          "div",
          "admin-empty",
          state.currentFolderId === null && !isSuper
            ? "No main folders have been assigned to your account yet. Ask a Super Admin to grant access."
            : "No subfolders found here."
        )
      );
    } else {
      visibleFolders.forEach((folder) => {
        const card = node("div", "admin-folder-card");
        card.setAttribute("role", "button");
        card.tabIndex = 0;
        card.setAttribute("aria-label", `Open folder ${folder.name}`);

        const triggerOpen = () => {
          card.classList.add("is-opening");
          openFolder(folder.id);
        };

        card.addEventListener("click", (e) => {
          if (e.target.closest(".admin-item-actions")) return;
          triggerOpen();
        });
        card.addEventListener("keydown", (e) => {
          if (e.target !== card) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            triggerOpen();
          }
        });
        card.addEventListener("pointerenter", () => prefetchFolder(folder.id), { passive: true });
        card.addEventListener("touchstart", () => prefetchFolder(folder.id), { passive: true });

        const info = node("div", "admin-folder-open-btn");
        info.appendChild(node("span", "admin-folder-name", folder.name));
        if (folder.description) {
          info.appendChild(node("span", "admin-folder-desc", folder.description));
        }
        const meta = node("div", "admin-folder-meta");
        if (folder.isSpecial) {
          meta.appendChild(node("span", "admin-tag-pill is-crimson", "Special"));
        } else if (folder.isTopLevel) {
          meta.appendChild(node("span", "admin-tag-pill", "Main Folder"));
        } else if (!isSuper && folder.owned) {
          meta.appendChild(node("span", "admin-tag-pill is-crimson", "Yours"));
        }
        if (meta.childNodes.length > 0) info.appendChild(meta);
        card.appendChild(info);

        // Move is available on EVERY subfolder inside granted main folders (never on top-level main folders).
        // Edit and Trash remain restricted to Super Admins or subfolders created by this admin.
        const canMoveThisFolder = isSuper || state.currentFolderId !== null;
        const canManageThisFolder = isSuper || (state.currentFolderId !== null && Boolean(folder.owned));
        if (canMoveThisFolder || canManageThisFolder) {
          const actions = node("div", "admin-item-actions");
          if (canManageThisFolder) {
            const renameBtn = node("button", "admin-btn admin-btn-ghost admin-btn-sm", "Edit");
            renameBtn.type = "button";
            renameBtn.addEventListener("click", (e) => {
              e.stopPropagation();
              openRenameModal("folder", folder);
            });
            actions.appendChild(renameBtn);
          }

          if (canMoveThisFolder) {
            const moveBtn = node("button", "admin-btn admin-btn-ghost admin-btn-sm", "Move");
            moveBtn.type = "button";
            moveBtn.addEventListener("click", (e) => {
              e.stopPropagation();
              openMoveModal("folder", folder);
            });
            actions.appendChild(moveBtn);
          }

          if (canManageThisFolder) {
            const delBtn = node("button", "admin-btn admin-btn-ghost admin-btn-sm", "Trash");
            delBtn.type = "button";
            delBtn.addEventListener("click", (e) => {
              e.stopPropagation();
              openTrashModal("folder", folder);
            });
            actions.appendChild(delBtn);
          }
          card.appendChild(actions);
        }
        fGrid.appendChild(card);
      });
    }

    // Files Section
    const filesSection = el("filesSection");
    filesSection.hidden = !state.currentFolderId && visibleFiles.length === 0;
    el("fileCountLabel").textContent = String(visibleFiles.length);
    const fList = el("filesList");
    fList.replaceChildren();

    if (state.currentFolderId && visibleFiles.length === 0) {
      fList.appendChild(node("div", "admin-empty", "No files in this folder yet."));
    } else {
      visibleFiles.forEach((file) => {
        const isSuperUser = state.user && state.user.role === "super_admin";
        const canManageThisFile = isSuperUser || Boolean(file.owned);
        const isSelected = state.selectedFileIds.has(file.id);

        const row = node("div", `admin-file-row${isSelected ? " is-selected" : ""}`);
        row.dataset.fileId = file.id;

        // Long-press (450ms click-hold OR touch-hold) opens File Actions popup & enables multi-select!
        let holdTimer = null;
        let startX = 0;
        let startY = 0;
        let suppressClick = false;

        const clearHold = () => {
          if (holdTimer) {
            clearTimeout(holdTimer);
            holdTimer = null;
          }
        };

        row.addEventListener("pointerdown", (e) => {
          if (e.button && e.button !== 0) return;
          if (e.target.closest(".admin-item-actions")) return;
          startX = e.clientX;
          startY = e.clientY;
          clearHold();
          holdTimer = setTimeout(() => {
            holdTimer = null;
            suppressClick = true;
            if (navigator.vibrate) {
              try { navigator.vibrate(18); } catch {}
            }
            state.selectMode = true;
            state.selectedFileIds.add(file.id);
            renderSelectionBar();
            renderDriveView();
            openFileActionsPopup();
          }, 450);
        });
        row.addEventListener("pointermove", (e) => {
          if (holdTimer && (Math.abs(e.clientX - startX) > 10 || Math.abs(e.clientY - startY) > 10)) {
            clearHold();
          }
        });
        row.addEventListener("pointerup", clearHold);
        row.addEventListener("pointercancel", clearHold);
        row.addEventListener("pointerleave", clearHold);
        row.addEventListener("contextmenu", (e) => {
          if (!e.target.closest("a")) {
            e.preventDefault();
          }
        });

        const main = node("button", "admin-file-main admin-file-open-link");
        main.type = "button";
        main.addEventListener("click", (e) => {
          if (suppressClick) {
            suppressClick = false;
            e.preventDefault();
            return;
          }
          if (state.selectMode) {
            if (state.selectedFileIds.has(file.id)) state.selectedFileIds.delete(file.id);
            else state.selectedFileIds.add(file.id);
            if (state.selectedFileIds.size === 0) state.selectMode = false;
            renderSelectionBar();
            renderDriveView();
            return;
          }
          openFilePreview(file);
        });

        if (state.selectMode) {
          main.appendChild(node("span", "admin-file-check", isSelected ? "✓" : ""));
        }

        main.appendChild(node("span", "admin-tag-pill is-crimson", file.format || "FILE"));
        const info = node("div", "admin-file-info");
        info.appendChild(node("div", "admin-file-name", file.name));
        const metaParts = [file.size || "", formatDate(file.updatedAt), !isSuperUser && file.owned ? "Yours" : ""].filter(Boolean);
        info.appendChild(node("div", "admin-file-meta", metaParts.join(" · ")));
        main.appendChild(info);
        row.appendChild(main);

        if (!state.selectMode) {
          const actions = node("div", "admin-item-actions");
          const previewBtn = node("button", "admin-btn admin-btn-primary admin-btn-sm", "Preview");
          previewBtn.type = "button";
          previewBtn.addEventListener("click", () => openFilePreview(file));
          actions.appendChild(previewBtn);

          const safeUrl = safeHttpsUrl(file.url);
          if (safeUrl) {
            const viewLink = node("a", "admin-btn admin-btn-outline admin-btn-sm", "Drive");
            viewLink.href = safeUrl;
            viewLink.target = "_blank";
            viewLink.rel = "noopener noreferrer";
            actions.appendChild(viewLink);
          }

          if (canManageThisFile) {
            const renameBtn = node("button", "admin-btn admin-btn-ghost admin-btn-sm", "Rename");
            renameBtn.type = "button";
            renameBtn.addEventListener("click", () => openRenameModal("file", file));
            actions.appendChild(renameBtn);
          }

          // Move is available for EVERY file inside granted main folders (organizing between permitted folders).
          const moveBtn = node("button", "admin-btn admin-btn-ghost admin-btn-sm", "Move");
          moveBtn.type = "button";
          moveBtn.addEventListener("click", () => openMoveModal("file", file));
          actions.appendChild(moveBtn);

          if (canManageThisFile) {
            const delBtn = node("button", "admin-btn admin-btn-ghost admin-btn-sm", "Trash");
            delBtn.type = "button";
            delBtn.addEventListener("click", () => openTrashModal("file", file));
            actions.appendChild(delBtn);
          }
          row.appendChild(actions);
        }

        fList.appendChild(row);
      });
    }
    renderSelectionBar();
  }

  /* ---------- Multi-Select File Operations & Long-Press Popup ---------- */
  function getSelectedFileObjects() {
    return (state.files || []).filter((f) => state.selectedFileIds.has(f.id));
  }

  function clearFileSelection() {
    state.selectedFileIds.clear();
    state.selectMode = false;
    renderSelectionBar();
    renderDriveView();
  }

  function renderSelectionBar() {
    const bar = el("selectionActionBar");
    if (!bar) return;
    const count = state.selectedFileIds.size;
    if (!state.selectMode || count === 0) {
      bar.hidden = true;
      return;
    }
    const items = getSelectedFileObjects();
    const isSuperUser = state.user && state.user.role === "super_admin";
    const canManageAll = isSuperUser || items.every((f) => Boolean(f.owned));
    bar.hidden = false;
    el("selectionCountText").textContent = `${count} selected`;
    el("selRenameBtn").hidden = count !== 1 || !canManageAll;
    el("selDeleteBtn").hidden = !canManageAll;
    const selectableCount = (state.files || []).length;
    el("selSelectAllBtn").textContent = count >= selectableCount && selectableCount > 0 ? "None" : "All";
  }

  function openFileActionsPopup() {
    const items = getSelectedFileObjects();
    if (items.length === 0) return;
    const isSuperUser = state.user && state.user.role === "super_admin";
    const canManageAll = isSuperUser || items.every((f) => Boolean(f.owned));
    el("fileActionsTitle").textContent =
      items.length === 1 ? "File Actions" : `${items.length} Files Selected`;
    el("fileActionsSub").textContent =
      items.length === 1 ? items[0].name : `Choose an action for ${items.length} selected files.`;
    el("sheetRenameBtn").hidden = items.length !== 1 || !canManageAll;
    el("sheetDeleteBtn").hidden = !canManageAll;
    openModal("fileActionsModal");
  }

  function startBatchMoveSelected() {
    const items = getSelectedFileObjects();
    if (items.length === 0) return;
    closeModal("fileActionsModal");
    state.moveTarget = null;
    state.moveTargets = items.map((f) => ({ itemType: "file", ...f }));
    el("moveModalSub").textContent = `Choose permitted destination folder for ${items.length} file${items.length === 1 ? "" : "s"}:`;
    openModal("moveModal");
    loadMoveFolder(null);
  }

  function startBatchDeleteSelected() {
    const items = getSelectedFileObjects();
    if (items.length === 0) return;
    closeModal("fileActionsModal");
    state.trashTarget = null;
    state.trashTargets = items.map((f) => ({ itemType: "file", ...f }));
    el("trashModalMessage").textContent =
      items.length === 1
        ? `Move file "${items[0].name}" to Google Drive Trash? You can restore it within 30 days.`
        : `Move ${items.length} selected files to Google Drive Trash? You can restore them within 30 days.`;
    openModal("trashModal");
  }

  function startRenameSelected() {
    const items = getSelectedFileObjects();
    if (items.length !== 1) return;
    closeModal("fileActionsModal");
    openRenameModal("file", items[0]);
  }

  el("sheetMoveBtn").addEventListener("click", startBatchMoveSelected);
  el("sheetRenameBtn").addEventListener("click", startRenameSelected);
  el("sheetDeleteBtn").addEventListener("click", startBatchDeleteSelected);
  el("sheetMultiSelectBtn").addEventListener("click", () => {
    closeModal("fileActionsModal");
    showToast("Tap any file to select or unselect it.");
  });

  el("selMoveBtn").addEventListener("click", startBatchMoveSelected);
  el("selRenameBtn").addEventListener("click", startRenameSelected);
  el("selDeleteBtn").addEventListener("click", startBatchDeleteSelected);
  el("selCancelBtn").addEventListener("click", clearFileSelection);
  el("selSelectAllBtn").addEventListener("click", () => {
    const selectable = state.files || [];
    const allSelected = selectable.length > 0 && selectable.every((f) => state.selectedFileIds.has(f.id));
    if (allSelected) {
      state.selectedFileIds.clear();
      state.selectMode = false;
    } else {
      state.selectMode = true;
      selectable.forEach((f) => state.selectedFileIds.add(f.id));
    }
    renderSelectionBar();
    renderDriveView();
  });

  el("driveFilterInput").addEventListener("input", (e) => {
    state.filterQuery = e.target.value || "";
    renderDriveView();
  });

  el("driveRefreshBtn").addEventListener("click", () => {
    invalidateFolderCache(state.currentFolderId || ROOT_CACHE_KEY);
    if (state.currentFolderId) openFolder(state.currentFolderId, { force: true });
    else loadRootFolders({ force: true });
  });

  /* ---------- Super Admin: Clone Branch Folder Structure (no .gs changes!) ---------- */
  let cloneRunning = false;

  el("cloneStructureBtn").addEventListener("click", () => {
    const select = el("cloneSourceSelect");
    select.replaceChildren();
    const candidates = state.rootFolders.filter((f) => !f.isSpecial);
    const list = candidates.length > 0 ? candidates : state.rootFolders;
    list.forEach((f) => {
      const opt = document.createElement("option");
      opt.value = f.id;
      opt.textContent = f.name;
      if (f.name.trim().toUpperCase() === "CSE") opt.selected = true;
      select.appendChild(opt);
    });
    el("cloneTargetsInput").value = "IT, AEIE, CE, EE, ECE";
    el("cloneProgressBox").hidden = true;
    el("cloneProgressBox").textContent = "";
    openModal("cloneModal");
  });

  function setCloneProgress(msg) {
    const box = el("cloneProgressBox");
    box.textContent = msg;
    box.hidden = !msg;
  }

  async function ensureChildFolderClient(parentId, existingMap, name, description, stats) {
    const key = name.trim().toLowerCase();
    if (existingMap.has(key)) {
      stats.skipped += 1;
      return existingMap.get(key);
    }
    const created = await api("/api/admin/folders", {
      method: "POST",
      body: { parentId, name: name.trim(), description: (description || "").trim() },
    });
    stats.created += 1;
    existingMap.set(key, created.folder);
    return created.folder;
  }

  async function mirrorFolderTreeClient(sourceId, targetId, depth, maxDepth, stats, label) {
    if (depth > maxDepth) return;
    const [srcData, dstData] = await Promise.all([
      api(`/api/admin/folders?id=${encodeURIComponent(sourceId)}`),
      api(`/api/admin/folders?id=${encodeURIComponent(targetId)}`),
    ]);
    const existingMap = new Map();
    (dstData.folders || []).forEach((f) => {
      existingMap.set(f.name.trim().toLowerCase(), f);
    });

    const children = srcData.folders || [];
    for (const srcSub of children) {
      setCloneProgress(
        `Syncing ${label} → ${srcSub.name} (${stats.created} created, ${stats.skipped} skipped)…`
      );
      const dstSub = await ensureChildFolderClient(
        targetId,
        existingMap,
        srcSub.name,
        srcSub.description || "",
        stats
      );
      if (depth < maxDepth) {
        await mirrorFolderTreeClient(
          srcSub.id,
          dstSub.id,
          depth + 1,
          maxDepth,
          stats,
          `${label} / ${srcSub.name}`
        );
      }
    }
  }

  el("cloneModalForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (cloneRunning) return;
    const sourceId = el("cloneSourceSelect").value;
    const sourceName =
      (el("cloneSourceSelect").selectedOptions[0] &&
        el("cloneSourceSelect").selectedOptions[0].textContent) ||
      "CSE";
    const targets = el("cloneTargetsInput")
      .value.split(",")
      .map((s) => s.trim())
      .filter((s) => s && s.toLowerCase() !== sourceName.trim().toLowerCase());

    if (!sourceId || targets.length === 0) {
      setCloneProgress("Enter at least one target branch name different from the source folder.");
      return;
    }

    const maxDepth = el("cloneAllDepthsCheck").checked ? 6 : 1;
    const btn = el("cloneStartBtn");
    cloneRunning = true;
    btn.disabled = true;
    const stats = { created: 0, skipped: 0 };

    try {
      const rootInfo = await api("/api/admin/folders/root");
      const rootId = rootInfo.rootId;
      if (!rootId) throw new Error("Super Admin root ID unavailable.");

      const existingRoot = new Map();
      (rootInfo.folders || []).forEach((f) => {
        existingRoot.set(f.name.trim().toLowerCase(), f);
      });

      for (const branch of targets) {
        setCloneProgress(`Preparing branch ${branch} (${stats.created} created, ${stats.skipped} skipped)…`);
        const branchFolder = await ensureChildFolderClient(rootId, existingRoot, branch, "", stats);
        await mirrorFolderTreeClient(sourceId, branchFolder.id, 1, maxDepth, stats, branch);
      }

      setCloneProgress(
        `Done! Synced ${targets.join(", ")} from ${sourceName}. Created ${stats.created} folder(s), skipped ${stats.skipped} existing.`
      );
      showToast(`Created ${stats.created} folders across ${targets.length} branch(es)!`);
      await loadRootFolders();
    } catch (err) {
      setCloneProgress(`Stopped: ${err.message || "Error occurred."} (${stats.created} created so far — safe to re-run!)`);
      showToast(err.message || "Clone failed.", true);
    } finally {
      cloneRunning = false;
      btn.disabled = false;
    }
  });

  /* ---------- Create / Rename Folder & File ---------- */
  el("newFolderBtn").addEventListener("click", () => {
    state.folderModalMode = "create";
    state.folderModalTarget = null;
    el("folderModalTitle").textContent = "Create New Folder";
    el("folderModalName").value = "";
    el("folderModalDesc").value = "";
    el("folderModalDescWrap").hidden = false;
    el("folderModalSubmit").textContent = "Create Folder";
    openModal("folderModal");
    el("folderModalName").focus();
  });

  function openRenameModal(itemType, item) {
    state.folderModalMode = "rename";
    state.folderModalTarget = { itemType, ...item };
    el("folderModalTitle").textContent = itemType === "folder" ? "Edit Folder" : "Rename File";
    el("folderModalName").value = item.name || "";
    el("folderModalDesc").value = item.description || "";
    el("folderModalDescWrap").hidden = itemType !== "folder";
    el("folderModalSubmit").textContent = "Save Changes";
    openModal("folderModal");
    el("folderModalName").focus();
  }

  el("folderModalForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = el("folderModalName").value.trim();
    const description = el("folderModalDesc").value.trim();
    if (!name) return;

    const btn = el("folderModalSubmit");
    btn.disabled = true;
    try {
      if (state.folderModalMode === "create") {
        let parentId = state.currentFolderId;
        if (!parentId && state.user.role === "super_admin") {
          const rootInfo = await api("/api/admin/folders/root");
          parentId = rootInfo.rootId;
        }
        await api("/api/admin/folders", {
          method: "POST",
          body: { parentId, name, description },
        });
        showToast(`Created folder "${name}".`);
      } else {
        const target = state.folderModalTarget;
        const body = { itemType: target.itemType, name };
        if (target.itemType === "folder") body.description = description;
        await api(`/api/admin/items/${encodeURIComponent(target.id)}`, {
          method: "PATCH",
          body,
        });
        showToast(`Updated "${name}".`);
      }
      closeModal("folderModal");
      invalidateFolderCache(state.currentFolderId || ROOT_CACHE_KEY);
      if (state.currentFolderId) await openFolder(state.currentFolderId, { force: true });
      else await loadRootFolders({ force: true });
    } catch (err) {
      showToast(err.message || "Operation failed.", true);
    } finally {
      btn.disabled = false;
    }
  });

  /* ---------- Trash Confirmation (Single or Multi-Select Batch) ---------- */
  function openTrashModal(itemType, item) {
    state.trashTargets = null;
    state.trashTarget = { itemType, ...item };
    el("trashModalMessage").textContent = `Move ${itemType} "${item.name}" to Google Drive Trash? You can restore it from Drive Trash within 30 days.`;
    openModal("trashModal");
  }

  el("trashConfirmBtn").addEventListener("click", async () => {
    const batch = state.trashTargets && state.trashTargets.length > 0 ? state.trashTargets : state.trashTarget ? [state.trashTarget] : [];
    if (batch.length === 0) return;
    const btn = el("trashConfirmBtn");
    btn.disabled = true;
    try {
      const results = await Promise.allSettled(
        batch.map((t) =>
          api(`/api/admin/items/${encodeURIComponent(t.id)}?type=${encodeURIComponent(t.itemType)}`, {
            method: "DELETE",
          })
        )
      );
      const okCount = results.filter((r) => r.status === "fulfilled").length;
      const failErr = results.find((r) => r.status === "rejected");
      closeModal("trashModal");
      state.selectedFileIds.clear();
      state.selectMode = false;
      renderSelectionBar();
      if (okCount === batch.length) {
        showToast(batch.length === 1 ? `Moved "${batch[0].name}" to Trash.` : `Moved ${okCount} files to Trash.`);
      } else {
        showToast(
          `Moved ${okCount}/${batch.length} to Trash${failErr && failErr.reason ? `: ${failErr.reason.message}` : "."}`,
          okCount === 0
        );
      }
      invalidateFolderCache(state.currentFolderId || ROOT_CACHE_KEY);
      if (state.currentFolderId) await openFolder(state.currentFolderId, { force: true });
      else await loadRootFolders({ force: true });
    } catch (err) {
      showToast(err.message || "Failed to trash item.", true);
    } finally {
      btn.disabled = false;
      state.trashTarget = null;
      state.trashTargets = null;
    }
  });

  /* ---------- Move Item Modal (Single or Multi-Select Batch) ---------- */
  async function openMoveModal(itemType, item) {
    state.moveTargets = null;
    state.moveTarget = { itemType, ...item };
    el("moveModalSub").textContent = `Choose destination folder for "${item.name}":`;
    openModal("moveModal");
    await loadMoveFolder(null);
  }

  async function loadMoveFolder(folderId) {
    const list = el("moveFolderList");
    list.replaceChildren(node("div", "admin-empty", "Loading…"));
    const movingFolderIds = new Set(
      (state.moveTargets && state.moveTargets.length > 0
        ? state.moveTargets
        : state.moveTarget
          ? [state.moveTarget]
          : []
      )
        .filter((t) => t && t.itemType === "folder")
        .map((t) => t.id)
    );
    try {
      if (!folderId) {
        const cached = readFolderCache(ROOT_CACHE_KEY);
        const data = cached ? cached.data : await fetchFolderCached(null);
        state.moveCurrentId = state.user.role === "super_admin" ? data.rootId : null;
        state.moveBreadcrumbs = [{ id: null, name: data.rootName || "Root" }];
        state.moveFolders = (data.folders || []).filter((f) => !movingFolderIds.has(f.id));
      } else {
        const cached = readFolderCache(folderId);
        const data = cached ? cached.data : await fetchFolderCached(folderId);
        state.moveCurrentId = folderId;
        state.moveBreadcrumbs = [{ id: null, name: "Start" }, ...(data.breadcrumbs || [])];
        state.moveFolders = (data.folders || []).filter((f) => !movingFolderIds.has(f.id));
      }
      renderMovePicker();
    } catch (err) {
      list.replaceChildren(node("div", "admin-empty", err.message || "Unable to load folders."));
    }
  }

  function renderMovePicker() {
    const bc = el("moveBreadcrumbs");
    bc.replaceChildren();
    state.moveBreadcrumbs.forEach((c, idx) => {
      if (idx > 0) bc.appendChild(node("span", "admin-crumb-sep", "/"));
      const b = node("button", `admin-crumb-btn${idx === state.moveBreadcrumbs.length - 1 ? " is-current" : ""}`, c.name);
      b.type = "button";
      b.addEventListener("click", () => loadMoveFolder(c.id));
      bc.appendChild(b);
    });

    const list = el("moveFolderList");
    list.replaceChildren();
    if (state.moveFolders.length === 0) {
      list.appendChild(node("div", "admin-empty", "No subfolders here. Click 'Move Here' to drop into this folder."));
    } else {
      state.moveFolders.forEach((f) => {
        const b = node("button", "admin-move-item", f.name);
        b.type = "button";
        b.addEventListener("click", () => loadMoveFolder(f.id));
        list.appendChild(b);
      });
    }
    const confirmBtn = el("moveConfirmBtn");
    const isSameFolder = Boolean(
      state.moveCurrentId && state.currentFolderId && state.moveCurrentId === state.currentFolderId
    );
    confirmBtn.disabled = !state.moveCurrentId || isSameFolder;
    confirmBtn.textContent = isSameFolder ? "Already Here" : "Move Here";
  }

  async function runWithConcurrency(items, limit, workerFn) {
    const results = new Array(items.length);
    let nextIdx = 0;
    const runners = [];
    const n = Math.min(Math.max(1, limit), items.length);
    for (let i = 0; i < n; i++) {
      runners.push(
        (async () => {
          while (nextIdx < items.length) {
            const cur = nextIdx++;
            try {
              results[cur] = { status: "fulfilled", value: await workerFn(items[cur], cur) };
            } catch (reason) {
              results[cur] = { status: "rejected", reason };
            }
          }
        })()
      );
    }
    await Promise.all(runners);
    return results;
  }

  el("moveConfirmBtn").addEventListener("click", async () => {
    const batch = state.moveTargets && state.moveTargets.length > 0 ? state.moveTargets : state.moveTarget ? [state.moveTarget] : [];
    const destId = state.moveCurrentId;
    if (batch.length === 0 || !destId) return;
    const btn = el("moveConfirmBtn");
    btn.disabled = true;
    btn.textContent = batch.length > 1 ? `Moving ${batch.length}…` : "Moving…";
    try {
      const results = await runWithConcurrency(batch, MOVE_CONCURRENCY, (t) =>
        api("/api/admin/items/move", {
          method: "POST",
          body: {
            itemId: t.id,
            itemType: t.itemType,
            targetFolderId: destId,
          },
        })
      );
      const movedIds = new Set();
      results.forEach((r, idx) => {
        if (r && r.status === "fulfilled") movedIds.add(batch[idx].id);
      });
      const okCount = movedIds.size;
      const failErr = results.find((r) => r && r.status === "rejected");
      closeModal("moveModal");
      state.selectedFileIds.clear();
      state.selectMode = false;
      renderSelectionBar();

      // Optimistic removal so moving feels instantaneous!
      if (okCount > 0) {
        state.files = (state.files || []).filter((f) => !movedIds.has(f.id));
        state.folders = (state.folders || []).filter((f) => !movedIds.has(f.id));
        renderDriveView();
      }

      if (okCount === batch.length) {
        showToast(batch.length === 1 ? `Moved "${batch[0].name}".` : `Moved ${okCount} files.`);
      } else {
        showToast(
          `Moved ${okCount}/${batch.length} files${failErr && failErr.reason ? `: ${failErr.reason.message}` : "."}`,
          okCount === 0
        );
      }
      invalidateFolderCache();
      if (state.currentFolderId) {
        fetchFolderCached(state.currentFolderId, { force: true })
          .then((fresh) => {
            if (state.currentFolderId) applyFolderData(state.currentFolderId, fresh);
          })
          .catch(() => {});
      } else {
        fetchFolderCached(null, { force: true })
          .then((fresh) => {
            if (state.currentFolderId === null) applyRootData(fresh);
          })
          .catch(() => {});
      }
    } catch (err) {
      showToast(err.message || "Move failed.", true);
    } finally {
      btn.disabled = false;
      btn.textContent = "Move Here";
      state.moveTarget = null;
      state.moveTargets = null;
    }
  });

  /* ---------- Direct Auto-Compressed Upload (+ Box → Multi-File Review & Editor Screen) ---------- */
  function splitNameAndExt(fileName) {
    const s = String(fileName || "file").trim();
    const m = s.match(/^(.*)\.([a-z0-9]+)$/i);
    if (m && m[1]) return { baseName: m[1], ext: m[2].toLowerCase() };
    return { baseName: s || "file", ext: "" };
  }

  function sanitizeBaseNameClient(raw) {
    return String(raw || "")
      .replace(/[\\/:*?"<>|]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120);
  }

  function closeUploadReviewModal() {
    state.pendingUploads = [];
    closeModal("uploadReviewModal");
  }

  function openUploadReview(rawFiles) {
    if (!state.currentFolderId) {
      showToast("Open a folder first before uploading.", true);
      return;
    }
    const remaining = MAX_BATCH_FILES - state.pendingUploads.length;
    if (remaining <= 0) {
      showToast(`Maximum ${MAX_BATCH_FILES} files per upload batch.`, true);
      return;
    }

    let skippedOversize = 0;
    const accepted = [];
    for (const f of rawFiles) {
      if (!f || f.size <= 0 || f.size > MAX_RAW_SELECT_BYTES) {
        skippedOversize += 1;
        continue;
      }
      if (accepted.length >= remaining) break;
      const { baseName, ext } = splitNameAndExt(f.name);
      accepted.push({
        id: ++pendingUploadSeq,
        file: f,
        baseName,
        ext,
        noteDate: "",
      });
    }

    if (skippedOversize > 0) {
      showToast(`Skipped ${skippedOversize} file(s) over 50 MB raw limit.`, true);
    }
    if (rawFiles.length - skippedOversize > remaining) {
      showToast(`Max ${MAX_BATCH_FILES} files per batch — added first ${remaining}.`, false);
    }
    if (accepted.length === 0) return;

    state.pendingUploads.push(...accepted);
    renderUploadReviewList();
    openModal("uploadReviewModal");
  }

  function renderUploadReviewList() {
    const listEl = el("uploadReviewList");
    const targetLabel = el("uploadReviewTargetLabel");
    const startBtn = el("uploadReviewStartBtn");
    const addMoreBtn = el("uploadReviewAddMoreBtn");

    const curCrumb = state.breadcrumbs[state.breadcrumbs.length - 1];
    if (targetLabel) targetLabel.textContent = curCrumb ? `Into: ${curCrumb.name}` : "Current Folder";
    if (addMoreBtn) addMoreBtn.disabled = state.pendingUploads.length >= MAX_BATCH_FILES;

    listEl.replaceChildren();
    if (state.pendingUploads.length === 0) {
      closeUploadReviewModal();
      return;
    }

    state.pendingUploads.forEach((entry) => {
      const row = node("div", "admin-review-row");

      const top = node("div", "admin-review-row-top");
      const sizeText = `${formatBytes(entry.file.size)} · ${
        entry.file.size <= TARGET_COMPRESS_BYTES ? "≤ 280 KB (optimal)" : "Sharp compress → KB"
      }`;
      top.appendChild(node("span", "admin-review-meta", sizeText));

      const removeBtn = node("button", "admin-review-remove-btn", "×");
      removeBtn.type = "button";
      removeBtn.setAttribute("aria-label", `Remove ${entry.file.name}`);
      removeBtn.addEventListener("click", () => {
        state.pendingUploads = state.pendingUploads.filter((x) => x.id !== entry.id);
        renderUploadReviewList();
      });
      top.appendChild(removeBtn);
      row.appendChild(top);

      const controls = node("div", "admin-review-controls");

      const nameGroup = node("div", "admin-review-name-group");
      const nameInput = document.createElement("input");
      nameInput.type = "text";
      nameInput.className = "admin-input admin-review-name-input";
      nameInput.value = entry.baseName;
      nameInput.maxLength = 120;
      nameInput.placeholder = "File name";
      nameInput.setAttribute("aria-label", `File name for ${entry.file.name}`);
      nameInput.addEventListener("input", () => {
        entry.baseName = nameInput.value;
      });
      nameGroup.appendChild(nameInput);
      nameGroup.appendChild(node("span", "admin-review-ext", entry.ext ? `.${entry.ext}` : "FILE"));
      controls.appendChild(nameGroup);

      const dateLabel = node("label", "admin-review-date-label", "Date (optional)");
      const dateInput = document.createElement("input");
      dateInput.type = "date";
      dateInput.className = "admin-input admin-review-date-input";
      dateInput.value = entry.noteDate;
      dateInput.setAttribute("aria-label", `Document date for ${entry.file.name}`);
      dateInput.addEventListener("change", () => {
        entry.noteDate = dateInput.value || "";
      });
      dateLabel.appendChild(dateInput);
      controls.appendChild(dateLabel);

      row.appendChild(controls);
      listEl.appendChild(row);
    });

    const n = state.pendingUploads.length;
    startBtn.textContent = `Upload ${n} File${n === 1 ? "" : "s"}`;
    startBtn.disabled = n === 0;
  }

  el("uploadReviewCloseBtn").addEventListener("click", closeUploadReviewModal);
  el("uploadReviewCancelBtn").addEventListener("click", closeUploadReviewModal);
  el("uploadReviewAddMoreBtn").addEventListener("click", () => {
    el("adminFileInput").click();
  });
  el("uploadReviewStartBtn").addEventListener("click", () => {
    if (state.pendingUploads.length === 0) return;
    const prepared = state.pendingUploads.map((entry) => {
      let base = sanitizeBaseNameClient(entry.baseName) || sanitizeBaseNameClient(splitNameAndExt(entry.file.name).baseName) || "note";
      const dateVal = String(entry.noteDate || "").trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateVal) && !base.endsWith(dateVal)) {
        base = `${base}_${dateVal}`;
      }
      const finalName = entry.ext ? `${base}.${entry.ext}` : base;
      const renamedFile =
        finalName === entry.file.name
          ? entry.file
          : new File([entry.file], finalName, {
              type: entry.file.type || "application/octet-stream",
              lastModified: entry.file.lastModified || Date.now(),
            });
      return renamedFile;
    });
    closeUploadReviewModal();
    queueAdminUploads(prepared);
  });

  el("adminFileInput").addEventListener("change", (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (files.length > 0) openUploadReview(files);
  });

  const dropZone = el("adminDropZone");
  dropZone.addEventListener("click", () => {
    if (!state.currentFolderId) return;
    el("adminFileInput").click();
  });
  dropZone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (state.currentFolderId) el("adminFileInput").click();
    }
  });
  ["dragenter", "dragover"].forEach((evt) => {
    dropZone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropZone.classList.add("is-dragover");
    });
  });
  ["dragleave", "drop"].forEach((evt) => {
    dropZone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropZone.classList.remove("is-dragover");
    });
  });
  dropZone.addEventListener("drop", (e) => {
    const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
    if (files.length > 0 && state.currentFolderId) openUploadReview(files);
  });

  /* ---------- Strict Adaptive Auto-Compression Engine (Target <= 1 MB, Quality Retained <= 10 MB) ---------- */
  const loadedScripts = new Map();
  function loadExternalScript(url) {
    if (loadedScripts.has(url)) return loadedScripts.get(url);
    const p = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = url;
      s.async = true;
      s.crossOrigin = "anonymous";
      s.onload = () => resolve();
      s.onerror = () => reject(new Error(`Failed to load compression library (${url}).`));
      document.head.appendChild(s);
    });
    loadedScripts.set(url, p);
    return p;
  }

  function getFileExt(name) {
    const m = String(name || "").match(/\.([a-z0-9]+)$/i);
    return m ? m[1].toLowerCase() : "";
  }

  function replaceFileExt(name, nextExt) {
    const base = String(name || "file").replace(/\.[a-z0-9]+$/i, "") || "file";
    return `${base}.${nextExt}`;
  }

  function canvasToBlob(canvas, mime, quality) {
    return new Promise((resolve) => {
      try {
        canvas.toBlob((b) => resolve(b || null), mime, quality);
      } catch {
        resolve(null);
      }
    });
  }

  function decodeBitmapFromBlob(blob) {
    if (typeof createImageBitmap === "function") {
      return createImageBitmap(blob).catch(() => decodeImgElement(blob));
    }
    return decodeImgElement(blob);
  }

  function decodeImgElement(blob) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Could not decode image."));
      };
      img.src = url;
    });
  }

  function drawScaledToCanvas(source, maxEdge) {
    const w = source.width || source.naturalWidth || 1;
    const h = source.height || source.naturalHeight || 1;
    const longest = Math.max(w, h);
    const scale = longest > maxEdge ? maxEdge / longest : 1;
    const outW = Math.max(1, Math.round(w * scale));
    const outH = Math.max(1, Math.round(h * scale));
    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (ctx) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, outW, outH);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(source, 0, 0, outW, outH);
    }
    return canvas;
  }

  function formatSavings(origBytes, nextBytes, note) {
    if (nextBytes >= origBytes) return `Kept original (${formatBytes(origBytes)})`;
    const pct = Math.max(1, Math.round((1 - nextBytes / origBytes) * 100));
    return `${formatBytes(origBytes)} → ${formatBytes(nextBytes)} (−${pct}%${note ? ` · ${note}` : ""})`;
  }

  // Detects mostly grayscale/B&W notes or scanned text pages.
  // If detected, applies clean high-contrast grayscale so ink stays crisp while shrinking 35-65% smaller!
  function enhanceGrayscaleDocumentIfText(canvas) {
    try {
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return false;
      const w = canvas.width;
      const h = canvas.height;
      const imgData = ctx.getImageData(0, 0, w, h);
      const d = imgData.data;
      const totalPixels = w * h;
      const step = Math.max(1, Math.floor(totalPixels / 1600));
      let sampled = 0;
      let grayCount = 0;
      let brightCount = 0;
      for (let p = 0; p < totalPixels; p += step) {
        const i = p * 4;
        const r = d[i];
        const g = d[i + 1];
        const b = d[i + 2];
        const spread = Math.max(r, g, b) - Math.min(r, g, b);
        if (spread < 20) grayCount += 1;
        if (r + g + b > 540) brightCount += 1;
        sampled += 1;
      }
      // Keep full color intact for diagrams, charts, or colorful photos
      if (sampled === 0 || grayCount / sampled < 0.90 || brightCount / sampled < 0.35) {
        return false;
      }
      for (let i = 0; i < d.length; i += 4) {
        const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        // Mild ink/paper stretch: white paper snaps cleaner, dark ink deepens slightly for sharpness
        let v;
        if (lum > 212) v = 255;
        else if (lum < 58) v = Math.round(lum * 0.65);
        else v = Math.round(((lum - 58) / (212 - 58)) * 235 + 15);
        d[i] = v;
        d[i + 1] = v;
        d[i + 2] = v;
      }
      ctx.putImageData(imgData, 0, 0);
      return true;
    } catch {
      return false;
    }
  }

  function cloneCanvasForScale(source, maxEdge, isGray) {
    const canvas = drawScaledToCanvas(source, maxEdge);
    if (isGray) enhanceGrayscaleDocumentIfText(canvas);
    return canvas;
  }

  async function compressImageAdaptive(file, onStage) {
    const origSize = file.size;
    const ext = getFileExt(file.name);
    const webSafe = ext === "jpg" || ext === "jpeg" || ext === "png" || ext === "webp";
    if (origSize <= TARGET_COMPRESS_BYTES && webSafe) {
      return { file, summary: `Optimal (${formatBytes(origSize)})` };
    }

    onStage("Analyzing image…");
    let source;
    try {
      source = await decodeBitmapFromBlob(file);
    } catch {
      return { file, summary: `Kept original (${formatBytes(origSize)})` };
    }

    // Detect if this is a B&W/text photo once up front
    const probeCanvas = drawScaledToCanvas(source, 480);
    const isGrayDoc = enhanceGrayscaleDocumentIfText(probeCanvas);

    // Multi-step sharp KB ladder (WebP vs JPEG, always keeps whichever is smaller!)
    const steps = [
      { maxEdge: 1920, quality: 0.68 },
      { maxEdge: 1600, quality: 0.58 },
      { maxEdge: 1360, quality: 0.48 },
      { maxEdge: 1180, quality: 0.42 },
      { maxEdge: 1024, quality: 0.36 },
    ];

    let bestBlob = null;
    let bestExt = "webp";
    let bestMime = "image/webp";

    const tryPass = async (step, label) => {
      onStage(`Compressing image (${label})…`);
      const canvas = cloneCanvasForScale(source, step.maxEdge, isGrayDoc);
      const webp = await canvasToBlob(canvas, "image/webp", step.quality);
      const jpg = await canvasToBlob(canvas, "image/jpeg", step.quality);
      const pick =
        webp && (!jpg || webp.size <= jpg.size)
          ? { blob: webp, ext: "webp", mime: "image/webp" }
          : jpg
            ? { blob: jpg, ext: "jpg", mime: "image/jpeg" }
            : null;
      if (pick && (!bestBlob || pick.blob.size < bestBlob.size)) {
        bestBlob = pick.blob;
        bestExt = pick.ext;
        bestMime = pick.mime;
      }
      return pick && pick.blob.size <= TARGET_COMPRESS_BYTES;
    };

    for (const step of steps) {
      if (await tryPass(step, `${step.maxEdge}px q${Math.round(step.quality * 100)}${isGrayDoc ? " · doc" : ""}`)) {
        break;
      }
    }

    if (bestBlob && bestBlob.size < origSize) {
      const outName = replaceFileExt(file.name, bestExt);
      const outFile = new File([bestBlob], outName, { type: bestMime, lastModified: Date.now() });
      const note = outFile.size <= TARGET_COMPRESS_BYTES
        ? `${isGrayDoc ? "sharp doc · " : ""}KB target`
        : outFile.size <= 1024 * 1024
          ? "sharp ≤1 MB"
          : "quality retained ≤10 MB";
      return { file: outFile, summary: formatSavings(origSize, outFile.size, note) };
    }
    return { file, summary: `Optimal (${formatBytes(origSize)})` };
  }

  let pdfWorkerBlobUrl = "";
  async function ensurePdfWorkerBlob() {
    if (pdfWorkerBlobUrl) return pdfWorkerBlobUrl;
    const resp = await fetch(PDFJS_WORKER_URL);
    if (!resp.ok) throw new Error("Could not fetch PDF worker script.");
    const text = await resp.text();
    pdfWorkerBlobUrl = URL.createObjectURL(new Blob([text], { type: "application/javascript" }));
    return pdfWorkerBlobUrl;
  }

  async function compressPdfAdaptive(file, onStage) {
    const origSize = file.size;
    if (origSize <= TARGET_COMPRESS_BYTES) {
      return { file, summary: `Optimal (${formatBytes(origSize)} ≤ 1 MB)` };
    }

    onStage("Loading PDF compressor…");
    await Promise.all([loadExternalScript(PDFJS_URL), loadExternalScript(PDFLIB_URL)]);
    if (!window.pdfjsLib || !window.PDFLib) {
      return { file, summary: `Compressor unavailable (${formatBytes(origSize)})` };
    }
    try {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = await ensurePdfWorkerBlob();
    } catch {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
    }

    const origBytes = new Uint8Array(await file.arrayBuffer());

    // Pass 0: Fast lossless structural repack via pdf-lib (preserves selectable vector text!)
    let bestBytes = origBytes;
    let bestNote = "original";
    try {
      onStage("Optimizing PDF structure…");
      const srcDoc = await window.PDFLib.PDFDocument.load(origBytes, { ignoreEncryption: true });
      const repacked = await srcDoc.save({ useObjectStreams: true });
      if (repacked && repacked.byteLength < bestBytes.byteLength) {
        bestBytes = repacked;
        bestNote = repacked.byteLength <= TARGET_COMPRESS_BYTES ? "lossless ≤1 MB" : "lossless";
      }
      if (bestBytes.byteLength <= TARGET_COMPRESS_BYTES) {
        const out = new File([bestBytes], file.name, { type: "application/pdf", lastModified: Date.now() });
        return { file: out, summary: formatSavings(origSize, out.size, bestNote) };
      }
    } catch {
      // Encrypted/exotic PDF structure — proceed to render-compression
    }

    // Pass 1+: Adaptive DPI/quality page compression targeting <= 1 MB (or quality-retained <= 10 MB for big PDFs)
    const pdfDoc = await window.pdfjsLib.getDocument({ data: origBytes.slice() }).promise;
    const pageCount = pdfDoc.numPages || 1;

    // Smart KB budget: ~45 KB/page (floor 300 KB, hard cap 10 MB) so MB scans shrink sharply into KBs!
    const smartTargetBytes = Math.min(
      HARD_MAX_UPLOAD_BYTES,
      Math.max(300 * 1024, pageCount * TARGET_PDF_PER_PAGE_BYTES)
    );

    const profiles =
      pageCount <= 15
        ? [
            { scale: 1.45, quality: 0.56, label: "balanced KB" },
            { scale: 1.22, quality: 0.46, label: "compact KB" },
            { scale: 1.05, quality: 0.38, label: "ultra KB" },
          ]
        : [
            { scale: 1.25, quality: 0.48, label: "compact KB" },
            { scale: 1.05, quality: 0.40, label: "sharp KB" },
            { scale: 0.92, quality: 0.34, label: "ultra KB" },
          ];

    for (const prof of profiles) {
      const outDoc = await window.PDFLib.PDFDocument.create();
      let grayPages = 0;
      for (let p = 1; p <= pageCount; p++) {
        onStage(`Compressing PDF page ${p}/${pageCount} (${prof.label})…`);
        const page = await pdfDoc.getPage(p);
        const vp = page.getViewport({ scale: prof.scale });
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(vp.width));
        canvas.height = Math.max(1, Math.round(vp.height));
        const ctx = canvas.getContext("2d", { alpha: false });
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;

        // Auto-enhance B&W text/scanned pages into crisp high-contrast grayscale (35-65% smaller!)
        if (enhanceGrayscaleDocumentIfText(canvas)) grayPages += 1;

        const jpgBlob = await canvasToBlob(canvas, "image/jpeg", prof.quality);
        if (!jpgBlob) continue;
        const jpgBytes = new Uint8Array(await jpgBlob.arrayBuffer());
        const embedded = await outDoc.embedJpg(jpgBytes);
        const baseVp = page.getViewport({ scale: 1 });
        const outPage = outDoc.addPage([baseVp.width, baseVp.height]);
        outPage.drawImage(embedded, { x: 0, y: 0, width: baseVp.width, height: baseVp.height });
      }

      const candidate = await outDoc.save({ useObjectStreams: true });
      if (candidate && candidate.byteLength < bestBytes.byteLength) {
        bestBytes = candidate;
        bestNote =
          candidate.byteLength <= 1024 * 1024
            ? `sharp KB${grayPages ? " · doc" : ""}`
            : candidate.byteLength <= HARD_MAX_UPLOAD_BYTES
              ? "quality retained ≤10 MB"
              : "compressed";
      }
      if (bestBytes.byteLength <= smartTargetBytes) {
        break;
      }
    }

    if (bestBytes !== origBytes && bestBytes.byteLength < origSize) {
      const out = new File([bestBytes], file.name, { type: "application/pdf", lastModified: Date.now() });
      return { file: out, summary: formatSavings(origSize, out.size, bestNote) };
    }
    return { file, summary: `Kept original (${formatBytes(origSize)})` };
  }

  async function compressOfficeZipAdaptive(file, onStage) {
    const origSize = file.size;
    if (origSize <= TARGET_COMPRESS_BYTES) {
      return { file, summary: `Optimal (${formatBytes(origSize)} ≤ 1 MB)` };
    }

    onStage("Loading document compressor…");
    await loadExternalScript(JSZIP_URL);
    if (!window.JSZip) {
      return { file, summary: `Compressor unavailable (${formatBytes(origSize)})` };
    }

    onStage("Optimizing embedded media…");
    const zip = await window.JSZip.loadAsync(await file.arrayBuffer());
    const entries = Object.keys(zip.files);
    const maxEdge = origSize > 5 * 1024 * 1024 ? 1220 : 1480;
    const jpgQuality = origSize > 5 * 1024 * 1024 ? 0.46 : 0.54;

    let compressedCount = 0;
    for (const entryPath of entries) {
      const entry = zip.files[entryPath];
      if (!entry || entry.dir) continue;
      const lower = entryPath.toLowerCase();
      const isJpg = /\.(jpe?g)$/.test(lower);
      const isPng = /\.png$/.test(lower);
      if (!isJpg && !isPng) continue;

      const raw = await entry.async("uint8array");
      if (raw.byteLength < 25 * 1024) continue; // optimize images >= 25 KB too!

      try {
        const origMime = isJpg ? "image/jpeg" : "image/png";
        const src = await decodeBitmapFromBlob(new Blob([raw], { type: origMime }));
        const canvas = drawScaledToCanvas(src, maxEdge);
        if (isJpg) enhanceGrayscaleDocumentIfText(canvas);
        // Preserve EXACT original format & filename inside Office XML so zero corruption ever occurs!
        const nextBlob = await canvasToBlob(canvas, origMime, isJpg ? jpgQuality : undefined);
        if (nextBlob && nextBlob.size < raw.byteLength) {
          zip.file(entryPath, await nextBlob.arrayBuffer(), { compression: "DEFLATE", compressionOptions: { level: 9 } });
          compressedCount += 1;
        }
      } catch {
        // Leave individual unreadable media untouched
      }
    }

    onStage("Repacking document (DEFLATE-9)…");
    const packed = await zip.generateAsync({
      type: "blob",
      compression: "DEFLATE",
      compressionOptions: { level: 9 },
      mimeType: file.type || "application/octet-stream",
    });

    if (packed && packed.size < origSize) {
      const out = new File([packed], file.name, { type: file.type || "application/octet-stream", lastModified: Date.now() });
      const note =
        out.size <= TARGET_COMPRESS_BYTES
          ? "≤1 MB target"
          : `quality retained ≤10 MB${compressedCount ? `, ${compressedCount} img` : ""}`;
      return { file: out, summary: formatSavings(origSize, out.size, note) };
    }
    return { file, summary: `Optimal (${formatBytes(origSize)})` };
  }

  async function compressTextAdaptive(file) {
    if (file.size <= TARGET_COMPRESS_BYTES) {
      return { file, summary: `Optimal (${formatBytes(file.size)} ≤ 1 MB)` };
    }
    const text = await file.text();
    const compact = text.replace(/\r\n/g, "\n").replace(/[ \t]+$/gm, "").replace(/\n{4,}/g, "\n\n\n");
    const blob = new Blob([compact], { type: file.type || "text/plain" });
    if (blob.size < file.size) {
      const out = new File([blob], file.name, { type: file.type || "text/plain", lastModified: Date.now() });
      return { file: out, summary: formatSavings(file.size, out.size, out.size <= TARGET_COMPRESS_BYTES ? "≤1 MB target" : "trimmed") };
    }
    return { file, summary: `Optimal (${formatBytes(file.size)})` };
  }

  async function autoCompressFile(file, onStage) {
    const ext = getFileExt(file.name);
    if (IMAGE_EXTS.has(ext)) return compressImageAdaptive(file, onStage);
    if (ext === "pdf") return compressPdfAdaptive(file, onStage);
    if (OFFICE_ZIP_EXTS.has(ext)) return compressOfficeZipAdaptive(file, onStage);
    if (TEXT_EXTS.has(ext)) return compressTextAdaptive(file);
    return {
      file,
      summary: file.size <= TARGET_COMPRESS_BYTES ? `Optimal (${formatBytes(file.size)} ≤ 1 MB)` : `Original (${formatBytes(file.size)})`,
    };
  }

  async function queueAdminUploads(rawFiles) {
    if (!state.currentFolderId) {
      showToast("Open a folder first before uploading.", true);
      return;
    }
    const batch = rawFiles.slice(0, MAX_BATCH_FILES);
    if (rawFiles.length > MAX_BATCH_FILES) {
      showToast(`Uploading first ${MAX_BATCH_FILES} files at once.`, false);
    }

    const queueEl = el("adminUploadQueue");
    queueEl.hidden = false;
    const targetFolderId = state.currentFolderId;
    let uploadedAny = false;

    // Create all progress cards upfront, then run compression + direct-to-Drive upload in parallel!
    const cards = batch.map((rawFile) => {
      const card = node("div", "admin-upload-item");
      const top = node("div", "admin-upload-item-top");
      const nameEl = node("span", "admin-upload-name", rawFile.name);
      top.appendChild(nameEl);
      const statusEl = node("span", "admin-file-meta", "Queued…");
      top.appendChild(statusEl);
      const track = node("div", "admin-progress-track");
      const bar = node("div", "admin-progress-bar");
      track.appendChild(bar);
      card.appendChild(top);
      card.appendChild(track);
      queueEl.prepend(card);
      return { rawFile, nameEl, statusEl, bar };
    });

    await runWithConcurrency(cards, UPLOAD_CONCURRENCY, async ({ rawFile, nameEl, statusEl, bar }) => {
      if (rawFile.size <= 0 || rawFile.size > MAX_RAW_SELECT_BYTES) {
        statusEl.textContent = "Skipped (raw max 50 MB)";
        return;
      }

      try {
        // Strict Adaptive Auto-Compression (targets <= 1 MB, falls back smoothly up to <= 10 MB)
        const result = await autoCompressFile(rawFile, (stageMsg) => {
          statusEl.textContent = stageMsg;
        });
        const fileToUpload = result.file;
        nameEl.textContent = fileToUpload.name;

        if (fileToUpload.size > HARD_MAX_UPLOAD_BYTES) {
          throw new Error(
            `Still ${formatBytes(fileToUpload.size)} after auto-compression (strict max 10 MB). Split this file first.`
          );
        }

        statusEl.textContent = `${result.summary} · Starting upload…`;

        const init = await api("/api/admin/upload-init", {
          method: "POST",
          body: {
            folderId: targetFolderId,
            fileName: fileToUpload.name,
            mimeType: fileToUpload.type || "application/octet-stream",
            fileSize: fileToUpload.size,
          },
        });

        const driveResp = await uploadViaResumableXhr(init.uploadUrl, fileToUpload, init.mimeType, (pct) => {
          bar.style.width = `${pct}%`;
          statusEl.textContent = `${result.summary} · ${pct}%`;
        });

        if (!driveResp || !driveResp.id) {
          throw new Error("Drive did not return a file ID.");
        }

        statusEl.textContent = "Finalizing…";
        await api("/api/admin/upload-finish", {
          method: "POST",
          body: { folderId: targetFolderId, fileId: driveResp.id },
        });

        bar.style.width = "100%";
        bar.classList.add("is-done");
        statusEl.textContent = `Uploaded · ${result.summary}`;
        uploadedAny = true;
      } catch (err) {
        statusEl.textContent = `Error: ${err.message || "Failed"}`;
      }
    });

    if (uploadedAny && state.currentFolderId === targetFolderId) {
      invalidateFolderCache(targetFolderId);
      showToast("Upload complete. Public directory cache refreshed.");
      await openFolder(targetFolderId, { force: true });
    }
  }

  function uploadViaResumableXhr(uploadUrl, file, mimeType, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", uploadUrl, true);
      xhr.setRequestHeader("Content-Type", mimeType || file.type || "application/octet-stream");
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && onProgress) {
          onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100)));
        }
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText || "{}"));
          } catch {
            reject(new Error("Invalid response from Google Drive."));
          }
        } else {
          reject(new Error(`Google Drive upload HTTP ${xhr.status}.`));
        }
      };
      xhr.onerror = () => reject(new Error("Network error during upload to Google Drive."));
      xhr.send(file);
    });
  }

  /* ---------- Super Admin: Compact Drive Storage Summary ---------- */
  const STORAGE_CACHE_TTL_MS = 30 * 60 * 1000;

  function storageCacheKey() {
    const emailTag = (state.user && state.user.email ? state.user.email : "anon")
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, "_");
    return `uit_adm_storage_${emailTag}`;
  }

  function renderSuperStorage(data) {
    const strip = el("superStorageStrip");
    if (!strip || !state.user || state.user.role !== "super_admin") return;
    strip.hidden = false;

    const used = Number(data && data.account && data.account.usedBytes) || 0;
    const limit = Number(data && data.account && data.account.limitBytes) || 0;
    const quotaText = el("storageQuotaText");
    const quotaBar = el("storageQuotaBar");
    if (limit > 0) {
      const pct = Math.min(100, Math.round((used / limit) * 100));
      const free = Math.max(0, limit - used);
      quotaText.textContent = `${formatBytes(used)} / ${formatBytes(limit)} · ${pct}% (${formatBytes(free)} free)`;
      quotaBar.style.width = `${pct}%`;
    } else {
      quotaText.textContent = `${formatBytes(used)} used`;
      quotaBar.style.width = "0%";
    }

    const dir = (data && data.directory) || {};
    const dirBytes = Number(dir.totalBytes) || 0;
    const dirFiles = Number(dir.totalFiles) || 0;
    el("storageDirLabel").textContent = dir.name || "Notes Directory";
    el("storageDirText").textContent = `${formatBytes(dirBytes)} · ${dirFiles} file${dirFiles === 1 ? "" : "s"}${dir.partial ? "+" : ""}`;

    const pills = el("storageBranchPills");
    pills.replaceChildren();
    const branches = Array.isArray(dir.branches) ? dir.branches.slice(0, 6) : [];
    if (branches.length === 0) {
      pills.appendChild(node("span", "admin-storage-pill", "No files yet"));
    } else {
      branches.forEach((b) => {
        pills.appendChild(node("span", "admin-storage-pill", `${b.name} ${formatBytes(b.bytes)}`));
      });
    }
  }

  async function loadSuperStorageStats({ force = false } = {}) {
    if (!state.user || state.user.role !== "super_admin") return;
    const strip = el("superStorageStrip");
    if (!strip) return;
    strip.hidden = false;

    const btn = el("storageRefreshBtn");
    if (!force) {
      try {
        const raw = localStorage.getItem(storageCacheKey());
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.data && Date.now() - Number(parsed.ts || 0) < STORAGE_CACHE_TTL_MS) {
            renderSuperStorage(parsed.data);
            return;
          }
        }
      } catch {
        // Ignore cache read error
      }
    }

    if (btn) btn.disabled = true;
    el("storageQuotaText").textContent = "Measuring…";
    el("storageDirText").textContent = "Scanning…";
    try {
      const data = await api(`/api/admin/storage${force ? "?refresh=1" : ""}`);
      try {
        localStorage.setItem(storageCacheKey(), JSON.stringify({ data, ts: Date.now() }));
      } catch {
        // Ignore quota error
      }
      renderSuperStorage(data);
    } catch (err) {
      const msg = String((err && err.message) || "");
      el("storageQuotaText").textContent = /unsupported/i.test(msg)
        ? "Redeploy AdminCode.gs"
        : "Unavailable";
      el("storageDirText").textContent = /unsupported/i.test(msg) ? "New version needed" : "Tap ↻ to retry";
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  if (el("storageRefreshBtn")) {
    el("storageRefreshBtn").addEventListener("click", () => loadSuperStorageStats({ force: true }));
  }

  /* ---------- Super Admin: Users & Granular Folder/Mini-Folder Permissions ---------- */
  async function loadRecentlyUploadedMiniFolders() {
    if (!state.user || state.user.role !== "super_admin") return;
    const found = [];
    const seen = new Set();

    // Only list mini-folders inside top-level RECENTLY UPLOADED (UNORGANISED)
    const rootRecent = state.rootFolders.find((f) => {
      const u = String(f.name || "").toUpperCase();
      return u.startsWith("RECENTLY UPLOADED") || u.includes("UNORGANISED") || u.includes("UNORGANIZED");
    });
    if (rootRecent) {
      try {
        const res = await fetchFolderCached(rootRecent.id);
        (res.folders || []).forEach((sub) => {
          if (seen.has(sub.id)) return;
          seen.add(sub.id);
          found.push({ id: sub.id, name: `Recently Uploaded / ${sub.name}` });
        });
      } catch {
        // Non-fatal
      }
    }

    state.miniPermFolders = found;
    renderRootPermissionCheckboxes();
  }

  function appendPermissionCheckGroups(wrap, grantedSet) {
    wrap.replaceChildren();

    const mainTitle = node("div", "admin-perm-group-title", "Main Branch / Special Folders");
    wrap.appendChild(mainTitle);

    state.rootFolders.forEach((f) => {
      const label = node("label", "admin-perm-chip");
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.value = f.id;
      cb.dataset.folderName = f.name;
      if (grantedSet && grantedSet.has(f.id)) cb.checked = true;
      label.appendChild(cb);
      label.appendChild(node("span", "", f.name));
      wrap.appendChild(label);
    });

    if (Array.isArray(state.miniPermFolders) && state.miniPermFolders.length > 0) {
      const miniTitle = node(
        "div",
        "admin-perm-group-title",
        "Recently Uploaded Mini-Folders (per branch)"
      );
      wrap.appendChild(miniTitle);

      state.miniPermFolders.forEach((mf) => {
        const label = node("label", "admin-perm-chip");
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.value = mf.id;
        cb.dataset.folderName = mf.name;
        if (grantedSet && grantedSet.has(mf.id)) cb.checked = true;
        label.appendChild(cb);
        label.appendChild(node("span", "", mf.name));
        wrap.appendChild(label);
      });
    }
  }

  function renderRootPermissionCheckboxes() {
    const wrap = el("newUserPermsList");
    if (!wrap) return;
    appendPermissionCheckGroups(wrap, null);
  }

  el("newUserRole").addEventListener("change", () => {
    el("newUserPermsWrap").hidden = el("newUserRole").value === "super_admin";
  });

  async function loadUsers() {
    const list = el("usersList");
    list.replaceChildren(node("div", "admin-empty", "Loading authorized accounts…"));
    try {
      const data = await api("/api/admin/users");
      state.users = data.users || [];
      renderUsers();
    } catch (err) {
      list.replaceChildren(node("div", "admin-empty", err.message || "Could not load users."));
    }
  }

  function renderUsers() {
    el("usersCountLabel").textContent = String(state.users.length);
    const list = el("usersList");
    list.replaceChildren();

    state.users.forEach((u) => {
      const card = node("div", `admin-user-card${u.isActive ? "" : " is-inactive"}`);
      const left = node("div", "admin-user-card-left");

      const initialChar = (u.displayName || u.email || "A").charAt(0).toUpperCase();
      const makeFallback = () => node("span", "admin-user-card-avatar admin-avatar-fallback", initialChar);
      if (u.pictureUrl) {
        const img = node("img", "admin-user-card-avatar");
        img.referrerPolicy = "no-referrer";
        img.decoding = "async";
        img.loading = "lazy";
        img.alt = "";
        img.onerror = () => {
          img.replaceWith(makeFallback());
        };
        img.src = u.pictureUrl;
        left.appendChild(img);
      } else {
        left.appendChild(makeFallback());
      }

      const info = node("div", "");
      info.appendChild(node("div", "admin-user-card-email", displayEmail(u.email)));
      const meta = [
        u.displayName || "",
        u.isBootstrap ? "Owner" : "",
        u.isActive ? "Active" : "Disabled",
        `Last login: ${formatDate(u.lastLoginAt)}`,
      ]
        .filter(Boolean)
        .join(" · ");
      info.appendChild(node("div", "admin-user-card-meta", meta));

      const permsRow = node("div", "admin-user-perms-row");
      permsRow.appendChild(
        node(
          "span",
          `admin-tag-pill${u.role === "super_admin" ? " is-crimson" : ""}`,
          u.role === "super_admin" ? "Super Admin" : "Admin"
        )
      );
      if (u.role === "super_admin") {
        permsRow.appendChild(node("span", "admin-tag-pill", "All Folders"));
      } else if (u.permissions && u.permissions.length > 0) {
        u.permissions.forEach((p) => {
          permsRow.appendChild(node("span", "admin-tag-pill", p.folderName || p.folderId));
        });
      } else {
        permsRow.appendChild(node("span", "admin-tag-pill", "No folders assigned"));
      }
      info.appendChild(permsRow);
      left.appendChild(info);
      card.appendChild(left);

      const actions = node("div", "admin-item-actions");
      if (u.role === "admin") {
        const permsBtn = node("button", "admin-btn admin-btn-outline admin-btn-sm", "Permissions");
        permsBtn.type = "button";
        permsBtn.addEventListener("click", () => openPermsModal(u));
        actions.appendChild(permsBtn);
      }

      if (!u.isBootstrap) {
        const roleBtn = node(
          "button",
          "admin-btn admin-btn-ghost admin-btn-sm",
          u.role === "super_admin" ? "Make Admin" : "Make Super"
        );
        roleBtn.type = "button";
        roleBtn.addEventListener("click", async () => {
          try {
            await api(`/api/admin/users/${encodeURIComponent(u.email)}`, {
              method: "PATCH",
              body: { role: u.role === "super_admin" ? "admin" : "super_admin" },
            });
            showToast(`Updated role for ${u.email}.`);
            await loadUsers();
          } catch (err) {
            showToast(err.message, true);
          }
        });
        actions.appendChild(roleBtn);

        const toggleBtn = node("button", "admin-btn admin-btn-ghost admin-btn-sm", u.isActive ? "Disable" : "Enable");
        toggleBtn.type = "button";
        toggleBtn.addEventListener("click", async () => {
          try {
            await api(`/api/admin/users/${encodeURIComponent(u.email)}`, {
              method: "PATCH",
              body: { isActive: !u.isActive },
            });
            showToast(`${u.isActive ? "Disabled" : "Enabled"} ${u.email}.`);
            await loadUsers();
          } catch (err) {
            showToast(err.message, true);
          }
        });
        actions.appendChild(toggleBtn);

        const removeBtn = node("button", "admin-btn admin-btn-ghost admin-btn-sm", "Remove");
        removeBtn.type = "button";
        removeBtn.addEventListener("click", async () => {
          if (!window.confirm(`Remove ${u.email} from Admin Console?`)) return;
          try {
            await api(`/api/admin/users/${encodeURIComponent(u.email)}`, { method: "DELETE" });
            showToast(`Removed ${u.email}.`);
            await loadUsers();
          } catch (err) {
            showToast(err.message, true);
          }
        });
        actions.appendChild(removeBtn);
      }

      card.appendChild(actions);
      list.appendChild(card);
    });
  }

  el("addUserForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = el("newUserEmail").value.trim().toLowerCase();
    const role = el("newUserRole").value;
    const permissions = Array.from(el("newUserPermsList").querySelectorAll("input:checked")).map((cb) => ({
      folderId: cb.value,
      folderName: cb.dataset.folderName || cb.value,
    }));

    const btn = el("addUserSubmitBtn");
    btn.disabled = true;
    try {
      await api("/api/admin/users", {
        method: "POST",
        body: { email, role, permissions },
      });
      el("newUserEmail").value = "";
      el("newUserPermsList").querySelectorAll("input").forEach((cb) => (cb.checked = false));
      showToast(`Saved ${email} as ${role === "super_admin" ? "Super Admin" : "Admin"}.`);
      await loadUsers();
    } catch (err) {
      showToast(err.message || "Could not add user.", true);
    } finally {
      btn.disabled = false;
    }
  });

  function openPermsModal(u) {
    state.permsModalEmail = u.email;
    el("permsModalSub").textContent = `Select main folders and/or Recently Uploaded mini-folders for ${u.email}:`;
    const granted = new Set((u.permissions || []).map((p) => p.folderId));
    const wrap = el("permsModalChecks");
    appendPermissionCheckGroups(wrap, granted);
    openModal("permsModal");
  }

  el("permsModalSaveBtn").addEventListener("click", async () => {
    if (!state.permsModalEmail) return;
    const btn = el("permsModalSaveBtn");
    btn.disabled = true;
    const permissions = Array.from(el("permsModalChecks").querySelectorAll("input:checked")).map((cb) => ({
      folderId: cb.value,
      folderName: cb.dataset.folderName || cb.value,
    }));
    try {
      await api(`/api/admin/users/${encodeURIComponent(state.permsModalEmail)}/permissions`, {
        method: "PUT",
        body: { permissions },
      });
      closeModal("permsModal");
      showToast(`Updated folder permissions for ${state.permsModalEmail}.`);
      await loadUsers();
    } catch (err) {
      showToast(err.message || "Could not update permissions.", true);
    } finally {
      btn.disabled = false;
    }
  });

  /* ---------- Audit Log ---------- */
  async function loadAuditLogs() {
    const list = el("auditList");
    list.replaceChildren(node("div", "admin-empty", "Loading activity log…"));
    const filter = el("auditActionFilter").value || "";
    try {
      const qs = filter ? `?action=${encodeURIComponent(filter)}` : "";
      const data = await api(`/api/admin/audit${qs}`);
      state.auditLogs = data.logs || [];
      list.replaceChildren();
      if (state.auditLogs.length === 0) {
        list.appendChild(node("div", "admin-empty", "No matching audit events recorded yet."));
        return;
      }
      state.auditLogs.forEach((log) => {
        const row = node("div", "admin-audit-row");
        const main = node("div", "admin-audit-main");
        main.appendChild(node("span", "admin-tag-pill is-crimson", log.action));
        main.appendChild(document.createTextNode(`  ${displayEmail(log.actorEmail)} → ${log.targetName || log.targetId || log.targetType}`));
        row.appendChild(main);
        row.appendChild(node("div", "admin-audit-time", formatDate(log.createdAt)));
        list.appendChild(row);
      });
    } catch (err) {
      list.replaceChildren(node("div", "admin-empty", err.message || "Could not load audit log."));
    }
  }

  el("auditActionFilter").addEventListener("change", loadAuditLogs);
  el("auditRefreshBtn").addEventListener("click", loadAuditLogs);

  /* ---------- Data Masking Toggle ---------- */
  if (el("toggleEmailMaskBtn")) {
    el("toggleEmailMaskBtn").addEventListener("click", () => {
      state.unmaskEmails = !state.unmaskEmails;
      el("toggleEmailMaskBtn").textContent = state.unmaskEmails ? "Mask Emails" : "Show Emails";
      if (state.users.length > 0) renderUsers();
      if (state.activeTab === "audit") loadAuditLogs();
    });
  }

  /* ---------- Real-Time Security Alerts (Super Admin Only) ---------- */
  function updateAlertsBadge(count) {
    state.unreadAlerts = Number(count) || 0;
    const badge = el("alertsUnreadBadge");
    if (!badge) return;
    if (state.unreadAlerts > 0) {
      badge.textContent = state.unreadAlerts > 99 ? "99+" : String(state.unreadAlerts);
      badge.hidden = false;
    } else {
      badge.hidden = true;
    }
  }

  function renderSecurityAlerts() {
    const list = el("alertsList");
    if (!list) return;
    list.replaceChildren();
    if (!state.alerts || state.alerts.length === 0) {
      list.appendChild(node("div", "admin-empty", "No security alerts recorded yet. All clear!"));
      return;
    }
    state.alerts.forEach((a) => {
      const card = node("div", `admin-alert-card${a.isRead ? "" : " is-unread"}`);
      const main = node("div", "admin-alert-card-main");
      const top = node("div", "admin-alert-top");
      top.appendChild(node("span", `admin-sev-pill is-${a.severity || "medium"}`, a.severity || "medium"));
      top.appendChild(node("span", "admin-tag-pill", a.category || "event"));
      if (!a.isRead) top.appendChild(node("span", "admin-tag-pill is-crimson", "New"));
      main.appendChild(top);
      main.appendChild(node("div", "admin-alert-msg", a.message || ""));
      const metaParts = [a.actorEmail ? `Actor: ${a.actorEmail}` : "", a.ipHint ? `Source: ${a.ipHint}` : ""].filter(Boolean);
      if (metaParts.length > 0) main.appendChild(node("div", "admin-alert-meta", metaParts.join(" · ")));
      card.appendChild(main);
      card.appendChild(node("div", "admin-audit-time", formatDate(a.createdAt)));
      list.appendChild(card);
    });
  }

  async function pollSecurityAlerts({ initial = false } = {}) {
    if (!state.user || state.user.role !== "super_admin") return;
    try {
      const data = await api("/api/admin/alerts?limit=40");
      const nextAlerts = Array.isArray(data.alerts) ? data.alerts : [];
      updateAlertsBadge(data.unreadCount);

      if (initial || !alertsInitialized) {
        alertsInitialized = true;
        state.lastAlertId = nextAlerts.reduce((m, a) => Math.max(m, Number(a.id) || 0), 0);
        state.alerts = nextAlerts;
        if (state.activeTab === "alerts") renderSecurityAlerts();
        return;
      }

      const fresh = nextAlerts.filter((a) => (Number(a.id) || 0) > state.lastAlertId);
      if (fresh.length > 0) {
        state.lastAlertId = nextAlerts.reduce((m, a) => Math.max(m, Number(a.id) || 0), state.lastAlertId);
        const top = fresh[0];
        if (top.severity === "critical" || top.severity === "high") {
          showToast(`Security Alert: ${top.message}`, true);
        }
      }
      state.alerts = nextAlerts;
      if (state.activeTab === "alerts") renderSecurityAlerts();
    } catch {
      // Quietly ignore transient background poll failures
    }
  }

  async function loadSecurityAlerts() {
    const list = el("alertsList");
    if (list) list.replaceChildren(node("div", "admin-empty", "Loading security alerts…"));
    await pollSecurityAlerts({ initial: false });
    renderSecurityAlerts();
  }

  if (el("alertsRefreshBtn")) {
    el("alertsRefreshBtn").addEventListener("click", loadSecurityAlerts);
  }
  if (el("alertsAckBtn")) {
    el("alertsAckBtn").addEventListener("click", async () => {
      try {
        await api("/api/admin/alerts/ack", { method: "POST" });
        state.alerts = state.alerts.map((a) => ({ ...a, isRead: true }));
        updateAlertsBadge(0);
        renderSecurityAlerts();
        showToast("All security alerts marked read.");
      } catch (err) {
        showToast(err.message || "Could not update alerts.", true);
      }
    });
  }

  /* ---------- Boot ---------- */
  async function boot() {
    initAdminPwaAndMasking();
    try {
      state.config = await api("/api/admin/config");
      if (Number(state.config && state.config.idleTimeoutSeconds) > 0) {
        state.idleTimeoutMs = Number(state.config.idleTimeoutSeconds) * 1000;
      }
    } catch {
      state.config = { configured: false, googleClientId: "", d1Bound: false, adminScriptConfigured: false };
    }

    try {
      const me = await api("/api/admin/me");
      if (me && me.user) {
        state.user = me.user;
        state.csrfToken = me.csrfToken || "";
        if (Number(me.idleTimeoutSeconds) > 0) {
          state.idleTimeoutMs = Number(me.idleTimeoutSeconds) * 1000;
        }
        await enterDashboard();
        return;
      }
    } catch (err) {
      if (err && /2 days|inactivity/i.test(String(err.message || ""))) {
        triggerIdleReverify(err.message);
        return;
      }
      // Not signed in yet — fall through to One Tap auto-verify gate
    }
    renderAuthGate({ autoVerify: true });
    maybeShowAdminInstallPrompt();
  }

  boot();
})();
