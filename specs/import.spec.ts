import type { Page, Request } from '@playwright/test';
import { save } from './cards';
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
import {
  csv,
  diaryColumns,
  diaryCsv,
  done,
  fileField,
  importFile,
  importTitle,
  notImported,
  openDiary,
  openImport,
  type Row,
  reviewColumns,
  reviewsCsv,
  send,
} from './import';
import { type Film, tmdbServer } from './import-server';
import { join } from './members';
import { checkAccessibility, expect, test } from './support';

const clocks = 'La Saison des horloges';
const march = /12 mars 2026|12\/03\/2026/;
const entry = (page: Page, title: string) => entries(page).filter({ hasText: title });

/**
 * Invented films of distinct titles, with a row of diary.csv for each. With `english`, the name in the file is only
 * the English title of the film: finding it may take a search in each language.
 */
function many(count: number, { english = false } = {}) {
  const films: Film[] = [];
  const rows: Row[] = [];
  for (let index = 1; index <= count; index += 1) {
    const number = String(index).padStart(4, '0');
    const title = `Invented Reel ${number}`;
    const translated = { title: `Bobine inventée ${number}`, en: title, original: `Rullo inventato ${number}` };
    films.push({ ...(english ? translated : { title }), year: 2001 });
    rows.push({ name: title, year: 2001, watched: '2026-03-12', rating: '3' });
  }
  return { films, rows };
}

/** A member on a server where TMDB knows these films. */
async function joinWith(page: Page, films: Film[]) {
  const server = await tmdbServer(films);
  await server.serve(page.context());
  await join(page);
  return server;
}

/** The requests of the page that carry something to the server. */
const isWrite = (request: Request) => request.url().includes('/api/') && request.method() !== 'GET';

test('A member finds the import in their account, with how to get the file from Letterboxd', async ({ page }) => {
  await join(page);
  await openImport(page);
  await expect(page).toHaveTitle(`${importTitle} · cinedex`);
  const screen = page.getByRole('main');
  await expect(screen).toContainText('Export your data');
  await expect(screen).toContainText(/décompress|dézipp/i);
  // These folders of the export hold files of the same names, with what was removed: the screen warns about them.
  await expect(screen).toContainText('deleted');
  await expect(screen).toContainText('orphaned');
  await expect(fileField(page)).toBeVisible();
  await checkAccessibility(page);

  await send(page, diaryCsv([{ name: 'Nobody Filmed This', year: 2020, watched: '2026-03-12' }]));
  await expect(done(page)).toBeVisible();
  await expect(notImported(page)).toHaveCount(1);
  await checkAccessibility(page);

  await send(page, 'Title\nNobody\n');
  await expect(page.getByRole('alert')).toBeVisible();
  await checkAccessibility(page);
});

test('Each row of diary.csv becomes a viewing with its date and note', async ({ page }) => {
  await join(page);
  await importFile(
    page,
    diaryCsv([
      // « Date » is the day the row was logged: the viewing takes the watched date.
      { name: lighthouse, year: 1998, logged: '2026-04-01', watched: '2026-03-12', rating: '3.5' },
      { name: midnight, year: 2007, watched: '2026-02-03' },
    ]),
  );
  await expect(notImported(page)).toHaveCount(0);
  await openDiary(page);
  await expect(entries(page)).toHaveCount(2);
  await expect(entry(page, lighthouse)).toContainText(march);
  await expect(entry(page, lighthouse)).toContainText('3,5');
  await expect(entry(page, midnight)).toContainText(/3 février 2026|03\/02\/2026/);
  await expect(entry(page, midnight)).toContainText('Sans note');
});

test('reviews.csv adds the review to its viewing, whatever the order of the columns', async ({ page }) => {
  await join(page);
  const review = 'Une "lumière", faible.\nPuis vive — très vive.';
  const columns = [...reviewColumns].reverse().concat('A column of tomorrow');
  const file = csv(columns, [{ name: lighthouse, year: 1998, watched: '2026-03-12', rating: '4.5', review }]);
  // As a spreadsheet may save it again: with a byte order mark, which the export itself does not have.
  await importFile(page, `\uFEFF${file}`, 'reviews.csv');
  await openDiary(page);
  await expect(entries(page)).toHaveCount(1);
  await expect(entries(page)).toContainText('4,5');
  await expect(entries(page)).toContainText('Une "lumière", faible.');
  await expect(entries(page)).toContainText('Puis vive — très vive.');
});

test('Importing adds nothing twice, fills what is missing and replaces nothing the member wrote', async ({ page }) => {
  await join(page);
  // By hand: a note without a review, and a review without a note.
  await logViewing(page, lighthouse, { date: '2026-03-12', rating: '4' });
  await openNewViewing(page, midnight);
  await page.getByLabel('Date de visionnage').fill('2026-03-14');
  await page.getByLabel('Critique').fill('Written by hand.');
  await save(page);
  await expect(entry(page, midnight)).toContainText('Sans note');
  const rows: Row[] = [
    { name: lighthouse, year: 1998, watched: '2026-03-12', rating: '2', review: 'From the file.' },
    { name: midnight, year: 2007, watched: '2026-03-14', rating: '3.5', review: 'Not this one.' },
    // Twice the same film on the same day: one viewing, and the second row only fills what the first lacks.
    { name: clocks, year: 2019, watched: '2026-01-05', rating: '1' },
    { name: clocks, year: 2019, watched: '2026-01-05', rating: '5', review: 'Second row.' },
    { name: clocks, year: 2019, watched: '2026-01-05', review: 'Third row.' },
    // The same film another day is another viewing.
    { name: lighthouse, year: 1998, watched: '2026-04-20', rating: '5', rewatch: 'Yes' },
  ];
  async function check() {
    await openDiary(page);
    await expect(entries(page)).toHaveCount(4);
    const first = entry(page, lighthouse).filter({ hasText: march });
    await expect(first).toContainText(/4 (\/|sur) 5/);
    await expect(first).toContainText('From the file.');
    await expect(entry(page, midnight)).toContainText('3,5');
    await expect(entry(page, midnight)).toContainText('Written by hand.');
    await expect(entry(page, clocks)).toContainText(/1 (\/|sur) 5/);
    await expect(entry(page, clocks)).toContainText('Second row.');
    await expect(entries(page).filter({ hasText: 'Third row.' })).toHaveCount(0);
    await expect(entries(page).filter({ hasText: 'Not this one.' })).toHaveCount(0);
  }
  // diary.csv has no review: the viewings added by hand only get the missing note.
  await importFile(page, diaryCsv(rows));
  await importFile(page, reviewsCsv(rows), 'reviews.csv');
  await check();
  await importFile(page, reviewsCsv(rows), 'reviews.csv');
  await importFile(page, diaryCsv(rows));
  await check();
});

test('A viewing that was deleted, or whose date changed, comes back with the next import', async ({ page }) => {
  await join(page);
  const file = diaryCsv([
    { name: lighthouse, year: 1998, watched: '2026-03-12', rating: '4' },
    { name: midnight, year: 2007, watched: '2026-03-14', rating: '3' },
  ]);
  await importFile(page, file);
  await openDiary(page);
  await deleteViewing(page, lighthouse);
  await expect(entries(page)).toHaveCount(1);
  await openViewing(page, midnight);
  await page.getByLabel('Date de visionnage').fill('2026-04-02');
  await saveChange(page);

  await importFile(page, file);
  await openDiary(page);
  await expect(entries(page)).toHaveCount(3);
  await expect(entry(page, lighthouse)).toContainText(march);
  await expect(entry(page, midnight).filter({ hasText: /2 avril 2026|02\/04\/2026/ })).toHaveCount(1);
  await expect(entry(page, midnight).filter({ hasText: /14 mars 2026|14\/03\/2026/ })).toHaveCount(1);
});

test('A film is found by its French, English or original title and its year, and never guessed', async ({ page }) => {
  const server = await joinWith(page, [
    { title: 'Le Verger des marées', en: 'The Orchard of Tides', original: 'Il frutteto delle maree', year: 2011 },
    { title: "La Maison d'ambre", year: 2004 },
    { title: 'Écho', en: 'Echo', year: 1990 },
    { title: 'Écho', en: 'Echo', year: 2010 },
    { title: 'Port jumeau', en: 'Twin Harbour', year: 2003 },
    { title: 'Twin Harbour', year: 2003 },
    { title: 'Le Jardin de verre', en: 'The Glass Garden', year: 2016 },
    { title: 'Été à Clairmont', year: 2012 },
  ]);
  const watched = '2026-03-12';
  await importFile(
    page,
    diaryCsv([
      // The same film by its English, original and French titles, on three days.
      { name: 'The Orchard of Tides', year: 2011, watched },
      { name: 'Il frutteto delle maree', year: 2011, watched: '2026-03-14' },
      { name: 'Le Verger des marées', year: 2011, watched: '2026-03-15' },
      { name: 'ete a clairmont', year: 2012, watched },
      // Neither the case, the accents nor the punctuation count.
      { name: 'la maison d’ambre', year: 2004, watched },
      { name: 'Echo', year: 2010, watched },
      // Two films answer to it, then a year too early, a part of a title and an unknown film.
      { name: 'Twin Harbour', year: 2003, watched },
      { name: 'The Glass Garden', year: 2015, watched },
      { name: 'The Glass', year: 2016, watched },
      { name: 'Nobody Filmed This', year: 2020, watched },
      // Without a year, even the only film of this name would be a guess.
      { name: "La Maison d'ambre", watched: '2026-03-13' },
    ]),
  );
  await expect(notImported(page)).toHaveCount(5);
  await expect(notImported(page).filter({ hasText: "La Maison d'ambre" })).toHaveCount(1);
  for (const [name, year] of [
    ['Twin Harbour', '2003'],
    ['The Glass Garden', '2015'],
    ['The Glass', '2016'],
    ['Nobody Filmed This', '2020'],
  ]) {
    const listed = notImported(page).filter({ has: page.getByText(new RegExp(`${name}\\b.*${year}`)) });
    await expect(listed.first()).toBeVisible();
  }
  const films = await server.rows('SELECT film_id AS id FROM diary_entries ORDER BY film_id');
  expect(films.map((film) => film.id)).toEqual([1, 1, 1, 2, 4, 8]);
  await openDiary(page);
  await expect(entry(page, 'Le Verger des marées')).toHaveCount(3);
});

test('A row without a watched date, or that the diary refuses, is listed and the others are added', async ({
  page,
}) => {
  const good = { name: lighthouse, year: 1998, watched: '2026-03-12', review: 'x'.repeat(5000) };
  const refused: Row[] = [
    { name: 'Without A Day', year: 2001, logged: '2026-03-12' },
    { name: 'Impossible Day', year: 2002, watched: '2026-02-30' },
    { name: 'Not Yet Seen', year: 2003, watched: '2999-01-01' },
    { name: 'Before Cinema', year: 2004, watched: '1700-01-01' },
    // Tomorrow is the last day the diary takes.
    { name: 'Later This Week', year: 2009, watched: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10) },
    { name: 'Odd Note', year: 2005, watched: '2026-03-12', rating: '3.7' },
    { name: 'Too Many Stars', year: 2006, watched: '2026-03-12', rating: '6' },
    { name: 'No Star At All', year: 2008, watched: '2026-03-12', rating: '0' },
    { name: midnight, year: 2007, watched: '2026-03-12', review: 'x'.repeat(5001) },
  ];
  // TMDB knows every film named: only the date, the note or the review can refuse a row.
  await joinWith(
    page,
    [...refused, good].map(({ name, year }) => ({ title: name, year: year ?? 0 })),
  );
  await importFile(page, reviewsCsv([...refused, good]), 'reviews.csv');
  await expect(notImported(page)).toHaveCount(refused.length);
  for (const { name, year } of refused) {
    await expect(notImported(page).filter({ hasText: name })).toContainText(String(year));
  }
  await openDiary(page);
  await expect(entries(page)).toHaveCount(1);
  await expect(entries(page)).toContainText(lighthouse);
});

test('A file without the expected columns, or unreadable, is refused and adds nothing', async ({ page }) => {
  await join(page);
  await openImport(page);
  const row = { name: lighthouse, year: 1998, watched: '2026-03-12', rating: '4' };
  const without = (column: string) =>
    csv(
      diaryColumns.filter((one) => one !== column),
      [row],
    );
  const files = [
    ...['Name', 'Year', 'Rating', 'Watched Date'].map(without),
    // Another file of the export, which holds a name and an email address.
    'Username,Email Address\r\nInvented,invented@example.com\r\n',
    // The export itself, not unzipped.
    'PK\u0003\u0004\u0000\u0000\u0008\u0000diary.csv\u0000\u0001\u0002',
    // Cut in the middle of a quoted text, after a row that reads well.
    `${diaryCsv([row])}2026-06-30,"Cut off`,
    '',
  ];
  for (const file of files) {
    // From a screen loaded again, so that the message of the previous file cannot answer for this one.
    await openImport(page);
    await send(page, file);
    await expect(page.getByRole('alert')).toContainText('diary.csv');
  }
  await openDiary(page);
  await expect(page.getByText("Aucun film pour l'instant")).toBeVisible();
});

test('A history of 500 rows goes through in several requests, with its progress shown', async ({ page }) => {
  test.setTimeout(90_000);
  const { films, rows } = many(500, { english: true });
  const server = await joinWith(page, films);
  await openImport(page);

  // The second request of the import waits, so that the progress can be seen.
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let writes = 0;
  await page.route('**/api/**', async (route) => {
    if (isWrite(route.request()) && ++writes === 2) await released;
    await route.fallback();
  });
  await send(page, diaryCsv(rows));
  await expect(page.getByRole('progressbar')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /\d+ (sur|\/) 500/ })).toBeVisible();
  release();
  await expect(done(page)).toBeVisible({ timeout: 60_000 });
  await expect(notImported(page)).toHaveCount(0);

  expect(writes).toBeGreaterThan(1);
  // The free tier of Cloudflare allows 50 outgoing calls for one request.
  expect(Math.max(...server.perRequest())).toBeLessThanOrEqual(50);
  expect(await server.rows('SELECT count(DISTINCT film_id) AS films, count(*) AS n FROM diary_entries')).toEqual([
    { films: 500, n: 500 },
  ]);
});

test('When TMDB has too many requests, the import waits, goes on and skips no row', async ({ page }) => {
  const { films, rows } = many(60);
  const server = await joinWith(page, films);
  await openImport(page);
  server.beBusy(10);
  await send(page, diaryCsv(rows));
  await expect(done(page)).toBeVisible({ timeout: 12_000 });
  await expect(notImported(page)).toHaveCount(0);
  expect(await server.rows('SELECT count(*) AS n FROM diary_entries')).toEqual([{ n: 60 }]);
  // Refused once, it does not press on: only the calls already on their way may still arrive.
  expect(server.callsWhileBusy()).toBeLessThanOrEqual(10);
});

test('When TMDB keeps refusing, the import stops with a message, and importing again finishes', async ({ page }) => {
  test.setTimeout(60_000);
  const { films, rows } = many(30);
  const server = await joinWith(page, films);
  await openImport(page);
  server.beBusy(10, Number.POSITIVE_INFINITY);
  await send(page, diaryCsv(rows));
  // It waits and tries again a few times before it gives up.
  await expect(page.getByRole('alert')).toContainText(/réessayez|relancez/i, { timeout: 40_000 });
  await expect(done(page)).toHaveCount(0);

  server.beFree();
  await importFile(page, diaryCsv(rows));
  expect(await server.rows('SELECT count(DISTINCT film_id) AS films, count(*) AS n FROM diary_entries')).toEqual([
    { films: 30, n: 30 },
  ]);
});

test('An interrupted import says so, and importing again finishes the job', async ({ page }) => {
  const { films, rows } = many(120);
  const server = await joinWith(page, films);
  await openImport(page);
  let writes = 0;
  await page.route('**/api/**', async (route) => {
    if (isWrite(route.request()) && ++writes > 1) await route.abort();
    else await route.fallback();
  });
  await send(page, diaryCsv(rows));
  await expect(page.getByRole('alert')).toContainText(/réessayez|relancez/i);
  await expect(done(page)).toHaveCount(0);
  const [before] = await server.rows('SELECT count(*) AS n FROM diary_entries');
  expect(before?.n).toBeGreaterThan(0);
  expect(before?.n).toBeLessThan(120);

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await importFile(page, diaryCsv(rows));
  expect(await server.rows('SELECT count(DISTINCT film_id) AS films, count(*) AS n FROM diary_entries')).toEqual([
    { films: 120, n: 120 },
  ]);
});

test('The file stays in the browser: only the columns needed are sent, and no copy is kept', async ({ page }) => {
  const server = await joinWith(page, [{ title: 'Invented Reel', year: 2001 }]);
  const sent: string[] = [];
  page.on('request', (request) => {
    if (isWrite(request)) sent.push(request.postData() ?? '');
  });
  const unused = { logged: '1999-09-09', uri: 'https://boxd.it/private-address', tags: 'private-tag' };
  const row = { name: 'Invented Reel', year: 2001, watched: '2026-03-12', rating: '4', review: 'Kept.', ...unused };
  await importFile(page, reviewsCsv([row]), 'reviews.csv');

  expect(sent.join(), 'what was sent').toContain('Invented Reel');
  const tables = await server.rows(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_%' ESCAPE '\\' AND name NOT LIKE 'sqlite%'",
  );
  const held: unknown[] = [];
  for (const { name } of tables) held.push(await server.rows(`SELECT * FROM ${String(name)}`));
  for (const value of Object.values(unused)) {
    expect(sent.join(), 'what was sent').not.toContain(value);
    expect(JSON.stringify(held), 'what is stored').not.toContain(value);
    expect(server.logs(), 'what is logged').not.toContain(value);
  }
  expect(server.logs()).not.toContain('Kept.');
});

test('A member imports into their own diary only, and a visitor imports nothing', async ({
  page,
  browser,
  playwright,
  baseURL,
}) => {
  await join(page);
  await openImport(page);
  const writes: { url: string; data: string }[] = [];
  page.on('request', (request) => {
    if (isWrite(request)) writes.push({ url: request.url(), data: request.postData() ?? '' });
  });
  await send(page, diaryCsv([{ name: lighthouse, year: 1998, watched: '2026-03-12', rating: '4' }]));
  await expect(done(page)).toBeVisible();
  expect(writes.length, 'requests of the import').toBeGreaterThan(0);
  await openDiary(page);
  await deleteViewing(page, lighthouse);
  await expect(entries(page)).toHaveCount(0);

  const other = await (await browser.newContext()).newPage();
  await join(other);
  const anonymous = await playwright.request.newContext({ baseURL });
  const headers = { 'content-type': 'application/json', origin: baseURL ?? '' };
  for (const { url, data } of writes) {
    expect([401, 403], `status of ${url}`).toContain((await anonymous.post(url, { data, headers })).status());
    // The same request by another member never reaches the diary of the first.
    await other.request.post(url, { data, headers });
  }
  await anonymous.dispose();
  await other.context().close();
  await openDiary(page);
  await expect(page.getByText("Aucun film pour l'instant")).toBeVisible();
});
