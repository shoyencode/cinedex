/** Shows another screen without reloading the page. */
export function navigate(path: string) {
  history.replaceState(null, '', path);
  dispatchEvent(new PopStateEvent('popstate'));
}
