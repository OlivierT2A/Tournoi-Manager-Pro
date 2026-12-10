import { LEVELS, MAX_ESTIMATE, MIN_ESTIMATE, type Level } from "./badminton";

/**
 * Profil sportif demandé à la création d'un compte : un surnom, puis un
 * classement fédéral ou, à défaut, un niveau estimé. Sans ces valeurs les
 * tirages ne peuvent pas équilibrer les paires, donc la création est refusée.
 */
export type SportsProfile = {
  alias: string;
  level: Level | null;
  weightEstimate: number | null;
};

export function parseSportsProfile(raw: {
  alias?: unknown;
  level?: unknown;
  weightEstimate?: unknown;
}): SportsProfile | null {
  const alias = String(raw.alias ?? "").trim().slice(0, 40);
  const levelRaw = String(raw.level ?? "").trim().toUpperCase();
  const estimateRaw = String(raw.weightEstimate ?? "").trim();

  const level = (LEVELS as readonly string[]).includes(levelRaw) ? (levelRaw as Level) : null;
  const estimate = estimateRaw ? Number(estimateRaw) : Number.NaN;
  const weightEstimate =
    Number.isFinite(estimate) && estimate >= MIN_ESTIMATE && estimate <= MAX_ESTIMATE
      ? Math.min(MAX_ESTIMATE, Math.max(MIN_ESTIMATE, estimate))
      : null;

  if (alias.length < 2 || (level === null && weightEstimate === null)) return null;
  return { alias, level, weightEstimate };
}
