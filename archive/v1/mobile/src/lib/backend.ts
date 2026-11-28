/**
 * Le client Convex et l'API générée du dépôt, partagés avec l'application web :
 * le mobile parle au même déploiement, donc aux mêmes tournois, aux mêmes
 * scores et aux mêmes classements. Aucune copie du back-end.
 */
import { ConvexReactClient } from "convex/react";
import { api } from "../../../src/convex/_generated/api";

export { api };

const url = process.env.EXPO_PUBLIC_CONVEX_URL;

export const convexUrl = url ?? "";

/**
 * `EXPO_PUBLIC_CONVEX_URL` est injectée à la compilation par Expo. Elle se
 * renseigne dans `mobile/.env` (voir le README) et vaut l'URL du même
 * déploiement que celle utilisée par l'application web.
 */
export const convex = new ConvexReactClient(convexUrl, {
  unsavedChangesWarning: false,
});
