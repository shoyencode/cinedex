/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';
import { addCategory } from './categories';
import { addViewing, changeViewing } from './diary';
import type { Env } from './env';
import { testDatabase } from './test-db';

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

test('a form opened before the note was sent apart loses none when it saves scores', async () => {
  const { d1, rows } = testDatabase();
  d1.prepare("INSERT INTO members (id, display_name, role, created_at) VALUES ('a', 'Ada', 'member', 0)").bind().run();
  const env = { DB: d1, ORIGINS: 'https://example.test', TMDB_FIXTURES: '1' } as Env;
  const now = Date.parse('2026-06-01T12:00:00Z');
  const category = (await addCategory(d1, 'a', { name: 'Picture', genres: null }, now)).id;
  const viewing = { filmId: 900001, watchedOn: '2026-03-12' };
  const { id } = await addViewing(env, 'a', { ...viewing, rating: '4.5' }, now);
  const notes = () => rows('SELECT rating, hand_rating AS kept FROM diary_entries');

  // That form sent an empty note with scores, and no `handRating`.
  for (const score of ['2', '3']) {
    await changeViewing(env, 'a', id, { ...viewing, rating: '', scores: { [category]: score } }, now);
    expect(notes()).toEqual([{ rating: Number(score) * 2, kept: 9 }]);
  }
  // The current form says when there is no note to keep.
  await changeViewing(env, 'a', id, { ...viewing, rating: '', handRating: '', scores: { [category]: '3' } }, now);
  expect(notes()).toEqual([{ rating: 6, kept: null }]);
});
