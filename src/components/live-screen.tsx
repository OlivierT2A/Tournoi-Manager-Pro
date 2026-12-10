"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { clockLabel, clockRemainingMs } from "@/domain/series";

/** Chrono de la série : un seul temps pour tous les terrains. */
export function LiveClock({
  endsAt,
  className = "",
}: {
  endsAt: number | null;
  className?: string;
}) {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    setNow(Date.now());
    if (endsAt === null) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [endsAt]);

  if (endsAt === null) return <span className={className}>—</span>;
  const current = now ?? endsAt;
  const late = current >= endsAt;
  return (
    <span className={`tabular-nums ${className}`} suppressHydrationWarning>
      {late ? "00:00" : clockLabel(clockRemainingMs(endsAt, current))}
    </span>
  );
}

/** Rafraîchit la page toutes les quelques secondes, sans action de l'utilisateur. */
export function AutoRefresh({ seconds = 5 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const timer = window.setInterval(() => router.refresh(), seconds * 1000);
    return () => window.clearInterval(timer);
  }, [router, seconds]);
  return null;
}

/** Masque la barre du navigateur quand la fenêtre est sur le second écran. */
export function FullScreenButton() {
  return (
    <button
      type="button"
      className="btn-ghost"
      onClick={() => {
        if (document.fullscreenElement) {
          void document.exitFullscreen();
        } else {
          void document.documentElement.requestFullscreen();
        }
      }}
    >
      Plein écran
    </button>
  );
}
