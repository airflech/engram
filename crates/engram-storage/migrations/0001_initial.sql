-- Spaces are the top level: a university, a language, a hobby.
CREATE TABLE spaces (
    id          INTEGER PRIMARY KEY,
    name        TEXT    NOT NULL CHECK (length(trim(name)) > 0),
    created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);

-- Decks form a tree of topics inside a space.
CREATE TABLE decks (
    id          INTEGER PRIMARY KEY,
    space_id    INTEGER NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
    parent_id   INTEGER REFERENCES decks(id) ON DELETE CASCADE,
    name        TEXT    NOT NULL CHECK (length(trim(name)) > 0),
    position    INTEGER NOT NULL DEFAULT 0,
    created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX decks_space ON decks(space_id);
CREATE INDEX decks_parent ON decks(parent_id);

-- One exercise; its kind-specific content is JSON validated by engram-core.
CREATE TABLE exercises (
    id          INTEGER PRIMARY KEY,
    deck_id     INTEGER NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
    kind        TEXT    NOT NULL,
    content     TEXT    NOT NULL CHECK (json_valid(content)),
    created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX exercises_deck ON exercises(deck_id);

CREATE TABLE tags (
    id    INTEGER PRIMARY KEY,
    name  TEXT NOT NULL UNIQUE COLLATE NOCASE
);

CREATE TABLE exercise_tags (
    exercise_id INTEGER NOT NULL REFERENCES exercises(id) ON DELETE CASCADE,
    tag_id      INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (exercise_id, tag_id)
) WITHOUT ROWID;

-- Current memory state of an exercise for the spaced-repetition scheduler.
CREATE TABLE review_states (
    exercise_id  INTEGER PRIMARY KEY REFERENCES exercises(id) ON DELETE CASCADE,
    stability    REAL    NOT NULL,
    difficulty   REAL    NOT NULL,
    due_at       INTEGER NOT NULL,
    last_review  INTEGER,
    reps         INTEGER NOT NULL DEFAULT 0,
    lapses       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX review_states_due ON review_states(due_at);

-- Every answer ever given: feeds statistics and scheduler optimization.
CREATE TABLE review_logs (
    id           INTEGER PRIMARY KEY,
    exercise_id  INTEGER NOT NULL REFERENCES exercises(id) ON DELETE CASCADE,
    reviewed_at  INTEGER NOT NULL,
    rating       INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 4),
    confidence   INTEGER CHECK (confidence BETWEEN 1 AND 3),
    duration_ms  INTEGER NOT NULL CHECK (duration_ms >= 0)
);
CREATE INDEX review_logs_exercise ON review_logs(exercise_id, reviewed_at);
