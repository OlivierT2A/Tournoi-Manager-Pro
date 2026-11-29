"use client";

import { useEffect } from "react";

/**
 * Enregistre l'appareil Android auprès de FCM et transmet le jeton au serveur.
 *
 * Le composant ne fait rien dans un navigateur : le Web Push de la PWA suit un
 * autre chemin, et la coque Capacitor est le seul endroit où le pont natif
 * existe. Toute erreur est avalée : une notification qui ne peut pas être
 * poussée ne doit jamais empêcher l'application de fonctionner.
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

type CapacitorBridge = {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: { PushNotifications?: PushPlugin };
};

declare global {
  interface Window {
    Capacitor?: CapacitorBridge;
  }
}

function dataUrl(payload: unknown): string | null {
  const notification = (payload as { notification?: { data?: Record<string, unknown> } })?.notification;
  const url = notification?.data?.url;
  return typeof url === "string" && url.startsWith("/") ? url : null;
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

    void (async () => {
      try {
        await push.createChannel?.({
          id: "cbab_tournois",
          name: "CBAB Tournois",
          description: "Inscriptions, scores et annonces du club",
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
