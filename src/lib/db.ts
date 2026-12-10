import { getCloudflareContext } from "@opennextjs/cloudflare";

export type Row = Record<string, unknown>;

export type D1Result<T> = {
  results: T[];
  success: boolean;
  meta: { changes?: number; last_row_id?: number };
};

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Row>(column?: string): Promise<T | null>;
  all<T = Row>(): Promise<D1Result<T>>;
  run(): Promise<{ success: boolean; meta: { changes?: number } }>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = Row>(statements: D1PreparedStatement[]): Promise<Array<D1Result<T>>>;
  exec(query: string): Promise<{ count: number }>;
}

/**
 * Récupère la base D1 déclarée dans wrangler.jsonc. En développement, le pont
 * `initOpenNextCloudflareForDev` fournit la même base locale que wrangler ; en
 * production, c'est le binding du Worker.
 */
export function getDb(): D1Database {
  const context = getCloudflareContext();
  const binding = (context.env as { DB?: D1Database }).DB;
  if (!binding) {
    throw new Error(
      "Binding D1 `DB` introuvable. Vérifiez wrangler.jsonc et le fichier next.config.ts.",
    );
  }
  return binding;
}

export async function rows<T>(query: string, params: unknown[] = []): Promise<T[]> {
  const statement = params.length > 0 ? getDb().prepare(query).bind(...params) : getDb().prepare(query);
  const result = await statement.all<T>();
  return result.results ?? [];
}

export async function row<T>(query: string, params: unknown[] = []): Promise<T | null> {
  const statement = params.length > 0 ? getDb().prepare(query).bind(...params) : getDb().prepare(query);
  return statement.first<T>();
}

export async function value<T>(query: string, params: unknown[] = []): Promise<T | null> {
  const found = await row<Row>(query, params);
  if (!found) return null;
  const first = Object.values(found)[0];
  return (first as T) ?? null;
}

export type Statement = { query: string; params?: unknown[] };

/**
 * Exécute plusieurs requêtes indépendantes en **un seul** aller-retour vers la
 * base. Chaque requête D1 coûte un aller-retour : les regrouper est le moyen le
 * plus sûr de raccourcir l'affichage d'une page. Les résultats reviennent dans
 * l'ordre des requêtes.
 */
export async function batchRows<T = Row>(statements: Statement[]): Promise<T[][]> {
  if (statements.length === 0) return [];
  const db = getDb();
  const prepared = statements.map(({ query, params }) =>
    params && params.length > 0 ? db.prepare(query).bind(...params) : db.prepare(query),
  );
  const results = await db.batch<Row>(prepared);
  return results.map((result) => (result.results ?? []) as T[]);
}

/** Première ligne d'un résultat de `batchRows`, ou `null`. */
export function firstOf<T>(rows: Row[] | undefined): T | null {
  return rows && rows.length > 0 ? (rows[0] as T) : null;
}

export async function write(query: string, params: unknown[] = []): Promise<void> {
  const statement = params.length > 0 ? getDb().prepare(query).bind(...params) : getDb().prepare(query);
  await statement.run();
}

export function id(prefix: string): string {
  return `${prefix}_${crypto.randomUUID()}`;
}
