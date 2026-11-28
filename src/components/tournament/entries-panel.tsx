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
import { PlayerCombobox, type PlayerHit } from "@/components/player-combobox";
import { SearchCombobox } from "@/components/search-combobox";
import { Switch } from "@/components/ui/switch";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { formatWeight } from "@/lib/badminton";
import {
  TEAM_FORMATION_LABELS,
  poolText,
  type EntryRow,
  type RegistrationRow,
  type TournamentSettings,
} from "@/lib/tournament";
import { useMutation, useQuery } from "convex/react";
import {
  AlertTriangle,
  Loader2,
  Plus,
  Shuffle,
  Star,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

function ArrivalDialog({
  tournamentId,
  open,
  onOpenChange,
}: {
  tournamentId: Id<"tournaments">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const addRegistration = useMutation(api.tournaments.addRegistration);
  const createEntry = useMutation(api.tournaments.createEntry);
  const [linkedAccount, setLinkedAccount] = useState<PlayerHit | null>(null);
  const [createTeam, setCreateTeam] = useState(true);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!linkedAccount) {
      toast.error("Choisissez un joueur du club.");
      return;
    }
    setSaving(true);
    try {
      const registrationId = await addRegistration({
        tournamentId,
        userId: linkedAccount.userId as Id<"users">,
        isJoker: true,
      });
      if (createTeam) {
        await createEntry({
          tournamentId,
          memberIds: [registrationId],
          isJoker: true,
        });
      }
      toast.success(`${linkedAccount.name} ajouté`, {
        description: createTeam
          ? "Une équipe a été créée pour ce joueur."
          : "Le joueur est en attente d'une équipe.",
      });
      setLinkedAccount(null);
      onOpenChange(false);
    } catch (error) {
      toast.error("Ajout impossible", {
        description:
          error instanceof Error ? error.message : "Réessayez plus tard.",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Nouvelle arrivée au gymnase</DialogTitle>
          <DialogDescription>
            Inscrivez le joueur qui se présente maintenant, en le choisissant
            dans les comptes du club. Il peut être intégré à une équipe tout de
            suite.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label className="text-xs font-medium">Joueur du club</Label>
            <PlayerCombobox
              value={linkedAccount}
              onSelect={setLinkedAccount}
              placeholder="Rechercher un joueur…"
              emptyHint="Aucun compte trouvé. Tapez au moins deux lettres d'un nom, d'un alias ou d'un e-mail."
            />
            <p className="text-[11px] text-muted-foreground">
              Le joueur est choisi dans le registre des comptes : son nom et son
              niveau sont repris partout. Un nom libre n'est plus accepté.
            </p>
          </div>
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5">
            <div>
              <p className="text-sm font-medium">
                Créer une équipe pour ce joueur
              </p>
              <p className="text-xs text-muted-foreground">
                Sinon il reste disponible pour compléter une équipe existante.
              </p>
            </div>
            <Switch checked={createTeam} onCheckedChange={setCreateTeam} />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              Annuler
            </Button>
            <Button type="submit" disabled={saving || !linkedAccount}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              Ajouter le joueur
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EntryCard({
  entry,
  settings,
  canManage,
  locked,
  unassigned,
  onAddMember,
  onRemoveMember,
  onRename,
  onDelete,
  busy,
}: {
  entry: EntryRow;
  settings: TournamentSettings;
  canManage: boolean;
  locked: boolean;
  unassigned: RegistrationRow[];
  onAddMember: (entryId: Id<"entries">, registrationId: Id<"registrations">) => void;
  onRemoveMember: (
    entryId: Id<"entries">,
    registrationId: Id<"registrations">,
  ) => void;
  onRename: (entryId: Id<"entries">, name: string) => void;
  onDelete: (entryId: Id<"entries">) => void;
  busy: boolean;
}) {
  const [candidate, setCandidate] = useState<RegistrationRow | null>(null);
  const candidateOptions = unassigned.map((registration) => ({
    value: registration._id,
    label: registration.playerName,
    hint: registration.club ?? undefined,
  }));

  return (
    <div className="rounded-xl border border-border bg-background p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {canManage && !locked ? (
            <Input
              defaultValue={entry.name}
              className="h-8 w-48 text-sm font-medium"
              onBlur={(event) => {
                const next = event.target.value.trim();
                if (next && next !== entry.name) onRename(entry._id, next);
              }}
            />
          ) : (
            <p className="text-sm font-semibold">{entry.name}</p>
          )}
          {entry.seedRank !== null ? (
            <Badge className="bg-highlight text-highlight-foreground">
              <Star className="size-3" />
              TS {entry.seedRank}
            </Badge>
          ) : null}
          {entry.isJoker ? (
            <Badge className="bg-brand-soft text-primary">Joker</Badge>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          {entry.poolIndex !== null ? (
            <Badge variant="outline">Poule {poolText(entry.poolIndex)}</Badge>
          ) : null}
          {entry.roundIndex !== null ? (
            <Badge variant="outline">Ronde {entry.roundIndex}</Badge>
          ) : null}
          {canManage && !locked ? (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Supprimer l'équipe"
              onClick={() => onDelete(entry._id)}
              disabled={busy}
            >
              <Trash2 className="size-4" />
            </Button>
          ) : null}
        </div>
      </div>

      <ul className="mt-3 space-y-1.5">
        {entry.members.length === 0 ? (
          <li className="text-xs text-muted-foreground italic">
            Aucun joueur dans cette équipe.
          </li>
        ) : (
          entry.members.map((member) => (
            <li
              key={member._id}
              className="flex items-center justify-between gap-2 rounded-md bg-muted/60 px-2.5 py-1.5"
            >
              <span className="text-sm">
                {member.playerName}
                {member.isJoker ? (
                  <span className="ml-1.5 text-[11px] text-primary">joker</span>
                ) : null}
                <span className="ml-2 text-[11px] text-muted-foreground">
                  {member.level ?? "non classé"} · {formatWeight(member.weight)}
                </span>
              </span>
              {canManage && !locked ? (
                <button
                  type="button"
                  className="cursor-pointer text-muted-foreground transition-colors hover:text-destructive"
                  aria-label={`Retirer ${member.playerName}`}
                  onClick={() => onRemoveMember(entry._id, member._id)}
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </li>
          ))
        )}
      </ul>

      {canManage && !locked && unassigned.length > 0 ? (
        <div className="mt-3 flex items-center gap-2">
          <SearchCombobox
            className="flex-1"
            value={
              candidate
                ? {
                    value: candidate._id,
                    label: candidate.playerName,
                    hint: candidate.club ?? undefined,
                  }
                : null
            }
            options={candidateOptions}
            onChange={(option) =>
              setCandidate(
                option
                  ? (unassigned.find(
                      (registration) =>
                        registration._id === option.value,
                    ) ?? null)
                  : null,
              )
            }
            placeholder="Ajouter un joueur…"
            triggerClassName="h-9"
          />
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            disabled={!candidate || busy}
            onClick={() => {
              if (!candidate) return;
              onAddMember(entry._id, candidate._id);
              setCandidate(null);
            }}
          >
            <Plus className="size-3.5" />
            Ajouter
          </Button>
        </div>
      ) : null}

      {settings.discipline !== "singles" ? (
        <p className="mt-3 text-[11px] text-muted-foreground">
          Équipe de {entry.members.length}/{settings.teamSize} joueurs ·{" "}
          {TEAM_FORMATION_LABELS[settings.teamFormation]} · poids total{" "}
          <span className="font-display font-semibold text-foreground">
            {formatWeight(entry.teamWeight)}
          </span>
        </p>
      ) : (
        <p className="mt-3 text-[11px] text-muted-foreground">
          Poids de jeu{" "}
          <span className="font-display font-semibold text-foreground">
            {formatWeight(entry.teamWeight)}
          </span>
        </p>
      )}
    </div>
  );
}

export function EntriesPanel({
  tournamentId,
  settings,
  canManage,
  structureGenerated,
  registrations,
}: {
  tournamentId: Id<"tournaments">;
  settings: TournamentSettings;
  canManage: boolean;
  structureGenerated: boolean;
  registrations: RegistrationRow[];
}) {
  const entries = useQuery(api.tournaments.entries, { tournamentId });
  const generateTeams = useMutation(api.tournaments.generateTeams);
  const createEntry = useMutation(api.tournaments.createEntry);
  const updateEntry = useMutation(api.tournaments.updateEntry);
  const deleteEntry = useMutation(api.tournaments.deleteEntry);
  const [busy, setBusy] = useState(false);
  const [showArrival, setShowArrival] = useState(false);

  const rows = entries ?? [];
  const unassigned = registrations.filter(
    (registration) =>
      registration.status === "confirmed" && !registration.entryId,
  );

  async function run(action: () => Promise<unknown>, message: string) {
    setBusy(true);
    try {
      await action();
      toast.success(message);
    } catch (error) {
      toast.error("Action impossible", {
        description:
          error instanceof Error ? error.message : "Réessayez plus tard.",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="rounded-2xl border border-border bg-card p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold tracking-tight">
              <Users className="size-4 text-primary" />
              Équipes engagées
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {rows.length} équipe{rows.length > 1 ? "s" : ""} ·{" "}
              {unassigned.length} joueur{unassigned.length > 1 ? "s" : ""} sans
              équipe
            </p>
          </div>
          {canManage ? (
            <div className="flex flex-wrap gap-2">
              <Button
                className="gap-2"
                onClick={() =>
                  run(
                    () => generateTeams({ tournamentId }),
                    "Équipes composées",
                  )
                }
                disabled={busy || structureGenerated}
              >
                {busy ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Shuffle className="size-4" />
                )}
                Composer les équipes
              </Button>
              <Button
                variant="outline"
                className="gap-2"
                onClick={() =>
                  run(
                    () => createEntry({ tournamentId, memberIds: [] }),
                    "Équipe créée",
                  )
                }
                disabled={busy || structureGenerated}
              >
                <Plus className="size-4" />
                Nouvelle équipe
              </Button>
              {settings.format === "timed" || settings.allowJokers ? (
                <Button
                  variant="outline"
                  className="gap-2"
                  onClick={() => setShowArrival(true)}
                >
                  <UserPlus className="size-4" />
                  Nouvelle arrivée
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>

        {structureGenerated ? (
          <p className="mt-4 flex items-start gap-2 rounded-lg border border-highlight/70 bg-highlight/12 px-3 py-2.5 text-xs leading-5 text-highlight-foreground">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            Les tableaux sont générés : les équipes sont figées. Un
            administrateur peut réinitialiser les tableaux depuis l'onglet des
            matchs pour les recomposer.
          </p>
        ) : null}
      </div>

      {entries === undefined ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-border bg-card px-4 py-14 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Chargement des équipes…
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card px-4 py-14 text-center text-sm text-muted-foreground">
          Aucune équipe pour l'instant. Composez-les à partir des{" "}
          {registrations.filter((item) => item.status === "confirmed").length}{" "}
          joueurs confirmés.
        </div>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {rows.map((entry) => (
            <EntryCard
              key={entry._id}
              entry={entry}
              settings={settings}
              canManage={canManage}
              locked={structureGenerated}
              unassigned={unassigned}
              busy={busy}
              onAddMember={(entryId, registrationId) =>
                run(
                  () => updateEntry({ entryId, addMemberIds: [registrationId] }),
                  "Joueur ajouté à l'équipe",
                )
              }
              onRemoveMember={(entryId, registrationId) =>
                run(
                  () =>
                    updateEntry({ entryId, removeMemberIds: [registrationId] }),
                  "Joueur retiré de l'équipe",
                )
              }
              onRename={(entryId, name) =>
                run(() => updateEntry({ entryId, name }), "Équipe renommée")
              }
              onDelete={(entryId) =>
                run(() => deleteEntry({ entryId }), "Équipe supprimée")
              }
            />
          ))}
        </div>
      )}

      <ArrivalDialog
        tournamentId={tournamentId}
        open={showArrival}
        onOpenChange={setShowArrival}
      />
    </section>
  );
}
