import { expect, test } from 'vitest';
import { respond } from './api';
import { sessionLife } from './auth/session';
import { hash } from './auth/tokens';
import { createSession } from './data/accounts';
import type { Env } from './env';
import { members, profile } from './members';
import { testDatabase } from './test-db';

function setUp() {
  const db = testDatabase();
  db.d1
    .prepare("INSERT INTO members (id, display_name, role, created_at) VALUES ('a', 'Ada', 'member', 0)")
    .bind()
    .run();
  return { DB: db.d1, ORIGINS: 'https://example.test' } as Env;
}

test('gives only the name of a member and their diary', async () => {
  const env = setUp();
  expect(await members(env, 'a')).toEqual({ members: [{ id: 'a', name: 'Ada' }] });
  expect(await profile(env, 'a', 'a', 0)).toEqual({ name: 'Ada', entries: [] });
  await expect(profile(env, 'nobody', 'a', 0)).rejects.toMatchObject({ status: 404 });
});

test.each(['members', 'members/a', 'diary', 'films/1', 'entries/x'])('refuses %s to a visitor', async (path) => {
  const request = new Request(`https://example.test/api/${path}`, { headers: { cookie: '__Host-session=made-up' } });
  expect((await respond(request, setUp())).status).toBe(401);
});

test('renews the cookie even when the request is then refused', async () => {
  const env = setUp();
  const now = Date.now();
  await createSession(env.DB, await hash('token'), 'a', now, now + sessionLife - 2 * 24 * 60 * 60 * 1000);
  const request = new Request('https://example.test/api/members/nobody', {
    headers: { cookie: '__Host-session=token' },
  });
  const response = await respond(request, env, now);
  expect(response.status).toBe(404);
  expect(response.headers.get('set-cookie')).toContain('__Host-session=token');
});
