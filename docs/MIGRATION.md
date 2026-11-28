# Migration v1 → v2

Objectif : reprendre l'historique du club sans table de correspondance, sans perte de
classement, et sans jamais laisser le club sans outil.

## Principe

Les identifiants Convex (`_id`, chaînes comme `j57ab…`) deviennent les `id` TEXT de D1.
Toutes les références de la v1 (`nextMatchId`, `winner`, `members`, `tournamentId`…) sont
donc valides telles quelles : **aucun remappage**, donc aucune erreur de remappage.

## Ce qui se transfère

| v1 (Convex) | v2 (D1) | Remarque |
| --- | --- | --- |
| `users` | `users` | `auth_subject` NULL : les profils sont à revendiquer (voir plus bas). Champs sportifs conservés. |
| `authAccounts`, `authSessions`, `authRefreshTokens` | — | Non transférables : hachages scrypt internes à Convex Auth. |
| `clubs` (si présente) / champ `club` des comptes et tournois | `clubs` | Un club par valeur distincte rencontrée. |
| `venues` | `venues` | Direct, `demo` conservé. |
| `tournaments` | `tournaments` | `settings` recopié en JSON ; `format` extrait dans sa colonne. |
| `registrations` | `registrations` | Direct, y compris `status`, têtes de série, jokers. |
| `entries` | `entries` + `entry_members` | Le tableau `members` éclate en lignes `entry_members` (position = index). |
| `matches` | `matches` | Direct, `order` → `seq`, scores et états `pending*` conservés. |
| `leagueChallenges` | `league_challenges` | Direct. |
| `announcements` | `announcements` + `announcement_reads` | `readBy` éclate en lignes. |
| `notifications` | `notifications` | Direct, y compris `readAt` et `pushStatus`. |
| `pushTokens` | `push_devices` (`kind = 'expo'`) | Les jetons Expo restent valides ; `notificationsEnabled` → `enabled`. |
| `auditLogs` | `audit_logs` | Direct ; `details` recopié en JSON. |
| `appSettings` | `app_settings` | Clé `levelGrid` → `level_grid`, valeur JSON. |

Douze tables v1, douze tables v2 : rien n'est laissé de côté. Les comptes `…@cbab.local`
deviennent des **fiches joueurs sans compte** (`auth_subject` NULL), ce qu'ils étaient déjà
en pratique.

## Procédure

### 0. Gel

Un dimanche soir, après le dernier tournoi du week-end : plus d'écriture en v1 (statut
« gelé » annoncé aux organisateurs). On note le nombre de lignes de chaque table pour la
vérification finale.

### 1. Export

```bash
# dans le dépôt v1, avec les droits du déploiement de production
npx convex export --path ./cbab-v1-export.zip
mkdir -p v2/.migration && unzip -o ./cbab-v1-export.zip -d v2/.migration/export
```

Le dossier `v2/.migration/` est ignoré par git (données personnelles, jamais commitées,
supprimées après la bascule).

### 2. Génération du SQL

`v2/scripts/import-v1.ts` (écrit en P5) lit les JSONL, applique les transformations du
tableau ci-dessus et produit des fichiers `0001-chunk-XX.sql` :

- valeurs échappées (`'` doublé), JSON sérialisé une seule fois ;
- lots de 500 lignes maximum ;
- ordre : `clubs` → `users` → `venues` → `tournaments` → `registrations` → `entries` →
  `entry_members` → `matches` (deux passes : insertion, puis `next_match_id` pour respecter
  la clé étrangère) → `announcements` → `notifications` → `audit_logs` → `app_settings`.

### 3. Chargement

```bash
npx wrangler d1 execute cbab-v2-preview --remote --file v2/.migration/sql/0001-chunk-01.sql
# … puis vérification des comptes
npx wrangler d1 execute cbab-v2-preview --remote \
  --command "SELECT 'users', count(*) FROM users UNION ALL SELECT 'matches', count(*) FROM matches"
```

Chaque comptage doit égaler celui relevé au gel. Un écart = on s'arrête et on explique.

### 4. Revendication des profils

- À la première connexion Freebuff, si un profil `users` a le même e-mail et
  `auth_subject IS NULL`, il est rattaché au `sub` du jeton. Un profil déjà rattaché à un
  autre `sub` n'est jamais écrasé.
- Écran d'administration « rattacher un profil à un compte » pour les cas ambigus
  (deux homonymes, e-mail changé, fiche sans e-mail).
- Une fiche jamais revendiquée reste utilisable par l'organisation (inscription au comptoir).

### 5. Recette (avant toute bascule)

1. **Trois tournois témoins** rouverts en lecture : un classic terminé, un timed, un
   interclub. Comparaison écran v1 / écran v2, panneau par panneau.
2. **Réconciliation des classements** : `v2/scripts/reconcile.ts` recalcule les classements
   de chaque tournoi terminé avec `src/domain/standings.ts` et les compare aux valeurs v1
   (export CSV). Tout écart est un bug de portage, pas une tolérance.
3. **Sécurité** : un joueur ne voit aucun e-mail ni téléphone d'un autre ; un organisateur
   d'un autre club ne peut pas ouvrir un tournoi ; un arbitre ne peut pas gérer un tournoi.
4. **Un tournoi blanc** joué par 2 organisateurs sur téléphone, en preview, avec de vraies
   inscriptions et de vrais scores, réseau coupé à mi-parcours (file hors-ligne).

### 6. Bascule

1. `sites_set_published` en production sur `cbab-tournois-v2`.
2. Le domaine du club pointe sur le site (30 min de propagation).
3. v1 passe en **lecture seule** et reste accessible 30 jours (le build statique de
   `isolate/` suffit comme archive).
4. Les écritures v1 ne sont réactivées qu'en cas de retour arrière décidé le jour même —
   après 48 h, la v2 fait foi et un retour arrière coûterait une reprise de données.

## Après la bascule

- Suppression de `v2/.migration/` (données personnelles) et de l'export Convex local.
- Sauvegarde : `wrangler d1 export` programmée chaque semaine, déposée dans R2 ou chez le
  club. Un club, une base, un fichier `.sql` : la restauration est une commande.
- Le déploiement Convex peut être mis en pause après les 30 jours d'archive.
