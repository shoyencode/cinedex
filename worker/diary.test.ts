import { expect, test } from 'vitest';
import { addViewing, changeViewing, diaryOf, ownViewing, removeViewing } from './diary';
import type { Env } from './env';
import { filmLife, filmLimit, keepFilms, refreshOldest } from './films';
import { testDatabase } from './test-db';

const now = Date.parse('2026-06-01T12:00:00Z');
const filmId = 900001;
const viewing = { filmId, watchedOn: '2026-03-12', rating: '3,5', review: 'Mine.' };

function setUp() {
  const db = testDatabase();
  for (const id of ['author', 'other'])
    db.d1
      .prepare("INSERT INTO members (id, display_name, role, created_at) VALUES (?, ?, 'member', 0)")
      .bind(id, id)
      .run();
  return { db, env: { DB: db.d1, TMDB_FIXTURES: '1' } as Env };
}

test('keeps a viewing with its rating in half-stars', async () => {
  const { db, env } = setUp();
  await addViewing(env, 'author', viewing, now);
  expect(db.rows('SELECT rating FROM diary_entries')).toEqual([{ rating: 7 }]);
  expect(await diaryOf(env, 'author', 'author', now)).toMatchObject([{ rating: 3.5, review: 'Mine.' }]);
  expect(await diaryOf(env, 'other', 'other', now)).toEqual([]);
});

test('only the author changes or deletes a viewing', async () => {
  const { db, env } = setUp();
  const { id } = await addViewing(env, 'author', viewing, now);
  const refused = { status: 404 };
  await expect(ownViewing(env, 'other', id)).rejects.toMatchObject(refused);
  await expect(changeViewing(env, 'other', id, { ...viewing, review: 'Theirs.' }, now)).rejects.toMatchObject(refused);
  await expect(removeViewing(env, 'other', id)).rejects.toMatchObject(refused);
  expect(await diaryOf(env, 'author', 'author', now)).toMatchObject([{ review: 'Mine.' }]);

  await changeViewing(env, 'author', id, { watchedOn: '2026-04-01', rating: '', review: '' }, now);
  expect(await diaryOf(env, 'author', 'author', now)).toMatchObject([
    { watchedOn: '2026-04-01', rating: null, review: '' },
  ]);
  await removeViewing(env, 'author', id);
  expect(db.rows('SELECT * FROM diary_entries')).toEqual([]);
});

test.each([
  [{ rating: '3.7' }, 'rating'],
  [{ rating: '0' }, 'rating'],
  [{ rating: '5.5' }, 'rating'],
  [{ watchedOn: '' }, 'date'],
  [{ watchedOn: '2026-02-30' }, 'date'],
  [{ watchedOn: '2026-06-04' }, 'date'],
  [{ review: 'a'.repeat(5001) }, 'review'],
  [{ filmId: '1' }, 'film'],
])('refuses %o and writes nothing', async (change, code) => {
  const { db, env } = setUp();
  await expect(addViewing(env, 'author', { ...viewing, ...change }, now)).rejects.toMatchObject({ code });
  expect(db.rows('SELECT * FROM diary_entries')).toEqual([]);
});

test('fetches a film again after 5 months, and keeps it if TMDB cannot be asked', async () => {
  const { db, env } = setUp();
  await addViewing(env, 'author', viewing, now);
  db.d1.prepare("UPDATE films SET title = 'Old title'").run();
  const title = async (who: Env, at: number) => (await diaryOf(who, 'author', 'author', at))[0]?.film.title;

  expect(await title(env, now + filmLife - 1)).toBe('Old title');
  expect(await title({ DB: db.d1 } as Env, now + filmLife + 1)).toBe('Old title');
  expect(await title(env, now + filmLife + 1)).toBe('Le Phare de papier');
  expect(await diaryOf(env, 'author', 'author', now)).toHaveLength(1);
});

test('goes on refreshing when TMDB has removed a film', async () => {
  const { db, env } = setUp();
  await addViewing(env, 'author', viewing, now);
  db.d1.prepare("INSERT INTO films (tmdb_id, title, fetched_at) VALUES (1, 'Gone', 0)").run();
  db.d1.prepare('UPDATE films SET title = ?, fetched_at = 1 WHERE tmdb_id = ?').bind('Old title', filmId).run();
  await refreshOldest(env, now + filmLife);
  expect(db.rows('SELECT title FROM films ORDER BY tmdb_id')).toEqual([
    { title: null },
    { title: 'Le Phare de papier' },
  ]);
});

test('the hourly task clears a film it cannot fetch before 6 months, and the diary keeps its entry', async () => {
  const { db, env } = setUp();
  await addViewing(env, 'author', viewing, now);
  const down = { DB: db.d1 } as Env;
  const fromTmdb = [
    'title',
    'original_title',
    'release_date',
    'poster_path',
    'genre_ids',
    'vote_count',
    'vote_average',
  ];
  const stored = () => db.rows(`SELECT ${fromTmdb.join(', ')} FROM films`)[0];
  const empty = Object.fromEntries(fromTmdb.map((column) => [column, null]));

  await keepFilms(down, now + filmLimit);
  expect(stored()).not.toEqual(empty);
  await keepFilms(down, now + filmLimit + 1);
  expect(stored()).toEqual(empty);
  expect(await diaryOf(down, 'author', 'author', now + filmLimit + 1)).toMatchObject([
    { film: { title: 'Film indisponible pour le moment', poster: null }, rating: 3.5, review: 'Mine.' },
  ]);
  expect(await diaryOf(env, 'author', 'author', now + filmLimit + 1)).toMatchObject([
    { film: { title: 'Le Phare de papier' } },
  ]);
});

test('the hourly task refreshes old films without anyone visiting', async () => {
  const { db, env } = setUp();
  await addViewing(env, 'author', viewing, now);
  await keepFilms(env, now + filmLife + 1);
  expect(db.rows('SELECT fetched_at FROM films')).toEqual([{ fetched_at: now + filmLife + 1 }]);
});
