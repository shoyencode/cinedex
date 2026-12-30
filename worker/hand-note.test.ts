/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';

const folder = new URL('../migrations/', import.meta.url);
const files = readdirSync(folder).sort();

test('the note kept aside is a new column only: every existing note stays as it was', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  const apply = (some: string[]) => {
    for (const file of some) db.exec(readFileSync(new URL(file, folder), 'utf8'));
  };
  const added = files.indexOf('0006_hand_rating.sql');
  apply(files.slice(0, added));
  const columns = 'id, member_id, film_id, watched_on, rating, source, import_key, created_at';
  db.exec(`INSERT INTO members (id, display_name, role, created_at) VALUES ('m', 'Camille', 'owner', 1);
    INSERT INTO films (tmdb_id, title, fetched_at) VALUES (900001, 'Film', 1);
    INSERT INTO diary_entries (${columns}) VALUES ('a', 'm', 900001, '2026-03-12', 7, 'app', NULL, 1),
      ('b', 'm', 900001, NULL, NULL, 'app', NULL, 2), ('c', 'm', 900001, '2026-03-13', 4, 'app', NULL, 3);
    INSERT INTO reviews VALUES ('a', 'Mine.', 1);
    INSERT INTO categories VALUES ('k', 'm', 'Image', 'image', NULL, 1, NULL);
    INSERT INTO category_scores VALUES ('c', 'k', 4)`);
  const tables = ['members', 'films', 'reviews', 'categories', 'category_scores'];
  const rows = () => [
    ...tables.map((table) => db.prepare(`SELECT * FROM ${table}`).all()),
    db.prepare(`SELECT ${columns} FROM diary_entries`).all(),
  ];
  const kept = rows();

  apply([files[added] as string]);

  expect(rows()).toEqual(kept);
  expect(db.prepare('SELECT count(*) AS n FROM diary_entries WHERE hand_rating IS NULL').get()).toEqual({ n: 3 });
});
