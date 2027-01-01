-- Copyright (c) 2026 Somsubhra Daw
-- SPDX-License-Identifier: Elastic-2.0
-- Use of this source code is governed by the Elastic License 2.0
-- that can be found in the LICENSE file.

-- Cloudflare D1 Schema for UIT BU Notes Admin Dashboard
-- Apply locally:  npx wrangler d1 execute uit-notes-admin --local --file=./migrations/0001_admin_schema.sql
-- Apply remotely: npx wrangler d1 execute uit-notes-admin --remote --file=./migrations/0001_admin_schema.sql

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS admins (
  email TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('super_admin', 'admin')),
  display_name TEXT NOT NULL DEFAULT '',
  picture_url TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  added_by TEXT NOT NULL DEFAULT 'bootstrap',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS admin_folder_permissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_email TEXT NOT NULL,
  folder_id TEXT NOT NULL,
  folder_name TEXT NOT NULL DEFAULT '',
  granted_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (admin_email, folder_id),
  FOREIGN KEY (admin_email) REFERENCES admins(email) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  user_agent TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (email) REFERENCES admins(email) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL DEFAULT '',
  target_name TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_perm_email ON admin_folder_permissions(admin_email);
CREATE INDEX IF NOT EXISTS idx_sessions_email ON sessions(email);
CREATE INDEX IF NOT EXISTS idx_sessions_exp ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS admin_owned_items (
  item_id TEXT PRIMARY KEY,
  item_type TEXT NOT NULL CHECK (item_type IN ('folder', 'file')),
  owner_email TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_owned_email ON admin_owned_items(owner_email);

-- Recommended: Seed your TWO Super Admins using the encrypted Cloudflare Worker secret
-- BOOTSTRAP_SUPER_ADMIN_EMAILS (comma-separated, e.g. "first@gmail.com,second@gmail.com")
-- so personal email addresses never sit in GitHub.
-- Alternatively, seed directly in D1:
--   INSERT OR IGNORE INTO admins (email, role, added_by) VALUES ('superadmin1@example.com', 'super_admin', 'bootstrap');
--   INSERT OR IGNORE INTO admins (email, role, added_by) VALUES ('superadmin2@example.com', 'super_admin', 'bootstrap');
