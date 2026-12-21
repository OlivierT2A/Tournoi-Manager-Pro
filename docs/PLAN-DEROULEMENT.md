# Plan — Déroulement des tournois (séries, chrono, terrains)

Version validée avec l'organisateur. Ce document remplace le plan précédent.

## Décisions retenues

1. **Génération sans clic.** La génération d'une série ne dépend plus d'un pointage
   de présence. On peut **régénérer** la série autant de fois que nécessaire tant
   que le chrono n'a pas démarré.
2. **Poules + tableau : pas de présence obligatoire.** Un joueur absent au moment
   de son match est **forfait** (match perdu), saisi par l'arbitre ou l'organisateur.
3. **Série mixte : validation obligatoire.** Si des joueurs n'ont pas joué le même
   nombre de séries, l'organisation doit confirmer (GO) avant la génération.
4. **Score saisi avant la fin du chrono : le terrain reste occupé** jusqu'à la fin
   de la série. Aucun match de la série suivante ne démarre sur ce terrain avant.
5. **Tous les scores avant la série suivante.** La clôture d'une série exige un
   score pour chaque match. On attend, puis on lance la série suivante.
6. **Lancement du match par l'organisation.** En poules + tableau, l'organisateur
   lance chaque match sur un terrain. C'est à cet instant que la présence compte :
   une équipe absente (le joueur seul, ou les deux joueurs en double) est forfait.
7. **Tableau des terrains public.** Ouvert dans un **deuxième onglet du même
   navigateur**, en lecture seule, puis déplacé sur le second écran par
   l'affichage étendu. Aucun second PC dédié n'est nécessaire.

## Notion de ronde et de série

Une **ronde** est un numéro de tirage : chaque joueur y joue un match. Cinq rondes
signifient cinq matchs par joueur.

Une **série** est l'unité de temps du tournoi : un chrono unique, des matchs
répartis sur les terrains, une fin commune.

Quand il y a moins de terrains que de matchs dans une ronde, la ronde se joue en
**plusieurs séries**. Et une série peut réunir les derniers matchs d'une ronde et
les premiers de la suivante, pour ne pas laisser un terrain vide. Un joueur ne
joue jamais deux matchs dans la même série.

| Phase | Série |
| --- | --- |
| Poules et tableau | une ronde de poules, puis chaque tour du tableau |
| Ronde continue | un tour de terrains, une ou deux rondes selon le remplissage |
| Défi | inchangé pour l'instant |

La liaison se fait par `matches.series_id` ; le numéro affiché est
`series.ordinal`. Le numéro de ronde reste sur le match (`matches.round`).

États d'une série : `draft` (générée, régénérable) → `running` (chrono parti) →
`closed` (tous les scores saisis).

---

## Lot 0 — Base et règles

**Migration `db/migrations/0009_series.sql`**

- Table `series` :
  `id`, `tournament_id`, `phase`, `round`, `state` (`draft|running|closed`),
  `starts_at`, `ends_at`, `mixed_confirmed` (0/1), `created_at`, `updated_at`.
  Index unique `(tournament_id, phase, round)`.
- `matches.series_id` (clé vers `series`), `matches.forfeit_side` (`A|B`, nullable).
- Table `match_forfeits` : `match_id`, `entry_id`, `registration_id`, `created_at`.
  Elle trace le joueur absent et son équipier, tous deux forfaits.
- Table `tournament_attendance` : `tournament_id`, `registration_id`, `checked_at`,
  `method` (`qr|manual`). Sert au pointage, **jamais** de blocage.
- Réglages : `matchDurationMinutes` devient la durée de la série (déjà présent).

**Module `src/domain/series.ts`** (pur, testé)

- `seriesState(matches)` : `draft`, `running` ou `closed` à partir des matchs.
- `canRegenerate(series, matches)` : vrai tant qu'aucun match n'est `running` ou
  n'a de score.
- `canClose(series, matches)` : vrai si tous les matchs ont un score.
- `courtsOf(matches, courtCount)` : un terrain par match, un match terminé garde
  son terrain jusqu'à `ends_at`.
- `mixedSeries(players, playedCount)` : liste les écarts de séries jouées.

## Lot 1 — Ouvrir, régénérer, clôturer une série

**`src/app/actions/series.ts`**

- `openSeries` : compose les équipes avec les présents (par défaut tous les
  confirmés), crée les matchs, attribue un terrain à chacun, démarre le chrono
  (`starts_at = maintenant`, `ends_at = starts_at + durée`). Un seul chrono pour
  tous les terrains.
- `regenerateSeries` : autorisée seulement si `canRegenerate`. Supprime les matchs
  et les équipes de la série, puis recompose. Aucun score perdu puisqu'aucun score
  n'existe encore. Les numéros de terrain sont réattribués.
- `closeSeries` : autorisée seulement si `canClose`. Sinon refus
  `?erreur=scores` et la page indique les matchs sans score.
- `launchMatch(matchId, court)` : passe le match en `running` sur le terrain et
  contrôle la présence des deux équipes à cet instant.
  - Présence incomplète : écran de confirmation « Équipe absente → forfait ».
    Si l'organisation confirme, l'équipe entière est forfaite (joueur seul, ou
    les deux joueurs en double) et le match est clos.
  - Aucun forfait n'est décidé sans ce clic de confirmation.
- `declareForfeit(matchId, side)` : score `pointsPerSet – 0`, `forfeit_side`,
  lignes dans `match_forfeits`, match terminé, vainqueur propagé (tableau) ou
  classement recalculé (poule). Le match peut aussi être déclaré forfait avant
  le lancement, si l'arbitre le voit tout de suite.

**Fiche orga du tournoi**

- Bandeau « Série N · chrono mm:ss » avec boutons : *Régénérer* (grisé après le
  départ), *Clôturer la série* (grisé si un score manque), *Série suivante*.
- Liste des terrains de la série : terrain, équipes, score ou « à saisir »,
  bouton *Lancer* par match, bouton *Forfait* par équipe.
- Une équipe déjà forfaite reste visible avec la mention « Forfait ».
- Bloc « Présents » : scan QR ou pointage manuel. Information seulement : la
  génération ne l'attend pas.

## Lot 2 — Poules et tableau : lancement et forfait

- Aucune présence n'est exigée avant la série. Un joueur peut arriver au dernier
  moment : seul le lancement du match fait foi.
- **Lancer le match** : bouton par match, avec choix du terrain proposé par
  `planCourts`. Le match passe en `running` et le chrono de la série continue.
- **À ce lancement**, l'organisation voit les deux équipes. Si une équipe est
  absente, une confirmation « Forfait » s'affiche. Une fois confirmée :
  le joueur absent et son équipier en double sont forfaits, l'adversaire marque,
  le tableau avance et le classement de poule se met à jour.
- Un joueur absent ne peut pas être aligné plus tard dans le même match.
- Le forfait apparaît « Forfait » sur l'écran public, pas comme un score joué.

## Lot 3 — Ronde continue et série mixte

- **Série 1** : les équipes se forment avec les présents.
- **Entre deux séries** : bouton *Nouveaux arrivants*. Les joueurs ajoutés jouent
  les séries restantes, jamais les précédentes.
- **Série mixte** : si des présents n'ont pas le même nombre de séries jouées, la
  génération est suspendue et un écran liste les écarts
  (« Joueur X : 3 séries ; joueur Y : 1 série »). Un bouton *GO série mixte*
  enregistre `mixed_confirmed` et lance la génération. Une validation suffit pour
  tout le tournoi (`tournaments.mixed_ok`) : la demande ne revient pas aux rondes
  suivantes.
- Paires reformées à chaque série (tourniquet ou paires fixes, selon les réglages).

## Lot 4 — Écran public des terrains

**Route publique `/ecran/[id]`**, hors groupe `(app)`.
Lecture seule, rafraîchissement automatique toutes les 5 secondes.

**Ouverture :** bouton *Ouvrir l'écran public* sur la fiche orga. Il ouvre
`/ecran/<id>` dans une **nouvelle fenêtre du même navigateur**, sans nouvelle connexion (`target="_blank"`).
L'organisateur déplace cette fenêtre sur le second écran avec l'affichage étendu
(Windows : Win + P → Étendre ; macOS : Recopie de l'écran → Écran étendu réglé
sur « Étendre »). Le public voit la fenêtre, l'organisateur garde sa main.
Un bouton *Plein écran* masque la barre du navigateur.

Contenu, lisible à distance. Trois blocs, toujours dans cet ordre :

**1. Série terminée (les scores restent affichés)**

- Titre « Série 2 — terminée ».
- Tous les matchs de cette série, terrain par terrain, avec le **score final**.
- « Forfait » signalé à la place du score.
- Ce bloc reste affiché pendant toute la série suivante, pour que le public lise
  les résultats. Il est remplacé quand une nouvelle série se termine.

**2. Série en cours**

- Titre « Série 3 — en cours ».
- **Chrono géant** `mm:ss`, même valeur pour tous les terrains, en rouge dans la
  dernière minute.
- **Grille des terrains** : une carte par terrain (1 à N), équipes A et B, score
  dès qu'il est saisi, « À venir » si le match n'est pas lancé.

**3. Série à venir**

- Titre « Série 4 — à venir ».
- Même forme, terrain par terrain, nom des équipes.
- Affiché dès que la série est générée. Si elle n'existe pas encore : « Série 4
  en préparation ».
- Les équipes peuvent changer avant le départ : la page se met à jour.

Règles d'affichage :

- La page prend la série la plus récente avec des scores, la série en cours et la
  série suivante, quel que soit le format (poules, tableau, ronde continue).
- Une seule série terminée est affichée : la dernière. Les plus anciennes ne
  prennent pas de place à l'écran.
- Aucune donnée personnelle : noms d'équipes uniquement.
- Lien *Écran public* sur la fiche tournoi joueur et sur la fiche orga, plus un
  bouton *Plein écran*.
- La page ne demande jamais de connexion : elle s'ouvre aussi depuis un autre
  poste si besoin, avec la même adresse.
- Aucune action n'est possible depuis cet écran : ni score, ni forfait, ni
  lancement de match.

## Lot 5 — Notifications

- **Départ de série** : chaque joueur reçoit in-app + push
  « Série 3 · Terrain 2 · 12 min ».
- **Série suivante générée** : même notification, avec le terrain.
- **Score manquant à la fin du chrono** : rappel aux joueurs du match concerné.
- Le tableau des terrains ne notifie personne : il affiche.

## Ordre de mise en œuvre

1. Lot 0 (migration + `series.ts` + tests unitaires).
2. Lot 1 (actions + fiche orga).
3. Lot 4 (écran public) — il rend les lots 1 à 3 vérifiables à l'œil.
4. Lot 2 (forfait).
5. Lot 3 (arrivants + série mixte).
6. Lot 5 (notifications).

## Vérifications

- Tests unitaires : régénération refusée après le départ du chrono, clôture
  refusée sans tous les scores, terrain occupé jusqu'à `ends_at`, série mixte
  détectée, forfait propagé au tableau, sélection des trois séries (terminée,
  en cours, à venir).
- Tests HTTP : `openSeries`, `regenerateSeries`, `closeSeries`, `declareForfeit`,
  refus attendus (`?erreur=scores`, `?erreur=demarre`, `?erreur=mixte`).
- Écran public : accessible sans session, 200, chrono cohérent, scores affichés
  après saisie, scores de la série terminée encore visibles, série à venir
  affichée.
- Build de production et déploiement aperçu avant la production.
