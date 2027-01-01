import { afterEach, expect, it, vi } from 'vitest';
import { respond } from './api';
import { openSession } from './auth/session';
import type { Env } from './env';
import { testDatabase } from './test-db';
import { importToSee } from './watchlist';

afterEach(() => vi.unstubAllGlobals());

const origin = 'https://example.test';
const now = Date.parse('2027-01-01');

it('writes only to the list of who is signed in, whatever the request names', async () => {
  const results = [{ id: 1, title: 'Film', release_date: '2001-05-04' }];
  vi.stubGlobal('fetch', async () => Response.json({ results }));
  const { d1, rows } = testDatabase();
  for (const id of ['me', 'other']) {
    await d1
      .prepare(`INSERT INTO members (id, display_name, role, created_at) VALUES ('${id}', '${id}', 'member', 0)`)
      .run();
  }
  const env = { DB: d1, ORIGINS: origin, TMDB_API_READ_TOKEN: 't' } as unknown as Env;
  const cookie = (await openSession(d1, 'me', now)).split(';')[0] ?? '';
  // Every way a request could name the other member: in the address, in the body and in each row.
  const named = { memberId: 'other', member_id: 'other', id: 'other' };
  const send = async (address: string) => {
    const body = JSON.stringify({ ...named, rows: [{ ...named, name: 'Film', year: '2001' }] });
    const init = { method: 'POST', headers: { origin, cookie }, body };
    return (await respond(new Request(`${origin}/api/${address}?memberId=other&member_id=other`, init), env, now))
      .status;
  };
  const lists = () => rows('SELECT member_id AS member, film_id AS film FROM watchlist ORDER BY member_id');

  expect(await send('watchlist')).toBe(200);
  expect(lists()).toEqual([{ member: 'me', film: 1 }]);
  // The rows of the diary never reach a list.
  expect(await send('import')).toBe(200);
  expect(lists()).toEqual([{ member: 'me', film: 1 }]);

  await d1.prepare("INSERT INTO watchlist (member_id, film_id, created_at) VALUES ('other', 1, 0)").run();
  expect(await send('watchlist/1/delete')).toBe(200);
  expect(lists()).toEqual([{ member: 'other', film: 1 }]);
  expect(await send('watchlist/other')).toBe(404);
});

/** A database with one member, and what the TMDB of a test is asked. */
async function setUp(search: (title: string, year: number) => object[]) {
  const fetch = vi.fn(async (address: string) => {
    const { pathname, searchParams } = new URL(address);
    if (!pathname.includes('search')) return Response.json({}, { status: 404 });
    return Response.json({
      results: search(searchParams.get('query') ?? '', Number(searchParams.get('primary_release_year'))),
    });
  });
  vi.stubGlobal('fetch', fetch);
  const { d1, rows } = testDatabase();
  await d1.prepare("INSERT INTO members (id, display_name, role, created_at) VALUES ('m', 'M', 'member', 0)").run();
  return { env: { DB: d1, TMDB_API_READ_TOKEN: 't' } as unknown as Env, fetch, rows };
}

const film = (id: number, title: string, votes: number) => ({
  id,
  title,
  release_date: '2001-05-04',
  vote_count: votes,
});

it('says why a film is left out, and which one was chosen among namesakes', async () => {
  const known: Record<string, object[]> = {
    Known: [film(1, 'Known', 5000), film(2, 'Known', 3)],
    Twins: [film(3, 'Twins', 500), film(4, 'Twins', 400)],
  };
  const { env, rows } = await setUp((title, year) => (year === 2001 ? (known[title] ?? []) : []));
  const sent = ['Known', 'Twins', 'Nobody', ''].map((name) => ({ name, year: '2001' }));

  const answer = await importToSee(env, 'm', { rows: sent }, now);

  expect(answer).toMatchObject({ processed: 4, refused: [1, 2, 3], reasons: ['several', 'none', 'values'] });
  expect(answer.chosen.map((one) => one.id)).toEqual([1]);
  expect(rows('SELECT film_id AS film FROM watchlist')).toEqual([{ film: 1 }]);
});

it('leaves to the next request the rows that could pass the calls of one', async () => {
  // Nothing is found: each name costs its two years in both languages.
  const { env, fetch } = await setUp(() => []);
  const sent = Array.from({ length: 16 }, (_, at) => ({ name: `Film ${at}`, year: '2001' }));

  const answer = await importToSee(env, 'm', { rows: sent }, now);

  expect(fetch.mock.calls.length).toBeLessThanOrEqual(50);
  expect(answer.processed).toBeGreaterThan(0);
  expect(answer.processed).toBeLessThan(16);
  expect(answer.retryAfter).toBeUndefined();
});

it("saves TMDB's average of a film to see, new or already there", async () => {
  const { env, rows } = await setUp((title) => [{ ...film(Number(title.slice(5)), title, 60), vote_average: 7.199 }]);
  await env.DB.prepare("INSERT INTO films (tmdb_id, title, vote_count, fetched_at) VALUES (1, 'Film 1', 9, 0)").run();
  const sent = ['Film 1', 'Film 2'].map((name) => ({ name, year: '2001' }));

  await importToSee(env, 'm', { rows: sent }, now);

  expect(rows('SELECT tmdb_id AS id, vote_count AS votes, vote_average AS average FROM films ORDER BY id')).toEqual([
    { id: 1, votes: 60, average: 7.199 },
    { id: 2, votes: 60, average: 7.199 },
  ]);
});

it('says a series for a film to see that TMDB knows only as one', async () => {
  const series = [{ name: 'Night Shift', first_air_date: '2001-08-27' }];
  vi.stubGlobal('fetch', async (address: string) =>
    Response.json({ results: new URL(address).pathname.endsWith('/search/tv') ? series : [] }),
  );
  const { d1, rows } = testDatabase();
  const env = { DB: d1, TMDB_API_READ_TOKEN: 't' } as unknown as Env;

  const answer = await importToSee(env, 'm', { rows: [{ name: 'Night Shift', year: '2001' }] }, now);

  expect(answer).toMatchObject({ processed: 1, refused: [0], reasons: ['series'] });
  expect(rows('SELECT film_id FROM watchlist')).toEqual([]);
});
