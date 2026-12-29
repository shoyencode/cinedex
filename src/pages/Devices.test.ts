import { expect, test } from 'vitest';
import { createdOn } from './Devices';

test('two passkeys created the same day, even the same minute, are not named alike', () => {
  const first = new Date(2026, 11, 29, 15, 2, 11).getTime();
  expect(createdOn(first)).toContain('29 décembre 2026');
  expect(createdOn(first)).not.toBe(createdOn(first + 30_000));
});
