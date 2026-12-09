import { row, write } from "./db";

/**
 * Place le vainqueur d'un match de tableau dans le match suivant. Une
 * correction de score réécrit le même emplacement, pour que l'arbre suive
 * toujours le résultat affiché.
 */
export async function advanceBracketWinner(matchId: string): Promise<void> {
  const match = await row<{
    next_match_id: string | null;
    next_slot: "A" | "B" | null;
    winner_entry_id: string | null;
  }>("SELECT next_match_id, next_slot, winner_entry_id FROM matches WHERE id = ?", [matchId]);
  if (!match?.next_match_id) return;

  const column = match.next_slot === "B" ? "entry_b" : "entry_a";
  await write(`UPDATE matches SET ${column} = ?, updated_at = ? WHERE id = ?`, [
    match.winner_entry_id,
    Date.now(),
    match.next_match_id,
  ]);
}
