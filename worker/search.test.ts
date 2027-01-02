import { afterEach, expect, test, vi } from 'vitest';
import type { Env } from './env';
import { popularFilms, popularLife, searchFilms } from './search';

const token = 'invented-token';
const env = { TMDB_API_READ_TOKEN: token } as Env;
const refusal = (status: number, code: string) => ({ status, code });

afterEach(() => vi.restoreAllMocks());

function tmdbAnswers(answer: () => Response) {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async () => answer());
}

test('asks TMDB in French with the token in a header, and keeps only what is shown', async () => {
  const film = { id: 7, title: 'Invented', release_date: '2001-02-03', poster_path: '/a.jpg', overview: 'Long' };
  const fetch = tmdbAnswers(() => Response.json({ results: [film] }));
  expect(await searchFilms(env, { query: ' inv ' })).toEqual([
    { id: 7, title: 'Invented', year: 2001, poster: 'https://image.tmdb.org/t/p/w342/a.jpg' },
  ]);
  const [address, init] = fetch.mock.calls[0] ?? [];
  expect(String(address)).toBe(
    'https://api.themoviedb.org/3/search/movie?query=inv&include_adult=false&language=fr-FR',
  );
  expect(init?.headers).toMatchObject({ authorization: `Bearer ${token}` });
});

test.each([
  [429, 429, 'tmdb-busy'],
  [401, 502, 'tmdb-key'],
  [500, 502, 'tmdb'],
])('turns a %i of TMDB into a refusal without the token', async (tmdb, status, code) => {
  const fetch = tmdbAnswers(() => new Response('', { status: tmdb }));
  await expect(searchFilms(env, { query: 'a' })).rejects.toMatchObject(refusal(status, code));
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(token);
});

test('drops the error of a failed call, which could quote the headers', async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error(`bad header ${token}`));
  await expect(searchFilms(env, { query: 'a' })).rejects.toMatchObject(refusal(502, 'tmdb'));
});

test('says it is not configured without a token and without invented films', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch');
  await expect(searchFilms({} as Env, { query: 'a' })).rejects.toMatchObject(refusal(503, 'tmdb-not-configured'));
  expect(fetch).not.toHaveBeenCalled();
});

test('serves invented films without calling TMDB, ignoring accents', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch');
  const films = await searchFilms({ TMDB_FIXTURES: '1' } as Env, { query: 'minuit a' });
  expect(films.map((film) => film.title)).toEqual(['Minuit à Valbrume']);
  expect(fetch).not.toHaveBeenCalled();
});

test('puts first the films of the year of a row, which the search by title alone may not reach', async () => {
  const film = (id: number) => ({ id, title: `Hope ${id}`, release_date: '2001-02-03' });
  const others = Array.from({ length: 20 }, (_, at) => film(at + 10));
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (address) => {
    const year = new URL(String(address)).searchParams.get('primary_release_year');
    const results = year === null ? others : year === '2026' ? [film(1), film(2)] : year === '2027' ? [film(10)] : [];
    return Response.json({ results });
  });

  const films = await searchFilms(env, { query: 'Hope', year: '2026' });

  expect(films.slice(0, 3).map(({ id }) => id)).toEqual([1, 2, 10]);
  expect(films).toHaveLength(22);
  expect(fetch).toHaveBeenCalledTimes(4);
  await expect(searchFilms(env, { query: 'Hope', year: 'soon' })).rejects.toMatchObject(refusal(400, 'query'));
});

test('refuses an empty or too long search', async () => {
  for (const query of ['  ', 'a'.repeat(101), 3])
    await expect(searchFilms(env, { query })).rejects.toMatchObject(refusal(400, 'query'));
});

test('asks TMDB for the popular films once for a few hours, without the adult ones', async () => {
  const results = [
    { id: 7, title: 'Invented', adult: false },
    { id: 8, title: 'Left out', adult: true },
  ];
  const fetch = tmdbAnswers(() => Response.json({ results }));
  const shown = [{ id: 7, title: 'Invented', year: null, poster: null }];
  // A failure is not kept: the next request asks again.
  fetch.mockRejectedValueOnce(new Error('down'));
  await expect(popularFilms(env, 0)).rejects.toMatchObject(refusal(502, 'tmdb'));
  expect(await popularFilms(env, 0)).toEqual(shown);
  expect(await popularFilms(env, popularLife - 1)).toEqual(shown);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(String(fetch.mock.calls[1]?.[0])).toBe('https://api.themoviedb.org/3/trending/movie/week?language=fr-FR');
  await popularFilms(env, popularLife);
  expect(fetch).toHaveBeenCalledTimes(3);
});
