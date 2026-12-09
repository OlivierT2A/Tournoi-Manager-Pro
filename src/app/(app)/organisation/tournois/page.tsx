import Link from "next/link";
import { Badge, Card, EmptyState, Notice, PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { DISCIPLINE_LABELS, FORMAT_LABELS, STATUS_LABELS, parseSettings } from "@/domain/types";
import { listTournaments, registrationCounts } from "@/lib/queries";

export default async function OrganisationTournoisPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await requireStaff();
  const query = await searchParams;
  const [tournaments, counts] = await Promise.all([listTournaments(), registrationCounts()]);
  const deleted = query.supprime;

  return (
    <div>
      <PageHeader
        title="Tournois"
        subtitle={`${tournaments.length} tournoi${tournaments.length > 1 ? "s" : ""} au total`}
        action={
          <Link href="/organisation/tournois/nouveau" className="btn-primary">
            Nouveau tournoi
          </Link>
        }
      />

      {deleted ? (
        <div className="mt-4">
          <Notice tone="info">Tournoi « {deleted} » supprimé définitivement.</Notice>
        </div>
      ) : null}

      {query.erreur ? (
        <div className="mt-4">
          <Notice>
            {query.erreur === "droits"
              ? "Vous ne pouvez pas gérer ce tournoi."
              : "Ce tournoi n'existe plus ou a été supprimé."}
          </Notice>
        </div>
      ) : null}

      <div className="mt-5">
        <Card>
          {tournaments.length === 0 ? (
            <EmptyState
              title="Aucun tournoi"
              hint="Créez le premier tournoi du club : nom, format, date et nombre de terrains suffisent."
              action={
                <Link href="/organisation/tournois/nouveau" className="btn-primary">
                  Nouveau tournoi
                </Link>
              }
            />
          ) : (
            <div>
              {tournaments.map((tournament) => {
                const settings = parseSettings(tournament.settings);
                return (
                  <div key={tournament.id} className="list-row">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14.5px] font-semibold">{tournament.name}</div>
                      <div className="mt-0.5 text-[13px] text-muted">
                        {formatDate(tournament.start_date)} · {counts.get(tournament.id) ?? 0} inscrits ·{" "}
                        {DISCIPLINE_LABELS[settings.discipline]} · {FORMAT_LABELS[tournament.format]}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge
                        tone={
                          tournament.status === "running"
                            ? "ok"
                            : tournament.status === "open"
                              ? "accent"
                              : tournament.status === "draft"
                                ? "default"
                                : "default"
                        }
                      >
                        {STATUS_LABELS[tournament.status]}
                      </Badge>
                      <Link href={`/organisation/tournois/${tournament.id}`} className="btn-quiet">
                        Gérer
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
