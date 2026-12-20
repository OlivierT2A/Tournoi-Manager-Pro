import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, Card, CardBody, EmptyState, Notice, PageHeader, SectionTitle } from "@/components/ui";
import { requireViewer } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { DISCIPLINE_LABELS, FORMAT_LABELS, STATUS_LABELS, parseSettings } from "@/domain/types";
import { computeStandings, poolLabel } from "@/domain/draw";
import { individualStandings } from "@/domain/standings";
import { IndividualRanking } from "@/components/ranking";
import { PlayerMatchList } from "@/components/player-matches";
import { tournamentOverview } from "@/lib/queries";
import { cancelRegistration, registerToTournament } from "@/app/actions/player";
import { selfCheckIn } from "@/app/actions/series";
import { DefiPanel } from "@/components/defi-panel";
import { BracketView } from "@/components/bracket-view";

const MESSAGES: Record<string, string> = {
  ok: "Votre inscription est enregistrée.",
  annulee: "Votre inscription est annulée.",
  propose: "Score proposé : l'équipe adverse doit le confirmer pour qu'il compte.",
  confirme: "Score confirmé : le match est terminé et le classement est à jour.",
  refus: "Score refusé : la proposition est annulée, vous pouvez en saisir une autre.",
  ferme: "Pour ce tournoi, seuls les arbitres et les organisateurs saisissent les scores.",
  attente: "Un score est déjà en attente de confirmation.",
  droits: "Seules les équipes de ce match peuvent saisir ou confirmer le score.",
  fini: "Ce match est déjà terminé.",
  introuvable: "Match introuvable.",
  format: "Ce match ne se saisit pas depuis cette page.",
  invalide: "Scores invalides.",
  forfait: "Ce match est un forfait : le score ne se saisit plus.",
};

export default async function TournamentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ inscription?: string; defi?: string; score?: string; presence?: string }>;
}) {
  const viewer = await requireViewer();
  const { id } = await params;
  const query = await searchParams;
  // Tournoi, inscrits, équipes, matchs et ma place : une seule série de requêtes.
  const { tournament, registrations, entries, matches, registration, myEntries } = await tournamentOverview(
    id,
    viewer.id,
  );
  if (!tournament) notFound();

  const settings = parseSettings(tournament.settings);
  const scoreMessage = query.score ? MESSAGES[query.score] : undefined;
  const scoreFailing =
    query.score === "ferme" || query.score === "droits" || query.score === "invalide" || query.score === "forfait";

  const poolIndexes = [...new Set(entries.map((entry) => entry.pool_index).filter((value): value is number => value !== null))].sort(
    (a, b) => a - b,
  );
  const bracketMatches = matches.filter((match) => match.phase === "bracket");
  const timedRanking =
    settings.format === "timed"
      ? individualStandings(
          registrations
            .filter((entry) => entry.status === "confirmed")
            .map((entry) => ({ id: entry.id, name: entry.player_name })),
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

  return (
    <div>
      <PageHeader
        title={tournament.name}
        subtitle={`${formatDate(tournament.start_date)}${tournament.venue_name ? ` · ${tournament.venue_name}` : ""}`}
        action={<Badge>{STATUS_LABELS[tournament.status]}</Badge>}
      />

      {query.inscription && MESSAGES[query.inscription] ? (
        <div className="mt-4">
          <Notice tone="info">{MESSAGES[query.inscription]}</Notice>
        </div>
      ) : null}

      {query.presence === "ok" ? (
        <div className="mt-4">
          <Notice tone="info">Présence confirmée : l&apos;organisation voit que vous êtes là.</Notice>
        </div>
      ) : null}
      {query.presence === "inscrit" ? (
        <div className="mt-4">
          <Notice tone="warn">Seuls les joueurs inscrits et confirmés peuvent confirmer leur présence.</Notice>
        </div>
      ) : null}

      {scoreMessage ? (
        <div className="mt-4">
          <Notice tone={scoreFailing ? "warn" : "info"}>{scoreMessage}</Notice>
        </div>
      ) : null}

      {tournament.format === "championship" ? (
        <div className="mt-4">
          <Notice tone="info">
            L&apos;inscription au tournoi valide votre présence. Ensuite, chaque tableau s&apos;inscrit séparément,
            plus bas : choisissez-en un ou plusieurs, vous n&apos;êtes pas obligé de les jouer tous.
          </Notice>
        </div>
      ) : null}

      <div className="mt-5 grid gap-3.5 md:grid-cols-[1.4fr_1fr]">
        <CardBody>
          <div className="text-[13px] text-muted">Votre inscription</div>
          {registration ? (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[15px] font-semibold">
                  {registration.status === "confirmed"
                    ? "Inscrit et confirmé"
                    : registration.status === "pending"
                      ? "En attente de validation"
                      : "En liste d'attente"}
                </div>
                <div className="mt-1 text-[13px] text-muted">Engagé sous le nom de {registration.player_name}.</div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {tournament.status === "running" && registration.status === "confirmed" ? (
                  <form action={selfCheckIn}>
                    <input type="hidden" name="tournamentId" value={tournament.id} />
                    <button type="submit" className="btn-ghost">
                      Je suis présent
                    </button>
                  </form>
                ) : null}
                {tournament.status !== "finished" ? (
                  <form action={cancelRegistration}>
                    <input type="hidden" name="tournamentId" value={tournament.id} />
                    <button type="submit" className="btn-danger">
                      Annuler mon inscription
                    </button>
                  </form>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
              <div className="text-[13px] text-muted">
                {tournament.status === "open" || tournament.status === "running"
                  ? "Les inscriptions sont ouvertes."
                  : "Les inscriptions ne sont pas ouvertes pour ce tournoi."}
              </div>
              {tournament.status === "open" || tournament.status === "running" ? (
                <form action={registerToTournament}>
                  <input type="hidden" name="tournamentId" value={tournament.id} />
                  <button type="submit" className="btn-primary">
                    M'inscrire
                  </button>
                </form>
              ) : null}
            </div>
          )}
        </CardBody>

        <CardBody>
          <div className="text-[13px] text-muted">Format</div>
          <div className="mt-2 text-[15px] font-semibold">
            {tournament.format === "championship" ? FORMAT_LABELS.championship : DISCIPLINE_LABELS[settings.discipline]}
          </div>
          <div className="mt-1 text-[13px] text-muted">
            {settings.hasPools && tournament.format === "classic"
              ? `${settings.poolCount} poules · ${settings.qualifiersPerPool} qualifiés par poule`
              : tournament.format === "timed"
                ? `${settings.roundCount} rondes · paires ${settings.pairsRotation === "rotating" ? "reformées" : "fixes"}`
                : tournament.format === "championship"
                  ? `${settings.defiLadders.length} tableau${settings.defiLadders.length > 1 ? "x" : ""} de défi · équipes éphémères`
                  : "Format sans poules"}
          </div>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <Badge>{registrations.filter((entry) => entry.status === "confirmed").length} inscrits</Badge>
            <Badge>{settings.courtCount} terrains</Badge>
            <Badge>{settings.pointsPerSet} points</Badge>
          </div>
        </CardBody>
      </div>

      {tournament.description ? (
        <div className="mt-4">
          <CardBody>{tournament.description}</CardBody>
        </div>
      ) : null}

      {tournament.format === "championship" ? (
        <div className="mt-6">
          <DefiPanel
            tournamentId={tournament.id}
            tournamentName={tournament.name}
            settings={settings}
            viewer={viewer}
            staff={false}
            returnTo={`/tournois/${tournament.id}`}
            feedback={query.defi}
          />
        </div>
      ) : entries.length === 0 ? (
        <div className="mt-6">
          <Card>
            <EmptyState
              title="Les tableaux ne sont pas encore publiés"
              hint="L'organisateur les génère après la clôture des inscriptions."
              action={
                <Link href="/tournois" className="btn-ghost">
                  Retour aux tournois
                </Link>
              }
            />
          </Card>
        </div>
      ) : (
        <>
          {settings.format === "timed" ? (
            <>
              <SectionTitle>Classement</SectionTitle>
              <IndividualRanking
                rows={timedRanking}
                highlight={registration ? [registration.id] : []}
              />
            </>
          ) : null}

          {poolIndexes.length > 0 ? (
            <>
              <SectionTitle>Poules et classements</SectionTitle>
              <div className="grid gap-3.5 md:grid-cols-2">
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
                <Card key={poolIndex}>
                  <div className="border-b border-line-soft px-5 py-3.5 text-[13.5px] font-semibold">
                    {poolLabel(poolIndex)}
                  </div>
                  <div className="divide-y divide-line-soft">
                    {standings.map((line) => (
                      <div key={line.entryId} className="flex items-center gap-3 px-5 py-2.5 text-[13.5px]">
                        <span className="w-4 text-muted">{line.rank}</span>
                        <span className="min-w-0 flex-1 truncate font-medium">{line.name}</span>
                        <span className="w-7 text-right tabular-nums">{line.won}</span>
                        <span className="w-7 text-right tabular-nums text-muted">{line.lost}</span>
                        <span className="w-9 text-right tabular-nums text-muted">{line.diff > 0 ? `+${line.diff}` : line.diff}</span>
                      </div>
                    ))}
                  </div>
                </Card>
              );
            })}
              </div>
            </>
          ) : null}

          {bracketMatches.length > 0 ? (
            <>
              <SectionTitle>Tableau final</SectionTitle>
              <BracketView matches={matches} />
            </>
          ) : null}

          <SectionTitle>Matchs</SectionTitle>
          <Card>
            <PlayerMatchList
              tournamentId={tournament.id}
              viewerId={viewer.id}
              myEntryIds={myEntries}
              playersCanScore={settings.scoreEntry === "players"}
              playerNames={registrations
                .filter((entry) => entry.status === "confirmed")
                .map((entry) => entry.player_name)
                .sort((a, b) => a.localeCompare(b, "fr"))}
              matches={matches.map((match) => ({
                id: match.id,
                label: match.label,
                entry_a: match.entry_a,
                entry_b: match.entry_b,
                entry_a_name: match.entry_a_name,
                entry_b_name: match.entry_b_name,
                status: match.status,
                court: match.court,
                scheduled_at: match.scheduled_at,
                score_a: match.score_a,
                score_b: match.score_b,
                pending_side: match.pending_side,
                pending_score_a: match.pending_score_a,
                pending_score_b: match.pending_score_b,
                pending_by: match.pending_by,
              }))}
            />
          </Card>
        </>
      )}
    </div>
  );
}
