-- A sign-in challenge is not stored: it carries its expiry and a signature made with this key.
CREATE TABLE sign_in_key (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  key TEXT NOT NULL
);
-- Drawn by the database itself, so there is no secret to type anywhere.
INSERT INTO sign_in_key (id, key) VALUES (1, hex(randomblob(32)));

-- The sign-in challenges that a passkey has answered, so that none is answered twice.
CREATE TABLE used_challenges (
  challenge_hash TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
) WITHOUT ROWID;
