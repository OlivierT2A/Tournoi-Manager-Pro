/**
 * Profile typed on the auth page. It is written to sessionStorage *before* the
 * credentials are submitted so the dashboard can persist it to Convex as soon
 * as the session is authenticated — a Convex mutation right after `signIn`
 * would race the fresh auth token.
 */
export type PendingProfile = {
  name: string;
  phone?: string;
  club?: string;
  /** Profil sportif saisi à l'inscription (licence, classement, estimation). */
  licence?: "licensed" | "non_licensed" | "leisure";
  level?: string;
  weightEstimate?: number;
};

const STORAGE_KEY = "cbab.pending-profile";

export function savePendingProfile(profile: PendingProfile): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Storage can be unavailable (private mode); the dashboard falls back to
    // the plain session sync in that case.
  }
}

export function readPendingProfile(): PendingProfile | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingProfile;
    if (!parsed || typeof parsed.name !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearPendingProfile(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // nothing to clean up
  }
}
