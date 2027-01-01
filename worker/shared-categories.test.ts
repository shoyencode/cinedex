import { expect, test } from 'vitest';
import { importCategories } from './categories';
import { sharedAtMost } from './category-rules';
import { testDatabase } from './test-db';

function setUp() {
  const db = testDatabase();
  db.d1
    .prepare("INSERT INTO members (id, display_name, role, created_at) VALUES ('a', 'Ada', 'member', 0)")
    .bind()
    .run();
  const add = (body: Record<string, unknown>) => importCategories(db.d1, 'a', body, 0);
  const names = () => db.rows('SELECT name FROM categories ORDER BY rowid').map((row) => row.name);
  return { add, names, db };
}

const good = { name: 'Image', genres: null };
const many = (count: number) => Array.from({ length: count }, (_, place) => ({ name: `n${place}`, genres: null }));

test('adds the received categories, and skips a name already used', async () => {
  const { add, names, db } = setUp();
  await add({ categories: [good] });
  await add({
    categories: [
      { name: 'IMAGE', genres: [27] },
      { name: ' Frissons ', genres: [27, 27] },
    ],
  });
  expect(names()).toEqual(['Image', 'Frissons']);
  expect(db.rows('SELECT genre_ids FROM categories ORDER BY rowid')).toEqual([
    { genre_ids: null },
    { genre_ids: '[27]' },
  ]);
});

test('takes as many categories as the limit', async () => {
  const { add, names } = setUp();
  await add({ categories: many(sharedAtMost) });
  expect(names()).toHaveLength(sharedAtMost);
});

test('adds nothing when anything received is wrong', async () => {
  const { add, names } = setUp();
  const wrong: Record<string, unknown>[] = [
    {},
    { categories: 'Image' },
    { categories: [] },
    { categories: many(sharedAtMost + 1) },
    { categories: [good], scores: {} },
    { categories: [good, null] },
    { categories: [good, ['Son', null]] },
    { categories: [good, { name: 'Son' }] },
    { categories: [good, { name: 'Son', genres: null, score: 4 }] },
    { categories: [good, { name: 'Son', genres: null, memberId: 'b' }] },
    { categories: [good, { name: 'a'.repeat(41), genres: null }] },
    { categories: [good, { name: '   ', genres: null }] },
    { categories: [good, { name: 'Son', genres: [] }] },
    { categories: [good, { name: 'Son', genres: [999999] }] },
    { categories: [good, { name: 'image', genres: null }] },
  ];
  for (const body of wrong) {
    await expect(add(body), JSON.stringify(body).slice(0, 80)).rejects.toMatchObject({ status: 400 });
  }
  expect(names()).toEqual([]);
});
