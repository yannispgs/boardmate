# Reprise des saisies

Date : 2026-12-30 · **Validé par le propriétaire le 2026-12-30**. Concerne Boardmate et HouseMate. Livré dans Boardmate avec le bandeau « nouvelle version » (#299).

## But

Le bandeau demande de recharger la page. Recharger ne doit rien coûter : ce qui était tapé est encore là au retour.

## Ce que voit l'utilisateur

- Chaque formulaire garde sa saisie sur le téléphone, à chaque changement. Elle survit au rechargement et à la fermeture de l'application.
- Au retour, on rouvre le formulaire : il est rempli et affiche « Saisie reprise », avec un bouton « Effacer » (confirmé) pour repartir de zéro.
- Comptage des points : on rouvre « Compter les points », les scores sont là. Si la partie a été terminée sur un autre téléphone, la saisie est abandonnée.
- Bandeau, même texte partout : « Une nouvelle version est en ligne. Recharge la page : ta saisie en cours sera conservée. » Plus aucune confirmation avant de recharger.
- Quitter la page pendant un comptage demande toujours confirmation, car un autre joueur peut alors prendre la main, mais n'annonce plus de perte.

## Règles

1. Effacée à l'enregistrement, à l'annulation, à la déconnexion, et au bout de 24 h. Quitter la page n'est pas annuler.
2. Un comptage n'est effacé qu'une fois la partie **terminée** : à égalité, rien n'est enregistré avant le départage.
3. Seuls les champs **modifiés** sont gardés. Les autres prennent les valeurs du moment : une fiche changée ailleurs entre-temps n'est pas écrasée en entier.
4. Si un champ modifié a aussi changé côté serveur : « Ces informations ont changé depuis : vérifie avant d'enregistrer. »
5. Si le formulaire a changé, ce qui correspond encore est repris, et les champs perdus sont nommés. Leur libellé est donc gardé avec la saisie.
6. Rangée par compte : un autre compte sur le même téléphone ne la voit pas.
7. Stockage plein ou refusé : le formulaire marche comme avant, sans reprise.

## Formulaires

Comptage des points (feuille, tas, totaux, gagnant désigné, points de manche), partie passée, correction des scores et de la durée, nouvelle partie, fiche d'un jeu et ses réglages, configurations, éditeur et import de scénarios, FAQ (écran et en partie), retours, rôles, ajout d'un joueur.

**Exceptions** : les codes, mots de passe et adresses de connexion ne sont jamais gardés. Un logo envoyé est repris ; si l'envoi n'était pas fini, le formulaire demande de choisir l'image de nouveau.

## Approches

- **A. Une copie générale de tous les champs de la page.** Peu de code, mais la plupart des formulaires tiennent leur saisie en mémoire, pas dans des champs. Écartée.
- **B. Chaque formulaire garde la sienne, avec un outil commun.** Retenue.
- **C. Brouillons en base.** Suivent d'un téléphone à l'autre, mais demandent des tables, des droits et le réseau. Écartée.
