import { expect, test } from 'vitest';
import { cardsOf } from './cards';
import { testDatabase } from './test-db';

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
