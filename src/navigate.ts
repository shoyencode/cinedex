/** Shows another screen without reloading the page. */
export function navigate(path: string) {
  history.replaceState(null, '', path);
  dispatchEvent(new PopStateEvent('popstate'));
}

type Address = { pathname: string; hash: string };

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
