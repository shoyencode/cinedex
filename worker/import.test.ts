import { afterEach, describe, expect, it, vi } from 'vitest';
import { changeViewing } from './diary';
import { importRows } from './import';
import { testDatabase } from './test-db';

afterEach(() => vi.unstubAllGlobals());

const now = Date.parse('2026-12-30');

describe('importRows', () => {
  it('makes 48 calls to TMDB and 4 queries at most for a full request', async () => {
    const titles = Array.from({ length: 16 }, (_, index) => `Film ${index + 1}`);
    // The worst case: the film of every row answers to its English title only, so its page is asked for too.
    const fetch = vi.fn(async (address: string) => {
      const { pathname, searchParams } = new URL(address);
      const id = Number(searchParams.get('query')?.slice(5) ?? pathname.split('/').pop());
      const film = { id, title: `Film ${id}`, release_date: '2001-05-04' };
      if (!pathname.includes('search')) return Response.json(film);
      return Response.json({ results: searchParams.get('language') === 'en-US' ? [film] : [] });
    });
    vi.stubGlobal('fetch', fetch);
    const { d1, rows: read } = testDatabase();
    await d1.prepare("INSERT INTO members (id, display_name, role, created_at) VALUES ('m', 'M', 'member', 0)").run();
    const queries = vi.spyOn(d1, 'prepare');
    const rows = titles.map((name) => ({ name, year: '2001', watchedOn: '2026-03-12', rating: '3', review: 'Seen.' }));

    const answer = await importRows({ DB: d1, TMDB_API_READ_TOKEN: 't' } as never, 'm', { rows }, now);

    expect(answer).toEqual({ processed: 16, refused: [], retryAfter: undefined });
    expect(fetch).toHaveBeenCalledTimes(48);
    expect(queries).toHaveBeenCalledTimes(4);
    const count = 'SELECT COUNT(*) AS n FROM diary_entries e JOIN reviews r ON r.entry_id = e.id';
    expect(read(count)).toEqual([{ n: 16 }]);
  });

  it('gives a note that behaves like one set by hand: scores replace it, clearing them gives it back', async () => {
    const results = [{ id: 1, title: 'Film', release_date: '2001-05-04' }];
    vi.stubGlobal('fetch', async () => Response.json({ results }));
    const { d1, rows: read } = testDatabase();
    const env = { DB: d1, TMDB_API_READ_TOKEN: 't' } as never;
    await d1.prepare("INSERT INTO members (id, display_name, role, created_at) VALUES ('m', 'M', 'member', 0)").run();
    await d1
      .prepare("INSERT INTO categories (id, member_id, name, name_key, created_at) VALUES ('c', 'm', 'C', 'c', 0)")
      .run();
    const file = { rows: [{ name: 'Film', year: '2001', watchedOn: '2026-03-12', rating: '3', review: '' }] };
    const notes = () => read('SELECT rating, hand_rating AS hand FROM diary_entries');
    await importRows(env, 'm', file, now);
    expect(notes()).toEqual([{ rating: 6, hand: null }]);
    const [{ id }] = read('SELECT id FROM diary_entries') as [{ id: string }];
    const form = { watchedOn: '2026-03-12', rating: '', review: '' };

    await changeViewing(env, 'm', id, { ...form, scores: { c: '2' } }, now);
    // Importing again changes nothing of a viewing with scores.
    await importRows(env, 'm', file, now);
    expect(notes()).toEqual([{ rating: 4, hand: 6 }]);

    await changeViewing(env, 'm', id, { ...form, rating: '3', scores: { c: '' } }, now);
    expect(notes()).toEqual([{ rating: 6, hand: null }]);
  });

  it('lists a row whose film TMDB no longer has, and imports the others', async () => {
    const film = (id: number) => ({ id, title: `Film ${id}`, release_date: '2001-05-04' });
    // The first film answers to its English title only, and its page is gone.
    vi.stubGlobal('fetch', async (address: string) => {
      const { pathname, searchParams } = new URL(address);
      if (!pathname.includes('search')) return Response.json({}, { status: 404 });
      const id = Number(searchParams.get('query')?.slice(5));
      return Response.json({ results: id === 1 && searchParams.get('language') === 'fr-FR' ? [] : [film(id)] });
    });
    const { d1, rows: read } = testDatabase();
    await d1.prepare("INSERT INTO members (id, display_name, role, created_at) VALUES ('m', 'M', 'member', 0)").run();
    const rows = [1, 2].map((id) => ({
      name: `Film ${id}`,
      year: '2001',
      watchedOn: '2026-03-12',
      rating: '',
      review: '',
    }));

    const answer = await importRows({ DB: d1, TMDB_API_READ_TOKEN: 't' } as never, 'm', { rows }, now);

    expect(answer).toEqual({ processed: 2, refused: [0], retryAfter: undefined });
    expect(read('SELECT film_id AS film FROM diary_entries')).toEqual([{ film: 2 }]);
  });

  it('saves the average and the votes of a film, new or already there, and counts its ratings', async () => {
    const film = (id: number) => ({ id, title: `Film ${id}`, release_date: '2001-05-04', vote_count: 60 });
    vi.stubGlobal('fetch', async (address: string) => {
      const id = Number(new URL(address).searchParams.get('query')?.slice(5));
      return Response.json({ results: [{ ...film(id), vote_average: 7.199 }] });
    });
    const { d1, rows: read } = testDatabase();
    await d1.prepare("INSERT INTO members (id, display_name, role, created_at) VALUES ('m', 'M', 'member', 0)").run();
    await d1.prepare("INSERT INTO films (tmdb_id, title, vote_count, fetched_at) VALUES (1, 'Film 1', 9, 0)").run();
    // Film 1 was seen that day without a rating: the import fills it. Film 2 is a new viewing.
    await d1
      .prepare(
        "INSERT INTO diary_entries (id, member_id, film_id, watched_on, source, created_at) VALUES ('e', 'm', 1, '2026-03-12', 'app', 0)",
      )
      .run();
    const row = { year: '2001', watchedOn: '2026-03-12', review: '' };
    const rows = [1, 2].map((id) => ({ ...row, name: `Film ${id}`, rating: String(id + 2) }));

    await importRows({ DB: d1, TMDB_API_READ_TOKEN: 't' } as never, 'm', { rows }, now);

    const saved = `SELECT tmdb_id AS id, vote_count AS votes, vote_average AS average, raters, film_ratings.average AS ours
      FROM films LEFT JOIN film_ratings ON film_id = tmdb_id ORDER BY tmdb_id`;
    expect(read(saved)).toEqual([
      { id: 1, votes: 60, average: 7.199, raters: 1, ours: 6 },
      { id: 2, votes: 60, average: 7.199, raters: 1, ours: 8 },
    ]);
  });
});
