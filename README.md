# CSE Notes & PYQs Directory

A simple, searchable directory for CSE notes and previous year question papers (PYQs), hardened for **GitHub + Cloudflare Workers (Static Assets) + Google Apps Script + Google Drive**.

## Project Layout

```text
├── public/              # Static frontend assets served by Cloudflare
│   ├── index.html
│   ├── styles.css
│   ├── app.js
│   ├── config.js
│   ├── data.js          # Local file:// preview data only
│   └── _headers         # Strict CSP & security headers
├── src/
│   └── worker.js        # Cloudflare Worker proxying /api/directory
├── wrangler.jsonc       # Cloudflare Workers + Static Assets config
├── Code.gs              # Google Apps Script backend (gitignored!)
└── .gitignore
```

## Security Architecture

```text
Browser ──GET /api/directory?dept=CSE──▶ Cloudflare Worker (src/worker.js)
                                            • Strict CSP & security headers (public/_headers)
                                            • Edge caching (120s) + refresh cooldown (15s)
                                            • Secrets stay in Cloudflare Worker Secrets only
                                            • POST + JSON secret token to Apps Script
                                            ▼
                                      Google Apps Script Web App (Code.gs)
                                            • Blocks direct GET requests (doGet -> Forbidden)
                                            • Constant-time API_SECRET verification
                                            • ROOT_FOLDER_ID & API_SECRET stored in Script Properties
                                            • Never exposes folder URLs, folder IDs, emails, or errors
```

## Step-by-Step Deployment (Cloudflare Workers)

### Step 1: Configure Google Apps Script
1. Open your project at [script.google.com](https://script.google.com) and paste the local `Code.gs` (this file is gitignored and never pushed to GitHub).
2. In **Project Settings → Script Properties**, add:
   - `ROOT_FOLDER_ID` → your `NOTES DIRECTORY` folder ID
   - `API_SECRET` → a strong random secret (32+ chars)
3. Click **Deploy → Manage deployments → Edit → New version** (keep **Execute as: `Me`**, **Who has access: `Anyone`**) → **Deploy**, and copy the `/exec` URL.

### Step 2: Check Worker Name & Push to GitHub
1. If your Worker in Cloudflare has a name other than `notes-directory`, update `"name"` inside `wrangler.jsonc` to match it.
2. Confirm `Code.gs` is ignored, then commit and push:
   ```powershell
   git status
   git add -A
   git commit -m "Migrate to Cloudflare Workers with Static Assets"
   git push
   ```

### Step 3: Add Secrets in Cloudflare
1. In Cloudflare Dashboard → **Workers & Pages** → open your Worker → **Settings** → **Variables and Secrets**.
2. Click **Add** twice and set **Type: `Secret`** for both:
   - `APPS_SCRIPT_URL` → your private Apps Script `/exec` URL
   - `APPS_SCRIPT_SECRET` → the exact same random secret as `API_SECRET` in Apps Script
3. Redeploy (or push a commit) so Cloudflare picks up the new `wrangler.jsonc` and Secrets.

### Step 4: Least-Privilege Google Drive Sharing
- Keep unrelated personal files outside `NOTES DIRECTORY`.
- Share course files/folders strictly as **Viewer** (never Editor or Commenter).
- Optionally turn on **Disable options to download, print, and copy** inside Drive's share settings.

## Local Preview
Open `public/index.html` directly for sample preview mode, or run locally with Wrangler using a gitignored `.dev.vars` file:
```text
APPS_SCRIPT_URL=https://script.google.com/macros/s/.../exec
APPS_SCRIPT_SECRET=your-secret
```
Then run `npx wrangler dev`.
