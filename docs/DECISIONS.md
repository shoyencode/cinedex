# Decisions

One line per choice, newest first: date, choice, reason, how to go back.

- 2026-12-30: clearing every category score of a viewing gives back the note set by hand, if it had one, and otherwise leaves it « Sans note » (issue #84, correcting a rule of #37), as existing ratings are never lost or silently changed. To go back, change `specs/hand-note.spec.ts` and `scored` in `worker/diary.ts`.
- 2026-12-30: an agent tries the staging site with an account limited to 4 hours, given by a workflow that receives only a hash, so no secret goes through a chat. On trial until 2027-01-25. To go back: run `test-account` with `close` first, or a test account left there becomes an ordinary member; then remove the workflow and what reads `test_until`. The two empty columns stay.
- 2026-12-29: the popular films are TMDB's trending films of the week, without adult ones, as its "popular" list holds more oddities. One list for all members is kept 6 hours in the Worker's memory: no table, and few calls. To change it, `popularTmdb` in `worker/tmdb.ts` and `popularFilms` in `worker/search.ts`.
- 2026-12-29: removing a passkey ends the member's other sessions, or a lost phone would stay signed in for 90 days. To go back, `removePasskey` in `worker/data/devices.ts`.
- 2026-12-29: cinedex installs from its web manifest with no service worker: nothing works offline, and no cache can show an old version or keep a member's data after sign-out. To go further, a later issue.
- 2026-12-29: a new `OWNER_CODE` ends the owner's other sessions, as a recovery link does for a member: the safest reading where issue #6 does not say. To go back, `recoverOwner` in `worker/data/devices.ts`.
- 2026-12-29: a new recovery link replaces the member's unused one, so only one can work at a time; the owner cannot make one for themselves. To go back, `createRecoveryLink` in `worker/data/devices.ts`.
- 2026-12-28: a film is saved when it is added to a diary and fetched again after 5 months; TMDB's terms do not allow more than 6 months (item copied by the owner), and this keeps a margin. A daily task refreshes old films, 20 at most, and clears after 170 days what it could not (170, plus a day, plus Cloudflare's 7-day restore, stays under 6 months). To change it, `filmLife` and `filmLimit` in `worker/films.ts`.
- 2026-12-28: film data comes from TMDB through our server only, so the token never reaches a browser; posters load straight from TMDB, so none is copied. To change source, replace `worker/tmdb.ts`.
- 2026-12-28: sign-in by passkey (`@simplewebauthn`), no password or email: free, and nothing to leak. Passkeys are bound to the host name, so moving to another domain later means keeping the old one online or enrolling everyone again. To go back, replace `worker/auth/`.
- 2026-12-28: every member sees the ratings and reviews of the other members, and nobody else does: the owner's answer, as profiles are visible between members. To go back, change issue #3 and the tests of `specs/profiles.spec.ts`.
- 2026-12-28: the diary lists the latest viewing first, as a diary is read. To go back, change the order and its acceptance test.
- Start: React and Vite for the interface, Cloudflare Workers for the API and the hosting, all free. To change host, only `cloudflare.config.ts`, `worker/index.ts` and `worker/data/` need rewriting.
