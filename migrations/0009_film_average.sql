-- What decides the rarity of a card, both out of 10: the average of TMDB, and that of the members. Only a new column in
-- `films`, which is never rebuilt.
ALTER TABLE films ADD COLUMN vote_average REAL;

-- Replaces the index on the film alone: the ratings of a film are then read without opening each viewing.
DROP INDEX diary_entries_film;
CREATE INDEX diary_entries_film ON diary_entries (film_id, member_id, rating);

-- One row for each member who rated a film. A test account, which nobody sees, has none.
CREATE VIEW film_voices AS SELECT film_id, AVG(rating) AS average FROM diary_entries
  WHERE rating IS NOT NULL AND member_id NOT IN (SELECT id FROM members WHERE test_until IS NOT NULL)
  GROUP BY film_id, member_id;

-- How many members have rated a film, and the average of their own averages. No row for a film that nobody rated.
CREATE TABLE film_ratings (
  film_id INTEGER PRIMARY KEY REFERENCES films (tmdb_id),
  raters INTEGER NOT NULL,
  average REAL NOT NULL
);
INSERT INTO film_ratings SELECT film_id, COUNT(*), AVG(average) FROM film_voices GROUP BY film_id;

-- Whatever writes a rating, the diary, an import or the deletion of an account, the film follows. BEGIN stays in
-- capitals: D1 online refuses it otherwise (see docs/LEARNINGS.md).
CREATE TRIGGER rating_added AFTER INSERT ON diary_entries WHEN NEW.rating IS NOT NULL
BEGIN
  DELETE FROM film_ratings WHERE film_id = NEW.film_id;
  INSERT INTO film_ratings SELECT film_id, COUNT(*), AVG(average) FROM film_voices
    WHERE film_id = NEW.film_id GROUP BY film_id;
END;
CREATE TRIGGER rating_changed AFTER UPDATE OF rating ON diary_entries WHEN NEW.rating IS NOT OLD.rating
BEGIN
  DELETE FROM film_ratings WHERE film_id = NEW.film_id;
  INSERT INTO film_ratings SELECT film_id, COUNT(*), AVG(average) FROM film_voices
    WHERE film_id = NEW.film_id GROUP BY film_id;
END;
CREATE TRIGGER rating_removed AFTER DELETE ON diary_entries WHEN OLD.rating IS NOT NULL
BEGIN
  DELETE FROM film_ratings WHERE film_id = OLD.film_id;
  INSERT INTO film_ratings SELECT film_id, COUNT(*), AVG(average) FROM film_voices
    WHERE film_id = OLD.film_id GROUP BY film_id;
END;
