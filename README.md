# CBAB Tournois — v2

Réécriture complète de **CBAB Tournament Manager** (v1 : Vite + React + Convex, archivée
dans [`archive/v1/`](archive/v1/) et hors du build) sur une pile **publiable nativement
par Freebuff** : une seule application
**Next.js (App Router)** servie par **Freebuff Sites** (Cloudflare Workers), avec **D1**
pour la base, **R2** pour les fichiers, **Sign in with Freebuff** pour l'identité et le
**realtime Sites** pour le suivi des terrains.

Objectifs :

1. **Un seul déploiement** — plus de back-end séparé à administrer (Convex) : l'application
   web, l'API et la base partent ensemble, en preview comme en production.
2. **Le téléphone dès la conception** — PWA installable et hors-ligne d'abord (publiée avec
   le site), puis application Expo native branchée sur la **même API** `v1`.
3. **Parité fonctionnelle** avec la v1 : inscriptions, 4 formats de tournoi, scores et
   validations, classements, gymnases, comptes et rôles, annonces, notifications, journal,
   effacement des données.
4. **Moins de surprise d'exploitation** : SQL lisible et exportable, rôles vérifiés côté
   serveur, données personnelles chiffrées au repos, sauvegardes par export D1.

## État

**P1 et le cœur de P2 sont en place.** L'application tourne : connexion, espace joueur,
espace organisation, référentiel, tournois, tirages de poules, saisie de scores,
classements, annonces et journal d'audit.

### Ce qui fonctionne

- **Comptes obligatoires** : mot de passe (PBKDF2-SHA256, 100 000 itérations —
  plafond WebCrypto des Workers — et poivrage HMAC côté serveur, sessions
  opaques en base), Google et Apple prêts dès que les identifiants sont fournis, Freebuff
  à brancher au déploiement. Un organisateur crée un compte avec mot de passe provisoire,
  changement forcé à la première connexion.
- **Deux espaces** : joueur par défaut, organisation derrière un commutateur, les fonctions
  de joueur restant accessibles depuis l'administration.
- **Tournois** : création, inscriptions (validation optionnelle, liste d'attente), retrait,
  génération des poules et des matchs, tableau final à élimination directe après les
  poules (les qualifiés sont placés automatiquement, un exempt monte au tour suivant),
  tableau direct pour un classique sans poule, rondes successives en ronde continue,
  saisie des scores (arbitres, organisateurs et administrateurs, ou joueurs avec
  confirmation de l'équipe adverse quand le tournoi l'autorise), correction d'un score
  déjà saisi par un arbitre ou un organisateur (le vainqueur et le tour suivant suivent),
  classements calculés à la lecture.
- **Nombre impair** : en double, le joueur sans partenaire devient joker et complète la
  paire la plus légère ; il joue normalement et le classement reste celui de la paire.
  Si les jokers sont refusés, il attend hors des poules. En ronde continue, un joueur se
  repose à tour de rôle. Une équipe sans adversaire dans une poule impaire est exempte,
  sans match fictif.
- **Référentiel** : joueurs et rôles, gymnases, réglages du club, export CSV, journal.
- **Données personnelles chiffrées** : e-mails, téléphones et contacts sont stockés en
  AES-256-GCM avec une clé détenue par l'application (`DATA_ENCRYPTION_KEY`), au-dessus
  du chiffrement D1 natif ; la connexion passe par un index aveugle. Voir
  [`docs/SECURITY.md`](docs/SECURITY.md).
- **Durcissement** : TLS Cloudflare + HSTS, CSP et en-têtes de sécurité, limitation des
  tentatives de connexion (5 par compte / 15 min), autorisations par club pour les
  scores, révocation des sessions au changement de mot de passe, contrôle
  `email_verified` des jetons OAuth. Audit et risques résiduels :
  [`docs/AUDIT-SECURITE.md`](docs/AUDIT-SECURITE.md).
- **Notifications** : journal dans l'application, file d'e-mail `email_outbox` prête pour
  Brevo (sans clé, les messages restent marqués « non envoyé »).
- **Téléphone** : PWA installable (manifeste, icônes, page hors-ligne, service worker
  prudent) et coque Android Capacitor générée dans `android/`, avec un APK de test
  compilé (`artifacts/`, non versionné) — voir [`docs/ANDROID.md`](docs/ANDROID.md).

### Ce qui reste

Rencontres interclubs (la génération est refusée avec un message clair), championnat à
l'année, Web Push, création des identifiants OAuth
Google et Apple (sans eux les boutons restent masqués, voir [`docs/OAUTH.md`](docs/OAUTH.md)),
signature release de l'APK et publication Play Store, envoi réel Brevo + WhatsApp.

## Comptes et accès (production)

Le compte racine de la production est **`tricault@hotmail.com`** (rôle administrateur).
Son mot de passe provisoire est écrit dans `.secrets/root-tricault.json` (local, ignoré par
Git, lisible seulement par son propriétaire) : la première connexion impose son
remplacement, comme pour tout compte créé par un organisateur.

Si ce mot de passe est perdu, la route de secours `/api/root-recovery` permet de le
réinitialiser : elle est **inerte par défaut** (`ROOT_RECOVERY_TOKEN` n'est pas un jeton
utilisable), exige un jeton de 40 caractères au moins dans l'en-tête `x-recovery-token`, et
remet le compte visé en « changement obligatoire ». Procédure complète dans
[`docs/SECURITY.md`](docs/SECURITY.md#secours-opérateur).

### Compte de démonstration (développement uniquement)

`admin@cbab.fr` / `Cbab2026!!` — le jeu de données contient aussi onze joueurs, deux
gymnases et le « Tournoi de Noël » avec onze inscriptions.

## Documents

| Fichier | Contenu |
| --- | --- |
| [`docs/PLAN-V2.md`](docs/PLAN-V2.md) | Le plan complet : inventaire v1, cible technique, architecture, lots, risques. |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Les 8 décisions à trancher, avec recommandation et impact. |
| [`docs/schema.sql`](docs/schema.sql) | Le schéma D1 cible (DDL complet, index et contraintes). |
| [`docs/MIGRATION.md`](docs/MIGRATION.md) | Reprise des données v1 → v2, recette et bascule. |
| [`docs/API.md`](docs/API.md) | Contrat de l'API `v1` partagée par le web, la PWA et l'app mobile. |
| [`docs/NOTIFICATIONS.md`](docs/NOTIFICATIONS.md) | Canaux, coûts et contrats d'appel : Brevo, WhatsApp, Web Push. |
| [`docs/INTERFACE.md`](docs/INTERFACE.md) | Deux espaces (joueur / organisation), règles de densité, écrans. |
| [`docs/ANDROID.md`](docs/ANDROID.md) | PWA et coque Android Capacitor : prérequis, commandes, limites. |
| [`docs/OAUTH.md`](docs/OAUTH.md) | Activer Google et Apple : secrets, URL de redirection, vérifications. |
| [`docs/SECURITY.md`](docs/SECURITY.md) | Chiffrement au repos (D1 + enveloppe applicative), transport, clés, rotation, périmètre. |
| [`docs/AUDIT-SECURITE.md`](docs/AUDIT-SECURITE.md) | Audit de sécurité : failles trouvées, corrections, risques résiduels, contrôles. |
| [`design/maquette/index.html`](design/maquette/index.html) | Maquette navigable de l'interface cible (données d'exemple). |

## Pile

| Couche | Choix |
| --- | --- |
| Framework | Next.js (App Router), TypeScript strict, React 19 |
| UI | Tailwind v4 + shadcn/ui (repris de la v1), icônes Lucide |
| Déploiement | Freebuff Sites (Worker + assets statiques), preview et production séparées |
| Base | Cloudflare D1 (SQLite), migrations versionnées en SQL |
| Fichiers | Cloudflare R2 (export CSV, pièces jointes éventuelles) |
| Identité | Comptes obligatoires : Google, Apple, mot de passe créé par un administrateur, Freebuff en dernier |
| Temps réel | Realtime Sites (broadcast par salle de tournoi) |
| E-mail | Brevo (300 envois/jour gratuits, hébergement UE) |
| WhatsApp | Lien direct `wa.me` gratuit ; Cloud API officielle en option payante |
| Mobile | PWA (phase 1) puis application Android via Capacitor, même code web (phase 2) |

## Commandes

```bash
npm install            # dépendances (lockfile versionné)
npm run key:generate   # clé de chiffrement des données personnelles dans .dev.vars
npm run db:migrate     # crée les tables, les index de chiffrement et le journal de sécurité (D1 locale)
npm run db:encrypt     # chiffre les données personnelles existantes (idempotent)
npm run db:seed        # jeu de données de démonstration (rejouable, déjà chiffré)
npm run dev            # Next.js sur 0.0.0.0:3005, bindings D1 locales
npm run build          # build Next.js
npm run typecheck      # TypeScript strict
npm test               # tests automatiques (paires de poule, joker, arbre, classements)
CAPACITOR_SERVER_URL=https://cbab-tournament.freebuff.page npm run android:sync
cd android && ./gradlew assembleDebug   # APK de test (JDK 21 + SDK Android requis)
```

L'application est à la **racine** du dépôt (la v1 est archivée dans `archive/v1/`) : le
bouton Publish comme `sites_prepare_next` compilent donc le bon projet. Le déploiement se
fait par Freebuff Sites (`sites_prepare_next` puis `sites_deploy`) ; il n'y a **pas** de
commande de publication manuelle ni de compte Cloudflare à gérer.

## Hors périmètre

Pas de boutique d'applications dans ce dépôt : l'app Expo se construit avec EAS et des
comptes Apple/Google, ce que Freebuff ne publie pas. Le plan prévoit l'API et le contrat de
types nécessaires, pas la publication en magasin.
