import { describe, expect, it } from 'vitest';
import { merged, nextChunk, readExport } from './letterboxd';

const header = 'Name,Year,Rating,Watched Date,Review';

describe('readExport', () => {
  it('reads quoted cells, line breaks and empty last cells', () => {
    const rows = readExport(`\uFEFF${header}\r\n"A, ""B""",2001,3,2026-03-12,"one\r\ntwo"\r\n\r\nC,2002,,,`);
    expect(rows).toEqual([
      { name: 'A, "B"', year: '2001', rating: '3', watchedOn: '2026-03-12', review: 'one\ntwo' },
      { name: 'C', year: '2002', rating: '', watchedOn: '', review: '' },
    ]);
  });

  it('refuses a cut quote, text after a quote and an empty file', () => {
    expect(readExport(`${header}\nA,2001,3,2026-03-12,"cut`)).toBeNull();
    expect(readExport(`${header}\n"A"b,2001,3,2026-03-12,`)).toBeNull();
    expect(readExport('')).toBeNull();
  });
});

describe('nextChunk', () => {
  it('takes 16 rows at most, fewer when they are long, and always one', () => {
    const row = (review: string) => ({ name: 'A', year: '2001', rating: '', watchedOn: '', review });
    expect(nextChunk(Array(40).fill(row('')), 0)).toBe(16);
    expect(nextChunk(Array(40).fill(row('x'.repeat(5000))), 0)).toBe(3);
    expect(nextChunk([row('\u0001'.repeat(5001))], 0)).toBe(1);
  });
});

describe('merged', () => {
  const row = (name: string, rating: string, review: string) => ({
    name,
    year: '2001',
    watchedOn: '2026-03-12',
    rating,
    review,
  });

  it('pairs a row of each file, and keeps the rows that only one holds', () => {
    const diary = [row('A', '3', ''), row('A', '4', ''), row('B', '', '')];
    const reviews = [row('A', '3', 'kept'), row('B', '2', 'filled'), row('C', '', 'alone')];
    expect(merged(diary, reviews)).toEqual([
      row('A', '3', 'kept'),
      row('A', '4', ''),
      row('B', '2', 'filled'),
      row('C', '', 'alone'),
    ]);
  });
});
