import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { formatDateTime } from "@/lib/account";
import { cn } from "@/lib/utils";
import { useMutation, useQuery } from "convex/react";
import {
  BellRing,
  Check,
  Loader2,
  Mail,
  MailWarning,
  Megaphone,
  Send,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

/** Ce qu'il est advenu de l'envoi par e-mail d'une annonce. */
const EMAIL_LABELS: Record<string, string> = {
  pending: "E-mails en cours d'envoi",
  sent: "E-mails envoyés",
  skipped: "Aucun e-mail envoyé",
  failed: "Envoi des e-mails en échec",
};

function EmailStatus({
  status,
  detail,
}: {
  status: string;
  detail: string | null;
}) {
  const sent = status === "sent";
  const Icon = sent ? Mail : status === "failed" ? MailWarning : MailWarning;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <Icon
        className={cn(
          "size-3.5 shrink-0",
          sent ? "text-primary" : "text-highlight-foreground",
        )}
      />
      {EMAIL_LABELS[status] ?? status}
      {detail ? <span className="text-muted-foreground/80">· {detail}</span> : null}
    </span>
  );
}

/**
 * Annonces d'un tournoi : l'organisation rédige le message, les joueurs
 * engagés le retrouvent ici et le reçoivent par e-mail.
 */
export function AnnouncementsPanel({
  tournamentId,
  tournamentName,
  canManage,
  participantCount,
}: {
  tournamentId: Id<"tournaments">;
  tournamentName: string;
  canManage: boolean;
  participantCount: number;
}) {
  const announcements = useQuery(api.notifications.list, { tournamentId });
  const publish = useMutation(api.notifications.publish);
  const markRead = useMutation(api.notifications.markRead);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const rows = announcements ?? [];
  const unread = rows.filter((row) => !row.readByMe).length;

  async function handlePublish(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (title.trim().length < 3 || body.trim().length < 3) {
      toast.error("Donnez un titre et un message.");
      return;
    }
    setSending(true);
    try {
      const result = await publish({ tournamentId, title, body });
      toast.success("Annonce publiée", {
        description:
          result.recipientCount > 0
            ? `${result.recipientCount} joueur${result.recipientCount > 1 ? "s" : ""} notifié${result.recipientCount > 1 ? "s" : ""} dans l'application, et par e-mail quand une adresse est connue.`
            : "Aucun joueur engagé pour l'instant : l'annonce reste visible sur le tournoi.",
      });
      setTitle("");
      setBody("");
    } catch (error) {
      toast.error("Publication impossible", {
        description:
          error instanceof Error ? error.message : "Réessayez plus tard.",
      });
    } finally {
      setSending(false);
    }
  }

  async function handleRead(announcementId: Id<"announcements">) {
    setBusyId(announcementId);
    try {
      await markRead({ announcementId });
    } catch (error) {
      toast.error("Impossible de marquer comme lue", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {canManage ? (
        <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <Megaphone className="size-4 text-primary" />
            <h2 className="text-base font-bold tracking-tight">
              Prévenir les joueurs
            </h2>
          </div>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            Le message part à tous les joueurs engagés sur « {tournamentName} » :
            notification dans l'application, et e-mail à ceux dont l'adresse est
            connue. {participantCount} joueur
            {participantCount > 1 ? "s" : ""} engagé
            {participantCount > 1 ? "s" : ""} à cet instant.
          </p>
          <form onSubmit={handlePublish} className="mt-4 flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="announcement-title">Titre</Label>
              <Input
                id="announcement-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Trois terrains à 20 h 30, pensez à vos volants"
                disabled={sending}
                required
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="announcement-body">Message</Label>
              <Textarea
                id="announcement-body"
                value={body}
                onChange={(event) => setBody(event.target.value)}
                placeholder="Bonsoir à tous, la première ronde démarre à 20 h 30 précises…"
                rows={5}
                disabled={sending}
                required
              />
              <p className="text-[11px] text-muted-foreground">
                Les retours à la ligne sont conservés. Écrivez au nom du club :
                votre nom est joint à l'annonce.
              </p>
            </div>
            <Button type="submit" className="gap-2 self-start" disabled={sending}>
              {sending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Send className="size-4" />
              )}
              Publier et notifier
            </Button>
          </form>
        </section>
      ) : null}

      <section className="rounded-2xl border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-4">
          <h2 className="flex items-center gap-2 text-base font-bold tracking-tight">
            <BellRing className="size-4 text-primary" />
            Annonces du tournoi
          </h2>
          <p className="text-xs text-muted-foreground">
            {rows.length} annonce{rows.length > 1 ? "s" : ""}
            {unread > 0 ? ` · ${unread} à lire` : ""}
          </p>
        </div>

        {announcements === undefined ? (
          <div className="flex items-center justify-center gap-2 px-4 py-12 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Chargement des annonces…
          </div>
        ) : rows.length === 0 ? (
          <p className="px-4 py-12 text-center text-sm text-muted-foreground">
            {canManage
              ? "Aucune annonce pour ce tournoi : rédigez le premier message à vos joueurs."
              : "Aucune annonce pour ce tournoi pour l'instant."}
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((row) => (
              <li
                key={row._id}
                className={cn(
                  "flex flex-col gap-2 p-4",
                  !row.readByMe && "bg-highlight/8",
                )}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-sm font-semibold">
                      {row.title}
                      {!row.readByMe ? (
                        <Badge className="bg-highlight text-highlight-foreground">
                          Nouveau
                        </Badge>
                      ) : null}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {row.authorName} · {formatDateTime(row.createdAt)} ·{" "}
                      {row.recipientCount} destinataire
                      {row.recipientCount > 1 ? "s" : ""}
                    </p>
                  </div>
                  {!row.readByMe ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5"
                      disabled={busyId === row._id}
                      onClick={() => handleRead(row._id)}
                    >
                      {busyId === row._id ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <Check className="size-3.5" />
                      )}
                      J'ai lu
                    </Button>
                  ) : null}
                </div>
                <p className="text-sm leading-6 whitespace-pre-line text-muted-foreground">
                  {row.body}
                </p>
                {row.canManage ? (
                  <EmailStatus status={row.emailStatus} detail={row.emailDetail} />
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
