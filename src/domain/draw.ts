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
  /** Joueur sans partenaire (nombre impair) : il complète une paire. */
  isJoker: boolean;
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
      isJoker: false,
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
    isJoker: false,
  }));

  // Nombre impair de joueurs : le joueur sans partenaire devient joker. Avec
  // les jokers autorisés, il complète la paire la plus légère et joue
  // normalement ; le classement reste celui de la paire, il n'a pas de ligne à
  // lui. Sinon il ne joue pas, et n'entre ni dans une poule ni dans un tableau.
  const weights = paired.groups.map((group) =>
    group.reduce((total, member) => total + member.weight, 0),
  );
  for (const leftover of paired.leftovers) {
    if (settings.allowJokers && entries.length > 0) {
      let target = 0;
      for (let index = 1; index < weights.length; index += 1) {
        if (weights[index]! < weights[target]!) target = index;
      }
      weights[target]! += leftover.weight;
      const entry = entries[target]!;
      entry.registrationIds = [...entry.registrationIds, leftover.id];
      entry.name = `${entry.name} + ${leftover.name} (joker)`;
      entry.isJoker = true;
      continue;
    }
    entries.push({
      id: newId("ent"),
      name: `${leftover.name} (joker)`,
      registrationIds: [leftover.id],
      seedRank: leftover.seedRank,
      poolIndex: null,
      isJoker: true,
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
    // Tourniquet : la première équipe reste en place, les autres tournent
    // d'un cran. Le créneau vide (nombre impair) doit tourner avec elles : le
    // retirer ferait rejouer les mêmes paires et laisserait une équipe de côté.
    const fixed = current[0]!;
    const rotatable = current.slice(1);
    const last = rotatable.pop();
    if (last !== undefined) current = [fixed, last, ...rotatable];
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
 * Programme « tourniquet » des partenaires (méthode du cercle) : chaque joueur
 * change de partenaire à chaque ronde et retrouve chaque autre joueur une seule
 * fois avant que le cycle ne recommence. Un effectif impair laisse un joueur au
 * repos par ronde, à tour de rôle.
 */
function partnerRounds(count: number): Array<Array<[number, number]>> {
  const rotation = Array.from({ length: count }, (_, index) => index);
  if (count % 2 === 1) rotation.push(-1);
  const size = rotation.length;
  const rounds: Array<Array<[number, number]>> = [];

  for (let round = 0; round < size - 1; round += 1) {
    const pairs: Array<[number, number]> = [];
    for (let index = 0; index < size / 2; index += 1) {
      const a = rotation[index]!;
      const b = rotation[size - 1 - index]!;
      if (a >= 0 && b >= 0) pairs.push([a, b]);
    }
    rounds.push(pairs);
    const fixed = rotation[0]!;
    const rest = rotation.slice(1);
    const last = rest.pop();
    if (last !== undefined) rest.unshift(last);
    rotation.splice(0, rotation.length, fixed, ...rest);
  }
  return rounds;
}

/**
 * Compose la ronde suivante : mêmes paires si `pairsRotation = fixed`, sinon le
 * tourniquet garantit un nouveau partenaire à chaque ronde. Les paires fixes
 * suivent le même équilibrage par poids que les poules ; le joueur en trop
 * (nombre impair) ne joue pas cette ronde.
 */
export function formTimedRound(
  registrations: RegistrationForDraw[],
  settings: TournamentSettings,
  roundIndex: number,
): EntryDraft[] {
  if (registrations.length < 2) return [];

  const makeEntry = (first: RegistrationForDraw, second: RegistrationForDraw): EntryDraft => ({
    id: newId("ent"),
    name: `${first.name} / ${second.name}`,
    registrationIds: [first.id, second.id],
    seedRank: null,
    poolIndex: null,
    isJoker: false,
  });

  if (settings.pairsRotation === "rotating" && registrations.length >= 4) {
    const schedule = partnerRounds(registrations.length);
    const round = schedule[roundIndex % schedule.length] ?? [];
    return round.map(([a, b]) => makeEntry(registrations[a]!, registrations[b]!));
  }

  // Paires fixes : même règle que les poules. Les joueurs sont pesés, puis
  // associés selon le mode choisi (équilibré : le plus fort avec le plus
  // faible ; homogène : niveaux voisins). La composition ne bouge pas d'une
  // ronde à l'autre.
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
  return paired.groups
    .filter((group) => group.length === 2)
    .map((group) => makeEntry(group[0]!, group[1]!));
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
