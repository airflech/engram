-- Scheduler phase (1 learning, 2 review, 3 relearning) and the interval
-- that was scheduled, both needed to continue FSRS from a stored state.
ALTER TABLE review_states ADD COLUMN phase INTEGER NOT NULL DEFAULT 1 CHECK (phase BETWEEN 1 AND 3);
ALTER TABLE review_states ADD COLUMN scheduled_days INTEGER NOT NULL DEFAULT 0 CHECK (scheduled_days >= 0);

-- SQLite's NOCASE folds only ASCII, so «Химия» and «химия» would differ.
-- name_key holds the Unicode lower-case name, computed by the app; it
-- drives uniqueness and sorting. lower() below covers rows from v1.
ALTER TABLE spaces ADD COLUMN name_key TEXT NOT NULL DEFAULT '';
UPDATE spaces SET name_key = lower(trim(name));
CREATE UNIQUE INDEX spaces_unique_name ON spaces(name_key);

ALTER TABLE decks ADD COLUMN name_key TEXT NOT NULL DEFAULT '';
UPDATE decks SET name_key = lower(trim(name));
CREATE UNIQUE INDEX decks_unique_name ON decks(space_id, ifnull(parent_id, 0), name_key);

ALTER TABLE tags ADD COLUMN name_key TEXT NOT NULL DEFAULT '';
UPDATE tags SET name_key = lower(trim(name));
CREATE UNIQUE INDEX tags_unique_key ON tags(name_key);
