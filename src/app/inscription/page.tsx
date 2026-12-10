import Link from "next/link";
import { redirect } from "next/navigation";
import { signUp } from "@/app/actions/auth";
import { BrandLogo } from "@/components/brand-logo";
import { Field, Notice } from "@/components/ui";
import { PasswordField } from "@/components/password-field";
import { LEVELS } from "@/domain/badminton";
import { getViewer } from "@/lib/auth";
import { enabledProviders } from "@/lib/oauth";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  champs:
    "Vérifiez votre nom, votre e-mail et votre mot de passe : 10 caractères minimum, identiques dans les deux champs.",
  existe: "Un compte utilise déjà cette adresse. Connectez-vous plutôt, ou utilisez « Mot de passe oublié » auprès d'un organisateur.",
  trop: "Trop de comptes créés depuis cet appareil. Réessayez dans une heure, ou connectez-vous avec Google.",
  origine: "Inscription refusée : la demande ne venait pas de l'application.",
  profil:
    "Renseignez votre surnom, votre sexe et votre profil sportif : un classement fédéral ou, à défaut, un niveau estimé entre 1 et 10.",
};

const PROVIDERS: Array<{ id: "google" | "apple"; label: string }> = [
  { id: "google", label: "Continuer avec Google" },
  { id: "apple", label: "Continuer avec Apple" },
];

export default async function SignUpPage({
  searchParams,
}: {
  searchParams: Promise<{ erreur?: string }>;
}) {
  const viewer = await getViewer();
  if (viewer) redirect("/accueil");

  const params = await searchParams;
  const providers = enabledProviders();

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-[400px]">
        <div className="mb-6 flex items-center gap-3">
          <BrandLogo size={44} />
          <div>
            <div className="text-[17px] font-semibold tracking-[-0.01em]">CBAB Tournois</div>
            <div className="text-[13px] text-muted">Tournois de badminton du club</div>
          </div>
        </div>

        <div className="card p-6">
          <h1 className="text-[19px] font-semibold tracking-[-0.01em]">Créer un compte</h1>
          <p className="mt-1.5 text-sm text-muted">
            Quelques secondes suffisent : votre compte vous suivra sur le web et sur votre téléphone.
          </p>

          {params.erreur && ERRORS[params.erreur] ? (
            <div className="mt-4">
              <Notice>{ERRORS[params.erreur]}</Notice>
            </div>
          ) : null}

          {providers.length > 0 ? (
            <div className="mt-5 flex flex-col gap-2">
              {PROVIDERS.filter((provider) => providers.includes(provider.id)).map((provider) => (
                <Link key={provider.id} href={`/api/auth/${provider.id}/start`} className="btn-ghost w-full">
                  {provider.label}
                </Link>
              ))}
              <div className="my-1 flex items-center gap-3 text-xs text-muted">
                <span className="h-px flex-1 bg-line" />
                ou avec un mot de passe
                <span className="h-px flex-1 bg-line" />
              </div>
            </div>
          ) : null}

          <form action={signUp} className="mt-5 flex flex-col gap-4">
            <Field label="Nom affiché" hint="Tel qu'il apparaîtra dans les tableaux.">
              <input
                className="input"
                type="text"
                name="name"
                autoComplete="name"
                required
                minLength={2}
                maxLength={80}
              />
            </Field>
            <Field label="E-mail">
              <input
                className="input"
                type="email"
                name="email"
                autoComplete="email"
                required
                placeholder="prenom@exemple.fr"
              />
            </Field>
            <Field label="Surnom" hint="Nom court utilisé au bord du terrain.">
              <input className="input" name="alias" required minLength={2} maxLength={40} />
            </Field>
            <Field label="Sexe" hint="Sert aux tableaux hommes, dames et au double mixte.">
              <select className="select" name="gender" required defaultValue="">
                <option value="">À choisir</option>
                <option value="female">Femme</option>
                <option value="male">Homme</option>
              </select>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Classement fédéral">
                <select className="select" name="level" defaultValue="">
                  <option value="">Aucun</option>
                  {LEVELS.map((level) => (
                    <option key={level} value={level}>
                      {level}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Niveau estimé" hint="1 à 10, si vous n'êtes pas classé.">
                <input className="input" name="weightEstimate" type="number" min={1} max={10} step={0.5} />
              </Field>
            </div>
            <p className="text-[12.5px] leading-relaxed text-muted">
              Le sexe et le classement (ou le niveau estimé) sont obligatoires : ils servent à équilibrer les paires et à former les tableaux.
            </p>
            <Field label="Mot de passe" hint="10 caractères minimum.">
              <PasswordField name="password" autoComplete="new-password" minLength={10} />
            </Field>
            <Field label="Confirmation">
              <PasswordField name="confirmation" autoComplete="new-password" minLength={10} />
            </Field>
            <button type="submit" className="btn-primary w-full">
              Créer mon compte
            </button>
          </form>

          <p className="mt-4 text-[12.5px] leading-relaxed text-muted">
            Vous rejoignez le club comme joueur. Un organisateur pourra ensuite vous confier un rôle
            d'arbitre ou d'organisation.
          </p>
        </div>

        <p className="mt-4 text-center text-[13px] text-muted">
          Déjà inscrit ?{" "}
          <Link href="/connexion" className="font-semibold text-accent-dark">
            Se connecter
          </Link>
        </p>
      </div>
    </div>
  );
}
