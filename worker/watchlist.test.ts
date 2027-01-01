import { afterEach, expect, it, vi } from 'vitest';
import { respond } from './api';
import { openSession } from './auth/session';
import type { Env } from './env';
import { testDatabase } from './test-db';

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
