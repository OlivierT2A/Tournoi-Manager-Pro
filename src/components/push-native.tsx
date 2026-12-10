"use client";

import { useEffect } from "react";

/**
 * Enregistre l'appareil Android auprès de FCM et transmet le jeton au serveur.
 *
 * ⚠️ Le `register()` du greffon natif lève une exception Java
 * (`Default FirebaseApp is not initialized`) quand l'APK n'a pas été compilé
 * avec `google-services.json`. Android ferme alors l'application — et cette
 * exception ne peut pas être rattrapée depuis JavaScript. On n'appelle donc
 * `register()` que si les trois conditions sont réunies :
 *
 *   1. le serveur a un compte de service Firebase (`GET /api/push` → `push: true`) ;
 *   2. l'APK installé est au moins à `FCM_MIN_VERSION`, c'est-à-dire compilé
 *      avec `google-services.json` ;
 *   3. la permission d'afficher des notifications est accordée.
 *
 * Sinon le composant ne fait rien : la cloche de l'application reste la source
 * de vérité et aucun écran ne casse. Voir `docs/ANDROID.md`.
 */

type PushPlugin = {
  checkPermissions: () => Promise<{ receive: string }>;
  requestPermissions: () => Promise<{ receive: string }>;
  register: () => Promise<void>;
  addListener: (
    event: string,
    handler: (payload: unknown) => void,
  ) => Promise<{ remove: () => void }> | { remove: () => void };
  createChannel?: (channel: {
    id: string;
    name: string;
    description?: string;
    importance?: number;
  }) => Promise<void>;
};

type AppPlugin = {
  getInfo?: () => Promise<{ version?: string; build?: string }>;
};

type CapacitorBridge = {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: { PushNotifications?: PushPlugin; App?: AppPlugin };
};

declare global {
  interface Window {
    Capacitor?: CapacitorBridge;
  }
}

/** Première version de l'APK compilée avec Firebase (`google-services.json`). */
const FCM_MIN_VERSION = "1.2.0";

function dataUrl(payload: unknown): string | null {
  const notification = (payload as { notification?: { data?: Record<string, unknown> } })?.notification;
  const url = notification?.data?.url;
  return typeof url === "string" && url.startsWith("/") ? url : null;
}

/** Vrai si `version` est plus ancienne que `minimum` (comparaison 1.2.3). */
function isOlder(version: string, minimum: string): boolean {
  const left = version.split(".").map((part) => Number.parseInt(part, 10) || 0);
  const right = minimum.split(".").map((part) => Number.parseInt(part, 10) || 0);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const a = left[index] ?? 0;
    const b = right[index] ?? 0;
    if (a !== b) return a < b;
  }
  return false;
}

/** L'APK installé embarque-t-il Firebase ? Sinon `register()` tuerait l'appli. */
async function apkSupportsPush(bridge: CapacitorBridge): Promise<boolean> {
  try {
    const info = await bridge.Plugins?.App?.getInfo?.();
    const version = info?.version ?? "";
    if (!version) return false;
    return !isOlder(version, FCM_MIN_VERSION);
  } catch {
    return false;
  }
}

/** Le club a-t-il configuré Firebase côté serveur ? */
async function serverPushReady(): Promise<boolean> {
  try {
    const response = await fetch("/api/push", { cache: "no-store" });
    if (!response.ok) return false;
    const data = (await response.json()) as { push?: unknown };
    return data.push === true;
  } catch {
    return false;
  }
}

export function NativePushRegistration() {
  useEffect(() => {
    const bridge = window.Capacitor;
    const push = bridge?.Plugins?.PushNotifications;
    if (!bridge?.isNativePlatform?.() || !push) return;

    let active = true;
    const handles: { remove: () => void }[] = [];
    const keep = (handle: Promise<{ remove: () => void }> | { remove: () => void }) => {
      if (handle instanceof Promise) {
        void handle.then((resolved) => handles.push(resolved)).catch(() => undefined);
      } else {
        handles.push(handle);
      }
    };

    const saveToken = async (token: string) => {
      if (!active || !token) return;
      try {
        await fetch("/api/push", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token, platform: bridge.getPlatform?.() ?? "android" }),
        });
      } catch {
        // Réseau indisponible : le jeton sera renvoyé au prochain lancement.
      }
    };

    void (async () => {
      try {
        // Ordre volontaire : les deux gardes d'abord, l'appel natif en dernier.
        if (!(await serverPushReady())) return;
        if (!active || !(await apkSupportsPush(bridge))) return;
        if (!active) return;

        keep(
          push.addListener("registration", (payload) => {
            const token = (payload as { value?: unknown })?.value;
            if (typeof token === "string") void saveToken(token);
          }),
        );
        keep(
          push.addListener("registrationError", (error) => {
            console.warn("Push : enregistrement refusé", error);
          }),
        );
        keep(
          push.addListener("pushNotificationActionPerformed", (payload) => {
            const url = dataUrl(payload);
            if (url) window.location.assign(url);
          }),
        );

        await push.createChannel?.({
          id: "cbab_tournois",
          name: "CBAB Tournois",
          description: "Votre match, le terrain et l'heure de départ",
          importance: 4,
        });
        const current = await push.checkPermissions();
        let granted = current.receive === "granted";
        if (!granted) {
          const asked = await push.requestPermissions();
          granted = asked.receive === "granted";
        }
        if (granted && active) await push.register();
      } catch (error) {
        console.warn("Push : enregistrement impossible", error);
      }
    })();

    return () => {
      active = false;
      for (const handle of handles) handle.remove();
    };
  }, []);

  return null;
}
