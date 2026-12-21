-- The day's portion starts at 20 minutes. Whoever already has exercises keeps
-- what they are used to, everything at once (0), until they choose a portion.
INSERT OR IGNORE INTO settings (key, value)
SELECT 'portion_minutes', '0' WHERE EXISTS (SELECT 1 FROM exercises);
