# Known traps

One line per trap: what misleads, and what to do instead. A trap that comes back becomes an automatic check.

- D1: rebuilding a parent table (the usual way to change a column) silently deletes its children through `ON DELETE CASCADE`, even with `defer_foreign_keys`. Never rebuild one: get nullable columns right first, then only add columns.
