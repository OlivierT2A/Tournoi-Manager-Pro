# Téléphone : PWA et application Android

Deux livrables à partir du **même code** (voir décision D3) :

1. **PWA** servie avec le site : installable, plein écran, page hors-ligne. Disponible dès
   que le site est en ligne, sans magasin, sans compte développeur.
2. **Application Android** : une coque **Capacitor** autour de la même application. Pas de
   réécriture React Native, pas de seconde logique à maintenir.

## PWA (déjà en place)

| Élément | Fichier |
| --- | --- |
| Manifeste | `src/app/manifest.ts` → `/manifest.webmanifest` |
| Icônes | `public/icons/` (192, 512, maskable, Apple 180) |
| Enregistrement du service worker | `src/components/pwa.tsx` (production uniquement) |
| Service worker | `public/sw.js` |
| Page hors-ligne | `public/offline.html` |

Règles du service worker, volontairement prudentes :

- il **ne met jamais en cache une page de l'application** : les réponses contiennent des
  données personnelles derrière une session ;
- il précache seulement la page hors-ligne et les icônes ;
- hors-ligne, une navigation affiche « Pas de réseau » avec un bouton « Réessayer ».

Sur Android, Chrome propose « Installer l'application » ; l'icône apparaît au tiroir et
l'application s'ouvre en plein écran, sans barre d'adresse.

Régénérer les icônes après un changement de marque :

```bash
npm run icons
```

Le script `scripts/make-icons.mjs` encode le PNG lui-même (aucune dépendance) et met aussi
à jour les mipmaps Android.

## Application Android

Le projet natif vit dans `android/` (généré par Capacitor, versionné). L'application étant
rendue par le serveur (Next.js + D1), la coque ne peut pas embarquer un export statique :
elle **charge l'origine déployée**.

```bash
# 1. indiquer l'adresse déployée, puis synchroniser
CAPACITOR_SERVER_URL=https://tournois.cbab.fr npm run android:sync

# 2. ouvrir dans Android Studio
npm run android:open

# 3. ou compiler en ligne de commande (JDK 21 + Android SDK installés)
cd android && ./gradlew assembleDebug        # APK de test
cd android && ./gradlew bundleRelease        # AAB pour le Play Store
```

Sans `CAPACITOR_SERVER_URL`, la coque affiche `capacitor-assets/index.html`, une page qui
rappelle de définir la variable : pas d'écran blanc silencieux.

## Téléchargement direct depuis le site

L'APK signé est servi par le site lui-même, sans Play Store :

| Élément | Valeur |
| --- | --- |
| Page | `/telecharger` (publique, accessible sans compte) |
| Fichier | `public/download/cbab-tournois-1.2.0.apk` (versionné, ~7,2 Mo) |
| Entrées | page de connexion, carte « Application Android » du profil, pied de la barre latérale |

Après chaque nouvelle compilation release, republier le fichier :

```bash
cd android && ./gradlew assembleRelease && cd ..
mkdir -p public/download
cp android/app/build/outputs/apk/release/app-release.apk public/download/cbab-tournois-<version>.apk
```

Puis mettre à jour `APK` (version, code, taille, empreinte SHA-256) dans
`src/app/telecharger/page.tsx` et supprimer l'ancien fichier. Android n'accepte une mise à
jour que si le `versionCode` augmente **et** si la signature est la même.

Android affiche un avertissement « source inconnue » à la première installation : c'est
normal pour un APK hors magasin, la page de téléchargement explique les trois gestes.

### Ce qui est déjà réglé

| Point | État |
| --- | --- |
| Identifiant | `fr.cbab.tournois` |
| Nom affiché | « CBAB Tournois » |
| Icône | médaillon du club (dérivé de `public/brand/logo-source.jpg` par `npm run brand`), icône adaptative (fond `#0B3B44` + avant-plan) incluse |
| Écran de démarrage | bleu du club (plus le logo Capacitor) |
| Permission réseau | `android.permission.INTERNET` |
| Contenu mixte | interdit (`allowMixedContent: false`) |

### Ce qu'il faut prévoir pour publier

- **JDK 21** et **Android SDK 36** (ou Android Studio). Un APK de test a été compilé dans
  cet environnement en installant Temurin 21 et les outils Android en ligne de commande ;
  ces outils ne survivent pas à l'archivage de la session, il faut les réinstaller.
- Un **keystore de signature** (`keytool -genkey`), conservé précieusement : sans lui,
  aucune mise à jour de l'application n'est possible.
- Un compte **Google Play Console** (25 $ une fois) pour une publication publique.
  Un APK signé peut aussi être installé directement sur un téléphone pour tester.
- `CAPACITOR_SERVER_URL` doit être **HTTPS** : le trafic en clair est refusé.

### Ce que la coque ne fait pas (encore)

- Pas de fonctionnement hors-ligne des écrans : l'application lit la base à chaque
  affichage. La page hors-ligne de la PWA reste le seul repli.
- Notifications push natives : le branchement FCM est en place (voir plus bas), mais il
  reste **inactif** tant que le compte Firebase du club n'est pas renseigné.
- Pas de mode sombre forcé ni de verrou biométrique : à décider après la première saison.

## Signature de diffusion

La version publiée doit être signée par la **même clé** à chaque fois, et son
`versionCode` doit augmenter : c'est la seule façon qu'Android (et le Play Store)
reconnaisse une **mise à jour** au lieu de refuser l'installation.

| Élément | Valeur |
| --- | --- |
| Application | `fr.cbab.tournois` |
| Version | `1.2.0` (`versionCode 5`) |
| Alias de clé | `cbab` |
| Clé | `android/app/cbab-release.jks` (versionnée) |
| Mots de passe | `android/keystore.properties` (versionné) |
| Empreinte SHA-256 | `12:76:DE:30:…:73:61:F5` (voir `.secrets/android-signing.txt`, versionné) |

**Clé régénérée le 10 décembre 2026.** L'ancienne clé (`01:e063b2…1851d`) n'est plus
disponible : l'APK 1.2.0 porte une nouvelle signature, donc Android refuse de le poser
par-dessus l'ancienne application. Une seule fois pour chaque téléphone :

1. désinstaller « CBAB Tournois » (les données du club sont sur le serveur, rien n'est
   perdu) ;
2. installer l'APK 1.2.0 depuis `/telecharger` ;
3. se reconnecter.

**Depuis le 10 décembre 2026, la clé et ses mots de passe sont versionnés** dans ce
dépôt privé : `android/app/cbab-release.jks`, `android/keystore.properties` et le
récapitulatif `.secrets/android-signing.txt`. Le choix est assumé : l'application n'est
pas diffusée sur le Play Store ni à grande échelle, et perdre la clé coûte une
désinstallation à chaque téléphone. La conséquence à connaître : toute personne qui
peut écrire dans le dépôt peut signer une mise à jour de l'application. Si le dépôt
devenait public, retirer ces trois fichiers de l'historique ou régénérer la clé.

Le fichier `keystore.properties` contient `storeFile`, `storePassword`, `keyAlias` et
`keyPassword`. En CI, les mêmes valeurs passent par les variables `CBAB_KEYSTORE`,
`CBAB_KEYSTORE_PASSWORD`, `CBAB_KEY_ALIAS` et `CBAB_KEY_PASSWORD`.

```bash
cd android
./gradlew assembleRelease   # APK signé, installable directement
./gradlew bundleRelease     # AAB signé, pour le Play Store
```

**Règle à ne jamais oublier** : pour une nouvelle version, incrémenter `versionCode`
(3, 4, …) et conserver la même clé. Perdre la clé condamne l'application à être
désinstallée puis réinstallée sous un autre identifiant.

## Notifications push (FCM)

La coque charge le site déployé : le Web Push de la PWA n'y existe pas (Android WebView),
il faut donc **Firebase Cloud Messaging**. Le code est déjà là :

| Morceau | Fichier |
| --- | --- |
| Enregistrement du jeton côté app | `src/components/push-native.tsx` |
| Route d'enregistrement | `src/app/api/push/route.ts` |
| Envoi FCM (HTTP v1) | `src/lib/push.ts` |
| Table des jetons | `push_tokens` (migration `0006_push.sql`) |

### Panne corrigée : l'application se fermait après la connexion

`PushNotifications.register()` lève une exception Java
(`Default FirebaseApp is not initialized`) quand l'APK n'a pas été compilé avec
`google-services.json`. Android ferme alors l'application — et cette exception ne peut
pas être rattrapée en JavaScript. Comme l'enregistrement du push se faisait dans
l'écran connecté, le plantage n'apparaissait qu'**après la connexion**, sur tous les
téléphones.

Correctif dans `src/components/push-native.tsx` : `register()` n'est appelé que si

1. le serveur a un compte de service (`GET /api/push` → `push: true`),
2. l'APK installé a un `versionCode` **au moins égal à 6**, le premier compilé avec
   `google-services.json` (`FCM_MIN_BUILD`),
3. la permission de notification est accordée.

Conséquence : l'APK 1.2.0 (code 5), publié sans Firebase, n'appelle jamais Firebase et
ne peut plus se fermer. Le jour où le club ajoute `google-services.json`, il compile un
APK en **code 6** : c'est celui-là que le push active.

### Ce qu'il reste à faire (une seule fois, par le club)

Le guide pas à pas, avec les vérifications et les pannes courantes, est dans
[`docs/FIREBASE.md`](FIREBASE.md).

1. **Créer le projet Firebase** (console Firebase) et y ajouter une application Android
   `fr.cbab.tournois`.
2. **Télécharger `google-services.json`** et le poser dans `android/app/` (ignoré par Git).
3. Dans Firebase → Paramètres du projet → **Comptes de service**, générer une clé JSON.
   La ranger dans **Sites → Secrets** sous le nom `FCM_SERVICE_ACCOUNT` (le contenu JSON
   complet, sur une seule ligne).
4. Recompiler (`./gradlew assembleRelease`) : la notification arrive même application
   fermée.

Tant que ces étapes ne sont pas faites, l'application fonctionne normalement et la cloche
in-app reste la source de vérité ; `notifications.push_status` vaut alors `skipped`.

## Notification du match suivant

Chaque joueur reçoit son match dans la cloche de l'application **et** par push :
terrain, moment et adversaire (`src/lib/match-notify.ts`).

| Moment | Message |
| --- | --- |
| Tirage publié | « Votre premier match · Poule A · M1 · au lancement du match · contre … » |
| Série préparée (ronde continue) | « Votre match · terrain 2 · Ronde 3 · M2 · au départ du chrono · contre … » |
| Chrono de la série parti | « Votre match · terrain 2 · … · départ 18:40 · contre … » |
| Match lancé (poules, tableau) | « Votre match démarre · terrain 1 · … · maintenant · contre … » |

Le terrain est celui écrit en base ; avant le départ de la série, il est prédit avec la
même règle que le départ (un terrain par match, dans l'ordre des matchs). Un envoi ne
bloque jamais l'action de l'organisation : sans configuration Firebase, l'application
écrit la notification et `push_status` vaut `skipped`.

## Vérifié / non vérifié

**Vérifié ici** : le manifeste et les icônes sont générés et valides (PNG 192, 512,
maskable, 180 ; mipmaps Android 48 à 192 et avant-plan adaptatif 108 à 432), le projet
Android se synchronise (`npx cap sync android`), `./gradlew assembleDebug` produit un APK
(`fr.cbab.tournois`, minSdk 24, targetSdk 36, 4 Mo) qui embarque bien l'origine déployée
dans `assets/capacitor.config.json`. L'APK de test est copié dans
`artifacts/cbab-tournois-2026-11-28-debug.apk` (ignoré par Git), signé par la clé de
débogage : il s'installe sur un téléphone pour recette, pas pour le Play Store.

**Vérifié le 29 novembre 2026** : build release **signé** (`assembleRelease` et
`bundleRelease`), `apksigner` confirme la clé `CN=CBAB Tournois` (SHA-256
`01e063b2…1851d`), `aapt2` confirme `versionCode 2` / `versionName 1.1.0` et la permission
`POST_NOTIFICATIONS`. La coque inclut le module FCM.

**Vérifié le 29 novembre 2026 (logo du club)** : `npm run brand` dérive les icônes du
médaillon déposé dans `public/brand/logo-source.jpg` ; l'APK **1.1.1 / code 3** est signé
avec la **même clé** (`01e063b2…1851d`) et l'icône du lanceur extraite de l'APK est bien le
nouveau médaillon (avant-plan adaptatif sur fond `#0B3B44`).

**Vérifié le 10 décembre 2026 (APK 1.2.0)** : `scripts/android-sdk-setup.sh` installe le JDK 21 et
le SDK Android dans le dossier personnel (aucun droit root ici), puis `./gradlew assembleRelease`
produit `app-release.apk` en 1 min 44 (`BUILD SUCCESSFUL`, 288 tâches). `aapt2` confirme
`fr.cbab.tournois`, `versionCode 5`, `versionName 1.2.0` ; `apksigner` confirme la nouvelle clé
`CN=CBAB Tournois` (SHA-256 `12:76:de:30…61f5`) ; `assets/capacitor.config.json` pointe bien sur
`https://cbab-tournament.freebuff.page`. L'APK est copié dans
`public/download/cbab-tournois-1.2.0.apk` (7 523 465 octets, SHA-256
`8599d576…`).

**Non vérifié** : aucune installation sur un téléphone réel ni rendu de la coque
(WebView, clavier, retour arrière) ; l'envoi push réel attend le compte Firebase du club
(voir ci-dessus). Le rendu de l'icône sur un lanceur Android réel (masque rond/carré du
constructeur) n'a pas été observé non plus.
