import { Card } from "@/components/ui";
import type { IndividualStanding } from "@/domain/standings";

const HEADERS = ["#", "Joueur", "J", "V", "N", "D", "Pts"] as const;

/**
 * Table du classement individuel d'une ronde continue. Les lignes du joueur
 * connecté sont mises en avant quand `highlight` contient son inscription.
 */
export function IndividualRanking({
  rows,
  highlight = [],
  large = false,
}: {
  rows: IndividualStanding[];
  highlight?: string[];
  large?: boolean;
}) {
  const mine = new Set(highlight);
  if (rows.length === 0) {
    return (
      <Card className="p-5 text-[13.5px] text-muted">
        Le classement se remplira au premier match terminé.
      </Card>
    );
  }
  return (
    <Card className="overflow-hidden">
      <div
        className={`grid items-center gap-2 border-b border-line-soft px-5 py-2.5 text-[11.5px] font-semibold uppercase tracking-wide text-muted ${
          large ? "grid-cols-[3rem_minmax(0,1fr)_4rem_4rem_4rem_4rem_5rem]" : "grid-cols-[2rem_minmax(0,1fr)_2.5rem_2.5rem_2.5rem_2.5rem_3rem]"
        }`}
      >
        {HEADERS.map((label, index) => (
          <span key={label} className={index === 1 ? "min-w-0" : "text-right"}>
            {label}
          </span>
        ))}
      </div>
      <div className="divide-y divide-line-soft">
        {rows.map((line) => (
          <div
            key={line.registrationId}
            className={`grid items-center gap-2 px-5 ${
              large ? "py-3 text-[18px]" : "py-2.5 text-[13.5px]"
            } ${
              large ? "grid-cols-[3rem_minmax(0,1fr)_4rem_4rem_4rem_4rem_5rem]" : "grid-cols-[2rem_minmax(0,1fr)_2.5rem_2.5rem_2.5rem_2.5rem_3rem]"
            } ${mine.has(line.registrationId) ? "bg-accent-soft/60 font-semibold" : ""}`}
          >
            <span className="text-right tabular-nums text-muted">{line.rank}</span>
            <span className="min-w-0 truncate font-medium">{line.name}</span>
            <span className="text-right tabular-nums">{line.played}</span>
            <span className="text-right tabular-nums">{line.won}</span>
            <span className="text-right tabular-nums">{line.drawn}</span>
            <span className="text-right tabular-nums">{line.lost}</span>
            <span className="text-right font-semibold tabular-nums">{line.points}</span>
          </div>
        ))}
      </div>
    </Card>
  );
}
