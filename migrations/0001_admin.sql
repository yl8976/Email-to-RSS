-- A singleton and conditional updates serialize passkey and recovery changes.
CREATE TABLE admin_account (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  epoch INTEGER NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL DEFAULT 0,
  credentials TEXT NOT NULL DEFAULT '[]',
  recovery_hash TEXT
);
INSERT INTO admin_account(id) VALUES(1);

CREATE TABLE admin_challenge (
  token_hash TEXT PRIMARY KEY,
  epoch INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  state TEXT NOT NULL
);
CREATE INDEX admin_challenge_expiry ON admin_challenge(expires);

CREATE TABLE admin_attempt (
  bucket TEXT PRIMARY KEY,
  expires INTEGER NOT NULL,
  attempts INTEGER NOT NULL
);
CREATE INDEX admin_attempt_expiry ON admin_attempt(expires);
