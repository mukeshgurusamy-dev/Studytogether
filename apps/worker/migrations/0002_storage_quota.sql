CREATE TABLE IF NOT EXISTS storage_quota (
  id TEXT PRIMARY KEY NOT NULL,
  total_bytes INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO storage_quota (id, total_bytes, updated_at) VALUES ('global', 0, 0);
