import { redirect } from "next/navigation";
import { Field, Notice } from "@/components/ui";
import { completeProfile } from "@/app/actions/profile";
import { LEVELS } from "@/domain/badminton";
import { getViewer, needsProfileSetup } from "@/lib/auth";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  profil:
    "Renseignez votre surnom, votre sexe et votre profil sportif : un classement fédéral ou, à défaut, un niveau estimé entre 1 et 10.",
};

export default async function CompleterProfilPage({
  searchParams,
}: {
  searchParams: Promise<{ erreur?: string }>;
}) {
  const viewer = await getViewer();
  if (!viewer) redirect("/connexion");
  const params = await searchParams;

  // Profil déjà complet, ou compte créé sans fournisseur externe : rien à forcer.
  if (!(await needsProfileSetup(viewer))) redirect("/accueil");

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-[460px]">
        <div className="card p-6">
          <h1 className="text-[19px] font-semibold tracking-[-0.01em]">Complétez votre profil</h1>
          <p className="mt-1.5 text-sm text-muted">
            Votre compte vient de Google, Apple ou Freebuff. Il manque le profil sportif : sans lui, les
            tirages ne peuvent pas équilibrer les paires ni former les doubles mixtes. Une seule fois.
          </p>

          {params.erreur && ERRORS[params.erreur] ? (
            <div className="mt-4">
              <Notice>{ERRORS[params.erreur]}</Notice>
            </div>
          ) : null}

          <form action={completeProfile} className="mt-5 flex flex-col gap-4">
            <Field label="Surnom" hint="Nom court utilisé au bord du terrain.">
              <input
                className="input"
                name="alias"
                required
                minLength={2}
                maxLength={40}
                defaultValue={viewer.alias ?? ""}
              />
            </Field>
            <Field label="Sexe">
              <select className="select" name="gender" required defaultValue={viewer.gender ?? ""}>
                <option value="">À choisir</option>
                <option value="female">Femme</option>
                <option value="male">Homme</option>
              </select>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Classement fédéral">
                <select className="select" name="level" defaultValue={viewer.level ?? ""}>
                  <option value="">Aucun</option>
                  {LEVELS.map((level) => (
                    <option key={level} value={level}>
                      {level}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Niveau estimé" hint="1 à 10, si vous n'êtes pas classé.">
                <input
                  className="input"
                  name="weightEstimate"
                  type="number"
                  min={1}
                  max={10}
                  step={0.5}
                  defaultValue={viewer.weightEstimate ?? ""}
                />
              </Field>
            </div>
            <button type="submit" className="btn-primary w-full">
              Enregistrer mon profil
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
