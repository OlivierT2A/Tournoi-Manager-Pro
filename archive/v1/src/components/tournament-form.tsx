import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useAuth } from "@/hooks/use-auth";
import { isAdmin } from "@/lib/account";
import {
  INTERCLUB_DISCIPLINES,
  disciplineLabel,
} from "@/lib/badminton";
import {
  CHAMPIONSHIP_DISCIPLINES,
  DISCIPLINE_HINTS,
  DISCIPLINE_LABELS,
  FORMAT_HINTS,
  FORMAT_LABELS,
  LEAGUE_DISCIPLINE_LABELS,
  PAIRING_HINTS,
  PAIRING_LABELS,
  PAIRS_ROTATION_LABELS,
  REGISTRATION_APPROVAL_HINTS,
  SCORE_ENTRY_HINTS,
  SCORE_ENTRY_LABELS,
  SCORING_MODE_LABELS,
  STATUS_LABELS,
  TEAM_FORMATION_LABELS,
  defaultSettings,
  type Discipline,
  type LeagueDiscipline,
  type TournamentFormat,
  type TournamentSettings,
  type TournamentStatus,
} from "@/lib/tournament";
import { cn } from "@/lib/utils";
import { useMutation, useQuery } from "convex/react";
import { Loader2, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

export type TournamentFormValues = {
  _id?: Id<"tournaments">;
  name: string;
  description: string;
  /** Club organisateur : obligatoire, il borne les droits des organisateurs. */
  club: string;
  venueId: string;
  startDate: number | null;
  endDate: number | null;
  maxParticipants: number | null;
  status: TournamentStatus;
  settings: TournamentSettings;
};

export function emptyTournamentForm(): TournamentFormValues {
  return {
    name: "",
    description: "",
    club: "",
    venueId: "none",
    startDate: Date.now(),
    endDate: null,
    maxParticipants: null,
    status: "draft",
    settings: defaultSettings("classic"),
  };
}

function toDateInput(value: number | null): string {
  if (!value) return "";
  const date = new Date(value);
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function fromDateInput(value: string): number | null {
  if (!value) return null;
  const timestamp = new Date(`${value}T09:00:00`).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label className="text-xs font-medium">{label}</Label>
      {children}
      {hint ? <p className="text-[11px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function Group({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-border bg-background p-4">
      <h3 className="text-sm font-bold tracking-tight">{title}</h3>
      {description ? (
        <p className="mt-1 text-xs text-muted-foreground">{description}</p>
      ) : null}
      <div className="mt-4 grid gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function NumberInput({
  value,
  onChange,
  min = 0,
  max,
}: {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
}) {
  return (
    <Input
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      value={value}
      onChange={(event) => {
        const parsed = Number(event.target.value);
        onChange(Number.isFinite(parsed) ? parsed : min);
      }}
    />
  );
}

/** Barème de points, partagé par tous les formats. */
function PointsFields({
  settings,
  set,
  includeDraw,
}: {
  settings: TournamentSettings;
  set: <K extends keyof TournamentSettings>(
    key: K,
    value: TournamentSettings[K],
  ) => void;
  includeDraw: boolean;
}) {
  return (
    <>
      <Field label="Points pour une victoire">
        <NumberInput
          value={settings.pointsWin}
          onChange={(value) => set("pointsWin", value)}
        />
      </Field>
      {includeDraw ? (
        <Field label="Points pour un match nul">
          <NumberInput
            value={settings.pointsDraw}
            onChange={(value) => set("pointsDraw", value)}
          />
        </Field>
      ) : null}
      <Field
        label="Points pour une défaite"
        hint="Une valeur négative est acceptée : c'est le barème de la maison."
      >
        <NumberInput
          min={-20}
          value={settings.pointsLoss}
          onChange={(value) => set("pointsLoss", value)}
        />
      </Field>
    </>
  );
}

/** Grille des classements utilisée par le mode fédéral du classement. */
function FederalGridFields({
  settings,
  set,
}: {
  settings: TournamentSettings;
  set: <K extends keyof TournamentSettings>(
    key: K,
    value: TournamentSettings[K],
  ) => void;
}) {
  return (
    <div className="sm:col-span-2">
      <p className="text-xs text-muted-foreground">
        Quand un joueur bat un adversaire, il marque les points associés au
        classement de cet adversaire selon cette grille.
      </p>
      <div className="mt-3 space-y-2">
        <div className="flex items-center gap-2 px-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
          <span className="w-24">Classement</span>
          <span className="w-24">Points</span>
        </div>
        {settings.federalGrid.map((row, index) => (
          <div key={index} className="flex items-center gap-2">
            <Input
              className="w-24"
              value={row.label}
              onChange={(event) => {
                const federalGrid = settings.federalGrid.map((item, itemIndex) =>
                  itemIndex === index
                    ? { ...item, label: event.target.value }
                    : item,
                );
                set("federalGrid", federalGrid);
              }}
            />
            <NumberInput
              value={row.points}
              onChange={(points) => {
                const federalGrid = settings.federalGrid.map((item, itemIndex) =>
                  itemIndex === index ? { ...item, points } : item,
                );
                set("federalGrid", federalGrid);
              }}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Supprimer la ligne"
              onClick={() =>
                set(
                  "federalGrid",
                  settings.federalGrid.filter(
                    (_, itemIndex) => itemIndex !== index,
                  ),
                )
              }
            >
              <Trash2 className="size-4" />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-2"
          onClick={() =>
            set("federalGrid", [...settings.federalGrid, { label: "", points: 0 }])
          }
        >
          <Plus className="size-4" />
          Ajouter un classement
        </Button>
      </div>
    </div>
  );
}

/** Sélection des matchs qui composent une rencontre interéquipes. */
function InterclubDisciplinePicker({
  settings,
  set,
}: {
  settings: TournamentSettings;
  set: <K extends keyof TournamentSettings>(
    key: K,
    value: TournamentSettings[K],
  ) => void;
}) {
  const selected = settings.interclubDisciplines ?? [];
  function toggle(code: string) {
    if (selected.includes(code)) {
      if (selected.length === 1) {
        toast.error("Gardez au moins un match dans la rencontre.");
        return;
      }
      set(
        "interclubDisciplines",
        selected.filter((item) => item !== code),
      );
      return;
    }
    set("interclubDisciplines", [...INTERCLUB_DISCIPLINES].filter((item) =>
      [...selected, code].includes(item),
    ));
  }

  return (
    <div className="sm:col-span-2">
      <Label className="text-xs font-medium">Matchs de la rencontre</Label>
      <div className="mt-2 flex flex-wrap gap-2">
        {INTERCLUB_DISCIPLINES.map((code) => {
          const active = selected.includes(code);
          return (
            <button
              key={code}
              type="button"
              onClick={() => toggle(code)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                active
                  ? "border-primary bg-brand-soft text-primary"
                  : "border-border bg-background text-muted-foreground hover:bg-accent",
              )}
            >
              {code} · {disciplineLabel(code)}
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">
        {selected.length} match{selected.length > 1 ? "s" : ""} par rencontre.
        Chaque match gagné vaut un point pour l'équipe.
      </p>
    </div>
  );
}

/** Championnat : les tableaux ouverts toute l'année. */
function ChampionshipLadderPicker({
  settings,
  set,
}: {
  settings: TournamentSettings;
  set: <K extends keyof TournamentSettings>(
    key: K,
    value: TournamentSettings[K],
  ) => void;
}) {
  const selected = settings.leagueDisciplines ?? [];
  function toggle(code: LeagueDiscipline) {
    if (selected.includes(code)) {
      if (selected.length === 1) {
        toast.error("Gardez au moins un tableau ouvert.");
        return;
      }
      set(
        "leagueDisciplines",
        selected.filter((item) => item !== code),
      );
      return;
    }
    set(
      "leagueDisciplines",
      CHAMPIONSHIP_DISCIPLINES.filter((item) =>
        [...selected, code].includes(item),
      ),
    );
  }

  return (
    <div className="sm:col-span-2">
      <Label className="text-xs font-medium">Tableaux ouverts</Label>
      <div className="mt-2 flex flex-wrap gap-2">
        {CHAMPIONSHIP_DISCIPLINES.map((code) => {
          const active = selected.includes(code);
          return (
            <button
              key={code}
              type="button"
              onClick={() => toggle(code)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                active
                  ? "border-primary bg-brand-soft text-primary"
                  : "border-border bg-background text-muted-foreground hover:bg-accent",
              )}
            >
              {LEAGUE_DISCIPLINE_LABELS[code]}
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">
        En double, les joueurs choisissent leur partenaire au moment du match :
        aucune combinaison de sexes n'est imposée, ni d'un côté ni de l'autre.
      </p>
    </div>
  );
}

function SettingsFields({
  settings,
  onChange,
}: {
  settings: TournamentSettings;
  onChange: (next: TournamentSettings) => void;
}) {
  function set<K extends keyof TournamentSettings>(
    key: K,
    value: TournamentSettings[K],
  ) {
    onChange({ ...settings, [key]: value });
  }

  function switchFormat(format: TournamentFormat) {
    onChange({
      ...settings,
      format,
      hasPools: format === "classic" ? settings.hasPools : false,
      allowJokers: format === "timed",
      pairsRotation:
        format === "timed" ? settings.pairsRotation : "fixed",
    });
  }

  const needsTeams = settings.discipline !== "singles";

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        {(Object.keys(FORMAT_LABELS) as TournamentFormat[]).map((format) => (
          <button
            key={format}
            type="button"
            onClick={() => switchFormat(format)}
            className={cn(
              "rounded-xl border p-4 text-left transition-colors",
              settings.format === format
                ? "border-primary bg-brand-soft"
                : "border-border bg-background hover:bg-accent",
            )}
          >
            <span className="flex items-center gap-2">
              <span
                className={cn(
                  "size-2.5 rounded-full",
                  settings.format === format ? "bg-highlight" : "bg-border",
                )}
              />
              <span className="text-sm font-semibold">
                {FORMAT_LABELS[format]}
              </span>
            </span>
            <span className="mt-2 block text-xs leading-5 text-muted-foreground">
              {FORMAT_HINTS[format]}
            </span>
          </button>
        ))}
      </div>

      {settings.format === "championship" ? (
        <Group
          title="Tableaux du championnat"
          description="Un classement par tableau, mis à jour à chaque match. Les équipes se forment au moment du match, sans distinction de sexe."
        >
          <ChampionshipLadderPicker settings={settings} set={set} />
        </Group>
      ) : (
      <Group
        title="Discipline et équipes"
        description={DISCIPLINE_HINTS[settings.discipline]}
      >
        <Field label="Discipline">
          <Select
            value={settings.discipline}
            onValueChange={(value) => set("discipline", value as Discipline)}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(DISCIPLINE_LABELS) as Discipline[]).map(
                (discipline) => (
                  <SelectItem key={discipline} value={discipline}>
                    {DISCIPLINE_LABELS[discipline]}
                  </SelectItem>
                ),
              )}
            </SelectContent>
          </Select>
        </Field>

        {needsTeams ? (
          <>
            <Field label="Joueurs par équipe">
              <NumberInput
                value={settings.teamSize}
                min={2}
                max={6}
                onChange={(value) => set("teamSize", value)}
              />
            </Field>
            <Field
              label="Composition des équipes"
              hint={
                settings.teamFormation === "auto"
                  ? "Tirage au sort à la génération des équipes."
                  : "Les joueurs indiquent leur partenaire souhaité à l'inscription."
              }
            >
              <Select
                value={settings.teamFormation}
                onValueChange={(value) =>
                  set(
                    "teamFormation",
                    value as TournamentSettings["teamFormation"],
                  )
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">
                    {TEAM_FORMATION_LABELS.auto}
                  </SelectItem>
                  <SelectItem value="player_choice">
                    {TEAM_FORMATION_LABELS.player_choice}
                  </SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field
              label="Équilibrage des paires"
              hint={PAIRING_HINTS[settings.pairingMode]}
            >
              <Select
                value={settings.pairingMode}
                onValueChange={(value) =>
                  set("pairingMode", value as TournamentSettings["pairingMode"])
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="balanced">
                    {PAIRING_LABELS.balanced}
                  </SelectItem>
                  <SelectItem value="homogeneous">
                    {PAIRING_LABELS.homogeneous}
                  </SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </>
        ) : (
          <Field
            label="Participants"
            hint="Le simple est ouvert : aucune distinction de sexe."
          >
            <Input value="1 joueur par équipe" disabled />
          </Field>
        )}
      </Group>
      )}

      {settings.format === "classic" ? (
        <Group
          title="Poules et tableau final"
          description="Répartissez les têtes de série dans les poules, puis envoyez les qualifiés dans l'arbre des matchs."
        >
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5 sm:col-span-2">
            <div>
              <p className="text-sm font-medium">Débuter par des poules</p>
              <p className="text-xs text-muted-foreground">
                Sans poules, le tournoi démarre directement en élimination
                directe.
              </p>
            </div>
            <Switch
              checked={settings.hasPools}
              onCheckedChange={(checked) => set("hasPools", checked)}
            />
          </div>

          {settings.hasPools ? (
            <>
              <Field label="Nombre de poules">
                <NumberInput
                  value={settings.poolCount}
                  min={1}
                  max={16}
                  onChange={(value) => set("poolCount", value)}
                />
              </Field>
              <Field
                label="Qualifiés par poule"
                hint="Les mieux classés de chaque poule rejoignent le tableau final."
              >
                <NumberInput
                  value={settings.qualifiersPerPool}
                  min={1}
                  max={8}
                  onChange={(value) => set("qualifiersPerPool", value)}
                />
              </Field>
            </>
          ) : null}

          <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5 sm:col-span-2">
            <div>
              <p className="text-sm font-medium">Têtes de série</p>
              <p className="text-xs text-muted-foreground">
                Elles sont réparties automatiquement dans les poules puis dans le
                tableau.
              </p>
            </div>
            <Switch
              checked={settings.seedingEnabled}
              onCheckedChange={(checked) => set("seedingEnabled", checked)}
            />
          </div>
          {settings.seedingEnabled ? (
            <Field label="Nombre de têtes de série">
              <NumberInput
                value={settings.seedCount}
                min={0}
                max={32}
                onChange={(value) => set("seedCount", value)}
              />
            </Field>
          ) : null}
        </Group>
      ) : null}

      {settings.format === "timed" ? (
        <Group
          title="Ronde continue"
          description="Un créneau, des terrains, des rondes enchaînées : les joueurs entrent et sortent librement."
        >
          <Field label="Rondes prévues" hint="Une indication pour les organisateurs.">
            <NumberInput
              value={settings.roundCount}
              min={1}
              max={30}
              onChange={(value) => set("roundCount", value)}
            />
          </Field>
          <Field label="Durée d'un match (minutes)">
            <NumberInput
              value={settings.matchDurationMinutes}
              min={5}
              max={180}
              onChange={(value) => set("matchDurationMinutes", value)}
            />
          </Field>
          <Field
            label="Paires"
            hint={
              settings.pairsRotation === "fixed"
                ? "Les mêmes paires jouent toute la séance."
                : "De nouvelles paires sont composées à chaque ronde, équilibrées par la grille des classements."
            }
          >
            <Select
              value={settings.pairsRotation}
              onValueChange={(value) =>
                set("pairsRotation", value as TournamentSettings["pairsRotation"])
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="rotating">
                  {PAIRS_ROTATION_LABELS.rotating}
                </SelectItem>
                <SelectItem value="fixed">
                  {PAIRS_ROTATION_LABELS.fixed}
                </SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5">
            <div>
              <p className="text-sm font-medium">Jokers et arrivées</p>
              <p className="text-xs text-muted-foreground">
                Autorise l'ajout de joueurs entre deux rondes.
              </p>
            </div>
            <Switch
              checked={settings.allowJokers}
              onCheckedChange={(checked) => set("allowJokers", checked)}
            />
          </div>
        </Group>
      ) : null}

      {settings.format === "interclub" ? (
        <Group
          title="Rencontres interéquipes"
          description="Chaque rencontre oppose deux équipes sur la suite de matchs choisie ci-dessous."
        >
          <InterclubDisciplinePicker settings={settings} set={set} />
          <Field
            label="Points de rencontre (victoire)"
            hint="Points marqués au classement par équipes."
          >
            <NumberInput
              value={settings.interclubWin}
              onChange={(value) => set("interclubWin", value)}
            />
          </Field>
          <Field label="Points de rencontre (match nul)">
            <NumberInput
              value={settings.interclubDraw}
              onChange={(value) => set("interclubDraw", value)}
            />
          </Field>
          <Field label="Points de rencontre (défaite)">
            <NumberInput
              value={settings.interclubLoss}
              onChange={(value) => set("interclubLoss", value)}
            />
          </Field>
        </Group>
      ) : null}

      <Group
        title="Inscriptions"
        description="Qui peut s'inscrire, et faut-il une décision de l'organisation pour que la place soit acquise."
      >
        <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5 sm:col-span-2">
          <div>
            <p className="text-sm font-medium">
              Validation des inscriptions par l'organisation
            </p>
            <p className="text-xs text-muted-foreground">
              {REGISTRATION_APPROVAL_HINTS[
                settings.registrationApproval ? "approval" : "auto"
              ]}
            </p>
          </div>
          <Switch
            checked={settings.registrationApproval}
            onCheckedChange={(checked) =>
              set("registrationApproval", checked)
            }
          />
        </div>
      </Group>

      <Group
        title="Terrains et déroulé d'un match"
        description={
          settings.format === "timed"
            ? "Les terrains sont attribués automatiquement, dans l'ordre, en commençant par les matchs en retard."
            : "Nombre de terrains disponibles pour lancer les matchs en parallèle."
        }
      >
        <Field label="Nombre de terrains">
          <NumberInput
            value={settings.courtCount}
            min={1}
            max={20}
            onChange={(value) => set("courtCount", value)}
          />
        </Field>
        {settings.format === "interclub" ? (
          <Field label="Format d'un match" hint="SH, SD, DH, DD et MX se jouent au même format.">
            <Input
              value={`${settings.setsToWin} manche(s) gagnante(s) · ${settings.pointsPerSet} points`}
              disabled
            />
          </Field>
        ) : null}
        <Field label="Manches à gagner par match">
          <NumberInput
            value={settings.setsToWin}
            min={1}
            max={7}
            onChange={(value) => set("setsToWin", value)}
          />
        </Field>
        <Field label="Points par manche">
          <NumberInput
            value={settings.pointsPerSet}
            min={1}
            max={99}
            onChange={(value) => set("pointsPerSet", value)}
          />
        </Field>
      </Group>

      {settings.format !== "interclub" ? (
        <Group
          title="Classement"
          description="Un seul barème par tournoi, appliqué à tous ses matchs."
        >
          <Field label="Mode de calcul">
            <Select
              value={settings.scoringMode}
              onValueChange={(value) =>
                set("scoringMode", value as TournamentSettings["scoringMode"])
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="points">
                  {SCORING_MODE_LABELS.points}
                </SelectItem>
                <SelectItem value="federal">
                  {SCORING_MODE_LABELS.federal}
                </SelectItem>
              </SelectContent>
            </Select>
          </Field>

          {settings.scoringMode === "points" ? (
            <PointsFields
              settings={settings}
              set={set}
              includeDraw={settings.format === "timed"}
            />
          ) : (
            <FederalGridFields settings={settings} set={set} />
          )}
        </Group>
      ) : (
        <p className="flex items-start gap-2 rounded-xl border border-border bg-muted/50 px-4 py-3 text-xs leading-5 text-muted-foreground">
          <Badge variant="outline" className="mt-0.5 shrink-0 text-[10px]">
            Barème
          </Badge>
          Le classement interéquipes se joue aux points de rencontre. Le classement
          individuel de chaque joueur suit la grille des classements du club,
          réglable depuis la page Réglages.
        </p>
      )}

      <Group
        title="Saisie des scores"
        description="Qui peut noter le score d'un match, et ce qu'il faut pour qu'il compte."
      >
        <Field
          label="Qui saisit les scores"
          hint={SCORE_ENTRY_HINTS[settings.scoreEntry]}
        >
          <Select
            value={settings.scoreEntry}
            onValueChange={(value) =>
              set("scoreEntry", value as TournamentSettings["scoreEntry"])
            }
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="officials">
                {SCORE_ENTRY_LABELS.officials}
              </SelectItem>
              <SelectItem value="players">
                {SCORE_ENTRY_LABELS.players}
              </SelectItem>
            </SelectContent>
          </Select>
        </Field>

        <p
          className={cn(
            "flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs leading-5 sm:col-span-2",
            settings.scoreEntry === "players"
              ? "border-highlight/70 bg-highlight/12 text-highlight-foreground"
              : "border-border bg-muted/50 text-muted-foreground",
          )}
        >
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
          {settings.scoreEntry === "players"
            ? "Le score saisi par un joueur reste en attente : il n'est enregistré qu'une fois confirmé par l'équipe adverse. Un arbitre ou un administrateur peut toujours trancher à sa place. Si les deux côtés annoncent le même score, le match est validé immédiatement."
            : "Arbitres et administrateurs saisissent les scores. C'est le réglage des tournois où un officiel est toujours au bord du terrain."}
        </p>
      </Group>
    </div>
  );
}

export function TournamentFormDialog({
  open,
  onOpenChange,
  initial,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial?: TournamentFormValues;
  onSaved?: (tournamentId: Id<"tournaments">) => void;
}) {
  const venues = useQuery(api.venues.list, { includeArchived: true });
  const clubs = useQuery(api.clubs.list);
  const createTournament = useMutation(api.tournaments.create);
  const updateTournament = useMutation(api.tournaments.update);
  const { user } = useAuth();
  const [values, setValues] = useState<TournamentFormValues>(
    initial ?? emptyTournamentForm(),
  );
  const [saving, setSaving] = useState(false);
  const [customClub, setCustomClub] = useState(false);

  // Un organisateur de tournois crée toujours au nom de son club : le serveur
  // le vérifie de son côté, l'interface le montre simplement.
  const lockedClub = isAdmin(user) ? null : (user?.club?.trim() ?? null);
  const knownClubs = clubs ?? [];

  useEffect(() => {
    if (!open) return;
    const base = initial ?? emptyTournamentForm();
    const ownClub = knownClubs.find((club) => club.mine);
    setCustomClub(false);
    setValues({
      ...base,
      club: base.club || ownClub?.name || "",
    });
  }, [open, initial, knownClubs.length]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (values.name.trim().length < 3) {
      toast.error("Donnez un nom au tournoi.");
      return;
    }
    setSaving(true);
    try {
      if (!values.club.trim()) {
        toast.error("Indiquez le club organisateur du tournoi.");
        setSaving(false);
        return;
      }
      const payload = {
        name: values.name,
        description: values.description,
        club: values.club.trim(),
        venueId:
          values.venueId && values.venueId !== "none"
            ? (values.venueId as Id<"venues">)
            : undefined,
        startDate: values.startDate ?? undefined,
        endDate: values.endDate ?? undefined,
        maxParticipants: values.maxParticipants ?? undefined,
        settings: values.settings,
      };

      if (values._id) {
        await updateTournament({
          ...payload,
          tournamentId: values._id,
          status: values.status,
        });
        toast.success("Tournoi mis à jour");
        onOpenChange(false);
        onSaved?.(values._id);
      } else {
        const tournamentId = await createTournament({
          ...payload,
          status: values.status,
        });
        toast.success("Tournoi créé", {
          description: "Ouvrez-le pour gérer les inscriptions et les matchs.",
        });
        onOpenChange(false);
        onSaved?.(tournamentId);
      }
    } catch (error) {
      toast.error("Enregistrement impossible", {
        description:
          error instanceof Error ? error.message : "Réessayez plus tard.",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {values._id ? "Modifier le tournoi" : "Nouveau tournoi"}
          </DialogTitle>
          <DialogDescription>
            Fixez les modalités une fois pour toutes : format, discipline,
            équilibrage des paires, terrains et barème du classement.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label className="text-xs font-medium">Nom du tournoi</Label>
              <Input
                value={values.name}
                onChange={(event) =>
                  setValues({ ...values, name: event.target.value })
                }
                placeholder="Tournoi interne de septembre"
                required
              />
            </div>
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label className="text-xs font-medium">
                Description (optionnelle)
              </Label>
              <Input
                value={values.description}
                onChange={(event) =>
                  setValues({ ...values, description: event.target.value })
                }
                placeholder="Ouvert aux licenciés et aux joueurs loisir du club"
              />
            </div>
            <Field
              label="Club organisateur"
              hint={
                lockedClub
                  ? "Votre compte organise au nom de ce club : c'est lui qui détermine les tournois que vous pouvez gérer."
                  : "Obligatoire : les organisateurs de ce club pourront gérer ce tournoi, les autres non."
              }
            >
              {lockedClub ? (
                <Input value={lockedClub} disabled />
              ) : customClub ? (
                <Input
                  value={values.club}
                  onChange={(event) =>
                    setValues({ ...values, club: event.target.value })
                  }
                  placeholder="Nom du club"
                  required
                />
              ) : (
                <Select
                  value={values.club || "none"}
                  onValueChange={(value) => {
                    if (value === "__custom") {
                      setCustomClub(true);
                      setValues({ ...values, club: "" });
                      return;
                    }
                    setValues({
                      ...values,
                      club: value === "none" ? "" : value,
                    });
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Choisir un club" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none" disabled>
                      Choisir un club
                    </SelectItem>
                    {knownClubs.map((club) => (
                      <SelectItem key={club.key} value={club.name}>
                        {club.name}
                        {club.mine ? " · mon club" : ""}
                      </SelectItem>
                    ))}
                    <SelectItem value="__custom">
                      Autre club (à saisir)
                    </SelectItem>
                  </SelectContent>
                </Select>
              )}
            </Field>
            <Field label="Gymnase">
              <Select
                value={values.venueId || "none"}
                onValueChange={(value) => setValues({ ...values, venueId: value })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Choisir un gymnase" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">À définir</SelectItem>
                  {(venues ?? []).map((venue) => (
                    <SelectItem key={venue._id} value={venue._id}>
                      {venue.name}
                      {venue.city ? ` · ${venue.city}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Statut">
              <Select
                value={values.status}
                onValueChange={(value) =>
                  setValues({ ...values, status: value as TournamentStatus })
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(STATUS_LABELS) as TournamentStatus[]).map(
                    (status) => (
                      <SelectItem key={status} value={status}>
                        {STATUS_LABELS[status]}
                      </SelectItem>
                    ),
                  )}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Date de début">
              <Input
                type="date"
                value={toDateInput(values.startDate)}
                onChange={(event) =>
                  setValues({
                    ...values,
                    startDate: fromDateInput(event.target.value),
                  })
                }
              />
            </Field>
            <Field label="Date de fin (optionnelle)">
              <Input
                type="date"
                value={toDateInput(values.endDate)}
                onChange={(event) =>
                  setValues({
                    ...values,
                    endDate: fromDateInput(event.target.value),
                  })
                }
              />
            </Field>
            <Field
              label="Nombre maximum de joueurs"
              hint="Laissez vide pour ne pas limiter les inscriptions."
            >
              <Input
                type="number"
                min={2}
                value={values.maxParticipants ?? ""}
                onChange={(event) =>
                  setValues({
                    ...values,
                    maxParticipants: event.target.value
                      ? Number(event.target.value)
                      : null,
                  })
                }
                placeholder="Illimité"
              />
            </Field>
          </div>

          <SettingsFields
            settings={values.settings}
            onChange={(settings) => setValues({ ...values, settings })}
          />

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              Annuler
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              {values._id ? "Enregistrer" : "Créer le tournoi"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
