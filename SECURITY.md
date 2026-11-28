# Sécurité de CBAB Tournament Manager

Ce document dit ce qui protège l'application **dans le code**, ce qui dépend de
l'hébergeur, et ce qu'un administrateur doit savoir avant d'effacer un compte.
Il est là pour être relu avant une mise en production.

> En résumé : le code ferme ce qui doit l'être (rôles, coordonnées, sessions,
> effacement, journal), mais **deux choses ne dépendent pas de lui** — le
> chiffrement au repos de la base et le HTTPS du domaine publié. Elles relèvent
> de l'hébergeur, voir la section 2.

## 1. Ce qui est appliqué dans l'application

### Identité et mots de passe

- Les mots de passe sont hachés en **Scrypt** par Convex Auth. Aucun mot de passe
  n'existe en clair dans la base, et le schéma ne contient aucune colonne de mot
  de passe : le hachage vit dans la table d'authentification de Convex Auth.
- Le limiteur intégré de Convex Auth coupe l'authentification après **10 échecs
  par heure et par identifiant**.
- Le **premier compte** du registre devient administrateur, pour que
  l'application soit utilisable ; les suivants sont joueurs. Un compte invité
  (anonyme) ne devient jamais administrateur.

### Autorisations

Tout est vérifié **côté serveur**, dans `src/convex/permissions.ts`, et non dans
l'interface : appeler l'API directement ne contourne rien.

Quatre rôles, du plus large au plus restreint : **administrateur**,
**organisateur de tournois**, **arbitre**, **joueur**. L'organisateur a les
mêmes droits que l'administrateur, mais **seulement sur les tournois de son
club** : chaque tournoi porte un club obligatoire, et un organisateur ne peut ni
le changer pour un autre club, ni agir sur un tournoi d'un autre club. Un
organisateur peut en revanche créer des profils joueurs pour n'importe quel club
référencé.

| Action | Qui y a droit |
| --- | --- |
| Consulter tournois, inscriptions, tableaux, classements | connecté |
| Saisir un score directement | arbitre, organisateur (son club) ou administrateur |
| Proposer un score en son nom | joueur du match, si le tournoi l'autorise |
| Valider un score proposé | l'autre côté du filet, ou un officiel |
| Gérer un tournoi, ses inscriptions, ses équipes, ses annonces | administrateur, ou organisateur du club du tournoi (`requireTournamentManager`) |
| Valider une inscription en attente | idem, et seulement si le tournoi l'a demandé |
| Créer et corriger un profil joueur | administrateur, ou organisateur |
| Créer un compte, définir un mot de passe | administrateur, ou organisateur (rôles inférieurs au sien) |
| Gymnases | administrateur, ou organisateur |
| Grille des classements, données de démonstration | administrateur |
| Anonymiser ou supprimer un compte | administrateur |
| Lire le journal des actions | administrateur |
| Lire le registre des comptes | administrateur, ou organisateur |

Garde-fous complémentaires : le **dernier administrateur** ne peut pas se
rétrograder ni effacer son compte, personne ne peut modifier son propre rôle, et
un organisateur ne peut ni toucher à un compte de son niveau ou au-dessus, ni
distribuer un rôle supérieur ou égal au sien (il confie des rôles de joueur ou
d'arbitre, l'administrateur garde les rôles d'organisateur et d'administrateur).

### Données personnelles

- **Les coordonnées des inscrits** (e-mail, téléphone, club) ne sont renvoyées
  qu'aux officiels : administrateurs partout, arbitres, et organisateurs sur les
  tournois de leur club uniquement. Un joueur qui consulte un tournoi voit les
  noms, jamais les coordonnées des autres.
- **Comptes créés par l'organisation** (`accounts.createPlayerAccount`) : le mot
  de passe est haché comme tous les autres (scrypt), il n'est jamais relisible ni
  journalisé ; seul le fait qu'il a été défini est tracé. Quand un joueur n'a pas
  d'e-mail, l'application génère un identifiant local `…@cbab.local` qui ne
  reçoit aucun courrier et sert uniquement de nom de connexion.
- **Aucun e-mail n'est recopié** dans les inscriptions, les tableaux ou le
  journal : quand un compte n'a pas de nom, c'est un libellé neutre qui est
  affiché.
- **Téléphones joignables** : l'application mobile enregistre un **jeton de
  notification** par appareil (`pushTokens`), avec le réglage du joueur pour cet
  appareil. Ce jeton ne dit rien de personnel — il identifie l'installation
  auprès du service d'Expo — et n'est **jamais renvoyé par le serveur** : un
  appareil ne peut donc pas lire le réglage d'un autre. Chaque joueur ne voit
  que ses propres notifications (`notifications.history` filtre sur son compte),
  et un score à valider ne prévient que le camp d'en face.
- **Effacement** : `deleteAccount` (depuis « Mon profil ») et `anonymizeUser`
  (depuis le registre) suppriment le nom, l'e-mail, le téléphone, le club, le
  genre, les **identifiants de connexion** (nom de connexion + empreinte du mot
  de passe), les **sessions** et les jetons de rafraîchissement sur tous les
  appareils, les **jetons de notification** et le **journal des notifications**
  du compte, ainsi que la trace de l'e-mail dans le limiteur anti-force brute.
  Les inscriptions et les noms d'équipes qui portaient le nom sont mis à jour.
  Un compte **sans historique** est supprimé entièrement ; un compte qui a joué
  est anonymisé en « Joueur supprimé », pour ne pas trouer un tableau déjà joué.
- **Journal** : les effacements sont enregistrés, mais le journal ne contient
  **jamais** d'e-mail ni de téléphone — seulement des noms, des libellés et les
  valeurs sportives corrigées (classement, statut, points).

### Transport et en-têtes

- Le site ne parle qu'à Convex, en **HTTPS et WSS**. Aucune URL `http://` n'est
  utilisée dans le code. Vérifiez que `VITE_CONVEX_URL` commence par `https://`.
- `index.html` porte une **politique de sécurité du contenu** (CSP) qui
  n'autorise les scripts que depuis le domaine de l'application, interdit les
  plugins et les formulaires externes, et limite les connexions sortantes à
  HTTPS/WSS.
- `public/_headers` contient les en-têtes de production (HSTS, `nosniff`,
  `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, CSP complète) pour
  les hébergeurs qui lisent ce fichier — Netlify et Cloudflare Pages
  l'appliquent automatiquement. **Sur un autre hébergeur, ces en-têtes ne
  s'appliquent pas tout seuls** : reportez-les dans sa configuration (Nginx,
  Apache, S3 + CloudFront, Vercel).
- Le service worker ne met en cache que les fichiers de l'application. Les
  réponses Convex ne passent **jamais** par le cache du navigateur.
- Sur mobile, les jetons de session sont dans le **magasin sécurisé** du système
  (Keychain / Keystore), donc chiffrés au repos par l'appareil.

## 2. Ce qui dépend de l'hébergeur, et non du code

- **Chiffrement au repos de la base** : il est assuré par l'hébergement Convex
  (volumes et sauvegardes chiffrés). Rien dans ce dépôt ne le prouve ni ne le
  configure. Si vous devez maîtriser ce point, la seule option est d'auto-héberger
  Convex, et le chiffrement disque (LUKS, sauvegardes, gestion des clés) devient
  alors votre responsabilité.
- **HTTPS du site** : il dépend du domaine de publication. Un déploiement servi en
  `http://` n'est protégé par aucune de ces mesures, et l'installation en
  application (PWA) ne fonctionne pas. Activez la redirection HTTPS et vérifiez
  que `public/_headers` est bien distribué.
- **Clés et secrets** : aucune clé n'est écrite dans le code. Les variables
  (`VITE_CONVEX_URL`, et côté serveur les clés d'authentification) se gèrent via
  la console Convex et l'interface des clés du projet, jamais dans le dépôt.

## 3. Points d'attention connus

- **Vérification d'e-mail** : elle n'est pas activée à l'inscription. Un compte
  est utilisable immédiatement avec une adresse non vérifiée. Si le club veut
  l'imposer, c'est la prochaine brique à ajouter.
- **Le journal est conservé après l'effacement d'un compte** : c'est un registre
  de la décision, comme une main courante. Le nom de la personne y est remplacé
  par « Joueur supprimé » lorsqu'elle est anonymisée, mais une phrase historique
  peut encore mentionner son nom (par exemple « a retiré Awa Koffi du tournoi »).
  Si cela pose problème, prévoyez une purge du journal sur une durée définie.
- **Durcir encore la CSP** : `script-src` autorise aujourd'hui le script en ligne
  (`'unsafe-inline'`), nécessaire au confort du développement. Après avoir
  vérifié que la version publiée ne contient aucun script en ligne, vous pouvez
  retirer `'unsafe-inline'` de `public/_headers` — c'est un réglage d'en-tête,
  sans changement de code.
- **Si la CSP bloque un service légitime** (outil de mesure d'audience, widget de
  support, police supplémentaire), ce n'est pas un bug : c'est le réglage qui
  joue son rôle. Ajoutez l'origine de ce service à la directive concernée
  (`script-src`, `style-src` ou `connect-src`) dans `index.html` **et** dans
  `public/_headers`, plutôt que de retirer la politique.
- **Verrouillage d'application sur mobile** : le magasin sécurisé protège la
  session au repos, pas un téléphone déverrouillé laissé sur un banc. Le
  verrouillage biométrique de l'appareil reste la première protection.
