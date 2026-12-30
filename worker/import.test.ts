import { afterEach, describe, expect, it, vi } from 'vitest';
import { importRows } from './import';
import { testDatabase } from './test-db';

afterEach(() => vi.unstubAllGlobals());

const now = Date.parse('2026-12-30');

describe('importRows', () => {
  it('makes 48 calls to TMDB and 4 queries at most for a full request', async () => {
    const titles = Array.from({ length: 16 }, (_, index) => `Film ${index + 1}`);
    // The worst case: the film of every row answers to its English title only, so its page is asked for too.
    const fetch = vi.fn(async (address: string) => {
      const { pathname, searchParams } = new URL(address);
      const id = Number(searchParams.get('query')?.slice(5) ?? pathname.split('/').pop());
      const film = { id, title: `Film ${id}`, release_date: '2001-05-04' };
      if (!pathname.includes('search')) return Response.json(film);
      return Response.json({ results: searchParams.get('language') === 'en-US' ? [film] : [] });
    });
    vi.stubGlobal('fetch', fetch);
    const { d1, rows: read } = testDatabase();
    await d1.prepare("INSERT INTO members (id, display_name, role, created_at) VALUES ('m', 'M', 'member', 0)").run();
    const queries = vi.spyOn(d1, 'prepare');
    const rows = titles.map((name) => ({ name, year: '2001', watchedOn: '2026-03-12', rating: '3', review: 'Seen.' }));

    const answer = await importRows({ DB: d1, TMDB_API_READ_TOKEN: 't' } as never, 'm', { rows }, now);

    expect(answer).toEqual({ processed: 16, refused: [], retryAfter: undefined });
    expect(fetch).toHaveBeenCalledTimes(48);
    expect(queries).toHaveBeenCalledTimes(4);
    const count = 'SELECT COUNT(*) AS n FROM diary_entries e JOIN reviews r ON r.entry_id = e.id';
    expect(read(count)).toEqual([{ n: 16 }]);
  });
});
