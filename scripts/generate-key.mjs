#!/usr/bin/env node
/**
 * Génère une clé de chiffrement des données personnelles (256 bits, base64url).
 *
 *   npm run key:generate            # écrit la clé dans .dev.vars (développement)
 *   npm run key:generate -- --print  # affiche seulement la clé
 *
 * La même clé doit être déclarée dans les secrets Sites pour la production
 * (`DATA_ENCRYPTION_KEY`). Sans elle, les données chiffrées sont illisibles.
 * Conservez-la hors du dépôt : la perdre, c'est perdre les données.
 */

import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { projectRoot } from "./pii.mjs";

const printOnly = process.argv.includes("--print");
const key = `v1:${randomBytes(32).toString("base64url")}`;
const file = resolve(projectRoot, ".dev.vars");

if (printOnly) {
  console.log(key);
  process.exit(0);
}

const existing = existsSync(file) ? readFileSync(file, "utf8") : "";
if (/^DATA_ENCRYPTION_KEY=/m.test(existing)) {
  console.log(
    "DATA_ENCRYPTION_KEY existe déjà dans .dev.vars : clé conservée. Utilisez -- --print pour en générer une nouvelle.",
  );
  process.exit(0);
}

const separator = existing && !existing.endsWith("\n") ? "\n" : "";
writeFileSync(
  file,
  `${existing}${separator}# Chiffrement applicatif des données personnelles (docs/SECURITY.md).\nDATA_ENCRYPTION_KEY=${key}\n`,
  "utf8",
);
appendFileSync(resolve(projectRoot, ".dev.vars"), "", "utf8");
console.log("Clé générée et ajoutée à .dev.vars (fichier non versionné).");
console.log("Production : déclarez la même valeur dans Sites → Secrets sous DATA_ENCRYPTION_KEY.");
