/**
 * Cloudflare Worker: Serves static frontend assets (from ./public),
 * proxies GET /api/directory?dept=CSE, and handles secure POST /api/upload
 * into Google Drive's "RECENTLY UPLOADED (UNORGANISED)" folder.
 *
 * Configure these encrypted Secrets in Cloudflare:
 *   Worker -> Settings -> Variables and Secrets -> Add (Type: Secret):
 *     - APPS_SCRIPT_URL    : Your https://script.google.com/macros/s/.../exec URL
 *     - APPS_SCRIPT_SECRET : Same random secret stored in Apps Script Properties (API_SECRET)
 */

const DEPT_REGEX = /^[A-Za-z0-9 _-]{1,32}$/;
const ALLOWED_LINK_HOSTS = new Set(["drive.google.com", "docs.google.com"]);
const EDGE_CACHE_TTL_SECONDS = 120;
const REFRESH_COOLDOWN_SECONDS = 15;
const UPLOAD_WINDOW_SECONDS = 60;
const MAX_UPLOADS_PER_WINDOW = 12;
const MAX_UPLOAD_BYTES = 6 * 1024 * 1024; // 6 MB decoded limit
const MAX_REQUEST_BODY_BYTES = 9 * 1024 * 1024; // ~6 MB base64 + JSON envelope

const ALLOWED_TYPES = {
  // Safe raster images (SVG excluded for XSS safety)
  jpg: ["image/jpeg"],
  jpeg: ["image/jpeg"],
  png: ["image/png"],
  webp: ["image/webp"],
  gif: ["image/gif"],
  bmp: ["image/bmp", "image/x-ms-bmp"],
  tif: ["image/tiff"],
  tiff: ["image/tiff"],
  avif: ["image/avif"],
  heic: ["image/heic", "image/heif"],
  heif: ["image/heif", "image/heic"],
  // Safe documents
  pdf: ["application/pdf"],
  doc: ["application/msword", "application/octet-stream"],
  docx: [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/octet-stream",
  ],
  ppt: ["application/vnd.ms-powerpoint", "application/octet-stream"],
  pptx: [
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "application/octet-stream",
  ],
  xls: ["application/vnd.ms-excel", "application/octet-stream"],
  xlsx: [
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/octet-stream",
  ],
  odt: ["application/vnd.oasis.opendocument.text"],
  odp: ["application/vnd.oasis.opendocument.presentation"],
  ods: ["application/vnd.oasis.opendocument.spreadsheet"],
  rtf: ["application/rtf", "text/rtf"],
  txt: ["text/plain"],
  md: ["text/markdown", "text/plain"],
  csv: ["text/csv", "application/csv", "text/plain"],
};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === "/api/directory") {
      return handleDirectoryRequest(request, env, ctx, url);
    }

    if (url.pathname === "/api/upload") {
      return handleUploadRequest(request, env, ctx, url);
    }

    if (url.pathname.startsWith("/api/")) {
      return jsonError("Not found", 404);
    }

    return env.ASSETS.fetch(request);
  },
};

function getValidatedUpstreamUrl(env) {
  const appsScriptUrl = String(env.APPS_SCRIPT_URL || "").trim();
  const appsScriptSecret = String(env.APPS_SCRIPT_SECRET || "").trim();

  if (!appsScriptUrl || !appsScriptSecret) {
    return { error: "Backend is not configured. Add APPS_SCRIPT_URL and APPS_SCRIPT_SECRET as Secrets in Cloudflare Worker Settings.", status: 503 };
  }

  try {
    const upstreamUrl = new URL(appsScriptUrl);
    if (
      upstreamUrl.protocol !== "https:" ||
      upstreamUrl.hostname !== "script.google.com"
    ) {
      return { error: "Invalid backend configuration", status: 500 };
    }
    return { upstreamUrl, appsScriptSecret };
  } catch {
    return { error: "Invalid backend configuration", status: 500 };
  }
}

async function handleDirectoryRequest(request, env, ctx, reqUrl) {
  if (request.method !== "GET") {
    return jsonError("Method not allowed", 405, { Allow: "GET" });
  }

  const config = getValidatedUpstreamUrl(env);
  if (config.error) {
    return jsonError(config.error, config.status);
  }

  const dept = (reqUrl.searchParams.get("dept") || "CSE").trim();
  if (!DEPT_REGEX.test(dept)) {
    return jsonError("Invalid department parameter", 400);
  }

  const wantsRefresh = reqUrl.searchParams.get("refresh") === "1";
  const cache = caches.default;
  const cacheKeyUrl = new URL(reqUrl.origin + "/api/directory");
  cacheKeyUrl.searchParams.set("dept", dept.toUpperCase());
  const cacheKey = new Request(cacheKeyUrl.toString(), { method: "GET" });

  const cached = await cache.match(cacheKey);
  if (cached) {
    const cachedAt = Number(cached.headers.get("X-Cached-At") || "0");
    const ageSeconds = cachedAt > 0 ? (Date.now() - cachedAt) / 1000 : Infinity;
    if (!wantsRefresh || ageSeconds < REFRESH_COOLDOWN_SECONDS) {
      return cached;
    }
  }

  let upstreamResponse;
  try {
    upstreamResponse = await fetch(config.upstreamUrl.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        token: config.appsScriptSecret,
        dept,
        refresh: wantsRefresh,
      }),
      redirect: "follow",
    });
  } catch {
    if (cached) return cached;
    return jsonError("Upstream backend unavailable", 502);
  }

  if (!upstreamResponse.ok) {
    if (cached) return cached;
    const status = upstreamResponse.status;
    let hint = `Backend request failed (HTTP ${status})`;
    if (status === 404) {
      hint = "Backend request failed (HTTP 404) — APPS_SCRIPT_URL points to a missing or archived deployment.";
    } else if (status === 401 || status === 403) {
      hint = `Backend request failed (HTTP ${status}) — check Apps Script deployment access is set to "Anyone".`;
    }
    return jsonError(hint, 502);
  }

  let rawPayload;
  try {
    rawPayload = await upstreamResponse.json();
  } catch {
    if (cached) return cached;
    return jsonError("Invalid response from backend", 502);
  }

  if (!rawPayload || rawPayload.error) {
    if (rawPayload && rawPayload.error === "Unauthorized") {
      return jsonError("Backend authentication failed", 502);
    }
    return jsonError("Unable to load directory", 502);
  }

  const sanitized = sanitizePayload(rawPayload, dept);
  const response = new Response(JSON.stringify(sanitized), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": `public, max-age=30, s-maxage=${EDGE_CACHE_TTL_SECONDS}`,
      "X-Cached-At": String(Date.now()),
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });

  if (ctx && typeof ctx.waitUntil === "function") {
    ctx.waitUntil(cache.put(cacheKey, response.clone()));
  } else {
    await cache.put(cacheKey, response.clone());
  }

  return response;
}

async function handleUploadRequest(request, env, ctx, reqUrl) {
  if (request.method !== "POST") {
    return jsonError("Method not allowed", 405, { Allow: "POST" });
  }

  // Same-origin CSRF guard
  const origin = request.headers.get("Origin");
  if (origin && origin !== reqUrl.origin) {
    return jsonError("Forbidden origin", 403);
  }

  const config = getValidatedUpstreamUrl(env);
  if (config.error) {
    return jsonError(config.error, config.status);
  }

  // Reject oversized requests before reading the body
  const contentLength = Number(request.headers.get("Content-Length") || "0");
  if (contentLength > MAX_REQUEST_BODY_BYTES) {
    return jsonError("File exceeds the 6 MB upload limit after compression.", 413);
  }

  // Per-IP sliding-window upload guard (allows multi-file note batches while blocking spam)
  const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
  const cache = caches.default;
  const rateKey = new Request(`${reqUrl.origin}/__rate/upload/${encodeURIComponent(clientIp)}`, {
    method: "GET",
  });
  let uploadCount = 0;
  let windowStart = Date.now();
  const rateResp = await cache.match(rateKey);
  if (rateResp) {
    try {
      const rateData = await rateResp.json();
      if (Date.now() - Number(rateData.windowStart || 0) < UPLOAD_WINDOW_SECONDS * 1000) {
        uploadCount = Number(rateData.count || 0);
        windowStart = Number(rateData.windowStart || Date.now());
      }
    } catch {
      uploadCount = 0;
    }
  }
  if (uploadCount >= MAX_UPLOADS_PER_WINDOW) {
    return jsonError(
      `Upload limit reached (${MAX_UPLOADS_PER_WINDOW} files per minute). Please wait a moment and try again.`,
      429
    );
  }

  let bodyText;
  try {
    bodyText = await request.text();
  } catch {
    return jsonError("Could not read upload body", 400);
  }

  if (bodyText.length > MAX_REQUEST_BODY_BYTES) {
    return jsonError("File exceeds the 6 MB upload limit after compression.", 413);
  }

  let payload;
  try {
    payload = JSON.parse(bodyText);
  } catch {
    return jsonError("Invalid upload JSON", 400);
  }

  const safeName = sanitizeFileName(payload && payload.fileName);
  const extMatch = safeName.match(/\.([a-z0-9]+)$/i);
  if (!extMatch) {
    return jsonError("Unsupported file type.", 400);
  }

  const ext = extMatch[1].toLowerCase();
  const allowedMimes = ALLOWED_TYPES[ext];
  if (!allowedMimes) {
    return jsonError("Only image and document files are allowed.", 400);
  }

  const rawMime = typeof payload.mimeType === "string" ? payload.mimeType.trim().toLowerCase() : "";
  const safeMime = allowedMimes.includes(rawMime) ? rawMime : allowedMimes[0];
  const dataBase64 = typeof payload.dataBase64 === "string" ? payload.dataBase64 : "";
  const safeTag = cleanText(payload && payload.tag, 60);

  if (!dataBase64) {
    return jsonError("Empty file data.", 400);
  }

  let decodedBytes;
  try {
    decodedBytes = decodeBase64(dataBase64);
  } catch {
    return jsonError("Invalid base64 file data.", 400);
  }

  if (decodedBytes.length === 0) {
    return jsonError("Uploaded file is empty.", 400);
  }
  if (decodedBytes.length > MAX_UPLOAD_BYTES) {
    return jsonError("File exceeds the 6 MB upload limit after compression.", 413);
  }

  if (!matchesMagicBytes(ext, decodedBytes)) {
    return jsonError("File contents do not match its file extension.", 400);
  }

  let upstreamResponse;
  try {
    upstreamResponse = await fetch(config.upstreamUrl.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        token: config.appsScriptSecret,
        action: "upload",
        fileName: safeName,
        mimeType: safeMime,
        dataBase64,
        tag: safeTag,
      }),
      redirect: "follow",
    });
  } catch {
    return jsonError("Upload service unavailable. Please try again.", 502);
  }

  let result;
  try {
    result = await upstreamResponse.json();
  } catch {
    return jsonError("Invalid response from upload service.", 502);
  }

  if (!upstreamResponse.ok || !result || result.error || !result.ok) {
    let reason = "Upload failed.";
    if (result && result.error) {
      reason = String(result.error);
    } else if (!upstreamResponse.ok) {
      reason = `Upload upstream returned HTTP ${upstreamResponse.status}.`;
    } else if (result && Array.isArray(result.semesters)) {
      reason = "Apps Script is still serving an old version of Code.gs. In Apps Script click Deploy -> Manage deployments -> Edit -> Version: New version -> Deploy.";
    } else if (result && typeof result === "object") {
      reason = `Unexpected response from Apps Script (keys: ${Object.keys(result).slice(0, 6).join(", ") || "none"}).`;
    }
    return jsonError(reason, 502);
  }

  // Update per-IP counter & invalidate cached directory so the new file shows immediately
  const remainingSec = Math.max(
    1,
    Math.ceil(UPLOAD_WINDOW_SECONDS - (Date.now() - windowStart) / 1000)
  );
  const updatedRateResp = new Response(
    JSON.stringify({ count: uploadCount + 1, windowStart }),
    {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": `public, max-age=${remainingSec}`,
      },
    }
  );
  const dirCacheKey = new Request(`${reqUrl.origin}/api/directory?dept=CSE`, {
    method: "GET",
  });

  if (ctx && typeof ctx.waitUntil === "function") {
    ctx.waitUntil(cache.put(rateKey, updatedRateResp));
    ctx.waitUntil(cache.delete(dirCacheKey));
  } else {
    await cache.put(rateKey, updatedRateResp);
    await cache.delete(dirCacheKey);
  }

  const sanitizedFile = sanitizeItems([result.file])[0] || null;
  return new Response(JSON.stringify({ ok: true, file: sanitizedFile }), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

function sanitizeFileName(rawName) {
  const name = String(rawName || "")
    .replace(/[\x00-\x1f\x7f]/g, "")
    .replace(/[\/\\:*?"<>|]/g, "_")
    .replace(/\.\.+/g, ".")
    .trim();

  const lastDot = name.lastIndexOf(".");
  if (lastDot <= 0) return "";

  const base =
    name
      .slice(0, lastDot)
      .replace(/\./g, "_")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80) || "upload";
  const ext = name.slice(lastDot + 1).toLowerCase().replace(/[^a-z0-9]/g, "");
  return `${base}.${ext}`;
}

function decodeBase64(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function matchesMagicBytes(ext, bytes) {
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
      return (
        startsWith([0x49, 0x49, 0x2a, 0x00]) ||
        startsWith([0x4d, 0x4d, 0x00, 0x2a])
      );
    case "avif":
    case "heic":
    case "heif":
      return (
        len >= 12 &&
        bytes[4] === 0x66 &&
        bytes[5] === 0x74 &&
        bytes[6] === 0x79 &&
        bytes[7] === 0x70
      );
    case "docx":
    case "pptx":
    case "xlsx":
    case "odt":
    case "odp":
    case "ods":
      return (
        startsWith([0x50, 0x4b, 0x03, 0x04]) ||
        startsWith([0x50, 0x4b, 0x05, 0x06])
      );
    case "doc":
    case "ppt":
    case "xls":
      return startsWith([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    case "rtf":
      return startsWith([0x7b, 0x5c, 0x72, 0x74, 0x66]);
    case "txt":
    case "md":
    case "csv": {
      const checkLen = Math.min(len, 512);
      for (let i = 0; i < checkLen; i++) {
        if (bytes[i] === 0x00) return false;
      }
      return true;
    }
    default:
      return false;
  }
}

function sanitizePayload(payload, fallbackDept) {
  const semesters = [];
  const rawSemesters = Array.isArray(payload.semesters) ? payload.semesters : [];

  for (const sem of rawSemesters) {
    const papers = [];
    const rawPapers = Array.isArray(sem && sem.papers) ? sem.papers : [];

    for (const paper of rawPapers) {
      const notes = sanitizeItems(paper && paper.notes);
      const pyqs = sanitizeItems(paper && paper.pyqs);
      if (notes.length === 0 && pyqs.length === 0) continue;

      papers.push({
        code: cleanText(paper.code, 64),
        name: cleanText(paper.name, 120),
        notes,
        pyqs,
      });
    }

    if (papers.length === 0) continue;

    semesters.push({
      id: cleanText(sem.id, 64) || `sem-${semesters.length + 1}`,
      title: cleanText(sem.title, 80),
      papers,
    });
  }

  const rawBytes = Number(payload.storageBytes);
  const storageBytes = Number.isFinite(rawBytes) && rawBytes >= 0 ? Math.floor(rawBytes) : null;

  return {
    department: cleanText(payload.department, 40) || fallbackDept,
    updatedAt: cleanText(payload.updatedAt, 40) || new Date().toISOString(),
    storageBytes,
    semesters,
    recentlyUploaded: sanitizeItems(payload.recentlyUploaded),
    contributors: sanitizeContributors(payload.contributors),
  };
}

function sanitizeContributors(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  for (let i = 0; i < rawList.length && out.length < 200; i++) {
    const entry = rawList[i];
    if (!entry || typeof entry !== "object") continue;
    const name = cleanText(entry.name, 60);
    if (!name) continue;
    out.push({
      name,
      note: cleanText(entry.note, 80),
    });
  }
  return out;
}

function sanitizeItems(rawItems) {
  if (!Array.isArray(rawItems)) return [];
  const out = [];

  for (const item of rawItems) {
    const safeUrl = sanitizeGoogleDriveUrl(item && item.url);
    if (!safeUrl) continue;

    out.push({
      title: cleanText(item.title, 200),
      tag: cleanText(item.tag, 80),
      format: cleanText(item.format, 12),
      size: cleanText(item.size, 24),
      url: safeUrl,
      updatedAt: cleanText(item.updatedAt, 40),
    });
  }

  return out;
}

function sanitizeGoogleDriveUrl(rawUrl) {
  if (typeof rawUrl !== "string") return "";
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return "";
    if (!ALLOWED_LINK_HOSTS.has(parsed.hostname)) return "";
    return parsed.toString();
  } catch {
    return "";
  }
}

function cleanText(value, maxLen) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLen);
}

function jsonError(message, status, extraHeaders = {}) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      ...extraHeaders,
    },
  });
}
