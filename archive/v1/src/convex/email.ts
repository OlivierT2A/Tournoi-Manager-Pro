"use node";

/**
 * Envoi des e-mails de notification, en tâche de fond : l'organisateur qui
 * publie une annonce n'attend jamais les envois, et le résultat remonte dans
 * l'annonce quand il est connu.
 *
 * Deux voies d'envoi, dans cet ordre :
 *  1. `RESEND_API_KEY` — Resend, si une clé est configurée (compte déjà en
 *     place côté club) ;
 *  2. le service d'expédition intégré à la plateforme (le même qui porte les
 *     codes de connexion) — aucune clé à gérer, l'usage est facturé au
 *     déploiement.
 *
 * Ce module tourne sous Node — c'est ce que le SDK de la plateforme exige.
 */

import { createVlyIntegrations } from "@vly-ai/integrations";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";

/** Échappe le message pour qu'il s'affiche tel quel dans un client mail. */
function toHtml(body: string, title: string, author: string): string {
  const safe = body
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\n/g, "<br />");
  return `<div style="font-family:system-ui,-apple-system,'Segoe UI',sans-serif;color:#0f2440;line-height:1.6">
  <h2 style="margin:0 0 12px">${title.replace(/</g, "&lt;")}</h2>
  <div>${safe}</div>
  <p style="margin-top:24px;color:#5b6b80;font-size:13px">${author} — CBAB Tournament Manager</p>
</div>`;
}

type Delivery = {
  to: string;
  subject: string;
  html: string;
  text: string;
  from?: string;
};

/** Envoi via Resend. Renvoie le nombre d'échecs et la dernière erreur. */
async function sendWithResend(
  apiKey: string,
  deliveries: Delivery[],
): Promise<{ sent: number; failed: number; error?: string }> {
  let sent = 0;
  let failed = 0;
  let error: string | undefined;
  for (const message of deliveries) {
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: message.from ?? "CBAB Tournament Manager <onboarding@resend.dev>",
          to: [message.to],
          subject: message.subject,
          html: message.html,
          text: message.text,
        }),
      });
      if (response.ok) {
        sent += 1;
      } else {
        failed += 1;
        error = `Resend a répondu ${response.status}`;
      }
    } catch {
      failed += 1;
      error = "Resend injoignable";
    }
  }
  return { sent, failed, error };
}

/** Envoi via le service d'expédition intégré à la plateforme. */
async function sendWithPlatform(
  token: string,
  deliveries: Delivery[],
): Promise<{ sent: number; failed: number; error?: string }> {
  const vly = createVlyIntegrations({ deploymentToken: token });
  let sent = 0;
  let failed = 0;
  let error: string | undefined;
  for (const message of deliveries) {
    try {
      const result = await vly.email.send({
        ...(message.from ? { from: message.from } : {}),
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
      });
      if (result.success) {
        sent += 1;
      } else {
        failed += 1;
        error = result.error;
      }
    } catch (caught) {
      failed += 1;
      error = caught instanceof Error ? caught.message : undefined;
    }
  }
  return { sent, failed, error };
}

/**
 * Envoi des e-mails d'une annonce. Chaque joueur reçoit un message individuel :
 * aucune adresse du club n'est exposée aux autres destinataires. Les adresses
 * locales (`@cbab.local`, comptes créés sans e-mail) ne partent jamais.
 */
export const sendEmails = internalAction({
  args: { announcementId: v.id("announcements") },
  handler: async (
    ctx,
    args,
  ): Promise<{ status: "sent" | "skipped" | "failed" }> => {
    const payload = await ctx.runQuery(internal.notifications.emailPayload, {
      announcementId: args.announcementId,
    });
    if (!payload) return { status: "skipped" as const };

    const skip = async (detail: string) => {
      await ctx.runMutation(internal.notifications.setEmailStatus, {
        announcementId: args.announcementId,
        status: "skipped",
        detail,
      });
      return { status: "skipped" as const };
    };

    if (payload.emails.length === 0) {
      return await skip("Aucune adresse e-mail chez les joueurs engagés.");
    }

    const subject = `${payload.tournamentName} — ${payload.title}`;
    const html = toHtml(payload.body, payload.title, payload.authorName);
    const text = `${payload.title}\n\n${payload.body}\n\n${payload.authorName} — ${payload.tournamentName}`;
    const from = process.env.NOTIFICATIONS_FROM;
    const deliveries: Delivery[] = payload.emails
      .slice(0, 200)
      .map((to) => ({ to, subject, html, text, ...(from ? { from } : {}) }));

    const resendKey = process.env.RESEND_API_KEY;
    const platformToken = process.env.VLY_INTEGRATION_KEY;
    if (!resendKey && !platformToken) {
      return await skip(
        "Service d'expédition indisponible : l'annonce est visible dans l'application.",
      );
    }

    // Resend d'abord s'il est configuré, sinon le service de la plateforme.
    let result = resendKey
      ? await sendWithResend(resendKey, deliveries)
      : await sendWithPlatform(platformToken as string, deliveries);
    // Le service de la plateforme a refusé la clé ? On tente Resend en
    // secours s'il existe, plutôt que de perdre les e-mails du club.
    if (
      result.sent === 0 &&
      result.failed > 0 &&
      resendKey &&
      platformToken
    ) {
      result = await sendWithResend(resendKey, deliveries);
    }

    const { sent, failed, error } = result;
    const detail =
      failed === 0
        ? `${sent} e-mail${sent > 1 ? "s" : ""} envoyé${sent > 1 ? "s" : ""}.`
        : `${sent} envoyé${sent > 1 ? "s" : ""}, ${failed} en échec${
            error ? ` (${error})` : ""
          }.`;
    await ctx.runMutation(internal.notifications.setEmailStatus, {
      announcementId: args.announcementId,
      status: sent > 0 ? "sent" : "failed",
      detail,
    });
    return { status: sent > 0 ? ("sent" as const) : ("failed" as const) };
  },
});
