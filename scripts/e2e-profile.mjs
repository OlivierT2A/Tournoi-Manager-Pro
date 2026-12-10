#!/usr/bin/env node
/**
 * Test de bout en bout du profil joueur, sur le serveur de développement et la
 * base D1 locale : le téléphone et le sexe enregistrés doivent revenir dans le
 * formulaire, et un envoi du formulaire doit les écrire en base.
 *
 *   npx next dev -p 3000   (dans un autre terminal)
 *   node scripts/e2e-profile.mjs
 */

import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes } from "node:crypto";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { decryptField, encryptField } from "./pii.mjs";

const BASE = process.env.E2E_BASE ?? "http://127.0.0.1:3000";
const stateDir = ".wrangler/state/v3/d1/miniflare-D1DatabaseObject";
const file = readdirSync(stateDir).find((name) => name.endsWith(".sqlite"));
if (!file) throw new Error("base D1 locale introuvable : lancez `npm run db:migrate`");
const db = new DatabaseSync(join(stateDir, file));
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

const one = (sql, ...params) => db.prepare(sql).get(...params);
const run = (sql, ...params) => db.prepare(sql).run(...params);

/* ------------------------------- compte ---------------------------------- */

const user = one(
  "SELECT id, name, alias, phone, gender, licence, level, weight_estimate FROM users WHERE role = 'admin' AND deleted_at IS NULL LIMIT 1",
);
if (!user) throw new Error("aucun administrateur en base");
const original = { ...user };

const SAVED_PHONE = "06 11 22 33 44";
const NEW_PHONE = "07 55 66 77 88";

run("UPDATE users SET phone = ?, gender = 'male' WHERE id = ?", encryptField(SAVED_PHONE), user.id);

const token = randomBytes(32).toString("base64url");
const hash = createHash("sha256").update(token).digest("hex");
const now = Date.now();
run("DELETE FROM sessions WHERE id = 'ses_profil'");
run(
  "INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at, last_used_at, user_agent) VALUES ('ses_profil', ?, ?, ?, ?, ?, 'e2e-profil')",
  user.id,
  hash,
  now,
  now + 3_600_000,
  now,
);
const cookie = `cbab_session=${token}`;

try {
  /* -------------------------- lecture du profil -------------------------- */

  const page = await fetch(`${BASE}/profil`, { headers: { cookie }, redirect: "manual" });
  const html = await page.text();
  check("la page profil répond", page.status === 200, `code ${page.status}`);

  const phoneInput = html.match(/<input[^>]*name="phone"[^>]*>/)?.[0] ?? "";
  check(
    "le téléphone enregistré réapparaît dans le formulaire",
    phoneInput.includes(`value="${SAVED_PHONE}"`),
    phoneInput || "champ absent",
  );

  const genderSelect = html.match(/<select[^>]*name="gender"[\s\S]*?<\/select>/)?.[0] ?? "";
  check(
    "le sexe enregistré réapparaît dans le formulaire",
    /<option value="male" selected=""/.test(genderSelect),
    genderSelect ? "option male sélectionnée" : "liste absente",
  );

  /* ---------------------- écriture par le formulaire --------------------- */

  // Le formulaire du profil est celui qui contient le champ « phone » : on
  // borne la recherche pour ne pas prendre l'action d'un autre formulaire.
  const phoneAt = html.indexOf('name="phone"');
  const formStart = html.lastIndexOf("<form", phoneAt);
  const formEnd = html.indexOf("</form>", phoneAt);
  const form = phoneAt > -1 && formStart > -1 ? html.slice(formStart, formEnd) : "";
  const actionId = form.match(/\$ACTION_ID_([0-9a-f]+)/)?.[1];
  check("le formulaire porte une action serveur", Boolean(actionId), actionId ?? "introuvable");

  if (actionId) {
    const body = new FormData();
    body.set(`$ACTION_ID_${actionId}`, "");
    body.set("name", user.name);
    body.set("alias", user.alias ?? "");
    body.set("phone", NEW_PHONE);
    body.set("gender", "female");
    body.set("licence", user.licence ?? "");
    body.set("level", user.level ?? "");
    body.set("weightEstimate", user.weight_estimate === null ? "" : String(user.weight_estimate));

    const posted = await fetch(`${BASE}/profil`, { method: "POST", headers: { cookie }, body, redirect: "manual" });
    const location = posted.headers.get("location") ?? "";
    check(
      "l'envoi du formulaire est accepté",
      (posted.status === 303 || posted.status === 200) && !location.includes("connexion"),
      `code ${posted.status}${location ? ` → ${location}` : ""}`,
    );

    const stored = one("SELECT phone, gender FROM users WHERE id = ?", user.id);
    check("le sexe est écrit en base", stored?.gender === "female", String(stored?.gender));
    check(
      "le téléphone est écrit en base, chiffré",
      String(stored?.phone ?? "").startsWith("enc.v1.") && (await decryptField(stored?.phone)) === NEW_PHONE,
      String(stored?.phone ?? "").slice(0, 24),
    );

    const after = await (await fetch(`${BASE}/profil`, { headers: { cookie }, redirect: "manual" })).text();
    const afterPhone = after.match(/<input[^>]*name="phone"[^>]*>/)?.[0] ?? "";
    check(
      "après enregistrement, le formulaire montre la nouvelle valeur",
      afterPhone.includes(`value="${NEW_PHONE}"`),
      afterPhone || "champ absent",
    );
  }
} finally {
  run(
    "UPDATE users SET name = ?, alias = ?, phone = ?, gender = ?, licence = ?, level = ?, weight_estimate = ? WHERE id = ?",
    original.name,
    original.alias,
    original.phone,
    original.gender,
    original.licence,
    original.level,
    original.weight_estimate,
    original.id,
  );
  run("DELETE FROM sessions WHERE id = 'ses_profil'");
}

const failed = results.filter((entry) => !entry.ok);
console.log(`\n${results.length - failed.length}/${results.length} contrôles OK`);
if (failed.length > 0) process.exitCode = 1;
