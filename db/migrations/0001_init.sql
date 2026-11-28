-- =============================================================================
-- CBAB Tournois v2 — schéma initial (D1 / SQLite)
-- 19 tables : référentiel, comptes, tournois, matchs, notifications, audit.
-- Dates en millisecondes epoch, booléens en 0/1, JSON en TEXT validé par zod.
-- =============================================================================

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS clubs (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id                    TEXT PRIMARY KEY,
  email                 TEXT NOT NULL,
  name                  TEXT NOT NULL,
  alias                 TEXT,
  phone                 TEXT,
  club_id               TEXT REFERENCES clubs(id) ON DELETE SET NULL,
  role                  TEXT NOT NULL DEFAULT 'player'
                          CHECK (role IN ('admin', 'organizer', 'referee', 'player')),
  gender                TEXT CHECK (gender IN ('female', 'male')),
  licence               TEXT CHECK (licence IN ('licensed', 'non_licensed', 'leisure')),
  level                 TEXT,
  cpph                  REAL,
  weight_estimate       REAL CHECK (weight_estimate IS NULL OR (weight_estimate >= 1 AND weight_estimate <= 10)),
  must_change_password  INTEGER NOT NULL DEFAULT 0,
  sports_updated_by     TEXT REFERENCES users(id) ON DELETE SET NULL,
  sports_updated_at     INTEGER,
  demo                  INTEGER NOT NULL DEFAULT 0,
  anonymized_at         INTEGER,
  anonymized_by         TEXT REFERENCES users(id) ON DELETE SET NULL,
  deleted_at            INTEGER,
  created_at            INTEGER NOT NULL,
  last_seen_at          INTEGER
);

CREATE UNIQUE INDEX IF NOT EXISTS users_email_key ON users (lower(email));
CREATE INDEX IF NOT EXISTS users_by_club ON users (club_id);
CREATE INDEX IF NOT EXISTS users_by_role ON users (role);

-- Moyens de connexion d'un compte : Google, Apple, mot de passe, Freebuff.
-- `subject` est le `sub` du fournisseur, ou l'e-mail normalisé pour un mot de passe.
CREATE TABLE IF NOT EXISTS auth_identities (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider     TEXT NOT NULL CHECK (provider IN ('google', 'apple', 'password', 'freebuff')),
  subject      TEXT NOT NULL,
  email        TEXT,
  secret_hash  TEXT,
  created_at   INTEGER NOT NULL,
  last_used_at INTEGER
);

CREATE UNIQUE INDEX IF NOT EXISTS auth_identities_provider_subject
  ON auth_identities (provider, subject);
CREATE INDEX IF NOT EXISTS auth_identities_by_user ON auth_identities (user_id);

CREATE TABLE IF NOT EXISTS sessions (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   TEXT NOT NULL UNIQUE,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,
  last_used_at INTEGER,
  user_agent   TEXT
);

CREATE INDEX IF NOT EXISTS sessions_by_user ON sessions (user_id, expires_at);

CREATE TABLE IF NOT EXISTS app_settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS venues (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  address     TEXT,
  city        TEXT,
  postal_code TEXT,
  phone       TEXT,
  email       TEXT,
  notes       TEXT,
  is_active   INTEGER NOT NULL DEFAULT 1,
  demo        INTEGER NOT NULL DEFAULT 0,
  created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS venues_by_name ON venues (name);

CREATE TABLE IF NOT EXISTS tournaments (
  id                  TEXT PRIMARY KEY,
  club_id             TEXT REFERENCES clubs(id) ON DELETE SET NULL,
  name                TEXT NOT NULL,
  description         TEXT,
  venue_id            TEXT REFERENCES venues(id) ON DELETE SET NULL,
  format              TEXT NOT NULL
                        CHECK (format IN ('classic', 'timed', 'interclub', 'championship')),
  status              TEXT NOT NULL
                        CHECK (status IN ('draft', 'open', 'running', 'finished')),
  start_date          INTEGER,
  end_date            INTEGER,
  max_participants    INTEGER,
  structure_generated INTEGER NOT NULL DEFAULT 0,
  settings            TEXT NOT NULL,
  demo                INTEGER NOT NULL DEFAULT 0,
  created_by          TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS tournaments_by_status ON tournaments (status);
CREATE INDEX IF NOT EXISTS tournaments_by_start  ON tournaments (start_date);
CREATE INDEX IF NOT EXISTS tournaments_by_venue  ON tournaments (venue_id);
CREATE INDEX IF NOT EXISTS tournaments_by_club   ON tournaments (club_id);

CREATE TABLE IF NOT EXISTS registrations (
  id              TEXT PRIMARY KEY,
  tournament_id   TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  player_name     TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'confirmed', 'waitlist', 'cancelled')),
  is_seed         INTEGER NOT NULL DEFAULT 0,
  seed_rank       INTEGER,
  partner_id      TEXT REFERENCES users(id) ON DELETE SET NULL,
  federal_ranking TEXT,
  is_joker        INTEGER NOT NULL DEFAULT 0,
  registered_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by     TEXT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at     INTEGER,
  created_at      INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS registrations_live_player
  ON registrations (tournament_id, user_id)
  WHERE status <> 'cancelled';
CREATE INDEX IF NOT EXISTS registrations_by_tournament ON registrations (tournament_id, status);
CREATE INDEX IF NOT EXISTS registrations_by_user       ON registrations (user_id);

CREATE TABLE IF NOT EXISTS entries (
  id                TEXT PRIMARY KEY,
  tournament_id     TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  name              TEXT NOT NULL,
  pool_index        INTEGER,
  seed_rank         INTEGER,
  is_joker          INTEGER NOT NULL DEFAULT 0,
  round_index       INTEGER,
  league_discipline TEXT CHECK (league_discipline IN ('singles', 'doubles')),
  league_status     TEXT CHECK (league_status IN ('waiting', 'challenged', 'playing', 'closed')),
  created_by        TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at        INTEGER,
  updated_at        INTEGER
);

CREATE INDEX IF NOT EXISTS entries_by_tournament ON entries (tournament_id);
CREATE INDEX IF NOT EXISTS entries_by_league     ON entries (tournament_id, league_discipline, league_status);

CREATE TABLE IF NOT EXISTS entry_members (
  entry_id        TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  registration_id TEXT NOT NULL REFERENCES registrations(id) ON DELETE CASCADE,
  position        INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (entry_id, registration_id)
);

CREATE INDEX IF NOT EXISTS entry_members_by_registration ON entry_members (registration_id);

CREATE TABLE IF NOT EXISTS matches (
  id                TEXT PRIMARY KEY,
  tournament_id     TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  seq               INTEGER NOT NULL,
  phase             TEXT NOT NULL
                      CHECK (phase IN ('pool', 'bracket', 'timed', 'interclub', 'league')),
  pool_index        INTEGER,
  round             INTEGER NOT NULL,
  label             TEXT NOT NULL,
  entry_a           TEXT REFERENCES entries(id) ON DELETE SET NULL,
  entry_b           TEXT REFERENCES entries(id) ON DELETE SET NULL,
  score_a           INTEGER,
  score_b           INTEGER,
  status            TEXT NOT NULL DEFAULT 'scheduled'
                      CHECK (status IN ('scheduled', 'running', 'finished')),
  winner_entry_id   TEXT REFERENCES entries(id) ON DELETE SET NULL,
  next_match_id     TEXT REFERENCES matches(id) ON DELETE SET NULL,
  next_slot         TEXT CHECK (next_slot IN ('A', 'B')),
  referee_id        TEXT REFERENCES users(id) ON DELETE SET NULL,
  scheduled_at      INTEGER,
  court             INTEGER,
  started_at        INTEGER,
  discipline        TEXT,
  encounter_index   INTEGER,
  result_entered_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  pending_score_a   INTEGER,
  pending_score_b   INTEGER,
  pending_side      TEXT CHECK (pending_side IN ('A', 'B')),
  pending_by        TEXT REFERENCES users(id) ON DELETE SET NULL,
  pending_at        INTEGER,
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS matches_order    ON matches (tournament_id, seq);
CREATE INDEX IF NOT EXISTS matches_by_round        ON matches (tournament_id, round, seq);
CREATE INDEX IF NOT EXISTS matches_by_status       ON matches (tournament_id, status);
CREATE INDEX IF NOT EXISTS matches_by_next         ON matches (next_match_id);

CREATE TABLE IF NOT EXISTS announcements (
  id              TEXT PRIMARY KEY,
  tournament_id   TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  tournament_name TEXT NOT NULL,
  title           TEXT NOT NULL,
  body            TEXT NOT NULL,
  created_by      TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_by_name TEXT NOT NULL,
  created_at      INTEGER NOT NULL,
  recipient_count INTEGER NOT NULL DEFAULT 0,
  email_status    TEXT NOT NULL DEFAULT 'pending'
                    CHECK (email_status IN ('pending', 'sent', 'skipped', 'failed')),
  email_detail    TEXT,
  email_sent_at   INTEGER
);

CREATE INDEX IF NOT EXISTS announcements_by_tournament ON announcements (tournament_id, created_at);

CREATE TABLE IF NOT EXISTS announcement_reads (
  announcement_id TEXT NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at         INTEGER NOT NULL,
  PRIMARY KEY (announcement_id, user_id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind            TEXT NOT NULL
                    CHECK (kind IN ('announcement', 'registration', 'match', 'system')),
  title           TEXT NOT NULL,
  body            TEXT NOT NULL,
  tournament_id   TEXT REFERENCES tournaments(id) ON DELETE CASCADE,
  tournament_name TEXT,
  announcement_id TEXT REFERENCES announcements(id) ON DELETE SET NULL,
  author_name     TEXT,
  created_at      INTEGER NOT NULL,
  read_at         INTEGER,
  push_status     TEXT NOT NULL DEFAULT 'skipped'
                    CHECK (push_status IN ('pending', 'sent', 'skipped', 'failed')),
  push_detail     TEXT
);

CREATE INDEX IF NOT EXISTS notifications_by_user ON notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_by_announcement ON notifications (announcement_id);

CREATE TABLE IF NOT EXISTS push_devices (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('web', 'expo')),
  token      TEXT NOT NULL,
  keys       TEXT,
  platform   TEXT CHECK (platform IN ('ios', 'android', 'web')),
  enabled    INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS push_devices_token ON push_devices (kind, token);
CREATE INDEX IF NOT EXISTS push_devices_user ON push_devices (user_id, enabled);

CREATE TABLE IF NOT EXISTS app_sessions (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   TEXT NOT NULL UNIQUE,
  device_label TEXT,
  platform     TEXT CHECK (platform IN ('ios', 'android')),
  created_at   INTEGER NOT NULL,
  last_used_at INTEGER,
  revoked_at   INTEGER
);

CREATE INDEX IF NOT EXISTS app_sessions_by_user ON app_sessions (user_id, revoked_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  id           TEXT PRIMARY KEY,
  actor_id     TEXT REFERENCES users(id) ON DELETE SET NULL,
  actor_name   TEXT NOT NULL,
  action       TEXT NOT NULL,
  target_type  TEXT,
  target_id    TEXT,
  target_label TEXT,
  summary      TEXT NOT NULL,
  details      TEXT,
  created_at   INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS audit_logs_by_created ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_by_action  ON audit_logs (action);
CREATE INDEX IF NOT EXISTS audit_logs_by_actor   ON audit_logs (actor_id);
CREATE INDEX IF NOT EXISTS audit_logs_by_target  ON audit_logs (target_id);

CREATE TABLE IF NOT EXISTS league_challenges (
  id               TEXT PRIMARY KEY,
  tournament_id    TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  discipline       TEXT NOT NULL CHECK (discipline IN ('singles', 'doubles')),
  challenger_entry TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  opponent_entry   TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  message          TEXT,
  status           TEXT NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled')),
  match_id         TEXT REFERENCES matches(id) ON DELETE SET NULL,
  created_by       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at       INTEGER NOT NULL,
  responded_by     TEXT REFERENCES users(id) ON DELETE SET NULL,
  responded_at     INTEGER
);

CREATE INDEX IF NOT EXISTS league_challenges_by_tournament ON league_challenges (tournament_id, status);
CREATE INDEX IF NOT EXISTS league_challenges_by_challenger ON league_challenges (challenger_entry);
CREATE INDEX IF NOT EXISTS league_challenges_by_opponent   ON league_challenges (opponent_entry);

CREATE TABLE IF NOT EXISTS email_outbox (
  id              TEXT PRIMARY KEY,
  to_email        TEXT NOT NULL,
  subject         TEXT NOT NULL,
  body            TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
  attempts        INTEGER NOT NULL DEFAULT 0,
  last_error      TEXT,
  announcement_id TEXT REFERENCES announcements(id) ON DELETE CASCADE,
  created_at      INTEGER NOT NULL,
  sent_at         INTEGER
);

CREATE INDEX IF NOT EXISTS email_outbox_pending ON email_outbox (status, created_at);
