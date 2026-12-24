# Mode « par équipes » — conception

Date : 2026-12-23 · **Validé par le propriétaire le 2026-12-23** · Branche `feat/mode-equipe` · Retours prod `bd04fc1b…` et `257a66fc…` (21/12)

## Intention

Certains jeux compétitifs se jouent aussi **en équipes** (« XvsX ») : chacun joue
son plateau, mais on gagne ou on perd à plusieurs. Aujourd'hui l'app ne connaît
que le mode classique : la partie de Symbiose à 4 du 21/12 (Lulu + Yannou contre
Lucie + Rémi) est enregistrée comme une partie individuelle, avec Yannou seul
gagnant. Ses statistiques individuelles en sont faussées.

Le propriétaire veut pouvoir lancer une partie « par équipes » à la place du mode
classique, que l'app désigne l'équipe gagnante, et que ces parties restent à part
dans les statistiques.

## Objectifs

- Une fiche de jeu peut déclarer qu'il se joue aussi par équipes, avec ses formats
  autorisés (Symbiose : 2 équipes de 2, à 4 joueurs uniquement).
- Au lancement (et à la saisie d'une partie déjà finie), on choisit « Classique »
  ou « Par équipes », puis on répartit les joueurs.
- Pour Symbiose, les coéquipiers sont **en diagonale** : l'ordre de jeu alterne
  A, B, A, B, et l'app l'impose.
- Chacun remplit sa feuille de score comme d'habitude ; le score d'une équipe est
  la **somme** des scores de ses membres. Tous les membres de l'équipe gagnante
  sont gagnants.
- La feuille de Symbiose rappelle, sous les colonnes gauche et droite, la règle
  d'équipe : « En équipe, ces cartes se comptent sur le plateau du coéquipier
  uniquement » (au lieu de chaque voisin).
- Les statistiques individuelles (victoires, scores, records…) **excluent** les
  parties par équipes ; une section « En équipe » leur est dédiée.
- La partie du 21/12 (`3982a65a…`) est reclassée en partie par équipes.

## Non-objectifs

- Pas de mode coopératif (tous contre le jeu) : le propriétaire n'en a pas.
- Pas de nom ni de couleur d'équipe personnalisés : une équipe se désigne par ses
  membres (« Lulu + Yannou »), avec un repère « Équipe 1 / Équipe 2 ».
- Pas de feuille de score partagée par équipe : chacun garde la sienne.
- L'app ne calcule pas la règle de placement des cartes : elle la rappelle, les
  joueurs comptent leurs points selon cette règle et saisissent le résultat.

## Anti-objectifs (échec même si « ça marche »)

- Une partie par équipes qui gonfle ou baisse le taux de victoire, les records ou
  les moyennes individuels d'un joueur.
- Un score d'équipe stocké qui puisse diverger de la somme des scores saisis.
- Une table à 4 où deux coéquipiers se retrouvent voisins sans que l'app l'empêche.

## Contraintes

- Les parties existantes restent toutes « classiques » sans intervention.
- Le choix du gagnant reste calculé côté client et transmis à `end_game`
  (`p_winners uuid[]`), comme aujourd'hui ; `end_game` ne change pas de signature.
- Migration non destructive (ajouts de colonnes avec valeurs par défaut), avec
  script de retour ; dev d'abord, prod au moment du merge.
- La reclassification de la partie du 21/12 touche des données prod : accord
  explicite du propriétaire au moment de l'appliquer.

## Approches

**A — Un numéro d'équipe par joueur, un mode par partie (retenue par le propriétaire).**
`games.mode` (« classique » / « par équipes ») et `game_players.team` (1, 2…).
Le score d'équipe n'est jamais stocké : il se recalcule comme somme. Peu de
changements de schéma, rien ne peut diverger.

**B — Une entité « équipe »** (table `game_teams` avec nom et score). Plus riche,
mais noms d'équipe non voulus, et un score d'équipe stocké peut diverger de la
somme des membres. Écartée.

**C — Tout dans `config_values`** (réglage de partie « équipes »). Aucun schéma,
mais les équipes noyées dans un JSON libre, illisibles pour les stats et la
validation. Écartée.

## Ce que le propriétaire a décidé

- Mode « par équipes » en XvsX, en remplacement du mode compétitif pour la partie.
- Score d'équipe = somme des scores individuels des coéquipiers.
- Symbiose : seulement 2v2 à 4 joueurs, coéquipiers en diagonale (jamais voisins).
- Symbiose : en équipe, les 4 cartes à gauche et à droite du plateau se comptent
  sur le plateau du coéquipier uniquement.
- Statistiques à part : les parties par équipes ne comptent dans aucune stat
  individuelle (parties jouées, présence et durées de tour comprises).
- Approche A.

## Conception (mes choix, à valider)

### Données

- `boardgames.team_formats jsonb null` : `null` = pas de mode équipe. Sinon une
  liste de formats `{ "players": 4, "teams": 2, "alternateSeats": true }`.
  Équipes toujours de même taille (`players / teams`). Symbiose :
  `[{ "players": 4, "teams": 2, "alternateSeats": true }]`.
- `games.mode text not null default 'classic'`, contrainte `in ('classic','teams')`.
- `game_players.team smallint null`, contrainte `team is null or team >= 1`.
- Cohérence vérifiée côté app au lancement **et** par la base (*mon choix* :
  l'app n'est pas le seul client possible). Un déclencheur sur `end_game` refuse
  la fin d'une partie `teams` dont un joueur n'a pas d'équipe ou dont les
  équipes sont de tailles différentes, et refuse toute équipe sur une partie
  `classic`. L'alternance des places n'est vérifiée que côté app.
- Équipes et mode figés une fois la partie lancée (*mon choix*) : pas de
  changement d'équipe en cours de partie ni sur une partie finie ; l'abandon,
  l'arrêt et l'annulation de tour fonctionnent comme aujourd'hui.
- Seul `end_game` écrit `is_winner` côté SQL ; aucune vue ni fonction SQL ne
  calcule de statistiques : le filtrage se fait uniquement en TypeScript.
- Le serveur MCP est en lecture seule : ses modèles exposent `mode` et `team`,
  aucun outil d'écriture à adapter.
- Rappel de règle : un champ optionnel `teamNote` sur une ligne ou sous-section de
  la feuille (`CategoryDef` / `CategorySubsection`), affiché sous la ligne quand
  la partie est par équipes. Symbiose : sur « Colonne gauche » et « Colonne droite ».

### Fiche de jeu

Dans le formulaire de jeu, une case « Se joue aussi par équipes », qui ouvre la
liste des formats (nombre de joueurs, nombre d'équipes, « coéquipiers en
alternance autour de la table »). L'éditeur de feuille de score gagne le champ
« Rappel en mode équipe » par ligne.

### Lancement d'une partie

- Si le jeu a des formats d'équipe **et** que le nombre de joueurs choisi
  correspond à un format, l'étape récapitulative propose « Classique / Par
  équipes ». Sinon, rien ne change.
- En « Par équipes », un bloc « Équipes » répartit les joueurs (toucher un joueur
  le fait passer d'une équipe à l'autre ; bouton « Au hasard »). Lancement bloqué
  tant que les équipes ne sont pas de même taille.
- Avec `alternateSeats`, l'ordre de jeu est reconstruit en alternance
  (A1, B1, A2, B2). La roue du premier joueur fait tourner cet ordre, ce qui
  garde l'alternance ; la réorganisation manuelle ne propose que des ordres
  alternés.
- La saisie d'une partie déjà finie (`createFinished`) offre le même choix.
- Enchaîner une partie (« même table ») reprend le mode et les équipes.

### Fin de partie

- Chacun saisit sa feuille comme aujourd'hui. La révélation présente les
  **équipes** classées par total, avec le détail par membre.
- Gagnants transmis à `end_game` = tous les membres de l'équipe au plus haut total
  (Symbiose : `winCondition` « highest » ; un jeu « lowest » prendrait le plus bas).
- **Égalité entre équipes** : tous les membres des équipes à égalité sont gagnants
  (victoire partagée). Le départage individuel du jeu (`tie_break`) ne
  s'applique pas en mode équipe. *(Mon choix : un départage individuel
  contredirait l'idée d'équipe.)*
- La feuille de score finale montre les colonnes regroupées par équipe et une
  ligne « Total équipe ».

### Statistiques

- Toutes les stats individuelles excluent les parties `teams` : `player-recap`, `score-records`, `speed-records`,
  `ladder-records`, `session-stats`, `session-facts`, `neighbour-stats`,
  `tally-averages`, `home-summary`, `worst-scores`, `position-index` et les hooks
  qui les alimentent, ainsi que les modèles lus par le serveur MCP
  (`src/lib/mcp/read-models.ts`).
- **Tout** est exclu des stats individuelles, y compris le nombre de parties
  jouées (par joueur, par jeu, par soirée), la présence et les durées de tour
  (décision du propriétaire, 2026-12-23). Une partie par équipes n'apparaît que
  dans la section « En équipe » et dans l'historique.
- Section « En équipe » sur la page Statistiques : par joueur, parties et
  victoires en équipe ; par jeu, meilleur total d'équipe ; meilleurs duos
  (victoires ensemble / parties ensemble).
- L'historique des parties affiche un badge « Équipes » et les équipes.

### Records en équipe (demande du propriétaire, 2026-12-23)

Sur la page des records d'un jeu, une rubrique « En équipe », calculée sur les
seules parties par équipes de ce jeu :

- **Plus grand score d'équipe** : le plus haut total d'équipe, avec ses membres,
  la date et la partie.
- **Plus grand score individuel en équipe** : le plus haut score d'un seul joueur
  dans une partie par équipes, avec le joueur, son équipe et la partie.

En cas d'égalité, la plus ancienne partie garde le record (*mon choix*, comme un
record qui n'est battu que s'il est dépassé). Ces records n'entrent pas dans les
records individuels.

### Reclassification de la partie du 21/12

Après le merge, avec l'accord du propriétaire : partie `3982a65a…` passée en
`teams`, Lulu + Yannou = équipe 1 (167 pts), Lucie + Rémi = équipe 2 (131 pts) ;
gagnants recalculés : Lulu et Yannou. Les scores saisis restent tels quels.
Un seul script de données, avec son script de retour. Les places de cette partie
sont déjà alternées (Yannou, Lucie, Lulu, Rémi) : l'alternance est respectée.

## Laissé au constructeur

- Découpage des composants du funnel et de la révélation.
- Forme exacte des requêtes de stats d'équipe.
- Textes d'interface secondaires, dans le ton de l'app.
