ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
CREATE TABLE external_identities (
  provider VARCHAR(32) NOT NULL,
  subject VARCHAR(255) NOT NULL,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT external_identities_pkey PRIMARY KEY (provider, subject),
  CONSTRAINT external_identities_user_id_provider_key UNIQUE (user_id, provider)
);
CREATE TABLE google_login_challenges (
  digest CHAR(64) PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject VARCHAR(255) NOT NULL,
  needs_password BOOLEAN NOT NULL,
  credential_version INTEGER NOT NULL,
  expires_at TIMESTAMP(3) NOT NULL
);
CREATE INDEX google_login_challenges_expires_at_idx ON google_login_challenges(expires_at);
