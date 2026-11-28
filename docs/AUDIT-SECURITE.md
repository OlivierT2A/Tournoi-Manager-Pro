# Audit de sécurité — v2

Date : 28 novembre 2026. Périmètre : l'application à la racine du dépôt (v1 archivée dans
`archive/v1/`) — Next.js, server actions,
routes API, D1, coque Android), telle qu'elle sera déployée sur Freebuff Sites.
Méthode : lecture intégrale des points d'entrée (actions serveur, routes API, OAuth,
middleware, schéma SQL), revue des contrôles d'accès, test des en-têtes et des écrans
avec une session réelle en local.

## Synthèse

| # | Gravité | Constat | État |
| --- | --- | --- | --- |
| S1 | **Critique** | Aucune limite aux tentatives de connexion : mot de passe devinable en boucle. Première correction par verrou de compte écartée après contre-revue (déni de service ciblé et une ligne écrite par tentative) | Corrigé par compteurs par IP et par couple (compte, IP) |
| S2 | **Élevée** | Un arbitre ou organisateur d'un autre club pouvait saisir un score ou démarrer un match (identifiants devinés ou copiés) | Corrigé |
| S3 | **Élevée** | Changement de mot de passe sans vérifier l'ancien : un cookie de session volé suffisait à verrouiller le compte | Corrigé |
| S4 | **Élevée** | `email_verified` non contrôlé sur les jetons Google/Apple : rattachement possible à un compte existant | Corrigé |
| S5 | Moyenne | Aucune en-tête de sécurité : clickjacking, reniflage MIME, fuite de référent, cache partagé des pages privées | Corrigé |
| S6 | Moyenne | Export CSV vulnérable à l'injection de formules (`=`, `+`, `-`, `@`) | Corrigé |
| S7 | Moyenne | Réglages de tournoi non bornés (`poolCount`, `courtCount`…) : tirage et rendu coûteux | Corrigé |
| S8 | Faible | Énumération de comptes par le temps de réponse (pas de hachage factice) | Corrigé |
| S9 | Faible | Champs de formulaire sans longueur maximale (annonce, noms, adresses) | Corrigé |
| S9b | Faible | Mot de passe de démonstration plus court que la règle de 10 caractères | Corrigé (`Cbab2026!!`) |
| S10 | Faible | Connexion Apple cassée par `SameSite=Lax` sur le cookie d'état (`form_post`) | Corrigé |
| S11 | Faible | Export des joueurs sans limitation de fréquence | Corrigé |
| S12 | Faible | Coque Android : sauvegarde automatique active, trafic en clair non interdit explicitement | Corrigé |

## Détail des corrections

### S1 — Bourrage d'identifiants

`signIn` appelait `authenticate` sans aucun compteur. Un script pouvait essayer des
milliers de mots de passe.

Une première correction bloquait le **compte** après cinq échecs. Elle a été écartée :
connaître l'adresse d'un joueur suffisait à lui fermer l'accès (déni de service ciblé),
et chaque tentative écrivait une ligne de journal, ce qui laissait un attaquant remplir
la base.

**Conception retenue (migration `0004`)**

- Compteurs agrégés `login_counters` : **une ligne par (portée, clé, fenêtre)**, mise à
  jour atomiquement. Le nombre de lignes ne dépend pas du nombre de tentatives.
- Deux portées seulement : l'**IP** (30 échecs / 15 min) et le couple
  **(compte, IP)** (5 échecs / 15 min). Le compte seul n'est **jamais** bloqué : la
  victime se connecte depuis un autre réseau, et un mot de passe correct passe dès que
  le couple n'est plus bloqué.
- Une tentative refusée n'écrit rien, sauf **un** événement `blocked` par fenêtre et par
  attaquant (compteur dédié), pour que l'organisation constate l'attaque.
- Succès : le couple (compte, IP) est remis à zéro ; les compteurs d'IP restent, pour
  qu'une connexion réussie ne réinitialise pas un bourrage depuis la même adresse.
- Les compteurs de plus d'une heure sont purgés à faible fréquence.
- Erreur D1 : on laisse passer plutôt que de bloquer tout le monde, et l'incident part
  dans les journaux du Worker.

### S2 — Score inter-clubs

`enterScore` et `startMatch` vérifiaient le rôle (`staff`) mais jamais le club du
tournoi. N'importe quel arbitre pouvait modifier un match d'un autre club.

- Nouvelle règle `canScoreTournament` : administrateur partout, organisateur et arbitre
  uniquement dans **leur** club.
- Les deux actions passent par `staffTournament()` avant toute écriture ; les scores sont
  bornés à 0–99 et les identifiants tronqués.

### S3 — Changement de mot de passe

`changePassword` ne demandait que le nouveau mot de passe : un cookie volé permettait de
prendre le compte définitivement.

- Le mot de passe actuel est exigé dès qu'un accès par mot de passe existe (champ affiché
  seulement dans ce cas).
- Les **autres sessions** du compte sont révoquées après le changement.
- La page signale l'erreur sans révéler d'information sur le compte.

### S4 — Rattachement OAuth

`viewerFromIdentity` rattache une identité à un compte par e-mail. Sans contrôle de
`email_verified`, un fournisseur renvoyant une adresse non vérifiée pouvait faire
fusionner un compte.

- `claimsAreTrusted()` vérifie `iss`, `aud`, `exp`, `iat` (dérive maximale 5 min) et
  `email_verified` (Google : obligatoire et vrai ; Apple : refus si explicitement faux).
- La signature du jeton n'est pas revérifiée : il provient directement du endpoint de
  jeton du fournisseur, sur TLS, pendant l'échange du code — canal authentifié
  recommandé par Google et Apple. C'est documenté dans le code.

### S5 — En-têtes absents

Ajout de `src/middleware.ts` + `src/lib/security-headers.ts` : CSP, HSTS deux ans avec
`includeSubDomains` et `preload`, `X-Frame-Options: DENY`, `nosniff`,
`Referrer-Policy`, `Permissions-Policy`, COOP/CORP, `Cache-Control: no-store` sur les
pages privées. Voir le tableau complet dans [`SECURITY.md`](SECURITY.md).

### S6 — Injection CSV

`escape()` neutralise désormais les valeurs commençant par `=`, `+`, `-`, `@`, tabulation
ou retour chariot en les préfixant d'une apostrophe, avant l'échappement des guillemets.
Un tableur n'exécute plus de formule à l'ouverture.

### S7 — Réglages non bornés

Les valeurs numériques du formulaire de création passent par `clampInt` puis par le
schéma zod (`settingsSchema`), qui borne poules (1–16), terrains (1–24), points (1–30),
rondes (1–12) et participants (1–500). Un formulaire forgé ne peut plus lancer un tirage
démentiel.

### S8 — Énumération par timing

`authenticate` exécute un hachage factice de coût identique lorsqu'aucune identité ne
correspond : le temps de réponse ne distingue plus un compte existant d'un compte
inconnu.

### S9 — Longueurs

`cleanText` (nom 80, e-mail 254, annonce 120/4000, adresse 200…) et plafonnement des
mots de passe à 256 caractères. Les colonnes D1 ne reçoivent plus de texte arbitrairement
long.

### S10 — Apple `form_post`

Le cookie d'état passe en `SameSite=None; Secure` pour Apple en production : sans cela,
le POST venu d'Apple n'apportait pas le cookie et la connexion échouait. En développement
(HTTP) il reste `Lax`, Apple exigeant HTTPS de toute façon.

### S11 — Export

20 exports par minute et par compte (`allowRequest`), réponse `429` avec `Retry-After`.
Réservé aux rôles staff, comme avant.

### S12 — Android

`android:allowBackup="false"` (les cookies de session ne partent plus dans une sauvegarde
système), `android:usesCleartextTraffic="false"` et `network_security_config.xml` qui
n'accepte que des ancres système et documente l'épinglage facultatif.

## Points revus sans faiblesse

- **Injection SQL** : toutes les requêtes utilisent des paramètres liés ; la seule
  interpolation est un nom de colonne interne (`subject`/`ip`) dans le compteur.
- **XSS** : aucun `dangerouslySetInnerHTML`, aucun `eval`/`new Function` ; React échappe
  les sorties. La CSP est une seconde barrière.
- **CSRF** : les server actions Next vérifient déjà `Origin`/`Host` ; `isSameOriginRequest`
  double le contrôle sur connexion et changement de mot de passe. Le callback OAuth est
  protégé par un `state` aléatoire de 122 bits stocké dans un cookie `HttpOnly` lié au
  fournisseur.
- **Sessions** : jetons de 32 octets stockés **hachés SHA-256**, cookie `HttpOnly`,
  `Secure`, `SameSite=Lax`, 30 jours, suppression à la déconnexion.
- **Mots de passe** : PBKDF2-SHA256 100 000 itérations (plafond WebCrypto de
  Workers) + poivrage HMAC-SHA256 côté serveur, sel par compte, comparaison à
  temps constant.
- **Secrets** : aucune clé dans le bundle client ; Brevo, Google, Apple et la clé de
  chiffrement sont lus côté serveur uniquement.
- **Base exposée** : D1 n'a **aucun endpoint HTTP public** — elle n'est joignable que par
  le binding du Worker, et l'accès distant par `wrangler` exige l'authentification
  Cloudflare du compte. Aucune route de l'application n'expose de SQL libre.
- **Surface exposée** : deux routes API (`/api/auth/*`, `/api/export/joueurs`) et les
  server actions. Tout le reste est rendu serveur derrière session.
- **Journal d'audit** : les actions sensibles (création de compte, changement de rôle,
  score, annonce…) sont tracées dans `audit_logs`.

## Risques résiduels assumés

| Risque | Pourquoi il reste | Piste |
| --- | --- | --- |
| CSP tolère `'unsafe-inline'` pour les scripts | Next.js injecte son amorce d'hydratation sans nonce | mettre en place un nonce par requête dans le middleware (nécessite de propager l'en-tête à Next) |
| Pas de MFA | les joueurs n'ont pas tous un second facteur ; l'administrateur peut en avoir un | TOTP pour les rôles admin/organisateur |
| Pas de CAPTCHA sur la connexion | la limitation de débit suffit pour un club | Cloudflare Turnstile si le bourrage persiste |
| Limitation en cas de panne D1 | choix de disponibilité : on laisse passer plutôt que bloquer tout le monde | basculer sur un compteur Cloudflare si l'abus devient réel |
| Bourrage distribué sur de nombreuses IP | aucune IP ne dépasse le seuil : la protection repose sur la robustesse du mot de passe | mot de passe fort pour les comptes sensibles, Cloudflare Turnstile si nécessaire |
| Pas de verrou de compte | assumé : un verrou par compte est un déni de service ciblé | alerter l'administrateur plutôt que bloquer, via les événements `blocked` |
| Sessions de 30 jours sans renouvellement glissant | simplicité pour un usage terrain | expiration d'inactivité à 7 jours |
| Pas de WAF devant l'application | Freebuff Sites n'expose pas de règle WAF au projet | ajouter des règles Cloudflare (rate limiting, blocage géographique) si besoin |
| Politique de mot de passe minimale (10 caractères) | mot de passe provisoire remis en main propre, changement forcé | refuser les mots de passe les plus courants |
| `audit_logs` non signés | la base est déjà chiffrée au repos et accessible seulement au Worker | export périodique signé si le club veut une preuve externe |

## Vérifications exécutées

- `npm run db:migrate` : 0003 et 0004 appliquées.
- `npm run typecheck`, `npm run build` : succès.
- Pages authentifiées (`/accueil`, `/profil`, `/organisation/*`, export) : HTTP 200.
- En-têtes contrôlés par `curl -I` : CSP, HSTS, `X-Frame-Options`, `nosniff`,
  `Referrer-Policy`, `Permissions-Policy`, `Cache-Control: no-store`.
- Limitation testée de bout en bout sur l'export : 20 × 200 puis 429.

### Parcours de connexion et de mot de passe, rejoués réellement

Les formulaires ont été soumis comme le fait le navigateur sans JavaScript : POST
multipart sur la page, avec le champ `$ACTION_ID_…` rendu par Next.js, en-tête `Origin`
correct et IP simulée par `cf-connecting-ip`. Comptes du jeu de démonstration.

| Scénario | Résultat observé |
| --- | --- |
| 5 mauvais mots de passe depuis une IP | 5 × `?erreur=identifiants` (aucun blocage du compte) |
| Bon mot de passe depuis **la même** IP | `?erreur=bloque` (couple compte + IP) |
| Bon mot de passe depuis **une autre** IP | `/accueil` + cookie de session : le compte n'est pas verrouillé |
| Changement avec un mauvais mot de passe actuel | `?erreur=actuel`, aucun changement |
| Changement avec le bon mot de passe actuel | `/accueil?motdepasse=ok` |
| Ancienne session du même compte | révoquée : `/accueil` redirige vers `/connexion` |
| Ancien mot de passe après changement | `?erreur=identifiants` |
| Nouveau mot de passe après changement | `/accueil` |

**Défaut trouvé par ce test et corrigé** : le mot de passe de démonstration
`Cbab2026!` faisait 9 caractères alors que l'application en exige 10 ; il ne pouvait
donc pas être choisi ni restauré depuis l'écran de changement. Le jeu de démonstration
utilise désormais `Cbab2026!!`, et `scripts/seed.mjs` refuse un `SEED_PASSWORD` de moins
de 10 caractères.

Non testé : navigateur avec JavaScript (même action serveur, autre transport), OAuth
sans identifiants, build Android sans SDK. Ces parcours restent à valider à la première
mise en ligne.
