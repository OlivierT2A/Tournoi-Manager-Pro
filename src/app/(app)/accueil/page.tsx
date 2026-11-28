import Link from "next/link";
import { Badge, Card, CardBody, EmptyState, PageHeader, SectionTitle, Stat } from "@/components/ui";
import { requireViewer } from "@/lib/auth";
import { formatDate, formatTime } from "@/lib/format";
import {
  listNotifications,
  myTournaments,
  nextMatchFor,
  playerStats,
  unreadNotifications,
} from "@/lib/queries";

export default async function AccueilPage() {
  const viewer = await requireViewer();
  const [mine, nextMatch, stats, notifications, unread] = await Promise.all([
    myTournaments(viewer.id),
    nextMatchFor(viewer.id),
    playerStats(viewer.id),
    listNotifications(viewer.id, 3),
    unreadNotifications(viewer.id),
  ]);

  const upcoming = mine.find((entry) => entry.status !== "finished");
  const firstName = viewer.name.split(" ")[0] ?? viewer.name;

  return (
    <div>
      <PageHeader
        title={`Bonjour ${firstName}`}
        subtitle={
          upcoming
            ? `${upcoming.name} approche · ${formatDate(upcoming.start_date)}`
            : "Aucun tournoi à venir pour le moment"
        }
      />

      {upcoming ? (
        <>
          <SectionTitle>Votre prochain tournoi</SectionTitle>
          <Card className="overflow-hidden">
            <div className="bg-gradient-to-br from-accent to-[#4360e6] px-5 py-5 text-white">
              <div className="text-xs opacity-85">{formatDate(upcoming.start_date)}</div>
              <h2 className="mt-1.5 text-[21px] font-semibold tracking-[-0.01em]">{upcoming.name}</h2>
              <div className="mt-3 flex flex-wrap gap-3.5 text-[13.5px] opacity-95">
                <span>{upcoming.venue_name ?? "Lieu à préciser"}</span>
                {upcoming.pool_index !== null ? <span>Poule {String.fromCharCode(65 + upcoming.pool_index)}</span> : null}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
              <div>
                <div className="text-sm font-semibold">
                  {upcoming.registration_status === "confirmed"
                    ? "Vous êtes inscrit"
                    : upcoming.registration_status === "pending"
                      ? "Inscription en attente de validation"
                      : "Vous êtes en liste d'attente"}
                </div>
                <div className="mt-1 text-[13px] text-muted">
                  {nextMatch
                    ? `Prochain match : ${nextMatch.label}`
                    : "Les matchs s'afficheront dès que les tableaux seront publiés."}
                </div>
              </div>
              <Link href={`/tournois/${upcoming.id}`} className="btn-ghost">
                Voir le tournoi
              </Link>
            </div>
          </Card>
        </>
      ) : (
        <div className="mt-6">
          <Card>
            <EmptyState
              title="Aucune inscription en cours"
              hint="Parcourez les tournois ouverts et inscrivez-vous en deux clics."
              action={
                <Link href="/tournois" className="btn-primary">
                  Voir les tournois
                </Link>
              }
            />
          </Card>
        </div>
      )}

      <SectionTitle>Votre journée</SectionTitle>
      <div className="grid gap-3.5 md:grid-cols-2">
        <CardBody>
          <div className="text-[13px] text-muted">Prochain match</div>
          {nextMatch ? (
            <>
              <div className="mt-2 text-[15px] font-semibold">
                {nextMatch.entry_a_name} — {nextMatch.entry_b_name}
              </div>
              <div className="mt-1 text-[13px] text-muted">
                {nextMatch.label}
                {nextMatch.court ? ` · terrain ${nextMatch.court}` : ""}
                {nextMatch.scheduled_at ? ` · ${formatTime(nextMatch.scheduled_at)}` : ""}
              </div>
              <Link href={`/tournois/${nextMatch.tournament_id}`} className="btn-quiet mt-2.5 -ml-3">
                Voir le tournoi
              </Link>
            </>
          ) : (
            <div className="mt-2 text-sm text-muted">Aucun match programmé.</div>
          )}
        </CardBody>

        <div className="grid grid-cols-2 gap-3.5">
          <Stat label="Tournois joués" value={mine.length} />
          <Stat label="Matchs gagnés" value={`${stats.won} / ${stats.played}`} />
        </div>
      </div>

      <SectionTitle
        action={
          unread > 0 ? (
            <Link href="/notifications" className="btn-quiet">
              {unread} non {unread > 1 ? "lus" : "lu"}
            </Link>
          ) : undefined
        }
      >
        Dernières nouvelles
      </SectionTitle>
      <Card>
        {notifications.length === 0 ? (
          <EmptyState title="Rien de neuf" hint="Les annonces du club apparaîtront ici." />
        ) : (
          <div>
            {notifications.map((notification) => (
              <div key={notification.id} className="list-row">
                <div className="min-w-0 flex-1">
                  <div className="text-[14.5px] font-semibold">{notification.title}</div>
                  <div className="mt-0.5 text-[13px] text-muted">{notification.body}</div>
                  <div className="mt-1.5 text-xs text-muted">
                    {formatDate(notification.created_at)}
                    {notification.tournament_name ? ` · ${notification.tournament_name}` : ""}
                  </div>
                </div>
                {notification.read_at === null ? <Badge tone="accent">Non lu</Badge> : null}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
