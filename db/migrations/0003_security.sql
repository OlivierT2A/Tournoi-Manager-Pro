-- =============================================================================
-- CBAB Tournois v2 — 0003 : journal de sécurité et limitation de débit
--
-- Une seule table, volontairement minimale : aucune adresse e-mail ni IP en
-- clair au-delà de ce qui est nécessaire au comptage. `subject` contient un
-- index aveugle (HMAC) pour les tentatives de connexion, jamais l'adresse.
-- Purge automatique au-delà de 7 jours par l'application.
-- =============================================================================

CREATE TABLE IF NOT EXISTS security_events (
  id         TEXT PRIMARY KEY,
  kind       TEXT NOT NULL,
  subject    TEXT NOT NULL,
  ip         TEXT,
  outcome    TEXT NOT NULL CHECK (outcome IN ('failure', 'success', 'blocked', 'throttled', 'request')),
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS security_events_subject
  ON security_events (kind, subject, created_at DESC);
CREATE INDEX IF NOT EXISTS security_events_ip
  ON security_events (kind, ip, created_at DESC);
CREATE INDEX IF NOT EXISTS security_events_age
  ON security_events (created_at);
