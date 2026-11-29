import Link from "next/link";
import type { Metadata } from "next";
import { BrandLogo } from "@/components/brand-logo";

export const metadata: Metadata = {
  title: "Application Android — CBAB Tournois",
  description: "Télécharger l'application Android du CBAB Tournois (APK signé, installation directe).",
};

const APK = {
  version: "1.1.0",
  versionCode: 2,
  size: "4,4 Mo",
  href: "/download/cbab-tournois-1.1.0.apk",
  fingerprint: "7E:63:E4:83:17:E2:4A:19:36:2D:DA:BB:7D:4C:9C:C5:C2:DA:BB:22:F8:B3:88:A1:14:94:1A:A9:75:23:B2:2C",
} as const;

const STEPS: Array<{ title: string; body: string }> = [
  {
    title: "Télécharger le fichier",
    body: "Le bouton ci-dessus enregistre « cbab-tournois-1.1.0.apk » dans vos téléchargements. Acceptez l'avertissement de Chrome si votre téléphone demande confirmation.",
  },
  {
    title: "Ouvrir le fichier",
    body: "Touchez la notification de téléchargement, ou ouvrez Fichiers → Téléchargements, puis touchez l'APK.",
  },
  {
    title: "Autoriser l'installation",
    body: "Android demande une fois d'autoriser « Installer des applications inconnues » pour Chrome (ou Fichiers). Le réglage se trouve ensuite dans Paramètres → Applications → Accès spéciaux.",
  },
  {
    title: "Installer puis se connecter",
    body: "Touchez « Installer », ouvrez CBAB Tournois et connectez-vous avec votre compte habituel : l'application affiche la même base que le site.",
  },
];

export default function TelechargerPage() {
  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-[460px]">
        <div className="mb-6 flex items-center gap-3">
          <BrandLogo size={44} />
          <div>
            <div className="text-[17px] font-semibold tracking-[-0.01em]">CBAB Tournois</div>
            <div className="text-[13px] text-muted">Application Android</div>
          </div>
        </div>

        <div className="card p-6">
          <h1 className="text-[19px] font-semibold tracking-[-0.01em]">Installer l&apos;application</h1>
          <p className="mt-1.5 text-sm leading-relaxed text-muted">
            La même application que le site, avec son icône dans le tiroir et sans barre d&apos;adresse.
            L&apos;installation se fait directement depuis cette page, sans passer par le Play Store.
          </p>

          <a href={APK.href} download={`cbab-tournois-${APK.version}.apk`} className="btn-primary mt-5 w-full">
            Télécharger l&apos;APK · {APK.size}
          </a>
          <p className="mt-2 text-center text-[12px] text-muted">
            Version {APK.version} (code {APK.versionCode}) · Android 7.0 et plus · signée par le club
          </p>

          <ol className="mt-5 flex flex-col gap-3.5 border-t border-line-soft pt-4">
            {STEPS.map((step, index) => (
              <li key={step.title} className="flex gap-3">
                <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-accent-soft text-[12px] font-semibold text-accent-dark">
                  {index + 1}
                </span>
                <span>
                  <span className="block text-[13.5px] font-semibold">{step.title}</span>
                  <span className="mt-0.5 block text-[12.5px] leading-relaxed text-muted">{step.body}</span>
                </span>
              </li>
            ))}
          </ol>

          <div className="mt-5 rounded-xl border border-line bg-canvas px-4 py-3">
            <p className="text-[12.5px] leading-relaxed text-muted">
              <span className="font-semibold text-ink">Sur iPhone</span> — pas d&apos;APK : ouvrez le site dans
              Safari puis « Sur l&apos;écran d&apos;accueil ». L&apos;application s&apos;installe de la même façon,
              sans magasin.
            </p>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between gap-3 text-[12.5px] text-muted">
          <Link href="/connexion" className="font-semibold text-accent-dark">
            Aller à la connexion
          </Link>
          <span className="truncate" title={APK.fingerprint}>
            SHA-256 {APK.fingerprint.slice(0, 11)}…
          </span>
        </div>
      </div>
    </div>
  );
}
