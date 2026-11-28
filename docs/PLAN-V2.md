# Plan de refonte — CBAB Tournois v2

> Version 0.1 — 28 novembre 2026. Document de cadrage : il décrit la cible, le découpage
> et les choix à valider avant d'écrire la première ligne de code applicatif.

## 1. Résumé exécutif

La v1 fait le travail : le club gère ses tournois, ses inscriptions, ses scores et ses
classements, et les joueurs saisissent leur score depuis le téléphone. Mais elle repose sur
**deux systèmes à administrer** (un site statique Vite + un back-end Convex), duplique la
logique métier dans une application Expo qui parle directement à la base, et **aucune de ces
deux briques n'est publiable par Freebuff** : Convex est un service tiers, Expo demande EAS
et des comptes Apple/Google.

La v2 remplace cet ensemble par **une application Next.js déployée sur Freebuff Sites**,
adossée à **D1** (SQL), **R2**, **Sign in with Freebuff** et le **realtime Sites**. Une seule
URL, un seul journal de déploiement, un environnement de preview par itération. Le web et la
PWA sont publiés par le même geste ; l'application mobile native, quand le club la voudra,
consomme la **même API `v1`** sans réécrire les règles.

Ce qui n'est **pas** l'objectif : changer les règles du badminton, changer le métier, ou
ajouter des fonctionnalités. La v2 vise la **parité**, avec un socle plus simple à faire
évoluer.

## 2. Inventaire de la v1 (ce qu'il faut reprendre)

Chiffres relevés dans la v1 archivée (`archive/v1/`) : ~20 600 lignes de TypeScript, 125 fichiers source,
**~100 fonctions Convex** (queries, mutations, actions) et 12 pages.

### 2.1 Fonctionnel

| Domaine | Contenu v1 |
| --- | --- |
| Comptes | 4 rôles (`admin`, `organizer`, `referee`, `user`), portée par club pour l'organisateur, profils sportifs (licence, classement fédéral N1→NC, CPPH, niveau estimé), alias, comptes de démonstration, anonymisation et suppression. |
| Tournois | 4 formats : `classic` (poules + tableau), `timed` (ronde continue, jokers), `interclub` (rencontre par équipes SH/SD/DH/DD/MX), `championship` (championnat à l'année, tableaux simple/double, défis entre équipes éphémères). ~30 réglages par tournoi. |
| Inscriptions | Statuts `pending` / `confirmed` / `waitlist` / `cancelled`, validation par l'organisation, têtes de série, partenaire souhaité, joker, classement fédéral à l'inscription. |
| Équipes | Entrées (joueur, paire, équipe) composées de membres, tirage automatique équilibré ou homogène, paires genrées en mixte, équipes éphémères du championnat. |
| Matchs | Poules, tableau à élimination avec `nextMatchId`/`nextSlot`, ronde continue (terrains, chrono, file d'attente), interclub, championnat. Saisie officielle **ou** proposée par un joueur puis confirmée par le camp d'en face. |
| Classements | Barème points ou grille fédérale, victoire/nul/défaite configurables, classement par poule, par tournoi, par championnat. |
| Club | Gymnases avec coordonnées, annonces (in-app + e-mail Resend), notifications (journal + push Expo), journal d'audit, grille des classements en réglages, purges unitaires et massives. |
| Application | Landing publique, `/auth`, tableau de bord, tournois, détail tournoi (7 panneaux), mes matchs, gymnases, utilisateurs, réglages, journal. PWA avec service worker. |

### 2.2 Ce qui est bon et qu'on garde tel quel

- **`src/lib/badminton.ts`** (374 lignes, pur, sans dépendance) : échelle FFBad, grille de
  poids, composition des paires, ordre de lancement, planification des terrains. C'est le
  cœur métier — il se **copie** en v2, avec ses tests.
- **Le modèle de rôles et de portée** (`permissions.ts`) : les règles sont déjà écrites et
  documentées ; on les transpose en SQL et en garde-fous serveur.
- **Les libellés et la langue** : tout est en français, côté club. On ne traduit rien.
- **L'identité visuelle** : logo CBAB, bleu `#2b4ad4`, thème clair/sombre, mobile d'abord.
- **`SECURITY.md`** : la liste des garanties attendues (coordonnées masquées aux joueurs,
  effacement, journal sans données personnelles) devient la **spécification de recette**
  sécurité de la v2.

### 2.3 Ce qui coûte cher et qu'on abandonne

| Problème v1 | Conséquence | Réponse v2 |
| --- | --- | --- |
| Deux systèmes (Vite + Convex) | Deux comptes, deux facturations, deux endroits où chercher une panne. | **Une app Next.js sur Sites** : Worker + assets + base dans le même déploiement. |
| Convex non publiable par Freebuff | Impossible de livrer une URL de preview par itération depuis l'agent. | `sites_deploy` sur preview, une URL par itération, historique des reçus. |
| Auth maison (OTP e-mail + mots de passe scrypt, comptes `…@cbab.local`) | Réinitialisations, mots de passe partagés au bord du terrain, charge RGPD. | **Sign in with Freebuff** + fiches joueurs sans compte pour les joueurs qui ne se connectent jamais. |
| Logique dupliquée web/mobile | Deux implémentations des règles, deux fois les bugs. | Domaine pur dans `src/domain`, **une API** `v1`, un client typé. |
| `settings` en objet Convex de 30 champs | Migration de schéma à chaque réglage. | JSON validé par **zod** (source unique web + mobile), quelques colonnes indexées à côté. |
| Pas de tests | Chaque évolution du barème est un pari. | Tests **Vitest** sur le domaine pur (paires, classements, tableaux) — les seuls qui rapportent. |

## 3. Cible technique

| Brique | Choix | Pourquoi |
| --- | --- | --- |
| Framework | **Next.js, App Router**, TypeScript strict | Seul framework serveur pleinement pris en charge par `sites_prepare_next` (adaptateur OpenNext vérifié, cache R2, build reproductible). |
| Hébergement | **Freebuff Sites** (preview + production) | Publication native depuis l'agent, URL stable, secrets gérés, pas de compte Cloudflare. |
| Base | **D1** (SQLite) | Inclus, suffisant pour un club (quelques milliers de lignes/an), SQL exportable, migrations versionnées. |
| Accès données | SQL typé (requêtes préparées) + `zod` aux frontières | Pas d'ORM lourd : le schéma est petit et les requêtes de classement sont du SQL lisible. |
| UI | **Tailwind v4 + shadcn/ui** | Déjà la pile de la v1 : les composants se reprennent, l'équipe connaît. |
| Identité | **Sign in with Freebuff** | Pas de mot de passe à stocker, pas de réinitialisation, sessions et révocation gérées. |
| Temps réel | **Realtime Sites** (salles par tournoi) | Tableau des terrains, scores en attente, inscriptions : diffusion sans polling agressif. |
| E-mail | **Resend** (clé en secret de site) | Le club a déjà un compte ; l'outbox rend les envois rejouables. |
| Fichiers | **R2** | Exports CSV/PDF du club, sauvegardes ponctuelles. |
| Mobile | **PWA** puis **Expo** sur l'API `v1` | Voir § 7. |

### 3.1 Ce qu'il faut savoir avant de s'engager

- **Pas de cron garanti** sur un déploiement Sites : pas de tâche planifiée pour vider une
  file d'envoi. La v2 utilise une **table `email_outbox`** vidée à chaque requête
  authentifiée (`waitUntil`) plus un bouton « relancer les envois » côté organisation. Un
  envoi peut donc partir avec quelques minutes de retard, jamais se perdre.
- **Pas de Postgres, pas de `LISTEN/NOTIFY`** : le temps réel passe par le binding
  `REALTIME` (diffusion éphémère), la vérité reste dans D1, rechargée à chaque événement.
- **D1 est mono-écrivain** : parfait pour un club, à condition de ne pas faire de compteurs
  globaux par `UPDATE` à chaque score. Les classements se **calculent** à la lecture.
- **Le first-run n'a pas de « premier compte admin »** comme en v1 : l'administrateur est
  créé par le jeu de démonstration en local (`npm run db:seed`) ou par un organisateur
  existant, jamais par « le premier inscrit devient admin » (faille connue de la v1).

## 4. Architecture applicative

```
navigateur / PWA ─┐
                  ├─►  Worker Freebuff Sites
app Expo ─────────┘      ├─ /            pages Next.js (RSC) → HTML + hydration
                         ├─ /api/v1/*    Hono, JSON typé (mobile, exports, webhooks)
                         ├─ server actions (mutations web, CSRF same-origin)
                         ├─ D1 (SQL)      ── données du club
                         ├─ R2            ── exports, pièces jointes
                         ├─ REALTIME      ── salles « tournoi:<id> »
                         └─ Resend / Web Push / Expo Push (HTTP sortant)
```

Arborescence cible (application à la racine ; v1 archivée dans `archive/v1/`) :

```
.
  src/
    app/
      (public)/                  landing, connexion, mentions
      (club)/
        dashboard/               accueil, mes matchs, profil
        tournois/[id]/           détail : 7 panneaux de la v1
        tournois/                liste + création
        gymnases/  utilisateurs/  reglages/  journal/
      api/v1/                    Hono : auth, tournois, matchs, notifications, devices
    domain/                      PUR, sans Next ni SQL
      badminton.ts               repris de la v1 (poids, paires, terrains)
      standings.ts               classements poule / tournoi / championnat
      bracket.ts                 génération poules + tableaux
      schemas.ts                 zod : réglages de tournoi, formulaires, API
    db/
      schema.sql                 DDL de référence (docs/schema.sql)
      migrations/                0001_init.sql, 0002_…
      queries/                   une fonction par lecture, SQL préparé
    server/
      auth.ts                    session Freebuff → profil + rôle
      scope.ts                   garde-fous club/portée (équivalent permissions.ts)
      actions/                   mutations (registrations, matches, annonces…)
      realtime.ts                publication des événements de tournoi
      mail/  push/
    components/                  shadcn/ui + composants métier de la v1
    lib/                         utilitaires (dates, formatage, CSV)
  public/                        logo, icônes, manifest, service worker
```

Règle de dépendance : `domain` ne connaît personne ; `server` connaît `domain` et `db` ;
`app` ne parle qu'à `server` (ou à l'API pour le mobile). Un composant React n'importe
jamais une requête SQL.

## 5. Modèle de données (voir `docs/schema.sql`)

17 tables : `clubs`, `users`, `app_settings`, `venues`, `tournaments`, `registrations`,
`entries`, `entry_members`, `matches`, `announcements`, `announcement_reads`,
`notifications`, `push_devices`, `app_sessions`, `audit_logs`, `league_challenges`,
`email_outbox`.

Choix structurants :

1. **Les identifiants v1 sont conservés** (`_id` Convex = `id` TEXT en v2). Aucune table de
   correspondance à maintenir pendant la migration, les liens `next_match_id`,
   `winner_entry_id`, `members` restent valides.
2. **`tournaments.settings` en JSON** validé par zod, avec `format`, `status`, `club_id`,
   `start_date` en colonnes indexées. Les 30 réglages évoluent sans migration.
3. **`entry_members` remplace le tableau `members`** : contrainte d'intégrité, et une
   requête « matchs d'un joueur » devient un `JOIN` au lieu d'un scan.
4. **`registrations` a une unicité partielle** `(tournament_id, user_id)` hors annulées :
   plus de double inscription possible, ce que la v1 devait vérifier à la main.
5. **Tout est supprimable en cascade** sur un tournoi (`ON DELETE CASCADE`) : la purge
   massive de la v1 devient un `DELETE` unique, atomique.
6. **Dates en millisecondes epoch**, comme la v1, pour que l'import soit direct.

## 6. Sécurité, rôles et RGPD

- **L'autorisation vit dans `server/scope.ts`**, pas dans l'interface : chaque lecture et
  chaque mutation commence par `requireViewer` / `requireManager(tournament)` /
  `requireStaff` / `requireAdmin`, exactement la matrice de la v1 ; un organisateur reste
  borné à son club, un arbitre à la saisie de score, un joueur à ses propres données.
- **Coordonnées** : les e-mails et téléphones ne sortent que pour les officiels du tournoi
  concerné, jamais dans une liste publique, jamais dans le journal.
- **Sessions mobiles** : jetons porteurs opaques, **hachés en SHA-256** dans `app_sessions`,
  révocables un par un (`last_used_at`, `revoked_at`). Rien de réutilisable si la base fuite.
- **Effacement** : `anonymize` (le joueur garde son historique sportif, son identité
  disparaît) et `delete` (compte sans historique). Les deux écrivent au journal **sans**
  e-mail ni téléphone. Les inscriptions et noms d'équipe sont mis à jour dans la transaction.
- **Secrets** : `DATA_ENCRYPTION_KEY`, `BREVO_API_KEY`, clés VAPID Web Push vivent dans
  les secrets du site, jamais dans le dépôt ni dans les assets.
- **En-têtes** : CSP stricte servie par le Worker (plus de `_headers` dépendant de
  l'hébergeur), `no-store` sur les réponses personnalisées, `isSameOriginRequest` sur toutes
  les mutations web.
- **Journal d'audit** en ajout seul : aucune route de mise à jour ni de suppression.

## 7. Téléphone : deux étapes, un seul contrat

**Étape A — PWA (dans le périmètre publié).** Le site est déjà mobile-first ; on ajoute
manifest, icônes, service worker, et surtout une **file d'attente de scores hors-ligne**
(`IndexedDB` + rejeu idempotent) parce que le gymnase n'a pas de réseau. Web Push (VAPID)
prévient d'une annonce ou d'un score à valider. Installation depuis le navigateur, aucune
boutique, aucune clé. C'est ce que Freebuff publie, donc c'est **disponible dès la mise en
ligne**.

**Étape B — Expo natif (hors Freebuff, décision du club).** Même API `v1`, même contrat zod,
mêmes règles (`src/domain` publié comme paquet). Les 4 écrans de la v1 sont conservés (mes
matchs, tournois, notifications, profil), plus le verrou biométrique et les notifications
Expo. Authentification par **appairage** : l'utilisateur connecté sur le web affiche un QR
code, l'app l'échange contre un jeton porteur (table `app_sessions`) — pas de mot de passe
saisi au bord du terrain, pas de dépendance à un flux OIDC natif non éprouvé. Publication
par EAS, comptes Google Play / Apple Developer à la charge du club.

Le plan ne construit **rien** de l'étape B avant que l'étape A soit en production : l'API et
le contrat sont écrits dès P2 pour que l'étape B ne soit qu'une interface.

## 8. Découpage en lots

Estimations indicatives, une personne assistée, en jours de travail.

| Lot | Contenu | Livrable vérifiable | Jours |
| --- | --- | --- | --- |
| **P0 — Cadrage** ✅ | Plan, schéma, décisions, dépôt isolé. | Ce dépôt, ses 4 documents. | 0,5 |
| **P1 — Socle** | Next.js + Tailwind + shadcn, D1 locale, migrations, session Freebuff, rôles, layout club (barre latérale, nav publique), thème CBAB, premier déploiement preview. | On se connecte, on voit son rôle, la base est créée, l'URL de preview tourne. | 3–4 |
| **P2 — Cœur tournoi** | Tournois (classic + timed), gymnases, inscriptions avec validation, équipes, génération poules/tableau, saisie de score (officiels et joueurs + confirmation), classements, mes matchs. Portage de `domain/`. | Un tournoi complet se déroule de bout en bout, sur téléphone. | 8–10 |
| **P3 — Club** | Comptes et fiches joueurs, rôles, profils sportifs, réglages (grille), annonces + e-mail, notifications in-app, journal d'audit, purges et anonymisation, exports CSV. | Le club peut administrer sans passer par la console. | 5–6 |
| **P4 — Formats avancés + live** | Interclub, championnat et défis, ronde continue (terrains/chrono/file), realtime, Web Push, outbox e-mail robuste, données de démonstration. | Parité fonctionnelle complète avec la v1. | 8–10 |
| **P5 — Bascule** | Import des données v1, réconciliation des classements, recette avec 2–3 organisateurs, bascule et archive. | Le club joue sur v2, v1 en lecture seule. | 4–5 |
| **P6 — Mobile** | PWA : hors-ligne scores, push, install. (Option) Expo : appairage, 4 écrans, biométrie. | App installée sur les téléphones du club. | 4–5 (+8–10) |

**Point de bascule recommandé : fin de P4.** Entre P1 et P4, la v2 tourne en preview et sert
de terrain d'essai (données de démonstration) sans jamais toucher au site du club.

## 9. Migration et bascule (détail dans `docs/MIGRATION.md`)

1. **Gel des écritures** v1 un dimanche soir, export `convex export` complet archivé.
2. **Import** par un script Node qui conserve les identifiants et charge D1 par lots.
3. **Revendication des profils** : à sa première connexion Freebuff, un joueur dont l'e-mail
   correspond à une fiche importée la reprend. Les autres fiches restent des « joueurs sans
   compte », gérables par l'organisation — exactement le cas des comptes `…@cbab.local` de
   la v1, sans le mot de passe.
4. **Réconciliation** : un script recalcule les classements des tournois terminés en v2 et
   les compare à ceux de la v1. Écart non nul = on ne bascule pas.
5. **Bascule** : `sites_set_published` sur production, v1 conservée en lecture seule 30 jours
   (le dossier `archive/v1/isolate/` contient déjà un build statique utilisable comme
   archive), retour arrière possible en réactivant les écritures v1.

## 10. Risques et parades

| Risque | Parade |
| --- | --- |
| Refonte plus longue que prévu, club sans outil | v2 en preview dès P1 ; v1 reste la production jusqu'à P4 ; lots livrables un par un. |
| Régressions de règles (barèmes, paires, tableaux) | `domain/` repris tel quel + tests Vitest + réconciliation des classements avant bascule. |
| Perte de fonctionnalité discrète | La matrice de `SECURITY.md` et les 7 panneaux du détail tournoi servent de checklist de parité. |
| Identité : joueurs sans e-mail / sans compte Freebuff | Fiches joueurs sans compte, inscription au comptoir par l'organisation, appairage mobile. |
| Pas de cron pour les e-mails | Outbox vidée à la requête + bouton « relancer » + état affiché honnêtement (comme la v1). |
| Réseau absent en gymnase | File hors-ligne PWA, rejeu idempotent des scores, états « en attente d'envoi » visibles. |
| Dépendance à un seul hébergeur | SQL standard et export D1 : les données restent portables ; le code Next.js n'utilise que des bindings documentés. |

## 11. Hors périmètre v2 (volontairement)

Pas de multi-club avec facturation, pas de gestion de ligue régionale, pas de paiement en
ligne, pas de calendrier fédéral automatique, pas de messagerie entre joueurs, pas d'app
iOS/Android en magasin avant la P6. Si l'un de ces sujets arrive, il entre par une décision
écrite, pas par une demande orale au milieu d'un lot.

## 12. Première semaine (P1, concrètement)

1. `sites_create` (projet « cbab-tournois-v2 ») puis `sites_add_storage` D1 (`DB`) et R2
   (`FILES`) sur l'environnement preview.
2. `create-next-app` (App Router, TS, Tailwind), shadcn/ui, `src/domain` avec
   `badminton.ts` importé de la v1 et ses tests.
3. `docs/schema.sql` appliqué en local (`wrangler d1 execute --local`), une commande de
   migration, un jeu de données d'amorçage (1 club, 8 joueurs, 1 gymnase).
4. `sites_enable_auth`, `@freebuff/auth`, page de connexion, garde `requireViewer`, layout
   du tableau de bord avec le logo et les couleurs CBAB.
5. `sites_prepare_next` + `sites_deploy` sur **preview**, URL partagée à l'organisateur pour
   un premier retour avant d'attaquer P2.
