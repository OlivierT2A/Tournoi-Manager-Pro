-- 0007 : inscription tableau par tableau en mode Défi.
-- L'inscription au tournoi valide la présence ; chaque tableau ouvert se choisit
-- ensuite séparément, un joueur pouvant n'en jouer qu'un seul.
CREATE TABLE IF NOT EXISTS defi_ladder_registrations (
  tournament_id   TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  ladder          TEXT NOT NULL,
  registration_id TEXT NOT NULL REFERENCES registrations(id) ON DELETE CASCADE,
  created_at      INTEGER NOT NULL,
  PRIMARY KEY (tournament_id, ladder, registration_id)
);

CREATE INDEX IF NOT EXISTS defi_ladder_registrations_by_registration
  ON defi_ladder_registrations (registration_id);
