import { afterEach, describe, expect, it, vi } from 'vitest';
import { changeViewing } from './diary';
import { importRows } from './import';
import { testDatabase } from './test-db';

afterEach(() => vi.unstubAllGlobals());

const now = Date.parse('2026-12-30');

describe('importRows', () => {
  it('makes at most 50 calls to TMDB and 4 queries for a full request', async () => {
    const titles = Array.from({ length: 16 }, (_, index) => `Film ${index + 1}`);
    // The worst case: the film of every row answers to its English title only, so its page is asked for too, and so
    // is that of a little-known film of the next year, which has no release in the year asked.
    const fetch = vi.fn(async (address: string) => {
      const { pathname, searchParams } = new URL(address);
      const id = Number(searchParams.get('query')?.slice(5) ?? pathname.split('/').pop());
      const year = searchParams.get('primary_release_year') ?? '2001';
      const film = { id, title: `Film ${id}`, release_date: `${year}-05-04` };
      if (!pathname.includes('search')) return Response.json(film);
      return Response.json({ results: searchParams.get('language') === 'en-US' ? [film] : [] });
    });
    vi.stubGlobal('fetch', fetch);
    const { d1, rows: read } = testDatabase();
    await d1.prepare("INSERT INTO members (id, display_name, role, created_at) VALUES ('m', 'M', 'member', 0)").run();
    const queries = vi.spyOn(d1, 'prepare');
    const rows = titles.map((name) => ({ name, year: '2001', watchedOn: '2026-03-12', rating: '3', review: 'Seen.' }));

    const answer = await importRows({ DB: d1, TMDB_API_READ_TOKEN: 't' } as never, 'm', { rows }, now);

    // A little-known film is looked for in the two later years too: the second group of rows runs out of calls, and
    // the rows that did wait for the next request.
    expect(answer).toMatchObject({ refused: [], reasons: [], retryAfter: undefined });
    expect(answer.processed).toBe(3);
    expect(fetch.mock.calls.length).toBeLessThanOrEqual(50);
    expect(queries).toHaveBeenCalledTimes(4);
    const count = 'SELECT COUNT(*) AS n FROM diary_entries e JOIN reviews r ON r.entry_id = e.id';
    expect(read(count)).toEqual([{ n: 3 }]);
  });

  it('lists each review without a date that is not kept, and refuses an empty date that is not marked', async () => {
    const results = [{ id: 1, title: 'Film', release_date: '2001-05-04' }];
    vi.stubGlobal('fetch', async () => Response.json({ results }));
    const { d1, rows: read } = testDatabase();
    const env = { DB: d1, TMDB_API_READ_TOKEN: 't' } as never;
    await d1.prepare("INSERT INTO members (id, display_name, role, created_at) VALUES ('m', 'M', 'member', 0)").run();
    const row = { name: 'Film', year: '2001', watchedOn: '', rating: '', review: '' };

    expect((await importRows(env, 'm', { rows: [row] }, now)).refused).toEqual([0]);
    const rows = ['One.\n', 'Two.'].map((review) => ({ ...row, review, undated: true }));
    expect((await importRows(env, 'm', { rows }, now)).refused).toEqual([1]);
    expect(read('SELECT watched_on AS day FROM diary_entries')).toEqual([{ day: null }]);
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

    expect(answer).toEqual({ processed: 2, refused: [0], reasons: ['none'], chosen: [], retryAfter: undefined });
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

  type Film = { id: number; title: string; year: number; votes?: number; original?: string; releases?: number[] };

  /** Imports one row of this name and year while TMDB knows these films only, and says what the diary then holds. */
  async function importOne(films: Film[], name = 'Hope', year = 2026, times = 1) {
    const answer = ({ id, title, year, votes = 0, original = title }: Film) => ({
      id,
      title,
      original_title: original,
      release_date: `${year}-05-04`,
      vote_count: votes,
    });
    vi.stubGlobal('fetch', async (address: string) => {
      const { pathname, searchParams } = new URL(address);
      if (pathname.includes('search')) {
        const asked = films.filter((film) => film.year === Number(searchParams.get('primary_release_year')));
        return Response.json({ results: asked.map(answer) });
      }
      const film = films.find(({ id }) => id === Number(pathname.split('/').pop())) as Film;
      const dates = (film.releases ?? [film.year]).map((year) => ({ release_date: `${year}-02-01T00:00:00.000Z` }));
      return Response.json({ ...answer(film), release_dates: { results: [{ release_dates: dates }] } });
    });
    const { d1, rows: read } = testDatabase();
    await d1.prepare("INSERT INTO members (id, display_name, role, created_at) VALUES ('m', 'M', 'member', 0)").run();
    const rows = [{ name, year: String(year), watchedOn: '2026-12-01', rating: '3', review: '' }];
    const env = { DB: d1, TMDB_API_READ_TOKEN: 't' } as never;
    let result = await importRows(env, 'm', { rows }, now);
    for (let more = 1; more < times; more += 1) result = await importRows(env, 'm', { rows }, now);
    const diary = read('SELECT film_id AS film FROM diary_entries').map(({ film }) => film);
    return { diary, reasons: result.reasons, chosen: result.chosen.map(({ id }) => id) };
  }

  it('takes the film that is far better known than its namesakes, once, and says so', async () => {
    const films = [
      { id: 1, title: 'Hope', year: 2026, votes: 3 },
      { id: 2, title: 'Hope', year: 2026, votes: 400 },
      { id: 3, title: 'Hope', year: 2026, votes: 5 },
    ];
    expect(await importOne(films, 'Hope', 2026, 2)).toEqual({ diary: [2], reasons: [], chosen: [2] });
  });

  it.each([
    ['one is not clearly better known', [400, 9]],
    ['the others together are too well known', [400, 5, 5]],
    ['none is known enough', [99, 0]],
  ])('leaves out a film of several when %s', async (_, votes) => {
    const films = votes.map((votes, index) => ({ id: index + 1, title: 'Hope', year: 2026, votes }));
    expect(await importOne(films)).toEqual({ diary: [], reasons: ['several'], chosen: [] });
  });

  it('takes a film of the next year only when TMDB records a release in the year of the file', async () => {
    const film = { id: 1, title: 'Grave', original: 'Raw', year: 2017, votes: 2000 };
    expect(await importOne([{ ...film, releases: [2016, 2017] }], 'Raw', 2016)).toEqual({
      diary: [1],
      reasons: [],
      chosen: [],
    });
    expect(await importOne([film], 'Raw', 2016)).toEqual({ diary: [], reasons: ['none'], chosen: [] });
    expect(await importOne([{ ...film, year: 2015 }], 'Raw', 2016)).toMatchObject({ diary: [], reasons: ['none'] });
  });

  it('does not attach a little-known namesake in place of a film first shown that year', async () => {
    const small = { id: 1, title: 'Presence', year: 2024, votes: 2 };
    const later = { id: 2, title: 'Presence', year: 2025, votes: 900, releases: [2024, 2025] };
    expect(await importOne([small, later], 'Presence', 2024)).toEqual({ diary: [2], reasons: [], chosen: [2] });
    // First shown a year later, it is another film.
    expect(await importOne([small, { ...later, releases: [2025] }], 'Presence', 2024)).toMatchObject({ diary: [1] });
    // Two films of about the same fame: a doubt remains.
    expect(await importOne([small, { ...later, votes: 20 }], 'Presence', 2024)).toMatchObject({
      diary: [],
      reasons: ['several'],
    });
  });

  it('takes a film dated two years later, to be checked, and weighs only those released in the year', async () => {
    const film = { id: 1, title: 'Reel', year: 2024, votes: 300, releases: [2022, 2024] };
    expect(await importOne([film], 'Reel', 2022)).toEqual({ diary: [1], reasons: [], chosen: [1] });
    const other = { id: 2, title: 'Reel', year: 2023, votes: 30 };
    const first = { ...film, year: 2023, releases: [2022] };
    expect(await importOne([first, other], 'Reel', 2022)).toEqual({ diary: [1], reasons: [], chosen: [] });
    expect(await importOne([{ ...film, year: 2025 }], 'Reel', 2022)).toMatchObject({ reasons: ['none'] });
  });

  it('takes the only known film with a subtitle when none has the title itself, and says so', async () => {
    const long = { id: 1, title: 'Salt Harbour: The Last Tide', year: 2025, votes: 500 };
    const small = { id: 2, title: 'Salt Harbour - Making of', year: 2025, votes: 3 };
    expect(await importOne([long, small], 'Salt Harbour', 2025)).toEqual({ diary: [1], reasons: [], chosen: [1] });
    expect(await importOne([small], 'Salt Harbour', 2025)).toMatchObject({ reasons: ['none'] });
    expect(await importOne([long, { ...long, id: 3 }], 'Salt Harbour', 2025)).toMatchObject({ reasons: ['several'] });
    const other = { ...long, id: 5, title: 'Salt Harbour: Low Water', votes: 200 };
    expect(await importOne([long, other], 'Salt Harbour', 2025)).toMatchObject({ diary: [], reasons: ['several'] });
    const exact = { id: 4, title: 'Salt Harbour', year: 2025, votes: 1 };
    expect(await importOne([long, exact], 'Salt Harbour', 2025)).toMatchObject({ diary: [4] });
  });

  it('says a series when TMDB has one of that name and year and no film', async () => {
    const series = [{ name: 'Night Shift', first_air_date: '2021-08-27' }];
    const fetch = vi.fn(async (address: string) =>
      Response.json({ results: new URL(address).pathname.endsWith('/search/tv') ? series : [] }),
    );
    vi.stubGlobal('fetch', fetch);
    const { d1 } = testDatabase();
    const env = { DB: d1, TMDB_API_READ_TOKEN: 't' } as never;
    const rows = ['2021', '2019'].map((year) => ({
      name: 'Night Shift',
      year,
      watchedOn: '2026-12-01',
      rating: '',
      review: '',
    }));

    expect(await importRows(env, 'm', { rows }, now)).toMatchObject({ reasons: ['series', 'none'] });
  });

  it('adds the film chosen by hand once, whatever the title and year of the row', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ id: 7, title: 'Chosen', release_date: '2001-05-04' }));
    const { d1, rows: read } = testDatabase();
    await d1.prepare("INSERT INTO members (id, display_name, role, created_at) VALUES ('m', 'M', 'member', 0)").run();
    const env = { DB: d1, TMDB_API_READ_TOKEN: 't' } as never;
    const row = { name: 'Other', year: '', watchedOn: '2026-12-01', rating: '3', review: 'Seen.', filmId: 7 };

    await importRows(env, 'm', { rows: [row] }, now);
    const again = await importRows(env, 'm', { rows: [row, { ...row, filmId: 'x' }] }, now);

    expect(again).toMatchObject({ refused: [1], reasons: ['values'], chosen: [] });
    expect(read('SELECT film_id AS film, rating FROM diary_entries')).toEqual([{ film: 7, rating: 6 }]);
    expect(read('SELECT body FROM reviews')).toEqual([{ body: 'Seen.' }]);
  });
});
