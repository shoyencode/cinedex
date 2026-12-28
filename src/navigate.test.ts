import { expect, test } from 'vitest';
import { screenKey, watchAddress } from './navigate';

test('another invitation link pasted in the same tab starts the form afresh', () => {
  const tab = new EventTarget();
  let changes = 0;
  const stop = watchAddress(tab, () => changes++);
  tab.dispatchEvent(new Event('hashchange'));
  tab.dispatchEvent(new Event('popstate'));
  expect(changes).toBe(2);
  stop();
  tab.dispatchEvent(new Event('hashchange'));
  expect(changes).toBe(2);
  expect(screenKey({ pathname: '/join', hash: '#new' })).not.toBe(screenKey({ pathname: '/join', hash: '#old' }));
});
