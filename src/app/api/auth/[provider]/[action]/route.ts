import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, createSession, sessionCookieOptions, viewerFromIdentity } from "@/lib/auth";
import { createLoginCode } from "@/lib/app-auth";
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

    // `app=1` : le flux a été ouvert par l'application Android dans le
    // navigateur système (Google refuse de s'afficher dans une WebView). Le
    // retour se fait alors par un code à usage unique, pas par un cookie.
    const app = request.nextUrl.searchParams.get("app") === "1";
    const response = NextResponse.redirect(url);
    response.cookies.set(
      STATE_COOKIE,
      JSON.stringify({ state, verifier, provider, app }),
      cookieOptions(provider),
    );
    return response;
  }

  if (action !== "callback") {
    return new Response("Action inconnue", { status: 404 });
  }

  const stored = request.cookies.get(STATE_COOKIE)?.value;
  if (!stored) return NextResponse.redirect(new URL("/connexion?erreur=etat", request.url));

  let parsed: { state: string; verifier: string; provider: OAuthProvider; app?: boolean };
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

  if (parsed.app) {
    // Retour vers l'application : le navigateur système remet le code à la
    // coque, qui ouvrira une session dans sa propre WebView.
    const code = await createLoginCode(userId);
    return new Response(null, {
      status: 302,
      headers: {
        Location: `fr.cbab.tournois://auth?code=${encodeURIComponent(code)}`,
        "Cache-Control": "no-store",
      },
    });
  }

  const token = await createSession(userId, request.headers.get("user-agent"));

  const response = NextResponse.redirect(new URL("/accueil", request.url));
  response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
  response.cookies.delete(STATE_COOKIE);
  return response;
}
