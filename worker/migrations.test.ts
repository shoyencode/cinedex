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

test('the note kept aside is a new column only: every existing note stays as it was', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  const apply = (some: string[]) => {
    for (const file of some) db.exec(readFileSync(new URL(file, folder), 'utf8'));
  };
  const added = files.indexOf('0006_hand_rating.sql');
  apply(files.slice(0, added));
  db.exec(`INSERT INTO members VALUES ('m', 'Camille', 'owner', 1);
    INSERT INTO films (tmdb_id, title, fetched_at) VALUES (900001, 'Film', 1);
    INSERT INTO diary_entries VALUES ('a', 'm', 900001, '2026-03-12', 7, 'app', NULL, 1),
      ('b', 'm', 900001, NULL, NULL, 'app', NULL, 2), ('c', 'm', 900001, '2026-03-13', 4, 'app', NULL, 3);
    INSERT INTO reviews VALUES ('a', 'Mine.', 1);
    INSERT INTO categories VALUES ('k', 'm', 'Image', 'image', NULL, 1, NULL);
    INSERT INTO category_scores VALUES ('c', 'k', 4)`);
  const tables = ['members', 'films', 'reviews', 'categories', 'category_scores'];
  const columns = 'id, member_id, film_id, watched_on, rating, source, import_key, created_at';
  const rows = () => [
    ...tables.map((table) => db.prepare(`SELECT * FROM ${table}`).all()),
    db.prepare(`SELECT ${columns} FROM diary_entries`).all(),
  ];
  const kept = rows();

  apply([files[added] as string]);

  expect(rows()).toEqual(kept);
  expect(db.prepare('SELECT count(*) AS n FROM diary_entries WHERE hand_rating IS NULL').get()).toEqual({ n: 3 });
});
