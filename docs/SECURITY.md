# Data and access

To update before adding any data or access.

| Data | Why | Where | Who can see it | Kept for how long |
|---|---|---|---|---|
| Display name, role, date of creation | Know who is who | D1 `members` | Signed-in members (name, diary, ratings and reviews) and the owner of the Cloudflare account | Until the account is deleted (#7) |
| Passkey: public key, identifier, counter, transports, date | Sign in without a password | D1 `passkeys` | The application only | Until the account is deleted |
| Session: hash of the token, expiry | Stay signed in | D1 `sessions`, cookie `__Host-session` in the browser | The application only | 90 days after the last use (then deleted at the next sign-in), or until sign-out |
| Challenge: hash, expiry | Make each passkey answer work once | D1 `challenges` | The application only | Usable 5 minutes, deleted when answered or at the next sign-in attempt after that |
| Invitation: hash of the token, who made it, who used it, expiry | A link serves one person, once | D1 `invitations` | The application only | Until the account of its maker or user is deleted |
| Film from TMDB: title, date, poster address, genres | Show a diary without asking TMDB each time | D1 `films` | Members | Not personal. Fetched again after 5 months (on display, at a search, and by a daily task). What could not be fetched again is cleared after 170 days, so that nothing from TMDB is kept 6 months, restores included; the film's number stays for the diaries |
| Diary entry: member, film, viewing date, rating, origin, date of creation | The diary | D1 `diary_entries` | Signed-in members; only its author changes or deletes it | Until its author deletes it, or their account is deleted |
| Review: text, date of last change | The diary | D1 `reviews` | As its entry | Until emptied, or its entry is deleted |
| Hash of a used `OWNER_CODE` | The code never works twice | D1 `invitations` | The application only | Forever; linked to no person |


Film search stores nothing. The text of a search goes by POST to our server, which sends it to TMDB without saying who asks. Posters are loaded by the browser from `image.tmdb.org`, so TMDB sees the IP address of the member. The token `TMDB_API_READ_TOKEN` is a secret of the Cloudflare dashboard: it stays on the server, and never appears in a log or an error.

- Every input is checked in `worker/`, even if the interface already checks it.
- Personal data never appears in a log or an error message.
- No email, real name, birth date, IP address or analytics is stored. Workers logs are on without invocation logs, which would keep IP addresses.
- Cloudflare's restore of D1 keeps deleted data for 7 days.
- Sign-in uses passkeys only. Accounts are created by invitation: a single-use link `/join#<token>` valid 7 days, made by the owner. The token sits after `#`, so it is never sent in an address.
- The first account is the owner's: `OWNER_CODE`, a secret of the Cloudflare dashboard of 20 characters or more, typed once on `/setup`. Without it, `/setup` refuses every code.
- Films, searches and every screen of a member need a session.
- Writes are refused unless the `Origin` header is the address of the application.
- The reusable links `/join#dev-member` and `/join#dev-owner` exist in mode `dev` only.
