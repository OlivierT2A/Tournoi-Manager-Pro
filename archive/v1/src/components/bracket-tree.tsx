import { Badge } from "@/components/ui/badge";
import {
  type MatchRow,
  type TournamentSettings,
  shortName,
} from "@/lib/tournament";
import { cn } from "@/lib/utils";
import { Check, GitBranch, Trophy } from "lucide-react";

export type QualificationColumn = {
  label: string;
  names: string[];
};

function MatchSide({
  name,
  score,
  isWinner,
  decided,
}: {
  name: string | null;
  score: number | null;
  isWinner: boolean;
  decided: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm",
        isWinner && "bg-highlight/20 font-semibold",
      )}
    >
      <span
        className={cn(
          "truncate",
          !name && "text-muted-foreground italic",
          decided && !isWinner && "text-muted-foreground",
        )}
      >
        {name ? shortName(name) : "En attente"}
      </span>
      <span
        className={cn(
          "shrink-0 font-display text-sm",
          score === null ? "text-muted-foreground" : "font-bold",
        )}
      >
        {score ?? "–"}
      </span>
    </div>
  );
}

function MatchCard({
  match,
  onSelect,
  isFirstRound,
  isLastRound,
  interactive,
}: {
  match: MatchRow;
  onSelect?: (match: MatchRow) => void;
  isFirstRound: boolean;
  isLastRound: boolean;
  interactive: boolean;
}) {
  const decided = match.status === "finished";
  const isFinal = isLastRound;

  return (
    <div className="relative">
      <button
        type="button"
        disabled={!interactive}
        onClick={() => onSelect?.(match)}
        className={cn(
          "w-full rounded-lg border bg-card p-1.5 text-left transition-colors",
          interactive && "cursor-pointer hover:border-primary hover:bg-accent",
          isFinal ? "border-highlight/80" : "border-border",
          !interactive && "cursor-default",
        )}
      >
        <div className="flex items-center justify-between gap-2 px-1.5 pb-1">
          <span className="flex items-center gap-1 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
            {isFinal ? (
              <Trophy className="size-3 text-highlight" />
            ) : (
              <GitBranch className="size-3" />
            )}
            {match.label}
          </span>
          <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
            M{match.order}
            {decided ? <Check className="size-3 text-primary" /> : null}
          </span>
        </div>
        <MatchSide
          name={match.entryAName}
          score={match.scoreA}
          isWinner={Boolean(match.winner && match.entryA === match.winner)}
          decided={decided}
        />
        <MatchSide
          name={match.entryBName}
          score={match.scoreB}
          isWinner={Boolean(match.winner && match.entryB === match.winner)}
          decided={decided}
        />
      </button>

      {!isLastRound ? (
        <span className="absolute top-1/2 -right-4 h-px w-4 bg-border" />
      ) : null}
      {!isFirstRound ? (
        <span className="absolute top-1/2 -left-4 h-px w-4 bg-border" />
      ) : null}
    </div>
  );
}

/**
 * The match tree: the pools column feeds the first bracket round, and each
 * round feeds the next one until the final.
 */
export function BracketTree({
  matches,
  settings,
  qualification,
  onSelectMatch,
}: {
  matches: MatchRow[];
  settings: TournamentSettings;
  qualification?: QualificationColumn[];
  onSelectMatch?: (match: MatchRow) => void;
}) {
  const bracket = matches
    .filter((match) => match.phase === "bracket")
    .sort((a, b) => a.order - b.order);
  if (bracket.length === 0) return null;

  const rounds: MatchRow[][] = [];
  for (const match of bracket) {
    if (!rounds[match.round - 1]) rounds[match.round - 1] = [];
    rounds[match.round - 1].push(match);
  }

  const firstRoundSize = rounds[0]?.length ?? 1;
  const minHeight = `${Math.max(1, firstRoundSize) * 5.5}rem`;

  return (
    <div className="flex w-full gap-8 overflow-x-auto pb-2">
      {qualification && qualification.length > 0 ? (
        <div className="flex min-w-44 flex-col">
          <p className="mb-3 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Poules
          </p>
          <div className="flex flex-1 flex-col justify-around gap-2">
            {qualification.map((pool) => (
              <div
                key={pool.label}
                className="rounded-lg border border-border bg-brand-soft/50 p-2.5"
              >
                <p className="text-xs font-semibold">
                  Poule {pool.label}
                </p>
                <ul className="mt-1.5 space-y-1">
                  {pool.names.map((name) => (
                    <li
                      key={name}
                      className="truncate text-xs text-muted-foreground"
                    >
                      {shortName(name)}
                    </li>
                  ))}
                </ul>
                <span className="mt-2 block text-[10px] text-muted-foreground">
                  Qualifiés : {pool.names.length}
                </span>
              </div>
            ))}
          </div>
          <span className="mt-2 block text-center text-[10px] text-muted-foreground">
            {settings.qualifiersPerPool} premiers par poule
          </span>
        </div>
      ) : null}

      {rounds.map((round, roundIndex) => {
        const isFirstRound = roundIndex === 0;
        const isLastRound = roundIndex === rounds.length - 1;
        const pairs: MatchRow[][] = [];
        for (let index = 0; index < round.length; index += 2) {
          pairs.push(round.slice(index, index + 2));
        }

        return (
          <div
            key={roundIndex}
            className="flex min-w-52 flex-col"
            style={{ minHeight }}
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {round[0]?.label ?? `Tour ${roundIndex + 1}`}
              </p>
              {isLastRound ? (
                <Badge className="bg-highlight text-highlight-foreground">
                  Finale
                </Badge>
              ) : null}
            </div>
            <div className="flex flex-1 flex-col justify-around">
              {pairs.map((pair, pairIndex) => (
                <div
                  key={pairIndex}
                  className="relative flex flex-1 flex-col justify-around py-1"
                >
                  {pair.map((match) => (
                    <MatchCard
                      key={match._id}
                      match={match}
                      onSelect={onSelectMatch}
                      isFirstRound={isFirstRound}
                      isLastRound={isLastRound}
                      interactive={Boolean(onSelectMatch)}
                    />
                  ))}
                  {!isLastRound && pair.length === 2 ? (
                    <span className="absolute top-1/4 -right-4 bottom-1/4 w-px bg-border" />
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
