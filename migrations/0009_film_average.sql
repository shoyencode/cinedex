-- TMDB's average rating of a film, out of 10, for the rarity of its card. Only a new column: `films` is never rebuilt.
ALTER TABLE films ADD COLUMN vote_average REAL;
