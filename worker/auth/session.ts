import { createSession, deleteSession, findSession, type Member, renewSession } from '../data/accounts';
import { hash, newToken } from './tokens';

const day = 24 * 60 * 60 * 1000;
export const sessionLife = 90 * day;

// "__Host-": the browser only accepts it over HTTPS (or localhost), for this exact host and every path.
const name = '__Host-session';

function cookie(value: string, maxAge: number) {
  return `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge / 1000}`;
}

function read(request: Request) {
  const cookies = request.headers.get('cookie')?.split(';') ?? [];
  return cookies
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

/** Opens a session and returns the cookie that carries it. */
export async function openSession(db: D1Database, memberId: string, now: number) {
  const token = newToken();
  await createSession(db, await hash(token), memberId, now, now + sessionLife);
  return cookie(token, sessionLife);
}

/** The signed-in member, or null. Using a session renews it, at most once a day: `renewed` is then its new cookie. */
export async function currentSession(
  db: D1Database,
  request: Request,
  now: number,
): Promise<{ member: Member; renewed?: string } | null> {
  const token = read(request);
  if (!token) return null;
  const tokenHash = await hash(token);
  const found = await findSession(db, tokenHash, now);
  if (!found) return null;
  const { expiresAt, ...member } = found;
  if (expiresAt - now > sessionLife - day) return { member };
  await renewSession(db, tokenHash, now + sessionLife);
  return { member, renewed: cookie(token, sessionLife) };
}

/** How the database knows the session of this request. */
export function sessionHash(request: Request) {
  return hash(read(request) ?? '');
}

/** Revokes the session and returns the cookie that removes it from the browser. */
export async function closeSession(db: D1Database, request: Request) {
  const token = read(request);
  if (token) await deleteSession(db, await hash(token));
  return cookie('', 0);
}
