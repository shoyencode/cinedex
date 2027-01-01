import { expect, test } from 'vitest';
import { cardsOf } from './cards';
import { deleteMember } from './data/account';
import { saveFilm } from './data/diary';
import { addViewing, changeViewing, removeViewing } from './diary';
import type { Env } from './env';
import { testDatabase } from './test-db';
import { filmFromTmdb } from './tmdb';

test('a collection holds only the cards of its member, with the note that is shown', async () => {
  const db = testDatabase();
  const run = (sql: string) => db.d1.prepare(sql).run();
  await run(
    `INSERT INTO members (id, display_name, role, created_at) VALUES ('a', 'Camille', 'owner', 1), ('b', 'Sacha', 'member', 1)`,
  );
  for (const id of [1, 2, 3, 4])
    await run(`INSERT INTO films (tmdb_id, title, fetched_at) VALUES (${id}, 'F${id}', 1)`);
  // Film 3 has a note from one member and a review from the other. Film 4 only keeps a note aside, not shown.
  await run(`INSERT INTO diary_entries (id, member_id, film_id, rating, hand_rating, source, created_at) VALUES
    ('a1', 'a', 1, 8, NULL, 'app', 1), ('b2', 'b', 2, 8, NULL, 'app', 1),
    ('a3', 'a', 3, 8, NULL, 'app', 1), ('b3', 'b', 3, NULL, NULL, 'app', 1),
    ('a4', 'a', 4, NULL, 6, 'app', 1)`);
  await run(`INSERT INTO reviews VALUES ('a1', 'x', 1), ('b2', 'x', 1), ('b3', 'x', 1), ('a4', 'x', 1)`);

  const films = async (member: string) => (await cardsOf(db.d1, member)).map((card) => card.id);
  expect(await films('a')).toEqual([1]);
  expect(await films('b')).toEqual([2]);
});

test('a test account, which nobody sees, is not one of the 20 members who decide a rarity', async () => {
  const db = testDatabase();
  const member = db.d1.prepare(
    "INSERT INTO members (id, display_name, role, created_at, test_until) VALUES (?1, ?1, 'member', 1, ?2)",
  );
  const viewing = db.d1.prepare(
    "INSERT INTO diary_entries (id, member_id, film_id, rating, source, created_at) VALUES (?1, ?1, 1, 10, 'app', 1)",
  );
  await db.d1.prepare("INSERT INTO films (tmdb_id, title, fetched_at) VALUES (1, 'F', 1)").run();
  const rate = async (id: string, testUntil: number | null) => {
    await member.bind(id, testUntil).run();
    await viewing.bind(id).run();
  };
  for (let index = 1; index <= 19; index += 1) await rate(`m${index}`, null);
  await rate('test', 5);
  await db.d1.prepare("INSERT INTO reviews VALUES ('m1', 'x', 1)").run();
  const rarity = async () => (await cardsOf(db.d1, 'm1'))[0]?.rarity;

  expect(await rarity()).toBeNull();
  await rate('m20', null);
  expect(await rarity()).toBe('very-rare');
});

test('the average of the members follows each rating added, changed or deleted, and a deleted account', async () => {
  const db = testDatabase();
  const env = { DB: db.d1, TMDB_FIXTURES: '1' } as Env;
  const now = Date.parse('2026-12-30');
  const members = "('a', 'A', 'owner', 1), ('b', 'B', 'member', 1), ('c', 'C', 'member', 1)";
  await db.d1.prepare(`INSERT INTO members (id, display_name, role, created_at) VALUES ${members}`).run();
  const form = (rating: string) => ({ filmId: 900001, watchedOn: '2026-03-12', rating, review: '' });
  const ours = () => db.rows('SELECT raters, raters_average AS average FROM films WHERE tmdb_id = 900001')[0];

  const first = await addViewing(env, 'a', form('5'), now);
  expect(ours()).toEqual({ raters: 1, average: 10 });
  const again = await addViewing(env, 'a', form('3'), now);
  await addViewing(env, 'b', form('1'), now);
  // A voice each: 8 for the two viewings of one, 2 for the other.
  expect(ours()).toEqual({ raters: 2, average: 5 });
  const unrated = await addViewing(env, 'c', form(''), now);
  expect(ours()).toEqual({ raters: 2, average: 5 });

  await changeViewing(env, 'c', unrated.id, form('4'), now);
  expect(ours()).toEqual({ raters: 3, average: 6 });
  await changeViewing(env, 'c', unrated.id, form(''), now);
  await changeViewing(env, 'a', first.id, form('4'), now);
  expect(ours()).toEqual({ raters: 2, average: 4.5 });
  // Renewed by the hourly task, the film keeps them.
  await saveFilm(db.d1, await filmFromTmdb(env, 900001), now);
  await removeViewing(env, 'a', again.id);
  expect(ours()).toEqual({ raters: 2, average: 5 });

  expect(await deleteMember(db.d1, 'b')).toBe(true);
  expect(ours()).toEqual({ raters: 1, average: 8 });
  await removeViewing(env, 'a', first.id);
  expect(ours()).toEqual({ raters: 0, average: null });
});
