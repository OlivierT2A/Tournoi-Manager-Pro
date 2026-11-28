-- =============================================================================
-- CBAB Tournois v2 — 0004 : compteurs de limitation agrégés
--
-- Remplace le journal « une ligne par tentative » par des compteurs par fenêtre :
-- une ligne maximum par (portée, clé, fenêtre), incrémentée de façon atomique.
-- La table ne grandit donc pas avec le nombre de tentatives, et les tentatives
-- refusées n'écrivent rien (sauf un événement par fenêtre pour la visibilité).
-- =============================================================================

CREATE TABLE IF NOT EXISTS login_counters (
  scope   TEXT NOT NULL,
  key     TEXT NOT NULL,
  bucket  INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (scope, key, bucket)
);

CREATE INDEX IF NOT EXISTS login_counters_age ON login_counters (bucket);
