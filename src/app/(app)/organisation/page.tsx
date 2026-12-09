import Link from "next/link";
import { Badge, Card, EmptyState, Notice, PageHeader, SectionTitle, Stat } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { formatTime } from "@/lib/format";
import { parseSettings } from "@/domain/types";
import { listMatches, listTournaments } from "@/lib/queries";
import { enterScore, startMatch } from "@/app/actions/organisation";

export default async function AujourdhuiPage({
  searchParams,
}: {
  searchParams: Promise<{ erreur?: string }>;
}) {
  await requireStaff();
  const query = await searchParams;
  const tournaments = await listTournaments({ status: ["running", "open"] });
  const withMatches = await Promise.all(
    tournaments.map(async (tournament) => ({ tournament, matches: await listMatches(tournament.id) })),
  );

  const rows = withMatches.flatMap(({ tournament, matches }) =>
    matches.map((match) => ({ match, tournament })),
  );
  const running = rows.filter((entry) => entry.match.status === "running");
  const scheduled = rows.filter((entry) => entry.match.status === "scheduled");
  const pending = rows.filter(
    (entry) => entry.match.pending_score_a !== null && entry.match.pending_score_b !== null,
  );
  const active = tournaments.find((tournament) => tournament.status === "running") ?? tournaments[0];
  const courtCount = active ? parseSettings(active.settings).courtCount : 0;
  const courts = Array.from({ length: courtCount }, (_, index) => index + 1);

  return (
    <div>
      {query.erreur ? (
        <div className="mb-4">
          <Notice>Vous ne pouvez pas gérer ce tournoi.</Notice>
        </div>
      ) : null}

      <PageHeader
        title="Aujourd'hui"
        subtitle={
          active
            ? `${active.name}${active.venue_name ? ` · ${active.venue_name}` : ""}`
            : "Aucun tournoi en cours"
        }
        action={
          active ? (
            <Link href={`/organisation/tournois/${active.id}`} className="btn-ghost">
              Gérer le tournoi
            </Link>
          ) : undefined
        }
      />

      {tournaments.length === 0 ? (
        <div className="mt-6">
          <Card>
            <EmptyState
              title="Rien à organiser aujourd'hui"
              hint="Créez un tournoi pour voir apparaître les terrains et la file d'attente."
              action={
                <Link href="/organisation/tournois/nouveau" className="btn-primary">
                  Nouveau tournoi
                </Link>
              }
            />
          </Card>
        </div>
      ) : (
        <>
          <div className="mt-5 grid gap-3.5 md:grid-cols-3">
            <Stat label="Terrains occupés" value={`${running.length} / ${Math.max(courtCount, running.length)}`} note={`${Math.max(0, courtCount - running.length)} libre(s)`} />
            <Stat label="Matchs en attente" value={scheduled.length} note="File d'attente" />
            <Stat label="Scores à valider" value={pending.length} note="Proposés par les joueurs" />
          </div>

          {courtCount > 0 ? (
            <>
              <SectionTitle>Terrains</SectionTitle>
              <div className="grid gap-3.5 md:grid-cols-2">
                {courts.map((court) => {
                  const current = running.find((entry) => entry.match.court === court);
                  return (
                    <Card key={court} className="p-4">
                      <div className="mb-3 flex items-center justify-between">
                        <span className="text-xs uppercase tracking-[0.04em] text-muted">Terrain {court}</span>
                        {current ? <Badge tone="warn">En cours</Badge> : <Badge>Libre</Badge>}
                      </div>
                      {current ? (
                        <>
                          <div className="text-[14.5px] font-semibold leading-snug">
                            {current.match.entry_a_name ?? "—"} <span className="font-normal text-muted">contre</span>{" "}
                            {current.match.entry_b_name ?? "—"}
                          </div>
                          <div className="mt-1 text-[13px] text-muted">
                            {current.match.label}
                            {current.match.score_a !== null ? ` · ${current.match.score_a} – ${current.match.score_b}` : ""}
                          </div>
                          <form action={enterScore} className="mt-3 flex flex-wrap items-end gap-2">
                            <input type="hidden" name="matchId" value={current.match.id} />
                            <input type="hidden" name="tournamentId" value={current.match.tournament_id} />
                            <input className="input w-16 text-center" name="scoreA" type="number" min={0} max={99} defaultValue={current.match.score_a ?? ""} aria-label="Score A" />
                            <span className="text-sm text-muted">–</span>
                            <input className="input w-16 text-center" name="scoreB" type="number" min={0} max={99} defaultValue={current.match.score_b ?? ""} aria-label="Score B" />
                            <button type="submit" className="btn-primary ml-auto">
                              Valider
                            </button>
                          </form>
                        </>
                      ) : (
                        <div className="grid min-h-[92px] place-items-center rounded-xl border border-dashed border-line bg-canvas text-[13.5px] text-muted">
                          Terrain libre
                        </div>
                      )}
                    </Card>
                  );
                })}
              </div>
            </>
          ) : null}

          <SectionTitle>File d'attente</SectionTitle>
          <Card>
            {scheduled.length === 0 ? (
              <EmptyState title="Aucun match en attente" hint="Les matchs programmés apparaîtront ici." />
            ) : (
              <div>
                {scheduled.slice(0, 12).map(({ match, tournament }) => (
                  <div key={match.id} className="list-row">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14.5px] font-semibold">
                        {match.entry_a_name ?? "À déterminer"} — {match.entry_b_name ?? "À déterminer"}
                      </div>
                      <div className="mt-0.5 text-[13px] text-muted">
                        {match.label}
                        {match.scheduled_at ? ` · ${formatTime(match.scheduled_at)}` : ""} · {tournament.name}
                      </div>
                    </div>
                    <form action={startMatch} className="flex items-center gap-2">
                      <input type="hidden" name="matchId" value={match.id} />
                      <input type="hidden" name="tournamentId" value={match.tournament_id} />
                      <input
                        className="input w-16 text-center"
                        name="court"
                        type="number"
                        min={1}
                        max={Math.max(courtCount, 1)}
                        placeholder="Terrain"
                        aria-label="Terrain"
                      />
                      <button type="submit" className="btn-quiet">
                        Lancer
                      </button>
                    </form>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
