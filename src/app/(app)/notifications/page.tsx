import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { requireViewer } from "@/lib/auth";
import { formatDateFull } from "@/lib/format";
import { listNotifications, unreadNotifications } from "@/lib/queries";
import { markNotificationsRead } from "@/app/actions/player";

export default async function NotificationsPage() {
  const viewer = await requireViewer();
  const [notifications, unread] = await Promise.all([
    listNotifications(viewer.id, 50),
    unreadNotifications(viewer.id),
  ]);

  return (
    <div>
      <PageHeader
        title="Notifications"
        subtitle={unread > 0 ? `${unread} message${unread > 1 ? "s" : ""} non lu${unread > 1 ? "s" : ""}` : "Tout est lu"}
        action={
          unread > 0 ? (
            <form action={markNotificationsRead}>
              <button type="submit" className="btn-quiet">
                Tout marquer comme lu
              </button>
            </form>
          ) : undefined
        }
      />

      <div className="mt-5">
        <Card>
          {notifications.length === 0 ? (
            <EmptyState title="Aucune notification" hint="Les annonces et les décisions d'inscription arriveront ici." />
          ) : (
            <div>
              {notifications.map((notification) => (
                <div key={notification.id} className="list-row">
                  <div className="min-w-0 flex-1">
                    <div className="text-[14.5px] font-semibold">{notification.title}</div>
                    <div className="mt-0.5 text-[13px] text-muted">{notification.body}</div>
                    <div className="mt-1.5 text-xs text-muted">
                      {formatDateFull(notification.created_at)}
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
    </div>
  );
}
