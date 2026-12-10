-- Séries : unité de temps d'un tournoi. Une série = une ronde de poule, une
-- ronde continue ou un tour de tableau. Le chrono est porté par la série, donc
-- identique pour tous les terrains.

CREATE TABLE IF NOT EXISTS series (
  id              TEXT PRIMARY KEY,
  tournament_id   TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  phase           TEXT NOT NULL CHECK (phase IN ('pool', 'timed', 'bracket')),
  round           INTEGER NOT NULL,
  starts_at       INTEGER,           -- départ du chrono
  ends_at         INTEGER,           -- fin du chrono, la même pour tous les terrains
  closed_at       INTEGER,           -- série close : tous les scores sont saisis
  mixed_confirmed INTEGER NOT NULL DEFAULT 0,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS series_round ON series (tournament_id, phase, round);
CREATE INDEX IF NOT EXISTS series_by_tournament ON series (tournament_id, round);

ALTER TABLE matches ADD COLUMN series_id TEXT REFERENCES series(id) ON DELETE SET NULL;
ALTER TABLE matches ADD COLUMN forfeit_side TEXT CHECK (forfeit_side IN ('A', 'B'));

-- Joueurs effectivement forfaits : le joueur absent et, en double, son équipier.
CREATE TABLE IF NOT EXISTS match_forfeits (
  match_id        TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  registration_id TEXT NOT NULL REFERENCES registrations(id) ON DELETE CASCADE,
  entry_id        TEXT REFERENCES entries(id) ON DELETE SET NULL,
  created_at      INTEGER NOT NULL,
  PRIMARY KEY (match_id, registration_id)
);

CREATE INDEX IF NOT EXISTS match_forfeits_by_match ON match_forfeits (match_id);

-- Pointage des présents : information seulement, la génération ne l'attend pas.
CREATE TABLE IF NOT EXISTS tournament_attendance (
  tournament_id   TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  registration_id TEXT NOT NULL REFERENCES registrations(id) ON DELETE CASCADE,
  method          TEXT NOT NULL DEFAULT 'manual',
  checked_at      INTEGER NOT NULL,
  PRIMARY KEY (tournament_id, registration_id)
);
