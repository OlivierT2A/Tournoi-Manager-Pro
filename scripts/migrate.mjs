#!/usr/bin/env node
/**
 * Applique les migrations SQL dans l'ordre, en ignorant celles déjà passées.
 * 0001 est idempotente (CREATE IF NOT EXISTS) ; 0002 ajoute `users.email_index`,
 * qui n'existe qu'une fois.
 *
 *   npm run db:migrate
 */

import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { d1ConfigFile, projectRoot } from "./pii.mjs";

const remote = process.argv.includes("--remote");
const args = [
  "wrangler",
  "d1",
  "execute",
  "DB",
  remote ? "--remote" : "--local",
  "--config",
  d1ConfigFile,
];

function executeFile(file) {
  execFileSync("npx", [...args, "--file", file], { cwd: projectRoot, stdio: "inherit" });
}

function executeJson(command) {
  const output = execFileSync("npx", [...args, "--json", "--command", command], {
    cwd: projectRoot,
    encoding: "utf8",
  });
  const start = output.indexOf("[");
  const parsed = JSON.parse(output.slice(start));
  return parsed[0]?.results ?? [];
}

executeFile("db/migrations/0001_init.sql");

const columns = executeJson("PRAGMA table_info(users)");
const hasIndex = columns.some((column) => column.name === "email_index");
if (hasIndex) {
  console.log("0002_pii_encryption.sql : déjà appliquée (users.email_index présent).");
} else {
  executeFile("db/migrations/0002_pii_encryption.sql");
  console.log("0002_pii_encryption.sql : appliquée.");
}

const tables = executeJson("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'security_events'");
if (tables.length > 0) {
  console.log("0003_security.sql : déjà appliquée (security_events présent).");
} else {
  executeFile("db/migrations/0003_security.sql");
  console.log("0003_security.sql : appliquée.");
}

const counters = executeJson("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'login_counters'");
if (counters.length > 0) {
  console.log("0004_login_counters.sql : déjà appliquée (login_counters présent).");
} else {
  executeFile("db/migrations/0004_login_counters.sql");
  console.log("0004_login_counters.sql : appliquée.");
}

// 0005 ajoute les tableaux de défi : la colonne et la table arrivent ensemble.
const entryColumns = executeJson("PRAGMA table_info(entries)");
const hasLadder = entryColumns.some((column) => column.name === "league_ladder");
if (hasLadder) {
  console.log("0005_defi.sql : déjà appliquée (entries.league_ladder présent).");
} else {
  executeFile("db/migrations/0005_defi.sql");
  console.log("0005_defi.sql : appliquée.");
}

// 0006 ajoute les jetons push FCM des appareils Android.
const pushTables = executeJson(
  "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'push_tokens'",
);
if (pushTables.length > 0) {
  console.log("0006_push.sql : déjà appliquée (push_tokens présent).");
} else {
  executeFile("db/migrations/0006_push.sql");
  console.log("0006_push.sql : appliquée.");
}

// 0007 ajoute l'inscription tableau par tableau du mode Défi.
const ladderRegistrations = executeJson(
  "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'defi_ladder_registrations'",
);
if (ladderRegistrations.length > 0) {
  console.log("0007_defi_ladder_registrations.sql : déjà appliquée (defi_ladder_registrations présent).");
} else {
  executeFile("db/migrations/0007_defi_ladder_registrations.sql");
  console.log("0007_defi_ladder_registrations.sql : appliquée.");
}

// 0009 ajoute les séries, le chrono, les forfaits et le pointage : la table
// `series` arrive avec les colonnes de match qui vont avec.
const seriesTables = executeJson(
  "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'series'",
);
const matchColumns = executeJson("PRAGMA table_info(matches)");
const hasSeriesColumn = matchColumns.some((column) => column.name === "series_id");
if (seriesTables.length > 0 && hasSeriesColumn) {
  console.log("0009_series.sql : déjà appliquée (series et matches.series_id présents).");
} else {
  executeFile("db/migrations/0009_series.sql");
  console.log("0009_series.sql : appliquée.");
}

// 0008 ajoute les jetons de connexion de l'application Android.
const appTokens = executeJson(
  "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'app_device_tokens'",
);
if (appTokens.length > 0) {
  console.log("0008_app_auth.sql : déjà appliquée (app_device_tokens présent).");
} else {
  executeFile("db/migrations/0008_app_auth.sql");
  console.log("0008_app_auth.sql : appliquée.");
}
