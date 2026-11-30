/**
 * Connexion depuis l'application Android.
 *
 * Deux jetons, jamais réutilisables de la même façon :
 *   - le **code de connexion** sert une seule fois, juste après le retour du
 *     navigateur système (Google refuse d'ouvrir sa page dans une WebView) ;
 *   - le **jeton d'appareil** permet de rouvrir une session après une
 *     vérification biométrique, sans redemander de mot de passe.
 *
 * Seules les empreintes SHA-256 sont stockées : une copie de la base ne permet
 * pas de rejouer une connexion.
 */

import { getDb, row, write } from "./db";
import { sha256Hex } from "./auth";

let schemaPromise: Promise<void> | null = null;

async function applySchema(): Promise<void> {
  const db = getDb();
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS app_login_codes (
         code_hash  TEXT PRIMARY KEY,
         user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
         created_at INTEGER NOT NULL,
         expires_at INTEGER NOT NULL,
         used_at    INTEGER
       )`,
    )
    .run();
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS app_device_tokens (
         token_hash   TEXT PRIMARY KEY,
         user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
         label        TEXT,
         created_at   INTEGER NOT NULL,
         expires_at   INTEGER NOT NULL,
         last_used_at INTEGER
       )`,
    )
    .run();
  await db
    .prepare("CREATE INDEX IF NOT EXISTS app_device_tokens_by_user ON app_device_tokens (user_id)")
    .run();
}

export function ensureAppAuthSchema(): Promise<void> {
  if (!schemaPromise) {
    schemaPromise = applySchema().catch((error) => {
      schemaPromise = null;
      throw error;
    });
  }
  return schemaPromise;
}

const CODE_TTL_MS = 2 * 60 * 1000;
const DEVICE_TTL_MS = 180 * 24 * 60 * 60 * 1000;

function randomToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Code à usage unique remis à l'application après un retour OAuth. */
export async function createLoginCode(userId: string): Promise<string> {
  await ensureAppAuthSchema();
  const code = randomToken();
  const now = Date.now();
  await write(
    "INSERT INTO app_login_codes (code_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
    [await sha256Hex(code), userId, now, now + CODE_TTL_MS],
  );
  return code;
}

export async function consumeLoginCode(code: string): Promise<string | null> {
  await ensureAppAuthSchema();
  const hash = await sha256Hex(code);
  const found = await row<{ user_id: string }>(
    "SELECT user_id FROM app_login_codes WHERE code_hash = ? AND used_at IS NULL AND expires_at > ?",
    [hash, Date.now()],
  );
  if (!found) return null;
  await write("UPDATE app_login_codes SET used_at = ? WHERE code_hash = ?", [Date.now(), hash]);
  return found.user_id;
}

/** Jeton d'appareil, protégé côté téléphone par l'empreinte ou le visage. */
export async function createDeviceToken(userId: string, label: string | null): Promise<string> {
  await ensureAppAuthSchema();
  const token = randomToken();
  const now = Date.now();
  await write(
    "INSERT INTO app_device_tokens (token_hash, user_id, label, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
    [await sha256Hex(token), userId, label, now, now + DEVICE_TTL_MS],
  );
  return token;
}

export async function consumeDeviceToken(token: string): Promise<string | null> {
  await ensureAppAuthSchema();
  const hash = await sha256Hex(token);
  const now = Date.now();
  const found = await row<{ user_id: string }>(
    "SELECT user_id FROM app_device_tokens WHERE token_hash = ? AND expires_at > ?",
    [hash, now],
  );
  if (!found) return null;
  await write("UPDATE app_device_tokens SET last_used_at = ? WHERE token_hash = ?", [now, hash]);
  return found.user_id;
}

/** Révoque un appareil : la biométrie ne rouvrira plus cette session. */
export async function revokeDeviceToken(token: string): Promise<void> {
  await ensureAppAuthSchema();
  await write("DELETE FROM app_device_tokens WHERE token_hash = ?", [await sha256Hex(token)]);
}

/** Révocation de tous les appareils d'un compte (changement de mot de passe). */
export async function revokeDeviceTokensOfUser(userId: string): Promise<void> {
  await ensureAppAuthSchema();
  await write("DELETE FROM app_device_tokens WHERE user_id = ?", [userId]);
}
