import { expect, test } from 'vitest';
import { respond } from './api';
import type { AuthEnv } from './auth/env';

const env = { ORIGINS: 'https://example.test' } as AuthEnv;

test('answers when the application is healthy', async () => {
  const response = await respond(new Request('https://example.test/api/health'), env);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true });
});

test('refuses an unknown address', async () => {
  expect((await respond(new Request('https://example.test/api/nothing'), env)).status).toBe(404);
});
