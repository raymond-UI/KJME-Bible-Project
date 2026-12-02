-- People who asked to review, from "Become a reviewer" on kjmebible.com. Raymond adds them as helpers or lets them go.

CREATE TABLE applicants (
  email TEXT PRIMARY KEY,          -- lower case
  name TEXT NOT NULL,
  profile TEXT NOT NULL,           -- a link to their Facebook, LinkedIn or similar profile
  ip TEXT NOT NULL,                -- a hash of their address and the day, only to limit repeat requests
  asked_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting',  -- waiting | added | dismissed
  settled_at TEXT
);
CREATE INDEX applicants_ip ON applicants (ip, asked_at);
