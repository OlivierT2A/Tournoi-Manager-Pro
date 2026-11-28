#!/usr/bin/env node
/**
 * Chiffre les données personnelles déjà présentes en base (lignes créées avant
 * la couche de chiffrement) et remplit les index aveugles manquants.
 *
 *   npm run db:encrypt             # base D1 locale
 *   npm run db:encrypt -- --remote # base D1 déployée
 *
 * Idempotent : les valeurs déjà chiffrées sont laissées telles quelles.
 * Vérifie à la fin qu'il ne reste aucune valeur en clair.
 */

import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  blindIndex,
  d1ConfigFile,
  decryptField,
  encryptField,
  isBlindIndex,
  isEncrypted,
  normalizeEmail,
  projectRoot,
  sqlValue,
} from "./pii.mjs";

const where = process.argv.includes("--remote") ? "--remote" : "--local";
const base = ["wrangler", "d1", "execute", "DB", where, "--config", d1ConfigFile];

function query(command) {
  const output = execFileSync("npx", [...base, "--json", "--command", command], {
    cwd: projectRoot,
    encoding: "utf8",
  });
  const parsed = JSON.parse(output.slice(output.indexOf("[")));
  return parsed[0]?.results ?? [];
}

const statements = [];
const counts = { users: 0, identities: 0, venues: 0, outbox: 0 };

for (const user of query("SELECT id, email, email_index, phone FROM users")) {
  if (!user.email) continue;
  const email = normalizeEmail(decryptField(user.email));
  const index = blindIndex(email);
  const phone = user.phone && !isEncrypted(user.phone) ? encryptField(user.phone) : user.phone;
  const needsWork = !isEncrypted(user.email) || user.email_index !== index || phone !== user.phone;
  if (!needsWork) continue;
  statements.push(
    `UPDATE users SET email = ${sqlValue(encryptField(email))}, email_index = ${sqlValue(index)}, ` +
      `phone = ${sqlValue(phone)} WHERE id = ${sqlValue(user.id)};`,
  );
  counts.users += 1;
}

for (const identity of query("SELECT id, provider, subject, email FROM auth_identities")) {
  const legacySubject = isBlindIndex(identity.subject) ? null : decryptField(identity.subject);
  const emailPlain = identity.email ? decryptField(identity.email) : legacySubject;
  const nextSubject =
    identity.provider === "password" ? blindIndex(emailPlain ?? identity.subject) : identity.subject;
  const nextEmail = emailPlain ? encryptField(emailPlain) : identity.email;
  const changed =
    (!isEncrypted(identity.email) && emailPlain) || nextSubject !== identity.subject;
  if (!changed) continue;
  statements.push(
    `UPDATE auth_identities SET subject = ${sqlValue(nextSubject)}, email = ${sqlValue(nextEmail)} ` +
      `WHERE id = ${sqlValue(identity.id)};`,
  );
  counts.identities += 1;
}

for (const venue of query("SELECT id, phone, email FROM venues")) {
  const phone = venue.phone && !isEncrypted(venue.phone) ? encryptField(venue.phone) : venue.phone;
  const email = venue.email && !isEncrypted(venue.email) ? encryptField(venue.email) : venue.email;
  if (phone === venue.phone && email === venue.email) continue;
  statements.push(
    `UPDATE venues SET phone = ${sqlValue(phone)}, email = ${sqlValue(email)} WHERE id = ${sqlValue(venue.id)};`,
  );
  counts.venues += 1;
}

for (const mail of query("SELECT id, to_email FROM email_outbox")) {
  if (!mail.to_email || isEncrypted(mail.to_email)) continue;
  statements.push(
    `UPDATE email_outbox SET to_email = ${sqlValue(encryptField(mail.to_email))} WHERE id = ${sqlValue(mail.id)};`,
  );
  counts.outbox += 1;
}

if (statements.length === 0) {
  console.log("Aucune donnée en clair à chiffrer : la base est déjà couverte.");
} else {
  const file = "/tmp/cbab-encrypt.sql";
  writeFileSync(file, `${statements.join("\n")}\n`, "utf8");
  execFileSync("npx", [...base, "--file", file], { cwd: projectRoot, stdio: "inherit" });
  console.log(
    `Chiffré : ${counts.users} compte(s), ${counts.identities} identité(s), ` +
      `${counts.venues} gymnase(s), ${counts.outbox} e-mail(s) en file.`,
  );
}

const remaining = [
  ...query("SELECT email, phone FROM users"),
  ...query("SELECT email, subject FROM auth_identities WHERE provider = 'password'"),
  ...query("SELECT phone, email FROM venues"),
  ...query("SELECT to_email FROM email_outbox"),
].flatMap((row) => Object.values(row));

const clear = remaining.filter((value) => value && !isEncrypted(value) && !isBlindIndex(value));
if (clear.length > 0) {
  console.error(`${clear.length} valeur(s) personnelle(s) restent en clair.`);
  process.exitCode = 1;
} else {
  console.log("Contrôle : aucune valeur personnelle en clair ne subsiste.");
}
