// The only place that talks to TMDB. The token stays here: it is never returned, logged or put in an error.
import { Refused } from './auth/refused';
import type { Env } from './env';
import { fixtures } from './tmdb-fixtures';

/** A film as TMDB describes it, with only what we keep. */
export type TmdbFilm = {
  tmdbId: number;
  title: string;
  originalTitle: string;
  releaseDate: string | null;
  posterPath: string | null;
  genreIds: number[];
  voteCount: number | null;
  /** Out of 10, as TMDB gives it. */
  voteAverage: number | null;
};

type Answer = {
  id: number;
  title: string;
  original_title?: string;
  release_date?: string;
  poster_path?: string | null;
  genre_ids?: number[];
  genres?: { id: number }[];
  adult?: boolean;
  vote_count?: number;
  vote_average?: number;
  release_dates?: { results: { release_dates: { release_date: string }[] }[] };
};

function toFilm(answer: Answer): TmdbFilm {
  return {
    tmdbId: answer.id,
    title: answer.title,
    originalTitle: answer.original_title ?? answer.title,
    releaseDate: answer.release_date || null,
    posterPath: answer.poster_path ?? null,
    genreIds: answer.genre_ids ?? answer.genres?.map((genre) => genre.id) ?? [],
    voteCount: answer.vote_count ?? null,
    voteAverage: answer.vote_average ?? null,
  };
}

/** TMDB has too many requests: `retryAfter` is how many seconds it asks to wait, within a minute. */
export class TmdbBusy extends Refused {
  constructor(readonly retryAfter: number) {
    super(429, 'tmdb-busy');
  }
}

async function ask<T>(env: Env, path: string, parameters: Record<string, string>): Promise<T> {
  const token = env.TMDB_API_READ_TOKEN?.trim();
  if (!token) throw new Refused(503, 'tmdb-not-configured');
  const query = new URLSearchParams({ ...parameters, language: parameters.language ?? 'fr-FR' });
  let response: Response;
  try {
    response = await fetch(`https://api.themoviedb.org/3/${path}?${query}`, {
      headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    // The original error may quote the address or the headers: it is dropped.
    throw new Refused(502, 'tmdb');
  }
  if (response.status === 404) throw new Refused(404, 'film-unknown');
  if (!response.ok) {
    console.error(`TMDB answered ${response.status}`);
    // Too many requests: the member is asked to wait, and nothing is tried again here.
    if (response.status === 429) {
      const wait = Number(response.headers.get('retry-after')) || 5;
      throw new TmdbBusy(Math.min(Math.max(wait, 1), 60));
    }
    throw new Refused(502, response.status === 401 ? 'tmdb-key' : 'tmdb');
  }
  return (await response.json()) as T;
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export async function searchTmdb(env: Env, title: string, more: Record<string, string> = {}): Promise<TmdbFilm[]> {
  if (env.TMDB_FIXTURES === '1') return fixtures.filter((film) => plain(film.title).includes(plain(title)));
  const { results } = await ask<{ results: Answer[] }>(env, 'search/movie', {
    query: title,
    include_adult: 'false',
    ...more,
  });
  return results.map(toFilm);
}

/** The titles of the series that TMDB finds for this name, first aired in this year. One call. */
export async function searchSeries(env: Env, name: string, year: number): Promise<string[][]> {
  if (env.TMDB_FIXTURES === '1') return [];
  type Series = { name: string; original_name?: string; first_air_date?: string };
  const { results } = await ask<{ results: Series[] }>(env, 'search/tv', {
    query: name,
    include_adult: 'false',
    first_air_date_year: String(year),
    // Letterboxd's titles are the English ones.
    language: 'en-US',
  });
  return results
    .filter((series) => series.first_air_date?.startsWith(String(year)))
    .map((series) => [series.name, series.original_name ?? series.name]);
}

/** The films most watched this week. */
export async function popularTmdb(env: Env): Promise<TmdbFilm[]> {
  if (env.TMDB_FIXTURES === '1') return fixtures;
  const { results } = await ask<{ results: Answer[] }>(env, 'trending/movie/week', {});
  return results.filter((answer) => !answer.adult).map(toFilm);
}

export async function filmFromTmdb(env: Env, tmdbId: number): Promise<TmdbFilm> {
  if (env.TMDB_FIXTURES === '1') {
    const film = fixtures.find((fixture) => fixture.tmdbId === tmdbId);
    if (!film) throw new Refused(404, 'film-unknown');
    return film;
  }
  return toFilm(await ask<Answer>(env, `movie/${tmdbId}`, {}));
}

/** A film with the years in which TMDB records a release of it, anywhere, festivals included. One call. */
export async function filmWithYears(env: Env, tmdbId: number): Promise<TmdbFilm & { releaseYears: number[] }> {
  if (env.TMDB_FIXTURES === '1') return { ...(await filmFromTmdb(env, tmdbId)), releaseYears: [] };
  const answer = await ask<Answer>(env, `movie/${tmdbId}`, { append_to_response: 'release_dates' });
  const releases = (answer.release_dates?.results ?? []).flatMap((country) => country.release_dates);
  return { ...toFilm(answer), releaseYears: releases.map((release) => Number(release.release_date.slice(0, 4))) };
}

/** Where the browser loads a poster from. It is never copied or stored here. */
export function posterAddress(path: string | null) {
  if (!path) return null;
  // The invented films of mode "dev" bring their own.
  return path.startsWith('/fixture-posters/') ? path : `https://image.tmdb.org/t/p/w342${path}`;
}

/** A film as the interface shows it. */
export function shown(film: Pick<TmdbFilm, 'tmdbId' | 'releaseDate' | 'posterPath'> & { title: string | null }) {
  const year = film.releaseDate ? Number(film.releaseDate.slice(0, 4)) : null;
  // Without a title, its data was cleared: it shows again once fetched from TMDB.
  return {
    id: film.tmdbId,
    title: film.title ?? 'Film indisponible pour le moment',
    year,
    poster: posterAddress(film.posterPath),
  };
}
