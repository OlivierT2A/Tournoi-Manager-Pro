"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireViewer } from "@/lib/auth";
import { write } from "@/lib/db";
import { parseSportsProfile } from "@/domain/profile";

/**
 * Complète le profil d'un compte venu de Google, Apple ou Freebuff : surnom,
 * sexe, puis classement fédéral ou niveau estimé. C'est le seul écran autorisé
 * tant que le profil reste vide.
 */
export async function completeProfile(formData: FormData): Promise<void> {
  const viewer = await requireViewer();
  const profile = parseSportsProfile({
    alias: formData.get("alias"),
    gender: formData.get("gender"),
    level: formData.get("level"),
    weightEstimate: formData.get("weightEstimate"),
  });
  if (!profile) redirect("/profil-completer?erreur=profil");

  await write(
    `UPDATE users SET alias = ?, gender = ?, level = ?, weight_estimate = ?,
            sports_updated_by = ?, sports_updated_at = ?
      WHERE id = ?`,
    [
      profile.alias,
      profile.gender,
      profile.level,
      profile.weightEstimate,
      viewer.id,
      Date.now(),
      viewer.id,
    ],
  );

  revalidatePath("/", "layout");
  redirect("/accueil");
}
