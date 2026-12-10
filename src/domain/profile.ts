import { LEVELS, MAX_ESTIMATE, MIN_ESTIMATE, type Level } from "./badminton";

/**
 * Profil demandé à la création d'un compte : un surnom, un sexe, puis un
 * classement fédéral ou, à défaut, un niveau estimé. Sans ces valeurs les
 * tirages ne peuvent pas équilibrer les paires ni former les doubles mixtes,
 * donc la création est refusée.
 */
export type SportsProfile = {
  alias: string;
  gender: "female" | "male";
  level: Level | null;
  weightEstimate: number | null;
};

export function parseSportsProfile(raw: {
  alias?: unknown;
  gender?: unknown;
  level?: unknown;
  weightEstimate?: unknown;
}): SportsProfile | null {
  const alias = String(raw.alias ?? "").trim().slice(0, 40);
  const genderRaw = String(raw.gender ?? "").trim();
  const levelRaw = String(raw.level ?? "").trim().toUpperCase();
  const estimateRaw = String(raw.weightEstimate ?? "").trim();

  const gender = genderRaw === "female" || genderRaw === "male" ? genderRaw : null;
  const level = (LEVELS as readonly string[]).includes(levelRaw) ? (levelRaw as Level) : null;
  const estimate = estimateRaw ? Number(estimateRaw) : Number.NaN;
  const weightEstimate =
    Number.isFinite(estimate) && estimate >= MIN_ESTIMATE && estimate <= MAX_ESTIMATE
      ? Math.min(MAX_ESTIMATE, Math.max(MIN_ESTIMATE, estimate))
      : null;

  if (alias.length < 2 || gender === null || (level === null && weightEstimate === null)) return null;
  return { alias, gender, level, weightEstimate };
}
