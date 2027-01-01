// A share link holds its categories after "#", as base64url of the JSON [[name, genre ids or null], …]. Anyone can
// write one: what is read from it is checked like a typed category, and checked again by the server.
import { categoryKey, categoryName, isGenreChoice, sharedAtMost } from '../worker/category-rules';

export type Shared = { name: string; genres: number[] | null };

export function shareLink(origin: string, categories: Shared[]) {
  const json = JSON.stringify(categories.map(({ name, genres }) => [name, genres]));
  const bytes = Array.from(new TextEncoder().encode(json), (byte) => String.fromCharCode(byte)).join('');
  const data = btoa(bytes).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  return `${origin}/shared-categories#${data}`;
}

// Far above what the longest link written here takes.
const longest = 40_000;

function decode(data: string): unknown {
  if (data.length > longest || !/^[\w-]+$/.test(data)) return null;
  try {
    const bytes = Uint8Array.from(atob(data.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
}

/** The categories of what follows "#", or null when the link is broken or breaks a rule: it is refused whole. */
export function readShareLink(hash: string, known: { id: number }[]): Shared[] | null {
  const list = decode(hash.replace(/^#/, ''));
  if (!Array.isArray(list) || list.length === 0 || list.length > sharedAtMost) return null;
  const categories: Shared[] = [];
  const keys = new Set<string>();
  for (const one of list as unknown[]) {
    if (!Array.isArray(one) || one.length !== 2) return null;
    const name = categoryName(one[0]);
    const genres: unknown = one[1];
    if (name === null || !isGenreChoice(genres, known) || keys.has(categoryKey(name))) return null;
    keys.add(categoryKey(name));
    categories.push({ name, genres });
  }
  return categories;
}
