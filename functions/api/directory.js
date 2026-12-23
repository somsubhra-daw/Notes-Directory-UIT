/**
 * Cloudflare Pages Function Proxy: GET /api/directory?dept=CSE
 *
 * Keeps your Google Apps Script URL, API secret, and Drive folder structure completely hidden
 * from GitHub and from browser DevTools.
 *
 * Configure these encrypted Environment Variables in Cloudflare Pages:
 *   Settings -> Environment variables -> Add variable (select "Encrypt" / Secret):
 *     - APPS_SCRIPT_URL    : Your https://script.google.com/macros/s/.../exec URL
 *     - APPS_SCRIPT_SECRET : Same random secret stored in Apps Script Properties (API_SECRET)
 */

const DEPT_REGEX = /^[A-Za-z0-9 _-]{1,32}$/;
const ALLOWED_LINK_HOSTS = new Set([
  "drive.google.com",
  "docs.google.com",
]);
const EDGE_CACHE_TTL_SECONDS = 120;
const REFRESH_COOLDOWN_SECONDS = 15;

export async function onRequest(context) {
  const { request, env } = context;

  // Allow GET only
  if (request.method !== "GET") {
    return jsonError("Method not allowed", 405, { Allow: "GET" });
  }

  const appsScriptUrl = String(env.APPS_SCRIPT_URL || "").trim();
  const appsScriptSecret = String(env.APPS_SCRIPT_SECRET || "").trim();

  if (!appsScriptUrl || !appsScriptSecret) {
    return jsonError(
      "Backend is not configured. Add APPS_SCRIPT_URL and APPS_SCRIPT_SECRET in Cloudflare Pages Environment Variables.",
      503
    );
  }

  // Ensure configured URL is strictly a Google Apps Script HTTPS endpoint (prevents SSRF)
  let upstreamUrl;
  try {
    upstreamUrl = new URL(appsScriptUrl);
    if (
      upstreamUrl.protocol !== "https:" ||
      upstreamUrl.hostname !== "script.google.com"
    ) {
      return jsonError("Invalid backend configuration", 500);
    }
  } catch {
    return jsonError("Invalid backend configuration", 500);
  }

  const reqUrl = new URL(request.url);
  const dept = (reqUrl.searchParams.get("dept") || "CSE").trim();
  if (!DEPT_REGEX.test(dept)) {
    return jsonError("Invalid department parameter", 400);
  }

  const wantsRefresh = reqUrl.searchParams.get("refresh") === "1";

  // Edge cache key (normalized so arbitrary query params can't bypass cache)
  const cache = caches.default;
  const cacheKeyUrl = new URL(reqUrl.origin + "/api/directory");
  cacheKeyUrl.searchParams.set("dept", dept.toUpperCase());
  const cacheKey = new Request(cacheKeyUrl.toString(), { method: "GET" });

  // Serve from Cloudflare edge cache when available.
  // Even on ?refresh=1, enforce a short cooldown using cache age so spammers can't burn quota.
  const cached = await cache.match(cacheKey);
  if (cached) {
    const cachedAt = Number(cached.headers.get("X-Cached-At") || "0");
    const ageSeconds = cachedAt > 0 ? (Date.now() - cachedAt) / 1000 : Infinity;
    if (!wantsRefresh || ageSeconds < REFRESH_COOLDOWN_SECONDS) {
      return cached;
    }
  }

  // Call Apps Script over POST with the secret inside the JSON body (never in URL logs)
  let upstreamResponse;
  try {
    upstreamResponse = await fetch(upstreamUrl.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        token: appsScriptSecret,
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
    return jsonError("Backend request failed", 502);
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

  // Strict allowlist sanitization: drop any unexpected fields, folder URLs, or non-Google links.
  const sanitized = sanitizePayload(rawPayload, dept);
  const bodyText = JSON.stringify(sanitized);

  const response = new Response(bodyText, {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": `public, max-age=30, s-maxage=${EDGE_CACHE_TTL_SECONDS}`,
      "X-Cached-At": String(Date.now()),
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });

  if (context.waitUntil) {
    context.waitUntil(cache.put(cacheKey, response.clone()));
  } else {
    await cache.put(cacheKey, response.clone());
  }

  return response;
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

  return {
    department: cleanText(payload.department, 40) || fallbackDept,
    updatedAt: cleanText(payload.updatedAt, 40) || new Date().toISOString(),
    semesters,
  };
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
