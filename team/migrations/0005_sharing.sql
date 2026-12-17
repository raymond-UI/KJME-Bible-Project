-- Whether a helper sees the Share button after sending an answer. Everyone does until Raymond turns it off on the Team page.
ALTER TABLE helpers ADD COLUMN can_share INTEGER NOT NULL DEFAULT 1;
