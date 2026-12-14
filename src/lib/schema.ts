import { getDb } from "./db";

/**
 * Schéma des séries, créé à la demande.
 *
 * La migration `0009_series.sql` s'applique en local avec Wrangler. En
 * production, la base D1 peut être plus ancienne que le code : cette fonction
 * ajoute ce qui manque, sans jamais toucher aux données existantes. Elle est
 * idempotente et mémoïsée pour l'instance du Worker.
 */

const STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS series (
     id              TEXT PRIMARY KEY,
     tournament_id   TEXT NOT NULL,
     phase           TEXT NOT NULL,
     round           INTEGER NOT NULL,
     starts_at       INTEGER,
     ends_at         INTEGER,
     closed_at       INTEGER,
     mixed_confirmed INTEGER NOT NULL DEFAULT 0,
     created_at      INTEGER NOT NULL,
     updated_at      INTEGER NOT NULL
   )`,
  "CREATE UNIQUE INDEX IF NOT EXISTS series_round ON series (tournament_id, phase, round)",
  "CREATE INDEX IF NOT EXISTS series_by_tournament ON series (tournament_id, round)",
  `CREATE TABLE IF NOT EXISTS match_forfeits (
     match_id        TEXT NOT NULL,
     registration_id TEXT NOT NULL,
     entry_id        TEXT,
     created_at      INTEGER NOT NULL,
     PRIMARY KEY (match_id, registration_id)
   )`,
  "CREATE INDEX IF NOT EXISTS match_forfeits_by_match ON match_forfeits (match_id)",
  `CREATE TABLE IF NOT EXISTS tournament_attendance (
     tournament_id   TEXT NOT NULL,
     registration_id TEXT NOT NULL,
     method          TEXT NOT NULL DEFAULT 'manual',
     checked_at      INTEGER NOT NULL,
     PRIMARY KEY (tournament_id, registration_id)
   )`,
];

const COLUMNS: Array<{ table: string; column: string; definition: string }> = [
  { table: "matches", column: "series_id", definition: "TEXT" },
  { table: "matches", column: "forfeit_side", definition: "TEXT" },
  // Série mixte validée une fois : l'accord vaut pour tout le tournoi.
  { table: "tournaments", column: "mixed_ok", definition: "INTEGER NOT NULL DEFAULT 0" },
];

let ready: Promise<void> | null = null;

async function run(): Promise<void> {
  const db = getDb();
  for (const statement of STATEMENTS) {
    await db.prepare(statement).run();
  }
  for (const { table, column, definition } of COLUMNS) {
    // `PRAGMA` peut être refusé selon la base : on tente alors l'ajout, et son
    // échec (« duplicate column ») est ignoré si la colonne est déjà là.
    let exists = false;
    try {
      const found = await db.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>();
      exists = (found.results ?? []).some((line) => line.name === column);
    } catch {
      exists = false;
    }
    if (exists) continue;
    try {
      await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`).run();
    } catch {
      // Deux requêtes simultanées peuvent tenter l'ajout : la colonne existe
      // alors déjà, ce n'est pas une erreur.
    }
  }
}

/** À appeler avant toute requête qui touche aux séries, aux forfaits ou au pointage. */
export function ensureSeriesSchema(): Promise<void> {
  ready ??= run().catch((error) => {
    // On ne bloque pas la page : l'appelant retombe sur les matchs seuls.
    ready = null;
    console.error("schéma des séries indisponible", error);
  });
  return ready;
}
