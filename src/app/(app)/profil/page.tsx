import Link from "next/link";
import { Badge, Card, CardBody, Field, Notice, PageHeader } from "@/components/ui";
import { requireViewer } from "@/lib/auth";
import { rows } from "@/lib/db";
import { decryptField } from "@/lib/crypto";
import { LICENCE_LABELS, LICENCE_STATUSES, LEVELS } from "@/domain/badminton";
import { updateProfile } from "@/app/actions/player";
import { BiometricEnrollment } from "@/components/native-auth";
import { SubmitButton } from "@/components/submit-button";

const MESSAGES: Record<string, string> = {
  ok: "Votre profil est à jour.",
};

const ERRORS: Record<string, string> = {
  nom: "Le nom doit contenir au moins deux caractères.",
};

export default async function ProfilPage({
  searchParams,
}: {
  searchParams: Promise<{ enregistre?: string; erreur?: string }>;
}) {
  const viewer = await requireViewer();
  const query = await searchParams;

  const identityRows = await rows<{ provider: string; email: string | null; last_used_at: number | null }>(
    "SELECT provider, email, last_used_at FROM auth_identities WHERE user_id = ? ORDER BY provider",
    [viewer.id],
  );
  const identities = await Promise.all(
    identityRows.map(async (identity) => ({ ...identity, email: await decryptField(identity.email) })),
  );
  const providerLabels: Record<string, string> = {
    google: "Google",
    apple: "Apple",
    password: "Mot de passe",
    freebuff: "Freebuff",
  };

  return (
    <div>
      <PageHeader title="Mon profil" subtitle="Vos informations sportives et vos moyens de connexion" />

      {query.enregistre && MESSAGES[query.enregistre] ? (
        <div className="mt-4">
          <Notice tone="info">{MESSAGES[query.enregistre]}</Notice>
        </div>
      ) : null}
      {query.erreur && ERRORS[query.erreur] ? (
        <div className="mt-4">
          <Notice>{ERRORS[query.erreur]}</Notice>
        </div>
      ) : null}

      <div className="mt-5 grid gap-3.5 md:grid-cols-2">
        <Card>
          <form action={updateProfile} className="p-5">
            <h2 className="text-[13px] font-semibold text-[#41454f]">Identité</h2>
            <div className="mt-3.5 flex flex-col gap-3.5">
              <Field label="Nom affiché">
                <input className="input" name="name" defaultValue={viewer.name} required minLength={2} />
              </Field>
              <Field label="Alias" hint="Surnom utilisé par le club, facultatif.">
                <input className="input" name="alias" defaultValue={viewer.alias ?? ""} />
              </Field>
              <Field label="Téléphone" hint="Sert à vous joindre au bord du terrain.">
                <input
                  className="input"
                  name="phone"
                  type="tel"
                  defaultValue={viewer.phone ?? ""}
                  placeholder="06 12 34 56 78"
                />
              </Field>
              <div className="grid grid-cols-2 gap-3.5">
                <Field label="Sexe">
                  <select className="select" name="gender" defaultValue={viewer.gender ?? ""}>
                    <option value="">Non précisé</option>
                    <option value="female">Femme</option>
                    <option value="male">Homme</option>
                  </select>
                </Field>
                <Field label="Licence">
                  <select className="select" name="licence" defaultValue={viewer.licence ?? ""}>
                    <option value="">Non précisé</option>
                    {LICENCE_STATUSES.map((licence) => (
                      <option key={licence} value={licence}>
                        {LICENCE_LABELS[licence]}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3.5">
                <Field label="Classement">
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
            </div>
            <div className="mt-4 flex justify-end">
              <SubmitButton label="Enregistrer" />
            </div>
          </form>
        </Card>

        <div className="flex flex-col gap-3.5">
          <CardBody>
            <h2 className="text-[13px] font-semibold text-[#41454f]">Connexion</h2>
            <div className="mt-3 flex flex-col gap-2.5">
              {identities.length === 0 ? (
                <p className="text-[13px] text-muted">Aucun moyen de connexion enregistré.</p>
              ) : (
                identities.map((identity) => (
                  <div key={identity.provider} className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-medium">{providerLabels[identity.provider] ?? identity.provider}</div>
                      <div className="text-xs text-muted">{identity.email ?? "—"}</div>
                    </div>
                    <Badge tone="ok">Actif</Badge>
                  </div>
                ))
              )}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link href="/mot-de-passe" className="btn-ghost">
                Changer de mot de passe
              </Link>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-muted">
              Un organisateur peut aussi vous créer un accès par mot de passe si vous n'utilisez ni
              Google ni Apple.
            </p>
          </CardBody>

          <CardBody>
            <h2 className="text-[13px] font-semibold text-[#41454f]">Application Android</h2>
            <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
              Installez l&apos;application sur le téléphone : icône dans le tiroir, plein écran, même compte.
            </p>
            <Link href="/telecharger" className="btn-ghost mt-3">
              Télécharger l&apos;APK
            </Link>
            <BiometricEnrollment />
          </CardBody>

          <CardBody>
            <h2 className="text-[13px] font-semibold text-[#41454f]">Club</h2>
            <div className="mt-2 text-sm">{viewer.clubName ?? "Aucun club rattaché"}</div>
            <div className="mt-1 text-[13px] text-muted">Compte : {viewer.email}</div>
          </CardBody>
        </div>
      </div>
    </div>
  );
}
