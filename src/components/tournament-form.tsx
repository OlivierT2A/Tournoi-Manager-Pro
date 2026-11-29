import { Advanced, Card, Field, Notice } from "@/components/ui";
import {
  DISCIPLINES,
  DISCIPLINE_LABELS,
  FORMATS,
  FORMAT_LABELS,
  type Discipline,
  type TournamentFormat,
} from "@/domain/types";
import { DEFAULT_DEFI_LADDERS, DEFI_LADDERS, DEFI_LADDER_HINTS, DEFI_LADDER_LABELS } from "@/domain/defi";

export type TournamentFormValues = {
  id?: string;
  name?: string;
  venueId?: string;
  startDate?: string;
  startTime?: string;
  description?: string;
  format?: TournamentFormat;
  discipline?: Discipline;
  maxParticipants?: number | null;
  courtCount?: number;
  hasPools?: boolean;
  registrationApproval?: boolean;
  scoreEntryPlayers?: boolean;
  poolCount?: number;
  pointsPerSet?: number;
  roundCount?: number;
  pairsRotation?: "fixed" | "rotating";
  ladders?: string[];
};

/**
 * Un seul formulaire pour créer et modifier un tournoi : les deux écrans
 * proposent donc exactement les mêmes réglages, et une évolution n'en oublie
 * jamais un. Les champs structurels sont figés dès que la structure est
 * générée, puisque les matchs existants en dépendent.
 */
export function TournamentForm({
  action,
  venues,
  values = {},
  submitLabel,
  capacityHelp,
  lockedStructure = false,
}: {
  action: (formData: FormData) => Promise<void>;
  venues: Array<{ id: string; name: string; city: string | null }>;
  values?: TournamentFormValues;
  submitLabel: string;
  capacityHelp: string;
  lockedStructure?: boolean;
}) {
  const data = {
    format: values.format ?? "classic",
    discipline: values.discipline ?? "doubles",
    venueId: values.venueId ?? "",
    courtCount: values.courtCount ?? 4,
    hasPools: values.hasPools ?? true,
    registrationApproval: values.registrationApproval ?? false,
    scoreEntryPlayers: values.scoreEntryPlayers ?? false,
    poolCount: values.poolCount ?? 2,
    pointsPerSet: values.pointsPerSet ?? 21,
    roundCount: values.roundCount ?? 6,
    pairsRotation: values.pairsRotation ?? "rotating",
    ladders: values.ladders ?? [...DEFAULT_DEFI_LADDERS],
  };

  return (
    <form action={action}>
      {values.id ? <input type="hidden" name="tournamentId" value={values.id} /> : null}
      <Card className="p-5">
        {lockedStructure ? (
          <div className="mb-4">
            <Notice>
              La structure de ce tournoi est déjà générée : le format, la discipline, les poules et les rondes restent
              figés pour ne pas casser les matchs existants. Le nom, la date, le gymnase, le plafond de joueurs et les
              options d&apos;inscription restent modifiables.
            </Notice>
          </div>
        ) : null}

        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Nom du tournoi">
            <input
              className="input"
              name="name"
              required
              minLength={2}
              defaultValue={values.name ?? ""}
              placeholder="Tournoi de Noël"
            />
          </Field>
          <Field label="Gymnase">
            <select className="select" name="venueId" defaultValue={data.venueId}>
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
            <input className="input" type="date" name="startDate" required defaultValue={values.startDate ?? ""} />
          </Field>
          <Field label="Heure de début">
            <input className="input" type="time" name="startTime" defaultValue={values.startTime ?? "09:00"} />
          </Field>
          <Field label="Format">
            <select className="select" name="format" defaultValue={data.format} disabled={lockedStructure}>
              {FORMATS.map((format) => (
                <option key={format} value={format}>
                  {FORMAT_LABELS[format]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Discipline">
            <select className="select" name="discipline" defaultValue={data.discipline} disabled={lockedStructure}>
              {DISCIPLINES.map((discipline) => (
                <option key={discipline} value={discipline}>
                  {DISCIPLINE_LABELS[discipline]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Places" hint={capacityHelp}>
            <input
              className="input"
              name="maxParticipants"
              type="number"
              min={2}
              max={256}
              placeholder="Laisser vide pour ne pas limiter"
              defaultValue={values.maxParticipants ?? ""}
            />
          </Field>
          <Field label="Terrains">
            <input
              className="input"
              name="courtCount"
              type="number"
              min={1}
              max={24}
              defaultValue={data.courtCount}
            />
          </Field>
        </div>

        <div className="mt-4">
          <Field label="Description" hint="Facultatif : consignes, horaires, repas…">
            <textarea className="textarea" name="description" rows={2} defaultValue={values.description ?? ""} />
          </Field>
        </div>

        <div className="mt-4 flex flex-col gap-2.5 text-[13.5px]">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              name="hasPools"
              defaultChecked={data.hasPools}
              disabled={lockedStructure}
              className="h-4 w-4"
            />
            Jouer des poules avant le tableau
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              name="registrationApproval"
              defaultChecked={data.registrationApproval}
              className="h-4 w-4"
            />
            Valider chaque inscription à la main
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              name="scoreEntry"
              value="players"
              defaultChecked={data.scoreEntryPlayers}
              className="h-4 w-4"
            />
            Laisser les joueurs proposer leur score (confirmation de l&apos;adversaire)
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
                  defaultChecked={data.ladders.includes(ladder)}
                  disabled={lockedStructure}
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
              <input
                className="input"
                name="poolCount"
                type="number"
                min={1}
                max={16}
                defaultValue={data.poolCount}
                disabled={lockedStructure}
              />
            </Field>
            <Field label="Points par set">
              <input
                className="input"
                name="pointsPerSet"
                type="number"
                min={1}
                max={30}
                defaultValue={data.pointsPerSet}
              />
            </Field>
            <Field label="Rondes (ronde continue)">
              <input
                className="input"
                name="roundCount"
                type="number"
                min={1}
                max={12}
                defaultValue={data.roundCount}
                disabled={lockedStructure}
              />
            </Field>
            <Field label="Paires">
              <select className="select" name="pairsRotation" defaultValue={data.pairsRotation} disabled={lockedStructure}>
                <option value="rotating">Reformées à chaque ronde</option>
                <option value="fixed">Fixes tout du long</option>
              </select>
            </Field>
          </div>
        </Advanced>

        <div className="mt-5 flex items-center justify-between gap-3">
          <p className="text-xs text-muted">{capacityHelp}</p>
          <button type="submit" className="btn-primary">
            {submitLabel}
          </button>
        </div>
      </Card>
    </form>
  );
}
