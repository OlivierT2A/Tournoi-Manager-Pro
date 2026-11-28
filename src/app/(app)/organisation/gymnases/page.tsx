import { Badge, Card, EmptyState, Field, Notice, PageHeader, SectionTitle } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { rows } from "@/lib/db";
import { decryptField } from "@/lib/crypto";
import { createVenue } from "@/app/actions/organisation";

export default async function GymnasesPage({
  searchParams,
}: {
  searchParams: Promise<{ cree?: string; erreur?: string }>;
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
    is_active: number;
  }>("SELECT id, name, address, city, postal_code, phone, is_active FROM venues ORDER BY name");
  const venues = await Promise.all(
    venueRows.map(async (venue) => ({ ...venue, phone: await decryptField(venue.phone) })),
  );

  return (
    <div>
      <PageHeader title="Gymnases" subtitle={`${venues.length} lieu${venues.length > 1 ? "x" : ""} de tournoi`} />

      {query.cree ? (
        <div className="mt-4">
          <Notice tone="info">Gymnase ajouté.</Notice>
        </div>
      ) : null}
      {query.erreur ? (
        <div className="mt-4">
          <Notice>Le nom du gymnase est obligatoire.</Notice>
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
          venues.map((venue) => (
            <Card key={venue.id} className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[16px] font-semibold tracking-[-0.01em]">{venue.name}</div>
                  <div className="mt-1 text-[13px] text-muted">
                    {[venue.address, venue.postal_code, venue.city].filter(Boolean).join(" · ") || "Adresse non renseignée"}
                  </div>
                </div>
                <Badge tone={venue.is_active ? "ok" : "warn"}>{venue.is_active ? "Actif" : "Inactif"}</Badge>
              </div>
              {venue.phone ? <div className="mt-2.5 text-[13px] text-muted">{venue.phone}</div> : null}
            </Card>
          ))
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
