(() => {
  const config = window.APP_CONFIG || {};
  const sampleData = Array.isArray(window.DIRECTORY_DATA) ? window.DIRECTORY_DATA : [];
  const apiEndpoint = String(config.API_ENDPOINT || "/api/directory").trim();
  const uploadEndpoint = String(config.UPLOAD_ENDPOINT || "/api/upload").trim();
  const department = String(config.DEPARTMENT || "CSE").trim();
  const isFileProtocol = window.location.protocol === "file:";
  const ALLOWED_HOSTS = new Set(["drive.google.com", "docs.google.com"]);
  const MAX_RAW_SELECT_BYTES = 25 * 1024 * 1024; // 25 MB before compression
  const MAX_UPLOAD_BYTES = 6 * 1024 * 1024; // 6 MB after compression
  const MAX_FILES_PER_BATCH = 10;

  const IMAGE_EXTS = new Set(["jpg", "jpeg", "png", "webp", "gif", "bmp", "tif", "tiff", "avif", "heic", "heif"]);
  const COMPRESSIBLE_IMAGE_EXTS = new Set(["jpg", "jpeg", "png", "webp", "bmp"]);
  const DOC_EXTS = new Set(["pdf", "doc", "docx", "ppt", "pptx", "xls", "xlsx", "odt", "odp", "ods", "rtf", "txt", "md", "csv"]);

  const COMPRESSION_PRESETS = {
    max: { maxEdge: 1650, maxShortEdge: 720, webpQuality: 0.62, jpegQuality: 0.64, label: "Max compression" },
    balanced: { maxEdge: 2000, maxShortEdge: 960, webpQuality: 0.74, jpegQuality: 0.76, label: "Balanced" },
    light: { maxEdge: 2560, maxShortEdge: 1280, webpQuality: 0.85, jpegQuality: 0.86, label: "High detail" },
  };

  const setupBanner = document.getElementById("setupBanner");
  const searchInput = document.getElementById("searchInput");
  const clearSearchBtn = document.getElementById("clearSearchBtn");
  const filterBtns = Array.from(document.querySelectorAll(".filter-btn"));
  const quickNav = document.getElementById("quickNav");
  const resultsStatus = document.getElementById("resultsStatus");
  const refreshBtn = document.getElementById("refreshBtn");
  const loadingState = document.getElementById("loadingState");
  const errorState = document.getElementById("errorState");
  const errorText = document.getElementById("errorText");
  const retryBtn = document.getElementById("retryBtn");
  const directoryRoot = document.getElementById("directoryRoot");
  const recentSection = document.getElementById("recentSection");
  const emptyState = document.getElementById("emptyState");
  const emptyTitle = document.getElementById("emptyTitle");
  const emptyText = document.getElementById("emptyText");
  const emptyResetBtn = document.getElementById("emptyResetBtn");
  const storageNotice = document.getElementById("storageNotice");

  // Upload modal elements
  const uploadBtn = document.getElementById("uploadBtn");
  const uploadModal = document.getElementById("uploadModal");
  const closeUploadBtn = document.getElementById("closeUploadBtn");
  const cancelUploadBtn = document.getElementById("cancelUploadBtn");
  const dropZone = document.getElementById("dropZone");
  const fileInput = document.getElementById("fileInput");
  const compressionMode = document.getElementById("compressionMode");
  const uploadTagInput = document.getElementById("uploadTagInput");
  const uploadError = document.getElementById("uploadError");
  const uploadQueueWrap = document.getElementById("uploadQueueWrap");
  const uploadSummaryText = document.getElementById("uploadSummaryText");
  const clearQueueBtn = document.getElementById("clearQueueBtn");
  const uploadQueueList = document.getElementById("uploadQueueList");
  const submitUploadBtn = document.getElementById("submitUploadBtn");

  // Share modal elements
  const shareBtn = document.getElementById("shareBtn");
  const shareModal = document.getElementById("shareModal");
  const closeShareBtn = document.getElementById("closeShareBtn");
  const sharePreview = document.getElementById("sharePreview");
  const shareWhatsapp = document.getElementById("shareWhatsapp");
  const shareTelegram = document.getElementById("shareTelegram");
  const shareX = document.getElementById("shareX");
  const shareLinkedin = document.getElementById("shareLinkedin");
  const copyShareBtn = document.getElementById("copyShareBtn");
  const nativeShareBtn = document.getElementById("nativeShareBtn");
  const toastEl = document.getElementById("toast");

  const SHARE_MESSAGE =
    "Stop begging the group chat for PDFs before exams 😅\nAll UIT Burdwan CSE Notes & PYQs in one clean, searchable place — made with ❤️ by Roll No 56!";

  const state = {
    semesters: [],
    recentlyUploaded: [],
    storageBytes: null,
    updatedAt: "",
    query: "",
    type: "all", // "all" | "notes" | "pyqs"
    collapsed: new Set(),
    loading: false,
    error: "",
    isLiveMode: !isFileProtocol,
  };

  let toastTimer = null;
  let uploadQueue = []; // array of { id, rawFile, ext, fileName, mimeType, blob, previewUrl, isImage, statsText, note, status, errorMsg }
  let uploadQueueSeq = 0;
  let isUploadingBatch = false;

  const ICONS = {
    notes: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"></path></svg>`,
    pyqs: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line></svg>`,
    chevron: `<svg class="chevron-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>`,
    external: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7"></path><path d="M7 7h10v10"></path></svg>`,
    upload: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line></svg>`,
    close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"></path><path d="m6 6 12 12"></path></svg>`,
    download: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>`,
  };

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function formatBytes(bytes) {
    const num = Number(bytes);
    if (!num || num <= 0) return "0 B";
    if (num < 1024) return `${num} B`;
    if (num < 1024 * 1024) return `${Math.round(num / 1024)} KB`;
    return `${(num / (1024 * 1024)).toFixed(2)} MB`;
  }

  function sanitizeExternalUrl(rawUrl) {
    if (typeof rawUrl !== "string") return "";
    const trimmed = rawUrl.trim();
    if (!trimmed) return "";
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "https:") return "";
      if (!ALLOWED_HOSTS.has(parsed.hostname)) return "";
      return parsed.toString();
    } catch {
      return "";
    }
  }

  // Derive a safe direct-download URL from a validated Google Drive / Docs view URL
  function buildDownloadUrl(safeViewUrl) {
    if (!safeViewUrl) return "";
    try {
      const parsed = new URL(safeViewUrl);
      const idMatch = parsed.pathname.match(/\/d\/([A-Za-z0-9_-]{10,})/);
      if (parsed.hostname === "drive.google.com") {
        const id = (idMatch && idMatch[1]) || parsed.searchParams.get("id");
        if (id && /^[A-Za-z0-9_-]{10,}$/.test(id)) {
          return `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`;
        }
      }
      if (parsed.hostname === "docs.google.com" && idMatch && idMatch[1]) {
        const id = encodeURIComponent(idMatch[1]);
        if (parsed.pathname.startsWith("/document/")) {
          return `https://docs.google.com/document/d/${id}/export?format=pdf`;
        }
        if (parsed.pathname.startsWith("/presentation/")) {
          return `https://docs.google.com/presentation/d/${id}/export/pdf`;
        }
        if (parsed.pathname.startsWith("/spreadsheets/")) {
          return `https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`;
        }
      }
    } catch {
      return "";
    }
    return "";
  }

  function highlightText(text, query) {
    const raw = String(text);
    const trimmed = query.trim();
    if (!trimmed) return escapeHtml(raw);

    const terms = Array.from(new Set(trimmed.split(/\s+/).filter(Boolean)))
      .sort((a, b) => b.length - a.length)
      .map(escapeRegExp);
    if (!terms.length) return escapeHtml(raw);

    const regex = new RegExp(`(${terms.join("|")})`, "gi");
    let result = "";
    let lastIndex = 0;
    let match;

    while ((match = regex.exec(raw)) !== null) {
      result += escapeHtml(raw.slice(lastIndex, match.index));
      result += `<mark>${escapeHtml(match[0])}</mark>`;
      lastIndex = match.index + match[0].length;
    }

    result += escapeHtml(raw.slice(lastIndex));
    return result;
  }

  function matchesAllTerms(searchable, terms) {
    if (!terms.length) return true;
    const haystack = searchable.toLowerCase();
    return terms.every((term) => haystack.includes(term));
  }

  function showToast(message) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 3400);
  }

  function getPaperKey(semester, paper) {
    return `${semester.id || semester.title}::${paper.code}`;
  }

  function normalizeSemesters(rawSemesters) {
    if (!Array.isArray(rawSemesters)) return [];
    const cleaned = [];

    rawSemesters.forEach((semester, index) => {
      const papers = [];
      (semester.papers || []).forEach((paper) => {
        const notes = Array.isArray(paper.notes) ? paper.notes : [];
        const pyqs = Array.isArray(paper.pyqs) ? paper.pyqs : [];
        if (notes.length === 0 && pyqs.length === 0) return;
        papers.push({
          code: String(paper.code || "").trim(),
          name: String(paper.name || "").trim(),
          notes,
          pyqs,
        });
      });

      if (papers.length === 0) return;
      cleaned.push({
        id: String(semester.id || `sem-${index + 1}`),
        title: String(semester.title || "").trim(),
        papers,
      });
    });

    return cleaned;
  }

  function renderQuickNav(semesters) {
    const links = [];
    semesters.forEach((semester) => {
      semester.papers.forEach((paper) => {
        const key = getPaperKey(semester, paper);
        links.push(
          `<a class="quick-link" href="#paper-${encodeURIComponent(key)}" data-key="${escapeHtml(key)}">${escapeHtml(paper.code)}</a>`
        );
      });
    });
    quickNav.innerHTML = links.join("");
  }

  function renderResourceItem(item, query) {
    const safeUrl = sanitizeExternalUrl(item.url);
    const downloadUrl = buildDownloadUrl(safeUrl);
    const tagHtml = item.tag ? `<span class="meta-pill">${highlightText(item.tag, query)}</span>` : "";
    const formatHtml = item.format ? `<span>${escapeHtml(item.format)}</span>` : "";
    const sizeHtml = item.size ? `<span>· ${escapeHtml(item.size)}</span>` : "";
    const sampleHtml = item.sample ? `<span class="meta-pill sample-pill">Sample</span>` : "";

    if (safeUrl) {
      const downloadBtnHtml = downloadUrl
        ? `<a class="action-btn action-download" href="${escapeHtml(downloadUrl)}" target="_blank" rel="noopener noreferrer nofollow" aria-label="Download ${escapeHtml(item.title)}" title="Download">${ICONS.download}<span class="action-label">Download</span></a>`
        : "";

      return `
        <li>
          <div class="resource-item">
            <a class="resource-main" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer nofollow">
              <div class="resource-info">
                <span class="resource-title">${highlightText(item.title, query)}</span>
                <span class="resource-meta">${tagHtml}${formatHtml}${sizeHtml}${sampleHtml}</span>
              </div>
            </a>
            <div class="resource-actions">
              ${downloadBtnHtml}
              <a class="action-btn action-open" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer nofollow" aria-label="Open ${escapeHtml(item.title)}" title="Open">
                <span class="action-label">Open</span>${ICONS.external}
              </a>
            </div>
          </div>
        </li>
      `;
    }

    return `
      <li>
        <a class="resource-item" href="#" data-placeholder="true" data-title="${escapeHtml(item.title)}">
          <div class="resource-info">
            <span class="resource-title">${highlightText(item.title, query)}</span>
            <span class="resource-meta">${tagHtml}${formatHtml}${sizeHtml}${sampleHtml}</span>
          </div>
          <span class="resource-action">Preview${ICONS.external}</span>
        </a>
      </li>
    `;
  }

  function renderSubsection(kind, title, items, query) {
    const listContent = items.map((item) => renderResourceItem(item, query)).join("");

    return `
      <div class="subsection subsection-${kind}">
        <div class="subsection-header">
          <h4 class="subsection-title">
            <span class="subsection-icon">${ICONS[kind]}</span>
            <span>${title}</span>
          </h4>
          <span class="subsection-count">${items.length}</span>
        </div>
        <ul class="resource-list">${listContent}</ul>
      </div>
    `;
  }

  function renderRecentSection(rawQuery, terms) {
    if (state.loading || state.error) {
      recentSection.hidden = true;
      recentSection.innerHTML = "";
      return 0;
    }

    const matchedRecent = state.recentlyUploaded.filter((item) => {
      if (!terms.length) return true;
      return matchesAllTerms(
        `recently uploaded unorganised ${item.title} ${item.tag || ""} ${item.format || ""}`,
        terms
      );
    });

    // When searching with no matches in recently uploaded, hide it cleanly.
    // When NOT searching, always keep Recently Uploaded (Unorganised) visible to viewers!
    if (terms.length > 0 && matchedRecent.length === 0) {
      recentSection.hidden = true;
      recentSection.innerHTML = "";
      return 0;
    }

    const bodyContent = matchedRecent.length > 0
      ? `<ul class="resource-list">${matchedRecent.map((item) => renderResourceItem(item, rawQuery)).join("")}</ul>`
      : `<p class="recent-empty">No unorganised uploads yet. Have notes or PYQs to share? Click <strong>Upload</strong> to add them here!</p>`;

    recentSection.hidden = false;
    recentSection.innerHTML = `
      <div class="recent-card">
        <div class="recent-header">
          <div class="recent-title-group">
            <h2 class="recent-title">Recently Uploaded</h2>
            <span class="recent-badge">Unorganised</span>
            ${matchedRecent.length > 0 ? `<span class="subsection-count">${matchedRecent.length}</span>` : ""}
          </div>
          <button type="button" class="refresh-btn" data-open-upload="true">
            ${ICONS.upload}
            <span>Upload file</span>
          </button>
        </div>
        <div class="recent-body">
          ${bodyContent}
        </div>
      </div>
    `;

    return matchedRecent.length;
  }

  function formatStorageGb(bytes) {
    const num = Number(bytes);
    if (!Number.isFinite(num) || num < 0) return "";
    const gb = num / (1024 * 1024 * 1024);
    if (gb === 0) return "0.00 GB";
    if (gb < 0.001) return "< 0.001 GB";
    if (gb < 0.1) return `${gb.toFixed(3)} GB`;
    return `${gb.toFixed(2)} GB`;
  }

  function renderStorageFooter() {
    if (!storageNotice) return;
    if (state.storageBytes === null || !Number.isFinite(state.storageBytes)) {
      storageNotice.hidden = true;
      storageNotice.textContent = "";
      return;
    }
    storageNotice.textContent = `Contributing my ${formatStorageGb(state.storageBytes)} for you`;
    storageNotice.hidden = false;
  }

  function render() {
    clearSearchBtn.hidden = !state.query;
    loadingState.hidden = !state.loading;
    errorState.hidden = state.loading || !state.error;
    refreshBtn.hidden = !state.isLiveMode;
    refreshBtn.classList.toggle("is-spinning", state.loading);
    renderStorageFooter();

    if (state.loading) {
      directoryRoot.innerHTML = "";
      recentSection.hidden = true;
      emptyState.hidden = true;
      resultsStatus.textContent = "Loading notes…";
      return;
    }

    if (state.error) {
      directoryRoot.innerHTML = "";
      recentSection.hidden = true;
      emptyState.hidden = true;
      errorText.textContent = state.error;
      resultsStatus.textContent = "";
      return;
    }

    const rawQuery = state.query.trim();
    const terms = rawQuery ? rawQuery.toLowerCase().split(/\s+/).filter(Boolean) : [];
    const isFiltering = terms.length > 0 || state.type !== "all";

    let totalVisiblePapers = 0;
    let totalVisibleNotes = 0;
    let totalVisiblePyqs = 0;

    const semesterHtmlParts = [];

    state.semesters.forEach((semester) => {
      const paperCards = [];

      semester.papers.forEach((paper) => {
        const paperMeta = `${semester.title} ${paper.code} ${paper.name}`;
        const paperDirectlyMatches = terms.length > 0 && matchesAllTerms(paperMeta, terms);

        const matchedNotes = paper.notes.filter((item) => {
          if (paperDirectlyMatches) return true;
          return matchesAllTerms(
            `${paperMeta} notes ${item.title} ${item.tag || ""} ${item.format || ""}`,
            terms
          );
        });

        const matchedPyqs = paper.pyqs.filter((item) => {
          if (paperDirectlyMatches) return true;
          return matchesAllTerms(
            `${paperMeta} pyq pyqs question paper ${item.title} ${item.tag || ""} ${item.format || ""}`,
            terms
          );
        });

        const allowNotes = state.type === "all" || state.type === "notes";
        const allowPyqs = state.type === "all" || state.type === "pyqs";

        const visibleNotes = allowNotes ? matchedNotes : [];
        const visiblePyqs = allowPyqs ? matchedPyqs : [];

        if (visibleNotes.length === 0 && visiblePyqs.length === 0) {
          return;
        }

        totalVisiblePapers += 1;
        totalVisibleNotes += visibleNotes.length;
        totalVisiblePyqs += visiblePyqs.length;

        const key = getPaperKey(semester, paper);
        const isCollapsed = !terms.length && state.collapsed.has(key);
        const showNotesSection = visibleNotes.length > 0;
        const showPyqsSection = visiblePyqs.length > 0;
        const bodyClasses =
          showNotesSection && showPyqsSection ? "paper-body" : "paper-body single-column";

        const countParts = [];
        if (showNotesSection) {
          countParts.push(`${visibleNotes.length} ${visibleNotes.length === 1 ? "Note" : "Notes"}`);
        }
        if (showPyqsSection) {
          countParts.push(`${visiblePyqs.length} ${visiblePyqs.length === 1 ? "PYQ" : "PYQs"}`);
        }

        const nameHtml = paper.name
          ? `<h3 class="paper-name">${highlightText(paper.name, rawQuery)}</h3>`
          : "";

        paperCards.push(`
          <article class="paper-card${isCollapsed ? " is-collapsed" : ""}" id="paper-${encodeURIComponent(key)}" data-key="${escapeHtml(key)}">
            <button type="button" class="paper-header" aria-expanded="${!isCollapsed}" data-toggle-key="${escapeHtml(key)}">
              <div class="paper-title-group">
                <span class="paper-code">${highlightText(paper.code, rawQuery)}</span>
                ${nameHtml}
              </div>
              <div class="paper-header-right">
                <span class="paper-counts">${countParts.join(" · ")}</span>
                ${ICONS.chevron}
              </div>
            </button>
            <div class="${bodyClasses}">
              ${showNotesSection ? renderSubsection("notes", "Notes", visibleNotes, rawQuery) : ""}
              ${showPyqsSection ? renderSubsection("pyqs", "PYQs", visiblePyqs, rawQuery) : ""}
            </div>
          </article>
        `);
      });

      if (paperCards.length > 0) {
        semesterHtmlParts.push(`
          <section class="semester-section" id="sem-${encodeURIComponent(semester.id)}">
            <div class="semester-header">
              <h2 class="semester-title">${escapeHtml(semester.title)}</h2>
              <span class="semester-meta">${paperCards.length} ${paperCards.length === 1 ? "Paper" : "Papers"}</span>
            </div>
            <div class="papers-list">
              ${paperCards.join("")}
            </div>
          </section>
        `);
      }
    });

    directoryRoot.innerHTML = semesterHtmlParts.join("");
    const visibleRecentCount = renderRecentSection(rawQuery, terms);

    const totalItems = totalVisibleNotes + totalVisiblePyqs + visibleRecentCount;
    const hasDirectoryResults = semesterHtmlParts.length > 0;
    const hasAnyContent = hasDirectoryResults || visibleRecentCount > 0 || !isFiltering;

    emptyState.hidden = hasAnyContent;

    if (!hasAnyContent) {
      emptyTitle.textContent = "No matching notes or PYQs";
      emptyText.textContent = rawQuery
        ? `No notes or PYQs matched "${rawQuery}". Try another keyword or paper code.`
        : "No items match the selected filter.";
      emptyResetBtn.hidden = false;
      resultsStatus.textContent = state.isLiveMode && state.updatedAt ? formatSyncedStatus() : "";
    } else if (isFiltering) {
      resultsStatus.textContent = `Showing ${totalItems} ${totalItems === 1 ? "result" : "results"}`;
    } else if (state.isLiveMode && state.updatedAt) {
      resultsStatus.textContent = formatSyncedStatus();
    } else {
      resultsStatus.textContent = "";
    }
  }

  function formatSyncedStatus() {
    try {
      const dt = new Date(state.updatedAt);
      const time = dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      return `Updated · ${time}`;
    } catch {
      return "Up to date";
    }
  }

  function resetFilters() {
    state.query = "";
    state.type = "all";
    searchInput.value = "";
    filterBtns.forEach((btn) => {
      const active = btn.dataset.filter === "all";
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    render();
    searchInput.focus();
  }

  async function loadDirectory({ forceRefresh = false } = {}) {
    state.loading = true;
    state.error = "";
    render();

    try {
      const url = new URL(apiEndpoint, window.location.origin);
      url.searchParams.set("dept", department);
      if (forceRefresh) {
        url.searchParams.set("refresh", "1");
      }

      const response = await fetch(url.toString(), {
        method: "GET",
        headers: { Accept: "application/json" },
        credentials: "omit",
      });

      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          payload && payload.error ? payload.error : `Unable to load directory (HTTP ${response.status})`
        );
      }

      if (!payload || payload.error) {
        throw new Error(payload && payload.error ? payload.error : "Invalid directory response.");
      }

      state.semesters = normalizeSemesters(payload.semesters || []);
      state.recentlyUploaded = Array.isArray(payload.recentlyUploaded) ? payload.recentlyUploaded : [];
      state.storageBytes =
        typeof payload.storageBytes === "number" && Number.isFinite(payload.storageBytes)
          ? payload.storageBytes
          : null;
      state.updatedAt = payload.updatedAt || new Date().toISOString();
      state.loading = false;
      state.error = "";

      renderQuickNav(state.semesters);
      render();

      if (forceRefresh) {
        showToast("Directory refreshed.");
      }
    } catch (err) {
      state.loading = false;
      state.error = err && err.message ? err.message : "Unable to load notes right now.";
      renderQuickNav([]);
      render();
    }
  }

  /* ==========================================================================
     Upload & Smart Readable Compression System
     ========================================================================== */

  function getFileExtension(fileName) {
    const lastDot = String(fileName || "").lastIndexOf(".");
    if (lastDot <= 0) return "";
    return String(fileName).slice(lastDot + 1).toLowerCase();
  }

  function revokeItemPreview(item) {
    if (item && item.previewUrl) {
      URL.revokeObjectURL(item.previewUrl);
      item.previewUrl = "";
    }
  }

  function resetUploadState() {
    uploadQueue.forEach(revokeItemPreview);
    uploadQueue = [];
    isUploadingBatch = false;
    fileInput.value = "";
    uploadTagInput.value = "";
    compressionMode.value = "max";
    uploadError.hidden = true;
    uploadError.textContent = "";
    renderUploadQueue();
  }

  function showUploadError(message) {
    uploadError.textContent = message;
    uploadError.hidden = false;
  }

  function openUploadModal() {
    resetUploadState();
    uploadModal.hidden = false;
    dropZone.focus();
  }

  function closeUploadModal() {
    if (isUploadingBatch) return;
    uploadModal.hidden = true;
    uploadQueue.forEach(revokeItemPreview);
    uploadQueue = [];
    uploadBtn.focus();
  }

  function renderUploadQueue() {
    if (uploadQueue.length === 0) {
      uploadQueueWrap.hidden = true;
      uploadQueueList.innerHTML = "";
      submitUploadBtn.disabled = true;
      submitUploadBtn.textContent = "Upload files";
      return;
    }

    uploadQueueWrap.hidden = false;
    const readyItems = uploadQueue.filter((item) => item.status === "ready");
    const doneItems = uploadQueue.filter((item) => item.status === "done");
    const totalOrig = readyItems.reduce((sum, item) => sum + item.rawFile.size, 0);
    const totalFinal = readyItems.reduce((sum, item) => sum + (item.blob ? item.blob.size : 0), 0);

    if (readyItems.length > 0 && totalOrig > 0) {
      const savedPct = Math.max(0, Math.round((1 - totalFinal / totalOrig) * 100));
      const fileWord = readyItems.length === 1 ? "file" : "files";
      uploadSummaryText.textContent =
        savedPct > 0
          ? `${readyItems.length} ${fileWord} ready · ${formatBytes(totalOrig)} → ${formatBytes(totalFinal)} (−${savedPct}%)`
          : `${readyItems.length} ${fileWord} ready · ${formatBytes(totalFinal)}`;
    } else if (doneItems.length > 0) {
      uploadSummaryText.textContent = `${doneItems.length} uploaded`;
    } else {
      uploadSummaryText.textContent = `${uploadQueue.length} selected`;
    }

    clearQueueBtn.hidden = isUploadingBatch;

    uploadQueueList.innerHTML = uploadQueue
      .map((item) => {
        const isErr = item.status === "error";
        const isDone = item.status === "done";
        const isUploading = item.status === "uploading";
        const cardClass = `file-preview-card${isErr ? " is-error" : isDone ? " is-done" : ""}`;
        const thumbHtml =
          item.isImage && item.previewUrl
            ? `<img class="preview-thumb" src="${escapeHtml(item.previewUrl)}" alt="" />`
            : `<div class="preview-doc-icon">${escapeHtml((item.ext || "FILE").toUpperCase().slice(0, 4))}</div>`;

        let statusText = "Ready";
        let statusClass = "queue-status-pill";
        if (item.status === "processing") statusText = "Optimizing…";
        else if (isUploading) {
          statusText = "Uploading…";
          statusClass += " is-uploading";
        } else if (isDone) {
          statusText = "Uploaded";
          statusClass += " is-done";
        } else if (isErr) {
          statusText = "Skipped";
          statusClass += " is-error";
        }

        const statsLine = isErr
          ? `<p class="preview-stats is-error-text">${escapeHtml(item.errorMsg || "Invalid file")}</p>`
          : `<p class="preview-stats">${escapeHtml(item.statsText || "")}</p>`;
        const noteLine = item.note ? `<p class="preview-note">${escapeHtml(item.note)}</p>` : "";
        const removeBtn =
          !isUploadingBatch && !isDone
            ? `<button type="button" class="queue-remove-btn" data-remove-id="${item.id}" aria-label="Remove ${escapeHtml(item.fileName)}">${ICONS.close}</button>`
            : "";

        return `
          <li class="${cardClass}">
            ${thumbHtml}
            <div class="preview-details">
              <p class="preview-name">${escapeHtml(item.fileName)}</p>
              ${statsLine}
              ${noteLine}
            </div>
            <div class="queue-item-actions">
              <span class="${statusClass}">${statusText}</span>
              ${removeBtn}
            </div>
          </li>
        `;
      })
      .join("");

    if (!isUploadingBatch) {
      const hasProcessing = uploadQueue.some((item) => item.status === "processing");
      submitUploadBtn.disabled = readyItems.length === 0 || hasProcessing;
      submitUploadBtn.textContent =
        readyItems.length > 1
          ? `Upload ${readyItems.length} files`
          : readyItems.length === 1
            ? "Upload 1 file"
            : "Upload files";
    }
  }

  async function verifyMagicBytesClient(ext, file) {
    const headerBuf = await file.slice(0, 512).arrayBuffer();
    const bytes = new Uint8Array(headerBuf);
    const len = bytes.length;
    const startsWith = (sig) => {
      if (len < sig.length) return false;
      for (let i = 0; i < sig.length; i++) {
        if (bytes[i] !== sig[i]) return false;
      }
      return true;
    };

    switch (ext) {
      case "pdf":
        return startsWith([0x25, 0x50, 0x44, 0x46, 0x2d]);
      case "jpg":
      case "jpeg":
        return startsWith([0xff, 0xd8, 0xff]);
      case "png":
        return startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      case "gif":
        return startsWith([0x47, 0x49, 0x46, 0x38]);
      case "webp":
        return (
          startsWith([0x52, 0x49, 0x46, 0x46]) &&
          len >= 12 &&
          bytes[8] === 0x57 &&
          bytes[9] === 0x45 &&
          bytes[10] === 0x42 &&
          bytes[11] === 0x50
        );
      case "bmp":
        return startsWith([0x42, 0x4d]);
      case "tif":
      case "tiff":
        return startsWith([0x49, 0x49, 0x2a, 0x00]) || startsWith([0x4d, 0x4d, 0x00, 0x2a]);
      case "avif":
      case "heic":
      case "heif":
        return len >= 12 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
      case "docx":
      case "pptx":
      case "xlsx":
      case "odt":
      case "odp":
      case "ods":
        return startsWith([0x50, 0x4b, 0x03, 0x04]) || startsWith([0x50, 0x4b, 0x05, 0x06]);
      case "doc":
      case "ppt":
      case "xls":
        return startsWith([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
      case "rtf":
        return startsWith([0x7b, 0x5c, 0x72, 0x74, 0x66]);
      case "txt":
      case "md":
      case "csv":
        for (let i = 0; i < Math.min(len, 512); i++) {
          if (bytes[i] === 0x00) return false;
        }
        return true;
      default:
        return false;
    }
  }

  function loadImageFromFile(file) {
    return new Promise((resolve, reject) => {
      const objUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(objUrl);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(objUrl);
        reject(new Error("Could not decode image."));
      };
      img.src = objUrl;
    });
  }

  function canvasToBlob(canvas, mimeType, quality) {
    return new Promise((resolve) => {
      canvas.toBlob((blob) => resolve(blob), mimeType, quality);
    });
  }

  async function compressImageSmart(file, presetKey) {
    const preset = COMPRESSION_PRESETS[presetKey] || COMPRESSION_PRESETS.max;
    const img = await loadImageFromFile(file);

    const origW = img.naturalWidth || img.width;
    const origH = img.naturalHeight || img.height;
    const longEdge = Math.max(origW, origH);
    const shortEdge = Math.max(1, Math.min(origW, origH));
    const aspectRatio = longEdge / shortEdge;
    const MAX_CANVAS_DIM = 16000;

    // For tall scrolling screenshots (e.g. 720x8248), NEVER crush the readable width!
    // Only cap the short edge; cap the long edge only for normal aspect ratios (<= 2.2:1).
    let scale = 1;
    if (aspectRatio > 2.2) {
      if (shortEdge > preset.maxShortEdge) {
        scale = Math.min(scale, preset.maxShortEdge / shortEdge);
      }
      if (longEdge * scale > MAX_CANVAS_DIM) {
        scale = Math.min(scale, MAX_CANVAS_DIM / longEdge);
      }
    } else if (longEdge > preset.maxEdge) {
      scale = preset.maxEdge / longEdge;
    }

    const targetW = Math.max(1, Math.round(origW * scale));
    const targetH = Math.max(1, Math.round(origH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, targetW, targetH);

    // Prefer WebP (smaller + sharper text than JPEG); fall back to JPEG automatically
    let blob = await canvasToBlob(canvas, "image/webp", preset.webpQuality);
    let outExt = "webp";
    let outMime = "image/webp";

    if (!blob || blob.type !== "image/webp") {
      blob = await canvasToBlob(canvas, "image/jpeg", preset.jpegQuality);
      outExt = "jpg";
      outMime = "image/jpeg";
    }

    // Extra readability-safe step if still above the 6 MB server limit
    if (blob && blob.size > MAX_UPLOAD_BYTES) {
      const tighterQuality = outMime === "image/webp" ? 0.5 : 0.52;
      const smallerBlob = await canvasToBlob(canvas, outMime, tighterQuality);
      if (smallerBlob) {
        blob = smallerBlob;
      }
    }

    if (!blob || blob.size >= file.size) {
      return {
        blob: file,
        fileName: file.name,
        mimeType: file.type || "image/jpeg",
        compressed: false,
        origDims: `${origW}×${origH}`,
        newDims: `${origW}×${origH}`,
      };
    }

    const baseName = file.name.replace(/\.[^.]+$/, "");
    return {
      blob,
      fileName: `${baseName}.${outExt}`,
      mimeType: outMime,
      compressed: true,
      origDims: `${origW}×${origH}`,
      newDims: `${targetW}×${targetH}`,
    };
  }

  async function optimizeQueueItem(item) {
    const file = item.rawFile;
    const ext = item.ext;
    revokeItemPreview(item);
    item.errorMsg = "";
    item.note = "";
    item.statsText = "";
    item.blob = null;
    item.status = "processing";
    renderUploadQueue();

    if (!IMAGE_EXTS.has(ext) && !DOC_EXTS.has(ext)) {
      item.status = "error";
      item.errorMsg = `".${ext || "unknown"}" is not allowed (images & documents only).`;
      renderUploadQueue();
      return;
    }

    if (file.size === 0) {
      item.status = "error";
      item.errorMsg = "File is empty.";
      renderUploadQueue();
      return;
    }

    if (file.size > MAX_RAW_SELECT_BYTES) {
      item.status = "error";
      item.errorMsg = "Exceeds 25 MB limit before compression.";
      renderUploadQueue();
      return;
    }

    const validHeader = await verifyMagicBytesClient(ext, file);
    if (!validHeader) {
      item.status = "error";
      item.errorMsg = "File contents do not match its extension.";
      renderUploadQueue();
      return;
    }

    try {
      let outBlob = file;
      let outName = file.name;
      let outMime = file.type || "application/octet-stream";

      if (COMPRESSIBLE_IMAGE_EXTS.has(ext)) {
        const result = await compressImageSmart(file, compressionMode.value);
        outBlob = result.blob;
        outName = result.fileName;
        outMime = result.mimeType;

        const savedPct = result.compressed
          ? Math.round((1 - outBlob.size / file.size) * 100)
          : 0;

        item.statsText = result.compressed
          ? `${formatBytes(file.size)} → ${formatBytes(outBlob.size)} (−${savedPct}%)`
          : `${formatBytes(file.size)} (original kept)`;
        item.note = result.compressed
          ? `${result.origDims} → ${result.newDims} · ${outName.split(".").pop().toUpperCase()}`
          : `${result.origDims}`;
        item.isImage = true;
        item.previewUrl = URL.createObjectURL(outBlob);
      } else if (IMAGE_EXTS.has(ext)) {
        item.statsText = formatBytes(file.size);
        item.note = ext === "gif" ? "Animated GIF kept intact" : `${ext.toUpperCase()} kept intact`;
        item.isImage = true;
        item.previewUrl = URL.createObjectURL(file);
      } else {
        item.statsText = `${formatBytes(file.size)} · Lossless`;
        item.note = "Text & formatting preserved";
        item.isImage = false;
      }

      if (outBlob.size > MAX_UPLOAD_BYTES) {
        revokeItemPreview(item);
        item.status = "error";
        item.errorMsg = `${formatBytes(outBlob.size)} after compression (max 6 MB).`;
        renderUploadQueue();
        return;
      }

      item.fileName = outName;
      item.mimeType = outMime;
      item.blob = outBlob;
      item.status = "ready";
      renderUploadQueue();
    } catch {
      revokeItemPreview(item);
      item.status = "error";
      item.errorMsg = "Could not process this file.";
      renderUploadQueue();
    }
  }

  async function addFilesToQueue(fileList) {
    if (isUploadingBatch) return;
    uploadError.hidden = true;
    const files = Array.from(fileList || []);
    if (!files.length) return;

    const slotsLeft = MAX_FILES_PER_BATCH - uploadQueue.filter((i) => i.status !== "done").length;
    if (slotsLeft <= 0) {
      showUploadError(`Maximum ${MAX_FILES_PER_BATCH} files per batch. Upload or clear existing items first.`);
      return;
    }

    const accepted = files.slice(0, slotsLeft);
    if (files.length > slotsLeft) {
      showUploadError(
        `Only the first ${slotsLeft} ${slotsLeft === 1 ? "file was" : "files were"} added (max ${MAX_FILES_PER_BATCH} per batch).`
      );
    }

    const newItems = accepted.map((file) => ({
      id: ++uploadQueueSeq,
      rawFile: file,
      ext: getFileExtension(file.name),
      fileName: file.name,
      mimeType: file.type || "application/octet-stream",
      blob: null,
      previewUrl: "",
      isImage: false,
      statsText: "",
      note: "",
      status: "processing",
      errorMsg: "",
    }));

    uploadQueue.push(...newItems);
    renderUploadQueue();

    for (const item of newItems) {
      await optimizeQueueItem(item);
    }
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || "");
        const commaIndex = result.indexOf(",");
        resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result);
      };
      reader.onerror = () => reject(new Error("Could not read file."));
      reader.readAsDataURL(blob);
    });
  }

  async function submitUpload() {
    const readyItems = uploadQueue.filter((item) => item.status === "ready" && item.blob);
    if (!readyItems.length || isUploadingBatch) return;

    if (isFileProtocol) {
      showToast("Preview only — live multi-upload works once deployed on Cloudflare Workers.");
      return;
    }

    isUploadingBatch = true;
    uploadError.hidden = true;
    cancelUploadBtn.disabled = true;
    closeUploadBtn.disabled = true;
    compressionMode.disabled = true;
    uploadTagInput.disabled = true;
    submitUploadBtn.disabled = true;

    const tag = uploadTagInput.value.trim();
    let uploadedCount = 0;
    let failedCount = 0;

    for (let i = 0; i < readyItems.length; i++) {
      const item = readyItems[i];
      item.status = "uploading";
      submitUploadBtn.textContent = `Uploading ${i + 1} of ${readyItems.length}…`;
      renderUploadQueue();

      try {
        const dataBase64 = await blobToBase64(item.blob);
        const response = await fetch(uploadEndpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "omit",
          body: JSON.stringify({
            fileName: item.fileName,
            mimeType: item.mimeType,
            dataBase64,
            tag,
          }),
        });

        const result = await response.json().catch(() => null);
        if (!response.ok || !result || result.error || !result.ok) {
          throw new Error(
            result && result.error ? result.error : `Upload failed (HTTP ${response.status})`
          );
        }

        item.status = "done";
        uploadedCount += 1;
        if (state.storageBytes !== null && item.blob) {
          state.storageBytes += item.blob.size;
        }
        if (result.file) {
          state.recentlyUploaded.unshift(result.file);
        }
      } catch (err) {
        item.status = "error";
        item.errorMsg = err && err.message ? err.message : "Upload failed.";
        failedCount += 1;
      }

      renderUploadQueue();
    }

    isUploadingBatch = false;
    cancelUploadBtn.disabled = false;
    closeUploadBtn.disabled = false;
    compressionMode.disabled = false;
    uploadTagInput.disabled = false;

    if (uploadedCount > 0) {
      state.updatedAt = new Date().toISOString();
      render();
    }

    if (failedCount === 0 && uploadedCount > 0) {
      closeUploadModal();
      showToast(
        `Uploaded ${uploadedCount} ${uploadedCount === 1 ? "file" : "files"} to Recently Uploaded (Unorganised)!`
      );
    } else if (uploadedCount > 0) {
      showUploadError(`${uploadedCount} uploaded, ${failedCount} failed. Check the items marked Skipped.`);
      renderUploadQueue();
    } else {
      showUploadError("No files were uploaded. Please check the errors above.");
      renderUploadQueue();
    }
  }

  // Upload events
  uploadBtn.addEventListener("click", openUploadModal);
  closeUploadBtn.addEventListener("click", closeUploadModal);
  cancelUploadBtn.addEventListener("click", closeUploadModal);
  uploadModal.addEventListener("click", (event) => {
    if (event.target === uploadModal) closeUploadModal();
  });

  recentSection.addEventListener("click", (event) => {
    if (event.target.closest('[data-open-upload="true"]')) {
      openUploadModal();
    }
  });

  uploadQueueList.addEventListener("click", (event) => {
    const removeBtn = event.target.closest("[data-remove-id]");
    if (!removeBtn || isUploadingBatch) return;
    const id = Number(removeBtn.dataset.removeId);
    const idx = uploadQueue.findIndex((item) => item.id === id);
    if (idx >= 0) {
      revokeItemPreview(uploadQueue[idx]);
      uploadQueue.splice(idx, 1);
      renderUploadQueue();
    }
  });

  clearQueueBtn.addEventListener("click", () => {
    if (isUploadingBatch) return;
    uploadQueue.forEach(revokeItemPreview);
    uploadQueue = [];
    fileInput.value = "";
    uploadError.hidden = true;
    renderUploadQueue();
  });

  dropZone.addEventListener("click", () => {
    if (!isUploadingBatch) fileInput.click();
  });
  dropZone.addEventListener("keydown", (event) => {
    if ((event.key === "Enter" || event.key === " ") && !isUploadingBatch) {
      event.preventDefault();
      fileInput.click();
    }
  });

  dropZone.addEventListener("dragover", (event) => {
    event.preventDefault();
    if (!isUploadingBatch) dropZone.classList.add("is-dragover");
  });
  dropZone.addEventListener("dragleave", () => {
    dropZone.classList.remove("is-dragover");
  });
  dropZone.addEventListener("drop", (event) => {
    event.preventDefault();
    dropZone.classList.remove("is-dragover");
    if (event.dataTransfer && event.dataTransfer.files) {
      addFilesToQueue(event.dataTransfer.files);
    }
  });

  fileInput.addEventListener("change", () => {
    if (fileInput.files && fileInput.files.length) {
      addFilesToQueue(fileInput.files);
      fileInput.value = "";
    }
  });

  compressionMode.addEventListener("change", async () => {
    if (isUploadingBatch) return;
    const compressible = uploadQueue.filter(
      (item) =>
        item.status !== "done" &&
        COMPRESSIBLE_IMAGE_EXTS.has(item.ext)
    );
    for (const item of compressible) {
      await optimizeQueueItem(item);
    }
  });

  submitUploadBtn.addEventListener("click", submitUpload);

  /* ==========================================================================
     Share Modal Logic
     ========================================================================== */

  function getShareUrl() {
    if (window.location.protocol === "http:" || window.location.protocol === "https:") {
      return `${window.location.origin}${window.location.pathname}`;
    }
    return window.location.href;
  }

  function openShareModal() {
    const shareUrl = getShareUrl();
    const fullText = `${SHARE_MESSAGE}\n${shareUrl}`;

    sharePreview.textContent = SHARE_MESSAGE;
    shareWhatsapp.href = `https://wa.me/?text=${encodeURIComponent(fullText)}`;
    shareTelegram.href = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(SHARE_MESSAGE)}`;
    shareX.href = `https://twitter.com/intent/tweet?text=${encodeURIComponent(SHARE_MESSAGE)}&url=${encodeURIComponent(shareUrl)}`;
    shareLinkedin.href = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`;
    nativeShareBtn.hidden = typeof navigator.share !== "function";

    shareModal.hidden = false;
    closeShareBtn.focus();
  }

  function closeShareModal() {
    shareModal.hidden = true;
    shareBtn.focus();
  }

  async function copyShareText() {
    const fullText = `${SHARE_MESSAGE}\n${getShareUrl()}`;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(fullText);
      } else {
        const helper = document.createElement("textarea");
        helper.value = fullText;
        helper.setAttribute("readonly", "");
        helper.style.position = "fixed";
        helper.style.opacity = "0";
        document.body.appendChild(helper);
        helper.select();
        document.execCommand("copy");
        document.body.removeChild(helper);
      }
      showToast("Copied! Go bless the group chat.");
    } catch {
      showToast("Could not copy automatically — please copy the link manually.");
    }
  }

  shareBtn.addEventListener("click", openShareModal);
  closeShareBtn.addEventListener("click", closeShareModal);

  shareModal.addEventListener("click", (event) => {
    if (event.target === shareModal) {
      closeShareModal();
    }
  });

  copyShareBtn.addEventListener("click", copyShareText);

  nativeShareBtn.addEventListener("click", async () => {
    if (typeof navigator.share !== "function") return;
    try {
      await navigator.share({
        title: "UIT Burdwan — CSE Notes & PYQs",
        text: SHARE_MESSAGE,
        url: getShareUrl(),
      });
    } catch {
      // User dismissed share sheet
    }
  });

  /* ==========================================================================
     Directory Events & Init
     ========================================================================== */

  function init() {
    if (isFileProtocol) {
      state.isLiveMode = false;
      setupBanner.hidden = false;
      state.semesters = normalizeSemesters(sampleData);
      state.recentlyUploaded = [];
      renderQuickNav(state.semesters);
      render();
      return;
    }

    setupBanner.hidden = true;
    loadDirectory();
  }

  searchInput.addEventListener("input", (event) => {
    state.query = event.target.value;
    render();
  });

  clearSearchBtn.addEventListener("click", () => {
    state.query = "";
    searchInput.value = "";
    render();
    searchInput.focus();
  });

  emptyResetBtn.addEventListener("click", resetFilters);

  refreshBtn.addEventListener("click", () => {
    if (state.isLiveMode && !state.loading) {
      loadDirectory({ forceRefresh: true });
    }
  });

  retryBtn.addEventListener("click", () => {
    if (state.isLiveMode) {
      loadDirectory({ forceRefresh: true });
    }
  });

  filterBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const selected = btn.dataset.filter;
      if (state.type === selected) return;
      state.type = selected;
      filterBtns.forEach((b) => {
        const isActive = b.dataset.filter === selected;
        b.classList.toggle("active", isActive);
        b.setAttribute("aria-selected", String(isActive));
      });
      render();
    });
  });

  quickNav.addEventListener("click", (event) => {
    const link = event.target.closest(".quick-link");
    if (!link) return;
    event.preventDefault();

    const key = link.dataset.key;
    let card = document.getElementById(`paper-${encodeURIComponent(key)}`);
    if (!card && (state.query || state.type !== "all")) {
      state.query = "";
      state.type = "all";
      searchInput.value = "";
      filterBtns.forEach((btn) => {
        const active = btn.dataset.filter === "all";
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-selected", String(active));
      });
      render();
      card = document.getElementById(`paper-${encodeURIComponent(key)}`);
    }

    if (card) {
      if (state.collapsed.has(key)) {
        state.collapsed.delete(key);
        render();
        card = document.getElementById(`paper-${encodeURIComponent(key)}`);
      }
      card.scrollIntoView({ behavior: "smooth", block: "start" });
      card.classList.remove("is-highlighted");
      void card.offsetWidth;
      card.classList.add("is-highlighted");
      setTimeout(() => card.classList.remove("is-highlighted"), 1200);
    }
  });

  directoryRoot.addEventListener("click", (event) => {
    const toggleBtn = event.target.closest("[data-toggle-key]");
    if (toggleBtn) {
      const key = toggleBtn.dataset.toggleKey;
      if (state.query.trim()) return;
      if (state.collapsed.has(key)) {
        state.collapsed.delete(key);
      } else {
        state.collapsed.add(key);
      }
      render();
      return;
    }

    const placeholderLink = event.target.closest('[data-placeholder="true"]');
    if (placeholderLink) {
      event.preventDefault();
      const title = placeholderLink.dataset.title || "this file";
      showToast(`Sample item "${title}" — connect Cloudflare Workers to load live files.`);
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (!uploadModal.hidden) {
        closeUploadModal();
        return;
      }
      if (!shareModal.hidden) {
        closeShareModal();
        return;
      }
      if (document.activeElement === searchInput && state.query) {
        state.query = "";
        searchInput.value = "";
        render();
        return;
      }
    }

    const tag = document.activeElement?.tagName;
    if (
      event.key === "/" &&
      uploadModal.hidden &&
      shareModal.hidden &&
      tag !== "INPUT" &&
      tag !== "TEXTAREA" &&
      tag !== "SELECT"
    ) {
      event.preventDefault();
      searchInput.focus();
      searchInput.select();
    }
  });

  init();
})();
