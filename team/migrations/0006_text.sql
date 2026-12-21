-- Each book's draft text, chapter by chapter, so helpers can read a whole chapter and answer what's open in it.
CREATE TABLE chapters (
  book TEXT NOT NULL,
  ch INTEGER NOT NULL,
  verses TEXT NOT NULL,            -- JSON: [[verse number, text], ...]
  PRIMARY KEY (book, ch)
);
