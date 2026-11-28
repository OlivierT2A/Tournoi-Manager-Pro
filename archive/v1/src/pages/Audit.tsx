import { DashboardShell } from "@/components/dashboard-shell";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "@/convex/_generated/api";
import { useAuth } from "@/hooks/use-auth";
import { isAdmin } from "@/lib/account";
import {
  AUDIT_CATEGORY_FILTERS,
  AUDIT_CATEGORY_LABELS,
  type AuditCategory,
  auditMeta,
  formatAuditTime,
} from "@/lib/audit";
import { cn } from "@/lib/utils";
import { useQuery } from "convex/react";
import {
  CalendarClock,
  Gavel,
  Lock,
  ScrollText,
  Search,
  Settings2,
  ShieldCheck,
  Trophy,
  UserCog,
} from "lucide-react";
import { useMemo, useState } from "react";

const CATEGORY_ICONS: Record<AuditCategory, typeof ShieldCheck> = {
  accounts: UserCog,
  settings: Settings2,
  venues: CalendarClock,
  tournaments: Trophy,
  matches: Gavel,
};

const CATEGORY_CLASSES: Record<AuditCategory, string> = {
  accounts: "bg-brand-soft text-primary",
  settings: "bg-muted text-muted-foreground",
  venues: "bg-brand-soft/60 text-primary",
  tournaments: "bg-highlight text-highlight-foreground",
  matches: "bg-muted text-foreground",
};

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3">
      <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {label}
      </p>
      <p className="mt-1 font-display text-2xl font-bold">{value}</p>
    </div>
  );
}

export default function Audit() {
  const { user } = useAuth();
  const admin = isAdmin(user);
  const [category, setCategory] = useState<"all" | AuditCategory>("all");
  const [search, setSearch] = useState("");
  const entries = useQuery(api.audit.list, admin ? { limit: 200 } : "skip");

  const filtered = useMemo(() => {
    if (!entries) return [];
    const needle = search.trim().toLowerCase();
    return entries.filter((entry) => {
      const meta = auditMeta(entry.action);
      if (category !== "all" && meta.category !== category) return false;
      if (!needle) return true;
      return [
        entry.summary,
        entry.actorName,
        entry.targetLabel,
        meta.label,
        ...entry.details.map((detail) => `${detail.label} ${detail.value}`),
      ]
        .filter((value): value is string => Boolean(value))
        .some((value) => value.toLowerCase().includes(needle));
    });
  }, [entries, category, search]);

  if (!admin) {
    return (
      <DashboardShell
        title="Journal des actions"
        description="Réservé aux administrateurs du club."
      >
        <section className="rounded-2xl border border-border bg-card p-6 text-center sm:p-10">
          <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-brand-soft text-primary">
            <Lock className="size-5" />
          </span>
          <h2 className="mt-4 text-lg font-bold tracking-tight">
            Accès réservé
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
            Le journal retrace qui a créé, modifié ou supprimé quoi. Il n'est
            lisible que par les administrateurs, et rien ne s'y écrit depuis
            l'interface : chaque ligne vient du serveur, au moment de l'action.
          </p>
        </section>
      </DashboardShell>
    );
  }

  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const todayCount =
    entries?.filter((entry) => entry.createdAt >= startOfDay.getTime()).length ??
    0;

  return (
    <DashboardShell
      title="Journal des actions"
      description="Qui a modifié quoi, et quand : la trace des décisions du club."
    >
      <section className="grid gap-3 sm:grid-cols-3">
        <Stat label="Actions enregistrées" value={entries?.length ?? "—"} />
        <Stat label="Aujourd'hui" value={todayCount} />
        <Stat label="Résultats affichés" value={filtered.length} />
      </section>

      <section className="rounded-2xl border border-border bg-card">
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <ScrollText className="size-4 text-primary" />
            <h2 className="text-base font-bold tracking-tight">Historique</h2>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative">
              <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Rechercher une action, un tournoi…"
                className="pl-9 sm:w-64"
              />
            </div>
            <Select
              value={category}
              onValueChange={(value) =>
                setCategory(value as "all" | AuditCategory)
              }
            >
              <SelectTrigger className="sm:w-44">
                <SelectValue placeholder="Catégorie" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Toutes les catégories</SelectItem>
                {AUDIT_CATEGORY_FILTERS.map((value) => (
                  <SelectItem key={value} value={value}>
                    {AUDIT_CATEGORY_LABELS[value]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {entries === undefined ? (
          <div className="px-4 py-16 text-center text-sm text-muted-foreground">
            Chargement du journal…
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-4 py-16 text-center text-sm text-muted-foreground">
            Aucune action ne correspond à ce filtre. Les prochaines décisions
            d'administration apparaîtront ici automatiquement.
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {filtered.map((entry) => {
              const meta = auditMeta(entry.action);
              const Icon = CATEGORY_ICONS[meta.category];
              return (
                <li key={entry._id} className="flex gap-3 p-4">
                  <span
                    className={cn(
                      "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full",
                      CATEGORY_CLASSES[meta.category],
                    )}
                  >
                    <Icon className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="font-medium">{entry.actorName}</span>
                      <span className="text-sm text-muted-foreground">
                        {entry.summary}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className="text-[10px]">
                        {meta.label}
                      </Badge>
                      {entry.targetLabel ? (
                        <span className="text-xs text-muted-foreground">
                          {entry.targetLabel}
                        </span>
                      ) : null}
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <CalendarClock className="size-3" />
                        {formatAuditTime(entry.createdAt)}
                      </span>
                    </div>
                    {entry.details.length > 0 ? (
                      <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                        {entry.details.map((detail, index) => (
                          <div
                            key={`${detail.label}-${index}`}
                            className="text-xs text-muted-foreground"
                          >
                            <dt className="inline">
                              {detail.label}
                              {" : "}
                            </dt>
                            <dd className="inline font-medium text-foreground">
                              {detail.value}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <p className="text-xs text-muted-foreground">
        Chaque création de tournoi, modification de modalités, changement de
        rôle, correction de classement, génération de tableau, affectation
        d'arbitre, correction de score et effacement de compte est enregistré
        automatiquement avec son auteur. Le journal est en lecture seule : il ne
        peut être ni modifié ni purgé depuis l'application, et il ne contient
        jamais d'e-mail ni de téléphone.
      </p>
    </DashboardShell>
  );
}
