import Link from "next/link";
import { Badge, Card, Notice } from "@/components/ui";
import { LiveClock } from "@/components/live-screen";
import {
  closeSeries,
  declareForfeit,
  openSeries,
  regenerateSeries,
  setAttendance,
} from "@/app/actions/series";
import { startMatch } from "@/app/actions/organisation";
import {
  canClose,
  canRegenerate,
  canStart,
  seriesBoard,
  seriesLabel,
  type SeriesSlot,
} from "@/domain/series";

type PanelMatch = {
  id: string;
  phase: string;
  round: number;
  seq: number;
  label: string;
  entry_a: string | null;
  entry_b: string | null;
  entry_a_name: string | null;
  entry_b_name: string | null;
  score_a: number | null;
  score_b: number | null;
  status: "scheduled" | "running" | "finished";
  court: number | null;
  forfeit_side: "A" | "B" | null;
};

/**
 * Conduite du tournoi, série par série : départ du chrono, lancement des matchs
 * sur les terrains, forfaits, pointage et clôture. Le même chrono vaut pour
 * tous les terrains.
 */
export function SeriesPanel({
  tournamentId,
  timed,
  courtCount,
  matchDuration,
  slots,
  matches,
  players,
  presentIds,
}: {
  tournamentId: string;
  timed: boolean;
  courtCount: number;
  matchDuration: number;
  slots: SeriesSlot[];
  matches: PanelMatch[];
  players: Array<{ id: string; player_name: string }>;
  presentIds: string[];
}) {
  const now = Date.now();
  const board = seriesBoard(slots);
  const current = board.current;
  const present = new Set(presentIds);

  if (!current) {
    return (
      <Card className="mt-3.5 p-5">
        <p className="text-[13.5px] text-muted">
          Toutes les séries sont terminées. Générez le tableau suivant ou clôturez le tournoi.
        </p>
      </Card>
    );
  }

  const currentMatches = matches
    .filter((match) => match.phase === current.phase && match.round === current.round)
    .sort((a, b) => (a.court ?? 99) - (b.court ?? 99) || a.seq - b.seq);
  const canOpen = !current.started && canClose(current) === false && canStart(current, board.previous, now);
  const blockedByTimer = !current.started && board.previous !== null && !canStart(current, board.previous, now);

  return (
    <Card className="mt-3.5 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-[14px] font-semibold">{seriesLabel(current.phase, current.round)}</span>
          <Badge tone={current.done ? "ok" : current.started ? "accent" : "default"}>
            {current.done ? "Terminée" : current.started ? "En cours" : "Prête"}
          </Badge>
          <span className="text-[13px] text-muted">
            {current.finished} / {current.total} match(s) joué(s) · {matchDuration} min
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Link href={`/ecran/${tournamentId}`} target="_blank" rel="noreferrer" className="btn-ghost">
            Ouvrir l&apos;écran public
          </Link>
          {!current.started ? (
            <form action={openSeries}>
              <input type="hidden" name="tournamentId" value={tournamentId} />
              <button type="submit" className="btn-primary" disabled={!canOpen}>
                Démarrer la série
              </button>
            </form>
          ) : (
            <form action={closeSeries}>
              <input type="hidden" name="tournamentId" value={tournamentId} />
              <button type="submit" className="btn-primary" disabled={!canClose(current)}>
                Clôturer la série
              </button>
            </form>
          )}
          {timed && !current.started ? (
            <form action={regenerateSeries}>
              <input type="hidden" name="tournamentId" value={tournamentId} />
              <button type="submit" className="btn-ghost" disabled={!canRegenerate(current)}>
                Régénérer
              </button>
            </form>
          ) : null}
        </div>
      </div>

      {blockedByTimer ? (
        <div className="px-5 pt-4">
          <Notice tone="info">
            La série suivante attend la fin du chrono de la précédente. Un terrain reste occupé jusqu&apos;à la fin
            de la série, même si le score est déjà saisi.
          </Notice>
        </div>
      ) : null}

      {current.started && current.missing > 0 ? (
        <div className="px-5 pt-4">
          <Notice tone="info">
            {current.missing} match(s) sans score. La clôture de la série est bloquée tant qu&apos;il manque un score :
            les joueurs peuvent saisir, l&apos;arbitre peut trancher.
          </Notice>
        </div>
      ) : null}

      {current.started ? (
        <div className="grid gap-3 p-5 sm:grid-cols-2 xl:grid-cols-3">
          {currentMatches.length === 0 ? (
            <p className="text-[13.5px] text-muted">Aucun match dans cette série.</p>
          ) : (
            currentMatches.map((match) => (
              <div key={match.id} className="rounded-xl border border-line-soft bg-canvas/60 p-3.5">
                <div className="flex items-center justify-between text-[12.5px] font-semibold text-muted">
                  <span>{match.court ? `Terrain ${match.court}` : "Sans terrain"}</span>
                  <span>{match.status === "finished" ? "Terminé" : match.status === "running" ? "En cours" : "À lancer"}</span>
                </div>
                <div className="mt-2 text-[14px] font-semibold leading-snug">
                  {match.entry_a_name ?? "À déterminer"}
                  <br />
                  {match.entry_b_name ?? "À déterminer"}
                </div>
                {match.forfeit_side ? (
                  <p className="mt-2 text-[13px] font-semibold text-warn">
                    Forfait {match.forfeit_side === "A" ? "équipe A" : "équipe B"} · {match.score_a} – {match.score_b}
                  </p>
                ) : match.status === "finished" ? (
                  <p className="mt-2 text-[15px] font-semibold tabular-nums">
                    {match.score_a} – {match.score_b}
                  </p>
                ) : (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {match.status === "scheduled" ? (
                      <form action={startMatch} className="flex items-center gap-1.5">
                        <input type="hidden" name="matchId" value={match.id} />
                        <input type="hidden" name="tournamentId" value={tournamentId} />
                        <input
                          className="input h-8 w-14 text-center"
                          name="court"
                          type="number"
                          min={1}
                          max={courtCount}
                          defaultValue={match.court ?? ""}
                          placeholder="T."
                          aria-label="Terrain"
                        />
                        <button type="submit" className="btn-quiet">
                          Lancer
                        </button>
                      </form>
                    ) : null}
                    {(["A", "B"] as const).map((side) => (
                      <form key={side} action={declareForfeit}>
                        <input type="hidden" name="matchId" value={match.id} />
                        <input type="hidden" name="tournamentId" value={tournamentId} />
                        <input type="hidden" name="side" value={side} />
                        <button type="submit" className="btn-quiet text-warn">
                          Forfait {side}
                        </button>
                      </form>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      ) : null}

      {board.next ? (
        <div className="border-t border-line-soft px-5 py-3.5 text-[13px] text-muted">
          Ensuite : {seriesLabel(board.next.phase, board.next.round)} · {board.next.total} match(s) préparé(s)
          {board.next.started ? "" : " · équipes régénérables avant le départ"}
        </div>
      ) : null}

      <div className="border-t border-line-soft px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[13px] font-semibold">Présents au pointage</p>
          <p className="text-[12.5px] text-muted">
            Information seulement : la génération n&apos;attend pas le pointage. Les joueurs peuvent confirmer depuis
            leur page tournoi.
          </p>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {players.length === 0 ? (
            <p className="text-[13px] text-muted">Aucun joueur confirmé.</p>
          ) : (
            players.map((player) => {
              const here = present.has(player.id);
              return (
                <form key={player.id} action={setAttendance}>
                  <input type="hidden" name="tournamentId" value={tournamentId} />
                  <input type="hidden" name="registrationId" value={player.id} />
                  <input type="hidden" name="present" value={here ? "0" : "1"} />
                  <button
                    type="submit"
                    className={`inline-flex h-8 items-center rounded-full border px-3 text-[12.5px] font-semibold ${
                      here
                        ? "border-[#cfe9df] bg-ok-soft text-ok"
                        : "border-line bg-card text-muted hover:border-[#d3d7e2]"
                    }`}
                  >
                    {here ? "✓ " : ""}
                    {player.player_name}
                  </button>
                </form>
              );
            })
          )}
        </div>
      </div>
    </Card>
  );
}
