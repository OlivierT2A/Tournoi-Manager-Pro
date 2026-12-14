import { getDb, id, rows, write } from "./db";
import { listMatches, type MatchRecord } from "./queries";
import { pushStatusOf, sendPushToUsers } from "./push";

/**
 * Prévenir chaque joueur de son match : où (terrain), quand (départ de la
 * série ou lancement du match) et contre qui.
 *
 * Trois moments d'envoi :
 *   - le tirage est publié : chaque joueur reçoit son **premier** match tout de
 *     suite, sans attendre le départ de la série ;
 *   - une série est préparée : les joueurs de cette série savent déjà leur
 *     terrain, donc ils sont prévenus **un match à l'avance** ;
 *   - le chrono part : le terrain et l'heure de départ sont confirmés.
 *
 * L'écriture en base est la source de vérité (cloche de l'application) ; le
 * push suit. Une panne de notification ne doit jamais empêcher un tournoi de
 * démarrer : les fonctions de ce module ne lèvent pas.
 */

type Tournament = { id: string; name: string };

type Side = { entryId: string | null; name: string | null };

type PlannedMatch = { label: string; court: number | null; a: Side; b: Side };

type Notice = { title: string; body: string };

const MAX_PLAYERS = 60;
const PUSH_BATCH = 5;

async function membersOf(entryIds: string[]): Promise<Map<string, string[]>> {
  const clean = [...new Set(entryIds.filter(Boolean))];
  if (clean.length === 0) return new Map();
  const found = await rows<{ entry_id: string; user_id: string | null }>(
    `SELECT em.entry_id, r.user_id
       FROM entry_members em
       JOIN registrations r ON r.id = em.registration_id
      WHERE em.entry_id IN (${clean.map(() => "?").join(", ")})`,
    clean,
  );
  const map = new Map<string, string[]>();
  for (const line of found) {
    if (!line.user_id) continue;
    const current = map.get(line.entry_id) ?? [];
    current.push(line.user_id);
    map.set(line.entry_id, current);
  }
  return map;
}

function side(match: MatchRecord, which: "a" | "b"): Side {
  return which === "a"
    ? { entryId: match.entry_a, name: match.entry_a_name }
    : { entryId: match.entry_b, name: match.entry_b_name };
}

/** Écrit une notification par joueur, puis pousse le message sur son téléphone. */
async function announce(
  tournament: Tournament,
  planned: PlannedMatch[],
  options: { headline: string; timing: string; minutes: number | null },
): Promise<number> {
  const entryIds = planned.flatMap((match) => [match.a.entryId, match.b.entryId]);
  const members = await membersOf(entryIds.filter((value): value is string => Boolean(value)));
  const notices = new Map<string, Notice>();

  for (const match of planned) {
    const sides = [match.a, match.b];
    for (const [index, current] of sides.entries()) {
      if (!current.entryId) continue;
      const opponent = sides[index === 0 ? 1 : 0] ?? { entryId: null, name: null };
      const court = match.court ? ` · terrain ${match.court}` : "";
      const title = `${options.headline}${court}`;
      const body = [
        tournament.name,
        match.label,
        options.timing,
        `contre ${opponent.name ?? "adversaire à confirmer"}`,
        options.minutes ? `${options.minutes} min` : null,
      ]
        .filter(Boolean)
        .join(" · ");
      for (const userId of members.get(current.entryId) ?? []) {
        if (!notices.has(userId)) notices.set(userId, { title, body });
      }
    }
  }

  const players = [...notices.entries()].slice(0, MAX_PLAYERS);
  if (players.length === 0) return 0;

  const now = Date.now();
  const db = getDb();
  const saved = players.map(([userId, notice]) => ({ userId, notice, notificationId: id("ntf") }));

  await db.batch(
    saved.map((line) =>
      db
        .prepare(
          `INSERT INTO notifications (id, user_id, kind, title, body, tournament_id, tournament_name, created_at)
           VALUES (?, ?, 'match', ?, ?, ?, ?, ?)`,
        )
        .bind(line.notificationId, line.userId, line.notice.title, line.notice.body, tournament.id, tournament.name, now),
    ),
  );

  // Envoi par petits lots : le message diffère d'un joueur à l'autre.
  for (let index = 0; index < saved.length; index += PUSH_BATCH) {
    const chunk = saved.slice(index, index + PUSH_BATCH);
    await Promise.all(
      chunk.map(async (line) => {
        const outcome = await sendPushToUsers([line.userId], {
          title: line.notice.title,
          body: line.notice.body,
          url: `/tournois/${tournament.id}`,
        });
        if (outcome === "skipped") return;
        await write("UPDATE notifications SET push_status = ? WHERE id = ?", [
          pushStatusOf(outcome),
          line.notificationId,
        ]);
      }),
    );
  }

  return saved.length;
}

/**
 * Prévient les joueurs d'une série : terrain, moment, adversaire.
 * `courtCount > 0` prédit le terrain comme le fait le départ de série ; `0`
 * laisse le terrain hors du message (il sera choisi au lancement du match).
 */
export async function announceSeries({
  tournament,
  phase,
  round,
  seriesId,
  courtCount,
  timing,
  headline,
  minutes = null,
}: {
  tournament: Tournament;
  phase: MatchRecord["phase"];
  /** Ronde à prévenir, quand la série n'est pas encore connue. */
  round?: number;
  /** Série à prévenir : elle peut réunir deux rondes. */
  seriesId?: string | null;
  courtCount: number;
  timing: string;
  headline: string;
  minutes?: number | null;
}): Promise<number> {
  try {
    const matches = (await listMatches(tournament.id))
      .filter((match) =>
        seriesId
          ? match.series_id === seriesId
          : match.phase === phase && match.round === round,
      )
      .sort((left, right) => (left.seq ?? 0) - (right.seq ?? 0));
    if (matches.length === 0) return 0;

    // Le terrain écrit en base fait foi ; sinon on applique la même règle que
    // le départ de série (un terrain par match, dans l'ordre des matchs).
    const planned = matches.map((match, index) => ({
      label: match.label,
      court: match.court ?? (courtCount > 0 ? (index % courtCount) + 1 : null),
      a: side(match, "a"),
      b: side(match, "b"),
    }));
    return await announce(tournament, planned, { headline, timing, minutes });
  } catch {
    return 0;
  }
}

/** Prévient les deux équipes qu'un match démarre sur un terrain. */
export async function announceMatchStart({
  tournament,
  matchId,
  court,
  minutes = null,
}: {
  tournament: Tournament;
  matchId: string;
  court: number | null;
  minutes?: number | null;
}): Promise<number> {
  try {
    const matches = await listMatches(tournament.id);
    const match = matches.find((line) => line.id === matchId);
    if (!match) return 0;
    return await announce(
      tournament,
      [{ label: match.label, court, a: side(match, "a"), b: side(match, "b") }],
      { headline: "Votre match démarre", timing: "maintenant", minutes },
    );
  } catch {
    return 0;
  }
}
