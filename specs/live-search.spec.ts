import type { Page, Request } from '@playwright/test';
import { entries, fillViewing, lighthouse, midnight, popular, results } from './films';
import { join } from './members';
import { checkAccessibility, expect, test } from './support';

/** Signs in and opens the search page. Nothing below presses Enter or a button: the results follow the typing. */
async function openSearch(page: Page) {
  await join(page);
  await page.goto('/search');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Rechercher un film');
}

const field = (page: Page) => page.getByLabel('Titre du film');

/** Types a title one key after the other, as a fast typist does. */
const type = (page: Page, title: string) => field(page).pressSequentially(title, { delay: 30 });

/** The title a request searches for; '' for any other request. */
function searched(request: Request): string {
  if (!request.url().endsWith('/api/search')) return '';
  return (request.postDataJSON() as { query?: string } | null)?.query ?? '';
}

/** Holds the answer to the searches for "minuit", and answers them late, after what was typed next. */
async function holdMidnight(page: Page) {
  let asked = false;
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let answered = () => {};
  const done = new Promise<void>((resolve) => {
    answered = resolve;
  });
  await page.route('**/api/search', async (route) => {
    if (searched(route.request()) !== 'minuit') return route.continue();
    asked = true;
    await released;
    const film = { id: 900002, title: midnight, year: 2007, poster: null };
    // The application may have given up on this request: there is then nothing to answer.
    await route.fulfill({ json: { films: [film] } }).catch(() => {});
    answered();
  });
  return {
    waitForRequest: () => expect.poll(() => asked).toBe(true),
    async answer() {
      release();
      await done;
      // Time for a late answer to show, were it taken.
      await page.waitForTimeout(500);
    },
  };
}

test('The results update while a title is typed, with no button and no new page', async ({ page }) => {
  await openSearch(page);
  await page.evaluate(() => Object.assign(window, { sameDocument: true }));
  await type(page, 'phare');
  await expect(results(page).filter({ hasText: lighthouse })).toBeVisible();
  await expect(results(page).filter({ hasText: midnight })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Rechercher' })).toHaveCount(0);

  await field(page).fill('');
  await type(page, 'minuit');
  await expect(results(page).filter({ hasText: midnight })).toBeVisible();
  await expect(results(page).filter({ hasText: lighthouse })).toHaveCount(0);
  await field(page).press('Enter');
  await expect(results(page).filter({ hasText: midnight })).toBeVisible();
  expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true);
});

test('A title typed fast is not searched once per letter', async ({ page }) => {
  await openSearch(page);
  const searches: string[] = [];
  page.on('request', (request) => {
    if (searched(request)) searches.push(searched(request));
  });
  await type(page, lighthouse);
  await expect(results(page).filter({ hasText: lighthouse })).toBeVisible();
  await expect.poll(() => searches.at(-1)).toBe(lighthouse);
  await page.waitForTimeout(1000);
  // 18 letters: a few searches at most, even when the machine stutters between two keys.
  expect(searches.length).toBeLessThanOrEqual(4);
});

test('A slow answer to an earlier title never replaces what was typed since', async ({ page }) => {
  await openSearch(page);
  const slow = await holdMidnight(page);
  await type(page, 'minuit');
  await slow.waitForRequest();
  await field(page).fill('phare');
  await expect(results(page).filter({ hasText: lighthouse })).toBeVisible();
  await slow.answer();
  await expect(results(page).filter({ hasText: lighthouse })).toBeVisible();
  await expect(results(page).filter({ hasText: midnight })).toHaveCount(0);
});

test('A slow answer never comes back once the field is emptied', async ({ page }) => {
  await openSearch(page);
  const slow = await holdMidnight(page);
  await type(page, 'minuit');
  await slow.waitForRequest();
  await field(page).fill('');
  await expect(popular(page).filter({ hasText: lighthouse })).toBeVisible();
  await slow.answer();
  await expect(popular(page).filter({ hasText: lighthouse })).toBeVisible();
  await expect(results(page)).toHaveCount(0);
});

test('The popular films show before anything is typed, and again once the field is emptied', async ({ page }) => {
  await openSearch(page);
  const film = popular(page).filter({ hasText: lighthouse });
  await expect(film).toContainText(/\b(19|20)\d{2}\b/);
  await expect(film.locator('img')).toHaveAttribute('src', /.+/);
  await expect(results(page)).toHaveCount(0);
  await checkAccessibility(page);

  await type(page, 'minuit');
  await expect(results(page).filter({ hasText: midnight })).toBeVisible();
  await expect(popular(page)).toHaveCount(0);

  await field(page).fill('');
  await expect(film).toBeVisible();
  await expect(results(page)).toHaveCount(0);
});

test('A popular film can be added to the diary', async ({ page }) => {
  await openSearch(page);
  await popular(page)
    .filter({ hasText: lighthouse })
    .getByRole('link', { name: /Ajouter au journal/ })
    .click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(lighthouse);
  await fillViewing(page, { date: '2026-03-12', rating: '4' });
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(entries(page).filter({ hasText: lighthouse })).toBeVisible();
});

test('While typing, a title that matches no film says so and suggests another one', async ({ page }) => {
  await openSearch(page);
  await type(page, 'zzzz introuvable');
  await expect(page.getByText('Aucun film trouvé')).toBeVisible();
  await expect(page.getByText(/essayez un autre titre/i)).toBeVisible();
  await expect(results(page)).toHaveCount(0);
  await expect(popular(page)).toHaveCount(0);
});

test('While typing, a search that fails says so and can be tried again', async ({ page }) => {
  await openSearch(page);
  await page.route('**/api/search', (route) => route.abort());
  await type(page, 'phare');
  await expect(page.getByRole('alert')).toContainText(/réessayez/i);

  await page.unroute('**/api/search');
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(results(page).filter({ hasText: lighthouse })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('When the popular films cannot load, the screen says so and searching still works', async ({ page }) => {
  await join(page);
  // Only who is signed in, sign-in itself and the search of a typed title still answer.
  const cut = (url: URL) => url.pathname.startsWith('/api/') && !/^\/api\/(me$|auth\/)/.test(url.pathname);
  await page.route(cut, (route) => (searched(route.request()) ? route.continue() : route.abort()));
  await page.goto('/search');
  const alert = page.getByRole('alert').filter({ hasText: /films populaires/i });
  await expect(alert).toBeVisible();

  await type(page, 'phare');
  await expect(results(page).filter({ hasText: lighthouse })).toBeVisible();
  await field(page).fill('');
  await expect(alert).toBeVisible();

  await page.unroute(cut);
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(popular(page).filter({ hasText: lighthouse })).toBeVisible();
  await expect(alert).toHaveCount(0);
});

test('The keyboard stays in the search field while the results change', async ({ page }) => {
  await openSearch(page);
  await field(page).focus();
  await page.keyboard.type('pha', { delay: 30 });
  await expect(results(page).filter({ hasText: lighthouse })).toBeVisible();
  await expect(field(page)).toBeFocused();

  // Even while a search is on its way, what is typed goes into the field.
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/search', async (route) => {
    await released;
    await route.continue().catch(() => {});
  });
  const request = page.waitForRequest('**/api/search', { timeout: 4000 });
  await page.keyboard.type('r', { delay: 30 });
  await request;
  await page.keyboard.type('e', { delay: 30 });
  await expect(field(page)).toHaveValue('phare');
  await expect(field(page)).toBeFocused();
  release();
  await expect(results(page).filter({ hasText: lighthouse })).toBeVisible();
  await expect(field(page)).toBeFocused();
});

test('A screen reader is told how many films were found, not once per letter', async ({ page }) => {
  await openSearch(page);
  // Keeps every new text of the parts of the page that a screen reader reads out on its own.
  await page.evaluate(() => {
    const heard: string[] = [];
    let last = '';
    Object.assign(window, { heard });
    new MutationObserver(() => {
      const live = document.querySelectorAll('[role=status], [role=alert], [aria-live]:not([aria-live=off])');
      const text = [...live]
        .map((part) => part.textContent?.trim())
        .join(' ')
        .trim();
      if (text && text !== last) heard.push(text);
      last = text;
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await type(page, lighthouse);
  await expect(page.getByRole('status').filter({ hasText: /\b1 film trouvé/ })).toHaveCount(1);
  await page.waitForTimeout(1000);
  const heard = await page.evaluate(() => (window as unknown as { heard: string[] }).heard);
  // A loading message and a count for each of the few searches, against 18 letters.
  expect(heard.length).toBeLessThanOrEqual(8);
  // The count is announced, not the whole list.
  expect(heard.filter((text) => text.includes(lighthouse))).toEqual([]);
});

test('Back from a film, the typed title and its results are there again', async ({ page }) => {
  await openSearch(page);
  await type(page, 'phare');
  await results(page)
    .filter({ hasText: lighthouse })
    .getByRole('link', { name: /Ajouter au journal/ })
    .click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(lighthouse);
  await page.goBack();
  await expect(field(page)).toHaveValue('phare');
  await expect(results(page).filter({ hasText: lighthouse })).toBeVisible();
  await expect(popular(page)).toHaveCount(0);
});
