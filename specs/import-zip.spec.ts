import type { Page, Request } from '@playwright/test';
import { entries, lighthouse, midnight } from './films';
import { diaryCsv, done, fileField, notImported, openDiary, openImport, type Row, reviewsCsv } from './import';
import { tmdbServer } from './import-server';
import { join } from './members';
import { checkAccessibility, expect, test } from './support';
import { type Entry, zip } from './zip';

// Every name, film and address here is invented. The paths are those of a real export (cinedex issue #104).

const rows: Row[] = [
  { name: lighthouse, year: 1998, watched: '2026-03-12', rating: '4' },
  { name: midnight, year: 2007, watched: '2026-02-03', rating: '3' },
];
const reviewed: Row[] = [{ ...(rows[0] as Row), review: 'Kept in the diary.' }];

/** Files of the export that the import of viewings has nothing to take from. */
const profile = 'Date Joined,Username,Email Address\r\n2020-01-01,invented-name,invented@example.com\r\n';
const removed: Row[] = [{ name: lighthouse, year: 1998, watched: '2025-01-01', rating: '1', review: 'Removed.' }];
const list = `Letterboxd list export v7\r\nDate,Name,Tags,URL,Description\r\n2026-01-01,Invented list,,https://boxd.it/x,\r\n\r\nPosition,Name,Year,URL,Description\r\n1,${midnight},2007,https://boxd.it/y,\r\n`;
const others: Entry[] = [
  { path: 'profile.csv', content: profile },
  { path: 'deleted/diary.csv', content: diaryCsv(removed) },
  { path: 'deleted/reviews.csv', content: reviewsCsv(removed) },
  { path: 'orphaned/diary.csv', content: diaryCsv(removed) },
  { path: 'orphaned/reviews.csv', content: reviewsCsv(removed) },
  { path: 'lists/invented-list.csv', content: list },
];

const both: Entry[] = [
  { path: 'diary.csv', content: diaryCsv(rows) },
  { path: 'reviews.csv', content: reviewsCsv(reviewed) },
];

const alert = (page: Page) => page.getByRole('alert');
const isWrite = (request: Request) => request.url().includes('/api/') && request.method() !== 'GET';

/** The import screen, once its field takes a .zip. */
async function openZipImport(page: Page) {
  await openImport(page);
  // Drawn with the heading: a short wait, so that the test fails fast while pending, with room for a slow run.
  await expect(fileField(page)).toHaveAttribute('accept', /\.zip/, { timeout: 1000 });
}

/** On the import screen: chooses this .zip and asks for its import. */
async function sendZip(page: Page, buffer: Buffer) {
  await fileField(page).setInputFiles({
    name: 'letterboxd-invented-2026-01-01-utc.zip',
    mimeType: 'application/zip',
    buffer,
  });
  await page.getByRole('button', { name: 'Importer', exact: true }).click();
}

async function importZip(page: Page, files: Entry[]) {
  await openZipImport(page);
  await sendZip(page, zip(files));
  await expect(done(page)).toBeVisible();
}

test('The field takes the .zip of Letterboxd, and the screen says it needs no unpacking', async ({ page }) => {
  await join(page);
  await openZipImport(page);
  await expect(fileField(page)).toHaveAttribute('accept', /\.csv/);
  await expect(page.getByRole('main')).toContainText(/tel quel|sans (le |la |avoir à le )?décompresser/i);
  await checkAccessibility(page);
});

test('A .zip adds the viewings of diary.csv with the reviews of reviews.csv, once', async ({ page }) => {
  await join(page);
  async function check() {
    await openDiary(page);
    await expect(entries(page)).toHaveCount(2);
    const first = entries(page).filter({ hasText: lighthouse });
    await expect(first).toContainText(/4 (\/|sur) 5/);
    await expect(first).toContainText('Kept in the diary.');
    await expect(entries(page).filter({ hasText: midnight })).toContainText(/3 (\/|sur) 5/);
  }
  await importZip(page, both);
  await expect(notImported(page)).toHaveCount(0);
  await check();
  // The same export again, this time with files that are not compressed.
  await importZip(
    page,
    both.map((file) => ({ ...file, stored: true })),
  );
  await check();
});

test('A .zip with only one of diary.csv and reviews.csv is imported', async ({ page }) => {
  await join(page);
  await importZip(page, [{ path: 'diary.csv', content: diaryCsv(rows.slice(1)) }]);
  await importZip(page, [{ path: 'reviews.csv', content: reviewsCsv(reviewed) }]);
  await openDiary(page);
  await expect(entries(page)).toHaveCount(2);
  await expect(entries(page).filter({ hasText: lighthouse })).toContainText('Kept in the diary.');
});

test('A diary.csv or reviews.csv under deleted or orphaned is never imported, nor a list', async ({ page }) => {
  await join(page);
  // Before and after the files of the root: the order in the .zip does not decide.
  await importZip(page, [...others, ...both, ...others.map((file) => ({ ...file, path: `old/${file.path}` }))]);
  await openDiary(page);
  await expect(entries(page)).toHaveCount(2);
  await expect(page.getByRole('main')).not.toContainText('Removed.');
});

test('A viewing of a .zip that cannot be imported is listed once', async ({ page }) => {
  await join(page);
  const unknown: Row = { name: 'Nobody Filmed This', year: 2020, watched: '2026-03-12' };
  await importZip(page, [
    { path: 'diary.csv', content: diaryCsv([...rows, unknown]) },
    { path: 'reviews.csv', content: reviewsCsv([{ ...unknown, review: 'Unknown too.' }]) },
  ]);
  await expect(notImported(page)).toHaveCount(1);
  await expect(notImported(page)).toContainText('Nobody Filmed This');
});

test('Of a .zip, only the columns needed are sent, and nothing of the profile', async ({ page }) => {
  const server = await tmdbServer([{ title: 'Invented Reel', year: 2001 }]);
  await server.serve(page.context());
  await join(page);
  const sent: string[] = [];
  page.on('request', (request) => {
    if (isWrite(request)) sent.push(request.postData() ?? '');
  });
  const unused = { logged: '1999-09-09', uri: 'https://boxd.it/private-address', tags: 'private-tag' };
  const row = { name: 'Invented Reel', year: 2001, watched: '2026-03-12', rating: '4', review: 'Kept.', ...unused };
  await importZip(page, [
    { path: 'profile.csv', content: profile },
    { path: 'diary.csv', content: diaryCsv([row]) },
    { path: 'reviews.csv', content: reviewsCsv([row]) },
  ]);

  expect(sent.join(), 'what was sent').toContain('Invented Reel');
  const tables = await server.rows(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_%' ESCAPE '\\' AND name NOT LIKE 'sqlite%'",
  );
  const held: unknown[] = [];
  for (const { name } of tables) held.push(await server.rows(`SELECT * FROM ${String(name)}`));
  for (const value of [...Object.values(unused), 'invented-name', 'invented@example.com']) {
    expect(sent.join(), 'what was sent').not.toContain(value);
    expect(JSON.stringify(held), 'what is stored').not.toContain(value);
    expect(server.logs(), 'what is logged').not.toContain(value);
  }
});

test('After a .zip, the screen says what was left out', async ({ page }) => {
  await join(page);
  await importZip(page, both);
  const screen = page.getByRole('main');
  // Films without a date and the watchlist are now added: see import-undated.spec.ts (issue #47) and
  // watchlist.spec.ts (issue #40).
  for (const words of [/j.aime/i, /listes/i, /commentaires/i]) {
    await expect(screen).toContainText(words);
  }
  await checkAccessibility(page);
});

test('A damaged .zip is refused and adds nothing', async ({ page }) => {
  await join(page);
  const good = zip(both);
  const [diary, reviews] = both as [Entry, Entry];
  const files = [
    // Cut before its end.
    good.subarray(0, good.length - 40),
    // The second file cannot be unpacked: the first one is not imported alone.
    zip([diary, { ...reviews, broken: true }]),
    // The second file is cut in the middle of a quoted text.
    zip([diary, { ...reviews, content: `${reviewsCsv(reviewed)}2026-06-30,"Cut off` }]),
  ];
  for (const file of files) {
    // From a screen loaded again, so that the message of the previous file cannot answer for this one.
    await openZipImport(page);
    await sendZip(page, file);
    await expect(alert(page)).toContainText('.zip');
    await expect(alert(page)).toContainText('abîmé');
  }
  await checkAccessibility(page);
  await openDiary(page);
  await expect(page.getByText("Aucun film pour l'instant")).toBeVisible();
});

test('A .zip without diary.csv or reviews.csv at its root is refused', async ({ page }) => {
  await join(page);
  await openZipImport(page);
  await sendZip(page, zip(others));
  await expect(alert(page)).toContainText('.zip');
  await expect(alert(page)).toContainText('diary.csv');
  await expect(alert(page)).toContainText('reviews.csv');
  await openDiary(page);
  await expect(page.getByText("Aucun film pour l'instant")).toBeVisible();
});

test('A .zip with too many files, or too large once unpacked, is refused', async ({ page }) => {
  await join(page);
  const many = Array.from({ length: 1000 }, (_, index) => ({ path: `lists/${index}.csv`, content: '' }));
  const large = { path: 'lists/large.csv', content: Buffer.alloc(21 * 1024 * 1024) };
  for (const file of [zip([...many, ...both]), zip([...both, large])]) {
    await openZipImport(page);
    await sendZip(page, file);
    await expect(alert(page)).toContainText('.zip');
    await expect(alert(page)).toContainText(/trop gros|trop de fichiers/i);
  }
  await openDiary(page);
  await expect(page.getByText("Aucun film pour l'instant")).toBeVisible();
});
