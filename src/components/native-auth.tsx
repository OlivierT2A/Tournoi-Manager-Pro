"use client";

import { useEffect, useState, type ReactNode } from "react";

/**
 * Ponts vers la coque Android (Capacitor).
 *
 * Aucun de ces composants ne fait quoi que ce soit dans un navigateur : ils ne
 * s'activent que si `Capacitor.isNativePlatform()` est vrai. Google refuse sa
 * page de connexion dans une WebView, d'où l'ouverture du flux dans le
 * navigateur du téléphone puis le retour par le schéma `fr.cbab.tournois`.
 */

type Bridge = {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: Record<string, unknown>;
};

type AppPlugin = {
  addListener?: (
    event: string,
    handler: (payload: { url?: string }) => void,
  ) => Promise<{ remove: () => void }> | { remove: () => void };
};

type BrowserPlugin = {
  open?: (options: { url: string; presentationStyle?: string }) => Promise<void>;
};

type BiometricPlugin = {
  checkBiometry?: () => Promise<{ isAvailable?: boolean; biometryType?: number; strongBiometryIsAvailable?: boolean }>;
  authenticate?: (options?: Record<string, unknown>) => Promise<void>;
};

const SCHEME = "fr.cbab.tournois";
export const DEVICE_TOKEN_KEY = "cbab.device.token";

function bridge(): Bridge | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { Capacitor?: Bridge }).Capacitor;
}

function plugin<T>(name: string): T | undefined {
  return bridge()?.Plugins?.[name] as T | undefined;
}

export function isNativeApp(): boolean {
  return Boolean(bridge()?.isNativePlatform?.());
}

/** Reçoit le retour du navigateur système et ouvre la session dans l'application. */
export function NativeAuthBridge() {
  useEffect(() => {
    if (!isNativeApp()) return;
    const app = plugin<AppPlugin>("App");
    if (!app?.addListener) return;

    const handle = app.addListener("appUrlOpen", (payload) => {
      const url = payload?.url;
      if (!url || !url.startsWith(`${SCHEME}://auth`)) return;
      try {
        const code = new URL(url).searchParams.get("code");
        if (code) window.location.replace(`/api/app/session?code=${encodeURIComponent(code)}`);
      } catch {
        // URL inattendue : on laisse l'application telle quelle.
      }
    });

    return () => {
      if (handle && typeof (handle as Promise<unknown>).then === "function") {
        void (handle as Promise<{ remove: () => void }>).then((resolved) => resolved?.remove?.()).catch(() => undefined);
      } else {
        (handle as { remove?: () => void })?.remove?.();
      }
    };
  }, []);

  return null;
}

/**
 * Lien sortant : dans l'application, il ouvre le navigateur du téléphone (avec
 * `app=1` pour que le retour ramène un code), dans un navigateur il reste un
 * lien ordinaire.
 */
export function NativeExternalLink({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: ReactNode;
}) {
  const [native, setNative] = useState(false);
  useEffect(() => {
    setNative(isNativeApp());
  }, []);

  if (!native) {
    return (
      <a href={href} className={className}>
        {children}
      </a>
    );
  }

  return (
    <a
      href={href}
      className={className}
      onClick={(event) => {
        const browser = plugin<BrowserPlugin>("Browser");
        if (!browser?.open) return;
        event.preventDefault();
        const separator = href.includes("?") ? "&" : "?";
        void browser.open({ url: `${window.location.origin}${href}${separator}app=1` });
      }}
    >
      {children}
    </a>
  );
}

/**
 * Déverrouillage par empreinte ou visage quand l'appareil a été autorisé une
 * première fois. Le jeton n'est présent que sur ce téléphone.
 */
export function BiometricUnlock() {
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isNativeApp()) return;
    try {
      setAvailable(Boolean(window.localStorage.getItem(DEVICE_TOKEN_KEY)));
    } catch {
      setAvailable(false);
    }
  }, []);

  if (!available) return null;

  const unlock = async () => {
    const biometric = plugin<BiometricPlugin>("BiometricAuth");
    if (!biometric?.authenticate) return;
    setBusy(true);
    try {
      await biometric.authenticate({
        reason: "Déverrouillez CBAB Tournois",
        title: "CBAB Tournois",
        subtitle: "Empreinte ou visage",
        cancelTitle: "Utiliser un mot de passe",
      });
      const token = window.localStorage.getItem(DEVICE_TOKEN_KEY);
      if (token) window.location.replace(`/api/app/session?token=${encodeURIComponent(token)}`);
    } catch {
      // Refus ou échec : le formulaire de mot de passe reste disponible.
    } finally {
      setBusy(false);
    }
  };

  return (
    <button type="button" onClick={unlock} disabled={busy} className="btn-ghost mt-3 w-full">
      {busy ? "Vérification…" : "Déverrouiller avec l'empreinte ou le visage"}
    </button>
  );
}

/** Carte du profil : active ou désactive le déverrouillage biométrique. */
export function BiometricEnrollment() {
  const [state, setState] = useState<"unknown" | "off" | "on" | "unsupported" | "busy">("unknown");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isNativeApp()) {
      setState("unsupported");
      return;
    }
    try {
      setState(window.localStorage.getItem(DEVICE_TOKEN_KEY) ? "on" : "off");
    } catch {
      setState("off");
    }
  }, []);

  if (state === "unknown" || state === "unsupported") return null;

  const enable = async () => {
    const biometric = plugin<BiometricPlugin>("BiometricAuth");
    if (!biometric?.checkBiometry || !biometric.authenticate) {
      setError("La biométrie n'est pas disponible sur ce téléphone.");
      return;
    }
    setState("busy");
    setError(null);
    try {
      const check = await biometric.checkBiometry();
      if (!check?.isAvailable) {
        setError("Aucune empreinte ni reconnaissance faciale n'est configurée sur ce téléphone.");
        return;
      }
      await biometric.authenticate({
        reason: "Activez le déverrouillage rapide du club",
        title: "CBAB Tournois",
        subtitle: "Confirmez votre empreinte ou votre visage",
        cancelTitle: "Plus tard",
      });
      const response = await fetch("/api/app/token", { method: "POST" });
      if (!response.ok) throw new Error("token");
      const data = (await response.json()) as { token?: string };
      if (!data.token) throw new Error("token");
      window.localStorage.setItem(DEVICE_TOKEN_KEY, data.token);
      setState("on");
    } catch {
      setError("Le déverrouillage rapide n'a pas pu être activé.");
      setState("off");
    }
  };

  const disable = () => {
    try {
      window.localStorage.removeItem(DEVICE_TOKEN_KEY);
    } catch {
      // Rien à effacer si le stockage est indisponible.
    }
    setState("off");
  };

  return (
    <div className="mt-3 rounded-xl border border-line bg-canvas px-3.5 py-3">
      <div className="text-[13px] font-semibold">Déverrouillage rapide</div>
      <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
        {state === "on"
          ? "Activé sur ce téléphone : l'application propose votre empreinte ou votre visage au lieu du mot de passe."
          : "Après une première connexion, ouvrez l'application avec votre empreinte ou votre visage."}
      </p>
      {error ? <p className="mt-1 text-[12px] text-danger">{error}</p> : null}
      <div className="mt-2 flex flex-wrap gap-2">
        {state === "on" ? (
          <button type="button" onClick={disable} className="btn-quiet text-danger">
            Désactiver sur ce téléphone
          </button>
        ) : (
          <button type="button" onClick={enable} disabled={state === "busy"} className="btn-ghost">
            {state === "busy" ? "Activation…" : "Activer l'empreinte ou le visage"}
          </button>
        )}
      </div>
    </div>
  );
}
