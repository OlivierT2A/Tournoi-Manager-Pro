import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Coque Android posée autour de la MÊME application web : aucune réécriture
 * d'écran, une seule base de code à corriger.
 *
 * L'application est rendue par le serveur (Next.js + D1), elle ne peut donc pas
 * être embarquée en fichiers statiques : la coque charge l'origine déployée.
 * Renseignez CAPACITOR_SERVER_URL au moment de la synchronisation :
 *
 *   CAPACITOR_SERVER_URL=https://tournois.cbab.fr npm run android:sync
 */
const serverUrl = process.env.CAPACITOR_SERVER_URL?.trim();

const config: CapacitorConfig = {
  appId: "fr.cbab.tournois",
  appName: "CBAB Tournois",
  webDir: "capacitor-assets",
  backgroundColor: "#f7f8fb",
  android: {
    allowMixedContent: false,
    backgroundColor: "#f7f8fb",
  },
  ...(serverUrl
    ? {
        server: {
          url: serverUrl,
          androidScheme: "https" as const,
          cleartext: false,
        },
      }
    : {}),
};

export default config;
