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
