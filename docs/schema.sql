-- =============================================================================
-- CBAB Tournois v2 — schéma D1 (SQLite)
-- =============================================================================
-- Référence de lecture ; la version appliquée vit dans `src/db/migrations/0001_init.sql`
-- (même contenu). Conventions :
--   * id TEXT : identifiant opaque. Les identifiants Convex de la v1 sont réutilisés
--     tels quels pendant la migration, pour qu'aucune table de correspondance n'existe.
--   * dates en millisecondes epoch (INTEGER), comme la v1.
--   * booléens en INTEGER 0/1.
--   * JSON stocké en TEXT, validé par zod côté application (jamais par la base).
--   * toute suppression en cascade part d'un tournoi, d'un compte ou d'une rencontre.
-- =============================================================================

PRAGMA foreign_keys = ON;

-- -----------------------------------------------------------------------------
-- Club
-- -----------------------------------------------------------------------------

CREATE TABLE clubs (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  created_at  INTEGER NOT NULL
);

-- -----------------------------------------------------------------------------
-- Comptes
--
-- `auth_subject` est le `sub` du jeton Sign in with Freebuff. NULL = fiche joueur
-- sans compte (inscription au comptoir, joker), gérable par l'organisation.
-- -----------------------------------------------------------------------------

CREATE TABLE users (
  id               TEXT PRIMARY KEY,
  auth_subject     TEXT UNIQUE,
  email            TEXT,
  name             TEXT NOT NULL,
  alias            TEXT,
  phone            TEXT,
  club_id          TEXT REFERENCES clubs(id) ON DELETE SET NULL,

  role             TEXT NOT NULL DEFAULT 'player'
                     CHECK (role IN ('admin', 'organizer', 'referee', 'player')),
  gender           TEXT CHECK (gender IN ('female', 'male')),

  -- profil sportif : le classement fédéral prime sur le niveau estimé
  licence          TEXT CHECK (licence IN ('licensed', 'non_licensed', 'leisure')),
  level            TEXT,
  cpph             REAL,
  weight_estimate  REAL CHECK (weight_estimate IS NULL OR (weight_estimate >= 1 AND weight_estimate <= 10)),
  sports_updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  sports_updated_at INTEGER,

  demo             INTEGER NOT NULL DEFAULT 0,
  anonymized_at    INTEGER,
  anonymized_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
  deleted_at       INTEGER,

  created_at       INTEGER NOT NULL,
  last_seen_at     INTEGER
);

CREATE INDEX users_by_club  ON users (club_id);
CREATE INDEX users_by_role  ON users (role);
CREATE INDEX users_by_email ON users (lower(email));

-- -----------------------------------------------------------------------------
-- Réglages du club : une ligne par clé, valeur JSON.
-- `level_grid` porte la grille des classements (même rôle qu'en v1).
-- -----------------------------------------------------------------------------

CREATE TABLE app_settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at INTEGER NOT NULL
);

-- -----------------------------------------------------------------------------
-- Gymnases
-- -----------------------------------------------------------------------------

CREATE TABLE venues (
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

CREATE INDEX venues_by_name ON venues (name);

-- -----------------------------------------------------------------------------
-- Tournois
--
-- `format` est dupliqué depuis `settings` (JSON) pour être indexable et pour les
-- contraintes ; les deux valeurs sont écrites ensemble par la même validation zod.
-- -----------------------------------------------------------------------------

CREATE TABLE tournaments (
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
  settings            TEXT NOT NULL,  -- JSON validé par src/domain/schemas.ts
  demo                INTEGER NOT NULL DEFAULT 0,
  created_by          TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL
);

CREATE INDEX tournaments_by_status ON tournaments (status);
CREATE INDEX tournaments_by_start  ON tournaments (start_date);
CREATE INDEX tournaments_by_venue  ON tournaments (venue_id);
CREATE INDEX tournaments_by_club   ON tournaments (club_id);

-- -----------------------------------------------------------------------------
-- Inscriptions
-- Un joueur ne peut avoir qu'une inscription vivante par tournoi (l'annulation
-- libère la place, ce que la v1 vérifiait à la main).
-- -----------------------------------------------------------------------------

CREATE TABLE registrations (
  id              TEXT PRIMARY KEY,
  tournament_id   TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  user_id         TEXT REFERENCES users(id) ON DELETE SET NULL,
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

CREATE UNIQUE INDEX registrations_live_player
  ON registrations (tournament_id, user_id)
  WHERE user_id IS NOT NULL AND status <> 'cancelled';

CREATE INDEX registrations_by_tournament ON registrations (tournament_id, status);
CREATE INDEX registrations_by_user       ON registrations (user_id);

-- -----------------------------------------------------------------------------
-- Entrées engagées : un joueur (simple), une paire (double), une équipe.
-- `league_*` : équipe éphémère du championnat, formée puis dissoute.
-- -----------------------------------------------------------------------------

CREATE TABLE entries (
  id                TEXT PRIMARY KEY,
  tournament_id     TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  name              TEXT NOT NULL,
  pool_index        INTEGER,
  seed_rank         INTEGER,
  is_joker          INTEGER NOT NULL DEFAULT 0,
  round_index       INTEGER,           -- ronde continue : ronde de composition
  league_discipline TEXT CHECK (league_discipline IN ('singles', 'doubles')),
  league_status     TEXT CHECK (league_status IN ('waiting', 'challenged', 'playing', 'closed')),
  created_by        TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at        INTEGER,
  updated_at        INTEGER
);

CREATE INDEX entries_by_tournament ON entries (tournament_id);
CREATE INDEX entries_by_league     ON entries (tournament_id, league_discipline, league_status);

CREATE TABLE entry_members (
  entry_id        TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  registration_id TEXT NOT NULL REFERENCES registrations(id) ON DELETE CASCADE,
  position        INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (entry_id, registration_id)
);

CREATE INDEX entry_members_by_registration ON entry_members (registration_id);

-- -----------------------------------------------------------------------------
-- Matchs
-- -----------------------------------------------------------------------------

CREATE TABLE matches (
  id                TEXT PRIMARY KEY,
  tournament_id     TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  seq               INTEGER NOT NULL,   -- ordre d'affichage et d'enchaînement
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

  -- tableau : où va le vainqueur
  next_match_id     TEXT REFERENCES matches(id) ON DELETE SET NULL,
  next_slot         TEXT CHECK (next_slot IN ('A', 'B')),

  referee_id        TEXT REFERENCES users(id) ON DELETE SET NULL,
  scheduled_at      INTEGER,
  court             INTEGER,
  started_at        INTEGER,

  discipline        TEXT,               -- interclub : SH, SD, DH, DD, MX
  encounter_index   INTEGER,
  result_entered_by TEXT REFERENCES users(id) ON DELETE SET NULL,

  -- score proposé par un joueur, en attente de confirmation du camp d'en face
  pending_score_a   INTEGER,
  pending_score_b   INTEGER,
  pending_side      TEXT CHECK (pending_side IN ('A', 'B')),
  pending_by        TEXT REFERENCES users(id) ON DELETE SET NULL,
  pending_at        INTEGER,

  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL
);

CREATE UNIQUE INDEX matches_order          ON matches (tournament_id, seq);
CREATE INDEX        matches_by_round       ON matches (tournament_id, round, seq);
CREATE INDEX        matches_by_status      ON matches (tournament_id, status);
CREATE INDEX        matches_by_next        ON matches (next_match_id);

-- -----------------------------------------------------------------------------
-- Annonces d'un tournoi (in-app + e-mail aux inscrits confirmés)
-- -----------------------------------------------------------------------------

CREATE TABLE announcements (
  id              TEXT PRIMARY KEY,
  tournament_id   TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  tournament_name TEXT NOT NULL,        -- copie pour la lecture après renommage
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

CREATE INDEX announcements_by_tournament ON announcements (tournament_id, created_at);

CREATE TABLE announcement_reads (
  announcement_id TEXT NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at         INTEGER NOT NULL,
  PRIMARY KEY (announcement_id, user_id)
);

-- -----------------------------------------------------------------------------
-- Journal des notifications d'un joueur : historique complet, lu compris.
-- -----------------------------------------------------------------------------

CREATE TABLE notifications (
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
  push_status     TEXT NOT NULL DEFAULT 'pending'
                    CHECK (push_status IN ('pending', 'sent', 'skipped', 'failed')),
  push_detail     TEXT
);

CREATE INDEX notifications_by_user ON notifications (user_id, created_at DESC);
CREATE INDEX notifications_by_announcement ON notifications (announcement_id);

-- -----------------------------------------------------------------------------
-- Appareils joignables : Web Push (PWA) ou jeton Expo (mobile natif).
-- `token` = endpoint Web Push, ou jeton Expo. `keys` = JSON {p256dh, auth}.
-- Jamais renvoyé par l'API à un autre compte.
-- -----------------------------------------------------------------------------

CREATE TABLE push_devices (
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

CREATE UNIQUE INDEX push_devices_token ON push_devices (kind, token);
CREATE INDEX        push_devices_user  ON push_devices (user_id, enabled);

-- -----------------------------------------------------------------------------
-- Sessions de l'application mobile : jeton porteur opaque, haché en SHA-256.
-- Obtenues par appairage (QR code affiché par le web connecté), révocables.
-- -----------------------------------------------------------------------------

CREATE TABLE app_sessions (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   TEXT NOT NULL UNIQUE,
  device_label TEXT,
  platform     TEXT CHECK (platform IN ('ios', 'android')),
  created_at   INTEGER NOT NULL,
  last_used_at INTEGER,
  revoked_at   INTEGER
);

CREATE INDEX app_sessions_by_user ON app_sessions (user_id, revoked_at);

-- -----------------------------------------------------------------------------
-- Journal d'audit : ajout seul. Aucune route de mise à jour ni de suppression.
-- N'y écrivent jamais d'e-mail, de téléphone ni de mot de passe.
-- -----------------------------------------------------------------------------

CREATE TABLE audit_logs (
  id           TEXT PRIMARY KEY,
  actor_id     TEXT REFERENCES users(id) ON DELETE SET NULL,
  actor_name   TEXT NOT NULL,
  action       TEXT NOT NULL,
  target_type  TEXT,
  target_id    TEXT,
  target_label TEXT,
  summary      TEXT NOT NULL,
  details      TEXT,     -- JSON [{label, value}]
  created_at   INTEGER NOT NULL
);

CREATE INDEX audit_logs_by_created ON audit_logs (created_at DESC);
CREATE INDEX audit_logs_by_action  ON audit_logs (action);
CREATE INDEX audit_logs_by_actor   ON audit_logs (actor_id);
CREATE INDEX audit_logs_by_target  ON audit_logs (target_id);

-- -----------------------------------------------------------------------------
-- Championnat : défi d'une équipe éphémère à une autre.
-- -----------------------------------------------------------------------------

CREATE TABLE league_challenges (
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

CREATE INDEX league_challenges_by_tournament ON league_challenges (tournament_id, status);
CREATE INDEX league_challenges_by_challenger ON league_challenges (challenger_entry);
CREATE INDEX league_challenges_by_opponent   ON league_challenges (opponent_entry);

-- -----------------------------------------------------------------------------
-- File d'envoi e-mail : pas de cron garanti sur un déploiement Sites, la file est
-- vidée à chaque requête authentifiée (waitUntil) et par un bouton « relancer ».
-- -----------------------------------------------------------------------------

CREATE TABLE email_outbox (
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

CREATE INDEX email_outbox_pending ON email_outbox (status, created_at);
