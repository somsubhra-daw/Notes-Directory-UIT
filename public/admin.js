/*
 * Copyright (c) 2026 Somsubhra Daw
 * SPDX-License-Identifier: Elastic-2.0
 * Use of this source code is governed by the Elastic License 2.0
 * that can be found in the LICENSE file.
 */

(() => {
  "use strict";

  const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
  const MAX_BATCH_FILES = 10;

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
    moveCurrentId: null,
    moveBreadcrumbs: [],
    moveFolders: [],
    trashTarget: null,
  };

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
    return `${(num / (1024 * 1024)).toFixed(1)} MB`;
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
    const resp = await fetch(path, opts);
    const data = await resp.json().catch(() => null);
    if (resp.status === 401 && !path.includes("/auth/google") && !path.includes("/api/admin/me")) {
      state.user = null;
      renderAuthGate();
      showLoginError("Your session expired. Please sign in again with Google.");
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
      if (e.target === backdrop) backdrop.hidden = true;
    });
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      document.querySelectorAll(".admin-modal-backdrop").forEach((b) => {
        b.hidden = true;
      });
    }
  });

  /* ---------- Google One Tap Auth ---------- */
  function renderAuthGate() {
    el("adminLoginView").hidden = false;
    el("adminAppView").hidden = true;
    initGoogleOneTap();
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
  async function initGoogleOneTap() {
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

    if (!gsiInitialized) {
      window.google.accounts.id.initialize({
        client_id: state.config.googleClientId,
        callback: handleGoogleCredential,
        auto_select: false,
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

    try {
      window.google.accounts.id.prompt();
    } catch {
      // One Tap prompt may be suppressed by browser cooldown; button fallback stays ready.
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
    if (state.user.pictureUrl) {
      avatarImg.src = state.user.pictureUrl;
      avatarImg.hidden = false;
      avatarFallback.hidden = true;
    } else {
      avatarImg.hidden = true;
      avatarFallback.textContent = (state.user.displayName || state.user.email || "A").charAt(0).toUpperCase();
      avatarFallback.hidden = false;
    }

    el("usersTabBtn").hidden = !isSuper;
    el("auditTabBtn").hidden = !isSuper;
    switchTab("drive");

    await loadRootFolders();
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
    state.user = null;
    state.currentFolderId = null;
    state.rootFolders = [];
    renderAuthGate();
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

    if (target === "users") loadUsers();
    if (target === "audit") loadAuditLogs();
  }

  document.querySelectorAll(".admin-tab").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.adminTab));
  });

  /* ---------- Drive Manager ---------- */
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

  async function loadRootFolders() {
    setDriveStatus("Loading folders…");
    try {
      const data = await api("/api/admin/folders/root");
      state.rootFolders = data.folders || [];
      state.currentFolderId = null;
      state.currentFolderCanMutateSelf = false;
      state.breadcrumbs = [{ id: null, name: data.rootName || "Root" }];
      state.folders = state.rootFolders;
      state.files = [];
      state.filterQuery = "";
      el("driveFilterInput").value = "";
      setDriveStatus("");
      renderDriveView();
      renderRootPermissionCheckboxes();
    } catch (err) {
      setDriveStatus(err.message || "Could not load root folders.");
    }
  }

  async function openFolder(folderId) {
    if (!folderId) {
      return loadRootFolders();
    }
    setDriveStatus("Opening folder…");
    try {
      const data = await api(`/api/admin/folders?id=${encodeURIComponent(folderId)}`);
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
    } catch (err) {
      setDriveStatus(err.message || "Could not open folder.");
      showToast(err.message || "Could not open folder.", true);
    }
  }

  function renderDriveView() {
    const isSuper = state.user && state.user.role === "super_admin";
    const canWriteHere = Boolean(state.currentFolderId) || isSuper;

    // Can create folders / upload directly inside an open folder (Super Admin can also create root folders)
    el("cloneStructureBtn").hidden = !(isSuper && state.currentFolderId === null);
    el("newFolderBtn").disabled = !canWriteHere;
    el("uploadTriggerBtn").disabled = !state.currentFolderId;
    el("adminDropZone").hidden = !state.currentFolderId;
    const currentCrumb = state.breadcrumbs[state.breadcrumbs.length - 1];
    el("dropTargetName").textContent = currentCrumb ? currentCrumb.name : "this folder";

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
        const openBtn = node("button", "admin-folder-open-btn");
        openBtn.type = "button";
        openBtn.appendChild(node("span", "admin-folder-name", folder.name));
        if (folder.description) {
          openBtn.appendChild(node("span", "admin-folder-desc", folder.description));
        }
        const meta = node("div", "admin-folder-meta");
        if (folder.isSpecial) {
          meta.appendChild(node("span", "admin-tag-pill is-crimson", "Special"));
        } else if (folder.isTopLevel) {
          meta.appendChild(node("span", "admin-tag-pill", "Main Folder"));
        }
        if (meta.childNodes.length > 0) openBtn.appendChild(meta);
        openBtn.addEventListener("click", () => openFolder(folder.id));
        card.appendChild(openBtn);

        const actions = node("div", "admin-item-actions");
        const openAction = node("button", "admin-btn admin-btn-outline admin-btn-sm", "Open");
        openAction.type = "button";
        openAction.addEventListener("click", () => openFolder(folder.id));
        actions.appendChild(openAction);

        // Regular admins cannot edit/move/delete top-level assigned main folders!
        const canEditThisFolder = isSuper || state.currentFolderId !== null;
        if (canEditThisFolder) {
          const renameBtn = node("button", "admin-btn admin-btn-ghost admin-btn-sm", "Edit");
          renameBtn.type = "button";
          renameBtn.addEventListener("click", () => openRenameModal("folder", folder));
          actions.appendChild(renameBtn);

          const moveBtn = node("button", "admin-btn admin-btn-ghost admin-btn-sm", "Move");
          moveBtn.type = "button";
          moveBtn.addEventListener("click", () => openMoveModal("folder", folder));
          actions.appendChild(moveBtn);

          const delBtn = node("button", "admin-btn admin-btn-ghost admin-btn-sm", "Trash");
          delBtn.type = "button";
          delBtn.addEventListener("click", () => openTrashModal("folder", folder));
          actions.appendChild(delBtn);
        }
        card.appendChild(actions);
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
      fList.appendChild(node("div", "admin-empty", "No files in this folder yet. Use Upload Files above."));
    } else {
      visibleFiles.forEach((file) => {
        const row = node("div", "admin-file-row");
        const main = node("div", "admin-file-main");
        main.appendChild(node("span", "admin-tag-pill is-crimson", file.format || "FILE"));
        const info = node("div", "admin-file-info");
        info.appendChild(node("div", "admin-file-name", file.name));
        const metaParts = [file.size || "", formatDate(file.updatedAt)].filter(Boolean);
        info.appendChild(node("div", "admin-file-meta", metaParts.join(" · ")));
        main.appendChild(info);
        row.appendChild(main);

        const actions = node("div", "admin-item-actions");
        if (file.url) {
          const viewLink = node("a", "admin-btn admin-btn-outline admin-btn-sm", "Drive");
          viewLink.href = file.url;
          viewLink.target = "_blank";
          viewLink.rel = "noopener noreferrer";
          actions.appendChild(viewLink);
        }
        const renameBtn = node("button", "admin-btn admin-btn-ghost admin-btn-sm", "Rename");
        renameBtn.type = "button";
        renameBtn.addEventListener("click", () => openRenameModal("file", file));
        actions.appendChild(renameBtn);

        const moveBtn = node("button", "admin-btn admin-btn-ghost admin-btn-sm", "Move");
        moveBtn.type = "button";
        moveBtn.addEventListener("click", () => openMoveModal("file", file));
        actions.appendChild(moveBtn);

        const delBtn = node("button", "admin-btn admin-btn-ghost admin-btn-sm", "Trash");
        delBtn.type = "button";
        delBtn.addEventListener("click", () => openTrashModal("file", file));
        actions.appendChild(delBtn);

        row.appendChild(actions);
        fList.appendChild(row);
      });
    }
  }

  el("driveFilterInput").addEventListener("input", (e) => {
    state.filterQuery = e.target.value || "";
    renderDriveView();
  });

  el("driveRefreshBtn").addEventListener("click", () => {
    if (state.currentFolderId) openFolder(state.currentFolderId);
    else loadRootFolders();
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
      if (state.currentFolderId) await openFolder(state.currentFolderId);
      else await loadRootFolders();
    } catch (err) {
      showToast(err.message || "Operation failed.", true);
    } finally {
      btn.disabled = false;
    }
  });

  /* ---------- Trash Confirmation ---------- */
  function openTrashModal(itemType, item) {
    state.trashTarget = { itemType, ...item };
    el("trashModalMessage").textContent = `Move ${itemType} "${item.name}" to Google Drive Trash? You can restore it from Drive Trash within 30 days.`;
    openModal("trashModal");
  }

  el("trashConfirmBtn").addEventListener("click", async () => {
    if (!state.trashTarget) return;
    const btn = el("trashConfirmBtn");
    btn.disabled = true;
    try {
      const t = state.trashTarget;
      await api(`/api/admin/items/${encodeURIComponent(t.id)}?type=${encodeURIComponent(t.itemType)}`, {
        method: "DELETE",
      });
      closeModal("trashModal");
      showToast(`Moved "${t.name}" to Trash.`);
      if (state.currentFolderId) await openFolder(state.currentFolderId);
      else await loadRootFolders();
    } catch (err) {
      showToast(err.message || "Failed to trash item.", true);
    } finally {
      btn.disabled = false;
      state.trashTarget = null;
    }
  });

  /* ---------- Move Item Modal ---------- */
  async function openMoveModal(itemType, item) {
    state.moveTarget = { itemType, ...item };
    el("moveModalSub").textContent = `Choose destination folder for "${item.name}":`;
    openModal("moveModal");
    await loadMoveFolder(null);
  }

  async function loadMoveFolder(folderId) {
    const list = el("moveFolderList");
    list.replaceChildren(node("div", "admin-empty", "Loading…"));
    try {
      if (!folderId) {
        const data = await api("/api/admin/folders/root");
        state.moveCurrentId = state.user.role === "super_admin" ? data.rootId : null;
        state.moveBreadcrumbs = [{ id: null, name: data.rootName || "Root" }];
        state.moveFolders = (data.folders || []).filter(
          (f) => !(state.moveTarget && state.moveTarget.itemType === "folder" && f.id === state.moveTarget.id)
        );
      } else {
        const data = await api(`/api/admin/folders?id=${encodeURIComponent(folderId)}`);
        state.moveCurrentId = folderId;
        state.moveBreadcrumbs = [{ id: null, name: "Start" }, ...(data.breadcrumbs || [])];
        state.moveFolders = (data.folders || []).filter(
          (f) => !(state.moveTarget && state.moveTarget.itemType === "folder" && f.id === state.moveTarget.id)
        );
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
    el("moveConfirmBtn").disabled = !state.moveCurrentId;
  }

  el("moveConfirmBtn").addEventListener("click", async () => {
    if (!state.moveTarget || !state.moveCurrentId) return;
    const btn = el("moveConfirmBtn");
    btn.disabled = true;
    try {
      await api("/api/admin/items/move", {
        method: "POST",
        body: {
          itemId: state.moveTarget.id,
          itemType: state.moveTarget.itemType,
          targetFolderId: state.moveCurrentId,
        },
      });
      closeModal("moveModal");
      showToast(`Moved "${state.moveTarget.name}".`);
      if (state.currentFolderId) await openFolder(state.currentFolderId);
      else await loadRootFolders();
    } catch (err) {
      showToast(err.message || "Move failed.", true);
    } finally {
      btn.disabled = false;
    }
  });

  /* ---------- Direct 50 MB Resumable Upload Queue ---------- */
  el("uploadTriggerBtn").addEventListener("click", () => {
    if (!state.currentFolderId) return;
    el("adminFileInput").click();
  });

  el("adminFileInput").addEventListener("change", (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (files.length > 0) queueAdminUploads(files);
  });

  const dropZone = el("adminDropZone");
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
    if (files.length > 0 && state.currentFolderId) queueAdminUploads(files);
  });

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

    for (const file of batch) {
      const card = node("div", "admin-upload-item");
      const top = node("div", "admin-upload-item-top");
      top.appendChild(node("span", "admin-upload-name", file.name));
      const statusEl = node("span", "admin-file-meta", "Preparing…");
      top.appendChild(statusEl);
      const track = node("div", "admin-progress-track");
      const bar = node("div", "admin-progress-bar");
      track.appendChild(bar);
      card.appendChild(top);
      card.appendChild(track);
      queueEl.prepend(card);

      if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
        statusEl.textContent = "Skipped (max 50 MB)";
        continue;
      }

      try {
        const init = await api("/api/admin/upload-init", {
          method: "POST",
          body: {
            folderId: targetFolderId,
            fileName: file.name,
            mimeType: file.type || "application/octet-stream",
            fileSize: file.size,
          },
        });

        const driveResp = await uploadViaResumableXhr(init.uploadUrl, file, init.mimeType, (pct) => {
          bar.style.width = `${pct}%`;
          statusEl.textContent = `${pct}% (${formatBytes(file.size)})`;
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
        statusEl.textContent = "Uploaded";
        uploadedAny = true;
      } catch (err) {
        statusEl.textContent = `Error: ${err.message || "Failed"}`;
      }
    }

    if (uploadedAny && state.currentFolderId === targetFolderId) {
      showToast("Upload complete. Public directory cache refreshed.");
      await openFolder(targetFolderId);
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

  /* ---------- Super Admin: Users & Folder Permissions ---------- */
  function renderRootPermissionCheckboxes() {
    const wrap = el("newUserPermsList");
    if (!wrap) return;
    wrap.replaceChildren();
    state.rootFolders.forEach((f) => {
      const label = node("label", "admin-perm-chip");
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.value = f.id;
      cb.dataset.folderName = f.name;
      label.appendChild(cb);
      label.appendChild(node("span", "", f.name));
      wrap.appendChild(label);
    });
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

      if (u.pictureUrl) {
        const img = node("img", "admin-user-card-avatar");
        img.src = u.pictureUrl;
        img.alt = "";
        left.appendChild(img);
      } else {
        left.appendChild(
          node(
            "span",
            "admin-user-card-avatar admin-avatar-fallback",
            (u.displayName || u.email || "A").charAt(0).toUpperCase()
          )
        );
      }

      const info = node("div", "");
      info.appendChild(node("div", "admin-user-card-email", u.email));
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
    el("permsModalSub").textContent = `Select main folders that ${u.email} can manage subfolders & files inside:`;
    const granted = new Set((u.permissions || []).map((p) => p.folderId));
    const wrap = el("permsModalChecks");
    wrap.replaceChildren();

    state.rootFolders.forEach((f) => {
      const label = node("label", "admin-perm-chip");
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.value = f.id;
      cb.dataset.folderName = f.name;
      cb.checked = granted.has(f.id);
      label.appendChild(cb);
      label.appendChild(node("span", "", f.name));
      wrap.appendChild(label);
    });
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
        main.appendChild(document.createTextNode(`  ${log.actorEmail} → ${log.targetName || log.targetId || log.targetType}`));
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

  /* ---------- Boot ---------- */
  async function boot() {
    try {
      state.config = await api("/api/admin/config");
    } catch {
      state.config = { configured: false, googleClientId: "", d1Bound: false, adminScriptConfigured: false };
    }

    try {
      const me = await api("/api/admin/me");
      if (me && me.user) {
        state.user = me.user;
        await enterDashboard();
        return;
      }
    } catch {
      // Not signed in yet — fall through to One Tap gate
    }
    renderAuthGate();
  }

  boot();
})();
