#!/usr/bin/env node
/**
 * Jeu de données local : un club, deux gymnases, douze comptes et un tournoi
 * prêt à être tiré. Rejouable sans doublon (identifiants fixes + INSERT OR IGNORE).
 *
 *   npm run db:migrate && npm run db:seed
 *
 * Le mot de passe vient de SEED_PASSWORD, sinon « Cbab2026!! ». Ces comptes sont
 * destinés au développement et à la preview, jamais à la production.
 *
 * Le mot de passe doit respecter la règle de l'application (10 caractères) : un
 * jeu de démonstration qui ne pourrait pas être saisi dans le formulaire est un
 * piège pour la recette.
 */

import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { blindIndex, d1ConfigFile, encryptField, hashPasswordValue } from "./pii.mjs";

const password = process.env.SEED_PASSWORD ?? "Cbab2026!!";

if (password.length < 10) {
  console.error("SEED_PASSWORD doit contenir au moins 10 caractères (règle de l'application).");
  process.exit(1);
}

const hashValue = hashPasswordValue(password);
const now = Date.now();
const start = new Date(2026, 11, 12, 9, 0, 0).getTime();

const settings = {
  format: "classic",
  discipline: "mixed_doubles",
  hasPools: true,
  poolCount: 2,
  qualifiersPerPool: 2,
  pairingMode: "balanced",
  teamFormation: "auto",
  registrationApproval: false,
  scoreEntry: "officials",
  courtCount: 4,
  pointsPerSet: 21,
  pointsWin: 3,
  pointsDraw: 2,
  pointsLoss: 1,
  seedingEnabled: true,
  seedCount: 4,
  allowJokers: true,
  matchDurationMinutes: 12,
  roundCount: 6,
  pairsRotation: "rotating",
  setsToWin: 1,
  scoringMode: "points",
  interclubDisciplines: ["SH", "SD", "DH", "DD", "MX"],
  interclubWin: 3,
  interclubDraw: 2,
  interclubLoss: 1,
};

const people = [
  ["usr-admin", "Méhdi Bensalem", "admin@cbab.fr", "admin", "R5", "male", "licensed"],
  ["usr-sonia", "Sonia Lefèvre", "sonia.lefevre@exemple.fr", "player", "D7", "female", "licensed"],
  ["usr-karim", "Karim Haddad", "karim.haddad@exemple.fr", "referee", "R6", "male", "licensed"],
  ["usr-elodie", "Élodie Marchand", "elodie.marchand@exemple.fr", "player", "P10", "female", "licensed"],
  ["usr-thomas", "Thomas Ricci", "thomas.ricci@exemple.fr", "player", "P11", "male", "licensed"],
  ["usr-nabil", "Nabil « Doudou » Ferhat", "nabil.ferhat@exemple.fr", "player", "D8", "male", "licensed"],
  ["usr-lea", "Léa Fontaine", "lea.fontaine@exemple.fr", "player", "D9", "female", "licensed"],
  ["usr-chloe", "Chloé Martin", "chloe.martin@exemple.fr", "player", "P12", "female", "non_licensed"],
  ["usr-ines", "Inès Bakri", "ines.bakri@exemple.fr", "organizer", "R6", "female", "licensed"],
  ["usr-yanis", "Yanis Cherif", "yanis.cherif@exemple.fr", "player", "R5", "male", "licensed"],
  ["usr-marc", "Marc Dupont", "marc.dupont@exemple.fr", "player", "P10", "male", "leisure"],
  ["usr-sarah", "Sarah Kaci", "sarah.kaci@exemple.fr", "player", "NC", "female", "leisure"],
];

const lines = [];
lines.push("PRAGMA foreign_keys = OFF;");
lines.push(`INSERT OR IGNORE INTO clubs (id, name, created_at) VALUES ('club-cbab', 'CBAB', ${now});`);
// Téléphones et e-mails passent par la couche de chiffrement applicatif
// (docs/SECURITY.md) : la base locale ne contient que des enveloppes.
const venues = [
  ["ven-lilas", "Gymnase des Lilas", "12 rue des Lilas", "Paris", "75020", "01 43 00 00 00"],
  ["ven-moulin", "Gymnase Jean-Moulin", "3 avenue Jean-Moulin", "Paris", "75019", "01 40 00 00 00"],
];

for (const [venueId, venueName, address, city, postalCode, phone] of venues) {
  lines.push(
    `INSERT OR IGNORE INTO venues (id, name, address, city, postal_code, phone, is_active, created_at)
     VALUES ('${venueId}', '${venueName}', '${address}', '${city}', '${postalCode}', '${encryptField(phone)}', 1, ${now});`,
  );
}

for (const [id, name, email, role, level, gender, licence] of people) {
  const storedEmail = encryptField(email);
  const emailIndex = blindIndex(email);
  lines.push(
    `INSERT OR IGNORE INTO users (id, email, email_index, name, club_id, role, gender, level, licence, must_change_password, created_at, last_seen_at)
     VALUES ('${id}', '${storedEmail}', '${emailIndex}', '${name.replace(/'/g, "''")}', 'club-cbab', '${role}', '${gender}', '${level}', '${licence}', 0, ${now}, ${now});`,
  );
  lines.push(
    `INSERT OR IGNORE INTO auth_identities (id, user_id, provider, subject, email, secret_hash, created_at)
     VALUES ('aid-${id}', '${id}', 'password', '${emailIndex}', '${storedEmail}', '${hashValue}', ${now});`,
  );
}

lines.push(
  `INSERT OR IGNORE INTO tournaments (id, club_id, name, description, venue_id, format, status, start_date, end_date,
     max_participants, structure_generated, settings, created_by, created_at, updated_at)
   VALUES ('trn-noel', 'club-cbab', 'Tournoi de Noël', 'Tournoi amical du club, double mixte.',
     'ven-lilas', 'classic', 'open', ${start}, ${start + 9 * 3600_000}, 40, 0,
     '${JSON.stringify(settings).replace(/'/g, "''")}', 'usr-admin', ${now}, ${now});`,
);

people.forEach(([id, name], index) => {
  if (id === "usr-admin") return;
  lines.push(
    `INSERT INTO registrations (id, tournament_id, user_id, player_name, status, is_seed, seed_rank, registered_by, created_at)
     VALUES ('reg-${id}', 'trn-noel', '${id}', '${name.replace(/'/g, "''")}', 'confirmed', ${index <= 4 ? 1 : 0}, ${index}, 'usr-admin', ${now})
     ON CONFLICT DO NOTHING;`,
  );
});

lines.push(
  `INSERT OR IGNORE INTO app_settings (key, value, updated_by, updated_at)
     VALUES ('club_name', '"CBAB"', 'usr-admin', ${now});`,
);
lines.push(
  `INSERT OR IGNORE INTO notifications (id, user_id, kind, title, body, created_at)
     VALUES ('ntf-welcome', 'usr-admin', 'system', 'Bienvenue sur la v2', 'Le club est prêt : gymnases, comptes et premier tournoi sont en place.', ${now});`,
);

const sql = lines.join("\n");
const file = "/tmp/cbab-seed.sql";
writeFileSync(file, sql, "utf8");

console.log(`Seed écrit (${people.length} comptes, 1 tournoi, mot de passe « ${password} »).`);
execFileSync(
  "npx",
  ["wrangler", "d1", "execute", "DB", "--local", "--config", d1ConfigFile, "--file", file],
  { stdio: "inherit" },
);
