# Connexion Google et Apple

Le parcours OAuth est **écrit et compilé** : code + PKCE, contrôle de `state`, échange du
code côté serveur, vérification de `iss` / `aud` / `exp` / `email_verified`, rattachement à
un compte existant par e-mail vérifié (`src/lib/oauth.ts`,
`src/app/api/auth/[provider]/[action]/route.ts`). Les boutons de `/connexion` ne
s'affichent que si les identifiants du fournisseur sont présents : sans eux,
`enabledProviders()` renvoie une liste vide et l'application reste utilisable par mot de
passe.

Rien n'est donc à développer : il manque **vos identifiants**, que je ne peux pas créer
(ils appartiennent à vos comptes Google Cloud et Apple Developer).

## URL de redirection à déclarer

| Fournisseur | URL |
| --- | --- |
| Google | `https://cbab-tournament.freebuff.page/api/auth/google/callback` |
| Apple | `https://cbab-tournament.freebuff.page/api/auth/apple/callback` |

Pour la preview Sites, déclarez de la même façon l'origine de preview
(`https://<preview>.freebuff.page/api/auth/<fournisseur>/callback`).

## Google

1. [Google Cloud Console](https://console.cloud.google.com/) → créer ou choisir un projet.
2. **Écran de consentement OAuth** : type « Externe », nom de l'application, e-mails de
   support, domaines autorisés `freebuff.page` et `cbab.fr` si vous l'utilisez.
3. **Identifiants → Créer → ID client OAuth → Application Web** :
   - Origines JavaScript autorisées : `https://cbab-tournament.freebuff.page`
   - URI de redirection autorisés : l'URL Google du tableau ci-dessus.
4. Renseigner les secrets `GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET`.

## Apple

1. [Apple Developer](https://developer.apple.com/account/) → **Identifiers** :
   - une **App ID** avec la capacité « Sign in with Apple » ;
   - un **Services ID** (par exemple `fr.cbab.tournois.web`) configuré avec le domaine
     `cbab-tournament.freebuff.page` et l'URL de retour Apple du tableau ci-dessus.
2. **Keys** → créer une clé « Sign in with Apple », télécharger le `.p8` (une seule fois).
3. Renseigner :
   - `APPLE_CLIENT_ID` : le Services ID ;
   - `APPLE_TEAM_ID` : identifiant d'équipe (10 caractères) ;
   - `APPLE_KEY_ID` : identifiant de la clé `.p8` ;
   - `APPLE_PRIVATE_KEY` : contenu complet du `.p8` (les retours à la ligne peuvent être
     écrits `\n`, le code les reconvertit).

## Où poser les secrets

**Sites → Secrets**, environnement par environnement (preview **et** production), puis
redéployer : un secret n'est lu qu'au déploiement suivant. Ne les mettez jamais dans un
fichier versionné ni dans `.dev.vars` pour la production.

Le domaine de redirection déclaré chez Google et Apple doit correspondre **exactement** à
l'origine servie, sinon le fournisseur refuse la requête (`redirect_uri_mismatch`).

## Vérification après activation

1. Les boutons « Continuer avec Google » / « Apple » apparaissent sur `/connexion`.
2. Une connexion Google avec une adresse déjà connue rattache l'identité au compte
   existant ; une adresse inconnue crée un joueur.
3. Une adresse dont `email_verified` est faux est refusée (protection contre la prise de
   contrôle d'un compte existant).

**Non vérifié** : ces parcours n'ont pas été exécutés de bout en bout, faute
d'identifiants réels. Le code compile, les URL de redirection et les contrôles de jetons
sont en place ; la recette finale se fait après avoir posé les secrets.
