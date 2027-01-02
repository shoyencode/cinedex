import type { Locator, Page } from '@playwright/test';
import { createCategory, expectScore, openCategories, score } from './categories';
import {
  deleteViewing,
  entries,
  lighthouse,
  logViewing,
  midnight,
  openNewViewing,
  openViewing,
  saveChange,
} from './films';
import { csv, diaryCsv, done, fileField, notImported, openDiary, openImport, type Row, reviewsCsv } from './import';
import { tmdbServer } from './import-server';
import { join } from './members';
import { checkAccessibility, expect, test } from './support';
import { type Entry, zip } from './zip';

// Films rated or seen without a date (cinedex issue #47). Every name and film here is invented.

const clocks = 'La Saison des horloges';
const unknownDate = 'Date inconnue';
const aDate = /\d{4}/;

const films: Record<string, Row> = {
  [lighthouse]: { name: lighthouse, year: 1998 },
  [midnight]: { name: midnight, year: 2007 },
  [clocks]: { name: clocks, year: 2019 },
};
const film = (title: string, rest: Partial<Row> = {}): Row => ({ ...(films[title] as Row), ...rest });

// « Date » is the day of logging in every file: it must never become the day of a viewing.
const ratingsCsv = (rows: Row[]) => csv('Date,Name,Year,Letterboxd URI,Rating'.split(','), rows);
const watchedCsv = (rows: Row[]) => csv('Date,Name,Year,Letterboxd URI'.split(','), rows);

type Files = { diary?: Row[]; reviews?: Row[]; ratings?: Row[]; watched?: Row[] };

/** An export holding these files. It has an empty diary.csv, unless `diary` is given as undefined on purpose. */
function exported(files: Files): Entry[] {
  const { diary, reviews, ratings, watched } = { diary: [], ...files };
  return [
    ...(diary ? [{ path: 'diary.csv', content: diaryCsv(diary) }] : []),
    ...(reviews ? [{ path: 'reviews.csv', content: reviewsCsv(reviews) }] : []),
    ...(ratings ? [{ path: 'ratings.csv', content: ratingsCsv(ratings) }] : []),
    ...(watched ? [{ path: 'watched.csv', content: watchedCsv(watched) }] : []),
  ];
}

const main = (page: Page) => page.getByRole('main');
const entry = (page: Page, title: string) => entries(page).filter({ hasText: title });
const listed = (page: Page, title: string) => notImported(page).filter({ hasText: title });

/** The import screen, once it says that the other members see what it adds without a date. */
async function openUndatedImport(page: Page) {
  await openImport(page);
  // Drawn with the heading: no need to wait long for it.
  await expect(main(page)).toContainText(/membres/i, { timeout: 200 });
}

async function importZip(page: Page, files: Files) {
  await openUndatedImport(page);
  await fileField(page).setInputFiles({
    name: 'letterboxd-invented-2026-01-01-utc.zip',
    mimeType: 'application/zip',
    buffer: zip(exported(files)),
  });
  await page.getByRole('button', { name: 'Importer', exact: true }).click();
  await expect(done(page)).toBeVisible();
}

async function expectUndated(item: Locator, note: string | null, review?: string) {
  await expect(item).toHaveCount(1);
  await expect(item).toContainText(unknownDate);
  await expect(item).not.toContainText(aDate);
  await expect(item).toContainText(note ? new RegExp(`${note} (/|sur) 5`) : 'Sans note');
  if (review) await expect(item).toContainText(review);
}

test('A film of ratings.csv or watched.csv alone becomes a viewing without a date, with its note', async ({ page }) => {
  await join(page);
  await importZip(page, {
    diary: [film(lighthouse, { watched: '2026-03-12', rating: '4' })],
    // The first film is in diary.csv: these two files add nothing for it.
    ratings: [film(lighthouse, { rating: '1' }), film(midnight, { rating: '3.5' })],
    watched: [film(lighthouse), film(midnight), film(clocks)],
  });
  await expect(notImported(page)).toHaveCount(0);
  await openDiary(page);
  await expect(entries(page)).toHaveCount(3);
  await expect(entry(page, lighthouse)).toContainText('2026');
  await expect(entry(page, lighthouse)).toContainText(/4 (\/|sur) 5/);
  await expectUndated(entry(page, midnight), '3,5');
  await expectUndated(entry(page, clocks), null);
});

test('A row of diary.csv or reviews.csv without a watched date keeps its note and review', async ({ page }) => {
  await join(page);
  await importZip(page, {
    diary: [film(lighthouse, { rating: '2' })],
    reviews: [film(lighthouse, { rating: '2', review: 'No day known.' }), film(midnight, { review: 'Only here.' })],
  });
  await expect(notImported(page)).toHaveCount(0);
  await openDiary(page);
  await expect(entries(page)).toHaveCount(2);
  await expectUndated(entry(page, lighthouse), '2', 'No day known.');
  await expectUndated(entry(page, midnight), null, 'Only here.');
});

test('A viewing without a date is only added for a film that the diary does not have', async ({ page }) => {
  await join(page);
  await logViewing(page, clocks, { date: '2026-01-05', rating: '5' });
  const files: Files = {
    // One dated and one undated row of the same film.
    diary: [film(lighthouse, { rating: '1' }), film(lighthouse, { watched: '2026-03-12', rating: '4' })],
    ratings: [film(midnight, { rating: '3' }), film(clocks, { rating: '2' })],
    watched: [film(midnight), film(clocks)],
  };
  for (let time = 0; time < 2; time += 1) {
    await importZip(page, files);
    await openDiary(page);
    await expect(entries(page)).toHaveCount(3);
    await expect(entry(page, lighthouse)).toContainText('2026');
    await expectUndated(entry(page, midnight), '3');
    await expect(entry(page, clocks)).toContainText('2026');
  }
});

test('A later import fills a missing note or review without a date, and replaces nothing', async ({ page }) => {
  await join(page);
  await logViewing(page, midnight, { date: '2026-03-14', rating: '3' });
  await importZip(page, { watched: [film(lighthouse)] });
  await importZip(page, { reviews: [film(lighthouse, { review: 'Filled later.' })] });
  // Alone: ratings.csv adds nothing for a film that the same .zip lists in reviews.csv.
  await importZip(page, { ratings: [film(lighthouse, { rating: '4' })] });
  await importZip(page, {
    reviews: [
      film(lighthouse, { rating: '1', review: 'Not this one.' }),
      // The dated viewing of this film has no review, and gets none from a row without a date.
      film(midnight, { rating: '5', review: 'No day for this.' }),
    ],
  });
  await openDiary(page);
  await expect(entries(page)).toHaveCount(2);
  await expectUndated(entry(page, lighthouse), '4', 'Filled later.');
  await expect(entry(page, lighthouse)).not.toContainText('Not this one.');
  await expect(entry(page, midnight)).toContainText(/3 (\/|sur) 5/);
  await expect(entry(page, midnight)).not.toContainText('No day for this.');
});

test('A review without a date that cannot be kept is listed with its film and year', async ({ page }) => {
  await join(page);
  await logViewing(page, clocks, { date: '2026-01-05', rating: '5' });
  const kept = film(midnight, { review: 'Kept once.' });
  await importZip(page, { reviews: [kept] });
  await expect(notImported(page)).toHaveCount(0);
  await importZip(page, {
    diary: [film(lighthouse, { watched: '2026-03-12' })],
    reviews: [
      // The same review again is not lost.
      kept,
      // Its film has a dated viewing in this .zip, then one that was already in the diary.
      film(lighthouse, { review: 'Beside a dated row.' }),
      film(clocks, { review: 'Beside a dated viewing.' }),
    ],
  });
  await expect(notImported(page)).toHaveCount(2);
  await expect(listed(page, lighthouse)).toContainText('1998');
  await expect(listed(page, clocks)).toContainText('2019');
  // Its film has another review.
  await importZip(page, { reviews: [film(midnight, { review: 'Another one.' })] });
  await expect(notImported(page)).toHaveCount(1);
  await expect(listed(page, midnight)).toContainText('2007');
});

test('Without diary.csv in the .zip, ratings.csv and watched.csv are skipped and the screen says so', async ({
  page,
}) => {
  await join(page);
  await importZip(page, {
    diary: undefined,
    reviews: [film(lighthouse, { watched: '2026-03-12', review: 'Dated.' })],
    ratings: [film(midnight, { rating: '3' })],
    watched: [film(lighthouse), film(midnight), film(clocks)],
  });
  await expect(done(page)).toContainText('diary.csv');
  await openDiary(page);
  await expect(entries(page)).toHaveCount(1);
  await expect(entries(page)).toContainText('Dated.');
});

test('A film without a date that matches nothing, or several, is listed and never guessed', async ({ page }) => {
  const server = await tmdbServer([
    { title: 'Écho', year: 1990 },
    { title: 'Écho', year: 1990 },
  ]);
  await server.serve(page.context());
  await join(page);
  const rows: Row[] = [
    { name: 'Écho', year: 1990, rating: '4' },
    { name: 'Nobody Filmed This', year: 2020, rating: '2' },
  ];
  await importZip(page, { ratings: rows, watched: rows });
  await expect(notImported(page)).toHaveCount(2);
  await expect(listed(page, 'Écho')).toContainText('1990');
  await expect(listed(page, 'Nobody Filmed This')).toContainText('2020');
  expect(await server.rows('SELECT count(*) AS n FROM diary_entries')).toEqual([{ n: 0 }]);
});

test('The diary lists viewings without a date after the dated ones, always in the same order', async ({ page }) => {
  await join(page);
  await importZip(page, { watched: [film(midnight), film(clocks)] });
  await logViewing(page, lighthouse, { date: '1999-01-02', rating: '4' });
  await openDiary(page);
  await expect(entries(page)).toHaveText([/Le Phare/, /Date inconnue/, /Date inconnue/]);
  const titles = () => entries(page).getByRole('heading').allTextContents();
  const first = await titles();
  for (let load = 0; load < 2; load += 1) {
    await openDiary(page);
    await expect(entries(page)).toHaveCount(3);
    expect(await titles()).toEqual(first);
  }
});

test('A viewing without a date can be changed, given a date or deleted, and a date stays', async ({
  page,
  baseURL,
}) => {
  await join(page);
  await openCategories(page);
  await createCategory(page, 'Invented sound');
  await importZip(page, { watched: [film(lighthouse), film(midnight)] });
  await openDiary(page);
  await openViewing(page, lighthouse);
  const date = page.getByLabel('Date de visionnage');
  await expect(date).toHaveValue('');
  await page.getByLabel('Critique').fill('Changed, still no day.');
  await score(page, 'Invented sound', 3);
  await saveChange(page);
  await expectUndated(entry(page, lighthouse), '3', 'Changed, still no day.');

  await openViewing(page, lighthouse);
  await expectScore(page, 'Invented sound', 3);
  await date.fill('2026-03-12');
  const request = page.waitForRequest((one) => one.url().includes('/api/entries/') && one.method() === 'POST');
  await saveChange(page);
  const dated = await request;
  await expect(entry(page, lighthouse)).toContainText('2026');

  // A dated viewing keeps a date, on the screen and on the server, and so does a new one.
  const headers = { 'content-type': 'application/json', origin: baseURL ?? '' };
  const data = { ...dated.postDataJSON(), watchedOn: '' };
  for (const url of [dated.url(), `${baseURL}/api/entries`]) {
    expect((await page.request.post(url, { data, headers })).status(), url).toBe(400);
  }
  await openViewing(page, lighthouse);
  await expect(date).toHaveAttribute('required');
  await openNewViewing(page, clocks);
  await expect(date).toHaveAttribute('required');

  await openDiary(page);
  await deleteViewing(page, midnight);
  await expect(entries(page)).toHaveCount(1);
});

test('The import screen says what it adds without a date, and no longer that it is left out', async ({ page }) => {
  await join(page);
  async function check() {
    await expect(main(page)).toContainText(/sans date/i);
    await expect(main(page)).toContainText(/membres[^.]*(voi|verr|visible)|(voi|verr|visible)[^.]*membres/i);
    // Not one of the things that stay out, such as the watchlist.
    await expect(main(page)).not.toContainText(/sans date[^.]*à voir|à voir[^.]*sans date/i);
  }
  await openUndatedImport(page);
  await check();
  await importZip(page, { watched: [film(midnight)] });
  await expect(done(page)).toContainText(/sans date/i);
  await check();
  await checkAccessibility(page);
});

test('A .zip without ratings.csv and watched.csv imports as before, and the privacy page names both', async ({
  page,
}) => {
  await join(page);
  await importZip(page, { diary: [film(lighthouse, { watched: '2026-03-12', rating: '4' })] });
  await openDiary(page);
  await expect(entries(page)).toHaveCount(1);
  await expect(entries(page)).toContainText('2026');
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Confidentialité');
  await expect(main(page)).toContainText('ratings.csv', { timeout: 1000 });
  await expect(main(page)).toContainText('watched.csv');
});
