import { Advanced, Badge, Card, CardBody, Field, Notice, PageHeader, SectionTitle } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { row, rows } from "@/lib/db";
import { decryptField } from "@/lib/crypto";
import { formatDateFull, formatTime } from "@/lib/format";
import { retryEmailOutbox, updateClubSettings } from "@/app/actions/organisation";

export default async function ReglagesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const viewer = await requireStaff();
  const query = await searchParams;

  const [clubSetting, outboxRows, logs, pendingCount] = await Promise.all([
    row<{ value: string }>("SELECT value FROM app_settings WHERE key = 'club_name'"),
    rows<{ id: string; to_email: string; subject: string; status: string; created_at: number }>(
      "SELECT id, to_email, subject, status, created_at FROM email_outbox ORDER BY created_at DESC LIMIT 8",
    ),
    rows<{ id: string; actor_name: string; action: string; summary: string; created_at: number }>(
      "SELECT id, actor_name, action, summary, created_at FROM audit_logs ORDER BY created_at DESC LIMIT 12",
    ),
    row<{ total: number }>("SELECT COUNT(*) AS total FROM email_outbox WHERE status IN ('pending', 'failed')"),
  ]);

  const outbox = await Promise.all(
    outboxRows.map(async (mail) => ({ ...mail, to_email: (await decryptField(mail.to_email)) ?? "—" })),
  );
  const clubName = clubSetting ? (JSON.parse(clubSetting.value) as string) : "CBAB";
  const emailsConfigured = Boolean(process.env.BREVO_API_KEY);

  return (
    <div>
      <PageHeader title="Réglages" subtitle="Réservés aux administrateurs et organisateurs" />

      {query.enregistre ? (
        <div className="mt-4">
          <Notice tone="info">Réglages enregistrés.</Notice>
        </div>
      ) : null}
      {query.droits ? (
        <div className="mt-4">
          <Notice>Seul un administrateur peut modifier les réglages du club.</Notice>
        </div>
      ) : null}
      {query.outbox ? (
        <div className="mt-4">
          <Notice tone="info">La file d'envoi a été traitée.</Notice>
        </div>
      ) : null}

      <SectionTitle>Club</SectionTitle>
      <Card className="p-5">
        <form action={updateClubSettings} className="flex flex-wrap items-end gap-3">
          <div className="min-w-[240px] flex-1">
            <Field label="Nom du club">
              <input className="input" name="clubName" defaultValue={clubName} disabled={viewer.role !== "admin"} />
            </Field>
          </div>
          {viewer.role === "admin" ? (
            <button type="submit" className="btn-primary">
              Enregistrer
            </button>
          ) : (
            <Badge>Lecture seule</Badge>
          )}
        </form>
      </Card>

      <SectionTitle>Notifications</SectionTitle>
      <Card>
        <div className="divide-y divide-line-soft">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <div>
              <div className="text-sm font-semibold">E-mail</div>
              <div className="mt-0.5 text-[13px] text-muted">Brevo · 300 envois par jour offerts</div>
            </div>
            <Badge tone={emailsConfigured ? "ok" : "warn"}>{emailsConfigured ? "Configuré" : "À configurer"}</Badge>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <div>
              <div className="text-sm font-semibold">WhatsApp</div>
              <div className="mt-0.5 text-[13px] text-muted">Lien direct depuis l'application, sans frais</div>
            </div>
            <Badge tone="ok">Actif</Badge>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <div>
              <div className="text-sm font-semibold">Notifications dans l'application</div>
              <div className="mt-0.5 text-[13px] text-muted">Toujours actives, sans configuration</div>
            </div>
            <Badge tone="ok">Actif</Badge>
          </div>
        </div>
        <div className="border-t border-line-soft px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-[13px] text-muted">
              {pendingCount?.total ?? 0} message(s) en attente d'envoi. Sans clé Brevo, ils restent visibles dans
              l'application et la file est marquée « non envoyée ».
            </div>
            <form action={retryEmailOutbox}>
              <button type="submit" className="btn-ghost">
                Relancer les envois
              </button>
            </form>
          </div>
        </div>
      </Card>

      {outbox.length > 0 ? (
        <div className="mt-3.5">
          <Card>
            <div>
              {outbox.map((mail) => (
                <div key={mail.id} className="list-row">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] font-medium">{mail.subject}</div>
                    <div className="mt-0.5 text-xs text-muted">
                      {mail.to_email} · {formatDateFull(mail.created_at)} {formatTime(mail.created_at)}
                    </div>
                  </div>
                  <Badge tone={mail.status === "sent" ? "ok" : mail.status === "failed" ? "warn" : "default"}>
                    {mail.status === "sent" ? "Envoyé" : mail.status === "failed" ? "Échec" : mail.status === "skipped" ? "Non envoyé" : "En attente"}
                  </Badge>
                </div>
              ))}
            </div>
          </Card>
        </div>
      ) : null}

      <SectionTitle>Données</SectionTitle>
      <CardBody>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold">Exporter les joueurs</div>
            <div className="mt-0.5 text-[13px] text-muted">Nom, e-mail, club, classement, rôle · CSV</div>
          </div>
          <a href="/api/export/joueurs" className="btn-ghost">
            Exporter
          </a>
        </div>

        <Advanced>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-semibold">Journal des actions</div>
              <div className="mt-0.5 text-[13px] text-muted">Les douze dernières actions, lecture seule</div>
            </div>
          </div>
          <div className="divide-y divide-line-soft rounded-xl border border-line">
            {logs.length === 0 ? (
              <div className="px-4 py-3 text-[13px] text-muted">Aucune action enregistrée.</div>
            ) : (
              logs.map((entry) => (
                <div key={entry.id} className="flex items-start gap-3 px-4 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium">{entry.summary}</div>
                    <div className="mt-0.5 text-xs text-muted">
                      {entry.actor_name} · {formatDateFull(entry.created_at)} {formatTime(entry.created_at)}
                    </div>
                  </div>
                  <span className="text-[11px] text-muted">{entry.action}</span>
                </div>
              ))
            )}
          </div>
        </Advanced>
      </CardBody>
    </div>
  );
}
