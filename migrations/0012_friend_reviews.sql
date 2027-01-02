-- Reviews kept for friends (issue #116). Their text has its own table: an older version of the application does not
-- know it, so a return to that version shows none of them. `reviews` only ever holds those for all members.
-- Only a new table and a new column: nothing is rebuilt.
CREATE TABLE friend_reviews (
  entry_id TEXT PRIMARY KEY REFERENCES diary_entries (id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- 1 for a viewing with a review kept for friends, as `reviewed` is for `reviews`. A mark of its own: the page of a
-- film never reads those of the members who are not friends.
ALTER TABLE diary_entries ADD COLUMN reviewed_for_friends INTEGER;
CREATE INDEX diary_entries_kept ON diary_entries (film_id, member_id, watched_on, created_at, id)
  WHERE reviewed_for_friends = 1;

CREATE TRIGGER friend_review_added AFTER INSERT ON friend_reviews
BEGIN
  UPDATE diary_entries SET reviewed_for_friends = 1 WHERE id = NEW.entry_id;
END;
CREATE TRIGGER friend_review_removed AFTER DELETE ON friend_reviews
BEGIN
  UPDATE diary_entries SET reviewed_for_friends = NULL WHERE id = OLD.entry_id;
END;
