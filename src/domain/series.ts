/**
 * Règles de déroulement d'un tournoi, sans accès à la base.
 *
 * Une **ronde** est un numéro de tirage : chaque joueur y joue un match.
 * Une **série** est l'unité de temps : un chrono commun, des matchs sur les
 * terrains, une fin commune. Une ronde se joue donc parfois en plusieurs
 * séries quand il y a moins de terrains que de matchs, et une série peut
 * réunir les derniers matchs d'une ronde et les premiers de la suivante pour
 * ne pas laisser un terrain vide. La liaison se fait par `matches.series_id`,
 * le numéro affiché par `series.ordinal`.
 */

export const SERIES_PHASES = ["pool", "timed", "bracket"] as const;
export type SeriesPhase = (typeof SERIES_PHASES)[number];

export type SeriesRow = {
  id: string;
  phase: SeriesPhase;
  round: number;
  ordinal?: number | null;
  starts_at: number | null;
  ends_at: number | null;
  closed_at: number | null;
  mixed_confirmed: number;
};

export type SeriesMatch = {
  id: string;
  phase: string;
  round: number;
  series_id?: string | null;
  seq?: number;
  status: "scheduled" | "running" | "finished";
  court: number | null;
  score_a: number | null;
  score_b: number | null;
  entry_a?: string | null;
  entry_b?: string | null;
  forfeit_side?: "A" | "B" | null;
};

export type SeriesSlot = {
  id: string | null;
  phase: SeriesPhase;
  /** Ronde la plus ancienne de la série : sert d'ordre et de repli. */
  round: number;
  /** Numéro affiché de la série dans le tournoi (1, 2, 3…). */
  ordinal: number;
  /** Rondes représentées dans cette série, dans l'ordre. */
  rounds: number[];
  starts_at: number | null;
  ends_at: number | null;
  closed_at: number | null;
  matches: SeriesMatch[];
  total: number;
  finished: number;
  running: number;
  missing: number;
  /** La série est close par l'organisation : elle ne bloque plus la suivante. */
  done: boolean;
  /** Le chrono est parti. */
  started: boolean;
};

export function seriesPhase(value: string): SeriesPhase {
  return value === "bracket" || value === "timed" ? value : "pool";
}

/** Poules d'abord, puis le tableau ; la ronde continue est seule dans son format. */
export function phaseRank(phase: SeriesPhase): number {
  return phase === "pool" ? 0 : phase === "timed" ? 0 : 1;
}

function orderOf(item: { phase: SeriesPhase; round: number; ordinal?: number | null }): number {
  return item.ordinal && item.ordinal > 0 ? item.ordinal : item.round;
}

export function sortSeries<T extends { phase: SeriesPhase; round: number; ordinal?: number | null }>(
  items: T[],
): T[] {
  return [...items].sort(
    (a, b) => phaseRank(a.phase) - phaseRank(b.phase) || orderOf(a) - orderOf(b) || a.round - b.round,
  );
}

function summarize(
  row: Pick<SeriesRow, "phase" | "round" | "starts_at" | "ends_at" | "closed_at"> & {
    id: string | null;
    ordinal?: number | null;
    mixed_confirmed?: number;
  },
  matches: SeriesMatch[],
): SeriesSlot {
  const finished = matches.filter((match) => match.status === "finished").length;
  const running = matches.filter((match) => match.status === "running").length;
  const rounds = [...new Set(matches.map((match) => match.round))].sort((a, b) => a - b);
  return {
    id: row.id ?? null,
    phase: row.phase,
    round: row.round,
    ordinal: orderOf(row),
    rounds: rounds.length > 0 ? rounds : [row.round],
    starts_at: row.starts_at ?? null,
    ends_at: row.ends_at ?? null,
    closed_at: row.closed_at ?? null,
    matches,
    total: matches.length,
    finished,
    running,
    missing: matches.length - finished,
    // Une série arrêtée avant son terme reste close : ses matchs sans score ne
    // doivent pas retenir les terrains ni bloquer la série suivante.
    done: row.closed_at !== null,
    started: row.starts_at !== null,
  };
}

/**
 * Assemble les séries d'un tournoi : chaque ligne de `series` reçoit les matchs
 * qui la désignent par `series_id`. Un match sans série (ancien tournoi) forme
 * quand même une série lisible, à partir de sa ronde.
 */
export function buildSeriesBoard(rows: SeriesRow[], matches: SeriesMatch[]): SeriesSlot[] {
  const known = new Set(rows.map((row) => row.id));
  const bySeries = new Map<string, SeriesMatch[]>();
  // Lignes qui portent au moins un match par `series_id` : une série neuve. Les
  // autres sont d'anciennes données, rattachées à leurs matchs par la ronde.
  const linked = new Set<string>();
  const pending: SeriesMatch[] = [];
  for (const match of matches) {
    const key = match.series_id ?? null;
    if (key !== null && known.has(key)) {
      bySeries.set(key, [...(bySeries.get(key) ?? []), match]);
      linked.add(key);
      continue;
    }
    pending.push(match);
  }

  // Matchs sans lien : ils rejoignent la ligne de leur ronde si cette ligne
  // n'est pas déjà reliée à une série. En ronde continue, un match sans lien
  // sur une ronde déjà reliée est un match de la file : il attend sa série et
  // ne s'affiche pas dans une série.
  const legacy = new Map<string, SeriesMatch[]>();
  for (const match of pending) {
    const phase = seriesPhase(match.phase);
    const owner = rows.find(
      (row) => !linked.has(row.id) && row.phase === phase && row.round === match.round,
    );
    if (owner) {
      bySeries.set(owner.id, [...(bySeries.get(owner.id) ?? []), match]);
      continue;
    }
    if (phase === "timed") continue;
    const fallback = `${phase}:${match.round}`;
    legacy.set(fallback, [...(legacy.get(fallback) ?? []), match]);
  }

  const slots = rows.map((row) => summarize(row, bySeries.get(row.id) ?? []));

  // Séries vues par les matchs mais absentes de la table : on les ajoute en
  // lecture seule, sans chrono, pour qu'aucun match ne disparaisse de l'écran.
  for (const [, list] of legacy) {
    const phase = seriesPhase(list[0]!.phase);
    slots.push(
      summarize({ id: null, phase, round: list[0]!.round, starts_at: null, ends_at: null, closed_at: null }, list),
    );
  }

  return sortSeries(slots).filter((slot) => slot.total > 0);
}

/** Clés des matchs d'une série : sert aux pages pour filtrer leur liste. */
export function seriesMatchIds(slot: SeriesSlot | null): Set<string> {
  return new Set(slot ? slot.matches.map((match) => match.id) : []);
}

/** « Ronde 3 » ou « Rondes 3 et 4 » : les rondes réunies dans une série. */
export function roundsLabel(slot: SeriesSlot): string {
  if (slot.rounds.length === 0) return "";
  if (slot.rounds.length === 1) return `Ronde ${slot.rounds[0]}`;
  return `Rondes ${slot.rounds.join(" et ")}`;
}

export type SeriesBoard = {
  /** Dernière série close, avec ses scores : reste affichée pendant la suivante. */
  previous: SeriesSlot | null;
  /** Série en cours : chrono parti, pas encore close. */
  current: SeriesSlot | null;
  /** Série préparée, pas encore lancée. */
  next: SeriesSlot | null;
};

/**
 * Découpe le tournoi en trois blocs pour l'écran public et la fiche orga.
 * `previous` est la dernière série close, `current` la première non close,
 * `next` la première série sans chrono après celle en cours.
 */
export function seriesBoard(slots: SeriesSlot[]): SeriesBoard {
  const ordered = sortSeries(slots).filter((slot) => slot.total > 0);
  const current = ordered.find((slot) => !slot.done) ?? null;
  const previous =
    [...ordered].reverse().find((slot) => slot.done) ?? null;
  // La suivante se lit dans l'ordre des séries (numéro affiché), pas dans
  // celui des rondes : une série peut porter la même ronde qu'une autre.
  const next =
    current === null
      ? null
      : (ordered.find(
          (slot) =>
            phaseRank(slot.phase) > phaseRank(current.phase) ||
            (slot.phase === current.phase && slot.ordinal > current.ordinal),
        ) ?? null);
  return { previous, current, next };
}

/** Régénération permise tant qu'aucun match de la série n'a démarré. */
export function canRegenerate(slot: SeriesSlot): boolean {
  if (slot.started) return false;
  return slot.matches.every(
    (match) => match.status === "scheduled" && match.score_a === null && match.score_b === null,
  );
}

/** Clôture possible seulement quand chaque match a un score (ou un forfait). */
export function canClose(slot: SeriesSlot): boolean {
  return slot.total > 0 && slot.missing === 0 && slot.closed_at === null;
}

/**
 * Arrêt anticipé : l'organisation peut arrêter une série avant la fin du
 * chrono, même si des scores manquent. Les matchs sans score restent à saisir.
 */
export function canStop(slot: SeriesSlot): boolean {
  return slot.total > 0 && slot.closed_at === null;
}

/** Matchs encore sans score : la liste à réclamer avant de clore. */
export function missingScoreMatches(slot: SeriesSlot): SeriesMatch[] {
  return slot.matches.filter((match) => match.status !== "finished");
}

/**
 * Départ possible : aucune série n'est en cours et la précédente est close.
 *
 * Une série close ne retient plus les terrains : sa clôture (ou son arrêt) a
 * coupé son chrono. On ne relit donc pas `ends_at`, qui peut rester dans le
 * futur sur une série close trop tôt ou sur d'anciennes données, et bloquait
 * alors le départ de la série suivante sans aucun moyen de le forcer.
 */
export function canStart(slot: SeriesSlot, previous: SeriesSlot | null): boolean {
  if (slot.started || slot.done || slot.total === 0) return false;
  // Tous les scores sont déjà là : la série attend sa clôture, pas un départ.
  if (slot.missing === 0) return false;
  if (!previous) return true;
  return previous.closed_at !== null;
}

export function clockRemainingMs(endsAt: number | null, now: number): number {
  if (endsAt === null) return 0;
  return Math.max(0, endsAt - now);
}

/** `mm:ss`, prêt pour une projection. */
export function clockLabel(remainingMs: number): string {
  const total = Math.max(0, Math.floor(remainingMs / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/**
 * Numéro de terrain proposé pour chaque match encore à lancer : le premier
 * terrain libre de la série, un match différent par terrain. Le numéro part
 * directement dans le champ du formulaire, l'organisation peut le changer.
 */
export function freeCourtNumbers(
  matches: Array<{ id: string; status: string; court: number | null }>,
  courtCount: number,
  alreadyBusy: Set<number> = new Set(),
): Map<string, number> {
  const busy = new Set(alreadyBusy);
  for (const match of matches) {
    if (match.status === "running" && typeof match.court === "number" && match.court >= 1) {
      busy.add(match.court);
    }
  }
  const suggestions = new Map<string, number>();
  for (const match of matches) {
    if (match.status !== "scheduled" || match.court !== null) continue;
    let free: number | null = null;
    for (let court = 1; court <= courtCount; court += 1) {
      if (!busy.has(court)) {
        free = court;
        break;
      }
    }
    if (free === null) continue;
    suggestions.set(match.id, free);
    busy.add(free);
  }
  return suggestions;
}

/**
 * Terrains occupés par un match en cours, toutes séries confondues : une série
 * peut se terminer sur un terrain pendant que la suivante a déjà pris les
 * autres.
 */
export function busyCourtNumbers(
  matches: Array<{ status: string; court: number | null }>,
): Set<number> {
  const busy = new Set<number>();
  for (const match of matches) {
    if (match.status === "running" && typeof match.court === "number" && match.court >= 1) {
      busy.add(match.court);
    }
  }
  return busy;
}

/** Fin du temps de jeu d'un match, compté depuis son départ réel. */
export function matchEndsAt(startedAt: number | null, durationMinutes: number): number | null {
  if (startedAt === null) return null;
  return startedAt + Math.max(1, durationMinutes) * 60_000;
}

/** Joueurs encore sur un terrain, d'après les membres de chaque équipe. */
export function busyPlayerIds(
  matches: Array<{ status: string; entry_a?: string | null; entry_b?: string | null }>,
  members: Map<string, string[]>,
): Set<string> {
  const busy = new Set<string>();
  for (const match of matches) {
    if (match.status !== "running") continue;
    for (const entryId of [match.entry_a, match.entry_b]) {
      if (!entryId) continue;
      for (const registrationId of members.get(entryId) ?? []) busy.add(registrationId);
    }
  }
  return busy;
}

/**
 * Un match peut partir sur un terrain libre quand aucun de ses joueurs n'est
 * déjà en train de jouer. C'est la règle qui autorise la série suivante à
 * démarrer pendant les derniers matchs de la précédente.
 */
export function playersFree(
  match: { entry_a?: string | null; entry_b?: string | null },
  members: Map<string, string[]>,
  busy: Set<string>,
): boolean {
  const entries = [match.entry_a, match.entry_b].filter((value): value is string => Boolean(value));
  if (entries.length === 0) return false;
  for (const entryId of entries) {
    const people = members.get(entryId) ?? [];
    if (people.length === 0) return false;
    if (people.some((registrationId) => busy.has(registrationId))) return false;
  }
  return true;
}

/** Matchs rangés par terrain, dans l'ordre des numéros. */
export function courtBoard<T extends { court: number | null; seq?: number }>(
  matches: T[],
  courtCount: number,
): Array<{ court: number; match: T | null }> {
  const byCourt = new Map<number, T>();
  for (const match of [...matches].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))) {
    if (typeof match.court === "number" && match.court >= 1 && !byCourt.has(match.court)) {
      byCourt.set(match.court, match);
    }
  }
  const total = Math.max(courtCount, ...[...byCourt.keys()], 1);
  const board: Array<{ court: number; match: T | null }> = [];
  for (let court = 1; court <= total; court += 1) {
    board.push({ court, match: byCourt.get(court) ?? null });
  }
  return board;
}

export type MixedPlayer = { name: string; played: number };

/**
 * Série mixte : les présents n'ont pas joué le même nombre de séries (arrivants,
 * absent un tour). L'organisation doit valider avant la génération.
 */
export function mixedSeries(players: MixedPlayer[]): {
  mixed: boolean;
  counts: number[];
  players: MixedPlayer[];
} {
  if (players.length < 2) return { mixed: false, counts: [], players: [] };
  const counts = [...new Set(players.map((player) => player.played))].sort((a, b) => a - b);
  // Un joueur qui se repose (effectif impair) décale d'une série, ce n'est pas
  // une série mixte. Un écart de plus d'une série, ou un joueur qui n'a encore
  // rien joué, demande la validation de l'organisation.
  const gap = (counts[counts.length - 1] ?? 0) - (counts[0] ?? 0);
  return {
    mixed: counts.length > 1 && gap > 1,
    counts,
    players: [...players].sort((a, b) => a.played - b.played || a.name.localeCompare(b.name, "fr")),
  };
}

/** Prochain numéro de série continue à préparer. */
export function nextTimedRound(rounds: number[]): number {
  return rounds.reduce((max, round) => Math.max(max, round), 0) + 1;
}

/** Nom lisible d'une série, pour les écrans et les notifications. */
export function seriesLabel(phase: SeriesPhase, round: number): string {
  return phase === "timed" ? `Série ${round}` : phase === "bracket" ? `Tableau · tour ${round}` : `Poule · ronde ${round}`;
}
