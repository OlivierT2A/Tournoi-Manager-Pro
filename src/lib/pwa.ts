import { useEffect, useState } from "react";

/**
 * Installation de l'application sur l'écran d'accueil.
 *
 * Le service worker n'est enregistré qu'en production : en développement il
 * mettrait en cache les fichiers de l'aperçu et afficherait une version figée
 * après chaque modification.
 */
export function registerServiceWorker(): void {
  if (typeof window === "undefined") return;
  if (!("serviceWorker" in navigator)) return;
  if (!import.meta.env.PROD) return;

  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch((error: unknown) => {
      console.warn("[pwa] service worker non enregistré", error);
    });
  });
}

/** Événement non standard de Chrome/Edge, déclenché quand l'app est installable. */
type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

/** L'application tourne-t-elle déjà comme une appli installée ? */
export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const standalone = (navigator as Navigator & { standalone?: boolean })
    .standalone;
  return (
    standalone === true ||
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches
  );
}

/**
 * Invite d'installation : au gymnase, l'application s'installe en un geste et
 * s'ouvre ensuite en plein écran, sans barre d'adresse.
 *
 * Le navigateur ne propose cette invite que s'il le veut bien (Chrome et Edge
 * l'émettent sur le web ; Safari sur iOS passe par « Partager → Sur l'écran
 * d'accueil », et Firefox ne l'émet pas du tout). Le bouton reste donc
 * simplement absent là où il n'a pas de sens.
 */
export function useInstallPrompt() {
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(isStandalone);

  useEffect(() => {
    function handlePrompt(event: Event) {
      event.preventDefault();
      setPromptEvent(event as InstallPromptEvent);
    }
    function handleInstalled() {
      setInstalled(true);
      setPromptEvent(null);
    }
    window.addEventListener("beforeinstallprompt", handlePrompt);
    window.addEventListener("appinstalled", handleInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handlePrompt);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  async function install(): Promise<boolean> {
    if (!promptEvent) return false;
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    setPromptEvent(null);
    if (choice.outcome === "accepted") {
      setInstalled(true);
      return true;
    }
    return false;
  }

  return { canInstall: promptEvent !== null && !installed, installed, install };
}
