/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';

const folder = new URL('../migrations/', import.meta.url);
const files = readdirSync(folder).sort();

test('the rating categories leave every existing row as it was', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  const apply = (from: number, to: number) => {
    for (const file of files.slice(from, to)) db.exec(readFileSync(new URL(file, folder), 'utf8'));
  };
  const before = files.indexOf('0003_categories.sql');
  apply(0, before);
  db.exec(`INSERT INTO members VALUES ('m', 'Camille', 'owner', 1);
    INSERT INTO films (tmdb_id, title, fetched_at) VALUES (900001, 'Film', 1);
    INSERT INTO diary_entries VALUES ('a', 'm', 900001, '2026-03-12', 7, 'app', NULL, 1),
      ('b', 'm', 900001, NULL, NULL, 'app', NULL, 2);
    INSERT INTO reviews VALUES ('a', 'Mine.', 1)`);
  const rows = () =>
    ['members', 'films', 'diary_entries', 'reviews'].map((table) => db.prepare(`SELECT * FROM ${table}`).all());
  const kept = rows();

  apply(before, before + 1);

  expect(rows()).toEqual(kept);
  expect(db.prepare('SELECT * FROM category_scores').all()).toEqual([]);
});

test('the number of votes leaves every existing film, rating and review as it was', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  const before = files.indexOf('0007_film_votes.sql');
  for (const file of files.slice(0, before)) db.exec(readFileSync(new URL(file, folder), 'utf8'));
  db.exec(`INSERT INTO members (id, display_name, role, created_at) VALUES ('m', 'Camille', 'owner', 1);
    INSERT INTO films (tmdb_id, title, fetched_at) VALUES (900001, 'Film', 1);
    INSERT INTO diary_entries (id, member_id, film_id, watched_on, rating, source, created_at)
      VALUES ('a', 'm', 900001, '2026-03-12', 7, 'app', 1);
    INSERT INTO reviews VALUES ('a', 'Mine.', 1)`);
  const rows = () => ['diary_entries', 'reviews'].map((table) => db.prepare(`SELECT * FROM ${table}`).all());
  const films = db.prepare('SELECT * FROM films').all();
  const kept = rows();

  db.exec(readFileSync(new URL('0007_film_votes.sql', folder), 'utf8'));

  expect(rows()).toEqual(kept);
  expect(db.prepare('SELECT * FROM films').all()).toEqual(films.map((film) => ({ ...film, vote_count: null })));
});

test('the averages come on top of the watchlist, count the ratings already there and change nothing else', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  const before = files.indexOf('0009_film_average.sql');
  expect(files[before - 1]).toBe('0008_watchlist.sql');
  for (const file of files.slice(0, before)) db.exec(readFileSync(new URL(file, folder), 'utf8'));
  // Film 1 has two ratings of Camille, one of Sacha and one of a test account. Film 2 is only to see.
  db.exec(`INSERT INTO members (id, display_name, role, created_at, test_until) VALUES
      ('m', 'Camille', 'owner', 1, NULL), ('n', 'Sacha', 'member', 1, NULL), ('t', 'Test 1', 'member', 1, 5);
    INSERT INTO films (tmdb_id, title, vote_count, fetched_at) VALUES (1, 'Film', 60, 1), (2, 'To see', 70, 1);
    INSERT INTO diary_entries (id, member_id, film_id, watched_on, rating, source, created_at) VALUES
      ('a', 'm', 1, '2026-03-12', 7, 'app', 1), ('b', 'm', 1, NULL, 10, 'letterboxd', 1),
      ('c', 'n', 1, NULL, 5, 'app', 1), ('d', 't', 1, NULL, 1, 'app', 1), ('e', 'n', 2, NULL, NULL, 'app', 1);
    INSERT INTO reviews VALUES ('a', 'Mine.', 1);
    INSERT INTO watchlist VALUES ('m', 2, 1)`);
  const rows = (table: string) => db.prepare(`SELECT * FROM ${table}`).all();
  const others = () => ['members', 'diary_entries', 'reviews', 'watchlist'].map(rows);
  const films = rows('films');
  const kept = others();

  db.exec(readFileSync(new URL('0009_film_average.sql', folder), 'utf8'));

  expect(others()).toEqual(kept);
  expect(rows('films')).toEqual(films.map((film) => ({ ...film, vote_average: null })));
  // One voice for the two ratings of Camille, and none for the test account.
  expect(rows('film_ratings')).toEqual([{ film_id: 1, raters: 2, average: 6.75 }]);
});

test('the mark of the reviews comes on top of a filled database and changes nothing else', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  const before = files.indexOf('0010_reviewed.sql');
  expect(files.slice(before - 2, before)).toEqual(['0008_watchlist.sql', '0009_film_average.sql']);
  for (const file of files.slice(0, before)) db.exec(readFileSync(new URL(file, folder), 'utf8'));
  db.exec(`INSERT INTO members (id, display_name, role, created_at) VALUES
      ('m', 'Camille', 'owner', 1), ('n', 'Sacha', 'member', 1);
    INSERT INTO films (tmdb_id, title, vote_count, vote_average, fetched_at) VALUES
      (1, 'Film', 60, 7.5, 1), (2, 'To see', 70, 6, 1);
    INSERT INTO diary_entries (id, member_id, film_id, watched_on, rating, source, created_at) VALUES
      ('a', 'm', 1, '2026-03-12', 7, 'app', 1), ('b', 'm', 1, NULL, 10, 'letterboxd', 1),
      ('c', 'n', 1, NULL, NULL, 'app', 1);
    INSERT INTO reviews VALUES ('a', 'Mine.', 1), ('c', 'Without a note.', 1);
    INSERT INTO watchlist VALUES ('n', 2, 1)`);
  const rows = (table: string) => db.prepare(`SELECT * FROM ${table}`).all();
  const others = () => ['members', 'films', 'reviews', 'watchlist', 'film_ratings'].map(rows);
  const entries = rows('diary_entries');
  const kept = others();

  db.exec(readFileSync(new URL('0010_reviewed.sql', folder), 'utf8'));

  expect(others()).toEqual(kept);
  expect(rows('diary_entries')).toEqual(entries.map((entry) => ({ ...entry, reviewed: entry.id === 'b' ? null : 1 })));
});
