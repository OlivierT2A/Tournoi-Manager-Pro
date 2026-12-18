/**
 * Classement individuel d'une ronde continue.
 *
 * Les partenaires changent à chaque série : les points se comptent donc joueur
 * par joueur, pas par équipe. Chaque joueur d'une équipe reçoit les points de
 * son camp (victoire, nul, défaite selon le barème du tournoi). Le calcul se
 * fait à la lecture : une correction de score met le classement à jour sans
 * compteur à entretenir.
 */

export type RankingRegistration = { id: string; name: string };

export type RankingEntry = { id: string; memberIds: string[] };

export type RankingMatch = {
  entryA: string | null;
  entryB: string | null;
  scoreA: number | null;
  scoreB: number | null;
  status: string;
};

export type IndividualStanding = {
  registrationId: string;
  name: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  pointsFor: number;
  pointsAgainst: number;
  diff: number;
  points: number;
  rank: number;
};

export function individualStandings(
  registrations: RankingRegistration[],
  entries: RankingEntry[],
  matches: RankingMatch[],
  points: { win: number; draw: number; loss: number },
): IndividualStanding[] {
  const members = new Map(entries.map((entry) => [entry.id, entry.memberIds]));
  const table = new Map<string, IndividualStanding>();
  for (const registration of registrations) {
    table.set(registration.id, {
      registrationId: registration.id,
      name: registration.name,
      played: 0,
      won: 0,
      drawn: 0,
      lost: 0,
      pointsFor: 0,
      pointsAgainst: 0,
      diff: 0,
      points: 0,
      rank: 0,
    });
  }

  const apply = (entryId: string | null, scored: number, conceded: number, result: "won" | "drawn" | "lost") => {
    if (!entryId) return;
    for (const registrationId of members.get(entryId) ?? []) {
      const row = table.get(registrationId);
      if (!row) continue;
      row.played += 1;
      row[result] += 1;
      row.points += result === "won" ? points.win : result === "drawn" ? points.draw : points.loss;
      row.pointsFor += scored;
      row.pointsAgainst += conceded;
    }
  };

  for (const match of matches) {
    if (match.status !== "finished") continue;
    if (!match.entryA || !match.entryB) continue;
    if (match.scoreA === null || match.scoreB === null) continue;
    if (match.scoreA === match.scoreB) {
      apply(match.entryA, match.scoreA, match.scoreB, "drawn");
      apply(match.entryB, match.scoreB, match.scoreA, "drawn");
    } else if (match.scoreA > match.scoreB) {
      apply(match.entryA, match.scoreA, match.scoreB, "won");
      apply(match.entryB, match.scoreB, match.scoreA, "lost");
    } else {
      apply(match.entryB, match.scoreB, match.scoreA, "won");
      apply(match.entryA, match.scoreA, match.scoreB, "lost");
    }
  }

  const rows = [...table.values()];
  for (const row of rows) row.diff = row.pointsFor - row.pointsAgainst;
  rows.sort(
    (a, b) =>
      b.points - a.points ||
      b.won - a.won ||
      b.diff - a.diff ||
      a.name.localeCompare(b.name, "fr"),
  );
  rows.forEach((row, index) => {
    row.rank = index + 1;
  });
  return rows;
}
