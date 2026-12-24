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
  const themeToggleBtn = document.getElementById("themeToggleBtn");
  const downloadPdfLink = document.getElementById("downloadPdfLink");
  const openDriveLink = document.getElementById("openDriveLink");
  const mobileTabBtns = Array.from(document.querySelectorAll(".mobile-tab-btn"));
  const tutorWorkspace = document.getElementById("tutorWorkspace");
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
  const pdfFallbackDriveLink = document.getElementById("pdfFallbackDriveLink");
  const pdfCanvas = document.getElementById("pdfCanvas");

  const tutorPageBadge = document.getElementById("tutorPageBadge");
  const textExtractStatus = document.getElementById("textExtractStatus");
  const clearChatBtn = document.getElementById("clearChatBtn");
  const modeBtns = Array.from(document.querySelectorAll(".mode-btn"));
  const scannedBanner = document.getElementById("scannedBanner");
  const chatFeed = document.getElementById("chatFeed");
  const chatForm = document.getElementById("chatForm");
  const chatInput = document.getElementById("chatInput");
  const chatCharCount = document.getElementById("chatCharCount");
  const chatValidationHint = document.getElementById("chatValidationHint");
  const sendChatBtn = document.getElementById("sendChatBtn");
  const cooldownHint = document.getElementById("cooldownHint");
  const toastEl = document.getElementById("toast");

  const params = new URLSearchParams(window.location.search);
  const fileId = (params.get("id") || "").trim();
  const titleParam = (params.get("title") || "Lecture Notes").trim();
  const formatParam = (params.get("format") || "PDF").trim().toUpperCase();
  const IMAGE_FORMATS = new Set(["JPG", "JPEG", "PNG", "WEBP", "GIF", "BMP"]);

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
  };

  let toastTimer = null;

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

  themeToggleBtn.addEventListener("click", () => {
    const next = getCurrentTheme() === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("uit_notes_theme", next);
    } catch {
      // Ignore storage errors
    }
  });

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 3000);
  }

  /* ---------- Mobile Tabs ---------- */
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

  function configurePdfWorker() {
    if (!window.pdfjsLib) return;
    // Same-origin Blob wrapper cleanly avoids cross-origin Worker restrictions
    try {
      const workerBlob = new Blob([`importScripts("${PDF_WORKER_URL}");`], {
        type: "application/javascript",
      });
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(workerBlob);
    } catch {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER_URL;
    }
  }

  async function loadPdf() {
    if (!FILE_ID_REGEX.test(fileId)) {
      setPdfError("Missing or invalid Google Drive file ID. Go back to the directory and click 'Teach' on a PDF.");
      return;
    }

    const driveViewUrl = `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`;
    const driveDownloadUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`;
    openDriveLink.href = driveViewUrl;
    openDriveLink.hidden = false;
    downloadPdfLink.href = driveDownloadUrl;
    downloadPdfLink.hidden = false;
    pdfFallbackDriveLink.href = driveViewUrl;
    pdfFallbackDriveLink.hidden = false;

    if (!window.pdfjsLib) {
      setPdfError("PDF viewer library failed to load. Check your internet connection and refresh.");
      return;
    }

    configurePdfWorker();

    try {
      pdfLoadingText.textContent = state.isImageFile
        ? "Loading image from Google Drive…"
        : "Loading PDF from Google Drive…";
      const fileUrl = `/api/pdf?id=${encodeURIComponent(fileId)}`;
      const resp = await fetch(fileUrl, { method: "GET", credentials: "omit" });
      if (!resp.ok) {
        const errJson = await resp.json().catch(() => null);
        throw new Error(
          (errJson && errJson.error) || `Failed to fetch file (HTTP ${resp.status}).`
        );
      }

      const contentType = (resp.headers.get("Content-Type") || "").toLowerCase();
      if (state.isImageFile || contentType.startsWith("image/")) {
        state.isImageFile = true;
        const blob = await resp.blob();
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

      const arrayBuffer = await resp.arrayBuffer();
      const loadingTask = window.pdfjsLib.getDocument({ data: arrayBuffer });
      state.pdfDoc = await loadingTask.promise;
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
          : "Unable to load this PDF inside the tutor. Try opening it directly in Google Drive."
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
    textExtractStatus.textContent = "Image mode (reads text & diagrams)";
    scannedBanner.hidden = false;
    scannedBanner.textContent =
      "Image note loaded — Gemini will read the handwriting, text & diagrams directly from the image.";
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

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale: cssScale * dpr });
      const ctx = pdfCanvas.getContext("2d");

      pdfCanvas.width = Math.floor(viewport.width);
      pdfCanvas.height = Math.floor(viewport.height);
      pdfCanvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
      pdfCanvas.style.height = `${Math.floor(viewport.height / dpr)}px`;

      const renderTask = page.render({ canvasContext: ctx, viewport });
      state.renderTask = renderTask;
      await renderTask.promise;
      state.renderTask = null;

      await extractTextForPage(pageNum, page);
      renderChatFeed();
      updateControlsDisabled();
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

    prevPageBtn.disabled = !ready || state.isImageFile || state.currentPage <= 1;
    nextPageBtn.disabled = !ready || state.isImageFile || state.currentPage >= state.totalPages;
    pageInput.disabled = !ready || state.isImageFile;
    zoomOutBtn.disabled = !ready;
    zoomInBtn.disabled = !ready;
    fitWidthBtn.disabled = !ready;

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
    if (window.marked && window.DOMPurify) {
      const html = window.marked.parse(String(markdownText || ""), {
        gfm: true,
        breaks: true,
      });
      containerEl.innerHTML = window.DOMPurify.sanitize(html, {
        USE_PROFILES: { html: true },
      });
    } else {
      containerEl.textContent = String(markdownText || "");
    }

    if (typeof window.renderMathInElement === "function") {
      try {
        window.renderMathInElement(containerEl, {
          delimiters: [
            { left: "$$", right: "$$", display: true },
            { left: "$", right: "$", display: false },
            { left: "\\(", right: "\\)", display: false },
            { left: "\\[", right: "\\]", display: true },
          ],
          throwOnError: false,
          ignoredTags: ["script", "noscript", "style", "textarea", "pre", "code"],
        });
      } catch {
        // Leave raw math text if KaTeX hits an unexpected token
      }
    }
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
        metaLeft.textContent = `${label} · Page ${state.currentPage}`;

        if (msg.cached) {
          const pill = document.createElement("span");
          pill.className = "msg-pill";
          pill.textContent = "Cached";
          metaLeft.appendChild(pill);
        }
        if (msg.usedImage) {
          const scanPill = document.createElement("span");
          scanPill.className = "msg-pill is-scan";
          scanPill.textContent = "Scanned";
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
        card.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    });

    if (state.isGenerating) {
      const loadingCard = document.createElement("div");
      loadingCard.className = "msg-card msg-loading";
      loadingCard.innerHTML = `<div class="preview-spinner" aria-hidden="true"></div><span>Thinking through Page ${state.currentPage}…</span>`;
      chatFeed.appendChild(loadingCard);
      loadingCard.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }

  /* ---------- Call POST /api/teach ---------- */
  async function askTutor(mode, userPrompt = "") {
    if (!state.fileReady || state.isGenerating) return;
    if (Date.now() < state.cooldownUntil) return;

    const pageNum = state.currentPage;
    const msgs = getPageMessages(pageNum);
    const pageText = state.pageTexts.get(pageNum) || "";
    const needsImage = state.isImageFile || pageText.length < SCANNED_TEXT_THRESHOLD;
    const pageImageBase64 = needsImage ? capturePageSnapshotBase64() : "";

    // Switch to Tutor tab automatically on mobile so student sees the answer immediately
    if (window.matchMedia("(max-width: 860px)").matches) {
      tutorWorkspace.dataset.activeTab = "tutor";
      mobileTabBtns.forEach((b) => {
        const active = b.dataset.tab === "tutor";
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-pressed", String(active));
      });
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
          pageText,
          pageImageBase64: pageImageBase64 || undefined,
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
          usedImage: Boolean(pageImageBase64),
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
        text: "Network error — could not reach the AI tutor. Please try again.",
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

  document.addEventListener("keydown", (event) => {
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
  initResizer();
  docTitle.textContent = titleParam;
  document.title = `${titleParam} — Teach this PDF`;
  loadPdf();
})();
