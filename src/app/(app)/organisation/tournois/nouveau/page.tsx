import Link from "next/link";
import { Notice, PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { rows } from "@/lib/db";
import { createTournament } from "@/app/actions/organisation";
import { DEFAULT_SETTINGS } from "@/domain/types";
import { capacityHint, capacityRules, capacitySuggestion } from "@/domain/capacity";
import { TournamentForm } from "@/components/tournament-form";

export default async function NouveauTournoiPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await requireStaff();
  const params = await searchParams;
  const venues = await rows<{ id: string; name: string; city: string | null }>(
    "SELECT id, name, city FROM venues WHERE is_active = 1 ORDER BY name",
  );

  const plafond = Number(params.plafond) || 0;
  const unite = Number(params.unite) || 1;
  const minimum = Number(params.minimum) || 2;
  const error =
    params.erreur === "nom"
      ? "Donnez un nom au tournoi (deux caractères minimum)."
      : params.erreur === "plafond"
        ? `Un plafond de ${plafond} joueurs ne convient pas à ce format : il faut ${
            unite > 1 ? `un multiple de ${unite} joueurs` : `${minimum} joueurs minimum`
          }. Essayez ${capacitySuggestion(plafond, unite, minimum)} joueurs.`
        : null;

  return (
    <div>
      <PageHeader
        title="Nouveau tournoi"
        subtitle="Seuls les champs essentiels sont demandés ; tout reste modifiable tant que les matchs n'ont pas commencé."
        action={
          <Link href="/organisation/tournois" className="btn-ghost">
            Annuler
          </Link>
        }
      />

      {error ? (
        <div className="mt-4">
          <Notice>{error}</Notice>
        </div>
      ) : null}

      <div className="mt-5">
        <TournamentForm
          action={createTournament}
          venues={venues}
          submitLabel="Créer le tournoi"
          capacityHelp={capacityHint(capacityRules(DEFAULT_SETTINGS))}
        />
      </div>
    </div>
  );
}
