import { ScoreDialog } from "@/components/tournament/matches-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { formatWeight, launchOrder, planCourts } from "@/lib/badminton";
import {
  MATCH_STATUS_LABELS,
  PAIRS_ROTATION_LABELS,
  type EntryRow,
  type MatchRow,
  type TournamentSettings,
} from "@/lib/tournament";
import { cn } from "@/lib/utils";
import { useMutation } from "convex/react";
import {
  AlertTriangle,
  Clock,
  Loader2,
  Play,
  RotateCcw,
  Shuffle,
  Star,
  Users,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

/** Horloge légère : rafraîchit l'affichage des chronos toutes les 20 secondes. */
function useNow(intervalMs = 20000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}

function elapsedLabel(match: MatchRow, minutes: number, now: number): string {
  if (match.status !== "running" || !match.startedAt) {
    return `Match de ${minutes} minutes`;
  }
  const elapsed = Math.floor((now - match.startedAt) / 60000);
  const remaining = minutes - elapsed;
  if (remaining > 0) return `${elapsed} min · ${remaining} min restantes`;
  return `${elapsed} min · temps écoulé`;
}

export function RoundsPanel({
  tournamentId,
  settings,
  canScore,
  canManage,
  matches,
  entries,
}: {
  tournamentId: Id<"tournaments">;
  settings: TournamentSettings;
  canScore: boolean;
  canManage: boolean;
  matches: MatchRow[];
  entries: EntryRow[];
}) {
  const generateRound = useMutation(api.matches.generateRound);
  const launchNext = useMutation(api.matches.launchNext);
  const requeueMatch = useMutation(api.matches.requeueMatch);
  const [selected, setSelected] = useState<MatchRow | null>(null);
  const [busy, setBusy] = useState(false);
  const now = useNow();

  /**
   * Saisie par les joueurs : je peux proposer le score des matchs que je joue,
   * et valider celui que l'autre côté du filet a proposé.
   */
  const playerEntry = settings.scoreEntry === "players";
  const canPlay = (match: MatchRow) =>
    playerEntry &&
    match.mySide !== null &&
    (match.status !== "finished" ||
      (match.pendingScoreA !== null && match.pendingSide !== match.mySide));

  const timed = matches.filter((match) => match.phase === "timed");
  const rounds = [...new Set(timed.map((match) => match.round))].sort(
    (a, b) => a - b,
  );
  const currentRound = rounds.length > 0 ? rounds[rounds.length - 1] : 0;
  const previousRoundDone = timed
    .filter((match) => match.round === currentRound)
    .every((match) => match.status === "finished");

  const plan = planCourts<MatchRow>(timed, settings.courtCount);
  const byId = new Map(matches.map((match) => [match._id, match]));

  const roundPairs = entries.filter(
    (entry) => entry.roundIndex === currentRound,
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

  const courts = Array.from({ length: Math.max(1, settings.courtCount) }, (_, index) => index + 1);

  return (
    <section className="flex flex-col gap-4">
      <div className="rounded-2xl border border-border bg-card p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold tracking-tight">
              <Clock className="size-4 text-primary" />
              Ronde continue
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {settings.courtCount} terrain{settings.courtCount > 1 ? "s" : ""} ·{" "}
              {settings.matchDurationMinutes} min par match ·{" "}
              {PAIRS_ROTATION_LABELS[settings.pairsRotation]} ·{" "}
              {rounds.length} ronde{rounds.length > 1 ? "s" : ""} lancée
              {rounds.length > 1 ? "s" : ""}
            </p>
          </div>

          {canManage || canScore ? (
            <div className="flex flex-wrap gap-2">
              {canManage ? (
                <Button
                  className="gap-2"
                  disabled={busy || (rounds.length > 0 && !previousRoundDone)}
                  onClick={() =>
                    run(
                      () => generateRound({ tournamentId }),
                      `Ronde ${currentRound + 1} composée`,
                    )
                  }
                >
                  {busy ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Shuffle className="size-4" />
                  )}
                  {rounds.length === 0
                    ? "Composer la première ronde"
                    : "Composer la ronde suivante"}
                </Button>
              ) : null}
              <Button
                variant="outline"
                className="gap-2"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const result = (await launchNext({ tournamentId })) as {
                      launched: number;
                      waiting: number;
                    };
                    if (result.launched === 0) {
                      toast("Aucun terrain libre pour l'instant.");
                    }
                  }, "Matchs lancés")
                }
              >
                <Play className="size-4" />
                Lancer les matchs
              </Button>
            </div>
          ) : null}
        </div>

        {rounds.length > 0 && !previousRoundDone ? (
          <p className="mt-4 flex items-start gap-2 rounded-lg border border-highlight/70 bg-highlight/12 px-3 py-2.5 text-xs leading-5 text-highlight-foreground">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            La ronde {currentRound} n'est pas terminée : les matchs en retard
            passent d'abord. Terminez-les pour composer la ronde {currentRound + 1}.
          </p>
        ) : null}
      </div>

      {/* Terrains : qui joue où, et qui attend */}
      <div className="rounded-2xl border border-border bg-card p-4">
        <h3 className="text-sm font-bold tracking-tight">Occupation des terrains</h3>
        <p className="mt-1 text-[11px] text-muted-foreground">
          Priorité aux matchs du plus ancien round : aucun match en retard n'est
          doublé par la ronde suivante.
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {courts.map((court) => {
            const running = plan.running.find((item) => item.court === court);
            const upcoming = plan.upcoming.find((item) => item.court === court);
            const match = running?.match ?? upcoming?.match;
            const live = Boolean(running);
            return (
              <div
                key={court}
                className={cn(
                  "rounded-xl border p-3",
                  live
                    ? "border-primary bg-brand-soft"
                    : match
                      ? "border-border bg-background"
                      : "border-dashed border-border bg-muted/40",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-display text-xs font-bold tracking-wide uppercase">
                    Terrain {court}
                  </p>
                  {live ? (
                    <Badge className="bg-primary text-primary-foreground">
                      En cours
                    </Badge>
                  ) : match ? (
                    <Badge variant="outline" className="text-[10px]">
                      À lancer
                    </Badge>
                  ) : (
                    <span className="text-[10px] text-muted-foreground">
                      Libre
                    </span>
                  )}
                </div>
                {match ? (
                  <div className="mt-2">
                    <p className="text-sm font-medium">
                      {match.entryAName ?? "En attente"}
                    </p>
                    <p className="text-xs text-muted-foreground">contre</p>
                    <p className="text-sm font-medium">
                      {match.entryBName ?? "En attente"}
                    </p>
                    <p className="mt-2 text-[11px] text-muted-foreground">
                      {elapsedLabel(match, settings.matchDurationMinutes, now)}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {(canScore || canManage || canPlay(match)) && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 gap-1.5 text-xs"
                          onClick={() => setSelected(match)}
                          disabled={!match.entryA || !match.entryB}
                        >
                          Saisir le score
                        </Button>
                      )}
                      {live && canManage ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 gap-1.5 text-xs"
                          disabled={busy}
                          onClick={() =>
                            run(
                              () => requeueMatch({ matchId: match._id }),
                              "Terrain libéré",
                            )
                          }
                        >
                          <RotateCcw className="size-3" />
                          Libérer
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Aucun match programmé sur ce terrain.
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {plan.waiting.length > 0 ? (
          <div className="mt-4 rounded-xl border border-border bg-muted/40 p-3">
            <p className="text-xs font-semibold">
              File d'attente · {plan.waiting.length} match
              {plan.waiting.length > 1 ? "s" : ""}
            </p>
            <ul className="mt-2 space-y-1">
              {plan.waiting.slice(0, 8).map((match) => (
                <li
                  key={match.order}
                  className="flex items-center justify-between gap-2 text-xs text-muted-foreground"
                >
                  <span>
                    Ronde {match.round} · {match.entryAName ?? "?"} —{" "}
                    {match.entryBName ?? "?"}
                  </span>
                  <span className="font-display font-semibold">
                    M{String(match.order).padStart(2, "0")}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      {/* Paires de la ronde en cours, avec leur poids de jeu */}
      {roundPairs.length > 0 ? (
        <div className="rounded-2xl border border-border bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-bold tracking-tight">
              <Users className="size-4 text-primary" />
              Paires de la ronde {currentRound}
            </h3>
            <span className="text-[11px] text-muted-foreground">
              Poids calculé avec la grille des classements
            </span>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {roundPairs.map((entry) => (
              <div
                key={entry._id}
                className="rounded-lg border border-border bg-background px-3 py-2"
              >
                <p className="text-sm font-medium">{entry.name}</p>
                <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                  {entry.members.map((member) => (
                    <span key={member._id}>
                      {member.playerName}
                      {member.isJoker ? " (joker)" : ""}
                      {" · "}
                      {formatWeight(member.weight)}
                    </span>
                  ))}
                </p>
                <p className="mt-1 flex items-center gap-1.5 text-[11px] font-semibold text-primary">
                  <Star className="size-3" />
                  Poids de la paire : {formatWeight(entry.teamWeight)}
                  {entry.isJoker ? " · joker" : ""}
                </p>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Enchaînement des matchs, ronde par ronde */}
      <div className="rounded-2xl border border-border bg-card">
        <div className="border-b border-border px-4 py-3">
          <h3 className="text-sm font-bold tracking-tight">
            Enchaînement des matchs
          </h3>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Les matchs du round précédent non joués sont toujours en tête de liste.
          </p>
        </div>

        {timed.length === 0 ? (
          <div className="px-4 py-14 text-center text-sm text-muted-foreground">
            Aucune ronde lancée pour l'instant.
          </div>
        ) : (
          <div className="divide-y divide-border">
            {rounds
              .slice()
              .reverse()
              .map((round) => (
                <div key={round} className="px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold tracking-wide uppercase">
                      Ronde {round}
                    </p>
                    <span className="text-[11px] text-muted-foreground">
                      {
                        timed.filter(
                          (match) =>
                            match.round === round && match.status === "finished",
                        ).length
                      }
                      /{timed.filter((match) => match.round === round).length}{" "}
                      joués
                    </span>
                  </div>
                  <ul className="mt-2 space-y-1.5">
                    {launchOrder(
                      timed.filter((match) => match.round === round),
                    ).map((match) => {
                      const entry = byId.get(match._id);
                      return (
                        <li
                          key={match._id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm">
                              <span
                                className={cn(
                                  match.winner && match.entryA === match.winner
                                    ? "font-semibold"
                                    : "text-muted-foreground",
                                )}
                              >
                                {match.entryAName ?? "En attente"}
                              </span>
                              <span className="mx-1.5 text-xs text-muted-foreground">
                                contre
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
                            </p>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              M{String(match.order).padStart(2, "0")}
                              {match.court ? ` · Terrain ${match.court}` : ""}
                              {entry?.label ? ` · ${entry.label}` : ""}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-display text-sm font-bold">
                              {match.scoreA ?? "–"} · {match.scoreB ?? "–"}
                            </span>
                            <Badge
                              className={cn(
                                match.status === "finished"
                                  ? "bg-brand-soft text-primary"
                                  : match.status === "running"
                                    ? "bg-primary text-primary-foreground"
                                    : "bg-muted text-muted-foreground",
                              )}
                            >
                              {MATCH_STATUS_LABELS[match.status]}
                            </Badge>
                            {canScore || canManage || canPlay(match) ? (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 text-xs"
                                onClick={() => setSelected(match)}
                                disabled={!match.entryA || !match.entryB}
                              >
                                Saisir
                              </Button>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
          </div>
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
    </section>
  );
}
