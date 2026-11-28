import { NextResponse } from "next/server";
import { blindIndex, encryptField, normalizeEmail } from "@/lib/crypto";
import { row, write } from "@/lib/db";
import { setPassword } from "@/lib/auth";

/**
 * Secours opérateur : remet un mot de passe provisoire à un compte racine
 * (rôle administrateur) sans passer par une session. Sert à amorcer une base
 * neuve et à reprendre la main après une perte d'accès.
 *
 * La route est inerte tant que `ROOT_RECOVERY_TOKEN` n'est pas un jeton d'au
 * moins 40 caractères sur une seule ligne : un secret multiligne (valeur
 * inutilisable) la laisse répondre 401. Le compte visé doit changer son mot de
 * passe à la connexion suivante.
 */

export const dynamic = "force-dynamic";

function sameToken(provided: string, expected: string): boolean {
  if (provided.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= provided.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

function refuse(message: string, status = 401): Response {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: Request): Promise<Response> {
  const expected = process.env.ROOT_RECOVERY_TOKEN ?? "";
  if (expected.length < 40 || expected.includes("\n")) {
    return refuse("Secours désactivé.");
  }
  if (!sameToken(request.headers.get("x-recovery-token") ?? "", expected)) {
    return refuse("Jeton refusé.");
  }

  let body: { email?: unknown; password?: unknown; name?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return refuse("Corps JSON attendu.", 400);
  }

  const email = normalizeEmail(String(body.email ?? ""));
  const password = String(body.password ?? "").slice(0, 256);
  const name = String(body.name ?? "Administrateur CBAB").trim().slice(0, 80) || "Administrateur CBAB";
  // Mot de passe provisoire fixé par l'opérateur : il peut être plus court que
  // la règle des 10 caractères imposée aux mots de passe choisis par les
  // utilisateurs, puisque le changement est obligatoire à la connexion suivante.
  if (!email.includes("@") || password.length < 8) {
    return refuse("E-mail ou mot de passe invalide.", 400);
  }

  try {
    const emailIndex = await blindIndex(email);
    const storedEmail = await encryptField(email);
    const now = Date.now();
    const existing = await row<{ id: string; club_id: string | null }>(
      "SELECT id, club_id FROM users WHERE email_index = ? AND deleted_at IS NULL",
      [emailIndex],
    );

    let userId = existing?.id ?? null;
    let clubId = existing?.club_id ?? null;
    if (!clubId) {
      const club = await row<{ id: string }>("SELECT id FROM clubs ORDER BY created_at LIMIT 1");
      clubId = club?.id ?? null;
      if (!clubId) {
        clubId = `club_${crypto.randomUUID()}`;
        await write("INSERT INTO clubs (id, name, created_at) VALUES (?, ?, ?)", [clubId, "CBAB", now]);
      }
    }

    if (!userId) {
      userId = `usr_${crypto.randomUUID()}`;
      await write(
        `INSERT INTO users (id, email, email_index, name, club_id, role, must_change_password, created_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, 'admin', 1, ?, ?)`,
        [userId, storedEmail, emailIndex, name, clubId, now, now],
      );
    } else {
      await write("UPDATE users SET role = 'admin', must_change_password = 1, deleted_at = NULL WHERE id = ?", [userId]);
    }

    await setPassword(userId, email, password);
    await write("UPDATE users SET must_change_password = 1 WHERE id = ?", [userId]);
    await write("DELETE FROM sessions WHERE user_id = ?", [userId]);

    return NextResponse.json({
      ok: true,
      created: !existing,
      email,
      note: "Mot de passe provisoire : changement obligatoire à la connexion suivante.",
    });
  } catch (error) {
    console.error("[cbab] secours impossible", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Secours impossible." }, { status: 500 });
  }
}
