# Interface : deux espaces, une seule application

La v1 empilait 12 routes dans une barre latérale unique, 30 réglages sur une page et des
tableaux à huit colonnes. Un joueur s'y perdait ; un organisateur devait scroller pour
trouver un bouton. La v2 sépare les usages au lieu de les entasser.

## Le principe

**Deux espaces, un commutateur.** L'espace **joueur** est celui par défaut, même pour un
administrateur. L'espace **organisation** ne s'ouvre que sur demande, et on en ressort en
un clic. Personne ne perd ses fonctions de joueur en devenant organisateur : il change de
casquette, il ne change pas de compte.

| Espace | Pour qui | Navigation |
| --- | --- | --- |
| **Joueur** (défaut) | tout le monde | Accueil · Tournois · Notifications · Profil |
| **Organisation** | admin, organisateur, arbitre | Aujourd'hui · Tournois · Joueurs · Gymnases · Réglages |

L'arbitre ne voit que **Aujourd'hui** et **Scores** dans l'espace organisation : on ne lui
montre pas des réglages qu'il n'a pas le droit de toucher.

## Les sept règles de densité

1. **Une action principale par écran.** Elle est bleue, seule de sa couleur, en haut à
   droite sur ordinateur, pleine largeur en bas sur téléphone. Tout le reste est
   secondaire ou discret.
2. **Sept entrées de navigation au maximum.** Au-delà, on regroupe dans une section, on
   n'ajoute pas une ligne.
3. **Trois tailles de texte.** Titre, corps, légende. Pas de quatrième niveau, pas de
   majuscules espacées partout.
4. **Un seul accent de couleur.** Le bleu du club `#2b4ad4` marque l'action et la
   sélection. Une couleur d'état (vert, orange, rouge) n'apparaît que si elle demande une
   décision ; le reste est neutre.
5. **Trois informations par ligne.** Au-delà, on passe à deux niveaux : un titre lisible
   et une ligne de détail discrète. Sur téléphone, **aucun tableau** : des cartes.
6. **Divulgation progressive.** Les options rares vivent derrière « Options avancées »,
   les réglages derrière des onglets. L'écran par défaut ne montre que le courant.
7. **De l'air.** 32 px entre les blocs, 20 px dans les cartes, 16 px entre une étiquette
   et sa valeur. Toute cible tactile fait au moins 44 px de haut.

## Le commutateur d'espace

- Dans l'espace joueur, un bouton **« Organisation »** apparaît dans l'en-tête, uniquement
  pour les rôles qui y ont droit.
- Dans l'espace organisation, le même bouton s'appelle **« Mon espace joueur »**, et une
  entrée épinglée en bas de la navigation le double. Le nom et le rôle restent affichés en
  permanence : on sait toujours sous quelle casquette on agit.
- Les fonctions de joueur restent utilisables **depuis** l'espace organisation quand c'est
  utile : un organisateur s'inscrit à un tournoi depuis la page du tournoi, pas depuis un
  écran d'administration.

## Écrans

### Espace joueur

| Écran | Contenu | Action principale |
| --- | --- | --- |
| Accueil | Le prochain tournoi, le prochain match, deux chiffres (inscriptions, victoires) | Ouvrir le tournoi |
| Tournois | Filtres *À venir · Passés · Mes inscriptions*, cartes de tournoi | S'inscrire |
| Notifications | Journal lisible, non lus en tête | Tout marquer comme lu |
| Profil | Identité, classement, club, moyens de connexion | Modifier mon profil |

### Espace organisation

| Écran | Contenu | Action principale |
| --- | --- | --- |
| Aujourd'hui | Terrains occupés, matchs en attente, scores à valider, terrain par terrain | Saisir un score |
| Tournois | Liste avec état, inscriptions, structure | Nouveau tournoi |
| Joueurs | Recherche, rôle, classement, moyen de connexion | Ajouter un joueur |
| Gymnases | Fiches courtes, contact, terrains | Ajouter un gymnase |
| Réglages | Onglets *Club · Notifications · Données*, options avancées repliées | Enregistrer |

## Ce qui disparaît par rapport à la v1

| v1 | v2 |
| --- | --- |
| Page de réglages à 30 champs | Quatre onglets, options avancées repliées |
| Tableau de matchs à 8 colonnes | Lignes à deux niveaux, cartes sur téléphone |
| Création de tournoi depuis trois endroits | Un seul bouton, dans Tournois |
| Badges de couleur sur chaque ligne | Couleur réservée à ce qui demande une action |
| Barre latérale unique de 12 entrées | 4 entrées joueur, 5 entrées organisation |

## Téléphone

- Barre d'onglets basse, quatre destinations en espace joueur, cinq en organisation.
- Saisie de score en plein écran, deux gros boutons `+` / `−` par camp, un seul
  « Valider » : utilisable avec les pouces, debout au bord du terrain.
- Aucune information uniquement visible au survol.

## Couleurs et typographie

| Rôle | Valeur |
| --- | --- |
| Accent | `#2b4ad4` (bleu du club), fond `#eef1fd` |
| Texte | `#14161c`, secondaire `#6b7280` |
| Bordures | `#e6e8ef`, fond de page `#f7f8fb` |
| Succès / attention / erreur | `#0f7b5f` / `#b45309` / `#b42318` |
| Police | pile système (aucun téléchargement, rendu natif sur chaque appareil) |

La maquette navigable correspondant à ce document vit dans
[`design/maquette/index.html`](../design/maquette/index.html).
