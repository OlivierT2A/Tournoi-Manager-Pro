"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

const DISMISS_KEY = "cbab.android.banner.dismissed";

/**
 * Proposition d'installation sur téléphone Android.
 *
 * Le lien de la barre latérale est masqué sous 768 px : sans cette bannière,
 * un joueur connecté sur son téléphone ne voit jamais l'application du club.
 * Elle disparaît si l'application native est déjà utilisée (Capacitor), si le
 * site tourne déjà en mode installé, et après un refus explicite.
 */
export function AndroidAppBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(DISMISS_KEY) === "1") return;
      const capacitor = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
      if (capacitor?.isNativePlatform?.()) return;
      if (window.matchMedia("(display-mode: standalone)").matches) return;
      if (!/Android/i.test(navigator.userAgent)) return;
      setVisible(true);
    } catch {
      // Stockage ou media query indisponible : on n'affiche rien.
    }
  }, []);

  if (!visible) return null;

  return (
    <div className="mb-4 flex items-center gap-3 rounded-xl border border-line bg-card px-4 py-3 md:hidden">
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-semibold">Application du club</div>
        <p className="mt-0.5 text-[12px] leading-relaxed text-muted">
          Installez l&apos;APK : icône, plein écran, notifications.
        </p>
      </div>
      <Link href="/telecharger" className="btn-primary h-9 shrink-0 px-3 text-[12.5px]">
        Installer
      </Link>
      <button
        type="button"
        aria-label="Masquer cette proposition"
        onClick={() => {
          try {
            window.localStorage.setItem(DISMISS_KEY, "1");
          } catch {
            // Le masquage reste valable pour la visite en cours.
          }
          setVisible(false);
        }}
        className="shrink-0 px-1 text-[15px] leading-none text-muted"
      >
        ×
      </button>
    </div>
  );
}
