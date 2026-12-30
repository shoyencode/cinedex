-- Personal rating categories and their scores (whole half-stars, 1 to 10). Only new tables: nothing is rebuilt.
-- `genre_ids` is a JSON list of TMDB genres, NULL for all of them. A deleted category stays, marked, so that the
-- viewings already scored with it keep their score. `name_key` is the name in lower case.
CREATE TABLE categories (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  genre_ids TEXT,
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX categories_member ON categories (member_id, created_at);
CREATE UNIQUE INDEX categories_name ON categories (member_id, name_key) WHERE deleted_at IS NULL;

CREATE TABLE category_scores (
  entry_id TEXT NOT NULL REFERENCES diary_entries (id) ON DELETE CASCADE,
  category_id TEXT NOT NULL REFERENCES categories (id) ON DELETE CASCADE,
  score INTEGER NOT NULL CHECK (score BETWEEN 1 AND 10),
  PRIMARY KEY (entry_id, category_id)
);
CREATE INDEX category_scores_category ON category_scores (category_id);
