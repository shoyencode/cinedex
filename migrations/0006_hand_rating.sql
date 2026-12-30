-- The note set by hand that category scores replace, in half-stars, to give it back when they are cleared.
-- NULL for a viewing with no score, whose `rating` is that note. Only a new column: nothing is rebuilt.
ALTER TABLE diary_entries ADD COLUMN hand_rating INTEGER CHECK (hand_rating BETWEEN 1 AND 10);
