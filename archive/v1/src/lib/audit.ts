/**
 * Journal des actions d'administration.
 *
 * Chaque action sensible du club écrit une ligne dans `auditLogs` : qui a fait
 * quoi, sur quoi, et quand. Le code de l'action est défini ici, une seule fois,
 * pour que le serveur qui écrit et la page qui affiche ne puissent pas diverger.
 * Les libellés sont en français, comme le reste de l'application.
 */

export const AUDIT_ACTIONS = {
  /* ----------------------------- Comptes ----------------------------- */
  ACCOUNT_CREATE: "account.create",
  ACCOUNT_PASSWORD: "account.password",
  ACCOUNT_ROLE: "account.role",
  ACCOUNT_PROFILE: "account.profile",
  ACCOUNT_ANONYMISE: "account.anonymise",
  ACCOUNT_DELETE: "account.delete",
  /* ---------------------------- Réglages ----------------------------- */
  GRID_UPDATE: "grid.update",
  GRID_RESET: "grid.reset",
  /* ---------------------------- Gymnases ----------------------------- */
  VENUE_CREATE: "venue.create",
  VENUE_UPDATE: "venue.update",
  VENUE_ACTIVE: "venue.active",
  VENUE_DELETE: "venue.delete",
  /* ---------------------------- Tournois ----------------------------- */
  TOURNAMENT_CREATE: "tournament.create",
  TOURNAMENT_UPDATE: "tournament.update",
  TOURNAMENT_STATUS: "tournament.status",
  TOURNAMENT_DELETE: "tournament.delete",
  TOURNAMENT_STRUCTURE: "tournament.structure",
  TOURNAMENT_RESET: "tournament.structureReset",
  /* -------------------------- Inscriptions --------------------------- */
  REGISTRATION_APPROVE: "registration.approve",
  REGISTRATION_REJECT: "registration.reject",
  REGISTRATION_UPDATE: "registration.update",
  REGISTRATION_DELETE: "registration.remove",
  /* ---------------------------- Annonces ----------------------------- */
  ANNOUNCEMENT_CREATE: "announcement.create",
  /* ----------------------------- Matchs ------------------------------ */
  ROUND_GENERATE: "round.generate",
  MATCH_DELETE: "match.delete",
  MATCH_RESULT: "match.result",
  MATCH_REFEREE: "match.referee",
  /* --------------------------- Rencontres ---------------------------- */
  ENCOUNTER_CREATE: "encounter.create",
  ENCOUNTER_DELETE: "encounter.delete",
} as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];

/** Famille d'une action : sert à choisir la couleur et l'icône dans le journal. */
export type AuditCategory =
  | "accounts"
  | "settings"
  | "venues"
  | "tournaments"
  | "matches";

type AuditMeta = { label: string; category: AuditCategory };

export const AUDIT_META: Record<string, AuditMeta> = {
  [AUDIT_ACTIONS.ACCOUNT_CREATE]: {
    label: "Compte créé par l'organisation",
    category: "accounts",
  },
  [AUDIT_ACTIONS.ACCOUNT_PASSWORD]: {
    label: "Mot de passe défini",
    category: "accounts",
  },
  [AUDIT_ACTIONS.ACCOUNT_ROLE]: {
    label: "Rôle modifié",
    category: "accounts",
  },
  [AUDIT_ACTIONS.ACCOUNT_PROFILE]: {
    label: "Profil corrigé",
    category: "accounts",
  },
  [AUDIT_ACTIONS.ACCOUNT_ANONYMISE]: {
    label: "Compte anonymisé",
    category: "accounts",
  },
  [AUDIT_ACTIONS.ACCOUNT_DELETE]: {
    label: "Compte supprimé",
    category: "accounts",
  },
  [AUDIT_ACTIONS.GRID_UPDATE]: {
    label: "Grille des classements modifiée",
    category: "settings",
  },
  [AUDIT_ACTIONS.GRID_RESET]: {
    label: "Grille des classements réinitialisée",
    category: "settings",
  },
  [AUDIT_ACTIONS.VENUE_CREATE]: { label: "Gymnase ajouté", category: "venues" },
  [AUDIT_ACTIONS.VENUE_UPDATE]: {
    label: "Gymnase modifié",
    category: "venues",
  },
  [AUDIT_ACTIONS.VENUE_ACTIVE]: {
    label: "Gymnase archivé ou réactivé",
    category: "venues",
  },
  [AUDIT_ACTIONS.VENUE_DELETE]: {
    label: "Gymnase supprimé",
    category: "venues",
  },
  [AUDIT_ACTIONS.TOURNAMENT_CREATE]: {
    label: "Tournoi créé",
    category: "tournaments",
  },
  [AUDIT_ACTIONS.TOURNAMENT_UPDATE]: {
    label: "Tournoi modifié",
    category: "tournaments",
  },
  [AUDIT_ACTIONS.TOURNAMENT_STATUS]: {
    label: "Statut du tournoi changé",
    category: "tournaments",
  },
  [AUDIT_ACTIONS.TOURNAMENT_DELETE]: {
    label: "Tournoi supprimé",
    category: "tournaments",
  },
  [AUDIT_ACTIONS.TOURNAMENT_STRUCTURE]: {
    label: "Tableau généré",
    category: "tournaments",
  },
  [AUDIT_ACTIONS.TOURNAMENT_RESET]: {
    label: "Tableau réinitialisé",
    category: "tournaments",
  },
  [AUDIT_ACTIONS.REGISTRATION_APPROVE]: {
    label: "Inscription validée",
    category: "tournaments",
  },
  [AUDIT_ACTIONS.REGISTRATION_REJECT]: {
    label: "Inscription refusée",
    category: "tournaments",
  },
  [AUDIT_ACTIONS.ANNOUNCEMENT_CREATE]: {
    label: "Annonce envoyée",
    category: "tournaments",
  },
  [AUDIT_ACTIONS.REGISTRATION_UPDATE]: {
    label: "Inscription modifiée",
    category: "tournaments",
  },
  [AUDIT_ACTIONS.REGISTRATION_DELETE]: {
    label: "Inscription retirée",
    category: "tournaments",
  },
  [AUDIT_ACTIONS.ROUND_GENERATE]: {
    label: "Ronde composée",
    category: "matches",
  },
  [AUDIT_ACTIONS.MATCH_DELETE]: { label: "Match supprimé", category: "matches" },
  [AUDIT_ACTIONS.MATCH_RESULT]: {
    label: "Résultat corrigé",
    category: "matches",
  },
  [AUDIT_ACTIONS.MATCH_REFEREE]: {
    label: "Arbitre assigné",
    category: "matches",
  },
  [AUDIT_ACTIONS.ENCOUNTER_CREATE]: {
    label: "Rencontre créée",
    category: "matches",
  },
  [AUDIT_ACTIONS.ENCOUNTER_DELETE]: {
    label: "Rencontre supprimée",
    category: "matches",
  },
};

export function auditMeta(action: string): AuditMeta {
  return AUDIT_META[action] ?? { label: action, category: "settings" };
}

export const AUDIT_CATEGORY_LABELS: Record<AuditCategory, string> = {
  accounts: "Comptes",
  settings: "Réglages",
  venues: "Gymnases",
  tournaments: "Tournois",
  matches: "Matchs",
};

/** Filtres proposés au-dessus du journal. */
export const AUDIT_CATEGORY_FILTERS: AuditCategory[] = [
  "accounts",
  "tournaments",
  "matches",
  "venues",
  "settings",
];

/** Format court d'un horodatage, utilisé dans la liste du journal. */
export function formatAuditTime(value: number): string {
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
}
