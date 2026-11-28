# Sécurité et chiffrement des données

Ce document décrit **où** et **comment** les données du club sont protégées, en
particulier au repos. Trois couches indépendantes s'additionnent, plus une quatrième pour le transport.

## 0. Le transport : TLS, HSTS, et pourquoi pas mTLS

**Ce qui protège les échanges.** Freebuff Sites sert l'application depuis un Worker
Cloudflare : le TLS est terminé au bord, en **TLS 1.2 minimum / 1.3 de préférence**, et
il n'existe **aucun serveur d'origine en HTTP** à joindre. Le navigateur ou l'application
Android parle donc à l'application en TLS de bout en bout, sans mixed content possible
(`upgrade-insecure-requests` dans la CSP).

S'y ajoutent, posés par `src/middleware.ts` sur chaque réponse :

| En-tête | Effet |
| --- | --- |
| `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload` | impose le HTTPS pendant deux ans, sous-domaines compris |
| `Content-Security-Policy` | scripts, styles, images, formulaires et connexions limités à l'origine ; `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'` |
| `X-Frame-Options: DENY` | pas d'intégration dans une iframe (clickjacking) |
| `X-Content-Type-Options: nosniff` | pas d'interprétation d'un type MIME deviné |
| `Referrer-Policy: strict-origin-when-cross-origin` | aucune URL interne transmise à un site tiers |
| `Permissions-Policy` | caméra, micro, géolocalisation, paiement, USB désactivés |
| `Cross-Origin-Opener-Policy` / `-Resource-Policy: same-origin` | isolation d'origine |
| `Cache-Control: no-store` | aucune page privée en cache partagé |

Les cookies de session sont `HttpOnly`, `SameSite=Lax`, `Secure` en production. Le
formulaire de connexion ne contient aucune clé : toutes les clés (Google, Apple, Brevo)
restent côté serveur.

**Pourquoi pas mTLS entre le navigateur et le serveur.** Le mTLS (TLS mutuel) exige que
le client présente un certificat. Aucun navigateur grand public ne le fait dans un
parcours web normal : il faudrait installer un certificat sur chaque téléphone et chaque
ordinateur des joueurs, gérer les expirations, et l'expérience deviendrait inutilisable
pour un club. Google et Apple ne l'acceptent pas non plus sur leurs parcours OAuth.

**Où le mTLS aurait un sens, et ce qu'on fait à la place.** Le mTLS sert aux échanges
**machine à machine** : un back-end séparé, un tableau de bord d'administration externe,
un job de calcul. L'application est ici un monolithe Worker sans second service : il n'y
a rien à authentifier mutuellement. Les appels sortants (Brevo, Google, Apple) sont en
HTTPS avec secret/ES256, et ces fournisseurs n'exposent pas d'option mTLS. Si un service
séparé apparaît un jour, la bonne réponse est **Cloudflare Access / service tokens**
(mTLS ou JWT de service) devant ce service, pas un certificat client dans le navigateur.

**Android.** La coque Capacitor interdit le trafic en clair
(`android:usesCleartextTraffic="false"` + `network_security_config.xml`), désactive les
sauvegardes automatiques et documente l'épinglage de certificat facultatif dans
[`ANDROID.md`](ANDROID.md).

**Limite honnête.** Ce dispositif protège contre l'écoute et l'altération en transit ; il
ne remplace pas l'authentification applicative. Le vol d'un cookie de session reste
possible sur un appareil compromis : d'où la révocation des autres sessions au changement
de mot de passe et la limitation des tentatives.

### Secours opérateur

La route `POST /api/root-recovery` sert à amorcer une base neuve ou à reprendre la main
après la perte du mot de passe du compte racine. Elle est **inerte par défaut** : sans
`ROOT_RECOVERY_TOKEN` utilisable (40 caractères au moins, une seule ligne), elle répond
`401`. Le secret multiligne posé après usage la laisse donc fermée.

Procédure, à faire depuis un accès aux secrets Sites :

```bash
# 1. jeton aléatoire, jamais affiché
node -e "const c=require('crypto');require('fs').writeFileSync('.secrets/recovery-token',c.randomBytes(32).toString('base64url')+'\n',{mode:0o600})"
# 2. Sites -> Secrets : ROOT_RECOVERY_TOKEN = contenu du fichier, puis redéployer
# 3. remise en état du compte racine (mot de passe provisoire, changement obligatoire)
curl -sS -X POST https://cbab-tournament.freebuff.page/api/root-recovery \
  -H "content-type: application/json" \
  -H "x-recovery-token: $(cat .secrets/recovery-token)" \
  -d '{"email":"tricault@hotmail.com","password":"mot-de-passe-provisoire","name":"Tricault"}'
# 4. refermer : remplacer le secret par une valeur multiligne, redéployer
```

La route ne fait que remettre un compte en administrateur avec `must_change_password = 1`
et révoquer ses sessions : aucun schéma, aucune migration, aucun autre droit. Elle ne
crée pas de club si la base en contient déjà un.

## 1. Le disque : chiffrement D1 par Cloudflare

Tous les objets stockés dans D1 — métadonnées, bases actives, bases inactives et
sauvegardes « time travel » — sont **chiffrés au repos automatiquement**, en
**AES-256-GCM**, avec des clés gérées par Cloudflare. Rien à activer, aucun impact sur
les performances. Le transport Worker ↔ D1 et l'API HTTP/wrangler sont en TLS.

Source : [Data security — Cloudflare D1](https://developers.cloudflare.com/d1/reference/data-security).

Cette couche protège contre un accès au support de stockage. Elle ne protège **pas**
contre ce que voit l'application : un export SQL, une sauvegarde restaurée ou une
requête légitime rendent les valeurs en clair. D'où la couche suivante.

## 2. L'application : chiffrement d'enveloppe des données personnelles

Les colonnes qui identifient ou contactent une personne sont chiffrées **avant**
d'atteindre la base, avec une clé que seule l'application possède.

| Élément | Valeur |
| --- | --- |
| Algorithme | AES-256-GCM, IV aléatoire de 12 octets, AAD `cbab-pii` |
| Clé | `DATA_ENCRYPTION_KEY` : 32 octets, format `v1:<base64url>` |
| Sous-clés | HKDF-SHA256, sel `cbab-tournois-v2/pii`, info `aes-256-gcm` / `index-hmac-sha256` |
| Enveloppe | `enc.v1.<version>.<iv>.<chiffré>`, base64url |
| Code | [`src/lib/crypto.ts`](../src/lib/crypto.ts), équivalent Node dans [`scripts/pii.mjs`](../scripts/pii.mjs) |

### Colonnes chiffrées

| Table | Colonne | Pourquoi |
| --- | --- | --- |
| `users` | `email` | identifiant de connexion, donnée de contact |
| `users` | `phone` | contact direct d'une personne |
| `auth_identities` | `email` | e-mail transmis par Google/Apple/Freebuff |
| `auth_identities` | `subject` (mot de passe) | contient l'index aveugle de l'e-mail, jamais l'adresse |
| `venues` | `phone`, `email` | contacts du gymnase |
| `email_outbox` | `to_email` | destinataire des annonces |

### Colonnes volontairement en clair

| Donnée | Raison |
| --- | --- |
| `users.name`, `alias`, `registrations.player_name`, `entries.name` | affichés et triés dans toutes les listes et le tableau des terrains ; les chiffrer imposerait un déchiffrement de masse à chaque page, sans gain réel (le nom n'est pas un secret, il est public au bord du terrain) |
| `venues.address`, `city`, `postal_code` | adresse publique du gymnase |
| `sessions.token_hash`, `auth_identities.secret_hash` | déjà à sens unique, voir § 3 |
| `push_devices.token` | doit rester utilisable pour envoyer une notification ; piste : chiffrement plutôt que hachage, à faire avec Web Push |

### L'index aveugle de l'e-mail

Un e-mail chiffré ne peut plus servir de clé de recherche (`WHERE email = ?`). La
colonne `users.email_index` stocke donc `HMAC-SHA256(clé_dédiée, email normalisé)`,
préfixée `idx.v1.` :

- déterministe : la connexion, la création de compte et le rattachement d'une identité
  Google/Apple retrouvent le compte par égalité ;
- non réversible sans la clé ;
- unique (`users_email_index_key`), ce qui remplace l'ancienne unicité sur
  `lower(email)` — deux chiffrements de la même adresse diffèrent, l'index non.

Limites assumées : deux personnes peuvent être comparées par égalité d'index (c'est
le but), et aucune recherche partielle (`LIKE '%@exemple.fr'`) n'est possible sur les
colonnes chiffrées.

## 3. Les secrets d'authentification

- Mots de passe : **PBKDF2-SHA256, 100 000 itérations**, sel de 16 octets par compte,
  puis **poivrage HMAC-SHA256** (`password-pepper`) avec la clé de l'application ;
  jamais stockés ni journalisés en clair.
- Sessions web : jeton opaque de 32 octets, **haché SHA-256** dans `sessions`, cookie
  `httpOnly`, `SameSite=Lax`, 30 jours, révocable.
- Jetons OAuth : PKCE côté Google, `client_secret` Apple signé ES256 côté serveur ; les
  secrets fournisseurs restent dans les variables d'environnement, jamais en base.

## 4. Gérer la clé

### Développement

```bash
npm run key:generate   # écrit DATA_ENCRYPTION_KEY dans .dev.vars (non versionné)
npm run db:migrate     # 0001 à 0004 : schéma, index de chiffrement, sécurité, compteurs
npm run db:encrypt     # chiffre les lignes existantes, vérifie qu'il ne reste rien en clair
npm run db:seed        # jeu de démonstration, déjà chiffré
```

Wrangler lit `.dev.vars` pour `next dev` ; les scripts le lisent aussi. **Ne jamais
committer** `.dev.vars` ni une clé : `.gitignore` les exclut déjà.

### Production (Freebuff Sites)

1. générer une clé distincte de celle du développement ;
2. la déclarer dans **Sites → Secrets** sous `DATA_ENCRYPTION_KEY` (jamais dans un
   fichier du dépôt, jamais dans le chat) ;
3. déployer une première fois, puis `npm run db:encrypt -- --remote` pour chiffrer les
   lignes déjà présentes.

Sans clé, l'application refuse de lire les données personnelles avec un message
explicite : mieux vaut une erreur visible qu'un affichage silencieusement vide.

**Sauvegardez la clé hors du dépôt** (coffre du club, gestionnaire de mots de passe).
La perdre revient à perdre les e-mails, téléphones et contacts : le reste du tournoi
(noms, matchs, scores) reste lisible.

### Rotation

1. générer une nouvelle clé `v2:…` ;
2. la mettre dans `DATA_ENCRYPTION_KEY`, l'ancienne dans
   `DATA_ENCRYPTION_KEY_PREVIOUS` (plusieurs valeurs séparées par des virgules) ;
3. redéployer : les anciennes enveloppes restent lisibles ;
4. re-chiffrer avec la nouvelle clé :
   ```bash
   DATA_ENCRYPTION_KEY=v2:… DATA_ENCRYPTION_KEY_PREVIOUS=v1:… npm run db:encrypt
   ```
   Le script déchiffre avec l'ancienne et réécrit avec la courante ;
5. retirer l'ancienne clé de `DATA_ENCRYPTION_KEY_PREVIOUS` quand plus aucune ligne ne
   porte la version `v1`.

## 5. Contrôles applicatifs

| Contrôle | Où |
| --- | --- |
| Limitation des tentatives : 5 échecs par couple (compte, IP) et 30 par IP sur 15 min — **jamais de blocage du compte seul** | `src/lib/rate-limit.ts`, `actions/auth.ts` |
| Compteurs agrégés par fenêtre (une ligne par clé et par fenêtre) | migration `0004` |
| Événement `blocked` : un seul par fenêtre et par attaquant | `security_events`, migration `0003` |
| Comparaison à temps constant même pour un compte inexistant | `src/lib/auth.ts` |
| Vérification de l'origine des mutations | `src/lib/security.ts` + contrôle natif des server actions Next |
| Autorisation par club pour scores et matchs | `domain/permissions.ts` (`canScoreTournament`) |
| Ancien mot de passe exigé, autres sessions révoquées | `actions/auth.ts` |
| `iss` / `aud` / `exp` / `email_verified` vérifiés sur les jetons OAuth | `src/lib/oauth.ts` |
| Bornes de longueur et de valeur sur tous les champs de formulaire | `cleanText`, `clampInt`, schéma zod |
| Export CSV : formules neutralisées, 20 exports/minute | `api/export/joueurs` |
| En-têtes de sécurité et cache privé | `src/middleware.ts` |

L'audit complet, y compris les risques résiduels assumés, est dans
[`AUDIT-SECURITE.md`](AUDIT-SECURITE.md).

## 6. Ce qui reste à couvrir

- **R2** (exports CSV, pièces jointes éventuelles) : Cloudflare chiffre aussi les objets
  R2 au repos ; aucun fichier personnel n'est encore stocké.
- **Web Push** : jetons d'appareils encore en clair, à chiffrer avec la même clé quand
  le canal sera activé.
- **Journaux** : `audit_logs` et `notifications` contiennent des noms et des libellés,
  pas d'e-mail ni de téléphone ; à revérifier si un champ de contact y est ajouté.
- **Export CSV** : il déchiffre les e-mails pour l'organisateur autorisé ; le fichier
  produit est en clair, il doit être manipulé comme une donnée personnelle.
- **Effacement** : `users.anonymized_at` existe ; l'anonymisation devra aussi vider
  `email`, `email_index`, `phone` et les identités (à faire avec le lot RGPD).
