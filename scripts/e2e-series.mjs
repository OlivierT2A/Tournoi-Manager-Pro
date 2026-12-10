#!/usr/bin/env node
/**
 * Test de bout en bout du déroulement d'un tournoi, sur le serveur de
 * développement et la base D1 locale :
 *   génération → chrono → scores → clôture → série suivante → forfait →
 *   série mixte → écran public.
 *
 *   npx next dev -p 3000   (dans un autre terminal)
 *   node scripts/e2e-series.mjs
 */

import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes } from "node:crypto";
import { readdirSync } from "node:fs";
import { join } from "node:path";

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
const all = (sql, ...params) => db.prepare(sql).all(...params);
const run = (sql, ...params) => db.prepare(sql).run(...params);

/* --------------------------- compte et tournoi --------------------------- */

const admin = one("SELECT id, name FROM users WHERE role = 'admin' AND deleted_at IS NULL LIMIT 1");
if (!admin) throw new Error("aucun administrateur en base");
const token = randomBytes(32).toString("base64url");
const hash = createHash("sha256").update(token).digest("hex");
const now = Date.now();
run("DELETE FROM sessions WHERE id = 'ses_e2e'");
run(
  "INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at, last_used_at, user_agent) VALUES (?, ?, ?, ?, ?, ?, 'e2e')",
  "ses_e2e",
  admin.id,
  hash,
  now,
  now + 86_400_000,
  now,
);
const COOKIE = `cbab_session=${token}`;

const TID = "trn_e2e";
if (one("SELECT id FROM tournaments WHERE id = ?", TID)) {
  db.prepare("DELETE FROM match_forfeits WHERE match_id IN (SELECT id FROM matches WHERE tournament_id = ?)").run(TID);
  db.prepare("DELETE FROM matches WHERE tournament_id = ?").run(TID);
  db.prepare("DELETE FROM entry_members WHERE entry_id IN (SELECT id FROM entries WHERE tournament_id = ?)").run(TID);
  db.prepare("DELETE FROM entries WHERE tournament_id = ?").run(TID);
  db.prepare("DELETE FROM series WHERE tournament_id = ?").run(TID);
  db.prepare("DELETE FROM tournament_attendance WHERE tournament_id = ?").run(TID);
  db.prepare("DELETE FROM registrations WHERE tournament_id = ?").run(TID);
  db.prepare("DELETE FROM tournaments WHERE id = ?").run(TID);
}
run(
  `INSERT INTO tournaments (id, name, format, status, start_date, structure_generated, settings, created_at, updated_at)
   VALUES (?, 'Test séries E2E', 'timed', 'running', ?, 0, ?, ?, ?)`,
  TID,
  now,
  JSON.stringify({
    format: "timed",
    discipline: "doubles",
    courtCount: 2,
    matchDurationMinutes: 5,
    pointsPerSet: 21,
    pairsRotation: "rotating",
  }),
  now,
  now,
);
const roster = all(
  "SELECT id, name FROM users WHERE deleted_at IS NULL AND role <> 'admin' ORDER BY name LIMIT 9",
);
if (roster.length < 9) throw new Error("il faut au moins neuf joueurs en base");
for (const [index, player] of roster.slice(0, 8).entries()) {
  run(
    `INSERT INTO registrations (id, tournament_id, user_id, player_name, status, created_at)
     VALUES (?, ?, ?, ?, 'confirmed', ?)`,
    `reg_e2e${index + 1}`,
    TID,
    player.id,
    player.name,
    now,
  );
}
const arrival = roster[8];

/* -------------------------------- helpers -------------------------------- */

function actionFor(html, marker) {
  const forms = html.match(/<form[\s\S]*?<\/form>/g) ?? [];
  const form = forms.find((block) => block.includes(marker));
  if (!form) return null;
  const id = form.match(/name="\$ACTION_ID_([^"]+)"/);
  return id ? id[1] : null;
}

async function post(actionId, fields) {
  const body = new FormData();
  body.set(`$ACTION_ID_${actionId}`, "");
  for (const [key, value] of Object.entries(fields)) body.set(key, String(value));
  const response = await fetch(`${BASE}/organisation/tournois/${TID}`, {
    method: "POST",
    body,
    headers: { Origin: BASE, Cookie: COOKIE },
    redirect: "manual",
  });
  return { status: response.status, location: response.headers.get("location") ?? "" };
}

async function page(path, cookie = COOKIE) {
  const response = await fetch(`${BASE}${path}`, { headers: cookie ? { Cookie: cookie } : {}, redirect: "manual" });
  return { status: response.status, html: await response.text() };
}

let html = (await page(`/organisation/tournois/${TID}`)).html;
check("fiche orga accessible", html.includes("Test séries E2E"));

const matchNotices = () =>
  all("SELECT title, body FROM notifications WHERE tournament_id = ? AND kind = 'match'", TID);

/* --------------------------- 1. génération ------------------------------- */

const generate = actionFor(html, "Lancer la première ronde");
check("bouton de génération présent", Boolean(generate));
let out = await post(generate, { tournamentId: TID });
let series = all("SELECT * FROM series WHERE tournament_id = ?", TID);
let matches = all("SELECT * FROM matches WHERE tournament_id = ? ORDER BY seq", TID);
check("structure générée", out.status === 303 && matches.length === 2, `${matches.length} matchs`);
check("quatre équipes formées", all("SELECT id FROM entries WHERE tournament_id = ?", TID).length === 4);
check("série créée", series.length === 1 && series[0].round === 1);
check("matchs rattachés à la série", matches.every((match) => match.series_id === series[0].id));

// Chaque joueur doit connaître son premier match tout de suite, pas au départ.
let notices = matchNotices();
check(
  "premier match annoncé à chaque joueur",
  notices.length === 8 && notices.every((line) => line.title.startsWith("Votre premier match")),
  `${notices.length} notification(s)`,
);
check(
  "annonce du premier match : adversaire et moment",
  notices.every((line) => line.body.includes("au départ du chrono") && line.body.includes("contre")),
);

/* -------------------------- 2. chrono unique ----------------------------- */

html = (await page(`/organisation/tournois/${TID}`)).html;
const open = actionFor(html, "Démarrer la série");
check("bouton de démarrage présent", Boolean(open));
out = await post(open, { tournamentId: TID });
series = all("SELECT * FROM series WHERE tournament_id = ?", TID);
matches = all("SELECT * FROM matches WHERE tournament_id = ? ORDER BY seq", TID);
check("chrono de 5 min", Boolean(series[0].starts_at) && series[0].ends_at - series[0].starts_at === 300_000);
check(
  "matchs en cours sur 2 terrains",
  matches.filter((match) => match.status === "running").length === 2 &&
    new Set(matches.map((match) => match.court)).size === 2,
);

// Au départ du chrono, chacun reçoit son terrain et l'heure réelle.
notices = matchNotices().filter((line) => line.title.startsWith("Votre match · terrain"));
check(
  "terrain et heure annoncés au départ",
  notices.length === 8 && notices.every((line) => line.body.includes("départ ")),
  `${notices.length} notification(s)`,
);

/* --------------------------- 3. écran public ----------------------------- */

const live = await page(`/ecran/${TID}`, "");
check("écran public sans session", live.status === 200, String(live.status));
check("écran public montre les deux terrains", (live.html.match(/Terrain[^<]*/g) ?? []).length >= 2, String((live.html.match(/Terrain/g) ?? []).length));
check("écran public montre les équipes", live.html.includes("Joueur"));
check("écran public sans données privées", !live.html.includes(admin.name));

/* --------------------------- 4. régénération ----------------------------- */

html = (await page(`/organisation/tournois/${TID}`)).html;
check("régénération retirée après le départ", actionFor(html, "Régénérer") === null);

/* ------------------------- 5. scores et clôture -------------------------- */

const enterAction = actionFor(html, 'name="scoreA"');
check("formulaire de score présent", Boolean(enterAction));
for (const [index, match] of matches.entries()) {
  out = await post(enterAction, { matchId: match.id, tournamentId: TID, scoreA: 21, scoreB: 10 + index });
  check(`score du match ${index + 1}`, out.status === 303, out.location);
}
matches = all("SELECT * FROM matches WHERE tournament_id = ? ORDER BY seq", TID);
check("matchs terminés", matches.every((match) => match.status === "finished"));

html = (await page(`/organisation/tournois/${TID}`)).html;
const close = actionFor(html, "Clôturer la série");
check("bouton de clôture présent", Boolean(close));
out = await post(close, { tournamentId: TID });
series = all("SELECT * FROM series WHERE tournament_id = ? ORDER BY round", TID);
check("série close", Boolean(series[0].closed_at), out.location);

const liveAfter = await page(`/ecran/${TID}`, "");
check("écran public garde les scores", liveAfter.html.includes("terminée") && liveAfter.html.includes("21"));

/* ------------------------ 6. série suivante ------------------------------ */

html = (await page(`/organisation/tournois/${TID}`)).html;
const nextRound = actionFor(html, "Lancer la ronde suivante");
check("bouton ronde suivante présent", Boolean(nextRound));
const noticesBefore = matchNotices().length;
out = await post(nextRound, { tournamentId: TID });
series = all("SELECT * FROM series WHERE tournament_id = ? ORDER BY round", TID);
check("série 2 préparée", series.length === 2 && series[1].round === 2, out.location);
check("série 2 sans chrono", series[1].starts_at === null);

// Série préparée : les joueurs savent déjà leur terrain, un match à l'avance.
const prepared = matchNotices().slice(noticesBefore);
check(
  "série suivante annoncée à l'avance",
  prepared.length === 8 && prepared.every((line) => line.title.includes("terrain")),
  `${prepared.length} notification(s)`,
);

html = (await page(`/organisation/tournois/${TID}`)).html;
out = await post(actionFor(html, "Démarrer la série"), { tournamentId: TID });
check("démarrage refusé avant la fin du chrono", out.location.includes("erreur=attente"), out.location);

run("UPDATE series SET ends_at = ? WHERE tournament_id = ? AND round = 1", Date.now() - 1000, TID);
html = (await page(`/organisation/tournois/${TID}`)).html;
out = await post(actionFor(html, "Démarrer la série"), { tournamentId: TID });
series = all("SELECT * FROM series WHERE tournament_id = ? ORDER BY round", TID);
check("série 2 démarrée après le chrono", Boolean(series[1].starts_at), out.location);

/* ----------------------------- 7. forfait ------------------------------- */

html = (await page(`/organisation/tournois/${TID}`)).html;
const forfeit = actionFor(html, 'name="side"');
matches = all("SELECT * FROM matches WHERE tournament_id = ? AND round = 2 ORDER BY seq", TID);
check("bouton forfait présent", Boolean(forfeit));
out = await post(forfeit, { matchId: matches[0].id, tournamentId: TID, side: "A" });
const forfeited = one("SELECT * FROM matches WHERE id = ?", matches[0].id);
const forfeitRows = all("SELECT * FROM match_forfeits WHERE match_id = ?", matches[0].id);
check("forfait enregistré", forfeited.status === "finished" && forfeited.forfeit_side === "A");
check("score de forfait 0–21", forfeited.score_a === 0 && forfeited.score_b === 21);
check("joueurs forfaits tracés", forfeitRows.length === 2, `${forfeitRows.length} joueur(s)`);
check("adversaire vainqueur", forfeited.winner_entry_id === forfeited.entry_b);

out = await post(enterAction, { matchId: matches[0].id, tournamentId: TID, scoreA: 21, scoreB: 0 });
check("score refusé sur un forfait", out.location.includes("erreur=forfait"), out.location);

/* ----------- 8. fin de la série 2 puis série mixte ---------------------- */

out = await post(enterAction, { matchId: matches[1].id, tournamentId: TID, scoreA: 18, scoreB: 21 });
check("deuxième score de la série 2", out.status === 303, out.location);
html = (await page(`/organisation/tournois/${TID}`)).html;
out = await post(actionFor(html, "Clôturer la série"), { tournamentId: TID });
const closed2 = one("SELECT closed_at FROM series WHERE tournament_id = ? AND round = 2", TID);
check("série 2 close", Boolean(closed2?.closed_at), out.location);
run("UPDATE series SET ends_at = ? WHERE tournament_id = ? AND round = 2", Date.now() - 1000, TID);

run(
  `INSERT INTO registrations (id, tournament_id, user_id, player_name, status, created_at)
   VALUES ('reg_e2e9', ?, ?, ?, 'confirmed', ?)`,
  TID,
  arrival.id,
  arrival.name,
  Date.now(),
);
html = (await page(`/organisation/tournois/${TID}`)).html;
out = await post(actionFor(html, "Lancer la ronde suivante"), { tournamentId: TID });
check("série mixte bloquée sans validation", out.location.includes("erreur=mixte"), out.location);

html = (await page(`/organisation/tournois/${TID}?erreur=mixte`)).html;
const go = actionFor(html, "GO série mixte");
check("bouton GO présent", Boolean(go));
out = await post(go, { tournamentId: TID, mixedOk: 1 });
const series3 = one("SELECT * FROM series WHERE tournament_id = ? AND round = 3", TID);
check("série mixte créée après validation", Boolean(series3), out.location);
check("validation enregistrée", series3?.mixed_confirmed === 1);
check(
  "arrivante incluse dans la série",
  all("SELECT em.registration_id FROM entry_members em JOIN entries e ON e.id = em.entry_id WHERE e.tournament_id = ? AND e.round_index = 3", TID).some(
    (line) => line.registration_id === "reg_e2e9",
  ),
);

/* --------------------------- 9. fiche joueur ---------------------------- */

const playerPage = await page(`/tournois/${TID}`);
check("fiche joueur accessible", playerPage.status === 200, String(playerPage.status));

const failed = results.filter((item) => !item.ok);
console.log(`\n${results.length - failed.length}/${results.length} contrôles OK`);
if (failed.length > 0) {
  console.log("ÉCHECS :", failed.map((item) => item.name).join(" | "));
  process.exitCode = 1;
}
