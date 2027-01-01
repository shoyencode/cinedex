# Data and access

To update before adding any data or access.

| Data | Why | Where | Who can see it | Kept for how long |
|---|---|---|---|---|
| Display name, role, date of creation | Know who is who | D1 `members` | Signed-in members (name, diary, ratings and reviews) and the owner of the Cloudflare account | Until the account is deleted |
| Passkey: public key, identifier, counter, transports, date | Sign in without a password | D1 `passkeys` | The application only | Until the account is deleted |
| Session: hash of the token, expiry | Stay signed in | D1 `sessions`, cookie `__Host-session` in the browser | The application only | 90 days after the last use (then deleted at the next sign-in), or until sign-out, a recovery, or the removal of a passkey elsewhere |
| Challenge: hash, expiry, and the member who adds a passkey | Make each passkey answer work once | D1 `challenges` | The application only | Usable 5 minutes, deleted when answered or at the next sign-in attempt after that |
| Invitation: hash of the token, who made it, who used it, expiry | A link serves one person, once | D1 `invitations` | The application only | Until the account of its maker or user is deleted |
| Recovery link: hash of the token, who made it, for whom, expiry, date of use | Give a member back their account, once | D1 `invitations` | The application only | Until the account of its maker or member is deleted; an unused one until a new one replaces it |
| Film from TMDB: title, date, poster address, genres, number of votes | Show a diary without asking TMDB each time | D1 `films` | Members | Not personal. Fetched again after 5 months (on display, at a search, and by an hourly task). What could not be fetched again is cleared after 170 days, so that nothing from TMDB is kept 6 months, restores included; the film's number stays for the diaries |
| Diary entry: member, film, viewing date, rating, origin, date of creation, and the note set by hand while category scores replace it | The diary | D1 `diary_entries` | Signed-in members, except the note set by hand that is replaced, which is its author's alone; only its author changes or deletes it | Until its author deletes it, or their account is deleted |
| Review: text, date of last change | The diary | D1 `reviews` | As its entry | Until emptied, or its entry is deleted |
| Rating category: name, genres, date of creation and of deletion | Rate films on what the member cares about | D1 `categories` | Its member; other signed-in members see the name beside a score they are shown. Only its member changes or deletes it, or rates with it | Until the account is deleted: a deleted category stays, so that past viewings keep their scores |
| Category score of a viewing | The note of that viewing | D1 `category_scores` | As its entry | Until removed, or its entry is deleted |
| Film to see: member, film, date added here | The member's list of films to watch | D1 `watchlist` | Its member only | Until its member removes it, or their account is deleted |
| Test account on staging: the time when it stops (`test_until`), empty for everybody else | An agent tries the staging site without seeing anybody | D1 `members`, `invitations` | The application only | 4 hours at most, then deleted with all it wrote when the workflow closes it, or by the next hourly task, up to an hour later |
| Hash of a used `OWNER_CODE` | The code never works twice | D1 `invitations` | The application only | Forever; linked to no person |


Film search stores nothing. The text of a search goes by POST to our server, which sends it to TMDB without saying who asks. Posters are loaded by the browser from `image.tmdb.org`, so TMDB sees the IP address of the member. The token `TMDB_API_READ_TOKEN` is a secret of the Cloudflare dashboard: it stays on the server, and never appears in a log or an error.

- Every answer tells the browser to refuse other sites' code (only posters come from elsewhere), being framed, guessed file types, sending the address to other sites, and coming back without HTTPS (`public/_headers` for the files, `worker/api.ts` for `/api/`).
- Every input is checked in `worker/`, even if the interface already checks it.
- Personal data never appears in a log or an error message.
- No email, real name, birth date, IP address or analytics is stored. Workers logs are on without invocation logs, which would keep IP addresses.
- Cloudflare's restore of D1 keeps deleted data for 7 days.
- A share link of categories (`/shared-categories#<data>`) holds only the names and genres of the chosen categories, as readable text: whoever holds the link can read them, even without an account. It holds no member, score or token, it does not expire, and nothing is stored for it. It sits after `#`, so it is never sent in an address. Only a signed-in member can add its categories, to their own, after choosing them. Anyone can write such a link: the server applies the rules of a typed category to all it receives, takes 50 at most, and adds none if one is refused.
- Sign-in uses passkeys only. Accounts are created by invitation: a single-use link `/join#<token>` valid 7 days, made by the owner. The token sits after `#`, so it is never sent in an address.
- The first account is the owner's: `OWNER_CODE`, a secret of the Cloudflare dashboard of 20 characters or more, typed once on `/setup`. Without it, `/setup` refuses every code.
- Films, searches and every screen of a member need a session.
- Writes are refused unless the `Origin` header is the address of the application.
- A member adds and removes their own passkeys, never the last one. Removing one ends their other sessions.
- A member imports their Letterboxd export into their own diary: the `.zip`, or its `diary.csv` or `reviews.csv`. The browser reads the file; of a `.zip`, it unpacks only those two files, `ratings.csv`, `watched.csv` and `watchlist.csv` at its root (never `profile.csv`, `deleted/` or `orphaned/`), and refuses one of more than 1,000 files or 20 MB unpacked, counted while unpacking. It sends only, for each row, the title, year, watched date, rating and review, and whether the row has no date: not the other columns, and no copy of the file is kept. Of `watchlist.csv`, only the title and year are sent, to their own address: they go to the member's list of films to see, which only that member reads or changes. Viewings without a date are seen by the other members like the rest of the diary. The title and year go to TMDB from our server, without saying who asks.
- A member downloads their own data as one JSON file (`/api/export`): profile, public passkey data, session expiry dates, the dates of their links, diary and reviews (with the note set by hand that scores replace), their rating categories and scores, and their films to see. No token, code or hash is in it.
- A member deletes their own account, at once: the database removes with it everything that names them. The request names the account shown, so a page left open cannot delete another one. The owner can only leave once no other member is left.
- A lost device: the owner makes a single-use link `/recover#<token>`, valid 7 days, for one member. It adds a passkey, ends every session of that member, and offers to remove the old passkeys. Whoever holds the link gets the account: the owner sends it to that person only.
- The owner sets a new `OWNER_CODE` and types it on `/setup`: it adds a passkey to their account and ends its sessions.
- A test account (`TEST_ACCOUNTS`, never in production) is a member that sees only itself and that nobody sees. The server names it, so no answer tells which names exist. The workflow `test-account` opens one at a time on staging, from the hash of an invitation that the agent keeps: every agent can start it, it holds the Cloudflare token, and it stops opening on 2027-01-25. What a test account can still learn: whether a film was already added by someone, never by whom, from the speed of its page. While one is open, the owner cannot delete their own account.
- The reusable links `/join#dev-member` and `/join#dev-owner` exist in mode `dev` only.
