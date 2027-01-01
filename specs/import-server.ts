import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { BrowserContext } from '@playwright/test';
import { convertV4MiniflareOptions, Miniflare, Response } from 'miniflare';

/**
 * An invented film of the stand-in for TMDB. Without `en` or `original`, it has the same title everywhere. Without
 * `released`, it has a release in its year only. With `series`, it is a series: only their search knows it.
 */
export type Film = {
  title: string;
  year: number;
  en?: string;
  original?: string;
  votes?: number;
  released?: number[];
  series?: true;
};

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .toLowerCase();

/**
 * A server of its own, as private-server.ts, but whose application asks TMDB for real and is answered here: the
 * test chooses the films, sees every call, and can have TMDB answer "too many requests". Only the search for a film
 * the search for a series and the page of a film are answered, as TMDB does: titles in the language asked, 20 results a page.
 */
export async function tmdbServer(films: Film[]) {
  const output = '.cloudflare/output/v1/workers/default';
  const built = JSON.parse(readFileSync(`${output}/worker.config.json`, 'utf8'));
  const vars = Object.entries(built.env as Record<string, { type: string; value: string }>)
    .filter(([, binding]) => binding.type === 'text')
    .map(([name, binding]) => [name, binding.value]);

  const printed: string[] = [];
  /** When each call to TMDB arrived. */
  const calls: number[] = [];
  /** How many calls to TMDB each request to the application made. */
  const perRequest: number[] = [];
  let busy: { after: number; duration: number; until?: number } | undefined;
  let refusedAt: number | undefined;

  const answer = (film: Film, id: number, language: string) => ({
    id,
    title: language.startsWith('en') ? (film.en ?? film.title) : film.title,
    original_title: film.original ?? film.en ?? film.title,
    release_date: `${film.year}-05-04`,
    poster_path: null,
    genre_ids: [18],
    vote_count: film.votes ?? 500,
    adult: false,
  });

  function tmdb(address: URL) {
    const language = address.searchParams.get('language') ?? 'en-US';
    if (address.pathname === '/3/search/movie') {
      const query = plain(address.searchParams.get('query') ?? '');
      const year = address.searchParams.get('primary_release_year') ?? address.searchParams.get('year');
      const found = films.flatMap((film, index) => {
        if (film.series) return [];
        const titles = [film.title, film.en, film.original].filter((title) => title !== undefined);
        const matches = query && titles.some((title) => plain(title).includes(query));
        return matches && (!year || Number(year) === film.year) ? [answer(film, index + 1, language)] : [];
      });
      const page = Number(address.searchParams.get('page') ?? 1);
      const results = found.slice((page - 1) * 20, page * 20);
      return Response.json({ page, results, total_pages: Math.ceil(found.length / 20), total_results: found.length });
    }
    if (address.pathname === '/3/search/tv') {
      const query = plain(address.searchParams.get('query') ?? '');
      const year = address.searchParams.get('first_air_date_year');
      const results = films
        .filter((film) => film.series && plain(film.title).includes(query) && (!year || Number(year) === film.year))
        .map((film) => ({ name: film.title, original_name: film.title, first_air_date: `${film.year}-05-04` }));
      return Response.json({ page: 1, results, total_pages: 1, total_results: results.length });
    }
    const id = Number(address.pathname.match(/^\/3\/movie\/(\d+)$/)?.[1]);
    const film = films[id - 1];
    if (!film || film.series) return Response.json({}, { status: 404 });
    const dates = (film.released ?? [film.year]).map((year) => ({ release_date: `${year}-05-04T00:00:00.000Z` }));
    return Response.json({ ...answer(film, id, language), release_dates: { results: [{ release_dates: dates }] } });
  }

  const application = new Miniflare(
    convertV4MiniflareOptions({
      handleStructuredLogs: ({ message }) => printed.push(message),
      modules: true,
      scriptPath: `${output}/bundle/${built.manifest.mainModule}`,
      compatibilityDate: built.compatibilityDate,
      compatibilityFlags: built.compatibilityFlags,
      d1Databases: ['DB'],
      bindings: { ...Object.fromEntries(vars), TMDB_FIXTURES: '0', TMDB_API_READ_TOKEN: 'invented-token' },
      outboundService: (request) => {
        const address = new URL(request.url);
        if (address.hostname !== 'api.themoviedb.org') return new Response('Unknown host', { status: 502 });
        const now = Date.now();
        calls.push(now);
        if (busy && calls.length > busy.after) {
          busy.until ??= now + busy.duration;
          if (now < busy.until) {
            refusedAt ??= now;
            return Response.json({}, { status: 429, headers: { 'retry-after': '1' } });
          }
        }
        return tmdb(address);
      },
    }),
  );
  const database = () => application.getD1Database('DB');
  const db = await database();
  for (const statement of schema()) await db.prepare(statement).run();

  let served = false;
  let queue: Promise<unknown> = Promise.resolve();
  async function serve(context: BrowserContext) {
    // Closed by the end of the test, whether it passed or not.
    if (!served) context.once('close', () => application.dispose());
    served = true;
    await context.route('**/api/**', async (route) => {
      const request = route.request();
      const headers = Object.entries(await request.allHeaders()).filter(([name]) => !name.startsWith(':'));
      // One request at a time, so that each call to TMDB is counted for the request that made it.
      const turn = queue.then(async () => {
        const before = calls.length;
        const response = await application.dispatchFetch(request.url(), {
          method: request.method(),
          headers,
          body: request.postData(),
        });
        const body = Buffer.from(await response.arrayBuffer());
        perRequest.push(calls.length - before);
        return { response, body };
      });
      queue = turn.catch(() => {});
      const { response, body } = await turn;
      const kept = [...response.headers].filter(([name]) => !/encoding|content-length/.test(name));
      // The page may be gone by the time the answer is ready.
      await route.fulfill({ status: response.status, headers: Object.fromEntries(kept), body }).catch(() => {});
    });
  }

  async function rows(sql: string, ...values: (string | number)[]) {
    const { results } = await (await database())
      .prepare(sql)
      .bind(...values)
      .all();
    return results;
  }

  /** After this many calls, TMDB refuses every call for this long, asking each time to wait one second. */
  const beBusy = (after: number, duration = 1000) => {
    busy = { after, duration };
  };
  /** TMDB answers again. */
  const beFree = () => {
    busy = undefined;
  };
  /** How many calls arrived during the second that followed the first refusal, that one not counted. */
  const callsWhileBusy = () =>
    refusedAt === undefined
      ? undefined
      : calls.filter((at) => at >= (refusedAt as number)).filter((at) => at < (busy?.until ?? 0)).length - 1;

  return { serve, rows, beBusy, beFree, callsWhileBusy, perRequest: () => perRequest, logs: () => printed.join('\n') };
}

/** The tables and indexes that the migrations end with, one statement each. */
function schema() {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of readdirSync('migrations').sort()) sqlite.exec(readFileSync(`migrations/${file}`, 'utf8'));
  const sql = "SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid";
  return sqlite
    .prepare(sql)
    .all()
    .map((row) => String(row.sql));
}
