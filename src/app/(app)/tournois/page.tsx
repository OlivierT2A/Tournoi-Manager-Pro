import Link from "next/link";
import { Badge, Card, EmptyState, Notice, PageHeader } from "@/components/ui";
import { requireViewer } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { DISCIPLINE_LABELS, STATUS_LABELS, parseSettings } from "@/domain/types";
import { listTournaments, myTournaments, registrationCounts } from "@/lib/queries";

const FILTERS = [
  { key: "avenir", label: "À venir" },
  { key: "inscrits", label: "Mes inscriptions" },
  { key: "passes", label: "Passés" },
];

export default async function TournoisPage({
  searchParams,
}: {
  searchParams: Promise<{ vue?: string; erreur?: string }>;
}) {
  const viewer = await requireViewer();
  const params = await searchParams;
  const view = params.vue ?? "avenir";

  const [tournaments, counts, mine] = await Promise.all([
    listTournaments(),
    registrationCounts(),
    myTournaments(viewer.id),
  ]);

  const mineById = new Map(mine.map((entry) => [entry.id, entry.registration_status]));
  const now = Date.now();

  const visible = tournaments.filter((tournament) => {
    if (tournament.status === "draft") return false;
    if (view === "inscrits") return mineById.has(tournament.id);
    if (view === "passes") return tournament.status === "finished" || (tournament.start_date ?? 0) < now;
    return tournament.status !== "finished" && (tournament.start_date ?? 0) >= now - 86_400_000;
  });

  return (
    <div>
      <PageHeader title="Tournois" subtitle="Les tournois du club, ouverts aux inscriptions" />

      {params.erreur ? (
        <div className="mt-4">
          <Notice>Ce tournoi n&apos;existe plus ou a été supprimé.</Notice>
        </div>
      ) : null}

      <div className="mt-5 flex flex-wrap gap-2">
        {FILTERS.map((filter) => (
          <Link
            key={filter.key}
            href={`/tournois?vue=${filter.key}`}
            className={
              view === filter.key
                ? "inline-flex h-[34px] items-center rounded-full bg-ink px-3.5 text-[13.5px] font-semibold text-white"
                : "inline-flex h-[34px] items-center rounded-full border border-line bg-card px-3.5 text-[13.5px] text-[#41454f]"
            }
          >
            {filter.label}
          </Link>
        ))}
      </div>

      <div className="mt-5 flex flex-col gap-3.5">
        {visible.length === 0 ? (
          <Card>
            <EmptyState
              title="Aucun tournoi dans cette vue"
              hint="Changez de filtre ou revenez quand le club aura publié ses dates."
            />
          </Card>
        ) : (
          visible.map((tournament) => {
            const settings = parseSettings(tournament.settings);
            const total = counts.get(tournament.id) ?? 0;
            const registration = mineById.get(tournament.id);
            return (
              <Card key={tournament.id} className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-[16px] font-semibold tracking-[-0.01em]">{tournament.name}</div>
                    <div className="mt-1 text-[13px] text-muted">
                      {formatDate(tournament.start_date)}
                      {tournament.venue_name ? ` · ${tournament.venue_name}` : ""}
                    </div>
                  </div>
                  {registration ? (
                    <Badge tone={registration === "confirmed" ? "ok" : registration === "pending" ? "accent" : "warn"}>
                      {registration === "confirmed" ? "Inscrit" : registration === "pending" ? "En attente" : "Liste d'attente"}
                    </Badge>
                  ) : (
                    <Badge>{STATUS_LABELS[tournament.status]}</Badge>
                  )}
                </div>

                <div className="mt-3.5 flex flex-wrap gap-x-4.5 gap-y-1.5 text-[13px] text-muted">
                  <span>{DISCIPLINE_LABELS[settings.discipline]}</span>
                  <span>
                    {total}
                    {tournament.max_participants ? ` / ${tournament.max_participants}` : ""} inscrits
                  </span>
                  <span>{settings.courtCount} terrains</span>
                  {settings.hasPools && tournament.format === "classic" ? <span>Poules</span> : null}
                </div>

                <div className="mt-4 flex justify-end">
                  <Link href={`/tournois/${tournament.id}`} className="btn-ghost">
                    {registration ? "Voir le tournoi" : "Voir et s'inscrire"}
                  </Link>
                </div>
              </Card>
            );
          })
        )}
      </div>
    </div>
  );
}
