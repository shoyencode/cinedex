import type { Page } from '@playwright/test';
import { card, cards, dailyTask, openCards } from './cards';
import { lighthouse, midnight } from './films';
import { join } from './members';
import { privateServer } from './private-server';
import { expect, test } from './support';

// The rule: TMDB's average, out of 10, decides the rarity of a card. Once 20 members have rated the film, the average
// of their ratings decides instead. A rating is kept in half-stars, so it is already out of 10.
const levels = ['Commune', 'Peu commune', 'Rare', 'Très rare'];
const unknown = 'Rareté à venir';

/** Says at once that the code is not written yet, rather than after a sign-in. */
const expectAverages = async (rows: (sql: string) => Promise<Record<string, unknown>[]>) =>
  expect((await rows('PRAGMA table_info(films)')).map(({ name }) => name)).toContain('vote_average');

type Film = { title: string; average: number | null; votes: number | null };
/** What one member did: their ratings of a film, one per viewing, in half-stars. null: seen, not rated. */
type Ratings = (number | null)[];

/** A member on a server of their own, with a card for each film given. `rate` adds the ratings of other members. */
async function collection(page: Page, films: (Film & { mine?: Ratings })[]) {
  const server = await privateServer();
  await server.serve(page.context());
  await expectAverages(server.rows);
  await join(page);
  const me = String((await server.rows('SELECT id FROM members'))[0]?.id);

  let viewings = 0;
  async function addViewings(member: string, title: string, ratings: Ratings) {
    for (const rating of ratings) {
      viewings += 1;
      const sql = `INSERT INTO diary_entries (id, member_id, film_id, watched_on, rating, source, created_at)
        SELECT ?, ?, tmdb_id, '2026-03-12', ${rating ?? 'NULL'}, 'app', ? FROM films WHERE title = ?`;
      await server.rows(sql, `viewing-${viewings}`, member, viewings, title);
    }
  }
  for (const [index, { title, average, votes, mine = [6] }] of films.entries()) {
    const sql = `INSERT INTO films (tmdb_id, title, vote_average, vote_count, fetched_at)
      VALUES (?, ?, ${average ?? 'NULL'}, ${votes ?? 'NULL'}, ?)`;
    await server.rows(sql, index + 1, title, Date.now());
    await addViewings(me, title, mine);
  }
  await server.rows("INSERT INTO reviews (entry_id, body, updated_at) SELECT id, 'Vu.', 1 FROM diary_entries");

  let others = 0;
  return {
    /** One new member for each item. */
    async rate(title: string, members: Ratings[]) {
      for (const ratings of members) {
        others += 1;
        const sql = "INSERT INTO members (id, display_name, role, created_at) VALUES (?, ?, 'member', 1)";
        await server.rows(sql, `other-${others}`, `Other ${others}`);
        await addViewings(`other-${others}`, title, ratings);
      }
    },
  };
}

const times = <T>(count: number, value: T): T[] => Array.from({ length: count }, () => value);

/** The whole word of the rarity: « Rare » is also in « Très rare ». */
const expectRarity = (page: Page, title: string, rarity: string) =>
  expect(card(page, title).getByText(rarity, { exact: true }), title).toBeVisible();

test('The higher the average of a film, the rarer its card', async ({ page }) => {
  // Every tenth from 1 to 10, and what TMDB may give just under each limit: an average is never rounded up.
  const averages = [...Array.from({ length: 91 }, (_, index) => (index + 10) / 10), 6.499, 7.199, 7.999].sort(
    (a, b) => a - b,
  );
  // The more votes, the lower the average: the number of votes no longer makes a card common or rare.
  const films = averages.map((average, index) => ({
    title: `Film ${average.toFixed(3)}`,
    average,
    votes: 20_000 - index * 200,
  }));
  await collection(page, films);
  await openCards(page);
  await expect(cards(page)).toHaveCount(films.length);

  const shown = new Map<string, string>();
  for (const text of await cards(page).allInnerTexts()) {
    const lines = text.split('\n').map((line) => line.trim());
    const title = lines.find((line) => line.startsWith('Film ')) ?? '';
    shown.set(title, levels.find((level) => lines.some((line) => line.replace(/^[◆◇\s]+/, '') === level)) ?? text);
  }
  const ranks = films.map(({ title }) => levels.indexOf(shown.get(title) ?? ''));
  expect(ranks, 'a level for each card').not.toContain(-1);
  expect(ranks, 'never less rare with a higher average').toEqual([...ranks].sort());

  const limits = {
    'Film 1.000': 'Commune',
    'Film 6.499': 'Commune',
    'Film 6.500': 'Peu commune',
    'Film 7.199': 'Peu commune',
    'Film 7.200': 'Rare',
    'Film 7.999': 'Rare',
    'Film 8.000': 'Très rare',
    'Film 10.000': 'Très rare',
  };
  expect(Object.fromEntries(Object.keys(limits).map((title) => [title, shown.get(title)]))).toEqual(limits);
});

test('A film without an average, or with fewer than 50 TMDB votes, has its rarity still to come', async ({ page }) => {
  await collection(page, [
    { title: 'Not fetched', average: null, votes: 5000 },
    { title: 'Cleared', average: null, votes: null },
    { title: 'No vote', average: 0, votes: 0 },
    { title: 'Too few', average: 9, votes: 49 },
    { title: 'Just enough', average: 9, votes: 50 },
  ]);
  await openCards(page);
  await expect(cards(page)).toHaveCount(5);
  for (const title of ['Not fetched', 'Cleared', 'No vote', 'Too few']) await expectRarity(page, title, unknown);
  await expectRarity(page, 'Just enough', 'Très rare');
});

test('Once 20 members have rated a film, their average decides its rarity alone', async ({ page }) => {
  const { rate } = await collection(page, [
    { title: 'Loved here', average: 5, votes: 5000, mine: [10] },
    { title: 'Disliked here', average: 9, votes: 5000, mine: [2] },
    { title: 'Unknown to TMDB', average: null, votes: null, mine: [7] },
  ]);
  // With the member, 19 have rated each film. One more has seen it without rating it, and does not count.
  await rate('Loved here', [...times(18, [10]), [null]]);
  await rate('Disliked here', [...times(18, [2]), [null]]);
  await rate('Unknown to TMDB', [...times(18, [7]), [null]]);
  await openCards(page);
  await expectRarity(page, 'Loved here', 'Commune');
  await expectRarity(page, 'Disliked here', 'Très rare');
  await expectRarity(page, 'Unknown to TMDB', unknown);

  // The twentieth. Mixed with TMDB's, neither of the first two averages would reach these levels.
  await rate('Loved here', [[10]]);
  await rate('Disliked here', [[2]]);
  await rate('Unknown to TMDB', [[7]]);
  await page.reload();
  await expectRarity(page, 'Loved here', 'Très rare');
  await expectRarity(page, 'Disliked here', 'Commune');
  await expectRarity(page, 'Unknown to TMDB', 'Peu commune');
});

test('A member counts once per film, with the average of their own ratings', async ({ page }) => {
  const tmdb = { average: 5, votes: 5000 };
  const { rate } = await collection(page, [
    { title: 'Seen again', ...tmdb, mine: [10, 10] },
    { title: 'Seen often', ...tmdb, mine: times(20, 10) },
    { title: 'Mean of 8', ...tmdb, mine: [10, 6] },
    { title: 'Mean of 7.5', ...tmdb, mine: [10, 5] },
  ]);
  // 20 ratings, but 10 members: TMDB still decides.
  await rate('Seen again', times(9, [10, 10]));
  // 6.2 out of 10 with one voice each; 8.05 if each viewing counted.
  await rate('Seen often', times(19, [6]));
  // Exactly 8 with the mean of 10 and 6; 7.9 if only the 6 counted.
  await rate('Mean of 8', times(19, [8]));
  // 7.975 with the mean of 10 and 5; 8.1 if only the 10 counted.
  await rate('Mean of 7.5', times(19, [8]));
  await openCards(page);
  await expectRarity(page, 'Seen again', 'Commune');
  await expectRarity(page, 'Seen often', 'Commune');
  await expectRarity(page, 'Mean of 8', 'Très rare');
  await expectRarity(page, 'Mean of 7.5', 'Rare');
});

test('The scheduled task fetches missing and old averages, and clears those it cannot keep', async () => {
  const task = await dailyTask();
  const day = 24 * 60 * 60 * 1000;
  const add = 'INSERT INTO films (tmdb_id, title, vote_average, vote_count, fetched_at) VALUES (?, ?, ?, ?, ?)';
  const average = async (id: number) =>
    (await task.rows('SELECT vote_average AS average FROM films WHERE tmdb_id = ?', id))[0]?.average;
  try {
    await expectAverages(task.rows);
    // Saved before this rule, recently: its number of votes is known, not its average.
    await task.rows(add, 900001, lighthouse, null, 150, Date.now() - day);
    // Fetched more than 5 months ago, with an average that is no longer right.
    await task.rows(add, 900002, midnight, 9.9, 12_000, Date.now() - 151 * day);
    await task.run();
    expect(await average(900001), 'average of the very rare film').toBeGreaterThanOrEqual(8);
    expect(await average(900002), 'average of the common film').toBeLessThan(6.5);

    // Films that TMDB cannot give, more of them than one run asks for: none keeps its average after 170 days.
    for (let id = 1; id <= 25; id += 1) await task.rows(add, id, `Gone ${id}`, 7, 5000, Date.now() - 171 * day);
    await task.run();
    const kept = await task.rows('SELECT tmdb_id FROM films WHERE tmdb_id <= 25 AND vote_average IS NOT NULL');
    expect(kept).toEqual([]);
  } finally {
    await task.stop();
  }
});
