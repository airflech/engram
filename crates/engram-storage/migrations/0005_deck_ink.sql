-- Colour of a topic. NULL: the learner has not chosen one, so it follows from the id.
ALTER TABLE decks ADD COLUMN ink TEXT
    CHECK (ink IN ('blue', 'red', 'green', 'violet', 'amber'));
