-- Jetons FCM des appareils Android.
--
-- `push_devices` (migration 0001) reste en place pour les futurs abonnements Web
-- Push : sa contrainte `kind IN ('web', 'expo')` ne peut pas accueillir un jeton
-- FCM, et SQLite ne sait pas modifier un CHECK. Une table dédiée évite une
-- reconstruction risquée de la table existante.

CREATE TABLE IF NOT EXISTS push_tokens (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token      TEXT NOT NULL,
  platform   TEXT NOT NULL DEFAULT 'android',
  enabled    INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS push_tokens_token ON push_tokens (token);
CREATE INDEX IF NOT EXISTS push_tokens_user ON push_tokens (user_id, enabled);
