import { DashboardShell } from "@/components/dashboard-shell";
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
import { api } from "@/convex/_generated/api";
import { MATCH_STATUS_LABELS, type MyMatchRow } from "@/lib/tournament";
import { cn } from "@/lib/utils";
import { useMutation, useQuery } from "convex/react";
import {
  ArrowRight,
  Check,
  Clock,
  Loader2,
  MapPin,
  ShieldCheck,
  Trophy,
  X,
} from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";

/* Les scores sont enregistrés dans l'ordre A/B du match : ces helpers les
   remettent dans le sens du joueur, « mon équipe » d'abord. */
const myScore = (row: MyMatchRow) =>
  row.mySide === "A" ? row.scoreA : row.scoreB;
const opponentScore = (row: MyMatchRow) =>
  row.mySide === "A" ? row.scoreB : row.scoreA;
const myPendingScore = (row: MyMatchRow) =>
  row.mySide === "A" ? row.pendingScoreA : row.pendingScoreB;
const opponentPendingScore = (row: MyMatchRow) =>
  row.mySide === "A" ? row.pendingScoreB : row.pendingScoreA;

const STATUS_STYLES: Record<MyMatchRow["status"], string> = {
  scheduled: "bg-muted text-muted-foreground",
  running: "bg-primary text-primary-foreground",
  finished: "bg-brand-soft text-primary",
};

const PHASE_LABELS: Record<MyMatchRow["phase"], string> = {
  pool: "Poule",
  bracket: "Tableau final",
  timed: "Ronde continue",
  interclub: "Rencontre",
  league: "Championnat",
};

/** Saisie d'un score par un joueur : il part en validation chez l'adversaire. */
function ScoreEntryDialog({
  row,
  onOpenChange,
}: {
  row: MyMatchRow;
  onOpenChange: (open: boolean) => void;
}) {
  const submitResult = useMutation(api.matches.submitResult);
  const [mine, setMine] = useState(
    myPendingScore(row) ?? myScore(row) ?? 0,
  );
  const [theirs, setTheirs] = useState(
    opponentPendingScore(row) ?? opponentScore(row) ?? 0,
  );
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await submitResult({
        matchId: row._id,
        scoreA: row.mySide === "A" ? mine : theirs,
        scoreB: row.mySide === "A" ? theirs : mine,
      });
      if (result.status === "pending") {
        toast.info("Score transmis", {
          description: `Il comptera dès que ${
            row.opponentName ?? "l'équipe adverse"
          } l'aura confirmé.`,
        });
      } else {
        toast.success("Score validé", {
          description: "L'adversaire a annoncé le même score : match terminé.",
        });
      }
      onOpenChange(false);
    } catch (error) {
      toast.error("Score refusé", {
        description:
          error instanceof Error ? error.message : "Réessayez plus tard.",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {row.tournamentName} · {row.label}
          </DialogTitle>
          <DialogDescription>
            Saisissez le score de votre côté, puis celui de l'adversaire. Il sera
            transmis à {row.opponentName ?? "l'équipe adverse"} pour confirmation.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium">
                Vous · {row.myEntryName}
              </Label>
              <Input
                type="number"
                min={0}
                value={mine}
                onChange={(event) => setMine(Number(event.target.value) || 0)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium">
                Adversaire · {row.opponentName ?? "En attente"}
              </Label>
              <Input
                type="number"
                min={0}
                value={theirs}
                onChange={(event) => setTheirs(Number(event.target.value) || 0)}
              />
            </div>
          </div>

          <p className="flex items-start gap-2 rounded-lg border border-border bg-muted/60 px-3 py-2.5 text-xs leading-5 text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
            Si l'adversaire annonce le même score, le match est validé
            immédiatement. Sinon, il doit le confirmer depuis son téléphone, ou
            un arbitre tranche.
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

function MatchCard({ row }: { row: MyMatchRow }) {
  const navigate = useNavigate();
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

  const proposer =
    row.pendingSide === row.mySide
      ? "vous"
      : (row.pendingByName ?? "l'équipe adverse");

  return (
    <div
      className={cn(
        "rounded-2xl border bg-card p-4",
        row.awaitingMyValidation ? "border-highlight" : "border-border",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge className="bg-brand-soft text-primary">
            <Trophy className="size-3" />
            {row.tournamentName}
          </Badge>
          <span className="text-xs text-muted-foreground">
            {PHASE_LABELS[row.phase]} · {row.label}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {row.court ? (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <MapPin className="size-3" />
              Terrain {row.court}
            </span>
          ) : null}
          {row.status === "running" && row.pendingScoreA === null ? (
            <span className="flex items-center gap-1 text-xs text-primary">
              <Clock className="size-3" />
              En cours
            </span>
          ) : null}
          <Badge
            className={
              row.awaitingMyValidation
                ? "bg-highlight text-highlight-foreground"
                : STATUS_STYLES[row.status]
            }
          >
            {row.awaitingMyValidation
              ? "À valider"
              : MATCH_STATUS_LABELS[row.status]}
          </Badge>
        </div>
      </div>

      <dl className="mt-3 space-y-1.5">
        <div className="flex items-center justify-between gap-3 text-sm">
          <dt
            className={cn(
              "truncate",
              row.status === "finished" ? "font-semibold" : "",
            )}
          >
            {row.myEntryName}
            <span className="ml-2 text-xs text-muted-foreground">vous</span>
          </dt>
          <dd className="font-display text-lg font-bold">
            {myScore(row) ?? "–"}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3 text-sm">
          <dt className="truncate text-muted-foreground">
            {row.opponentName ?? "Adversaire en attente"}
          </dt>
          <dd className="font-display text-lg font-bold text-muted-foreground">
            {opponentScore(row) ?? "–"}
          </dd>
        </div>
      </dl>

      {row.pendingScoreA !== null ? (
        <div className="mt-3 rounded-xl border border-border bg-muted/60 px-3 py-2.5">
          <p className="text-xs leading-5 text-muted-foreground">
            Score proposé par {proposer} :{" "}
            <span className="font-semibold text-foreground">
              {myPendingScore(row)} · {opponentPendingScore(row)}
            </span>
            {row.pendingSide === row.mySide
              ? " — en attente de la confirmation adverse."
              : " — confirmez-le s'il correspond au match joué."}
          </p>

          {row.awaitingMyValidation ? (
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                size="sm"
                className="gap-1.5"
                disabled={busy}
                onClick={() =>
                  run(
                    () => confirmResult({ matchId: row._id }),
                    "Score validé",
                  )
                }
              >
                <Check className="size-3.5" />
                Confirmer
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5 text-destructive"
                disabled={busy}
                onClick={() =>
                  run(
                    () => rejectResult({ matchId: row._id }),
                    "Score refusé",
                  )
                }
              >
                <X className="size-3.5" />
                Refuser
              </Button>
              {row.scoreEntry === "players" ? (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => setEntering(true)}
                >
                  Saisir un autre score
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {row.status !== "finished" &&
        row.pendingScoreA === null &&
        row.scoreEntry === "players" ? (
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5"
            disabled={busy}
            onClick={() => setEntering(true)}
          >
            Saisir le score
          </Button>
        ) : null}
        {row.status !== "finished" &&
        row.pendingScoreA === null &&
        row.scoreEntry !== "players" ? (
          <span className="text-xs text-muted-foreground">
            Score saisi par l'organisation ou l'arbitre de ce match.
          </span>
        ) : null}
        <Button
          size="sm"
          variant="ghost"
          className="gap-1.5 text-muted-foreground"
          onClick={() => navigate(`/dashboard/tournois/${row.tournamentId}`)}
        >
          Ouvrir le tournoi
          <ArrowRight className="size-3.5" />
        </Button>
      </div>

      {entering ? (
        <ScoreEntryDialog row={row} onOpenChange={() => setEntering(false)} />
      ) : null}
    </div>
  );
}

function Section({
  title,
  description,
  rows,
}: {
  title: string;
  description: string;
  rows: MyMatchRow[];
}) {
  if (rows.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-base font-bold tracking-tight">{title}</h2>
        <p className="mt-1 text-xs text-muted-foreground">{description}</p>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        {rows.map((row) => (
          <MatchCard key={row._id} row={row} />
        ))}
      </div>
    </section>
  );
}

export default function MyMatches() {
  const navigate = useNavigate();
  const rows = useQuery(api.matches.mine);

  const awaiting = (rows ?? []).filter((row) => row.awaitingMyValidation);
  const playing = (rows ?? []).filter(
    (row) => !row.awaitingMyValidation && row.status !== "finished",
  );
  const finished = (rows ?? []).filter(
    (row) => !row.awaitingMyValidation && row.status === "finished",
  );

  return (
    <DashboardShell
      title="Mes matchs"
      description="Vos matchs à jouer, les scores à transmettre et ceux que l'adversaire attend de vous."
    >
      {rows === undefined ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-border bg-card px-4 py-16 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Chargement de vos matchs…
        </div>
      ) : rows.length === 0 ? (
        <section className="rounded-2xl border border-border bg-card px-4 py-14 text-center">
          <p className="text-sm font-medium">Aucun match pour l'instant.</p>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
            Les matchs apparaissent ici dès que vous êtes engagé dans un tournoi
            et que les équipes sont composées. Vous y saisirez vos scores, et vous
            y validerez ceux de l'adversaire.
          </p>
          <Button
            className="mt-5 gap-2"
            onClick={() => navigate("/dashboard/tournois")}
          >
            <Trophy className="size-4" />
            Voir les tournois
          </Button>
        </section>
      ) : (
        <>
          {awaiting.length > 0 ? (
            <p className="flex items-start gap-2 rounded-2xl border border-highlight/70 bg-highlight/12 px-4 py-3 text-xs leading-5 text-highlight-foreground">
              <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
              {awaiting.length} score{awaiting.length > 1 ? "s" : ""} attend
              {awaiting.length > 1 ? "ent" : ""} votre confirmation : tant qu'il
              n'est pas validé, il n'est pas enregistré dans le classement.
            </p>
          ) : null}

          <Section
            title="À valider"
            description="Scores annoncés par l'adversaire : confirmez-les ou refusez-les."
            rows={awaiting}
          />
          <Section
            title="À jouer"
            description="Vos matchs en cours et à venir, avec la saisie du score ouverte."
            rows={playing}
          />
          <Section
            title="Terminés"
            description="Vos résultats validés, tous tournois confondus."
            rows={finished}
          />

          <p className="rounded-2xl border border-border bg-muted/50 px-4 py-3 text-xs leading-5 text-muted-foreground">
            Seuls les matchs où vous êtes engagé comme joueur apparaissent ici. La
            saisie des tournois réservés aux officiels se fait depuis la page du
            tournoi, onglet des matchs.
          </p>
        </>
      )}
    </DashboardShell>
  );
}
