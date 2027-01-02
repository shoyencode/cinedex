// What no acceptance test reaches about the hearts on reviews (issue #112).
import { expect, test } from 'vitest';
import { exportAccount } from './auth/account';
import { changeViewing } from './diary';
import { setHeart } from './hearts';
import { testDatabase } from './test-db';

const now = Date.parse('2027-01-02');

async function setUp() {
  const db = testDatabase();
  const run = (sql: string) => db.d1.prepare(sql).run();
  await run(
    "INSERT INTO members (id, display_name, role, created_at) VALUES ('a', 'A', 'member', 0), ('b', 'B', 'member', 0)",
  );
  await run("INSERT INTO films (tmdb_id, title, fetched_at) VALUES (1, 'Film', 0)");
  await run("INSERT INTO diary_entries (id, member_id, film_id, source, created_at) VALUES ('e', 'a', 1, 'app', 0)");
  await run("INSERT INTO reviews (entry_id, body, updated_at) VALUES ('e', 'Words.', 0)");
  const env = { DB: db.d1 } as never;
  await setHeart(env, 'b', 'e', true, now);
  return { db, env, run };
}

const given = async (db: D1Database) => (await exportAccount(db, 'b')).heartsGiven;

test('a download does not say that a review closed since its heart is still there', async () => {
  const { db, env, run } = await setUp();
  expect(await given(db.d1)).toEqual([{ filmId: 1, title: 'Film', givenOn: '2027-01-02' }]);

  await run("DELETE FROM reviews WHERE entry_id = 'e'");
  await run("INSERT INTO friend_reviews (entry_id, body, updated_at) VALUES ('e', 'Words.', 1)");

  expect(await given(db.d1)).toEqual([]);
  await expect(setHeart(env, 'b', 'e', false, now)).rejects.toMatchObject({ status: 404 });
  // The heart is kept, and counts again for who may read.
  expect(db.rows('SELECT member_id FROM hearts')).toEqual([{ member_id: 'b' }]);
});

test('a heart left by a version that does not know hearts counts only while there is a review', async () => {
  const { db, run } = await setUp();
  await run("DELETE FROM reviews WHERE entry_id = 'e'");

  expect(await given(db.d1)).toEqual([]);
  expect((await exportAccount(db.d1, 'a')).diary).toMatchObject([{ hearts: null }]);

  // Written again, on the new version: it is another review.
  const written = { watchedOn: '', rating: '', review: 'Other words.' };
  await changeViewing({ DB: db.d1 } as never, 'a', 'e', written, now);

  expect(db.rows('SELECT * FROM hearts')).toEqual([]);
});
