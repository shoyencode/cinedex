/// <reference types="node" />
// Unit tests only: a database in memory with the real migrations, behind the few D1 methods that worker/data/ uses.
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

export function testDatabase() {
  const db = new DatabaseSync(':memory:');
  const folder = new URL('../migrations/', import.meta.url);
  for (const file of readdirSync(folder).sort()) db.exec(readFileSync(new URL(file, folder), 'utf8'));

  function prepare(sql: string, values: SQLInputValue[] = []) {
    const run = () => ({ meta: { changes: Number(db.prepare(sql).run(...values).changes) } });
    return {
      bind: (...bound: SQLInputValue[]) => prepare(sql, bound),
      first: async () => {
        const row = db.prepare(sql).get(...values) ?? null;
        // The answer arrives a moment after the read, as with D1: two requests can then cross between them.
        await new Promise((resolve) => setTimeout(resolve, 2));
        return row;
      },
      all: async () => ({ results: db.prepare(sql).all(...values) }),
      run: async () => run(),
      execute: run,
    };
  }
  // Like D1, a batch is one transaction.
  async function batch(statements: ReturnType<typeof prepare>[]) {
    db.exec('BEGIN');
    try {
      const results = statements.map((statement) => statement.execute());
      db.exec('COMMIT');
      return results;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  const d1 = { prepare, batch } as unknown as D1Database;
  return { d1, rows: (sql: string) => db.prepare(sql).all() };
}
