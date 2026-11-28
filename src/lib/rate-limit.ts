import { getDb, id } from "./db";

/**
 * Limitation de débit par compteurs agrégés.
 *
 * Deux principes :
 *   - **jamais de verrou par compte** : un attaquant qui connaît l'adresse d'un
 *     joueur ne doit pas pouvoir lui fermer l'accès. Le comptage porte sur l'IP
 *     et sur le couple (compte, IP) ; une victime peut toujours se connecter
 *     depuis un autre réseau, et un mot de passe correct passe dès que le couple
 *     n'est plus bloqué ;
 *   - **écriture bornée** : une ligne par (portée, clé, fenêtre), incrémentée
 *     atomiquement. Le nombre de lignes ne dépend pas du nombre de tentatives, et
 *     une tentative refusée n'écrit aucun événement (un seul par fenêtre et par
 *     attaquant, pour la visibilité).
 *
 * En cas d'erreur D1, les contrôles laissent passer plutôt que de bloquer tout le
 * monde ; l'incident part dans les journaux du Worker.
 */

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES_PER_PAIR = 5;
const MAX_FAILURES_PER_IP = 30;
const COUNTER_RETENTION_MS = 60 * 60 * 1000;

export type SecurityOutcome = "failure" | "success" | "blocked" | "throttled" | "request";

function bucketFor(windowMs: number): number {
  return Math.floor(Date.now() / windowMs) * windowMs;
}

/** Incrémente le compteur et renvoie sa valeur dans la fenêtre courante. */
async function bump(scope: string, key: string, windowMs: number): Promise<number> {
  const bucket = bucketFor(windowMs);
  await getDb()
    .prepare(
      `INSERT INTO login_counters (scope, key, bucket, attempts) VALUES (?, ?, ?, 1)
       ON CONFLICT(scope, key, bucket) DO UPDATE SET attempts = attempts + 1`,
    )
    .bind(scope, key, bucket)
    .run();
  const found = await getDb()
    .prepare("SELECT attempts FROM login_counters WHERE scope = ? AND key = ? AND bucket = ?")
    .bind(scope, key, bucket)
    .first<{ attempts: number }>();
  return found?.attempts ?? 1;
}

async function counterValue(scope: string, key: string, windowMs: number): Promise<number> {
  const found = await getDb()
    .prepare("SELECT attempts FROM login_counters WHERE scope = ? AND key = ? AND bucket = ?")
    .bind(scope, key, bucketFor(windowMs))
    .first<{ attempts: number }>();
  return found?.attempts ?? 0;
}

export type LoginThrottle = { allowed: true } | { allowed: false; reason: "ip" | "pair" };

/**
 * Peut-on tenter une connexion ? Un compte n'est jamais bloqué à lui seul : seul
 * le couple (compte, IP) ou l'IP entière le sont.
 */
export async function checkLoginAllowed(accountKey: string, ip: string | null): Promise<LoginThrottle> {
  try {
    if (!ip) return { allowed: true };
    const pair = await counterValue("pair", `${accountKey}|${ip}`, LOGIN_WINDOW_MS);
    if (pair >= MAX_FAILURES_PER_PAIR) return { allowed: false, reason: "pair" };
    const byIp = await counterValue("ip", ip, LOGIN_WINDOW_MS);
    if (byIp >= MAX_FAILURES_PER_IP) return { allowed: false, reason: "ip" };
    return { allowed: true };
  } catch (error) {
    console.warn("[cbab] limitation de connexion indisponible", error instanceof Error ? error.message : error);
    return { allowed: true };
  }
}

/** Mot de passe faux : deux compteurs au plus, sans ligne de journal par essai. */
export async function noteLoginFailure(accountKey: string, ip: string | null): Promise<void> {
  try {
    if (!ip) return;
    await bump("pair", `${accountKey}|${ip}`, LOGIN_WINDOW_MS);
    await bump("ip", ip, LOGIN_WINDOW_MS);
    if (Math.random() < 0.02) void pruneCounters();
  } catch (error) {
    console.warn("[cbab] compteur de connexion indisponible", error instanceof Error ? error.message : error);
  }
}

/** Connexion réussie : le couple (compte, IP) repart à zéro. */
export async function noteLoginSuccess(accountKey: string, ip: string | null): Promise<void> {
  if (!ip) return;
  try {
    await getDb()
      .prepare("DELETE FROM login_counters WHERE scope = 'pair' AND key = ?")
      .bind(`${accountKey}|${ip}`)
      .run();
  } catch {
    // Sans conséquence : la fenêtre expire d'elle-même.
  }
}

/**
 * Tentative refusée : un seul événement par fenêtre et par attaquant, pour que
 * l'organisation puisse constater une attaque sans que la base ne grossisse.
 */
export async function noteLoginBlocked(accountKey: string, ip: string | null, reason: string): Promise<void> {
  try {
    const key = `${reason}:${accountKey}:${ip ?? "-"}`;
    const seen = await bump("blocked", key, LOGIN_WINDOW_MS);
    if (seen === 1) {
      await recordSecurityEvent({ kind: "login", subject: accountKey, ip, outcome: "blocked" });
    }
  } catch {
    // Un échec de journalisation ne doit pas changer la réponse faite au client.
  }
}

export async function recordSecurityEvent(input: {
  kind: string;
  subject: string;
  ip?: string | null;
  outcome: SecurityOutcome;
}): Promise<void> {
  try {
    await getDb()
      .prepare(
        "INSERT INTO security_events (id, kind, subject, ip, outcome, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .bind(id("sec"), input.kind, input.subject, input.ip ?? null, input.outcome, Date.now())
      .run();
  } catch (error) {
    console.warn("[cbab] journal de sécurité indisponible", error instanceof Error ? error.message : error);
  }
}

/** Limite générique par sujet (compte, IP…) sur une fenêtre glissante par paliers. */
export async function allowRequest(
  kind: string,
  subject: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  try {
    if ((await counterValue(`rate:${kind}`, subject, windowMs)) >= limit) return false;
    await bump(`rate:${kind}`, subject, windowMs);
    return true;
  } catch (error) {
    console.warn("[cbab] limitation de débit indisponible", error instanceof Error ? error.message : error);
    return true;
  }
}

/** Purge les compteurs de plus d'une heure (appelée à faible fréquence). */
export async function pruneCounters(): Promise<void> {
  try {
    await getDb()
      .prepare("DELETE FROM login_counters WHERE bucket < ?")
      .bind(Date.now() - COUNTER_RETENTION_MS)
      .run();
  } catch {
    // La purge retentera au prochain appel.
  }
}
