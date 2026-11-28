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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  PasswordField,
  checkPasswordPair,
} from "@/components/password-input";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useAuth } from "@/hooks/use-auth";
import {
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  SOURCE_LABELS,
  canAssignRole,
  formatDate,
  initialsOf,
  isAdmin,
  isManager,
  roleOf,
  type Role,
} from "@/lib/account";
import {
  LICENCE_LABELS,
  LICENCE_STATUSES,
  MAX_ESTIMATE,
  MIN_ESTIMATE,
  effectiveWeight,
  formatWeight,
  type LicenceStatus,
} from "@/lib/badminton";
import { ANONYMISED_NAME } from "@/lib/privacy";
import { FALLBACK_LEVEL_GRID } from "@/lib/tournament";
import { useAction, useMutation, useQuery } from "convex/react";
import {
  Download,
  Eraser,
  KeyRound,
  Loader2,
  Lock,
  Pencil,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  UserRound,
  Users as UsersIcon,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

/** Les rôles qu'un gestionnaire peut distribuer, du plus modeste au plus large. */
const ROLE_CHOICES: Role[] = ["user", "referee", "organizer", "admin"];

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3">
      <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {label}
      </p>
      <p className="mt-1 font-display text-2xl font-bold">{value}</p>
    </div>
  );
}

/** Le registre tel que le renvoie le serveur, sans dépendre du type généré. */
type RegistryEntry = {
  _id: Id<"users">;
  _creationTime: number;
  name: string | null;
  alias: string | null;
  email: string | null;
  phone: string | null;
  club: string | null;
  gender: "female" | "male" | null;
  licence: LicenceStatus | null;
  level: string | null;
  cpph: number | null;
  weightEstimate: number | null;
  sportsUpdatedAt: number | null;
  role: Role;
  source: "local" | "external";
  isAnonymous: boolean;
  importedAt: number | null;
  lastSeenAt: number | null;
  /** Renseigné quand l'identité du compte a été effacée. */
  anonymizedAt: number | null;
  deletedAt: number | null;
};

/** Profil sportif partagé par les formulaires du registre. */
function SportsFields({
  licence,
  setLicence,
  level,
  setLevel,
  cpph,
  setCpph,
  estimate,
  setEstimate,
  levelOptions,
  weight,
}: {
  licence: string;
  setLicence: (value: string) => void;
  level: string;
  setLevel: (value: string) => void;
  cpph: string;
  setCpph: (value: string) => void;
  estimate: string;
  setEstimate: (value: string) => void;
  levelOptions: Array<{ label: string; weight: number }>;
  weight: number;
}) {
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <Label className="text-xs font-medium">Statut fédéral</Label>
        <Select value={licence} onValueChange={setLicence}>
          <SelectTrigger>
            <SelectValue />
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
      </div>
      <div className="flex flex-col gap-1.5">
        <Label className="text-xs font-medium">Classement</Label>
        <Select value={level} onValueChange={setLevel}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">Non classé</SelectItem>
            {levelOptions.map((row) => (
              <SelectItem key={row.label} value={row.label}>
                {row.label} · poids {formatWeight(row.weight)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label className="text-xs font-medium">Niveau estimé</Label>
        <Input
          type="number"
          min={MIN_ESTIMATE}
          max={MAX_ESTIMATE}
          step={0.5}
          value={estimate}
          onChange={(event) => setEstimate(event.target.value)}
          placeholder={`${MIN_ESTIMATE} à ${MAX_ESTIMATE}`}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label className="text-xs font-medium">Points CPPH</Label>
        <Input
          type="number"
          min={0}
          value={cpph}
          onChange={(event) => setCpph(event.target.value)}
          placeholder="Optionnel"
        />
      </div>
      <p className="flex items-center justify-between rounded-xl border border-border bg-muted/50 px-4 py-3 text-xs sm:col-span-2">
        <span className="text-muted-foreground">Poids de jeu</span>
        <span className="font-display text-lg font-bold">
          {formatWeight(weight)}
        </span>
      </p>
    </>
  );
}

/**
 * Création d'un compte par l'organisation : le joueur n'a pas forcément de
 * téléphone ni d'adresse e-mail, et l'application ne peut pas toujours être
 * utilisée par le joueur lui-même. Le gestionnaire saisit tout, mot de passe
 * compris, et le communique au joueur.
 */
function NewPlayerDialog({
  clubOptions,
  defaultClub,
  viewerRole,
  levelOptions,
  onOpenChange,
}: {
  clubOptions: Array<{ key: string; name: string; mine: boolean }>;
  defaultClub: string;
  viewerRole: Role;
  levelOptions: Array<{ label: string; weight: number }>;
  onOpenChange: (open: boolean) => void;
}) {
  const createPlayer = useAction(api.accounts.createPlayerAccount);
  const [name, setName] = useState("");
  const [alias, setAlias] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [club, setClub] = useState(defaultClub);
  const [gender, setGender] = useState("none");
  const [licence, setLicence] = useState("none");
  const [level, setLevel] = useState("none");
  const [cpph, setCpph] = useState("");
  const [estimate, setEstimate] = useState("");
  const [role, setRole] = useState<Role>("user");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [saving, setSaving] = useState(false);

  const allowedRoles = ROLE_CHOICES.filter((choice) =>
    canAssignRole(viewerRole, "user", choice),
  );
  const weight = effectiveWeight(
    {
      licence: (licence === "none" ? null : licence) as LicenceStatus | null,
      level: level === "none" ? null : level,
      weightEstimate: estimate ? Number(estimate) : null,
    },
    levelOptions,
  );

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.trim().length < 2) {
      toast.error("Indiquez le nom complet du joueur.");
      return;
    }
    const mismatch = checkPasswordPair(password, confirmation);
    if (mismatch) {
      toast.error(mismatch);
      return;
    }
    setSaving(true);
    try {
      const result = await createPlayer({
        name: name.trim(),
        password,
        alias: alias.trim() || undefined,
        login: email.trim() || undefined,
        phone: phone.trim() || undefined,
        club: club.trim() || undefined,
        gender: gender === "none" ? undefined : (gender as "female" | "male"),
        licence: licence === "none" ? undefined : (licence as LicenceStatus),
        level: level === "none" ? "" : level,
        cpph: cpph ? Number(cpph) : 0,
        weightEstimate: estimate ? Number(estimate) : 0,
        role,
      });
      toast.success("Compte créé", {
        description: result.generated
          ? `Identifiant de connexion généré : ${result.login}. Communiquez-le au joueur avec le mot de passe que vous venez de définir.`
          : `Le joueur se connecte avec ${result.login} et le mot de passe que vous venez de définir.`,
      });
      onOpenChange(false);
    } catch (error) {
      toast.error("Création impossible", {
        description:
          error instanceof Error ? error.message : "Réessayez plus tard.",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Créer un compte joueur</DialogTitle>
          <DialogDescription>
            Pour un joueur sans téléphone, ou quand il ne peut pas s'inscrire
            lui-même : vous saisissez son profil, son rôle et son mot de passe.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label className="text-xs font-medium">Nom complet</Label>
              <Input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Nom et prénom"
                disabled={saving}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label className="text-xs font-medium">
                Alias / surnom (optionnel)
              </Label>
              <Input
                value={alias}
                onChange={(event) => setAlias(event.target.value)}
                placeholder="Le nom par lequel le club le connaît"
                disabled={saving}
              />
              <p className="text-[11px] text-muted-foreground">
                Facilite la recherche du joueur dans les autocomplétions
                (partenaires, inscriptions). Il doit rester unique.
              </p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium">
                E-mail ou identifiant (optionnel)
              </Label>
              <Input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="Laissez vide si le joueur n'en a pas"
                disabled={saving}
              />
              <p className="text-[11px] text-muted-foreground">
                Sans adresse, l'application génère un identifiant de connexion
                local et vous le communique.
              </p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium">Téléphone</Label>
              <Input
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="Optionnel"
                disabled={saving}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium">Club</Label>
              <Input
                value={club}
                onChange={(event) => setClub(event.target.value)}
                list="registry-clubs"
                placeholder="Club du joueur"
                disabled={saving}
              />
              <datalist id="registry-clubs">
                {clubOptions.map((option) => (
                  <option key={option.key} value={option.name} />
                ))}
              </datalist>
              <p className="text-[11px] text-muted-foreground">
                Votre club est proposé par défaut : vous pouvez inscrire un
                joueur de n'importe quel club référencé.
              </p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium">Catégorie</Label>
              <Select value={gender} onValueChange={setGender}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Non précisé</SelectItem>
                  <SelectItem value="female">Femme</SelectItem>
                  <SelectItem value="male">Homme</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <SportsFields
              licence={licence}
              setLicence={setLicence}
              level={level}
              setLevel={setLevel}
              cpph={cpph}
              setCpph={setCpph}
              estimate={estimate}
              setEstimate={setEstimate}
              levelOptions={levelOptions}
              weight={weight}
            />
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label className="text-xs font-medium">Rôle</Label>
              <Select
                value={role}
                onValueChange={(value) => setRole(value as Role)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {allowedRoles.map((choice) => (
                    <SelectItem key={choice} value={choice}>
                      {ROLE_LABELS[choice]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">
                {ROLE_DESCRIPTIONS[role]}
              </p>
            </div>
          </div>

          <div className="grid gap-4 border-t border-border pt-4 sm:grid-cols-2">
            <PasswordField
              id="new-player-password"
              label="Mot de passe"
              value={password}
              onChange={setPassword}
              disabled={saving}
            />
            <PasswordField
              id="new-player-confirm"
              label="Confirmez le mot de passe"
              value={confirmation}
              onChange={setConfirmation}
              disabled={saving}
              placeholder="Ressaisissez le mot de passe"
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
            <Button type="submit" className="gap-2" disabled={saving}>
              {saving ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <UserPlus className="size-4" />
              )}
              Créer le compte
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Redéfinition du mot de passe d'un joueur qui a perdu ses identifiants. */
function PasswordDialog({
  entry,
  onOpenChange,
}: {
  entry: RegistryEntry;
  onOpenChange: (open: boolean) => void;
}) {
  const setUserPassword = useAction(api.accounts.setUserPassword);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const mismatch = checkPasswordPair(password, confirmation);
    if (mismatch) {
      toast.error(mismatch);
      return;
    }
    setSaving(true);
    try {
      const result = await setUserPassword({ userId: entry._id, password });
      toast.success("Mot de passe défini", {
        description: `${entry.name ?? "Le joueur"} se connecte avec ${result.login}. Communiquez-lui le mot de passe que vous venez de saisir.`,
      });
      onOpenChange(false);
    } catch (error) {
      toast.error("Modification impossible", {
        description:
          error instanceof Error ? error.message : "Réessayez plus tard.",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            Mot de passe de {entry.name ?? "ce compte"}
          </DialogTitle>
          <DialogDescription>
            L'ancien mot de passe n'est pas nécessaire : c'est le geste de
            secours quand un joueur ne peut plus se connecter.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <PasswordField
            id="player-password"
            label="Nouveau mot de passe"
            value={password}
            onChange={setPassword}
            disabled={saving}
          />
          <PasswordField
            id="player-password-confirm"
            label="Confirmez le mot de passe"
            value={confirmation}
            onChange={setConfirmation}
            disabled={saving}
            placeholder="Ressaisissez le mot de passe"
            hint="Le mot de passe n'est enregistré qu'après une double saisie identique."
          />
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              Annuler
            </Button>
            <Button type="submit" className="gap-2" disabled={saving}>
              {saving ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <KeyRound className="size-4" />
              )}
              Définir le mot de passe
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Rattachement d'un organisateur à son club : sans club, il ne gérerait aucun
 * tournoi. Le formulaire impose donc de le choisir au moment du rôle.
 */
function OrganizerClubDialog({
  entry,
  clubOptions,
  onOpenChange,
  onDone,
}: {
  entry: RegistryEntry;
  clubOptions: Array<{ key: string; name: string; mine: boolean }>;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const setRole = useMutation(api.accounts.setRole);
  const [club, setClub] = useState(entry.club ?? "");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (club.trim().length < 2) {
      toast.error("Indiquez le club de rattachement.");
      return;
    }
    setSaving(true);
    try {
      await setRole({ userId: entry._id, role: "organizer", club: club.trim() });
      toast.success("Rôle mis à jour", {
        description: `${entry.name ?? "Ce compte"} gère désormais les tournois de ${club.trim()}.`,
      });
      onDone();
      onOpenChange(false);
    } catch (error) {
      toast.error("Modification refusée", {
        description:
          error instanceof Error ? error.message : "Réessayez plus tard.",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            Club de {entry.name ?? "ce compte"}
          </DialogTitle>
          <DialogDescription>
            Un organisateur de tournois gère uniquement les tournois de son
            club. Il peut créer des profils joueurs pour n'importe quel club.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label className="text-xs font-medium">Club</Label>
            <Input
              value={club}
              onChange={(event) => setClub(event.target.value)}
              list="organizer-clubs"
              placeholder="Nom du club"
              disabled={saving}
              required
            />
            <datalist id="organizer-clubs">
              {clubOptions.map((option) => (
                <option key={option.key} value={option.name} />
              ))}
            </datalist>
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
              Confirmer le rôle
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Surcharge administrateur : le club a le dernier mot sur le profil d'un joueur,
 * notamment sur son classement et son poids de jeu.
 */
function PlayerDialog({
  entry,
  levelOptions,
  onOpenChange,
}: {
  entry: RegistryEntry;
  levelOptions: Array<{ label: string; weight: number }>;
  onOpenChange: (open: boolean) => void;
}) {
  const updateUserProfile = useMutation(api.accounts.updateUserProfile);
  const [name, setName] = useState(entry.name ?? "");
  const [alias, setAlias] = useState(entry.alias ?? "");
  const [phone, setPhone] = useState(entry.phone ?? "");
  const [club, setClub] = useState(entry.club ?? "");
  const [gender, setGender] = useState(entry.gender ?? "none");
  const [licence, setLicence] = useState(entry.licence ?? "none");
  const [level, setLevel] = useState(entry.level ?? "none");
  const [cpph, setCpph] = useState(entry.cpph ? String(entry.cpph) : "");
  const [estimate, setEstimate] = useState(
    entry.weightEstimate ? String(entry.weightEstimate) : "",
  );
  const [saving, setSaving] = useState(false);

  const preview = effectiveWeight(
    {
      licence: (licence === "none" ? null : licence) as LicenceStatus | null,
      level: level === "none" ? null : level,
      weightEstimate: estimate ? Number(estimate) : null,
    },
    levelOptions,
  );

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      await updateUserProfile({
        userId: entry._id,
        name,
        alias,
        phone,
        club,
        gender: gender === "none" ? undefined : (gender as "female" | "male"),
        licence: licence === "none" ? undefined : (licence as LicenceStatus),
        level: level === "none" ? "" : level,
        cpph: cpph ? Number(cpph) : 0,
        weightEstimate: estimate ? Number(estimate) : 0,
      });
      toast.success("Profil corrigé", {
        description: "Les tournois à venir utiliseront ces données.",
      });
      onOpenChange(false);
    } catch (error) {
      toast.error("Modification refusée", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Profil de {entry.name ?? "ce compte"}</DialogTitle>
          <DialogDescription>
            Corrigez les informations et le classement. Le poids de jeu affiché
            est celui qui servira aux équilibrages.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label className="text-xs font-medium">Nom complet</Label>
              <Input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Nom et prénom"
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium">
                Alias / surnom (optionnel)
              </Label>
              <Input
                value={alias}
                onChange={(event) => setAlias(event.target.value)}
                placeholder="Pour le retrouver vite dans les recherches"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium">Téléphone</Label>
              <Input
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium">Club / structure</Label>
              <Input
                value={club}
                onChange={(event) => setClub(event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium">Catégorie</Label>
              <Select value={gender} onValueChange={setGender}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Non précisé</SelectItem>
                  <SelectItem value="female">Femme</SelectItem>
                  <SelectItem value="male">Homme</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium">Statut fédéral</Label>
              <Select value={licence} onValueChange={setLicence}>
                <SelectTrigger>
                  <SelectValue />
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
            </div>
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium">Classement</Label>
              <Select value={level} onValueChange={setLevel}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Non classé</SelectItem>
                  {levelOptions.map((row) => (
                    <SelectItem key={row.label} value={row.label}>
                      {row.label} · poids {formatWeight(row.weight)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium">Niveau estimé</Label>
              <Input
                type="number"
                min={MIN_ESTIMATE}
                max={MAX_ESTIMATE}
                step={0.5}
                value={estimate}
                onChange={(event) => setEstimate(event.target.value)}
                placeholder={`${MIN_ESTIMATE} à ${MAX_ESTIMATE}`}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium">Points CPPH</Label>
              <Input
                type="number"
                min={0}
                value={cpph}
                onChange={(event) => setCpph(event.target.value)}
                placeholder="Optionnel"
              />
            </div>
          </div>

          <p className="flex items-center justify-between rounded-xl border border-border bg-muted/50 px-4 py-3 text-xs">
            <span className="text-muted-foreground">Poids de jeu</span>
            <span className="font-display text-lg font-bold">
              {formatWeight(preview)}
            </span>
          </p>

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

export default function Users() {
  const { user: viewer } = useAuth();
  const registry = useQuery(api.accounts.listUsers);
  const setRole = useMutation(api.accounts.setRole);
  const anonymizeUser = useMutation(api.accounts.anonymizeUser);
  const purgeMember = useMutation(api.purge.purgeMember);
  const admin = isAdmin(viewer);
  const manager = isManager(viewer);
  const viewerRole = roleOf(viewer);
  const gridQuery = useQuery(api.settings.levelGrid);
  const grid = gridQuery?.grid ?? FALLBACK_LEVEL_GRID;
  const clubs = useQuery(api.clubs.list);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | Role>("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editing, setEditing] = useState<RegistryEntry | null>(null);
  const [erasing, setErasing] = useState<RegistryEntry | null>(null);
  const [erasingBusy, setErasingBusy] = useState(false);
  const [purgeFor, setPurgeFor] = useState<RegistryEntry | null>(null);
  const [purgeBusy, setPurgeBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [passwordFor, setPasswordFor] = useState<RegistryEntry | null>(null);
  const [organizerFor, setOrganizerFor] = useState<RegistryEntry | null>(null);

  const filtered = useMemo(() => {
    if (!registry) return [];
    const needle = search.trim().toLowerCase();
    return registry.filter((entry) => {
      if (roleFilter !== "all" && entry.role !== roleFilter) return false;
      if (!needle) return true;
      return [entry.name, entry.email, entry.phone, entry.club, entry.level]
        .filter((value): value is string => Boolean(value))
        .some((value) => value.toLowerCase().includes(needle));
    });
  }, [registry, roleFilter, search]);

  if (!manager) {
    return (
      <DashboardShell
        title="Registre des utilisateurs"
        description="Réservé aux organisateurs et aux administrateurs."
      >
        <section className="rounded-2xl border border-border bg-card p-6 text-center sm:p-10">
          <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-brand-soft text-primary">
            <Lock className="size-5" />
          </span>
          <h2 className="mt-4 text-lg font-bold tracking-tight">
            Accès réservé
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
            Le référentiel des utilisateurs est réservé aux administrateurs de
            la plateforme et aux organisateurs de tournois. Demandez à un
            administrateur de vous accorder ce rôle depuis son espace.
          </p>
        </section>
      </DashboardShell>
    );
  }

  /**
   * Anonymisation : l'identité et les identifiants du compte partent, mais
   * l'historique sportif reste en place pour que les tableaux restent lisibles.
   */
  async function handleAnonymize(entry: RegistryEntry) {
    setErasingBusy(true);
    try {
      const result = await anonymizeUser({ userId: entry._id });
      setErasing(null);
      toast.success("Compte anonymisé", {
        description:
          result.registrations > 0
            ? `${result.registrations} inscription${result.registrations > 1 ? "s" : ""} anonymisée${result.registrations > 1 ? "s" : ""} : les tableaux restent lisibles.`
            : "Les identifiants de connexion ont été supprimés.",
      });
    } catch (error) {
      toast.error("Anonymisation impossible", {
        description:
          error instanceof Error
            ? error.message
            : "Cette action n'a pas pu aboutir.",
      });
    } finally {
      setErasingBusy(false);
    }
  }

  /**
   * Purge : le compte et toutes ses inscriptions disparaissent de la base.
   * Contrairement à l'anonymisation, les tableaux perdent ces inscriptions —
   * c'est le geste à faire quand les tournois concernés partent aussi.
   */
  async function handlePurge(entry: RegistryEntry) {
    setPurgeBusy(true);
    try {
      const result = await purgeMember({ userId: entry._id });
      setPurgeFor(null);
      toast.success("Compte purgé", {
        description:
          result.registrations > 0
            ? `${result.registrations} inscription(s) et ${result.entries} équipe(s) : tout est retiré des tableaux.`
            : "Ce compte n'avait aucune inscription enregistrée.",
      });
    } catch (error) {
      toast.error("Purge impossible", {
        description:
          error instanceof Error
            ? error.message
            : "Cette action n'a pas pu aboutir.",
      });
    } finally {
      setPurgeBusy(false);
    }
  }

  async function handleRoleChange(userId: Id<"users">, role: Role) {
    // Un organisateur de tournois doit d'abord être rattaché à un club : sans
    // club, il ne gérerait aucun tournoi.
    if (role === "organizer") {
      const entry = registry?.find((row) => row._id === userId);
      if (entry) {
        setOrganizerFor(entry);
        return;
      }
    }
    setBusyId(userId);
    try {
      await setRole({ userId, role });
      toast.success("Rôle mis à jour", {
        description: `Le compte est désormais ${ROLE_LABELS[role].toLowerCase()}.`,
      });
    } catch (error) {
      toast.error("Modification refusée", {
        description:
          error instanceof Error
            ? error.message
            : "Cette action n'a pas pu aboutir.",
      });
    } finally {
      setBusyId(null);
    }
  }

  const admins = registry?.filter((entry) => entry.role === "admin").length ?? 0;
  const referees =
    registry?.filter((entry) => entry.role === "referee").length ?? 0;
  const organizers =
    registry?.filter((entry) => entry.role === "organizer").length ?? 0;
  const external =
    registry?.filter((entry) => entry.source === "external").length ?? 0;

  return (
    <DashboardShell
      title="Registre des utilisateurs"
      description="Tous les comptes Podium, leur rôle et leur origine."
    >
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Comptes" value={registry?.length ?? "—"} />
        <Stat label="Administrateurs" value={admins} />
        <Stat label="Organisateurs" value={organizers} />
        <Stat label="Arbitres" value={referees} />
      </section>

      <section className="rounded-2xl border border-border bg-card">
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <UsersIcon className="size-4 text-primary" />
            <h2 className="text-base font-bold tracking-tight">
              Référentiel des comptes
            </h2>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative">
              <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Rechercher un nom, un e-mail…"
                className="pl-9 sm:w-56"
              />
            </div>
            <Select
              value={roleFilter}
              onValueChange={(value) => setRoleFilter(value as "all" | Role)}
            >
              <SelectTrigger className="sm:w-44">
                <SelectValue placeholder="Rôle" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tous les rôles</SelectItem>
                {ROLE_CHOICES.slice()
                  .reverse()
                  .map((choice) => (
                    <SelectItem key={choice} value={choice}>
                      {ROLE_LABELS[choice]}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
            <Button className="gap-2" onClick={() => setCreating(true)}>
              <UserPlus className="size-4" />
              Nouveau joueur
            </Button>
          </div>
        </div>

        {registry === undefined ? (
          <div className="flex items-center justify-center gap-2 px-4 py-16 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Chargement du registre…
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-4 py-16 text-center text-sm text-muted-foreground">
            Aucun compte ne correspond à cette recherche.
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Utilisateur</TableHead>
                <TableHead>Téléphone</TableHead>
                <TableHead>Classement</TableHead>
                <TableHead>Inscrit le</TableHead>
                <TableHead className="pr-4">Rôle</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((entry) => {
                const isSelf = entry._id === viewer?._id;
                return (
                  <TableRow key={entry._id}>
                    <TableCell className="pl-4">
                      <div className="flex items-center gap-3">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-semibold text-primary">
                          {initialsOf({
                            name: entry.name,
                            email: entry.email,
                          })}
                        </span>
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 truncate font-medium">
                            {entry.name ?? "Sans nom"}
                            {isSelf ? (
                              <Badge variant="outline" className="text-[10px]">
                                vous
                              </Badge>
                            ) : null}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {entry.email ??
                              (entry.isAnonymous ? "Compte invité" : "—")}
                            {entry.club ? ` · ${entry.club}` : ""}
                          </p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {entry.phone ?? "—"}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        {entry.source === "external" ? (
                          <Download className="size-3.5 text-primary" />
                        ) : (
                          <UserRound className="size-3.5" />
                        )}
                        {entry.level ?? (entry.source === "external" ? "Externe" : "Local")}
                        <span className="font-display font-semibold text-foreground">
                          {formatWeight(effectiveWeight(entry, grid))}
                        </span>
                        {entry.licence === "licensed" ? (
                          <Badge variant="outline" className="text-[10px]">
                            FFBad
                          </Badge>
                        ) : null}
                      </span>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {formatDate(entry._creationTime)}
                    </TableCell>
                    <TableCell className="pr-4">
                      {entry.deletedAt ? (
                        <Badge variant="outline" className="text-[10px]">
                          Compte effacé
                        </Badge>
                      ) : isSelf ? (
                        <Badge className="bg-highlight text-highlight-foreground">
                          <ShieldCheck className="size-3" />
                          {ROLE_LABELS[entry.role]}
                        </Badge>
                      ) : (
                        <div className="flex items-center gap-2">
                          <Select
                            value={entry.role}
                            onValueChange={(value) =>
                              handleRoleChange(entry._id, value as Role)
                            }
                            disabled={
                              busyId === entry._id ||
                              !canAssignRole(viewerRole, entry.role, entry.role)
                            }
                          >
                            <SelectTrigger size="sm" className="w-44">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {ROLE_CHOICES.filter((choice) =>
                                canAssignRole(viewerRole, entry.role, choice),
                              ).map((choice) => (
                                <SelectItem key={choice} value={choice}>
                                  {ROLE_LABELS[choice]}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          {busyId === entry._id ? (
                            <Loader2 className="size-4 animate-spin text-muted-foreground" />
                          ) : null}
                        </div>
                      )}
                      {entry.deletedAt ? (
                        <span className="ml-2 text-[11px] text-muted-foreground">
                          Identité effacée
                        </span>
                      ) : (
                        <>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="ml-1"
                            aria-label={`Modifier le profil de ${entry.name ?? "ce compte"}`}
                            onClick={() => setEditing(entry)}
                          >
                            <Pencil className="size-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="ml-1"
                            aria-label={`Définir le mot de passe de ${entry.name ?? "ce compte"}`}
                            title="Définir un mot de passe"
                            onClick={() => setPasswordFor(entry)}
                          >
                            <KeyRound className="size-3.5" />
                          </Button>
                          {admin ? (
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              className="ml-1 text-muted-foreground hover:text-destructive"
                              aria-label={`Anonymiser le compte de ${entry.name ?? "ce compte"}`}
                              onClick={() => setErasing(entry)}
                            >
                              <Eraser className="size-3.5" />
                            </Button>
                          ) : null}
                        </>
                      )}
                      {admin && !isSelf && entry.role !== "admin" ? (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="ml-1 text-muted-foreground hover:text-destructive"
                          aria-label={`Purger définitivement le compte de ${entry.name ?? "ce compte"}`}
                          title="Purger le compte et ses inscriptions (définitif)"
                          onClick={() => setPurgeFor(entry)}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </section>

      <p className="text-xs leading-5 text-muted-foreground">
        {SOURCE_LABELS.external} : ces comptes seront rattachés au référentiel
        d'identité central du club. Le dernier administrateur ne peut pas être
        rétrogradé, et vous ne pouvez pas modifier votre propre rôle. Un
        organisateur de tournois ne distribue que des rôles inférieurs au sien,
        et ne touche pas aux comptes de son niveau. Le classement affiché est
        celui du profil ; le chiffre en gras est le poids de jeu calculé avec la
        grille du club. L'effacement, réservé aux administrateurs, retire le
        nom, l'e-mail, le téléphone et les identifiants d'un compte : les
        tournois déjà joués restent lisibles sous « {ANONYMISED_NAME} ». La
        purge, elle, va plus loin : elle efface le compte et toutes ses
        inscriptions de la base.
      </p>

      <AlertDialog
        open={erasing !== null}
        onOpenChange={(open) => {
          if (!open) setErasing(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Effacer les données de {erasing?.name ?? "ce compte"} ?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Le nom, l'e-mail, le téléphone, le club et les identifiants de
              connexion sont supprimés définitivement. Ses inscriptions restent
              dans les tournois sous le libellé « {ANONYMISED_NAME} », afin de ne
              pas trouer les tableaux déjà joués. Cette action est
              irréversible.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={erasingBusy}>
              Annuler
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={erasingBusy}
              onClick={(event) => {
                event.preventDefault();
                if (erasing) void handleAnonymize(erasing);
              }}
            >
              {erasingBusy ? <Loader2 className="size-4 animate-spin" /> : null}
              Effacer les données
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={purgeFor !== null}
        onOpenChange={(open) => {
          if (!open && !purgeBusy) setPurgeFor(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Purger définitivement {purgeFor?.name ?? "ce compte"} ?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Le compte, ses identifiants de connexion, ses appareils et{" "}
              <strong>toutes ses inscriptions</strong> seront supprimés de la
              base. Contrairement à l'anonymisation, les tableaux où il figurait
              perdront cette inscription : privilégiez cette purge si vous
              supprimez aussi les tournois concernés. Votre compte et les
              comptes administrateurs sont protégés. Cette action est
              irréversible.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={purgeBusy}>
              Annuler
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white"
              disabled={purgeBusy}
              onClick={(event) => {
                event.preventDefault();
                if (purgeFor) void handlePurge(purgeFor);
              }}
            >
              {purgeBusy ? <Loader2 className="size-4 animate-spin" /> : null}
              Purger le compte
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {editing ? (
        <PlayerDialog
          key={editing._id}
          entry={editing}
          levelOptions={grid}
          onOpenChange={(open) => {
            if (!open) setEditing(null);
          }}
        />
      ) : null}

      {creating ? (
        <NewPlayerDialog
          clubOptions={clubs ?? []}
          defaultClub={
            clubs?.find((club) => club.mine)?.name ?? viewer?.club ?? ""
          }
          viewerRole={viewerRole}
          levelOptions={grid}
          onOpenChange={setCreating}
        />
      ) : null}

      {passwordFor ? (
        <PasswordDialog
          key={passwordFor._id}
          entry={passwordFor}
          onOpenChange={(open) => {
            if (!open) setPasswordFor(null);
          }}
        />
      ) : null}

      {organizerFor ? (
        <OrganizerClubDialog
          key={organizerFor._id}
          entry={organizerFor}
          clubOptions={clubs ?? []}
          onOpenChange={(open) => {
            if (!open) setOrganizerFor(null);
          }}
          onDone={() => setBusyId(null)}
        />
      ) : null}
    </DashboardShell>
  );
}
