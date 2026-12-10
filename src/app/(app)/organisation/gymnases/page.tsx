import { Badge, Card, EmptyState, Field, Notice, PageHeader, SectionTitle } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { row, rows } from "@/lib/db";
import { decryptField } from "@/lib/crypto";
import { createVenue, deleteVenue, setVenueActive, updateVenue } from "@/app/actions/organisation";
import { ConfirmSubmit } from "@/components/confirm-submit";

export default async function GymnasesPage({
  searchParams,
}: {
  searchParams: Promise<{
    cree?: string;
    modifie?: string;
    supprime?: string;
    reactive?: string;
    desactive?: string;
    erreur?: string;
    gymnase?: string;
    tournois?: string;
  }>;
}) {
  await requireStaff();
  const query = await searchParams;
  const venueRows = await rows<{
    id: string;
    name: string;
    address: string | null;
    city: string | null;
    postal_code: string | null;
    phone: string | null;
    email: string | null;
    is_active: number;
  }>("SELECT id, name, address, city, postal_code, phone, email, is_active FROM venues ORDER BY name");
  const venues = await Promise.all(
    venueRows.map(async (venue) => ({
      ...venue,
      phone: await decryptField(venue.phone),
      email: await decryptField(venue.email),
    })),
  );
  const usageRows = await rows<{ venue_id: string; total: number }>(
    "SELECT venue_id, COUNT(*) AS total FROM tournaments WHERE venue_id IS NOT NULL GROUP BY venue_id",
  );
  const usage = new Map(usageRows.map((row) => [row.venue_id, row.total]));

  const error =
    query.erreur === "nom"
      ? "Le nom du gymnase est obligatoire (deux caractères minimum)."
      : query.erreur === "introuvable"
        ? "Ce gymnase n'existe plus."
        : query.erreur === "utilise"
          ? `Ce gymnase est utilisé par ${Number(query.tournois) || 1} tournoi(s). Désactivez-le pour le retirer des choix, ou supprimez d'abord ces tournois.`
          : null;

  const modifier = venues.find((venue) => venue.id === query.gymnase);

  return (
    <div>
      <PageHeader title="Gymnases" subtitle={`${venues.length} lieu${venues.length > 1 ? "x" : ""} de tournoi`} />

      {query.cree ? (
        <div className="mt-4">
          <Notice tone="info">Gymnase ajouté.</Notice>
        </div>
      ) : null}
      {query.modifie ? (
        <div className="mt-4">
          <Notice tone="info">Gymnase mis à jour.</Notice>
        </div>
      ) : null}
      {query.supprime ? (
        <div className="mt-4">
          <Notice tone="info">Gymnase « {query.supprime} » supprimé.</Notice>
        </div>
      ) : null}
      {query.desactive ? (
        <div className="mt-4">
          <Notice tone="info">Gymnase désactivé : il n&apos;apparaît plus dans les nouveaux tournois.</Notice>
        </div>
      ) : null}
      {query.reactive ? (
        <div className="mt-4">
          <Notice tone="info">Gymnase réactivé.</Notice>
        </div>
      ) : null}
      {error ? (
        <div className="mt-4">
          <Notice>{error}</Notice>
        </div>
      ) : null}

      <div className="mt-5 grid gap-3.5 md:grid-cols-2">
        {venues.length === 0 ? (
          <div className="md:col-span-2">
            <Card>
              <EmptyState title="Aucun gymnase" hint="Ajoutez le lieu de vos tournois ci-dessous." />
            </Card>
          </div>
        ) : (
          venues.map((venue) => {
            const usedBy = usage.get(venue.id) ?? 0;
            return (
              <Card key={venue.id} className="p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[16px] font-semibold tracking-[-0.01em]">{venue.name}</div>
                    <div className="mt-1 text-[13px] text-muted">
                      {[venue.address, venue.postal_code, venue.city].filter(Boolean).join(" · ") || "Adresse non renseignée"}
                    </div>
                    {venue.phone ? <div className="mt-1 text-[13px] text-muted">{venue.phone}</div> : null}
                    {venue.email ? <div className="mt-1 text-[13px] text-muted">{venue.email}</div> : null}
                    <div className="mt-1 text-xs text-muted">
                      {usedBy > 0 ? `${usedBy} tournoi${usedBy > 1 ? "s" : ""} rattaché${usedBy > 1 ? "s" : ""}` : "Aucun tournoi rattaché"}
                    </div>
                  </div>
                  <Badge tone={venue.is_active ? "ok" : "warn"}>{venue.is_active ? "Actif" : "Inactif"}</Badge>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <form action={setVenueActive}>
                    <input type="hidden" name="venueId" value={venue.id} />
                    <button type="submit" className="btn-ghost">
                      {venue.is_active ? "Désactiver" : "Réactiver"}
                    </button>
                  </form>
                  {usedBy > 0 ? null : (
                    <form action={deleteVenue}>
                      <input type="hidden" name="venueId" value={venue.id} />
                      <ConfirmSubmit
                        className="inline-flex h-9 items-center rounded-lg px-3 text-[13px] font-semibold text-danger hover:bg-[#fdf1f0]"
                        message={`Supprimer le gymnase ${venue.name} ?\n\nCette action est définitive. Désactivez-le plutôt si vous voulez garder l'historique.`}
                      >
                        Supprimer
                      </ConfirmSubmit>
                    </form>
                  )}
                </div>

                <details className="mt-3" open={modifier?.id === venue.id}>
                  <summary className="cursor-pointer text-[13px] font-semibold text-accent-dark">Modifier</summary>
                  <form action={updateVenue} className="mt-3 grid gap-3 md:grid-cols-2">
                    <input type="hidden" name="venueId" value={venue.id} />
                    <Field label="Nom">
                      <input className="input" name="name" required minLength={2} defaultValue={venue.name} />
                    </Field>
                    <Field label="Téléphone">
                      <input className="input" name="phone" type="tel" defaultValue={venue.phone ?? ""} />
                    </Field>
                    <Field label="Adresse">
                      <input className="input" name="address" defaultValue={venue.address ?? ""} />
                    </Field>
                    <Field label="Ville">
                      <input className="input" name="city" defaultValue={venue.city ?? ""} />
                    </Field>
                    <Field label="Code postal">
                      <input className="input" name="postalCode" inputMode="numeric" defaultValue={venue.postal_code ?? ""} />
                    </Field>
                    <Field label="E-mail">
                      <input className="input" name="email" type="email" defaultValue={venue.email ?? ""} />
                    </Field>
                    <div className="flex justify-end md:col-span-2">
                      <button type="submit" className="btn-primary">
                        Enregistrer
                      </button>
                    </div>
                  </form>
                </details>
              </Card>
            );
          })
        )}
      </div>

      <SectionTitle>Ajouter un gymnase</SectionTitle>
      <Card className="p-5">
        <form action={createVenue} className="grid gap-3.5 md:grid-cols-2">
          <Field label="Nom">
            <input className="input" name="name" required minLength={2} placeholder="Gymnase des Lilas" />
          </Field>
          <Field label="Téléphone">
            <input className="input" name="phone" type="tel" />
          </Field>
          <Field label="Adresse">
            <input className="input" name="address" />
          </Field>
          <Field label="Ville">
            <input className="input" name="city" />
          </Field>
          <Field label="Code postal">
            <input className="input" name="postalCode" inputMode="numeric" />
          </Field>
          <Field label="E-mail">
            <input className="input" name="email" type="email" />
          </Field>
          <div className="flex justify-end md:col-span-2">
            <button type="submit" className="btn-primary">
              Ajouter le gymnase
            </button>
          </div>
        </form>
      </Card>
    </div>
  );
}
