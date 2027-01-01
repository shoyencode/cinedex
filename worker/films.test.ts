import { afterEach, expect, test, vi } from 'vitest';
import config from '../cloudflare.config';
import type { Env } from './env';
import { filmLife, filmLimit } from './films';
import worker from './index';
import { testDatabase } from './test-db';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The time between two runs of the schedule that goes online: once an hour, or once a day. */
async function pause() {
  const settings = JSON.stringify(
    await (config as unknown as (context: { mode: string }) => unknown)({ mode: 'production' }),
  );
  const hours = /"\d+ (\*|\d+) \* \* \*"/.exec(settings)?.[1];
  expect(hours, 'an hourly or daily schedule').toBeDefined();
  return (hours === '*' ? 1 : 24) * 60 * 60 * 1000;
}

test('renews a large import before any film is cleared, within the outgoing calls of one run', async () => {
  const db = testDatabase();
  const add = db.d1.prepare(
    "INSERT INTO films (tmdb_id, title, vote_count, vote_average, fetched_at) VALUES (?, 'Seen', 1, 7, 0)",
  );
  for (let id = 1; id <= 1000; id += 1) await add.bind(id).run();
  let calls = 0;
  vi.stubGlobal('fetch', async (address: string) => {
    calls += 1;
    const id = Number(/movie\/(\d+)/.exec(address)?.[1]);
    return Response.json({ id, title: 'Seen again', vote_count: 1, vote_average: 7 });
  });
  const env = { DB: db.d1, TMDB_API_READ_TOKEN: 'token' } as Env;
  const step = await pause();
  vi.useFakeTimers();

  for (let now = filmLife + 1; now <= filmLimit + step; now += step) {
    vi.setSystemTime(now);
    calls = 0;
    await worker.scheduled({} as ScheduledController, env);
    expect(calls).toBeLessThanOrEqual(50);
    expect(db.rows('SELECT count(*) AS cleared FROM films WHERE title IS NULL')).toEqual([{ cleared: 0 }]);
  }
  expect(db.rows('SELECT count(*) AS old FROM films WHERE fetched_at = 0')).toEqual([{ old: 0 }]);
});
