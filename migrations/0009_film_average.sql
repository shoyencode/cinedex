-- What decides the rarity of a card, both out of 10: the average of TMDB, and that of the members. Only new columns:
-- `films` is never rebuilt.
ALTER TABLE films ADD COLUMN vote_average REAL;
-- How many members have rated the film, and the average of their own averages.
ALTER TABLE films ADD COLUMN raters INTEGER NOT NULL DEFAULT 0;
ALTER TABLE films ADD COLUMN raters_average REAL;

-- Replaces the index on the film alone: the ratings of a film are then read without opening each viewing.
DROP INDEX diary_entries_film;
CREATE INDEX diary_entries_film ON diary_entries (film_id, member_id, rating);

-- One row for each member who rated a film. A test account, which nobody sees, has none.
CREATE VIEW film_voices AS SELECT film_id, AVG(rating) AS average FROM diary_entries
  WHERE rating IS NOT NULL AND member_id NOT IN (SELECT id FROM members WHERE test_until IS NOT NULL)
  GROUP BY film_id, member_id;

UPDATE films SET (raters, raters_average) =
  (SELECT COUNT(*), AVG(average) FROM film_voices WHERE film_id = films.tmdb_id);

-- Whatever writes a rating, the diary, an import or the deletion of an account, the film follows. BEGIN stays in
-- capitals: D1 online refuses it otherwise (see docs/LEARNINGS.md).
CREATE TRIGGER rating_added AFTER INSERT ON diary_entries WHEN NEW.rating IS NOT NULL
BEGIN
  UPDATE films SET (raters, raters_average) =
    (SELECT COUNT(*), AVG(average) FROM film_voices WHERE film_id = NEW.film_id) WHERE tmdb_id = NEW.film_id;
END;
CREATE TRIGGER rating_changed AFTER UPDATE OF rating ON diary_entries WHEN NEW.rating IS NOT OLD.rating
BEGIN
  UPDATE films SET (raters, raters_average) =
    (SELECT COUNT(*), AVG(average) FROM film_voices WHERE film_id = NEW.film_id) WHERE tmdb_id = NEW.film_id;
END;
CREATE TRIGGER rating_removed AFTER DELETE ON diary_entries WHEN OLD.rating IS NOT NULL
BEGIN
  UPDATE films SET (raters, raters_average) =
    (SELECT COUNT(*), AVG(average) FROM film_voices WHERE film_id = OLD.film_id) WHERE tmdb_id = OLD.film_id;
END;
