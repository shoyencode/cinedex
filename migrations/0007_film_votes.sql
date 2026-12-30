-- The number of TMDB votes of a film, for the rarity of its card. Only a new column: `films` is never rebuilt.
ALTER TABLE films ADD COLUMN vote_count INTEGER;
