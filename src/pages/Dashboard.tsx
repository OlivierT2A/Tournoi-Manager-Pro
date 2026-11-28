import { DashboardShell } from "@/components/dashboard-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import { useAuth } from "@/hooks/use-auth";
import {
  ROLE_LABELS,
  SOURCE_LABELS,
  formatDate,
  initialsOf,
  isAdmin,
  isManager,
  roleOf,
  type Role,
} from "@/lib/account";
import {
  DISCIPLINE_LABELS,
  FALLBACK_LEVEL_GRID,
  FORMAT_LABELS,
  REGISTRATION_STATUS_LABELS,
  STATUS_LABELS,
  type TournamentStatus,
} from "@/lib/tournament";
import { effectiveWeight, formatWeight } from "@/lib/badminton";
import { useQuery } from "convex/react";
import {
  ArrowRight,
  Building2,
  CalendarDays,
  Check,
  Clock,
  Download,
  GitBranch,
  Megaphone,
  ShieldCheck,
  SlidersHorizontal,
  Trophy,
  UserRound,
  Users,
} from "lucide-react";
import { useNavigate } from "react-router";

const PRIVILEGES: Record<Role, string[]> = {
  admin: [
    "Créer les tournois de tous les clubs et fixer leurs modalités",
    "Gérer les gymnases, les équipes, les tableaux et tous les comptes",
    "Créer les comptes joueurs et attribuer tous les rôles",
    "Régler la grille des classements et consulter le journal des actions",
  ],
  organizer: [
    "Créer et piloter les tournois de votre club",
    "Valider les inscriptions, composer les équipes et générer les tableaux",
    "Créer des profils joueurs, pour votre club ou un autre",
    "Prévenir les joueurs engagés par annonce, dans l'application et par e-mail",
  ],
  referee: [
    "Saisir les scores des matchs qui vous sont confiés",
    "Lancer les matchs sur les terrains libres, en respectant les retards",
    "Accueillir les joueurs qui arrivent au gymnase",
    "Suivre le classement en direct",
  ],
  user: [
    "Vous inscrire aux tournois ouverts",
    "Suivre vos rondes, vos matchs et les terrains attribués",
    "Consulter le classement et vos résultats",
    "Tenir à jour votre classement et votre niveau estimé",
  ],
};

function StatTile({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: typeof Trophy;
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-center gap-2 text-muted-foreground">
        <Icon className="size-4" />
        <span className="text-xs font-medium tracking-wide uppercase">
          {label}
        </span>
      </div>
      <p className="mt-2 truncate text-sm font-semibold">{value}</p>
      {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

const STATUS_STYLES: Record<TournamentStatus, string> = {
  draft: "bg-muted text-muted-foreground",
  open: "bg-highlight text-highlight-foreground",
  running: "bg-primary text-primary-foreground",
  finished: "bg-brand-soft text-primary",
};

export default function Dashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const role = roleOf(user);
  const admin = isAdmin(user);
  const manager = isManager(user);
  const tournaments = useQuery(api.tournaments.list, {});
  const myRegistrations = useQuery(api.tournaments.myRegistrations);
  const registry = useQuery(api.accounts.listUsers);
  const gridQuery = useQuery(api.settings.levelGrid);
  const myMatches = useQuery(api.matches.mine);
  const pendingCount =
    myMatches?.filter((match) => match.awaitingMyValidation).length ?? 0;
  // Inscriptions à valider sur les tournois que le lecteur gère.
  const pendingRegistrations = useQuery(api.tournaments.pendingRegistrations);
  const pendingTotal =
    pendingRegistrations?.reduce((total, row) => total + row.count, 0) ?? 0;
  const announcements = useQuery(api.notifications.mine);
  const unreadAnnouncements = (announcements ?? []).filter(
    (announcement) => !announcement.readByMe,
  );

  const displayName = user?.name?.trim();
  const isExternal = user?.source === "external";
  const grid = gridQuery?.grid ?? FALLBACK_LEVEL_GRID;
  const weight = effectiveWeight(user, grid);
  const openTournaments =
    tournaments?.filter(
      (tournament) =>
        tournament.status === "open" || tournament.status === "running",
    ) ?? [];

  return (
    <DashboardShell
      title={`Bonjour${displayName ? `, ${displayName}` : ""}`}
      description="Votre espace CBAB Tournament Manager : compte, tournois et privilèges."
    >
      <section className="relative overflow-hidden rounded-2xl border border-border bg-brand-soft/60 p-5 sm:p-6">
        <div className="bg-grid-blue pointer-events-none absolute inset-0 opacity-40" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-4">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary font-display text-sm font-bold text-primary-foreground">
              {initialsOf(user)}
            </span>
            <div>
              <p className="text-sm text-muted-foreground">
                {user?.email ?? "Compte invité"}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Badge
                  className={
                    role === "admin"
                      ? "bg-highlight text-highlight-foreground"
                      : "bg-primary text-primary-foreground"
                  }
                >
                  <ShieldCheck className="size-3" />
                  {ROLE_LABELS[role]}
                </Badge>
                <Badge variant="outline" className="gap-1 bg-background">
                  {isExternal ? (
                    <Download className="size-3" />
                  ) : (
                    <UserRound className="size-3" />
                  )}
                  {SOURCE_LABELS[user?.source ?? "local"]}
                </Badge>
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button className="gap-2" onClick={() => navigate("/dashboard/tournois")}>
              <Trophy className="size-4" />
              Voir les tournois
            </Button>
            <Button
              variant="outline"
              className="gap-2 bg-background"
              onClick={() => navigate("/dashboard/profil")}
            >
              <UserRound className="size-4" />
              Mon profil
            </Button>
          </div>
        </div>
      </section>

      {pendingCount > 0 ? (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-highlight/70 bg-highlight/12 px-4 py-3.5">
          <p className="flex items-center gap-2.5 text-sm text-highlight-foreground">
            <ShieldCheck className="size-4 shrink-0" />
            {pendingCount} score{pendingCount > 1 ? "s" : ""} proposé
            {pendingCount > 1 ? "s" : ""} par l'adversaire attend
            {pendingCount > 1 ? "ent" : ""} votre confirmation.
          </p>
          <Button
            size="sm"
            className="gap-1.5"
            onClick={() => navigate("/dashboard/matchs")}
          >
            Valider mes scores
            <ArrowRight className="size-3.5" />
          </Button>
        </section>
      ) : null}

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          icon={ShieldCheck}
          label="Rôle"
          value={ROLE_LABELS[role]}
          hint={
            role === "admin"
              ? "Gestion complète de la plateforme"
              : role === "organizer"
                ? `Tournois de ${user?.club?.trim() || "votre club"}`
                : role === "referee"
                  ? "Arbitrage et saisie des scores"
                  : "Accès joueur"
          }
        />
        <StatTile
          icon={Trophy}
          label="Tournois en cours"
          value={String(openTournaments.length)}
          hint={`${tournaments?.length ?? 0} au total`}
        />
        <StatTile
          icon={GitBranch}
          label="Mes inscriptions"
          value={String(myRegistrations?.length ?? 0)}
          hint="Tournois où vous êtes engagé"
        />
        <StatTile
          icon={Building2}
          label="Mon poids de jeu"
          value={formatWeight(weight)}
          hint={
            user?.level
              ? `Classement ${user.level}`
              : user?.weightEstimate
                ? "Depuis votre niveau estimé"
                : "Renseignez votre classement"
          }
        />
      </section>

      {manager && (pendingTotal > 0 || unreadAnnouncements.length > 0) ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {pendingTotal > 0 ? (
            <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-highlight/70 bg-highlight/12 px-4 py-3.5 lg:col-span-2">
              <p className="flex items-center gap-2.5 text-sm text-highlight-foreground">
                <Clock className="size-4 shrink-0" />
                {pendingTotal} demande{pendingTotal > 1 ? "s" : ""} d'inscription
                {pendingTotal > 1 ? " attendent" : " attend"} votre validation
                {pendingRegistrations && pendingRegistrations.length > 1
                  ? ` sur ${pendingRegistrations.length} tournois`
                  : ""}
                .
              </p>
              <Button
                size="sm"
                className="gap-1.5"
                onClick={() => navigate("/dashboard/tournois")}
              >
                Ouvrir les tournois
                <ArrowRight className="size-3.5" />
              </Button>
            </section>
          ) : null}
        </div>
      ) : null}

      {unreadAnnouncements.length > 0 ? (
        <section className="rounded-2xl border border-border bg-card p-5">
          <h2 className="flex items-center gap-2 text-base font-bold tracking-tight">
            <Megaphone className="size-4 text-primary" />
            Annonces de vos tournois
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Messages de l'organisation aux joueurs engagés.
          </p>
          <ul className="mt-4 space-y-3">
            {unreadAnnouncements.slice(0, 3).map((announcement) => (
              <li key={announcement._id}>
                <button
                  type="button"
                  onClick={() =>
                    navigate(`/dashboard/tournois/${announcement.tournamentId}`)
                  }
                  className="w-full cursor-pointer rounded-xl border border-highlight/60 bg-highlight/10 px-3 py-2.5 text-left transition-colors hover:bg-highlight/20"
                >
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    {announcement.title}
                    <Badge className="bg-highlight text-highlight-foreground">
                      Nouveau
                    </Badge>
                  </span>
                  <span className="mt-1 block line-clamp-2 text-xs leading-5 whitespace-pre-line text-muted-foreground">
                    {announcement.body}
                  </span>
                  <span className="mt-1 block text-[11px] text-muted-foreground">
                    {announcement.tournamentName} · {announcement.authorName}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-border bg-card p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-base font-bold tracking-tight">
              <Trophy className="size-4 text-primary" />
              Tournois du club
            </h2>
            <Button
              variant="ghost"
              size="sm"
              className="gap-1.5"
              onClick={() => navigate("/dashboard/tournois")}
            >
              Tout voir
              <ArrowRight className="size-3.5" />
            </Button>
          </div>

          {tournaments === undefined ? (
            <p className="mt-4 text-sm text-muted-foreground">Chargement…</p>
          ) : openTournaments.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">
              {admin
                ? "Aucun tournoi ouvert. Créez le prochain depuis l'onglet Tournois."
                : "Aucun tournoi ouvert aux inscriptions pour le moment."}
            </p>
          ) : (
            <ul className="mt-4 space-y-2">
              {openTournaments.slice(0, 4).map((tournament) => (
                <li key={tournament._id}>
                  <button
                    type="button"
                    onClick={() =>
                      navigate(`/dashboard/tournois/${tournament._id}`)
                    }
                    className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-border px-3 py-2.5 text-left transition-colors hover:bg-accent"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">
                        {tournament.name}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {tournament.settings.format === "championship"
                          ? `${FORMAT_LABELS.championship} · tableaux simple et double`
                          : `${FORMAT_LABELS[tournament.settings.format]} · ${DISCIPLINE_LABELS[tournament.settings.discipline]}`}
                        {tournament.venueName
                          ? ` · ${tournament.venueName}`
                          : ""}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="hidden items-center gap-1 text-xs text-muted-foreground sm:flex">
                        <Users className="size-3.5" />
                        {tournament.confirmedCount}
                      </span>
                      <Badge className={STATUS_STYLES[tournament.status]}>
                        {STATUS_LABELS[tournament.status]}
                      </Badge>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-2xl border border-border bg-card p-5">
          <h2 className="flex items-center gap-2 text-base font-bold tracking-tight">
            <CalendarDays className="size-4 text-primary" />
            Mes inscriptions
          </h2>
          {myRegistrations === undefined ? (
            <p className="mt-4 text-sm text-muted-foreground">Chargement…</p>
          ) : myRegistrations.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">
              Vous n'êtes inscrit à aucun tournoi. Ouvrez la liste des tournois
              pour rejoindre le prochain.
            </p>
          ) : (
            <ul className="mt-4 space-y-2">
              {myRegistrations.map((registration) => (
                <li key={registration.registrationId}>
                  <button
                    type="button"
                    onClick={() =>
                      navigate(
                        `/dashboard/tournois/${registration.tournament._id}`,
                      )
                    }
                    className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-border px-3 py-2.5 text-left transition-colors hover:bg-accent"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">
                        {registration.tournament.name}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {formatDate(registration.tournament.startDate)}
                        {registration.isSeed ? " · tête de série" : ""}
                        {registration.federalRanking
                          ? ` · ${registration.federalRanking}`
                          : ""}
                      </span>
                    </span>
                    <Badge className="shrink-0 bg-brand-soft text-primary">
                      <Check className="size-3" />
                      {REGISTRATION_STATUS_LABELS[registration.status]}
                    </Badge>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
        <section className="rounded-2xl border border-border bg-card p-5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-primary" />
            <h2 className="text-base font-bold tracking-tight">
              Vos privilèges
            </h2>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Les droits accordés par votre rôle {ROLE_LABELS[role].toLowerCase()}.
          </p>
          <ul className="mt-4 space-y-3">
            {PRIVILEGES[role].map((privilege) => (
              <li key={privilege} className="flex items-start gap-2.5 text-sm">
                <Check className="mt-0.5 size-4 shrink-0 text-primary" />
                <span className="text-muted-foreground">{privilege}</span>
              </li>
            ))}
          </ul>
        </section>

        {manager ? (
          <section className="rounded-2xl border border-border bg-card p-5">
            <h2 className="flex items-center gap-2 text-base font-bold tracking-tight">
              <Users className="size-4 text-primary" />
              Registre des utilisateurs
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Un coup d'œil sur votre référentiel d'utilisateurs.
            </p>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Comptes enregistrés</dt>
                <dd className="font-semibold">{registry?.length ?? "—"}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Arbitres</dt>
                <dd className="font-semibold">
                  {registry
                    ? registry.filter((item) => item.role === "referee").length
                    : "—"}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Organisateurs</dt>
                <dd className="font-semibold">
                  {registry
                    ? registry.filter((item) => item.role === "organizer")
                        .length
                    : "—"}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Comptes locaux</dt>
                <dd className="font-semibold">
                  {registry
                    ? registry.filter((item) => item.source === "local").length
                    : "—"}
                </dd>
              </div>
            </dl>
            <div className="mt-5 flex flex-col gap-2">
              <Button
                variant="outline"
                className="w-full gap-2"
                onClick={() => navigate("/dashboard/utilisateurs")}
              >
                <UserRound className="size-4" />
                Comptes, joueurs et rôles
                <ArrowRight className="size-4" />
              </Button>
              <Button
                variant="outline"
                className="w-full gap-2"
                onClick={() => navigate("/dashboard/gymnases")}
              >
                <Building2 className="size-4" />
                Gérer les gymnases
              </Button>
              {admin ? (
                <Button
                  variant="outline"
                  className="w-full gap-2"
                  onClick={() => navigate("/dashboard/reglages")}
                >
                  <SlidersHorizontal className="size-4" />
                  Grille des classements
                </Button>
              ) : null}
            </div>
          </section>
        ) : (
          <section className="rounded-2xl border border-border bg-card p-5">
            <h2 className="text-base font-bold tracking-tight">
              Votre place dans le registre
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Le référentiel complet des utilisateurs est réservé aux
              administrateurs et aux organisateurs de tournois.
            </p>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Origine du compte</dt>
                <dd className="font-semibold">
                  {isExternal ? "Référentiel central" : "Compte local"}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Membre depuis</dt>
                <dd className="font-semibold">
                  {formatDate(user?._creationTime)}
                </dd>
              </div>
            </dl>
            <p className="mt-5 rounded-xl border border-border bg-muted/60 px-3 py-2.5 text-xs leading-5 text-muted-foreground">
              Un administrateur peut vous confier le rôle d'arbitre pour saisir
              les scores des matchs, ou celui d'organisateur de tournois pour
              piloter ceux de votre club. Un référentiel d'identité unique
              remplacera plus tard votre compte local.
            </p>
          </section>
        )}
      </div>
    </DashboardShell>
  );
}
