"use client";

import { useId, useRef, useState } from "react";
import { Card } from "@/components/ui";
import { AutoScroll } from "@/components/screen-views";
import type { IndividualStanding } from "@/domain/standings";

const HEADERS = ["#", "Joueur", "J", "V", "N", "D", "Pts"] as const;

/** Minuscules sans accents : « Élise » se trouve en tapant « elise ». */
function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Table du classement individuel d'une ronde continue. Les lignes du joueur
 * connecté sont mises en avant quand `highlight` contient son inscription.
 * Un champ de recherche avec autocomplétion et un bouton « Mon classement »
 * permettent de retrouver directement un joueur dans une longue liste.
 */
export function IndividualRanking({
  rows,
  highlight = [],
  large = false,
  autoScroll = false,
}: {
  rows: IndividualStanding[];
  highlight?: string[];
  large?: boolean;
  autoScroll?: boolean;
}) {
  const [query, setQuery] = useState("");
  const mineRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const mine = new Set(highlight);
  const needle = normalize(query);
  const visible = needle ? rows.filter((line) => normalize(line.name).includes(needle)) : rows;
  const mineRow = rows.find((line) => mine.has(line.registrationId));

  if (rows.length === 0) {
    return (
      <Card className="p-5 text-[13.5px] text-muted">
        Le classement se remplira au premier match terminé.
      </Card>
    );
  }

  const goToMine = () => {
    setQuery("");
    window.setTimeout(() => {
      mineRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 0);
  };

  const gridCols = large
    ? "grid-cols-[3rem_minmax(0,1fr)_4rem_4rem_4rem_4rem_5rem]"
    : "grid-cols-[2rem_minmax(0,1fr)_2.5rem_2.5rem_2.5rem_2.5rem_3rem]";

  const body =
    visible.length === 0 ? (
      <p className="px-5 py-9 text-center text-sm text-muted">Aucun joueur trouvé.</p>
    ) : (
      <div className="divide-y divide-line-soft">
        {visible.map((line) => {
          const isMine = mine.has(line.registrationId);
          return (
            <div
              key={line.registrationId}
              ref={isMine ? mineRef : undefined}
              className={`grid items-center gap-2 px-5 ${large ? "py-3 text-[18px]" : "py-2.5 text-[13.5px]"} ${gridCols} ${
                isMine ? "bg-accent-soft/60 font-semibold" : ""
              }`}
            >
              <span className="text-right tabular-nums text-muted">{line.rank}</span>
              <span className="min-w-0 truncate font-medium">{line.name}</span>
              <span className="text-right tabular-nums">{line.played}</span>
              <span className="text-right tabular-nums">{line.won}</span>
              <span className="text-right tabular-nums">{line.drawn}</span>
              <span className="text-right tabular-nums">{line.lost}</span>
              <span className="text-right font-semibold tabular-nums">{line.points}</span>
            </div>
          );
        })}
      </div>
    );

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-line-soft px-5 py-3">
        <input
          type="search"
          className="input h-10 max-w-[320px] flex-1"
          placeholder="Rechercher un joueur…"
          aria-label="Rechercher un joueur dans le classement"
          list={listId}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <datalist id={listId}>
          {rows.map((line) => (
            <option key={line.registrationId} value={line.name} />
          ))}
        </datalist>
        {mineRow ? (
          <button type="button" className="btn-ghost shrink-0" onClick={goToMine}>
            Mon classement · {mineRow.rank}
            {mineRow.rank === 1 ? "er" : "e"}
          </button>
        ) : null}
        {needle ? (
          <span className="text-[12.5px] text-muted">
            {visible.length} joueur{visible.length > 1 ? "s" : ""}
          </span>
        ) : null}
      </div>
      <div
        className={`grid items-center gap-2 border-b border-line-soft px-5 py-2.5 text-[11.5px] font-semibold uppercase tracking-wide text-muted ${gridCols}`}
      >
        {HEADERS.map((label, index) => (
          <span key={label} className={index === 1 ? "min-w-0" : "text-right"}>
            {label}
          </span>
        ))}
      </div>
      {autoScroll ? <AutoScroll>{body}</AutoScroll> : body}
    </Card>
  );
}
