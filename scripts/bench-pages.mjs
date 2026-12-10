#!/usr/bin/env node
/**
 * Mesure le temps de réponse des pages connectées, sur le Worker local
 * (`wrangler dev`, même code et même base que la production).
 *
 *   npx wrangler dev --config freebuff.wrangler.jsonc --port 8787   (autre terminal)
 *   node scripts/bench-pages.mjs [--runs=9] [--base=http://127.0.0.1:8787]
 *
 * Affiche la médiane et le 90e centile par page : c'est la comparaison qui dit
 * si une optimisation a fait gagner du temps.
 */

import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes } from "node:crypto";
import { readdirSync } from "node:fs";
import { join } from "node:path";

const arg = (name, fallback) => {
  const found = process.argv.find((value) => value.startsWith(`--${name}=`));
  return found ? found.slice(name.length + 3) : fallback;
};
const BASE = arg("base", "http://127.0.0.1:8787");
const RUNS = Number(arg("runs", "9"));

const stateDir = ".wrangler/state/v3/d1/miniflare-D1DatabaseObject";
const file = readdirSync(stateDir).find((name) => name.endsWith(".sqlite"));
const db = new DatabaseSync(join(stateDir, file));

const admin = db.prepare("SELECT id FROM users WHERE role = 'admin' AND deleted_at IS NULL LIMIT 1").get();
const tournament = db.prepare("SELECT id FROM tournaments ORDER BY created_at DESC LIMIT 1").get();
if (!admin) throw new Error("aucun administrateur en base");

const token = randomBytes(32).toString("base64url");
const hash = createHash("sha256").update(token).digest("hex");
const now = Date.now();
db.prepare("DELETE FROM sessions WHERE id = 'ses_bench'").run();
db.prepare(
  "INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at, last_used_at, user_agent) VALUES ('ses_bench', ?, ?, ?, ?, ?, 'bench')",
).run(admin.id, hash, now, now + 3_600_000, now);
const cookie = `cbab_session=${token}`;

const pages = ["/accueil", "/tournois", "/notifications", "/profil"];
if (tournament) pages.push(`/tournois/${tournament.id}`);

async function timeOnce(path) {
  const started = performance.now();
  const response = await fetch(`${BASE}${path}`, { headers: { cookie }, redirect: "manual" });
  await response.text();
  return { ms: performance.now() - started, status: response.status };
}

const percentile = (values, ratio) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(ratio * sorted.length))];
};

console.log(`Base ${BASE}, ${RUNS} mesures par page après 3 requêtes de chauffe\n`);
const rows = [];
for (const path of pages) {
  for (let index = 0; index < 3; index += 1) await timeOnce(path);
  const samples = [];
  let status = 0;
  for (let index = 0; index < RUNS; index += 1) {
    const result = await timeOnce(path);
    samples.push(result.ms);
    status = result.status;
  }
  rows.push({
    page: path,
    code: status,
    median: Math.round(percentile(samples, 0.5)),
    p90: Math.round(percentile(samples, 0.9)),
  });
}

console.table(rows);
const totalMedian = rows.reduce((sum, row) => sum + row.median, 0);
console.log(`Médiane cumulée : ${totalMedian} ms`);
db.prepare("DELETE FROM sessions WHERE id = 'ses_bench'").run();
