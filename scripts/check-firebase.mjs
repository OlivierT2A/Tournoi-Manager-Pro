#!/usr/bin/env node
/**
 * Vérifie la configuration Firebase avant de compiler l'APK :
 *
 *   node scripts/check-firebase.mjs [google-services.json] [cle-de-service.json]
 *
 * Le premier fichier est obligatoire ; le second est optionnel (clé de compte
 * de service rangée dans le secret `FCM_SERVICE_ACCOUNT`). Le script n'affiche
 * jamais le contenu des fichiers : seulement des constats.
 */

import { existsSync, readFileSync } from "node:fs";

const APP_ID = "fr.cbab.tournois";
const googlePath = process.argv[2] ?? "android/app/google-services.json";
const accountPath = process.argv[3] ?? "";

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

/* ------------------------------ google-services ---------------------------- */

if (!existsSync(googlePath)) {
  check("google-services.json présent", false, `${googlePath} introuvable`);
} else {
  const config = readJson(googlePath);
  check("google-services.json lisible", Boolean(config), googlePath);
  const projectId = config?.project_info?.project_id ?? "";
  const clients = Array.isArray(config?.client) ? config.client : [];
  const packages = clients
    .map((client) => client?.client_info?.android_client_info?.package_name)
    .filter(Boolean);
  check("projet Firebase identifié", Boolean(projectId), projectId || "project_info.project_id absent");
  check(
    `paquet Android ${APP_ID}`,
    packages.includes(APP_ID),
    packages.length > 0 ? packages.join(", ") : "aucun paquet déclaré",
  );
  check(
    "identifiants d'application",
    clients.some((client) => client?.client_info?.mobilesdk_app_id),
  );
}

/* ---------------------------- clé de service ------------------------------ */

if (accountPath) {
  if (!existsSync(accountPath)) {
    check("clé de service présente", false, `${accountPath} introuvable`);
  } else {
    const account = readJson(accountPath);
    check("clé de service lisible", Boolean(account), accountPath);
    check("champ project_id", Boolean(account?.project_id), account?.project_id ?? "absent");
    check("champ client_email", Boolean(account?.client_email), "");
    check(
      "champ private_key",
      typeof account?.private_key === "string" && account.private_key.includes("BEGIN PRIVATE KEY"),
      "",
    );
    const google = existsSync(googlePath) ? readJson(googlePath) : null;
    if (google?.project_info?.project_id && account?.project_id) {
      check(
        "même projet Firebase que l'application",
        google.project_info.project_id === account.project_id,
      );
    }
  }
}

const failed = results.filter((result) => !result.ok);
if (!accountPath) {
  console.log("\nClé de service non vérifiée : passez son chemin en deuxième argument.");
}
if (failed.length > 0) {
  console.log(`\n${failed.length} contrôle(s) en échec : corrigez avant de compiler l'APK.`);
  process.exitCode = 1;
} else {
  console.log("\nConfiguration utilisable.");
}
