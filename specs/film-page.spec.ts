import type { Page } from '@playwright/test';
import { cards, clocks, openCards } from './cards';
import { entries, fillViewing, lighthouse, popular, results, search, toReview } from './films';
import { join } from './members';
import { privateServer } from './private-server';
import { checkAccessibility, cutData, expect, holdData, test } from './support';

const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const rating = (page: Page) => page.getByRole('region', { name: 'Note globale' });
const reviews = (page: Page) => page.getByRole('list', { name: 'Critiques' }).getByRole('listitem');
const toWin = (page: Page) => page.getByText('Carte à gagner');
const won = (page: Page) => page.getByRole('status').filter({ hasText: 'Carte gagnée' });
const change = (page: Page) => page.getByRole('main').getByRole('link', { name: /^Modifier/ });
const navigation = (page: Page) => page.getByRole('navigation', { name: 'Écrans' });

/** Presses a film of a list. The film is there first: before the page exists, only its name is missing. */
async function press(film: ReturnType<typeof results>) {
  await expect(film).toBeVisible();
  await film.getByRole('link', { name: /Voir le film/ }).click({ timeout: 1000 });
}

async function openFilm(page: Page, title: string) {
  await search(page, title);
  await press(results(page).filter({ hasText: title }));
  await expect(heading(page)).toHaveText(title);
}

async function save(page: Page, review?: string) {
  await expect(page.getByLabel('Date de visionnage')).toBeVisible();
  await fillViewing(page, { date: '2026-03-12', rating: '4.5', review });
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByLabel('Date de visionnage')).toHaveCount(0);
  await expect(heading(page)).toHaveText(lighthouse);
}

type Seen = { on: string; note: number | null; review?: string };

/** A member on a server of their own, where « Le Phare de papier » has the average and votes that the test sets. */
async function ownServer(page: Page, average: number | null, votes: number | null) {
  const server = await privateServer();
  await server.serve(page.context());
  const name = await join(page);
  const sql = `INSERT INTO films (tmdb_id, title, release_date, genre_ids, vote_average, vote_count, fetched_at)
    VALUES (900001, ?, '1998-05-06', '[18]', ${average}, ${votes}, ?)`;
  await server.rows(sql, lighthouse, Date.now());

  let members = 0;
  let viewings = 0;
  /** Viewings of the film by a member, with their notes out of 10. */
  async function see(member: string, seen: Seen[]) {
    for (const { on, note, review } of seen) {
      viewings += 1;
      const id = `viewing-${viewings}`;
      const time = Date.parse(on);
      const add = `INSERT INTO diary_entries (id, member_id, film_id, watched_on, rating, source, created_at)
        SELECT ?, id, 900001, ?, ${note}, 'app', ? FROM members WHERE display_name = ?`;
      await server.rows(add, id, on, time, member);
      if (review)
        await server.rows('INSERT INTO reviews (entry_id, body, updated_at) VALUES (?, ?, ?)', id, review, time);
    }
  }
  return {
    name,
    rows: server.rows,
    see,
    async addMember(member: string, seen: Seen[], testUntil: number | null = null) {
      members += 1;
      const add = `INSERT INTO members (id, display_name, role, created_at, test_until)
        VALUES (?, ?, 'member', 1, ${testUntil})`;
      await server.rows(add, `member-${members}`, member);
      await see(member, seen);
    },
    setAverage: (now: number, count: number) =>
      server.rows('UPDATE films SET vote_average = ?, vote_count = ?', now, count),
  };
}

test('A film of the search or of the popular films opens its page, and the way back finds the list', async ({
  page,
}) => {
  await join(page);
  await search(page, 'phare');
  await page.evaluate(() => Object.assign(window, { sameDocument: true }));
  await press(results(page).filter({ hasText: lighthouse }));
  await expect(heading(page)).toHaveText(lighthouse);
  await expect(page.getByRole('main')).toBeFocused();
  await expect(page).toHaveTitle('Film · cinedex');
  await expect(page.getByRole('main')).toContainText('1998');
  await expect(page.getByRole('main').locator('img').first()).toHaveAttribute('src', /.+/);
  await expect(toReview(page)).toBeVisible();
  await expect(page.getByLabel('Date de visionnage')).toHaveCount(0);

  await page.goBack();
  await expect(page.getByLabel('Titre du film')).toHaveValue('phare');
  await expect(results(page).filter({ hasText: lighthouse })).toBeVisible();

  await page.getByLabel('Titre du film').fill('');
  await press(popular(page).filter({ hasText: clocks }));
  await expect(heading(page)).toHaveText(clocks);
  await page.getByRole('link', { name: 'Retour à la recherche' }).first().click();
  await expect(popular(page).filter({ hasText: clocks })).toBeVisible();
  expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true);
});

test('The page of a film gives its overall rating with its source, and the average of the members', async ({
  page,
}) => {
  const { addMember, setAverage } = await ownServer(page, 7.8, 49);
  const on = '2026-03-12';
  // Two viewings, one voice: 7.5 out of 10.
  await addMember('Noé', [
    { on, note: 10 },
    { on, note: 5 },
  ]);
  await addMember('Inès', [{ on, note: 8 }]);
  await openFilm(page, lighthouse);
  // Too few votes: the only number is the average of the members, 3.8 if each viewing counted.
  await expect(rating(page)).toContainText('Pas encore assez de notes');
  await expect(rating(page)).toContainText(/3,9\s\/\s5\s*\(2 notes\)/);
  expect((await rating(page).innerText()).match(/\/\s5/g)).toHaveLength(1);

  await setAverage(6.8, 50);
  await page.reload();
  await expect(rating(page)).toContainText(/3,4\s\/\s5/);
  await expect(rating(page)).toContainText(/d.après TMDB/);
  await expect(rating(page)).toContainText(/3,9\s\/\s5\s*\(2 notes\)/);
  await expect(toWin(page)).toHaveText(/gagner\s*:\s*Peu commune\b/);

  // From 20 members on, their average is the overall rating, and decides the rarity.
  for (let index = 3; index <= 20; index += 1) await addMember(`Other ${index}`, [{ on, note: 6 }]);
  await page.reload();
  await expect(rating(page)).toContainText(/d.après les membres/);
  await expect(rating(page)).toContainText(/3,1\s\/\s5/);
  await expect(rating(page)).toContainText('20 notes');
  await expect(rating(page)).not.toContainText('TMDB');
  await expect(toWin(page)).toHaveText(/gagner\s*:\s*Commune\b/);
});

test('The page of a film names the rarity of the card to earn', async ({ page }) => {
  const { setAverage } = await ownServer(page, 5.9, 5000);
  await openFilm(page, lighthouse);
  for (const [average, votes, rarity] of [
    [5.9, 5000, 'Commune'],
    [6.8, 5000, 'Peu commune'],
    [7.5, 5000, 'Rare'],
    [8.3, 5000, 'Très rare'],
    [8.3, 49, 'Rareté à venir'],
  ] as const) {
    await setAverage(average, votes);
    await page.reload();
    await expect(toWin(page)).toHaveText(new RegExp(`gagner\\s*:\\s*${rarity}\\b`));
  }
});

test('The page of a film lists its reviews, the latest first, with their author and note', async ({ page }) => {
  const { addMember } = await ownServer(page, 7.8, 5000);
  // Written in an order that is neither the expected one nor its reverse.
  await addMember('Noé', [
    { on: '2026-02-10', note: 9, review: 'Second of Noé.' },
    { on: '2026-04-10', note: 3, review: 'Last of Noé.' },
  ]);
  await addMember('Inès', [{ on: '2026-01-10', note: null, review: 'Only one of Inès.' }]);
  await addMember('Zoé', [{ on: '2026-03-10', note: 7, review: 'Only one of Zoé.' }]);
  await addMember('Silent', [{ on: '2026-03-11', note: 7 }]);
  await openFilm(page, lighthouse);
  await expect(reviews(page)).toHaveCount(4);
  await expect(reviews(page)).toContainText([
    'Last of Noé.',
    'Only one of Zoé.',
    'Second of Noé.',
    'Only one of Inès.',
  ]);
  await expect(reviews(page)).toContainText([/1,5\s\/\s5/, /3,5\s\/\s5/, /4,5\s\/\s5/, 'Sans note']);
  await expect(change(page)).toHaveCount(0);
  await checkAccessibility(page);

  await reviews(page).filter({ hasText: 'Zoé.' }).getByRole('link', { name: 'Zoé', exact: true }).click();
  await expect(heading(page)).toHaveText('Zoé');
  await page.goBack();
  await expect(heading(page)).toHaveText(lighthouse);
});

test('On the page of a film, a test account sees only its own review, and nobody else sees it', async ({ page }) => {
  const { name, rows, see, addMember } = await ownServer(page, 7.8, 5000);
  const received: Promise<string>[] = [];
  page.on('response', (response) => {
    if (response.url().includes('/api/')) received.push(response.text().catch(() => ''));
  });
  const on = '2026-03-12';
  const tomorrow = Date.now() + 24 * 60 * 60 * 1000;
  await addMember('Noé', [{ on, note: 9, review: 'By a member.' }]);
  await addMember('Tester', [{ on, note: 2, review: 'By a test account.' }], tomorrow);
  await openFilm(page, lighthouse);
  await expect(page.getByText('By a member.')).toBeVisible();
  expect((await Promise.all(received)).join()).not.toContain('By a test account.');

  // The member becomes a test account.
  await rows('UPDATE members SET test_until = ? WHERE display_name = ?', tomorrow, name);
  await see(name, [{ on, note: 8, review: 'My own.' }]);
  received.length = 0;
  await page.reload();
  await expect(page.getByText('My own.').first()).toBeVisible();
  const answers = (await Promise.all(received)).join();
  expect(answers).toContain('My own.');
  expect(answers).not.toContain('By a ');
});

test('After rating and reviewing a film, its page shows the card earned and the review', async ({ page }) => {
  await (await privateServer()).serve(page.context());
  await join(page);
  await openFilm(page, lighthouse);
  await page.evaluate(() => Object.assign(window, { sameDocument: true }));

  // A note alone earns no card.
  await toReview(page).press('Enter');
  await expect(page.getByRole('link', { name: 'Retour au film' }).first()).toBeVisible();
  await save(page);
  await expect(toWin(page)).toBeVisible();
  await expect(won(page)).toHaveCount(0);

  await toReview(page).click();
  await save(page, 'La lumière reste longtemps.');
  await expect(won(page)).toContainText('Très rare');
  await expect(toWin(page)).toHaveCount(0);
  await expect(page.getByRole('main')).toBeFocused();
  await expect(page.getByText('La lumière reste longtemps.').first()).toBeVisible();
  await expect(change(page).first()).toBeVisible();
  await checkAccessibility(page);

  // Seen again: the card is not a new one.
  await toReview(page).click();
  await save(page, 'Encore mieux.');
  await expect(page.getByText('Encore mieux.').first()).toBeVisible();
  await expect(won(page)).toHaveCount(0);

  await openCards(page);
  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page)).toContainText(['Très rare']);
  expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true);
});

test('After saving, going back leads to the search and never to the form again', async ({ page }) => {
  await join(page);
  await openFilm(page, lighthouse);
  await toReview(page).click();
  await save(page, 'Très beau.');
  const field = page.getByLabel('Titre du film');
  // The page of the film may still stand once between the two.
  await page.goBack();
  await expect(field.or(toReview(page))).toBeVisible();
  if (!(await field.isVisible())) await page.goBack();
  await expect(field).toHaveValue(lighthouse);
  await expect(results(page).filter({ hasText: lighthouse })).toBeVisible();
});

test('A review changed from the page of its film leads back to that page', async ({ page }) => {
  // Other tests review the same film: the name makes the words unique.
  const name = await join(page);
  await openFilm(page, lighthouse);
  await toReview(page).click();
  await save(page, `First words of ${name}`);
  await change(page).click();
  await expect(page.getByLabel('Critique')).toHaveValue(`First words of ${name}`);
  await save(page, `Better words of ${name}`);
  await expect(page.getByText(`Better words of ${name}`).first()).toBeVisible();
  await expect(page.getByText(`First words of ${name}`)).toHaveCount(0);
  await expect(won(page)).toHaveCount(0);

  await page.getByRole('link', { name: 'Journal', exact: true }).click();
  await expect(entries(page)).toContainText([`Better words of ${name}`]);
});

test('A film without ratings or reviews says so on its page', async ({ page }) => {
  await ownServer(page, null, null);
  await openFilm(page, lighthouse);
  await expect(rating(page)).toContainText('Pas encore assez de notes');
  await expect(rating(page)).toContainText(/aucune note/i);
  await expect(rating(page)).not.toContainText(/\d/);
  await expect(toWin(page)).toContainText('Rareté à venir');
  await expect(page.getByText(/aucune critique/i)).toBeVisible();
  await expect(toReview(page)).toBeVisible();
  await checkAccessibility(page);
});

test('The page of a film says when it is loading, when it could not load and when the film is unknown', async ({
  page,
}) => {
  await join(page);
  await openFilm(page, lighthouse);

  const release = await holdData(page);
  await page.reload();
  await expect(page.getByRole('status').filter({ hasText: /chargement/i })).toBeVisible();
  // The title and the navigation tell this screen from the one shown before the member is known.
  await expect(heading(page)).toHaveText('Film');
  await expect(navigation(page)).toBeVisible();
  await checkAccessibility(page);
  release();
  await expect(heading(page)).toHaveText(lighthouse);
  await page.unroute('**/api/**');

  await cutData(page);
  await page.reload();
  await expect(page.getByRole('alert').filter({ hasText: /réessayez/i })).toBeVisible();
  await expect(heading(page)).toHaveText('Film');
  await expect(navigation(page)).toBeVisible();
  await checkAccessibility(page);
  await page.unroute('**/api/**');
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(heading(page)).toHaveText(lighthouse);

  const films = [{ id: 1, title: 'Gone', year: null, poster: null }];
  await page.route('**/api/search', (route) => route.fulfill({ json: { films } }));
  await search(page, 'Gone');
  await press(results(page));
  await expect(page.getByRole('alert')).toContainText(/n.existe pas/);
  await expect(toReview(page)).toHaveCount(0);
});

test('The address of a film opens its page for a member, and nothing for a visitor', async ({ page }) => {
  const review = `Not for visitors, by ${await join(page)}`;
  await openFilm(page, lighthouse);
  await toReview(page).click();
  await save(page, review);
  const carrying: string[] = [];
  page.on('response', async (response) => {
    const text = response.url().includes('/api/') ? await response.text().catch(() => '') : '';
    if (text.includes(review)) carrying.push(response.url());
  });
  const address = page.url();
  await page.goto(address);
  await expect(heading(page)).toHaveText(lighthouse);
  await expect(page.getByText(review).first()).toBeVisible();
  await expect.poll(() => carrying.length, 'requests that carried the review').toBeGreaterThan(0);

  await page.context().clearCookies();
  for (const url of carrying) expect((await page.request.get(url)).status(), url).toBe(401);
  await page.goto(address);
  await expect(page.getByRole('heading', { level: 2, name: 'Se connecter' })).toBeVisible();
  await expect(page.getByText(review)).toHaveCount(0);
});
