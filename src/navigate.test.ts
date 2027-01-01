import { afterEach, expect, test, vi } from 'vitest';
import { followLinks, returnTo, screenKey, watchAddress } from './navigate';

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

/** A click on a link to `href`, seen from the diary. Says whether the application took it over. */
function click(href: string, more: Partial<MouseEvent> = {}, attributes: string[] = []) {
  const page = new EventTarget();
  const moves: string[] = [];
  const tab = Object.assign(new EventTarget(), {
    location: new URL('https://cinedex.test/diary'),
    history: {
      pushState: ({ from }: { from: string }, _: string, to?: string | URL | null) =>
        moves.push(`push ${to} from ${from}`),
    },
    scrollTo: () => {},
  });
  followLinks(page, tab);
  const link = {
    getAttribute: () => href,
    hasAttribute: (name: string) => attributes.includes(name),
    closest: () => link,
  };
  const event = Object.assign(new Event('click', { cancelable: true }), { button: 0 }, more);
  Object.defineProperty(event, 'target', { value: link });
  page.dispatchEvent(event);
  return { taken: event.defaultPrevented, moves };
}

test('a link of the application changes the screen without loading the page again', () => {
  expect(click('/members')).toEqual({ taken: true, moves: ['push https://cinedex.test/members from /diary'] });
  expect(click('/diary')).toEqual({ taken: true, moves: [] });
});

test('the browser keeps the other links', () => {
  expect(click('https://github.com/shoyencode/cinedex').taken).toBe(false);
  expect(click('/api/export').taken).toBe(false);
  expect(click('#account').taken).toBe(false);
  expect(click('/members', { ctrlKey: true }).taken).toBe(false);
  expect(click('/members', { button: 1 }).taken).toBe(false);
  expect(click('/members', {}, ['target']).taken).toBe(false);
});

afterEach(() => vi.unstubAllGlobals());

test('a form goes back to the screen that opened it, and otherwise gives it its place', () => {
  const moves: string[] = [];
  const open = (state: unknown) =>
    vi.stubGlobal('history', {
      state,
      back: () => moves.push('back'),
      replaceState: (_: unknown, __: string, to: string) => moves.push(`replace ${to}`),
    });
  vi.stubGlobal('dispatchEvent', () => true);
  vi.stubGlobal('PopStateEvent', Event);
  open({ from: '/films/1' });
  returnTo('/films/1');
  returnTo('/diary');
  open(null);
  returnTo('/films/1');
  expect(moves).toEqual(['back', 'replace /diary', 'replace /films/1']);
});
