"use client";

import { useState } from "react";

/**
 * Champ mot de passe avec un bouton pour l'afficher en clair. Utile quand on
 * recopie un mot de passe provisoire remis par un organisateur.
 */
export function PasswordField({
  name,
  autoComplete,
  required = true,
  minLength,
  maxLength,
  placeholder,
}: {
  name: string;
  autoComplete?: string;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  placeholder?: string;
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative">
      <input
        className="input pr-[92px]"
        type={visible ? "text" : "password"}
        name={name}
        autoComplete={autoComplete}
        required={required}
        minLength={minLength}
        maxLength={maxLength}
        placeholder={placeholder}
        spellCheck={false}
      />
      <button
        type="button"
        onClick={() => setVisible((current) => !current)}
        className="absolute inset-y-1 right-1 rounded-md px-2.5 text-[12.5px] font-semibold text-accent-dark hover:bg-accent-soft"
        aria-label={visible ? "Masquer le mot de passe" : "Afficher le mot de passe"}
      >
        {visible ? "Masquer" : "Afficher"}
      </button>
    </div>
  );
}
