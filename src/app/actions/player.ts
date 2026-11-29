"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireViewer } from "@/lib/auth";
import { id, row, write } from "@/lib/db";
import { encryptField } from "@/lib/crypto";
import { getTournament, myRegistration, listRegistrations } from "@/lib/queries";
import { parseSettings } from "@/domain/types";
import { pushStatusOf, sendPushToUsers } from "@/lib/push";

export async function registerToTournament(formData: FormData): Promise<void> {
  const viewer = await requireViewer();
  const tournamentId = String(formData.get("tournamentId") ?? "");
  const tournament = await getTournament(tournamentId);
  if (!tournament) redirect("/tournois?erreur=introuvable");

  const existing = await myRegistration(tournamentId, viewer.id);
  if (existing) redirect(`/tournois/${tournamentId}`);

  const settings = parseSettings(tournament.settings);
  const registrations = await listRegistrations(tournamentId);
  const confirmed = registrations.filter((entry) => entry.status === "confirmed").length;
  const full = tournament.max_participants !== null && confirmed >= tournament.max_participants;

  const status: "pending" | "confirmed" | "waitlist" = full
    ? "waitlist"
    : settings.registrationApproval
      ? "pending"
      : "confirmed";

  const now = Date.now();
  await write(
    `INSERT INTO registrations (id, tournament_id, user_id, player_name, status, registered_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id("reg"), tournamentId, viewer.id, viewer.name, status, viewer.id, now],
  );

  const notificationId = id("ntf");
  const noticeTitle =
    status === "waitlist" ? "Inscription en liste d'attente" : "Inscription enregistrée";
  const noticeBody =
    status === "waitlist"
      ? `Le tournoi ${tournament.name} est complet : vous êtes en liste d'attente.`
      : status === "pending"
        ? `Votre demande pour ${tournament.name} attend la validation d'un organisateur.`
        : `Vous êtes inscrit à ${tournament.name}.`;
  await write(
    `INSERT INTO notifications (id, user_id, kind, title, body, tournament_id, tournament_name, created_at)
     VALUES (?, ?, 'registration', ?, ?, ?, ?, ?)`,
    [notificationId, viewer.id, noticeTitle, noticeBody, tournamentId, tournament.name, now],
  );
  const pushOutcome = await sendPushToUsers([viewer.id], {
    title: noticeTitle,
    body: noticeBody,
    url: `/tournois/${tournamentId}`,
  });
  if (pushOutcome !== "skipped") {
    await write("UPDATE notifications SET push_status = ? WHERE id = ?", [
      pushStatusOf(pushOutcome),
      notificationId,
    ]);
  }

  await write(
    `INSERT INTO audit_logs (id, actor_id, actor_name, action, target_type, target_id, target_label, summary, created_at)
     VALUES (?, ?, ?, 'registration.create', 'tournament', ?, ?, ?, ?)`,
    [id("log"), viewer.id, viewer.name, tournamentId, tournament.name, `Inscription de ${viewer.name}`, now],
  );

  revalidatePath(`/tournois/${tournamentId}`);
  revalidatePath("/tournois");
  redirect(`/tournois/${tournamentId}?inscription=ok`);
}

export async function cancelRegistration(formData: FormData): Promise<void> {
  const viewer = await requireViewer();
  const tournamentId = String(formData.get("tournamentId") ?? "");
  const tournament = await getTournament(tournamentId);
  const existing = await myRegistration(tournamentId, viewer.id);
  if (!existing || !tournament) redirect(`/tournois/${tournamentId}`);

  await write(
    "UPDATE registrations SET status = 'cancelled', reviewed_by = ?, reviewed_at = ? WHERE id = ?",
    [viewer.id, Date.now(), existing.id],
  );

  revalidatePath(`/tournois/${tournamentId}`);
  revalidatePath("/tournois");
  redirect(`/tournois/${tournamentId}?inscription=annulee`);
}

export async function markNotificationsRead(): Promise<void> {
  const viewer = await requireViewer();
  await write("UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL", [
    Date.now(),
    viewer.id,
  ]);
  revalidatePath("/notifications");
  revalidatePath("/accueil");
  revalidatePath("/", "layout");
}

/**
 * Marque comme lues une sélection de notifications. La liste est bornée et
 * each identifiant reste filtré par `user_id` : un identifiant appartenant à un
 * autre compte ne peut rien marquer.
 */
export async function markNotificationsReadByIds(ids: string[]): Promise<void> {
  const viewer = await requireViewer();
  const clean = Array.from(
    new Set(ids.filter((value) => typeof value === "string" && value.length > 0 && value.length <= 80)),
  ).slice(0, 100);
  if (clean.length === 0) return;

  await write(
    `UPDATE notifications SET read_at = ?
      WHERE user_id = ? AND read_at IS NULL AND id IN (${clean.map(() => "?").join(", ")})`,
    [Date.now(), viewer.id, ...clean],
  );
  revalidatePath("/notifications");
  revalidatePath("/accueil");
  revalidatePath("/", "layout");
}

export async function updateProfile(formData: FormData): Promise<void> {
  const viewer = await requireViewer();
  const name = String(formData.get("name") ?? "").trim();
  const alias = String(formData.get("alias") ?? "").trim();
  const phone = String(formData.get("phone") ?? "").trim();
  const genderValue = String(formData.get("gender") ?? "");
  const licenceValue = String(formData.get("licence") ?? "");
  const level = String(formData.get("level") ?? "").trim();
  const estimateRaw = String(formData.get("weightEstimate") ?? "").trim();

  if (name.length < 2) redirect("/profil?erreur=nom");

  const gender = genderValue === "female" || genderValue === "male" ? genderValue : null;
  const licence =
    licenceValue === "licensed" || licenceValue === "non_licensed" || licenceValue === "leisure"
      ? licenceValue
      : null;
  const estimate = estimateRaw ? Number(estimateRaw) : null;

  await write(
    `UPDATE users SET name = ?, alias = ?, phone = ?, gender = ?, licence = ?, level = ?,
            weight_estimate = ?, sports_updated_by = ?, sports_updated_at = ?
      WHERE id = ?`,
    [
      name,
      alias || null,
      phone ? await encryptField(phone) : null,
      gender,
      licence,
      level || null,
      estimate !== null && Number.isFinite(estimate) ? Math.min(10, Math.max(1, estimate)) : null,
      viewer.id,
      Date.now(),
      viewer.id,
    ],
  );

  revalidatePath("/profil");
  revalidatePath("/", "layout");
  redirect("/profil?enregistre=ok");
}

export async function ensureRegisteredForDemo(tournamentId: string): Promise<void> {
  const viewer = await requireViewer();
  const existing = await row<{ id: string }>(
    "SELECT id FROM registrations WHERE tournament_id = ? AND user_id = ? AND status <> 'cancelled'",
    [tournamentId, viewer.id],
  );
  if (existing) return;
  await write(
    `INSERT INTO registrations (id, tournament_id, user_id, player_name, status, registered_by, created_at)
     VALUES (?, ?, ?, ?, 'confirmed', ?, ?)`,
    [id("reg"), tournamentId, viewer.id, viewer.name, viewer.id, Date.now()],
  );
  revalidatePath(`/tournois/${tournamentId}`);
}
