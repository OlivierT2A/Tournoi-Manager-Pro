/**
 * Mode « Défi » : règles pures, sans dépendance, partagées par les écrans et
 * les actions serveur.
 *
 * Un championnat de défis propose jusqu'à six tableaux indépendants :
 *   - simple : open (tous sexes), hommes, dames ;
 *   - double : open (tous sexes), hommes, dames.
 *
 * Chaque tableau a son propre classement, ses propres équipes éphémères et ses
 * propres défis. Un joueur peut donc jouer un simple open et un double hommes
 * le même soir.
 */

export const DEFI_LADDERS = [
  "singles_open",
  "singles_men",
  "singles_women",
  "doubles_open",
  "doubles_men",
  "doubles_women",
] as const;

export type DefiLadder = (typeof DEFI_LADDERS)[number];

export const DEFI_LADDER_LABELS: Record<DefiLadder, string> = {
  singles_open: "Simple open",
  singles_men: "Simple hommes",
  singles_women: "Simple dames",
  doubles_open: "Double open",
  doubles_men: "Double hommes",
  doubles_women: "Double dames",
};

export const DEFI_LADDER_HINTS: Record<DefiLadder, string> = {
  singles_open: "Tous les sexes, sans restriction.",
  singles_men: "Réservé aux joueurs dont le profil indique homme.",
  singles_women: "Réservé aux joueuses dont le profil indique femme.",
  doubles_open: "Tous les sexes, partenaires libres.",
  doubles_men: "Deux joueurs dont le profil indique homme.",
  doubles_women: "Deux joueuses dont le profil indique femme.",
};

/** Tableaux ouverts par défaut : les deux formules sans restriction de sexe. */
export const DEFAULT_DEFI_LADDERS: DefiLadder[] = ["singles_open", "doubles_open"];

export function isDefiLadder(value: unknown): value is DefiLadder {
  return typeof value === "string" && (DEFI_LADDERS as readonly string[]).includes(value);
}

/** Tableaux activés, dans l'ordre de l'échelle, et sans doublon. */
export function normalizeDefiLadders(values: readonly unknown[]): DefiLadder[] {
  const seen = new Set<DefiLadder>();
  for (const value of values) {
    if (isDefiLadder(value)) seen.add(value);
  }
  return DEFI_LADDERS.filter((ladder) => seen.has(ladder));
}

export function ladderDiscipline(ladder: DefiLadder): "singles" | "doubles" {
  return ladder.startsWith("doubles") ? "doubles" : "singles";
}

/** Sexe imposé par le tableau, ou `null` quand il est ouvert à tous. */
export function ladderGender(ladder: DefiLadder): "female" | "male" | null {
  if (ladder.endsWith("_men")) return "male";
  if (ladder.endsWith("_women")) return "female";
  return null;
}

/**
 * Un tableau « hommes » ou « dames » exige un sexe renseigné et conforme ; les
 * tableaux open acceptent tout le monde. Un profil sans sexe ne peut donc
 * s'aligner que sur un tableau open.
 */
export function ladderAcceptsGender(
  ladder: DefiLadder,
  gender: "female" | "male" | null | undefined,
): boolean {
  const required = ladderGender(ladder);
  if (!required) return true;
  return gender === required;
}

export function ladderLabel(ladder: string): string {
  return isDefiLadder(ladder) ? DEFI_LADDER_LABELS[ladder] : ladder;
}

export const DEFI_TEAM_STATUS_LABELS: Record<string, string> = {
  waiting: "En attente d'un adversaire",
  challenged: "Défi en cours",
  playing: "Match en cours",
  closed: "Match terminé",
};

export function defiTeamStatusLabel(status: string | null | undefined): string {
  return status ? (DEFI_TEAM_STATUS_LABELS[status] ?? status) : "En attente";
}
