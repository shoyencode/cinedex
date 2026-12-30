-- A test account, for the agent that tries the staging site: it sees only itself, and stops at this time.
-- Empty for everybody else. An invitation passes its time on to the account it creates.
ALTER TABLE members ADD COLUMN test_until INTEGER;
ALTER TABLE invitations ADD COLUMN test_until INTEGER;
