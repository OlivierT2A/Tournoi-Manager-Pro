/**
 * En-têtes de sécurité, sans dépendance : ce module est importé par le
 * middleware (runtime Edge) et par les routes serveur.
 */

const STATIC_FILE = /\.(?:png|jpe?g|svg|webp|ico|css|js|map|webmanifest|txt|woff2?|json)$/;

export function securityHeaders(): Record<string, string> {
  const dev = process.env.NODE_ENV !== "production";
  const csp = [
    "default-src 'self'",
    // Next.js injecte son amorce d'hydratation en ligne ; sans nonçage, la CSP
    // doit tolérer l'inline. Le reste (scripts tiers, iframes) reste bloqué.
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self'${dev ? " ws: wss:" : ""}`,
    "manifest-src 'self'",
    "worker-src 'self'",
    "media-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(dev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");

  return {
    "Content-Security-Policy": csp,
    // Cloudflare ne sert le site qu'en HTTPS : on impose le navigateur en HTTPS
    // pour deux ans, sous-domaines compris.
    "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy":
      "camera=(), microphone=(), geolocation=(), payment=(), usb=(), magnetometer=(), gyroscope=(), interest-cohort=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "X-DNS-Prefetch-Control": "off",
  };
}

/** Pages et API privées : jamais de cache partagé. */
export function cacheControlFor(pathname: string): string | null {
  if (pathname.startsWith("/_next/static") || pathname.startsWith("/_next/image")) return null;
  if (pathname.startsWith("/icons/") || pathname === "/sw.js") return null;
  if (STATIC_FILE.test(pathname)) return null;
  return "no-store";
}
