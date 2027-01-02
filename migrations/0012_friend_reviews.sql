-- Reviews kept for friends (issue #116). Their text has its own table: an older version of the application does not
-- know it, so a return to that version shows none of them. `reviews` only ever holds those for all members.
-- Only new tables and a new column: nothing is rebuilt.
CREATE TABLE friend_reviews (
  entry_id TEXT PRIMARY KEY REFERENCES diary_entries (id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- The films on which a member has kept a review for friends. It outlives that review, emptied or gone with its
-- viewing, so that an import never brings its text back for all members. Gone when they choose all members there.
CREATE TABLE films_kept_for_friends (
  member_id TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
  film_id INTEGER NOT NULL,
  PRIMARY KEY (member_id, film_id)
);

-- 1 for a viewing with a review kept for friends, as `reviewed` is for `reviews`. A mark of its own: the page of a
-- film never reads those of the members who are not friends.
ALTER TABLE diary_entries ADD COLUMN reviewed_for_friends INTEGER;
CREATE INDEX diary_entries_kept ON diary_entries (film_id, member_id, watched_on, created_at, id)
  WHERE reviewed_for_friends = 1;

CREATE TRIGGER friend_review_added AFTER INSERT ON friend_reviews
BEGIN
  UPDATE diary_entries SET reviewed_for_friends = 1 WHERE id = NEW.entry_id;
  INSERT INTO films_kept_for_friends (member_id, film_id) SELECT member_id, film_id FROM diary_entries e
    WHERE e.id = NEW.entry_id AND NOT EXISTS
      (SELECT 1 FROM films_kept_for_friends k WHERE k.member_id = e.member_id AND k.film_id = e.film_id);
END;
CREATE TRIGGER friend_review_removed AFTER DELETE ON friend_reviews
BEGIN
  UPDATE diary_entries SET reviewed_for_friends = NULL WHERE id = OLD.entry_id;
END;
