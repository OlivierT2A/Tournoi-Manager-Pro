import { NextResponse, type NextRequest } from "next/server";
import { cacheControlFor, securityHeaders } from "@/lib/security-headers";

/**
 * En-têtes de sécurité sur toutes les réponses (HTML, RSC, API, redirections)
 * et interdiction de mise en cache des pages privées.
 *
 * Aucune redirection HTTP→HTTPS ici : Workers ne sert qu'en TLS et la
 * redirection est déjà assurée par HSTS + « Always Use HTTPS » côté Cloudflare ;
 * rediriger sur l'en-tête `x-forwarded-proto` risquerait de casser un proxy
 * local. Voir docs/SECURITY.md.
 */
export function middleware(request: NextRequest): NextResponse {
  const response = NextResponse.next();

  for (const [name, value] of Object.entries(securityHeaders())) {
    response.headers.set(name, value);
  }

  const cache = cacheControlFor(request.nextUrl.pathname);
  if (cache) response.headers.set("Cache-Control", cache);

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
