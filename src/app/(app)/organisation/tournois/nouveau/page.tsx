import Link from "next/link";
import { Advanced, Card, Field, Notice, PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { rows } from "@/lib/db";
import { createTournament } from "@/app/actions/organisation";
import { DISCIPLINE_LABELS, DISCIPLINES, FORMATS, FORMAT_HINTS, FORMAT_LABELS } from "@/domain/types";
import {
  DEFAULT_DEFI_LADDERS,
  DEFI_LADDERS,
  DEFI_LADDER_HINTS,
  DEFI_LADDER_LABELS,
} from "@/domain/defi";

const ERRORS: Record<string, string> = {
  nom: "Donnez un nom au tournoi (deux caractères minimum).",
};

export default async function NouveauTournoiPage({
  searchParams,
}: {
  searchParams: Promise<{ erreur?: string }>;
}) {
  await requireStaff();
  const params = await searchParams;
  const venues = await rows<{ id: string; name: string; city: string | null }>(
    "SELECT id, name, city FROM venues WHERE is_active = 1 ORDER BY name",
  );

  return (
    <div>
      <PageHeader
        title="Nouveau tournoi"
        subtitle="Seuls les champs essentiels sont demandés ; le reste reste accessible plus tard."
        action={
          <Link href="/organisation/tournois" className="btn-ghost">
            Annuler
          </Link>
        }
      />

      {params.erreur && ERRORS[params.erreur] ? (
        <div className="mt-4">
          <Notice>{ERRORS[params.erreur]}</Notice>
        </div>
      ) : null}

      <form action={createTournament} className="mt-5">
        <Card className="p-5">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Nom du tournoi">
              <input className="input" name="name" required minLength={2} placeholder="Tournoi de Noël" />
            </Field>
            <Field label="Gymnase">
              <select className="select" name="venueId" defaultValue="">
                <option value="">À préciser</option>
                {venues.map((venue) => (
                  <option key={venue.id} value={venue.id}>
                    {venue.name}
                    {venue.city ? ` — ${venue.city}` : ""}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Date">
              <input className="input" type="date" name="startDate" required />
            </Field>
            <Field label="Heure de début">
              <input className="input" type="time" name="startTime" defaultValue="09:00" />
            </Field>
            <Field label="Format">
              <select className="select" name="format" defaultValue="classic">
                {FORMATS.map((format) => (
                  <option key={format} value={format}>
                    {FORMAT_LABELS[format]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Discipline">
              <select className="select" name="discipline" defaultValue="doubles">
                {DISCIPLINES.map((discipline) => (
                  <option key={discipline} value={discipline}>
                    {DISCIPLINE_LABELS[discipline]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Places" hint="Laisser vide pour ne pas limiter.">
              <input className="input" name="maxParticipants" type="number" min={2} max={256} placeholder="40" />
            </Field>
            <Field label="Terrains">
              <input className="input" name="courtCount" type="number" min={1} max={24} defaultValue={4} />
            </Field>
          </div>

          <div className="mt-4">
            <Field label="Description" hint="Facultatif : consignes, horaires, repas…">
              <textarea className="textarea" name="description" rows={2} />
            </Field>
          </div>

          <div className="mt-4 flex flex-col gap-2.5 text-[13.5px]">
            <label className="flex items-center gap-2">
              <input type="checkbox" name="hasPools" defaultChecked className="h-4 w-4" />
              Jouer des poules avant le tableau
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="registrationApproval" className="h-4 w-4" />
              Valider chaque inscription à la main
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="scoreEntry" value="players" className="h-4 w-4" />
              Laisser les joueurs proposer leur score (confirmation de l'adversaire)
            </label>
          </div>

          <div className="mt-5 rounded-xl border border-line bg-canvas p-4">
            <div className="text-[13px] font-semibold">Tableaux du mode Défi</div>
            <p className="mt-1 text-xs text-muted">
              Utilisés quand le format est « Défi » : cochez les tableaux que ce tournoi ouvre. Chacun a son propre
              classement.
            </p>
            <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
              {DEFI_LADDERS.map((ladder) => (
                <label key={ladder} className="flex items-start gap-2 text-[13.5px]">
                  <input
                    type="checkbox"
                    name="ladders"
                    value={ladder}
                    defaultChecked={DEFAULT_DEFI_LADDERS.includes(ladder)}
                    className="mt-0.5 h-4 w-4 shrink-0"
                  />
                  <span>
                    <span className="font-medium">{DEFI_LADDER_LABELS[ladder]}</span>
                    <span className="block text-xs text-muted">{DEFI_LADDER_HINTS[ladder]}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>

          <Advanced>
            <div className="grid gap-4 md:grid-cols-3">
              <Field label="Poules">
                <input className="input" name="poolCount" type="number" min={1} max={16} defaultValue={2} />
              </Field>
              <Field label="Points par set">
                <input className="input" name="pointsPerSet" type="number" min={1} max={30} defaultValue={21} />
              </Field>
              <Field label="Rondes (ronde continue)">
                <input className="input" name="roundCount" type="number" min={1} max={12} defaultValue={6} />
              </Field>
              <Field label="Paires">
                <select className="select" name="pairsRotation" defaultValue="rotating">
                  <option value="rotating">Reformées à chaque ronde</option>
                  <option value="fixed">Fixes tout du long</option>
                </select>
              </Field>
            </div>
          </Advanced>

          <div className="mt-5 flex items-center justify-between gap-3">
            <p className="text-xs text-muted">{FORMAT_HINTS.classic}</p>
            <button type="submit" className="btn-primary">
              Créer le tournoi
            </button>
          </div>
        </Card>
      </form>
    </div>
  );
}
