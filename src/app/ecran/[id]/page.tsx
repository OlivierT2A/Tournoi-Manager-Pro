import Link from "next/link";
import { notFound } from "next/navigation";
import { AutoRefresh, FullScreenButton, LiveClock } from "@/components/live-screen";
import { getTournament, listEntries, listMatches, listRegistrations, listSeries } from "@/lib/queries";
import { parseSettings } from "@/domain/types";
import { computeStandings, poolLabel } from "@/domain/draw";
import { individualStandings } from "@/domain/standings";
import { IndividualRanking } from "@/components/ranking";
import {
  buildSeriesBoard,
  matchEndsAt,
  seriesBoard,
  seriesLabel,
  seriesPhase,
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

/** Score d'un match, ou « Score non saisi » après l'arrêt d'une série. */
function resultLabel(match: LiveMatch): string {
  if (match.forfeit_side) return `Forfait ${match.score_a} – ${match.score_b}`;
  if (match.status === "finished") return `${match.score_a} – ${match.score_b}`;
  return "Score non saisi";
}

function PreviousSeries({ slot, matches }: { slot: SeriesSlot; matches: LiveMatch[] }) {
  return (
    <section className="min-w-0 rounded-2xl border border-line bg-card p-4">
      <h2 className="text-[13px] font-semibold uppercase tracking-wide text-muted">
        {seriesLabel(slot.phase, slot.ordinal)} — terminée
      </h2>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {[...matches]
          .sort((a, b) => (a.court ?? 99) - (b.court ?? 99) || a.seq - b.seq)
          .map((match) => (
            <div key={match.id} className="min-w-0 rounded-xl bg-canvas px-3 py-2">
              <p className="text-[11.5px] font-semibold text-muted">
                {match.court ? `Terrain ${match.court}` : "Terrain —"}
              </p>
              <p className="mt-0.5 text-[13px] font-semibold leading-snug">{match.entry_a_name ?? "—"}</p>
              <p className="text-[13px] font-semibold leading-snug">
                <span className="text-muted">contre</span> {match.entry_b_name ?? "—"}
              </p>
              <p className="mt-0.5 text-[13px] font-semibold tabular-nums">{resultLabel(match)}</p>
            </div>
          ))}
      </div>
    </section>
  );
}

/** Matchs de la série prête : les paires sont connues avant le départ du chrono. */
function PreparedSeries({ slot, matches }: { slot: SeriesSlot; matches: LiveMatch[] }) {
  return (
    <section className="rounded-2xl border-2 border-dashed border-line bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold">{seriesLabel(slot.phase, slot.ordinal)} — prête</h2>
        <p className="text-[13px] font-semibold text-muted">
          {matches.length} match(s) · départ au signal de l&apos;organisation
        </p>
      </div>
      {matches.length === 0 ? (
        <p className="mt-3 text-[14px] text-muted">Aucun match préparé dans cette série.</p>
      ) : (
        <div className="mt-3 grid gap-2 sm:grid-cols-2 2xl:grid-cols-3">
          {[...matches]
            .sort((a, b) => a.seq - b.seq)
            .map((match) => (
              <div key={match.id} className="rounded-xl bg-canvas px-3 py-2.5">
                <p className="text-[11.5px] font-semibold uppercase tracking-wide text-muted">{match.label}</p>
                <p className="mt-0.5 text-[14px] font-semibold leading-snug">
                  {match.entry_a_name ?? "À déterminer"}
                </p>
                <p className="text-[14px] font-semibold leading-snug">
                  <span className="text-muted">contre</span> {match.entry_b_name ?? "À déterminer"}
                </p>
              </div>
            ))}
        </div>
      )}
    </section>
  );
}

export default async function LiveScreenPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ vue?: string }>;
}) {
  const { id } = await params;
  const { vue } = await searchParams;
  const tournament = await getTournament(id);
  if (!tournament) notFound();

  const settings = parseSettings(tournament.settings);
  const [seriesRows, matches, entries, registrations] = await Promise.all([
    listSeries(id),
    listMatches(id),
    listEntries(id),
    listRegistrations(id),
  ]);
  const showRanking = vue === "classement";
  const tournamentFinished = tournament.status === "finished";
  const ranking =
    settings.format === "timed"
      ? individualStandings(
          registrations
            .filter((registration) => registration.status === "confirmed")
            .map((registration) => ({ id: registration.id, name: registration.player_name })),
          entries.map((entry) => ({
            id: entry.id,
            memberIds: (entry.member_ids ?? "").split(",").filter(Boolean),
          })),
          matches
            .filter((match) => match.phase === "timed")
            .map((match) => ({
              entryA: match.entry_a,
              entryB: match.entry_b,
              scoreA: match.score_a,
              scoreB: match.score_b,
              status: match.status,
            })),
          { win: settings.pointsWin, draw: settings.pointsDraw, loss: settings.pointsLoss },
        )
      : [];
  const poolIndexes = [...new Set(entries.map((entry) => entry.pool_index).filter((value): value is number => value !== null))].sort(
    (a, b) => a - b,
  );
  const allSlots = buildSeriesBoard(seriesRows, matches);
  // Tournoi terminé : une série préparée mais jamais lancée ne s'affiche plus.
  const slots = tournamentFinished
    ? allSlots.filter((slot) => slot.started || slot.done || slot.finished > 0 || slot.running > 0)
    : allSlots;
  const board = seriesBoard(slots);
  const current = board.current;
  const started = Boolean(current?.started);
  // Une série se reconnaît par son identifiant : elle peut réunir deux rondes.
  const belongsTo = (match: LiveMatch, slot: SeriesSlot | null) =>
    slot !== null &&
    (slot.id !== null
      ? match.series_id === slot.id
      : match.series_id === null && match.phase === slot.phase && match.round === slot.round);
  const ordinalOf = new Map(seriesRows.map((line) => [line.id, line.ordinal]));
  const seriesOfMatch = (match: LiveMatch) => {
    const ordinal = match.series_id ? ordinalOf.get(match.series_id) : undefined;
    return seriesLabel(seriesPhase(match.phase), ordinal ?? match.round);
  };
  const currentMatches = current
    ? matches
        .filter((match) => belongsTo(match, current))
        .sort((a, b) => a.seq - b.seq)
    : [];
  // Un terrain peut porter un match de la série suivante quand la précédente
  // termine : le plateau montre tous les matchs partis, pas seulement ceux de
  // la série en cours.
  const running = matches.filter((match) => match.status === "running");
  const closedIds = new Set(seriesRows.filter((line) => line.closed_at !== null).map((line) => line.id));
  const onCourt = new Map<number, LiveMatch>();
  for (const match of running) {
    if (typeof match.court === "number" && match.court >= 1) onCourt.set(match.court, match);
  }
  // Le score d'un match terminé reste affiché sur son terrain tant que sa série
  // n'est pas close. Le terrain, lui, est libre pour le match suivant.
  for (const match of matches) {
    if (match.status !== "finished" || typeof match.court !== "number" || match.court < 1) continue;
    if ((match.series_id !== null && closedIds.has(match.series_id)) || onCourt.has(match.court)) continue;
    onCourt.set(match.court, match);
  }
  const courts = Array.from({ length: Math.max(1, settings.courtCount) }, (_, index) => ({
    court: index + 1,
    match: onCourt.get(index + 1) ?? null,
  }));
  // Un terrain porte un match : les matchs qui restent attendent un terrain
  // libre, ils ne doivent pas disparaître de l'écran pendant la série.
  const waiting = currentMatches.filter((match) => match.status === "scheduled");
  const showCourts = started || running.length > 0;
  const nextMatches = board.next
    ? matches.filter((match) => belongsTo(match, board.next)).sort((a, b) => a.seq - b.seq)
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
                ? started
                  ? `${seriesLabel(current.phase, current.ordinal)} · ${settings.matchDurationMinutes} min par match, compté depuis son départ`
                  : `${seriesLabel(current.phase, current.ordinal)} · ${currentMatches.length} match(s) préparé(s) · départ au signal de l'organisation`
                : "En attente de la prochaine série"}
            </p>
            <nav className="mt-2.5 inline-flex items-center gap-1 rounded-xl border border-line bg-card p-1">
              <Link
                href={`/ecran/${id}`}
                className={`rounded-lg px-3 py-1.5 text-[13px] font-semibold ${
                  showRanking ? "text-muted hover:text-accent-dark" : "bg-accent-soft text-accent-dark"
                }`}
              >
                Terrains
              </Link>
              <Link
                href={`/ecran/${id}?vue=classement`}
                className={`rounded-lg px-3 py-1.5 text-[13px] font-semibold ${
                  showRanking ? "bg-accent-soft text-accent-dark" : "text-muted hover:text-accent-dark"
                }`}
              >
                Classement
              </Link>
            </nav>
          </div>
          <div className="flex items-end gap-4">
            <div className="text-right">
              <p className="text-[11.5px] font-semibold uppercase tracking-wide text-muted">Chrono</p>
              {started ? (
                <LiveClock
                  endsAt={current?.ends_at ?? null}
                  className="block text-[56px] font-semibold leading-none tracking-[-0.03em] sm:text-[72px]"
                />
              ) : (
                <span className="block text-[40px] font-semibold leading-none tracking-[-0.03em] text-muted sm:text-[52px]">
                  —:—
                </span>
              )}
            </div>
            <FullScreenButton />
          </div>
        </header>

        {showRanking ? (
          <div className="mt-5">
            {settings.format === "timed" ? (
              <>
                <h2 className="text-[13px] font-semibold uppercase tracking-wide text-muted">
                  Classement individuel
                </h2>
                <div className="mt-2">
                  <IndividualRanking rows={ranking} large />
                </div>
              </>
            ) : settings.format === "classic" && poolIndexes.length > 0 ? (
              <div className="grid gap-4 md:grid-cols-2">
                {poolIndexes.map((poolIndex) => {
                  const poolEntries = entries.filter((entry) => entry.pool_index === poolIndex);
                  const poolMatches = matches.filter(
                    (match) => match.pool_index === poolIndex && match.phase === "pool",
                  );
                  const standings = computeStandings(
                    poolEntries,
                    poolMatches.map((match) => ({
                      entryA: match.entry_a,
                      entryB: match.entry_b,
                      scoreA: match.score_a,
                      scoreB: match.score_b,
                      status: match.status,
                    })),
                    { win: settings.pointsWin, draw: settings.pointsDraw, loss: settings.pointsLoss },
                  );
                  return (
                    <section key={poolIndex} className="rounded-2xl border border-line bg-card p-4">
                      <h2 className="text-[13px] font-semibold uppercase tracking-wide text-muted">
                        {poolLabel(poolIndex)}
                      </h2>
                      <ul className="mt-2 divide-y divide-line-soft">
                        {standings.map((line) => (
                          <li key={line.entryId} className="flex items-center gap-3 py-2 text-[17px]">
                            <span className="w-6 text-right tabular-nums text-muted">{line.rank}</span>
                            <span className="min-w-0 flex-1 truncate font-semibold">{line.name}</span>
                            <span className="tabular-nums">{line.won} V</span>
                            <span className="tabular-nums text-muted">{line.lost} D</span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  );
                })}
              </div>
            ) : (
              <p className="rounded-2xl border border-dashed border-line bg-card p-6 text-[15px] text-muted">
                Le classement n&apos;est pas disponible pour ce format.
              </p>
            )}
          </div>
        ) : (
        <div className="mt-5 grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0 space-y-4">
            {current && !showCourts ? (
              <PreparedSeries slot={current} matches={currentMatches} />
            ) : (
              <section>
                <h2 className="text-[13px] font-semibold uppercase tracking-wide text-muted">Série en cours</h2>
                {current && currentMatches.length > 0 ? (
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
                            <p className="mt-1 flex items-baseline justify-between gap-2 text-[11.5px] text-muted">
                              <span>{seriesOfMatch(match)}</span>
                              {match.status === "running" ? (
                                <LiveClock
                                  endsAt={matchEndsAt(match.started_at, settings.matchDurationMinutes)}
                                  className="text-[15px] font-semibold text-accent-dark"
                                />
                              ) : (
                                <span className="font-semibold">Terminé</span>
                              )}
                            </p>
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

                {started && waiting.length > 0 ? (
                  <div className="mt-3 rounded-2xl border border-line bg-card p-4">
                    <p className="text-[12px] font-semibold uppercase tracking-wide text-muted">
                      En attente d&apos;un terrain libre
                    </p>
                    <ul className="mt-2 grid gap-2 sm:grid-cols-2 2xl:grid-cols-3">
                      {waiting.map((match) => (
                        <li key={match.id} className="rounded-xl bg-canvas px-3 py-2 text-[13px]">
                          <p className="font-semibold">{match.entry_a_name ?? "À déterminer"}</p>
                          <p className="font-semibold">
                            <span className="text-muted">contre</span> {match.entry_b_name ?? "À déterminer"}
                          </p>
                          <p className="mt-0.5 text-[12px] font-medium text-muted">
                            {match.court ? `Terrain ${match.court}` : "Dès qu'un terrain se libère"}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </section>
            )}

            {board.previous ? (
              <PreviousSeries
                slot={board.previous}
                matches={matches.filter((match) => belongsTo(match, board.previous))}
              />
            ) : null}
          </div>

          <aside className="min-w-0 space-y-4">
            <section className="rounded-2xl border border-line bg-card p-4">
              <h2 className="text-[13px] font-semibold uppercase tracking-wide text-muted">
                {board.next ? `${seriesLabel(board.next.phase, board.next.ordinal)} — à venir` : "Série suivante"}
              </h2>
              {board.next && nextMatches.length > 0 ? (
                <ul className="mt-2 space-y-2">
                  {nextMatches.map((match) => (
                    <li key={match.id} className="rounded-xl bg-canvas px-3 py-2 text-[13px]">
                      <p className="font-semibold">{match.entry_a_name ?? "À déterminer"}</p>
                      <p className="font-semibold">
                        <span className="text-muted">contre</span> {match.entry_b_name ?? "À déterminer"}
                      </p>
                      <p className="mt-0.5 text-[12px] font-medium text-muted">
                        {match.status === "running"
                          ? `En cours · terrain ${match.court ?? "—"}`
                          : match.status === "finished"
                            ? "Terminé"
                            : "Prêt"}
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
                <li>Chaque match a son temps de jeu, compté depuis son départ.</li>
                <li>Un terrain porte un match : les autres attendent un terrain libre.</li>
                <li>La série suivante prend les terrains libres pendant que la précédente termine.</li>
                <li>Le score se saisit à la fin du temps de jeu.</li>
                <li>Une équipe absente est déclarée forfait.</li>
              </ul>
            </section>
          </aside>
        </div>
        )}
      </div>
    </main>
  );
}
