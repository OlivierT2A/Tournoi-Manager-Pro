import { DashboardShell } from "@/components/dashboard-shell";
import { TournamentFormDialog } from "@/components/tournament-form";
import { RegisterDialog } from "@/components/tournament/register-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useAuth } from "@/hooks/use-auth";
import { formatDate, isAdmin, isManager } from "@/lib/account";
import {
  STATUS_LABELS,
  settingChips,
  type TournamentSettings,
  type TournamentStatus,
} from "@/lib/tournament";
import { cn } from "@/lib/utils";
import { useMutation, useQuery } from "convex/react";
import {
  ArrowRight,
  CalendarDays,
  Check,
  Clock,
  Flag,
  Loader2,
  MapPin,
  Plus,
  Search,
  Trophy,
  Sparkles,
  Users,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";

const STATUS_STYLES: Record<TournamentStatus, string> = {
  draft: "bg-muted text-muted-foreground",
  open: "bg-highlight text-highlight-foreground",
  running: "bg-primary text-primary-foreground",
  finished: "bg-brand-soft text-primary",
};

export default function Tournaments() {
  const { user } = useAuth();
  const admin = isAdmin(user);
  const manager = isManager(user);
  const navigate = useNavigate();
  const tournaments = useQuery(api.tournaments.list, {});
  const myRegistrations = useQuery(api.tournaments.myRegistrations);
  const demoStatus = useQuery(api.seed.demoStatus);
  const installDemo = useMutation(api.seed.demo);
  const [demoBusy, setDemoBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | TournamentStatus>(
    "all",
  );
  const [registerFor, setRegisterFor] = useState<{
    id: Id<"tournaments">;
    settings: TournamentSettings;
  } | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const registeredIds = useMemo(
    () => new Set((myRegistrations ?? []).map((row) => row.tournament._id)),
    [myRegistrations],
  );

  const filtered = useMemo(() => {
    const rows = tournaments ?? [];
    const needle = search.trim().toLowerCase();
    return rows.filter((tournament) => {
      if (statusFilter !== "all" && tournament.status !== statusFilter) {
        return false;
      }
      if (!needle) return true;
      return [tournament.name, tournament.description, tournament.venueName]
        .filter((value): value is string => Boolean(value))
        .some((value) => value.toLowerCase().includes(needle));
    });
  }, [tournaments, search, statusFilter]);

  const openCount =
    tournaments?.filter((tournament) => tournament.status === "open").length ??
    0;

  return (
    <DashboardShell
      title="Tournois"
      description="Les tournois du club : modalités, inscriptions, tableaux et classements."
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Rechercher un tournoi"
              className="pl-9"
            />
          </div>
          <Select
            value={statusFilter}
            onValueChange={(value) =>
              setStatusFilter(value as "all" | TournamentStatus)
            }
          >
            <SelectTrigger className="sm:w-52">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tous les statuts</SelectItem>
              {(Object.keys(STATUS_LABELS) as TournamentStatus[]).map(
                (status) => (
                  <SelectItem key={status} value={status}>
                    {STATUS_LABELS[status]}
                  </SelectItem>
                ),
              )}
            </SelectContent>
          </Select>
        </div>
        {manager ? (
          <Button className="gap-2" onClick={() => setShowCreate(true)}>
            <Plus className="size-4" />
            Nouveau tournoi
          </Button>
        ) : (
          <p className="text-xs text-muted-foreground">
            {openCount} tournoi{openCount > 1 ? "s" : ""} ouvert
            {openCount > 1 ? "s" : ""} aux inscriptions
          </p>
        )}
      </div>

      {tournaments === undefined ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-border bg-card px-4 py-16 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Chargement des tournois…
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card px-4 py-16 text-center">
          <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-brand-soft text-primary">
            <Trophy className="size-5" />
          </span>
          <p className="mt-4 text-sm text-muted-foreground">
            {(tournaments ?? []).length === 0
              ? "Aucun tournoi pour le moment : créez-en un, ou chargez un jeu de démonstration pour voir à quoi ressemblent les tableaux et les classements."
              : "Aucun tournoi ne correspond à votre recherche."}
          </p>
          {manager ? (
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button className="gap-2" onClick={() => setShowCreate(true)}>
                <Plus className="size-4" />
                Créer le premier tournoi
              </Button>
              {admin &&
              (tournaments ?? []).length === 0 &&
              !demoStatus?.installed ? (
                <Button
                  variant="outline"
                  className="gap-2"
                  disabled={demoBusy}
                  onClick={async () => {
                    setDemoBusy(true);
                    try {
                      const result = await installDemo({});
                      toast.success("Données de démonstration installées", {
                        description: `${result.tournaments} tournois, ${result.venues} gymnases et ${result.players} joueurs sont en place.`,
                      });
                    } catch (error) {
                      toast.error("Installation impossible", {
                        description:
                          error instanceof Error ? error.message : undefined,
                      });
                    } finally {
                      setDemoBusy(false);
                    }
                  }}
                >
                  {demoBusy ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Sparkles className="size-4" />
                  )}
                  Charger des données de démonstration
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {filtered.map((tournament) => {
            const registered = registeredIds.has(tournament._id);
            return (
              <article
                key={tournament._id}
                className="flex flex-col rounded-2xl border border-border bg-card p-4 sm:p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold tracking-tight">
                      {tournament.name}
                    </h2>
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1">
                        <CalendarDays className="size-3.5" />
                        {formatDate(tournament.startDate)}
                      </span>
                      <span className="flex items-center gap-1">
                        <MapPin className="size-3.5" />
                        {tournament.venueName
                          ? `${tournament.venueName}${tournament.venueCity ? ` · ${tournament.venueCity}` : ""}`
                          : "Gymnase à définir"}
                      </span>
                      <span className="flex items-center gap-1">
                        <Flag className="size-3.5" />
                        {tournament.club ?? "Club non renseigné"}
                      </span>
                    </p>
                  </div>
                  <Badge className={STATUS_STYLES[tournament.status]}>
                    {STATUS_LABELS[tournament.status]}
                  </Badge>
                </div>

                {tournament.description ? (
                  <p className="mt-3 line-clamp-2 text-sm text-muted-foreground">
                    {tournament.description}
                  </p>
                ) : null}

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {settingChips(tournament.settings)
                    .slice(0, 4)
                    .map((chip) => (
                      <span
                        key={chip}
                        className="rounded-full border border-border bg-background px-2.5 py-0.5 text-[11px] text-muted-foreground"
                      >
                        {chip}
                      </span>
                    ))}
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                  <p className="flex items-center gap-3 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <Users className="size-3.5" />
                      {tournament.confirmedCount} inscrit
                      {tournament.confirmedCount > 1 ? "s" : ""}
                    </span>
                    {tournament.entryCount > 0 ? (
                      <span>
                        {tournament.entryCount} équipe
                        {tournament.entryCount > 1 ? "s" : ""}
                      </span>
                    ) : null}
                    {tournament.pendingCount > 0 ? (
                      <span
                        className={cn(
                          "flex items-center gap-1",
                          tournament.canManage &&
                            "font-medium text-highlight-foreground",
                        )}
                      >
                        <Clock className="size-3.5" />
                        {tournament.pendingCount} à valider
                      </span>
                    ) : null}
                    {tournament.waitlistCount > 0 ? (
                      <span className="text-highlight-foreground">
                        {tournament.waitlistCount} en liste d'attente
                      </span>
                    ) : null}
                  </p>
                  <div className="flex items-center gap-2">
                    {registered ? (
                      <Badge className="bg-brand-soft text-primary">
                        <Check className="size-3" />
                        Inscrit
                      </Badge>
                    ) : tournament.status === "open" ? (
                      <Button
                        size="sm"
                        onClick={() =>
                          setRegisterFor({
                            id: tournament._id,
                            settings: tournament.settings,
                          })
                        }
                      >
                        S'inscrire
                      </Button>
                    ) : null}
                    <Button
                      variant="outline"
                      size="sm"
                      className={cn("gap-1.5")}
                      onClick={() =>
                        navigate(`/dashboard/tournois/${tournament._id}`)
                      }
                    >
                      Ouvrir
                      <ArrowRight className="size-3.5" />
                    </Button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {registerFor ? (
        <RegisterDialog
          tournamentId={registerFor.id}
          settings={registerFor.settings}
          open
          onOpenChange={(open) => {
            if (!open) setRegisterFor(null);
          }}
        />
      ) : null}

      <TournamentFormDialog
        open={showCreate}
        onOpenChange={setShowCreate}
        onSaved={(tournamentId) =>
          navigate(`/dashboard/tournois/${tournamentId}`)
        }
      />
    </DashboardShell>
  );
}
