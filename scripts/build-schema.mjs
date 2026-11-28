#!/usr/bin/env node
/**
 * Emballe les migrations SQL dans un module TypeScript, pour que le Worker
 * puisse créer le schéma D1 sans identifiants Cloudflare (voir
 * `src/app/api/bootstrap/route.ts`).
 *
 *   npm run db:schema
 *
 * À relancer après toute nouvelle migration. Le fichier généré est versionné.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { projectRoot } from "./pii.mjs";

/** Chaque migration est accompagnée de la requête qui dit si elle est passée. */
const migrations = [
  [
    "0001_init.sql",
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'clubs'",
  ],
  [
    "0002_pii_encryption.sql",
    "SELECT name FROM pragma_table_info('users') WHERE name = 'email_index'",
  ],
  [
    "0003_security.sql",
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'security_events'",
  ],
  [
    "0004_login_counters.sql",
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'login_counters'",
  ],
];

const entries = migrations.map(([file, check]) => {
  const sql = readFileSync(resolve(projectRoot, "db/migrations", file), "utf8")
    // `D1.exec` analyse le texte instruction par instruction : un bloc de
    // commentaires isolé ou un PRAGMA (déjà appliqué par D1) le fait échouer.
    // Les commentaires ne servent qu'à la lecture des fichiers de migration.
    .split("\n")
    .filter((line) => !/^\s*--/.test(line))
    .filter((line) => !/^\s*PRAGMA\b/i.test(line))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { name: file, check, sql };
});

const body = `// Généré par scripts/build-schema.mjs — ne pas modifier à la main.
// Régénérer avec : npm run db:schema

export type BootstrapMigration = {
  /** Nom du fichier de migration, pour les journaux. */
  name: string;
  /** Requête qui renvoie une ligne si la migration est déjà appliquée. */
  check: string;
  /** DDL à exécuter si la vérification ne renvoie rien. */
  sql: string;
};

export const MIGRATIONS: BootstrapMigration[] = ${JSON.stringify(entries, null, 2)};
`;

writeFileSync(resolve(projectRoot, "src/lib/bootstrap-sql.ts"), body, "utf8");
console.log(`bootstrap-sql.ts écrit (${entries.length} migrations).`);
