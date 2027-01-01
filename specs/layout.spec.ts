import type { Page } from '@playwright/test';
import { lighthouse } from './films';
import { join } from './members';
import { expect, test } from './support';

const widths = [1280, 1900];

/** More films than a window can show, so the page has to scroll. The 31st has the id of one that can be opened. */
const films = Array.from({ length: 40 }, (_, i) => ({
  id: i === 30 ? 900001 : i + 1,
  title: `Film ${i + 1}`,
  year: 2000,
  poster: null,
}));

async function searchManyFilms(page: Page) {
  await page.route('**/api/search', (route) => route.fulfill({ json: { films } }));
  await page.getByRole('link', { name: 'Ajouter un film', exact: true }).click();
  await page.getByLabel('Titre du film').fill('Film');
  await page.getByLabel('Titre du film').press('Enter');
  await expect(page.getByRole('list', { name: 'Résultats' }).getByRole('listitem')).toHaveCount(films.length);
}

/** The room left between an element and the right edge of the window. */
function roomRight(page: Page, selector: string) {
  return page.locator(selector).evaluate((element) => {
    return document.documentElement.clientWidth - element.getBoundingClientRect().right;
  });
}

test('On a large screen, the application takes the whole width of the window', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await join(page);
  await searchManyFilms(page);

  for (const width of widths) {
    await page.setViewportSize({ width, height: 800 });
    // The page margin, and no more, is left beside the found films.
    expect(await roomRight(page, '[aria-label="Résultats"]')).toBeLessThanOrEqual(60);
  }
  for (const name of ['Journal', 'Membres']) {
    await page.getByRole('link', { name, exact: true }).click();
    await expect(page.getByRole('main')).toBeFocused();
    expect(await roomRight(page, 'main')).toBeLessThanOrEqual(1);
  }
});

test('On a large screen, the search field and the menu stay in view while the films scroll', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 560 });
  await join(page);
  await searchManyFilms(page);

  for (const width of widths) {
    await page.setViewportSize({ width, height: 560 });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(page.getByRole('link', { name: `Film ${films.length} ` })).toBeInViewport();

    await expect(page.getByLabel('Titre du film')).toBeInViewport({ ratio: 1 });
    for (const name of ['Ajouter un film', 'Journal', 'Membres']) {
      await expect(page.getByRole('link', { name, exact: true })).toBeInViewport({ ratio: 1 });
    }
  }
});

test('On a large screen, the menu stays in view while a long diary scrolls', async ({ page }) => {
  const entries = films.map((film) => ({
    id: `entry-${film.id}`,
    film,
    watchedOn: '2026-03-12',
    rating: null,
    review: null,
  }));
  await join(page);
  await page.route('**/api/diary', (route) => route.fulfill({ json: { entries } }));

  for (const width of widths) {
    await page.setViewportSize({ width, height: 560 });
    await page.goto('/diary');
    await expect(page.getByRole('list', { name: 'Films vus' }).getByRole('listitem')).toHaveCount(entries.length);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    // The page did scroll, or the check below would prove nothing.
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(560);
    for (const name of ['Ajouter un film', 'Journal', 'Membres']) {
      await expect(page.getByRole('link', { name, exact: true })).toBeInViewport({ ratio: 1 });
    }
  }
});

test('Back from a film, the found films are scrolled where they were', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 560 });
  await join(page);
  await searchManyFilms(page);
  const film = page.getByRole('link', { name: 'Film 31 ' });
  await film.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(560);

  await film.click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(lighthouse);
  await page.goBack();
  await expect(film).toBeInViewport();
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThanOrEqual(2);
});
