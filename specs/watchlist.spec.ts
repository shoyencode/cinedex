import type { Page } from '@playwright/test';
import { deleteAccount, download, openAccount, openMyData, otherPerson } from './account';
import { entries, lighthouse, midnight } from './films';
import { csv, diaryCsv, done, fileField, notImported, openDiary, openImport, type Row } from './import';
import { tmdbServer } from './import-server';
import { join } from './members';
import { checkAccessibility, cutData, expect, holdData, test } from './support';
import { type Entry, zip } from './zip';

// The Letterboxd watchlist (cinedex issue #40). Every name and film here is invented.

const clocks = 'La Saison des horloges';
const title = 'Films à voir';

const onList: Record<string, Row> = {
  [lighthouse]: { name: lighthouse, year: 1998 },
  [midnight]: { name: midnight, year: 2007 },
  [clocks]: { name: clocks, year: 2019 },
};
const film = (name: string) => onList[name] as Row;

// « Date » is the day the film was put on the list: it is not used.
const watchlistCsv = (rows: Row[]) => csv('Date,Name,Year,Letterboxd URI'.split(','), rows);

/** An export with these films on its watchlist, beside a diary.csv. */
const exported = (rows: Row[], diary: Row[] = []): Entry[] => [
  { path: 'diary.csv', content: diaryCsv(diary) },
  { path: 'watchlist.csv', content: watchlistCsv(rows) },
];

const main = (page: Page) => page.getByRole('main');
const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const items = (page: Page) => page.getByRole('list', { name: title }).getByRole('listitem');
const item = (page: Page, name: string) => items(page).filter({ hasText: name });
const removeButton = (page: Page, name: string) => item(page, name).getByRole('button', { name: /Retirer|Supprimer/ });

/** Everything the server of a test keeps, table by table. */
async function stored(server: Awaited<ReturnType<typeof tmdbServer>>) {
  const tables = await server.rows(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_%' ESCAPE '\\' AND name NOT LIKE 'sqlite%'",
  );
  const kept: unknown[] = [];
  for (const { name } of tables) kept.push(await server.rows(`SELECT * FROM ${String(name)}`));
  return JSON.stringify(kept);
}

/** From any signed-in screen: follows « Mon compte » to the watchlist. */
async function openWatchlist(page: Page) {
  await page.goto('/diary');
  await expect(heading(page)).toHaveText('Mon journal');
  await openAccount(page);
  const link = page.getByRole('link', { name: title, exact: true });
  // Drawn with the rest of the account: no need to wait long for it.
  await expect(link).toBeVisible({ timeout: 200 });
  await link.click();
  await expect(heading(page)).toHaveText(title);
}

async function importZip(page: Page, files: Entry[]) {
  // First, so that a test fails at once while there is no watchlist.
  await openWatchlist(page);
  await openImport(page);
  await fileField(page).setInputFiles({
    name: 'letterboxd-invented-2026-01-01-utc.zip',
    mimeType: 'application/zip',
    buffer: zip(files),
  });
  await page.getByRole('button', { name: 'Importer', exact: true }).click();
  await expect(done(page)).toBeVisible();
}

async function expectWatchlist(page: Page, names: string[]) {
  await openWatchlist(page);
  await expect(items(page)).toHaveCount(names.length);
  for (const name of names) await expect(item(page, name)).toHaveCount(1);
}

async function remove(page: Page, name: string) {
  page.once('dialog', (dialog) => dialog.accept());
  await removeButton(page, name).click();
  await expect(item(page, name)).toHaveCount(0);
}

test('A .zip adds the films of its watchlist.csv, once, and never those of deleted or orphaned', async ({ page }) => {
  await join(page);
  const removed = watchlistCsv([film(clocks)]);
  const files: Entry[] = [
    { path: 'deleted/watchlist.csv', content: removed },
    ...exported([film(lighthouse), film(midnight)]),
    { path: 'orphaned/watchlist.csv', content: removed },
  ];
  for (let time = 0; time < 2; time += 1) {
    await importZip(page, files);
    await expectWatchlist(page, [lighthouse, midnight]);
  }
});

test('A film of the watchlist that matches nothing, or several, or has no year, is listed', async ({ page }) => {
  const server = await tmdbServer([
    { title: 'Écho', year: 1990 },
    { title: 'Écho', year: 1990 },
    { title: 'Invented Reel', year: 2001 },
  ]);
  await server.serve(page.context());
  await join(page);
  await importZip(
    page,
    exported([{ name: 'Écho', year: 1990 }, { name: 'Nobody Filmed This', year: 2020 }, { name: 'Invented Reel' }]),
  );
  await expect(notImported(page)).toHaveCount(3);
  for (const name of ['Écho', 'Nobody Filmed This', 'Invented Reel']) {
    await expect(notImported(page).filter({ hasText: name })).toHaveCount(1);
  }
  await openWatchlist(page);
  await expect(main(page).getByRole('link', { name: /Importer/ })).toBeVisible();
  await expect(items(page)).toHaveCount(0);
});

test('A long watchlist is added in full, even when TMDB asks to wait', async ({ page }) => {
  const names = Array.from({ length: 40 }, (_, at) => `Invented Reel ${at + 100}`);
  const server = await tmdbServer(names.map((name) => ({ title: name, year: 2001 })));
  await server.serve(page.context());
  await join(page);
  server.beBusy(20);
  await importZip(page, exported(names.map((name) => ({ name, year: 2001 }))));
  await expect(notImported(page)).toHaveCount(0);
  // What one request of the free tier can ask outside.
  expect(Math.max(...server.perRequest())).toBeLessThanOrEqual(50);
  await openWatchlist(page);
  await expect(items(page)).toHaveCount(40);
});

test('The date of a row of the watchlist is neither sent nor kept', async ({ page }) => {
  const server = await tmdbServer([{ title: 'Invented Reel', year: 2001 }]);
  await server.serve(page.context());
  await join(page);
  const sent: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/') && request.method() !== 'GET') sent.push(request.postData() ?? '');
  });
  const unused = { logged: '1999-09-09', uri: 'https://boxd.it/private-address' };
  await importZip(page, exported([{ name: 'Invented Reel', year: 2001, ...unused }]));
  await expectWatchlist(page, ['Invented Reel']);
  await expect(main(page)).not.toContainText('1999');
  expect(sent.join(), 'what was sent').toContain('Invented Reel');
  const kept = await stored(server);
  // The date as text, and as a number of milliseconds or of seconds.
  for (const value of [unused.logged, unused.uri, String(Date.parse(unused.logged) / 1000)]) {
    expect(sent.join(), 'what was sent').not.toContain(value);
    expect(kept, 'what is stored').not.toContain(value);
  }
});

test('A row of the watchlist never creates a viewing', async ({ page }) => {
  await join(page);
  const sentAsViewings: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/api/import')) sentAsViewings.push(request.postData() ?? '');
  });
  await importZip(page, exported([film(midnight), film(clocks)]));
  // An older server would read them there as viewings.
  expect(sentAsViewings.join()).not.toContain(midnight);
  await expectWatchlist(page, [midnight, clocks]);
  await openDiary(page);
  await expect(main(page)).toContainText(/Chercher un film|Aucun/i);
  await expect(entries(page)).toHaveCount(0);
});

test('« Mon compte » leads to the films to see, with poster, title and year, in a steady order', async ({ page }) => {
  await join(page);
  // A film already in the diary stays on the list.
  const files = exported(
    [film(clocks), film(lighthouse), film(midnight)],
    [{ ...film(lighthouse), watched: '2026-03-12' }],
  );
  await importZip(page, files);
  await expectWatchlist(page, [lighthouse, midnight, clocks]);
  await expect(page).toHaveTitle(`${title} · cinedex`);
  await expect(item(page, lighthouse)).toContainText('1998');
  await expect(item(page, midnight)).toContainText('2007');
  await expect(item(page, lighthouse).locator('img')).toHaveAttribute('src', /.+/);
  const first = await items(page).allInnerTexts();
  for (let load = 0; load < 2; load += 1) {
    await page.reload();
    await expect(items(page)).toHaveCount(3);
    expect(await items(page).allInnerTexts()).toEqual(first);
  }
});

test('A member removes a film to see, and the screen says that an import can bring it back', async ({ page }) => {
  await join(page);
  const files = exported([film(lighthouse), film(midnight)]);
  await importZip(page, files);
  await openWatchlist(page);
  await expect(main(page)).toContainText(
    /import[^.]*(revien|réappara|de nouveau|à nouveau)|(revien|réappara|de nouveau|à nouveau)[^.]*import/i,
  );
  await remove(page, lighthouse);
  await expectWatchlist(page, [midnight]);
  await importZip(page, files);
  await expectWatchlist(page, [lighthouse, midnight]);
});

test('A member can never read or change the films to see of another', async ({ page, browser, request, baseURL }) => {
  const name = await join(page);
  await importZip(page, exported([film(midnight)]));
  const reads: string[] = [];
  page.on('request', (sent) => {
    if (sent.url().includes('/api/') && !sent.url().endsWith('/api/me') && sent.method() === 'GET') {
      reads.push(sent.url());
    }
  });
  await expectWatchlist(page, [midnight]);
  expect(reads.length, 'what the screen reads').toBeGreaterThan(0);
  const addresses = [...reads];

  // What would remove the film never reaches the server: somebody else sends it below.
  await page.route('**/api/**', (route) =>
    route.request().method() === 'GET' ? route.continue() : route.fulfill({ json: {} }),
  );
  const sending = page.waitForRequest((sent) => sent.url().includes('/api/') && sent.method() !== 'GET');
  page.once('dialog', (dialog) => dialog.accept());
  await removeButton(page, midnight).click();
  const removal = await sending;
  await page.unroute('**/api/**');

  const other = await otherPerson(browser);
  await join(other);
  await openWatchlist(other);
  await expect(main(other).getByRole('link', { name: /Importer/ })).toBeVisible();
  await expect(items(other)).toHaveCount(0);
  for (const address of addresses) {
    expect(await (await other.request.get(address)).text(), address).not.toContain(midnight);
    expect((await request.get(address)).status(), address).toBe(401);
  }
  await other.request.fetch(removal.url(), {
    method: removal.method(),
    data: removal.postData() ?? undefined,
    headers: { 'content-type': 'application/json', origin: baseURL ?? '' },
  });
  await other.goto('/members');
  await other.getByRole('link', { name }).click();
  await expect(heading(other)).toContainText(name);
  await expect(main(other)).not.toContainText(midnight);
  const id = new URL(other.url()).pathname.split('/').at(-1);
  expect(await (await other.request.get(`/api/members/${id}`)).text()).not.toContain(midnight);
  await other.context().close();

  await page.reload();
  await expect(item(page, midnight)).toHaveCount(1);
});

test('The export holds the films to see', async ({ page }) => {
  await join(page);
  await importZip(page, exported([film(midnight)]));
  await openMyData(page);
  expect((await download(page)).text).toContain(midnight);
});

test('Deleting the account removes the films to see', async ({ page }) => {
  const server = await tmdbServer([{ title: 'Invented Reel', year: 2001 }]);
  await server.serve(page.context());
  await join(page);
  await importZip(page, exported([{ name: 'Invented Reel', year: 2001 }]));
  await expectWatchlist(page, ['Invented Reel']);
  const [member] = await server.rows('SELECT id FROM members');
  await openMyData(page);
  await deleteAccount(page);
  expect(await stored(server)).not.toContain(String(member?.id));
});

test('The screen of the films to see is accessible, and says when it loads or fails', async ({ page }) => {
  await join(page);
  await openWatchlist(page);
  await expect(main(page).getByRole('link', { name: /Importer/ })).toBeVisible();
  await checkAccessibility(page);
  await importZip(page, exported([film(midnight)]));

  await page.goto('/account');
  const release = await holdData(page);
  await page.getByRole('link', { name: title, exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /chargement/i })).toBeVisible();
  release();
  await expect(item(page, midnight)).toBeVisible();
  await checkAccessibility(page);
  await page.unroute('**/api/**');

  await cutData(page);
  await page.reload();
  await expect(heading(page)).toHaveText(title);
  await expect(page.getByRole('alert').filter({ hasText: /réessayez/i })).toBeVisible();
  await page.unroute('**/api/**');
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(item(page, midnight)).toBeVisible();
});

test('A film to see whose TMDB data is old is fetched again', async ({ page }) => {
  const server = await tmdbServer([{ title: 'Invented Reel', year: 2001 }]);
  await server.serve(page.context());
  await join(page);
  await importZip(page, exported([{ name: 'Invented Reel', year: 2001 }]));
  await server.rows("UPDATE films SET title = 'Old Invented Title', fetched_at = 0");
  await expectWatchlist(page, ['Invented Reel']);
});

test('The import no longer says that the watchlist is left out', async ({ page }) => {
  await join(page);
  async function check() {
    await expect(main(page)).not.toContainText(
      /(pas (encore )?importé|ne sont pas)[^.]*à voir|à voir[^.]*(pas (encore )?importé|n’est pas|n'est pas)/i,
    );
  }
  await importZip(page, exported([film(midnight)]));
  await check();
  await openImport(page);
  await check();
});

test('The privacy page and « Mes données » name the watchlist', async ({ page }) => {
  await join(page);
  const named = /(films|liste) à voir/i;
  await page.goto('/privacy');
  await expect(heading(page)).toHaveText('Confidentialité');
  await expect(main(page)).toContainText(named, { timeout: 1000 });
  await openMyData(page);
  await expect(main(page)).toContainText(named, { timeout: 1000 });
});
