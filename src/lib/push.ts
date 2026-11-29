import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getDb, id, rows, write } from "./db";

/**
 * Notifications push natives (Android, via Firebase Cloud Messaging).
 *
 * La coque Capacitor charge le site déployé : le Web Push de la PWA n'y existe
 * pas (WebView Android), il faut donc du FCM natif. Ce module :
 *
 *   1. enregistre le jeton FCM de l'appareil dans `push_tokens` ;
 *   2. envoie les messages avec l'API HTTP v1 de FCM, authentifiée par le compte
 *      de service rangé dans le secret `FCM_SERVICE_ACCOUNT` (JSON) ;
 *   3. ne casse jamais l'action métier : sans configuration, le statut est
 *      `skipped` et la notification in-app reste la source de vérité.
 *
 * Voir `docs/ANDROID.md` pour les étapes côté Firebase.
 */

type ServiceAccount = {
  project_id?: string;
  client_email?: string;
  private_key?: string;
  token_uri?: string;
};

export type PushOutcome = "sent" | "partial" | "skipped" | "failed";

type PushPayload = {
  title: string;
  body: string;
  /** Chemin ouvert quand le joueur touche la notification. */
  url?: string;
};

const TOKEN_TTL_MS = 50 * 60_000;
const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";

let accessTokenCache: { token: string; expiresAt: number } | null = null;
let schemaReady = false;

/* -------------------------------------------------------------------------- */
/*                                Environnement                               */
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

function serviceAccount(): ServiceAccount | null {
  const raw = envValue("FCM_SERVICE_ACCOUNT");
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as ServiceAccount;
    if (!parsed.project_id || !parsed.client_email || !parsed.private_key) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** Vrai quand le serveur peut réellement pousser un message. */
export function pushConfigured(): boolean {
  return serviceAccount() !== null;
}

/* -------------------------------------------------------------------------- */
/*                                 Schéma                                     */
/* -------------------------------------------------------------------------- */

/**
 * `push_tokens` naît à la demande : le schéma hébergé n'est pas joignable
 * depuis la session de développement, comme pour le mode Défi.
 */
export async function ensurePushSchema(): Promise<void> {
  if (schemaReady) return;
  const db = getDb();
  await db.exec(`
    CREATE TABLE IF NOT EXISTS push_tokens (
      id         TEXT PRIMARY KEY,
      user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token      TEXT NOT NULL,
      platform   TEXT NOT NULL DEFAULT 'android',
      enabled    INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS push_tokens_token ON push_tokens (token);
    CREATE INDEX IF NOT EXISTS push_tokens_user ON push_tokens (user_id, enabled);
  `);
  schemaReady = true;
}

/* -------------------------------------------------------------------------- */
/*                              Jetons d'appareil                             */
/* -------------------------------------------------------------------------- */

export async function registerPushToken(
  userId: string,
  token: string,
  platform: string,
): Promise<void> {
  await ensurePushSchema();
  const clean = token.trim();
  if (clean.length < 20 || clean.length > 4096) return;
  const cleanPlatform = ["android", "ios", "web"].includes(platform) ? platform : "android";
  const now = Date.now();
  await write(
    `INSERT INTO push_tokens (id, user_id, token, platform, enabled, created_at, updated_at)
     VALUES (?, ?, ?, ?, 1, ?, ?)
     ON CONFLICT(token) DO UPDATE SET
       user_id = excluded.user_id,
       platform = excluded.platform,
       enabled = 1,
       updated_at = excluded.updated_at`,
    [id("ptk"), userId, clean, cleanPlatform, now, now],
  );
}

export async function removePushToken(token: string): Promise<void> {
  await ensurePushSchema();
  await write("DELETE FROM push_tokens WHERE token = ?", [token.trim()]);
}

async function tokensFor(userIds: string[]): Promise<{ token: string }[]> {
  if (userIds.length === 0) return [];
  const placeholders = userIds.map(() => "?").join(", ");
  return rows<{ token: string }>(
    `SELECT token FROM push_tokens WHERE enabled = 1 AND user_id IN (${placeholders})`,
    userIds,
  );
}

/* -------------------------------------------------------------------------- */
/*                              Authentification FCM                          */
/* -------------------------------------------------------------------------- */

function toBase64Url(input: Uint8Array | string): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToBytes(pem: string): Uint8Array {
  const body = pem
    .replace(/-----BEGIN [^-]+-----/g, "")
    .replace(/-----END [^-]+-----/g, "")
    .replace(/\s+/g, "");
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/** Jeton OAuth2 échangé contre une assertion JWT signée RS256 (compte de service). */
async function fcmAccessToken(account: ServiceAccount): Promise<string | null> {
  if (accessTokenCache && accessTokenCache.expiresAt > Date.now()) return accessTokenCache.token;

  const now = Math.floor(Date.now() / 1000);
  const header = toBase64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = toBase64Url(
    JSON.stringify({
      iss: account.client_email,
      scope: FCM_SCOPE,
      aud: account.token_uri ?? "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }),
  );
  const unsigned = `${header}.${claims}`;

  try {
    const key = await crypto.subtle.importKey(
      "pkcs8",
      pemToBytes(account.private_key ?? "") as unknown as BufferSource,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const signature = new Uint8Array(
      await crypto.subtle.sign(
        "RSASSA-PKCS1-v1_5",
        key,
        new TextEncoder().encode(unsigned) as unknown as BufferSource,
      ),
    );
    const assertion = `${unsigned}.${toBase64Url(signature)}`;

    const response = await fetch(account.token_uri ?? "https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }).toString(),
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as { access_token?: string; expires_in?: number };
    if (!payload.access_token) return null;
    const ttl = Math.min((payload.expires_in ?? 3600) * 1000, TOKEN_TTL_MS);
    accessTokenCache = { token: payload.access_token, expiresAt: Date.now() + ttl };
    return payload.access_token;
  } catch {
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/*                                  Envoi                                     */
/* -------------------------------------------------------------------------- */

async function sendToToken(
  account: ServiceAccount,
  accessToken: string,
  token: string,
  payload: PushPayload,
): Promise<"ok" | "gone" | "error"> {
  const message = {
    message: {
      token,
      notification: { title: payload.title, body: payload.body },
      data: payload.url ? { url: payload.url } : undefined,
      android: {
        priority: "high",
        notification: {
          channel_id: "cbab_tournois",
          sound: "default",
        },
      },
    },
  };

  try {
    const response = await fetch(
      `https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${accessToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(message),
      },
    );
    if (response.ok) return "ok";
    const text = await response.text();
    if (response.status === 404 || text.includes("UNREGISTERED")) return "gone";
    return "error";
  } catch {
    return "error";
  }
}

/**
 * Pousse une notification aux appareils des utilisateurs donnés.
 *
 * Ne lève jamais : l'appelant écrit de toute façon la notification in-app, qui
 * reste consultable dans la cloche même si le push échoue.
 */
export async function sendPushToUsers(
  userIds: string[],
  payload: PushPayload,
): Promise<PushOutcome> {
  const unique = [...new Set(userIds)].filter(Boolean);
  if (unique.length === 0) return "skipped";
  const account = serviceAccount();
  if (!account) return "skipped";

  try {
    await ensurePushSchema();
    const devices = await tokensFor(unique);
    if (devices.length === 0) return "skipped";

    const accessToken = await fcmAccessToken(account);
    if (!accessToken) return "failed";

    let sent = 0;
    let failed = 0;
    const gone: string[] = [];
    // Lots de 8 : une annonce peut viser tout un tournoi sans sérialiser l'envoi.
    for (let index = 0; index < devices.length; index += 8) {
      const chunk = devices.slice(index, index + 8);
      const results = await Promise.all(
        chunk.map((device) => sendToToken(account, accessToken, device.token, payload)),
      );
      results.forEach((result, position) => {
        if (result === "ok") sent += 1;
        else if (result === "gone") gone.push(chunk[position]?.token ?? "");
        else failed += 1;
      });
    }
    const stale = gone.filter(Boolean);
    if (stale.length > 0) {
      await Promise.all(stale.map((token) => write("DELETE FROM push_tokens WHERE token = ?", [token])));
    }
    if (sent === 0) return "failed";
    return failed > 0 ? "partial" : "sent";
  } catch {
    return "failed";
  }
}

/** Statut à ranger dans `notifications.push_status` (contrainte CHECK existante). */
export function pushStatusOf(outcome: PushOutcome): "sent" | "skipped" | "failed" {
  if (outcome === "sent" || outcome === "partial") return "sent";
  if (outcome === "failed") return "failed";
  return "skipped";
}
