import type { Page } from '@playwright/test';
import { entries } from './films';
import { csv, diaryCsv, done, fileField, notImported, openDiary, openImport, type Row } from './import';
import { type Film, tmdbServer } from './import-server';
import { join } from './members';
import { checkAccessibility, expect, test } from './support';
import { zip } from './zip';

// The films an import leaves out or is not sure of (cinedex issues #122 and #130). Every name here is invented.

const watched = '2026-03-12';
const twins: Film[] = [
  { title: 'Port jumeau', en: 'Twin Harbour', year: 2003 },
  { title: 'Twin Harbour', year: 2003 },
];
const twin: Row = { name: 'Twin Harbour', year: 2003, watched, rating: '4', review: 'Seen by the sea.' };

async function joinWith(page: Page, films: Film[]) {
  const server = await tmdbServer(films);
  await server.serve(page.context());
  await join(page);
  return server;
}

async function importRows(page: Page, rows: Row[]) {
  await openImport(page);
  const reviewed = 'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date'.split(',');
  const values = rows.map((row) => ({ ...row }));
  await fileField(page).setInputFiles({
    name: 'reviews.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(values.some((row) => row.review) ? csv(reviewed, values) : diaryCsv(values)),
  });
  await page.getByRole('button', { name: 'Importer', exact: true }).click();
  await expect(done(page)).toBeVisible();
}

/** An export whose watchlist holds these films. */
async function importToSee(page: Page, rows: Row[]) {
  await openImport(page);
  const buffer = zip([
    { path: 'diary.csv', content: diaryCsv([]) },
    { path: 'watchlist.csv', content: csv('Date,Name,Year,Letterboxd URI'.split(','), rows) },
  ]);
  await fileField(page).setInputFiles({ name: 'letterboxd.zip', mimeType: 'application/zip', buffer });
  await page.getByRole('button', { name: 'Importer', exact: true }).click();
  await expect(done(page)).toBeVisible();
}

const left = (page: Page, name: string) => notImported(page).filter({ hasText: name }).first();
const choose = (page: Page, name: string) => page.getByRole('button', { name: `Choisir le film pour ${name}` });
const found = (page: Page, name: string) =>
  page.getByRole('list', { name: `Films trouvés pour ${name}` }).getByRole('button');
const toCheck = (page: Page) => page.getByRole('list', { name: 'Films à vérifier' }).getByRole('listitem');

/** Opens the choice of a row left out. It is not there before its mission: no need to wait long. */
async function openChoice(page: Page, name: string) {
  await expect(choose(page, name).first()).toBeVisible({ timeout: 1000 });
  await choose(page, name).first().click();
}

test('A film TMDB dates up to two years later is taken when released in the year of the file, and listed to check', async ({
  page,
}) => {
  const server = await joinWith(page, [
    { title: 'Festival Reel', year: 2024, released: [2022, 2024] },
    { title: 'Remade Reel', year: 2024 },
  ]);
  await importRows(page, [
    { name: 'Festival Reel', year: 2022, watched },
    { name: 'Remade Reel', year: 2022, watched },
  ]);
  await expect(toCheck(page)).toHaveCount(1, { timeout: 1000 });
  await expect(toCheck(page)).toContainText('Festival Reel');
  await expect(notImported(page)).toHaveCount(1);
  await expect(notImported(page)).toContainText('Remade Reel');
  expect(Math.max(...server.perRequest())).toBeLessThanOrEqual(50);
});

test('A film under a longer title is taken when none has the title of the file, and listed to check', async ({
  page,
}) => {
  await joinWith(page, [
    { title: 'Salt Harbour: The Last Tide', year: 2019 },
    { title: 'Glass Hill: The Return', year: 2019, votes: 40 },
  ]);
  await importRows(page, [
    { name: 'Salt Harbour', year: 2019, watched },
    { name: 'Glass Hill', year: 2019, watched },
  ]);
  await expect(toCheck(page)).toHaveCount(1, { timeout: 1000 });
  await expect(toCheck(page)).toContainText('Salt Harbour: The Last Tide');
  await expect(notImported(page)).toHaveCount(1);
  await expect(notImported(page)).toContainText('Glass Hill');
});

test('A film to see that several answer asks which one the member wants to see', async ({ page }) => {
  await joinWith(page, twins);
  await importToSee(page, [{ name: 'Twin Harbour', year: 2003 }]);
  await expect(left(page, 'Twin Harbour')).toContainText('lequel vous voulez voir', { timeout: 1000 });
});

test('A film left out because several answer can be chosen, with its date, note and review', async ({ page }) => {
  await joinWith(page, twins);
  await importRows(page, [twin]);
  await openChoice(page, 'Twin Harbour');
  await expect(found(page, 'Twin Harbour')).toHaveCount(2);
  // None of these closes the choice and adds nothing.
  await page.getByRole('button', { name: /^Aucun de ceux-là/ }).click();
  await expect(found(page, 'Twin Harbour')).toHaveCount(0);
  await openChoice(page, 'Twin Harbour');
  await found(page, 'Twin Harbour').filter({ hasText: 'Port jumeau' }).click();
  await expect(left(page, 'Twin Harbour')).toContainText('Ajouté à votre journal');
  await openDiary(page);
  await expect(entries(page)).toHaveCount(1);
  await expect(entries(page)).toContainText('Port jumeau');
  await expect(entries(page)).toContainText(/12 mars 2026|12\/03\/2026/);
  await expect(entries(page)).toContainText('Seen by the sea.');
  await expect(entries(page)).toContainText(/4 (\/|sur) 5/);
});

test('A film chosen twice by hand adds nothing twice', async ({ page }) => {
  const server = await joinWith(page, twins);
  // The second time, the file gives another note and another review: what is in the diary stays.
  for (const row of [twin, { ...twin, rating: '2', review: 'Other words.' }]) {
    await importRows(page, [row]);
    await openChoice(page, 'Twin Harbour');
    await found(page, 'Twin Harbour').filter({ hasText: 'Port jumeau' }).click();
    await expect(left(page, 'Twin Harbour')).toContainText('Ajouté');
  }
  // Notes are kept in half-stars.
  expect(await server.rows('SELECT rating FROM diary_entries')).toEqual([{ rating: 8 }]);
  expect(await server.rows('SELECT body FROM reviews')).toEqual([{ body: 'Seen by the sea.' }]);
});

test('A film to see left out, even without a year, can be chosen for the watchlist', async ({ page }) => {
  const server = await joinWith(page, [{ title: 'Unannounced Reel', year: 2031 }]);
  await importToSee(page, [{ name: 'Unannounced Reel' }]);
  await openChoice(page, 'Unannounced Reel');
  await found(page, 'Unannounced Reel').first().click();
  await expect(left(page, 'Unannounced Reel')).toContainText('Films à voir');
  expect(await server.rows('SELECT film_id FROM watchlist')).toHaveLength(1);
  expect(await server.rows('SELECT film_id FROM diary_entries')).toHaveLength(0);
});

test('A film with nothing found offers a search by title, which says when it finds nothing or fails', async ({
  page,
}) => {
  await joinWith(page, [{ title: 'Invented Reel', year: 2001 }]);
  await importRows(page, [{ name: 'Misspelt Reele', year: 2001, watched }]);
  await openChoice(page, 'Misspelt Reele');
  const row = left(page, 'Misspelt Reele');
  await expect(row).toContainText('Aucun film trouvé');
  const search = row.getByRole('searchbox', { name: 'Titre à chercher' });
  await page.route('**/api/search', (route) => route.abort());
  await search.fill('Invented Reel');
  await search.press('Enter');
  await expect(row.getByRole('alert')).toBeVisible();
  await page.unroute('**/api/search');
  await search.press('Enter');
  await row.getByRole('button', { name: /Invented Reel/ }).click();
  await expect(row).toContainText('Ajouté à votre journal');
});

test('A film left out can be chosen with the keyboard, on an accessible screen', async ({ page }) => {
  await joinWith(page, [
    { title: 'Twin Harbour', year: 2003 },
    { title: 'Twin Harbour', year: 2003 },
  ]);
  await importRows(page, [twin, { ...twin, watched: '2026-04-01' }]);
  await expect(choose(page, 'Twin Harbour').first()).toBeVisible({ timeout: 1000 });
  await checkAccessibility(page);
  await choose(page, 'Twin Harbour').first().press('Enter');
  await expect(found(page, 'Twin Harbour')).toHaveCount(2);
  await checkAccessibility(page);
  await found(page, 'Twin Harbour').first().press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Ajouté à votre journal' })).toBeFocused();
});

test('A series is named as one, and a film of that name comes first', async ({ page }) => {
  const server = await joinWith(page, [
    { title: 'Night Shift', year: 2021, series: true },
    { title: 'Day Shift', year: 2021, series: true },
    { title: 'Day Shift', year: 2021 },
  ]);
  await importRows(page, [
    { name: 'Night Shift', year: 2021, watched },
    { name: 'Day Shift', year: 2021, watched },
    { name: 'No Shift', year: 2021, watched },
  ]);
  await expect(left(page, 'Night Shift')).toContainText('c’est une série', { timeout: 1000 });
  await expect(left(page, 'No Shift')).toContainText('aucun film');
  await expect(notImported(page)).toHaveCount(2);
  await expect(choose(page, 'Night Shift')).toHaveCount(0);
  expect(await server.rows('SELECT film_id FROM diary_entries')).toHaveLength(1);
  expect(Math.max(...server.perRequest())).toBeLessThanOrEqual(50);
});
