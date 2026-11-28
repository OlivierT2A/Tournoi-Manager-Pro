import { Brand, BrandMark } from "@/components/brand";
import { InstallAppButton } from "@/components/install-app";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { api } from "@/convex/_generated/api";
import { useAuth } from "@/hooks/use-auth";
import { ROLE_LABELS, isAdmin, isManager, initialsOf, roleOf } from "@/lib/account";
import {
  clearPendingProfile,
  readPendingProfile,
} from "@/lib/pending-profile";
import { cn } from "@/lib/utils";
import { useMutation, useQuery } from "convex/react";
import { motion } from "framer-motion";
import {
  Building2,
  ClipboardList,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  SlidersHorizontal,
  Trophy,
  UserRound,
  ScrollText,
  Users,
} from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { NavLink, useNavigate } from "react-router";
import { toast } from "sonner";

type NavItem = {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  end?: boolean;
  /** Accessible aux administrateurs et aux organisateurs de tournois. */
  managerOnly?: boolean;
  /** Réservé aux administrateurs de la plateforme. */
  adminOnly?: boolean;
};

const NAV_ITEMS: NavItem[] = [
  { to: "/dashboard", label: "Vue d'ensemble", icon: LayoutDashboard, end: true },
  { to: "/dashboard/tournois", label: "Tournois", icon: Trophy },
  { to: "/dashboard/matchs", label: "Mes matchs", icon: ClipboardList },
  {
    to: "/dashboard/gymnases",
    label: "Gymnases",
    icon: Building2,
    managerOnly: true,
  },
  {
    to: "/dashboard/utilisateurs",
    label: "Utilisateurs",
    icon: Users,
    managerOnly: true,
  },
  {
    to: "/dashboard/reglages",
    label: "Réglages",
    icon: SlidersHorizontal,
    adminOnly: true,
  },
  {
    to: "/dashboard/journal",
    label: "Journal des actions",
    icon: ScrollText,
    adminOnly: true,
  },
  { to: "/dashboard/profil", label: "Mon profil", icon: UserRound },
];

function navItemsFor(admin: boolean, manager: boolean): NavItem[] {
  return NAV_ITEMS.filter(
    (item) =>
      (!item.adminOnly || admin) && (!item.managerOnly || manager),
  );
}

function SidebarLinks({
  admin,
  manager,
  pendingCount,
  onNavigate,
}: {
  admin: boolean;
  /** Administrateurs et organisateurs de tournois. */
  manager: boolean;
  /** Scores proposés par l'adversaire qui attendent une confirmation. */
  pendingCount: number;
  onNavigate?: () => void;
}) {
  return (
    <nav className="flex flex-col gap-1">
      {navItemsFor(admin, manager).map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          onClick={onNavigate}
          className={({ isActive }) =>
            cn(
              "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
              isActive
                ? "bg-brand-soft text-primary"
                : "text-muted-foreground hover:bg-accent hover:text-foreground",
            )
          }
        >
          <item.icon className="size-4" />
          {item.label}
          {item.to === "/dashboard/matchs" && pendingCount > 0 ? (
            <Badge className="ml-auto bg-highlight text-highlight-foreground">
              {pendingCount}
            </Badge>
          ) : null}
        </NavLink>
      ))}
    </nav>
  );
}

/**
 * Applies the profile typed on the auth page (sign up) once the session is
 * authenticated, otherwise simply syncs the session and makes sure the account
 * has a role.
 */
function useAccountSync() {
  const { user, isAuthenticated, isLoading } = useAuth();
  const syncSession = useMutation(api.accounts.syncSession);
  const updateProfile = useMutation(api.accounts.updateProfile);
  const done = useRef(false);

  useEffect(() => {
    if (isLoading || !isAuthenticated || !user || done.current) return;
    done.current = true;

    const pendingProfile = readPendingProfile();
    const run = async () => {
      try {
        if (pendingProfile) {
          await updateProfile({
            name: pendingProfile.name,
            phone: pendingProfile.phone,
            club: pendingProfile.club,
            licence: pendingProfile.licence,
            level: pendingProfile.level,
            weightEstimate: pendingProfile.weightEstimate,
          });
          clearPendingProfile();
        } else {
          await syncSession();
        }
      } catch (error) {
        console.warn("[accounts] synchronisation impossible", error);
      }
    };
    void run();
  }, [isLoading, isAuthenticated, user, syncSession, updateProfile]);
}

export function DashboardShell({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  useAccountSync();
  // Scores proposés par l'adversaire : ils restent à confirmer jusqu'à ce que
  // le joueur tranche, quel que soit l'écran où il se trouve.
  const myMatches = useQuery(api.matches.mine);
  const pendingCount =
    myMatches?.filter((match) => match.awaitingMyValidation).length ?? 0;

  const admin = isAdmin(user);
  const manager = isManager(user);
  const role = roleOf(user);
  const displayName = user?.name?.trim() || "Membre du club";

  async function handleSignOut() {
    await signOut();
    toast("Vous êtes déconnecté.");
    navigate("/");
  }

  return (
    <div className="min-h-screen bg-background lg:grid lg:grid-cols-[16rem_1fr]">
      <aside className="hidden border-r border-sidebar-border bg-sidebar lg:flex lg:h-screen lg:flex-col lg:justify-between lg:sticky lg:top-0 lg:p-4">
        <div className="flex flex-col gap-6">
          <button
            type="button"
            onClick={() => navigate("/")}
            className="flex cursor-pointer items-center px-1 py-2 text-left"
          >
            <Brand />
          </button>
          <SidebarLinks
            admin={admin}
            manager={manager}
            pendingCount={pendingCount}
          />
        </div>

        <div className="rounded-xl border border-sidebar-border bg-background p-3">
          <p className="truncate text-sm font-medium">{displayName}</p>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {user?.email ?? "Compte invité"}
          </p>
          <Badge
            className={cn(
              "mt-2",
              role === "admin"
                ? "bg-highlight text-highlight-foreground"
                : "bg-brand-soft text-primary",
            )}
          >
            {ROLE_LABELS[role]}
          </Badge>
          <Button
            variant="ghost"
            size="sm"
            className="mt-3 w-full justify-start gap-2 text-muted-foreground"
            onClick={handleSignOut}
          >
            <LogOut className="size-4" />
            Se déconnecter
          </Button>
        </div>
      </aside>

      <div className="flex min-h-screen flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-border bg-background/90 px-4 backdrop-blur lg:px-6">
          <div className="flex items-center gap-2">
            <Sheet>
              <SheetTrigger asChild className="lg:hidden">
                <Button variant="outline" size="icon" aria-label="Ouvrir le menu">
                  <Menu className="size-4" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-72">
                <SheetHeader>
                  <SheetTitle className="text-left">
                    <Brand />
                  </SheetTitle>
                </SheetHeader>
                <div className="px-4">
                  <SidebarLinks
                    admin={admin}
                    manager={manager}
                    pendingCount={pendingCount}
                  />
                </div>
                <div className="mt-6 px-4">
                  <Button
                    variant="outline"
                    className="w-full justify-start gap-2"
                    onClick={handleSignOut}
                  >
                    <LogOut className="size-4" />
                    Se déconnecter
                  </Button>
                </div>
              </SheetContent>
            </Sheet>

          <span className="flex items-center gap-2 lg:hidden">
            <BrandMark className="size-7" />
            <span className="flex flex-col leading-none">
              <span className="font-display text-sm font-bold tracking-tight">
                CBAB
              </span>
              <span className="text-[9px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                Tournament Manager
              </span>
            </span>
          </span>
          </div>

          <div className="flex items-center gap-2">
            <InstallAppButton className="hidden gap-2 sm:inline-flex" />
            <Badge
              className={cn(
                "hidden sm:inline-flex",
                role === "admin"
                  ? "bg-highlight text-highlight-foreground"
                  : "bg-brand-soft text-primary",
              )}
            >
              {ROLE_LABELS[role]}
            </Badge>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  className="rounded-full font-medium"
                  aria-label="Menu du compte"
                >
                  {initialsOf(user)}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="flex flex-col">
                  <span className="truncate">{displayName}</span>
                  <span className="truncate text-xs font-normal text-muted-foreground">
                    {user?.email ?? "Compte invité"}
                  </span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="cursor-pointer"
                  onClick={() => navigate("/")}
                >
                  <Home className="mr-2 size-4" />
                  Page d'accueil
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="cursor-pointer"
                  onClick={() => navigate("/dashboard/profil")}
                >
                  <UserRound className="mr-2 size-4" />
                  Mon profil
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="cursor-pointer text-destructive focus:text-destructive"
                  onClick={handleSignOut}
                >
                  <LogOut className="mr-2 size-4" />
                  Se déconnecter
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <motion.main
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35 }}
          className="flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8"
        >
          <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
            <div>
              <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                {title}
              </h1>
              {description ? (
                <p className="mt-2 text-sm text-muted-foreground">
                  {description}
                </p>
              ) : null}
            </div>
            {children}
          </div>
        </motion.main>
      </div>
    </div>
  );
}
