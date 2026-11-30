"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { BrandLogo } from "@/components/brand-logo";
import { signOut } from "@/app/actions/auth";

type Item = {
  href: string;
  label: string;
  short: string;
  icon: "home" | "trophy" | "bell" | "user" | "clock" | "users" | "building" | "settings";
};

const PLAYER_ITEMS: Item[] = [
  { href: "/accueil", label: "Accueil", short: "Accueil", icon: "home" },
  { href: "/tournois", label: "Tournois", short: "Tournois", icon: "trophy" },
  { href: "/notifications", label: "Notifications", short: "Alertes", icon: "bell" },
  { href: "/profil", label: "Profil", short: "Profil", icon: "user" },
];

const ADMIN_ITEMS: Item[] = [
  { href: "/organisation", label: "Aujourd'hui", short: "Aujourd'hui", icon: "clock" },
  { href: "/organisation/tournois", label: "Tournois", short: "Tournois", icon: "trophy" },
  { href: "/organisation/joueurs", label: "Joueurs", short: "Joueurs", icon: "users" },
  { href: "/organisation/gymnases", label: "Gymnases", short: "Gymnases", icon: "building" },
  { href: "/organisation/reglages", label: "Réglages", short: "Réglages", icon: "settings" },
];

function Icon({ name }: { name: Item["icon"] }) {
  const common = {
    width: 18,
    height: 18,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    className: "shrink-0",
  };
  switch (name) {
    case "home":
      return (
        <svg {...common}>
          <path d="M3 10.5 12 3l9 7.5" />
          <path d="M5.5 9.5V20h13V9.5" />
        </svg>
      );
    case "trophy":
      return (
        <svg {...common}>
          <path d="M8 4h8v3a4 4 0 0 1-8 0Z" />
          <path d="M8 5H5v2a3 3 0 0 0 3 3M16 5h3v2a3 3 0 0 1-3 3" />
          <path d="M12 11v6M9 21h6" />
        </svg>
      );
    case "bell":
      return (
        <svg {...common}>
          <path d="M6 9a6 6 0 1 1 12 0c0 4 1.5 5.5 1.5 5.5h-15S6 13 6 9Z" />
          <path d="M10 18.5a2 2 0 0 0 4 0" />
        </svg>
      );
    case "user":
      return (
        <svg {...common}>
          <circle cx="12" cy="8" r="3.6" />
          <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
        </svg>
      );
    case "clock":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 7.5V12l3 1.8" />
        </svg>
      );
    case "users":
      return (
        <svg {...common}>
          <circle cx="9" cy="8.5" r="3.2" />
          <path d="M3 19.5a6 6 0 0 1 12 0" />
          <path d="M16.5 6.5a3 3 0 0 1 0 5.6M17 19.5a5.5 5.5 0 0 0-1.2-3.4" />
        </svg>
      );
    case "building":
      return (
        <svg {...common}>
          <path d="M4 20V9.5L12 4l8 5.5V20" />
          <path d="M9.5 20v-5h5v5" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3" />
          <path d="M4 12h2M18 12h2M12 4v2M12 18v2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M17.7 6.3l-1.4 1.4M7.7 16.3l-1.4 1.4" />
        </svg>
      );
  }
}

export function Navigation({
  canOrganize,
  viewerName,
  roleLabel,
  notifications,
}: {
  canOrganize: boolean;
  viewerName: string;
  roleLabel: string;
  notifications?: ReactNode;
}) {
  const pathname = usePathname();
  const isAdmin = pathname.startsWith("/organisation");
  const items = isAdmin ? ADMIN_ITEMS : PLAYER_ITEMS;
  const isActive = (href: string) => (href === "/organisation" ? pathname === href : pathname.startsWith(href));

  return (
    <>
      <aside className="hidden w-[248px] shrink-0 border-r border-line bg-card md:flex md:flex-col md:sticky md:top-0 md:h-screen md:p-4">
        <div className="mb-5 flex items-center gap-2.5 px-2 py-1.5">
          <BrandLogo size={34} />
          <div>
            <div className="text-[15px] font-semibold tracking-[-0.01em]">CBAB Tournois</div>
            <div className="text-xs text-muted">{isAdmin ? "Espace organisation" : "Espace joueur"}</div>
          </div>
        </div>

        <nav className="flex flex-col gap-0.5">
          {isAdmin ? (
            <div className="px-2.5 pb-1.5 pt-2 text-[11px] font-medium uppercase tracking-[0.06em] text-muted">
              Organisation
            </div>
          ) : null}
          {items.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive(item.href) ? "page" : undefined}
              className="nav-item"
            >
              <Icon name={item.icon} />
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="mt-auto pt-4">
          {canOrganize ? (
            isAdmin ? (
              <Link
                href="/accueil"
                className="flex h-[46px] w-full items-center gap-2.5 rounded-[10px] border border-line px-3 text-sm font-semibold text-accent-dark hover:border-[#ccd3f5]"
              >
                <Icon name="user" />
                Mon espace joueur
              </Link>
            ) : (
              <Link
                href="/organisation"
                className="flex h-[46px] w-full items-center gap-2.5 rounded-[10px] border border-line px-3 text-sm font-semibold text-accent-dark hover:border-[#ccd3f5]"
              >
                <Icon name="clock" />
                Organisation
              </Link>
            )
          ) : null}
          <Link
            href="/telecharger"
            className="mt-1 flex h-9 w-full items-center gap-2.5 rounded-[10px] px-2.5 text-[12.5px] font-medium text-muted hover:text-accent-dark"
          >
            Application Android
          </Link>
          <div className="px-2.5 pt-1 text-xs text-muted">
            {viewerName} · {roleLabel}
          </div>
        </div>
      </aside>

      <div className="sticky top-0 z-20 flex items-center justify-between gap-2 border-b border-line bg-card px-4 py-2.5 md:hidden">
        <div className="flex min-w-0 items-center gap-2.5">
          <BrandLogo size={32} />
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">CBAB Tournois</div>
            <div className="truncate text-[11px] text-muted">{isAdmin ? "Espace organisation" : "Espace joueur"}</div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {notifications}
          <form action={signOut}>
            <button
              type="submit"
              aria-label="Se déconnecter"
              title="Se déconnecter"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-line text-muted"
            >
              <svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" />
                <path d="M10 16l-4-4 4-4" />
                <path d="M6 12h10" />
              </svg>
            </button>
          </form>
          {canOrganize ? (
            <Link
              href={isAdmin ? "/accueil" : "/organisation"}
              className="flex h-9 shrink-0 items-center whitespace-nowrap rounded-lg border border-line px-2.5 text-[12.5px] font-semibold text-accent-dark"
            >
              {isAdmin ? "Espace joueur" : "Organisation"}
            </Link>
          ) : null}
        </div>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-white/95 px-1 pb-[calc(6px+env(safe-area-inset-bottom))] pt-1.5 backdrop-blur md:hidden">
        {items.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            aria-current={isActive(item.href) ? "page" : undefined}
            className="flex flex-1 flex-col items-center gap-1 rounded-lg px-0.5 py-1.5 text-[11px] text-muted aria-[current=page]:font-semibold aria-[current=page]:text-accent"
          >
            <Icon name={item.icon} />
            {item.short}
          </Link>
        ))}
      </nav>
    </>
  );
}
