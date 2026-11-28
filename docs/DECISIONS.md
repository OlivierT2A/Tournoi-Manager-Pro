# Décisions — validées le 28 novembre 2026

Ces choix remplacent les recommandations provisoires du cadrage. Ils sont la référence
pour tout le code de la v2.

## D1 — Identité : comptes obligatoires, Google + Apple + mot de passe, Freebuff en dernier

**Décision.** Tout le monde a un compte : plus de fiche joueur sans moyen de connexion.
Quatre moyens d'entrée, sur le même compte :

| Moyen | Quand | Pour qui |
| --- | --- | --- |
| **Google** (OIDC) | bouton « Continuer avec Google » | la majorité des joueurs |
| **Apple** (Sign in with Apple) | bouton « Continuer avec Apple » | joueurs sur iPhone |
| **E-mail + mot de passe** | compte créé par un administrateur, mot de passe provisoire à changer | joueurs sans téléphone, sans compte Google/Apple, ou réticents |
| **Sign in with Freebuff** | dernier recours, activable sur le déploiement | organisateurs et bénévoles |

Un même compte peut porter plusieurs identités (Google **et** mot de passe) : au premier
sign-in, une identité dont l'e-mail est **vérifié par le fournisseur** est rattachée au
compte qui porte déjà cet e-mail, au lieu d'en créer un doublon.

**Mise en œuvre.**

- Table `auth_identities` : `(provider, subject)` unique, `secret_hash` pour le mot de
  passe, `email`. Table `sessions` : jeton opaque de 32 octets, stocké **haché en
  SHA-256**, cookie `httpOnly`, `SameSite=Lax`, 30 jours, révocable.
- Mots de passe : **PBKDF2-SHA256, 100 000 itérations**, sel de 16 octets par compte,
  puis **poivrage HMAC-SHA256** avec une clé détenue par le Worker (le plafond
  WebCrypto des Workers est de 100 000 itérations)
  (Web Crypto est disponible sur Workers, scrypt n'y est pas).
- Mot de passe provisoire : `must_change_password = 1`, changement forcé à la première
  connexion, aucune réinitialisation par e-mail avant P3.
- Google : code + PKCE, `id_token` lu depuis la réponse du token endpoint (échange
  serveur-authentifié), contrôle `iss`/`aud`/`exp`.
- Apple : `response_mode=form_post`, `client_secret` = JWT ES256 signé avec la clé `.p8`
  du club ; le callback accepte `POST`.
- Freebuff : `@freebuff/auth` activé par `sites_enable_auth` au déploiement, en dernier
  dans l'écran de connexion.

**Conséquence.** Les comptes v1 ne sont pas repris (voir D2) : aucun mot de passe à
migrer, aucune revendication de fiche à gérer.

## D2 — Historique : redémarrage à zéro

**Décision.** Aucune donnée v1 n'est importée. Le référentiel (clubs, joueurs, gymnases)
est saisi dans la v2. La v1 reste consultable en lecture comme archive du palmarès, son
code est conservé tel quel (archivé dans `archive/v1/`, historique git intact).

**Conséquence.** Pas de script d'import, pas de table de correspondance d'identifiants,
pas de gel de la v1. Les `id` de la v2 sont des UUID générés par l'application.

## D3 — Téléphone : PWA + application Android, sans Expo

**Décision.** Deux livrables à partir du **même code** :

1. **PWA** publiée avec le site (installable, plein écran, hors-ligne, Web Push) — P5 ;
2. **application Android** empaquetée avec **Capacitor** autour de la même application
   web, publiée sur le Play Store par le club — hors Freebuff, après la mise en ligne.

**Pourquoi pas Expo.** Expo, c'est React Native : une **réécriture complète** des écrans
et de la navigation, plus une seconde logique à maintenir. Capacitor embarque l'app web
existante dans une coque native : un seul code, une seule correction de bug.

**Pourquoi pas Rust / Tauri.** Tauri 2 sait cibler Android, mais impose une chaîne
Rust + Android NDK + Gradle pour rendre le même WebView que Capacitor, avec moins de
recul sur mobile. Le gain serait nul et la maintenance plus lourde. À reconsidérer
seulement si le club veut du calcul natif (ce n'est pas le cas).

**iOS** reste possible plus tard avec le même socle Capacitor ; il suppose un compte
Apple Developer (99 $/an) à la charge du club, hors périmètre Freebuff.

## D4 — Périmètre et bascule : recodage complet, la v1 n'est pas en production

**Décision.** L'application v1 n'est pas en production : on recode l'ensemble sans
cohabitation ni bascule à organiser. Aucun impératif de parité datée ; la v1 sert de
**spécification vivante** et d'archive.

**Conséquence.** Les lots P1→P6 du plan restent l'ordre de construction, mais la pression
de la date disparaît : on livre chaque lot testé, sans mode dégradé.

## D5 — Identité visuelle

**Décision.** On garde le logo, le bleu du club `#2b4ad4`, les libellés français et le
thème clair/sombre. La v2 change la plomberie, pas la marque.

## D6 — E-mail : Brevo (gratuit)

**Décision.** **Brevo** pour les e-mails transactionnels.

| Critère | Brevo |
| --- | --- |
| Gratuit | **300 e-mails/jour**, sans expiration, sans carte bancaire |
| Hébergement | UE (France et Allemagne), RGPD, ISO 27001 |
| API | `POST https://api.brevo.com/v3/smtp/email`, en-tête `api-key` |
| Expéditeur | vérification d'une **adresse** suffisante ; domaine ensuite |

Resend (3 000/mois mais 100/jour), Loops (domaine vérifié obligatoire) et Mailjet
(200/jour) sont écartés : Brevo offre le meilleur quota gratuit et la simplicité de mise
en route pour un club sans domaine. Détail des appels : [`NOTIFICATIONS.md`](NOTIFICATIONS.md).

Sans clé configurée, la file `email_outbox` garde les messages en `skipped` et l'interface
l'affiche : jamais d'échec silencieux.

## D7 — Temps réel

**Décision.** Realtime Sites **uniquement** pour le tableau des terrains et les scores en
attente (salles `tournoi:<id>`), avec rechargement de la vérité D1 à chaque événement.
Tout le reste en rendu serveur + revalidation.

## D8 — URL et nom

**Décision.** Projet Sites `cbab-tournois-v2`, preview d'abord, domaine du club à la mise
en ligne seulement.

## D9 — WhatsApp : lien direct gratuit, Cloud API officielle en option

**Décision.** Deux niveaux, activés séparément :

1. **Lien direct `wa.me`** (par défaut, gratuit) : l'application prépare le message, ouvre
   WhatsApp, l'organisateur envoie depuis son propre numéro. Zéro API, zéro compte Meta,
   zéro coût, zéro risque de bannissement.
2. **WhatsApp Cloud API** (option, payante à l'émission) : envoi automatique avec modèle
   approuvé, pour les joueurs qui ont donné leur accord. Barème France 2026 :
   ~0,03 $/message utility, 1 000 messages de service gratuits par mois — soit environ
   1 $ pour convoker 32 joueurs.

**Écarté.** Les passerelles non officielles (CallMeBot, green-api, WAHA) : conditions
d'utilisation violées et numéro du club exposé à une suspension.

Le schéma ne crée pas encore `whatsapp_outbox` : la table n'arrivera qu'avec l'option, en
migration `0003` (DDL prêt dans `NOTIFICATIONS.md`).

## D10 — Chiffrement des données au repos : D1 + couche applicative

**Décision.** Deux couches, parce qu'elles ne protègent pas de la même chose :

1. **D1** chiffre déjà tous les objets au repos en AES-256-GCM avec des clés gérées par
   Cloudflare, automatiquement. Aucune configuration, aucun coût : on documente et on
   s'appuie dessus.
2. **Couche applicative** pour les données personnelles : `users.email`,
   `users.phone`, `auth_identities.email` et `subject` (mot de passe), `venues.phone`
   et `email`, `email_outbox.to_email` sont stockés en enveloppes
   `enc.v1.<version>.<iv>.<chiffré>` (AES-256-GCM, HKDF-SHA256). La clé vit dans le
   secret `DATA_ENCRYPTION_KEY`, jamais en base, jamais dans le dépôt.

L'e-mail restant l'identifiant de connexion, `users.email_index` porte un **index
aveugle** HMAC-SHA256 unique : la connexion se fait par égalité sans stocker l'adresse.

**Pourquoi pas seulement D1.** Le chiffrement D1 protège le support, pas un export SQL,
une sauvegarde restaurée ou une requête légitime. Une clé applicative rend ces copies
inutilisables sans le secret.

**Pourquoi pas les noms.** Ils sont affichés, triés et lus en permanence (listes,
tirages, tableau des terrains) et ne sont pas confidentiels au bord du terrain : les
chiffrer coûterait un déchiffrement de masse sans gain. Périmètre détaillé et rotation :
[`SECURITY.md`](SECURITY.md).

**Conséquence.** Les commandes de base changent : `npm run key:generate`,
`npm run db:encrypt`, migration `0002`. Un déploiement sans clé refuse de lire les
données personnelles au lieu d'afficher du vide.

## D11 — Transport et durcissement : TLS Cloudflare + contrôles applicatifs, pas de mTLS navigateur

**Décision.** Les échanges sont protégés par le **TLS de Cloudflare** (TLS 1.2 minimum,
1.3 en pratique), avec HSTS deux ans `includeSubDomains; preload`, cookies `Secure`,
CSP et en-têtes de sécurité sur chaque réponse. Le mTLS **n'est pas retenu entre le
navigateur et le serveur** : aucun navigateur grand public ne présente de certificat
client dans un parcours web, et Google/Apple ne l'acceptent pas en OAuth. Il n'y a par
ailleurs qu'un seul service (le Worker) : rien à authentifier mutuellement. Si un
back-end séparé apparaît, il sera protégé par Cloudflare Access / service tokens.

La protection réelle des API et de la base repose sur : l'absence d'endpoint public
pour D1, l'authentification de toutes les routes, la limitation des tentatives de
connexion, la vérification d'origine des mutations et les autorisations par rôle et par
club. Détail : [`AUDIT-SECURITE.md`](AUDIT-SECURITE.md).

**Conséquence.** Migration `0003` (`security_events`). Les connexions ratées sont
comptées par compte et par IP ; cinq échecs en quinze minutes bloquent temporairement le
compte. La compilation Android interdit le trafic en clair et les sauvegardes système.

---

## Journal des décisions

| Date | Décision | Choix | Par |
| --- | --- | --- | --- |
| 2026-11-28 | D1 | Comptes obligatoires : Google + Apple + mot de passe admin + Freebuff en dernier | Club |
| 2026-11-28 | D2 | Redémarrage à zéro, v1 conservée en archive | Club |
| 2026-11-28 | D3 | PWA + Android via Capacitor, ni Expo ni Rust | Club |
| 2026-11-28 | D4 | Recodage complet, l'app n'est pas en production | Club |
| 2026-11-28 | D5 | Logo, bleu `#2b4ad4`, français | Club |
| 2026-11-28 | D6 | E-mail Brevo (300/jour gratuits, UE) | Club |
| 2026-11-28 | D7 | Realtime Sites pour terrains et scores | Club |
| 2026-11-28 | D8 | `cbab-tournois-v2`, preview d'abord | Club |
| 2026-11-28 | D9 | WhatsApp : lien `wa.me` gratuit, Cloud API en option | Club |
| 2026-11-28 | D10 | Chiffrement au repos : D1 (AES-256) + enveloppe applicative AES-256-GCM des données personnelles | Club |
| 2026-11-28 | D11 | Transport : TLS Cloudflare + HSTS + en-têtes, pas de mTLS navigateur ; limitation des tentatives et autorisations par club | Club |
