# API `v1` — contrat partagé web / PWA / mobile

Une seule surface HTTP, consommée par l'application mobile et par tout client qui n'est pas
le rendu serveur (exports, scripts du club). Le web passe par les mêmes fonctions de service,
appelées depuis les Server Actions : la règle métier n'existe qu'une fois.

- Base : `https://<site>/api/v1`
- Format : JSON, dates en millisecondes epoch (comme la v1 et la base).
- Erreurs : `{ "error": { "code": "forbidden", "message": "…" } }` avec un code stable et un
  message français affichable tel quel.
- Contrat de types : `src/domain/schemas.ts` (zod) — c'est lui qui fait foi, pas ce document.

## Authentification

| Client | Moyen |
| --- | --- |
| Navigateur | Cookie de session `@freebuff/auth` (SameSite=Lax), lectures seules en `GET`. |
| Mobile | `Authorization: Bearer <jeton>` — jeton opaque obtenu par appairage, stocké haché (SHA-256) dans `app_sessions`. |
| Mutations navigateur | Server Action, `isSameOriginRequest` vérifié ; l'API `v1` refuse une mutation par cookie sans en-tête d'origine valide. |

Appairage mobile :

1. `POST /api/v1/devices/pairing` (session web) → `{ code, expiresAt }`, code à 8 caractères,
   valable 5 minutes, à usage unique, affiché en QR.
2. `POST /api/v1/devices/pair` (public, limité en débit) `{ code, deviceLabel, platform }` →
   `{ token }`. Le serveur renvoie le jeton **une seule fois**.
3. `DELETE /api/v1/devices/sessions/:id` révoque un appareil ; `POST /api/v1/signout-all`
   révoque tout.

## Ressources

### Compte

| Méthode | Chemin | Rôle | Effet |
| --- | --- | --- | --- |
| `GET` | `/me` | connecté | Profil, rôle, club, poids de jeu calculé, droits (`canManage`, `canScore`, `isAdmin`). |
| `PATCH` | `/me` | connecté | Nom affiché, alias, téléphone, genre, licence, classement, niveau estimé. |
| `GET` | `/players?q=` | officiel | Recherche pour autocomplétion (nom, alias) — sans coordonnées. |
| `GET` | `/users` | admin / organisateur | Registre paginé, filtré par rôle et club. |
| `POST` | `/users` | admin / organisateur | Crée une fiche joueur (sans compte) ou un compte. |
| `PATCH` | `/users/:id` | admin / organisateur | Profil sportif, rôle (bornes de la v1 : jamais ≥ son rôle). |
| `POST` | `/users/:id/anonymize` | admin | Effacement conservant l'historique sportif. |
| `DELETE` | `/users/:id` | admin | Suppression si aucun historique ; refus explicite sinon. |

### Tournois

| Méthode | Chemin | Rôle | Effet |
| --- | --- | --- | --- |
| `GET` | `/tournaments?status=&club=&from=` | connecté | Liste. |
| `GET` | `/tournaments/:id` | connecté | Fiche, réglages, gymnase, compteurs. |
| `POST` | `/tournaments` | manager | Création (réglages validés par zod). |
| `PATCH` | `/tournaments/:id` | manager du club | Modifie les réglages ; refusé si la structure est générée et que le changement l'invalide. |
| `POST` | `/tournaments/:id/status` | manager | `draft → open → running → finished`. |
| `DELETE` | `/tournaments/:id` | admin | Purge en cascade (matchs, équipes, inscriptions, annonces, notifications). |
| `GET` | `/tournaments/:id/registrations` | connecté | Liste ; coordonnées seulement pour les officiels du tournoi. |
| `POST` | `/tournaments/:id/registrations` | connecté | Inscription (`pending` si validation activée, sinon `confirmed`/`waitlist`). |
| `PATCH` | `/registrations/:id` | manager / joueur concerné | Décision (`confirmed`, `waitlist`, `cancelled`), tête de série, partenaire. |
| `DELETE` | `/registrations/:id` | manager / joueur concerné | Désinscription. |
| `GET` | `/tournaments/:id/entries` | connecté | Équipes et membres. |
| `POST` | `/tournaments/:id/entries` | manager | Composition manuelle. |
| `POST` | `/tournaments/:id/teams/generate` | manager | Tirage automatique (paires équilibrées / homogènes, mixte genré). |
| `POST` | `/tournaments/:id/structure` | manager | Génère poules + tableau, ou la ronde continue. |
| `POST` | `/tournaments/:id/structure/reset` | manager | Remet la structure à zéro (confirmation explicite). |
| `GET` | `/tournaments/:id/standings` | connecté | Classement par poule / tournoi / championnat (calculé, jamais stocké). |

### Matchs et scores

| Méthode | Chemin | Rôle | Effet |
| --- | --- | --- | --- |
| `GET` | `/tournaments/:id/matches` | connecté | Matchs, ordre d'enchaînement, terrains. |
| `GET` | `/matches/mine?pending=1` | connecté | Mes matchs, dont les scores qui attendent ma confirmation. |
| `POST` | `/matches/:id/score` | staff, ou joueur du match | Score direct (staff) ou proposition (`pending*`) si le tournoi l'autorise. |
| `POST` | `/matches/:id/score/confirm` | camp adverse / staff | Valide le score proposé ; le score devient officiel. |
| `POST` | `/matches/:id/score/reject` | camp adverse / staff | Refuse la proposition. |
| `DELETE` | `/matches/:id/score` | staff | Efface un score (et remet le match à `scheduled`). |
| `POST` | `/matches/:id/start` | staff | Démarre le chrono, attribue le terrain. |
| `POST` | `/matches/:id/referee` | manager | Désigne l'arbitre. |
| `POST` | `/tournaments/:id/rounds` | manager | Ouvre la ronde suivante (ronde continue). |

Concurrence : toute mutation de score envoie `expectedUpdatedAt`. Si le match a changé
entre-temps, réponse `409 conflict` avec l'état courant — c'est ce qui rend le rejeu
hors-ligne sûr, sans table d'idempotence.

### Vie du club

| Méthode | Chemin | Rôle | Effet |
| --- | --- | --- | --- |
| `GET` | `/venues` / `POST` / `PATCH /venues/:id` | manager | Gymnases. |
| `GET` | `/tournaments/:id/announcements` | inscrit / officiel | Annonces du tournoi. |
| `POST` | `/tournaments/:id/announcements` | manager | Publie, crée les notifications et remplit `email_outbox`. |
| `POST` | `/announcements/:id/read` | destinataire | Marque lue (in-app + notification liée). |
| `GET` | `/notifications?unread=1&before=` | connecté | Historique paginé de mes notifications. |
| `POST` | `/notifications/read` | connecté | `{ ids }` ou `{ all: true }`. |
| `GET` | `/settings` | connecté | Grille des classements, libellés. |
| `PUT` | `/settings/level-grid` | admin | Remplace la grille (validation : libellés connus, poids croissants). |
| `GET` | `/audit?action=&actor=&before=` | admin | Journal, lecture seule, paginé. |

### Appareils et push

| Méthode | Chemin | Rôle | Effet |
| --- | --- | --- | --- |
| `POST` | `/devices` | connecté | Enregistre un abonnement Web Push (`kind: web`, endpoint + clés) ou un jeton Expo (`kind: expo`). |
| `DELETE` | `/devices/:id` | propriétaire | Désinscription (déconnexion mobile : tous les appareils du compte). |
| `PATCH` | `/devices/:id` | propriétaire | `enabled` — coupe les alertes pour cet appareil seulement. |

### Export et maintenance

| Méthode | Chemin | Rôle | Effet |
| --- | --- | --- | --- |
| `GET` | `/tournaments/:id/export.csv` | manager | Inscriptions, matchs, classements — flux texte, pas de stockage. |
| `GET` | `/admin/export` | admin | Archive JSON de la base du club, en flux. |
| `POST` | `/admin/email-outbox/drain` | admin | Relance manuelle des envois en attente. |

## Pagination et tri

Curseur opaque `?before=<createdAt>&limit=50` (max 200), tri décroissant par défaut. Pas de
`offset` : une liste de tournois ne se parcourt pas à la page 7, elle se filtre.

## Ce que l'API ne fait jamais

- Renvoyer l'e-mail ou le téléphone d'un joueur à quelqu'un qui n'est pas officiel du
  tournoi concerné.
- Accepter un `clubId` ou un `userId` fourni par le client comme preuve d'autorisation :
  la portée se déduit de la session, jamais du corps de la requête.
- Exposer un jeton d'appareil, un hachage de jeton ou un secret d'envoi.
- Servir une réponse personnalisée sans `Cache-Control: private, no-store`.
