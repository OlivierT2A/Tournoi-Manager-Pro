import { DashboardShell } from "@/components/dashboard-shell";
import {
  TournamentFormDialog,
  type TournamentFormValues,
} from "@/components/tournament-form";
import { AnnouncementsPanel } from "@/components/tournament/announcements-panel";
import { ChampionshipPanel } from "@/components/tournament/championship-panel";
import { EntriesPanel } from "@/components/tournament/entries-panel";
import { InterclubPanel } from "@/components/tournament/interclub-panel";
import { MatchesPanel } from "@/components/tournament/matches-panel";
import { RegisterDialog } from "@/components/tournament/register-dialog";
import { RegistrationsPanel } from "@/components/tournament/registrations-panel";
import { RoundsPanel } from "@/components/tournament/rounds-panel";
import { StandingsPanel } from "@/components/tournament/standings-panel";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useAuth } from "@/hooks/use-auth";
import { formatDate } from "@/lib/account";
import {
  DISCIPLINE_LABELS,
  FORMAT_HINTS,
  FORMAT_LABELS,
  LEAGUE_DISCIPLINE_LABELS,
  PAIRING_LABELS,
  PAIRS_ROTATION_LABELS,
  REGISTRATION_STATUS_LABELS,
  SCORE_ENTRY_LABELS,
  SCORING_MODE_LABELS,
  STATUS_LABELS,
  TEAM_FORMATION_LABELS,
  describeMatchFormat,
  isLeagueDiscipline,
  normalizeSettings,
  settingChips,
  type LeagueDiscipline,
  type TournamentSettings,
  type TournamentStatus,
} from "@/lib/tournament";
import { disciplineLabel } from "@/lib/badminton";
import { useMutation, useQuery } from "convex/react";
import {
  ArrowLeft,
  BellRing,
  Building2,
  CalendarDays,
  Check,
  ClipboardList,
  Clock,
  Flag,
  GitBranch,
  Loader2,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Settings2,
  ShieldCheck,
  Trash2,
  Trophy,
  UserPlus,
  Users,
} from "lucide-react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { toast } from "sonner";

const STATUS_STYLES: Record<TournamentStatus, string> = {
  draft: "bg-muted text-muted-foreground",
  open: "bg-highlight text-highlight-foreground",
  running: "bg-primary text-primary-foreground",
  finished: "bg-brand-soft text-primary",
};

function InfoTile({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Trophy;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border border-border bg-background p-3">
      <p className="flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
        <Icon className="size-3.5" />
        {label}
      </p>
      <p className="mt-1.5 text-sm font-medium">{value}</p>
    </div>
  );
}

function ModalitiesSummary({ settings }: { settings: TournamentSettings }) {
  return (
    <div className="grid gap-2.5 sm:grid-cols-2">
      <InfoTile
        icon={ClipboardList}
        label="Format"
        value={FORMAT_LABELS[settings.format]}
      />
      <InfoTile
        icon={Users}
        label="Discipline"
        value={DISCIPLINE_LABELS[settings.discipline]}
      />
      {settings.format === "classic" ? (
        <>
          <InfoTile
            icon={GitBranch}
            label="Poules"
            value={
              settings.hasPools
                ? `${settings.poolCount} poule${settings.poolCount > 1 ? "s" : ""} · ${settings.qualifiersPerPool} qualifié${settings.qualifiersPerPool > 1 ? "s" : ""} par poule`
                : "Élimination directe"
            }
          />
          <InfoTile
            icon={Trophy}
            label="Têtes de série"
            value={
              settings.seedingEnabled
                ? `${settings.seedCount} tête${settings.seedCount > 1 ? "s" : ""} de série`
                : "Aucune"
            }
          />
        </>
      ) : settings.format === "timed" ? (
        <>
          <InfoTile
            icon={CalendarDays}
            label="Durée d'un match"
            value={`${settings.matchDurationMinutes} minutes`}
          />
          <InfoTile
            icon={GitBranch}
            label="Rondes prévues"
            value={`${settings.roundCount} ronde${settings.roundCount > 1 ? "s" : ""}`}
          />
          <InfoTile
            icon={Users}
            label="Paires"
            value={PAIRS_ROTATION_LABELS[settings.pairsRotation]}
          />
          <InfoTile
            icon={UserPlus}
            label="Jokers et arrivées"
            value={
              settings.allowJokers
                ? "Joueurs ajoutés entre deux rondes"
                : "Jokers désactivés"
            }
          />
        </>
      ) : settings.format === "championship" ? (
        <>
          <InfoTile
            icon={Trophy}
            label="Tableaux ouverts"
            value={
              (settings.leagueDisciplines ?? [])
                .filter((item): item is LeagueDiscipline =>
                  isLeagueDiscipline(item),
                )
                .map((item) => LEAGUE_DISCIPLINE_LABELS[item])
                .join(" · ") || "Aucun"
            }
          />
          <InfoTile
            icon={Users}
            label="Équipes"
            value="Éphémères : formées puis dissoutes à chaque match"
          />
        </>
      ) : (
        <>
          <InfoTile
            icon={ClipboardList}
            label="Matchs par rencontre"
            value={settings.interclubDisciplines
              .map(disciplineLabel)
              .join(", ")}
          />
          <InfoTile
            icon={Trophy}
            label="Points de rencontre"
            value={`${settings.interclubWin} / ${settings.interclubDraw} / ${settings.interclubLoss} (V / N / D)`}
          />
        </>
      )}
      <InfoTile
        icon={Settings2}
        label="Barème"
        value={SCORING_MODE_LABELS[settings.scoringMode]}
      />
      <InfoTile
        icon={ShieldCheck}
        label="Saisie des scores"
        value={SCORE_ENTRY_LABELS[settings.scoreEntry]}
      />
      {settings.discipline !== "singles" ? (
        <InfoTile
          icon={Users}
          label="Équipes"
          value={`${settings.teamSize} joueurs · ${TEAM_FORMATION_LABELS[settings.teamFormation]}`}
        />
      ) : null}
      {settings.discipline !== "singles" ? (
        <InfoTile
          icon={GitBranch}
          label="Équilibrage des paires"
          value={PAIRING_LABELS[settings.pairingMode]}
        />
      ) : null}
      {settings.format === "classic" ? (
        <InfoTile
          icon={ClipboardList}
          label="Déroulé d'un match"
          value={describeMatchFormat(settings)}
        />
      ) : null}
      <InfoTile
        icon={Building2}
        label="Terrains disponibles"
        value={`${settings.courtCount} terrain${settings.courtCount > 1 ? "s" : ""}`}
      />
      <InfoTile
        icon={Flag}
        label="Inscriptions"
        value={
          settings.registrationApproval
            ? "Validation par l'organisation"
            : "Immédiates"
        }
      />
    </div>
  );
}

export default function TournamentDetail() {
  const { tournamentId } = useParams();
  // Guard against a hand-typed URL: Convex rejects malformed document ids.
  const id =
    tournamentId && /^[a-z0-9]{16,}$/i.test(tournamentId)
      ? (tournamentId as Id<"tournaments">)
      : undefined;
  const navigate = useNavigate();
  const { user } = useAuth();
  const data = useQuery(
    api.tournaments.get,
    id ? { tournamentId: id } : "skip",
  );
  const matches = useQuery(api.matches.list, id ? { tournamentId: id } : "skip");
  const registrations = useQuery(
    api.tournaments.registrations,
    id ? { tournamentId: id } : "skip",
  );
  const entries = useQuery(
    api.tournaments.entries,
    id ? { tournamentId: id } : "skip",
  );
  const setStatus = useMutation(api.tournaments.setStatus);
  const removeTournament = useMutation(api.purge.purgeTournament);
  const cancelOwn = useMutation(api.tournaments.cancelOwnRegistration);
  const [tab, setTab] = useState("apercu");
  const [showEdit, setShowEdit] = useState(false);
  const [showRegister, setShowRegister] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!id) {
    return (
      <DashboardShell title="Tournoi introuvable">
        <p className="text-sm text-muted-foreground">
          Ce tournoi n'existe pas ou a été supprimé.
        </p>
      </DashboardShell>
    );
  }

  if (data === undefined) {
    return (
      <DashboardShell title="Tournoi">
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-border bg-card px-4 py-16 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Chargement du tournoi…
        </div>
      </DashboardShell>
    );
  }

  if (data === null) {
    return (
      <DashboardShell title="Tournoi introuvable">
        <div className="rounded-2xl border border-border bg-card px-4 py-16 text-center">
          <p className="text-sm text-muted-foreground">
            Ce tournoi n'existe plus.
          </p>
          <Button
            className="mt-4 gap-2"
            onClick={() => navigate("/dashboard/tournois")}
          >
            <ArrowLeft className="size-4" />
            Retour aux tournois
          </Button>
        </div>
      </DashboardShell>
    );
  }

  const { tournament, venue, canManage, canScore, myRegistrationStatus } = data;
  const settings = normalizeSettings(tournament.settings);
  const registrationRows = registrations ?? [];
  const entryRows = entries ?? [];

  const formValues: TournamentFormValues = {
    _id: tournament._id,
    name: tournament.name,
    description: tournament.description ?? "",
    club: tournament.club ?? "",
    venueId: tournament.venueId ?? "none",
    startDate: tournament.startDate,
    endDate: tournament.endDate,
    maxParticipants: tournament.maxParticipants,
    status: tournament.status,
    settings,
  };

  async function run(action: () => Promise<unknown>, message: string) {
    setBusy(true);
    try {
      await action();
      toast.success(message);
    } catch (error) {
      toast.error("Action impossible", {
        description:
          error instanceof Error ? error.message : "Réessayez plus tard.",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <DashboardShell
      title={tournament.name}
      description={
        tournament.description ??
        (settings.format === "championship"
          ? FORMAT_LABELS.championship
          : `${FORMAT_LABELS[settings.format]} · ${DISCIPLINE_LABELS[settings.discipline]}`)
      }
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Button
          variant="ghost"
          className="w-fit gap-2"
          onClick={() => navigate("/dashboard/tournois")}
        >
          <ArrowLeft className="size-4" />
          Tous les tournois
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          {tournament.club ? (
            <Badge variant="outline" className="gap-1 bg-background">
              <Flag className="size-3" />
              {tournament.club}
            </Badge>
          ) : null}
          <Badge className={STATUS_STYLES[tournament.status]}>
            {STATUS_LABELS[tournament.status]}
          </Badge>
          {canManage ? (
            <>
              <Select
                value={tournament.status}
                onValueChange={(value) =>
                  run(
                    () =>
                      setStatus({
                        tournamentId: tournament._id,
                        status: value as TournamentStatus,
                      }),
                    "Statut mis à jour",
                  )
                }
              >
                <SelectTrigger size="sm" className="w-48">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(STATUS_LABELS) as TournamentStatus[]).map(
                    (status) => (
                      <SelectItem key={status} value={status}>
                        {STATUS_LABELS[status]}
                      </SelectItem>
                    ),
                  )}
                </SelectContent>
              </Select>
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={() => setShowEdit(true)}
              >
                <Pencil className="size-3.5" />
                Modalités
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-destructive"
                onClick={() => setShowDelete(true)}
              >
                <Trash2 className="size-3.5" />
                Supprimer
              </Button>
            </>
          ) : null}

          {myRegistrationStatus && myRegistrationStatus !== "cancelled" ? (
            <div className="flex items-center gap-2">
              <Badge className="bg-brand-soft text-primary">
                <Check className="size-3" />
                {REGISTRATION_STATUS_LABELS[myRegistrationStatus]}
              </Badge>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() =>
                  run(
                    () => cancelOwn({ tournamentId: tournament._id }),
                    "Inscription annulée",
                  )
                }
              >
                Se désinscrire
              </Button>
            </div>
          ) : tournament.status === "open" ? (
            <Button
              size="sm"
              className="gap-1.5"
              onClick={() => setShowRegister(true)}
            >
              <UserPlus className="size-3.5" />
              S'inscrire
            </Button>
          ) : null}
        </div>
      </div>

      {canManage && data.counts.pending > 0 ? (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-highlight/70 bg-highlight/12 px-4 py-3.5">
          <p className="flex items-center gap-2.5 text-sm text-highlight-foreground">
            <Clock className="size-4 shrink-0" />
            {data.counts.pending} demande
            {data.counts.pending > 1 ? "s" : ""} d'inscription
            {data.counts.pending > 1 ? " attendent" : " attend"} votre
            validation.
          </p>
          <Button size="sm" className="gap-1.5" onClick={() => setTab("inscriptions")}>
            Valider les inscriptions
          </Button>
        </section>
      ) : null}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="w-fit max-w-full overflow-x-auto">
          <TabsTrigger value="apercu">Aperçu</TabsTrigger>
          <TabsTrigger value="inscriptions">
            Inscriptions
            {canManage && data.counts.pending > 0 ? (
              <Badge className="ml-1.5 bg-highlight text-highlight-foreground">
                {data.counts.pending}
              </Badge>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="annonces" className="gap-1.5">
            <BellRing className="size-3.5" />
            Annonces
          </TabsTrigger>
          {settings.format === "championship" ? (
            <TabsTrigger value="championnat" className="gap-1.5">
              <Trophy className="size-3.5" />
              Championnat
            </TabsTrigger>
          ) : (
            <>
              <TabsTrigger value="equipes">Équipes</TabsTrigger>
              <TabsTrigger value="matchs">
                {settings.format === "timed"
                  ? "Rondes et terrains"
                  : settings.format === "interclub"
                    ? "Rencontres"
                    : "Tableaux et matchs"}
              </TabsTrigger>
            </>
          )}
          <TabsTrigger value="classement">Classement</TabsTrigger>
        </TabsList>

        <TabsContent value="apercu" className="mt-4">
          <div className="grid gap-4 lg:grid-cols-[1.3fr_0.7fr]">
            <section className="rounded-2xl border border-border bg-card p-5">
              <h2 className="text-base font-bold tracking-tight">
                Modalités du tournoi
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                {FORMAT_HINTS[settings.format]}
              </p>
              <div className="mt-4">
                <ModalitiesSummary settings={settings} />
              </div>
              <div className="mt-4 flex flex-wrap gap-1.5">
                {settingChips(settings).map((chip) => (
                  <span
                    key={chip}
                    className="rounded-full border border-border bg-background px-2.5 py-0.5 text-[11px] text-muted-foreground"
                  >
                    {chip}
                  </span>
                ))}
              </div>
            </section>

            <div className="flex flex-col gap-4">
              <section className="rounded-2xl border border-border bg-card p-5">
                <h2 className="flex items-center gap-2 text-base font-bold tracking-tight">
                  <Building2 className="size-4 text-primary" />
                  Gymnase
                </h2>
                {venue ? (
                  <div className="mt-3 space-y-2 text-sm text-muted-foreground">
                    <p className="font-medium text-foreground">{venue.name}</p>
                    <p className="flex items-start gap-2">
                      <MapPin className="mt-0.5 size-3.5 shrink-0" />
                      {[venue.address, venue.postalCode, venue.city]
                        .filter(Boolean)
                        .join(", ") || "Adresse non renseignée"}
                    </p>
                    <p className="flex items-center gap-2">
                      <Phone className="size-3.5 shrink-0" />
                      {venue.phone ?? "Téléphone non renseigné"}
                    </p>
                    <p className="flex items-center gap-2">
                      <Mail className="size-3.5 shrink-0" />
                      {venue.email ?? "E-mail non renseigné"}
                    </p>
                    {venue.notes ? (
                      <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs leading-5">
                        {venue.notes}
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-muted-foreground">
                    Aucun gymnase associé pour l'instant.
                  </p>
                )}
              </section>

              <section className="rounded-2xl border border-border bg-card p-5">
                <h2 className="flex items-center gap-2 text-base font-bold tracking-tight">
                  <CalendarDays className="size-4 text-primary" />
                  Inscriptions
                </h2>
                <dl className="mt-3 space-y-2 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted-foreground">Joueurs confirmés</dt>
                    <dd className="font-semibold">{data.counts.confirmed}</dd>
                  </div>
                  {data.counts.pending > 0 ? (
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground">
                        Demandes en attente
                      </dt>
                      <dd className="font-semibold text-highlight-foreground">
                        {data.counts.pending}
                      </dd>
                    </div>
                  ) : null}
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted-foreground">Liste d'attente</dt>
                    <dd className="font-semibold">{data.counts.waitlist}</dd>
                  </div>
                  {settings.format === "championship" ? (
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground">Tableaux ouverts</dt>
                      <dd className="font-semibold">
                        {(settings.leagueDisciplines ?? [])
                          .filter((item) => isLeagueDiscipline(item))
                          .map(
                            (item) =>
                              LEAGUE_DISCIPLINE_LABELS[
                                item as LeagueDiscipline
                              ],
                          )
                          .join(" · ") || "Aucun"}
                      </dd>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground">
                        Équipes engagées
                      </dt>
                      <dd className="font-semibold">{entries?.length ?? 0}</dd>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted-foreground">Date</dt>
                    <dd className="font-semibold">
                      {formatDate(tournament.startDate)}
                    </dd>
                  </div>
                  {tournament.maxParticipants ? (
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground">Places</dt>
                      <dd className="font-semibold">
                        {data.counts.confirmed}/{tournament.maxParticipants}
                      </dd>
                    </div>
                  ) : null}
                </dl>
                {canScore || settings.scoreEntry === "players" ? (
                  <p className="mt-4 rounded-lg border border-border bg-muted/60 px-3 py-2 text-xs leading-5 text-muted-foreground">
                    {canScore
                      ? canManage
                        ? settings.scoreEntry === "players"
                          ? "Vous pouvez saisir ou corriger tous les scores, et valider ceux proposés par les joueurs."
                          : "Vous pouvez saisir ou corriger tous les scores de ce tournoi."
                        : "Vous pouvez saisir les scores des matchs qui vous sont assignés."
                      : "Les joueurs saisissent le score de leurs matchs depuis leur téléphone : il est validé par l'équipe adverse."}
                  </p>
                ) : null}
              </section>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="inscriptions" className="mt-4">
          <RegistrationsPanel
            tournamentId={tournament._id}
            settings={settings}
            canManage={canManage}
            viewerUserId={user?._id ?? null}
          />
        </TabsContent>

        <TabsContent value="annonces" className="mt-4">
          <AnnouncementsPanel
            tournamentId={tournament._id}
            tournamentName={tournament.name}
            canManage={canManage}
            participantCount={data.counts.confirmed}
          />
        </TabsContent>

        {settings.format === "championship" ? (
          <TabsContent value="championnat" className="mt-4">
            <ChampionshipPanel
              tournamentId={tournament._id}
              settings={settings}
              canManage={canManage}
              matches={matches ?? []}
            />
          </TabsContent>
        ) : null}

        <TabsContent value="equipes" className="mt-4">
          <EntriesPanel
            tournamentId={tournament._id}
            settings={settings}
            canManage={canManage}
            structureGenerated={tournament.structureGenerated}
            registrations={registrationRows}
          />
        </TabsContent>

        <TabsContent value="matchs" className="mt-4">
          {settings.format === "timed" ? (
            <RoundsPanel
              tournamentId={tournament._id}
              settings={settings}
              canScore={canScore}
              canManage={canManage}
              matches={matches ?? []}
              entries={entryRows}
            />
          ) : settings.format === "interclub" ? (
            <InterclubPanel
              tournamentId={tournament._id}
              settings={settings}
              canScore={canScore}
              canManage={canManage}
              matches={matches ?? []}
              entries={entryRows}
            />
          ) : (
            <MatchesPanel
              tournamentId={tournament._id}
              settings={settings}
              canScore={canScore}
              canManage={canManage}
              structureGenerated={tournament.structureGenerated}
              matches={matches ?? []}
              entryCount={entryRows.length}
            />
          )}
        </TabsContent>

        <TabsContent value="classement" className="mt-4">
          <StandingsPanel
            tournamentId={tournament._id}
            settings={settings}
            key={tournament._id}
          />
        </TabsContent>
      </Tabs>

      <TournamentFormDialog
        open={showEdit}
        onOpenChange={setShowEdit}
        initial={formValues}
      />

      <RegisterDialog
        tournamentId={tournament._id}
        settings={settings}
        open={showRegister}
        onOpenChange={setShowRegister}
      />

      <AlertDialog open={showDelete} onOpenChange={setShowDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer ce tournoi ?</AlertDialogTitle>
            <AlertDialogDescription>
              Les inscriptions, les équipes, tous les matchs et les
              notifications de «{" "}
              {tournament.name} » seront définitivement supprimés.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white"
              onClick={async () => {
                try {
                  await removeTournament({ tournamentId: tournament._id });
                  toast.success("Tournoi supprimé");
                  navigate("/dashboard/tournois");
                } catch (error) {
                  toast.error("Suppression impossible", {
                    description:
                      error instanceof Error ? error.message : undefined,
                  });
                }
              }}
            >
              Supprimer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DashboardShell>
  );
}
