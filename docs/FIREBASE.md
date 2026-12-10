# Activer le push : le compte Firebase du club

Le push arrive sur le téléphone même application fermée. Il demande un projet
Firebase (gratuit) et une clé de service rangée dans les secrets du site.
Comptez **20 minutes**, une seule fois.

Ce guide part du principe que l'application est **CBAB Tournois**
(`fr.cbab.tournois`) et que le site est `https://cbab-tournament.freebuff.page`.

## 1. Créer le projet Firebase

1. Ouvrez <https://console.firebase.google.com> avec le compte Google du club.
2. « Créer un projet » → nom : `CBAB Tournois`. Google Analytics n'est pas
   nécessaire, vous pouvez le désactiver.
3. Attendez la fin de la création, puis « Continuer ».

## 2. Ajouter l'application Android

1. Sur la page du projet, cliquez sur l'icône Android (« Ajouter une
   application »).
2. Nom du paquet Android : `fr.cbab.tournois` — **exactement** cette valeur,
   sinon le téléphone refusera de s'enregistrer.
3. Nom de l'application : `CBAB Tournois`. L'empreinte SHA-1 n'est pas
   nécessaire pour les notifications.
4. « Enregistrer l'application », puis **téléchargez `google-services.json`**.

## 3. Poser le fichier dans le projet Android

```bash
# à la racine du dépôt
mv ~/Téléchargements/google-services.json android/app/google-services.json
node scripts/check-firebase.mjs
```

Le fichier est ignoré par Git : il ne part jamais dans le dépôt. Le script
vérifie que le paquet est le bon ; il n'affiche aucun contenu sensible.

## 4. Créer la clé de service (envoi des messages)

1. Dans Firebase : ⚙️ **Paramètres du projet** → onglet **Comptes de service**.
2. **Générer une nouvelle clé privée** → « Générer la clé ». Un fichier
   `.json` se télécharge.
3. Vérifiez-le localement :

   ```bash
   node scripts/check-firebase.mjs android/app/google-services.json ~/Téléchargements/cbab-tournois-firebase-adminsdk.json
   ```

## 5. Ranger la clé dans les secrets du site

1. Dans Freebuff, ouvrez le panneau **Secrets** du site (site
   « CBAB Tournois », environnements aperçu et production).
2. Ajoutez un secret nommé **`FCM_SERVICE_ACCOUNT`**.
3. Collez **tout le contenu du fichier de clé sur une seule ligne** :

   ```bash
   # pour obtenir la ligne à coller, sans l'afficher à l'écran
   node -e "process.stdout.write(JSON.stringify(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'))))" ~/Téléchargements/cbab-tournois-firebase-adminsdk.json > /tmp/fcm.txt
   ```

   Puis copiez le contenu de `/tmp/fcm.txt` dans le champ du secret, et
   supprimez le fichier : `rm /tmp/fcm.txt`.
4. Enregistrez, puis **redéployez** le site (aperçu et production) : un secret
   n'est lu qu'après un déploiement.

Vérification : connecté, la route `/api/push` doit répondre `"push": true`.
Déconnecté, elle répond `"push": false` (normal).

## 6. Compiler l'APK avec Firebase

L'APK 1.2.0 (code 5) déjà publié n'embarque **pas** Firebase : il ne peut pas
recevoir de push. Le push s'active à partir du **`versionCode 6`**
(`FCM_MIN_BUILD` dans `src/components/push-native.tsx`).

Avant de compiler, montez la version dans `android/app/build.gradle` :

```gradle
versionCode 6
versionName "1.2.1"
```

```bash
CAPACITOR_SERVER_URL=https://cbab-tournament.freebuff.page npm run android:sync
cd android && ./gradlew assembleRelease && cd ..
mkdir -p public/download
cp android/app/build/outputs/apk/release/app-release.apk public/download/cbab-tournois-1.2.0.apk
```

Puis mettez à jour la version, le code, la taille et l'empreinte SHA-256 dans
`src/app/telecharger/page.tsx`, supprimez l'ancien APK, et redéployez.

**Ordre à respecter** : le secret (étape 5) peut être posé avant l'APK, les
APK en code 5 ou moins ne s'enregistrent pas. En revanche, ne compilez **jamais**
un APK en code 6 sans `google-services.json` : l'application se fermerait après
la connexion.

## 7. Tester de bout en bout

1. Installez le nouvel APK, connectez-vous, acceptez la demande de
   notifications (Android 13 et plus).
2. Dans la base, le téléphone doit apparaître :

   ```sql
   SELECT user_id, platform, enabled, updated_at FROM push_tokens;
   ```

3. Créez un tournoi de test, inscrivez-vous, générez la structure : la
   notification « Votre premier match · terrain … » doit apparaître dans la
   cloche **et** sur le téléphone, même application fermée.

## 8. Ce qui peut coincer

| Symptôme | Cause | Solution |
| --- | --- | --- |
| Aucun jeton dans `push_tokens` | APK 1.1.x, ou permission refusée | Installer la 1.2.0, autoriser les notifications |
| `/api/push` répond `"push": false` | Secret absent ou site non redéployé | Reposer `FCM_SERVICE_ACCOUNT`, redéployer |
| Envoi en `failed` | API Cloud Messaging désactivée, clé d'un autre projet | Console Google Cloud → activer « Firebase Cloud Messaging API » |
| Rien sur le téléphone, tout dans la cloche | Application en arrière-plan bloquée par le constructeur | Autoriser CBAB Tournois à fonctionner en arrière-plan |
| `google-services.json` d'un autre paquet | Nom de paquet saisi différemment | Recréer l'application Android avec `fr.cbab.tournois` |

`notifications.push_status` indique le résultat de chaque envoi :
`sent` (parti), `skipped` (pas de clé ou pas de téléphone), `failed` (erreur).
