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

test.each([
  ['0007_film_votes.sql', { vote_count: null }],
  ['0009_film_average.sql', { vote_average: null }],
])('%s leaves every existing film, rating and review as it was', (file, added) => {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  const before = files.indexOf(file);
  for (const earlier of files.slice(0, before)) db.exec(readFileSync(new URL(earlier, folder), 'utf8'));
  db.exec(`INSERT INTO members (id, display_name, role, created_at, test_until) VALUES ('m', 'Camille', 'owner', 1, NULL),
      ('n', 'Sacha', 'member', 1, NULL), ('t', 'Test 1', 'member', 1, 5);
    INSERT INTO films (tmdb_id, title, fetched_at) VALUES (900001, 'Film', 1);
    INSERT INTO diary_entries (id, member_id, film_id, watched_on, rating, source, created_at)
      VALUES ('a', 'm', 900001, '2026-03-12', 7, 'app', 1), ('b', 'm', 900001, NULL, 10, 'app', 1),
        ('c', 'n', 900001, NULL, 5, 'app', 1), ('d', 't', 900001, NULL, 1, 'app', 1);
    INSERT INTO reviews VALUES ('a', 'Mine.', 1)`);
  const rows = () => ['diary_entries', 'reviews'].map((table) => db.prepare(`SELECT * FROM ${table}`).all());
  const films = db.prepare('SELECT * FROM films').all();
  const kept = rows();

  db.exec(readFileSync(new URL(file, folder), 'utf8'));

  expect(rows()).toEqual(kept);
  expect(db.prepare('SELECT * FROM films').all()).toEqual(films.map((film) => ({ ...film, ...added })));
  // The ratings already there are counted, one voice for both of Camille, and none for the test account.
  if (file === '0009_film_average.sql')
    expect(db.prepare('SELECT * FROM film_ratings').all()).toEqual([{ film_id: 900001, raters: 2, average: 6.75 }]);
});
