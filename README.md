# University Institute of Technology · Burdwan University — CSE Notes & PYQs

A fast, searchable directory for CSE notes and PYQs with **Live PDF Preview**, **Multi-file Upload & Readable Compression**, **Hall of Fame Contributors**, **PWA Support**, and an interactive split-screen **"Teach this PDF"** AI Tutor powered by the **Gemini API (free tier)** — hosted on a single **Cloudflare Worker with Static Assets**.

## Architecture

```text
Browser
 ├── /                         → public/index.html (notes directory, search, upload, preview, Hall of Fame)
 ├── /tutor.html?id=...        → public/tutor.html (split-screen pdf.js + Gemini AI Tutor)
 └── /api/*                    → src/worker.js (Cloudflare Worker)
       ├── GET  /api/directory → Proxies Google Apps Script (POST + secret token, cached)
       ├── POST /api/upload-init   → Starts direct-to-Drive resumable upload (up to 50 MB/file, 10/batch)
       ├── POST /api/upload-finish → Finalizes resumable upload & clears directory cache
       ├── POST /api/upload        → Legacy base64 fallback (<= 6 MB)
       ├── GET  /api/pdf?id=       → Streaming, Range-aware Google Drive PDF proxy (up to 50 MB)
       ├── POST /api/teach         → Full-PDF Gemini Files API + Interactions API + KV cache (46h URI / 30d lessons)
       ├── POST /api/video-concepts → Sample-based Gemini core concept extractor + KV cache (30d)
       └── GET  /api/videos?id=&q=  → YouTube Data API v3 lecture finder + KV cache (14d)
```

## Required Cloudflare Worker Secrets (`Settings → Variables and Secrets`)

Set all of these as **Type: `Secret`** (never commit them to GitHub):

| Name | Required | Purpose |
|---|---|---|
| `APPS_SCRIPT_URL` | Yes | Your private Google Apps Script `/exec` URL |
| `APPS_SCRIPT_SECRET` | Yes | Matches `API_SECRET` in Apps Script Properties |
| `GEMINI_API_KEY` | Yes (for Tutor) | Free-tier key from [Google AI Studio](https://aistudio.google.com/apikey) |
| `YOUTUBE_API_KEY` | Optional (for Videos) | Free [YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com) key for the **Videos** tab (falls back to a direct YouTube search link if unset or quota is hit) |
| `GEMINI_MODEL` | Optional | Defaults to `gemini-3.5-flash-lite` |
| `ALLOWED_ORIGIN` | Optional | Extra CORS origin(s), comma-separated (same-origin & `localhost` always allowed) |

## Optional: Enable Cloudflare KV Caching (`TUTOR_CACHE`)

Caching all 4 preset tutor modes and Gemini-extracted video concepts saves free-tier Gemini quota (0 API calls on repeat visits for 30 days). Caching YouTube searches saves YouTube Data API v3 quota (0 API calls on repeat queries for 14 days). The Worker works fine without KV, too.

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

## License

This project is licensed under the **Elastic License 2.0 (ELv2)**.

### You CAN
- Use, modify, and self-host the software for personal or internal business purposes.
- Redistribute the software with the license and notices intact.

### You CANNOT
- Provide the software to third parties as a hosted or managed service.
- Circumvent license-key functionality.
- Remove or alter licensing, copyright, or other notices.

See [LICENSE](./LICENSE) for the full terms.
