/*
 * Copyright (c) 2026 Somsubhra Daw
 * SPDX-License-Identifier: Elastic-2.0
 * Use of this source code is governed by the Elastic License 2.0
 * that can be found in the LICENSE file.
 */

(() => {
  const PDF_WORKER_URL = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
  const FILE_ID_REGEX = /^[A-Za-z0-9_-]{10,80}$/;
  const SCANNED_TEXT_THRESHOLD = 30;
  const CLIENT_COOLDOWN_MS = 5000;
  const MIN_FOLLOWUP_CHARS = 4;
  const MAX_FOLLOWUP_CHARS = 200;
  const MAX_CLIENT_HISTORY = 4;
  const SPLIT_STORAGE_KEY = "uit_tutor_pdf_split";

  const MODE_LABELS = {
    teach_page: "Lesson Breakdown",
    explain_simpler: "Simple Analogy",
    step_by_step: "Step-by-Step",
    quiz_me: "Quiz",
    followup: "Follow-up",
  };

  // DOM elements
  const docTitle = document.getElementById("docTitle");
  const shareNoteBtn = document.getElementById("shareNoteBtn");
  const tutorSettingsWrap = document.getElementById("tutorSettingsWrap");
  const tutorSettingsBtn = document.getElementById("tutorSettingsBtn");
  const tutorSettingsMenu = document.getElementById("tutorSettingsMenu");
  const tutorThemeSwitch = document.getElementById("tutorThemeSwitch");
  const tutorOfflineSwitch = document.getElementById("tutorOfflineSwitch");
  const tutorCacheUsageText = document.getElementById("tutorCacheUsageText");
  const tutorClearCacheBtn = document.getElementById("tutorClearCacheBtn");
  const downloadPdfLink = document.getElementById("downloadPdfLink");
  const navSearchWrap = document.getElementById("navSearchWrap");
  const tutorNavSearch = document.getElementById("tutorNavSearch");
  const tutorSearchClear = document.getElementById("tutorSearchClear");
  const tutorSearchDropdown = document.getElementById("tutorSearchDropdown");
  const tutorSearchToggleBtn = document.getElementById("tutorSearchToggleBtn");
  const mobileTabBtns = Array.from(document.querySelectorAll(".mobile-tab-btn"));
  const tutorWorkspace = document.getElementById("tutorWorkspace");
  const aiPane = document.getElementById("aiPane");
  const sheetHandle = document.getElementById("sheetHandle");
  const sheetBackdrop = document.getElementById("sheetBackdrop");
  const paneResizer = document.getElementById("paneResizer");

  const prevPageBtn = document.getElementById("prevPageBtn");
  const nextPageBtn = document.getElementById("nextPageBtn");
  const pageInput = document.getElementById("pageInput");
  const pageCountText = document.getElementById("pageCountText");
  const zoomOutBtn = document.getElementById("zoomOutBtn");
  const zoomInBtn = document.getElementById("zoomInBtn");
  const zoomLabel = document.getElementById("zoomLabel");
  const fitWidthBtn = document.getElementById("fitWidthBtn");
  const pdfStage = document.getElementById("pdfStage");
  const pdfLoading = document.getElementById("pdfLoading");
  const pdfLoadingText = document.getElementById("pdfLoadingText");
  const pdfError = document.getElementById("pdfError");
  const pdfErrorText = document.getElementById("pdfErrorText");
  const pdfCanvas = document.getElementById("pdfCanvas");

  const tutorPageBadge = document.getElementById("tutorPageBadge");
  const textExtractStatus = document.getElementById("textExtractStatus");
  const offlineBanner = document.getElementById("offlineBanner");
  const clearChatBtn = document.getElementById("clearChatBtn");
  const modeBtns = Array.from(document.querySelectorAll(".quick-actions .mode-btn[data-mode]"));
  const scannedBanner = document.getElementById("scannedBanner");
  const chatFeed = document.getElementById("chatFeed");
  const chatForm = document.getElementById("chatForm");
  const chatInput = document.getElementById("chatInput");
  const chatCharCount = document.getElementById("chatCharCount");
  const chatValidationHint = document.getElementById("chatValidationHint");
  const sendChatBtn = document.getElementById("sendChatBtn");
  const cooldownHint = document.getElementById("cooldownHint");
  const toastEl = document.getElementById("toast");

  // Right-pane tabs (AI Tutor | Videos) & YouTube Video Finder
  const panelTabBtns = Array.from(document.querySelectorAll(".panel-tab-btn"));
  const aiTabPanel = document.getElementById("aiTabPanel");
  const videosTabPanel = document.getElementById("videosTabPanel");
  const videoSearchForm = document.getElementById("videoSearchForm");
  const videoSearchInput = document.getElementById("videoSearchInput");
  const videoSearchBtn = document.getElementById("videoSearchBtn");
  const videoPageBtn = document.getElementById("videoPageBtn");
  const videoStatusBar = document.getElementById("videoStatusBar");
  const videoStatusText = document.getElementById("videoStatusText");
  const videoCachedBadge = document.getElementById("videoCachedBadge");
  const conceptsSection = document.getElementById("conceptsSection");
  const conceptsTitle = document.getElementById("conceptsTitle");
  const conceptsCacheBadge = document.getElementById("conceptsCacheBadge");
  const conceptsChips = document.getElementById("conceptsChips");
  const videosList = document.getElementById("videosList");

  const videoModal = document.getElementById("videoModal");
  const videoModalBackdrop = document.getElementById("videoModalBackdrop");
  const videoModalTitle = document.getElementById("videoModalTitle");
  const videoModalChannel = document.getElementById("videoModalChannel");
  const videoModalExternal = document.getElementById("videoModalExternal");
  const videoModalClose = document.getElementById("videoModalClose");
  const videoModalIframe = document.getElementById("videoModalIframe");

  const YOUTUBE_VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
  const MAX_VIDEO_QUERY_CHARS = 100;

  const params = new URLSearchParams(window.location.search);
  const fileId = (params.get("id") || "").trim();
  const titleParam = (params.get("title") || "Lecture Notes").trim();
  const formatParam = (params.get("format") || "PDF").trim().toUpperCase();
  const IMAGE_FORMATS = new Set([
    "JPG", "JPEG", "PNG", "WEBP", "GIF", "BMP", "IMG", "AVIF", "HEIC", "HEIF", "TIFF", "TIF",
  ]);

  const state = {
    pdfDoc: null,
    isImageFile: IMAGE_FORMATS.has(formatParam),
    imageObj: null,
    fileReady: false,
    currentPage: 1,
    totalPages: 0,
    zoomMode: "fit", // "fit" or numeric scale factor
    scale: 1.0,
    renderTask: null,
    pageTexts: new Map(), // pageNum -> string
    pageChats: new Map(), // pageNum -> array of { role, text, mode, cached, usedImage, error }
    isGenerating: false,
    cooldownUntil: 0,
    cooldownTimer: null,
    activePanel: "ai", // "ai" | "videos"
    videosLoadedOnce: false,
    isLoadingVideos: false,
    videoCache: new Map(), // normalizedQuery -> { videos, cached, quotaExceeded, fallbackUrl, error, query }
    conceptsCache: new Map(), // "note" | "page:<n>" -> { concepts, cached, scope, pageNum }
    activeConcept: "",
    pdfLoadPromise: null,
    sheetExpanded: false,
    sheetHeightPx: null,
    sheetHistoryPushed: false,
  };

  const OFFLINE_AI_MSG = "Please turn on your internet connection to use AI Tutor.";
  const OFFLINE_VIDEOS_MSG = "Please turn on your internet connection to load related videos.";

  let toastTimer = null;
  let pdfWorkerBlobUrl = "";
  let cachedLocalBlobUrl = "";
  let isViewingOfflineCopy = false;

  function renderOfflineVideosNotice() {
    if (videoStatusBar && videoStatusText && videoCachedBadge) {
      videoStatusBar.hidden = false;
      videoStatusText.textContent = "Offline";
      videoCachedBadge.hidden = true;
    }
    if (videosList) {
      videosList.innerHTML = "";
      const box = document.createElement("div");
      box.className = "video-fallback-box";
      const h = document.createElement("p");
      h.className = "video-fallback-title";
      h.textContent = "You're offline";
      const p = document.createElement("p");
      p.className = "video-fallback-text";
      p.textContent = OFFLINE_VIDEOS_MSG;
      const retryBtn = document.createElement("button");
      retryBtn.type = "button";
      retryBtn.className = "video-action-btn is-watch";
      retryBtn.textContent = "Try again";
      retryBtn.addEventListener("click", () => {
        if (!navigator.onLine) {
          showToast(OFFLINE_VIDEOS_MSG);
          return;
        }
        state.videosLoadedOnce = true;
        runConceptVideoSearch("note");
      });
      box.appendChild(h);
      box.appendChild(p);
      box.appendChild(retryBtn);
      videosList.appendChild(box);
    }
  }

  function updateOnlineStatus() {
    const offline = !navigator.onLine;
    if (offlineBanner) {
      offlineBanner.hidden = !offline;
    }
    if (offline && state.activePanel === "videos" && !state.videosLoadedOnce) {
      renderOfflineVideosNotice();
    } else if (!offline && state.activePanel === "videos" && !state.videosLoadedOnce) {
      state.videosLoadedOnce = true;
      runConceptVideoSearch("note");
    }
  }

  window.addEventListener("offline", updateOnlineStatus);
  window.addEventListener("online", updateOnlineStatus);

  /* ---------- Theme (shared with index.html) ---------- */
  function initTheme() {
    try {
      const saved = localStorage.getItem("uit_notes_theme");
      if (saved === "light" || saved === "dark") {
        document.documentElement.setAttribute("data-theme", saved);
      }
    } catch {
      // Ignore storage errors
    }
  }

  function getCurrentTheme() {
    const attr = document.documentElement.getAttribute("data-theme");
    if (attr === "light" || attr === "dark") return attr;
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  }

  async function refreshTutorCacheUi() {
    if (!tutorCacheUsageText || !window.UITOfflineCache) return;
    try {
      const stats = await window.UITOfflineCache.getCacheStats();
      tutorCacheUsageText.textContent = `${window.UITOfflineCache.formatSize(stats.bytes)} / ${window.UITOfflineCache.formatSize(stats.maxBytes)} · ${stats.count} ${stats.count === 1 ? "file" : "files"}`;
    } catch {
      tutorCacheUsageText.textContent = "0 B / 512 MB used";
    }
  }

  function syncTutorSettingsUi() {
    if (tutorThemeSwitch) tutorThemeSwitch.checked = getCurrentTheme() === "dark";
    if (tutorOfflineSwitch && window.UITOfflineCache) {
      tutorOfflineSwitch.checked = window.UITOfflineCache.isOfflineEnabled();
    }
    refreshTutorCacheUi();
  }

  if (tutorSettingsBtn && tutorSettingsMenu) {
    tutorSettingsBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      const willOpen = tutorSettingsMenu.hidden;
      tutorSettingsMenu.hidden = !willOpen;
      tutorSettingsBtn.setAttribute("aria-expanded", String(willOpen));
      if (willOpen) syncTutorSettingsUi();
    });
    document.addEventListener("click", (event) => {
      if (tutorSettingsWrap && !tutorSettingsMenu.hidden && !tutorSettingsWrap.contains(event.target)) {
        tutorSettingsMenu.hidden = true;
        tutorSettingsBtn.setAttribute("aria-expanded", "false");
      }
    });
  }

  if (tutorThemeSwitch) {
    tutorThemeSwitch.addEventListener("change", () => {
      const next = tutorThemeSwitch.checked ? "dark" : "light";
      document.documentElement.setAttribute("data-theme", next);
      try {
        localStorage.setItem("uit_notes_theme", next);
      } catch {
        // Ignore storage errors
      }
    });
  }

  if (tutorOfflineSwitch) {
    tutorOfflineSwitch.addEventListener("change", () => {
      if (!window.UITOfflineCache) return;
      const enabled = tutorOfflineSwitch.checked;
      window.UITOfflineCache.setOfflineEnabled(enabled);
      showToast(enabled ? "Offline Mode ON (512 MB · 14 days)." : "Offline Mode OFF.");
      refreshTutorCacheUi();
    });
  }

  if (tutorClearCacheBtn) {
    tutorClearCacheBtn.addEventListener("click", async () => {
      if (!window.UITOfflineCache) return;
      await window.UITOfflineCache.clearOfflineCache();
      showToast("Offline cache cleared.");
      refreshTutorCacheUi();
    });
  }

  if (shareNoteBtn) {
    shareNoteBtn.addEventListener("click", async () => {
      const shareUrl = window.location.href;
      const msg = `Check out "${titleParam}" (${formatParam}) on UIT BU Notes — preview it fast or study it with Gemini AI Tutor!`;
      const fullText = `${msg}\n${shareUrl}`;
      if (typeof navigator.share === "function") {
        try {
          await navigator.share({ title: titleParam, text: msg, url: shareUrl });
          return;
        } catch {
          // Fall back to clipboard copy
        }
      }
      try {
        await navigator.clipboard.writeText(fullText);
        showToast("Note link & message copied!");
      } catch {
        showToast("Could not copy automatically.");
      }
    });
  }

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 3000);
  }

  /* ---------- Google Assistant-Style Bottom Sheet (<= 900px) ---------- */
  const SHEET_MQ = window.matchMedia("(max-width: 900px)");
  const SHEET_PEEK_PX = 68;

  function isSheetMode() {
    return SHEET_MQ.matches;
  }

  function getMaxSheetHeight() {
    return Math.max(260, (tutorWorkspace ? tutorWorkspace.clientHeight : window.innerHeight - 60) - 8);
  }

  function getDefaultSheetHeight() {
    const maxH = getMaxSheetHeight();
    return Math.min(maxH, Math.max(280, Math.round(maxH * 0.62)));
  }

  function setSheetExpanded(expanded, { fromPopstate = false, heightPx = null } = {}) {
    if (!tutorWorkspace || !aiPane) return;
    if (!isSheetMode()) {
      tutorWorkspace.dataset.sheetState = "collapsed";
      aiPane.style.removeProperty("--sheet-height");
      if (sheetBackdrop) sheetBackdrop.hidden = true;
      state.sheetExpanded = false;
      return;
    }

    if (expanded) {
      const targetH = Math.min(
        getMaxSheetHeight(),
        Math.max(SHEET_PEEK_PX + 120, Math.round(heightPx || state.sheetHeightPx || getDefaultSheetHeight()))
      );
      state.sheetHeightPx = targetH;
      state.sheetExpanded = true;
      tutorWorkspace.dataset.sheetState = "expanded";
      aiPane.style.setProperty("--sheet-height", `${targetH}px`);
      if (sheetBackdrop) sheetBackdrop.hidden = false;

      if (!state.sheetHistoryPushed) {
        try {
          window.history.pushState({ uitTutorSheet: true }, "");
          state.sheetHistoryPushed = true;
        } catch {
          // Ignore history restriction edge cases
        }
      }
    } else {
      state.sheetExpanded = false;
      tutorWorkspace.dataset.sheetState = "collapsed";
      aiPane.style.removeProperty("--sheet-height");
      if (sheetBackdrop) sheetBackdrop.hidden = true;

      if (!fromPopstate && state.sheetHistoryPushed) {
        state.sheetHistoryPushed = false;
        try {
          window.history.back();
        } catch {
          // Ignore
        }
      } else if (fromPopstate) {
        state.sheetHistoryPushed = false;
      }
    }
  }

  function initBottomSheet() {
    if (!tutorWorkspace || !aiPane) return;
    tutorWorkspace.dataset.sheetState = "collapsed";

    if (sheetBackdrop) {
      sheetBackdrop.addEventListener("click", () => {
        if (state.sheetExpanded) setSheetExpanded(false);
      });
    }

    // Back button / mobile swipe-back gesture collapses the sheet FIRST instead of leaving page!
    window.addEventListener("popstate", () => {
      if (state.sheetExpanded && isSheetMode()) {
        setSheetExpanded(false, { fromPopstate: true });
      } else {
        state.sheetHistoryPushed = false;
      }
    });

    // Resize smoothly across desktop <-> squeezed/mobile breakpoint
    const handleMqChange = () => {
      if (!isSheetMode()) {
        setSheetExpanded(false, { fromPopstate: true });
      } else {
        tutorWorkspace.dataset.sheetState = state.sheetExpanded ? "expanded" : "collapsed";
        if (state.sheetExpanded) {
          const clamped = Math.min(getMaxSheetHeight(), state.sheetHeightPx || getDefaultSheetHeight());
          aiPane.style.setProperty("--sheet-height", `${clamped}px`);
          if (sheetBackdrop) sheetBackdrop.hidden = false;
        } else {
          aiPane.style.removeProperty("--sheet-height");
          if (sheetBackdrop) sheetBackdrop.hidden = true;
        }
      }
      if (state.fileReady && state.zoomMode === "fit") {
        renderCurrentPage();
      }
    };
    if (SHEET_MQ.addEventListener) SHEET_MQ.addEventListener("change", handleMqChange);
    else if (SHEET_MQ.addListener) SHEET_MQ.addListener(handleMqChange);

    // Drag-to-resize handle (touch, mouse, pen)
    if (sheetHandle) {
      let dragging = false;
      let startY = 0;
      let startH = 0;
      let lastY = 0;
      let moved = false;

      const onPointerDown = (e) => {
        if (!isSheetMode()) return;
        dragging = true;
        moved = false;
        startY = e.clientY;
        lastY = e.clientY;
        startH = aiPane.getBoundingClientRect().height;
        aiPane.classList.add("is-dragging");
        try {
          sheetHandle.setPointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
      };

      const onPointerMove = (e) => {
        if (!dragging) return;
        const dy = startY - e.clientY;
        if (Math.abs(dy) > 5) moved = true;
        lastY = e.clientY;
        const nextH = Math.min(getMaxSheetHeight(), Math.max(SHEET_PEEK_PX, startH + dy));
        aiPane.style.setProperty("--sheet-height", `${Math.round(nextH)}px`);
        if (nextH > SHEET_PEEK_PX + 14) {
          tutorWorkspace.dataset.sheetState = "expanded";
          if (sheetBackdrop) sheetBackdrop.hidden = false;
        }
      };

      const onPointerEnd = () => {
        if (!dragging) return;
        dragging = false;
        aiPane.classList.remove("is-dragging");

        if (!moved) {
          // Simple tap on handle toggles open/closed
          setSheetExpanded(!state.sheetExpanded);
          return;
        }

        const finalH = aiPane.getBoundingClientRect().height;
        const delta = startY - lastY;
        if (finalH < SHEET_PEEK_PX + 80 || (delta < -110 && finalH < getDefaultSheetHeight() * 0.75)) {
          setSheetExpanded(false);
        } else {
          setSheetExpanded(true, { heightPx: finalH });
          if (state.activePanel === "videos" && !state.videosLoadedOnce) {
            if (!navigator.onLine) renderOfflineVideosNotice();
            else {
              state.videosLoadedOnce = true;
              runConceptVideoSearch("note");
            }
          }
        }
      };

      sheetHandle.addEventListener("pointerdown", onPointerDown);
      sheetHandle.addEventListener("pointermove", onPointerMove);
      sheetHandle.addEventListener("pointerup", onPointerEnd);
      sheetHandle.addEventListener("pointercancel", onPointerEnd);
      sheetHandle.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          setSheetExpanded(!state.sheetExpanded);
        }
      });
    }
  }

  /* ---------- Mobile Tabs (kept for compatibility) ---------- */
  mobileTabBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.tab;
      tutorWorkspace.dataset.activeTab = tab;
      mobileTabBtns.forEach((b) => {
        const active = b.dataset.tab === tab;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-pressed", String(active));
      });
      if (tab === "pdf" && state.fileReady && state.zoomMode === "fit") {
        renderCurrentPage();
      }
    });
  });

  /* ---------- Desktop Resizable Split ---------- */
  function initResizer() {
    try {
      const saved = Number(localStorage.getItem(SPLIT_STORAGE_KEY) || "0");
      if (saved >= 25 && saved <= 75) {
        tutorWorkspace.style.setProperty("--pdf-split", `${saved}%`);
      }
    } catch {
      // Ignore
    }

    let dragging = false;

    const onMove = (clientX) => {
      if (!dragging) return;
      const rect = tutorWorkspace.getBoundingClientRect();
      const pct = Math.min(75, Math.max(25, ((clientX - rect.left) / rect.width) * 100));
      tutorWorkspace.style.setProperty("--pdf-split", `${pct.toFixed(1)}%`);
    };

    const stopDrag = () => {
      if (!dragging) return;
      dragging = false;
      paneResizer.classList.remove("is-dragging");
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      const val = parseFloat(tutorWorkspace.style.getPropertyValue("--pdf-split"));
      if (val >= 25 && val <= 75) {
        try {
          localStorage.setItem(SPLIT_STORAGE_KEY, String(Math.round(val)));
        } catch {
          // Ignore
        }
      }
      if (state.fileReady && state.zoomMode === "fit") {
        renderCurrentPage();
      }
    };

    paneResizer.addEventListener("pointerdown", (e) => {
      dragging = true;
      paneResizer.classList.add("is-dragging");
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      paneResizer.setPointerCapture(e.pointerId);
    });

    paneResizer.addEventListener("pointermove", (e) => onMove(e.clientX));
    paneResizer.addEventListener("pointerup", stopDrag);
    paneResizer.addEventListener("pointercancel", stopDrag);
  }

  /* ---------- PDF Loading & Rendering ---------- */
  function setPdfError(message) {
    pdfLoading.hidden = true;
    pdfCanvas.hidden = true;
    pdfError.hidden = false;
    pdfErrorText.textContent = message;
    textExtractStatus.textContent = "PDF unavailable";
    updateControlsDisabled();
  }

  async function configurePdfWorker() {
    if (!window.pdfjsLib) return;
    if (pdfWorkerBlobUrl) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerBlobUrl;
      return;
    }
    // Fetch worker script (served straight from SW vendor cache offline!) into a self-contained Blob
    try {
      const resp = await fetch(PDF_WORKER_URL, { mode: "cors" });
      if (resp && resp.ok) {
        const code = await resp.text();
        if (code && code.length > 1000) {
          pdfWorkerBlobUrl = URL.createObjectURL(
            new Blob([code], { type: "application/javascript" })
          );
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerBlobUrl;
          return;
        }
      }
    } catch {
      // Fall through to importScripts blob wrapper
    }
    try {
      pdfWorkerBlobUrl = URL.createObjectURL(
        new Blob([`importScripts("${PDF_WORKER_URL}");`], {
          type: "application/javascript",
        })
      );
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerBlobUrl;
    } catch {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER_URL;
    }
  }

  function showCachedFallbackInStage(blob, isImage) {
    if (cachedLocalBlobUrl) {
      URL.revokeObjectURL(cachedLocalBlobUrl);
      cachedLocalBlobUrl = "";
    }
    cachedLocalBlobUrl = URL.createObjectURL(blob);
    pdfLoading.hidden = true;
    pdfError.hidden = true;
    pdfCanvas.hidden = true;
    Array.from(pdfStage.querySelectorAll(".pdf-offline-fallback-frame, .pdf-offline-fallback-img")).forEach(
      (el) => el.remove()
    );
    if (isImage) {
      const img = document.createElement("img");
      img.className = "pdf-offline-fallback-img";
      img.src = cachedLocalBlobUrl;
      img.alt = titleParam;
      pdfStage.appendChild(img);
    } else {
      const iframe = document.createElement("iframe");
      iframe.className = "pdf-offline-fallback-frame";
      iframe.src = cachedLocalBlobUrl;
      iframe.title = titleParam;
      pdfStage.appendChild(iframe);
    }
    downloadPdfLink.href = cachedLocalBlobUrl;
    downloadPdfLink.setAttribute("download", titleParam);
    downloadPdfLink.removeAttribute("target");
    downloadPdfLink.hidden = false;
    textExtractStatus.textContent = "Offline copy";
    isViewingOfflineCopy = true;
    state.fileReady = true;
    state.totalPages = 1;
    state.currentPage = 1;
    pageCountText.textContent = "/ —";
    updateControlsDisabled();
  }

  async function cacheResponseBlobSafely(fileUrl, blob, fallbackMime) {
    if (!window.UITOfflineCache || !window.UITOfflineCache.isOfflineEnabled()) return;
    if (!blob || blob.size <= 0) return;
    const ct = (blob.type || fallbackMime || "").toLowerCase();
    if (ct.includes("text/html")) return;
    const ok = await window.UITOfflineCache.putCachedFile(fileUrl, blob, {
      fileId,
      title: titleParam,
      mimeType: blob.type || fallbackMime || "application/pdf",
    });
    if (ok) refreshTutorCacheUi();
  }

  async function loadPdf() {
    if (!FILE_ID_REGEX.test(fileId)) {
      setPdfError("Missing or invalid Google Drive file ID. Go back to the directory and click 'Teach' on a PDF.");
      return;
    }

    const driveViewUrl = `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`;
    downloadPdfLink.href = driveViewUrl;
    downloadPdfLink.setAttribute("aria-label", "Open in Google Drive");
    downloadPdfLink.setAttribute("title", "Open in Drive");
    downloadPdfLink.setAttribute("target", "_blank");
    downloadPdfLink.removeAttribute("download");
    downloadPdfLink.hidden = false;

    const fileUrl = `/api/pdf?id=${encodeURIComponent(fileId)}`;
    isViewingOfflineCopy = false;

    // 1. Check 512 MB / 14-day LRU on-device offline cache FIRST!
    if (window.UITOfflineCache && window.UITOfflineCache.isOfflineEnabled()) {
      const cachedResp = await window.UITOfflineCache.getCachedFile(fileUrl);
      if (cachedResp) {
        try {
          const ct = (cachedResp.headers.get("Content-Type") || "").toLowerCase();
          if (state.isImageFile || ct.startsWith("image/")) {
            state.isImageFile = true;
            const blob = await cachedResp.blob();
            if (cachedLocalBlobUrl) URL.revokeObjectURL(cachedLocalBlobUrl);
            cachedLocalBlobUrl = URL.createObjectURL(blob);
            if (!navigator.onLine) {
              downloadPdfLink.href = cachedLocalBlobUrl;
              downloadPdfLink.setAttribute("download", titleParam);
              downloadPdfLink.removeAttribute("target");
            }
            const img = await new Promise((resolve, reject) => {
              const el = new Image();
              el.onload = () => resolve(el);
              el.onerror = () => reject(new Error("Could not decode cached image."));
              el.src = cachedLocalBlobUrl;
            });
            state.imageObj = img;
            state.totalPages = 1;
            state.currentPage = 1;
            state.fileReady = true;
            isViewingOfflineCopy = true;
            state.pageTexts.set(1, "");
            pageInput.max = "1";
            pageCountText.textContent = "/ 1";
            pdfLoading.hidden = true;
            pdfError.hidden = true;
            pdfCanvas.hidden = false;
            await renderCurrentImage();
            return;
          }

          const cachedBlob = await cachedResp.blob();
          if (!window.pdfjsLib) {
            showCachedFallbackInStage(cachedBlob, false);
            return;
          }
          await configurePdfWorker();
          const ab = await cachedBlob.arrayBuffer();
          state.pdfDoc = await window.pdfjsLib.getDocument({ data: ab }).promise;
          state.fileReady = true;
          isViewingOfflineCopy = true;
          state.totalPages = state.pdfDoc.numPages;
          state.currentPage = 1;
          if (!navigator.onLine) {
            if (cachedLocalBlobUrl) URL.revokeObjectURL(cachedLocalBlobUrl);
            cachedLocalBlobUrl = URL.createObjectURL(cachedBlob);
            downloadPdfLink.href = cachedLocalBlobUrl;
            downloadPdfLink.setAttribute("download", titleParam);
            downloadPdfLink.removeAttribute("target");
          }
          pageInput.max = String(state.totalPages);
          pageCountText.textContent = `/ ${state.totalPages}`;
          pdfLoading.hidden = true;
          pdfError.hidden = true;
          pdfCanvas.hidden = false;
          await renderCurrentPage();
          return;
        } catch {
          // If cached copy failed with pdf.js offline, try browser native PDF blob fallback
          if (!navigator.onLine) {
            const retryResp = await window.UITOfflineCache.getCachedFile(fileUrl);
            if (retryResp) {
              const rawBlob = await retryResp.blob();
              showCachedFallbackInStage(rawBlob, state.isImageFile);
              return;
            }
          }
        }
      }
    }

    // 2. If offline and not in cache, show a clear friendly message
    if (!navigator.onLine) {
      setPdfError(
        "You're offline and this file isn't saved on your device yet. Please turn on your internet connection to open it once."
      );
      return;
    }

    if (!window.pdfjsLib) {
      setPdfError("PDF viewer library failed to load. Check your internet connection and refresh.");
      return;
    }

    await configurePdfWorker();

    try {
      if (state.isImageFile) {
        pdfLoadingText.textContent = "Loading image from Google Drive…";
        const resp = await fetch(fileUrl, { method: "GET", credentials: "omit" });
        if (!resp.ok) {
          const errJson = await resp.json().catch(() => null);
          throw new Error(
            (errJson && errJson.error) || `Failed to fetch file (HTTP ${resp.status}).`
          );
        }
        const blob = await resp.blob();
        cacheResponseBlobSafely(fileUrl, blob, "image/jpeg");
        const objUrl = URL.createObjectURL(blob);
        const img = await new Promise((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error("Could not decode this image."));
          el.src = objUrl;
        });
        state.imageObj = img;
        state.totalPages = 1;
        state.currentPage = 1;
        state.fileReady = true;
        state.pageTexts.set(1, "");
        pageInput.max = "1";
        pageCountText.textContent = "/ 1";
        pdfLoading.hidden = true;
        pdfError.hidden = true;
        pdfCanvas.hidden = false;
        await renderCurrentImage();
        return;
      }

      // Fast path: stream & Range-load PDF directly via pdf.js (Page 1 renders ASAP!)
      pdfLoadingText.textContent = "Streaming PDF for fast viewing…";
      try {
        const streamTask = window.pdfjsLib.getDocument({
          url: fileUrl,
          rangeChunkSize: 262144, // 256 KB chunks
          disableStream: false,
          disableAutoFetch: true,
        });
        state.pdfDoc = await streamTask.promise;
        // Silently save full PDF into 512 MB / 14d LRU offline cache in the background
        if (window.UITOfflineCache && window.UITOfflineCache.isOfflineEnabled()) {
          fetch(fileUrl, { method: "GET", credentials: "omit" })
            .then((r) => {
              if (!r.ok) return null;
              const ct = (r.headers.get("Content-Type") || "").toLowerCase();
              if (ct.includes("text/html")) return null;
              return r.blob().then((blob) => ({ blob, ct }));
            })
            .then((res) => {
              if (res && res.blob && res.blob.size > 0) {
                cacheResponseBlobSafely(fileUrl, res.blob, res.ct || "application/pdf");
              }
            })
            .catch(() => {});
        }
      } catch {
        // Fallback: fetch full file cleanly (also handles image files missing format param)
        const resp = await fetch(fileUrl, { method: "GET", credentials: "omit" });
        if (!resp.ok) {
          const errJson = await resp.json().catch(() => null);
          throw new Error(
            (errJson && errJson.error) || `Failed to fetch file (HTTP ${resp.status}).`
          );
        }
        const ct = (resp.headers.get("Content-Type") || "").toLowerCase();
        if (ct.startsWith("image/")) {
          state.isImageFile = true;
          const blob = await resp.blob();
          cacheResponseBlobSafely(fileUrl, blob, ct);
          const objUrl = URL.createObjectURL(blob);
          const img = await new Promise((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error("Could not decode this image."));
            el.src = objUrl;
          });
          state.imageObj = img;
          state.totalPages = 1;
          state.currentPage = 1;
          state.fileReady = true;
          state.pageTexts.set(1, "");
          pageInput.max = "1";
          pageCountText.textContent = "/ 1";
          pdfLoading.hidden = true;
          pdfError.hidden = true;
          pdfCanvas.hidden = false;
          await renderCurrentImage();
          return;
        }
        const fullBlob = await resp.blob();
        cacheResponseBlobSafely(fileUrl, fullBlob, ct || "application/pdf");
        const arrayBuffer = await fullBlob.arrayBuffer();
        state.pdfDoc = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      }

      state.fileReady = true;
      state.totalPages = state.pdfDoc.numPages;
      state.currentPage = 1;

      pageInput.max = String(state.totalPages);
      pageCountText.textContent = `/ ${state.totalPages}`;
      pdfLoading.hidden = true;
      pdfError.hidden = true;
      pdfCanvas.hidden = false;

      await renderCurrentPage();
    } catch (err) {
      setPdfError(
        err && err.message
          ? err.message
          : "Unable to load this PDF inside the tutor. Try opening it directly from the directory."
      );
    }
  }

  async function renderCurrentImage() {
    if (!state.imageObj) return;
    const img = state.imageObj;
    const origW = img.naturalWidth || img.width;
    const origH = img.naturalHeight || img.height;

    let cssScale = state.scale;
    if (state.zoomMode === "fit") {
      const stageWidth = Math.max(240, pdfStage.clientWidth - 36);
      cssScale = Math.min(2.0, Math.max(0.25, stageWidth / origW));
      state.scale = cssScale;
    }
    zoomLabel.textContent = `${Math.round(cssScale * 100)}%`;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const drawW = Math.max(1, Math.round(origW * cssScale));
    const drawH = Math.max(1, Math.round(origH * cssScale));

    pdfCanvas.width = Math.max(1, Math.round(drawW * dpr));
    pdfCanvas.height = Math.max(1, Math.round(drawH * dpr));
    pdfCanvas.style.width = `${drawW}px`;
    pdfCanvas.style.height = `${drawH}px`;

    const ctx = pdfCanvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, pdfCanvas.width, pdfCanvas.height);
    ctx.drawImage(img, 0, 0, pdfCanvas.width, pdfCanvas.height);

    pageInput.value = "1";
    tutorPageBadge.textContent = "Image";
    chatInput.placeholder = "Ask a doubt about this image...";
    textExtractStatus.textContent = isViewingOfflineCopy ? "Offline copy · Image" : "Full image mode";
    scannedBanner.hidden = true;
    renderChatFeed();
    updateControlsDisabled();
  }

  async function renderCurrentPage() {
    if (state.isImageFile) {
      return renderCurrentImage();
    }
    if (!state.pdfDoc) return;

    if (state.renderTask) {
      try {
        state.renderTask.cancel();
      } catch {
        // Ignore
      }
      state.renderTask = null;
    }

    const pageNum = state.currentPage;
    pageInput.value = String(pageNum);
    tutorPageBadge.textContent = `Page ${pageNum}`;
    chatInput.placeholder = `Ask a doubt about Page ${pageNum}...`;

    try {
      const page = await state.pdfDoc.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1 });

      let cssScale = state.scale;
      if (state.zoomMode === "fit") {
        const stageWidth = Math.max(240, pdfStage.clientWidth - 36);
        cssScale = Math.min(2.2, Math.max(0.45, stageWidth / baseViewport.width));
        state.scale = cssScale;
        zoomLabel.textContent = `${Math.round(cssScale * 100)}%`;
      } else {
        zoomLabel.textContent = `${Math.round(cssScale * 100)}%`;
      }

      let dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rawViewport = page.getViewport({ scale: cssScale * dpr });
      // Prevent oversized mobile canvas allocation on giant scanned pages
      if (rawViewport.width * rawViewport.height > 8_000_000) {
        dpr = Math.max(1, Math.sqrt(8_000_000 / ((rawViewport.width / dpr) * (rawViewport.height / dpr))));
      }
      const viewport = page.getViewport({ scale: cssScale * dpr });
      const ctx = pdfCanvas.getContext("2d", { alpha: false });

      pdfCanvas.width = Math.floor(viewport.width);
      pdfCanvas.height = Math.floor(viewport.height);
      pdfCanvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
      pdfCanvas.style.height = `${Math.floor(viewport.height / dpr)}px`;

      const renderTask = page.render({ canvasContext: ctx, viewport });
      state.renderTask = renderTask;
      await renderTask.promise;
      state.renderTask = null;

      // Update status cleanly — full PDF is read directly by Gemini Files API
      textExtractStatus.textContent = `${isViewingOfflineCopy ? "Offline copy" : "Full PDF mode"} · ${state.totalPages} ${state.totalPages === 1 ? "page" : "pages"}`;
      scannedBanner.hidden = true;

      renderChatFeed();
      updateControlsDisabled();

      // Silently prefetch the next page so Next Page flips feel instant
      if (pageNum < state.totalPages) {
        state.pdfDoc.getPage(pageNum + 1).catch(() => {});
      }
    } catch (err) {
      if (err && err.name === "RenderingCancelledException") return;
      textExtractStatus.textContent = "Render error";
    }
  }

  async function extractTextForPage(pageNum, pageObj) {
    if (state.pageTexts.has(pageNum)) {
      updateExtractStatus(state.pageTexts.get(pageNum));
      return;
    }
    try {
      const page = pageObj || (await state.pdfDoc.getPage(pageNum));
      const textContent = await page.getTextContent();
      const joined = (textContent.items || [])
        .map((item) => item.str + (item.hasEOL ? "\n" : " "))
        .join("")
        .replace(/[ \t]+/g, " ")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
      state.pageTexts.set(pageNum, joined);
      updateExtractStatus(joined);
    } catch {
      state.pageTexts.set(pageNum, "");
      updateExtractStatus("");
    }
  }

  function updateExtractStatus(text) {
    const len = (text || "").length;
    if (len < SCANNED_TEXT_THRESHOLD) {
      textExtractStatus.textContent = "Scanned page (image mode)";
      scannedBanner.hidden = false;
    } else {
      textExtractStatus.textContent = `${len.toLocaleString()} chars read`;
      scannedBanner.hidden = true;
    }
  }

  // Capture a compact JPEG snapshot from the rendered PDF canvas for scanned/handwritten pages
  function capturePageSnapshotBase64() {
    if (!pdfCanvas || pdfCanvas.hidden || !pdfCanvas.width || !pdfCanvas.height) {
      return "";
    }
    const maxEdge = 1280;
    const longEdge = Math.max(pdfCanvas.width, pdfCanvas.height);
    const scale = longEdge > maxEdge ? maxEdge / longEdge : 1;

    const tmp = document.createElement("canvas");
    tmp.width = Math.max(1, Math.round(pdfCanvas.width * scale));
    tmp.height = Math.max(1, Math.round(pdfCanvas.height * scale));
    const ctx = tmp.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, tmp.width, tmp.height);
    ctx.drawImage(pdfCanvas, 0, 0, tmp.width, tmp.height);

    const dataUrl = tmp.toDataURL("image/jpeg", 0.78);
    const commaIdx = dataUrl.indexOf(",");
    return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : "";
  }

  function goToPage(num) {
    if (!state.pdfDoc) return;
    const clamped = Math.min(state.totalPages, Math.max(1, Math.floor(num)));
    if (clamped === state.currentPage) {
      pageInput.value = String(clamped);
      return;
    }
    state.currentPage = clamped;
    pdfStage.scrollTop = 0;
    renderCurrentPage();
  }

  function updateControlsDisabled() {
    const ready = state.fileReady;
    const onCooldown = Date.now() < state.cooldownUntil;
    const lockTutor = !ready || state.isGenerating || onCooldown;

    prevPageBtn.disabled = !ready || !state.pdfDoc || state.isImageFile || state.currentPage <= 1;
    nextPageBtn.disabled = !ready || !state.pdfDoc || state.isImageFile || state.currentPage >= state.totalPages;
    pageInput.disabled = !ready || !state.pdfDoc || state.isImageFile;
    zoomOutBtn.disabled = !ready || (!state.pdfDoc && !state.imageObj);
    zoomInBtn.disabled = !ready || (!state.pdfDoc && !state.imageObj);
    fitWidthBtn.disabled = !ready || (!state.pdfDoc && !state.imageObj);

    modeBtns.forEach((btn) => {
      btn.disabled = lockTutor;
    });
    chatInput.disabled = !ready || state.isGenerating;
    sendChatBtn.disabled = lockTutor;
  }

  function startCooldown(ms = CLIENT_COOLDOWN_MS) {
    state.cooldownUntil = Date.now() + ms;
    clearInterval(state.cooldownTimer);
    updateCooldownUi();
    state.cooldownTimer = setInterval(updateCooldownUi, 250);
  }

  function updateCooldownUi() {
    const remaining = Math.ceil((state.cooldownUntil - Date.now()) / 1000);
    if (remaining <= 0) {
      clearInterval(state.cooldownTimer);
      state.cooldownTimer = null;
      cooldownHint.hidden = true;
      cooldownHint.textContent = "";
      updateControlsDisabled();
      return;
    }
    cooldownHint.textContent = `Cooldown: wait ${remaining}s before next request (protects free-tier quota).`;
    cooldownHint.hidden = false;
    updateControlsDisabled();
  }

  /* ---------- Safe Markdown + KaTeX Rendering ---------- */
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function renderRichContent(containerEl, markdownText) {
    const raw = String(markdownText || "").replace(/\r\n/g, "\n");
    if (!window.marked || !window.DOMPurify) {
      containerEl.textContent = raw;
      return;
    }

    // 1. Protect code blocks & inline code so `$` inside code is untouched
    const codeTokens = [];
    const stashCode = (match) => {
      const id = `@@CODE_TOKEN_${codeTokens.length}@@`;
      codeTokens.push(match);
      return id;
    };
    let protectedMd = raw
      .replace(/```[\s\S]*?```/g, stashCode)
      .replace(/`[^`\n]+`/g, stashCode);

    // 2. Protect LaTeX math BEFORE marked.parse() so `_`, `*`, `\\`, and `<` aren't mangled
    const mathTokens = [];
    const stashMath = (match, isDisplay) => {
      const id = `@@MATH_TOKEN_${mathTokens.length}@@`;
      mathTokens.push({ raw: match, isDisplay });
      return id;
    };

    // Display math first ($$...$$ and \[...\])
    protectedMd = protectedMd
      .replace(/\$\$([\s\S]+?)\$\$/g, (m) => stashMath(m, true))
      .replace(/\\\[([\s\S]+?)\\\]/g, (m) => stashMath(m, true));

    // Inline math ($...$ and \(...\)) — avoid matching lone currency like "$5 and $10"
    protectedMd = protectedMd
      .replace(/\\\(([\s\S]+?)\\\)/g, (m) => stashMath(m, false))
      .replace(/(^|[^\\$])\$(?!\s)([^\n$]+?)(?<!\s)\$(?!\$|\d)/g, (full, prefix, inner) => {
        // Keep the leading char outside the token
        const token = stashMath(`$${inner}$`, false);
        return `${prefix}${token}`;
      });

    // 3. Restore code tokens so marked renders code blocks properly
    protectedMd = protectedMd.replace(/@@CODE_TOKEN_(\d+)@@/g, (_, idx) => codeTokens[Number(idx)] || "");

    // 4. Parse Markdown & sanitize strictly with DOMPurify
    const html = window.marked.parse(protectedMd, {
      gfm: true,
      breaks: true,
    });
    containerEl.innerHTML = window.DOMPurify.sanitize(html, {
      USE_PROFILES: { html: true },
    });

    // 5. Restore exact un-mangled LaTeX safely inside text nodes (or rendered directly by KaTeX)
    const walker = document.createTreeWalker(containerEl, NodeFilter.SHOW_TEXT);
    const nodesToReplace = [];
    let current;
    while ((current = walker.nextNode())) {
      if (current.nodeValue && current.nodeValue.includes("@@MATH_TOKEN_")) {
        nodesToReplace.push(current);
      }
    }

    nodesToReplace.forEach((textNode) => {
      const text = textNode.nodeValue || "";
      const parts = text.split(/(@@MATH_TOKEN_\d+@@)/g);
      const frag = document.createDocumentFragment();
      parts.forEach((part) => {
        const match = part.match(/^@@MATH_TOKEN_(\d+)@@$/);
        if (!match) {
          if (part) frag.appendChild(document.createTextNode(part));
          return;
        }
        const entry = mathTokens[Number(match[1])];
        if (!entry) return;

        // Render directly via KaTeX when available for zero flicker / glitch-free output
        if (window.katex && typeof window.katex.renderToString === "function") {
          const expr = entry.raw
            .replace(/^\$\$|\$\$$/g, "")
            .replace(/^\\\[|\\\]$/g, "")
            .replace(/^\$|\$$/g, "")
            .replace(/^\\\(|\\\)$/g, "")
            .trim();
          const span = document.createElement("span");
          span.className = entry.isDisplay ? "math-display-wrap" : "math-inline-wrap";
          try {
            span.innerHTML = window.katex.renderToString(expr, {
              displayMode: entry.isDisplay,
              throwOnError: false,
              strict: "ignore",
            });
            frag.appendChild(span);
            return;
          } catch {
            // Fall through to raw text
          }
        }
        frag.appendChild(document.createTextNode(entry.raw));
      });
      textNode.parentNode?.replaceChild(frag, textNode);
    });
  }

  function getPageMessages(pageNum) {
    if (!state.pageChats.has(pageNum)) {
      state.pageChats.set(pageNum, []);
    }
    return state.pageChats.get(pageNum);
  }

  function renderChatFeed() {
    const msgs = getPageMessages(state.currentPage);
    clearChatBtn.hidden = msgs.length === 0;

    if (msgs.length === 0 && !state.isGenerating) {
      chatFeed.innerHTML = `
        <div class="chat-welcome">
          <p class="chat-welcome-title">Ready to study Page ${state.currentPage}?</p>
          <p class="chat-welcome-text">Click <strong>Teach This Page</strong> for a structured breakdown, or pick any quick mode above. Flip pages anytime using <code>←</code> / <code>→</code>.</p>
        </div>
      `;
      return;
    }

    chatFeed.innerHTML = "";
    msgs.forEach((msg, idx) => {
      const card = document.createElement("div");

      if (msg.role === "user") {
        card.className = "msg-card msg-user";
        card.textContent = msg.text;
      } else if (msg.role === "error") {
        card.className = "msg-card msg-error";
        card.textContent = msg.text;
      } else {
        card.className = "msg-card msg-assistant";
        const meta = document.createElement("div");
        meta.className = "msg-meta";

        const metaLeft = document.createElement("div");
        metaLeft.className = "msg-meta-left";
        const label = MODE_LABELS[msg.mode] || "Tutor";
        metaLeft.textContent = state.isImageFile
          ? `${label} · Image`
          : `${label} · Page ${state.currentPage}`;

        if (msg.cached) {
          const pill = document.createElement("span");
          pill.className = "msg-pill";
          pill.textContent = "Cached";
          metaLeft.appendChild(pill);
        }
        if (msg.fullPdf) {
          const docPill = document.createElement("span");
          docPill.className = "msg-pill is-scan";
          docPill.textContent = state.isImageFile ? "Image" : "Full PDF";
          metaLeft.appendChild(docPill);
        } else if (msg.usedImage) {
          const scanPill = document.createElement("span");
          scanPill.className = "msg-pill is-scan";
          scanPill.textContent = state.isImageFile ? "Image" : "Scanned";
          metaLeft.appendChild(scanPill);
        }

        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "msg-copy-btn";
        copyBtn.textContent = "Copy";
        copyBtn.addEventListener("click", () => {
          navigator.clipboard?.writeText(msg.text).then(
            () => showToast("Copied explanation!"),
            () => showToast("Could not copy automatically.")
          );
        });

        meta.appendChild(metaLeft);
        meta.appendChild(copyBtn);

        const body = document.createElement("div");
        body.className = "msg-markdown";
        renderRichContent(body, msg.text);

        card.appendChild(meta);
        card.appendChild(body);
      }

      chatFeed.appendChild(card);
      if (idx === msgs.length - 1 && !state.isGenerating) {
        chatFeed.scrollTo({ top: chatFeed.scrollHeight, behavior: "smooth" });
      }
    });

    if (state.isGenerating) {
      const loadingCard = document.createElement("div");
      loadingCard.className = "msg-card msg-loading";
      const label = state.isImageFile
        ? "Reading full image with Gemini…"
        : `Reading full PDF (focus: Page ${state.currentPage})…`;
      loadingCard.innerHTML = `<div class="preview-spinner" aria-hidden="true"></div><span>${label}</span>`;
      chatFeed.appendChild(loadingCard);
      chatFeed.scrollTo({ top: chatFeed.scrollHeight, behavior: "smooth" });
    }
  }

  /* ---------- Call POST /api/teach (Full PDF uploaded once via Gemini Files API) ---------- */
  async function askTutor(mode, userPrompt = "") {
    if (!state.fileReady || state.isGenerating) return;
    if (Date.now() < state.cooldownUntil) return;

    const pageNum = state.currentPage;
    const msgs = getPageMessages(pageNum);

    // Expand the bottom sheet automatically on small/squeezed screens so student sees the answer immediately
    if (isSheetMode()) {
      setSheetExpanded(true);
    }

    if (!navigator.onLine) {
      msgs.push({ role: "error", text: OFFLINE_AI_MSG });
      renderChatFeed();
      return;
    }

    const historyForRequest =
      mode === "followup"
        ? msgs
            .filter((m) => m.role === "user" || m.role === "assistant")
            .slice(-MAX_CLIENT_HISTORY)
            .map((m) => ({ role: m.role, text: m.text }))
        : [];

    if (mode === "followup") {
      msgs.push({ role: "user", text: userPrompt });
    }

    state.isGenerating = true;
    renderChatFeed();
    updateControlsDisabled();

    try {
      const resp = await fetch("/api/teach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        body: JSON.stringify({
          fileId,
          pageNum,
          mode,
          userPrompt,
          chatHistory: historyForRequest,
        }),
      });

      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data || data.error) {
        const errMsg =
          (data && data.error) || `Tutor request failed (HTTP ${resp.status}).`;
        if (resp.status === 429) {
          startCooldown(15000);
        }
        msgs.push({ role: "error", text: errMsg });
      } else {
        msgs.push({
          role: "assistant",
          mode,
          text: data.reply || "",
          cached: Boolean(data.cached),
          fullPdf: Boolean(data.fullPdf),
        });
        if (!data.cached && mode === "followup") {
          startCooldown(CLIENT_COOLDOWN_MS);
        } else if (!data.cached) {
          startCooldown(3000);
        }
      }
    } catch {
      msgs.push({
        role: "error",
        text: !navigator.onLine
          ? OFFLINE_AI_MSG
          : "Network error — could not reach the AI tutor. Please try again.",
      });
    } finally {
      state.isGenerating = false;
      renderChatFeed();
      updateControlsDisabled();
    }
  }

  /* ---------- Event Listeners ---------- */
  prevPageBtn.addEventListener("click", () => goToPage(state.currentPage - 1));
  nextPageBtn.addEventListener("click", () => goToPage(state.currentPage + 1));

  pageInput.addEventListener("change", () => {
    const val = Number(pageInput.value);
    if (Number.isFinite(val)) goToPage(val);
    else pageInput.value = String(state.currentPage);
  });

  zoomInBtn.addEventListener("click", () => {
    state.zoomMode = "custom";
    state.scale = Math.min(3.0, +(state.scale + 0.2).toFixed(2));
    renderCurrentPage();
  });

  zoomOutBtn.addEventListener("click", () => {
    state.zoomMode = "custom";
    state.scale = Math.max(0.45, +(state.scale - 0.2).toFixed(2));
    renderCurrentPage();
  });

  fitWidthBtn.addEventListener("click", () => {
    state.zoomMode = "fit";
    renderCurrentPage();
  });

  modeBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      askTutor(btn.dataset.mode);
    });
  });

  clearChatBtn.addEventListener("click", () => {
    state.pageChats.set(state.currentPage, []);
    renderChatFeed();
  });

  function updateCharCounter() {
    if (!chatCharCount) return;
    const len = chatInput.value.length;
    chatCharCount.textContent = `${len}/${MAX_FOLLOWUP_CHARS}`;
    chatCharCount.classList.toggle("is-near-limit", len >= 180);
  }

  chatForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = chatInput.value.trim();
    if (text.length < MIN_FOLLOWUP_CHARS || text.length > MAX_FOLLOWUP_CHARS) {
      if (chatValidationHint) {
        chatValidationHint.textContent =
          "Please ask a short question (4–200 characters) about this page.";
        chatValidationHint.hidden = false;
      }
      return;
    }
    if (chatValidationHint) {
      chatValidationHint.hidden = true;
      chatValidationHint.textContent = "";
    }
    chatInput.value = "";
    chatInput.style.height = "";
    updateCharCounter();
    askTutor("followup", text);
  });

  chatInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      chatForm.requestSubmit();
    }
  });

  chatInput.addEventListener("input", () => {
    chatInput.style.height = "auto";
    chatInput.style.height = `${Math.min(120, chatInput.scrollHeight)}px`;
    updateCharCounter();
    if (chatValidationHint && !chatValidationHint.hidden) {
      const len = chatInput.value.trim().length;
      if (len >= MIN_FOLLOWUP_CHARS && len <= MAX_FOLLOWUP_CHARS) {
        chatValidationHint.hidden = true;
        chatValidationHint.textContent = "";
      }
    }
  });

  /* ---------- Right-Pane Tabs (AI Tutor | Videos) ---------- */
  function cleanNoteTitleForSearch(rawTitle) {
    return String(rawTitle || "")
      .replace(/\.(pdf|png|jpe?g|webp|gif|bmp|docx?|pptx?|xlsx?|txt|md|rtf)$/i, "")
      .replace(/[_]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_VIDEO_QUERY_CHARS);
  }

  function extractPageTopic(pageText) {
    const cleaned = String(pageText || "")
      .replace(/\r/g, "")
      .replace(/[•·●▪◦■□]+/g, " ")
      .trim();
    if (cleaned.length < SCANNED_TEXT_THRESHOLD) {
      return "";
    }
    const lines = cleaned
      .split("\n")
      .map((l) => l.replace(/\s+/g, " ").trim())
      .filter((l) => l.length >= 4 && !/^\d+$/.test(l) && !/^page\s+\d+/i.test(l));

    if (lines.length === 0) return "";
    // Prefer a short, informative heading line; otherwise take the leading phrase
    const candidate = lines.find((l) => l.length >= 8 && l.length <= 75) || lines[0];
    return candidate
      .replace(/^[\d.\-–—:)\]]+\s*/, "")
      .replace(/[^\w\s\-+&()/.,]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 75);
  }

  function normalizeVideoQueryKey(query) {
    return String(query || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 60);
  }

  function switchStudyPanel(panel, { fromTabClick = false } = {}) {
    const target = panel === "videos" ? "videos" : "ai";

    // On small/squeezed screens: tapping a tab slides the bottom sheet UP;
    // tapping the already-active tab while expanded collapses it smoothly!
    if (isSheetMode() && fromTabClick) {
      if (state.sheetExpanded && state.activePanel === target) {
        setSheetExpanded(false);
        return;
      }
      setSheetExpanded(true);
    }

    state.activePanel = target;

    panelTabBtns.forEach((btn) => {
      const active = btn.dataset.panel === target;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });

    if (aiTabPanel) aiTabPanel.hidden = target !== "ai";
    if (videosTabPanel) videosTabPanel.hidden = target !== "videos";

    // Strict lazy-loading: only analyze concepts & fetch videos the first time the tab is opened
    if (target === "videos" && !state.videosLoadedOnce) {
      if (!navigator.onLine) {
        renderOfflineVideosNotice();
        return;
      }
      state.videosLoadedOnce = true;
      runConceptVideoSearch("note");
    }
  }

  async function collectSampleTextForNote() {
    if (state.isImageFile || !state.pdfDoc) {
      return state.pageTexts.get(state.currentPage) || "";
    }
    const maxSamplePages = Math.min(state.totalPages, 4);
    const pagesToRead = [];
    for (let p = 1; p <= maxSamplePages; p++) pagesToRead.push(p);
    if (!pagesToRead.includes(state.currentPage)) {
      pagesToRead.push(state.currentPage);
    }

    const parts = [];
    let totalLen = 0;
    for (const pageNum of pagesToRead) {
      if (!state.pageTexts.has(pageNum)) {
        try {
          const page = await state.pdfDoc.getPage(pageNum);
          const tc = await page.getTextContent();
          const joined = (tc.items || [])
            .map((item) => item.str + (item.hasEOL ? "\n" : " "))
            .join("")
            .replace(/[ \t]+/g, " ")
            .replace(/\n{3,}/g, "\n\n")
            .trim();
          state.pageTexts.set(pageNum, joined);
        } catch {
          state.pageTexts.set(pageNum, "");
        }
      }
      const txt = state.pageTexts.get(pageNum) || "";
      if (txt) {
        const chunk = `[Page ${pageNum}]\n${txt}`;
        parts.push(chunk);
        totalLen += chunk.length;
        if (totalLen >= 10000) break;
      }
    }
    return parts.join("\n\n").slice(0, 12000);
  }

  function renderConceptChips(concepts, cached, scope, pageNum) {
    if (!conceptsSection || !conceptsChips || !conceptsTitle || !conceptsCacheBadge) return;
    if (!Array.isArray(concepts) || concepts.length === 0) {
      conceptsSection.hidden = true;
      conceptsChips.innerHTML = "";
      return;
    }

    conceptsTitle.textContent =
      scope === "page" ? `Page ${pageNum} core concepts (AI)` : "Core concepts (AI)";
    conceptsCacheBadge.hidden = !cached;
    conceptsChips.innerHTML = "";

    concepts.forEach((concept) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "concept-chip";
      if (state.activeConcept.toLowerCase() === concept.toLowerCase()) {
        chip.classList.add("is-active");
      }
      chip.textContent = concept;
      chip.addEventListener("click", () => {
        state.activeConcept = concept;
        if (videoSearchInput) videoSearchInput.value = concept;
        Array.from(conceptsChips.querySelectorAll(".concept-chip")).forEach((el) => {
          el.classList.toggle("is-active", el.textContent === concept);
        });
        loadVideos(concept);
      });
      conceptsChips.appendChild(chip);
    });

    conceptsSection.hidden = false;
  }

  async function runConceptVideoSearch(scope = "note") {
    if (state.isLoadingVideos) return;
    if (!navigator.onLine) {
      renderOfflineVideosNotice();
      return;
    }

    const fallbackTitle = cleanNoteTitleForSearch(titleParam);
    const pageNum = state.currentPage;
    const cacheKey = scope === "page" ? `page:${pageNum}` : "note";

    if (!FILE_ID_REGEX.test(fileId)) {
      if (fallbackTitle) {
        if (videoSearchInput) videoSearchInput.value = fallbackTitle;
        loadVideos(fallbackTitle);
      }
      return;
    }

    // Reuse in-memory extracted concepts if already fetched in this tab session
    if (state.conceptsCache.has(cacheKey)) {
      const cached = state.conceptsCache.get(cacheKey);
      const bestConcept = cached.concepts[0] || fallbackTitle;
      state.activeConcept = cached.concepts[0] || "";
      renderConceptChips(cached.concepts, cached.cached, scope, pageNum);
      if (videoSearchInput && bestConcept) videoSearchInput.value = bestConcept;
      if (bestConcept) loadVideos(bestConcept);
      return;
    }

    state.isLoadingVideos = true;
    setVideoButtonsDisabled(true);
    if (videoStatusBar && videoStatusText && videoCachedBadge) {
      videoStatusBar.hidden = false;
      videoStatusText.textContent =
        scope === "page"
          ? `Analyzing Page ${pageNum} core concepts with Gemini…`
          : "Analyzing notes for core concepts with Gemini…";
      videoCachedBadge.hidden = true;
    }
    if (videosList) {
      videosList.innerHTML = `<div class="msg-card msg-loading"><div class="preview-spinner" aria-hidden="true"></div><span>Identifying core concepts in your notes…</span></div>`;
    }

    // If the PDF is still downloading when the user taps Videos immediately, wait for it
    if (!state.fileReady && state.pdfLoadPromise) {
      try {
        await state.pdfLoadPromise;
      } catch {
        // Proceed with title fallback below
      }
    }

    let sampleText = "";
    let pageImageBase64 = "";
    if (state.fileReady) {
      sampleText =
        scope === "page"
          ? state.pageTexts.get(pageNum) || ""
          : await collectSampleTextForNote();
      if (state.isImageFile || sampleText.trim().length < SCANNED_TEXT_THRESHOLD) {
        pageImageBase64 = capturePageSnapshotBase64();
      }
    }

    let concepts = [];
    let conceptsCached = false;

    if (sampleText || pageImageBase64) {
      try {
        const resp = await fetch("/api/video-concepts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "omit",
          body: JSON.stringify({
            fileId,
            scope,
            pageNum: scope === "page" ? pageNum : undefined,
            noteTitle: fallbackTitle,
            sampleText,
            pageImageBase64: pageImageBase64 || undefined,
          }),
        });
        const data = await resp.json().catch(() => null);
        if (resp.ok && data && Array.isArray(data.concepts) && data.concepts.length > 0) {
          concepts = data.concepts;
          conceptsCached = Boolean(data.cached);
          state.conceptsCache.set(cacheKey, {
            concepts,
            cached: conceptsCached,
            scope,
            pageNum,
          });
        }
      } catch {
        // Gracefully fall back to note title / page heading below
      }
    }

    state.isLoadingVideos = false;
    setVideoButtonsDisabled(false);

    if (concepts.length > 0) {
      state.activeConcept = concepts[0];
      renderConceptChips(concepts, conceptsCached, scope, pageNum);
      if (videoSearchInput) videoSearchInput.value = concepts[0];
      await loadVideos(concepts[0]);
      return;
    }

    // Fallback when Gemini is unavailable, rate-limited, or PDF has no readable content
    const extractedHeading =
      scope === "page" ? extractPageTopic(sampleText) : "";
    const query = extractedHeading || fallbackTitle;
    if (videoSearchInput && query) videoSearchInput.value = query;
    if (query) {
      await loadVideos(query);
    } else {
      renderVideoFallback(
        "Enter a topic above",
        "Type a subject or concept to find relevant YouTube lectures.",
        "https://www.youtube.com/results?search_query=engineering+lecture+tutorial"
      );
    }
  }

  panelTabBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      switchStudyPanel(btn.dataset.panel, { fromTabClick: true });
    });
  });

  function setVideoButtonsDisabled(disabled) {
    if (videoSearchBtn) videoSearchBtn.disabled = disabled;
    if (videoPageBtn) videoPageBtn.disabled = disabled;
  }

  function renderVideoFallback(title, message, fallbackUrl) {
    if (!videosList) return;
    videosList.innerHTML = "";

    const box = document.createElement("div");
    box.className = "video-fallback-box";

    const h = document.createElement("p");
    h.className = "video-fallback-title";
    h.textContent = title;

    const p = document.createElement("p");
    p.className = "video-fallback-text";
    p.textContent = message;

    box.appendChild(h);
    box.appendChild(p);

    if (fallbackUrl && /^https:\/\/www\.youtube\.com\//.test(fallbackUrl)) {
      const link = document.createElement("a");
      link.className = "video-action-btn is-watch";
      link.href = fallbackUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer nofollow";
      link.textContent = "Search on YouTube ↗";
      box.appendChild(link);
    }

    videosList.appendChild(box);
  }

  function sanitizeExternalYouTubeUrl(rawUrl, videoId) {
    if (typeof rawUrl === "string") {
      try {
        const parsed = new URL(rawUrl);
        if (
          parsed.protocol === "https:" &&
          (parsed.hostname === "www.youtube.com" || parsed.hostname === "youtube.com")
        ) {
          return parsed.toString();
        }
      } catch {
        // Fallback below
      }
    }
    return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
  }

  function sanitizeThumbUrl(rawUrl, videoId) {
    if (typeof rawUrl === "string") {
      try {
        const parsed = new URL(rawUrl);
        if (
          parsed.protocol === "https:" &&
          (parsed.hostname === "i.ytimg.com" || parsed.hostname.endsWith(".ytimg.com"))
        ) {
          return parsed.toString();
        }
      } catch {
        // Fallback below
      }
    }
    return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/mqdefault.jpg`;
  }

  function renderVideosResult(data) {
    if (!videosList || !videoStatusBar || !videoStatusText || !videoCachedBadge) return;

    const query = data.query || "";
    const videos = Array.isArray(data.videos) ? data.videos : [];
    const fallbackUrl =
      data.fallbackUrl ||
      `https://www.youtube.com/results?search_query=${encodeURIComponent(`${query} lecture tutorial`)}`;

    videoStatusBar.hidden = false;
    videoCachedBadge.hidden = !data.cached;

    if (data.quotaExceeded) {
      videoStatusText.textContent = `Showing direct search for "${query}"`;
      renderVideoFallback(
        "YouTube API limit reached",
        "Today's embedded search quota is used up (or API key is not configured yet). Open the search directly on YouTube.",
        fallbackUrl
      );
      return;
    }

    if (videos.length === 0) {
      videoStatusText.textContent = `No matches for "${query}"`;
      renderVideoFallback(
        "No matching lectures found",
        data.error || "Try a shorter topic keyword or search directly on YouTube.",
        fallbackUrl
      );
      return;
    }

    videoStatusText.textContent = `${videos.length} lectures for "${query}"`;
    videosList.innerHTML = "";

    videos.forEach((rawVideo) => {
      const videoId = String(rawVideo.videoId || "").trim();
      if (!YOUTUBE_VIDEO_ID_REGEX.test(videoId)) return;

      const title = String(rawVideo.title || "YouTube Lecture");
      const channelTitle = String(rawVideo.channelTitle || "YouTube");
      const thumbnail = sanitizeThumbUrl(rawVideo.thumbnail, videoId);
      const watchUrl = sanitizeExternalYouTubeUrl(rawVideo.url, videoId);

      const card = document.createElement("article");
      card.className = "video-card";

      const thumbBtn = document.createElement("button");
      thumbBtn.type = "button";
      thumbBtn.className = "video-thumb-btn";
      thumbBtn.setAttribute("aria-label", `Watch ${title}`);
      thumbBtn.addEventListener("click", () =>
        openVideoModal({ videoId, title, channelTitle, url: watchUrl })
      );

      const img = document.createElement("img");
      img.className = "video-thumb-img";
      img.src = thumbnail;
      img.alt = "";
      img.loading = "lazy";
      img.decoding = "async";

      const overlay = document.createElement("span");
      overlay.className = "video-play-overlay";
      overlay.setAttribute("aria-hidden", "true");
      overlay.innerHTML = `<span class="video-play-circle"><svg viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg></span>`;

      thumbBtn.appendChild(img);
      thumbBtn.appendChild(overlay);

      const body = document.createElement("div");
      body.className = "video-card-body";

      const textWrap = document.createElement("div");
      const h = document.createElement("h3");
      h.className = "video-card-title";
      h.textContent = title;
      const ch = document.createElement("p");
      ch.className = "video-card-channel";
      ch.textContent = channelTitle;
      textWrap.appendChild(h);
      textWrap.appendChild(ch);

      const actions = document.createElement("div");
      actions.className = "video-card-actions";

      const watchBtn = document.createElement("button");
      watchBtn.type = "button";
      watchBtn.className = "video-action-btn is-watch";
      watchBtn.textContent = "Watch Here";
      watchBtn.addEventListener("click", () =>
        openVideoModal({ videoId, title, channelTitle, url: watchUrl })
      );

      const openLink = document.createElement("a");
      openLink.className = "video-action-btn is-open";
      openLink.href = watchUrl;
      openLink.target = "_blank";
      openLink.rel = "noopener noreferrer nofollow";
      openLink.textContent = "Open on YouTube ↗";

      actions.appendChild(watchBtn);
      actions.appendChild(openLink);

      body.appendChild(textWrap);
      body.appendChild(actions);

      card.appendChild(thumbBtn);
      card.appendChild(body);
      videosList.appendChild(card);
    });
  }

  async function loadVideos(rawQuery) {
    if (state.isLoadingVideos) return;
    if (!navigator.onLine) {
      renderOfflineVideosNotice();
      return;
    }
    const query = String(rawQuery || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_VIDEO_QUERY_CHARS);

    if (!query) {
      showToast("Enter a topic to search YouTube lectures.");
      return;
    }

    if (!FILE_ID_REGEX.test(fileId)) {
      renderVideoFallback(
        "Note ID missing",
        "Open a valid note from the directory to search related lectures.",
        `https://www.youtube.com/results?search_query=${encodeURIComponent(`${query} lecture tutorial`)}`
      );
      return;
    }

    const cacheKey = normalizeVideoQueryKey(query);
    if (cacheKey && state.videoCache.has(cacheKey)) {
      renderVideosResult(state.videoCache.get(cacheKey));
      return;
    }

    state.isLoadingVideos = true;
    setVideoButtonsDisabled(true);
    if (videoStatusBar && videoStatusText && videoCachedBadge) {
      videoStatusBar.hidden = false;
      videoStatusText.textContent = `Searching lectures for "${query}"…`;
      videoCachedBadge.hidden = true;
    }
    if (videosList) {
      videosList.innerHTML = `<div class="msg-card msg-loading"><div class="preview-spinner" aria-hidden="true"></div><span>Finding related YouTube lectures…</span></div>`;
    }

    try {
      const apiUrl = `/api/videos?id=${encodeURIComponent(fileId)}&q=${encodeURIComponent(query)}`;
      const resp = await fetch(apiUrl, { method: "GET", credentials: "omit" });
      const data = await resp.json().catch(() => null);
      const fallbackUrl =
        (data && data.fallbackUrl) ||
        `https://www.youtube.com/results?search_query=${encodeURIComponent(`${query} lecture tutorial`)}`;

      if (!resp.ok || !data) {
        renderVideoFallback(
          "Could not load videos",
          (data && data.error) || `Request failed (HTTP ${resp.status}).`,
          fallbackUrl
        );
        return;
      }

      const result = {
        query,
        videos: Array.isArray(data.videos) ? data.videos : [],
        cached: Boolean(data.cached),
        quotaExceeded: Boolean(data.quotaExceeded),
        fallbackUrl,
        error: data.error || "",
      };

      if (cacheKey && !result.error) {
        state.videoCache.set(cacheKey, result);
      }
      renderVideosResult(result);
    } catch {
      if (!navigator.onLine) {
        renderOfflineVideosNotice();
      } else {
        renderVideoFallback(
          "Network error",
          "Could not reach the video finder right now. Try opening YouTube directly.",
          `https://www.youtube.com/results?search_query=${encodeURIComponent(`${query} lecture tutorial`)}`
        );
      }
    } finally {
      state.isLoadingVideos = false;
      setVideoButtonsDisabled(false);
    }
  }

  function openVideoModal(video) {
    if (!videoModal || !videoModalIframe) return;
    if (!navigator.onLine) {
      showToast(OFFLINE_VIDEOS_MSG);
      return;
    }
    videoModalTitle.textContent = video.title;
    videoModalChannel.textContent = video.channelTitle;
    videoModalExternal.href = video.url;
    videoModalIframe.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(
      video.videoId
    )}?rel=0&modestbranding=1&autoplay=1`;
    videoModal.hidden = false;
  }

  function closeVideoModal() {
    if (!videoModal || videoModal.hidden) return;
    videoModal.hidden = true;
    if (videoModalIframe) {
      videoModalIframe.src = "";
    }
  }

  if (videoSearchForm) {
    videoSearchForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const q = videoSearchInput.value.trim();
      state.activeConcept = q;
      if (conceptsChips) {
        Array.from(conceptsChips.querySelectorAll(".concept-chip")).forEach((el) => {
          el.classList.toggle(
            "is-active",
            el.textContent.toLowerCase() === q.toLowerCase()
          );
        });
      }
      loadVideos(q);
    });
  }

  if (videoPageBtn) {
    videoPageBtn.addEventListener("click", () => {
      runConceptVideoSearch("page");
    });
  }

  if (videoModalClose) videoModalClose.addEventListener("click", closeVideoModal);
  if (videoModalBackdrop) videoModalBackdrop.addEventListener("click", closeVideoModal);

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && videoModal && !videoModal.hidden) {
      closeVideoModal();
      return;
    }
    if (videoModal && !videoModal.hidden) return;
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (event.key === "ArrowLeft") goToPage(state.currentPage - 1);
    else if (event.key === "ArrowRight") goToPage(state.currentPage + 1);
  });

  let resizeTimer = null;
  window.addEventListener("resize", () => {
    if (!state.fileReady || state.zoomMode !== "fit") return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => renderCurrentPage(), 150);
  });

  // Init
  initTheme();
  syncTutorSettingsUi();
  initResizer();
  initBottomSheet();
  initNavbarNoteSearch();
  updateOnlineStatus();
  docTitle.textContent = titleParam;
  document.title = `${titleParam} — Teach this PDF`;
  if (videoSearchInput) {
    videoSearchInput.value = cleanNoteTitleForSearch(titleParam);
  }
  state.pdfLoadPromise = loadPdf();

  /* ---------- Navbar Note-Switcher Search Dropdown ---------- */
  function initNavbarNoteSearch() {
    if (!tutorNavSearch || !tutorSearchDropdown) return;

    const DIR_CACHE_KEY = "uit_notes_dir_cache_v1_CSE";
    const ALLOWED_HOSTS = new Set(["drive.google.com", "docs.google.com"]);
    let searchableItems = [];
    let directoryLoaded = false;
    let loadingDir = false;
    let activeOptIdx = -1;

    const normalizeSearch = (str) =>
      String(str || "")
        .toLowerCase()
        .replace(/['’`]/g, "")
        .replace(/[^a-z0-9\s]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    const compactSearch = (str) =>
      String(str || "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "");

    const escapeRx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    const highlightMatches = (text, query) => {
      const raw = String(text || "");
      const trimmed = String(query || "").trim();
      if (!trimmed) return escapeHtml(raw);
      const patterns = Array.from(
        new Set(
          trimmed
            .split(/\s+/)
            .filter(Boolean)
            .sort((a, b) => b.length - a.length)
            .map((term) => {
              const c = compactSearch(term);
              if (!c) return escapeRx(term);
              return c.length === 1
                ? escapeRx(c)
                : c.split("").map(escapeRx).join("[\\s\\-_./'’`]*");
            })
        )
      );
      if (!patterns.length) return escapeHtml(raw);
      const rx = new RegExp(`(${patterns.join("|")})`, "gi");
      let out = "";
      let last = 0;
      let m;
      while ((m = rx.exec(raw)) !== null) {
        if (!m[0].length) {
          rx.lastIndex += 1;
          continue;
        }
        out += escapeHtml(raw.slice(last, m.index));
        out += `<mark>${escapeHtml(m[0])}</mark>`;
        last = m.index + m[0].length;
      }
      out += escapeHtml(raw.slice(last));
      return out;
    };

    const getBadgeClass = (fmt) => {
      const f = String(fmt || "").toUpperCase();
      if (f === "PDF") return "is-pdf";
      if (IMAGE_FORMATS.has(f)) return "is-img";
      return "is-doc";
    };

    const safeDriveUrl = (raw) => {
      try {
        const u = new URL(String(raw || ""));
        if (u.protocol === "https:" && ALLOWED_HOSTS.has(u.hostname)) return u.toString();
      } catch {
        // Ignore
      }
      return "";
    };

    const extractId = (item, safeUrl) => {
      const rawId = item && typeof item.fileId === "string" ? item.fileId.trim() : "";
      if (FILE_ID_REGEX.test(rawId)) return rawId;
      try {
        const u = new URL(safeUrl);
        const m = u.pathname.match(/\/d\/([A-Za-z0-9_-]{10,80})/);
        if (m && m[1]) return m[1];
        const q = u.searchParams.get("id") || "";
        if (FILE_ID_REGEX.test(q)) return q;
      } catch {
        // Ignore
      }
      return "";
    };

    const flattenDirectory = (payload) => {
      const out = [];
      const seen = new Set();
      const pushEntry = (item, contextLabel) => {
        if (!item || typeof item !== "object") return;
        const url = safeDriveUrl(item.url);
        if (!url) return;
        const id = extractId(item, url);
        const dedupe = id || url;
        if (seen.has(dedupe)) return;
        seen.add(dedupe);
        const fmt = String(item.format || "FILE").toUpperCase();
        const isTeachable = (fmt === "PDF" || IMAGE_FORMATS.has(fmt)) && Boolean(id);
        out.push({
          fileId: id,
          title: String(item.title || "Untitled Note").trim(),
          context: [contextLabel, item.tag || ""].filter(Boolean).join(" · "),
          format: fmt,
          size: String(item.size || "").trim(),
          url,
          isTeachable,
          href: isTeachable
            ? `tutor.html?id=${encodeURIComponent(id)}&title=${encodeURIComponent(item.title || "Lecture Notes")}&format=${encodeURIComponent(fmt)}`
            : url,
        });
      };

      (Array.isArray(payload.recentlyUploaded) ? payload.recentlyUploaded : []).forEach((it) =>
        pushEntry(it, "Recently Uploaded")
      );
      (Array.isArray(payload.syllabus) ? payload.syllabus : []).forEach((it) =>
        pushEntry(it, "Syllabus")
      );
      (Array.isArray(payload.semesters) ? payload.semesters : []).forEach((sem) => {
        (Array.isArray(sem.papers) ? sem.papers : []).forEach((paper) => {
          const code = paper.code || sem.title || "";
          (Array.isArray(paper.notes) ? paper.notes : []).forEach((it) =>
            pushEntry(it, `${code} · Notes`)
          );
          (Array.isArray(paper.pyqs) ? paper.pyqs : []).forEach((it) =>
            pushEntry(it, `${code} · PYQs`)
          );
        });
      });

      return out;
    };

    const loadIndexFromCacheOrApi = async () => {
      if (directoryLoaded || loadingDir) return;
      try {
        const raw = localStorage.getItem(DIR_CACHE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.payload) {
            searchableItems = flattenDirectory(parsed.payload);
            directoryLoaded = true;
            return;
          }
        }
      } catch {
        // Ignore storage errors
      }

      loadingDir = true;
      renderSearchResults(tutorNavSearch.value);
      try {
        const resp = await fetch("/api/directory?dept=CSE", {
          method: "GET",
          headers: { Accept: "application/json" },
          credentials: "omit",
        });
        const payload = await resp.json().catch(() => null);
        if (resp.ok && payload && !payload.error) {
          searchableItems = flattenDirectory(payload);
          directoryLoaded = true;
          try {
            localStorage.setItem(
              DIR_CACHE_KEY,
              JSON.stringify({ payload, cachedAt: Date.now(), sig: "" })
            );
          } catch {
            // Ignore
          }
        }
      } catch {
        // Keep empty gracefully
      } finally {
        loadingDir = false;
        if (!tutorSearchDropdown.hidden) renderSearchResults(tutorNavSearch.value);
      }
    };

    const getMatches = (query) => {
      const trimmed = String(query || "").trim();
      if (!trimmed) {
        return searchableItems.slice(0, 8);
      }
      const terms = trimmed.toLowerCase().split(/\s+/).filter(Boolean);
      return searchableItems
        .filter((it) => {
          const hay = `${it.title} ${it.context} ${it.format}`.toLowerCase();
          const normHay = normalizeSearch(hay);
          const compHay = compactSearch(hay);
          return terms.every((t) => {
            if (hay.includes(t)) return true;
            const nt = normalizeSearch(t);
            if (nt && normHay.includes(nt)) return true;
            const ct = compactSearch(t);
            return Boolean(ct && compHay.includes(ct));
          });
        })
        .slice(0, 12);
    };

    const closeDropdown = (closeMobileBar = false) => {
      tutorSearchDropdown.hidden = true;
      tutorNavSearch.setAttribute("aria-expanded", "false");
      activeOptIdx = -1;
      if (closeMobileBar && navSearchWrap && navSearchWrap.classList.contains("is-open")) {
        navSearchWrap.classList.remove("is-open");
        if (tutorSearchToggleBtn) tutorSearchToggleBtn.setAttribute("aria-expanded", "false");
      }
    };

    const setActiveOption = (idx) => {
      const opts = Array.from(tutorSearchDropdown.querySelectorAll(".tutor-search-item"));
      if (!opts.length) {
        activeOptIdx = -1;
        return;
      }
      activeOptIdx = ((idx % opts.length) + opts.length) % opts.length;
      opts.forEach((el, i) => {
        el.classList.toggle("is-active-opt", i === activeOptIdx);
        if (i === activeOptIdx) el.scrollIntoView({ block: "nearest" });
      });
    };

    const renderSearchResults = (rawQuery) => {
      if (tutorSearchClear) tutorSearchClear.hidden = !rawQuery;
      tutorSearchDropdown.hidden = false;
      tutorNavSearch.setAttribute("aria-expanded", "true");
      activeOptIdx = -1;

      if (loadingDir) {
        tutorSearchDropdown.innerHTML = `<p class="tutor-search-status">Loading notes list…</p>`;
        return;
      }

      const matches = getMatches(rawQuery);
      if (!matches.length) {
        tutorSearchDropdown.innerHTML = `<p class="tutor-search-status">${
          directoryLoaded
            ? `No notes matched "${escapeHtml(String(rawQuery || "").trim())}".`
            : "Could not load notes list right now."
        }</p>`;
        return;
      }

      tutorSearchDropdown.innerHTML = matches
        .map((item) => {
          const isCurrent = item.fileId && item.fileId === fileId;
          const metaText = [item.context, item.format, item.size].filter(Boolean).join(" · ");
          const rightBadge = isCurrent
            ? `<span class="tutor-search-item-badge">Open</span>`
            : !item.isTeachable
              ? `<span class="tutor-search-item-badge">Drive ↗</span>`
              : "";
          const targetAttr = item.isTeachable
            ? ""
            : ` target="_blank" rel="noopener noreferrer nofollow"`;

          return `
            <a
              href="${escapeHtml(item.href)}"
              class="tutor-search-item${isCurrent ? " is-current" : ""}"
              role="option"
              aria-selected="false"${targetAttr}
            >
              <span class="file-type-badge ${getBadgeClass(item.format)}" aria-hidden="true">${escapeHtml(item.format.slice(0, 4))}</span>
              <span class="tutor-search-item-info">
                <span class="tutor-search-item-title">${highlightMatches(item.title, rawQuery)}</span>
                <span class="tutor-search-item-meta">${escapeHtml(metaText)}</span>
              </span>
              ${rightBadge}
            </a>
          `;
        })
        .join("");
    };

    tutorNavSearch.addEventListener("focus", () => {
      loadIndexFromCacheOrApi().then(() => renderSearchResults(tutorNavSearch.value));
      renderSearchResults(tutorNavSearch.value);
    });

    tutorNavSearch.addEventListener("input", () => {
      if (!directoryLoaded) loadIndexFromCacheOrApi();
      renderSearchResults(tutorNavSearch.value);
    });

    tutorNavSearch.addEventListener("keydown", (event) => {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setActiveOption(activeOptIdx + 1);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setActiveOption(activeOptIdx - 1);
      } else if (event.key === "Enter") {
        const opts = tutorSearchDropdown.querySelectorAll(".tutor-search-item");
        if (opts.length > 0) {
          event.preventDefault();
          const chosen = activeOptIdx >= 0 ? opts[activeOptIdx] : opts[0];
          if (chosen && chosen.href) {
            if (chosen.target === "_blank") {
              window.open(chosen.href, "_blank", "noopener,noreferrer");
            } else {
              window.location.href = chosen.href;
            }
          }
        }
      } else if (event.key === "Escape") {
        closeDropdown(true);
        tutorNavSearch.blur();
      }
    });

    if (tutorSearchClear) {
      tutorSearchClear.addEventListener("click", () => {
        tutorNavSearch.value = "";
        tutorNavSearch.focus();
        renderSearchResults("");
      });
    }

    if (tutorSearchToggleBtn && navSearchWrap) {
      tutorSearchToggleBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        const willOpen = !navSearchWrap.classList.contains("is-open");
        navSearchWrap.classList.toggle("is-open", willOpen);
        tutorSearchToggleBtn.setAttribute("aria-expanded", String(willOpen));
        if (willOpen) {
          loadIndexFromCacheOrApi();
          setTimeout(() => tutorNavSearch.focus(), 40);
          renderSearchResults(tutorNavSearch.value);
        } else {
          closeDropdown(false);
        }
      });
    }

    document.addEventListener("click", (event) => {
      if (
        navSearchWrap &&
        !navSearchWrap.contains(event.target) &&
        !(tutorSearchToggleBtn && tutorSearchToggleBtn.contains(event.target))
      ) {
        closeDropdown(true);
      }
    });

    document.addEventListener("keydown", (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (navSearchWrap && window.matchMedia("(max-width: 860px)").matches) {
          navSearchWrap.classList.add("is-open");
          if (tutorSearchToggleBtn) tutorSearchToggleBtn.setAttribute("aria-expanded", "true");
        }
        loadIndexFromCacheOrApi();
        tutorNavSearch.focus();
        tutorNavSearch.select();
      }
    });
  }
})();
