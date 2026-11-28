import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { formatWeight } from "@/lib/badminton";
import {
  poolText,
  type IndividualRow,
  type InterclubRow,
  type StandingRow,
  type TournamentSettings,
} from "@/lib/tournament";
import { cn } from "@/lib/utils";
import { useQuery } from "convex/react";
import { Loader2, Medal, Trophy } from "lucide-react";

function Row({
  row,
  qualifies,
  showRank,
}: {
  row: StandingRow;
  qualifies: boolean;
  showRank: boolean;
}) {
  return (
    <TableRow className={cn(qualifies && "bg-highlight/12")}>
      {showRank ? (
        <TableCell className="pl-4">
          <span
            className={cn(
              "flex size-6 items-center justify-center rounded-full text-xs font-bold",
              qualifies
                ? "bg-highlight text-highlight-foreground"
                : "bg-muted text-muted-foreground",
            )}
          >
            {row.rank}
          </span>
        </TableCell>
      ) : (
        <TableCell className="pl-4 font-medium">{row.rank}</TableCell>
      )}
      <TableCell className="font-medium">
        {row.name}
        {qualifies ? (
          <Badge className="ml-2 bg-highlight text-highlight-foreground">
            Qualifié
          </Badge>
        ) : null}
      </TableCell>
      <TableCell className="text-sm text-muted-foreground">{row.played}</TableCell>
      <TableCell className="text-sm text-muted-foreground">{row.wins}</TableCell>
      <TableCell className="text-sm text-muted-foreground">{row.draws}</TableCell>
      <TableCell className="text-sm text-muted-foreground">{row.losses}</TableCell>
      <TableCell className="text-sm text-muted-foreground">
        {row.setsFor}–{row.setsAgainst}
      </TableCell>
      <TableCell className="font-display font-bold">{row.points}</TableCell>
    </TableRow>
  );
}

/** Classement individuel d'une ronde continue, jokers exclus du barème. */
function IndividualTable({ rows }: { rows: IndividualRow[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="pl-4">Rang</TableHead>
          <TableHead>Joueur</TableHead>
          <TableHead>Classement</TableHead>
          <TableHead>Poids</TableHead>
          <TableHead>J</TableHead>
          <TableHead>V</TableHead>
          <TableHead>N</TableHead>
          <TableHead>D</TableHead>
          <TableHead>Pts</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.registrationId}>
            <TableCell className="pl-4">
              <span
                className={cn(
                  "flex size-6 items-center justify-center rounded-full text-xs font-bold",
                  row.rank === 1
                    ? "bg-highlight text-highlight-foreground"
                    : "bg-muted text-muted-foreground",
                )}
              >
                {row.rank}
              </span>
            </TableCell>
            <TableCell className="font-medium">
              {row.name}
              {row.isJoker ? (
                <Badge className="ml-2 bg-brand-soft text-primary">Joker</Badge>
              ) : null}
            </TableCell>
            <TableCell className="text-sm text-muted-foreground">
              {row.level ?? "Non classé"}
            </TableCell>
            <TableCell className="font-display text-sm font-semibold">
              {formatWeight(row.weight)}
            </TableCell>
            <TableCell className="text-sm text-muted-foreground">
              {row.played}
            </TableCell>
            <TableCell className="text-sm text-muted-foreground">
              {row.wins}
            </TableCell>
            <TableCell className="text-sm text-muted-foreground">
              {row.draws}
            </TableCell>
            <TableCell className="text-sm text-muted-foreground">
              {row.losses}
            </TableCell>
            <TableCell className="font-display font-bold">{row.points}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** Classement par équipes d'un tournoi interéquipes. */
function TeamsTable({ rows }: { rows: InterclubRow[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="pl-4">Rang</TableHead>
          <TableHead>Équipe</TableHead>
          <TableHead>Rencontres</TableHead>
          <TableHead>V</TableHead>
          <TableHead>N</TableHead>
          <TableHead>D</TableHead>
          <TableHead>Matchs</TableHead>
          <TableHead>Pts</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.entryId}>
            <TableCell className="pl-4">
              <span
                className={cn(
                  "flex size-6 items-center justify-center rounded-full text-xs font-bold",
                  row.rank === 1
                    ? "bg-highlight text-highlight-foreground"
                    : "bg-muted text-muted-foreground",
                )}
              >
                {row.rank}
              </span>
            </TableCell>
            <TableCell className="font-medium">
              {row.name}
              {row.rank === 1 && row.points > 0 ? (
                <Badge className="ml-2 bg-highlight text-highlight-foreground">
                  <Medal className="size-3" />
                  Leader
                </Badge>
              ) : null}
            </TableCell>
            <TableCell className="text-sm text-muted-foreground">
              {row.encountersPlayed}
            </TableCell>
            <TableCell className="text-sm text-muted-foreground">
              {row.encountersWon}
            </TableCell>
            <TableCell className="text-sm text-muted-foreground">
              {row.encountersDrawn}
            </TableCell>
            <TableCell className="text-sm text-muted-foreground">
              {row.encountersLost}
            </TableCell>
            <TableCell className="text-sm text-muted-foreground">
              {row.matchWins}–{row.matchLosses}
            </TableCell>
            <TableCell className="font-display font-bold">{row.points}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function barèmeLine(settings: TournamentSettings): string {
  if (settings.format === "interclub") {
    return `Rencontre gagnée : ${settings.interclubWin} points · match nul : ${settings.interclubDraw} · défaite : ${settings.interclubLoss}.`;
  }
  if (settings.scoringMode === "federal") {
    return "Barème fédéral : chaque victoire rapporte les points du classement de l'adversaire, selon la grille du tournoi. Aucune pondération supplémentaire.";
  }
  return `Barème : ${settings.pointsWin} point${settings.pointsWin > 1 ? "s" : ""} par victoire, ${settings.pointsDraw} par match nul, ${settings.pointsLoss} par défaite.`;
}

export function StandingsPanel({
  tournamentId,
  settings,
}: {
  tournamentId: Id<"tournaments">;
  settings: TournamentSettings;
}) {
  const standings = useQuery(api.matches.standings, { tournamentId });

  if (standings === undefined) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-2xl border border-border bg-card px-4 py-14 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        Calcul du classement…
      </div>
    );
  }

  if (standings === null) {
    return (
      <div className="rounded-2xl border border-border bg-card px-4 py-14 text-center text-sm text-muted-foreground">
        Classement indisponible : ce tournoi n'existe plus.
      </div>
    );
  }

  const hasPools = standings.pools.length > 0;
  const isTimed = settings.format === "timed";
  const isInterclub = settings.format === "interclub";
  const isChampionship = settings.format === "championship";
  const openLadders = (settings.leagueDisciplines ?? []).filter(
    (item) => item === "singles" || item === "doubles",
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-2xl border border-border bg-card p-4">
        <h2 className="flex items-center gap-2 text-base font-bold tracking-tight">
          <Trophy className="size-4 text-primary" />
          {isTimed
            ? "Classement individuel"
            : isInterclub
              ? "Classement par équipes"
              : isChampionship
                ? "Classement du championnat"
                : "Classement du tournoi"}
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          {isTimed
            ? "Les points sont crédités joueur par joueur : les points d'un joker ne sont ni gagnés ni perdus."
            : isChampionship
              ? `Un classement par tableau, joueur par joueur et sans distinction de sexe. ${barèmeLine(settings)}`
              : barèmeLine(settings)}
        </p>
      </div>

      {isChampionship
        ? openLadders.map((ladder) => (
            <div
              key={ladder}
              className="rounded-2xl border border-border bg-card"
            >
              <div className="border-b border-border px-4 py-3">
                <h3 className="text-sm font-bold tracking-tight">
                  {ladder === "singles" ? "Tableau simple" : "Tableau double"}
                </h3>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Mis à jour à chaque match validé.
                </p>
              </div>
              {(ladder === "singles"
                ? standings.singles
                : standings.doubles
              ).length === 0 ? (
                <div className="px-4 py-14 text-center text-sm text-muted-foreground">
                  Aucun joueur classé pour l'instant.
                </div>
              ) : (
                <IndividualTable
                  rows={
                    ladder === "singles"
                      ? standings.singles
                      : standings.doubles
                  }
                />
              )}
            </div>
          ))
        : null}

      {isInterclub ? (
        <div className="rounded-2xl border border-border bg-card">
          <div className="border-b border-border px-4 py-3">
            <h3 className="text-sm font-bold tracking-tight">
              Points de rencontre
            </h3>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Une rencontre compte dès que tous ses matchs sont saisis.
            </p>
          </div>
          {standings.teams.length === 0 ? (
            <div className="px-4 py-14 text-center text-sm text-muted-foreground">
              Aucune équipe engagée.
            </div>
          ) : (
            <TeamsTable rows={standings.teams} />
          )}
        </div>
      ) : null}

      {hasPools ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {standings.pools.map((pool) => (
            <div
              key={pool.poolIndex}
              className="rounded-2xl border border-border bg-card"
            >
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <h3 className="text-sm font-bold tracking-tight">
                  Poule {poolText(pool.poolIndex)}
                </h3>
                <span className="text-[11px] text-muted-foreground">
                  {settings.qualifiersPerPool} qualifié
                  {settings.qualifiersPerPool > 1 ? "s" : ""}
                </span>
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Rang</TableHead>
                    <TableHead>Équipe</TableHead>
                    <TableHead>J</TableHead>
                    <TableHead>V</TableHead>
                    <TableHead>N</TableHead>
                    <TableHead>D</TableHead>
                    <TableHead>Manches</TableHead>
                    <TableHead>Pts</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pool.rows.map((row) => (
                    <Row
                      key={row.entryId}
                      row={row}
                      qualifies={row.rank <= settings.qualifiersPerPool}
                      showRank
                    />
                  ))}
                </TableBody>
              </Table>
            </div>
          ))}
        </div>
      ) : null}

      {isTimed ? (
        <div className="rounded-2xl border border-border bg-card">
          <div className="border-b border-border px-4 py-3">
            <h3 className="text-sm font-bold tracking-tight">
              Joueurs classés
            </h3>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {standings.individual.length} joueur
              {standings.individual.length > 1 ? "s" : ""} dans la ronde
              continue.
            </p>
          </div>
          {standings.individual.length === 0 ? (
            <div className="px-4 py-14 text-center text-sm text-muted-foreground">
              Aucun joueur inscrit pour l'instant.
            </div>
          ) : (
            <IndividualTable rows={standings.individual} />
          )}
        </div>
      ) : null}

      {!isTimed && !isInterclub && !isChampionship ? (
        <div className="rounded-2xl border border-border bg-card">
          <div className="border-b border-border px-4 py-3">
            <h3 className="text-sm font-bold tracking-tight">
              Classement général
            </h3>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Tous les matchs saisis, toutes phases confondues.
            </p>
          </div>
          {standings.overall.length === 0 ? (
            <div className="px-4 py-14 text-center text-sm text-muted-foreground">
              Aucun match joué pour le moment.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Rang</TableHead>
                  <TableHead>Équipe</TableHead>
                  <TableHead>J</TableHead>
                  <TableHead>V</TableHead>
                  <TableHead>N</TableHead>
                  <TableHead>D</TableHead>
                  <TableHead>Manches</TableHead>
                  <TableHead>Pts</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {standings.overall.map((row) => (
                  <Row
                    key={row.entryId}
                    row={row}
                    qualifies={hasPools && row.rank === 1}
                    showRank={false}
                  />
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      ) : null}
    </div>
  );
}
