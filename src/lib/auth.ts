import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb, id } from "./db";
import { blindIndex, decryptField, encryptField, normalizeEmail, passwordPepperKey } from "./crypto";
import type { Role } from "@/domain/types";

export const SESSION_COOKIE = "cbab_session";
const SESSION_DAYS = 30;
/**
 * WebCrypto de Cloudflare Workers refuse PBKDF2 au-delà de 100 000 itérations
 * (« iteration counts above 100000 are not supported »). On compense par un
 * poivrage HMAC côté serveur : sans la clé de l'application, une base volée ne
 * permet pas de tester des mots de passe hors ligne.
 */
const ITERATIONS = 100_000;
const HASH_VERSION = "pbkdf2p$1";

/* -------------------------------------------------------------------------- */
/*                                   Encodage                                 */
/* -------------------------------------------------------------------------- */

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function randomToken(): string {
  return toBase64(crypto.getRandomValues(new Uint8Array(32)));
}

/* -------------------------------------------------------------------------- */
/*                              Mots de passe                                 */
/* -------------------------------------------------------------------------- */

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as unknown as BufferSource, iterations },
    key,
    256,
  );
  return new Uint8Array(bits);
}

async function pepper(bytes: Uint8Array): Promise<Uint8Array> {
  const signature = await crypto.subtle.sign(
    "HMAC",
    await passwordPepperKey(),
    bytes as unknown as BufferSource,
  );
  return new Uint8Array(signature);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const derived = await pepper(await derive(password, salt, ITERATIONS));
  return `${HASH_VERSION}$${ITERATIONS}$${toBase64(salt)}$${toBase64(derived)}`;
}

/**
 * Hachage factice, identique en coût à un vrai, pour que l'absence de compte
 * ne se distingue pas par le temps de réponse (énumération d'utilisateurs).
 */
let timingDummy: Promise<string> | null = null;
function dummyHash(): Promise<string> {
  timingDummy ??= hashPassword("compte-inexistant-egalisation-du-temps");
  return timingDummy;
}

export async function verifyPassword(stored: string, password: string): Promise<boolean> {
  const parts = stored.split("$");
  // Format courant : pbkdf2p$1$<itérations>$<sel>$<HMAC(PBKDF2)>.
  // Format historique (jeu de développement) : pbkdf2$<itérations>$<sel>$<hash>.
  const peppered = parts.length === 5 && parts[0] === "pbkdf2p" && parts[1] === "1";
  const legacy = parts.length === 4 && parts[0] === "pbkdf2";
  if (!peppered && !legacy) return false;
  const iterations = Number(parts[peppered ? 2 : 1]);
  if (!Number.isFinite(iterations) || iterations < 10_000) return false;
  const salt = fromBase64(parts[peppered ? 3 : 2] ?? "");
  const expected = fromBase64(parts[peppered ? 4 : 3] ?? "");
  let candidate: Uint8Array;
  try {
    const derived = await derive(password, salt, iterations);
    candidate = peppered ? await pepper(derived) : derived;
  } catch {
    // Un hash hérité à plus de 100 000 itérations ne peut pas être vérifié par
    // WebCrypto dans Workers : on refuse proprement plutôt que de planter.
    return false;
  }
  if (candidate.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < candidate.length; index += 1) {
    difference |= (candidate[index] ?? 0) ^ (expected[index] ?? 0);
  }
  return difference === 0;
}

export async function setPassword(userId: string, email: string, password: string): Promise<void> {
  const hash = await hashPassword(password);
  const now = Date.now();
  // L'e-mail n'est jamais stocké en clair : l'identité pointe l'index aveugle et
  // la colonne `email` garde l'enveloppe chiffrée (docs/SECURITY.md).
  const normalized = normalizeEmail(email);
  const subject = await blindIndex(normalized);
  const storedEmail = await encryptField(normalized);
  const existing = await getDb()
    .prepare("SELECT id FROM auth_identities WHERE provider = 'password' AND subject = ?")
    .bind(subject)
    .first<{ id: string }>();
  if (existing) {
    await getDb()
      .prepare("UPDATE auth_identities SET user_id = ?, secret_hash = ?, email = ?, last_used_at = ? WHERE id = ?")
      .bind(userId, hash, storedEmail, now, existing.id)
      .run();
  } else {
    await getDb()
      .prepare(
        "INSERT INTO auth_identities (id, user_id, provider, subject, email, secret_hash, created_at) VALUES (?, ?, 'password', ?, ?, ?, ?)",
      )
      .bind(id("aid"), userId, subject, storedEmail, hash, now)
      .run();
  }
}

/** Vérifie un couple e-mail / mot de passe et renvoie l'identifiant du compte. */
export async function authenticate(email: string, password: string): Promise<string | null> {
  const identity = await getDb()
    .prepare(
      "SELECT user_id, secret_hash FROM auth_identities WHERE provider = 'password' AND subject = ?",
    )
    .bind(await blindIndex(normalizeEmail(email)))
    .first<{ user_id: string; secret_hash: string | null }>();
  if (!identity?.secret_hash) {
    await verifyPassword(await dummyHash(), password);
    return null;
  }
  const valid = await verifyPassword(identity.secret_hash, password);
  return valid ? identity.user_id : null;
}

/** Le compte possède-t-il un accès par mot de passe ? */
export async function hasPasswordIdentity(userId: string): Promise<boolean> {
  const found = await getDb()
    .prepare("SELECT 1 AS ok FROM auth_identities WHERE user_id = ? AND provider = 'password' LIMIT 1")
    .bind(userId)
    .first<{ ok: number }>();
  return Boolean(found);
}

/** Contrôle de l'ancien mot de passe avant un changement. */
export async function verifyCurrentPassword(userId: string, password: string): Promise<boolean> {
  const identity = await getDb()
    .prepare("SELECT secret_hash FROM auth_identities WHERE user_id = ? AND provider = 'password' LIMIT 1")
    .bind(userId)
    .first<{ secret_hash: string | null }>();
  if (!identity?.secret_hash) return false;
  return verifyPassword(identity.secret_hash, password);
}

/** Révoque les autres sessions du compte après un changement de mot de passe. */
export async function revokeOtherSessions(userId: string): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  const currentHash = token ? await sha256Hex(token) : null;
  await getDb()
    .prepare("DELETE FROM sessions WHERE user_id = ? AND (? IS NULL OR token_hash <> ?)")
    .bind(userId, currentHash, currentHash)
    .run();
}

/* -------------------------------------------------------------------------- */
/*                                  Sessions                                  */
/* -------------------------------------------------------------------------- */

export const SESSION_MAX_AGE = SESSION_DAYS * 86_400;

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  };
}

/** Crée la session et pose le cookie ; renvoie le jeton pour les route handlers. */
export async function createSession(userId: string, userAgent?: string | null): Promise<string> {
  const token = randomToken();
  const hash = await sha256Hex(token);
  const now = Date.now();
  const expiresAt = now + SESSION_DAYS * 86_400_000;
  await getDb()
    .prepare(
      "INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at, last_used_at, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(id("ses"), userId, hash, now, expiresAt, now, userAgent ?? null)
    .run();
  const store = await cookies();
  store.set(SESSION_COOKIE, token, sessionCookieOptions());
  return token;
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    await getDb().prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256Hex(token)).run();
  }
  store.delete(SESSION_COOKIE);
}

export type Viewer = {
  id: string;
  email: string;
  name: string;
  alias: string | null;
  phone: string | null;
  gender: string | null;
  role: Role;
  clubId: string | null;
  clubName: string | null;
  level: string | null;
  licence: string | null;
  weightEstimate: number | null;
  mustChangePassword: boolean;
  /** Le compte est relié à Google, Apple ou Freebuff (et non à un mot de passe). */
  externalIdentity: boolean;
};

type ViewerRow = {
  id: string;
  email: string;
  name: string;
  alias: string | null;
  phone: string | null;
  gender: string | null;
  role: Role;
  club_id: string | null;
  club_name: string | null;
  level: string | null;
  licence: string | null;
  weight_estimate: number | null;
  must_change_password: number;
  external_identity: number;
};

export const getViewer = cache(async (): Promise<Viewer | null> => {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const hash = await sha256Hex(token);
  const found = await getDb()
    .prepare(
      `SELECT u.id, u.email, u.name, u.alias, u.phone, u.gender, u.role, u.club_id, c.name AS club_name,
              u.level, u.licence, u.weight_estimate, u.must_change_password,
              EXISTS(SELECT 1 FROM auth_identities ai
                      WHERE ai.user_id = u.id AND ai.provider <> 'password') AS external_identity
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         LEFT JOIN clubs c ON c.id = u.club_id
        WHERE s.token_hash = ? AND s.expires_at > ? AND u.deleted_at IS NULL`,
    )
    .bind(hash, Date.now())
    .first<ViewerRow>();
  if (!found) return null;
  return {
    id: found.id,
    email: (await decryptField(found.email)) ?? "",
    name: found.name,
    alias: found.alias,
    phone: await decryptField(found.phone),
    gender: found.gender,
    role: found.role,
    clubId: found.club_id,
    clubName: found.club_name,
    level: found.level,
    licence: found.licence,
    weightEstimate: found.weight_estimate,
    mustChangePassword: found.must_change_password === 1,
    externalIdentity: found.external_identity === 1,
  };
});

/**
 * Un compte venu de Google, Apple ou Freebuff n'a pas de profil sportif :
 * on le lui demande à la première connexion, avant qu'il puisse s'inscrire ou
 * jouer, sinon les tirages ne peuvent pas équilibrer les paires.
 */
export function needsProfileSetup(viewer: Viewer): boolean {
  const complete =
    Boolean(viewer.alias) &&
    (viewer.gender === "female" || viewer.gender === "male") &&
    (Boolean(viewer.level) || viewer.weightEstimate !== null);
  if (complete) return false;
  // `externalIdentity` vient de la requête de session : pas d'aller-retour en
  // plus à chaque page.
  return viewer.externalIdentity;
}

export async function requireViewer(): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) redirect("/connexion");
  return viewer;
}

export async function requireStaff(): Promise<Viewer> {
  const viewer = await requireViewer();
  if (viewer.role === "player") redirect("/accueil");
  return viewer;
}

/* -------------------------------------------------------------------------- */
/*                        Comptes issus d'un fournisseur                      */
/* -------------------------------------------------------------------------- */

/**
 * Retrouve ou crée le compte correspondant à une identité externe (Google,
 * Apple, Freebuff). Un e-mail vérifié par le fournisseur rattache l'identité à
 * un compte existant plutôt que de créer un doublon.
 */
export async function viewerFromIdentity(input: {
  provider: "google" | "apple" | "freebuff";
  subject: string;
  email: string;
  name: string;
}): Promise<string> {
  const db = getDb();
  const email = normalizeEmail(input.email);
  const emailIndex = await blindIndex(email);
  const storedEmail = await encryptField(email);
  const now = Date.now();

  const identity = await db
    .prepare("SELECT user_id FROM auth_identities WHERE provider = ? AND subject = ?")
    .bind(input.provider, input.subject)
    .first<{ user_id: string }>();
  if (identity) {
    await db
      .prepare("UPDATE auth_identities SET last_used_at = ? WHERE provider = ? AND subject = ?")
      .bind(now, input.provider, input.subject)
      .run();
    return identity.user_id;
  }

  let userId: string | null = null;
  const existing = await db
    .prepare("SELECT id FROM users WHERE email_index = ? AND deleted_at IS NULL")
    .bind(emailIndex)
    .first<{ id: string }>();
  if (existing) {
    userId = existing.id;
  } else {
    const club = await db.prepare("SELECT id FROM clubs ORDER BY created_at LIMIT 1").first<{ id: string }>();
    userId = id("usr");
    await db
      .prepare(
        `INSERT INTO users (id, email, email_index, name, club_id, role, created_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, 'player', ?, ?)`,
      )
      .bind(userId, storedEmail, emailIndex, input.name || email, club?.id ?? null, now, now)
      .run();
  }

  await db
    .prepare(
      "INSERT INTO auth_identities (id, user_id, provider, subject, email, created_at, last_used_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(id("aid"), userId, input.provider, input.subject, storedEmail, now, now)
    .run();

  return userId;
}
