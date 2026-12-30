import { expect, test } from 'vitest';
import { respond } from './api';
import { addCategory, removeCategory } from './categories';
import { addViewing } from './diary';
import type { Env } from './env';
import { profile } from './members';
import { testDatabase } from './test-db';

const origin = 'https://example.test';
const now = Date.parse('2026-06-01T12:00:00Z');

/** A member with a category, and a viewing scored with it. */
async function setUp() {
  const db = testDatabase();
  db.d1
    .prepare("INSERT INTO members (id, display_name, role, created_at) VALUES ('a', 'Ada', 'member', 0)")
    .bind()
    .run();
  const env = { DB: db.d1, ORIGINS: origin, TMDB_FIXTURES: '1' } as Env;
  const category = (await addCategory(env.DB, 'a', { name: 'Picture', genres: null }, now)).id;
  const viewing = { filmId: 900001, watchedOn: '2026-03-12', scores: { [category]: '4' } };
  const entry = (await addViewing(env, 'a', viewing, now)).id;
  return { db, env, category, entry };
}

test('gives a visitor no category and no score, on any address that holds them', async () => {
  const { db, env, category, entry } = await setUp();
  const rows = () => [db.rows('SELECT * FROM categories'), db.rows('SELECT * FROM category_scores')];
  const before = rows();
  const reads = ['categories', 'films/900001', `entries/${entry}`, 'diary', 'members/a', 'export'];
  const writes = [
    'categories',
    `categories/${category}`,
    `categories/${category}/delete`,
    'entries',
    `entries/${entry}`,
  ];
  const requests = [
    ...reads.map((path) => new Request(`${origin}/api/${path}`)),
    ...writes.map((path) => new Request(`${origin}/api/${path}`, { method: 'POST', body: '{}', headers: { origin } })),
  ];
  for (const request of requests) {
    const response = await respond(request, env, now);
    expect([request.url, response.status, await response.json()]).toEqual([request.url, 401, { error: 'signed-out' }]);
  }
  expect(rows()).toEqual(before);
});

test('still shows the other members the score of a category since deleted, marked as such', async () => {
  const { env, category } = await setUp();
  await removeCategory(env.DB, 'a', category, now);
  await env.DB.prepare(
    "INSERT INTO members (id, display_name, role, created_at) VALUES ('b', 'Bob', 'member', 0)",
  ).run();
  expect(await profile(env, 'a', 'b', now)).toMatchObject({
    entries: [{ rating: 4, scores: [{ name: 'Picture', score: 4, deleted: true }] }],
  });
});
