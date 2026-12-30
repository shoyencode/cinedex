import { createInvitation } from '../data/accounts';
import { deleteAccount } from './account';
import { deviceRoute } from './devices';
import type { AuthEnv } from './env';
import { openRecovery, recover, recoveryOptions } from './recovery';
import { Refused } from './refused';
import { findGrant, register, registrationOptions } from './registration';
import { closeSession, currentSession, openSession, sessionHash } from './session';
import { signIn, signInOptions } from './sign-in';
import { hash, newToken } from './tokens';

export const invitationLife = 7 * 24 * 60 * 60 * 1000;

/** Writes are only accepted from our own interface: browsers always send the origin of a POST. */
export function checkOrigin(env: AuthEnv, request: Request) {
  if (request.method === 'GET' || request.method === 'HEAD') return;
  if (!env.ORIGINS.split(' ').includes(request.headers.get('origin') ?? '')) throw new Refused(403, 'origin');
}

export async function readBody(request: Request, longest = 20_000): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (text.length > longest) throw new Refused(413, 'too-large');
  try {
    const body: unknown = JSON.parse(text || '{}');
    if (body && typeof body === 'object') return body as Record<string, unknown>;
  } catch {
    // Refused below.
  }
  throw new Refused(400, 'body');
}

function signedIn(cookie: string) {
  return Response.json({}, { headers: { 'set-cookie': cookie } });
}

/** The routes under /api/auth/. They are all POSTs, so no token or code is ever in an address. */
export async function authRoute(env: AuthEnv, request: Request, route: string, now: number): Promise<Response | null> {
  if (request.method !== 'POST') return null;
  if (route === 'sign-out') return signedIn(await closeSession(env.DB, request));
  if (['invitations', 'recoveries', 'account/delete'].includes(route) || route.startsWith('passkeys')) {
    // The session is checked before anything of the request is read.
    const session = await currentSession(env.DB, request, now);
    if (!session) throw new Refused(401, 'signed-out');
    // The session may just have been renewed: the browser must get the new cookie.
    const headers: Record<string, string> = session.renewed ? { 'set-cookie': session.renewed } : {};
    if (route === 'account/delete') {
      await deleteAccount(env.DB, session.member, await readBody(request));
      return signedIn(await closeSession(env.DB, request));
    }
    if (route !== 'invitations') {
      const current = await sessionHash(request);
      const answer = await deviceRoute(env, session.member, current, route, await readBody(request), now);
      return answer && Response.json(answer, { headers });
    }
    if (session.member.role !== 'owner') throw new Refused(403, 'owner-only');
    const token = newToken();
    await createInvitation(env.DB, await hash(token), session.member.id, now + invitationLife);
    return Response.json({ token }, { headers });
  }
  const body = await readBody(request);
  switch (route) {
    case 'invitation':
      await findGrant(env, body, now);
      return Response.json({});
    case 'register/options':
      return Response.json(await registrationOptions(env, body, now));
    case 'register': {
      const member = await register(env, body, now);
      return signedIn(await openSession(env.DB, member.id, now));
    }
    case 'recovery':
      await openRecovery(env, body, now);
      return Response.json({});
    case 'recover/options':
      return Response.json(await recoveryOptions(env, body, now));
    case 'recover':
      return signedIn(await openSession(env.DB, await recover(env, body, now), now));
    case 'sign-in/options':
      return Response.json(await signInOptions(env, now));
    case 'sign-in':
      return signedIn(await openSession(env.DB, await signIn(env, body, now), now));
    default:
      return null;
  }
}
