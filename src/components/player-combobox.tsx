import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { useQuery } from "convex/react";
import { ChevronsUpDown, UserRound, X } from "lucide-react";
import { useEffect, useState } from "react";

/**
 * Résultat de recherche tel que le renvoie `users.searchPlayers` : ce que
 * l'autocomplétion affiche, sans aucune coordonnée.
 */
export type PlayerHit = {
  userId: string;
  name: string;
  alias: string | null;
  club: string | null;
  level: string | null;
};

/**
 * Autocomplétion de joueur : on tape quelques lettres d'un nom, d'un alias ou
 * d'un e-mail, et le registre propose les joueurs correspondants. Pensée pour
 * un club qui compte des centaines de licenciés — la recherche se fait côté
 * serveur, la liste reste courte, et le clavier suffit (flèches + Entrée).
 *
 * Utilisée pour désigner un partenaire de double, inscrire un joueur à un
 * tournoi ou rattacher un compte à une inscription.
 */
export function PlayerCombobox({
  value,
  onSelect,
  placeholder = "Rechercher un joueur…",
  emptyHint = "Aucun joueur trouvé. Tapez au moins deux lettres.",
  disabled,
  className,
  allowClear = false,
  clearLabel = "Retirer",
  roles,
}: {
  /** Joueur actuellement choisi, pour l'affichage quand la liste est fermée. */
  value: PlayerHit | null;
  onSelect: (player: PlayerHit | null) => void;
  placeholder?: string;
  emptyHint?: string;
  disabled?: boolean;
  className?: string;
  /** Propose un bouton « Retirer » à droite quand un joueur est sélectionné. */
  allowClear?: boolean;
  clearLabel?: string;
  /**
   * Ne proposer que certains rôles (ex. arbitres et administrateurs pour
   * l'arbitre d'un match). Sans filtre, tous les comptes sont proposés.
   */
  roles?: Array<"admin" | "organizer" | "referee" | "user">;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  // Évite de solliciter le serveur pour chaque lettre isolée.
  const [debounced, setDebounced] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search), 150);
    return () => clearTimeout(timer);
  }, [search]);

  const results =
    useQuery(
      api.users.searchPlayers,
      open && debounced.trim().length >= 2
        ? { query: debounced, roles }
        : "skip",
    ) ?? ([] as PlayerHit[]);

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setSearch("");
        }}
      >
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            disabled={disabled}
            className="h-10 w-full justify-between px-3 font-normal"
          >
            <span className="flex min-w-0 items-center gap-2">
              <UserRound className="size-4 shrink-0 text-muted-foreground" />
              {value ? (
                <span className="truncate">
                  {value.name}
                  {value.alias ? (
                    <span className="text-muted-foreground">
                      {" "}
                      · {value.alias}
                    </span>
                  ) : null}
                </span>
              ) : (
                <span className="truncate text-muted-foreground">
                  {placeholder}
                </span>
              )}
            </span>
            <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-[--radix-popover-trigger-width] p-0"
        >
          <Command shouldFilter={false}>
            <CommandInput
              value={search}
              onValueChange={setSearch}
              placeholder="Nom, alias ou e-mail…"
            />
            <CommandList>
              <CommandEmpty>{emptyHint}</CommandEmpty>
              <CommandGroup>
                {results.map((player) => (
                  <CommandItem
                    key={player.userId}
                    value={player.userId}
                    onSelect={() => {
                      onSelect(player);
                      setOpen(false);
                      setSearch("");
                    }}
                    className="gap-2"
                  >
                    <UserRound className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0">
                      <span className="block truncate font-medium">
                        {player.name}
                        {player.alias ? (
                          <span className="font-normal text-muted-foreground">
                            {" "}
                            · {player.alias}
                          </span>
                        ) : null}
                      </span>
                      {player.club || player.level ? (
                        <span className="block truncate text-xs text-muted-foreground">
                          {[player.club, player.level]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      ) : null}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {allowClear && value ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-10 shrink-0 text-muted-foreground"
          aria-label={clearLabel}
          title={clearLabel}
          disabled={disabled}
          onClick={() => onSelect(null)}
        >
          <X className="size-4" />
        </Button>
      ) : null}
    </div>
  );
}

/** Convertit un résultat de recherche en identifiant typé. */
export function hitUserId(player: PlayerHit | null): Id<"users"> | undefined {
  return player ? (player.userId as Id<"users">) : undefined;
}
