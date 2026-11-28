import { DashboardShell } from "@/components/dashboard-shell";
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/convex/_generated/api";
import { useAuth } from "@/hooks/use-auth";
import { isAdmin } from "@/lib/account";
import {
  DEFAULT_LEVEL_GRID,
  formatWeight,
  type LevelGridRow,
} from "@/lib/badminton";
import { useMutation, useQuery } from "convex/react";
import {
  Info,
  Loader2,
  Lock,
  Plus,
  RotateCcw,
  Save,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

/** Les trois purges en masse de la zone de danger et ce que chacune efface. */
const PURGE_KINDS = {
  tournaments: {
    singular: "tournoi",
    plural: "tournois",
    hint: "Inscriptions, équipes, matchs, annonces et notifications partent avec eux.",
  },
  venues: {
    singular: "gymnase",
    plural: "gymnases",
    hint: "Les tournois qui les référencent perdent seulement le lien : leurs fiches restent intactes.",
  },
  members: {
    singular: "membre",
    plural: "membres",
    hint: "Comptes, identifiants, inscriptions et notifications sont supprimés — votre compte et tous les administrateurs sont épargnés.",
  },
} as const;

type PurgeKind = keyof typeof PURGE_KINDS;

const PURGE_ORDER: PurgeKind[] = ["tournaments", "venues", "members"];

export default function Settings() {
  const { user } = useAuth();
  const admin = isAdmin(user);
  const stored = useQuery(api.settings.levelGrid);
  const updateGrid = useMutation(api.settings.updateLevelGrid);
  const resetGrid = useMutation(api.settings.resetLevelGrid);
  const demo = useQuery(api.seed.demoStatus);
  const installDemo = useMutation(api.seed.demo);
  const clearDemo = useMutation(api.seed.clearDemo);
  const [rows, setRows] = useState<LevelGridRow[]>(DEFAULT_LEVEL_GRID);
  const counts = useQuery(api.purge.counts, admin ? {} : "skip");
  const purgeAllTournaments = useMutation(api.purge.purgeAllTournaments);
  const purgeAllVenues = useMutation(api.purge.purgeAllVenues);
  const purgeAllMembers = useMutation(api.purge.purgeAllMembers);
  const [busy, setBusy] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  /** Purge en masse demandée et étape en cours (deux confirmations). */
  const [danger, setDanger] = useState<PurgeKind | null>(null);
  const [dangerStep, setDangerStep] = useState<1 | 2>(1);
  const [purging, setPurging] = useState<PurgeKind | null>(null);

  useEffect(() => {
    if (stored) setRows(stored.grid);
  }, [stored]);

  if (!admin) {
    return (
      <DashboardShell
        title="Réglages"
        description="Les réglages du club sont réservés aux administrateurs."
      >
        <section className="rounded-2xl border border-border bg-card p-6 text-center sm:p-10">
          <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-brand-soft text-primary">
            <Lock className="size-5" />
          </span>
          <h2 className="mt-4 text-lg font-bold tracking-tight">
            Accès réservé
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
            La grille des classements fixe le poids de jeu de chaque joueur :
            demandez à un administrateur de vous accorder ce rôle pour la
            modifier.
          </p>
        </section>
      </DashboardShell>
    );
  }

  function setRow(index: number, patch: Partial<LevelGridRow>) {
    setRows((current) =>
      current.map((row, itemIndex) =>
        itemIndex === index ? { ...row, ...patch } : row,
      ),
    );
  }

  function countFor(kind: PurgeKind): number {
    if (!counts) return 0;
    return kind === "tournaments"
      ? counts.tournaments
      : kind === "venues"
        ? counts.venues
        : counts.members;
  }

  /** « 1 tournoi » / « 3 tournois », pour les compteurs et les confirmations. */
  function pluralized(value: number, kind: PurgeKind): string {
    return `${value} ${
      value === 1 ? PURGE_KINDS[kind].singular : PURGE_KINDS[kind].plural
    }`;
  }

  /**
   * Deux confirmations successives : la première engage la démarche, la
   * seconde — chiffres à l'appui — exécute. La purge part ensuite par lots
   * jusqu'à zéro, chaque appel restant dans les limites d'une transaction.
   */
  async function confirmDanger() {
    if (!danger) return;
    if (dangerStep === 1) {
      setDangerStep(2);
      return;
    }
    const kind = danger;
    setPurging(kind);
    try {
      let remaining = 1;
      let guard = 0;
      while (remaining > 0 && guard < 200) {
        const result =
          kind === "tournaments"
            ? await purgeAllTournaments({})
            : kind === "venues"
              ? await purgeAllVenues({})
              : await purgeAllMembers({});
        remaining = result.remaining;
        guard += 1;
      }
      if (remaining > 0) {
        throw new Error("La purge a duré trop longtemps : relancez-la.");
      }
      toast.success("Purge terminée", {
        description: `Tous les ${PURGE_KINDS[kind].plural} restants ont été supprimés de la base.`,
      });
      setDanger(null);
      setDangerStep(1);
    } catch (error) {
      toast.error("Purge interrompue", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setPurging(null);
    }
  }

  async function save() {
    setBusy(true);
    try {
      await updateGrid({ grid: rows });
      toast.success("Grille enregistrée", {
        description: "Les prochains équilibrages utiliseront ces poids.",
      });
    } catch (error) {
      toast.error("Enregistrement impossible", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    setBusy(true);
    try {
      await resetGrid();
      setRows(DEFAULT_LEVEL_GRID);
      toast("Grille par défaut restaurée");
    } catch (error) {
      toast.error("Réinitialisation impossible", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  }

  async function install() {
    setDemoBusy(true);
    try {
      const result = await installDemo({});
      toast.success("Données de démonstration installées", {
        description: `${result.tournaments} tournois, ${result.venues} gymnases et ${result.players} joueurs sont en place.`,
      });
    } catch (error) {
      toast.error("Installation impossible", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setDemoBusy(false);
    }
  }

  async function removeDemo() {
    setDemoBusy(true);
    try {
      const result = await clearDemo();
      toast("Données de démonstration supprimées", {
        description: `${result.tournaments} tournois, ${result.venues} gymnases et ${result.players} joueurs retirés.`,
      });
    } catch (error) {
      toast.error("Suppression impossible", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setDemoBusy(false);
    }
  }

  return (
    <DashboardShell
      title="Réglages"
      description="La grille du club : un seul barème pour tout, aucun coefficient caché."
    >
      <div className="grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
        <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="size-4 text-primary" />
            <h2 className="text-base font-bold tracking-tight">
              Grille des classements
            </h2>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Chaque classement du club est converti en un poids de jeu, sur la même
            échelle que le niveau estimé des joueurs sans licence (1 à 10).
          </p>

          <div className="mt-5 space-y-2">
            <div className="flex items-center gap-2 px-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
              <span className="flex-1">Classement</span>
              <span className="w-28">Poids de jeu</span>
              <span className="w-9" />
            </div>
            {rows.map((row, index) => (
              <div key={index} className="flex items-center gap-2">
                <Input
                  className="flex-1"
                  value={row.label}
                  placeholder="N1, R5, NC…"
                  onChange={(event) => setRow(index, { label: event.target.value })}
                />
                <Input
                  className="w-28"
                  type="number"
                  step={0.5}
                  min={0}
                  value={row.weight}
                  onChange={(event) =>
                    setRow(index, { weight: Number(event.target.value) || 0 })
                  }
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Supprimer ${row.label || "la ligne"}`}
                  onClick={() =>
                    setRows((current) =>
                      current.filter((_, itemIndex) => itemIndex !== index),
                    )
                  }
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-2"
              onClick={() => setRows((current) => [...current, { label: "", weight: 1 }])}
            >
              <Plus className="size-4" />
              Ajouter un classement
            </Button>
          </div>

          <div className="mt-5 flex flex-wrap gap-2">
            <Button className="gap-2" disabled={busy} onClick={save}>
              {busy ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Save className="size-4" />
              )}
              Enregistrer la grille
            </Button>
            <Button
              variant="outline"
              className="gap-2"
              disabled={busy}
              onClick={reset}
            >
              <RotateCcw className="size-4" />
              Grille par défaut
            </Button>
          </div>
        </section>

        <div className="flex flex-col gap-4">
          <section className="rounded-2xl border border-highlight/70 bg-highlight/12 p-5 sm:p-6">
            <h2 className="flex items-center gap-2 text-sm font-bold tracking-tight">
              <Info className="size-4" />
              Où la grille sert
            </h2>
            <ul className="mt-3 space-y-2 text-xs leading-5 text-highlight-foreground/90">
              <li>
                <strong>Composition des paires</strong> : les paires équilibrées
                associent le joueur le plus fort au plus faible, les paires
                homogènes regroupent les niveaux proches.
              </li>
              <li>
                <strong>Ronde continue</strong> : de nouvelles paires sont
                composées à chaque ronde à partir de ces poids.
              </li>
              <li>
                <strong>Barème fédéral</strong> : une victoire rapporte les points
                du classement de l'adversaire, sans pondération supplémentaire.
              </li>
            </ul>
          </section>

          <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
            <h2 className="text-sm font-bold tracking-tight">Aperçu</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {stored?.isDefault
                ? "Grille livrée par défaut : modifiez-la puis enregistrez."
                : "Grille personnalisée du club."}
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {rows.map((row) => (
                <span
                  key={`${row.label}-${row.weight}`}
                  className="rounded-full border border-border bg-background px-2.5 py-0.5 text-[11px]"
                >
                  {row.label || "?"} → {formatWeight(row.weight)}
                </span>
              ))}
            </div>
            <p className="mt-4 text-[11px] leading-5 text-muted-foreground">
              Les joueurs qui ne renseignent ni classement ni niveau estimé
              utilisent le poids par défaut le plus bas, pour ne pas fausser les
              équilibrages.
            </p>
          </section>
        </div>
      </div>

      <section className="mt-4 rounded-2xl border border-border bg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold tracking-tight">
              <Sparkles className="size-4 text-highlight-foreground" />
              Données de démonstration
            </h2>
            <p className="mt-1 max-w-2xl text-xs text-muted-foreground">
              Trois gymnases, un effectif de 24 licenciés et six tournois : cinq
              couvrent chaque format (poules et tableau final, élimination
              directe au barème fédéral, double mixte terminé, ronde continue
              avec joker, rencontres interéquipes) avec des matchs déjà joués, le
              sixième est resté ouvert aux inscriptions sans équipes ni tableau.
              Tableaux, arbre des matchs et classements s'affichent donc
              immédiatement, et le tournoi ouvert permet de tester une
              inscription de bout en bout.
            </p>
            <p className="mt-2 max-w-2xl text-xs text-muted-foreground">
              Les joueurs créés sont des licenciés fictifs, sans compte de
              connexion : ils n'apparaissent pas dans les inscriptions et ne
              peuvent pas se connecter à l'application. Le retrait ne touche ni
              vos tournois réels, ni vos comptes, ni la grille des classements.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button className="gap-2" disabled={demoBusy} onClick={install}>
              {demoBusy ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Sparkles className="size-4" />
              )}
              Installer les données
            </Button>
            <Button
              variant="outline"
              className="gap-2"
              disabled={demoBusy || !demo?.installed}
              onClick={removeDemo}
            >
              <Trash2 className="size-4" />
              Supprimer
            </Button>
          </div>
        </div>

        {demo?.installed ? (
          <div className="mt-4 flex flex-wrap gap-1.5">
            {[
              `${demo.tournaments} tournois`,
              `${demo.venues} gymnases`,
              `${demo.players} joueurs`,
              `${demo.matches} matchs`,
            ].map((chip) => (
              <span
                key={chip}
                className="rounded-full border border-border bg-background px-2.5 py-0.5 text-[11px]"
              >
                {chip}
              </span>
            ))}
          </div>
        ) : (
          <p className="mt-4 text-[11px] text-muted-foreground">
            Aucune donnée de démonstration en place pour le moment.
          </p>
        )}
      </section>

      <section className="mt-4 rounded-2xl border border-destructive/40 bg-destructive/5 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold tracking-tight text-destructive">
              <ShieldAlert className="size-4" />
              Zone de danger — purge en masse
            </h2>
            <p className="mt-1 max-w-2xl text-xs text-muted-foreground">
              Chaque bouton efface définitivement tout un ensemble de la base.
              Comme il n'y a pas de retour en arrière, chaque purge demande{" "}
              <strong>deux confirmations successives</strong>. Votre compte et
              tous les comptes administrateurs sont systématiquement épargnés,
              et chaque opération laisse une trace au journal d'audit.
            </p>
            <p className="mt-2 text-xs font-medium text-foreground">
              {counts
                ? `${pluralized(counts.tournaments, "tournaments")} · ${pluralized(counts.venues, "venues")} · ${pluralized(counts.members, "members")} purgeable${counts.members > 1 ? "s" : ""}`
                : "Comptage des données…"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {PURGE_ORDER.map((kind) => (
              <Button
                key={kind}
                variant="outline"
                className="gap-2 border-destructive/40 text-destructive hover:bg-destructive hover:text-white"
                disabled={
                  purging !== null ||
                  (counts !== undefined && countFor(kind) === 0)
                }
                onClick={() => {
                  setDanger(kind);
                  setDangerStep(1);
                }}
              >
                {purging === kind ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Trash2 className="size-4" />
                )}
                Purger les {PURGE_KINDS[kind].plural}
              </Button>
            ))}
          </div>
        </div>
      </section>

      <Label className="mt-4 block text-xs text-muted-foreground">
        Ces réglages s'appliquent à tous les tournois du club.
      </Label>

      {danger !== null ? (
        <AlertDialog
          open
          onOpenChange={(open) => {
            if (!open && purging === null) {
              setDanger(null);
              setDangerStep(1);
            }
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {dangerStep === 1
                  ? `Purger l'ensemble des ${PURGE_KINDS[danger].plural} ?`
                  : "Dernière confirmation"}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {dangerStep === 1 ? (
                  <>
                    Êtes-vous bien sûr de vouloir purger l'ensemble de cet objet
                    ? {PURGE_KINDS[danger].hint} Cette action est définitive.
                  </>
                ) : (
                  <>
                    Confirmez-vous la suppression définitive de{" "}
                    <span className="font-semibold text-foreground">
                      {pluralized(countFor(danger), danger)}
                    </span>{" "}
                    ? Une fois cette seconde confirmation passée, les données
                    sont effacées de la base, sans recours possible.
                  </>
                )}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={purging !== null}>
                Annuler
              </AlertDialogCancel>
              <AlertDialogAction
                className={
                  dangerStep === 2 ? "bg-destructive text-white" : undefined
                }
                disabled={purging !== null}
                onClick={(event) => {
                  event.preventDefault();
                  void confirmDanger();
                }}
              >
                {purging !== null ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : null}
                {dangerStep === 1 ? "Oui, continuer" : "Purger définitivement"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}
    </DashboardShell>
  );
}
