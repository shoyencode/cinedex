-- 1 for a viewing that has a review, empty otherwise: the page of a film finds its latest reviews without reading every
-- rating of that film. Only a new column in `diary_entries`, which is never rebuilt.
ALTER TABLE diary_entries ADD COLUMN reviewed INTEGER;
UPDATE diary_entries SET reviewed = 1 WHERE id IN (SELECT entry_id FROM reviews);
CREATE INDEX diary_entries_reviewed ON diary_entries (film_id, watched_on, created_at) WHERE reviewed = 1;

-- Whatever writes or deletes a review, the diary or an import, the viewing follows. BEGIN stays in capitals: D1 online
-- refuses it otherwise (see docs/LEARNINGS.md).
CREATE TRIGGER review_added AFTER INSERT ON reviews
BEGIN
  UPDATE diary_entries SET reviewed = 1 WHERE id = NEW.entry_id;
END;
CREATE TRIGGER review_removed AFTER DELETE ON reviews
BEGIN
  UPDATE diary_entries SET reviewed = NULL WHERE id = OLD.entry_id;
END;
