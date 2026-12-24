/*
 * Copyright (c) 2026 Somsubhra Daw
 * SPDX-License-Identifier: Elastic-2.0
 * Use of this source code is governed by the Elastic License 2.0
 * that can be found in the LICENSE file.
 */

/**
 * Public Frontend Configuration — Safe to commit to GitHub.
 *
 * Do NOT put your Google Apps Script URL, API secret, or Drive folder IDs here.
 * Those stay strictly inside Cloudflare Pages encrypted Environment Variables:
 *   - APPS_SCRIPT_URL
 *   - APPS_SCRIPT_SECRET
 */

window.APP_CONFIG = {
  API_ENDPOINT: "/api/directory",
  DEPARTMENT: "CSE",
};
