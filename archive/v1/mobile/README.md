# CBAB Tournament Manager — application mobile (Android / iOS)

Application **Expo / React Native** qui parle au **même back-end Convex** que le site du
club : mêmes tournois, mêmes matchs, mêmes scores, mêmes classements, en temps réel.
Rien n'est dupliqué côté serveur : elle importe directement le client et l'API générée du
dépôt (`../src/convex/_generated/api`) ainsi que les règles de badminton partagées
(`../src/lib/badminton`), grâce à la configuration Metro de type monorepo
(`metro.config.js`).

## Ce que fait l'application

| Écran | Usage |
| --- | --- |
| **Mes matchs** | Le geste du bord du terrain : saisir le score de son match, et **confirmer ou refuser** le score proposé par l'adversaire. Un compteur signale les scores en attente. |
| **Tournois** | Liste des tournois, détail (modalités, gymnase, terrains, mode de saisie des scores, annonces), inscription / désinscription — y compris les demandes en attente de validation par l'organisation —, classement et enchaînement des matchs. |
| **Notifications** | L'historique complet de ce que le club vous a signalé : annonces de l'organisation, décisions prises sur vos inscriptions, scores qui attendent votre validation. Les messages lus **restent** dans la liste — de quoi retrouver une note parcourue trop vite — avec un filtre « Non lues » et un bouton « Tout marquer comme lu ». |
| **Profil** | Identité du club, rôle, classement fédéral, poids de jeu calculé avec la grille des classements du club, réglage du verrou biométrique, **activation des alertes sur ce téléphone**, déconnexion. |

La saisie par les joueurs suit exactement le paramétrage du tournoi : si un tournoi est
réservé aux officiels, aucun bouton de saisie n'apparaît ; s'il est ouvert aux joueurs, le
score transmis reste en attente jusqu'à la confirmation de l'équipe adverse (ou, à défaut,
d'un arbitre ou d'un administrateur).

## Démarrage

```bash
cd mobile
bun install                                   # ou npm install
bunx expo install --fix                       # aligne les versions sur le SDK Expo
```

Créez ensuite `mobile/.env` avec l'adresse du déploiement Convex du club :

```
EXPO_PUBLIC_CONVEX_URL=https://<votre-deploiement>.convex.cloud
```

C'est la même URL que celle utilisée par l'application web (la valeur de `VITE_CONVEX_URL`
côté site). Puis :

```bash
bunx expo start          # QR code pour Expo Go (Android / iOS)
bunx expo start --android
bunx expo start --ios    # nécessite macOS
```

## Construire l'application Android (EAS)

`eas.json` est prêt : deux profils mobiles suffisent pour un club.

```bash
cd mobile
bunx eas-cli login                 # une seule fois, avec le compte Expo du club
bunx eas-cli init                  # crée le projet EAS et renseigne son identifiant dans app.json
                                   # → répondre « non » si on vous propose de lier un projet existant
bunx eas-cli env:set --name EXPO_PUBLIC_CONVEX_URL --value "https://<deploiement>.convex.cloud" \
  --environment preview --visibility plaintext
bunx eas-cli build --platform android --profile preview    # APK à installer directement sur le téléphone
bunx eas-cli build --platform android --profile production # AAB pour le Play Store
```

Chaque profil déclare son `environment` dans `eas.json` (`development`, `preview`,
`production`) : c'est ce qui rend les variables homonymes disponibles pendant le build
correspondant. Une variable posée sans ce lien n'arrive jamais à l'application.

- **preview** produit un **APK** signé, distribuable par lien ou QR code : c'est celui qu'on
  installe sur les téléphones du club et à l'accueil du gymnase. Le profil monte une piste de
  mise à jour (`channel: preview`), donc les correctifs suivants arrivent par
  `bunx eas-cli update --branch preview` sans réinstaller.
- **production** produit un **AAB** pour Google Play, avec incrément automatique du
  `versionCode`.

L'adresse Convex se renseigne dans l'environnement EAS : un build dans le cloud ne lit pas
votre `mobile/.env` local. C'est **la même URL** que celle du site (la valeur de
`VITE_CONVEX_URL`). L'application affiche un écran explicite « Déploiement Convex
introuvable » si la variable manque, plutôt que de rester blanche.

Après le premier `eas init`, `app.json` contient le `projectId` du projet EAS. Les
identifiants de publication sont déjà fixés : `fr.cbab.tournois` sur Android et iOS.

## Icônes et logo

Le logo du club est un fichier unique : `public/Logotournoi2.png`. Toutes les
icônes en découlent, y compris celle de l'application Android :

```bash
cd mobile
bun run assets     # régénère icônes, icône adaptative, écran de démarrage, favicon
```

Le script (`scripts/generate-icons.mjs`) recadre sans déformer, garde le logo dans la zone
sûre de l'icône adaptative Android (le lanceur rogne jusqu'au tiers du bord) et compose le
logo sur son fond (blanc pour un logo détouré) pour que les bandes de cadrage soient
invisibles. Il écrit aussi les icônes du manifeste du site (`public/logo-cbab-*.png`), pour
que l'application installée depuis le navigateur porte le même logo que celle du Play
Store.

## Notifications sur le téléphone

Le club pousse trois familles de messages : les **annonces** d'un tournoi, la **décision**
prise sur une inscription (confirmée, acceptée en liste d'attente, refusée) et un **score
qui attend votre validation**. Ils arrivent en notification système, application fermée,
et se retrouvent tous — lus compris — dans l'onglet **Notifications**.

Le mécanisme tient en deux pièces, côté serveur (`src/convex/push.ts`) :

1. le **registre des appareils** (`pushTokens`) — chaque installation enregistre son jeton
   Expo au moment de la connexion ; un même téléphone change de compte sans doublon, le
   jeton restant la clé d'unicité ;
2. le **journal des notifications** (`notifications`) — une ligne par joueur et par message,
   avec sa date de lecture et le résultat de l'envoi. C'est lui qui fait l'historique :
   rien n'est effacé quand le joueur marque un message comme lu.

**Se déconnecter retire l'appareil du registre** : un téléphone prêté ou revendu cesse de
recevoir les alertes du compte quitté, et le prochain compte qui s'y connecte s'y réinscrit
de lui-même. Une simple fermeture de l'application, elle, ne change rien — les alertes
continuent d'arriver.

Dans **Profil › Alertes sur ce téléphone**, l'interrupteur coupe (ou rallume) les alertes
pour *cet* appareil seulement : le journal reste consultable dans l'application, et les
autres appareils du même compte ne changent pas. L'autorisation système est demandée une
seule fois, à la première connexion.

Pour que l'envoi fonctionne, le projet Expo doit connaître son identifiant EAS — c'est lui
qui identifie l'application auprès du service de notification (`eas init`, puis
`extra.eas.projectId` dans `app.json` ; EAS le renseigne automatiquement au premier build).
Deux points à savoir :

- **Expo Go ne reçoit pas de notifications distantes** (depuis le SDK 53) : il faut un
  *development build* (`bunx eas build --profile development --platform android`) ou une
  build `preview` / `production`. Dans Expo Go, l'application fonctionne normalement, seul
  l'encart du profil indique que l'appareil ne peut pas recevoir d'alertes ;
- `EXPO_ACCESS_TOKEN` (variable d'environnement du déploiement Convex, à coller dans
  l'onglet *Keys* du projet) est **facultatif** : il ne sert qu'à renforcer la sécurité des
  envois. Sans lui, le service d'Expo accepte la requête.

Aucune clé n'est nécessaire côté application : c'est le serveur Convex qui parle au service
d'Expo, à partir des jetons qu'il a enregistrés.

## Verrou biométrique (empreinte / visage)

La session est déjà chiffrée par l'appareil ; la biométrie ajoute une **serrure à
l'ouverture**, utile quand le téléphone circule au bord du terrain.

- À la **première connexion par mot de passe**, l'application propose d'activer le
  déverrouillage biométrique (« Plus tard » ou « Activer »). La proposition ne revient pas à
  chaque connexion si elle est refusée.
- L'activation demande une reconnaissance immédiate : on ne pose pas une serrure dont on
  ignore si elle s'ouvre. Elle est confirmée par le système, puis le réglage est conservé
  dans le magasin sécurisé de l'appareil.
- **Activer ou désactiver à tout moment** depuis l'onglet *Profil*, rubrique *Sécurité*.
  L'interrupteur s'explique tout seul : capteur absent ou aucune empreinte enregistrée dans
  les réglages du téléphone, il est désactivé et le dit.
- Au lancement, une session retrouvée sur le téléphone reste **verrouillée** jusqu'à la
  reconnaissance biométrique. Une connexion faite à l'instant avec le mot de passe, elle,
  n'est pas reverrouillée : le joueur vient de prouver qui il est.
- « Utiliser mon mot de passe » déconnecte et ramène à l'écran de connexion : c'est le
  recours si le capteur refuse (doigt mouillé, gant, lumière rasante).

Le réglage est **propre à l'appareil** : l'activer sur son téléphone ne change rien pour la
même personne connectée depuis un ordinateur — il n'y a pas de capteur sur un clavier.

## Sécurité de la session au repos

La biométrie s'appuie sur le magasin sécurisé, décrit plus bas : sans lui, le verrou
n'aurait rien de solide à protéger.

## Comptes

La connexion utilise le fournisseur **e-mail + mot de passe** du club : les comptes créés
sur le site fonctionnent tels quels, et un compte créé ici est immédiatement reconnu par
les tournois.

Les jetons de session sont conservés dans le **magasin sécurisé du système** (Keychain sur
iOS, Keystore sur Android) via `expo-secure-store` : ils sont chiffrés au repos par
l'appareil et illisibles pour une autre application. Comme un jeton Convex dépasse la
taille qu'une entrée de magasin sécurisé accepte (2048 octets sur Android),
`src/lib/secure-storage.ts` le découpe en morceaux et le recolle à la lecture ;
`AsyncStorage` ne sert plus que de secours quand le magasin sécurisé n'existe pas (par
exemple `expo start --web`).

En cas de perte ou de vol, fermer la session côté site ne suffit pas à effacer le jeton
déjà écrit sur le téléphone : l'administrateur supprime le compte, ce qui invalide toutes
ses sessions et ses jetons de rafraîchissement côté serveur.

## Limites connues

- Le suivi live des terrains (chrono, file d'attente) reste sur le site ; le mobile se
  concentre sur la saisie et la validation des scores.
- La **rédaction** des annonces et la **validation** des inscriptions restent sur le site :
  le mobile les reçoit (onglet Notifications) et affiche l'état de sa propre demande, mais
  l'organisation garde la main depuis l'espace de gestion du tournoi.
- La composition des équipes, les tableaux et la gestion des comptes restent sur le site.
- Ce dossier n'est pas compilé par le contrôle de types du projet web : il possède ses
  propres dépendances et son propre `tsconfig.json` (`bun run typecheck` depuis `mobile/`).
