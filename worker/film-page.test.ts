import { expect, test } from 'vitest';
import { deleteMember } from './data/account';
import { addViewing, changeViewing, removeViewing } from './diary';
import type { Env } from './env';
import { filmPage, reviewsAtOnce, reviewsOf } from './film-page';
import { testDatabase } from './test-db';

const now = Date.parse('2026-12-30');
const film = 900001;

async function setUp(...members: string[]) {
  const db = testDatabase();
  for (const id of members) {
    const add = `INSERT INTO members (id, display_name, role, created_at) VALUES ('${id}', 'Name of ${id}', 'member', 1)`;
    await db.d1.prepare(add).run();
  }
  return { ...db, env: { DB: db.d1, TMDB_FIXTURES: '1' } as Env };
}
const form = (rating: string, review: string, watchedOn = '2026-03-12') => ({
  filmId: film,
  watchedOn,
  rating,
  review,
});

test('a card is new only for the first viewing with both a note and a review', async () => {
  const { env } = await setUp('a', 'b');
  const noted = await addViewing(env, 'a', form('4', ''), now);
  expect(noted.newCard).toBe(false);
  expect(await filmPage(env, film, 'a', now)).toMatchObject({ owned: false, own: [] });
  expect((await changeViewing(env, 'a', noted.id, form('4', 'Good.'), now)).newCard).toBe(true);
  expect((await changeViewing(env, 'a', noted.id, form('3', 'Less good.'), now)).newCard).toBe(false);
  expect((await addViewing(env, 'a', form('5', 'Again.'), now)).newCard).toBe(false);
  expect(await filmPage(env, film, 'a', now)).toMatchObject({ owned: true });
  // The card of one member says nothing of that of another.
  expect((await addViewing(env, 'b', form('5', 'First of b.'), now)).newCard).toBe(true);
});

test('the reviews come a few at a time, each once, those without a date last', async () => {
  const { env, d1 } = await setUp('a', 'b');
  for (let day = 0; day < reviewsAtOnce + 3; day += 1) {
    const date = new Date(Date.parse('2026-01-01') + day * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    await addViewing(env, 'b', form('', `Day ${day}`, date), now + day);
  }
  await d1.prepare("UPDATE diary_entries SET watched_on = NULL WHERE watched_on = '2026-01-05'").run();
  await addViewing(env, 'a', form('4', 'My own.'), now);

  const first = await filmPage(env, film, 'a', now);
  expect(first.own.map((review) => review.text)).toEqual(['My own.']);
  expect(first.reviews).toHaveLength(reviewsAtOnce);
  expect(first.reviews[0]).toMatchObject({ text: 'Day 22', author: 'Name of b', authorId: 'b', rating: null });
  expect(first.more).toBe(true);
  const rest = await reviewsOf(env, film, 'a', reviewsAtOnce);
  expect(rest.reviews.map((review) => review.text)).toEqual(['Day 1', 'Day 0', 'Day 4']);
  expect(rest.more).toBe(false);
  for (const from of [-1, 1.5, Number.NaN])
    await expect(reviewsOf(env, film, 'a', from)).rejects.toMatchObject({ status: 400 });
});

test('the list of reviews follows each one written, emptied or deleted, and a deleted account', async () => {
  const { env, rows } = await setUp('a', 'b', 'c');
  const texts = async () => (await reviewsOf(env, film, 'a', 0)).reviews.map((review) => review.text);
  const { id } = await addViewing(env, 'b', form('4', ''), now);
  await addViewing(env, 'c', form('4', 'By c.', '2026-03-10'), now);
  expect(await texts()).toEqual(['By c.']);
  await changeViewing(env, 'b', id, form('4', 'By b.'), now);
  expect(await texts()).toEqual(['By b.', 'By c.']);
  await changeViewing(env, 'b', id, form('4', ''), now);
  expect(await texts()).toEqual(['By c.']);
  expect(rows('SELECT COUNT(*) AS count FROM diary_entries WHERE reviewed = 1')).toEqual([{ count: 1 }]);
  await changeViewing(env, 'b', id, form('4', 'Back.'), now);
  await removeViewing(env, 'b', id);
  await deleteMember(env.DB, 'c');
  expect(await texts()).toEqual([]);
});

test('the overall rating says where it comes from, and has one decimal', async () => {
  const members = Array.from({ length: 20 }, (_, index) => `m${index}`);
  const { env } = await setUp(...members);
  for (const id of members.slice(1)) await addViewing(env, id, form('3', ''), now);
  const before = await filmPage(env, film, 'm0', now);
  // 8.3 out of 10 for TMDB.
  expect(before.overall).toEqual({ stars: 4.2, source: 'tmdb' });
  expect(before.members).toEqual({ raters: 19, stars: 3 });
  await addViewing(env, 'm0', form('5', ''), now);
  const after = await filmPage(env, film, 'm0', now);
  expect(after.overall).toEqual({ stars: 3.1, source: 'members' });
  expect(after.rarity).toBe('common');
});

test('a test account sees no rating of the members, whatever their number', async () => {
  const members = Array.from({ length: 20 }, (_, index) => `m${index}`);
  const { env, d1 } = await setUp('robot', ...members);
  await d1.prepare("UPDATE members SET test_until = 5 WHERE id = 'robot'").run();
  for (const id of members) await addViewing(env, id, form('1', 'Hidden.'), now);
  expect(await filmPage(env, film, 'robot', now)).toMatchObject({
    overall: { source: 'tmdb' },
    members: { raters: 0, stars: null },
    reviews: [],
    more: false,
  });
});
