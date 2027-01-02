// What no acceptance test reaches about the reviews kept for friends (issue #116).
import { afterEach, expect, test, vi } from 'vitest';
import { importViewings } from './data/import';
import { changeViewing, ownViewing, removeViewing } from './diary';
import { testDatabase } from './test-db';

afterEach(() => vi.unstubAllGlobals());

const now = Date.parse('2026-12-30');
const film = { tmdbId: 1, title: 'Film', originalTitle: 'Film', releaseDate: '2001-05-04', posterPath: null };
const films = [{ ...film, genreIds: [], voteCount: 0, voteAverage: 0 }];
const row = { filmId: 1, watchedOn: '2026-03-12', rating: 8, review: 'From the file.' };

async function setUp() {
  const db = testDatabase();
  await db.d1.prepare("INSERT INTO members (id, display_name, role, created_at) VALUES ('m', 'M', 'member', 0)").run();
  const load = (viewing = row, id = 'a') => importViewings(db.d1, 'm', films, [{ id, ...viewing }], now);
  await load();
  const env = { DB: db.d1 } as never;
  const change = (body: object) =>
    changeViewing(env, 'm', 'a', { watchedOn: '2026-03-12', rating: '4', review: 'From the file.', ...body }, now);
  return { db, env, load, change };
}

const publicTexts = 'SELECT body FROM reviews';
const keptTexts = 'SELECT body FROM friend_reviews ORDER BY body';

test('a file imported again opens no review kept for friends, even after its date and text changed', async () => {
  const { db, load, change } = await setUp();
  await change({ visibility: 'friends', watchedOn: '2026-03-13', review: 'Rewritten.' });

  await load(row, 'b');

  expect(db.rows(publicTexts)).toEqual([]);
  // The viewing of the file comes back, as before this choice, and its review with it: for friends.
  expect(db.rows(keptTexts)).toEqual([{ body: 'From the file.' }, { body: 'Rewritten.' }]);
});

test('a save that does not say who reads keeps a review for friends', async () => {
  const { db, env, change } = await setUp();
  await change({ visibility: 'friends' });

  await change({ review: 'From a page opened before the choice.' });

  expect(db.rows(publicTexts)).toEqual([]);
  expect((await ownViewing(env, 'm', 'a')).entry).toMatchObject({ visibility: 'friends' });
  await expect(change({ visibility: 'everyone' })).rejects.toMatchObject({ status: 400 });
});

test('a review kept for friends, then emptied or deleted, does not come back for all members', async () => {
  for (const gone of ['emptied', 'deleted']) {
    const { db, env, load, change } = await setUp();
    await change({ visibility: 'friends' });
    if (gone === 'emptied') await change({ review: '' });
    else await removeViewing(env, 'm', 'a');

    await load(row, 'b');

    expect(db.rows(publicTexts), gone).toEqual([]);
    expect(db.rows(keptTexts), gone).toEqual([{ body: 'From the file.' }]);
  }
});

test('once its author opens it to all members, an import adds reviews for all members again', async () => {
  const { db, load, change } = await setUp();
  await change({ visibility: 'friends' });
  await change({ visibility: 'members', watchedOn: '2026-03-13' });

  await load(row, 'b');

  expect(db.rows(publicTexts)).toHaveLength(2);
  expect(db.rows(keptTexts)).toEqual([]);
});
