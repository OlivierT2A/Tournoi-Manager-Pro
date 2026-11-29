import type { ReactNode } from "react";
import { Navigation } from "./nav";
import { Avatar } from "./ui";
import { NotificationBell } from "./notification-bell";
import { AndroidAppBanner } from "./android-app-banner";
import { ROLE_LABELS } from "@/domain/types";
import type { Viewer } from "@/lib/auth";
import { listNotifications, unreadNotifications } from "@/lib/queries";
import { signOut } from "@/app/actions/auth";

export async function Shell({ viewer, children }: { viewer: Viewer; children: ReactNode }) {
  const canOrganize = viewer.role !== "player";
  const [notifications, unread] = await Promise.all([
    listNotifications(viewer.id, 20),
    unreadNotifications(viewer.id),
  ]);
  const bell = <NotificationBell items={notifications} unread={unread} />;

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <Navigation
        canOrganize={canOrganize}
        viewerName={viewer.name}
        roleLabel={ROLE_LABELS[viewer.role]}
        notifications={bell}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 hidden h-16 items-center gap-3 border-b border-line bg-canvas/85 px-7 backdrop-blur md:flex">
          <div className="text-xs text-muted">
            Connecté en tant que <span className="font-semibold text-ink">{viewer.name}</span>
          </div>
          <div className="flex-1" />
          {bell}
          <span className="badge">{ROLE_LABELS[viewer.role]}</span>
          <form action={signOut}>
            <button type="submit" className="btn-quiet">
              Se déconnecter
            </button>
          </form>
          <Avatar name={viewer.name} />
        </header>

        <main className="mx-auto w-full max-w-[1040px] px-4 pb-28 pt-6 md:px-7 md:pb-20 md:pt-8">
          <AndroidAppBanner />
          {children}
        </main>

        <div className="border-t border-line px-4 py-4 md:hidden">
          <form action={signOut}>
            <button type="submit" className="btn-ghost w-full">
              Se déconnecter
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
