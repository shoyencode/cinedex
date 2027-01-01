-- Friends and friend requests (issue #115). Only a new table: nothing existing is rebuilt.
-- One row for each pair of members, the smaller id first, so that two requests that cross cannot make two friendships.
-- A request until `accepted_at` is set.
CREATE TABLE friendships (
  low_id TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
  high_id TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
  asked_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  accepted_at INTEGER,
  PRIMARY KEY (low_id, high_id),
  CHECK (low_id < high_id),
  CHECK (asked_by IN (low_id, high_id))
);
-- The primary key finds the pairs by their first member, this index by their second.
CREATE INDEX friendships_high ON friendships (high_id);
