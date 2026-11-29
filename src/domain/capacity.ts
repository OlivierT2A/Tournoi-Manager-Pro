import type { TournamentSettings } from "./types";

/* -------------------------------------------------------------------------- */
/*                          Plafond et format de jeu                          */
/* -------------------------------------------------------------------------- */

export type CapacityRules = {
  /** Multiple attendu pour le plafond de joueurs (1 = aucune contrainte). */
  unit: number;
  /** Plafond minimal qui donne des matchs jouables. */
  minimum: number;
  /** Pourquoi cette contrainte, en une phrase pour l'organisateur. */
  why: string;
};

/**
 * Un plafond de joueurs n'est utile que s'il tombe juste : deux joueurs par
 * paire, autant de joueurs par poule, des paires complètes à chaque ronde.
 * Ces règles sont volontairement simples à lire, car c'est l'organisateur qui
 * choisit ses nombres en regardant le formulaire.
 */
export function capacityRules(settings: TournamentSettings): CapacityRules {
  const doubles = settings.discipline !== "singles";

  if (settings.format === "championship") {
    return {
      unit: 1,
      minimum: 4,
      why: "le mode Défi a besoin d'au moins 4 joueurs pour ouvrir un classement",
    };
  }

  if (settings.format === "timed") {
    return doubles
      ? {
          unit: 4,
          minimum: 4,
          why: "en ronde continue en double, chaque ronde aligne des paires entières : il faut un multiple de 4 joueurs",
        }
      : {
          unit: 2,
          minimum: 2,
          why: "en ronde continue, les joueurs se rencontrent par deux : il faut un nombre pair",
        };
  }

  // Poules et tableau, et rencontre par équipes : même répartition.
  if (settings.hasPools) {
    const unit = settings.poolCount * (doubles ? 2 : 1);
    const pools = `${settings.poolCount} poule${settings.poolCount > 1 ? "s" : ""}`;
    return {
      unit,
      minimum: unit * 2,
      why: doubles
        ? `${pools} de double : chaque poule doit recevoir au moins deux paires et un nombre pair de joueurs`
        : `${pools} : chaque poule doit recevoir au moins deux joueurs et le plafond doit se répartir également`,
    };
  }

  return doubles
    ? { unit: 2, minimum: 4, why: "en double, les joueurs s'engagent par paires : il faut un nombre pair, et au moins deux paires pour jouer" }
    : { unit: 1, minimum: 2, why: "il faut au moins deux joueurs pour jouer un match" };
}

export type CapacityIssue = CapacityRules & { message: string };

/** `null` si le plafond convient, sinon la règle et le message à afficher. */
export function capacityIssue(
  settings: TournamentSettings,
  maxParticipants: number | null,
): CapacityIssue | null {
  if (maxParticipants === null) return null;
  const rules = capacityRules(settings);
  const fits = maxParticipants >= rules.minimum && (rules.unit <= 1 || maxParticipants % rules.unit === 0);
  if (fits) return null;
  return {
    ...rules,
    message: `Un plafond de ${maxParticipants} joueurs ne convient pas à ce format : ${rules.why}. Choisissez ${capacitySuggestion(
      maxParticipants,
      rules.unit,
      rules.minimum,
    )} joueurs.`,
  };
}

/** Les deux plafonds voisins qui tombent juste, pour proposer une correction. */
export function capacitySuggestion(cap: number, unit: number, minimum: number): string {
  if (unit <= 1) return `${minimum}`;
  const low = Math.max(minimum, Math.floor(cap / unit) * unit);
  const high = Math.max(minimum, Math.ceil(cap / unit) * unit);
  return low === high ? `${low}` : `${low} ou ${high}`;
}

/** Aide affichée sous le champ « Places » du formulaire. */
export function capacityHint(rules: CapacityRules): string {
  const constraint =
    rules.unit <= 1 ? `${rules.minimum} joueurs minimum` : `Multiple de ${rules.unit} joueurs, ${rules.minimum} minimum`;
  return `Plafond compatible : ${constraint}. ${rules.why.charAt(0).toUpperCase()}${rules.why.slice(1)}.`;
}
