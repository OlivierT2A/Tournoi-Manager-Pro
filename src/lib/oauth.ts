/**
 * Google et Apple en OAuth « code + PKCE ». Les identifiants viennent de
 * l'environnement : sans eux, les boutons correspondants ne s'affichent pas et
 * l'application reste utilisable avec un mot de passe.
 */

export type OAuthProvider = "google" | "apple";

export type OAuthIdentity = { subject: string; email: string; name: string };

const GOOGLE_AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const APPLE_AUTHORIZE = "https://appleid.apple.com/auth/authorize";
const APPLE_TOKEN = "https://appleid.apple.com/auth/token";

export function googleClientId(): string | null {
  return process.env.GOOGLE_CLIENT_ID ?? null;
}

export function googleClientSecret(): string | null {
  return process.env.GOOGLE_CLIENT_SECRET ?? null;
}

export function appleClientId(): string | null {
  return process.env.APPLE_CLIENT_ID ?? null;
}

function applePrivateKey(): string | null {
  const key = process.env.APPLE_PRIVATE_KEY;
  return key ? key.replace(/\\n/g, "\n") : null;
}

export function isProviderEnabled(provider: OAuthProvider): boolean {
  if (provider === "google") return Boolean(googleClientId() && googleClientSecret());
  return Boolean(appleClientId() && applePrivateKey() && process.env.APPLE_TEAM_ID && process.env.APPLE_KEY_ID);
}

export function enabledProviders(): OAuthProvider[] {
  const providers: OAuthProvider[] = [];
  if (isProviderEnabled("google")) providers.push("google");
  if (isProviderEnabled("apple")) providers.push("apple");
  return providers;
}

/* -------------------------------------------------------------------------- */
/*                                    PKCE                                    */
/* -------------------------------------------------------------------------- */

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function createVerifier(): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function createChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

/* -------------------------------------------------------------------------- */
/*                              Jeton Apple (ES256)                           */
/* -------------------------------------------------------------------------- */

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const body = pem
    .replace(/-----BEGIN PRIVATE KEY-----/, "")
    .replace(/-----END PRIVATE KEY-----/, "")
    .replace(/\s+/g, "");
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes.buffer;
}

export async function appleClientSecret(): Promise<string | null> {
  const clientId = appleClientId();
  const teamId = process.env.APPLE_TEAM_ID;
  const keyId = process.env.APPLE_KEY_ID;
  const privateKey = applePrivateKey();
  if (!clientId || !teamId || !keyId || !privateKey) return null;

  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "ES256", kid: keyId };
  const payload = {
    iss: teamId,
    iat: now,
    exp: now + 60 * 60 * 24 * 180,
    aud: "https://appleid.apple.com",
    sub: clientId,
  };
  const encode = (value: object) => base64Url(new TextEncoder().encode(JSON.stringify(value)));
  const unsigned = `${encode(header)}.${encode(payload)}`;

  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(privateKey),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(unsigned),
  );
  return `${unsigned}.${base64Url(new Uint8Array(signature))}`;
}

/* -------------------------------------------------------------------------- */
/*                              URLs et échanges                              */
/* -------------------------------------------------------------------------- */

export async function authorizeUrl(
  provider: OAuthProvider,
  redirectUri: string,
  state: string,
  challenge: string,
): Promise<string | null> {
  if (!isProviderEnabled(provider)) return null;
  const params = new URLSearchParams({
    client_id: provider === "google" ? (googleClientId() ?? "") : (appleClientId() ?? ""),
    redirect_uri: redirectUri,
    response_type: "code",
    scope: provider === "google" ? "openid email profile" : "name email",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  if (provider === "google") {
    params.set("prompt", "select_account");
    params.set("access_type", "online");
    return `${GOOGLE_AUTHORIZE}?${params.toString()}`;
  }
  params.set("response_mode", "form_post");
  return `${APPLE_AUTHORIZE}?${params.toString()}`;
}

/**
 * Contrôle des revendications de l'`id_token`. La signature n'est pas revérifiée
 * ici : le jeton est reçu directement du endpoint de jeton du fournisseur, sur
 * TLS, en échange du code — c'est le canal authentifié recommandé par Google et
 * Apple. En revanche `iss`, `aud`, `exp` et surtout `email_verified` sont
 * impératifs : sans ce dernier, une adresse non vérifiée pourrait être rattachée
 * au compte existant qui la porte (prise de contrôle).
 */
function claimsAreTrusted(provider: OAuthProvider, claims: Record<string, unknown>): boolean {
  const now = Math.floor(Date.now() / 1000);
  const exp = Number(claims.exp);
  if (!Number.isFinite(exp) || exp <= now) return false;
  const iat = Number(claims.iat);
  if (Number.isFinite(iat) && iat > now + 300) return false;
  if (!claims.sub) return false;

  if (provider === "google") {
    const issuer = String(claims.iss ?? "");
    if (issuer !== "https://accounts.google.com" && issuer !== "accounts.google.com") return false;
    const audience = claims.aud;
    const expected = googleClientId();
    const validAudience = Array.isArray(audience) ? audience.includes(expected) : audience === expected;
    if (!expected || !validAudience) return false;
    return claims.email_verified === true || claims.email_verified === "true";
  }

  if (String(claims.iss ?? "") !== "https://appleid.apple.com") return false;
  const audience = claims.aud;
  const expected = appleClientId();
  const validAudience = Array.isArray(audience) ? audience.includes(expected) : audience === expected;
  if (!expected || !validAudience) return false;
  // Apple omet parfois `email_verified` ; un « false » explicite est refusé.
  return claims.email_verified !== false && claims.email_verified !== "false";
}

function decodeJwtPayload(token: string): Record<string, unknown> {
  const segment = token.split(".")[1];
  if (!segment) return {};
  const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  try {
    return JSON.parse(atob(padded)) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** Échange le code contre l'identité du fournisseur. */
export async function exchangeCode(
  provider: OAuthProvider,
  code: string,
  redirectUri: string,
  verifier: string,
): Promise<OAuthIdentity | null> {
  if (provider === "google") {
    const body = new URLSearchParams({
      code,
      client_id: googleClientId() ?? "",
      client_secret: googleClientSecret() ?? "",
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
      code_verifier: verifier,
    });
    const response = await fetch(GOOGLE_TOKEN, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { id_token?: string };
    if (!data.id_token) return null;
    const claims = decodeJwtPayload(data.id_token);
    if (!claimsAreTrusted("google", claims)) return null;
    const email = typeof claims.email === "string" ? claims.email : "";
    if (!email) return null;
    return {
      subject: String(claims.sub ?? ""),
      email,
      name: typeof claims.name === "string" && claims.name ? claims.name : email.split("@")[0]!,
    };
  }

  const clientSecret = await appleClientSecret();
  if (!clientSecret) return null;
  const body = new URLSearchParams({
    code,
    client_id: appleClientId() ?? "",
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });
  const response = await fetch(APPLE_TOKEN, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!response.ok) return null;
  const data = (await response.json()) as { id_token?: string };
  if (!data.id_token) return null;
  const claims = decodeJwtPayload(data.id_token);
  if (!claimsAreTrusted("apple", claims)) return null;
  const email = typeof claims.email === "string" ? claims.email : "";
  if (!email) return null;
  return {
    subject: String(claims.sub ?? ""),
    email,
    name: email.split("@")[0]!,
  };
}
