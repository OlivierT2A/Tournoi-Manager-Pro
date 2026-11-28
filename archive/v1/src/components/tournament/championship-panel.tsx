import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  LEAGUE_DISCIPLINE_LABELS,
  LEAGUE_STATUS_LABELS,
  type LeagueDiscipline,
  type MatchRow,
  type TournamentSettings,
} from "@/lib/tournament";
import { cn } from "@/lib/utils";
import { useMutation, useQuery } from "convex/react";
import {
  Check,
  ClipboardList,
  Handshake,
  Loader2,
  ShieldCheck,
  Swords,
  Trophy,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

/**
 * Mode championnat.
 *
 * Le tournoi se joue au fil de l'eau : on forme une équipe éphémère (seul en
 * simple, à deux en double, sans distinction de sexe), on défie une équipe déjà
 * formée, l'autre accepte, le score est saisi par un joueur puis validé par
 * l'équipe adverse. Le classement se met à jour, l'équipe est dissoute, et on
 * recommence.
 *
 * L'organisation (arbitre, organisateur, administrateur) conduit le championnat
 * avec les mêmes gestes, sans être elle-même inscrite : elle forme une équipe
 * pour un joueur, crée un match entre deux équipes en attente, ou tranche un
 * score.
 */

type TeamRow = {
  entryId: Id<"entries">;
  discipline: LeagueDiscipline;
  name: string;
  status: "waiting" | "challenged" | "playing";
  memberIds: Id<"registrations">[];
  memberNames: string[];
  createdBy: Id<"users"> | null;
  mine: boolean;
  createdAt: number;
};

const STATUS_STYLES: Record<TeamRow["status"], string> = {
  waiting: "bg-highlight text-highlight-foreground",
  challenged: "bg-primary text-primary-foreground",
  playing: "bg-brand-soft text-primary",
};

/** Saisie du score d'un match de championnat : validée par l'équipe adverse. */
function LeagueScoreDialog({
  match,
  onOpenChange,
}: {
  match: MatchRow;
  onOpenChange: (open: boolean) => void;
}) {
  const submitResult = useMutation(api.matches.submitResult);
  const [scoreA, setScoreA] = useState(
    match.scoreA ?? match.pendingScoreA ?? 0,
  );
  const [scoreB, setScoreB] = useState(
    match.scoreB ?? match.pendingScoreB ?? 0,
  );
  const [busy, setBusy] = useState(false);

  const labelA = `${match.entryAName ?? "Équipe A"}${match.mySide === "A" ? " (vous)" : ""}`;
  const labelB = `${match.entryBName ?? "Équipe B"}${match.mySide === "B" ? " (vous)" : ""}`;

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await submitResult({ matchId: match._id, scoreA, scoreB });
      if (result.status === "pending") {
        toast.info("Score transmis", {
          description:
            "Il comptera dès que l'équipe adverse l'aura confirmé.",
        });
      } else {
        toast.success("Score enregistré", {
          description: "Le classement du championnat est à jour.",
        });
      }
      onOpenChange(false);
    } catch (error) {
      toast.error("Score refusé", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Match du championnat</DialogTitle>
          <DialogDescription>
            Saisissez le score, puis celui de l'adversaire. Le résultat ne compte
            qu'une fois confirmé par l'équipe d'en face.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium">{labelA}</Label>
              <Input
                type="number"
                min={0}
                value={scoreA}
                onChange={(event) => setScoreA(Number(event.target.value) || 0)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium">{labelB}</Label>
              <Input
                type="number"
                min={0}
                value={scoreB}
                onChange={(event) => setScoreB(Number(event.target.value) || 0)}
              />
            </div>
          </div>

          <p className="flex items-start gap-2 rounded-lg border border-border bg-muted/60 px-3 py-2.5 text-xs leading-5 text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
            Si l'adversaire annonce le même score, le match est validé
            immédiatement. Sinon il le confirme depuis son téléphone, ou
            l'organisation tranche.
          </p>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => onOpenChange(false)}
            >
              Annuler
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              Transmettre le score
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Un match du championnat, avec la saisie et la validation du score. */
function LeagueMatchCard({
  match,
  canManage,
}: {
  match: MatchRow;
  canManage: boolean;
}) {
  const confirmResult = useMutation(api.matches.confirmResult);
  const rejectResult = useMutation(api.matches.rejectResult);
  const [busy, setBusy] = useState(false);
  const [entering, setEntering] = useState(false);

  async function run(action: () => Promise<unknown>, message: string) {
    setBusy(true);
    try {
      await action();
      toast.success(message);
    } catch (error) {
      toast.error("Action impossible", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  }

  const finished = match.status === "finished";
  const awaitingMyValidation =
    match.pendingSide !== null &&
    match.mySide !== null &&
    match.pendingSide !== match.mySide;
  const iProposed =
    match.pendingSide !== null &&
    match.mySide !== null &&
    match.pendingSide === match.mySide;
  const myWin =
    finished &&
    match.mySide !== null &&
    match.winner !== null &&
    match.winner === (match.mySide === "A" ? match.entryA : match.entryB);

  return (
    <div
      className={cn(
        "rounded-2xl border bg-card p-4",
        awaitingMyValidation ? "border-highlight" : "border-border",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">
            {match.entryAName ?? "Équipe A"}
          </p>
          <p className="truncate text-sm text-muted-foreground">
            {match.entryBName ?? "Équipe B"}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="font-display text-lg font-bold">
            {finished ? `${match.scoreA ?? 0} – ${match.scoreB ?? 0}` : "—"}
          </p>
          <Badge
            variant="outline"
            className="mt-1 bg-background text-[10px] font-normal"
          >
            {finished
              ? myWin
                ? "Victoire"
                : "Terminé"
              : match.pendingSide
                ? "Validation en attente"
                : "À jouer"}
          </Badge>
        </div>
      </div>

      {finished ? null : (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
          {awaitingMyValidation ? (
            <>
              <span className="text-xs text-muted-foreground">
                {match.pendingByName ?? "L'adversaire"} annonce{" "}
                <strong className="text-foreground">
                  {match.pendingScoreA} – {match.pendingScoreB}
                </strong>
              </span>
              <Button
                size="sm"
                className="gap-1.5"
                disabled={busy}
                onClick={() =>
                  run(
                    () => confirmResult({ matchId: match._id }),
                    "Score validé, classement à jour",
                  )
                }
              >
                <Check className="size-3.5" />
                Valider
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5"
                disabled={busy}
                onClick={() =>
                  run(
                    () => rejectResult({ matchId: match._id }),
                    "Score refusé",
                  )
                }
              >
                <X className="size-3.5" />
                Refuser
              </Button>
            </>
          ) : iProposed ? (
            <>
              <span className="text-xs text-muted-foreground">
                Score transmis ({match.pendingScoreA} – {match.pendingScoreB}),
                en attente de l'équipe adverse.
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => setEntering(true)}
              >
                Corriger
              </Button>
            </>
          ) : match.mySide !== null || canManage ? (
            <Button
              size="sm"
              disabled={busy}
              onClick={() => setEntering(true)}
            >
              Saisir le score
            </Button>
          ) : null}
        </div>
      )}

      {entering ? (
        <LeagueScoreDialog match={match} onOpenChange={setEntering} />
      ) : null}
    </div>
  );
}

/** Défi d'une équipe en attente, avec un message facultatif. */
function ChallengeDialog({
  challengerEntryId,
  opponent,
  onOpenChange,
}: {
  challengerEntryId: Id<"entries">;
  opponent: { entryId: Id<"entries">; name: string };
  onOpenChange: (open: boolean) => void;
}) {
  const challenge = useMutation(api.league.challenge);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    try {
      await challenge({
        challengerEntryId,
        opponentEntryId: opponent.entryId,
        message: message.trim() || undefined,
      });
      toast.success("Défi envoyé", {
        description: `${opponent.name} doit maintenant l'accepter.`,
      });
      onOpenChange(false);
    } catch (error) {
      toast.error("Défi impossible", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Défier {opponent.name}</DialogTitle>
          <DialogDescription>
            {opponent.name} doit accepter pour que le match soit créé. Libérez le
            terrain une fois le défi lancé.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label className="text-xs font-medium">
              Message (facultatif)
            </Label>
            <Input
              value={message}
              maxLength={120}
              placeholder="On vous attend au terrain 2 !"
              onChange={(event) => setMessage(event.target.value)}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => onOpenChange(false)}
            >
              Annuler
            </Button>
            <Button type="submit" className="gap-1.5" disabled={busy}>
              {busy ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Swords className="size-4" />
              )}
              Lancer le défi
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ChampionshipPanel({
  tournamentId,
  settings,
  canManage,
  matches,
}: {
  tournamentId: Id<"tournaments">;
  settings: TournamentSettings;
  canManage: boolean;
  matches: MatchRow[];
}) {
  const board = useQuery(api.league.board, { tournamentId });
  const formTeam = useMutation(api.league.formTeam);
  const cancelTeam = useMutation(api.league.cancelTeam);
  const respondChallenge = useMutation(api.league.respondChallenge);
  const cancelChallenge = useMutation(api.league.cancelChallenge);
  const createLeagueMatch = useMutation(api.league.createLeagueMatch);

  const [ladder, setLadder] = useState<LeagueDiscipline | null>(null);
  const [partner, setPartner] = useState<string>("");
  const [staffPlayer, setStaffPlayer] = useState<string>("");
  const [staffPartner, setStaffPartner] = useState<string>("");
  const [matchTeamA, setMatchTeamA] = useState<string>("");
  const [matchTeamB, setMatchTeamB] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [challengeTarget, setChallengeTarget] = useState<{
    entryId: Id<"entries">;
    name: string;
  } | null>(null);

  async function run(action: () => Promise<unknown>, message: string) {
    setBusy(true);
    try {
      await action();
      toast.success(message);
    } catch (error) {
      toast.error("Action impossible", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  }

  if (board === undefined) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-2xl border border-border bg-card px-4 py-14 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        Chargement du championnat…
      </div>
    );
  }

  if (board === null) {
    return (
      <div className="rounded-2xl border border-border bg-card px-4 py-14 text-center text-sm text-muted-foreground">
        Championnat indisponible : ce tournoi n'existe plus.
      </div>
    );
  }

  const disciplines = board.disciplines;
  const active: LeagueDiscipline =
    ladder && disciplines.includes(ladder) ? ladder : disciplines[0];

  if (!active) {
    return (
      <div className="rounded-2xl border border-border bg-card px-4 py-14 text-center text-sm text-muted-foreground">
        Aucun tableau n'est ouvert dans ce championnat. Demandez à
        l'organisation d'en activer un.
      </div>
    );
  }

  /** L'organisation conduit le championnat même sans être inscrite comme joueur. */
  const staff = canManage || board.canDrive;
  const isDoubles = active === "doubles";

  const myTeam =
    board.teams.find((team) => team.discipline === active && team.mine) ?? null;
  const waitingAll = board.teams.filter(
    (team) => team.discipline === active && team.status === "waiting",
  );
  const waiting = waitingAll.filter((team) => !team.mine);
  const incoming = board.challenges.filter(
    (item) => item.discipline === active && item.myRole === "opponent",
  );
  const outgoing = board.challenges.filter(
    (item) => item.discipline === active && item.myRole === "challenger",
  );
  const busyPlayers = new Set(
    board.teams
      .filter((team) => team.discipline === active)
      .flatMap((team) => team.memberIds),
  );
  const partners = board.players.filter(
    (player) =>
      player.registrationId !== board.myRegistrationId &&
      !busyPlayers.has(player.registrationId),
  );
  const staffPlayers = board.players.filter(
    (player) => !busyPlayers.has(player.registrationId),
  );
  const staffPartners = staffPlayers.filter(
    (player) => player.registrationId !== staffPlayer,
  );
  const ladderMatches = matches
    .filter(
      (match) => match.phase === "league" && match.discipline === active,
    )
    .sort((a, b) => b.order - a.order);

  const canChallenge = myTeam !== null && myTeam.status === "waiting";

  async function handleFormTeam() {
    if (isDoubles && !partner) {
      toast.error("Choisissez d'abord votre partenaire.");
      return;
    }
    await run(
      () =>
        formTeam({
          tournamentId,
          discipline: active,
          partnerRegistrationId: isDoubles
            ? (partner as Id<"registrations">)
            : undefined,
        }),
      "Équipe formée : défiez une équipe de la liste.",
    );
    setPartner("");
  }

  async function handleStaffFormTeam() {
    if (!staffPlayer) {
      toast.error("Choisissez le joueur dont vous formez l'équipe.");
      return;
    }
    if (isDoubles && !staffPartner) {
      toast.error("Choisissez son partenaire.");
      return;
    }
    await run(
      () =>
        formTeam({
          tournamentId,
          discipline: active,
          playerRegistrationId: staffPlayer as Id<"registrations">,
          partnerRegistrationId: isDoubles
            ? (staffPartner as Id<"registrations">)
            : undefined,
        }),
      "Équipe formée pour ce joueur.",
    );
    setStaffPlayer("");
    setStaffPartner("");
  }

  async function handleCreateMatch() {
    if (!matchTeamA || !matchTeamB || matchTeamA === matchTeamB) {
      toast.error("Choisissez deux équipes différentes.");
      return;
    }
    await run(
      () =>
        createLeagueMatch({
          tournamentId,
          entryA: matchTeamA as Id<"entries">,
          entryB: matchTeamB as Id<"entries">,
        }),
      "Match créé : le score peut maintenant être saisi.",
    );
    setMatchTeamA("");
    setMatchTeamB("");
  }

  const steps = [
    "Inscrivez-vous dans le championnat (onglet Inscriptions), ou faites-vous inscrire par l'organisation.",
    isDoubles
      ? "Formez votre équipe : choisissez votre partenaire, puis « Former l'équipe »."
      : "Formez votre équipe en simple : cliquez sur « Former l'équipe ».",
    "Défiez une équipe en attente ci-dessous. L'adversaire accepte, et le match est créé.",
    "Saisissez le score dans « Matchs du tableau » : il compte dès que l'équipe adverse l'a validé.",
  ];

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-2xl border border-border bg-card p-5">
        <h2 className="flex items-center gap-2 text-base font-bold tracking-tight">
          <Trophy className="size-4 text-primary" />
          Championnat au fil de l'eau
        </h2>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Formez votre équipe, défiez une équipe déjà formée, saisissez le score
          et faites-le valider par l'adversaire. Le classement se met à jour à
          chaque match, puis les équipes sont dissoutes.
          {settings.scoringMode === "points"
            ? ` Barème : ${settings.pointsWin} point${settings.pointsWin > 1 ? "s" : ""} la victoire, ${settings.pointsDraw} le nul, ${settings.pointsLoss} la défaite.`
            : " Barème fédéral : battre un adversaire mieux classé rapporte davantage."}
        </p>

        {disciplines.length > 1 ? (
          <div className="mt-4 flex flex-wrap gap-2">
            {disciplines.map((discipline) => (
              <button
                key={discipline}
                type="button"
                onClick={() => setLadder(discipline)}
                className={cn(
                  "rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors",
                  discipline === active
                    ? "border-primary bg-brand-soft text-primary"
                    : "border-border bg-background text-muted-foreground hover:bg-accent",
                )}
              >
                {LEAGUE_DISCIPLINE_LABELS[discipline]}
              </button>
            ))}
          </div>
        ) : null}
      </section>

      {/* -------------------------------- Comment ça marche -------------------- */}
      <section className="rounded-2xl border border-border bg-muted/40 p-5">
        <h3 className="flex items-center gap-2 text-sm font-bold tracking-tight">
          <ClipboardList className="size-4 text-primary" />
          Comment jouer un match
        </h3>
        <ol className="mt-3 grid gap-2.5 sm:grid-cols-2">
          {steps.map((step, index) => (
            <li
              key={step}
              className="flex items-start gap-2.5 rounded-xl border border-border bg-card px-3.5 py-3 text-xs leading-5 text-muted-foreground"
            >
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">
                {index + 1}
              </span>
              {step}
            </li>
          ))}
        </ol>
      </section>

      {/* ------------------------------ Mon équipe ----------------------------- */}
      <section className="rounded-2xl border border-border bg-card p-5">
        <h3 className="flex items-center gap-2 text-sm font-bold tracking-tight">
          <Users className="size-4 text-primary" />
          Mon équipe · {LEAGUE_DISCIPLINE_LABELS[active]}
        </h3>

        {!board.myRegistrationId ? (
          <p className="mt-3 rounded-lg border border-border bg-muted/60 px-3 py-2.5 text-xs leading-5 text-muted-foreground">
            {staff
              ? "Vous n'êtes pas inscrit comme joueur dans ce championnat : utilisez le bloc « Organisation » ci-dessous pour composer une équipe et lancer un match à la place des joueurs."
              : "Vous n'êtes pas encore inscrit dans ce championnat. Ouvrez l'onglet Inscriptions pour vous inscrire, puis revenez ici pour former votre équipe."}
          </p>
        ) : myTeam ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background p-3.5">
            <div>
              <p className="text-sm font-semibold">{myTeam.name}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {LEAGUE_STATUS_LABELS[myTeam.status]}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge className={STATUS_STYLES[myTeam.status]}>
                {myTeam.status === "waiting" ? "En attente" : "En jeu"}
              </Badge>
              {myTeam.status === "waiting" ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5 text-destructive"
                  disabled={busy}
                  onClick={() =>
                    run(
                      () => cancelTeam({ entryId: myTeam.entryId }),
                      "Équipe dissoute",
                    )
                  }
                >
                  <X className="size-3.5" />
                  Dissoudre
                </Button>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="mt-3 flex flex-col gap-3 rounded-xl border border-dashed border-border bg-background p-3.5 sm:flex-row sm:items-end">
            {isDoubles ? (
              <div className="flex flex-1 flex-col gap-1.5">
                <Label className="text-xs font-medium">Mon partenaire</Label>
                <Select value={partner} onValueChange={setPartner}>
                  <SelectTrigger>
                    <SelectValue placeholder="Choisir un partenaire" />
                  </SelectTrigger>
                  <SelectContent>
                    {partners.map((player) => (
                      <SelectItem
                        key={player.registrationId}
                        value={player.registrationId}
                      >
                        {player.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-[11px] text-muted-foreground">
                  Peu importe les sexes : deux hommes, deux femmes ou un mixte,
                  toutes les combinaisons sont acceptées.
                </p>
              </div>
            ) : (
              <p className="flex-1 text-xs text-muted-foreground">
                En simple, vous jouez seul. Aucune distinction de sexe.
              </p>
            )}
            <Button
              className="gap-1.5"
              disabled={busy}
              onClick={handleFormTeam}
            >
              <UserPlus className="size-4" />
              Former l'équipe
            </Button>
          </div>
        )}

        {myTeam?.status === "waiting" ? (
          <p className="mt-3 rounded-lg border border-highlight/70 bg-highlight/12 px-3 py-2.5 text-xs leading-5 text-highlight-foreground">
            Votre équipe attend un adversaire. Choisissez une équipe dans
            « Équipes en attente d'un adversaire » puis cliquez sur{" "}
            <strong>Défier</strong>.
          </p>
        ) : null}
      </section>

      {/* ------------------------------ Organisation --------------------------- */}
      {staff ? (
        <section className="rounded-2xl border border-border bg-card p-5">
          <h3 className="flex items-center gap-2 text-sm font-bold tracking-tight">
            <ShieldCheck className="size-4 text-primary" />
            Organisation · {LEAGUE_DISCIPLINE_LABELS[active]}
          </h3>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            Annoncez les matchs vous-même : composez une équipe pour un joueur,
            créez un match entre deux équipes en attente, dissolvez une équipe.
            Vous pouvez aussi valider ou trancher n'importe quel score dans
            « Matchs du tableau ».
          </p>

          <div className="mt-4 rounded-xl border border-dashed border-border bg-background p-3.5">
            <p className="text-xs font-semibold">
              Former une équipe pour un joueur
            </p>
            <div className="mt-2.5 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <div className="flex flex-col gap-1.5">
                <Label className="text-xs font-medium">Joueur</Label>
                <Select value={staffPlayer} onValueChange={setStaffPlayer}>
                  <SelectTrigger>
                    <SelectValue placeholder="Choisir un joueur" />
                  </SelectTrigger>
                  <SelectContent>
                    {staffPlayers.map((player) => (
                      <SelectItem
                        key={player.registrationId}
                        value={player.registrationId}
                      >
                        {player.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {isDoubles ? (
                <div className="flex flex-col gap-1.5">
                  <Label className="text-xs font-medium">Partenaire</Label>
                  <Select value={staffPartner} onValueChange={setStaffPartner}>
                    <SelectTrigger>
                      <SelectValue placeholder="Choisir un partenaire" />
                    </SelectTrigger>
                    <SelectContent>
                      {staffPartners.map((player) => (
                        <SelectItem
                          key={player.registrationId}
                          value={player.registrationId}
                        >
                          {player.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}
              <Button
                className="gap-1.5"
                disabled={busy || !staffPlayer}
                onClick={handleStaffFormTeam}
              >
                <UserPlus className="size-4" />
                Former l'équipe
              </Button>
            </div>
          </div>

          <div className="mt-3 rounded-xl border border-dashed border-border bg-background p-3.5">
            <p className="text-xs font-semibold">
              Créer un match entre deux équipes en attente
            </p>
            {waitingAll.length >= 2 ? (
              <div className="mt-2.5 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                <div className="flex flex-col gap-1.5">
                  <Label className="text-xs font-medium">Équipe A</Label>
                  <Select value={matchTeamA} onValueChange={setMatchTeamA}>
                    <SelectTrigger>
                      <SelectValue placeholder="Choisir une équipe" />
                    </SelectTrigger>
                    <SelectContent>
                      {waitingAll
                        .filter((team) => team.entryId !== matchTeamB)
                        .map((team) => (
                          <SelectItem key={team.entryId} value={team.entryId}>
                            {team.name}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label className="text-xs font-medium">Équipe B</Label>
                  <Select value={matchTeamB} onValueChange={setMatchTeamB}>
                    <SelectTrigger>
                      <SelectValue placeholder="Choisir une équipe" />
                    </SelectTrigger>
                    <SelectContent>
                      {waitingAll
                        .filter((team) => team.entryId !== matchTeamA)
                        .map((team) => (
                          <SelectItem key={team.entryId} value={team.entryId}>
                            {team.name}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
                <Button
                  className="gap-1.5"
                  disabled={busy || !matchTeamA || !matchTeamB}
                  onClick={handleCreateMatch}
                >
                  <Swords className="size-4" />
                  Créer le match
                </Button>
              </div>
            ) : (
              <p className="mt-2 rounded-lg border border-border bg-muted/60 px-3 py-2.5 text-xs leading-5 text-muted-foreground">
                Il faut au moins deux équipes en attente dans ce tableau pour
                créer un match. Composez les équipes manquantes ci-dessus.
              </p>
            )}
          </div>
        </section>
      ) : null}

      {/* -------------------------------- Défis -------------------------------- */}
      {incoming.length > 0 ? (
        <section className="rounded-2xl border border-highlight/70 bg-highlight/12 p-5">
          <h3 className="flex items-center gap-2 text-sm font-bold tracking-tight">
            <Swords className="size-4" />
            Défis reçus
          </h3>
          <div className="mt-3 flex flex-col gap-2.5">
            {incoming.map((item) => (
              <div
                key={item.challengeId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3.5"
              >
                <div>
                  <p className="text-sm font-semibold">{item.challengerName}</p>
                  {item.message ? (
                    <p className="mt-0.5 text-xs text-muted-foreground italic">
                      « {item.message} »
                    </p>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    className="gap-1.5"
                    disabled={busy}
                    onClick={() =>
                      run(
                        () =>
                          respondChallenge({
                            challengeId: item.challengeId,
                            accept: true,
                          }),
                        "Défi accepté : le match est prêt",
                      )
                    }
                  >
                    <Check className="size-3.5" />
                    Accepter
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1.5"
                    disabled={busy}
                    onClick={() =>
                      run(
                        () =>
                          respondChallenge({
                            challengeId: item.challengeId,
                            accept: false,
                          }),
                        "Défi refusé",
                      )
                    }
                  >
                    <X className="size-3.5" />
                    Refuser
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {outgoing.length > 0 ? (
        <section className="rounded-2xl border border-border bg-card p-5">
          <h3 className="flex items-center gap-2 text-sm font-bold tracking-tight">
            <Handshake className="size-4 text-primary" />
            Défis lancés
          </h3>
          <div className="mt-3 flex flex-col gap-2.5">
            {outgoing.map((item) => (
              <div
                key={item.challengeId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background p-3.5"
              >
                <div>
                  <p className="text-sm font-semibold">{item.opponentName}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    En attente de sa réponse.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    run(
                      () => cancelChallenge({ challengeId: item.challengeId }),
                      "Défi annulé",
                    )
                  }
                >
                  Annuler
                </Button>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* --------------------------- Équipes en attente ------------------------ */}
      <section className="rounded-2xl border border-border bg-card p-5">
        <h3 className="flex items-center gap-2 text-sm font-bold tracking-tight">
          <Users className="size-4 text-primary" />
          Équipes en attente d'un adversaire
        </h3>
        <p className="mt-1 text-[11px] text-muted-foreground">
          {canChallenge
            ? "Défiez une équipe : elle devra accepter pour que le match soit créé."
            : staff
              ? "Composez une équipe pour un joueur, ou créez un match entre deux de ces équipes."
              : "Formez d'abord votre équipe (section « Mon équipe ») pour pouvoir défier."}
        </p>

        {waiting.length === 0 && !(staff && waitingAll.length > 0) ? (
          <p className="mt-3 rounded-xl border border-dashed border-border bg-background px-3 py-6 text-center text-xs text-muted-foreground">
            Aucune équipe ne cherche d'adversaire pour l'instant. Formez la
            vôtre et attendez qu'on vous défie.
          </p>
        ) : (
          <div className="mt-3 flex flex-col gap-2.5">
            {(staff ? waitingAll : waiting).map((team) => (
              <div
                key={team.entryId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background p-3.5"
              >
                <div>
                  <p className="text-sm font-semibold">
                    {team.name}
                    {team.mine ? (
                      <span className="ml-2 text-[11px] font-normal text-primary">
                        (votre équipe)
                      </span>
                    ) : null}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {team.memberNames.join(" · ")}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {canChallenge && !team.mine ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5"
                      disabled={busy}
                      onClick={() =>
                        setChallengeTarget({
                          entryId: team.entryId,
                          name: team.name,
                        })
                      }
                    >
                      <Swords className="size-3.5" />
                      Défier
                    </Button>
                  ) : null}
                  {staff ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5 text-destructive"
                      disabled={busy}
                      onClick={() =>
                        run(
                          () => cancelTeam({ entryId: team.entryId }),
                          "Équipe dissoute",
                        )
                      }
                    >
                      <X className="size-3.5" />
                      Dissoudre
                    </Button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* -------------------------------- Matchs ------------------------------- */}
      <section className="flex flex-col gap-3">
        <h3 className="flex items-center gap-2 text-sm font-bold tracking-tight">
          <Trophy className="size-4 text-primary" />
          Matchs du {LEAGUE_DISCIPLINE_LABELS[active].toLowerCase()}
        </h3>
        {ladderMatches.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border bg-card px-3 py-8 text-center text-xs text-muted-foreground">
            Aucun match joué dans ce tableau. Le premier défi accepté créera le
            premier match.
          </p>
        ) : (
          ladderMatches.map((match) => (
            <LeagueMatchCard
              key={match._id}
              match={match}
              canManage={staff}
            />
          ))
        )}
      </section>

      {staff ? (
        <p className="rounded-2xl border border-border bg-muted/50 px-4 py-3 text-xs leading-5 text-muted-foreground">
          En tant qu'organisation, vous pouvez valider ou trancher n'importe quel
          score, composer une équipe pour un joueur, créer un match et dissoudre
          une équipe restée en attente.
        </p>
      ) : null}

      {challengeTarget && myTeam ? (
        <ChallengeDialog
          challengerEntryId={myTeam.entryId}
          opponent={challengeTarget}
          onOpenChange={(open) => {
            if (!open) setChallengeTarget(null);
          }}
        />
      ) : null}
    </div>
  );
}
