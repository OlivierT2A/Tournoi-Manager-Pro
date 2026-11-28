/**
 * Libellés français affichés sur mobile.
 *
 * Les règles de badminton (niveaux, poids de jeu, équilibrage) viennent du
 * module partagé `src/lib/badminton`. Ici, seuls les libellés d'affichage du
 * tournoi sont répétés, car le module web `src/lib/tournament` dépend de types
 * de l'application web qui n'ont pas leur place dans un bundle React Native.
 */
export const FORMAT_LABELS: Record<string, string> = {
  classic: "Tournoi classique",
  timed: "Ronde continue",
  interclub: "Rencontre interéquipes",
};

export const DISCIPLINE_LABELS: Record<string, string> = {
  singles: "Simple",
  doubles: "Double",
  mixed_doubles: "Double mixte",
  team: "Par équipes",
};

export const STATUS_LABELS: Record<string, string> = {
  draft: "Brouillon",
  open: "Inscriptions ouvertes",
  running: "En cours",
  finished: "Terminé",
};

export const MATCH_STATUS_LABELS: Record<string, string> = {
  scheduled: "À jouer",
  running: "En cours",
  finished: "Terminé",
};

export const ROLE_LABELS: Record<string, string> = {
  admin: "Administrateur",
  organizer: "Organisateur de tournois",
  referee: "Arbitre",
  user: "Joueur",
};

export const SCORE_ENTRY_LABELS: Record<string, string> = {
  officials: "Scores saisis par les officiels",
  players: "Scores saisis par les joueurs · validation adverse",
};

/** Nature d'une notification, telle qu'affichée dans l'historique. */
export const NOTIFICATION_KIND_LABELS: Record<string, string> = {
  announcement: "Annonce",
  registration: "Inscription",
  match: "Score à valider",
  system: "Application",
};

/** État d'une inscription, du point de vue du joueur. */
export const REGISTRATION_STATUS_LABELS: Record<string, string> = {
  pending: "En attente de validation",
  confirmed: "Inscription confirmée",
  waitlist: "Liste d'attente",
  cancelled: "Inscription annulée",
};

export const PHASE_LABELS: Record<string, string> = {
  pool: "Poule",
  bracket: "Tableau final",
  timed: "Ronde continue",
  interclub: "Rencontre",
};

/** « Ronde 2 », « Poule A · J3 », « Quarts »… selon le format du tournoi. */
export function matchLabel(label: string, order: number): string {
  return `${label} · M${order}`;
}
