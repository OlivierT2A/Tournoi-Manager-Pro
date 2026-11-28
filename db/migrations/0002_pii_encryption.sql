-- =============================================================================
-- CBAB Tournois v2 — chiffrement applicatif des données personnelles
-- Migration 0002 : index aveugle de l'e-mail + unicité par index.
--
-- Les colonnes `users.email`, `users.phone`, `auth_identities.email`,
-- `venues.phone`, `venues.email` et `email_outbox.to_email` contiennent
-- désormais des enveloppes `enc.v1.<version>.<iv>.<chiffré>` (AES-256-GCM),
-- et `auth_identities.subject` un index aveugle pour les comptes mot de passe.
--
-- Après cette migration, exécuter `npm run db:encrypt` pour chiffrer les lignes
-- existantes. Voir docs/SECURITY.md.
-- =============================================================================

-- Index aveugle de l'e-mail : HMAC-SHA256(normalisé), unique.
ALTER TABLE users ADD COLUMN email_index TEXT;

-- L'unicité ne peut plus porter sur `lower(email)` : deux chiffrements de la
-- même adresse diffèrent (IV aléatoire). Elle passe sur l'index aveugle.
DROP INDEX IF EXISTS users_email_key;
CREATE UNIQUE INDEX IF NOT EXISTS users_email_index_key
  ON users (email_index)
  WHERE email_index IS NOT NULL;

-- Retrouver un gymnase par son e-mail n'est pas nécessaire ; aucune indexation.
