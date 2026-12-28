import { requireMember } from './auth/access';
import { Refused } from './auth/refused';
import { authRoute, checkOrigin, readBody } from './auth/routes';
import type { Member } from './data/accounts';
import type { Env } from './env';
import { searchFilms } from './search';

type Handler = (member: Member) => unknown;

/** What each address gives to a signed-in member, or nothing for an unknown address. */
function memberRoute(env: Env, request: Request, pathname: string): Handler | undefined {
  if (request.method === 'GET') {
    if (pathname === '/api/me') return (member) => member;
    // The diary stays empty until films can be added (#3).
    if (pathname === '/api/diary') return () => ({ entries: [] });
  } else if (request.method === 'POST') {
    if (pathname === '/api/search') return async () => ({ films: await searchFilms(env, await readBody(request)) });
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
  const handler = memberRoute(env, request, pathname);
  if (!handler) return Response.json({ error: 'Unknown address' }, { status: 404 });
  // The session is checked before anything of the request is read.
  const { member, headers } = await requireMember(env.DB, request, now);
  return Response.json(await handler(member), { headers });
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
  return response;
}
