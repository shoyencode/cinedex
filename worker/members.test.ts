import { expect, test } from 'vitest';
import { respond } from './api';
import type { Env } from './env';
import { members, profile } from './members';
import { testDatabase } from './test-db';

function setUp() {
  const db = testDatabase();
  db.d1.prepare("INSERT INTO members VALUES ('a', 'Ada', 'member', 0)").bind().run();
  return { DB: db.d1, ORIGINS: 'https://example.test' } as Env;
}

test('gives only the name of a member and their diary', async () => {
  const env = setUp();
  expect(await members(env)).toEqual({ members: [{ id: 'a', name: 'Ada' }] });
  expect(await profile(env, 'a', 0)).toEqual({ name: 'Ada', entries: [] });
  await expect(profile(env, 'nobody', 0)).rejects.toMatchObject({ status: 404 });
});

test.each(['members', 'members/a', 'diary', 'films/1', 'entries/x'])('refuses %s to a visitor', async (path) => {
  const request = new Request(`https://example.test/api/${path}`, { headers: { cookie: '__Host-session=made-up' } });
  expect((await respond(request, setUp())).status).toBe(401);
});
