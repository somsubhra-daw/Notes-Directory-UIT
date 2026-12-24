# University Institute of Technology · Burdwan University — CSE Notes & PYQs

A fast, searchable directory for CSE notes and PYQs with **Live PDF Preview**, **Multi-file Upload & Readable Compression**, **Hall of Fame Contributors**, **PWA Support**, and an interactive split-screen **"Teach this PDF"** AI Tutor powered by the **Gemini API (free tier)** — hosted on a single **Cloudflare Worker with Static Assets**.

## Architecture

```text
Browser
 ├── /                         → public/index.html (notes directory, search, upload, preview, Hall of Fame)
 ├── /tutor.html?id=...        → public/tutor.html (split-screen pdf.js + Gemini AI Tutor)
 └── /api/*                    → src/worker.js (Cloudflare Worker)
       ├── GET  /api/directory → Proxies Google Apps Script (POST + secret token, cached)
       ├── POST /api/upload    → Validates file type/magic bytes → RECENTLY UPLOADED (UNORGANISED)
       ├── GET  /api/pdf?id=   → CORS-safe Google Drive PDF proxy for pdf.js
       └── POST /api/teach     → Calls Gemini Flash-Lite (Interactions API) + optional KV cache
```

## Required Cloudflare Worker Secrets (`Settings → Variables and Secrets`)

Set all of these as **Type: `Secret`** (never commit them to GitHub):

| Name | Required | Purpose |
|---|---|---|
| `APPS_SCRIPT_URL` | Yes | Your private Google Apps Script `/exec` URL |
| `APPS_SCRIPT_SECRET` | Yes | Matches `API_SECRET` in Apps Script Properties |
| `GEMINI_API_KEY` | Yes (for Tutor) | Free-tier key from [Google AI Studio](https://aistudio.google.com/apikey) |
| `GEMINI_MODEL` | Optional | Defaults to `gemini-3.5-flash-lite` |
| `ALLOWED_ORIGIN` | Optional | Extra CORS origin(s), comma-separated (same-origin & `localhost` always allowed) |

## Optional: Enable Cloudflare KV Caching (`TUTOR_CACHE`)

Caching `"teach_page"` lessons saves free-tier Gemini quota (0 API calls on repeat visits for 30 days). The Worker works fine without KV, too.

1. Run:
   ```powershell
   npx wrangler kv namespace create TUTOR_CACHE
   ```
2. Add the returned binding to `wrangler.jsonc` (or bind `TUTOR_CACHE` in **Cloudflare Dashboard → Worker → Settings → Bindings → Add KV Namespace**):
   ```jsonc
   "kv_namespaces": [
     { "binding": "TUTOR_CACHE", "id": "<YOUR_KV_NAMESPACE_ID>" }
   ]
   ```

## Google Apps Script (`Code.gs`, gitignored)

- Keep `Code.gs` strictly in Apps Script (**never commit it**).
- Required **Script Properties**: `ROOT_FOLDER_ID` and `API_SECRET`.
- Updated `Code.gs` now returns `fileId` on every item (the frontend also extracts `fileId` automatically from existing Drive URLs as a fallback).
- After pasting updated `Code.gs`, click **Deploy → Manage deployments → Edit → Version: `New version` → Deploy**.

## Local Development

```powershell
# Add secrets in a gitignored .dev.vars file:
# APPS_SCRIPT_URL=...
# APPS_SCRIPT_SECRET=...
# GEMINI_API_KEY=...
npx wrangler dev
```
