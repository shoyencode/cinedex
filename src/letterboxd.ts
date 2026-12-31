// Reads the files of Letterboxd's export, in the browser.
import { readZip, ZipError } from './zip';

// The names of the columns read, as one real export has them (issue #41).
const columns = { name: 'Name', year: 'Year', watchedOn: 'Watched Date', rating: 'Rating', review: 'Review' };

/** A row as it is sent to the server, which checks it. Nothing else of the file leaves the browser. */
export type Row = Record<keyof typeof columns, string> & { undated?: true };

/** The lines of a CSV text, cut into cells; null when a quoted cell is not closed where it should. */
function cells(text: string) {
  const cell = /("[^"]*(?:""[^"]*)*"|(?!")[^,\r\n]*)(,|\r?\n|\r|$)/y;
  const lines: string[][] = [];
  let line: string[] = [];
  let separator = '';
  while (cell.lastIndex < text.length || separator === ',') {
    const found = cell.exec(text);
    if (!found) return null;
    const [, raw = '', end = ''] = found;
    line.push(raw.startsWith('"') ? raw.slice(1, -1).replaceAll('""', '"') : raw);
    separator = end;
    if (end !== ',') {
      // An empty line is not a row.
      if (line.length > 1 || line[0]) lines.push(line);
      line = [];
    }
  }
  return lines;
}

/** The rows of an export, or null for a file that cannot be read or lacks a column it needs. */
export function readExport(
  text: string,
  needed = [columns.name, columns.year, columns.watchedOn, columns.rating],
): Row[] | null {
  const [header, ...lines] = cells(text.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n')) ?? [];
  if (!header) return null;
  const at = (column: string) => header.indexOf(column);
  if (needed.some((column) => at(column) < 0)) return null;
  return lines.map((line) => {
    const value = (column: string) => line[at(column)] ?? '';
    return {
      name: value(columns.name).slice(0, 300),
      year: value(columns.year).trim(),
      watchedOn: value(columns.watchedOn).trim(),
      rating: value(columns.rating).trim(),
      // One character more than the diary takes, so that the server refuses it: a review is never cut.
      review: value(columns.review).slice(0, 5001),
    };
  });
}

/** The rows of both files, with one row for a viewing that each of them holds. */
export function merged(diary: Row[], reviews: Row[]) {
  const key = (row: Row) => JSON.stringify([row.name, row.year, row.watchedOn]);
  const rows = diary.map((row) => ({ ...row }));
  const alone = new Map<string, Row[]>();
  for (const row of rows) alone.set(key(row), [...(alone.get(key(row)) ?? []), row]);
  for (const review of reviews) {
    const same = alone.get(key(review))?.shift();
    if (!same) rows.push(review);
    else {
      same.rating ||= review.rating;
      same.review ||= review.review;
    }
  }
  return rows;
}

function parsed(text: string | undefined, needed?: string[]) {
  if (text === undefined) return [];
  const rows = readExport(text, needed);
  if (!rows) throw new ZipError('damaged');
  return rows;
}

/**
 * The viewings of the .zip as Letterboxd gives it, from the files at its root: those under « deleted » and
 * « orphaned » have other paths. Rows with a date come first. A film that only ratings.csv or watched.csv lists is
 * one row without a date, but only beside a diary.csv: `skipped` says these two were left out for lack of it.
 * `toSee` are the films of watchlist.csv, which are not viewings. Null when the .zip holds neither diary.csv,
 * reviews.csv nor watchlist.csv. Throws a ZipError.
 */
export async function readArchive(zip: Blob) {
  const [diary, reviews, ratings, watched, watchlist] = await readZip(zip, [
    'diary.csv',
    'reviews.csv',
    'ratings.csv',
    'watched.csv',
    'watchlist.csv',
  ]);
  if (diary === undefined && reviews === undefined && watchlist === undefined) return null;
  const rows = merged(parsed(diary), parsed(reviews));
  if (diary !== undefined) {
    const film = (row: Row) => JSON.stringify([row.name, row.year]);
    const listed = new Set(rows.map(film));
    // Ratings first: a film of both files keeps its note.
    const others = [
      ...parsed(ratings, [columns.name, columns.year, columns.rating]),
      ...parsed(watched, [columns.name, columns.year]),
    ];
    for (const row of others) {
      if (listed.has(film(row))) continue;
      listed.add(film(row));
      // Never a date from these files.
      rows.push({ ...row, watchedOn: '' });
    }
  }
  const undated = rows.filter((row) => !row.watchedOn).map((row): Row => ({ ...row, undated: true }));
  return {
    rows: [...rows.filter((row) => row.watchedOn), ...undated],
    // The title and year only: the date of the list is not used.
    toSee: parsed(watchlist, [columns.name, columns.year]).map(({ name, year }) => ({ name, year })),
    skipped: diary === undefined && (ratings !== undefined || watched !== undefined),
  };
}

// The server takes 16 rows at most: each may cost 3 of the 50 calls to TMDB that one request can make.
const rowsPerRequest = 16;
const charactersPerRequest = 18_000;

/** How many of the next rows go in one request: at least one. */
export function nextChunk(rows: object[], from: number) {
  let size = 0;
  let count = 0;
  for (const row of rows.slice(from, from + rowsPerRequest)) {
    size += JSON.stringify(row).length;
    if (count && size > charactersPerRequest) break;
    count += 1;
  }
  return count;
}
