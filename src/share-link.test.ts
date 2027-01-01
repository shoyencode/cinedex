import { expect, test } from 'vitest';
import { sharedAtMost } from '../worker/category-rules';
import { genres } from '../worker/genres';
import { readShareLink, shareLink } from './share-link';

/** Each character of `bytes` is one byte. */
const base64url = (bytes: string) => btoa(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
const hashOf = (data: unknown) => {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  return `#${base64url(String.fromCharCode(...bytes))}`;
};
const read = (data: unknown) => readShareLink(hashOf(data), genres);
const many = (count: number) => Array.from({ length: count }, (_, place) => [`n${place}`, null]);

test('reads back what a link was made of, accents and emoji included', () => {
  const categories = [
    { name: 'Scénario 🎬', genres: null },
    { name: 'Frissons', genres: [27, 53] },
  ];
  expect(readShareLink(new URL(shareLink('https://example.test', categories)).hash, genres)).toEqual(categories);
});

test('holds as many categories as the limit, and no more', () => {
  expect(read(many(sharedAtMost))).toHaveLength(sharedAtMost);
  expect(read(many(sharedAtMost + 1))).toBeNull();
});

test('takes the longest link written here', () => {
  const all = genres.map((genre) => genre.id);
  const categories = many(sharedAtMost).map((_, place) => ({ name: `${place}`.padEnd(40, '€'), genres: all }));
  expect(readShareLink(new URL(shareLink('https://example.test', categories)).hash, genres)).toEqual(categories);
});

test('refuses whole a link that is broken or breaks a rule', () => {
  const wrong = [
    '',
    '#',
    '#abc!%',
    '#aGVsbG8',
    // Bytes that are not UTF-8.
    `#${base64url(String.fromCharCode(0x5b, 0xff, 0x5d))}`,
    `#${'A'.repeat(50_000)}`,
    hashOf({ name: 'x' }),
    hashOf([]),
    hashOf(['x']),
    hashOf([['x']]),
    hashOf([['x', null, 4]]),
    hashOf([[12, null]]),
    hashOf([['a'.repeat(41), null]]),
    hashOf([[' ​ ', null]]),
    hashOf([['x', []]]),
    hashOf([['x', ['27']]]),
    hashOf([['x', [999999]]]),
    hashOf([
      ['Image', null],
      [' image ', null],
    ]),
  ];
  for (const hash of wrong) expect(readShareLink(hash, genres), hash.slice(0, 80)).toBeNull();
});
