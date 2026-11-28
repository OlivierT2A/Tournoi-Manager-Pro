"use client";

import { useEffect } from "react";

export function RegisterServiceWorker() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    if (process.env.NODE_ENV !== "production") return;
    const timer = window.setTimeout(() => {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // L'application reste utilisable sans service worker.
      });
    }, 1200);
    return () => window.clearTimeout(timer);
  }, []);

  return null;
}
