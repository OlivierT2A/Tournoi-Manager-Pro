import { getDb, id } from "@/lib/db";
import { MIGRATIONS } from "@/lib/bootstrap-sql";
import { blindIndex, encryptField, normalizeEmail } from "@/lib/crypto";
import { hashPassword } from "@/lib/auth";

/**
 * Amorçage d'une base D1 neuve, depuis le Worker.
 *
 * Freebuff Sites crée la base et son binding, mais l'application n'a aucun
 * identifiant Cloudflare pour lancer `wrangler d1 execute --remote`. Cette route
 * applique donc les migrations emballées par `npm run db:schema`, puis crée le
 * premier administrateur — et rien d'autre.
 *
 * Garde-fous :
 *   - POST seulement, jeton `BOOTSTRAP_TOKEN` comparé en temps constant ;
 *   - sans jeton configuré, la route répond 503 et ne fait rien ;
 *   - une fois la base amorcée (un compte existe), elle ne crée plus rien ;
 *   - le mot de passe provisoire est renvoyé une seule fois, à changer à la
 *     première connexion, et aucune donnée de démonstration n'est installée.
 */

export const dynamic = "force-dynamic";

async function digest(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

async function sameSecret(candidate: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([digest(candidate), digest(expected)]);
  let difference = a.length ^ b.length;
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    difference |= (a[index] ?? 0) ^ (b[index] ?? 0);
  }
  return difference === 0;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function temporaryPassword(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * `D1.exec` découpe le texte au saut de ligne et refuse donc nos `CREATE TABLE`
 * multi-lignes. On découpe nous-mêmes sur `;` (aucun point-virgule dans une
 * chaîne de nos migrations) et on envoie le tout en un `batch`, atomique.
 */
async function migrate(): Promise<string[]> {
  const db = getDb();
  const applied: string[] = [];
  for (const migration of MIGRATIONS) {
    const done = await db.prepare(migration.check).first<Record<string, unknown>>();
    if (done) continue;
    const statements = migration.sql
      .split(";")
      .map((statement) => statement.trim())
      .filter(Boolean)
      .map((statement) => db.prepare(statement));
    if (statements.length > 0) await db.batch(statements);
    applied.push(migration.name);
  }
  return applied;
}

export async function POST(request: Request): Promise<Response> {
  const expected = process.env.BOOTSTRAP_TOKEN;
  if (!expected) {
    return json({ error: "Amorçage désactivé : BOOTSTRAP_TOKEN n'est pas configuré." }, 503);
  }
  const candidate = request.headers.get("x-bootstrap-token") ?? "";
  if (!candidate || !(await sameSecret(candidate, expected))) {
    return json({ error: "Jeton d'amorçage invalide." }, 401);
  }

  try {
    const applied = await migrate();
    const db = getDb();

    // Un administrateur avec un accès par mot de passe suffit : la base est
    // amorcée. Sinon on répare : c'est le cas d'un amorçage interrompu entre la
    // création du compte et celle de son identité.
    const activeAdmin = await db
      .prepare(
        `SELECT u.id FROM users u
           JOIN auth_identities a ON a.user_id = u.id AND a.provider = 'password'
          WHERE u.role = 'admin' AND u.deleted_at IS NULL
          LIMIT 1`,
      )
      .first<{ id: string }>();
    if (activeAdmin) {
      return json({ ok: true, already: true, applied, message: "Base déjà amorcée." });
    }

    const email = normalizeEmail(process.env.BOOTSTRAP_ADMIN_EMAIL ?? "admin@cbab.fr");
    const password = temporaryPassword();
    const now = Date.now();
    const emailIndex = await blindIndex(email);
    const storedEmail = await encryptField(email);

    const existing = await db
      .prepare("SELECT id, club_id FROM users WHERE email_index = ? AND deleted_at IS NULL")
      .bind(emailIndex)
      .first<{ id: string; club_id: string | null }>();

    let userId = existing?.id ?? null;
    let clubId = existing?.club_id ?? null;

    if (!clubId) {
      const club = await db.prepare("SELECT id FROM clubs ORDER BY created_at LIMIT 1").first<{ id: string }>();
      if (club) {
        clubId = club.id;
      } else {
        clubId = id("club");
        await db
          .prepare("INSERT INTO clubs (id, name, created_at) VALUES (?, ?, ?)")
          .bind(clubId, "CBAB", now)
          .run();
      }
      await db
        .prepare("INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES ('club_name', ?, ?)")
        .bind(JSON.stringify("CBAB"), now)
        .run();
    }

    if (!userId) {
      userId = id("usr");
      await db
        .prepare(
          `INSERT INTO users (id, email, email_index, name, club_id, role, must_change_password, created_at, last_seen_at)
           VALUES (?, ?, ?, ?, ?, 'admin', 1, ?, ?)`,
        )
        .bind(userId, storedEmail, emailIndex, "Administrateur CBAB", clubId, now, now)
        .run();
    } else {
      await db
        .prepare("UPDATE users SET role = 'admin', must_change_password = 1 WHERE id = ?")
        .bind(userId)
        .run();
    }

    await db
      .prepare(
        `INSERT INTO auth_identities (id, user_id, provider, subject, email, secret_hash, created_at)
         VALUES (?, ?, 'password', ?, ?, ?, ?)`,
      )
      .bind(id("aid"), userId, emailIndex, storedEmail, await hashPassword(password), now)
      .run();

    return json({
      ok: true,
      created: true,
      applied,
      email,
      password,
      note: "Mot de passe provisoire : il doit être changé à la première connexion.",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erreur inconnue";
    console.error("[cbab] amorçage impossible", message);
    return json({ error: `Amorçage impossible : ${message}` }, 500);
  }
}

export function GET(): Response {
  return new Response("Méthode non autorisée", { status: 405, headers: { allow: "POST" } });
}
