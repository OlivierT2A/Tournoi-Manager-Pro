import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, createSession, sessionCookieOptions } from "@/lib/auth";
import { consumeDeviceToken, consumeLoginCode } from "@/lib/app-auth";

/**
 * Ouvre une session dans la WebView de l'application Android.
 *
 * `code` vient du retour OAuth traité par le navigateur système (usage unique),
 * `token` du jeton d'appareil déverrouillé par la biométrie. Dans les deux cas
 * l'appel se fait depuis l'origine de l'application, qui seule reçoit le cookie
 * de session.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const code = request.nextUrl.searchParams.get("code");
  const token = request.nextUrl.searchParams.get("token");

  let userId: string | null = null;
  if (code) userId = await consumeLoginCode(code);
  else if (token) userId = await consumeDeviceToken(token);

  if (!userId) {
    return NextResponse.redirect(new URL("/connexion?erreur=app", request.url));
  }

  const session = await createSession(userId, request.headers.get("user-agent"));
  const response = NextResponse.redirect(new URL("/accueil", request.url));
  response.cookies.set(SESSION_COOKIE, session, sessionCookieOptions());
  response.headers.set("Cache-Control", "no-store");
  return response;
}
