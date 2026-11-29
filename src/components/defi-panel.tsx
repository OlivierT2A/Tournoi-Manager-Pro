import { Badge, Card, EmptyState, Notice } from "@/components/ui";
import type { Viewer } from "@/lib/auth";
import type { MatchRecord, RegistrationRecord } from "@/lib/queries";
import { listRegistrations, listMatches } from "@/lib/queries";
import {
  defiStandings,
  ensureDefiSchema,
  listDefiChallenges,
  listDefiTeams,
  listLadderRegistrations,
} from "@/lib/defi";
import type { TournamentSettings } from "@/domain/types";
import {
  defiTeamStatusLabel,
  ladderAcceptsGender,
  ladderDiscipline,
  ladderLabel,
  normalizeDefiLadders,
  type DefiLadder,
} from "@/domain/defi";
import {
  cancelDefiChallenge,
  cancelDefiTeam,
  challengeDefiTeam,
  createDefiMatch,
  formDefiTeam,
  joinDefiLadder,
  leaveDefiLadder,
  proposeDefiScore,
  respondDefiChallenge,
  respondDefiScore,
  settleDefiScore,
} from "@/app/actions/defi";

const MESSAGES: Record<string, string> = {
  equipe: "Équipe formée : elle attend un adversaire.",
  inscritTableau: "Vous êtes inscrit à ce tableau.",
  quitteTableau: "Vous êtes retiré de ce tableau.",
  dissoute: "Équipe dissoute.",
  defi: "Défi envoyé. L'équipe adverse doit l'accepter.",
  accepte: "Défi accepté : le match est prêt.",
  refus: "Défi refusé.",
  annule: "Défi annulé.",
  match: "Match créé.",
  propose: "Score proposé : l'équipe adverse doit le confirmer.",
  termine: "Score enregistré, classement à jour.",
  refusScore: "Score refusé : le match reste à jouer.",
};

const ERRORS: Record<string, string> = {
  introuvable: "Élément introuvable.",
  format: "Ce tournoi n'est pas au format Défi.",
  tableau: "Ce tableau n'est pas ouvert dans ce tournoi.",
  inscrit: "Il faut être inscrit et confirmé pour jouer un défi.",
  sexe: "Ce tableau n'accepte pas ce profil : choisissez un tableau open ou le tableau correspondant.",
  partenaire: "Choisissez un partenaire inscrit, différent de vous.",
  deja: "Une de ces équipes (ou un de ces joueurs) est déjà engagée dans un défi.",
  engagee: "Cette équipe est déjà engagée dans un défi.",
  droits: "Vous ne pouvez pas faire cette action.",
  meme: "Choisissez deux équipes différentes.",
  score: "Score invalide.",
  attente: "Un score attend déjà une réponse.",
  fini: "Ce match est déjà terminé.",
};

export type DefiPanelProps = {
  tournamentId: string;
  tournamentName: string;
  settings: TournamentSettings;
  viewer: Viewer;
  staff: boolean;
  returnTo: string;
  feedback?: string;
};

function Feedback({ code }: { code?: string }) {
  if (!code) return null;
  const message = MESSAGES[code];
  const error = ERRORS[code];
  if (!message && !error) return null;
  return <Notice tone={error ? "warn" : "info"}>{error ?? message}</Notice>;
}

function PartnerOptions({
  registrations,
  exclude,
  ladder,
}: {
  registrations: RegistrationRecord[];
  exclude: string;
  ladder: DefiLadder;
}) {
  return (
    <>
      {registrations
        .filter((registration) => registration.id !== exclude && ladderAcceptsGender(ladder, registration.gender))
        .map((registration) => (
          <option key={registration.id} value={registration.id}>
            {registration.player_name}
          </option>
        ))}
    </>
  );
}

function Standings({ rows }: { rows: Awaited<ReturnType<typeof defiStandings>> }) {
  if (rows.length === 0) {
    return <div className="px-5 py-4 text-[13px] text-muted">Le classement se remplira au premier match terminé.</div>;
  }
  return (
    <div>
      <div className="flex items-center gap-3 border-b border-line-soft px-5 py-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-muted">
        <span className="w-4">#</span>
        <span className="min-w-0 flex-1">Joueur</span>
        <span className="w-8 text-right">Pts</span>
        <span className="w-7 text-right">J</span>
        <span className="w-7 text-right">V</span>
        <span className="w-7 text-right">N</span>
        <span className="w-7 text-right">D</span>
      </div>
      <div className="divide-y divide-line-soft">
        {rows.map((line) => (
          <div key={line.registrationId} className="flex items-center gap-3 px-5 py-2.5 text-[13.5px]">
            <span className="w-4 text-muted">{line.rank}</span>
            <span className="min-w-0 flex-1 truncate font-medium">{line.name}</span>
            <span className="w-8 text-right font-semibold tabular-nums">{line.points}</span>
            <span className="w-7 text-right tabular-nums text-muted">{line.played}</span>
            <span className="w-7 text-right tabular-nums">{line.wins}</span>
            <span className="w-7 text-right tabular-nums">{line.draws}</span>
            <span className="w-7 text-right tabular-nums text-muted">{line.losses}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Bloc « Défi » d'un tournoi : un onglet de contenu par tableau activé.
 *
 * Les joueurs y forment leur équipe, défient, acceptent et confirment les
 * scores. L'organisation y retrouve les mêmes gestes, plus la composition
 * d'équipe pour un joueur et la création directe d'un match.
 */
export async function DefiPanel({
  tournamentId,
  tournamentName,
  settings,
  viewer,
  staff,
  returnTo,
  feedback,
}: DefiPanelProps) {
  await ensureDefiSchema();
  const ladders = normalizeDefiLadders(settings.defiLadders);
  const [registrations, teams, challenges, matches, ladderRegistrations] = await Promise.all([
    listRegistrations(tournamentId),
    listDefiTeams(tournamentId),
    listDefiChallenges(tournamentId),
    listMatches(tournamentId),
    listLadderRegistrations(tournamentId),
  ]);
  const standings = await Promise.all(ladders.map((ladder) => defiStandings(tournamentId, ladder, settings)));

  const confirmed = registrations.filter((registration) => registration.status === "confirmed");
  const myRegistration = confirmed.find((registration) => registration.user_id === viewer.id);
  const hidden = (ladder: DefiLadder) => (
    <>
      <input type="hidden" name="tournamentId" value={tournamentId} />
      <input type="hidden" name="returnTo" value={returnTo} />
      <input type="hidden" name="ladder" value={ladder} />
    </>
  );

  if (ladders.length === 0) {
    return (
      <Notice>
        Aucun tableau n&apos;est ouvert dans ce défi. Un administrateur doit en activer au moins un à la création du
        tournoi (simple ou double, open, hommes ou dames).
      </Notice>
    );
  }

  return (
    <div>
      <Feedback code={feedback} />

      <div className="mt-4 flex flex-wrap gap-2">
        {ladders.map((ladder) => (
          <Badge key={ladder} tone="accent">
            {ladderLabel(ladder)}
          </Badge>
        ))}
        <Badge>
          {settings.scoringMode === "federal"
            ? "Barème fédéral"
            : `Barème ${settings.pointsWin}/${settings.pointsDraw}/${settings.pointsLoss}`}
        </Badge>
      </div>

      {ladders.map((ladder, index) => {
        const ladderTeams = teams.filter((team) => team.ladder === ladder);
        const activeTeams = ladderTeams.filter((team) => team.status !== "closed");
        const waitingTeams = activeTeams.filter((team) => team.status === "waiting");
        const myTeam = myRegistration
          ? activeTeams.find((team) => team.memberUserIds.includes(viewer.id))
          : undefined;
        const ladderChallenges = challenges.filter(
          (challenge) => challenge.ladder === ladder && challenge.status === "pending",
        );
        const received = myTeam ? ladderChallenges.filter((challenge) => challenge.opponentEntry === myTeam.id) : [];
        const sent = myTeam ? ladderChallenges.filter((challenge) => challenge.challengerEntry === myTeam.id) : [];
        const ladderMatches = matches.filter(
          (match) => match.phase === "league" && match.discipline === ladder,
        );
        const teamById = new Map(ladderTeams.map((team) => [team.id, team]));
        const sideOf = (match: MatchRecord): "A" | "B" | null => {
          const teamA = match.entry_a ? teamById.get(match.entry_a) : undefined;
          const teamB = match.entry_b ? teamById.get(match.entry_b) : undefined;
          if (teamA?.memberUserIds.includes(viewer.id)) return "A";
          if (teamB?.memberUserIds.includes(viewer.id)) return "B";
          return null;
        };
        const isDoubles = ladderDiscipline(ladder) === "doubles";
        const ladderRegistered = ladderRegistrations.filter((entry) => entry.ladder === ladder);
        const registeredIds = new Set(ladderRegistered.map((entry) => entry.registrationId));
        const iAmRegistered = myRegistration ? registeredIds.has(myRegistration.id) : false;
        const partnerPool = confirmed.filter((registration) => registeredIds.has(registration.id));
        const registeredNames = ladderRegistered
          .map((entry) => confirmed.find((registration) => registration.id === entry.registrationId)?.player_name)
          .filter((name): name is string => Boolean(name));

        return (
          <div key={ladder} className="mt-6">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[15px] font-semibold">{ladderLabel(ladder)}</h2>
              <span className="text-[12.5px] text-muted">
                {ladderRegistered.length} inscrit{ladderRegistered.length > 1 ? "s" : ""} au tableau ·{" "}
                {activeTeams.length} équipe{activeTeams.length > 1 ? "s" : ""} active
                {activeTeams.length > 1 ? "s" : ""} · {ladderMatches.filter((match) => match.status === "finished").length}{" "}
                match{ladderMatches.filter((match) => match.status === "finished").length > 1 ? "s" : ""} joué
                {ladderMatches.filter((match) => match.status === "finished").length > 1 ? "s" : ""}
              </span>
            </div>

            {/* Mon équipe */}
            <Card className="p-5">
              {myTeam ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-muted">Votre équipe</div>
                    <div className="mt-1 text-[15px] font-semibold">{myTeam.name}</div>
                    <div className="mt-1 text-[13px] text-muted">{defiTeamStatusLabel(myTeam.status)}</div>
                  </div>
                  {myTeam.status === "waiting" ? (
                    <form action={cancelDefiTeam}>
                      <input type="hidden" name="tournamentId" value={tournamentId} />
                      <input type="hidden" name="returnTo" value={returnTo} />
                      <input type="hidden" name="entryId" value={myTeam.id} />
                      <button type="submit" className="btn-danger">
                        Dissoudre l&apos;équipe
                      </button>
                    </form>
                  ) : null}
                </div>
              ) : myRegistration ? (
                !ladderAcceptsGender(ladder, myRegistration.gender) ? (
                  <p className="text-[13px] text-muted">
                    Votre profil ne correspond pas à ce tableau. Choisissez un tableau open ou mettez à jour votre sexe
                    dans votre profil.
                  </p>
                ) : !iAmRegistered ? (
                  <div className="flex flex-col gap-3">
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-muted">
                        Inscription au tableau
                      </div>
                      <p className="mt-1 text-[13px] text-muted">
                        Vous n&apos;êtes pas inscrit à {ladderLabel(ladder)}. Chaque tableau s&apos;inscrit séparément :
                        vous pouvez n&apos;en jouer qu&apos;un seul, ou plusieurs.
                      </p>
                    </div>
                    <form action={joinDefiLadder}>
                      {hidden(ladder)}
                      <button type="submit" className="btn-primary">
                        M&apos;inscrire à {ladderLabel(ladder)}
                      </button>
                    </form>
                  </div>
                ) : (
                  <>
                    <form action={formDefiTeam} className="flex flex-col gap-3">
                    {hidden(ladder)}
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-muted">
                        Inscrit à {ladderLabel(ladder)}
                      </div>
                      <p className="mt-1 text-[13px] text-muted">
                        {isDoubles
                          ? "Choisissez votre partenaire pour ce match : l'équipe se dissout après la rencontre."
                          : "En simple, vous jouez seul. L'équipe se dissout après le match."}
                      </p>
                      {registeredNames.length > 0 ? (
                        <p className="mt-1 text-[12px] text-muted">
                          Inscrits : {registeredNames.join(", ")}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {isDoubles ? (
                        <select className="select w-full sm:w-[240px]" name="partnerRegistrationId" required defaultValue="">
                          <option value="" disabled>
                            Choisir un partenaire
                          </option>
                          <PartnerOptions registrations={partnerPool} exclude={myRegistration.id} ladder={ladder} />
                        </select>
                      ) : null}
                      <button type="submit" className="btn-primary">
                        Former l&apos;équipe
                      </button>
                    </div>
                    </form>
                    <form action={leaveDefiLadder} className="mt-3">
                      {hidden(ladder)}
                      <button type="submit" className="btn-quiet text-danger">
                        Se retirer du tableau
                      </button>
                    </form>
                  </>
                )
              ) : (
                <p className="text-[13px] text-muted">
                  Inscrivez-vous d&apos;abord au tournoi pour former une équipe et lancer des défis.
                </p>
              )}
            </Card>

            {/* Défis reçus / lancés */}
            {received.length > 0 || sent.length > 0 ? (
              <div className="mt-3.5 grid gap-3.5 md:grid-cols-2">
                {received.map((challenge) => (
                  <Card key={challenge.id} className="p-4">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-muted">Défi reçu</div>
                    <div className="mt-1 text-[14.5px] font-semibold">{challenge.challengerName}</div>
                    {challenge.message ? <p className="mt-1 text-[13px] text-muted">{challenge.message}</p> : null}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <form action={respondDefiChallenge}>
                        <input type="hidden" name="tournamentId" value={tournamentId} />
                        <input type="hidden" name="returnTo" value={returnTo} />
                        <input type="hidden" name="challengeId" value={challenge.id} />
                        <input type="hidden" name="accept" value="1" />
                        <button type="submit" className="btn-primary">
                          Accepter
                        </button>
                      </form>
                      <form action={respondDefiChallenge}>
                        <input type="hidden" name="tournamentId" value={tournamentId} />
                        <input type="hidden" name="returnTo" value={returnTo} />
                        <input type="hidden" name="challengeId" value={challenge.id} />
                        <input type="hidden" name="accept" value="0" />
                        <button type="submit" className="btn-ghost">
                          Refuser
                        </button>
                      </form>
                    </div>
                  </Card>
                ))}
                {sent.map((challenge) => (
                  <Card key={challenge.id} className="p-4">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-muted">Défi lancé</div>
                    <div className="mt-1 text-[14.5px] font-semibold">{challenge.opponentName}</div>
                    <p className="mt-1 text-[13px] text-muted">En attente de réponse.</p>
                    <form action={cancelDefiChallenge} className="mt-3">
                      <input type="hidden" name="tournamentId" value={tournamentId} />
                      <input type="hidden" name="returnTo" value={returnTo} />
                      <input type="hidden" name="challengeId" value={challenge.id} />
                      <button type="submit" className="btn-ghost">
                        Annuler le défi
                      </button>
                    </form>
                  </Card>
                ))}
              </div>
            ) : null}

            {/* Défis en attente vus par l'organisation */}
            {staff && ladderChallenges.length > 0 ? (
              <Card className="mt-3.5 p-4">
                <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-muted">
                  Défis en attente · organisation
                </div>
                <div className="mt-2 flex flex-col gap-2">
                  {ladderChallenges.map((challenge) => (
                    <div
                      key={challenge.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line px-3 py-2 text-[13.5px]"
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {challenge.challengerName} <span className="text-muted">défie</span> {challenge.opponentName}
                      </span>
                      <form action={respondDefiChallenge}>
                        <input type="hidden" name="tournamentId" value={tournamentId} />
                        <input type="hidden" name="returnTo" value={returnTo} />
                        <input type="hidden" name="challengeId" value={challenge.id} />
                        <input type="hidden" name="accept" value="1" />
                        <button type="submit" className="btn-quiet">
                          Accepter
                        </button>
                      </form>
                      <form action={cancelDefiChallenge}>
                        <input type="hidden" name="tournamentId" value={tournamentId} />
                        <input type="hidden" name="returnTo" value={returnTo} />
                        <input type="hidden" name="challengeId" value={challenge.id} />
                        <button type="submit" className="btn-quiet text-danger">
                          Annuler
                        </button>
                      </form>
                    </div>
                  ))}
                </div>
              </Card>
            ) : null}

            {/* Équipes en attente */}
            <div className="mt-3.5">
              <Card>
                <div className="border-b border-line-soft px-5 py-3 text-[12.5px] font-semibold text-[#41454f]">
                  Équipes en attente d&apos;un adversaire
                </div>
                {waitingTeams.filter((team) => team.id !== myTeam?.id).length === 0 ? (
                  <div className="px-5 py-4 text-[13px] text-muted">
                    Personne en attente pour le moment. Formez votre équipe et revenez.
                  </div>
                ) : (
                  <div className="divide-y divide-line-soft">
                    {waitingTeams
                      .filter((team) => team.id !== myTeam?.id)
                      .map((team) => (
                        <div key={team.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                          <div className="min-w-0 flex-1">
                            <div className="text-[14px] font-medium">{team.name}</div>
                            <div className="mt-0.5 text-xs text-muted">{defiTeamStatusLabel(team.status)}</div>
                          </div>
                          {myTeam && myTeam.status === "waiting" ? (
                            <form action={challengeDefiTeam} className="flex flex-wrap items-center gap-1.5">
                              <input type="hidden" name="tournamentId" value={tournamentId} />
                              <input type="hidden" name="returnTo" value={returnTo} />
                              <input type="hidden" name="challengerEntryId" value={myTeam.id} />
                              <input type="hidden" name="opponentEntryId" value={team.id} />
                              <input
                                className="input h-9 w-[150px] text-[13px]"
                                name="message"
                                maxLength={280}
                                placeholder="Message (facultatif)"
                              />
                              <button type="submit" className="btn-quiet">
                                Défier
                              </button>
                            </form>
                          ) : null}
                        </div>
                      ))}
                  </div>
                )}
              </Card>
            </div>

            {/* Matchs */}
            <div className="mt-3.5">
              <Card>
                <div className="border-b border-line-soft px-5 py-3 text-[12.5px] font-semibold text-[#41454f]">Matchs</div>
                {ladderMatches.length === 0 ? (
                  <EmptyState title="Aucun match" hint="Un défi accepté crée le match." />
                ) : (
                  <div className="divide-y divide-line-soft">
                    {ladderMatches.map((match) => {
                      const side = sideOf(match);
                      const opponentSide = match.pending_side === "A" ? "B" : "A";
                      return (
                        <div key={match.id} className="px-5 py-3.5">
                          <div className="flex flex-wrap items-center gap-3">
                            <div className="min-w-0 flex-1">
                              <div className="text-[14px] font-medium">
                                {match.entry_a_name ?? "Équipe"} — {match.entry_b_name ?? "Équipe"}
                              </div>
                              <div className="mt-0.5 text-xs text-muted">
                                {match.status === "finished"
                                  ? "Terminé"
                                  : match.pending_by
                                    ? "Score en attente de confirmation"
                                    : "À jouer"}
                              </div>
                            </div>
                            <div className="text-[15px] font-semibold tabular-nums">
                              {match.score_a ?? "–"} <span className="text-muted">/</span> {match.score_b ?? "–"}
                            </div>
                          </div>

                          {match.status !== "finished" ? (
                            <div className="mt-2.5 flex flex-col gap-2">
                              {match.pending_score_a !== null && match.pending_score_b !== null ? (
                                <div className="rounded-lg border border-line bg-canvas px-3 py-2 text-[13px]">
                                  Proposition : <strong>{match.pending_score_a}</strong> –{" "}
                                  <strong>{match.pending_score_b}</strong>
                                  {side && side === opponentSide ? (
                                    <span className="text-muted"> · à confirmer par votre équipe</span>
                                  ) : match.pending_by === viewer.id ? (
                                    <span className="text-muted"> · en attente de l&apos;adversaire</span>
                                  ) : null}
                                </div>
                              ) : null}

                              {side && !match.pending_by ? (
                                <form action={proposeDefiScore} className="flex flex-wrap items-center gap-1.5">
                                  <input type="hidden" name="tournamentId" value={tournamentId} />
                                  <input type="hidden" name="returnTo" value={returnTo} />
                                  <input type="hidden" name="matchId" value={match.id} />
                                  <input
                                    className="input h-9 w-14 text-center"
                                    name="scoreA"
                                    type="number"
                                    min={0}
                                    max={99}
                                    aria-label="Score de la première équipe"
                                    required
                                  />
                                  <span className="text-xs text-muted">–</span>
                                  <input
                                    className="input h-9 w-14 text-center"
                                    name="scoreB"
                                    type="number"
                                    min={0}
                                    max={99}
                                    aria-label="Score de la seconde équipe"
                                    required
                                  />
                                  <button type="submit" className="btn-quiet">
                                    Proposer le score
                                  </button>
                                </form>
                              ) : null}

                              {side && side === opponentSide && match.pending_by ? (
                                <div className="flex flex-wrap gap-2">
                                  <form action={respondDefiScore}>
                                    <input type="hidden" name="tournamentId" value={tournamentId} />
                                    <input type="hidden" name="returnTo" value={returnTo} />
                                    <input type="hidden" name="matchId" value={match.id} />
                                    <input type="hidden" name="accept" value="1" />
                                    <button type="submit" className="btn-primary">
                                      Confirmer le score
                                    </button>
                                  </form>
                                  <form action={respondDefiScore}>
                                    <input type="hidden" name="tournamentId" value={tournamentId} />
                                    <input type="hidden" name="returnTo" value={returnTo} />
                                    <input type="hidden" name="matchId" value={match.id} />
                                    <input type="hidden" name="accept" value="0" />
                                    <button type="submit" className="btn-ghost">
                                      Refuser
                                    </button>
                                  </form>
                                </div>
                              ) : null}

                              {staff ? (
                                <form action={settleDefiScore} className="flex flex-wrap items-center gap-1.5">
                                  <input type="hidden" name="tournamentId" value={tournamentId} />
                                  <input type="hidden" name="returnTo" value={returnTo} />
                                  <input type="hidden" name="matchId" value={match.id} />
                                  <input
                                    className="input h-9 w-14 text-center"
                                    name="scoreA"
                                    type="number"
                                    min={0}
                                    max={99}
                                    aria-label="Score A"
                                    required
                                  />
                                  <span className="text-xs text-muted">–</span>
                                  <input
                                    className="input h-9 w-14 text-center"
                                    name="scoreB"
                                    type="number"
                                    min={0}
                                    max={99}
                                    aria-label="Score B"
                                    required
                                  />
                                  <button type="submit" className="btn-ghost">
                                    Trancher
                                  </button>
                                </form>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            </div>

            {/* Classement */}
            <div className="mt-3.5">
              <Card>
                <div className="border-b border-line-soft px-5 py-3 text-[12.5px] font-semibold text-[#41454f]">
                  Classement · {ladderLabel(ladder)}
                </div>
                <Standings rows={standings[index] ?? []} />
              </Card>
            </div>

            {/* Organisation */}
            {staff ? (
              <div className="mt-3.5">
                <Card className="p-5">
                  <div className="text-[12.5px] font-semibold text-[#41454f]">Organisation · {ladderLabel(ladder)}</div>
                  <p className="mt-1 text-[13px] text-muted">
                    Formez une équipe pour un joueur, ou lancez un match entre deux équipes en attente.
                  </p>

                  <form action={formDefiTeam} className="mt-3 flex flex-wrap items-center gap-2">
                    {hidden(ladder)}
                    <select className="select w-full sm:w-[200px]" name="forRegistrationId" required defaultValue="">
                      <option value="" disabled>
                        Joueur
                      </option>
                      {confirmed
                        .filter((registration) => ladderAcceptsGender(ladder, registration.gender))
                        .map((registration) => (
                          <option key={registration.id} value={registration.id}>
                            {registration.player_name}
                          </option>
                        ))}
                    </select>
                    {isDoubles ? (
                      <select
                        className="select w-full sm:w-[200px]"
                        name="partnerRegistrationId"
                        required
                        defaultValue=""
                      >
                        <option value="" disabled>
                          Partenaire
                        </option>
                        <PartnerOptions registrations={confirmed} exclude="" ladder={ladder} />
                      </select>
                    ) : null}
                    <button type="submit" className="btn-ghost">
                      Former pour ce joueur
                    </button>
                  </form>

                  {waitingTeams.length >= 2 ? (
                    <form action={createDefiMatch} className="mt-3 flex flex-wrap items-center gap-2">
                      {hidden(ladder)}
                      <select className="select w-full sm:w-[200px]" name="entryA" required defaultValue="">
                        <option value="" disabled>
                          Équipe A
                        </option>
                        {waitingTeams.map((team) => (
                          <option key={team.id} value={team.id}>
                            {team.name}
                          </option>
                        ))}
                      </select>
                      <select className="select w-full sm:w-[200px]" name="entryB" required defaultValue="">
                        <option value="" disabled>
                          Équipe B
                        </option>
                        {waitingTeams.map((team) => (
                          <option key={team.id} value={team.id}>
                            {team.name}
                          </option>
                        ))}
                      </select>
                      <button type="submit" className="btn-ghost">
                        Lancer le match
                      </button>
                    </form>
                  ) : null}

                  {ladderTeams.some((team) => team.status === "waiting") ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {ladderTeams
                        .filter((team) => team.status === "waiting")
                        .map((team) => (
                          <form key={team.id} action={cancelDefiTeam}>
                            <input type="hidden" name="tournamentId" value={tournamentId} />
                            <input type="hidden" name="returnTo" value={returnTo} />
                            <input type="hidden" name="entryId" value={team.id} />
                            <button type="submit" className="btn-quiet text-danger">
                              Dissoudre {team.name}
                            </button>
                          </form>
                        ))}
                    </div>
                  ) : null}
                </Card>
              </div>
            ) : null}
          </div>
        );
      })}

      <p className="mt-5 text-xs text-muted">
        {tournamentName} · les équipes sont éphémères : elles sont dissoutes dès que le match est validé.
      </p>
    </div>
  );
}
