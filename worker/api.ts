import { requireMember } from './auth/access';
import { exportAccount } from './auth/account';
import { Refused } from './auth/refused';
import { authRoute, checkOrigin, readBody } from './auth/routes';
import { cardsOf } from './cards';
import {
  addCategory,
  changeCategory,
  formCategories,
  importCategories,
  myCategories,
  removeCategory,
} from './categories';
import type { Member } from './data/accounts';
import { listPasskeys } from './data/devices';
import { removeFromWatchlist } from './data/watchlist';
import { addViewing, changeViewing, diaryOf, ownViewing, removeViewing } from './diary';
import type { Env } from './env';
import { filmPage, reviewsOf } from './film-page';
import { knownFilm, refreshOldest } from './films';
import { setHeart } from './hearts';
import { importRows } from './import';
import { accept, ask, members, profile, remove } from './members';
import { popularFilms, searchFilms } from './search';
import { shown } from './tmdb';
import { importToSee, toSee } from './watchlist';

type Handler = (member: Member) => unknown;

/** What each address gives to a signed-in member, or nothing for an unknown address. */
function memberRoute(env: Env, request: Request, pathname: string, now: number): Handler | undefined {
  const [, resource, id = '', action] = pathname.match(/^\/api\/([a-z]+)(?:\/([\w-]+))?(?:\/([a-z]+))?$/) ?? [];
  // `import` is the only word that stands where an id does.
  const address = [request.method, resource, id && (id === 'import' ? id : ':id'), action].filter(Boolean).join(' ');
  switch (address) {
    case 'GET me':
      return (member) => member;
    case 'GET export':
      return (member) => exportAccount(env.DB, member.id);
    case 'GET passkeys':
      return async (member) => ({ passkeys: await listPasskeys(env.DB, member.id) });
    case 'GET diary':
      return async (member) => ({ entries: await diaryOf(env, member.id, member.id, now) });
    case 'GET cards':
      return async (member) => ({ cards: await cardsOf(env.DB, member.id) });
    case 'GET members':
      return (member) => members(env, member.id);
    case 'GET members :id':
      return (member) => profile(env, id, member.id, now);
    case 'POST friends :id':
      return (member) => ask(env, member.id, id, now);
    case 'POST friends :id accept':
      return (member) => accept(env, member.id, id, now);
    case 'POST friends :id delete':
      return (member) => remove(env, member.id, id);
    case 'GET films :id':
      return async (member) => {
        const film = await knownFilm(env, Number(id), now);
        return { film: shown(film), categories: await formCategories(env.DB, member.id, film.genreIds, []) };
      };
    case 'GET films :id page':
      return (member) => filmPage(env, Number(id), member.id, now);
    case 'GET films :id reviews':
      return (member) => reviewsOf(env, Number(id), member.id, Number(new URL(request.url).searchParams.get('from')));
    case 'GET entries :id':
      return (member) => ownViewing(env, member.id, id);
    case 'GET categories':
      return (member) => myCategories(env.DB, member.id);
    case 'POST categories':
      return async (member) => addCategory(env.DB, member.id, await readBody(request), now);
    case 'POST categories import':
      return async (member) => importCategories(env.DB, member.id, await readBody(request), now);
    case 'POST categories :id':
      return async (member) => changeCategory(env.DB, member.id, id, await readBody(request));
    case 'POST categories :id delete':
      return (member) => removeCategory(env.DB, member.id, id, now);
    case 'GET popular':
      return async () => ({ films: await popularFilms(env, now) });
    case 'POST search':
      return async () => {
        const films = await searchFilms(env, await readBody(request));
        await refreshOldest(env, now);
        return { films };
      };
    case 'POST import':
      // Longer than other requests: it holds several reviews.
      return async (member) => importRows(env, member.id, await readBody(request, 40_000), now);
    case 'GET watchlist':
      return async (member) => ({ films: await toSee(env, member.id, now) });
    case 'POST watchlist':
      return async (member) => importToSee(env, member.id, await readBody(request, 40_000), now);
    case 'POST watchlist :id delete':
      return async (member) => {
        await removeFromWatchlist(env.DB, member.id, Number(id));
        return {};
      };
    case 'POST entries':
      return async (member) => addViewing(env, member.id, await readBody(request), now);
    case 'POST entries :id':
      return async (member) => changeViewing(env, member.id, id, await readBody(request), now);
    case 'POST entries :id heart':
      return (member) => setHeart(env, member.id, id, true, now);
    case 'POST entries :id unheart':
      return (member) => setHeart(env, member.id, id, false, now);
    case 'POST entries :id delete':
      return (member) => removeViewing(env, member.id, id);
  }
}

async function route(request: Request, env: Env, now: number): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (pathname === '/api/health') return Response.json({ ok: true });
  checkOrigin(env, request);
  if (pathname.startsWith('/api/auth/')) {
    const response = await authRoute(env, request, pathname.slice('/api/auth/'.length), now);
    if (response) return response;
  }
  const handler = memberRoute(env, request, pathname, now);
  if (!handler) return Response.json({ error: 'Unknown address' }, { status: 404 });
  // The session is checked before anything of the request is read.
  const { member, headers } = await requireMember(env.DB, request, now);
  try {
    return Response.json(await handler(member), { headers });
  } catch (error) {
    // A refusal still carries the renewed cookie, or the browser would forget the session early.
    if (error instanceof Refused) return Response.json({ error: error.code }, { status: error.status, headers });
    throw error;
  }
}

/** Entry point of the API. Everything under /api/ comes here; the rest is served as static files. */
export async function respond(request: Request, env: Env, now = Date.now()): Promise<Response> {
  let response: Response;
  try {
    response = await route(request, env, now);
  } catch (error) {
    if (error instanceof Refused) response = Response.json({ error: error.code }, { status: error.status });
    else {
      // Errors of the database name tables and columns, never the values.
      console.error(error instanceof Error ? error.message : 'Unknown error');
      response = Response.json({ error: 'server' }, { status: 500 });
    }
  }
  response.headers.set('cache-control', 'no-store');
  // Those of the static files are in public/_headers, which does not cover what the Worker answers.
  response.headers.set('x-content-type-options', 'nosniff');
  response.headers.set('referrer-policy', 'same-origin');
  response.headers.set('strict-transport-security', 'max-age=31536000');
  return response;
}
