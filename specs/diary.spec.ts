import type { Locator, Page } from '@playwright/test';
import {
  deleteViewing,
  entries,
  fillViewing,
  lighthouse,
  logViewing,
  midnight,
  openViewing,
  submitViewing,
} from './films';
import { csv, diaryCsv, done, fileField, openDiary, openImport } from './import';
import { join } from './members';
import { checkAccessibility, expect, sendRating, test } from './support';
import { zip } from './zip';

test('A member dates a film, rates it in half stars and writes a review in the diary', async ({ page }) => {
  await join(page);
  await logViewing(page, lighthouse, { date: '2026-03-12', rating: '0.5', review: 'Une lumière trop faible.' });
  await logViewing(page, midnight, { date: '2026-03-14', rating: '5' });

  const first = entries(page).filter({ hasText: lighthouse });
  await expect(first).toContainText(/12 mars 2026|12\/03\/2026/);
  await expect(first).toContainText('0,5');
  await expect(first).toContainText('Une lumière trop faible.');
  await expect(entries(page).filter({ hasText: midnight })).toContainText(/5 (\/|sur) 5/);
});

test('A rating outside 0.5 to 5 is refused with a message that says what to do', async ({ page }) => {
  await join(page);
  await sendRating(page, '5.5');
  await submitViewing(page, lighthouse, { date: '2026-03-12', rating: '4' });
  await expect(page.getByRole('alert')).toContainText('Choisissez une note entre 0,5 et 5');

  await sendRating(page, '0');
  const answer = page.waitForResponse((response) => response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  expect((await answer).status()).toBe(400);
  await expect(page.getByRole('alert')).toContainText('Choisissez une note entre 0,5 et 5');

  await page.goto('/diary');
  await expect(page.getByText("Aucun film pour l'instant")).toBeVisible();
});

test('The diary lists the films of a member from the latest viewing to the oldest', async ({ page }) => {
  await join(page);
  // Added in an order that is neither the expected one nor its reverse.
  await logViewing(page, lighthouse, { date: '2026-02-10', rating: '3' });
  await logViewing(page, midnight, { date: '2026-03-10', rating: '4' });
  await logViewing(page, lighthouse, { date: '2026-01-10', rating: '2' });

  await expect(entries(page)).toContainText([midnight, lighthouse, lighthouse]);
  await expect(entries(page)).toContainText([/mars|\/03\//, /février|\/02\//, /janvier|\/01\//]);
});

test('The diary page is accessible', async ({ page }) => {
  await join(page);
  await checkAccessibility(page);
  await logViewing(page, lighthouse, { date: '2026-03-12', rating: '4.5', review: 'Très beau.' });
  await expect(entries(page).filter({ hasText: lighthouse })).toBeVisible();
  await checkAccessibility(page);
});

test('A rating that is not a whole half star, such as 3.7, is refused', async ({ page }) => {
  await join(page);
  await sendRating(page, '3.7');
  await submitViewing(page, lighthouse, { date: '2026-03-12', rating: '4' });
  await expect(page.getByRole('alert')).toContainText('Choisissez une note');

  await page.goto('/diary');
  await expect(page.getByText("Aucun film pour l'instant")).toBeVisible();
});

test('A member changes the date, rating and review of a viewing', async ({ page }) => {
  await join(page);
  await logViewing(page, lighthouse, { date: '2026-03-12', rating: '2', review: 'Première impression.' });
  await openViewing(page, lighthouse);
  await fillViewing(page, { date: '2026-04-02', rating: '4.5', review: 'Bien mieux au second regard.' });
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mon journal');

  await page.reload();
  await expect(entries(page)).toHaveCount(1);
  await expect(entries(page)).toContainText(/2 avril 2026|02\/04\/2026/);
  await expect(entries(page)).toContainText('4,5');
  await expect(entries(page)).toContainText('Bien mieux au second regard.');
  await expect(entries(page)).not.toContainText('Première impression.');
});

test('A member deletes a viewing from the diary', async ({ page }) => {
  await join(page);
  await logViewing(page, lighthouse, { date: '2026-03-12', rating: '3' });
  await logViewing(page, midnight, { date: '2026-03-14', rating: '4' });
  await deleteViewing(page, lighthouse);
  await expect(entries(page)).toContainText([midnight]);

  await page.reload();
  await expect(entries(page)).toContainText([midnight]);
});

/**
 * A diary where one film was seen three times, once without a date and twice on the same day, and another film once.
 * Only an import gives a viewing without a date.
 */
async function seenSeveralTimes(page: Page) {
  await join(page);
  await openImport(page);
  await fileField(page).setInputFiles({
    name: 'letterboxd-invented-2026-01-01-utc.zip',
    mimeType: 'application/zip',
    buffer: zip([
      { path: 'diary.csv', content: diaryCsv([]) },
      {
        path: 'watched.csv',
        content: csv(['Date', 'Name', 'Year', 'Letterboxd URI'], [{ name: lighthouse, year: 1998 }]),
      },
    ]),
  });
  await page.getByRole('button', { name: 'Importer', exact: true }).click();
  await expect(done(page)).toBeVisible();
  await logViewing(page, lighthouse, { date: '2026-03-12', rating: '3' });
  await logViewing(page, lighthouse, { date: '2026-03-12', rating: '4' });
  await logViewing(page, midnight, { date: '2026-03-14', rating: '5' });
  await openDiary(page);
  await expect(entries(page)).toHaveCount(4);
}

/** The names that a screen reader gives to these buttons or links. */
async function spokenNames(targets: Locator) {
  const snapshots = await Promise.all((await targets.all()).map((target) => target.ariaSnapshot()));
  return snapshots.map((snapshot) => snapshot.split('\n')[0]?.match(/"(.*)"/)?.[1] ?? '');
}

async function expectNamesOfTheirOwn(targets: Locator) {
  await expect(targets).toHaveCount(4);
  const names = await spokenNames(targets);
  expect(new Set(names).size, names.join(' | ')).toBe(names.length);
  for (const name of names)
    expect(
      [lighthouse, midnight].some((title) => name.includes(title)),
      name,
    ).toBe(true);
}

test('Each delete button of a film seen several times has a name of its own', async ({ page }) => {
  await seenSeveralTimes(page);
  await expectNamesOfTheirOwn(entries(page).getByRole('button', { name: /^Supprimer/ }));
  await checkAccessibility(page);
});

test('Each change link of a film seen several times has a name of its own', async ({ page }) => {
  await seenSeveralTimes(page);
  await expectNamesOfTheirOwn(entries(page).getByRole('link', { name: /^Modifier/ }));
});
