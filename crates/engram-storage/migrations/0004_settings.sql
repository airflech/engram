-- Learner settings, one row per key; values are JSON.
CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
) WITHOUT ROWID;

-- Statistics read answers by time.
CREATE INDEX review_logs_time ON review_logs(reviewed_at);
