# CSE Notes & PYQs Directory

A simple, searchable directory for CSE notes and previous year question papers (PYQs), hardened for **GitHub + Cloudflare Pages + Google Apps Script + Google Drive**.

## Security Architecture

```text
Browser ──GET /api/directory?dept=CSE──▶ Cloudflare Pages Function (functions/api/directory.js)
                                            • Strict CSP & security headers (_headers)
                                            • Edge caching (120s) + refresh cooldown (15s)
                                            • Secrets stay in Cloudflare Environment Variables only
                                            • POST + JSON secret token to Apps Script
                                            ▼
                                      Google Apps Script Web App (Code.gs)
                                            • Blocks direct GET requests (doGet -> Forbidden)
                                            • Constant-time API_SECRET verification
                                            • ROOT_FOLDER_ID & API_SECRET stored in Script Properties
                                            • Never exposes folder URLs, folder IDs, emails, or errors
```

- **Nothing sensitive in GitHub:** `Code.gs` is in `.gitignore`, and `config.js` contains only `API_ENDPOINT: "/api/directory"`.
- **Empty folders stay hidden:** Empty `NOTES`/`PYQs`, empty subject code folders, and empty semesters are automatically omitted.
- **Dynamic updates:** Renaming or adding subject code folders in Drive updates the site automatically.

## Step-by-Step Secure Deployment

### Step 1: Update & Lock Down Google Apps Script
1. Open your project at [script.google.com](https://script.google.com).
2. Replace `Code.gs` with the hardened local `Code.gs` file (this file is gitignored and never pushed to GitHub).
3. Generate a strong random secret (at least 32 characters). Example in PowerShell:
   ```powershell
   $b = New-Object byte[] 32; [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b)
   ```
4. In Apps Script, open **Project Settings** (gear icon) → **Script Properties** → add both:
   - `ROOT_FOLDER_ID` → your `NOTES DIRECTORY` folder ID
   - `API_SECRET` → the random secret you just generated
5. Click **Deploy** → **Manage deployments** → **Edit** (pencil icon) → **Version: New version** → keep **Execute as: `Me`**, **Who has access: `Anyone`** → **Deploy**.
6. Copy the `/exec` URL (keep it private!).

### Step 2: Push Clean Code to GitHub
Before pushing, verify `Code.gs` is ignored:
```powershell
git init
git status
```
`Code.gs` must **not** appear in `git status`. Then commit and push to your GitHub repo.

### Step 3: Deploy on Cloudflare Pages
1. In the Cloudflare dashboard, go to **Workers & Pages** → **Create** → **Pages** → **Connect to Git** → select your repository.
2. Build settings:
   - **Framework preset:** `None`
   - **Build command:** *(leave empty)*
   - **Build output directory:** `/` *(or `.`)*
3. Before or right after deploying, go to **Settings** → **Environment variables** → add both (select **Encrypt** for **both** Production and Preview if needed):
   - `APPS_SCRIPT_URL` → your private Apps Script `/exec` URL
   - `APPS_SCRIPT_SECRET` → the exact same random secret as `API_SECRET` in Apps Script
4. Trigger a redeploy so the new encrypted variables take effect.

### Step 4: Harden Google Drive Sharing (Least Privilege)
- Keep your personal files **outside** `NOTES DIRECTORY` (ideally keep unrelated private docs in separate folders).
- Share files/folders inside `NOTES DIRECTORY` strictly as **Viewer** (never Editor or Commenter).
- Optionally turn on **Disable options to download, print, and copy** inside Drive's share settings if you only want view-only access.
- To rotate access instantly at any time, update `API_SECRET` in Apps Script and `APPS_SCRIPT_SECRET` in Cloudflare Pages.

## Local Preview
Opening `index.html` directly runs in local preview mode using `data.js`. To test the live Cloudflare Function locally, install Wrangler and put secrets in a gitignored `.dev.vars` file:
```text
APPS_SCRIPT_URL=https://script.google.com/macros/s/.../exec
APPS_SCRIPT_SECRET=your-secret
```
Then run `npx wrangler pages dev .`.
