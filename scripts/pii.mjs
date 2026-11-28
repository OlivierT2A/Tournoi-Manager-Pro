/**
 * Chiffrement applicatif côté Node (seed et scripts de maintenance).
 *
 * Le format est strictement le même que `src/lib/crypto.ts` :
 *   - AES-256-GCM, AAD `cbab-pii`, IV aléatoire de 12 octets ;
 *   - sous-clés HKDF-SHA256 (sel `cbab-tournois-v2/pii`) ;
 *   - enveloppe `enc.v1.<version>.<iv>.<chiffré>` en base64url ;
 *   - index aveugle HMAC-SHA256 `idx.v1.<hex>`.
 *
 * La clé vient de `DATA_ENCRYPTION_KEY` (environnement) ou de `.dev.vars`, que
 * Wrangler lit aussi pour l'application. Voir docs/SECURITY.md.
 */

import { createCipheriv, createDecipheriv, createHmac, hkdfSync, pbkdf2Sync, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ENVELOPE_PREFIX = "enc.v1.";
const INDEX_PREFIX = "idx.v1.";
const HKDF_SALT = "cbab-tournois-v2/pii";
const AAD = "cbab-pii";
const KEY_BYTES = 32;
const IV_BYTES = 12;

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

let devVarsCache = null;

function readDevVars() {
  if (devVarsCache) return devVarsCache;
  devVarsCache = {};
  const file = resolve(projectRoot, ".dev.vars");
  if (!existsSync(file)) return devVarsCache;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator < 1) continue;
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    devVarsCache[key] = value;
  }
  return devVarsCache;
}

function envValue(name) {
  if (process.env[name]) return process.env[name];
  return readDevVars()[name];
}

function parseKeyEntry(raw) {
  const separator = raw.indexOf(":");
  let version = "v1";
  let material = raw;
  if (separator > 0) {
    const head = raw.slice(0, separator);
    if (/^v\d+$/.test(head)) {
      version = head;
      material = raw.slice(separator + 1);
    }
  }
  const bytes = Buffer.from(material.trim(), "base64url");
  if (bytes.length !== KEY_BYTES) {
    throw new Error(
      `DATA_ENCRYPTION_KEY invalide : ${bytes.length} octet(s) au lieu de ${KEY_BYTES}.`,
    );
  }
  return { version, bytes };
}

let ringCache = null;

export function getKeyring() {
  const current = envValue("DATA_ENCRYPTION_KEY");
  const previous = envValue("DATA_ENCRYPTION_KEY_PREVIOUS") ?? "";
  if (ringCache && ringCache.signature === `${current ?? ""}|${previous}`) return ringCache.ring;
  if (!current) {
    throw new Error(
      "DATA_ENCRYPTION_KEY absente. Générez-la avec `npm run key:generate` (écrite dans .dev.vars) " +
        "ou définissez-la dans l'environnement. Voir docs/SECURITY.md.",
    );
  }
  const currentEntry = parseKeyEntry(current);
  const all = new Map([[currentEntry.version, currentEntry]]);
  for (const raw of previous.split(",")) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const entry = parseKeyEntry(trimmed);
    if (!all.has(entry.version)) all.set(entry.version, entry);
  }
  ringCache = { signature: `${current}|${previous}`, ring: { current: currentEntry, all } };
  return ringCache.ring;
}

function subkey(entry, info) {
  return Buffer.from(hkdfSync("sha256", entry.bytes, Buffer.from(HKDF_SALT), Buffer.from(info), 32));
}

export function isEncrypted(value) {
  return typeof value === "string" && value.startsWith(ENVELOPE_PREFIX);
}

export function isBlindIndex(value) {
  return typeof value === "string" && value.startsWith(INDEX_PREFIX);
}

/**
 * Hachage de mot de passe des scripts : même format que l'application
 * (`pbkdf2p$1$…`), avec le plafond Workers de 100 000 itérations et le poivrage
 * HMAC. Les valeurs créées par le seed restent donc utilisables en production.
 */
export function hashPasswordValue(password, iterations = 100_000) {
  const entry = getKeyring().current;
  const salt = randomBytes(16);
  const derived = pbkdf2Sync(String(password), salt, iterations, 32, "sha256");
  const tag = createHmac("sha256", subkey(entry, "password-pepper")).update(derived).digest();
  return `pbkdf2p$1$${iterations}$${salt.toString("base64url")}$${tag.toString("base64url")}`;
}

export function normalizeEmail(email) {
  return String(email ?? "").trim().toLowerCase();
}

export function encryptField(value) {
  if (value === null || value === undefined || value === "") return null;
  if (isEncrypted(value)) return value;
  const entry = getKeyring().current;
  const key = subkey(entry, "aes-256-gcm");
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(AAD));
  const ciphertext = Buffer.concat([cipher.update(String(value), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENVELOPE_PREFIX}${entry.version}.${iv.toString("base64url")}.${Buffer.concat([ciphertext, tag]).toString("base64url")}`;
}

export function decryptField(value) {
  if (value === null || value === undefined || value === "") return null;
  if (!isEncrypted(value)) return value;
  const parts = value.slice(ENVELOPE_PREFIX.length).split(".");
  if (parts.length !== 3) throw new Error("Valeur chiffrée illisible.");
  const [version, ivPart, cipherPart] = parts;
  const entry = getKeyring().all.get(version);
  if (!entry) throw new Error(`Clé de chiffrement « ${version} » introuvable.`);
  const payload = Buffer.from(cipherPart, "base64url");
  const tag = payload.subarray(payload.length - 16);
  const body = payload.subarray(0, payload.length - 16);
  const decipher = createDecipheriv("aes-256-gcm", subkey(entry, "aes-256-gcm"), Buffer.from(ivPart, "base64url"));
  decipher.setAAD(Buffer.from(AAD));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
}

export function blindIndex(value) {
  const entry = getKeyring().current;
  const digest = createHmac("sha256", subkey(entry, "index-hmac-sha256"))
    .update(normalizeEmail(value))
    .digest("hex");
  return `${INDEX_PREFIX}${digest}`;
}

export function sqlValue(value) {
  if (value === null || value === undefined) return "NULL";
  return `'${String(value).replace(/'/g, "''")}'`;
}

/**
 * Fichier wrangler utilisé par `next dev` : celui généré par Freebuff Sites
 * quand il existe, sinon celui du dépôt. Les scripts de base doivent viser la
 * même base locale que l'application.
 */
export const d1ConfigFile = existsSync(resolve(projectRoot, "freebuff.wrangler.jsonc"))
  ? "freebuff.wrangler.jsonc"
  : "wrangler.jsonc";

export { projectRoot };
