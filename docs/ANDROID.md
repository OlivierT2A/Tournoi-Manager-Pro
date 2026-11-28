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

### Ce qui est déjà réglé

| Point | État |
| --- | --- |
| Identifiant | `fr.cbab.tournois` |
| Nom affiché | « CBAB Tournois » |
| Icône | volant blanc sur bleu `#2B4AD4`, icône adaptative (fond + avant-plan) incluse |
| Écran de démarrage | bleu du club (plus le logo Capacitor) |
| Permission réseau | `android.permission.INTERNET` |
| Contenu mixte | interdit (`allowMixedContent: false`) |

### Ce qu'il faut prévoir pour publier

- **JDK 21** et **Android Studio** (SDK 35). Rien de tout cela n'existe dans l'espace
  Freebuff : la compilation de l'APK se fait sur une machine de développement.
- Un **keystore de signature** (`keytool -genkey`), conservé précieusement : sans lui,
  aucune mise à jour de l'application n'est possible.
- Un compte **Google Play Console** (25 $ une fois) pour une publication publique.
  Un APK signé peut aussi être installé directement sur un téléphone pour tester.
- `CAPACITOR_SERVER_URL` doit être **HTTPS** : le trafic en clair est refusé.

### Ce que la coque ne fait pas (encore)

- Pas de fonctionnement hors-ligne des écrans : l'application lit la base à chaque
  affichage. La page hors-ligne de la PWA reste le seul repli.
- Pas de notification push native : c'est la PWA (Web Push) qui portera les alertes, ou un
  branchement FCM plus tard.
- Pas de mode sombre forcé ni de verrou biométrique : à décider après la première saison.

## Vérifié / non vérifié

**Vérifié ici** : le manifeste et les icônes sont générés et valides (PNG 192, 512,
maskable, 180 ; mipmaps Android 48 à 192 et avant-plan adaptatif 108 à 432), le projet
Android est généré et se synchronise (`npx cap sync android` sans erreur), le manifeste
Android déclare bien le réseau, le nom et l'icône du club.

**Non vérifié** : aucune compilation Gradle ni APK, faute de JDK et de SDK Android dans cet
environnement ; l'installation sur un téléphone et le rendu réel de la coque restent à
faire depuis Android Studio.
