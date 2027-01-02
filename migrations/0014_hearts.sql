-- Hearts on reviews (issue #112): one row for each viewing and member who gave one. Linked to the viewing and not to
-- the review, whose text moves to another table when its author changes who reads it. Only a new table.
CREATE TABLE hearts (
  entry_id TEXT NOT NULL REFERENCES diary_entries (id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (entry_id, member_id)
);
-- The hearts a member gave: for their download, and gone with their account.
CREATE INDEX hearts_member ON hearts (member_id);
