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
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useAuth } from "@/hooks/use-auth";
import { isAdmin } from "@/lib/account";
import { useMutation, useQuery } from "convex/react";
import {
  Archive,
  ArchiveRestore,
  Building2,
  Loader2,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

type VenueForm = {
  venueId?: Id<"venues">;
  name: string;
  address: string;
  city: string;
  postalCode: string;
  phone: string;
  email: string;
  notes: string;
};

const EMPTY_FORM: VenueForm = {
  name: "",
  address: "",
  city: "",
  postalCode: "",
  phone: "",
  email: "",
  notes: "",
};

function VenueDialog({
  open,
  onOpenChange,
  initial,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial?: VenueForm;
}) {
  const createVenue = useMutation(api.venues.create);
  const updateVenue = useMutation(api.venues.update);
  const [values, setValues] = useState<VenueForm>(initial ?? EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) setValues(initial ?? EMPTY_FORM);
  }, [open, initial]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (values.name.trim().length < 2) {
      toast.error("Indiquez le nom du gymnase.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: values.name,
        address: values.address,
        city: values.city,
        postalCode: values.postalCode,
        phone: values.phone,
        email: values.email,
        notes: values.notes,
      };
      if (values.venueId) {
        await updateVenue({ venueId: values.venueId, ...payload });
        toast.success("Gymnase mis à jour");
      } else {
        await createVenue(payload);
        toast.success("Gymnase créé");
      }
      onOpenChange(false);
    } catch (error) {
      toast.error("Enregistrement impossible", {
        description:
          error instanceof Error ? error.message : "Réessayez plus tard.",
      });
    } finally {
      setSaving(false);
    }
  }

  const set = (key: keyof VenueForm, value: string) =>
    setValues({ ...values, [key]: value });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {values.venueId ? "Modifier le gymnase" : "Nouveau gymnase"}
          </DialogTitle>
          <DialogDescription>
            Renseignez les coordonnées du lieu : elles apparaissent sur les
            tournois qui s'y déroulent.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label className="text-xs font-medium">Nom du gymnase</Label>
            <Input
              value={values.name}
              onChange={(event) => set("name", event.target.value)}
              placeholder="Gymnase municipal"
              required
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label className="text-xs font-medium">Adresse</Label>
            <Input
              value={values.address}
              onChange={(event) => set("address", event.target.value)}
              placeholder="12 avenue des Sports"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium">Code postal</Label>
              <Input
                value={values.postalCode}
                onChange={(event) => set("postalCode", event.target.value)}
                placeholder="75000"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium">Ville</Label>
              <Input
                value={values.city}
                onChange={(event) => set("city", event.target.value)}
                placeholder="Abidjan"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium">Téléphone</Label>
              <Input
                value={values.phone}
                onChange={(event) => set("phone", event.target.value)}
                placeholder="+225 27 00 00 00"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium">Contact e-mail</Label>
              <Input
                type="email"
                value={values.email}
                onChange={(event) => set("email", event.target.value)}
                placeholder="accueil@club.com"
              />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label className="text-xs font-medium">
              Notes (accès, vestiaires, nombre de terrains…)
            </Label>
            <Textarea
              value={values.notes}
              onChange={(event) => set("notes", event.target.value)}
              rows={3}
              placeholder="4 courts disponibles, entrée côté rue"
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              Annuler
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              Enregistrer
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function Venues() {
  const { user } = useAuth();
  const venues = useQuery(
    api.venues.list,
    isAdmin(user) ? { includeArchived: true } : "skip",
  );
  const setActive = useMutation(api.venues.setActive);
  const purgeVenue = useMutation(api.purge.purgeVenue);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<VenueForm | undefined>();
  /** Gymnase en cours de purge unitaire (popup d'avertissement ouverte). */
  const [purgeTarget, setPurgeTarget] = useState<{
    _id: Id<"venues">;
    name: string;
  } | null>(null);
  const [purgeBusy, setPurgeBusy] = useState(false);

  async function handlePurge() {
    if (!purgeTarget) return;
    setPurgeBusy(true);
    try {
      await purgeVenue({ venueId: purgeTarget._id });
      toast.success("Gymnase purgé", {
        description: `« ${purgeTarget.name} » a été supprimé de la base ; les tournois qui le référencent ont perdu seulement ce lien.`,
      });
      setPurgeTarget(null);
    } catch (error) {
      toast.error("Purge impossible", {
        description:
          error instanceof Error ? error.message : "Réessayez plus tard.",
      });
    } finally {
      setPurgeBusy(false);
    }
  }

  if (!isAdmin(user)) {
    return (
      <DashboardShell
        title="Gymnases"
        description="Réservé aux administrateurs du club."
      >
        <section className="rounded-2xl border border-border bg-card p-6 text-center sm:p-10">
          <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-brand-soft text-primary">
            <Building2 className="size-5" />
          </span>
          <h2 className="mt-4 text-lg font-bold tracking-tight">
            Accès réservé
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
            Les gymnases et leurs coordonnées sont gérés par les administrateurs.
          </p>
        </section>
      </DashboardShell>
    );
  }

  return (
    <DashboardShell
      title="Gymnases"
      description="Les lieux où se déroulent les tournois du club, avec leurs coordonnées."
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {venues?.length ?? 0} gymnase{(venues?.length ?? 0) > 1 ? "s" : ""}{" "}
          enregistré{(venues?.length ?? 0) > 1 ? "s" : ""}
        </p>
        <Button
          className="gap-2"
          onClick={() => {
            setEditing(undefined);
            setShowForm(true);
          }}
        >
          <Plus className="size-4" />
          Nouveau gymnase
        </Button>
      </div>

      {venues === undefined ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-border bg-card px-4 py-14 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Chargement des gymnases…
        </div>
      ) : venues.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card px-4 py-14 text-center">
          <p className="text-sm text-muted-foreground">
            Aucun gymnase pour le moment. Ajoutez le premier lieu de vos tournois.
          </p>
        </div>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {venues.map((venue) => (
            <article
              key={venue._id}
              className="rounded-2xl border border-border bg-card p-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold tracking-tight">
                    {venue.name}
                  </h2>
                  {venue.isActive ? null : (
                    <Badge className="mt-1 bg-muted text-muted-foreground">
                      <Archive className="size-3" />
                      Archivé
                    </Badge>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Modifier"
                    onClick={() => {
                      setEditing({
                        venueId: venue._id,
                        name: venue.name,
                        address: venue.address ?? "",
                        city: venue.city ?? "",
                        postalCode: venue.postalCode ?? "",
                        phone: venue.phone ?? "",
                        email: venue.email ?? "",
                        notes: venue.notes ?? "",
                      });
                      setShowForm(true);
                    }}
                  >
                    <Pencil className="size-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={venue.isActive ? "Archiver" : "Réactiver"}
                    onClick={async () => {
                      try {
                        await setActive({
                          venueId: venue._id,
                          isActive: !venue.isActive,
                        });
                        toast(
                          venue.isActive
                            ? "Gymnase archivé"
                            : "Gymnase réactivé",
                        );
                      } catch (error) {
                        toast.error("Action impossible", {
                          description:
                            error instanceof Error ? error.message : undefined,
                        });
                      }
                    }}
                  >
                    {venue.isActive ? (
                      <Archive className="size-4" />
                    ) : (
                      <ArchiveRestore className="size-4" />
                    )}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="text-muted-foreground hover:text-destructive"
                    aria-label="Purger définitivement"
                    title="Purger définitivement (irréversible)"
                    onClick={() =>
                      setPurgeTarget({ _id: venue._id, name: venue.name })
                    }
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </div>

              <ul className="mt-3 space-y-1.5 text-sm text-muted-foreground">
                <li className="flex items-center gap-2">
                  <MapPin className="size-3.5 shrink-0" />
                  {[venue.address, venue.postalCode, venue.city]
                    .filter(Boolean)
                    .join(", ") || "Adresse non renseignée"}
                </li>
                <li className="flex items-center gap-2">
                  <Phone className="size-3.5 shrink-0" />
                  {venue.phone ?? "Téléphone non renseigné"}
                </li>
                <li className="flex items-center gap-2">
                  <Mail className="size-3.5 shrink-0" />
                  {venue.email ?? "E-mail non renseigné"}
                </li>
              </ul>

              {venue.notes ? (
                <p className="mt-3 rounded-lg bg-muted/60 px-3 py-2 text-xs leading-5 text-muted-foreground">
                  {venue.notes}
                </p>
              ) : null}
            </article>
          ))}
        </div>
      )}

      <VenueDialog
        open={showForm}
        onOpenChange={(open) => {
          setShowForm(open);
          if (!open) setEditing(undefined);
        }}
        initial={editing}
      />

      <AlertDialog
        open={purgeTarget !== null}
        onOpenChange={(open) => {
          if (!open && !purgeBusy) setPurgeTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Purger le gymnase « {purgeTarget?.name} » ?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Le gymnase est supprimé définitivement de la base. Les tournois
              qui le référencent perdent seulement ce lien : leur fiche, leurs
              matchs et leurs inscriptions ne sont pas touchés. Cette action est
              irréversible.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={purgeBusy}>Annuler</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white"
              disabled={purgeBusy}
              onClick={(event) => {
                event.preventDefault();
                void handlePurge();
              }}
            >
              {purgeBusy ? <Loader2 className="size-4 animate-spin" /> : null}
              Purger le gymnase
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DashboardShell>
  );
}
