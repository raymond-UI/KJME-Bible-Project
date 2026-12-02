-- Helpers, the cards they answer, their answers, and who is looking at what.

CREATE TABLE helpers (
  email TEXT PRIMARY KEY,          -- lower case
  name TEXT NOT NULL,              -- first name, shown on rulings
  added_at TEXT NOT NULL,
  removed_at TEXT                  -- set when removed; their answers stay
);

CREATE TABLE cards (
  id TEXT PRIMARY KEY,
  book TEXT NOT NULL,
  run TEXT NOT NULL,
  kind TEXT NOT NULL,
  seq INTEGER NOT NULL,
  practice INTEGER NOT NULL DEFAULT 0,
  body TEXT NOT NULL,              -- the Card as uploaded, JSON
  status TEXT NOT NULL DEFAULT 'open',   -- open | decided | hard | applied | closed
  outcome TEXT,                    -- JSON: each spot's outcome once the card is no longer open
  decided_at TEXT,
  applied_at TEXT,
  uploaded_at TEXT NOT NULL
);
CREATE INDEX cards_queue ON cards (status, practice, book, seq);

CREATE TABLE answers (
  card_id TEXT NOT NULL,
  spot TEXT NOT NULL,
  email TEXT NOT NULL,
  value TEXT NOT NULL,             -- JSON: {"w": "..."|null} or {"unsure": true}
  reason TEXT,
  at TEXT NOT NULL,
  PRIMARY KEY (card_id, spot, email)
);
CREATE INDEX answers_by_helper ON answers (email, at);

-- A card handed to a helper. It stays theirs for a day, then goes back to the pool.
CREATE TABLE leases (
  card_id TEXT NOT NULL,
  email TEXT NOT NULL,
  until TEXT NOT NULL,
  PRIMARY KEY (card_id, email)
);
