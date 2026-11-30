import Link from "next/link";
import { redirect } from "next/navigation";
import { signIn } from "@/app/actions/auth";
import { BrandLogo } from "@/components/brand-logo";
import { Field, Notice } from "@/components/ui";
import { getViewer } from "@/lib/auth";
import { BiometricUnlock, NativeExternalLink } from "@/components/native-auth";
import { enabledProviders } from "@/lib/oauth";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  identifiants: "E-mail ou mot de passe incorrect.",
  champs: "Renseignez votre e-mail et votre mot de passe.",
  bloque: "Trop de tentatives depuis cet appareil. Réessayez dans quinze minutes, ou utilisez un autre réseau.",
  origine: "Connexion refusée : la demande ne venait pas de l'application.",
  etat: "La connexion a expiré, recommencez.",
  fournisseur: "Ce moyen de connexion n'est pas disponible.",
  app: "La connexion depuis l'application a échoué. Recommencez depuis l'écran de connexion.",
};

const PROVIDERS: Array<{ id: "google" | "apple"; label: string }> = [
  { id: "google", label: "Continuer avec Google" },
  { id: "apple", label: "Continuer avec Apple" },
];

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ erreur?: string }>;
}) {
  const viewer = await getViewer();
  if (viewer) redirect("/accueil");

  const params = await searchParams;
  const providers = enabledProviders();
  const isDev = process.env.NODE_ENV !== "production";
  const missingProviders = PROVIDERS.filter((provider) => !providers.includes(provider.id));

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
          <h1 className="text-[19px] font-semibold tracking-[-0.01em]">Connexion</h1>
          <p className="mt-1.5 text-sm text-muted">
            Votre compte vous suit sur le web, sur votre téléphone et au bord du terrain.
          </p>

          {params.erreur && ERRORS[params.erreur] ? (
            <div className="mt-4">
              <Notice>{ERRORS[params.erreur]}</Notice>
            </div>
          ) : null}

          <BiometricUnlock />

          <div className="mt-5 flex flex-col gap-2">
            {PROVIDERS.map((provider) =>
              providers.includes(provider.id) ? (
                <NativeExternalLink
                  key={provider.id}
                  href={`/api/auth/${provider.id}/start`}
                  className="btn-ghost w-full"
                >
                  {provider.label}
                </NativeExternalLink>
              ) : (
                <span
                  key={provider.id}
                  aria-disabled="true"
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-line bg-canvas px-4 text-sm font-semibold text-[#9aa0ae]"
                >
                  {provider.label}
                  <span className="text-[11px] font-medium">bientôt</span>
                </span>
              ),
            )}
            {missingProviders.length > 0 ? (
              <p className="text-[12px] leading-relaxed text-muted">
                Google et Apple s'activent dès que le club a enregistré ses identifiants
                {isDev ? " (voir docs/OAUTH.md)" : ""}.
              </p>
            ) : null}
            <div className="my-1 flex items-center gap-3 text-xs text-muted">
              <span className="h-px flex-1 bg-line" />
              ou avec votre mot de passe
              <span className="h-px flex-1 bg-line" />
            </div>
          </div>

          <form action={signIn} className="mt-5 flex flex-col gap-4">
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
            <Field label="Mot de passe">
              <input
                className="input"
                type="password"
                name="password"
                autoComplete="current-password"
                required
                minLength={1}
              />
            </Field>
            <button type="submit" className="btn-primary w-full">
              Se connecter
            </button>
          </form>

          <div className="mt-4 rounded-xl border border-line bg-canvas px-4 py-3">
            <p className="text-[13px] font-semibold">Pas encore de compte ?</p>
            <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">
              Créez-le vous-même, sans attendre qu'un organisateur s'en occupe.
            </p>
            <Link href="/inscription" className="btn-ghost mt-2.5 w-full">
              Créer un compte
            </Link>
          </div>
        </div>

        <div className="mt-4 rounded-xl border border-line bg-card px-4 py-3">
          <p className="text-[13px] font-semibold">Application Android</p>
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">
            Installez l&apos;APK du club : icône sur le téléphone, plein écran, notifications des matchs.
          </p>
          <Link href="/telecharger" className="btn-ghost mt-2.5 w-full">
            Télécharger l&apos;APK
          </Link>
        </div>

        {isDev ? (
          <div className="mt-4 rounded-xl border border-line bg-card px-4 py-3 text-[12.5px] text-muted">
            <span className="font-semibold text-ink">Compte de démonstration</span> —{" "}
            admin@cbab.fr / Cbab2026!! (environnement de développement uniquement)
          </div>
        ) : null}
      </div>
    </div>
  );
}
