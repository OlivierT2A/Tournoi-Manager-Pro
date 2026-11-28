// Chemin relatif volontaire : ce module est partagé avec le back-end Convex,
// qui ne résout pas l'alias `@/`.

/**
 * Normalisation d'un nom ou d'un alias pour la recherche : on ignore la casse,
 * les accents et les espaces superflus, parce qu'un joueur tape « mehdi »,
 * « Méhdi » ou «  Bouzid » indifféremment. Le même algorithme sert côté
 * serveur (recherche) et côté interface (surlignage éventuel), donc une
 * recherche correspond toujours à ce qui a été indexé.
 */
export function normalizeSearch(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/**
 * Deux noms (ou alias) désignent-ils le même joueur ? Utilisé pour éviter les
 * doublons d'alias dans le registre.
 */
export function sameSearchTerm(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const left = normalizeSearch(a);
  return left.length > 0 && left === normalizeSearch(b);
}
