/*
 * Copyright (c) 2026 Somsubhra Daw
 * SPDX-License-Identifier: Elastic-2.0
 * Use of this source code is governed by the Elastic License 2.0
 * that can be found in the LICENSE file.
 */

(() => {
  const config = window.APP_CONFIG || {};
  const sampleData = Array.isArray(window.DIRECTORY_DATA) ? window.DIRECTORY_DATA : [];
  const apiEndpoint = String(config.API_ENDPOINT || "/api/directory").trim();
  const uploadEndpoint = String(config.UPLOAD_ENDPOINT || "/api/upload").trim();
  let department = String(config.DEPARTMENT || "CSE").trim();
  const isFileProtocol = window.location.protocol === "file:";
  const TEACHABLE_IMAGE_FORMATS = new Set([
    "JPG", "JPEG", "PNG", "WEBP", "GIF", "BMP", "IMG", "AVIF", "HEIC", "HEIF", "TIFF", "TIF",
  ]);
  const ALLOWED_HOSTS = new Set(["drive.google.com", "docs.google.com"]);
  const MAX_RAW_SELECT_BYTES = 50 * 1024 * 1024; // 50 MB max per file before compression
  const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB max per file (direct resumable upload)
  const MAX_LEGACY_UPLOAD_BYTES = 6 * 1024 * 1024; // 6 MB base64 fallback limit
  const MAX_FILES_PER_BATCH = 10;

  const IMAGE_EXTS = new Set(["jpg", "jpeg", "png", "webp", "gif", "bmp", "tif", "tiff", "avif", "heic", "heif"]);
  const COMPRESSIBLE_IMAGE_EXTS = new Set(["jpg", "jpeg", "png", "webp", "bmp"]);
  const DOC_EXTS = new Set(["pdf", "doc", "docx", "ppt", "pptx", "xls", "xlsx", "odt", "odp", "ods", "rtf", "txt", "md", "csv"]);

  const COMPRESSION_PRESETS = {
    max: { maxEdge: 1650, maxShortEdge: 720, webpQuality: 0.56, jpegQuality: 0.58, targetBytes: 280 * 1024, pdfPerPageBytes: 45 * 1024, label: "Sharp KB (max)" },
    balanced: { maxEdge: 1920, maxShortEdge: 920, webpQuality: 0.68, jpegQuality: 0.70, targetBytes: 520 * 1024, pdfPerPageBytes: 70 * 1024, label: "Balanced" },
    light: { maxEdge: 2400, maxShortEdge: 1200, webpQuality: 0.80, jpegQuality: 0.82, targetBytes: 900 * 1024, pdfPerPageBytes: 110 * 1024, label: "High detail" },
  };
  const OFFICE_ZIP_EXTS = new Set(["docx", "pptx", "xlsx", "odt", "odp", "ods"]);
  const TEXT_EXTS = new Set(["txt", "md", "csv", "rtf"]);
  const UPLOAD_PDFLIB_URL = "https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js";
  const UPLOAD_JSZIP_URL = "https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js";
  const loadedCompressLibs = new Map();

  const setupBanner = document.getElementById("setupBanner");
  const navSearchBtn = document.getElementById("navSearchBtn");
  const settingsWrap = document.getElementById("settingsWrap");
  const settingsBtn = document.getElementById("settingsBtn");
  const settingsMenu = document.getElementById("settingsMenu");
  const themeToggleSwitch = document.getElementById("themeToggleSwitch");
  const themeStatusText = document.getElementById("themeStatusText");
  const offlineModeSwitch = document.getElementById("offlineModeSwitch");
  const cacheUsageText = document.getElementById("cacheUsageText");
  const clearOfflineCacheBtn = document.getElementById("clearOfflineCacheBtn");
  const notifyToggleSwitch = document.getElementById("notifyToggleSwitch");
  const notifyStatusText = document.getElementById("notifyStatusText");
  const notifyPopBackdrop = document.getElementById("notifyPopBackdrop");
  const closeNotifyPopBtn = document.getElementById("closeNotifyPopBtn");
  const notifyContinueBtn = document.getElementById("notifyContinueBtn");
  const notifyLaterBtn = document.getElementById("notifyLaterBtn");
  const newNotesAlertStrip = document.getElementById("newNotesAlertStrip");
  const newNotesAlertText = document.getElementById("newNotesAlertText");
  const newNotesAlertLink = document.getElementById("newNotesAlertLink");
  const previewShareBtn = document.getElementById("previewShareBtn");
  const homeLogoBtn = document.getElementById("homeLogoBtn");
  const searchInput = document.getElementById("searchInput");
  const searchDropdown = document.getElementById("searchDropdown");
  const clearSearchBtn = document.getElementById("clearSearchBtn");
  const filterBtns = Array.from(document.querySelectorAll(".filter-btn"));
  const exploreBtns = Array.from(document.querySelectorAll("[data-explore]"));
  const semestersNavSection = document.getElementById("semestersNavSection");
  const semesterGrid = document.getElementById("semesterGrid");
  const deptCardsSection = document.getElementById("deptCardsSection");
  const deptCardsGrid = document.getElementById("deptCardsGrid");
  const showAllSemBtn = document.getElementById("showAllSemBtn");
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
  const hallOfFameSection = document.getElementById("hallOfFameSection");
  const hofCount = document.getElementById("hofCount");
  const hofList = document.getElementById("hofList");
  const storageNotice = document.getElementById("storageNotice");
  const syllabusDropdown = document.getElementById("syllabusDropdown");
  const syllabusBtn = document.getElementById("syllabusBtn");
  const syllabusMenu = document.getElementById("syllabusMenu");

  // Upload modal elements
  const uploadBtn = document.getElementById("uploadBtn");
  const uploadDeptModal = document.getElementById("uploadDeptModal");
  const closeUploadDeptBtn = document.getElementById("closeUploadDeptBtn");
  const uploadDeptBtns = Array.from(document.querySelectorAll("[data-upload-dept]"));
  const uploadDeptBadge = document.getElementById("uploadDeptBadge");
  const uploadModal = document.getElementById("uploadModal");
  const closeUploadBtn = document.getElementById("closeUploadBtn");
  const cancelUploadBtn = document.getElementById("cancelUploadBtn");
  const dropZone = document.getElementById("dropZone");
  const fileInput = document.getElementById("fileInput");
  const compressionMode = document.getElementById("compressionMode");
  const uploadTagInput = document.getElementById("uploadTagInput");
  const uploadDateInput = document.getElementById("uploadDateInput");
  const uploadError = document.getElementById("uploadError");
  const uploadBatchProgress = document.getElementById("uploadBatchProgress");
  const batchProgressLabel = document.getElementById("batchProgressLabel");
  const batchProgressMeta = document.getElementById("batchProgressMeta");
  const batchProgressFill = document.getElementById("batchProgressFill");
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

  // Live Preview modal elements
  const previewModal = document.getElementById("previewModal");
  const previewFormatBadge = document.getElementById("previewFormatBadge");
  const previewModalTitle = document.getElementById("previewModalTitle");
  const previewModalMeta = document.getElementById("previewModalMeta");
  const previewTeachBtn = document.getElementById("previewTeachBtn");
  const previewDownloadBtn = document.getElementById("previewDownloadBtn");
  const closePreviewBtn = document.getElementById("closePreviewBtn");
  const previewLoading = document.getElementById("previewLoading");
  const previewLocalView = document.getElementById("previewLocalView");
  const previewIframe = document.getElementById("previewIframe");

  // Install Web App banner elements
  const installBanner = document.getElementById("installBanner");
  const installDesc = document.getElementById("installDesc");
  const installAppBtn = document.getElementById("installAppBtn");
  const settingsInstallRow = document.getElementById("settingsInstallRow");
  const settingsInstallBtn = document.getElementById("settingsInstallBtn");
  const dismissInstallBtn = document.getElementById("dismissInstallBtn");
  const laterInstallBtn = document.getElementById("laterInstallBtn");

  const SHARE_MESSAGE =
    "Stop begging the group chat for PDFs before exams 😅\nAll University Institute of Technology · Burdwan University CSE Notes & PYQs in one clean, searchable place — made with ❤️ by Roll No 56!";

  const state = {
    departments: [], // Only non-empty departments returned by backend
    expandedDept: "", // Single-open expanding department card
    deptSwitching: false,
    semesters: [],
    recentlyUploaded: [],
    syllabus: [],
    contributors: [],
    storageBytes: null,
    selectedSemesterId: "", // "" means show all non-empty semesters
    expandedTreePaths: new Set(), // Recursive single-open-per-sibling folder card paths
    updatedAt: "",
    query: "",
    type: "all", // "all" | "notes" | "pyqs"
    expandedKey: "", // Single-open accordion: "" means all collapsed
    loading: false,
    syncing: false,
    error: "",
    isLiveMode: !isFileProtocol,
  };

  function getDirCacheKey(deptName) {
    return `uit_notes_dir_cache_v1_${String(deptName || department).trim().toUpperCase()}`;
  }
  const TAB_REVALIDATE_MS = 30 * 1000; // Re-check silently within 30s when switching back to tab
  let lastDirFetchAt = 0;
  let lastDirSignature = "";

  let toastTimer = null;
  let uploadQueue = []; // array of { id, rawFile, ext, fileName, mimeType, blob, previewUrl, isImage, statsText, note, status, errorMsg, progress, loadedBytes, speedText }
  let uploadQueueSeq = 0;
  let isUploadingBatch = false;
  let selectedUploadDept = "";
  let resumableUnsupported = false; // cached if Apps Script returns 501 once
  const MAX_PARALLEL_OPTIMIZE = 3;
  const MAX_PARALLEL_UPLOADS = 3;

  const ICONS = {
    notes: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"></path></svg>`,
    pyqs: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line></svg>`,
    chevron: `<svg class="chevron-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>`,
    external: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7"></path><path d="M7 7h10v10"></path></svg>`,
    upload: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line></svg>`,
    close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"></path><path d="m6 6 12 12"></path></svg>`,
    download: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>`,
    eye: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>`,
    teach: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.912 5.813a2 2 0 0 0 1.275 1.275L21 12l-5.813 1.912a2 2 0 0 0-1.275 1.275L12 21l-1.912-5.813a2 2 0 0 0-1.275-1.275L3 12l5.813-1.912a2 2 0 0 0 1.275-1.275L12 3z"></path></svg>`,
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

  // Reliably extract Google Drive fileId from explicit item.fileId or fallback URL parsing
  function extractDriveFileId(item, safeViewUrl) {
    const rawId = item && typeof item.fileId === "string" ? item.fileId.trim() : "";
    if (/^[A-Za-z0-9_-]{10,80}$/.test(rawId)) return rawId;
    if (!safeViewUrl) return "";
    try {
      const parsed = new URL(safeViewUrl);
      const idMatch = parsed.pathname.match(/\/d\/([A-Za-z0-9_-]{10,80})/);
      if (idMatch && idMatch[1]) return idMatch[1];
      const qId = parsed.searchParams.get("id") || "";
      if (/^[A-Za-z0-9_-]{10,80}$/.test(qId)) return qId;
    } catch {
      return "";
    }
    return "";
  }

  // Derive a safe embeddable Google Drive / Docs preview URL
  function buildPreviewUrl(safeViewUrl) {
    if (!safeViewUrl) return "";
    try {
      const parsed = new URL(safeViewUrl);
      const idMatch = parsed.pathname.match(/\/d\/([A-Za-z0-9_-]{10,})/);
      if (parsed.hostname === "drive.google.com") {
        const id = (idMatch && idMatch[1]) || parsed.searchParams.get("id");
        if (id && /^[A-Za-z0-9_-]{10,}$/.test(id)) {
          return `https://drive.google.com/file/d/${encodeURIComponent(id)}/preview`;
        }
      }
      if (parsed.hostname === "docs.google.com" && idMatch && idMatch[1]) {
        const id = encodeURIComponent(idMatch[1]);
        if (parsed.pathname.startsWith("/document/")) {
          return `https://docs.google.com/document/d/${id}/preview`;
        }
        if (parsed.pathname.startsWith("/presentation/")) {
          return `https://docs.google.com/presentation/d/${id}/preview`;
        }
        if (parsed.pathname.startsWith("/spreadsheets/")) {
          return `https://docs.google.com/spreadsheets/d/${id}/preview`;
        }
      }
    } catch {
      return "";
    }
    return "";
  }

  function normalizeForSearch(str) {
    return String(str || "")
      .toLowerCase()
      .replace(/['’`]/g, "")
      .replace(/[^a-z0-9\s]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function compactForSearch(str) {
    return String(str || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "");
  }

  function buildHighlightPattern(term) {
    const compact = compactForSearch(term);
    if (!compact) return escapeRegExp(term);
    if (compact.length === 1) return escapeRegExp(compact);
    // Allow optional separators (-, _, ., /, ', spaces) between characters: "pn" matches "P-N" & "PN"
    return compact
      .split("")
      .map(escapeRegExp)
      .join("[\\s\\-_./'’`]*");
  }

  function highlightText(text, query) {
    const raw = String(text);
    const trimmed = query.trim();
    if (!trimmed) return escapeHtml(raw);

    const patterns = Array.from(
      new Set(
        trimmed
          .split(/\s+/)
          .filter(Boolean)
          .sort((a, b) => b.length - a.length)
          .map(buildHighlightPattern)
      )
    );
    if (!patterns.length) return escapeHtml(raw);

    const regex = new RegExp(`(${patterns.join("|")})`, "gi");
    let result = "";
    let lastIndex = 0;
    let match;

    while ((match = regex.exec(raw)) !== null) {
      if (match[0].length === 0) {
        regex.lastIndex += 1;
        continue;
      }
      result += escapeHtml(raw.slice(lastIndex, match.index));
      result += `<mark>${escapeHtml(match[0])}</mark>`;
      lastIndex = match.index + match[0].length;
    }

    result += escapeHtml(raw.slice(lastIndex));
    return result;
  }

  function matchesAllTerms(searchable, terms) {
    if (!terms.length) return true;
    const rawHaystack = String(searchable || "").toLowerCase();
    const normHaystack = normalizeForSearch(rawHaystack);
    const compactHaystack = compactForSearch(rawHaystack);

    return terms.every((term) => {
      if (rawHaystack.includes(term)) return true;
      const normTerm = normalizeForSearch(term);
      if (normTerm && normHaystack.includes(normTerm)) return true;
      const compactTerm = compactForSearch(term);
      if (compactTerm && compactHaystack.includes(compactTerm)) return true;
      return false;
    });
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

      const hasTree =
        semester &&
        semester.tree &&
        ((Array.isArray(semester.tree.files) && semester.tree.files.length > 0) ||
          (Array.isArray(semester.tree.folders) && semester.tree.folders.length > 0));
      if (papers.length === 0 && !hasTree) return;
      cleaned.push({
        id: String(semester.id || `sem-${index + 1}`),
        title: String(semester.title || "").trim(),
        papers,
        tree: hasTree ? semester.tree : null,
      });
    });

    return cleaned;
  }

  function getShortSemLabel(title, fallbackIndex) {
    const num = extractSemesterNumber(title, fallbackIndex);
    return num ? `Sem ${num}` : String(title || "Sem");
  }

  function insertTaggedItemsIntoFolderNode(parentNode, items, fallbackFolderName) {
    if (!Array.isArray(items) || items.length === 0) return;
    let bucket = parentNode.folders.find((f) => f.name.toLowerCase() === fallbackFolderName.toLowerCase());
    if (!bucket) {
      bucket = { name: fallbackFolderName, description: "", files: [], folders: [] };
      parentNode.folders.push(bucket);
    }
    items.forEach((it) => {
      const tagStr = String((it && it.tag) || "").trim();
      if (!tagStr) {
        bucket.files.push(it);
        return;
      }
      const parts = tagStr.split("/").map((s) => s.trim()).filter(Boolean);
      let cursor = bucket;
      parts.forEach((part) => {
        let next = cursor.folders.find((f) => f.name.toLowerCase() === part.toLowerCase());
        if (!next) {
          next = { name: part, description: "", files: [], folders: [] };
          cursor.folders.push(next);
        }
        cursor = next;
      });
      cursor.files.push({ ...it, tag: "" });
    });
  }

  function getSemesterTree(semester) {
    if (
      semester &&
      semester.tree &&
      ((Array.isArray(semester.tree.files) && semester.tree.files.length > 0) ||
        (Array.isArray(semester.tree.folders) && semester.tree.folders.length > 0))
    ) {
      return semester.tree;
    }
    // Synthesize exact recursive tree from semester.papers if Code.gs hasn't been redeployed yet
    const root = { name: semester.title || "Semester", description: "", files: [], folders: [] };
    (semester.papers || []).forEach((paper) => {
      const node = {
        name: paper.code || "Paper",
        description: paper.name || "",
        files: [],
        folders: [],
      };
      insertTaggedItemsIntoFolderNode(node, paper.notes, "Notes");
      insertTaggedItemsIntoFolderNode(node, paper.pyqs, "PYQs");
      if (node.files.length > 0 || node.folders.length > 0) {
        root.folders.push(node);
      }
    });
    return root;
  }

  function countTreeFiles(node) {
    if (!node) return 0;
    let total = Array.isArray(node.files) ? node.files.length : 0;
    (node.folders || []).forEach((child) => {
      total += countTreeFiles(child);
    });
    return total;
  }

  function countTreeDirectFolders(node) {
    return node && Array.isArray(node.folders) ? node.folders.length : 0;
  }

  // Recursive renderer: inside ANY folder, shows direct FILES FIRST, then child SUBFOLDERS as expanding cards!
  function renderFolderNodeContentsHtml(node, parentPath, rawQuery, depth = 0) {
    if (!node) return "";
    const parts = [];

    // 1. Direct files ALWAYS appear FIRST inside the folder
    if (Array.isArray(node.files) && node.files.length > 0) {
      parts.push(`
        <ul class="resource-list tree-files-list">
          ${node.files.map((item) => renderResourceItem(item, rawQuery)).join("")}
        </ul>
      `);
    }

    // 2. Nested subfolders appear RIGHT BELOW files as expanding cards
    if (Array.isArray(node.folders) && node.folders.length > 0) {
      const cardsHtml = node.folders
        .map((child, idx) => {
          const childKey = `${parentPath}::${idx}:${child.name}`;
          const isOpen = state.expandedTreePaths.has(childKey);
          const fCount = countTreeFiles(child);
          const subCount = countTreeDirectFolders(child);
          const metaParts = [];
          if (fCount > 0) metaParts.push(`${fCount} ${fCount === 1 ? "file" : "files"}`);
          if (subCount > 0) metaParts.push(`${subCount} ${subCount === 1 ? "folder" : "folders"}`);
          const descHtml = child.description
            ? `<span class="tree-folder-desc">${escapeHtml(child.description)}</span>`
            : "";

          return `
            <article class="tree-folder-card${isOpen ? " is-open" : ""}${depth === 0 ? " is-top" : ""}" data-tree-depth="${depth}">
              <button
                type="button"
                class="tree-folder-header"
                aria-expanded="${isOpen}"
                data-tree-toggle="${escapeHtml(childKey)}"
                data-tree-parent="${escapeHtml(parentPath)}"
              >
                <span class="tree-folder-title-group">
                  <span class="tree-folder-name">${escapeHtml(child.name)}</span>
                  ${descHtml}
                </span>
                <span class="tree-folder-right">
                  <span class="tree-folder-meta">${escapeHtml(metaParts.join(" · "))}</span>
                  ${ICONS.chevron}
                </span>
              </button>
              ${
                isOpen
                  ? `<div class="tree-folder-body">${renderFolderNodeContentsHtml(child, childKey, rawQuery, depth + 1)}</div>`
                  : ""
              }
            </article>
          `;
        })
        .join("");

      parts.push(`<div class="tree-folders-list">${cardsHtml}</div>`);
    }

    return parts.join("");
  }

  function renderQuickNav(semesters) {
    if (!quickNav) return;
    const activeSemesters = state.selectedSemesterId
      ? semesters.filter((s) => s.id === state.selectedSemesterId)
      : semesters;
    const links = [];
    activeSemesters.forEach((semester) => {
      semester.papers.forEach((paper) => {
        const key = getPaperKey(semester, paper);
        links.push(
          `<a class="quick-link" href="#paper-${encodeURIComponent(key)}" data-key="${escapeHtml(key)}">${escapeHtml(paper.code)}</a>`
        );
      });
    });
    quickNav.innerHTML = links.join("");
  }

  function getFileBadgeClass(format) {
    const f = String(format || "").toUpperCase();
    if (f === "PDF") return "is-pdf";
    if (["JPG", "JPEG", "PNG", "WEBP", "GIF", "BMP", "TIFF", "TIF", "AVIF", "HEIC", "HEIF", "IMG"].includes(f)) {
      return "is-img";
    }
    if (["DOC", "DOCX", "ODT", "RTF", "TXT", "MD", "PPT", "PPTX", "ODP", "XLS", "XLSX", "ODS", "CSV"].includes(f)) {
      return "is-doc";
    }
    return "";
  }

  function extractSemesterNumber(title, fallbackIndex) {
    const match = String(title || "").match(/(\d+)/);
    return match ? match[1] : String(fallbackIndex + 1);
  }

  function syncSearchPlaceholder() {
    if (!searchInput) return;
    if (state.expandedDept) {
      searchInput.placeholder = `Search ${String(state.expandedDept).trim().toUpperCase()} subjects, notes, PYQs...`;
    } else if (state.departments.length > 0) {
      searchInput.placeholder = "Search all branches, notes, PYQs...";
    } else {
      searchInput.placeholder = "Search subjects, notes, PYQs...";
    }
  }

  let lastDeptCardsSig = "";
  let dirLoadSeq = 0;

  function renderDepartmentCards() {
    if (!deptCardsSection || !deptCardsGrid) return;
    const depts = state.departments.filter(Boolean);
    if (depts.length === 0) {
      if (lastDeptCardsSig !== "__empty__") {
        deptCardsSection.hidden = true;
        deptCardsGrid.innerHTML = "";
        lastDeptCardsSig = "__empty__";
      }
      syncSearchPlaceholder();
      return;
    }

    deptCardsSection.hidden = false;
    syncSearchPlaceholder();

    const activeUpper = String(department || "").trim().toUpperCase();
    const expandedUpper = String(state.expandedDept || "").trim().toUpperCase();
    const semSig = state.semesters.map((s) => `${s.id}:${s.title}`).join(",");
    const nextSig = `${depts.join("|")}::${activeUpper}::${expandedUpper}::${state.deptSwitching ? 1 : 0}::${state.selectedSemesterId}::${semSig}`;
    // Skip rebuilding DOM when branch/semester button state has NOT changed (eliminates flicker & animation glitches!)
    if (nextSig === lastDeptCardsSig) return;
    lastDeptCardsSig = nextSig;

    deptCardsGrid.innerHTML = depts
      .map((deptName) => {
        const isActive = deptName.toUpperCase() === activeUpper;
        const isExpanded = Boolean(expandedUpper) && expandedUpper === deptName.toUpperCase();

        let bodyHtml = "";
        if (isExpanded) {
          if (state.deptSwitching && isActive) {
            bodyHtml = `<div class="dept-card-body"><p class="dept-sem-status">Loading ${escapeHtml(deptName)} semesters…</p></div>`;
          } else if (isActive && state.semesters.length > 0) {
            const semBtns = state.semesters
              .map((sem, idx) => {
                const num = extractSemesterNumber(sem.title, idx);
                const semActive = state.selectedSemesterId === sem.id;
                return `
                  <button type="button" class="dept-sem-btn${semActive ? " is-active" : ""}" data-dept-sem="${escapeHtml(sem.id)}" aria-pressed="${semActive}">
                    <span class="dept-sem-title">Sem ${escapeHtml(num)}</span>
                  </button>
                `;
              })
              .join("");

            const allActive = !state.selectedSemesterId;
            bodyHtml = `
              <div class="dept-card-body">
                <div class="dept-sem-grid">
                  <button type="button" class="dept-sem-btn${allActive ? " is-active" : ""}" data-dept-sem="" aria-pressed="${allActive}">
                    <span class="dept-sem-title">All Sem</span>
                  </button>
                  ${semBtns}
                </div>
              </div>
            `;
          } else {
            bodyHtml = `<div class="dept-card-body"><p class="dept-sem-status">No semesters with files in ${escapeHtml(deptName)} yet.</p></div>`;
          }
        }

        const stateLabel = isExpanded
          ? "Tap to collapse"
          : isActive
            ? "Selected"
            : "Tap to browse";

        return `
          <div class="dept-card${isActive ? " is-active" : ""}${isExpanded ? " is-expanded" : ""}" data-dept-card="${escapeHtml(deptName)}">
            <button type="button" class="dept-card-trigger" data-dept-toggle="${escapeHtml(deptName)}" aria-expanded="${isExpanded}">
              <span class="dept-card-code">${escapeHtml(deptName)}</span>
              <span class="dept-card-hint">${escapeHtml(stateLabel)}</span>
            </button>
            ${bodyHtml}
          </div>
        `;
      })
      .join("");
  }

  let switchSeq = 0;

  async function switchDepartment(targetDept) {
    const cleanTarget = String(targetDept || "").trim();
    if (!cleanTarget) return;

    const mySwitch = ++switchSeq;
    const targetUpper = cleanTarget.toUpperCase();
    const alreadyActive = targetUpper === department.toUpperCase();
    const alreadyExpanded =
      state.expandedDept && state.expandedDept.toUpperCase() === targetUpper;

    // Clicking the currently expanded active department card collapses it -> global multi-branch search!
    if (alreadyActive && alreadyExpanded) {
      state.expandedDept = "";
      renderDepartmentCards();
      if (state.query.trim()) {
        ensureAllBranchesLoaded();
        render();
        renderSearchDropdown();
      }
      return;
    }

    // Expand this card immediately (single-open accordion)
    state.expandedDept = cleanTarget;

    if (alreadyActive) {
      renderDepartmentCards();
      return;
    }

    department = cleanTarget;
    state.selectedSemesterId = "";
    state.expandedKey = "";
    state.expandedTreePaths.clear();
    state.error = "";
    lastDirSignature = "";

    // Instant 0ms semester load from memory cache or localStorage!
    seedSearchCacheFromLocalStorage();
    const warmPayload = allDeptSearchCache.get(targetUpper);
    if (warmPayload && Array.isArray(warmPayload.semesters)) {
      applyDirectoryPayload(warmPayload);
      lastDirSignature = computeDirectorySignature(warmPayload);
      state.loading = false;
      state.deptSwitching = false;
      render();
      // Quietly revalidate in background without flashing loading state
      await loadDirectory({ forceRefresh: false, silent: true });
      if (mySwitch !== switchSeq) return;
      if (state.query.trim()) renderSearchDropdown();
      return;
    }

    state.deptSwitching = true;
    renderDepartmentCards();

    await loadDirectory({ forceRefresh: false, silent: false });
    if (mySwitch !== switchSeq) return;
    state.deptSwitching = false;

    // Double-check client-side: if a switched department turned out empty, remove it cleanly!
    if (!state.error && state.semesters.length === 0) {
      const removedName = department;
      state.departments = state.departments.filter(
        (d) => d.toUpperCase() !== removedName.toUpperCase()
      );
      showToast(`No files uploaded in ${removedName} yet.`);
      const fallback = state.departments[0] || "CSE";
      if (fallback.toUpperCase() !== removedName.toUpperCase()) {
        state.expandedDept = "";
        department = fallback;
        await loadDirectory({ forceRefresh: false, silent: false });
        if (mySwitch !== switchSeq) return;
      }
    }

    renderDepartmentCards();
    if (state.query.trim()) renderSearchDropdown();
  }

  function renderSemesterGrid() {
    if (!semestersNavSection || !semesterGrid) return;
    // Hide the redundant standalone Semesters grid when expanding Department cards are active
    if (state.departments.length > 0 || state.loading || state.error || state.semesters.length === 0) {
      semestersNavSection.hidden = true;
      semesterGrid.innerHTML = "";
      return;
    }

    semestersNavSection.hidden = false;
    showAllSemBtn.hidden = !state.selectedSemesterId;

    semesterGrid.innerHTML = state.semesters
      .map((semester, idx) => {
        const num = extractSemesterNumber(semester.title, idx);
        const active = state.selectedSemesterId === semester.id;
        return `
          <button type="button" class="semester-tile${active ? " is-active" : ""}" data-sem-id="${escapeHtml(semester.id)}" aria-pressed="${active}">
            <span class="semester-tile-num">${escapeHtml(num)}</span>
            <span class="semester-tile-label">Semester</span>
          </button>
        `;
      })
      .join("");
  }

  function syncExploreActiveState() {
    exploreBtns.forEach((btn) => {
      const mode = btn.dataset.explore;
      const isActive =
        (mode === "notes" && state.type === "notes") ||
        (mode === "pyqs" && state.type === "pyqs");
      btn.classList.toggle("is-active", isActive);
    });
  }

  function setTypeFilter(selected) {
    state.type = selected;
    filterBtns.forEach((b) => {
      const isActive = b.dataset.filter === selected;
      b.classList.toggle("active", isActive);
      b.setAttribute("aria-selected", String(isActive));
    });
    syncExploreActiveState();
    render();
  }

  function applyThemePreference(theme) {
    if (theme === "light" || theme === "dark") {
      document.documentElement.setAttribute("data-theme", theme);
    } else {
      document.documentElement.removeAttribute("data-theme");
    }
  }

  function getCurrentEffectiveTheme() {
    const attr = document.documentElement.getAttribute("data-theme");
    if (attr === "light" || attr === "dark") return attr;
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  }

  function initTheme() {
    try {
      const saved = localStorage.getItem("uit_notes_theme");
      if (saved === "light" || saved === "dark") {
        applyThemePreference(saved);
      }
    } catch {
      // Ignore storage errors
    }
  }

  function renderResourceItem(item, query) {
    const safeUrl = sanitizeExternalUrl(item.url);
    const downloadUrl = buildDownloadUrl(safeUrl);
    const fmt = String(item.format || "FILE").toUpperCase();
    const badgeClass = getFileBadgeClass(fmt);
    const badgeHtml = `<span class="file-type-badge ${badgeClass}" aria-hidden="true">${escapeHtml(fmt.slice(0, 4))}</span>`;
    const tagHtml = item.tag ? `<span class="meta-pill">${highlightText(item.tag, query)}</span>` : "";
    const formatHtml = item.format ? `<span>${escapeHtml(item.format)}</span>` : "";
    const sizeHtml = item.size ? `<span>· ${escapeHtml(item.size)}</span>` : "";
    const sampleHtml = item.sample ? `<span class="meta-pill sample-pill">Sample</span>` : "";

    if (safeUrl) {
      const previewUrl = buildPreviewUrl(safeUrl);
      const fileId = extractDriveFileId(item, safeUrl);
      const isTeachable = fmt === "PDF" || TEACHABLE_IMAGE_FORMATS.has(fmt);
      const teachUrl =
        isTeachable && fileId
          ? `tutor.html?id=${encodeURIComponent(fileId)}&title=${encodeURIComponent(item.title || "Lecture Notes")}&format=${encodeURIComponent(fmt)}`
          : "";
      const teachBtnHtml = teachUrl
        ? `<a class="action-btn action-teach" href="${escapeHtml(teachUrl)}" aria-label="Teach ${escapeHtml(item.title)}" title="Teach with AI">${ICONS.teach}<span>Teach</span></a>`
        : "";
      const downloadBtnHtml = safeUrl
        ? `<a class="action-btn action-download" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer nofollow" aria-label="Open ${escapeHtml(item.title)} in Drive" title="Open in Drive">${ICONS.external}<span>Open in Drive</span></a>`
        : "";
      const previewBtnHtml = previewUrl
        ? `<button type="button" class="action-btn action-preview" data-file-id="${escapeHtml(fileId)}" data-preview-url="${escapeHtml(previewUrl)}" data-view-url="${escapeHtml(safeUrl)}" data-download-url="${escapeHtml(downloadUrl)}" data-teach-url="${escapeHtml(teachUrl)}" data-title="${escapeHtml(item.title)}" data-format="${escapeHtml(fmt)}" data-meta="${escapeHtml([item.tag, item.format, item.size].filter(Boolean).join(" · "))}" aria-label="Preview ${escapeHtml(item.title)}" title="Live preview">${ICONS.eye}<span>Preview</span></button>`
        : "";

      const titleMainHtml = previewUrl
        ? `<button type="button" class="resource-main resource-main-btn" data-file-id="${escapeHtml(fileId)}" data-preview-url="${escapeHtml(previewUrl)}" data-view-url="${escapeHtml(safeUrl)}" data-download-url="${escapeHtml(downloadUrl)}" data-teach-url="${escapeHtml(teachUrl)}" data-title="${escapeHtml(item.title)}" data-format="${escapeHtml(fmt)}" data-meta="${escapeHtml([item.tag, item.format, item.size].filter(Boolean).join(" · "))}">
            ${badgeHtml}
            <div class="resource-info">
              <span class="resource-title">${highlightText(item.title, query)}</span>
              <span class="resource-meta">${tagHtml}${formatHtml}${sizeHtml}${sampleHtml}</span>
            </div>
          </button>`
        : `<a class="resource-main" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer nofollow">
            ${badgeHtml}
            <div class="resource-info">
              <span class="resource-title">${highlightText(item.title, query)}</span>
              <span class="resource-meta">${tagHtml}${formatHtml}${sizeHtml}${sampleHtml}</span>
            </div>
          </a>`;

      return `
        <li>
          <div class="resource-item">
            ${titleMainHtml}
            <div class="resource-actions">
              ${teachBtnHtml}
              ${previewBtnHtml}
              ${downloadBtnHtml}
            </div>
          </div>
        </li>
      `;
    }

    return `
      <li>
        <a class="resource-item" href="#" data-placeholder="true" data-title="${escapeHtml(item.title)}">
          <div class="resource-main">
            ${badgeHtml}
            <div class="resource-info">
              <span class="resource-title">${highlightText(item.title, query)}</span>
              <span class="resource-meta">${tagHtml}${formatHtml}${sizeHtml}${sampleHtml}</span>
            </div>
          </div>
          <span class="resource-action">${ICONS.external}</span>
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

  function matchesBranchUnorganisedItem(item, targetDept) {
    const targetUpper = String(targetDept || "CSE").trim().toUpperCase();
    const title = String((item && item.title) || "").trim();
    const tag = String((item && item.tag) || "").trim();
    const combinedUpper = `${title} ${tag}`.toUpperCase();
    const branchList = Array.isArray(state.departments) && state.departments.length > 0
      ? state.departments.map((d) => String(d || "").trim().toUpperCase()).filter(Boolean)
      : ["CSE", "IT", "AEIE", "CE", "EE", "ECE"];

    // Match explicit branch prefix like "AEIE__file", "IT_file", "EE - file", or tag containing branch code
    for (const b of branchList) {
      const prefixRe = new RegExp(`^${escapeRegExp(b)}(?:__|_|\\s*-\\s*|\\s+|$)`);
      if (prefixRe.test(title.toUpperCase())) {
        return b === targetUpper;
      }
    }
    // Check tag fallback if title has no prefix
    for (const b of branchList) {
      if (new RegExp(`\\b${escapeRegExp(b)}\\b`).test(tag.toUpperCase())) {
        return b === targetUpper;
      }
    }
    // Unprefixed legacy uploads belong to the default CSE branch
    return targetUpper === "CSE" || combinedUpper.length === 0;
  }

  function getLatestFiveDirectoryFiles() {
    const seen = new Set();
    const branchUnorg = (state.recentlyUploaded || []).filter((it) =>
      matchesBranchUnorganisedItem(it, department)
    );
    branchUnorg.forEach((it) => {
      const k = (it && (it.fileId || it.url)) || "";
      if (k) seen.add(k);
    });

    const pool = [];
    const walkLatestTree = (node, semTitle, pathParts) => {
      if (!node) return;
      const cleanParts = pathParts.filter(Boolean);
      (node.files || []).forEach((item) => {
        const key = (item && (item.fileId || item.url)) || "";
        if (!key || seen.has(key)) return;
        seen.add(key);
        const contextTag = [semTitle, ...cleanParts].filter(Boolean).join(" › ");
        pool.push({
          ...item,
          tag: item.tag ? `${contextTag} · ${item.tag}` : contextTag,
        });
      });
      (node.folders || []).forEach((child) => {
        walkLatestTree(child, semTitle, [...cleanParts, child.name]);
      });
    };

    (state.semesters || []).forEach((semester, semIdx) => {
      const shortSem = getShortSemLabel(semester.title, semIdx);
      (semester.papers || []).forEach((paper) => {
        const pushList = (list, kindLabel) => {
          (list || []).forEach((item) => {
            const key = item.fileId || item.url || "";
            if (!key || seen.has(key)) return;
            seen.add(key);
            const contextTag = [shortSem, paper.code, kindLabel].filter(Boolean).join(" › ");
            pool.push({
              ...item,
              tag: item.tag ? `${contextTag} · ${item.tag}` : contextTag,
            });
          });
        };
        pushList(paper.notes, "Notes");
        pushList(paper.pyqs, "PYQs");
      });
      // Also walk custom recursive folder trees so nested files appear in Latest 5 uploaded for EVERY branch!
      if (semester.tree) {
        walkLatestTree(semester.tree, shortSem, []);
      }
    });

    pool.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
    return pool.slice(0, 5);
  }

  function renderRecentSection(rawQuery, terms) {
    if (state.loading || state.error) {
      recentSection.hidden = true;
      recentSection.innerHTML = "";
      return 0;
    }

    const branchUnorganised = (state.recentlyUploaded || []).filter((item) =>
      matchesBranchUnorganisedItem(item, department)
    );
    const matchedUnorganised = branchUnorganised.filter((item) => {
      if (!terms.length) return true;
      return matchesAllTerms(
        `recently uploaded unorganised ${department} ${item.title} ${item.tag || ""} ${item.format || ""}`,
        terms
      );
    });

    const latestFiveAll = getLatestFiveDirectoryFiles();
    const matchedLatest = latestFiveAll.filter((item) => {
      if (!terms.length) return true;
      return matchesAllTerms(
        `recently uploaded latest ${department} ${item.title} ${item.tag || ""} ${item.format || ""}`,
        terms
      );
    });

    // Auto-hide the entire Recently Uploaded section (and shortcut pill) whenever no files exist for this branch!
    const hasAnyRecent = matchedUnorganised.length > 0 || matchedLatest.length > 0;
    const recentShortcutBtn = document.querySelector('[data-explore="recent"]');
    if (recentShortcutBtn && !terms.length) {
      recentShortcutBtn.hidden = !hasAnyRecent;
    }

    if (!hasAnyRecent) {
      recentSection.hidden = true;
      recentSection.innerHTML = "";
      return 0;
    }

    const latestBlockHtml =
      matchedLatest.length > 0
        ? `
          <div class="recent-subgroup">
            <div class="recent-subgroup-head">
              <span class="recent-subgroup-title">Latest 5 uploaded</span>
              <span class="subsection-count">${matchedLatest.length}</span>
            </div>
            <ul class="resource-list">${matchedLatest.map((item) => renderResourceItem(item, rawQuery)).join("")}</ul>
          </div>
        `
        : "";

    const unorganisedBlockHtml =
      matchedUnorganised.length > 0
        ? `
          <div class="recent-subgroup">
            <div class="recent-subgroup-head">
              <span class="recent-subgroup-title">Unorganised uploads</span>
              <span class="subsection-count">${matchedUnorganised.length}</span>
            </div>
            <ul class="resource-list">${matchedUnorganised.map((item) => renderResourceItem(item, rawQuery)).join("")}</ul>
          </div>
        `
        : "";

    const totalBadgeCount = matchedUnorganised.length + matchedLatest.length;
    const deptLabel = String(department || "CSE").trim().toUpperCase();

    recentSection.hidden = false;
    recentSection.innerHTML = `
      <div class="recent-card">
        <div class="recent-header">
          <div class="recent-title-group">
            <h2 class="recent-title">Recently Uploaded · ${escapeHtml(deptLabel)}</h2>
            ${totalBadgeCount > 0 ? `<span class="subsection-count">${totalBadgeCount}</span>` : ""}
          </div>
          <button type="button" class="refresh-btn" data-open-upload="true">
            ${ICONS.upload}
            <span>Upload file</span>
          </button>
        </div>
        <div class="recent-body">
          ${unorganisedBlockHtml}
          ${latestBlockHtml}
        </div>
      </div>
    `;

    // Only count unorganised items here to avoid double-counting directory items in search totals
    return matchedUnorganised.length;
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

  function renderHallOfFame() {
    if (!hallOfFameSection || !hofList || !hofCount) return;
    if (state.loading || state.error) {
      hallOfFameSection.hidden = true;
      hofList.innerHTML = "";
      return;
    }

    hallOfFameSection.hidden = false;
    if (!state.contributors || state.contributors.length === 0) {
      hofCount.textContent = "0";
      hofList.innerHTML = `<li class="hof-empty">No contributors listed yet.</li>`;
      return;
    }

    hofCount.textContent = String(state.contributors.length);
    hofList.innerHTML = state.contributors
      .map((entry, idx) => {
        const isTop = idx === 0;
        const noteHtml = entry.note
          ? `<span class="hof-note">${escapeHtml(entry.note)}</span>`
          : "";
        return `
          <li class="hof-item${isTop ? " hof-item-top" : ""}">
            <span class="hof-rank" aria-hidden="true">${idx + 1}</span>
            <div class="hof-info">
              <span class="hof-name">${escapeHtml(entry.name)}</span>
              ${noteHtml}
            </div>
          </li>
        `;
      })
      .join("");
  }

  function render() {
    clearSearchBtn.hidden = !state.query;
    loadingState.hidden = !state.loading;
    errorState.hidden = state.loading || !state.error;
    refreshBtn.hidden = !state.isLiveMode;
    refreshBtn.classList.toggle("is-spinning", state.loading);
    renderStorageFooter();
    renderDepartmentCards();
    renderSemesterGrid();
    renderQuickNav(state.semesters);
    renderHallOfFame();
    renderSyllabusDropdown();
    syncExploreActiveState();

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

    // Global multi-branch search engine view when NO branch card is selected/expanded
    if (!state.expandedDept && rawQuery.length > 0) {
      ensureAllBranchesLoaded();
      const index = buildSearchIndex();
      const rankedAll = index
        .map((it) => ({ item: it, score: rankSearchMatch(it, rawQuery, terms) }))
        .filter((entry) => {
          if (entry.score <= 0) return false;
          if (state.type === "all") return true;
          const ctxLow = entry.item.context.toLowerCase();
          if (state.type === "pyqs") return ctxLow.includes("pyq") || entry.item.tag.toLowerCase().includes("pyq");
          return !ctxLow.includes("pyq");
        })
        .sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title))
        .map((entry) => entry.item);

      recentSection.hidden = true;
      recentSection.innerHTML = "";
      if (rankedAll.length === 0) {
        directoryRoot.innerHTML = "";
        emptyState.hidden = false;
        emptyTitle.textContent = "No matching notes or PYQs";
        emptyText.textContent = `No files matched "${rawQuery}" across any branch.`;
        emptyResetBtn.hidden = false;
        resultsStatus.textContent = allDeptLoadingPromise ? "Searching all branches…" : "";
      } else {
        emptyState.hidden = true;
        const rowsHtml = rankedAll
          .map((it) => {
            const routeHtml = renderRoutePillsHtml(it.routeParts, it.branch, it.semester);
            const itemHtml = renderResourceItem(it.raw || it, rawQuery);
            return `<div class="global-search-item"><div class="global-search-route">${routeHtml}</div><ul class="resource-list">${itemHtml}</ul></div>`;
          })
          .join("");
        directoryRoot.innerHTML = `
          <section class="semester-section global-search-section">
            <div class="semester-header">
              <h2 class="semester-title">All Branches</h2>
            </div>
            <div class="tree-root-wrap">${rowsHtml}</div>
          </section>
        `;
        resultsStatus.textContent = allDeptLoadingPromise
          ? `Found ${rankedAll.length} so far · checking remaining branches…`
          : `Showing ${rankedAll.length} ${rankedAll.length === 1 ? "result" : "results"} across all branches`;
      }
      return;
    }

    let totalVisiblePapers = 0;
    let totalVisibleNotes = 0;
    let totalVisiblePyqs = 0;

    const semesterHtmlParts = [];

    const activeSemesters = state.selectedSemesterId
      ? state.semesters.filter((sem) => sem.id === state.selectedSemesterId)
      : state.semesters;

    activeSemesters.forEach((semester, semIdx) => {
      // When NOT searching/filtering by Notes/PYQs, render the dynamic recursive Folder Tree!
      // (Files first, then subfolder cards recursively to ANY depth — zero manual edits ever needed!)
      if (!isFiltering) {
        const tree = getSemesterTree(semester);
        const totalFilesInSem = countTreeFiles(tree);
        const totalSubFolders = countTreeDirectFolders(tree);
        if (totalFilesInSem === 0 && totalSubFolders === 0) return;

        totalVisibleNotes += totalFilesInSem;
        totalVisiblePapers += totalSubFolders;

        const semMetaParts = [];
        if (totalSubFolders > 0) semMetaParts.push(`${totalSubFolders} ${totalSubFolders === 1 ? "Folder" : "Folders"}`);
        if (totalFilesInSem > 0) semMetaParts.push(`${totalFilesInSem} ${totalFilesInSem === 1 ? "File" : "Files"}`);

        semesterHtmlParts.push(`
          <section class="semester-section" id="sem-${encodeURIComponent(semester.id)}">
            <div class="semester-header">
              <h2 class="semester-title">${escapeHtml(semester.title)}</h2>
            </div>
            <div class="tree-root-wrap">
              ${renderFolderNodeContentsHtml(tree, `sem:${semester.id}`, rawQuery, 0)}
            </div>
          </section>
        `);
        return;
      }

      const paperCards = [];
      const shortSem = getShortSemLabel(semester.title, semIdx);
      const deptLabel = String(department || "CSE").trim().toUpperCase();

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
        const isCollapsed = !terms.length && state.expandedKey !== key;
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
                <div class="paper-title-row">
                  <span class="paper-code">${highlightText(paper.code, rawQuery)}</span>
                  <span class="meta-pill search-branch-pill">${escapeHtml(deptLabel)}</span>
                  <span class="meta-pill search-sem-pill">${escapeHtml(shortSem)}</span>
                </div>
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

      // Also include matching files from custom nested folders in semester.tree
      // (so folders outside standard Notes/PYQs always appear in #directoryRoot search too!)
      if (semester.tree && terms.length > 0 && state.type === "all") {
        const seenIds = new Set();
        semester.papers.forEach((p) => {
          (p.notes || []).concat(p.pyqs || []).forEach((it) => {
            if (it && it.fileId) seenIds.add(it.fileId);
          });
        });
        const extraMatches = [];
        const walkExtra = (node, pathParts) => {
          if (!node) return;
          const ctxLabel = pathParts.filter(Boolean).join(" / ");
          (node.files || []).forEach((it) => {
            if (it && it.fileId && seenIds.has(it.fileId)) return;
            const hay = `${semester.title} ${ctxLabel} ${it.title || ""} ${it.format || ""}`;
            if (matchesAllTerms(hay, terms)) {
              extraMatches.push({ ...it, tag: it.tag || ctxLabel });
              if (it.fileId) seenIds.add(it.fileId);
            }
          });
          (node.folders || []).forEach((child) => walkExtra(child, [...pathParts, child.name]));
        };
        walkExtra(semester.tree, []);
        if (extraMatches.length > 0) {
          totalVisibleNotes += extraMatches.length;
          totalVisiblePapers += 1;
          paperCards.push(`
            <article class="paper-card" data-key="${escapeHtml(semester.id)}::extra">
              <div class="paper-header">
                <div class="paper-title-group">
                  <div class="paper-title-row">
                    <span class="paper-code">Other Folders</span>
                    <span class="meta-pill search-branch-pill">${escapeHtml(deptLabel)}</span>
                    <span class="meta-pill search-sem-pill">${escapeHtml(shortSem)}</span>
                  </div>
                </div>
                <div class="paper-header-right">
                  <span class="paper-counts">${extraMatches.length} ${extraMatches.length === 1 ? "File" : "Files"}</span>
                </div>
              </div>
              <div class="paper-body single-column">
                <ul class="resource-list">${extraMatches.map((it) => renderResourceItem(it, rawQuery)).join("")}</ul>
              </div>
            </article>
          `);
        }
      }

      if (paperCards.length > 0) {
        semesterHtmlParts.push(`
          <section class="semester-section" id="sem-${encodeURIComponent(semester.id)}">
            <div class="semester-header">
              <h2 class="semester-title">${escapeHtml(semester.title)}</h2>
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
    const hasRecentVisible = !recentSection.hidden;
    const hasAnyContent = hasDirectoryResults || hasRecentVisible || !isFiltering;

    emptyState.hidden = hasAnyContent;

    if (!hasAnyContent) {
      emptyTitle.textContent = "No matching notes or PYQs";
      emptyText.textContent = rawQuery
        ? `No notes or PYQs matched "${rawQuery}". Try another keyword or paper code.`
        : "No items match the selected filter.";
      emptyResetBtn.hidden = false;
      resultsStatus.textContent = state.isLiveMode && state.updatedAt ? formatSyncedStatus() : "";
    } else if (isFiltering) {
      resultsStatus.textContent =
        totalItems > 0
          ? `Showing ${totalItems} ${totalItems === 1 ? "result" : "results"}`
          : "Showing matching recent files";
    } else if (state.isLiveMode && state.updatedAt) {
      resultsStatus.innerHTML = formatSyncedStatus();
    } else {
      resultsStatus.textContent = "";
    }
  }

  function formatSyncedStatus() {
    if (state.syncing) {
      return `<span class="sync-dot" aria-hidden="true"></span>Syncing…`;
    }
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
    state.selectedSemesterId = "";
    searchInput.value = "";
    setTypeFilter("all");
    searchInput.focus();
  }

  /* ---------- Syllabus Navbar Dropdown ---------- */
  function closeSyllabusMenu() {
    if (!syllabusMenu || !syllabusBtn) return;
    syllabusMenu.hidden = true;
    syllabusBtn.setAttribute("aria-expanded", "false");
  }

  function renderSyllabusDropdown() {
    if (!syllabusMenu) return;
    if (state.loading) {
      syllabusMenu.innerHTML = `<p class="nav-dropdown-empty">Loading syllabus…</p>`;
      return;
    }
    const items = Array.isArray(state.syllabus) ? state.syllabus : [];
    if (items.length === 0) {
      syllabusMenu.innerHTML = `<p class="nav-dropdown-empty">No syllabus uploaded yet.</p>`;
      return;
    }

    syllabusMenu.innerHTML = items
      .map((item) => {
        const safeUrl = sanitizeExternalUrl(item.url);
        if (!safeUrl) return "";
        const previewUrl = buildPreviewUrl(safeUrl);
        const downloadUrl = buildDownloadUrl(safeUrl);
        const fmt = String(item.format || "PDF").toUpperCase();
        const badgeClass = getFileBadgeClass(fmt);
        const fileId = extractDriveFileId(item, safeUrl);
        const isTeachable = fmt === "PDF" || TEACHABLE_IMAGE_FORMATS.has(fmt);
        const teachUrl =
          isTeachable && fileId
            ? `tutor.html?id=${encodeURIComponent(fileId)}&title=${encodeURIComponent(item.title || "Syllabus")}&format=${encodeURIComponent(fmt)}`
            : "";
        const metaText = [item.tag, fmt, item.size].filter(Boolean).join(" · ");

        return `
          <button
            type="button"
            class="nav-dropdown-item"
            role="menuitem"
            data-syllabus-preview="true"
            data-file-id="${escapeHtml(fileId)}"
            data-preview-url="${escapeHtml(previewUrl)}"
            data-view-url="${escapeHtml(safeUrl)}"
            data-download-url="${escapeHtml(downloadUrl)}"
            data-teach-url="${escapeHtml(teachUrl)}"
            data-title="${escapeHtml(item.title || "Syllabus")}"
            data-format="${escapeHtml(fmt)}"
            data-meta="${escapeHtml(metaText)}"
          >
            <span class="file-type-badge ${badgeClass}" aria-hidden="true">${escapeHtml(fmt.slice(0, 4))}</span>
            <span class="nav-dropdown-item-info">
              <span class="nav-dropdown-item-title">${escapeHtml(item.title || "Syllabus")}</span>
              ${metaText ? `<span class="nav-dropdown-item-meta">${escapeHtml(metaText)}</span>` : ""}
            </span>
          </button>
        `;
      })
      .join("");
  }

  if (syllabusBtn && syllabusMenu) {
    syllabusBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      const willOpen = syllabusMenu.hidden;
      syllabusMenu.hidden = !willOpen;
      syllabusBtn.setAttribute("aria-expanded", String(willOpen));
      if (willOpen) renderSyllabusDropdown();
    });

    syllabusMenu.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-syllabus-preview]");
      if (!btn) return;
      closeSyllabusMenu();
      if (btn.dataset.previewUrl) {
        openPreviewModal(btn);
      } else if (btn.dataset.viewUrl) {
        window.open(btn.dataset.viewUrl, "_blank", "noopener,noreferrer");
      }
    });

    document.addEventListener("click", (event) => {
      if (
        syllabusDropdown &&
        !syllabusMenu.hidden &&
        !syllabusDropdown.contains(event.target)
      ) {
        closeSyllabusMenu();
      }
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !syllabusMenu.hidden) {
        closeSyllabusMenu();
        syllabusBtn.focus();
      }
    });
  }

  function computeDirectorySignature(payload) {
    try {
      return JSON.stringify({
        departments: payload.departments || [],
        semesters: payload.semesters || [],
        recentlyUploaded: payload.recentlyUploaded || [],
        syllabus: payload.syllabus || [],
        contributors: payload.contributors || [],
        storageBytes: payload.storageBytes ?? null,
      });
    } catch {
      return "";
    }
  }

  function readLocalDirectoryCache(deptName = department) {
    try {
      const raw = localStorage.getItem(getDirCacheKey(deptName));
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || !parsed.payload) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function writeLocalDirectoryCache(payload, sig, deptName = department) {
    try {
      localStorage.setItem(
        getDirCacheKey(deptName),
        JSON.stringify({
          payload,
          cachedAt: Date.now(),
          sig: sig || computeDirectorySignature(payload),
        })
      );
    } catch {
      // Ignore storage quota / private mode errors
    }
  }

  function applyDirectoryPayload(payload) {
    cacheDeptPayloadForSearch(department, payload);
    const incomingSemesters = normalizeSemesters(payload.semesters || []);
    const incomingDepts = Array.isArray(payload.departments)
      ? Array.from(
          new Set(
            payload.departments
              .map((d) => String(d || "").trim())
              .filter(Boolean)
          )
        )
      : [];

    // Keep strictly non-empty departments (client-side safety net if old Code.gs returns empty ones)
    if (incomingDepts.length > 0) {
      state.departments = incomingDepts.filter((d) => {
        if (d.toUpperCase() === department.toUpperCase()) {
          return incomingSemesters.length > 0;
        }
        return true;
      });
    } else if (incomingSemesters.length > 0) {
      state.departments = [department];
    } else {
      state.departments = [];
    }

    state.semesters = incomingSemesters;
    state.recentlyUploaded = Array.isArray(payload.recentlyUploaded) ? payload.recentlyUploaded : [];
    state.syllabus = Array.isArray(payload.syllabus) ? payload.syllabus : [];
    state.contributors = Array.isArray(payload.contributors) ? payload.contributors : [];
    state.storageBytes =
      typeof payload.storageBytes === "number" && Number.isFinite(payload.storageBytes)
        ? payload.storageBytes
        : null;
    state.updatedAt = payload.updatedAt || new Date().toISOString();
  }

  function persistCurrentStateToCache() {
    const snapshot = {
      department,
      departments: state.departments,
      updatedAt: state.updatedAt || new Date().toISOString(),
      storageBytes: state.storageBytes,
      semesters: state.semesters,
      recentlyUploaded: state.recentlyUploaded,
      syllabus: state.syllabus,
      contributors: state.contributors,
    };
    lastDirSignature = computeDirectorySignature(snapshot);
    writeLocalDirectoryCache(snapshot, lastDirSignature, department);
  }

  async function loadDirectory({ forceRefresh = false, silent = false } = {}) {
    const reqDept = department;
    const reqDeptUpper = String(reqDept || "CSE").trim().toUpperCase();
    const reqSeq = ++dirLoadSeq;

    // Tier 0: Render instantly from localStorage on initial load (zero skeleton flash!)
    let hadCachedData = false;
    if (!forceRefresh && !silent) {
      const cached = readLocalDirectoryCache();
      if (cached && cached.payload) {
        hadCachedData = true;
        lastDirSignature = cached.sig || computeDirectorySignature(cached.payload);
        applyDirectoryPayload(cached.payload);
        state.loading = false;
        state.syncing = true;
        state.error = "";
        renderQuickNav(state.semesters);
        render();
      }
    }

    if (!hadCachedData && !silent) {
      state.loading = true;
      state.syncing = false;
      state.error = "";
      render();
    } else {
      state.syncing = true;
      if (state.isLiveMode && state.updatedAt && resultsStatus && !state.query.trim()) {
        resultsStatus.innerHTML = formatSyncedStatus();
      }
    }

    try {
      const url = new URL(apiEndpoint, window.location.origin);
      url.searchParams.set("dept", reqDept);
      if (forceRefresh) {
        url.searchParams.set("refresh", "1");
      }

      const response = await fetch(url.toString(), {
        method: "GET",
        headers: { Accept: "application/json" },
        cache: "no-store",
        credentials: "omit",
      });

      const payload = await response.json().catch(() => null);
      if (reqSeq !== dirLoadSeq || reqDeptUpper !== String(department || "CSE").trim().toUpperCase()) {
        return;
      }

      if (!response.ok) {
        throw new Error(
          payload && payload.error ? payload.error : `Unable to load directory (HTTP ${response.status})`
        );
      }

      if (!payload || payload.error) {
        throw new Error(payload && payload.error ? payload.error : "Invalid directory response.");
      }

      lastDirFetchAt = Date.now();
      const newSig = computeDirectorySignature(payload);
      const changed = !hadCachedData || newSig !== lastDirSignature;

      state.loading = false;
      state.syncing = false;
      state.error = "";

      cacheDeptPayloadForSearch(reqDeptUpper, payload);
      if (changed || forceRefresh) {
        lastDirSignature = newSig;
        applyDirectoryPayload(payload);
        writeLocalDirectoryCache(payload, newSig);
        renderQuickNav(state.semesters);
        render();
      } else {
        // Nothing changed in Drive — update timestamp silently (zero DOM redraw, zero toast!)
        state.updatedAt = payload.updatedAt || state.updatedAt;
        if (resultsStatus && !state.query.trim() && state.type === "all") {
          resultsStatus.innerHTML = formatSyncedStatus();
        }
      }

      // Warm-cache all other branches quietly in the background so switching branches
      // and expanding semester buttons is ALWAYS instantaneous (0ms)!
      if (state.isLiveMode && state.departments.length > 1) {
        setTimeout(() => ensureAllBranchesLoaded(), 150);
      }

      // Only show toast on explicit manual Refresh button click
      if (forceRefresh) {
        showToast("Directory refreshed.");
      }
    } catch (err) {
      if (reqSeq !== dirLoadSeq) return;
      state.loading = false;
      state.syncing = false;
      if (hadCachedData || silent || state.semesters.length > 0) {
        // Keep cached directory displayed smoothly offline
        if (resultsStatus && !state.query.trim()) {
          resultsStatus.textContent = "Cached · offline";
        }
        return;
      }
      state.error = err && err.message ? err.message : "Unable to load notes right now.";
      renderQuickNav([]);
      render();
    }
  }

  // Quietly re-check directory when returning to an open tab after > 5 min
  document.addEventListener("visibilitychange", () => {
    if (
      document.visibilityState === "visible" &&
      state.isLiveMode &&
      !state.loading &&
      !state.syncing &&
      Date.now() - lastDirFetchAt > TAB_REVALIDATE_MS
    ) {
      loadDirectory({ silent: true });
    }
  });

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
    if (uploadDateInput) uploadDateInput.value = "";
    compressionMode.value = "max";
    uploadError.hidden = true;
    uploadError.textContent = "";
    if (uploadBatchProgress) {
      uploadBatchProgress.hidden = true;
      if (batchProgressFill) {
        batchProgressFill.style.width = "0%";
        batchProgressFill.classList.remove("is-active", "is-done", "is-error");
      }
      if (batchProgressLabel) batchProgressLabel.textContent = "Preparing upload…";
      if (batchProgressMeta) batchProgressMeta.textContent = "0%";
    }
    renderUploadQueue();
  }

  function showUploadError(message) {
    uploadError.textContent = message;
    uploadError.hidden = false;
  }

  function closeAllUploadDialogs() {
    if (uploadDeptModal) uploadDeptModal.hidden = true;
    if (uploadModal) uploadModal.hidden = true;
    selectedUploadDept = "";
    uploadQueue.forEach(revokeItemPreview);
    uploadQueue = [];
    uploadBtn.focus();
  }

  function openUploadModal() {
    // Always ask department (CSE or IT) first!
    selectedUploadDept = "";
    resetUploadState();
    uploadModal.hidden = true;
    if (uploadDeptModal) {
      uploadDeptModal.hidden = false;
      const firstBtn = uploadDeptBtns[0];
      if (firstBtn) firstBtn.focus();
      return;
    }
    selectedUploadDept = "CSE";
    uploadModal.hidden = false;
    dropZone.focus();
  }

  const ALLOWED_UPLOAD_DEPTS = new Set(["CSE", "IT", "AEIE", "CE", "EE", "ECE"]);

  function normalizeUploadDept(rawDept) {
    const clean = String(rawDept || "").trim().toUpperCase();
    return ALLOWED_UPLOAD_DEPTS.has(clean) ? clean : "CSE";
  }

  function proceedWithUploadDept(dept) {
    const cleanDept = normalizeUploadDept(dept);
    selectedUploadDept = cleanDept;
    if (uploadDeptBadge) uploadDeptBadge.textContent = cleanDept;
    if (uploadDeptModal) uploadDeptModal.hidden = true;
    resetUploadState();
    uploadModal.hidden = false;
    dropZone.focus();
  }

  function closeUploadModal() {
    if (isUploadingBatch) return;
    closeAllUploadDialogs();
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
          statusText = `${item.progress || 0}%`;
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
        const progressLine =
          isUploading
            ? `
              <div class="item-progress-wrap" data-progress-for="${item.id}">
                <div class="progress-track">
                  <div class="progress-fill is-active" data-bar-for="${item.id}"></div>
                </div>
                <div class="item-progress-meta">
                  <span data-bytes-for="${item.id}">${formatBytes(item.loadedBytes || 0)} / ${formatBytes(item.blob ? item.blob.size : 0)}</span>
                  <span data-speed-for="${item.id}">${escapeHtml(item.speedText || "Starting…")}</span>
                </div>
              </div>
            `
            : "";
        const removeBtn =
          !isUploadingBatch && !isDone
            ? `<button type="button" class="queue-remove-btn" data-remove-id="${item.id}" aria-label="Remove ${escapeHtml(item.fileName)}">${ICONS.close}</button>`
            : "";

        return `
          <li class="${cardClass}" data-card-id="${item.id}">
            ${thumbHtml}
            <div class="preview-details">
              <p class="preview-name">${escapeHtml(item.fileName)}</p>
              ${statsLine}
              ${noteLine}
              ${progressLine}
            </div>
            <div class="queue-item-actions">
              <span class="${statusClass}" data-status-for="${item.id}">${statusText}</span>
              ${removeBtn}
            </div>
          </li>
        `;
      })
      .join("");

    // Apply per-file progress bar widths via CSSOM (no inline style="" attribute needed under strict CSP)
    uploadQueue.forEach((item) => {
      if (item.status === "uploading") {
        const bar = uploadQueueList.querySelector(`[data-bar-for="${item.id}"]`);
        if (bar) bar.style.width = `${Math.min(100, Math.max(0, item.progress || 0))}%`;
      }
    });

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
    // Fast path: off-main-thread image decoding via createImageBitmap
    if (typeof window.createImageBitmap === "function") {
      return window.createImageBitmap(file).catch(() => loadImageElementFallback(file));
    }
    return loadImageElementFallback(file);
  }

  function loadImageElementFallback(file) {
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

  function loadCompressLib(url) {
    if (loadedCompressLibs.has(url)) return loadedCompressLibs.get(url);
    const p = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = url;
      s.async = true;
      s.crossOrigin = "anonymous";
      s.onload = () => resolve(true);
      s.onerror = () => reject(new Error("Compressor library unavailable."));
      document.head.appendChild(s);
    });
    loadedCompressLibs.set(url, p);
    return p;
  }

  function enhanceGrayscaleDocIfText(canvas) {
    try {
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return false;
      const w = canvas.width;
      const h = canvas.height;
      const imgData = ctx.getImageData(0, 0, w, h);
      const d = imgData.data;
      const total = w * h;
      const step = Math.max(1, Math.floor(total / 1600));
      let sampled = 0;
      let grayCount = 0;
      let brightCount = 0;
      for (let p = 0; p < total; p += step) {
        const i = p * 4;
        const r = d[i];
        const g = d[i + 1];
        const b = d[i + 2];
        if (Math.max(r, g, b) - Math.min(r, g, b) < 20) grayCount += 1;
        if (r + g + b > 540) brightCount += 1;
        sampled += 1;
      }
      if (!sampled || grayCount / sampled < 0.90 || brightCount / sampled < 0.35) return false;
      for (let i = 0; i < d.length; i += 4) {
        const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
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

  async function compressImageSmart(file, presetKey) {
    const preset = COMPRESSION_PRESETS[presetKey] || COMPRESSION_PRESETS.max;
    const img = await loadImageFromFile(file);

    const origW = img.naturalWidth || img.width;
    const origH = img.naturalHeight || img.height;
    const longEdge = Math.max(origW, origH);
    const shortEdge = Math.max(1, Math.min(origW, origH));
    const aspectRatio = longEdge / shortEdge;
    const MAX_CANVAS_DIM = 16000;

    const buildScaled = (maxEdge, applyGray) => {
      let scale = 1;
      if (aspectRatio > 2.2) {
        if (shortEdge > preset.maxShortEdge) scale = Math.min(scale, preset.maxShortEdge / shortEdge);
        if (longEdge * scale > MAX_CANVAS_DIM) scale = Math.min(scale, MAX_CANVAS_DIM / longEdge);
      } else if (longEdge > maxEdge) {
        scale = maxEdge / longEdge;
      }
      const tw = Math.max(1, Math.round(origW * scale));
      const th = Math.max(1, Math.round(origH * scale));
      const c = document.createElement("canvas");
      c.width = tw;
      c.height = th;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, tw, th);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, tw, th);
      if (applyGray) enhanceGrayscaleDocIfText(c);
      return { canvas: c, tw, th };
    };

    const probe = buildScaled(480, false);
    const isGrayDoc = enhanceGrayscaleDocIfText(probe.canvas);

    // Multi-step sharp KB ladder (WebP vs JPEG — always picks strictly smaller!)
    const targetBytes = preset.targetBytes || 280 * 1024;
    const steps =
      presetKey === "light"
        ? [
            { maxEdge: preset.maxEdge, q: preset.webpQuality },
            { maxEdge: 1920, q: 0.70 },
          ]
        : presetKey === "balanced"
          ? [
              { maxEdge: preset.maxEdge, q: preset.webpQuality },
              { maxEdge: 1600, q: 0.56 },
              { maxEdge: 1360, q: 0.48 },
            ]
          : [
              { maxEdge: 1920, q: 0.64 },
              { maxEdge: 1600, q: 0.56 },
              { maxEdge: 1360, q: 0.48 },
              { maxEdge: 1180, q: 0.42 },
              { maxEdge: 1024, q: 0.36 },
            ];

    let bestBlob = null;
    let bestExt = "webp";
    let bestMime = "image/webp";
    let bestDims = `${origW}×${origH}`;

    for (const step of steps) {
      const { canvas, tw, th } = buildScaled(step.maxEdge, isGrayDoc);
      const webp = await canvasToBlob(canvas, "image/webp", step.q);
      const jpg = await canvasToBlob(canvas, "image/jpeg", step.q);
      const pick =
        webp && webp.type === "image/webp" && (!jpg || webp.size <= jpg.size)
          ? { blob: webp, ext: "webp", mime: "image/webp" }
          : jpg
            ? { blob: jpg, ext: "jpg", mime: "image/jpeg" }
            : null;
      if (pick && (!bestBlob || pick.blob.size < bestBlob.size)) {
        bestBlob = pick.blob;
        bestExt = pick.ext;
        bestMime = pick.mime;
        bestDims = `${tw}×${th}`;
      }
      if (pick && pick.blob.size <= targetBytes) break;
    }

    if (img && typeof img.close === "function") img.close();

    if (!bestBlob || bestBlob.size >= file.size) {
      return {
        blob: file,
        fileName: file.name,
        mimeType: file.type || "image/jpeg",
        compressed: false,
        origDims: `${origW}×${origH}`,
        newDims: `${origW}×${origH}`,
        isGrayDoc: false,
      };
    }

    const baseName = file.name.replace(/\.[^.]+$/, "");
    return {
      blob: bestBlob,
      fileName: `${baseName}.${bestExt}`,
      mimeType: bestMime,
      compressed: true,
      origDims: `${origW}×${origH}`,
      newDims: bestDims,
      isGrayDoc,
    };
  }

  async function compressPdfSmart(file, presetKey, onStage) {
    const preset = COMPRESSION_PRESETS[presetKey] || COMPRESSION_PRESETS.max;
    const targetFloor = preset.targetBytes || 280 * 1024;
    if (file.size <= targetFloor) {
      return { blob: file, compressed: false, note: "Already compact" };
    }

    if (onStage) onStage("Loading PDF compressor…");
    const pdfOk = await ensurePdfJsForPreview();
    await loadCompressLib(UPLOAD_PDFLIB_URL).catch(() => false);
    if (!pdfOk || !window.pdfjsLib || !window.PDFLib) {
      return { blob: file, compressed: false, note: "Text & formatting preserved" };
    }

    const origBytes = new Uint8Array(await file.arrayBuffer());
    let bestBytes = origBytes;
    let note = "Lossless";

    // Pass 0: Lossless structural repack (keeps selectable vector text!)
    try {
      if (onStage) onStage("Optimizing PDF structure…");
      const srcDoc = await window.PDFLib.PDFDocument.load(origBytes, { ignoreEncryption: true });
      const repacked = await srcDoc.save({ useObjectStreams: true });
      if (repacked && repacked.byteLength < bestBytes.byteLength) {
        bestBytes = repacked;
        note = "Lossless repack";
      }
      if (bestBytes.byteLength <= targetFloor) {
        return {
          blob: new File([bestBytes], file.name, { type: "application/pdf", lastModified: Date.now() }),
          compressed: bestBytes.byteLength < file.size,
          note,
        };
      }
    } catch {
      // Encrypted/unusual PDF — proceed to page render compression
    }

    // Pass 1+: Adaptive KB-targeted page compression with crisp B&W text enhancement
    const pdfDoc = await window.pdfjsLib.getDocument({ data: origBytes.slice() }).promise;
    const pageCount = pdfDoc.numPages || 1;
    const targetBytes = Math.min(
      MAX_UPLOAD_BYTES,
      Math.max(300 * 1024, pageCount * (preset.pdfPerPageBytes || 45 * 1024))
    );
    const profiles =
      presetKey === "light"
        ? [{ scale: 1.6, q: 0.72, label: "high detail" }]
        : pageCount <= 15
          ? [
              { scale: 1.45, q: 0.56, label: "balanced KB" },
              { scale: 1.22, q: 0.46, label: "compact KB" },
              { scale: 1.05, q: 0.38, label: "ultra KB" },
            ]
          : [
              { scale: 1.25, q: 0.48, label: "compact KB" },
              { scale: 1.05, q: 0.40, label: "sharp KB" },
              { scale: 0.92, q: 0.34, label: "ultra KB" },
            ];

    let grayPages = 0;
    for (const prof of profiles) {
      const outDoc = await window.PDFLib.PDFDocument.create();
      grayPages = 0;
      for (let p = 1; p <= pageCount; p++) {
        if (onStage) onStage(`Compressing page ${p}/${pageCount} (${prof.label})…`);
        const page = await pdfDoc.getPage(p);
        const vp = page.getViewport({ scale: prof.scale });
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(vp.width));
        c.height = Math.max(1, Math.round(vp.height));
        const ctx = c.getContext("2d", { alpha: false });
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, c.width, c.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        if (enhanceGrayscaleDocIfText(c)) grayPages += 1;

        const jpgBlob = await canvasToBlob(c, "image/jpeg", prof.q);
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
        note = `Sharp KB${grayPages ? " · doc" : ""}`;
      }
      if (bestBytes.byteLength <= targetBytes) break;
    }

    if (bestBytes !== origBytes && bestBytes.byteLength < file.size) {
      return {
        blob: new File([bestBytes], file.name, { type: "application/pdf", lastModified: Date.now() }),
        compressed: true,
        note,
      };
    }
    return { blob: file, compressed: false, note: "Original already optimal" };
  }

  async function compressOfficeZipSmart(file, onStage) {
    if (file.size <= 280 * 1024) return { blob: file, compressed: false, note: "Already compact" };
    if (onStage) onStage("Optimizing embedded media…");
    await loadCompressLib(UPLOAD_JSZIP_URL).catch(() => false);
    if (!window.JSZip) return { blob: file, compressed: false, note: "Formatting preserved" };

    const zip = await window.JSZip.loadAsync(await file.arrayBuffer());
    const maxEdge = file.size > 5 * 1024 * 1024 ? 1220 : 1480;
    const jpgQ = file.size > 5 * 1024 * 1024 ? 0.46 : 0.54;
    let count = 0;

    for (const entryPath of Object.keys(zip.files)) {
      const entry = zip.files[entryPath];
      if (!entry || entry.dir) continue;
      const lower = entryPath.toLowerCase();
      const isJpg = /\.(jpe?g)$/.test(lower);
      const isPng = /\.png$/.test(lower);
      if (!isJpg && !isPng) continue;
      const raw = await entry.async("uint8array");
      if (raw.byteLength < 25 * 1024) continue;
      try {
        const mime = isJpg ? "image/jpeg" : "image/png";
        const img = await loadImageFromFile(new Blob([raw], { type: mime }));
        const ow = img.naturalWidth || img.width || 1;
        const oh = img.naturalHeight || img.height || 1;
        const scale = Math.max(ow, oh) > maxEdge ? maxEdge / Math.max(ow, oh) : 1;
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(ow * scale));
        c.height = Math.max(1, Math.round(oh * scale));
        const ctx = c.getContext("2d", { alpha: false });
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, c.width, c.height);
        if (img && typeof img.close === "function") img.close();
        if (isJpg) enhanceGrayscaleDocIfText(c);
        const nextBlob = await canvasToBlob(c, mime, isJpg ? jpgQ : undefined);
        if (nextBlob && nextBlob.size < raw.byteLength) {
          zip.file(entryPath, await nextBlob.arrayBuffer(), { compression: "DEFLATE", compressionOptions: { level: 9 } });
          count += 1;
        }
      } catch {
        // Leave individual image intact
      }
    }

    const packed = await zip.generateAsync({
      type: "blob",
      compression: "DEFLATE",
      compressionOptions: { level: 9 },
      mimeType: file.type || "application/octet-stream",
    });
    if (packed && packed.size < file.size) {
      return {
        blob: new File([packed], file.name, { type: file.type || "application/octet-stream", lastModified: Date.now() }),
        compressed: true,
        note: count ? `DEFLATE-9 · ${count} img` : "DEFLATE-9",
      };
    }
    return { blob: file, compressed: false, note: "Formatting preserved" };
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
      item.errorMsg = "Exceeds 50 MB max file size limit.";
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
          ? `${result.origDims} → ${result.newDims} · ${outName.split(".").pop().toUpperCase()}${result.isGrayDoc ? " · doc" : ""}`
          : `${result.origDims}`;
        item.isImage = true;
        item.previewUrl = URL.createObjectURL(outBlob);
      } else if (ext === "pdf") {
        const result = await compressPdfSmart(file, compressionMode.value, (stage) => {
          item.statsText = stage;
          renderUploadQueue();
        });
        outBlob = result.blob;
        const savedPct = result.compressed ? Math.round((1 - outBlob.size / file.size) * 100) : 0;
        item.statsText = result.compressed
          ? `${formatBytes(file.size)} → ${formatBytes(outBlob.size)} (−${savedPct}%)`
          : `${formatBytes(file.size)}`;
        item.note = result.note;
        item.isImage = false;
      } else if (OFFICE_ZIP_EXTS.has(ext)) {
        const result = await compressOfficeZipSmart(file, (stage) => {
          item.statsText = stage;
          renderUploadQueue();
        });
        outBlob = result.blob;
        const savedPct = result.compressed ? Math.round((1 - outBlob.size / file.size) * 100) : 0;
        item.statsText = result.compressed
          ? `${formatBytes(file.size)} → ${formatBytes(outBlob.size)} (−${savedPct}%)`
          : `${formatBytes(file.size)}`;
        item.note = result.note;
        item.isImage = false;
      } else if (TEXT_EXTS.has(ext) && file.size > 4 * 1024) {
        const text = await file.text();
        const compact = text.replace(/\r\n/g, "\n").replace(/[ \t]+$/gm, "").replace(/\n{4,}/g, "\n\n\n");
        const nextBlob = new Blob([compact], { type: file.type || "text/plain" });
        if (nextBlob.size < file.size) {
          outBlob = new File([nextBlob], file.name, { type: file.type || "text/plain", lastModified: Date.now() });
          const savedPct = Math.round((1 - outBlob.size / file.size) * 100);
          item.statsText = `${formatBytes(file.size)} → ${formatBytes(outBlob.size)} (−${savedPct}%)`;
          item.note = "Whitespace trimmed";
        } else {
          item.statsText = formatBytes(file.size);
          item.note = "Text & formatting preserved";
        }
        item.isImage = false;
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
        item.errorMsg = `${formatBytes(outBlob.size)} exceeds the 50 MB max limit.`;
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
      progress: 0,
      loadedBytes: 0,
      speedText: "",
    }));

    uploadQueue.push(...newItems);
    renderUploadQueue();

    // Optimize up to 3 images in parallel for snappy queue prep
    await runWithConcurrency(newItems, MAX_PARALLEL_OPTIMIZE, (item) => optimizeQueueItem(item));
  }

  async function runWithConcurrency(items, limit, worker) {
    let idx = 0;
    const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (idx < items.length) {
        const current = items[idx++];
        await worker(current);
      }
    });
    await Promise.all(runners);
  }

  function updateItemProgressDom(item) {
    const bar = uploadQueueList.querySelector(`[data-bar-for="${item.id}"]`);
    const status = uploadQueueList.querySelector(`[data-status-for="${item.id}"]`);
    const bytesEl = uploadQueueList.querySelector(`[data-bytes-for="${item.id}"]`);
    const speedEl = uploadQueueList.querySelector(`[data-speed-for="${item.id}"]`);
    const pct = Math.min(100, Math.max(0, item.progress || 0));
    if (bar) bar.style.width = `${pct}%`;
    if (status) status.textContent = `${pct}%`;
    if (bytesEl && item.blob) {
      bytesEl.textContent = `${formatBytes(item.loadedBytes || 0)} / ${formatBytes(item.blob.size)}`;
    }
    if (speedEl) speedEl.textContent = item.speedText || "";
  }

  function updateBatchProgressDom(readyItems, doneCount, failedCount) {
    if (!uploadBatchProgress) return;
    const totalBytes = readyItems.reduce((sum, it) => sum + (it.blob ? it.blob.size : 0), 0);
    const loadedBytes = readyItems.reduce(
      (sum, it) => sum + (it.status === "error" ? 0 : it.loadedBytes || 0),
      0
    );
    const pct = totalBytes > 0 ? Math.min(100, Math.round((loadedBytes / totalBytes) * 100)) : 0;
    const completed = doneCount + failedCount;
    const hasErrors = completed === readyItems.length && failedCount > 0;

    uploadBatchProgress.hidden = false;
    if (batchProgressFill) {
      batchProgressFill.style.width = `${hasErrors && doneCount === 0 ? 100 : pct}%`;
      batchProgressFill.classList.toggle("is-active", completed < readyItems.length);
      batchProgressFill.classList.toggle("is-done", completed === readyItems.length && failedCount === 0);
      batchProgressFill.classList.toggle("is-error", hasErrors);
    }
    if (batchProgressLabel) {
      batchProgressLabel.textContent =
        completed === readyItems.length
          ? failedCount === 0
            ? `Uploaded ${doneCount} ${doneCount === 1 ? "file" : "files"} ✓`
            : `${doneCount} uploaded, ${failedCount} skipped`
          : `Uploading ${completed + 1} of ${readyItems.length} (${Math.min(MAX_PARALLEL_UPLOADS, readyItems.length - completed)} parallel)…`;
    }
    if (batchProgressMeta) {
      batchProgressMeta.textContent = `${pct}% · ${formatBytes(loadedBytes)} / ${formatBytes(totalBytes)}`;
    }
    submitUploadBtn.textContent =
      completed === readyItems.length ? "Upload files" : `Uploading ${pct}%…`;
  }

  function putBinaryWithProgress(uploadUrl, blob, mimeType, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const startTime = Date.now();
      xhr.open("PUT", uploadUrl, true);
      xhr.setRequestHeader("Content-Type", mimeType || "application/octet-stream");
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && typeof onProgress === "function") {
          const pct = Math.min(99, Math.round((ev.loaded / ev.total) * 100));
          const elapsedSec = Math.max(0.15, (Date.now() - startTime) / 1000);
          const bytesPerSec = ev.loaded / elapsedSec;
          const speedText =
            bytesPerSec >= 1024 * 1024
              ? `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`
              : `${Math.round(bytesPerSec / 1024)} KB/s`;
          onProgress(pct, ev.loaded, speedText);
        }
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText || "{}"));
          } catch {
            resolve({});
          }
        } else {
          reject(new Error(`Google Drive upload failed (HTTP ${xhr.status}).`));
        }
      };
      xhr.onerror = () => reject(new Error("Direct upload to Google Drive was blocked or lost connection."));
      xhr.send(blob);
    });
  }

  async function uploadSingleFileWithResumable(item, tag, dept, fileDate, onProgress) {
    // Try direct 50 MB resumable upload first (skip extra round-trip if already known unsupported)
    if (!resumableUnsupported) {
      const initResp = await fetch("/api/upload-init", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        body: JSON.stringify({
          fileName: item.fileName,
          mimeType: item.mimeType,
          fileSize: item.blob.size,
          tag,
          dept,
          fileDate,
        }),
      });
      const initData = await initResp.json().catch(() => null);

      if (initResp.ok && initData && initData.ok && initData.uploadUrl) {
        const driveMeta = await putBinaryWithProgress(
          initData.uploadUrl,
          item.blob,
          initData.mimeType || item.mimeType,
          onProgress
        );
        if (!driveMeta || !driveMeta.id) {
          throw new Error("Google Drive did not return the uploaded file ID.");
        }
        if (typeof onProgress === "function") onProgress(99, item.blob.size, "Finalizing…");
        const finishResp = await fetch("/api/upload-finish", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "omit",
          body: JSON.stringify({ fileId: driveMeta.id, dept }),
        });
        const finishData = await finishResp.json().catch(() => null);
        if (!finishResp.ok || !finishData || finishData.error || !finishData.ok) {
          throw new Error(
            (finishData && finishData.error) || "Upload finished but could not save metadata."
          );
        }
        if (typeof onProgress === "function") onProgress(100, item.blob.size, "Done");
        return finishData.file || null;
      }

      if (initResp.status === 501 || (initData && initData.fallbackLegacy)) {
        resumableUnsupported = true;
      } else {
        throw new Error(
          (initData && initData.error) || `Could not start upload (HTTP ${initResp.status}).`
        );
      }
    }

    // Fallback to legacy base64 upload ONLY when <= 6 MB and resumable isn't deployed in Apps Script yet
    if (item.blob.size > MAX_LEGACY_UPLOAD_BYTES) {
      throw new Error(
        "Files over 6 MB require updating Code.gs with upload_init/upload_finish for 50 MB direct uploads."
      );
    }
    if (typeof onProgress === "function") onProgress(25, Math.round(item.blob.size * 0.25), "Preparing…");
    const dataBase64 = await blobToBase64(item.blob);
    const result = await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const startTime = Date.now();
      xhr.open("POST", uploadEndpoint, true);
      xhr.setRequestHeader("Content-Type", "application/json");
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && typeof onProgress === "function") {
          const pct = Math.min(95, Math.round((ev.loaded / ev.total) * 100));
          const elapsedSec = Math.max(0.15, (Date.now() - startTime) / 1000);
          const bytesPerSec = (item.blob.size * (ev.loaded / ev.total)) / elapsedSec;
          const speedText =
            bytesPerSec >= 1024 * 1024
              ? `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`
              : `${Math.round(bytesPerSec / 1024)} KB/s`;
          onProgress(pct, Math.round(item.blob.size * (ev.loaded / ev.total)), speedText);
        }
      };
      xhr.onload = () => {
        let json = null;
        try {
          json = JSON.parse(xhr.responseText || "null");
        } catch {
          json = null;
        }
        if (xhr.status >= 200 && xhr.status < 300 && json && !json.error && json.ok) {
          resolve(json);
        } else {
          reject(new Error((json && json.error) || `Upload failed (HTTP ${xhr.status})`));
        }
      };
      xhr.onerror = () => reject(new Error("Upload failed. Check your connection and try again."));
      xhr.send(JSON.stringify({ fileName: item.fileName, mimeType: item.mimeType, dataBase64, tag, dept, fileDate }));
    });
    if (typeof onProgress === "function") onProgress(100, item.blob.size, "Done");
    return result.file || null;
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
    if (uploadDateInput) uploadDateInput.disabled = true;
    submitUploadBtn.disabled = true;

    const tag = uploadTagInput.value.trim();
    const dept = normalizeUploadDept(selectedUploadDept);
    const fileDate = uploadDateInput ? uploadDateInput.value.trim() : "";
    let uploadedCount = 0;
    let failedCount = 0;

    readyItems.forEach((it) => {
      it.progress = 0;
      it.loadedBytes = 0;
      it.speedText = "Queued…";
    });
    updateBatchProgressDom(readyItems, uploadedCount, failedCount);

    // Parallel upload pool (3 files at a time for ~3x faster batch uploads!)
    await runWithConcurrency(readyItems, MAX_PARALLEL_UPLOADS, async (item) => {
      item.status = "uploading";
      item.speedText = "Connecting…";
      renderUploadQueue();
      updateBatchProgressDom(readyItems, uploadedCount, failedCount);

      try {
        const uploadedFile = await uploadSingleFileWithResumable(
          item,
          tag,
          dept,
          fileDate,
          (pct, loadedBytes, speedText) => {
            item.progress = pct;
            item.loadedBytes = loadedBytes;
            item.speedText = speedText;
            updateItemProgressDom(item);
            updateBatchProgressDom(readyItems, uploadedCount, failedCount);
          }
        );

        item.status = "done";
        item.progress = 100;
        item.loadedBytes = item.blob.size;
        uploadedCount += 1;
        if (state.storageBytes !== null && item.blob) {
          state.storageBytes += item.blob.size;
        }
        if (uploadedFile) {
          // Ensure format & fileId are present immediately so the Teach button shows without refresh,
          // and keep the user-facing display name clean (backend prefix/date stays strictly server-side).
          if (!uploadedFile.format && item.ext) {
            uploadedFile.format = item.ext.toUpperCase();
          }
          uploadedFile.title = String(item.fileName || uploadedFile.title).replace(/\.[^.]+$/, "");
          state.recentlyUploaded.unshift(uploadedFile);
        }
      } catch (err) {
        item.status = "error";
        item.progress = 0;
        item.loadedBytes = 0;
        item.errorMsg = err && err.message ? err.message : "Upload failed.";
        failedCount += 1;
      }

      renderUploadQueue();
      updateBatchProgressDom(readyItems, uploadedCount, failedCount);
    });

    isUploadingBatch = false;
    cancelUploadBtn.disabled = false;
    closeUploadBtn.disabled = false;
    compressionMode.disabled = false;
    uploadTagInput.disabled = false;
    if (uploadDateInput) uploadDateInput.disabled = false;

    if (uploadedCount > 0) {
      state.updatedAt = new Date().toISOString();
      persistCurrentStateToCache();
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
  if (closeUploadDeptBtn) closeUploadDeptBtn.addEventListener("click", closeAllUploadDialogs);
  if (uploadDeptModal) {
    uploadDeptModal.addEventListener("click", (event) => {
      if (event.target === uploadDeptModal) closeAllUploadDialogs();
    });
  }
  uploadDeptBtns.forEach((btn) => {
    btn.addEventListener("click", () => proceedWithUploadDept(btn.dataset.uploadDept));
  });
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
     Live Document / PDF Preview Modal Logic
     ========================================================================== */

  let lastPreviewTrigger = null;
  let currentShareOverride = null;
  let previewLocalBlobUrl = "";
  let previewPdfDoc = null;
  let previewPdfRenderTask = null;
  let previewPdfLoadPromise = null;
  let previewPdfWorkerBlobUrl = "";
  let previewSessionSeq = 0;

  const PREVIEW_PDFJS_URL = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js";
  const PREVIEW_PDFJS_SRI = "sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e";
  const PREVIEW_PDF_WORKER_URL = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";

  function revokePreviewLocalState() {
    if (previewPdfRenderTask) {
      try {
        previewPdfRenderTask.cancel();
      } catch {
        // Ignore
      }
      previewPdfRenderTask = null;
    }
    if (previewPdfDoc) {
      try {
        previewPdfDoc.destroy();
      } catch {
        // Ignore
      }
      previewPdfDoc = null;
    }
    if (previewLocalBlobUrl) {
      URL.revokeObjectURL(previewLocalBlobUrl);
      previewLocalBlobUrl = "";
    }
  }

  function getPreviewFileId(triggerEl) {
    const direct = (triggerEl.dataset.fileId || "").trim();
    if (/^[A-Za-z0-9_-]{10,80}$/.test(direct)) return direct;
    const candidates = [triggerEl.dataset.viewUrl, triggerEl.dataset.previewUrl, triggerEl.dataset.downloadUrl];
    for (const raw of candidates) {
      const id = extractDriveFileId(null, raw || "");
      if (id) return id;
    }
    return "";
  }

  function ensurePdfJsForPreview() {
    if (window.pdfjsLib) return Promise.resolve(true);
    if (previewPdfLoadPromise) return previewPdfLoadPromise;
    previewPdfLoadPromise = new Promise((resolve) => {
      const script = document.createElement("script");
      script.src = PREVIEW_PDFJS_URL;
      script.integrity = PREVIEW_PDFJS_SRI;
      script.crossOrigin = "anonymous";
      script.onload = async () => {
        try {
          if (window.pdfjsLib) {
            if (!previewPdfWorkerBlobUrl) {
              const resp = await fetch(PREVIEW_PDF_WORKER_URL, { mode: "cors" });
              if (resp && resp.ok) {
                const code = await resp.text();
                if (code && code.length > 1000) {
                  previewPdfWorkerBlobUrl = URL.createObjectURL(
                    new Blob([code], { type: "application/javascript" })
                  );
                }
              }
            }
            window.pdfjsLib.GlobalWorkerOptions.workerSrc =
              previewPdfWorkerBlobUrl || PREVIEW_PDF_WORKER_URL;
          }
        } catch {
          if (window.pdfjsLib) {
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = PREVIEW_PDF_WORKER_URL;
          }
        }
        resolve(Boolean(window.pdfjsLib));
      };
      script.onerror = () => {
        previewPdfLoadPromise = null;
        resolve(false);
      };
      document.head.appendChild(script);
    });
    return previewPdfLoadPromise;
  }

  function renderPreviewOfflineCard(title, message) {
    if (!previewLocalView) return;
    previewLocalView.innerHTML = "";
    const card = document.createElement("div");
    card.className = "preview-offline-card";
    card.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="1" y1="1" x2="23" y2="23"></line><path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55"></path><path d="M5 12.55a10.94 10.94 0 0 1 5.17-2.39"></path><path d="M10.71 5.05A16 16 0 0 1 22.58 9"></path><path d="M1.42 9a15.91 15.91 0 0 1 4.7-2.88"></path><path d="M8.53 16.11a6 6 0 0 1 6.95 0"></path><line x1="12" y1="20" x2="12.01" y2="20"></line></svg>`;
    const h = document.createElement("p");
    h.className = "preview-offline-title";
    h.textContent = title;
    const p = document.createElement("p");
    p.className = "preview-offline-text";
    p.textContent = message;
    card.appendChild(h);
    card.appendChild(p);
    previewLocalView.appendChild(card);
    previewLocalView.hidden = false;
  }

  async function renderOfflinePdfInPreview(pdfBlob, title, sessionId) {
    if (!previewLocalView) return;
    const loaded = await ensurePdfJsForPreview();
    if (sessionId !== previewSessionSeq || previewModal.hidden) return;

    if (!loaded || !window.pdfjsLib) {
      previewLocalView.innerHTML = "";
      const frame = document.createElement("iframe");
      frame.className = "preview-offline-frame";
      frame.src = previewLocalBlobUrl;
      frame.title = title;
      previewLocalView.appendChild(frame);
      previewLocalView.hidden = false;
      previewLoading.hidden = true;
      return;
    }

    try {
      const ab = await pdfBlob.arrayBuffer();
      const doc = await window.pdfjsLib.getDocument({ data: ab }).promise;
      if (sessionId !== previewSessionSeq || previewModal.hidden) {
        doc.destroy();
        return;
      }
      previewPdfDoc = doc;
      let pageNum = 1;
      const totalPages = doc.numPages;

      previewLocalView.innerHTML = "";
      const toolbar = document.createElement("div");
      toolbar.className = "preview-local-toolbar";

      const nav = document.createElement("div");
      nav.className = "preview-local-nav";
      const prevBtn = document.createElement("button");
      prevBtn.type = "button";
      prevBtn.className = "preview-local-btn";
      prevBtn.textContent = "Prev";
      const pageLabel = document.createElement("span");
      pageLabel.className = "preview-local-page";
      const nextBtn = document.createElement("button");
      nextBtn.type = "button";
      nextBtn.className = "preview-local-btn";
      nextBtn.textContent = "Next";
      nav.appendChild(prevBtn);
      nav.appendChild(pageLabel);
      nav.appendChild(nextBtn);

      const badge = document.createElement("span");
      badge.className = "preview-offline-badge";
      badge.textContent = "Offline Copy";

      toolbar.appendChild(nav);
      toolbar.appendChild(badge);

      const stage = document.createElement("div");
      stage.className = "preview-local-stage";
      const canvas = document.createElement("canvas");
      canvas.className = "preview-offline-canvas";
      stage.appendChild(canvas);

      previewLocalView.appendChild(toolbar);
      previewLocalView.appendChild(stage);
      previewLocalView.hidden = false;
      previewLoading.hidden = true;

      const drawPage = async (num) => {
        if (!previewPdfDoc || sessionId !== previewSessionSeq) return;
        if (previewPdfRenderTask) {
          try {
            previewPdfRenderTask.cancel();
          } catch {
            // Ignore
          }
        }
        pageNum = Math.min(totalPages, Math.max(1, num));
        pageLabel.textContent = `Page ${pageNum} / ${totalPages}`;
        prevBtn.disabled = pageNum <= 1;
        nextBtn.disabled = pageNum >= totalPages;

        const page = await previewPdfDoc.getPage(pageNum);
        if (sessionId !== previewSessionSeq) return;
        const baseVp = page.getViewport({ scale: 1 });
        const stageW = Math.max(260, stage.clientWidth - 32);
        const cssScale = Math.min(2.0, Math.max(0.45, stageW / baseVp.width));
        let dpr = Math.min(window.devicePixelRatio || 1, 2);
        const rawVp = page.getViewport({ scale: cssScale * dpr });
        if (rawVp.width * rawVp.height > 8_000_000) {
          dpr = Math.max(1, Math.sqrt(8_000_000 / ((rawVp.width / dpr) * (rawVp.height / dpr))));
        }
        const vp = page.getViewport({ scale: cssScale * dpr });
        canvas.width = Math.floor(vp.width);
        canvas.height = Math.floor(vp.height);
        canvas.style.width = `${Math.floor(vp.width / dpr)}px`;
        canvas.style.height = `${Math.floor(vp.height / dpr)}px`;
        const ctx = canvas.getContext("2d", { alpha: false });
        const task = page.render({ canvasContext: ctx, viewport: vp });
        previewPdfRenderTask = task;
        await task.promise;
        previewPdfRenderTask = null;
        stage.scrollTop = 0;
      };

      prevBtn.addEventListener("click", () => drawPage(pageNum - 1).catch(() => {}));
      nextBtn.addEventListener("click", () => drawPage(pageNum + 1).catch(() => {}));
      await drawPage(1);
    } catch {
      if (sessionId !== previewSessionSeq) return;
      renderPreviewOfflineCard(
        "Could not render cached PDF",
        "Try tapping Save Offline Copy above to open it with your device's PDF viewer, or reconnect to refresh the copy."
      );
      previewLoading.hidden = true;
    }
  }

  async function openOfflinePreview(fileId, title, fmt, baseMeta, sessionId) {
    previewIframe.hidden = true;
    previewIframe.src = "about:blank";
    previewLoading.hidden = false;
    if (previewLocalView) {
      previewLocalView.hidden = true;
      previewLocalView.innerHTML = "";
    }

    const cacheKey = fileId ? `/api/pdf?id=${encodeURIComponent(fileId)}` : "";
    if (!cacheKey || !window.UITOfflineCache || !window.UITOfflineCache.isOfflineEnabled()) {
      previewLoading.hidden = true;
      renderPreviewOfflineCard(
        "You're offline",
        "Offline Mode is turned off or this file isn't available offline. Please turn on your internet connection to open it."
      );
      return;
    }

    const cachedResp = await window.UITOfflineCache.getCachedFile(cacheKey);
    if (sessionId !== previewSessionSeq || previewModal.hidden) return;

    if (!cachedResp) {
      previewLoading.hidden = true;
      renderPreviewOfflineCard(
        "Not saved for offline yet",
        "Please turn on your internet connection to open this file once — it will then be saved automatically for offline preview."
      );
      return;
    }

    const blob = await cachedResp.blob();
    if (sessionId !== previewSessionSeq || previewModal.hidden) return;
    if (!blob || blob.size <= 0) {
      previewLoading.hidden = true;
      renderPreviewOfflineCard(
        "Cached copy is empty",
        "Please turn on your internet connection to reload this file."
      );
      return;
    }

    const ct = (cachedResp.headers.get("Content-Type") || blob.type || "").toLowerCase();
    previewLocalBlobUrl = URL.createObjectURL(blob);
    previewModalMeta.textContent = baseMeta ? `${baseMeta} · Offline Copy` : "Offline Copy";

    if (previewDownloadBtn) {
      previewDownloadBtn.href = previewLocalBlobUrl;
      previewDownloadBtn.setAttribute("download", title);
      previewDownloadBtn.setAttribute("aria-label", "Save offline copy");
      previewDownloadBtn.setAttribute("title", "Save offline copy");
      previewDownloadBtn.removeAttribute("target");
      const label = previewDownloadBtn.querySelector(".action-label");
      if (label) label.textContent = "Save Copy";
      previewDownloadBtn.hidden = false;
    }

    if (ct.startsWith("image/") || TEACHABLE_IMAGE_FORMATS.has(fmt)) {
      previewLocalView.innerHTML = "";
      const toolbar = document.createElement("div");
      toolbar.className = "preview-local-toolbar";
      const label = document.createElement("span");
      label.className = "preview-local-page";
      label.textContent = "Image Preview";
      const badge = document.createElement("span");
      badge.className = "preview-offline-badge";
      badge.textContent = "Offline Copy";
      toolbar.appendChild(label);
      toolbar.appendChild(badge);

      const stage = document.createElement("div");
      stage.className = "preview-local-stage";
      const img = document.createElement("img");
      img.className = "preview-offline-img";
      img.src = previewLocalBlobUrl;
      img.alt = title;
      stage.appendChild(img);

      previewLocalView.appendChild(toolbar);
      previewLocalView.appendChild(stage);
      previewLocalView.hidden = false;
      previewLoading.hidden = true;
      return;
    }

    await renderOfflinePdfInPreview(blob, title, sessionId);
  }

  async function backgroundCacheForOffline(fileId, title, fmt) {
    if (!navigator.onLine || isFileProtocol) return;
    if (!fileId || !window.UITOfflineCache || !window.UITOfflineCache.isOfflineEnabled()) return;
    if (fmt !== "PDF" && !TEACHABLE_IMAGE_FORMATS.has(fmt)) return;

    const cacheKey = `/api/pdf?id=${encodeURIComponent(fileId)}`;
    try {
      const existing = await window.UITOfflineCache.getCachedFile(cacheKey);
      if (existing) return;
      const resp = await fetch(cacheKey, { method: "GET", credentials: "omit" });
      if (!resp.ok) return;
      const ct = (resp.headers.get("Content-Type") || "").toLowerCase();
      if (ct.includes("text/html")) return;
      const blob = await resp.blob();
      if (blob && blob.size > 0) {
        const stored = await window.UITOfflineCache.putCachedFile(cacheKey, blob, {
          fileId,
          title,
          mimeType: ct || (fmt === "PDF" ? "application/pdf" : "image/jpeg"),
        });
        if (stored) refreshCacheStatsUi();
      }
    } catch {
      // Silent background cache failure should never interrupt preview
    }
  }

  function openPreviewModal(triggerEl) {
    const previewUrl = sanitizeExternalUrl(triggerEl.dataset.previewUrl);
    const downloadUrl = sanitizeExternalUrl(triggerEl.dataset.downloadUrl);
    if (!previewUrl) return;

    previewSessionSeq += 1;
    const sessionId = previewSessionSeq;
    revokePreviewLocalState();

    lastPreviewTrigger = triggerEl;
    const fmt = (triggerEl.dataset.format || "PDF").toUpperCase();
    const title = triggerEl.dataset.title || "Document Preview";
    const meta = triggerEl.dataset.meta || "";
    const fileId = getPreviewFileId(triggerEl);

    previewFormatBadge.textContent = fmt.slice(0, 4);
    previewFormatBadge.className = `file-type-badge ${getFileBadgeClass(fmt)}`;
    previewModalTitle.textContent = title;
    previewModalMeta.textContent = meta;

    if (previewTeachBtn) {
      const teachUrl = triggerEl.dataset.teachUrl || "";
      if (teachUrl && teachUrl.startsWith("tutor.html?")) {
        previewTeachBtn.href = teachUrl;
        previewTeachBtn.hidden = false;
      } else {
        previewTeachBtn.hidden = true;
      }
    }

    if (previewShareBtn) {
      previewShareBtn.onclick = () => {
        const noteTitle = title;
        const teachUrl = triggerEl.dataset.teachUrl || "";
        const targetPath =
          teachUrl && teachUrl.startsWith("tutor.html?")
            ? `${window.location.origin}/${teachUrl}`
            : `${window.location.origin}/?title=${encodeURIComponent(noteTitle)}`;
        const noteMsg = `Check out "${noteTitle}" (${fmt}) on UIT BU Notes — preview it fast or study it with AI Tutor!`;
        openShareModal({ title: noteTitle, message: noteMsg, url: targetPath });
      };
    }

    const viewUrl = sanitizeExternalUrl(triggerEl.dataset.viewUrl);
    const driveUrl = viewUrl || downloadUrl;
    if (driveUrl) {
      previewDownloadBtn.href = driveUrl;
      previewDownloadBtn.setAttribute("target", "_blank");
      previewDownloadBtn.setAttribute("aria-label", "Open in Google Drive");
      previewDownloadBtn.setAttribute("title", "Open in Drive");
      previewDownloadBtn.removeAttribute("download");
      const label = previewDownloadBtn.querySelector(".action-label");
      if (label) label.textContent = "Open in Drive";
      previewDownloadBtn.hidden = false;
    } else {
      previewDownloadBtn.hidden = true;
    }

    previewModal.hidden = false;
    closePreviewBtn.focus();

    // When offline, serve directly from the 512 MB / 14d LRU cache!
    if (!navigator.onLine) {
      openOfflinePreview(fileId, title, fmt, meta, sessionId);
      return;
    }

    if (previewLocalView) {
      previewLocalView.hidden = true;
      previewLocalView.innerHTML = "";
    }
    previewIframe.hidden = false;
    previewLoading.hidden = false;
    previewIframe.src = previewUrl;

    // Silently cache this PDF/image in the background for future offline Live Previews!
    backgroundCacheForOffline(fileId, title, fmt);
  }

  function closePreviewModal() {
    previewSessionSeq += 1;
    revokePreviewLocalState();
    previewModal.hidden = true;
    previewIframe.src = "about:blank";
    previewIframe.hidden = false;
    if (previewLocalView) {
      previewLocalView.hidden = true;
      previewLocalView.innerHTML = "";
    }
    previewLoading.hidden = false;
    if (previewDownloadBtn) {
      previewDownloadBtn.removeAttribute("download");
      previewDownloadBtn.setAttribute("target", "_blank");
      previewDownloadBtn.setAttribute("aria-label", "Open in Google Drive");
      previewDownloadBtn.setAttribute("title", "Open in Drive");
      const label = previewDownloadBtn.querySelector(".action-label");
      if (label) label.textContent = "Open in Drive";
    }
    if (lastPreviewTrigger && typeof lastPreviewTrigger.focus === "function") {
      lastPreviewTrigger.focus();
    }
    lastPreviewTrigger = null;
  }

  previewIframe.addEventListener("load", () => {
    if (!previewModal.hidden && previewIframe.src !== "about:blank") {
      previewLoading.hidden = true;
    }
  });

  closePreviewBtn.addEventListener("click", closePreviewModal);
  previewModal.addEventListener("click", (event) => {
    if (event.target === previewModal) {
      closePreviewModal();
    }
  });

  document.addEventListener("click", (event) => {
    const trigger = event.target.closest("[data-preview-url]");
    if (!trigger) return;
    event.preventDefault();
    openPreviewModal(trigger);
  });

  /* ==========================================================================
     PWA Service Worker & Install Web App Popup
     ========================================================================== */

  let deferredInstallPrompt = null;
  const INSTALL_DISMISS_KEY = "uit_bu_install_dismissed_at";
  const INSTALL_DONE_KEY = "uit_bu_app_installed";
  const DISMISS_DAYS_MS = 14 * 24 * 60 * 60 * 1000; // Wait 14 days before asking again

  function isAlreadyInstalled() {
    if (
      (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
      window.navigator.standalone === true
    ) {
      return true;
    }
    try {
      return localStorage.getItem(INSTALL_DONE_KEY) === "1";
    } catch {
      return false;
    }
  }

  function markAppInstalled() {
    try {
      localStorage.setItem(INSTALL_DONE_KEY, "1");
    } catch {
      // Ignore storage errors
    }
    if (installBanner) installBanner.hidden = true;
    if (settingsInstallRow) settingsInstallRow.hidden = true;
  }

  function dismissInstallPrompt() {
    if (installBanner) installBanner.hidden = true;
    try {
      localStorage.setItem(INSTALL_DISMISS_KEY, String(Date.now()));
    } catch {
      // Ignore storage errors
    }
  }

  function wasInstallRecentlyDismissed() {
    try {
      const ts = Number(localStorage.getItem(INSTALL_DISMISS_KEY) || "0");
      return ts > 0 && Date.now() - ts < DISMISS_DAYS_MS;
    } catch {
      return false;
    }
  }

  function getManualInstallHint() {
    const ua = window.navigator.userAgent || "";
    const isIos = /iphone|ipad|ipod/i.test(ua);
    const isAndroid = /android/i.test(ua);
    if (isIos) {
      return "Tap Share, then \"Add to Home Screen\" to install.";
    }
    if (isAndroid) {
      return "Tap Menu (⋮) → \"Install app\" or \"Add to Home screen\".";
    }
    return "Click the install icon in your browser's address bar (or Menu → Install app).";
  }

  function showInstallBanner() {
    if (isAlreadyInstalled() || wasInstallRecentlyDismissed()) return;
    if (deferredInstallPrompt) {
      installDesc.textContent = "Get quick 1-tap access to notes, PYQs & AI Tutor right from your home screen.";
      installAppBtn.hidden = false;
    } else {
      installDesc.textContent = getManualInstallHint();
      installAppBtn.hidden = false;
    }
    installBanner.hidden = false;
  }

  function initPwaInstall() {
    if (!isFileProtocol && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    if (isAlreadyInstalled()) {
      if (settingsInstallRow) settingsInstallRow.hidden = true;
      return;
    }

    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      deferredInstallPrompt = event;
      installDesc.textContent = "Get quick 1-tap access to notes, PYQs & AI Tutor right from your home screen.";
      installAppBtn.hidden = false;
    });

    window.addEventListener("appinstalled", () => {
      deferredInstallPrompt = null;
      markAppInstalled();
      showToast("App installed! Open it anytime from your home screen.");
    });

    // Polite 4.5s delay so users can browse first without being interrupted immediately
    if (!wasInstallRecentlyDismissed()) {
      setTimeout(() => {
        showInstallBanner();
      }, 4500);
    }
  }

  async function triggerMainInstall() {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      try {
        const choice = await deferredInstallPrompt.userChoice;
        if (choice && choice.outcome === "accepted") {
          markAppInstalled();
        } else {
          dismissInstallPrompt();
        }
      } catch {
        dismissInstallPrompt();
      }
      deferredInstallPrompt = null;
      return;
    }

    dismissInstallPrompt();
    showToast(getManualInstallHint());
  }

  if (installAppBtn) {
    installAppBtn.addEventListener("click", triggerMainInstall);
  }
  if (settingsInstallBtn) {
    settingsInstallBtn.addEventListener("click", () => {
      if (typeof closeSettingsMenu === "function") closeSettingsMenu();
      triggerMainInstall();
    });
  }

  if (dismissInstallBtn) dismissInstallBtn.addEventListener("click", dismissInstallPrompt);
  if (laterInstallBtn) laterInstallBtn.addEventListener("click", dismissInstallPrompt);
  if (installBanner) {
    installBanner.addEventListener("click", (event) => {
      if (event.target === installBanner) dismissInstallPrompt();
    });
  }
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && installBanner && !installBanner.hidden) {
      dismissInstallPrompt();
    }
  });

  /* ==========================================================================
     Share Modal Logic
     ========================================================================== */

  function getShareUrl() {
    if (window.location.protocol === "http:" || window.location.protocol === "https:") {
      return `${window.location.origin}${window.location.pathname}`;
    }
    return window.location.href;
  }

  function openShareModal(customPayload = null) {
    currentShareOverride = customPayload && customPayload.url ? customPayload : null;
    const shareUrl = currentShareOverride ? currentShareOverride.url : getShareUrl();
    const shareMessage = currentShareOverride ? currentShareOverride.message : SHARE_MESSAGE;
    const fullText = `${shareMessage}\n${shareUrl}`;

    sharePreview.textContent = shareMessage;
    shareWhatsapp.href = `https://wa.me/?text=${encodeURIComponent(fullText)}`;
    shareTelegram.href = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareMessage)}`;
    shareX.href = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareMessage)}&url=${encodeURIComponent(shareUrl)}`;
    shareLinkedin.href = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`;
    nativeShareBtn.hidden = typeof navigator.share !== "function";

    shareModal.hidden = false;
    closeShareBtn.focus();
  }

  function closeShareModal() {
    const returnToPreview = currentShareOverride && !previewModal.hidden && previewShareBtn;
    shareModal.hidden = true;
    currentShareOverride = null;
    if (returnToPreview) {
      previewShareBtn.focus();
    } else {
      shareBtn.focus();
    }
  }

  async function copyShareText() {
    const shareUrl = currentShareOverride ? currentShareOverride.url : getShareUrl();
    const shareMessage = currentShareOverride ? currentShareOverride.message : SHARE_MESSAGE;
    const fullText = `${shareMessage}\n${shareUrl}`;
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
        title: "University Institute of Technology · Burdwan University — CSE Notes & PYQs",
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
      state.syllabus = [];
      renderSyllabusDropdown();
      renderQuickNav(state.semesters);
      render();
      return;
    }

    setupBanner.hidden = true;
    loadDirectory();
  }

  /* ---------- Google-Style Live Search Dropdown (Direct Preview on Click) ---------- */
  let searchDropdownActiveIdx = -1;

  // Cross-branch search cache (for searching ALL branches seamlessly when no branch card is expanded)
  const allDeptSearchCache = new Map();
  let allDeptLoadingPromise = null;
  let allDeptLoadedAt = 0;

  function cacheDeptPayloadForSearch(deptName, payload) {
    const key = String(deptName || "").trim().toUpperCase();
    if (!key || !payload || typeof payload !== "object") return;
    allDeptSearchCache.set(key, payload);
  }

  function seedSearchCacheFromLocalStorage() {
    (state.departments || []).forEach((d) => {
      const key = String(d || "").trim().toUpperCase();
      if (!key || allDeptSearchCache.has(key)) return;
      try {
        const raw = localStorage.getItem(getDirCacheKey(key));
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (parsed && parsed.payload) allDeptSearchCache.set(key, parsed.payload);
      } catch {
        // Ignore
      }
    });
  }

  function ensureAllBranchesLoaded() {
    if (!state.isLiveMode || !Array.isArray(state.departments) || state.departments.length === 0) return;
    seedSearchCacheFromLocalStorage();
    const activeKey = String(department || "CSE").trim().toUpperCase();
    allDeptSearchCache.set(activeKey, {
      semesters: state.semesters,
      recentlyUploaded: state.recentlyUploaded,
      syllabus: state.syllabus,
    });

    const missing = state.departments
      .map((d) => String(d || "").trim().toUpperCase())
      .filter((d) => d && !allDeptSearchCache.has(d));
    const stale = Date.now() - allDeptLoadedAt > 60 * 1000;
    if (allDeptLoadingPromise || (missing.length === 0 && !stale)) return;

    const toFetch = missing.length > 0 ? missing : state.departments.map((d) => String(d || "").trim().toUpperCase()).filter((d) => d && d !== activeKey);
    if (toFetch.length === 0) return;

    allDeptLoadingPromise = Promise.allSettled(
      toFetch.map(async (d) => {
        const url = new URL(apiEndpoint, window.location.origin);
        url.searchParams.set("dept", d);
        const resp = await fetch(url.toString(), { method: "GET", headers: { Accept: "application/json" }, credentials: "omit" });
        if (!resp.ok) return;
        const data = await resp.json().catch(() => null);
        if (data && !data.error) {
          cacheDeptPayloadForSearch(d, data);
          try {
            localStorage.setItem(getDirCacheKey(d), JSON.stringify({ payload: data, sig: computeDirectorySignature(data), cachedAt: Date.now() }));
          } catch {
            // Ignore quota
          }
        }
      })
    ).finally(() => {
      allDeptLoadedAt = Date.now();
      allDeptLoadingPromise = null;
      if (state.query.trim() && !state.expandedDept) {
        renderSearchDropdown();
        render();
      }
    });
  }

  function renderRoutePillsHtml(routeParts, branchTag, semTag) {
    const parts = Array.isArray(routeParts) && routeParts.length > 0
      ? routeParts.filter(Boolean)
      : [branchTag, semTag].filter(Boolean);
    if (parts.length === 0) return "";
    return parts
      .map((part, idx) => {
        if (idx === 0) {
          return `<span class="meta-pill search-branch-pill">${escapeHtml(part)}</span>`;
        }
        if (idx === 1) {
          return `<span class="meta-pill search-sem-pill">${escapeHtml(part)}</span>`;
        }
        return `<span class="search-route-sep" aria-hidden="true">›</span><span class="meta-pill search-route-pill">${escapeHtml(part)}</span>`;
      })
      .join("");
  }

  function buildSearchIndex() {
    const items = [];
    const seen = new Set();

    const addItem = (item, contextLabel, branchTag = "", semTag = "", routeParts = null) => {
      if (!item || typeof item !== "object") return;
      const safeUrl = sanitizeExternalUrl(item.url);
      if (!safeUrl) return;
      const fileId = extractDriveFileId(item, safeUrl);
      const dedupeKey = fileId || safeUrl;
      if (seen.has(dedupeKey)) return;
      seen.add(dedupeKey);

      const fmt = String(item.format || "FILE").toUpperCase();
      const previewUrl = buildPreviewUrl(safeUrl);
      const downloadUrl = buildDownloadUrl(safeUrl);
      const isTeachable = fmt === "PDF" || TEACHABLE_IMAGE_FORMATS.has(fmt);
      const teachUrl =
        isTeachable && fileId
          ? `tutor.html?id=${encodeURIComponent(fileId)}&title=${encodeURIComponent(item.title || "Lecture Notes")}&format=${encodeURIComponent(fmt)}`
          : "";
      const route = Array.isArray(routeParts) && routeParts.length > 0
        ? routeParts.filter(Boolean)
        : [branchTag, semTag].filter(Boolean);
      const meta = [item.size, fmt].filter(Boolean).join(" · ");

      items.push({
        fileId,
        title: String(item.title || "Untitled").trim(),
        context: `${contextLabel} ${route.join(" ")}`.trim(),
        branch: branchTag,
        semester: semTag,
        routeParts: route,
        format: fmt,
        size: String(item.size || "").trim(),
        tag: String(item.tag || "").trim(),
        safeUrl,
        previewUrl,
        downloadUrl,
        teachUrl,
        meta,
        raw: item,
      });
    };

    const walkTreeIndex = (node, branchTag, semTag, pathParts) => {
      if (!node) return;
      const cleanParts = pathParts.filter(Boolean);
      const label = cleanParts.join(" / ");
      const fullRoute = [branchTag, semTag, ...cleanParts];
      (node.files || []).forEach((it) => addItem(it, label || semTag, branchTag, semTag, fullRoute));
      (node.folders || []).forEach((child) => {
        walkTreeIndex(child, branchTag, semTag, [...cleanParts, child.name]);
      });
    };

    const indexBranchPayload = (deptLabel, payload) => {
      if (!payload) return;
      const deptUpper = String(deptLabel || "CSE").trim().toUpperCase();
      const deptPrefix = `${deptUpper}_`;
      (payload.semesters || []).forEach((sem, semIdx) => {
        const shortSem = getShortSemLabel(sem.title, semIdx);
        (sem.papers || []).forEach((paper) => {
          const code = paper.code || sem.title || "";
          const prefix = code || "";
          (paper.notes || []).forEach((it) => addItem(it, `${prefix} Notes`, deptUpper, shortSem, [deptUpper, shortSem, code, "Notes"]));
          (paper.pyqs || []).forEach((it) => addItem(it, `${prefix} PYQs`, deptUpper, shortSem, [deptUpper, shortSem, code, "PYQs"]));
        });
        if (sem.tree) {
          walkTreeIndex(sem.tree, deptUpper, shortSem, []);
        }
      });
      (payload.recentlyUploaded || []).forEach((it) => {
        const titleUpper = String((it && it.title) || "").trim().toUpperCase();
        if (titleUpper.startsWith(deptPrefix) || !state.departments.length || state.departments.length <= 1) {
          addItem(it, "Recently Uploaded", deptUpper, "Recent", [deptUpper, "Recent"]);
        }
      });
    };

    // If a branch card IS expanded -> scope strictly to that branch.
    // If NO branch card is expanded -> search engine across ALL branches!
    if (state.expandedDept) {
      indexBranchPayload(state.expandedDept, {
        semesters: state.semesters,
        recentlyUploaded: state.recentlyUploaded,
        syllabus: state.syllabus,
      });
    } else {
      seedSearchCacheFromLocalStorage();
      const activeKey = String(department || "CSE").trim().toUpperCase();
      allDeptSearchCache.set(activeKey, {
        semesters: state.semesters,
        recentlyUploaded: state.recentlyUploaded,
        syllabus: state.syllabus,
      });
      const deptList = state.departments.length > 0 ? state.departments : [activeKey];
      deptList.forEach((d) => {
        const key = String(d || "").trim().toUpperCase();
        if (allDeptSearchCache.has(key)) {
          indexBranchPayload(key, allDeptSearchCache.get(key));
        }
      });
      (state.syllabus || []).forEach((it) => addItem(it, "Syllabus", "ALL", "Syllabus", ["ALL", "Syllabus"]));
    }

    return items;
  }

  function closeSearchDropdown() {
    if (!searchDropdown) return;
    searchDropdown.hidden = true;
    searchInput.setAttribute("aria-expanded", "false");
    searchDropdownActiveIdx = -1;
  }

  function rankSearchMatch(item, rawQuery, terms) {
    const titleLow = item.title.toLowerCase();
    const normTitle = normalizeForSearch(item.title);
    const compTitle = compactForSearch(item.title);
    const hay = `${item.title} ${item.context} ${item.tag} ${item.format}`.toLowerCase();
    const normHay = normalizeForSearch(hay);
    const compHay = compactForSearch(hay);
    const qLow = rawQuery.toLowerCase();
    const qNorm = normalizeForSearch(rawQuery);
    const qComp = compactForSearch(rawQuery);

    const allOk = terms.every((t) => {
      if (hay.includes(t)) return true;
      const nt = normalizeForSearch(t);
      if (nt && normHay.includes(nt)) return true;
      const ct = compactForSearch(t);
      return Boolean(ct && compHay.includes(ct));
    });
    if (!allOk) return -1;

    // Higher score = better match (exact/prefix title matches ranked first like Google)
    let score = 10;
    if (titleLow === qLow || (qComp && compTitle === qComp)) score += 100;
    else if (titleLow.startsWith(qLow) || (qNorm && normTitle.startsWith(qNorm))) score += 60;
    else if (titleLow.includes(qLow) || (qComp && compTitle.includes(qComp))) score += 35;
    terms.forEach((t) => {
      if (titleLow.includes(t) || normTitle.includes(normalizeForSearch(t))) score += 12;
    });
    return score;
  }

  function renderSearchDropdown() {
    if (!searchDropdown) return;
    const rawQuery = state.query.trim();
    if (!rawQuery || state.loading || state.error) {
      closeSearchDropdown();
      return;
    }

    const terms = rawQuery.toLowerCase().split(/\s+/).filter(Boolean);
    const index = buildSearchIndex();
    const ranked = index
      .map((item) => ({ item, score: rankSearchMatch(item, rawQuery, terms) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title))
      .slice(0, 8)
      .map((entry) => entry.item);

    searchDropdownActiveIdx = -1;
    searchDropdown.hidden = false;
    searchInput.setAttribute("aria-expanded", "true");

    if (!ranked.length) {
      searchDropdown.innerHTML = `<p class="search-dropdown-empty">No files matched "${escapeHtml(rawQuery)}"</p>`;
      return;
    }

    searchDropdown.innerHTML = ranked
      .map((it) => {
        const badgeClass = getFileBadgeClass(it.format);
        return `
          <button
            type="button"
            class="search-dropdown-item"
            role="option"
            aria-selected="false"
            data-dd-preview="true"
            data-file-id="${escapeHtml(it.fileId)}"
            data-preview-url="${escapeHtml(it.previewUrl)}"
            data-view-url="${escapeHtml(it.safeUrl)}"
            data-download-url="${escapeHtml(it.downloadUrl)}"
            data-teach-url="${escapeHtml(it.teachUrl)}"
            data-title="${escapeHtml(it.title)}"
            data-format="${escapeHtml(it.format)}"
            data-meta="${escapeHtml(it.meta)}"
          >
            <span class="file-type-badge ${badgeClass}" aria-hidden="true">${escapeHtml(it.format.slice(0, 4))}</span>
            <span class="search-dropdown-info">
              <span class="search-dropdown-title">${highlightText(it.title, rawQuery)}</span>
              <span class="search-dropdown-pills">
                ${renderRoutePillsHtml(it.routeParts, it.branch, it.semester)}
                ${it.meta ? `<span class="search-dropdown-meta">${escapeHtml(it.meta)}</span>` : ""}
              </span>
            </span>
            <span class="search-dropdown-action">${it.previewUrl ? "Preview" : "Open"}</span>
          </button>
        `;
      })
      .join("");
  }

  function setSearchDropdownActive(idx) {
    if (!searchDropdown || searchDropdown.hidden) return;
    const opts = Array.from(searchDropdown.querySelectorAll(".search-dropdown-item"));
    if (!opts.length) {
      searchDropdownActiveIdx = -1;
      return;
    }
    searchDropdownActiveIdx = ((idx % opts.length) + opts.length) % opts.length;
    opts.forEach((el, i) => {
      const active = i === searchDropdownActiveIdx;
      el.classList.toggle("is-active-opt", active);
      el.setAttribute("aria-selected", String(active));
      if (active) el.scrollIntoView({ block: "nearest" });
    });
  }

  searchInput.addEventListener("input", (event) => {
    state.query = event.target.value;
    if (!state.expandedDept && state.query.trim()) {
      ensureAllBranchesLoaded();
    }
    render();
    renderSearchDropdown();
  });

  searchInput.addEventListener("focus", () => {
    if (!state.expandedDept) {
      ensureAllBranchesLoaded();
    }
    if (state.query.trim()) renderSearchDropdown();
  });

  searchInput.addEventListener("keydown", (event) => {
    if (!searchDropdown || searchDropdown.hidden) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSearchDropdownActive(searchDropdownActiveIdx + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setSearchDropdownActive(searchDropdownActiveIdx - 1);
    } else if (event.key === "Enter") {
      const opts = searchDropdown.querySelectorAll(".search-dropdown-item");
      if (opts.length > 0) {
        event.preventDefault();
        const chosen = searchDropdownActiveIdx >= 0 ? opts[searchDropdownActiveIdx] : opts[0];
        closeSearchDropdown();
        if (chosen.dataset.previewUrl) openPreviewModal(chosen);
        else if (chosen.dataset.viewUrl) window.open(chosen.dataset.viewUrl, "_blank", "noopener,noreferrer");
      }
    } else if (event.key === "Escape") {
      closeSearchDropdown();
    }
  });

  if (searchDropdown) {
    searchDropdown.addEventListener("click", (event) => {
      const itemBtn = event.target.closest("[data-dd-preview]");
      if (!itemBtn) return;
      event.preventDefault();
      closeSearchDropdown();
      if (itemBtn.dataset.previewUrl) {
        openPreviewModal(itemBtn);
      } else if (itemBtn.dataset.viewUrl) {
        window.open(itemBtn.dataset.viewUrl, "_blank", "noopener,noreferrer");
      }
    });
  }

  document.addEventListener("click", (event) => {
    const wrap = searchInput.closest(".search-wrap");
    if (wrap && searchDropdown && !searchDropdown.hidden && !wrap.contains(event.target)) {
      closeSearchDropdown();
    }
  });

  clearSearchBtn.addEventListener("click", () => {
    state.query = "";
    searchInput.value = "";
    closeSearchDropdown();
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
      setTypeFilter(selected);
    });
  });

  if (navSearchBtn) {
    navSearchBtn.addEventListener("click", () => {
      searchInput.scrollIntoView({ behavior: "smooth", block: "center" });
      searchInput.focus();
      searchInput.select();
    });
  }

  /* ---------- Settings Dropdown (Theme, Offline 512 MB Cache, Push Alerts) ---------- */
  const NOTIFY_DISMISS_KEY = "uit_bu_notify_dismissed_at";
  const NOTIFY_SEEN_ALERT_KEY = "uit_bu_last_seen_alert_id";
  const NOTIFY_COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000;

  function urlBase64ToUint8Array(base64String) {
    const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
    const raw = atob(base64);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  function syncSettingsUi() {
    const isDark = getCurrentEffectiveTheme() === "dark";
    if (themeToggleSwitch) themeToggleSwitch.checked = isDark;
    if (themeStatusText) themeStatusText.textContent = isDark ? "Obsidian dark active" : "Clean light active";

    if (offlineModeSwitch && window.UITOfflineCache) {
      offlineModeSwitch.checked = window.UITOfflineCache.isOfflineEnabled();
    }
    refreshCacheStatsUi();

    if (notifyToggleSwitch) {
      const supported = "Notification" in window;
      const granted = supported && Notification.permission === "granted";
      notifyToggleSwitch.checked = granted;
      if (notifyStatusText) {
        notifyStatusText.textContent = !supported
          ? "Not supported on this browser"
          : Notification.permission === "denied"
            ? "Blocked in browser settings"
            : granted
              ? "Active across all branches"
              : "Get notified across all branches";
      }
    }
  }

  async function refreshCacheStatsUi() {
    if (!cacheUsageText || !window.UITOfflineCache) return;
    try {
      const stats = await window.UITOfflineCache.getCacheStats();
      const usedStr = window.UITOfflineCache.formatSize(stats.bytes);
      const maxStr = window.UITOfflineCache.formatSize(stats.maxBytes);
      cacheUsageText.textContent = `${usedStr} / ${maxStr} · ${stats.count} ${stats.count === 1 ? "file" : "files"}`;
    } catch {
      cacheUsageText.textContent = "0 B / 512 MB used";
    }
  }

  async function subscribeBrowserToWebPush() {
    if (!("Notification" in window)) {
      showToast("Notifications are not supported in this browser.");
      return false;
    }
    const perm = await Notification.requestPermission();
    syncSettingsUi();
    if (perm !== "granted") {
      showToast("Notifications blocked — you can enable them in browser settings.");
      return false;
    }

    if (!isFileProtocol && "serviceWorker" in navigator && "PushManager" in window) {
      try {
        const keyResp = await fetch("/api/push/public-key", { credentials: "omit" });
        const keyData = await keyResp.json().catch(() => null);
        if (keyResp.ok && keyData && keyData.configured && keyData.publicKey) {
          const reg = await navigator.serviceWorker.ready;
          const existing = await reg.pushManager.getSubscription();
          const sub =
            existing ||
            (await reg.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: urlBase64ToUint8Array(keyData.publicKey),
            }));
          await fetch("/api/push/subscribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "omit",
            body: JSON.stringify({
              endpoint: sub.endpoint,
              keys: sub.toJSON().keys,
              branch: "ALL",
            }),
          });
        }
      } catch {
        // Fallback: in-app & OS Notification API alerts still work smoothly
      }
    }

    showToast("New notes notifications enabled!");
    return true;
  }

  async function unsubscribeFromWebPush() {
    if ("serviceWorker" in navigator && "PushManager" in window) {
      try {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await fetch("/api/push/unsubscribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "omit",
            body: JSON.stringify({ endpoint: sub.endpoint }),
          }).catch(() => {});
          await sub.unsubscribe();
        }
      } catch {
        // Ignore
      }
    }
    showToast("Background push alerts turned off.");
  }

  function closeSettingsMenu() {
    if (!settingsMenu || !settingsBtn) return;
    settingsMenu.hidden = true;
    settingsBtn.setAttribute("aria-expanded", "false");
  }

  if (settingsBtn && settingsMenu) {
    settingsBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      const willOpen = settingsMenu.hidden;
      settingsMenu.hidden = !willOpen;
      settingsBtn.setAttribute("aria-expanded", String(willOpen));
      if (willOpen) syncSettingsUi();
    });

    document.addEventListener("click", (event) => {
      if (settingsWrap && !settingsMenu.hidden && !settingsWrap.contains(event.target)) {
        closeSettingsMenu();
      }
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !settingsMenu.hidden) {
        closeSettingsMenu();
        settingsBtn.focus();
      }
    });
  }

  if (themeToggleSwitch) {
    themeToggleSwitch.addEventListener("change", () => {
      const next = themeToggleSwitch.checked ? "dark" : "light";
      applyThemePreference(next);
      try {
        localStorage.setItem("uit_notes_theme", next);
      } catch {
        // Ignore storage errors
      }
      syncSettingsUi();
    });
  }

  if (offlineModeSwitch) {
    offlineModeSwitch.addEventListener("change", () => {
      if (!window.UITOfflineCache) return;
      const enabled = offlineModeSwitch.checked;
      window.UITOfflineCache.setOfflineEnabled(enabled);
      showToast(
        enabled
          ? "Offline Mode ON — opened notes cache up to 512 MB (14 days)."
          : "Offline Mode OFF — new notes won't be cached on device."
      );
      refreshCacheStatsUi();
    });
  }

  if (clearOfflineCacheBtn) {
    clearOfflineCacheBtn.addEventListener("click", async () => {
      if (!window.UITOfflineCache) return;
      await window.UITOfflineCache.clearOfflineCache();
      showToast("Offline cache cleared.");
      refreshCacheStatsUi();
    });
  }

  if (notifyToggleSwitch) {
    notifyToggleSwitch.addEventListener("change", async () => {
      if (notifyToggleSwitch.checked) {
        const ok = await subscribeBrowserToWebPush();
        if (!ok) notifyToggleSwitch.checked = false;
      } else {
        await unsubscribeFromWebPush();
        syncSettingsUi();
      }
    });
  }

  function dismissNotifyPrompt() {
    if (notifyPopBackdrop) notifyPopBackdrop.hidden = true;
    try {
      localStorage.setItem(NOTIFY_DISMISS_KEY, String(Date.now()));
    } catch {
      // Ignore
    }
  }

  function initNewNotesNotifications() {
    if (!("Notification" in window) || !notifyPopBackdrop) return;
    if (Notification.permission === "default") {
      let dismissedAt = 0;
      try {
        dismissedAt = Number(localStorage.getItem(NOTIFY_DISMISS_KEY) || "0");
      } catch {
        dismissedAt = 0;
      }
      if (!dismissedAt || Date.now() - dismissedAt > NOTIFY_COOLDOWN_MS) {
        // Show politely after 9s (never collides with the 4.5s install card!)
        setTimeout(() => {
          if (installBanner && !installBanner.hidden) return;
          if (Notification.permission === "default") notifyPopBackdrop.hidden = false;
        }, 9000);
      }
    }

    // Check recent multi-branch alerts from Worker KV
    if (!isFileProtocol) {
      fetch("/api/recent-alerts", { credentials: "omit" })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          const alerts = data && Array.isArray(data.alerts) ? data.alerts : [];
          if (!alerts.length) return;
          const latest = alerts[0];
          let lastSeen = "";
          try {
            lastSeen = localStorage.getItem(NOTIFY_SEEN_ALERT_KEY) || "";
          } catch {
            lastSeen = "";
          }
          if (!lastSeen) {
            try {
              localStorage.setItem(NOTIFY_SEEN_ALERT_KEY, latest.id);
            } catch {
              // Ignore
            }
            return;
          }
          if (latest.id !== lastSeen && newNotesAlertStrip && newNotesAlertText && newNotesAlertLink) {
            newNotesAlertText.textContent = latest.message;
            newNotesAlertLink.href = latest.url || "#";
            newNotesAlertStrip.hidden = false;
            try {
              localStorage.setItem(NOTIFY_SEEN_ALERT_KEY, latest.id);
            } catch {
              // Ignore
            }
            if (Notification.permission === "granted" && document.visibilityState === "visible") {
              new Notification("UIT BU Notes — New Upload", {
                body: latest.message,
                icon: "/icon-192.png",
              });
            }
          }
        })
        .catch(() => {});
    }
  }

  if (notifyContinueBtn) {
    notifyContinueBtn.addEventListener("click", async () => {
      if (notifyPopBackdrop) notifyPopBackdrop.hidden = true;
      await subscribeBrowserToWebPush();
    });
  }
  if (notifyLaterBtn) notifyLaterBtn.addEventListener("click", dismissNotifyPrompt);
  if (closeNotifyPopBtn) closeNotifyPopBtn.addEventListener("click", dismissNotifyPrompt);
  if (notifyPopBackdrop) {
    notifyPopBackdrop.addEventListener("click", (event) => {
      if (event.target === notifyPopBackdrop) dismissNotifyPrompt();
    });
  }

  if (homeLogoBtn) {
    homeLogoBtn.addEventListener("click", (event) => {
      event.preventDefault();
      state.query = "";
      state.selectedSemesterId = "";
      searchInput.value = "";
      setTypeFilter("all");
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  if (deptCardsGrid) {
    deptCardsGrid.addEventListener("click", (event) => {
      const semBtn = event.target.closest("[data-dept-sem]");
      if (semBtn) {
        const semId = semBtn.dataset.deptSem || "";
        state.selectedSemesterId = semId;
        state.expandedKey = "";
        state.expandedTreePaths.clear();
        state.query = "";
        if (searchInput) searchInput.value = "";
        closeSearchDropdown();
        render();
        const target = directoryRoot || document.querySelector(".toolbar");
        if (target) {
          target.scrollIntoView({ behavior: "smooth", block: "start" });
        }
        return;
      }

      const toggleBtn = event.target.closest("[data-dept-toggle]");
      if (toggleBtn) {
        switchDepartment(toggleBtn.dataset.deptToggle);
      }
    });
  }

  if (semesterGrid) {
    semesterGrid.addEventListener("click", (event) => {
      const tile = event.target.closest("[data-sem-id]");
      if (!tile) return;
      const semId = tile.dataset.semId;
      // Clear active search so clicking a semester always clearly reveals that semester's papers
      if (state.query) {
        state.query = "";
        searchInput.value = "";
        closeSearchDropdown();
      }
      const nextSelected = state.selectedSemesterId === semId ? "" : semId;
      state.selectedSemesterId = nextSelected;
      state.expandedKey = "";
      render();
      if (nextSelected) {
        requestAnimationFrame(() => {
          const target = document.getElementById(`sem-${encodeURIComponent(nextSelected)}`) || directoryRoot;
          if (target) {
            target.scrollIntoView({ behavior: "smooth", block: "start" });
          }
        });
      }
    });
  }

  if (showAllSemBtn) {
    showAllSemBtn.addEventListener("click", () => {
      state.selectedSemesterId = "";
      state.expandedKey = "";
      render();
    });
  }

  exploreBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const action = btn.dataset.explore;
      if (action === "notes") {
        setTypeFilter(state.type === "notes" ? "all" : "notes");
        directoryRoot.scrollIntoView({ behavior: "smooth", block: "start" });
      } else if (action === "pyqs") {
        setTypeFilter(state.type === "pyqs" ? "all" : "pyqs");
        directoryRoot.scrollIntoView({ behavior: "smooth", block: "start" });
      } else if (action === "recent") {
        if (!recentSection.hidden) {
          recentSection.scrollIntoView({ behavior: "smooth", block: "start" });
        } else {
          showToast("No unorganised uploads match your current search.");
        }
      } else if (action === "upload") {
        openUploadModal();
      }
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
      if (state.expandedKey !== key) {
        state.expandedKey = key;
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
    const treeToggle = event.target.closest("[data-tree-toggle]");
    if (treeToggle) {
      const key = treeToggle.dataset.treeToggle;
      const parentKey = treeToggle.dataset.treeParent || "";
      if (state.expandedTreePaths.has(key)) {
        state.expandedTreePaths.delete(key);
        // Collapse any expanded descendants too
        Array.from(state.expandedTreePaths).forEach((p) => {
          if (p.startsWith(`${key}::`)) state.expandedTreePaths.delete(p);
        });
      } else {
        // Single-open among siblings inside the same parent folder!
        const siblingPrefix = `${parentKey}::`;
        Array.from(state.expandedTreePaths).forEach((p) => {
          if (p.startsWith(siblingPrefix)) state.expandedTreePaths.delete(p);
        });
        state.expandedTreePaths.add(key);
      }
      render();
      return;
    }

    const toggleBtn = event.target.closest("[data-toggle-key]");
    if (toggleBtn) {
      const key = toggleBtn.dataset.toggleKey;
      if (state.query.trim()) return;
      const opening = state.expandedKey !== key;
      state.expandedKey = opening ? key : "";
      render();
      if (opening) {
        const openedCard = document.getElementById(`paper-${encodeURIComponent(key)}`);
        if (openedCard) {
          requestAnimationFrame(() => {
            openedCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
          });
        }
      }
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
      if (!shareModal.hidden) {
        closeShareModal();
        return;
      }
      if (!previewModal.hidden) {
        closePreviewModal();
        return;
      }
      if (uploadDeptModal && !uploadDeptModal.hidden) {
        closeAllUploadDialogs();
        return;
      }
      if (!uploadModal.hidden) {
        closeUploadModal();
        return;
      }
      if (document.activeElement === searchInput && state.query) {
        state.query = "";
        searchInput.value = "";
        render();
        return;
      }
    }

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (previewModal.hidden && uploadModal.hidden && shareModal.hidden) {
        searchInput.scrollIntoView({ behavior: "smooth", block: "center" });
        searchInput.focus();
        searchInput.select();
      }
      return;
    }

    const tag = document.activeElement?.tagName;
    if (
      event.key === "/" &&
      previewModal.hidden &&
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

  function initOpticEnhancements() {
    const scrollToExplore = (event) => {
      if (event) event.preventDefault();
      const target =
        (!semestersNavSection.hidden && semestersNavSection) ||
        (!recentSection.hidden && recentSection) ||
        directoryRoot;
      if (target && typeof target.scrollIntoView === "function") {
        target.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    };

    const heroExploreCta = document.getElementById("heroExploreCta");
    const scrollExploreBtn = document.getElementById("scrollExploreBtn");
    if (heroExploreCta) heroExploreCta.addEventListener("click", scrollToExplore);
    if (scrollExploreBtn) scrollExploreBtn.addEventListener("click", scrollToExplore);

    // Subtle GPU-only scroll reveal for sections (respects prefers-reduced-motion)
    if (
      "IntersectionObserver" in window &&
      !(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)
    ) {
      const revealTargets = Array.from(document.querySelectorAll(".optic-section, .toolbar"));
      const revealIfNear = () => {
        const vh = window.innerHeight || 800;
        revealTargets.forEach((el) => {
          if (el.classList.contains("is-revealed")) return;
          const rect = el.getBoundingClientRect();
          if (rect.top < vh + 80) {
            el.classList.add("is-revealed");
          }
        });
      };
      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add("is-revealed");
              observer.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.04, rootMargin: "0px 0px -20px 0px" }
      );
      revealTargets.forEach((el) => {
        el.classList.add("optic-reveal");
        observer.observe(el);
      });
      // Safety net for End-key jumps, deep links, and dynamically unhidden sections
      let rafPending = false;
      const onScrollCheck = () => {
        if (rafPending) return;
        rafPending = true;
        requestAnimationFrame(() => {
          rafPending = false;
          revealIfNear();
        });
      };
      window.addEventListener("scroll", onScrollCheck, { passive: true });
      window.addEventListener("resize", onScrollCheck, { passive: true });
      setTimeout(revealIfNear, 600);
    }
  }

  initTheme();
  syncSettingsUi();
  initPwaInstall();
  initNewNotesNotifications();
  initOpticEnhancements();
  init();
})();
