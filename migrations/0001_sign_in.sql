-- Sign-in by invitation. Times are in milliseconds since 1970. Only hashes of tokens and codes are stored.
-- `members` is a parent table: never rebuild it (see docs/LEARNINGS.md).
CREATE TABLE members (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'member')),
  created_at INTEGER NOT NULL
);

CREATE TABLE passkeys (
  credential_id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL,
  transports TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX passkeys_member ON passkeys (member_id);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_member ON sessions (member_id);
CREATE INDEX sessions_expiry ON sessions (expires_at);

-- member_id stays empty until a signed-in member adds a passkey.
CREATE TABLE challenges (
  challenge_hash TEXT PRIMARY KEY,
  member_id TEXT REFERENCES members (id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX challenges_member ON challenges (member_id);
CREATE INDEX challenges_expiry ON challenges (expires_at);

-- member_id is who joined with the link. A row of kind 'owner' is a used OWNER_CODE and is linked to no member.
CREATE TABLE invitations (
  token_hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('join', 'recover', 'owner')),
  member_id TEXT REFERENCES members (id) ON DELETE CASCADE,
  created_by TEXT REFERENCES members (id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE INDEX invitations_member ON invitations (member_id);
CREATE INDEX invitations_creator ON invitations (created_by);
