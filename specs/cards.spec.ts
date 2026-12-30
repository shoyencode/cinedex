import { addViewing, card, cards, cardsLink, clocks, dailyTask, editViewing, openCards, save } from './cards';
import { createCategory, openCategories, score } from './categories';
import { deleteViewing, entries, lighthouse, midnight, openNewViewing, openViewing } from './films';
import { join } from './members';
import { privateServer } from './private-server';
import { checkAccessibility, cutData, expect, holdData, test } from './support';

test('A viewing with a note and a review gives its film one card, with its rarity', async ({ page }) => {
  await join(page);
  await openCards(page);
  await expect(page).toHaveTitle('Mes cartes · cinedex');
  await expect(cardsLink(page)).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText(/aucune carte/i)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Chercher un film à ajouter' })).toBeVisible();
  await checkAccessibility(page);

  // A note on one viewing and a review on another do not add up.
  await addViewing(page, midnight, { note: '4' });
  await addViewing(page, midnight, { review: 'Sans note.' });
  await openCards(page);
  await expect(page.getByText(/aucune carte/i)).toBeVisible();

  await addViewing(page, lighthouse, { note: '4', review: 'Très beau.' });
  await addViewing(page, lighthouse, { note: '5', review: 'Encore mieux.' });
  await openCards(page);
  await expect(cards(page)).toHaveCount(1);
  await expect(card(page, lighthouse)).toContainText('1998');
  await expect(card(page, lighthouse)).toContainText('Très rare');
  await expect(card(page, lighthouse).locator('img')).toHaveAttribute('src', /.+/);

  await addViewing(page, midnight, { note: '3', review: 'Long.' });
  await addViewing(page, clocks, { note: '2', review: 'Lent.' });
  // From the diary to the collection, the page is never loaded again.
  await page.evaluate(() => Object.assign(window, { sameDocument: true }));
  await openCards(page);
  await expect(cards(page)).toHaveCount(3);
  await expect(card(page, midnight)).toContainText('Commune');
  await expect(card(page, clocks)).toContainText('Peu commune');
  await checkAccessibility(page);
  expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true);
});

test('A card goes with its last viewing that has both a note and a review', async ({ page }) => {
  await join(page);
  await openCards(page);
  await addViewing(page, lighthouse, { note: '4', review: 'First time.' });
  await addViewing(page, lighthouse, { note: '5', review: 'Second time.' });
  await addViewing(page, midnight, { note: '3', review: 'Only once.' });

  await editViewing(page, 'First time.');
  await page.getByLabel('Critique').fill('');
  await save(page);
  await openCards(page);
  await expect(cards(page)).toHaveCount(2);

  await page.getByRole('link', { name: 'Journal', exact: true }).click();
  await editViewing(page, 'Second time.');
  await page.getByLabel(/^Note/).fill('0');
  await save(page);
  // The diary keeps what was not removed.
  await expect(entries(page).filter({ hasText: 'Second time.' })).toContainText('Sans note');
  await openCards(page);
  await expect(cards(page)).toHaveCount(1);
  await expect(card(page, midnight)).toBeVisible();

  await page.getByRole('link', { name: 'Journal', exact: true }).click();
  await deleteViewing(page, midnight);
  await expect(entries(page)).toHaveCount(2);
  await openCards(page);
  await expect(page.getByText(/aucune carte/i)).toBeVisible();
});

test('A note that comes from category scores earns a card like one set by hand', async ({ page }) => {
  await join(page);
  await openCards(page);
  await openCategories(page);
  await createCategory(page, 'Scénario');
  await openNewViewing(page, lighthouse);
  await page.getByLabel('Date de visionnage').fill('2026-03-12');
  await page.getByLabel('Critique').fill('Très beau.');
  await score(page, 'Scénario', 4);
  await save(page);
  await openCards(page);
  await expect(card(page, lighthouse)).toBeVisible();

  // Without its only score, and with no note set by hand, the viewing has no note left.
  await page.getByRole('link', { name: 'Journal', exact: true }).click();
  await openViewing(page, lighthouse);
  await score(page, 'Scénario', 0);
  await save(page);
  await expect(entries(page)).toContainText(['Sans note']);
  await openCards(page);
  await expect(page.getByText(/aucune carte/i)).toBeVisible();
});

test('A member sees only their own collection, and a visitor sees none', async ({ page, browser }) => {
  await join(page);
  await openCards(page);
  await addViewing(page, lighthouse, { note: '4', review: 'Mine.' });

  const other = await (await browser.newContext()).newPage();
  await join(other);
  await openCards(other);
  await expect(other.getByText(/aucune carte/i)).toBeVisible();
  await addViewing(other, midnight, { note: '3', review: 'Theirs.' });
  await openCards(other);
  await expect(cards(other)).toContainText([midnight]);
  await other.context().close();

  await openCards(page);
  await expect(cards(page)).toContainText([lighthouse]);
  const address = page.url();
  await page.context().clearCookies();
  await page.goto(address);
  await expect(page.getByRole('heading', { level: 2, name: 'Se connecter' })).toBeVisible();
  await expect(cards(page)).toHaveCount(0);
});

test('The collection says when it is loading, and when it could not load', async ({ page }) => {
  await join(page);
  await openCards(page);
  await addViewing(page, lighthouse, { note: '4', review: 'Très beau.' });

  const release = await holdData(page);
  await openCards(page);
  await expect(page.getByRole('status').filter({ hasText: /chargement/i })).toBeVisible();
  release();
  await expect(card(page, lighthouse)).toBeVisible();
  await page.unroute('**/api/**');

  await cutData(page);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mes cartes');
  await expect(page.getByRole('alert').filter({ hasText: /réessayez/i })).toBeVisible();
  await page.unroute('**/api/**');
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(card(page, lighthouse)).toBeVisible();
});

test('The rarity follows the number of TMDB votes, and says when it is not known yet', async ({ page }) => {
  const server = await privateServer();
  await server.serve(page.context());
  await join(page);
  await openCards(page);
  await addViewing(page, lighthouse, { note: '4', review: 'Très beau.' });
  await openCards(page);

  const rarities: [number | null, string][] = [
    [10_000, 'Commune'],
    [9999, 'Peu commune'],
    [2000, 'Peu commune'],
    [1999, 'Rare'],
    [200, 'Rare'],
    [199, 'Très rare'],
    [0, 'Très rare'],
    // As a film saved before cards existed.
    [null, 'Rareté à venir'],
  ];
  for (const [votes, rarity] of rarities) {
    await server.rows(`UPDATE films SET vote_count = ${votes ?? 'NULL'}`);
    await page.reload();
    // The whole word of the rarity: « Rare » is also in « Très rare ».
    await expect(card(page, lighthouse).getByText(rarity, { exact: true })).toBeVisible();
  }
});

test('The daily task fetches missing and old numbers of votes, and clears those it cannot keep', async () => {
  const task = await dailyTask();
  const day = 24 * 60 * 60 * 1000;
  const add = 'INSERT INTO films (tmdb_id, title, vote_count, fetched_at) VALUES (?, ?, ?, ?)';
  const votes = async (id: number) =>
    (await task.rows('SELECT vote_count AS votes FROM films WHERE tmdb_id = ?', id))[0]?.votes;
  try {
    // Saved before cards existed, recently: no number yet.
    await task.rows(add, 900001, lighthouse, null, Date.now() - day);
    // Fetched more than 5 months ago, with a number that is no longer right.
    await task.rows(add, 900002, midnight, 1, Date.now() - 151 * day);
    await task.run();
    expect(await votes(900001), 'votes of the very rare film').toBeLessThan(200);
    expect(await votes(900002), 'votes of the common film').toBeGreaterThanOrEqual(10_000);

    // Films that TMDB cannot give, more of them than one run asks for: none keeps its number after 170 days.
    for (let id = 1; id <= 25; id += 1) await task.rows(add, id, `Gone ${id}`, 5000, Date.now() - 171 * day);
    await task.run();
    const kept = await task.rows('SELECT tmdb_id FROM films WHERE tmdb_id <= 25 AND vote_count IS NOT NULL');
    expect(kept).toEqual([]);
  } finally {
    await task.stop();
  }
});
