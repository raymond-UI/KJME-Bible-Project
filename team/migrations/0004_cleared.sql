-- A helper whose practice answers fell short of the bar waits until Raymond lets them in; this records when he did.
ALTER TABLE helpers ADD COLUMN cleared_at TEXT;
