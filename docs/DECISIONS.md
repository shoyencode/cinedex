# Decisions

One line per choice, newest first: date, choice, reason, how to go back.

- 2026-12-28: the diary lists the latest viewing first, as a diary is read. To go back, change the order and its acceptance test.
- Start: React and Vite for the interface, Cloudflare Workers for the API and the hosting, all free. To change host, only `cloudflare.config.ts`, `worker/index.ts` and `worker/data/` need rewriting.
