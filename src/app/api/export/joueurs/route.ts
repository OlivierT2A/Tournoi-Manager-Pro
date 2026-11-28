import { getViewer } from "@/lib/auth";
import { rows } from "@/lib/db";
import { decryptField } from "@/lib/crypto";
import { allowRequest } from "@/lib/rate-limit";

/**
 * Échappement CSV : guillemets pour les séparateurs, et neutralisation des
 * formules (`=`, `+`, `-`, `@`) — un tableur les exécuterait à l'ouverture.
 */
function escape(value: string | number | null): string {
  const text = value === null ? "" : String(value);
  const neutralized = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",;\n]/.test(neutralized) ? `"${neutralized.replace(/"/g, '""')}"` : neutralized;
}

export async function GET(): Promise<Response> {
  const viewer = await getViewer();
  if (!viewer || viewer.role === "player") {
    return new Response("Accès refusé", { status: 403 });
  }
  if (!(await allowRequest("export", viewer.id, 20, 60_000))) {
    return new Response("Trop de demandes, réessayez dans une minute.", {
      status: 429,
      headers: { "retry-after": "60", "cache-control": "no-store" },
    });
  }

  const playerRows = await rows<{
    name: string;
    email: string;
    club_name: string | null;
    role: string;
    level: string | null;
    licence: string | null;
  }>(
    `SELECT u.name, u.email, c.name AS club_name, u.role, u.level, u.licence
       FROM users u LEFT JOIN clubs c ON c.id = u.club_id
      WHERE u.deleted_at IS NULL
      ORDER BY u.name`,
  );
  const players = await Promise.all(
    playerRows.map(async (player) => ({ ...player, email: (await decryptField(player.email)) ?? "" })),
  );

  const lines = [
    "nom;email;club;role;classement;licence",
    ...players.map((player) =>
      [player.name, player.email, player.club_name, player.role, player.level, player.licence]
        .map(escape)
        .join(";"),
    ),
  ];

  return new Response(`\uFEFF${lines.join("\n")}`, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": 'attachment; filename="cbab-joueurs.csv"',
      "cache-control": "no-store",
    },
  });
}
