import { buildPairs } from "./badminton";
import type { TournamentSettings } from "./types";

/* -------------------------------------------------------------------------- */
/*                              Types de travail                              */
/* -------------------------------------------------------------------------- */

export type RegistrationForDraw = {
  id: string;
  name: string;
  weight: number;
  seedRank: number | null;
  gender: "female" | "male" | null;
};

export type EntryDraft = {
  id: string;
  name: string;
  registrationIds: string[];
  seedRank: number | null;
  poolIndex: number | null;
};

export type MatchDraft = {
  seq: number;
  phase: "pool" | "timed" | "bracket";
  poolIndex: number | null;
  round: number;
  label: string;
  entryA: string;
  entryB: string;
};

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID()}`;
}

export function poolLabel(index: number): string {
  return `Poule ${String.fromCharCode(65 + index)}`;
}

/* -------------------------------------------------------------------------- */
/*                          Composition des équipes                           */
/* -------------------------------------------------------------------------- */

/**
 * Transforme les inscriptions confirmées en équipes engagées.
 * Simple : une équipe par joueur. Double : paires équilibrées ou homogènes,
 * mixtes si demandé. Le reliquat (nombre impair) joue seul, comme joker.
 */
export function formEntries(
  registrations: RegistrationForDraw[],
  settings: TournamentSettings,
): EntryDraft[] {
  if (settings.discipline === "singles") {
    return registrations.map((registration) => ({
      id: newId("ent"),
      name: registration.name,
      registrationIds: [registration.id],
      seedRank: registration.seedRank,
      poolIndex: null,
    }));
  }

  const paired = buildPairs(
    registrations.map((registration) => ({
      item: registration,
      weight: registration.weight,
      gender: registration.gender,
    })),
    {
      mode: settings.pairingMode,
      teamSize: 2,
      genderAware: settings.discipline === "mixed_doubles",
    },
  );

  const entries: EntryDraft[] = paired.groups.map((group) => ({
    id: newId("ent"),
    name: group.map((member) => member.name).join(" / "),
    registrationIds: group.map((member) => member.id),
    seedRank: Math.min(...group.map((member) => member.seedRank ?? 999)),
    poolIndex: null,
  }));

  for (const leftover of paired.leftovers) {
    entries.push({
      id: newId("ent"),
      name: leftover.name,
      registrationIds: [leftover.id],
      seedRank: leftover.seedRank,
      poolIndex: null,
    });
  }

  return entries.map((entry) => ({
    ...entry,
    seedRank: entry.seedRank !== null && entry.seedRank < 999 ? entry.seedRank : null,
  }));
}

/* -------------------------------------------------------------------------- */
/*                              Répartition en poules                         */
/* -------------------------------------------------------------------------- */

/**
 * Répartit les équipes en serpentin : les têtes de série se dispersent, les
 * poules restent de taille comparable.
 */
export function distributeIntoPools(entries: EntryDraft[], poolCount: number): EntryDraft[] {
  const sorted = [...entries].sort(
    (a, b) => (a.seedRank ?? 999) - (b.seedRank ?? 999) || a.name.localeCompare(b.name, "fr"),
  );
  const count = Math.max(1, Math.min(poolCount, sorted.length || 1));
  return sorted.map((entry, index) => {
    const row = Math.floor(index / count);
    const column = index % count;
    const poolIndex = row % 2 === 0 ? column : count - 1 - column;
    return { ...entry, poolIndex };
  });
}

/* -------------------------------------------------------------------------- */
/*                            Matchs de poule                                 */
/* -------------------------------------------------------------------------- */

/** Tous les matchs d'une poule, en tourniquet (chaque équipe rencontre les autres). */
export function poolMatches(
  poolIndex: number,
  entries: EntryDraft[],
  startSeq: number,
): MatchDraft[] {
  const line: Array<{ id: string; name: string } | null> = entries.map((entry) => ({
    id: entry.id,
    name: entry.name,
  }));
  if (line.length < 2) return [];
  if (line.length % 2 === 1) line.push(null);

  const size = line.length;
  const matches: MatchDraft[] = [];
  let seq = startSeq;
  let current = [...line];

  for (let round = 1; round <= size - 1; round += 1) {
    for (let i = 0; i < size / 2; i += 1) {
      const home = current[i];
      const away = current[size - 1 - i];
      if (!home || !away) continue;
      matches.push({
        seq,
        phase: "pool",
        poolIndex,
        round,
        label: `${poolLabel(poolIndex)} · M${matches.length + 1}`,
        entryA: home.id,
        entryB: away.id,
      });
      seq += 1;
    }
    const fixed = current[0];
    const rotatable = current.slice(1);
    const last = rotatable.pop();
    current = fixed ? [fixed, ...(last ? [last] : []), ...rotatable] : current;
  }

  return matches;
}

/** Tous les matchs de poules d'un tournoi. */
export function generatePoolMatches(entries: EntryDraft[]): MatchDraft[] {
  const byPool = new Map<number, EntryDraft[]>();
  for (const entry of entries) {
    if (entry.poolIndex === null) continue;
    const list = byPool.get(entry.poolIndex) ?? [];
    list.push(entry);
    byPool.set(entry.poolIndex, list);
  }
  const matches: MatchDraft[] = [];
  for (const [poolIndex, poolEntries] of [...byPool.entries()].sort((a, b) => a[0] - b[0])) {
    matches.push(...poolMatches(poolIndex, poolEntries, matches.length));
  }
  return matches;
}

/* -------------------------------------------------------------------------- */
/*                             Ronde continue                                 */
/* -------------------------------------------------------------------------- */

/**
 * Compose la ronde suivante : mêmes paires si `pairsRotation = fixed`, sinon on
 * décale la liste pour que les joueurs changent de partenaire.
 */
export function formTimedRound(
  registrations: RegistrationForDraw[],
  settings: TournamentSettings,
  roundIndex: number,
): EntryDraft[] {
  if (registrations.length < 2) return [];
  const ordered =
    settings.pairsRotation === "rotating" && roundIndex > 0
      ? [...registrations.slice(roundIndex % registrations.length), ...registrations.slice(0, roundIndex % registrations.length)]
      : registrations;

  const pairs: EntryDraft[] = [];
  for (let index = 0; index + 1 < ordered.length; index += 2) {
    const first = ordered[index]!;
    const second = ordered[index + 1]!;
    pairs.push({
      id: newId("ent"),
      name: `${first.name} / ${second.name}`,
      registrationIds: [first.id, second.id],
      seedRank: null,
      poolIndex: null,
    });
  }
  return pairs;
}

export function timedMatchDrafts(entries: EntryDraft[], roundIndex: number, startSeq: number): MatchDraft[] {
  const drafts: MatchDraft[] = [];
  for (let index = 0; index + 1 < entries.length; index += 2) {
    const first = entries[index]!;
    const second = entries[index + 1]!;
    drafts.push({
      seq: startSeq + drafts.length,
      phase: "timed",
      poolIndex: null,
      round: roundIndex,
      label: `Ronde ${roundIndex} · M${drafts.length + 1}`,
      entryA: first.id,
      entryB: second.id,
    });
  }
  return drafts;
}

/* -------------------------------------------------------------------------- */
/*                                Classements                                 */
/* -------------------------------------------------------------------------- */

export type StandingMatch = {
  entryA: string | null;
  entryB: string | null;
  scoreA: number | null;
  scoreB: number | null;
  status: string;
};

export type Standing = {
  entryId: string;
  name: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  pointsFor: number;
  pointsAgainst: number;
  diff: number;
  rank: number;
};

/**
 * Classement d'une poule, calculé à la lecture : la base n'entretient aucun
 * compteur, donc aucun risque de dérive après une correction de score.
 */
export function computeStandings(
  entries: Array<{ id: string; name: string }>,
  matches: StandingMatch[],
  points: { win: number; draw: number; loss: number },
): Standing[] {
  const table = new Map<string, Standing>();
  for (const entry of entries) {
    table.set(entry.id, {
      entryId: entry.id,
      name: entry.name,
      played: 0,
      won: 0,
      drawn: 0,
      lost: 0,
      pointsFor: 0,
      pointsAgainst: 0,
      diff: 0,
      rank: 0,
    });
  }

  for (const match of matches) {
    if (match.status !== "finished") continue;
    if (!match.entryA || !match.entryB) continue;
    const scoreA = match.scoreA ?? 0;
    const scoreB = match.scoreB ?? 0;
    const home = table.get(match.entryA);
    const away = table.get(match.entryB);
    if (!home || !away) continue;

    home.played += 1;
    away.played += 1;
    home.pointsFor += scoreA;
    home.pointsAgainst += scoreB;
    away.pointsFor += scoreB;
    away.pointsAgainst += scoreA;

    if (scoreA === scoreB) {
      home.drawn += 1;
      away.drawn += 1;
    } else if (scoreA > scoreB) {
      home.won += 1;
      away.lost += 1;
    } else {
      away.won += 1;
      home.lost += 1;
    }
  }

  const rows = [...table.values()];
  for (const row of rows) {
    row.diff = row.pointsFor - row.pointsAgainst;
  }
  rows.sort(
    (a, b) =>
      b.won - a.won ||
      b.diff - a.diff ||
      b.pointsFor - a.pointsFor ||
      a.name.localeCompare(b.name, "fr"),
  );
  rows.forEach((row, index) => {
    row.rank = index + 1;
  });
  void points;
  return rows;
}
