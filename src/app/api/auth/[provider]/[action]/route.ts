import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, createSession, sessionCookieOptions, viewerFromIdentity } from "@/lib/auth";
import { authorizeUrl, createChallenge, createVerifier, exchangeCode, isProviderEnabled, type OAuthProvider } from "@/lib/oauth";

const STATE_COOKIE = "cbab_oauth";

function isProvider(value: string): value is OAuthProvider {
  return value === "google" || value === "apple";
}

/**
 * Apple renvoie le callback par `form_post` : c'est une requête POST venue d'un
 * autre site, qu'un cookie `SameSite=Lax` ne accompagne pas. En production le
 * cookie d'état doit donc être `None` + `Secure` pour Apple ; en développement
 * (HTTP) il reste `Lax`, Apple exigeant de toute façon HTTPS.
 */
function cookieOptions(provider: OAuthProvider) {
  const secure = process.env.NODE_ENV === "production";
  const crossSite = provider === "apple" && secure;
  return {
    httpOnly: true,
    sameSite: (crossSite ? "none" : "lax") as "none" | "lax",
    secure,
    path: "/",
    maxAge: 600,
  };
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ provider: string; action: string }> },
): Promise<Response> {
  return handle(request, context);
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ provider: string; action: string }> },
): Promise<Response> {
  return handle(request, context);
}

async function handle(
  request: NextRequest,
  context: { params: Promise<{ provider: string; action: string }> },
): Promise<Response> {
  const { provider, action } = await context.params;
  if (!isProvider(provider) || !isProviderEnabled(provider)) {
    return NextResponse.redirect(new URL("/connexion?erreur=fournisseur", request.url));
  }

  if (action === "start") {
    const verifier = createVerifier();
    const challenge = await createChallenge(verifier);
    const state = crypto.randomUUID();
    const redirectUri = `${request.nextUrl.origin}/api/auth/${provider}/callback`;
    const url = await authorizeUrl(provider, redirectUri, state, challenge);
    if (!url) return NextResponse.redirect(new URL("/connexion?erreur=fournisseur", request.url));

    const response = NextResponse.redirect(url);
    response.cookies.set(STATE_COOKIE, JSON.stringify({ state, verifier, provider }), cookieOptions(provider));
    return response;
  }

  if (action !== "callback") {
    return new Response("Action inconnue", { status: 404 });
  }

  const stored = request.cookies.get(STATE_COOKIE)?.value;
  if (!stored) return NextResponse.redirect(new URL("/connexion?erreur=etat", request.url));

  let parsed: { state: string; verifier: string; provider: OAuthProvider };
  try {
    parsed = JSON.parse(stored) as typeof parsed;
  } catch {
    return NextResponse.redirect(new URL("/connexion?erreur=etat", request.url));
  }
  if (parsed.provider !== provider) {
    return NextResponse.redirect(new URL("/connexion?erreur=etat", request.url));
  }

  let code: string | null = request.nextUrl.searchParams.get("code");
  let state: string | null = request.nextUrl.searchParams.get("state");

  if (request.method === "POST") {
    const form = await request.formData();
    code = String(form.get("code") ?? "");
    state = String(form.get("state") ?? "");
  }

  if (!code || !state || state !== parsed.state) {
    return NextResponse.redirect(new URL("/connexion?erreur=etat", request.url));
  }

  const redirectUri = `${request.nextUrl.origin}/api/auth/${provider}/callback`;
  const identity = await exchangeCode(provider, code, redirectUri, parsed.verifier);
  if (!identity?.subject || !identity.email) {
    return NextResponse.redirect(new URL("/connexion?erreur=identifiants", request.url));
  }

  const userId = await viewerFromIdentity({
    provider,
    subject: identity.subject,
    email: identity.email,
    name: identity.name,
  });
  const token = await createSession(userId, request.headers.get("user-agent"));

  const response = NextResponse.redirect(new URL("/accueil", request.url));
  response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
  response.cookies.delete(STATE_COOKIE);
  return response;
}
