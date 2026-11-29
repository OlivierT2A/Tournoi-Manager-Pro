-- =============================================================================
-- 0005 — mode « Défi » (championnat au fil de l'eau)
--
-- Les entrées gardent `league_discipline` ('singles' | 'doubles') pour rester
-- compatibles avec la contrainte d'origine, et gagnent le tableau précis :
-- singles_open, singles_men, singles_women, doubles_open, doubles_men,
-- doubles_women. Les défis vivent dans leur propre table.
-- =============================================================================

ALTER TABLE entries ADD COLUMN league_ladder TEXT;

CREATE TABLE IF NOT EXISTS league_challenges (
  id                TEXT PRIMARY KEY,
  tournament_id     TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  ladder            TEXT NOT NULL,
  challenger_entry  TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  opponent_entry    TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  message           TEXT,
  status            TEXT NOT NULL DEFAULT 'pending'
                      CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled')),
  match_id          TEXT REFERENCES matches(id) ON DELETE SET NULL,
  created_by        TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at        INTEGER NOT NULL,
  responded_by      TEXT REFERENCES users(id) ON DELETE SET NULL,
  responded_at      INTEGER
);

CREATE INDEX IF NOT EXISTS league_challenges_by_status
  ON league_challenges (tournament_id, status);
CREATE INDEX IF NOT EXISTS league_challenges_by_opponent
  ON league_challenges (opponent_entry);
