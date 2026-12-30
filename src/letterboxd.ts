// Reads the diary.csv and reviews.csv of Letterboxd's export, in the browser.

// The names of the columns read. Not checked against a real export yet (issue #41): this is the only place to correct.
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
