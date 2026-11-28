/**
 * Libellés de l'effacement des données personnelles.
 *
 * Un compte effacé garde sa trace sportive — un tableau déjà joué ne doit pas
 * se trouer — mais plus son identité. Ces libellés sont partagés par le serveur
 * (qui les écrit) et par l'interface (qui les explique), pour qu'ils ne
 * divergent jamais.
 */

/** Remplace le nom d'un compte effacé dans les inscriptions et les équipes. */
export const ANONYMISED_NAME = "Joueur supprimé";

/** Remplace un nom d'équipe composé uniquement de joueurs effacés. */
export const ANONYMISED_TEAM = "Équipe anonymisée";

/** Ce que l'effacement emporte, et ce qu'il conserve. Résumé affiché à l'écran. */
export const ERASURE_SUMMARY = {
  removed: [
    "nom et prénom",
    "adresse e-mail",
    "numéro de téléphone",
    "club ou structure",
    "mot de passe et identifiants de connexion",
    "sessions ouvertes sur tous les appareils",
  ],
  kept: [
    "vos résultats et le classement des tournois déjà joués",
    "votre poids de jeu, pour l'équilibrage des tableaux passés",
  ],
} as const;
