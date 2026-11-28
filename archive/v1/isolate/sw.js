/*
 * Service worker de CBAB Tournament Manager.
 *
 * Objectif : permettre de rouvrir l'application au gymnase, même avec un réseau
 * capricieux. La coquille de l'application est mise en cache (page, styles,
 * scripts, icônes) et servie immédiatement ; les données du club, elles, restent
 * servies par Convex en temps réel et ne sont jamais servies depuis le cache.
 */
const CACHE_NAME = "cbab-tournois-v3";
const APP_SHELL = [
  "/",
  "/index.html",
  "/manifest.webmanifest",
  "/logo-cbab-192.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  // Convex, polices et autres domaines : jamais mis en cache ici.
  if (url.origin !== self.location.origin) return;

  // Navigation : réseau d'abord, coquille en secours hors-ligne.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match("/index.html").then((cached) => cached ?? Response.error()),
      ),
    );
    return;
  }

  // Ressources statiques : cache d'abord, réseau en complément.
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request)
        .then((response) => {
          if (!response.ok) return response;
          const copy = response.clone();
          caches
            .open(CACHE_NAME)
            .then((cache) => cache.put(request, copy))
            .catch(() => undefined);
          return response;
        })
        .catch(() => Response.error());
    }),
  );
});
