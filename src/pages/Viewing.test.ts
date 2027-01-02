import { expect, test } from 'vitest';
import { sentVisibility } from './Viewing';

test('a form that shows « Mes amis » says so, and an untouched « Tous les membres » is left to the server', () => {
  expect(sentVisibility(undefined, 'friends')).toBe('friends');
  expect(sentVisibility(undefined, 'members')).toBeUndefined();
  expect(sentVisibility(undefined, undefined)).toBeUndefined();
  expect(sentVisibility('members', 'friends')).toBe('members');
  expect(sentVisibility('friends', undefined)).toBe('friends');
});
