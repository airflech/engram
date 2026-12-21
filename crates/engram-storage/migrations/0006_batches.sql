-- Material added by AI programs over MCP. One addition is one batch, so the
-- learner can take it back as a whole. AUTOINCREMENT: an id shown on screen
-- must never come to mean another batch.
CREATE TABLE batches (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    client      TEXT    NOT NULL,                   -- what the program calls itself
    exercises   INTEGER NOT NULL CHECK (exercises >= 0),
    created_at  INTEGER NOT NULL
);

-- `changed`: the learner edited, moved or renamed it, so it is theirs now.
ALTER TABLE exercises ADD COLUMN batch_id INTEGER REFERENCES batches(id) ON DELETE SET NULL;
ALTER TABLE exercises ADD COLUMN changed INTEGER NOT NULL DEFAULT 0;
CREATE INDEX exercises_batch ON exercises(batch_id) WHERE batch_id IS NOT NULL;
ALTER TABLE decks ADD COLUMN batch_id INTEGER REFERENCES batches(id) ON DELETE SET NULL;
ALTER TABLE decks ADD COLUMN changed INTEGER NOT NULL DEFAULT 0;
CREATE INDEX decks_batch ON decks(batch_id) WHERE batch_id IS NOT NULL;

-- Batches the learner has not let in yet. They live apart from exercises, so
-- no queue, count or print can pick them up by mistake.
CREATE TABLE waiting (
    batch_id    INTEGER PRIMARY KEY REFERENCES batches(id) ON DELETE CASCADE,
    space_id    INTEGER NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
    deck_id     INTEGER REFERENCES decks(id) ON DELETE CASCADE,  -- NULL: top of the space
    path        TEXT    NOT NULL CHECK (json_valid(path)),       -- topic names below it
    exercises   TEXT    NOT NULL CHECK (json_valid(exercises))
);

-- Pictures that came with a batch and were not in the library before.
CREATE TABLE batch_media (
    batch_id    INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
    name        TEXT    NOT NULL,
    PRIMARY KEY (batch_id, name)
) WITHOUT ROWID;

-- Topics AI programs may see when the learner limits them to chosen ones.
-- A row goes with its topic, so a new topic never inherits the permission.
CREATE TABLE shared_decks (
    deck_id     INTEGER PRIMARY KEY REFERENCES decks(id) ON DELETE CASCADE
);
