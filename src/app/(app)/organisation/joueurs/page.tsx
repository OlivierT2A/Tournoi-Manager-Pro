import { Badge, Card, Field, Notice, PageHeader, SectionTitle } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { rows } from "@/lib/db";
import { decryptField } from "@/lib/crypto";
import { ROLE_LABELS, type Role } from "@/domain/types";
import { LEVELS } from "@/domain/badminton";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { createPlayer, deletePlayer, resetPlayerPassword, updatePlayerRole } from "@/app/actions/organisation";

const MESSAGES: Record<string, string> = {
  ok: "Compte mis à jour.",
  role: "Rôle mis à jour.",
  supprime: "Compte supprimé : la personne ne peut plus se connecter.",
  motdepasse: "Mot de passe provisoire enregistré.",
};

const ERRORS: Record<string, string> = {
  champs: "Nom, e-mail valide et mot de passe d'au moins 10 caractères sont nécessaires.",
  existe: "Un compte utilise déjà cet e-mail.",
  droits: "Vous ne pouvez pas modifier ce compte : son rôle est égal ou supérieur au vôtre.",
  soi: "Vous ne pouvez pas modifier ni supprimer votre propre compte.",
  introuvable: "Compte introuvable.",
  motdepasse: "Le mot de passe doit contenir au moins 10 caractères.",
  role: "Rôle inconnu.",
  dernier: "Impossible de supprimer le dernier administrateur.",
  profil:
    "Renseignez le surnom, le sexe et le profil sportif du joueur : un classement fédéral ou, à défaut, un niveau estimé entre 1 et 10.",
};

export default async function JoueursPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const viewer = await requireStaff();
  const query = await searchParams;

  const playerRows = await rows<{
    id: string;
    name: string;
    email: string;
    role: Role;
    level: string | null;
    must_change_password: number;
    club_name: string | null;
  }>(
    `SELECT u.id, u.name, u.email, u.role, u.level, u.must_change_password, c.name AS club_name
       FROM users u LEFT JOIN clubs c ON c.id = u.club_id
      WHERE u.deleted_at IS NULL
      ORDER BY u.role, u.name`,
  );
  const players = await Promise.all(
    playerRows.map(async (player) => ({ ...player, email: (await decryptField(player.email)) ?? "—" })),
  );

  const allRoles = Object.keys(ROLE_LABELS) as Role[];
  const assignableRoles: Role[] = viewer.role === "admin" ? allRoles : ["player", "referee"];
  // Un organisateur ne touche ni à un administrateur ni à un autre organisateur ;
  // seul un administrateur peut rétrograder un pair avant de le supprimer.
  const canManage = (player: { id: string; role: Role }) =>
    player.id !== viewer.id &&
    (viewer.role === "admin" || (player.role !== "admin" && player.role !== "organizer"));

  // Les succès arrivent en `?supprime=nom` ou `?role=ok`, les refus en `?erreur=code`.
  const message = query.erreur
    ? undefined
    : query.cree
      ? `Compte créé pour ${query.cree}.`
      : query.supprime
        ? `Compte de ${query.supprime} supprimé.`
        : Object.entries(MESSAGES).find(([key]) => query[key])?.[1];
  const error = query.erreur ? ERRORS[query.erreur] ?? "L'action a été refusée." : undefined;

  return (
    <div>
      <PageHeader title="Joueurs" subtitle={`${players.length} compte${players.length > 1 ? "s" : ""} · tous ont un moyen de connexion`} />

      {message ? (
        <div className="mt-4">
          <Notice tone="info">{message}</Notice>
        </div>
      ) : null}
      {error ? (
        <div className="mt-4">
          <Notice>{error}</Notice>
        </div>
      ) : null}

      <SectionTitle>Comptes</SectionTitle>
      <Card>
        <div>
          {players.map((player) => {
            const editable = canManage(player);
            return (
              <div key={player.id} className="list-row flex-wrap">
                <div className="w-full min-w-0 sm:w-auto sm:flex-1">
                  <div className="truncate text-[14.5px] font-semibold">
                    {player.name}
                    {player.id === viewer.id ? <span className="ml-2 text-xs font-normal text-muted">(vous)</span> : null}
                  </div>
                  <div className="mt-0.5 truncate text-[13px] text-muted">
                    {player.email}
                    {player.club_name ? ` · ${player.club_name}` : ""}
                    {player.level ? ` · ${player.level}` : ""}
                  </div>
                </div>

                {player.must_change_password === 1 ? <Badge tone="warn">À activer</Badge> : null}
                {editable ? null : <Badge>{ROLE_LABELS[player.role]}</Badge>}

                {editable ? (
                  <form action={updatePlayerRole} className="flex items-center gap-1.5">
                    <input type="hidden" name="userId" value={player.id} />
                    <select className="select h-9 w-[150px] text-[13px]" name="role" defaultValue={player.role}>
                      {assignableRoles.map((role) => (
                        <option key={role} value={role}>
                          {ROLE_LABELS[role]}
                        </option>
                      ))}
                    </select>
                    <button type="submit" className="btn-quiet">
                      Appliquer
                    </button>
                  </form>
                ) : null}

                {editable && player.role !== "player" ? (
                  <form action={updatePlayerRole}>
                    <input type="hidden" name="userId" value={player.id} />
                    <input type="hidden" name="role" value="player" />
                    <ConfirmSubmit
                      className="inline-flex h-9 items-center rounded-lg px-3 text-[13px] font-semibold text-accent-dark hover:bg-accent-soft"
                      message={`Rétrograder ${player.name} au rang de joueur ?\n\nLa personne perd l'accès à l'organisation. Vous pourrez ensuite supprimer son compte.`}
                    >
                      Rétrograder en joueur
                    </ConfirmSubmit>
                  </form>
                ) : null}

                {player.id === viewer.id ? null : (
                  <form action={deletePlayer}>
                    <input type="hidden" name="userId" value={player.id} />
                    <ConfirmSubmit
                      className="inline-flex h-9 items-center rounded-lg px-3 text-[13px] font-semibold text-danger hover:bg-[#fdf1f0]"
                      message={`Supprimer le compte de ${player.name} ?\n\nLa personne ne pourra plus se connecter et l'adresse sera libérée. Les tournois déjà joués gardent son nom.`}
                    >
                      Supprimer
                    </ConfirmSubmit>
                  </form>
                )}

                <details className="w-full">
                  <summary className="cursor-pointer text-[13px] font-semibold text-accent-dark">
                    Mot de passe provisoire
                  </summary>
                  <form action={resetPlayerPassword} className="mt-2 flex flex-wrap items-end gap-2">
                    <input type="hidden" name="userId" value={player.id} />
                    <input
                      className="input max-w-[240px]"
                      name="password"
                      type="text"
                      minLength={10}
                      required
                      placeholder="Mot de passe provisoire"
                    />
                    <button type="submit" className="btn-ghost">
                      Réinitialiser
                    </button>
                    <span className="text-xs text-muted">La personne devra le changer à sa prochaine connexion.</span>
                  </form>
                </details>
              </div>
            );
          })}
        </div>
      </Card>

      {viewer.role === "admin" ? (
        <p className="mt-3 text-[12.5px] leading-relaxed text-muted">
          Pour supprimer un administrateur ou un organisateur, rétrogradez-le d'abord en joueur avec le bouton
          « Rétrograder en joueur », puis supprimez le compte. Le dernier administrateur ne peut pas être supprimé.
        </p>
      ) : null}

      <SectionTitle>Ajouter un compte</SectionTitle>
      <Card className="p-5">
        <p className="text-[13px] text-muted">
          Les nouveaux joueurs peuvent désormais créer leur compte eux-mêmes depuis la page de connexion. Ce
          formulaire reste utile pour une personne qui n'utilise ni Google ni Apple : créez le compte, remettez-lui le
          mot de passe provisoire, il le changera à la première connexion.
        </p>
        <form action={createPlayer} className="mt-4 grid gap-3.5 md:grid-cols-2">
          <Field label="Nom affiché">
            <input className="input" name="name" required minLength={2} />
          </Field>
          <Field label="E-mail">
            <input className="input" name="email" type="email" required />
          </Field>
          <Field label="Surnom" hint="Nom court utilisé au bord du terrain.">
            <input className="input" name="alias" required minLength={2} maxLength={40} />
          </Field>
          <Field label="Sexe">
            <select className="select" name="gender" required defaultValue="">
              <option value="">À choisir</option>
              <option value="female">Femme</option>
              <option value="male">Homme</option>
            </select>
          </Field>
          <Field label="Classement fédéral">
            <select className="select" name="level" defaultValue="">
              <option value="">Aucun</option>
              {LEVELS.map((level) => (
                <option key={level} value={level}>
                  {level}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Niveau estimé" hint="1 à 10, si la personne n'est pas classée.">
            <input className="input" name="weightEstimate" type="number" min={1} max={10} step={0.5} />
          </Field>
          <Field label="Rôle">
            <select className="select" name="role" defaultValue="player">
              {assignableRoles
                .filter((role) => role !== "admin")
                .map((role) => (
                  <option key={role} value={role}>
                    {ROLE_LABELS[role]}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Mot de passe provisoire" hint="10 caractères minimum.">
            <input className="input" name="password" type="text" required minLength={10} />
          </Field>
          <div className="flex justify-end md:col-span-2">
            <button type="submit" className="btn-primary">
              Créer le compte
            </button>
          </div>
        </form>
      </Card>
    </div>
  );
}
