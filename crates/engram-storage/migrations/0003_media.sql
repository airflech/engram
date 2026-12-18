-- Pictures used by study material, stored once by the SHA-256 of their bytes.
-- Keeping them in the database keeps the whole library in one file, which
-- is simple to back up and to move to another computer.
CREATE TABLE media (
    name       TEXT PRIMARY KEY,           -- <sha256>.<ext>
    mime       TEXT NOT NULL,
    bytes      BLOB NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
