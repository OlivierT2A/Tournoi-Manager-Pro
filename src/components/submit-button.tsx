"use client";

import { useFormStatus } from "react-dom";

/**
 * Bouton d'envoi qui montre tout de suite que le formulaire part : sans cela,
 * un serveur lent laisse croire que l'appui n'a pas été pris en compte.
 */
export function SubmitButton({
  label,
  pendingLabel = "Enregistrement…",
  className = "btn-primary",
}: {
  label: string;
  pendingLabel?: string;
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending} aria-busy={pending}>
      {pending ? pendingLabel : label}
    </button>
  );
}
