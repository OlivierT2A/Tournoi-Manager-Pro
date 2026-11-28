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
import { row, write } from "@/lib/db";
import { blindIndex, normalizeEmail } from "@/lib/crypto";
import { clientIp, isSameOriginRequest } from "@/lib/security";
import {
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
