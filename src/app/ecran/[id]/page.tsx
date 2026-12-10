import { notFound } from "next/navigation";
import { AutoRefresh, FullScreenButton, LiveClock } from "@/components/live-screen";
import { getTournament, listMatches, listSeries } from "@/lib/queries";
import { parseSettings } from "@/domain/types";
import {
  buildSeriesBoard,
  courtBoard,
  seriesBoard,
  seriesLabel,
  type SeriesSlot,
} from "@/domain/series";

export const dynamic = "force-dynamic";

type LiveMatch = Awaited<ReturnType<typeof listMatches>>[number];

function TeamLines({ match }: { match: LiveMatch }) {
  return (
    <div className="mt-3 space-y-1">
      <p className="text-[15px] font-semibold leading-tight">{match.entry_a_name ?? "À déterminer"}</p>
      <p className="text-[15px] font-semibold leading-tight">{match.entry_b_name ?? "À déterminer"}</p>
    </div>
  );
}

function ScoreLine({ match }: { match: LiveMatch }) {
  if (match.forfeit_side) {
    return (
      <p className="mt-3 text-[13px] font-semibold text-warn">
        Forfait · {match.score_a} – {match.score_b}
      </p>
    );
  }
  if (match.status === "finished") {
    return (
      <p className="mt-3 text-[28px] font-semibold tabular-nums leading-none">
        {match.score_a} – {match.score_b}
      </p>
    );
  }
  if (match.pending_score_a !== null && match.pending_score_b !== null) {
    return (
      <p className="mt-3 text-[13px] font-semibold text-warn">
        Score proposé {match.pending_score_a} – {match.pending_score_b}
      </p>
    );
  }
  return (
    <p className="mt-3 text-[13px] font-medium text-muted">
      {match.status === "running" ? "En cours" : "À venir"}
    </p>
  );
}

function PreviousSeries({ slot, matches }: { slot: SeriesSlot; matches: LiveMatch[] }) {
  return (
    <section className="rounded-2xl border border-line bg-card p-4">
      <h2 className="text-[13px] font-semibold uppercase tracking-wide text-muted">
        {seriesLabel(slot.phase, slot.round)} — terminée
      </h2>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {[...matches]
          .sort((a, b) => (a.court ?? 99) - (b.court ?? 99))
          .map((match) => (
            <div key={match.id} className="rounded-xl bg-canvas px-3 py-2">
              <p className="text-[11.5px] font-semibold text-muted">
                {match.court ? `Terrain ${match.court}` : "Terrain —"}
              </p>
              <p className="mt-0.5 truncate text-[13px] font-semibold">
                {match.entry_a_name ?? "—"} <span className="text-muted">/</span> {match.entry_b_name ?? "—"}
              </p>
              <p className="text-[13px] font-semibold tabular-nums">
                {match.forfeit_side ? "Forfait " : ""}
                {match.score_a} – {match.score_b}
              </p>
            </div>
          ))}
      </div>
    </section>
  );
}

export default async function LiveScreenPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tournament = await getTournament(id);
  if (!tournament) notFound();

  const settings = parseSettings(tournament.settings);
  const [seriesRows, matches] = await Promise.all([listSeries(id), listMatches(id)]);
  const slots = buildSeriesBoard(seriesRows, matches);
  const board = seriesBoard(slots);
  const current = board.current;
  const currentMatches = current
    ? matches.filter((match) => match.phase === current.phase && match.round === current.round)
    : [];
  const courts = courtBoard(currentMatches, settings.courtCount);
  const nextMatches = board.next
    ? matches
        .filter((match) => match.phase === board.next!.phase && match.round === board.next!.round)
        .sort((a, b) => a.seq - b.seq)
    : [];

  return (
    <main className="min-h-screen bg-canvas px-4 py-5 sm:px-6">
      <AutoRefresh seconds={5} />
      <div className="mx-auto max-w-[1500px]">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-[0.18em] text-accent-dark">CBAB · Terrains</p>
            <h1 className="mt-1 text-[28px] font-semibold tracking-[-0.02em] sm:text-[34px]">{tournament.name}</h1>
            <p className="mt-1 text-[14px] text-muted">
              {current
                ? `${seriesLabel(current.phase, current.round)} · ${settings.matchDurationMinutes} min · même chrono pour tous les terrains`
                : "En attente de la prochaine série"}
            </p>
          </div>
          <div className="flex items-end gap-4">
            <div className="text-right">
              <p className="text-[11.5px] font-semibold uppercase tracking-wide text-muted">Chrono</p>
              <LiveClock
                endsAt={current?.ends_at ?? null}
                className="block text-[56px] font-semibold leading-none tracking-[-0.03em] sm:text-[72px]"
              />
            </div>
            <FullScreenButton />
          </div>
        </header>

        <div className="mt-5 grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="space-y-4">
            <section>
              <h2 className="text-[13px] font-semibold uppercase tracking-wide text-muted">Série en cours</h2>
              {current && current.started ? (
                <div className="mt-2 grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
                  {courts.map(({ court, match }) => (
                    <article
                      key={court}
                      className={`rounded-2xl border-2 bg-card p-4 ${
                        match ? "border-accent/25" : "border-dashed border-line"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <p className="text-[12px] font-semibold uppercase tracking-wide text-accent-dark">
                          Terrain {court}
                        </p>
                        {match?.status === "running" ? (
                          <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent-dark">
                            En cours
                          </span>
                        ) : null}
                      </div>
                      {match ? (
                        <>
                          <TeamLines match={match} />
                          <ScoreLine match={match} />
                        </>
                      ) : (
                        <p className="mt-3 text-[14px] text-muted">Terrain libre</p>
                      )}
                    </article>
                  ))}
                </div>
              ) : (
                <p className="mt-2 rounded-2xl border border-dashed border-line bg-card p-6 text-[15px] text-muted">
                  {current
                    ? "Série prête : le chrono part au signal de l'organisation."
                    : "Aucune série en cours pour le moment."}
                </p>
              )}
            </section>

            {board.previous ? (
              <PreviousSeries
                slot={board.previous}
                matches={matches.filter(
                  (match) =>
                    match.phase === board.previous!.phase && match.round === board.previous!.round,
                )}
              />
            ) : null}
          </div>

          <aside className="space-y-4">
            <section className="rounded-2xl border border-line bg-card p-4">
              <h2 className="text-[13px] font-semibold uppercase tracking-wide text-muted">
                {board.next ? `${seriesLabel(board.next.phase, board.next.round)} — à venir` : "Série suivante"}
              </h2>
              {board.next && nextMatches.length > 0 ? (
                <ul className="mt-2 space-y-2">
                  {nextMatches.map((match) => (
                    <li key={match.id} className="rounded-xl bg-canvas px-3 py-2 text-[13px]">
                      <p className="font-semibold">{match.entry_a_name ?? "À déterminer"}</p>
                      <p className="font-semibold">
                        <span className="text-muted">contre</span> {match.entry_b_name ?? "À déterminer"}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-[13.5px] text-muted">En préparation.</p>
              )}
            </section>

            <section className="rounded-2xl border border-line bg-card p-4">
              <h2 className="text-[13px] font-semibold uppercase tracking-wide text-muted">Repères</h2>
              <ul className="mt-2 space-y-1.5 text-[13.5px] text-muted">
                <li>Un seul chrono : tous les terrains s&apos;arrêtent ensemble.</li>
                <li>Le score se saisit à la fin du temps de jeu.</li>
                <li>Une équipe absente est déclarée forfait.</li>
              </ul>
            </section>
          </aside>
        </div>
      </div>
    </main>
  );
}
