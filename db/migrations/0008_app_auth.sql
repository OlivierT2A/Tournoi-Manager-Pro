-- 0008 : connexion depuis l'application Android.
-- Le navigateur système termine le flux OAuth puis rend un code à usage unique
-- à l'application ; un jeton d'appareil, protégé par la biométrie, permet
-- ensuite de rouvrir une session sans mot de passe.
CREATE TABLE IF NOT EXISTS app_login_codes (
  code_hash  TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at    INTEGER
);

CREATE TABLE IF NOT EXISTS app_device_tokens (
  token_hash   TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label        TEXT,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,
  last_used_at INTEGER
);

CREATE INDEX IF NOT EXISTS app_device_tokens_by_user ON app_device_tokens (user_id);
