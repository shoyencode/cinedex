import { isoBase64URL } from '@simplewebauthn/server/helpers';

/** A random 256-bit token. */
export function newToken() {
  return isoBase64URL.fromBuffer(crypto.getRandomValues(new Uint8Array(32)));
}

/** What the database keeps in place of a token, a code or a challenge. */
export async function hash(value: string) {
  return isoBase64URL.fromBuffer(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))),
  );
}
