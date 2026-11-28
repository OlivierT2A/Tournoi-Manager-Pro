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
import { cn } from "@/lib/utils";
import { Check, ChevronsUpDown, Search } from "lucide-react";
import { useState } from "react";

/**
 * Élément sélectionnable dans une SearchCombobox : un identifiant, le libellé
 * affiché dans le champ fermé et dans la liste, et une ligne secondaire
 * (club, niveau…) sous le libellé.
 */
export type SearchOption = {
  value: string;
  label: string;
  hint?: string;
};

/**
 * Sélection avec recherche parmi une liste déjà chargée. Même ergonomie que
 * l'autocomplétion de joueurs, mais en local : quand la liste déroulante
 * classique dépasserait l'écran (équipés d'un tournoi, inscrits, officiels),
 * on tape deux lettres et la liste se réduit.
 *
 * Filtrage insensible à la casse et aux accents ; quand le champ est vide, la
 * liste complète est proposée. Navigation au clavier comme ailleurs.
 */
export function SearchCombobox({
  value,
  options,
  onChange,
  placeholder = "Choisir…",
  emptyHint = "Aucun résultat pour cette recherche.",
  disabled,
  className,
  triggerClassName,
}: {
  /** Option actuellement sélectionnée (ou null si aucune). */
  value: SearchOption | null;
  /** Liste complète des choix possibles. */
  options: SearchOption[];
  onChange: (option: SearchOption | null) => void;
  placeholder?: string;
  emptyHint?: string;
  disabled?: boolean;
  className?: string;
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const needle = search
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();

  const matches = needle
    ? options.filter((option) =>
        option.label
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase()
          .includes(needle),
      )
    : options;

  return (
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
          className={cn(
            "h-10 w-full justify-between px-3 font-normal",
            triggerClassName,
          )}
        >
          <span className="flex min-w-0 items-center gap-2">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            {value ? (
              <span className="truncate">{value.label}</span>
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
            placeholder="Taper pour filtrer…"
          />
          <CommandList>
            <CommandEmpty>{emptyHint}</CommandEmpty>
            <CommandGroup>
              {matches.map((option) => (
                <CommandItem
                  key={option.value}
                  value={option.value}
                  onSelect={() => {
                    onChange(option);
                    setOpen(false);
                    setSearch("");
                  }}
                  className="gap-2"
                >
                  <Check
                    className={cn(
                      "size-4 shrink-0",
                      value?.value === option.value
                        ? "opacity-100"
                        : "opacity-0",
                    )}
                  />
                  <span className="min-w-0">
                    <span className="block truncate">{option.label}</span>
                    {option.hint ? (
                      <span className="block truncate text-xs text-muted-foreground">
                        {option.hint}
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
  );
}
