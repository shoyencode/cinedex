/** Shows another screen without reloading the page. */
export function navigate(path: string) {
  history.replaceState(null, '', path);
  dispatchEvent(new PopStateEvent('popstate'));
}

/** The screen whose link led to this one; nothing for an address that was opened directly. */
export const cameFrom = (): string | undefined => history.state?.from;

/** Leaves a form for the screen it was opened from, without staying in the way of "back". */
export function returnTo(path: string) {
  if (cameFrom() === path) history.back();
  else navigate(path);
}

type Address = { pathname: string; hash: string };

type Tab = EventTarget & {
  location: URL | Location;
  history: Pick<History, 'pushState'>;
  scrollTo: (x: number, y: number) => void;
};

/**
 * Turns a click on a link of the application into a change of screen, without loading the page again. Everything else
 * stays with the browser: other sites, new tabs, downloads, and a "#" on the screen already shown.
 * Returns how to stop.
 */
export function followLinks(page: EventTarget, tab: Tab) {
  const follow = (event: Event) => {
    const click = event as MouseEvent;
    if (
      click.defaultPrevented ||
      click.button !== 0 ||
      click.metaKey ||
      click.ctrlKey ||
      click.shiftKey ||
      click.altKey
    )
      return;
    const link = (click.target as Element | null)?.closest?.('a[href]');
    if (!link || link.hasAttribute('target') || link.hasAttribute('download')) return;
    const here = new URL(tab.location.href);
    const there = new URL(link.getAttribute('href') as string, here);
    if (there.origin !== here.origin || there.pathname.startsWith('/api/')) return;
    if (there.pathname === here.pathname && there.hash) return;
    click.preventDefault();
    // The screen already shown does not add a step to "back".
    if (there.href !== here.href) tab.history.pushState({ from: here.pathname }, '', there.href);
    tab.scrollTo(0, 0);
    tab.dispatchEvent(new Event('popstate'));
  };
  page.addEventListener('click', follow);
  return () => page.removeEventListener('click', follow);
}

/**
 * Calls `show` when the address changes without a reload. Pasting another invitation link in the same tab only
 * changes what follows "#". Returns how to stop.
 */
export function watchAddress(target: EventTarget, show: () => void) {
  const events = ['popstate', 'hashchange'];
  for (const event of events) target.addEventListener(event, show);
  return () => {
    for (const event of events) target.removeEventListener(event, show);
  };
}

/** The screen of an address: when it changes, a form starts afresh, with the new invitation. */
export function screenKey({ pathname, hash }: Address) {
  return pathname + hash;
}
