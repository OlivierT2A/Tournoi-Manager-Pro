"use client";

import { useState } from "react";
import { proposeScore, respondScore } from "@/app/actions/scores";
import { formatTime } from "@/lib/format";

export type PlayerMatch = {
  id: string;
  label: string;
  entry_a: string | null;
  entry_b: string | null;
  entry_a_name: string | null;
  entry_b_name: string | null;
  status: string;
  court: number | null;
  scheduled_at: number | null;
  score_a: number | null;
  score_b: number | null;
  pending_side: string | null;
  pending_score_a: number | null;
  pending_score_b: number | null;
  pending_by: string | null;
};

/** Minuscules sans accents : « Élise » se trouve en tapant « elise ». */
function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Liste des matchs du joueur, avec une recherche par nom de joueur et
 * autocomplétion. La recherche filtre les matchs où l'un des deux camps
 * contient le nom tapé.
 */
export function PlayerMatchList({
  tournamentId,
  viewerId,
  myEntryIds,
  playersCanScore,
  playerNames,
  matches,
}: {
  tournamentId: string;
  viewerId: string;
  myEntryIds: string[];
  playersCanScore: boolean;
  playerNames: string[];
  matches: PlayerMatch[];
}) {
  const [query, setQuery] = useState("");
  const myEntrySet = new Set(myEntryIds);
  const needle = normalize(query);
  const visible = needle
    ? matches.filter(
        (match) =>
          normalize(match.entry_a_name ?? "").includes(needle) ||
          normalize(match.entry_b_name ?? "").includes(needle),
      )
    : matches;
  const datalistId = `match-player-names-${tournamentId}`;

  return (
    <>
      <div className="mb-2.5 flex flex-wrap items-center gap-2">
        <input
          type="search"
          className="input h-10 max-w-[320px] flex-1"
          placeholder="Rechercher un joueur…"
          aria-label="Rechercher un joueur dans les matchs"
          list={datalistId}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <datalist id={datalistId}>
          {playerNames.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <span className="text-[12.5px] text-muted">
          {needle ? `${visible.length} match${visible.length > 1 ? "s" : ""} sur ${matches.length}` : `${matches.length} match${matches.length > 1 ? "s" : ""}`}
        </span>
      </div>
      {matches.length === 0 ? (
        <p className="px-5 py-9 text-center text-sm font-semibold">Aucun match programmé</p>
      ) : visible.length === 0 ? (
        <p className="px-5 py-9 text-center text-sm text-muted">Aucun match pour ce joueur.</p>
      ) : (
        <div>
          {visible.map((match) => {
            const side = myEntrySet.has(match.entry_a ?? "")
              ? "A"
              : myEntrySet.has(match.entry_b ?? "")
                ? "B"
                : null;
            const waitingSide = match.pending_side === "A" ? "B" : "A";
            const canScore = Boolean(side) && match.status !== "finished" && playersCanScore;
            const pending = match.pending_score_a !== null && match.pending_score_b !== null;
            return (
              <div key={match.id} className="list-row flex-wrap">
                <div className="w-16 shrink-0 text-xs text-muted">{match.label}</div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[14px] font-medium">
                    {match.entry_a_name ?? "À déterminer"} — {match.entry_b_name ?? "À déterminer"}
                  </div>
                  <div className="mt-0.5 text-xs text-muted">
                    {match.status === "finished"
                      ? "Terminé"
                      : pending
                        ? "Score en attente de confirmation"
                        : match.status === "running"
                          ? "En cours"
                          : "À jouer"}
                    {match.court ? ` · terrain ${match.court}` : ""}
                    {match.scheduled_at ? ` · ${formatTime(match.scheduled_at)}` : ""}
                  </div>
                </div>
                <div className="shrink-0 text-[15px] font-semibold tabular-nums">
                  {match.score_a ?? "–"} <span className="text-muted">/</span> {match.score_b ?? "–"}
                </div>
                {canScore ? (
                  <div className="mt-2 flex w-full flex-col gap-2">
                    {pending ? (
                      <div className="rounded-lg border border-line bg-canvas px-3 py-2 text-[13px]">
                        Proposition : <strong>{match.pending_score_a}</strong> –{" "}
                        <strong>{match.pending_score_b}</strong>
                        {side === waitingSide ? (
                          <span className="text-muted"> · à confirmer par votre équipe</span>
                        ) : match.pending_by === viewerId ? (
                          <span className="text-muted"> · en attente de l&apos;adversaire</span>
                        ) : null}
                      </div>
                    ) : null}
                    {side && !match.pending_by ? (
                      <form action={proposeScore} className="flex flex-wrap items-center gap-1.5">
                        <input type="hidden" name="tournamentId" value={tournamentId} />
                        <input type="hidden" name="returnTo" value={`/tournois/${tournamentId}`} />
                        <input type="hidden" name="matchId" value={match.id} />
                        <input
                          className="input h-9 w-14 text-center"
                          name="scoreA"
                          type="number"
                          min={0}
                          max={99}
                          required
                          aria-label="Score de la première équipe"
                        />
                        <span className="text-xs text-muted">–</span>
                        <input
                          className="input h-9 w-14 text-center"
                          name="scoreB"
                          type="number"
                          min={0}
                          max={99}
                          required
                          aria-label="Score de la seconde équipe"
                        />
                        <button type="submit" className="btn-quiet">
                          Proposer le score
                        </button>
                      </form>
                    ) : null}
                    {side === waitingSide && match.pending_by ? (
                      <div className="flex flex-wrap gap-2">
                        <form action={respondScore}>
                          <input type="hidden" name="tournamentId" value={tournamentId} />
                          <input type="hidden" name="returnTo" value={`/tournois/${tournamentId}`} />
                          <input type="hidden" name="matchId" value={match.id} />
                          <input type="hidden" name="accept" value="1" />
                          <button type="submit" className="btn-primary">
                            Confirmer le score
                          </button>
                        </form>
                        <form action={respondScore}>
                          <input type="hidden" name="tournamentId" value={tournamentId} />
                          <input type="hidden" name="returnTo" value={`/tournois/${tournamentId}`} />
                          <input type="hidden" name="matchId" value={match.id} />
                          <input type="hidden" name="accept" value="0" />
                          <button type="submit" className="btn-ghost">
                            Refuser
                          </button>
                        </form>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
