import { getCloudflareContext } from "@opennextjs/cloudflare";

/**
 * Chiffrement applicatif des données personnelles.
 *
 * Cloudflare D1 chiffre déjà les objets au repos (AES-256-GCM, clés gérées par
 * Cloudflare), mais ce chiffrement est transparent pour la base : un export, une
 * sauvegarde ou un accès à la base rend les valeurs en clair. Cette couche ajoute
 * un chiffrement d'enveloppe dont la clé ne vit **que** dans le Worker :
 *
 *   - AES-256-GCM, une clé par version, IV aléatoire de 12 octets ;
 *   - sous-clés dérivées par HKDF-SHA256 (`cbab-tournois-v2/pii`) ;
 *   - format `enc.v1.<version>.<iv>.<chiffré>` (base64url) ;
 *   - index aveugle HMAC-SHA256 pour les colonnes qu'on doit retrouver par
 *     égalité (l'e-mail de connexion), format `idx.v1.<hex>`.
 *
 * Voir `docs/SECURITY.md` pour le périmètre exact et la rotation des clés.
 */

const ENVELOPE_PREFIX = "enc.v1.";
const INDEX_PREFIX = "idx.v1.";
const HKDF_SALT = "cbab-tournois-v2/pii";
const AAD = "cbab-pii";
const KEY_BYTES = 32;
const IV_BYTES = 12;

type KeyEntry = { version: string; bytes: Uint8Array };
type Keyring = { current: KeyEntry; all: Map<string, KeyEntry> };

let ringCache: { signature: string; ring: Keyring } | null = null;
const subkeyCache = new Map<string, Uint8Array>();
let warnedPlaintext = false;

/* -------------------------------------------------------------------------- */
/*                            Environnement et clés                           */
/* -------------------------------------------------------------------------- */

function envValue(name: string): string | undefined {
  const fromProcess = process.env[name];
  if (fromProcess) return fromProcess;
  try {
    const context = getCloudflareContext();
    const value = (context.env as Record<string, unknown>)[name];
    return typeof value === "string" && value.length > 0 ? value : undefined;
  } catch {
    return undefined;
  }
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function parseKeyEntry(raw: string): KeyEntry {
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
  const bytes = fromBase64Url(material.trim());
  if (bytes.length !== KEY_BYTES) {
    throw new Error(
      `DATA_ENCRYPTION_KEY invalide : ${bytes.length} octet(s) au lieu de ${KEY_BYTES}. ` +
        "Générez la clé avec `npm run key:generate`.",
    );
  }
  return { version, bytes };
}

function getKeyring(): Keyring {
  const current = envValue("DATA_ENCRYPTION_KEY");
  const previous = envValue("DATA_ENCRYPTION_KEY_PREVIOUS") ?? "";
  const signature = `${current ?? ""}|${previous}`;
  if (ringCache?.signature === signature) return ringCache.ring;

  if (!current) {
    throw new Error(
      "DATA_ENCRYPTION_KEY absente : les données personnelles chiffrées ne peuvent pas être lues. " +
        "Définissez la clé dans .dev.vars (développement) ou dans les secrets Sites (production). " +
        "Voir docs/SECURITY.md.",
    );
  }

  const currentEntry = parseKeyEntry(current);
  const all = new Map<string, KeyEntry>([[currentEntry.version, currentEntry]]);
  for (const raw of previous.split(",")) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const entry = parseKeyEntry(trimmed);
    if (!all.has(entry.version)) all.set(entry.version, entry);
  }
  const ring: Keyring = { current: currentEntry, all };
  ringCache = { signature, ring };
  return ring;
}

function encode(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

/** Sous-clé HKDF d'une version de clé, mise en cache pour la durée du processus. */
async function subkeyBytes(entry: KeyEntry, info: string): Promise<Uint8Array> {
  const cacheKey = `${entry.version}:${info}`;
  const cached = subkeyCache.get(cacheKey);
  if (cached) return cached;

  const master = await crypto.subtle.importKey(
    "raw",
    entry.bytes as unknown as BufferSource,
    "HKDF",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: encode(HKDF_SALT) as unknown as BufferSource,
      info: encode(info) as unknown as BufferSource,
    },
    master,
    256,
  );
  const derived = new Uint8Array(bits);
  subkeyCache.set(cacheKey, derived);
  return derived;
}

async function aesKey(entry: KeyEntry): Promise<CryptoKey> {
  const bytes = await subkeyBytes(entry, "aes-256-gcm");
  return crypto.subtle.importKey("raw", bytes as unknown as BufferSource, { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}

async function indexKey(entry: KeyEntry): Promise<CryptoKey> {
  const bytes = await subkeyBytes(entry, "index-hmac-sha256");
  return crypto.subtle.importKey(
    "raw",
    bytes as unknown as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
}

/* -------------------------------------------------------------------------- */
/*                                  Chiffrement                               */
/* -------------------------------------------------------------------------- */

export function isEncrypted(value: unknown): boolean {
  return typeof value === "string" && value.startsWith(ENVELOPE_PREFIX);
}

export function piiKeyConfigured(): boolean {
  return Boolean(envValue("DATA_ENCRYPTION_KEY"));
}

/** Chiffre une valeur ; `null` et la chaîne vide restent inchangés. */
export async function encryptField(value: string | null | undefined): Promise<string | null> {
  if (value === null || value === undefined || value === "") return null;
  if (isEncrypted(value)) return value;

  const entry = getKeyring().current;
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as unknown as BufferSource, additionalData: encode(AAD) as unknown as BufferSource },
    await aesKey(entry),
    encode(value) as unknown as BufferSource,
  );
  return `${ENVELOPE_PREFIX}${entry.version}.${toBase64Url(iv)}.${toBase64Url(new Uint8Array(ciphertext))}`;
}

/**
 * Déchiffre une valeur. Une valeur non chiffrée est renvoyée telle quelle (lignes
 * antérieures à la migration) sauf si `PII_STRICT=1`, qui fait échouer la lecture.
 */
export async function decryptField(value: string | null | undefined): Promise<string | null> {
  if (value === null || value === undefined || value === "") return null;
  if (!isEncrypted(value)) {
    if (envValue("PII_STRICT") === "1") {
      throw new Error("Valeur personnelle en clair détectée : exécutez `npm run db:encrypt`.");
    }
    if (!warnedPlaintext) {
      warnedPlaintext = true;
      console.warn(
        "[cbab] Une valeur personnelle non chiffrée a été lue. Exécutez `npm run db:encrypt` pour la migrer.",
      );
    }
    return value;
  }

  const parts = value.slice(ENVELOPE_PREFIX.length).split(".");
  if (parts.length !== 3) throw new Error("Valeur chiffrée illisible (format d'enveloppe inattendu).");
  const [version, ivPart, cipherPart] = parts as [string, string, string];
  const entry = getKeyring().all.get(version);
  if (!entry) {
    throw new Error(
      `Clé de chiffrement « ${version} » introuvable. Ajoutez-la à DATA_ENCRYPTION_KEY_PREVIOUS le temps de la rotation.`,
    );
  }
  const plaintext = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: fromBase64Url(ivPart) as unknown as BufferSource,
      additionalData: encode(AAD) as unknown as BufferSource,
    },
    await aesKey(entry),
    fromBase64Url(cipherPart) as unknown as BufferSource,
  );
  return new TextDecoder().decode(plaintext);
}

/**
 * Index aveugle : HMAC-SHA256 déterministe, utilisable dans une colonne unique ou
 * une clause `WHERE ... = ?` sans révéler la valeur.
 */
export async function blindIndex(value: string): Promise<string> {
  const normalized = value.trim().toLowerCase();
  const entry = getKeyring().current;
  const signature = await crypto.subtle.sign("HMAC", await indexKey(entry), encode(normalized) as unknown as BufferSource);
  const hex = [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${INDEX_PREFIX}${hex}`;
}

/**
 * Clé de poivrage des mots de passe (HMAC-SHA256), dérivée de la même clé
 * maîtresse que le chiffrement. Elle ne quitte jamais le Worker : une base
 * volée sans ce secret ne permet pas de vérifier des mots de passe hors ligne.
 */
export async function passwordPepperKey(): Promise<CryptoKey> {
  const bytes = await subkeyBytes(getKeyring().current, "password-pepper");
  return crypto.subtle.importKey(
    "raw",
    bytes as unknown as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
}

/** Normalise un e-mail avant chiffrement et indexation. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
