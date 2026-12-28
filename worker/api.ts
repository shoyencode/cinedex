import type { AuthEnv } from './auth/env';
import { Refused } from './auth/refused';
import { authRoute, checkOrigin } from './auth/routes';
import { currentSession } from './auth/session';

async function route(request: Request, env: AuthEnv, now: number): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (pathname === '/api/health') return Response.json({ ok: true });
  checkOrigin(env, request);
  if (pathname.startsWith('/api/auth/')) {
    const response = await authRoute(env, request, pathname.slice('/api/auth/'.length), now);
    if (response) return response;
  } else if (request.method === 'GET' && (pathname === '/api/me' || pathname === '/api/diary')) {
    const session = await currentSession(env.DB, request, now);
    if (!session) throw new Refused(401, 'signed-out');
    const headers: Record<string, string> = session.renewed ? { 'set-cookie': session.renewed } : {};
    // The diary stays empty until films can be added (#3).
    const data = pathname === '/api/me' ? session.member : { entries: [] };
    return Response.json(data, { headers });
  }
  return Response.json({ error: 'Unknown address' }, { status: 404 });
}

/** Entry point of the API. Everything under /api/ comes here; the rest is served as static files. */
export async function respond(request: Request, env: AuthEnv, now = Date.now()): Promise<Response> {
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
