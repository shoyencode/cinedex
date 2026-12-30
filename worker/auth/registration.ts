import {
  generateRegistrationOptions,
  type RegistrationResponseJSON,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import {
  codeWasUsed,
  createMember,
  createOwner,
  joinWithInvitation,
  type Member,
  nameIsTaken,
  openInvitation,
  type Passkey,
  type Role,
} from '../data/accounts';
import { findOwner, recoverOwner } from '../data/devices';
import { answeredChallenge, newChallenge } from './challenge';
import type { AuthEnv } from './env';
import { Refused } from './refused';
import { hash } from './tokens';

/** A shorter OWNER_CODE could be guessed: it is treated as not set. */
export const codeLength = 20;

/** What allows someone to create an account: an invitation link, or the owner code on /setup. */
export type Grant = {
  kind: 'invitation' | 'code' | 'dev';
  role: Role;
  hash: string;
  /** A test account: the server names it, so that no answer says which names exist. */
  test?: boolean;
  /** A new owner code when the owner exists: it gives them a passkey, and creates no account. */
  owner?: { id: string; name: string };
};

export async function findGrant(env: AuthEnv, body: Record<string, unknown>, now: number): Promise<Grant> {
  const { invitation, code } = body;
  if (typeof code === 'string') return ownerGrant(env, code);
  if (typeof invitation !== 'string' || !invitation) throw new Refused(410, 'invitation');
  // The dev links exist in mode "dev" only; the passkey domain is checked too, in case one is ever set online.
  if (env.RP_ID === 'localhost') {
    if (invitation === env.DEV_INVITATION) return { kind: 'dev', role: 'member', hash: '' };
    if (invitation === env.DEV_OWNER_INVITATION) return { kind: 'dev', role: 'owner', hash: '' };
  }
  const tokenHash = await hash(invitation);
  const open = await openInvitation(env.DB, tokenHash, now);
  const test = !!open && open.testUntil !== null;
  if (!open || (test && env.TEST_ACCOUNTS !== '1')) throw new Refused(410, 'invitation');
  return { kind: 'invitation', role: 'member', hash: tokenHash, test };
}

async function ownerGrant(env: AuthEnv, code: string): Promise<Grant> {
  const expected = env.OWNER_CODE?.trim() ?? '';
  if (expected.length < codeLength) throw new Refused(503, 'not-configured');
  // Hashes are compared, so the time taken says nothing about the code.
  const codeHash = await hash(code.trim());
  if (codeHash !== (await hash(expected))) throw new Refused(403, 'code');
  if (await codeWasUsed(env.DB, codeHash)) throw new Refused(409, 'setup-done');
  return { kind: 'code', role: 'owner', hash: codeHash, owner: (await findOwner(env.DB)) ?? undefined };
}

async function checkName(db: D1Database, value: unknown) {
  const name = typeof value === 'string' ? value.normalize('NFC').trim().replace(/\s+/g, ' ') : '';
  // No control or invisible characters, which would let one member pass for another.
  if (/\p{C}/u.test(name)) throw new Refused(400, 'name-characters');
  if (!name || name.length > 40) throw new Refused(400, 'name');
  if (await nameIsTaken(db, name)) throw new Refused(409, 'name-taken');
  return name;
}

const testName = (invitation: string) => `Test ${invitation.slice(0, 12)}`;

/** The id of the future member comes from the challenge, so both steps agree without trusting the browser. */
async function memberId(challenge: string) {
  return (await hash(`member:${challenge}`)).slice(0, 22);
}

/** What the browser needs to create a passkey for this member. `existing` are those a device must not repeat. */
export function passkeyOptions(
  env: AuthEnv,
  member: { id: string; name: string },
  challenge: string,
  existing: { id: string }[] = [],
) {
  return generateRegistrationOptions({
    rpName: 'cinedex',
    rpID: env.RP_ID,
    userName: member.name,
    userDisplayName: member.name,
    userID: new TextEncoder().encode(member.id),
    challenge: isoBase64URL.toBuffer(challenge),
    excludeCredentials: existing,
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
}

export async function registrationOptions(env: AuthEnv, body: Record<string, unknown>, now: number) {
  const { owner, test, hash } = await findGrant(env, body, now);
  const name = owner?.name ?? (test ? testName(hash) : await checkName(env.DB, body.name));
  const challenge = await newChallenge(env.DB, now);
  return passkeyOptions(env, { id: owner?.id ?? (await memberId(challenge)), name }, challenge);
}

export async function verifyPasskey(
  env: AuthEnv,
  response: RegistrationResponseJSON,
  challenge: string,
): Promise<Passkey> {
  const result = await verifyRegistrationResponse({
    response,
    expectedChallenge: challenge,
    expectedOrigin: env.ORIGINS.split(' '),
    expectedRPID: env.RP_ID,
  }).catch(() => null); // The reason may quote the request: it is neither logged nor returned.
  if (!result?.verified) throw new Refused(400, 'passkey');
  const { id, publicKey, counter, transports } = result.registrationInfo.credential;
  return {
    credentialId: id,
    publicKey: isoBase64URL.fromBuffer(publicKey),
    counter,
    transports: (transports ?? []).join(' '),
  };
}

/** Creates the account. The invitation or the code is used up only here, once the passkey is verified. */
export async function register(env: AuthEnv, body: Record<string, unknown>, now: number): Promise<Member> {
  const grant = await findGrant(env, body, now);
  // The typed name is ignored when the owner comes back: their account keeps its own.
  const name = grant.owner?.name ?? (grant.test ? testName(grant.hash) : await checkName(env.DB, body.name));
  const response = body.response as RegistrationResponseJSON;
  const challenge = await answeredChallenge(env.DB, response, now);
  const passkey = await verifyPasskey(env, response, challenge);
  if (grant.owner) {
    if (!(await recoverOwner(env.DB, grant.owner.id, passkey, grant.hash, now))) throw new Refused(409, 'setup-done');
    return { ...grant.owner, role: 'owner' };
  }
  const member: Member = { id: await memberId(challenge), name, role: grant.role };
  await save(env.DB, grant, member, passkey, now).catch((error) => {
    // Someone took the name since it was checked.
    if (String(error).includes('members.display_name')) throw new Refused(409, 'name-taken');
    throw error;
  });
  return member;
}

async function save(db: D1Database, grant: Grant, member: Member, passkey: Passkey, now: number) {
  if (grant.kind === 'dev') await createMember(db, member, passkey, now);
  else if (grant.kind === 'code') {
    if (!(await createOwner(db, member, passkey, grant.hash, now))) throw new Refused(409, 'setup-done');
  } else if (!(await joinWithInvitation(db, member, passkey, grant.hash, now))) {
    throw new Refused(410, 'invitation');
  }
}
