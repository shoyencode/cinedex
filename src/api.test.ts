import { expect, test } from 'vitest';
import { ApiError, sessionIsStale } from './api';

test('a session that ended or changed is not mistaken for a server that does not answer', () => {
  expect(sessionIsStale(new ApiError(401, 'signed-out'))).toBe(true);
  expect(sessionIsStale(new ApiError(403, 'owner-only'))).toBe(true);
  expect(sessionIsStale(new ApiError(500, 'server'))).toBe(false);
  expect(sessionIsStale(new TypeError('Failed to fetch'))).toBe(false);
});
