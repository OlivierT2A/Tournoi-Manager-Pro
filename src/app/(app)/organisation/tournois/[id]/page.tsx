import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, Card, CardBody, EmptyState, Field, Notice, PageHeader, SectionTitle } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { formatDate, formatTime } from "@/lib/format";
import { DISCIPLINE_LABELS, FORMAT_LABELS, STATUS_LABELS, parseSettings } from "@/domain/types";
import { computeStandings, poolLabel } from "@/domain/draw";
import { individualStandings } from "@/domain/standings";
import { manageTournamentData } from "@/lib/queries";
import { buildSeriesBoard, seriesBoard } from "@/domain/series";
import { SeriesPanel } from "@/components/series-panel";
import { IndividualRanking } from "@/components/ranking";
import {
  addRegistrationByAdmin,
  addTimedRound,
  createAnnouncement,
  decideRegistration,
  deleteTournament,
  enterScore,
  generateStructure,
  setTournamentStatus,
  startBracket,
  startMatch,
} from "@/app/actions/organisation";
import { DefiPanel } from "@/components/defi-panel";
import { BracketView } from "@/components/bracket-view";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { canManageTournament, isManager } from "@/domain/permissions";

const SERIES_MESSAGES: Record<string, string> = {
  ouverte: "Série démarrée : le chrono tourne pour tous les terrains.",
  close: "Série close : les scores sont figés, la suivante peut démarrer à la fin du chrono.",
  regeneree: "Série régénérée : les paires et les matchs sont refaits.",
  lance: "Match lancé sur son terrain.",
  arretee:
    "Série arrêtée avant son terme : le chrono est coupé, les terrains sont libres et la série suivante peut démarrer. Les scores déjà saisis sont gardés.",
};

const MESSAGES: Record<string, string> = {
  ok: "Structure générée : les matchs sont prêts.",
  score: "Score enregistré.",
  inscription: "Inscription mise à jour.",
  annonce: "Annonce publiée et mise en file d'envoi.",
  tableau: "Les qualifiés des poules sont placés dans le tableau final.",
};

const ERRORS: Record<string, string> = {
  deja: "La structure de ce tournoi est déjà générée.",
  inscriptions: "Il faut au moins deux joueurs confirmés pour générer la structure.",
  score: "Score invalide.",
  annonce: "Le titre et le message sont obligatoires.",
  introuvable: "Élément introuvable.",
  joueur: "Joueur introuvable.",
  complet: "Le tournoi est complet : augmentez le plafond de joueurs pour inscrire quelqu'un de plus.",
  verrouille: "Des matchs ont déjà été lancés ou joués : les réglages du tournoi ne sont plus modifiables.",
  poules: "Terminez tous les matchs de poule avant de lancer le tableau final.",
  qualifies: "Il faut au moins deux qualifiés pour former un tableau final.",
  tableau: "Le tableau final de ce tournoi est déjà créé.",
  format: "Ce format n'a pas encore de génération automatique de matchs.",
  rondes: "Terminez les matchs de la ronde en cours avant de lancer la suivante.",
  aval: "Correction refusée : le tour suivant est déjà joué. Ce score ne peut plus changer le vainqueur.",
  serie: "Aucune série à traiter pour le moment.",
  demarre: "Le chrono de cette série est parti : elle ne peut plus être régénérée.",
  attente: "La série précédente doit être close avant de démarrer celle-ci.",
  scores: "Clôture refusée : il manque au moins un score dans cette série.",
  chrono: "Démarrez d'abord la série : le chrono lance le temps de jeu commun.",
  mixte: "Série mixte : des joueurs n'ont pas joué le même nombre de séries. Validez pour composer.",
  forfait: "Ce match est déjà un forfait : son score ne se modifie plus.",
  fini: "Ce match est déjà terminé.",
  joueurs: "Un joueur de ce match est encore sur un terrain. Attendez la fin de son match.",
  termine: "Ce tournoi est terminé : aucune série ne peut être préparée ni lancée. Repassez-le en « En cours » pour continuer.",
};

type PageMatch = Awaited<ReturnType<typeof manageTournamentData>>["matches"][number];

/** Une ligne de match : équipes, état, score à saisir et actions. */
function MatchRow({
  match,
  courtCount,
  stopped,
}: {
  match: PageMatch;
  courtCount: number;
  stopped: boolean;
}) {
  return (
    <div className="list-row flex-wrap">
      <div className="w-20 shrink-0 text-xs text-muted">{match.label}</div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[14px] font-medium">
          {match.entry_a_name ?? "À déterminer"} — {match.entry_b_name ?? "À déterminer"}
        </div>
        <div className="mt-0.5 text-xs text-muted">
          {match.status === "finished"
            ? "Terminé"
            : match.pending_score_a !== null && match.pending_score_b !== null
              ? "Score en attente de confirmation"
              : match.status === "running"
                ? "En cours"
                : stopped
                  ? "Série arrêtée · score à saisir"
                  : "À jouer"}
          {match.court ? ` · terrain ${match.court}` : ""}
          {match.scheduled_at ? ` · ${formatTime(match.scheduled_at)}` : ""}
        </div>
        {match.pending_score_a !== null && match.pending_score_b !== null ? (
          <div className="mt-0.5 text-xs text-[#7a4409]">
            Proposition des joueurs : {match.pending_score_a} – {match.pending_score_b} · en attente de
            l&apos;adversaire, ou saisie arbitre pour trancher.
          </div>
        ) : null}
      </div>
      {match.status === "finished" ? (
        <div className="flex items-center gap-2">
          <div className="text-[15px] font-semibold tabular-nums">
            {match.score_a} – {match.score_b}
          </div>
          <details className="relative">
            <summary className="btn-quiet cursor-pointer">Corriger</summary>
            <form action={enterScore} className="mt-2 flex items-center gap-1.5">
              <input type="hidden" name="matchId" value={match.id} />
              <input type="hidden" name="tournamentId" value={match.tournament_id} />
              <input
                className="input w-14 text-center"
                name="scoreA"
                type="number"
                min={0}
                max={99}
                defaultValue={match.score_a ?? 0}
                aria-label="Nouveau score A"
              />
              <span className="text-xs text-muted">–</span>
              <input
                className="input w-14 text-center"
                name="scoreB"
                type="number"
                min={0}
                max={99}
                defaultValue={match.score_b ?? 0}
                aria-label="Nouveau score B"
              />
              <button type="submit" className="btn-quiet">
                Enregistrer
              </button>
            </form>
          </details>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {stopped ? null : (
            <form action={startMatch} className="flex items-center gap-1.5">
              <input type="hidden" name="matchId" value={match.id} />
              <input type="hidden" name="tournamentId" value={match.tournament_id} />
              <input
                className="input w-14 text-center"
                name="court"
                type="number"
                min={1}
                max={courtCount}
                placeholder="auto"
                aria-label="Terrain"
              />
              <button type="submit" className="btn-quiet">
                Lancer
              </button>
            </form>
          )}
          <form action={enterScore} className="flex items-center gap-1.5">
            <input type="hidden" name="matchId" value={match.id} />
            <input type="hidden" name="tournamentId" value={match.tournament_id} />
            <input className="input w-14 text-center" name="scoreA" type="number" min={0} max={99} aria-label="Score A" />
            <span className="text-xs text-muted">–</span>
            <input className="input w-14 text-center" name="scoreB" type="number" min={0} max={99} aria-label="Score B" />
            <button type="submit" className="btn-quiet">
              OK
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

/** Titre de groupe dans la liste des matchs. */
function GroupHeader({ children }: { children: string }) {
  return (
    <div className="border-b border-line-soft bg-canvas/70 px-5 py-2 text-[12px] font-semibold uppercase tracking-wide text-muted">
      {children}
    </div>
  );
}

export default async function ManageTournamentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const viewer = await requireStaff();
  const { id } = await params;
  const query = await searchParams;
  // Tournoi, inscrits, équipes, matchs, joueurs, séries et pointages : une seule
  // série de requêtes au lieu de sept.
  const {
    tournament,
    registrations,
    entries,
    matches,
    players,
    series: seriesRows,
    attendance,
  } = await manageTournamentData(id);
  if (!tournament) notFound();

  const settings = parseSettings(tournament.settings);
  const finishedTournament = tournament.status === "finished";
  const timedRanking =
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

  const registeredUserIds = new Set(registrations.map((registration) => registration.user_id));
  const available = players.filter((player) => !registeredUserIds.has(player.id));
  const confirmed = registrations.filter((registration) => registration.status === "confirmed");
  const pendingRegistrations = registrations.filter((registration) => registration.status === "pending");
  const finished = matches.filter((match) => match.status === "finished");
  const poolIndexes = [...new Set(entries.map((entry) => entry.pool_index).filter((value): value is number => value !== null))].sort(
    (a, b) => a - b,
  );
  const timedRounds = [...new Set(matches.filter((match) => match.phase === "timed").map((match) => match.round))].sort(
    (a, b) => a - b,
  );
  const bracketMatches = matches.filter((match) => match.phase === "bracket");
  const poolPhaseMatches = matches.filter((match) => match.phase === "pool");
  const poolsDone = poolPhaseMatches.length > 0 && poolPhaseMatches.every((match) => match.status === "finished");
  const jokerEntries = entries.filter((entry) => entry.is_joker === 1);
  const matchesStarted = matches.some((match) => match.status !== "scheduled");
  // Série arrêtée avant son terme : ses matchs non joués ne se lancent plus,
  // leurs scores restent à saisir depuis la liste des matchs.
  const stoppedSeries = new Set(seriesRows.filter((line) => line.closed_at !== null).map((line) => line.id));
  const canManage =
    isManager(viewer.role) &&
    canManageTournament({ role: viewer.role, clubId: viewer.clubId }, tournament.club_id);

  // Série en cours : ses matchs d'abord, puis les matchs à venir, puis les
  // matchs terminés. L'organisation travaille sur mobile : rien ne doit la
  // forcer à traverser les inscriptions pour saisir un score.
  const allSlots = buildSeriesBoard(seriesRows, matches);
  // Tournoi déjà terminé avant ce correctif : une série restée « prête » (jamais
  // lancée, aucun match joué) ne doit plus s'afficher comme série en cours.
  const slots = finishedTournament
    ? allSlots.filter((slot) => slot.started || slot.done || slot.finished > 0 || slot.running > 0)
    : allSlots;
  const board = seriesBoard(slots);
  const currentSeries = board.current;
  const currentIds = new Set(currentSeries ? currentSeries.matches.map((match) => match.id) : []);
  const byOrder = (a: PageMatch, b: PageMatch) => a.round - b.round || a.seq - b.seq;
  const currentMatches = matches.filter((match) => currentIds.has(match.id) && match.status !== "finished").sort(byOrder);
  // Matchs d'une série arrêtée avant la fin : ils ne se joueront plus, seuls
  // leurs scores manquent. Ils sortent de « Matchs à venir », sinon une ronde
  // ancienne s'y affiche au milieu de la ronde en cours.
  const isStoppedMatch = (match: PageMatch) =>
    !currentIds.has(match.id) && match.series_id !== null && stoppedSeries.has(match.series_id);
  const stoppedMatches = matches
    .filter((match) => match.status !== "finished" && isStoppedMatch(match))
    .sort(byOrder);
  const upcomingMatches = matches
    .filter((match) => match.status !== "finished" && !currentIds.has(match.id) && !isStoppedMatch(match))
    .sort(byOrder);
  const finishedMatches = [...finished].sort(byOrder);
  const showCurrentList = currentMatches.length > 0;
  const emptyMatches = matches.length === 0;

  // Les succès arrivent en `?structure=ok`, les refus en `?erreur=code`.
  const message = query.erreur
    ? undefined
    : (query.serie ? SERIES_MESSAGES[query.serie] : undefined) ??
      Object.entries(MESSAGES).find(([key]) => query[key])?.[1];
  const error = query.erreur
    ? query.erreur === "terrains"
      ? `Pas assez de terrains : ${query.matchs ?? "?"} match(s) pour ${query.terrains ?? "?"} terrain(s). Ajoutez des terrains ou démarrez les matchs un par un.`
      : query.erreur === "absent"
        ? `Équipe non pointée : ${query.equipe ?? "une équipe"}. Pointez-la ou déclarez le forfait.`
        : ERRORS[query.erreur] ?? "L'action a été refusée."
    : undefined;

  const registrationsCard = (
    <Card>
      <div className="border-b border-line-soft px-5 py-3.5">
        <form action={addRegistrationByAdmin} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="tournamentId" value={tournament.id} />
          <select className="select max-w-[280px]" name="userId" defaultValue="" required>
            <option value="">Inscrire un joueur…</option>
            {available.map((player) => (
              <option key={player.id} value={player.id}>
                {player.name}
              </option>
            ))}
          </select>
          <button type="submit" className="btn-ghost">
            Inscrire
          </button>
        </form>
      </div>
      {registrations.length === 0 ? (
        <EmptyState title="Aucune inscription" hint="Les joueurs peuvent s'inscrire depuis leur espace." />
      ) : (
        <div>
          {registrations.map((registration) => (
            <div key={registration.id} className="list-row">
              <div className="min-w-0 flex-1">
                <div className="truncate text-[14.5px] font-semibold">{registration.player_name}</div>
                <div className="mt-0.5 text-[13px] text-muted">
                  {registration.club_name ?? "Sans club"}
                  {registration.level ? ` · ${registration.level}` : ""}
                  {registration.seed_rank ? ` · tête de série ${registration.seed_rank}` : ""}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge
                  tone={
                    registration.status === "confirmed"
                      ? "ok"
                      : registration.status === "pending"
                        ? "accent"
                        : "warn"
                  }
                >
                  {registration.status === "confirmed"
                    ? "Confirmé"
                    : registration.status === "pending"
                      ? "En attente"
                      : "Liste d'attente"}
                </Badge>
                {registration.status !== "confirmed" ? (
                  <form action={decideRegistration}>
                    <input type="hidden" name="tournamentId" value={tournament.id} />
                    <input type="hidden" name="registrationId" value={registration.id} />
                    <input type="hidden" name="decision" value="confirmed" />
                    <button type="submit" className="btn-quiet">
                      Confirmer
                    </button>
                  </form>
                ) : null}
                <form action={decideRegistration}>
                  <input type="hidden" name="tournamentId" value={tournament.id} />
                  <input type="hidden" name="registrationId" value={registration.id} />
                  <input type="hidden" name="decision" value="cancelled" />
                  <button type="submit" className="btn-quiet text-danger">
                    Retirer
                  </button>
                </form>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );

  return (
    <div>
      <PageHeader
        title={tournament.name}
        subtitle={`${formatDate(tournament.start_date)}${tournament.venue_name ? ` · ${tournament.venue_name}` : ""} · ${settings.format === "championship" ? FORMAT_LABELS.championship : DISCIPLINE_LABELS[settings.discipline]}`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={tournament.status === "running" ? "ok" : "accent"}>{STATUS_LABELS[tournament.status]}</Badge>
            {canManage ? (
              <Link href={`/organisation/tournois/${tournament.id}/modifier`} className="btn-ghost">
                {matchesStarted ? "Réglages figés" : "Modifier"}
              </Link>
            ) : null}
            <Link href={`/tournois/${tournament.id}`} className="btn-ghost">
              Vue joueur
            </Link>
            <Link href={`/ecran/${tournament.id}`} target="_blank" rel="noreferrer" className="btn-ghost">
              Écran public
            </Link>
          </div>
        }
      />

      {message ? (
        <div className="mt-4">
          <Notice tone="info">{message}</Notice>
        </div>
      ) : null}
      {error ? (
        <div className="mt-4">
          <Notice>{error}</Notice>
        </div>
      ) : null}

      <div className="mt-5 grid gap-3.5 md:grid-cols-3">
        <CardBody>
          <div className="text-[13px] text-muted">Inscrits confirmés</div>
          <div className="mt-1 text-2xl font-semibold">
            {confirmed.length}
            {tournament.max_participants ? (
              <span className="text-[15px] font-medium text-muted"> / {tournament.max_participants}</span>
            ) : null}
          </div>
        </CardBody>
        <CardBody>
          <div className="text-[13px] text-muted">Demandes en attente</div>
          <div className="mt-1 text-2xl font-semibold">{pendingRegistrations.length}</div>
        </CardBody>
        <CardBody>
          <div className="text-[13px] text-muted">Matchs joués</div>
          <div className="mt-1 text-2xl font-semibold">
            {finished.length}
            <span className="text-[15px] font-medium text-muted"> / {matches.length}</span>
          </div>
        </CardBody>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {(["open", "running", "finished"] as const).map((status) => (
          <form key={status} action={setTournamentStatus}>
            <input type="hidden" name="tournamentId" value={tournament.id} />
            <input type="hidden" name="status" value={status} />
            <button
              type="submit"
              className={tournament.status === status ? "btn-primary" : "btn-ghost"}
              disabled={tournament.status === status}
            >
              {STATUS_LABELS[status]}
            </button>
          </form>
        ))}
      </div>

      {tournament.format !== "championship" ? (
        <>
          <SectionTitle>Série en cours</SectionTitle>
          <SeriesPanel
            tournamentId={tournament.id}
            timed={settings.format === "timed"}
            finished={finishedTournament}
            courtCount={settings.courtCount}
            matchDuration={settings.matchDurationMinutes}
            slots={slots}
            matches={matches}
            players={confirmed.map((registration) => ({ id: registration.id, player_name: registration.player_name }))}
            presentIds={attendance.map((line) => line.registration_id)}
            members={Object.fromEntries(
              entries.map((entry) => [entry.id, (entry.member_ids ?? "").split(",").filter(Boolean)]),
            )}
          />
          {query.erreur === "mixte" ? (
            <Card className="mt-3.5 p-5">
              <p className="text-[13.5px] font-semibold">Série mixte : validation de l&apos;organisation</p>
              <p className="mt-1 text-[13px] leading-relaxed text-muted">
                Des joueurs ont manqué plus d&apos;une série, ou n&apos;ont encore rien joué. Ils ne joueront que les
                séries restantes. Validez pour composer la série avec les présents. Cette validation vaut pour tout
                le tournoi : l&apos;application ne la redemandera plus.
              </p>
              <form action={addTimedRound} className="mt-3">
                <input type="hidden" name="tournamentId" value={tournament.id} />
                <input type="hidden" name="mixedOk" value="1" />
                <button type="submit" className="btn-primary">
                  GO série mixte
                </button>
              </form>
            </Card>
          ) : null}

          {settings.format === "timed" && entries.length > 0 ? (
            <>
              <SectionTitle>Classement</SectionTitle>
              <IndividualRanking rows={timedRanking} />
            </>
          ) : null}

          <SectionTitle>Structure et matchs</SectionTitle>
          {tournament.structure_generated === 0 ? (
            <Card>
              <CardBody>
                <p className="text-sm text-muted">
                  {confirmed.length < 2
                    ? "Confirmez au moins deux inscriptions pour générer les matchs."
                    : settings.format === "timed"
                      ? "La première ronde compose les paires et programme les matchs."
                      : `Les ${confirmed.length} joueurs confirmés seront répartis en ${settings.poolCount} poule(s), puis les matchs seront créés.`}
                </p>
                <form action={generateStructure} className="mt-4">
                  <input type="hidden" name="tournamentId" value={tournament.id} />
                  <button type="submit" className="btn-primary" disabled={confirmed.length < 2}>
                    {settings.format === "timed" ? "Lancer la première ronde" : "Générer les poules et les matchs"}
                  </button>
                </form>
              </CardBody>
            </Card>
          ) : (
            <>
              {poolIndexes.length > 0 ? (
                <div className="grid gap-3.5 md:grid-cols-2">
                  {poolIndexes.map((poolIndex) => {
                    const poolEntries = entries.filter((entry) => entry.pool_index === poolIndex);
                    const poolMatches = matches.filter((match) => match.pool_index === poolIndex);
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
                              <span className="min-w-0 flex-1 truncate">{line.name}</span>
                              <span className="w-6 text-right tabular-nums">{line.won}</span>
                              <span className="w-6 text-right tabular-nums text-muted">{line.lost}</span>
                              <span className="w-8 text-right tabular-nums text-muted">{line.diff > 0 ? `+${line.diff}` : line.diff}</span>
                            </div>
                          ))}
                        </div>
                      </Card>
                    );
                  })}
                </div>
              ) : null}

              {jokerEntries.length > 0 ? (
                <div className="mt-3.5">
                  <Notice tone="info">
                    Joueur joker : {jokerEntries.map((entry) => entry.name).join(", ")}. Le nombre de joueurs est impair :
                    le joker complète la paire la plus légère. Le classement reste celui de la paire, le joker n&apos;a pas
                    de ligne à lui.
                  </Notice>
                </div>
              ) : null}

              {settings.format === "classic" && settings.hasPools && bracketMatches.length === 0 ? (
                <div className="mt-3.5">
                  <Card className="p-5">
                    <p className="text-[13.5px] text-muted">
                      {poolsDone
                        ? `${poolPhaseMatches.length} matchs de poule terminés. Les ${settings.qualifiersPerPool} premiers de chaque poule passent dans l'arbre.`
                        : "Terminez tous les matchs de poule pour envoyer les qualifiés dans l'arbre à branches."}
                    </p>
                    <form action={startBracket} className="mt-3">
                      <input type="hidden" name="tournamentId" value={tournament.id} />
                      <button type="submit" className="btn-primary" disabled={!poolsDone}>
                        Lancer le tableau final
                      </button>
                    </form>
                  </Card>
                </div>
              ) : null}

              {bracketMatches.length > 0 ? (
                <div className="mt-3.5">
                  <SectionTitle>Tableau final</SectionTitle>
                  <BracketView matches={matches} />
                </div>
              ) : null}

              <div className="mt-3.5">
                <Card>
                  {emptyMatches ? (
                    <EmptyState title="Aucun match" />
                  ) : (
                    <div>
                      {showCurrentList ? (
                        <>
                          <GroupHeader>
                            {currentSeries?.started ? "Matchs en cours" : "Matchs de la série prête"}
                          </GroupHeader>
                          {currentMatches.map((match) => (
                            <MatchRow
                              key={match.id}
                              match={match}
                              courtCount={settings.courtCount}
                              stopped={isStoppedMatch(match)}
                            />
                          ))}
                        </>
                      ) : null}
                      <GroupHeader>Matchs à venir</GroupHeader>
                      {upcomingMatches.length === 0 ? (
                        <EmptyState title="Aucun match à venir" />
                      ) : (
                        upcomingMatches.map((match) => (
                          <MatchRow
                            key={match.id}
                            match={match}
                            courtCount={settings.courtCount}
                            stopped={stoppedSeries.has(`${match.phase}:${match.round}`)}
                          />
                        ))
                      )}
                      {stoppedMatches.length > 0 ? (
                        <>
                          <GroupHeader>Scores à saisir · série arrêtée</GroupHeader>
                          {stoppedMatches.map((match) => (
                            <MatchRow
                              key={match.id}
                              match={match}
                              courtCount={settings.courtCount}
                              stopped
                            />
                          ))}
                        </>
                      ) : null}
                      <GroupHeader>Matchs terminés</GroupHeader>
                      {finishedMatches.length === 0 ? (
                        <EmptyState title="Aucun match terminé" />
                      ) : (
                        finishedMatches.map((match) => (
                          <MatchRow
                            key={match.id}
                            match={match}
                            courtCount={settings.courtCount}
                            stopped={stoppedSeries.has(`${match.phase}:${match.round}`)}
                          />
                        ))
                      )}
                    </div>
                  )}
                </Card>
              </div>

              {settings.format === "timed" ? (
                <div className="mt-3.5 flex items-center justify-between gap-3">
                  <p className="text-[13px] text-muted">
                    {finishedTournament
                      ? "Tournoi terminé : les séries ne peuvent plus être préparées ni lancées."
                      : `${timedRounds.length} ronde${timedRounds.length > 1 ? "s" : ""} tirée${timedRounds.length > 1 ? "s" : ""}. Le bouton prépare la série suivante ; le chrono part avec « Démarrer la série ».`}
                  </p>
                  {finishedTournament ? null : (
                    <form action={addTimedRound}>
                      <input type="hidden" name="tournamentId" value={tournament.id} />
                      <button type="submit" className="btn-ghost">
                        Préparer la série suivante
                      </button>
                    </form>
                  )}
                </div>
              ) : null}
            </>
          )}

          <SectionTitle>Inscriptions</SectionTitle>
          {registrationsCard}
        </>
      ) : (
        <>
          <SectionTitle>Défis</SectionTitle>
          <DefiPanel
            tournamentId={tournament.id}
            tournamentName={tournament.name}
            settings={settings}
            viewer={viewer}
            staff
            returnTo={`/organisation/tournois/${tournament.id}`}
            feedback={query.defi}
          />
          <SectionTitle>Inscriptions</SectionTitle>
          {registrationsCard}
        </>
      )}

      <SectionTitle>Annonce aux inscrits</SectionTitle>
      <Card className="p-5">
        <form action={createAnnouncement} className="flex flex-col gap-3.5">
          <input type="hidden" name="tournamentId" value={tournament.id} />
          <Field label="Titre">
            <input className="input" name="title" required minLength={2} placeholder="Tableaux publiés" />
          </Field>
          <Field label="Message" hint={`${confirmed.length} inscrit(s) recevront une notification dans l'application.`}>
            <textarea className="textarea" name="body" rows={3} required minLength={2} />
          </Field>
          <div className="flex justify-end">
            <button type="submit" className="btn-primary">
              Publier l&apos;annonce
            </button>
          </div>
        </form>
      </Card>

      <SectionTitle>Zone de danger</SectionTitle>
      <Card className="border-[#f0d6d3] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-semibold">Supprimer définitivement ce tournoi</p>
            <p className="mt-1 text-[13px] leading-relaxed text-muted">
              Efface {registrations.length} inscription{registrations.length > 1 ? "s" : ""}, {matches.length} match
              {matches.length > 1 ? "s" : ""}, les tableaux, les défis et les annonces. Les notifications liées
              disparaissent aussi de l&apos;espace des joueurs. Cette action est irréversible : pour garder l&apos;historique,
              passez plutôt le tournoi en « Terminé ».
            </p>
            {matchesStarted ? (
              <p className="mt-2 text-[13px] leading-relaxed text-muted">
                Des matchs ont déjà été lancés ou joués : les réglages du tournoi ne sont plus modifiables, seule la
                suppression reste possible.
              </p>
            ) : null}
          </div>
          <form action={deleteTournament}>
            <input type="hidden" name="tournamentId" value={tournament.id} />
            <ConfirmSubmit
              className="btn-danger"
              message={`Supprimer définitivement « ${tournament.name} » ?\n\nInscriptions, matchs, tableaux, défis et annonces seront effacés. Cette action est irréversible.`}
            >
              Supprimer le tournoi
            </ConfirmSubmit>
          </form>
        </div>
      </Card>
    </div>
  );
}
