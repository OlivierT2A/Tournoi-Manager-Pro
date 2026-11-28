import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";

/** Longueur minimale d'un mot de passe, partagée par tous les formulaires. */
export const MIN_PASSWORD_LENGTH = 8;

/**
 * Champ de mot de passe avec un œil pour l'afficher en clair : on vérifie ce
 * qu'on tape, surtout quand la saisie se fait sur un téléphone, au bord d'un
 * terrain.
 */
export function PasswordInput({
  id,
  name,
  value,
  onChange,
  placeholder = "••••••••",
  autoComplete = "new-password",
  disabled,
  required = true,
  minLength,
  className,
}: {
  id?: string;
  name?: string;
  /** Contrôlé dès que `onChange` est fourni. */
  value?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  autoComplete?: string;
  disabled?: boolean;
  required?: boolean;
  minLength?: number;
  className?: string;
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative">
      <Input
        id={id}
        name={name}
        type={visible ? "text" : "password"}
        value={value}
        onChange={onChange ? (event) => onChange(event.target.value) : undefined}
        placeholder={placeholder}
        autoComplete={autoComplete}
        disabled={disabled}
        required={required}
        minLength={minLength}
        className={cn("pr-10", className)}
      />
      <button
        type="button"
        onClick={() => setVisible((current) => !current)}
        aria-label={
          visible ? "Masquer le mot de passe" : "Afficher le mot de passe"
        }
        title={visible ? "Masquer le mot de passe" : "Afficher le mot de passe"}
        className="absolute inset-y-0 right-0 flex w-10 cursor-pointer items-center justify-center rounded-r-md text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}

/**
 * Vérifie un mot de passe et sa confirmation. Renvoie le message d'erreur à
 * afficher, ou `null` quand tout est bon : la double saisie est obligatoire
 * avant qu'un nouveau mot de passe ne soit pris en compte.
 */
export function checkPasswordPair(
  password: string,
  confirmation: string,
): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Le mot de passe doit contenir au moins ${MIN_PASSWORD_LENGTH} caractères.`;
  }
  if (password !== confirmation) {
    return "Les deux mots de passe ne sont pas identiques.";
  }
  return null;
}

/** Libellé + champ + aide : le bloc de mot de passe des formulaires. */
export function PasswordField({
  id,
  name,
  value,
  onChange,
  label = "Mot de passe",
  hint,
  disabled,
  autoComplete = "new-password",
  placeholder,
}: {
  id: string;
  name?: string;
  value?: string;
  onChange?: (value: string) => void;
  label?: string;
  hint?: string;
  disabled?: boolean;
  autoComplete?: string;
  placeholder?: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <PasswordInput
        id={id}
        name={name}
        value={value}
        onChange={onChange}
        autoComplete={autoComplete}
        disabled={disabled}
        minLength={MIN_PASSWORD_LENGTH}
        placeholder={placeholder ?? `${MIN_PASSWORD_LENGTH} caractères minimum`}
      />
      {hint ? <p className="text-[11px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
