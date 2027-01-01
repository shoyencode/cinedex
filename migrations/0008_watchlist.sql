-- The films a member wants to see (issue #40). Only a new table: nothing existing is rebuilt.
CREATE TABLE watchlist (
  member_id TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
  film_id INTEGER NOT NULL REFERENCES films (tmdb_id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (member_id, film_id)
);
