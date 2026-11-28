import {
  hitUserId,
  PlayerCombobox,
  type PlayerHit,
} from "@/components/player-combobox";
import { Button } from "@/components/ui/button";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import type { TournamentSettings } from "@/lib/tournament";
import { cn } from "@/lib/utils";
import { useMutation, useQuery } from "convex/react";
import { Check, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

/**
 * Un choix de partenaire : soit un joueur désigné par l'autocomplétion (nom,
 * alias, e-mail — le registre fait le reste), soit « je choisis plus tard ».
 */
type PartnerChoice = { player: PlayerHit | null };

export function RegisterDialog({
  tournamentId,
  settings,
  open,
  onOpenChange,
}: {
  tournamentId: Id<"tournaments">;
  settings: TournamentSettings;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const register = useMutation(api.tournaments.register);
  const [partner, setPartner] = useState<PartnerChoice>({ player: null });
  const [federalRanking, setFederalRanking] = useState("none");
  const [saving, setSaving] = useState(false);

  const needsPartner =
    settings.discipline !== "singles" &&
    settings.teamFormation === "player_choice";

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      const result = await register({
        tournamentId,
        partnerId: hitUserId(partner.player),
        federalRanking: federalRanking !== "none" ? federalRanking : undefined,
      });
      if (result.status === "pending") {
        toast.success("Demande d'inscription envoyée", {
          description:
            "Les inscriptions de ce tournoi sont validées par l'organisation : votre place sera acquise dès sa décision.",
        });
      } else if (result.status === "waitlist") {
        toast.success("Inscrit sur la liste d'attente", {
          description:
            "Le tournoi est complet : un organisateur vous confirmera dès qu'une place se libère.",
        });
      } else {
        toast.success("Inscription confirmée", {
          description: "Votre place est réservée. À bientôt au gymnase !",
        });
      }
      onOpenChange(false);
    } catch (error) {
      toast.error("Inscription impossible", {
        description:
          error instanceof Error ? error.message : "Réessayez plus tard.",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Confirmer mon inscription</DialogTitle>
          <DialogDescription>
            {settings.discipline === "singles"
              ? "Vous jouerez en simple."
              : needsPartner
                ? "Indiquez votre partenaire souhaité, parmi les joueurs déjà inscrits."
                : "Les équipes seront tirées au sort par les organisateurs."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          {needsPartner ? (
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium">Partenaire souhaité</Label>
              <PlayerCombobox
                value={partner.player}
                onSelect={(player) => setPartner({ player })}
                placeholder="Je choisis plus tard — tapez pour rechercher"
                emptyHint="Aucun joueur trouvé. Tapez au moins deux lettres d'un nom, d'un alias ou d'un e-mail."
                allowClear
                clearLabel="Choisir plus tard"
              />
              <p className="text-[11px] text-muted-foreground">
                Recherchez n'importe quel joueur du registre, pas seulement les
                déjà inscrits : sinon, laissez vide et l'organisation composera
                les paires.
              </p>
            </div>
          ) : null}

          {settings.scoringMode === "federal" ? (
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium">Mon classement</Label>
              <Select value={federalRanking} onValueChange={setFederalRanking}>
                <SelectTrigger>
                  <SelectValue placeholder="Non classé" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Non classé</SelectItem>
                  {settings.federalGrid.map((row) => (
                    <SelectItem key={row.label} value={row.label}>
                      {row.label} · {row.points} points
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">
                Votre classement détermine les points marqués par vos adversaires
                selon la grille du tournoi.
              </p>
            </div>
          ) : null}

          <p
            className={cn(
              "flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs leading-5",
              settings.registrationApproval
                ? "border-highlight/70 bg-highlight/12 text-highlight-foreground"
                : "border-border bg-muted/60 text-muted-foreground",
            )}
          >
            <Check className="mt-0.5 size-3.5 shrink-0 text-primary" />
            {settings.registrationApproval
              ? "Votre demande apparaît dans le registre du tournoi, en attente de validation par l'organisation du club."
              : "Votre inscription est prise en compte immédiatement."}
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
              M'inscrire
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
