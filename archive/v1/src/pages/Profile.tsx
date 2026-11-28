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
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  PasswordField,
  checkPasswordPair,
} from "@/components/password-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "@/convex/_generated/api";
import { useAuth } from "@/hooks/use-auth";
import {
  GENDER_LABELS,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  SOURCE_LABELS,
  formatDate,
  roleOf,
  type Gender,
} from "@/lib/account";
import {
  LICENCE_HINTS,
  LICENCE_LABELS,
  LICENCE_STATUSES,
  MAX_ESTIMATE,
  MIN_ESTIMATE,
  UNRANKED_WEIGHT,
  effectiveWeight,
  formatWeight,
  type LicenceStatus,
} from "@/lib/badminton";
import { ANONYMISED_NAME, ERASURE_SUMMARY } from "@/lib/privacy";
import { FALLBACK_LEVEL_GRID } from "@/lib/tournament";
import { useAction, useMutation, useQuery } from "convex/react";
import {
  Activity,
  Check,
  Download,
  KeyRound,
  Loader2,
  Save,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserRound,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";

function InfoRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border/70 py-3 last:border-0">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-right text-sm font-medium">{value}</span>
    </div>
  );
}

export default function Profile() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const updateProfile = useMutation(api.accounts.updateProfile);
  const deleteAccount = useMutation(api.accounts.deleteAccount);
  const changePassword = useAction(api.accounts.changeOwnPassword);
  const [deleting, setDeleting] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const gridQuery = useQuery(api.settings.levelGrid);
  const grid = gridQuery?.grid ?? FALLBACK_LEVEL_GRID;
  const [name, setName] = useState(user?.name ?? "");
  const [alias, setAlias] = useState(user?.alias ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [club, setClub] = useState(user?.club ?? "");
  const [gender, setGender] = useState<string>(user?.gender ?? "none");
  const [licence, setLicence] = useState<string>(user?.licence ?? "none");
  const [level, setLevel] = useState<string>(user?.level ?? "none");
  const [cpph, setCpph] = useState(user?.cpph ? String(user.cpph) : "");
  const [estimate, setEstimate] = useState(
    user?.weightEstimate ? String(user.weightEstimate) : "",
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setName(user?.name ?? "");
    setAlias(user?.alias ?? "");
    setPhone(user?.phone ?? "");
    setClub(user?.club ?? "");
    setGender(user?.gender ?? "none");
    setLicence(user?.licence ?? "none");
    setLevel(user?.level ?? "none");
    setCpph(user?.cpph ? String(user.cpph) : "");
    setEstimate(user?.weightEstimate ? String(user.weightEstimate) : "");
  }, [user?._id]);

  const role = roleOf(user);
  const isExternal = user?.source === "external";
  const weight = effectiveWeight(
    {
      licence: (licence === "none" ? null : licence) as LicenceStatus | null,
      level: level === "none" ? null : level,
      weightEstimate: estimate ? Number(estimate) : null,
    },
    grid,
  );
  const isUnranked = level === "none" && !estimate;

  /**
   * Effacement de ses propres données. Selon l'historique du compte, il est
   * supprimé entièrement ou anonymisé : dans les deux cas, la session est
   * fermée et l'utilisateur revient à l'accueil.
   */
  async function handleDelete() {
    setDeleting(true);
    try {
      const result = await deleteAccount({});
      toast.success(
        result.mode === "deleted"
          ? "Compte supprimé"
          : "Données personnelles effacées",
        {
          description:
            result.mode === "deleted"
              ? "Votre compte et vos identifiants ont été supprimés."
              : `Vos ${result.registrations} inscription${result.registrations > 1 ? "s" : ""} apparaissent désormais sous « ${ANONYMISED_NAME} ».`,
        },
      );
      // La session est déjà invalidée côté serveur : si la fermeture locale
      // échoue, on sort quand même, l'utilisateur n'a plus de compte.
      try {
        await signOut();
      } catch {
        // rien à faire : le compte n'existe plus.
      }
      navigate("/");
    } catch (error) {
      toast.error("Suppression impossible", {
        description:
          error instanceof Error
            ? error.message
            : "Réessayez ou contactez un administrateur.",
      });
    } finally {
      setDeleting(false);
    }
  }

  /**
   * Changement de mot de passe : l'ancien est vérifié par le serveur, le
   * nouveau n'est appliqué qu'après une double saisie identique.
   */
  async function handlePasswordChange(
    event: React.FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    if (!currentPassword) {
      toast.error("Saisissez votre mot de passe actuel.");
      return;
    }
    const mismatch = checkPasswordPair(newPassword, confirmation);
    if (mismatch) {
      toast.error(mismatch);
      return;
    }
    setSavingPassword(true);
    try {
      await changePassword({ currentPassword, newPassword });
      toast.success("Mot de passe modifié", {
        description: "Utilisez-le à votre prochaine connexion.",
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmation("");
    } catch (error) {
      toast.error("Modification impossible", {
        description:
          error instanceof Error ? error.message : "Réessayez plus tard.",
      });
    } finally {
      setSavingPassword(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.trim().length < 2) {
      toast.error("Indiquez votre nom complet.");
      return;
    }
    setSaving(true);
    try {
      await updateProfile({
        name,
        alias,
        phone,
        club,
        gender: gender === "none" ? undefined : (gender as Gender),
        licence: licence === "none" ? undefined : (licence as LicenceStatus),
        // Une chaîne vide efface le classement enregistré.
        level: level === "none" ? "" : level,
        cpph: cpph ? Number(cpph) : 0,
        weightEstimate: estimate ? Number(estimate) : 0,
      });
      toast.success("Profil mis à jour", {
        description: "Vos informations et votre classement sont enregistrés.",
      });
    } catch (error) {
      toast.error("Mise à jour impossible", {
        description:
          error instanceof Error ? error.message : "Réessayez plus tard.",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <DashboardShell
      title="Mon profil"
      description="Votre compte, votre classement et votre poids de jeu."
    >
      <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
        <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <UserRound className="size-4 text-primary" />
            <h2 className="text-base font-bold tracking-tight">
              Informations personnelles
            </h2>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Ces informations apparaissent dans le registre des utilisateurs.
          </p>

          <form onSubmit={handleSubmit} className="mt-5 flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="profile-name">Nom complet</Label>
              <Input
                id="profile-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Awa Koffi"
                disabled={saving}
                required
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="profile-alias">Alias / surnom</Label>
              <Input
                id="profile-alias"
                value={alias}
                onChange={(event) => setAlias(event.target.value)}
                placeholder="Le nom par lequel le club vous connaît"
                disabled={saving}
              />
              <p className="text-[11px] text-muted-foreground">
                Facultatif : il apparaît dans les recherches et les
                autocomplétions quand on vous cherche vite.
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="profile-phone">Téléphone</Label>
              <Input
                id="profile-phone"
                type="tel"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="+225 07 00 00 00 00"
                disabled={saving}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="profile-club">Club / structure</Label>
              <Input
                id="profile-club"
                value={club}
                onChange={(event) => setClub(event.target.value)}
                placeholder="Optionnel"
                disabled={saving}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="profile-gender">Catégorie</Label>
              <Select value={gender} onValueChange={setGender}>
                <SelectTrigger id="profile-gender">
                  <SelectValue placeholder="Non précisé" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Non précisé</SelectItem>
                  <SelectItem value="female">{GENDER_LABELS.female}</SelectItem>
                  <SelectItem value="male">{GENDER_LABELS.male}</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">
                Utilisée pour composer les paires des tournois de double mixte.
              </p>
            </div>

            <div className="mt-2 border-t border-border pt-4">
              <p className="text-sm font-semibold">Profil sportif</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Classement, statut et niveau estimé servent à équilibrer les
                paires et à composer les rondes.
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="profile-licence">Statut fédéral</Label>
              <Select value={licence} onValueChange={setLicence}>
                <SelectTrigger id="profile-licence">
                  <SelectValue placeholder="Non renseigné" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Non renseigné</SelectItem>
                  {LICENCE_STATUSES.map((status) => (
                    <SelectItem key={status} value={status}>
                      {LICENCE_LABELS[status]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {licence !== "none" ? (
                <p className="text-[11px] text-muted-foreground">
                  {LICENCE_HINTS[licence as LicenceStatus]}
                </p>
              ) : null}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <Label htmlFor="profile-level">Classement</Label>
                <Select value={level} onValueChange={setLevel}>
                  <SelectTrigger id="profile-level">
                    <SelectValue placeholder="Non classé" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Non classé</SelectItem>
                    {grid.map((row) => (
                      <SelectItem key={row.label} value={row.label}>
                        {row.label} · poids {formatWeight(row.weight)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="profile-cpph">Points CPPH</Label>
                <Input
                  id="profile-cpph"
                  type="number"
                  min={0}
                  value={cpph}
                  onChange={(event) => setCpph(event.target.value)}
                  placeholder="Optionnel"
                  disabled={saving}
                />
                <p className="text-[11px] text-muted-foreground">
                  Conservés à titre indicatif : le classement fait foi.
                </p>
              </div>
              <div className="flex flex-col gap-2 sm:col-span-2">
                <Label htmlFor="profile-estimate">
                  Niveau estimé ({MIN_ESTIMATE} à {MAX_ESTIMATE})
                </Label>
                <Input
                  id="profile-estimate"
                  type="number"
                  min={MIN_ESTIMATE}
                  max={MAX_ESTIMATE}
                  step={0.5}
                  value={estimate}
                  onChange={(event) => setEstimate(event.target.value)}
                  placeholder="Pour les joueurs sans classement"
                  disabled={saving}
                />
                <p className="text-[11px] text-muted-foreground">
                  Utilisé uniquement quand aucun classement n'est renseigné.
                </p>
              </div>
            </div>

            <Button type="submit" className="gap-2 self-start" disabled={saving}>
              {saving ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Save className="size-4" />
              )}
              Enregistrer
            </Button>
          </form>
        </section>

        <div className="flex flex-col gap-4">
          <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
            <div className="flex items-center gap-2">
              <Activity className="size-4 text-primary" />
              <h2 className="text-base font-bold tracking-tight">
                Poids de jeu
              </h2>
            </div>
            <p className="mt-3 font-display text-3xl font-bold">
              {formatWeight(weight)}
            </p>
            <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
              {isUnranked
                ? `Aucun classement renseigné : le poids par défaut (${formatWeight(UNRANKED_WEIGHT)}) est utilisé. Renseignez votre classement ou un niveau estimé pour affiner les équilibrages.`
                : level !== "none"
                  ? `Calculé depuis le classement ${level} avec la grille du club.`
                  : `Calculé depuis votre niveau estimé (${estimate}).`}
            </p>
          </section>

          <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
            <div className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-primary" />
              <h2 className="text-base font-bold tracking-tight">Compte</h2>
            </div>
            <div className="mt-3">
              <InfoRow
                label="E-mail"
                value={user?.email ?? "Compte invité, sans e-mail"}
              />
              <InfoRow
                label="Rôle"
                value={
                  <Badge
                    className={
                      role === "admin"
                        ? "bg-highlight text-highlight-foreground"
                        : "bg-brand-soft text-primary"
                    }
                  >
                    {ROLE_LABELS[role]}
                  </Badge>
                }
              />
              <InfoRow
                label="Origine"
                value={
                  <span className="inline-flex items-center gap-1.5">
                    {isExternal ? (
                      <Download className="size-3.5 text-primary" />
                    ) : (
                      <Check className="size-3.5 text-primary" />
                    )}
                    {SOURCE_LABELS[user?.source ?? "local"]}
                  </span>
                }
              />
              {user?.club ? (
                <InfoRow label="Club / structure" value={user.club} />
              ) : null}
              <InfoRow
                label="Membre depuis"
                value={formatDate(user?._creationTime)}
              />
              <InfoRow
                label="Dernière activité"
                value={formatDate(user?.lastSeenAt)}
              />

            </div>
          </section>

          <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
            <div className="flex items-center gap-2">
              <KeyRound className="size-4 text-primary" />
              <h2 className="text-base font-bold tracking-tight">
                Mot de passe
              </h2>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Saisissez le nouveau mot de passe deux fois : il n'est pris en
              compte que si les deux saisies sont identiques. L'œil de chaque
              champ permet de le relire.
            </p>
            <form
              onSubmit={handlePasswordChange}
              className="mt-4 flex flex-col gap-4"
            >
              <PasswordField
                id="profile-current-password"
                label="Mot de passe actuel"
                autoComplete="current-password"
                value={currentPassword}
                onChange={setCurrentPassword}
                placeholder="Votre mot de passe actuel"
                disabled={savingPassword}
              />
              <PasswordField
                id="profile-new-password"
                label="Nouveau mot de passe"
                value={newPassword}
                onChange={setNewPassword}
                disabled={savingPassword}
              />
              <PasswordField
                id="profile-confirm-password"
                label="Confirmez le nouveau mot de passe"
                value={confirmation}
                onChange={setConfirmation}
                disabled={savingPassword}
                placeholder="Ressaisissez le nouveau mot de passe"
              />
              <Button
                type="submit"
                variant="outline"
                className="gap-2 self-start"
                disabled={savingPassword}
              >
                {savingPassword ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <KeyRound className="size-4" />
                )}
                Modifier mon mot de passe
              </Button>
            </form>
          </section>

          <section className="rounded-2xl border border-highlight/70 bg-highlight/12 p-5 sm:p-6">
            <h2 className="text-sm font-bold tracking-tight">
              {ROLE_LABELS[role]}
            </h2>
            <p className="mt-1.5 text-xs leading-5 text-highlight-foreground/90">
              {ROLE_DESCRIPTIONS[role]}
            </p>
          </section>

          <section className="rounded-2xl border border-destructive/40 bg-destructive/5 p-5 sm:p-6">
            <div className="flex items-center gap-2">
              <ShieldAlert className="size-4 text-destructive" />
              <h2 className="text-base font-bold tracking-tight">
                Données personnelles
              </h2>
            </div>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">
              Vous pouvez effacer vos données à tout moment. Les tournois déjà
              joués restent lisibles sous le libellé « {ANONYMISED_NAME} », pour
              ne pas trouer les tableaux du club.
            </p>
            <div className="mt-3 grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
              <ul className="flex flex-col gap-1">
                <li className="font-medium text-foreground">Est effacé</li>
                {ERASURE_SUMMARY.removed.map((item) => (
                  <li key={item} className="flex items-start gap-1.5">
                    <Trash2 className="mt-0.5 size-3 shrink-0 text-destructive" />
                    {item}
                  </li>
                ))}
              </ul>
              <ul className="flex flex-col gap-1">
                <li className="font-medium text-foreground">Est conservé</li>
                {ERASURE_SUMMARY.kept.map((item) => (
                  <li key={item} className="flex items-start gap-1.5">
                    <Check className="mt-0.5 size-3 shrink-0 text-primary" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>

            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  variant="outline"
                  className="mt-4 gap-2 border-destructive/50 text-destructive hover:bg-destructive/10 hover:text-destructive"
                  disabled={deleting}
                >
                  {deleting ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Trash2 className="size-4" />
                  )}
                  Supprimer mon compte
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>
                    Effacer vos données personnelles ?
                  </AlertDialogTitle>
                  <AlertDialogDescription>
                    Votre nom, votre e-mail, votre téléphone et vos identifiants
                    de connexion sont supprimés définitivement, et toutes vos
                    sessions sont fermées. Vos résultats passés restent dans les
                    tournois sous « {ANONYMISED_NAME} ». Cette action est
                    irréversible.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel disabled={deleting}>
                    Annuler
                  </AlertDialogCancel>
                  <AlertDialogAction
                    disabled={deleting}
                    onClick={(event) => {
                      event.preventDefault();
                      void handleDelete();
                    }}
                  >
                    {deleting ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : null}
                    Effacer définitivement
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </section>
        </div>
      </div>
    </DashboardShell>
  );
}
