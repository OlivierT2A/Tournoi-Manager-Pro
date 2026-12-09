import { Card } from "@/components/ui";
import type { MatchRecord } from "@/lib/queries";

/** Arbre à élimination directe : une colonne par tour, du premier au final. */
export function BracketView({ matches }: { matches: MatchRecord[] }) {
  const bracket = matches.filter((match) => match.phase === "bracket");
  if (bracket.length === 0) return null;

  const rounds = [...new Set(bracket.map((match) => match.round))].sort((a, b) => a - b);

  return (
    <div>
      <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-3">
        {rounds.map((round) => {
          const roundMatches = bracket.filter((match) => match.round === round);
          return (
            <Card key={round}>
              <div className="border-b border-line-soft px-4 py-3 text-[13px] font-semibold">
                {roundMatches[0]?.label ?? `Tour ${round}`}
              </div>
              <div className="divide-y divide-line-soft">
                {roundMatches.map((match) => {
                  const finished = match.status === "finished";
                  const homeWin = finished && (match.score_a ?? 0) > (match.score_b ?? 0);
                  const awayWin = finished && (match.score_b ?? 0) > (match.score_a ?? 0);
                  return (
                    <div key={match.id} className="px-4 py-2.5 text-[13px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className={homeWin ? "truncate font-semibold" : "truncate text-muted"}>
                          {match.entry_a_name ?? "À déterminer"}
                        </span>
                        <span className="tabular-nums">{match.score_a ?? "–"}</span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        <span className={awayWin ? "truncate font-semibold" : "truncate text-muted"}>
                          {match.entry_b_name ?? "À déterminer"}
                        </span>
                        <span className="tabular-nums">{match.score_b ?? "–"}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          );
        })}
      </div>
      <p className="mt-2 text-[12.5px] text-muted">
        Le vainqueur passe au tour suivant. Une équipe sans adversaire est exemptée et monte directement.
      </p>
    </div>
  );
}
