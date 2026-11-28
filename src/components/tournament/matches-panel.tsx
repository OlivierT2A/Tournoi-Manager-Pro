import { BracketTree } from "@/components/bracket-tree";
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
import { PlayerCombobox, hitUserId, type PlayerHit } from "@/components/player-combobox";
import { SearchCombobox, type SearchOption } from "@/components/search-combobox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { MATCH_STATUS_LABELS, type MatchRow, type TournamentSettings } from "@/lib/tournament";
import { cn } from "@/lib/utils";
import { useMutation, useQuery } from "convex/react";
import {
  AlertTriangle,
  Check,
  Loader2,
  Pencil,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

export function ScoreDialog({
  match,
  canManage,
  canScore,
  scoreEntry,
  tournamentId,
  onOpenChange,
}: {
  match: MatchRow;
  canManage: boolean;
  /** Officiel : son score est enregistré directement. */
  canScore: boolean;
  /** Saisie ouverte aux joueurs, ou réservée aux officiels. */
  scoreEntry: TournamentSettings["scoreEntry"];
  tournamentId: Id<"tournaments">;
  onOpenChange: (open: boolean) => void;
}) {
  const submitResult = useMutation(api.matches.submitResult);
  const confirmResult = useMutation(api.matches.confirmResult);
  const rejectResult = useMutation(api.matches.rejectResult);
  const clearResult = useMutation(api.matches.clearResult);
  const assignReferee = useMutation(api.matches.assignReferee);
  const staff = useQuery(api.accounts.listUsers);
  const pending =
    match.pendingScoreA !== null && match.pendingScoreB !== null
      ? { a: match.pendingScoreA, b: match.pendingScoreB }
      : null;
  const [scoreA, setScoreA] = useState(pending?.a ?? match.scoreA ?? 0);
  const [scoreB, setScoreB] = useState(pending?.b ?? match.scoreB ?? 0);
  const [refereeId, setRefereeId] = useState<Id<"users"> | null>(
    match.refereeId ?? null,
  );
  const [busy, setBusy] = useState(false);

  // L'arbitre déjà assigné, résolu depuis le registre pour l'affichage.
  const refereeMember = staff?.find((member) => member._id === refereeId);
  const refereeHit: PlayerHit | null = refereeId
    ? {
        userId: refereeId,
        name: refereeMember?.name ?? "Arbitre assigné",
        alias: refereeMember?.alias ?? null,
        club: refereeMember?.club ?? null,
        level: refereeMember?.level ?? null,
      }
    : null;

  // Saisie par les joueurs : chacun propose le score de son match et l'autre
  // côté du filet le confirme. Un officiel garde toujours le dernier mot.
  const iAmPlaying = scoreEntry === "players" && match.mySide !== null;
  const pendingIsMine = Boolean(pending) && match.pendingSide === match.mySide;
  const canDecide =
    Boolean(pending) && (canScore || (iAmPlaying && !pendingIsMine));
  const proposing = !canScore && iAmPlaying;

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await submitResult({
        matchId: match._id,
        scoreA,
        scoreB,
      });
      if (result.status === "pending") {
        toast.info("Score transmis", {
          description:
            "Il comptera dès que l'équipe adverse l'aura confirmé.",
        });
      } else {
        toast.success("Score enregistré", {
          description: "Le tableau et le classement sont à jour.",
        });
      }
      onOpenChange(false);
    } catch (error) {
      toast.error("Score refusé", {
        description:
          error instanceof Error ? error.message : "Réessayez plus tard.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function decide(confirm: boolean) {
    setBusy(true);
    try {
      if (confirm) {
        await confirmResult({ matchId: match._id });
        toast.success("Score validé", {
          description: "Le tableau et le classement sont à jour.",
        });
      } else {
        await rejectResult({ matchId: match._id });
        toast("Score refusé", {
          description: "Le match reste à saisir.",
        });
      }
      onOpenChange(false);
    } catch (error) {
      toast.error("Action impossible", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {match.label} · Match {match.order}
          </DialogTitle>
          <DialogDescription>
            {match.phase === "pool"
              ? "Match de poule"
              : match.phase === "timed"
                ? "Match au temps"
                : "Match du tableau final"}{" "}
            · {proposing ? "proposez le score final." : "saisissez le résultat final."}
          </DialogDescription>
        </DialogHeader>

        {pending ? (
          <div
            className={cn(
              "flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs leading-5",
              canDecide
                ? "border-highlight/70 bg-highlight/12 text-highlight-foreground"
                : "border-border bg-muted/60 text-muted-foreground",
            )}
          >
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
            <span>
              {pendingIsMine
                ? `Votre score (${pending.a} · ${pending.b}) attend la confirmation de l'adversaire.`
                : `Score proposé par ${match.pendingByName ?? "l'équipe adverse"} : ${pending.a} · ${pending.b}. ${
                    canDecide
                      ? "Confirmez-le s'il est exact, refusez-le sinon."
                      : "Il comptera dès la confirmation de l'adversaire."
                  }`}
            </span>
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium">
                {match.entryAName ?? "Équipe A"}
              </Label>
              <Input
                type="number"
                min={0}
                value={scoreA}
                onChange={(event) => setScoreA(Number(event.target.value) || 0)}
              />
            </div>
            <span className="pt-5 text-sm text-muted-foreground">contre</span>
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium">
                {match.entryBName ?? "Équipe B"}
              </Label>
              <Input
                type="number"
                min={0}
                value={scoreB}
                onChange={(event) => setScoreB(Number(event.target.value) || 0)}
              />
            </div>
          </div>

          {canManage ? (
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium">Arbitre du match</Label>
              <PlayerCombobox
                value={refereeHit}
                onSelect={async (player) => {
                  setRefereeId(hitUserId(player) ?? null);
                  try {
                    await assignReferee({
                      matchId: match._id,
                      refereeId: hitUserId(player) ?? null,
                    });
                  } catch {
                    toast.error("Assignation impossible");
                  }
                }}
                roles={["admin", "referee"]}
                placeholder="Non assigné — rechercher un arbitre…"
                allowClear
                clearLabel="Retirer l'arbitre"
              />
              <p className="text-[11px] text-muted-foreground">
                Arbitres et administrateurs seulement. L'arbitre assigné peut
                saisir le score ; les administrateurs peuvent toujours le
                corriger.
              </p>
            </div>
          ) : null}

          <DialogFooter className="flex-col gap-2 sm:flex-row">
            {canDecide ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  className="gap-2 text-destructive"
                  disabled={busy}
                  onClick={() => decide(false)}
                >
                  Refuser
                </Button>
                <Button
                  type="button"
                  className="gap-2"
                  disabled={busy}
                  onClick={() => decide(true)}
                >
                  {busy ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
                  Confirmer le score
                </Button>
              </>
            ) : null}
            {canManage && match.status === "finished" ? (
              <Button
                type="button"
                variant="outline"
                className="gap-2"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await clearResult({ matchId: match._id });
                    toast("Résultat effacé");
                    onOpenChange(false);
                  } catch (error) {
                    toast.error("Effacement impossible", {
                      description:
                        error instanceof Error ? error.message : undefined,
                    });
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <RotateCcw className="size-4" />
                Effacer le résultat
              </Button>
            ) : null}
            <Button
              type="submit"
              variant={proposing ? "outline" : "default"}
              disabled={busy}
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              {proposing ? "Proposer ce score" : "Enregistrer le score"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function TimedMatchDialog({
  tournamentId,
  open,
  onOpenChange,
}: {
  tournamentId: Id<"tournaments">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const createTimedMatch = useMutation(api.matches.createTimedMatch);
  const entries = useQuery(api.tournaments.entries, { tournamentId });
  const [entryA, setEntryA] = useState<SearchOption | null>(null);
  const [entryB, setEntryB] = useState<SearchOption | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!entryA || !entryB || entryA.value === entryB.value) {
      toast.error("Choisissez deux équipes différentes.");
      return;
    }
    setBusy(true);
    try {
      await createTimedMatch({
        tournamentId,
        entryA: entryA.value as Id<"entries">,
        entryB: entryB.value as Id<"entries">,
      });
      toast.success("Match lancé");
      setEntryA(null);
      setEntryB(null);
      onOpenChange(false);
    } catch (error) {
      toast.error("Impossible de lancer le match", {
        description:
          error instanceof Error ? error.message : "Réessayez plus tard.",
      });
    } finally {
      setBusy(false);
    }
  }

  const options = (entries ?? []).map((entry) => ({
    value: entry._id,
    label: entry.name,
  }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Lancer un match</DialogTitle>
          <DialogDescription>
            Choisissez les deux équipes qui jouent maintenant.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label className="text-xs font-medium">Équipe 1</Label>
            <SearchCombobox
              value={entryA}
              options={options}
              onChange={setEntryA}
              placeholder="Choisir une équipe…"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label className="text-xs font-medium">Équipe 2</Label>
            <SearchCombobox
              value={entryB}
              options={options.filter(
                (option) => option.value !== entryA?.value,
              )}
              onChange={setEntryB}
              placeholder="Choisir une équipe…"
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={busy}
            >
              Annuler
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              Lancer le match
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function MatchesPanel({
  tournamentId,
  settings,
  canScore,
  canManage,
  structureGenerated,
  matches,
  entryCount,
}: {
  tournamentId: Id<"tournaments">;
  settings: TournamentSettings;
  canScore: boolean;
  canManage: boolean;
  structureGenerated: boolean;
  matches: MatchRow[];
  entryCount: number;
}) {
  const generate = useMutation(api.matches.generate);
  const resetStructure = useMutation(api.matches.resetStructure);
  const deleteMatch = useMutation(api.matches.deleteMatch);
  const standings = useQuery(api.matches.standings, { tournamentId });
  const [selected, setSelected] = useState<MatchRow | null>(null);
  const [showTimed, setShowTimed] = useState(false);
  const [filter, setFilter] = useState<"all" | "pool" | "bracket" | "timed">(
    "all",
  );
  const [busy, setBusy] = useState(false);

  const ordered = [...matches].sort((a, b) => a.order - b.order);
  const filtered =
    filter === "all"
      ? ordered
      : ordered.filter((match) => match.phase === filter);

  // Saisie ouverte aux joueurs : chacun propose, l'adversaire confirme.
  const playerEntry = settings.scoreEntry === "players";
  const iAmPlaying = (match: MatchRow) =>
    playerEntry && match.mySide !== null && match.status !== "finished";
  /** Le spectateur peut trancher un score proposé par l'autre côté du filet. */
  const canDecide = (match: MatchRow) =>
    match.pendingScoreA !== null &&
    match.pendingSide !== null &&
    (canScore ||
      canManage ||
      (playerEntry &&
        match.mySide !== null &&
        match.pendingSide !== match.mySide));
  const canAct = (match: MatchRow) =>
    canScore || canManage || iAmPlaying(match) || canDecide(match);

  const qualification =
    settings.hasPools && standings
      ? standings.pools.map((pool) => ({
          label: pool.label,
          names: pool.rows
            .slice(0, settings.qualifiersPerPool)
            .map((row) => row.name),
        }))
      : undefined;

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

  const bracketMatches = matches.filter((match) => match.phase === "bracket");
  const showBracket =
    settings.format === "classic" && bracketMatches.length > 0;

  return (
    <section className="flex flex-col gap-4">
      <div className="rounded-2xl border border-border bg-card p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-base font-bold tracking-tight">
              Tableaux et enchaînement des matchs
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {entryCount} équipe{entryCount > 1 ? "s" : ""} · {matches.length}{" "}
              match{matches.length > 1 ? "s" : ""} ·{" "}
              {settings.format === "timed"
                ? `${settings.matchDurationMinutes} min par match`
                : `${settings.setsToWin} manches gagnantes`}
            </p>
          </div>

          {canManage || canScore ? (
            <div className="flex flex-wrap gap-2">
              {canManage ? (
                <Button
                  className="gap-2"
                  disabled={busy}
                  onClick={() =>
                    run(
                      () => generate({ tournamentId }),
                      settings.format === "timed"
                        ? "Tournoi au temps ouvert"
                        : "Tableau généré",
                    )
                  }
                >
                  {busy ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Sparkles className="size-4" />
                  )}
                  {structureGenerated
                    ? "Régénérer le tableau"
                    : "Générer le tableau"}
                </Button>
              ) : null}
              {settings.format === "timed" || settings.allowJokers ? (
                <Button
                  variant="outline"
                  className="gap-2"
                  onClick={() => setShowTimed(true)}
                  disabled={entryCount < 2}
                >
                  <Play className="size-4" />
                  Lancer un match
                </Button>
              ) : null}
              {canManage && structureGenerated ? (
                <Button
                  variant="outline"
                  className="gap-2"
                  disabled={busy}
                  onClick={() =>
                    run(
                      () => resetStructure({ tournamentId }),
                      "Tableaux réinitialisés",
                    )
                  }
                >
                  <RotateCcw className="size-4" />
                  Réinitialiser
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>

        {canManage && entryCount < 2 ? (
          <p className="mt-4 flex items-start gap-2 rounded-lg border border-highlight/70 bg-highlight/12 px-3 py-2.5 text-xs leading-5 text-highlight-foreground">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            Composez au moins deux équipes dans l'onglet Équipes avant de générer
            le tableau.
          </p>
        ) : null}
      </div>

      {showBracket ? (
        <div className="rounded-2xl border border-border bg-card p-4">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold tracking-tight">
              Arbre des matchs
            </h3>
            <span className="text-[11px] text-muted-foreground">
              Des poules à la finale · cliquez sur un match pour saisir un score
            </span>
          </div>
          <BracketTree
            matches={matches}
            settings={settings}
            qualification={qualification}
            onSelectMatch={
              canScore || canManage || playerEntry ? setSelected : undefined
            }
          />
        </div>
      ) : null}

      <div className="rounded-2xl border border-border bg-card">
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <h3 className="text-sm font-bold tracking-tight">
            Liste des matchs
          </h3>
          <Select
            value={filter}
            onValueChange={(value) => setFilter(value as typeof filter)}
          >
            <SelectTrigger size="sm" className="sm:w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tous les matchs</SelectItem>
              <SelectItem value="pool">Matchs de poule</SelectItem>
              <SelectItem value="bracket">Tableau final</SelectItem>
              <SelectItem value="timed">Matchs au temps</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {filtered.length === 0 ? (
          <div className="px-4 py-14 text-center text-sm text-muted-foreground">
            Aucun match pour l'instant.
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Match</TableHead>
                <TableHead>Rencontre</TableHead>
                <TableHead>Score</TableHead>
                <TableHead>Statut</TableHead>
                {canScore || canManage || playerEntry ? (
                  <TableHead className="pr-4">Résultat</TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((match) => (
                <TableRow key={match._id}>
                  <TableCell className="pl-4">
                    <span className="text-xs font-semibold">
                      M{match.order}
                    </span>
                    <p className="text-[11px] text-muted-foreground">
                      {match.label}
                    </p>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col gap-0.5 text-sm">
                      <span
                        className={cn(
                          match.winner && match.entryA === match.winner
                            ? "font-semibold"
                            : "text-muted-foreground",
                        )}
                      >
                        {match.entryAName ?? "En attente"}
                      </span>
                      <span
                        className={cn(
                          match.winner && match.entryB === match.winner
                            ? "font-semibold"
                            : "text-muted-foreground",
                        )}
                      >
                        {match.entryBName ?? "En attente"}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="font-display text-sm font-bold">
                    <span>
                      {match.scoreA ?? "–"} · {match.scoreB ?? "–"}
                    </span>
                    {match.pendingScoreA !== null ? (
                      <p className="font-sans text-[11px] font-medium text-highlight-foreground">
                        proposé : {match.pendingScoreA} · {match.pendingScoreB}
                      </p>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    <Badge
                      className={cn(
                        match.pendingScoreA !== null
                          ? "bg-highlight text-highlight-foreground"
                          : match.status === "finished"
                            ? "bg-brand-soft text-primary"
                            : "bg-muted text-muted-foreground",
                      )}
                    >
                      {match.pendingScoreA !== null
                        ? "À valider"
                        : MATCH_STATUS_LABELS[match.status]}
                    </Badge>
                  </TableCell>
                  {canScore || canManage || playerEntry ? (
                    <TableCell className="pr-4">
                      <div className="flex items-center gap-1">
                        {canAct(match) ? (
                          <Button
                            variant="outline"
                            size="sm"
                            className="gap-1.5"
                            onClick={() => setSelected(match)}
                            disabled={!match.entryA || !match.entryB}
                          >
                            <Pencil className="size-3.5" />
                            {canDecide(match)
                              ? "Valider"
                              : canScore || canManage
                                ? "Saisir"
                                : "Proposer"}
                          </Button>
                        ) : (
                          <span className="px-1 text-[11px] text-muted-foreground">
                            —
                          </span>
                        )}
                        {canManage && match.phase === "timed" ? (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Supprimer le match"
                            onClick={() =>
                              run(
                                () => deleteMatch({ matchId: match._id }),
                                "Match supprimé",
                              )
                            }
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      {selected ? (
        <ScoreDialog
          key={selected._id}
          match={selected}
          canManage={canManage}
          canScore={canScore}
          scoreEntry={settings.scoreEntry}
          tournamentId={tournamentId}
          onOpenChange={(open) => {
            if (!open) setSelected(null);
          }}
        />
      ) : null}

      <TimedMatchDialog
        tournamentId={tournamentId}
        open={showTimed}
        onOpenChange={setShowTimed}
      />
    </section>
  );
}
