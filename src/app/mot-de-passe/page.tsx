import { redirect } from "next/navigation";
import { changePassword, signOut } from "@/app/actions/auth";
import { Field, Notice } from "@/components/ui";
import { getViewer, hasPasswordIdentity } from "@/lib/auth";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  court: "Le mot de passe doit contenir au moins 10 caractères.",
  different: "Les deux saisies ne correspondent pas.",
  actuel: "Le mot de passe actuel est incorrect : changement refusé.",
  origine: "Requête refusée : la demande ne venait pas de l'application.",
};

export default async function PasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ premier?: string; erreur?: string }>;
}) {
  const viewer = await getViewer();
  if (!viewer) redirect("/connexion");
  const hasPassword = await hasPasswordIdentity(viewer.id);

  const params = await searchParams;

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-[420px]">
        <div className="card p-6">
          <h1 className="text-[19px] font-semibold tracking-[-0.01em]">
            {params.premier ? "Choisissez votre mot de passe" : "Changer de mot de passe"}
          </h1>
          <p className="mt-1.5 text-sm text-muted">
            {params.premier
              ? "Un organisateur vous a remis un mot de passe provisoire. Remplacez-le maintenant : lui seul ne doit pas rester valable."
              : "Choisissez un mot de passe d'au moins 10 caractères."}
          </p>

          {params.erreur && ERRORS[params.erreur] ? (
            <div className="mt-4">
              <Notice>{ERRORS[params.erreur]}</Notice>
            </div>
          ) : null}

          <form action={changePassword} className="mt-5 flex flex-col gap-4">
            {hasPassword ? (
              <Field label="Mot de passe actuel" hint="Obligatoire pour confirmer le changement.">
                <input
                  className="input"
                  type="password"
                  name="current"
                  autoComplete="current-password"
                  required
                />
              </Field>
            ) : null}
            <Field label="Nouveau mot de passe" hint="10 caractères minimum.">
              <input
                className="input"
                type="password"
                name="password"
                autoComplete="new-password"
                required
                minLength={10}
              />
            </Field>
            <Field label="Confirmation">
              <input
                className="input"
                type="password"
                name="confirmation"
                autoComplete="new-password"
                required
                minLength={10}
              />
            </Field>
            <button type="submit" className="btn-primary w-full">
              Enregistrer le mot de passe
            </button>
          </form>

          <form action={signOut} className="mt-3">
            <button type="submit" className="btn-quiet w-full">
              Se déconnecter
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
