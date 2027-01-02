import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';
import { Members } from './Members';

// As after an action that succeeded, when the list could not be read again.
vi.mock('../useLoad', () => ({
  useLoad: () => ({
    data: { members: [{ id: 'b', name: 'Bea', state: 'friend' }] },
    error: 'Réessayez dans un instant.',
    load: () => {},
  }),
}));

test('a list that could not be read again says so, above what it showed before', () => {
  const me = { id: 'a', name: 'Ada', role: 'member' as const };
  const page = renderToStaticMarkup(createElement(Members, { member: me, onSessionChanged: () => {} }));
  expect(page).toContain('role="alert"');
  expect(page).toContain('Réessayer');
  expect(page).toContain('Bea');
});
