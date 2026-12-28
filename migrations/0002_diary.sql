-- Films and the diary. Ratings are whole half-stars (1 to 10). Times are in milliseconds since 1970.
-- What comes from TMDB can be empty: it is cleared before it gets 6 months old, and the row stays for the diary.
-- `films` and `diary_entries` are parent tables: never rebuild them (see docs/LEARNINGS.md).
CREATE TABLE films (
  tmdb_id INTEGER PRIMARY KEY,
  title TEXT,
  original_title TEXT,
  release_date TEXT,
  poster_path TEXT,
  genre_ids TEXT,
  fetched_at INTEGER NOT NULL
);
CREATE INDEX films_fetched ON films (fetched_at);

-- watched_on may be empty for an imported viewing; the add form requires it. import_key makes an import harmless.
CREATE TABLE diary_entries (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
  film_id INTEGER NOT NULL REFERENCES films (tmdb_id),
  watched_on TEXT,
  rating INTEGER CHECK (rating BETWEEN 1 AND 10),
  source TEXT NOT NULL,
  import_key TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (member_id, import_key)
);
CREATE INDEX diary_entries_member ON diary_entries (member_id, watched_on);
CREATE INDEX diary_entries_film ON diary_entries (film_id);

CREATE TABLE reviews (
  entry_id TEXT PRIMARY KEY REFERENCES diary_entries (id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
