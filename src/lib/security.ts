import { headers } from "next/headers";

/**
 * Aides de sécurité côté requête (runtime Node : actions serveur et routes).
 * Les en-têtes HTTP vivent dans `security-headers.ts` pour rester utilisables
 * par le middleware Edge.
 */

/** Adresse du client vue par Cloudflare, avec repli pour le développement. */
export async function clientIp(): Promise<string | null> {
  const store = await headers();
  const direct = store.get("cf-connecting-ip");
  if (direct) return direct.trim();
  const forwarded = store.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const real = store.get("x-real-ip");
  return real ? real.trim() : null;
}

/**
 * Vérifie qu'une mutation vient bien de notre propre origine. Les server
 * actions de Next font déjà ce contrôle ; cette garde le double pour les
 * routes API et documente l'intention.
 */
export async function isSameOriginRequest(): Promise<boolean> {
  const store = await headers();
  const origin = store.get("origin");
  if (!origin) return true;
  const host = store.get("host");
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** Coupe un texte de formulaire à une longueur maximale (anti-DoS). */
export function cleanText(value: FormDataEntryValue | null | undefined, max: number): string {
  return String(value ?? "").trim().slice(0, max);
}

/** Entier borné, pour ne jamais stocker de valeur absurde venue d'un formulaire. */
export function clampInt(value: FormDataEntryValue | null | undefined, min: number, max: number, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}
