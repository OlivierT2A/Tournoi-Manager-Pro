import { ScoreDialog } from "@/components/tournament/matches-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { SearchCombobox, type SearchOption } from "@/components/search-combobox";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { disciplineLabel } from "@/lib/badminton";
import {
  MATCH_STATUS_LABELS,
  type EntryRow,
  type MatchRow,
  type TournamentSettings,
} from "@/lib/tournament";
import { cn } from "@/lib/utils";
import { useMutation } from "convex/react";
import { AlertTriangle, Loader2, Plus, Swords, Trash2, Trophy } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

export function InterclubPanel({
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
  const createEncounter = useMutation(api.interclub.createEncounter);
  const deleteEncounter = useMutation(api.interclub.deleteEncounter);
  const [entryA, setEntryA] = useState<SearchOption | null>(null);
  const [entryB, setEntryB] = useState<SearchOption | null>(null);
  const [selected, setSelected] = useState<MatchRow | null>(null);
  const [busy, setBusy] = useState(false);

  /** Saisie par les joueurs : proposer le score de son match, valider l'autre. */
  const playerEntry = settings.scoreEntry === "players";
  const canPlay = (match: MatchRow) =>
    playerEntry &&
    match.mySide !== null &&
    (match.status !== "finished" ||
      (match.pendingScoreA !== null && match.pendingSide !== match.mySide));

  const teamName = (id: Id<"entries"> | null) =>
    (id && entries.find((entry) => entry._id === id)?.name) ?? "Équipe";

  const encounters = [
    ...new Set(
      matches
        .filter((match) => match.phase === "interclub")
        .map((match) => match.encounterIndex ?? 0),
    ),
  ].sort((a, b) => a - b);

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
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold tracking-tight">
              <Swords className="size-4 text-primary" />
              Rencontres interéquipes
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {settings.interclubDisciplines.length} match
              {settings.interclubDisciplines.length > 1 ? "s" : ""} par rencontre (
              {settings.interclubDisciplines.map(disciplineLabel).join(", ")}) ·{" "}
              {settings.interclubWin}/{settings.interclubDraw}/
              {settings.interclubLoss} points de rencontre
            </p>
          </div>

          {canManage ? (
            <div className="flex flex-wrap items-end gap-2">
              <div className="flex flex-col gap-1.5">
                <Label className="text-xs font-medium">Équipe 1</Label>
                <SearchCombobox
                  className="w-52"
                  value={entryA}
                  options={entries.map((entry) => ({
                    value: entry._id,
                    label: entry.name,
                  }))}
                  onChange={setEntryA}
                  placeholder="Choisir une équipe…"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label className="text-xs font-medium">Équipe 2</Label>
                <SearchCombobox
                  className="w-52"
                  value={entryB}
                  options={entries
                    .map((entry) => ({
                      value: entry._id,
                      label: entry.name,
                    }))
                    .filter((option) => option.value !== entryA?.value)}
                  onChange={setEntryB}
                  placeholder="Choisir une équipe…"
                />
              </div>
              <Button
                className="gap-2"
                disabled={
                  busy ||
                  entryA === null ||
                  entryB === null ||
                  entryA.value === entryB.value
                }
                onClick={() =>
                  run(async () => {
                    if (!entryA || !entryB) return;
                    await createEncounter({
                      tournamentId,
                      entryA: entryA.value as Id<"entries">,
                      entryB: entryB.value as Id<"entries">,
                    });
                    setEntryA(null);
                    setEntryB(null);
                  }, "Rencontre créée")
                }
              >
                {busy ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Plus className="size-4" />
                )}
                Créer la rencontre
              </Button>
            </div>
          ) : null}
        </div>

        {entries.length < 2 ? (
          <p className="mt-4 flex items-start gap-2 rounded-lg border border-highlight/70 bg-highlight/12 px-3 py-2.5 text-xs leading-5 text-highlight-foreground">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            Créez au moins deux équipes dans l'onglet Équipes : une rencontre
            oppose deux clubs ou deux équipes du club.
          </p>
        ) : null}
      </div>

      {encounters.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card px-4 py-14 text-center text-sm text-muted-foreground">
          Aucune rencontre programmée pour l'instant.
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {encounters.map((index) => {
            const encounterMatches = matches
              .filter(
                (match) =>
                  match.phase === "interclub" &&
                  (match.encounterIndex ?? 0) === index,
              )
              .sort((a, b) => a.order - b.order);
            const first = encounterMatches[0];
            const finished = encounterMatches.filter(
              (match) => match.status === "finished",
            ).length;
            const winsA = encounterMatches.filter(
              (match) =>
                match.status === "finished" &&
                (match.scoreA ?? 0) > (match.scoreB ?? 0),
            ).length;
            const winsB = encounterMatches.filter(
              (match) =>
                match.status === "finished" &&
                (match.scoreB ?? 0) > (match.scoreA ?? 0),
            ).length;
            const complete = finished === encounterMatches.length;

            return (
              <div
                key={index}
                className="rounded-2xl border border-border bg-card"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
                  <div>
                    <h3 className="text-sm font-bold tracking-tight">
                      Rencontre {index + 1}
                    </h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {teamName(first?.entryA ?? null)} ·{" "}
                      {winsA} — {winsB} · {teamName(first?.entryB ?? null)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {complete ? (
                      <Badge className="bg-highlight text-highlight-foreground">
                        <Trophy className="size-3" />
                        {winsA === winsB
                          ? "Match nul"
                          : `${teamName(
                              winsA > winsB
                                ? (first?.entryA ?? null)
                                : (first?.entryB ?? null),
                            )} remporte la rencontre`}
                      </Badge>
                    ) : (
                      <Badge className="bg-muted text-muted-foreground">
                        {finished}/{encounterMatches.length} matchs joués
                      </Badge>
                    )}
                    {canManage ? (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Supprimer la rencontre"
                        disabled={busy}
                        onClick={() =>
                          run(
                            () => deleteEncounter({ tournamentId, encounterIndex: index }),
                            "Rencontre supprimée",
                          )
                        }
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    ) : null}
                  </div>
                </div>

                <ul className="divide-y divide-border">
                  {encounterMatches.map((match) => (
                    <li
                      key={match._id}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
                    >
                      <div className="flex items-center gap-3">
                        <Badge variant="outline" className="font-display text-[11px]">
                          {match.discipline ?? "—"}
                        </Badge>
                        <span className="text-sm">
                          {match.discipline
                            ? disciplineLabel(match.discipline)
                            : match.label}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-display text-sm font-bold">
                          {match.scoreA ?? "–"} · {match.scoreB ?? "–"}
                        </span>
                        <Badge
                          className={cn(
                            match.status === "finished"
                              ? "bg-brand-soft text-primary"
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
                          >
                            {match.pendingScoreA !== null &&
                            match.pendingSide !== match.mySide
                              ? "Valider"
                              : canScore || canManage
                                ? "Saisir"
                                : "Proposer"}
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}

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
