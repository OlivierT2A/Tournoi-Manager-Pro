import { PlayerCombobox, type PlayerHit } from "@/components/player-combobox";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { formatWeight } from "@/lib/badminton";
import {
  REGISTRATION_STATUS_LABELS,
  type RegistrationRow,
  type TournamentSettings,
} from "@/lib/tournament";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/lib/account";
import { useMutation, useQuery } from "convex/react";
import {
  Check,
  Clock,
  Loader2,
  Star,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

function StatusBadge({ status }: { status: RegistrationRow["status"] }) {
  return (
    <Badge
      className={cn(
        status === "confirmed"
          ? "bg-brand-soft text-primary"
          : status === "pending"
            ? "bg-highlight text-highlight-foreground"
            : status === "waitlist"
              ? "bg-highlight/60 text-highlight-foreground"
              : "bg-muted text-muted-foreground",
      )}
    >
      {status === "pending" ? <Clock className="size-3" /> : null}
      {REGISTRATION_STATUS_LABELS[status]}
    </Badge>
  );
}

function AddPlayerDialog({
  tournamentId,
  settings,
  open,
  onOpenChange,
}: {
  tournamentId: Id<"tournaments">;
  settings: TournamentSettings;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const addRegistration = useMutation(api.tournaments.addRegistration);
  const [member, setMember] = useState<PlayerHit | null>(null);
  const [federalRanking, setFederalRanking] = useState("none");
  const [isJoker, setIsJoker] = useState(false);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!member) {
      toast.error("Choisissez un joueur du club.");
      return;
    }
    setSaving(true);
    try {
      await addRegistration({
        tournamentId,
        userId: member.userId as Id<"users">,
        federalRanking:
          federalRanking !== "none" ? federalRanking : undefined,
        isJoker,
      });
      toast.success(`${member.name} inscrit`);
      setMember(null);
      setFederalRanking("none");
      setIsJoker(false);
      onOpenChange(false);
    } catch (error) {
      toast.error("Inscription impossible", {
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
          <DialogTitle>Ajouter un joueur</DialogTitle>
          <DialogDescription>
            Choisissez un joueur du club : seuls les comptes de l'application
            peuvent être inscrits à un tournoi.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label className="text-xs font-medium">Joueur du club</Label>
            <PlayerCombobox
              value={member}
              onSelect={setMember}
              placeholder="Rechercher un joueur…"
              emptyHint="Aucun compte trouvé. Tapez au moins deux lettres d'un nom, d'un alias ou d'un e-mail."
              allowClear
              clearLabel="Changer de joueur"
            />
            <p className="text-[11px] text-muted-foreground">
              Le joueur est choisi dans le registre des comptes : il retrouve
              ainsi ses matchs depuis son espace et reçoit les annonces du
              tournoi. Un nom libre n'est plus accepté.
            </p>
          </div>
          {settings.scoringMode === "federal" ? (
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium">Classement fédéral</Label>
              <Select value={federalRanking} onValueChange={setFederalRanking}>
                <SelectTrigger>
                  <SelectValue placeholder="Non classé" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Non classé</SelectItem>
                  {settings.federalGrid.map((row) => (
                    <SelectItem key={row.label} value={row.label}>
                      {row.label} · {row.points} pts
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5">
            <div>
              <p className="text-sm font-medium">Joueur joker</p>
              <p className="text-xs text-muted-foreground">
                Arrivé en cours de tournoi, il pourra rejoindre une équipe.
              </p>
            </div>
            <Switch checked={isJoker} onCheckedChange={setIsJoker} />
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
            <Button type="submit" disabled={saving || !member}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              Inscrire
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Rattache un compte du club à une inscription héritée qui n'en avait pas.
 * Les noms libres ne sont plus acceptés : les inscrits arrivés avant cette
 * règle se rattachent ici à leur compte, ou se suppriment.
 */
function LinkAccountDialog({
  row,
  busy,
  onClose,
  onConfirm,
}: {
  row: RegistrationRow | null;
  busy: boolean;
  onClose: () => void;
  onConfirm: (userId: Id<"users">) => void;
}) {
  const [member, setMember] = useState<PlayerHit | null>(null);

  return (
    <Dialog
      open={row !== null}
      onOpenChange={(next) => {
        if (next) return;
        setMember(null);
        onClose();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Rattacher un compte</DialogTitle>
          <DialogDescription>
            {row
              ? `${row.playerName} a été inscrit sans compte. Choisissez son compte du club pour le lier à son espace.`
              : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1.5">
          <Label className="text-xs font-medium">Compte du club</Label>
          <PlayerCombobox
            value={member}
            onSelect={setMember}
            placeholder="Rechercher un joueur…"
            emptyHint="Aucun compte trouvé. Tapez au moins deux lettres d'un nom, d'un alias ou d'un e-mail."
            disabled={busy}
          />
          <p className="text-[11px] text-muted-foreground">
            Le nom affiché dans le tournoi devient celui du compte, et le joueur
            reçoit désormais les notifications du tournoi.
          </p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Annuler
          </Button>
          <Button
            disabled={!member || busy}
            onClick={() => member && onConfirm(member.userId as Id<"users">)}
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            Rattacher
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RegistrationsPanel({
  tournamentId,
  settings,
  canManage,
  viewerUserId,
}: {
  tournamentId: Id<"tournaments">;
  settings: TournamentSettings;
  canManage: boolean;
  viewerUserId: Id<"users"> | null;
}) {
  const registrations = useQuery(api.tournaments.registrations, {
    tournamentId,
  });
  const updateRegistration = useMutation(api.tournaments.updateRegistration);
  const removeRegistration = useMutation(api.tournaments.removeRegistration);
  const reviewRegistration = useMutation(api.tournaments.reviewRegistration);
  const [showAdd, setShowAdd] = useState(false);
  const [linking, setLinking] = useState<RegistrationRow | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  /**
   * Décision de l'organisation sur une demande d'inscription : le joueur est
   * confirmé (ou placé en liste d'attente si le tournoi s'est rempli), ou sa
   * demande est refusée.
   */
  async function review(
    registrationId: Id<"registrations">,
    decision: "confirm" | "reject",
    playerName: string,
  ) {
    setBusyId(registrationId);
    try {
      const result = await reviewRegistration({ registrationId, decision });
      if (decision === "reject") {
        toast.success(`Inscription de ${playerName} refusée`);
      } else {
        toast.success(
          result.status === "waitlist"
            ? `${playerName} rejoint la liste d'attente`
            : `Inscription de ${playerName} validée`,
          {
            description:
              result.status === "waitlist"
                ? "Le tournoi est complet : sa place sera attribuée dès qu'une se libère."
                : "Le joueur apparaît maintenant parmi les inscrits confirmés.",
          },
        );
      }
    } catch (error) {
      toast.error("Décision impossible", {
        description:
          error instanceof Error ? error.message : "Réessayez plus tard.",
      });
    } finally {
      setBusyId(null);
    }
  }

  async function patch(values: {
    registrationId: Id<"registrations">;
    userId?: Id<"users">;
    status?: RegistrationRow["status"];
    federalRanking?: string;
    isSeed?: boolean;
    seedRank?: number;
  }) {
    setBusyId(values.registrationId);
    try {
      await updateRegistration(values);
    } catch (error) {
      toast.error("Modification impossible", {
        description:
          error instanceof Error ? error.message : "Réessayez plus tard.",
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleRemove(registrationId: Id<"registrations">) {
    setBusyId(registrationId);
    try {
      await removeRegistration({ registrationId });
      toast.success("Inscription supprimée");
    } catch (error) {
      toast.error("Suppression impossible", {
        description:
          error instanceof Error ? error.message : "Réessayez plus tard.",
      });
    } finally {
      setBusyId(null);
    }
  }

  const rows = registrations ?? [];
  const confirmed = rows.filter((row) => row.status === "confirmed").length;
  const waitlist = rows.filter((row) => row.status === "waitlist").length;
  const pending = rows.filter((row) => row.status === "pending");

  return (
    <section className="rounded-2xl border border-border bg-card">
      <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold tracking-tight">
            <Users className="size-4 text-primary" />
            Inscriptions
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {confirmed} confirmé{confirmed > 1 ? "s" : ""}
            {pending.length > 0
              ? ` · ${pending.length} en attente de validation`
              : ""}
            {waitlist > 0 ? ` · ${waitlist} en liste d'attente` : ""}
            {rows[0]?.contactsHidden
              ? " · coordonnées réservées aux organisateurs"
              : ""}
          </p>
        </div>
        {canManage ? (
          <Button
            className="gap-2 self-start"
            onClick={() => setShowAdd(true)}
          >
            <UserPlus className="size-4" />
            Ajouter un joueur
          </Button>
        ) : null}
      </div>

      {pending.length > 0 ? (
        <div className="border-b border-highlight/70 bg-highlight/12 px-4 py-4">
          <p className="flex items-center gap-2 text-sm font-semibold text-highlight-foreground">
            <Clock className="size-4" />
            {pending.length} demande{pending.length > 1 ? "s" : ""} d'inscription
            en attente
          </p>
          <p className="mt-1 text-xs text-highlight-foreground/90">
            {canManage
              ? "Confirmez ou refusez chaque demande : la place n'est acquise qu'après validation."
              : "L'organisation du tournoi doit valider ces demandes avant qu'elles ne comptent."}
          </p>
          <ul className="mt-3 flex flex-col gap-2">
            {pending.map((row) => (
              <li
                key={row._id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-highlight/60 bg-background px-3 py-2"
              >
                <span className="text-sm">
                  <span className="font-medium">{row.playerName}</span>
                  <span className="ml-2 text-xs text-muted-foreground">
                    inscrit le {formatDateTime(row.createdAt)}
                  </span>
                </span>
                {canManage ? (
                  <span className="flex items-center gap-2">
                    <Button
                      size="sm"
                      className="gap-1.5"
                      disabled={busyId === row._id}
                      onClick={() => review(row._id, "confirm", row.playerName)}
                    >
                      {busyId === row._id ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <Check className="size-3.5" />
                      )}
                      Valider
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5 text-destructive"
                      disabled={busyId === row._id}
                      onClick={() => review(row._id, "reject", row.playerName)}
                    >
                      <X className="size-3.5" />
                      Refuser
                    </Button>
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {registrations === undefined ? (
        <div className="flex items-center justify-center gap-2 px-4 py-14 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Chargement des inscriptions…
        </div>
      ) : rows.length === 0 ? (
        <div className="px-4 py-14 text-center text-sm text-muted-foreground">
          Aucun joueur inscrit pour le moment.
        </div>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Joueur</TableHead>
              <TableHead>Téléphone</TableHead>
              <TableHead>Poids de jeu</TableHead>
              {settings.scoringMode === "federal" ? (
                <TableHead>Classement</TableHead>
              ) : null}
              {settings.format !== "timed" ? (
                <TableHead>Tête de série</TableHead>
              ) : null}
              <TableHead>Statut</TableHead>
              {canManage ? <TableHead className="pr-4">Actions</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const isSelf = Boolean(viewerUserId && row.userId === viewerUserId);
              return (
                <TableRow key={row._id}>
                  <TableCell className="pl-4">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">
                        {row.playerName}
                        {isSelf ? (
                          <Badge variant="outline" className="ml-2 text-[10px]">
                            vous
                          </Badge>
                        ) : null}
                      </span>
                      {row.isJoker ? (
                        <Badge className="bg-highlight text-highlight-foreground">
                          Joker
                        </Badge>
                      ) : null}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {row.email ??
                        (row.isGuest
                          ? "Sans compte du club · à rattacher"
                          : row.contactsHidden
                            ? "E-mail masqué"
                            : "—")}
                      {row.entryId ? " · en équipe" : ""}
                      {row.status === "pending" && row.reviewedAt
                        ? " · décision enregistrée"
                        : ""}
                    </p>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {row.phone ??
                      (row.contactsHidden && row.userId ? "Masqué" : "—")}
                  </TableCell>
                  <TableCell>
                    <span className="font-display text-sm font-semibold">
                      {formatWeight(row.weight)}
                    </span>
                    <span className="ml-2 text-[11px] text-muted-foreground">
                      {row.federalRanking ??
                        (row.weightEstimate
                          ? `estimé ${formatWeight(row.weightEstimate)}`
                          : "non classé")}
                    </span>
                  </TableCell>
                  {settings.scoringMode === "federal" ? (
                    <TableCell>
                      {canManage ? (
                        <Select
                          value={row.federalRanking ?? "none"}
                          onValueChange={(value) =>
                            patch({
                              registrationId: row._id,
                              federalRanking: value === "none" ? "" : value,
                            })
                          }
                        >
                          <SelectTrigger size="sm" className="w-28">
                            <SelectValue placeholder="NC" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none">Non classé</SelectItem>
                            {settings.federalGrid.map((grid) => (
                              <SelectItem key={grid.label} value={grid.label}>
                                {grid.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : (
                        <span className="text-sm">
                          {row.federalRanking ?? "Non classé"}
                        </span>
                      )}
                    </TableCell>
                  ) : null}
                  {settings.format !== "timed" ? (
                    <TableCell>
                      {canManage ? (
                        <div className="flex items-center gap-2">
                          <Switch
                            checked={row.isSeed}
                            onCheckedChange={(checked) =>
                              patch({
                                registrationId: row._id,
                                isSeed: checked,
                                seedRank: checked ? confirmed : undefined,
                              })
                            }
                            disabled={busyId === row._id}
                          />
                          {row.isSeed ? (
                            <Input
                              type="number"
                              min={1}
                              className="h-8 w-16"
                              defaultValue={row.seedRank ?? 1}
                              onBlur={(event) =>
                                patch({
                                  registrationId: row._id,
                                  seedRank: Number(event.target.value) || 1,
                                })
                              }
                            />
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              —
                            </span>
                          )}
                        </div>
                      ) : row.isSeed ? (
                        <Badge className="bg-highlight text-highlight-foreground">
                          <Star className="size-3" />
                          TS {row.seedRank ?? ""}
                        </Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  ) : null}
                  <TableCell>
                    {canManage ? (
                      <Select
                        value={row.status}
                        onValueChange={(value) =>
                          patch({
                            registrationId: row._id,
                            status: value as RegistrationRow["status"],
                          })
                        }
                      >
                        <SelectTrigger size="sm" className="w-36">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {(Object.keys(
                            REGISTRATION_STATUS_LABELS,
                          ) as RegistrationRow["status"][]).map((status) => (
                            <SelectItem key={status} value={status}>
                              {REGISTRATION_STATUS_LABELS[status]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <StatusBadge status={row.status} />
                    )}
                  </TableCell>
                  {canManage ? (
                    <TableCell className="pr-4">
                      <div className="flex items-center gap-1">
                        {row.status === "waitlist" ? (
                          <Button
                            variant="outline"
                            size="sm"
                            className="gap-1"
                            onClick={() =>
                              patch({
                                registrationId: row._id,
                                status: "confirmed",
                              })
                            }
                            disabled={busyId === row._id}
                          >
                            <Check className="size-3.5" />
                            Confirmer
                          </Button>
                        ) : null}
                        {row.isGuest ? (
                          <Button
                            variant="outline"
                            size="sm"
                            className="gap-1"
                            onClick={() => setLinking(row)}
                            disabled={busyId === row._id}
                          >
                            <UserPlus className="size-3.5" />
                            Rattacher
                          </Button>
                        ) : null}
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Supprimer l'inscription"
                          onClick={() => handleRemove(row._id)}
                          disabled={busyId === row._id}
                        >
                          {busyId === row._id ? (
                            <Loader2 className="size-4 animate-spin" />
                          ) : (
                            <Trash2 className="size-4" />
                          )}
                        </Button>
                      </div>
                    </TableCell>
                  ) : null}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      <p className="border-t border-border px-4 py-3 text-[11px] text-muted-foreground">
        Les têtes de série sont réparties automatiquement dans les poules, puis
        dans le tableau final. Seuls les joueurs qui ont un compte dans
        l'application peuvent être inscrits.
      </p>

      <LinkAccountDialog
        row={linking}
        busy={busyId !== null && busyId === linking?._id}
        onClose={() => setLinking(null)}
        onConfirm={(userId) => {
          if (!linking) return;
          void patch({ registrationId: linking._id, userId });
          setLinking(null);
        }}
      />

      <AddPlayerDialog
        tournamentId={tournamentId}
        settings={settings}
        open={showAdd}
        onOpenChange={setShowAdd}
      />
    </section>
  );
}
