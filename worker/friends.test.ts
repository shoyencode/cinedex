import { expect, test } from 'vitest';
import { deleteMember } from './data/account';
import { areFriends } from './data/friends';
import { addViewing } from './diary';
import type { Env } from './env';
import { filmPage, reviewsAtOnce, reviewsOf } from './film-page';
import { accept, ask, members, remove } from './members';
import { testDatabase } from './test-db';

const now = Date.parse('2026-12-30');
const film = 900001;

async function setUp(...ids: string[]) {
  const db = testDatabase();
  for (const id of ids) {
    const add = `INSERT INTO members (id, display_name, role, created_at) VALUES ('${id}', 'Name of ${id}', 'member', 1)`;
    await db.d1.prepare(add).run();
  }
  return { ...db, env: { DB: db.d1, TMDB_FIXTURES: '1' } as Env };
}
const states = async (env: Env, viewer: string) =>
  Object.fromEntries(
    (await members(env, viewer)).members.map((member) => [member.id, 'state' in member && member.state]),
  );

test('only an accepted request makes friends, and only the one asked accepts', async () => {
  const { env, rows } = await setUp('a', 'b', 'c');
  await ask(env, 'b', 'a', now);
  await ask(env, 'b', 'a', now);
  await accept(env, 'b', 'a', now);
  await accept(env, 'c', 'b', now);
  expect(await areFriends(env.DB, 'a', 'b')).toBe(false);
  expect(await states(env, 'a')).toEqual({ a: false, b: 'received', c: false });
  expect(await states(env, 'b')).toEqual({ a: 'sent', b: false, c: false });
  expect(await states(env, 'c')).toEqual({ a: false, b: false, c: false });
  await accept(env, 'a', 'b', now);
  expect([await areFriends(env.DB, 'a', 'b'), await areFriends(env.DB, 'b', 'a')]).toEqual([true, true]);
  await remove(env, 'c', 'a');
  expect(rows('SELECT low_id, high_id, asked_by FROM friendships')).toEqual([
    { low_id: 'a', high_id: 'b', asked_by: 'b' },
  ]);
  await remove(env, 'a', 'b');
  expect(rows('SELECT * FROM friendships')).toEqual([]);
});

test('two requests that cross make one friendship, and a deleted account leaves none', async () => {
  const { env, rows } = await setUp('a', 'b');
  await ask(env, 'a', 'b', now);
  await ask(env, 'b', 'a', now + 1);
  expect(rows('SELECT asked_by, accepted_at FROM friendships')).toEqual([{ asked_by: 'a', accepted_at: now + 1 }]);
  for (const other of ['a', 'nobody']) await expect(ask(env, 'a', other, now)).rejects.toMatchObject({ status: 404 });
  await deleteMember(env.DB, 'b');
  expect(rows('SELECT * FROM friendships')).toEqual([]);
});

test('the reviews of friends are the latest seen first, those without a date last', async () => {
  const { env, d1 } = await setUp('me', 'a', 'b', 'c');
  for (const [id, day] of [
    ['a', '2026-01-02'],
    ['b', '2026-01-03'],
    ['c', '2026-01-04'],
  ] as const) {
    await addViewing(env, id, { filmId: film, watchedOn: day, rating: '', review: id }, now);
    await ask(env, id, 'me', now);
    await accept(env, 'me', id, now);
  }
  await d1.prepare("UPDATE diary_entries SET watched_on = NULL WHERE member_id = 'c'").run();
  expect((await reviewsOf(env, film, 'me', 0)).reviews.map((review) => review.text)).toEqual(['b', 'a', 'c']);
});

test('the reviews of friends come first across the answers, each review once', async () => {
  const friends = Array.from({ length: reviewsAtOnce + 2 }, (_, index) => `f${index}`);
  const { env } = await setUp('me', 'other', ...friends);
  const write = (id: string, watchedOn: string) =>
    addViewing(env, id, { filmId: film, watchedOn, rating: '', review: id }, now);
  await write('other', '2026-03-12');
  for (const id of friends) {
    await write(id, '2026-01-01');
    await ask(env, id, 'me', now);
    await accept(env, 'me', id, now);
  }
  const first = await filmPage(env, film, 'me', now);
  expect(first.reviews.every((review) => review.friend)).toBe(true);
  expect(first.more).toBe(true);
  const rest = await reviewsOf(env, film, 'me', reviewsAtOnce);
  expect(rest.reviews.map((review) => review.friend)).toEqual([true, true, false]);
  expect(rest.more).toBe(false);
  expect(new Set([...first.reviews, ...rest.reviews].map((review) => review.id)).size).toBe(reviewsAtOnce + 3);
});
