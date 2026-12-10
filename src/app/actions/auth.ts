"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import {
  authenticate,
  createSession,
  destroySession,
  getViewer,
  hasPasswordIdentity,
  revokeOtherSessions,
  setPassword,
  verifyCurrentPassword,
} from "@/lib/auth";
import { id, row, write } from "@/lib/db";
import { blindIndex, encryptField, normalizeEmail } from "@/lib/crypto";
import { clientIp, isSameOriginRequest } from "@/lib/security";
import { parseSportsProfile } from "@/domain/profile";
import {
  allowRequest,
  checkLoginAllowed,
  noteLoginBlocked,
  noteLoginFailure,
  noteLoginSuccess,
} from "@/lib/rate-limit";

export async function signIn(formData: FormData): Promise<void> {
  const email = String(formData.get("email") ?? "").trim().slice(0, 254);
  const password = String(formData.get("password") ?? "").slice(0, 256);
  if (!email || !password) redirect("/connexion?erreur=champs");
  if (!(await isSameOriginRequest())) redirect("/connexion?erreur=origine");

  // La clé de comptage est l'index aveugle : jamais l'adresse en clair.
  const accountKey = await blindIndex(normalizeEmail(email));
  const ip = await clientIp();
  // Blocage par IP ou par couple (compte, IP) uniquement : un tiers ne peut pas
  // fermer l'accès d'un joueur connu en échouant cinq fois depuis chez lui.
  const throttle = await checkLoginAllowed(accountKey, ip);
  if (!throttle.allowed) {
    await noteLoginBlocked(accountKey, ip, throttle.reason);
    redirect("/connexion?erreur=bloque");
  }

  const userId = await authenticate(email, password);
  if (!userId) {
    await noteLoginFailure(accountKey, ip);
    redirect("/connexion?erreur=identifiants");
  }

  await noteLoginSuccess(accountKey, ip);

  const agent = (await headers()).get("user-agent")?.slice(0, 300);
  await createSession(userId, agent);
  await write("UPDATE users SET last_seen_at = ? WHERE id = ?", [Date.now(), userId]);

  const account = await row<{ must_change_password: number }>(
    "SELECT must_change_password FROM users WHERE id = ?",
    [userId],
  );
  if (account?.must_change_password === 1) redirect("/mot-de-passe?premier=1");
  redirect("/accueil");
}

/**
 * Inscription autonome depuis la page de connexion : la personne crée elle-même
 * son compte joueur, sans qu'un organisateur ait à le faire. Le compte naît avec
 * le rôle le plus bas (`player`) et le club du site ; seuls un administrateur ou
 * un organisateur peuvent ensuite élever ce rôle.
 */
export async function signUp(formData: FormData): Promise<void> {
  const name = String(formData.get("name") ?? "").trim().slice(0, 80);
  const email = String(formData.get("email") ?? "").trim().slice(0, 254).toLowerCase();
  const password = String(formData.get("password") ?? "").slice(0, 256);
  const confirmation = String(formData.get("confirmation") ?? "").slice(0, 256);

  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  if (name.length < 2 || !validEmail || password.length < 10 || password !== confirmation) {
    redirect("/inscription?erreur=champs");
  }

  // Profil demandé dès l'inscription : surnom, puis classement ou niveau estimé.
  const profile = parseSportsProfile({
    alias: formData.get("alias"),
    gender: formData.get("gender"),
    level: formData.get("level"),
    weightEstimate: formData.get("weightEstimate"),
  });
  if (!profile) redirect("/inscription?erreur=profil");
  if (!(await isSameOriginRequest())) redirect("/inscription?erreur=origine");

  // Cinq créations par heure et par adresse réseau : un robot ne peut pas
  // remplir la base, un foyer ou un club derrière la même box reste servi.
  const ip = await clientIp();
  if (!(await allowRequest("signup", ip ?? "sans-ip", 5, 3_600_000))) {
    redirect("/inscription?erreur=trop");
  }

  const emailIndex = await blindIndex(normalizeEmail(email));
  const existing = await row<{ id: string }>("SELECT id FROM users WHERE email_index = ?", [emailIndex]);
  if (existing) redirect("/inscription?erreur=existe");

  const club = await row<{ id: string }>("SELECT id FROM clubs ORDER BY created_at LIMIT 1");
  const userId = id("usr");
  const now = Date.now();
  try {
    await write(
      `INSERT INTO users (id, email, email_index, name, alias, gender, club_id, role, level, weight_estimate,
                          sports_updated_by, sports_updated_at, created_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'player', ?, ?, ?, ?, ?, ?)`,
      [
        userId,
        await encryptField(normalizeEmail(email)),
        emailIndex,
        name,
        profile.alias,
        profile.gender,
        club?.id ?? null,
        profile.level,
        profile.weightEstimate,
        userId,
        now,
        now,
        now,
      ],
    );
  } catch {
    // Course entre deux inscriptions simultanées : l'index unique tranche.
    redirect("/inscription?erreur=existe");
  }

  await setPassword(userId, email, password);
  await write(
    `INSERT INTO audit_logs (id, actor_id, actor_name, action, target_type, target_id, target_label, summary, created_at)
     VALUES (?, ?, ?, 'user.signup', 'user', ?, ?, ?, ?)`,
    [id("log"), userId, name, userId, name, "Inscription autonome depuis la page de connexion", now],
  );

  await createSession(userId, (await headers()).get("user-agent")?.slice(0, 300));
  revalidatePath("/", "layout");
  redirect("/accueil");
}

export async function signOut(): Promise<void> {
  await destroySession();
  redirect("/connexion");
}

export async function changePassword(formData: FormData): Promise<void> {
  const viewer = await getViewer();
  if (!viewer) redirect("/connexion");
  if (!(await isSameOriginRequest())) redirect("/mot-de-passe?erreur=origine");

  // Un porteur de session ne doit pas pouvoir changer le mot de passe sans le
  // connaître : la vérification est obligatoire dès qu'un accès existe.
  const current = String(formData.get("current") ?? "").slice(0, 256);
  if (await hasPasswordIdentity(viewer.id)) {
    if (!current || !(await verifyCurrentPassword(viewer.id, current))) {
      redirect("/mot-de-passe?erreur=actuel");
    }
  }

  const password = String(formData.get("password") ?? "").slice(0, 256);
  const confirmation = String(formData.get("confirmation") ?? "").slice(0, 256);
  if (password.length < 10) redirect("/mot-de-passe?erreur=court");
  if (password !== confirmation) redirect("/mot-de-passe?erreur=different");

  await setPassword(viewer.id, viewer.email, password);
  await revokeOtherSessions(viewer.id);
  await write("UPDATE users SET must_change_password = 0 WHERE id = ?", [viewer.id]);
  revalidatePath("/", "layout");
  redirect("/accueil?motdepasse=ok");
}
