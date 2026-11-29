import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Notice, PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { row, rows } from "@/lib/db";
import { formatDateInput, formatTime } from "@/lib/format";
import { parseSettings } from "@/domain/types";
import { capacityHint, capacityRules, capacitySuggestion } from "@/domain/capacity";
import { canManageTournament, isManager } from "@/domain/permissions";
import { getTournament, listRegistrations } from "@/lib/queries";
import { updateTournament } from "@/app/actions/organisation";
import { TournamentForm } from "@/components/tournament-form";

export default async function ModifierTournoiPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const viewer = await requireStaff();
  const { id } = await params;
  const query = await searchParams;
  const tournament = await getTournament(id);
  if (!tournament) notFound();
  if (
    !isManager(viewer.role) ||
    !canManageTournament({ role: viewer.role, clubId: viewer.clubId }, tournament.club_id)
  ) {
    redirect(`/organisation/tournois/${id}`);
  }

  const [registrations, started, venues] = await Promise.all([
    listRegistrations(id),
    row<{ total: number }>(
      `SELECT COUNT(*) AS total FROM matches
        WHERE tournament_id = ? AND (status IN ('running', 'finished') OR started_at IS NOT NULL)`,
      [id],
    ),
    rows<{ id: string; name: string; city: string | null }>(
      "SELECT id, name, city FROM venues WHERE is_active = 1 ORDER BY name",
    ),
  ]);

  if ((started?.total ?? 0) > 0) redirect(`/organisation/tournois/${id}?erreur=verrouille`);

  const settings = parseSettings(tournament.settings);
  const confirmed = registrations.filter((registration) => registration.status === "confirmed").length;
  const plafond = Number(query.plafond) || 0;
  const unite = Number(query.unite) || 1;
  const minimum = Number(query.minimum) || 2;
  const error =
    query.erreur === "nom"
      ? "Donnez un nom au tournoi (deux caractères minimum)."
      : query.erreur === "date"
        ? "La date du tournoi est obligatoire."
        : query.erreur === "plafond"
          ? `Un plafond de ${plafond} joueurs ne convient pas à ce format : il faut ${
              unite > 1 ? `un multiple de ${unite} joueurs` : `${minimum} joueurs minimum`
            }. Essayez ${capacitySuggestion(plafond, unite, minimum)} joueurs.`
          : query.erreur === "plafond-bas"
            ? `${Number(query.confirmes) || confirmed} joueurs sont déjà confirmés : le plafond ne peut pas descendre en dessous.`
            : null;

  return (
    <div>
      <PageHeader
        title={`Modifier · ${tournament.name}`}
        subtitle={`${confirmed} joueur${confirmed > 1 ? "s" : ""} confirmé${confirmed > 1 ? "s" : ""} · les réglages restent modifiables tant qu'aucun match n'a commencé.`}
        action={
          <Link href={`/organisation/tournois/${tournament.id}`} className="btn-ghost">
            Retour à la gestion
          </Link>
        }
      />

      {query.modifie ? (
        <div className="mt-4">
          <Notice tone="info">Tournoi mis à jour.</Notice>
        </div>
      ) : null}
      {error ? (
        <div className="mt-4">
          <Notice>{error}</Notice>
        </div>
      ) : null}

      <div className="mt-5">
        <TournamentForm
          action={updateTournament}
          venues={venues}
          submitLabel="Enregistrer les modifications"
          capacityHelp={capacityHint(capacityRules(settings))}
          lockedStructure={tournament.structure_generated === 1}
          values={{
            id: tournament.id,
            name: tournament.name,
            venueId: tournament.venue_id ?? "",
            startDate: formatDateInput(tournament.start_date),
            startTime: tournament.start_date ? formatTime(tournament.start_date) : "09:00",
            description: tournament.description ?? "",
            format: tournament.format,
            discipline: settings.discipline,
            maxParticipants: tournament.max_participants,
            courtCount: settings.courtCount,
            hasPools: settings.hasPools,
            registrationApproval: settings.registrationApproval,
            scoreEntryPlayers: settings.scoreEntry === "players",
            poolCount: settings.poolCount,
            pointsPerSet: settings.pointsPerSet,
            roundCount: settings.roundCount,
            pairsRotation: settings.pairsRotation,
            ladders: settings.defiLadders,
          }}
        />
      </div>
    </div>
  );
}
