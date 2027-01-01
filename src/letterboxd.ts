// Reads the diary.csv and reviews.csv of Letterboxd's export, in the browser.
import { readZip, ZipError } from './zip';

// The names of the columns read, as one real export has them (issue #41).
const columns = { name: 'Name', year: 'Year', watchedOn: 'Watched Date', rating: 'Rating', review: 'Review' };

/** A row as it is sent to the server, which checks it. Nothing else of the file leaves the browser. */
export type Row = Record<keyof typeof columns, string>;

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

/** The rows of an export, or null for a file that cannot be read or lacks a column. Only the review may be absent. */
export function readExport(text: string): Row[] | null {
  const [header, ...lines] = cells(text.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n')) ?? [];
  if (!header) return null;
  const at = (column: string) => header.indexOf(column);
  const needed = [columns.name, columns.year, columns.watchedOn, columns.rating];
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

/**
 * The viewings of the .zip as Letterboxd gives it, from the two files at its root: those under « deleted » and
 * « orphaned » have other paths. Null when it holds neither. Throws a ZipError.
 */
export async function readArchive(zip: Blob) {
  const files = (await readZip(zip, ['diary.csv', 'reviews.csv'])).map((text) => {
    const rows = readExport(text);
    if (!rows) throw new ZipError('damaged');
    return rows;
  });
  const [first, second = []] = files;
  return first ? merged(first, second) : null;
}

// The server takes 16 rows at most: each may cost 3 of the 50 calls to TMDB that one request can make.
const rowsPerRequest = 16;
const charactersPerRequest = 18_000;

/** How many of the next rows go in one request: at least one. */
export function nextChunk(rows: Row[], from: number) {
  let size = 0;
  let count = 0;
  for (const row of rows.slice(from, from + rowsPerRequest)) {
    size += JSON.stringify(row).length;
    if (count && size > charactersPerRequest) break;
    count += 1;
  }
  return count;
}
