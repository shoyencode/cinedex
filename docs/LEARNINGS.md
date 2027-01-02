# Known traps

One line per trap: what misleads, and what to do instead. A trap that comes back becomes an automatic check.

- D1: rebuilding a parent table (the usual way to change a column) silently deletes its children through `ON DELETE CASCADE`, even with `defer_foreign_keys`. Never rebuild one: get nullable columns right first, then only add columns.
- Opening an `/api/` address as a page shows the application, not the API (`notFoundHandling: 'single-page-application'`). Call the API with `fetch`, never through a plain link or a form; a download needs the same care.
- In a browser test, `request.headers()` includes the cookie: replayed as is by another member, it still acts as its author. Remove the cookie before sending it again.
- A test listed in `specs/pending.json` can pass before its screen exists, through a redirect to another screen: it then turns the checks red. Remove its title and say what it does not check.
- A deployment applies the migrations before the code: if the code then fails or is rolled back, the older code ignores a limit held in a new column. Write such a row so that the older code refuses it.
- A trigger in a migration can pass locally and fail online with "incomplete input": D1 separates the statements itself, and only knows a trigger by `BEGIN` in capitals, without Windows line endings (cloudflare/workers-sdk issues 15314 and 14991). A `CASE` in it needs parentheses (issue 4727). Code that cuts a migration at each `;` breaks it too.
- The private servers of `specs/` apply what the migrations end with (tables, indexes, triggers), not the rows they insert: code that needs such a row must cope without it.
