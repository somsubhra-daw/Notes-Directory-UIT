(() => {
  const config = window.APP_CONFIG || {};
  const sampleData = Array.isArray(window.DIRECTORY_DATA) ? window.DIRECTORY_DATA : [];
  const apiEndpoint = String(config.API_ENDPOINT || "/api/directory").trim();
  const department = String(config.DEPARTMENT || "CSE").trim();
  const isFileProtocol = window.location.protocol === "file:";
  const ALLOWED_HOSTS = new Set(["drive.google.com", "docs.google.com"]);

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
  const emptyState = document.getElementById("emptyState");
  const emptyTitle = document.getElementById("emptyTitle");
  const emptyText = document.getElementById("emptyText");
  const emptyResetBtn = document.getElementById("emptyResetBtn");
  const footerText = document.getElementById("footerText");
  const toastEl = document.getElementById("toast");

  const state = {
    semesters: [],
    updatedAt: "",
    query: "",
    type: "all", // "all" | "notes" | "pyqs"
    collapsed: new Set(),
    loading: false,
    error: "",
    isLiveMode: !isFileProtocol,
  };

  let toastTimer = null;

  const ICONS = {
    notes: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"></path></svg>`,
    pyqs: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line></svg>`,
    chevron: `<svg class="chevron-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>`,
    external: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7"></path><path d="M7 7h10v10"></path></svg>`,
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

  // Strictly allow only HTTPS links on trusted Google Drive / Docs domains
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
    }, 3200);
  }

  function getPaperKey(semester, paper) {
    return `${semester.id || semester.title}::${paper.code}`;
  }

  // Strip empty NOTES/PYQs, empty paper folders, and empty semesters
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
    const tagHtml = item.tag ? `<span class="meta-pill">${highlightText(item.tag, query)}</span>` : "";
    const formatHtml = item.format ? `<span>${escapeHtml(item.format)}</span>` : "";
    const sizeHtml = item.size ? `<span>· ${escapeHtml(item.size)}</span>` : "";
    const sampleHtml = item.sample ? `<span class="meta-pill sample-pill">Sample</span>` : "";

    if (safeUrl) {
      return `
        <li>
          <a class="resource-item" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer nofollow">
            <div class="resource-info">
              <span class="resource-title">${highlightText(item.title, query)}</span>
              <span class="resource-meta">${tagHtml}${formatHtml}${sizeHtml}${sampleHtml}</span>
            </div>
            <span class="resource-action">Open${ICONS.external}</span>
          </a>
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

  function render() {
    clearSearchBtn.hidden = !state.query;
    loadingState.hidden = !state.loading;
    errorState.hidden = state.loading || !state.error;
    refreshBtn.hidden = !state.isLiveMode;
    refreshBtn.classList.toggle("is-spinning", state.loading);

    if (state.loading) {
      directoryRoot.innerHTML = "";
      emptyState.hidden = true;
      resultsStatus.textContent = "Loading notes…";
      return;
    }

    if (state.error) {
      directoryRoot.innerHTML = "";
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

    const totalItems = totalVisibleNotes + totalVisiblePyqs;
    const hasResults = semesterHtmlParts.length > 0;
    emptyState.hidden = hasResults;

    if (!hasResults) {
      if (state.semesters.length === 0 && !isFiltering) {
        emptyTitle.textContent = "No notes or PYQs uploaded yet";
        emptyText.textContent =
          "Empty folders are hidden automatically. Files will appear here as soon as they are uploaded.";
        emptyResetBtn.hidden = true;
      } else {
        emptyTitle.textContent = "No matching notes or PYQs";
        emptyText.textContent = rawQuery
          ? `No notes or PYQs matched "${rawQuery}". Try another keyword or paper code.`
          : "No items match the selected filter.";
        emptyResetBtn.hidden = false;
      }
      resultsStatus.textContent = state.isLiveMode && state.updatedAt ? formatSyncedStatus() : "";
    } else if (isFiltering) {
      resultsStatus.textContent = `Showing ${totalItems} ${totalItems === 1 ? "result" : "results"} across ${totalVisiblePapers} ${totalVisiblePapers === 1 ? "paper" : "papers"}`;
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

  function init() {
    if (isFileProtocol) {
      state.isLiveMode = false;
      setupBanner.hidden = false;
      footerText.textContent = "CSE Notes & PYQs Directory · Local preview";
      state.semesters = normalizeSemesters(sampleData);
      renderQuickNav(state.semesters);
      render();
      return;
    }

    setupBanner.hidden = true;
    footerText.textContent = "CSE Notes & PYQs Directory";
    loadDirectory();
  }

  // Event: Search input
  searchInput.addEventListener("input", (event) => {
    state.query = event.target.value;
    render();
  });

  // Event: Clear search button
  clearSearchBtn.addEventListener("click", () => {
    state.query = "";
    searchInput.value = "";
    render();
    searchInput.focus();
  });

  // Event: Empty state reset
  emptyResetBtn.addEventListener("click", resetFilters);

  // Event: Refresh / Retry buttons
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

  // Event: Type filter tabs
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

  // Event: Quick-jump paper code links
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

  // Event: Collapse/expand paper cards & handle placeholder links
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
      showToast(`Sample item "${title}" — connect Cloudflare Pages to load live files.`);
    }
  });

  // Event: Keyboard shortcut "/" focuses search bar, "Escape" clears it
  document.addEventListener("keydown", (event) => {
    const tag = document.activeElement?.tagName;
    if (event.key === "/" && tag !== "INPUT" && tag !== "TEXTAREA") {
      event.preventDefault();
      searchInput.focus();
      searchInput.select();
    } else if (event.key === "Escape" && document.activeElement === searchInput && state.query) {
      state.query = "";
      searchInput.value = "";
      render();
    }
  });

  init();
})();
